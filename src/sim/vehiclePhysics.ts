import { CarSpec, evaluateTorqueCurve } from './carSpecs';
import {
  AiReferenceLap,
  sampleAiRefBrake,
  sampleAiRefLateralOffset,
  sampleAiRefSpeedMs,
} from './aiReferenceLap';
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
    // Straffes GT3-Fahrwerk: realistische Gewichtsverlagerung mit natürlicher Feder-Dämpfung
    maxPitchRad: 0.030,
    maxRollRad: 0.038,
    pitchGain: 0.0022,
    rollGain: 0.0028,
    suspensionDampHz: 7.2,
    roadHeightFreqRad: 26.0,
    roadPitchFreqRad: 17.0,
    roadRollFreqRad: 15.0,
    bodyPitchFreqRad: 13.5,
    bodyRollFreqRad: 12.0,
    dampingRatio: 0.98,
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
  roadPitchRad: number;
  roadPitchVel: number;
  roadRollRad: number;
  roadRollVel: number;
  wheelGroundY: [number, number, number, number];
  // Slip, drift & assists feedback
  frontSlipAngleRad: number;
  rearSlipAngleRad: number;
  tireSlipIntensity: number; // 0..1 combined real tire slip intensity (camera, skidmarks, audio)
  driftAngleDeg: number;
  isDrifting: boolean;
  absActive: boolean;
  tcsActive: boolean;
  escActive: boolean;
  revLimiterActive: boolean;
  shiftCutActive: boolean;
  wheelLockIntensity: number; // 0..1 brake slip / lockup intensity
  wheelSpinIntensity: number; // 0..1 drive slip / wheelspin intensity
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
  impactKind: 'wall' | 'car' | 'none';
  wallScrapeIntensity: number; // 0..1 sliding wall contact intensity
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
  aiDefendSide: number; // -1 left, 0 none, +1 right (single-move inside defense)
  aiDefendTimer: number; // >0 holding defense, <0 post-defense anti-weave cooldown
  aiApexThrottleTimer: number; // seconds since corner exit pickup began
}

export type AiPersonality = 'apex' | 'latebraker' | 'smooth';
export type AiDifficulty = 'easy' | 'medium' | 'pro';
export type AiSlotArchetype = 'latebraker' | 'cornering' | 'straightliner';

export interface AiSlotTrait {
  readonly slotIndex: number;
  readonly archetype: AiSlotArchetype;
  readonly label: string;
  /** Braking point offset in meters (negative = later braker, positive = earlier smoother braker). */
  readonly brakeBiasOffsetM: number;
  /** Subtle cornering-speed profile offset (e.g. +0.009 for smooth cornering specialist). */
  readonly cornerPaceOffset: number;
  /** Subtle straight-line/exit pace offset (e.g. +0.011 for straight-line/draft specialist). */
  readonly straightPaceOffset: number;
  /** Multiplier on difficulty apex throttle reaction delay (<1 = sharper exit pickup). */
  readonly apexDelayMult: number;
  /** Eagerness to tuck into slipstream draft and slingshot on straights. */
  readonly draftPriority: number;
  /** Willingness to take one clean defensive inside move before braking zones. */
  readonly defenseWillingness: number;
  /** Small natural cruising lane offset on straights (meters) so rivals don't form a clone train. */
  readonly laneBiasM: number;
}

export const AI_SLOT_TRAITS: readonly AiSlotTrait[] = [
  {
    slotIndex: 0,
    archetype: 'latebraker',
    label: 'Spätbremser',
    brakeBiasOffsetM: -1.1,
    cornerPaceOffset: -0.004,
    straightPaceOffset: 0.004,
    apexDelayMult: 0.85,
    draftPriority: 1.12,
    defenseWillingness: 1.15,
    laneBiasM: 0.35,
  },
  {
    slotIndex: 1,
    archetype: 'cornering',
    label: 'Runder Kurvenstil',
    brakeBiasOffsetM: 1.1,
    cornerPaceOffset: 0.007,
    straightPaceOffset: -0.004,
    apexDelayMult: 0.95,
    draftPriority: 0.92,
    defenseWillingness: 0.85,
    laneBiasM: -0.35,
  },
  {
    slotIndex: 2,
    archetype: 'straightliner',
    label: 'Geraden-Spezialist',
    brakeBiasOffsetM: 0.4,
    cornerPaceOffset: -0.004,
    straightPaceOffset: 0.008,
    apexDelayMult: 0.78,
    draftPriority: 1.28,
    defenseWillingness: 1.0,
    laneBiasM: 0.0,
  },
  {
    slotIndex: 3,
    archetype: 'cornering',
    label: 'Präzisions-Kurvenfahrer',
    brakeBiasOffsetM: 0.7,
    cornerPaceOffset: 0.005,
    straightPaceOffset: -0.002,
    apexDelayMult: 0.90,
    draftPriority: 0.98,
    defenseWillingness: 0.90,
    laneBiasM: -0.70,
  },
  {
    slotIndex: 4,
    archetype: 'latebraker',
    label: 'Aggressiver Angreifer',
    brakeBiasOffsetM: -0.8,
    cornerPaceOffset: -0.002,
    straightPaceOffset: 0.005,
    apexDelayMult: 0.82,
    draftPriority: 1.20,
    defenseWillingness: 1.05,
    laneBiasM: 0.70,
  },
  {
    slotIndex: 5,
    archetype: 'straightliner',
    label: 'Windschatten-Jäger',
    brakeBiasOffsetM: 0.9,
    cornerPaceOffset: -0.001,
    straightPaceOffset: 0.006,
    apexDelayMult: 0.86,
    draftPriority: 1.24,
    defenseWillingness: 0.80,
    laneBiasM: -0.48,
  },
  {
    slotIndex: 6,
    archetype: 'cornering',
    label: 'Ausdauer-Stratege',
    brakeBiasOffsetM: 1.3,
    cornerPaceOffset: 0.006,
    straightPaceOffset: -0.003,
    apexDelayMult: 0.92,
    draftPriority: 1.02,
    defenseWillingness: 0.95,
    laneBiasM: 0.48,
  },
] as const;

/**
 * Deterministically resolves a rival's driving archetype from its vehicle slot ID
 * (e.g. 'ai-0' -> latebraker, 'ai-1' -> cornering, 'ai-2' -> straightliner) so the
 * 3 AI rivals never drive like identical clones. Unnumbered test IDs fall back to
 * profile.personality so apples-to-apples difficulty/reference-lap comparisons stay invariant.
 */
export function getAiSlotTrait(aiId: string, fallbackPersonality?: AiPersonality): AiSlotTrait {
  const numMatch = /(\d+)$/.exec(aiId);
  if (numMatch) {
    const idx = parseInt(numMatch[1], 10) % AI_SLOT_TRAITS.length;
    return AI_SLOT_TRAITS[idx];
  }
  if (fallbackPersonality === 'latebraker') return AI_SLOT_TRAITS[0];
  if (fallbackPersonality === 'smooth') return AI_SLOT_TRAITS[1];
  return AI_SLOT_TRAITS[2];
}

export const WALL_RAYCAST_HEIGHT_M = 0.68;

export const AI_DIFFICULTY_CONFIG: Record<
  AiDifficulty,
  {
    label: string;
    /** Primary utilization of the precomputed physics speed profile (single clean scaling axis, zero double-throttling). */
    profileUtilization: number;
    /** Legacy alias kept equal to profileUtilization for callers/telemetry. */
    paceMult: number;
    /** Speed multiplier applied to a recorded player reference lap (capped by the two-pass physics solver). */
    referenceLapSpeedScale: number;
    /** Extra braking-point lead in meters (0 on Pro for exact physics braking point). */
    brakeLeadExtraM: number;
    /** Human reaction delay before reaching full throttle after apex (seconds; 0 on Pro). */
    apexThrottleDelaySec: number;
    /** Racecraft overtaking & drafting initiative multiplier (zero rubberbanding). */
    overtakeAggression: number;
    /** Rear mirror threshold (m) for single-move inside defense before braking zones (0 = no active defense). */
    defenseThresholdM: number;
    lineNoiseScale: number;
    overtakeLookaheadBonusM: number;
  }
> = {
  easy: {
    label: 'Leicht',
    profileUtilization: 0.85,
    paceMult: 0.84,
    referenceLapSpeedScale: 0.92,
    brakeLeadExtraM: 9.0,
    apexThrottleDelaySec: 0.24,
    overtakeAggression: 0.55,
    defenseThresholdM: 0,
    lineNoiseScale: 1.45,
    overtakeLookaheadBonusM: -4,
  },
  medium: {
    label: 'Mittel',
    profileUtilization: 0.925,
    paceMult: 0.92,
    referenceLapSpeedScale: 0.98,
    brakeLeadExtraM: 4.0,
    apexThrottleDelaySec: 0.11,
    overtakeAggression: 0.85,
    defenseThresholdM: 15,
    lineNoiseScale: 1.0,
    overtakeLookaheadBonusM: 2,
  },
  pro: {
    label: 'Profi',
    profileUtilization: 0.97,
    paceMult: 0.995,
    referenceLapSpeedScale: 1.03,
    brakeLeadExtraM: 0.0,
    apexThrottleDelaySec: 0.0,
    overtakeAggression: 1.08,
    defenseThresholdM: 21,
    lineNoiseScale: 0.45,
    overtakeLookaheadBonusM: 8,
  },
};

export interface AiControlOptions {
  dt?: number;
  difficulty?: AiDifficulty;
  gapToPlayerMeters?: number; // + ahead of player, - behind player
  openWorld?: OpenWorldCollider;
  /** Optional recorded player reference lap ("Drive-to-Train") for the active track. */
  referenceLap?: AiReferenceLap | null;
  /** Optional override for the reference-lap speed multiplier (defaults to difficulty tier). */
  referenceLapSpeedScale?: number;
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
    roadPitchRad: 0,
    roadPitchVel: 0,
    roadRollRad: 0,
    roadRollVel: 0,
    wheelGroundY: [y, y, y, y],
    frontSlipAngleRad: 0,
    rearSlipAngleRad: 0,
    tireSlipIntensity: 0,
    driftAngleDeg: 0,
    isDrifting: false,
    absActive: false,
    tcsActive: false,
    escActive: false,
    revLimiterActive: false,
    shiftCutActive: false,
    wheelLockIntensity: 0,
    wheelSpinIntensity: 0,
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
    impactKind: 'none',
    wallScrapeIntensity: 0,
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
    aiDefendSide: 0,
    aiDefendTimer: 0,
    aiApexThrottleTimer: 0,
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
    state.gear = state.gear === -1 ? 1 : state.gear + 1;
    state.shiftCooldown = state.spec.shiftTimeSec;
    state.justShifted = true;
  } else if (controls.shiftDown && state.gear > -1) {
    if (state.gear === 1 && state.vLong < 2.5) {
      state.gear = -1;
    } else if (state.gear > 1) {
      state.gear -= 1;
      if (state.spec.modelKey !== 'porsche') {
        state.backfirePulse = 1;
      }
    }
    state.shiftCooldown = state.spec.shiftTimeSec;
    state.justShifted = true;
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
  v.impactKind = 'none';
  v.wallScrapeIntensity = 0;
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
  state.impactKind = 'none';
  state.justShifted = false;
  state.backfirePulse = Math.max(0, state.backfirePulse - dt * 5);

  applyManualShiftEdges(state, controls, assists);

  let remaining = dt;
  let proj = track.project(state.x, state.z, state.trackHintIndex);
  let frameAbs = false;
  let frameTcs = false;
  let frameEsc = false;
  let frameRevLimiter = false;
  let frameShiftCut = false;
  let frameWheelLock = 0;
  let frameWheelSpin = 0;

  while (remaining > 1e-6) {
    const h = Math.min(remaining, FIXED_DT);
    proj = stepSubstep(state, controls, track, assists, h, openWorld);
    if (state.absActive) frameAbs = true;
    if (state.tcsActive) frameTcs = true;
    if (state.escActive) frameEsc = true;
    if (state.revLimiterActive) frameRevLimiter = true;
    if (state.shiftCutActive) frameShiftCut = true;
    if (state.wheelLockIntensity > frameWheelLock) frameWheelLock = state.wheelLockIntensity;
    if (state.wheelSpinIntensity > frameWheelSpin) frameWheelSpin = state.wheelSpinIntensity;
    remaining -= h;
  }

  state.absActive = frameAbs;
  state.tcsActive = frameTcs;
  state.escActive = frameEsc;
  state.revLimiterActive = frameRevLimiter;
  state.shiftCutActive = frameShiftCut;
  state.wheelLockIntensity = frameWheelLock;
  state.wheelSpinIntensity = frameWheelSpin;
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
    const rawGround = openWorld.sampleGround(s.x, s.z, Number.isFinite(s.y) ? s.y : 0);
    groundSample = {
      surface: rawGround.surface,
      groundY: Number.isFinite(rawGround.groundY) ? rawGround.groundY : Number.isFinite(s.y) ? s.y : 0,
      slopeX: Number.isFinite(rawGround.slopeX) ? rawGround.slopeX : 0,
      slopeZ: Number.isFinite(rawGround.slopeZ) ? rawGround.slopeZ : 0,
    };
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

  // Shift & damage cooldowns
  if (s.shiftCooldown > 0) {
    s.shiftCooldown = Math.max(0, s.shiftCooldown - dt);
  }
  if (s.damageCooldown > 0) {
    s.damageCooldown = Math.max(0, s.damageCooldown - dt);
  }

  // Compute wheel angular speed -> engine RPM
  const gearRatio =
    s.gear === -1 ? spec.reverseRatio : spec.gearRatios[Math.max(0, Math.min(spec.gearRatios.length - 1, s.gear - 1))];
  const wheelRpm = (Math.abs(vLong) / (2 * Math.PI * spec.wheelRadiusM)) * 60;
  const drivenRpm = wheelRpm * Math.abs(gearRatio) * spec.finalDrive;

  // Clutch blending at launch so engine revs realistically from idle
  const clutchBlend = Math.min(1, Math.abs(vLong) / 5.5);
  const freeRevTarget = spec.idleRpm + throttle * (spec.redlineRpm * 0.62 - spec.idleRpm);
  const targetRpm = Math.max(
    spec.idleRpm,
    drivenRpm * clutchBlend + Math.max(drivenRpm, freeRevTarget) * (1 - clutchBlend),
  );
  const rpmLambda = throttle > 0.05 ? 14 : 7;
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
      s.justShifted = true;
      if (spec.modelKey !== 'porsche') {
        s.backfirePulse = 0.85;
      }
    } else if (s.rpm <= downshiftRpm && s.gear > 1) {
      s.gear -= 1;
      s.shiftCooldown = spec.shiftTimeSec * 1.15;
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

  // Dynamic weight transfer (longitudinal & lateral) with aero downforce distribution
  const totalStaticWeight = spec.massKg * GRAVITY;
  const longTransfer = (spec.massKg * s.accelLong * spec.cgHeightM) / spec.wheelbaseM;
  const latTransfer = (spec.massKg * s.accelLat * spec.cgHeightM) / spec.trackWidthM;

  const frontAxleLoad = Math.max(
    totalStaticWeight * 0.18,
    totalStaticWeight * spec.frontWeightBias + downforceN * spec.aeroFrontBias - longTransfer,
  );
  const rearAxleLoad = Math.max(
    totalStaticWeight * 0.18,
    totalStaticWeight * (1 - spec.frontWeightBias) + downforceN * (1 - spec.aeroFrontBias) + longTransfer,
  );

  // Per-wheel loads (FL, FR, RL, RR)
  const flLoad = Math.max(400, frontAxleLoad * 0.5 - latTransfer * 0.48);
  const frLoad = Math.max(400, frontAxleLoad * 0.5 + latTransfer * 0.48);
  const rlLoad = Math.max(400, rearAxleLoad * 0.5 - latTransfer * 0.52);
  const rrLoad = Math.max(400, rearAxleLoad * 0.5 + latTransfer * 0.52);

  // Engine drive force at contact patch + light engine braking when coasting off-throttle
  const isRevLimiterActive = s.rpm >= spec.maxRpm - 140;
  const revLimiterCut = isRevLimiterActive ? HANDLING_CONFIG.drivetrain.revLimiterCut : 1.0;
  const isShiftCutActive = s.shiftCooldown > 0;
  const shiftCut = isShiftCutActive ? HANDLING_CONFIG.drivetrain.upshiftTorqueCut : 1.0;
  s.revLimiterActive = isRevLimiterActive;
  s.shiftCutActive = isShiftCutActive;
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

  const muSurface = spec.tireGripPeak * HANDLING_CONFIG.tires.globalGripScale * surfaceProps.gripMultiplier;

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
  const baseComp = Math.min(0.04, downforceN / 220000);
  let frontSlipTelemetry = 0;
  let rearSlipTelemetry = 0;
  let anyWheelLockedOrSpinning = false;
  let maxWheelLock = 0;
  let maxWheelSpin = 0;

  for (let w = 0; w < 4; w++) {
    const isFront = w < 2;
    const [lx, lz] = wheelCoords[w];
    const delta = wheelAngles[w];
    const load = wheelLoads[w];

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
      muSurface *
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

    const fLongW = clampAbs(driveW + brakeW, peakGrip * 1.05);
    const longUse = wheelLocked ? 0.97 : Math.min(0.92, Math.abs(fLongW) / Math.max(1, peakGrip));
    const latAvail = wheelLocked
      ? peakGrip * HANDLING_CONFIG.tires.noAbsLockupLatFloor
      : peakGrip * Math.sqrt(Math.max(HANDLING_CONFIG.tires.kammMinLatReserve, 1 - longUse * longUse));

    const stiffnessB = spec.tireStiffnessB * (isFront ? 1.0 : controls.handbrake ? 0.55 : 1.05);
    const pacejkaW = pacejkaForce(wt.effectiveSlipAngleRad, stiffnessB, spec.tireShapeC, 1.0, spec.tireCurvatureE);
    const fyW = -pacejkaW * latAvail * moveFade;

    // Project wheel forces into car local frame & accumulate yaw torque
    const fxCar = fLongW * cD - fyW * sD;
    const fyCar = fLongW * sD + fyW * cD;
    fLongTires += fxCar;
    fLatTires += fyCar;
    yawTorqueTires += -lz * fyCar - lx * fxCar;

    const rearSpin = !isFront && !assists.tcs && Math.abs(rawDriveW) > peakGrip * 1.02 && speed > 4;
    const handbrakeSlide = !isFront && controls.handbrake && speed > 5 && Math.abs(vLong) > 3;
    const skid = isFront
      ? (Math.abs(wt.effectiveSlipAngleRad) > HANDLING_CONFIG.tires.skidSlipFrontRad && speed > 6) || wheelLocked
      : (Math.abs(wt.effectiveSlipAngleRad) > HANDLING_CONFIG.tires.skidSlipRearRad && speed > 6) ||
        wheelLocked ||
        rearSpin ||
        handbrakeSlide;
    if (wheelLocked || rearSpin) anyWheelLockedOrSpinning = true;

    const lockTerm = wheelLocked
      ? Math.min(1, speed / 8)
      : brake > 0.15 && speed > 4
        ? Math.min(1, Math.max(0, (longUse - 0.72) / 0.25))
        : 0;
    if (lockTerm > maxWheelLock) maxWheelLock = lockTerm;

    const spinTerm = rearSpin
      ? Math.min(1, 0.55 + Math.max(0, Math.abs(rawDriveW) / Math.max(1, peakGrip) - 1.02) * 0.9)
      : throttle > 0.15 && speed > 2 && Math.abs(driveW) > 0
        ? Math.min(1, Math.max(0, (longUse - 0.75) / 0.20))
        : 0;
    if (spinTerm > maxWheelSpin) maxWheelSpin = spinTerm;

    wt.loadN = load;
    wt.slipAngleRad = wt.effectiveSlipAngleRad;
    wt.slipRatio = longUse;
    wt.suspensionCompression = baseComp + (load / Math.max(1, nomLoad) - 1) * 0.032;
    wt.skidding = skid;

    // Actual wheel rotational surface speed (drives GT7 radial wheel motion blur & lockup sharpening)
    let targetWheelKmh = Math.abs(vLong) * 3.6;
    if (wheelLocked || handbrakeSlide) {
      targetWheelKmh = 0;
    } else if (s.absActive && brake > 0.35) {
      targetWheelKmh *= 0.72 + 0.16 * Math.sin(s.wheelSpinRad * 6);
    } else if (rearSpin) {
      targetWheelKmh *= 1.35;
    }
    const wRate = wheelLocked || handbrakeSlide || brake > 0.35 ? 24 : 18;
    wt.wheelSpeedKmh += (targetWheelKmh - wt.wheelSpeedKmh) * (1 - Math.exp(-wRate * dt));
    if (wt.wheelSpeedKmh < 0.05) wt.wheelSpeedKmh = 0;
    const wDir = vLong >= -0.05 ? 1 : -1;
    wt.spinAngleRad += ((wDir * (wt.wheelSpeedKmh / 3.6)) / spec.wheelRadiusM) * dt;
  }

  s.wheelLockIntensity = maxWheelLock;
  s.wheelSpinIntensity = maxWheelSpin;

  // Rolling resistance + subtle slope gravity component along track tangent
  const rollingResist =
    Math.abs(vLong) > 0.05 ? -Math.sign(vLong) * surfaceProps.rollingResistance * totalStaticWeight : 0;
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
        s.impactKind = 'wall';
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
  // 8 horizontal bumper-height raycasts against true 3D steep walls/guardrails/tire stacks (GLB maps)
  let wallContactScrape = 0;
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
        [s.x, s.z, pfx, pfz, CAR_COLLISION_BOX.halfFront + 0.4, CAR_COLLISION_BOX.halfFront], // FC
        [s.x - prx * 0.55 + pfx * 1.15, s.z - prz * 0.55 + pfz * 1.15, pfx * diagFwd - prx * diagLat, pfz * diagFwd - prz * diagLat, 1.75, 1.25], // FL
        [s.x + prx * 0.55 + pfx * 1.15, s.z + prz * 0.55 + pfz * 1.15, pfx * diagFwd + prx * diagLat, pfz * diagFwd + prz * diagLat, 1.75, 1.25], // FR
        [s.x, s.z, -prx, -prz, 1.55, CAR_COLLISION_BOX.halfWidth + 0.08], // Left
        [s.x, s.z, prx, prz, 1.55, CAR_COLLISION_BOX.halfWidth + 0.08],   // Right
        [s.x, s.z, -pfx, -pfz, CAR_COLLISION_BOX.halfRear + 0.4, CAR_COLLISION_BOX.halfRear], // RC
        [s.x - prx * 0.55 - pfx * 1.15, s.z - prz * 0.55 - pfz * 1.15, -pfx * diagFwd - prx * diagLat, -pfz * diagFwd - prz * diagLat, 1.75, 1.25], // RL
        [s.x + prx * 0.55 - pfx * 1.15, s.z + prz * 0.55 - pfz * 1.15, -pfx * diagFwd + prx * diagLat, -pfz * diagFwd + prz * diagLat, 1.75, 1.25], // RR
      ];
      let worstPen = 0;
      let bestHit: { hitX: number; hitZ: number; nx: number; nz: number } | null = null;
      for (let ri = 0; ri < rays.length; ri++) {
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
        if (Math.abs(vt) > 1.5) {
          wallContactScrape = Math.max(wallContactScrape, Math.min(1, Math.abs(vt) / 28));
        }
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
          s.impactKind = 'wall';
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
    const hasFurther = openWorld.hasGroundAt(s.x + mx * 4.5, s.z + mz * 4.5, s.y);
    if (!hasFar && !hasNear && !hasFurther) {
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
        if (Math.abs(vt) > 1.5) {
          wallContactScrape = Math.max(wallContactScrape, Math.min(1, Math.abs(vt) / 28));
        }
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
          s.impactKind = 'wall';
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

  if (wallContactScrape > 0) {
    s.wallScrapeIntensity = Math.max(s.wallScrapeIntensity, wallContactScrape);
  } else if (s.wallScrapeIntensity > 0) {
    s.wallScrapeIntensity = Math.max(0, s.wallScrapeIntensity - dt * 6);
  }

  let postProj: TrackProjection;
  if (openWorld) {
    const splineProj = track.project(s.x, s.z, s.trackHintIndex);
    const fallbackTrackY = Number.isFinite(splineProj.sample.y) ? splineProj.sample.y : 0;
    const queryRefY = Number.isFinite(s.y) ? s.y : fallbackTrackY;
    const postGround = openWorld.sampleGround(s.x, s.z, queryRefY);
    const safeGroundY = Number.isFinite(postGround.groundY) ? postGround.groundY : fallbackTrackY;
    const safeSlopeX = Number.isFinite(postGround.slopeX) ? postGround.slopeX : 0;
    const safeSlopeZ = Number.isFinite(postGround.slopeZ) ? postGround.slopeZ : 0;
    s.surface = postGround.surface;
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

    const sampleWheelRaw = (latOff: number, fwdOff: number): { y: number; dx: number; dz: number } => {
      const dx = pfx * fwdOff + prx * latOff;
      const dz = pfz * fwdOff + prz * latOff;
      if (openWorld.sampleGroundPure) {
        const hit = openWorld.sampleGroundPure(s.x + dx, s.z + dz, safeGroundY);
        if (hit && Number.isFinite(hit.groundY)) {
          return { y: hit.groundY, dx, dz };
        }
      }
      return { y: safeGroundY + safeSlopeX * dx + safeSlopeZ * dz, dx, dz };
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
    for (let i = 0; i < 4; i++) {
      const slopeAllow = Math.abs(safeSlopeX * rawW[i].dx + safeSlopeZ * rawW[i].dz) + ch.maxCurbSpikeM;
      const clampedY = rawAvg + clampAbs(rawW[i].y - rawAvg, slopeAllow);
      const prevWY = Number.isFinite(s.wheelGroundY[i]) ? s.wheelGroundY[i] : clampedY;
      const alpha = clampedY > prevWY + 0.012 ? upFilter : downFilter;
      s.wheelGroundY[i] = prevWY + (clampedY - prevWY) * alpha;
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

    if (!Number.isFinite(s.roadPitchRad)) s.roadPitchRad = 0;
    if (!Number.isFinite(s.roadPitchVel)) s.roadPitchVel = 0;
    if (!Number.isFinite(s.roadRollRad)) s.roadRollRad = 0;
    if (!Number.isFinite(s.roadRollVel)) s.roadRollVel = 0;
    if (!Number.isFinite(s.y)) s.y = safeGroundY;
    if (!Number.isFinite(s.vy)) s.vy = 0;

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
      safeGroundY,
      yFL - lf * sinUp - halfTrack * sinLeftUp,
      yFR - lf * sinUp + halfTrack * sinLeftUp,
      yRL + lr * sinUp - halfTrack * sinLeftUp,
      yRR + lr * sinUp + halfTrack * sinLeftUp,
      rawW[0].y - lf * sinUp - halfTrack * sinLeftUp,
      rawW[1].y - lf * sinUp + halfTrack * sinLeftUp,
      rawW[2].y + lr * sinUp - halfTrack * sinLeftUp,
      rawW[3].y + lr * sinUp + halfTrack * sinLeftUp,
    );
    const safeMinY = Number.isFinite(minWheelRootY) ? minWheelRootY : safeGroundY;
    if (!Number.isFinite(s.y) || s.y < safeMinY) {
      s.y = safeMinY;
      if (!Number.isFinite(s.vy) || s.vy < 0) s.vy = 0;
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
    const safeProjY = Number.isFinite(postProj.groundY)
      ? postProj.groundY
      : Number.isFinite(postProj.sample.y)
        ? postProj.sample.y
        : 0;
    if (!Number.isFinite(s.y)) s.y = safeProjY;
    if (!Number.isFinite(s.vy)) s.vy = 0;

    [s.y, s.vy] = stepCriticallyDamped(
      s.y,
      s.vy,
      safeProjY,
      ch.roadHeightFreqRad,
      ch.dampingRatio,
      dt,
    );
    if (!Number.isFinite(s.y) || s.y < safeProjY) {
      s.y = safeProjY;
      if (!Number.isFinite(s.vy) || s.vy < 0) s.vy = 0;
    }
    s.wheelGroundY[0] = s.y;
    s.wheelGroundY[1] = s.y;
    s.wheelGroundY[2] = s.y;
    s.wheelGroundY[3] = s.y;
  }

  // Critically damped GT3 weight-transfer pitch (brake dive, accel squat) & subtle cornering body roll
  const chBody = HANDLING_CONFIG.chassis;
  const targetPitch = Math.max(
    -chBody.maxPitchRad,
    Math.min(chBody.maxPitchRad, -s.accelLong * chBody.pitchGain),
  );
  const targetRoll = Math.max(
    -chBody.maxRollRad,
    Math.min(chBody.maxRollRad, -s.accelLat * chBody.rollGain),
  );
  [s.bodyPitchRad, s.bodyPitchVel] = stepCriticallyDamped(
    s.bodyPitchRad,
    s.bodyPitchVel,
    targetPitch,
    chBody.bodyPitchFreqRad,
    chBody.dampingRatio,
    dt,
  );
  [s.bodyRollRad, s.bodyRollVel] = stepCriticallyDamped(
    s.bodyRollRad,
    s.bodyRollVel,
    targetRoll,
    chBody.bodyRollFreqRad,
    chBody.dampingRatio,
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
    a.impactKind = 'car';
    a.lastImpactWorldX = worldX;
    a.lastImpactWorldY = worldY;
    a.lastImpactWorldZ = worldZ;
    a.lastImpactLocalX = localAX;
    a.lastImpactLocalY = localAY;
    a.lastImpactLocalZ = localAZ;
  }
  if (impactSpeedMs > b.lastImpactSpeedMs) {
    b.lastImpactSpeedMs = impactSpeedMs;
    b.impactKind = 'car';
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
 * Precomputed Assetto-Corsa-style forward-backward optimal speed profile along a RaceTrack's
 * racing line for a specific CarSpec. Cached per (RaceTrack, CarSpec) with zero per-frame allocations.
 */
export interface AiSpeedProfile {
  readonly sampleCount: number;
  readonly totalLength: number;
  readonly ds: number;
  /** Pure steady-state lateral cornering speed limit per track sample (m/s). */
  readonly vLatLimit: Float32Array;
  /** Backward-only braking envelope per track sample (m/s) — max safe entry/corner speed. */
  readonly vBackward: Float32Array;
  /** Full forward-backward optimal speed profile per track sample (m/s), cyclically converged over 2 laps. */
  readonly vProfile: Float32Array;
  /** Estimated local braking deceleration along the backward envelope (m/s^2). */
  readonly brakeDecel: Float32Array;
}

const aiSpeedProfileCache = new WeakMap<RaceTrack, WeakMap<CarSpec, AiSpeedProfile>>();

function computeLoadSensitivity(loadN: number, nomLoadN: number): number {
  const ratio = loadN / Math.max(1, nomLoadN);
  return Math.max(
    HANDLING_CONFIG.tires.loadSensitivityMin,
    Math.min(
      HANDLING_CONFIG.tires.loadSensitivityMax,
      Math.pow(ratio, HANDLING_CONFIG.tires.loadSensitivityExp),
    ),
  );
}

/**
 * Computes the deterministic Assetto-Corsa-style two-pass speed profile for (track, spec):
 * 1. Base lateral cornering limit per sample from real tire grip (muBase), axle weight balance,
 *    load sensitivity, aero downforce (downforceCoeff), and steering/ESC kinematics.
 * 2. Forward pass (2 cyclic laps from slowest corner): engine torque across optimal gear,
 *    RWD/AWD Kamm-circle traction, aero drag, rolling resistance, induced cornering drag & road slope.
 * 3. Backward pass (2 cyclic laps from slowest corner): ABS/caliper braking force with dynamic
 *    longitudinal weight transfer, local Kamm-circle lateral demand, aero downforce/drag & slope.
 */
function buildAiSpeedProfile(track: RaceTrack, spec: CarSpec): AiSpeedProfile {
  const n = track.sampleCount;
  const totalLength = track.totalLength;
  const ds = totalLength / n;

  const vLatLimit = new Float32Array(n);
  const vForward = new Float32Array(n);
  const vBackward = new Float32Array(n);
  const vProfile = new Float32Array(n);
  const brakeDecel = new Float32Array(n);
  const absKArr = new Float32Array(n);

  const mass = spec.massKg;
  const staticWeight = mass * GRAVITY;
  const nomLoad = staticWeight * 0.25;
  const muBase = spec.tireGripPeak * HANDLING_CONFIG.tires.globalGripScale;
  const aeroDragK =
    0.5 *
    HANDLING_CONFIG.aero.airDensity *
    spec.dragCoeff *
    HANDLING_CONFIG.aero.dragScale *
    spec.frontalAreaM2;
  const aeroDfK =
    0.5 *
    HANDLING_CONFIG.aero.airDensity *
    (spec.downforceCoeff ?? 0.35) *
    HANDLING_CONFIG.aero.downforceScale *
    spec.frontalAreaM2;
  const rollingForce = HANDLING_CONFIG.surfaces.asphalt.rollingResistance * staticWeight;
  const frontBias = spec.frontWeightBias;
  const rearBias = 1 - frontBias;
  const aeroFrontBias = spec.aeroFrontBias;
  const aeroRearBias = 1 - aeroFrontBias;
  const understeerGrad =
    (HANDLING_CONFIG.assists.escUndersteerGrad + 0.0022) * (1.68 / Math.max(1.2, spec.tireGripPeak));

  // Physics-derived Pacejka operating points inside the ESC-clean, pre-saturation grip envelope:
  // - Front: ascending-side slip (~0.120 rad) so Pure Pursuit retains positive cornering stiffness (never saturates past peak)
  // - Rear: right at the progressive ESC rear-slip knee (~1.06x escRearSlipThresholdRad) so ESC never fights yaw mid-corner
  const frontPacejkaLimit = pacejkaForce(
    0.120,
    spec.tireStiffnessB,
    spec.tireShapeC,
    1.0,
    spec.tireCurvatureE,
  );
  const rearPacejkaLimit = pacejkaForce(
    HANDLING_CONFIG.assists.escRearSlipThresholdRad * 1.06,
    spec.tireStiffnessB * 1.05,
    spec.tireShapeC,
    1.0,
    spec.tireCurvatureE,
  );
  // AWD routes 38% of corner-maintenance drive through front tires, trimming sustained front Kamm lateral reserve
  const awdCornerBalance = spec.drivetrain === 'AWD' ? 0.90 : 1.0;
  // Tight transient-tracking margin (4% headroom for tire relaxation 0.22m, yaw inertia & Pure Pursuit tracking)
  const transientCornerFactor = 0.96;
  // Slight brake execution margin (7% headroom for discrete step timing & ABS slip modulation)
  const brakeExecutionFactor = 0.93;

  // Determine exact rev-limited top speed in top gear vs spec.topSpeedKmh
  const topGear = spec.gearRatios[spec.gearRatios.length - 1];
  const revLimitedTopSpeed =
    ((spec.maxRpm - 140) / 60 / (topGear * spec.finalDrive)) * (2 * Math.PI * spec.wheelRadiusM);
  const maxSpeedMs = Math.min(122, spec.topSpeedKmh / 3.6, revLimitedTopSpeed);

  // Real steady-state axle-balanced lateral acceleration at (v, absK, aLatGuess)
  const computeLateralAccel = (v: number, absK: number, aLatGuess: number): number => {
    const df = aeroDfK * v * v;
    const frontAxleN = staticWeight * frontBias + df * aeroFrontBias;
    const rearAxleN = staticWeight * rearBias + df * aeroRearBias;
    const latTransfer = (mass * aLatGuess * spec.cgHeightM) / spec.trackWidthM;

    // Conserve axle normal load across left/right transfer (avoid artificial load inflation from 400N floor)
    const frontTransfer = Math.min(frontAxleN * 0.45, latTransfer * 0.48);
    const rearTransfer = Math.min(rearAxleN * 0.45, latTransfer * 0.52);
    const fl = Math.max(400, frontAxleN * 0.5 - frontTransfer);
    const fr = frontAxleN * 0.5 + frontTransfer;
    const rl = Math.max(400, rearAxleN * 0.5 - rearTransfer);
    const rr = rearAxleN * 0.5 + rearTransfer;

    const fFrontMax =
      muBase *
      frontPacejkaLimit *
      (fl * computeLoadSensitivity(fl, nomLoad) + fr * computeLoadSensitivity(fr, nomLoad));
    const fRearMax =
      muBase *
      spec.rearGripBias *
      rearPacejkaLimit *
      (rl * computeLoadSensitivity(rl, nomLoad) + rr * computeLoadSensitivity(rr, nomLoad));

    // Steering angle projection reduces front lateral projection cos(delta) in tight hairpins
    const steerEst = Math.min(
      spec.maxSteerAngleRad,
      Math.atan((spec.wheelbaseM * 1.08 + understeerGrad * v * v) * absK),
    );
    const cosSteer = Math.cos(steerEst);

    // Yaw equilibrium requires front axle to carry frontBias share and rear axle to carry rearBias share
    const aLatFront = (fFrontMax * cosSteer * awdCornerBalance) / (mass * frontBias);
    const aLatRear = fRearMax / (mass * rearBias);
    return Math.min(aLatFront, aLatRear) * transientCornerFactor;
  };

  // Optimal gear engine drive force at speed v (matching auto-transmission upshift thresholds)
  const computeEngineDriveForce = (v: number): number => {
    const wheelRpm = (Math.max(0.5, v) / (2 * Math.PI * spec.wheelRadiusM)) * 60;
    const autoUpshiftRpm = spec.redlineRpm * HANDLING_CONFIG.drivetrain.autoUpshiftThrottleHigh;
    const eff = HANDLING_CONFIG.drivetrain.drivetrainEfficiency;
    let bestForce = 0;

    for (let g = 0; g < spec.gearRatios.length; g++) {
      const ratio = spec.gearRatios[g];
      const rpm = wheelRpm * ratio * spec.finalDrive;
      const isTopGear = g === spec.gearRatios.length - 1;
      if (!isTopGear && rpm > autoUpshiftRpm) continue;
      if (rpm >= spec.maxRpm - 140) {
        const cutForce =
          (spec.peakTorqueNm *
            evaluateTorqueCurve(spec, spec.maxRpm) *
            HANDLING_CONFIG.drivetrain.revLimiterCut *
            ratio *
            spec.finalDrive *
            eff) /
          spec.wheelRadiusM;
        if (cutForce > bestForce) bestForce = cutForce;
        continue;
      }
      const clampedRpm = Math.max(spec.idleRpm, Math.min(spec.maxRpm, rpm));
      const torque = spec.peakTorqueNm * evaluateTorqueCurve(spec, clampedRpm);
      const force = (torque * ratio * spec.finalDrive * eff) / spec.wheelRadiusM;
      if (force > bestForce) bestForce = force;
    }
    return bestForce;
  };

  // Forward acceleration (m/s^2) at speed v, curvature absK, road slopeSin
  const computeForwardAccel = (v: number, absK: number, slopeSin: number): number => {
    const df = aeroDfK * v * v;
    const drag = aeroDragK * v * v;
    const engineForce = computeEngineDriveForce(v);
    const aLat = v * v * absK;

    // 2-step longitudinal weight transfer refinement
    let aLongEst = Math.max(0, (engineForce - drag - rollingForce) / mass);
    let actualDrive = engineForce;
    for (let it = 0; it < 2; it++) {
      const longTransfer = (mass * aLongEst * spec.cgHeightM) / spec.wheelbaseM;
      const frontAxleN = Math.max(staticWeight * 0.18, staticWeight * frontBias + df * aeroFrontBias - longTransfer);
      const rearAxleN = Math.max(staticWeight * 0.18, staticWeight * rearBias + df * aeroRearBias + longTransfer);
      const fLs = computeLoadSensitivity(frontAxleN * 0.5, nomLoad);
      const rLs = computeLoadSensitivity(rearAxleN * 0.5, nomLoad);
      const peakF = frontAxleN * muBase * fLs;
      const peakR = rearAxleN * muBase * spec.rearGripBias * rLs;

      const fyF = mass * aLat * frontBias;
      const fyR = mass * aLat * rearBias;
      const kammF = Math.sqrt(Math.max(0.06, 1 - Math.min(0.96, fyF / Math.max(1, peakF)) ** 2));
      const kammR = Math.sqrt(Math.max(0.06, 1 - Math.min(0.96, fyR / Math.max(1, peakR)) ** 2));

      const tcsCap = HANDLING_CONFIG.assists.tcsMaxLongRatio;
      if (spec.drivetrain === 'AWD') {
        const tracF = peakF * tcsCap * kammF;
        const tracR = peakR * tcsCap * kammR;
        actualDrive = Math.min(engineForce * 0.38, tracF) + Math.min(engineForce * 0.62, tracR);
      } else {
        const tracR = peakR * tcsCap * kammR;
        actualDrive = Math.min(engineForce, tracR);
      }
      aLongEst = Math.max(0, (actualDrive - drag - rollingForce) / mass);
    }

    // Induced cornering drag from front steered tire lateral force component (-Fy_f * sin(delta))
    const steerEst =
      absK > 0.001
        ? Math.min(spec.maxSteerAngleRad, Math.atan((spec.wheelbaseM * 1.08 + understeerGrad * v * v) * absK))
        : 0;
    const inducedCornerDrag = mass * aLat * frontBias * Math.sin(steerEst);
    const slopeForce = staticWeight * slopeSin;

    return (actualDrive - drag - rollingForce - inducedCornerDrag - slopeForce) / mass;
  };

  // Maximum ABS + Kamm-circle + aero braking deceleration (m/s^2, positive value)
  const computeBackwardDecel = (v: number, absK: number, brakeSlopeSin: number): number => {
    const df = aeroDfK * v * v;
    const drag = aeroDragK * v * v;
    const aLat = v * v * absK;

    const maxLock = Math.max(0.045, computeMaxSteerAngle(spec, v));
    const steerEst =
      absK > 0.001
        ? Math.min(maxLock, Math.atan((spec.wheelbaseM * 1.08 + understeerGrad * v * v) * absK))
        : 0;
    const steerFrac = Math.min(1, steerEst / maxLock);
    const frontAbsCap = HANDLING_CONFIG.braking.frontAbsCap - HANDLING_CONFIG.braking.frontAbsSteerReduce * steerFrac;
    const rearAbsCap = HANDLING_CONFIG.braking.rearAbsCap - HANDLING_CONFIG.braking.rearAbsSteerReduce * steerFrac;

    const reqFront = spec.maxBrakeForceN * HANDLING_CONFIG.braking.brakeForceScale * spec.brakeBiasFront;
    const reqRear = spec.maxBrakeForceN * HANDLING_CONFIG.braking.brakeForceScale * (1 - spec.brakeBiasFront);

    // 2-step longitudinal weight transfer refinement (braking shifts load forward onto front axle)
    let aDecelEst = muBase * GRAVITY * 0.9;
    let tireBrakeForce = 0;
    for (let it = 0; it < 2; it++) {
      const longTransfer = (mass * aDecelEst * spec.cgHeightM) / spec.wheelbaseM;
      const frontAxleN = Math.max(staticWeight * 0.18, staticWeight * frontBias + df * aeroFrontBias + longTransfer);
      const rearAxleN = Math.max(staticWeight * 0.18, staticWeight * rearBias + df * aeroRearBias - longTransfer);
      const fLs = computeLoadSensitivity(frontAxleN * 0.5, nomLoad);
      const rLs = computeLoadSensitivity(rearAxleN * 0.5, nomLoad);
      const peakF = frontAxleN * muBase * fLs;
      const peakR = rearAxleN * muBase * spec.rearGripBias * rLs;

      const fyF = mass * aLat * frontBias;
      const fyR = mass * aLat * rearBias;
      const peakLatF = Math.max(1, peakF * frontPacejkaLimit);
      const peakLatR = Math.max(1, peakR * rearPacejkaLimit);
      const kammF = Math.sqrt(Math.max(0.02, 1 - Math.min(0.99, fyF / peakLatF) ** 2));
      const kammR = Math.sqrt(Math.max(0.02, 1 - Math.min(0.99, fyR / peakLatR) ** 2));

      const fBrake = Math.min(reqFront, peakF * frontAbsCap) * kammF;
      const rBrake = Math.min(reqRear, peakR * rearAbsCap) * kammR;
      tireBrakeForce = (fBrake + rBrake) * brakeExecutionFactor;
      aDecelEst = (tireBrakeForce + drag + rollingForce) / mass;
    }

    const slopeHelp = staticWeight * brakeSlopeSin;
    return Math.max(3.5, (tireBrakeForce + drag + rollingForce + slopeHelp) / mass);
  };

  // Vehicle yaw inertia & physical yaw-reversal authority for rapid S-chicane transitions (r_dot = v^2 * |dk/ds|)
  const yawInertiaPerKg =
    spec.wheelbaseM * spec.wheelbaseM * HANDLING_CONFIG.chassis.yawInertiaLongFactor +
    spec.trackWidthM * spec.trackWidthM * HANDLING_CONFIG.chassis.yawInertiaLatFactor;
  const lf = spec.wheelbaseM * rearBias;
  // Sustainable yaw angular acceleration accounting for steering slew + tire relaxation during left-right reversal
  const maxYawAccel =
    ((muBase * GRAVITY * frontBias * frontPacejkaLimit * lf) / Math.max(0.5, yawInertiaPerKg)) * 0.155;

  // Pass 0: Pure steady-state lateral cornering speed limit per sample
  let minLatIdx = 0;
  let minLatSpeed = Infinity;
  for (let i = 0; i < n; i++) {
    const s = track.samples[i];
    const sPrev = track.samples[(i - 1 + n) % n];
    const sNext = track.samples[(i + 1) % n];
    const signedAbsK = Math.abs(s.racingLineCurvature);
    const reversalK = Math.max(0, s.racingLineAbsCurvature - signedAbsK);
    const absK = Math.min(
      Math.max(signedAbsK, s.racingLineAbsCurvature * 1.10),
      Math.max(signedAbsK, s.racingLineAbsCurvature * 0.96) + reversalK * 0.28,
    );
    absKArr[i] = absK;

    // Extreme U-turn hairpin geometric factor (R < 23.8m where spline smoothing window understates peak apex curvature)
    const hairpinFactor = absK > 0.042 ? Math.max(0.42, 1 - (absK - 0.042) * 14.0) : 1.0;

    if (absK < 0.0008) {
      vLatLimit[i] = maxSpeedMs;
    } else {
      let aLat = computeLateralAccel(28, absK, muBase * GRAVITY * 0.85) * hairpinFactor;
      let v = Math.min(maxSpeedMs, Math.sqrt(aLat / absK));
      for (let it = 0; it < 3; it++) {
        aLat = computeLateralAccel(v, absK, Math.min(aLat * 1.15, v * v * absK)) * hairpinFactor;
        v = Math.min(maxSpeedMs, Math.sqrt(aLat / absK));
      }

      // Physical yaw angular acceleration limit on rapid S-chicane curvature transitions (r_dot = v^2 * |dk/ds|)
      const dkDs = Math.abs(sNext.racingLineCurvature - sPrev.racingLineCurvature) / (2 * ds);
      if (dkDs > 0.00095 && (reversalK > 0.001 || Math.sign(sPrev.racingLineCurvature) !== Math.sign(sNext.racingLineCurvature))) {
        const vYawCap = Math.sqrt(maxYawAccel / dkDs);
        if (vYawCap < v) v = vYawCap;
      }

      // Check steering lock / ESC kinematic yaw-rate envelope
      const maxLock = computeMaxSteerAngle(spec, v);
      const maxEscCurv =
        (Math.tan(maxLock) / (spec.wheelbaseM + HANDLING_CONFIG.assists.escUndersteerGrad * v * v)) *
        HANDLING_CONFIG.assists.escYawRateMargin *
        0.94;
      if (absK > maxEscCurv && v > 8.0) {
        let lo = 6.0;
        let hi = v;
        for (let b = 0; b < 6; b++) {
          const mid = (lo + hi) * 0.5;
          const mLock = computeMaxSteerAngle(spec, mid);
          const mCurv =
            (Math.tan(mLock) / (spec.wheelbaseM + HANDLING_CONFIG.assists.escUndersteerGrad * mid * mid)) *
            HANDLING_CONFIG.assists.escYawRateMargin *
            0.94;
          if (absK > mCurv) hi = mid;
          else lo = mid;
        }
        v = lo;
      }

      vLatLimit[i] = Math.max(7.5, Math.min(maxSpeedMs, v));
    }

    if (vLatLimit[i] < minLatSpeed) {
      minLatSpeed = vLatLimit[i];
      minLatIdx = i;
    }
  }

  // Pass 1 (Forward): Engine + Kamm traction acceleration along track (2 cyclic laps from slowest corner)
  vForward.set(vLatLimit);
  for (let pass = 0; pass < 2; pass++) {
    for (let step = 0; step < n; step++) {
      const i = (minLatIdx + step) % n;
      const iNext = (i + 1) % n;
      const v0 = vForward[i];
      if (v0 >= vLatLimit[iNext] && v0 >= vForward[iNext]) {
        continue;
      }
      const slopeSin = Math.max(-0.18, Math.min(0.18, track.samples[i].ty));
      const segAbsK = 0.5 * (absKArr[i] + absKArr[iNext]);
      const a0 = computeForwardAccel(v0, segAbsK, slopeSin);
      const vPredSq = Math.max(0, v0 * v0 + 2 * a0 * ds);
      const vMid = 0.5 * (v0 + Math.min(vLatLimit[iNext], Math.sqrt(vPredSq)));
      const aMid = computeForwardAccel(vMid, segAbsK, slopeSin);
      const vNextSq = Math.max(16, v0 * v0 + 2 * aMid * ds);
      const vNext = Math.min(vLatLimit[iNext], Math.sqrt(vNextSq));
      if (vNext < vForward[iNext]) {
        vForward[iNext] = vNext;
      }
    }
  }

  // Pass 2 (Backward): Latest-possible Kamm + aero braking envelope (2 cyclic laps from slowest corner)
  vBackward.set(vLatLimit);
  for (let pass = 0; pass < 2; pass++) {
    for (let step = 0; step < n; step++) {
      const iNext = (minLatIdx - step + n * 2) % n;
      const i = (iNext - 1 + n) % n;
      const vNext = vBackward[iNext];
      // Include full downhill penalty, cap uphill bonus conservatively so flat-mesh mocks & bumps stay safe
      const brakeSlopeSin = Math.max(-0.18, Math.min(0.03, track.samples[i].ty));
      const segAbsK = 0.5 * (absKArr[i] + absKArr[iNext]);
      const d0 = computeBackwardDecel(vNext, segAbsK, brakeSlopeSin);
      const vEst = Math.min(maxSpeedMs, Math.sqrt(vNext * vNext + 2 * d0 * ds));
      const vMid = 0.5 * (vNext + vEst);
      const dMid = computeBackwardDecel(vMid, segAbsK, brakeSlopeSin);
      const vPrev = Math.min(maxSpeedMs, Math.sqrt(vNext * vNext + 2 * dMid * ds));
      brakeDecel[i] = dMid;
      if (vPrev < vBackward[i]) {
        vBackward[i] = vPrev;
      }
    }
  }

  for (let i = 0; i < n; i++) {
    vProfile[i] = Math.min(vForward[i], vBackward[i]);
  }

  return {
    sampleCount: n,
    totalLength,
    ds,
    vLatLimit,
    vBackward,
    vProfile,
    brakeDecel,
  };
}

/**
 * Returns the cached deterministic two-pass AI speed profile for a given RaceTrack and CarSpec.
 */
export function invalidateAiSpeedProfile(track: RaceTrack): void {
  aiSpeedProfileCache.delete(track);
}

export function getAiSpeedProfile(track: RaceTrack, spec: CarSpec): AiSpeedProfile {
  let bySpec = aiSpeedProfileCache.get(track);
  if (!bySpec) {
    bySpec = new WeakMap<CarSpec, AiSpeedProfile>();
    aiSpeedProfileCache.set(track, bySpec);
  }
  let profile = bySpec.get(spec);
  if (!profile) {
    profile = buildAiSpeedProfile(track, spec);
    bySpec.set(spec, profile);
  }
  return profile;
}

/** Zero-allocation cyclic linear interpolation on a Float32Array profile along trackT in [0, 1). */
export function sampleProfileArray(arr: Float32Array, trackT: number): number {
  const n = arr.length;
  const wrapped = ((trackT % 1) + 1) % 1;
  const fIdx = wrapped * n;
  const i0 = Math.floor(fIdx) % n;
  const i1 = (i0 + 1) % n;
  const frac = fIdx - Math.floor(fIdx);
  return arr[i0] + (arr[i1] - arr[i0]) * frac;
}

/** Convenience helper for tests/telemetry to sample all speed-profile channels at trackT. */
export function sampleAiSpeedProfile(
  profile: AiSpeedProfile,
  trackT: number,
): { vLatLimit: number; vBackward: number; vProfile: number; brakeDecel: number } {
  return {
    vLatLimit: sampleProfileArray(profile.vLatLimit, trackT),
    vBackward: sampleProfileArray(profile.vBackward, trackT),
    vProfile: sampleProfileArray(profile.vProfile, trackT),
    brakeDecel: sampleProfileArray(profile.brakeDecel, trackT),
  };
}

/**
 * Computes competitive, human-like GT3 AI driver inputs using speed- & curvature-adaptive
 * Pure Pursuit lookahead, precomputed forward-backward physics speed profile with smooth
 * throttle/coast/brake modulation, multi-car lane-scoring overtaking & lateral avoidance,
 * distinct driver styles (personality + aggression + brakeBiasM), honest difficulty scaling
 * without rubber-banding, and wall-scrape / anti-stuck recovery.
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
  const slotTrait = getAiSlotTrait(ai.id, profile.personality);
  const seed = profile.seed ?? 0;
  const impAmp = profile.imperfectionAmp ?? 0.018;
  const brakeBiasM = Math.max(-4.8, Math.min(4.5, (profile.brakeBiasM ?? 0) + slotTrait.brakeBiasOffsetM));
  const aggression = Math.max(0.2, Math.min(1.0, profile.aggression ?? 0.75));
  const effAggression = Math.max(0.25, Math.min(1.15, aggression * diffCfg.overtakeAggression));
  const rawRefLap = options?.referenceLap ?? null;
  const refLap =
    rawRefLap &&
    rawRefLap.sampleCount >= 32 &&
    rawRefLap.lateralOffset.length === rawRefLap.sampleCount &&
    rawRefLap.speedMs.length === rawRefLap.sampleCount &&
    rawRefLap.brake.length === rawRefLap.sampleCount
      ? rawRefLap
      : null;

  const currSample = track.sampleAt(ai.trackT);
  const fx = Math.sin(ai.heading);
  const fz = Math.cos(ai.heading);

  // 1. Anti-stuck & wall-snag recovery: reverse recovery after >2.0s stationary (or >0.9s off-track/pinned),
  //    wall-scrape unhook, plus gentle spline reset if stuck < 8 km/h or >100° wrong-way for >= 2.5s
  const roadAlign = fx * currSample.tx + fz * currSample.tz;
  const isWrongWay = roadAlign < -0.174; // > 100 deg against track tangent
  const isWallWedged =
    ai.wallScrapeIntensity > 0.28 &&
    ai.speedKmh < 20 &&
    Math.abs(ai.lateralOffset) > track.trackHalfWidth * 0.85;
  const isSlowOrBackwards = ai.speedKmh < 8.0 || isWrongWay;
  if (isSlowOrBackwards) {
    ai.aiHardResetTimer += dt;
    if (ai.aiHardResetTimer >= 2.5) {
      const safeLane = Math.max(
        -track.trackHalfWidth * 0.45,
        Math.min(track.trackHalfWidth * 0.45, profile.preferredLane * 0.5),
      );
      const resetX = currSample.x + currSample.rx * safeLane;
      const resetZ = currSample.z + currSample.rz * safeLane;
      const resetY = options?.openWorld
        ? options.openWorld.sampleGround(resetX, resetZ, currSample.y).groundY
        : currSample.y;
      const resetHeading = Math.atan2(currSample.tx, currSample.tz);
      ai.x = resetX;
      ai.z = resetZ;
      ai.y = resetY;
      ai.wheelGroundY[0] = resetY;
      ai.wheelGroundY[1] = resetY;
      ai.wheelGroundY[2] = resetY;
      ai.wheelGroundY[3] = resetY;
      ai.roadPitchRad = 0;
      ai.roadPitchVel = 0;
      ai.roadRollRad = 0;
      ai.roadRollVel = 0;
      ai.bodyPitchRad = 0;
      ai.bodyPitchVel = 0;
      ai.bodyRollRad = 0;
      ai.bodyRollVel = 0;
      ai.heading = resetHeading;
      ai.vx = Math.sin(resetHeading) * 8.0;
      ai.vz = Math.cos(resetHeading) * 8.0;
      ai.vy = 0;
      ai.yawRate = 0;
      ai.lateralOffset = safeLane;
      ai.aiHardResetTimer = 0;
      ai.aiStuckTimer = 0;
      ai.aiRecoveryTimer = 0;
      ai.aiPassSide = 0;
      ai.aiPassHoldTimer = 0;
      ai.aiDefendSide = 0;
      ai.aiDefendTimer = 0;
      ai.aiApexThrottleTimer = 0;
      return { throttle: 0.75, brake: 0, steer: 0, handbrake: false };
    }
  } else {
    ai.aiHardResetTimer = Math.max(0, ai.aiHardResetTimer - dt * 2);
  }

  const isPinned =
    (ai.speedMs < 1.8 && (Math.abs(ai.lateralOffset) > track.trackHalfWidth + 1.5 || roadAlign < 0.25)) ||
    isWallWedged;
  const isStationary = ai.speedMs < 1.8;

  // When reversing (vLong < 0), positive steer rotates nose LEFT (away from +right wall),
  // negative steer rotates nose RIGHT (away from -left wall). Invert if facing backwards.
  const reverseSteerDir = (ai.lateralOffset >= 0 ? 0.85 : -0.85) * (roadAlign >= -0.2 ? 1 : -1);

  if (ai.aiRecoveryTimer > 0) {
    ai.aiRecoveryTimer = Math.max(0, ai.aiRecoveryTimer - dt);
    return {
      throttle: 0,
      brake: 0.85,
      steer: reverseSteerDir,
      handbrake: false,
    };
  }
  if (isPinned || isStationary) {
    ai.aiStuckTimer += isWallWedged && ai.speedMs >= 1.8 ? dt * 0.85 : dt;
    const triggerSec = isPinned ? 0.9 : 2.0;
    if (ai.aiStuckTimer > triggerSec) {
      ai.aiRecoveryTimer = 1.1;
      ai.aiStuckTimer = 0;
      return {
        throttle: 0,
        brake: 0.85,
        steer: reverseSteerDir,
        handbrake: false,
      };
    }
  } else {
    ai.aiStuckTimer = Math.max(0, ai.aiStuckTimer - dt * 2);
  }

  // 2. Speed- & racing-line-curvature-aware Pure Pursuit lookahead + distinct personality racing lines
  const brake12 = track.sampleAt((ai.trackT + 12 / track.totalLength) % 1);
  const entryDist = Math.max(26, Math.min(52, ai.speedMs * 1.05));
  const entry28 = track.sampleAt((ai.trackT + entryDist / track.totalLength) % 1);
  const currAbsK = Math.max(Math.abs(currSample.racingLineCurvature), currSample.racingLineAbsCurvature * 0.90);
  const ahead12AbsK = Math.max(Math.abs(brake12.racingLineCurvature), brake12.racingLineAbsCurvature * 0.90);
  const ahead28AbsK = Math.max(Math.abs(entry28.racingLineCurvature), entry28.racingLineAbsCurvature * 0.90);
  const localCurv = Math.max(currAbsK, ahead12AbsK);
  const rawLookahead = Math.max(8.2, Math.min(30.0, 8.8 + ai.speedMs * 0.28));
  const cornerTighten = 1 / (1 + localCurv * 68);
  const minLookahead = Math.max(6.4, 8.6 - Math.min(2.2, localCurv * 70));
  let lookaheadMeters = Math.max(minLookahead, rawLookahead * cornerTighten);
  const lookT = (ai.trackT + lookaheadMeters / track.totalLength) % 1;
  let targetSample = track.sampleAt(lookT);

  const absLat = Math.abs(ai.lateralOffset);
  const offTrack = ai.surface === 'gravel' || ai.surface === 'grass' || absLat > track.trackHalfWidth;

  // Normal cruising corridor stays cleanly on asphalt; overtaking may briefly use slightly wider asphalt room
  const maxLaneOffset = track.trackHalfWidth * 0.65;
  const overtakeMaxLane = Math.min(track.trackHalfWidth - 1.55, track.trackHalfWidth * 0.76);
  const cornerCurvMax = Math.max(localCurv, Math.abs(targetSample.racingLineCurvature));
  const launchBlend =
    cornerCurvMax >= 0.0055
      ? Math.min(1, ai.speedMs / 10.5)
      : Math.min(1, Math.max(0, (ai.speedMs - 5.0) / 23.0));

  // Keep distinct driver lines on straights and retain a subtle personal lane offset through corners,
  // tapering smoothly in tight hairpins so 5-7 cars don't collapse onto a single-file rail
  const tightHairpinFade = Math.max(0, Math.min(1, (cornerCurvMax - 0.018) / 0.022));
  const styleFade = Math.max(0, Math.min(1, (cornerCurvMax - 0.008) / 0.009));
  const straightSpreadWeight = Math.max(0, 1 - Math.min(1, cornerCurvMax * 78));
  const cornerBaseFloor = (profile.personality === 'smooth' ? 0.28 : 0.22) * (1 - tightHairpinFade * 0.45);
  const laneSpreadWeight = Math.max(cornerBaseFloor, straightSpreadWeight);

  // Multi-harmonic natural human line drift (varies gently around the circuit, scaled by difficulty & driver)
  const humanLineVar =
    (Math.sin(ai.trackT * Math.PI * 6 + seed) * 0.65 +
      Math.sin(ai.trackT * Math.PI * 14 + seed * 1.7) * 0.35) *
    impAmp *
    13 *
    diffCfg.lineNoiseScale *
    laneSpreadWeight;

  // Personality-specific corner geometry:
  // - apex: tight inside apex clipping
  // - latebraker: slightly wider entry before cutting sharply to late apex
  // - smooth: slightly wider, flowing arc only in medium corners (never pushes wide in tight turns)
  const upcomingCurv = entry28.racingLineCurvature;
  const upcomingSign = upcomingCurv > 0.004 ? 1 : upcomingCurv < -0.004 ? -1 : 0;
  const apexSign = targetSample.racingLineCurvature > 0.005 ? 1 : targetSample.racingLineCurvature < -0.005 ? -1 : 0;
  let styleCornerBias = 0;
  if (profile.personality === 'apex') {
    styleCornerBias = apexSign * 0.35 * (1 - styleFade);
  } else if (profile.personality === 'latebraker') {
    const straightApproachFade = Math.max(
      0,
      Math.min(1, (0.0095 - Math.abs(currSample.curvature)) / 0.0045),
    );
    const entryPhase = Math.abs(upcomingCurv) > Math.abs(currSample.racingLineCurvature) + 0.003;
    const outsideEntry = entryPhase ? -upcomingSign * 0.30 * straightApproachFade : 0;
    const insideApex = apexSign * 0.38 * (1 - straightApproachFade);
    styleCornerBias = (outsideEntry + insideApex) * (1 - styleFade);
  } else if (cornerCurvMax < 0.011) {
    styleCornerBias = -apexSign * 0.25 * (1 - styleFade);
  }

  const idealMult =
    profile.personality === 'apex' ? 0.96 : profile.personality === 'latebraker' ? 0.88 : 0.90;
  const prefWeight =
    profile.personality === 'latebraker' ? 1.0 : profile.personality === 'smooth' ? 0.92 : 0.86;
  const turnDirSetup = upcomingSign !== 0 ? upcomingSign : apexSign;
  const isPreCornerOutsideSwing =
    turnDirSetup !== 0 &&
    targetSample.idealLaneOffset * turnDirSetup < -0.15 &&
    Math.abs(currSample.curvature) < 0.010;
  const effectiveIdealOffset =
    targetSample.idealLaneOffset * idealMult * (isPreCornerOutsideSwing ? 0.78 : 1.0);
  const driverBaseLane = (profile.preferredLane * prefWeight + slotTrait.laneBiasM) * laneSpreadWeight;
  const customMaxLane = Math.max(
    maxLaneOffset,
    Math.min(track.trackHalfWidth - 1.35, track.trackHalfWidth * 0.80),
  );
  let baseLine: number;
  if (track.hasCustomIdealLine) {
    const customLatLook = targetSample.idealLaneOffset;
    const customLatAhead = track.sampleAt((lookT + 8.0 / track.totalLength) % 1).idealLaneOffset;
    const customLatSmooth = Math.max(
      -customMaxLane,
      Math.min(customMaxLane, customLatLook * 0.72 + customLatAhead * 0.28),
    );
    baseLine =
      customLatSmooth +
      profile.preferredLane * laneSpreadWeight * 0.14 +
      humanLineVar * 0.22;
  } else if (refLap) {
    // Smooth spatial blend along the recorded player line so steering never zigzags
    const refLatLook = sampleAiRefLateralOffset(refLap, lookT);
    const refLatAhead = sampleAiRefLateralOffset(
      refLap,
      (lookT + 8.0 / track.totalLength) % 1,
    );
    const refLatSmooth = Math.max(
      -maxLaneOffset,
      Math.min(maxLaneOffset, refLatLook * 0.72 + refLatAhead * 0.28),
    );
    baseLine =
      refLatSmooth +
      profile.preferredLane * laneSpreadWeight * 0.25 +
      humanLineVar * 0.35;
  } else {
    baseLine =
      effectiveIdealOffset +
      driverBaseLane +
      styleCornerBias +
      humanLineVar;
  }

  let desiredLane = ai.lateralOffset * (1 - launchBlend) + baseLine * launchBlend;

  // Smooth rejoin when approaching or crossing the outer asphalt edge (no abrupt snapping/spinning)
  if (offTrack || absLat > track.trackHalfWidth * 0.84) {
    const rejoinBlend = offTrack
      ? 0.88
      : Math.min(0.75, (absLat - track.trackHalfWidth * 0.84) / (track.trackHalfWidth * 0.16));
    const safeTarget = track.hasCustomIdealLine
      ? Math.max(-maxLaneOffset * 0.75, Math.min(maxLaneOffset * 0.75, targetSample.idealLaneOffset * 0.7))
      : Math.max(-maxLaneOffset * 0.5, Math.min(maxLaneOffset * 0.5, targetSample.idealLaneOffset * 0.3));
    desiredLane = desiredLane * (1 - rejoinBlend) + safeTarget * rejoinBlend;
  }

  // 3. Multi-car overtaking, active drafting/slingshot, single-move inside defense & side-by-side spatial respect
  const speedProfile = getAiSpeedProfile(track, ai.spec);
  const vBackHere = sampleProfileArray(speedProfile.vBackward, ai.trackT);
  const vBackDraftLook = sampleProfileArray(
    speedProfile.vBackward,
    (ai.trackT + Math.max(60, ai.speedMs * 1.15) / speedProfile.totalLength) % 1,
  );
  const approachingBrakingZone = vBackHere - vBackDraftLook > 3.5;

  ai.aiPassHoldTimer = Math.max(0, ai.aiPassHoldTimer - dt);
  if (ai.aiDefendTimer > 0) {
    ai.aiDefendTimer = Math.max(0, ai.aiDefendTimer - dt);
    if (ai.aiDefendTimer === 0 && ai.aiDefendSide !== 0) {
      ai.aiDefendSide = 0;
      ai.aiDefendTimer = -2.2; // Anti-weave cooldown after completing a single defensive move
    }
  } else if (ai.aiDefendTimer < 0) {
    ai.aiDefendTimer = Math.min(0, ai.aiDefendTimer + dt);
  }
  const inExtremeHairpin = cornerCurvMax > 0.022 || Math.abs(upcomingCurv) > 0.024;
  const draftBonusM = ai.slipstreamFactor > 0.2 ? 6.5 * ai.slipstreamFactor * slotTrait.draftPriority : 0;
  const detectRange = Math.min(
    52,
    Math.max(
      24,
      20 + ai.speedMs * 0.38 + diffCfg.overtakeLookaheadBonusM + effAggression * 6.5 + draftBonusM,
    ),
  );
  const canDraftStraight =
    !offTrack &&
    !isWallWedged &&
    !approachingBrakingZone &&
    cornerCurvMax < 0.0065 &&
    Math.abs(upcomingCurv) < 0.0085 &&
    ai.speedMs >= HANDLING_CONFIG.aero.slipstreamMinSpeedMs &&
    diffCfg.overtakeAggression >= 0.70;

  // Pass 3A: Find the most urgent blocker ahead, best slipstream draft target, nearest rear pursuer & safety cap
  let blocker: VehicleState | null = null;
  let blockerAhead = Infinity;
  let blockerClosing = 0;
  let blockerUrgency = Infinity;
  let draftTarget: VehicleState | null = null;
  let draftTargetDist = Infinity;
  let pursuerBehind: VehicleState | null = null;
  let pursuerBehindDist = Infinity;
  let nearbyPackCount = 0;
  let anyCarAlongside = false;
  let emergencyBrake = 0;
  let trafficSpeedCap = Infinity;
  let hasCloseEvasion = false;

  const trackTx = currSample.tx;
  const trackTz = currSample.tz;
  const effDefenseRange = diffCfg.defenseThresholdM * slotTrait.defenseWillingness;

  for (let i = 0; i < otherCars.length; i++) {
    const other = otherCars[i];
    if (other.id === ai.id) continue;
    const dx = other.x - ai.x;
    const dz = other.z - ai.z;
    const distSq = dx * dx + dz * dz;
    if (distSq > 56 * 56) continue;

    // Ignore cars on an opposite leg of a tight switchback/hairpin (close in XZ but far along track spline)
    let dtTrack = other.trackT - ai.trackT;
    if (dtTrack > 0.5) dtTrack -= 1;
    if (dtTrack < -0.5) dtTrack += 1;
    const splineAhead = dtTrack * track.totalLength;
    if (Math.abs(splineAhead) > 62) continue;

    // Longitudinal distance along track forward (more stable than yaw-affected car forward in corners)
    let ahead = dx * trackTx + dz * trackTz;
    if (Math.abs(splineAhead - ahead) > 22) continue;
    // In >90° hairpins, straight-line projection onto our tangent underestimates distance along the arc
    if (Math.abs(splineAhead) < 28 && cornerCurvMax > 0.022 && splineAhead > 0 && ahead < splineAhead * 0.80) {
      ahead = splineAhead;
    }
    if (ahead >= -20.0 && ahead <= 20.0) {
      nearbyPackCount++;
    }
    const otherSample = track.sampleAt(other.trackT);
    const otherSpeedAlong = other.vx * otherSample.tx + other.vz * otherSample.tz;
    const aiSpeedAlong = ai.vx * trackTx + ai.vz * trackTz;
    const closingSpeed = aiSpeedAlong - otherSpeedAlong; // + means AI is closing in
    const latDiffCurrent = other.lateralOffset - ai.lateralOffset;
    const absLatCurrent = Math.abs(latDiffCurrent);

    if (ahead > -5.6 && ahead < 5.5 && absLatCurrent < 4.2) {
      anyCarAlongside = true;
    }

    // Track nearest fast-closing pursuer strictly behind our rear bumper (for single-move inside defense)
    if (
      effDefenseRange > 0 &&
      ahead <= -5.6 &&
      ahead >= -effDefenseRange &&
      absLatCurrent < 5.5 &&
      -closingSpeed > -1.0
    ) {
      const distBehind = -ahead;
      if (distBehind < pursuerBehindDist) {
        pursuerBehindDist = distBehind;
        pursuerBehind = other;
      }
    }

    if (ahead < -6.0 || ahead > detectRange) continue;

    const latDiffDesired = other.lateralOffset - desiredLane;
    const absLatDesired = Math.abs(latDiffDesired);

    // Slipstream draft target on straights (tuck in between slingshotPullOutDist and 36m before springing out)
    const slingshotPullOutDist = Math.max(
      12.5,
      Math.min(
        25.0,
        11.5 - (slotTrait.draftPriority - 1.0) * 3.0 + Math.max(0, closingSpeed) * 1.15 + ai.slipstreamFactor * 3.0,
      ),
    );
    const ttc = closingSpeed > 0.35 ? Math.max(0.05, (ahead - 5.0) / closingSpeed) : Infinity;

    if (
      canDraftStraight &&
      ahead > slingshotPullOutDist &&
      ahead <= 36.0 &&
      ttc > 2.2 &&
      absLatCurrent < 4.8 &&
      Math.abs(other.lateralOffset) <= maxLaneOffset * 0.90 &&
      closingSpeed > -5.5
    ) {
      if (ahead < draftTargetDist) {
        draftTargetDist = ahead;
        draftTarget = other;
      }
    }

    // Check if this car blocks our current or planned path:
    // On straights while actively building slipstream beyond slingshotPullOutDist (with safe TTC > 2.2s),
    // stay in the tow instead of pulling out early into dirty air; spring out once inside slingshot range!
    const holdInDraft = canDraftStraight && ahead > slingshotPullOutDist && ttc > 2.2;
    const isCatching =
      closingSpeed > -0.35 ||
      (ahead < 10.5 && closingSpeed > -1.6) ||
      ttc < 3.4;
    const launchSafe =
      ai.speedMs > 12.0 ||
      (otherSpeedAlong < 3.5 && ahead < 13.0) ||
      (closingSpeed > 2.4 && absLatCurrent < 2.2 && ahead < 14.0);
    const effPassRange =
      approachingBrakingZone || cornerCurvMax > 0.008
        ? Math.min(detectRange, 16.5 + effAggression * 3.0)
        : Math.min(detectRange, 26.0 + effAggression * 4.5);
    const blockingPath =
      launchSafe &&
      !holdInDraft &&
      ahead >= 1.5 &&
      ahead <= effPassRange &&
      (absLatCurrent < 3.05 ||
        (absLatDesired < 3.05 && Math.abs(other.lateralOffset) < track.trackHalfWidth * 0.72 && absLatCurrent < 4.4)) &&
      isCatching;

    if (blockingPath) {
      const urgency = Math.min(ahead / Math.max(8, ai.speedMs * 0.55), ttc);
      if (urgency < blockerUrgency) {
        blockerUrgency = urgency;
        blocker = other;
        blockerAhead = ahead;
        blockerClosing = closingSpeed;
      }
    }

    // Direct longitudinal safety check for any car currently (or soon) overlapping our lane (< 2.52m)
    if (ahead >= 0.4 && ahead <= 34.0) {
      const otherLatVel = other.vx * currSample.rx + other.vz * currSample.rz;
      const predOtherLat =
        other.lateralOffset + otherLatVel * Math.min(0.42, ahead / Math.max(12, ai.speedMs));
      const effLatCurrent = Math.min(absLatCurrent, Math.abs(predOtherLat - ai.lateralOffset));
      if (effLatCurrent < 2.52) {
        const overlapFactor = 1 - Math.max(0, (effLatCurrent - 1.55) / 0.97);
        const posClosing = Math.max(0, closingSpeed);
        const decelEst = approachingBrakingZone || cornerCurvMax > 0.010 ? 8.4 : 10.2;
        // Physics stopping distance to match the car ahead without rear-ending it
        const brakingStopGap = 5.6 + (posClosing * posClosing) / (2 * decelEst);
        const safeGap = Math.max(
          5.5 +
            posClosing * 0.46 +
            (inExtremeHairpin ? 2.4 : cornerCurvMax > 0.011 ? 1.2 : 0) +
            (approachingBrakingZone ? 1.8 : 0),
          brakingStopGap,
        );

        if (ahead < safeGap && (closingSpeed > -0.5 || ahead < 8.0)) {
          const gapDeficit = safeGap - ahead;
          const capSpeed = Math.max(
            4.0,
            otherSpeedAlong - gapDeficit * (0.48 + 0.45 * overlapFactor),
          );
          if (capSpeed < trafficSpeedCap) trafficSpeedCap = capSpeed;
        }

        const urgentDist = Math.max(12.5, brakingStopGap + 1.8);
        if (ahead < urgentDist && effLatCurrent < 2.34 && (closingSpeed > 0.5 || (ahead < 6.2 && closingSpeed > -1.0) || ahead < 4.5)) {
          const distRisk = 1 - Math.max(0, (ahead - 4.8) / Math.max(4.5, urgentDist - 4.8));
          const speedRisk = Math.max(0, closingSpeed - 0.5) * 0.075;
          const risk = Math.min(1, (distRisk * 0.78 + speedRisk) * (0.45 + 0.55 * overlapFactor));
          if (risk > emergencyBrake) emergencyBrake = risk;
        }
      }
    }
  }

  // Pass 3B: Score left & right overtaking lanes against ALL nearby cars (zero allocations)
  // Never initiate an overtake swerve while already off-track; rejoin asphalt cleanly first
  let activePassManeuver = false;
  if (blocker !== null && !offTrack) {
    const blockerLat = blocker.lateralOffset;
    const blockerLatVel = blocker.vx * currSample.rx + blocker.vz * currSample.rz;
    const minPassClearance = 2.58;
    const targetPassGap = 3.45;
    // On the outside of a medium/fast corner, keep extra asphalt margin so centrifugal drift never runs wide
    const cornerTurnSign =
      Math.abs(targetSample.racingLineCurvature) > 0.0045
        ? Math.sign(targetSample.racingLineCurvature)
        : Math.abs(currSample.racingLineCurvature) > 0.0045
          ? Math.sign(currSample.racingLineCurvature)
          : upcomingSign;
    const approachingCornerCurv = Math.max(cornerCurvMax, Math.abs(upcomingCurv));
    const outsideOvertakeLimit =
      cornerTurnSign !== 0
        ? Math.min(overtakeMaxLane, maxLaneOffset * (0.68 - Math.min(0.30, approachingCornerCurv * 22)))
        : overtakeMaxLane;

    const inChicaneOrHighSpeedEsses =
      (Math.abs(currSample.racingLineAbsCurvature - Math.abs(currSample.racingLineCurvature)) > 0.0018 &&
        ai.speedMs > 38) ||
      (cornerCurvMax > 0.015 &&
        Math.abs(upcomingCurv) > 0.012 &&
        Math.sign(upcomingCurv) !== Math.sign(currSample.racingLineCurvature));

    let bestSide = 0;
    let bestLane = desiredLane;
    let bestScore = -1e9;

    // Keep a committed pass side stable while aiPassHoldTimer is active (prevents pendulum flip-flops in braking zones)
    const lockCurrentSide =
      ai.aiPassSide !== 0 && ai.aiPassHoldTimer > 0 && (approachingBrakingZone || cornerCurvMax > 0.008);

    for (let side = -1; side <= 1; side += 2) {
      if (lockCurrentSide && side !== ai.aiPassSide) continue;
      const sideMinLat = cornerTurnSign === 1 ? -outsideOvertakeLimit : -overtakeMaxLane;
      const sideMaxLat = cornerTurnSign === -1 ? outsideOvertakeLimit : overtakeMaxLane;
      const primaryCand = Math.max(sideMinLat, Math.min(sideMaxLat, blockerLat + side * targetPassGap));

      // Evaluate primary lane; if blocked by a 3rd car farther ahead on a straight, also try a stepped-out 3rd lane
      let candCount = 1;
      let cand0 = primaryCand;
      let cand1 = primaryCand;
      const canTryThirdLane = !approachingBrakingZone && cornerCurvMax < 0.0085;

      if (canTryThirdLane) {
        let firstBlockingThirdLat = NaN;
        let firstBlockingThirdAhead = Infinity;
        for (let j = 0; j < otherCars.length; j++) {
          const third = otherCars[j];
          if (third.id === ai.id || third.id === blocker.id) continue;
          let tDt = third.trackT - ai.trackT;
          if (tDt > 0.5) tDt -= 1;
          if (tDt < -0.5) tDt += 1;
          if (Math.abs(tDt * track.totalLength) > 62) continue;
          const tdx = third.x - ai.x;
          const tdz = third.z - ai.z;
          const tAhead = tdx * trackTx + tdz * trackTz;
          if (tAhead < 4.5 || tAhead > blockerAhead + 18.0) continue;
          if (Math.abs(primaryCand - third.lateralOffset) < 2.65 && tAhead < firstBlockingThirdAhead) {
            firstBlockingThirdAhead = tAhead;
            firstBlockingThirdLat = third.lateralOffset;
          }
        }
        if (Number.isFinite(firstBlockingThirdLat)) {
          const steppedCand = Math.max(sideMinLat, Math.min(sideMaxLat, firstBlockingThirdLat + side * 3.05));
          if (Math.abs(steppedCand - primaryCand) > 0.45 && Math.abs(steppedCand - blockerLat) >= minPassClearance) {
            cand1 = steppedCand;
            candCount = 2;
          }
        }
      }

      for (let ci = 0; ci < candCount; ci++) {
        const candLane = ci === 0 ? cand0 : cand1;
        const isThirdLaneStep = ci === 1;
        const clearanceToBlocker = Math.abs(candLane - blockerLat);
        if (clearanceToBlocker < minPassClearance) continue;
        const reqOtherClear = isThirdLaneStep ? 2.70 : 2.65;

        // Verify candidate lane is clear of ALL other cars along the overtake corridor
        let sideBlocked = false;
        let minOtherClearance = 10.0;
        for (let j = 0; j < otherCars.length; j++) {
          const third = otherCars[j];
          if (third.id === ai.id || third.id === blocker.id) continue;
          let tDt = third.trackT - ai.trackT;
          if (tDt > 0.5) tDt -= 1;
          if (tDt < -0.5) tDt += 1;
          if (Math.abs(tDt * track.totalLength) > 62) continue;
          const tdx = third.x - ai.x;
          const tdz = third.z - ai.z;
          const tAhead = tdx * trackTx + tdz * trackTz;
          if (tAhead < -5.8 || tAhead > blockerAhead + 18.0) continue;
          const tLatClear = Math.abs(candLane - third.lateralOffset);
          if (tLatClear < reqOtherClear) {
            sideBlocked = true;
            break;
          }
          if (tLatClear < minOtherClearance) minOtherClearance = tLatClear;
        }
        if (sideBlocked) continue;

        // Score candidate passing side: edge room, pass hysteresis, corner tactics, smoothness
        const edgeRoom = overtakeMaxLane - Math.abs(candLane);
        let score =
          clearanceToBlocker * 1.4 +
          edgeRoom * 1.15 +
          Math.min(3.5, minOtherClearance) * 0.6 -
          (isThirdLaneStep ? 0.65 : 0);

        // Hysteresis: strongly prefer finishing an already-committed pass side
        if (ai.aiPassSide === side && ai.aiPassHoldTimer > 0) {
          score += 3.2;
        }

        // Minimize lateral travel when close to the blocker (prevents wild cross-track swerves at high speed!)
        const lateralTravel = Math.abs(candLane - ai.lateralOffset);
        score -= lateralTravel * (blockerAhead < 14 ? 0.85 : 0.45);
        // Strongly discourage diving across the entire width of the road (> 5.5m lateral jump) at high speed
        if (lateralTravel > 5.2 && ai.speedMs > 24) {
          score -= (lateralTravel - 5.2) * 1.8;
        }

        // Corner entry tactics: latebraker/aggressive drivers prefer diving inside; avoid outside-edge dives into fast corners
        if (cornerTurnSign !== 0 && approachingCornerCurv > 0.008 && side === -cornerTurnSign) {
          score -= 2.4;
        }
        if (upcomingSign !== 0) {
          const isInside = side === upcomingSign;
          if (profile.personality === 'latebraker' || slotTrait.archetype === 'latebraker' || effAggression >= 0.85) {
            score += isInside ? 1.55 : -0.35;
          } else if (profile.personality === 'smooth' || slotTrait.archetype === 'cornering') {
            score += isInside ? 0.15 : 0.75;
          } else {
            score += isInside ? 0.80 : 0.1;
          }
        }

        // Read blocker's lateral drift: favor the opening gap instead of squeezing into a closing door
        if (side * blockerLatVel > 0.35) {
          score -= Math.min(2.4, side * blockerLatVel * 1.1);
        } else if (side * blockerLatVel < -0.35) {
          score += Math.min(1.4, -side * blockerLatVel * 0.65);
        }

        // Subtle preference for driver's natural lane
        if ((side > 0 && profile.preferredLane > 0.2) || (side < 0 && profile.preferredLane < -0.2)) {
          score += 0.45;
        }

        if (score > bestScore) {
          bestScore = score;
          bestSide = side;
          bestLane = candLane;
        }
      }
    }

    // Even in sharp corners, chicanes, or hard high-speed/downhill braking zones, allow clean evasive shift only if closing fast
    const inSharpCorner = cornerCurvMax > 0.016 || Math.abs(upcomingCurv) > 0.018;
    const isDownhillBrakeZone = approachingBrakingZone && currSample.ty < -0.025 && ai.speedMs > 28;
    const inHighSpeedBrakeZone =
      approachingBrakingZone &&
      ai.speedMs > 30 &&
      (currAbsK > 0.002 || ahead12AbsK > 0.004 || ahead28AbsK > 0.008 || currSample.ty < -0.025);
    const inChicaneEntry = inChicaneOrHighSpeedEsses && (blockerClosing <= 4.0 || blockerAhead >= 12);
    const newOutsidePassBlocked =
      ai.aiPassSide !== bestSide &&
      cornerTurnSign !== 0 &&
      bestSide === -cornerTurnSign &&
      (inSharpCorner ||
        inHighSpeedBrakeZone ||
        isDownhillBrakeZone ||
        ((cornerCurvMax > 0.009 || Math.abs(upcomingCurv) > 0.010) &&
          (blockerAhead > 11.0 || blockerClosing < 3.0)));
    const canCommitPass =
      bestSide !== 0 &&
      !newOutsidePassBlocked &&
      !inChicaneEntry &&
      (!inExtremeHairpin || blockerClosing > 4.5 || blockerAhead < 14) &&
      (!inSharpCorner && !isDownhillBrakeZone
        ? true
        : (ai.aiPassSide === bestSide && (cornerTurnSign === 0 || bestSide === cornerTurnSign)) ||
          (blockerAhead < 12.5 && blockerClosing > 3.5)) &&
      (!inHighSpeedBrakeZone || ai.aiPassSide === bestSide || (blockerAhead < 15.0 && blockerClosing > 4.0));

    if (canCommitPass) {
      if (ai.aiPassSide !== bestSide || ai.aiPassHoldTimer <= 0.25) {
        ai.aiPassSide = bestSide;
      }
      ai.aiPassHoldTimer = Math.max(ai.aiPassHoldTimer, 1.35);
      desiredLane = bestLane;
      activePassManeuver = true;
      if (blockerAhead < 20) hasCloseEvasion = true;

      // Once we are committed to a clean open passing lane and mostly clear laterally,
      // don't needlessly kill speed via trafficSpeedCap!
      const clearanceFromBlockerNow = Math.abs(ai.lateralOffset - blockerLat);
      const fullClearThreshold = approachingBrakingZone || cornerCurvMax > 0.010 ? 2.95 : 2.65;
      if (clearanceFromBlockerNow >= fullClearThreshold) {
        trafficSpeedCap = Infinity;
        emergencyBrake = 0;
      } else if (blockerAhead > 9.0 && Math.abs(bestLane - blockerLat) >= 2.8) {
        // Give the car room to pull out smoothly while closing
        trafficSpeedCap = Math.max(trafficSpeedCap, (blocker.vx * trackTx + blocker.vz * trackTz) + 3.5);
      }
    } else if (
      ai.aiPassSide !== 0 &&
      inSharpCorner &&
      cornerTurnSign !== 0 &&
      ai.aiPassSide === -cornerTurnSign &&
      (!blocker || blockerAhead > 10.5)
    ) {
      // Release an outside-pass hold approaching a sharp corner so the car turns into the apex cleanly
      ai.aiPassHoldTimer = 0;
      ai.aiPassSide = 0;
    }
  }

  if (!activePassManeuver && ai.aiPassHoldTimer <= 0) {
    ai.aiPassSide = 0;
  }

  // Pass 3B-Draft: Active slipstream alignment on straights when closing on a lead car beyond slingshot pull-out range
  let activeDrafting = false;
  if (!activePassManeuver && draftTarget !== null && !anyCarAlongside && !offTrack) {
    const draftBlend = Math.min(0.88, 0.56 * slotTrait.draftPriority * diffCfg.overtakeAggression);
    const clampedTargetLat = Math.max(-maxLaneOffset * 0.90, Math.min(maxLaneOffset * 0.90, draftTarget.lateralOffset));
    desiredLane = desiredLane * (1 - draftBlend) + clampedTargetLat * draftBlend;
    activeDrafting = true;
  }

  // Pass 3B-Defend: Subtle, fair single-move inside-line defense before real high-speed braking zones (no weaving, no chopping)
  let activeDefense = false;
  if (!activePassManeuver && !activeDrafting && !offTrack && !isWallWedged && effDefenseRange > 0 && ai.speedMs > 28) {
    const defLookM = Math.max(38, Math.min(82, ai.speedMs * 1.40));
    const defSample = track.sampleAt((ai.trackT + defLookM / track.totalLength) % 1);
    const defAbsK = Math.max(Math.abs(defSample.racingLineCurvature), defSample.racingLineAbsCurvature * 0.95);
    const defTurnSign =
      defAbsK > 0.008 && defAbsK < 0.032
        ? defSample.racingLineCurvature > 0.008
          ? 1
          : defSample.racingLineCurvature < -0.008
            ? -1
            : 0
        : 0;

    // Commit ONCE per braking approach when a pursuer is closely behind and no car is alongside or densely packed
    if (
      ai.aiDefendSide === 0 &&
      ai.aiDefendTimer === 0 &&
      !anyCarAlongside &&
      nearbyPackCount < 2 &&
      pursuerBehind !== null &&
      defTurnSign !== 0 &&
      cornerCurvMax < 0.014 &&
      currAbsK < 0.006 &&
      brake12.racingLineCurvature * defTurnSign >= -0.002 &&
      entry28.racingLineCurvature * defTurnSign >= -0.002 &&
      Math.abs(defSample.racingLineCurvature) > Math.abs(currSample.racingLineCurvature) + 0.003
    ) {
      ai.aiDefendSide = defTurnSign;
      ai.aiDefendTimer = 2.4;
    }

    if (ai.aiDefendSide !== 0 && ai.aiDefendTimer > 0) {
      const defendLane = Math.max(
        -maxLaneOffset * 0.72,
        Math.min(maxLaneOffset * 0.72, ai.aiDefendSide * Math.min(2.4, track.trackHalfWidth * 0.28)),
      );
      // Safety abort: never chop across a car that got alongside, holds the inside lane, or into an opposite-turn chicane
      let insideOccupied =
        anyCarAlongside ||
        currAbsK > 0.012 ||
        targetSample.racingLineCurvature * ai.aiDefendSide < -0.005;
      if (!insideOccupied) {
        for (let i = 0; i < otherCars.length; i++) {
          const other = otherCars[i];
          if (other.id === ai.id) continue;
          let oDt = other.trackT - ai.trackT;
          if (oDt > 0.5) oDt -= 1;
          if (oDt < -0.5) oDt += 1;
          if (Math.abs(oDt * track.totalLength) > 28) continue;
          const odx = other.x - ai.x;
          const odz = other.z - ai.z;
          const oAhead = odx * trackTx + odz * trackTz;
          if (oAhead > -6.4 && oAhead < 8.0 && Math.abs(other.lateralOffset - defendLane) < 2.95) {
            insideOccupied = true;
            break;
          }
        }
      }
      if (insideOccupied) {
        ai.aiDefendSide = 0;
        ai.aiDefendTimer = -2.2;
      } else {
        desiredLane = defendLane;
        activeDefense = true;
      }
    }
  } else if (ai.aiDefendSide !== 0 && (activePassManeuver || offTrack || isWallWedged)) {
    ai.aiDefendSide = 0;
    ai.aiDefendTimer = -2.2;
  }

  // Pass 3C: Side-by-side spatial respect (track-frame lateral separation, handles 2- or 3-wide cleanly)
  const sideBySideSafeEdge = Math.min(
    overtakeMaxLane,
    track.trackHalfWidth - (cornerCurvMax > 0.011 ? 2.0 : 1.65),
  );
  const cornerTurnSign3C =
    Math.abs(targetSample.racingLineCurvature) > 0.0045
      ? Math.sign(targetSample.racingLineCurvature)
      : Math.abs(currSample.racingLineCurvature) > 0.0045
        ? Math.sign(currSample.racingLineCurvature)
        : upcomingSign;
  const outsideEdgeLimit3C =
    cornerCurvMax > 0.008 && cornerTurnSign3C !== 0
      ? Math.min(sideBySideSafeEdge, maxLaneOffset * 0.80)
      : sideBySideSafeEdge;
  const sideBySideSep = cornerCurvMax > 0.008 ? 3.10 : 2.92;
  let leftWallLat = cornerTurnSign3C > 0 ? -outsideEdgeLimit3C : -sideBySideSafeEdge;
  let rightWallLat = cornerTurnSign3C < 0 ? outsideEdgeLimit3C : sideBySideSafeEdge;
  let hasSideBySide = false;
  let holdingParallelAhead = false;
  for (let i = 0; i < otherCars.length; i++) {
    const other = otherCars[i];
    if (other.id === ai.id) continue;
    let sDt = other.trackT - ai.trackT;
    if (sDt > 0.5) sDt -= 1;
    if (sDt < -0.5) sDt += 1;
    if (Math.abs(sDt * track.totalLength) > 24) continue;
    const dx = other.x - ai.x;
    const dz = other.z - ai.z;
    const ahead = dx * trackTx + dz * trackTz;
    const latDiff = other.lateralOffset - ai.lateralOffset; // + means other is to our right
    if (ahead <= -6.0 && ahead >= -13.5 && Math.abs(latDiff) >= 1.5 && Math.abs(latDiff) < 3.8 && other.speedMs >= ai.speedMs - 4.5) {
      holdingParallelAhead = true;
      if (latDiff > 0) {
        rightWallLat = Math.min(rightWallLat, other.lateralOffset - 2.75);
      } else {
        leftWallLat = Math.max(leftWallLat, other.lateralOffset + 2.75);
      }
      continue;
    }
    if (ahead <= -6.0 || ahead >= 7.2) continue;

    if (Math.abs(latDiff) < 3.8) {
      hasSideBySide = true;
      if (latDiff >= 0) {
        rightWallLat = Math.min(rightWallLat, other.lateralOffset - sideBySideSep);
      } else {
        leftWallLat = Math.max(leftWallLat, other.lateralOffset + sideBySideSep);
      }
    }
  }

  if ((hasSideBySide || holdingParallelAhead) && !offTrack && !isWallWedged && !activePassManeuver) {
    const parallelHoldBlend = hasSideBySide ? 0.76 : 0.62;
    desiredLane = desiredLane * (1 - parallelHoldBlend) + ai.lateralOffset * parallelHoldBlend;
  }

  let outsidePinched = false;
  if (hasSideBySide || holdingParallelAhead) {
    if (leftWallLat <= rightWallLat) {
      desiredLane = Math.max(leftWallLat, Math.min(rightWallLat, desiredLane));
      if (cornerCurvMax > 0.008 && cornerTurnSign3C !== 0) {
        if (cornerTurnSign3C > 0 && desiredLane <= -outsideEdgeLimit3C + 0.15) {
          outsidePinched = true;
        } else if (cornerTurnSign3C < 0 && desiredLane >= outsideEdgeLimit3C - 0.15) {
          outsidePinched = true;
        }
      }
    } else if (cornerCurvMax > 0.008 && cornerTurnSign3C !== 0) {
      // Hold the safe outside edge instead of being pushed outward into the wall
      if (cornerTurnSign3C > 0 && ai.lateralOffset < 0) {
        desiredLane = -outsideEdgeLimit3C;
        outsidePinched = true;
      } else if (cornerTurnSign3C < 0 && ai.lateralOffset > 0) {
        desiredLane = outsideEdgeLimit3C;
        outsidePinched = true;
      } else {
        desiredLane = (leftWallLat + rightWallLat) * 0.5;
      }
    } else {
      // Pinched 3-wide: hold exact center between the two flanking cars
      desiredLane = (leftWallLat + rightWallLat) * 0.5;
    }
  }
  const isPinchedSideBySide =
    hasSideBySide &&
    (leftWallLat > rightWallLat - 0.35 || Math.abs(desiredLane) > sideBySideSafeEdge - 0.25 || outsidePinched);

  const baseCorridor = activePassManeuver || hasSideBySide ? overtakeMaxLane : maxLaneOffset;
  const corridorLimit = track.hasCustomIdealLine ? Math.max(baseCorridor, customMaxLane) : baseCorridor;
  desiredLane = Math.max(-corridorLimit, Math.min(corridorLimit, desiredLane));

  // Wall-scrape unhook steering override: steer away from barrier if grinding edge
  if (isWallWedged) {
    desiredLane = ai.lateralOffset >= 0 ? -maxLaneOffset * 0.35 : maxLaneOffset * 0.35;
  }

  // Smoothly rate-limited lateral lane transition:
  // Fast response for close collision evasion and inward edge-rejoin, calmer tracking for ideal-line swings
  const idealSwing = Math.abs(targetSample.idealLaneOffset - currSample.idealLaneOffset);
  const fastIdealTracking =
    !activePassManeuver && !activeDefense && !hasSideBySide && !holdingParallelAhead && idealSwing > 1.05;
  const returningInward =
    absLat > track.trackHalfWidth * 0.70 && Math.abs(desiredLane) < Math.abs(ai.aiLaneOffset);
  const laneDampRate = fastIdealTracking
    ? 6.4
    : hasCloseEvasion || hasSideBySide || returningInward
      ? 7.8
      : activePassManeuver
        ? 5.8
        : holdingParallelAhead
          ? 3.2
          : activeDefense
            ? 3.8
            : 4.4;
  const laneDamp = 1 - Math.exp(-laneDampRate * dt);
  const rawLaneDelta = (desiredLane - ai.aiLaneOffset) * laneDamp;
  const normalLatRateMs = Math.max(3.8, Math.min(5.6, ai.speedMs * 0.12));
  const maxLatRateMs = fastIdealTracking
    ? Math.max(normalLatRateMs, 5.8)
    : returningInward
      ? 9.2
      : hasCloseEvasion
        ? approachingBrakingZone || cornerCurvMax > 0.008
          ? 5.0
          : 7.4
        : hasSideBySide
          ? 6.2
          : activePassManeuver
            ? approachingBrakingZone || cornerCurvMax > 0.008
              ? 4.6
              : Math.max(5.4, normalLatRateMs)
            : activeDefense
              ? 3.4
              : normalLatRateMs;
  const maxStepDelta = maxLatRateMs * dt;
  const clampedDelta = Math.max(-maxStepDelta, Math.min(maxStepDelta, rawLaneDelta));
  ai.aiLaneOffset += clampedDelta;
  const finalLaneCap = track.hasCustomIdealLine ? Math.max(overtakeMaxLane, customMaxLane) : overtakeMaxLane;
  ai.aiLaneOffset = Math.max(-finalLaneCap, Math.min(finalLaneCap, ai.aiLaneOffset));

  // Smoothly ramp Pure Pursuit lookahead to stay critically damped when off target line,
  // entering downhill braking/corner zones, or executing high-speed evasion (no step cliffs).
  const evasionHighSpeedT = hasCloseEvasion ? Math.max(0, Math.min(1, (ai.speedMs - 24) / 22)) : 0;
  if (hasCloseEvasion && evasionHighSpeedT < 0.5) {
    const dodgeScale = 0.80 + 0.20 * (evasionHighSpeedT * 2);
    lookaheadMeters = Math.max(6.4, lookaheadMeters * dodgeScale);
    targetSample = track.sampleAt((ai.trackT + lookaheadMeters / track.totalLength) % 1);
  }
  const laneInterceptErr = Math.abs(ai.lateralOffset - ai.aiLaneOffset);
  const errDampT =
    !offTrack && ai.speedMs > 18 ? Math.max(0, Math.min(1, (laneInterceptErr - 0.90) / 1.60)) : 0;
  const downhillT =
    !offTrack && ai.speedMs > 28 && (approachingBrakingZone || localCurv > 0.005)
      ? Math.max(0, Math.min(1, (-currSample.ty - 0.020) / 0.035))
      : 0;
  const dampStrength = Math.max(errDampT, downhillT * 0.85, evasionHighSpeedT * 0.65);
  if (dampStrength > 0.001) {
    const dampTargetM = Math.min(
      28.0,
      Math.max(lookaheadMeters + 5.5 * errDampT + 3.0 * downhillT, ai.speedMs * 0.42),
    );
    const blendedLookM = lookaheadMeters + (dampTargetM - lookaheadMeters) * dampStrength;
    if (blendedLookM > lookaheadMeters) {
      lookaheadMeters = blendedLookM;
      targetSample = track.sampleAt((ai.trackT + lookaheadMeters / track.totalLength) % 1);
    }
  }

  const tx = targetSample.x + targetSample.rx * ai.aiLaneOffset;
  const tz = targetSample.z + targetSample.rz * ai.aiLaneOffset;
  const targetDist = Math.max(6, Math.hypot(tx - ai.x, tz - ai.z));
  const toTargetAngle = Math.atan2(tx - ai.x, tz - ai.z);
  const forwardSpeedPre = ai.vx * fx + ai.vz * fz;
  let refHeading = ai.heading;
  if (!offTrack && forwardSpeedPre > 8.0) {
    const velHeading = Math.atan2(ai.vx, ai.vz);
    const bodySlipRad = wrapAngle(velHeading - ai.heading);
    const slipComp = Math.max(-0.035, Math.min(0.035, bodySlipRad * 0.25));
    refHeading = wrapAngle(ai.heading + slipComp);
  }
  const headingErr = wrapAngle(toTargetAngle - refHeading);

  // Bicycle-model Pure Pursuit + racing-line curvature feedforward + overshoot-only yaw-rate D-damping
  const ppCurvature = (2 * Math.sin(-headingErr)) / targetDist;
  const canUseFeedforward = !offTrack && !hasCloseEvasion && Math.abs(headingErr) < 0.36;
  const ffCurvature = currSample.racingLineCurvature * 0.50 + targetSample.racingLineCurvature * 0.50;
  const baseCurv = canUseFeedforward ? ppCurvature * 0.78 + ffCurvature * 0.22 : ppCurvature;
  const actualYawCurv = ai.speedMs > 12 ? -ai.yawRate / ai.speedMs : 0;
  const yawOvershoot =
    canUseFeedforward &&
    ai.speedMs > 16 &&
    laneInterceptErr < 1.8 &&
    Math.sign(actualYawCurv) === Math.sign(baseCurv) &&
    Math.abs(actualYawCurv) > Math.abs(baseCurv)
      ? actualYawCurv - baseCurv
      : 0;
  const yawDampCurv = Math.max(-0.004, Math.min(0.004, yawOvershoot * 0.16));
  let desiredCurvature = baseCurv - yawDampCurv;
  // Guard against brief opposite-sign steering jerks inside a steady same-sign corner when
  // on asphalt, not dodging/defending, not in genuine oversteer (>= 0.20 rad), and not cutting deep inside
  if (
    canUseFeedforward &&
    !activePassManeuver &&
    !hasSideBySide &&
    !activeDefense &&
    ai.aiPassHoldTimer <= 0 &&
    laneInterceptErr < 1.5 &&
    absLat < track.trackHalfWidth * 0.62 &&
    Math.abs(ai.rearSlipAngleRad) < 0.16 &&
    currSample.racingLineCurvature * targetSample.racingLineCurvature > 0.00010
  ) {
    const turnDir = Math.sign(ffCurvature);
    const insideCutM = (ai.lateralOffset - ai.aiLaneOffset) * turnDir;
    if (turnDir !== 0 && desiredCurvature * turnDir < 0 && insideCutM < 0.65) {
      desiredCurvature *= 0.28;
    }
  }
  const muBase = ai.spec.tireGripPeak * HANDLING_CONFIG.tires.globalGripScale;
  // Match vehicle's ESC + Pacejka front-vs-rear slip gradient across all speeds without 2x hairpin over-steering
  const understeerGrad = (HANDLING_CONFIG.assists.escUndersteerGrad + 0.0022) * (1.68 / Math.max(1.2, ai.spec.tireGripPeak));
  const effWheelbase = ai.spec.wheelbaseM * 1.10 + understeerGrad * ai.speedMs * ai.speedMs;
  const desiredWheelAngle = Math.atan(effWheelbase * desiredCurvature);
  const maxLock = Math.max(0.045, computeMaxSteerAngle(ai.spec, ai.speedMs));
  const rawSteerNorm = Math.max(-1, Math.min(1, desiredWheelAngle / maxLock));
  // Invert keyboard progressive shaping so AI receives the exact wheel angle requested
  const progExp = 1 + HANDLING_CONFIG.steering.highSpeedCurveExp * Math.min(1, ai.speedMs / 55);
  const steer = Math.sign(rawSteerNorm) * Math.pow(Math.abs(rawSteerNorm), 1 / progExp);

  // 4. Precomputed Assetto-Corsa-style forward-backward physics speed profile (O(1) lookup, zero allocations)
  const aeroDownforcePerSpeedSq =
    (0.5 *
      HANDLING_CONFIG.aero.airDensity *
      (ai.spec.downforceCoeff ?? 0.35) *
      HANDLING_CONFIG.aero.downforceScale *
      ai.spec.frontalAreaM2) /
    (ai.spec.massKg * GRAVITY);

  // Instantaneous Kamm-circle state for live trail-braking pedal modulation in Section 5
  const currAeroBoost = 1 + Math.min(0.65, aeroDownforcePerSpeedSq * ai.speedMs * ai.speedMs * 0.80);
  const currGripAccel = muBase * GRAVITY * currAeroBoost;
  const currLatDemand = ai.speedMs * ai.speedMs * Math.max(currAbsK, ahead12AbsK * 0.75);
  const kammLatFrac = Math.min(0.86, currLatDemand / Math.max(8.0, currGripAccel));
  const kammBrakeScale = Math.sqrt(Math.max(0.28, 1 - kammLatFrac * kammLatFrac));

  // Single honest profile-utilization scaling across Easy / Medium / Pro + deterministic slot personality offsets (zero rubberbanding)
  const humanPaceVar = Math.sin(ai.trackT * Math.PI * 6 + seed) * impAmp * diffCfg.lineNoiseScale;
  const personalityCornerBonus =
    profile.personality === 'smooth' && localCurv > 0.004 && localCurv < 0.012
      ? 1.012
      : profile.personality === 'apex' && localCurv >= 0.009 && localCurv < 0.024
        ? 1.010
        : 1.0;
  const straightWeight =
    Math.abs(steer) < 0.45
      ? Math.max(0, Math.min(1, (0.0055 - localCurv) / 0.0035)) * (1 - Math.abs(steer) / 0.45)
      : 0;
  const cornerWeight = Math.max(0, Math.min(1, (localCurv - 0.005) / 0.006));
  const slotPaceBonus =
    1 +
    slotTrait.straightPaceOffset * straightWeight +
    slotTrait.cornerPaceOffset * cornerWeight;
  const effUtil = Math.max(
    0.50,
    Math.min(
      Math.min(0.990, diffCfg.profileUtilization + 0.012),
      diffCfg.profileUtilization * profile.paceFactor * personalityCornerBonus * slotPaceBonus * (1 + humanPaceVar * 0.32),
    ),
  );

  // When forced off the optimal racing line (e.g. overtaking/side-by-side outside), tighten speed
  // proportionally to sqrt(racingLineK / centerlineK) and smoothly add braking lead so the car never washes wide.
  const nominalLaneCurr = track.hasCustomIdealLine
    ? currSample.idealLaneOffset
    : refLap
      ? Math.max(-maxLaneOffset, Math.min(maxLaneOffset, sampleAiRefLateralOffset(refLap, ai.trackT)))
      : currSample.idealLaneOffset;
  const offIdealDist = Math.max(
    Math.abs(ai.lateralOffset - nominalLaneCurr),
    Math.abs(ai.aiLaneOffset - nominalLaneCurr) * 0.85,
  );
  const recentDefenseBlend =
    ai.aiDefendSide !== 0
      ? 0.88
      : ai.aiDefendTimer < -0.6
        ? Math.min(0.85, (-ai.aiDefendTimer - 0.6) / 1.6)
        : 0;
  const passCarryBlend =
    activePassManeuver || hasSideBySide
      ? 0.78
      : holdingParallelAhead
        ? 0.55
        : ai.aiPassHoldTimer > 0
          ? Math.min(0.70, ai.aiPassHoldTimer * 0.55)
          : 0;
  const offIdealBlend = Math.max(
    Math.max(0, Math.min(1, (offIdealDist - 1.35) / 2.1)),
    recentDefenseBlend,
    passCarryBlend,
  );
  const useAheadOffLine =
    activePassManeuver || hasSideBySide || offIdealBlend > 0.25 || recentDefenseBlend > 0;
  const centerLocalK = Math.max(
    Math.abs(currSample.curvature),
    Math.abs(brake12.curvature) * 0.95,
    useAheadOffLine ? Math.abs(entry28.curvature) * 0.92 : 0,
  );
  const rlLocalK = Math.max(
    currAbsK,
    ahead12AbsK * 0.95,
    useAheadOffLine ? ahead28AbsK * 0.92 : 0,
  );
  let offLineScale = 1.0;
  if (offIdealBlend > 0 && centerLocalK > rlLocalK + 0.0015 && rlLocalK > 0.002) {
    const ratio = Math.sqrt(rlLocalK / centerLocalK);
    offLineScale = 1 - offIdealBlend * (1 - ratio);
  }
  if (hasSideBySide && (cornerCurvMax > 0.0065 || approachingBrakingZone)) {
    const sideBySideSpeedTrim =
      (1 - Math.min(0.085, Math.max(0, cornerCurvMax - 0.0055) * 4.5)) *
      (outsidePinched ? 0.90 : isPinchedSideBySide ? 0.95 : 1.0);
    offLineScale *= sideBySideSpeedTrim;
  }

  // Exact braking-point actuation lead (just 1-2 physics steps of travel on Pro + personality brakeBiasM + difficulty margin)
  const smoothOutsideBlend = Math.max(
    0,
    Math.min(1, (absLat - track.trackHalfWidth * 0.56) / Math.max(1.2, track.trackHalfWidth * 0.24)),
  );
  const sideBySideBrakeLeadM =
    hasSideBySide && (cornerCurvMax > 0.0065 || approachingBrakingZone)
      ? isPinchedSideBySide
        ? 5.0
        : 3.5
      : 0;
  const offLineBrakeLeadM =
    (offIdealBlend > 0 && offLineScale < 0.97 ? offIdealBlend * 7.5 : 0) +
    smoothOutsideBlend * offIdealBlend * 4.5 +
    sideBySideBrakeLeadM;
  const slipstreamBrakeLeadM =
    (approachingBrakingZone || localCurv > 0.006) && ai.slipstreamFactor > 0.05
      ? ai.slipstreamFactor * (3.0 + (ai.spec.downforceCoeff ?? 0.35) * 4.2)
      : 0;
  const downhillBrakeLeadM =
    currSample.ty < -0.04 && approachingBrakingZone
      ? Math.min(4.5, (-currSample.ty - 0.04) * 48) *
        Math.max(0.7, Math.min(1.45, ai.spec.massKg / 1220 - (ai.spec.downforceCoeff ?? 0.35) * 0.30))
      : 0;
  const brakeLeadM = Math.max(
    0.8,
    Math.min(
      22.0,
      1.0 +
        ai.speedMs * 0.024 +
        diffCfg.brakeLeadExtraM +
        brakeBiasM * 0.30 +
        offLineBrakeLeadM +
        slipstreamBrakeLeadM +
        downhillBrakeLeadM,
    ),
  );
  const tBrakeLook = (ai.trackT + brakeLeadM / speedProfile.totalLength) % 1;
  const vBackCurr = sampleProfileArray(speedProfile.vBackward, ai.trackT);
  const vBackAhead = sampleProfileArray(speedProfile.vBackward, tBrakeLook);
  const vProfCurr = sampleProfileArray(speedProfile.vProfile, ai.trackT);

  // Detect corner exit once car is on its line and racing-line curvature is opening up
  const offTargetLine = Math.abs(ai.lateralOffset - ai.aiLaneOffset);
  // Trim corner speed proportionally if still settling back onto the intended lane inside a real corner
  const settleSpeedTrim =
    !offTrack && localCurv > 0.008 && offTargetLine > 1.65 && ai.speedMs > 14
      ? Math.max(0.84, 1 - (offTargetLine - 1.65) * 0.055)
      : 1.0;
  const dirtyAirScale =
    ai.slipstreamFactor > 0.08 && localCurv > 0.006
      ? 1 - ai.slipstreamFactor * 0.035 * Math.min(1.5, ai.spec.downforceCoeff ?? 0.35)
      : 1.0;
  const isExitingCorner =
    currAbsK > 0.0055 &&
    ahead12AbsK < currAbsK * 0.86 &&
    ahead28AbsK < currAbsK * 0.76 &&
    offTargetLine < 1.5;

  const vBackRaw = Math.min(vBackCurr, vBackAhead) * offLineScale * settleSpeedTrim * dirtyAirScale;
  const vProfRaw = vProfCurr * offLineScale * settleSpeedTrim * dirtyAirScale;
  const tSlopeLook = (ai.trackT + Math.max(10.0, speedProfile.ds * 1.2) / speedProfile.totalLength) % 1;
  const vBackSlopeDrop = vBackCurr - sampleProfileArray(speedProfile.vBackward, tSlopeLook);

  const surfaceSpeedMult = offTrack ? 0.56 : 1.0;
  // Relative-to-track-width edge trim: only trims if genuinely washing outward off the intended line near track edge
  const edgeThreshold = track.trackHalfWidth * 0.62;
  const latVelSigned = ai.vx * currSample.rx + ai.vz * currSample.rz;
  const latVelOutward = latVelSigned * Math.sign(ai.lateralOffset);
  const latVelAwayFromLine = latVelSigned * Math.sign(ai.lateralOffset - ai.aiLaneOffset);
  const pinnedNearEdgeInCorner = absLat > track.trackHalfWidth * 0.72 && offTargetLine > 1.6 && localCurv > 0.010;
  const washingWide =
    (absLat > edgeThreshold &&
      offTargetLine > 0.70 &&
      (latVelOutward > 0.40 || (Math.abs(steer) > 0.65 && latVelOutward > 0.15))) ||
    pinnedNearEdgeInCorner;
  const wideLineTrim = washingWide
    ? Math.max(
        0.54,
        1 - (Math.max(0, absLat - edgeThreshold * 0.87) / Math.max(1.4, track.trackHalfWidth * 0.36)) * 0.44,
      )
    : 1.0;

  // Real-driver understeer recovery: inside a corner, if steering is near full lock and the car is
  // washing outward off its intended line, lift to restore front-axle bite
  let understeerTrim = 1.0;
  const edgeUndersteer =
    absLat > track.trackHalfWidth * 0.44 && offTargetLine > 1.0 && latVelOutward > 0.45;
  const severeLineWash = offTargetLine > 1.65 && latVelAwayFromLine > 0.75;
  if (localCurv > 0.006 && Math.abs(steer) > 0.86 && ai.speedMs > 13 && (edgeUndersteer || severeLineWash)) {
    const washRate = severeLineWash ? Math.max(latVelOutward, latVelAwayFromLine) : latVelOutward;
    understeerTrim = Math.max(0.70, 1 - Math.min(0.30, (washRate - 0.45) * 0.12));
  }

  const safetyMult = surfaceSpeedMult * wideLineTrim * understeerTrim;

  // Braking & acceleration targets:
  // If a recorded player reference lap is present, track its scaled speed curve (e.g. Easy 0.92 / Medium 0.98 / Pro 1.03)
  // while strictly capping against the true two-pass physics envelope so AI never flies off-track.
  let vBrakeTarget: number;
  let vAccelTarget: number;
  let refSpeedSlopeDrop = 0;
  let refBrakeAhead = 0;
  if (refLap) {
    const refScale = Math.max(
      0.5,
      Math.min(1.25, options?.referenceLapSpeedScale ?? diffCfg.referenceLapSpeedScale),
    );
    const refSpeedCurr = sampleAiRefSpeedMs(refLap, ai.trackT);
    const refSpeedAhead = sampleAiRefSpeedMs(refLap, tBrakeLook);
    const refSpeedSlopeAhead = sampleAiRefSpeedMs(refLap, tSlopeLook);
    refSpeedSlopeDrop = refSpeedCurr - refSpeedSlopeAhead;
    refBrakeAhead = sampleAiRefBrake(refLap, tBrakeLook);
    const refPaceMult = refScale * profile.paceFactor * offLineScale;
    const physBrakeCeiling = vBackRaw * 0.985 * safetyMult;
    const refBrakeDesired = Math.max(4.0, Math.min(refSpeedCurr, refSpeedAhead) * refPaceMult) * safetyMult;
    const refAccelDesired = Math.max(4.0, refSpeedCurr * refPaceMult) * safetyMult;
    vBrakeTarget = Math.min(refBrakeDesired, physBrakeCeiling);
    vAccelTarget = Math.min(vBrakeTarget, refAccelDesired);
  } else {
    // Braking envelope target (exact physical ceiling for upcoming corner/apex, plus traffic cap)
    vBrakeTarget = vBackRaw * effUtil * safetyMult;

    // Acceleration target: Pro runs full throttle (including slipstream) right up to the exact braking envelope,
    // while Medium/Easy smoothly follow their scaled forward-backward profile without phantom straight-line braking.
    vAccelTarget =
      diffCfg.profileUtilization >= 0.98
        ? vBrakeTarget
        : Math.min(vBrakeTarget, vProfRaw * effUtil * safetyMult);
  }

  const trafficCapped = trafficSpeedCap < vBrakeTarget;
  if (trafficCapped) {
    vBrakeTarget = trafficSpeedCap;
  }
  if (trafficSpeedCap < vAccelTarget) {
    vAccelTarget = trafficSpeedCap;
  }

  // 5. Crisp zero-chatter throttle / coast / Kamm-aware threshold-brake controller
  let throttle = 0;
  let brake = 0;
  const brakeOverspeed = ai.speedMs - vBrakeTarget;
  const accelDeficit = vAccelTarget - ai.speedMs;
  const inBrakingZone =
    (vBackSlopeDrop > 0.65 || (refLap !== null && (refSpeedSlopeDrop > 0.65 || refBrakeAhead > 0.25))) &&
    ai.speedMs > vBrakeTarget - 0.8;
  const urgentSlowdown = inBrakingZone || trafficCapped || washingWide || offTrack;
  const brakeDeadband = urgentSlowdown ? 0.10 : 0.68;

  if (brakeOverspeed > brakeDeadband) {
    ai.aiApexThrottleTimer = 0;
    // Smooth C0-continuous progressive threshold braking right at the exact braking point
    const overspeed = brakeOverspeed - brakeDeadband;
    brake = Math.min(1, overspeed * (inBrakingZone ? 1.15 : 0.88));
    // Kamm-circle trail-braking guard: modulate brake under high lateral G in fast sweepers so rear axle never snaps loose
    // (ABS already protects lower-speed tight corners via steering-aware rearAbsSteerReduce)
    if (ai.speedMs > 36 && kammLatFrac > 0.60 && absLat < track.trackHalfWidth * 0.70) {
      const kammBrakeCap = Math.max(0.48, kammBrakeScale * 1.12);
      if (brake > kammBrakeCap && brakeOverspeed < 6.5) {
        brake = kammBrakeCap;
      }
    }
    // Stabilize rear axle if high rear slip builds up during aggressive trail-braking on asphalt
    const absRearSlipBrake = Math.abs(ai.rearSlipAngleRad);
    if (!offTrack && absRearSlipBrake > 0.135 && Math.abs(steer) > 0.45) {
      const slipTrimCap = washingWide ? 0.25 : 0.42;
      const slipTrim = Math.min(slipTrimCap, (absRearSlipBrake - 0.135) * 2.5);
      brake *= 1 - slipTrim;
    }
    if (Math.abs(steer) > 0.62 && brakeOverspeed < 2.6 && absLat < track.trackHalfWidth * 0.64) {
      const steerFrac = Math.min(1, (Math.abs(steer) - 0.62) / 0.38);
      brake *= 1 - 0.22 * steerFrac;
    } else if (washingWide && Math.abs(steer) > 0.78 && !offTrack) {
      // Preserve front lateral grip while decelerating back from outer asphalt edge
      brake = Math.min(brake, 0.72);
    }
  } else if (accelDeficit > 0.08) {
    // Crisp throttle application tracking the precomputed forward-backward profile (no double-throttling)
    throttle = Math.min(1.0, 0.60 + (accelDeficit - 0.08) * 0.44);
    // Realistic human corner-exit throttle reaction time per difficulty & driver archetype (0s on Pro)
    const effApexDelay = diffCfg.apexThrottleDelaySec * slotTrait.apexDelayMult;
    if (localCurv > 0.011 && !isExitingCorner) {
      ai.aiApexThrottleTimer = 0;
    } else if (effApexDelay > 0.005) {
      ai.aiApexThrottleTimer = Math.min(effApexDelay, ai.aiApexThrottleTimer + dt);
      if (ai.aiApexThrottleTimer < effApexDelay) {
        const rampT = ai.aiApexThrottleTimer / effApexDelay;
        throttle *= 0.58 + 0.42 * rampT;
      }
    }
    // Subtle AWD front-axle Kamm protection at deep steering lock
    if (ai.spec.drivetrain === 'AWD' && !isExitingCorner && Math.abs(steer) > 0.72) {
      const steerFrac = Math.min(1, (Math.abs(steer) - 0.72) / 0.28);
      throttle *= 1 - 0.14 * steerFrac;
    }
    // Rear-slip guard (trim throttle earlier as rear slip builds up past 0.135 rad)
    const absRearSlip = Math.abs(ai.rearSlipAngleRad);
    if (absRearSlip > 0.135) {
      throttle *= Math.max(0.38, 1 - (absRearSlip - 0.135) * 6.5);
    }
    // Cut throttle immediately if plowing wide at full lock inside a corner
    if (severeLineWash && offTargetLine > 2.15 && Math.abs(steer) > 0.88) {
      throttle = 0;
    } else if (!isExitingCorner && Math.abs(steer) > 0.88 && localCurv > 0.015) {
      // Prevent mid-corner full-throttle front-axle unload while already near steering limit
      throttle *= 0.80;
    }
  } else if (accelDeficit >= -0.60) {
    if (localCurv > 0.011 && !isExitingCorner) {
      ai.aiApexThrottleTimer = 0;
    }
    // Smooth apex-hold maintenance throttle band (zero brake chatter mid-corner or on straights)
    const coastT = (accelDeficit + 0.60) / 0.68; // 0 at -0.60, 1 at +0.08
    throttle = coastT * 0.60;
    brake = 0;
  }

  if (isWallWedged) {
    throttle = Math.min(throttle, 0.35);
  }

  brake = Math.max(brake, emergencyBrake);
  if (emergencyBrake > 0.22) {
    throttle = 0;
  }

  const forwardSpeedMs = ai.vx * fx + ai.vz * fz;
  if (brake > 0) {
    // Never hold brake at/near standstill during normal driving — auto-transmission would shift into reverse!
    const brakeForwardFade = Math.max(0, Math.min(1, (forwardSpeedMs - 0.8) / 1.8));
    brake *= brakeForwardFade;
  }
  if (forwardSpeedMs < -0.4 && ai.aiRecoveryTimer <= 0) {
    brake = 0;
    throttle = Math.max(throttle, 0.35);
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
