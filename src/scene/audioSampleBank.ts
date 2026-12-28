export type SampleAudioFormat = 'ogg' | 'wav' | 'm4a';
export type SampleEngineLayerKey = 'idle' | 'low' | 'mid' | 'high' | 'offload';

export const SAMPLE_ENGINE_LAYER_KEYS: readonly SampleEngineLayerKey[] = [
  'idle',
  'low',
  'mid',
  'high',
  'offload',
];

export const AUDIO_FORMAT_PRIORITY: readonly { format: SampleAudioFormat; mime: string }[] = [
  { format: 'ogg', mime: 'audio/ogg; codecs="vorbis"' },
  { format: 'wav', mime: 'audio/wav' },
  { format: 'm4a', mime: 'audio/mp4; codecs="mp4a.40.2"' },
];

export interface SampleSourcesManifest {
  ogg?: string;
  wav?: string;
  m4a?: string;
}

export interface SampleAssetManifestEntry {
  sources: SampleSourcesManifest;
  gain?: number;
}

export interface SampleLayerManifestEntry extends SampleAssetManifestEntry {
  loopStart?: number;
  loopEnd?: number;
  /** Optional anchor RPM (normalized [0..1], or absolute RPM if > 1). */
  baseRpm?: number;
}

export interface SampleBankManifestEntry {
  /** Hybrid blend ratio for sample engine loops vs procedural synth [0.25..0.88]. Default 0.72. */
  sampleMix?: number;
  layers?: Partial<Record<SampleEngineLayerKey, SampleLayerManifestEntry>>;
  backfire?: SampleAssetManifestEntry;
  skid?: SampleAssetManifestEntry;
}

export interface SampleBankManifest {
  version: number;
  basePath?: string;
  profiles: Record<string, SampleBankManifestEntry>;
}

export interface SampleLayerMeta {
  loopStart?: number;
  loopEnd?: number;
  gain: number;
  anchorRpm?: number;
}

export interface LoadedSampleBank {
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

export interface SampleLookupKeys {
  profileId: string;
  modelKey: string;
  sampleDir: string;
}

export type CanPlayTypeFn = (mime: string) => string;

export interface SampleBankLoaderOptions {
  manifestUrl?: string;
  maxCachedBanks?: number;
  fetchImpl?: typeof fetch;
  canPlayType?: CanPlayTypeFn;
}

const DEFAULT_MANIFEST_URL = '/sounds/manifest.json';
const DEFAULT_BASE_PATH = '/sounds';
const DEFAULT_MAX_CACHED_BANKS = 4;
export const DEFAULT_SAMPLE_MIX = 0.72;
export const MIN_SAMPLE_MIX = 0.25;
export const MAX_SAMPLE_MIX = 0.88;

/**
 * Computes hybrid blend weights for sample engine loops vs procedural synth harmonics.
 * Guarantees the synth base always remains active (> 0) when samples are loaded.
 */
export function computeHybridEngineBlend(sampleMixRaw?: number): {
  sampleWeight: number;
  synthWeight: number;
} {
  const mix =
    typeof sampleMixRaw === 'number' && Number.isFinite(sampleMixRaw)
      ? Math.max(MIN_SAMPLE_MIX, Math.min(MAX_SAMPLE_MIX, sampleMixRaw))
      : DEFAULT_SAMPLE_MIX;
  return {
    sampleWeight: mix,
    synthWeight: 1 - mix,
  };
}

/**
 * Selects the best supported audio format source using HTMLAudioElement.canPlayType:
 * Ogg Vorbis (Safari 18.4+, Chrome, Firefox) -> WAV -> M4A/AAC (Safari < 18.4 fallback).
 */
export function selectPreferredAudioFormat(
  sources: SampleSourcesManifest | undefined,
  canPlayTypeFn?: CanPlayTypeFn,
): { format: SampleAudioFormat; url: string } | null {
  if (!sources) return null;
  const checker = canPlayTypeFn ?? getDefaultCanPlayType();
  for (let i = 0; i < AUDIO_FORMAT_PRIORITY.length; i++) {
    const { format, mime } = AUDIO_FORMAT_PRIORITY[i];
    const candidate = sources[format];
    if (!candidate || typeof candidate !== 'string') continue;
    const support = checker(mime);
    if (support === 'probably' || support === 'maybe') {
      return { format, url: candidate };
    }
  }
  return null;
}

function getDefaultCanPlayType(): CanPlayTypeFn {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return () => '';
  }
  const probe = document.createElement('audio');
  return (mime: string) => {
    try {
      return probe.canPlayType(mime);
    } catch {
      return '';
    }
  };
}

/**
 * Validates and clamps manifest loop points to a decoded AudioBuffer's duration.
 * Only returns properties that are finite and strictly within [0, duration].
 */
export function resolveLoopPoints(
  bufferDuration: number,
  loopStart?: number,
  loopEnd?: number,
): { loopStart?: number; loopEnd?: number } {
  const out: { loopStart?: number; loopEnd?: number } = {};
  if (!Number.isFinite(bufferDuration) || bufferDuration <= 0) {
    return out;
  }
  if (
    typeof loopStart === 'number' &&
    Number.isFinite(loopStart) &&
    loopStart >= 0 &&
    loopStart < bufferDuration
  ) {
    out.loopStart = loopStart;
  }
  const minEnd = out.loopStart ?? 0;
  if (
    typeof loopEnd === 'number' &&
    Number.isFinite(loopEnd) &&
    loopEnd > minEnd &&
    loopEnd <= bufferDuration
  ) {
    out.loopEnd = loopEnd;
  }
  return out;
}

export function resolveSampleSourceUrl(src: string, basePath = DEFAULT_BASE_PATH): string {
  if (/^(https?:)?\/\//i.test(src) || src.startsWith('/')) {
    return src;
  }
  const cleanBase = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath;
  const cleanSrc = src.startsWith('./') ? src.slice(2) : src;
  return `${cleanBase}/${cleanSrc}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidManifest(data: unknown): data is SampleBankManifest {
  if (!isRecord(data)) return false;
  if (typeof data.version !== 'number') return false;
  if (!isRecord(data.profiles)) return false;
  return true;
}

function normalizeAnchorRpm(baseRpm: number | undefined): number | undefined {
  if (typeof baseRpm !== 'number' || !Number.isFinite(baseRpm) || baseRpm <= 0) {
    return undefined;
  }
  // Values in (0..1] are treated as normalized RPM directly; higher values are mapped softly.
  if (baseRpm <= 1) {
    return Math.max(0.08, Math.min(0.95, baseRpm));
  }
  return Math.max(0.08, Math.min(0.95, baseRpm / 9000));
}

function normalizeGain(gain: number | undefined): number {
  if (typeof gain !== 'number' || !Number.isFinite(gain) || gain < 0) {
    return 1.0;
  }
  return Math.min(2.0, gain);
}

/**
 * Manifest-driven, LRU-cached, abort-safe sample bank loader for Apex Horizon.
 * Fetches `/sounds/manifest.json` once and never guesses missing sample paths (0x 404).
 */
export class SampleBankLoader {
  private readonly manifestUrl: string;
  private readonly maxCachedBanks: number;
  private readonly fetchImpl: typeof fetch | null;
  private readonly canPlayTypeFn?: CanPlayTypeFn;

  private manifestPromise: Promise<SampleBankManifest | null> | null = null;
  private cachedManifest: SampleBankManifest | null = null;
  private manifestLoaded = false;

  private readonly bankCache = new Map<string, LoadedSampleBank>();
  private activeAbortController: AbortController | null = null;
  private activeCacheKey: string | null = null;
  private disposed = false;

  constructor(options: SampleBankLoaderOptions = {}) {
    this.manifestUrl = options.manifestUrl ?? DEFAULT_MANIFEST_URL;
    this.maxCachedBanks = Math.max(1, options.maxCachedBanks ?? DEFAULT_MAX_CACHED_BANKS);
    this.fetchImpl =
      options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.canPlayTypeFn = options.canPlayType;
  }

  private getCached(key: string): LoadedSampleBank | null {
    const existing = this.bankCache.get(key);
    if (!existing) return null;
    // Refresh LRU order
    this.bankCache.delete(key);
    this.bankCache.set(key, existing);
    return existing;
  }

  private setCached(key: string, bank: LoadedSampleBank): void {
    if (this.bankCache.has(key)) {
      this.bankCache.delete(key);
    }
    this.bankCache.set(key, bank);
    while (this.bankCache.size > this.maxCachedBanks) {
      const oldestKey = this.bankCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.bankCache.delete(oldestKey);
    }
  }

  async loadManifest(): Promise<SampleBankManifest | null> {
    if (this.disposed) return null;
    if (this.manifestLoaded) return this.cachedManifest;
    if (this.manifestPromise) return this.manifestPromise;
    if (!this.fetchImpl) {
      this.manifestLoaded = true;
      this.cachedManifest = null;
      return null;
    }

    this.manifestPromise = (async () => {
      try {
        const res = await this.fetchImpl!(this.manifestUrl, { cache: 'force-cache' });
        if (!res.ok) {
          this.cachedManifest = null;
          return null;
        }
        const json: unknown = await res.json();
        this.cachedManifest = isValidManifest(json) ? json : null;
        return this.cachedManifest;
      } catch {
        this.cachedManifest = null;
        return null;
      } finally {
        this.manifestLoaded = true;
        this.manifestPromise = null;
      }
    })();

    return this.manifestPromise;
  }

  private findManifestEntry(
    manifest: SampleBankManifest,
    keys: SampleLookupKeys,
  ): SampleBankManifestEntry | null {
    const { profiles } = manifest;
    return profiles[keys.profileId] ?? profiles[keys.modelKey] ?? profiles[keys.sampleDir] ?? null;
  }

  private async fetchAndDecode(
    ctx: AudioContext,
    url: string,
    signal: AbortSignal,
  ): Promise<AudioBuffer | null> {
    if (!this.fetchImpl || signal.aborted || this.disposed) return null;
    try {
      const res = await this.fetchImpl(url, { signal });
      if (!res.ok || signal.aborted || this.disposed) return null;
      const buf = await res.arrayBuffer();
      if (signal.aborted || this.disposed || buf.byteLength === 0) return null;
      const decoded = await ctx.decodeAudioData(buf);
      if (signal.aborted || this.disposed) return null;
      return decoded;
    } catch {
      return null;
    }
  }

  abortPending(): void {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    this.activeCacheKey = null;
  }

  async loadBankForCar(
    ctx: AudioContext,
    keys: SampleLookupKeys,
  ): Promise<LoadedSampleBank | null> {
    if (this.disposed) return null;

    const cacheKey = keys.sampleDir;
    const cached = this.getCached(cacheKey);
    if (cached) {
      this.abortPending();
      return cached;
    }

    // Abort previous in-flight request when switching to another car
    if (this.activeCacheKey !== cacheKey) {
      this.abortPending();
    } else if (this.activeAbortController && !this.activeAbortController.signal.aborted) {
      return null;
    }

    const manifest = await this.loadManifest();
    if (!manifest || this.disposed) return null;

    const entry = this.findManifestEntry(manifest, keys);
    if (!entry) return null;

    const controller = new AbortController();
    this.activeAbortController = controller;
    this.activeCacheKey = cacheKey;
    const { signal } = controller;
    const basePath = manifest.basePath ?? DEFAULT_BASE_PATH;

    const bank: LoadedSampleBank = {
      idle: null,
      low: null,
      mid: null,
      high: null,
      offload: null,
      backfire: null,
      skid: null,
      hasEngineLoops: false,
      sampleMix: entry.sampleMix,
      layerMeta: {},
    };

    try {
      const layerEntries = entry.layers ?? {};
      const tasks: Promise<void>[] = [];

      for (let i = 0; i < SAMPLE_ENGINE_LAYER_KEYS.length; i++) {
        const layerKey = SAMPLE_ENGINE_LAYER_KEYS[i];
        const layerDef = layerEntries[layerKey];
        if (!layerDef) continue;
        const selected = selectPreferredAudioFormat(layerDef.sources, this.canPlayTypeFn);
        if (!selected) continue;
        const url = resolveSampleSourceUrl(selected.url, basePath);
        tasks.push(
          this.fetchAndDecode(ctx, url, signal).then((decoded) => {
            if (!decoded || signal.aborted || this.disposed) return;
            bank[layerKey] = decoded;
            const loop = resolveLoopPoints(decoded.duration, layerDef.loopStart, layerDef.loopEnd);
            bank.layerMeta![layerKey] = {
              loopStart: loop.loopStart,
              loopEnd: loop.loopEnd,
              gain: normalizeGain(layerDef.gain),
              anchorRpm: normalizeAnchorRpm(layerDef.baseRpm),
            };
          }),
        );
      }

      if (entry.backfire) {
        const selected = selectPreferredAudioFormat(entry.backfire.sources, this.canPlayTypeFn);
        if (selected) {
          const url = resolveSampleSourceUrl(selected.url, basePath);
          const gain = normalizeGain(entry.backfire.gain);
          tasks.push(
            this.fetchAndDecode(ctx, url, signal).then((decoded) => {
              if (!decoded || signal.aborted || this.disposed) return;
              bank.backfire = decoded;
              bank.backfireGain = gain;
            }),
          );
        }
      }

      if (entry.skid) {
        const selected = selectPreferredAudioFormat(entry.skid.sources, this.canPlayTypeFn);
        if (selected) {
          const url = resolveSampleSourceUrl(selected.url, basePath);
          const gain = normalizeGain(entry.skid.gain);
          tasks.push(
            this.fetchAndDecode(ctx, url, signal).then((decoded) => {
              if (!decoded || signal.aborted || this.disposed) return;
              bank.skid = decoded;
              bank.skidGain = gain;
            }),
          );
        }
      }

      if (tasks.length === 0) return null;
      await Promise.all(tasks);

      if (signal.aborted || this.disposed) return null;

      bank.hasEngineLoops = Boolean(
        bank.idle || bank.low || bank.mid || bank.high || bank.offload,
      );
      if (!bank.hasEngineLoops && !bank.backfire && !bank.skid) {
        return null;
      }

      this.setCached(cacheKey, bank);
      return bank;
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
        this.activeCacheKey = null;
      }
    }
  }

  getCachedBankCount(): number {
    return this.bankCache.size;
  }

  /**
   * Refreshes LRU order for an already-cached bank key without triggering network I/O.
   */
  touchCachedBank(cacheKey: string): boolean {
    return this.getCached(cacheKey) !== null;
  }

  dispose(): void {
    this.disposed = true;
    this.abortPending();
    this.bankCache.clear();
    this.manifestPromise = null;
    this.cachedManifest = null;
  }
}
