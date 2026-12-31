import type { CarModelKey } from '../sim/carSpecs';
import {
  DEFAULT_ACOUSTICS,
  ENGINE_WAVE_HARMONICS,
  ENGINE_WAVE_KINDS,
  getSoundProfileForCar,
  type EngineSoundProfile,
  type EngineWaveKind,
  type SoundProfileId,
} from './audioProfiles';
import {
  SampleBankLoader,
  computeHybridEngineBlend,
  resolveLoopPoints,
  type LoadedSampleBank,
  type SampleEngineLayerKey,
  type SampleLayerMeta,
} from './audioSampleBank';

export type { EngineSoundProfile, EngineWaveKind, SoundProfileId };
export { computeHybridEngineBlend };
export type AudioCameraMode = 'chase' | 'cockpit' | 'dash' | 'hood' | 'bumper';
export type AudioSurfaceKind = 'asphalt' | 'curb' | 'gravel' | 'grass';
export type AudioImpactKind = 'wall' | 'car' | 'none';

export const AI_AUDIO_VOICE_COUNT = 4;
export const IMPACT_MIN_SPEED_MS = 2.5;
const IMPACT_COOLDOWN_SEC = 0.14;
const SPEED_OF_SOUND_MS = 343.0;
export const AI_MAX_AUDIBLE_DIST_M = 95.0;

export interface AiAudioVehicleSample {
  active: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  rpm: number;
  maxRpm: number;
  speedKmh: number;
  throttle?: number;
  modelKey: CarModelKey;
  soundProfile?: SoundProfileId;
}

export interface RpmLayerWeights {
  idle: number;
  low: number;
  mid: number;
  high: number;
}

/** Optional telemetry fields appended to continuous updates (wired by RacingEngine in #T-016). */
export interface AudioContinuousExtra {
  /** Frame delta time in seconds; defaults to 0.016 when omitted. */
  dt?: number;
  /** Explicit sound profile override (defaults to CAR_SOUND_PROFILE_ID[modelKey]). */
  soundProfile?: SoundProfileId;
  /** Active gear index (0 = N, 1..N = forward). */
  gear?: number;
  /** Fine-grained track surface type. */
  surface?: AudioSurfaceKind;
  /** Normalized brake pedal input [0..1] (drives EV/Hybrid regen whine). */
  brakeApplied?: number;
  /** Physics-synchronized ignition/shift cut flag. */
  shiftCutActive?: boolean;
  /** Physics-synchronized rev-limiter flag. */
  revLimiterActive?: boolean;
  /** Brake wheel-lock intensity [0..1]. */
  wheelLockIntensity?: number;
  /** Drive wheel-spin intensity [0..1]. */
  wheelSpinIntensity?: number;
  /** Barrier/wall scrape contact intensity [0..1]. */
  wallScrapeIntensity?: number;
}

/**
 * Zero-GC reusable per-frame audio telemetry payload.
 * Callers (RacingEngine in #T-016) pre-allocate one instance and mutate it in-place each frame.
 */
export interface AudioFrameInput extends AudioContinuousExtra {
  rpm: number;
  maxRpm: number;
  throttle: number;
  tireSlipIntensity: number;
  onGravel: boolean;
  speedKmh?: number;
  onCurb?: boolean;
  bodyStyle?: 'supercar' | 'gt' | 'drift';
  modelKey?: CarModelKey;
  slipstreamFactor?: number;
  cameraMode?: AudioCameraMode;
  /** Listener (active camera) world pose, velocity & right-axis for 0-GC AI proximity/Doppler audio. */
  listenerX?: number;
  listenerZ?: number;
  listenerVx?: number;
  listenerVz?: number;
  listenerHeading?: number;
  listenerRightX?: number;
  listenerRightZ?: number;
  /** Pre-allocated nearest AI rival slots (length up to AI_AUDIO_VOICE_COUNT). */
  aiVehicles?: readonly AiAudioVehicleSample[];
  aiVehicleCount?: number;
}

/** Computes kinetic-energy-proportional impact scaling (proportional to v^2), clamped to [0, 1]. */
export function computeImpactEnergy(impactSpeedMs: number): number {
  if (!Number.isFinite(impactSpeedMs) || impactSpeedMs < IMPACT_MIN_SPEED_MS) return 0;
  const refSpeedMs = 15.0;
  return Math.max(0.06, Math.min(1, (impactSpeedMs * impactSpeedMs) / (refSpeedMs * refSpeedMs)));
}

/**
 * Computes classical Doppler frequency multiplier for a source at offset (dx, dz)
 * with relative velocity (rvx, rvz) = (sourceVel - listenerVel).
 * Approaching sources pitch up (> 1); receding sources pitch down (< 1).
 */
export function computeDopplerPitchRatio(
  dx: number,
  dz: number,
  rvx: number,
  rvz: number,
): number {
  const distSq = dx * dx + dz * dz;
  if (distSq < 1e-4) return 1;
  const dist = Math.sqrt(distSq);
  const ux = dx / dist;
  const uz = dz / dist;
  // Positive radial speed = moving away from listener; negative = approaching
  const vRadial = rvx * ux + rvz * uz;
  // Smooth blend near zero distance to avoid side-by-side sign jitter
  const proximityBlend = Math.min(1, dist / 3.5);
  const clampedRadial = Math.max(-110, Math.min(110, vRadial * proximityBlend));
  const raw = SPEED_OF_SOUND_MS / (SPEED_OF_SOUND_MS + clampedRadial);
  return Math.max(0.72, Math.min(1.38, raw));
}

/**
 * Smooth distance roll-off for pooled AI opponent voices.
 * Strong presence within wheel-to-wheel range (3–25 m) fading smoothly to 0 at `maxDistM`.
 */
export function computeAiDistanceAttenuation(
  distM: number,
  maxDistM = AI_MAX_AUDIBLE_DIST_M,
): number {
  if (!Number.isFinite(distM) || distM < 0 || maxDistM <= 0 || distM >= maxDistM) return 0;
  const distFrac = 1 - distM / maxDistM;
  const invRolloff = 1 / (1 + Math.pow(distM / 18.0, 1.65));
  return Math.max(0, Math.min(1, distFrac * invRolloff));
}

/**
 * Camera-relative stereo pan in [-0.82, 0.82] using the active camera's right vector.
 * Smoothly blends near zero distance to prevent abrupt L/R snapping on close overtakes.
 */
export function computeAiStereoPan(
  dx: number,
  dz: number,
  rightX: number,
  rightZ: number,
  distM: number,
): number {
  if (!Number.isFinite(distM) || distM <= 1e-4) return 0;
  const lateral = (dx * rightX + dz * rightZ) / Math.max(2.6, distM);
  return Math.max(-0.82, Math.min(0.82, lateral * 0.82));
}

/**
 * Aerodynamic pass-by / tire-rush whoosh intensity for close high-speed overtakes.
 */
export function computeAiWhooshGain(distM: number, relSpeedMs: number): number {
  if (!Number.isFinite(distM) || !Number.isFinite(relSpeedMs) || distM >= 26 || relSpeedMs < 5) {
    return 0;
  }
  const prox = Math.max(0, 1 - distM / 26);
  const speedNorm = Math.max(0, Math.min(1, (relSpeedMs - 5) / 42));
  return prox * prox * speedNorm * 0.28;
}

type SampleLayerKey = 'idle' | 'low' | 'mid' | 'high';
const SAMPLE_LAYER_KEYS: readonly SampleLayerKey[] = ['idle', 'low', 'mid', 'high'];

function rpmFadeIn(r: number, a: number, b: number): number {
  if (r <= a) return 0;
  if (r >= b) return 1;
  return Math.sin(((r - a) / (b - a)) * Math.PI * 0.5);
}

function rpmFadeOut(r: number, a: number, b: number): number {
  if (r <= a) return 1;
  if (r >= b) return 0;
  return Math.cos(((r - a) / (b - a)) * Math.PI * 0.5);
}

/**
 * Computes smooth equal-power cosine/sine crossfade weights across 4 overlapping RPM bands.
 * Works identically for seamless sample loops (idle/low/mid/high) and the procedural fallback.
 * Pass a pre-allocated `out` object in hot frame loops for zero heap allocations.
 */
export function computeRpmLayerWeights(
  rpmNormRaw: number,
  out?: RpmLayerWeights,
): RpmLayerWeights {
  const r = Math.max(0, Math.min(1, rpmNormRaw));
  const target = out ?? { idle: 0, low: 0, mid: 0, high: 0 };
  target.idle = rpmFadeOut(r, 0.14, 0.30);
  target.low = Math.min(rpmFadeIn(r, 0.12, 0.28), rpmFadeOut(r, 0.44, 0.60));
  target.mid = Math.min(rpmFadeIn(r, 0.40, 0.56), rpmFadeOut(r, 0.72, 0.86));
  target.high = rpmFadeIn(r, 0.68, 0.84);
  return target;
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

export interface CarSampleBank extends LoadedSampleBank {
  idle: AudioBuffer | null;
  low: AudioBuffer | null;
  mid: AudioBuffer | null;
  high: AudioBuffer | null;
  offload?: AudioBuffer | null;
  backfire: AudioBuffer | null;
  skid: AudioBuffer | null;
  hasEngineLoops: boolean;
  sampleMix?: number;
  layerMeta?: Partial<Record<SampleEngineLayerKey, SampleLayerMeta>>;
  backfireGain?: number;
  skidGain?: number;
}

interface ActiveSampleLayer {
  src: AudioBufferSourceNode;
  gain: GainNode;
  anchor: number;
  gainScale: number;
}

interface AiProximityVoice {
  oscMain: OscillatorNode;
  oscHarm: OscillatorNode;
  harmGain: GainNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  whooshSrc: AudioBufferSourceNode | null;
  whooshFilter: BiquadFilterNode | null;
  whooshGain: GainNode | null;
  panner: StereoPannerNode | null;
  currentWave: EngineWaveKind | null;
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
  const amps = ENGINE_WAVE_HARMONICS[kind];
  const real = new Float32Array(amps.length);
  const imag = new Float32Array(amps.length);
  const isEv = kind === 'ev_single';
  for (let i = 1; i < amps.length; i++) {
    imag[i] = amps[i];
    real[i] = isEv ? amps[i] * 0.04 : amps[i] * (i % 2 === 0 ? 0.18 : -0.08);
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
  private masterLimiter: DynamicsCompressorNode | null = null;
  private waves: Partial<Record<EngineWaveKind, PeriodicWave>> = {};
  private currentModelKey: CarModelKey | null = null;
  private currentProfileId: SoundProfileId | null = null;
  private cameraMode: AudioCameraMode = 'chase';

  // Optional manifest-driven sample banks (0x 404 when public/sounds/manifest.json has no entry)
  private sampleBankLoaderEnabled = true;
  private readonly sampleBankLoader = new SampleBankLoader();
  private readonly sampleBanks = new Map<string, CarSampleBank>();
  private activeSampleCarDir: string | null = null;
  private sampleEngineBus: GainNode | null = null;
  private sampleLayers: Partial<Record<SampleLayerKey, ActiveSampleLayer>> = {};
  private skidSampleSrc: AudioBufferSourceNode | null = null;
  private skidSampleGain: GainNode | null = null;

  // Pre-allocated zero-GC scratch objects reused in the hot audio frame loop
  private readonly rpmLayerScratch: RpmLayerWeights = { idle: 0, low: 0, mid: 0, high: 0 };
  private readonly frameInputScratch: AudioFrameInput = {
    rpm: 0,
    maxRpm: 8000,
    throttle: 0,
    tireSlipIntensity: 0,
    onGravel: false,
    speedKmh: 0,
    onCurb: false,
    bodyStyle: 'supercar',
    modelKey: 'ferrari',
    soundProfile: undefined,
    slipstreamFactor: 0,
    cameraMode: undefined,
    dt: 0.016,
    gear: undefined,
    surface: undefined,
    brakeApplied: undefined,
    shiftCutActive: undefined,
    revLimiterActive: undefined,
    wheelLockIntensity: undefined,
    wheelSpinIntensity: undefined,
    wallScrapeIntensity: undefined,
  };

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
  private silentUnlockBuffer: AudioBuffer | null = null;

  private tireNoiseNode: AudioBufferSourceNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private tireFilterB: BiquadFilterNode | null = null;
  private tireLockFilter: BiquadFilterNode | null = null;
  private tireScrubFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;
  private tireGainB: GainNode | null = null;
  private tireLockGain: GainNode | null = null;
  private tireScrubGain: GainNode | null = null;

  private surfaceNoiseNode: AudioBufferSourceNode | null = null;
  private surfaceBodyFilter: BiquadFilterNode | null = null;
  private surfaceBodyGain: GainNode | null = null;

  private windNoiseNode: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  private curbOsc: OscillatorNode | null = null;
  private curbHarmOsc: OscillatorNode | null = null;
  private curbFilter: BiquadFilterNode | null = null;
  private curbGain: GainNode | null = null;

  private gravelHighNode: AudioBufferSourceNode | null = null;
  private gravelHighFilter: BiquadFilterNode | null = null;
  private gravelHighGain: GainNode | null = null;

  private wallScrapeNoiseNode: AudioBufferSourceNode | null = null;
  private wallScrapeBandA: BiquadFilterNode | null = null;
  private wallScrapeBandB: BiquadFilterNode | null = null;
  private wallScrapeGain: GainNode | null = null;
  private smoothedWallScrape = 0;

  private readonly aiVoices: AiProximityVoice[] = [];

  private muted = false;
  private active = false;
  private pageHidden = false;
  private lifecycleAttached = false;
  private safariUnlockPrimed = false;
  private disposed = false;
  private burbleCooldown = 0;
  private bovCooldown = 0;
  private limiterPopCooldown = 0;
  private revLimiterPhase = 0;
  private impactCooldown = 0;
  private lastImpactTimeSec = -10;
  private lastImpactEnergy = 0;
  private prevThrottle = 0;
  private suspendTimer: number | null = null;

  constructor() {
    this.attachLifecycleListeners();
  }

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      this.enterBackgroundMute(false);
    } else {
      this.exitBackgroundMute();
    }
  };

  private readonly handlePageHide = (): void => {
    this.enterBackgroundMute(true);
  };

  private readonly handlePageShow = (): void => {
    if (typeof document === 'undefined' || !document.hidden) {
      this.exitBackgroundMute();
    }
  };

  private attachLifecycleListeners(): void {
    if (this.lifecycleAttached || typeof window === 'undefined') return;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      this.pageHidden = Boolean(document.hidden);
    }
    window.addEventListener('pagehide', this.handlePageHide);
    window.addEventListener('pageshow', this.handlePageShow);
    this.lifecycleAttached = true;
  }

  private detachLifecycleListeners(): void {
    if (!this.lifecycleAttached || typeof window === 'undefined') return;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    window.removeEventListener('pagehide', this.handlePageHide);
    window.removeEventListener('pageshow', this.handlePageShow);
    this.lifecycleAttached = false;
  }

  private isContextPaused(): boolean {
    if (!this.ctx) return false;
    const state = this.ctx.state as string;
    return state === 'suspended' || state === 'interrupted';
  }

  /** Returns true when Safari/iOS or autoplay policy still requires a user-gesture unlock/resume. */
  needsUnlock(): boolean {
    if (this.disposed) return false;
    if (!this.ctx) return true;
    const state = this.ctx.state as string;
    return !this.safariUnlockPrimed || state === 'suspended' || state === 'interrupted';
  }

  private primeSilentSample(): void {
    if (!this.ctx) return;
    try {
      if (!this.silentUnlockBuffer) {
        this.silentUnlockBuffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      }
      const src = this.ctx.createBufferSource();
      src.buffer = this.silentUnlockBuffer;
      src.connect(this.ctx.destination);
      src.start(0);
      this.safariUnlockPrimed = true;
    } catch {
      // Ignore if AudioContext is closed or unavailable
    }
  }

  private enterBackgroundMute(immediateSuspend: boolean): void {
    this.pageHidden = true;
    if (!this.ctx) return;
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    const now = this.ctx.currentTime;
    this.masterGain?.gain.setTargetAtTime(0, now, 0.012);
    this.silenceContinuous(now);
    if (immediateSuspend) {
      if ((this.ctx.state as string) === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    } else {
      this.suspendTimer = window.setTimeout(() => {
        this.suspendTimer = null;
        if (this.pageHidden && this.ctx && (this.ctx.state as string) === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      }, 90);
    }
  }

  private exitBackgroundMute(): void {
    this.pageHidden = false;
    if (!this.ctx) return;
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    this.masterGain?.gain.setTargetAtTime(
      this.muted ? 0 : 0.36 * this.masterVolume,
      this.ctx.currentTime,
      0.03,
    );
    if (this.active && !this.muted && this.isContextPaused()) {
      this.ctx.resume().catch(() => {});
    }
  }

  unlock(): void {
    if (typeof window === 'undefined' || this.disposed) return;
    this.attachLifecycleListeners();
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
    if (this.ctx) {
      const state = this.ctx.state as string;
      if (state === 'interrupted') {
        this.safariUnlockPrimed = false;
      }
      if (!this.safariUnlockPrimed) {
        this.primeSilentSample();
      }
      if ((state === 'suspended' || state === 'interrupted') && !this.pageHidden) {
        this.ctx.resume().catch(() => {});
      }
    }
    if (this.currentModelKey) {
      this.ensureSampleBankLoaded(this.currentModelKey);
    }
  }

  private touchSampleBank(sampleDir: string): void {
    const existing = this.sampleBanks.get(sampleDir);
    if (!existing) return;
    this.sampleBanks.delete(sampleDir);
    this.sampleBanks.set(sampleDir, existing);
    this.sampleBankLoader.touchCachedBank(sampleDir);
  }

  private evictOldestSampleBanks(): void {
    const maxBanks = 4;
    if (this.sampleBanks.size <= maxBanks) return;
    for (const key of this.sampleBanks.keys()) {
      if (this.sampleBanks.size <= maxBanks) break;
      if (key === this.activeSampleCarDir) continue;
      this.sampleBanks.delete(key);
    }
  }

  /**
   * Registers a pre-decoded sample bank for a car sample directory (used by #T-017 manifest loader).
   */
  registerSampleBank(sampleDir: string, bank: CarSampleBank): void {
    if (this.sampleBanks.has(sampleDir)) {
      this.sampleBanks.delete(sampleDir);
    }
    this.sampleBanks.set(sampleDir, bank);
    this.sampleBankLoader.touchCachedBank(sampleDir);
    if (this.currentModelKey) {
      const currentProfile = getSoundProfileForCar(
        this.currentModelKey,
        this.currentProfileId ?? undefined,
      );
      if (currentProfile.sampleDir === sampleDir) {
        this.mountActiveSampleBank(sampleDir);
      }
    }
    this.evictOldestSampleBanks();
  }

  private ensureSampleBankLoaded(modelKey: CarModelKey): void {
    if (!this.sampleBankLoaderEnabled || !this.ctx || this.disposed) return;
    const profile = getSoundProfileForCar(modelKey, this.currentProfileId ?? undefined);
    if (this.sampleBanks.has(profile.sampleDir)) {
      this.touchSampleBank(profile.sampleDir);
      this.mountActiveSampleBank(profile.sampleDir);
      return;
    }
    const ctx = this.ctx;
    const expectedDir = profile.sampleDir;
    void this.sampleBankLoader
      .loadBankForCar(ctx, {
        profileId: profile.id,
        modelKey,
        sampleDir: expectedDir,
      })
      .then((bank) => {
        if (!bank || this.disposed || !this.ctx) return;
        this.registerSampleBank(expectedDir, bank);
      });
  }

  private stopMountedSamples(): void {
    for (let i = 0; i < SAMPLE_LAYER_KEYS.length; i++) {
      const key = SAMPLE_LAYER_KEYS[i];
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
    const anchors: Record<SampleLayerKey, number> = {
      idle: 0.10,
      low: 0.34,
      mid: 0.62,
      high: 0.88,
    };

    for (let i = 0; i < SAMPLE_LAYER_KEYS.length; i++) {
      const key = SAMPLE_LAYER_KEYS[i];
      const buf = bank[key];
      if (!buf) continue;
      const meta = bank.layerMeta?.[key];
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const loop = resolveLoopPoints(buf.duration, meta?.loopStart, meta?.loopEnd);
      if (loop.loopStart !== undefined) {
        src.loopStart = loop.loopStart;
      }
      if (loop.loopEnd !== undefined) {
        src.loopEnd = loop.loopEnd;
      }
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(this.sampleEngineBus);
      src.start();
      this.sampleLayers[key] = {
        src,
        gain,
        anchor: meta?.anchorRpm ?? anchors[key],
        gainScale: meta?.gain ?? 1.0,
      };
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

  private applyModelProfile(modelKey: CarModelKey, profile: EngineSoundProfile): void {
    if (!this.ctx) return;
    if (this.currentModelKey === modelKey && this.currentProfileId === profile.id) return;
    this.currentModelKey = modelKey;
    this.currentProfileId = profile.id;

    const wave = this.waves[profile.wave];
    if (wave) {
      if (this.engineOscMain) this.engineOscMain.setPeriodicWave(wave);
      if (this.engineOscBankB) this.engineOscBankB.setPeriodicWave(wave);
    }

    const now = this.ctx.currentTime;
    this.exhaustChestFilter?.gain.setTargetAtTime(profile.chestGainDb, now, 0.04);
    this.exhaustBarkFilter?.gain.setTargetAtTime(profile.barkGainDb, now, 0.04);
    this.exhaustScreamFilter?.gain.setTargetAtTime(profile.screamGainDb, now, 0.04);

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

    this.silentUnlockBuffer = ctx.createBuffer(1, 1, ctx.sampleRate);

    for (let i = 0; i < ENGINE_WAVE_KINDS.length; i++) {
      const kind = ENGINE_WAVE_KINDS[i];
      this.waves[kind] = buildEnginePeriodicWave(ctx, kind);
    }

    // Master bus -> bus glue compressor -> brickwall safety limiter -> destination
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted || this.pageHidden ? 0 : 0.36 * this.masterVolume;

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

    // Brickwall master safety limiter against peak clipping
    this.masterLimiter = ctx.createDynamicsCompressor();
    this.masterLimiter.threshold.value = -1.5;
    this.masterLimiter.knee.value = 0;
    this.masterLimiter.ratio.value = 20;
    this.masterLimiter.attack.value = 0.001;
    this.masterLimiter.release.value = 0.05;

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

    this.compressor.connect(this.masterLimiter);
    this.masterLimiter.connect(ctx.destination);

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

    this.applyModelProfile('ferrari', getSoundProfileForCar('ferrari'));

    this.engineOscMain.start();
    this.engineOscBankB.start();
    this.engineOscHarm.start();
    this.engineOscUpper.start();
    this.engineOscSub.start();
    this.engineOscWhine.start();
    this.engineOscWhineHarm.start();
    this.gearboxOsc.start();
    this.intakeNode.start();

    // Tire screech: lateral slick bands + sharp brake-lockup resonance + low-mid wheelspin/scrub
    this.tireNoiseNode = ctx.createBufferSource();
    this.tireNoiseNode.buffer = noiseBuffer;
    this.tireNoiseNode.loop = true;

    this.tireFilter = ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 960;
    this.tireFilter.Q.value = 4.4;

    this.tireFilterB = ctx.createBiquadFilter();
    this.tireFilterB.type = 'bandpass';
    this.tireFilterB.frequency.value = 1500;
    this.tireFilterB.Q.value = 4.8;

    this.tireLockFilter = ctx.createBiquadFilter();
    this.tireLockFilter.type = 'bandpass';
    this.tireLockFilter.frequency.value = 1850;
    this.tireLockFilter.Q.value = 6.8;

    this.tireScrubFilter = ctx.createBiquadFilter();
    this.tireScrubFilter.type = 'bandpass';
    this.tireScrubFilter.frequency.value = 280;
    this.tireScrubFilter.Q.value = 1.8;

    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0;

    this.tireGainB = ctx.createGain();
    this.tireGainB.gain.value = 0;

    this.tireLockGain = ctx.createGain();
    this.tireLockGain.gain.value = 0;

    this.tireScrubGain = ctx.createGain();
    this.tireScrubGain.gain.value = 0;

    this.tireNoiseNode.connect(this.tireFilter);
    this.tireFilter.connect(this.tireGain);
    this.tireGain.connect(this.cameraFilter);

    this.tireNoiseNode.connect(this.tireFilterB);
    this.tireFilterB.connect(this.tireGainB);
    this.tireGainB.connect(this.cameraFilter);

    this.tireNoiseNode.connect(this.tireLockFilter);
    this.tireLockFilter.connect(this.tireLockGain);
    this.tireLockGain.connect(this.cameraFilter);

    this.tireNoiseNode.connect(this.tireScrubFilter);
    this.tireScrubFilter.connect(this.tireScrubGain);
    this.tireScrubGain.connect(this.cameraFilter);
    this.tireNoiseNode.start();

    // Dedicated continuous surface body bed (asphalt tarmac roll / gravel crunch / muffled grass)
    this.surfaceNoiseNode = ctx.createBufferSource();
    this.surfaceNoiseNode.buffer = noiseBuffer;
    this.surfaceNoiseNode.loop = true;

    this.surfaceBodyFilter = ctx.createBiquadFilter();
    this.surfaceBodyFilter.type = 'bandpass';
    this.surfaceBodyFilter.frequency.value = 185;
    this.surfaceBodyFilter.Q.value = 0.9;

    this.surfaceBodyGain = ctx.createGain();
    this.surfaceBodyGain.gain.value = 0;

    this.surfaceNoiseNode.connect(this.surfaceBodyFilter);
    this.surfaceBodyFilter.connect(this.surfaceBodyGain);
    this.surfaceBodyGain.connect(this.cameraFilter);
    this.surfaceNoiseNode.start();

    // High-band gravel stone patter & soft grass rustle
    this.gravelHighNode = ctx.createBufferSource();
    this.gravelHighNode.buffer = noiseBuffer;
    this.gravelHighNode.loop = true;

    this.gravelHighFilter = ctx.createBiquadFilter();
    this.gravelHighFilter.type = 'bandpass';
    this.gravelHighFilter.frequency.value = 2400;
    this.gravelHighFilter.Q.value = 1.2;

    this.gravelHighGain = ctx.createGain();
    this.gravelHighGain.gain.value = 0;

    this.gravelHighNode.connect(this.gravelHighFilter);
    this.gravelHighFilter.connect(this.gravelHighGain);
    this.gravelHighGain.connect(this.cameraFilter);
    this.gravelHighNode.start();

    // Aerodynamic high-speed wind rush layer (starts at ~95 km/h)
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

    // Dedicated corrugated FIA curb rattle voice (fundamental + low-passed ribbed harmonic)
    this.curbOsc = ctx.createOscillator();
    this.curbOsc.type = 'triangle';
    this.curbOsc.frequency.value = 34;

    this.curbHarmOsc = ctx.createOscillator();
    this.curbHarmOsc.type = 'sawtooth';
    this.curbHarmOsc.frequency.value = 68;

    this.curbFilter = ctx.createBiquadFilter();
    this.curbFilter.type = 'lowpass';
    this.curbFilter.frequency.value = 210;
    this.curbFilter.Q.value = 1.2;

    const curbHarmMix = ctx.createGain();
    curbHarmMix.gain.value = 0.28;

    this.curbGain = ctx.createGain();
    this.curbGain.gain.value = 0;

    this.curbOsc.connect(this.curbGain);
    this.curbHarmOsc.connect(curbHarmMix);
    curbHarmMix.connect(this.curbFilter);
    this.curbFilter.connect(this.curbGain);
    this.curbGain.connect(this.masterGain);
    this.curbOsc.start();
    this.curbHarmOsc.start();

    // Continuous metallic guardrail / wall-scrape layer (driven by wallScrapeIntensity 0..1)
    this.wallScrapeNoiseNode = ctx.createBufferSource();
    this.wallScrapeNoiseNode.buffer = noiseBuffer;
    this.wallScrapeNoiseNode.loop = true;

    this.wallScrapeBandA = ctx.createBiquadFilter();
    this.wallScrapeBandA.type = 'bandpass';
    this.wallScrapeBandA.frequency.value = 880;
    this.wallScrapeBandA.Q.value = 4.2;

    this.wallScrapeBandB = ctx.createBiquadFilter();
    this.wallScrapeBandB.type = 'bandpass';
    this.wallScrapeBandB.frequency.value = 2500;
    this.wallScrapeBandB.Q.value = 5.4;

    const scrapeBandBMix = ctx.createGain();
    scrapeBandBMix.gain.value = 0.55;

    this.wallScrapeGain = ctx.createGain();
    this.wallScrapeGain.gain.value = 0;

    this.wallScrapeNoiseNode.connect(this.wallScrapeBandA);
    this.wallScrapeBandA.connect(this.wallScrapeGain);
    this.wallScrapeNoiseNode.connect(this.wallScrapeBandB);
    this.wallScrapeBandB.connect(scrapeBandBMix);
    scrapeBandBMix.connect(this.wallScrapeGain);
    this.wallScrapeGain.connect(this.cameraFilter);
    this.wallScrapeNoiseNode.start();

    // Pre-allocated zero-GC pool of AI proximity/Doppler engine voices
    this.aiVoices.length = 0;
    const defaultAiWave = this.waves.v8 ?? this.waves.v6 ?? null;
    for (let i = 0; i < AI_AUDIO_VOICE_COUNT; i++) {
      const oscMain = ctx.createOscillator();
      if (defaultAiWave) oscMain.setPeriodicWave(defaultAiWave);
      oscMain.frequency.value = 80;

      const oscHarm = ctx.createOscillator();
      oscHarm.type = 'triangle';
      oscHarm.frequency.value = 160;

      const harmGain = ctx.createGain();
      harmGain.gain.value = 0.36;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1200;
      filter.Q.value = 1.4;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      let panner: StereoPannerNode | null = null;
      if (typeof ctx.createStereoPanner === 'function') {
        try {
          panner = ctx.createStereoPanner();
          panner.pan.value = 0;
        } catch {
          panner = null;
        }
      }

      let whooshSrc: AudioBufferSourceNode | null = null;
      let whooshFilter: BiquadFilterNode | null = null;
      let whooshGain: GainNode | null = null;
      if (this.noiseBuffer) {
        whooshSrc = ctx.createBufferSource();
        whooshSrc.buffer = this.noiseBuffer;
        whooshSrc.loop = true;

        whooshFilter = ctx.createBiquadFilter();
        whooshFilter.type = 'bandpass';
        whooshFilter.frequency.value = 520;
        whooshFilter.Q.value = 1.25;

        whooshGain = ctx.createGain();
        whooshGain.gain.value = 0;

        whooshSrc.connect(whooshFilter);
        whooshFilter.connect(whooshGain);
        if (panner) {
          whooshGain.connect(panner);
        } else {
          whooshGain.connect(this.cameraFilter);
        }
        whooshSrc.start(0, (i * 0.43) % 1.8);
      }

      oscMain.connect(filter);
      oscHarm.connect(harmGain);
      harmGain.connect(filter);
      filter.connect(gain);
      if (panner) {
        gain.connect(panner);
        panner.connect(this.cameraFilter);
      } else {
        gain.connect(this.cameraFilter);
      }

      oscMain.start();
      oscHarm.start();

      this.aiVoices.push({
        oscMain,
        oscHarm,
        harmGain,
        filter,
        gain,
        whooshSrc,
        whooshFilter,
        whooshGain,
        panner,
        currentWave: defaultAiWave ? (this.waves.v8 ? 'v8' : 'v6') : null,
      });
    }
  }

  setCameraMode(mode: AudioCameraMode): void {
    this.cameraMode = mode;
    if (!this.ctx || !this.cameraFilter || !this.currentModelKey) return;
    const p = getSoundProfileForCar(this.currentModelKey, this.currentProfileId ?? undefined);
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
        muted || this.pageHidden ? 0 : 0.36 * this.masterVolume,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  setMasterVolume(vol01: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol01));
    if (this.masterGain && this.ctx && !this.muted && !this.pageHidden) {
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
    this.tireLockGain?.gain.setTargetAtTime(0, now, 0.05);
    this.tireScrubGain?.gain.setTargetAtTime(0, now, 0.05);
    this.surfaceBodyGain?.gain.setTargetAtTime(0, now, 0.05);
    this.windGain?.gain.setTargetAtTime(0, now, 0.05);
    this.curbGain?.gain.setTargetAtTime(0, now, 0.04);
    this.gravelHighGain?.gain.setTargetAtTime(0, now, 0.04);
    this.wallScrapeGain?.gain.setTargetAtTime(0, now, 0.04);
    this.smoothedWallScrape = 0;
    for (let i = 0; i < this.aiVoices.length; i++) {
      this.aiVoices[i].gain.gain.setTargetAtTime(0, now, 0.05);
      this.aiVoices[i].whooshGain?.gain.setTargetAtTime(0, now, 0.05);
    }
  }

  /** Immediately silences and recenters all pooled AI voices (e.g. on race restart or track switch). */
  resetAiVoices(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < this.aiVoices.length; i++) {
      const v = this.aiVoices[i];
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setValueAtTime(0, now);
      if (v.whooshGain) {
        v.whooshGain.gain.cancelScheduledValues(now);
        v.whooshGain.gain.setValueAtTime(0, now);
      }
      if (v.panner) {
        v.panner.pan.cancelScheduledValues(now);
        v.panner.pan.setValueAtTime(0, now);
      }
    }
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!this.ctx) return;

    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }

    if (active) {
      if (!this.pageHidden && this.isContextPaused()) {
        this.ctx.resume().catch(() => {});
      }
    } else {
      this.silenceContinuous(this.ctx.currentTime);
      // Suspend AudioContext cleanly after fade-out while paused / in menus
      this.suspendTimer = window.setTimeout(() => {
        this.suspendTimer = null;
        if (!this.active && this.ctx && (this.ctx.state as string) === 'running') {
          this.ctx.suspend().catch(() => {});
        }
      }, 240);
    }
  }

  updateContinuous(input: Readonly<AudioFrameInput>): void;
  updateContinuous(
    rpm: number,
    maxRpm: number,
    throttle: number,
    tireSlipIntensity: number,
    onGravel: boolean,
    speedKmh?: number,
    onCurb?: boolean,
    bodyStyle?: 'supercar' | 'gt' | 'drift',
    modelKey?: CarModelKey,
    slipstreamFactor?: number,
    cameraMode?: AudioCameraMode,
    extra?: Readonly<AudioContinuousExtra>,
  ): void;
  updateContinuous(
    rpmOrInput: number | Readonly<AudioFrameInput>,
    maxRpm = 8000,
    throttle = 0,
    tireSlipIntensity = 0,
    onGravel = false,
    speedKmh = 0,
    onCurb = false,
    bodyStyle: 'supercar' | 'gt' | 'drift' = 'supercar',
    modelKey: CarModelKey = 'ferrari',
    slipstreamFactor = 0,
    cameraMode?: AudioCameraMode,
    extra?: Readonly<AudioContinuousExtra>,
  ): void {
    if (typeof rpmOrInput === 'object') {
      this.updateFrame(rpmOrInput);
      return;
    }
    const s = this.frameInputScratch;
    s.rpm = rpmOrInput;
    s.maxRpm = maxRpm;
    s.throttle = throttle;
    s.tireSlipIntensity = tireSlipIntensity;
    s.onGravel = onGravel;
    s.speedKmh = speedKmh;
    s.onCurb = onCurb;
    s.bodyStyle = bodyStyle;
    s.modelKey = modelKey;
    s.slipstreamFactor = slipstreamFactor;
    s.cameraMode = cameraMode;
    s.dt = extra?.dt;
    s.soundProfile = extra?.soundProfile;
    s.gear = extra?.gear;
    s.surface = extra?.surface;
    s.brakeApplied = extra?.brakeApplied;
    s.shiftCutActive = extra?.shiftCutActive;
    s.revLimiterActive = extra?.revLimiterActive;
    s.wheelLockIntensity = extra?.wheelLockIntensity;
    s.wheelSpinIntensity = extra?.wheelSpinIntensity;
    s.wallScrapeIntensity = extra?.wallScrapeIntensity;
    this.updateFrame(s);
  }

  /**
   * Zero-GC continuous audio frame update consuming a pre-allocated `AudioFrameInput`.
   */
  updateFrame(input: Readonly<AudioFrameInput>): void {
    if (input.cameraMode) this.cameraMode = input.cameraMode;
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
    const throttle = Math.max(0, Math.min(1, input.throttle));
    if (!this.active || this.muted || this.pageHidden) {
      this.silenceContinuous(now);
      this.prevThrottle = throttle;
      return;
    }

    const rawDt = input.dt ?? 0.016;
    const dt = Number.isFinite(rawDt) && rawDt > 0 ? Math.min(rawDt, 0.1) : 0.016;
    const speedKmh = Math.max(0, input.speedKmh ?? 0);
    const modelKey = input.modelKey ?? 'ferrari';
    const p = getSoundProfileForCar(modelKey, input.soundProfile);
    this.applyModelProfile(modelKey, p);

    const isEvProfile = p.isElectric || p.suppressShiftSounds;
    const surface: AudioSurfaceKind =
      input.surface ?? (input.onCurb ? 'curb' : input.onGravel ? 'gravel' : 'asphalt');
    const isOffroadSurface = surface === 'gravel' || surface === 'grass';
    const brakeApplied = Math.max(0, Math.min(1, input.brakeApplied ?? 0));
    const slipstreamFactor = input.slipstreamFactor ?? 0;

    // For single-gear EVs (Mission X), pitch is driven purely by speedKmh (never physics gear RPM)
    const evRefSpeed = p.evRefSpeedKmh ?? 345;
    const evSpeedNorm = Math.max(0, Math.min(1, speedKmh / evRefSpeed));
    const evPitchNorm = speedKmh > 1.5 ? evSpeedNorm : throttle * 0.08;
    const rpmNorm = p.isElectric
      ? evPitchNorm
      : Math.max(0, Math.min(1, input.rpm / Math.max(1000, input.maxRpm)));

    const layers = computeRpmLayerWeights(rpmNorm, this.rpmLayerScratch);
    const isInterior = this.cameraMode === 'cockpit' || this.cameraMode === 'dash';
    const isHood = this.cameraMode === 'hood';

    if (this.bovCooldown > 0) this.bovCooldown = Math.max(0, this.bovCooldown - dt);
    if (this.impactCooldown > 0) this.impactCooldown = Math.max(0, this.impactCooldown - dt);
    if (this.limiterPopCooldown > 0) {
      this.limiterPopCooldown = Math.max(0, this.limiterPopCooldown - dt);
    }

    // Camera-dependent master acoustic filter & gearbox transmission whine balance
    const camCutoff = isInterior
      ? p.cockpitCutoffHz
      : isHood
        ? p.hoodCutoffHz
        : p.exteriorCutoffHz;
    this.cameraFilter?.frequency.setTargetAtTime(camCutoff, now, 0.06);
    const extFactor = isInterior ? 0.75 : 1.0;

    // Rev-limiter bounce & physics shift-cut attenuation (strictly suppressed for EV / Mission X)
    const revLimiterActive =
      !isEvProfile &&
      (input.revLimiterActive !== undefined
        ? Boolean(input.revLimiterActive)
        : rpmNorm > 0.965 && throttle > 0.5);
    if (revLimiterActive) {
      this.revLimiterPhase = (this.revLimiterPhase + dt * 18.0) % 1;
      if (this.limiterPopCooldown <= 0 && throttle > 0.45) {
        this.triggerExhaustCrackle(0.055 + rpmNorm * 0.035, 130 + Math.random() * 45, 0.04);
        this.limiterPopCooldown = 0.095 + Math.random() * 0.055;
      }
    } else {
      this.revLimiterPhase = 0;
    }
    const limiterCut = revLimiterActive ? (this.revLimiterPhase < 0.5 ? 1.0 : 0.36) : 1.0;
    const shiftCutActive = !isEvProfile && Boolean(input.shiftCutActive);
    const shiftCutFactor = shiftCutActive ? 0.22 : 1.0;
    const combustionCut = limiterCut * shiftCutFactor;
    const cutTimeConst = shiftCutActive || revLimiterActive ? 0.008 : 0.03;

    // Throttle-coupled dynamic low-pass filter (aggressive open under load, muffled off-throttle)
    this.engineFilter.frequency.setTargetAtTime(
      p.filterMin + rpmNorm * p.filterSpan + throttle * p.throttleFilterBoost,
      now,
      0.035,
    );
    this.engineFilter.Q.setTargetAtTime(p.filterQ, now, 0.05);
    this.exhaustScreamFilter?.frequency.setTargetAtTime(980 + rpmNorm * 1150, now, 0.05);

    const activeBank = this.sampleBanks.get(p.sampleDir);
    const useSampleEngine = Boolean(activeBank?.hasEngineLoops && this.activeSampleCarDir === p.sampleDir);
    let synthBlend = 1.0;

    if (useSampleEngine && this.sampleEngineBus) {
      // Hybrid blending: crossfade sample RPM loops while keeping procedural synth harmonics active
      const { sampleWeight, synthWeight } = computeHybridEngineBlend(activeBank?.sampleMix);
      synthBlend = synthWeight;
      const loadGain = (0.58 + 0.42 * throttle) * combustionCut * sampleWeight;
      this.sampleEngineBus.gain.setTargetAtTime(loadGain, now, cutTimeConst);
      for (let i = 0; i < SAMPLE_LAYER_KEYS.length; i++) {
        const key = SAMPLE_LAYER_KEYS[i];
        const layer = this.sampleLayers[key];
        if (!layer) continue;
        layer.gain.gain.setTargetAtTime(layers[key] * 0.92 * layer.gainScale, now, 0.04);
        layer.src.playbackRate.setTargetAtTime(
          computeLayerPlaybackRate(rpmNorm, layer.anchor),
          now,
          0.035,
        );
      }
    } else {
      this.sampleEngineBus?.gain.setTargetAtTime(0, now, 0.04);
    }

    // Rich procedural multi-layer synth modulated smoothly by RPM/speed layer weights
    // (full level without samples; reduced hybrid harmonic bed when samples are active)
    const baseFreq = p.baseMin + rpmNorm * p.baseSpan;
    this.engineOscMain.frequency.setTargetAtTime(baseFreq, now, 0.022);
    this.engineOscBankB?.frequency.setTargetAtTime(baseFreq * p.bankBDetune, now, 0.022);
    this.engineOscHarm.frequency.setTargetAtTime(baseFreq * p.harmMult, now, 0.024);
    this.engineOscUpper?.frequency.setTargetAtTime(baseFreq * p.upperMult, now, 0.024);
    this.engineOscSub?.frequency.setTargetAtTime(baseFreq * p.subMult, now, 0.026);

    const lowEndBlend = Math.min(
      1,
      layers.idle * 0.9 + layers.low * 1.0 + layers.mid * 0.65 + layers.high * 0.45,
    );
    const midBlend = Math.min(
      1,
      layers.idle * 0.35 + layers.low * 0.8 + layers.mid * 1.0 + layers.high * 0.85,
    );
    const highBlend = Math.min(1, layers.mid * 0.55 + layers.high * 1.0);

    this.engineSubGain?.gain.setTargetAtTime(p.subGain * lowEndBlend * synthBlend, now, 0.04);
    this.engineHarmGain?.gain.setTargetAtTime(p.harmGain * midBlend * synthBlend, now, 0.04);
    this.engineUpperGain?.gain.setTargetAtTime(
      p.upperGain *
        (0.28 + Math.max(throttle, rpmNorm) * 0.72) *
        (0.4 + 0.6 * highBlend) *
        synthBlend,
      now,
      0.04,
    );

    this.driveGain?.gain.setTargetAtTime(
      (p.driveBase + throttle * p.driveThrottle) * combustionCut * synthBlend,
      now,
      cutTimeConst,
    );
    const evStationaryScale = p.isElectric && speedKmh < 1.5 ? 0.45 + 0.55 * throttle : 1.0;
    this.engineGain.gain.setTargetAtTime(
      (p.engineGainBase + throttle * p.engineGainThrottle + rpmNorm * p.engineGainRpm) *
        combustionCut *
        evStationaryScale *
        synthBlend,
      now,
      cutTimeConst,
    );

    const spdNorm = Math.max(0, Math.min(1, speedKmh / 360));

    // Whine layer: strictly separated by whineKind (none / turbo / hybrid MGU-K / EV dual-inverter + regen)
    if (p.whineKind !== 'none' && p.whineSpan > 0 && this.engineOscWhine && this.engineWhineGain) {
      if (p.whineKind === 'ev') {
        // Pure single-gear EV dual-inverter whine driven exclusively by speedKmh + regenerative braking
        const coastFactor = throttle < 0.12 ? ((0.12 - throttle) / 0.12) * 0.55 : 0;
        const regenIntensity =
          speedKmh > 12 ? Math.max(brakeApplied, coastFactor) * Math.min(1, speedKmh / 90) : 0;
        const regenPitchShift = 1 - regenIntensity * 0.045;
        const whineFreq = (p.whineMin + evPitchNorm * p.whineSpan) * regenPitchShift;
        this.engineOscWhine.frequency.setTargetAtTime(whineFreq, now, 0.03);

        const idleWhineBase = speedKmh > 1.5 ? p.whineGainBase : p.whineGainBase * (0.22 + 0.6 * throttle);
        const driveWhine =
          idleWhineBase + throttle * p.whineGainThrottle + throttle * evPitchNorm * p.whineGainRpm;
        const regenWhine = regenIntensity * p.regenWhineGain;
        const totalWhine = Math.max(driveWhine, regenWhine) + Math.min(driveWhine, regenWhine) * 0.35;
        this.engineWhineGain.gain.setTargetAtTime(totalWhine, now, 0.035);

        if (this.engineOscWhineHarm && this.engineWhineHarmGain) {
          const harmRatio =
            p.whineHarmRatio + (p.regenHarmRatio - p.whineHarmRatio) * Math.min(1, regenIntensity * 1.15);
          this.engineOscWhineHarm.frequency.setTargetAtTime(whineFreq * harmRatio, now, 0.03);
          this.engineWhineHarmGain.gain.setTargetAtTime(
            totalWhine * p.whineHarmGainScale * (0.42 + 0.58 * Math.max(evPitchNorm, regenIntensity)),
            now,
            0.035,
          );
        }
      } else if (p.whineKind === 'hybrid') {
        // LMDh / F1 2026 / Hypercar MGU-K hybrid deploy + regenerative braking whine
        const hybridPitchNorm = Math.max(0, Math.min(1, rpmNorm * 0.55 + spdNorm * 0.45));
        const coastFactor = throttle < 0.12 && speedKmh > 40 ? ((0.12 - throttle) / 0.12) * 0.45 : 0;
        const regenIntensity =
          speedKmh > 25 ? Math.max(brakeApplied, coastFactor) * Math.min(1, speedKmh / 110) : 0;
        const whineFreq = (p.whineMin + hybridPitchNorm * p.whineSpan) * (1 - regenIntensity * 0.035);
        this.engineOscWhine.frequency.setTargetAtTime(whineFreq, now, 0.035);

        const deployWhine =
          (p.whineGainBase +
            throttle * p.whineGainThrottle +
            throttle * hybridPitchNorm * p.whineGainRpm) *
          combustionCut;
        const regenWhine = regenIntensity * p.regenWhineGain;
        const totalWhine = Math.max(deployWhine, regenWhine) + Math.min(deployWhine, regenWhine) * 0.3;
        this.engineWhineGain.gain.setTargetAtTime(totalWhine, now, 0.04);

        if (this.engineOscWhineHarm && this.engineWhineHarmGain && p.whineHarmGainScale > 0) {
          const harmRatio =
            p.whineHarmRatio + (p.regenHarmRatio - p.whineHarmRatio) * Math.min(1, regenIntensity);
          this.engineOscWhineHarm.frequency.setTargetAtTime(whineFreq * harmRatio, now, 0.035);
          this.engineWhineHarmGain.gain.setTargetAtTime(
            totalWhine * p.whineHarmGainScale * (0.35 + 0.65 * Math.max(hybridPitchNorm, regenIntensity)),
            now,
            0.04,
          );
        } else {
          this.engineWhineHarmGain?.gain.setTargetAtTime(0, now, 0.05);
        }
      } else {
        // Pure turbocharger spool (Ferrari 296 GT3, BMW M4 GT3 EVO) — strictly load-gated, NO hybrid harmonic
        const boostLoad =
          Math.max(0, (throttle - 0.18) / 0.82) * Math.max(0, (rpmNorm - 0.22) / 0.78);
        const spoolFreq = p.whineMin + rpmNorm * p.whineSpan;
        this.engineOscWhine.frequency.setTargetAtTime(spoolFreq, now, 0.04);
        const spoolGain =
          boostLoad * (p.whineGainThrottle + rpmNorm * p.whineGainRpm) * combustionCut;
        this.engineWhineGain.gain.setTargetAtTime(spoolGain, now, 0.045);
        this.engineWhineHarmGain?.gain.setTargetAtTime(0, now, 0.05);
      }
    } else {
      this.engineWhineGain?.gain.setTargetAtTime(0, now, 0.05);
      this.engineWhineHarmGain?.gain.setTargetAtTime(0, now, 0.05);
    }

    // Throttle-gated intake airbox roar
    if (this.intakeFilter && this.intakeGain) {
      this.intakeFilter.frequency.setTargetAtTime(
        p.intakeFreqMin + rpmNorm * p.intakeFreqSpan,
        now,
        0.04,
      );
      this.intakeGain.gain.setTargetAtTime(
        p.intakeGain * throttle * (0.3 + 0.7 * rpmNorm) * combustionCut,
        now,
        0.035,
      );
    }

    // Speed-coupled straight-cut sequential / EV reduction gearbox whine (boosted in cockpit/dash POV)
    if (this.gearboxOsc && this.gearboxGain) {
      const camGearBoost = isInterior ? p.cockpitGearboxBoost : isHood ? 1.35 : 0.85;
      const loadFactor = p.isElectric ? 0.55 + 0.45 * Math.max(throttle, brakeApplied) : 0.45 + 0.55 * throttle;
      this.gearboxOsc.frequency.setTargetAtTime(380 + speedKmh * 4.5, now, 0.04);
      this.gearboxGain.gain.setTargetAtTime(
        speedKmh > 18 ? p.gearboxGain * camGearBoost * (0.25 + 0.75 * spdNorm) * loadFactor : 0,
        now,
        0.05,
      );
    }

    // Turbo blow-off flutter on lift-off (strictly turbo cars with hasBov: true, never EV)
    if (
      p.hasBov &&
      !isEvProfile &&
      this.prevThrottle > 0.52 &&
      throttle < 0.14 &&
      rpmNorm > 0.42 &&
      this.bovCooldown <= 0
    ) {
      this.triggerTurboBlowOff(rpmNorm);
      this.bovCooldown = p.bovCooldown;
    }

    this.prevThrottle = throttle;

    // Off-throttle high-RPM overrun crackle / burble (combustion cars only, framerate-independent dt)
    if (!isEvProfile) {
      if (this.burbleCooldown > 0) {
        this.burbleCooldown = Math.max(0, this.burbleCooldown - dt);
      } else if (throttle < 0.08 && rpmNorm > 0.62 && speedKmh > 55) {
        const burbleChance = 1 - Math.exp(-5.65 * dt);
        if (Math.random() < burbleChance) {
          this.triggerExhaustCrackle(0.055 + rpmNorm * 0.045, 95 + Math.random() * 65, 0.05);
          this.burbleCooldown = 0.08 + Math.random() * 0.14;
        }
      }
    }

    // 1) Separated 4-surface acoustic bed: asphalt / curb / gravel / grass
    const slipClamped = Math.max(0, Math.min(1, input.tireSlipIntensity));
    const speedNorm140 = Math.max(0, Math.min(1, speedKmh / 140));
    const roadRollNorm = Math.max(0, Math.min(1, (speedKmh - 18) / 170));

    if (this.surfaceBodyFilter && this.surfaceBodyGain) {
      if (surface === 'asphalt') {
        // Calm, smooth tarmac tire-roll hum
        this.surfaceBodyFilter.type = 'bandpass';
        this.surfaceBodyFilter.frequency.setTargetAtTime(165 + spdNorm * 115, now, 0.06);
        this.surfaceBodyFilter.Q.setTargetAtTime(0.9, now, 0.06);
        this.surfaceBodyGain.gain.setTargetAtTime(roadRollNorm * 0.036 * extFactor, now, 0.05);
      } else if (surface === 'curb') {
        // Tarmac base underneath the corrugated FIA curb rattle
        this.surfaceBodyFilter.type = 'bandpass';
        this.surfaceBodyFilter.frequency.setTargetAtTime(195 + spdNorm * 120, now, 0.05);
        this.surfaceBodyFilter.Q.setTargetAtTime(1.0, now, 0.05);
        this.surfaceBodyGain.gain.setTargetAtTime(roadRollNorm * 0.032 * extFactor, now, 0.04);
      } else if (surface === 'gravel') {
        // Loose stony gravel bed crunch
        this.surfaceBodyFilter.type = 'bandpass';
        this.surfaceBodyFilter.frequency.setTargetAtTime(360 + speedNorm140 * 150, now, 0.04);
        this.surfaceBodyFilter.Q.setTargetAtTime(1.25, now, 0.04);
        const gravelBed =
          speedKmh > 5
            ? (0.055 + 0.145 * speedNorm140 + 0.085 * slipClamped) * extFactor
            : 0;
        this.surfaceBodyGain.gain.setTargetAtTime(gravelBed, now, 0.035);
      } else {
        // Grass: softer, muffled, low-passed organic turf swish
        this.surfaceBodyFilter.type = 'lowpass';
        this.surfaceBodyFilter.frequency.setTargetAtTime(210 + speedNorm140 * 130, now, 0.05);
        this.surfaceBodyFilter.Q.setTargetAtTime(0.65, now, 0.05);
        const grassBed =
          speedKmh > 5
            ? (0.04 + 0.095 * speedNorm140 + 0.04 * slipClamped) * extFactor
            : 0;
        this.surfaceBodyGain.gain.setTargetAtTime(grassBed, now, 0.045);
      }
    }

    // High-band texture: crisp stochastic stone patter on gravel vs soft rustle on grass
    if (this.gravelHighGain && this.gravelHighFilter) {
      if (surface === 'gravel' && speedKmh > 6) {
        const patterWave = Math.abs(
          Math.sin(now * 53 + Math.sin(now * 23)) * (0.65 + 0.35 * Math.cos(now * 37)),
        );
        const patter = (0.06 + 0.09 * patterWave) * speedNorm140 * extFactor;
        this.gravelHighFilter.frequency.setTargetAtTime(2050 + 1150 * speedNorm140, now, 0.04);
        this.gravelHighFilter.Q.setTargetAtTime(1.3, now, 0.05);
        this.gravelHighGain.gain.setTargetAtTime(patter, now, 0.025);
      } else if (surface === 'grass' && speedKmh > 8) {
        const rustle = (0.012 + 0.018 * speedNorm140) * extFactor;
        this.gravelHighFilter.frequency.setTargetAtTime(760 + 260 * speedNorm140, now, 0.06);
        this.gravelHighFilter.Q.setTargetAtTime(0.7, now, 0.06);
        this.gravelHighGain.gain.setTargetAtTime(rustle, now, 0.05);
      } else {
        this.gravelHighGain.gain.setTargetAtTime(0, now, 0.035);
      }
    }

    // Dedicated speed-coupled corrugated FIA curb rattle
    if (this.curbOsc && this.curbGain) {
      if (surface === 'curb' && speedKmh > 10) {
        const curbSpeedNorm = Math.max(0, Math.min(1, speedKmh / 180));
        const freq = 20 + curbSpeedNorm * 46;
        const rattleRipple = 0.82 + 0.18 * Math.sin(now * (45 + curbSpeedNorm * 95));
        this.curbOsc.frequency.setTargetAtTime(freq, now, 0.035);
        this.curbHarmOsc?.frequency.setTargetAtTime(freq * 2.02, now, 0.035);
        this.curbFilter?.frequency.setTargetAtTime(150 + curbSpeedNorm * 170, now, 0.04);
        this.curbGain.gain.setTargetAtTime((0.11 + curbSpeedNorm * 0.15) * rattleRipple, now, 0.025);
      } else {
        this.curbGain.gain.setTargetAtTime(0, now, 0.045);
      }
    }

    // 2) Cause-differentiated tire SFX: brake lockup vs traction wheelspin vs lateral drift squeal
    const wheelLock = Math.max(0, Math.min(1, input.wheelLockIntensity ?? 0));
    const wheelSpin = Math.max(0, Math.min(1, input.wheelSpinIntensity ?? 0));
    const lateralSlip = Math.max(0, slipClamped - Math.max(wheelLock, wheelSpin) * 0.55);
    const movingForTire = speedKmh > 6;

    if (isOffroadSurface) {
      // Off-road (gravel/grass): no dry-asphalt squeal, only loose-surface tire slide scrub
      this.skidSampleGain?.gain.setTargetAtTime(0, now, 0.04);
      this.tireGain.gain.setTargetAtTime(0, now, 0.04);
      this.tireGainB?.gain.setTargetAtTime(0, now, 0.04);
      this.tireLockGain?.gain.setTargetAtTime(0, now, 0.04);
      const slideIntensity = Math.max(slipClamped, wheelLock * 0.7, wheelSpin * 0.85);
      if (surface === 'gravel') {
        this.tireScrubFilter?.frequency.setTargetAtTime(380 + slideIntensity * 140, now, 0.05);
        this.tireScrubFilter?.Q.setTargetAtTime(1.1, now, 0.05);
        this.tireScrubGain?.gain.setTargetAtTime(
          movingForTire ? slideIntensity * 0.14 * extFactor : 0,
          now,
          0.04,
        );
      } else {
        this.tireScrubFilter?.frequency.setTargetAtTime(240 + slideIntensity * 80, now, 0.05);
        this.tireScrubFilter?.Q.setTargetAtTime(0.85, now, 0.05);
        this.tireScrubGain?.gain.setTargetAtTime(
          movingForTire ? slideIntensity * 0.08 * extFactor : 0,
          now,
          0.04,
        );
      }
    } else if (this.skidSampleGain && this.skidSampleSrc) {
      this.tireGain.gain.setTargetAtTime(0, now, 0.04);
      this.tireGainB?.gain.setTargetAtTime(0, now, 0.04);
      this.tireLockGain?.gain.setTargetAtTime(
        movingForTire ? wheelLock * wheelLock * 0.09 * extFactor : 0,
        now,
        0.04,
      );
      this.tireScrubGain?.gain.setTargetAtTime(
        movingForTire ? Math.pow(wheelSpin, 0.9) * 0.11 * extFactor : 0,
        now,
        0.04,
      );
      this.skidSampleGain.gain.setTargetAtTime(
        movingForTire ? Math.max(lateralSlip, wheelLock * 0.85) * 0.34 * extFactor : 0,
        now,
        0.04,
      );
      this.skidSampleSrc.playbackRate.setTargetAtTime(
        0.86 + lateralSlip * 0.24 + wheelLock * 0.16 - wheelSpin * 0.08,
        now,
        0.05,
      );
    } else {
      this.skidSampleGain?.gain.setTargetAtTime(0, now, 0.04);

      // Lateral cornering / drift squeal: classic dual-band singing slicks
      const latSqueal = Math.max(0, (lateralSlip - 0.18) / 0.82);
      const latSquealCurve = latSqueal * latSqueal;
      // Wheelspin mid-band rasp when traction breaks without strong lateral drift
      const spinDominant = wheelSpin > lateralSlip + 0.12;
      const bandAFreq = spinDominant
        ? 560 + wheelSpin * 210
        : 980 + lateralSlip * 300;
      const bandAQ = spinDominant ? 2.4 : 4.2;
      const bandAGain = spinDominant
        ? wheelSpin * wheelSpin * 0.095
        : latSquealCurve * 0.115;

      this.tireFilter.frequency.setTargetAtTime(bandAFreq, now, 0.045);
      this.tireFilter.Q.setTargetAtTime(bandAQ, now, 0.045);
      this.tireGain.gain.setTargetAtTime(movingForTire ? bandAGain * extFactor : 0, now, 0.035);

      this.tireFilterB?.frequency.setTargetAtTime(1500 + lateralSlip * 380, now, 0.045);
      this.tireFilterB?.Q.setTargetAtTime(4.7, now, 0.045);
      this.tireGainB?.gain.setTargetAtTime(
        movingForTire ? latSquealCurve * 0.088 * extFactor : 0,
        now,
        0.035,
      );

      // Brake lockup: sharper, higher-Q rubber howl with subtle flat-spot/ABS pulse
      const lockPulse = 0.86 + 0.14 * Math.sin(now * 62);
      this.tireLockFilter?.frequency.setTargetAtTime(1780 + wheelLock * 420, now, 0.035);
      this.tireLockFilter?.Q.setTargetAtTime(6.8, now, 0.04);
      this.tireLockGain?.gain.setTargetAtTime(
        movingForTire ? wheelLock * wheelLock * 0.135 * lockPulse * extFactor : 0,
        now,
        0.03,
      );

      // Traction wheelspin / heavy rubber shear bed (deeper gritty bite)
      const scrubFreq =
        wheelSpin >= wheelLock ? 310 + wheelSpin * 240 : 250 + wheelLock * 130;
      const scrubQ = wheelSpin >= wheelLock ? 2.1 : 1.6;
      const scrubGain = Math.max(
        Math.pow(wheelSpin, 0.9) * 0.14,
        wheelLock * 0.075,
        Math.pow(lateralSlip, 0.85) * 0.068,
      );
      this.tireScrubFilter?.frequency.setTargetAtTime(scrubFreq, now, 0.045);
      this.tireScrubFilter?.Q.setTargetAtTime(scrubQ, now, 0.045);
      this.tireScrubGain?.gain.setTargetAtTime(
        movingForTire ? scrubGain * extFactor : 0,
        now,
        0.035,
      );
    }

    // 3) Continuous decaying guardrail / wall-scrape layer (strictly decoupled from one-shot impacts)
    if (this.wallScrapeGain && this.wallScrapeBandA && this.wallScrapeBandB) {
      const rawScrape = Math.max(0, Math.min(1, input.wallScrapeIntensity ?? 0));
      if (rawScrape > this.smoothedWallScrape) {
        this.smoothedWallScrape +=
          (rawScrape - this.smoothedWallScrape) * (1 - Math.exp(-26 * dt));
      } else {
        this.smoothedWallScrape = Math.max(rawScrape, this.smoothedWallScrape - dt * 5.5);
      }
      if (this.smoothedWallScrape > 0.01 && speedKmh > 4) {
        const scrapeChatter = 0.88 + 0.12 * Math.sin(now * 41);
        this.wallScrapeBandA.frequency.setTargetAtTime(680 + spdNorm * 580, now, 0.04);
        this.wallScrapeBandB.frequency.setTargetAtTime(2050 + spdNorm * 1350, now, 0.04);
        this.wallScrapeGain.gain.setTargetAtTime(
          this.smoothedWallScrape * (0.35 + 0.65 * spdNorm) * 0.24 * scrapeChatter * extFactor,
          now,
          0.025,
        );
      } else {
        this.wallScrapeGain.gain.setTargetAtTime(0, now, 0.04);
      }
    }

    // 4) Subtle aerodynamic wind rush building smoothly from ~95 km/h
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

    // 5) 0-GC pooled AI proximity & Doppler voices
    this.updateAiProximityVoices(input, now, extFactor);
  }

  private updateAiProximityVoices(
    input: Readonly<AudioFrameInput>,
    now: number,
    extFactor: number,
  ): void {
    const voiceCount = this.aiVoices.length;
    if (voiceCount === 0) return;

    const aiList = input.aiVehicles;
    const activeCount = Math.min(voiceCount, Math.max(0, input.aiVehicleCount ?? 0));
    if (!this.active || this.muted || this.pageHidden || !aiList || activeCount === 0) {
      for (let i = 0; i < voiceCount; i++) {
        this.aiVoices[i].gain.gain.setTargetAtTime(0, now, 0.04);
        this.aiVoices[i].whooshGain?.gain.setTargetAtTime(0, now, 0.04);
      }
      return;
    }

    const listenerX = input.listenerX ?? 0;
    const listenerZ = input.listenerZ ?? 0;
    const listenerVx = input.listenerVx ?? 0;
    const listenerVz = input.listenerVz ?? 0;
    const listenerHeading = input.listenerHeading ?? 0;
    // Prefer active camera right vector; fall back to heading-derived right vector
    const rightX =
      typeof input.listenerRightX === 'number' && Number.isFinite(input.listenerRightX)
        ? input.listenerRightX
        : -Math.cos(listenerHeading);
    const rightZ =
      typeof input.listenerRightZ === 'number' && Number.isFinite(input.listenerRightZ)
        ? input.listenerRightZ
        : Math.sin(listenerHeading);

    for (let i = 0; i < voiceCount; i++) {
      const voice = this.aiVoices[i];
      if (i >= activeCount) {
        voice.gain.gain.setTargetAtTime(0, now, 0.05);
        voice.whooshGain?.gain.setTargetAtTime(0, now, 0.05);
        continue;
      }
      const ai = aiList[i];
      if (!ai || !ai.active) {
        voice.gain.gain.setTargetAtTime(0, now, 0.05);
        voice.whooshGain?.gain.setTargetAtTime(0, now, 0.05);
        continue;
      }

      const dx = ai.x - listenerX;
      const dz = ai.z - listenerZ;
      const distSq = dx * dx + dz * dz;
      const maxDistSq = AI_MAX_AUDIBLE_DIST_M * AI_MAX_AUDIBLE_DIST_M;
      if (!Number.isFinite(distSq) || distSq >= maxDistSq) {
        voice.gain.gain.setTargetAtTime(0, now, 0.05);
        voice.whooshGain?.gain.setTargetAtTime(0, now, 0.05);
        continue;
      }

      const dist = Math.sqrt(distSq);
      const profile = getSoundProfileForCar(ai.modelKey, ai.soundProfile);

      if (voice.currentWave !== profile.wave) {
        const wave = this.waves[profile.wave];
        if (wave) {
          voice.oscMain.setPeriodicWave(wave);
          voice.currentWave = profile.wave;
        }
      }

      const rvx = ai.vx - listenerVx;
      const rvz = ai.vz - listenerVz;
      const doppler = computeDopplerPitchRatio(dx, dz, rvx, rvz);

      const aiPitchNorm = profile.isElectric
        ? Math.max(0, Math.min(1, ai.speedKmh / (profile.evRefSpeedKmh ?? 345)))
        : Math.max(0, Math.min(1, ai.rpm / Math.max(1000, ai.maxRpm)));
      const aiThrottle = Math.max(0, Math.min(1, ai.throttle ?? 0.65));

      const baseFreq = profile.isElectric
        ? (profile.whineMin * 0.58 + aiPitchNorm * profile.whineSpan * 0.58) * doppler
        : (profile.baseMin + aiPitchNorm * profile.baseSpan) * doppler;

      voice.oscMain.frequency.setTargetAtTime(Math.max(24, baseFreq), now, 0.03);
      voice.oscHarm.frequency.setTargetAtTime(
        Math.max(48, baseFreq * (profile.isElectric ? profile.whineHarmRatio || 1.5 : profile.harmMult)),
        now,
        0.03,
      );

      // Distance rolloff + atmospheric air-absorption lowpass
      const distFrac = Math.max(0, 1 - dist / AI_MAX_AUDIBLE_DIST_M);
      const attenuation = computeAiDistanceAttenuation(dist, AI_MAX_AUDIBLE_DIST_M);
      const airCutoff = Math.max(
        380,
        (profile.filterMin + aiPitchNorm * profile.filterSpan * 0.78 + aiThrottle * 420) *
          (0.32 + 0.68 * distFrac),
      );
      voice.filter.frequency.setTargetAtTime(airCutoff, now, 0.045);

      const levelScale = profile.isElectric ? 0.26 : 0.44;
      const loadFactor = 0.52 + 0.28 * aiPitchNorm + 0.20 * aiThrottle;
      voice.gain.gain.setTargetAtTime(
        attenuation * levelScale * loadFactor * extFactor,
        now,
        0.035,
      );

      // Aerodynamic pass-by / tire-rush whoosh on close high-speed overtakes
      if (voice.whooshGain && voice.whooshFilter) {
        const relSpeed = Math.hypot(rvx, rvz);
        const whooshLevel = computeAiWhooshGain(dist, relSpeed) * extFactor;
        voice.whooshGain.gain.setTargetAtTime(whooshLevel, now, 0.04);
        const whooshFreq = Math.max(260, Math.min(2200, (380 + relSpeed * 22) * doppler));
        voice.whooshFilter.frequency.setTargetAtTime(whooshFreq, now, 0.04);
      }

      if (voice.panner) {
        const pan = computeAiStereoPan(dx, dz, rightX, rightZ, dist);
        voice.panner.pan.setTargetAtTime(pan, now, 0.04);
      }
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

  private playSampleBackfire(
    modelKey: CarModelKey,
    volume: number,
    delay = 0,
    soundProfile?: SoundProfileId,
  ): boolean {
    if (!this.ctx || !this.cameraFilter) return false;
    const p = getSoundProfileForCar(modelKey, soundProfile);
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
    soundProfile?: SoundProfileId,
  ): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.active || this.pageHidden) return;
    const profile = getSoundProfileForCar(modelKey, soundProfile);
    // Single-gear EVs (Porsche Mission X) emit zero shift chirp, zero shift drop, and zero backfire
    if (profile.isElectric || profile.suppressShiftSounds) return;

    const now = this.ctx.currentTime;
    const intensity = Math.max(0.45, Math.min(1.0, 0.4 + rpmNorm * 0.6));

    if (profile.hasBov && !isDownshift && rpmNorm > 0.6) {
      this.triggerTurboBlowOff(rpmNorm * 0.7);
    }

    if (isDownshift) {
      const blip = this.ctx.createOscillator();
      const bg = this.ctx.createGain();
      const blipBase = Math.max(68, profile.baseMin + rpmNorm * profile.baseSpan * 0.55);
      blip.type = 'sawtooth';
      blip.frequency.setValueAtTime(blipBase, now);
      blip.frequency.exponentialRampToValueAtTime(blipBase * 1.72, now + 0.045);
      blip.frequency.exponentialRampToValueAtTime(blipBase * 1.05, now + 0.12);
      bg.gain.setValueAtTime(0.15 * intensity, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      blip.connect(bg);
      bg.connect(this.cameraFilter ?? this.masterGain);
      blip.start(now);
      blip.stop(now + 0.14);

      if (!this.playSampleBackfire(modelKey, 0.18 * intensity, 0.03, soundProfile)) {
        this.triggerExhaustCrackle(0.18 * intensity, 155, 0.065, 0.03);
      }
      if (!this.playSampleBackfire(modelKey, 0.14 * intensity, 0.095, soundProfile)) {
        this.triggerExhaustCrackle(0.14 * intensity, 128, 0.06, 0.095);
      }
    } else if (throttle > 0.55) {
      // Full-throttle ignition-cut upshift pop with pitch variation
      if (!this.playSampleBackfire(modelKey, 0.24 * intensity, 0, soundProfile)) {
        this.triggerExhaustCrackle(0.24 * intensity, 155, 0.09);
      }
    } else {
      // Subtle part-throttle shift click
      this.triggerExhaustCrackle(0.08 * intensity, 120, 0.045);
    }
  }

  /**
   * One-shot collision audio scaled by kinetic energy (~v^2) and differentiated by material:
   * - `'wall'`: hard metallic guardrail/barrier clang + sharp crunch
   * - `'car'`: duller carbon/composite bodywork thud
   * Threshold- and cooldown-gated to prevent 60-Hz wall-contact spam (sliding uses wallScrapeIntensity).
   */
  playImpact(
    intensity: number,
    impactSpeedMs?: number,
    impactKind: AudioImpactKind = 'wall',
  ): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.active || this.pageHidden) return;
    if (impactKind === 'none') return;

    let energy: number;
    if (impactSpeedMs !== undefined) {
      if (!Number.isFinite(impactSpeedMs) || impactSpeedMs < IMPACT_MIN_SPEED_MS) return;
      energy = computeImpactEnergy(impactSpeedMs);
    } else {
      if (!Number.isFinite(intensity) || intensity < 0.14) return;
      const clamped = Math.max(0, Math.min(1, intensity));
      energy = Math.max(0.06, clamped * clamped);
    }

    const now = this.ctx.currentTime;
    const elapsedSinceLast = now - this.lastImpactTimeSec;
    const cooldownActive =
      this.impactCooldown > 0 || (elapsedSinceLast >= 0 && elapsedSinceLast < IMPACT_COOLDOWN_SEC);
    // Allow re-triggering slightly earlier ONLY for a genuinely much harder secondary crash
    const allowHardOverride =
      energy > this.lastImpactEnergy * 2.2 &&
      this.impactCooldown <= IMPACT_COOLDOWN_SEC - 0.055 &&
      (elapsedSinceLast < 0 || elapsedSinceLast >= 0.055);
    if (cooldownActive && !allowHardOverride) return;

    this.impactCooldown = IMPACT_COOLDOWN_SEC;
    this.lastImpactTimeSec = now;
    this.lastImpactEnergy = energy;

    const w = Math.max(0.12, Math.min(1, energy));
    const isWall = impactKind === 'wall';

    // 1) Low-end structural thud (wall: tighter punch; car: deeper duller chassis impact)
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const startFreq = isWall ? 122 : 90;
    const endFreq = isWall ? 30 : 22;
    const thudDur = isWall ? 0.18 : 0.21;
    osc.frequency.setValueAtTime(startFreq * (0.9 + Math.random() * 0.2), now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + thudDur);
    g.gain.setValueAtTime((isWall ? 0.44 : 0.50) * w, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + thudDur + 0.03);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + thudDur + 0.04);

    // 2) Material-specific metallic ring (wall Armco/barrier only)
    if (isWall) {
      const ringA = this.ctx.createOscillator();
      const ringB = this.ctx.createOscillator();
      const ringGain = this.ctx.createGain();
      const pitchJitter = 0.92 + Math.random() * 0.16;
      ringA.type = 'triangle';
      ringB.type = 'triangle';
      ringA.frequency.setValueAtTime(510 * pitchJitter, now);
      ringA.frequency.exponentialRampToValueAtTime(340 * pitchJitter, now + 0.16);
      ringB.frequency.setValueAtTime(1180 * pitchJitter, now);
      ringB.frequency.exponentialRampToValueAtTime(790 * pitchJitter, now + 0.14);
      ringGain.gain.setValueAtTime(0.16 * w, now);
      ringGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      ringA.connect(ringGain);
      ringB.connect(ringGain);
      ringGain.connect(this.masterGain);
      ringA.start(now);
      ringB.start(now);
      ringA.stop(now + 0.2);
      ringB.stop(now + 0.2);
    }

    // 3) Bodywork / barrier crunch burst via filtered noise
    if (this.noiseBuffer) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const nf = this.ctx.createBiquadFilter();
      nf.type = isWall ? 'bandpass' : 'lowpass';
      nf.frequency.setValueAtTime(
        (isWall ? 880 : 340) * (0.85 + Math.random() * 0.3),
        now,
      );
      nf.frequency.exponentialRampToValueAtTime(isWall ? 260 : 115, now + 0.15);
      nf.Q.value = isWall ? 1.8 : 0.9;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime((isWall ? 0.32 : 0.24) * w, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      nSrc.connect(nf);
      nf.connect(ng);
      ng.connect(this.masterGain);
      nSrc.start(now);
      nSrc.stop(now + 0.17);
    }
  }

  playStartBeep(isGo: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted || this.pageHidden) return;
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
    if (!this.ctx || !this.masterGain || this.muted || this.pageHidden) return;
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
    this.disposed = true;
    this.detachLifecycleListeners();
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    this.sampleBankLoader.dispose();
    this.stopMountedSamples();
    this.sampleBanks.clear();
    for (let i = 0; i < this.aiVoices.length; i++) {
      const v = this.aiVoices[i];
      try {
        v.oscMain.stop();
        v.oscMain.disconnect();
        v.oscHarm.stop();
        v.oscHarm.disconnect();
        v.harmGain.disconnect();
        v.filter.disconnect();
        v.gain.disconnect();
        v.whooshSrc?.stop();
        v.whooshSrc?.disconnect();
        v.whooshFilter?.disconnect();
        v.whooshGain?.disconnect();
        v.panner?.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.aiVoices.length = 0;

    const stoppableNodes: Array<AudioScheduledSourceNode | null> = [
      this.engineOscMain,
      this.engineOscBankB,
      this.engineOscHarm,
      this.engineOscUpper,
      this.engineOscSub,
      this.engineOscWhine,
      this.engineOscWhineHarm,
      this.gearboxOsc,
      this.intakeNode,
      this.tireNoiseNode,
      this.surfaceNoiseNode,
      this.gravelHighNode,
      this.windNoiseNode,
      this.curbOsc,
      this.curbHarmOsc,
      this.wallScrapeNoiseNode,
    ];
    for (let i = 0; i < stoppableNodes.length; i++) {
      const node = stoppableNodes[i];
      if (!node) continue;
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore
      }
    }

    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.engineOscMain = null;
    this.engineOscBankB = null;
    this.engineOscHarm = null;
    this.engineOscUpper = null;
    this.engineOscSub = null;
    this.engineOscWhine = null;
    this.engineOscWhineHarm = null;
    this.gearboxOsc = null;
    this.intakeNode = null;
    this.tireNoiseNode = null;
    this.surfaceNoiseNode = null;
    this.gravelHighNode = null;
    this.windNoiseNode = null;
    this.curbOsc = null;
    this.curbHarmOsc = null;
    this.wallScrapeNoiseNode = null;
    this.tireLockFilter = null;
    this.tireLockGain = null;
    this.surfaceBodyFilter = null;
    this.surfaceBodyGain = null;
    this.curbFilter = null;
    this.wallScrapeBandA = null;
    this.wallScrapeBandB = null;
    this.wallScrapeGain = null;
    this.smoothedWallScrape = 0;
    this.masterGain = null;
    this.cameraFilter = null;
    this.compressor = null;
    this.masterLimiter = null;
    this.silentUnlockBuffer = null;
    this.safariUnlockPrimed = false;
  }
}
