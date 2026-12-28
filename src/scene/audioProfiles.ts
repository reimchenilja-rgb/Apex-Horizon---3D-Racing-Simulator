import type { CarModelKey } from '../sim/carSpecs';

export type EngineWaveKind =
  | 'v6'
  | 'v8'
  | 'v10'
  | 'i6'
  | 'v12'
  | 'flat6'
  | 'v8_flatplane'
  | 'v8_crossplane'
  | 'v6_f1_hybrid'
  | 'ev_single';

export type SoundProfileId =
  | 'v6_biturbo_gt3'
  | 'v10_na_gt3'
  | 'v8_na_gt300'
  | 'ev_hyper_single_gear'
  | 'flat6_na_gt3'
  | 'v8_crossplane_gt3'
  | 'v8_crossplane_cup'
  | 'v8_biturbo_lmdh_hybrid'
  | 'v8_flatplane_gt3'
  | 'i6_biturbo_s58'
  | 'v6_f1_2026_hybrid'
  | 'v12_hyper_hybrid';

export type EngineWhineKind = 'none' | 'turbo' | 'hybrid' | 'ev';

export interface EngineSoundProfile {
  readonly id: SoundProfileId;
  readonly sampleDir: string;
  readonly wave: EngineWaveKind;
  readonly baseMin: number;
  readonly baseSpan: number;
  readonly bankBDetune: number;
  readonly harmMult: number;
  readonly upperMult: number;
  readonly subMult: number;
  readonly harmGain: number;
  readonly upperGain: number;
  readonly subGain: number;
  readonly filterMin: number;
  readonly filterSpan: number;
  readonly throttleFilterBoost: number;
  readonly filterQ: number;
  readonly chestGainDb: number;
  readonly barkGainDb: number;
  readonly screamGainDb: number;
  readonly engineGainBase: number;
  readonly engineGainThrottle: number;
  readonly engineGainRpm: number;
  readonly driveBase: number;
  readonly driveThrottle: number;
  readonly whineKind: EngineWhineKind;
  readonly whineMin: number;
  readonly whineSpan: number;
  readonly whineGainBase: number;
  readonly whineGainThrottle: number;
  readonly whineGainRpm: number;
  readonly whineHarmRatio: number;
  readonly whineHarmGainScale: number;
  readonly regenWhineGain: number;
  readonly regenHarmRatio: number;
  readonly intakeFreqMin: number;
  readonly intakeFreqSpan: number;
  readonly intakeGain: number;
  readonly gearboxGain: number;
  readonly cockpitCutoffHz: number;
  readonly hoodCutoffHz: number;
  readonly exteriorCutoffHz: number;
  readonly cockpitGearboxBoost: number;
  readonly backfirePitchMin: number;
  readonly backfirePitchMax: number;
  readonly hasBov: boolean;
  readonly bovCooldown: number;
  readonly isElectric: boolean;
  readonly suppressShiftSounds: boolean;
  /** Reference top speed (km/h) for single-gear acoustic EV pitch mapping. */
  readonly evRefSpeedKmh?: number;
}

export const DEFAULT_ACOUSTICS = {
  cockpitCutoffHz: 1550,
  hoodCutoffHz: 8500,
  exteriorCutoffHz: 18000,
  cockpitGearboxBoost: 2.6,
  backfirePitchMin: 0.85,
  backfirePitchMax: 1.20,
  chestGainDb: 7.0,
  barkGainDb: 5.0,
  screamGainDb: 4.5,
  whineKind: 'none' as EngineWhineKind,
  whineMin: 0,
  whineSpan: 0,
  whineGainBase: 0,
  whineGainThrottle: 0,
  whineGainRpm: 0,
  whineHarmRatio: 0,
  whineHarmGainScale: 0,
  regenWhineGain: 0,
  regenHarmRatio: 1.5,
  hasBov: false,
  bovCooldown: 0.35,
  isElectric: false,
  suppressShiftSounds: false,
} as const;

export const ENGINE_WAVE_KINDS: readonly EngineWaveKind[] = [
  'v6',
  'v8',
  'v10',
  'i6',
  'v12',
  'flat6',
  'v8_flatplane',
  'v8_crossplane',
  'v6_f1_hybrid',
  'ev_single',
];

/**
 * Harmonic amplitude tables (index 1..11) for PeriodicWave synthesis.
 * Each architecture emphasizes its real firing-order spectral signature.
 */
export const ENGINE_WAVE_HARMONICS: Readonly<Record<EngineWaveKind, readonly number[]>> = {
  // 120° V6 Biturbo (Ferrari 296 GT3): punchy 3rd-order mid bark, turbo-damped highs
  v6: [0, 0.96, 0.48, 0.82, 0.30, 0.44, 0.32, 0.22, 0.14, 0.12, 0.08, 0.05],
  // Twin-turbo 4.0L LMDh V8 (BMW M Hybrid V8): dense race V8 with smooth turbo top
  v8: [0, 0.98, 0.80, 0.44, 0.72, 0.36, 0.34, 0.24, 0.20, 0.12, 0.09, 0.06],
  // 5.2L V10 NA (Lamborghini Huracan): piercing odd-order 5th/7th/9th harmonic shriek
  v10: [0, 0.88, 0.42, 0.78, 0.36, 0.92, 0.30, 0.48, 0.22, 0.30, 0.16, 0.14],
  // 3.0L S58 Inline-6 Biturbo (BMW M4 GT3 EVO): silky balanced 3rd-order I6 body
  i6: [0, 1.00, 0.44, 0.90, 0.26, 0.34, 0.40, 0.16, 0.14, 0.15, 0.07, 0.05],
  // V12 Hypercar (APEX X-1000): ultra-dense symphonic 6th/12th-order howl
  v12: [0, 0.90, 0.64, 0.88, 0.52, 0.60, 0.68, 0.36, 0.36, 0.28, 0.22, 0.18],
  // 4.2L Flat-6 NA (Porsche 911 GT3 R 992): hollow 2nd, raspy metallic 3rd/6th/9th boxer snarl
  flat6: [0, 0.90, 0.34, 0.94, 0.56, 0.28, 0.64, 0.24, 0.34, 0.26, 0.15, 0.12],
  // 5.5L Flat-Plane V8 NA (Corvette C8.R): symmetrical 180° crank, crisp even-order bite
  v8_flatplane: [0, 0.92, 0.86, 0.46, 0.88, 0.34, 0.58, 0.26, 0.38, 0.18, 0.20, 0.12],
  // 5.4L Cross-Plane V8 (Mustang GT3/Cup & Supra GT300): heavy uneven-bank rumble & sub chest
  v8_crossplane: [0, 1.00, 0.92, 0.36, 0.74, 0.44, 0.22, 0.30, 0.18, 0.10, 0.07, 0.04],
  // 1.6L F1 2026 V6 Hybrid (Red Bull RB22): tight, lean high-RPM F1 scream up to 12.8k RPM
  v6_f1_hybrid: [0, 0.86, 0.40, 0.96, 0.32, 0.62, 0.58, 0.34, 0.28, 0.26, 0.18, 0.14],
  // Single-gear EV Hypercar (Porsche Mission X): clean electromagnetic stator carrier harmonics
  ev_single: [0, 1.00, 0.36, 0.24, 0.10, 0.16, 0.06, 0.10, 0.04, 0.05, 0.02, 0.02],
};

export const SOUND_PROFILES: Readonly<Record<SoundProfileId, EngineSoundProfile>> = {
  // Ferrari 296 GT3: 120° V6 Biturbo — NO hybrid/E-whine, turbo spool + crisp BOV
  v6_biturbo_gt3: {
    ...DEFAULT_ACOUSTICS,
    id: 'v6_biturbo_gt3',
    sampleDir: 'ferrari-296-gt3',
    wave: 'v6',
    baseMin: 48,
    baseSpan: 196,
    bankBDetune: 1.008,
    harmMult: 1.5,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.44,
    upperGain: 0.20,
    subGain: 0.34,
    filterMin: 265,
    filterSpan: 1300,
    throttleFilterBoost: 760,
    filterQ: 2.5,
    chestGainDb: 6.5,
    barkGainDb: 5.5,
    screamGainDb: 4.0,
    engineGainBase: 0.095,
    engineGainThrottle: 0.145,
    engineGainRpm: 0.060,
    driveBase: 0.92,
    driveThrottle: 1.18,
    whineKind: 'turbo',
    whineMin: 1550,
    whineSpan: 2450,
    whineGainBase: 0,
    whineGainThrottle: 0.018,
    whineGainRpm: 0.014,
    whineHarmRatio: 0,
    whineHarmGainScale: 0,
    regenWhineGain: 0,
    intakeFreqMin: 340,
    intakeFreqSpan: 860,
    intakeGain: 0.085,
    gearboxGain: 0.014,
    cockpitCutoffHz: 1500,
    hasBov: true,
    bovCooldown: 0.38,
  },

  // Lamborghini Huracán Super Trofeo: 5.2L V10 NA, unmistakable odd harmonics
  v10_na_gt3: {
    ...DEFAULT_ACOUSTICS,
    id: 'v10_na_gt3',
    sampleDir: 'lamborghini-huracan',
    wave: 'v10',
    baseMin: 58,
    baseSpan: 256,
    bankBDetune: 1.009,
    harmMult: 2.5,
    upperMult: 5.0,
    subMult: 0.5,
    harmGain: 0.44,
    upperGain: 0.27,
    subGain: 0.26,
    filterMin: 330,
    filterSpan: 1760,
    throttleFilterBoost: 880,
    filterQ: 3.1,
    chestGainDb: 5.5,
    barkGainDb: 5.8,
    screamGainDb: 6.2,
    engineGainBase: 0.10,
    engineGainThrottle: 0.145,
    engineGainRpm: 0.068,
    driveBase: 0.96,
    driveThrottle: 1.26,
    intakeFreqMin: 380,
    intakeFreqSpan: 940,
    intakeGain: 0.096,
    gearboxGain: 0.015,
    cockpitCutoffHz: 1620,
  },

  // Toyota GR Supra GT300: 5.4L V8 NA — NO turbo, NO BOV!
  v8_na_gt300: {
    ...DEFAULT_ACOUSTICS,
    id: 'v8_na_gt300',
    sampleDir: 'toyota-supra-gt300',
    wave: 'v8_crossplane',
    baseMin: 40,
    baseSpan: 164,
    bankBDetune: 1.011,
    harmMult: 1.5,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.45,
    upperGain: 0.20,
    subGain: 0.42,
    filterMin: 245,
    filterSpan: 1240,
    throttleFilterBoost: 740,
    filterQ: 2.5,
    chestGainDb: 7.4,
    barkGainDb: 5.8,
    screamGainDb: 4.4,
    engineGainBase: 0.102,
    engineGainThrottle: 0.148,
    engineGainRpm: 0.060,
    driveBase: 0.98,
    driveThrottle: 1.26,
    whineKind: 'none',
    whineMin: 0,
    whineSpan: 0,
    whineGainBase: 0,
    whineGainThrottle: 0,
    whineGainRpm: 0,
    intakeFreqMin: 310,
    intakeFreqSpan: 820,
    intakeGain: 0.094,
    gearboxGain: 0.015,
    cockpitCutoffHz: 1520,
    hasBov: false,
  },

  // Porsche Mission X: pure single-gear acoustic EV whine from speedKmh, dual-inverter + regen,
  // NO shift-drop, NO shift-chirp, NO backfire
  ev_hyper_single_gear: {
    ...DEFAULT_ACOUSTICS,
    id: 'ev_hyper_single_gear',
    sampleDir: 'porsche-mission-x',
    wave: 'ev_single',
    baseMin: 72,
    baseSpan: 248,
    bankBDetune: 1.0035,
    harmMult: 2.0,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.16,
    upperGain: 0.05,
    subGain: 0.24,
    filterMin: 420,
    filterSpan: 1850,
    throttleFilterBoost: 620,
    filterQ: 1.3,
    chestGainDb: 1.5,
    barkGainDb: 2.0,
    screamGainDb: 3.0,
    engineGainBase: 0.020,
    engineGainThrottle: 0.042,
    engineGainRpm: 0.024,
    driveBase: 0.58,
    driveThrottle: 0.34,
    whineKind: 'ev',
    whineMin: 240,
    whineSpan: 2480,
    whineGainBase: 0.026,
    whineGainThrottle: 0.088,
    whineGainRpm: 0.052,
    whineHarmRatio: 1.5,
    whineHarmGainScale: 0.55,
    regenWhineGain: 0.068,
    regenHarmRatio: 1.66,
    intakeFreqMin: 520,
    intakeFreqSpan: 900,
    intakeGain: 0.008,
    gearboxGain: 0.024,
    cockpitCutoffHz: 1850,
    cockpitGearboxBoost: 2.1,
    hasBov: false,
    isElectric: true,
    suppressShiftSounds: true,
    evRefSpeedKmh: 345,
  },

  // Porsche 911 GT3 R (992): 4.2L Flat-6 NA up to 9,800 RPM with dedicated boxer PeriodicWave
  flat6_na_gt3: {
    ...DEFAULT_ACOUSTICS,
    id: 'flat6_na_gt3',
    sampleDir: 'porsche-992-gt3-r',
    wave: 'flat6',
    baseMin: 56,
    baseSpan: 262,
    bankBDetune: 1.0105,
    harmMult: 1.5,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.45,
    upperGain: 0.28,
    subGain: 0.25,
    filterMin: 350,
    filterSpan: 1820,
    throttleFilterBoost: 880,
    filterQ: 3.15,
    chestGainDb: 5.2,
    barkGainDb: 6.4,
    screamGainDb: 6.5,
    engineGainBase: 0.10,
    engineGainThrottle: 0.148,
    engineGainRpm: 0.068,
    driveBase: 0.96,
    driveThrottle: 1.24,
    intakeFreqMin: 380,
    intakeFreqSpan: 980,
    intakeGain: 0.098,
    gearboxGain: 0.017,
    cockpitCutoffHz: 1600,
  },

  // Ford Mustang GT3 '24: deep muscular 5.4L Coyote Cross-Plane V8
  v8_crossplane_gt3: {
    ...DEFAULT_ACOUSTICS,
    id: 'v8_crossplane_gt3',
    sampleDir: 'ford-mustang-gt3-24',
    wave: 'v8_crossplane',
    baseMin: 35,
    baseSpan: 138,
    bankBDetune: 1.015,
    harmMult: 1.5,
    upperMult: 2.5,
    subMult: 0.5,
    harmGain: 0.46,
    upperGain: 0.16,
    subGain: 0.50,
    filterMin: 205,
    filterSpan: 1000,
    throttleFilterBoost: 680,
    filterQ: 2.2,
    chestGainDb: 8.6,
    barkGainDb: 5.2,
    screamGainDb: 3.2,
    engineGainBase: 0.11,
    engineGainThrottle: 0.15,
    engineGainRpm: 0.060,
    driveBase: 1.06,
    driveThrottle: 1.36,
    intakeFreqMin: 270,
    intakeFreqSpan: 710,
    intakeGain: 0.088,
    gearboxGain: 0.013,
    cockpitCutoffHz: 1480,
  },

  // Ford Mustang GT3 Cup: rawer unmuffled Cup exhaust + louder stripped-cabin sequential gearbox whine
  v8_crossplane_cup: {
    ...DEFAULT_ACOUSTICS,
    id: 'v8_crossplane_cup',
    sampleDir: 'ford-mustang-gt3-cup',
    wave: 'v8_crossplane',
    baseMin: 36,
    baseSpan: 144,
    bankBDetune: 1.0165,
    harmMult: 1.5,
    upperMult: 2.5,
    subMult: 0.5,
    harmGain: 0.48,
    upperGain: 0.21,
    subGain: 0.48,
    filterMin: 235,
    filterSpan: 1140,
    throttleFilterBoost: 760,
    filterQ: 2.45,
    chestGainDb: 8.2,
    barkGainDb: 6.8,
    screamGainDb: 4.5,
    engineGainBase: 0.114,
    engineGainThrottle: 0.154,
    engineGainRpm: 0.064,
    driveBase: 1.16,
    driveThrottle: 1.48,
    intakeFreqMin: 295,
    intakeFreqSpan: 760,
    intakeGain: 0.094,
    gearboxGain: 0.022,
    cockpitCutoffHz: 1680,
    cockpitGearboxBoost: 3.4,
  },

  // BMW M Hybrid V8: 4.0L V8 Biturbo + LMDh MGU-K hybrid whine + BOV
  v8_biturbo_lmdh_hybrid: {
    ...DEFAULT_ACOUSTICS,
    id: 'v8_biturbo_lmdh_hybrid',
    sampleDir: 'bmw-m-hybrid-v8',
    wave: 'v8',
    baseMin: 42,
    baseSpan: 174,
    bankBDetune: 1.011,
    harmMult: 1.5,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.43,
    upperGain: 0.20,
    subGain: 0.38,
    filterMin: 265,
    filterSpan: 1320,
    throttleFilterBoost: 780,
    filterQ: 2.7,
    chestGainDb: 7.2,
    barkGainDb: 5.5,
    screamGainDb: 4.6,
    engineGainBase: 0.10,
    engineGainThrottle: 0.145,
    engineGainRpm: 0.060,
    driveBase: 0.98,
    driveThrottle: 1.25,
    whineKind: 'hybrid',
    whineMin: 560,
    whineSpan: 1580,
    whineGainBase: 0.015,
    whineGainThrottle: 0.044,
    whineGainRpm: 0.026,
    whineHarmRatio: 1.5,
    whineHarmGainScale: 0.34,
    regenWhineGain: 0.032,
    regenHarmRatio: 1.44,
    intakeFreqMin: 320,
    intakeFreqSpan: 860,
    intakeGain: 0.088,
    gearboxGain: 0.017,
    cockpitCutoffHz: 1580,
    hasBov: true,
    bovCooldown: 0.36,
  },

  // Corvette C8.R GT3: 5.5L Flat-Plane V8 — sharper, crisper & higher-revving than Mustang
  v8_flatplane_gt3: {
    ...DEFAULT_ACOUSTICS,
    id: 'v8_flatplane_gt3',
    sampleDir: 'corvette-c8r-gt3',
    wave: 'v8_flatplane',
    baseMin: 48,
    baseSpan: 226,
    bankBDetune: 1.0085,
    harmMult: 2.0,
    upperMult: 4.0,
    subMult: 0.5,
    harmGain: 0.44,
    upperGain: 0.27,
    subGain: 0.31,
    filterMin: 315,
    filterSpan: 1700,
    throttleFilterBoost: 850,
    filterQ: 3.0,
    chestGainDb: 6.0,
    barkGainDb: 6.2,
    screamGainDb: 5.8,
    engineGainBase: 0.104,
    engineGainThrottle: 0.150,
    engineGainRpm: 0.066,
    driveBase: 1.00,
    driveThrottle: 1.28,
    intakeFreqMin: 360,
    intakeFreqSpan: 920,
    intakeGain: 0.094,
    gearboxGain: 0.014,
    cockpitCutoffHz: 1580,
  },

  // BMW M4 GT3 EVO: 3.0L S58 Inline-6 Biturbo + turbo spool & BOV
  i6_biturbo_s58: {
    ...DEFAULT_ACOUSTICS,
    id: 'i6_biturbo_s58',
    sampleDir: 'bmw-m4-gt3-evo',
    wave: 'i6',
    baseMin: 44,
    baseSpan: 178,
    bankBDetune: 1.007,
    harmMult: 2.0,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.45,
    upperGain: 0.16,
    subGain: 0.40,
    filterMin: 245,
    filterSpan: 1200,
    throttleFilterBoost: 710,
    filterQ: 2.5,
    chestGainDb: 6.8,
    barkGainDb: 5.2,
    screamGainDb: 3.8,
    engineGainBase: 0.10,
    engineGainThrottle: 0.142,
    engineGainRpm: 0.058,
    driveBase: 0.94,
    driveThrottle: 1.22,
    whineKind: 'turbo',
    whineMin: 1620,
    whineSpan: 2550,
    whineGainBase: 0,
    whineGainThrottle: 0.022,
    whineGainRpm: 0.015,
    whineHarmRatio: 0,
    whineHarmGainScale: 0,
    regenWhineGain: 0,
    intakeFreqMin: 320,
    intakeFreqSpan: 820,
    intakeGain: 0.088,
    gearboxGain: 0.014,
    cockpitCutoffHz: 1500,
    hasBov: true,
    bovCooldown: 0.34,
  },

  // Red Bull RB22 (F1 2026): high-revving 1.6L F1 V6 up to 12,800 RPM + prominent 2026 MGU-K whine
  v6_f1_2026_hybrid: {
    ...DEFAULT_ACOUSTICS,
    id: 'v6_f1_2026_hybrid',
    sampleDir: 'redbull-rb22-f1',
    wave: 'v6_f1_hybrid',
    baseMin: 74,
    baseSpan: 312,
    bankBDetune: 1.0055,
    harmMult: 1.5,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.48,
    upperGain: 0.30,
    subGain: 0.21,
    filterMin: 420,
    filterSpan: 2150,
    throttleFilterBoost: 960,
    filterQ: 3.25,
    chestGainDb: 4.4,
    barkGainDb: 6.4,
    screamGainDb: 7.2,
    engineGainBase: 0.105,
    engineGainThrottle: 0.150,
    engineGainRpm: 0.072,
    driveBase: 0.96,
    driveThrottle: 1.28,
    whineKind: 'hybrid',
    whineMin: 1180,
    whineSpan: 2820,
    whineGainBase: 0.024,
    whineGainThrottle: 0.056,
    whineGainRpm: 0.036,
    whineHarmRatio: 1.5,
    whineHarmGainScale: 0.48,
    regenWhineGain: 0.048,
    regenHarmRatio: 1.58,
    intakeFreqMin: 430,
    intakeFreqSpan: 1060,
    intakeGain: 0.095,
    gearboxGain: 0.019,
    cockpitCutoffHz: 1750,
    hasBov: true,
    bovCooldown: 0.30,
  },

  // APEX X-1000 HYPER: V12 up to 10,200 RPM + subtle E-Torque-Fill hybrid whine
  v12_hyper_hybrid: {
    ...DEFAULT_ACOUSTICS,
    id: 'v12_hyper_hybrid',
    sampleDir: 'apex-x1000-hyper',
    wave: 'v12',
    baseMin: 60,
    baseSpan: 288,
    bankBDetune: 1.008,
    harmMult: 1.5,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.46,
    upperGain: 0.30,
    subGain: 0.26,
    filterMin: 370,
    filterSpan: 2150,
    throttleFilterBoost: 980,
    filterQ: 3.15,
    chestGainDb: 5.8,
    barkGainDb: 5.8,
    screamGainDb: 6.8,
    engineGainBase: 0.105,
    engineGainThrottle: 0.154,
    engineGainRpm: 0.074,
    driveBase: 0.98,
    driveThrottle: 1.30,
    whineKind: 'hybrid',
    whineMin: 880,
    whineSpan: 2050,
    whineGainBase: 0.008,
    whineGainThrottle: 0.024,
    whineGainRpm: 0.016,
    whineHarmRatio: 1.5,
    whineHarmGainScale: 0.22,
    regenWhineGain: 0.018,
    regenHarmRatio: 1.40,
    intakeFreqMin: 420,
    intakeFreqSpan: 1050,
    intakeGain: 0.105,
    gearboxGain: 0.020,
    cockpitCutoffHz: 1680,
    hasBov: false,
  },
};

export const CAR_SOUND_PROFILE_ID: Readonly<Record<CarModelKey, SoundProfileId>> = {
  ferrari: 'v6_biturbo_gt3',
  lamborghini: 'v10_na_gt3',
  supra: 'v8_na_gt300',
  porsche: 'ev_hyper_single_gear',
  porsche992: 'flat6_na_gt3',
  mustang24: 'v8_crossplane_gt3',
  mustang: 'v8_crossplane_cup',
  bmw: 'v8_biturbo_lmdh_hybrid',
  corvette: 'v8_flatplane_gt3',
  bmwm4: 'i6_biturbo_s58',
  rb22: 'v6_f1_2026_hybrid',
  apex1000: 'v12_hyper_hybrid',
};

export function getSoundProfileById(id: SoundProfileId): EngineSoundProfile {
  return SOUND_PROFILES[id];
}

export function getSoundProfileForCar(
  modelKey: CarModelKey,
  overrideId?: SoundProfileId,
): EngineSoundProfile {
  return SOUND_PROFILES[overrideId ?? CAR_SOUND_PROFILE_ID[modelKey]];
}
