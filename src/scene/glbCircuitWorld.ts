import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { SurfaceType } from '../sim/track';
import { GLB_CIRCUIT_CONTROL_POINTS } from '../sim/glbCircuitLines';
import { OpenWorldCornerHit, OpenWorldGroundSample, OpenWorldWallRayHit } from '../sim/vehiclePhysics';
import type { TimeOfDayMode } from './skyShader';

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
]);
const HUNGARORING_CURB = new Set([
  'drs_floor_a_01.001_2',
  'drs_floor_a_01.001_56',
  'drs_floor_a_01.001_6',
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
      matName === 'drs_floor_a_01.001_77' || matName === 'drs_floor_a_01.001_90',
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
      if (/^(asph|groove|line|road-ext)/i.test(matName)) return 'asphalt';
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
      if (/^(grass|top2)/i.test(matName)) return 'grass';
      return null;
    },
    isExcludedFromBarriers: (matName) =>
      /^(trees|flag|marshall|cameraman|MB_Sprinter|tractor|Gazebo_Tent|bridges|bridge\.|NewBridge|ADV_add|miscalpha|Hotel|Transparent|TV_Stuff|tyreswall\.001)/i.test(matName),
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
    path: '/models/imola_2024.glb?v=1',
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
      /^(trees_new2|it_pines|driver_suit|driver_face|Vehicles|Parasol|Digiflag_pole|f40|bronze|track_bridges|bridges_sponsor|bridges\.|StartBridge|glob_logos|red_light|green_light|lightmat|podium)/i.test(matName),
    getSectorName: (x, z) => {
      if (z < -250 && x > -100 && x < 500) return 'START-ZIEL / TAMBURELLO';
      if (x < -420) return 'TOSA / PIRATELLA';
      if (x < 120 && z > -150) return 'ACQUE MINERALI';
      if (x >= 120 && z > 80) return 'VARIANTE ALTA';
      if (x >= 520) return 'RIVAZZA';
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
      // Subtle aggregate heightfield combining crisp stone flecks & bituminous patches
      const h = Math.max(0, Math.min(1, macro * 0.22 + mid * 0.26 + fine * 0.26 + grit * 0.26));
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

      const nx = Math.max(-1, Math.min(1, (hL - hR) * 2.6));
      const ny = Math.max(-1, Math.min(1, (hU - hD) * 2.6));
      const rough = Math.max(0, Math.min(1, 0.28 + h * 0.56));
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
  cacheTag: string,
): void {
  mat.customProgramCacheKey = () => `glb-asphalt-detail-${cacheTag}`;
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
vec4 asphFine = texture2D(uAsphDetail, vAsphaltWorldPos.xz * 0.28);
float asphMacro = texture2D(uAsphDetail, vAsphaltWorldPos.xz * 0.055).r;
vec2 asphPatchUv = mat2(0.80, -0.60, 0.60, 0.80) * (vAsphaltWorldPos.xz * 0.014);
float asphPatch = texture2D(uAsphDetail, asphPatchUv).r;
float asphTar = texture2D(uAsphDetail, mat2(0.62, 0.78, -0.78, 0.62) * (vAsphaltWorldPos.xz * 0.036)).g;
float asphGrain = mix(asphFine.r, asphMacro, 0.26);
vec3 asphTone = mix(vec3(0.92, 0.94, 0.99), vec3(1.05, 1.01, 0.96), asphPatch);
float asphWear = mix(0.90, 1.05, asphTar);
diffuseColor.rgb *= mix(0.56, 0.96, asphGrain) * asphTone * asphWear * 0.86;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + (asphFine.g - 0.5) * 0.40 - (1.0 - asphMacro) * 0.12 + (asphPatch - 0.5) * 0.16 - (0.5 - asphTar) * 0.08, 0.30, 0.94);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
vec2 asphN = asphFine.ba * 2.0 - 1.0;
normal = normalize(normal + (viewMatrix * vec4(asphN.x, 0.0, asphN.y, 0.0)).xyz * 0.48);`,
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
vec4 curbFine = texture2D(uCurbDetail, vCurbWorldPos.xz * 0.42);
float curbScuff = texture2D(uCurbDetail, mat2(0.75, -0.66, 0.66, 0.75) * (vCurbWorldPos.xz * 0.09)).r;
float curbWeath = mix(0.84, 1.06, curbFine.r) * mix(0.88, 1.03, curbScuff);
diffuseColor.rgb *= curbWeath;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + (curbFine.g - 0.5) * 0.28 + (curbScuff - 0.5) * 0.10, 0.45, 0.96);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
vec2 curbN = curbFine.ba * 2.0 - 1.0;
normal = normalize(normal + (viewMatrix * vec4(curbN.x, 0.0, curbN.y, 0.0)).xyz * 0.18);`,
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
 * R = fine grass blade / clump contrast (0..1)
 * G = broad meadow / dry-straw warmth variation (0..1)
 * B = soft micro-AO shadow pockets (0..1)
 */
function createGrassMicroDetailTexture(maxAnisotropy: number): THREE.DataTexture {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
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
  const gMid = makeGrid(48);
  const gFine = makeGrid(128);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = sample(gMacro, 12, u, v);
      const mid = sample(gMid, 48, u, v);
      const fine = sample(gFine, 128, u, v);
      const blade = rand();
      const idx = (y * size + x) * 4;
      const bladeVal = Math.max(0, Math.min(1, mid * 0.25 + fine * 0.40 + blade * 0.35));
      const patchVal = Math.max(0, Math.min(1, macro * 0.65 + mid * 0.35));
      const aoVal = Math.max(0, Math.min(1, 0.35 + macro * 0.35 + fine * 0.30));
      data[idx] = Math.round(bladeVal * 255);
      data[idx + 1] = Math.round(patchVal * 255);
      data[idx + 2] = Math.round(aoVal * 255);
      data[idx + 3] = 255;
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
 * Injects world-space multi-scale grass blade contrast, dry-straw meadow variation, and micro-AO
 * onto trackside grass & embankment MeshLambertMaterials with zero extra geometry or draw calls.
 */
function attachWorldSpaceGrassDetail(
  mat: THREE.MeshLambertMaterial,
  grassTex: THREE.DataTexture,
  cacheTag: string,
): void {
  mat.customProgramCacheKey = () => `glb-grass-detail-${cacheTag}`;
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

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uGrassDetail;
varying vec3 vGrassWorldPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 gFine = texture2D(uGrassDetail, vGrassWorldPos.xz * 0.24).rgb;
vec2 gRotUv = mat2(0.80, -0.60, 0.60, 0.80) * (vGrassWorldPos.xz * 0.032);
vec3 gMacro = texture2D(uGrassDetail, gRotUv).rgb;
float gMeadow = texture2D(uGrassDetail, vGrassWorldPos.xz * 0.011).g;
float gBlade = mix(gFine.r, gMacro.r, 0.30);
float gDry = smoothstep(0.46, 0.86, gMacro.g);
float gAo = mix(0.76, 1.12, gFine.b * 0.65 + gMacro.b * 0.35);
vec3 gTint = mix(vec3(0.88, 1.04, 0.84), vec3(1.10, 1.00, 0.78), gDry * 0.55);
vec3 gMeadowTint = mix(vec3(0.90, 0.98, 0.88), vec3(1.06, 1.02, 0.86), gMeadow);
diffuseColor.rgb *= mix(0.80, 1.16, gBlade) * gAo * gTint * gMeadowTint;`,
      );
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
  let blenderPropsGroup: THREE.Group | null = null;
  let rubberRibbonTex: THREE.CanvasTexture | null = null;
  let currentMode: TimeOfDayMode = 'afternoon';
  let spawnPoint: GlbCircuitSpawnPoint = { ...cfg.spawnSeed };
  let worldBounds = { minX: -1200, maxX: 1200, minZ: -1200, maxZ: 1200 };
  let minimapSnapshot: GlbCircuitMinimapSnapshot | null = null;

  const roadMats: THREE.MeshStandardMaterial[] = [];
  const rubberGrooveMats: THREE.MeshStandardMaterial[] = [];
  const guardrailMats: THREE.MeshStandardMaterial[] = [];
  const foliageMats: THREE.MeshLambertMaterial[] = [];
  const grassMats: Array<{ mat: THREE.MeshLambertMaterial; origColor: THREE.Color }> = [];
  const buildingWindowMats: Array<THREE.MeshLambertMaterial | THREE.MeshStandardMaterial> = [];
  const floodlightMats: THREE.MeshLambertMaterial[] = [];
  const nightLightAnchors: Array<[number, number, number]> = [];
  const asphaltDetailTex = createAsphaltMicroDetailTexture(maxAnisotropy);
  const grassDetailTex = createGrassMicroDetailTexture(maxAnisotropy);
  const tris: GroundTri[] = [];
  const grid = new Map<number, number[]>();
  const wallSegs: WallSeg[] = [];
  const wallGrid = new Map<number, number[]>();
  const wallDedup = new Set<string>();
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
      mode === 'night' ? 0.55 : mode === 'overcast' ? 0.68 : mode === 'golden' ? 0.66 : 0.72;
    const envInt =
      mode === 'night' ? 1.20 : mode === 'overcast' ? 0.98 : mode === 'golden' ? 1.05 : 0.85;
    const metal = mode === 'night' ? 0.14 : mode === 'overcast' ? 0.06 : 0.04;
    for (const m of roadMats) {
      if (!m.roughnessMap) m.roughness = rough;
      m.metalness = metal;
      m.envMapIntensity = envInt;
    }
    const grooveRough =
      mode === 'night' ? 0.42 : mode === 'golden' ? 0.46 : mode === 'overcast' ? 0.50 : 0.54;
    const grooveEnv =
      mode === 'night' ? 1.15 : mode === 'golden' ? 1.05 : mode === 'overcast' ? 0.98 : 0.90;
    for (const gm of rubberGrooveMats) {
      if (!gm.roughnessMap) gm.roughness = grooveRough;
      gm.envMapIntensity = grooveEnv;
    }
    const railEnv =
      mode === 'night' ? 0.65 : mode === 'golden' ? 0.90 : mode === 'overcast' ? 0.82 : 0.78;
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
    // Mute trackside grass at night so headlight beams never turn runoff edges neon green
    for (const gm of grassMats) {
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
    // Subtle warm interior glow in pit buildings / race control windows
    // Spa uses large untextured window panes (Glass.005), so keep sunset glow softer to preserve sky reflections
    const winEm =
      mode === 'night'
        ? circuitId === 'spa'
          ? 0.36
          : 0.50
        : mode === 'golden'
          ? circuitId === 'spa'
            ? 0.05
            : 0.16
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
  }

  function registerGroundMesh(mesh: THREE.Mesh, surface: SurfaceType): void {
    const geo = mesh.geometry;
    if (!geo) return;
    const pos = geo.getAttribute('position');
    if (!pos) return;
    const idx = geo.index;
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    const mw = mesh.matrixWorld;
    const priority = SURFACE_PRIORITY[surface];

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
      if (Math.abs(ny) <= (surface === 'curb' ? 0.62 : 0.30)) continue;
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
          const t = d1 / Math.max(1e-6, d1 - d2);
          out.push([p1[0] + (p2[0] - p1[0]) * t, planeY, p1[2] + (p2[2] - p1[2]) * t]);
        } else if (!in1 && in2) {
          const t = d1 / Math.max(1e-6, d1 - d2);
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
      let hitsCorridor = false;
      const samples = Math.max(2, Math.ceil(segLen / 2.5));
      for (let si = 0; si <= samples; si++) {
        const f = si / samples;
        if (isInsideDrivableCorridor(pAx + (pBx - pAx) * f, pAz + (pBz - pAz) * f)) {
          hitsCorridor = true;
          break;
        }
      }
      if (hitsCorridor) continue;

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
      if (wallDedup.has(dKey)) continue;
      wallDedup.add(dKey);

      const si = wallSegs.length;
      wallSegs.push({
        ax: pAx,
        az: pAz,
        bx: pBx,
        bz: pBz,
        nx: -(pBz - pAz) / segLen,
        nz: (pBx - pAx) / segLen,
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
    }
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

  // Load GLB
  const draco = new DRACOLoader();
  draco.setDecoderPath('/draco/');
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);

  function loadPropGltf(url: string): Promise<THREE.Group | null> {
    return new Promise((resolve) => {
      loader.load(
        url,
        (g) => resolve(g.scene),
        undefined,
        () => resolve(null),
      );
    });
  }
  const trackPropsPackPromise = loadPropGltf('/models/track/track_props_pack.glb');

  loader.load(
    cfg.path,
    (gltf) => {
      if (disposed) return;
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
      let shadowCasterCount = 0;
      const tmpV = new THREE.Vector3();
      const meshBox = new THREE.Box3();
      const meshSize = new THREE.Vector3();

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
        let hasGrooveDecal = false;
        let hasLineMarking = false;
        let hasSkyMat = false;
        let hasFoliageMesh = false;
        let hasNonCutoutTransparent = false;
        let hasArchOrBarrierName = /(guard|armco|metalrail|rail_met|wall|concrete|stand|grand|pit|tower|build|kerb|curb|bridge|gantry)/i.test(
          mesh.name || '',
        );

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

          const localIsGrooveDecal =
            /^groove/i.test(mName) ||
            (circuitId === 'hungaroring' && /^drs_floor_a_01\.001_(10|11|12)$/.test(mName));
          const localIsLineMarking = /^line\.005$/i.test(mName);
          const localIsSky = /sky|dome|cloud|horizon_bg/i.test(mName) || /sky|dome/i.test(mesh.name || '');
          const localIsFoliage =
            /tree|bush|hedge|bbgrass|it_pines|drs_floor_a_01\.001_77|^Dado_LW_041_(68|47|5)$/i.test(mName);
          if (localIsGrooveDecal) hasGrooveDecal = true;
          if (localIsLineMarking) hasLineMarking = true;
          if (localIsSky) hasSkyMat = true;
          if (localIsFoliage) hasFoliageMesh = true;
          if (
            /(guard|armco|metalrail|rail_met|wall|concrete|stand|grand|pit|tower|build|kerb|curb|bridge|gantry)/i.test(
              mName,
            )
          ) {
            hasArchOrBarrierName = true;
          }

          let outMat = matCache.get(m);
          if (!outMat) {
            const isRoadPbr = role === 'asphalt' || role === 'curb';
            const isGrooveDecal = localIsGrooveDecal;
            const isHungaroringCrackDecal =
              circuitId === 'hungaroring' && mName === 'drs_floor_a_01.001_12';
            const isHungaroringArmco =
              circuitId === 'hungaroring' && mName === 'drs_floor_a_01.001_8';
            const isSpaArmco = circuitId === 'spa' && /^grails\.005$/i.test(mName);
            const isHungaroringGlass =
              circuitId === 'hungaroring' &&
              (mName === 'drs_floor_a_01.001' || mName === 'drs_floor_a_01.001_29');
            const isSpaGlass =
              circuitId === 'spa' && /^(Glass|Glass-blend|glasswall)\.005$/i.test(mName);
            const isLineMarking = localIsLineMarking;
            const isFoliageMat = localIsFoliage;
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
            const aniso = isRoadPbr || role === 'gravel' || isPrimaryAsphalt
              ? Math.max(1, maxAnisotropy)
              : Math.min(4, Math.max(1, maxAnisotropy));

            for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'emissiveMap'] as const) {
              const t = m[key];
              if (t && t.isTexture) {
                t.anisotropy = aniso;
              }
            }

            if (isRoadPbr || isPrimaryAsphalt) {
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
                } else {
                  m.opacity = 0.72;
                }
                m.polygonOffset = true;
                m.polygonOffsetFactor = isHungaroringCrackDecal ? -1.2 : -1;
                m.polygonOffsetUnits = -1;
              }
              if (isSecondaryAsphalt) {
                m.color.setRGB(0.55, 0.55, 0.57);
              }
              if (isPrimaryAsphalt) {
                attachWorldSpaceAsphaltDetail(m, asphaltDetailTex, `${circuitId}-${mName}`);
              } else if (role === 'curb') {
                attachWorldSpaceCurbDetail(m, asphaltDetailTex);
              }
              if (isGrooveDecal && !isHungaroringCrackDecal) {
                m.envMapIntensity = 0.90;
                rubberGrooveMats.push(m);
              } else if ((role === 'asphalt' || isPrimaryAsphalt) && !isGrooveDecal) {
                roadMats.push(m);
              }
              outMat = m;
            } else if ((/(guard|armco|metalrail|rail_met)/i.test(mName) || isHungaroringArmco || isSpaArmco) && !isCutoutScenery) {
              // Keep metallic Armco guardrails as lightweight MeshStandardMaterial for authentic sunlit sheen
              const isTunedArmco = isHungaroringArmco || isSpaArmco;
              m.metalness = isTunedArmco ? 0.58 : 0.55;
              m.roughness = isTunedArmco ? 0.40 : 0.44;
              m.envMapIntensity = isTunedArmco ? 0.78 : 0.65;
              guardrailMats.push(m);
              outMat = m;
            } else if (isHungaroringGlass || isSpaGlass) {
              // Keep architectural glass as lightweight reflective MeshStandardMaterial
              m.metalness = 0.28;
              m.roughness = isSpaGlass ? 0.18 : 0.22;
              m.envMapIntensity = isSpaGlass ? 0.90 : 0.85;
              if (mName === 'drs_floor_a_01.001') {
                // Eliminate z-fighting against coplanar concrete shell (drs_floor_a_01.001_47) on Millennium Tower
                m.polygonOffset = true;
                m.polygonOffsetFactor = -1.5;
                m.polygonOffsetUnits = -2;
              } else if (isSpaGlass && (mName === 'Glass.005' || mName === 'Glass-blend.005')) {
                m.transparent = true;
                m.depthWrite = false;
                m.opacity = mName === 'Glass.005' ? 0.62 : 0.50;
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
              const lambert = new THREE.MeshLambertMaterial({
                name: m.name,
                color: isDiss
                  ? new THREE.Color(0x2b3038)
                  : m.color
                    ? m.color.clone()
                    : new THREE.Color(0xffffff),
                map: m.map ?? null,
                alphaMap: m.alphaMap ?? null,
                emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0x000000),
                emissiveMap: m.emissiveMap ?? null,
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
                side: isCutoutScenery || /flag|alpha_test/i.test(mName) ? THREE.DoubleSide : m.side,
                fog: true,
              });
              if (!isCutoutScenery && role === 'grass') {
                attachWorldSpaceGrassDetail(lambert, grassDetailTex, `${circuitId}-${mName}`);
                grassMats.push({ mat: lambert, origColor: lambert.color.clone() });
              } else if (!isCutoutScenery && role === 'gravel') {
                attachWorldSpaceGravelDetail(lambert, asphaltDetailTex);
              }
              if (isFoliageMat) {
                foliageMats.push(lambert);
              } else if (role === null) {
                if (/window|glass|vitre|fenetre|pit.*glass|tower|booth|control/i.test(mName)) {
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
          if (outMat.transparent && (outMat.alphaTest ?? 0) <= 0) {
            hasNonCutoutTransparent = true;
          }
          nextMats.push(outMat);
        }

        mesh.material = Array.isArray(mesh.material) ? nextMats : (nextMats[0] ?? mesh.material);

        // Selective shadow casting on real 3D trackside structures (gantries, grandstands, pit buildings, walls, trees)
        // Skip flat ground, decals, sky domes, transparent glass/proxy planes, and massive distant backdrop terrain.
        let isVerticalStructure = false;
        if (
          geo &&
          surfaceRole === null &&
          !hasGrooveDecal &&
          !hasLineMarking &&
          !hasSkyMat &&
          !hasNonCutoutTransparent
        ) {
          if (!geo.boundingBox) geo.computeBoundingBox();
          if (geo.boundingBox) {
            meshBox.copy(geo.boundingBox).applyMatrix4(mesh.matrixWorld);
            meshBox.getSize(meshSize);
            if (meshSize.y > 0.55 && meshSize.y < 85 && Math.max(meshSize.x, meshSize.z) < 220) {
              isVerticalStructure = true;
              mesh.castShadow = true;
              shadowCasterCount++;
            }
          }
        }
        // Receive soft PCF shadows on road, curbs, barriers, and solid vertical architecture (never cutout foliage)
        mesh.receiveShadow =
          surfaceRole !== null ||
          hasArchOrBarrierName ||
          (isVerticalStructure && !hasFoliageMesh);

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
            } else if (mats.some((rm) => rm && /tree|bush|hedge|bbgrass|drs_floor_a_01\.001_77/i.test((rm as THREE.MeshStandardMaterial).name || ''))) {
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
          registerGroundMesh(mesh, surfaceRole);
        } else if (geo) {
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
      wallDedup.clear();
      corridorGrid.clear();
      startGridPts.length = 0;
      nightLightAnchors.length = 0;
      // Free replaced MeshStandardMaterials without touching shared textures
      unusedSrcMats.forEach((m) => m.dispose());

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
      ready = true;

      console.info(
        `[${cfg.name}] Geladen! Meshes: ${meshCount} | ShadowCasters: ${shadowCasterCount} | Tris: ${Math.round(totalTris).toLocaleString()} | GroundTris: ${tris.length.toLocaleString()} | WallSegs: ${wallSegs.length.toLocaleString()} | GridCells: ${grid.size.toLocaleString()} | Spawn: (${spawnPoint.x.toFixed(1)}, ${spawnPoint.y.toFixed(2)}, ${spawnPoint.z.toFixed(1)})`,
      );
      void attachBlenderTrackProps(spawnPoint);
      onReady?.(spawnPoint);
    },
    undefined,
    (err) => {
      console.error(`[${cfg.name}] Fehler beim Laden von ${cfg.path}:`, err);
      onError?.(err);
    },
  );

  interface ArcSample {
    x: number;
    y: number;
    z: number;
    tx: number;
    tz: number;
    rx: number;
    rz: number;
    dist: number;
    curvature: number;
  }

  function createIdealLineRubberAlphaTexture(): THREE.CanvasTexture {
    const w = 128;
    const h = 64;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    let seed = 918273;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const streakNoise = new Float32Array(w);
    for (let x = 0; x < w; x++) streakNoise[x] = 0.85 + 0.15 * rand();

    for (let y = 0; y < h; y++) {
      const v = y / h;
      const longWave = 0.88 + 0.12 * Math.sin(v * Math.PI * 6.0);
      for (let x = 0; x < w; x++) {
        const u = x / (w - 1);
        const edgeFade = Math.sin(u * Math.PI);
        const softEdge = Math.pow(Math.max(0, edgeFade), 1.35);
        // Subtle dual-tire racing groove concentration near u = 0.27 & u = 0.73
        const dL = (u - 0.27) / 0.19;
        const dR = (u - 0.73) / 0.19;
        const groove = 0.42 + 0.58 * Math.min(1, Math.exp(-dL * dL) + Math.exp(-dR * dR));
        const val = Math.max(0, Math.min(1, softEdge * groove * streakNoise[x] * longWave));
        const byte = Math.round(val * 255);
        const idx = (y * w + x) * 4;
        img.data[idx] = byte;
        img.data[idx + 1] = byte;
        img.data[idx + 2] = byte;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = Math.max(1, Math.min(4, maxAnisotropy));
    tex.needsUpdate = true;
    return tex;
  }

  function buildCorridorArcSamples(spawn: GlbCircuitSpawnPoint, stepM = 4.0): ArcSample[] {
    const n = corridorPts.length;
    if (n < 4) return [];
    let startIdx = 0;
    let bestSq = Infinity;
    for (let i = 0; i < n; i++) {
      const dx = corridorPts[i].x - spawn.x;
      const dz = corridorPts[i].z - spawn.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        startIdx = i;
      }
    }
    const fSin = Math.sin(spawn.heading);
    const fCos = Math.cos(spawn.heading);
    const p0 = corridorPts[startIdx];
    const pNext = corridorPts[(startIdx + 1) % n];
    const dirSign = (pNext.x - p0.x) * fSin + (pNext.z - p0.z) * fCos >= 0 ? 1 : -1;

    const ordered: Array<{ x: number; y: number; z: number }> = [];
    for (let k = 0; k < n; k++) {
      ordered.push(corridorPts[(startIdx + k * dirSign + n * 2) % n]);
    }
    ordered.push(ordered[0]);

    const samples: ArcSample[] = [];
    let accum = 0;
    let nextEmit = 0;
    for (let i = 0; i < ordered.length - 1; i++) {
      const a = ordered[i];
      const b = ordered[i + 1];
      const segDx = b.x - a.x;
      const segDz = b.z - a.z;
      const segLen = Math.hypot(segDx, segDz);
      if (segLen < 1e-4) continue;
      const tx = segDx / segLen;
      const tz = segDz / segLen;
      const rx = -tz;
      const rz = tx;

      while (nextEmit <= accum + segLen) {
        const t = (nextEmit - accum) / segLen;
        samples.push({
          x: a.x + segDx * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + segDz * t,
          tx,
          tz,
          rx,
          rz,
          dist: nextEmit,
          curvature: 0,
        });
        nextEmit += stepM;
      }
      accum += segLen;
    }

    const m = samples.length;
    for (let i = 0; i < m; i++) {
      const prev = samples[(i - 2 + m) % m];
      const next = samples[(i + 2) % m];
      const turn = Math.abs(prev.tx * next.tz - prev.tz * next.tx);
      samples[i].curvature = Math.min(1, turn * 3.5);
    }
    return samples;
  }

  function minDistToCorridor(x: number, z: number): number {
    const n = corridorPts.length;
    let bestSq = Infinity;
    for (let i = 0; i < n; i++) {
      const a = corridorPts[i];
      const b = corridorPts[(i + 1) % n];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abLenSq = abx * abx + abz * abz;
      if (abLenSq < 1e-6) continue;
      let t = ((x - a.x) * abx + (z - a.z) * abz) / abLenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const dx = x - (a.x + abx * t);
      const dz = z - (a.z + abz * t);
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) bestSq = dSq;
    }
    return Math.sqrt(bestSq);
  }

  function minDistToWalls(x: number, z: number, searchRadius = 5.0): number {
    if (wallSegs.length === 0) return Infinity;
    const gx0 = Math.floor((x - searchRadius) / WALL_CELL_SIZE);
    const gx1 = Math.floor((x + searchRadius) / WALL_CELL_SIZE);
    const gz0 = Math.floor((z - searchRadius) / WALL_CELL_SIZE);
    const gz1 = Math.floor((z + searchRadius) / WALL_CELL_SIZE);
    let bestSq = Infinity;
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const bucket = wallGrid.get(cellKey(gx, gz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const seg = wallSegs[bucket[i]];
          const sdx = seg.bx - seg.ax;
          const sdz = seg.bz - seg.az;
          const lenSq = sdx * sdx + sdz * sdz;
          if (lenSq < 1e-6) continue;
          let t = ((x - seg.ax) * sdx + (z - seg.az) * sdz) / lenSq;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const dx = x - (seg.ax + sdx * t);
          const dz = z - (seg.az + sdz * t);
          const dSq = dx * dx + dz * dz;
          if (dSq < bestSq) bestSq = dSq;
        }
      }
    }
    return Math.sqrt(bestSq);
  }

  function buildIdealLineRibbon(samples: ArcSample[], parent: THREE.Group): number {
    if (samples.length < 4) return 0;
    const halfW = 1.65;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    let vCount = 0;
    let quadCount = 0;

    for (let i = 0; i < samples.length; i++) {
      const a = samples[i];
      const b = samples[(i + 1) % samples.length];
      if (Math.hypot(b.x - a.x, b.z - a.z) > 16) continue;

      const alx = a.x - a.rx * halfW;
      const alz = a.z - a.rz * halfW;
      const arx = a.x + a.rx * halfW;
      const arz = a.z + a.rz * halfW;
      const blx = b.x - b.rx * halfW;
      const blz = b.z - b.rz * halfW;
      const brx = b.x + b.rx * halfW;
      const brz = b.z + b.rz * halfW;

      const hAL = sampleGroundPure(alx, alz, a.y);
      const hAR = sampleGroundPure(arx, arz, a.y);
      const hBL = sampleGroundPure(blx, blz, b.y);
      const hBR = sampleGroundPure(brx, brz, b.y);
      if (
        !hAL ||
        !hAR ||
        !hBL ||
        !hBR ||
        hAL.surface !== 'asphalt' ||
        hAR.surface !== 'asphalt' ||
        hBL.surface !== 'asphalt' ||
        hBR.surface !== 'asphalt'
      ) {
        continue;
      }
      const shadeA = 1.0 - 0.35 * a.curvature;
      const shadeB = 1.0 - 0.35 * b.curvature;
      const va = a.dist * 0.08;
      const vb = b.dist * 0.08;

      positions.push(
        alx, hAL.groundY + 0.018, alz,
        arx, hAR.groundY + 0.018, arz,
        blx, hBL.groundY + 0.018, blz,
        brx, hBR.groundY + 0.018, brz,
      );
      normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      uvs.push(0, va, 1, va, 0, vb, 1, vb);
      colors.push(
        shadeA, shadeA, shadeA,
        shadeA, shadeA, shadeA,
        shadeB, shadeB, shadeB,
        shadeB, shadeB, shadeB,
      );
      indices.push(vCount, vCount + 2, vCount + 1, vCount + 1, vCount + 2, vCount + 3);
      vCount += 4;
      quadCount++;
    }

    if (quadCount === 0) return 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);

    rubberRibbonTex = createIdealLineRubberAlphaTexture();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x060709,
      alphaMap: rubberRibbonTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.34,
      roughness: 0.44,
      metalness: 0.03,
      envMapIntensity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1.5,
      polygonOffsetUnits: -2,
    });
    rubberGrooveMats.push(mat);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'IdealLine_RubberRibbon';
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.renderOrder = 1;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    parent.add(mesh);
    return quadCount;
  }

  function createInstancedFromMeshes(
    meshes: THREE.Mesh[],
    matrices: THREE.Matrix4[],
    castShadowFn: (name: string) => boolean,
    receiveShadow: boolean,
    customizeMat?: (mesh: THREE.Mesh, mat: THREE.Material) => THREE.Material,
  ): THREE.InstancedMesh[] {
    const out: THREE.InstancedMesh[] = [];
    if (matrices.length === 0) return out;
    for (const src of meshes) {
      const geo = src.geometry.clone();
      src.updateWorldMatrix(true, false);
      geo.applyMatrix4(src.matrixWorld);
      const rawMat = Array.isArray(src.material) ? src.material[0] : src.material;
      const cloned = rawMat.clone();
      const finalMat = customizeMat ? customizeMat(src, cloned) : cloned;
      const inst = new THREE.InstancedMesh(geo, finalMat, matrices.length);
      inst.name = `Inst_${src.name}`;
      inst.castShadow = castShadowFn(src.name);
      inst.receiveShadow = receiveShadow;
      for (let i = 0; i < matrices.length; i++) {
        inst.setMatrixAt(i, matrices[i]);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.frustumCulled = true;
      inst.matrixAutoUpdate = false;
      inst.updateMatrix();
      out.push(inst);
    }
    return out;
  }

  async function attachBlenderTrackProps(spawn: GlbCircuitSpawnPoint): Promise<void> {
    if (disposed) return;
    const propsGroup = new THREE.Group();
    propsGroup.name = 'Blender_TrackProps';
    blenderPropsGroup = propsGroup;

    const samples = buildCorridorArcSamples(spawn, 4.0);
    const rubberQuads = buildIdealLineRibbon(samples, propsGroup);
    group.add(propsGroup);
    propsGroup.matrixAutoUpdate = false;
    propsGroup.updateMatrix();
    propsGroup.updateMatrixWorld(true);

    const dummy = new THREE.Object3D();
    let placedGantry = 0;
    let placedCurbs = 0;
    let placedArmco = 0;
    let placedFences = 0;
    let placedTrees = 0;

    // Await single combined Blender track props pack started at T=0 alongside the circuit GLB
    const pack = await trackPropsPackPromise;
    if (disposed) return;
    if (!pack) {
      console.warn(`[${cfg.name}] track_props_pack.glb konnte nicht geladen werden (nur Ideallinien-Abrieb aktiv).`);
      return;
    }

    const gantryScene = pack.getObjectByName('Start_Gantry');
    if (gantryScene && samples.length > 10) {
      const tryDists = [155, 195, 240, 120, 300];
      for (const td of tryDists) {
        const s = samples.find((pt) => pt.dist >= td);
        if (!s) continue;
        // Probe outward until clear of road/curb AND existing barriers
        let rightLat = -1;
        let leftLat = -1;
        for (let r = 10.5; r <= 18.5; r += 0.5) {
          const px = s.x + s.rx * r;
          const pz = s.z + s.rz * r;
          const h = sampleGroundPure(px, pz, s.y);
          if (h && h.surface !== 'asphalt' && h.surface !== 'curb' && minDistToWalls(px, pz, 2.5) >= 1.2) {
            rightLat = r;
            break;
          }
        }
        for (let l = 10.5; l <= 18.5; l += 0.5) {
          const px = s.x - s.rx * l;
          const pz = s.z - s.rz * l;
          const h = sampleGroundPure(px, pz, s.y);
          if (h && h.surface !== 'asphalt' && h.surface !== 'curb' && minDistToWalls(px, pz, 2.5) >= 1.2) {
            leftLat = l;
            break;
          }
        }
        if (rightLat < 0 || leftLat < 0) continue;
        const hR = sampleGroundPure(s.x + s.rx * rightLat, s.z + s.rz * rightLat, s.y);
        const hL = sampleGroundPure(s.x - s.rx * leftLat, s.z - s.rz * leftLat, s.y);
        if (!hR || !hL || Math.abs(hR.groundY - s.y) > 4.5 || Math.abs(hL.groundY - s.y) > 4.5) continue;
        const centerLat = (rightLat - leftLat) * 0.5;
        const scaleX = Math.max(0.92, Math.min(1.45, (rightLat + leftLat) / 24.4));
        const baseY = Math.min(hR.groundY, hL.groundY, s.y) - 0.12;
        gantryScene.position.set(s.x + s.rx * centerLat, baseY, s.z + s.rz * centerLat);
        gantryScene.rotation.set(0, Math.atan2(s.tx, s.tz), 0);
        gantryScene.scale.set(scaleX, 1.0, 1.0);
        gantryScene.traverse((obj) => {
          if (!(obj as THREE.Mesh).isMesh) return;
          const m = obj as THREE.Mesh;
          const isLight = /Light/i.test(m.name);
          m.castShadow = !isLight;
          m.receiveShadow = !isLight;
          if (isLight && (m.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const lm = m.material as THREE.MeshStandardMaterial;
            lm.emissive.setHex(0xff2211);
            lm.emissiveIntensity = currentMode === 'night' ? 3.2 : 1.6;
          }
          m.matrixAutoUpdate = false;
          m.updateMatrix();
        });
        gantryScene.matrixAutoUpdate = false;
        gantryScene.updateMatrix();
        propsGroup.add(gantryScene);
        placedGantry = 1;
        break;
      }
    }

    const curbScene = pack.getObjectByName('FIA_Curb_Segment');
    if (curbScene && samples.length > 10) {
      const curbMeshes: THREE.Mesh[] = [];
      curbScene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) curbMeshes.push(obj as THREE.Mesh);
      });
      const curbMats: THREE.Matrix4[] = [];
      for (let i = 0; i < samples.length && curbMats.length < 24; i++) {
        const s = samples[i];
        if (s.dist < 14 || s.dist > 180) continue;
        let placed = false;
        for (const side of [1, -1]) {
          let lastAsphLat = -1;
          let hitEdge = false;
          let edgeY = s.y;
          for (let lat = 4.2; lat <= 11.2; lat += 0.4) {
            const px = s.x + s.rx * side * lat;
            const pz = s.z + s.rz * side * lat;
            const h = sampleGroundPure(px, pz, s.y);
            if (!h) break;
            if (h.surface === 'asphalt') {
              lastAsphLat = lat;
              edgeY = h.groundY;
            } else if (h.surface === 'curb') {
              // Existing circuit curb already present here
              lastAsphLat = -1;
              break;
            } else if (lastAsphLat > 0) {
              hitEdge = true;
              break;
            }
          }
          if (hitEdge && lastAsphLat > 0) {
            const placeLat = lastAsphLat + 0.42;
            const px = s.x + s.rx * side * placeLat;
            const pz = s.z + s.rz * side * placeLat;
            const hp = sampleGroundPure(px, pz, edgeY);
            const y = hp ? Math.min(hp.groundY, edgeY) - 0.015 : edgeY - 0.015;
            dummy.position.set(px, y, pz);
            dummy.rotation.set(0, Math.atan2(s.tx, s.tz) + (side < 0 ? Math.PI : 0), 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            curbMats.push(dummy.matrix.clone());
            placed = true;
            break;
          }
        }
        if (placed) continue;
      }
      const insts = createInstancedFromMeshes(curbMeshes, curbMats, () => false, true);
      for (const inst of insts) propsGroup.add(inst);
      placedCurbs = curbMats.length;
    }

    const armcoScene = pack.getObjectByName('Armco_Barrier');
    const fenceScene = pack.getObjectByName('Catch_Fence');
    if ((armcoScene || fenceScene) && samples.length > 10) {
      const barrierMatrices: THREE.Matrix4[] = [];
      const fenceMatrices: THREE.Matrix4[] = [];
      for (let i = 0; i < samples.length && barrierMatrices.length < 16; i++) {
        const s = samples[i];
        if (s.dist < 16 || s.dist > 340) continue;
        for (const lat of [13.5, 14.5, 12.2, 16.0]) {
          const px = s.x + s.rx * lat;
          const pz = s.z + s.rz * lat;
          if (minDistToCorridor(px, pz) < 9.2) continue;
          const h = sampleGroundPure(px, pz, s.y);
          if (!h || (h.surface !== 'grass' && h.surface !== 'gravel')) continue;
          if (minDistToWalls(px, pz, 4.0) < 2.2) continue;
          const yaw = Math.atan2(s.tx, s.tz);
          dummy.position.set(px, h.groundY - 0.06, pz);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          barrierMatrices.push(dummy.matrix.clone());

          const fx = px + s.rx * 0.55;
          const fz = pz + s.rz * 0.55;
          const fh = sampleGroundPure(fx, fz, h.groundY);
          dummy.position.set(fx, (fh ? fh.groundY : h.groundY) - 0.08, fz);
          dummy.updateMatrix();
          fenceMatrices.push(dummy.matrix.clone());
          break;
        }
      }
      if (armcoScene && barrierMatrices.length > 0) {
        const armcoMeshes: THREE.Mesh[] = [];
        armcoScene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) armcoMeshes.push(obj as THREE.Mesh);
        });
        const insts = createInstancedFromMeshes(armcoMeshes, barrierMatrices, (n) => /WBeam/i.test(n), true);
        for (const inst of insts) propsGroup.add(inst);
        placedArmco = barrierMatrices.length;
      }
      if (fenceScene && fenceMatrices.length > 0) {
        const fenceMeshes: THREE.Mesh[] = [];
        fenceScene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) fenceMeshes.push(obj as THREE.Mesh);
        });
        const insts = createInstancedFromMeshes(
          fenceMeshes,
          fenceMatrices,
          (name) => !/Mesh/i.test(name),
          true,
          (mesh, mat) => {
            if (/Mesh/i.test(mesh.name) && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
              const sm = mat as THREE.MeshStandardMaterial;
              sm.alphaTest = 0.45;
              sm.side = THREE.DoubleSide;
              sm.transparent = false;
              sm.depthWrite = true;
            }
            return mat;
          },
        );
        for (const inst of insts) propsGroup.add(inst);
        placedFences = fenceMatrices.length;
      }
    }

    if (samples.length > 10) {
      const coniferMeshes: THREE.Mesh[] = [];
      const decidMeshes: THREE.Mesh[] = [];
      const shrubMeshes: THREE.Mesh[] = [];
      const cRoot = pack.getObjectByName('Tree_Conifer');
      const dRoot = pack.getObjectByName('Tree_Deciduous');
      const sRoot = pack.getObjectByName('Shrub_Cluster');
      cRoot?.traverse((obj) => { if ((obj as THREE.Mesh).isMesh) coniferMeshes.push(obj as THREE.Mesh); });
      dRoot?.traverse((obj) => { if ((obj as THREE.Mesh).isMesh) decidMeshes.push(obj as THREE.Mesh); });
      sRoot?.traverse((obj) => { if ((obj as THREE.Mesh).isMesh) shrubMeshes.push(obj as THREE.Mesh); });

      let seed = 1337 + circuitId.length * 97;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      const collectVegMatrices = (targetCount: number, minScale: number, maxScale: number): THREE.Matrix4[] => {
        const mats: THREE.Matrix4[] = [];
        for (let attempt = 0; attempt < targetCount * 22 && mats.length < targetCount; attempt++) {
          // Bias 65% of attempts into the first 420m visible sector behind/beside start & Turn 1
          const useFront = rand() < 0.65;
          const idx = useFront
            ? Math.floor(rand() * Math.min(samples.length, 105))
            : Math.floor(rand() * samples.length);
          const s = samples[idx];
          const side = rand() < 0.62 ? 1 : -1;
          const lat = 25 + rand() * 44;
          const px = s.x + s.rx * side * lat + (rand() - 0.5) * 6;
          const pz = s.z + s.rz * side * lat + (rand() - 0.5) * 6;
          if (minDistToCorridor(px, pz) < 24.0) continue;
          const h = sampleGroundPure(px, pz, s.y);
          if (!h || h.surface !== 'grass') continue;
          if (Math.hypot(h.slopeX, h.slopeZ) > 0.65) continue;
          const sc = minScale + rand() * (maxScale - minScale);
          dummy.position.set(px, h.groundY - 0.22, pz);
          dummy.rotation.set(0, rand() * Math.PI * 2, 0);
          dummy.scale.set(sc, sc * (0.9 + rand() * 0.25), sc);
          dummy.updateMatrix();
          mats.push(dummy.matrix.clone());
        }
        return mats;
      };

      const makeLeafMat = (mesh: THREE.Mesh, mat: THREE.Material): THREE.Material => {
        if (/Foliage/i.test(mesh.name) && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = mat as THREE.MeshStandardMaterial;
          const lam = new THREE.MeshLambertMaterial({
            color: sm.color.clone(),
            map: sm.map,
            alphaTest: 0.45,
            side: THREE.DoubleSide,
          });
          foliageMats.push(lam);
          sm.dispose();
          return lam;
        }
        return mat;
      };

      const coniferMats = collectVegMatrices(22, 0.90, 1.48);
      const decidMats = collectVegMatrices(14, 0.85, 1.38);
      const shrubMats = collectVegMatrices(16, 0.78, 1.32);

      for (const inst of createInstancedFromMeshes(coniferMeshes, coniferMats, (n) => /Trunk/i.test(n), true, makeLeafMat)) {
        propsGroup.add(inst);
      }
      for (const inst of createInstancedFromMeshes(decidMeshes, decidMats, (n) => /Trunk/i.test(n), true, makeLeafMat)) {
        propsGroup.add(inst);
      }
      for (const inst of createInstancedFromMeshes(shrubMeshes, shrubMats, () => false, true, makeLeafMat)) {
        propsGroup.add(inst);
      }
      placedTrees = coniferMats.length + decidMats.length + shrubMats.length;
    }

    applyTimeOfDay(currentMode);
    propsGroup.updateMatrixWorld(true);
    console.info(
      `[${cfg.name}] Blender-Track-Props geladen | RubberQuads: ${rubberQuads} | Gantry: ${placedGantry} | Curbs: ${placedCurbs} | Armco: ${placedArmco} | Fences: ${placedFences} | Vegetation: ${placedTrees}`,
    );
  }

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
    if (wallSegs.length > 0) {
      const gx = Math.floor(x / WALL_CELL_SIZE);
      const gz = Math.floor(z / WALL_CELL_SIZE);
      const bucket = wallGrid.get(cellKey(gx, gz));
      if (bucket) {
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
        if (bestHit) return bestHit;
      }
    }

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
  }

  function hasGroundAt(x: number, z: number, refY?: number): boolean {
    const ry = typeof refY === 'number' && Number.isFinite(refY) ? refY : lastGroundY;
    const hit = queryGround(x, z, ry, false);
    return hit !== null && Math.abs(hit.groundY - ry) < 8.0;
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
      asphaltDetailTex.dispose();
      grassDetailTex.dispose();
      rubberRibbonTex?.dispose();
      rubberRibbonTex = null;
      tris.length = 0;
      grid.clear();
      wallSegs.length = 0;
      wallGrid.clear();
      wallDedup.clear();
      corridorGrid.clear();
      startGridPts.length = 0;
      nightLightAnchors.length = 0;
      const disposeSubtree = (rootObj: THREE.Object3D | null) => {
        if (!rootObj) return;
        const disposedMats = new Set<THREE.Material>();
        const disposedTex = new Set<THREE.Texture>();
        rootObj.traverse((obj) => {
          if (!(obj as THREE.Mesh).isMesh) return;
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          const list = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of list) {
            if (!mat || disposedMats.has(mat)) continue;
            disposedMats.add(mat);
            const std = mat as THREE.MeshStandardMaterial;
            for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'emissiveMap'] as const) {
              const t = std[key];
              if (t && t.isTexture && !disposedTex.has(t)) {
                disposedTex.add(t);
                t.dispose();
              }
            }
            mat.dispose();
          }
        });
        group.remove(rootObj);
      };
      disposeSubtree(blenderPropsGroup);
      blenderPropsGroup = null;
      disposeSubtree(loadedRoot);
    },
  };
}
