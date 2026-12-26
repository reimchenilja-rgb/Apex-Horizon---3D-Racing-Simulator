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
    if (snapped && Math.hypot(snapped.x - curr.x, snapped.z - curr.z) <= 14.0) {
      out.push({
        x: Number(snapped.x.toFixed(2)),
        y: Number(snapped.y.toFixed(2)),
        z: Number(snapped.z.toFixed(2)),
      });
    } else {
      out.push({ ...curr });
    }
  }
  return out;
}
