export interface GhostSample {
  t: number; // Elapsed seconds in lap
  x: number;
  y: number;
  z: number;
  yaw: number;
  roadPitch: number;
}

export interface GhostRecording {
  trackId: string;
  carModelKey: string;
  lapTimeSec: number;
  samples: GhostSample[];
}

const GHOST_STORAGE_PREFIX = 'apex_horizon_ghost_v1_';
const SAMPLE_INTERVAL_SEC = 0.1;
const MAX_SAMPLES = 1200; // Up to 120 seconds per lap

function shortestAngleLerp(a: number, b: number, alpha: number): number {
  let diff = (b - a) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * alpha;
}

export class LapGhostRecorder {
  private samples: GhostSample[] = [];
  private nextSampleSec = 0;

  reset(): void {
    this.samples = [];
    this.nextSampleSec = 0;
  }

  record(
    lapElapsedSec: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    roadPitch: number,
  ): void {
    if (this.samples.length >= MAX_SAMPLES) return;
    if (lapElapsedSec < this.nextSampleSec - 1e-4 && this.samples.length > 0) return;

    this.samples.push({
      t: Number(lapElapsedSec.toFixed(3)),
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      z: Number(z.toFixed(2)),
      yaw: Number(yaw.toFixed(3)),
      roadPitch: Number(roadPitch.toFixed(3)),
    });
    this.nextSampleSec = lapElapsedSec + SAMPLE_INTERVAL_SEC;
  }

  commit(trackId: string, carModelKey: string, lapTimeSec: number): GhostRecording | null {
    if (this.samples.length < 10 || !Number.isFinite(lapTimeSec) || lapTimeSec <= 5) {
      this.reset();
      return null;
    }
    const last = this.samples[this.samples.length - 1];
    const finalized: GhostSample[] = [...this.samples];
    if (lapTimeSec > last.t + 0.01) {
      finalized.push({ ...last, t: Number(lapTimeSec.toFixed(3)) });
    }
    const rec: GhostRecording = {
      trackId,
      carModelKey,
      lapTimeSec,
      samples: finalized,
    };
    this.reset();
    return rec;
  }
}

export function sampleGhostPose(
  recording: GhostRecording | null,
  lapElapsedSec: number,
): GhostSample | null {
  if (!recording || recording.samples.length < 2) return null;
  const s = recording.samples;
  if (lapElapsedSec <= s[0].t) return s[0];
  const last = s[s.length - 1];
  if (lapElapsedSec >= last.t) return null;

  // Binary search for bounding interval [lo, lo + 1]
  let lo = 0;
  let hi = s.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid].t <= lapElapsedSec) lo = mid;
    else hi = mid;
  }
  const a = s[lo];
  const b = s[hi];
  const span = Math.max(1e-5, b.t - a.t);
  const alpha = Math.max(0, Math.min(1, (lapElapsedSec - a.t) / span));

  return {
    t: lapElapsedSec,
    x: a.x + (b.x - a.x) * alpha,
    y: a.y + (b.y - a.y) * alpha,
    z: a.z + (b.z - a.z) * alpha,
    yaw: shortestAngleLerp(a.yaw, b.yaw, alpha),
    roadPitch: a.roadPitch + (b.roadPitch - a.roadPitch) * alpha,
  };
}

export function saveGhostRecording(rec: GhostRecording): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    // Compact flat 6-tuple encoding minimizes localStorage footprint
    const flat: number[] = new Array(rec.samples.length * 6);
    for (let i = 0; i < rec.samples.length; i++) {
      const sp = rec.samples[i];
      const o = i * 6;
      flat[o] = sp.t;
      flat[o + 1] = sp.x;
      flat[o + 2] = sp.y;
      flat[o + 3] = sp.z;
      flat[o + 4] = sp.yaw;
      flat[o + 5] = sp.roadPitch;
    }
    const payload = JSON.stringify({
      trackId: rec.trackId,
      carModelKey: rec.carModelKey,
      lapTimeSec: Number(rec.lapTimeSec.toFixed(3)),
      flat,
    });
    window.localStorage.setItem(`${GHOST_STORAGE_PREFIX}${rec.trackId}`, payload);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadGhostRecording(trackId: string): GhostRecording | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(`${GHOST_STORAGE_PREFIX}${trackId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      trackId?: string;
      carModelKey?: string;
      lapTimeSec?: number;
      flat?: number[];
    };
    if (!parsed || !Array.isArray(parsed.flat) || parsed.flat.length < 12) return null;
    if (typeof parsed.lapTimeSec !== 'number' || !Number.isFinite(parsed.lapTimeSec)) return null;

    const count = Math.floor(parsed.flat.length / 6);
    const samples: GhostSample[] = new Array(count);
    for (let i = 0; i < count; i++) {
      const o = i * 6;
      samples[i] = {
        t: parsed.flat[o],
        x: parsed.flat[o + 1],
        y: parsed.flat[o + 2],
        z: parsed.flat[o + 3],
        yaw: parsed.flat[o + 4],
        roadPitch: parsed.flat[o + 5],
      };
    }
    return {
      trackId: parsed.trackId ?? trackId,
      carModelKey: parsed.carModelKey ?? 'ferrari',
      lapTimeSec: parsed.lapTimeSec,
      samples,
    };
  } catch {
    return null;
  }
}
