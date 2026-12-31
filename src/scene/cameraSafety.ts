import { RaceTrack, RUNOFF_HALF_WIDTH } from '../sim/track';

export interface TvCameraStation {
  t: number;
  x: number;
  y: number;
  z: number;
}

export type GroundHeightSampler = (x: number, z: number, refY: number) => number | null | undefined;

/** Returns `value` if finite, otherwise `fallback` (or 0 if fallback is also non-finite). */
export function sanitizeFiniteNumber(value: number | undefined | null, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return Number.isFinite(fallback) ? fallback : 0;
}

/**
 * Clamps an elevation (`y`) safely above terrain/ground height and track fallback elevation.
 * Catches `NaN`, `undefined`, non-finite, and absurdly low values (e.g. under-terrain or fall-through).
 */
export function clampElevationAboveGround(
  y: number | undefined | null,
  groundY: number | undefined | null,
  fallbackTrackY: number,
  minClearance: number,
  maxBelowTrackTolerance = 6.0,
): number {
  const safeTrackY = Number.isFinite(fallbackTrackY) ? fallbackTrackY : 0;
  const safeClearance = Number.isFinite(minClearance) ? Math.max(0, minClearance) : 0.5;
  const hasValidGround =
    typeof groundY === 'number' &&
    Number.isFinite(groundY) &&
    groundY >= safeTrackY - maxBelowTrackTolerance;
  const floorY = hasValidGround ? Math.max(groundY, safeTrackY - maxBelowTrackTolerance) : safeTrackY;
  const minAllowedY = floorY + safeClearance;

  if (typeof y !== 'number' || !Number.isFinite(y) || y < safeTrackY - maxBelowTrackTolerance) {
    return Math.max(safeTrackY + safeClearance, minAllowedY);
  }
  return Math.max(y, minAllowedY);
}

/**
 * Builds elevated trackside TV camera stations along the **active** track.
 * Samples terrain/ground height at each station's offset `(x, z)` so hills, embankments,
 * or GLB circuit elevation differences can never place a TV camera underneath the mesh.
 */
export function buildTvCameraStations(
  track: RaceTrack,
  sampleGroundY?: GroundHeightSampler,
  count = 10,
): TvCameraStation[] {
  const stations: TvCameraStation[] = [];
  const stationCount = Math.max(4, Math.floor(count));
  const baseRunoff = Math.max(RUNOFF_HALF_WIDTH, track.trackHalfWidth + 4.5);

  for (let i = 0; i < stationCount; i++) {
    const t = i / stationCount;
    const s = track.sampleAt(t);
    const side = i === 0 ? 1 : i % 2 === 0 ? -1 : 1;
    const offset = baseRunoff + (i === 0 ? 2.5 : 4.2);
    const height = i === 0 ? 5.6 : 3.0 + (i % 3) * 1.1;

    const x = sanitizeFiniteNumber(s.x + s.rx * side * offset, s.x);
    const z = sanitizeFiniteNumber(s.z + s.rz * side * offset, s.z);
    const trackY = sanitizeFiniteNumber(s.y, 0);
    const sampledGround = sampleGroundY ? sampleGroundY(x, z, trackY) : null;
    const safeGround =
      typeof sampledGround === 'number' && Number.isFinite(sampledGround)
        ? Math.max(sampledGround, trackY)
        : trackY;
    const y = clampElevationAboveGround(safeGround + height, sampledGround, trackY, 2.4);

    stations.push({ t, x, y, z });
  }

  return stations;
}

/**
 * Picks the best TV camera station slightly ahead of the car along the active track.
 */
export function selectInitialTvCameraIndex(
  stations: ReadonlyArray<TvCameraStation>,
  carTrackT: number,
  totalLength: number,
): number {
  if (stations.length === 0) return 0;
  const safeT = Number.isFinite(carTrackT) ? ((carTrackT % 1) + 1) % 1 : 0;
  const safeLen = Number.isFinite(totalLength) && totalLength > 1 ? totalLength : 1000;

  let bestIdx = 0;
  let bestAhead = Infinity;
  for (let i = 0; i < stations.length; i++) {
    let dtAhead = stations[i].t - safeT;
    if (dtAhead < 0) dtAhead += 1;
    const metersAhead = dtAhead * safeLen;
    if (metersAhead >= 15 && metersAhead < bestAhead) {
      bestAhead = metersAhead;
      bestIdx = i;
    }
  }
  return bestIdx;
}
