import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { CarRig, createChassisDeformationController } from './carMesh';
import { CockpitRaceDisplay } from './cockpitDisplay';
import { getSharedMetallicFlakeNormalMap } from './textures';
import { attachWheelBlurDisc, WheelBlurRig } from './wheelBlur';
import type { TimeOfDayMode } from './skyShader';
import type { CarModelKey } from '../sim/carSpecs';
import type { SoundProfileId } from './audioProfiles';

export type { CarModelKey };
export type CarSlotKey = CarModelKey;

export type PlayerPaintId =
  | 'rosso'
  | 'giallo'
  | 'arancio'
  | 'verde_lime'
  | 'verde'
  | 'teal'
  | 'azzurro'
  | 'blu'
  | 'viola'
  | 'magenta'
  | 'gold'
  | 'white'
  | 'grigio'
  | 'nero'
  | 'silver';

export interface PlayerPaintPreset {
  id: PlayerPaintId;
  label: string;
  swatch: string;
  paintHex: number | null;
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  envMapIntensity: number;
  lumRef: number;
}

export const PLAYER_PAINTS: readonly PlayerPaintPreset[] = [
  {
    id: 'rosso',
    label: 'Rosso Corsa',
    swatch: '#c80e1c',
    paintHex: 0xc80e1c,
    metalness: 0.20,
    roughness: 0.24,
    clearcoat: 0.82,
    clearcoatRoughness: 0.115,
    envMapIntensity: 0.82,
    lumRef: 168,
  },
  {
    id: 'giallo',
    label: 'Giallo Modena',
    swatch: '#eab308',
    paintHex: 0xebb40c,
    metalness: 0.18,
    roughness: 0.24,
    clearcoat: 0.80,
    clearcoatRoughness: 0.12,
    envMapIntensity: 0.78,
    lumRef: 168,
  },
  {
    id: 'arancio',
    label: 'Arancio Borealis',
    swatch: '#f97316',
    paintHex: 0xf46812,
    metalness: 0.24,
    roughness: 0.23,
    clearcoat: 0.82,
    clearcoatRoughness: 0.11,
    envMapIntensity: 0.82,
    lumRef: 168,
  },
  {
    id: 'verde_lime',
    label: 'Verde Mantis',
    swatch: '#65d41b',
    paintHex: 0x62cf18,
    metalness: 0.24,
    roughness: 0.23,
    clearcoat: 0.82,
    clearcoatRoughness: 0.11,
    envMapIntensity: 0.82,
    lumRef: 168,
  },
  {
    id: 'verde',
    label: 'Verde Scuro',
    swatch: '#0f5c3a',
    paintHex: 0x0f5c3a,
    metalness: 0.28,
    roughness: 0.22,
    clearcoat: 0.84,
    clearcoatRoughness: 0.105,
    envMapIntensity: 0.86,
    lumRef: 166,
  },
  {
    id: 'teal',
    label: 'Verde Ermes Teal',
    swatch: '#0d9488',
    paintHex: 0x0d9488,
    metalness: 0.34,
    roughness: 0.21,
    clearcoat: 0.84,
    clearcoatRoughness: 0.105,
    envMapIntensity: 0.86,
    lumRef: 166,
  },
  {
    id: 'azzurro',
    label: 'Azzurro California',
    swatch: '#0ea5e9',
    paintHex: 0x0ea5e9,
    metalness: 0.30,
    roughness: 0.21,
    clearcoat: 0.84,
    clearcoatRoughness: 0.105,
    envMapIntensity: 0.84,
    lumRef: 166,
  },
  {
    id: 'blu',
    label: 'Blu Corsa',
    swatch: '#1456c4',
    paintHex: 0x1556c6,
    metalness: 0.32,
    roughness: 0.22,
    clearcoat: 0.84,
    clearcoatRoughness: 0.105,
    envMapIntensity: 0.86,
    lumRef: 166,
  },
  {
    id: 'viola',
    label: 'Viola Parsifae',
    swatch: '#6d28d9',
    paintHex: 0x6b28d4,
    metalness: 0.36,
    roughness: 0.20,
    clearcoat: 0.86,
    clearcoatRoughness: 0.095,
    envMapIntensity: 0.88,
    lumRef: 166,
  },
  {
    id: 'magenta',
    label: 'Rubystar Neo',
    swatch: '#be185d',
    paintHex: 0xbc185c,
    metalness: 0.28,
    roughness: 0.22,
    clearcoat: 0.84,
    clearcoatRoughness: 0.105,
    envMapIntensity: 0.84,
    lumRef: 168,
  },
  {
    id: 'gold',
    label: 'Oro Chiaro',
    swatch: '#ca8a04',
    paintHex: 0xc9921c,
    metalness: 0.44,
    roughness: 0.24,
    clearcoat: 0.84,
    clearcoatRoughness: 0.105,
    envMapIntensity: 0.86,
    lumRef: 168,
  },
  {
    id: 'white',
    label: 'Perlweiß',
    swatch: '#f2f5fa',
    paintHex: 0xf2f5fa,
    metalness: 0.14,
    roughness: 0.25,
    clearcoat: 0.78,
    clearcoatRoughness: 0.125,
    envMapIntensity: 0.74,
    lumRef: 158,
  },
  {
    id: 'grigio',
    label: 'Grigio Titanio',
    swatch: '#5b6472',
    paintHex: 0x5c6574,
    metalness: 0.40,
    roughness: 0.23,
    clearcoat: 0.84,
    clearcoatRoughness: 0.105,
    envMapIntensity: 0.86,
    lumRef: 166,
  },
  {
    id: 'nero',
    label: 'Nero Daytona',
    swatch: '#1c202a',
    paintHex: 0x202530,
    metalness: 0.34,
    roughness: 0.20,
    clearcoat: 0.86,
    clearcoatRoughness: 0.095,
    envMapIntensity: 0.88,
    lumRef: 168,
  },
  {
    id: 'silver',
    label: 'Original',
    swatch: '#94a3b8',
    paintHex: null,
    metalness: 0.22,
    roughness: 0.25,
    clearcoat: 0.82,
    clearcoatRoughness: 0.115,
    envMapIntensity: 0.80,
    lumRef: 168,
  },
];

// AgX-stable deep crimson brake/tail spectrum (zero green channel prevents salmon-orange clipping under AgX)
const GT7_BRAKE_ALBEDO_HEX = 0x3b0004;
const GT7_BRAKE_EMISSIVE_HEX = 0xd80006;

export interface LiveryRecolorOptions {
  hex: number;
  lumMin?: number;
  lumMax?: number;
  satMax?: number;
  lumRef?: number;
}

export interface HoodCameraOffset {
  forwardZ: number;
  heightY: number;
  lookAheadZ: number;
  lookY: number;
}

export interface CockpitCameraOffset {
  lateralX: number; // +X = driver left (LHD), -X = driver right (RHD)
  heightY: number; // eye height above ground (y=0)
  forwardZ: number; // longitudinal eye offset (+Z forward)
  lookAheadZ: number;
  lookY: number;
}

export interface MaterialOverride {
  color?: number;
  metalness?: number;
  roughness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  envMapIntensity?: number;
  emissive?: number;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  side?: THREE.Side;
  shadowSide?: THREE.Side;
  /** Keep existing baseColor map (default true). Set false only if intentionally overriding a neutral/untextured surface. */
  preserveMap?: boolean;
  /** Selectively recolor neutral gray livery pixels while keeping dark logos, white numbers, and colored sponsor decals intact. */
  recolorLivery?: LiveryRecolorOptions;
}

export interface CockpitDisplayConfig {
  pos: [number, number, number];
  width: number;
  height: number;
  tiltX: number;
  attachToSteeringWheel?: boolean;
}

export interface SteeringWheelConfig {
  nodePattern?: RegExp;
  materials?: string[];
  meshNames?: string[];
  tiltX?: number;
  maxRad?: number;
}

export type HeadlightStyle = 'native' | 'lambo-y' | 'supra-gt300' | 'corvette-c8r' | 'none';

export interface CarHeadlightSpec {
  style: HeadlightStyle;
  /** Native 3D front headlight / DRL material names already inside the GLB. */
  mainMaterials?: string[];
  /** Native endurance auxiliary / fog / illuminated-grille material names. */
  auxMaterials?: string[];
  /** Emissive hex color for main headlights / DRL. */
  mainColor: number;
  /** Optional emissive hex color for auxiliary / endurance / grille lamps. */
  auxColor?: number;
  /** Real-time road spotlight cone tint color for playerHeadlights. */
  beamColor: number;
  /** Front headlight glass lens material name used to measure exact housing bounds for bespoke 3D LED inserts. */
  housingGlassMaterial?: string;
}

export interface CarModelConfig {
  label: string;
  /** Audio synthesis & sample profile identifier defined in `audioProfiles.ts`. */
  soundProfile: SoundProfileId;
  path: string;
  targetLength: number;
  rotationY: number;
  yOffset: number;
  /** Optional explicit material lists (exact case-insensitive match). */
  hiddenMaterials?: string[];
  paintMaterials?: string[];
  carbonMaterials?: string[];
  glassMaterials?: string[];
  tireMaterials?: string[];
  metalMaterials?: string[];
  brakeLightMaterials?: string[];
  interiorMaterials?: string[];
  /** Explicit per-material PBR overrides (case-insensitive material name match). */
  materialOverrides?: Record<string, MaterialOverride>;
  /** Materials whose original alpha/transparency should be preserved untouched (e.g. decal labels, mesh grids). */
  alphaDecalMaterials?: string[];
  /** High-triangle trim materials that skip shadow casting for smooth FPS. */
  skipShadowMaterials?: string[];
  /** Optional named parent nodes representing complete wheel assemblies (e.g. Porsche WHEEL_LF). */
  wheelNodePatterns?: {
    fl: RegExp;
    fr: RegExp;
    rl: RegExp;
    rr: RegExp;
  };
  /** Optional tire material name used to detect wheel corner centers when node names are generic (Ferrari). */
  tireMaterialForWheelGrouping?: string;
  /** Additional material names that spin concentrically with a detected tire corner. */
  wheelMemberMaterials?: string[];
  /** Default factory paint applied on load and when assigned to AI rivals. */
  defaultPaintId: PlayerPaintId;
  /** Materials targeted by uniform live repainting (`applyPaint`). */
  livePaintMaterials: string[];
  /** Optional selective canvas recolor tuning for textured liveries. */
  recolorOpts?: Omit<LiveryRecolorOptions, 'hex'>;
  /** Optional per-car paint finish tuning applied on top of PLAYER_PAINTS (keeps other vehicles unchanged). */
  paintFinishScale?: {
    clearcoatScale?: number;
    clearcoatRoughnessMin?: number;
    envMapScale?: number;
    roughnessMin?: number;
    specularIntensity?: number;
    stripRoughnessMap?: boolean;
  };
  /** Optional hood camera offset calibrated to the normalized car bounds. */
  hoodCam?: HoodCameraOffset;
  /** Optional cockpit driver-eye camera offset calibrated to the normalized car interior. */
  cockpitCam?: CockpitCameraOffset;
  /** Optional dash/no-wheel cockpit POV camera offset (placed ahead of steering wheel). */
  dashCam?: CockpitCameraOffset;
  /** Optional live emissive CanvasTexture GT3 race display placement in normalized chassis space. */
  cockpitDisplay?: CockpitDisplayConfig;
  /** Optional isolated steering wheel rig configuration for proportional wheel rotation. */
  steeringWheel?: SteeringWheelConfig;
  /** Materials hidden while cockpit POV is active (e.g. driver helmet blocking camera). */
  cockpitHiddenMaterials?: string[];
  /** Exhaust outlet offsets (normalized local car space) for HDR backfire flames. Empty for EVs. */
  exhaustOffsets: ReadonlyArray<[number, number, number]>;
  /** Front headlight lens offsets (normalized local car space) for soft radial glow in Golden Hour & Night. */
  headlightOffsets: ReadonlyArray<[number, number, number]>;
  /** Rear taillight (or center F1 rain light) offsets (normalized local car space) for rear-facing light pools. */
  taillightOffsets: ReadonlyArray<[number, number, number]>;
  /** Unique per-car 3D motorsport headlight signature (native materials or bespoke LED optics + beam tint). */
  headlightSpec: CarHeadlightSpec;
}

const SUPRA_AERO_TRIM_OVERRIDE: MaterialOverride = {
  metalness: 0.14,
  roughness: 0.34,
  clearcoat: 0.60,
  clearcoatRoughness: 0.18,
  envMapIntensity: 0.90,
};

export const CAR_CONFIGS: Record<CarModelKey, CarModelConfig> = {
  ferrari: {
    label: 'Ferrari 296 GT3',
    soundProfile: 'v6_biturbo_gt3',
    path: '/models/ferrari_296_gt3_realism.glb',
    targetLength: 4.28,
    // Sketchfab root Node 3 bakes +37.205° oblique yaw; exact correction aligns nose strictly to +Z
    rotationY: -Math.atan2(0.6046702861785889, 0.796475887298584),
    yOffset: 0,
    defaultPaintId: 'rosso',
    livePaintMaterials: ['mat_220'],
    recolorOpts: { lumMin: 74, lumMax: 222, satMax: 0.24 },
    paintFinishScale: {
      clearcoatScale: 0.94,
      clearcoatRoughnessMin: 0.12,
      envMapScale: 0.90,
      roughnessMin: 0.24,
      specularIntensity: 0.64,
    },
    hiddenMaterials: ['mat_36', 'mat_57'],
    // ONLY mat_220 is actual painted body/wing livery (VISTA AF Corse #54)
    paintMaterials: ['mat_220'],
    carbonMaterials: ['mat_218', 'mat_219', 'mat_227', 'mat_236'],
    glassMaterials: ['Window'],
    tireMaterials: ['mat_235'],
    metalMaterials: ['mat_75', 'mat_232'],
    brakeLightMaterials: ['mat_50'],
    interiorMaterials: [
      'mat_45', 'mat_46', 'mat_47', 'mat_74',
      'mat_211', 'mat_214', 'mat_215', 'mat_216',
      'mat_221', 'mat_223', 'mat_224', 'mat_225',
      'mat_226', 'mat_228',
      'Light_grey_metallic_plastic', 'Plastic_grey_material',
    ],
    materialOverrides: {
      // Only runtime-specific overrides remain; static PBR values (paint, glass, tires, carbon, metals, interior) come from ferrari_296_gt3_realism.glb
      // #54 door number plate
      mat_73: {
        metalness: 0.0,
        roughness: 0.45,
        clearcoat: 0.0,
        envMapIntensity: 0.45,
      },
      // Shadow & HDR brake light override for AgX-stable deep crimson bloom
      mat_50: {
        color: GT7_BRAKE_ALBEDO_HEX,
        emissive: GT7_BRAKE_EMISSIVE_HEX,
        emissiveIntensity: 1.65,
        metalness: 0.0,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
      },
      // Headlight LEDs (glTF marks alpha=BLEND with opacity=0.998 — force opaque solid)
      AR3DMat_PBR_Light_Cool_White: {
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
        metalness: 0.15,
        roughness: 0.20,
        emissiveIntensity: 1.5,
      },
      mat_224: {
        metalness: 0.06,
        roughness: 0.88,
        clearcoat: 0.0,
        envMapIntensity: 0.28,
        recolorLivery: {
          hex: 0x343840,
          lumMin: 190,
          lumMax: 280,
          satMax: 0.14,
          lumRef: 235,
        },
      },
      Light_grey_metallic_plastic: {
        color: 0x3b4048,
        metalness: 0.06,
        roughness: 0.90,
        clearcoat: 0.0,
        envMapIntensity: 0.28,
      },
      Plastic_grey_material: {
        color: 0x3b4048,
        metalness: 0.06,
        roughness: 0.90,
        clearcoat: 0.0,
        envMapIntensity: 0.28,
      },
    },
    skipShadowMaterials: ['mat_224', 'mat_225', 'Plastic_grey_material'],
    tireMaterialForWheelGrouping: 'mat_235',
    wheelMemberMaterials: ['mat_235', 'mat_75', 'mat_232'],
    hoodCam: {
      forwardZ: 0.66,
      heightY: 1.20,
      lookAheadZ: 28,
      lookY: 0.88,
    },
    cockpitHiddenMaterials: ['mat_74', 'mat_215'],
    cockpitCam: {
      lateralX: 0.29,
      heightY: 0.82,
      forwardZ: 0.09,
      lookAheadZ: 28,
      lookY: 0.76,
    },
    dashCam: {
      lateralX: 0.29,
      heightY: 0.82,
      forwardZ: 0.34,
      lookAheadZ: 28,
      lookY: 0.78,
    },
    cockpitDisplay: {
      pos: [0.294, 0.653, 0.590],
      width: 0.136,
      height: 0.088,
      tiltX: 0.182,
    },
    steeringWheel: {
      materials: ['mat_225'],
      tiltX: 0.09,
      maxRad: 2.15,
    },
    exhaustOffsets: [[-0.31, 0.44, -2.26], [0.31, 0.44, -2.26]],
    headlightOffsets: [[-0.72, 0.64, 2.10], [0.72, 0.64, 2.10]],
    taillightOffsets: [[-0.64, 0.70, -2.14], [0.64, 0.70, -2.14]],
    headlightSpec: {
      style: 'native',
      mainMaterials: ['AR3DMat_PBR_Light_Cool_White'],
      mainColor: 0xffd644,
      beamColor: 0xfff0d4,
    },
  },
  lamborghini: {
    label: 'Lamborghini Huracán Super Trofeo',
    soundProfile: 'v10_na_gt3',
    path: '/models/lamborghini_huracan_trofeo__www.vecarz.com.glb',
    targetLength: 4.32,
    rotationY: 0,
    yOffset: 0,
    defaultPaintId: 'giallo',
    livePaintMaterials: ['carpaint_base', 'carpaint'],
    recolorOpts: { lumMin: 72, lumMax: 218, satMax: 0.22 },
    paintFinishScale: {
      clearcoatScale: 0.94,
      clearcoatRoughnessMin: 0.055,
      envMapScale: 0.92,
      roughnessMin: 0.19,
      specularIntensity: 0.86,
    },
    paintMaterials: ['carpaint_base', 'carpaint', 'yellow', 'blue'],
    glassMaterials: ['windowglass', 'clearglass', 'darkglass'],
    tireMaterials: ['tire'],
    metalMaterials: ['rim_second', 'brakedisk', 'chrome', 'gold', 'mirror'],
    brakeLightMaterials: ['redglass'],
    interiorMaterials: ['interior'],
    materialOverrides: {
      carpaint_base: {
        color: 0xffffff,
        metalness: 0.24,
        roughness: 0.19,
        clearcoat: 1.0,
        clearcoatRoughness: 0.055,
        envMapIntensity: 1.04,
      },
      carpaint: {
        color: 0xf0b600,
        metalness: 0.24,
        roughness: 0.19,
        clearcoat: 1.0,
        clearcoatRoughness: 0.055,
        envMapIntensity: 1.04,
      },
      yellow: {
        metalness: 0.25,
        roughness: 0.19,
        clearcoat: 1.0,
        clearcoatRoughness: 0.055,
        envMapIntensity: 1.04,
      },
      blue: {
        metalness: 0.25,
        roughness: 0.19,
        clearcoat: 1.0,
        clearcoatRoughness: 0.055,
        envMapIntensity: 1.04,
      },
      chrome: {
        metalness: 0.92,
        roughness: 0.16,
        clearcoat: 0.0,
        envMapIntensity: 1.45,
      },
      black: {
        color: 0x181818,
        metalness: 0.08,
        roughness: 0.56,
        clearcoat: 0.0,
        envMapIntensity: 0.45,
      },
      interior: {
        metalness: 0.0,
        roughness: 0.82,
        clearcoat: 0.0,
        envMapIntensity: 0.35,
      },
      redglass: {
        color: GT7_BRAKE_ALBEDO_HEX,
        emissive: GT7_BRAKE_EMISSIVE_HEX,
        emissiveIntensity: 1.55,
        metalness: 0.0,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
      },
    },
    // `black` has 783k tris; skipping shadows on it saves huge GPU cost with minimal visual difference
    skipShadowMaterials: ['black', 'interior'],
    tireMaterialForWheelGrouping: 'tire',
    wheelMemberMaterials: ['tire', 'rim_second', 'brakedisk', 'gold', 'blue', 'material', 'yellow'],
    hoodCam: {
      forwardZ: 0.74,
      heightY: 1.12,
      lookAheadZ: 28,
      lookY: 0.82,
    },
    cockpitCam: {
      lateralX: 0.30,
      heightY: 0.84,
      forwardZ: 0.00,
      lookAheadZ: 28,
      lookY: 0.78,
    },
    dashCam: {
      lateralX: 0.30,
      heightY: 0.85,
      forwardZ: 0.22,
      lookAheadZ: 28,
      lookY: 0.80,
    },
    cockpitDisplay: {
      pos: [0.30, 0.70, 0.44],
      width: 0.140,
      height: 0.084,
      tiltX: 0.16,
    },
    exhaustOffsets: [[-0.34, 0.42, -2.28], [0.34, 0.42, -2.28]],
    headlightOffsets: [[-0.70, 0.60, 2.12], [0.70, 0.60, 2.12]],
    taillightOffsets: [[-0.68, 0.70, -2.14], [0.68, 0.70, -2.14]],
    headlightSpec: {
      style: 'lambo-y',
      housingGlassMaterial: 'clearglass',
      mainColor: 0xf4f8ff,
      beamColor: 0xeef5ff,
    },
  },
  supra: {
    label: 'Toyota GR Supra GT300',
    soundProfile: 'v8_na_gt300',
    path: '/models/toyotagr_supra_gt300__www.vecarz.com.glb',
    targetLength: 4.24,
    rotationY: 0,
    yOffset: 0,
    defaultPaintId: 'white',
    livePaintMaterials: ['01_-_Default'],
    recolorOpts: { lumMin: 78, lumMax: 218, satMax: 0.22 },
    paintFinishScale: {
      clearcoatScale: 0.94,
      clearcoatRoughnessMin: 0.055,
      envMapScale: 0.92,
      roughnessMin: 0.19,
      specularIntensity: 0.86,
    },
    tireMaterials: ['19_-_Default'],
    glassMaterials: ['windows_int', '06_-_Default'],
    metalMaterials: ['rims_chromes'],
    paintMaterials: ['01_-_Default', '03_-_Default'],
    interiorMaterials: ['INT_DETAILS_PLASTIC_NM.001', 'INT_LED.001', 'INT_LCD.001'],
    materialOverrides: {
      '01_-_Default': {
        color: 0xffffff,
        metalness: 0.18,
        roughness: 0.19,
        clearcoat: 1.0,
        clearcoatRoughness: 0.055,
        envMapIntensity: 1.02,
      },
      '03_-_Default': {
        color: 0x242832,
        metalness: 0.16,
        roughness: 0.32,
        clearcoat: 0.64,
        clearcoatRoughness: 0.18,
        envMapIntensity: 0.92,
      },
      '04_-_Default': SUPRA_AERO_TRIM_OVERRIDE,
      '05_-_Default': SUPRA_AERO_TRIM_OVERRIDE,
      '08_-_Default': SUPRA_AERO_TRIM_OVERRIDE,
      '09_-_Default': SUPRA_AERO_TRIM_OVERRIDE,
      '10_-_Default': SUPRA_AERO_TRIM_OVERRIDE,
      '11_-_Default': SUPRA_AERO_TRIM_OVERRIDE,
      '20_-_Default': SUPRA_AERO_TRIM_OVERRIDE,
      '19_-_Default': {
        metalness: 0.0,
        roughness: 0.89,
        clearcoat: 0.0,
        envMapIntensity: 0.40,
      },
      rims_chromes: {
        metalness: 0.88,
        roughness: 0.24,
        clearcoat: 0.0,
        envMapIntensity: 1.25,
      },
    },
    skipShadowMaterials: ['INT_DETAILS_PLASTIC_NM.001', 'INT_LED.001', 'INT_LCD.001'],
    tireMaterialForWheelGrouping: '19_-_Default',
    wheelMemberMaterials: ['19_-_Default', 'rims_chromes'],
    hoodCam: {
      forwardZ: 0.68,
      heightY: 1.18,
      lookAheadZ: 28,
      lookY: 0.88,
    },
    cockpitCam: {
      lateralX: -0.37,
      heightY: 0.87,
      forwardZ: -0.22,
      lookAheadZ: 28,
      lookY: 0.82,
    },
    dashCam: {
      lateralX: -0.37,
      heightY: 0.87,
      forwardZ: 0.00,
      lookAheadZ: 28,
      lookY: 0.83,
    },
    cockpitDisplay: {
      pos: [-0.373, 0.722, 0.191],
      width: 0.142,
      height: 0.080,
      tiltX: 0.14,
    },
    exhaustOffsets: [[-0.52, 0.28, -2.26], [0.52, 0.28, -2.26]],
    headlightOffsets: [[-0.68, 0.62, 2.06], [0.68, 0.62, 2.06]],
    taillightOffsets: [[-0.56, 0.56, -1.98], [0.56, 0.56, -1.98]],
    headlightSpec: {
      style: 'supra-gt300',
      housingGlassMaterial: '06_-_Default',
      mainColor: 0xffcf33,
      beamColor: 0xfff0d4,
    },
  },
  porsche: {
    label: 'Porsche Mission X Concept',
    soundProfile: 'ev_hyper_single_gear',
    path: '/models/porsche_mission_x_realism.glb',
    targetLength: 4.30,
    rotationY: 0,
    yOffset: 0,
    defaultPaintId: 'blu',
    livePaintMaterials: ['EXT_BODY', 'Ex_B_normal'],
    // Tailored liquid-metallic hypercar finish (glossier than Ferrari's racing wrap, without harsh white clipping)
    paintFinishScale: {
      clearcoatScale: 1.0,
      clearcoatRoughnessMin: 0.045,
      envMapScale: 1.0,
      roughnessMin: 0.17,
      specularIntensity: 0.92,
      stripRoughnessMap: true,
    },
    hiddenMaterials: ['INT_GLASS'],
    paintMaterials: ['EXT_BODY', 'Ex_B_normal'],
    carbonMaterials: ['EXT_CARBON', 'EXT_OTHER_CARBON'],
    glassMaterials: ['EXT_GLASS', 'NAV_GLASS', 'EXT_WHEEL_GLASS'],
    tireMaterials: ['EXT_Tyre'],
    metalMaterials: ['RIM_BLACK', 'EXT_RIM_GREY', 'material', 'brake_5', 'brake_4', 'caliper_metal_cu', 'INT_CHROME', 'MIRROR'],
    brakeLightMaterials: ['REAR_LED', 'T_B_L'],
    interiorMaterials: ['INT_PLASTIC', 'INT_BROWN_ALCNT', 'INT_CARBON', 'INT_PLASTIC_GLOSS', 'INT_SATIN', 'SEAT_PORSCHE', 'STEER_WHITE_ALCNT'],
    alphaDecalMaterials: [
      'MISSION_X_LABEL', 'SIDE_LABEL', 'SEAT_PORSCHE',
      'GRID', 'INT_STICKER', 'REAR_RIM_LABEL',
      'caliper_2', 'phong2',
    ],
    materialOverrides: {
      EXT_BODY: {
        color: 0x0f6ee6,
        metalness: 0.34,
        roughness: 0.17,
        clearcoat: 1.0,
        clearcoatRoughness: 0.045,
        envMapIntensity: 1.14,
      },
      Ex_B_normal: {
        color: 0x0f6ee6,
        metalness: 0.34,
        roughness: 0.17,
        clearcoat: 1.0,
        clearcoatRoughness: 0.045,
        envMapIntensity: 1.14,
      },
      EXT_CARBON: {
        clearcoat: 0.64,
        clearcoatRoughness: 0.18,
        roughness: 0.34,
        envMapIntensity: 0.92,
      },
      EXT_OTHER_CARBON: {
        clearcoat: 0.64,
        clearcoatRoughness: 0.18,
        roughness: 0.34,
        envMapIntensity: 0.92,
      },
    },
    skipShadowMaterials: ['INT_PLASTIC', 'INT_BROWN_ALCNT', 'INT_CARBON', 'INT_PLASTIC_GLOSS', 'INT_SATIN', 'SEAT_PORSCHE', 'STEER_WHITE_ALCNT'],
    wheelNodePatterns: {
      fl: /^WHEEL_LF$/i,
      fr: /^WHEEL_RF$/i,
      rl: /^WHEEL_LR$/i,
      rr: /^WHEEL_RR$/i,
    },
    hoodCam: {
      forwardZ: 0.72,
      heightY: 1.08,
      lookAheadZ: 28,
      lookY: 0.82,
    },
    cockpitCam: {
      lateralX: 0.29,
      heightY: 0.85,
      forwardZ: -0.12,
      lookAheadZ: 28,
      lookY: 0.79,
    },
    dashCam: {
      lateralX: 0.29,
      heightY: 0.85,
      forwardZ: 0.12,
      lookAheadZ: 28,
      lookY: 0.81,
    },
    cockpitDisplay: {
      pos: [0.288, 0.725, 0.296],
      width: 0.122,
      height: 0.052,
      tiltX: 0.22,
      attachToSteeringWheel: true,
    },
    steeringWheel: {
      nodePattern: /^STEER_HR$/i,
      tiltX: 0.22,
      maxRad: 1.9,
    },
    exhaustOffsets: [],
    headlightOffsets: [[-0.70, 0.60, 2.08], [0.70, 0.60, 2.08]],
    taillightOffsets: [[-0.66, 0.68, -2.12], [0.66, 0.68, -2.12]],
    headlightSpec: {
      style: 'native',
      mainMaterials: ['FRONT_REFRAC'],
      mainColor: 0xe8f5ff,
      beamColor: 0xeef5ff,
    },
  },
  porsche992: {
    label: 'Porsche 911 GT3 R (992)',
    soundProfile: 'flat6_na_gt3',
    path: '/models/porsche_992_gt3_r.glb',
    targetLength: 4.30,
    rotationY: 0,
    yOffset: 0,
    defaultPaintId: 'silver',
    livePaintMaterials: ['EXT_Carpaint_Inst'],
    paintFinishScale: {
      clearcoatScale: 1.0,
      clearcoatRoughnessMin: 0.048,
      envMapScale: 1.0,
      roughnessMin: 0.18,
      specularIntensity: 0.90,
    },
    hiddenMaterials: ['EXT_RIM_BLUR', 'EXT_RIM_BLUR_0', 'EXT_RIM_BLUR_1', 'EXT_RIM_BLUR_2'],
    paintMaterials: ['EXT_Carpaint_Inst'],
    carbonMaterials: ['CHASSIS_KEVLAR'],
    glassMaterials: [
      'EXT_Windows', 'EXT_Windows_0', 'INT_Windows', 'INT_Windshield', 'INT_Glass',
      'EXT_Glass_Emissive_Front', 'EXT_Glass_Emissive_Rear',
    ],
    tireMaterials: ['MI_Tyre_Flex_Dry_R', 'MI_Tyre_Flex_Dry_R_0', 'MI_Tyre_Flex_Dry_R_1', 'MI_Tyre_Flex_Dry_R_2'],
    metalMaterials: [
      'EXT_RIM', 'EXT_RIM_0', 'EXT_RIM_1', 'EXT_RIM_2', 'EXT_RIM_3', 'EXT_RIM_4', 'EXT_RIM_5', 'EXT_RIM_6',
      'EXT_Disc', 'EXT_Disc_0', 'EXT_Disc_1', 'EXT_Disc_2', 'EXT_EXALTS', 'INT_METAL_PARTS',
    ],
    brakeLightMaterials: ['EXT_Emissive_Light_Rear', 'EXT_Emissive_Light_Rear_0'],
    alphaDecalMaterials: ['EXT_Grid_2', 'EXT_Banner', 'INT_NET', 'PHISICS_DASH', 'PHISICS_DASH_0', 'PHISICS_DASH_1'],
    materialOverrides: {
      EXT_Carpaint_Inst: {
        color: 0xffffff,
        metalness: 0.24,
        roughness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.048,
        envMapIntensity: 1.10,
      },
      EXT_Emissive_Light_Rear: {
        color: GT7_BRAKE_ALBEDO_HEX,
        emissive: GT7_BRAKE_EMISSIVE_HEX,
        emissiveIntensity: 1.65,
        metalness: 0.0,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
      },
      EXT_Emissive_Light_Rear_0: {
        color: GT7_BRAKE_ALBEDO_HEX,
        emissive: GT7_BRAKE_EMISSIVE_HEX,
        emissiveIntensity: 1.65,
        metalness: 0.0,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
      },
      EXT_RIM: { transparent: false, opacity: 1.0, depthWrite: true, metalness: 0.88, roughness: 0.18, envMapIntensity: 1.45 },
      EXT_RIM_1: { transparent: false, opacity: 1.0, depthWrite: true, metalness: 0.88, roughness: 0.18, envMapIntensity: 1.45 },
      EXT_RIM_3: { transparent: false, opacity: 1.0, depthWrite: true, metalness: 0.88, roughness: 0.18, envMapIntensity: 1.45 },
      EXT_RIM_5: { transparent: false, opacity: 1.0, depthWrite: true, metalness: 0.88, roughness: 0.18, envMapIntensity: 1.45 },
    },
    skipShadowMaterials: ['INT_Occlusion_Inst', 'INT_ELECTRONICS_3', 'INT_Carbon_1', 'INT_Steer', 'INT_BORRACHAS'],
    wheelNodePatterns: {
      fl: /^WHEEL_LF/i,
      fr: /^WHEEL_RF/i,
      rl: /^WHEEL_LR/i,
      rr: /^WHEEL_RR/i,
    },
    hoodCam: {
      forwardZ: 0.66,
      heightY: 1.16,
      lookAheadZ: 28,
      lookY: 0.86,
    },
    cockpitCam: {
      lateralX: 0.27,
      heightY: 0.85,
      forwardZ: 0.06,
      lookAheadZ: 28,
      lookY: 0.80,
    },
    dashCam: {
      lateralX: 0.27,
      heightY: 0.85,
      forwardZ: 0.28,
      lookAheadZ: 28,
      lookY: 0.81,
    },
    cockpitDisplay: {
      pos: [0.271, 0.698, 0.514],
      width: 0.214,
      height: 0.080,
      tiltX: 0.15,
    },
    steeringWheel: {
      materials: ['INT_Steer_Carbon', 'STEER_PLASTIC', 'INT_Steer'],
      tiltX: 0.18,
      maxRad: 2.15,
    },
    exhaustOffsets: [[-0.24, 0.36, -2.10], [0.24, 0.36, -2.10]],
    headlightOffsets: [[-0.68, 0.60, 1.96], [0.68, 0.60, 1.96]],
    taillightOffsets: [[-0.66, 0.72, -2.12], [0.66, 0.72, -2.12]],
    headlightSpec: {
      style: 'native',
      mainMaterials: ['EXT_Emissive_Light_Front'],
      auxMaterials: ['AUX_LIGHT_Porsche992'],
      mainColor: 0xf5faff,
      auxColor: 0xffd044,
      beamColor: 0xeef5ff,
    },
  },
  mustang24: {
    label: "Ford Mustang GT3 '24",
    soundProfile: 'v8_crossplane_gt3',
    path: '/models/ford_mustang_gt3_2024.glb',
    targetLength: 4.38,
    rotationY: 0,
    yOffset: 0,
    defaultPaintId: 'silver',
    livePaintMaterials: ['EXT_Carpaint_Inst'],
    paintFinishScale: {
      clearcoatScale: 1.0,
      clearcoatRoughnessMin: 0.048,
      envMapScale: 1.0,
      roughnessMin: 0.18,
      specularIntensity: 0.90,
    },
    hiddenMaterials: ['EXT_RIM_BLUR'],
    paintMaterials: ['EXT_Carpaint_Inst'],
    carbonMaterials: ['Realistic_Carbon_Fiber'],
    glassMaterials: ['EXT_GLASS', 'INT_GLASS', 'EXT_LIGHTS_GLASS_FRONT', 'EXT_LIGHTS_GLASS_REAR'],
    tireMaterials: ['MI_Tyre_Flex_Dry_L'],
    metalMaterials: ['EXT_RIM', 'EXT_Disc', 'EXT_Caliper', 'ESCAPAMENTO_CHROME', 'ESCAPAMENTO_GOLD', 'INT_METALS'],
    brakeLightMaterials: ['EXT_Emissive_Light_Rear', 'LIGHTS_SETA_EMESSIVI'],
    alphaDecalMaterials: ['EXT_Decals', 'EXT_Grid', 'EXT_Banner', 'INT_NET', 'LED_SAS', 'SASPIT'],
    materialOverrides: {
      EXT_Carpaint_Inst: {
        color: 0xffffff,
        metalness: 0.24,
        roughness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.048,
        envMapIntensity: 1.10,
      },
      EXT_Emissive_Light_Rear: {
        color: GT7_BRAKE_ALBEDO_HEX,
        emissive: GT7_BRAKE_EMISSIVE_HEX,
        emissiveIntensity: 1.65,
        metalness: 0.0,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
      },
      EXT_Emissive_Light_Front: {
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
        emissiveIntensity: 1.5,
      },
    },
    skipShadowMaterials: ['EXT_RIM', 'Light_grey_metallic_plastic', 'INT_Carbon', 'INT_ELECTRONICS', 'INT_METALS', 'INT_ALCANTARA'],
    wheelNodePatterns: {
      fl: /^WHEEL_LF/i,
      fr: /^WHEEL_RF/i,
      rl: /^WHEEL_LR/i,
      rr: /^WHEEL_RR/i,
    },
    hoodCam: {
      forwardZ: 0.62,
      heightY: 1.18,
      lookAheadZ: 28,
      lookY: 0.86,
    },
    cockpitCam: {
      lateralX: 0.28,
      heightY: 0.88,
      forwardZ: -0.14,
      lookAheadZ: 28,
      lookY: 0.82,
    },
    dashCam: {
      lateralX: 0.28,
      heightY: 0.88,
      forwardZ: 0.10,
      lookAheadZ: 28,
      lookY: 0.83,
    },
    cockpitDisplay: {
      pos: [0.276, 0.729, 0.287],
      width: 0.130,
      height: 0.077,
      tiltX: 0.15,
    },
    steeringWheel: {
      materials: ['INT_Steer', 'STEER_BORRACHA'],
      tiltX: 0.16,
      maxRad: 2.15,
    },
    exhaustOffsets: [[-0.86, 0.28, -0.35], [0.86, 0.28, -0.35]],
    headlightOffsets: [[-0.68, 0.66, 2.02], [0.68, 0.66, 2.02]],
    taillightOffsets: [[-0.66, 0.74, -2.18], [0.66, 0.74, -2.18]],
    headlightSpec: {
      style: 'native',
      mainMaterials: ['EXT_Emissive_Light_Front'],
      auxMaterials: ['AUX_LIGHT'],
      mainColor: 0xf4f9ff,
      auxColor: 0xffbc36,
      beamColor: 0xeef5ff,
    },
  },
  mustang: {
    label: 'Ford Mustang GT3 Cup',
    soundProfile: 'v8_crossplane_cup',
    path: '/models/ford_mustang_gt3.glb',
    targetLength: 4.38,
    rotationY: 0,
    yOffset: 0,
    defaultPaintId: 'silver',
    livePaintMaterials: ['mat_607'],
    paintFinishScale: {
      clearcoatScale: 1.0,
      clearcoatRoughnessMin: 0.048,
      envMapScale: 1.0,
      roughnessMin: 0.18,
      specularIntensity: 0.90,
    },
    paintMaterials: ['mat_607'],
    glassMaterials: ['Window', 'Glass_Yellow'],
    tireMaterials: ['mat_568'],
    metalMaterials: ['mat_750', 'mat_571'],
    brakeLightMaterials: ['mat_306'],
    alphaDecalMaterials: ['mat_330', 'mat_347', 'mat_804'],
    materialOverrides: {
      mat_607: {
        color: 0xffffff,
        metalness: 0.24,
        roughness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.048,
        envMapIntensity: 1.10,
      },
      Window: {
        color: 0x14202c,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
        metalness: 0.14,
        roughness: 0.03,
        clearcoat: 1.0,
        clearcoatRoughness: 0.025,
        envMapIntensity: 1.70,
      },
      Glass_Yellow: {
        color: 0xffa700,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
        roughness: 0.05,
        clearcoat: 1.0,
        envMapIntensity: 1.45,
      },
      mat_306: {
        color: GT7_BRAKE_ALBEDO_HEX,
        emissive: GT7_BRAKE_EMISSIVE_HEX,
        emissiveIntensity: 1.65,
        metalness: 0.0,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
      },
      mat_568: {
        metalness: 0.0,
        roughness: 0.89,
        clearcoat: 0.0,
        envMapIntensity: 0.40,
      },
    },
    skipShadowMaterials: ['mat_588', 'mat_589', 'mat_591', 'mat_751', 'Plastic_black_material'],
    tireMaterialForWheelGrouping: 'mat_568',
    wheelMemberMaterials: ['mat_568', 'mat_750', 'mat_571', 'mat_804', 'mat_330'],
    hoodCam: {
      forwardZ: 0.62,
      heightY: 1.18,
      lookAheadZ: 28,
      lookY: 0.86,
    },
    cockpitCam: {
      lateralX: 0.29,
      heightY: 0.88,
      forwardZ: -0.14,
      lookAheadZ: 28,
      lookY: 0.82,
    },
    dashCam: {
      lateralX: 0.29,
      heightY: 0.89,
      forwardZ: 0.10,
      lookAheadZ: 28,
      lookY: 0.83,
    },
    exhaustOffsets: [[-0.86, 0.28, -0.35], [0.86, 0.28, -0.35]],
    headlightOffsets: [[-0.68, 0.66, 2.02], [0.68, 0.66, 2.02]],
    taillightOffsets: [[-0.66, 0.74, -2.18], [0.66, 0.74, -2.18]],
    headlightSpec: {
      style: 'native',
      mainMaterials: ['AR3DMat_PBR_Light_Cool_White'],
      mainColor: 0xf0f7ff,
      beamColor: 0xeef5ff,
    },
  },
  bmw: {
    label: 'BMW M Hybrid V8',
    soundProfile: 'v8_biturbo_lmdh_hybrid',
    path: '/models/bmw_m_hybrid_v8.glb',
    targetLength: 4.54,
    rotationY: 0,
    yOffset: 0,
    defaultPaintId: 'silver',
    livePaintMaterials: ['Material.001', 'Body', 'Body.001'],
    paintFinishScale: {
      clearcoatScale: 1.0,
      clearcoatRoughnessMin: 0.048,
      envMapScale: 1.0,
      roughnessMin: 0.18,
      specularIntensity: 0.90,
    },
    hiddenMaterials: ['EXT_Rim_Blur', 'EXT_Rim_Blur_2'],
    paintMaterials: ['Material.001', 'Body', 'Body.001'],
    carbonMaterials: ['carbon'],
    glassMaterials: ['glass', 'Glass', 'TRANSPARENTE', 'DISPLAY_TRANSPARENTE'],
    tireMaterials: ['EXT_Tyre'],
    metalMaterials: ['RIMS', 'Wheels', 'brake_disk', 'caliper', 'sw_metal'],
    brakeLightMaterials: ['rearlights'],
    alphaDecalMaterials: ['dials_alpha', 'logo_cos'],
    materialOverrides: {
      'Material.001': {
        color: 0xffffff,
        metalness: 0.24,
        roughness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.048,
        envMapIntensity: 1.10,
      },
      Body: {
        color: 0xffffff,
        metalness: 0.24,
        roughness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.048,
        envMapIntensity: 1.10,
      },
      'Body.001': {
        color: 0xffffff,
        metalness: 0.24,
        roughness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.048,
        envMapIntensity: 1.10,
      },
      rearlights: {
        color: GT7_BRAKE_ALBEDO_HEX,
        emissive: GT7_BRAKE_EMISSIVE_HEX,
        emissiveIntensity: 1.65,
        metalness: 0.0,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
      },
      lighting_grill: {
        emissive: 0xdbeafe,
        emissiveIntensity: 1.4,
      },
      EXT_Tyre: {
        metalness: 0.0,
        roughness: 0.89,
        clearcoat: 0.0,
        envMapIntensity: 0.40,
      },
    },
    skipShadowMaterials: ['RIMS', 'sw_metal', 'sw_switches', 'Bottom', 'main'],
    wheelNodePatterns: {
      fl: /^WHEEL_LF/i,
      fr: /^WHEEL_RF/i,
      rl: /^WHEEL_LR/i,
      rr: /^WHEEL_RR/i,
    },
    hoodCam: {
      forwardZ: 0.62,
      heightY: 1.02,
      lookAheadZ: 28,
      lookY: 0.78,
    },
    cockpitCam: {
      lateralX: 0.14,
      heightY: 0.72,
      forwardZ: 0.12,
      lookAheadZ: 28,
      lookY: 0.69,
    },
    dashCam: {
      lateralX: 0.14,
      heightY: 0.74,
      forwardZ: 0.36,
      lookAheadZ: 28,
      lookY: 0.70,
    },
    exhaustOffsets: [[-0.36, 0.56, -2.02], [0.36, 0.56, -2.02]],
    headlightOffsets: [[-0.66, 0.52, 1.98], [0.66, 0.52, 1.98]],
    taillightOffsets: [[-0.66, 0.66, -2.24], [0.66, 0.66, -2.24]],
    headlightSpec: {
      style: 'native',
      mainMaterials: ['963_CLEARLED', 'GLOW'],
      auxMaterials: ['lighting_grill'],
      mainColor: 0xf2f8ff,
      auxColor: 0xd4ecff,
      beamColor: 0xeef5ff,
    },
  },
  corvette: {
    label: 'Corvette C8.R GT3',
    soundProfile: 'v8_flatplane_gt3',
    path: '/models/corvette_c8r_gt3.glb',
    targetLength: 4.34,
    rotationY: 0,
    yOffset: 0,
    defaultPaintId: 'silver',
    livePaintMaterials: ['BODY'],
    paintFinishScale: {
      clearcoatScale: 0.94,
      clearcoatRoughnessMin: 0.055,
      envMapScale: 0.92,
      roughnessMin: 0.19,
      specularIntensity: 0.86,
      stripRoughnessMap: true,
    },
    paintMaterials: ['BODY'],
    carbonMaterials: ['CHASSIS'],
    glassMaterials: ['GLASS'],
    tireMaterials: ['TIRE'],
    metalMaterials: ['WHEELFRONT', 'WHEELREAR'],
    interiorMaterials: ['INTERIOR', 'COCKPIT'],
    materialOverrides: {
      BODY: {
        color: 0xffffff,
        metalness: 0.24,
        roughness: 0.19,
        clearcoat: 1.0,
        clearcoatRoughness: 0.055,
        envMapIntensity: 1.04,
      },
      TIRE: {
        metalness: 0.0,
        roughness: 0.89,
        clearcoat: 0.0,
        envMapIntensity: 0.40,
      },
      WHEELFRONT: {
        metalness: 0.88,
        roughness: 0.18,
        clearcoat: 0.0,
        envMapIntensity: 1.45,
      },
      WHEELREAR: {
        metalness: 0.88,
        roughness: 0.18,
        clearcoat: 0.0,
        envMapIntensity: 1.45,
      },
      CHASSIS: {
        metalness: 0.14,
        roughness: 0.34,
        clearcoat: 0.60,
        clearcoatRoughness: 0.18,
        envMapIntensity: 0.90,
      },
    },
    skipShadowMaterials: ['INTERIOR', 'COCKPIT'],
    tireMaterialForWheelGrouping: 'TIRE',
    wheelMemberMaterials: ['TIRE', 'WHEELFRONT', 'WHEELREAR'],
    hoodCam: {
      forwardZ: 0.68,
      heightY: 1.12,
      lookAheadZ: 28,
      lookY: 0.82,
    },
    cockpitCam: {
      lateralX: 0.29,
      heightY: 0.81,
      forwardZ: -0.10,
      lookAheadZ: 28,
      lookY: 0.76,
    },
    dashCam: {
      lateralX: 0.29,
      heightY: 0.82,
      forwardZ: 0.14,
      lookAheadZ: 28,
      lookY: 0.78,
    },
    cockpitDisplay: {
      pos: [0.295, 0.664, 0.329],
      width: 0.154,
      height: 0.074,
      tiltX: 0.14,
    },
    steeringWheel: {
      meshNames: ['Object_61', 'Object_91', 'Object_83', 'Object_85'],
      tiltX: 0.16,
      maxRad: 2.15,
    },
    exhaustOffsets: [[-0.26, 0.38, -2.14], [0.26, 0.38, -2.14]],
    headlightOffsets: [[-0.70, 0.60, 2.00], [0.70, 0.60, 2.00]],
    taillightOffsets: [[-0.62, 0.66, -2.06], [0.62, 0.66, -2.06]],
    headlightSpec: {
      style: 'corvette-c8r',
      housingGlassMaterial: 'GLASS',
      mainColor: 0xf8fbff,
      auxColor: 0xffd246,
      beamColor: 0xeef5ff,
    },
  },
  bmwm4: {
    label: 'BMW M4 GT3 EVO',
    soundProfile: 'i6_biturbo_s58',
    path: '/models/bmw_m4_gt3_evo.glb',
    targetLength: 4.38,
    rotationY: 0,
    yOffset: 0,
    defaultPaintId: 'silver',
    livePaintMaterials: ['EXT_Carpaint_Inst'],
    paintFinishScale: {
      clearcoatScale: 1.0,
      clearcoatRoughnessMin: 0.05,
      envMapScale: 0.96,
      roughnessMin: 0.18,
      specularIntensity: 0.88,
    },
    paintMaterials: ['EXT_Carpaint_Inst'],
    carbonMaterials: ['carbon'],
    glassMaterials: [
      'EXT_Windows', 'INT_Windows', 'INT_Windshield', 'INT_Glass',
      'TRANSPARENTE', 'EXT_Glass_Emissive_Front', 'EXT_Glass_Emissive_Rear',
    ],
    tireMaterials: ['EXT_Tyre'],
    metalMaterials: ['EXT_RIM', 'EXT_Disc', 'EXT_EXAUTOR', 'EXT_CHROME_LIGHTS'],
    brakeLightMaterials: ['refractrear.002', 'EXT_Emissive_Light_Rear'],
    alphaDecalMaterials: [
      'NUMBERPLATE_2018_EMISSIVE_PRO', 'BTN_STTER', 'INT_DECALS', 'RACE_LOGIC',
      'INT_Eletronics_2', 'INT_Details_2', 'EXT_Decals', 'FUEL_LCD',
      'LED_STEER_0', 'EXT_Grid', 'EXT_Banner', 'INT_Banner', 'INT_NET',
    ],
    materialOverrides: {
      EXT_Carpaint_Inst: {
        color: 0xffffff,
        metalness: 0.24,
        roughness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.08,
      },
      'refractrear.002': {
        color: GT7_BRAKE_ALBEDO_HEX,
        emissive: GT7_BRAKE_EMISSIVE_HEX,
        emissiveIntensity: 1.65,
        metalness: 0.0,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
      },
      EXT_Emissive_Light_Rear: {
        color: GT7_BRAKE_ALBEDO_HEX,
        emissive: GT7_BRAKE_EMISSIVE_HEX,
        emissiveIntensity: 1.65,
        metalness: 0.0,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
      },
      'refractrear.001': {
        color: 0xd6ff00,
        emissive: 0xd6ff00,
        emissiveIntensity: 1.45,
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
      },
      EXT_Emissive_Light_Front: {
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
      },
      EXT_Disc: {
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
      },
      INT_Dash_Alcantra: {
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
      },
      INT_Alcantra: {
        transparent: false,
        opacity: 1.0,
        depthWrite: true,
      },
      carbon: {
        metalness: 0.14,
        roughness: 0.34,
        clearcoat: 0.62,
        clearcoatRoughness: 0.18,
        envMapIntensity: 0.92,
      },
    },
    skipShadowMaterials: ['EXT_Emissive_Light_Front', 'INT_Occlusion_Inst', 'EXT_RIM', 'INT_ELECTRONICS', 'refractrear', 'carbon'],
    tireMaterialForWheelGrouping: 'EXT_Tyre',
    wheelMemberMaterials: ['EXT_Tyre', 'EXT_RIM', 'EXT_Disc', 'EXT_Decals'],
    hoodCam: {
      forwardZ: 0.60,
      heightY: 1.18,
      lookAheadZ: 28,
      lookY: 0.86,
    },
    cockpitCam: {
      lateralX: 0.27,
      heightY: 0.87,
      forwardZ: -0.12,
      lookAheadZ: 28,
      lookY: 0.82,
    },
    dashCam: {
      lateralX: 0.27,
      heightY: 0.88,
      forwardZ: 0.12,
      lookAheadZ: 28,
      lookY: 0.83,
    },
    cockpitDisplay: {
      pos: [0.271, 0.727, 0.299],
      width: 0.132,
      height: 0.078,
      tiltX: 0.15,
    },
    steeringWheel: {
      materials: ['INT_Steer', 'INT_Steer_Carbon_Forged', 'LED_STEER_0'],
      tiltX: 0.16,
      maxRad: 2.15,
    },
    exhaustOffsets: [[0.84, 0.26, -0.30], [-0.84, 0.26, -0.30]],
    headlightOffsets: [[-0.68, 0.64, 2.02], [0.68, 0.64, 2.02]],
    taillightOffsets: [[-0.68, 0.74, -2.18], [0.68, 0.74, -2.18]],
    headlightSpec: {
      style: 'native',
      mainMaterials: ['EXT_Emissive_Light_Front'],
      auxMaterials: ['AUX_LIGHT'],
      mainColor: 0xffcc1a,
      auxColor: 0xeef6ff,
      beamColor: 0xfff0d4,
    },
  },
  rb22: {
    label: 'Red Bull RB22 (F1 2026)',
    soundProfile: 'v6_f1_2026_hybrid',
    path: '/models/redbull_rb22.glb',
    targetLength: 4.90,
    rotationY: 0,
    yOffset: 0,
    defaultPaintId: 'silver',
    livePaintMaterials: ['redbull_paint.007'],
    paintFinishScale: {
      clearcoatScale: 0.92,
      clearcoatRoughnessMin: 0.06,
      envMapScale: 0.94,
      roughnessMin: 0.20,
      specularIntensity: 0.84,
    },
    paintMaterials: ['redbull_paint.007', 'redbull_color.005'],
    carbonMaterials: ['redbull_carbon1.007', 'redbull_carbon2.007', 'redbull_carbon3.007'],
    // Note: glass.005 is the side mirror lens, NOT a windshield — keep empty so cockpit never hides mirrors
    glassMaterials: [],
    tireMaterials: ['sidewall.007'],
    metalMaterials: ['redbull_wheel_hub.007', 'discs.007', 'chrome.006', 'redbull_mirror_right.005'],
    brakeLightMaterials: ['rear_light_2.007'],
    interiorMaterials: ['redbull_steeringwheel.004', 'gp21_cinture.004', 'black_s.006'],
    alphaDecalMaterials: ['redbull_decals.005', 'redbull_number_3.005', 'sw_decals.004'],
    materialOverrides: {
      'redbull_paint.007': {
        color: 0xffffff,
        metalness: 0.34,
        roughness: 0.20,
        clearcoat: 0.92,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.04,
      },
      'redbull_carbon1.007': {
        metalness: 0.14,
        roughness: 0.34,
        clearcoat: 0.64,
        clearcoatRoughness: 0.18,
        envMapIntensity: 0.92,
      },
      'redbull_carbon2.007': {
        metalness: 0.14,
        roughness: 0.34,
        clearcoat: 0.64,
        clearcoatRoughness: 0.18,
        envMapIntensity: 0.92,
      },
      'redbull_carbon3.007': {
        metalness: 0.14,
        roughness: 0.34,
        clearcoat: 0.64,
        clearcoatRoughness: 0.18,
        envMapIntensity: 0.92,
      },
      'sidewall.007': {
        metalness: 0.0,
        roughness: 0.88,
        clearcoat: 0.0,
        envMapIntensity: 0.38,
      },
      'redbull_wheel_hub.007': {
        metalness: 0.45,
        roughness: 0.28,
        clearcoat: 0.0,
        envMapIntensity: 1.15,
      },
      'rear_light_2.007': {
        color: GT7_BRAKE_ALBEDO_HEX,
        emissive: GT7_BRAKE_EMISSIVE_HEX,
        emissiveIntensity: 1.65,
        metalness: 0.0,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
      },
      'gp21_LCD.003': {
        emissive: 0xffffff,
        emissiveIntensity: 0.85,
      },
      'clearled.003': {
        emissive: 0xffffff,
        emissiveIntensity: 0.85,
      },
      'kers_blue.003': {
        emissive: 0xffffff,
        emissiveIntensity: 0.85,
      },
      'glass.005': {
        metalness: 0.92,
        roughness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        envMapIntensity: 1.8,
      },
      'redbull_mirror_right.005': {
        metalness: 0.92,
        roughness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        envMapIntensity: 1.8,
      },
    },
    skipShadowMaterials: [
      'redbull_steeringwheel.004',
      'gp21_cinture.004',
      'sw_decals.004',
      'redbull_decals.005',
      'redbull_number_3.005',
    ],
    wheelNodePatterns: {
      fl: /^WHEEL_LF/i,
      fr: /^WHEEL_RF/i,
      rl: /^WHEEL_LR/i,
      rr: /^WHEEL_RR/i,
    },
    hoodCam: {
      forwardZ: -0.26,
      heightY: 1.12,
      lookAheadZ: 28,
      lookY: 0.80,
    },
    cockpitCam: {
      lateralX: 0,
      heightY: 0.77,
      forwardZ: -0.06,
      lookAheadZ: 28,
      lookY: 0.73,
    },
    dashCam: {
      lateralX: 0,
      heightY: 0.81,
      forwardZ: 0.18,
      lookAheadZ: 28,
      lookY: 0.75,
    },
    cockpitDisplay: {
      pos: [0, 0.595, 0.379],
      width: 0.082,
      height: 0.047,
      tiltX: 0.20,
      attachToSteeringWheel: true,
    },
    steeringWheel: {
      materials: ['redbull_steeringwheel.004', 'redbull_carbon2.007', 'gp21_LCD.003', 'clearled.003', 'sw_decals.004'],
      tiltX: 0.20,
      maxRad: 1.65,
    },
    exhaustOffsets: [[0, 0.36, -2.35]],
    headlightOffsets: [],
    taillightOffsets: [[0, 0.56, -2.42]],
    headlightSpec: {
      style: 'none',
      mainColor: 0x000000,
      beamColor: 0x000000,
    },
  },
  apex1000: {
    label: 'APEX X-1000 HYPER',
    soundProfile: 'v12_hyper_hybrid',
    path: '/models/2023_porsche_mission_x_concept.glb',
    targetLength: 4.38,
    rotationY: 0,
    yOffset: 0,
    defaultPaintId: 'nero',
    livePaintMaterials: ['EXT_BODY', 'Ex_B_normal'],
    paintFinishScale: {
      clearcoatScale: 1.0,
      clearcoatRoughnessMin: 0.042,
      envMapScale: 1.02,
      roughnessMin: 0.16,
      specularIntensity: 0.92,
      stripRoughnessMap: true,
    },
    hiddenMaterials: ['INT_GLASS'],
    paintMaterials: ['EXT_BODY', 'Ex_B_normal'],
    carbonMaterials: ['EXT_CARBON', 'EXT_OTHER_CARBON'],
    glassMaterials: ['EXT_GLASS', 'NAV_GLASS', 'EXT_WHEEL_GLASS'],
    tireMaterials: ['EXT_Tyre'],
    metalMaterials: ['RIM_BLACK', 'EXT_RIM_GREY', 'material', 'brake_5', 'brake_4', 'caliper_metal_cu', 'INT_CHROME', 'MIRROR'],
    brakeLightMaterials: ['REAR_LED', 'T_B_L'],
    interiorMaterials: ['INT_PLASTIC', 'INT_BROWN_ALCNT', 'INT_CARBON', 'INT_PLASTIC_GLOSS', 'INT_SATIN', 'SEAT_PORSCHE', 'STEER_WHITE_ALCNT'],
    alphaDecalMaterials: [
      'MISSION_X_LABEL', 'SIDE_LABEL', 'SEAT_PORSCHE',
      'GRID', 'INT_STICKER', 'REAR_RIM_LABEL',
      'caliper_2', 'phong2',
    ],
    materialOverrides: {
      EXT_BODY: {
        color: 0x161b24,
        metalness: 0.38,
        roughness: 0.16,
        clearcoat: 1.0,
        clearcoatRoughness: 0.042,
        envMapIntensity: 1.18,
      },
      Ex_B_normal: {
        color: 0x161b24,
        metalness: 0.38,
        roughness: 0.16,
        clearcoat: 1.0,
        clearcoatRoughness: 0.042,
        envMapIntensity: 1.18,
      },
      EXT_CARBON: {
        color: 0x181c24,
        metalness: 0.16,
        roughness: 0.34,
        clearcoat: 0.66,
        clearcoatRoughness: 0.18,
        envMapIntensity: 0.94,
      },
      EXT_OTHER_CARBON: {
        color: 0x181c24,
        metalness: 0.16,
        roughness: 0.34,
        clearcoat: 0.66,
        clearcoatRoughness: 0.18,
        envMapIntensity: 0.94,
      },
      caliper_metal_cu: {
        color: 0x00e5ff,
        emissive: 0x00c8ff,
        emissiveIntensity: 1.25,
        metalness: 0.45,
        roughness: 0.24,
      },
      RIM_BLACK: {
        color: 0x161b24,
        metalness: 0.90,
        roughness: 0.18,
        envMapIntensity: 1.45,
      },
      EXT_RIM_GREY: {
        color: 0x161b24,
        metalness: 0.90,
        roughness: 0.18,
        envMapIntensity: 1.45,
      },
      REAR_LED: {
        color: GT7_BRAKE_ALBEDO_HEX,
        emissive: GT7_BRAKE_EMISSIVE_HEX,
        emissiveIntensity: 1.75,
        metalness: 0.0,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
      },
      T_B_L: {
        color: GT7_BRAKE_ALBEDO_HEX,
        emissive: GT7_BRAKE_EMISSIVE_HEX,
        emissiveIntensity: 1.75,
        metalness: 0.0,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
      },
    },
    skipShadowMaterials: ['INT_PLASTIC', 'INT_BROWN_ALCNT', 'INT_CARBON', 'INT_PLASTIC_GLOSS', 'INT_SATIN', 'SEAT_PORSCHE', 'STEER_WHITE_ALCNT'],
    wheelNodePatterns: {
      fl: /^WHEEL_LF$/i,
      fr: /^WHEEL_RF$/i,
      rl: /^WHEEL_LR$/i,
      rr: /^WHEEL_RR$/i,
    },
    hoodCam: {
      forwardZ: 0.72,
      heightY: 1.08,
      lookAheadZ: 28,
      lookY: 0.82,
    },
    cockpitCam: {
      lateralX: 0.29,
      heightY: 0.85,
      forwardZ: -0.12,
      lookAheadZ: 28,
      lookY: 0.79,
    },
    dashCam: {
      lateralX: 0.29,
      heightY: 0.85,
      forwardZ: 0.12,
      lookAheadZ: 28,
      lookY: 0.81,
    },
    cockpitDisplay: {
      pos: [0.288, 0.725, 0.296],
      width: 0.122,
      height: 0.052,
      tiltX: 0.22,
      attachToSteeringWheel: true,
    },
    steeringWheel: {
      nodePattern: /^STEER_HR$/i,
      tiltX: 0.22,
      maxRad: 1.9,
    },
    exhaustOffsets: [[-0.24, 0.36, -2.18], [0.24, 0.36, -2.18]],
    headlightOffsets: [[-0.66, 0.56, 2.00], [0.66, 0.56, 2.00]],
    taillightOffsets: [[-0.66, 0.68, -2.12], [0.66, 0.68, -2.12]],
    headlightSpec: {
      style: 'native',
      mainMaterials: ['FRONT_REFRAC'],
      mainColor: 0xb8f0ff,
      beamColor: 0xd6f4ff,
    },
  },
};

export interface LoadedCarModel {
  rig: CarRig;
  sizeBytes: number;
  triangles: number;
}

let sharedLoader: GLTFLoader | null = null;

function getSharedGltfLoader(): GLTFLoader {
  if (sharedLoader) return sharedLoader;
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath('/draco/');
  loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);
  sharedLoader = loader;
  return loader;
}

function inList(name: string | undefined, list: string[] | undefined): boolean {
  if (!name || !list || list.length === 0) return false;
  const lower = name.toLowerCase();
  return list.some((item) => item.toLowerCase() === lower);
}

function findOverride(name: string | undefined, overrides: Record<string, MaterialOverride> | undefined): MaterialOverride | undefined {
  if (!name || !overrides) return undefined;
  if (overrides[name]) return overrides[name];
  const lower = name.toLowerCase();
  for (const key of Object.keys(overrides)) {
    if (key.toLowerCase() === lower) return overrides[key];
  }
  return undefined;
}

function getMaterialMapsSummary(mat: THREE.Material): string[] {
  const m = mat as THREE.MeshStandardMaterial;
  const maps: string[] = [];
  if (m.map) maps.push('map');
  if (m.normalMap) maps.push('normal');
  if (m.roughnessMap) maps.push('rough');
  if (m.metalnessMap) maps.push('metal');
  if (m.emissiveMap) maps.push('emissive');
  if (m.aoMap) maps.push('ao');
  if (m.alphaMap) maps.push('alpha');
  return maps;
}

/**
 * Sets anisotropy without triggering `needsUpdate = true` on already-loaded ImageBitmap textures.
 */
function configureTextureAnisotropy(mat: THREE.MeshStandardMaterial, maxAniso: number): void {
  const texs = [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap, mat.emissiveMap, mat.alphaMap];
  for (const t of texs) {
    if (!t) continue;
    t.anisotropy = maxAniso;
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const liverySrcPixelCache = new WeakMap<THREE.Texture, { w: number; h: number; data: Uint8ClampedArray }>();

/**
 * Selectively repaints neutral gray bodywork pixels on a livery texture to `targetHex`
 * while keeping dark logos, white numbers, red stripes, and colored sponsor decals crisp.
 * Uses a cached 1024px source pixel buffer so rapid color-wheel scrolling stays silky smooth.
 */
function createRecoloredLiveryTexture(
  srcTex: THREE.Texture,
  targetHex: number,
  maxAniso: number,
  opts: Omit<LiveryRecolorOptions, 'hex'> = {},
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined' || !srcTex.image) return null;

  let cached = liverySrcPixelCache.get(srcTex);
  if (!cached) {
    const img = srcTex.image as HTMLImageElement | ImageBitmap | HTMLCanvasElement;
    const rawW = (img as HTMLImageElement).naturalWidth || (img as ImageBitmap).width || 0;
    const rawH = (img as HTMLImageElement).naturalHeight || (img as ImageBitmap).height || 0;
    if (rawW <= 0 || rawH <= 0) return null;

    const scale = Math.min(1, 1024 / Math.max(rawW, rawH));
    const w = Math.max(1, Math.round(rawW * scale));
    const h = Math.max(1, Math.round(rawH * scale));
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = w;
    srcCanvas.height = h;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) return null;
    try {
      srcCtx.drawImage(img as CanvasImageSource, 0, 0, w, h);
      const srcImgData = srcCtx.getImageData(0, 0, w, h);
      cached = { w, h, data: new Uint8ClampedArray(srcImgData.data) };
      liverySrcPixelCache.set(srcTex, cached);
    } catch (err) {
      console.warn('[CAR GLB] Selective livery recolor failed, keeping original map:', err);
      return null;
    }
  }

  const { w, h, data: srcData } = cached;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  try {
    const imgData = ctx.createImageData(w, h);
    const data = imgData.data;

    const tr = (targetHex >> 16) & 255;
    const tg = (targetHex >> 8) & 255;
    const tb = targetHex & 255;
    const lumMin = opts.lumMin ?? 74;
    const lumMax = opts.lumMax ?? 222;
    const satMax = opts.satMax ?? 0.24;
    const lumRef = opts.lumRef ?? 168;
    const invLumRef = 1 / lumRef;
    const satLow = satMax * 0.55;
    const lumMinLo = lumMin - 18;
    const lumMinHi = lumMin + 14;
    const lumMaxLo = lumMax - 12;
    const lumMaxHi = lumMax + 14;

    for (let i = 0; i < srcData.length; i += 4) {
      const r = srcData[i];
      const g = srcData[i + 1];
      const b = srcData[i + 2];
      const a = srcData[i + 3];
      const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
      const sat = max > 0 ? (max - min) / max : 0;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      if (sat < satMax && lum > lumMinLo && lum < lumMaxHi) {
        const satW = 1 - smoothstep(satLow, satMax, sat);
        const lowW = smoothstep(lumMinLo, lumMinHi, lum);
        const highW = 1 - smoothstep(lumMaxLo, lumMaxHi, lum);
        const mask = satW * lowW * highW;
        if (mask > 0.001) {
          let shade = lum * invLumRef;
          if (shade < 0.28) shade = 0.28;
          else if (shade > 1.32) shade = 1.32;
          const nr = tr * shade > 255 ? 255 : tr * shade;
          const ng = tg * shade > 255 ? 255 : tg * shade;
          const nb = tb * shade > 255 ? 255 : tb * shade;
          data[i] = (r + (nr - r) * mask + 0.5) | 0;
          data[i + 1] = (g + (ng - g) * mask + 0.5) | 0;
          data[i + 2] = (b + (nb - b) * mask + 0.5) | 0;
          data[i + 3] = a;
          continue;
        }
      }
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }

    ctx.putImageData(imgData, 0, 0);
  } catch (err) {
    console.warn('[CAR GLB] Selective livery recolor failed, keeping original map:', err);
    return null;
  }

  const out = new THREE.CanvasTexture(canvas);
  out.flipY = srcTex.flipY;
  out.wrapS = srcTex.wrapS;
  out.wrapT = srcTex.wrapT;
  out.repeat.copy(srcTex.repeat);
  out.offset.copy(srcTex.offset);
  out.center.copy(srcTex.center);
  out.rotation = srcTex.rotation;
  out.colorSpace = THREE.SRGBColorSpace;
  out.anisotropy = maxAniso;
  out.needsUpdate = true;
  return out;
}

/**
 * Upgrades a MeshStandardMaterial to MeshPhysicalMaterial ONLY when clearcoat is actually needed
 * (paint, glass, brake lights, or explicit clearcoat override), preserving all existing maps.
 */
function upgradeStandardToPhysical(src: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
  const phys = new THREE.MeshPhysicalMaterial({
    name: src.name,
    color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
    map: src.map ?? null,
    normalMap: src.normalMap ?? null,
    normalScale: src.normalScale ? src.normalScale.clone() : new THREE.Vector2(1, 1),
    roughnessMap: src.roughnessMap ?? null,
    roughness: typeof src.roughness === 'number' ? src.roughness : 0.5,
    metalnessMap: src.metalnessMap ?? null,
    metalness: typeof src.metalness === 'number' ? src.metalness : 0.0,
    aoMap: src.aoMap ?? null,
    aoMapIntensity: typeof src.aoMapIntensity === 'number' ? src.aoMapIntensity : 1,
    emissive: src.emissive ? src.emissive.clone() : new THREE.Color(0x000000),
    emissiveMap: src.emissiveMap ?? null,
    emissiveIntensity: typeof src.emissiveIntensity === 'number' ? src.emissiveIntensity : 1,
    alphaMap: src.alphaMap ?? null,
    alphaTest: src.alphaTest ?? 0,
    transparent: Boolean(src.transparent),
    opacity: typeof src.opacity === 'number' ? src.opacity : 1,
    side: src.side ?? THREE.DoubleSide,
    shadowSide: src.shadowSide ?? THREE.DoubleSide,
    vertexColors: Boolean(src.vertexColors),
    depthWrite: src.depthWrite !== undefined ? src.depthWrite : true,
    envMapIntensity: typeof src.envMapIntensity === 'number' ? src.envMapIntensity : 1,
  });
  return phys;
}

function computeExactWorldBox(obj: THREE.Object3D): THREE.Box3 {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const tmp = new THREE.Vector3();
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh && child.visible) {
      expandBoxByMeshVertices(box, child, tmp);
    }
  });
  return box;
}

/**
 * Splits a single car-wide merged tire/rim mesh (e.g. Supra GT300) into 4 compact
 * corner meshes (FL, FR, RL, RR) in chassis-local space so every wheel spins & steers independently.
 */
function splitMergedWheelMeshByQuadrant(
  mesh: THREE.Mesh,
  chassis: THREE.Object3D,
  geometriesOut: Set<THREE.BufferGeometry>,
): THREE.Mesh[] {
  const geo = mesh.geometry;
  const posAttr = geo?.getAttribute('position');
  if (!posAttr) return [];

  mesh.updateMatrixWorld(true);
  chassis.updateMatrixWorld(true);
  const toChassis = new THREE.Matrix4().copy(chassis.matrixWorld).invert().multiply(mesh.matrixWorld);
  const normalMat = new THREE.Matrix3().getNormalMatrix(toChassis);
  const idx = geo.index;
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(posAttr.count / 3);
  if (triCount < 4) return [];

  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const buckets: [number[], number[], number[], number[]] = [[], [], [], []]; // FL, FR, RL, RR

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    va.fromBufferAttribute(posAttr, i0).applyMatrix4(toChassis);
    vb.fromBufferAttribute(posAttr, i1).applyMatrix4(toChassis);
    vc.fromBufferAttribute(posAttr, i2).applyMatrix4(toChassis);
    const cx = (va.x + vb.x + vc.x) / 3;
    const cz = (va.z + vb.z + vc.z) / 3;
    const bIdx = cx >= 0 ? (cz >= 0 ? 0 : 2) : (cz >= 0 ? 1 : 3);
    buckets[bIdx].push(i0, i1, i2);
  }

  const attrNames = Object.keys(geo.attributes);
  const cornerTags = ['FL', 'FR', 'RL', 'RR'] as const;
  const outMeshes: THREE.Mesh[] = [];
  const tmpV = new THREE.Vector3();

  for (let b = 0; b < 4; b++) {
    const list = buckets[b];
    if (list.length === 0) continue;

    const oldToNew = new Int32Array(posAttr.count);
    oldToNew.fill(-1);
    const newToOld: number[] = [];
    const newIdx: number[] = new Array(list.length);

    for (let k = 0; k < list.length; k++) {
      const oi = list[k];
      let ni = oldToNew[oi];
      if (ni === -1) {
        ni = newToOld.length;
        oldToNew[oi] = ni;
        newToOld.push(oi);
      }
      newIdx[k] = ni;
    }

    const subGeo = new THREE.BufferGeometry();
    for (const name of attrNames) {
      const src = geo.getAttribute(name);
      if (!src) continue;
      const itemSize = src.itemSize;
      const arr = new Float32Array(newToOld.length * itemSize);
      if (name === 'position') {
        for (let ni = 0; ni < newToOld.length; ni++) {
          tmpV.fromBufferAttribute(src, newToOld[ni]).applyMatrix4(toChassis);
          arr[ni * 3] = tmpV.x;
          arr[ni * 3 + 1] = tmpV.y;
          arr[ni * 3 + 2] = tmpV.z;
        }
      } else if (name === 'normal' && itemSize === 3) {
        for (let ni = 0; ni < newToOld.length; ni++) {
          tmpV.fromBufferAttribute(src, newToOld[ni]).applyMatrix3(normalMat).normalize();
          arr[ni * 3] = tmpV.x;
          arr[ni * 3 + 1] = tmpV.y;
          arr[ni * 3 + 2] = tmpV.z;
        }
      } else {
        for (let ni = 0; ni < newToOld.length; ni++) {
          const oi = newToOld[ni];
          for (let c = 0; c < itemSize; c++) {
            arr[ni * itemSize + c] = src.array[oi * itemSize + c] as number;
          }
        }
      }
      subGeo.setAttribute(name, new THREE.BufferAttribute(arr, itemSize, src.normalized));
    }
    subGeo.setIndex(newIdx);
    subGeo.computeBoundingBox();
    subGeo.computeBoundingSphere();
    geometriesOut.add(subGeo);

    const subMesh = new THREE.Mesh(subGeo, mesh.material);
    subMesh.name = `${mesh.name || 'wheel'}_${cornerTags[b]}`;
    subMesh.castShadow = mesh.castShadow;
    subMesh.receiveShadow = mesh.receiveShadow;
    chassis.add(subMesh);
    outMeshes.push(subMesh);
  }

  mesh.visible = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  if (mesh.parent) mesh.parent.remove(mesh);
  return outMeshes;
}

function expandBoxByMeshVertices(box: THREE.Box3, mesh: THREE.Mesh, tmpVec: THREE.Vector3): void {
  const posAttr = mesh.geometry?.getAttribute('position');
  if (!posAttr) return;
  const matWorld = mesh.matrixWorld;
  for (let i = 0; i < posAttr.count; i++) {
    tmpVec.fromBufferAttribute(posAttr, i).applyMatrix4(matWorld);
    box.expandByPoint(tmpVec);
  }
}

/**
 * Non-destructive normal sanity & orientation check:
 * 1. Recomputes vertex normals ONLY if missing, containing NaN, or if >5% are near-zero length.
 * 2. Compares local vertex normals against triangle winding; if >75% are inverted, negates every
 *    vertex normal in place (preserving original smooth shading while fixing dot(N, V) & Fresnel!).
 */
function ensureValidNormals(geometry: THREE.BufferGeometry): { recomputed: boolean; flipped: boolean } {
  const pos = geometry.getAttribute('position');
  let norm = geometry.getAttribute('normal');
  let recomputed = false;

  if (!norm || norm.count === 0) {
    geometry.computeVertexNormals();
    norm = geometry.getAttribute('normal');
    recomputed = true;
  } else {
    let badCount = 0;
    for (let i = 0; i < norm.count; i++) {
      const x = norm.getX(i);
      const y = norm.getY(i);
      const z = norm.getZ(i);
      const lenSq = x * x + y * y + z * z;
      if (!Number.isFinite(lenSq) || lenSq < 1e-4) {
        badCount++;
      }
    }
    if (badCount > norm.count * 0.05) {
      geometry.computeVertexNormals();
      norm = geometry.getAttribute('normal');
      recomputed = true;
    }
  }

  let flipped = false;
  if (!recomputed && pos && norm && norm.count === pos.count) {
    const idx = geometry.index;
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    if (triCount > 0) {
      const step = Math.max(1, Math.floor(triCount / 200));
      const va = new THREE.Vector3();
      const vb = new THREE.Vector3();
      const vc = new THREE.Vector3();
      const na = new THREE.Vector3();
      let aligned = 0;
      let inverted = 0;

      for (let t = 0; t < triCount; t += step) {
        const a = idx ? idx.getX(t * 3) : t * 3;
        const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        va.fromBufferAttribute(pos, a);
        vb.fromBufferAttribute(pos, b);
        vc.fromBufferAttribute(pos, c);
        na.fromBufferAttribute(norm, a);
        const faceN = vb.sub(va).cross(vc.sub(va));
        if (faceN.lengthSq() < 1e-12) continue;
        if (faceN.dot(na) >= 0) aligned++;
        else inverted++;
      }

      const total = aligned + inverted;
      if (total > 0 && inverted / total > 0.75) {
        for (let i = 0; i < norm.count; i++) {
          norm.setXYZ(i, -norm.getX(i), -norm.getY(i), -norm.getZ(i));
        }
        norm.needsUpdate = true;
        flipped = true;
      }
    }
  }

  return { recomputed, flipped };
}

/**
 * Loads, diagnoses raw glTF state, normalizes via exact vertices (center + tire grounding),
 * separates paint/carbon/glass/metal/tire/light materials without overwriting original textures,
 * binds concentric wheel pivots, adds radial contact shadow, and logs per-vehicle diagnostics.
 */
export async function loadCarModelRig(
  slotKey: CarSlotKey,
  contactShadowMap: THREE.Texture,
  castShadow: boolean,
  maxAniso: number,
  onProgress?: (loaded: number, total: number) => void,
): Promise<LoadedCarModel> {
  const config = CAR_CONFIGS[slotKey];
  const loader = getSharedGltfLoader();

  let reportedTotal = 0;
  const gltf = await loader.loadAsync(config.path, (evt) => {
    if (evt.total > 0) reportedTotal = evt.total;
    if (onProgress && evt.total > 0) onProgress(evt.loaded, evt.total);
  });

  const sizeBytes = reportedTotal;
  const rawScene = gltf.scene;

  // 1. Raw Diagnostics (before any material edits)
  const parserJson = (gltf as unknown as { parser?: { json?: { extensionsUsed?: string[]; extensionsRequired?: string[] } } }).parser?.json;
  const extensionsUsed = parserJson?.extensionsUsed ?? [];
  const extensionsRequired = parserJson?.extensionsRequired ?? [];
  const unknownExtensions = new Set<string>();
  const vertexColorMeshes: string[] = [];
  const rawMatSet = new Set<THREE.Material>();

  rawScene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.geometry?.attributes?.color) {
      vertexColorMeshes.push(obj.name || '(unnamed)');
    }
    const objExts = obj.userData?.gltfExtensions;
    if (objExts && typeof objExts === 'object') {
      for (const k of Object.keys(objExts)) unknownExtensions.add(k);
    }
    const srcMats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of srcMats) {
      if (!m) continue;
      rawMatSet.add(m);
      const matExts = m.userData?.gltfExtensions;
      if (matExts && typeof matExts === 'object') {
        for (const k of Object.keys(matExts)) unknownExtensions.add(k);
      }
    }
  });

  if (unknownExtensions.size > 0 || extensionsUsed.includes('KHR_materials_pbrSpecularGlossiness')) {
    console.warn(`[CAR GLB RAW] ${config.label} — unbekannte/nicht unterstützte glTF-Extensions:`, {
      extensionsUsed,
      extensionsRequired,
      unknownExtensions: [...unknownExtensions],
    });
  }

  const rawMaterialRows = [...rawMatSet].map((mat) => {
    const s = mat as THREE.MeshStandardMaterial;
    return {
      name: s.name || '(unnamed)',
      type: s.type,
      colorHex: s.color ? `#${s.color.getHexString()}` : '-',
      hasMap: Boolean(s.map),
      hasNormalMap: Boolean(s.normalMap),
      hasRoughnessMap: Boolean(s.roughnessMap),
      hasMetalnessMap: Boolean(s.metalnessMap),
      metalness: typeof s.metalness === 'number' ? Number(s.metalness.toFixed(3)) : null,
      roughness: typeof s.roughness === 'number' ? Number(s.roughness.toFixed(3)) : null,
      transparent: Boolean(s.transparent),
      opacity: typeof s.opacity === 'number' ? Number(s.opacity.toFixed(3)) : null,
      side: s.side,
    };
  });

  console.groupCollapsed(`[CAR GLB RAW] ${config.label} — ${rawMaterialRows.length} Materialien | VertexColors: ${vertexColorMeshes.length} Meshes`);
  console.log('Extensions:', { extensionsUsed, extensionsRequired, unknownExtensions: [...unknownExtensions] });
  console.log('Vertex Colors:', { vertexColorMeshCount: vertexColorMeshes.length, vertexColorMeshes });
  console.table(rawMaterialRows);
  console.groupEnd();

  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  const alignGroup = new THREE.Group();
  alignGroup.rotation.y = config.rotationY;
  alignGroup.add(rawScene);
  chassis.add(alignGroup);

  // Track unique processed materials, slim AI standard clones, shadow metadata & triangles
  const processedMatMap = new Map<THREE.Material, THREE.Material>();
  const aiMatMap = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const matSwapList: Array<{
    mesh: THREE.Mesh;
    playerMat: THREE.Material | THREE.Material[];
    aiMat: THREE.Material | THREE.Material[];
  }> = [];
  const meshShadowMeta: Array<{ mesh: THREE.Mesh; baseCast: boolean }> = [];
  const cockpitHideMeshes: THREE.Mesh[] = [];
  const cockpitGlassEntries: Array<{
    mat: THREE.MeshStandardMaterial;
    baseOpacity: number;
    baseEnvIntensity: number;
    baseSide: THREE.Side;
  }> = [];
  const cockpitGlassSet = new Set<THREE.MeshStandardMaterial>();
  const checkedGeometries = new Set<THREE.BufferGeometry>();
  const brakeLightMats: THREE.MeshStandardMaterial[] = [];
  const frontMainMats: THREE.MeshStandardMaterial[] = [];
  const frontAuxMats: THREE.MeshStandardMaterial[] = [];
  const numberPlateMats: THREE.MeshStandardMaterial[] = [];
  const hlSpec = config.headlightSpec;
  const hlIsNative = hlSpec.style === 'native';
  const livePaintEntries: Array<{
    mat: THREE.MeshPhysicalMaterial;
    aiMat?: THREE.MeshStandardMaterial;
    origMap: THREE.Texture | null;
    origColorHex: number;
    cache: Map<PlayerPaintId, THREE.Texture>;
  }> = [];
  const geometries = new Set<THREE.BufferGeometry>();
  const textures = new Set<THREE.Texture>();
  const meshNames: string[] = [];
  const tireMeshes: THREE.Mesh[] = [];
  let recomputedNormalsCount = 0;
  let flippedNormalsCount = 0;
  let triangles = 0;

  // 2. Process materials selectively (keep original instances unless clearcoat upgrade is required)
  rawScene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mesh = obj as THREE.Mesh;
    meshNames.push(mesh.name || '(unnamed)');
    if (mesh.geometry) {
      geometries.add(mesh.geometry);
      if (!checkedGeometries.has(mesh.geometry)) {
        checkedGeometries.add(mesh.geometry);
        const normRes = ensureValidNormals(mesh.geometry);
        if (normRes.recomputed) recomputedNormalsCount++;
        if (normRes.flipped) flippedNormalsCount++;
      }
      const posAttr = mesh.geometry.getAttribute('position');
      if (mesh.geometry.index) {
        triangles += Math.floor(mesh.geometry.index.count / 3);
      } else if (posAttr) {
        triangles += Math.floor(posAttr.count / 3);
      }
    }

    const srcMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const outMats: THREE.Material[] = [];
    let shouldHide = false;
    let hideInCockpit = false;
    let isGlass = false;
    let isInterior = false;
    let isSkipShadow = false;
    let isTire = false;
    let isNonSilhouette = false;

    for (const srcMat of srcMats) {
      if (!srcMat) continue;
      const matName = srcMat.name || '';
      const rawOpacity = (srcMat as THREE.MeshStandardMaterial).opacity ?? 1;

      if (inList(matName, config.hiddenMaterials) || (srcMat.transparent && rawOpacity < 0.02)) {
        shouldHide = true;
      }
      if (inList(matName, config.cockpitHiddenMaterials)) {
        hideInCockpit = true;
      }

      let outMat = processedMatMap.get(srcMat);
      if (!outMat) {
        const override = findOverride(matName, config.materialOverrides);
        const isBrake = inList(matName, config.brakeLightMaterials) || /brake.?light|tail.?light|rear.?led|redglass/i.test(matName);
        const isNumberPlate = /numberplate|lumirank|race_num/i.test(matName);
        const isFrontMainHl = hlIsNative && inList(matName, hlSpec.mainMaterials);
        const isFrontAuxHl = hlIsNative && inList(matName, hlSpec.auxMaterials);
        const matIsGlass = inList(matName, config.glassMaterials);
        const matIsAlphaDecal = inList(matName, config.alphaDecalMaterials);
        const matIsTire = inList(matName, config.tireMaterials);
        const matIsMetal = inList(matName, config.metalMaterials);
        const matIsInterior = inList(matName, config.interiorMaterials);
        const matIsPaint = inList(matName, config.paintMaterials);
        const matIsCarbon =
          !matIsInterior &&
          !matIsPaint &&
          !matIsGlass &&
          !matIsTire &&
          !matIsMetal &&
          !isBrake &&
          !isFrontMainHl &&
          !isFrontAuxHl &&
          (inList(matName, config.carbonMaterials) ||
            (/(?:^|[_.\-\s])(?:carbon|kevlar|cf)(?:$|[_.\-\s0-9])/i.test(matName) && !/^int_/i.test(matName)));

        const needsPhysical =
          Boolean(override && typeof override.clearcoat === 'number' && override.clearcoat > 0) ||
          matIsPaint ||
          matIsCarbon ||
          matIsGlass ||
          isBrake;

        const targetMat: THREE.Material =
          needsPhysical && srcMat instanceof THREE.MeshStandardMaterial && !(srcMat instanceof THREE.MeshPhysicalMaterial)
            ? upgradeStandardToPhysical(srcMat)
            : srcMat;

        // Disable glTF KHR_materials_transmission across all cars: prevents WebGLRenderer from re-rendering
        // the entire opaque scene (+1.7M tris / ~450 draw calls) into transmissionRenderTarget every frame
        if (
          targetMat instanceof THREE.MeshPhysicalMaterial &&
          (targetMat.transmission > 0 || targetMat.transmissionMap)
        ) {
          targetMat.transmission = 0;
          targetMat.transmissionMap = null;
          targetMat.thickness = 0;
        }

        if (targetMat instanceof THREE.MeshStandardMaterial) {
          for (const t of [targetMat.map, targetMat.normalMap, targetMat.roughnessMap, targetMat.metalnessMap, targetMat.aoMap, targetMat.emissiveMap, targetMat.alphaMap]) {
            if (t) textures.add(t);
          }
          configureTextureAnisotropy(targetMat, maxAniso);

          // Category defaults (never apply clearcoat globally!)
          if (isBrake) {
            targetMat.roughness = 0.12;
            targetMat.metalness = 0.0;
            if (targetMat instanceof THREE.MeshPhysicalMaterial) {
              targetMat.clearcoat = 1.0;
              targetMat.clearcoatRoughness = 0.03;
            }
            if (!targetMat.map) {
              targetMat.color.setHex(GT7_BRAKE_ALBEDO_HEX);
            }
            targetMat.emissive.setHex(GT7_BRAKE_EMISSIVE_HEX);
            const baseE = Math.max(1.45, targetMat.emissiveIntensity || 1.45);
            targetMat.emissiveIntensity = baseE;
            targetMat.userData.baseEmissive = baseE;
            targetMat.transparent = false;
            targetMat.opacity = 1.0;
            targetMat.depthWrite = true;
            brakeLightMats.push(targetMat);
          } else if (isFrontMainHl) {
            targetMat.color.setHex(hlSpec.mainColor);
            targetMat.emissive.setHex(hlSpec.mainColor);
            targetMat.emissiveIntensity = 0.75;
            targetMat.roughness = 0.14;
            targetMat.metalness = 0.05;
            targetMat.transparent = false;
            targetMat.opacity = 1.0;
            targetMat.depthWrite = true;
            frontMainMats.push(targetMat);
          } else if (isFrontAuxHl) {
            const auxHex = hlSpec.auxColor ?? hlSpec.mainColor;
            targetMat.color.setHex(auxHex);
            targetMat.emissive.setHex(auxHex);
            targetMat.emissiveIntensity = 0.0;
            targetMat.roughness = 0.18;
            targetMat.metalness = 0.08;
            targetMat.transparent = false;
            targetMat.opacity = 1.0;
            targetMat.depthWrite = true;
            frontAuxMats.push(targetMat);
          } else if (matIsGlass && !shouldHide) {
            targetMat.roughness = 0.06;
            targetMat.metalness = 0.12;
            if (targetMat instanceof THREE.MeshPhysicalMaterial) {
              targetMat.ior = 1.52;
              targetMat.reflectivity = 0.85;
              targetMat.specularIntensity = 0.76;
              targetMat.clearcoat = 0.55;
              targetMat.clearcoatRoughness = 0.075;
            }
            targetMat.envMapIntensity = 1.15;
            if (!targetMat.map) {
              targetMat.color.setHex(0x14202c);
            }
            targetMat.transparent = true;
            targetMat.opacity = Math.min(0.68, Math.max(0.36, rawOpacity > 0.05 ? rawOpacity : 0.48));
            targetMat.depthWrite = false;
          } else if (matIsTire) {
            targetMat.roughness = 0.84;
            targetMat.metalness = 0.0;
            if (targetMat instanceof THREE.MeshPhysicalMaterial) {
              targetMat.clearcoat = 0.0;
            }
            targetMat.envMapIntensity = 0.42;
            if (!targetMat.map && targetMat.color.r > 0.45) {
              targetMat.color.multiplyScalar(0.38);
            }
          } else if (matIsMetal) {
            targetMat.metalness = Math.max(0.84, Math.min(0.96, targetMat.metalness > 0.2 ? targetMat.metalness : 0.88));
            targetMat.roughness = Math.max(0.12, Math.min(0.30, targetMat.roughness > 0 ? targetMat.roughness : 0.20));
            if (targetMat instanceof THREE.MeshPhysicalMaterial) {
              targetMat.clearcoat = 0.0;
            }
            targetMat.envMapIntensity = 1.45;
          } else if (matIsCarbon) {
            // Satin-matte exposed motorsport carbon (diffuser, rear wing, splitter, aero ducts)
            targetMat.metalness = Math.max(0.08, Math.min(0.22, targetMat.metalness > 0 ? targetMat.metalness : 0.14));
            targetMat.roughness = Math.max(0.28, Math.min(0.42, targetMat.roughness > 0 ? targetMat.roughness : 0.34));
            if (targetMat instanceof THREE.MeshPhysicalMaterial) {
              targetMat.clearcoat = 0.62;
              targetMat.clearcoatRoughness = 0.18;
              targetMat.specularIntensity = 0.78;
            }
            targetMat.envMapIntensity = 0.92;
          } else if (matIsInterior) {
            if (targetMat instanceof THREE.MeshPhysicalMaterial) {
              targetMat.clearcoat = 0.0;
            }
            targetMat.envMapIntensity = 0.35;
          } else if (matIsPaint) {
            if (targetMat instanceof THREE.MeshPhysicalMaterial) {
              targetMat.clearcoat = 0.82;
              targetMat.clearcoatRoughness = 0.11;
              targetMat.specularIntensity = 0.68;
              const flakeNormal = getSharedMetallicFlakeNormalMap();
              if (flakeNormal && !targetMat.normalMap) {
                targetMat.normalMap = flakeNormal;
                targetMat.normalScale.set(0.055, 0.055);
              }
            }
            targetMat.envMapIntensity = 0.82;
          } else if (!matIsAlphaDecal && targetMat instanceof THREE.MeshPhysicalMaterial) {
            // Strip stray glTF clearcoat from non-paint/non-glass/non-carbon trim unless override sets it
            targetMat.clearcoat = 0.0;
          }

          // Explicit per-car material overrides
          if (override) {
            if (override.preserveMap === false) {
              targetMat.map = null;
            }
            if (override.recolorLivery && targetMat.map) {
              const recolored = createRecoloredLiveryTexture(
                targetMat.map,
                override.recolorLivery.hex,
                maxAniso,
                override.recolorLivery,
              );
              if (recolored) {
                targetMat.map = recolored;
                targetMat.needsUpdate = true;
                textures.add(recolored);
              }
            }
            if (override.color !== undefined) targetMat.color.setHex(override.color);
            if (override.metalness !== undefined) targetMat.metalness = override.metalness;
            if (override.roughness !== undefined) targetMat.roughness = override.roughness;
            if (override.envMapIntensity !== undefined) targetMat.envMapIntensity = override.envMapIntensity;
            if (override.emissive !== undefined) targetMat.emissive.setHex(override.emissive);
            if (override.emissiveIntensity !== undefined) {
              targetMat.emissiveIntensity = override.emissiveIntensity;
              if (isBrake) {
                targetMat.userData.baseEmissive = override.emissiveIntensity;
              }
            }
            if (override.transparent !== undefined) targetMat.transparent = override.transparent;
            if (override.opacity !== undefined) targetMat.opacity = override.opacity;
            if (override.depthWrite !== undefined) targetMat.depthWrite = override.depthWrite;
            if (override.side !== undefined) targetMat.side = override.side;
            if (override.shadowSide !== undefined) targetMat.shadowSide = override.shadowSide;
            if (targetMat instanceof THREE.MeshPhysicalMaterial) {
              if (override.clearcoat !== undefined) targetMat.clearcoat = override.clearcoat;
              if (override.clearcoatRoughness !== undefined) targetMat.clearcoatRoughness = override.clearcoatRoughness;
            }
          }

          // Enforce DoubleSide + DoubleSide shadow casting on all opaque non-glass, non-alpha-decal body/trim parts
          // (fixes backface culling and shadow holes on thin panels & mirrored det<0 Ferrari nodes)
          const isOpaquePart = !matIsGlass && !matIsAlphaDecal && !shouldHide && override?.transparent !== true;
          if (isOpaquePart) {
            targetMat.transparent = false;
            targetMat.opacity = 1.0;
            targetMat.depthWrite = true;
            if (override?.side === undefined) targetMat.side = THREE.DoubleSide;
            if (override?.shadowSide === undefined) targetMat.shadowSide = THREE.DoubleSide;
          }

          if (inList(matName, config.livePaintMaterials) && targetMat instanceof THREE.MeshPhysicalMaterial) {
            livePaintEntries.push({
              mat: targetMat,
              origMap: targetMat.map ?? null,
              origColorHex: targetMat.color.getHex(),
              cache: new Map<PlayerPaintId, THREE.Texture>(),
            });
          }
          if (isNumberPlate) {
            targetMat.emissive.setHex(0xd8ecff);
            targetMat.emissiveIntensity = 0;
            numberPlateMats.push(targetMat);
          }
        }

        // Build paired lightweight MeshStandardMaterial (no clearcoat pass) for AI rival role
        if (targetMat instanceof THREE.MeshPhysicalMaterial) {
          const slim = new THREE.MeshStandardMaterial({
            name: `${targetMat.name}_ai_std`,
            color: targetMat.color.clone(),
            map: targetMat.map,
            normalMap: targetMat.normalMap,
            normalScale: targetMat.normalScale.clone(),
            roughnessMap: targetMat.roughnessMap,
            metalnessMap: targetMat.metalnessMap,
            aoMap: targetMat.aoMap,
            aoMapIntensity: targetMat.aoMapIntensity,
            emissive: targetMat.emissive.clone(),
            emissiveMap: targetMat.emissiveMap,
            emissiveIntensity: targetMat.emissiveIntensity,
            alphaMap: targetMat.alphaMap,
            alphaTest: targetMat.alphaTest,
            roughness: targetMat.roughness,
            metalness: targetMat.metalness,
            envMapIntensity: targetMat.envMapIntensity,
            transparent: targetMat.transparent,
            opacity: targetMat.opacity,
            depthWrite: targetMat.depthWrite,
            side: targetMat.side,
            shadowSide: targetMat.shadowSide,
          });
          if (isBrake) {
            slim.userData.baseEmissive = targetMat.userData.baseEmissive;
            brakeLightMats.push(slim);
          } else if (isNumberPlate) {
            numberPlateMats.push(slim);
          } else if (isFrontMainHl) {
            frontMainMats.push(slim);
          } else if (isFrontAuxHl) {
            frontAuxMats.push(slim);
          }
          aiMatMap.set(targetMat, slim);
          const lp = livePaintEntries.find((e) => e.mat === targetMat);
          if (lp) lp.aiMat = slim;
        }

        outMat = targetMat;
        processedMatMap.set(srcMat, outMat);
      }

      if (inList(matName, config.glassMaterials)) {
        isGlass = true;
        if (outMat instanceof THREE.MeshStandardMaterial && !shouldHide && !cockpitGlassSet.has(outMat)) {
          cockpitGlassSet.add(outMat);
          cockpitGlassEntries.push({
            mat: outMat,
            baseOpacity: outMat.opacity,
            baseEnvIntensity: outMat.envMapIntensity,
            baseSide: outMat.side,
          });
        }
      }
      if (inList(matName, config.interiorMaterials)) isInterior = true;
      if (inList(matName, config.skipShadowMaterials)) isSkipShadow = true;
      if (inList(matName, config.tireMaterials)) isTire = true;
      if (
        inList(matName, config.alphaDecalMaterials) ||
        inList(matName, config.brakeLightMaterials) ||
        /brake.?light|tail.?light|rear.?led|redglass/i.test(matName) ||
        (hlIsNative && (inList(matName, hlSpec.mainMaterials) || inList(matName, hlSpec.auxMaterials)))
      ) {
        isNonSilhouette = true;
      }

      outMats.push(outMat);
    }

    const playerMatVal: THREE.Material | THREE.Material[] = Array.isArray(mesh.material) ? outMats : outMats[0];
    mesh.material = playerMatVal;

    const aiOutMats = outMats.map((m) => aiMatMap.get(m) ?? m);
    if (aiOutMats.some((m, i) => m !== outMats[i])) {
      matSwapList.push({
        mesh,
        playerMat: playerMatVal,
        aiMat: Array.isArray(mesh.material) ? aiOutMats : aiOutMats[0],
      });
    }

    if (shouldHide) {
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
    } else {
      if (hideInCockpit) {
        cockpitHideMeshes.push(mesh);
      }
      const baseCast = !isGlass && !isInterior && !isSkipShadow && !isNonSilhouette;
      mesh.receiveShadow = true;
      mesh.castShadow = castShadow && baseCast;
      meshShadowMeta.push({ mesh, baseCast });
      if (isTire) tireMeshes.push(mesh);
    }
  });

  // 3. Exact vertex-based Box3 Normalization (avoids oblique-matrix AABB inflation on Ferrari)
  alignGroup.updateMatrixWorld(true);
  const fullBox = new THREE.Box3();
  const tmpVec = new THREE.Vector3();
  rawScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.visible) {
      expandBoxByMeshVertices(fullBox, obj, tmpVec);
    }
  });
  if (fullBox.isEmpty()) {
    fullBox.setFromObject(alignGroup);
  }

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  fullBox.getSize(size);
  fullBox.getCenter(center);

  const scale = config.targetLength / Math.max(0.001, size.z);
  alignGroup.scale.setScalar(scale);
  alignGroup.position.set(-center.x * scale, 0, -center.z * scale);
  alignGroup.updateMatrixWorld(true);

  // Measure bottom of visible tire meshes using exact transformed vertices
  const tireBox = new THREE.Box3();
  if (tireMeshes.length > 0) {
    for (const tm of tireMeshes) {
      expandBoxByMeshVertices(tireBox, tm, tmpVec);
    }
  }
  let groundY = !tireBox.isEmpty() ? tireBox.min.y : Infinity;
  if (!Number.isFinite(groundY)) {
    const tmpBox = new THREE.Box3().setFromObject(alignGroup);
    groundY = tmpBox.min.y;
  }
  alignGroup.position.y += -groundY + config.yOffset;
  root.updateMatrixWorld(true);

  // Skip shadow casting on tiny trim/bolt/label meshes (< 0.22 m normalized radius) across all 12 vehicles
  const tmpWorldScale = new THREE.Vector3();
  for (const meta of meshShadowMeta) {
    if (!meta.baseCast || !meta.mesh.geometry) continue;
    if (!meta.mesh.geometry.boundingSphere) {
      meta.mesh.geometry.computeBoundingSphere();
    }
    const bs = meta.mesh.geometry.boundingSphere;
    if (!bs) continue;
    meta.mesh.getWorldScale(tmpWorldScale);
    const maxAxis = Math.max(
      Math.abs(tmpWorldScale.x),
      Math.abs(tmpWorldScale.y),
      Math.abs(tmpWorldScale.z),
    );
    if (bs.radius * maxAxis < 0.22) {
      meta.baseCast = false;
      meta.mesh.castShadow = false;
    }
  }

  // 4. Heuristic / Configured Wheel Detection & Centered Pivot Reparenting (via Object3D.attach)
  const frontWheelPivots: THREE.Group[] = [];
  const wheelSpinGroups: THREE.Group[] = [];
  const wheelBlurRigs: WheelBlurRig[] = [];
  const rotorMats: THREE.MeshStandardMaterial[] = [];
  const clonedRotorSrc = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const wheelLog: string[] = [];

  const getTireAxleFrameLocal = (
    centerSource: THREE.Object3D,
  ): { localCtr: THREE.Vector3; worldCtr: THREE.Vector3; toeY: number; camberZ: number } => {
    chassis.updateMatrixWorld(true);
    const invChassis = new THREE.Matrix4().copy(chassis.matrixWorld).invert();
    const tmp = new THREE.Vector3();
    const verts: THREE.Vector3[] = [];
    const collectVerts = (onlyTire: boolean) => {
      centerSource.traverse((ch) => {
        if (!(ch instanceof THREE.Mesh) || !ch.visible) return;
        if (onlyTire) {
          const matName = Array.isArray(ch.material) ? ch.material[0]?.name || '' : ch.material?.name || '';
          const isTire =
            inList(matName, config.tireMaterials) || /tire|tyre|sidewall/i.test(`${ch.name} ${matName}`);
          if (!isTire) return;
        }
        const pos = ch.geometry?.getAttribute('position');
        if (!pos) return;
        ch.updateMatrixWorld(true);
        const mToChassis = new THREE.Matrix4().multiplyMatrices(invChassis, ch.matrixWorld);
        const stride = Math.max(1, Math.floor(pos.count / 1200));
        for (let i = 0; i < pos.count; i += stride) {
          tmp.fromBufferAttribute(pos, i).applyMatrix4(mToChassis);
          verts.push(tmp.clone());
        }
      });
    };
    collectVerts(true);
    if (verts.length < 12) {
      verts.length = 0;
      collectVerts(false);
    }

    const rawBox = new THREE.Box3();
    for (const v of verts) rawBox.expandByPoint(v);
    if (rawBox.isEmpty()) {
      const fb = computeExactWorldBox(centerSource);
      const wCtr = new THREE.Vector3();
      fb.getCenter(wCtr);
      return { localCtr: chassis.worldToLocal(wCtr.clone()), worldCtr: wCtr, toeY: 0, camberZ: 0 };
    }
    const rawCtr = new THREE.Vector3();
    rawBox.getCenter(rawCtr);

    // Find exact cylindrical spin axis via inverse power iteration on the tire vertex covariance matrix
    // (smallest-eigenvalue eigenvector points strictly along the wheel axle even with baked camber/toe)
    const mean = new THREE.Vector3();
    for (const v of verts) mean.add(v);
    mean.divideScalar(verts.length);
    let c00 = 0, c01 = 0, c02 = 0, c11 = 0, c12 = 0, c22 = 0;
    for (const v of verts) {
      const dx = v.x - mean.x;
      const dy = v.y - mean.y;
      const dz = v.z - mean.z;
      c00 += dx * dx;
      c01 += dx * dy;
      c02 += dx * dz;
      c11 += dy * dy;
      c12 += dy * dz;
      c22 += dz * dz;
    }
    const covMat = new THREE.Matrix3().set(c00, c01, c02, c01, c11, c12, c02, c12, c22);
    const det = covMat.determinant();
    let camberZ = 0;
    let toeY = 0;
    if (Math.abs(det) > 1e-12) {
      const invCov = covMat.invert();
      const axis = new THREE.Vector3(1, 0, 0);
      for (let k = 0; k < 20; k++) {
        axis.applyMatrix3(invCov).normalize();
      }
      if (axis.x < 0) axis.negate();
      // Only apply when eigenvector stays tightly near the lateral X axis (guards against irregular meshes)
      if (axis.x > 0.96) {
        camberZ = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(axis.y, -0.18, 0.18)), -0.14, 0.14);
        toeY = THREE.MathUtils.clamp(Math.atan2(-axis.z, axis.x), -0.10, 0.10);
      }
    }

    // Recompute exact bounding-box center inside the camber/toe-aligned axle frame
    const alignEuler = new THREE.Euler(0, toeY, camberZ, 'YXZ');
    const invAlignQuat = new THREE.Quaternion().setFromEuler(alignEuler).invert();
    const alignQuat = new THREE.Quaternion().setFromEuler(alignEuler);
    const alignedBox = new THREE.Box3();
    for (const v of verts) {
      tmp.copy(v).sub(rawCtr).applyQuaternion(invAlignQuat);
      alignedBox.expandByPoint(tmp);
    }
    const alignedOffset = new THREE.Vector3();
    alignedBox.getCenter(alignedOffset);
    const localCtr = alignedOffset.applyQuaternion(alignQuat).add(rawCtr);
    const worldCtr = chassis.localToWorld(localCtr.clone());
    return { localCtr, worldCtr, toeY, camberZ };
  };

  const attachCornerCluster = (
    cornerName: string,
    objects: THREE.Object3D[],
    centerSource: THREE.Object3D,
    isFront: boolean,
  ): { steer: THREE.Group; spin: THREE.Group; worldCenter: THREE.Vector3 } => {
    const { localCtr, worldCtr, toeY, camberZ } = getTireAxleFrameLocal(centerSource);

    const steerPivot = new THREE.Group();
    steerPivot.name = `pivot_${cornerName}`;
    steerPivot.position.copy(localCtr);
    chassis.add(steerPivot);

    // Align spin axis strictly with baked camber/toe so wheels rotate concentrically with zero wobble
    const axleAlign = new THREE.Group();
    axleAlign.name = `axle_${cornerName}`;
    axleAlign.rotation.order = 'YXZ';
    axleAlign.rotation.y = toeY;
    axleAlign.rotation.z = camberZ;
    steerPivot.add(axleAlign);

    const spinGroup = new THREE.Group();
    spinGroup.name = `spin_${cornerName}`;
    axleAlign.add(spinGroup);
    steerPivot.updateMatrixWorld(true);

    for (const o of objects) {
      spinGroup.attach(o);
    }

    // Auto-detect rim spoke meshes, tire radius, rim radius, and outer face X inside axleAlign for GT7 wheel blur + brake glow
    const cornerIdx = cornerName === 'FL' ? 0 : cornerName === 'FR' ? 1 : cornerName === 'RL' ? 2 : 3;
    const isLeftSide = localCtr.x >= 0;
    const sideSign = isLeftSide ? 1 : -1;
    axleAlign.updateMatrixWorld(true);
    const invAxle = new THREE.Matrix4().copy(axleAlign.matrixWorld).invert();
    const mToAxle = new THREE.Matrix4();
    const tv = new THREE.Vector3();
    const rimMeshes: THREE.Mesh[] = [];
    const discMeshes: THREE.Mesh[] = [];
    let rimRadius = 0;
    let tireRadius = 0;
    let outerFaceX = isLeftSide ? -Infinity : Infinity;
    let rimColor = new THREE.Color(0xb8c0cc);
    let rimMetalness = 0.86;
    let rimRoughness = 0.25;
    let pickedRimColor = false;

    spinGroup.traverse((ch) => {
      if (!(ch instanceof THREE.Mesh) || !ch.visible) return;
      const mat0 = (Array.isArray(ch.material) ? ch.material[0] : ch.material) as THREE.MeshStandardMaterial | undefined;
      const matName = mat0?.name || '';
      const ctx = `${ch.name} ${ch.parent?.name || ''} ${matName}`;
      const isTireMesh =
        inList(matName, config.tireMaterials) || /tire|tyre|sidewall|rubber/i.test(ctx);
      const isDiscMesh = !/caliper|susp|mechanics/i.test(ctx) && /disc|disk|rotor/i.test(ctx);
      const isCaliperMesh = /caliper|susp|mechanics/i.test(ctx);

      const pos = ch.geometry?.getAttribute('position');
      if (pos && pos.count >= 3) {
        ch.updateMatrixWorld(true);
        mToAxle.multiplyMatrices(invAxle, ch.matrixWorld);
        const stride = Math.max(1, Math.floor(pos.count / 400));
        let maxR = 0;
        for (let i = 0; i < pos.count; i += stride) {
          tv.fromBufferAttribute(pos, i).applyMatrix4(mToAxle);
          const r = Math.hypot(tv.y, tv.z);
          if (r > maxR) maxR = r;
          if (!isDiscMesh && !isCaliperMesh) {
            if (isLeftSide ? tv.x > outerFaceX : tv.x < outerFaceX) {
              outerFaceX = tv.x;
            }
          }
        }
        if (isTireMesh) {
          if (maxR > tireRadius) tireRadius = maxR;
        } else if (!isDiscMesh && !isCaliperMesh) {
          if (maxR > rimRadius) rimRadius = maxR;
        }
      }

      if (isDiscMesh) {
        discMeshes.push(ch);
      } else if (!isTireMesh && !isCaliperMesh) {
        rimMeshes.push(ch);
        if (!pickedRimColor && mat0 && mat0.color) {
          rimColor = mat0.color.clone();
          if (typeof mat0.metalness === 'number') rimMetalness = mat0.metalness;
          if (typeof mat0.roughness === 'number') rimRoughness = mat0.roughness;
          pickedRimColor = true;
        }
      }
    });

    if (tireRadius < 0.22) tireRadius = 0.34;
    if (rimRadius < 0.14 || rimRadius > tireRadius) rimRadius = tireRadius * 0.69;
    if (!Number.isFinite(outerFaceX)) outerFaceX = sideSign * 0.13;

    // Collect existing brake disc materials for incandescent glow (or add a thin carbon-ceramic disc behind spokes)
    if (discMeshes.length > 0) {
      const discSet = new Set<THREE.Mesh>(discMeshes);
      for (const dm of discMeshes) {
        const dMats = Array.isArray(dm.material) ? dm.material : [dm.material];
        const nextDMats = dMats.map((raw) => {
          if (!(raw instanceof THREE.MeshStandardMaterial)) return raw;
          let cloned = clonedRotorSrc.get(raw);
          if (!cloned) {
            cloned = raw.clone();
            cloned.emissive.setHex(0x6e1000);
            cloned.emissiveIntensity = 0;
            clonedRotorSrc.set(raw, cloned);
            rotorMats.push(cloned);
          }
          return cloned;
        });
        dm.material = Array.isArray(dm.material) ? nextDMats : nextDMats[0];
      }
      // Keep cloned brake-disc glow materials independent from matSwapList so setQualityRole never overrides them
      for (let mi = matSwapList.length - 1; mi >= 0; mi--) {
        if (discSet.has(matSwapList[mi].mesh)) {
          matSwapList.splice(mi, 1);
        }
      }
    } else {
      const fbRotorGeo = new THREE.CylinderGeometry(rimRadius * 0.72, rimRadius * 0.72, 0.024, 24);
      fbRotorGeo.rotateZ(Math.PI * 0.5);
      const fbRotorMat = new THREE.MeshStandardMaterial({
        color: 0x3b4048,
        metalness: 0.72,
        roughness: 0.48,
        emissive: 0x6e1000,
        emissiveIntensity: 0,
      });
      const fbRotor = new THREE.Mesh(fbRotorGeo, fbRotorMat);
      fbRotor.name = `gt7_rotor_${cornerName}`;
      fbRotor.position.x = outerFaceX - sideSign * 0.095;
      fbRotor.castShadow = false;
      fbRotor.receiveShadow = false;
      spinGroup.add(fbRotor);
      geometries.add(fbRotorGeo);
      rotorMats.push(fbRotorMat);
    }

    const blurRig = attachWheelBlurDisc({
      parentAxle: axleAlign,
      wheelIndex: cornerIdx,
      isLeftSide,
      rimRadius,
      tireRadius,
      outerFaceX,
      rimColor,
      rimMetalness,
      rimRoughness,
      spokeMeshes: rimMeshes,
      isPlayerInitially: true,
    });
    if (blurRig) {
      wheelBlurRigs.push(blurRig);
      // Keep cloned spoke fade materials independent from matSwapList so setQualityRole never overrides crossfade opacity
      if (rimMeshes.length > 0) {
        const rimSet = new Set<THREE.Mesh>(rimMeshes);
        for (let mi = matSwapList.length - 1; mi >= 0; mi--) {
          if (rimSet.has(matSwapList[mi].mesh)) {
            matSwapList.splice(mi, 1);
          }
        }
      }
    }

    wheelLog.push(
      `${cornerName}: ${objects.length} part(s) @ (${localCtr.x.toFixed(2)}, ${localCtr.y.toFixed(2)}, ${localCtr.z.toFixed(2)}) cam=${(camberZ * 57.3).toFixed(1)}° toe=${(toeY * 57.3).toFixed(1)}° ${isFront ? '[steer+spin]' : '[spin]'}`,
    );
    return { steer: steerPivot, spin: spinGroup, worldCenter: worldCtr };
  };

  if (config.wheelNodePatterns) {
    // Strategy A: Clean named wheel parent groups (keep topmost match per corner)
    const found: Partial<Record<'fl' | 'fr' | 'rl' | 'rr', THREE.Object3D>> = {};
    rawScene.traverse((obj) => {
      if (!obj.name) return;
      for (const k of ['fl', 'fr', 'rl', 'rr'] as const) {
        if (config.wheelNodePatterns![k].test(obj.name) && !found[k]) {
          found[k] = obj;
        }
      }
    });
    if (found.fl && found.fr && found.rl && found.rr) {
      const pFL = attachCornerCluster('FL', [found.fl], found.fl, true);
      const pFR = attachCornerCluster('FR', [found.fr], found.fr, true);
      const pRL = attachCornerCluster('RL', [found.rl], found.rl, false);
      const pRR = attachCornerCluster('RR', [found.rr], found.rr, false);

      // Attach any sibling circular brake discs outside WHEEL_* (e.g. porsche992, mustang24) so rotors spin cleanly
      const cornerEntries = [
        { key: 'FL', spin: pFL.spin, center: pFL.worldCenter },
        { key: 'FR', spin: pFR.spin, center: pFR.worldCenter },
        { key: 'RL', spin: pRL.spin, center: pRL.worldCenter },
        { key: 'RR', spin: pRR.spin, center: pRR.worldCenter },
      ];
      const wheelNodeSet = new Set<THREE.Object3D>([found.fl, found.fr, found.rl, found.rr]);
      const siblingDiscs: Array<{ mesh: THREE.Mesh; center: THREE.Vector3 }> = [];
      rawScene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
        let p: THREE.Object3D | null = obj;
        while (p) {
          if (wheelNodeSet.has(p)) return;
          p = p.parent;
        }
        const matName = Array.isArray(obj.material) ? obj.material[0]?.name || '' : obj.material?.name || '';
        const ctxName = `${obj.name} ${obj.parent?.name || ''} ${obj.parent?.parent?.name || ''} ${matName}`;
        if (/caliper|susp|mechanics/i.test(ctxName)) return;
        if (!/disc|disk|rotor/i.test(ctxName)) return;
        const b = computeExactWorldBox(obj);
        if (b.isEmpty()) return;
        const sz = new THREE.Vector3();
        b.getSize(sz);
        if (sz.x > 0.25 || sz.y < 0.22 || sz.y > 0.50 || sz.z < 0.22 || sz.z > 0.50) return;
        const c = new THREE.Vector3();
        b.getCenter(c);
        siblingDiscs.push({ mesh: obj, center: c });
      });
      for (const d of siblingDiscs) {
        let best = cornerEntries[0];
        let bestDist = Infinity;
        for (const ce of cornerEntries) {
          const dist = d.center.distanceTo(ce.center);
          if (dist < bestDist) {
            bestDist = dist;
            best = ce;
          }
        }
        if (bestDist < 0.18) {
          best.spin.attach(d.mesh);
          wheelLog.push(`Sibling disc attached to ${best.key}: ${d.mesh.name || 'disc'} (d=${bestDist.toFixed(2)}m)`);
        }
      }

      frontWheelPivots.push(pFL.steer, pFR.steer);
      wheelSpinGroups.push(pFL.spin, pFR.spin, pRL.spin, pRR.spin);
    } else {
      wheelLog.push(`Named wheel pattern incomplete: found=${Object.keys(found).join(',')}`);
    }
  } else {
    // Strategy B: Individual (or split-merged) wheel/tire/rim/rotor meshes clustered into the 4 corners
    const rawMembers: THREE.Mesh[] = [];
    const checkMember = (obj: THREE.Mesh): boolean => {
      const matName = Array.isArray(obj.material) ? obj.material[0]?.name || '' : obj.material?.name || '';
      return config.wheelMemberMaterials
        ? inList(matName, config.wheelMemberMaterials)
        : /wheel|tire|tyre|rim|brakedisk/i.test(`${obj.name} ${obj.parent?.name || ''} ${matName}`);
    };

    rawScene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
      if (checkMember(obj)) rawMembers.push(obj);
    });

    // Split any car-wide merged tire/rim meshes (e.g. Supra GT300) into 4 independent corner meshes
    const expandedMembers: THREE.Mesh[] = [];
    for (const m of rawMembers) {
      const exactB = computeExactWorldBox(m);
      const exactSz = new THREE.Vector3();
      exactB.getSize(exactSz);
      if (exactSz.x > 1.2 && exactSz.z > 1.4) {
        const parts = splitMergedWheelMeshByQuadrant(m, chassis, geometries);
        wheelLog.push(`Split merged wheel mesh ${m.name || 'mesh'} (${exactSz.x.toFixed(2)}x${exactSz.z.toFixed(2)}m) → ${parts.length} quadrants`);
        expandedMembers.push(...parts);
      } else {
        expandedMembers.push(m);
      }
    }

    const anchorTires: Array<{ tm: THREE.Mesh; c: THREE.Vector3 }> = [];
    const nonAnchors: Array<{ mesh: THREE.Mesh; box: THREE.Box3; sz: THREE.Vector3; c: THREE.Vector3; ctx: string }> = [];

    for (const obj of expandedMembers) {
      const matName = Array.isArray(obj.material) ? obj.material[0]?.name || '' : obj.material?.name || '';
      const exactB = computeExactWorldBox(obj);
      if (exactB.isEmpty()) continue;
      const mSz = new THREE.Vector3();
      const mCtr = new THREE.Vector3();
      exactB.getSize(mSz);
      exactB.getCenter(mCtr);
      if (mSz.x > 1.2 || mSz.z > 1.2) continue;

      const isAnchor = config.tireMaterialForWheelGrouping
        ? matName.toLowerCase() === config.tireMaterialForWheelGrouping.toLowerCase()
        : /tire|tyre/i.test(`${obj.name} ${obj.parent?.name || ''} ${matName}`);

      if (isAnchor && mSz.y > 0.42 && mSz.y < 1.0) {
        anchorTires.push({ tm: obj, c: mCtr });
      } else {
        const ctx = `${obj.name} ${obj.parent?.name || ''} ${matName}`;
        nonAnchors.push({ mesh: obj, box: exactB, sz: mSz, c: mCtr, ctx });
      }
    }

    if (anchorTires.length === 4) {
      const localAnchors = anchorTires.map((a) => ({
        ...a,
        lc: chassis.worldToLocal(a.c.clone()),
      }));
      const flA = localAnchors.find((a) => a.lc.x >= 0 && a.lc.z >= 0);
      const frA = localAnchors.find((a) => a.lc.x < 0 && a.lc.z >= 0);
      const rlA = localAnchors.find((a) => a.lc.x >= 0 && a.lc.z < 0);
      const rrA = localAnchors.find((a) => a.lc.x < 0 && a.lc.z < 0);

      if (flA && frA && rlA && rrA) {
        const cornerMap: Array<{ key: string; anchor: typeof flA; isFront: boolean; members: THREE.Mesh[] }> = [
          { key: 'FL', anchor: flA, isFront: true, members: [flA.tm] },
          { key: 'FR', anchor: frA, isFront: true, members: [frA.tm] },
          { key: 'RL', anchor: rlA, isFront: false, members: [rlA.tm] },
          { key: 'RR', anchor: rrA, isFront: false, members: [rrA.tm] },
        ];
        const caliperSkipped: string[] = [];

        for (const item of nonAnchors) {
          if (/caliper|susp|mechanics/i.test(item.ctx)) {
            caliperSkipped.push(item.ctx.trim());
            continue;
          }
          if (item.sz.x > 0.45 || item.sz.y > 0.72 || item.sz.z > 0.72) {
            continue;
          }
          let best = cornerMap[0];
          let bestD = Infinity;
          for (const slot of cornerMap) {
            const d = item.c.distanceTo(slot.anchor.c);
            if (d < bestD) {
              bestD = d;
              best = slot;
            }
          }
          if (bestD >= 0.36) continue;

          const yzOff = Math.hypot(item.c.y - best.anchor.c.y, item.c.z - best.anchor.c.z);
          const yzAspect =
            Math.max(item.sz.y, item.sz.z) / Math.max(0.01, Math.min(item.sz.y, item.sz.z));
          if (yzOff > 0.085 && yzAspect > 1.55) {
            caliperSkipped.push(`${item.ctx.trim()}(off=${yzOff.toFixed(2)},asp=${yzAspect.toFixed(2)})`);
            continue;
          }
          best.members.push(item.mesh);
        }

        if (caliperSkipped.length > 0) {
          wheelLog.push(`Stationary calipers/hardware kept fixed: ${caliperSkipped.slice(0, 8).join(', ')}`);
        }

        const pFL = attachCornerCluster('FL', cornerMap[0].members, flA.tm, true);
        const pFR = attachCornerCluster('FR', cornerMap[1].members, frA.tm, true);
        const pRL = attachCornerCluster('RL', cornerMap[2].members, rlA.tm, false);
        const pRR = attachCornerCluster('RR', cornerMap[3].members, rrA.tm, false);
        frontWheelPivots.push(pFL.steer, pFR.steer);
        wheelSpinGroups.push(pFL.spin, pFR.spin, pRL.spin, pRR.spin);
      }
    } else {
      wheelLog.push(`No 4-wheel anchor set found (anchors=${anchorTires.length}, nonAnchors=${nonAnchors.length})`);
    }
  }

  // 4b. Isolated Steering Wheel Pivot Reparenting (proportional wheel rotation + dash-cam hide)
  let steeringWheelMount: THREE.Group | undefined;
  let steeringWheelPivot: THREE.Group | undefined;
  let steeringWheelMaxRad: number | undefined;

  if (config.steeringWheel) {
    const swCfg = config.steeringWheel;
    const rawTargets: THREE.Object3D[] = [];
    const targetSet = new Set<THREE.Object3D>();
    const matMatchList = swCfg.materials;
    const meshNameSet = swCfg.meshNames ? new Set(swCfg.meshNames.map((s) => s.toLowerCase())) : null;

    rawScene.traverse((obj) => {
      if (swCfg.nodePattern && obj.name && swCfg.nodePattern.test(obj.name)) {
        if (!targetSet.has(obj)) {
          targetSet.add(obj);
          rawTargets.push(obj);
        }
        return;
      }
      if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
      const matchedName = meshNameSet && obj.name && meshNameSet.has(obj.name.toLowerCase());
      const srcMats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const matchedMat =
        matMatchList && srcMats.some((m) => m && inList(m.name, matMatchList));
      if ((matchedName || matchedMat) && !targetSet.has(obj)) {
        targetSet.add(obj);
        rawTargets.push(obj);
      }
    });

    // Skip descendants whose ancestor is already matched so we never double-reparent
    const filteredTargets: THREE.Object3D[] = [];
    const swBounds = new THREE.Box3();
    const mSz = new THREE.Vector3();
    for (const cand of rawTargets) {
      let hasAncestor = false;
      let p = cand.parent;
      while (p) {
        if (targetSet.has(p)) {
          hasAncestor = true;
          break;
        }
        p = p.parent;
      }
      if (hasAncestor) continue;
      const b = new THREE.Box3().setFromObject(cand);
      if (b.isEmpty()) continue;
      b.getSize(mSz);
      // Safety guard: never attach a giant merged interior mesh to the steering pivot
      if (Math.max(mSz.x, mSz.y, mSz.z) > 0.65) {
        console.warn(`[CAR GLB] ${config.label} — Lenkrad-Kandidat übersprungen (zu groß):`, cand.name, mSz.toArray());
        continue;
      }
      filteredTargets.push(cand);
      swBounds.union(b);
    }

    if (filteredTargets.length > 0 && !swBounds.isEmpty()) {
      const wCtr = new THREE.Vector3();
      swBounds.getCenter(wCtr);
      const localCtr = chassis.worldToLocal(wCtr.clone());

      steeringWheelMount = new THREE.Group();
      steeringWheelMount.name = 'steering_wheel_mount';
      steeringWheelMount.position.copy(localCtr);
      steeringWheelMount.rotation.x = swCfg.tiltX ?? 0.12;
      chassis.add(steeringWheelMount);

      steeringWheelPivot = new THREE.Group();
      steeringWheelPivot.name = 'steering_wheel_pivot';
      steeringWheelMount.add(steeringWheelPivot);
      steeringWheelMount.updateMatrixWorld(true);

      for (const t of filteredTargets) {
        steeringWheelPivot.attach(t);
      }
      steeringWheelMaxRad = swCfg.maxRad ?? 2.15;
      wheelLog.push(`SteeringWheel: ${filteredTargets.length} part(s) @ (${localCtr.x.toFixed(2)}, ${localCtr.y.toFixed(2)}, ${localCtr.z.toFixed(2)}) tilt=${((swCfg.tiltX ?? 0.12) * 180 / Math.PI).toFixed(1)}°`);
    }
  }

  // 4c. Live GT3 Bosch Race Display (CanvasTexture updated at ~25 Hz)
  let cockpitDisplay: CockpitRaceDisplay | undefined;
  if (config.cockpitDisplay) {
    const dCfg = config.cockpitDisplay;
    cockpitDisplay = new CockpitRaceDisplay();
    const displayMesh = cockpitDisplay.createMesh(dCfg.width, dCfg.height, dCfg.tiltX, dCfg.pos);
    chassis.add(displayMesh);
    chassis.updateMatrixWorld(true);
    if (dCfg.attachToSteeringWheel && steeringWheelPivot) {
      steeringWheelPivot.attach(displayMesh);
    }
  }

  // 5. Vehicle-Dimension-Scaled Underbody AO + Soft Penumbra + 4 Tire Contact Footprints
  const scaledCarW = Math.max(1.72, Math.min(2.38, size.x * scale));
  const scaledCarL = Math.max(3.95, Math.min(5.25, size.z * scale));
  const shadowGeo = new THREE.PlaneGeometry(scaledCarW * 1.18, scaledCarL * 1.12);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: contactShadowMap,
    transparent: true,
    opacity: 1.0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.position.set(0, 0.010, 0);
  shadowDisc.renderOrder = 2;
  root.add(shadowDisc);
  geometries.add(shadowGeo);

  // 6. Collapsed Final Diagnostic Log per Vehicle
  const mbStr = sizeBytes > 0 ? `${(sizeBytes / 1048576).toFixed(1)} MB` : 'n/a';
  console.groupCollapsed(`[CAR GLB] ${config.label} — ${mbStr} | ${triangles.toLocaleString()} tris | scale ${scale.toFixed(3)} | rotY ${(config.rotationY * 180 / Math.PI).toFixed(1)}° | normalsFixed=${recomputedNormalsCount} | normalsFlipped=${flippedNormalsCount}`);
  console.log('Meshes (' + meshNames.length + '):', meshNames);
  console.log('Processed Materials (' + processedMatMap.size + '):');
  processedMatMap.forEach((m) => {
    const sm = m as THREE.MeshStandardMaterial;
    const cc = m instanceof THREE.MeshPhysicalMaterial ? m.clearcoat : 0;
    const maps = getMaterialMapsSummary(m);
    console.log(
      `  • ${m.name || '(unnamed)'} (${m.type}) | maps:[${maps.join(',')}] | col=#${sm.color?.getHexString?.() ?? '-'} rough=${sm.roughness?.toFixed?.(2) ?? '-'} metal=${sm.metalness?.toFixed?.(2) ?? '-'} cc=${cc.toFixed(2)} tr=${m.transparent} op=${m.opacity.toFixed(2)} side=${m.side} shadowSide=${m.shadowSide}`,
    );
  });
  console.log('BrakeLight materials bound:', brakeLightMats.map((m) => m.name));
  console.log('Wheels:', wheelLog);
  console.groupEnd();

  let appliedPaintId: string | null = null;
  const applyPaint = (paintId: string): void => {
    if (livePaintEntries.length === 0 || appliedPaintId === paintId) return;
    appliedPaintId = paintId;
    const preset = PLAYER_PAINTS.find((p) => p.id === paintId) ?? PLAYER_PAINTS[0];

    for (const entry of livePaintEntries) {
      const prevHadMap = Boolean(entry.mat.map);
      if (preset.paintHex === null) {
        entry.mat.map = entry.origMap;
        entry.mat.color.setHex(entry.origMap ? 0xffffff : entry.origColorHex);
      } else if (entry.origMap) {
        let targetMap = entry.cache.get(preset.id);
        if (!targetMap) {
          const created = createRecoloredLiveryTexture(entry.origMap, preset.paintHex, maxAniso, {
            ...config.recolorOpts,
            lumRef: preset.lumRef,
          });
          if (created) {
            entry.cache.set(preset.id, created);
            textures.add(created);
            targetMap = created;
          }
        }
        entry.mat.map = targetMap ?? entry.origMap;
        entry.mat.color.setHex(0xffffff);
      } else {
        entry.mat.color.setHex(preset.paintHex);
      }

      const nextHasMap = Boolean(entry.mat.map);
      const pf = config.paintFinishScale;
      const finalRoughness = Math.max(preset.roughness, pf?.roughnessMin ?? 0);
      const finalClearcoat = preset.clearcoat * (pf?.clearcoatScale ?? 1.0);
      const finalClearcoatRoughness = Math.max(
        preset.clearcoatRoughness,
        pf?.clearcoatRoughnessMin ?? 0.10,
      );
      const finalEnvMapIntensity = preset.envMapIntensity * (pf?.envMapScale ?? 1.0);
      const finalSpecularIntensity = Math.min(pf?.specularIntensity ?? 0.72, 0.76);
      let strippedMaps = false;
      if (pf?.stripRoughnessMap && (entry.mat.roughnessMap || entry.mat.metalnessMap)) {
        entry.mat.roughnessMap = null;
        entry.mat.metalnessMap = null;
        strippedMaps = true;
      }
      entry.mat.metalness = preset.metalness;
      entry.mat.roughness = finalRoughness;
      entry.mat.clearcoat = finalClearcoat;
      entry.mat.clearcoatRoughness = finalClearcoatRoughness;
      entry.mat.specularIntensity = finalSpecularIntensity;
      entry.mat.envMapIntensity = finalEnvMapIntensity;
      // Avoid WebGL shader recompilation when only swapping texture/color uniforms
      if (prevHadMap !== nextHasMap || strippedMaps) {
        entry.mat.needsUpdate = true;
      }

      if (entry.aiMat) {
        const aiPrevHadMap = Boolean(entry.aiMat.map);
        let aiStrippedMaps = false;
        if (pf?.stripRoughnessMap && (entry.aiMat.roughnessMap || entry.aiMat.metalnessMap)) {
          entry.aiMat.roughnessMap = null;
          entry.aiMat.metalnessMap = null;
          aiStrippedMaps = true;
        }
        entry.aiMat.map = entry.mat.map;
        entry.aiMat.color.copy(entry.mat.color);
        entry.aiMat.metalness = preset.metalness;
        entry.aiMat.roughness = finalRoughness;
        entry.aiMat.envMapIntensity = finalEnvMapIntensity;
        if (entry.aiMat instanceof THREE.MeshPhysicalMaterial) {
          entry.aiMat.specularIntensity = finalSpecularIntensity;
        }
        if (aiPrevHadMap !== Boolean(entry.aiMat.map) || aiStrippedMaps) {
          entry.aiMat.needsUpdate = true;
        }
      }
    }
  };

  if (livePaintEntries.length > 0) {
    applyPaint(config.defaultPaintId);
  }

  // 7. HDR Exhaust Backfire Flames (combustion cars only; single permanent light lives on RacingEngine)
  const extraMats: THREE.Material[] = [];
  let backfireGroup: THREE.Group | undefined;
  let backfireMat: THREE.MeshBasicMaterial | undefined;
  let backfireCoreMat: THREE.MeshBasicMaterial | undefined;

  if (config.exhaustOffsets.length > 0) {
    backfireGroup = new THREE.Group();
    backfireGroup.visible = false;

    const outerConeGeo = new THREE.ConeGeometry(0.085, 0.58, 10, 1, true);
    outerConeGeo.translate(0, 0.29, 0);
    outerConeGeo.rotateX(-Math.PI / 2); // Base at exhaust tip, apex tapering backward (-Z)
    geometries.add(outerConeGeo);

    const coreConeGeo = new THREE.ConeGeometry(0.045, 0.36, 8, 1, true);
    coreConeGeo.translate(0, 0.18, 0);
    coreConeGeo.rotateX(-Math.PI / 2);
    geometries.add(coreConeGeo);

    backfireMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(4.5, 1.45, 0.25),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    backfireCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(6.5, 4.2, 1.7),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    extraMats.push(backfireMat, backfireCoreMat);

    for (const [ex, ey, ez] of config.exhaustOffsets) {
      const outer = new THREE.Mesh(outerConeGeo, backfireMat);
      outer.position.set(ex, ey, ez);
      const core = new THREE.Mesh(coreConeGeo, backfireCoreMat);
      core.position.set(ex, ey, ez);
      backfireGroup.add(outer, core);
    }

    chassis.add(backfireGroup);
  }

  // 8. Per-Car Authentic 3D Motorsport Headlight Optics (zero floating white oval blobs!)
  let bespokeHeadlightGroup: THREE.Group | undefined;
  if (hlSpec.style === 'lambo-y' || hlSpec.style === 'supra-gt300' || hlSpec.style === 'corvette-c8r') {
    chassis.updateMatrixWorld(true);
    const invChassis = new THREE.Matrix4().copy(chassis.matrixWorld).invert();
    const mToChassis = new THREE.Matrix4();
    const tv = new THREE.Vector3();
    const hlBox = new THREE.Box3();
    if (hlSpec.housingGlassMaterial) {
      rawScene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        if (!mats.some((m) => m && m.name.toLowerCase() === hlSpec.housingGlassMaterial!.toLowerCase())) {
          return;
        }
        const pos = obj.geometry?.getAttribute('position');
        if (!pos) return;
        obj.updateMatrixWorld(true);
        mToChassis.multiplyMatrices(invChassis, obj.matrixWorld);
        for (let i = 0; i < pos.count; i++) {
          tv.fromBufferAttribute(pos, i).applyMatrix4(mToChassis);
          // Front-left headlight cover lens only (x > 0.30, z > 1.25, y in hood/bumper band)
          if (tv.x > 0.30 && tv.z > 1.25 && tv.y > 0.25 && tv.y < 0.92) {
            hlBox.expandByPoint(tv);
          }
        }
      });
    }

    // Fallback safely to inward-tucked offsets derived from config.headlightOffsets if lens mesh missing
    if (hlBox.isEmpty()) {
      const fb = config.headlightOffsets.find(([x]) => x > 0) ?? [0.68, 0.58, 1.98];
      hlBox.min.set(fb[0] - 0.14, fb[1] - 0.05, fb[2] - 0.16);
      hlBox.max.set(fb[0] + 0.14, fb[1] + 0.05, fb[2] + 0.04);
    }

    const hCtr = new THREE.Vector3();
    const hSz = new THREE.Vector3();
    hlBox.getCenter(hCtr);
    hlBox.getSize(hSz);

    const hlGroup = new THREE.Group();
    hlGroup.name = `headlight_optics_${hlSpec.style}`;

    const mainLedMat = new THREE.MeshStandardMaterial({
      color: hlSpec.mainColor,
      emissive: hlSpec.mainColor,
      emissiveIntensity: 0.75,
      roughness: 0.14,
      metalness: 0.1,
    });
    const housingMat = new THREE.MeshStandardMaterial({
      color: 0x0c0f14,
      roughness: 0.65,
      metalness: 0.35,
    });
    extraMats.push(mainLedMat, housingMat);
    frontMainMats.push(mainLedMat);

    let auxLedMat: THREE.MeshStandardMaterial | null = null;
    if (hlSpec.auxColor !== undefined) {
      auxLedMat = new THREE.MeshStandardMaterial({
        color: hlSpec.auxColor,
        emissive: hlSpec.auxColor,
        emissiveIntensity: 0.0,
        roughness: 0.16,
        metalness: 0.08,
      });
      extraMats.push(auxLedMat);
      frontAuxMats.push(auxLedMat);
    }

    const addBox = (
      parent: THREE.Group,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      rx = 0,
      ry = 0,
      rz = 0,
    ) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      geometries.add(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      parent.add(m);
    };

    const addProj = (
      parent: THREE.Group,
      r: number,
      depth: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      ry = 0,
    ) => {
      const geo = new THREE.CylinderGeometry(r, r, depth, 14);
      geo.rotateX(Math.PI * 0.5);
      geometries.add(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      parent.add(m);
    };

    for (const side of [1, -1] as const) {
      const sideGroup = new THREE.Group();
      // Tuck 2–3 cm inside the measured glass lens recess so LEDs sit authentically behind the lens
      sideGroup.position.set(side * hCtr.x, hCtr.y - 0.008, hCtr.z - 0.025);
      const spanX = Math.max(0.18, Math.min(0.42, hSz.x * 0.82));
      const spanZ = Math.max(0.12, Math.min(0.32, hSz.z * 0.72));
      const yawSweep = -side * 0.32;

      if (hlSpec.style === 'lambo-y') {
        // Huracán double-Y LED signature + twin xenon projectors
        addBox(sideGroup, spanX * 0.88, 0.014, spanZ * 0.55, 0, -0.016, -0.01, housingMat, 0.08, yawSweep);
        // Horizontal Y-spine
        addBox(sideGroup, spanX * 0.56, 0.014, 0.018, -side * spanX * 0.14, 0.002, 0.018, mainLedMat, 0.05, yawSweep);
        // Upper & lower Y-fork arms fanning outward
        addBox(sideGroup, spanX * 0.34, 0.013, 0.018, side * spanX * 0.22, 0.024, -0.018, mainLedMat, 0.06, yawSweep, side * 0.42);
        addBox(sideGroup, spanX * 0.34, 0.013, 0.018, side * spanX * 0.22, -0.020, -0.018, mainLedMat, 0.06, yawSweep, -side * 0.42);
        // Twin xenon projector barrels
        addProj(sideGroup, 0.020, 0.028, -side * spanX * 0.22, 0.006, 0.002, mainLedMat, yawSweep);
        addProj(sideGroup, 0.018, 0.028, side * spanX * 0.02, 0.006, -0.012, mainLedMat, yawSweep);
      } else if (hlSpec.style === 'supra-gt300') {
        // Super GT300 warm-yellow endurance twin projectors + swept upper L-brow
        addBox(sideGroup, spanX * 0.90, 0.042, spanZ * 0.48, 0, -0.006, -0.022, housingMat, 0.05, yawSweep);
        addBox(sideGroup, spanX * 0.88, 0.015, 0.020, 0, 0.022, 0.012, mainLedMat, 0.08, yawSweep, -side * 0.10);
        addBox(sideGroup, 0.016, 0.036, 0.020, -side * spanX * 0.38, 0.002, 0.022, mainLedMat, 0.05, yawSweep);
        addProj(sideGroup, 0.024, 0.032, -side * spanX * 0.16, -0.004, 0.006, mainLedMat, yawSweep);
        addProj(sideGroup, 0.022, 0.032, side * spanX * 0.16, -0.004, -0.012, mainLedMat, yawSweep);
      } else {
        // Corvette C8.R boomerang chevron LED DRL + twin projectors + IMSA yellow lower accent
        addBox(sideGroup, spanX * 0.88, 0.032, spanZ * 0.56, 0, -0.008, -0.025, housingMat, 0.06, yawSweep);
        // Swept boomerang DRL blade
        addBox(sideGroup, spanX * 0.86, 0.014, 0.018, 0, 0.018, 0.022, mainLedMat, 0.08, yawSweep * 1.15, -side * 0.08);
        // Twin xenon projector pods
        addProj(sideGroup, 0.020, 0.028, -side * spanX * 0.20, 0.002, 0.010, mainLedMat, yawSweep);
        addProj(sideGroup, 0.019, 0.028, side * spanX * 0.08, 0.004, -0.018, mainLedMat, yawSweep);
        // Warm yellow IMSA lower endurance strip
        if (auxLedMat) {
          addBox(sideGroup, spanX * 0.72, 0.011, 0.016, -side * spanX * 0.06, -0.018, 0.018, auxLedMat, 0.04, yawSweep);
        }
      }

      hlGroup.add(sideGroup);
    }

    chassis.add(hlGroup);
    bespokeHeadlightGroup = hlGroup;
  }

  // 8a. Sculpted 3D Crimson LED Taillights for GLBs lacking native brakeLightMaterials (Supra GT300 & Corvette C8.R)
  let bespokeTaillightGroup: THREE.Group | undefined;
  if (
    brakeLightMats.length === 0 &&
    (hlSpec.style === 'supra-gt300' || hlSpec.style === 'corvette-c8r')
  ) {
    chassis.updateMatrixWorld(true);
    const invChassis = new THREE.Matrix4().copy(chassis.matrixWorld).invert();
    const mToChassis = new THREE.Matrix4();
    const tv = new THREE.Vector3();
    const tlBox = new THREE.Box3();
    if (hlSpec.housingGlassMaterial) {
      rawScene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        if (!mats.some((m) => m && m.name.toLowerCase() === hlSpec.housingGlassMaterial!.toLowerCase())) {
          return;
        }
        const pos = obj.geometry?.getAttribute('position');
        if (!pos) return;
        obj.updateMatrixWorld(true);
        mToChassis.multiplyMatrices(invChassis, obj.matrixWorld);
        for (let i = 0; i < pos.count; i++) {
          tv.fromBufferAttribute(pos, i).applyMatrix4(mToChassis);
          // Rear-left taillight cover lens only (x > 0.28, z < -1.55, y in taillight band)
          if (tv.x > 0.28 && tv.z < -1.55 && tv.y > 0.42 && tv.y < 0.98) {
            tlBox.expandByPoint(tv);
          }
        }
      });
    }

    if (tlBox.isEmpty()) {
      const fb = config.taillightOffsets.find(([x]) => x > 0) ?? [0.58, 0.60, -2.0];
      tlBox.min.set(fb[0] - 0.18, fb[1] - 0.05, fb[2] - 0.08);
      tlBox.max.set(fb[0] + 0.18, fb[1] + 0.05, fb[2] + 0.08);
    }

    const tCtr = new THREE.Vector3();
    const tSz = new THREE.Vector3();
    tlBox.getCenter(tCtr);
    tlBox.getSize(tSz);

    const tlGroup = new THREE.Group();
    tlGroup.name = `taillight_optics_${hlSpec.style}`;

    const tailLedMat = new THREE.MeshStandardMaterial({
      color: GT7_BRAKE_ALBEDO_HEX,
      emissive: GT7_BRAKE_EMISSIVE_HEX,
      emissiveIntensity: 1.5,
      roughness: 0.12,
      metalness: 0.05,
    });
    const tailHousingMat = new THREE.MeshStandardMaterial({
      color: 0x0c0f14,
      roughness: 0.68,
      metalness: 0.30,
    });
    extraMats.push(tailLedMat, tailHousingMat);
    brakeLightMats.push(tailLedMat);

    const addTailBox = (
      parent: THREE.Group,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      rx = 0,
      ry = 0,
      rz = 0,
    ) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      geometries.add(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      parent.add(m);
    };

    for (const side of [1, -1] as const) {
      const sideGroup = new THREE.Group();
      // Tuck slightly inside the measured rear glass lens so blades sit flush behind the lens cover
      sideGroup.position.set(side * tCtr.x, tCtr.y, tCtr.z + 0.020);
      const spanX = Math.max(0.24, Math.min(0.46, tSz.x * 0.88));
      const spanH = Math.max(0.055, Math.min(0.11, tSz.y * 0.72));
      const yawSweep = side * (hlSpec.style === 'supra-gt300' ? 0.24 : 0.18);

      if (hlSpec.style === 'supra-gt300') {
        // Swept MK5 Supra teardrop crimson LED blade + lower U-accent + outer wrap
        addTailBox(sideGroup, spanX * 0.94, spanH * 0.78, 0.016, 0, 0, 0.012, tailHousingMat, 0, yawSweep);
        // Upper swept teardrop LED bar
        addTailBox(sideGroup, spanX * 0.90, 0.016, 0.018, 0, spanH * 0.26, -0.008, tailLedMat, 0, yawSweep, -side * 0.05);
        // Lower U-accent bar
        addTailBox(sideGroup, spanX * 0.74, 0.014, 0.018, side * spanX * 0.04, -spanH * 0.24, -0.006, tailLedMat, 0, yawSweep, side * 0.04);
        // Outer vertical corner wrap connecting upper & lower blades
        addTailBox(sideGroup, 0.018, spanH * 0.54, 0.024, side * spanX * 0.42, 0.0, 0.008, tailLedMat, 0, yawSweep);
        // Inner tip glow segment
        addTailBox(sideGroup, 0.016, spanH * 0.42, 0.018, -side * spanX * 0.40, 0.04 * spanH, -0.014, tailLedMat, 0, yawSweep);
      } else {
        // Corvette C8.R iconic dual-bracket twin-L crimson LED taillight bars
        addTailBox(sideGroup, spanX * 0.92, spanH * 0.84, 0.018, 0, 0, 0.012, tailHousingMat, 0, yawSweep);
        for (const offset of [-0.22, 0.22]) {
          const cx = side * spanX * offset;
          const barW = spanX * 0.34;
          // Horizontal lower foot of the L
          addTailBox(sideGroup, barW, 0.015, 0.020, cx, -spanH * 0.24, -0.008, tailLedMat, 0, yawSweep);
          // Outer vertical upright of the L
          addTailBox(sideGroup, 0.018, spanH * 0.62, 0.020, cx + side * barW * 0.42, 0.02 * spanH, -0.006, tailLedMat, 0, yawSweep);
          // Thin upper bracket lip
          addTailBox(sideGroup, barW * 0.72, 0.012, 0.018, cx + side * barW * 0.06, spanH * 0.28, -0.006, tailLedMat, 0, yawSweep);
        }
      }

      tlGroup.add(sideGroup);
    }

    chassis.add(tlGroup);
    bespokeTaillightGroup = tlGroup;
  }

  // Lightweight 12-triangle invisible shadow-proxy box used for AI rivals instead of casting high-poly GLB shadows
  const shadowProxyGeo = new THREE.BoxGeometry(1.80, 0.88, 4.30);
  const shadowProxyMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
  });
  const shadowProxy = new THREE.Mesh(shadowProxyGeo, shadowProxyMat);
  shadowProxy.position.set(0, 0.54, 0);
  shadowProxy.visible = false;
  shadowProxy.castShadow = false;
  shadowProxy.receiveShadow = false;
  chassis.add(shadowProxy);
  geometries.add(shadowProxyGeo);
  extraMats.push(shadowProxyMat);

  const setHeadlights = (mode: TimeOfDayMode, _isPlayer: boolean): void => {
    // AgX-stable deep crimson taillights & rain-light baseline at night (brake pedal boosts further)
    const tailBase = mode === 'night' ? 1.55 : mode === 'golden' ? 1.45 : 1.25;
    for (let i = 0; i < brakeLightMats.length; i++) {
      const bm = brakeLightMats[i];
      bm.emissive.setHex(GT7_BRAKE_EMISSIVE_HEX);
      bm.userData.baseEmissive = tailBase;
      bm.emissiveIntensity = tailBase;
    }
    // Subtle 24h endurance door number-plate backlight at night
    const plateGlow = mode === 'night' ? 0.40 : mode === 'golden' ? 0.20 : 0.0;
    for (let i = 0; i < numberPlateMats.length; i++) {
      numberPlateMats[i].emissiveIntensity = plateGlow;
    }
    if (hlSpec.style === 'none') {
      return;
    }
    const mainIntensity =
      mode === 'night' ? 1.45 : mode === 'golden' ? 2.1 : mode === 'overcast' ? 1.6 : 0.75;
    const isBmwGrille = config.path.includes('bmw_m_hybrid');
    const auxIntensity =
      mode === 'night'
        ? 1.05
        : mode === 'golden'
          ? 1.55
          : mode === 'overcast'
            ? 0.95
            : isBmwGrille
              ? 0.45
              : 0.0;
    for (let i = 0; i < frontMainMats.length; i++) {
      frontMainMats[i].emissiveIntensity = mainIntensity;
    }
    for (let i = 0; i < frontAuxMats.length; i++) {
      frontAuxMats[i].emissiveIntensity = auxIntensity;
    }
  };
  // Initialize realistic showroom / daytime DRL state immediately on load
  setHeadlights('afternoon', true);

  let lastRoleKey: string | null = null;
  const setQualityRole = (isPlayer: boolean, enableShadows: boolean): void => {
    const roleKey = `${isPlayer}:${enableShadows}`;
    if (lastRoleKey === roleKey) return;
    lastRoleKey = roleKey;
    // Player keeps full clearcoat MeshPhysicalMaterial + high-poly GLB castShadow + backfire PointLight.
    // AI uses slim MeshStandardMaterial (no clearcoat), zero real-time lights, and 12-tri shadow proxy + AO disc.
    for (const item of matSwapList) {
      item.mesh.material = isPlayer ? item.playerMat : item.aiMat;
    }
    for (const wb of wheelBlurRigs) {
      wb.setQualityRole(isPlayer);
    }
    for (const meta of meshShadowMeta) {
      meta.mesh.castShadow = isPlayer && enableShadows && meta.baseCast;
    }
    shadowProxy.visible = !isPlayer && enableShadows;
    shadowProxy.castShadow = !isPlayer && enableShadows;
  };

  const setCockpitView = (active: boolean): void => {
    for (const m of cockpitHideMeshes) {
      m.visible = !active;
    }
    for (const g of cockpitGlassEntries) {
      g.mat.opacity = active ? Math.min(g.baseOpacity, 0.10) : g.baseOpacity;
      g.mat.envMapIntensity = active ? Math.min(g.baseEnvIntensity, 0.35) : g.baseEnvIntensity;
      g.mat.side = g.baseSide;
    }
  };

  const setDashView = (hideWheel: boolean): void => {
    if (steeringWheelMount) {
      steeringWheelMount.visible = !hideWheel;
    }
  };

  // 8b. Snapshot exterior bodywork meshes for reversible vertex-deformation crash damage
  const excludedAncestors = new Set<THREE.Object3D>([
    ...frontWheelPivots,
    ...wheelSpinGroups,
    shadowProxy,
    shadowDisc,
  ]);
  if (steeringWheelMount) excludedAncestors.add(steeringWheelMount);
  if (steeringWheelPivot) excludedAncestors.add(steeringWheelPivot);
  if (backfireGroup) excludedAncestors.add(backfireGroup);
  if (bespokeHeadlightGroup) excludedAncestors.add(bespokeHeadlightGroup);
  if (bespokeTaillightGroup) excludedAncestors.add(bespokeTaillightGroup);

  const isUnderExcluded = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (excludedAncestors.has(cur)) return true;
      cur = cur.parent;
    }
    return false;
  };
  const deformableMeshes: THREE.Mesh[] = [];
  chassis.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
    if (isUnderExcluded(obj)) return;
    if (cockpitDisplay && obj.name.toLowerCase().includes('display')) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const hasNonBody = mats.some((m) => {
      if (!m) return true;
      if (m === shadowProxyMat || m === backfireMat || m === backfireCoreMat) return true;
      if (m.transparent) return true;
      const nm = m.name || '';
      if (config.glassMaterials && inList(nm, config.glassMaterials)) return true;
      if (config.tireMaterials && inList(nm, config.tireMaterials)) return true;
      if (config.interiorMaterials && inList(nm, config.interiorMaterials)) return true;
      if (/glass|window|windscreen|tire|tyre|rubber|interior|seat|cockpit|wheel|rim|brake|caliper|disc|rotor|dash|display/i.test(nm)) {
        return true;
      }
      return false;
    });
    if (hasNonBody) return;
    deformableMeshes.push(obj);
  });
  const damageCtrl = createChassisDeformationController(chassis, deformableMeshes);

  const rig: CarRig = {
    root,
    chassis,
    frontWheelPivots,
    wheelSpinGroups,
    wheelBlurRigs,
    steeringWheelPivot,
    steeringWheelMaxRad,
    cockpitDisplay,
    brakeLightMats,
    rotorMats,
    backfireGroup,
    backfireMat,
    backfireCoreMat,
    contactShadowMat: shadowMat,
    isGlb: true,
    setPaint: livePaintEntries.length > 0 ? applyPaint : undefined,
    setHeadlights,
    setQualityRole,
    setCockpitView,
    setDashView,
    deformAtLocalPoint: damageCtrl.deformAtLocalPoint,
    resetDamage: damageCtrl.resetDamage,
    dispose: () => {
      cockpitDisplay?.dispose();
      wheelBlurRigs.forEach((wb) => wb.dispose());
      rotorMats.forEach((rm) => rm.dispose());
      geometries.forEach((g) => g.dispose());
      processedMatMap.forEach((m) => m.dispose());
      aiMatMap.forEach((m) => m.dispose());
      extraMats.forEach((m) => m.dispose());
      shadowMat.dispose();
      textures.forEach((t) => t.dispose());
    },
  };

  return { rig, sizeBytes, triangles };
}
