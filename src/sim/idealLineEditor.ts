export interface WorldPoint2D {
  x: number;
  z: number;
}

export interface IdealLineControlPoint {
  t: number; // 0..1 normalized progress along closed loop
  lateralOffset: number; // signed meters (+ right of centerline, - left)
  x?: number; // optional exact world X coordinate
  z?: number; // optional exact world Z coordinate
}

export interface CustomIdealLineRecord {
  version: 1;
  trackId: string;
  updatedAt: string;
  maxLateralOffset: number;
  controlPoints: IdealLineControlPoint[];
}

export interface IdealLineTrackGeometry {
  config: { name: string };
  totalLength: number;
  trackHalfWidth: number;
  sampleCount: number;
  samples: readonly {
    t: number;
    x: number;
    z: number;
    rx: number;
    rz: number;
  }[];
}

const IDEAL_LINE_STORAGE_PREFIX = 'apex-horizon.idealLine.v1.';
const MIN_T_SEPARATION = 0.001;
/** Sanity-only bound for free-placed ideal line points (never restricts curbs/runoff/pitlane). */
export const FREE_IDEAL_LINE_MAX_OFFSET_M = 120;

export type IdealLinePointZone = 'asphalt' | 'curb' | 'offtrack';

/**
 * Sanity-only clamp for free-placed control points so non-finite or absurd values cannot break interpolation.
 */
export function clampFreeLateralOffset(offset: number): number {
  if (!Number.isFinite(offset)) return 0;
  return Math.max(-FREE_IDEAL_LINE_MAX_OFFSET_M, Math.min(FREE_IDEAL_LINE_MAX_OFFSET_M, offset));
}

/**
 * Non-blocking zone classification relative to local left/right asphalt widths.
 */
export function classifyPointZone(
  lateralOffset: number,
  leftEdgeWidth: number,
  rightEdgeWidth: number,
): IdealLinePointZone {
  const safeL = Number.isFinite(leftEdgeWidth) && leftEdgeWidth > 0 ? leftEdgeWidth : 8.2;
  const safeR = Number.isFinite(rightEdgeWidth) && rightEdgeWidth > 0 ? rightEdgeWidth : 8.2;
  const excess =
    lateralOffset < -safeL
      ? -safeL - lateralOffset
      : lateralOffset > safeR
        ? lateralOffset - safeR
        : 0;
  if (excess <= 0) return 'asphalt';
  if (excess <= 2.2) return 'curb';
  return 'offtrack';
}

function getStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function wrapT(t: number): number {
  if (!Number.isFinite(t)) return 0;
  return ((t % 1) + 1) % 1;
}

/**
 * Maximum safe lateral offset for a custom ideal line so all four tires stay cleanly on asphalt.
 */
export function getIdealLineMaxOffset(trackHalfWidth: number): number {
  const safeHalf = Number.isFinite(trackHalfWidth) && trackHalfWidth > 0 ? trackHalfWidth : 8.2;
  return Math.max(0.5, Math.min(safeHalf - 1.5, safeHalf * 0.78));
}

export function getIdealLineBoundsForWidths(
  leftEdgeWidth: number,
  rightEdgeWidth: number,
): { minOffset: number; maxOffset: number } {
  const safeL = Number.isFinite(leftEdgeWidth) && leftEdgeWidth > 0 ? leftEdgeWidth : 8.2;
  const safeR = Number.isFinite(rightEdgeWidth) && rightEdgeWidth > 0 ? rightEdgeWidth : 8.2;
  return {
    minOffset: -Math.max(0.5, Math.min(safeL - 1.2, safeL * 0.82)),
    maxOffset: Math.max(0.5, Math.min(safeR - 1.2, safeR * 0.82)),
  };
}

export function clampLateralOffsetAtSample(
  offset: number,
  leftEdgeWidth: number,
  rightEdgeWidth: number,
): number {
  if (!Number.isFinite(offset)) return 0;
  const { minOffset, maxOffset } = getIdealLineBoundsForWidths(leftEdgeWidth, rightEdgeWidth);
  return Math.max(minOffset, Math.min(maxOffset, offset));
}

export function clampLateralOffset(offset: number, trackHalfWidth: number): number {
  const maxOff = getIdealLineMaxOffset(trackHalfWidth);
  if (!Number.isFinite(offset)) return 0;
  return Math.max(-maxOff, Math.min(maxOff, offset));
}

/**
 * Filters invalid points, wraps `t` into [0, 1), clamps lateral offsets, sorts ascending by `t`,
 * and deduplicates points closer than MIN_T_SEPARATION (including cyclic wrap across 1 -> 0).
 */
export function normalizeControlPoints(
  points: readonly IdealLineControlPoint[],
  trackHalfWidth: number,
  options?: { clampToCorridor?: boolean },
): IdealLineControlPoint[] {
  const clampToCorridor = Boolean(options?.clampToCorridor);
  const cleaned: IdealLineControlPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!p || !Number.isFinite(p.t) || !Number.isFinite(p.lateralOffset)) continue;
    const cleanedPt: IdealLineControlPoint = {
      t: wrapT(p.t),
      lateralOffset: clampToCorridor
        ? clampLateralOffset(p.lateralOffset, trackHalfWidth)
        : clampFreeLateralOffset(p.lateralOffset),
    };
    if (
      typeof p.x === 'number' &&
      typeof p.z === 'number' &&
      Number.isFinite(p.x) &&
      Number.isFinite(p.z)
    ) {
      cleanedPt.x = p.x;
      cleanedPt.z = p.z;
    }
    cleaned.push(cleanedPt);
  }
  if (cleaned.length <= 1) return cleaned;

  cleaned.sort((a, b) => a.t - b.t);

  const deduped: IdealLineControlPoint[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const curr = cleaned[i];
    if (deduped.length > 0 && curr.t - deduped[deduped.length - 1].t < MIN_T_SEPARATION) {
      deduped[deduped.length - 1] = curr;
    } else {
      deduped.push(curr);
    }
  }

  // Check cyclic wrap proximity between last and first knot
  if (deduped.length >= 2) {
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    if (1 - last.t + first.t < MIN_T_SEPARATION) {
      const merged: IdealLineControlPoint = { t: first.t, lateralOffset: last.lateralOffset };
      if (
        typeof last.x === 'number' &&
        typeof last.z === 'number' &&
        Number.isFinite(last.x) &&
        Number.isFinite(last.z)
      ) {
        merged.x = last.x;
        merged.z = last.z;
      }
      deduped[0] = merged;
      deduped.pop();
    }
  }

  return deduped;
}

function computeCyclicHermiteTangents(
  pts: readonly IdealLineControlPoint[],
): { h: Float64Array; m: Float64Array } {
  const n = pts.length;
  const h = new Float64Array(n);
  const d = new Float64Array(n);
  const m = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const nextIdx = (i + 1) % n;
    const rawH = i < n - 1 ? pts[nextIdx].t - pts[i].t : 1 - pts[i].t + pts[0].t;
    h[i] = Math.max(1e-6, rawH);
    d[i] = (pts[nextIdx].lateralOffset - pts[i].lateralOffset) / h[i];
  }

  // Fritsch-Carlson / Brodlie weighted harmonic mean tangent estimator (monotone, no overshoot)
  for (let i = 0; i < n; i++) {
    const prev = (i - 1 + n) % n;
    const dPrev = d[prev];
    const dCurr = d[i];
    if (dPrev * dCurr <= 0) {
      m[i] = 0;
    } else {
      const w1 = 2 * h[i] + h[prev];
      const w2 = h[i] + 2 * h[prev];
      const rawM = (w1 + w2) / (w1 / dPrev + w2 / dCurr);
      const limit = 3 * Math.min(Math.abs(dPrev), Math.abs(dCurr));
      m[i] = Math.max(-limit, Math.min(limit, rawM));
    }
  }

  return { h, m };
}

/**
 * Evaluates a cyclic monotone cubic Hermite spline (Fritsch-Carlson / Brodlie)
 * at normalized track progress `t` in [0, 1). Expects `sortedPoints` sorted ascending by `t`.
 */
export function evaluateCyclicIdealLineAtT(
  sortedPoints: readonly IdealLineControlPoint[],
  t: number,
  maxLateralOffset: number,
): number {
  const n = sortedPoints.length;
  const maxOff = Number.isFinite(maxLateralOffset) && maxLateralOffset > 0 ? maxLateralOffset : 0;
  const clampVal = (v: number): number => Math.max(-maxOff, Math.min(maxOff, v));

  if (n === 0) return 0;
  if (n === 1) return clampVal(sortedPoints[0].lateralOffset);

  const { h, m } = computeCyclicHermiteTangents(sortedPoints);
  const wt = wrapT(t);

  let segIdx = n - 1;
  if (wt >= sortedPoints[0].t && wt < sortedPoints[n - 1].t) {
    let lo = 0;
    let hi = n - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (sortedPoints[mid].t <= wt) lo = mid;
      else hi = mid;
    }
    segIdx = lo;
  }

  const nextIdx = (segIdx + 1) % n;
  const dt = ((wt - sortedPoints[segIdx].t) % 1 + 1) % 1;
  const hi = h[segIdx];
  const u = Math.max(0, Math.min(1, dt / hi));
  const u2 = u * u;
  const u3 = u2 * u;

  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;

  const y0 = sortedPoints[segIdx].lateralOffset;
  const y1 = sortedPoints[nextIdx].lateralOffset;
  const val = h00 * y0 + h10 * hi * m[segIdx] + h01 * y1 + h11 * hi * m[nextIdx];
  return clampVal(val);
}

/**
 * Evaluates a custom ideal line across all `sampleCount` uniform track samples.
 */
export function evaluateCyclicIdealLineOffsets(
  points: readonly IdealLineControlPoint[],
  sampleCount: number,
  trackHalfWidth: number,
  edgeSamples?: readonly { leftEdgeWidth: number; rightEdgeWidth: number }[],
): Float32Array {
  const out = new Float32Array(sampleCount);
  const sorted = normalizeControlPoints(points, trackHalfWidth);
  const n = sorted.length;
  const usePerSampleBounds = Boolean(edgeSamples && edgeSamples.length === sampleCount);

  if (n === 0) return out;
  if (n === 1) {
    if (usePerSampleBounds && edgeSamples) {
      for (let i = 0; i < sampleCount; i++) {
        out[i] = clampLateralOffsetAtSample(
          sorted[0].lateralOffset,
          edgeSamples[i].leftEdgeWidth,
          edgeSamples[i].rightEdgeWidth,
        );
      }
    } else {
      out.fill(clampFreeLateralOffset(sorted[0].lateralOffset));
    }
    return out;
  }

  const { h, m } = computeCyclicHermiteTangents(sorted);
  let segIdx = 0;

  for (let i = 0; i < sampleCount; i++) {
    const wt = i / sampleCount;
    if (wt < sorted[0].t || wt >= sorted[n - 1].t) {
      segIdx = n - 1;
    } else {
      while (segIdx < n - 1 && wt >= sorted[segIdx + 1].t) {
        segIdx++;
      }
      if (segIdx === n - 1 && wt < sorted[n - 1].t) {
        segIdx = 0;
        while (segIdx < n - 1 && wt >= sorted[segIdx + 1].t) {
          segIdx++;
        }
      }
    }

    const nextIdx = (segIdx + 1) % n;
    const dt = ((wt - sorted[segIdx].t) % 1 + 1) % 1;
    const hi = h[segIdx];
    const u = Math.max(0, Math.min(1, dt / hi));
    const u2 = u * u;
    const u3 = u2 * u;

    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;

    const val =
      h00 * sorted[segIdx].lateralOffset +
      h10 * hi * m[segIdx] +
      h01 * sorted[nextIdx].lateralOffset +
      h11 * hi * m[nextIdx];
    if (usePerSampleBounds && edgeSamples) {
      out[i] = clampLateralOffsetAtSample(
        val,
        edgeSamples[i].leftEdgeWidth,
        edgeSamples[i].rightEdgeWidth,
      );
    } else {
      out[i] = clampFreeLateralOffset(val);
    }
  }

  return out;
}

function hasExactWorldCoords(p: IdealLineControlPoint): p is IdealLineControlPoint & WorldPoint2D {
  return (
    typeof p.x === 'number' &&
    typeof p.z === 'number' &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.z)
  );
}

/**
 * Evaluates one segment [p1, p2] of a closed centripetal Catmull-Rom spline (alpha = 0.5,
 * Barry-Goldman algorithm) in world XZ coordinates. Avoids cusps and overshoot on uneven spacing.
 */
function evalCentripetalCatmullRomSegmentXZ(
  p0: WorldPoint2D,
  p1: WorldPoint2D,
  p2: WorldPoint2D,
  p3: WorldPoint2D,
  u: number,
): WorldPoint2D {
  const d01 = Math.max(1e-4, Math.hypot(p1.x - p0.x, p1.z - p0.z));
  const d12 = Math.max(1e-4, Math.hypot(p2.x - p1.x, p2.z - p1.z));
  const d23 = Math.max(1e-4, Math.hypot(p3.x - p2.x, p3.z - p2.z));

  const t0 = 0;
  const t1 = Math.sqrt(d01);
  const t2 = t1 + Math.sqrt(d12);
  const t3 = t2 + Math.sqrt(d23);
  const t = t1 + u * (t2 - t1);

  const lerpAxis = (a: number, b: number, ta: number, tb: number): number => {
    const denom = tb - ta;
    if (denom < 1e-6) return b;
    return ((tb - t) / denom) * a + ((t - ta) / denom) * b;
  };
  const interp = (v0: number, v1: number, v2: number, v3: number): number => {
    const a1 = lerpAxis(v0, v1, t0, t1);
    const a2 = lerpAxis(v1, v2, t1, t2);
    const a3 = lerpAxis(v2, v3, t2, t3);
    const b1 = lerpAxis(a1, a2, t0, t2);
    const b2 = lerpAxis(a2, a3, t1, t3);
    return lerpAxis(b1, b2, t1, t2);
  };

  return {
    x: interp(p0.x, p1.x, p2.x, p3.x),
    z: interp(p0.z, p1.z, p2.z, p3.z),
  };
}

/**
 * Evaluates a closed centripetal Catmull-Rom spline directly through the given world (x, z)
 * control points so the curve passes exactly through every handle without normal-projection distortion.
 */
export function evaluateClosedWorldSpline(
  points: readonly WorldPoint2D[],
  minSamplesPerSegment = 16,
): WorldPoint2D[] {
  const n = points.length;
  if (n === 0) return [];
  if (n === 1) return [{ x: points[0].x, z: points[0].z }];
  if (n === 2) {
    return [
      { x: points[0].x, z: points[0].z },
      { x: points[1].x, z: points[1].z },
    ];
  }

  const out: WorldPoint2D[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const segChordLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const steps = Math.max(minSamplesPerSegment, Math.min(96, Math.ceil(segChordLen / 2.5)));
    out.push({ x: p1.x, z: p1.z });
    for (let k = 1; k < steps; k++) {
      out.push(evalCentripetalCatmullRomSegmentXZ(p0, p1, p2, p3, k / steps));
    }
  }
  return out;
}

/**
 * Projects a closed world-space (x, z) centripetal Catmull-Rom spline onto uniform track sample
 * lateral offsets by intersecting the local spline segments with each sample's transverse normal.
 * Falls back to cyclic 1D lateral-offset interpolation whenever exact world coordinates are missing.
 */
export function projectWorldSplineToTrackOffsets(
  track: IdealLineTrackGeometry,
  controlPoints: readonly IdealLineControlPoint[],
  edgeSamples?: readonly { leftEdgeWidth: number; rightEdgeWidth: number }[],
): Float32Array {
  const sorted = normalizeControlPoints(controlPoints, track.trackHalfWidth);
  const fallbackOffsets = evaluateCyclicIdealLineOffsets(
    sorted,
    track.sampleCount,
    track.trackHalfWidth,
    edgeSamples,
  );
  const k = sorted.length;
  if (k < 3 || !sorted.every(hasExactWorldCoords)) {
    return fallbackOffsets;
  }

  // Evaluate closed spline segment-by-segment, storing dense polyline vertices per segment
  const segPts: WorldPoint2D[][] = new Array(k);
  const segChordLen = new Float64Array(k);
  for (let seg = 0; seg < k; seg++) {
    const p0 = sorted[(seg - 1 + k) % k];
    const p1 = sorted[seg];
    const p2 = sorted[(seg + 1) % k];
    const p3 = sorted[(seg + 2) % k];
    const chord = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    segChordLen[seg] = chord;
    const steps = Math.max(16, Math.min(96, Math.ceil(chord / 2.5)));
    const pts: WorldPoint2D[] = new Array(steps + 1);
    pts[0] = { x: p1.x, z: p1.z };
    for (let s = 1; s < steps; s++) {
      pts[s] = evalCentripetalCatmullRomSegmentXZ(p0, p1, p2, p3, s / steps);
    }
    pts[steps] = { x: p2.x, z: p2.z };
    segPts[seg] = pts;
  }

  const out = new Float32Array(track.sampleCount);
  const usePerSampleBounds = Boolean(edgeSamples && edgeSamples.length === track.sampleCount);
  const sampleCount = track.sampleCount;

  let curSeg = 0;
  for (let i = 0; i < sampleCount; i++) {
    const wt = i / sampleCount;
    if (wt < sorted[0].t || wt >= sorted[k - 1].t) {
      curSeg = k - 1;
    } else {
      while (curSeg < k - 1 && wt >= sorted[curSeg + 1].t) {
        curSeg++;
      }
      if (curSeg === k - 1 && wt < sorted[k - 1].t) {
        curSeg = 0;
        while (curSeg < k - 1 && wt >= sorted[curSeg + 1].t) {
          curSeg++;
        }
      }
    }

    const s = track.samples[i];
    // Horizontal unit tangent (since track.ts defines rx = -tz, rz = tx)
    const rLen = Math.hypot(s.rx, s.rz) || 1;
    const rx = s.rx / rLen;
    const rz = s.rz / rLen;
    const tx = rz;
    const tz = -rx;

    const candidateSegs = [(curSeg - 1 + k) % k, curSeg, (curSeg + 1) % k];
    let bestLat = Infinity;
    let found = false;

    for (let cIdx = 0; cIdx < candidateSegs.length; cIdx++) {
      const seg = candidateSegs[cIdx];
      const nextIdx = (seg + 1) % k;
      const dt = seg < k - 1 ? sorted[nextIdx].t - sorted[seg].t : 1 - sorted[seg].t + sorted[0].t;
      if (dt > 0.45) {
        const pA = sorted[seg];
        const pB = sorted[nextIdx];
        const segMidX = (pA.x + pB.x) * 0.5;
        const segMidZ = (pA.z + pB.z) * 0.5;
        const chordHalf = segChordLen[seg] * 0.5 + FREE_IDEAL_LINE_MAX_OFFSET_M;
        if (Math.hypot(s.x - segMidX, s.z - segMidZ) > chordHalf) {
          continue;
        }
      }

      const poly = segPts[seg];
      for (let j = 0; j < poly.length - 1; j++) {
        const a = poly[j];
        const b = poly[j + 1];
        const fa = (a.x - s.x) * tx + (a.z - s.z) * tz;
        const fb = (b.x - s.x) * tx + (b.z - s.z) * tz;
        if ((fa <= 0 && fb >= 0) || (fa >= 0 && fb <= 0)) {
          const denom = fb - fa;
          const alpha = Math.abs(denom) < 1e-9 ? 0.5 : -fa / denom;
          const ix = a.x + alpha * (b.x - a.x);
          const iz = a.z + alpha * (b.z - a.z);
          const lat = (ix - s.x) * rx + (iz - s.z) * rz;
          if (Math.abs(lat) <= FREE_IDEAL_LINE_MAX_OFFSET_M && Math.abs(lat) < Math.abs(bestLat)) {
            bestLat = lat;
            found = true;
          }
        }
      }
    }

    const val = found ? bestLat : fallbackOffsets[i];
    if (usePerSampleBounds && edgeSamples) {
      out[i] = clampLateralOffsetAtSample(
        val,
        edgeSamples[i].leftEdgeWidth,
        edgeSamples[i].rightEdgeWidth,
      );
    } else {
      out[i] = clampFreeLateralOffset(val);
    }
  }

  return out;
}

/**
 * Evaluates custom ideal line offsets along a track: uses direct world-space (x, z) spline
 * projection when >= 3 points include exact world coordinates, otherwise falls back to 1D
 * cyclic monotone Hermite offset interpolation.
 */
export function evaluateCustomIdealLineTrackOffsets(
  points: readonly IdealLineControlPoint[],
  track: IdealLineTrackGeometry,
  edgeSamples?: readonly { leftEdgeWidth: number; rightEdgeWidth: number }[],
): Float32Array {
  const sorted = normalizeControlPoints(points, track.trackHalfWidth);
  if (sorted.length >= 3 && sorted.every(hasExactWorldCoords)) {
    return projectWorldSplineToTrackOffsets(track, sorted, edgeSamples);
  }
  return evaluateCyclicIdealLineOffsets(sorted, track.sampleCount, track.trackHalfWidth, edgeSamples);
}

/**
 * Seeds editable control points sampled from the track's auto-computed default racing line.
 * When `options.adaptive` is enabled and `track.samples` with curvature are present, tight
 * corners receive denser handles while long straights remain clean.
 */
export function seedControlPointsFromAutoLine(
  track: {
    sampleCount: number;
    totalLength?: number;
    trackHalfWidth: number;
    defaultIdealLaneOffsets: Float32Array;
    samples?: readonly {
      t: number;
      x: number;
      z: number;
      rx: number;
      rz: number;
      curvature?: number;
    }[];
  },
  count = 24,
  options?: { adaptive?: boolean },
): IdealLineControlPoint[] {
  const safeCount = Math.max(4, Math.round(count));
  const offsets = track.defaultIdealLaneOffsets;
  const n = offsets.length;
  if (n === 0) return [];

  const hasSamples = Boolean(track.samples && track.samples.length === n);
  const useAdaptive =
    Boolean(options?.adaptive) &&
    hasSamples &&
    track.samples!.some((s) => typeof s.curvature === 'number' && Number.isFinite(s.curvature));

  let ts: number[];
  if (useAdaptive && track.samples) {
    const cumW = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const k = Math.abs(track.samples[i].curvature ?? 0);
      cumW[i + 1] = cumW[i] + (1 + 240 * k + 6000 * k * k);
    }
    const totalW = cumW[n];
    ts = new Array(safeCount);
    for (let i = 0; i < safeCount; i++) {
      const target = (i / safeCount) * totalW;
      let lo = 0;
      let hi = n;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (cumW[mid] <= target) lo = mid;
        else hi = mid;
      }
      const span = Math.max(1e-9, cumW[hi] - cumW[lo]);
      const frac = (target - cumW[lo]) / span;
      ts[i] = ((lo + frac) / n) % 1;
    }
  } else {
    ts = new Array(safeCount);
    for (let i = 0; i < safeCount; i++) {
      ts[i] = i / safeCount;
    }
  }

  const out: IdealLineControlPoint[] = [];
  for (let i = 0; i < safeCount; i++) {
    const t = ts[i];
    const fIdx = t * n;
    const i0 = Math.floor(fIdx) % n;
    const i1 = (i0 + 1) % n;
    const a = fIdx - Math.floor(fIdx);
    const rawOff = offsets[i0] + (offsets[i1] - offsets[i0]) * a;
    const lat = clampLateralOffset(rawOff, track.trackHalfWidth);
    const pt: IdealLineControlPoint = {
      t: Number(t.toFixed(5)),
      lateralOffset: Number(lat.toFixed(2)),
    };
    if (hasSamples && track.samples) {
      const s0 = track.samples[i0];
      const s1 = track.samples[i1];
      const cx = s0.x + (s1.x - s0.x) * a;
      const cz = s0.z + (s1.z - s0.z) * a;
      const rx = s0.rx + (s1.rx - s0.rx) * a;
      const rz = s0.rz + (s1.rz - s0.rz) * a;
      const rLen = Math.hypot(rx, rz) || 1;
      pt.x = Number((cx + (rx / rLen) * lat).toFixed(2));
      pt.z = Number((cz + (rz / rLen) * lat).toFixed(2));
    }
    out.push(pt);
  }
  return out;
}

/**
 * Projects world (wx, wz) onto the track strictly within a local arc-length window around `centerT`
 * so dragging a control point near a tight hairpin never jumps to the opposite leg.
 */
export function projectPointNearT(
  track: {
    samples: readonly { x: number; z: number; rx: number; rz: number; t: number }[];
    sampleCount: number;
    totalLength: number;
    trackHalfWidth: number;
  },
  wx: number,
  wz: number,
  centerT: number,
  windowMeters = 45,
  lockT = false,
  clampToCorridor = false,
): IdealLineControlPoint {
  const n = track.sampleCount;
  const wrappedCenter = wrapT(centerT);

  const applyClamp = (lat: number) =>
    clampToCorridor ? clampLateralOffset(lat, track.trackHalfWidth) : clampFreeLateralOffset(lat);

  const sampleLinear = (t: number) => {
    const fIdx = wrapT(t) * n;
    const i0 = Math.floor(fIdx) % n;
    const i1 = (i0 + 1) % n;
    const a = fIdx - Math.floor(fIdx);
    const s0 = track.samples[i0];
    const s1 = track.samples[i1];
    const rx = s0.rx + (s1.rx - s0.rx) * a;
    const rz = s0.rz + (s1.rz - s0.rz) * a;
    const rLen = Math.hypot(rx, rz) || 1;
    return {
      x: s0.x + (s1.x - s0.x) * a,
      z: s0.z + (s1.z - s0.z) * a,
      rx: rx / rLen,
      rz: rz / rLen,
    };
  };

  if (lockT) {
    const s = sampleLinear(wrappedCenter);
    const lat = (wx - s.x) * s.rx + (wz - s.z) * s.rz;
    return {
      t: wrappedCenter,
      lateralOffset: applyClamp(lat),
    };
  }

  const ds = Math.max(0.01, track.totalLength / Math.max(1, n));
  const halfWin = Math.max(4, Math.ceil(windowMeters / ds));
  const centerIdx = Math.round(wrappedCenter * n) % n;

  let bestIdx = centerIdx;
  let bestDistSq = Infinity;
  for (let offset = -halfWin; offset <= halfWin; offset++) {
    const idx = (centerIdx + offset + n * 4) % n;
    const s = track.samples[idx];
    const dx = wx - s.x;
    const dz = wz - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = idx;
    }
  }

  const sCurr = track.samples[bestIdx];
  const sNext = track.samples[(bestIdx + 1) % n];
  const segDx = sNext.x - sCurr.x;
  const segDz = sNext.z - sCurr.z;
  const segLenSq = segDx * segDx + segDz * segDz || 1;
  const proj = ((wx - sCurr.x) * segDx + (wz - sCurr.z) * segDz) / segLenSq;

  let refinedT: number;
  if (proj >= 0 && proj <= 1) {
    refinedT = wrapT((bestIdx + proj) / n);
  } else if (proj < 0) {
    const sPrev = track.samples[(bestIdx - 1 + n) % n];
    const pDx = sCurr.x - sPrev.x;
    const pDz = sCurr.z - sPrev.z;
    const pLenSq = pDx * pDx + pDz * pDz || 1;
    const pProj = Math.max(0, Math.min(1, ((wx - sPrev.x) * pDx + (wz - sPrev.z) * pDz) / pLenSq));
    refinedT = wrapT((((bestIdx - 1 + n) % n) + pProj) / n);
  } else {
    refinedT = wrapT((bestIdx + Math.min(1, proj)) / n);
  }

  const s = sampleLinear(refinedT);
  const lat = (wx - s.x) * s.rx + (wz - s.z) * s.rz;
  return {
    t: refinedT,
    lateralOffset: applyClamp(lat),
  };
}

export function loadCustomIdealLine(trackId: string): CustomIdealLineRecord | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(IDEAL_LINE_STORAGE_PREFIX + trackId);
    if (!raw) return null;
    return parseCustomIdealLineJson(raw, trackId);
  } catch {
    return null;
  }
}

export function saveCustomIdealLine(
  trackId: string,
  controlPoints: readonly IdealLineControlPoint[],
  trackHalfWidth: number,
): CustomIdealLineRecord {
  const norm = normalizeControlPoints(controlPoints, trackHalfWidth).map((p) => {
    const item: IdealLineControlPoint = {
      t: Number(p.t.toFixed(5)),
      lateralOffset: Number(p.lateralOffset.toFixed(2)),
    };
    if (hasExactWorldCoords(p)) {
      item.x = Number(p.x.toFixed(2));
      item.z = Number(p.z.toFixed(2));
    }
    return item;
  });
  const record: CustomIdealLineRecord = {
    version: 1,
    trackId,
    updatedAt: new Date().toISOString(),
    maxLateralOffset: Number(getIdealLineMaxOffset(trackHalfWidth).toFixed(2)),
    controlPoints: norm,
  };
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(IDEAL_LINE_STORAGE_PREFIX + trackId, JSON.stringify(record));
    } catch {
      // Ignore storage quota errors
    }
  }
  return record;
}

export function clearCustomIdealLine(trackId: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(IDEAL_LINE_STORAGE_PREFIX + trackId);
  } catch {
    // Ignore storage errors
  }
}

export function hasCustomIdealLine(trackId: string): boolean {
  return loadCustomIdealLine(trackId) !== null;
}

export function formatCustomIdealLineJson(
  track: IdealLineTrackGeometry,
  trackId: string,
  controlPoints: readonly IdealLineControlPoint[],
): string {
  const norm = normalizeControlPoints(controlPoints, track.trackHalfWidth).map((p) => {
    const item: IdealLineControlPoint = {
      t: Number(p.t.toFixed(5)),
      lateralOffset: Number(p.lateralOffset.toFixed(2)),
    };
    if (hasExactWorldCoords(p)) {
      item.x = Number(p.x.toFixed(2));
      item.z = Number(p.z.toFixed(2));
    }
    return item;
  });
  const sampled = evaluateCustomIdealLineTrackOffsets(norm, track);
  const idealLaneOffsets: number[] = new Array(sampled.length);
  for (let i = 0; i < sampled.length; i++) {
    idealLaneOffsets[i] = Number(sampled[i].toFixed(2));
  }
  return JSON.stringify(
    {
      version: 1,
      trackId,
      trackName: track.config.name,
      totalLengthM: Number(track.totalLength.toFixed(1)),
      trackHalfWidthM: Number(track.trackHalfWidth.toFixed(2)),
      maxLateralOffsetM: Number(getIdealLineMaxOffset(track.trackHalfWidth).toFixed(2)),
      updatedAt: new Date().toISOString(),
      controlPoints: norm,
      idealLaneOffsets,
    },
    null,
    2,
  );
}

export function parseCustomIdealLineJson(
  raw: string,
  fallbackTrackId = 'custom',
): CustomIdealLineRecord | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Partial<CustomIdealLineRecord> & {
      trackHalfWidthM?: number;
      controlPoints?: unknown;
    };
    if (!Array.isArray(obj.controlPoints) || obj.controlPoints.length === 0) return null;
    const maxLat =
      typeof obj.maxLateralOffset === 'number' && Number.isFinite(obj.maxLateralOffset) && obj.maxLateralOffset > 0
        ? obj.maxLateralOffset
        : typeof obj.trackHalfWidthM === 'number' && Number.isFinite(obj.trackHalfWidthM) && obj.trackHalfWidthM > 0
          ? getIdealLineMaxOffset(obj.trackHalfWidthM)
          : 6.4;

    const pts: IdealLineControlPoint[] = [];
    for (let i = 0; i < obj.controlPoints.length; i++) {
      const item = obj.controlPoints[i];
      if (!item || typeof item !== 'object') continue;
      const p = item as Partial<IdealLineControlPoint>;
      if (
        typeof p.t === 'number' &&
        typeof p.lateralOffset === 'number' &&
        Number.isFinite(p.t) &&
        Number.isFinite(p.lateralOffset)
      ) {
        const item: IdealLineControlPoint = {
          t: Number(wrapT(p.t).toFixed(5)),
          lateralOffset: Number(clampFreeLateralOffset(p.lateralOffset).toFixed(2)),
        };
        if (
          typeof p.x === 'number' &&
          typeof p.z === 'number' &&
          Number.isFinite(p.x) &&
          Number.isFinite(p.z)
        ) {
          item.x = Number(p.x.toFixed(2));
          item.z = Number(p.z.toFixed(2));
        }
        pts.push(item);
      }
    }
    if (pts.length === 0) return null;
    pts.sort((a, b) => a.t - b.t);

    return {
      version: 1,
      trackId: typeof obj.trackId === 'string' && obj.trackId.length > 0 ? obj.trackId : fallbackTrackId,
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
      maxLateralOffset: Number(maxLat.toFixed(2)),
      controlPoints: pts,
    };
  } catch {
    return null;
  }
}

/**
 * Generates a copy-ready TypeScript snippet for pasting into `BUILTIN_CUSTOM_IDEAL_LINES`
 * inside `src/sim/track.ts`.
 */
export function formatIdealLineForTrackTs(
  trackId: string,
  controlPoints: readonly IdealLineControlPoint[],
  trackHalfWidth: number,
): string {
  const norm = normalizeControlPoints(controlPoints, trackHalfWidth);
  const lines = norm.map((p) => {
    if (hasExactWorldCoords(p)) {
      return `  { t: ${p.t.toFixed(5)}, lateralOffset: ${p.lateralOffset.toFixed(2)}, x: ${p.x.toFixed(2)}, z: ${p.z.toFixed(2)} },`;
    }
    return `  { t: ${p.t.toFixed(5)}, lateralOffset: ${p.lateralOffset.toFixed(2)} },`;
  });
  const safeId = trackId.replace(/'/g, "\\'");
  return `// In src/sim/track.ts → BUILTIN_CUSTOM_IDEAL_LINES\nBUILTIN_CUSTOM_IDEAL_LINES['${safeId}'] = [\n${lines.join('\n')}\n];`;
}
