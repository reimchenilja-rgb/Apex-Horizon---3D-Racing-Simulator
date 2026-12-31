import type { Vec3 } from './track';

export const RECORD_SAMPLE_SPACING_M = 8.0;

const STORAGE_PREFIX = 'apex-horizon.customLine.v2.';

function getStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function loadCustomTrackLine(circuitId: string): Vec3[] | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_PREFIX + circuitId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    const arr = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { points?: unknown }).points)
        ? (parsed as { points: unknown[] }).points
        : null;
    if (!arr || arr.length < 12) return null;
    const pts: Vec3[] = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const p = item as Partial<Vec3>;
      if (typeof p.x === 'number' && typeof p.y === 'number' && typeof p.z === 'number' &&
          Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)) {
        pts.push({
          x: Number(p.x.toFixed(2)),
          y: Number(p.y.toFixed(2)),
          z: Number(p.z.toFixed(2)),
        });
      }
    }
    return pts.length >= 12 ? pts : null;
  } catch {
    return null;
  }
}

export function saveCustomTrackLine(circuitId: string, points: readonly Vec3[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_PREFIX + circuitId, formatCustomLineJson(circuitId, points));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearCustomTrackLine(circuitId: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_PREFIX + circuitId);
  } catch {
    // Ignore
  }
}

export function hasCustomTrackLine(circuitId: string): boolean {
  return loadCustomTrackLine(circuitId) !== null;
}

export function formatCustomLineJson(circuitId: string, points: readonly Vec3[]): string {
  const clean = points.map((p) => ({
    x: Number(p.x.toFixed(2)),
    y: Number(p.y.toFixed(2)),
    z: Number(p.z.toFixed(2)),
  }));
  return JSON.stringify(
    {
      circuitId,
      spacingM: RECORD_SAMPLE_SPACING_M,
      pointCount: clean.length,
      recordedAt: new Date().toISOString(),
      points: clean,
    },
    null,
    2,
  );
}

/**
 * Snaps control points that drifted onto grass/gravel/runoff back onto real asphalt triangles
 * along the local transverse axis (right vector). Skips snaps larger than 14m to avoid jumping hairpins.
 */
export function snapControlPointsToRoadAsphalt(
  points: readonly Vec3[],
  snapFn: (x: number, z: number, hintY: number, rx: number, rz: number) => Vec3 | null,
): Vec3[] {
  const n = points.length;
  if (n < 3) return points.map((p) => ({ ...p }));
  const out: Vec3[] = [];
  const moved = new Uint8Array(n);
  let anyMoved = false;
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const hLen = Math.hypot(tx, tz) || 1;
    const rx = -tz / hLen;
    const rz = tx / hLen;
    const snapped = snapFn(curr.x, curr.z, curr.y, rx, rz);
    const snapDist = snapped ? Math.hypot(snapped.x - curr.x, snapped.z - curr.z) : Infinity;
    if (snapped && snapDist <= 14.0) {
      out.push({
        x: Number(snapped.x.toFixed(2)),
        y: Number(snapped.y.toFixed(2)),
        z: Number(snapped.z.toFixed(2)),
      });
      if (snapDist > 0.25) {
        moved[i] = 1;
        anyMoved = true;
      }
    } else {
      out.push({ ...curr });
    }
  }

  // Feather single-point sideways snaps locally into ±2 neighbors (XZ only, Y intact)
  // so curb/seam snaps never produce razor-sharp sawtooth spikes on GLB circuits.
  if (anyMoved) {
    const origX = new Float64Array(n);
    const origZ = new Float64Array(n);
    const inZone = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      origX[i] = out[i].x;
      origZ[i] = out[i].z;
      if (moved[i]) {
        for (let k = -2; k <= 2; k++) {
          inZone[(i + k + n) % n] = 1;
        }
      }
    }
    const maxFeatherDisp = 2.5;
    const applyPass = (weight: number) => {
      const nextX = new Float64Array(n);
      const nextZ = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        if (!inZone[i]) {
          nextX[i] = out[i].x;
          nextZ[i] = out[i].z;
          continue;
        }
        const p = out[(i - 1 + n) % n];
        const c = out[i];
        const q = out[(i + 1) % n];
        let nx = c.x + weight * (0.5 * (p.x + q.x) - c.x);
        let nz = c.z + weight * (0.5 * (p.z + q.z) - c.z);
        const dx = nx - origX[i];
        const dz = nz - origZ[i];
        const dist = Math.hypot(dx, dz);
        if (dist > maxFeatherDisp) {
          const s = maxFeatherDisp / dist;
          nx = origX[i] + dx * s;
          nz = origZ[i] + dz * s;
        }
        nextX[i] = nx;
        nextZ[i] = nz;
      }
      for (let i = 0; i < n; i++) {
        if (inZone[i]) {
          out[i].x = Number(nextX[i].toFixed(2));
          out[i].z = Number(nextZ[i].toFixed(2));
        }
      }
    };
    for (let pass = 0; pass < 2; pass++) {
      applyPass(0.5);
      applyPass(-0.46);
    }
  }

  return out;
}
