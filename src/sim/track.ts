import {
  IdealLineControlPoint,
  evaluateCustomIdealLineTrackOffsets,
  normalizeControlPoints,
} from './idealLineEditor';

export type SurfaceType = 'asphalt' | 'curb' | 'gravel' | 'grass';
export type TrackId = 'alpine-gp' | 'monza-speed' | 'canyon-rush';
export type TrackTheme = 'alpine' | 'parkland' | 'canyon';

/**
 * Optional built-in custom ideal lines keyed by circuit ID.
 * Snippets exported from the 2D Ideal Line Editor ("track.ts Export") can be pasted here.
 */
export const BUILTIN_CUSTOM_IDEAL_LINES: Partial<Record<string, readonly IdealLineControlPoint[]>> = {};

export interface TrackConfig {
  id: TrackId;
  name: string;
  bannerTitle: string;
  subtitle: string;
  theme: TrackTheme;
  lengthLabel: string;
  accentColor: string;
  controlPoints: readonly Vec3[];
}

export const DEFAULT_TRACK_ID: TrackId = 'alpine-gp';

export const TRACK_PRESETS: readonly TrackConfig[] = [
  {
    id: 'alpine-gp',
    name: 'Alpine GP',
    bannerTitle: 'ALPINE GP',
    subtitle: 'Alpen-Klassiker · Technisch',
    theme: 'alpine',
    lengthLabel: '1.3 km',
    accentColor: '#38bdf8',
    controlPoints: [
      { x: 0,   y: 0.0, z: -72 },
      { x: 0,   y: 0.0, z: 0 },      // Start / Finish at (0, 0, 0) heading +Z
      { x: 0,   y: 0.0, z: 96 },     // Main straight
      { x: 26,  y: 0.9, z: 172 },    // Turn 1 wide sweeping left
      { x: 100, y: 2.5, z: 202 },    // Fast exit crest
      { x: 176, y: 4.6, z: 170 },    // Uphill left-right transition
      { x: 218, y: 6.4, z: 96 },     // Flowing esses entry
      { x: 174, y: 7.2, z: 24 },     // Mid-sector technical right apex
      { x: 214, y: 8.4, z: -56 },    // Alpine high-speed kink
      { x: 186, y: 8.6, z: -136 },   // Alpine hairpin entry
      { x: 122, y: 6.2, z: -168 },   // Hairpin apex
      { x: 64,  y: 3.4, z: -146 },   // Downhill stadium sweeper
      { x: 16,  y: 1.0, z: -124 },   // Final corner onto main straight
    ],
  },
  {
    id: 'monza-speed',
    name: 'Autodromo Veloce',
    bannerTitle: 'AUTODROMO VELOCE',
    subtitle: 'High-Speed · Lange Geraden',
    theme: 'parkland',
    lengthLabel: '1.6 km',
    accentColor: '#34d399',
    controlPoints: [
      { x: 0,   y: 0.0, z: -80 },
      { x: 0,   y: 0.0, z: 0 },
      { x: 0,   y: 0.0, z: 120 },
      { x: 18,  y: 0.4, z: 225 },
      { x: 96,  y: 1.2, z: 278 },
      { x: 190, y: 2.0, z: 248 },
      { x: 245, y: 2.6, z: 155 },
      { x: 220, y: 2.2, z: 55 },
      { x: 268, y: 3.0, z: -45 },
      { x: 245, y: 2.4, z: -158 },
      { x: 155, y: 1.2, z: -215 },
      { x: 56,  y: 0.4, z: -190 },
      { x: 6,   y: 0.0, z: -140 },
    ],
  },
  {
    id: 'canyon-rush',
    name: 'Red Rock Canyon',
    bannerTitle: 'RED ROCK CANYON',
    subtitle: 'Wüsten-Canyon · Höhenmeter',
    theme: 'canyon',
    lengthLabel: '1.4 km',
    accentColor: '#f59e0b',
    controlPoints: [
      { x: 0,    y: 0.0,  z: -74 },
      { x: 0,    y: 0.0,  z: 0 },
      { x: 0,    y: 0.0,  z: 92 },
      { x: -34,  y: 1.8,  z: 175 },
      { x: -120, y: 4.5,  z: 205 },
      { x: -206, y: 7.4,  z: 158 },
      { x: -222, y: 9.8,  z: 66 },
      { x: -150, y: 11.2, z: 4 },
      { x: -212, y: 9.4,  z: -86 },
      { x: -178, y: 6.2,  z: -176 },
      { x: -96,  y: 3.0,  z: -195 },
      { x: -24,  y: 1.0,  z: -146 },
    ],
  },
];

export function getTrackConfigById(id: TrackId): TrackConfig {
  return TRACK_PRESETS.find((t) => t.id === id) ?? TRACK_PRESETS[0];
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackSample {
  t: number; // 0..1 normalized progress along closed loop
  distance: number; // meters from start/finish
  x: number;
  y: number;
  z: number;
  tx: number; // unit forward tangent X
  ty: number; // unit forward tangent Y
  tz: number; // unit forward tangent Z
  rx: number; // unit right normal X (horizontal)
  rz: number; // unit right normal Z (horizontal)
  curvature: number; // signed rad/m (+ right turn, - left turn)
  racingLineCurvature: number; // signed rad/m along the actual racing line (idealLaneOffset)
  racingLineAbsCurvature: number; // smoothed unsigned |rad/m| along racing line (S-chicane safe)
  recommendedSpeedMs: number; // target speed for AI / braking indicator
  idealLaneOffset: number; // optimal outside-apex-outside racing line offset (meters, + right)
  leftEdgeWidth: number; // distance from centerline to left asphalt edge (meters, positive)
  rightEdgeWidth: number; // distance from centerline to right asphalt edge (meters, positive)
  hasLeftCurb: boolean;
  hasRightCurb: boolean;
}

export interface TrackProjection {
  sample: TrackSample;
  sampleIndex: number;
  t: number; // 0..1
  distance: number; // meters
  lateralOffset: number; // signed meters (+ right of center, - left)
  surface: SurfaceType;
  groundY: number;
  headingRad: number; // yaw angle matching tangent
  outsideBarrierDist: number; // positive if inside barriers, negative if past barrier
}

export interface SurfaceProperties {
  gripMultiplier: number;
  rollingResistance: number;
  rumbleIntensity: number;
}

export const SURFACE_PROPS: Record<SurfaceType, SurfaceProperties> = {
  asphalt: { gripMultiplier: 1.0, rollingResistance: 0.014, rumbleIntensity: 0 },
  curb: { gripMultiplier: 0.91, rollingResistance: 0.024, rumbleIntensity: 0.65 },
  gravel: { gripMultiplier: 0.60, rollingResistance: 0.085, rumbleIntensity: 0.9 },
  grass: { gripMultiplier: 0.56, rollingResistance: 0.068, rumbleIntensity: 0.5 },
};

export const TRACK_HALF_WIDTH = 8.2; // 16.4m wide GP track
export const CURB_WIDTH = 1.4;
export const RUNOFF_HALF_WIDTH = 16.0; // Barrier wall at +/- 16m from center
export const CHECKPOINT_COUNT = 4;

/**
 * Hand-crafted Alpine GP Circuit control points (x, y, z) in meters.
 * Designed with:
 *  - Long main start/finish straight along +Z (facing iconic start gantry & alpine vista)
 *  - Fast Turn 1 sweeping right-hander
 *  - Flowing uphill S-curves
 *  - Technical hairpin crest
 *  - High-speed downhill back straight into final chicane
 * Closed Catmull-Rom spline produces ~1,280m circuit with smooth elevation changes.
 */
/**
 * Centripetal Catmull-Rom interpolation (alpha = 0.5, Barry-Goldman algorithm).
 * Eliminates cusps, overshoot, and ringing on unequal control-point spacing
 * (e.g. Silverstone, Zandvoort, snapped GLB lines) while matching uniform CR on even spacing.
 */
function sampleRawControlSpline(points: readonly Vec3[], u: number): Vec3 {
  const n = points.length;
  const wrapped = ((u % 1) + 1) % 1;
  const scaled = wrapped * n;
  const i1 = Math.floor(scaled) % n;
  const f = scaled - Math.floor(scaled);
  const i0 = (i1 - 1 + n) % n;
  const i2 = (i1 + 1) % n;
  const i3 = (i1 + 2) % n;

  const p0 = points[i0];
  const p1 = points[i1];
  const p2 = points[i2];
  const p3 = points[i3];

  const d01 = Math.max(1e-4, Math.hypot(p1.x - p0.x, p1.z - p0.z));
  const d12 = Math.max(1e-4, Math.hypot(p2.x - p1.x, p2.z - p1.z));
  const d23 = Math.max(1e-4, Math.hypot(p3.x - p2.x, p3.z - p2.z));

  const t0 = 0;
  const t1 = Math.sqrt(d01);
  const t2 = t1 + Math.sqrt(d12);
  const t3 = t2 + Math.sqrt(d23);
  const t = t1 + f * (t2 - t1);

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
    y: interp(p0.y, p1.y, p2.y, p3.y),
    z: interp(p0.z, p1.z, p2.z, p3.z),
  };
}

export interface RaceTrackOptions {
  useExactLine?: boolean;
  maxIdealLaneOffset?: number;
  customIdealLinePoints?: readonly IdealLineControlPoint[] | null;
}

export class RaceTrack {
  readonly config: TrackConfig;
  readonly samples: TrackSample[];
  readonly totalLength: number;
  readonly sampleCount: number;
  readonly trackHalfWidth: number;
  readonly barrierHalfWidth: number;
  readonly minY: number;
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  readonly defaultIdealLaneOffsets: Float32Array;
  hasCustomIdealLine = false;
  hasMeasuredAsphaltEdges = false;
  customIdealLineControlPoints: IdealLineControlPoint[] = [];
  private readonly ds: number;
  private readonly isGlbCircuit: boolean;
  private readonly rlHalfWin: number;
  private readonly useExactLine: boolean;
  private readonly rawCurv: Float32Array;

  constructor(
    sampleCount = 360,
    trackIdOrConfig: TrackId | TrackConfig = DEFAULT_TRACK_ID,
    anchorStart: { x: number; z: number } = { x: 0, z: 0 },
    trackHalfWidth = TRACK_HALF_WIDTH,
    barrierHalfWidth = RUNOFF_HALF_WIDTH,
    options?: RaceTrackOptions,
  ) {
    this.config =
      typeof trackIdOrConfig === 'string'
        ? getTrackConfigById(trackIdOrConfig)
        : trackIdOrConfig;
    this.sampleCount = sampleCount;
    this.trackHalfWidth = trackHalfWidth;
    this.barrierHalfWidth = barrierHalfWidth;

    // 1. Oversample spline to build arc-length LUT so samples are uniformly spaced
    const lutCount = sampleCount * 4;
    const rawPts: Vec3[] = [];
    const cumLen: number[] = [0];
    for (let i = 0; i <= lutCount; i++) {
      rawPts.push(sampleRawControlSpline(this.config.controlPoints, i / lutCount));
      if (i > 0) {
        const dx = rawPts[i].x - rawPts[i - 1].x;
        const dy = rawPts[i].y - rawPts[i - 1].y;
        const dz = rawPts[i].z - rawPts[i - 1].z;
        cumLen.push(cumLen[i - 1] + Math.hypot(dx, dy, dz));
      }
    }
    this.totalLength = cumLen[lutCount];

    // Find arc-length parameter closest to anchorStart so t=0 is right at start line
    let startLutIdx = 0;
    let bestDistSq = Infinity;
    for (let i = 0; i < lutCount; i++) {
      const p = rawPts[i];
      const dx = p.x - anchorStart.x;
      const dz = p.z - anchorStart.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        startLutIdx = i;
      }
    }
    const startOffsetLen = cumLen[startLutIdx];

    // 2. Resample uniformly by arc length starting from Start/Finish
    const uniformPts: Vec3[] = [];
    for (let i = 0; i < sampleCount; i++) {
      const targetLen = (startOffsetLen + (i / sampleCount) * this.totalLength) % this.totalLength;
      // Binary search in cumLen
      let lo = 0;
      let hi = lutCount;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (cumLen[mid] <= targetLen) lo = mid;
        else hi = mid;
      }
      const segLen = Math.max(1e-6, cumLen[hi] - cumLen[lo]);
      const alpha = (targetLen - cumLen[lo]) / segLen;
      const a = rawPts[lo];
      const b = rawPts[hi];
      uniformPts.push({
        x: a.x + (b.x - a.x) * alpha,
        y: a.y + (b.y - a.y) * alpha,
        z: a.z + (b.z - a.z) * alpha,
      });
    }

    // 2b. Zero-shrinkage cyclic Taubin smoothing on XZ (leaves Y & real GLB centerline intact)
    // Hard per-point cap prevents any drift off real asphalt while removing micro zig-zags.
    const isGlbCircuit = this.totalLength >= 3000;
    const origX = new Float64Array(sampleCount);
    const origZ = new Float64Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      origX[i] = uniformPts[i].x;
      origZ[i] = uniformPts[i].z;
    }
    const maxSmoothDisp = 0.40;
    const taubinPasses = 4;
    const taubinStep = (weight: number) => {
      const nx = new Float64Array(sampleCount);
      const nz = new Float64Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        const p = uniformPts[(i - 1 + sampleCount) % sampleCount];
        const c = uniformPts[i];
        const q = uniformPts[(i + 1) % sampleCount];
        let sx = c.x + weight * (0.5 * (p.x + q.x) - c.x);
        let sz = c.z + weight * (0.5 * (p.z + q.z) - c.z);
        const dx = sx - origX[i];
        const dz = sz - origZ[i];
        const dist = Math.hypot(dx, dz);
        if (dist > maxSmoothDisp) {
          const scale = maxSmoothDisp / dist;
          sx = origX[i] + dx * scale;
          sz = origZ[i] + dz * scale;
        }
        nx[i] = sx;
        nz[i] = sz;
      }
      for (let i = 0; i < sampleCount; i++) {
        uniformPts[i].x = nx[i];
        uniformPts[i].z = nz[i];
      }
    };
    for (let pass = 0; pass < taubinPasses; pass++) {
      taubinStep(0.33);
      taubinStep(-0.34);
    }

    // 3. Compute smoothed tangents, right normals, curvature, curbs, and recommended AI speeds
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minY = Infinity;
    const ds = this.totalLength / sampleCount;

    const rawTx = new Float64Array(sampleCount);
    const rawTy = new Float64Array(sampleCount);
    const rawTz = new Float64Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      const prev = uniformPts[(i - 1 + sampleCount) % sampleCount];
      const next = uniformPts[(i + 1) % sampleCount];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      rawTx[i] = dx / len;
      rawTy[i] = dy / len;
      rawTz[i] = dz / len;
    }

    // Circular triangular tangent filter eliminates normal spikes when extruding road edges
    const tanHalfWin = isGlbCircuit ? Math.max(1, Math.round(5.0 / ds)) : 1;
    const smoothTx = new Float64Array(sampleCount);
    const smoothTz = new Float64Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      let ax = 0;
      let az = 0;
      let wSum = 0;
      for (let k = -tanHalfWin; k <= tanHalfWin; k++) {
        const w = tanHalfWin + 1 - Math.abs(k);
        const j = (i + k + sampleCount) % sampleCount;
        ax += rawTx[j] * w;
        az += rawTz[j] * w;
        wSum += w;
      }
      const hLen = Math.hypot(ax, az) || 1;
      smoothTx[i] = ax / hLen;
      smoothTz[i] = az / hLen;
    }

    const samples: TrackSample[] = [];
    for (let i = 0; i < sampleCount; i++) {
      const curr = uniformPts[i];
      minX = Math.min(minX, curr.x);
      maxX = Math.max(maxX, curr.x);
      minZ = Math.min(minZ, curr.z);
      maxZ = Math.max(maxZ, curr.z);
      minY = Math.min(minY, curr.y);

      const ty = rawTy[i];
      const horizScale = Math.sqrt(Math.max(0, 1 - Math.min(1, ty * ty)));
      const tx = smoothTx[i] * horizScale;
      const tz = smoothTz[i] * horizScale;

      // Right vector in XZ plane: forward x up = (-tz, 0, tx) normalized
      const rx = -smoothTz[i];
      const rz = smoothTx[i];

      // Signed curvature from smoothed unit horizontal tangents (calmer for AI & curbs)
      const prevIdx = (i - 1 + sampleCount) % sampleCount;
      const nextIdx = (i + 1) % sampleCount;
      const crossY = smoothTx[prevIdx] * smoothTz[nextIdx] - smoothTz[prevIdx] * smoothTx[nextIdx];
      const dotXZ = smoothTx[prevIdx] * smoothTx[nextIdx] + smoothTz[prevIdx] * smoothTz[nextIdx];
      const curvature = Math.atan2(crossY, dotXZ) / (2 * ds);

      samples.push({
        t: i / sampleCount,
        distance: i * ds,
        x: curr.x,
        y: curr.y,
        z: curr.z,
        tx,
        ty,
        tz,
        rx,
        rz,
        curvature,
        racingLineCurvature: curvature,
        racingLineAbsCurvature: Math.abs(curvature),
        recommendedSpeedMs: 75,
        idealLaneOffset: 0,
        leftEdgeWidth: this.trackHalfWidth,
        rightEdgeWidth: this.trackHalfWidth,
        hasLeftCurb: false,
        hasRightCurb: false,
      });
    }

    // 4. Smooth curvature & compute apex curbs + lookahead braking speeds for AI
    const rawCurv = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      rawCurv[i] = samples[i].curvature;
    }
    const curvHalfWin = isGlbCircuit ? Math.max(1, Math.round(14 / ds)) : 3;
    const curvWinCount = curvHalfWin * 2 + 1;
    const absHalfWin = isGlbCircuit ? Math.max(1, Math.round(12 / ds)) : curvHalfWin;
    const smoothCurv = new Float32Array(sampleCount);
    const speedAbsCurv = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      if (isGlbCircuit) {
        let acc = 0;
        let wSum = 0;
        for (let k = -curvHalfWin; k <= curvHalfWin; k++) {
          const w = curvHalfWin + 1 - Math.abs(k);
          acc += rawCurv[(i + k + sampleCount) % sampleCount] * w;
          wSum += w;
        }
        smoothCurv[i] = acc / wSum;

        let absAcc = 0;
        let absWSum = 0;
        for (let k = -absHalfWin; k <= absHalfWin; k++) {
          const w = absHalfWin + 1 - Math.abs(k);
          absAcc += Math.abs(rawCurv[(i + k + sampleCount) % sampleCount]) * w;
          absWSum += w;
        }
        speedAbsCurv[i] = absAcc / absWSum;
      } else {
        let acc = 0;
        for (let k = -curvHalfWin; k <= curvHalfWin; k++) {
          acc += rawCurv[(i + k + sampleCount) % sampleCount];
        }
        smoothCurv[i] = acc / curvWinCount;
        speedAbsCurv[i] = Math.abs(smoothCurv[i]);
      }
      samples[i].curvature = smoothCurv[i];
      // Place FIA curbs on inside apex & exit of corners
      samples[i].hasRightCurb = smoothCurv[i] > 0.0085;
      samples[i].hasLeftCurb = smoothCurv[i] < -0.0085;
    }

    // Compute optimal outside-apex-outside racing line (exact centerline when useExactLine is set)
    const useExactLine = Boolean(options?.useExactLine);
    const defaultMaxOffset = Math.max(0, Math.min(this.trackHalfWidth * 0.52, this.trackHalfWidth - 2.6));
    const maxIdealOffset = Math.min(
      options?.maxIdealLaneOffset ?? defaultMaxOffset,
      this.trackHalfWidth * 0.58,
      Math.max(0, this.trackHalfWidth - 2.2),
    );
    const rlHalfWin = curvHalfWin;
    if (useExactLine) {
      for (let i = 0; i < sampleCount; i++) {
        samples[i].idealLaneOffset = 0;
        // Balanced ~10m triangular smoothing: preserves true apex sharpness without 1-sample GPS kinks
        let sAcc = 0;
        let absAcc = 0;
        let sW = 0;
        for (let k = -rlHalfWin; k <= rlHalfWin; k++) {
          const w = rlHalfWin + 1 - Math.abs(k);
          const rv = rawCurv[(i + k + sampleCount) % sampleCount];
          sAcc += rv * w;
          absAcc += Math.abs(rv) * w;
          sW += w;
        }
        samples[i].racingLineCurvature = sAcc / sW;
        samples[i].racingLineAbsCurvature = absAcc / sW;
      }
    } else {
      // Multi-scale Nesterov-accelerated biharmonic minimum-curvature racing-line solver:
      // Minimizes sum |kappa(s)|^2 inside [-maxIdealOffset, +maxIdealOffset]. Coarse-to-fine strides
      // converge wide multi-corner complexes (esses, chicanes, hairpins) to a true curb-to-curb
      // outside-apex-outside arc in <2ms while fine h=1 passes keep the path C2-smooth.
      const off = new Float64Array(sampleCount);
      const vel = new Float64Array(sampleCount);
      const lookOff = new Float64Array(sampleCount);
      const px = new Float64Array(sampleCount);
      const pz = new Float64Array(sampleCount);

      const runBiharmonicStage = (stride: number, iters: number, step: number, beta: number) => {
        vel.fill(0);
        for (let iter = 0; iter < iters; iter++) {
          for (let i = 0; i < sampleCount; i++) {
            const o = Math.max(-maxIdealOffset, Math.min(maxIdealOffset, off[i] + beta * vel[i]));
            lookOff[i] = o;
            const s = samples[i];
            px[i] = s.x + s.rx * o;
            pz[i] = s.z + s.rz * o;
          }
          for (let i = 0; i < sampleCount; i++) {
            const im2 = (i - 2 * stride + sampleCount * 4) % sampleCount;
            const im1 = (i - stride + sampleCount * 4) % sampleCount;
            const ip1 = (i + stride) % sampleCount;
            const ip2 = (i + 2 * stride) % sampleCount;
            const gx = -(px[im2] - 4 * px[im1] + 6 * px[i] - 4 * px[ip1] + px[ip2]);
            const gz = -(pz[im2] - 4 * pz[im1] + 6 * pz[i] - 4 * pz[ip1] + pz[ip2]);
            const s = samples[i];
            const grad = (gx * s.rx + gz * s.rz) * step;
            // Subtle centering regularization only on dead-straight sections to avoid arbitrary drift
            const straightReg = Math.abs(smoothCurv[i]) < 0.0012 ? -0.0004 * lookOff[i] : 0;
            const rawNext = lookOff[i] + grad + straightReg;
            const clamped = Math.max(-maxIdealOffset, Math.min(maxIdealOffset, rawNext));
            vel[i] = clamped === rawNext ? clamped - off[i] : 0;
            off[i] = clamped;
          }
        }
      };

      if (sampleCount >= 900) {
        runBiharmonicStage(5, 80, 0.048, 0.78);
        runBiharmonicStage(3, 80, 0.048, 0.78);
        runBiharmonicStage(2, 90, 0.048, 0.78);
      } else if (sampleCount >= 240) {
        runBiharmonicStage(3, isGlbCircuit ? 90 : 60, 0.048, 0.78);
        runBiharmonicStage(2, isGlbCircuit ? 90 : 60, 0.048, 0.78);
      }
      runBiharmonicStage(1, isGlbCircuit ? 240 : 180, 0.048, 0.80);

      // Limit lateral slope so tight S-bends/hairpins never whip idealLaneOffset across the corridor in 2-3 samples
      const maxStepLat = ds * 0.145;
      for (let pass = 0; pass < 8; pass++) {
        for (let i = 0; i < sampleCount; i++) {
          const iNext = (i + 1) % sampleCount;
          const diff = off[iNext] - off[i];
          if (Math.abs(diff) > maxStepLat) {
            const adj = 0.5 * (Math.abs(diff) - maxStepLat) * Math.sign(diff);
            off[i] = Math.max(-maxIdealOffset, Math.min(maxIdealOffset, off[i] + adj));
            off[iNext] = Math.max(-maxIdealOffset, Math.min(maxIdealOffset, off[iNext] - adj));
          }
        }
      }
      // Smooth remaining sharp second-derivative kinks on the lateral offset profile
      const kinkBuf = new Float64Array(sampleCount);
      for (let pass = 0; pass < 2; pass++) {
        kinkBuf.set(off);
        for (let i = 0; i < sampleCount; i++) {
          const prev = (i - 1 + sampleCount) % sampleCount;
          const next = (i + 1) % sampleCount;
          const d2 = Math.abs(kinkBuf[prev] - 2 * kinkBuf[i] + kinkBuf[next]) / (ds * ds);
          if (d2 > 0.014) {
            const smoothed = 0.18 * kinkBuf[prev] + 0.64 * kinkBuf[i] + 0.18 * kinkBuf[next];
            off[i] = Math.max(-maxIdealOffset, Math.min(maxIdealOffset, smoothed));
          }
        }
      }

      for (let i = 0; i < sampleCount; i++) {
        samples[i].idealLaneOffset = off[i];
      }
    }

    this.samples = samples;
    this.ds = ds;
    this.isGlbCircuit = isGlbCircuit;
    this.rlHalfWin = rlHalfWin;
    this.useExactLine = useExactLine;
    this.rawCurv = rawCurv;
    this.defaultIdealLaneOffsets = Float32Array.from(samples, (s) => s.idealLaneOffset);
    this.minY = Number.isFinite(minY) ? minY : 0;
    this.bounds = { minX, maxX, minZ, maxZ };

    this.recomputeRacingLineMetrics();
    if (options?.customIdealLinePoints && options.customIdealLinePoints.length > 0) {
      this.applyCustomIdealLine(options.customIdealLinePoints);
    }
  }

  private recomputeRacingLineMetrics(): void {
    const sampleCount = this.sampleCount;
    const samples = this.samples;
    const ds = this.ds;
    const isGlbCircuit = this.isGlbCircuit;
    const rlHalfWin = this.rlHalfWin;

    if (!this.hasCustomIdealLine && this.useExactLine) {
      for (let i = 0; i < sampleCount; i++) {
        // Balanced ~10m triangular smoothing: preserves true apex sharpness without 1-sample GPS kinks
        let sAcc = 0;
        let absAcc = 0;
        let sW = 0;
        for (let k = -rlHalfWin; k <= rlHalfWin; k++) {
          const w = rlHalfWin + 1 - Math.abs(k);
          const rv = this.rawCurv[(i + k + sampleCount) % sampleCount];
          sAcc += rv * w;
          absAcc += Math.abs(rv) * w;
          sW += w;
        }
        samples[i].racingLineCurvature = sAcc / sW;
        samples[i].racingLineAbsCurvature = absAcc / sW;
      }
    } else {
      // Compute true signed & unsigned curvature along the offset racing line P_rl(s)
      const rlX = new Float32Array(sampleCount);
      const rlZ = new Float32Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        const s = samples[i];
        rlX[i] = s.x + s.rx * s.idealLaneOffset;
        rlZ[i] = s.z + s.rz * s.idealLaneOffset;
      }
      const rlRawCurv = new Float32Array(sampleCount);
      for (let i = 0; i < sampleCount; i++) {
        const prevIdx = (i - 1 + sampleCount) % sampleCount;
        const nextIdx = (i + 1) % sampleCount;
        const v1x = rlX[i] - rlX[prevIdx];
        const v1z = rlZ[i] - rlZ[prevIdx];
        const v2x = rlX[nextIdx] - rlX[i];
        const v2z = rlZ[nextIdx] - rlZ[i];
        const segLen = 0.5 * (Math.hypot(v1x, v1z) + Math.hypot(v2x, v2z)) || ds;
        const crossY = v1x * v2z - v1z * v2x;
        const dotXZ = v1x * v2x + v1z * v2z;
        rlRawCurv[i] = Math.atan2(crossY, dotXZ) / segLen;
      }
      for (let i = 0; i < sampleCount; i++) {
        let acc = 0;
        let absAcc = 0;
        let wSum = 0;
        for (let k = -rlHalfWin; k <= rlHalfWin; k++) {
          const w = rlHalfWin + 1 - Math.abs(k);
          const rv = rlRawCurv[(i + k + sampleCount) % sampleCount];
          acc += rv * w;
          absAcc += Math.abs(rv) * w;
          wSum += w;
        }
        samples[i].racingLineCurvature = acc / wSum;
        samples[i].racingLineAbsCurvature = absAcc / wSum;
      }
    }

    // Max GT3 cornering speed v = sqrt(a_lat / |k|), then backward braking pass
    const maxLatAccel = isGlbCircuit ? 13.0 : 13.6; // m/s^2 sustainable GT3 cornering inside Kamm circle
    const rawSpeed = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i++) {
      const absK = isGlbCircuit
        ? Math.max(Math.abs(samples[i].racingLineCurvature), samples[i].racingLineAbsCurvature)
        : Math.abs(samples[i].racingLineCurvature);
      rawSpeed[i] = absK > 0.0015 ? Math.min(84, Math.sqrt(maxLatAccel / absK)) : 84;
    }
    // Backward braking propagation (2 passes for closed loop)
    const maxDecel = isGlbCircuit ? 12.6 : 13.4; // m/s^2 so heavy braking finishes before turn-in
    for (let pass = 0; pass < 2; pass++) {
      for (let i = sampleCount - 1; i >= 0; i--) {
        const nextIdx = (i + 1) % sampleCount;
        const vNext = rawSpeed[nextIdx];
        const vMaxBraking = Math.sqrt(vNext * vNext + 2 * maxDecel * ds);
        if (rawSpeed[i] > vMaxBraking) {
          rawSpeed[i] = vMaxBraking;
        }
      }
    }
    const minCornerSpeed = isGlbCircuit ? 10.5 : 16;
    for (let i = 0; i < sampleCount; i++) {
      samples[i].recommendedSpeedMs = Math.max(minCornerSpeed, rawSpeed[i]);
    }
  }

  /**
   * Returns the average full asphalt width (left + right) across all track samples.
   */
  public getAverageTrackWidth(): number {
    let sum = 0;
    for (let i = 0; i < this.sampleCount; i++) {
      sum += this.samples[i].leftEdgeWidth + this.samples[i].rightEdgeWidth;
    }
    return sum / Math.max(1, this.sampleCount);
  }

  /**
   * Measures real left/right asphalt edges from a GLB circuit ground collider so the 2D editor
   * and custom ideal-line clamping match actual road geometry instead of a fixed default corridor.
   */
  public measureAsphaltEdges(
    sampleGroundPure: (x: number, z: number, hintY?: number) => { surface: SurfaceType; groundY: number } | null,
    isMainRoadAsphalt?: (x: number, z: number, hintY?: number) => boolean,
  ): void {
    const n = this.sampleCount;
    const ds = this.ds;
    const fallback = this.trackHalfWidth;
    const maxProbe = Math.min(13.0, this.trackHalfWidth + 4.5);
    const minWidth = 2.5;
    const stepM = 0.5;

    const rawLeft = new Float64Array(n);
    const rawRight = new Float64Array(n);

    const probeFallbackAsphalt = (x: number, z: number, hintY: number): boolean => {
      const h = sampleGroundPure(x, z, hintY);
      return h !== null && h.surface === 'asphalt' && Math.abs(h.groundY - hintY) <= 1.8;
    };

    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      let useMain = false;
      if (isMainRoadAsphalt) {
        if (
          isMainRoadAsphalt(s.x, s.z, s.y) ||
          isMainRoadAsphalt(s.x + s.rx * 1.5, s.z + s.rz * 1.5, s.y) ||
          isMainRoadAsphalt(s.x - s.rx * 1.5, s.z - s.rz * 1.5, s.y)
        ) {
          useMain = true;
        }
      }
      const isRoad = useMain
        ? (x: number, z: number) => isMainRoadAsphalt!(x, z, s.y)
        : (x: number, z: number) => probeFallbackAsphalt(x, z, s.y);

      const centerOnRoad =
        isRoad(s.x, s.z) ||
        isRoad(s.x + s.rx * 1.5, s.z + s.rz * 1.5) ||
        isRoad(s.x - s.rx * 1.5, s.z - s.rz * 1.5);

      if (!centerOnRoad) {
        rawLeft[i] = fallback;
        rawRight[i] = fallback;
        continue;
      }

      for (const side of [-1, 1] as const) {
        let lastHit = 0;
        let missedOnce = false;
        let hitLimit = true;
        let firstMiss = maxProbe;

        for (let d = stepM; d <= maxProbe + 1e-6; d += stepM) {
          const onRoad = isRoad(s.x + s.rx * side * d, s.z + s.rz * side * d);
          if (onRoad) {
            lastHit = d;
            missedOnce = false;
          } else if (!missedOnce && d + stepM <= maxProbe + 1e-6) {
            // Allow bridging a single 0.5m mesh seam/crack
            if (isRoad(s.x + s.rx * side * (d + stepM), s.z + s.rz * side * (d + stepM))) {
              lastHit = d + stepM;
              d += stepM;
              missedOnce = true;
            } else {
              firstMiss = d;
              hitLimit = false;
              break;
            }
          } else {
            firstMiss = d;
            hitLimit = false;
            break;
          }
        }

        let edgeDist = lastHit;
        if (!hitLimit && firstMiss > lastHit) {
          let lo = lastHit;
          let hi = firstMiss;
          for (let b = 0; b < 3; b++) {
            const mid = (lo + hi) * 0.5;
            if (isRoad(s.x + s.rx * side * mid, s.z + s.rz * side * mid)) lo = mid;
            else hi = mid;
          }
          edgeDist = lo;
        }
        const clamped = Math.max(minWidth, Math.min(maxProbe, edgeDist));
        if (side === -1) rawLeft[i] = clamped;
        else rawRight[i] = clamped;
      }
    }

    const smoothWidthProfile = (src: Float64Array): Float64Array => {
      // Pass 1: circular 5-tap median filter removes isolated 1-2 sample seam/crack dropouts
      const med = new Float64Array(n);
      const win = new Float64Array(5);
      for (let i = 0; i < n; i++) {
        for (let k = -2; k <= 2; k++) {
          win[k + 2] = src[(i + k + n) % n];
        }
        // Insertion sort 5 elements
        for (let a = 1; a < 5; a++) {
          const val = win[a];
          let b = a - 1;
          while (b >= 0 && win[b] > val) {
            win[b + 1] = win[b];
            b--;
          }
          win[b + 1] = val;
        }
        med[i] = win[2];
      }

      // Pass 2: circular triangular smoothing (~10m half-window)
      const halfWin = Math.max(1, Math.round(10 / ds));
      const tri = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        let acc = 0;
        let wSum = 0;
        for (let k = -halfWin; k <= halfWin; k++) {
          const w = halfWin + 1 - Math.abs(k);
          acc += med[(i + k + n) % n] * w;
          wSum += w;
        }
        tri[i] = acc / wSum;
      }

      // Pass 3: lateral slope clamp so pit-lane openings taper smoothly without notches
      const maxStep = ds * 0.25;
      for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < n; i++) {
          const next = (i + 1) % n;
          const diff = tri[next] - tri[i];
          if (Math.abs(diff) > maxStep) {
            const adj = 0.5 * (Math.abs(diff) - maxStep) * Math.sign(diff);
            tri[i] = Math.max(minWidth, Math.min(maxProbe, tri[i] + adj));
            tri[next] = Math.max(minWidth, Math.min(maxProbe, tri[next] - adj));
          }
        }
      }
      return tri;
    };

    const smLeft = smoothWidthProfile(rawLeft);
    const smRight = smoothWidthProfile(rawRight);
    for (let i = 0; i < n; i++) {
      this.samples[i].leftEdgeWidth = smLeft[i];
      this.samples[i].rightEdgeWidth = smRight[i];
    }
    this.hasMeasuredAsphaltEdges = true;

    if (this.hasCustomIdealLine && this.customIdealLineControlPoints.length > 0) {
      this.applyCustomIdealLine(this.customIdealLineControlPoints);
    }
  }

  /**
   * Applies a user-authored cyclic ideal line (or passes `null`/empty to restore the default
   * auto-computed racing line) and recomputes curvature and braking speed metrics.
   */
  public applyCustomIdealLine(controlPoints: readonly IdealLineControlPoint[] | null): void {
    if (!controlPoints || controlPoints.length === 0) {
      for (let i = 0; i < this.sampleCount; i++) {
        this.samples[i].idealLaneOffset = this.defaultIdealLaneOffsets[i];
      }
      this.hasCustomIdealLine = false;
      this.customIdealLineControlPoints = [];
    } else {
      const norm = normalizeControlPoints(controlPoints, this.trackHalfWidth);
      const offsets = evaluateCustomIdealLineTrackOffsets(norm, this);
      for (let i = 0; i < this.sampleCount; i++) {
        this.samples[i].idealLaneOffset = offsets[i];
      }
      this.hasCustomIdealLine = true;
      this.customIdealLineControlPoints = norm;
    }
    this.recomputeRacingLineMetrics();
  }

  sampleAt(t: number): TrackSample {
    const wrapped = ((t % 1) + 1) % 1;
    const fIdx = wrapped * this.sampleCount;
    const i0 = Math.floor(fIdx) % this.sampleCount;
    const i1 = (i0 + 1) % this.sampleCount;
    const a = fIdx - Math.floor(fIdx);
    const s0 = this.samples[i0];
    const s1 = this.samples[i1];

    const tx = s0.tx + (s1.tx - s0.tx) * a;
    const ty = s0.ty + (s1.ty - s0.ty) * a;
    const tz = s0.tz + (s1.tz - s0.tz) * a;
    const tLen = Math.hypot(tx, ty, tz) || 1;
    const hLen = Math.hypot(tx, tz) || 1;

    return {
      t: wrapped,
      distance: wrapped * this.totalLength,
      x: s0.x + (s1.x - s0.x) * a,
      y: s0.y + (s1.y - s0.y) * a,
      z: s0.z + (s1.z - s0.z) * a,
      tx: tx / tLen,
      ty: ty / tLen,
      tz: tz / tLen,
      rx: -tz / hLen,
      rz: tx / hLen,
      curvature: s0.curvature + (s1.curvature - s0.curvature) * a,
      racingLineCurvature: s0.racingLineCurvature + (s1.racingLineCurvature - s0.racingLineCurvature) * a,
      racingLineAbsCurvature: s0.racingLineAbsCurvature + (s1.racingLineAbsCurvature - s0.racingLineAbsCurvature) * a,
      recommendedSpeedMs: s0.recommendedSpeedMs + (s1.recommendedSpeedMs - s0.recommendedSpeedMs) * a,
      idealLaneOffset: s0.idealLaneOffset + (s1.idealLaneOffset - s0.idealLaneOffset) * a,
      leftEdgeWidth: s0.leftEdgeWidth + (s1.leftEdgeWidth - s0.leftEdgeWidth) * a,
      rightEdgeWidth: s0.rightEdgeWidth + (s1.rightEdgeWidth - s0.rightEdgeWidth) * a,
      hasLeftCurb: s0.hasLeftCurb || s1.hasLeftCurb,
      hasRightCurb: s0.hasRightCurb || s1.hasRightCurb,
    };
  }

  /**
   * Projects world (x, z) onto the track centerline.
   * Uses hintIndex for O(1) local search when provided, falling back to full scan if far.
   */
  project(x: number, z: number, hintIndex?: number): TrackProjection {
    let bestIdx = 0;
    let bestDistSq = Infinity;
    const n = this.sampleCount;

    if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < n) {
      const window = Math.max(18, Math.ceil(160 / (this.totalLength / n)));
      for (let offset = -window; offset <= window; offset++) {
        const idx = (hintIndex + offset + n) % n;
        const s = this.samples[idx];
        const dx = x - s.x;
        const dz = z - s.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
    }

    // Fallback to full scan if local window is too far (> 25m) or no hint
    if (bestDistSq > 625) {
      bestDistSq = Infinity;
      for (let i = 0; i < n; i++) {
        const s = this.samples[i];
        const dx = x - s.x;
        const dz = z - s.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    // Refine fraction along segment [bestIdx, bestIdx+1] or [bestIdx-1, bestIdx]
    const sCurr = this.samples[bestIdx];
    const sNext = this.samples[(bestIdx + 1) % n];
    const segDx = sNext.x - sCurr.x;
    const segDz = sNext.z - sCurr.z;
    const segLenSq = segDx * segDx + segDz * segDz || 1;
    const proj = ((x - sCurr.x) * segDx + (z - sCurr.z) * segDz) / segLenSq;

    let refinedT: number;
    if (proj >= 0 && proj <= 1) {
      refinedT = (bestIdx + proj) / n;
    } else if (proj < 0) {
      const sPrev = this.samples[(bestIdx - 1 + n) % n];
      const pDx = sCurr.x - sPrev.x;
      const pDz = sCurr.z - sPrev.z;
      const pLenSq = pDx * pDx + pDz * pDz || 1;
      const pProj = Math.max(0, Math.min(1, ((x - sPrev.x) * pDx + (z - sPrev.z) * pDz) / pLenSq));
      refinedT = (((bestIdx - 1 + n) % n) + pProj) / n;
    } else {
      refinedT = (bestIdx + Math.min(1, proj)) / n;
    }

    const sample = this.sampleAt(refinedT);
    const relX = x - sample.x;
    const relZ = z - sample.z;
    const lateralOffset = relX * sample.rx + relZ * sample.rz;
    const absLat = Math.abs(lateralOffset);

    let surface: SurfaceType = 'asphalt';
    if (absLat <= TRACK_HALF_WIDTH) {
      surface = 'asphalt';
    } else if (absLat <= TRACK_HALF_WIDTH + CURB_WIDTH) {
      const onCurbSide =
        (lateralOffset > 0 && sample.hasRightCurb) ||
        (lateralOffset < 0 && sample.hasLeftCurb);
      surface = onCurbSide ? 'curb' : 'grass';
    } else if (absLat <= RUNOFF_HALF_WIDTH - 2.2) {
      surface = 'gravel';
    } else {
      surface = 'grass';
    }

    // Subtle elevation falloff outside the road apron
    const extraOff = Math.max(0, absLat - (TRACK_HALF_WIDTH + 1.5));
    const groundY = sample.y - Math.min(0.45, extraOff * 0.025);
    const headingRad = Math.atan2(sample.tx, sample.tz);

    return {
      sample,
      sampleIndex: bestIdx,
      t: sample.t,
      distance: sample.distance,
      lateralOffset,
      surface,
      groundY,
      headingRad,
      outsideBarrierDist: RUNOFF_HALF_WIDTH - absLat,
    };
  }

  /**
   * Returns starting grid slot (position, heading) behind the Start/Finish line.
   * Slot 0 is pole position; slot 3 is player starting grid in 4-car race (or pole in time trial).
   */
  getGridTransform(slotIndex: number): { x: number; y: number; z: number; headingRad: number; t: number } {
    const metersBehind = 8 + slotIndex * 7.5;
    const t = (((-metersBehind / this.totalLength) % 1) + 1) % 1;
    const s = this.sampleAt(t);
    const laneOffset = slotIndex % 2 === 0 ? -2.15 : 2.15;
    return {
      x: s.x + s.rx * laneOffset,
      y: s.y,
      z: s.z + s.rz * laneOffset,
      headingRad: Math.atan2(s.tx, s.tz),
      t,
    };
  }
}

/**
 * Builds a RaceTrack spline from extracted 1:1 real-world circuit control points
 * (Hungaroring 2020, Spa-Francorchamps 2009, Silverstone 2024, Imola 2024, Zandvoort 2023)
 * so AI rivals, lap timing, and standings work identically to procedural tracks.
 */
const GLB_TRACK_META: Record<
  'hungaroring' | 'spa' | 'silverstone' | 'imola' | 'zandvoort',
  {
    name: string;
    bannerTitle: string;
    subtitle: string;
    lengthLabel: string;
    accentColor: string;
    samples: number;
    trackHalfWidth: number;
    barrierHalfWidth: number;
    fallbackId: TrackId;
    useExactLine?: boolean;
    maxIdealLaneOffset?: number;
  }
> = {
  hungaroring: {
    name: 'Hungaroring 2020',
    bannerTitle: 'HUNGARORING 2020',
    subtitle: 'Budapest · 4,31 km · 1:1',
    lengthLabel: '4.31 km',
    accentColor: '#ef4444',
    samples: 1080,
    trackHalfWidth: 8.5,
    barrierHalfWidth: 16.0,
    fallbackId: 'alpine-gp',
    useExactLine: false,
    maxIdealLaneOffset: 2.0,
  },
  spa: {
    name: 'Spa-Francorchamps',
    bannerTitle: 'SPA-FRANCORCHAMPS',
    subtitle: 'Ardennen · 6,97 km · 1:1',
    lengthLabel: '6.97 km',
    accentColor: '#0ea5e9',
    samples: 1680,
    trackHalfWidth: 8.5,
    barrierHalfWidth: 16.5,
    fallbackId: 'monza-speed',
    useExactLine: false,
    maxIdealLaneOffset: 2.0,
  },
  silverstone: {
    name: 'Silverstone GP 2024',
    bannerTitle: 'SILVERSTONE GP 2024',
    subtitle: 'Northamptonshire · 5,89 km · 1:1',
    lengthLabel: '5.89 km',
    accentColor: '#3b82f6',
    samples: 1440,
    trackHalfWidth: 9.0,
    barrierHalfWidth: 17.5,
    fallbackId: 'monza-speed',
    useExactLine: false,
    maxIdealLaneOffset: 2.0,
  },
  imola: {
    name: 'Imola 2024',
    bannerTitle: 'IMOLA 2024',
    subtitle: 'Emilia-Romagna · 4,89 km · 1:1',
    lengthLabel: '4.89 km',
    accentColor: '#10b981',
    samples: 1200,
    trackHalfWidth: 8.5,
    barrierHalfWidth: 16.0,
    fallbackId: 'alpine-gp',
    useExactLine: false,
    maxIdealLaneOffset: 2.0,
  },
  zandvoort: {
    name: 'Zandvoort 2023',
    bannerTitle: 'ZANDVOORT 2023',
    subtitle: 'Nordseeküste · 4,26 km · 1:1',
    lengthLabel: '4.26 km',
    accentColor: '#f97316',
    samples: 1040,
    trackHalfWidth: 8.0,
    barrierHalfWidth: 15.5,
    fallbackId: 'canyon-rush',
  },
};

export function isExactGlbCircuitLine(
  id: 'hungaroring' | 'spa' | 'silverstone' | 'imola' | 'zandvoort',
): boolean {
  return Boolean(GLB_TRACK_META[id].useExactLine);
}

export function createGlbCircuitTrack(
  id: 'hungaroring' | 'spa' | 'silverstone' | 'imola' | 'zandvoort',
  controlPoints: readonly Vec3[],
  anchorStart: { x: number; z: number },
  options?: RaceTrackOptions,
): RaceTrack {
  const meta = GLB_TRACK_META[id];
  const cfg: TrackConfig = {
    id: meta.fallbackId,
    name: meta.name,
    bannerTitle: meta.bannerTitle,
    subtitle: meta.subtitle,
    theme: 'alpine',
    lengthLabel: meta.lengthLabel,
    accentColor: meta.accentColor,
    controlPoints,
  };
  return new RaceTrack(
    meta.samples,
    cfg,
    anchorStart,
    meta.trackHalfWidth,
    meta.barrierHalfWidth,
    options ??
      (meta.useExactLine
        ? { useExactLine: true }
        : { maxIdealLaneOffset: meta.maxIdealLaneOffset ?? Math.min(2.8, meta.trackHalfWidth * 0.32) }),
  );
}

/**
 * Shared terrain height function for distant Alpine hills outside the track corridor.
 */
export function getAlpineTerrainHeight(x: number, z: number, trackProj: TrackProjection): number {
  const distFromTrack = Math.abs(trackProj.lateralOffset);
  if (distFromTrack <= RUNOFF_HALF_WIDTH) {
    return trackProj.groundY;
  }
  const blend = Math.min(1, (distFromTrack - RUNOFF_HALF_WIDTH) / 38);
  const smoothBlend = blend * blend * (3 - 2 * blend);

  // Rolling hills + distant mountain amphitheater around the circuit
  const radial = Math.hypot(x - 95, z - 15);
  const ridge = Math.max(0, (radial - 185) * 0.28);
  const hills =
    Math.sin(x * 0.017) * Math.cos(z * 0.019) * 14 +
    Math.sin(x * 0.041 + 1.2) * Math.sin(z * 0.037) * 5.5 +
    ridge * (0.7 + 0.35 * Math.sin(Math.atan2(z - 15, x - 95) * 5));

  const targetY = trackProj.sample.y - 0.5 + hills * 0.8 + Math.max(0, hills) * 0.6;
  return trackProj.groundY * (1 - smoothBlend) + targetY * smoothBlend;
}
