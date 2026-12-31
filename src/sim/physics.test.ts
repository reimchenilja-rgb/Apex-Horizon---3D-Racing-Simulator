import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  CAR_SPECS,
  evaluateTorqueCurve,
  getAiOpponentCount,
  isCarEligibleForAi,
  pickRandomAiSpecs,
} from './carSpecs';
import {
  createGlbCircuitTrack,
  isExactGlbCircuitLine,
  RaceTrack,
  RUNOFF_HALF_WIDTH,
  TRACK_HALF_WIDTH,
  TRACK_PRESETS,
} from './track';
import { GLB_CIRCUIT_CONTROL_POINTS } from './glbCircuitLines';
import { formatCustomLineJson, RECORD_SAMPLE_SPACING_M, snapControlPointsToRoadAsphalt } from './customTrackLines';
import {
  FREE_IDEAL_LINE_MAX_OFFSET_M,
  clampFreeLateralOffset,
  clampLateralOffset,
  classifyPointZone,
  evaluateClosedWorldSpline,
  evaluateCustomIdealLineTrackOffsets,
  evaluateCyclicIdealLineAtT,
  evaluateCyclicIdealLineOffsets,
  formatCustomIdealLineJson,
  formatIdealLineForTrackTs,
  getIdealLineMaxOffset,
  normalizeControlPoints,
  parseCustomIdealLineJson,
  projectPointNearT,
  projectWorldSplineToTrackOffsets,
  seedControlPointsFromAutoLine,
} from './idealLineEditor';
import { DEFAULT_GAME_SETTINGS, GAME_SETTINGS_COUNT, loadGameSettings, SETTINGS_STORAGE_KEY } from './gameSettings';
import { computeMouseFlickBlurVector, RADIAL_BLUR_CONFIG } from '../scene/radialBlurPass';
import {
  computeAntiWagonWheelSpinRate,
  computeWheelBlurFactor,
  WHEEL_BLUR_FULL_KMH,
  WHEEL_BLUR_START_KMH,
} from '../scene/wheelBlur';
import {
  AI_AUDIO_VOICE_COUNT,
  AI_MAX_AUDIBLE_DIST_M,
  computeAiDistanceAttenuation,
  computeAiStereoPan,
  computeAiWhooshGain,
  computeDopplerPitchRatio,
  computeLayerPlaybackRate,
  computeRpmLayerWeights,
} from '../scene/audio';
import {
  createWallCollisionGrid,
  isCircuitComingSoon,
  isExcludedWallName,
} from '../scene/glbCircuitWorld';
import {
  buildPropWorldWallSegments,
  COLLIDABLE_IMOLA_PROP_KEYS,
  computeGeometriesSlabFootprint,
  IMOLA_PROP_SLAB_HI,
  IMOLA_PROP_SLAB_LO,
} from '../scene/imolaTracksideDetails';
import { TIME_OF_DAY_PRESETS } from '../scene/skyShader';
import {
  CAR_COLLISION_BOX,
  HANDLING_CONFIG,
  AI_DIFFICULTY_CONFIG,
  WALL_RAYCAST_HEIGHT_M,
  computeMaxSteerAngle,
  createVehicleState,
  resetVehicleDamage,
  stepVehiclePhysics,
  resolveCarToCarCollision,
  type CarCollisionContact,
  computeAiControls,
  getAiSlotTrait,
  getAiSpeedProfile,
  invalidateAiSpeedProfile,
  sampleAiSpeedProfile,
  updateVehicleSlipstreams,
  type AiDriverProfile,
  type DrivingAssists,
  type VehicleState,
} from './vehiclePhysics';
import { createRaceSession, updateRaceSession, formatLapTime } from './raceState';
import { LapGhostRecorder, sampleGhostPose } from './ghostRecorder';
import {
  AiReferenceLapRecorder,
  DEFAULT_AI_REF_LAP_SAMPLES,
  deleteAiReferenceLap,
  exportAiReferenceLapToJson,
  importAiReferenceLapFromJson,
  loadAiReferenceLap,
  loadBestAiReferenceLapForTrack,
  resampleReferenceLap,
  sampleAiReferenceLap,
  saveAiReferenceLapIfFaster,
  type AiRefStorageLike,
  type AiReferenceLapRawSample,
} from './aiReferenceLap';
import { CAR_CONFIGS, PLAYER_PAINTS } from '../scene/carModels';
import { LANGUAGES, TRANSLATIONS } from './i18n';
import {
  buildTvCameraStations,
  clampElevationAboveGround,
  sanitizeFiniteNumber,
  selectInitialTvCameraIndex,
} from '../scene/cameraSafety';

const defaultAssists: DrivingAssists = {
  abs: true,
  tcs: true,
  esc: true,
  transmission: 'auto',
};

function maxCornerAbsLat(car: VehicleState, track: RaceTrack): number {
  const sinH = Math.sin(car.heading);
  const cosH = Math.cos(car.heading);
  const fx = sinH;
  const fz = cosH;
  const rx = -cosH;
  const rz = sinH;
  const corners: ReadonlyArray<[number, number]> = [
    [fx * CAR_COLLISION_BOX.halfFront - rx * CAR_COLLISION_BOX.halfWidth, fz * CAR_COLLISION_BOX.halfFront - rz * CAR_COLLISION_BOX.halfWidth],
    [fx * CAR_COLLISION_BOX.halfFront + rx * CAR_COLLISION_BOX.halfWidth, fz * CAR_COLLISION_BOX.halfFront + rz * CAR_COLLISION_BOX.halfWidth],
    [-fx * CAR_COLLISION_BOX.halfRear - rx * CAR_COLLISION_BOX.halfWidth, -fz * CAR_COLLISION_BOX.halfRear - rz * CAR_COLLISION_BOX.halfWidth],
    [-fx * CAR_COLLISION_BOX.halfRear + rx * CAR_COLLISION_BOX.halfWidth, -fz * CAR_COLLISION_BOX.halfRear + rz * CAR_COLLISION_BOX.halfWidth],
  ];
  let maxLat = 0;
  for (const [cx, cz] of corners) {
    maxLat = Math.max(maxLat, Math.abs(track.project(car.x + cx, car.z + cz, car.trackHintIndex).lateralOffset));
  }
  return maxLat;
}

test('LapGhostRecorder records at interval and sampleGhostPose interpolates linearly and across +-PI yaw', () => {
  const rec = new LapGhostRecorder();
  for (let i = 0; i <= 100; i++) {
    const t = i * 0.1;
    // Cross the +PI / -PI wrap boundary smoothly
    const yaw = i < 50 ? Math.PI - 0.1 : -Math.PI + 0.1;
    rec.record(t, t * 10, 0, t * 5, yaw, 0.02);
  }
  const committed = rec.commit('alpine-gp', 'ferrari', 10.5);
  assert.ok(committed !== null, 'Expected valid committed ghost recording');
  assert.ok(committed.samples.length >= 100);

  const mid = sampleGhostPose(committed, 4.95);
  assert.ok(mid !== null);
  assert.ok(Math.abs(mid.x - 49.5) < 0.25, `Expected x~49.5, got ${mid.x}`);
  // Shortest-arc yaw interpolation across +-PI must stay near +-PI, NOT swing through 0
  assert.ok(Math.abs(mid.yaw) > 2.8, `Expected yaw near +-PI, got ${mid.yaw}`);

  assert.equal(sampleGhostPose(committed, 12.0), null, 'Expected null past end of ghost lap');

  const shortRec = new LapGhostRecorder();
  shortRec.record(0, 0, 0, 0, 0, 0);
  assert.equal(shortRec.commit('alpine-gp', 'ferrari', 2.0), null, 'Short invalid lap should be discarded');
});

test('3 distinct AI rivals spread lanes, brake for corners, overtake a blocker, and recover after >2s stationary', () => {
  const track = new RaceTrack(360, 'alpine-gp');
  const profiles = {
    lamborghini: { name: 'S. Rossi', personality: 'latebraker' as const, paceFactor: 0.985, preferredLane: 1.9, aggression: 0.92, brakeBiasM: -4.5, imperfectionAmp: 0.028, seed: 2.7 },
    supra: { name: 'K. Takahashi', personality: 'smooth' as const, paceFactor: 0.97, preferredLane: 0.1, aggression: 0.65, brakeBiasM: 2.5, imperfectionAmp: 0.012, seed: 4.3 },
    porsche: { name: 'A. Weber', personality: 'apex' as const, paceFactor: 1.0, preferredLane: -1.7, aggression: 0.78, brakeBiasM: -2.5, imperfectionAmp: 0.014, seed: 1.1 },
  };
  const rivalSpecs = [CAR_SPECS[1], CAR_SPECS[2], CAR_SPECS[3]]; // Lambo, Supra, Porsche
  const cars = rivalSpecs.map((spec, idx) => {
    const slot = track.getGridTransform(idx);
    return createVehicleState(`ai-${spec.modelKey}`, spec, slot.x, slot.y, slot.z, slot.headingRad, false);
  });

  let maxLatSpread = 0;
  let sawBraking = 0;
  const offCounts = [0, 0, 0];

  for (let step = 0; step < 1200; step++) {
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const prof = profiles[c.spec.modelKey as keyof typeof profiles];
      const ctrl = computeAiControls(c, prof, track, cars, { dt: 1 / 60, difficulty: 'pro', gapToPlayerMeters: 0 });
      if (ctrl.brake > 0.25) sawBraking++;
      stepVehiclePhysics(c, ctrl, track, defaultAssists, 1 / 60);
      if (c.surface === 'gravel' || c.surface === 'grass') offCounts[i]++;
      const lat = maxCornerAbsLat(c, track);
      assert.ok(lat <= RUNOFF_HALF_WIDTH + 0.05, `${c.id} clipped barrier at step ${step}: lat=${lat.toFixed(2)}m`);
    }
    const lats = cars.map((c) => c.lateralOffset);
    maxLatSpread = Math.max(maxLatSpread, Math.max(...lats) - Math.min(...lats));
  }

  assert.ok(sawBraking > 30, `Expected AI rivals to brake decisively before corners (saw ${sawBraking} steps)`);
  assert.ok(maxLatSpread > 2.2, `Expected rivals to spread across lanes instead of a train (maxSpread=${maxLatSpread.toFixed(2)}m)`);
  for (let i = 0; i < cars.length; i++) {
    assert.ok(
      offCounts[i] / 1200 < 0.06,
      `${cars[i].id} off-track too often: ${((offCounts[i] / 1200) * 100).toFixed(1)}%`,
    );
  }

  // Overtaking test: fast Porsche approaches a slow blocker placed 18m ahead on straight
  const startS = track.sampleAt(0.01);
  const blockS = track.sampleAt(0.01 + 18 / track.totalLength);
  const chaser = createVehicleState('chaser', CAR_SPECS[3], startS.x, startS.y, startS.z, Math.atan2(startS.tx, startS.tz), false);
  const blocker = createVehicleState('blocker', CAR_SPECS[2], blockS.x, blockS.y, blockS.z, Math.atan2(blockS.tx, blockS.tz), false);
  chaser.vx = startS.tx * 28;
  chaser.vz = startS.tz * 28;
  blocker.vx = blockS.tx * 8;
  blocker.vz = blockS.tz * 8;
  let passed = false;
  for (let step = 0; step < 300; step++) {
    const ctrl = computeAiControls(chaser, profiles.porsche, track, [chaser, blocker], { dt: 1 / 60, difficulty: 'pro' });
    stepVehiclePhysics(chaser, ctrl, track, defaultAssists, 1 / 60);
    stepVehiclePhysics(blocker, { throttle: 0.1, brake: 0, steer: 0, handbrake: false }, track, defaultAssists, 1 / 60);
    if (chaser.trackT > blocker.trackT + 0.004 && chaser.trackT < 0.5) {
      passed = true;
      break;
    }
  }
  assert.ok(passed, 'Expected AI chaser to cleanly steer around and overtake slower blocker');

  // >2.0s stationary anti-stuck recovery on asphalt
  const pinnedOnRoad = createVehicleState('stuck-road', CAR_SPECS[1], startS.x, startS.y, startS.z, Math.atan2(startS.tx, startS.tz), false);
  let triggeredReverse = false;
  for (let step = 0; step < 150; step++) {
    pinnedOnRoad.vx = 0;
    pinnedOnRoad.vz = 0;
    pinnedOnRoad.speedMs = 0;
    const ctrl = computeAiControls(pinnedOnRoad, profiles.lamborghini, track, [pinnedOnRoad], { dt: 1 / 60, difficulty: 'medium' });
    if (step > 125 && ctrl.brake > 0.5 && ctrl.throttle === 0) triggeredReverse = true;
  }
  assert.ok(triggeredReverse, 'Expected >2.0s stationary AI on asphalt to trigger reverse recovery');
});

test('upgraded AI drives at competitive GT3 pace and recovers when pinned off-track', () => {
  const track = new RaceTrack(360, 'alpine-gp');
  const grid0 = track.getGridTransform(0);
  const runStint = (difficulty: 'easy' | 'pro') => {
    const ai = createVehicleState(
      `ai-${difficulty}`,
      CAR_SPECS[0],
      grid0.x,
      grid0.y,
      grid0.z,
      grid0.headingRad,
      false,
    );
    let speedSum = 0;
    let maxSpeedKmh = 0;
    let offTrackSteps = 0;
    for (let i = 0; i < 1500; i++) {
      const ctrl = computeAiControls(
        ai,
        { name: 'AI', personality: 'apex', paceFactor: 1.0, preferredLane: 0, aggression: 0.75 },
        track,
        [ai],
        { dt: 1 / 60, difficulty, gapToPlayerMeters: 0 },
      );
      stepVehiclePhysics(ai, ctrl, track, defaultAssists, 1 / 60);
      speedSum += ai.speedKmh;
      if (ai.speedKmh > maxSpeedKmh) maxSpeedKmh = ai.speedKmh;
      if (ai.surface === 'gravel' || ai.surface === 'grass') offTrackSteps++;
      const lat = maxCornerAbsLat(ai, track);
      assert.ok(lat <= RUNOFF_HALF_WIDTH + 0.05, `${difficulty} AI clipped barrier at step ${i}: lat=${lat.toFixed(2)}m`);
    }
    return { avgSpeedKmh: speedSum / 1500, maxSpeedKmh, offTrackFrac: offTrackSteps / 1500 };
  };

  const pro = runStint('pro');
  const easy = runStint('easy');
  assert.ok(
    pro.offTrackFrac < 0.05,
    `Expected Pro AI to stay on asphalt/curbs >95% of the time, got off-track ${(pro.offTrackFrac * 100).toFixed(1)}%`,
  );
  assert.ok(pro.avgSpeedKmh > 105, `Expected Pro AI avg speed >105 km/h, got ${pro.avgSpeedKmh.toFixed(1)} km/h`);
  assert.ok(pro.maxSpeedKmh > 150, `Expected Pro AI max speed >150 km/h, got ${pro.maxSpeedKmh.toFixed(1)} km/h`);
  assert.ok(
    pro.avgSpeedKmh > easy.avgSpeedKmh + 6,
    `Expected Pro AI (${pro.avgSpeedKmh.toFixed(1)}) faster than Easy AI (${easy.avgSpeedKmh.toFixed(1)})`,
  );

  // Stuck / wall recovery: pin AI near wall facing away at 0 km/h
  const stuck = createVehicleState(
    'ai-stuck',
    CAR_SPECS[0],
    grid0.x + 12.5,
    grid0.y,
    grid0.z,
    grid0.headingRad + Math.PI * 0.65,
    false,
  );
  let sawReverse = false;
  for (let i = 0; i < 90; i++) {
    const ctrl = computeAiControls(
      stuck,
      { name: 'AI', personality: 'smooth', paceFactor: 1.0, preferredLane: 0, aggression: 0.5 },
      track,
      [stuck],
      { dt: 1 / 60, difficulty: 'medium' },
    );
    if (ctrl.brake > 0.5 && ctrl.throttle === 0) sawReverse = true;
    stepVehiclePhysics(stuck, ctrl, track, defaultAssists, 1 / 60);
  }
  assert.ok(sawReverse, 'Expected pinned AI to trigger reverse recovery maneuver');
});

test('all track presets form valid non-folding circuits and AI stays inside barriers for 25s', () => {
  for (const preset of TRACK_PRESETS) {
    const track = new RaceTrack(360, preset.id);
    assert.ok(
      track.totalLength > 800 && track.totalLength < 2600,
      `Unexpected length on ${preset.id}: ${track.totalLength}`,
    );

    const grid0 = track.getGridTransform(0);
    const proj = track.project(grid0.x, grid0.z);
    assert.equal(proj.surface, 'asphalt', `${preset.id} grid 0 must sit on asphalt`);
    assert.ok(Math.abs(proj.lateralOffset) < TRACK_HALF_WIDTH, `${preset.id} grid 0 off track`);

    // Ensure no self-folding corners (min radius > runoff half width + 4m)
    let minRadius = Infinity;
    for (const s of track.samples) {
      const k = Math.abs(s.curvature);
      if (k > 1e-4) minRadius = Math.min(minRadius, 1 / k);
    }
    assert.ok(
      minRadius > RUNOFF_HALF_WIDTH + 4,
      `${preset.id} min radius too tight: ${minRadius.toFixed(1)}m`,
    );

    // Pure pursuit AI drives cleanly inside barriers for 25 seconds
    const car = createVehicleState(
      `ai-${preset.id}`,
      CAR_SPECS[0],
      grid0.x,
      grid0.y,
      grid0.z,
      grid0.headingRad,
      false,
    );
    for (let i = 0; i < 1500; i++) {
      const ctrl = computeAiControls(
        car,
        { name: 'AI', personality: 'smooth', paceFactor: 0.9, preferredLane: 0, aggression: 0.5 },
        track,
        [car],
      );
      stepVehiclePhysics(car, ctrl, track, defaultAssists, 1 / 60);
      const lat = maxCornerAbsLat(car, track);
      assert.ok(
        lat <= RUNOFF_HALF_WIDTH + 0.05,
        `${preset.id} AI clipped barrier at step ${i}: lat=${lat.toFixed(2)}m`,
      );
    }
  }
});

test('track spline forms a smooth closed loop with valid projections and start grid', () => {
  const track = new RaceTrack(360);
  assert.ok(track.totalLength > 800 && track.totalLength < 2500, `Unexpected length: ${track.totalLength}`);

  const grid0 = track.getGridTransform(0);
  const proj = track.project(grid0.x, grid0.z);
  assert.equal(proj.surface, 'asphalt');
  assert.ok(Math.abs(proj.lateralOffset) < TRACK_HALF_WIDTH);
  assert.ok(Number.isFinite(proj.groundY));
});

test('engine torque curve stays bounded and peaks near peakTorqueRpm', () => {
  const gtr = CAR_SPECS[0];
  const atIdle = evaluateTorqueCurve(gtr, gtr.idleRpm);
  const atPeak = evaluateTorqueCurve(gtr, gtr.peakTorqueRpm);
  const atRedline = evaluateTorqueCurve(gtr, gtr.maxRpm);
  assert.ok(atPeak > atIdle);
  assert.ok(atPeak > atRedline);
  assert.ok(atPeak <= 1.001 && atPeak >= 0.99);
});

test('car accelerates smoothly from standstill to >120 km/h and shifts gears automatically', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0);
  const car = createVehicleState(
    'player',
    CAR_SPECS[0],
    start.x,
    start.y,
    start.z,
    Math.atan2(start.tx, start.tz),
    true,
  );

  // Simulate 5 seconds of full throttle at 60Hz
  for (let i = 0; i < 300; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 1, brake: 0, steer: 0, handbrake: false },
      track,
      defaultAssists,
      1 / 60,
    );
  }

  assert.ok(car.speedKmh > 120, `Expected >120 km/h after 5s, got ${car.speedKmh.toFixed(1)}`);
  assert.ok(car.gear >= 2, `Expected automatic upshift to gear >=2, got ${car.gear}`);
  assert.ok(Number.isFinite(car.x) && Number.isFinite(car.z));
});

test('braking decelerates car and transfers dynamic load onto front axle', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0);
  const car = createVehicleState(
    'player',
    CAR_SPECS[0],
    start.x,
    start.y,
    start.z,
    Math.atan2(start.tx, start.tz),
    true,
  );

  // Accelerate first
  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(car, { throttle: 1, brake: 0, steer: 0, handbrake: false }, track, defaultAssists, 1 / 60);
  }
  const speedBeforeBrake = car.speedMs;
  assert.ok(speedBeforeBrake > 20);

  // Hard brake for 0.6s
  for (let i = 0; i < 36; i++) {
    stepVehiclePhysics(car, { throttle: 0, brake: 1, steer: 0, handbrake: false }, track, defaultAssists, 1 / 60);
  }

  const frontLoad = car.wheels[0].loadN + car.wheels[1].loadN;
  const rearLoad = car.wheels[2].loadN + car.wheels[3].loadN;
  assert.ok(car.speedMs < speedBeforeBrake - 5, 'Car should decelerate significantly under braking');
  assert.ok(frontLoad > rearLoad, `Expected frontLoad (${frontLoad}) > rearLoad (${rearLoad}) during braking`);
});

test('steering right turns car clockwise (decreases heading) and handbrake increases drift angle', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0.02);
  const car = createVehicleState(
    'player',
    CAR_SPECS[2], // Drift S15
    start.x,
    start.y,
    start.z,
    Math.atan2(start.tx, start.tz),
    true,
  );

  // Build speed on straight
  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(car, { throttle: 1, brake: 0, steer: 0, handbrake: false }, track, defaultAssists, 1 / 60);
  }
  const headingBefore = car.heading;

  // Steer right with handbrake tap
  let peakDrift = 0;
  for (let i = 0; i < 45; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 0.8, brake: 0, steer: 1, handbrake: i < 20 },
      track,
      { abs: true, tcs: false, esc: false, transmission: 'auto' },
      1 / 60,
    );
    peakDrift = Math.max(peakDrift, Math.abs(car.driftAngleDeg));
  }

  assert.ok(car.heading < headingBefore - 0.1, 'Steering right should rotate heading negatively (clockwise)');
  assert.ok(peakDrift > 8, `Expected meaningful drift angle with handbrake, got ${peakDrift.toFixed(1)} deg`);
});

test('car-to-car collision separates overlapping vehicles cleanly', () => {
  const a = createVehicleState('a', CAR_SPECS[0], 0, 0, 0, 0, true);
  const b = createVehicleState('b', CAR_SPECS[1], 0, 0, 3.5, 0, false);
  a.vz = 12;
  b.vz = 2;

  const impact = resolveCarToCarCollision(a, b);
  assert.ok(impact > 0);
  assert.ok(Math.hypot(b.x - a.x, b.z - a.z) >= 2.4);
  assert.ok(b.vz > a.vz, 'Trailing faster car should transfer forward momentum');
});

test('AI driver produces valid steering and throttle on circuit', () => {
  const track = new RaceTrack(360);
  const grid = track.getGridTransform(0);
  const ai = createVehicleState('ai-1', CAR_SPECS[1], grid.x, grid.y, grid.z, grid.headingRad, false);
  const ctrl = computeAiControls(
    ai,
    { name: 'Rival', personality: 'apex', paceFactor: 0.92, preferredLane: 0, aggression: 0.5 },
    track,
    [ai],
  );
  assert.ok(ctrl.throttle > 0.3);
  assert.ok(Math.abs(ctrl.steer) <= 1);
});

test('race session validates checkpoints, advances laps, and finishes 3-lap race', () => {
  const session = createRaceSession(
    'race',
    [
      { id: 'player', name: 'Du', isPlayer: true, startT: 0.98 },
      { id: 'ai-1', name: 'K. Weber', isPlayer: false, startT: 0.99 },
    ],
    2,
  );

  // Crossing start from grid starts lap 1 without counting a lap
  let res = updateRaceSession(
    session,
    [
      { id: 'player', t: 0.02 },
      { id: 'ai-1', t: 0.03 },
    ],
    { isDrifting: false, driftAngleDeg: 0, speedMs: 25, onAsphalt: true },
    'APEX GT-R',
    1.0,
    null,
  );
  assert.equal(res.lapCompletedByPlayer, false);
  assert.equal(session.racers[0].lap, 1);

  // Pass checkpoints across lap 1 and lap 2
  const steps = [0.26, 0.52, 0.78, 0.92, 0.04, 0.28, 0.54, 0.79, 0.93, 0.05];
  for (const t of steps) {
    res = updateRaceSession(
      session,
      [
        { id: 'player', t },
        { id: 'ai-1', t: Math.max(0, t - 0.01) },
      ],
      { isDrifting: true, driftAngleDeg: 22, speedMs: 30, onAsphalt: true },
      'APEX GT-R',
      3.5,
      null,
    );
  }

  assert.equal(session.finished, true);
  assert.ok(session.finishSnapshot !== null);
  assert.equal(session.finishSnapshot?.position, 1);
  assert.ok((session.finishSnapshot?.driftScore ?? 0) > 0);
  assert.equal(formatLapTime(65.43), '01:05.43');
});

test('computeMaxSteerAngle strictly decreases as speed increases across all cars', () => {
  for (const spec of CAR_SPECS) {
    const a20 = computeMaxSteerAngle(spec, 20 / 3.6);
    const a80 = computeMaxSteerAngle(spec, 80 / 3.6);
    const a160 = computeMaxSteerAngle(spec, 160 / 3.6);
    const a240 = computeMaxSteerAngle(spec, 240 / 3.6);
    assert.ok(a20 > a80, `${spec.id}: expected lock@20 (${a20}) > lock@80 (${a80})`);
    assert.ok(a80 > a160, `${spec.id}: expected lock@80 (${a80}) > lock@160 (${a160})`);
    assert.ok(a160 > a240, `${spec.id}: expected lock@160 (${a160}) > lock@240 (${a240})`);
  }
});

test('slower speed produces significantly tighter turning radius than higher speed', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0.02);
  const measureTurnRadius = (kmh: number) => {
    const car = createVehicleState(
      'test',
      CAR_SPECS[0],
      start.x,
      start.y,
      start.z,
      Math.atan2(start.tx, start.tz),
      true,
    );
    const v = kmh / 3.6;
    car.vx = Math.sin(car.heading) * v;
    car.vz = Math.cos(car.heading) * v;
    for (let i = 0; i < 60; i++) {
      stepVehiclePhysics(car, { throttle: 0.25, brake: 0, steer: 1, handbrake: false }, track, defaultAssists, 1 / 60);
    }
    return {
      radius: car.speedMs / Math.max(1e-4, Math.abs(car.yawRate)),
      driftDeg: car.driftAngleDeg,
    };
  };

  const r25 = measureTurnRadius(25);
  const r80 = measureTurnRadius(80);
  const r160 = measureTurnRadius(160);
  assert.ok(r25.radius < 7.0, `Expected tight low-speed radius <7m at 25 km/h, got ${r25.radius.toFixed(2)}m`);
  assert.ok(r25.radius < r80.radius, `Expected R(25)=${r25.radius.toFixed(1)} < R(80)=${r80.radius.toFixed(1)}`);
  assert.ok(r80.radius < r160.radius, `Expected R(80)=${r80.radius.toFixed(1)} < R(160)=${r160.radius.toFixed(1)}`);
});

test('steering at standstill produces zero phantom motion or yaw rotation', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0);
  const car = createVehicleState(
    'player',
    CAR_SPECS[0],
    start.x,
    start.y,
    start.z,
    Math.atan2(start.tx, start.tz),
    true,
  );
  const initHeading = car.heading;
  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(car, { throttle: 0, brake: 0, steer: 1, handbrake: false }, track, defaultAssists, 1 / 60);
  }
  assert.equal(car.speedMs, 0);
  assert.equal(car.heading, initHeading);
  assert.ok(car.steerAngleRad > 0.4, 'Front wheels should turn even while parked');
});

test('reverse steering right rotates heading positively (nose swings left, rear swings right)', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0.02);
  const car = createVehicleState(
    'player',
    CAR_SPECS[0],
    start.x,
    start.y,
    start.z,
    Math.atan2(start.tx, start.tz),
    true,
  );
  car.gear = -1;
  const initHeading = car.heading;
  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 0.45, brake: 0, steer: 1, handbrake: false },
      track,
      { abs: true, tcs: true, esc: false, transmission: 'manual' },
      1 / 60,
    );
  }
  assert.ok(car.vLong < -2, `Expected car moving backwards, got vLong=${car.vLong.toFixed(2)}`);
  assert.ok(car.heading > initHeading + 0.08, `Expected reverse+right to increase heading, got ${car.heading - initHeading}`);
});

test('high-speed steering at 200 km/h on APEX GT-R remains planted and controlled', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0);
  const car = createVehicleState(
    'player',
    CAR_SPECS[0],
    start.x,
    start.y,
    start.z,
    Math.atan2(start.tx, start.tz),
    true,
  );
  const v = 200 / 3.6;
  car.vx = Math.sin(car.heading) * v;
  car.vz = Math.cos(car.heading) * v;
  car.gear = 4;

  let maxDrift = 0;
  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(car, { throttle: 0.5, brake: 0, steer: 1, handbrake: false }, track, defaultAssists, 1 / 60);
    maxDrift = Math.max(maxDrift, Math.abs(car.driftAngleDeg));
  }
  assert.ok(maxDrift < 15, `Expected planted high-speed cornering (<15 deg drift), got ${maxDrift.toFixed(1)} deg`);
});

test('track spline has zero self-folding corners (min radius > runoff half width + 4m)', () => {
  const track = new RaceTrack(360);
  let minRadius = Infinity;
  for (const s of track.samples) {
    const absK = Math.abs(s.curvature);
    if (absK > 1e-4) {
      minRadius = Math.min(minRadius, 1 / absK);
    }
  }
  assert.ok(
    minRadius > RUNOFF_HALF_WIDTH + 4,
    `Expected minRadius > ${RUNOFF_HALF_WIDTH + 4}m, got ${minRadius.toFixed(1)}m`,
  );
});

test('pure pursuit AI drives smoothly inside track corridor for 25 seconds', () => {
  const track = new RaceTrack(360);
  const grid = track.getGridTransform(0);
  const ai = createVehicleState('ai-1', CAR_SPECS[1], grid.x, grid.y, grid.z, grid.headingRad, false);
  ai.trackT = grid.t;
  const profile = { name: 'Rival', personality: 'apex' as const, paceFactor: 0.9, preferredLane: 0, aggression: 0.5 };

  let maxLat = 0;
  for (let i = 0; i < 25 * 60; i++) {
    const ctrl = computeAiControls(ai, profile, track, [ai]);
    stepVehiclePhysics(ai, ctrl, track, defaultAssists, 1 / 60);
    maxLat = Math.max(maxLat, Math.abs(ai.lateralOffset));
  }
  assert.ok(maxLat < RUNOFF_HALF_WIDTH, `AI left corridor: maxLat=${maxLat.toFixed(2)}m`);
  assert.ok(ai.trackT > 0.2 && ai.trackT < 0.95, `Expected significant track progress, got trackT=${ai.trackT.toFixed(3)}`);
});

test('waiting on starting grid behind finish line never triggers false lap completion', () => {
  const session = createRaceSession(
    'race',
    [{ id: 'player', name: 'Du', isPlayer: true, startT: 0.97 }],
    3,
  );

  // Simulate waiting several frames on the grid behind start/finish
  for (const t of [0.97, 0.975, 0.98, 0.985, 0.99]) {
    const res = updateRaceSession(
      session,
      [{ id: 'player', t }],
      { isDrifting: false, driftAngleDeg: 0, speedMs: 8, onAsphalt: true },
      'APEX GT-R',
      0.2,
      null,
    );
    assert.equal(res.lapCompletedByPlayer, false);
    assert.equal(session.racers[0].maxCheckpointPassed, 0);
  }

  // Crossing the start/finish line onto lap 1 must stay on lap 1 with no lap time recorded
  const crossRes = updateRaceSession(
    session,
    [{ id: 'player', t: 0.02 }],
    { isDrifting: false, driftAngleDeg: 0, speedMs: 22, onAsphalt: true },
    'APEX GT-R',
    0.5,
    null,
  );
  assert.equal(crossRes.lapCompletedByPlayer, false);
  assert.equal(session.racers[0].lap, 1);
  assert.equal(session.racers[0].bestLapTimeSec, null);
});

test('head-on 90deg barrier crash keeps all 4 OBB corners strictly inside Armco wall', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0.0);
  // Face right wall (-X at heading = -PI/2)
  const car = createVehicleState('player', CAR_SPECS[0], start.x - 10, start.y, start.z, -Math.PI / 2, true);
  const v = 140 / 3.6;
  car.vx = -v;
  car.vz = 0;

  let maxCornerLat = 0;
  for (let i = 0; i < 90; i++) {
    stepVehiclePhysics(car, { throttle: 1, brake: 0, steer: 0, handbrake: false }, track, defaultAssists, 1 / 60);
    maxCornerLat = Math.max(maxCornerLat, maxCornerAbsLat(car, track));
  }
  assert.ok(
    maxCornerLat <= RUNOFF_HALF_WIDTH,
    `Car corner clipped through barrier: maxCornerLat=${maxCornerLat.toFixed(3)}m > ${RUNOFF_HALF_WIDTH}m`,
  );
});

test('reverse perpendicular barrier crash keeps rear wing and bumper strictly inside wall', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0.0);
  // Face left (+X at heading = +PI/2) and reverse straight into right barrier (-X)
  const car = createVehicleState('player', CAR_SPECS[0], start.x - 11, start.y, start.z, Math.PI / 2, true);
  car.gear = -1;
  car.vx = -14;
  car.vz = 0;

  let maxCornerLat = 0;
  for (let i = 0; i < 90; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 0.7, brake: 0, steer: 0, handbrake: false },
      track,
      { abs: true, tcs: true, esc: true, transmission: 'manual' },
      1 / 60,
    );
    maxCornerLat = Math.max(maxCornerLat, maxCornerAbsLat(car, track));
  }
  assert.ok(
    maxCornerLat <= RUNOFF_HALF_WIDTH,
    `Rear clipped through barrier: maxCornerLat=${maxCornerLat.toFixed(3)}m > ${RUNOFF_HALF_WIDTH}m`,
  );
});

test('glancing 30deg barrier impact at 150 km/h deflects cleanly with zero corner clipping', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0.0);
  const car = createVehicleState('player', CAR_SPECS[0], start.x - 11, start.y, start.z, -Math.PI / 6, true);
  const v = 150 / 3.6;
  car.vx = Math.sin(car.heading) * v;
  car.vz = Math.cos(car.heading) * v;

  let maxCornerLat = 0;
  let peakImpact = 0;
  for (let i = 0; i < 90; i++) {
    stepVehiclePhysics(car, { throttle: 0.4, brake: 0, steer: 0, handbrake: false }, track, defaultAssists, 1 / 60);
    maxCornerLat = Math.max(maxCornerLat, maxCornerAbsLat(car, track));
    peakImpact = Math.max(peakImpact, car.lastImpactIntensity);
  }
  assert.ok(maxCornerLat <= RUNOFF_HALF_WIDTH, `Corner clipped on glancing hit: ${maxCornerLat.toFixed(3)}m`);
  assert.ok(peakImpact > 0.2, `Expected positive impact intensity, got ${peakImpact.toFixed(3)}`);
});

test('2D SAT OBB car-to-car nose-to-tail collision prevents overlapping at 3.0m spacing', () => {
  const a = createVehicleState('a', CAR_SPECS[0], 0, 0, 0, 0, true);
  const b = createVehicleState('b', CAR_SPECS[1], 0, 0, 3.0, 0, false);
  a.vz = 15;
  b.vz = 4;

  const impact = resolveCarToCarCollision(a, b);
  assert.ok(impact > 0, 'Expected SAT collision detected at 3.0m nose-to-tail spacing');
  assert.ok(b.z - a.z >= 4.7, `Expected cars separated cleanly >=4.7m, got ${(b.z - a.z).toFixed(2)}m`);
  assert.ok(b.vz > a.vz, 'Trailing faster car should transfer forward momentum');
});

test('4-wheel trail-braking with ABS+ESC at 180 km/h stays controlled without spinning out', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0.0);
  const car = createVehicleState('player', CAR_SPECS[0], start.x, start.y, start.z, Math.atan2(start.tx, start.tz), true);
  const v = 180 / 3.6;
  car.vx = Math.sin(car.heading) * v;
  car.vz = Math.cos(car.heading) * v;
  car.gear = 4;

  let maxDrift = 0;
  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(car, { throttle: 0, brake: 1, steer: 1, handbrake: false }, track, defaultAssists, 1 / 60);
    maxDrift = Math.max(maxDrift, Math.abs(car.driftAngleDeg));
  }
  assert.ok(car.speedKmh < 155, `Expected strong deceleration under trail-braking, got ${car.speedKmh.toFixed(1)} km/h`);
  assert.ok(maxDrift < 25, `Expected controlled trail-braking (<25 deg drift), got ${maxDrift.toFixed(1)} deg`);
});

test('RWD Ferrari 296 GT3 tracks dead straight under 5s full throttle with zero spin-out', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0.0);
  const startHeading = Math.atan2(start.tx, start.tz);
  const car = createVehicleState('player', CAR_SPECS[0], start.x, start.y, start.z, startHeading, true);
  assert.equal(car.spec.drivetrain, 'RWD');

  for (let i = 0; i < 300; i++) {
    stepVehiclePhysics(car, { throttle: 1, brake: 0, steer: 0, handbrake: false }, track, defaultAssists, 1 / 60);
  }
  assert.ok(car.speedKmh > 150, `Expected >150 km/h after 5s straight, got ${car.speedKmh.toFixed(1)}`);
  assert.ok(Math.abs(car.heading - startHeading) < 0.01, `Expected dead-straight heading (<0.01 rad), got ${(car.heading - startHeading).toFixed(4)}`);
  const perpDrift = Math.abs(
    -(car.x - start.x) * Math.cos(startHeading) + (car.z - start.z) * Math.sin(startHeading),
  );
  assert.ok(perpDrift < 0.05, `Expected perpendicular straight-line drift (<0.05 m), got ${perpDrift.toFixed(4)}`);
});

test('engine braking decelerates noticeably faster in 2nd gear than in 6th gear', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0.0);
  const heading = Math.atan2(start.tx, start.tz);
  const v = 100 / 3.6;
  const manualAssists: DrivingAssists = { abs: true, tcs: true, esc: true, transmission: 'manual' };

  const lowGearCar = createVehicleState('low', CAR_SPECS[0], start.x, start.y, start.z, heading, true);
  lowGearCar.vx = Math.sin(heading) * v;
  lowGearCar.vz = Math.cos(heading) * v;
  lowGearCar.gear = 2;
  lowGearCar.rpm = 6500;

  const highGearCar = createVehicleState('high', CAR_SPECS[0], start.x, start.y, start.z, heading, true);
  highGearCar.vx = Math.sin(heading) * v;
  highGearCar.vz = Math.cos(heading) * v;
  highGearCar.gear = 6;
  highGearCar.rpm = 2600;

  for (let i = 0; i < 60; i++) {
    stepVehiclePhysics(lowGearCar, { throttle: 0, brake: 0, steer: 0, handbrake: false }, track, manualAssists, 1 / 60);
    stepVehiclePhysics(highGearCar, { throttle: 0, brake: 0, steer: 0, handbrake: false }, track, manualAssists, 1 / 60);
  }
  assert.ok(
    lowGearCar.speedKmh < highGearCar.speedKmh - 2.0,
    `Expected 2nd gear (${lowGearCar.speedKmh.toFixed(1)}) to engine-brake faster than 6th gear (${highGearCar.speedKmh.toFixed(1)})`,
  );
});

test('aero downforce increases total tire load and lateral grip at 200 km/h vs 60 km/h', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0.0);
  const heading = Math.atan2(start.tx, start.tz);

  const slowCar = createVehicleState('slow', CAR_SPECS[0], start.x, start.y, start.z, heading, true);
  slowCar.vx = Math.sin(heading) * (60 / 3.6);
  slowCar.vz = Math.cos(heading) * (60 / 3.6);
  slowCar.gear = 2;

  const fastCar = createVehicleState('fast', CAR_SPECS[0], start.x, start.y, start.z, heading, true);
  fastCar.vx = Math.sin(heading) * (200 / 3.6);
  fastCar.vz = Math.cos(heading) * (200 / 3.6);
  fastCar.gear = 5;

  for (let i = 0; i < 20; i++) {
    stepVehiclePhysics(slowCar, { throttle: 0.2, brake: 0, steer: 0, handbrake: false }, track, defaultAssists, 1 / 60);
    stepVehiclePhysics(fastCar, { throttle: 0.5, brake: 0, steer: 0, handbrake: false }, track, defaultAssists, 1 / 60);
  }

  const staticWeight = CAR_SPECS[0].massKg * 9.81;
  const slowLoad = slowCar.wheels.reduce((sum, w) => sum + w.loadN, 0);
  const fastLoad = fastCar.wheels.reduce((sum, w) => sum + w.loadN, 0);
  assert.ok(fastLoad > staticWeight + 1500, `Expected significant aero downforce at 200 km/h (${fastLoad.toFixed(0)}N vs ${staticWeight.toFixed(0)}N)`);
  assert.ok(fastLoad > slowLoad + 1200, `Expected much higher load at 200 km/h (${fastLoad.toFixed(0)}N) than 60 km/h (${slowLoad.toFixed(0)}N)`);

  // Verify higher lateral cornering acceleration at 200 km/h once high-speed steering settles
  for (let i = 0; i < 45; i++) {
    stepVehiclePhysics(slowCar, { throttle: 0.2, brake: 0, steer: 1, handbrake: false }, track, defaultAssists, 1 / 60);
    stepVehiclePhysics(fastCar, { throttle: 0.4, brake: 0, steer: 1, handbrake: false }, track, defaultAssists, 1 / 60);
  }
  assert.ok(
    Math.abs(fastCar.accelLat) > Math.abs(slowCar.accelLat),
    `Expected higher aero lateral grip at 200 km/h (${fastCar.accelLat.toFixed(2)} vs ${slowCar.accelLat.toFixed(2)} m/s^2)`,
  );
});

test('ABS triggers absActive and preserves stronger steering response than locked wheels without ABS', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0.0);
  const heading = Math.atan2(start.tx, start.tz);
  const v = 160 / 3.6;

  const absCar = createVehicleState('abs', CAR_SPECS[0], start.x, start.y, start.z, heading, true);
  absCar.vx = Math.sin(heading) * v;
  absCar.vz = Math.cos(heading) * v;
  absCar.gear = 4;

  const noAbsCar = createVehicleState('noabs', CAR_SPECS[0], start.x, start.y, start.z, heading, true);
  noAbsCar.vx = Math.sin(heading) * v;
  noAbsCar.vz = Math.cos(heading) * v;
  noAbsCar.gear = 4;

  let sawAbs = false;
  for (let i = 0; i < 45; i++) {
    stepVehiclePhysics(absCar, { throttle: 0, brake: 1, steer: 1, handbrake: false }, track, { abs: true, tcs: true, esc: true, transmission: 'auto' }, 1 / 60);
    stepVehiclePhysics(noAbsCar, { throttle: 0, brake: 1, steer: 1, handbrake: false }, track, { abs: false, tcs: true, esc: true, transmission: 'auto' }, 1 / 60);
    if (absCar.absActive) sawAbs = true;
  }

  assert.ok(sawAbs, 'Expected ABS to actively intervene during full-brake turn-in');
  assert.ok(
    Math.abs(absCar.heading - heading) > Math.abs(noAbsCar.heading - heading),
    `Expected ABS steering change (${Math.abs(absCar.heading - heading).toFixed(3)}) > locked-wheel no-ABS (${Math.abs(noAbsCar.heading - heading).toFixed(3)})`,
  );
});

test('TCS intervenes on aggressive RWD corner launch and ESC damps forced oversteer', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0.0);
  const heading = Math.atan2(start.tx, start.tz);

  // TCS check: full-throttle 1st gear launch while steering hard
  const tcsCar = createVehicleState('tcs', CAR_SPECS[0], start.x, start.y, start.z, heading, true);
  tcsCar.vx = Math.sin(heading) * 10;
  tcsCar.vz = Math.cos(heading) * 10;
  tcsCar.gear = 1;
  let sawTcs = false;
  for (let i = 0; i < 40; i++) {
    stepVehiclePhysics(tcsCar, { throttle: 1, brake: 0, steer: 1, handbrake: false }, track, { abs: true, tcs: true, esc: true, transmission: 'manual' }, 1 / 60);
    if (tcsCar.tcsActive) sawTcs = true;
  }
  assert.ok(sawTcs, 'Expected TCS to intervene on aggressive 1st-gear RWD corner acceleration');

  // ESC check: inject sudden yaw spin at 140 km/h
  const escOn = createVehicleState('escOn', CAR_SPECS[0], start.x, start.y, start.z, heading, true);
  const escOff = createVehicleState('escOff', CAR_SPECS[0], start.x, start.y, start.z, heading, true);
  for (const c of [escOn, escOff]) {
    c.vx = Math.sin(heading) * (140 / 3.6);
    c.vz = Math.cos(heading) * (140 / 3.6);
    c.gear = 3;
    c.yawRate = -1.6; // Forced clockwise oversteer
  }
  let sawEsc = false;
  for (let i = 0; i < 30; i++) {
    stepVehiclePhysics(escOn, { throttle: 0.2, brake: 0, steer: 0, handbrake: false }, track, { abs: true, tcs: true, esc: true, transmission: 'auto' }, 1 / 60);
    stepVehiclePhysics(escOff, { throttle: 0.2, brake: 0, steer: 0, handbrake: false }, track, { abs: true, tcs: true, esc: false, transmission: 'auto' }, 1 / 60);
    if (escOn.escActive) sawEsc = true;
  }
  assert.ok(sawEsc, 'Expected ESC to actively intervene during forced oversteer');
  assert.ok(
    Math.abs(escOn.yawRate) < Math.abs(escOff.yawRate),
    `Expected ESC ON yaw rate (${Math.abs(escOn.yawRate).toFixed(2)}) < ESC OFF (${Math.abs(escOff.yawRate).toFixed(2)})`,
  );
});

test('aerodynamic slipstream reduces drag behind a close leader and ignores distant or off-line cars', () => {
  const leader = createVehicleState('lead', CAR_SPECS[0], 0, 0, 14, 0, false);
  const follower = createVehicleState('follow', CAR_SPECS[0], 0, 0, 0, 0, true);
  const distant = createVehicleState('far', CAR_SPECS[0], 0, 0, -45, 0, false);
  const offline = createVehicleState('side', CAR_SPECS[0], 5.5, 0, 0, 0, false);
  for (const c of [leader, follower, distant, offline]) {
    c.vz = 55;
    c.speedMs = 55;
    c.speedKmh = 55 * 3.6;
  }

  for (let i = 0; i < 60; i++) {
    updateVehicleSlipstreams([leader, follower, distant, offline], 1 / 60);
  }
  assert.ok(follower.slipstreamFactor > 0.5, `Expected strong slipstream behind close leader, got ${follower.slipstreamFactor.toFixed(3)}`);
  assert.equal(leader.slipstreamFactor, 0, 'Leader should receive zero slipstream');
  assert.equal(distant.slipstreamFactor, 0, 'Distant car beyond max dist should receive zero slipstream');
  assert.equal(offline.slipstreamFactor, 0, 'Off-line car outside corridor should receive zero slipstream');
});

test('downshift triggers exhaust backfirePulse on combustion GT3 cars and stays zero on electric Porsche Mission X', () => {
  const track = new RaceTrack(360);
  const start = track.sampleAt(0);
  const heading = Math.atan2(start.tx, start.tz);
  const manualAssists: DrivingAssists = { abs: true, tcs: true, esc: true, transmission: 'manual' };

  const ferrari = createVehicleState('f', CAR_SPECS[0], start.x, start.y, start.z, heading, true);
  const porsche = createVehicleState('p', CAR_SPECS[3], start.x, start.y, start.z, heading, true);
  for (const c of [ferrari, porsche]) {
    c.vx = Math.sin(heading) * 40;
    c.vz = Math.cos(heading) * 40;
    c.gear = 4;
  }

  stepVehiclePhysics(ferrari, { throttle: 0, brake: 0.4, steer: 0, handbrake: false, shiftDown: true }, track, manualAssists, 1 / 60);
  stepVehiclePhysics(porsche, { throttle: 0, brake: 0.4, steer: 0, handbrake: false, shiftDown: true }, track, manualAssists, 1 / 60);

  assert.equal(ferrari.gear, 3);
  assert.equal(porsche.gear, 3);
  assert.ok(ferrari.backfirePulse > 0.5, `Expected combustion Ferrari backfirePulse > 0.5, got ${ferrari.backfirePulse.toFixed(3)}`);
  assert.equal(porsche.backfirePulse, 0, `Expected electric Porsche backfirePulse === 0, got ${porsche.backfirePulse.toFixed(3)}`);
});

test('All 12 CAR_SPECS accelerate, steer, and brake cleanly with finite physics values', () => {
  assert.equal(CAR_SPECS.length, 12);
  const track = new RaceTrack(360);
  const start = track.getGridTransform(0);
  for (const spec of CAR_SPECS) {
    const car = createVehicleState(spec.id, spec, start.x, start.y, start.z, start.headingRad, true);
    for (let i = 0; i < 120; i++) {
      stepVehiclePhysics(car, { throttle: 1, brake: 0, steer: 0.05, handbrake: false }, track, defaultAssists, 1 / 60);
    }
    assert.ok(Number.isFinite(car.x) && Number.isFinite(car.z) && Number.isFinite(car.speedKmh), `${spec.id} must stay finite under throttle`);
    assert.ok(car.speedKmh > 25, `${spec.id} must accelerate cleanly (got ${car.speedKmh.toFixed(1)} km/h)`);
    const vBeforeBrake = car.speedKmh;
    for (let i = 0; i < 30; i++) {
      stepVehiclePhysics(car, { throttle: 0, brake: 1, steer: 0, handbrake: false }, track, defaultAssists, 1 / 60);
    }
    assert.ok(Number.isFinite(car.speedKmh) && car.speedKmh < vBeforeBrake, `${spec.id} must decelerate under braking`);
  }
});

test('APEX X-1000 HYPER reaches 400+ km/h and stays planted under high-speed cornering', () => {
  const apexSpec = CAR_SPECS.find((c) => c.modelKey === 'apex1000');
  assert.ok(apexSpec, 'apex1000 spec must exist in CAR_SPECS');
  const track = new RaceTrack(360);
  const flatWorld = {
    sampleGround: () => ({ surface: 'asphalt' as const, groundY: 0, slopeX: 0, slopeZ: 0 }),
    resolveCornerCollision: () => null,
    getDistrictName: () => 'TEST SALT FLATS',
  };
  const car = createVehicleState('apex-test', apexSpec, 0, 0, 0, 0, true);
  let maxSpeed = 0;
  // 22 seconds of full throttle on flat open asphalt
  for (let i = 0; i < 22 * 60; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 1, brake: 0, steer: 0, handbrake: false },
      track,
      defaultAssists,
      1 / 60,
      flatWorld,
    );
    if (car.speedKmh > maxSpeed) maxSpeed = car.speedKmh;
  }
  assert.ok(Number.isFinite(maxSpeed) && maxSpeed >= 395, `Expected APEX X-1000 >= 395 km/h (got ${maxSpeed.toFixed(1)} km/h)`);

  // Aggressive steering at 250+ km/h must stay finite, high-grip, and spin-free
  car.vx = 0;
  car.vz = 72; // ~259 km/h straight along +Z
  car.heading = 0;
  car.yawRate = 0;
  car.speedMs = 72;
  car.speedKmh = 72 * 3.6;
  for (let i = 0; i < 90; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 0.7, brake: 0, steer: 0.75, handbrake: false },
      track,
      defaultAssists,
      1 / 60,
      flatWorld,
    );
    assert.ok(Number.isFinite(car.x) && Number.isFinite(car.z) && Number.isFinite(car.yawRate));
    assert.ok(Math.abs(car.rearSlipAngleRad) < 0.75, `Expected no spinout at high speed (rearSlip=${car.rearSlipAngleRad.toFixed(2)})`);
  }
});

test('All 12 CAR_SPECS turn in responsively and stay stable through sustained corners', () => {
  const track = new RaceTrack(360);
  const flatWorld = {
    sampleGround: () => ({ surface: 'asphalt' as const, groundY: 0, slopeX: 0, slopeZ: 0 }),
    resolveCornerCollision: () => null,
    getDistrictName: () => 'SKIDPAD',
  };
  for (const spec of CAR_SPECS) {
    const car = createVehicleState(`turn-${spec.id}`, spec, 0, 0, 0, 0, true);
    car.vz = 32; // ~115 km/h
    car.speedMs = 32;
    car.speedKmh = 32 * 3.6;
    car.gear = 3;
    for (let i = 0; i < 60; i++) {
      stepVehiclePhysics(car, { throttle: 0.55, brake: 0, steer: 0.85, handbrake: false }, track, defaultAssists, 1 / 60, flatWorld);
      assert.ok(Number.isFinite(car.heading) && Number.isFinite(car.yawRate), `${spec.id} finite heading/yawRate`);
    }
    const turnedDeg = Math.abs((car.heading * 180) / Math.PI);
    assert.ok(turnedDeg > 18 && turnedDeg < 130, `${spec.id} expected crisp controlled turn (18..130 deg), got ${turnedDeg.toFixed(1)} deg`);
  }
});

test('Steep 18% uphill slope and concave compression at 300 km/h never sinks below groundY', () => {
  const ferrari = CAR_SPECS[0];
  const track = new RaceTrack(360);
  // Flat valley for z < 40, then smooth concave transition ramping to 18% uphill grade
  const groundHeightAt = (z: number): number => {
    if (z <= 40) return 0;
    if (z < 60) {
      const t = (z - 40) / 20;
      return 0.18 * 10 * t * t; // quadratic concave transition matching slope 0 -> 0.18
    }
    return 0.18 * 10 + 0.18 * (z - 60);
  };
  const groundSlopeAt = (z: number): number => {
    if (z <= 40) return 0;
    if (z < 60) return 0.18 * ((z - 40) / 20);
    return 0.18;
  };
  const slopeWorld = {
    sampleGround: (_x: number, z: number) => ({
      surface: 'asphalt' as const,
      groundY: groundHeightAt(z),
      slopeX: 0,
      slopeZ: groundSlopeAt(z),
    }),
    sampleGroundPure: (_x: number, z: number) => ({
      surface: 'asphalt' as const,
      groundY: groundHeightAt(z),
      slopeX: 0,
      slopeZ: groundSlopeAt(z),
    }),
    resolveCornerCollision: () => null,
    getDistrictName: () => 'EAU ROUGE TEST',
  };

  const car = createVehicleState('spa-slope-test', ferrari, 0, 0, 10, 0, true);
  car.vz = 83.3; // 300 km/h straight along +Z
  car.speedMs = 83.3;
  car.speedKmh = 300;
  car.gear = 6;

  for (let i = 0; i < 90; i++) {
    stepVehiclePhysics(car, { throttle: 1, brake: 0, steer: 0, handbrake: false }, track, defaultAssists, 1 / 60, slopeWorld);
    const exactY = groundHeightAt(car.z);
    assert.ok(car.y >= exactY - 1e-4, `Car sank below asphalt at z=${car.z.toFixed(1)}: y=${car.y.toFixed(3)} < ground=${exactY.toFixed(3)}`);
  }
  assert.ok(car.z > 80, `Car should have climbed well up the hill, got z=${car.z.toFixed(1)}`);
  assert.ok(car.roadPitchRad < -0.14, `Expected nose-up negative roadPitchRad on 18% uphill, got ${car.roadPitchRad.toFixed(3)}`);
});

test('Hungaroring & Spa 1:1 splines form valid closed loops and 3 AI rivals race cleanly for 20s', () => {
  const circuits: ReadonlyArray<{ id: 'hungaroring' | 'spa'; minLen: number; maxLen: number; anchor: { x: number; z: number } }> = [
    { id: 'hungaroring', minLen: 4000, maxLen: 4800, anchor: { x: -222, z: 382.6 } },
    { id: 'spa', minLen: 6500, maxLen: 7500, anchor: { x: -91.82, z: -748.91 } },
  ];

  for (const c of circuits) {
    const tr = createGlbCircuitTrack(c.id, GLB_CIRCUIT_CONTROL_POINTS[c.id], c.anchor);
    assert.ok(
      tr.totalLength >= c.minLen && tr.totalLength <= c.maxLen,
      `${c.id} length ${tr.totalLength.toFixed(0)}m outside [${c.minLen}, ${c.maxLen}]`,
    );
    for (const s of tr.samples) {
      assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z) && Number.isFinite(s.curvature));
    }

    const aiProfiles: readonly AiDriverProfile[] = [
      { name: 'AI 1', personality: 'apex', paceFactor: 1.0, preferredLane: -1.2, aggression: 0.85, seed: 1.1 },
      { name: 'AI 2', personality: 'latebraker', paceFactor: 0.99, preferredLane: 1.2, aggression: 0.85, seed: 2.2 },
      { name: 'AI 3', personality: 'smooth', paceFactor: 0.98, preferredLane: 0.0, aggression: 0.80, seed: 3.3 },
    ];
    const cars = aiProfiles.map((_, i) => {
      const slot = tr.getGridTransform(i);
      const v = createVehicleState(`ai-${c.id}-${i}`, CAR_SPECS[i], slot.x, slot.y, slot.z, slot.headingRad, false);
      v.trackT = slot.t;
      return v;
    });
    const openMock = {
      sampleGround: (x: number, z: number) => {
        const p = tr.project(x, z, 0);
        return { surface: 'asphalt' as const, groundY: p.groundY, slopeX: 0, slopeZ: 0 };
      },
      resolveCornerCollision: () => null,
      getDistrictName: () => c.id.toUpperCase(),
      enforceSplineBarrier: true,
    };

    for (let step = 0; step < 20 * 60; step++) {
      for (let i = 0; i < cars.length; i++) {
        const ctrl = computeAiControls(cars[i], aiProfiles[i], tr, cars, { dt: 1 / 60, difficulty: 'pro' });
        stepVehiclePhysics(cars[i], ctrl, tr, defaultAssists, 1 / 60, openMock);
        assert.ok(Number.isFinite(cars[i].x) && Number.isFinite(cars[i].z), `${c.id} AI-${i} must stay finite`);
      }
    }
    for (let i = 0; i < cars.length; i++) {
      assert.ok(
        cars[i].trackT > 0.08 && cars[i].trackT < 0.5,
        `${c.id} AI-${i} should have progressed cleanly along track spline (trackT=${cars[i].trackT.toFixed(3)})`,
      );
      assert.ok(
        Math.abs(cars[i].lateralOffset) < 6.5,
        `${c.id} AI-${i} should stay near racing corridor (lat=${cars[i].lateralOffset.toFixed(1)}m)`,
      );
    }
  }
});

test('DEFAULT_GAME_SETTINGS defines exactly 20 valid settings', () => {
  assert.equal(GAME_SETTINGS_COUNT, 20);
  assert.equal(Object.keys(DEFAULT_GAME_SETTINGS).length, 20);
  assert.ok(DEFAULT_GAME_SETTINGS.motionBlurIntensity <= 0.25, 'Default motion blur should be minimal');
  assert.equal(DEFAULT_GAME_SETTINGS.glbCircuitAiEnabled, true, 'AI rivals enabled on Spa & Hungaroring by default');
});

test('Critically damped 4-wheel suspension absorbs alternating 7cm curbs at 180 km/h with zero wheel sinking', () => {
  const ferrari = CAR_SPECS[0];
  const track = new RaceTrack(360);
  // Alternating 7 cm rumble curbs on left side (-X) simulating aggressive Les Combes curb riding
  const curbHeight = (x: number, z: number): number => {
    if (x < 0) return Math.floor(z * 1.4) % 2 === 0 ? 0.07 : 0.0;
    return 0;
  };
  const curbWorld = {
    sampleGround: (x: number, z: number) => ({
      surface: x < 0 ? ('curb' as const) : ('asphalt' as const),
      groundY: curbHeight(x, z),
      slopeX: 0,
      slopeZ: 0,
    }),
    sampleGroundPure: (x: number, z: number) => ({
      surface: x < 0 ? ('curb' as const) : ('asphalt' as const),
      groundY: curbHeight(x, z),
      slopeX: 0,
      slopeZ: 0,
    }),
    resolveCornerCollision: () => null,
    getDistrictName: () => 'LES COMBES CURBS',
  };

  const car = createVehicleState('curb-test', ferrari, -0.5, 0, 0, 0, true);
  car.vz = 50; // 180 km/h straight along +Z
  car.speedMs = 50;
  car.speedKmh = 180;
  car.gear = 4;

  const lf = ferrari.wheelbaseM * (1 - ferrari.frontWeightBias);
  const lr = ferrari.wheelbaseM * ferrari.frontWeightBias;
  const halfT = ferrari.trackWidthM * 0.5;
  let maxRollRate = 0;

  for (let i = 0; i < 120; i++) {
    stepVehiclePhysics(car, { throttle: 0.6, brake: 0, steer: 0, handbrake: false }, track, defaultAssists, 1 / 60, curbWorld);
    maxRollRate = Math.max(maxRollRate, Math.abs(car.roadRollVel));
    const sinUp = Math.sin(-car.roadPitchRad);
    const sinLeftUp = Math.sin(car.roadRollRad);
    // Verify all 4 wheels stay strictly above the local curb/asphalt surface (FL/RL = +X left, FR/RR = -X right)
    const wheelChecks = [
      { wx: car.x + halfT, wz: car.z + lf, yOff: lf * sinUp + halfT * sinLeftUp },
      { wx: car.x - halfT, wz: car.z + lf, yOff: lf * sinUp - halfT * sinLeftUp },
      { wx: car.x + halfT, wz: car.z - lr, yOff: -lr * sinUp + halfT * sinLeftUp },
      { wx: car.x - halfT, wz: car.z - lr, yOff: -lr * sinUp - halfT * sinLeftUp },
    ];
    for (const wc of wheelChecks) {
      const roadY = curbHeight(wc.wx, wc.wz);
      const wheelBottomY = car.y + wc.yOff;
      assert.ok(wheelBottomY >= roadY - 1e-4, `Wheel sank below curb at z=${wc.wz.toFixed(1)}: bottom=${wheelBottomY.toFixed(4)} < road=${roadY.toFixed(4)}`);
    }
    assert.equal(car.bodyHeaveM, 0, 'Artificial sine-wave curb bounce must be disabled');
  }
  assert.ok(maxRollRate <= 1.36, `Expected critically damped bounded roll rate, got ${maxRollRate.toFixed(3)} rad/s`);
});

test('Dynamic weight transfer dives on braking and rolls smoothly in corners with positive ground clearance', () => {
  const ferrari = CAR_SPECS[0];
  const track = new RaceTrack(360);
  const flatWorld = {
    sampleGround: () => ({ surface: 'asphalt' as const, groundY: 0, slopeX: 0, slopeZ: 0 }),
    sampleGroundPure: () => ({ surface: 'asphalt' as const, groundY: 0, slopeX: 0, slopeZ: 0 }),
    resolveCornerCollision: () => null,
    getDistrictName: () => 'FLAT',
  };

  const car = createVehicleState('wt-test', ferrari, 0, 0, 0, 0, true);
  car.vz = 55;
  car.speedMs = 55;
  car.speedKmh = 55 * 3.6;
  car.gear = 5;

  for (let i = 0; i < 45; i++) {
    stepVehiclePhysics(car, { throttle: 0, brake: 1, steer: 0.7, handbrake: false }, track, defaultAssists, 1 / 60, flatWorld);
  }
  assert.ok(car.bodyPitchRad > 0.004, `Expected nose-down positive bodyPitchRad under hard braking, got ${car.bodyPitchRad.toFixed(4)}`);
  assert.ok(Math.abs(car.bodyRollRad) > 0.004, `Expected subtle cornering bodyRollRad, got ${car.bodyRollRad.toFixed(4)}`);
  assert.ok(Number.isFinite(car.bodyPitchVel) && Number.isFinite(car.bodyRollVel));
});

test('AAA mouse-flick camera blur stays zero on normal drags and caps cleanly on sudden whips', () => {
  const dt = 1 / 60;
  // Gentle / normal pans must stay 100% razor sharp
  const slow = computeMouseFlickBlurVector(0.5, 0.0, 0, dt, 0.2);
  const medium = computeMouseFlickBlurVector(1.5, 0.4, 0.8, dt, 1.0);
  assert.equal(slow.x, 0);
  assert.equal(slow.y, 0);
  assert.equal(medium.x, 0);
  assert.equal(medium.y, 0);

  // Strong sudden whip triggers subtle directional blur in whip direction
  const whip = computeMouseFlickBlurVector(4.8, 0.0, 0, dt, 0.2);
  const whipMag = Math.hypot(whip.x, whip.y);
  assert.ok(whipMag > 0.001 && whipMag <= RADIAL_BLUR_CONFIG.camBlurMouseMax, `Unexpected whip blur mag: ${whipMag}`);

  // Extreme whip stays strictly clamped below AAA cap
  const extreme = computeMouseFlickBlurVector(25.0, 10.0, 0, dt, 1.0);
  assert.ok(
    Math.hypot(extreme.x, extreme.y) <= RADIAL_BLUR_CONFIG.camBlurMouseMax + 1e-6,
    'Extreme whip must stay strictly capped',
  );

  // Zero setting disables flick blur completely
  const disabled = computeMouseFlickBlurVector(12.0, 0, 0, dt, 0);
  assert.equal(disabled.x, 0);
  assert.equal(disabled.y, 0);
});

test('Multi-layer RPM audio crossfade keeps continuous energy and peaks in order', () => {
  const idle = computeRpmLayerWeights(0.05);
  const low = computeRpmLayerWeights(0.35);
  const mid = computeRpmLayerWeights(0.62);
  const high = computeRpmLayerWeights(0.95);

  assert.ok(idle.idle > 0.9 && idle.high === 0, 'Idle band should dominate low RPM');
  assert.ok(low.low > 0.9 && low.idle === 0, 'Low band should dominate lower-mid RPM');
  assert.ok(mid.mid > 0.9 && mid.low === 0, 'Mid band should dominate upper-mid RPM');
  assert.ok(high.high > 0.9 && high.mid === 0, 'High band should dominate redline RPM');

  for (let i = 0; i <= 40; i++) {
    const r = i / 40;
    const w = computeRpmLayerWeights(r);
    const sum = w.idle + w.low + w.mid + w.high;
    assert.ok(w.idle >= 0 && w.idle <= 1);
    assert.ok(w.low >= 0 && w.low <= 1);
    assert.ok(w.mid >= 0 && w.mid <= 1);
    assert.ok(w.high >= 0 && w.high <= 1);
    assert.ok(sum > 0.65, `RPM energy dropped too low at r=${r.toFixed(2)}: sum=${sum.toFixed(2)}`);
  }

  assert.equal(computeLayerPlaybackRate(0.0, 0.9), 0.72);
  assert.equal(computeLayerPlaybackRate(1.0, 0.1), 1.42);
  assert.ok(Math.abs(computeLayerPlaybackRate(0.5, 0.5) - 1.0) < 1e-6);
});

test('loadGameSettings accepts dash camera perspective and keeps 20 settings', () => {
  const prevWin = (globalThis as { window?: unknown }).window;
  try {
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) =>
          k === SETTINGS_STORAGE_KEY ? JSON.stringify({ cameraMode: 'dash' }) : null,
      },
    };
    const loaded = loadGameSettings();
    assert.equal(loaded.cameraMode, 'dash');
    assert.equal(Object.keys(loaded).length, 20);
  } finally {
    if (prevWin === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWin;
  }
});

test('Off-throttle turn-in produces stronger steering angle (~10-18%) than full throttle', () => {
  const ferrari = CAR_SPECS[0];
  const track = new RaceTrack(360);
  const carOff = createVehicleState('off-thr', ferrari, 0, 0, 0, 0, true);
  const carOn = createVehicleState('on-thr', ferrari, 0, 0, 0, 0, true);
  carOff.vz = 32;
  carOff.speedMs = 32;
  carOff.speedKmh = 115.2;
  carOff.gear = 3;
  carOn.vz = 32;
  carOn.speedMs = 32;
  carOn.speedKmh = 115.2;
  carOn.gear = 3;

  for (let i = 0; i < 12; i++) {
    stepVehiclePhysics(carOff, { throttle: 0.0, brake: 0, steer: 0.9, handbrake: false }, track, defaultAssists, 1 / 60);
    stepVehiclePhysics(carOn, { throttle: 1.0, brake: 0, steer: 0.9, handbrake: false }, track, defaultAssists, 1 / 60);
  }

  const ratio = Math.abs(carOff.steerAngleRad) / Math.max(1e-4, Math.abs(carOn.steerAngleRad));
  assert.ok(ratio >= 1.10 && ratio <= 1.24, `Expected off-throttle steer boost ~10-18%, got ${((ratio - 1) * 100).toFixed(1)}%`);
  assert.equal(DEFAULT_GAME_SETTINGS.baseFov, 58);
});

test('All 5 real 1:1 GLB circuits form valid closed RaceTrack loops and AI rivals drive cleanly', () => {
  const ids = ['hungaroring', 'spa', 'silverstone', 'imola', 'zandvoort'] as const;
  const aiProfile: AiDriverProfile = {
    name: 'Test AI',
    personality: 'smooth',
    paceFactor: 0.98,
    preferredLane: 0.0,
    aggression: 0.7,
    brakeBiasM: 0,
    imperfectionAmp: 0.01,
    seed: 1.5,
  };

  for (const id of ids) {
    const pts = GLB_CIRCUIT_CONTROL_POINTS[id];
    assert.ok(pts && pts.length >= 120, `Expected >= 120 control points for ${id}`);
    const track = createGlbCircuitTrack(id, pts, { x: pts[0].x, z: pts[0].z });
    assert.ok(
      track.totalLength >= 3800 && track.totalLength <= 7500,
      `Expected ${id} length in 3800..7500m, got ${track.totalLength.toFixed(0)}m`,
    );

    // Verify 3 AI rivals spawn and advance cleanly with finite positions and zero NaNs
    for (let slot = 0; slot < 3; slot++) {
      const g = track.getGridTransform(slot);
      const ai = createVehicleState(`ai-${id}-${slot}`, CAR_SPECS[slot], g.x, g.y, g.z, g.headingRad, false);
      const startProgress = ai.trackT;
      for (let step = 0; step < 90; step++) {
        const ctrl = computeAiControls(ai, aiProfile, track, [ai], {
          dt: 1 / 60,
          difficulty: 'medium',
          gapToPlayerMeters: 0,
        });
        stepVehiclePhysics(ai, ctrl, track, defaultAssists, 1 / 60);
      }
      assert.ok(
        Number.isFinite(ai.x) && Number.isFinite(ai.y) && Number.isFinite(ai.z) && Number.isFinite(ai.speedKmh),
        `${id} AI ${slot} produced non-finite state`,
      );
      assert.ok(ai.speedKmh > 15, `${id} AI ${slot} should accelerate cleanly (got ${ai.speedKmh.toFixed(1)} km/h)`);
      assert.notEqual(ai.trackT, startProgress, `${id} AI ${slot} track progress did not advance`);
    }
  }
});

test('Expanded paint palette, 6-language i18n dictionary, and strictly 20 game settings', () => {
  assert.ok(PLAYER_PAINTS.length >= 14, `Expected >= 14 paint presets, got ${PLAYER_PAINTS.length}`);
  const orig = PLAYER_PAINTS.find((p) => p.id === 'silver');
  assert.ok(orig && orig.paintHex === null, 'Original (silver) paint must keep paintHex === null');

  assert.equal(LANGUAGES.length, 6);
  for (const lang of LANGUAGES) {
    const dict = TRANSLATIONS[lang.code];
    assert.ok(dict, `Missing translation dict for ${lang.code}`);
    assert.ok(dict.trackSelect.selectCarBtn.length > 0);
    assert.ok(dict.carSelect.startRaceBtn.length > 0);
    assert.ok(dict.loading.title.length > 0);
    for (let n = 1; n <= 20; n++) {
      assert.ok(dict.settings.items[n]?.label.length > 0, `Missing setting ${n} label in ${lang.code}`);
      assert.ok(dict.settings.items[n]?.desc.length > 0, `Missing setting ${n} desc in ${lang.code}`);
    }
  }

  assert.equal(Object.keys(DEFAULT_GAME_SETTINGS).length, 20);
  assert.equal(GAME_SETTINGS_COUNT, 20);
});

test('All 12 CAR_SPECS expose realistic topSpeedKmh, zeroToHundredSec, and engineLabel specs', () => {
  assert.equal(CAR_SPECS.length, 12);
  for (const spec of CAR_SPECS) {
    assert.ok(spec.topSpeedKmh >= 280 && spec.topSpeedKmh <= 450, `${spec.id} topSpeedKmh out of range: ${spec.topSpeedKmh}`);
    assert.ok(spec.zeroToHundredSec >= 0.8 && spec.zeroToHundredSec <= 4.5, `${spec.id} 0-100 out of range: ${spec.zeroToHundredSec}`);
    assert.ok(spec.engineLabel.trim().length > 0, `${spec.id} missing engineLabel`);
  }
  const silverstonePts = GLB_CIRCUIT_CONTROL_POINTS.silverstone;
  const silverstoneTrack = createGlbCircuitTrack('silverstone', silverstonePts, {
    x: silverstonePts[0].x,
    z: silverstonePts[0].z,
  });
  assert.ok(
    silverstoneTrack.totalLength >= 5500 && silverstoneTrack.totalLength <= 6200,
    `Expected Silverstone length in 5500..6200m, got ${silverstoneTrack.totalLength.toFixed(0)}m`,
  );

  // Zandvoort must run clockwise (signed area > 0 in XZ) starting under the Start/Finish gantry heading South (+Z)
  const zPts = GLB_CIRCUIT_CONTROL_POINTS.zandvoort;
  let zArea2 = 0;
  for (let i = 0; i < zPts.length; i++) {
    const a = zPts[i];
    const b = zPts[(i + 1) % zPts.length];
    zArea2 += a.x * b.z - b.x * a.z;
  }
  assert.ok(zArea2 > 0, `Expected Zandvoort clockwise direction (signedArea > 0), got ${zArea2.toFixed(0)}`);
  assert.ok(Math.hypot(zPts[0].x - 245, zPts[0].z - 1) < 10, `Expected Zandvoort start near (245, 1), got (${zPts[0].x}, ${zPts[0].z})`);
  assert.ok(zPts[1].z > zPts[0].z, `Expected Zandvoort initial heading South (+Z), got z0=${zPts[0].z} -> z1=${zPts[1].z}`);

  // Spa Eau Rouge/Raidillon recorded racing line must stay on the real track corridor between curbs (never drifting onto runoff)
  const spaPts = GLB_CIRCUIT_CONTROL_POINTS.spa;
  const spaTrack = createGlbCircuitTrack('spa', spaPts, { x: spaPts[0].x, z: spaPts[0].z });
  for (const [rx, rz] of [
    [155, -505],
    [172, -470],
  ] as const) {
    const p = spaTrack.project(rx, rz);
    assert.ok(
      Math.abs(p.lateralOffset) < 6.5,
      `Expected Spa Eau Rouge (${rx}, ${rz}) within <6.5m of recorded racing line, got lat=${p.lateralOffset.toFixed(2)}m`,
    );
  }
});

test('Car-to-car rear-end bounce separates OBBs, damages player, reduces top speed above 50%, and resets cleanly', () => {
  const player = createVehicleState('player', CAR_SPECS[0], 0, 0, 0, 0, true);
  const ai = createVehicleState('ai-0', CAR_SPECS[1], 0, 0, 4.4, 0, false);
  player.vz = 120 / 3.6; // 33.3 m/s
  ai.vz = 40 / 3.6; // 11.1 m/s

  const contact: CarCollisionContact = {
    impactSpeedMs: 0,
    intensity: 0,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    nx: 0,
    nz: 0,
    localAX: 0,
    localAY: 0,
    localAZ: 0,
    localBX: 0,
    localBY: 0,
    localBZ: 0,
  };
  const intensity = resolveCarToCarCollision(player, ai, contact);
  assert.ok(intensity > 0.7, `Expected strong collision intensity, got ${intensity}`);
  assert.ok(ai.z - player.z >= 4.74, `OBBs must separate cleanly (gap=${(ai.z - player.z).toFixed(2)}m)`);
  assert.ok(player.vz < 120 / 3.6 - 10, `Player should decelerate sharply after rear-ending AI (vz=${player.vz.toFixed(2)})`);
  assert.ok(ai.vz > 40 / 3.6 + 10, `AI should be bounced forward strongly (vz=${ai.vz.toFixed(2)})`);
  assert.ok(player.damage > 0.25, `Player should accumulate >25% damage on 80 km/h delta impact (got ${player.damage})`);
  assert.ok(ai.damage === 0, 'Only player car tracks repairable player damage');
  assert.ok(contact.localAZ > 1.5, `Contact point on player should be near front nose (localAZ=${contact.localAZ.toFixed(2)})`);

  // Compare full-throttle acceleration over 3s when undamaged vs 92% damaged
  const track = new RaceTrack(360);
  const s = track.sampleAt(0);
  const healthy = createVehicleState('healthy', CAR_SPECS[0], s.x, s.y, s.z, Math.atan2(s.tx, s.tz), true);
  const damaged = createVehicleState('damaged', CAR_SPECS[0], s.x, s.y, s.z, Math.atan2(s.tx, s.tz), true);
  damaged.damage = 0.92;
  healthy.vx = damaged.vx = s.tx * 55;
  healthy.vz = damaged.vz = s.tz * 55;
  healthy.gear = damaged.gear = 5;
  for (let i = 0; i < 360; i++) {
    stepVehiclePhysics(healthy, { throttle: 1, brake: 0, steer: 0, handbrake: false }, track, defaultAssists, 1 / 120);
    stepVehiclePhysics(damaged, { throttle: 1, brake: 0, steer: 0, handbrake: false }, track, defaultAssists, 1 / 120);
  }
  assert.ok(damaged.speedMs < healthy.speedMs - 1.0, `Damaged car (>50%) should accelerate slower (healthy=${healthy.speedKmh.toFixed(1)}, dmg=${damaged.speedKmh.toFixed(1)})`);

  resetVehicleDamage(player);
  assert.equal(player.damage, 0);
  assert.equal(player.damagePullBias, 0);
});

test('Car-to-car side-swipe pushes laterally and induces realistic yaw kick', () => {
  const a = createVehicleState('player', CAR_SPECS[0], 0, 0, 0, 0, true);
  const b = createVehicleState('ai-0', CAR_SPECS[1], 1.95, 0, 0.85, 0, false);
  a.vx = 6.5;
  a.vz = 25;
  b.vx = -2.0;
  b.vz = 25;

  const intensity = resolveCarToCarCollision(a, b);
  assert.ok(intensity > 0.3, `Expected clear side-swipe intensity, got ${intensity}`);
  assert.ok(a.vx < 6.5 - 3, `Side-swipe should bounce player back left (vx=${a.vx.toFixed(2)})`);
  assert.ok(b.vx > -2.0 + 3, `Side-swipe should push AI right (vx=${b.vx.toFixed(2)})`);
  assert.ok(Math.abs(a.yawRate) > 0.01 && Math.abs(b.yawRate) > 0.01, `Side-swipe should induce yaw kick on both cars`);
});

test('Damage cooldown prevents repeated 120Hz scrape ticks from stacking instant 100% damage', () => {
  const player = createVehicleState('player', CAR_SPECS[3], 0, 0, 0, 0, true);
  const ai = createVehicleState('ai-0', CAR_SPECS[0], 0, 0, 4.4, 0, false);
  // First hard impact deals damage and arms cooldown
  player.vz = 28;
  ai.vz = 5;
  resolveCarToCarCollision(player, ai);
  const afterFirstHit = player.damage;
  assert.ok(afterFirstHit > 0.1 && afterFirstHit < 0.45, `First hit damage should be bounded (got ${afterFirstHit})`);

  // Immediate follow-up tick within cooldown must NOT stack more damage
  player.z = 0;
  ai.z = 4.4;
  player.vz = 28;
  ai.vz = 5;
  resolveCarToCarCollision(player, ai);
  assert.equal(player.damage, afterFirstHit, 'Damage must not stack during damageCooldown window');
});

test('Player car has ZERO spline invisible wall on GLB circuits (30m off-spline on open asphalt stays free)', () => {
  const tr = createGlbCircuitTrack('spa', GLB_CIRCUIT_CONTROL_POINTS.spa, { x: -91.82, z: -748.91 });
  const s = tr.sampleAt(0.05);
  const outAngle = Math.atan2(s.rx, s.rz);
  const player = createVehicleState('player', CAR_SPECS[0], s.x, s.y, s.z, outAngle, true);
  player.vx = s.rx * 45;
  player.vz = s.rz * 45;
  player.gear = 3;

  const openMock = {
    sampleGround: (x: number, z: number) => {
      const p = tr.project(x, z, 0);
      return { surface: 'asphalt' as const, groundY: p.groundY, slopeX: 0, slopeZ: 0 };
    },
    resolveCornerCollision: () => null,
    raycastWall: () => null,
    hasGroundAt: () => true,
    getMinTrackY: () => tr.minY,
    getDistrictName: () => 'SPA',
    enforceSplineBarrier: true,
  };

  let maxAbsLat = 0;
  for (let step = 0; step < 120; step++) {
    stepVehiclePhysics(player, { throttle: 1, brake: 0, steer: 0, handbrake: false }, tr, defaultAssists, 1 / 120, openMock);
    maxAbsLat = Math.max(maxAbsLat, Math.abs(player.lateralOffset));
    assert.equal(player.lastImpactIntensity, 0, 'Player must NEVER hit an invisible spline wall on open asphalt');
  }
  assert.ok(
    maxAbsLat > tr.barrierHalfWidth + 10,
    `Expected player to drive freely past barrierHalfWidth (${tr.barrierHalfWidth}m), maxAbsLat=${maxAbsLat.toFixed(1)}m`,
  );
});

test('6 horizontal bumper raycasts bounce player off real 3D wall at 280+ km/h with sparks & damage', () => {
  const tr = createGlbCircuitTrack('spa', GLB_CIRCUIT_CONTROL_POINTS.spa, { x: -91.82, z: -748.91 });
  const player = createVehicleState('player', CAR_SPECS[0], 0, 0, 0, Math.PI * 0.5, true);
  player.vx = 80; // 288 km/h straight toward +X wall at x = 6.0
  player.vz = 0;
  player.gear = 5;

  const wallX = 6.0;
  const wallMock = {
    sampleGround: () => ({ surface: 'asphalt' as const, groundY: 0, slopeX: 0, slopeZ: 0 }),
    resolveCornerCollision: () => null,
    raycastWall: (ox: number, _oy: number, oz: number, dx: number, dz: number, maxDist: number) => {
      if (dx <= 1e-6) return null;
      const t = (wallX - ox) / dx;
      if (t < 0 || t > maxDist) return null;
      return { dist: t, hitX: wallX, hitZ: oz + dz * t, nx: -1, nz: 0 };
    },
    hasGroundAt: () => true,
    getMinTrackY: () => -10,
    getDistrictName: () => 'SPA',
    enforceSplineBarrier: true,
  };

  let sawBounce = false;
  for (let step = 0; step < 120; step++) {
    stepVehiclePhysics(player, { throttle: 1, brake: 0, steer: 0, handbrake: false }, tr, defaultAssists, 1 / 120, wallMock);
    if (player.lastImpactIntensity > 0.25) sawBounce = true;
    assert.ok(player.x < wallX + 0.05, `Player tunneled past real 3D wall x=${wallX}: got x=${player.x.toFixed(2)}`);
  }
  assert.ok(sawBounce, 'Expected real 3D wall hit via horizontal bumper raycast');
  assert.ok(player.damage > 0, 'Expected real 3D wall impact to register bodywork damage');
});

test('Front- and rear-center bumper raycasts bounce off a 0.8 m wide central obstacle without tunneling', () => {
  const tr = createGlbCircuitTrack('spa', GLB_CIRCUIT_CONTROL_POINTS.spa, { x: -91.82, z: -748.91 });
  const makeCentralObstacleMock = (wallZ: number, nx: number, nz: number, observedOy: number[]) => ({
    sampleGround: () => ({ surface: 'asphalt' as const, groundY: 0, slopeX: 0, slopeZ: 0 }),
    resolveCornerCollision: () => null,
    raycastWall: (ox: number, oy: number, oz: number, dx: number, dz: number, maxDist: number) => {
      observedOy.push(oy);
      if (oy < 0.35 || oy > 1.2) return null;
      if (Math.abs(dz) <= 1e-6) return null;
      const t = (wallZ - oz) / dz;
      if (t < 0 || t > maxDist) return null;
      const hitX = ox + dx * t;
      if (hitX < -0.4 || hitX > 0.4) return null;
      return { dist: t, hitX, hitZ: wallZ, nx, nz };
    },
    hasGroundAt: () => true,
    getMinTrackY: () => -10,
    getDistrictName: () => 'SPA',
    enforceSplineBarrier: true,
  });

  // 1. Front impact at 144 km/h (40 m/s) straight into 0.8 m wide central obstacle at z = 6.0
  const frontOy: number[] = [];
  const frontMock = makeCentralObstacleMock(6.0, 0, -1, frontOy);
  const player = createVehicleState('player-front', CAR_SPECS[0], 0, 0, 0, 0, true);
  player.vz = 40;
  player.speedMs = 40;
  player.gear = 3;

  let sawFrontBounce = false;
  let sawVelocityReversal = false;
  for (let step = 0; step < 40; step++) {
    stepVehiclePhysics(player, { throttle: 1, brake: 0, steer: 0, handbrake: false }, tr, defaultAssists, 1 / 120, frontMock);
    if (player.lastImpactIntensity > 0.25) {
      sawFrontBounce = true;
      if (player.vz < 0) sawVelocityReversal = true;
    }
    assert.ok(
      player.z <= 6.0 - CAR_COLLISION_BOX.halfFront + 0.05,
      `Front nose tunneled past 0.8 m central obstacle at z=6.0: got z=${player.z.toFixed(3)}`,
    );
  }
  assert.ok(sawFrontBounce, 'Expected physical bounce off 0.8 m central obstacle via front-center raycast');
  assert.ok(sawVelocityReversal, 'Expected forward velocity to reverse (vz < 0) on central impact');
  assert.ok(player.damage > 0, 'Expected front-center obstacle impact to register bodywork damage');
  assert.ok(frontOy.length > 0 && frontOy.every((oy) => oy === WALL_RAYCAST_HEIGHT_M), 'Expected all rays at WALL_RAYCAST_HEIGHT_M');

  // 2. Rear impact reversing (-20 m/s) straight into 0.8 m wide central obstacle at z = -6.0
  const rearOy: number[] = [];
  const rearMock = makeCentralObstacleMock(-6.0, 0, 1, rearOy);
  const reverser = createVehicleState('player-rear', CAR_SPECS[0], 0, 0, 0, 0, true);
  reverser.vz = -20;
  reverser.speedMs = 20;
  reverser.gear = -1;
  const manualAssists: DrivingAssists = { ...defaultAssists, transmission: 'manual' };

  let sawRearBounce = false;
  for (let step = 0; step < 40; step++) {
    stepVehiclePhysics(reverser, { throttle: 0.5, brake: 0, steer: 0, handbrake: false }, tr, manualAssists, 1 / 120, rearMock);
    if (reverser.lastImpactIntensity > 0.25) sawRearBounce = true;
    assert.ok(
      reverser.z >= -6.0 + CAR_COLLISION_BOX.halfRear - 0.05,
      `Rear tail tunneled past 0.8 m central obstacle at z=-6.0: got z=${reverser.z.toFixed(3)}`,
    );
  }
  assert.ok(sawRearBounce, 'Expected physical bounce off 0.8 m central obstacle via rear-center raycast');
  assert.ok(reverser.damage > 0, 'Expected rear-center obstacle impact to register bodywork damage');
  assert.ok(rearOy.length > 0 && rearOy.every((oy) => oy === WALL_RAYCAST_HEIGHT_M), 'Expected all rays at WALL_RAYCAST_HEIGHT_M');
});

test('Forward map-edge ground probe gently blocks void drop and minTrackY recovers fall', () => {
  const tr = createGlbCircuitTrack('spa', GLB_CIRCUIT_CONTROL_POINTS.spa, { x: -91.82, z: -748.91 });
  const player = createVehicleState('player', CAR_SPECS[0], 0, 0, 0, 0, true);
  player.vz = 15;
  player.lastSafeX = 0;
  player.lastSafeY = 0;
  player.lastSafeZ = 0;

  // Map mesh ends at z = 4.0
  const edgeMock = {
    sampleGround: () => ({ surface: 'asphalt' as const, groundY: 0, slopeX: 0, slopeZ: 0 }),
    resolveCornerCollision: () => null,
    hasGroundAt: (_x: number, z: number) => z <= 4.0,
    getMinTrackY: () => -5,
    getDistrictName: () => 'SPA',
  };
  for (let step = 0; step < 60; step++) {
    stepVehiclePhysics(player, { throttle: 1, brake: 0, steer: 0, handbrake: false }, tr, defaultAssists, 1 / 120, edgeMock);
  }
  assert.ok(player.z < 4.5, `Expected forward map-edge ground probe to stop car before void z=4.0, got z=${player.z.toFixed(2)}`);

  // Narrow 1.4 m mesh seam/gap (z in (2.0, 3.4)) must NOT stop the car thanks to the 4.5 m lookahead probe
  const playerGap = createVehicleState('player-gap', CAR_SPECS[0], 0, 0, 0, 0, true);
  playerGap.vz = 15;
  playerGap.lastSafeX = 0;
  playerGap.lastSafeY = 0;
  playerGap.lastSafeZ = 0;
  const seamGapMock = {
    sampleGround: () => ({ surface: 'asphalt' as const, groundY: 0, slopeX: 0, slopeZ: 0 }),
    resolveCornerCollision: () => null,
    hasGroundAt: (_x: number, z: number) => z <= 2.0 || z >= 3.4,
    getMinTrackY: () => -5,
    getDistrictName: () => 'HUNGARORING',
  };
  for (let step = 0; step < 60; step++) {
    stepVehiclePhysics(playerGap, { throttle: 1, brake: 0, steer: 0, handbrake: false }, tr, defaultAssists, 1 / 120, seamGapMock);
  }
  assert.ok(
    playerGap.z > 5.0 && playerGap.vz > 10,
    `Expected car to drive smoothly across a narrow 1.4 m floor seam without braking to 0, got z=${playerGap.z.toFixed(2)}, vz=${playerGap.vz.toFixed(2)}`,
  );
});

test('customTrackLines JSON export and useExactLine keep idealLaneOffset strictly at 0', () => {
  const pts = GLB_CIRCUIT_CONTROL_POINTS.spa;
  const json = formatCustomLineJson('spa', pts.slice(0, 15));
  const parsed = JSON.parse(json) as { circuitId: string; spacingM: number; pointCount: number; points: Array<{ x: number; y: number; z: number }> };
  assert.equal(parsed.circuitId, 'spa');
  assert.equal(parsed.spacingM, RECORD_SAMPLE_SPACING_M);
  assert.equal(parsed.pointCount, 15);
  assert.equal(parsed.points.length, 15);

  const exactTrack = createGlbCircuitTrack('spa', pts, { x: pts[0].x, z: pts[0].z }, { useExactLine: true });
  for (const s of exactTrack.samples) {
    assert.equal(s.idealLaneOffset, 0, 'useExactLine must follow recorded points with zero lateral offset');
  }
});

test('Perfected standard recorded circuits (spa, hungaroring, imola) form seamless uniform exact loops with valid braking profiles', () => {
  const recorded: ReadonlyArray<{
    id: 'spa' | 'hungaroring' | 'imola';
    anchor: { x: number; z: number };
    minLen: number;
    maxLen: number;
  }> = [
    { id: 'spa', anchor: { x: -91.82, z: -748.91 }, minLen: 6850, maxLen: 7100 },
    { id: 'hungaroring', anchor: { x: -222.0, z: 382.6 }, minLen: 4200, maxLen: 4450 },
    { id: 'imola', anchor: { x: 203.7, z: -384.6 }, minLen: 4780, maxLen: 5000 },
  ];

  for (const c of recorded) {
    const pts = GLB_CIRCUIT_CONTROL_POINTS[c.id];
    const n = pts.length;
    assert.ok(n >= 550, `${c.id} expected dense perfected spline (>=550 pts), got ${n}`);

    let minSeg = Infinity;
    let maxSeg = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      minSeg = Math.min(minSeg, d);
      maxSeg = Math.max(maxSeg, d);
    }
    assert.ok(minSeg >= 5.5, `${c.id} has duplicate/tight segment ${minSeg.toFixed(2)}m`);
    assert.ok(maxSeg <= 8.5, `${c.id} has gap segment ${maxSeg.toFixed(2)}m`);

    // Seam turn angle at wrap boundary must be smooth (< 15°)
    const pPrev = pts[n - 1];
    const pCurr = pts[0];
    const pNext = pts[1];
    const v1x = pCurr.x - pPrev.x;
    const v1z = pCurr.z - pPrev.z;
    const v2x = pNext.x - pCurr.x;
    const v2z = pNext.z - pCurr.z;
    const seamDeg =
      Math.abs(Math.atan2(v1x * v2z - v1z * v2x, v1x * v2x + v1z * v2z)) * (180 / Math.PI);
    assert.ok(seamDeg < 15, `${c.id} seam kink too sharp: ${seamDeg.toFixed(2)}°`);

    // Default createGlbCircuitTrack must honor exact line where enabled (spa, imola)
    // and bounded out-in-out ideal line inside track corridor where enabled (hungaroring)
    const tr = createGlbCircuitTrack(c.id, pts, c.anchor);
    const exactLine = isExactGlbCircuitLine(c.id);
    assert.ok(
      tr.totalLength >= c.minLen && tr.totalLength <= c.maxLen,
      `${c.id} length ${tr.totalLength.toFixed(1)}m outside [${c.minLen}..${c.maxLen}]`,
    );
    let minRecSpeed = Infinity;
    let maxRecSpeed = 0;
    let maxAbsIdealOffset = 0;
    for (const s of tr.samples) {
      if (exactLine) {
        assert.equal(s.idealLaneOffset, 0, `${c.id} standard recorded line must keep idealLaneOffset === 0`);
      } else {
        assert.ok(
          Math.abs(s.idealLaneOffset) <= 2.05 && Math.abs(s.idealLaneOffset) < tr.trackHalfWidth * 0.35,
          `${c.id} out-in-out idealLaneOffset (${s.idealLaneOffset.toFixed(2)}m) must stay safely inside corridor`,
        );
      }
      maxAbsIdealOffset = Math.max(maxAbsIdealOffset, Math.abs(s.idealLaneOffset));
      minRecSpeed = Math.min(minRecSpeed, s.recommendedSpeedMs);
      maxRecSpeed = Math.max(maxRecSpeed, s.recommendedSpeedMs);
    }
    if (!exactLine) {
      assert.ok(
        maxAbsIdealOffset >= 1.2,
        `${c.id} expected active out-in-out racing line (maxAbsIdealOffset=${maxAbsIdealOffset.toFixed(2)}m)`,
      );
    }
    assert.ok(maxRecSpeed >= 75, `${c.id} expected full-throttle straight speed >= 75 m/s, got ${maxRecSpeed.toFixed(1)}`);
    assert.ok(minRecSpeed <= 42, `${c.id} expected tight-corner braking speed <= 42 m/s, got ${minRecSpeed.toFixed(1)}`);
  }
});

test('Emergency Y safety net recovers car when falling >5m below track elevation', () => {
  const tr = createGlbCircuitTrack('spa', GLB_CIRCUIT_CONTROL_POINTS.spa, { x: -91.82, z: -748.91 });
  const s = tr.sampleAt(0.02);
  const player = createVehicleState('player', CAR_SPECS[0], s.x, s.y, s.z, Math.atan2(s.tx, s.tz), true);
  player.lastSafeX = s.x;
  player.lastSafeY = s.y;
  player.lastSafeZ = s.z;
  player.lastSafeHeading = Math.atan2(s.tx, s.tz);

  // Drop car 12m beneath the road in mock collider
  const voidMock = {
    sampleGround: () => ({ surface: 'asphalt' as const, groundY: s.y - 12, slopeX: 0, slopeZ: 0 }),
    resolveCornerCollision: () => null,
    getDistrictName: () => 'SPA',
  };
  player.y = s.y - 12;
  player.wheelGroundY = [s.y - 12, s.y - 12, s.y - 12, s.y - 12];
  player.vy = -18;
  player.vx = 10;
  stepVehiclePhysics(player, { throttle: 0, brake: 0, steer: 0, handbrake: false }, tr, defaultAssists, 1 / 120, voidMock);

  assert.ok(Math.abs(player.y - s.y) < 0.5, `Expected Y safety net to restore near ${s.y.toFixed(2)}, got ${player.y.toFixed(2)}`);
  assert.equal(player.vx, 0, 'Expected velocity zeroed after emergency teleport');
  assert.equal(player.vy, 0, 'Expected vertical velocity zeroed after emergency teleport');
});

test('3 AI rivals complete a full lap cleanly on all 5 GLB circuits inside track corridor', () => {
  const circuits: ReadonlyArray<{
    id: 'hungaroring' | 'spa' | 'silverstone' | 'imola' | 'zandvoort';
    anchor: { x: number; z: number };
  }> = [
    { id: 'hungaroring', anchor: { x: -222.0, z: 382.6 } },
    { id: 'spa', anchor: { x: -91.82, z: -748.91 } },
    { id: 'silverstone', anchor: { x: -371.1, z: 219.0 } },
    { id: 'imola', anchor: { x: 203.7, z: -384.6 } },
    { id: 'zandvoort', anchor: { x: 245.0, z: 1.0 } },
  ];

  const profiles: readonly AiDriverProfile[] = [
    { name: 'AI 1', personality: 'apex', paceFactor: 1.0, preferredLane: -1.4, aggression: 0.80, seed: 1.1 },
    { name: 'AI 2', personality: 'latebraker', paceFactor: 0.99, preferredLane: 1.4, aggression: 0.82, seed: 2.2 },
    { name: 'AI 3', personality: 'smooth', paceFactor: 0.98, preferredLane: 0.0, aggression: 0.75, seed: 3.3 },
  ];

  for (const c of circuits) {
    const tr = createGlbCircuitTrack(c.id, GLB_CIRCUIT_CONTROL_POINTS[c.id], c.anchor);
    const openMock = {
      sampleGround: (x: number, z: number) => {
        const p = tr.project(x, z, 0);
        return { surface: 'asphalt' as const, groundY: p.groundY, slopeX: 0, slopeZ: 0 };
      },
      resolveCornerCollision: () => null,
      getDistrictName: () => c.id.toUpperCase(),
      enforceSplineBarrier: true,
    };
    const cars = profiles.map((_, i) => {
      const slot = tr.getGridTransform(i);
      const v = createVehicleState(`ai-${c.id}-${i}`, CAR_SPECS[i], slot.x, slot.y, slot.z, slot.headingRad, false);
      v.trackT = slot.t;
      return v;
    });
    const prevT = cars.map((v) => v.trackT);
    const totalProgress = cars.map(() => 0);
    const hardLimit = tr.trackHalfWidth + 1.8;

    // Simulate up to 240s at 60Hz (dt=1/60 runs 2×120Hz substeps internally) until all 3 finish >= 1.0 full lap
    for (let step = 0; step < 240 * 60; step++) {
      let allDone = true;
      for (let i = 0; i < cars.length; i++) {
        if (totalProgress[i] < 1.0) allDone = false;
        const ctrl = computeAiControls(cars[i], profiles[i], tr, cars, { dt: 1 / 60, difficulty: 'pro' });
        stepVehiclePhysics(cars[i], ctrl, tr, defaultAssists, 1 / 60, openMock);
        let dtProg = cars[i].trackT - prevT[i];
        if (dtProg < -0.5) dtProg += 1;
        if (dtProg > 0.5) dtProg -= 1;
        totalProgress[i] += dtProg;
        prevT[i] = cars[i].trackT;
        assert.ok(Number.isFinite(cars[i].x) && Number.isFinite(cars[i].z));
        assert.ok(
          Math.abs(cars[i].lateralOffset) <= hardLimit + 0.1,
          `${c.id} AI-${i} exceeded bot corridor: lat=${cars[i].lateralOffset.toFixed(2)}m > ${hardLimit.toFixed(2)}m`,
        );
      }
      if (allDone) break;
    }
    for (let i = 0; i < cars.length; i++) {
      assert.ok(
        totalProgress[i] >= 1.0,
        `${c.id} AI-${i} failed to complete 1 full lap (progress=${totalProgress[i].toFixed(3)})`,
      );
    }
  }
});

test('Curb wall-collision fix: raised bumper raycasts clear curbs with zero bounce and exclude non-wall names', () => {
  assert.ok(
    WALL_RAYCAST_HEIGHT_M >= 0.60 && WALL_RAYCAST_HEIGHT_M <= 0.75,
    `Expected WALL_RAYCAST_HEIGHT_M in [0.60, 0.75], got ${WALL_RAYCAST_HEIGHT_M}`,
  );

  // Case-insensitive exclusion filter for curbs & ground surfaces
  for (const name of [
    'Curb_new.001',
    'KERB_RED_WHITE',
    'rumble_left',
    'edge_strip',
    'Road_Main',
    'asphalt.001',
    'grass_outer',
    'gravel_trap',
    'Terrain_Hills',
    'runoff_east',
  ]) {
    assert.equal(isExcludedWallName(name), true, `Expected "${name}" to be excluded from wall collision`);
  }

  // Real vertical walls / guardrails / tire stacks must stay collidable
  for (const wall of ['guardrail_01', 'armco_outer', 'tire_wall', 'concrete_barrier', 'pit_fence']) {
    assert.equal(isExcludedWallName(wall), false, `Expected "${wall}" to stay collidable`);
  }

  // Driving full throttle across a curb whose geometry ends at 0.30m must NEVER trigger a wall raycast bounce
  const tr = createGlbCircuitTrack('spa', GLB_CIRCUIT_CONTROL_POINTS.spa, { x: -91.82, z: -748.91 });
  const player = createVehicleState('player', CAR_SPECS[0], 0, 0, 0, 0, true);
  player.vz = 55;
  player.speedMs = 55;
  player.gear = 4;

  const observedRayHeights: number[] = [];
  const curbMock = {
    sampleGround: () => ({ surface: 'curb' as const, groundY: 0, slopeX: 0, slopeZ: 0 }),
    resolveCornerCollision: () => null,
    raycastWall: (_ox: number, oy: number) => {
      observedRayHeights.push(oy);
      // Simulate low curb mesh strictly below 0.35m: raised raycast sails over cleanly
      if (oy > 0.35) return null;
      return { dist: 0.4, hitX: 0, hitZ: 1, nx: 0, nz: -1 };
    },
    hasGroundAt: () => true,
    getMinTrackY: () => -10,
    getDistrictName: () => 'SPA',
  };

  for (let step = 0; step < 60; step++) {
    stepVehiclePhysics(player, { throttle: 1, brake: 0, steer: 0, handbrake: false }, tr, defaultAssists, 1 / 120, curbMock);
    assert.equal(player.lastImpactIntensity, 0, 'Curb must never cause wall bounce');
    assert.equal(player.damage, 0, 'Curb must never cause bodywork damage');
  }
  assert.ok(observedRayHeights.length > 0);
  for (const oy of observedRayHeights) {
    assert.ok(oy >= 0.60, `Expected bumper ray height >= 0.60m, got ${oy.toFixed(3)}m`);
  }
});

test('GT7 lighting preset & Zandvoort Coming Soon lock across all 6 languages', () => {
  const day = TIME_OF_DAY_PRESETS.afternoon;
  const sunElevDeg = (Math.asin(day.sunDir.y) * 180) / Math.PI;
  assert.ok(sunElevDeg >= 28 && sunElevDeg <= 35, `Expected day sun elevation 28-35°, got ${sunElevDeg.toFixed(1)}°`);
  assert.equal(day.sunColor, 0xfff0d6);
  assert.ok(day.sunIntensity >= 2.1 && day.sunIntensity <= 2.7);
  assert.equal(day.hemiSky, 0x8fb8f0);
  assert.equal(day.hemiGround, 0x302d28);
  assert.ok(day.hemiIntensity >= 0.35 && day.hemiIntensity <= 0.55);
  assert.ok(day.exposure >= 0.88 && day.exposure <= 1.02);
  assert.ok(day.bloomThreshold >= 1.4 && day.bloomThreshold <= 1.7);
  assert.ok(day.envIntensity >= 0.4 && day.envIntensity <= 0.65);
  assert.ok(day.headlightIntensity > 0 && day.headlightIntensity <= 0.1);
  assert.ok(day.fogDensity >= 0.00055 && day.fogDensity <= 0.00085);

  const night = TIME_OF_DAY_PRESETS.night;
  assert.ok(night.exposure >= 0.95 && night.exposure <= 1.05);
  assert.equal(night.rimColor, 0x6f95d4);
  assert.ok(night.rimIntensity >= 0.45 && night.rimIntensity <= 0.70);
  assert.ok(night.bloomThreshold >= 1.6 && night.bloomThreshold <= 2.1);
  assert.ok(night.bloomStrength >= 0.18 && night.bloomStrength <= 0.30);

  assert.equal(isCircuitComingSoon('zandvoort'), true);
  for (const playable of ['hungaroring', 'spa', 'silverstone', 'imola'] as const) {
    assert.equal(isCircuitComingSoon(playable), false, `${playable} must remain playable`);
  }
  for (const lang of LANGUAGES) {
    assert.ok(TRANSLATIONS[lang.code].trackSelect.comingSoon.length > 0, `Missing comingSoon in ${lang.code}`);
  }
  assert.equal(GAME_SETTINGS_COUNT, 20);
  assert.equal(DEFAULT_GAME_SETTINGS.shadowQuality, 'high');
});

test('GT7 radial wheel motion blur crossfade, anti-wagon-wheel rate, and lockup sharpening', () => {
  assert.equal(WHEEL_BLUR_START_KMH, 25);
  assert.equal(WHEEL_BLUR_FULL_KMH, 95);
  assert.equal(computeWheelBlurFactor(0), 0);
  assert.equal(computeWheelBlurFactor(25), 0);
  assert.equal(computeWheelBlurFactor(95), 1);
  assert.equal(computeWheelBlurFactor(280), 1);

  const mid = computeWheelBlurFactor(60);
  assert.ok(mid > 0.4 && mid < 0.6, `Expected mid crossfade ~0.5 at 60 km/h, got ${mid.toFixed(3)}`);
  assert.ok(computeWheelBlurFactor(45) < mid && mid < computeWheelBlurFactor(75));

  // Anti-wagon-wheel spin rate strictly increases forward and stays safely bounded below Nyquist aliasing
  let prevRate = 0;
  for (const spd of [10, 40, 95, 180, 320]) {
    const rate = computeAntiWagonWheelSpinRate(spd);
    assert.ok(rate > prevRate && rate <= 12.0, `Unexpected anti-wagon-wheel rate ${rate.toFixed(2)} at ${spd} km/h`);
    prevRate = rate;
  }

  // Hard braking without ABS locks wheels so wheelSpeedKmh drops toward 0 (spokes sharpen back!) while car still moves
  const tr = createGlbCircuitTrack('spa', GLB_CIRCUIT_CONTROL_POINTS.spa, { x: -91.82, z: -748.91 });
  const car = createVehicleState('lockup', CAR_SPECS[0], 0, 0, 0, 0, true);
  car.vz = 36; // 130 km/h
  car.speedMs = 36;
  car.speedKmh = 129.6;
  car.gear = 4;
  for (const w of car.wheels) w.wheelSpeedKmh = 130;

  const noAbsAssists: DrivingAssists = { abs: false, tcs: true, esc: true, transmission: 'auto' };
  for (let i = 0; i < 18; i++) {
    stepVehiclePhysics(car, { throttle: 0, brake: 1, steer: 0, handbrake: true }, tr, noAbsAssists, 1 / 60);
  }
  assert.ok(car.speedKmh > 60, `Car should still be moving fast (got ${car.speedKmh.toFixed(1)} km/h)`);
  assert.ok(
    car.wheels[2].wheelSpeedKmh < 20 && car.wheels[3].wheelSpeedKmh < 20,
    `Locked rear wheels must drop below blur threshold (RL=${car.wheels[2].wheelSpeedKmh.toFixed(1)}, RR=${car.wheels[3].wheelSpeedKmh.toFixed(1)})`,
  );
  assert.equal(computeWheelBlurFactor(car.wheels[2].wheelSpeedKmh), 0, 'Locked wheel must show crisp 3D spokes');
});

test('All 4 GT7 lighting presets (DAY, GOLDEN HOUR, OVERCAST, NIGHT) and 6-language overcast label', () => {
  const modes = ['afternoon', 'golden', 'overcast', 'night'] as const;
  for (const m of modes) {
    const p = TIME_OF_DAY_PRESETS[m];
    assert.ok(p, `Missing preset ${m}`);
    assert.ok(p.envIntensity > 0.3 && p.envIntensity <= 1.5);
    assert.ok(p.bloomThreshold >= 1.1 && p.bloomThreshold <= 2.1);
    assert.ok(p.fogDensity >= 0.00055 && p.fogDensity <= 0.0010);
  }
  const overcast = TIME_OF_DAY_PRESETS.overcast;
  assert.equal(overcast.overcastFactor, 1.0);
  assert.ok(overcast.hemiIntensity > overcast.sunIntensity * 0.8, 'Overcast must use strong diffuse sky fill');
  assert.ok(overcast.envIntensity >= 1.2, 'Overcast must deliver strong silver clearcoat reflections');

  const goldElevDeg = (Math.asin(TIME_OF_DAY_PRESETS.golden.sunDir.y) * 180) / Math.PI;
  assert.ok(goldElevDeg >= 10 && goldElevDeg <= 14, `Expected Golden Hour ~12° sun, got ${goldElevDeg.toFixed(1)}°`);

  for (const lang of LANGUAGES) {
    assert.ok(TRANSLATIONS[lang.code].time.overcast.length > 0, `Missing time.overcast in ${lang.code}`);
  }
  assert.equal(GAME_SETTINGS_COUNT, 20);
});

test('All 12 cars define unique authentic 3D headlight signatures and matching beam colors', () => {
  assert.equal(Object.keys(CAR_CONFIGS).length, 12);
  for (const [key, cfg] of Object.entries(CAR_CONFIGS)) {
    assert.ok(cfg.headlightSpec, `Missing headlightSpec on ${key}`);
    assert.ok(
      ['native', 'lambo-y', 'supra-gt300', 'corvette-c8r', 'none'].includes(cfg.headlightSpec.style),
      `Invalid headlight style on ${key}: ${cfg.headlightSpec.style}`,
    );
  }

  // F1 car has zero headlights
  assert.equal(CAR_CONFIGS.rb22.headlightSpec.style, 'none');

  // Bespoke sculpted 3D headlight assemblies for GLBs without native emissive light materials
  assert.equal(CAR_CONFIGS.lamborghini.headlightSpec.style, 'lambo-y');
  assert.equal(CAR_CONFIGS.supra.headlightSpec.style, 'supra-gt300');
  assert.equal(CAR_CONFIGS.corvette.headlightSpec.style, 'corvette-c8r');

  // Iconic motorsport color temperatures
  assert.equal(CAR_CONFIGS.ferrari.headlightSpec.mainColor, 0xffd644); // Le Mans endurance yellow
  assert.equal(CAR_CONFIGS.bmwm4.headlightSpec.mainColor, 0xffcc1a); // CSL golden-yellow Angel Eyes
  assert.equal(CAR_CONFIGS.supra.headlightSpec.mainColor, 0xffcf33); // Super GT300 endurance yellow
  assert.notEqual(CAR_CONFIGS.bmwm4.headlightSpec.mainColor, CAR_CONFIGS.mustang24.headlightSpec.mainColor);
  assert.notEqual(CAR_CONFIGS.apex1000.headlightSpec.mainColor, CAR_CONFIGS.porsche992.headlightSpec.mainColor);

  // Clean neutral/cool LED white or refined GT3 warm-white beam colors (zero yellow-green haze)
  for (const [key, cfg] of Object.entries(CAR_CONFIGS)) {
    if (cfg.headlightSpec.style === 'none') continue;
    assert.ok(
      cfg.headlightSpec.beamColor === 0xeef5ff || cfg.headlightSpec.beamColor === 0xfff0d4 || cfg.headlightSpec.beamColor === 0xd6f4ff,
      `Unexpected beamColor on ${key}: 0x${cfg.headlightSpec.beamColor.toString(16)}`,
    );
  }

  // Calibrated per-time-of-day road illumination throw (anti-glare night cap)
  assert.ok(TIME_OF_DAY_PRESETS.afternoon.headlightIntensity > 0);
  assert.ok(TIME_OF_DAY_PRESETS.overcast.headlightIntensity > TIME_OF_DAY_PRESETS.afternoon.headlightIntensity);
  assert.ok(TIME_OF_DAY_PRESETS.golden.headlightIntensity > TIME_OF_DAY_PRESETS.overcast.headlightIntensity);
  assert.ok(TIME_OF_DAY_PRESETS.night.headlightIntensity > TIME_OF_DAY_PRESETS.golden.headlightIntensity);
  assert.ok(TIME_OF_DAY_PRESETS.night.headlightIntensity <= 5.2);

  // Mustang rear taillight material must not overlap with front headlight mainMaterials
  assert.ok(!CAR_CONFIGS.mustang.headlightSpec.mainMaterials?.includes('mat_306'));

  // Every car defines valid rear taillight (or center F1 rain light) offsets behind the rear axle
  for (const [key, cfg] of Object.entries(CAR_CONFIGS)) {
    assert.ok(cfg.taillightOffsets.length >= 1, `Missing taillightOffsets on ${key}`);
    for (const [, , oz] of cfg.taillightOffsets) {
      assert.ok(oz < -1.5, `Expected rear taillight z < -1.5 on ${key}, got ${oz}`);
    }
  }
});

test('Global tire grip scale is raised by ~12.5% (1.26) for every vehicle', () => {
  assert.ok(
    HANDLING_CONFIG.tires.globalGripScale >= 1.23 && HANDLING_CONFIG.tires.globalGripScale <= 1.30,
    `Expected globalGripScale in [1.23, 1.30], got ${HANDLING_CONFIG.tires.globalGripScale}`,
  );
  assert.equal(HANDLING_CONFIG.tires.globalGripScale, 1.26);
});

test('Zero-hitch runtime invariants: wheel blur transitions & all 4 time-of-day presets valid', () => {
  // Confirm wheel blur smoothly transitions across <25, 25–95, and >95 km/h
  assert.equal(computeWheelBlurFactor(WHEEL_BLUR_START_KMH - 5), 0);
  const mid = computeWheelBlurFactor((WHEEL_BLUR_START_KMH + WHEEL_BLUR_FULL_KMH) * 0.5);
  assert.ok(mid > 0.3 && mid < 0.7, `Expected mid blur factor ~0.5, got ${mid}`);
  assert.equal(computeWheelBlurFactor(WHEEL_BLUR_FULL_KMH + 10), 1);

  // Confirm all 4 lighting presets used for boot PMREM pre-baking are defined cleanly
  for (const mode of ['afternoon', 'golden', 'overcast', 'night'] as const) {
    assert.ok(TIME_OF_DAY_PRESETS[mode], `Missing TIME_OF_DAY_PRESETS.${mode}`);
    assert.ok(TIME_OF_DAY_PRESETS[mode].envIntensity > 0);
  }
});

test('#T-008: 3 pro AI rivals stay within track limits with zero barrier hits or hard resets on Silverstone, Imola, Hungaroring, and Spa', () => {
  const circuits: ReadonlyArray<{
    id: 'silverstone' | 'imola' | 'hungaroring' | 'spa';
    anchor: { x: number; z: number };
  }> = [
    { id: 'silverstone', anchor: { x: -371.1, z: 219.0 } },
    { id: 'imola', anchor: { x: 203.7, z: -384.6 } },
    { id: 'hungaroring', anchor: { x: -222.0, z: 382.6 } },
    { id: 'spa', anchor: { x: -91.82, z: -748.91 } },
  ];

  const profiles: readonly AiDriverProfile[] = [
    { name: 'S. Rossi', personality: 'latebraker', paceFactor: 0.985, preferredLane: 1.9, aggression: 0.92, brakeBiasM: -4.5, imperfectionAmp: 0.028, seed: 2.7 },
    { name: 'K. Takahashi', personality: 'smooth', paceFactor: 0.97, preferredLane: 0.1, aggression: 0.65, brakeBiasM: 2.5, imperfectionAmp: 0.012, seed: 4.3 },
    { name: 'A. Weber', personality: 'apex', paceFactor: 1.0, preferredLane: -1.7, aggression: 0.78, brakeBiasM: -2.5, imperfectionAmp: 0.014, seed: 1.1 },
  ];
  const rivalSpecs = [CAR_SPECS[1], CAR_SPECS[2], CAR_SPECS[3]];
  const totalSteps = 110 * 60;

  for (const c of circuits) {
    const tr = createGlbCircuitTrack(c.id, GLB_CIRCUIT_CONTROL_POINTS[c.id], c.anchor);
    const openMock = {
      sampleGround: (x: number, z: number) => ({
        surface: 'asphalt' as const,
        groundY: tr.project(x, z, 0).groundY,
        slopeX: 0,
        slopeZ: 0,
      }),
      resolveCornerCollision: () => null,
      getDistrictName: () => c.id.toUpperCase(),
      enforceSplineBarrier: true,
    };

    const cars = rivalSpecs.map((spec, i) => {
      const slot = tr.getGridTransform(i);
      const v = createVehicleState(`ai-${c.id}-${i}`, spec, slot.x, slot.y, slot.z, slot.headingRad, false);
      v.trackT = slot.t;
      return v;
    });

    let maxAbsLat = 0;
    let barrierHitTicks = 0;
    let hardResets = 0;

    for (let step = 0; step < totalSteps; step++) {
      for (let i = 0; i < cars.length; i++) {
        const v = cars[i];
        const prevTimer = v.aiHardResetTimer;
        const prevX = v.x;
        const prevZ = v.z;
        const ctrl = computeAiControls(v, profiles[i], tr, cars, {
          dt: 1 / 60,
          difficulty: 'pro',
          openWorld: openMock,
        });
        if (prevTimer >= 2.45 && v.aiHardResetTimer === 0 && Math.hypot(v.x - prevX, v.z - prevZ) > 0.5) {
          hardResets++;
        }
        stepVehiclePhysics(v, ctrl, tr, defaultAssists, 1 / 60, openMock);
        const absLat = Math.abs(v.lateralOffset);
        if (absLat > maxAbsLat) maxAbsLat = absLat;
        if (absLat >= tr.trackHalfWidth + 1.75) barrierHitTicks++;
      }
    }

    assert.equal(hardResets, 0, `${c.id} expected 0 hard resets, got ${hardResets}`);
    assert.equal(barrierHitTicks, 0, `${c.id} expected 0 barrier hits, got ${barrierHitTicks}`);
    assert.ok(
      maxAbsLat <= tr.trackHalfWidth + 0.5,
      `${c.id} AI exceeded track limits: maxAbsLat=${maxAbsLat.toFixed(2)}m > ${(tr.trackHalfWidth + 0.5).toFixed(2)}m`,
    );
  }
});

test('#T-008: AI hard-reset uses openWorld ground height and synchronizes wheelGroundY[0..3] and chassis velocities', () => {
  const tr = createGlbCircuitTrack('imola', GLB_CIRCUIT_CONTROL_POINTS.imola, { x: 203.7, z: -384.6 });
  const sample = tr.sampleAt(0.25);
  const expectedY = sample.y + 4.25;
  const openMock = {
    sampleGround: () => ({
      surface: 'asphalt' as const,
      groundY: expectedY,
      slopeX: 0,
      slopeZ: 0,
    }),
    resolveCornerCollision: () => null,
    getDistrictName: () => 'IMOLA',
    enforceSplineBarrier: true,
  };

  const ai = createVehicleState('ai-reset', CAR_SPECS[0], sample.x, sample.y, sample.z, Math.atan2(sample.tx, sample.tz), false);
  ai.trackT = 0.25;
  ai.speedKmh = 0;
  ai.wheelGroundY = [-5, -5, -5, -5];
  ai.roadPitchRad = 0.2;
  ai.roadPitchVel = 1.5;
  ai.roadRollRad = -0.1;
  ai.roadRollVel = -1.2;
  ai.bodyPitchRad = 0.05;
  ai.bodyPitchVel = 0.8;
  ai.bodyRollRad = -0.04;
  ai.bodyRollVel = -0.7;

  const profile: AiDriverProfile = {
    name: 'Reset Test',
    personality: 'apex',
    paceFactor: 1.0,
    preferredLane: 0,
    aggression: 0.75,
  };

  // Advance past the 2.5s hard-reset threshold
  for (let i = 0; i < 160; i++) {
    computeAiControls(ai, profile, tr, [ai], { dt: 1 / 60, difficulty: 'pro', openWorld: openMock });
  }

  assert.equal(ai.y, expectedY, `Expected reset ai.y=${expectedY}, got ${ai.y}`);
  assert.deepEqual(
    ai.wheelGroundY,
    [expectedY, expectedY, expectedY, expectedY],
    'Expected wheelGroundY[0..3] synced to openWorld ground height on hard reset',
  );
  assert.equal(ai.roadPitchRad, 0);
  assert.equal(ai.roadPitchVel, 0);
  assert.equal(ai.roadRollRad, 0);
  assert.equal(ai.roadRollVel, 0);
  assert.equal(ai.bodyPitchRad, 0);
  assert.equal(ai.bodyPitchVel, 0);
  assert.equal(ai.bodyRollRad, 0);
  assert.equal(ai.bodyRollVel, 0);
});

test('#T-001: Imola collidable prop allowlist excludes brake boards and vegetation', () => {
  for (const key of ['ArmcoSection', 'TireStack', 'CatchFenceSection', 'MarshalPost']) {
    assert.ok(COLLIDABLE_IMOLA_PROP_KEYS.has(key), `Expected ${key} to be collidable`);
  }
  for (const key of [
    'BrakeBoard50',
    'BrakeBoard100',
    'BrakeBoard150',
    'CypressTree',
    'BroadleafTree',
    'ScrubCluster',
  ]) {
    assert.equal(COLLIDABLE_IMOLA_PROP_KEYS.has(key), false, `Expected ${key} to be non-collidable`);
  }
});

test('#T-001: Y-slab footprint clips tall vertical quads and ignores overhead overhang and low skirt', () => {
  const geo = new THREE.BufferGeometry();
  // 1) Vertical fence quad spanning y=0.02..3.24 (no vertices inside [0.42, 1.45])
  // 2) Overhead canopy overhang at y=2.40..3.26 extending z to +0.80
  // 3) Low ground skirt at y=-0.10..0.25 extending x to +2.50
  const verts = new Float32Array([
    // Vertical quad (2 triangles): x in [-2, 2], y in [0.02, 3.24], z = 0.04
    -2, 0.02, 0.04, 2, 0.02, 0.04, 2, 3.24, 0.04,
    -2, 0.02, 0.04, 2, 3.24, 0.04, -2, 3.24, 0.04,
    // Overhead canopy: y in [2.40, 3.26], z in [0.04, 0.80]
    -1, 2.40, 0.04, 1, 2.40, 0.80, 1, 3.26, 0.80,
    // Low skirt: y in [-0.10, 0.25], x in [-2.50, 2.50]
    -2.5, -0.10, -0.5, 2.5, -0.10, 0.5, 2.5, 0.25, 0.5,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));

  const fp = computeGeometriesSlabFootprint([geo]);
  assert.ok(fp !== null, 'Expected non-null slab footprint for tall vertical quad');
  assert.ok(Math.abs(fp.minX - -2) < 1e-4, `Expected minX=-2, got ${fp.minX}`);
  assert.ok(Math.abs(fp.maxX - 2) < 1e-4, `Expected maxX=2, got ${fp.maxX}`);
  assert.ok(Math.abs(fp.minZ - 0.04) < 1e-4, `Expected minZ=0.04, got ${fp.minZ}`);
  assert.ok(Math.abs(fp.maxZ - 0.04) < 1e-4, `Expected maxZ=0.04, got ${fp.maxZ}`);
  geo.dispose();
});

test('#T-001: buildPropWorldWallSegments matches Three.js Y-rotation transform and pads thin barriers', () => {
  const thinFootprint = { minX: -2.0, maxX: 2.0, minZ: 0.04, maxZ: 0.04 };
  const inst = { x: 15.5, y: 3.2, z: -22.0, rotY: 0.73, scaleX: 1.15, scaleY: 1.0, scaleZ: 1.05 };
  const segs = buildPropWorldWallSegments(thinFootprint, inst);
  assert.equal(segs.length, 4, 'Expected 4 closed perimeter wall segments');

  // Verify slab elevation offsets
  for (const s of segs) {
    assert.ok(Math.abs(s.minY - (inst.y + IMOLA_PROP_SLAB_LO)) < 1e-6);
    assert.ok(Math.abs(s.maxY - (inst.y + IMOLA_PROP_SLAB_HI)) < 1e-6);
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    assert.ok(len >= 0.239, `Expected padded segment length >= 0.24m, got ${len}`);
  }

  // Verify closed loop connectivity
  for (let i = 0; i < 4; i++) {
    const a = segs[i];
    const b = segs[(i + 1) % 4];
    assert.ok(Math.hypot(a.bx - b.ax, a.bz - b.az) < 1e-6, 'Perimeter segments must form a closed loop');
  }

  // Verify corner coordinates match THREE.Matrix4().makeRotationY(rotY)
  const expectedMat = new THREE.Matrix4().makeRotationY(inst.rotY);
  const lx0 = -2.0 * inst.scaleX;
  const lx1 = 2.0 * inst.scaleX;
  const midZ = 0.04 * inst.scaleZ;
  const lz0 = midZ - 0.12;
  const lz1 = midZ + 0.12;
  const expectedCorners = [
    new THREE.Vector3(lx0, 0, lz0),
    new THREE.Vector3(lx1, 0, lz0),
    new THREE.Vector3(lx1, 0, lz1),
    new THREE.Vector3(lx0, 0, lz1),
  ].map((v) => v.applyMatrix4(expectedMat).add(new THREE.Vector3(inst.x, 0, inst.z)));

  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(segs[i].ax - expectedCorners[i].x) < 1e-5);
    assert.ok(Math.abs(segs[i].az - expectedCorners[i].z) < 1e-5);
  }
});

test('#T-001: Registered Imola props stop a 140 km/h car physically and honor corridor/dedup/clear guards', () => {
  const wallIndex = createWallCollisionGrid();

  // Blocked segment (corridor or asphalt/curb) must be rejected without mutating grid
  const rejected = wallIndex.addSegment(-2, 10, 2, 10, 0.42, 1.45, () => true);
  assert.equal(rejected, false, 'Expected blocked segment to be rejected');
  assert.equal(wallIndex.getSegmentCount(), 0);

  // Register representative TireStack, ArmcoSection, CatchFenceSection, and MarshalPost instances
  const props: ReadonlyArray<{
    fp: { minX: number; maxX: number; minZ: number; maxZ: number };
    inst: { x: number; y: number; z: number; rotY: number; scaleX: number; scaleY: number; scaleZ: number };
  }> = [
    { fp: { minX: -1.3, maxX: 1.3, minZ: -0.53, maxZ: 0.475 }, inst: { x: 0, y: 0, z: 20, rotY: 0, scaleX: 1, scaleY: 1, scaleZ: 1 } },
    { fp: { minX: -2.0, maxX: 2.0, minZ: -0.1, maxZ: 0.14 }, inst: { x: 20, y: 0, z: 20, rotY: 0.4, scaleX: 1, scaleY: 1, scaleZ: 1 } },
    { fp: { minX: -2.0, maxX: 2.0, minZ: 0.04, maxZ: 0.04 }, inst: { x: 40, y: 0, z: 20, rotY: -0.5, scaleX: 1, scaleY: 1, scaleZ: 1 } },
    { fp: { minX: -1.78, maxX: 1.78, minZ: -1.109, maxZ: 1.18 }, inst: { x: 60, y: 0, z: 20, rotY: 0.8, scaleX: 1, scaleY: 1, scaleZ: 1 } },
  ];

  let added = 0;
  for (const p of props) {
    for (const s of buildPropWorldWallSegments(p.fp, p.inst)) {
      if (wallIndex.addSegment(s.ax, s.az, s.bx, s.bz, s.minY, s.maxY)) added++;
    }
  }
  assert.equal(added, 16, 'Expected 4 closed segments per prop template (16 total)');
  assert.equal(wallIndex.getSegmentCount(), 16);

  // Duplicate registration must be deduplicated
  const firstSeg = buildPropWorldWallSegments(props[0].fp, props[0].inst)[0];
  assert.equal(wallIndex.addSegment(firstSeg.ax, firstSeg.az, firstSeg.bx, firstSeg.bz, firstSeg.minY, firstSeg.maxY), false);
  assert.equal(wallIndex.getSegmentCount(), 16);

  // Drive a car at ~140 km/h straight into the TireStack centered at (0, 0, 20)
  const tr = createGlbCircuitTrack('imola', GLB_CIRCUIT_CONTROL_POINTS.imola, { x: 203.7, z: -384.6 });
  const openWorld = {
    sampleGround: () => ({ surface: 'asphalt' as const, groundY: 0, slopeX: 0, slopeZ: 0 }),
    resolveCornerCollision: (x: number, z: number, carX?: number, carZ?: number, carY?: number) =>
      wallIndex.resolveCorner(x, z, carX ?? x, carZ ?? z, carY ?? 0),
    raycastWall: (ox: number, oy: number, oz: number, dx: number, dz: number, maxDist: number) =>
      wallIndex.raycast(ox, oy, oz, dx, dz, maxDist),
    hasGroundAt: () => true,
    getMinTrackY: () => -10,
    getDistrictName: () => 'TEST',
    enforceSplineBarrier: true,
  };

  const car = createVehicleState('prop-hit-test', CAR_SPECS[0], 0, 0, 10, 0, true);
  car.vz = 140 / 3.6;
  car.speedMs = car.vz;
  car.speedKmh = 140;
  car.gear = 4;

  let hitWall = false;
  let maxZ = car.z;
  for (let step = 0; step < 60; step++) {
    stepVehiclePhysics(car, { throttle: 0.5, brake: 0, steer: 0, handbrake: false }, tr, defaultAssists, 1 / 60, openWorld);
    if (car.lastImpactSpeedMs > 0) hitWall = true;
    if (car.z > maxZ) maxZ = car.z;
  }

  assert.equal(hitWall, true, 'Expected car to physically collide with TireStack prop');
  assert.ok(car.damage > 0, `Expected impact damage > 0, got ${car.damage}`);
  assert.ok(maxZ < 20.0, `Car tunneled past TireStack at z=20 (maxZ=${maxZ.toFixed(2)})`);
  assert.ok(car.speedKmh < 110, `Expected significant speed drop after impact, got ${car.speedKmh.toFixed(1)} km/h`);

  // clearDedup and clear reset state cleanly
  wallIndex.clearDedup();
  assert.equal(wallIndex.getSegmentCount(), 16);
  wallIndex.clear();
  assert.equal(wallIndex.getSegmentCount(), 0);
});

test('Supra GT300 engineLabel is 5.4L V8 GT300', () => {
  const supra = CAR_SPECS.find((c) => c.modelKey === 'supra');
  assert.ok(supra, 'Expected supra spec in CAR_SPECS');
  assert.equal(supra.engineLabel, '5.4L V8 GT300');
});

test('VehicleState telemetry fields: defaults, revLimiterActive, shiftCutActive, wheelLockIntensity, wheelSpinIntensity, impactKind, wallScrapeIntensity', () => {
  const tr = createGlbCircuitTrack('imola', GLB_CIRCUIT_CONTROL_POINTS.imola, { x: 203.7, z: -384.6 });
  const spec = CAR_SPECS.find((c) => c.modelKey === 'supra')!;
  const start = tr.samples[0];
  const car = createVehicleState('tel-test', spec, start.x, start.y, start.z, Math.atan2(start.tx, start.tz), true);

  // Defaults
  assert.equal(car.revLimiterActive, false);
  assert.equal(car.shiftCutActive, false);
  assert.equal(car.wheelLockIntensity, 0);
  assert.equal(car.wheelSpinIntensity, 0);
  assert.equal(car.impactKind, 'none');
  assert.equal(car.wallScrapeIntensity, 0);

  // revLimiterActive near maxRpm (match wheel speed in gear 6 so RPM stays at redline)
  const fwdXInit = Math.sin(car.heading);
  const fwdZInit = Math.cos(car.heading);
  car.vx = fwdXInit * 95;
  car.vz = fwdZInit * 95;
  car.speedMs = 95;
  car.speedKmh = 95 * 3.6;
  car.rpm = spec.maxRpm - 50;
  car.gear = 6;
  stepVehiclePhysics(
    car,
    { throttle: 1, brake: 0, steer: 0, handbrake: false },
    tr,
    { ...defaultAssists },
    1 / 60,
  );
  assert.equal(car.revLimiterActive, true, 'Expected revLimiterActive when RPM >= maxRpm - 140');

  // shiftCutActive when shiftCooldown > 0
  car.shiftCooldown = 0.12;
  stepVehiclePhysics(
    car,
    { throttle: 1, brake: 0, steer: 0, handbrake: false },
    tr,
    { ...defaultAssists },
    1 / 60,
  );
  assert.equal(car.shiftCutActive, true, 'Expected shiftCutActive while shiftCooldown > 0');

  // wheelLockIntensity under hard no-ABS braking
  const fwdX = Math.sin(car.heading);
  const fwdZ = Math.cos(car.heading);
  car.vx = fwdX * 45;
  car.vz = fwdZ * 45;
  car.speedMs = 45;
  car.speedKmh = 45 * 3.6;
  let maxLock = 0;
  for (let i = 0; i < 20; i++) {
    stepVehiclePhysics(
      car,
      { throttle: 0, brake: 1, steer: 0, handbrake: false },
      tr,
      { ...defaultAssists, abs: false },
      1 / 60,
    );
    if (car.wheelLockIntensity > maxLock) maxLock = car.wheelLockIntensity;
  }
  assert.ok(maxLock > 0 && maxLock <= 1, `Expected wheelLockIntensity in (0, 1], got ${maxLock}`);

  // wheelSpinIntensity stays in [0, 1] under full throttle from low speed
  car.vx = fwdX * 10;
  car.vz = fwdZ * 10;
  car.speedMs = 10;
  car.speedKmh = 36;
  car.gear = 1;
  car.shiftCooldown = 0;
  stepVehiclePhysics(
    car,
    { throttle: 1, brake: 0, steer: 0, handbrake: false },
    tr,
    { ...defaultAssists, tcs: false },
    1 / 60,
  );
  assert.ok(car.wheelSpinIntensity >= 0 && car.wheelSpinIntensity <= 1, `Expected wheelSpinIntensity in [0, 1], got ${car.wheelSpinIntensity}`);

  // Wall impact sets impactKind='wall' and wallScrapeIntensity > 0, then decays
  const rx = start.rx;
  const rz = start.rz;
  car.x = start.x + rx * (tr.barrierHalfWidth + 1);
  car.z = start.z + rz * (tr.barrierHalfWidth + 1);
  car.vx = start.tx * 20 + rx * 6;
  car.vz = start.tz * 20 + rz * 6;
  stepVehiclePhysics(car, { throttle: 0, brake: 0, steer: 0, handbrake: false }, tr, defaultAssists, 1 / 60);
  assert.equal(car.impactKind, 'wall');
  assert.ok(car.wallScrapeIntensity >= 0 && car.wallScrapeIntensity <= 1, `Expected wallScrapeIntensity in [0, 1], got ${car.wallScrapeIntensity}`);

  // Wall scrape intensity decays to 0 when off the wall
  car.wallScrapeIntensity = 0.8;
  car.x = start.x;
  car.z = start.z;
  stepVehiclePhysics(car, { throttle: 0, brake: 0, steer: 0, handbrake: false }, tr, defaultAssists, 1 / 60);
  assert.equal(car.impactKind, 'none');
  assert.ok(car.wallScrapeIntensity < 0.8 && car.wallScrapeIntensity >= 0, 'Expected wallScrapeIntensity to decay when off the wall');

  // Car-to-car impact sets impactKind='car'
  const other = createVehicleState('tel-other', spec, start.x, start.y, start.z + 1.5, 0, false);
  car.x = start.x;
  car.z = start.z;
  car.heading = 0;
  car.vx = 0;
  car.vz = 15;
  other.vx = 0;
  other.vz = 0;
  resolveCarToCarCollision(car, other);
  assert.equal(car.impactKind, 'car');
  assert.equal(other.impactKind, 'car');
});

test('Racing AI: clean corner overtaking and multi-car lateral avoidance without rear-ending', () => {
  const tr = new RaceTrack(360, 'alpine-gp');
  const s0 = tr.sampleAt(0.11);
  const s1 = tr.sampleAt(0.11 + 22 / tr.totalLength);
  const ai = createVehicleState('ai-pass', CAR_SPECS[0], s0.x, s0.y, s0.z, Math.atan2(s0.tx, s0.tz), false);
  const slow = createVehicleState('slow-player', CAR_SPECS[2], s1.x, s1.y, s1.z, Math.atan2(s1.tx, s1.tz), true);
  ai.trackT = s0.t;
  slow.trackT = s1.t;
  ai.vx = s0.tx * 34;
  ai.vz = s0.tz * 34;
  slow.vx = s1.tx * 16;
  slow.vz = s1.tz * 16;

  let passed = false;
  let maxImpact = 0;
  for (let k = 0; k < 360; k++) {
    const cAi = computeAiControls(
      ai,
      { name: 'A. Weber', personality: 'apex', paceFactor: 1.0, preferredLane: -1.5, aggression: 0.85 },
      tr,
      [ai, slow],
      { dt: 1 / 60, difficulty: 'pro' },
    );
    const cSlow = computeAiControls(
      slow,
      { name: 'Slow', personality: 'smooth', paceFactor: 0.55, preferredLane: 0, aggression: 0.5 },
      tr,
      [slow],
      { dt: 1 / 60, difficulty: 'easy' },
    );
    stepVehiclePhysics(ai, cAi, tr, defaultAssists, 1 / 60);
    stepVehiclePhysics(slow, cSlow, tr, defaultAssists, 1 / 60);
    maxImpact = Math.max(maxImpact, resolveCarToCarCollision(ai, slow));
    if (ai.trackT > slow.trackT + 0.005 && ai.trackT < 0.5) {
      passed = true;
      break;
    }
  }
  assert.ok(passed, 'Expected AI to cleanly overtake slower car through medium corner');
  assert.ok(maxImpact < 0.05, `Expected clean corner pass without rear-end collision (maxImpact=${maxImpact.toFixed(3)})`);

  // Multi-car lane selection: blocker ahead at center (lat=0, 12m), second rival occupying left (-3.4m, 14m) -> must choose RIGHT (+1)
  const st = tr.sampleAt(0.01);
  const stBlk = tr.sampleAt(0.01 + 12 / tr.totalLength);
  const stLeft = tr.sampleAt(0.01 + 14 / tr.totalLength);
  const chaser = createVehicleState('multi-ai', CAR_SPECS[0], st.x, st.y, st.z, Math.atan2(st.tx, st.tz), false);
  const blk = createVehicleState('multi-blk', CAR_SPECS[2], stBlk.x, stBlk.y, stBlk.z, Math.atan2(stBlk.tx, stBlk.tz), false);
  const leftCar = createVehicleState(
    'multi-left',
    CAR_SPECS[1],
    stLeft.x + stLeft.rx * -3.4,
    stLeft.y,
    stLeft.z + stLeft.rz * -3.4,
    Math.atan2(stLeft.tx, stLeft.tz),
    false,
  );
  chaser.trackT = st.t;
  blk.trackT = stBlk.t;
  leftCar.trackT = stLeft.t;
  blk.lateralOffset = 0;
  leftCar.lateralOffset = -3.4;
  chaser.vx = st.tx * 36;
  chaser.vz = st.tz * 36;
  chaser.speedMs = 36;
  blk.vx = stBlk.tx * 18;
  blk.vz = stBlk.tz * 18;
  leftCar.vx = stLeft.tx * 22;
  leftCar.vz = stLeft.tz * 22;

  computeAiControls(
    chaser,
    { name: 'Chaser', personality: 'apex', paceFactor: 1.0, preferredLane: -0.5, aggression: 0.85 },
    tr,
    [chaser, blk, leftCar],
    { dt: 1 / 60, difficulty: 'pro' },
  );
  assert.equal(chaser.aiPassSide, 1, 'Expected AI to choose open RIGHT lane when LEFT lane is occupied by a second car');
});

test('Racing AI: smooth cornering/braking without excessive brake chatter and distinct driver styles', () => {
  const tr = new RaceTrack(360, 'alpine-gp');
  const runStyle = (profile: AiDriverProfile) => {
    const g = tr.getGridTransform(0);
    const v = createVehicleState(`style-${profile.personality}`, CAR_SPECS[0], g.x, g.y, g.z, g.headingRad, false);
    let brakeFlips = 0;
    let prevBrk = false;
    let prevT = v.trackT;
    let laps = 0;
    const latTrace: number[] = [];
    for (let s = 0; s < 2400; s++) {
      const c = computeAiControls(v, profile, tr, [v], { dt: 1 / 60, difficulty: 'pro', gapToPlayerMeters: 0 });
      const brk = c.brake > 0.08;
      if (brk !== prevBrk) brakeFlips++;
      prevBrk = brk;
      stepVehiclePhysics(v, c, tr, defaultAssists, 1 / 60);
      let dtP = v.trackT - prevT;
      if (dtP < -0.5) dtP += 1;
      if (dtP > 0.5) dtP -= 1;
      laps += dtP;
      prevT = v.trackT;
      if (s % 40 === 0) latTrace.push(v.lateralOffset);
    }
    return { brakeFlips, flipsPerLap: brakeFlips / Math.max(0.5, laps), latTrace };
  };

  const apex = runStyle({ name: 'Apex', personality: 'apex', paceFactor: 1.0, preferredLane: -1.6, aggression: 0.8, brakeBiasM: -2.0, imperfectionAmp: 0.014, seed: 1.1 });
  const late = runStyle({ name: 'Late', personality: 'latebraker', paceFactor: 1.0, preferredLane: 1.7, aggression: 0.92, brakeBiasM: -5.0, imperfectionAmp: 0.022, seed: 2.7 });
  const smooth = runStyle({ name: 'Smooth', personality: 'smooth', paceFactor: 1.0, preferredLane: 0.1, aggression: 0.65, brakeBiasM: 2.5, imperfectionAmp: 0.012, seed: 4.3 });

  assert.ok(apex.flipsPerLap < 38, `Expected smooth braking without mid-corner chatter, got ${apex.flipsPerLap.toFixed(1)} flips/lap`);
  assert.ok(smooth.flipsPerLap < 38, `Expected smooth driver minimal brake chatter, got ${smooth.flipsPerLap.toFixed(1)} flips/lap`);

  let meanAbsDiff = 0;
  for (let i = 0; i < apex.latTrace.length; i++) {
    meanAbsDiff += Math.abs(apex.latTrace[i] - late.latTrace[i]);
  }
  meanAbsDiff /= apex.latTrace.length;
  assert.ok(meanAbsDiff > 0.8, `Expected distinct driving lines between apex and latebraker (mean diff=${meanAbsDiff.toFixed(2)}m)`);
});

test('Racing AI: fair difficulty scaling (easy < medium < pro) without obvious rubberbanding', () => {
  const tr = new RaceTrack(360, 'alpine-gp');
  const measurePace = (difficulty: 'easy' | 'medium' | 'pro', gapToPlayerMeters: number) => {
    const g = tr.getGridTransform(0);
    const v = createVehicleState(`pace-${difficulty}`, CAR_SPECS[0], g.x, g.y, g.z, g.headingRad, false);
    let speedSum = 0;
    for (let s = 0; s < 2400; s++) {
      const c = computeAiControls(
        v,
        { name: 'AI', personality: 'apex', paceFactor: 1.0, preferredLane: 0, aggression: 0.8 },
        tr,
        [v],
        { dt: 1 / 60, difficulty, gapToPlayerMeters },
      );
      stepVehiclePhysics(v, c, tr, defaultAssists, 1 / 60);
      speedSum += v.speedKmh;
    }
    return speedSum / 2400;
  };

  const easy = measurePace('easy', 0);
  const medium = measurePace('medium', 0);
  const pro = measurePace('pro', 0);
  const proBehind = measurePace('pro', -250);
  const proAhead = measurePace('pro', 250);
  const medBehind = measurePace('medium', -250);

  assert.ok(medium > easy + 4.5, `Expected Medium (${medium.toFixed(1)}) clearly faster than Easy (${easy.toFixed(1)})`);
  assert.ok(pro > medium + 3.0, `Expected Pro (${pro.toFixed(1)}) clearly faster than Medium (${medium.toFixed(1)})`);
  assert.ok(
    Math.abs(proBehind - pro) < 0.05 && Math.abs(proAhead - pro) < 0.05,
    `Expected Pro AI to have zero rubberbanding (neutral=${pro.toFixed(2)}, behind=${proBehind.toFixed(2)}, ahead=${proAhead.toFixed(2)})`,
  );
  assert.ok(
    Math.abs(medBehind - medium) / medium < 0.02,
    `Expected Medium AI rubberbanding to remain imperceptible (<2%), got ${(((medBehind - medium) / medium) * 100).toFixed(2)}%`,
  );
});

test('Racing AI: wall-scrape unhook and reverse recovery steers nose away from barrier', () => {
  const tr = new RaceTrack(360, 'alpine-gp');
  const s = tr.sampleAt(0.05);
  // Place car pinned against right wall (+lateralOffset) facing slightly into wall
  const ai = createVehicleState(
    'wall-ai',
    CAR_SPECS[0],
    s.x + s.rx * (tr.trackHalfWidth + 1.8),
    s.y,
    s.z + s.rz * (tr.trackHalfWidth + 1.8),
    Math.atan2(s.tx, s.tz),
    false,
  );
  ai.trackT = s.t;
  ai.lateralOffset = tr.trackHalfWidth + 1.8;
  ai.wallScrapeIntensity = 0.7;
  ai.speedMs = 3.0;
  ai.speedKmh = 10.8;

  let recoveryCtrl: { throttle: number; brake: number; steer: number } | null = null;
  for (let i = 0; i < 80; i++) {
    ai.wallScrapeIntensity = 0.7;
    ai.speedMs = 3.0;
    ai.speedKmh = 10.8;
    const ctrl = computeAiControls(
      ai,
      { name: 'AI', personality: 'smooth', paceFactor: 1.0, preferredLane: 0, aggression: 0.6 },
      tr,
      [ai],
      { dt: 1 / 60, difficulty: 'medium' },
    );
    if (ctrl.brake > 0.5 && ctrl.throttle === 0) {
      recoveryCtrl = ctrl;
      break;
    }
  }
  assert.ok(recoveryCtrl !== null, 'Expected low-speed wall-scraping AI to trigger reverse unhook recovery');
  // At right wall (+lateralOffset) facing forward, positive steer while reversing pivots nose LEFT (toward track center)
  assert.ok(recoveryCtrl.steer > 0.5, `Expected reverse recovery steer > 0.5 to pivot nose away from right wall, got ${recoveryCtrl.steer}`);
});

test('Racing AI: realistic GT3 cornering pace, grip utilization, and clean track limits on Hungaroring & Spa', () => {
  const circuits = [
    { id: 'hungaroring' as const, anchor: { x: -222.0, z: 382.6 }, maxProLapSec: 118.0, minMedCornerKmh: 112.0 },
    { id: 'spa' as const, anchor: { x: -91.82, z: -748.91 }, maxProLapSec: 149.0, minMedCornerKmh: 126.0 },
  ];
  const prof: AiDriverProfile = {
    name: 'A. Weber',
    personality: 'apex',
    paceFactor: 1.0,
    preferredLane: 0,
    aggression: 0.8,
    brakeBiasM: -2.0,
    imperfectionAmp: 0.014,
    seed: 1.1,
  };

  for (const c of circuits) {
    const tr = createGlbCircuitTrack(c.id, GLB_CIRCUIT_CONTROL_POINTS[c.id], c.anchor);
    const openMock = {
      sampleGround: (x: number, z: number) => ({
        surface: 'asphalt' as const,
        groundY: tr.project(x, z, 0).groundY,
        slopeX: 0,
        slopeZ: 0,
      }),
      resolveCornerCollision: () => null,
      getDistrictName: () => c.id.toUpperCase(),
      enforceSplineBarrier: true,
    };

    const runLap = (difficulty: 'medium' | 'pro') => {
      const g = tr.getGridTransform(0);
      const v = createVehicleState(`corner-${c.id}-${difficulty}`, CAR_SPECS[0], g.x, g.y, g.z, g.headingRad, false);
      v.trackT = g.t;
      let prevT = v.trackT;
      let prog = 0;
      let lapSec = 999;
      let maxAbsLat = 0;
      let maxCornerG = 0;
      let medSum = 0;
      let medCount = 0;

      for (let step = 0; step < 170 * 60; step++) {
        const ctrl = computeAiControls(v, prof, tr, [v], { dt: 1 / 60, difficulty, openWorld: openMock });
        stepVehiclePhysics(v, ctrl, tr, defaultAssists, 1 / 60, openMock);
        let dtP = v.trackT - prevT;
        if (dtP < -0.5) dtP += 1;
        if (dtP > 0.5) dtP -= 1;
        prog += dtP;
        prevT = v.trackT;
        if (step > 120) {
          maxAbsLat = Math.max(maxAbsLat, Math.abs(v.lateralOffset));
          const absK = Math.abs(tr.sampleAt(v.trackT).curvature);
          if (absK > 0.004) {
            maxCornerG = Math.max(maxCornerG, (v.speedMs * v.speedMs * absK) / 9.81);
          }
          if (absK >= 0.008 && absK < 0.015) {
            medSum += v.speedKmh;
            medCount++;
          }
        }
        if (prog >= 1.0) {
          lapSec = step / 60;
          break;
        }
      }
      return { lapSec, maxAbsLat, maxCornerG, medCornerKmh: medCount > 0 ? medSum / medCount : 0 };
    };

    const med = runLap('medium');
    const pro = runLap('pro');

    assert.ok(
      pro.lapSec < c.maxProLapSec,
      `${c.id} Pro AI lap too slow: ${pro.lapSec.toFixed(1)}s (expected < ${c.maxProLapSec}s)`,
    );
    assert.ok(
      pro.medCornerKmh > c.minMedCornerKmh,
      `${c.id} Pro AI medium-corner speed too low: ${pro.medCornerKmh.toFixed(1)} km/h (expected > ${c.minMedCornerKmh})`,
    );
    assert.ok(
      pro.maxCornerG > 1.70,
      `${c.id} Pro AI under-utilizes tire lateral grip: max ${pro.maxCornerG.toFixed(2)}G (expected > 1.70G)`,
    );
    assert.ok(
      pro.maxAbsLat < 4.5,
      `${c.id} Pro AI should stay cleanly inside corridor on solo lap (maxAbsLat=${pro.maxAbsLat.toFixed(2)}m)`,
    );
    assert.ok(
      pro.lapSec < med.lapSec - 3.5,
      `${c.id} Pro (${pro.lapSec.toFixed(1)}s) should clearly beat Medium (${med.lapSec.toFixed(1)}s)`,
    );
  }
});

test('Racing AI: precomputed two-pass speed profile is deterministic, cached, cyclic across start/finish, and physics-spec sensitive', () => {
  const hungaroring = createGlbCircuitTrack('hungaroring', GLB_CIRCUIT_CONTROL_POINTS.hungaroring, { x: -222.0, z: 382.6 });
  const silverstone = createGlbCircuitTrack('silverstone', GLB_CIRCUIT_CONTROL_POINTS.silverstone, {
    x: GLB_CIRCUIT_CONTROL_POINTS.silverstone[0].x,
    z: GLB_CIRCUIT_CONTROL_POINTS.silverstone[0].z,
  });

  const ferrari = CAR_SPECS.find((c) => c.id === 'ferrari-296-gt3')!;
  const supra = CAR_SPECS.find((c) => c.id === 'toyota-supra-gt300')!;
  const rb22 = CAR_SPECS.find((c) => c.id === 'redbull-rb22-f1')!;

  // Cache hit returns identical object reference
  const p1 = getAiSpeedProfile(hungaroring, ferrari);
  const p2 = getAiSpeedProfile(hungaroring, ferrari);
  assert.strictEqual(p1, p2, 'Expected getAiSpeedProfile to return cached instance per (track, spec)');

  for (const [name, tr] of [
    ['hungaroring', hungaroring],
    ['silverstone', silverstone],
  ] as const) {
    const pFer = getAiSpeedProfile(tr, ferrari);
    const pSup = getAiSpeedProfile(tr, supra);
    const pF1 = getAiSpeedProfile(tr, rb22);

    let timeFer = 0;
    let timeSup = 0;
    let timeF1 = 0;
    for (let i = 0; i < pFer.sampleCount; i++) {
      assert.ok(Number.isFinite(pFer.vProfile[i]) && pFer.vProfile[i] > 5, `${name} sample ${i} must be finite > 5 m/s`);
      assert.ok(
        pFer.vProfile[i] <= pFer.vBackward[i] + 1e-4 && pFer.vBackward[i] <= pFer.vLatLimit[i] + 1e-4,
        `${name} sample ${i} invariant vProfile <= vBackward <= vLatLimit violated`,
      );
      timeFer += pFer.ds / pFer.vProfile[i];
      timeSup += pSup.ds / pSup.vProfile[i];
      timeF1 += pF1.ds / pF1.vProfile[i];
    }

    // Cyclic continuity across Start/Finish wrap (sample N-1 -> sample 0)
    const vLast = pFer.vProfile[pFer.sampleCount - 1];
    const vFirst = pFer.vProfile[0];
    const seamAccel = (vFirst * vFirst - vLast * vLast) / (2 * pFer.ds);
    assert.ok(
      seamAccel >= -28 && seamAccel <= 18,
      `${name} cyclic wrap acceleration out of physical bounds: ${seamAccel.toFixed(2)} m/s^2`,
    );

    // Spec sensitivity: F1 faster than GT3 Ferrari faster than Supra GT300
    assert.ok(timeF1 < timeFer - 10, `${name} expected RB22 (${timeF1.toFixed(1)}s) >> Ferrari (${timeFer.toFixed(1)}s)`);
    assert.ok(timeFer < timeSup - 8, `${name} expected Ferrari (${timeFer.toFixed(1)}s) >> Supra (${timeSup.toFixed(1)}s)`);

    // Cyclic sampler interpolation sanity
    const sWrap = sampleAiSpeedProfile(pFer, 0.999);
    assert.ok(Number.isFinite(sWrap.vProfile) && sWrap.vProfile <= sWrap.vBackward + 1e-3);
  }
});

function createMemoryStorage(): AiRefStorageLike {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

test('Drive-to-Train: AiReferenceLapRecorder records clean laps, rejects off-track/reset, keeps fastest per track+spec, and JSON round-trips', () => {
  const storage = createMemoryStorage();
  const rec = new AiReferenceLapRecorder();

  // 1. Clean full lap recording -> resampled to 512 samples
  for (let i = 0; i < 600; i++) {
    const t = i / 600;
    rec.recordSample({
      t,
      lateralOffset: Math.sin(t * Math.PI * 4) * 2.2,
      speedMs: 32 + 12 * Math.cos(t * Math.PI * 2),
      brake: t > 0.45 && t < 0.55 ? 0.75 : 0,
      throttle: t > 0.45 && t < 0.55 ? 0 : 0.95,
    });
  }
  assert.equal(rec.isCurrentLapClean(), true);
  const lap1 = rec.commitLap({
    trackId: 'hungaroring',
    carSpecId: 'ferrari-296-gt3',
    lapTimeSec: 96.42,
  });
  assert.ok(lap1, 'Expected clean full lap to commit');
  assert.equal(lap1.sampleCount, DEFAULT_AI_REF_LAP_SAMPLES);
  assert.equal(lap1.lateralOffset.length, DEFAULT_AI_REF_LAP_SAMPLES);
  assert.equal(lap1.speedMs.length, DEFAULT_AI_REF_LAP_SAMPLES);
  assert.equal(lap1.brake.length, DEFAULT_AI_REF_LAP_SAMPLES);
  assert.equal(lap1.throttle.length, DEFAULT_AI_REF_LAP_SAMPLES);

  // Save fastest clean lap per (track, carSpec)
  const firstSave = saveAiReferenceLapIfFaster(lap1, storage);
  assert.equal(firstSave.saved, true);
  assert.equal(firstSave.previousBestSec, null);

  // Slower lap for same (track, spec) must NOT overwrite faster lap
  const slowerLap = resampleReferenceLap(
    Array.from({ length: 120 }, (_, i) => ({
      t: i / 120,
      lateralOffset: 0.5,
      speedMs: 28,
      brake: 0,
      throttle: 0.8,
    })),
    { trackId: 'hungaroring', carSpecId: 'ferrari-296-gt3', lapTimeSec: 101.2 },
  )!;
  const slowerSave = saveAiReferenceLapIfFaster(slowerLap, storage);
  assert.equal(slowerSave.saved, false);
  assert.equal(loadAiReferenceLap('hungaroring', 'ferrari-296-gt3', storage)?.lapTimeSec, 96.42);

  // Faster lap for same (track, spec) replaces it
  const fasterLap = resampleReferenceLap(
    Array.from({ length: 120 }, (_, i) => ({
      t: i / 120,
      lateralOffset: -0.8,
      speedMs: 36,
      brake: 0.1,
      throttle: 0.9,
    })),
    { trackId: 'hungaroring', carSpecId: 'ferrari-296-gt3', lapTimeSec: 94.15 },
  )!;
  const fasterSave = saveAiReferenceLapIfFaster(fasterLap, storage);
  assert.equal(fasterSave.saved, true);
  assert.equal(fasterSave.previousBestSec, 96.42);
  assert.equal(loadAiReferenceLap('hungaroring', 'ferrari-296-gt3', storage)?.lapTimeSec, 94.15);

  // Fallback by track when another car spec has no exact match
  const bestForOtherCar = loadBestAiReferenceLapForTrack('hungaroring', 'toyota-supra-gt300', storage);
  assert.ok(bestForOtherCar, 'Expected fallback to fastest track reference lap');
  assert.equal(bestForOtherCar.lapTimeSec, 94.15);

  // 2. Off-track excursion invalidates the lap
  for (let i = 0; i < 200; i++) {
    rec.recordSample({
      t: i / 200,
      lateralOffset: 1.0,
      speedMs: 35,
      brake: 0,
      throttle: 1,
      offTrack: i === 80,
    });
  }
  assert.equal(rec.isCurrentLapClean(), false);
  assert.equal(
    rec.commitLap({ trackId: 'hungaroring', carSpecId: 'ferrari-296-gt3', lapTimeSec: 90.0 }),
    null,
    'Off-track lap must never commit',
  );

  // 3. Car reset invalidates the lap
  for (let i = 0; i < 200; i++) {
    if (i === 50) rec.invalidateLap();
    rec.recordSample({ t: i / 200, lateralOffset: 0, speedMs: 35, brake: 0, throttle: 1 });
  }
  assert.equal(
    rec.commitLap({ trackId: 'hungaroring', carSpecId: 'ferrari-296-gt3', lapTimeSec: 89.0 }),
    null,
    'Reset lap must never commit',
  );

  // 4. JSON Export / Import round-trip + invalid JSON rejection
  const exported = exportAiReferenceLapToJson(fasterLap);
  const imported = importAiReferenceLapFromJson(exported);
  assert.ok(imported, 'Expected exported JSON to import cleanly');
  assert.equal(imported.trackId, fasterLap.trackId);
  assert.equal(imported.carSpecId, fasterLap.carSpecId);
  assert.equal(imported.sampleCount, fasterLap.sampleCount);
  assert.ok(Math.abs(sampleAiReferenceLap(imported, 0.25).lateralOffset - (-0.8)) < 0.02);
  assert.equal(importAiReferenceLapFromJson('{"version":999}'), null);
  assert.equal(importAiReferenceLapFromJson('not json'), null);

  // Delete cleans up storage
  assert.equal(deleteAiReferenceLap('hungaroring', undefined, storage), 1);
  assert.equal(loadBestAiReferenceLapForTrack('hungaroring', 'ferrari-296-gt3', storage), null);
});

test('Drive-to-Train: resampling smooths high-frequency zigzag steering jitter while preserving macro racing line', () => {
  const nRaw = 512;
  const raw: AiReferenceLapRawSample[] = [];
  let rawMaxStep = 0;
  let prevRawLat = 0;
  for (let i = 0; i < nRaw; i++) {
    const t = i / nRaw;
    const macro = Math.sin(t * Math.PI * 2) * 2.5;
    const zigzag = (i % 2 === 0 ? 1 : -1) * 1.4;
    const lat = macro + zigzag;
    if (i > 0) rawMaxStep = Math.max(rawMaxStep, Math.abs(lat - prevRawLat));
    prevRawLat = lat;
    raw.push({ t, lateralOffset: lat, speedMs: 38, brake: 0, throttle: 0.9 });
  }

  const smoothed = resampleReferenceLap(
    raw,
    { trackId: 'alpine-gp', carSpecId: 'ferrari-296-gt3', lapTimeSec: 78.5 },
    { sampleCount: 512, lateralSmoothingPasses: 4 },
  )!;

  let smoothMaxStep = 0;
  let macroErrorSum = 0;
  for (let i = 0; i < smoothed.sampleCount; i++) {
    const next = (i + 1) % smoothed.sampleCount;
    smoothMaxStep = Math.max(smoothMaxStep, Math.abs(smoothed.lateralOffset[next] - smoothed.lateralOffset[i]));
    const expectedMacro = Math.sin((i / smoothed.sampleCount) * Math.PI * 2) * 2.5;
    macroErrorSum += Math.abs(smoothed.lateralOffset[i] - expectedMacro);
  }
  const meanMacroErr = macroErrorSum / smoothed.sampleCount;

  assert.ok(
    smoothMaxStep < rawMaxStep * 0.15,
    `Expected smoothing to crush zigzag jumps (raw=${rawMaxStep.toFixed(2)}, smoothed=${smoothMaxStep.toFixed(2)})`,
  );
  assert.ok(
    meanMacroErr < 0.25,
    `Expected macro racing line to be preserved (mean error=${meanMacroErr.toFixed(3)} m)`,
  );
});

test('Drive-to-Train: computeAiControls tracks reference line, scales Easy/Medium/Pro pace, enforces two-pass physics ceiling, and falls back cleanly', () => {
  const track = new RaceTrack(360, 'alpine-gp');
  const spec = CAR_SPECS.find((c) => c.id === 'ferrari-296-gt3')!;
  const neutralProfile: AiDriverProfile = {
    name: 'Test Driver',
    personality: 'smooth',
    paceFactor: 1.0,
    preferredLane: 0,
    aggression: 0.75,
    imperfectionAmp: 0,
    seed: 0,
  };

  // Difficulty scaling hierarchy sanity
  assert.ok(AI_DIFFICULTY_CONFIG.easy.referenceLapSpeedScale < AI_DIFFICULTY_CONFIG.medium.referenceLapSpeedScale);
  assert.ok(AI_DIFFICULTY_CONFIG.medium.referenceLapSpeedScale < 1.0);
  assert.ok(AI_DIFFICULTY_CONFIG.pro.referenceLapSpeedScale > 1.0);

  const makeCarAt = (id: string, t: number, speedMs: number, lat = 0) => {
    const s = track.sampleAt(t);
    const heading = Math.atan2(s.tx, s.tz);
    const c = createVehicleState(
      id,
      spec,
      s.x + s.rx * lat,
      s.y,
      s.z + s.rz * lat,
      heading,
      false,
    );
    c.trackT = t;
    c.lateralOffset = lat;
    c.vx = s.tx * speedMs;
    c.vz = s.tz * speedMs;
    c.speedMs = speedMs;
    c.speedKmh = speedMs * 3.6;
    return c;
  };

  // 1. Fallback: without referenceLap (undefined vs null), controls are identical to standard two-pass profile
  const baseCarA = makeCarAt('ai-a', 0.05, 30, 0);
  const baseCarB = makeCarAt('ai-b', 0.05, 30, 0);
  const ctrlNoOpt = computeAiControls(baseCarA, neutralProfile, track, [baseCarA], {
    dt: 1 / 60,
    difficulty: 'medium',
  });
  const ctrlNullRef = computeAiControls(baseCarB, neutralProfile, track, [baseCarB], {
    dt: 1 / 60,
    difficulty: 'medium',
    referenceLap: null,
  });
  assert.deepEqual(ctrlNullRef, ctrlNoOpt, 'Null referenceLap must fall back identically to two-pass profile');

  // 2. Moderate recorded reference lap (34 m/s, shifted +2.4m right):
  //    - AI follows the recorded lateralOffset
  //    - Easy (~0.92x -> 31.3 m/s) brakes when at 34 m/s, Medium (~0.98x -> 33.3 m/s) holds/trims, Pro (~1.03x -> 35.0 m/s) accelerates!
  const moderateRef = resampleReferenceLap(
    Array.from({ length: 256 }, (_, i) => ({
      t: i / 256,
      lateralOffset: 2.4,
      speedMs: 34.0,
      brake: 0,
      throttle: 0.75,
    })),
    { trackId: 'alpine-gp', carSpecId: spec.id, lapTimeSec: 95.0 },
  )!;

  // Find a straight segment where the two-pass physics ceiling is well above 34 * 1.03 = 35.02 m/s
  const physProf = getAiSpeedProfile(track, spec);
  let straightT = 0.0;
  for (let i = 0; i < physProf.sampleCount; i++) {
    const t = i / physProf.sampleCount;
    const s = track.sampleAt(t);
    if (physProf.vBackward[i] > 55 && Math.abs(s.curvature) < 0.002) {
      straightT = t;
      break;
    }
  }

  const cEasy = makeCarAt('ai-easy', straightT, 34.0, 0);
  const cMed = makeCarAt('ai-med', straightT, 34.0, 0);
  const cPro = makeCarAt('ai-pro', straightT, 34.0, 0);
  const outEasy = computeAiControls(cEasy, neutralProfile, track, [cEasy], {
    dt: 1 / 60,
    difficulty: 'easy',
    referenceLap: moderateRef,
  });
  const outMed = computeAiControls(cMed, neutralProfile, track, [cMed], {
    dt: 1 / 60,
    difficulty: 'medium',
    referenceLap: moderateRef,
  });
  const outPro = computeAiControls(cPro, neutralProfile, track, [cPro], {
    dt: 1 / 60,
    difficulty: 'pro',
    referenceLap: moderateRef,
  });

  // Recorded lateralOffset is +2.4m: single 1/60s step moves smoothly positively (rate-limited ~0.079m/step)
  assert.ok(cPro.aiLaneOffset > 0.05, `Expected AI lane to start tracking +2.4m reference offset, got ${cPro.aiLaneOffset.toFixed(3)}`);
  // Pace scaling at 34 m/s: Easy brakes (target ~31.3), Pro accelerates (target ~35.0), Medium in between
  assert.ok(outEasy.brake > 0.2 && outEasy.throttle === 0, `Easy should slow below ref speed (brake=${outEasy.brake.toFixed(2)})`);
  assert.ok(outPro.throttle > 0.5 && outPro.brake === 0, `Pro should accelerate above ref speed (throttle=${outPro.throttle.toFixed(2)})`);
  assert.ok(outMed.throttle <= outPro.throttle && outMed.brake <= outEasy.brake);

  // Over ~0.5s of rate-limited updates, AI lane converges smoothly toward +2.4m without overshoot
  for (let step = 0; step < 30; step++) {
    computeAiControls(cPro, neutralProfile, track, [cPro], {
      dt: 1 / 60,
      difficulty: 'pro',
      referenceLap: moderateRef,
    });
  }
  assert.ok(
    cPro.aiLaneOffset > 1.8 && cPro.aiLaneOffset <= 2.45,
    `Expected AI lane to converge smoothly toward +2.4m without overshoot, got ${cPro.aiLaneOffset.toFixed(3)}`,
  );

  // 3. Two-pass physics ceiling cap:
  //    Even if an impossible 95 m/s reference lap is supplied at the tightest corner,
  //    Pro AI (1.03x) MUST still be capped by the real two-pass physics limit and brake!
  let tightestT = 0;
  let minVBack = Infinity;
  for (let i = 0; i < physProf.sampleCount; i++) {
    if (physProf.vBackward[i] < minVBack) {
      minVBack = physProf.vBackward[i];
      tightestT = i / physProf.sampleCount;
    }
  }
  const unrealisticRef = resampleReferenceLap(
    Array.from({ length: 256 }, (_, i) => ({
      t: i / 256,
      lateralOffset: 0,
      speedMs: 95.0,
      brake: 0,
      throttle: 1.0,
    })),
    { trackId: 'alpine-gp', carSpecId: spec.id, lapTimeSec: 40.0 },
  )!;

  const overspeedCar = makeCarAt('ai-cap', tightestT, minVBack + 14.0, 0);
  const cappedCtrl = computeAiControls(overspeedCar, neutralProfile, track, [overspeedCar], {
    dt: 1 / 60,
    difficulty: 'pro',
    referenceLap: unrealisticRef,
  });
  assert.ok(
    cappedCtrl.brake > 0.7 && cappedCtrl.throttle === 0,
    `Expected two-pass physics ceiling to force braking at tightest corner (v=${(minVBack + 14).toFixed(1)}, limit=${minVBack.toFixed(1)}, brake=${cappedCtrl.brake.toFixed(2)})`,
  );

  // 4. Overtaking / collision avoidance remains intact when reference lap is active
  const chaser = makeCarAt('ai-chaser', straightT, 34.0, 2.4);
  chaser.aiLaneOffset = 2.4;
  const blockerT = (straightT + 10 / track.totalLength) % 1;
  const blocker = makeCarAt('slow-blocker', blockerT, 12.0, 2.4);
  const evadeCtrl = computeAiControls(chaser, neutralProfile, track, [chaser, blocker], {
    dt: 1 / 60,
    difficulty: 'pro',
    referenceLap: moderateRef,
  });
  assert.ok(
    evadeCtrl.brake > 0.3 || Math.abs(chaser.aiLaneOffset - 2.4) > 0.05,
    `Expected AI with reference lap to evade or brake for blocker directly ahead (brake=${evadeCtrl.brake.toFixed(2)}, lane=${chaser.aiLaneOffset.toFixed(2)})`,
  );
});

test('Racing AI Racecraft: deterministic slot personalities, difficulty style tiers, active straightaway drafting, and clean single-move inside defense', () => {
  // 1. Difficulty style hierarchy (without rubberbanding)
  assert.ok(AI_DIFFICULTY_CONFIG.easy.apexThrottleDelaySec > AI_DIFFICULTY_CONFIG.medium.apexThrottleDelaySec);
  assert.equal(AI_DIFFICULTY_CONFIG.pro.apexThrottleDelaySec, 0);
  assert.ok(AI_DIFFICULTY_CONFIG.easy.overtakeAggression < AI_DIFFICULTY_CONFIG.medium.overtakeAggression);
  assert.ok(AI_DIFFICULTY_CONFIG.medium.overtakeAggression < AI_DIFFICULTY_CONFIG.pro.overtakeAggression);
  assert.equal(AI_DIFFICULTY_CONFIG.easy.defenseThresholdM, 0);
  assert.ok(AI_DIFFICULTY_CONFIG.medium.defenseThresholdM > 0);
  assert.ok(AI_DIFFICULTY_CONFIG.pro.defenseThresholdM > AI_DIFFICULTY_CONFIG.medium.defenseThresholdM);

  // 2. Deterministic slot personalities prevent 3 identical clones
  const t0 = getAiSlotTrait('ai-0');
  const t1 = getAiSlotTrait('ai-1');
  const t2 = getAiSlotTrait('ai-2');
  assert.equal(t0.archetype, 'latebraker');
  assert.equal(t1.archetype, 'cornering');
  assert.equal(t2.archetype, 'straightliner');
  assert.ok(t0.brakeBiasOffsetM < 0, 'Slot 0 latebraker should brake later');
  assert.ok(t1.cornerPaceOffset > 0, 'Slot 1 cornering specialist should carry higher corner pace');
  assert.ok(t2.straightPaceOffset > 0 && t2.draftPriority > t1.draftPriority, 'Slot 2 straightliner should lead straight/draft pace');
  assert.strictEqual(getAiSlotTrait('ai-hungaroring-0'), t0, 'Trailing slot digit must resolve deterministically');

  // 3. Active straightaway drafting: Pro AI aligns behind a car 24m ahead on Hungaroring main straight
  const hungaroring = createGlbCircuitTrack('hungaroring', GLB_CIRCUIT_CONTROL_POINTS.hungaroring, {
    x: -222.0,
    z: 382.6,
  });
  const makeCar = (id: string, t: number, speedMs: number, lat: number, isPlayer = false) => {
    const s = hungaroring.sampleAt(t);
    const v = createVehicleState(
      id,
      CAR_SPECS[0],
      s.x + s.rx * lat,
      s.y,
      s.z + s.rz * lat,
      Math.atan2(s.tx, s.tz),
      isPlayer,
    );
    v.trackT = s.t;
    v.lateralOffset = lat;
    v.aiLaneOffset = lat;
    v.vx = s.tx * speedMs;
    v.vz = s.tz * speedMs;
    v.speedMs = speedMs;
    v.speedKmh = speedMs * 3.6;
    return v;
  };
  const baseProf: AiDriverProfile = {
    name: 'Test',
    personality: 'apex',
    paceFactor: 1.0,
    preferredLane: 0,
    aggression: 0.8,
    imperfectionAmp: 0,
    seed: 0,
  };

  // Start/finish straight (t = 0.01): lead car 24m ahead at +2.2m right -> AI shifts right into slipstream tow
  const draftChaser = makeCar('ai-2', 0.01, 52, 0.0);
  const draftLeader = makeCar('player', (0.01 + 24 / hungaroring.totalLength) % 1, 50, 2.2, true);
  for (let k = 0; k < 20; k++) {
    computeAiControls(draftChaser, baseProf, hungaroring, [draftChaser, draftLeader], {
      dt: 1 / 60,
      difficulty: 'pro',
    });
  }
  assert.ok(
    draftChaser.aiLaneOffset > 0.45,
    `Expected Pro AI on straight to actively pull into +2.2m slipstream tow (got lane=${draftChaser.aiLaneOffset.toFixed(2)}m)`,
  );

  // 4. Clean single-move inside defense before braking zone (and zero chopping when side-by-side)
  // Find a straight approach 55m before a right-hand corner (racingLineCurvature > 0.012)
  let defendT = -1;
  for (let i = 0; i < hungaroring.sampleCount; i++) {
    const t = i / hungaroring.sampleCount;
    const sCurr = hungaroring.sampleAt(t);
    const sAhead = hungaroring.sampleAt((t + 55 / hungaroring.totalLength) % 1);
    if (Math.abs(sCurr.racingLineCurvature) < 0.003 && sAhead.racingLineCurvature > 0.014) {
      defendT = t;
      break;
    }
  }
  assert.ok(defendT >= 0, 'Expected a straight approach into a right-hand braking zone on Hungaroring');

  const defenderPro = makeCar('ai-0', defendT, 45, 0.0);
  const pursuerBehind = makeCar('player', (defendT - 12 / hungaroring.totalLength + 1) % 1, 48, 0.0, true);
  computeAiControls(defenderPro, baseProf, hungaroring, [defenderPro, pursuerBehind], {
    dt: 1 / 60,
    difficulty: 'pro',
  });
  assert.equal(defenderPro.aiDefendSide, 1, 'Expected Pro AI to commit once to inside right (+1) before right-hander');

  // Easy AI stays predictable without active defensive moves
  const defenderEasy = makeCar('ai-0', defendT, 45, 0.0);
  computeAiControls(defenderEasy, baseProf, hungaroring, [defenderEasy, pursuerBehind], {
    dt: 1 / 60,
    difficulty: 'easy',
  });
  assert.equal(defenderEasy.aiDefendSide, 0, 'Expected Easy AI not to perform proactive defensive moves');

  // Side-by-side safety: when pursuer is already alongside (-2m), Pro AI must NOT chop across
  const defenderAlongside = makeCar('ai-0', defendT, 45, 0.0);
  const alongsideCar = makeCar('player', (defendT - 2 / hungaroring.totalLength + 1) % 1, 47, 2.8, true);
  computeAiControls(defenderAlongside, baseProf, hungaroring, [defenderAlongside, alongsideCar], {
    dt: 1 / 60,
    difficulty: 'pro',
  });
  assert.equal(defenderAlongside.aiDefendSide, 0, 'Expected Pro AI never to chop inside when a rival is already alongside');
});

test('AI lineup picks 5-7 unique random cars based on track width and excludes the 1000 PS car', () => {
  // Opponent counts scale sensibly between 5 and 7 based on trackHalfWidth
  assert.equal(getAiOpponentCount(8.0), 5); // e.g. Zandvoort
  assert.equal(getAiOpponentCount(8.2), 6); // e.g. Alpine GP
  assert.equal(getAiOpponentCount(8.5), 6); // e.g. Hungaroring / Spa / Imola
  assert.equal(getAiOpponentCount(9.0), 7); // e.g. Silverstone

  // 1000 PS car is explicitly excluded from AI selection
  const apexSpec = CAR_SPECS.find((c) => c.modelKey === 'apex1000');
  assert.ok(apexSpec, 'apex1000 spec must exist');
  assert.equal(isCarEligibleForAi(apexSpec), false, '1000 PS car must not be eligible for AI');

  const eligibleCount = CAR_SPECS.filter(isCarEligibleForAi).length;
  assert.ok(eligibleCount >= 10, `Expected at least 10 eligible AI cars (got ${eligibleCount})`);

  // Deterministic PRNG helper for repeatable assertions
  const makeRng = (seed: number) => {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 0x100000000;
    };
  };

  // Run many random picks with both a normal player car and the 1000 PS player car
  const seenOrders = new Set<string>();
  for (let seed = 1; seed <= 40; seed++) {
    const playerId = seed % 2 === 0 ? apexSpec.id : CAR_SPECS[0].id;
    const count = 5 + (seed % 3); // 5, 6, or 7
    const picks = pickRandomAiSpecs(playerId, count, makeRng(seed * 7919));

    assert.equal(picks.length, count, 'Must return requested opponent count');
    assert.equal(new Set(picks.map((p) => p.id)).size, count, 'Must not contain duplicate AI cars');
    for (const p of picks) {
      assert.notEqual(p.modelKey, 'apex1000', 'AI must never pick apex1000');
      assert.ok(p.horsepowerPs < 1000, `AI must never pick a >=1000 PS car (got ${p.id}: ${p.horsepowerPs} PS)`);
      assert.notEqual(p.id, playerId, 'AI should avoid duplicating player car when enough models exist');
    }
    seenOrders.add(picks.map((p) => p.id).join(','));
  }

  assert.ok(seenOrders.size > 10, 'AI car selection should vary randomly across races');
});

test('Spa and Imola enable bounded out-in-out ideal lines with fast clean arcs in signature corners', () => {
  const circuits: ReadonlyArray<{
    id: 'spa' | 'imola';
    anchor: { x: number; z: number };
    maxProFlyingLapSec: number;
    arcWindows: ReadonlyArray<{ name: string; tStart: number; tEnd: number; minSwingM: number }>;
  }> = [
    {
      id: 'spa',
      anchor: { x: -91.82, z: -748.91 },
      maxProFlyingLapSec: 136.5,
      arcWindows: [
        { name: 'Eau Rouge / Raidillon', tStart: 0.03, tEnd: 0.075, minSwingM: 3.0 },
        { name: 'Pouhon', tStart: 0.41, tEnd: 0.47, minSwingM: 2.5 },
      ],
    },
    {
      id: 'imola',
      anchor: { x: 203.7, z: -384.6 },
      maxProFlyingLapSec: 101.0,
      arcWindows: [
        { name: 'Tamburello', tStart: 0.125, tEnd: 0.18, minSwingM: 3.0 },
        { name: 'Variante Alta', tStart: 0.67, tEnd: 0.705, minSwingM: 3.0 },
      ],
    },
  ];

  const prof: AiDriverProfile = {
    name: 'A. Weber',
    personality: 'apex',
    paceFactor: 1.0,
    preferredLane: 0,
    aggression: 0.8,
    brakeBiasM: -2.0,
    imperfectionAmp: 0.014,
    seed: 1.1,
  };

  for (const c of circuits) {
    assert.equal(isExactGlbCircuitLine(c.id), false, `${c.id} should use bounded out-in-out racing line`);
    const tr = createGlbCircuitTrack(c.id, GLB_CIRCUIT_CONTROL_POINTS[c.id], c.anchor);

    for (const s of tr.samples) {
      assert.ok(
        Math.abs(s.idealLaneOffset) <= 2.05,
        `${c.id} idealLaneOffset ${s.idealLaneOffset.toFixed(2)}m exceeds [-2.05, 2.05]`,
      );
    }

    for (const w of c.arcWindows) {
      let minOff = Infinity;
      let maxOff = -Infinity;
      for (const s of tr.samples) {
        if (s.t >= w.tStart && s.t <= w.tEnd) {
          minOff = Math.min(minOff, s.idealLaneOffset);
          maxOff = Math.max(maxOff, s.idealLaneOffset);
        }
      }
      assert.ok(
        maxOff - minOff >= w.minSwingM,
        `${c.id} ${w.name} expected out-in-out swing >= ${w.minSwingM}m (got ${(maxOff - minOff).toFixed(2)}m)`,
      );
    }

    const openMock = {
      sampleGround: (x: number, z: number) => ({
        surface: 'asphalt' as const,
        groundY: tr.project(x, z, 0).groundY,
        slopeX: 0,
        slopeZ: 0,
      }),
      resolveCornerCollision: () => null,
      getDistrictName: () => c.id.toUpperCase(),
      enforceSplineBarrier: true,
    };
    const g = tr.getGridTransform(0);
    const car = createVehicleState(`ideal-${c.id}`, CAR_SPECS[0], g.x, g.y, g.z, g.headingRad, false);
    car.trackT = g.t;

    let prevT = car.trackT;
    let prog = 0;
    let lap1End = 0;
    let lap2Sec = Infinity;
    let maxAbsLat = 0;
    let hardResets = 0;

    for (let step = 0; step < 320 * 60; step++) {
      const prevTimer = car.aiHardResetTimer;
      const ctrl = computeAiControls(car, prof, tr, [car], {
        dt: 1 / 60,
        difficulty: 'pro',
        openWorld: openMock,
      });
      if (prevTimer >= 2.45 && car.aiHardResetTimer === 0) hardResets++;
      stepVehiclePhysics(car, ctrl, tr, defaultAssists, 1 / 60, openMock);
      let d = car.trackT - prevT;
      if (d < -0.5) d += 1;
      if (d > 0.5) d -= 1;
      prog += d;
      prevT = car.trackT;
      if (step > 120) maxAbsLat = Math.max(maxAbsLat, Math.abs(car.lateralOffset));
      if (prog >= 1.0 && lap1End === 0) lap1End = step / 60;
      if (prog >= 2.0) {
        lap2Sec = step / 60 - lap1End;
        break;
      }
    }

    assert.equal(hardResets, 0, `${c.id} solo Pro AI expected 0 hard resets`);
    assert.ok(maxAbsLat < 4.5, `${c.id} solo Pro AI exceeded safe corridor: ${maxAbsLat.toFixed(2)}m`);
    assert.ok(
      lap2Sec <= c.maxProFlyingLapSec,
      `${c.id} solo Pro AI flying lap too slow: ${lap2Sec.toFixed(2)}s (expected <= ${c.maxProFlyingLapSec}s)`,
    );
  }
});

test('6- and 7-car AI packs race cleanly on Spa and Imola with distinct slot traits and overtaking', () => {
  // Verify distinct slot personalities across all 7 slots while keeping 0..2 unchanged
  const laneBiases = new Set<number>();
  for (let i = 0; i < 7; i++) {
    const t = getAiSlotTrait(`ai-${i}`);
    assert.equal(t.slotIndex, i, `Expected slotIndex ${i}`);
    laneBiases.add(t.laneBiasM);
  }
  assert.equal(laneBiases.size, 7, 'Expected 7 distinct cruising lane biases across ai-0..ai-6');
  assert.equal(getAiSlotTrait('ai-0').archetype, 'latebraker');
  assert.equal(getAiSlotTrait('ai-1').archetype, 'cornering');
  assert.equal(getAiSlotTrait('ai-2').archetype, 'straightliner');

  const profilesByKey: Record<string, AiDriverProfile> = {
    supra: { name: 'K. Takahashi', personality: 'smooth', paceFactor: 0.97, preferredLane: 0.1, aggression: 0.65, brakeBiasM: 2.5, imperfectionAmp: 0.012, seed: 4.3 },
    lamborghini: { name: 'S. Rossi', personality: 'latebraker', paceFactor: 0.985, preferredLane: 1.9, aggression: 0.92, brakeBiasM: -4.5, imperfectionAmp: 0.028, seed: 2.7 },
    mustang: { name: 'D. Olsen', personality: 'smooth', paceFactor: 0.985, preferredLane: 0.8, aggression: 0.74, brakeBiasM: 1.0, imperfectionAmp: 0.015, seed: 8.1 },
    porsche992: { name: 'L. Vanthoor', personality: 'apex', paceFactor: 1.005, preferredLane: -1.2, aggression: 0.82, brakeBiasM: -3.0, imperfectionAmp: 0.013, seed: 6.4 },
    ferrari: { name: 'M. Lindner', personality: 'apex', paceFactor: 0.995, preferredLane: -1.5, aggression: 0.80, brakeBiasM: -2.0, imperfectionAmp: 0.016, seed: 5.9 },
    mustang24: { name: 'C. Mies', personality: 'latebraker', paceFactor: 0.992, preferredLane: 1.6, aggression: 0.86, brakeBiasM: -4.0, imperfectionAmp: 0.020, seed: 7.2 },
    porsche: { name: 'A. Weber', personality: 'apex', paceFactor: 1.0, preferredLane: -1.7, aggression: 0.78, brakeBiasM: -2.5, imperfectionAmp: 0.014, seed: 1.1 },
    bmw: { name: 'D. Vanthoor', personality: 'apex', paceFactor: 1.015, preferredLane: -0.9, aggression: 0.84, brakeBiasM: -5.0, imperfectionAmp: 0.012, seed: 9.3 },
  };

  // Slowest cars upfront to stress-test starts, side-by-side racing, and genuine overtaking
  const cases: ReadonlyArray<{
    id: 'spa' | 'imola';
    anchor: { x: number; z: number };
    specs: readonly typeof CAR_SPECS[number][];
  }> = [
    {
      id: 'spa',
      anchor: { x: -91.82, z: -748.91 },
      specs: [CAR_SPECS[2], CAR_SPECS[1], CAR_SPECS[4], CAR_SPECS[0], CAR_SPECS[5], CAR_SPECS[7]],
    },
    {
      id: 'imola',
      anchor: { x: 203.7, z: -384.6 },
      specs: [CAR_SPECS[2], CAR_SPECS[1], CAR_SPECS[6], CAR_SPECS[4], CAR_SPECS[0], CAR_SPECS[3], CAR_SPECS[7]],
    },
  ];

  const totalSteps = 100 * 60;
  for (const c of cases) {
    const tr = createGlbCircuitTrack(c.id, GLB_CIRCUIT_CONTROL_POINTS[c.id], c.anchor);
    const openMock = {
      sampleGround: (x: number, z: number) => ({
        surface: 'asphalt' as const,
        groundY: tr.project(x, z, 0).groundY,
        slopeX: 0,
        slopeZ: 0,
      }),
      resolveCornerCollision: () => null,
      getDistrictName: () => c.id.toUpperCase(),
      enforceSplineBarrier: true,
    };

    const cars = c.specs.map((spec, i) => {
      assert.notEqual(spec.modelKey, 'apex1000');
      const slot = tr.getGridTransform(i);
      const v = createVehicleState(`ai-${i}`, spec, slot.x, slot.y, slot.z, slot.headingRad, false);
      v.trackT = slot.t;
      return v;
    });

    const prevTs = cars.map((v) => v.trackT);
    const progress = cars.map(() => 0);
    let maxAbsLat = 0;
    let barrierHits = 0;
    let hardResets = 0;
    let startCollisions = 0;

    for (let step = 0; step < totalSteps; step++) {
      updateVehicleSlipstreams(cars, 1 / 60);
      for (let i = 0; i < cars.length; i++) {
        const v = cars[i];
        const prevTimer = v.aiHardResetTimer;
        const ctrl = computeAiControls(v, profilesByKey[v.spec.modelKey], tr, cars, {
          dt: 1 / 60,
          difficulty: 'pro',
          openWorld: openMock,
        });
        if (prevTimer >= 2.45 && v.aiHardResetTimer === 0) hardResets++;
        stepVehiclePhysics(v, ctrl, tr, defaultAssists, 1 / 60, openMock);
      }
      for (let i = 0; i < cars.length; i++) {
        for (let j = i + 1; j < cars.length; j++) {
          const hit = resolveCarToCarCollision(cars[i], cars[j]);
          if (hit > 0.05 && step < 12 * 60) startCollisions++;
        }
      }
      for (let i = 0; i < cars.length; i++) {
        const v = cars[i];
        let d = v.trackT - prevTs[i];
        if (d < -0.5) d += 1;
        if (d > 0.5) d -= 1;
        progress[i] += d;
        prevTs[i] = v.trackT;
        const al = Math.abs(v.lateralOffset);
        if (al > maxAbsLat) maxAbsLat = al;
        if (al >= tr.trackHalfWidth + 1.75) barrierHits++;
      }
    }

    assert.equal(hardResets, 0, `${c.id} ${cars.length}-car pack expected 0 hard resets`);
    assert.equal(barrierHits, 0, `${c.id} ${cars.length}-car pack expected 0 barrier hits`);
    assert.ok(
      maxAbsLat <= tr.trackHalfWidth + 0.5,
      `${c.id} ${cars.length}-car pack exceeded track limits: maxAbsLat=${maxAbsLat.toFixed(2)}m`,
    );
    assert.ok(
      startCollisions <= 3,
      `${c.id} ${cars.length}-car pack had too many start collisions in first 12s: ${startCollisions}`,
    );

    // Back-row fast car (BMW LMDh) must cleanly overtake multiple slower front-row cars
    const backIdx = cars.length - 1;
    const carsPassed = progress.slice(0, backIdx).filter((p) => progress[backIdx] > p).length;
    assert.ok(
      carsPassed >= 3,
      `${c.id} ${cars.length}-car pack expected back-row fast car to pass >= 3 slower rivals (passed ${carsPassed})`,
    );
  }
});

test('Multi-lap 7-car AI packs (fast, heavy, low-downforce) stay clean on all 4 active GLB circuits with elevation slopes', () => {
  const profilesByKey: Record<string, AiDriverProfile> = {
    supra: { name: 'K. Takahashi', personality: 'smooth', paceFactor: 0.97, preferredLane: 0.1, aggression: 0.65, brakeBiasM: 2.5, imperfectionAmp: 0.012, seed: 4.3 },
    lamborghini: { name: 'S. Rossi', personality: 'latebraker', paceFactor: 0.985, preferredLane: 1.9, aggression: 0.92, brakeBiasM: -4.5, imperfectionAmp: 0.028, seed: 2.7 },
    mustang: { name: 'D. Olsen', personality: 'smooth', paceFactor: 0.985, preferredLane: 0.8, aggression: 0.74, brakeBiasM: 1.0, imperfectionAmp: 0.015, seed: 8.1 },
    porsche992: { name: 'L. Vanthoor', personality: 'apex', paceFactor: 1.005, preferredLane: -1.2, aggression: 0.82, brakeBiasM: -3.0, imperfectionAmp: 0.013, seed: 6.4 },
    ferrari: { name: 'M. Lindner', personality: 'apex', paceFactor: 0.995, preferredLane: -1.5, aggression: 0.80, brakeBiasM: -2.0, imperfectionAmp: 0.016, seed: 5.9 },
    mustang24: { name: 'C. Mies', personality: 'latebraker', paceFactor: 0.992, preferredLane: 1.6, aggression: 0.86, brakeBiasM: -4.0, imperfectionAmp: 0.020, seed: 7.2 },
    porsche: { name: 'A. Weber', personality: 'apex', paceFactor: 1.0, preferredLane: -1.7, aggression: 0.78, brakeBiasM: -2.5, imperfectionAmp: 0.014, seed: 1.1 },
    bmw: { name: 'D. Vanthoor', personality: 'apex', paceFactor: 1.015, preferredLane: -0.9, aggression: 0.84, brakeBiasM: -5.0, imperfectionAmp: 0.012, seed: 9.3 },
    corvette: { name: 'C. Eastwood', personality: 'latebraker', paceFactor: 0.996, preferredLane: 1.3, aggression: 0.85, brakeBiasM: -3.5, imperfectionAmp: 0.017, seed: 10.2 },
    bmwm4: { name: 'S. van der Linde', personality: 'apex', paceFactor: 1.002, preferredLane: -1.4, aggression: 0.81, brakeBiasM: -2.5, imperfectionAmp: 0.014, seed: 11.4 },
    rb22: { name: 'M. Verstappen', personality: 'apex', paceFactor: 1.02, preferredLane: 0.0, aggression: 0.90, brakeBiasM: -6.0, imperfectionAmp: 0.010, seed: 12.6 },
  };

  // Heavy (Mission X 1390kg, Ferrari 1360kg, Lamborghini 1340kg), low-downforce (Supra 0.38),
  // latebraker (Corvette/Lamborghini), and fast aero cars (BMW LMDh, RB22 F1)
  const mixedLineup = [
    CAR_SPECS[3],  // porsche-mission-x (heavy AWD)
    CAR_SPECS[0],  // ferrari-296-gt3 (heavy GT3)
    CAR_SPECS[1],  // lamborghini-huracan (heavy latebraker)
    CAR_SPECS[2],  // toyota-supra-gt300 (low downforce 0.38)
    CAR_SPECS[8],  // corvette-c8r-gt3 (latebraker)
    CAR_SPECS[7],  // bmw-m-hybrid-v8 (fast prototype)
    CAR_SPECS[10], // redbull-rb22-f1 (fastest aero)
  ];

  const circuits: ReadonlyArray<{
    id: 'silverstone' | 'hungaroring' | 'imola' | 'spa';
    anchor: { x: number; z: number };
    simSec: number;
  }> = [
    { id: 'silverstone', anchor: { x: -371.1, z: 219.0 }, simSec: 325 },
    { id: 'hungaroring', anchor: { x: -222.0, z: 382.6 }, simSec: 260 },
    { id: 'imola', anchor: { x: 203.7, z: -384.6 }, simSec: 245 },
    { id: 'spa', anchor: { x: -91.82, z: -748.91 }, simSec: 340 },
  ];

  for (const c of circuits) {
    const tr = createGlbCircuitTrack(c.id, GLB_CIRCUIT_CONTROL_POINTS[c.id], c.anchor);
    const ds = tr.totalLength / tr.sampleCount;

    // Ideal line must stay bounded and free of abrupt slope whips on all active tracks
    for (let i = 0; i < tr.sampleCount; i++) {
      const s = tr.samples[i];
      const next = tr.samples[(i + 1) % tr.sampleCount];
      assert.ok(
        Math.abs(s.idealLaneOffset) <= 2.05,
        `${c.id} idealLaneOffset ${s.idealLaneOffset.toFixed(2)}m exceeds [-2.05, 2.05]`,
      );
      const latSlope = Math.abs(next.idealLaneOffset - s.idealLaneOffset) / ds;
      assert.ok(
        latSlope <= 0.16,
        `${c.id} ideal-line lateral slope ${latSlope.toFixed(3)} exceeds 0.16 at s=${s.distance.toFixed(0)}m`,
      );
    }

    const openMock = {
      sampleGround: (x: number, z: number) => {
        const p = tr.project(x, z, 0);
        const s = p.sample;
        return {
          surface: p.surface,
          groundY: p.groundY,
          slopeX: s.tx * s.ty,
          slopeZ: s.tz * s.ty,
        };
      },
      resolveCornerCollision: () => null,
      getDistrictName: () => c.id.toUpperCase(),
      enforceSplineBarrier: true,
    };

    const cars = mixedLineup.map((spec, i) => {
      const slot = tr.getGridTransform(i);
      const v = createVehicleState(`ai-${i}`, spec, slot.x, slot.y, slot.z, slot.headingRad, false);
      v.trackT = slot.t;
      return v;
    });

    const prevTs = cars.map((v) => v.trackT);
    const progress = cars.map(() => 0);
    let maxAbsLat = 0;
    let worstS = 0;
    let barrierHits = 0;
    let hardResets = 0;
    const totalSteps = c.simSec * 60;

    for (let step = 0; step < totalSteps; step++) {
      updateVehicleSlipstreams(cars, 1 / 60);
      for (let i = 0; i < cars.length; i++) {
        const v = cars[i];
        const prevTimer = v.aiHardResetTimer;
        const ctrl = computeAiControls(v, profilesByKey[v.spec.modelKey], tr, cars, {
          dt: 1 / 60,
          difficulty: 'pro',
          openWorld: openMock,
        });
        if (prevTimer >= 2.45 && v.aiHardResetTimer === 0) hardResets++;
        stepVehiclePhysics(v, ctrl, tr, defaultAssists, 1 / 60, openMock);
      }
      for (let i = 0; i < cars.length; i++) {
        for (let j = i + 1; j < cars.length; j++) {
          resolveCarToCarCollision(cars[i], cars[j]);
        }
      }
      for (let i = 0; i < cars.length; i++) {
        const v = cars[i];
        let d = v.trackT - prevTs[i];
        if (d < -0.5) d += 1;
        if (d > 0.5) d -= 1;
        progress[i] += d;
        prevTs[i] = v.trackT;
        const al = Math.abs(v.lateralOffset);
        if (al > maxAbsLat) {
          maxAbsLat = al;
          worstS = v.trackT * tr.totalLength;
        }
        if (al >= tr.trackHalfWidth + 1.75) barrierHits++;
      }
    }

    const minLapsCompleted = Math.min(...progress);
    assert.ok(
      minLapsCompleted >= 2.0,
      `${c.id} expected all 7 cars to complete >= 2 laps (min=${minLapsCompleted.toFixed(2)})`,
    );
    assert.equal(hardResets, 0, `${c.id} multi-lap 7-car pack expected 0 hard resets`);
    assert.equal(barrierHits, 0, `${c.id} multi-lap 7-car pack expected 0 barrier hits`);
    assert.ok(
      maxAbsLat <= tr.trackHalfWidth + 0.5,
      `${c.id} multi-lap 7-car pack exceeded track limits: maxAbsLat=${maxAbsLat.toFixed(2)}m at s=${worstS.toFixed(0)}m`,
    );
  }
});

test('Solo Pro AI avoids severe mid-corner wrong-way steering flips on all 4 GLB circuits', () => {
  const circuits: ReadonlyArray<{
    id: 'silverstone' | 'hungaroring' | 'imola' | 'spa';
    anchor: { x: number; z: number };
    specIdx: number;
    profile: AiDriverProfile;
  }> = [
    {
      id: 'silverstone',
      anchor: { x: -371.1, z: 219.0 },
      specIdx: 1, // lamborghini latebraker
      profile: { name: 'S. Rossi', personality: 'latebraker', paceFactor: 0.985, preferredLane: 1.9, aggression: 0.92, brakeBiasM: -4.5, imperfectionAmp: 0.028, seed: 2.7 },
    },
    {
      id: 'hungaroring',
      anchor: { x: -222.0, z: 382.6 },
      specIdx: 0, // ferrari apex
      profile: { name: 'M. Lindner', personality: 'apex', paceFactor: 0.995, preferredLane: -1.5, aggression: 0.80, brakeBiasM: -2.0, imperfectionAmp: 0.016, seed: 5.9 },
    },
    {
      id: 'imola',
      anchor: { x: 203.7, z: -384.6 },
      specIdx: 1, // lamborghini latebraker
      profile: { name: 'S. Rossi', personality: 'latebraker', paceFactor: 0.985, preferredLane: 1.9, aggression: 0.92, brakeBiasM: -4.5, imperfectionAmp: 0.028, seed: 2.7 },
    },
    {
      id: 'spa',
      anchor: { x: -91.82, z: -748.91 },
      specIdx: 0, // ferrari apex
      profile: { name: 'M. Lindner', personality: 'apex', paceFactor: 0.995, preferredLane: -1.5, aggression: 0.80, brakeBiasM: -2.0, imperfectionAmp: 0.016, seed: 5.9 },
    },
  ];

  for (const c of circuits) {
    const tr = createGlbCircuitTrack(c.id, GLB_CIRCUIT_CONTROL_POINTS[c.id], c.anchor);
    const openMock = {
      sampleGround: (x: number, z: number) => {
        const p = tr.project(x, z, 0);
        const s = p.sample;
        return { surface: p.surface, groundY: p.groundY, slopeX: s.tx * s.ty, slopeZ: s.tz * s.ty };
      },
      resolveCornerCollision: () => null,
      getDistrictName: () => c.id.toUpperCase(),
      enforceSplineBarrier: true,
    };

    const g = tr.getGridTransform(0);
    const car = createVehicleState(`steer-${c.id}`, CAR_SPECS[c.specIdx], g.x, g.y, g.z, g.headingRad, false);
    car.trackT = g.t;

    let prevT = car.trackT;
    let prog = 0;
    let maxAbsLat = 0;
    let flipActive = false;
    let flipStartStep = 0;
    let flipPeakSteer = 0;
    let flipPeakS = 0;
    const flips: string[] = [];

    for (let step = 0; step < 320 * 60; step++) {
      const ctrl = computeAiControls(car, c.profile, tr, [car], {
        dt: 1 / 60,
        difficulty: 'pro',
        openWorld: openMock,
      });
      stepVehiclePhysics(car, ctrl, tr, defaultAssists, 1 / 60, openMock);

      let d = car.trackT - prevT;
      if (d < -0.5) d += 1;
      if (d > 0.5) d -= 1;
      prog += d;
      prevT = car.trackT;

      if (step > 120) {
        maxAbsLat = Math.max(maxAbsLat, Math.abs(car.lateralOffset));
        const curr = tr.sampleAt(car.trackT);
        const next15 = tr.sampleAt((car.trackT + 15 / tr.totalLength) % 1);
        const severeFlip =
          Math.abs(curr.curvature) >= 0.010 &&
          next15.curvature * curr.curvature > 0.00004 &&
          ctrl.steer * curr.curvature < 0 &&
          Math.abs(ctrl.steer) >= 0.35;

        if (severeFlip) {
          if (!flipActive) {
            flipActive = true;
            flipStartStep = step;
            flipPeakSteer = Math.abs(ctrl.steer);
            flipPeakS = car.trackT * tr.totalLength;
          } else if (Math.abs(ctrl.steer) > flipPeakSteer) {
            flipPeakSteer = Math.abs(ctrl.steer);
            flipPeakS = car.trackT * tr.totalLength;
          }
        } else if (flipActive) {
          const durMs = ((step - flipStartStep) / 60) * 1000;
          if (durMs >= 80) {
            flips.push(`s=${flipPeakS.toFixed(0)}m(|str|=${flipPeakSteer.toFixed(2)},${durMs.toFixed(0)}ms)`);
          }
          flipActive = false;
        }
      }

      if (prog >= 2.0) break;
    }

    assert.ok(prog >= 2.0, `${c.id} expected solo AI to complete 2 laps (got ${prog.toFixed(2)})`);
    assert.ok(
      maxAbsLat < tr.trackHalfWidth * 0.60,
      `${c.id} solo AI exceeded corridor: maxAbsLat=${maxAbsLat.toFixed(2)}m`,
    );
    assert.equal(flips.length, 0, `${c.id} had severe mid-corner wrong-way steering flips: ${flips.join(', ')}`);
  }
});

test('cameraSafety: clampElevationAboveGround handles NaN, undefined, low Y, and elevated terrain', () => {
  assert.equal(sanitizeFiniteNumber(Number.NaN, 12.5), 12.5);
  assert.equal(sanitizeFiniteNumber(undefined, 7), 7);
  assert.equal(sanitizeFiniteNumber(Number.NEGATIVE_INFINITY, 3), 3);

  // NaN / undefined camera Y falls back safely above track
  assert.ok(clampElevationAboveGround(Number.NaN, 10, 10, 2.0) >= 12.0);
  assert.ok(clampElevationAboveGround(undefined, undefined, 15, 2.0) >= 17.0);

  // Camera below sloped terrain gets clamped above terrain
  assert.equal(clampElevationAboveGround(11.0, 18.5, 10.0, 2.0), 20.5);

  // Absurdly low ground raycast (e.g. hole in mesh) falls back to track elevation
  assert.equal(clampElevationAboveGround(-500, -1000, 14.0, 2.0), 16.0);

  // Camera already safely above terrain stays unchanged
  assert.equal(clampElevationAboveGround(25.0, 12.0, 10.0, 2.0), 25.0);
});

test('cameraSafety: buildTvCameraStations stays above GLB circuit track & elevated off-track terrain', () => {
  const imolaTrack = createGlbCircuitTrack('imola', GLB_CIRCUIT_CONTROL_POINTS.imola, {
    x: GLB_CIRCUIT_CONTROL_POINTS.imola[0].x,
    z: GLB_CIRCUIT_CONTROL_POINTS.imola[0].z,
  });

  // Simulate steep off-track embankment (+6m above track) and occasional NaN/null ground hits
  let callIdx = 0;
  const stations = buildTvCameraStations(
    imolaTrack,
    (_x, _z, refY) => {
      callIdx++;
      if (callIdx % 3 === 0) return Number.NaN;
      if (callIdx % 4 === 0) return null;
      return refY + 6.0;
    },
    10,
  );

  assert.equal(stations.length, 10);
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const sample = imolaTrack.sampleAt(st.t);
    assert.ok(Number.isFinite(st.x) && Number.isFinite(st.y) && Number.isFinite(st.z));
    assert.ok(
      st.y >= sample.y + 2.4,
      `TV station ${i} must stay above track surface (${st.y.toFixed(2)} < ${(sample.y + 2.4).toFixed(2)})`,
    );
  }

  // Selecting initial TV camera picks station ahead of current car trackT
  const chosenIdx = selectInitialTvCameraIndex(stations, 0.32, imolaTrack.totalLength);
  assert.equal(chosenIdx, 4);
});

test('vehiclePhysics: Auto-Y clamps cleanly and recovers from NaN or under-terrain ground hits', () => {
  const track = new RaceTrack(360, TRACK_PRESETS[0].id);
  const slot = track.getGridTransform(0);
  const spec = CAR_SPECS[0];
  const car = createVehicleState('player', spec, slot.x, slot.y, slot.z, slot.headingRad, true);

  // Inject NaN Y/vy and an openWorld collider returning NaN / under-track values
  car.y = Number.NaN;
  car.vy = Number.NaN;
  car.wheelGroundY = [Number.NaN, Number.NaN, Number.NaN, Number.NaN];

  const brokenCollider = {
    sampleGround: () => ({ surface: 'asphalt' as const, groundY: Number.NaN, slopeX: Number.NaN, slopeZ: Number.NaN }),
    sampleGroundPure: () => ({ surface: 'asphalt' as const, groundY: -999, slopeX: 0, slopeZ: 0 }),
    resolveCornerCollision: () => null,
    getDistrictName: () => 'Test',
  };

  stepVehiclePhysics(
    car,
    { throttle: 0.2, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false },
    track,
    defaultAssists,
    1 / 60,
    brokenCollider,
  );

  assert.ok(Number.isFinite(car.y), 'car.y must recover to finite number');
  assert.ok(Number.isFinite(car.vy), 'car.vy must recover to finite number');
  assert.ok(car.y >= slot.y - 1.0, `car.y must stay on/above track fallback (got ${car.y}, slot.y=${slot.y})`);

  // Also test procedural mode recovery when car drops far below track
  car.y = -250;
  car.vy = -50;
  stepVehiclePhysics(
    car,
    { throttle: 0.2, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false },
    track,
    defaultAssists,
    1 / 60,
  );
  assert.ok(Number.isFinite(car.y) && car.y >= slot.y - 1.0, `procedural car.y must clamp above track (got ${car.y})`);
});

test('audio: AI proximity voice pool attenuation, camera-relative pan, Doppler, and pass-by whoosh', () => {
  assert.ok(AI_AUDIO_VOICE_COUNT >= 3 && AI_AUDIO_VOICE_COUNT <= 6, 'AI voice pool should stay bounded to 3-6 voices');

  // Distance roll-off: monotonic decrease and strictly 0 at/beyond max distance or invalid inputs
  const nearAtt = computeAiDistanceAttenuation(5);
  const midAtt = computeAiDistanceAttenuation(25);
  const farAtt = computeAiDistanceAttenuation(70);
  assert.ok(nearAtt > midAtt && midAtt > farAtt && farAtt > 0);
  assert.equal(computeAiDistanceAttenuation(AI_MAX_AUDIBLE_DIST_M), 0);
  assert.equal(computeAiDistanceAttenuation(AI_MAX_AUDIBLE_DIST_M + 40), 0);
  assert.equal(computeAiDistanceAttenuation(Number.NaN), 0);

  // Camera-relative stereo panning: car on right (+X when right=(1,0)) pans positive, left pans negative
  const panRight = computeAiStereoPan(10, 0, 1, 0, 10);
  const panLeft = computeAiStereoPan(-10, 0, 1, 0, 10);
  const panCenter = computeAiStereoPan(0, 15, 1, 0, 15);
  assert.ok(panRight > 0.6 && panRight <= 0.82);
  assert.ok(panLeft < -0.6 && panLeft >= -0.82);
  assert.equal(panCenter, 0);

  // Doppler shift: approaching rival pitches up (>1), receding pitches down (<1)
  const approaching = computeDopplerPitchRatio(0, 20, 0, -45);
  const receding = computeDopplerPitchRatio(0, 20, 0, 45);
  assert.ok(approaching > 1.05, `Approaching Doppler expected >1.05, got ${approaching}`);
  assert.ok(receding < 0.95, `Receding Doppler expected <0.95, got ${receding}`);

  // Pass-by whoosh: 0 when far or slow, audible on close high-speed overtake
  assert.equal(computeAiWhooshGain(35, 40), 0);
  assert.equal(computeAiWhooshGain(6, 2), 0);
  assert.ok(computeAiWhooshGain(6, 32) > 0.08);
});

test('2D Ideal Line Editor: cyclic spline interpolation, clamping, edge cases, JSON & track.ts export', () => {
  const hw = 8.2;
  const maxOff = getIdealLineMaxOffset(hw);
  assert.ok(maxOff > 5.5 && maxOff < hw, `expected safe max lateral offset, got ${maxOff}`);
  assert.equal(clampLateralOffset(50, hw), maxOff);
  assert.equal(clampLateralOffset(-50, hw), -maxOff);
  assert.equal(clampLateralOffset(Number.NaN, hw), 0);

  // Edge cases: 0, 1, 2 points and unsorted/duplicate inputs
  assert.equal(evaluateCyclicIdealLineAtT([], 0.3, maxOff), 0);
  assert.equal(evaluateCyclicIdealLineAtT([{ t: 0.25, lateralOffset: 3.1 }], 0.8, maxOff), 3.1);
  assert.equal(evaluateCyclicIdealLineAtT([{ t: 0.25, lateralOffset: 99 }], 0.8, maxOff), maxOff);

  const twoPtOffsets = evaluateCyclicIdealLineOffsets(
    [
      { t: 0.75, lateralOffset: -3.0 },
      { t: 0.25, lateralOffset: 3.0 },
      { t: 0.2504, lateralOffset: 3.5 }, // duplicate within 0.001 should replace previous
    ],
    100,
    hw,
  );
  assert.ok(Math.abs(twoPtOffsets[25] - 3.5) < 0.08, `knot replacement at t=0.25 failed: ${twoPtOffsets[25]}`);
  assert.ok(Math.abs(twoPtOffsets[75] - -3.0) < 0.08, `knot at t=0.75 failed: ${twoPtOffsets[75]}`);

  // Cyclic continuity across start/finish (t = 0.99 -> 0.01) & free unclamped placement
  const rawPts = [
    { t: 0.92, lateralOffset: 12.5 }, // preserved beyond narrow corridor (curb/runoff)
    { t: 0.08, lateralOffset: 4.5 },
    { t: 0.35, lateralOffset: -14.0 }, // preserved beyond narrow corridor
    { t: 0.65, lateralOffset: 2.0 },
  ];
  const freeNorm = normalizeControlPoints(rawPts, hw);
  assert.equal(freeNorm.length, 4);
  assert.equal(freeNorm[0].lateralOffset, 4.5);
  assert.equal(freeNorm[1].lateralOffset, -14.0);
  assert.equal(freeNorm[3].lateralOffset, 12.5);
  assert.equal(clampFreeLateralOffset(500), FREE_IDEAL_LINE_MAX_OFFSET_M);
  assert.equal(clampFreeLateralOffset(-500), -FREE_IDEAL_LINE_MAX_OFFSET_M);

  // Explicit corridor clamping still available when requested
  const norm = normalizeControlPoints(rawPts, hw, { clampToCorridor: true });
  assert.equal(norm.length, 4);
  for (const p of norm) {
    assert.ok(Math.abs(p.lateralOffset) <= maxOff + 1e-9);
  }
  const offsets = evaluateCyclicIdealLineOffsets(rawPts, 360, hw);
  for (let i = 0; i < offsets.length; i++) {
    assert.ok(Number.isFinite(offsets[i]) && Math.abs(offsets[i]) <= FREE_IDEAL_LINE_MAX_OFFSET_M + 1e-6);
  }
  const wrapJump = Math.abs(offsets[0] - offsets[offsets.length - 1]);
  assert.ok(wrapJump < 0.35, `Expected smooth cyclic wrap across S/F, got jump ${wrapJump.toFixed(3)}m`);

  // Zone classification (asphalt / curb / offtrack)
  assert.equal(classifyPointZone(3.0, 5.2, 6.8), 'asphalt');
  assert.equal(classifyPointZone(7.5, 5.2, 6.8), 'curb');
  assert.equal(classifyPointZone(-8.5, 5.2, 6.8), 'offtrack');

  // JSON round-trip preserves free-placed offsets & track.ts export formatting
  const track = new RaceTrack(360, 'alpine-gp');
  const json = formatCustomIdealLineJson(track, 'alpine-gp', rawPts);
  const parsed = parseCustomIdealLineJson(json);
  assert.ok(parsed !== null);
  assert.equal(parsed.trackId, 'alpine-gp');
  assert.equal(parsed.controlPoints.length, 4);
  assert.ok(Math.abs(parsed.controlPoints[0].lateralOffset - freeNorm[0].lateralOffset) < 0.02);
  assert.ok(Math.abs(parsed.controlPoints[1].lateralOffset - freeNorm[1].lateralOffset) < 0.02);

  const rawJsonObj = JSON.parse(json) as { idealLaneOffsets: number[] };
  assert.equal(rawJsonObj.idealLaneOffsets.length, track.sampleCount);

  const tsSnippet = formatIdealLineForTrackTs('alpine-gp', rawPts, hw);
  assert.ok(tsSnippet.includes("BUILTIN_CUSTOM_IDEAL_LINES['alpine-gp']"));
  assert.ok(tsSnippet.includes('lateralOffset:'));

  // Local window projection stays near requested t and keeps free unclamped lateral offset
  const sampleAt10 = track.sampleAt(0.1);
  const dragProj = projectPointNearT(
    track,
    sampleAt10.x + sampleAt10.rx * 14.0,
    sampleAt10.z + sampleAt10.rz * 14.0,
    0.1,
    45,
    true,
  );
  assert.ok(Math.abs(dragProj.t - 0.1) < 1e-6);
  assert.ok(Math.abs(dragProj.lateralOffset - 14.0) < 0.05);

  const seeded = seedControlPointsFromAutoLine(track, 24);
  assert.equal(seeded.length, 24);
});

test('RaceTrack.applyCustomIdealLine applies offsets, updates metrics, and resets cleanly', () => {
  const track = new RaceTrack(360, 'alpine-gp');
  const origOffsets = Float32Array.from(track.samples, (s) => s.idealLaneOffset);
  const origSpeeds = Float32Array.from(track.samples, (s) => s.recommendedSpeedMs);
  assert.equal(track.hasCustomIdealLine, false);

  const customPts = [
    { t: 0.0, lateralOffset: -3.2 },
    { t: 0.25, lateralOffset: 3.4 },
    { t: 0.5, lateralOffset: -3.2 },
    { t: 0.75, lateralOffset: 3.4 },
  ];
  track.applyCustomIdealLine(customPts);
  assert.equal(track.hasCustomIdealLine, true);
  assert.equal(track.customIdealLineControlPoints.length, 4);
  assert.ok(Math.abs(track.samples[0].idealLaneOffset - -3.2) < 0.08);
  assert.ok(Math.abs(track.samples[90].idealLaneOffset - 3.4) < 0.08);

  let speedDiffSum = 0;
  for (let i = 0; i < track.sampleCount; i++) {
    speedDiffSum += Math.abs(track.samples[i].recommendedSpeedMs - origSpeeds[i]);
  }
  assert.ok(speedDiffSum > 1, 'Expected recommendedSpeedMs to recompute for custom line');

  // Reset back to auto-computed default racing line
  track.applyCustomIdealLine(null);
  assert.equal(track.hasCustomIdealLine, false);
  assert.equal(track.customIdealLineControlPoints.length, 0);
  for (let i = 0; i < track.sampleCount; i++) {
    assert.ok(
      Math.abs(track.samples[i].idealLaneOffset - origOffsets[i]) < 1e-6,
      `Sample ${i} did not restore default idealLaneOffset`,
    );
  }
});

test('Racing AI prefers custom ideal line (even over referenceLap) while keeping overtaking active', () => {
  const track = new RaceTrack(360, 'alpine-gp');
  const spec = CAR_SPECS[0];
  const profile: AiDriverProfile = {
    name: 'Test AI',
    preferredLane: 0.0,
    paceFactor: 1.0,
    personality: 'smooth',
    aggression: 0.85,
    brakeBiasM: 0,
    imperfectionAmp: 0,
    seed: 1,
  };
  const assists: DrivingAssists = { abs: true, tcs: true, esc: true, transmission: 'auto' };

  // Apply a constant -3.2m (left) custom ideal line around the main straight
  track.applyCustomIdealLine([
    { t: 0.0, lateralOffset: -3.2 },
    { t: 0.25, lateralOffset: -3.2 },
    { t: 0.5, lateralOffset: -3.2 },
    { t: 0.75, lateralOffset: -3.2 },
  ]);
  invalidateAiSpeedProfile(track);

  // Build a conflicting referenceLap biased +3.5m right
  const refN = DEFAULT_AI_REF_LAP_SAMPLES;
  const refLat = new Float32Array(refN).fill(3.5);
  const refSpeed = new Float32Array(refN).fill(50);
  const refBrake = new Float32Array(refN).fill(0);
  const refThrottle = new Float32Array(refN).fill(1);
  const conflictingRef = {
    version: 1 as const,
    trackId: 'alpine-gp',
    carSpecId: spec.id,
    lapTimeSec: 40,
    recordedAtIso: new Date().toISOString(),
    sampleCount: refN,
    lateralOffset: refLat,
    speedMs: refSpeed,
    brake: refBrake,
    throttle: refThrottle,
  };

  // Start AI on centerline heading down the main straight at ~100 km/h
  const s0 = track.sampleAt(0.0);
  const ai = createVehicleState('ai-custom-test', spec, s0.x, s0.y, s0.z, Math.atan2(s0.tx, s0.tz), false);
  ai.vx = s0.tx * 28;
  ai.vz = s0.tz * 28;
  ai.speedMs = 28;
  ai.speedKmh = 28 * 3.6;
  ai.trackT = 0.0;
  ai.lateralOffset = 0.0;
  ai.aiLaneOffset = 0.0;

  for (let step = 0; step < 240; step++) {
    const ctrl = computeAiControls(ai, profile, track, [ai], {
      dt: 1 / 60,
      difficulty: 'pro',
      referenceLap: conflictingRef,
    });
    stepVehiclePhysics(ai, { ...ctrl, shiftUp: false, shiftDown: false }, track, assists, 1 / 60);
  }
  assert.ok(
    ai.lateralOffset < -1.8 && Math.abs(ai.lateralOffset - -3.2) < 1.8,
    `Expected AI to converge toward -3.2m custom ideal line despite conflicting refLap, got ${ai.lateralOffset.toFixed(2)}m`,
  );

  // Now place a slower blocker directly on the custom ideal line ahead — AI must overtake safely
  const sLead = track.sampleAt(0.025);
  const blocker = createVehicleState(
    'blocker',
    spec,
    sLead.x + sLead.rx * -3.2,
    sLead.y,
    sLead.z + sLead.rz * -3.2,
    Math.atan2(sLead.tx, sLead.tz),
    false,
  );
  blocker.vx = sLead.tx * 16;
  blocker.vz = sLead.tz * 16;
  blocker.speedMs = 16;
  blocker.speedKmh = 16 * 3.6;
  blocker.trackT = 0.025;
  blocker.lateralOffset = -3.2;

  const sChase = track.sampleAt(0.0);
  const chaser = createVehicleState(
    'chaser',
    spec,
    sChase.x + sChase.rx * -3.2,
    sChase.y,
    sChase.z + sChase.rz * -3.2,
    Math.atan2(sChase.tx, sChase.tz),
    false,
  );
  chaser.vx = sChase.tx * 34;
  chaser.vz = sChase.tz * 34;
  chaser.speedMs = 34;
  chaser.speedKmh = 34 * 3.6;
  chaser.trackT = 0.0;
  chaser.lateralOffset = -3.2;
  chaser.aiLaneOffset = -3.2;

  let maxLatAwayFromBlocker = 0;
  let collided = false;
  for (let step = 0; step < 180; step++) {
    const chaserCtrl = computeAiControls(chaser, profile, track, [chaser, blocker], {
      dt: 1 / 60,
      difficulty: 'pro',
    });
    const blockerCtrl = { throttle: 0.25, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false };
    stepVehiclePhysics(chaser, { ...chaserCtrl, shiftUp: false, shiftDown: false }, track, assists, 1 / 60);
    stepVehiclePhysics(blocker, blockerCtrl, track, assists, 1 / 60);
    const impact = resolveCarToCarCollision(chaser, blocker);
    if (impact > 0.05) collided = true;
    maxLatAwayFromBlocker = Math.max(maxLatAwayFromBlocker, chaser.lateralOffset - blocker.lateralOffset);
    assert.ok(
      Math.abs(chaser.lateralOffset) <= track.trackHalfWidth + 0.5,
      `Overtaking AI left track limits: ${chaser.lateralOffset.toFixed(2)}m`,
    );
  }
  assert.equal(collided, false, 'AI overtaking on custom ideal line must avoid colliding with blocker');
  assert.ok(
    maxLatAwayFromBlocker > 1.8,
    `Expected AI to steer around blocker on custom line, max lateral offset delta was ${maxLatAwayFromBlocker.toFixed(2)}m`,
  );
});

test('GLB tracks have smooth normals, zero inner-edge folds on all 5 circuits, and calmer curvature', () => {
  const circuits: ReadonlyArray<{
    id: 'hungaroring' | 'spa' | 'silverstone' | 'imola' | 'zandvoort';
    maxNormalStepDeg: number;
    allowBacktracks: boolean;
  }> = [
    { id: 'hungaroring', maxNormalStepDeg: 14, allowBacktracks: false },
    { id: 'spa', maxNormalStepDeg: 20, allowBacktracks: false },
    { id: 'silverstone', maxNormalStepDeg: 18, allowBacktracks: false },
    { id: 'imola', maxNormalStepDeg: 12, allowBacktracks: false },
    { id: 'zandvoort', maxNormalStepDeg: 18, allowBacktracks: false },
  ];

  for (const c of circuits) {
    const pts = GLB_CIRCUIT_CONTROL_POINTS[c.id];
    const tr = createGlbCircuitTrack(c.id, pts, { x: pts[0].x, z: pts[0].z });
    let maxNormalStep = 0;
    let backtracks = 0;
    const hw = tr.trackHalfWidth;

    for (let i = 0; i < tr.sampleCount; i++) {
      const s0 = tr.samples[i];
      const s1 = tr.samples[(i + 1) % tr.sampleCount];
      assert.ok(Number.isFinite(s0.leftEdgeWidth) && Number.isFinite(s0.rightEdgeWidth));
      assert.equal(s0.leftEdgeWidth, hw);
      assert.equal(s0.rightEdgeWidth, hw);

      const nDot = Math.max(-1, Math.min(1, s0.rx * s1.rx + s0.rz * s1.rz));
      maxNormalStep = Math.max(maxNormalStep, (Math.acos(nDot) * 180) / Math.PI);

      for (const side of [-1, 1]) {
        const p0x = s0.x + s0.rx * side * hw;
        const p0z = s0.z + s0.rz * side * hw;
        const p1x = s1.x + s1.rx * side * hw;
        const p1z = s1.z + s1.rz * side * hw;
        if ((p1x - p0x) * s0.tx + (p1z - p0z) * s0.tz < 0) backtracks++;
      }
    }

    assert.ok(
      maxNormalStep < c.maxNormalStepDeg,
      `${c.id} maxNormalStepDeg=${maxNormalStep.toFixed(1)}° >= ${c.maxNormalStepDeg}°`,
    );
    if (!c.allowBacktracks) {
      assert.equal(backtracks, 0, `${c.id} had ${backtracks} inner-edge backtracking fold(s)`);
    }
  }
});

test('RaceTrack.measureAsphaltEdges captures asymmetric road widths, filters dropouts, caps aprons, and clamps custom lines', () => {
  const tr = new RaceTrack(360, 'alpine-gp');
  assert.equal(tr.hasMeasuredAsphaltEdges, false);

  // Synthetic variable-width road: 5.2m left, 6.8m right; dropout crack at sample 40; huge 30m apron at sample 100
  const isMainRoad = (x: number, z: number, hintY?: number) => {
    const p = tr.project(x, z);
    if (typeof hintY === 'number' && Math.abs(p.sample.y - hintY) > 1.8) return false;
    const idx = p.sampleIndex;
    if (idx === 40 && Math.abs(p.lateralOffset) > 1.5) return false; // 1-sample crack dropout
    if (idx === 100 && p.lateralOffset >= 0 && p.lateralOffset <= 30) return true; // wide pit apron
    return p.lateralOffset >= -5.2 && p.lateralOffset <= 6.8;
  };
  const sampleGroundPure = (x: number, z: number) => {
    const p = tr.project(x, z);
    return { surface: isMainRoad(x, z, p.sample.y) ? ('asphalt' as const) : ('grass' as const), groundY: p.sample.y };
  };

  tr.measureAsphaltEdges(sampleGroundPure, isMainRoad);
  assert.equal(tr.hasMeasuredAsphaltEdges, true);

  // Check nominal asymmetric widths & dropout rejection
  assert.ok(Math.abs(tr.samples[20].leftEdgeWidth - 5.2) < 0.35, `left edge=${tr.samples[20].leftEdgeWidth}`);
  assert.ok(Math.abs(tr.samples[20].rightEdgeWidth - 6.8) < 0.35, `right edge=${tr.samples[20].rightEdgeWidth}`);
  assert.ok(tr.samples[40].leftEdgeWidth > 4.2 && tr.samples[40].rightEdgeWidth > 5.5, '1-sample dropout must be filtered');
  // Pit apron must stay capped to maxProbe (<= trackHalfWidth + 4.5 = 12.7m)
  assert.ok(tr.samples[100].rightEdgeWidth <= Math.min(13.0, tr.trackHalfWidth + 4.5) + 0.01);

  const avgWidth = tr.getAverageTrackWidth();
  assert.ok(avgWidth > 11.2 && avgWidth < 13.0, `unexpected avg width: ${avgWidth.toFixed(2)}m`);

  // Free-placed custom ideal line preserves curb/runoff offsets directly on samples
  const freePts = [
    { t: 0.0, lateralOffset: -10.0 },
    { t: 0.5, lateralOffset: 10.0 },
  ];
  tr.applyCustomIdealLine(freePts);
  assert.ok(Math.abs(tr.samples[0].idealLaneOffset - -10.0) < 0.05, 'free offset at t=0 must be preserved');
  assert.ok(Math.abs(tr.samples[180].idealLaneOffset - 10.0) < 0.05, 'free offset at t=0.5 must be preserved');

  // Explicit per-sample edge clamping still constrains to asymmetric measured asphalt corridor when passed
  const clampedOffsets = evaluateCyclicIdealLineOffsets(freePts, tr.sampleCount, tr.trackHalfWidth, tr.samples);
  for (let i = 0; i < tr.sampleCount; i++) {
    const s = tr.samples[i];
    const minOff = -Math.max(0.5, Math.min(s.leftEdgeWidth - 1.2, s.leftEdgeWidth * 0.82));
    const maxOff = Math.max(0.5, Math.min(s.rightEdgeWidth - 1.2, s.rightEdgeWidth * 0.82));
    assert.ok(
      clampedOffsets[i] >= minOff - 1e-4 && clampedOffsets[i] <= maxOff + 1e-4,
      `sample ${i} offset ${clampedOffsets[i].toFixed(2)} outside [${minOff.toFixed(2)}, ${maxOff.toFixed(2)}]`,
    );
  }
});

test('snapControlPointsToRoadAsphalt feathers single-point sideways snaps without razor spikes', () => {
  const straight = Array.from({ length: 12 }, (_, i) => ({ x: 0, y: 0, z: i * 8 }));
  const snapped = snapControlPointsToRoadAsphalt(straight, (x, z, hintY) => {
    // Only index 5 is shifted 8m sideways (+X)
    if (Math.abs(z - 40) < 0.1) return { x: 8, y: hintY, z };
    return { x, y: hintY, z };
  });
  // Peak spike at index 5 must be damped down from 8.0m and neighbors must smoothly transition
  assert.ok(snapped[5].x < 7.8, `expected snapped spike damped, got x=${snapped[5].x}`);
  assert.ok(snapped[4].x > 0.3 && snapped[6].x > 0.3, `expected neighbors to feather sideways snap: ${snapped[4].x}, ${snapped[6].x}`);
  assert.equal(snapped[0].x, 0, 'far points outside ±2 neighbors must remain untouched');
});

test('Silverstone centerline has no sharp V-kinks, accurate length, and zero backtracks', () => {
  const pts = GLB_CIRCUIT_CONTROL_POINTS.silverstone;
  const n = pts.length;
  assert.ok(n >= 500, `Expected dense Silverstone centerline, got ${n} points`);

  let totalLen = 0;
  let maxSegmentAngle = 0;
  let maxAngleIdx = -1;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const ax = p1.x - p0.x;
    const az = p1.z - p0.z;
    const bx = p2.x - p1.x;
    const bz = p2.z - p1.z;
    const la = Math.hypot(ax, az);
    const lb = Math.hypot(bx, bz);
    totalLen += lb;
    const dot = Math.max(-1, Math.min(1, (ax * bx + az * bz) / (la * lb || 1)));
    const ang = (Math.acos(dot) * 180) / Math.PI;
    if (ang > maxSegmentAngle) {
      maxSegmentAngle = ang;
      maxAngleIdx = i;
    }
  }
  assert.ok(
    totalLen >= 5850 && totalLen <= 5960,
    `Expected Silverstone raw length in 5850..5960m, got ${totalLen.toFixed(1)}m`,
  );
  assert.ok(
    maxSegmentAngle < 35,
    `Expected no sharp V-kinks (<35°) on Silverstone, got ${maxSegmentAngle.toFixed(1)}° at index ${maxAngleIdx}`,
  );
});

test('evaluateClosedWorldSpline passes exactly through placed (x, z) handles and handles edge cases', () => {
  assert.deepEqual(evaluateClosedWorldSpline([]), []);
  assert.deepEqual(evaluateClosedWorldSpline([{ x: 10, z: 20 }]), [{ x: 10, z: 20 }]);
  assert.deepEqual(evaluateClosedWorldSpline([{ x: 0, z: 0 }, { x: 10, z: 5 }]), [
    { x: 0, z: 0 },
    { x: 10, z: 5 },
  ]);

  // Unevenly spaced closed loop (tests centripetal Catmull-Rom cusp/overshoot freedom)
  const knots = [
    { x: 0, z: 0 },
    { x: 120, z: 0 },
    { x: 126, z: 8 },
    { x: 120, z: 60 },
    { x: 0, z: 60 },
  ];
  const curve = evaluateClosedWorldSpline(knots);
  assert.ok(curve.length >= knots.length * 16);

  // Every knot must be hit exactly
  for (const knot of knots) {
    let minDist = Infinity;
    for (const p of curve) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z));
      const d = Math.hypot(p.x - knot.x, p.z - knot.z);
      if (d < minDist) minDist = d;
    }
    assert.ok(minDist < 1e-9, `Expected knot (${knot.x}, ${knot.z}) to be hit exactly, got minDist=${minDist}`);
  }

  // No huge overshoot around the short uneven segment (120,0) -> (126,8)
  for (const p of curve) {
    assert.ok(p.x >= -15 && p.x <= 140 && p.z >= -15 && p.z <= 75, `Unexpected overshoot at (${p.x}, ${p.z})`);
  }
});

test('World-space (x, z) ideal line projection, JSON round-trip, and legacy fallback', () => {
  const tr = createGlbCircuitTrack('silverstone', GLB_CIRCUIT_CONTROL_POINTS.silverstone, {
    x: GLB_CIRCUIT_CONTROL_POINTS.silverstone[0].x,
    z: GLB_CIRCUIT_CONTROL_POINTS.silverstone[0].z,
  });

  // Seed adaptive world-space control points from the auto line
  const seeded = seedControlPointsFromAutoLine(tr, 72, { adaptive: true });
  assert.equal(seeded.length, 72);
  for (const p of seeded) {
    assert.ok(typeof p.x === 'number' && Number.isFinite(p.x));
    assert.ok(typeof p.z === 'number' && Number.isFinite(p.z));
  }

  // Projecting world-space spline offsets around Silverstone (including The Loop & Brooklands) stays clean & finite
  const projOffsets = projectWorldSplineToTrackOffsets(tr, seeded);
  assert.equal(projOffsets.length, tr.sampleCount);
  for (let i = 0; i < tr.sampleCount; i++) {
    assert.ok(Number.isFinite(projOffsets[i]));
    assert.ok(Math.abs(projOffsets[i]) <= tr.trackHalfWidth);
  }

  // Verify world-space spline through explicit points with known +3.5m/-3.5m offsets hits accurately
  const alpine = new RaceTrack(360, 'alpine-gp');
  const testPts = [0.0, 0.25, 0.5, 0.75].map((t, idx) => {
    const lat = idx % 2 === 0 ? 3.5 : -3.5;
    const s = alpine.sampleAt(t);
    return { t, lateralOffset: lat, x: s.x + s.rx * lat, z: s.z + s.rz * lat };
  });
  const worldOffsets = evaluateCustomIdealLineTrackOffsets(testPts, alpine);
  assert.ok(Math.abs(worldOffsets[0] - 3.5) < 0.25, `Expected ~3.5m at t=0, got ${worldOffsets[0]}`);
  assert.ok(Math.abs(worldOffsets[90] - -3.5) < 0.25, `Expected ~-3.5m at t=0.25, got ${worldOffsets[90]}`);

  // RaceTrack.applyCustomIdealLine accepts world-space points
  alpine.applyCustomIdealLine(testPts);
  assert.equal(alpine.hasCustomIdealLine, true);
  assert.ok(Math.abs(alpine.samples[0].idealLaneOffset - 3.5) < 0.25);

  // JSON & track.ts export preserve (x, z)
  const json = formatCustomIdealLineJson(alpine, 'alpine-gp', testPts);
  const parsed = parseCustomIdealLineJson(json);
  assert.ok(parsed !== null);
  assert.ok(typeof parsed.controlPoints[0].x === 'number' && typeof parsed.controlPoints[0].z === 'number');
  assert.ok(Math.abs(parsed.controlPoints[0].x! - testPts[0].x) < 0.05);
  assert.ok(Math.abs(parsed.controlPoints[0].z! - testPts[0].z) < 0.05);

  const snippet = formatIdealLineForTrackTs('alpine-gp', testPts, alpine.trackHalfWidth);
  assert.ok(snippet.includes('x:') && snippet.includes('z:'));

  // Legacy (t, lateralOffset) points without (x, z) remain 100% supported
  const legacyPts = [
    { t: 0.0, lateralOffset: -2.4 },
    { t: 0.5, lateralOffset: 2.6 },
  ];
  const legacyOffsets = evaluateCustomIdealLineTrackOffsets(legacyPts, alpine);
  const expectedLegacy = evaluateCyclicIdealLineOffsets(legacyPts, alpine.sampleCount, alpine.trackHalfWidth);
  for (let i = 0; i < alpine.sampleCount; i++) {
    assert.ok(Math.abs(legacyOffsets[i] - expectedLegacy[i]) < 1e-6);
  }
});
