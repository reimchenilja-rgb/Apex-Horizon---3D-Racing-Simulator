import * as THREE from 'three';
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { SurfaceType } from '../sim/track';
import type { TimeOfDayMode } from './skyShader';

export const IMOLA_PROP_SLAB_LO = 0.42;
export const IMOLA_PROP_SLAB_HI = 1.45;
const MIN_PROP_WALL_THICKNESS = 0.24;

export interface PropLocalFootprint {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface PropWallSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  minY: number;
  maxY: number;
}

export interface ImolaPropPlacementContext {
  parentGroup: THREE.Group;
  corridorPts: readonly { x: number; y: number; z: number }[];
  queryGround: (
    x: number,
    z: number,
    refY: number,
    snap: boolean,
  ) => { groundY: number; surface: SurfaceType } | null;
  raycastWall: (
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number,
  ) => { dist: number; hitX: number; hitZ: number; nx: number; nz: number } | null;
  registerWallSegments?: (segments: readonly PropWallSegment[]) => number;
  loader: GLTFLoader;
  maxAnisotropy: number;
  foliageMats: THREE.MeshLambertMaterial[];
  guardrailMats: THREE.MeshStandardMaterial[];
  onLoaded?: () => void;
  onLoadError?: () => void;
  onSettled?: () => void;
}

export function collectMaterialTextures(mat: THREE.Material, out: Set<THREE.Texture>): void {
  const rec = mat as unknown as Record<string, unknown>;
  for (const key in rec) {
    if (key === 'envMap') continue;
    const val = rec[key];
    if (val && typeof val === 'object' && (val as THREE.Texture).isTexture) {
      out.add(val as THREE.Texture);
    }
  }
}

export function disposeObject3DResources(root: THREE.Object3D): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTex = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
      disposedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
      (mesh as THREE.InstancedMesh).dispose();
    }
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (let i = 0; i < list.length; i++) {
      const mat = list[i];
      if (!mat || disposedMats.has(mat)) continue;
      disposedMats.add(mat);
      collectMaterialTextures(mat, disposedTex);
      mat.dispose();
    }
  });
  disposedTex.forEach((t) => t.dispose());
}

type PropKey =
  | 'MarshalPost'
  | 'TireStack'
  | 'ArmcoSection'
  | 'CatchFenceSection'
  | 'BrakeBoard150'
  | 'BrakeBoard100'
  | 'BrakeBoard50'
  | 'CypressTree'
  | 'BroadleafTree'
  | 'ScrubCluster';

export const COLLIDABLE_IMOLA_PROP_KEYS: ReadonlySet<string> = new Set<PropKey>([
  'ArmcoSection',
  'TireStack',
  'CatchFenceSection',
  'MarshalPost',
]);

function clipPolyToYPlane(
  poly: Array<[number, number, number]>,
  planeY: number,
  keepAbove: boolean,
): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  const n = poly.length;
  if (n === 0) return out;
  for (let i = 0; i < n; i++) {
    const p1 = poly[i];
    const p2 = poly[(i + 1) % n];
    const d1 = keepAbove ? p1[1] - planeY : planeY - p1[1];
    const d2 = keepAbove ? p2[1] - planeY : planeY - p2[1];
    const in1 = d1 >= 0;
    const in2 = d2 >= 0;
    if (in1 && in2) {
      out.push(p2);
    } else if (in1 && !in2) {
      const denom = d1 - d2;
      if (Math.abs(denom) > 1e-9) {
        const t = d1 / denom;
        out.push([p1[0] + (p2[0] - p1[0]) * t, planeY, p1[2] + (p2[2] - p1[2]) * t]);
      }
    } else if (!in1 && in2) {
      const denom = d1 - d2;
      if (Math.abs(denom) > 1e-9) {
        const t = d1 / denom;
        out.push([p1[0] + (p2[0] - p1[0]) * t, planeY, p1[2] + (p2[2] - p1[2]) * t]);
      }
      out.push(p2);
    }
  }
  return out;
}

export function computeGeometriesSlabFootprint(
  geometries: readonly THREE.BufferGeometry[],
  slabLo = IMOLA_PROP_SLAB_LO,
  slabHi = IMOLA_PROP_SLAB_HI,
): PropLocalFootprint | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let found = false;

  for (let gi = 0; gi < geometries.length; gi++) {
    const geo = geometries[gi];
    const pos = geo.getAttribute('position');
    if (!pos) continue;
    const idx = geo.index;
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);

    for (let t = 0; t < triCount; t++) {
      const ia = idx ? idx.getX(t * 3) : t * 3;
      const ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

      const ay = pos.getY(ia);
      const by = pos.getY(ib);
      const cy = pos.getY(ic);
      const triMinY = Math.min(ay, by, cy);
      const triMaxY = Math.max(ay, by, cy);
      if (triMaxY < slabLo || triMinY > slabHi) continue;

      const initial: Array<[number, number, number]> = [
        [pos.getX(ia), ay, pos.getZ(ia)],
        [pos.getX(ib), by, pos.getZ(ib)],
        [pos.getX(ic), cy, pos.getZ(ic)],
      ];
      const clipped = clipPolyToYPlane(
        clipPolyToYPlane(initial, slabLo, true),
        slabHi,
        false,
      );
      if (clipped.length === 0) continue;

      for (let pi = 0; pi < clipped.length; pi++) {
        const px = clipped[pi][0];
        const pz = clipped[pi][2];
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
        found = true;
      }
    }
  }

  return found ? { minX, maxX, minZ, maxZ } : null;
}

export function buildPropWorldWallSegments(
  footprint: PropLocalFootprint,
  instance: Pick<PropInstance, 'x' | 'y' | 'z' | 'rotY' | 'scaleX' | 'scaleY' | 'scaleZ'>,
  slabLoOffset = IMOLA_PROP_SLAB_LO,
  slabHiOffset = IMOLA_PROP_SLAB_HI,
): PropWallSegment[] {
  const sx0 = footprint.minX * instance.scaleX;
  const sx1 = footprint.maxX * instance.scaleX;
  const sz0 = footprint.minZ * instance.scaleZ;
  const sz1 = footprint.maxZ * instance.scaleZ;

  let lx0 = Math.min(sx0, sx1);
  let lx1 = Math.max(sx0, sx1);
  let lz0 = Math.min(sz0, sz1);
  let lz1 = Math.max(sz0, sz1);

  let width = lx1 - lx0;
  let depth = lz1 - lz0;
  if (width < 0.20 && depth < 0.20) return [];

  if (width < MIN_PROP_WALL_THICKNESS) {
    const midX = (lx0 + lx1) * 0.5;
    lx0 = midX - MIN_PROP_WALL_THICKNESS * 0.5;
    lx1 = midX + MIN_PROP_WALL_THICKNESS * 0.5;
  }
  if (depth < MIN_PROP_WALL_THICKNESS) {
    const midZ = (lz0 + lz1) * 0.5;
    lz0 = midZ - MIN_PROP_WALL_THICKNESS * 0.5;
    lz1 = midZ + MIN_PROP_WALL_THICKNESS * 0.5;
  }

  const cosY = Math.cos(instance.rotY);
  const sinY = Math.sin(instance.rotY);
  const tx = (lx: number, lz: number): number => instance.x + lx * cosY + lz * sinY;
  const tz = (lx: number, lz: number): number => instance.z - lx * sinY + lz * cosY;

  const c0x = tx(lx0, lz0);
  const c0z = tz(lx0, lz0);
  const c1x = tx(lx1, lz0);
  const c1z = tz(lx1, lz0);
  const c2x = tx(lx1, lz1);
  const c2z = tz(lx1, lz1);
  const c3x = tx(lx0, lz1);
  const c3z = tz(lx0, lz1);

  const minY = instance.y + slabLoOffset;
  const maxY = instance.y + slabHiOffset;

  return [
    { ax: c0x, az: c0z, bx: c1x, bz: c1z, minY, maxY },
    { ax: c1x, az: c1z, bx: c2x, bz: c2z, minY, maxY },
    { ax: c2x, az: c2z, bx: c3x, bz: c3z, minY, maxY },
    { ax: c3x, az: c3z, bx: c0x, bz: c0z, minY, maxY },
  ];
}

interface PropInstance {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  colorHex?: number;
}

interface Frame {
  px: number;
  py: number;
  pz: number;
  tx: number;
  tz: number;
  rx: number;
  rz: number;
}

const PROPS_GLB_PATH = '/models/imola_trackside_props.glb?v=1';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildPlacements(ctx: ImolaPropPlacementContext): Record<PropKey, PropInstance[]> {
  const { corridorPts, queryGround, raycastWall } = ctx;
  const N = corridorPts.length;
  const rng = mulberry32(20240519);

  const out: Record<PropKey, PropInstance[]> = {
    MarshalPost: [],
    TireStack: [],
    ArmcoSection: [],
    CatchFenceSection: [],
    BrakeBoard150: [],
    BrakeBoard100: [],
    BrakeBoard50: [],
    CypressTree: [],
    BroadleafTree: [],
    ScrubCluster: [],
  };

  if (N < 16) return out;

  const sampleFrame = (rawIdx: number): Frame => {
    const i = ((rawIdx % N) + N) % N;
    const p = corridorPts[i];
    const pPrev = corridorPts[(i - 2 + N) % N];
    const pNext = corridorPts[(i + 2) % N];
    const dx = pNext.x - pPrev.x;
    const dz = pNext.z - pPrev.z;
    const ln = Math.hypot(dx, dz) || 1;
    const tx = dx / ln;
    const tz = dz / ln;
    // Three.js Y-up right vector: cross(forward, up) = (-tz, 0, tx)
    return { px: p.x, py: p.y, pz: p.z, tx, tz, rx: -tz, rz: tx };
  };

  const findAsphaltEdge = (f: Frame, side: -1 | 1): number => {
    let lastAsph = 5;
    let missCount = 0;
    for (let d = 1; d <= 24; d++) {
      const gx = f.px + f.rx * side * d;
      const gz = f.pz + f.rz * side * d;
      const hit = queryGround(gx, gz, f.py, false);
      if (hit && Math.abs(hit.groundY - f.py) < 3.0 && (hit.surface === 'asphalt' || hit.surface === 'curb')) {
        lastAsph = d;
        missCount = 0;
      } else if (d >= 5) {
        missCount++;
        if (missCount >= 3) break;
      }
    }
    return lastAsph;
  };

  const findWallDist = (f: Frame, side: -1 | 1): number | null => {
    const hit = raycastWall(f.px, f.py + 1.2, f.pz, f.rx * side, f.rz * side, 42);
    return hit ? hit.dist : null;
  };

  // Place roadside furniture strictly off-asphalt and inside any wall/fence
  const placeRoadside = (
    key: PropKey,
    idx: number,
    side: -1 | 1,
    opts: {
      minClearance: number;
      setbackFromWall: number;
      fallbackOffset: number;
      faceOncoming?: boolean;
      yawJitter?: number;
      scaleMin?: number;
      scaleMax?: number;
      yOffset?: number;
      allowFallbackOutsideWall?: boolean;
    },
  ): boolean => {
    const f = sampleFrame(idx);
    const asphEdge = findAsphaltEdge(f, side);
    const wallDist = findWallDist(f, side);

    let dist: number;
    if (wallDist !== null) {
      dist = Math.max(asphEdge + opts.minClearance, wallDist - opts.setbackFromWall);
      // Never clip into an existing wall/fence or sit inside the road
      if (dist > wallDist - 0.30 || dist < asphEdge + opts.minClearance - 0.25) {
        return false;
      }
    } else {
      if (opts.allowFallbackOutsideWall === false) return false;
      dist = asphEdge + opts.fallbackOffset;
    }

    const x = f.px + f.rx * side * dist;
    const z = f.pz + f.rz * side * dist;
    const g = queryGround(x, z, f.py, false);
    if (!g || g.surface === 'asphalt' || g.surface === 'curb' || Math.abs(g.groundY - f.py) > 3.5) {
      return false;
    }

    let rotY: number;
    if (opts.faceOncoming) {
      // Face oncoming traffic with subtle ~12 deg toe-in toward track center
      const dirX = -f.tx - f.rx * side * 0.22;
      const dirZ = -f.tz - f.rz * side * 0.22;
      rotY = Math.atan2(dirX, dirZ);
    } else {
      rotY = Math.atan2(-f.rx * side, -f.rz * side);
    }
    if (opts.yawJitter) {
      rotY += (rng() - 0.5) * 2 * opts.yawJitter;
    }

    const sMin = opts.scaleMin ?? 1.0;
    const sMax = opts.scaleMax ?? 1.0;
    const s = sMin + (sMax - sMin) * rng();
    out[key].push({
      x,
      y: g.groundY + (opts.yOffset ?? 0),
      z,
      rotY,
      scaleX: s,
      scaleY: s,
      scaleZ: s,
    });
    return true;
  };

  // Place tall/background vegetation strictly behind existing walls or far off-road
  const placeVegetation = (
    key: 'CypressTree' | 'BroadleafTree' | 'ScrubCluster',
    idx: number,
    side: -1 | 1,
    behindMin: number,
    behindMax: number,
    allowVergeTuck = false,
  ): boolean => {
    const f = sampleFrame(idx);
    const asphEdge = findAsphaltEdge(f, side);
    const wallDist = findWallDist(f, side);

    let dist: number;
    if (allowVergeTuck && wallDist !== null && wallDist - asphEdge >= 4.2) {
      // Tucked snugly at inner base of the fence/wall on grass verge
      dist = wallDist - 0.85;
      if (dist < asphEdge + 2.8) return false;
    } else {
      const base = wallDist ?? asphEdge + 11.0;
      dist = base + behindMin + (behindMax - behindMin) * rng();
    }

    const x = f.px + f.rx * side * dist;
    const z = f.pz + f.rz * side * dist;
    const g = queryGround(x, z, f.py, false);
    if (!g || g.surface === 'asphalt' || g.surface === 'curb' || Math.abs(g.groundY - f.py) > 10.0) {
      return false;
    }

    // Subtle organic variation in scale & foliage tint
    let sx = 1;
    let sy = 1;
    let colorHex = 0xffffff;
    if (key === 'CypressTree') {
      sy = 0.85 + rng() * 0.45;
      sx = 0.84 + rng() * 0.30;
      const palette = [0xffffff, 0xe8f0e0, 0xd8e4d0, 0xf2f0e4];
      colorHex = palette[Math.floor(rng() * palette.length)];
    } else if (key === 'BroadleafTree') {
      sy = 0.82 + rng() * 0.44;
      sx = 0.85 + rng() * 0.38;
      const palette = [0xffffff, 0xeef2e2, 0xe2e8d4, 0xf4eee0];
      colorHex = palette[Math.floor(rng() * palette.length)];
    } else {
      sy = 0.72 + rng() * 0.56;
      sx = 0.75 + rng() * 0.55;
      const palette = [0xffffff, 0xe8eee0, 0xdde5d0, 0xf0ebd8];
      colorHex = palette[Math.floor(rng() * palette.length)];
    }

    out[key].push({
      x,
      y: g.groundY - 0.04,
      z,
      rotY: rng() * Math.PI * 2,
      scaleX: sx,
      scaleY: sy,
      scaleZ: sx,
      colorHex,
    });
    return true;
  };

  // -------------------------------------------------------------------------
  // 1. Start / Finish Straight Left Verge (S00, idx 675..38) — high visibility
  //    (NO tall trees behind the S00 grandstand bleachers so nothing clips!)
  // -------------------------------------------------------------------------
  // Marshal posts clearly visible ahead of spawn & down toward Tamburello
  placeRoadside('MarshalPost', 8, -1, { minClearance: 2.2, setbackFromWall: 1.55, fallbackOffset: 5.5 });
  placeRoadside('MarshalPost', 28, -1, { minClearance: 2.2, setbackFromWall: 1.55, fallbackOffset: 5.5 });

  // Clustered red/white FIA tire stacks tucked cleanly against the bare left grandstand fence
  for (const idx of [691, 695, 699, 1, 2, 4, 6, 12, 13, 18, 22, 26, 32, 36]) {
    placeRoadside('TireStack', idx, -1, { minClearance: 1.6, setbackFromWall: 0.95, fallbackOffset: 4.5 });
  }
  // Supplementary Armco & catch-fence segments on exposed verge gaps
  for (const idx of [678, 680, 682, 684, 15, 16, 20, 21]) {
    placeRoadside('ArmcoSection', idx, -1, { minClearance: 1.5, setbackFromWall: 0.65, fallbackOffset: 4.0 });
    placeRoadside('CatchFenceSection', idx, -1, { minClearance: 1.8, setbackFromWall: 0.45, fallbackOffset: 4.4 });
  }
  // Low Mediterranean shrubs tucked snugly along the inner grass verge edge (never piercing the grandstand!)
  for (const idx of [688, 693, 697, 3, 5, 10, 17, 24, 30, 34]) {
    placeVegetation('ScrubCluster', idx, -1, 1.4, 4.5, true);
  }
  // Place tall cypresses/oaks ONLY past the end of the grandstands (idx 46..58)
  for (let idx = 46; idx <= 58; idx += 4) {
    const k = rng() < 0.58 ? 'CypressTree' : 'BroadleafTree';
    placeVegetation(k, idx, -1, 3.5, 12.0, false);
  }

  // -------------------------------------------------------------------------
  // 2. All 7 Major Braking Zones (150m / 100m / 50m FIA distance boards)
  // -------------------------------------------------------------------------
  const brakingZones: ReadonlyArray<{ side: -1 | 1; idx150: number; idx100: number; idx50: number }> = [
    { side: 1, idx150: 77, idx100: 84, idx50: 91 }, // Tamburello
    { side: 1, idx150: 166, idx100: 173, idx50: 180 }, // Villeneuve
    { side: 1, idx150: 223, idx100: 230, idx50: 237 }, // Tosa
    { side: 1, idx150: 312, idx100: 319, idx50: 326 }, // Piratella
    { side: -1, idx150: 366, idx100: 373, idx50: 380 }, // Acque Minerali
    { side: 1, idx150: 462, idx100: 469, idx50: 476 }, // Variante Alta
    { side: 1, idx150: 572, idx100: 579, idx50: 586 }, // Rivazza 1
  ];
  for (const bz of brakingZones) {
    const boardOpts = { minClearance: 1.5, setbackFromWall: 0.9, fallbackOffset: 3.0, faceOncoming: true };
    placeRoadside('BrakeBoard150', bz.idx150, bz.side, boardOpts);
    placeRoadside('BrakeBoard100', bz.idx100, bz.side, boardOpts);
    placeRoadside('BrakeBoard50', bz.idx50, bz.side, boardOpts);
  }

  // -------------------------------------------------------------------------
  // 3. Corner Marshal Posts around the lap (10 additional posts)
  // -------------------------------------------------------------------------
  const marshalSpots: ReadonlyArray<[number, -1 | 1]> = [
    [96, 1], // Tamburello
    [185, 1], // Villeneuve
    [242, 1], // Tosa
    [330, 1], // Piratella
    [386, -1], // Acque Minerali entry
    [404, -1], // Acque Minerali exit
    [480, 1], // Variante Alta
    [522, 1], // Downhill S10
    [590, 1], // Rivazza 1
    [610, 1], // Rivazza 2
  ];
  for (const [idx, side] of marshalSpots) {
    placeRoadside('MarshalPost', idx, side, { minClearance: 2.2, setbackFromWall: 1.55, fallbackOffset: 5.5 });
  }

  // -------------------------------------------------------------------------
  // 4. Sparse Sector Reinforcements (from Imola GLB density audit)
  // -------------------------------------------------------------------------
  // Tamburello / Villeneuve / Tosa outer tire stacks
  for (const idx of [62, 68, 74, 88, 94, 102, 114, 128, 178, 184, 194, 210, 232, 239, 246, 254]) {
    placeRoadside('TireStack', idx, 1, { minClearance: 1.6, setbackFromWall: 0.95, fallbackOffset: 4.5 });
  }
  // Bare Tosa right uphill flank (S05, idx 250..295, side +1)
  for (let idx = 250; idx <= 295; idx += 3) {
    const k = rng() < 0.50 ? 'CypressTree' : rng() < 0.85 ? 'BroadleafTree' : 'ScrubCluster';
    placeVegetation(k, idx, 1, 2.2, 11.5, k === 'ScrubCluster');
  }
  for (let idx = 253; idx <= 292; idx += 6) {
    placeVegetation('ScrubCluster', idx, 1, 1.4, 4.5, true);
  }

  // Piratella / Acque Minerali sparse catch-fence runs & tire stacks (S06-S07)
  for (const idx of [308, 314, 320, 336, 344, 356, 368, 376, 384]) {
    placeRoadside('CatchFenceSection', idx, 1, { minClearance: 1.8, setbackFromWall: 0.50, fallbackOffset: 4.4 });
    if (idx % 12 === 0 || idx === 384) {
      placeRoadside('TireStack', idx + 2, 1, { minClearance: 1.6, setbackFromWall: 0.95, fallbackOffset: 4.5 });
    }
  }
  for (const idx of [306, 318, 332, 348, 362, 378, 392, 408]) {
    placeVegetation(rng() < 0.45 ? 'CypressTree' : 'BroadleafTree', idx, -1, 2.8, 12.0, false);
    placeVegetation('ScrubCluster', idx + 1, 1, 1.5, 5.5, true);
  }

  // Variante Alta -> Rivazza Downhill (S10, idx 500..548, TYRE 0/0, ARMCO_R 144)
  for (let idx = 500; idx <= 546; idx += 4) {
    placeRoadside('ArmcoSection', idx, 1, { minClearance: 1.5, setbackFromWall: 0.65, fallbackOffset: 4.2 });
  }
  for (let idx = 502; idx <= 544; idx += 4) {
    placeRoadside('CatchFenceSection', idx, 1, { minClearance: 1.8, setbackFromWall: 0.45, fallbackOffset: 4.6 });
  }
  for (let idx = 504; idx <= 546; idx += 4) {
    placeRoadside('TireStack', idx, 1, { minClearance: 1.6, setbackFromWall: 0.95, fallbackOffset: 4.8 });
  }
  for (let idx = 501; idx <= 547; idx += 5) {
    placeVegetation(rng() < 0.6 ? 'CypressTree' : 'ScrubCluster', idx, 1, 2.5, 11.0, false);
  }

  // Rivazza 1 & 2 Hillside (S11-S12, bare outer VEG_L 20 & 0, FENCE_R sparse)
  for (let idx = 556; idx <= 646; idx += 3) {
    const k = rng() < 0.48 ? 'CypressTree' : rng() < 0.80 ? 'BroadleafTree' : 'ScrubCluster';
    placeVegetation(k, idx, -1, 2.4, 13.0, false);
  }
  for (let idx = 560; idx <= 640; idx += 6) {
    placeRoadside('CatchFenceSection', idx, 1, { minClearance: 1.8, setbackFromWall: 0.50, fallbackOffset: 4.5 });
    placeRoadside('TireStack', idx + 2, 1, { minClearance: 1.6, setbackFromWall: 0.95, fallbackOffset: 4.8 });
  }

  // Final Straight Left Verge approaching Start/Finish (S13, idx 649..675)
  for (let idx = 650; idx <= 674; idx += 4) {
    placeRoadside('TireStack', idx, -1, { minClearance: 1.6, setbackFromWall: 0.95, fallbackOffset: 4.5 });
    placeVegetation('ScrubCluster', idx + 2, -1, 1.4, 4.0, true);
  }
  for (let idx = 652; idx <= 676; idx += 5) {
    placeVegetation(rng() < 0.55 ? 'CypressTree' : 'BroadleafTree', idx, -1, 3.0, 12.5, false);
  }

  return out;
}

export function loadImolaTracksideDetails(ctx: ImolaPropPlacementContext): {
  setTimeOfDay: (mode: TimeOfDayMode) => void;
  dispose: () => void;
} {
  let disposed = false;
  let currentMode: TimeOfDayMode = 'afternoon';
  const propsGroup = new THREE.Group();
  propsGroup.name = 'imola-trackside-props';
  propsGroup.matrixAutoUpdate = false;
  const ownedInstancedMeshes: THREE.InstancedMesh[] = [];
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedGuardrailMats: THREE.MeshStandardMaterial[] = [];
  const ownedTex = new Set<THREE.Texture>();
  const propFoliageMats: Array<{ mat: THREE.MeshLambertMaterial; origColor: THREE.Color }> = [];
  const propBeaconMats: THREE.MeshLambertMaterial[] = [];
  const propBrakeBoardMats: THREE.MeshLambertMaterial[] = [];
  const tmpTint = new THREE.Color();

  const applyMode = (mode: TimeOfDayMode): void => {
    currentMode = mode;
    if (mode === 'afternoon') {
      tmpTint.setRGB(0.96, 0.98, 0.90);
    } else if (mode === 'golden') {
      tmpTint.setRGB(0.98, 0.88, 0.75);
    } else if (mode === 'overcast') {
      tmpTint.setRGB(0.84, 0.88, 0.85);
    } else {
      tmpTint.setRGB(0.45, 0.49, 0.53);
    }
    for (const entry of propFoliageMats) {
      // Multiply original green base color instead of overwriting with near-white!
      entry.mat.color.copy(entry.origColor).multiply(tmpTint);
      entry.mat.emissive.setRGB(0, 0, 0);
    }
    // Warm FIA amber warning beacons on marshal posts (emissiveMap preserves dark top/bottom caps)
    const beaconEm =
      mode === 'night' ? 2.35 : mode === 'golden' ? 1.35 : mode === 'overcast' ? 0.60 : 0.25;
    for (const bm of propBeaconMats) {
      bm.emissive.setHex(0xff9a1a);
      bm.emissiveIntensity = beaconEm;
    }
    // Subtle retroreflective FIA brake-board visibility at twilight/night (emissiveMap keeps black digits crisp)
    const brakeEm =
      mode === 'night' ? 0.36 : mode === 'golden' ? 0.10 : mode === 'overcast' ? 0.04 : 0.0;
    for (const bbm of propBrakeBoardMats) {
      bbm.emissive.setHex(0xe6eeff);
      bbm.emissiveIntensity = brakeEm;
    }
  };

  ctx.loader.load(
    PROPS_GLB_PATH,
    (gltf) => {
      if (disposed) {
        disposeObject3DResources(gltf.scene);
        ctx.onSettled?.();
        return;
      }

      const placements = buildPlacements(ctx);
      const root = gltf.scene;
      root.updateMatrixWorld(true);

      const dummy = new THREE.Object3D();
      const tmpColor = new THREE.Color();
      let totalInstances = 0;
      let totalDrawCalls = 0;

      const convertedMats = new Map<THREE.Material, THREE.Material>();
      const convertMaterial = (raw: THREE.Material): THREE.Material => {
        const cached = convertedMats.get(raw);
        if (cached) return cached;
        const std = raw as THREE.MeshStandardMaterial;
        const mName = std.name || '';
        const isSteel = /steel_galv/i.test(mName);
        const isFenceWire = /fence_wire/i.test(mName);
        const isFoliage = /foliage_/i.test(mName);
        const isFlag = /flag_/i.test(mName);
        const isAmberBeacon = /^prop_amber_beacon$/i.test(mName);
        const isBrakeBoard = /^prop_brake_(50|100|150)$/i.test(mName);

        const rawTex = new Set<THREE.Texture>();
        collectMaterialTextures(std, rawTex);
        rawTex.forEach((t) => {
          t.anisotropy = Math.min(4, Math.max(1, ctx.maxAnisotropy));
          ownedTex.add(t);
        });

        if (isSteel) {
          std.metalness = 0.58;
          std.roughness = 0.40;
          std.envMapIntensity = 0.78;
          ctx.guardrailMats.push(std);
          ownedGuardrailMats.push(std);
          ownedMats.push(std);
          convertedMats.set(raw, std);
          return std;
        }

        const lambert = new THREE.MeshLambertMaterial({
          name: mName,
          color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
          map: std.map ?? null,
          alphaMap: std.alphaMap ?? null,
          emissiveMap: isAmberBeacon || isBrakeBoard ? (std.map ?? null) : null,
          alphaTest: isFenceWire ? 0.35 : 0,
          transparent: false,
          depthWrite: true,
          side: isFenceWire || isFlag ? THREE.DoubleSide : THREE.FrontSide,
          fog: true,
        });
        if (isFoliage) {
          // Track prop foliage separately so time-of-day multiplies origColor instead of turning white
          propFoliageMats.push({ mat: lambert, origColor: lambert.color.clone() });
        } else if (isAmberBeacon) {
          propBeaconMats.push(lambert);
        } else if (isBrakeBoard) {
          propBrakeBoardMats.push(lambert);
        }
        ownedMats.push(lambert);
        convertedMats.set(raw, lambert);
        std.dispose();
        return lambert;
      };

      const pendingWallSegs: PropWallSegment[] = [];
      const templateKeys = Object.keys(placements) as PropKey[];
      for (const key of templateKeys) {
        const list = placements[key];
        if (list.length === 0) continue;

        const templateNode = root.getObjectByName(key);
        if (!templateNode) {
          console.warn(`[IMOLA 2024 Props] Template node not found: ${key}`);
          continue;
        }
        templateNode.updateMatrixWorld(true);
        totalInstances += list.length;

        const isVeg = key === 'CypressTree' || key === 'BroadleafTree' || key === 'ScrubCluster';
        const isCollidable = COLLIDABLE_IMOLA_PROP_KEYS.has(key);
        const templateGeos: THREE.BufferGeometry[] = [];

        templateNode.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (!mesh.isMesh || !mesh.geometry) return;

          const geo = mesh.geometry.clone();
          geo.applyMatrix4(mesh.matrixWorld);
          ownedGeos.push(geo);
          if (isCollidable) templateGeos.push(geo);

          const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          if (!srcMat) return;
          const mat = convertMaterial(srcMat);

          const inst = new THREE.InstancedMesh(geo, mat, list.length);
          inst.name = `imola-inst-${key}-${mesh.name}`;
          inst.castShadow = false;
          inst.receiveShadow = false;
          inst.frustumCulled = true;
          inst.matrixAutoUpdate = false;

          const applyTint = isVeg && /foliage_/i.test(mat.name || '');
          for (let i = 0; i < list.length; i++) {
            const p = list[i];
            dummy.position.set(p.x, p.y, p.z);
            dummy.rotation.set(0, p.rotY, 0);
            dummy.scale.set(p.scaleX, p.scaleY, p.scaleZ);
            dummy.updateMatrix();
            inst.setMatrixAt(i, dummy.matrix);
            if (applyTint && p.colorHex !== undefined) {
              tmpColor.setHex(p.colorHex);
              inst.setColorAt(i, tmpColor);
            }
          }
          inst.instanceMatrix.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
          inst.computeBoundingBox();
          inst.computeBoundingSphere();
          inst.updateMatrix();
          ownedInstancedMeshes.push(inst);
          propsGroup.add(inst);
          totalDrawCalls++;
        });

        if (templateGeos.length > 0 && ctx.registerWallSegments) {
          const footprint = computeGeometriesSlabFootprint(templateGeos);
          if (footprint) {
            for (let i = 0; i < list.length; i++) {
              const segs = buildPropWorldWallSegments(footprint, list[i]);
              for (let si = 0; si < segs.length; si++) {
                pendingWallSegs.push(segs[si]);
              }
            }
          }
        }
      }

      const registeredWallSegs =
        ctx.registerWallSegments && pendingWallSegs.length > 0
          ? ctx.registerWallSegments(pendingWallSegs)
          : 0;

      // Free raw un-cloned template geometries, unplaced materials, and unused PBR maps
      const disposedRawGeos = new Set<THREE.BufferGeometry>();
      const disposedRawMats = new Set<THREE.Material>();
      root.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (!m.isMesh) return;
        if (m.geometry && !disposedRawGeos.has(m.geometry)) {
          disposedRawGeos.add(m.geometry);
          m.geometry.dispose();
        }
        const list = Array.isArray(m.material) ? m.material : [m.material];
        for (let i = 0; i < list.length; i++) {
          const rm = list[i];
          if (!rm || convertedMats.has(rm) || disposedRawMats.has(rm)) continue;
          disposedRawMats.add(rm);
          collectMaterialTextures(rm, ownedTex);
          rm.dispose();
        }
      });
      const activeTex = new Set<THREE.Texture>();
      for (let i = 0; i < ownedMats.length; i++) {
        collectMaterialTextures(ownedMats[i], activeTex);
      }
      ownedTex.forEach((t) => {
        if (!activeTex.has(t)) {
          t.dispose();
          ownedTex.delete(t);
        }
      });

      applyMode(currentMode);
      propsGroup.updateMatrix();
      ctx.parentGroup.add(propsGroup);
      ctx.parentGroup.updateMatrixWorld(true);
      ctx.onLoaded?.();
      ctx.onSettled?.();

      const countsSummary = (Object.keys(placements) as PropKey[])
        .filter((k) => placements[k].length > 0)
        .map((k) => `${k}:${placements[k].length}`)
        .join(', ');
      console.info(
        `[IMOLA 2024 Props] Instanced: ${totalInstances} props across ${totalDrawCalls} meshes | CollisionSegs: ${registeredWallSegs} (${countsSummary})`,
      );
    },
    undefined,
    (err) => {
      if (!disposed) {
        console.error(`[IMOLA 2024 Props] Fehler beim Laden von ${PROPS_GLB_PATH}:`, err);
        ctx.onLoadError?.();
      }
      ctx.onSettled?.();
    },
  );

  return {
    setTimeOfDay: applyMode,
    dispose: () => {
      disposed = true;
      ctx.parentGroup.remove(propsGroup);
      propsGroup.clear();
      if (ownedGuardrailMats.length > 0) {
        for (let i = ctx.guardrailMats.length - 1; i >= 0; i--) {
          if (ownedGuardrailMats.includes(ctx.guardrailMats[i])) {
            ctx.guardrailMats.splice(i, 1);
          }
        }
        ownedGuardrailMats.length = 0;
      }
      for (const inst of ownedInstancedMeshes) inst.dispose();
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      ownedTex.forEach((t) => t.dispose());
      ownedInstancedMeshes.length = 0;
      ownedGeos.length = 0;
      ownedMats.length = 0;
      ownedTex.clear();
      propFoliageMats.length = 0;
      propBeaconMats.length = 0;
      propBrakeBoardMats.length = 0;
    },
  };
}
