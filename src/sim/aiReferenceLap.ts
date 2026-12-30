export interface AiReferenceLapRawSample {
  /** Normalized progress along the track loop in [0, 1). */
  t: number;
  /** Signed lateral offset from track centerline in meters. */
  lateralOffset: number;
  /** Vehicle speed in m/s. */
  speedMs: number;
  /** Applied brake in [0, 1]. */
  brake: number;
  /** Applied throttle in [0, 1]. */
  throttle: number;
}

export interface AiReferenceLapSample {
  lateralOffset: number;
  speedMs: number;
  brake: number;
  throttle: number;
}

export interface AiReferenceLap {
  version: 1;
  trackId: string;
  carSpecId: string;
  lapTimeSec: number;
  sampleCount: number;
  recordedAtIso: string;
  /** Resampled & cyclically smoothed channels indexed 0..sampleCount-1 for t = i / sampleCount. */
  lateralOffset: Float32Array;
  speedMs: Float32Array;
  brake: Float32Array;
  throttle: Float32Array;
}

export interface AiReferenceLapSummary {
  trackId: string;
  carSpecId: string;
  lapTimeSec: number;
  sampleCount: number;
  recordedAtIso: string;
}

export interface AiRefStorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const AI_REF_LAP_STORAGE_PREFIX = 'apex_horizon_ai_ref_lap_v1_';
export const DEFAULT_AI_REF_LAP_SAMPLES = 512;
const MIN_AI_REF_LAP_SAMPLES = 64;
const MAX_AI_REF_LAP_SAMPLES = 2048;
const MIN_RAW_SAMPLES_FOR_COMMIT = 32;
const MAX_RAW_SAMPLES_BUFFERED = 12000;
const MIN_T_STEP_RECORD = 0.0004;
const COVERAGE_SECTOR_COUNT = 16;
const MIN_SECTORS_COVERED = 14;
const MIN_VALID_LAP_TIME_SEC = 5;

function wrapUnitT(t: number): number {
  const w = t % 1;
  return w < 0 ? w + 1 : w;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function getDefaultStorage(): AiRefStorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage access
  }
  return null;
}

function makeStorageKey(trackId: string, carSpecId: string): string {
  return `${AI_REF_LAP_STORAGE_PREFIX}${trackId}__${carSpecId}`;
}

/**
 * Applies zero-phase cyclic binomial smoothing [0.25, 0.5, 0.25] to a periodic channel.
 * Preserves loop continuity across t = 1 -> 0 while eliminating high-frequency steering/pedal jitter.
 */
export function smoothCyclicChannel(values: Float32Array, passes: number): Float32Array {
  const n = values.length;
  if (n < 3 || passes <= 0) return new Float32Array(values);
  let src = new Float32Array(values);
  let dst = new Float32Array(n);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) {
      const prev = src[(i - 1 + n) % n];
      const curr = src[i];
      const next = src[(i + 1) % n];
      dst[i] = 0.25 * prev + 0.5 * curr + 0.25 * next;
    }
    const tmp = src;
    src = dst;
    dst = tmp;
  }
  return src;
}

export interface ResampleReferenceLapOptions {
  sampleCount?: number;
  lateralSmoothingPasses?: number;
  speedSmoothingPasses?: number;
  pedalSmoothingPasses?: number;
  maxAbsLateralOffset?: number;
}

/**
 * Resamples unordered or irregularly spaced raw lap samples onto a uniform cyclic grid
 * t_i = i / sampleCount in [0, 1) and applies gentle cyclic smoothing against zigzagging.
 */
export function resampleReferenceLap(
  rawSamples: readonly AiReferenceLapRawSample[],
  meta: {
    trackId: string;
    carSpecId: string;
    lapTimeSec: number;
    recordedAtIso?: string;
  },
  options?: ResampleReferenceLapOptions,
): AiReferenceLap | null {
  if (
    !meta.trackId ||
    !meta.carSpecId ||
    !Number.isFinite(meta.lapTimeSec) ||
    meta.lapTimeSec <= MIN_VALID_LAP_TIME_SEC ||
    rawSamples.length < 4
  ) {
    return null;
  }

  const sampleCount = clamp(
    Math.round(options?.sampleCount ?? DEFAULT_AI_REF_LAP_SAMPLES),
    MIN_AI_REF_LAP_SAMPLES,
    MAX_AI_REF_LAP_SAMPLES,
  );
  const maxAbsLat = options?.maxAbsLateralOffset;

  // Normalize and sort by wrapped track progress t in [0, 1)
  const sorted: AiReferenceLapRawSample[] = [];
  for (let i = 0; i < rawSamples.length; i++) {
    const s = rawSamples[i];
    if (
      !Number.isFinite(s.t) ||
      !Number.isFinite(s.lateralOffset) ||
      !Number.isFinite(s.speedMs) ||
      !Number.isFinite(s.brake) ||
      !Number.isFinite(s.throttle)
    ) {
      continue;
    }
    sorted.push({
      t: wrapUnitT(s.t),
      lateralOffset:
        maxAbsLat !== undefined ? clamp(s.lateralOffset, -maxAbsLat, maxAbsLat) : s.lateralOffset,
      speedMs: Math.max(0, s.speedMs),
      brake: clamp(s.brake, 0, 1),
      throttle: clamp(s.throttle, 0, 1),
    });
  }
  if (sorted.length < 4) return null;
  sorted.sort((a, b) => a.t - b.t);

  // Deduplicate samples with virtually identical t by averaging them
  const unique: AiReferenceLapRawSample[] = [];
  let idx = 0;
  while (idx < sorted.length) {
    const baseT = sorted[idx].t;
    let sumLat = sorted[idx].lateralOffset;
    let sumSpd = sorted[idx].speedMs;
    let sumBrk = sorted[idx].brake;
    let sumThr = sorted[idx].throttle;
    let count = 1;
    let j = idx + 1;
    while (j < sorted.length && sorted[j].t - baseT < 1e-6) {
      sumLat += sorted[j].lateralOffset;
      sumSpd += sorted[j].speedMs;
      sumBrk += sorted[j].brake;
      sumThr += sorted[j].throttle;
      count++;
      j++;
    }
    unique.push({
      t: baseT,
      lateralOffset: sumLat / count,
      speedMs: sumSpd / count,
      brake: sumBrk / count,
      throttle: sumThr / count,
    });
    idx = j;
  }
  if (unique.length < 4) return null;

  const latArr = new Float32Array(sampleCount);
  const spdArr = new Float32Array(sampleCount);
  const brkArr = new Float32Array(sampleCount);
  const thrArr = new Float32Array(sampleCount);

  const m = unique.length;
  // Two-pointer cyclic linear interpolation across [0, 1)
  let ptr = 0;
  for (let i = 0; i < sampleCount; i++) {
    const targetT = i / sampleCount;
    while (ptr + 1 < m && unique[ptr + 1].t <= targetT) {
      ptr++;
    }
    let a: AiReferenceLapRawSample;
    let b: AiReferenceLapRawSample;
    let span: number;
    let dist: number;
    if (targetT < unique[0].t) {
      // Wrap between last sample (at t - 1) and first sample
      a = unique[m - 1];
      b = unique[0];
      span = 1 - a.t + b.t;
      dist = 1 - a.t + targetT;
    } else if (ptr === m - 1) {
      // Wrap between last sample and first sample (at t + 1)
      a = unique[m - 1];
      b = unique[0];
      span = 1 - a.t + b.t;
      dist = targetT - a.t;
    } else {
      a = unique[ptr];
      b = unique[ptr + 1];
      span = b.t - a.t;
      dist = targetT - a.t;
    }
    const alpha = span > 1e-7 ? clamp(dist / span, 0, 1) : 0;
    latArr[i] = a.lateralOffset + (b.lateralOffset - a.lateralOffset) * alpha;
    spdArr[i] = a.speedMs + (b.speedMs - a.speedMs) * alpha;
    brkArr[i] = a.brake + (b.brake - a.brake) * alpha;
    thrArr[i] = a.throttle + (b.throttle - a.throttle) * alpha;
  }

  const latPasses = options?.lateralSmoothingPasses ?? 4;
  const spdPasses = options?.speedSmoothingPasses ?? 2;
  const pedPasses = options?.pedalSmoothingPasses ?? 2;

  const smoothedLat = smoothCyclicChannel(latArr, latPasses);
  const smoothedSpd = smoothCyclicChannel(spdArr, spdPasses);
  const smoothedBrk = smoothCyclicChannel(brkArr, pedPasses);
  const smoothedThr = smoothCyclicChannel(thrArr, pedPasses);

  for (let i = 0; i < sampleCount; i++) {
    if (maxAbsLat !== undefined) {
      smoothedLat[i] = clamp(smoothedLat[i], -maxAbsLat, maxAbsLat);
    }
    smoothedSpd[i] = Math.max(0, smoothedSpd[i]);
    smoothedBrk[i] = clamp(smoothedBrk[i], 0, 1);
    smoothedThr[i] = clamp(smoothedThr[i], 0, 1);
  }

  return {
    version: 1,
    trackId: meta.trackId,
    carSpecId: meta.carSpecId,
    lapTimeSec: Number(meta.lapTimeSec.toFixed(3)),
    sampleCount,
    recordedAtIso: meta.recordedAtIso ?? new Date().toISOString(),
    lateralOffset: smoothedLat,
    speedMs: smoothedSpd,
    brake: smoothedBrk,
    throttle: smoothedThr,
  };
}

export interface RecordSampleInput extends AiReferenceLapRawSample {
  offTrack?: boolean;
  wrongWay?: boolean;
}

export interface CommitReferenceLapParams extends ResampleReferenceLapOptions {
  trackId: string;
  carSpecId: string;
  lapTimeSec: number;
  recordedAtIso?: string;
}

/**
 * Stateful recorder that captures a player's current lap and only produces an
 * AiReferenceLap if the lap is complete and strictly clean (no off-track, wrong-way, or reset).
 */
export class AiReferenceLapRecorder {
  private samples: AiReferenceLapRawSample[] = [];
  private isDirty = false;
  private lastRecordedT = -1;
  private sectorMask = 0;

  reset(): void {
    this.samples = [];
    this.isDirty = false;
    this.lastRecordedT = -1;
    this.sectorMask = 0;
  }

  invalidateLap(): void {
    this.isDirty = true;
  }

  isCurrentLapClean(): boolean {
    return !this.isDirty;
  }

  getSampleCount(): number {
    return this.samples.length;
  }

  getCoveredSectorCount(): number {
    let m = this.sectorMask;
    let count = 0;
    while (m !== 0) {
      count += m & 1;
      m >>>= 1;
    }
    return count;
  }

  recordSample(input: RecordSampleInput): void {
    if (input.offTrack || input.wrongWay) {
      this.isDirty = true;
      return;
    }
    if (this.isDirty || this.samples.length >= MAX_RAW_SAMPLES_BUFFERED) {
      return;
    }
    if (
      !Number.isFinite(input.t) ||
      !Number.isFinite(input.lateralOffset) ||
      !Number.isFinite(input.speedMs) ||
      !Number.isFinite(input.brake) ||
      !Number.isFinite(input.throttle)
    ) {
      return;
    }

    const t = wrapUnitT(input.t);
    if (this.lastRecordedT >= 0) {
      let dt = Math.abs(t - this.lastRecordedT);
      if (dt > 0.5) dt = 1 - dt;
      if (dt < MIN_T_STEP_RECORD) return;
    }

    this.lastRecordedT = t;
    const sector = Math.min(COVERAGE_SECTOR_COUNT - 1, Math.floor(t * COVERAGE_SECTOR_COUNT));
    this.sectorMask |= 1 << sector;

    this.samples.push({
      t,
      lateralOffset: input.lateralOffset,
      speedMs: Math.max(0, input.speedMs),
      brake: clamp(input.brake, 0, 1),
      throttle: clamp(input.throttle, 0, 1),
    });
  }

  commitLap(params: CommitReferenceLapParams): AiReferenceLap | null {
    const clean = !this.isDirty;
    const raw = this.samples;
    const sectorsCovered = this.getCoveredSectorCount();
    this.reset();

    if (
      !clean ||
      raw.length < MIN_RAW_SAMPLES_FOR_COMMIT ||
      sectorsCovered < MIN_SECTORS_COVERED ||
      !Number.isFinite(params.lapTimeSec) ||
      params.lapTimeSec <= MIN_VALID_LAP_TIME_SEC
    ) {
      return null;
    }

    return resampleReferenceLap(
      raw,
      {
        trackId: params.trackId,
        carSpecId: params.carSpecId,
        lapTimeSec: params.lapTimeSec,
        recordedAtIso: params.recordedAtIso,
      },
      {
        sampleCount: params.sampleCount,
        lateralSmoothingPasses: params.lateralSmoothingPasses,
        speedSmoothingPasses: params.speedSmoothingPasses,
        pedalSmoothingPasses: params.pedalSmoothingPasses,
        maxAbsLateralOffset: params.maxAbsLateralOffset,
      },
    );
  }
}

/** Zero-allocation cyclic linear lookup for a Float32Array channel at trackT in [0, 1). */
function sampleCyclicArray(arr: Float32Array, trackT: number): number {
  const n = arr.length;
  const wrapped = wrapUnitT(trackT);
  const fIdx = wrapped * n;
  const i0 = Math.floor(fIdx) % n;
  const i1 = (i0 + 1) % n;
  const frac = fIdx - Math.floor(fIdx);
  return arr[i0] + (arr[i1] - arr[i0]) * frac;
}

export function sampleAiRefLateralOffset(lap: AiReferenceLap, trackT: number): number {
  return sampleCyclicArray(lap.lateralOffset, trackT);
}

export function sampleAiRefSpeedMs(lap: AiReferenceLap, trackT: number): number {
  return sampleCyclicArray(lap.speedMs, trackT);
}

export function sampleAiRefBrake(lap: AiReferenceLap, trackT: number): number {
  return sampleCyclicArray(lap.brake, trackT);
}

export function sampleAiRefThrottle(lap: AiReferenceLap, trackT: number): number {
  return sampleCyclicArray(lap.throttle, trackT);
}

export function sampleAiReferenceLap(
  lap: AiReferenceLap,
  trackT: number,
  out?: AiReferenceLapSample,
): AiReferenceLapSample {
  const n = lap.sampleCount;
  const wrapped = wrapUnitT(trackT);
  const fIdx = wrapped * n;
  const i0 = Math.floor(fIdx) % n;
  const i1 = (i0 + 1) % n;
  const frac = fIdx - Math.floor(fIdx);

  const lateralOffset = lap.lateralOffset[i0] + (lap.lateralOffset[i1] - lap.lateralOffset[i0]) * frac;
  const speedMs = lap.speedMs[i0] + (lap.speedMs[i1] - lap.speedMs[i0]) * frac;
  const brake = lap.brake[i0] + (lap.brake[i1] - lap.brake[i0]) * frac;
  const throttle = lap.throttle[i0] + (lap.throttle[i1] - lap.throttle[i0]) * frac;

  if (out) {
    out.lateralOffset = lateralOffset;
    out.speedMs = speedMs;
    out.brake = brake;
    out.throttle = throttle;
    return out;
  }
  return { lateralOffset, speedMs, brake, throttle };
}

export function summarizeAiReferenceLap(lap: AiReferenceLap | null): AiReferenceLapSummary | null {
  if (!lap) return null;
  return {
    trackId: lap.trackId,
    carSpecId: lap.carSpecId,
    lapTimeSec: lap.lapTimeSec,
    sampleCount: lap.sampleCount,
    recordedAtIso: lap.recordedAtIso,
  };
}

interface SerializedAiReferenceLap {
  version: 1;
  trackId: string;
  carSpecId: string;
  lapTimeSec: number;
  sampleCount: number;
  recordedAtIso: string;
  lateralOffset: number[];
  speedMs: number[];
  brake: number[];
  throttle: number[];
}

function roundArray(arr: Float32Array, decimals: number): number[] {
  const factor = Math.pow(10, decimals);
  const out = new Array<number>(arr.length);
  for (let i = 0; i < arr.length; i++) {
    out[i] = Math.round(arr[i] * factor) / factor;
  }
  return out;
}

export function exportAiReferenceLapToJson(lap: AiReferenceLap): string {
  const payload: SerializedAiReferenceLap = {
    version: 1,
    trackId: lap.trackId,
    carSpecId: lap.carSpecId,
    lapTimeSec: Number(lap.lapTimeSec.toFixed(3)),
    sampleCount: lap.sampleCount,
    recordedAtIso: lap.recordedAtIso,
    lateralOffset: roundArray(lap.lateralOffset, 3),
    speedMs: roundArray(lap.speedMs, 2),
    brake: roundArray(lap.brake, 3),
    throttle: roundArray(lap.throttle, 3),
  };
  return JSON.stringify(payload);
}

function isFiniteNumberArray(val: unknown, expectedLen: number): val is number[] {
  if (!Array.isArray(val) || val.length !== expectedLen) return false;
  for (let i = 0; i < expectedLen; i++) {
    if (typeof val[i] !== 'number' || !Number.isFinite(val[i])) return false;
  }
  return true;
}

export function importAiReferenceLapFromJson(rawJson: string): AiReferenceLap | null {
  try {
    const parsed = JSON.parse(rawJson) as Partial<SerializedAiReferenceLap> | null;
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return null;
    if (typeof parsed.trackId !== 'string' || parsed.trackId.trim().length === 0) return null;
    if (typeof parsed.carSpecId !== 'string' || parsed.carSpecId.trim().length === 0) return null;
    if (
      typeof parsed.lapTimeSec !== 'number' ||
      !Number.isFinite(parsed.lapTimeSec) ||
      parsed.lapTimeSec <= MIN_VALID_LAP_TIME_SEC
    ) {
      return null;
    }

    const n = Array.isArray(parsed.lateralOffset) ? parsed.lateralOffset.length : 0;
    if (n < MIN_AI_REF_LAP_SAMPLES || n > MAX_AI_REF_LAP_SAMPLES) return null;
    if (parsed.sampleCount !== undefined && parsed.sampleCount !== n) return null;
    if (
      !isFiniteNumberArray(parsed.lateralOffset, n) ||
      !isFiniteNumberArray(parsed.speedMs, n) ||
      !isFiniteNumberArray(parsed.brake, n) ||
      !isFiniteNumberArray(parsed.throttle, n)
    ) {
      return null;
    }

    const lateralOffset = new Float32Array(n);
    const speedMs = new Float32Array(n);
    const brake = new Float32Array(n);
    const throttle = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      lateralOffset[i] = parsed.lateralOffset[i];
      speedMs[i] = Math.max(0, parsed.speedMs[i]);
      brake[i] = clamp(parsed.brake[i], 0, 1);
      throttle[i] = clamp(parsed.throttle[i], 0, 1);
    }

    return {
      version: 1,
      trackId: parsed.trackId,
      carSpecId: parsed.carSpecId,
      lapTimeSec: Number(parsed.lapTimeSec.toFixed(3)),
      sampleCount: n,
      recordedAtIso:
        typeof parsed.recordedAtIso === 'string' && parsed.recordedAtIso.length > 0
          ? parsed.recordedAtIso
          : new Date().toISOString(),
      lateralOffset,
      speedMs,
      brake,
      throttle,
    };
  } catch {
    return null;
  }
}

export function saveAiReferenceLap(
  lap: AiReferenceLap,
  storage: AiRefStorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(makeStorageKey(lap.trackId, lap.carSpecId), exportAiReferenceLapToJson(lap));
    return true;
  } catch {
    return false;
  }
}

export function loadAiReferenceLap(
  trackId: string,
  carSpecId: string,
  storage: AiRefStorageLike | null = getDefaultStorage(),
): AiReferenceLap | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(makeStorageKey(trackId, carSpecId));
    if (!raw) return null;
    const parsed = importAiReferenceLapFromJson(raw);
    if (!parsed || parsed.trackId !== trackId || parsed.carSpecId !== carSpecId) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Automatically retains only the fastest clean lap per (trackId, carSpecId).
 */
export function saveAiReferenceLapIfFaster(
  lap: AiReferenceLap,
  storage: AiRefStorageLike | null = getDefaultStorage(),
): { saved: boolean; previousBestSec: number | null } {
  const existing = loadAiReferenceLap(lap.trackId, lap.carSpecId, storage);
  const previousBestSec = existing ? existing.lapTimeSec : null;
  if (existing && existing.lapTimeSec <= lap.lapTimeSec) {
    return { saved: false, previousBestSec };
  }
  const saved = saveAiReferenceLap(lap, storage);
  return { saved, previousBestSec };
}

export function listAiReferenceLaps(
  trackId?: string,
  storage: AiRefStorageLike | null = getDefaultStorage(),
): AiReferenceLap[] {
  if (!storage) return [];
  const prefix = trackId
    ? `${AI_REF_LAP_STORAGE_PREFIX}${trackId}__`
    : AI_REF_LAP_STORAGE_PREFIX;
  const laps: AiReferenceLap[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || !key.startsWith(prefix)) continue;
      const raw = storage.getItem(key);
      if (!raw) continue;
      const parsed = importAiReferenceLapFromJson(raw);
      if (!parsed) continue;
      if (trackId && parsed.trackId !== trackId) continue;
      laps.push(parsed);
    }
  } catch {
    return laps;
  }
  laps.sort((a, b) => a.lapTimeSec - b.lapTimeSec);
  return laps;
}

/**
 * Loads the exact (trackId, preferredCarSpecId) reference lap if present,
 * otherwise falls back to the fastest saved reference lap for that trackId.
 */
export function loadBestAiReferenceLapForTrack(
  trackId: string,
  preferredCarSpecId?: string,
  storage: AiRefStorageLike | null = getDefaultStorage(),
): AiReferenceLap | null {
  if (!storage) return null;
  if (preferredCarSpecId) {
    const exact = loadAiReferenceLap(trackId, preferredCarSpecId, storage);
    if (exact) return exact;
  }
  const all = listAiReferenceLaps(trackId, storage);
  return all.length > 0 ? all[0] : null;
}

export function deleteAiReferenceLap(
  trackId: string,
  carSpecId?: string,
  storage: AiRefStorageLike | null = getDefaultStorage(),
): number {
  if (!storage) return 0;
  try {
    if (carSpecId) {
      const key = makeStorageKey(trackId, carSpecId);
      const existed = storage.getItem(key) !== null;
      storage.removeItem(key);
      return existed ? 1 : 0;
    }
    const prefix = `${AI_REF_LAP_STORAGE_PREFIX}${trackId}__`;
    const keysToDelete: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith(prefix)) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) {
      storage.removeItem(key);
    }
    return keysToDelete.length;
  } catch {
    return 0;
  }
}
