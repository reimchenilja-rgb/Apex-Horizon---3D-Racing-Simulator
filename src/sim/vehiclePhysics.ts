import { CarSpec, evaluateTorqueCurve } from './carSpecs';
import {
  RaceTrack,
  RUNOFF_HALF_WIDTH,
  SurfaceType,
  TRACK_HALF_WIDTH,
  TrackProjection,
} from './track';

/** Fester Physik-Takt (120 Hz) für reproduzierbare Fahrzeugreaktionen unabhängig von den FPS. */
export const FIXED_DT = 1 / 120;
/** Maximales Frame-Delta pro Render-Schritt (verhindert Sprünge nach Tab-Wechsel oder Rucklern). */
export const MAX_FRAME_DT = 0.05;

/**
 * Zentrale Simcade-GT3 Tuning-Konfiguration.
 * Alle wichtigen Parameter für Grip, Fahrzeugbalance, Fahrwerk, Lenkung, Motorbremse,
 * Aerodynamik, Assistenzsysteme und Untergründe lassen sich hier an einer Stelle feinjustieren.
 */
export const HANDLING_CONFIG = {
  timing: {
    fixedDt: FIXED_DT,
    maxFrameDt: MAX_FRAME_DT,
    maxSubstepsPerFrame: 8,
  },
  chassis: {
    // Referenzwerte (fahrzeugspezifisch überschrieben durch CarSpec)
    defaultMassKg: 1460,
    defaultWheelbaseM: 2.74,
    defaultTrackWidthM: 1.88,
    defaultCgHeightM: 0.45,
    defaultFrontWeightBias: 0.48,
    // Trägheitsmoment-Faktoren um die Hochachse (Yaw)
    yawInertiaLongFactor: 0.24,
    yawInertiaLatFactor: 0.14,
    // Straffes GT3-Fahrwerk: realistische, spürbare Gewichtsverlagerung mit natürlicher Feder-Dämpfung
    maxPitchRad: 0.048,
    maxRollRad: 0.052,
    pitchGain: 0.0026,
    rollGain: 0.0031,
    suspensionDampHz: 7.2,
    roadHeightFreqRad: 26.0,
    roadPitchFreqRad: 17.0,
    roadRollFreqRad: 15.0,
    bodyPitchFreqRad: 12.5,
    bodyRollFreqRad: 11.2,
    dampingRatio: 0.98,
    bodyDampingRatio: 0.78,
    maxCurbSpikeM: 0.055,
    maxRoadAngVelRad: 1.05,
    // Geometrische Anhebung des Chassis bei Pitch/Roll, damit Räder nicht im Asphalt versinken
    tireGroundLiftPitch: 1.15,
    tireGroundLiftRoll: 0.75,
    heaveMaxM: 0.0,
  },
  tires: {
    // Globaler Grip-Multiplikator für alle Fahrzeuge (+12.5% für direkteren Grip)
    globalGripScale: 1.26,
    // Load Sensitivity: Doppelte Radlast bringt etwas weniger als doppelten Grip
    loadSensitivityExp: -0.12,
    loadSensitivityMin: 0.82,
    loadSensitivityMax: 1.12,
    // Reifen-Relaxationslänge für sanften Seitenkraftaufbau
    relaxationLengthM: 0.22,
    // Kamm'scher Kreis: Rest-Seitenkraftreserve & Kollaps bei blockiertem Rad ohne ABS
    kammMinLatReserve: 0.14,
    noAbsLockupLatFloor: 0.18,
    // Schwellwerte für echten Reifenschlupf (früheres Feedback vor Kontrollverlust)
    skidSlipFrontRad: 0.175,
    skidSlipRearRad: 0.145,
    skidLongRatio: 0.90,
  },
  drivetrain: {
    drivetrainEfficiency: 0.88,
    lsdLockBias: 0.38,
    // Sanfte Motorbremse im Schubbetrieb (ohne Gas)
    engineBrakingCoeff: 0.16,
    // Kurze Drehmoment-Unterbrechung beim Schaltvorgang
    upshiftTorqueCut: 0.18,
    revLimiterCut: 0.12,
    autoUpshiftThrottleHigh: 0.95,
    autoUpshiftThrottleLow: 0.72,
    autoDownshiftRpmRatio: 0.44,
  },
  braking: {
    brakeForceScale: 1.32,
    // Lenkwinkel-abhängiges Motorsport-ABS (erhält Einlenk-Präzision beim Trail Braking)
    frontAbsCap: 0.98,
    frontAbsSteerReduce: 0.10,
    rearAbsCap: 0.92,
    rearAbsSteerReduce: 0.58,
    // Reduzierte Verzögerung bei stehendem/blockiertem Rad ohne ABS
    noAbsLockupGripRatio: 0.74,
    handbrakeRearGripMult: 0.34,
    handbrakeForceRatio: 0.22,
  },
  aero: {
    airDensity: 1.225,
    dragScale: 1.0,
    downforceScale: 1.05,
    // Windschatten (Slipstream) direkt hinter einem vorausfahrenden Gegner
    slipstreamMinSpeedMs: 22,
    slipstreamMinDistM: 4.5,
    slipstreamMaxDistM: 28.0,
    slipstreamHalfWidthM: 2.15,
    slipstreamDragReduction: 0.30,
    slipstreamDownforceLoss: 0.10,
  },
  steering: {
    // Tastaturfreundliche Einlenk-, Rückstell- und Gegenlenk-Geschwindigkeiten
    turnInRateLowSpeed: 16.5,
    turnInRateHighSpeed: 9.8,
    returnCenterRate: 19.0,
    oppositeLockRate: 24.0,
    highSpeedCurveExp: 0.16,
    // Leichte Gegenlenk-/Stabilisierungshilfe im Drift (auf der Geraden exakt 0)
    counterSteerAssistGain: 0.34,
    casterAlignGain: 0.42,
    minLockAtTopSpeedRad: 0.068,
    slipMarginLowSpeedRad: 0.175,
  },
  assists: {
    // TCS: begrenzt Antriebskraft unter Berücksichtigung der aktuellen Seitenkraft (Kamm)
    tcsMaxLongRatio: 0.93,
    tcsLateralReserveWeight: 0.55,
    // ESC: sanfte Gier-Dämpfung bei Überrotation
    escUndersteerGrad: 0.0018,
    escYawRateMargin: 1.10,
    escYawGain: 11.5,
    escRearSlipThresholdRad: 0.080,
    escRearSlipGain: 26.0,
    escMaxTorqueNm: 27000,
    passiveYawDamping: 0.28,
  },
  surfaces: {
    asphalt: { gripMultiplier: 1.0, rollingResistance: 0.014, rumbleIntensity: 0.0, steerVibrationAmp: 0.0 },
    curb: { gripMultiplier: 0.91, rollingResistance: 0.024, rumbleIntensity: 0.65, steerVibrationAmp: 0.012 },
    gravel: { gripMultiplier: 0.60, rollingResistance: 0.085, rumbleIntensity: 0.90, steerVibrationAmp: 0.022 },
    grass: { gripMultiplier: 0.56, rollingResistance: 0.068, rumbleIntensity: 0.50, steerVibrationAmp: 0.010 },
  } as Record<SurfaceType, { gripMultiplier: number; rollingResistance: number; rumbleIntensity: number; steerVibrationAmp: number }>,
} as const;

export interface DriverControls {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
  shiftUp?: boolean;
  shiftDown?: boolean;
}

export interface DrivingAssists {
  abs: boolean;
  tcs: boolean;
  esc: boolean;
  transmission: 'auto' | 'manual';
  steerSensitivity?: number;
  brakePowerScale?: number;
}

export interface WheelTelemetry {
  loadN: number;
  slipRatio: number;
  slipAngleRad: number;
  effectiveSlipAngleRad: number; // Filtered by tire relaxation length
  suspensionCompression: number; // -0.08..0.08 m
  skidding: boolean;
  wheelSpeedKmh: number; // Actual rotational surface speed (drops to 0 on lockup!)
  spinAngleRad: number; // Integrated per-wheel spin angle
}

export interface VehicleState {
  id: string;
  spec: CarSpec;
  isPlayer: boolean;
  // World pose
  x: number;
  y: number;
  z: number;
  heading: number; // radians, 0 = +Z, positive = CCW (left), negative = CW (right)
  // World velocity
  vx: number;
  vz: number;
  yawRate: number; // rad/s (dHeading/dt)
  // Local kinematics
  speedMs: number;
  speedKmh: number;
  vLong: number;
  vLat: number;
  accelLong: number; // m/s^2
  accelLat: number; // m/s^2
  // Drivetrain
  gear: number; // -1 = R, 1..6
  rpm: number;
  shiftCooldown: number;
  shiftTorqueCutTimer: number;
  shiftTorqueCutDuration: number;
  downshiftBlipTimer: number;
  throttleApplied: number;
  brakeApplied: number;
  // Steering & wheels
  steerInputSmoothed: number;
  steerAngleRad: number;
  maxSteerAtSpeedRad: number;
  steerAuthority: number; // 0..1 ratio of current max lock to full mechanical lock
  wheelSpinRad: number;
  // Visual body dynamics (sprung chassis & critically damped 4-wheel spring-damper state)
  vy: number;
  bodyPitchRad: number;
  bodyPitchVel: number;
  bodyRollRad: number;
  bodyRollVel: number;
  bodyHeaveM: number;
  chassisCompressionM: number;
  chassisCompressionVel: number;
  roadPitchRad: number;
  roadPitchVel: number;
  roadRollRad: number;
  roadRollVel: number;
  wheelGroundY: [number, number, number, number];
  wheelBumpDelta: [number, number, number, number];
  wheelSurfaces: [SurfaceType, SurfaceType, SurfaceType, SurfaceType];
  // Slip, drift & assists feedback
  frontSlipAngleRad: number;
  rearSlipAngleRad: number;
  tireSlipIntensity: number; // 0..1 combined real tire slip intensity (camera, skidmarks, audio)
  driftAngleDeg: number;
  isDrifting: boolean;
  absActive: boolean;
  tcsActive: boolean;
  escActive: boolean;
  wrongWay: boolean;
  brakeTemp: number; // 0..1 rotor heat for visual glow
  reverseHoldTimer: number; // seconds brake held near standstill for auto-reverse hysteresis
  surface: SurfaceType;
  wheels: [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry]; // FL, FR, RL, RR
  // Track state & emergency recovery safe pose
  trackHintIndex: number;
  trackT: number;
  lateralOffset: number;
  lastSafeX: number;
  lastSafeY: number;
  lastSafeZ: number;
  lastSafeHeading: number;
  lastSafeT: number;
  // Impact feedback & progressive vehicle damage (consumed by renderer/audio/HUD)
  lastImpactIntensity: number; // 0..1
  lastImpactSpeedMs: number;
  lastImpactWorldX: number;
  lastImpactWorldY: number;
  lastImpactWorldZ: number;
  lastImpactLocalX: number;
  lastImpactLocalY: number;
  lastImpactLocalZ: number;
  damage: number; // 0..1
  damagePullBias: number; // -1 (left) .. +1 (right)
  damageCooldown: number; // seconds remaining before next damage increment can stack
  justShifted: boolean;
  backfirePulse: number;
  slipstreamFactor: number; // 0..1 aerodynamic draft behind a car ahead
  // Persistent AI driver memory
  aiLaneOffset: number;
  aiStuckTimer: number;
  aiRecoveryTimer: number;
  aiHardResetTimer: number;
  aiPassSide: number; // -1 left, 0 none, +1 right
  aiPassHoldTimer: number;
}

export type AiPersonality = 'apex' | 'latebraker' | 'smooth';
export type AiDifficulty = 'easy' | 'medium' | 'pro';

export const WALL_RAYCAST_HEIGHT_M = 0.68;

export const AI_DIFFICULTY_CONFIG: Record<
  AiDifficulty,
  { label: string; paceMult: number; elasticityUp: number; elasticityDown: number }
> = {
  easy: { label: 'Leicht', paceMult: 0.86, elasticityUp: 0.02, elasticityDown: 0.08 },
  medium: { label: 'Mittel', paceMult: 0.96, elasticityUp: 0.04, elasticityDown: 0.04 },
  pro: { label: 'Profi', paceMult: 1.04, elasticityUp: 0.02, elasticityDown: 0.01 },
};

export interface AiControlOptions {
  dt?: number;
  difficulty?: AiDifficulty;
  gapToPlayerMeters?: number; // + ahead of player, - behind player
}

export interface AiDriverProfile {
  name: string;
  personality: AiPersonality;
  paceFactor: number; // 0.92..1.04
  preferredLane: number; // -3..+3 m
  aggression: number;
  brakeBiasM?: number; // negative = later braker, positive = earlier smoother braker
  imperfectionAmp?: number; // subtle human consistency variance (0.01..0.035)
  seed?: number; // deterministic phase seed for per-corner human variance
}

const GRAVITY = 9.81;

/** Physical oriented bounding box covering the full sculpted car body, bumpers, and wing. */
export const CAR_COLLISION_BOX = {
  halfWidth: 1.06,
  halfFront: 2.38,
  halfRear: 2.36,
} as const;

export const BARRIER_INNER_LIMIT = RUNOFF_HALF_WIDTH - 0.14;

export function createVehicleState(
  id: string,
  spec: CarSpec,
  x: number,
  y: number,
  z: number,
  heading: number,
  isPlayer: boolean,
  trackHintIndex = 0,
): VehicleState {
  const staticWheelLoad = (spec.massKg * GRAVITY) / 4;
  const makeWheel = (): WheelTelemetry => ({
    loadN: staticWheelLoad,
    slipRatio: 0,
    slipAngleRad: 0,
    effectiveSlipAngleRad: 0,
    suspensionCompression: 0,
    skidding: false,
    wheelSpeedKmh: 0,
    spinAngleRad: 0,
  });

  return {
    id,
    spec,
    isPlayer,
    x,
    y,
    z,
    heading,
    vx: 0,
    vz: 0,
    yawRate: 0,
    speedMs: 0,
    speedKmh: 0,
    vLong: 0,
    vLat: 0,
    accelLong: 0,
    accelLat: 0,
    gear: 1,
    rpm: spec.idleRpm,
    shiftCooldown: 0,
    shiftTorqueCutTimer: 0,
    shiftTorqueCutDuration: 0.095,
    downshiftBlipTimer: 0,
    throttleApplied: 0,
    brakeApplied: 0,
    steerInputSmoothed: 0,
    steerAngleRad: 0,
    maxSteerAtSpeedRad: spec.maxSteerAngleRad,
    steerAuthority: 1,
    wheelSpinRad: 0,
    vy: 0,
    bodyPitchRad: 0,
    bodyPitchVel: 0,
    bodyRollRad: 0,
    bodyRollVel: 0,
    bodyHeaveM: 0,
    chassisCompressionM: 0,
    chassisCompressionVel: 0,
    roadPitchRad: 0,
    roadPitchVel: 0,
    roadRollRad: 0,
    roadRollVel: 0,
    wheelGroundY: [y, y, y, y],
    wheelBumpDelta: [0, 0, 0, 0],
    wheelSurfaces: ['asphalt', 'asphalt', 'asphalt', 'asphalt'],
    frontSlipAngleRad: 0,
    rearSlipAngleRad: 0,
    tireSlipIntensity: 0,
    driftAngleDeg: 0,
    isDrifting: false,
    absActive: false,
    tcsActive: false,
    escActive: false,
    wrongWay: false,
    brakeTemp: 0,
    reverseHoldTimer: 0,
    surface: 'asphalt',
    wheels: [makeWheel(), makeWheel(), makeWheel(), makeWheel()],
    trackHintIndex,
    trackT: 0,
    lateralOffset: 0,
    lastSafeX: x,
    lastSafeY: y,
    lastSafeZ: z,
    lastSafeHeading: heading,
    lastSafeT: 0,
    lastImpactIntensity: 0,
    lastImpactSpeedMs: 0,
    lastImpactWorldX: x,
    lastImpactWorldY: y,
    lastImpactWorldZ: z,
    lastImpactLocalX: 0,
    lastImpactLocalY: 0.55,
    lastImpactLocalZ: 0,
    damage: 0,
    damagePullBias: 0,
    damageCooldown: 0,
    justShifted: false,
    backfirePulse: 0,
    slipstreamFactor: 0,
    aiLaneOffset: 0,
    aiStuckTimer: 0,
    aiRecoveryTimer: 0,
    aiHardResetTimer: 0,
    aiPassSide: 0,
    aiPassHoldTimer: 0,
  };
}

/**
 * Simplified Pacejka Magic Formula returning normalized force factor (-D..+D).
 */
export function pacejkaForce(slip: number, B: number, C: number, D: number, E: number): number {
  const bx = B * slip;
  return D * Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

/**
 * Physics-based speed-sensitive steering lock envelope.
 * Returns full mechanical lock at low speeds for maximum agility and tight turning radius,
 * then smoothly narrows with 1/v^2 kinematic curvature + shrinking slip margin at high speeds.
 */
export function computeMaxSteerAngle(spec: CarSpec, speedMs: number): number {
  const downforceN =
    0.5 *
    HANDLING_CONFIG.aero.airDensity *
    spec.downforceCoeff *
    HANDLING_CONFIG.aero.downforceScale *
    spec.frontalAreaM2 *
    speedMs *
    speedMs;
  const aeroGripBoost = 1 + (downforceN / (spec.massKg * GRAVITY)) * 0.85;
  const aLatRef = spec.tireGripPeak * HANDLING_CONFIG.tires.globalGripScale * aeroGripBoost * GRAVITY * 1.06;
  const vEff = Math.max(4.2, speedMs);
  const kinematicAtGrip = Math.atan((spec.wheelbaseM * aLatRef) / (vEff * vEff));
  const speedRatio = Math.min(1, speedMs / 72); // 0..260 km/h
  const slipAllowance = HANDLING_CONFIG.steering.slipMarginLowSpeedRad * Math.pow(1 - speedRatio * 0.66, 1.30);
  return Math.min(
    spec.maxSteerAngleRad,
    Math.max(HANDLING_CONFIG.steering.minLockAtTopSpeedRad, kinematicAtGrip + slipAllowance),
  );
}

function computeAckermannFrontAngles(
  centerSteerRad: number,
  wheelbaseM: number,
  trackWidthM: number,
): [number, number] {
  const absAngle = Math.abs(centerSteerRad);
  if (absAngle < 1e-4) return [centerSteerRad, centerSteerRad];
  const turnRadius = wheelbaseM / Math.tan(absAngle);
  const halfTrack = trackWidthM * 0.5;
  const inner = Math.atan(wheelbaseM / Math.max(1.2, turnRadius - halfTrack));
  const outer = Math.atan(wheelbaseM / (turnRadius + halfTrack));
  // Positive centerSteerRad = RIGHT turn (FR inside, FL outside)
  return centerSteerRad > 0 ? [outer, inner] : [-inner, -outer];
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Semi-implicit Euler step for a 2nd-order critically/slightly over-damped spring-damper.
 * Swallows mesh triangle edges and curbs smoothly with zero overshoot or ringing.
 */
function stepCriticallyDamped(
  val: number,
  vel: number,
  target: number,
  omega: number,
  zeta: number,
  dt: number,
  maxVel?: number,
): [number, number] {
  const accel = omega * omega * (target - val) - 2 * zeta * omega * vel;
  let nextVel = vel + accel * dt;
  if (maxVel !== undefined) {
    if (nextVel > maxVel) nextVel = maxVel;
    else if (nextVel < -maxVel) nextVel = -maxVel;
  }
  const nextVal = val + nextVel * dt;
  return [nextVal, nextVel];
}

/**
 * Advances a vehicle by exactly one fixed physics substep (`dt`, typically `FIXED_DT`).
 * Does NOT clear per-frame latches (`lastImpactIntensity`, `justShifted`) so an external
 * 120 Hz accumulator loop can latch peaks across multiple substeps.
 */
export function stepVehicleSubstep(
  state: VehicleState,
  controls: DriverControls,
  track: RaceTrack,
  assists: DrivingAssists,
  dt: number,
  openWorld?: OpenWorldCollider,
): TrackProjection {
  return stepSubstep(state, controls, track, assists, dt, openWorld);
}

/**
 * Applies edge-triggered manual gear shifts once per render frame.
 */
export function applyManualShiftEdges(
  state: VehicleState,
  controls: DriverControls,
  assists: DrivingAssists,
): void {
  if (assists.transmission !== 'manual') return;
  if (controls.shiftUp && state.gear < state.spec.gearRatios.length) {
    const wasForward = state.gear >= 1;
    state.gear = state.gear === -1 ? 1 : state.gear + 1;
    state.shiftCooldown = state.spec.shiftTimeSec;
    if (wasForward) {
      const cutDur = state.spec.modelKey === 'rb22' ? 0.060 : 0.095;
      state.shiftTorqueCutDuration = cutDur;
      state.shiftTorqueCutTimer = cutDur;
    }
    state.justShifted = true;
  } else if (controls.shiftDown && state.gear > -1) {
    if (state.gear === 1 && state.vLong < 2.5) {
      state.gear = -1;
      state.shiftCooldown = state.spec.shiftTimeSec;
      state.justShifted = true;
    } else if (state.gear > 1) {
      const nextRatio = state.spec.gearRatios[state.gear - 2];
      const wheelRpm = (Math.abs(state.vLong) / (2 * Math.PI * state.spec.wheelRadiusM)) * 60;
      const estRpm = wheelRpm * Math.abs(nextRatio) * state.spec.finalDrive;
      // Motorsport downshift over-rev protection (prevents mechanical money-shift lockup)
      if (estRpm > state.spec.maxRpm * 0.97) {
        return;
      }
      state.gear -= 1;
      state.downshiftBlipTimer = 0.11;
      if (state.spec.modelKey !== 'porsche') {
        state.backfirePulse = 1;
      }
      state.shiftCooldown = state.spec.shiftTimeSec;
      state.justShifted = true;
    }
  }
}

export interface OpenWorldGroundSample {
  surface: SurfaceType;
  groundY: number;
  slopeX: number;
  slopeZ: number;
}

export interface CarCollisionContact {
  impactSpeedMs: number;
  intensity: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  nx: number;
  nz: number;
  localAX: number;
  localAY: number;
  localAZ: number;
  localBX: number;
  localBY: number;
  localBZ: number;
}

/** Resets all accumulated visual & mechanical vehicle damage back to factory condition. */
export function resetVehicleDamage(v: VehicleState): void {
  v.damage = 0;
  v.damagePullBias = 0;
  v.damageCooldown = 0;
  v.lastImpactIntensity = 0;
  v.lastImpactSpeedMs = 0;
}

export interface OpenWorldCornerHit {
  pen: number;
  nx: number;
  nz: number;
}

export interface OpenWorldWallRayHit {
  dist: number;
  hitX: number;
  hitZ: number;
  nx: number;
  nz: number;
}

export interface OpenWorldCollider {
  sampleGround(x: number, z: number, refY?: number): OpenWorldGroundSample;
  sampleGroundPure?(x: number, z: number, refY?: number): OpenWorldGroundSample | null;
  resolveCornerCollision(x: number, z: number, carX?: number, carZ?: number, carY?: number): OpenWorldCornerHit | null;
  raycastWall?(ox: number, oy: number, oz: number, dx: number, dz: number, maxDist: number): OpenWorldWallRayHit | null;
  hasGroundAt?(x: number, z: number, refY?: number): boolean;
  getMinTrackY?(): number;
  snapPointToRoadAsphalt?(x: number, z: number, hintY: number, rx: number, rz: number): { x: number; y: number; z: number } | null;
  getDistrictName(x: number, z: number): string;
  enforceSplineBarrier?: boolean;
}

/**
 * Advances a vehicle by `dt` seconds using fixed 120Hz physics substeps.
 */
export function stepVehiclePhysics(
  state: VehicleState,
  controls: DriverControls,
  track: RaceTrack,
  assists: DrivingAssists,
  rawDt: number,
  openWorld?: OpenWorldCollider,
): TrackProjection {
  const dt = Math.min(Math.max(rawDt, 0), MAX_FRAME_DT);
  state.lastImpactIntensity = 0;
  state.lastImpactSpeedMs = 0;
  state.justShifted = false;
  state.backfirePulse = Math.max(0, state.backfirePulse - dt * 5);

  applyManualShiftEdges(state, controls, assists);

  let remaining = dt;
  let proj = track.project(state.x, state.z, state.trackHintIndex);
  let frameAbs = false;
  let frameTcs = false;
  let frameEsc = false;

  while (remaining > 1e-6) {
    const h = Math.min(remaining, FIXED_DT);
    proj = stepSubstep(state, controls, track, assists, h, openWorld);
    if (state.absActive) frameAbs = true;
    if (state.tcsActive) frameTcs = true;
    if (state.escActive) frameEsc = true;
    remaining -= h;
  }

  state.absActive = frameAbs;
  state.tcsActive = frameTcs;
  state.escActive = frameEsc;
  return proj;
}

export function stepSubstep(
  s: VehicleState,
  controls: DriverControls,
  track: RaceTrack,
  assists: DrivingAssists,
  dt: number,
  openWorld?: OpenWorldCollider,
): TrackProjection {
  const spec = s.spec;
  let proj: TrackProjection | null = null;
  let groundSample: OpenWorldGroundSample | null = null;
  if (openWorld) {
    groundSample = openWorld.sampleGround(s.x, s.z, s.y);
    s.surface = groundSample.surface;
    proj = track.project(s.x, s.z, s.trackHintIndex);
    s.trackHintIndex = proj.sampleIndex;
    s.trackT = proj.t;
    s.lateralOffset = proj.lateralOffset;
  } else {
    proj = track.project(s.x, s.z, s.trackHintIndex);
    s.trackHintIndex = proj.sampleIndex;
    s.trackT = proj.t;
    s.lateralOffset = proj.lateralOffset;
    s.surface = proj.surface;
  }

  const baseSurfaceProps = HANDLING_CONFIG.surfaces[s.surface];
  // Player grip/rolling resistance on real 3D circuits comes strictly from real 3D ground surfaces (never the spline).
  const offTrackSpline = Boolean(!s.isPlayer && openWorld?.enforceSplineBarrier && Math.abs(proj.lateralOffset) > track.trackHalfWidth);
  const surfaceProps = offTrackSpline
    ? {
        ...baseSurfaceProps,
        gripMultiplier: baseSurfaceProps.gripMultiplier * 0.84,
        rollingResistance: baseSurfaceProps.rollingResistance + 0.028,
      }
    : baseSurfaceProps;

  // Car basis vectors (Three.js right-handed: forward = +Z at heading=0, right = -X)
  const sinH = Math.sin(s.heading);
  const cosH = Math.cos(s.heading);
  const fx = sinH;
  const fz = cosH;
  const rx = -cosH;
  const rz = sinH;

  const vLong = s.vx * fx + s.vz * fz;
  const vLat = s.vx * rx + s.vz * rz;
  const speed = Math.hypot(vLong, vLat);
  s.vLong = vLong;
  s.vLat = vLat;
  s.speedMs = speed;
  s.speedKmh = speed * 3.6;

  // Interpret throttle & brake cleanly (automatic reverse when stopped & pressing brake in auto mode)
  let throttle = Math.max(0, Math.min(1, controls.throttle));
  let brake = Math.max(0, Math.min(1, controls.brake));

  if (assists.transmission === 'auto') {
    if (s.gear === -1) {
      s.reverseHoldTimer = 0;
      // In reverse: S/Brake drives backward, W/Throttle brakes & returns to 1st
      if (throttle > 0.05 && vLong > -1.5) {
        s.gear = 1;
        s.shiftCooldown = spec.shiftTimeSec;
        s.justShifted = true;
      } else if (throttle > 0.05) {
        // Braking while reversing
        const tmp = throttle;
        throttle = 0;
        brake = tmp;
      } else {
        // Reverse gas
        throttle = brake;
        brake = 0;
      }
    } else if (brake > 0.15 && throttle < 0.05 && vLong < 0.35) {
      // Hysteresis prevents accidentally engaging reverse during hard hairpin braking
      s.reverseHoldTimer += dt;
      if (s.reverseHoldTimer >= 0.16 || vLong <= 0.02) {
        s.gear = -1;
        s.reverseHoldTimer = 0;
        s.shiftCooldown = spec.shiftTimeSec;
        s.justShifted = true;
        throttle = brake;
        brake = 0;
      }
    } else {
      s.reverseHoldTimer = 0;
    }
  } else {
    s.reverseHoldTimer = 0;
  }

  // Smooth progressive pedal ramp (eliminates abrupt 0→1 keyboard jerks while staying snappy)
  const thrRate = throttle >= s.throttleApplied ? 15.0 : 24.0;
  s.throttleApplied += (throttle - s.throttleApplied) * (1 - Math.exp(-thrRate * dt));
  const brkRate = brake >= s.brakeApplied ? 18.0 : 26.0;
  s.brakeApplied += (brake - s.brakeApplied) * (1 - Math.exp(-brkRate * dt));
  throttle = s.throttleApplied;
  brake = s.brakeApplied;

  // Speed-sensitive steering response rate:
  // crisp self-centering on release, fast opposite-lock flick, agile turn-in at low speed, surgical at high speed
  const steerSens = assists.steerSensitivity ?? 1.0;
  const scaledSteerCmd = Math.max(-1, Math.min(1, controls.steer * steerSens));
  const isReleasing = Math.abs(scaledSteerCmd) < 0.01;
  const isReversingSteer = scaledSteerCmd * s.steerInputSmoothed < -0.02;
  const steerSpeedNorm = Math.min(1, speed / 65);
  const steerCfg = HANDLING_CONFIG.steering;
  const steerRate = isReleasing
    ? steerCfg.returnCenterRate
    : isReversingSteer
      ? steerCfg.oppositeLockRate
      : steerCfg.turnInRateLowSpeed - (steerCfg.turnInRateLowSpeed - steerCfg.turnInRateHighSpeed) * steerSpeedNorm;
  const steerAlpha = 1 - Math.exp(-steerRate * dt);
  s.steerInputSmoothed += (scaledSteerCmd - s.steerInputSmoothed) * steerAlpha;

  const maxLockAtSpeed = computeMaxSteerAngle(spec, speed);
  s.maxSteerAtSpeedRad = maxLockAtSpeed;
  s.steerAuthority = maxLockAtSpeed / spec.maxSteerAngleRad;

  // Subtle progressive curve at high speed so quick keyboard taps produce fine micro-corrections
  const progExp = 1 + steerCfg.highSpeedCurveExp * Math.min(1, speed / 55);
  const shapedInput = Math.sign(s.steerInputSmoothed) * Math.pow(Math.abs(s.steerInputSmoothed), progExp);

  // Off-throttle turn-in bite: lifting off gas gives ~14% sharper steering authority into corners
  const offThrottleFactor =
    speed > 2.0 && vLong > 1.5
      ? (1 - Math.min(1, throttle / 0.15)) * Math.min(1, (speed - 2.0) / 8.0)
      : 0;

  // Counter-steer lock unlock: steering into a slide unlocks extra front angle to catch drifts cleanly
  let effectiveMaxLock = Math.min(
    spec.maxSteerAngleRad,
    maxLockAtSpeed * (1 + 0.14 * offThrottleFactor),
  );
  if (speed > 6 && vLong > 2 && Math.abs(vLat) > 1.8 && Math.sign(s.steerInputSmoothed) === Math.sign(vLat)) {
    const slipRad = Math.abs(Math.atan2(vLat, Math.max(3, vLong)));
    effectiveMaxLock = Math.min(spec.maxSteerAngleRad, effectiveMaxLock + slipRad * 1.15);
  }
  let driverTargetSteer = Math.max(
    -spec.maxSteerAngleRad,
    Math.min(spec.maxSteerAngleRad, shapedInput * effectiveMaxLock),
  );

  // Gentle counter-steer / stabilization assist strictly during slides (zero effect driving straight)
  if (speed > 8 && vLong > 4 && Math.abs(vLat) > 1.4 && Math.abs(controls.steer) > 0.05) {
    const slideSlipRad = Math.atan2(vLat, Math.max(4, vLong));
    if (Math.sign(controls.steer) === Math.sign(vLat)) {
      driverTargetSteer = clampAbs(
        driverTargetSteer + slideSlipRad * steerCfg.counterSteerAssistGain * 0.45,
        spec.maxSteerAngleRad,
      );
    }
  }

  // Natural caster / pneumatic trail self-aligning torque when hands-off during a slide
  if (isReleasing && speed > 6 && vLong > 4 && Math.abs(vLat) > 0.6) {
    const casterAngle = clampAbs(Math.atan2(vLat, Math.max(4, vLong)) * steerCfg.casterAlignGain, maxLockAtSpeed * 1.1);
    s.steerAngleRad += (casterAngle - s.steerAngleRad) * steerAlpha;
  } else {
    s.steerAngleRad = driverTargetSteer;
  }

  // Mechanical damage steering pull above 60% damage (kept subtle & controllable)
  const damageOver50 = s.damage > 0.5 ? (s.damage - 0.5) / 0.5 : 0;
  const damagePullFactor = s.damage > 0.6 ? (s.damage - 0.6) / 0.4 : 0;
  const damagePullRad =
    damagePullFactor > 0 && speed > 6
      ? s.damagePullBias * damagePullFactor * 0.0065 * Math.min(1, (speed - 6) / 18)
      : 0;
  // Subtle surface steering feedback vibration strictly on curbs / gravel / grass (0 on asphalt)
  const effectiveSteerAngleRad =
    (surfaceProps.steerVibrationAmp > 0 && speed > 6
      ? s.steerAngleRad + Math.sin(s.wheelSpinRad * 7.5) * surfaceProps.steerVibrationAmp * Math.min(1, speed / 22)
      : s.steerAngleRad) + damagePullRad;

  // Shift, torque-cut, blip & damage cooldowns
  if (s.shiftCooldown > 0) {
    s.shiftCooldown = Math.max(0, s.shiftCooldown - dt);
  }
  if (s.shiftTorqueCutTimer > 0) {
    s.shiftTorqueCutTimer = Math.max(0, s.shiftTorqueCutTimer - dt);
  }
  if (s.downshiftBlipTimer > 0) {
    s.downshiftBlipTimer = Math.max(0, s.downshiftBlipTimer - dt);
  }
  if (s.damageCooldown > 0) {
    s.damageCooldown = Math.max(0, s.damageCooldown - dt);
  }

  // Compute wheel angular speed -> engine RPM
  const gearRatio =
    s.gear === -1 ? spec.reverseRatio : spec.gearRatios[Math.max(0, Math.min(spec.gearRatios.length - 1, s.gear - 1))];
  const wheelRpm = (Math.abs(vLong) / (2 * Math.PI * spec.wheelRadiusM)) * 60;
  const drivenRpm = wheelRpm * Math.abs(gearRatio) * spec.finalDrive;

  // Clutch blending at launch so engine revs realistically from idle (+ short downshift rev-match blip)
  const clutchBlend = Math.min(1, Math.abs(vLong) / 5.5);
  const freeRevTarget = spec.idleRpm + throttle * (spec.redlineRpm * 0.62 - spec.idleRpm);
  const blipBoost = s.downshiftBlipTimer > 0 ? spec.redlineRpm * 0.14 * (s.downshiftBlipTimer / 0.11) : 0;
  const targetRpm = Math.max(
    spec.idleRpm,
    drivenRpm * clutchBlend + Math.max(drivenRpm, freeRevTarget) * (1 - clutchBlend) + blipBoost,
  );
  const rpmLambda = throttle > 0.05 || s.downshiftBlipTimer > 0 ? 14 : 7;
  s.rpm += (Math.min(spec.maxRpm, targetRpm) - s.rpm) * (1 - Math.exp(-rpmLambda * dt));

  // Automatic gearbox shifting
  if (assists.transmission === 'auto' && s.gear >= 1 && s.shiftCooldown <= 0) {
    const upshiftRpm =
      spec.redlineRpm *
      (throttle > 0.7 ? HANDLING_CONFIG.drivetrain.autoUpshiftThrottleHigh : HANDLING_CONFIG.drivetrain.autoUpshiftThrottleLow);
    const downshiftRpm = spec.redlineRpm * HANDLING_CONFIG.drivetrain.autoDownshiftRpmRatio;
    if (s.rpm >= upshiftRpm && s.gear < spec.gearRatios.length && vLong > 6) {
      s.gear += 1;
      s.shiftCooldown = spec.shiftTimeSec;
      const cutDur = spec.modelKey === 'rb22' ? 0.060 : 0.095;
      s.shiftTorqueCutDuration = cutDur;
      s.shiftTorqueCutTimer = cutDur;
      s.justShifted = true;
      if (spec.modelKey !== 'porsche') {
        s.backfirePulse = 0.85;
      }
    } else if (s.rpm <= downshiftRpm && s.gear > 1) {
      s.gear -= 1;
      s.shiftCooldown = spec.shiftTimeSec * 1.15;
      s.downshiftBlipTimer = 0.11;
      s.justShifted = true;
      if (spec.modelKey !== 'porsche') {
        s.backfirePulse = 0.55;
      }
    }
  }

  // Aerodynamic drag & downforce (attenuated by slipstream draft & damaged bodywork aero drag > 50%)
  const aeroCfg = HANDLING_CONFIG.aero;
  const dragDamageMult = 1 + 0.12 * damageOver50;
  const dragForce =
    0.5 *
    aeroCfg.airDensity *
    spec.dragCoeff *
    aeroCfg.dragScale *
    dragDamageMult *
    spec.frontalAreaM2 *
    speed *
    speed *
    (1 - s.slipstreamFactor * aeroCfg.slipstreamDragReduction);
  const downforceN =
    0.5 *
    aeroCfg.airDensity *
    spec.downforceCoeff *
    aeroCfg.downforceScale *
    spec.frontalAreaM2 *
    speed *
    speed *
    (1 - s.slipstreamFactor * aeroCfg.slipstreamDownforceLoss);

  // Subtle high-RPM overrun backfire pops strictly on combustion cars (never electric Porsche)
  if (
    spec.modelKey !== 'porsche' &&
    throttle < 0.08 &&
    brake > 0.15 &&
    speed > 18 &&
    s.rpm > spec.redlineRpm * 0.68 &&
    s.backfirePulse < 0.2 &&
    Math.random() < 4.5 * dt
  ) {
    s.backfirePulse = 0.65;
  }

  // Dynamic weight transfer (longitudinal & lateral) with aero downforce distribution & per-car ARB LLTD
  const totalStaticWeight = spec.massKg * GRAVITY;
  const nomWheelLoad = totalStaticWeight * 0.25;
  const longTransfer = (spec.massKg * s.accelLong * spec.cgHeightM) / spec.wheelbaseM;
  const latTransfer = (spec.massKg * s.accelLat * spec.cgHeightM) / spec.trackWidthM;

  // Per-car Anti-Roll Bar lateral load transfer distribution (frontRollShare vs rearRollShare)
  const baseRollShare = spec.bodyStyle === 'drift' ? 0.46 : spec.drivetrain === 'AWD' ? 0.50 : 0.52;
  const frontRollShare = Math.max(
    0.42,
    Math.min(0.58, baseRollShare + (spec.frontWeightBias - 0.47) * 0.45 + (0.016 - spec.rollStiffness) * 1.2),
  );
  const rearRollShare = 1 - frontRollShare;

  const frontAxleLoad = Math.max(
    totalStaticWeight * 0.18,
    totalStaticWeight * spec.frontWeightBias + downforceN * spec.aeroFrontBias - longTransfer,
  );
  const rearAxleLoad = Math.max(
    totalStaticWeight * 0.18,
    totalStaticWeight * (1 - spec.frontWeightBias) + downforceN * (1 - spec.aeroFrontBias) + longTransfer,
  );

  // Bounded bump/curb vertical load perturbation from individual wheel ground height velocity
  const bumpStiffness = spec.massKg * 1.85;
  const bumpCap = nomWheelLoad * 0.28;
  const bumpLoadFL = clampAbs(s.wheelBumpDelta[0] * bumpStiffness, bumpCap);
  const bumpLoadFR = clampAbs(s.wheelBumpDelta[1] * bumpStiffness, bumpCap);
  const bumpLoadRL = clampAbs(s.wheelBumpDelta[2] * bumpStiffness, bumpCap);
  const bumpLoadRR = clampAbs(s.wheelBumpDelta[3] * bumpStiffness, bumpCap);

  // Per-wheel loads (FL, FR, RL, RR): right turn (accelLat > 0, latTransfer > 0) loads outside LEFT wheels (FL/RL)
  const flLoad = Math.max(350, frontAxleLoad * 0.5 + latTransfer * frontRollShare + bumpLoadFL);
  const frLoad = Math.max(350, frontAxleLoad * 0.5 - latTransfer * frontRollShare + bumpLoadFR);
  const rlLoad = Math.max(350, rearAxleLoad * 0.5 + latTransfer * rearRollShare + bumpLoadRL);
  const rrLoad = Math.max(350, rearAxleLoad * 0.5 - latTransfer * rearRollShare + bumpLoadRR);

  // Engine drive force at contact patch + light engine braking when coasting off-throttle
  const revLimiterCut = s.rpm >= spec.maxRpm - 140 ? HANDLING_CONFIG.drivetrain.revLimiterCut : 1.0;
  let shiftCut = 1.0;
  if (s.shiftTorqueCutTimer > 0) {
    const progress = 1 - s.shiftTorqueCutTimer / Math.max(0.01, s.shiftTorqueCutDuration);
    shiftCut = progress < 0.60 ? 0.06 : 0.06 + ((progress - 0.60) / 0.40) * 0.94;
  } else if (s.shiftCooldown > 0) {
    shiftCut = HANDLING_CONFIG.drivetrain.upshiftTorqueCut;
  }
  const torqueDamageMult = 1 - 0.15 * damageOver50;
  const engineTorque =
    spec.peakTorqueNm * evaluateTorqueCurve(spec, s.rpm) * throttle * revLimiterCut * shiftCut * torqueDamageMult;
  const drivetrainEfficiency = HANDLING_CONFIG.drivetrain.drivetrainEfficiency;
  let rawDriveForce = (engineTorque * gearRatio * spec.finalDrive * drivetrainEfficiency) / spec.wheelRadiusM;
  if (throttle < 0.08 && Math.abs(vLong) > 1.5 && s.gear !== 0) {
    const rpmNorm = Math.max(0, (s.rpm - spec.idleRpm) / Math.max(1000, spec.redlineRpm - spec.idleRpm));
    const liftFactor = 1 - throttle / 0.08;
    const engineBrakeTorque =
      HANDLING_CONFIG.drivetrain.engineBrakingCoeff * spec.peakTorqueNm * (0.25 + 0.75 * rpmNorm) * liftFactor;
    const engineBrakeForce = (engineBrakeTorque * Math.abs(gearRatio) * spec.finalDrive * drivetrainEfficiency) / spec.wheelRadiusM;
    rawDriveForce -= Math.sign(vLong) * engineBrakeForce;
  }

  const baseMuPeak = spec.tireGripPeak * HANDLING_CONFIG.tires.globalGripScale;

  // Distribute drive force by drivetrain (AWD 38/62 split vs RWD 0/100)
  const axleDriveFront = spec.drivetrain === 'AWD' ? rawDriveForce * 0.38 : 0;
  const axleDriveRear = spec.drivetrain === 'AWD' ? rawDriveForce * 0.62 : rawDriveForce;

  // Limited-Slip Differential (LSD): transfers torque toward the more heavily loaded outside wheel
  const lsdBias = HANDLING_CONFIG.drivetrain.lsdLockBias;
  const fShareL = 0.5 + lsdBias * (flLoad / Math.max(1, flLoad + frLoad) - 0.5);
  const rShareL = 0.5 + lsdBias * (rlLoad / Math.max(1, rlLoad + rrLoad) - 0.5);
  const wheelDrives: [number, number, number, number] = [
    axleDriveFront * fShareL,
    axleDriveFront * (1 - fShareL),
    axleDriveRear * rShareL * (controls.handbrake ? 0.2 : 1.0),
    axleDriveRear * (1 - rShareL) * (controls.handbrake ? 0.2 : 1.0),
  ];

  // True Ackermann individual front steering angles & 4-wheel positions (FL, FR, RL, RR)
  const lf = spec.wheelbaseM * (1 - spec.frontWeightBias);
  const lr = spec.wheelbaseM * spec.frontWeightBias;
  const halfTrack = spec.trackWidthM * 0.5;
  const [deltaFL, deltaFR] = computeAckermannFrontAngles(effectiveSteerAngleRad, spec.wheelbaseM, spec.trackWidthM);
  const wheelAngles: [number, number, number, number] = [deltaFL, deltaFR, 0, 0];
  const wheelLoads: [number, number, number, number] = [flLoad, frLoad, rlLoad, rrLoad];
  const wheelCoords: ReadonlyArray<[number, number]> = [
    [halfTrack, lf],   // FL (+X left, +Z front)
    [-halfTrack, lf],  // FR (-X right, +Z front)
    [halfTrack, -lr],  // RL (+X left, -Z rear)
    [-halfTrack, -lr], // RR (-X right, -Z rear)
  ];

  // Motorsport Steering-Aware ABS + EBD (Electronic Brakeforce Distribution)
  const steerFrac = Math.min(1, Math.abs(s.steerAngleRad) / Math.max(0.05, maxLockAtSpeed));
  const frontAbsCap = HANDLING_CONFIG.braking.frontAbsCap - HANDLING_CONFIG.braking.frontAbsSteerReduce * steerFrac;
  const rearAbsCap = HANDLING_CONFIG.braking.rearAbsCap - HANDLING_CONFIG.braking.rearAbsSteerReduce * steerFrac;

  const nomLoad = totalStaticWeight * 0.25;
  const moveFade = Math.min(1, speed / 0.5);
  const relaxTau = HANDLING_CONFIG.tires.relaxationLengthM / Math.max(4.5, speed);
  const relaxAlpha = 1 - Math.exp(-dt / relaxTau);

  s.absActive = false;
  s.tcsActive = false;

  let fLongTires = 0;
  let fLatTires = 0;
  let yawTorqueTires = 0;
  let wheelRollResistTotal = 0;
  const baseComp = Math.min(0.04, downforceN / 220000);
  let frontSlipTelemetry = 0;
  let rearSlipTelemetry = 0;
  let anyWheelLockedOrSpinning = false;

  for (let w = 0; w < 4; w++) {
    const isFront = w < 2;
    const [lx, lz] = wheelCoords[w];
    const delta = wheelAngles[w];
    const load = wheelLoads[w];

    // Per-wheel split-mu surface lookup (e.g. two tires on gravel/grass pull asymmetrically)
    const wheelSurf = s.wheelSurfaces[w];
    const rawWheelSurfProps = HANDLING_CONFIG.surfaces[wheelSurf];
    const wheelSurfProps = offTrackSpline
      ? {
          ...rawWheelSurfProps,
          gripMultiplier: rawWheelSurfProps.gripMultiplier * 0.84,
          rollingResistance: rawWheelSurfProps.rollingResistance + 0.028,
        }
      : rawWheelSurfProps;
    const muWheelSurface = baseMuPeak * wheelSurfProps.gripMultiplier;

    // Tire load sensitivity: overloaded outside tires lose a fraction of peak mu
    const loadSens = Math.max(
      HANDLING_CONFIG.tires.loadSensitivityMin,
      Math.min(
        HANDLING_CONFIG.tires.loadSensitivityMax,
        Math.pow(load / Math.max(1, nomLoad), HANDLING_CONFIG.tires.loadSensitivityExp),
      ),
    );
    const offThrottleFrontBite =
      isFront && Math.abs(controls.steer) > 0.05 ? 1 + 0.06 * offThrottleFactor * (1 - brake * 0.7) : 1.0;
    const muWheel =
      muWheelSurface *
      loadSens *
      (isFront ? offThrottleFrontBite : spec.rearGripBias * (controls.handbrake ? HANDLING_CONFIG.braking.handbrakeRearGripMult : 1.0));
    const peakGrip = load * muWheel;

    // Update contact-patch slip angle first so Kamm-aware TCS can reserve lateral grip
    const vLongI = vLong - s.yawRate * lx;
    const vLatI = vLat - s.yawRate * lz;
    const cD = Math.cos(delta);
    const sD = Math.sin(delta);
    const vWL = vLongI * cD + vLatI * sD;
    const vWLat = -vLongI * sD + vLatI * cD;

    const geoAlpha = Math.atan2(vWLat, Math.max(1.8, Math.abs(vWL)));
    const wt = s.wheels[w];
    wt.effectiveSlipAngleRad += (geoAlpha - wt.effectiveSlipAngleRad) * relaxAlpha;
    if (isFront) frontSlipTelemetry = Math.max(frontSlipTelemetry, Math.abs(wt.effectiveSlipAngleRad));
    else rearSlipTelemetry = Math.max(rearSlipTelemetry, Math.abs(wt.effectiveSlipAngleRad));

    // Kamm-aware TCS: smoothly caps drive force when tire already carries lateral cornering load
    let driveW = wheelDrives[w];
    const rawDriveW = driveW;
    if (assists.tcs && !controls.handbrake && throttle > 0.05) {
      const latFrac = Math.min(0.85, Math.abs(wt.effectiveSlipAngleRad) * 2.4);
      const tcsReserve = Math.sqrt(Math.max(0.28, 1 - latFrac * latFrac * HANDLING_CONFIG.assists.tcsLateralReserveWeight));
      const tcsCap = peakGrip * HANDLING_CONFIG.assists.tcsMaxLongRatio * tcsReserve;
      if (Math.abs(driveW) > tcsCap) {
        driveW = Math.sign(driveW) * tcsCap;
        s.tcsActive = true;
      }
    }

    // Real ABS vs. locked-wheel braking without ABS
    let brakeW = 0;
    let wheelLocked = false;
    if (brake > 0.01 && Math.abs(vLong) > 0.08) {
      const brakeDir = -Math.sign(vLong);
      const reqBrake =
        brake *
        spec.maxBrakeForceN *
        HANDLING_CONFIG.braking.brakeForceScale *
        (assists.brakePowerScale ?? 1.0) *
        (isFront ? spec.brakeBiasFront * 0.5 : (1 - spec.brakeBiasFront) * 0.5);
      if (assists.abs) {
        const absCap = peakGrip * (isFront ? frontAbsCap : rearAbsCap);
        if (reqBrake > absCap * 0.98) s.absActive = true;
        brakeW = brakeDir * Math.min(reqBrake, absCap);
      } else if (reqBrake > peakGrip) {
        brakeW = brakeDir * peakGrip * HANDLING_CONFIG.braking.noAbsLockupGripRatio;
        wheelLocked = speed > 6;
      } else {
        brakeW = brakeDir * reqBrake;
      }
    }

    if (!isFront && controls.handbrake && Math.abs(vLong) > 0.4) {
      brakeW = -Math.sign(vLong) * Math.min(spec.maxBrakeForceN * HANDLING_CONFIG.braking.handbrakeForceRatio, peakGrip * 0.62);
    }

    // Excess throttle wheelspin kinetic friction drop (authentic power-oversteer instead of free traction!)
    let excessSpin = 0;
    let fLongReq = driveW + brakeW;
    if (!wheelLocked && Math.abs(driveW) > peakGrip && peakGrip > 1) {
      excessSpin = (Math.abs(driveW) - peakGrip) / peakGrip;
      const spinMuDrop = Math.max(0.78, 1 / (1 + 0.24 * excessSpin));
      fLongReq = Math.sign(fLongReq) * Math.min(Math.abs(fLongReq), peakGrip * spinMuDrop);
    }
    let fLongW = clampAbs(fLongReq, peakGrip);
    const longUse = wheelLocked
      ? 0.97
      : excessSpin > 0
        ? Math.min(0.96, 0.88 + excessSpin * 0.14)
        : Math.min(0.92, Math.abs(fLongW) / Math.max(1, peakGrip));
    const latAvail = wheelLocked
      ? peakGrip * HANDLING_CONFIG.tires.noAbsLockupLatFloor
      : peakGrip * Math.sqrt(Math.max(HANDLING_CONFIG.tires.kammMinLatReserve, 1 - longUse * longUse));

    const stiffnessB = spec.tireStiffnessB * (isFront ? 1.0 : controls.handbrake ? 0.55 : 1.05);
    const pacejkaW = pacejkaForce(wt.effectiveSlipAngleRad, stiffnessB, spec.tireShapeC, 1.0, spec.tireCurvatureE);
    // Progressive high-slip front saturation -> realistic entry-speed understeer push above ~8.3 deg slip
    let frontSatScale = 1.0;
    if (isFront && Math.abs(wt.effectiveSlipAngleRad) > 0.145) {
      frontSatScale = Math.max(0.84, 1 - (Math.abs(wt.effectiveSlipAngleRad) - 0.145) * 0.65);
    }
    let fyW = -pacejkaW * latAvail * frontSatScale * moveFade;

    // Symmetric Kamm friction-circle coupling when combined force exceeds tire capacity
    const combinedMag = Math.hypot(fLongW, fyW);
    const circleCap = peakGrip * 1.02;
    if (combinedMag > circleCap && combinedMag > 1) {
      const ellScale = peakGrip / combinedMag;
      fLongW *= ellScale;
      fyW *= ellScale;
    }

    // Per-wheel rolling resistance contributes real split-mu yaw pull when dipping wheels onto grass/gravel
    const wheelRollW = Math.abs(vLong) > 0.05 ? -Math.sign(vLong) * wheelSurfProps.rollingResistance * load : 0;
    wheelRollResistTotal += wheelRollW;

    // Project wheel forces into car local frame & accumulate yaw torque
    const fxCar = fLongW * cD - fyW * sD;
    const fyCar = fLongW * sD + fyW * cD;
    fLongTires += fxCar;
    fLatTires += fyCar;
    yawTorqueTires += -lz * fyCar - lx * (fxCar + wheelRollW);

    const rearSpin = !isFront && !assists.tcs && Math.abs(rawDriveW) > peakGrip * 1.02 && speed > 4;
    const handbrakeSlide = !isFront && controls.handbrake && speed > 5 && Math.abs(vLong) > 3;
    const skid = isFront
      ? (Math.abs(wt.effectiveSlipAngleRad) > HANDLING_CONFIG.tires.skidSlipFrontRad && speed > 6) || wheelLocked
      : (Math.abs(wt.effectiveSlipAngleRad) > HANDLING_CONFIG.tires.skidSlipRearRad && speed > 6) ||
        wheelLocked ||
        rearSpin ||
        handbrakeSlide;
    if (wheelLocked || rearSpin) anyWheelLockedOrSpinning = true;

    wt.loadN = load;
    wt.slipAngleRad = wt.effectiveSlipAngleRad;
    wt.slipRatio = longUse;
    wt.suspensionCompression = Math.max(
      -0.055,
      Math.min(0.055, baseComp + (load / Math.max(1, nomLoad) - 1) * 0.036 + s.wheelBumpDelta[w] * 0.015),
    );
    wt.skidding = skid;

    // Actual wheel rotational surface speed (drives GT7 radial wheel motion blur & lockup sharpening)
    let targetWheelKmh = Math.abs(vLong) * 3.6;
    if (wheelLocked || handbrakeSlide) {
      targetWheelKmh = 0;
    } else if (s.absActive && brake > 0.35) {
      targetWheelKmh *= 0.72 + 0.16 * Math.sin(s.wheelSpinRad * 6);
    } else if (rearSpin) {
      targetWheelKmh *= 1.35 + Math.min(0.45, excessSpin * 0.4);
    }
    const wRate = wheelLocked || handbrakeSlide || brake > 0.35 ? 24 : 18;
    wt.wheelSpeedKmh += (targetWheelKmh - wt.wheelSpeedKmh) * (1 - Math.exp(-wRate * dt));
    if (wt.wheelSpeedKmh < 0.05) wt.wheelSpeedKmh = 0;
    const wDir = vLong >= -0.05 ? 1 : -1;
    wt.spinAngleRad += ((wDir * (wt.wheelSpeedKmh / 3.6)) / spec.wheelRadiusM) * dt;
  }

  // Per-wheel accumulated rolling resistance + subtle slope gravity component along track tangent
  const rollingResist = wheelRollResistTotal;
  const dragLong = speed > 0.05 ? -(vLong / speed) * dragForce : 0;
  const dragLat = speed > 0.05 ? -(vLat / speed) * dragForce * 0.5 : 0;
  const roadSlopeSin = groundSample
    ? Math.max(-0.35, Math.min(0.35, groundSample.slopeX * fx + groundSample.slopeZ * fz))
    : proj!.sample.ty * (fx * proj!.sample.tx + fz * proj!.sample.tz);
  const slopeGravity = -spec.massKg * GRAVITY * roadSlopeSin;

  const fLongTotal = fLongTires + rollingResist + dragLong + slopeGravity;
  const fLatTotal = fLatTires + dragLat;

  // Yaw inertia & Bosch-style Active Stability Control (ESC / ESP)
  const yawInertia =
    spec.massKg *
    (spec.wheelbaseM * spec.wheelbaseM * HANDLING_CONFIG.chassis.yawInertiaLongFactor +
      spec.trackWidthM * spec.trackWidthM * HANDLING_CONFIG.chassis.yawInertiaLatFactor);
  const rearSlipRad = Math.atan2(vLat + s.yawRate * lr, Math.max(2.5, Math.abs(vLong)));
  let escTorque = 0;
  s.escActive = false;
  if (assists.esc && !controls.handbrake && speed > 10 && vLong > 4) {
    const targetYaw = -(vLong * Math.tan(s.steerAngleRad)) / (spec.wheelbaseM + HANDLING_CONFIG.assists.escUndersteerGrad * vLong * vLong);
    const yawErr = s.yawRate - targetYaw;
    if (Math.abs(s.yawRate) > Math.abs(targetYaw) * HANDLING_CONFIG.assists.escYawRateMargin && Math.sign(s.yawRate) === Math.sign(yawErr)) {
      escTorque -=
        Math.sign(yawErr) *
        Math.min(
          HANDLING_CONFIG.assists.escMaxTorqueNm * 0.78,
          (Math.abs(s.yawRate) - Math.abs(targetYaw) * HANDLING_CONFIG.assists.escYawRateMargin) *
            yawInertia *
            HANDLING_CONFIG.assists.escYawGain,
        );
      s.escActive = true;
    }
    if (Math.abs(rearSlipRad) > HANDLING_CONFIG.assists.escRearSlipThresholdRad) {
      escTorque +=
        -Math.sign(rearSlipRad) *
        Math.min(
          HANDLING_CONFIG.assists.escMaxTorqueNm,
          (Math.abs(rearSlipRad) - HANDLING_CONFIG.assists.escRearSlipThresholdRad) * yawInertia * HANDLING_CONFIG.assists.escRearSlipGain,
        );
      s.escActive = true;
    }
  }
  const yawDamping = -s.yawRate * spec.massKg * HANDLING_CONFIG.assists.passiveYawDamping * (1 + speed * 0.02);
  const yawTorque = yawTorqueTires + escTorque + yawDamping;

  // Integrate local accelerations -> world velocities
  const aLong = fLongTotal / spec.massKg;
  const aLat = fLatTotal / spec.massKg;
  const yawAccel = yawTorque / yawInertia;

  // Smooth acceleration telemetry for realistic suspension weight transfer
  const accelSmooth = 1 - Math.exp(-16 * dt);
  s.accelLong += (aLong - s.accelLong) * accelSmooth;
  s.accelLat += (aLat - s.accelLat) * accelSmooth;

  // Transform force accelerations back to world XZ
  const axWorld = aLong * fx + aLat * rx;
  const azWorld = aLong * fz + aLat * rz;

  s.vx += axWorld * dt;
  s.vz += azWorld * dt;
  s.yawRate += yawAccel * dt;

  // Low-speed static friction stop so parked cars never creep
  if (throttle < 0.02 && Math.hypot(s.vx, s.vz) < 0.18) {
    s.vx *= 0.85;
    s.vz *= 0.85;
    s.yawRate *= 0.7;
    if (Math.hypot(s.vx, s.vz) < 0.04) {
      s.vx = 0;
      s.vz = 0;
      s.yawRate = 0;
    }
  } else {
    // Speed-preserving low-speed Ackermann kinematic stabilization (0..32 km/h)
    // Eliminates low-speed Pacejka slip-angle stiffness artifacts while preserving exact speed
    const kinWeight = controls.handbrake ? 0 : 1 - smoothstep(2.5, 9.0, speed);
    if (kinWeight > 0.001 && speed > 0.08) {
      const curVLong = s.vx * fx + s.vz * fz;
      const curVLat = s.vx * rx + s.vz * rz;
      const curSpeed = Math.hypot(curVLong, curVLat);
      if (curSpeed > 0.08) {
        const kinYaw = -(curVLong * Math.tan(s.steerAngleRad)) / spec.wheelbaseM;
        const kinVLat = -kinYaw * lr;
        const blend = 1 - Math.exp(-20 * kinWeight * dt);
        s.yawRate += (kinYaw - s.yawRate) * blend;
        const blendedLat = curVLat + (kinVLat - curVLat) * blend;
        const newVLat = clampAbs(blendedLat, curSpeed * 0.5);
        const signLong = curVLong >= 0 ? 1 : -1;
        const newVLong = signLong * Math.sqrt(Math.max(0, curSpeed * curSpeed - newVLat * newVLat));
        s.vx = newVLong * fx + newVLat * rx;
        s.vz = newVLong * fz + newVLat * rz;
      }
    }
  }

  s.heading = wrapAngle(s.heading + s.yawRate * dt);
  s.x += s.vx * dt;
  s.z += s.vz * dt;

  // Exact 4-corner Oriented Bounding Box (OBB) manifold guardrail solver:
  // prevents front nose, rear wing/bumper, or side corners from ever clipping through the Armco barrier
  for (let pass = 0; pass < 3; pass++) {
    const pSin = Math.sin(s.heading);
    const pCos = Math.cos(s.heading);
    const pfx = pSin;
    const pfz = pCos;
    const prx = -pCos;
    const prz = pSin;
    const corners: ReadonlyArray<[number, number]> = [
      [pfx * CAR_COLLISION_BOX.halfFront - prx * CAR_COLLISION_BOX.halfWidth, pfz * CAR_COLLISION_BOX.halfFront - prz * CAR_COLLISION_BOX.halfWidth],
      [pfx * CAR_COLLISION_BOX.halfFront + prx * CAR_COLLISION_BOX.halfWidth, pfz * CAR_COLLISION_BOX.halfFront + prz * CAR_COLLISION_BOX.halfWidth],
      [-pfx * CAR_COLLISION_BOX.halfRear - prx * CAR_COLLISION_BOX.halfWidth, -pfz * CAR_COLLISION_BOX.halfRear - prz * CAR_COLLISION_BOX.halfWidth],
      [-pfx * CAR_COLLISION_BOX.halfRear + prx * CAR_COLLISION_BOX.halfWidth, -pfz * CAR_COLLISION_BOX.halfRear + prz * CAR_COLLISION_BOX.halfWidth],
    ];

    let worstPen = 0;
    const hits: Array<{ cx: number; cz: number; pen: number; nx: number; nz: number }> = [];
    for (const [cx, cz] of corners) {
      if (openWorld) {
        const owHit = openWorld.resolveCornerCollision(s.x + cx, s.z + cz, s.x, s.z, s.y);
        if (owHit && owHit.pen > 0) {
          hits.push({ cx, cz, pen: owHit.pen, nx: owHit.nx, nz: owHit.nz });
          if (owHit.pen > worstPen) worstPen = owHit.pen;
        }
      } else {
        const cProj = track.project(s.x + cx, s.z + cz, s.trackHintIndex);
        const pen = Math.abs(cProj.lateralOffset) - BARRIER_INNER_LIMIT;
        if (pen > 0) {
          const side = Math.sign(cProj.lateralOffset) || 1;
          hits.push({
            cx,
            cz,
            pen,
            nx: -cProj.sample.rx * side,
            nz: -cProj.sample.rz * side,
          });
          if (pen > worstPen) worstPen = pen;
        }
      }
    }
    if (hits.length === 0) break;

    // Average contact manifold over corners near deepest penetration; fall back to single deepest hit if opposing normals cancel (prevents wedging)
    let sumCx = 0;
    let sumCz = 0;
    let sumNx = 0;
    let sumNz = 0;
    let count = 0;
    let bestHit = hits[0];
    for (const h of hits) {
      if (h.pen > bestHit.pen) bestHit = h;
      if (h.pen >= worstPen - 0.04) {
        sumCx += h.cx;
        sumCz += h.cz;
        sumNx += h.nx;
        sumNz += h.nz;
        count++;
      }
    }
    const rawLen = Math.hypot(sumNx, sumNz);
    const useFallback = rawLen < 0.25;
    const cx = useFallback ? bestHit.cx : sumCx / count;
    const cz = useFallback ? bestHit.cz : sumCz / count;
    const nx = useFallback ? bestHit.nx : sumNx / rawLen;
    const nz = useFallback ? bestHit.nz : sumNz / rawLen;

    // Positional correction strictly inside barrier plane
    s.x += nx * (worstPen + 0.002);
    s.z += nz * (worstPen + 0.002);

    // Rigid-body contact velocity v + omega x r (in XZ plane: (+yawRate * rz, -yawRate * rx))
    const vcx = s.vx + s.yawRate * cz;
    const vcz = s.vz - s.yawRate * cx;
    const vn = vcx * nx + vcz * nz;
    if (vn < 0) {
      const rCrossN = cz * nx - cx * nz;
      const denom = 1 / spec.massKg + (rCrossN * rCrossN) / yawInertia;
      const restitution = 0.22;
      const j = (-(1 + restitution) * vn) / denom;
      s.vx += (j / spec.massKg) * nx;
      s.vz += (j / spec.massKg) * nz;
      // Damped angular deflection slides smoothly along guardrail without wild pinballing
      s.yawRate += (j * rCrossN * 0.55) / yawInertia;

      // Mild Armco steel scrape drag along tangent
      const tx = -nz;
      const tz = nx;
      const vt = vcx * tx + vcz * tz;
      const jt = clampAbs(-vt * spec.massKg * 0.45, 0.10 * j);
      s.vx += (jt / spec.massKg) * tx;
      s.vz += (jt / spec.massKg) * tz;
      s.yawRate *= 0.88;

      const impactSpeed = Math.abs(vn);
      const intensity = Math.min(1, impactSpeed / 16);
      if (intensity > s.lastImpactIntensity) {
        s.lastImpactIntensity = intensity;
      }
      if (impactSpeed > s.lastImpactSpeedMs) {
        s.lastImpactSpeedMs = impactSpeed;
        s.lastImpactWorldX = s.x + cx;
        s.lastImpactWorldY = s.y + 0.55;
        s.lastImpactWorldZ = s.z + cz;
        s.lastImpactLocalX = cx * (-pCos) + cz * pSin;
        s.lastImpactLocalY = 0.55;
        s.lastImpactLocalZ = cx * pSin + cz * pCos;
      }
      if (s.isPlayer && impactSpeed > 7.5 && s.damageCooldown <= 0) {
        const addDmg = Math.min(0.28, ((impactSpeed - 7.5) / 52) * 0.36);
        s.damage = Math.min(1, s.damage + addDmg);
        const localSide = cx * (-pCos) + cz * pSin;
        s.damagePullBias = Math.max(-1, Math.min(1, s.damagePullBias + Math.sign(localSide || 0) * addDmg * 0.9));
        s.damageCooldown = 0.45;
      }
    }
  }
  // 6 horizontal bumper-height raycasts against true 3D steep walls/guardrails/tire stacks (GLB maps)
  if (openWorld?.raycastWall) {
    const diagLen = Math.hypot(0.85, 0.52);
    const diagFwd = 0.85 / diagLen;
    const diagLat = 0.52 / diagLen;
    for (let pass = 0; pass < 2; pass++) {
      const pSin = Math.sin(s.heading);
      const pCos = Math.cos(s.heading);
      const pfx = pSin;
      const pfz = pCos;
      const prx = -pCos;
      const prz = pSin;
      const oy = s.y + WALL_RAYCAST_HEIGHT_M;
      const rays: ReadonlyArray<[number, number, number, number, number, number]> = [
        // [ox, oz, dx, dz, maxDist, bodyReach]
        [s.x - prx * 0.55 + pfx * 1.15, s.z - prz * 0.55 + pfz * 1.15, pfx * diagFwd - prx * diagLat, pfz * diagFwd - prz * diagLat, 1.75, 1.25], // FL
        [s.x + prx * 0.55 + pfx * 1.15, s.z + prz * 0.55 + pfz * 1.15, pfx * diagFwd + prx * diagLat, pfz * diagFwd + prz * diagLat, 1.75, 1.25], // FR
        [s.x, s.z, -prx, -prz, 1.55, CAR_COLLISION_BOX.halfWidth + 0.08], // Left
        [s.x, s.z, prx, prz, 1.55, CAR_COLLISION_BOX.halfWidth + 0.08],   // Right
        [s.x - prx * 0.55 - pfx * 1.15, s.z - prz * 0.55 - pfz * 1.15, -pfx * diagFwd - prx * diagLat, -pfz * diagFwd - prz * diagLat, 1.75, 1.25], // RL
        [s.x + prx * 0.55 - pfx * 1.15, s.z + prz * 0.55 - pfz * 1.15, -pfx * diagFwd + prx * diagLat, -pfz * diagFwd + prz * diagLat, 1.75, 1.25], // RR
      ];
      let worstPen = 0;
      let bestHit: { hitX: number; hitZ: number; nx: number; nz: number } | null = null;
      for (let ri = 0; ri < 6; ri++) {
        const [rox, roz, rdx, rdz, maxD, reach] = rays[ri];
        const hit = openWorld.raycastWall(rox, oy, roz, rdx, rdz, maxD);
        if (hit && hit.dist < reach) {
          const pen = reach - hit.dist;
          if (pen > worstPen) {
            worstPen = pen;
            bestHit = hit;
          }
        }
      }
      if (!bestHit || worstPen <= 0) break;

      s.x += bestHit.nx * (worstPen + 0.01);
      s.z += bestHit.nz * (worstPen + 0.01);

      const vn = s.vx * bestHit.nx + s.vz * bestHit.nz;
      if (vn < 0) {
        const restitution = 0.24;
        const jImp = -(1 + restitution) * vn;
        s.vx += jImp * bestHit.nx;
        s.vz += jImp * bestHit.nz;

        const tx = -bestHit.nz;
        const tz = bestHit.nx;
        const vt = s.vx * tx + s.vz * tz;
        const newVt = vt * 0.92;
        s.vx += (newVt - vt) * tx;
        s.vz += (newVt - vt) * tz;

        const cx = bestHit.hitX - s.x;
        const cz = bestHit.hitZ - s.z;
        const rCrossN = cz * bestHit.nx - cx * bestHit.nz;
        s.yawRate += ((jImp * spec.massKg * rCrossN * 0.35) / yawInertia) * 0.5;
        s.yawRate *= 0.84;

        const impactSpeed = Math.abs(vn);
        const intensity = Math.min(1, impactSpeed / 16);
        if (intensity > s.lastImpactIntensity) s.lastImpactIntensity = intensity;
        if (impactSpeed > s.lastImpactSpeedMs) {
          s.lastImpactSpeedMs = impactSpeed;
          s.lastImpactWorldX = bestHit.hitX;
          s.lastImpactWorldY = s.y + 0.55;
          s.lastImpactWorldZ = bestHit.hitZ;
          s.lastImpactLocalX = cx * (-pCos) + cz * pSin;
          s.lastImpactLocalY = 0.55;
          s.lastImpactLocalZ = cx * pSin + cz * pCos;
        }
        if (s.isPlayer && impactSpeed > 7.5 && s.damageCooldown <= 0) {
          const addDmg = Math.min(0.28, ((impactSpeed - 7.5) / 52) * 0.36);
          s.damage = Math.min(1, s.damage + addDmg);
          const localSide = cx * (-pCos) + cz * pSin;
          s.damagePullBias = Math.max(-1, Math.min(1, s.damagePullBias + Math.sign(localSide || 0) * addDmg * 0.9));
          s.damageCooldown = 0.45;
        }
      }
    }
  }

  // Forward map-edge ground probe (player on GLB maps: gently block driving off a real map edge into void)
  if (s.isPlayer && openWorld?.hasGroundAt) {
    const spdXZ = Math.hypot(s.vx, s.vz);
    const mx = spdXZ > 1.2 ? s.vx / spdXZ : Math.sin(s.heading);
    const mz = spdXZ > 1.2 ? s.vz / spdXZ : Math.cos(s.heading);
    const hasFar = openWorld.hasGroundAt(s.x + mx * 2.6, s.z + mz * 2.6, s.y);
    const hasNear = openWorld.hasGroundAt(s.x + mx * 2.0, s.z + mz * 2.0, s.y);
    if (!hasFar && !hasNear) {
      const vOut = s.vx * mx + s.vz * mz;
      if (vOut > 0) {
        s.vx -= vOut * mx;
        s.vz -= vOut * mz;
      }
      s.x -= mx * 0.12;
      s.z -= mz * 0.12;
      s.yawRate *= 0.85;
    }
  }

  // Spline guardrail applies ONLY to AI bots on GLB maps and procedural tracks.
  // The player car on real .glb circuits is NEVER clamped or blocked by lateralOffset / barrierHalfWidth!
  if (!openWorld || (!s.isPlayer && openWorld.enforceSplineBarrier === true)) {
    const hardLimit = s.isPlayer
      ? Math.max(track.trackHalfWidth + 4.5, track.barrierHalfWidth - CAR_COLLISION_BOX.halfWidth)
      : track.trackHalfWidth + 1.8;
    for (let clampPass = 0; clampPass < 2; clampPass++) {
      const boundProj = track.project(s.x, s.z, s.trackHintIndex);
      s.trackHintIndex = boundProj.sampleIndex;
      s.trackT = boundProj.t;
      s.lateralOffset = boundProj.lateralOffset;

      const absLat = Math.abs(boundProj.lateralOffset);
      if (absLat <= hardLimit) break;
      const side = Math.sign(boundProj.lateralOffset) || 1;
      const rxB = boundProj.sample.rx;
      const rzB = boundProj.sample.rz;
      s.x = boundProj.sample.x + rxB * side * hardLimit;
      s.z = boundProj.sample.z + rzB * side * hardLimit;
      s.lateralOffset = side * hardLimit;

      // Inward normal pointing back toward track centerline
      const nx = -rxB * side;
      const nz = -rzB * side;
      const vn = s.vx * nx + s.vz * nz;
      if (vn < 0) {
        const restitution = 0.26;
        const jImp = -(1 + restitution) * vn;
        s.vx += jImp * nx;
        s.vz += jImp * nz;

        // Gentle scrape damping along the guardrail tangent without sticking
        const tx = -nz;
        const tz = nx;
        const vt = s.vx * tx + s.vz * tz;
        const newVt = vt * 0.90;
        s.vx += (newVt - vt) * tx;
        s.vz += (newVt - vt) * tz;
        s.yawRate *= 0.78;

        const impactSpeed = Math.abs(vn);
        const intensity = Math.min(1, impactSpeed / 16);
        if (intensity > s.lastImpactIntensity) s.lastImpactIntensity = intensity;
        if (impactSpeed > s.lastImpactSpeedMs) {
          const pSin = Math.sin(s.heading);
          const pCos = Math.cos(s.heading);
          s.lastImpactSpeedMs = impactSpeed;
          s.lastImpactWorldX = s.x - nx * CAR_COLLISION_BOX.halfWidth;
          s.lastImpactWorldY = s.y + 0.55;
          s.lastImpactWorldZ = s.z - nz * CAR_COLLISION_BOX.halfWidth;
          s.lastImpactLocalX = (-nx * pCos + nz * pSin) * CAR_COLLISION_BOX.halfWidth;
          s.lastImpactLocalY = 0.55;
          s.lastImpactLocalZ = 0;
        }
        if (s.isPlayer && impactSpeed > 7.5 && s.damageCooldown <= 0) {
          const addDmg = Math.min(0.28, ((impactSpeed - 7.5) / 52) * 0.36);
          s.damage = Math.min(1, s.damage + addDmg);
          s.damageCooldown = 0.45;
        }
      }
    }
  }

  let postProj: TrackProjection;
  if (openWorld) {
    const postGround = openWorld.sampleGround(s.x, s.z, s.y);
    s.surface = postGround.surface;
    const splineProj = track.project(s.x, s.z, s.trackHintIndex);
    s.trackHintIndex = splineProj.sampleIndex;
    s.trackT = splineProj.t;
    s.lateralOffset = splineProj.lateralOffset;

    // 4-wheel spring-damper ground sampling with curb/seam outlier filtering & zero wheel sinking
    const postSin = Math.sin(s.heading);
    const postCos = Math.cos(s.heading);
    const pfx = postSin;
    const pfz = postCos;
    const prx = -postCos;
    const prz = postSin;
    const ch = HANDLING_CONFIG.chassis;

    const sampleWheelRaw = (
      latOff: number,
      fwdOff: number,
    ): { y: number; dx: number; dz: number; surface: SurfaceType } => {
      const dx = pfx * fwdOff + prx * latOff;
      const dz = pfz * fwdOff + prz * latOff;
      if (openWorld.sampleGroundPure) {
        const hit = openWorld.sampleGroundPure(s.x + dx, s.z + dz, postGround.groundY);
        if (hit) return { y: hit.groundY, dx, dz, surface: hit.surface };
      }
      return {
        y: postGround.groundY + postGround.slopeX * dx + postGround.slopeZ * dz,
        dx,
        dz,
        surface: postGround.surface,
      };
    };

    const rawW = [
      sampleWheelRaw(-halfTrack, lf),   // FL
      sampleWheelRaw(halfTrack, lf),    // FR
      sampleWheelRaw(-halfTrack, -lr),  // RL
      sampleWheelRaw(halfTrack, -lr),   // RR
    ];
    const rawAvg = 0.25 * (rawW[0].y + rawW[1].y + rawW[2].y + rawW[3].y);

    // Filter extreme single-wheel curb/triangle spikes while never clipping genuine steep slopes (Eau Rouge)
    const downFilter = 1 - Math.exp(-36 * dt);
    const upFilter = 1 - Math.exp(-80 * dt);
    const bumpDecay = Math.exp(-18 * dt);
    for (let i = 0; i < 4; i++) {
      const slopeAllow = Math.abs(postGround.slopeX * rawW[i].dx + postGround.slopeZ * rawW[i].dz) + ch.maxCurbSpikeM;
      const clampedY = rawAvg + clampAbs(rawW[i].y - rawAvg, slopeAllow);
      const prevWY = s.wheelGroundY[i];
      const alpha = clampedY > prevWY + 0.012 ? upFilter : downFilter;
      s.wheelGroundY[i] = prevWY + (clampedY - prevWY) * alpha;
      const rawVel = clampAbs((clampedY - prevWY) / Math.max(0.004, dt), 1.8);
      s.wheelBumpDelta[i] = s.wheelBumpDelta[i] * bumpDecay + rawVel * (1 - bumpDecay) * 0.45;
      s.wheelSurfaces[i] = rawW[i].surface;
    }

    const yFL = s.wheelGroundY[0];
    const yFR = s.wheelGroundY[1];
    const yRL = s.wheelGroundY[2];
    const yRR = s.wheelGroundY[3];

    const yFront = 0.5 * (yFL + yFR);
    const yRear = 0.5 * (yRL + yRR);
    const yLeft = 0.5 * (yFL + yRL);
    const yRight = 0.5 * (yFR + yRR);
    const targetY = 0.25 * (yFL + yFR + yRL + yRR);

    const targetRoadPitch = Math.max(-0.42, Math.min(0.42, -Math.atan2(yFront - yRear, spec.wheelbaseM)));
    const targetRoadRoll = Math.max(-0.26, Math.min(0.26, Math.atan2(yLeft - yRight, spec.trackWidthM)));

    [s.roadPitchRad, s.roadPitchVel] = stepCriticallyDamped(
      s.roadPitchRad,
      s.roadPitchVel,
      targetRoadPitch,
      ch.roadPitchFreqRad,
      ch.dampingRatio,
      dt,
      ch.maxRoadAngVelRad,
    );
    [s.roadRollRad, s.roadRollVel] = stepCriticallyDamped(
      s.roadRollRad,
      s.roadRollVel,
      targetRoadRoll,
      ch.roadRollFreqRad,
      ch.dampingRatio,
      dt,
      ch.maxRoadAngVelRad,
    );
    [s.y, s.vy] = stepCriticallyDamped(
      s.y,
      s.vy,
      targetY,
      ch.roadHeightFreqRad,
      ch.dampingRatio,
      dt,
    );

    // Hard 4-wheel anti-sink floor guard: NO wheel ever sinks below filtered road height OR raw road plane
    const sinUp = Math.sin(-s.roadPitchRad);
    const sinLeftUp = Math.sin(s.roadRollRad);
    const minWheelRootY = Math.max(
      postGround.groundY,
      yFL - lf * sinUp - halfTrack * sinLeftUp,
      yFR - lf * sinUp + halfTrack * sinLeftUp,
      yRL + lr * sinUp - halfTrack * sinLeftUp,
      yRR + lr * sinUp + halfTrack * sinLeftUp,
      rawW[0].y - lf * sinUp - halfTrack * sinLeftUp,
      rawW[1].y - lf * sinUp + halfTrack * sinLeftUp,
      rawW[2].y + lr * sinUp - halfTrack * sinLeftUp,
      rawW[3].y + lr * sinUp + halfTrack * sinLeftUp,
    );
    if (s.y < minWheelRootY) {
      s.y = minWheelRootY;
      if (s.vy < 0) s.vy = 0;
    }

    postProj = {
      sample: splineProj.sample,
      sampleIndex: splineProj.sampleIndex,
      t: splineProj.t,
      distance: splineProj.distance,
      lateralOffset: splineProj.lateralOffset,
      surface: postGround.surface,
      groundY: s.y,
      headingRad: s.heading,
      outsideBarrierDist: splineProj.outsideBarrierDist,
    };
  } else {
    postProj = track.project(s.x, s.z, s.trackHintIndex);
    s.trackHintIndex = postProj.sampleIndex;
    s.trackT = postProj.t;
    s.lateralOffset = postProj.lateralOffset;
    s.surface = postProj.surface;

    const pSin = Math.sin(s.heading);
    const pCos = Math.cos(s.heading);
    const prxP = -pCos;
    const przP = pSin;
    const procWheelOffs: ReadonlyArray<[number, number]> = [
      [-halfTrack, lf],
      [halfTrack, lf],
      [-halfTrack, -lr],
      [halfTrack, -lr],
    ];
    for (let i = 0; i < 4; i++) {
      const [latOff, fwdOff] = procWheelOffs[i];
      const wx = s.x + pSin * fwdOff + prxP * latOff;
      const wz = s.z + pCos * fwdOff + przP * latOff;
      s.wheelSurfaces[i] = track.project(wx, wz, s.trackHintIndex).surface;
    }

    const ch = HANDLING_CONFIG.chassis;
    const postRoadAlignForPitch = fx * postProj.sample.tx + fz * postProj.sample.tz;
    const targetRoadPitch = -Math.asin(Math.max(-0.35, Math.min(0.35, postProj.sample.ty * postRoadAlignForPitch)));

    [s.roadPitchRad, s.roadPitchVel] = stepCriticallyDamped(
      s.roadPitchRad,
      s.roadPitchVel,
      targetRoadPitch,
      ch.roadPitchFreqRad,
      ch.dampingRatio,
      dt,
      ch.maxRoadAngVelRad,
    );
    [s.roadRollRad, s.roadRollVel] = stepCriticallyDamped(
      s.roadRollRad,
      s.roadRollVel,
      0,
      ch.roadRollFreqRad,
      ch.dampingRatio,
      dt,
      ch.maxRoadAngVelRad,
    );
    [s.y, s.vy] = stepCriticallyDamped(
      s.y,
      s.vy,
      postProj.groundY,
      ch.roadHeightFreqRad,
      ch.dampingRatio,
      dt,
    );
    if (s.y < postProj.groundY) {
      s.y = postProj.groundY;
      if (s.vy < 0) s.vy = 0;
    }
    s.wheelGroundY[0] = s.y;
    s.wheelGroundY[1] = s.y;
    s.wheelGroundY[2] = s.y;
    s.wheelGroundY[3] = s.y;
    const procBumpDecay = Math.exp(-18 * dt);
    s.wheelBumpDelta[0] *= procBumpDecay;
    s.wheelBumpDelta[1] *= procBumpDecay;
    s.wheelBumpDelta[2] *= procBumpDecay;
    s.wheelBumpDelta[3] *= procBumpDecay;
  }

  // Damped sprung weight-transfer pitch (brake dive, accel squat, upshift nod) & cornering body roll
  const chBody = HANDLING_CONFIG.chassis;
  const pitchScale = Math.max(0.65, Math.min(1.35, spec.pitchStiffness / 0.011));
  const rollScale = Math.max(0.65, Math.min(1.35, spec.rollStiffness / 0.016));
  const shiftPitchKick =
    (s.shiftTorqueCutTimer > 0 || s.shiftCooldown > 0) && s.gear >= 2 && throttle > 0.4 ? 0.009 * pitchScale : 0;
  const targetPitch = Math.max(
    -chBody.maxPitchRad,
    Math.min(chBody.maxPitchRad, -s.accelLong * chBody.pitchGain * pitchScale + shiftPitchKick),
  );
  const targetRoll = Math.max(
    -chBody.maxRollRad,
    Math.min(chBody.maxRollRad, -s.accelLat * chBody.rollGain * rollScale),
  );
  [s.bodyPitchRad, s.bodyPitchVel] = stepCriticallyDamped(
    s.bodyPitchRad,
    s.bodyPitchVel,
    targetPitch,
    chBody.bodyPitchFreqRad,
    chBody.bodyDampingRatio,
    dt,
  );
  [s.bodyRollRad, s.bodyRollVel] = stepCriticallyDamped(
    s.bodyRollRad,
    s.bodyRollVel,
    targetRoll,
    chBody.bodyRollFreqRad,
    chBody.bodyDampingRatio,
    dt,
  );
  const targetComp = Math.max(
    0,
    Math.min(0.036, downforceN / 260000 + Math.abs(s.accelLong) * 0.0005),
  );
  [s.chassisCompressionM, s.chassisCompressionVel] = stepCriticallyDamped(
    s.chassisCompressionM,
    s.chassisCompressionVel,
    targetComp,
    16.0,
    0.85,
    dt,
  );
  // Zero artificial sinusoidal curb bounce so the chassis remains rock-steady over high curbs
  s.bodyHeaveM = 0;

  // Wheel rotation
  s.wheelSpinRad += (vLong / spec.wheelRadiusM) * dt;

  // Real slip & drift telemetry
  s.frontSlipAngleRad = frontSlipTelemetry;
  s.rearSlipAngleRad = rearSlipTelemetry;
  s.tireSlipIntensity = Math.min(
    1,
    Math.max(frontSlipTelemetry / 0.30, rearSlipTelemetry / 0.25, anyWheelLockedOrSpinning ? 0.85 : 0),
  );
  const driftAngleRad = speed > 4.5 ? Math.atan2(vLat + s.yawRate * lr, Math.max(2, Math.abs(vLong))) : 0;
  s.driftAngleDeg = (driftAngleRad * 180) / Math.PI;
  s.isDrifting = speed > 9 && Math.abs(s.driftAngleDeg) > 12 && vLong > 4;

  // Track safe pose & emergency under-map Y safety net (auto-recovers if NaN or below map floor - 5m)
  const underMapFloor = openWorld?.getMinTrackY
    ? s.y < openWorld.getMinTrackY() - 5.0 ||
      (!(openWorld.hasGroundAt?.(s.x, s.z, s.y) ?? true) && s.y < postProj.sample.y - 5.0)
    : s.y < postProj.sample.y - 5.0;
  if (
    !Number.isFinite(s.y) ||
    !Number.isFinite(s.x) ||
    !Number.isFinite(s.z) ||
    underMapFloor
  ) {
    s.x = s.lastSafeX;
    s.y = s.lastSafeY + 0.08;
    s.z = s.lastSafeZ;
    s.heading = s.lastSafeHeading;
    s.trackT = s.lastSafeT;
    s.vx = 0;
    s.vz = 0;
    s.vy = 0;
    s.yawRate = 0;
    s.wheelGroundY[0] = s.y;
    s.wheelGroundY[1] = s.y;
    s.wheelGroundY[2] = s.y;
    s.wheelGroundY[3] = s.y;
    postProj = track.project(s.x, s.z, s.trackHintIndex);
    s.trackHintIndex = postProj.sampleIndex;
    s.trackT = postProj.t;
    s.lateralOffset = postProj.lateralOffset;
  } else if (
    (openWorld
      ? s.surface === 'asphalt' || s.surface === 'curb'
      : Math.abs(s.lateralOffset) <= track.trackHalfWidth && Math.abs(s.y - postProj.sample.y) < 3.0)
  ) {
    s.lastSafeX = s.x;
    s.lastSafeY = s.y;
    s.lastSafeZ = s.z;
    s.lastSafeHeading = s.heading;
    s.lastSafeT = s.trackT;
  }

  // Brake rotor heat & wrong-way detection
  if (brake > 0.15 && speed > 12) {
    const heatGain = brake * Math.min(1, speed / 55) * 1.45 * dt;
    s.brakeTemp = Math.min(1, s.brakeTemp + heatGain);
  } else {
    s.brakeTemp *= Math.exp(-0.9 * dt);
  }
  const postRoadAlign = fx * postProj.sample.tx + fz * postProj.sample.tz;
  s.wrongWay = postRoadAlign < -0.45 && vLong > 4.5;

  return postProj;
}

/**
 * Resolves exact 2D SAT Oriented Bounding Box collision between two cars on the XZ plane
 * so noses, tails, and side bodywork never clip through each other.
 * Produces realistic front/rear bounce restitution (0.40), side-swipe yaw kick, world/local
 * contact points for vertex deformation & sparks, and progressive player damage above 25 km/h.
 */
export function resolveCarToCarCollision(
  a: VehicleState,
  b: VehicleState,
  outContact?: CarCollisionContact,
): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const distSq = dx * dx + dz * dz;
  // Broadphase early-out (max combined diagonal radius ~ 5.2m)
  if (distSq >= 5.4 * 5.4 || distSq < 1e-6) return 0;

  const halfL = (CAR_COLLISION_BOX.halfFront + CAR_COLLISION_BOX.halfRear) * 0.5;
  const halfW = CAR_COLLISION_BOX.halfWidth;

  const aSin = Math.sin(a.heading);
  const aCos = Math.cos(a.heading);
  const bSin = Math.sin(b.heading);
  const bCos = Math.cos(b.heading);

  const aFwdX = aSin;
  const aFwdZ = aCos;
  const aRtX = -aCos;
  const aRtZ = aSin;
  const bFwdX = bSin;
  const bFwdZ = bCos;
  const bRtX = -bCos;
  const bRtZ = bSin;

  const axes: ReadonlyArray<[number, number]> = [
    [aFwdX, aFwdZ],
    [aRtX, aRtZ],
    [bFwdX, bFwdZ],
    [bRtX, bRtZ],
  ];

  let minOverlap = Infinity;
  let nx = 0;
  let nz = 0;
  for (const [ax, az] of axes) {
    const rA =
      halfL * Math.abs(aFwdX * ax + aFwdZ * az) +
      halfW * Math.abs(aRtX * ax + aRtZ * az);
    const rB =
      halfL * Math.abs(bFwdX * ax + bFwdZ * az) +
      halfW * Math.abs(bRtX * ax + bRtZ * az);
    const distProj = Math.abs(dx * ax + dz * az);
    const overlap = rA + rB - distProj;
    if (overlap <= 0) return 0;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const sign = dx * ax + dz * az >= 0 ? 1 : -1;
      nx = ax * sign;
      nz = az * sign;
    }
  }

  // Separate equally along minimum penetration axis (prevents sticking/tunneling)
  a.x -= nx * minOverlap * 0.52;
  a.z -= nz * minOverlap * 0.52;
  b.x += nx * minOverlap * 0.52;
  b.z += nz * minOverlap * 0.52;

  const rvx = b.vx - a.vx;
  const rvz = b.vz - a.vz;
  const velAlongNormal = rvx * nx + rvz * nz;
  if (velAlongNormal > 0) return 0;

  // Front/rear impact vs side-swipe classification
  const longAlign = Math.abs(nx * aFwdX + nz * aFwdZ);
  const isFrontRear = longAlign > 0.55;
  const restitution = isFrontRear ? 0.40 : 0.25;
  const invMassA = 1 / a.spec.massKg;
  const invMassB = 1 / b.spec.massKg;
  const j = (-(1 + restitution) * velAlongNormal) / (invMassA + invMassB);

  a.vx -= j * invMassA * nx;
  a.vz -= j * invMassA * nz;
  b.vx += j * invMassB * nx;
  b.vz += j * invMassB * nz;

  // Tangential scrape impulse on glancing/side-swipe contacts
  const tx = -nz;
  const tz = nx;
  const tangSpeed = rvx * tx + rvz * tz;
  const jtMag = Math.min(Math.abs(tangSpeed) / (invMassA + invMassB) * 0.35, j * (isFrontRear ? 0.08 : 0.16));
  const jt = -Math.sign(tangSpeed) * jtMag;
  a.vx -= jt * invMassA * tx;
  a.vz -= jt * invMassA * tz;
  b.vx += jt * invMassB * tx;
  b.vz += jt * invMassB * tz;

  // Realistic yaw kick from off-center contact (stronger on side-swipes, clamped safely)
  const yawScale = isFrontRear ? 0.025 : 0.095;
  const cross = (dx * nz - dz * nx) * yawScale;
  a.yawRate += clampAbs(j * invMassA * cross, 1.4);
  b.yawRate -= clampAbs(j * invMassB * cross, 1.4);

  // Approximate contact point between opposing OBB faces
  const projA = halfL * Math.abs(aFwdX * nx + aFwdZ * nz) + halfW * Math.abs(aRtX * nx + aRtZ * nz);
  const projB = halfL * Math.abs(bFwdX * nx + bFwdZ * nz) + halfW * Math.abs(bRtX * nx + bRtZ * nz);
  const cAX = a.x + nx * projA;
  const cAZ = a.z + nz * projA;
  const cBX = b.x - nx * projB;
  const cBZ = b.z - nz * projB;
  const worldX = (cAX + cBX) * 0.5;
  const worldZ = (cAZ + cBZ) * 0.5;
  const worldY = (a.y + b.y) * 0.5 + 0.56;

  // Local chassis coordinates (+X left = -right in vehiclePhysics convention, +Y up, +Z forward)
  const dAX = worldX - a.x;
  const dAZ = worldZ - a.z;
  const localAX = Math.max(-halfW, Math.min(halfW, -(dAX * aRtX + dAZ * aRtZ)));
  const localAY = 0.56;
  const localAZ = Math.max(-CAR_COLLISION_BOX.halfRear, Math.min(CAR_COLLISION_BOX.halfFront, dAX * aFwdX + dAZ * aFwdZ));

  const dBX = worldX - b.x;
  const dBZ = worldZ - b.z;
  const localBX = Math.max(-halfW, Math.min(halfW, -(dBX * bRtX + dBZ * bRtZ)));
  const localBY = 0.56;
  const localBZ = Math.max(-CAR_COLLISION_BOX.halfRear, Math.min(CAR_COLLISION_BOX.halfFront, dBX * bFwdX + dBZ * bFwdZ));

  const impactSpeedMs = Math.hypot(velAlongNormal, tangSpeed * 0.35);
  const intensity = Math.min(1, impactSpeedMs / 15);
  a.lastImpactIntensity = Math.max(a.lastImpactIntensity, intensity);
  b.lastImpactIntensity = Math.max(b.lastImpactIntensity, intensity);

  if (impactSpeedMs > a.lastImpactSpeedMs) {
    a.lastImpactSpeedMs = impactSpeedMs;
    a.lastImpactWorldX = worldX;
    a.lastImpactWorldY = worldY;
    a.lastImpactWorldZ = worldZ;
    a.lastImpactLocalX = localAX;
    a.lastImpactLocalY = localAY;
    a.lastImpactLocalZ = localAZ;
  }
  if (impactSpeedMs > b.lastImpactSpeedMs) {
    b.lastImpactSpeedMs = impactSpeedMs;
    b.lastImpactWorldX = worldX;
    b.lastImpactWorldY = worldY;
    b.lastImpactWorldZ = worldZ;
    b.lastImpactLocalX = localBX;
    b.lastImpactLocalY = localBY;
    b.lastImpactLocalZ = localBZ;
  }

  // Player damage accumulation strictly above 25 km/h (6.94 m/s) differential impact, gated by cooldown
  if (impactSpeedMs > 6.94) {
    const addDmg = Math.min(0.42, ((impactSpeedMs - 6.94) / 36) * 0.60);
    if (a.isPlayer && a.damageCooldown <= 0) {
      a.damage = Math.min(1, a.damage + addDmg);
      a.damagePullBias = Math.max(-1, Math.min(1, a.damagePullBias + Math.sign(localAX || 0) * addDmg * 1.0));
      a.damageCooldown = 0.45;
    }
    if (b.isPlayer && b.damageCooldown <= 0) {
      b.damage = Math.min(1, b.damage + addDmg);
      b.damagePullBias = Math.max(-1, Math.min(1, b.damagePullBias + Math.sign(localBX || 0) * addDmg * 1.0));
      b.damageCooldown = 0.45;
    }
  }

  if (outContact) {
    outContact.impactSpeedMs = impactSpeedMs;
    outContact.intensity = intensity;
    outContact.worldX = worldX;
    outContact.worldY = worldY;
    outContact.worldZ = worldZ;
    outContact.nx = nx;
    outContact.nz = nz;
    outContact.localAX = localAX;
    outContact.localAY = localAY;
    outContact.localAZ = localAZ;
    outContact.localBX = localBX;
    outContact.localBY = localBY;
    outContact.localBZ = localBZ;
  }
  return intensity;
}

/**
 * Computes competitive, human-like GT3 AI driver inputs using speed-dependent Pure Pursuit
 * lookahead (12–35 m), explicit 30–80 m curvature braking lookahead (vMax = sqrt(grip * radius)),
 * distinct lane offsets (no single-file train), committed 15–25 m overtaking with side-by-side
 * respect, subtle human imperfections, extreme-gap-only rubber-banding, and >2s anti-stuck recovery.
 */
export function computeAiControls(
  ai: VehicleState,
  profile: AiDriverProfile,
  track: RaceTrack,
  otherCars: readonly VehicleState[],
  options?: AiControlOptions,
): DriverControls {
  const dt = options?.dt ?? FIXED_DT;
  const diffCfg = AI_DIFFICULTY_CONFIG[options?.difficulty ?? 'medium'];
  const gapToPlayer = options?.gapToPlayerMeters ?? 0;
  const seed = profile.seed ?? 0;
  const impAmp = profile.imperfectionAmp ?? 0.018;
  const brakeBiasM = profile.brakeBiasM ?? 0;

  const currSample = track.sampleAt(ai.trackT);
  const fx = Math.sin(ai.heading);
  const fz = Math.cos(ai.heading);
  const rx = -fz;
  const rz = fx;

  // 1. Anti-stuck recovery: reverse recovery after >2.0s stationary (or >0.9s off-track/pinned),
  //    plus gentle spline reset if stuck < 8 km/h or >100° wrong-way for >= 2.5s
  const roadAlign = fx * currSample.tx + fz * currSample.tz;
  const isWrongWay = roadAlign < -0.174; // > 100 deg against track tangent
  const isSlowOrBackwards = ai.speedKmh < 8.0 || isWrongWay;
  if (isSlowOrBackwards) {
    ai.aiHardResetTimer += dt;
    if (ai.aiHardResetTimer >= 2.5) {
      const safeLane = Math.max(
        -track.trackHalfWidth * 0.45,
        Math.min(track.trackHalfWidth * 0.45, profile.preferredLane * 0.5),
      );
      const resetHeading = Math.atan2(currSample.tx, currSample.tz);
      ai.x = currSample.x + currSample.rx * safeLane;
      ai.z = currSample.z + currSample.rz * safeLane;
      ai.y = currSample.y;
      ai.heading = resetHeading;
      ai.vx = Math.sin(resetHeading) * 8.0;
      ai.vz = Math.cos(resetHeading) * 8.0;
      ai.vy = 0;
      ai.yawRate = 0;
      ai.lateralOffset = safeLane;
      ai.aiHardResetTimer = 0;
      ai.aiStuckTimer = 0;
      ai.aiRecoveryTimer = 0;
      return { throttle: 0.75, brake: 0, steer: 0, handbrake: false };
    }
  } else {
    ai.aiHardResetTimer = Math.max(0, ai.aiHardResetTimer - dt * 2);
  }

  const isPinned =
    ai.speedMs < 1.8 && (Math.abs(ai.lateralOffset) > track.trackHalfWidth + 1.5 || roadAlign < 0.25);
  const isStationary = ai.speedMs < 1.8;

  if (ai.aiRecoveryTimer > 0) {
    ai.aiRecoveryTimer = Math.max(0, ai.aiRecoveryTimer - dt);
    return {
      throttle: 0,
      brake: 0.85,
      steer: ai.lateralOffset >= 0 ? -0.85 : 0.85,
      handbrake: false,
    };
  }
  if (isPinned || isStationary) {
    ai.aiStuckTimer += dt;
    const triggerSec = isPinned ? 0.9 : 2.0;
    if (ai.aiStuckTimer > triggerSec) {
      ai.aiRecoveryTimer = 1.2;
      ai.aiStuckTimer = 0;
      return {
        throttle: 0,
        brake: 0.85,
        steer: ai.lateralOffset >= 0 ? -0.85 : 0.85,
        handbrake: false,
      };
    }
  } else {
    ai.aiStuckTimer = Math.max(0, ai.aiStuckTimer - dt * 2);
  }

  // 2. Speed- & curvature-aware Pure Pursuit lookahead (12–35m on straights, tight tracking in hairpins)
  const rawLookahead = Math.max(12, Math.min(35, 12.0 + ai.speedMs * 0.34));
  const cornerTighten = 1 / (1 + Math.abs(currSample.curvature) * 55);
  const lookaheadMeters = Math.max(12, rawLookahead * cornerTighten);
  const lookT = (ai.trackT + lookaheadMeters / track.totalLength) % 1;
  const targetSample = track.sampleAt(lookT);
  const offTrack = ai.surface === 'gravel' || ai.surface === 'grass' || Math.abs(ai.lateralOffset) > track.trackHalfWidth;

  // Distinct driver lane offsets stay strictly inside +-65% of trackHalfWidth (never off asphalt, never single-file)
  const maxLaneOffset = track.trackHalfWidth * 0.65;
  const launchBlend = Math.min(1, ai.speedMs / 12);
  const laneSpreadWeight = 1 - Math.min(0.85, Math.abs(targetSample.curvature) * 85);
  const humanLineVar = Math.sin(ai.trackT * Math.PI * 8 + seed) * impAmp * 9;
  const baseLine =
    profile.personality === 'apex'
      ? targetSample.idealLaneOffset * 1.04 + profile.preferredLane * laneSpreadWeight * 0.85 + humanLineVar
      : profile.personality === 'latebraker'
        ? targetSample.idealLaneOffset * 0.92 + profile.preferredLane * laneSpreadWeight + humanLineVar
        : targetSample.idealLaneOffset * 0.96 + profile.preferredLane * laneSpreadWeight * 0.9 + humanLineVar;

  let desiredLane = ai.lateralOffset * (1 - launchBlend) + baseLine * launchBlend;
  if (offTrack || Math.abs(ai.lateralOffset) > maxLaneOffset) {
    desiredLane = targetSample.idealLaneOffset * 0.2;
  }

  // 3. Committed 15–25m overtaking, subtle drafting & fair side-by-side spatial respect
  ai.aiPassHoldTimer = Math.max(0, ai.aiPassHoldTimer - dt);
  const maxSafeLane = maxLaneOffset;
  let emergencyBrake = 0;
  let foundBlocker = false;

  for (const other of otherCars) {
    if (other.id === ai.id) continue;
    const dx = other.x - ai.x;
    const dz = other.z - ai.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 34) continue;

    const ahead = dx * fx + dz * fz;
    const sideRel = dx * rx + dz * rz; // + means other car is to AI's right
    const relLongSpeed = (other.vx - ai.vx) * fx + (other.vz - ai.vz) * fz;

    const inTightHairpin =
      Math.abs(currSample.curvature) > 0.0105 || Math.abs(targetSample.curvature) > 0.0105;
    if (
      !inTightHairpin &&
      ahead >= 3 &&
      ahead <= 25 &&
      Math.abs(sideRel) < 3.4 &&
      (relLongSpeed < -0.5 || ahead < 15)
    ) {
      foundBlocker = true;
      if (ai.aiPassSide === 0 || ai.aiPassHoldTimer <= 0) {
        const leftRoom = maxSafeLane + other.lateralOffset; // space to AI's left (-rx)
        const rightRoom = maxSafeLane - other.lateralOffset; // space to AI's right (+rx)
        if (Math.abs(rightRoom - leftRoom) < 0.8 && Math.abs(profile.preferredLane) > 0.2) {
          ai.aiPassSide = profile.preferredLane >= 0 ? 1 : -1;
        } else {
          ai.aiPassSide = rightRoom >= leftRoom ? 1 : -1;
        }
        ai.aiPassHoldTimer = 1.25;
      }
      desiredLane = other.lateralOffset + ai.aiPassSide * 3.3;
    }

    if (ahead <= 8.5 && ahead >= 0.5 && Math.abs(sideRel) < 2.1 && relLongSpeed < -1.5) {
      const proximity = 1 - Math.max(0, (ahead - 2.5) / 6.0);
      emergencyBrake = Math.max(
        emergencyBrake,
        Math.min(1, proximity * 0.65 + (-relLongSpeed - 1.5) * 0.09),
      );
    }

    // Side-by-side: hold clean parallel racing room instead of pushing rival off-track
    if (ahead > -4.6 && ahead < 5.2 && Math.abs(sideRel) < 3.4) {
      const pushAwayDir = sideRel >= 0 ? -1 : 1;
      const neededShift = 2.75 - Math.abs(sideRel);
      if (neededShift > 0) {
        desiredLane = other.lateralOffset + pushAwayDir * 2.75;
      }
    }
  }

  if (!foundBlocker && ai.aiPassHoldTimer <= 0) {
    ai.aiPassSide = 0;
  }

  desiredLane = Math.max(-maxSafeLane, Math.min(maxSafeLane, desiredLane));
  const laneDamp = 1 - Math.exp(-5.0 * dt);
  ai.aiLaneOffset += (desiredLane - ai.aiLaneOffset) * laneDamp;
  ai.aiLaneOffset = Math.max(-maxLaneOffset, Math.min(maxLaneOffset, ai.aiLaneOffset));

  const tx = targetSample.x + targetSample.rx * ai.aiLaneOffset;
  const tz = targetSample.z + targetSample.rz * ai.aiLaneOffset;
  const targetDist = Math.max(6, Math.hypot(tx - ai.x, tz - ai.z));
  const toTargetAngle = Math.atan2(tx - ai.x, tz - ai.z);
  const headingErr = wrapAngle(toTargetAngle - ai.heading);

  // Slip-compensated Pure Pursuit steering
  const desiredCurvature = (2 * Math.sin(-headingErr)) / targetDist;
  const slipGain = 1.0 + Math.min(0.95, ai.speedMs * 0.024);
  const desiredWheelAngle = Math.atan(ai.spec.wheelbaseM * desiredCurvature) * slipGain;
  const maxLock = Math.max(0.045, computeMaxSteerAngle(ai.spec, ai.speedMs));
  const steer = Math.max(-1, Math.min(1, desiredWheelAngle / maxLock));

  // 4. Explicit 24–90m curvature braking lookahead: vMax = sqrt(grip * radius)
  const brake15 = track.sampleAt((ai.trackT + 15 / track.totalLength) % 1);
  const gripDenom = ai.spec.drivetrain === 'AWD' ? 1.62 : 1.56;
  const gripScale = Math.max(0.76, Math.min(1.06, Math.sqrt(ai.spec.tireGripPeak / gripDenom)));
  const gripAccel = 11.8 * gripScale * gripScale;
  const humanBrakeVar = Math.sin(ai.trackT * Math.PI * 6 + seed) * impAmp;
  const driverDecel = Math.max(
    11.0,
    Math.min(14.2, 12.8 * gripScale * (1 - brakeBiasM * 0.01 + humanBrakeVar * 0.8)),
  );
  const brakeLookDistances = [24, 40, 56, 74, 90];

  let vLimit = Math.min(currSample.recommendedSpeedMs, brake15.recommendedSpeedMs) * gripScale;
  for (const d of brakeLookDistances) {
    const sAhead = track.sampleAt((ai.trackT + d / track.totalLength) % 1);
    const radius = 1 / Math.max(Math.abs(sAhead.curvature), 1e-4);
    const vCorner = Math.sqrt(gripAccel * radius);
    const vBrake = Math.sqrt(vCorner * vCorner + 2 * driverDecel * Math.max(0, d - 12));
    if (vBrake < vLimit) vLimit = vBrake;
  }

  // Fair, subtle rubber-banding ONLY at extreme gaps (>85m); 0% inside wheel-to-wheel battles
  let packFactor = 1.0;
  if (options?.gapToPlayerMeters !== undefined) {
    if (gapToPlayer > 85) {
      const t = Math.min(1, (gapToPlayer - 85) / 155);
      packFactor = 1 - t * diffCfg.elasticityDown;
    } else if (gapToPlayer < -85) {
      const t = Math.min(1, (-gapToPlayer - 85) / 155);
      packFactor = 1 + t * diffCfg.elasticityUp;
    }
  }

  const surfaceSpeedMult = offTrack ? 0.58 : 1.0;
  const wideLineTrim =
    Math.abs(ai.lateralOffset) > 4.5 && Math.abs(steer) > 0.80
      ? Math.max(0.62, 1 - (Math.abs(ai.lateralOffset) - 4.5) * 0.08)
      : 1.0;
  const paceCombined = Math.min(1.0, diffCfg.paceMult * packFactor);
  const targetSpeed = vLimit * profile.paceFactor * paceCombined * surfaceSpeedMult * wideLineTrim;

  let throttle = 0;
  let brake = 0;
  const speedDiff = targetSpeed - ai.speedMs;

  if (speedDiff > 0.4) {
    throttle = Math.min(1, 0.80 + speedDiff * 0.25);
    if (Math.abs(ai.rearSlipAngleRad) > 0.14) {
      throttle *= 0.76;
    }
    if (Math.abs(steer) > 0.92 && Math.abs(currSample.curvature) > 0.01) {
      throttle *= 0.65;
    }
  } else if (speedDiff < -0.5) {
    brake = Math.min(1, -speedDiff * 0.36);
    if (Math.abs(steer) > 0.55) {
      brake *= 1 - 0.35 * Math.min(1, (Math.abs(steer) - 0.55) / 0.45);
    }
  } else {
    throttle = 0.55;
  }

  brake = Math.max(brake, emergencyBrake);
  if (emergencyBrake > 0.25) {
    throttle = 0;
  }

  return {
    throttle,
    brake,
    steer,
    handbrake: false,
  };
}

export function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/**
 * Computes smooth aerodynamic slipstream (Windschatten) factor for every vehicle
 * positioned closely behind a same-direction car at racing speed.
 */
export function updateVehicleSlipstreams(vehicles: readonly VehicleState[], dt: number): void {
  const cfg = HANDLING_CONFIG.aero;
  const damp = 1 - Math.exp(-6 * dt);

  for (const a of vehicles) {
    let target = 0;
    if (a.speedMs >= cfg.slipstreamMinSpeedMs) {
      const fx = Math.sin(a.heading);
      const fz = Math.cos(a.heading);
      const rx = -fz;
      const rz = fx;

      for (const b of vehicles) {
        if (b === a) continue;
        const align = fx * Math.sin(b.heading) + fz * Math.cos(b.heading);
        if (align <= 0.85) continue;

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const ahead = dx * fx + dz * fz;
        if (ahead < cfg.slipstreamMinDistM || ahead > cfg.slipstreamMaxDistM) continue;

        const side = Math.abs(dx * rx + dz * rz);
        if (side >= cfg.slipstreamHalfWidthM) continue;

        const rampIn = Math.min(1, (ahead - cfg.slipstreamMinDistM) / 3.0);
        const distFactor = rampIn * (1 - Math.max(0, (ahead - 10) / (cfg.slipstreamMaxDistM - 10)));
        const latFactor = 1 - side / cfg.slipstreamHalfWidthM;
        target = Math.max(target, distFactor * latFactor);
      }
    }

    a.slipstreamFactor += (target - a.slipstreamFactor) * damp;
    if (a.slipstreamFactor < 0.001 && target === 0) a.slipstreamFactor = 0;
  }
}

function clampAbs(val: number, maxAbs: number): number {
  if (val > maxAbs) return maxAbs;
  if (val < -maxAbs) return -maxAbs;
  return val;
}
