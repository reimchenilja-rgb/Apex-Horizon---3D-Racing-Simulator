import type { CarModelKey } from '../sim/carSpecs';

type EngineWaveKind = 'v6' | 'v8' | 'v10' | 'i6' | 'v12';
export type AudioCameraMode = 'chase' | 'cockpit' | 'dash' | 'hood' | 'bumper';
const HAS_EXTERNAL_OGG_BANKS = false;

export interface RpmLayerWeights {
  idle: number;
  low: number;
  mid: number;
  high: number;
}

/**
 * Computes smooth equal-power cosine/sine crossfade weights across 4 overlapping RPM bands.
 * Works identically for seamless .ogg loops (idle/low/mid/high) and the procedural fallback.
 */
export function computeRpmLayerWeights(rpmNormRaw: number): RpmLayerWeights {
  const r = Math.max(0, Math.min(1, rpmNormRaw));
  const fadeIn = (a: number, b: number) => {
    if (r <= a) return 0;
    if (r >= b) return 1;
    return Math.sin(((r - a) / (b - a)) * Math.PI * 0.5);
  };
  const fadeOut = (a: number, b: number) => {
    if (r <= a) return 1;
    if (r >= b) return 0;
    return Math.cos(((r - a) / (b - a)) * Math.PI * 0.5);
  };

  return {
    idle: fadeOut(0.14, 0.30),
    low: Math.min(fadeIn(0.12, 0.28), fadeOut(0.44, 0.60)),
    mid: Math.min(fadeIn(0.40, 0.56), fadeOut(0.72, 0.86)),
    high: fadeIn(0.68, 0.84),
  };
}

/**
 * Computes subtle pitch multiplier for an RPM sample anchored at `anchorRpmNorm`.
 * Clamped smoothly to [0.72, 1.42] to avoid metallic chipmunking/aliasing.
 */
export function computeLayerPlaybackRate(rpmNormRaw: number, anchorRpmNorm: number): number {
  const r = Math.max(0, Math.min(1, rpmNormRaw));
  const anchor = Math.max(0.08, Math.min(0.95, anchorRpmNorm));
  const delta = r - anchor;
  return Math.max(0.72, Math.min(1.42, 1.0 + delta * 1.15));
}

export interface LoadAudioProfile {
  loadFactor: number;
  overrunFactor: number;
  filterMult: number;
  filterQBoost: number;
  driveMult: number;
  gainMult: number;
  intakeMult: number;
  overrunFlutterHz: number;
}

/**
 * Pure telemetry-to-acoustics mapper separating full-throttle load, high-RPM overrun
 * (Schubbetrieb), sequential ignition-cut dips, and downshift rev-match blips.
 */
export function computeLoadAudioProfile(
  rpmNormRaw: number,
  throttleRaw: number,
  speedKmh: number,
  shiftCutActive = false,
  downshiftBlipActive = false,
): LoadAudioProfile {
  const rpmNorm = Math.max(0, Math.min(1, rpmNormRaw));
  const throttle = Math.max(0, Math.min(1, throttleRaw));
  const loadFactor = Math.pow(throttle, 0.85);
  const overrunFactor =
    throttle < 0.12 && rpmNorm > 0.32 && speedKmh > 25
      ? (1 - throttle / 0.12) * Math.min(1, (rpmNorm - 0.32) / 0.45)
      : 0;

  let filterMult = 0.78 + 0.44 * loadFactor;
  if (downshiftBlipActive) filterMult = Math.max(filterMult, 1.28);
  else if (overrunFactor > 0) filterMult = Math.min(filterMult, 0.84 - 0.06 * overrunFactor);

  const filterQBoost = 1.1 * overrunFactor;
  const driveMult = shiftCutActive ? 0.18 : 0.78 + 0.42 * loadFactor - 0.08 * overrunFactor;
  const gainMult = shiftCutActive ? 0.22 : 0.86 + 0.24 * loadFactor + 0.10 * overrunFactor;
  const intakeMult = shiftCutActive ? 0.12 : downshiftBlipActive ? 1.45 : loadFactor;
  const overrunFlutterHz = 14 + rpmNorm * 10;

  return {
    loadFactor,
    overrunFactor,
    filterMult,
    filterQBoost,
    driveMult,
    gainMult,
    intakeMult,
    overrunFlutterHz,
  };
}

interface EngineProfileParams {
  sampleDir: string;
  wave: EngineWaveKind;
  baseMin: number;
  baseSpan: number;
  bankBDetune: number;
  harmMult: number;
  upperMult: number;
  subMult: number;
  harmGain: number;
  upperGain: number;
  subGain: number;
  filterMin: number;
  filterSpan: number;
  throttleFilterBoost: number;
  filterQ: number;
  engineGainBase: number;
  engineGainThrottle: number;
  engineGainRpm: number;
  driveBase: number;
  driveThrottle: number;
  whineMin: number;
  whineSpan: number;
  whineGainBase: number;
  whineGainThrottle: number;
  whineGainRpm: number;
  intakeFreqMin: number;
  intakeFreqSpan: number;
  intakeGain: number;
  gearboxGain: number;
  cockpitCutoffHz: number;
  hoodCutoffHz: number;
  exteriorCutoffHz: number;
  cockpitGearboxBoost: number;
  backfirePitchMin: number;
  backfirePitchMax: number;
  hasBov?: boolean;
  bovCooldown?: number;
  isElectric?: boolean;
}

const DEFAULT_ACOUSTICS = {
  cockpitCutoffHz: 1550,
  hoodCutoffHz: 8500,
  exteriorCutoffHz: 18000,
  cockpitGearboxBoost: 2.6,
  backfirePitchMin: 0.85,
  backfirePitchMax: 1.20,
} as const;

const ENGINE_PROFILES: Record<CarModelKey, EngineProfileParams> = {
  ferrari: {
    ...DEFAULT_ACOUSTICS,
    sampleDir: 'ferrari-296-gt3',
    wave: 'v6',
    baseMin: 48,
    baseSpan: 192,
    bankBDetune: 1.008,
    harmMult: 1.5,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.44,
    upperGain: 0.19,
    subGain: 0.34,
    filterMin: 260,
    filterSpan: 1280,
    throttleFilterBoost: 760,
    filterQ: 2.5,
    engineGainBase: 0.095,
    engineGainThrottle: 0.145,
    engineGainRpm: 0.06,
    driveBase: 0.9,
    driveThrottle: 1.15,
    whineMin: 980,
    whineSpan: 1750,
    whineGainBase: 0.0,
    whineGainThrottle: 0.028,
    whineGainRpm: 0.015,
    intakeFreqMin: 340,
    intakeFreqSpan: 860,
    intakeGain: 0.085,
    gearboxGain: 0.014,
    cockpitCutoffHz: 1500,
    hasBov: true,
    bovCooldown: 0.38,
  },
  lamborghini: {
    ...DEFAULT_ACOUSTICS,
    sampleDir: 'lamborghini-huracan',
    wave: 'v10',
    baseMin: 58,
    baseSpan: 252,
    bankBDetune: 1.009,
    harmMult: 2.5,
    upperMult: 5.0,
    subMult: 0.5,
    harmGain: 0.42,
    upperGain: 0.25,
    subGain: 0.28,
    filterMin: 320,
    filterSpan: 1720,
    throttleFilterBoost: 860,
    filterQ: 3.0,
    engineGainBase: 0.10,
    engineGainThrottle: 0.145,
    engineGainRpm: 0.065,
    driveBase: 0.95,
    driveThrottle: 1.25,
    whineMin: 0,
    whineSpan: 0,
    whineGainBase: 0,
    whineGainThrottle: 0,
    whineGainRpm: 0,
    intakeFreqMin: 380,
    intakeFreqSpan: 920,
    intakeGain: 0.095,
    gearboxGain: 0.015,
    cockpitCutoffHz: 1620,
  },
  supra: {
    ...DEFAULT_ACOUSTICS,
    sampleDir: 'toyota-supra-gt300',
    wave: 'i6',
    baseMin: 42,
    baseSpan: 168,
    bankBDetune: 1.007,
    harmMult: 2.0,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.44,
    upperGain: 0.15,
    subGain: 0.40,
    filterMin: 220,
    filterSpan: 1040,
    throttleFilterBoost: 660,
    filterQ: 2.3,
    engineGainBase: 0.095,
    engineGainThrottle: 0.14,
    engineGainRpm: 0.055,
    driveBase: 0.92,
    driveThrottle: 1.2,
    whineMin: 1120,
    whineSpan: 1980,
    whineGainBase: 0,
    whineGainThrottle: 0.044,
    whineGainRpm: 0.018,
    intakeFreqMin: 310,
    intakeFreqSpan: 780,
    intakeGain: 0.09,
    gearboxGain: 0.012,
    cockpitCutoffHz: 1450,
    hasBov: true,
    bovCooldown: 0.34,
  },
  porsche: {
    ...DEFAULT_ACOUSTICS,
    sampleDir: 'porsche-mission-x',
    wave: 'v6',
    baseMin: 95,
    baseSpan: 140,
    bankBDetune: 1.004,
    harmMult: 1.5,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.08,
    upperGain: 0.0,
    subGain: 0.22,
    filterMin: 420,
    filterSpan: 900,
    throttleFilterBoost: 450,
    filterQ: 1.4,
    engineGainBase: 0.024,
    engineGainThrottle: 0.032,
    engineGainRpm: 0.012,
    driveBase: 0.65,
    driveThrottle: 0.35,
    whineMin: 300,
    whineSpan: 2250,
    whineGainBase: 0.045,
    whineGainThrottle: 0.098,
    whineGainRpm: 0.056,
    intakeFreqMin: 450,
    intakeFreqSpan: 700,
    intakeGain: 0.012,
    gearboxGain: 0.022,
    cockpitCutoffHz: 1700,
    cockpitGearboxBoost: 2.2,
    isElectric: true,
  },
  porsche992: {
    ...DEFAULT_ACOUSTICS,
    sampleDir: 'porsche-992-gt3-r',
    wave: 'i6',
    baseMin: 54,
    baseSpan: 242,
    bankBDetune: 1.010,
    harmMult: 2.0,
    upperMult: 4.0,
    subMult: 0.5,
    harmGain: 0.42,
    upperGain: 0.26,
    subGain: 0.26,
    filterMin: 340,
    filterSpan: 1740,
    throttleFilterBoost: 860,
    filterQ: 3.0,
    engineGainBase: 0.10,
    engineGainThrottle: 0.145,
    engineGainRpm: 0.065,
    driveBase: 0.95,
    driveThrottle: 1.22,
    whineMin: 0,
    whineSpan: 0,
    whineGainBase: 0,
    whineGainThrottle: 0,
    whineGainRpm: 0,
    intakeFreqMin: 360,
    intakeFreqSpan: 940,
    intakeGain: 0.092,
    gearboxGain: 0.015,
  },
  mustang24: {
    ...DEFAULT_ACOUSTICS,
    sampleDir: 'ford-mustang-gt3-24',
    wave: 'v8',
    baseMin: 36,
    baseSpan: 142,
    bankBDetune: 1.014,
    harmMult: 1.5,
    upperMult: 2.5,
    subMult: 0.5,
    harmGain: 0.46,
    upperGain: 0.16,
    subGain: 0.48,
    filterMin: 210,
    filterSpan: 1020,
    throttleFilterBoost: 680,
    filterQ: 2.2,
    engineGainBase: 0.11,
    engineGainThrottle: 0.15,
    engineGainRpm: 0.06,
    driveBase: 1.05,
    driveThrottle: 1.35,
    whineMin: 0,
    whineSpan: 0,
    whineGainBase: 0,
    whineGainThrottle: 0,
    whineGainRpm: 0,
    intakeFreqMin: 280,
    intakeFreqSpan: 720,
    intakeGain: 0.088,
    gearboxGain: 0.012,
  },
  mustang: {
    ...DEFAULT_ACOUSTICS,
    sampleDir: 'ford-mustang-gt3-cup',
    wave: 'v8',
    baseMin: 36,
    baseSpan: 140,
    bankBDetune: 1.015,
    harmMult: 1.5,
    upperMult: 2.5,
    subMult: 0.5,
    harmGain: 0.46,
    upperGain: 0.16,
    subGain: 0.48,
    filterMin: 210,
    filterSpan: 990,
    throttleFilterBoost: 660,
    filterQ: 2.2,
    engineGainBase: 0.11,
    engineGainThrottle: 0.15,
    engineGainRpm: 0.06,
    driveBase: 1.05,
    driveThrottle: 1.32,
    whineMin: 0,
    whineSpan: 0,
    whineGainBase: 0,
    whineGainThrottle: 0,
    whineGainRpm: 0,
    intakeFreqMin: 280,
    intakeFreqSpan: 700,
    intakeGain: 0.086,
    gearboxGain: 0.012,
  },
  bmw: {
    ...DEFAULT_ACOUSTICS,
    sampleDir: 'bmw-m-hybrid-v8',
    wave: 'v8',
    baseMin: 42,
    baseSpan: 170,
    bankBDetune: 1.011,
    harmMult: 1.5,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.42,
    upperGain: 0.19,
    subGain: 0.38,
    filterMin: 260,
    filterSpan: 1280,
    throttleFilterBoost: 780,
    filterQ: 2.7,
    engineGainBase: 0.10,
    engineGainThrottle: 0.145,
    engineGainRpm: 0.06,
    driveBase: 0.98,
    driveThrottle: 1.25,
    whineMin: 620,
    whineSpan: 1480,
    whineGainBase: 0.018,
    whineGainThrottle: 0.042,
    whineGainRpm: 0.025,
    intakeFreqMin: 320,
    intakeFreqSpan: 860,
    intakeGain: 0.088,
    gearboxGain: 0.016,
  },
  corvette: {
    ...DEFAULT_ACOUSTICS,
    sampleDir: 'corvette-c8r-gt3',
    wave: 'v8',
    baseMin: 46,
    baseSpan: 218,
    bankBDetune: 1.010,
    harmMult: 2.0,
    upperMult: 3.5,
    subMult: 0.5,
    harmGain: 0.43,
    upperGain: 0.25,
    subGain: 0.34,
    filterMin: 300,
    filterSpan: 1620,
    throttleFilterBoost: 820,
    filterQ: 2.9,
    engineGainBase: 0.105,
    engineGainThrottle: 0.15,
    engineGainRpm: 0.065,
    driveBase: 1.0,
    driveThrottle: 1.28,
    whineMin: 0,
    whineSpan: 0,
    whineGainBase: 0,
    whineGainThrottle: 0,
    whineGainRpm: 0,
    intakeFreqMin: 350,
    intakeFreqSpan: 900,
    intakeGain: 0.092,
    gearboxGain: 0.013,
  },
  bmwm4: {
    ...DEFAULT_ACOUSTICS,
    sampleDir: 'bmw-m4-gt3-evo',
    wave: 'i6',
    baseMin: 44,
    baseSpan: 176,
    bankBDetune: 1.007,
    harmMult: 2.0,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.45,
    upperGain: 0.16,
    subGain: 0.40,
    filterMin: 240,
    filterSpan: 1180,
    throttleFilterBoost: 700,
    filterQ: 2.5,
    engineGainBase: 0.10,
    engineGainThrottle: 0.14,
    engineGainRpm: 0.058,
    driveBase: 0.94,
    driveThrottle: 1.22,
    whineMin: 1050,
    whineSpan: 1850,
    whineGainBase: 0,
    whineGainThrottle: 0.036,
    whineGainRpm: 0.014,
    intakeFreqMin: 320,
    intakeFreqSpan: 820,
    intakeGain: 0.088,
    gearboxGain: 0.013,
    hasBov: true,
    bovCooldown: 0.35,
  },
  rb22: {
    ...DEFAULT_ACOUSTICS,
    sampleDir: 'redbull-rb22-f1',
    wave: 'v6',
    baseMin: 62,
    baseSpan: 280,
    bankBDetune: 1.006,
    harmMult: 1.5,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.46,
    upperGain: 0.28,
    subGain: 0.24,
    filterMin: 380,
    filterSpan: 1980,
    throttleFilterBoost: 920,
    filterQ: 3.1,
    engineGainBase: 0.105,
    engineGainThrottle: 0.15,
    engineGainRpm: 0.07,
    driveBase: 0.96,
    driveThrottle: 1.28,
    whineMin: 1450,
    whineSpan: 2650,
    whineGainBase: 0.022,
    whineGainThrottle: 0.048,
    whineGainRpm: 0.028,
    intakeFreqMin: 400,
    intakeFreqSpan: 980,
    intakeGain: 0.095,
    gearboxGain: 0.018,
    hasBov: true,
    bovCooldown: 0.30,
  },
  apex1000: {
    ...DEFAULT_ACOUSTICS,
    sampleDir: 'apex-x1000-hyper',
    wave: 'v12',
    baseMin: 58,
    baseSpan: 275,
    bankBDetune: 1.008,
    harmMult: 1.5,
    upperMult: 3.0,
    subMult: 0.5,
    harmGain: 0.46,
    upperGain: 0.29,
    subGain: 0.26,
    filterMin: 360,
    filterSpan: 2100,
    throttleFilterBoost: 980,
    filterQ: 3.1,
    engineGainBase: 0.105,
    engineGainThrottle: 0.155,
    engineGainRpm: 0.075,
    driveBase: 0.98,
    driveThrottle: 1.32,
    whineMin: 1100,
    whineSpan: 2400,
    whineGainBase: 0.02,
    whineGainThrottle: 0.045,
    whineGainRpm: 0.032,
    intakeFreqMin: 420,
    intakeFreqSpan: 1050,
    intakeGain: 0.105,
    gearboxGain: 0.022,
  },
};

interface CarSampleBank {
  idle: AudioBuffer | null;
  low: AudioBuffer | null;
  mid: AudioBuffer | null;
  high: AudioBuffer | null;
  backfire: AudioBuffer | null;
  skid: AudioBuffer | null;
  hasEngineLoops: boolean;
}

interface ActiveSampleLayer {
  src: AudioBufferSourceNode;
  gain: GainNode;
  anchor: number;
}

function makeSoftClipCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const denom = Math.tanh(amount);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    // Slight even-order asymmetry mimics real exhaust pulse warmth
    curve[i] = Math.tanh((x + 0.06 * x * x) * amount) / denom;
  }
  return curve;
}

function buildEnginePeriodicWave(ctx: AudioContext, kind: EngineWaveKind): PeriodicWave {
  const tables: Record<EngineWaveKind, number[]> = {
    v6: [0, 0.95, 0.52, 0.78, 0.34, 0.46, 0.28, 0.26, 0.16, 0.14, 0.09, 0.06],
    v8: [0, 1.0, 0.86, 0.42, 0.68, 0.38, 0.24, 0.28, 0.18, 0.11, 0.08, 0.05],
    v10: [0, 0.9, 0.58, 0.72, 0.48, 0.82, 0.36, 0.32, 0.24, 0.19, 0.14, 0.09],
    i6: [0, 1.0, 0.46, 0.88, 0.28, 0.36, 0.38, 0.18, 0.14, 0.16, 0.07, 0.05],
    v12: [0, 0.92, 0.66, 0.86, 0.54, 0.62, 0.58, 0.36, 0.32, 0.24, 0.18, 0.12],
  };
  const amps = tables[kind];
  const real = new Float32Array(amps.length);
  const imag = new Float32Array(amps.length);
  for (let i = 1; i < amps.length; i++) {
    imag[i] = amps[i];
    real[i] = amps[i] * (i % 2 === 0 ? 0.18 : -0.08);
  }
  return ctx.createPeriodicWave(real, imag, { disableNormalization: false });
}

function createOpenAirImpulseResponse(ctx: AudioContext, durationSec = 0.045): AudioBuffer {
  const len = Math.max(128, Math.floor(ctx.sampleRate * durationSec));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let prev = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, 3.2);
      const raw = Math.random() * 2 - 1;
      prev = prev * 0.55 + raw * 0.45;
      data[i] = prev * env * 0.65;
    }
  }
  return buf;
}

/**
 * Multi-layer Web Audio motorsport vehicle sound engine:
 * - Supports seamless looping .ogg samples from `public/sounds/<carId>/`
 *   (idle.ogg, low.ogg, mid.ogg, high.ogg, backfire.ogg, skid.ogg) with RPM crossfading
 *   and gentle playbackRate pitching.
 * - Falls back automatically and silently (zero errors if .ogg files are missing) to a rich
 *   multi-layer procedural synthesizer tailored per car (dual detuned cylinder banks + waveshaper
 *   + throttle-coupled low-pass filter for combustion cars; multi-harmonic electric inverter whine
 *   for Porsche Mission X).
 * - Camera-dependent acoustics: cockpit/dash lowers master low-pass cutoff and boosts gearbox whine;
 *   chase/bumper opens the exhaust fully.
 */
export class RacingAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private cameraFilter: BiquadFilterNode | null = null;
  private masterVolume = 0.85;
  private compressor: DynamicsCompressorNode | null = null;
  private waves: Partial<Record<EngineWaveKind, PeriodicWave>> = {};
  private currentModelKey: CarModelKey | null = null;
  private cameraMode: AudioCameraMode = 'chase';

  // Optional .ogg sample banks (lazy-loaded per carId with silent SPA fallback)
  private readonly sampleBanks = new Map<string, CarSampleBank>();
  private readonly loadingBanks = new Set<string>();
  private activeSampleCarDir: string | null = null;
  private sampleEngineBus: GainNode | null = null;
  private sampleLayers: Partial<Record<'idle' | 'low' | 'mid' | 'high', ActiveSampleLayer>> = {};
  private skidSampleSrc: AudioBufferSourceNode | null = null;
  private skidSampleGain: GainNode | null = null;

  private engineOscMain: OscillatorNode | null = null;
  private engineOscBankB: OscillatorNode | null = null;
  private engineOscHarm: OscillatorNode | null = null;
  private engineOscUpper: OscillatorNode | null = null;
  private engineOscSub: OscillatorNode | null = null;
  private engineOscWhine: OscillatorNode | null = null;
  private engineOscWhineHarm: OscillatorNode | null = null;
  private gearboxOsc: OscillatorNode | null = null;

  private engineHarmGain: GainNode | null = null;
  private engineUpperGain: GainNode | null = null;
  private engineSubGain: GainNode | null = null;
  private engineWhineGain: GainNode | null = null;
  private engineWhineHarmGain: GainNode | null = null;
  private gearboxGain: GainNode | null = null;
  private driveGain: GainNode | null = null;
  private exhaustShaper: WaveShaperNode | null = null;

  private engineFilter: BiquadFilterNode | null = null;
  private exhaustChestFilter: BiquadFilterNode | null = null;
  private exhaustBarkFilter: BiquadFilterNode | null = null;
  private exhaustScreamFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private intakeNode: AudioBufferSourceNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private intakeGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;

  private tireNoiseNode: AudioBufferSourceNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private tireFilterB: BiquadFilterNode | null = null;
  private tireScrubFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;
  private tireGainB: GainNode | null = null;
  private tireScrubGain: GainNode | null = null;

  private windNoiseNode: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private curbOsc: OscillatorNode | null = null;
  private curbGain: GainNode | null = null;
  private curbHarmOsc: OscillatorNode | null = null;
  private curbHarmFilter: BiquadFilterNode | null = null;
  private curbHarmGain: GainNode | null = null;

  private gravelHighNode: AudioBufferSourceNode | null = null;
  private gravelHighFilter: BiquadFilterNode | null = null;
  private gravelHighGain: GainNode | null = null;

  private grassNode: AudioBufferSourceNode | null = null;
  private grassFilter: BiquadFilterNode | null = null;
  private grassGain: GainNode | null = null;

  private muted = false;
  private active = false;
  private burbleCooldown = 0;
  private bovCooldown = 0;
  private prevThrottle = 0;
  private suspendTimer: number | null = null;

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.setupGraph();
      } catch {
        return;
      }
    }
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.currentModelKey) {
      this.ensureSampleBankLoaded(this.currentModelKey);
    }
  }

  private async fetchAudioBuffer(url: string): Promise<AudioBuffer | null> {
    if (!this.ctx || typeof fetch === 'undefined') return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      // Guard against Vite SPA dev-server returning index.html with 200 OK for missing .ogg files
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html') || ct.includes('application/json')) return null;
      const arr = await res.arrayBuffer();
      if (arr.byteLength < 64) return null;
      return await this.ctx.decodeAudioData(arr);
    } catch {
      return null;
    }
  }

  private ensureSampleBankLoaded(modelKey: CarModelKey): void {
    // External public/sounds/*/*.ogg banks are not bundled in this repository; run procedural Web Audio directly.
    if (!HAS_EXTERNAL_OGG_BANKS || !this.ctx) return;
    const sampleDir = ENGINE_PROFILES[modelKey].sampleDir;
    if (this.sampleBanks.has(sampleDir) || this.loadingBanks.has(sampleDir)) return;
    this.loadingBanks.add(sampleDir);

    const base = `/sounds/${sampleDir}`;
    void Promise.all([
      this.fetchAudioBuffer(`${base}/idle.ogg`),
      this.fetchAudioBuffer(`${base}/low.ogg`),
      this.fetchAudioBuffer(`${base}/mid.ogg`),
      this.fetchAudioBuffer(`${base}/high.ogg`),
      this.fetchAudioBuffer(`${base}/backfire.ogg`),
      this.fetchAudioBuffer(`${base}/skid.ogg`),
    ])
      .then(([idle, low, mid, high, backfire, skid]) => {
        const bank: CarSampleBank = {
          idle,
          low,
          mid,
          high,
          backfire,
          skid,
          hasEngineLoops: Boolean(idle || low || mid || high),
        };
        this.sampleBanks.set(sampleDir, bank);
        if (this.currentModelKey && ENGINE_PROFILES[this.currentModelKey].sampleDir === sampleDir) {
          this.mountActiveSampleBank(sampleDir);
        }
      })
      .finally(() => {
        this.loadingBanks.delete(sampleDir);
      });
  }

  private stopMountedSamples(): void {
    for (const key of ['idle', 'low', 'mid', 'high'] as const) {
      const layer = this.sampleLayers[key];
      if (!layer) continue;
      try {
        layer.src.stop();
        layer.src.disconnect();
        layer.gain.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
      delete this.sampleLayers[key];
    }
    if (this.skidSampleSrc) {
      try {
        this.skidSampleSrc.stop();
        this.skidSampleSrc.disconnect();
      } catch {
        // Ignore
      }
      this.skidSampleSrc = null;
    }
    if (this.skidSampleGain) {
      try {
        this.skidSampleGain.disconnect();
      } catch {
        // Ignore
      }
      this.skidSampleGain = null;
    }
    this.activeSampleCarDir = null;
  }

  private mountActiveSampleBank(sampleDir: string): void {
    if (!this.ctx || !this.sampleEngineBus || !this.cameraFilter) return;
    if (this.activeSampleCarDir === sampleDir) return;
    this.stopMountedSamples();
    const bank = this.sampleBanks.get(sampleDir);
    if (!bank) return;

    const ctx = this.ctx;
    const anchors: Record<'idle' | 'low' | 'mid' | 'high', number> = {
      idle: 0.10,
      low: 0.34,
      mid: 0.62,
      high: 0.88,
    };

    for (const key of ['idle', 'low', 'mid', 'high'] as const) {
      const buf = bank[key];
      if (!buf) continue;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(this.sampleEngineBus);
      src.start();
      this.sampleLayers[key] = { src, gain, anchor: anchors[key] };
    }

    if (bank.skid) {
      const skidSrc = ctx.createBufferSource();
      skidSrc.buffer = bank.skid;
      skidSrc.loop = true;
      const skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      skidSrc.connect(skidGain);
      skidGain.connect(this.cameraFilter);
      skidSrc.start();
      this.skidSampleSrc = skidSrc;
      this.skidSampleGain = skidGain;
    }

    this.activeSampleCarDir = sampleDir;
  }

  private applyModelWave(modelKey: CarModelKey): void {
    if (!this.ctx || this.currentModelKey === modelKey) return;
    this.currentModelKey = modelKey;
    const profile = ENGINE_PROFILES[modelKey];
    const wave = this.waves[profile.wave];
    if (wave) {
      if (this.engineOscMain) this.engineOscMain.setPeriodicWave(wave);
      if (this.engineOscBankB) this.engineOscBankB.setPeriodicWave(wave);
    }
    this.ensureSampleBankLoaded(modelKey);
    if (this.sampleBanks.has(profile.sampleDir)) {
      this.mountActiveSampleBank(profile.sampleDir);
    } else {
      this.stopMountedSamples();
    }
  }

  private setupGraph(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;

    this.waves = {
      v6: buildEnginePeriodicWave(ctx, 'v6'),
      v8: buildEnginePeriodicWave(ctx, 'v8'),
      v10: buildEnginePeriodicWave(ctx, 'v10'),
      i6: buildEnginePeriodicWave(ctx, 'i6'),
      v12: buildEnginePeriodicWave(ctx, 'v12'),
    };

    // Master bus -> gentle dynamics compressor -> destination
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.36 * this.masterVolume;

    // Camera-dependent master low-pass filter (cockpit/dash muffled interior vs exterior open exhaust)
    this.cameraFilter = ctx.createBiquadFilter();
    this.cameraFilter.type = 'lowpass';
    this.cameraFilter.frequency.value = DEFAULT_ACOUSTICS.exteriorCutoffHz;
    this.cameraFilter.Q.value = 0.85;
    this.cameraFilter.connect(this.masterGain);

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -10;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4.2;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.14;

    const dryBus = ctx.createGain();
    dryBus.gain.value = 0.88;
    this.masterGain.connect(dryBus);
    dryBus.connect(this.compressor);

    try {
      const convolver = ctx.createConvolver();
      convolver.buffer = createOpenAirImpulseResponse(ctx, 0.045);
      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.16;
      this.masterGain.connect(convolver);
      convolver.connect(wetGain);
      wetGain.connect(this.compressor);
    } catch {
      // Dry bus alone remains active
    }

    this.compressor.connect(ctx.destination);

    // Shared white-noise buffer
    const bufferSize = ctx.sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = noiseBuffer;

    // Engine voice: Dual detuned cylinder banks -> soft-clip saturation -> throttle LP + 3-band formant body -> cameraFilter
    this.driveGain = ctx.createGain();
    this.driveGain.gain.value = 1.0;

    this.exhaustShaper = ctx.createWaveShaper();
    this.exhaustShaper.curve = makeSoftClipCurve(2.6);
    this.exhaustShaper.oversample = '2x';

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 340;
    this.engineFilter.Q.value = 2.4;

    this.exhaustChestFilter = ctx.createBiquadFilter();
    this.exhaustChestFilter.type = 'peaking';
    this.exhaustChestFilter.frequency.value = 132;
    this.exhaustChestFilter.Q.value = 1.1;
    this.exhaustChestFilter.gain.value = 7.0;

    this.exhaustBarkFilter = ctx.createBiquadFilter();
    this.exhaustBarkFilter.type = 'peaking';
    this.exhaustBarkFilter.frequency.value = 440;
    this.exhaustBarkFilter.Q.value = 1.3;
    this.exhaustBarkFilter.gain.value = 5.0;

    this.exhaustScreamFilter = ctx.createBiquadFilter();
    this.exhaustScreamFilter.type = 'peaking';
    this.exhaustScreamFilter.frequency.value = 1350;
    this.exhaustScreamFilter.Q.value = 1.8;
    this.exhaustScreamFilter.gain.value = 4.5;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;

    // Shared sample bus fed into engineFilter (gets throttle-load LP + cameraFilter automatically!)
    this.sampleEngineBus = ctx.createGain();
    this.sampleEngineBus.gain.value = 0;
    this.sampleEngineBus.connect(this.engineFilter);

    this.engineOscMain = ctx.createOscillator();
    this.engineOscMain.frequency.value = 60;

    this.engineOscBankB = ctx.createOscillator();
    this.engineOscBankB.frequency.value = 60.5;
    const bankBGain = ctx.createGain();
    bankBGain.gain.value = 0.62;

    this.engineOscHarm = ctx.createOscillator();
    this.engineOscHarm.type = 'triangle';
    this.engineOscHarm.frequency.value = 120;

    this.engineOscUpper = ctx.createOscillator();
    this.engineOscUpper.type = 'sawtooth';
    this.engineOscUpper.frequency.value = 180;

    this.engineOscSub = ctx.createOscillator();
    this.engineOscSub.type = 'sine';
    this.engineOscSub.frequency.value = 30;

    this.engineOscWhine = ctx.createOscillator();
    this.engineOscWhine.type = 'sine';
    this.engineOscWhine.frequency.value = 800;

    this.engineOscWhineHarm = ctx.createOscillator();
    this.engineOscWhineHarm.type = 'triangle';
    this.engineOscWhineHarm.frequency.value = 1200;

    this.gearboxOsc = ctx.createOscillator();
    this.gearboxOsc.type = 'triangle';
    this.gearboxOsc.frequency.value = 420;

    this.engineHarmGain = ctx.createGain();
    this.engineHarmGain.gain.value = 0.44;

    this.engineUpperGain = ctx.createGain();
    this.engineUpperGain.gain.value = 0.16;

    this.engineSubGain = ctx.createGain();
    this.engineSubGain.gain.value = 0.35;

    this.engineWhineGain = ctx.createGain();
    this.engineWhineGain.gain.value = 0;

    this.engineWhineHarmGain = ctx.createGain();
    this.engineWhineHarmGain.gain.value = 0;

    this.gearboxGain = ctx.createGain();
    this.gearboxGain.gain.value = 0;

    // Throttle-gated intake airbox roar into exhaust shaper
    this.intakeNode = ctx.createBufferSource();
    this.intakeNode.buffer = noiseBuffer;
    this.intakeNode.loop = true;

    this.intakeFilter = ctx.createBiquadFilter();
    this.intakeFilter.type = 'bandpass';
    this.intakeFilter.frequency.value = 540;
    this.intakeFilter.Q.value = 1.6;

    this.intakeGain = ctx.createGain();
    this.intakeGain.gain.value = 0;

    this.engineOscMain.connect(this.driveGain);
    this.engineOscBankB.connect(bankBGain);
    bankBGain.connect(this.driveGain);
    this.engineOscHarm.connect(this.engineHarmGain);
    this.engineHarmGain.connect(this.driveGain);
    this.engineOscUpper.connect(this.engineUpperGain);
    this.engineUpperGain.connect(this.driveGain);
    this.engineOscSub.connect(this.engineSubGain);
    this.engineSubGain.connect(this.driveGain);

    this.intakeNode.connect(this.intakeFilter);
    this.intakeFilter.connect(this.intakeGain);
    this.intakeGain.connect(this.driveGain);

    this.driveGain.connect(this.exhaustShaper);
    this.exhaustShaper.connect(this.engineFilter);
    this.engineFilter.connect(this.exhaustChestFilter);
    this.exhaustChestFilter.connect(this.exhaustBarkFilter);
    this.exhaustBarkFilter.connect(this.exhaustScreamFilter);
    this.exhaustScreamFilter.connect(this.engineGain);
    this.engineGain.connect(this.cameraFilter);

    // Direct clean path for turbo/electric inverter whine & straight-cut gearbox whine
    // (gearbox connects straight to masterGain so it remains clearly audible inside cockpit!)
    this.engineOscWhine.connect(this.engineWhineGain);
    this.engineWhineGain.connect(this.cameraFilter);
    this.engineOscWhineHarm.connect(this.engineWhineHarmGain);
    this.engineWhineHarmGain.connect(this.cameraFilter);
    this.gearboxOsc.connect(this.gearboxGain);
    this.gearboxGain.connect(this.masterGain);

    this.applyModelWave('ferrari');

    this.engineOscMain.start();
    this.engineOscBankB.start();
    this.engineOscHarm.start();
    this.engineOscUpper.start();
    this.engineOscSub.start();
    this.engineOscWhine.start();
    this.engineOscWhineHarm.start();
    this.gearboxOsc.start();
    this.intakeNode.start();

    // Tire screech: dual detuned slick resonant bands + low 240 Hz rubber scrub bed
    this.tireNoiseNode = ctx.createBufferSource();
    this.tireNoiseNode.buffer = noiseBuffer;
    this.tireNoiseNode.loop = true;

    this.tireFilter = ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 920;
    this.tireFilter.Q.value = 5.2;

    this.tireFilterB = ctx.createBiquadFilter();
    this.tireFilterB.type = 'bandpass';
    this.tireFilterB.frequency.value = 1480;
    this.tireFilterB.Q.value = 6.0;

    this.tireScrubFilter = ctx.createBiquadFilter();
    this.tireScrubFilter.type = 'bandpass';
    this.tireScrubFilter.frequency.value = 240;
    this.tireScrubFilter.Q.value = 1.4;

    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0;

    this.tireGainB = ctx.createGain();
    this.tireGainB.gain.value = 0;

    this.tireScrubGain = ctx.createGain();
    this.tireScrubGain.gain.value = 0;

    this.tireNoiseNode.connect(this.tireFilter);
    this.tireFilter.connect(this.tireGain);
    this.tireGain.connect(this.cameraFilter);

    this.tireNoiseNode.connect(this.tireFilterB);
    this.tireFilterB.connect(this.tireGainB);
    this.tireGainB.connect(this.cameraFilter);

    this.tireNoiseNode.connect(this.tireScrubFilter);
    this.tireScrubFilter.connect(this.tireScrubGain);
    this.tireScrubGain.connect(this.cameraFilter);
    this.tireNoiseNode.start();

    // High-band gravel stone patter
    this.gravelHighNode = ctx.createBufferSource();
    this.gravelHighNode.buffer = noiseBuffer;
    this.gravelHighNode.loop = true;

    this.gravelHighFilter = ctx.createBiquadFilter();
    this.gravelHighFilter.type = 'bandpass';
    this.gravelHighFilter.frequency.value = 2400;
    this.gravelHighFilter.Q.value = 1.1;

    this.gravelHighGain = ctx.createGain();
    this.gravelHighGain.gain.value = 0;

    this.gravelHighNode.connect(this.gravelHighFilter);
    this.gravelHighFilter.connect(this.gravelHighGain);
    this.gravelHighGain.connect(this.cameraFilter);
    this.gravelHighNode.start();

    // Dedicated grass swish bandpass noise channel (soft rustle distinct from gravel stone patter)
    this.grassNode = ctx.createBufferSource();
    this.grassNode.buffer = noiseBuffer;
    this.grassNode.loop = true;

    this.grassFilter = ctx.createBiquadFilter();
    this.grassFilter.type = 'bandpass';
    this.grassFilter.frequency.value = 780;
    this.grassFilter.Q.value = 0.9;

    this.grassGain = ctx.createGain();
    this.grassGain.gain.value = 0;

    this.grassNode.connect(this.grassFilter);
    this.grassFilter.connect(this.grassGain);
    this.grassGain.connect(this.cameraFilter);
    this.grassNode.start();

    // Aerodynamic high-speed wind rush layer (starts at ~140 km/h)
    this.windNoiseNode = ctx.createBufferSource();
    this.windNoiseNode.buffer = noiseBuffer;
    this.windNoiseNode.loop = true;

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 420;
    this.windFilter.Q.value = 0.7;

    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;

    this.windNoiseNode.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.cameraFilter);
    this.windNoiseNode.start();

    // Dedicated corrugated FIA curb rumble oscillator + punchy 2nd harmonic
    this.curbOsc = ctx.createOscillator();
    this.curbOsc.type = 'triangle';
    this.curbOsc.frequency.value = 34;

    this.curbGain = ctx.createGain();
    this.curbGain.gain.value = 0;

    this.curbOsc.connect(this.curbGain);
    this.curbGain.connect(this.masterGain);
    this.curbOsc.start();

    this.curbHarmOsc = ctx.createOscillator();
    this.curbHarmOsc.type = 'sawtooth';
    this.curbHarmOsc.frequency.value = 68;

    this.curbHarmFilter = ctx.createBiquadFilter();
    this.curbHarmFilter.type = 'lowpass';
    this.curbHarmFilter.frequency.value = 220;

    this.curbHarmGain = ctx.createGain();
    this.curbHarmGain.gain.value = 0;

    this.curbHarmOsc.connect(this.curbHarmFilter);
    this.curbHarmFilter.connect(this.curbHarmGain);
    this.curbHarmGain.connect(this.masterGain);
    this.curbHarmOsc.start();
  }

  setCameraMode(mode: AudioCameraMode): void {
    this.cameraMode = mode;
    if (!this.ctx || !this.cameraFilter || !this.currentModelKey) return;
    const p = ENGINE_PROFILES[this.currentModelKey];
    const cutoff =
      mode === 'cockpit' || mode === 'dash'
        ? p.cockpitCutoffHz
        : mode === 'hood'
          ? p.hoodCutoffHz
          : p.exteriorCutoffHz;
    this.cameraFilter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.06);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.36 * this.masterVolume,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  setMasterVolume(vol01: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol01));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(0.36 * this.masterVolume, this.ctx.currentTime, 0.04);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  private silenceContinuous(now: number): void {
    this.engineGain?.gain.setTargetAtTime(0, now, 0.06);
    this.sampleEngineBus?.gain.setTargetAtTime(0, now, 0.06);
    this.skidSampleGain?.gain.setTargetAtTime(0, now, 0.05);
    this.engineWhineGain?.gain.setTargetAtTime(0, now, 0.06);
    this.engineWhineHarmGain?.gain.setTargetAtTime(0, now, 0.06);
    this.gearboxGain?.gain.setTargetAtTime(0, now, 0.06);
    this.intakeGain?.gain.setTargetAtTime(0, now, 0.05);
    this.tireGain?.gain.setTargetAtTime(0, now, 0.05);
    this.tireGainB?.gain.setTargetAtTime(0, now, 0.05);
    this.tireScrubGain?.gain.setTargetAtTime(0, now, 0.05);
    this.windGain?.gain.setTargetAtTime(0, now, 0.05);
    this.curbGain?.gain.setTargetAtTime(0, now, 0.04);
    this.curbHarmGain?.gain.setTargetAtTime(0, now, 0.04);
    this.gravelHighGain?.gain.setTargetAtTime(0, now, 0.04);
    this.grassGain?.gain.setTargetAtTime(0, now, 0.04);
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!this.ctx) return;

    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }

    if (active) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } else {
      this.silenceContinuous(this.ctx.currentTime);
      // Suspend AudioContext cleanly after fade-out while paused / in menus
      this.suspendTimer = window.setTimeout(() => {
        this.suspendTimer = null;
        if (!this.active && this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      }, 240);
    }
  }

  updateContinuous(
    rpm: number,
    maxRpm: number,
    throttle: number,
    tireSlipIntensity: number,
    onGravel: boolean,
    speedKmh = 0,
    onCurb = false,
    _bodyStyle: 'supercar' | 'gt' | 'drift' = 'supercar',
    modelKey: CarModelKey = 'ferrari',
    slipstreamFactor = 0,
    cameraMode?: AudioCameraMode,
    onGrass = false,
    shiftCutActive = false,
    downshiftBlipActive = false,
    absActive = false,
    brakeApplied = 0,
  ): void {
    if (cameraMode) this.cameraMode = cameraMode;
    if (
      !this.ctx ||
      !this.engineOscMain ||
      !this.engineOscHarm ||
      !this.engineFilter ||
      !this.engineGain ||
      !this.tireGain ||
      !this.tireFilter
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!this.active || this.muted) {
      this.silenceContinuous(now);
      this.prevThrottle = throttle;
      return;
    }

    this.applyModelWave(modelKey);
    const p = ENGINE_PROFILES[modelKey];
    const rpmNorm = Math.max(0, Math.min(1, rpm / Math.max(1000, maxRpm)));
    const layers = computeRpmLayerWeights(rpmNorm);
    const loadProfile = computeLoadAudioProfile(
      rpmNorm,
      throttle,
      speedKmh,
      shiftCutActive && !p.isElectric,
      downshiftBlipActive && !p.isElectric,
    );
    const isInterior = this.cameraMode === 'cockpit' || this.cameraMode === 'dash';
    const isHood = this.cameraMode === 'hood';

    if (this.bovCooldown > 0) this.bovCooldown -= 0.016;

    // Camera-dependent master acoustic filter & gearbox transmission whine balance
    const camCutoff = isInterior
      ? p.cockpitCutoffHz
      : isHood
        ? p.hoodCutoffHz
        : p.exteriorCutoffHz;
    this.cameraFilter?.frequency.setTargetAtTime(camCutoff, now, 0.06);
    const extFactor = isInterior ? 0.75 : 1.0;

    // Subtle ~18 Hz rev-limiter bounce on combustion engines near fuel cut
    const limiterCut =
      !p.isElectric && rpmNorm > 0.965 && throttle > 0.5
        ? 0.42 + 0.58 * (Math.sin(now * 113.1) > 0 ? 1 : 0)
        : 1.0;

    // Throttle-load & overrun-coupled dynamic filter (open on load/blip, resonant narrow on overrun)
    const overrunFlutter =
      !p.isElectric && loadProfile.overrunFactor > 0.01
        ? 1 + 0.12 * loadProfile.overrunFactor * Math.sin(now * Math.PI * 2 * loadProfile.overrunFlutterHz)
        : 1.0;
    this.engineFilter.frequency.setTargetAtTime(
      Math.max(
        180,
        (p.filterMin + rpmNorm * p.filterSpan + throttle * p.throttleFilterBoost) *
          loadProfile.filterMult *
          overrunFlutter,
      ),
      now,
      shiftCutActive ? 0.015 : 0.032,
    );
    this.engineFilter.Q.setTargetAtTime(p.filterQ + loadProfile.filterQBoost, now, 0.04);
    this.exhaustChestFilter?.gain.setTargetAtTime(
      7.0 + loadProfile.overrunFactor * 2.5 * Math.sin(now * Math.PI * 2 * loadProfile.overrunFlutterHz),
      now,
      0.03,
    );
    this.exhaustScreamFilter?.frequency.setTargetAtTime(980 + rpmNorm * 1150, now, 0.05);

    const activeBank = this.sampleBanks.get(p.sampleDir);
    const useSampleEngine = Boolean(activeBank?.hasEngineLoops && this.activeSampleCarDir === p.sampleDir);
    const engineSmooth = shiftCutActive ? 0.015 : 0.03;

    if (useSampleEngine && this.sampleEngineBus) {
      // Seamless multi-layer .ogg RPM crossfading with subtle playbackRate pitching
      const loadGain = (0.58 + 0.42 * throttle) * limiterCut * loadProfile.gainMult;
      this.sampleEngineBus.gain.setTargetAtTime(loadGain, now, engineSmooth);
      for (const key of ['idle', 'low', 'mid', 'high'] as const) {
        const layer = this.sampleLayers[key];
        if (!layer) continue;
        layer.gain.gain.setTargetAtTime(layers[key] * 0.92, now, 0.04);
        layer.src.playbackRate.setTargetAtTime(
          computeLayerPlaybackRate(rpmNorm, layer.anchor),
          now,
          0.035,
        );
      }
      // Mute procedural combustion layers while .ogg sample bank handles engine voice
      this.driveGain?.gain.setTargetAtTime(0, now, 0.04);
      this.engineGain.gain.setTargetAtTime(0, now, 0.04);
    } else {
      // Rich procedural multi-layer fallback modulated smoothly by RPM & load/overrun weights
      this.sampleEngineBus?.gain.setTargetAtTime(0, now, 0.04);
      const baseFreq = p.baseMin + rpmNorm * p.baseSpan;
      this.engineOscMain.frequency.setTargetAtTime(baseFreq, now, 0.022);
      this.engineOscBankB?.frequency.setTargetAtTime(baseFreq * p.bankBDetune, now, 0.022);
      this.engineOscHarm.frequency.setTargetAtTime(
        p.isElectric ? p.whineMin + rpmNorm * p.whineSpan : baseFreq * p.harmMult,
        now,
        0.024,
      );
      this.engineOscUpper?.frequency.setTargetAtTime(baseFreq * p.upperMult, now, 0.024);
      this.engineOscSub?.frequency.setTargetAtTime(baseFreq * p.subMult, now, 0.026);

      const lowEndBlend = Math.min(1, layers.idle * 0.9 + layers.low * 1.0 + layers.mid * 0.65 + layers.high * 0.45);
      const midBlend = Math.min(1, layers.idle * 0.35 + layers.low * 0.8 + layers.mid * 1.0 + layers.high * 0.85);
      const highBlend = Math.min(1, layers.mid * 0.55 + layers.high * 1.0);

      this.engineSubGain?.gain.setTargetAtTime(p.subGain * lowEndBlend, now, 0.04);
      this.engineHarmGain?.gain.setTargetAtTime(p.harmGain * midBlend, now, 0.04);
      this.engineUpperGain?.gain.setTargetAtTime(
        p.upperGain * (0.28 + Math.max(throttle, rpmNorm) * 0.72) * (0.4 + 0.6 * highBlend),
        now,
        0.04,
      );

      this.driveGain?.gain.setTargetAtTime(
        (p.driveBase + throttle * p.driveThrottle) * limiterCut * loadProfile.driveMult,
        now,
        engineSmooth,
      );
      this.engineGain.gain.setTargetAtTime(
        (p.engineGainBase + throttle * p.engineGainThrottle + rpmNorm * p.engineGainRpm) *
          limiterCut *
          loadProfile.gainMult,
        now,
        engineSmooth,
      );
    }

    // Turbo spool / multi-harmonic electric motor inverter whine (Porsche Mission X)
    if (p.whineSpan > 0 && this.engineOscWhine && this.engineWhineGain) {
      const whineFreq = p.whineMin + rpmNorm * p.whineSpan;
      this.engineOscWhine.frequency.setTargetAtTime(whineFreq, now, 0.035);
      const whineAmt =
        p.whineGainBase + throttle * p.whineGainThrottle + throttle * rpmNorm * p.whineGainRpm;
      this.engineWhineGain.gain.setTargetAtTime(whineAmt, now, 0.04);

      if (this.engineOscWhineHarm && this.engineWhineHarmGain) {
        if (p.isElectric) {
          // Layered high-frequency electric harmonic (perfect fifth above inverter fundamental)
          this.engineOscWhineHarm.frequency.setTargetAtTime(whineFreq * 1.5, now, 0.035);
          this.engineWhineHarmGain.gain.setTargetAtTime(
            whineAmt * (0.28 + 0.35 * rpmNorm),
            now,
            0.04,
          );
        } else {
          this.engineWhineHarmGain.gain.setTargetAtTime(0, now, 0.05);
        }
      }
    } else {
      this.engineWhineGain?.gain.setTargetAtTime(0, now, 0.05);
      this.engineWhineHarmGain?.gain.setTargetAtTime(0, now, 0.05);
    }

    // Throttle- & blip-gated intake airbox roar
    if (this.intakeFilter && this.intakeGain) {
      this.intakeFilter.frequency.setTargetAtTime(
        p.intakeFreqMin + rpmNorm * p.intakeFreqSpan,
        now,
        0.04,
      );
      this.intakeGain.gain.setTargetAtTime(
        p.intakeGain * Math.max(throttle, downshiftBlipActive ? 0.8 : 0) * loadProfile.intakeMult * (0.3 + 0.7 * rpmNorm) * limiterCut,
        now,
        engineSmooth,
      );
    }

    // Speed-coupled straight-cut sequential gearbox whine (clearly boosted in cockpit/dash POV)
    if (this.gearboxOsc && this.gearboxGain) {
      const spdNorm = Math.max(0, Math.min(1, speedKmh / 360));
      const camGearBoost = isInterior ? p.cockpitGearboxBoost : isHood ? 1.35 : 0.85;
      this.gearboxOsc.frequency.setTargetAtTime(380 + speedKmh * 4.5, now, 0.04);
      this.gearboxGain.gain.setTargetAtTime(
        speedKmh > 18
          ? p.gearboxGain * camGearBoost * (0.25 + 0.75 * spdNorm) * (0.45 + 0.55 * throttle)
          : 0,
        now,
        0.05,
      );
    }

    // Turbo blow-off flutter on lift-off
    if (
      p.hasBov &&
      this.prevThrottle > 0.52 &&
      throttle < 0.14 &&
      rpmNorm > 0.42 &&
      this.bovCooldown <= 0
    ) {
      this.triggerTurboBlowOff(rpmNorm);
      this.bovCooldown = p.bovCooldown ?? 0.35;
    }

    this.prevThrottle = throttle;

    // Off-throttle high-RPM overrun crackle / burble (combustion cars only)
    if (!p.isElectric) {
      if (this.burbleCooldown > 0) {
        this.burbleCooldown -= 0.016;
      } else if (throttle < 0.08 && rpmNorm > 0.62 && speedKmh > 55 && Math.random() < 0.09) {
        this.triggerExhaustCrackle(0.055 + rpmNorm * 0.045, 95 + Math.random() * 65, 0.05);
        this.burbleCooldown = 0.08 + Math.random() * 0.14;
      }
    }

    // Road-roll tarmac hum + 2-stage progressive tire scrub/squeal with 12 Hz ABS chirp modulation
    const slipClamped = Math.max(0, Math.min(1, tireSlipIntensity));
    const offRoadSurface = onGravel || onGrass;
    const roadRollNorm = offRoadSurface ? 0 : Math.max(0, Math.min(1, (speedKmh - 22) / 170));
    const absChirpMod =
      absActive && brakeApplied > 0.4 && !offRoadSurface
        ? 0.78 + 0.22 * Math.sin(now * 75.4)
        : 1.0;
    const squeal = Math.max(0, (slipClamped - 0.22) / 0.78);
    const squealCurve = squeal * squeal * absChirpMod;
    if (onGravel) {
      this.skidSampleGain?.gain.setTargetAtTime(0, now, 0.04);
      this.tireFilter.frequency.setTargetAtTime(360, now, 0.05);
      this.tireFilter.Q.setTargetAtTime(1.1, now, 0.05);
      this.tireGain.gain.setTargetAtTime(slipClamped * 0.22 * extFactor, now, 0.04);
      this.tireGainB?.gain.setTargetAtTime(0, now, 0.04);
      this.tireScrubGain?.gain.setTargetAtTime(slipClamped * 0.10 * extFactor, now, 0.04);
    } else if (onGrass) {
      this.skidSampleGain?.gain.setTargetAtTime(0, now, 0.04);
      this.tireGain.gain.setTargetAtTime(0, now, 0.04);
      this.tireGainB?.gain.setTargetAtTime(0, now, 0.04);
      this.tireScrubGain?.gain.setTargetAtTime(Math.min(1, speedKmh / 110) * 0.065 * extFactor, now, 0.05);
    } else if (this.skidSampleGain && this.skidSampleSrc) {
      this.tireGain.gain.setTargetAtTime(0, now, 0.04);
      this.tireGainB?.gain.setTargetAtTime(0, now, 0.04);
      this.tireScrubGain?.gain.setTargetAtTime(roadRollNorm * 0.032 * extFactor, now, 0.05);
      this.skidSampleGain.gain.setTargetAtTime(slipClamped * 0.34 * extFactor * absChirpMod, now, 0.04);
      this.skidSampleSrc.playbackRate.setTargetAtTime(0.88 + slipClamped * 0.26, now, 0.05);
    } else {
      this.skidSampleGain?.gain.setTargetAtTime(0, now, 0.04);
      this.tireFilter.frequency.setTargetAtTime(920 + slipClamped * 280, now, 0.05);
      this.tireFilter.Q.setTargetAtTime(3.6, now, 0.05);
      this.tireGain.gain.setTargetAtTime(squealCurve * 0.11 * extFactor, now, 0.04);
      this.tireFilterB?.frequency.setTargetAtTime(1480 + slipClamped * 380, now, 0.05);
      this.tireFilterB?.Q.setTargetAtTime(3.6, now, 0.05);
      this.tireGainB?.gain.setTargetAtTime(squealCurve * 0.085 * extFactor, now, 0.04);
      this.tireScrubGain?.gain.setTargetAtTime(
        Math.max(roadRollNorm * 0.032, Math.pow(slipClamped, 0.85) * 0.095) * extFactor,
        now,
        0.04,
      );
    }

    if (this.gravelHighGain && this.gravelHighFilter) {
      const speedNorm = Math.max(0, Math.min(1, speedKmh / 140));
      const patter =
        onGravel && speedKmh > 8
          ? (0.055 + 0.065 * Math.abs(Math.sin(now * 47 + Math.sin(now * 19)))) *
            speedNorm *
            extFactor
          : 0;
      this.gravelHighFilter.frequency.setTargetAtTime(1900 + 900 * speedNorm, now, 0.05);
      this.gravelHighGain.gain.setTargetAtTime(patter, now, 0.03);
    }

    // Soft grass swish rustle (620..1050 Hz, clearly distinct from sharp gravel patter)
    if (this.grassGain && this.grassFilter) {
      const grassNorm = Math.max(0, Math.min(1, speedKmh / 130));
      const swish =
        onGrass && speedKmh > 8
          ? (0.075 + 0.03 * Math.sin(now * 11.5)) * grassNorm * extFactor
          : 0;
      this.grassFilter.frequency.setTargetAtTime(620 + 430 * grassNorm, now, 0.06);
      this.grassGain.gain.setTargetAtTime(swish, now, 0.04);
    }

    // Dedicated corrugated FIA curb rumble voice + punchy 2nd harmonic
    if (this.curbOsc && this.curbGain) {
      if (onCurb && speedKmh > 12) {
        const curbSpeedNorm = Math.max(0, Math.min(1, speedKmh / 180));
        const freq = 22 + curbSpeedNorm * 38;
        this.curbOsc.frequency.setTargetAtTime(freq, now, 0.04);
        this.curbGain.gain.setTargetAtTime(0.11 + curbSpeedNorm * 0.14, now, 0.03);
        this.curbHarmOsc?.frequency.setTargetAtTime(freq * 2.0, now, 0.04);
        this.curbHarmGain?.gain.setTargetAtTime((0.045 + curbSpeedNorm * 0.07) * extFactor, now, 0.03);
      } else {
        this.curbGain.gain.setTargetAtTime(0, now, 0.05);
        this.curbHarmGain?.gain.setTargetAtTime(0, now, 0.05);
      }
    }

    // Subtle aerodynamic wind rush building smoothly from ~95 km/h
    if (this.windGain && this.windFilter) {
      const slipClampedAero = Math.max(0, Math.min(1, slipstreamFactor));
      const aeroNorm = Math.max(0, Math.min(1, (speedKmh - 95) / 225));
      this.windFilter.frequency.setTargetAtTime(
        (380 + aeroNorm * 1080) * (1 - slipClampedAero * 0.18),
        now,
        0.06,
      );
      this.windGain.gain.setTargetAtTime(
        aeroNorm * aeroNorm * 0.14 * (1 - slipClampedAero * 0.32) * extFactor,
        now,
        0.05,
      );
    }
  }

  private triggerTurboBlowOff(rpmNorm: number): void {
    if (!this.ctx || !this.cameraFilter || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(3400, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + 0.18);

    const g = this.ctx.createGain();
    const peak = 0.085 + Math.min(0.075, rpmNorm * 0.075);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.015);
    g.gain.exponentialRampToValueAtTime(peak * 0.45, now + 0.055);
    g.gain.linearRampToValueAtTime(peak * 0.72, now + 0.085);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.cameraFilter);
    src.start(now);
    src.stop(now + 0.2);
  }

  private playSampleBackfire(modelKey: CarModelKey, volume: number, delay = 0): boolean {
    if (!this.ctx || !this.cameraFilter) return false;
    const p = ENGINE_PROFILES[modelKey];
    const bank = this.sampleBanks.get(p.sampleDir);
    if (!bank?.backfire) return false;

    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = bank.backfire;
    src.playbackRate.value =
      p.backfirePitchMin + Math.random() * (p.backfirePitchMax - p.backfirePitchMin);
    const g = this.ctx.createGain();
    g.gain.value = Math.max(0.08, Math.min(1, volume * 2.4));
    src.connect(g);
    g.connect(this.cameraFilter);
    src.start(t0);
    return true;
  }

  private triggerExhaustCrackle(volume: number, freqStart: number, duration: number, delay = 0): void {
    if (!this.ctx || !this.cameraFilter) return;
    const t0 = this.ctx.currentTime + delay;

    const pitchVar = 0.85 + Math.random() * 0.35;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freqStart * pitchVar, t0);
    osc.frequency.exponentialRampToValueAtTime(36, t0 + duration);
    g.gain.setValueAtTime(volume, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(g);
    g.connect(this.cameraFilter);
    osc.start(t0);
    osc.stop(t0 + duration + 0.01);

    if (this.noiseBuffer) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const nf = this.ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.setValueAtTime((980 + Math.random() * 520) * pitchVar, t0);
      nf.Q.value = 1.6;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(volume * 0.75, t0);
      ng.gain.exponentialRampToValueAtTime(0.001, t0 + Math.min(0.045, duration));
      nSrc.connect(nf);
      nf.connect(ng);
      ng.connect(this.cameraFilter);
      nSrc.start(t0);
      nSrc.stop(t0 + Math.min(0.05, duration + 0.01));
    }
  }

  playShiftPop(
    isDownshift = false,
    rpmNorm = 0.7,
    modelKey: CarModelKey = 'ferrari',
    throttle = 1.0,
  ): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.active) return;
    const now = this.ctx.currentTime;
    const intensity = Math.max(0.45, Math.min(1.0, 0.4 + rpmNorm * 0.6));

    if (modelKey === 'porsche') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isDownshift ? 540 : 420, now);
      osc.frequency.exponentialRampToValueAtTime(isDownshift ? 340 : 680, now + 0.07);
      g.gain.setValueAtTime(0.11 * intensity, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.08);
      return;
    }

    if ((modelKey === 'supra' || modelKey === 'bmwm4' || modelKey === 'rb22') && !isDownshift && rpmNorm > 0.6) {
      this.triggerTurboBlowOff(rpmNorm * 0.7);
    }

    if (isDownshift) {
      const blip = this.ctx.createOscillator();
      const bg = this.ctx.createGain();
      blip.type = 'sawtooth';
      blip.frequency.setValueAtTime(95 + rpmNorm * 65, now);
      blip.frequency.exponentialRampToValueAtTime(195 + rpmNorm * 110, now + 0.045);
      blip.frequency.exponentialRampToValueAtTime(110, now + 0.12);
      bg.gain.setValueAtTime(0.15 * intensity, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      blip.connect(bg);
      bg.connect(this.cameraFilter ?? this.masterGain);
      blip.start(now);
      blip.stop(now + 0.14);

      if (!this.playSampleBackfire(modelKey, 0.18 * intensity, 0.03)) {
        this.triggerExhaustCrackle(0.18 * intensity, 155, 0.065, 0.03);
      }
      if (!this.playSampleBackfire(modelKey, 0.14 * intensity, 0.095)) {
        this.triggerExhaustCrackle(0.14 * intensity, 128, 0.06, 0.095);
      }
    } else if (throttle > 0.55) {
      // Full-throttle ignition-cut upshift pop with pitch variation
      if (!this.playSampleBackfire(modelKey, 0.24 * intensity, 0)) {
        this.triggerExhaustCrackle(0.24 * intensity, 155, 0.09);
      }
    } else {
      // Subtle part-throttle shift click
      this.triggerExhaustCrackle(0.08 * intensity, 120, 0.045);
    }
  }

  playImpact(intensity: number): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.active) return;
    const now = this.ctx.currentTime;
    const w = Math.max(0.18, Math.min(1, intensity));

    // Low-end structural thud
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118 * (0.9 + Math.random() * 0.2), now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.19);
    g.gain.setValueAtTime(0.46 * w, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.23);

    // Metallic bodywork crunch layer via filtered noise burst
    if (this.noiseBuffer) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const nf = this.ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.setValueAtTime(420 * (0.85 + Math.random() * 0.3), now);
      nf.frequency.exponentialRampToValueAtTime(160, now + 0.14);
      nf.Q.value = 1.4;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.30 * w, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      nSrc.connect(nf);
      nf.connect(ng);
      ng.connect(this.masterGain);
      nSrc.start(now);
      nSrc.stop(now + 0.16);
    }
  }

  playStartBeep(isGo: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (!isGo) {
      // Crisp FIA red-light tone
      for (const [freq, gainVal] of [
        [440, 0.22],
        [880, 0.08],
      ] as const) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(gainVal, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.16);
      }
    } else {
      // Bright Lights-Out / GO dual-tone
      for (const [freq, gainVal] of [
        [880, 0.24],
        [1318.5, 0.18],
      ] as const) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(gainVal, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + 0.38);
      }
    }
  }

  playLapChime(isFinish = false): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = isFinish ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880.0];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t0 = now + idx * 0.09;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.22, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    });
  }

  dispose(): void {
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    this.stopMountedSamples();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
