import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { SurfaceType } from '../sim/track';
import { GLB_CIRCUIT_CONTROL_POINTS } from '../sim/glbCircuitLines';
import { OpenWorldCornerHit, OpenWorldGroundSample, OpenWorldWallRayHit } from '../sim/vehiclePhysics';
import type { TimeOfDayMode } from './skyShader';
import {
  collectMaterialTextures,
  disposeObject3DResources,
  loadImolaTracksideDetails,
  type PropWallSegment,
} from './imolaTracksideDetails';

let sharedCircuitDraco: DRACOLoader | null = null;
let activeCircuitDracoUsers = 0;

function acquireCircuitDraco(): DRACOLoader {
  if (!sharedCircuitDraco) {
    sharedCircuitDraco = new DRACOLoader();
    sharedCircuitDraco.setDecoderPath('/draco/');
    sharedCircuitDraco.setWorkerLimit(2);
  }
  activeCircuitDracoUsers++;
  return sharedCircuitDraco;
}

function releaseCircuitDraco(): void {
  activeCircuitDracoUsers = Math.max(0, activeCircuitDracoUsers - 1);
  if (activeCircuitDracoUsers === 0 && sharedCircuitDraco) {
    sharedCircuitDraco.dispose();
    sharedCircuitDraco = null;
  }
}

export type GlbCircuitId = 'hungaroring' | 'spa' | 'silverstone' | 'imola' | 'zandvoort';

export const GLB_CIRCUIT_ORDER: readonly GlbCircuitId[] = [
  'hungaroring',
  'spa',
  'silverstone',
  'imola',
  'zandvoort',
];

export const NON_WALL_SURFACE_NAME_RE =
  /(curb|kerb|rumble|strip|road|asphalt|asph|grass|gravel|terrain|runoff|sand|groove|line)/i;

export function isExcludedWallName(name: string): boolean {
  return NON_WALL_SURFACE_NAME_RE.test(name);
}

/**
 * Strips the 45 solid-black rectangular decal quads in Hungaroring's `Object_102`
 * (`drs_floor_a_01.001_90`) whose UVs point at the dark patch at the bottom of
 * the start/finish markings atlas, while keeping all white/yellow/red grid lines,
 * checkered line, and painted numbers intact.
 */
function stripHungaroringBlackGridPatches(geo: THREE.BufferGeometry, flipY: boolean): void {
  const uv = geo.getAttribute('uv');
  if (!uv) return;

  const uMin = 0.24;
  const uMax = 0.62;
  const vMin = flipY ? -0.02 : 0.82;
  const vMax = flipY ? 0.18 : 1.02;

  const isBlackRectVert = (vi: number): boolean => {
    const u = uv.getX(vi);
    const v = uv.getY(vi);
    return u >= uMin && u <= uMax && v >= vMin && v <= vMax;
  };

  const idx = geo.index;
  if (idx) {
    const kept: number[] = [];
    for (let i = 0; i + 2 < idx.count; i += 3) {
      const a = idx.getX(i);
      const b = idx.getX(i + 1);
      const c = idx.getX(i + 2);
      if (isBlackRectVert(a) && isBlackRectVert(b) && isBlackRectVert(c)) continue;
      kept.push(a, b, c);
    }
    if (kept.length !== idx.count) {
      const Arr = idx.array instanceof Uint32Array ? Uint32Array : Uint16Array;
      geo.setIndex(new THREE.BufferAttribute(new Arr(kept), 1));
    }
    return;
  }

  const pos = geo.getAttribute('position');
  if (!pos) return;
  const keptTris: number[] = [];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    if (isBlackRectVert(i) && isBlackRectVert(i + 1) && isBlackRectVert(i + 2)) continue;
    keptTris.push(i);
  }
  if (keptTris.length * 3 === pos.count) return;

  for (const attrName of Object.keys(geo.attributes)) {
    const attr = geo.getAttribute(attrName);
    if (!attr || !('array' in attr)) continue;
    const itemSize = attr.itemSize;
    const Ctor = (attr.array as Float32Array).constructor as new (len: number) => Float32Array;
    const next = new Ctor(keptTris.length * 3 * itemSize);
    let out = 0;
    for (const triStart of keptTris) {
      for (let v = 0; v < 3; v++) {
        const srcBase = (triStart + v) * itemSize;
        for (let k = 0; k < itemSize; k++) {
          next[out++] = (attr.array as ArrayLike<number>)[srcBase + k];
        }
      }
    }
    geo.setAttribute(attrName, new THREE.BufferAttribute(next, itemSize, attr.normalized));
  }
}

export function isGlbCircuitMode(mode: string): mode is GlbCircuitId {
  return (
    mode === 'hungaroring' ||
    mode === 'spa' ||
    mode === 'silverstone' ||
    mode === 'imola' ||
    mode === 'zandvoort'
  );
}

export interface GlbCircuitSpawnPoint {
  x: number;
  y: number;
  z: number;
  heading: number;
}

export interface GlbCircuitMinimapSnapshot {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  roadPts: ReadonlyArray<[number, number]>;
  bridgePts: ReadonlyArray<[number, number]>;
  waterPts: ReadonlyArray<[number, number]>;
}

export interface GlbCircuitConfig {
  id: GlbCircuitId;
  name: string;
  subtitle: string;
  countryKey: 'hungary' | 'belgium' | 'uk' | 'italy' | 'netherlands';
  flag: string;
  lengthLabel: string;
  turnsLabel: string;
  elevationLabel: string;
  accentColor: string;
  comingSoon?: boolean;
  path: string;
  spawnSeed: GlbCircuitSpawnPoint;
  minimapAsphaltMat: string;
  classifySurface: (matName: string) => SurfaceType | null;
  isExcludedFromBarriers: (matName: string) => boolean;
  getSectorName: (x: number, z: number) => string;
}

const HUNGARORING_ASPHALT = new Set([
  'drs_floor_a_01.001_76',
  'drs_floor_a_01.001_14',
  'drs_floor_a_01.001_46',
  'drs_floor_a_01.001_11',
  'drs_floor_a_01.001_78',
  'drs_floor_a_01.001_10',
  'drs_floor_a_01.001_12',
  'drs_floor_a_01.001_3',
  'drs_floor_a_01.001_18',
  'drs_floor_a_01.001_31',
  'drs_floor_a_01.001_5',
  'drs_floor_a_01.001_17',
]);
// Mixed Hungaroring meshes containing both horizontal painted runoff strips (cut out of the asphalt mesh)
// and vertical trackside sponsor walls behind the barriers (PIRELLI = _37, ASSETTO CORSA = _33)
const HUNGARORING_MIXED_RUNOFF = new Set([
  'drs_floor_a_01.001_37',
  'drs_floor_a_01.001_33',
]);
const HUNGARORING_CURB = new Set([
  'drs_floor_a_01.001_2',
  'drs_floor_a_01.001_56',
  'drs_floor_a_01.001_6',
  'drs_floor_a_01.001_0',
  'drs_floor_a_01.001_1',
]);
const HUNGARORING_GRAVEL = new Set([
  'drs_floor_a_01.001_75',
  'drs_floor_a_01.001_73',
]);
const HUNGARORING_GRASS = new Set([
  'Merged_materials',
  'drs_floor_a_01.001_13',
  'drs_floor_a_01.001_19',
  'drs_floor_a_01.001_74',
  'drs_floor_a_01.001_4',
]);

const ZANDVOORT_ASPHALT = new Set([
  'Dado_LW_041_96',
  'Dado_LW_041_75',
  'Dado_LW_041_42',
  'Dado_LW_041_60',
  'Dado_LW_041_61',
  'Dado_LW_041_59',
]);
const ZANDVOORT_CURB = new Set([
  'Dado_LW_041_44',
  'Dado_LW_041_19',
  'Dado_LW_041_24',
]);
const ZANDVOORT_GRAVEL = new Set([
  'Dado_LW_041_43',
  'Dado_LW_041_26',
  'Dado_LW_041_71',
  'Dado_LW_041_74',
  'Dado_LW_041_55',
]);
const ZANDVOORT_GRASS = new Set([
  'Dado_LW_041_97',
  'Dado_LW_041_86',
  'Dado_LW_041_73',
  'Dado_LW_041_81',
  'Merged_materials',
]);

export const GLB_CIRCUIT_CONFIGS: Record<GlbCircuitId, GlbCircuitConfig> = {
  hungaroring: {
    id: 'hungaroring',
    name: 'HUNGARORING 2020',
    subtitle: 'Budapest · 4,38 km · 1:1 GLB',
    countryKey: 'hungary',
    flag: '🇭🇺',
    lengthLabel: '4.38 km',
    turnsLabel: '14',
    elevationLabel: '34 m',
    accentColor: '#ef4444',
    path: '/models/hungaroring_2020.glb?v=3',
    spawnSeed: { x: -222.0, y: 37.86, z: 382.6, heading: 0.89 },
    minimapAsphaltMat: 'drs_floor_a_01.001_76',
    classifySurface: (matName) => {
      if (HUNGARORING_ASPHALT.has(matName)) return 'asphalt';
      if (HUNGARORING_CURB.has(matName)) return 'curb';
      if (HUNGARORING_GRAVEL.has(matName)) return 'gravel';
      if (HUNGARORING_GRASS.has(matName)) return 'grass';
      return null;
    },
    isExcludedFromBarriers: (matName) =>
      matName === 'drs_floor_a_01.001_77' ||
      matName === 'drs_floor_a_01.001_90' ||
      matName === 'drs_floor_a_01.001_54' ||
      matName === 'drs_floor_a_01.001_57' ||
      matName === 'drs_floor_a_01.001_60',
    getSectorName: (x, z) => {
      if (x < -100 && z > 180) return 'START-ZIEL / TURN 1';
      if (x > 160 && z < -80) return 'SEKTOR 2 · CHICANE';
      if (x < 0 && z < -120) return 'SEKTOR 3 · MANSELL';
      if (z > 0) return 'SEKTOR 1 · KURVEN';
      return 'HUNGARORING · 1:1';
    },
  },
  spa: {
    id: 'spa',
    name: 'SPA-FRANCORCHAMPS',
    subtitle: 'Ardennen · 7,00 km · 1:1 GLB',
    countryKey: 'belgium',
    flag: '🇧🇪',
    lengthLabel: '7.00 km',
    turnsLabel: '19',
    elevationLabel: '102 m',
    accentColor: '#0ea5e9',
    path: '/models/spa_2009.glb?v=3',
    spawnSeed: { x: -91.82, y: 4.53, z: -748.91, heading: 0.738 },
    minimapAsphaltMat: 'asph.010',
    classifySurface: (matName) => {
      if (/^(asph|groove|line|road-ext|grilles\.005)/i.test(matName)) return 'asphalt';
      if (/^(kerb|curb)/i.test(matName)) return 'curb';
      if (/^sand/i.test(matName)) return 'gravel';
      if (/^(grass|carpet|top-ext|sbancamento)/i.test(matName)) return 'grass';
      return null;
    },
    isExcludedFromBarriers: (matName) =>
      /^(trees|bushes|hedge|bbgrass|flag|transp-alpha|texts|Vehicles|bridge|gantry|banner|grilles\.005)/i.test(matName),
    getSectorName: (x, z) => {
      if (z < -620 && x > -260 && x < 160) return 'START / LA SOURCE';
      if (z < -300 && x >= 160) return 'EAU ROUGE / RAIDILLON';
      if (z >= -300 && z < 480 && x > 140) return 'KEMMEL / LES COMBES';
      if (z >= 480) return 'LES COMBES / MALMEDY';
      if (x <= -220 && z > -200) return 'POUHON / STAVELOT';
      if (x <= -180 && z <= -200) return 'BLANCHIMONT / BUS STOP';
      return 'SPA-FRANCORCHAMPS · 1:1';
    },
  },
  silverstone: {
    id: 'silverstone',
    name: 'SILVERSTONE GP 2024',
    subtitle: 'Northamptonshire · 5,89 km · 1:1 GLB',
    countryKey: 'uk',
    flag: '🇬🇧',
    lengthLabel: '5.89 km',
    turnsLabel: '18',
    elevationLabel: '11 m',
    accentColor: '#3b82f6',
    path: '/models/silverstone_2024.glb?v=1',
    spawnSeed: { x: -371.1, y: -6.09, z: 219.0, heading: 2.614 },
    minimapAsphaltMat: 'asphalt.001',
    classifySurface: (matName) => {
      if (/^(asphalt|asph_pitlane|groove)/i.test(matName)) return 'asphalt';
      if (/^(Curb_new|curb\.)/i.test(matName)) return 'curb';
      if (/^sand/i.test(matName)) return 'gravel';
      if (/^(grass|top2(?!_refl))/i.test(matName)) return 'grass';
      return null;
    },
    isExcludedFromBarriers: (matName) =>
      /^(trees|flag|marshall|cameraman|MB_Sprinter|tractor|Gazebo_Tent|bridges|bridge\.|NewBridge|ADV_add|miscalpha|Hotel|Transparent|TV_Stuff|tyreswall\.001|distanz)/i.test(matName),
    getSectorName: (x, z) => {
      if (x < -250 && z > 120) return 'HAMILTON STRAIGHT / ABBEY';
      if (x > 100 && z < -20 && z > -240) return 'VILLAGE / THE LOOP / AINTREE';
      if (x < -50 && z < -450 && z > -700) return 'BROOKLANDS / LUFFIELD';
      if (x > 120 && z <= -700) return 'COPSE / MAGGOTTS';
      if (x > 340 && z > -350 && z <= 120) return 'MAGGOTTS / BECKETTS / CHAPEL';
      if (x > 100 && z > 120) return 'HANGAR STRAIGHT / STOWE';
      if (z > 480) return 'STOWE / VALE / CLUB';
      return 'SILVERSTONE GP · 1:1';
    },
  },
  imola: {
    id: 'imola',
    name: 'IMOLA 2024',
    subtitle: 'Autodromo Enzo e Dino Ferrari · 4,91 km · 1:1 GLB',
    countryKey: 'italy',
    flag: '🇮🇹',
    lengthLabel: '4.91 km',
    turnsLabel: '19',
    elevationLabel: '34 m',
    accentColor: '#10b981',
    path: '/models/imola_2024_realism.glb?v=1',
    spawnSeed: { x: 203.7, y: -14.23, z: -384.6, heading: -1.633 },
    minimapAsphaltMat: 'asphalt.001',
    classifySurface: (matName) => {
      if (/^(asphalt|asph_old|groove|white_line|redline|starts|pit_conc|imola_paint|marbles|tyres_add2)/i.test(matName)) return 'asphalt';
      if (/^(curbs|curb_green)/i.test(matName)) return 'curb';
      if (/^sand/i.test(matName)) return 'gravel';
      if (/^(grass|green\.|brd\.|top_ext|imola_[abcd])/i.test(matName)) return 'grass';
      return null;
    },
    isExcludedFromBarriers: (matName) =>
      /^(trees_new2|it_pines|soveny\.001|grilles\.001|driver_suit|driver_face|Vehicles|Parasol|Digiflag_pole|digiflag|numbers|pitsign|f40|bronze|track_bridges|bridges_sponsor|bridges\.|StartBridge|glob_logos|red_light|green_light|lightmat|podium)/i.test(matName),
    getSectorName: (x, z) => {
      if (z < -200 && x > -640 && x < 500) return 'START-ZIEL / TAMBURELLO';
      if (x < -600 && z >= -200 && z < 350) return 'VILLENEUVE';
      if (z >= 350 && x < -260) return 'TOSA / PIRATELLA';
      if (x < 100 && z >= -180 && z < 350) return 'ACQUE MINERALI';
      if (x >= 100 && x < 500 && z >= -180 && z < 150) return 'VARIANTE ALTA';
      if (x >= 500) return 'RIVAZZA';
      return 'IMOLA · 1:1';
    },
  },
  zandvoort: {
    id: 'zandvoort',
    name: 'ZANDVOORT 2023',
    subtitle: 'Nordseeküste · 4,26 km · 1:1 GLB',
    countryKey: 'netherlands',
    flag: '🇳🇱',
    lengthLabel: '4.26 km',
    turnsLabel: '14',
    elevationLabel: '15 m',
    accentColor: '#f97316',
    comingSoon: true,
    path: '/models/zandvoort_2023.glb?v=1',
    spawnSeed: { x: 245.0, y: 2.32, z: 1.0, heading: -0.02 },
    minimapAsphaltMat: 'Dado_LW_041_96',
    classifySurface: (matName) => {
      if (ZANDVOORT_ASPHALT.has(matName)) return 'asphalt';
      if (ZANDVOORT_CURB.has(matName)) return 'curb';
      if (ZANDVOORT_GRAVEL.has(matName)) return 'gravel';
      if (ZANDVOORT_GRASS.has(matName)) return 'grass';
      return null;
    },
    isExcludedFromBarriers: (matName) => /^Dado_LW_041_(68|47|5|85|20|54|1|9|14|53)$/.test(matName),
    getSectorName: (x, z) => {
      if (x > 200 && z > -220 && z < 260) return 'START-ZIEL / MAIN STRAIGHT';
      if (x > 120 && z >= 260) return 'TARZANBOCHT';
      if (x > 100 && z > -60 && z < 160) return 'GERLACH / HUGENHOLTZ';
      if (x < -200 && z > 120) return 'SCHEIVLAK / MASTERS';
      if (x < -250 && z <= 120) return 'MASTERS / RENAULT';
      if (x < 120 && z < -200) return 'HANS ERNST / KUMHO';
      if (z < -260) return 'ARIE LUYENDYK BANKING';
      return 'ZANDVOORT · 1:1';
    },
  },
};

export function isCircuitComingSoon(id: GlbCircuitId): boolean {
  return Boolean(GLB_CIRCUIT_CONFIGS[id].comingSoon);
}

export interface GlbCircuitWorldHandle {
  circuitId: GlbCircuitId;
  group: THREE.Group;
  collider: {
    sampleGround: (x: number, z: number, refY?: number) => OpenWorldGroundSample;
    sampleGroundPure: (x: number, z: number, refY?: number) => OpenWorldGroundSample | null;
    resolveCornerCollision: (x: number, z: number, carX?: number, carZ?: number, carY?: number) => OpenWorldCornerHit | null;
    raycastWall: (ox: number, oy: number, oz: number, dx: number, dz: number, maxDist: number) => OpenWorldWallRayHit | null;
    hasGroundAt: (x: number, z: number, refY?: number) => boolean;
    getMinTrackY: () => number;
    snapPointToRoadAsphalt: (x: number, z: number, hintY: number, rx: number, rz: number) => { x: number; y: number; z: number } | null;
    isMainRoadAsphalt: (x: number, z: number, refY?: number) => boolean;
    getDistrictName: (x: number, z: number) => string;
    enforceSplineBarrier?: boolean;
  };
  getSpawn: () => GlbCircuitSpawnPoint;
  isReady: () => boolean;
  getMinimapSnapshot: () => GlbCircuitMinimapSnapshot | null;
  getNightLightAnchors: () => ReadonlyArray<[number, number, number]>;
  setTimeOfDay: (mode: TimeOfDayMode) => void;
  dispose: () => void;
}

interface GroundTri {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  slopeX: number;
  slopeZ: number;
  surface: SurfaceType;
  priority: number;
  isMainRoad: boolean;
}

interface WallSeg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  nx: number;
  nz: number;
  minY: number;
  maxY: number;
}

const SURFACE_PRIORITY: Record<SurfaceType, number> = {
  grass: 0,
  gravel: 1,
  curb: 2,
  asphalt: 3,
};

const CELL_SIZE = 20;
const WALL_CELL_SIZE = 12;
const WALL_RADIUS = 0.20;

function cellKey(cx: number, cz: number): number {
  return (cx + 32768) * 65536 + (cz + 32768);
}

/** Strict 2D segment-segment intersection test to prevent high-speed corner tunneling through thin walls. */
function segmentsIntersect2D(
  p1x: number,
  p1z: number,
  p2x: number,
  p2z: number,
  q1x: number,
  q1z: number,
  q2x: number,
  q2z: number,
): boolean {
  const d1x = p2x - p1x;
  const d1z = p2z - p1z;
  const d2x = q2x - q1x;
  const d2z = q2z - q1z;
  const denom = d1x * d2z - d1z * d2x;
  if (Math.abs(denom) < 1e-6) return false;
  const s = ((q1x - p1x) * d2z - (q1z - p1z) * d2x) / denom;
  const t = ((q1x - p1x) * d1z - (q1z - p1z) * d1x) / denom;
  return s >= 0 && s <= 1 && t >= 0 && t <= 1;
}

/**
 * Generates a lightweight 512×512 seamless packed world-space asphalt detail texture:
 * R = fine mineral grain / micro-albedo variation (0..1)
 * G = micro-roughness variation (0..1)
 * B = tangent normal X encoded (0..1)
 * A = tangent normal Y encoded (0..1)
 */
function createAsphaltMicroDetailTexture(maxAnisotropy: number): THREE.DataTexture {
  const size = 512;
  const height = new Float32Array(size * size);
  const data = new Uint8Array(size * size * 4);
  let seed = 42071;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Multi-scale value noise (low-frequency macro wear + crisp fine aggregate)
  const makeTileGrid = (g: number) => {
    const arr = new Float32Array(g * g);
    for (let i = 0; i < arr.length; i++) arr[i] = rand();
    return arr;
  };
  const sampleBilinear = (gridArr: Float32Array, g: number, u: number, v: number) => {
    const fx = u * g;
    const fy = v * g;
    const x0 = Math.floor(fx) % g;
    const y0 = Math.floor(fy) % g;
    const x1 = (x0 + 1) % g;
    const y1 = (y0 + 1) % g;
    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = gridArr[y0 * g + x0];
    const b = gridArr[y0 * g + x1];
    const c = gridArr[y1 * g + x0];
    const d = gridArr[y1 * g + x1];
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
  };

  const gMacro = makeTileGrid(16);
  const gMid = makeTileGrid(64);
  const gFine = makeTileGrid(128);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = sampleBilinear(gMacro, 16, u, v);
      const mid = sampleBilinear(gMid, 64, u, v);
      const fine = sampleBilinear(gFine, 128, u, v);
      const grit = rand();
      // Multi-scale aggregate heightfield combining mid-frequency tarmac undulation & fine stone flecks
      const h = Math.max(0, Math.min(1, macro * 0.24 + mid * 0.34 + fine * 0.24 + grit * 0.18));
      height[y * size + x] = h;
    }
  }

  for (let y = 0; y < size; y++) {
    const yUp = (y - 1 + size) % size;
    const yDn = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xL = (x - 1 + size) % size;
      const xR = (x + 1) % size;
      const h = height[y * size + x];
      const hL = height[y * size + xL];
      const hR = height[y * size + xR];
      const hU = height[yUp * size + x];
      const hD = height[yDn * size + x];

      const nx = Math.max(-1, Math.min(1, (hL - hR) * 3.6));
      const ny = Math.max(-1, Math.min(1, (hU - hD) * 3.6));
      const rough = Math.max(0, Math.min(1, 0.20 + h * 0.68));
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(h * 255);
      data[idx + 1] = Math.round(rough * 255);
      data[idx + 2] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 3] = Math.round((ny * 0.5 + 0.5) * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Injects world-space micro-grain aggregate albedo, roughness variation, and tangent normal perturbation
 * into real-world circuit asphalt materials so tarmac looks razor-sharp at 1:1 physical scale everywhere.
 */
function attachWorldSpaceAsphaltDetail(
  mat: THREE.MeshStandardMaterial,
  detailTex: THREE.DataTexture,
): void {
  mat.customProgramCacheKey = () => 'glb-asphalt-detail';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAsphDetail = { value: detailTex };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vAsphaltWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vAsphaltWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uAsphDetail;
varying vec3 vAsphaltWorldPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec4 asphFine = texture2D(uAsphDetail, vAsphaltWorldPos.xz * 0.34);
vec4 asphMid = texture2D(uAsphDetail, mat2(0.76, -0.65, 0.65, 0.76) * (vAsphaltWorldPos.xz * 0.095));
float asphMacro = texture2D(uAsphDetail, vAsphaltWorldPos.xz * 0.042).r;
vec2 asphPatchUv = mat2(0.80, -0.60, 0.60, 0.80) * (vAsphaltWorldPos.xz * 0.015);
float asphPatch = texture2D(uAsphDetail, asphPatchUv).r;
float asphTar = texture2D(uAsphDetail, mat2(0.62, 0.78, -0.78, 0.62) * (vAsphaltWorldPos.xz * 0.036)).g;
float asphGrain = mix(asphFine.r, asphMid.r, 0.38);
asphGrain = mix(asphGrain, asphMacro, 0.22);
vec3 asphTone = mix(vec3(0.93, 0.95, 0.99), vec3(1.04, 1.01, 0.96), asphPatch);
float asphWear = mix(0.92, 1.06, asphTar);
diffuseColor.rgb *= mix(0.74, 1.10, asphGrain) * asphTone * asphWear;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + (asphFine.g - 0.5) * 0.34 + (asphMid.g - 0.5) * 0.22 - (1.0 - asphMacro) * 0.10 + (asphPatch - 0.5) * 0.16 - (0.5 - asphTar) * 0.08, 0.32, 0.92);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
vec2 asphN = (asphFine.ba * 2.0 - 1.0) * 0.40 + (asphMid.ba * 2.0 - 1.0) * 0.13;
normal = normalize(normal + (viewMatrix * vec4(asphN.x, 0.0, asphN.y, 0.0)).xyz);
float asphNdotV = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
float asphGraze = pow(1.0 - asphNdotV, 3.0);
roughnessFactor = clamp(roughnessFactor - asphGraze * (0.22 + 0.10 * asphTar), 0.28, 0.92);
metalnessFactor = clamp(metalnessFactor + asphGraze * 0.065 * (0.52 + 0.48 * asphTar), 0.0, 0.26);`,
      );
  };
  mat.needsUpdate = true;
}

/**
 * Adds lightweight world-space weathered concrete grain, subtle tire-scuff darkening,
 * roughness variation, and micro-relief to curb & track-edge materials using one shared shader key.
 */
function attachWorldSpaceCurbDetail(
  mat: THREE.MeshStandardMaterial,
  detailTex: THREE.DataTexture,
): void {
  mat.customProgramCacheKey = () => 'glb-curb-detail';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCurbDetail = { value: detailTex };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vCurbWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vCurbWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uCurbDetail;
varying vec3 vCurbWorldPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec4 curbFine = texture2D(uCurbDetail, vCurbWorldPos.xz * 0.48);
vec4 curbMid = texture2D(uCurbDetail, mat2(0.75, -0.66, 0.66, 0.75) * (vCurbWorldPos.xz * 0.13));
float curbWeath = mix(0.84, 1.07, curbFine.r) * mix(0.88, 1.04, curbMid.r);
diffuseColor.rgb *= curbWeath;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + (curbFine.g - 0.5) * 0.30 + (curbMid.g - 0.5) * 0.16, 0.36, 0.94);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
vec2 curbN = (curbFine.ba * 2.0 - 1.0) * 0.32 + (curbMid.ba * 2.0 - 1.0) * 0.16;
normal = normalize(normal + (viewMatrix * vec4(curbN.x, 0.0, curbN.y, 0.0)).xyz);
float curbNdotV = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
float curbGraze = pow(1.0 - curbNdotV, 2.8);
roughnessFactor = clamp(roughnessFactor - curbGraze * 0.24, 0.26, 0.94);`,
      );
  };
  mat.needsUpdate = true;
}

/**
 * Prevents crushed pure-black texels on dark architectural cladding (e.g. Silverstone Hilton lower facade)
 * from collapsing to #000000 while keeping bright/red upper bands untouched across all times of day.
 */
function attachArchitecturalCladdingLift(
  mat: THREE.MeshStandardMaterial,
  noiseTex: THREE.DataTexture,
): void {
  mat.customProgramCacheKey = () => 'glb-cladding-lift';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCladNoise = { value: noiseTex };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vCladWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vCladWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uCladNoise;
varying vec3 vCladWorldPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float cladVar = texture2D(uCladNoise, vec2((vCladWorldPos.x + vCladWorldPos.z) * 0.07, vCladWorldPos.y * 0.18)).r;
vec3 cladFloor = vec3(0.056, 0.062, 0.072) * mix(0.88, 1.14, cladVar);
diffuseColor.rgb = max(diffuseColor.rgb, cladFloor);`,
      );
  };
  mat.needsUpdate = true;
}

/**
 * Adds lightweight world-space pebble grain modulation onto matte gravel runoffs
 * using one shared shader key (reuses asphaltDetailTex, zero extra draw calls).
 */
function attachWorldSpaceGravelDetail(
  mat: THREE.MeshLambertMaterial,
  detailTex: THREE.DataTexture,
): void {
  mat.customProgramCacheKey = () => 'glb-gravel-detail';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGravelDetail = { value: detailTex };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGravelWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vGravelWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uGravelDetail;
varying vec3 vGravelWorldPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float grvFine = texture2D(uGravelDetail, vGravelWorldPos.xz * 0.65).r;
float grvMacro = texture2D(uGravelDetail, mat2(0.82, -0.57, 0.57, 0.82) * (vGravelWorldPos.xz * 0.045)).g;
diffuseColor.rgb *= mix(0.78, 1.14, grvFine) * mix(0.90, 1.08, grvMacro);`,
      );
  };
  mat.needsUpdate = true;
}

/**
 * Generates a lightweight 512×512 seamless packed world-space grass detail texture:
 * R = fine grass blade / turf clump contrast (0..1)
 * G = broad meadow / dry-straw warmth variation (0..1)
 * B = turf micro-normal dX (0..1, 0.5 neutral)
 * A = turf micro-normal dZ (0..1, 0.5 neutral)
 */
function createGrassMicroDetailTexture(maxAnisotropy: number): THREE.DataTexture {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
  const heightField = new Float32Array(size * size);
  let seed = 88123;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const makeGrid = (g: number) => {
    const arr = new Float32Array(g * g);
    for (let i = 0; i < arr.length; i++) arr[i] = rand();
    return arr;
  };
  const sample = (arr: Float32Array, g: number, u: number, v: number) => {
    const fx = u * g;
    const fy = v * g;
    const x0 = Math.floor(fx) % g;
    const y0 = Math.floor(fy) % g;
    const x1 = (x0 + 1) % g;
    const y1 = (y0 + 1) % g;
    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    return (
      (arr[y0 * g + x0] * (1 - sx) + arr[y0 * g + x1] * sx) * (1 - sy) +
      (arr[y1 * g + x0] * (1 - sx) + arr[y1 * g + x1] * sx) * sy
    );
  };

  const gMacro = makeGrid(12);
  const gMid = makeGrid(44);
  const gFine = makeGrid(128);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = sample(gMacro, 12, u, v);
      const mid = sample(gMid, 44, u, v);
      const fine = sample(gFine, 128, u, v);
      const blade = rand();
      const idx = (y * size + x) * 4;
      const bladeVal = Math.max(0, Math.min(1, mid * 0.24 + fine * 0.42 + blade * 0.34));
      const patchVal = Math.max(0, Math.min(1, macro * 0.62 + mid * 0.38));
      heightField[y * size + x] = fine * 0.55 + mid * 0.25 + blade * 0.20;
      data[idx] = Math.round(bladeVal * 255);
      data[idx + 1] = Math.round(patchVal * 255);
    }
  }

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (heightField[y * size + xp] - heightField[y * size + xm]) * 1.45;
      const dz = (heightField[yp * size + x] - heightField[ym * size + x]) * 1.45;
      const idx = (y * size + x) * 4;
      data[idx + 2] = Math.round(Math.max(0, Math.min(1, 0.5 + dx)) * 255);
      data[idx + 3] = Math.round(Math.max(0, Math.min(1, 0.5 + dz)) * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Injects world-space anti-tiling multi-scale grass blade contrast, dry-straw meadow variation,
 * subtle mowing-stripe organic breakup, matte roughness clamping, and distance-faded micro-normal
 * turf relief onto trackside grass & embankment materials using one shared shader program key.
 */
function attachWorldSpaceGrassDetail(
  mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial,
  grassTex: THREE.DataTexture,
): void {
  const isPbr = (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial === true;
  mat.customProgramCacheKey = () => (isPbr ? 'glb-grass-pbr-detail' : 'glb-grass-detail');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrassDetail = { value: grassTex };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGrassWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vGrassWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    let frag = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uGrassDetail;
varying vec3 vGrassWorldPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec4 gFineA = texture2D(uGrassDetail, vGrassWorldPos.xz * 0.34);
vec2 gMidUv = mat2(0.866, -0.500, 0.500, 0.866) * (vGrassWorldPos.xz * 0.125);
vec4 gFineB = texture2D(uGrassDetail, gMidUv);
vec2 gMacroUv = mat2(0.80, -0.60, 0.60, 0.80) * (vGrassWorldPos.xz * 0.028);
vec2 gMacro = texture2D(uGrassDetail, gMacroUv).rg;
float gMeadow = texture2D(uGrassDetail, vGrassWorldPos.xz * 0.0085).g;
float gDist = distance(cameraPosition, vGrassWorldPos);
float gNearFade = smoothstep(140.0, 12.0, gDist);
float gBlade = mix(0.5, gFineA.r * 0.62 + gFineB.r * 0.38, 0.45 + 0.55 * gNearFade);
float gDry = smoothstep(0.42, 0.86, gMacro.g * 0.68 + gFineB.g * 0.32);
float gMow = 1.0 + sin(dot(vGrassWorldPos.xz, vec2(0.76, 0.65)) * 0.46) * (0.026 * (1.0 - gDry * 0.6) * gNearFade);
float gAo = mix(0.82, 1.09, gFineA.r * 0.45 + gFineB.g * 0.35 + gMacro.r * 0.20);
vec3 gTint = mix(vec3(0.90, 1.03, 0.86), vec3(1.10, 1.01, 0.80), gDry * 0.58);
vec3 gMeadowTint = mix(vec3(0.91, 0.98, 0.88), vec3(1.06, 1.02, 0.87), gMeadow);
diffuseColor.rgb *= mix(0.84, 1.15, gBlade) * gAo * gMow * gTint * gMeadowTint;`,
      );

    if (isPbr) {
      frag = frag
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + (0.5 - gBlade) * 0.08 + gDry * 0.05, 0.88, 0.99);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
float gNormFade = smoothstep(85.0, 8.0, gDist);
vec2 gN = (gFineA.ba * 2.0 - 1.0) * 0.65 + (gFineB.ba * 2.0 - 1.0) * 0.35;
normal = normalize(normal + (viewMatrix * vec4(gN.x, 0.0, gN.y, 0.0)).xyz * (0.28 * gNormFade));`,
        );
    }
    shader.fragmentShader = frag;
  };
  mat.needsUpdate = true;
}

/**
 * Injects subtle world-space vertical + horizontal weathering and gentle warm/cool concrete shift
 * onto opaque architectural MeshLambertMaterials (grandstands, pit buildings, walls) using a single
 * shared shader program key so zero extra draw calls or shader permutations are incurred.
 */
function attachWorldSpaceArchDetail(
  mat: THREE.MeshLambertMaterial,
  noiseTex: THREE.DataTexture,
): void {
  mat.customProgramCacheKey = () => 'glb-arch-detail';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uArchNoise = { value: noiseTex };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vArchWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vArchWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uArchNoise;
varying vec3 vArchWorldPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float archH = texture2D(uArchNoise, vec2(vArchWorldPos.x + vArchWorldPos.z, vArchWorldPos.y * 0.6) * 0.045).r;
float archV = texture2D(uArchNoise, vec2((vArchWorldPos.x - vArchWorldPos.z) * 0.025, vArchWorldPos.y * 0.14)).g;
float archWeather = mix(archH, archV, 0.45);
vec3 archShift = mix(vec3(0.95, 0.96, 1.00), vec3(1.03, 1.01, 0.97), archV);
diffuseColor.rgb *= mix(0.92, 1.08, archWeather) * archShift;`,
      );
  };
  mat.needsUpdate = true;
}

const NIGHT_GRASS_TINT = new THREE.Color(0.52, 0.54, 0.56);
const HUNGARORING_DAY_GRASS_TINT = new THREE.Color(0.95, 0.98, 0.93);
const HUNGARORING_SUNSET_GRASS_TINT = new THREE.Color(1.00, 0.94, 0.86);

export interface WallCollisionGrid {
  addSegment(
    pAx: number,
    pAz: number,
    pBx: number,
    pBz: number,
    slabLo: number,
    slabHi: number,
    isBlocked?: (sx: number, sz: number, nx: number, nz: number) => boolean,
  ): boolean;
  resolveCorner(
    x: number,
    z: number,
    refCarX: number,
    refCarZ: number,
    refCarY: number,
  ): OpenWorldCornerHit | null;
  raycast(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number,
  ): OpenWorldWallRayHit | null;
  getSegmentCount(): number;
  clearDedup(): void;
  clear(): void;
}

export function createWallCollisionGrid(): WallCollisionGrid {
  const wallSegs: WallSeg[] = [];
  const wallGrid = new Map<number, number[]>();
  const wallDedup = new Set<string>();

  return {
    addSegment(pAx, pAz, pBx, pBz, slabLo, slabHi, isBlocked) {
      if (
        !Number.isFinite(pAx) ||
        !Number.isFinite(pAz) ||
        !Number.isFinite(pBx) ||
        !Number.isFinite(pBz) ||
        !Number.isFinite(slabLo) ||
        !Number.isFinite(slabHi)
      ) {
        return false;
      }

      const dx = pBx - pAx;
      const dz = pBz - pAz;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.20 || segLen > 40) return false;

      const nx = -dz / segLen;
      const nz = dx / segLen;

      if (isBlocked) {
        const samples = Math.max(2, Math.ceil(segLen / 2.5));
        for (let si = 0; si <= samples; si++) {
          const f = si / samples;
          if (isBlocked(pAx + dx * f, pAz + dz * f, nx, nz)) {
            return false;
          }
        }
      }

      // Canonicalize endpoint order and deduplicate double-sided / stacked triangles
      let qax = Math.round(pAx * 4);
      let qaz = Math.round(pAz * 4);
      let qbx = Math.round(pBx * 4);
      let qbz = Math.round(pBz * 4);
      if (qax > qbx || (qax === qbx && qaz > qbz)) {
        const tx = qax;
        const tz = qaz;
        qax = qbx;
        qaz = qbz;
        qbx = tx;
        qbz = tz;
      }
      const dKey = `${qax},${qaz},${qbx},${qbz},${Math.round(slabLo)}`;
      if (wallDedup.has(dKey)) return false;
      wallDedup.add(dKey);

      const si = wallSegs.length;
      wallSegs.push({
        ax: pAx,
        az: pAz,
        bx: pBx,
        bz: pBz,
        nx,
        nz,
        minY: slabLo,
        maxY: slabHi,
      });

      const gx0 = Math.floor((Math.min(pAx, pBx) - WALL_RADIUS) / WALL_CELL_SIZE);
      const gx1 = Math.floor((Math.max(pAx, pBx) + WALL_RADIUS) / WALL_CELL_SIZE);
      const gz0 = Math.floor((Math.min(pAz, pBz) - WALL_RADIUS) / WALL_CELL_SIZE);
      const gz1 = Math.floor((Math.max(pAz, pBz) + WALL_RADIUS) / WALL_CELL_SIZE);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const k = cellKey(gx, gz);
          let arr = wallGrid.get(k);
          if (!arr) {
            arr = [];
            wallGrid.set(k, arr);
          }
          arr.push(si);
        }
      }
      return true;
    },

    resolveCorner(x, z, refCarX, refCarZ, refCarY) {
      if (wallSegs.length === 0) return null;
      const gx = Math.floor(x / WALL_CELL_SIZE);
      const gz = Math.floor(z / WALL_CELL_SIZE);
      const bucket = wallGrid.get(cellKey(gx, gz));
      if (!bucket) return null;

      let bestHit: OpenWorldCornerHit | null = null;
      let bestPen = 0;
      const bandLo = refCarY + 0.45;
      const bandHi = refCarY + 1.45;

      for (let i = 0; i < bucket.length; i++) {
        const seg = wallSegs[bucket[i]];
        // Ignore overhead gantries/bridges and underground terrain walls
        if (seg.minY > bandHi || seg.maxY < bandLo) continue;

        const sdx = seg.bx - seg.ax;
        const sdz = seg.bz - seg.az;
        const lenSq = sdx * sdx + sdz * sdz;
        if (lenSq < 1e-6) continue;
        let t = ((x - seg.ax) * sdx + (z - seg.az) * sdz) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const qx = seg.ax + sdx * t;
        const qz = seg.az + sdz * t;
        const dist = Math.hypot(x - qx, z - qz);
        const crossedThrough = segmentsIntersect2D(
          refCarX,
          refCarZ,
          x,
          z,
          seg.ax,
          seg.az,
          seg.bx,
          seg.bz,
        );

        if (dist < WALL_RADIUS || crossedThrough) {
          const pen = crossedThrough ? WALL_RADIUS + dist : WALL_RADIUS - dist;
          if (pen > bestPen) {
            // Orient normal strictly toward the side the car center came from (never pulls into a wall)
            let nx = seg.nx;
            let nz = seg.nz;
            if ((refCarX - qx) * nx + (refCarZ - qz) * nz < 0) {
              nx = -nx;
              nz = -nz;
            }
            bestPen = pen;
            bestHit = { pen, nx, nz };
          }
        }
      }
      return bestHit;
    },

    raycast(ox, oy, oz, dx, dz, maxDist) {
      if (wallSegs.length === 0) return null;
      const ex = ox + dx * maxDist;
      const ez = oz + dz * maxDist;
      const gx0 = Math.floor(Math.min(ox, ex) / WALL_CELL_SIZE);
      const gx1 = Math.floor(Math.max(ox, ex) / WALL_CELL_SIZE);
      const gz0 = Math.floor(Math.min(oz, ez) / WALL_CELL_SIZE);
      const gz1 = Math.floor(Math.max(oz, ez) / WALL_CELL_SIZE);
      const bandLo = oy - 0.20;
      const bandHi = oy + 0.85;

      let bestT = maxDist + 1;
      let bestHitX = 0;
      let bestHitZ = 0;
      let bestNx = 0;
      let bestNz = 0;

      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const bucket = wallGrid.get(cellKey(gx, gz));
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const seg = wallSegs[bucket[i]];
            if (seg.minY > bandHi || seg.maxY < bandLo) continue;

            const sx = seg.bx - seg.ax;
            const sz = seg.bz - seg.az;
            const denom = dx * sz - dz * sx;
            if (Math.abs(denom) < 1e-6) continue;
            const qpx = seg.ax - ox;
            const qpz = seg.az - oz;
            const t = (qpx * sz - qpz * sx) / denom;
            if (t < 0 || t > maxDist || t >= bestT) continue;
            const u = (qpx * dz - qpz * dx) / denom;
            if (u < 0 || u > 1) continue;

            const hx = ox + dx * t;
            const hz = oz + dz * t;
            let nx = seg.nx;
            let nz = seg.nz;
            if ((ox - hx) * nx + (oz - hz) * nz < 0) {
              nx = -nx;
              nz = -nz;
            }
            bestT = t;
            bestHitX = hx;
            bestHitZ = hz;
            bestNx = nx;
            bestNz = nz;
          }
        }
      }

      return bestT <= maxDist
        ? { dist: bestT, hitX: bestHitX, hitZ: bestHitZ, nx: bestNx, nz: bestNz }
        : null;
    },

    getSegmentCount: () => wallSegs.length,
    clearDedup: () => wallDedup.clear(),
    clear: () => {
      wallSegs.length = 0;
      wallGrid.clear();
      wallDedup.clear();
    },
  };
}

/**
 * Loads a real 1:1 GLB racing circuit (`hungaroring` or `spa`) with an O(1)
 * 20 m × 20 m 2D spatial triangle grid for sub-0.005 ms ground elevation sampling at 120 Hz.
 */
export function createGlbCircuitWorld(
  circuitId: GlbCircuitId,
  maxAnisotropy: number,
  onReady?: (spawn: GlbCircuitSpawnPoint) => void,
  onError?: (err: unknown) => void,
): GlbCircuitWorldHandle {
  const cfg = GLB_CIRCUIT_CONFIGS[circuitId];
  const group = new THREE.Group();
  group.name = `glb-circuit-${circuitId}`;

  let disposed = false;
  let ready = false;
  let loadedRoot: THREE.Object3D | null = null;
  let extraPropsHandle: { setTimeOfDay: (mode: TimeOfDayMode) => void; dispose: () => void } | null = null;
  let currentMode: TimeOfDayMode = 'afternoon';
  let spawnPoint: GlbCircuitSpawnPoint = { ...cfg.spawnSeed };
  let worldBounds = { minX: -1200, maxX: 1200, minZ: -1200, maxZ: 1200 };
  let minimapSnapshot: GlbCircuitMinimapSnapshot | null = null;

  const roadMats: THREE.MeshStandardMaterial[] = [];
  const rubberGrooveMats: THREE.MeshStandardMaterial[] = [];
  const guardrailMats: THREE.MeshStandardMaterial[] = [];
  const foliageMats: THREE.MeshLambertMaterial[] = [];
  const grassMats: Array<{
    mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
    origColor: THREE.Color;
  }> = [];
  const buildingWindowMats: Array<THREE.MeshLambertMaterial | THREE.MeshStandardMaterial> = [];
  const floodlightMats: THREE.MeshLambertMaterial[] = [];
  const signalLightMats: Array<{
    mat: THREE.MeshLambertMaterial;
    colorHex: number;
    day: number;
    overcast: number;
    golden: number;
    night: number;
  }> = [];
  const displayMats: THREE.MeshLambertMaterial[] = [];
  const nightLightAnchors: Array<[number, number, number]> = [];
  const asphaltDetailTex = createAsphaltMicroDetailTexture(maxAnisotropy);
  const grassDetailTex = createGrassMicroDetailTexture(maxAnisotropy);
  const tris: GroundTri[] = [];
  const grid = new Map<number, number[]>();
  const wallIndex = createWallCollisionGrid();
  const corridorPts = GLB_CIRCUIT_CONTROL_POINTS[circuitId];
  const CORRIDOR_CELL = 16;
  const corridorGrid = new Map<number, number[]>();
  const startGridPts: Array<[number, number]> = [];
  for (let i = 0; i < corridorPts.length; i++) {
    const a = corridorPts[i];
    const b = corridorPts[(i + 1) % corridorPts.length];
    const gx0 = Math.floor((Math.min(a.x, b.x) - 5.0) / CORRIDOR_CELL);
    const gx1 = Math.floor((Math.max(a.x, b.x) + 5.0) / CORRIDOR_CELL);
    const gz0 = Math.floor((Math.min(a.z, b.z) - 5.0) / CORRIDOR_CELL);
    const gz1 = Math.floor((Math.max(a.z, b.z) + 5.0) / CORRIDOR_CELL);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const k = cellKey(gx, gz);
        let arr = corridorGrid.get(k);
        if (!arr) {
          arr = [];
          corridorGrid.set(k, arr);
        }
        arr.push(i);
      }
    }
  }
  // Protect start grid zone (~40m behind start anchor to ~20m ahead)
  for (let i = corridorPts.length - 3; i <= corridorPts.length + 1; i++) {
    const p = corridorPts[(i + corridorPts.length) % corridorPts.length];
    startGridPts.push([p.x, p.z]);
  }

  function isInsideDrivableCorridor(x: number, z: number): boolean {
    const startPadSq = 5.8 * 5.8;
    for (let i = 0; i < startGridPts.length; i++) {
      const dx = x - startGridPts[i][0];
      const dz = z - startGridPts[i][1];
      if (dx * dx + dz * dz < startPadSq) return true;
    }
    const bucket = corridorGrid.get(
      cellKey(Math.floor(x / CORRIDOR_CELL), Math.floor(z / CORRIDOR_CELL)),
    );
    if (!bucket) return false;
    const minDistSq = 5.2 * 5.2;
    const n = corridorPts.length;
    for (let bi = 0; bi < bucket.length; bi++) {
      const idx = bucket[bi];
      const a = corridorPts[idx];
      const b = corridorPts[(idx + 1) % n];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abLenSq = abx * abx + abz * abz;
      if (abLenSq < 1e-6) continue;
      let t = ((x - a.x) * abx + (z - a.z) * abz) / abLenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const dx = x - px;
      const dz = z - pz;
      if (dx * dx + dz * dz < minDistSq) return true;
    }
    return false;
  }

  let hasGroundHit = false;
  let lastGroundY = cfg.spawnSeed.y;
  let minTrackY = cfg.spawnSeed.y;
  let lastCarX = cfg.spawnSeed.x;
  let lastCarZ = cfg.spawnSeed.z;

  function applyTimeOfDay(mode: TimeOfDayMode): void {
    currentMode = mode;
    const rough =
      mode === 'night' ? 0.48 : mode === 'overcast' ? 0.62 : mode === 'golden' ? 0.62 : 0.68;
    const envInt =
      mode === 'night' ? 1.24 : mode === 'overcast' ? 1.02 : mode === 'golden' ? 1.02 : 0.92;
    const metal = mode === 'night' ? 0.14 : mode === 'overcast' ? 0.06 : mode === 'golden' ? 0.07 : 0.05;
    for (const m of roadMats) {
      if (!m.roughnessMap) m.roughness = rough;
      m.metalness = metal;
      m.envMapIntensity = envInt;
    }
    const grooveRough =
      mode === 'night' ? 0.28 : mode === 'golden' ? 0.32 : mode === 'overcast' ? 0.38 : 0.42;
    const grooveMetal =
      mode === 'night' ? 0.16 : mode === 'golden' ? 0.12 : mode === 'overcast' ? 0.08 : 0.07;
    const grooveEnv =
      mode === 'night' ? 1.48 : mode === 'golden' ? 1.32 : mode === 'overcast' ? 1.12 : 1.06;
    for (const gm of rubberGrooveMats) {
      if (!gm.roughnessMap) gm.roughness = grooveRough;
      gm.metalness = grooveMetal;
      gm.envMapIntensity = grooveEnv;
    }
    const railEnv =
      mode === 'night' ? 0.72 : mode === 'golden' ? 1.02 : mode === 'overcast' ? 0.88 : 0.86;
    for (const rm of guardrailMats) {
      rm.envMapIntensity = railEnv;
    }
    // Natural, desaturated olive/pine tones so Spa/Hungaroring/Imola forests look grounded instead of neon green
    for (const fm of foliageMats) {
      if (mode === 'afternoon') {
        fm.color.setRGB(0.96, 0.98, 0.90);
        fm.emissive.setRGB(0, 0, 0);
      } else if (mode === 'golden') {
        fm.color.setRGB(0.98, 0.88, 0.76);
        fm.emissive.setRGB(0, 0, 0);
      } else if (mode === 'overcast') {
        fm.color.setRGB(0.84, 0.88, 0.85);
        fm.emissive.setRGB(0, 0, 0);
      } else {
        fm.color.setRGB(0.46, 0.50, 0.54);
        fm.emissive.setRGB(0, 0, 0);
      }
    }
    // Mute trackside grass at night so headlight beams never turn runoff edges neon green,
    // and keep PBR grass envMapIntensity low & matte across all times of day
    const grassEnv =
      mode === 'night' ? 0.18 : mode === 'golden' ? 0.36 : mode === 'overcast' ? 0.28 : 0.32;
    for (const gm of grassMats) {
      if ((gm.mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        (gm.mat as THREE.MeshStandardMaterial).envMapIntensity = grassEnv;
      }
      if (mode === 'night') {
        gm.mat.color.copy(gm.origColor).multiply(NIGHT_GRASS_TINT);
      } else if (circuitId === 'hungaroring' && mode === 'afternoon') {
        gm.mat.color.copy(gm.origColor).multiply(HUNGARORING_DAY_GRASS_TINT);
      } else if (circuitId === 'hungaroring' && mode === 'golden') {
        gm.mat.color.copy(gm.origColor).multiply(HUNGARORING_SUNSET_GRASS_TINT);
      } else {
        gm.mat.color.copy(gm.origColor);
      }
    }
    // Subtle warm interior glow in pit buildings / race control windows (Imola #T-003 parity across all circuits)
    const winEm =
      mode === 'night'
        ? circuitId === 'imola'
          ? 0.42
          : circuitId === 'silverstone'
            ? 0.40
            : circuitId === 'hungaroring'
              ? 0.38
              : 0.34
        : mode === 'golden'
          ? circuitId === 'imola'
            ? 0.12
            : circuitId === 'hungaroring'
              ? 0.12
              : circuitId === 'silverstone'
                ? 0.11
                : 0.10
          : mode === 'overcast'
            ? circuitId === 'imola'
              ? 0.06
              : 0.05
            : 0.0;
    for (const wm of buildingWindowMats) {
      wm.emissive.setHex(0xffcf87);
      wm.emissiveIntensity = winEm;
    }
    // Crisp cool-white floodlight heads
    const flEm = mode === 'night' ? 1.6 : mode === 'golden' ? 0.40 : 0.0;
    for (const fm of floodlightMats) {
      fm.emissive.setHex(0xdcecff);
      fm.emissiveIntensity = flEm;
    }
    // Preserve authentic FIA red/green gantry & pit signal LEDs (never overwritten with floodlight cool-white)
    for (const sm of signalLightMats) {
      sm.mat.emissive.setHex(sm.colorHex);
      sm.mat.emissiveIntensity =
        mode === 'night'
          ? sm.night
          : mode === 'golden'
            ? sm.golden
            : mode === 'overcast'
              ? sm.overcast
              : sm.day;
    }
    // Self-lit FIA timing boards calibrated below bloom threshold so LED digits remain crisp
    const dispEm =
      mode === 'night' ? 1.15 : mode === 'golden' ? 0.85 : mode === 'overcast' ? 0.60 : 0.45;
    for (const dm of displayMats) {
      dm.emissive.setHex(0xffffff);
      dm.emissiveIntensity = dispEm;
    }
    extraPropsHandle?.setTimeOfDay(mode);
  }

  function registerGroundMesh(
    mesh: THREE.Mesh,
    surface: SurfaceType,
    minAbsNy?: number,
    isMainRoad = false,
  ): void {
    const geo = mesh.geometry;
    if (!geo) return;
    const pos = geo.getAttribute('position');
    if (!pos) return;
    const idx = geo.index;
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    const mw = mesh.matrixWorld;
    const priority = SURFACE_PRIORITY[surface];
    // Include sloped curb & concrete drainage gutter faces (|ny| > 0.30); slopes are clamped to 0.12 and smoothed onto asphalt
    const nyThreshold = minAbsNy ?? 0.30;

    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const n = new THREE.Vector3();

    for (let t = 0; t < triCount; t++) {
      const a = idx ? idx.getX(t * 3) : t * 3;
      const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

      v0.fromBufferAttribute(pos, a).applyMatrix4(mw);
      v1.fromBufferAttribute(pos, b).applyMatrix4(mw);
      v2.fromBufferAttribute(pos, c).applyMatrix4(mw);

      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      n.crossVectors(e1, e2);
      const nLen = n.length();
      if (nLen < 1e-5) continue;
      const ny = n.y / nLen;
      if (Math.abs(ny) <= nyThreshold) continue;
      const sign = ny >= 0 ? 1 : -1;
      const upY = (n.y * sign) / nLen;
      const maxSlope = surface === 'curb' ? 0.12 : 0.6;
      const slopeX = (-(n.x * sign) / nLen) / upY;
      const slopeZ = (-(n.z * sign) / nLen) / upY;

      const minX = Math.min(v0.x, v1.x, v2.x);
      const maxX = Math.max(v0.x, v1.x, v2.x);
      const minZ = Math.min(v0.z, v1.z, v2.z);
      const maxZ = Math.max(v0.z, v1.z, v2.z);
      if (surface === 'asphalt' || surface === 'curb') {
        const triLoY = Math.min(v0.y, v1.y, v2.y);
        if (triLoY < minTrackY) minTrackY = triLoY;
      }

      const ti = tris.length;
      tris.push({
        ax: v0.x,
        ay: v0.y,
        az: v0.z,
        bx: v1.x,
        by: v1.y,
        bz: v1.z,
        cx: v2.x,
        cy: v2.y,
        cz: v2.z,
        minX,
        maxX,
        minZ,
        maxZ,
        slopeX: Math.max(-maxSlope, Math.min(maxSlope, slopeX)),
        slopeZ: Math.max(-maxSlope, Math.min(maxSlope, slopeZ)),
        surface,
        priority,
        isMainRoad,
      });

      const gx0 = Math.floor(minX / CELL_SIZE);
      const gx1 = Math.floor(maxX / CELL_SIZE);
      const gz0 = Math.floor(minZ / CELL_SIZE);
      const gz1 = Math.floor(maxZ / CELL_SIZE);
      // Never drop asphalt or curb triangles; raise cap for non-road terrain triangles
      if (surface !== 'asphalt' && surface !== 'curb' && (gx1 - gx0 + 1) * (gz1 - gz0 + 1) > 3000) continue;
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const k = cellKey(gx, gz);
          let arr = grid.get(k);
          if (!arr) {
            arr = [];
            grid.set(k, arr);
          }
          arr.push(ti);
        }
      }
    }
  }

  /** Queries closest drivable ground hit near a target Y range (used for exact barrier slab clipping). */
  function queryGroundNear(
    x: number,
    z: number,
    loRef: number,
    hiRef: number,
  ): { y: number; surface: SurfaceType } | null {
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    const bucket = grid.get(cellKey(cx, cz));
    if (!bucket || bucket.length === 0) return null;

    let best: { y: number; surface: SurfaceType; priority: number } | null = null;
    for (let i = 0; i < bucket.length; i++) {
      const t = tris[bucket[i]];
      if (x < t.minX || x > t.maxX || z < t.minZ || z > t.maxZ) continue;
      const denom = (t.bz - t.cz) * (t.ax - t.cx) + (t.cx - t.bx) * (t.az - t.cz);
      if (Math.abs(denom) < 1e-6) continue;
      const w1 = ((t.bz - t.cz) * (x - t.cx) + (t.cx - t.bx) * (z - t.cz)) / denom;
      if (w1 < -0.002) continue;
      const w2 = ((t.cz - t.az) * (x - t.cx) + (t.ax - t.cx) * (z - t.cz)) / denom;
      if (w2 < -0.002) continue;
      const w3 = 1 - w1 - w2;
      if (w3 < -0.002) continue;
      const y = w1 * t.ay + w2 * t.by + w3 * t.cy;
      if (y < loRef || y > hiRef) continue;
      // Pick highest matching surface so barriers near overpasses clip to track level, not tunnels underneath
      if (!best || t.priority > best.priority || (t.priority === best.priority && y > best.y)) {
        best = { y, surface: t.surface, priority: t.priority };
      }
    }
    return best ? { y: best.y, surface: best.surface } : null;
  }

  /** Sutherland-Hodgman 2-plane Y-slab clipper returning polygon points within [yLo, yHi]. */
  function clipTriangleToYSlab(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    yLo: number,
    yHi: number,
  ): Array<[number, number, number]> {
    const clipPlane = (
      poly: Array<[number, number, number]>,
      planeY: number,
      keepAbove: boolean,
    ): Array<[number, number, number]> => {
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
          const t = Math.max(0, Math.min(1, d1 / Math.max(1e-6, d1 - d2)));
          out.push([p1[0] + (p2[0] - p1[0]) * t, planeY, p1[2] + (p2[2] - p1[2]) * t]);
        } else if (!in1 && in2) {
          const t = Math.max(0, Math.min(1, -d1 / Math.max(1e-6, d2 - d1)));
          out.push([p1[0] + (p2[0] - p1[0]) * t, planeY, p1[2] + (p2[2] - p1[2]) * t]);
          out.push(p2);
        }
      }
      return out;
    };

    const initial: Array<[number, number, number]> = [
      [a.x, a.y, a.z],
      [b.x, b.y, b.z],
      [c.x, c.y, c.z],
    ];
    return clipPlane(clipPlane(initial, yLo, true), yHi, false);
  }

  function registerBarrierMesh(mesh: THREE.Mesh): void {
    const geo = mesh.geometry;
    if (!geo) return;
    const pos = geo.getAttribute('position');
    if (!pos) return;
    // Skip very low meshes (curb strips, rumble plates, seam plates) whose total world height < 0.35m
    const meshBox = new THREE.Box3().setFromObject(mesh);
    if (meshBox.max.y - meshBox.min.y < 0.35) return;
    const idx = geo.index;
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    const mw = mesh.matrixWorld;

    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const n = new THREE.Vector3();

    for (let t = 0; t < triCount; t++) {
      const a = idx ? idx.getX(t * 3) : t * 3;
      const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

      v0.fromBufferAttribute(pos, a).applyMatrix4(mw);
      v1.fromBufferAttribute(pos, b).applyMatrix4(mw);
      v2.fromBufferAttribute(pos, c).applyMatrix4(mw);

      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      n.crossVectors(e1, e2);
      const nLen = n.length();
      if (nLen < 1e-4) continue;
      // Keep only true steep wall/barrier/tire-stack/fence faces (|normal.y| < 0.45)
      if (Math.abs(n.y) / nLen >= 0.45) continue;

      const triMinY = Math.min(v0.y, v1.y, v2.y);
      const triMaxY = Math.max(v0.y, v1.y, v2.y);
      if (triMaxY - triMinY < 0.35) continue;

      const mx = (v0.x + v1.x + v2.x) / 3;
      const mz = (v0.z + v1.z + v2.z) / 3;
      const localGround = queryGroundNear(mx, mz, triMinY - 10, triMaxY + 2);
      const refGroundY = localGround ? localGround.y : triMinY;
      // Strictly ignore low objects (< 0.35m / curb skirts < 0.45m) and overhead gantries/signs/bridges
      if (meshBox.max.y - refGroundY < 0.35) continue;
      if (triMaxY - refGroundY < 0.45 || triMinY > refGroundY + 0.80) continue;
      const slabLo = refGroundY + 0.42;
      const slabHi = refGroundY + 1.45;
      if (triMaxY < slabLo || triMinY > slabHi) continue;

      // Clip the triangle strictly against the car-height horizontal slab so overhead bridge beams never become walls
      const clipped = clipTriangleToYSlab(v0, v1, v2, slabLo, slabHi);
      if (clipped.length < 2) continue;

      let pAx = clipped[0][0];
      let pAz = clipped[0][2];
      let pBx = clipped[1][0];
      let pBz = clipped[1][2];
      let bestLenSq = 0;
      for (let i = 0; i < clipped.length; i++) {
        for (let j = i + 1; j < clipped.length; j++) {
          const dx = clipped[j][0] - clipped[i][0];
          const dz = clipped[j][2] - clipped[i][2];
          const lSq = dx * dx + dz * dz;
          if (lSq > bestLenSq) {
            bestLenSq = lSq;
            pAx = clipped[i][0];
            pAz = clipped[i][2];
            pBx = clipped[j][0];
            pBz = clipped[j][2];
          }
        }
      }

      const segLen = Math.sqrt(bestLenSq);
      if (segLen < 0.20 || segLen > 40) continue;

      // Reject giant stray/proxy triangles spanning over asphalt
      if (segLen > 12.0 && localGround?.surface === 'asphalt') continue;

      // Anti-invisible-wall guard: ignore tall bridge/arch faces spanning across tarmac
      if (segLen > 8.0 && triMaxY - triMinY > 3.2 && localGround?.surface === 'asphalt') {
        const gA = queryGroundNear(pAx, pAz, refGroundY - 3, refGroundY + 3);
        const gB = queryGroundNear(pBx, pBz, refGroundY - 3, refGroundY + 3);
        if (gA?.surface === 'asphalt' && gB?.surface === 'asphalt') continue;
      }

      // Guaranteed clear racing corridor (>= 7.2 m width) & start grid (>= 9 m zone) across all 5 circuits
      // Sample evenly along the segment so long diagonal/bridge triangles cannot cut across the road interior
      wallIndex.addSegment(pAx, pAz, pBx, pBz, slabLo, slabHi, (sx, sz) =>
        isInsideDrivableCorridor(sx, sz),
      );
    }
  }

  function cleanupBuildCaches(): void {
    wallIndex.clearDedup();
    corridorGrid.clear();
    startGridPts.length = 0;
  }

  function registerPropWallSegments(segments: readonly PropWallSegment[]): number {
    if (disposed) return 0;
    let added = 0;
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const loRef = seg.minY - 3.5;
      const hiRef = seg.maxY + 2.0;
      const ok = wallIndex.addSegment(
        seg.ax,
        seg.az,
        seg.bx,
        seg.bz,
        seg.minY,
        seg.maxY,
        (sx, sz, nx, nz) => {
          if (isInsideDrivableCorridor(sx, sz)) return true;
          const gC = queryGroundNear(sx, sz, loRef, hiRef);
          if (gC && (gC.surface === 'asphalt' || gC.surface === 'curb')) return true;
          const gP = queryGroundNear(sx + nx * WALL_RADIUS, sz + nz * WALL_RADIUS, loRef, hiRef);
          if (gP && (gP.surface === 'asphalt' || gP.surface === 'curb')) return true;
          const gN = queryGroundNear(sx - nx * WALL_RADIUS, sz - nz * WALL_RADIUS, loRef, hiRef);
          if (gN && (gN.surface === 'asphalt' || gN.surface === 'curb')) return true;
          return false;
        },
      );
      if (ok) added++;
    }
    return added;
  }

  function queryGround(
    x: number,
    z: number,
    refY: number,
    updateTracker: boolean,
  ): OpenWorldGroundSample | null {
    if (updateTracker) {
      lastCarX = x;
      lastCarZ = z;
    }
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    const bucket = grid.get(cellKey(cx, cz));

    if (!bucket || bucket.length === 0) {
      return null;
    }

    const loY = hasGroundHit ? refY - 2.6 : -Infinity;
    const hiY = hasGroundHit ? refY + 3.8 : Infinity;

    let bestAnchorY = -Infinity;
    let bestAnchorDist = Infinity;
    const hits: Array<{ y: number; slopeX: number; slopeZ: number; surface: SurfaceType; priority: number }> = [];

    for (let i = 0; i < bucket.length; i++) {
      const t = tris[bucket[i]];
      if (x < t.minX || x > t.maxX || z < t.minZ || z > t.maxZ) continue;
      const denom = (t.bz - t.cz) * (t.ax - t.cx) + (t.cx - t.bx) * (t.az - t.cz);
      if (Math.abs(denom) < 1e-6) continue;
      const w1 = ((t.bz - t.cz) * (x - t.cx) + (t.cx - t.bx) * (z - t.cz)) / denom;
      if (w1 < -0.002) continue;
      const w2 = ((t.cz - t.az) * (x - t.cx) + (t.ax - t.cx) * (z - t.cz)) / denom;
      if (w2 < -0.002) continue;
      const w3 = 1 - w1 - w2;
      if (w3 < -0.002) continue;

      const y = w1 * t.ay + w2 * t.by + w3 * t.cy;
      if (y < loY || y > hiY) continue;
      const distY = hasGroundHit ? Math.abs(y - refY) : -y;
      if (distY < bestAnchorDist) {
        bestAnchorDist = distY;
        bestAnchorY = y;
      }
      hits.push({ y, slopeX: t.slopeX, slopeZ: t.slopeZ, surface: t.surface, priority: t.priority });
    }

    if (hits.length === 0) {
      return null;
    }

    // Prefer highest-priority drivable surface (asphalt > curb > gravel > grass) within 0.35 m of the surface closest to refY
    let chosen = hits[0];
    let bestScore = -Infinity;
    let bestAsphalt: typeof hits[0] | null = null;
    let bestCurb: typeof hits[0] | null = null;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      if (Math.abs(h.y - bestAnchorY) <= 0.35) {
        const score = h.priority * 10 - (hasGroundHit ? Math.abs(h.y - refY) : -h.y) * 0.5;
        if (score > bestScore) {
          bestScore = score;
          chosen = h;
        }
        if (Math.abs(h.y - bestAnchorY) <= 0.25) {
          if (h.surface === 'asphalt' && (!bestAsphalt || Math.abs(h.y - bestAnchorY) < Math.abs(bestAsphalt.y - bestAnchorY))) bestAsphalt = h;
          if (h.surface === 'curb' && (!bestCurb || Math.abs(h.y - bestAnchorY) < Math.abs(bestCurb.y - bestAnchorY))) bestCurb = h;
        }
      }
    }

    // Smooth sawtooth curb edges by clamping curb height onto nearby asphalt + max 2.6cm lip and keeping smooth asphalt slope
    let outSurface = chosen.surface;
    let outY = chosen.y;
    let outSlopeX = chosen.slopeX;
    let outSlopeZ = chosen.slopeZ;
    if (bestCurb && bestAsphalt) {
      outSurface = 'curb';
      outY = Math.min(bestCurb.y, bestAsphalt.y + 0.026);
      outSlopeX = bestAsphalt.slopeX;
      outSlopeZ = bestAsphalt.slopeZ;
    }

    if (updateTracker) {
      hasGroundHit = true;
      lastGroundY = outY;
    }
    return {
      surface: outSurface,
      groundY: outY,
      slopeX: outSlopeX,
      slopeZ: outSlopeZ,
    };
  }

  function sampleGround(x: number, z: number, refY?: number): OpenWorldGroundSample {
    const useRefY = typeof refY === 'number' && Number.isFinite(refY) ? refY : lastGroundY;
    const isDefaultCaller = refY === undefined;
    const hit = queryGround(x, z, useRefY, isDefaultCaller);
    if (hit) return hit;
    return { surface: 'asphalt', groundY: useRefY, slopeX: 0, slopeZ: 0 };
  }

  function sampleGroundPure(x: number, z: number, refY?: number): OpenWorldGroundSample | null {
    return queryGround(x, z, refY ?? lastGroundY, false);
  }

  function isMainRoadAsphalt(x: number, z: number, refY?: number): boolean {
    const useRefY = typeof refY === 'number' && Number.isFinite(refY) ? refY : lastGroundY;
    const arr = grid.get(cellKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
    if (!arr) return false;
    const loY = useRefY - 1.8;
    const hiY = useRefY + 1.8;
    for (let i = 0; i < arr.length; i++) {
      const t = tris[arr[i]];
      if (!t.isMainRoad) continue;
      if (x < t.minX || x > t.maxX || z < t.minZ || z > t.maxZ) continue;
      const denom = (t.bz - t.cz) * (t.ax - t.cx) + (t.cx - t.bx) * (t.az - t.cz);
      if (Math.abs(denom) < 1e-6) continue;
      const w1 = ((t.bz - t.cz) * (x - t.cx) + (t.cx - t.bx) * (z - t.cz)) / denom;
      if (w1 < -0.002) continue;
      const w2 = ((t.cz - t.az) * (x - t.cx) + (t.ax - t.cx) * (z - t.cz)) / denom;
      if (w2 < -0.002) continue;
      const w3 = 1 - w1 - w2;
      if (w3 < -0.002) continue;
      const y = w1 * t.ay + w2 * t.by + w3 * t.cy;
      if (y >= loY && y <= hiY) return true;
    }
    return false;
  }

  // Load GLB with shared ref-counted DRACOLoader (deterministically disposed once loads settle)
  const draco = acquireCircuitDraco();
  let dracoReleased = false;
  const releaseDracoOnce = (): void => {
    if (dracoReleased) return;
    dracoReleased = true;
    releaseCircuitDraco();
  };
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);

  loader.load(
    cfg.path,
    (gltf) => {
      if (disposed) {
        disposeObject3DResources(gltf.scene);
        cleanupBuildCaches();
        releaseDracoOnce();
        return;
      }
      const root = gltf.scene;
      root.updateMatrixWorld(true);

      const matCache = new Map<THREE.Material, THREE.Material>();
      const unusedSrcMats = new Set<THREE.Material>();
      const pendingBarrierMeshes: THREE.Mesh[] = [];
      const roadPts: Array<[number, number]> = [];
      let aMinX = Infinity;
      let aMaxX = -Infinity;
      let aMinZ = Infinity;
      let aMaxZ = -Infinity;
      let totalTris = 0;
      let meshCount = 0;
      const tmpV = new THREE.Vector3();

      root.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        meshCount++;
        mesh.castShadow = false;
        mesh.frustumCulled = true;

        const geo = mesh.geometry;
        if (geo) {
          const idx = geo.index;
          const pos = geo.getAttribute('position');
          if (idx) totalTris += idx.count / 3;
          else if (pos) totalTris += pos.count / 3;
        }

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const nextMats: THREE.Material[] = [];
        let surfaceRole: SurfaceType | null = null;
        let isMainMinimapAsphalt = false;

        for (const rawMat of mats) {
          if (!rawMat) continue;
          const m = rawMat as THREE.MeshStandardMaterial;
          const mName = m.name || '';
          const role = cfg.classifySurface(mName);
          if (role !== null) {
            if (surfaceRole === null || SURFACE_PRIORITY[role] > SURFACE_PRIORITY[surfaceRole]) {
              surfaceRole = role;
            }
          }
          if (mName === cfg.minimapAsphaltMat) {
            isMainMinimapAsphalt = true;
          }

          let outMat = matCache.get(m);
          if (!outMat) {
            const isRoadPbr = role === 'asphalt' || role === 'curb';
            const isGrooveDecal =
              /^groove/i.test(mName) ||
              (circuitId === 'hungaroring' && /^drs_floor_a_01\.001_(10|11|12)$/.test(mName));
            const isHungaroringCrackDecal =
              circuitId === 'hungaroring' && mName === 'drs_floor_a_01.001_12';
            const isHungaroringArmco =
              circuitId === 'hungaroring' && /^drs_floor_a_01\.001_(8|9|85)$/.test(mName);
            const isSpaArmco = circuitId === 'spa' && /^(grails|metals1)\.005$/i.test(mName);
            const isSpaPitMetal =
              circuitId === 'spa' && /^(box1_map|box1_multimap|box-door)\.005$/i.test(mName);
            const isSilverstoneSteel =
              circuitId === 'silverstone' &&
              /^(barriers1\.(001|003)|metals1\.(001|003))$/i.test(mName);
            const isSilverstoneWingMetal =
              circuitId === 'silverstone' && /^(box1_multimap|tile1|tile1B)\.001$/i.test(mName);
            const isSilverstoneHotelFacade =
              circuitId === 'silverstone' && /^Hotel\.001$/i.test(mName);
            const isSilverstoneTransparentFix =
              circuitId === 'silverstone' && /^Transparent\.001$/i.test(mName);
            const isImolaArmco =
              circuitId === 'imola' && /^(grail\.002|galvanized\.001)$/i.test(mName);
            const isImolaPylonMetal =
              circuitId === 'imola' && /^imola_pylon_metal$/i.test(mName);
            const isHungaroringGlass =
              circuitId === 'hungaroring' &&
              (mName === 'drs_floor_a_01.001' ||
                mName === 'drs_floor_a_01.001_29' ||
                mName === 'drs_floor_a_01.001_91');
            const isSpaGlass =
              circuitId === 'spa' && /^(Glass|Glass-blend|glasswall)\.005$/i.test(mName);
            const isSilverstoneGlass =
              circuitId === 'silverstone' &&
              /^(glass\.001|Hotel\.glasses\.001|Hotel\.balcony\.glasses\.001|NewBridge\.glasses\.001)$/i.test(mName);
            const isImolaGlass =
              circuitId === 'imola' && /^windows\.001$/i.test(mName);
            const isImolaPitGlass =
              circuitId === 'imola' && /^imola_pit_glass$/i.test(mName);
            const isLineMarking = /^line\.005$/i.test(mName);
            const isSpaDrainageGrille = circuitId === 'spa' && /^grilles\.005$/i.test(mName);
            const isFoliageMat = /tree|bush|hedge|bbgrass|it_pines|drs_floor_a_01\.001_77|^Dado_LW_041_(68|47|5)$/i.test(mName);
            const isCutoutScenery =
              isFoliageMat ||
              /fence|grille|transp-alpha|carpet|sand\.005|fence2_at|drs_floor_a_01\.001_(44|82)/i.test(mName);
            const isSecondaryAsphalt = /^(asph-grv|asph_pitlane_old|asph-pitlane-old|parking)/i.test(mName);
            const isPrimaryAsphalt =
              !isGrooveDecal &&
              !isLineMarking &&
              (/^(asph|road-ext|parking)/i.test(mName) ||
                /^drs_floor_a_01\.001_(76|14|46|78)$/.test(mName) ||
                /^Dado_LW_041_(96|42)$/.test(mName));
            const isGrassPbr = role === 'grass' && !isFoliageMat;
            const aniso = isRoadPbr || role === 'gravel' || role === 'grass' || isPrimaryAsphalt
              ? Math.max(1, maxAnisotropy)
              : Math.min(4, Math.max(1, maxAnisotropy));

            for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'emissiveMap'] as const) {
              const t = m[key];
              if (t && t.isTexture) {
                t.anisotropy = aniso;
              }
            }

            if (isRoadPbr || isPrimaryAsphalt) {
              // Enforce DoubleSide on all road/curb/drainage surfaces so downward-wound GLB faces never backface-cull
              m.side = THREE.DoubleSide;
              if (!m.roughnessMap) {
                if (role === 'curb') {
                  m.roughness = 0.76;
                } else if (isHungaroringCrackDecal) {
                  m.roughness = 0.82;
                } else if (isGrooveDecal) {
                  m.roughness = 0.54;
                } else if (m.roughness < 0.72) {
                  m.roughness = 0.85;
                }
              }
              if (isLineMarking) {
                // Solid painted lines without alpha channel must render opaque with clean depth bias
                m.transparent = false;
                m.depthWrite = true;
                m.alphaTest = 0;
                m.polygonOffset = true;
                m.polygonOffsetFactor = -2;
                m.polygonOffsetUnits = -2;
              } else if (isSpaDrainageGrille) {
                // Spa grilles.005 exports alphaMode=BLEND despite a 100% opaque texture; render opaque to eliminate gutter holes
                m.transparent = false;
                m.depthWrite = true;
                m.alphaTest = 0;
              } else if (isGrooveDecal) {
                m.transparent = true;
                m.depthWrite = false;
                if (circuitId === 'hungaroring') {
                  if (mName.endsWith('_11')) {
                    m.opacity = 0.88;
                  } else if (mName.endsWith('_10')) {
                    m.opacity = 0.82;
                  } else {
                    m.opacity = 0.92;
                  }
                } else if (circuitId === 'silverstone') {
                  m.opacity = 0.78;
                  m.color.setRGB(0.84, 0.85, 0.87);
                } else {
                  m.opacity = 0.72;
                }
                m.polygonOffset = true;
                m.polygonOffsetFactor = isHungaroringCrackDecal ? -1.2 : -1;
                m.polygonOffsetUnits = -1;
              }
              if (isSecondaryAsphalt) {
                m.color.setRGB(0.55, 0.55, 0.57);
              } else if (circuitId === 'hungaroring' && /^drs_floor_a_01\.001_(76|14|46|78)$/.test(mName)) {
                // Ground chalky bright Hungaroring tarmac slightly so directional sunlight & micro-sheen read cleanly
                m.color.setRGB(0.84, 0.85, 0.88);
              } else if (circuitId === 'silverstone' && /^asphalt\.001$/i.test(mName)) {
                // Ground chalky light-grey Silverstone tarmac toward crisp GT7 British dark slate asphalt
                m.color.setRGB(0.68, 0.70, 0.73);
              } else if (circuitId === 'silverstone' && /^asph_pitlane\.001$/i.test(mName)) {
                m.color.setRGB(0.64, 0.65, 0.67);
              }
              if (isPrimaryAsphalt || (role === 'asphalt' && !isGrooveDecal && !isLineMarking)) {
                attachWorldSpaceAsphaltDetail(m, asphaltDetailTex);
              } else if (role === 'curb') {
                m.envMapIntensity = 0.92;
                attachWorldSpaceCurbDetail(m, asphaltDetailTex);
              }
              if (isGrooveDecal && !isHungaroringCrackDecal) {
                m.envMapIntensity = 1.06;
                rubberGrooveMats.push(m);
              } else if ((role === 'asphalt' || isPrimaryAsphalt) && !isGrooveDecal) {
                roadMats.push(m);
              }
              outMat = m;
            } else if (isGrassPbr) {
              // Keep trackside grass as matte PBR MeshStandardMaterial: zero metallic/plastic glare,
              // full anisotropy, DoubleSide against downward-wound faces, and shared world-space turf detail
              const isSpaCarpet = circuitId === 'spa' && /^carpet\.005$/i.test(mName);
              const isHungaroringEdgeGrass =
                circuitId === 'hungaroring' && mName === 'drs_floor_a_01.001_19';
              const isImolaGreenRunoff = circuitId === 'imola' && /^green\.001$/i.test(mName);
              m.metalness = 0.0;
              m.metalnessMap = null;
              m.roughnessMap = null;
              m.roughness = isSpaCarpet ? 0.92 : 0.95;
              m.envMapIntensity = 0.32;
              m.side = THREE.DoubleSide;
              if (isSpaCarpet || isHungaroringEdgeGrass) {
                m.transparent = false;
                m.alphaTest = isSpaCarpet ? 0.40 : 0.35;
                m.depthWrite = true;
              }
              if (isSpaCarpet) {
                m.color.multiplyScalar(0.88);
              } else if (isImolaGreenRunoff) {
                m.color.setRGB(0.84, 0.91, 0.85);
              }
              attachWorldSpaceGrassDetail(m, grassDetailTex);
              grassMats.push({ mat: m, origColor: m.color.clone() });
              outMat = m;
            } else if (isSilverstoneHotelFacade) {
              // Keep Hilton lower/upper facade as PBR architectural cladding and lift crushed pure-black bands
              m.color.setHex(0xd8dce2);
              m.metalness = 0.18;
              m.roughness = 0.44;
              m.envMapIntensity = 0.88;
              attachArchitecturalCladdingLift(m, asphaltDetailTex);
              guardrailMats.push(m);
              outMat = m;
            } else if (isSilverstoneWingMetal) {
              // Give Silverstone Wing corrugated & zinc/ceramic cladding crisp PBR metallic-satin contrast
              const isBrushedZinc = /^tile1B\.001$/i.test(mName);
              const isCorrugated = /^box1_multimap\.001$/i.test(mName);
              m.color.setHex(isBrushedZinc ? 0xaab4c0 : isCorrugated ? 0xc2c8d0 : 0xbcc4ce);
              m.metalness = isBrushedZinc ? 0.48 : isCorrugated ? 0.42 : 0.24;
              m.roughness = isBrushedZinc ? 0.32 : isCorrugated ? 0.36 : 0.44;
              m.envMapIntensity = isBrushedZinc ? 0.92 : isCorrugated ? 0.88 : 0.82;
              guardrailMats.push(m);
              outMat = m;
            } else if ((/(guard|armco|metalrail|rail_met)/i.test(mName) || isHungaroringArmco || isSpaArmco || isSpaPitMetal || isSilverstoneSteel || isImolaArmco || isImolaPylonMetal) && !isCutoutScenery) {
              // Keep metallic Armco guardrails, pit cladding & steel trusses as lightweight MeshStandardMaterial
              const isTunedArmco = isHungaroringArmco || isSpaArmco || isImolaArmco;
              const isSilverstoneBarrier = isSilverstoneSteel && /^barriers1\./i.test(mName);
              if (isSilverstoneBarrier) {
                m.color.setHex(0xd0d4da);
              } else if (isSpaPitMetal) {
                m.color.setHex(0xd6dae0);
              }
              m.metalness = isTunedArmco
                ? 0.58
                : isSpaPitMetal
                  ? 0.34
                  : isImolaPylonMetal
                    ? 0.36
                    : isSilverstoneSteel
                      ? (isSilverstoneBarrier ? 0.36 : 0.56)
                      : 0.55;
              m.roughness = isTunedArmco
                ? 0.38
                : isSpaPitMetal
                  ? 0.42
                  : isImolaPylonMetal
                    ? 0.50
                    : isSilverstoneSteel
                      ? (isSilverstoneBarrier ? 0.48 : 0.40)
                      : 0.44;
              m.envMapIntensity = isTunedArmco
                ? 0.86
                : isSpaPitMetal
                  ? 0.82
                  : isImolaPylonMetal
                    ? 0.72
                    : isSilverstoneSteel
                      ? (isSilverstoneBarrier ? 0.70 : 0.84)
                      : 0.68;
              guardrailMats.push(m);
              outMat = m;
            } else if (isSilverstoneTransparentFix) {
              // Silverstone GLB exports Transparent.001 as opaque pure-black [0,0,0,1]; restore as dark architectural glass
              m.color.setHex(0x222d3a);
              m.metalness = 0.24;
              m.roughness = 0.18;
              m.envMapIntensity = 0.85;
              m.transparent = true;
              m.depthWrite = false;
              m.opacity = 0.22;
              outMat = m;
            } else if (isHungaroringGlass || isSpaGlass || isSilverstoneGlass || isImolaGlass || isImolaPitGlass) {
              // Keep architectural glass as lightweight reflective MeshStandardMaterial
              if (isImolaPitGlass) {
                m.color.setHex(0x1d2e38);
                m.metalness = 0.28;
                m.roughness = 0.16;
                m.envMapIntensity = 0.95;
                m.transparent = true;
                m.depthWrite = false;
                m.opacity = 0.46;
                m.side = THREE.DoubleSide;
              } else {
                m.metalness = isSilverstoneGlass ? 0.32 : 0.28;
                m.roughness = isSpaGlass || isSilverstoneGlass || isImolaGlass ? 0.16 : 0.20;
                m.envMapIntensity = isSilverstoneGlass ? 0.96 : isSpaGlass || isImolaGlass ? 0.92 : 0.88;
                if (mName === 'drs_floor_a_01.001') {
                  // Eliminate z-fighting against coplanar concrete shell (drs_floor_a_01.001_47) on Millennium Tower
                  m.polygonOffset = true;
                  m.polygonOffsetFactor = -1.5;
                  m.polygonOffsetUnits = -2;
                } else if (isSpaGlass && (mName === 'Glass.005' || mName === 'Glass-blend.005')) {
                  m.color.setHex(0x1c2632);
                  m.transparent = true;
                  m.depthWrite = false;
                  m.opacity = mName === 'Glass.005' ? 0.62 : 0.50;
                } else if (isImolaGlass) {
                  m.transparent = true;
                  m.depthWrite = false;
                  m.opacity = 0.65;
                } else if (isSilverstoneGlass) {
                  if (mName === 'Hotel.glasses.001' || mName === 'Hotel.balcony.glasses.001') {
                    // Replace near-pure-black GLB factor with realistic slate-blue architectural tint
                    m.color.setHex(0x1e2c3c);
                  }
                  if (mName === 'Hotel.balcony.glasses.001' || mName === 'NewBridge.glasses.001') {
                    m.transparent = true;
                    m.depthWrite = false;
                    m.opacity = mName === 'Hotel.balcony.glasses.001' ? 0.56 : 0.72;
                  }
                }
              }
              buildingWindowMats.push(m);
              outMat = m;
            } else {
              // Convert matte grass, gravel, buildings, trees, fences & hills to fast MeshLambertMaterial
              const useAlphaCutout =
                (m.transparent || m.alphaTest > 0 || isCutoutScenery) &&
                Boolean(m.map || m.alphaMap) &&
                isCutoutScenery;
              const isDiss = /^diss\.005$/i.test(mName);
              const isHungaroringGridAtlas =
                circuitId === 'hungaroring' && mName === 'drs_floor_a_01.001_90';
              const isRedSignal = /^red_light(\.\d+)?$/i.test(mName);
              const isGreenSignal = /^green_light(\.\d+)?$/i.test(mName);
              const isSilverstoneHotelLogo =
                circuitId === 'silverstone' && /^HotelLogo\.001$/i.test(mName);
              const isSilverstoneGantryBanner =
                circuitId === 'silverstone' && /^bridge\.001$/i.test(mName);
              const isSilverstoneConcreteTrim =
                circuitId === 'silverstone' &&
                /^(HotelConcrete|NewBridge\.concrete|NewBridge\.structure)\.001$/i.test(mName);
              const isSilverstoneTruss =
                circuitId === 'silverstone' && /^structures\.(001|003)$/i.test(mName);
              const isHungaroringStartLights =
                circuitId === 'hungaroring' && mName === 'drs_floor_a_01.001_65';
              const isHungaroringTimingBoard =
                circuitId === 'hungaroring' && mName === 'drs_floor_a_01.001_62';
              const isTimingDisplay =
                (circuitId === 'imola' && /^imola_timing_display$/i.test(mName)) ||
                isHungaroringTimingBoard;
              const isImolaTowerOpaque =
                circuitId === 'imola' && /^tower_(wall|spons)(\.\d+)?$/i.test(mName);
              const useMapAsEmissiveMask =
                isRedSignal ||
                isGreenSignal ||
                isSilverstoneHotelLogo ||
                isSilverstoneGantryBanner ||
                isHungaroringStartLights ||
                isHungaroringTimingBoard;
              const lambertColor = isDiss
                ? new THREE.Color(0x2b3038)
                : isSilverstoneConcreteTrim
                  ? new THREE.Color(0xc4cad2)
                  : isSilverstoneTruss
                    ? new THREE.Color(0xc8ced6)
                    : isSilverstoneGantryBanner
                      ? new THREE.Color(0xbac4d6)
                      : m.color
                        ? m.color.clone()
                        : new THREE.Color(0xffffff);
              const lambert = new THREE.MeshLambertMaterial({
                name: m.name,
                color: lambertColor,
                map: m.map ?? null,
                alphaMap: m.alphaMap ?? null,
                emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0x000000),
                emissiveMap: m.emissiveMap ?? (useMapAsEmissiveMask ? (m.map ?? null) : null),
                emissiveIntensity: m.emissiveIntensity ?? 1,
                vertexColors: Boolean(m.vertexColors),
                transparent: useAlphaCutout ? false : Boolean(m.transparent),
                opacity: typeof m.opacity === 'number' ? m.opacity : 1,
                alphaTest: useAlphaCutout ? 0.40 : m.alphaTest ?? 0,
                depthWrite: isHungaroringGridAtlas
                  ? false
                  : useAlphaCutout
                    ? true
                    : m.depthWrite !== undefined
                      ? m.depthWrite
                      : true,
                polygonOffset: isHungaroringGridAtlas ? true : m.polygonOffset,
                polygonOffsetFactor: isHungaroringGridAtlas ? -1 : m.polygonOffsetFactor,
                polygonOffsetUnits: isHungaroringGridAtlas ? -1 : m.polygonOffsetUnits,
                side:
                  isCutoutScenery ||
                  role !== null ||
                  HUNGARORING_MIXED_RUNOFF.has(mName) ||
                  /flag|alpha_test/i.test(mName)
                    ? THREE.DoubleSide
                    : m.side,
                fog: true,
              });
              if (!isCutoutScenery && role === 'grass') {
                attachWorldSpaceGrassDetail(lambert, grassDetailTex);
                grassMats.push({ mat: lambert, origColor: lambert.color.clone() });
              } else if (role === 'gravel') {
                attachWorldSpaceGravelDetail(lambert, asphaltDetailTex);
              }
              if (isFoliageMat) {
                foliageMats.push(lambert);
              } else if (role === null) {
                if (isRedSignal) {
                  signalLightMats.push({
                    mat: lambert,
                    colorHex: 0xff3824,
                    day: 0.65,
                    overcast: 0.90,
                    golden: 1.35,
                    night: 2.20,
                  });
                } else if (isGreenSignal) {
                  signalLightMats.push({
                    mat: lambert,
                    colorHex: 0x32ff78,
                    day: 0.55,
                    overcast: 0.75,
                    golden: 1.15,
                    night: 1.95,
                  });
                } else if (isSilverstoneHotelLogo) {
                  signalLightMats.push({
                    mat: lambert,
                    colorHex: 0xffe8c2,
                    day: 0.06,
                    overcast: 0.16,
                    golden: 0.55,
                    night: 1.05,
                  });
                } else if (isSilverstoneGantryBanner) {
                  signalLightMats.push({
                    mat: lambert,
                    colorHex: 0xc2d8ff,
                    day: 0.04,
                    overcast: 0.14,
                    golden: 0.32,
                    night: 0.62,
                  });
                } else if (isHungaroringStartLights) {
                  signalLightMats.push({
                    mat: lambert,
                    colorHex: 0xffd8b0,
                    day: 0.18,
                    overcast: 0.32,
                    golden: 0.62,
                    night: 1.12,
                  });
                } else if (isTimingDisplay) {
                  displayMats.push(lambert);
                } else if (
                  !isImolaTowerOpaque &&
                  /window|glass|vitre|fenetre|pit.*glass|tower|booth|control/i.test(mName)
                ) {
                  buildingWindowMats.push(lambert);
                } else if (/flood|lamp|light|spot|tower_light|gantry.*light/i.test(mName)) {
                  floodlightMats.push(lambert);
                } else if (!isCutoutScenery && !lambert.transparent) {
                  attachWorldSpaceArchDetail(lambert, asphaltDetailTex);
                }
              }
              unusedSrcMats.add(m);
              outMat = lambert;
            }
            matCache.set(m, outMat);
          }
          nextMats.push(outMat);
        }

        mesh.material = Array.isArray(mesh.material) ? nextMats : (nextMats[0] ?? mesh.material);
        const isMixedHungaroringRunoff =
          surfaceRole === null &&
          circuitId === 'hungaroring' &&
          mats.some((rm) => rm && HUNGARORING_MIXED_RUNOFF.has((rm as THREE.MeshStandardMaterial).name || ''));
        // Receive soft PCF shadows ONLY on drivable track/ground surfaces (saves huge GPU cost on trees/fences/stands)
        mesh.receiveShadow = surfaceRole !== null || isMixedHungaroringRunoff;

        if (geo && circuitId === 'hungaroring') {
          const gridAtlasMat = mats.find(
            (rm) => rm && (rm as THREE.MeshStandardMaterial).name === 'drs_floor_a_01.001_90',
          ) as THREE.MeshStandardMaterial | undefined;
          if (gridAtlasMat) {
            stripHungaroringBlackGridPatches(geo, Boolean(gridAtlasMat.map?.flipY));
          }
        }

        // Fix upside-down normals on drivable ground surfaces & soften foliage normals toward +Y volume shading
        if (geo) {
          const normAttr = geo.getAttribute('normal');
          if (normAttr) {
            if (surfaceRole !== null) {
              let flipped = false;
              for (let ni = 0; ni < normAttr.count; ni++) {
                const ny = normAttr.getY(ni);
                if (ny < 0) {
                  const nx = normAttr.getX(ni);
                  const nz = normAttr.getZ(ni);
                  const nLen = Math.hypot(nx, ny, nz) || 1;
                  normAttr.setXYZ(ni, nx / nLen, Math.abs(ny) / nLen, nz / nLen);
                  flipped = true;
                }
              }
              if (flipped) normAttr.needsUpdate = true;
            } else if (mats.some((rm) => rm && /tree|bush|hedge|bbgrass|it_pines|soveny|drs_floor_a_01\.001_77/i.test((rm as THREE.MeshStandardMaterial).name || ''))) {
              for (let ni = 0; ni < normAttr.count; ni++) {
                const nx = normAttr.getX(ni) * 0.22;
                const ny = normAttr.getY(ni) * 0.22 + 0.78;
                const nz = normAttr.getZ(ni) * 0.22;
                const nLen = Math.hypot(nx, ny, nz) || 1;
                normAttr.setXYZ(ni, nx / nLen, ny / nLen, nz / nLen);
              }
              normAttr.needsUpdate = true;
            }
          }
        }

        if (surfaceRole !== null) {
          registerGroundMesh(mesh, surfaceRole, undefined, isMainMinimapAsphalt);
        } else if (geo) {
          if (isMixedHungaroringRunoff) {
            // Register only flat ground-level runoff strips (|ny| > 0.78) so PIRELLI / ASSETTO CORSA cutouts have solid ground,
            // while still passing steep billboard/wall faces to pendingBarrierMeshes below.
            registerGroundMesh(mesh, 'asphalt', 0.78);
          }
          const meshNameExcluded = isExcludedWallName(mesh.name || '');
          const excluded =
            meshNameExcluded ||
            mats.some((rm) => {
              if (!rm) return false;
              const std = rm as THREE.MeshStandardMaterial;
              const matName = std.name || '';
              if (isExcludedWallName(matName)) return true;
              if (cfg.classifySurface(matName) !== null) return true;
              if (cfg.isExcludedFromBarriers(matName)) return true;
              // Auto-exclude invisible untextured proxy walls (e.g. Assetto Corsa AC_WALL opacity=0)
              if (std.transparent && std.opacity < 0.10 && !std.map) return true;
              return false;
            });
          // Fallback check: register unnamed mostly-horizontal ground patches (never elevated excluded bridges!)
          const pos = geo.getAttribute('position');
          const idx = geo.index;
          let treatedAsGround = false;
          if (!excluded && pos && pos.count >= 3) {
            const triCnt = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
            const step = Math.max(1, Math.floor(triCnt / 40));
            const va = new THREE.Vector3();
            const vb = new THREE.Vector3();
            const vc = new THREE.Vector3();
            let upCnt = 0;
            let sampCnt = 0;
            for (let t = 0; t < triCnt; t += step) {
              const a = idx ? idx.getX(t * 3) : t * 3;
              const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
              const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
              va.fromBufferAttribute(pos, a).applyMatrix4(mesh.matrixWorld);
              vb.fromBufferAttribute(pos, b).applyMatrix4(mesh.matrixWorld);
              vc.fromBufferAttribute(pos, c).applyMatrix4(mesh.matrixWorld);
              const cr = vb.sub(va).cross(vc.sub(va));
              const len = cr.length();
              if (len > 1e-4) {
                sampCnt++;
                if (Math.abs(cr.y) / len > 0.78) upCnt++;
              }
            }
            if (sampCnt >= 8 && upCnt / sampCnt > 0.85) {
              registerGroundMesh(mesh, 'grass');
              for (const nm of nextMats) {
                if (nm.side !== THREE.DoubleSide) {
                  nm.side = THREE.DoubleSide;
                  nm.needsUpdate = true;
                }
              }
              treatedAsGround = true;
            }
          }
          if (!treatedAsGround && !excluded) {
            pendingBarrierMeshes.push(mesh);
          }
        }

        if (isMainMinimapAsphalt && geo) {
          const pos = geo.getAttribute('position');
          if (pos) {
            const step = Math.max(1, Math.floor(pos.count / 2400));
            for (let i = 0; i < pos.count; i += step) {
              tmpV.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
              roadPts.push([tmpV.x, tmpV.z]);
              if (tmpV.x < aMinX) aMinX = tmpV.x;
              if (tmpV.x > aMaxX) aMaxX = tmpV.x;
              if (tmpV.z < aMinZ) aMinZ = tmpV.z;
              if (tmpV.z > aMaxZ) aMaxZ = tmpV.z;
            }
          }
        }
      });

      // Pass 2: Now that ALL ground surfaces are indexed, clip barrier triangles accurately against local car-height slabs
      for (let i = 0; i < pendingBarrierMeshes.length; i++) {
        registerBarrierMesh(pendingBarrierMeshes[i]);
      }

      if (Number.isFinite(aMinX)) {
        const pad = 120;
        worldBounds = {
          minX: aMinX - pad,
          maxX: aMaxX + pad,
          minZ: aMinZ - pad,
          maxZ: aMaxZ + pad,
        };
        const mmPad = 80;
        minimapSnapshot = {
          minX: aMinX - mmPad,
          maxX: aMaxX + mmPad,
          minZ: aMinZ - mmPad,
          maxZ: aMaxZ + mmPad,
          roadPts,
          bridgePts: [],
          waterPts: [],
        };
      }

      // Snap spawn height strictly onto the exact triangle grid
      hasGroundHit = false;
      lastGroundY = cfg.spawnSeed.y;
      const gSpawn = sampleGround(cfg.spawnSeed.x, cfg.spawnSeed.z);
      spawnPoint = {
        x: cfg.spawnSeed.x,
        y: gSpawn.groundY,
        z: cfg.spawnSeed.z,
        heading: cfg.spawnSeed.heading,
      };
      lastGroundY = spawnPoint.y;
      lastCarX = spawnPoint.x;
      lastCarZ = spawnPoint.z;
      if (circuitId !== 'imola') {
        cleanupBuildCaches();
      }
      nightLightAnchors.length = 0;
      // Free replaced MeshStandardMaterials and any PBR textures no longer referenced by live materials
      const liveCircuitTex = new Set<THREE.Texture>();
      matCache.forEach((liveMat) => collectMaterialTextures(liveMat, liveCircuitTex));
      const staleSrcTex = new Set<THREE.Texture>();
      unusedSrcMats.forEach((m) => {
        collectMaterialTextures(m, staleSrcTex);
        m.dispose();
      });
      staleSrcTex.forEach((t) => {
        if (!liveCircuitTex.has(t)) t.dispose();
      });

      /**
       * Builds a single-draw-call terrain-conforming underlay skirt strictly below the
       * indexed ground triangles (+ a deep outer catch-plane) so narrow geometry cracks
       * between asphalt, curbs, drainage gutters, gravel borders, and grass never reveal
       * the bright skybox below, without causing Z-fighting or affecting physics.
       */
      const buildGroundUnderlayMesh = (): THREE.Mesh | null => {
        if (corridorPts.length < 3 || tris.length === 0) return null;
        const STEP = 6.0;
        const CORRIDOR_RADIUS = 62.0;
        const CORRIDOR_RADIUS_SQ = CORRIDOR_RADIUS * CORRIDOR_RADIUS;
        const BASE_CLEARANCE = 0.24;
        const MIN_CLEARANCE = 0.16;
        const MAX_PUSH_DELTA = 3.8;

        const activeQuads = new Set<number>();
        const quadList: Array<[number, number]> = [];
        const vertMap = new Map<number, number>();
        const vertIx: number[] = [];
        const vertIz: number[] = [];
        const vertHintY: number[] = [];
        const vertHintDistSq: number[] = [];

        const touchVert = (ix: number, iz: number, sx: number, sy: number, sz: number): void => {
          const vk = cellKey(ix, iz);
          const vx = ix * STEP;
          const vz = iz * STEP;
          const dSq = (vx - sx) * (vx - sx) + (vz - sz) * (vz - sz);
          let vi = vertMap.get(vk);
          if (vi === undefined) {
            vi = vertIx.length;
            vertMap.set(vk, vi);
            vertIx.push(ix);
            vertIz.push(iz);
            vertHintY.push(sy);
            vertHintDistSq.push(dSq);
          } else if (dSq < vertHintDistSq[vi]) {
            vertHintDistSq[vi] = dSq;
            vertHintY[vi] = sy;
          }
        };

        const radCells = Math.ceil(CORRIDOR_RADIUS / STEP);
        const nPts = corridorPts.length;
        for (let i = 0; i < nPts; i++) {
          const a = corridorPts[i];
          const b = corridorPts[(i + 1) % nPts];
          const segLen = Math.hypot(b.x - a.x, b.z - a.z);
          const subSteps = Math.max(1, Math.ceil(segLen / 10.0));
          for (let s = 0; s < subSteps; s++) {
            const f = s / subSteps;
            const sx = a.x + (b.x - a.x) * f;
            const sy = a.y + (b.y - a.y) * f;
            const sz = a.z + (b.z - a.z) * f;
            const cgx = Math.floor(sx / STEP);
            const cgz = Math.floor(sz / STEP);
            for (let gx = cgx - radCells; gx <= cgx + radCells; gx++) {
              const qcx = (gx + 0.5) * STEP;
              const dx = qcx - sx;
              if (dx * dx > CORRIDOR_RADIUS_SQ) continue;
              for (let gz = cgz - radCells; gz <= cgz + radCells; gz++) {
                const qcz = (gz + 0.5) * STEP;
                const dz = qcz - sz;
                if (dx * dx + dz * dz > CORRIDOR_RADIUS_SQ) continue;
                const qk = cellKey(gx, gz);
                if (!activeQuads.has(qk)) {
                  activeQuads.add(qk);
                  quadList.push([gx, gz]);
                }
                touchVert(gx, gz, sx, sy, sz);
                touchVert(gx + 1, gz, sx, sy, sz);
                touchVert(gx, gz + 1, sx, sy, sz);
                touchVert(gx + 1, gz + 1, sx, sy, sz);
              }
            }
          }
        }

        const numVerts = vertIx.length;
        if (numVerts === 0 || quadList.length === 0) return null;

        const vertY = new Float32Array(numVerts);
        vertY.fill(Number.NaN);
        // 0 = unset, 1 = grass, 2 = gravel, 3 = asphalt/curb
        const vertSurf = new Uint8Array(numVerts);

        for (let vi = 0; vi < numVerts; vi++) {
          const vx = vertIx[vi] * STEP;
          const vz = vertIz[vi] * STEP;
          const hintY = vertHintY[vi];
          const bucket = grid.get(cellKey(Math.floor(vx / CELL_SIZE), Math.floor(vz / CELL_SIZE)));
          if (!bucket) continue;

          let minHitY = Infinity;
          let bestSurfDist = Infinity;
          let bestSurf = 1;
          for (let bi = 0; bi < bucket.length; bi++) {
            const t = tris[bucket[bi]];
            if (vx < t.minX - 0.02 || vx > t.maxX + 0.02 || vz < t.minZ - 0.02 || vz > t.maxZ + 0.02) continue;
            const denom = (t.bz - t.cz) * (t.ax - t.cx) + (t.cx - t.bx) * (t.az - t.cz);
            if (Math.abs(denom) < 1e-6) continue;
            const w1 = ((t.bz - t.cz) * (vx - t.cx) + (t.cx - t.bx) * (vz - t.cz)) / denom;
            if (w1 < -0.01) continue;
            const w2 = ((t.cz - t.az) * (vx - t.cx) + (t.ax - t.cx) * (vz - t.cz)) / denom;
            if (w2 < -0.01) continue;
            const w3 = 1 - w1 - w2;
            if (w3 < -0.01) continue;

            const y = w1 * t.ay + w2 * t.by + w3 * t.cy;
            if (y < hintY - 26.0 || y > hintY + 26.0) continue;
            if (y < minHitY) minHitY = y;
            const dy = Math.abs(y - hintY);
            if (dy < bestSurfDist) {
              bestSurfDist = dy;
              bestSurf = t.surface === 'gravel' ? 2 : t.surface === 'grass' ? 1 : 3;
            }
          }
          if (minHitY < Infinity) {
            vertY[vi] = minHitY;
            vertSurf[vi] = bestSurf;
          }
        }

        // Fill vertices that landed directly inside a ground void via isotropic 8-neighbor diffusion
        const nextY = new Float32Array(numVerts);
        const nextSurf = new Uint8Array(numVerts);
        for (let iter = 0; iter < 8; iter++) {
          let filledAny = false;
          nextY.set(vertY);
          nextSurf.set(vertSurf);
          for (let vi = 0; vi < numVerts; vi++) {
            if (!Number.isNaN(vertY[vi])) continue;
            const ix = vertIx[vi];
            const iz = vertIz[vi];
            let sumY = 0;
            let cnt = 0;
            let surfPick = 1;
            for (let dx = -1; dx <= 1; dx++) {
              for (let dz = -1; dz <= 1; dz++) {
                if (dx === 0 && dz === 0) continue;
                const nvi = vertMap.get(cellKey(ix + dx, iz + dz));
                if (nvi === undefined || Number.isNaN(vertY[nvi])) continue;
                sumY += vertY[nvi];
                cnt++;
                if (vertSurf[nvi] > 0) surfPick = vertSurf[nvi];
              }
            }
            if (cnt > 0) {
              nextY[vi] = sumY / cnt;
              nextSurf[vi] = surfPick;
              filledAny = true;
            }
          }
          vertY.set(nextY);
          vertSurf.set(nextSurf);
          if (!filledAny) break;
        }

        for (let vi = 0; vi < numVerts; vi++) {
          if (Number.isNaN(vertY[vi])) {
            vertY[vi] = vertHintY[vi] - 0.6;
            vertSurf[vi] = 1;
          }
          vertY[vi] -= BASE_CLEARANCE;
        }

        // Two-pass exact anti-clipping envelope: guarantee every ground triangle stays >= MIN_CLEARANCE above underlay
        const enforceBelow = (px: number, py: number, pz: number): void => {
          const gx = Math.floor(px / STEP);
          const gz = Math.floor(pz / STEP);
          const i00 = vertMap.get(cellKey(gx, gz));
          if (i00 === undefined) return;
          const i10 = vertMap.get(cellKey(gx + 1, gz));
          const i01 = vertMap.get(cellKey(gx, gz + 1));
          const i11 = vertMap.get(cellKey(gx + 1, gz + 1));
          if (i10 === undefined || i01 === undefined || i11 === undefined) return;

          const fx = (px - gx * STEP) / STEP;
          const fz = (pz - gz * STEP) / STEP;
          const safeMaxY = py - MIN_CLEARANCE;
          if (fx >= fz) {
            const uY = vertY[i00] * (1 - fx) + vertY[i10] * (fx - fz) + vertY[i11] * fz;
            const excess = uY - safeMaxY;
            if (excess > 0 && excess < MAX_PUSH_DELTA) {
              const push = excess + 0.015;
              vertY[i00] -= push;
              vertY[i10] -= push;
              vertY[i11] -= push;
            }
          } else {
            const uY = vertY[i00] * (1 - fz) + vertY[i11] * fx + vertY[i01] * (fz - fx);
            const excess = uY - safeMaxY;
            if (excess > 0 && excess < MAX_PUSH_DELTA) {
              const push = excess + 0.015;
              vertY[i00] -= push;
              vertY[i11] -= push;
              vertY[i01] -= push;
            }
          }
        };

        for (let pass = 0; pass < 2; pass++) {
          for (let ti = 0; ti < tris.length; ti++) {
            const t = tris[ti];
            enforceBelow(t.ax, t.ay, t.az);
            enforceBelow(t.bx, t.by, t.bz);
            enforceBelow(t.cx, t.cy, t.cz);
            enforceBelow(
              (t.ax + t.bx + t.cx) / 3,
              (t.ay + t.by + t.cy) / 3,
              (t.az + t.bz + t.cz) / 3,
            );
          }
        }

        let lowestUnderlayY = minTrackY;
        for (let vi = 0; vi < numVerts; vi++) {
          if (vertY[vi] < lowestUnderlayY) lowestUnderlayY = vertY[vi];
        }

        // Convert unobtrusive sRGB earth/turf seam colors into linear vertex colors
        const colRoad = new THREE.Color(0x282b29);
        const colGravel = new THREE.Color(0x635b4d);
        const colGrass = new THREE.Color(0x364328);
        const colHorizon = new THREE.Color(0x303b25);

        const totalVerts = numVerts + 4;
        const positions = new Float32Array(totalVerts * 3);
        const normals = new Float32Array(totalVerts * 3);
        const colors = new Float32Array(totalVerts * 3);

        for (let vi = 0; vi < numVerts; vi++) {
          const p3 = vi * 3;
          positions[p3] = vertIx[vi] * STEP;
          positions[p3 + 1] = vertY[vi];
          positions[p3 + 2] = vertIz[vi] * STEP;
          normals[p3 + 1] = 1;
          const c = vertSurf[vi] === 3 ? colRoad : vertSurf[vi] === 2 ? colGravel : colGrass;
          colors[p3] = c.r;
          colors[p3 + 1] = c.g;
          colors[p3 + 2] = c.b;
        }

        // Add one deep far-horizon catch-quad in the same BufferGeometry to seal any distant off-track voids
        const farY = Math.min(minTrackY, lowestUnderlayY) - 18.0;
        const farPad = 1800;
        const fMinX = (Number.isFinite(aMinX) ? aMinX : -1000) - farPad;
        const fMaxX = (Number.isFinite(aMaxX) ? aMaxX : 1000) + farPad;
        const fMinZ = (Number.isFinite(aMinZ) ? aMinZ : -1000) - farPad;
        const fMaxZ = (Number.isFinite(aMaxZ) ? aMaxZ : 1000) + farPad;
        const farCoords: Array<[number, number]> = [
          [fMinX, fMinZ],
          [fMaxX, fMinZ],
          [fMaxX, fMaxZ],
          [fMinX, fMaxZ],
        ];
        for (let k = 0; k < 4; k++) {
          const p3 = (numVerts + k) * 3;
          positions[p3] = farCoords[k][0];
          positions[p3 + 1] = farY;
          positions[p3 + 2] = farCoords[k][1];
          normals[p3 + 1] = 1;
          colors[p3] = colHorizon.r;
          colors[p3 + 1] = colHorizon.g;
          colors[p3 + 2] = colHorizon.b;
        }

        const indices = new Uint32Array(quadList.length * 6 + 6);
        let io = 0;
        for (let qi = 0; qi < quadList.length; qi++) {
          const [gx, gz] = quadList[qi];
          const i00 = vertMap.get(cellKey(gx, gz))!;
          const i10 = vertMap.get(cellKey(gx + 1, gz))!;
          const i01 = vertMap.get(cellKey(gx, gz + 1))!;
          const i11 = vertMap.get(cellKey(gx + 1, gz + 1))!;
          indices[io++] = i00;
          indices[io++] = i11;
          indices[io++] = i10;
          indices[io++] = i00;
          indices[io++] = i01;
          indices[io++] = i11;
        }
        indices[io++] = numVerts;
        indices[io++] = numVerts + 2;
        indices[io++] = numVerts + 1;
        indices[io++] = numVerts;
        indices[io++] = numVerts + 3;
        indices[io++] = numVerts + 2;

        const underlayGeo = new THREE.BufferGeometry();
        underlayGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        underlayGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
        underlayGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        underlayGeo.setIndex(new THREE.BufferAttribute(indices, 1));
        underlayGeo.computeBoundingSphere();

        const underlayMat = new THREE.MeshLambertMaterial({
          name: 'glb-ground-underlay',
          color: 0xffffff,
          vertexColors: true,
          side: THREE.DoubleSide,
          fog: true,
          polygonOffset: true,
          polygonOffsetFactor: 2,
          polygonOffsetUnits: 2,
        });
        grassMats.push({ mat: underlayMat, origColor: underlayMat.color.clone() });

        const underlayMesh = new THREE.Mesh(underlayGeo, underlayMat);
        underlayMesh.name = 'glb-ground-underlay-skirt';
        underlayMesh.castShadow = false;
        underlayMesh.receiveShadow = true;
        return underlayMesh;
      };

      const groundUnderlayMesh = buildGroundUnderlayMesh();
      if (groundUnderlayMesh) {
        root.add(groundUnderlayMesh);
      }

      loadedRoot = root;
      // Store 5 overhead floodlight anchor coordinates along start/finish & key corners (driven by RacingEngine's permanent light pool)
      const poolFracs = [0.0, 0.035, 0.25, 0.55, 0.85];
      for (const frac of poolFracs) {
        const pt = corridorPts[Math.floor(frac * corridorPts.length) % corridorPts.length];
        if (!pt) continue;
        nightLightAnchors.push([pt.x, pt.y + 18, pt.z]);
      }
      // Freeze static world matrices so Three.js does zero per-frame matrix math on circuit meshes
      root.traverse((obj) => {
        obj.matrixAutoUpdate = false;
        obj.updateMatrix();
      });
      group.add(root);
      group.matrixAutoUpdate = false;
      group.updateMatrix();
      applyTimeOfDay(currentMode);
      const finalizeReady = (): void => {
        cleanupBuildCaches();
        if (disposed || ready) return;
        ready = true;
        console.info(
          `[${cfg.name}] Geladen! Meshes: ${meshCount} | Tris: ${Math.round(totalTris).toLocaleString()} | GroundTris: ${tris.length.toLocaleString()} | WallSegs: ${wallIndex.getSegmentCount().toLocaleString()} | GridCells: ${grid.size.toLocaleString()} | Spawn: (${spawnPoint.x.toFixed(1)}, ${spawnPoint.y.toFixed(2)}, ${spawnPoint.z.toFixed(1)})`,
        );
        onReady?.(spawnPoint);
      };

      if (circuitId === 'imola') {
        extraPropsHandle = loadImolaTracksideDetails({
          parentGroup: group,
          corridorPts,
          queryGround,
          raycastWall,
          registerWallSegments: registerPropWallSegments,
          loader,
          maxAnisotropy,
          foliageMats,
          guardrailMats,
          onLoaded: () => {
            cleanupBuildCaches();
            if (disposed) return;
            applyTimeOfDay(currentMode);
            finalizeReady();
          },
          onLoadError: () => {
            cleanupBuildCaches();
            if (disposed) return;
            finalizeReady();
          },
          onSettled: () => {
            cleanupBuildCaches();
            releaseDracoOnce();
          },
        });
      } else {
        releaseDracoOnce();
        finalizeReady();
      }
    },
    undefined,
    (err) => {
      cleanupBuildCaches();
      releaseDracoOnce();
      if (disposed) return;
      console.error(`[${cfg.name}] Fehler beim Laden von ${cfg.path}:`, err);
      onError?.(err);
    },
  );

  function resolveCornerCollision(
    x: number,
    z: number,
    carX?: number,
    carZ?: number,
    carY?: number,
  ): OpenWorldCornerHit | null {
    const refCarX = typeof carX === 'number' && Number.isFinite(carX) ? carX : lastCarX;
    const refCarZ = typeof carZ === 'number' && Number.isFinite(carZ) ? carZ : lastCarZ;
    const refCarY = typeof carY === 'number' && Number.isFinite(carY) ? carY : lastGroundY;

    // 1. Real 3D barrier, pit wall, guardrail, fence & building segment collision (O(1) spatial grid)
    const wallHit = wallIndex.resolveCorner(x, z, refCarX, refCarZ, refCarY);
    if (wallHit) return wallHit;

    // 2. Outer map-bounds containment
    if (x < worldBounds.minX) return { pen: worldBounds.minX - x, nx: 1, nz: 0 };
    if (x > worldBounds.maxX) return { pen: x - worldBounds.maxX, nx: -1, nz: 0 };
    if (z < worldBounds.minZ) return { pen: worldBounds.minZ - z, nx: 0, nz: 1 };
    if (z > worldBounds.maxZ) return { pen: z - worldBounds.maxZ, nx: 0, nz: -1 };

    return null;
  }

  function raycastWall(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number,
  ): OpenWorldWallRayHit | null {
    return wallIndex.raycast(ox, oy, oz, dx, dz, maxDist);
  }

  const SEAM_PROBE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
    [0.35, 0],
    [-0.35, 0],
    [0, 0.35],
    [0, -0.35],
  ];

  function hasGroundAt(x: number, z: number, refY?: number): boolean {
    const ry = typeof refY === 'number' && Number.isFinite(refY) ? refY : lastGroundY;
    const hit = queryGround(x, z, ry, false);
    if (hit !== null && Math.abs(hit.groundY - ry) < 8.0) return true;
    // Bridge quantized micro-seams (5-25 cm cracks between asphalt, concrete drainage gutters, and grass)
    // without masking real off-map voids.
    for (let i = 0; i < SEAM_PROBE_OFFSETS.length; i++) {
      const [ox, oz] = SEAM_PROBE_OFFSETS[i];
      const sideHit = queryGround(x + ox, z + oz, ry, false);
      if (sideHit !== null && Math.abs(sideHit.groundY - ry) < 8.0) return true;
    }
    return false;
  }

  function snapPointToRoadAsphalt(
    x: number,
    z: number,
    hintY: number,
    rx: number,
    rz: number,
  ): { x: number; y: number; z: number } | null {
    const direct = queryGround(x, z, hintY, false);
    if (direct && direct.surface === 'asphalt') {
      return { x, y: direct.groundY, z };
    }
    for (let step = 1; step <= 14; step++) {
      for (const sign of [1, -1]) {
        const d0 = step * sign;
        const px = x + rx * d0;
        const pz = z + rz * d0;
        const h = queryGround(px, pz, hintY, false);
        if (h && h.surface === 'asphalt') {
          // Walk up to +-10m from first hit to center inside contiguous asphalt span
          let lo = d0;
          for (let k = 1; k <= 10; k++) {
            const hk = queryGround(x + rx * (d0 - k), z + rz * (d0 - k), h.groundY, false);
            if (!hk || hk.surface !== 'asphalt') break;
            lo = d0 - k;
          }
          let hi = d0;
          for (let k = 1; k <= 10; k++) {
            const hk = queryGround(x + rx * (d0 + k), z + rz * (d0 + k), h.groundY, false);
            if (!hk || hk.surface !== 'asphalt') break;
            hi = d0 + k;
          }
          const midD = (lo + hi) * 0.5;
          const mx = x + rx * midD;
          const mz = z + rz * midD;
          const hm = queryGround(mx, mz, h.groundY, false);
          return { x: mx, y: hm ? hm.groundY : h.groundY, z: mz };
        }
      }
    }
    return null;
  }

  return {
    circuitId,
    group,
    collider: {
      sampleGround,
      sampleGroundPure,
      resolveCornerCollision,
      raycastWall,
      hasGroundAt,
      getMinTrackY: () => minTrackY,
      snapPointToRoadAsphalt,
      isMainRoadAsphalt,
      getDistrictName: (x, z) => cfg.getSectorName(x, z),
      enforceSplineBarrier: true,
    },
    getSpawn: () => spawnPoint,
    isReady: () => ready,
    getMinimapSnapshot: () => minimapSnapshot,
    getNightLightAnchors: () => nightLightAnchors,
    setTimeOfDay: applyTimeOfDay,
    dispose: () => {
      disposed = true;
      extraPropsHandle?.dispose();
      extraPropsHandle = null;
      cleanupBuildCaches();
      asphaltDetailTex.dispose();
      grassDetailTex.dispose();
      tris.length = 0;
      grid.clear();
      wallIndex.clear();
      roadMats.length = 0;
      rubberGrooveMats.length = 0;
      guardrailMats.length = 0;
      foliageMats.length = 0;
      grassMats.length = 0;
      buildingWindowMats.length = 0;
      floodlightMats.length = 0;
      nightLightAnchors.length = 0;
      signalLightMats.length = 0;
      displayMats.length = 0;
      if (loadedRoot) {
        disposeObject3DResources(loadedRoot);
        group.remove(loadedRoot);
        loadedRoot = null;
      }
    },
  };
}
