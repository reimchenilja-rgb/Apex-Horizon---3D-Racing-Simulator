export type DrivetrainType = 'AWD' | 'RWD';

export type CarBodyStyle = 'supercar' | 'gt' | 'drift';

export type CarModelKey =
  | 'ferrari'
  | 'lamborghini'
  | 'supra'
  | 'porsche'
  | 'porsche992'
  | 'mustang24'
  | 'mustang'
  | 'bmw'
  | 'corvette'
  | 'bmwm4'
  | 'rb22'
  | 'apex1000';

export interface CarSpec {
  id: string;
  modelKey: CarModelKey;
  name: string;
  subtitle: string;
  engineLabel: string;
  classTag: string;
  drivetrain: DrivetrainType;
  bodyStyle: CarBodyStyle;
  primaryColor: string;
  accentColor: string;
  caliperColor: string;
  rimColor: string;
  // Physical specs
  massKg: number;
  wheelbaseM: number;
  trackWidthM: number;
  cgHeightM: number;
  frontWeightBias: number; // 0.42 - 0.54
  aeroFrontBias: number; // Front share of aerodynamic downforce (0..1)
  wheelRadiusM: number;
  // Engine & transmission
  idleRpm: number;
  redlineRpm: number;
  maxRpm: number;
  peakTorqueNm: number;
  peakTorqueRpm: number;
  horsepowerPs: number;
  topSpeedKmh: number;
  zeroToHundredSec: number;
  gearRatios: readonly number[]; // 1st..6th
  reverseRatio: number;
  finalDrive: number;
  shiftTimeSec: number;
  // Aerodynamics & braking
  dragCoeff: number;
  frontalAreaM2: number;
  downforceCoeff: number;
  maxBrakeForceN: number;
  brakeBiasFront: number;
  // Tires (Pacejka Magic Formula simplified)
  tireGripPeak: number; // mu_peak
  tireStiffnessB: number; // Pacejka B
  tireShapeC: number; // Pacejka C
  tireCurvatureE: number; // Pacejka E
  rearGripBias: number; // >1 understeer, <1 oversteer/drift friendly
  maxSteerAngleRad: number;
  // Suspension visual kinematics
  pitchStiffness: number;
  rollStiffness: number;
  // UI rating bars (0-100)
  stats: {
    speed: number;
    handling: number;
    drift: number;
  };
}

export const CAR_SPECS: readonly CarSpec[] = [
  {
    id: 'ferrari-296-gt3',
    modelKey: 'ferrari',
    name: 'FERRARI 296 GT3',
    subtitle: 'V6 Biturbo GT3 · Hoher Abtrieb',
    engineLabel: 'V6 TWIN-TURBO',
    classTag: 'GT3 · 910',
    drivetrain: 'RWD',
    bodyStyle: 'supercar',
    primaryColor: '#c80e1c',
    accentColor: '#181c24',
    caliperColor: '#f5b82e',
    rimColor: '#c8d0dc',
    massKg: 1360,
    wheelbaseM: 2.74,
    trackWidthM: 1.88,
    cgHeightM: 0.45,
    frontWeightBias: 0.42,
    aeroFrontBias: 0.43,
    wheelRadiusM: 0.35,
    idleRpm: 1050,
    redlineRpm: 8000,
    maxRpm: 8500,
    peakTorqueNm: 680,
    peakTorqueRpm: 5400,
    horsepowerPs: 640,
    topSpeedKmh: 322,
    zeroToHundredSec: 2.3,
    gearRatios: [3.28, 2.24, 1.66, 1.30, 1.05, 0.86],
    reverseRatio: -3.1,
    finalDrive: 3.72,
    shiftTimeSec: 0.08,
    dragCoeff: 0.31,
    frontalAreaM2: 2.08,
    downforceCoeff: 0.72,
    maxBrakeForceN: 24500,
    brakeBiasFront: 0.62,
    tireGripPeak: 1.68,
    tireStiffnessB: 10.8,
    tireShapeC: 1.45,
    tireCurvatureE: 0.35,
    rearGripBias: 1.12,
    maxSteerAngleRad: 0.68,
    pitchStiffness: 0.011,
    rollStiffness: 0.016,
    stats: { speed: 94, handling: 92, drift: 70 },
  },
  {
    id: 'lamborghini-huracan',
    modelKey: 'lamborghini',
    name: 'LAMBORGHINI HURACÁN',
    subtitle: 'V10 Super Trofeo · Präzises Einlenken',
    engineLabel: 'V10 NAT. ASP.',
    classTag: 'GT3 · 895',
    drivetrain: 'RWD',
    bodyStyle: 'gt',
    primaryColor: '#f0b600',
    accentColor: '#151820',
    caliperColor: '#e53935',
    rimColor: '#252a34',
    massKg: 1340,
    wheelbaseM: 2.48,
    trackWidthM: 1.84,
    cgHeightM: 0.44,
    frontWeightBias: 0.43,
    aeroFrontBias: 0.41,
    wheelRadiusM: 0.34,
    idleRpm: 1100,
    redlineRpm: 8600,
    maxRpm: 9000,
    peakTorqueNm: 540,
    peakTorqueRpm: 6300,
    horsepowerPs: 525,
    topSpeedKmh: 304,
    zeroToHundredSec: 2.6,
    gearRatios: [3.42, 2.34, 1.74, 1.36, 1.10, 0.90],
    reverseRatio: -3.2,
    finalDrive: 3.85,
    shiftTimeSec: 0.09,
    dragCoeff: 0.32,
    frontalAreaM2: 2.02,
    downforceCoeff: 0.72,
    maxBrakeForceN: 23800,
    brakeBiasFront: 0.60,
    tireGripPeak: 1.56,
    tireStiffnessB: 11.4,
    tireShapeC: 1.48,
    tireCurvatureE: 0.32,
    rearGripBias: 1.07,
    maxSteerAngleRad: 0.70,
    pitchStiffness: 0.010,
    rollStiffness: 0.014,
    stats: { speed: 88, handling: 96, drift: 82 },
  },
  {
    id: 'toyota-supra-gt300',
    modelKey: 'supra',
    name: 'TOYOTA GR SUPRA GT300',
    subtitle: 'RWD GT300 · Agiler Grenzbereich',
    engineLabel: '5.4L V8 GT300',
    classTag: 'GT300 · 845',
    drivetrain: 'RWD',
    bodyStyle: 'drift',
    primaryColor: '#f2f5fa',
    accentColor: '#14181f',
    caliperColor: '#ff6d00',
    rimColor: '#b89458',
    massKg: 1260,
    wheelbaseM: 2.58,
    trackWidthM: 1.78,
    cgHeightM: 0.47,
    frontWeightBias: 0.52,
    aeroFrontBias: 0.45,
    wheelRadiusM: 0.33,
    idleRpm: 950,
    redlineRpm: 7600,
    maxRpm: 8100,
    peakTorqueNm: 560,
    peakTorqueRpm: 4600,
    horsepowerPs: 460,
    topSpeedKmh: 290,
    zeroToHundredSec: 3.4,
    gearRatios: [3.35, 2.20, 1.60, 1.24, 0.98, 0.80],
    reverseRatio: -3.15,
    finalDrive: 3.92,
    shiftTimeSec: 0.11,
    dragCoeff: 0.33,
    frontalAreaM2: 1.98,
    downforceCoeff: 0.38,
    maxBrakeForceN: 20500,
    brakeBiasFront: 0.63,
    tireGripPeak: 1.40,
    tireStiffnessB: 9.8,
    tireShapeC: 1.40,
    tireCurvatureE: 0.48,
    rearGripBias: 0.98,
    maxSteerAngleRad: 0.74,
    pitchStiffness: 0.014,
    rollStiffness: 0.020,
    stats: { speed: 82, handling: 84, drift: 98 },
  },
  {
    id: 'porsche-mission-x',
    modelKey: 'porsche',
    name: 'PORSCHE MISSION X',
    subtitle: 'AWD Hyper-Concept · Maximaler Grip',
    engineLabel: 'DUAL ELECTRIC',
    classTag: 'HYP · 940',
    drivetrain: 'AWD',
    bodyStyle: 'supercar',
    primaryColor: '#0f6ee6',
    accentColor: '#121826',
    caliperColor: '#eab308',
    rimColor: '#c8d0dc',
    massKg: 1390,
    wheelbaseM: 2.72,
    trackWidthM: 1.90,
    cgHeightM: 0.42,
    frontWeightBias: 0.47,
    aeroFrontBias: 0.44,
    wheelRadiusM: 0.35,
    idleRpm: 1100,
    redlineRpm: 8400,
    maxRpm: 8900,
    peakTorqueNm: 760,
    peakTorqueRpm: 5200,
    horsepowerPs: 720,
    topSpeedKmh: 345,
    zeroToHundredSec: 2.2,
    gearRatios: [3.22, 2.20, 1.62, 1.26, 1.02, 0.84],
    reverseRatio: -3.1,
    finalDrive: 3.68,
    shiftTimeSec: 0.07,
    dragCoeff: 0.29,
    frontalAreaM2: 2.02,
    downforceCoeff: 0.78,
    maxBrakeForceN: 26200,
    brakeBiasFront: 0.61,
    tireGripPeak: 1.58,
    tireStiffnessB: 11.2,
    tireShapeC: 1.46,
    tireCurvatureE: 0.33,
    rearGripBias: 1.09,
    maxSteerAngleRad: 0.68,
    pitchStiffness: 0.010,
    rollStiffness: 0.014,
    stats: { speed: 98, handling: 95, drift: 72 },
  },
  {
    id: 'porsche-992-gt3-r',
    modelKey: 'porsche992',
    name: 'Porsche 911 GT3 R (992)',
    subtitle: '4.2L Flat-6 Sauger · GT3',
    engineLabel: '4.2L FLAT-6',
    classTag: 'GT3',
    drivetrain: 'RWD',
    bodyStyle: 'gt',
    primaryColor: '#1d4ed8',
    accentColor: '#111827',
    caliperColor: '#ef4444',
    rimColor: '#1f2937',
    massKg: 1250,
    wheelbaseM: 2.51,
    trackWidthM: 1.88,
    cgHeightM: 0.43,
    frontWeightBias: 0.40,
    aeroFrontBias: 0.43,
    wheelRadiusM: 0.34,
    idleRpm: 1150,
    redlineRpm: 9400,
    maxRpm: 9800,
    peakTorqueNm: 510,
    peakTorqueRpm: 6800,
    horsepowerPs: 565,
    topSpeedKmh: 312,
    zeroToHundredSec: 2.4,
    gearRatios: [3.46, 2.38, 1.78, 1.40, 1.14, 0.94],
    reverseRatio: -3.2,
    finalDrive: 3.92,
    shiftTimeSec: 0.08,
    dragCoeff: 0.32,
    frontalAreaM2: 2.02,
    downforceCoeff: 0.80,
    maxBrakeForceN: 24200,
    brakeBiasFront: 0.61,
    tireGripPeak: 1.68,
    tireStiffnessB: 11.4,
    tireShapeC: 1.47,
    tireCurvatureE: 0.32,
    rearGripBias: 1.14,
    maxSteerAngleRad: 0.68,
    pitchStiffness: 0.010,
    rollStiffness: 0.014,
    stats: { speed: 90, handling: 96, drift: 70 },
  },
  {
    id: 'ford-mustang-gt3-24',
    modelKey: 'mustang24',
    name: "Ford Mustang GT3 '24",
    subtitle: '5.4L Coyote V8 · Multimatic GT3',
    engineLabel: '5.4L COYOTE V8',
    classTag: 'GT3',
    drivetrain: 'RWD',
    bodyStyle: 'gt',
    primaryColor: '#2563eb',
    accentColor: '#0f172a',
    caliperColor: '#eab308',
    rimColor: '#1e293b',
    massKg: 1300,
    wheelbaseM: 2.72,
    trackWidthM: 1.90,
    cgHeightM: 0.45,
    frontWeightBias: 0.50,
    aeroFrontBias: 0.45,
    wheelRadiusM: 0.35,
    idleRpm: 950,
    redlineRpm: 8000,
    maxRpm: 8400,
    peakTorqueNm: 630,
    peakTorqueRpm: 5600,
    horsepowerPs: 600,
    topSpeedKmh: 309,
    zeroToHundredSec: 2.5,
    gearRatios: [3.26, 2.22, 1.65, 1.29, 1.04, 0.85],
    reverseRatio: -3.1,
    finalDrive: 3.74,
    shiftTimeSec: 0.09,
    dragCoeff: 0.33,
    frontalAreaM2: 2.12,
    downforceCoeff: 0.76,
    maxBrakeForceN: 24000,
    brakeBiasFront: 0.62,
    tireGripPeak: 1.64,
    tireStiffnessB: 10.9,
    tireShapeC: 1.45,
    tireCurvatureE: 0.35,
    rearGripBias: 1.08,
    maxSteerAngleRad: 0.69,
    pitchStiffness: 0.011,
    rollStiffness: 0.016,
    stats: { speed: 92, handling: 90, drift: 78 },
  },
  {
    id: 'ford-mustang-gt3-cup',
    modelKey: 'mustang',
    name: 'Ford Mustang GT3 Cup',
    subtitle: '5.4L V8 Sauger · Endurance',
    engineLabel: '5.4L V8 CUP',
    classTag: 'GT3',
    drivetrain: 'RWD',
    bodyStyle: 'gt',
    primaryColor: '#dc2626',
    accentColor: '#111827',
    caliperColor: '#f59e0b',
    rimColor: '#374151',
    massKg: 1295,
    wheelbaseM: 2.72,
    trackWidthM: 1.89,
    cgHeightM: 0.45,
    frontWeightBias: 0.50,
    aeroFrontBias: 0.45,
    wheelRadiusM: 0.35,
    idleRpm: 950,
    redlineRpm: 7900,
    maxRpm: 8300,
    peakTorqueNm: 615,
    peakTorqueRpm: 5500,
    horsepowerPs: 590,
    topSpeedKmh: 305,
    zeroToHundredSec: 2.6,
    gearRatios: [3.28, 2.24, 1.66, 1.30, 1.05, 0.86],
    reverseRatio: -3.1,
    finalDrive: 3.76,
    shiftTimeSec: 0.09,
    dragCoeff: 0.33,
    frontalAreaM2: 2.12,
    downforceCoeff: 0.74,
    maxBrakeForceN: 23800,
    brakeBiasFront: 0.62,
    tireGripPeak: 1.62,
    tireStiffnessB: 10.8,
    tireShapeC: 1.44,
    tireCurvatureE: 0.36,
    rearGripBias: 1.06,
    maxSteerAngleRad: 0.70,
    pitchStiffness: 0.011,
    rollStiffness: 0.016,
    stats: { speed: 91, handling: 89, drift: 80 },
  },
  {
    id: 'bmw-m-hybrid-v8',
    modelKey: 'bmw',
    name: 'BMW M Hybrid V8',
    subtitle: '4.0L V8 Biturbo Hybrid · LMDh',
    engineLabel: '4.0L V8 HYBRID',
    classTag: 'LMDh',
    drivetrain: 'RWD',
    bodyStyle: 'supercar',
    primaryColor: '#0284c7',
    accentColor: '#0f172a',
    caliperColor: '#eab308',
    rimColor: '#cbd5e1',
    massKg: 1030,
    wheelbaseM: 3.15,
    trackWidthM: 1.98,
    cgHeightM: 0.36,
    frontWeightBias: 0.46,
    aeroFrontBias: 0.44,
    wheelRadiusM: 0.35,
    idleRpm: 1100,
    redlineRpm: 8200,
    maxRpm: 8700,
    peakTorqueNm: 650,
    peakTorqueRpm: 5400,
    horsepowerPs: 680,
    topSpeedKmh: 351,
    zeroToHundredSec: 2.1,
    gearRatios: [3.12, 2.14, 1.58, 1.24, 1.00, 0.82],
    reverseRatio: -3.0,
    finalDrive: 3.55,
    shiftTimeSec: 0.06,
    dragCoeff: 0.27,
    frontalAreaM2: 1.92,
    downforceCoeff: 1.15,
    maxBrakeForceN: 26800,
    brakeBiasFront: 0.60,
    tireGripPeak: 1.80,
    tireStiffnessB: 12.0,
    tireShapeC: 1.50,
    tireCurvatureE: 0.30,
    rearGripBias: 1.15,
    maxSteerAngleRad: 0.65,
    pitchStiffness: 0.008,
    rollStiffness: 0.011,
    stats: { speed: 99, handling: 99, drift: 62 },
  },
  {
    id: 'corvette-c8r-gt3',
    modelKey: 'corvette',
    name: 'Corvette C8.R GT3',
    subtitle: '5.5L Flat-Plane V8 · TF Sport GT3',
    engineLabel: '5.5L FLAT-PLANE V8',
    classTag: 'GT3',
    drivetrain: 'RWD',
    bodyStyle: 'supercar',
    primaryColor: '#eab308',
    accentColor: '#111827',
    caliperColor: '#ef4444',
    rimColor: '#1f2937',
    massKg: 1295,
    wheelbaseM: 2.72,
    trackWidthM: 1.90,
    cgHeightM: 0.43,
    frontWeightBias: 0.43,
    aeroFrontBias: 0.43,
    wheelRadiusM: 0.34,
    idleRpm: 1100,
    redlineRpm: 8600,
    maxRpm: 9000,
    peakTorqueNm: 625,
    peakTorqueRpm: 6300,
    horsepowerPs: 585,
    topSpeedKmh: 326,
    zeroToHundredSec: 2.3,
    gearRatios: [3.34, 2.28, 1.70, 1.33, 1.08, 0.88],
    reverseRatio: -3.15,
    finalDrive: 3.78,
    shiftTimeSec: 0.08,
    dragCoeff: 0.31,
    frontalAreaM2: 2.06,
    downforceCoeff: 0.78,
    maxBrakeForceN: 24400,
    brakeBiasFront: 0.61,
    tireGripPeak: 1.67,
    tireStiffnessB: 11.2,
    tireShapeC: 1.46,
    tireCurvatureE: 0.33,
    rearGripBias: 1.10,
    maxSteerAngleRad: 0.68,
    pitchStiffness: 0.010,
    rollStiffness: 0.015,
    stats: { speed: 93, handling: 93, drift: 74 },
  },
  {
    id: 'bmw-m4-gt3-evo',
    modelKey: 'bmwm4',
    name: 'BMW M4 GT3 EVO',
    subtitle: '3.0L S58 Biturbo R6 · GT3 EVO',
    engineLabel: '3.0L S58 TWIN-TURBO',
    classTag: 'GT3',
    drivetrain: 'RWD',
    bodyStyle: 'gt',
    primaryColor: '#1d4ed8',
    accentColor: '#0f172a',
    caliperColor: '#eab308',
    rimColor: '#1f2937',
    massKg: 1280,
    wheelbaseM: 2.91,
    trackWidthM: 1.89,
    cgHeightM: 0.44,
    frontWeightBias: 0.49,
    aeroFrontBias: 0.44,
    wheelRadiusM: 0.34,
    idleRpm: 1000,
    redlineRpm: 7600,
    maxRpm: 8000,
    peakTorqueNm: 700,
    peakTorqueRpm: 4800,
    horsepowerPs: 590,
    topSpeedKmh: 318,
    zeroToHundredSec: 2.4,
    gearRatios: [3.26, 2.22, 1.65, 1.29, 1.04, 0.85],
    reverseRatio: -3.1,
    finalDrive: 3.70,
    shiftTimeSec: 0.08,
    dragCoeff: 0.32,
    frontalAreaM2: 2.08,
    downforceCoeff: 0.79,
    maxBrakeForceN: 24500,
    brakeBiasFront: 0.62,
    tireGripPeak: 1.68,
    tireStiffnessB: 11.3,
    tireShapeC: 1.46,
    tireCurvatureE: 0.33,
    rearGripBias: 1.08,
    maxSteerAngleRad: 0.69,
    pitchStiffness: 0.011,
    rollStiffness: 0.015,
    stats: { speed: 92, handling: 94, drift: 76 },
  },
  {
    id: 'redbull-rb22-f1',
    modelKey: 'rb22',
    name: 'Red Bull RB22 (F1 2026)',
    subtitle: '1.6L V6 Turbo Hybrid · Formel 1 2026',
    engineLabel: '1.6L V6 F1 HYBRID',
    classTag: 'F1 · 995',
    drivetrain: 'RWD',
    bodyStyle: 'supercar',
    primaryColor: '#1e3a8a',
    accentColor: '#eab308',
    caliperColor: '#dc2626',
    rimColor: '#111827',
    massKg: 798,
    wheelbaseM: 3.40,
    trackWidthM: 1.90,
    cgHeightM: 0.30,
    frontWeightBias: 0.46,
    aeroFrontBias: 0.46,
    wheelRadiusM: 0.34,
    idleRpm: 4000,
    redlineRpm: 12200,
    maxRpm: 12800,
    peakTorqueNm: 540,
    peakTorqueRpm: 8800,
    horsepowerPs: 960,
    topSpeedKmh: 321,
    zeroToHundredSec: 2.2,
    gearRatios: [3.10, 2.32, 1.82, 1.46, 1.20, 1.00],
    reverseRatio: -3.0,
    finalDrive: 3.42,
    shiftTimeSec: 0.045,
    dragCoeff: 0.68,
    frontalAreaM2: 1.55,
    downforceCoeff: 1.85,
    maxBrakeForceN: 28500,
    brakeBiasFront: 0.58,
    tireGripPeak: 2.08,
    tireStiffnessB: 13.0,
    tireShapeC: 1.52,
    tireCurvatureE: 0.28,
    rearGripBias: 1.16,
    maxSteerAngleRad: 0.64,
    pitchStiffness: 0.005,
    rollStiffness: 0.007,
    stats: { speed: 100, handling: 100, drift: 55 },
  },
  {
    id: 'apex-x1000-hyper',
    modelKey: 'apex1000',
    name: 'APEX X-1000 HYPER',
    subtitle: '1000 PS V12 Hybrid · 400+ km/h · Max Grip',
    engineLabel: 'V12 HYPER HYBRID',
    classTag: 'X · 999',
    drivetrain: 'AWD',
    bodyStyle: 'supercar',
    primaryColor: '#0f172a',
    accentColor: '#00e5ff',
    caliperColor: '#00e5ff',
    rimColor: '#111827',
    massKg: 980,
    wheelbaseM: 2.74,
    trackWidthM: 1.94,
    cgHeightM: 0.32,
    frontWeightBias: 0.47,
    aeroFrontBias: 0.46,
    wheelRadiusM: 0.36,
    idleRpm: 1600,
    redlineRpm: 9800,
    maxRpm: 10200,
    peakTorqueNm: 1180,
    peakTorqueRpm: 7200,
    horsepowerPs: 1000,
    topSpeedKmh: 419,
    zeroToHundredSec: 1.1,
    gearRatios: [3.15, 2.25, 1.72, 1.36, 1.10, 0.92],
    reverseRatio: -3.0,
    finalDrive: 3.55,
    shiftTimeSec: 0.03,
    dragCoeff: 0.24,
    frontalAreaM2: 1.88,
    downforceCoeff: 2.60,
    maxBrakeForceN: 42000,
    brakeBiasFront: 0.60,
    tireGripPeak: 3.40,
    tireStiffnessB: 11.5,
    tireShapeC: 1.48,
    tireCurvatureE: 0.30,
    rearGripBias: 1.18,
    maxSteerAngleRad: 0.76,
    pitchStiffness: 0.004,
    rollStiffness: 0.005,
    stats: { speed: 100, handling: 100, drift: 40 },
  },
];

export function getCarSpecById(id: string): CarSpec {
  return CAR_SPECS.find((c) => c.id === id) ?? CAR_SPECS[0];
}

const AI_EXCLUDED_MODEL_KEYS: ReadonlySet<CarModelKey> = new Set(['apex1000']);

/**
 * Returns true if the vehicle is allowed to be selected by AI opponents.
 * Explicitly excludes the 1000 PS hypercar (player-exclusive).
 */
export function isCarEligibleForAi(spec: CarSpec): boolean {
  return !AI_EXCLUDED_MODEL_KEYS.has(spec.modelKey) && spec.horsepowerPs < 1000;
}

/**
 * Returns an AI opponent count in the 5..7 range matched to track width and performance.
 */
export function getAiOpponentCount(trackHalfWidth: number): number {
  if (trackHalfWidth >= 8.8) return 7;
  if (trackHalfWidth >= 8.1) return 6;
  return 5;
}

function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

/**
 * Randomly selects AI opponent cars from the eligible pool (excluding the 1000 PS car).
 * Avoids duplicate models (and the player's model) as long as enough distinct cars exist.
 */
export function pickRandomAiSpecs(
  playerCarId: string,
  count: number,
  rng: () => number = Math.random,
): CarSpec[] {
  const targetCount = Math.max(0, Math.floor(count));
  if (targetCount === 0) return [];

  const eligible = CAR_SPECS.filter(isCarEligibleForAi);
  if (eligible.length === 0) return [];

  const uniquePool = shuffleInPlace(
    eligible.filter((c) => c.id !== playerCarId),
    rng,
  );
  const picked: CarSpec[] = uniquePool.slice(0, targetCount);

  if (picked.length < targetCount) {
    const fallbackPool = shuffleInPlace([...eligible], rng);
    // Prefer adding any remaining unique eligible car (e.g. player's car) before repeating.
    for (const candidate of fallbackPool) {
      if (picked.length >= targetCount) break;
      if (!picked.some((p) => p.id === candidate.id)) {
        picked.push(candidate);
      }
    }
    let idx = 0;
    while (picked.length < targetCount) {
      picked.push(fallbackPool[idx % fallbackPool.length]);
      idx++;
    }
  }

  return picked;
}

/**
 * Evaluates normalized engine torque multiplier (0.45..1.0) at a given RPM.
 * Gives realistic mid-range surge and smooth roll-off near redline.
 */
export function evaluateTorqueCurve(spec: CarSpec, rpm: number): number {
  const isElectric = spec.idleRpm <= 100 || /electric|\bev\b|e-motor/i.test(spec.engineLabel);
  if (isElectric) {
    const frac = Math.max(0, Math.min(1, rpm / Math.max(1000, spec.redlineRpm)));
    if (frac <= 0.62) return 1.0;
    const taper = (frac - 0.62) / 0.38;
    return Math.max(0.62, 1.0 - 0.38 * Math.pow(taper, 1.25));
  }
  const clamped = Math.max(spec.idleRpm, Math.min(spec.maxRpm, rpm));
  const peak = spec.peakTorqueRpm;
  if (clamped <= peak) {
    const t = (clamped - spec.idleRpm) / Math.max(1, peak - spec.idleRpm);
    // Smooth rise from 0.58 at idle to 1.0 at peak torque
    return 0.58 + 0.42 * (1 - Math.pow(1 - t, 1.8));
  }
  const over = (clamped - peak) / Math.max(1, spec.maxRpm - peak);
  // Gentle high-RPM taper down to 0.72 at fuel cut
  return Math.max(0.68, 1.0 - 0.28 * Math.pow(over, 1.4));
}
