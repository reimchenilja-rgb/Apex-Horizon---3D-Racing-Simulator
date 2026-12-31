import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import {
  CAR_SPECS,
  CarSpec,
  getAiOpponentCount,
  getCarSpecById,
  pickRandomAiSpecs,
} from '../sim/carSpecs';
import {
  BUILTIN_CUSTOM_IDEAL_LINES,
  createGlbCircuitTrack,
  DEFAULT_TRACK_ID,
  isExactGlbCircuitLine,
  RaceTrack,
  RUNOFF_HALF_WIDTH,
  TrackId,
} from '../sim/track';
import {
  clearCustomIdealLine,
  IdealLineControlPoint,
  loadCustomIdealLine,
  saveCustomIdealLine,
} from '../sim/idealLineEditor';
import { GLB_CIRCUIT_CONTROL_POINTS } from '../sim/glbCircuitLines';
import {
  clearCustomTrackLine,
  formatCustomLineJson,
  hasCustomTrackLine,
  loadCustomTrackLine,
  RECORD_SAMPLE_SPACING_M,
  saveCustomTrackLine,
  snapControlPointsToRoadAsphalt,
} from '../sim/customTrackLines';
import type { Vec3 } from '../sim/track';
import { DEFAULT_GAME_SETTINGS, GameSettings } from '../sim/gameSettings';
import {
  AiDifficulty,
  AiDriverProfile,
  applyManualShiftEdges,
  CarCollisionContact,
  computeAiControls,
  createVehicleState,
  DriverControls,
  DrivingAssists,
  FIXED_DT,
  HANDLING_CONFIG,
  invalidateAiSpeedProfile,
  MAX_FRAME_DT,
  resetVehicleDamage,
  resolveCarToCarCollision,
  stepVehicleSubstep,
  updateVehicleSlipstreams,
  VehicleState,
} from '../sim/vehiclePhysics';
import {
  createRaceSession,
  GamePhase,
  loadBestLapRecord,
  RaceFinishSnapshot,
  RaceMode,
  RacerProgress,
  RaceSessionState,
  saveBestLapRecord,
  updateRaceSession,
} from '../sim/raceState';
import { createProceduralTextures, ProceduralTextureSet } from './textures';
import { buildProceduralCar, CarRig, syncCarRigToPhysics } from './carMesh';
import { CAR_CONFIGS, CarModelKey, loadCarModelRig, PlayerPaintId } from './carModels';
import {
  buildTvCameraStations,
  clampElevationAboveGround,
  sanitizeFiniteNumber,
  selectInitialTvCameraIndex,
  TvCameraStation,
} from './cameraSafety';
import { buildTrackWorld, TrackWorldBundle } from './trackMesh';
import { RacingEffectsPool } from './effects';
import {
  AI_AUDIO_VOICE_COUNT,
  AiAudioVehicleSample,
  AudioFrameInput,
  AudioImpactKind,
  RacingAudioEngine,
} from './audio';
import {
  bakeSkyEnvironment,
  bakeStudioEnvironment,
  createSkyDome,
  DayHdriBundle,
  loadOptionalDayHdri,
  SUN_DIRECTION,
  TIME_OF_DAY_PRESETS,
  TimeOfDayMode,
  updateSkyMode,
} from './skyShader';
import {
  computeRadialBlurStrength,
  createRadialBlurPass,
  RADIAL_BLUR_CONFIG,
} from './radialBlurPass';
import {
  GhostRecording,
  LapGhostRecorder,
  loadGhostRecording,
  sampleGhostPose,
  saveGhostRecording,
} from '../sim/ghostRecorder';
import {
  AiReferenceLap,
  AiReferenceLapRecorder,
  AiReferenceLapSummary,
  deleteAiReferenceLap,
  exportAiReferenceLapToJson,
  importAiReferenceLapFromJson,
  loadBestAiReferenceLapForTrack,
  saveAiReferenceLap,
  saveAiReferenceLapIfFaster,
  summarizeAiReferenceLap,
} from '../sim/aiReferenceLap';
import { buildGhostCarMesh, GhostCarMesh } from './ghostMesh';
import { createRacingLine, RacingLineBundle } from './racingLineMesh';
import {
  createGlbCircuitWorld,
  GLB_CIRCUIT_CONFIGS,
  GLB_CIRCUIT_ORDER,
  GlbCircuitId,
  GlbCircuitMinimapSnapshot,
  GlbCircuitWorldHandle,
  isGlbCircuitMode as isGlbCircuitId,
} from './glbCircuitWorld';

export interface PreloadProgress {
  loaded: number;
  total: number;
  label: string;
  stage: 'cars' | 'shaders' | 'circuit' | 'done';
  done: boolean;
}

export type CameraMode = 'chase' | 'cockpit' | 'dash' | 'hood' | 'bumper';
export type PerformanceMode = 'fps60' | 'ultra';

export interface StartLightState {
  active: boolean;
  redLights: number; // 0..5
  goFlash: boolean;
}

export interface StandingEntry {
  name: string;
  isPlayer: boolean;
  gapSec: number;
  color: string;
}

export interface LiveTelemetryFrame {
  fps: number;
  speedKmh: number;
  rpm: number;
  redlineRpm: number;
  maxRpm: number;
  gear: number;
  throttle: number;
  brake: number;
  accelLongG: number;
  accelLatG: number;
  driftAngleDeg: number;
  isDrifting: boolean;
  driftCombo: number;
  driftMultiplier: number;
  driftTotalScore: number;
  absActive: boolean;
  tcsActive: boolean;
  escActive: boolean;
  wrongWay: boolean;
  damagePct: number; // 0..100 vehicle bodywork/mechanical damage
  steerNormalized: number; // -1..+1 current front wheel angle / mechanical max lock
  steerAuthority: number; // 0..1 current speed-sensitive lock / mechanical max lock
  surface: string;
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  currentLapSec: number;
  bestLapSec: number | null;
  bannerText: string | null;
  hasGhost: boolean;
  circuitSector: string | null;
  glbCircuitMinimap?: GlbCircuitMinimapSnapshot | null;
  standings: StandingEntry[];
  racersMinimap: Array<{ x: number; z: number; heading: number; isPlayer: boolean; color: string }>;
}

export interface LineRecordUiState {
  recording: boolean;
  pointCount: number;
  distanceM: number;
  circuitId: string;
  hasCustomLine: boolean;
  savedJson: string | null;
  savedCount: number;
  notice: string | null;
}

export interface TopDownTrackMap {
  trackId: string;
  canvas: HTMLCanvasElement;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  height: number;
}

export interface EngineCallbacks {
  onPhaseChange: (phase: GamePhase) => void;
  onCameraModeChange: (mode: CameraMode) => void;
  onTimeOfDayChange: (mode: TimeOfDayMode) => void;
  onTelemetry: (frame: LiveTelemetryFrame) => void;
  onFinish: (snapshot: RaceFinishSnapshot) => void;
  onMuteChange: (muted: boolean) => void;
  onPlayerPaintChange?: (paintId: PlayerPaintId) => void;
  onTrackChange?: (track: RaceTrack) => void;
  onStartLightsChange?: (state: StartLightState) => void;
  onPreloadProgress?: (progress: PreloadProgress) => void;
  onLineRecordStateChange?: (state: LineRecordUiState) => void;
  onAiReferenceLapChange?: (summary: AiReferenceLapSummary | null) => void;
  onTopDownMapReady?: (map: TopDownTrackMap) => void;
}

interface VehicleRenderPose {
  prevPos: THREE.Vector3;
  currPos: THREE.Vector3;
  renderPos: THREE.Vector3;
  prevQuat: THREE.Quaternion;
  currQuat: THREE.Quaternion;
  renderQuat: THREE.Quaternion;
  prevYaw: number;
  currYaw: number;
  renderYaw: number;
  prevRoadPitch: number;
  currRoadPitch: number;
  renderRoadPitch: number;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = (b - a) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

const AI_PROFILES_BY_CAR: Record<CarModelKey, AiDriverProfile> = {
  porsche: {
    name: 'A. Weber',
    personality: 'apex',
    paceFactor: 1.00,
    preferredLane: -1.7,
    aggression: 0.78,
    brakeBiasM: -2.5,
    imperfectionAmp: 0.014,
    seed: 1.1,
  },
  lamborghini: {
    name: 'S. Rossi',
    personality: 'latebraker',
    paceFactor: 0.985,
    preferredLane: 1.9,
    aggression: 0.92,
    brakeBiasM: -4.5,
    imperfectionAmp: 0.028,
    seed: 2.7,
  },
  supra: {
    name: 'K. Takahashi',
    personality: 'smooth',
    paceFactor: 0.97,
    preferredLane: 0.1,
    aggression: 0.65,
    brakeBiasM: 2.5,
    imperfectionAmp: 0.012,
    seed: 4.3,
  },
  ferrari: {
    name: 'M. Lindner',
    personality: 'apex',
    paceFactor: 0.995,
    preferredLane: -1.5,
    aggression: 0.80,
    brakeBiasM: -2.0,
    imperfectionAmp: 0.016,
    seed: 5.9,
  },
  porsche992: {
    name: 'L. Vanthoor',
    personality: 'apex',
    paceFactor: 1.005,
    preferredLane: -1.2,
    aggression: 0.82,
    brakeBiasM: -3.0,
    imperfectionAmp: 0.013,
    seed: 6.4,
  },
  mustang24: {
    name: 'C. Mies',
    personality: 'latebraker',
    paceFactor: 0.992,
    preferredLane: 1.6,
    aggression: 0.86,
    brakeBiasM: -4.0,
    imperfectionAmp: 0.020,
    seed: 7.2,
  },
  mustang: {
    name: 'D. Olsen',
    personality: 'smooth',
    paceFactor: 0.985,
    preferredLane: 0.8,
    aggression: 0.74,
    brakeBiasM: 1.0,
    imperfectionAmp: 0.015,
    seed: 8.1,
  },
  bmw: {
    name: 'D. Vanthoor',
    personality: 'apex',
    paceFactor: 1.015,
    preferredLane: -0.9,
    aggression: 0.84,
    brakeBiasM: -5.0,
    imperfectionAmp: 0.012,
    seed: 9.3,
  },
  corvette: {
    name: 'C. Eastwood',
    personality: 'latebraker',
    paceFactor: 0.996,
    preferredLane: 1.3,
    aggression: 0.85,
    brakeBiasM: -3.5,
    imperfectionAmp: 0.017,
    seed: 10.2,
  },
  bmwm4: {
    name: 'S. van der Linde',
    personality: 'apex',
    paceFactor: 1.002,
    preferredLane: -1.4,
    aggression: 0.81,
    brakeBiasM: -2.5,
    imperfectionAmp: 0.014,
    seed: 11.4,
  },
  rb22: {
    name: 'M. Verstappen',
    personality: 'apex',
    paceFactor: 1.02,
    preferredLane: 0.0,
    aggression: 0.90,
    brakeBiasM: -6.0,
    imperfectionAmp: 0.010,
    seed: 12.6,
  },
  apex1000: {
    name: 'APEX AI-X',
    personality: 'apex',
    paceFactor: 1.03,
    preferredLane: 0.0,
    aggression: 0.88,
    brakeBiasM: -7.0,
    imperfectionAmp: 0.008,
    seed: 13.7,
  },
};

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RacingEngine {
  track: RaceTrack;
  readonly isSoftwareGl: boolean;

  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly composer: EffectComposer | null;
  private readonly composerTarget: THREE.WebGLRenderTarget | null;
  private readonly bloomPass: UnrealBloomPass | null;
  private readonly radialBlurPass: ShaderPass | null;
  private readonly playerHeadlights: THREE.Group;
  private readonly headlightSpots: THREE.SpotLight[] = [];
  private readonly headlightSpotScales: number[] = [];
  private readonly aiHeadlights: Array<{ group: THREE.Group; spot: THREE.SpotLight }> = [];
  private readonly tailSpillLights: THREE.SpotLight[] = [];
  private readonly cockpitNightLight: THREE.PointLight;
  private readonly playerBackfireLight: THREE.PointLight;
  private readonly venueNightLights: THREE.PointLight[] = [];
  private readonly venueNightLightPickedIdx: number[] = [-1, -1, -1];
  private readonly venueNightLightPickedDistSq: number[] = [Infinity, Infinity, Infinity];
  private envRenderTarget: THREE.WebGLRenderTarget;
  private readonly envRenderTargets = new Map<TimeOfDayMode, THREE.WebGLRenderTarget>();
  private studioEnvTarget: THREE.WebGLRenderTarget;
  private dayHdri: DayHdriBundle | null = null;
  private readonly showroomGroup: THREE.Group;
  private readonly showroomFloorGeo: THREE.BufferGeometry;
  private readonly showroomFloorMat: THREE.MeshStandardMaterial;
  private appliedPixelRatio = 0;
  private readonly skyDome: { mesh: THREE.Mesh; material: THREE.ShaderMaterial; dispose: () => void };
  private readonly textures: ProceduralTextureSet;
  private trackWorld: TrackWorldBundle;
  private racingLine: RacingLineBundle;
  private glbCircuitWorlds: Partial<Record<GlbCircuitId, GlbCircuitWorldHandle>> = {};
  private glbCircuitReadyPromises: Partial<Record<GlbCircuitId, Promise<void>>> = {};
  private compiledCircuitIds = new Set<GlbCircuitId>();
  private glbCircuitTracks: Partial<Record<GlbCircuitId, RaceTrack>> = {};
  private glbCircuitRacingLines: Partial<Record<GlbCircuitId, RacingLineBundle>> = {};
  private lastEmittedTrack: RaceTrack | null = null;
  private gameSettings: GameSettings = { ...DEFAULT_GAME_SETTINGS };
  private racingLineEnabled = true;
  private isRecordingLine = false;
  private recordedLinePts: Vec3[] = [];
  private recordedLineDistM = 0;
  private recordedLineCircuitId: string | null = null;
  private savedLineJson: string | null = null;
  private savedLineCount = 0;
  private lineRecordNotice: string | null = null;
  private lineNoticeTimer: number | null = null;
  private readonly ghostMesh: GhostCarMesh;
  private readonly ghostRecorder = new LapGhostRecorder();
  private ghostRecording: GhostRecording | null = null;
  private readonly aiRefLapRecorder = new AiReferenceLapRecorder();
  private activeAiRefLap: AiReferenceLap | null = null;
  private readonly aiRefLapBySpec = new Map<string, AiReferenceLap | null>();
  private readonly effects: RacingEffectsPool;
  private readonly audio: RacingAudioEngine;

  // TV Broadcast cool-down cameras & Photo Mode orbit state
  private tvCameras: TvCameraStation[] = [];
  private activeTvCamIdx = 0;
  private tvCamCutLock = 0;
  private photoMode = false;
  private photoYaw = Math.PI - 0.65;
  private photoPitch = 0.22;
  private photoDist = 6.2;
  private photoFov = 42;

  private phase: GamePhase = 'title';
  private raceMode: RaceMode = 'hungaroring';
  private selectedTrackId: TrackId = DEFAULT_TRACK_ID;
  private titleMenuStep: 'track' | 'car' = 'track';
  private preloadDone = false;
  private performanceMode: PerformanceMode = 'fps60';
  private aiDifficulty: AiDifficulty = 'medium';
  private selectedCarId: string = CAR_SPECS[0].id;
  private playerPaintId: PlayerPaintId = 'rosso';
  private cameraMode: CameraMode = 'chase';
  private timeOfDay: TimeOfDayMode = 'afternoon';
  private currentSunDir: THREE.Vector3 = SUN_DIRECTION.clone();
  private assists: DrivingAssists = { abs: true, tcs: true, esc: true, transmission: 'auto' };

  private vehicles: VehicleState[] = [];
  private carRigs: Map<string, CarRig> = new Map();
  private readonly glbRigCache: Map<CarModelKey, CarRig> = new Map();
  private readonly glbLoadingPromises: Map<CarModelKey, Promise<void>> = new Map();
  private carLoadToastEl: HTMLDivElement | null = null;
  private session!: RaceSessionState;
  private storedBestLap: number | null = loadBestLapRecord('hungaroring');

  // Input state
  private readonly heldKeys = new Set<string>();
  private readonly touchInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private pendingShiftUp = false;
  private pendingShiftDown = false;
  private prevPadButtons: boolean[] = [];

  // Camera & Juice kinematics (pre-allocated scratch vectors -> zero GC in render loop)
  private readonly _camPos = new THREE.Vector3();
  private readonly _camTarget = new THREE.Vector3();
  private readonly _desiredPos = new THREE.Vector3();
  private readonly _desiredTarget = new THREE.Vector3();
  private readonly _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly renderPoses: Map<string, VehicleRenderPose> = new Map();
  private smoothedChaseYaw = 0;
  private smoothedSlipBlend = 0;
  private lookBackButtonHeld = false;
  private wasLookingBack = false;
  private camOrbitTargetYaw = 0;
  private camOrbitYaw = 0;
  // Subtle GT7 chase-camera dynamics (only active in 'chase' mode; interior/hood/bumper stay rigidly locked)
  private chaseLongOffsetM = 0;
  private chaseLatLagM = 0;
  private chaseVibPhase = 0;
  private smoothedSunFlare = 0;
  private readonly _sunProjVec = new THREE.Vector3();
  // 5-light FIA race start countdown state
  private startCountdownRemaining = 0;
  private startLightsLit = 0;
  private startGoFlashTimer = 0;
  private sparkEmitCooldown = 0;
  // Subtle damped Helmet Cam state (active only in 'cockpit' mode)
  private cockpitHeadLongM = 0;
  private cockpitHeadPitchRad = 0;
  private cockpitLookApexRad = 0;
  private cockpitHeadRollRad = 0;
  private cockpitCurbHeaveM = 0;
  private cockpitCurbHeaveVel = 0;
  private cockpitCurbPhase = 0;
  private smoothedStableRoadPitch = 0;
  private lastSimMs = 0;
  private lastRenderCpuMs = 0;
  private lastFrameMs = 0;
  private audioUnlockedByGesture = false;
  private readonly aiAudioSlots: AiAudioVehicleSample[] = Array.from(
    { length: AI_AUDIO_VOICE_COUNT },
    () => ({
      active: false,
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      rpm: 0,
      maxRpm: 8000,
      speedKmh: 0,
      modelKey: 'ferrari' as CarModelKey,
      soundProfile: undefined,
    }),
  );
  private readonly aiAudioNearestIdx = new Int32Array(AI_AUDIO_VOICE_COUNT);
  private readonly aiAudioNearestDistSq = new Float64Array(AI_AUDIO_VOICE_COUNT);
  private readonly audioFrameInput: AudioFrameInput = {
    rpm: 0,
    maxRpm: 8000,
    throttle: 0,
    tireSlipIntensity: 0,
    onGravel: false,
    speedKmh: 0,
    onCurb: false,
    bodyStyle: 'supercar',
    modelKey: 'ferrari',
    soundProfile: CAR_CONFIGS.ferrari.soundProfile,
    slipstreamFactor: 0,
    cameraMode: 'chase',
    dt: 0.016,
    gear: 1,
    surface: 'asphalt',
    brakeApplied: 0,
    shiftCutActive: false,
    revLimiterActive: false,
    wheelLockIntensity: 0,
    wheelSpinIntensity: 0,
    wallScrapeIntensity: 0,
    listenerX: 0,
    listenerZ: 0,
    listenerVx: 0,
    listenerVz: 0,
    listenerHeading: 0,
    aiVehicles: undefined,
    aiVehicleCount: 0,
  };
  private motionBlurEnabled: boolean = RADIAL_BLUR_CONFIG.enabledByDefault;
  private smoothedMotionBlur = 0;
  private readonly _prevCamForward = new THREE.Vector3(0, 0, 1);
  private readonly _curCamForward = new THREE.Vector3(0, 0, 1);
  private readonly _camRight = new THREE.Vector3(1, 0, 0);
  private readonly _camUp = new THREE.Vector3(0, 1, 0);
  private readonly _sunRight = new THREE.Vector3(1, 0, 0);
  private readonly _sunUp = new THREE.Vector3(0, 1, 0);
  private readonly _sunWorldUp = new THREE.Vector3(0, 1, 0);
  private camBlurInitialized = false;
  private smoothedCamBlurX = 0;
  private smoothedCamBlurY = 0;
  private prevCamMouseAngSpeed = 0;
  private cameraInitialized = false;
  private titleOrbitYaw = 0.56;
  private titleOrbitPitch = 0.16;
  private titleOrbitDist = 5.45;
  private titleTargetYaw = 0.56;
  private titleTargetPitch = 0.16;
  private titleTargetDist = 5.45;
  private titleLastUserOrbitMs = 0;
  private trauma = 0;
  private crashShakeTimer = 0;
  private crashShakeAmp = 0;
  private damageDeformCooldown = 0;
  private engineSmokeAccum = 0;
  private pendingPaintId: PlayerPaintId | null = null;
  private paintApplyRafId = 0;
  private readonly carContactScratch: CarCollisionContact = {
    impactSpeedMs: 0,
    intensity: 0,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    nx: 0,
    nz: 0,
    localAX: 0,
    localAY: 0,
    localAZ: 0,
    localBX: 0,
    localBY: 0,
    localBZ: 0,
  };
  private hitstopTimer = 0;
  private smokeEmitAccum = 0;
  private physicsAccumulator = 0;
  private prevPlayerGear = 1;

  // Loop management
  private frameId = 0;
  private lastTimestamp = 0;
  private fpsFrameCount = 0;
  private fpsWindowStartMs = 0;
  private currentFps = 60;
  private disposed = false;
  private inputBlocked = false;
  private readonly topDownMapCache = new Map<string, TopDownTrackMap>();

  // Minimap & standings payloads reused every frame
  private lastTelemetryEmitMs = 0;
  private readonly raceProgressInput: Array<{ id: string; t: number }> = [];
  private readonly sortedRacersScratch: RacerProgress[] = [];
  private readonly minimapBuffer: Array<{ x: number; z: number; heading: number; isPlayer: boolean; color: string }> = [];
  private readonly standingsBuffer: StandingEntry[] = [];

  constructor(container: HTMLElement, callbacks: EngineCallbacks, autostart: boolean) {
    this.container = container;
    this.callbacks = callbacks;
    this.track = new RaceTrack(360, this.selectedTrackId);
    this.syncSavedIdealLineForTrack(this.selectedTrackId, this.track);
    this.isSoftwareGl = detectSoftwareWebGL();
    this.audio = new RacingAudioEngine();

    // Renderer configured per Three.js studio PBR & software-WebGL standards
    const defaultPreset = TIME_OF_DAY_PRESETS[this.timeOfDay];
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = defaultPreset.exposure;
    this.appliedPixelRatio = this.getEffectivePixelRatio();
    this.renderer.setPixelRatio(this.appliedPixelRatio);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.dataset.testid = 'racing-canvas';
    container.appendChild(this.renderer.domElement);

    // Scene, alpine atmospheric haze (FogExp2), procedural Sky Shader dome & PMREM environment reflections
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(defaultPreset.backgroundColor);
    this.scene.fog = new THREE.FogExp2(defaultPreset.fogColor, defaultPreset.fogDensity);

    this.envRenderTarget = bakeSkyEnvironment(this.renderer, this.timeOfDay);
    this.envRenderTargets.set(this.timeOfDay, this.envRenderTarget);
    this.studioEnvTarget = bakeStudioEnvironment(this.renderer);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = defaultPreset.envIntensity;

    // Optional real HDRI environment map (public/env/day.hdr) — silent fallback if absent
    void loadOptionalDayHdri(this.renderer, '/env/day.hdr').then((bundle) => {
      if (!bundle) return;
      if (this.disposed) {
        bundle.dispose();
        return;
      }
      this.dayHdri = bundle;
      if (this.phase !== 'title' && this.timeOfDay === 'afternoon') {
        this.applyEnvironmentAndBackground();
      }
    });

    this.skyDome = createSkyDome(this.currentSunDir, this.timeOfDay);
    this.scene.add(this.skyDome.mesh);

    // Pure-black dramatic studio showroom stage (visible only on title / car selection screen)
    this.showroomGroup = new THREE.Group();
    this.showroomGroup.visible = false;
    this.showroomFloorGeo = new THREE.CircleGeometry(18, 64);
    this.showroomFloorGeo.rotateX(-Math.PI / 2);
    this.showroomFloorMat = new THREE.MeshStandardMaterial({
      color: 0x030406,
      metalness: 0.04,
      roughness: 0.96,
      envMapIntensity: 0.06,
    });
    const floorMesh = new THREE.Mesh(this.showroomFloorGeo, this.showroomFloorMat);
    floorMesh.position.y = -0.004;
    floorMesh.receiveShadow = true;
    this.showroomGroup.add(floorMesh);
    this.scene.add(this.showroomGroup);

    // Camera
    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(58, aspect, 0.18, 950);

    // Low ambient/hemisphere fill for crisp dark-shadow contrast under warm oblique sun
    this.hemiLight = new THREE.HemisphereLight(defaultPreset.hemiSky, defaultPreset.hemiGround, defaultPreset.hemiIntensity);
    this.scene.add(this.hemiLight);

    // Warm low afternoon cross-light casting long crisp shadows across the circuit
    this.sunLight = new THREE.DirectionalLight(defaultPreset.sunColor, defaultPreset.sunIntensity);
    this.sunLight.position.set(SUN_DIRECTION.x * 115, SUN_DIRECTION.y * 115, SUN_DIRECTION.z * 115);
    this.sunLight.castShadow = !this.isSoftwareGl && this.gameSettings.shadowQuality !== 'off';
    const isUltraShadow = this.performanceMode === 'ultra' && this.gameSettings.shadowQuality === 'high';
    const initShadowRes = isUltraShadow ? 2048 : 1536;
    const d = isUltraShadow ? 40 : 28;
    this.sunLight.shadow.mapSize.width = initShadowRes;
    this.sunLight.shadow.mapSize.height = initShadowRes;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 240;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00025;
    this.sunLight.shadow.normalBias = 0.022;
    this.sunLight.shadow.radius = 2.6;
    this.sunLight.shadow.intensity = 0.90;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Very subtle cool sky bounce backlight
    this.rimLight = new THREE.DirectionalLight(defaultPreset.rimColor, defaultPreset.rimIntensity);
    this.rimLight.position.set(-70, 28, -55);
    this.scene.add(this.rimLight);
    this.scene.add(this.rimLight.target);

    // Player headlights positioned strictly ahead of front lenses (synced per car in syncHeadlightBeamStyle)
    // 2 widened SpotLights keep full road coverage with lower per-pixel ALU cost & zero cabin light leak
    this.playerHeadlights = new THREE.Group();
    for (const side of [-0.66, 0.66]) {
      const spot = new THREE.SpotLight(0xeef5ff, 0, 220, Math.PI * 0.24, 0.98, 0.95);
      spot.position.set(side, 0.84, 2.34);
      spot.target.position.set(side * 2.2, -0.18, 92);
      spot.castShadow = false;
      this.playerHeadlights.add(spot, spot.target);
      this.headlightSpots.push(spot);
      this.headlightSpotScales.push(1.0);
    }

    // Subtle interior cabin fill light (Night + Dash/Cockpit cameras only; constant light topology!)
    this.cockpitNightLight = new THREE.PointLight(0x9ec4f0, 0, 2.8, 1.6);
    this.cockpitNightLight.castShadow = false;
    this.playerHeadlights.add(this.cockpitNightLight);

    // Twin rear-facing crimson SpotLights behind the left & right taillights (zero center trunk/plate hotspot)
    for (const side of [-0.62, 0.62]) {
      const tailSpot = new THREE.SpotLight(0xff1018, 0, 11.5, Math.PI * 0.42, 0.96, 1.6);
      tailSpot.position.set(side, 0.62, -2.14);
      tailSpot.target.position.set(side * 1.25, -0.35, -10.5);
      tailSpot.castShadow = false;
      tailSpot.userData.enabled = true;
      this.playerHeadlights.add(tailSpot, tailSpot.target);
      this.tailSpillLights.push(tailSpot);
    }
    // Permanent shadowless exhaust backfire light (keeps NUM_POINT_LIGHTS constant during shifts!)
    this.playerBackfireLight = new THREE.PointLight(0xff7722, 0, 5.5, 2);
    this.playerBackfireLight.position.set(0, 0.42, -2.45);
    this.playerBackfireLight.castShadow = false;
    this.playerHeadlights.add(this.playerBackfireLight);
    this.scene.add(this.playerHeadlights);

    // Pre-allocated pool of 2 permanent non-shadow-casting headlight rigs (assigned to the 2 closest AI rivals)
    for (let i = 0; i < 2; i++) {
      const group = new THREE.Group();
      group.visible = true;
      const spot = new THREE.SpotLight(0xeef5ff, 0, 95, Math.PI * 0.24, 0.94, 0.90);
      spot.position.set(0, 0.64, 2.16);
      spot.target.position.set(0, -0.06, 48);
      spot.castShadow = false;
      group.add(spot, spot.target);
      this.scene.add(group);
      this.aiHeadlights.push({ group, spot });
    }

    // Permanent pool of 3 shadowless venue/floodlight PointLights (keeps NUM_POINT_LIGHTS low & constant)
    for (let i = 0; i < 3; i++) {
      const pl = new THREE.PointLight(0xdce9ff, 0, 56, 2.0);
      pl.castShadow = false;
      pl.visible = true;
      this.scene.add(pl);
      this.venueNightLights.push(pl);
    }

    // Selective HDR Bloom composer (HalfFloatType RT, half-res bloom & up to 4x MSAA for crisp edges)
    const initW = container.clientWidth || window.innerWidth;
    const initH = Math.max(1, container.clientHeight || window.innerHeight);
    if (!this.isSoftwareGl) {
      const glCtx = this.renderer.getContext() as WebGL2RenderingContext;
      const maxSamples = this.renderer.capabilities.isWebGL2
        ? Number(glCtx.getParameter(glCtx.MAX_SAMPLES) || 4)
        : 0;
      this.composerTarget = new THREE.WebGLRenderTarget(initW, initH, {
        type: THREE.HalfFloatType,
        samples: this.renderer.capabilities.isWebGL2 ? Math.min(2, maxSamples) : 0,
      });
      this.composer = new EffectComposer(this.renderer, this.composerTarget);
      this.composer.setPixelRatio(this.getEffectivePixelRatio());
      this.composer.setSize(initW, initH);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.round(initW * 0.25)), Math.max(1, Math.round(initH * 0.25))),
        defaultPreset.bloomStrength,
        0.32,
        defaultPreset.bloomThreshold,
      );
      this.composer.addPass(this.bloomPass);
      this.radialBlurPass = createRadialBlurPass(aspect);
      this.composer.addPass(this.radialBlurPass);
      this.composer.addPass(new OutputPass());
    } else {
      this.composerTarget = null;
      this.composer = null;
      this.bloomPass = null;
      this.radialBlurPass = null;
    }

    // Build procedural textures, track world, and particle pool
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.trackWorld = buildTrackWorld(this.track, this.textures, !this.isSoftwareGl);
    this.scene.add(this.trackWorld.group);

    this.racingLine = createRacingLine(this.track);
    this.racingLine.setVisible(this.racingLineEnabled);
    this.scene.add(this.racingLine.mesh);

    this.ghostMesh = buildGhostCarMesh();
    this.scene.add(this.ghostMesh.group);
    this.ghostRecording = loadGhostRecording(this.selectedTrackId);
    this.rebuildTvCameras();

    this.effects = new RacingEffectsPool();
    this.effects.setTimeOfDay(this.timeOfDay);
    this.scene.add(this.effects.group);

    // Spawn cars & initial race grid (procedural placeholders until 4 GLBs finish loading)
    this.rebuildGrid();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Load all 12 photorealistic GLB vehicles upfront (React BootLoadingScreen displays progress)
    if (autostart) {
      this.preloadDone = true;
      this.callbacks.onPreloadProgress?.({
        loaded: CAR_SPECS.length,
        total: CAR_SPECS.length,
        label: '',
        stage: 'done',
        done: true,
      });
    }
    void this.preloadCarModels();

    // Bind listeners
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('pointerdown', this.handleFirstUserGesture, { passive: true });
    window.addEventListener('touchstart', this.handleFirstUserGesture, { passive: true });
    window.addEventListener('keydown', this.handleFirstUserGesture, { passive: true });
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    if (autostart) {
      this.startRace();
    } else {
      this.setPhase('title');
      this.snapTitleCamera();
    }

    // Start loop
    this.lastTimestamp = performance.now();
    this.tick();
  }

  private getBestLapTrackKey(): string {
    return this.isGlbCircuitMode(this.raceMode) ? this.raceMode : this.selectedTrackId;
  }

  private showCarLoadToast(label: string | null): void {
    if (this.disposed) return;
    if (!label) {
      if (this.carLoadToastEl && this.carLoadToastEl.parentElement) {
        this.carLoadToastEl.parentElement.removeChild(this.carLoadToastEl);
      }
      this.carLoadToastEl = null;
      return;
    }
    if (!this.carLoadToastEl) {
      const el = document.createElement('div');
      el.style.cssText =
        'position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:45;padding:7px 14px;background:rgba(10,14,22,0.88);border:1px solid rgba(245,184,46,0.55);color:#f8fafc;font-family:"Chakra Petch",sans-serif;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;pointer-events:none;box-shadow:0 6px 24px rgba(0,0,0,0.45);';
      document.body.appendChild(el);
      this.carLoadToastEl = el;
    }
    this.carLoadToastEl.textContent = label;
  }

  private ensureCarModelLoaded(modelKey: CarModelKey): Promise<void> {
    if (this.glbRigCache.has(modelKey) || this.disposed) return Promise.resolve();
    const existing = this.glbLoadingPromises.get(modelKey);
    if (existing) return existing;

    const cfg = CAR_CONFIGS[modelKey];
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.showCarLoadToast(`Lade ${cfg.label}…`);

    const promise = loadCarModelRig(
      modelKey,
      this.textures.contactShadowMap,
      !this.isSoftwareGl,
      maxAniso,
      (bytesLoaded, bytesTotal) => {
        if (this.disposed || bytesTotal <= 0) return;
        const pct = Math.min(100, Math.round((bytesLoaded / bytesTotal) * 100));
        this.showCarLoadToast(`Lade ${cfg.label}… ${pct}%`);
      },
    )
      .then((loaded) => {
        if (this.disposed) {
          loaded.rig.dispose();
          return;
        }
        this.glbRigCache.set(modelKey, loaded.rig);
        const matchingVehicle = this.vehicles.find((v) => v.spec.modelKey === modelKey);
        if (matchingVehicle) {
          loaded.rig.setQualityRole?.(matchingVehicle.isPlayer, !this.isSoftwareGl);
          loaded.rig.setPaint?.(matchingVehicle.isPlayer ? this.playerPaintId : cfg.defaultPaintId);
          loaded.rig.setHeadlights?.(this.timeOfDay, matchingVehicle.isPlayer);
          loaded.rig.setCockpitView?.(
            matchingVehicle.isPlayer && (this.cameraMode === 'cockpit' || this.cameraMode === 'dash'),
          );
          loaded.rig.setDashView?.(matchingVehicle.isPlayer && this.cameraMode === 'dash');
          this.swapLiveCarRig(matchingVehicle.id, loaded.rig);
        }
        this.warmUpShaders();
      })
      .catch((err) => {
        console.error(`[CAR GLB] Fehler beim Laden von ${cfg.label} (${cfg.path}) — Fallback aktiv:`, err);
      })
      .finally(() => {
        this.glbLoadingPromises.delete(modelKey);
        if (this.glbLoadingPromises.size === 0) {
          this.showCarLoadToast(null);
        }
      });

    this.glbLoadingPromises.set(modelKey, promise);
    return promise;
  }

  private async preloadCarModels(): Promise<void> {
    const allSpecs = CAR_SPECS;
    const playableCircuits = GLB_CIRCUIT_ORDER.filter((id) => !GLB_CIRCUIT_CONFIGS[id].comingSoon);
    const remainingModes = (['afternoon', 'golden', 'overcast', 'night'] as const).filter(
      (m) => !this.envRenderTargets.has(m),
    );
    const total = allSpecs.length + allSpecs.length + remainingModes.length + playableCircuits.length;
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    let loadedCount = 0;

    this.callbacks.onPreloadProgress?.({
      loaded: 0,
      total,
      label: allSpecs[0]?.name ?? '',
      stage: 'cars',
      done: false,
    });

    const loadOne = async (modelKey: CarModelKey, displayName: string): Promise<void> => {
      if (this.disposed) return;
      if (this.glbRigCache.has(modelKey)) {
        loadedCount++;
        this.callbacks.onPreloadProgress?.({
          loaded: loadedCount,
          total,
          label: displayName,
          stage: 'cars',
          done: false,
        });
        return;
      }

      try {
        const loaded = await loadCarModelRig(
          modelKey,
          this.textures.contactShadowMap,
          !this.isSoftwareGl,
          maxAniso,
        );
        if (this.disposed) {
          loaded.rig.dispose();
          return;
        }
        this.glbRigCache.set(modelKey, loaded.rig);
        const matchingVehicle = this.vehicles.find((v) => v.spec.modelKey === modelKey);
        if (matchingVehicle) {
          loaded.rig.setQualityRole?.(matchingVehicle.isPlayer, !this.isSoftwareGl);
          loaded.rig.setPaint?.(matchingVehicle.isPlayer ? this.playerPaintId : CAR_CONFIGS[modelKey].defaultPaintId);
          loaded.rig.setHeadlights?.(this.timeOfDay, matchingVehicle.isPlayer);
          loaded.rig.setCockpitView?.(
            matchingVehicle.isPlayer && (this.cameraMode === 'cockpit' || this.cameraMode === 'dash'),
          );
          loaded.rig.setDashView?.(matchingVehicle.isPlayer && this.cameraMode === 'dash');
          this.swapLiveCarRig(matchingVehicle.id, loaded.rig);
        }
      } catch (err) {
        console.error(`[CAR GLB] Fehler beim Laden von ${displayName} — Fallback aktiv:`, err);
      }

      if (!this.disposed) {
        loadedCount++;
        this.callbacks.onPreloadProgress?.({
          loaded: loadedCount,
          total,
          label: displayName,
          stage: 'cars',
          done: false,
        });
      }
    };

    // Stage 1: Load all 12 car GLBs in parallel batches of 3
    const batchSize = 3;
    for (let i = 0; i < allSpecs.length; i += batchSize) {
      if (this.disposed) return;
      const batch = allSpecs.slice(i, i + batchSize);
      await Promise.all(batch.map((spec) => loadOne(spec.modelKey, spec.name)));
    }

    if (this.disposed) return;

    // Stage 2: Real GPU showroom render warm-up for every single car (Player + AI roles, wheel blur, backfire & composer!)
    loadedCount = await this.warmUpAllCarRigs(loadedCount, total);

    if (this.disposed) return;

    // Stage 2b: Pre-bake all remaining PMREM sky environments so switching time of day never stalls
    for (const mode of remainingModes) {
      if (this.disposed) return;
      this.callbacks.onPreloadProgress?.({
        loaded: loadedCount,
        total,
        label: TIME_OF_DAY_PRESETS[mode].shortLabel,
        stage: 'shaders',
        done: false,
      });
      if (!this.envRenderTargets.has(mode)) {
        this.envRenderTargets.set(mode, bakeSkyEnvironment(this.renderer, mode));
      }
      loadedCount++;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }

    if (this.disposed) return;

    // Stage 3: Preload & real GPU composer render warm-up for all playable 1:1 GLB circuits during boot
    const preset = TIME_OF_DAY_PRESETS[this.timeOfDay];
    const prevBloomEn = this.bloomPass ? this.bloomPass.enabled : false;
    const prevRbEn = this.radialBlurPass ? this.radialBlurPass.enabled : false;
    const prevRbStrength = this.radialBlurPass ? Number(this.radialBlurPass.uniforms.uStrength.value) : 0;
    const prevSkyVis = this.skyDome.mesh.visible;
    const prevFxVis = this.effects.group.visible;
    const prevShowroomVis = this.showroomGroup.visible;
    const prevEnv = this.scene.environment;
    const prevEnvInt = this.scene.environmentIntensity;
    const prevSunInt = this.sunLight.intensity;
    const prevHemiInt = this.hemiLight.intensity;
    const prevRimInt = this.rimLight.intensity;

    for (const circuitId of playableCircuits) {
      if (this.disposed) return;
      this.callbacks.onPreloadProgress?.({
        loaded: loadedCount,
        total,
        label: GLB_CIRCUIT_CONFIGS[circuitId].name,
        stage: 'circuit',
        done: false,
      });
      this.ensureGlbCircuitWorld(circuitId);
      const circuitReady = this.glbCircuitReadyPromises[circuitId];
      if (circuitReady) {
        await Promise.race([
          circuitReady,
          new Promise<void>((resolve) => window.setTimeout(resolve, 15000)),
        ]);
      }
      if (this.disposed) return;

      const world = this.glbCircuitWorlds[circuitId];
      if (world && world.isReady() && !this.isSoftwareGl && !this.disposed) {
        const seed = GLB_CIRCUIT_CONFIGS[circuitId].spawnSeed;
        const cTrack = this.glbCircuitTracks[circuitId];
        const cLine = this.glbCircuitRacingLines[circuitId];

        this.showroomGroup.visible = false;
        this.skyDome.mesh.visible = true;
        this.effects.group.visible = true;
        this.scene.environment = this.envRenderTarget.texture;
        this.scene.environmentIntensity = preset.envIntensity;
        this.sunLight.color.setHex(preset.sunColor);
        this.sunLight.intensity = preset.sunIntensity;
        this.hemiLight.intensity = preset.hemiIntensity;
        this.rimLight.color.setHex(preset.rimColor);
        this.rimLight.intensity = preset.rimIntensity;
        this.rimLight.target.position.set(0, 0, 0);
        this.rimLight.target.updateMatrixWorld();
        world.group.visible = true;
        cLine?.setVisible(true);
        this.syncBloomEnabled();
        if (this.radialBlurPass) {
          this.radialBlurPass.enabled = true;
          this.radialBlurPass.uniforms.uStrength.value = 0;
        }

        // Frame 1: Start grid looking down main straight
        const fx = Math.sin(seed.heading);
        const fz = Math.cos(seed.heading);
        this.updateSunFollow(new THREE.Vector3(seed.x, seed.y, seed.z), seed.heading);
        this.camera.position.set(seed.x - fx * 6.0, seed.y + 2.2, seed.z - fz * 6.0);
        this.camera.lookAt(seed.x + fx * 30, seed.y + 0.9, seed.z + fz * 30);
        this.skyDome.mesh.position.copy(this.camera.position);
        this.initObjectTextures(world.group);
        this.renderer.compile(this.scene, this.camera);
        if (this.composer) this.composer.render();
        else this.renderer.render(this.scene, this.camera);

        // Frame 2: Mid-track view to ensure distant terrain/foliage/curb/barrier shaders compile at boot
        if (cTrack) {
          const mid = cTrack.sampleAt(0.5);
          const midYaw = Math.atan2(mid.tx, mid.tz);
          this.updateSunFollow(new THREE.Vector3(mid.x, mid.y, mid.z), midYaw);
          this.camera.position.set(mid.x - mid.tx * 8.0, mid.y + 4.5, mid.z - mid.tz * 8.0);
          this.camera.lookAt(mid.x + mid.tx * 45, mid.y + 1.0, mid.z + mid.tz * 45);
          this.skyDome.mesh.position.copy(this.camera.position);
          if (this.composer) this.composer.render();
          else this.renderer.render(this.scene, this.camera);
        }
        this.compiledCircuitIds.add(circuitId);

        world.group.visible = false;
        cLine?.setVisible(false);
      }

      loadedCount++;
      this.callbacks.onPreloadProgress?.({
        loaded: loadedCount,
        total,
        label: GLB_CIRCUIT_CONFIGS[circuitId].name,
        stage: 'circuit',
        done: false,
      });
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }

    this.showroomGroup.visible = prevShowroomVis;
    this.skyDome.mesh.visible = prevSkyVis;
    this.effects.group.visible = prevFxVis;
    this.scene.environment = prevEnv;
    this.scene.environmentIntensity = prevEnvInt;
    this.sunLight.intensity = prevSunInt;
    this.hemiLight.intensity = prevHemiInt;
    this.rimLight.intensity = prevRimInt;
    if (this.bloomPass) this.bloomPass.enabled = prevBloomEn;
    if (this.radialBlurPass) {
      this.radialBlurPass.enabled = prevRbEn;
      this.radialBlurPass.uniforms.uStrength.value = prevRbStrength;
    }

    if (this.disposed) return;

    this.applyEnvironmentAndBackground();
    this.snapTitleCamera();
    this.preloadDone = true;
    this.callbacks.onPreloadProgress?.({
      loaded: total,
      total,
      label: '',
      stage: 'done',
      done: true,
    });
  }

  private initObjectTextures(root: THREE.Object3D): void {
    if (this.isSoftwareGl || this.disposed) return;
    const seen = new Set<THREE.Texture>();
    const visitTex = (tex: unknown) => {
      if (tex instanceof THREE.Texture && !seen.has(tex)) {
        seen.add(tex);
        this.renderer.initTexture(tex);
      }
    };
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        const sm = m as THREE.MeshStandardMaterial & { clearcoatNormalMap?: THREE.Texture | null };
        visitTex(sm.map);
        visitTex(sm.normalMap);
        visitTex(sm.roughnessMap);
        visitTex(sm.metalnessMap);
        visitTex(sm.emissiveMap);
        visitTex(sm.aoMap);
        visitTex(sm.clearcoatNormalMap);
      }
    });
  }

  private async warmUpAllCarRigs(startLoaded: number, total: number): Promise<number> {
    let loaded = startLoaded;
    if (this.isSoftwareGl || this.disposed) {
      loaded += CAR_SPECS.length;
      return loaded;
    }

    const savedStep = this.titleMenuStep;
    const savedActiveVis = new Map<string, boolean>();
    this.carRigs.forEach((rig, id) => {
      savedActiveVis.set(id, rig.root.visible);
      rig.root.visible = false;
    });
    const activeRigSet = new Set<CarRig>(this.carRigs.values());

    const player = this.getPlayer();
    const px = player ? player.x : 0;
    const py = player ? player.y : 0;
    const pz = player ? player.z : 0;
    const heading = player ? player.heading : 0;

    // Match exact Car Studio lighting + enable composer briefly so Player, AI, blur discs & backfire shaders all compile at boot
    this.titleMenuStep = 'car';
    this.applyEnvironmentAndBackground();
    this.snapTitleCamera();
    const prevBloomEn = this.bloomPass ? this.bloomPass.enabled : false;
    const prevRbEn = this.radialBlurPass ? this.radialBlurPass.enabled : false;
    const prevRbStrength = this.radialBlurPass ? Number(this.radialBlurPass.uniforms.uStrength.value) : 0;
    this.syncBloomEnabled();
    if (this.radialBlurPass) {
      this.radialBlurPass.enabled = true;
      this.radialBlurPass.uniforms.uStrength.value = 0;
    }

    for (const spec of CAR_SPECS) {
      if (this.disposed) break;
      const rig = this.glbRigCache.get(spec.modelKey);
      if (rig) {
        const addedTemp = !activeRigSet.has(rig);
        const prevBfVis = rig.backfireGroup ? rig.backfireGroup.visible : false;
        const prevWbVis = rig.wheelBlurRigs?.map((wb) => ({
          disc: wb.discMesh.visible,
          side: wb.sidewallMesh ? wb.sidewallMesh.visible : false,
        })) ?? [];

        rig.setPaint?.(CAR_CONFIGS[spec.modelKey].defaultPaintId);
        rig.setHeadlights?.(this.timeOfDay, true);
        rig.setCockpitView?.(false);
        rig.setDashView?.(false);
        if (rig.backfireGroup) rig.backfireGroup.visible = true;
        if (rig.wheelBlurRigs) {
          for (const wb of rig.wheelBlurRigs) {
            wb.discMesh.visible = true;
            if (wb.sidewallMesh) wb.sidewallMesh.visible = true;
          }
        }
        rig.root.position.set(px, py, pz);
        rig.root.rotation.set(0, heading, 0);
        rig.root.visible = true;
        if (addedTemp) this.scene.add(rig.root);

        this.initObjectTextures(rig.root);
        // Warm up Player clearcoat materials + backfire + blur disc
        rig.setQualityRole?.(true, true);
        if (this.composer) this.composer.render();
        else this.renderer.render(this.scene, this.camera);

        // Warm up AI slim MeshStandardMaterials + shadow proxy
        rig.setQualityRole?.(false, true);
        if (this.composer) this.composer.render();
        else this.renderer.render(this.scene, this.camera);

        // Restore Player clearcoat role & warm direct default-framebuffer pass so garage switching stays 0 ms
        rig.setQualityRole?.(true, !this.isSoftwareGl);
        this.renderer.render(this.scene, this.camera);

        if (addedTemp) this.scene.remove(rig.root);
        rig.root.visible = false;
        if (rig.backfireGroup) rig.backfireGroup.visible = prevBfVis;
        if (rig.wheelBlurRigs) {
          for (let wi = 0; wi < rig.wheelBlurRigs.length; wi++) {
            const wb = rig.wheelBlurRigs[wi];
            wb.discMesh.visible = prevWbVis[wi]?.disc ?? false;
            if (wb.sidewallMesh) wb.sidewallMesh.visible = prevWbVis[wi]?.side ?? false;
          }
        }
      }

      loaded++;
      this.callbacks.onPreloadProgress?.({
        loaded,
        total,
        label: spec.name,
        stage: 'shaders',
        done: false,
      });
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }

    if (this.bloomPass) this.bloomPass.enabled = prevBloomEn;
    if (this.radialBlurPass) {
      this.radialBlurPass.enabled = prevRbEn;
      this.radialBlurPass.uniforms.uStrength.value = prevRbStrength;
    }

    // Restore active rigs, quality roles, and original menu step
    for (const v of this.vehicles) {
      const rig = this.carRigs.get(v.id);
      if (rig) {
        rig.setQualityRole?.(v.isPlayer, !this.isSoftwareGl);
        rig.root.visible = savedActiveVis.get(v.id) ?? this.isVehicleRigVisible(v.id);
      }
    }
    this.titleMenuStep = savedStep;
    this.applyEnvironmentAndBackground();
    return loaded;
  }

  private warmUpShaders(): void {
    if (this.isSoftwareGl || this.disposed) return;

    const prevBackfireVis: Array<{ grp: THREE.Group; vis: boolean }> = [];
    this.carRigs.forEach((rig) => {
      if (rig.backfireGroup) {
        prevBackfireVis.push({ grp: rig.backfireGroup, vis: rig.backfireGroup.visible });
        rig.backfireGroup.visible = true;
      }
    });

    const rbPass = this.radialBlurPass;
    const prevRbEnabled = rbPass ? rbPass.enabled : false;
    if (rbPass) {
      rbPass.enabled = true;
      rbPass.uniforms.uStrength.value = 0.0001;
    }

    this.renderer.compile(this.scene, this.camera);

    if (rbPass) {
      rbPass.uniforms.uStrength.value = 0;
      rbPass.enabled = prevRbEnabled;
    }
    for (const item of prevBackfireVis) {
      item.grp.visible = item.vis;
    }
  }

  private isVehicleRigVisible(vehicleId: string): boolean {
    return this.phase !== 'title' || (this.titleMenuStep === 'car' && vehicleId === 'player');
  }

  private swapLiveCarRig(vehicleId: string, newRig: CarRig): void {
    const v = this.vehicles.find((x) => x.id === vehicleId);
    if (!v) return;
    const oldRig = this.carRigs.get(vehicleId);
    if (oldRig && oldRig !== newRig) {
      this.scene.remove(oldRig.root);
      if (!oldRig.isGlb) oldRig.dispose();
    }
    syncCarRigToPhysics(newRig, v);
    newRig.root.visible = this.isVehicleRigVisible(vehicleId);
    this.scene.add(newRig.root);
    this.carRigs.set(vehicleId, newRig);
  }

  private clearCarRigs(): void {
    this.carRigs.forEach((rig) => {
      this.scene.remove(rig.root);
      // Keep cached GLB rigs alive across restarts/mode changes; dispose only procedural fallbacks
      if (!rig.isGlb) {
        rig.dispose();
      }
    });
    this.carRigs.clear();
  }

  private ensureRenderPose(id: string): VehicleRenderPose {
    let pose = this.renderPoses.get(id);
    if (!pose) {
      pose = {
        prevPos: new THREE.Vector3(),
        currPos: new THREE.Vector3(),
        renderPos: new THREE.Vector3(),
        prevQuat: new THREE.Quaternion(),
        currQuat: new THREE.Quaternion(),
        renderQuat: new THREE.Quaternion(),
        prevYaw: 0,
        currYaw: 0,
        renderYaw: 0,
        prevRoadPitch: 0,
        currRoadPitch: 0,
        renderRoadPitch: 0,
      };
      this.renderPoses.set(id, pose);
    }
    return pose;
  }

  private syncPoseSnapshot(v: VehicleState, resetPrev: boolean): void {
    const pose = this.ensureRenderPose(v.id);
    pose.currPos.set(v.x, v.y, v.z);
    pose.currYaw = v.heading;
    pose.currRoadPitch = v.roadPitchRad;
    this._tmpEuler.set(v.roadPitchRad, v.heading, v.roadRollRad, 'YXZ');
    pose.currQuat.setFromEuler(this._tmpEuler);

    if (resetPrev) {
      pose.prevPos.copy(pose.currPos);
      pose.renderPos.copy(pose.currPos);
      pose.prevQuat.copy(pose.currQuat);
      pose.renderQuat.copy(pose.currQuat);
      pose.prevYaw = pose.currYaw;
      pose.renderYaw = pose.currYaw;
      pose.prevRoadPitch = pose.currRoadPitch;
      pose.renderRoadPitch = pose.currRoadPitch;
    }
  }

  private copyCurrToPrevPoses(): void {
    for (const v of this.vehicles) {
      const pose = this.ensureRenderPose(v.id);
      pose.prevPos.copy(pose.currPos);
      pose.prevQuat.copy(pose.currQuat);
      pose.prevYaw = pose.currYaw;
      pose.prevRoadPitch = pose.currRoadPitch;
    }
  }

  private interpolateVehicleMeshes(alpha: number, dt = 1 / 60): void {
    const t = THREE.MathUtils.clamp(alpha, 0, 1);
    for (const v of this.vehicles) {
      const pose = this.ensureRenderPose(v.id);
      pose.renderPos.lerpVectors(pose.prevPos, pose.currPos, t);
      pose.renderQuat.slerpQuaternions(pose.prevQuat, pose.currQuat, t);
      pose.renderYaw = lerpAngle(pose.prevYaw, pose.currYaw, t);
      pose.renderRoadPitch = pose.prevRoadPitch + (pose.currRoadPitch - pose.prevRoadPitch) * t;

      const rig = this.carRigs.get(v.id);
      if (rig) {
        const freezeWheels = this.photoMode || this.phase === 'paused' || this.phase === 'title';
        syncCarRigToPhysics(
          rig,
          v,
          {
            position: pose.renderPos,
            quaternion: pose.renderQuat,
          },
          dt,
          freezeWheels,
        );
      }
    }

    const player = this.getPlayer();
    const pPose = player ? this.renderPoses.get(player.id) : undefined;
    if (player && pPose) {
      this.updateSunFollow(pPose.renderPos, pPose.renderYaw);
      this.syncPlayerHeadlights(pPose.renderPos, pPose.renderYaw, pPose.renderRoadPitch);
    }
    this.syncAiHeadlightPoses();
  }

  private isGlbCircuitMode(mode: RaceMode = this.raceMode): mode is GlbCircuitId {
    return isGlbCircuitId(mode);
  }

  private getActiveGlbCircuitWorld(): GlbCircuitWorldHandle | undefined {
    return this.isGlbCircuitMode(this.raceMode) ? this.glbCircuitWorlds[this.raceMode] : undefined;
  }

  public getActiveCircuitKey(): string {
    return this.isGlbCircuitMode(this.raceMode) ? this.raceMode : this.track.config.id;
  }

  /**
   * Renders a cached orthographic top-down map of the active 3D circuit (including full environment:
   * asphalt, curbs, gravel, grass, pitlane, walls, grandstands, and trees), aligned 1:1 with the
   * 2D Ideal Line Editor XZ coordinate system (+Z up, -X right).
   */
  public captureTopDownMapForActiveTrack(): TopDownTrackMap | null {
    const circuitId = this.getActiveCircuitKey();
    const cached = this.topDownMapCache.get(circuitId);
    if (cached) return cached;

    const glbId: GlbCircuitId | null = this.isGlbCircuitMode(this.raceMode) ? this.raceMode : null;
    const isGlb = glbId !== null;
    if (glbId !== null) {
      const world = this.ensureGlbCircuitWorld(glbId);
      if (!world.isReady()) return null;
    }

    const activeTrack = this.getActiveTrack();
    const rawSpanX = Math.max(40, activeTrack.bounds.maxX - activeTrack.bounds.minX);
    const rawSpanZ = Math.max(40, activeTrack.bounds.maxZ - activeTrack.bounds.minZ);
    const pad = Math.max(100, Math.min(200, Math.max(rawSpanX, rawSpanZ) * 0.16));
    const cx = (activeTrack.bounds.minX + activeTrack.bounds.maxX) * 0.5;
    const cz = (activeTrack.bounds.minZ + activeTrack.bounds.maxZ) * 0.5;

    let worldW = rawSpanX + pad * 2;
    let worldH = rawSpanZ + pad * 2;
    const maxDim = this.isSoftwareGl
      ? 1024
      : Math.min(2048, this.renderer.capabilities.maxTextureSize || 2048);

    let texW: number;
    let texH: number;
    if (worldW >= worldH) {
      texW = maxDim;
      texH = Math.max(256, Math.round(maxDim * (worldH / worldW)));
      worldH = worldW * (texH / texW);
    } else {
      texH = maxDim;
      texW = Math.max(256, Math.round(maxDim * (worldW / worldH)));
      worldW = worldH * (texW / texH);
    }

    const minX = cx - worldW * 0.5;
    const maxX = cx + worldW * 0.5;
    const minZ = cz - worldH * 0.5;
    const maxZ = cz + worldH * 0.5;

    let maxTrackY = 0;
    for (let i = 0; i < activeTrack.sampleCount; i++) {
      const y = activeTrack.samples[i].y;
      if (Number.isFinite(y) && y > maxTrackY) maxTrackY = y;
    }

    const orthoCam = new THREE.OrthographicCamera(
      -worldW * 0.5,
      worldW * 0.5,
      worldH * 0.5,
      -worldH * 0.5,
      1,
      2600,
    );
    orthoCam.position.set(cx, maxTrackY + 650, cz);
    // Match IdealLineEditorOverlay worldToScreen: +Z up on screen, -X right on screen
    orthoCam.up.set(0, 0, 1);
    orthoCam.lookAt(cx, 0, cz);
    orthoCam.updateMatrixWorld(true);
    orthoCam.updateProjectionMatrix();

    // Save mutable renderer, scene, lighting, time-of-day, and visibility state
    const prevRenderTarget = this.renderer.getRenderTarget();
    const prevFog = this.scene.fog;
    const prevBackground = this.scene.background;
    const prevEnv = this.scene.environment;
    const prevEnvInt = this.scene.environmentIntensity;
    const prevExposure = this.renderer.toneMappingExposure;
    const prevShadowEnabled = this.renderer.shadowMap.enabled;
    const prevSunCastShadow = this.sunLight.castShadow;
    const prevSunColor = this.sunLight.color.getHex();
    const prevSunInt = this.sunLight.intensity;
    const prevSunPos = this.sunLight.position.clone();
    const prevSunTargetPos = this.sunLight.target.position.clone();
    const prevHemiSky = this.hemiLight.color.getHex();
    const prevHemiGround = this.hemiLight.groundColor.getHex();
    const prevHemiInt = this.hemiLight.intensity;
    const prevShowroomVis = this.showroomGroup.visible;
    const prevSkyVis = this.skyDome.mesh.visible;
    const prevFxVis = this.effects.group.visible;
    const prevGhostVis = this.ghostMesh.group.visible;
    const prevTrackWorldVis = this.trackWorld.group.visible;
    const prevRacingLineVis = this.racingLine.mesh.visible;
    const prevGlbVis = new Map<GlbCircuitId, boolean>();
    const prevGlbLineVis = new Map<GlbCircuitId, boolean>();
    for (const key of GLB_CIRCUIT_ORDER) {
      const w = this.glbCircuitWorlds[key];
      if (w) prevGlbVis.set(key, w.group.visible);
      const l = this.glbCircuitRacingLines[key];
      if (l) prevGlbLineVis.set(key, l.mesh.visible);
    }
    const prevCarVis = new Map<string, boolean>();
    this.carRigs.forEach((rig, id) => prevCarVis.set(id, rig.root.visible));
    const prevTimeOfDay = this.timeOfDay;
    const activeWorld = glbId !== null ? this.glbCircuitWorlds[glbId] : undefined;

    let hdrRt: THREE.WebGLRenderTarget | null = null;
    let outRt: THREE.WebGLRenderTarget | null = null;
    let outputPass: OutputPass | null = null;

    try {
      const dayPreset = TIME_OF_DAY_PRESETS.afternoon;
      this.scene.fog = null;
      this.scene.background = new THREE.Color(0x0b111a);
      this.scene.environment = this.envRenderTargets.get('afternoon')?.texture ?? this.envRenderTarget.texture;
      this.scene.environmentIntensity = dayPreset.envIntensity;
      this.renderer.toneMappingExposure = dayPreset.exposure;
      this.renderer.shadowMap.enabled = false;

      this.sunLight.castShadow = false;
      this.sunLight.color.setHex(0xfffaf0);
      this.sunLight.intensity = 2.6;
      this.sunLight.position.set(cx + 240, maxTrackY + 650, cz + 180);
      this.sunLight.target.position.set(cx, 0, cz);
      this.sunLight.target.updateMatrixWorld(true);

      this.hemiLight.color.setHex(0xdbeafe);
      this.hemiLight.groundColor.setHex(0x4a5568);
      this.hemiLight.intensity = 1.6;

      this.showroomGroup.visible = false;
      this.skyDome.mesh.visible = false;
      this.effects.group.visible = false;
      this.ghostMesh.group.visible = false;
      this.racingLine.mesh.visible = false;
      this.carRigs.forEach((rig) => {
        rig.root.visible = false;
      });
      this.trackWorld.group.visible = !isGlb;
      for (const key of GLB_CIRCUIT_ORDER) {
        const w = this.glbCircuitWorlds[key];
        if (w) w.group.visible = isGlb && key === this.raceMode;
        const l = this.glbCircuitRacingLines[key];
        if (l) l.mesh.visible = false;
      }

      if (prevTimeOfDay !== 'afternoon') {
        if (activeWorld) activeWorld.setTimeOfDay('afternoon');
        else this.trackWorld.setTimeOfDay('afternoon');
      }

      hdrRt = new THREE.WebGLRenderTarget(texW, texH, {
        type: this.isSoftwareGl ? THREE.UnsignedByteType : THREE.HalfFloatType,
        depthBuffer: true,
        stencilBuffer: false,
      });
      outRt = new THREE.WebGLRenderTarget(texW, texH, {
        type: THREE.UnsignedByteType,
        depthBuffer: false,
        stencilBuffer: false,
      });
      outputPass = new OutputPass();
      outputPass.renderToScreen = false;

      this.renderer.setRenderTarget(hdrRt);
      this.renderer.clear(true, true, false);
      this.renderer.render(this.scene, orthoCam);

      outputPass.render(this.renderer, outRt, hdrRt, 0, false);

      const pixels = new Uint8Array(texW * texH * 4);
      this.renderer.readRenderTargetPixels(outRt, 0, 0, texW, texH, pixels);

      const canvas = document.createElement('canvas');
      canvas.width = texW;
      canvas.height = texH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const imgData = ctx.createImageData(texW, texH);
      const dst = imgData.data;
      const rowBytes = texW * 4;
      // Flip Y from WebGL bottom-up origin to HTML canvas top-down origin
      for (let y = 0; y < texH; y++) {
        const srcOffset = (texH - 1 - y) * rowBytes;
        dst.set(pixels.subarray(srcOffset, srcOffset + rowBytes), y * rowBytes);
      }
      ctx.putImageData(imgData, 0, 0);

      const map: TopDownTrackMap = {
        trackId: circuitId,
        canvas,
        minX,
        maxX,
        minZ,
        maxZ,
        width: texW,
        height: texH,
      };
      this.topDownMapCache.set(circuitId, map);
      return map;
    } catch {
      return null;
    } finally {
      outputPass?.dispose();
      hdrRt?.dispose();
      outRt?.dispose();

      this.renderer.setRenderTarget(prevRenderTarget);
      this.scene.fog = prevFog;
      this.scene.background = prevBackground;
      this.scene.environment = prevEnv;
      this.scene.environmentIntensity = prevEnvInt;
      this.renderer.toneMappingExposure = prevExposure;
      this.renderer.shadowMap.enabled = prevShadowEnabled;

      this.sunLight.castShadow = prevSunCastShadow;
      this.sunLight.color.setHex(prevSunColor);
      this.sunLight.intensity = prevSunInt;
      this.sunLight.position.copy(prevSunPos);
      this.sunLight.target.position.copy(prevSunTargetPos);
      this.sunLight.target.updateMatrixWorld(true);

      this.hemiLight.color.setHex(prevHemiSky);
      this.hemiLight.groundColor.setHex(prevHemiGround);
      this.hemiLight.intensity = prevHemiInt;

      this.showroomGroup.visible = prevShowroomVis;
      this.skyDome.mesh.visible = prevSkyVis;
      this.effects.group.visible = prevFxVis;
      this.ghostMesh.group.visible = prevGhostVis;
      this.trackWorld.group.visible = prevTrackWorldVis;
      this.racingLine.mesh.visible = prevRacingLineVis;
      prevGlbVis.forEach((vis, key) => {
        const w = this.glbCircuitWorlds[key];
        if (w) w.group.visible = vis;
      });
      prevGlbLineVis.forEach((vis, key) => {
        const l = this.glbCircuitRacingLines[key];
        if (l) l.mesh.visible = vis;
      });
      prevCarVis.forEach((vis, id) => {
        const rig = this.carRigs.get(id);
        if (rig) rig.root.visible = vis;
      });

      if (prevTimeOfDay !== 'afternoon') {
        if (activeWorld) activeWorld.setTimeOfDay(prevTimeOfDay);
        else this.trackWorld.setTimeOfDay(prevTimeOfDay);
      }
    }
  }

  public setInputBlocked(blocked: boolean): void {
    this.inputBlocked = blocked;
    if (blocked) {
      this.heldKeys.clear();
    }
  }

  private syncSavedIdealLineForTrack(circuitId: string, track: RaceTrack): void {
    const saved = loadCustomIdealLine(circuitId);
    const pts = saved ? saved.controlPoints : (BUILTIN_CUSTOM_IDEAL_LINES[circuitId] ?? null);
    track.applyCustomIdealLine(pts && pts.length > 0 ? pts : null);
    invalidateAiSpeedProfile(track);
  }

  private rebuildActiveRacingLineMesh(activeTrack: RaceTrack): void {
    if (this.isGlbCircuitMode(this.raceMode)) {
      const id = this.raceMode;
      if (this.glbCircuitRacingLines[id] || this.glbCircuitWorlds[id]) {
        this.rebuildGlbRacingLineMesh(id, activeTrack, this.glbCircuitWorlds[id]);
      }
      return;
    }
    this.scene.remove(this.racingLine.mesh);
    this.racingLine.dispose();
    this.racingLine = createRacingLine(this.track);
    this.racingLine.setVisible(
      this.phase !== 'title' &&
        !this.isGlbCircuitMode() &&
        this.racingLineEnabled &&
        !this.photoMode,
    );
    this.scene.add(this.racingLine.mesh);
  }

  public saveCustomIdealLineForActiveTrack(controlPoints: readonly IdealLineControlPoint[]): void {
    const circuitId = this.getActiveCircuitKey();
    const activeTrack = this.getActiveTrack();
    saveCustomIdealLine(circuitId, controlPoints, activeTrack.trackHalfWidth);
    activeTrack.applyCustomIdealLine(controlPoints);
    invalidateAiSpeedProfile(activeTrack);
    this.rebuildActiveRacingLineMesh(activeTrack);
  }

  public resetCustomIdealLineForActiveTrack(): void {
    const circuitId = this.getActiveCircuitKey();
    const activeTrack = this.getActiveTrack();
    clearCustomIdealLine(circuitId);
    activeTrack.applyCustomIdealLine(null);
    invalidateAiSpeedProfile(activeTrack);
    this.rebuildActiveRacingLineMesh(activeTrack);
  }

  public getActiveTrack(): RaceTrack {
    if (this.isGlbCircuitMode(this.raceMode)) {
      let cached = this.glbCircuitTracks[this.raceMode];
      if (!cached) {
        const cfg = GLB_CIRCUIT_CONFIGS[this.raceMode];
        const customPts = loadCustomTrackLine(this.raceMode);
        cached = createGlbCircuitTrack(
          this.raceMode,
          customPts ?? GLB_CIRCUIT_CONTROL_POINTS[this.raceMode],
          cfg.spawnSeed,
          customPts ? { useExactLine: true } : undefined,
        );
        const world = this.glbCircuitWorlds[this.raceMode];
        if (world?.isReady()) {
          cached.measureAsphaltEdges(world.collider.sampleGroundPure, world.collider.isMainRoadAsphalt);
        }
        this.syncSavedIdealLineForTrack(this.raceMode, cached);
        this.glbCircuitTracks[this.raceMode] = cached;
      } else if (!cached.hasMeasuredAsphaltEdges) {
        const world = this.glbCircuitWorlds[this.raceMode];
        if (world?.isReady()) {
          cached.measureAsphaltEdges(world.collider.sampleGroundPure, world.collider.isMainRoadAsphalt);
          invalidateAiSpeedProfile(cached);
        }
      }
      return cached;
    }
    return this.track;
  }

  private notifyTrackChange(track: RaceTrack): void {
    if (this.lastEmittedTrack === track) return;
    this.lastEmittedTrack = track;
    this.callbacks.onTrackChange?.(track);
  }

  private emitLineRecordState(): void {
    const circuitId = this.isGlbCircuitMode(this.raceMode) ? this.raceMode : this.track.config.id;
    this.callbacks.onLineRecordStateChange?.({
      recording: this.isRecordingLine,
      pointCount: this.recordedLinePts.length,
      distanceM: Math.round(this.recordedLineDistM),
      circuitId,
      hasCustomLine: hasCustomTrackLine(circuitId),
      savedJson: this.savedLineJson,
      savedCount: this.savedLineCount,
      notice: this.lineRecordNotice,
    });
  }

  private showLineNotice(msg: string, ms = 3200): void {
    this.lineRecordNotice = msg;
    if (this.lineNoticeTimer !== null) {
      window.clearTimeout(this.lineNoticeTimer);
    }
    this.emitLineRecordState();
    this.lineNoticeTimer = window.setTimeout(() => {
      this.lineNoticeTimer = null;
      this.lineRecordNotice = null;
      this.emitLineRecordState();
    }, ms);
  }

  private rebuildGlbRacingLineMesh(id: GlbCircuitId, activeTrack: RaceTrack, world?: GlbCircuitWorldHandle): void {
    const prev = this.glbCircuitRacingLines[id];
    if (prev) {
      this.scene.remove(prev.mesh);
      prev.dispose();
    }
    const chevronCount =
      id === 'spa' ? 520 : id === 'silverstone' ? 460 : id === 'imola' ? 380 : 340;
    const line = createRacingLine(activeTrack, {
      chevronCount,
      heightOffset: 0.045,
      sampleSurface: world ? (x, z, hintY) => world.collider.sampleGroundPure(x, z, hintY) : undefined,
    });
    line.setVisible(
      this.phase !== 'title' &&
        this.raceMode === id &&
        this.racingLineEnabled &&
        !this.photoMode,
    );
    this.glbCircuitRacingLines[id] = line;
    this.scene.add(line.mesh);
  }

  private applyCustomLineToActiveCircuit(points: readonly Vec3[], persist: boolean): void {
    const isGlb = this.isGlbCircuitMode(this.raceMode);
    const circuitId = isGlb ? this.raceMode : this.track.config.id;
    if (persist) {
      saveCustomTrackLine(circuitId, points);
    }
    if (isGlb) {
      const id = this.raceMode as GlbCircuitId;
      const cfg = GLB_CIRCUIT_CONFIGS[id];
      const nextTrack = createGlbCircuitTrack(id, points, cfg.spawnSeed, { useExactLine: true });
      const world = this.glbCircuitWorlds[id];
      if (world?.isReady()) {
        nextTrack.measureAsphaltEdges(world.collider.sampleGroundPure, world.collider.isMainRoadAsphalt);
      }
      this.syncSavedIdealLineForTrack(id, nextTrack);
      this.glbCircuitTracks[id] = nextTrack;
      this.rebuildGlbRacingLineMesh(id, nextTrack, world);
      for (const v of this.vehicles) {
        const proj = nextTrack.project(v.x, v.z);
        v.trackHintIndex = proj.sampleIndex;
        v.trackT = proj.t;
        v.lateralOffset = proj.lateralOffset;
      }
      this.notifyTrackChange(nextTrack);
    } else {
      const customCfg = { ...this.track.config, controlPoints: points };
      this.track = new RaceTrack(360, customCfg, { x: points[0].x, z: points[0].z }, undefined, undefined, {
        useExactLine: true,
      });
      this.syncSavedIdealLineForTrack(this.track.config.id, this.track);
      this.scene.remove(this.racingLine.mesh);
      this.racingLine.dispose();
      this.racingLine = createRacingLine(this.track);
      this.racingLine.setVisible(this.racingLineEnabled && !this.photoMode);
      this.scene.add(this.racingLine.mesh);
      for (const v of this.vehicles) {
        const proj = this.track.project(v.x, v.z);
        v.trackHintIndex = proj.sampleIndex;
        v.trackT = proj.t;
        v.lateralOffset = proj.lateralOffset;
      }
      this.notifyTrackChange(this.track);
    }
  }

  toggleLineRecording(): void {
    if (this.phase !== 'playing') return;
    const p = this.vehicles.find((v) => v.isPlayer);
    if (!p) return;

    const circuitId = this.isGlbCircuitMode(this.raceMode) ? this.raceMode : this.track.config.id;
    if (!this.isRecordingLine) {
      this.isRecordingLine = true;
      this.recordedLineCircuitId = circuitId;
      this.recordedLinePts = [
        { x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)), z: Number(p.z.toFixed(2)) },
      ];
      this.recordedLineDistM = 0;
      this.savedLineJson = null;
      this.savedLineCount = 0;
      this.lineRecordNotice = null;
      this.emitLineRecordState();
      return;
    }

    // Finish recording
    const pts = this.recordedLinePts.slice();
    const recDist = Math.round(this.recordedLineDistM);
    this.isRecordingLine = false;
    this.recordedLinePts = [];
    this.recordedLineDistM = 0;
    const targetId = this.recordedLineCircuitId ?? circuitId;
    this.recordedLineCircuitId = null;

    if (pts.length < 12) {
      this.showLineNotice(`Zu kurz (${pts.length} Punkte) · mind. 100 m fahren`);
      return;
    }

    this.applyCustomLineToActiveCircuit(pts, true);
    this.savedLineJson = formatCustomLineJson(targetId, pts);
    this.savedLineCount = pts.length;
    this.showLineNotice(`Linie gespeichert (${pts.length} Pkt · ${recDist} m)`, 4500);
  }

  dismissSavedLinePanel(): void {
    this.savedLineJson = null;
    this.savedLineCount = 0;
    this.emitLineRecordState();
  }

  resetCustomLineForActiveCircuit(): void {
    if (!this.isGlbCircuitMode(this.raceMode)) {
      const id = this.track.config.id;
      clearCustomTrackLine(id);
      this.savedLineJson = null;
      this.savedLineCount = 0;
      this.showLineNotice('Standard-Linie wiederhergestellt');
      return;
    }
    const id = this.raceMode;
    clearCustomTrackLine(id);
    this.isRecordingLine = false;
    this.recordedLinePts = [];
    this.recordedLineDistM = 0;
    this.savedLineJson = null;
    this.savedLineCount = 0;

    const world = this.glbCircuitWorlds[id];
    const basePts = GLB_CIRCUIT_CONTROL_POINTS[id];
    const exactStd = isExactGlbCircuitLine(id);
    const snappedPts = exactStd
      ? world
        ? basePts.map((p) => ({
            x: p.x,
            y: Number((world.collider.sampleGroundPure(p.x, p.z, p.y)?.groundY ?? p.y).toFixed(2)),
            z: p.z,
          }))
        : basePts
      : world?.collider.snapPointToRoadAsphalt
        ? snapControlPointsToRoadAsphalt(basePts, world.collider.snapPointToRoadAsphalt)
        : basePts;
    const nextTrack = createGlbCircuitTrack(
      id,
      snappedPts,
      GLB_CIRCUIT_CONFIGS[id].spawnSeed,
      exactStd ? { useExactLine: true } : undefined,
    );
    if (world?.isReady()) {
      nextTrack.measureAsphaltEdges(world.collider.sampleGroundPure, world.collider.isMainRoadAsphalt);
    }
    this.syncSavedIdealLineForTrack(id, nextTrack);
    this.glbCircuitTracks[id] = nextTrack;
    this.rebuildGlbRacingLineMesh(id, nextTrack, world);
    for (const v of this.vehicles) {
      const proj = nextTrack.project(v.x, v.z);
      v.trackHintIndex = proj.sampleIndex;
      v.trackT = proj.t;
      v.lateralOffset = proj.lateralOffset;
    }
    this.notifyTrackChange(nextTrack);
    this.showLineNotice('Standard-Linie wiederhergestellt');
  }

  private getActiveRacingLine(): RacingLineBundle | undefined {
    if (this.isGlbCircuitMode(this.raceMode)) {
      return this.glbCircuitRacingLines[this.raceMode];
    }
    return this.racingLine;
  }

  private ensureGlbCircuitWorld(id: GlbCircuitId): GlbCircuitWorldHandle {
    let existing = this.glbCircuitWorlds[id];
    if (!existing) {
      const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
      let resolveReady!: () => void;
      this.glbCircuitReadyPromises[id] = new Promise<void>((resolve) => {
        resolveReady = resolve;
      });
      if (this.preloadDone) {
        this.showCarLoadToast(`Lade ${GLB_CIRCUIT_CONFIGS[id].name}…`);
      }
      existing = createGlbCircuitWorld(
        id,
        maxAniso,
        () => {
          this.showCarLoadToast(null);
          const world = this.glbCircuitWorlds[id];
          if (world && !this.disposed) {
            const customPts = loadCustomTrackLine(id);
            const exactStd = !customPts && isExactGlbCircuitLine(id);
            const activePts = customPts
              ? customPts
              : exactStd
                ? GLB_CIRCUIT_CONTROL_POINTS[id].map((p) => ({
                    x: p.x,
                    y: Number((world.collider.sampleGroundPure(p.x, p.z, p.y)?.groundY ?? p.y).toFixed(2)),
                    z: p.z,
                  }))
                : snapControlPointsToRoadAsphalt(
                    GLB_CIRCUIT_CONTROL_POINTS[id],
                    world.collider.snapPointToRoadAsphalt,
                  );
            const activeTrack = createGlbCircuitTrack(
              id,
              activePts,
              GLB_CIRCUIT_CONFIGS[id].spawnSeed,
              customPts || exactStd ? { useExactLine: true } : undefined,
            );
            activeTrack.measureAsphaltEdges(world.collider.sampleGroundPure, world.collider.isMainRoadAsphalt);
            this.syncSavedIdealLineForTrack(id, activeTrack);
            this.glbCircuitTracks[id] = activeTrack;
            this.rebuildGlbRacingLineMesh(id, activeTrack, world);
            if (this.raceMode === id) {
              this.rebuildTvCameras();
              this.notifyTrackChange(activeTrack);
              if (this.inputBlocked) {
                this.topDownMapCache.delete(id);
                const map = this.captureTopDownMapForActiveTrack();
                if (map) {
                  this.callbacks.onTopDownMapReady?.(map);
                }
              }
            }
          }
          if (world && !this.disposed) {
            this.initObjectTextures(world.group);
            world.group.visible = this.phase !== 'title' && this.raceMode === id;
            if (this.raceMode === id && this.phase !== 'title') {
              this.syncVenueNightLights();
            }
          }
          if (this.raceMode === id && !this.disposed) {
            // Re-snap EVERY vehicle (player + 3 AI rivals) onto exact GLB triangle elevation & settle spring-dampers!
            const snapTrack = this.getActiveTrack();
            for (const v of this.vehicles) {
              const fallbackTrackY = snapTrack.sampleAt(Number.isFinite(v.trackT) ? v.trackT : 0).y;
              if (world) {
                const g = world.collider.sampleGround(v.x, v.z, fallbackTrackY);
                v.y = clampElevationAboveGround(g.groundY, g.groundY, fallbackTrackY, 0);
              } else {
                v.y = clampElevationAboveGround(v.y, null, fallbackTrackY, 0);
              }
              v.vx = 0;
              v.vz = 0;
              v.vy = 0;
              v.speedMs = 0;
              v.speedKmh = 0;
              v.vLong = 0;
              v.vLat = 0;
              v.yawRate = 0;
              v.roadPitchVel = 0;
              v.roadRollVel = 0;
              v.bodyPitchVel = 0;
              v.bodyRollVel = 0;
              v.wheelGroundY[0] = v.y;
              v.wheelGroundY[1] = v.y;
              v.wheelGroundY[2] = v.y;
              v.wheelGroundY[3] = v.y;
              this.syncPoseSnapshot(v, true);
              const rig = this.carRigs.get(v.id);
              if (rig) syncCarRigToPhysics(rig, v);
            }
            this.cameraInitialized = false;
            this.camBlurInitialized = false;
            if (this.phase === 'title') this.snapTitleCamera();
            else this.snapGameplayCamera();
            this.emitTelemetry(true);
          }
          resolveReady();
        },
        () => {
          this.showCarLoadToast(null);
          resolveReady();
        },
      );
      existing.setTimeOfDay(this.timeOfDay);
      existing.group.visible = this.phase !== 'title' && this.raceMode === id;
      this.glbCircuitWorlds[id] = existing;
      this.scene.add(existing.group);
    }
    return existing;
  }

  private syncWorldVisibility(): void {
    const isGlbCircuit = this.isGlbCircuitMode();
    this.trackWorld.group.visible = !isGlbCircuit;
    this.racingLine.setVisible(!isGlbCircuit && this.racingLineEnabled && !this.photoMode);

    for (const key of GLB_CIRCUIT_ORDER) {
      if (this.raceMode === key) {
        const w = this.ensureGlbCircuitWorld(key);
        w.group.visible = this.phase !== 'title';
        w.setTimeOfDay(this.timeOfDay);
        this.glbCircuitRacingLines[key]?.setVisible(
          this.phase !== 'title' && this.racingLineEnabled && !this.photoMode,
        );
      } else {
        if (this.glbCircuitWorlds[key]) {
          this.glbCircuitWorlds[key]!.group.visible = false;
        }
        this.glbCircuitRacingLines[key]?.setVisible(false);
      }
    }

    // Crisp far plane & lighter atmospheric haze for expansive 1:1 circuit views
    const desiredFar = isGlbCircuit
      ? this.gameSettings.drawDistance
      : Math.max(950, this.gameSettings.drawDistance);
    if (this.camera.far !== desiredFar) {
      this.camera.far = desiredFar;
      this.camera.updateProjectionMatrix();
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      const preset = TIME_OF_DAY_PRESETS[this.timeOfDay];
      this.scene.fog.density = isGlbCircuit ? preset.fogDensity : preset.fogDensity * 1.35;
    }
    this.syncVenueNightLights();
    this.syncBloomEnabled();
    this.applyEffectivePixelRatio();
  }

  private syncVenueNightLights(): void {
    const lightCount = this.venueNightLights.length;
    if (this.phase === 'title') {
      for (let i = 0; i < lightCount; i++) {
        this.venueNightLights[i].intensity = 0;
      }
      return;
    }
    if (this.isGlbCircuitMode()) {
      const world = this.getActiveGlbCircuitWorld();
      const anchors = world && world.isReady() ? world.getNightLightAnchors() : null;
      const poolInt = this.timeOfDay === 'night' ? 9.0 : this.timeOfDay === 'golden' ? 6.5 : 0;
      if (!anchors || anchors.length === 0 || poolInt <= 0 || lightCount === 0) {
        for (let i = 0; i < lightCount; i++) {
          this.venueNightLights[i].intensity = 0;
        }
        return;
      }
      const p = this.getPlayer();
      const refX = p ? p.x : this.camera.position.x;
      const refZ = p ? p.z : this.camera.position.z;
      const pickedIdx = this.venueNightLightPickedIdx;
      const pickedDistSq = this.venueNightLightPickedDistSq;
      for (let k = 0; k < lightCount; k++) {
        pickedIdx[k] = -1;
        pickedDistSq[k] = Infinity;
      }
      for (let j = 0; j < anchors.length; j++) {
        const a = anchors[j];
        const dx = a[0] - refX;
        const dz = a[2] - refZ;
        const dSq = dx * dx + dz * dz;
        if (dSq >= pickedDistSq[lightCount - 1]) continue;
        let insertAt = lightCount - 1;
        while (insertAt > 0 && dSq < pickedDistSq[insertAt - 1]) {
          pickedDistSq[insertAt] = pickedDistSq[insertAt - 1];
          pickedIdx[insertAt] = pickedIdx[insertAt - 1];
          insertAt--;
        }
        pickedDistSq[insertAt] = dSq;
        pickedIdx[insertAt] = j;
      }
      for (let i = 0; i < lightCount; i++) {
        const pl = this.venueNightLights[i];
        const idx = pickedIdx[i];
        if (idx >= 0) {
          const a = anchors[idx];
          pl.color.setHex(0xdce9ff);
          pl.distance = 56;
          pl.decay = 2.0;
          pl.position.set(a[0], a[1], a[2]);
          pl.intensity = poolInt;
        } else {
          pl.intensity = 0;
        }
      }
    } else {
      const anchors = this.trackWorld.getNightLightAnchors();
      const isNight = this.timeOfDay === 'night';
      const isGold = this.timeOfDay === 'golden';
      const isOvercast = this.timeOfDay === 'overcast';
      for (let i = 0; i < this.venueNightLights.length; i++) {
        const pl = this.venueNightLights[i];
        const spec = anchors[i];
        if (spec) {
          pl.color.setHex(spec.color);
          pl.distance = spec.dist;
          pl.decay = 1.5;
          pl.position.set(spec.x, spec.y, spec.z);
          pl.intensity = isNight ? spec.nightInt : isGold ? spec.goldInt : isOvercast ? spec.goldInt * 0.25 : 0;
        } else {
          pl.intensity = 0;
        }
      }
    }
  }

  private syncShowroomLightRig(px: number, py: number, pz: number): void {
    this.sunLight.color.setHex(0xfff6ec);
    this.sunLight.intensity = 2.4;
    this.sunLight.position.set(px + 3.4, py + 7.6, pz + 5.2);
    this.sunLight.target.position.set(px, py + 0.55, pz);
    this.sunLight.target.updateMatrixWorld();

    this.rimLight.color.setHex(0x8bb6ff);
    this.rimLight.intensity = 1.12;
    this.rimLight.position.set(px - 5.5, py + 3.8, pz - 4.8);
    this.rimLight.target.position.set(px, py + 0.55, pz);
    this.rimLight.target.updateMatrixWorld();
  }

  private rebuildGrid(): void {
    this.clearCarRigs();
    this.renderPoses.clear();
    this.effects.clear();
    this.vehicles = [];
    this.trauma = 0;
    this.crashShakeTimer = 0;
    this.crashShakeAmp = 0;
    this.damageDeformCooldown = 0;
    this.engineSmokeAccum = 0;
    this.hitstopTimer = 0;
    this.syncWorldVisibility();

    const isGlbCircuit = this.isGlbCircuitMode();
    const activeTrack = this.getActiveTrack();
    const activeGlbWorld = this.getActiveGlbCircuitWorld();
    const spawnAi =
      this.raceMode === 'race' || (isGlbCircuit && this.gameSettings.glbCircuitAiEnabled);
    const playerSpec = getCarSpecById(this.selectedCarId);
    const aiOpponentCount = spawnAi ? getAiOpponentCount(activeTrack.trackHalfWidth) : 0;
    const totalCars = spawnAi ? aiOpponentCount + 1 : 1;
    const playerSlot = spawnAi ? aiOpponentCount : 0;

    const entries: Array<{ id: string; name: string; isPlayer: boolean; startT: number }> = [];

    if (spawnAi) {
      // Randomly pick distinct eligible rivals (explicitly excluding the 1000 PS hypercar)
      const rivalSpecs = pickRandomAiSpecs(playerSpec.id, aiOpponentCount);
      for (let i = 0; i < rivalSpecs.length; i++) {
        const slot = activeTrack.getGridTransform(i);
        const sampledAiY =
          activeGlbWorld && activeGlbWorld.isReady()
            ? activeGlbWorld.collider.sampleGround(slot.x, slot.z, slot.y).groundY
            : slot.y;
        const aiY = clampElevationAboveGround(sampledAiY, sampledAiY, slot.y, 0);
        const aiSpec = rivalSpecs[i];
        const aiState = createVehicleState(
          `ai-${i}`,
          aiSpec,
          slot.x,
          aiY,
          slot.z,
          slot.headingRad,
          false,
        );
        aiState.trackT = slot.t;
        const cachedAiRig = this.glbRigCache.get(aiSpec.modelKey);
        if (cachedAiRig) {
          cachedAiRig.resetDamage?.();
          cachedAiRig.setQualityRole?.(false, !this.isSoftwareGl);
          cachedAiRig.setPaint?.(CAR_CONFIGS[aiSpec.modelKey].defaultPaintId);
          cachedAiRig.setHeadlights?.(this.timeOfDay, false);
          cachedAiRig.setCockpitView?.(false);
        }
        const rig =
          cachedAiRig ??
          buildProceduralCar(aiSpec, this.textures.contactShadowMap, !this.isSoftwareGl);
        if (rig.contactShadowMat) {
          rig.contactShadowMat.opacity = 0.88 * this.gameSettings.contactShadowIntensity;
        }
        if (!cachedAiRig && this.preloadDone) {
          void this.ensureCarModelLoaded(aiSpec.modelKey);
        }
        syncCarRigToPhysics(rig, aiState);
        this.syncPoseSnapshot(aiState, true);
        rig.root.visible = this.isVehicleRigVisible(aiState.id);
        this.scene.add(rig.root);
        this.carRigs.set(aiState.id, rig);
        this.vehicles.push(aiState);
        entries.push({ id: aiState.id, name: AI_PROFILES_BY_CAR[aiSpec.modelKey].name, isPlayer: false, startT: slot.t });
      }
    }

    // Spawn player car on exact grid slot (snapped to GLB surface height when ready)
    const pSlot = activeTrack.getGridTransform(playerSlot);
    const sampledPlayerY =
      activeGlbWorld && activeGlbWorld.isReady()
        ? activeGlbWorld.collider.sampleGround(pSlot.x, pSlot.z, pSlot.y).groundY
        : pSlot.y;
    const playerY = clampElevationAboveGround(sampledPlayerY, sampledPlayerY, pSlot.y, 0);
    const playerState = createVehicleState(
      'player',
      playerSpec,
      pSlot.x,
      playerY,
      pSlot.z,
      pSlot.headingRad,
      true,
    );
    playerState.trackT = pSlot.t;
    const cachedPlayerRig = this.glbRigCache.get(playerSpec.modelKey);
    if (cachedPlayerRig) {
      cachedPlayerRig.resetDamage?.();
      cachedPlayerRig.setQualityRole?.(true, !this.isSoftwareGl);
      cachedPlayerRig.setPaint?.(this.playerPaintId);
      cachedPlayerRig.setHeadlights?.(this.timeOfDay, true);
      cachedPlayerRig.setCockpitView?.(this.cameraMode === 'cockpit' || this.cameraMode === 'dash');
      cachedPlayerRig.setDashView?.(this.cameraMode === 'dash');
    }
    const playerRig =
      cachedPlayerRig ??
      buildProceduralCar(playerSpec, this.textures.contactShadowMap, !this.isSoftwareGl);
    if (playerRig.contactShadowMat) {
      playerRig.contactShadowMat.opacity = 0.88 * this.gameSettings.contactShadowIntensity;
    }
    if (!cachedPlayerRig && this.preloadDone) {
      void this.ensureCarModelLoaded(playerSpec.modelKey);
    }
    syncCarRigToPhysics(playerRig, playerState);
    this.syncPoseSnapshot(playerState, true);
    playerRig.root.visible = this.isVehicleRigVisible(playerState.id);
    this.scene.add(playerRig.root);
    this.carRigs.set(playerState.id, playerRig);
    this.vehicles.push(playerState);
    entries.push({ id: playerState.id, name: 'Du', isPlayer: true, startT: pSlot.t });

    this.session = createRaceSession(this.raceMode, entries, totalCars > 1 ? 3 : 99);
    this.ghostRecorder.reset();
    this.aiRefLapRecorder.reset();
    this.refreshActiveAiReferenceLaps();
    this.ghostMesh.setVisible(false);
    this.clearAiAudioSlots();
    this.audio.resetAiVoices();
    this.rebuildTvCameras();
    this.tvCamCutLock = 0;
    this.cameraInitialized = false;
    this.smoothedSlipBlend = 0;
    this.chaseLongOffsetM = 0;
    this.chaseLatLagM = 0;
    this.resetHelmetCamState();
    this.physicsAccumulator = 0;
    this.prevPlayerGear = playerState.gear;
    const pPose = this.renderPoses.get(playerState.id);
    if (pPose) {
      this.syncPlayerHeadlights(pPose.renderPos, pPose.renderYaw, pPose.renderRoadPitch);
    }
    this.syncHeadlightBeamStyle();
    this.syncAiHeadlightPoses();
    this.applyEnvironmentAndBackground();
    this.emitTelemetry();
  }

  private getPlayer(): VehicleState {
    return this.vehicles[this.vehicles.length - 1];
  }

  private applyEnvironmentAndBackground(): void {
    const preset = TIME_OF_DAY_PRESETS[this.timeOfDay];
    if (this.phase === 'title') {
      const showStudioCar = this.titleMenuStep === 'car';
      // Dramatic pure-black studio showroom mode (car hidden during Step 1 track outline selection)
      this.showroomGroup.visible = showStudioCar;
      this.skyDome.mesh.visible = false;
      this.trackWorld.group.visible = false;
      this.racingLine.setVisible(false);
      for (const key of GLB_CIRCUIT_ORDER) {
        const w = this.glbCircuitWorlds[key];
        if (w) w.group.visible = false;
        this.glbCircuitRacingLines[key]?.setVisible(false);
      }
      this.effects.group.visible = false;
      this.ghostMesh.setVisible(false);
      this.syncHeadlightBeamStyle();

      this.carRigs.forEach((rig, id) => {
        rig.root.visible = showStudioCar && id === 'player';
      });

      const p = this.getPlayer();
      if (p) {
        this.showroomGroup.position.set(p.x, p.y, p.z);
        this.showroomGroup.rotation.y = p.heading;
      }

      this.scene.background = new THREE.Color(0x030406);
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.setHex(0x030406);
        this.scene.fog.density = 0.042;
      }
      this.scene.environment = this.studioEnvTarget.texture;
      this.scene.environmentIntensity = 0.92;
      this.hemiLight.color.setHex(0xdce6f5);
      this.hemiLight.groundColor.setHex(0x181c24);
      this.hemiLight.intensity = showStudioCar ? 0.56 : 0.36;
      if (showStudioCar && p) {
        this.syncShowroomLightRig(p.x, p.y, p.z);
      } else {
        this.sunLight.intensity = 0.0;
        this.rimLight.intensity = 0.0;
      }
      this.syncVenueNightLights();
      this.renderer.toneMappingExposure = 1.08;
      if (this.bloomPass) {
        this.bloomPass.enabled = false;
      }
      if (this.radialBlurPass) {
        this.radialBlurPass.enabled = false;
      }
      return;
    }

    // Active gameplay / paused / gameover environment
    this.showroomGroup.visible = false;
    this.effects.group.visible = true;
    this.carRigs.forEach((rig) => {
      rig.root.visible = true;
    });
    this.syncWorldVisibility();

    if (this.timeOfDay === 'afternoon' && this.dayHdri) {
      this.scene.environment = this.dayHdri.envTarget.texture;
      this.scene.background = this.dayHdri.skyTexture;
      this.skyDome.mesh.visible = false;
    } else {
      this.scene.environment = this.envRenderTarget.texture;
      this.scene.background = new THREE.Color(preset.backgroundColor);
      this.skyDome.mesh.visible = true;
    }

    this.scene.environmentIntensity = preset.envIntensity;
    this.sunLight.color.setHex(preset.sunColor);
    this.sunLight.intensity = preset.sunIntensity;
    this.hemiLight.color.setHex(preset.hemiSky);
    this.hemiLight.groundColor.setHex(preset.hemiGround);
    this.hemiLight.intensity = preset.hemiIntensity;
    this.rimLight.color.setHex(preset.rimColor);
    this.rimLight.intensity = preset.rimIntensity;
    this.rimLight.target.position.set(0, 0, 0);
    this.rimLight.target.updateMatrixWorld();
    if (this.timeOfDay === 'night') {
      // Align cool silvery-blue silhouette rim light with the moon direction
      this.rimLight.position.set(-68, 42, 54);
    } else {
      this.rimLight.position.set(-70, 28, -55);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(preset.fogColor);
      this.scene.fog.density = this.isGlbCircuitMode() ? preset.fogDensity : preset.fogDensity * 1.35;
    }
    this.renderer.toneMappingExposure = preset.exposure;
    this.syncHeadlightBeamStyle();
    this.syncBloomEnabled();
  }

  private setPhase(next: GamePhase): void {
    this.phase = next;
    document.body.dataset.state = next;
    const isPlaying = next === 'playing';
    this.audio.setActive(isPlaying);
    if (!isPlaying) {
      this.clearAiAudioSlots();
      this.audio.resetAiVoices();
    }
    this.applyEnvironmentAndBackground();
    this.syncCameraModeState();
    this.callbacks.onPhaseChange(next);
  }

  // --- Public API for React Game Shell ---

  selectTrack(trackId: TrackId): void {
    if (this.selectedTrackId === trackId) return;
    this.selectedTrackId = trackId;
    this.track = new RaceTrack(360, trackId);
    this.syncSavedIdealLineForTrack(trackId, this.track);

    this.scene.remove(this.trackWorld.group);
    this.trackWorld.dispose();
    this.trackWorld = buildTrackWorld(this.track, this.textures, !this.isSoftwareGl);
    this.trackWorld.setTimeOfDay(this.timeOfDay);
    this.scene.add(this.trackWorld.group);

    this.scene.remove(this.racingLine.mesh);
    this.racingLine.dispose();
    this.racingLine = createRacingLine(this.track);
    this.racingLine.setVisible(this.racingLineEnabled);
    this.scene.add(this.racingLine.mesh);

    this.rebuildTvCameras();
    this.clearAiAudioSlots();
    this.audio.resetAiVoices();
    this.ghostRecording = loadGhostRecording(trackId);
    this.ghostRecorder.reset();
    this.ghostMesh.setVisible(false);

    this.storedBestLap = loadBestLapRecord(trackId);

    this.rebuildGrid();
    if (this.glbRigCache.size >= 4) {
      this.warmUpShaders();
    }
    if (this.phase === 'title') {
      this.snapTitleCamera();
    } else {
      this.snapGameplayCamera();
    }
    this.notifyTrackChange(this.track);
  }

  private getEffectivePixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    // Fixed crisp pixelRatio scaled by user setting — capped to cut Retina fill-rate overhead
    const base =
      this.performanceMode === 'fps60'
        ? Math.min(window.devicePixelRatio, 1.25)
        : Math.min(window.devicePixelRatio, 1.75);
    return Math.max(0.75, Math.min(2, base * this.gameSettings.resolutionScale));
  }

  private applyEffectivePixelRatio(): void {
    const dpr = this.getEffectivePixelRatio();
    if (Math.abs(dpr - this.appliedPixelRatio) < 0.001) return;
    this.appliedPixelRatio = dpr;
    this.renderer.setPixelRatio(dpr);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
    }
  }

  private syncBloomEnabled(): void {
    if (!this.bloomPass) return;
    if (this.gameSettings.bloomMode === 'off') {
      this.bloomPass.enabled = false;
      return;
    }
    // Skip 11 fullscreen Gaussian blur passes in bright daylight and golden hour during fps60 mode
    if (
      this.performanceMode === 'fps60' &&
      this.gameSettings.bloomMode === 'subtle' &&
      (this.timeOfDay === 'afternoon' ||
        this.timeOfDay === 'overcast' ||
        this.timeOfDay === 'golden')
    ) {
      this.bloomPass.enabled = false;
      return;
    }
    const preset = TIME_OF_DAY_PRESETS[this.timeOfDay];
    if (this.photoMode) {
      // Photo Mode: raise bloom threshold & dampen strength so headlights/asphalt/clearcoat never halo or wash out
      if (this.timeOfDay === 'night') {
        const photoMult = this.gameSettings.bloomMode === 'strong' ? 0.72 : 0.55;
        this.bloomPass.strength = preset.bloomStrength * photoMult;
        this.bloomPass.threshold = Math.max(preset.bloomThreshold + 0.45, 2.50);
      } else {
        const photoMult = this.gameSettings.bloomMode === 'strong' ? 0.85 : 0.65;
        this.bloomPass.strength = preset.bloomStrength * photoMult;
        this.bloomPass.threshold = Math.max(preset.bloomThreshold + 0.65, 2.35);
      }
    } else {
      const mult = this.gameSettings.bloomMode === 'strong' ? 1.35 : 1.0;
      this.bloomPass.strength = preset.bloomStrength * mult;
      this.bloomPass.threshold = preset.bloomThreshold;
    }
    this.bloomPass.enabled = true;
  }

  applyGameSettings(next: GameSettings): void {
    const prev = this.gameSettings;
    this.gameSettings = { ...next };

    // 1. Performance mode & shadow quality
    this.performanceMode = next.performanceMode;
    if (!this.isSoftwareGl) {
      const cast = next.shadowQuality !== 'off';
      this.sunLight.castShadow = cast;
      if (cast) {
        const res =
          this.performanceMode === 'ultra' && next.shadowQuality === 'high' ? 2048 : 1536;
        const d = res === 2048 ? 40 : 28;
        if (this.sunLight.shadow.mapSize.width !== res || this.sunLight.shadow.camera.right !== d) {
          this.sunLight.shadow.mapSize.set(res, res);
          this.sunLight.shadow.camera.left = -d;
          this.sunLight.shadow.camera.right = d;
          this.sunLight.shadow.camera.top = d;
          this.sunLight.shadow.camera.bottom = -d;
          this.sunLight.shadow.camera.updateProjectionMatrix();
          if (this.sunLight.shadow.map) {
            this.sunLight.shadow.map.dispose();
            this.sunLight.shadow.map = null;
          }
        }
      }
    }

    // 2. Contact shadow opacity across all active & cached rigs
    const shOp = 0.88 * next.contactShadowIntensity;
    this.carRigs.forEach((rig) => {
      if (rig.contactShadowMat) rig.contactShadowMat.opacity = shOp;
    });
    this.glbRigCache.forEach((rig) => {
      if (rig.contactShadowMat) rig.contactShadowMat.opacity = shOp;
    });

    // 3. Resolution scale, bloom, draw distance
    this.applyEffectivePixelRatio();
    this.syncBloomEnabled();
    const desiredFar = this.isGlbCircuitMode() ? next.drawDistance : Math.max(950, next.drawDistance);
    if (this.camera.far !== desiredFar) {
      this.camera.far = desiredFar;
      this.camera.updateProjectionMatrix();
    }

    // 4. Motion blur
    this.setMotionBlurEnabled(next.motionBlurIntensity > 0.001);

    // 5. Camera perspective
    if (next.cameraMode !== 'tv' && next.cameraMode !== this.cameraMode) {
      this.cameraMode = next.cameraMode;
      this.syncCameraModeState();
      this.callbacks.onCameraModeChange(this.cameraMode);
    }

    // 6. Driving parameters & AI difficulty
    this.aiDifficulty = next.aiDifficulty;
    this.assists = {
      ...this.assists,
      transmission: next.transmission,
      steerSensitivity: next.steerSensitivity,
      brakePowerScale: next.brakePower,
    };

    // 7. Audio & Racing line
    this.audio.setMasterVolume(next.masterVolume);
    this.racingLineEnabled = next.racingLineEnabled;
    this.getActiveRacingLine()?.setVisible(next.racingLineEnabled && !this.photoMode);

    // 8. Rebuild grid immediately when toggling AI rivals on 1:1 circuits
    if (prev.glbCircuitAiEnabled !== next.glbCircuitAiEnabled && this.isGlbCircuitMode()) {
      if (this.phase === 'playing') {
        this.startCountdownRemaining = 0;
        this.startLightsLit = 0;
        this.startGoFlashTimer = 0;
      }
      this.rebuildGrid();
      if (this.phase === 'title') this.snapTitleCamera();
      else this.snapGameplayCamera();
    }
  }

  setPerformanceMode(mode: PerformanceMode): void {
    if (this.performanceMode === mode) return;
    this.performanceMode = mode;
    this.syncBloomEnabled();
    const res = mode === 'fps60' ? 1536 : 2048;
    const d = mode === 'fps60' ? 28 : 40;
    this.sunLight.shadow.mapSize.set(res, res);
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.updateProjectionMatrix();
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
    this.applyEffectivePixelRatio();
  }

  getPerformanceMode(): PerformanceMode {
    return this.performanceMode;
  }

  private sampleCameraGroundY(x: number, z: number, refY: number, hintIndex?: number): number | null {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    const safeRefY = Number.isFinite(refY) ? refY : 0;
    const activeGlbWorld = this.getActiveGlbCircuitWorld();
    if (activeGlbWorld && activeGlbWorld.isReady()) {
      const hit = activeGlbWorld.collider.sampleGroundPure(x, z, safeRefY);
      return hit && Number.isFinite(hit.groundY) ? hit.groundY : null;
    }
    const proj = this.getActiveTrack().project(x, z, hintIndex);
    return Number.isFinite(proj.groundY) ? proj.groundY : null;
  }

  private enforceCameraSafety(minClearance: number, fallbackTrackY: number, hintIndex?: number): void {
    const safeFallbackY = sanitizeFiniteNumber(fallbackTrackY, 0);
    // Sanitize look-at target first so camera never aims at NaN/Infinity
    const p = this.getPlayer();
    const fallbackX = sanitizeFiniteNumber(p?.x, 0);
    const fallbackZ = sanitizeFiniteNumber(p?.z, 0);
    this._camTarget.x = sanitizeFiniteNumber(this._camTarget.x, fallbackX);
    this._camTarget.y = clampElevationAboveGround(this._camTarget.y, null, safeFallbackY, 0.25, 4.0);
    this._camTarget.z = sanitizeFiniteNumber(this._camTarget.z, fallbackZ);

    // Sanitize camera position and clamp Y safely above terrain / road raycast height
    this._camPos.x = sanitizeFiniteNumber(this._camPos.x, this._camTarget.x);
    this._camPos.z = sanitizeFiniteNumber(this._camPos.z, this._camTarget.z);
    const groundY = this.sampleCameraGroundY(this._camPos.x, this._camPos.z, safeFallbackY, hintIndex);
    this._camPos.y = clampElevationAboveGround(this._camPos.y, groundY, safeFallbackY, minClearance);
  }

  private rebuildTvCameras(): void {
    const activeTrack = this.getActiveTrack();
    const activeGlbWorld = this.getActiveGlbCircuitWorld();
    const sampleGroundY =
      activeGlbWorld && activeGlbWorld.isReady()
        ? (x: number, z: number, refY: number) =>
            activeGlbWorld.collider.sampleGroundPure(x, z, refY)?.groundY ?? null
        : (x: number, z: number) => activeTrack.project(x, z).groundY;
    this.tvCameras = buildTvCameraStations(activeTrack, sampleGroundY, 10);
    this.activeTvCamIdx = 0;
  }

  setRacingLineEnabled(enabled: boolean): void {
    this.racingLineEnabled = enabled;
    this.getActiveRacingLine()?.setVisible(enabled && !this.photoMode);
  }

  isRacingLineEnabled(): boolean {
    return this.racingLineEnabled;
  }

  setPhotoMode(active: boolean): void {
    this.photoMode = active;
    if (active) {
      const p = this.getPlayer();
      const pPose = this.renderPoses.get(p.id);
      const yaw = pPose ? pPose.renderYaw : p.heading;
      this.photoYaw = yaw + Math.PI - 0.62;
      this.photoPitch = 0.22;
      this.photoDist = 6.0;
      this.photoFov = 42;
      this.camera.fov = this.photoFov;
      this.camera.updateProjectionMatrix();
      if (this.radialBlurPass) {
        this.radialBlurPass.uniforms.uStrength.value = 0;
        this.radialBlurPass.uniforms.uCamBlurVel.value.set(0, 0);
        // Keep GT7 color grading, calibrated night exposure & vignette active in Photo Mode
        this.radialBlurPass.uniforms.uGradeEnabled.value = 1.0;
        this.radialBlurPass.enabled = true;
      }
      this.racingLine.setVisible(false);
      for (const key of GLB_CIRCUIT_ORDER) {
        this.glbCircuitRacingLines[key]?.setVisible(false);
      }
      this.syncBloomEnabled();
    } else {
      this.getActiveRacingLine()?.setVisible(this.racingLineEnabled);
      this.cameraInitialized = false;
      this.syncBloomEnabled();
    }
  }

  orbitPhotoCamera(dYaw: number, dPitch: number, dDist: number): void {
    this.photoYaw += dYaw;
    this.photoPitch = Math.max(0.04, Math.min(1.05, this.photoPitch + dPitch));
    this.photoDist = Math.max(3.0, Math.min(12.0, this.photoDist + dDist));
  }

  setPhotoDistance(dist: number): void {
    this.photoDist = Math.max(3.0, Math.min(12.0, dist));
  }

  setPhotoFov(fov: number): void {
    this.photoFov = Math.max(24, Math.min(75, fov));
    if (this.photoMode && Math.abs(this.camera.fov - this.photoFov) > 0.05) {
      this.camera.fov = this.photoFov;
      this.camera.updateProjectionMatrix();
    }
  }

  captureScreenshot(): string | null {
    try {
      this.skyDome.mesh.position.copy(this.camera.position);
      this.renderer.info.reset();
      if (this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
      return this.renderer.domElement.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  private refreshActiveAiReferenceLaps(): void {
    const trackKey = this.getBestLapTrackKey();
    this.aiRefLapBySpec.clear();
    this.activeAiRefLap = loadBestAiReferenceLapForTrack(trackKey, this.selectedCarId);
    this.callbacks.onAiReferenceLapChange?.(summarizeAiReferenceLap(this.activeAiRefLap));
  }

  private getAiReferenceLapForCar(carSpecId: string): AiReferenceLap | null {
    if (this.aiRefLapBySpec.has(carSpecId)) {
      return this.aiRefLapBySpec.get(carSpecId) ?? null;
    }
    const lap = loadBestAiReferenceLapForTrack(this.getBestLapTrackKey(), carSpecId);
    this.aiRefLapBySpec.set(carSpecId, lap);
    return lap;
  }

  getAiReferenceLapSummary(): AiReferenceLapSummary | null {
    return summarizeAiReferenceLap(this.activeAiRefLap);
  }

  exportAiReferenceLapJson(): string | null {
    return this.activeAiRefLap ? exportAiReferenceLapToJson(this.activeAiRefLap) : null;
  }

  importAiReferenceLapJson(rawJson: string): AiReferenceLapSummary | null {
    const parsed = importAiReferenceLapFromJson(rawJson);
    if (!parsed) return null;
    saveAiReferenceLap(parsed);
    this.refreshActiveAiReferenceLaps();
    return summarizeAiReferenceLap(parsed);
  }

  deleteActiveAiReferenceLap(): void {
    deleteAiReferenceLap(this.getBestLapTrackKey());
    this.refreshActiveAiReferenceLaps();
  }

  setAiDifficulty(difficulty: AiDifficulty): void {
    this.aiDifficulty = difficulty;
  }

  getAiDifficulty(): AiDifficulty {
    return this.aiDifficulty;
  }

  private swapTitleShowroomCar(nextSpec: CarSpec): void {
    const player = this.vehicles.find((v) => v.isPlayer);
    if (!player) {
      this.rebuildGrid();
      return;
    }
    player.spec = nextSpec;
    player.rpm = nextSpec.idleRpm;
    player.gear = 1;
    player.damage = 0;

    const cachedRig = this.glbRigCache.get(nextSpec.modelKey);
    if (cachedRig) {
      cachedRig.resetDamage?.();
      cachedRig.setQualityRole?.(true, !this.isSoftwareGl);
      cachedRig.setPaint?.(this.playerPaintId);
      cachedRig.setHeadlights?.(this.timeOfDay, true);
      cachedRig.setCockpitView?.(false);
      cachedRig.setDashView?.(false);
    }
    const nextRig =
      cachedRig ??
      buildProceduralCar(nextSpec, this.textures.contactShadowMap, !this.isSoftwareGl);
    if (nextRig.contactShadowMat) {
      nextRig.contactShadowMat.opacity = 0.88 * this.gameSettings.contactShadowIntensity;
    }

    this.swapLiveCarRig(player.id, nextRig);
    this.syncPoseSnapshot(player, true);
    this.showroomGroup.position.set(player.x, player.y, player.z);
    this.showroomGroup.rotation.y = player.heading;
    if (this.titleMenuStep === 'car') {
      this.syncShowroomLightRig(player.x, player.y, player.z);
    }
    this.showroomGroup.visible = this.titleMenuStep === 'car';
    nextRig.root.visible = this.titleMenuStep === 'car';
    if (!cachedRig) {
      void this.ensureCarModelLoaded(nextSpec.modelKey);
    }
  }

  selectCar(carId: string): void {
    if (this.selectedCarId === carId) return;
    this.selectedCarId = carId;
    const nextSpec = getCarSpecById(carId);
    this.playerPaintId = CAR_CONFIGS[nextSpec.modelKey].defaultPaintId;
    this.callbacks.onPlayerPaintChange?.(this.playerPaintId);
    this.refreshActiveAiReferenceLaps();
    if (this.phase === 'title') {
      this.swapTitleShowroomCar(nextSpec);
      this.syncHeadlightBeamStyle();
      this.snapTitleCamera();
      return;
    }
    this.rebuildGrid();
    if (!this.glbRigCache.has(nextSpec.modelKey)) {
      void this.ensureCarModelLoaded(nextSpec.modelKey);
    }
  }

  setPlayerPaint(paintId: PlayerPaintId): void {
    this.playerPaintId = paintId;
    this.pendingPaintId = paintId;
    if (this.paintApplyRafId !== 0) return;
    this.paintApplyRafId = requestAnimationFrame(() => {
      this.paintApplyRafId = 0;
      const nextPaint = this.pendingPaintId;
      this.pendingPaintId = null;
      if (!nextPaint || this.disposed) return;
      const playerModelKey = getCarSpecById(this.selectedCarId).modelKey;
      const cachedRig = this.glbRigCache.get(playerModelKey);
      cachedRig?.setPaint?.(nextPaint);
      const player = this.vehicles.find((v) => v.isPlayer);
      if (player) {
        const activeRig = this.carRigs.get(player.id);
        // Avoid redundant second setPaint call when active player rig IS the cached GLB rig
        if (activeRig && activeRig !== cachedRig) {
          activeRig.setPaint?.(nextPaint);
        }
      }
    });
  }

  setTitleMenuStep(step: 'track' | 'car'): void {
    if (step === 'car' && this.isGlbCircuitMode(this.raceMode) && GLB_CIRCUIT_CONFIGS[this.raceMode].comingSoon) {
      return;
    }
    if (this.titleMenuStep === step) return;
    this.titleMenuStep = step;
    if (this.phase === 'title') {
      if (step === 'car' && this.isGlbCircuitMode(this.raceMode)) {
        this.ensureGlbCircuitWorld(this.raceMode);
      }
      this.applyEnvironmentAndBackground();
      if (step === 'car') {
        this.snapTitleCamera();
      }
    }
  }

  orbitTitleCamera(dYaw: number, dPitch: number, dDist: number): void {
    this.titleTargetYaw += dYaw;
    this.titleTargetPitch = Math.max(0.06, Math.min(0.85, this.titleTargetPitch + dPitch));
    this.titleTargetDist = Math.max(3.9, Math.min(8.2, this.titleTargetDist + dDist));
    this.titleLastUserOrbitMs = performance.now();
  }

  setRaceMode(mode: RaceMode): void {
    if (this.raceMode === mode) return;
    this.raceMode = mode;
    this.isRecordingLine = false;
    this.recordedLinePts = [];
    this.recordedLineDistM = 0;
    this.savedLineJson = null;
    this.savedLineCount = 0;
    this.storedBestLap = loadBestLapRecord(this.getBestLapTrackKey());
    this.aiRefLapRecorder.reset();
    this.refreshActiveAiReferenceLaps();
    this.emitLineRecordState();
    this.clearAiAudioSlots();
    this.audio.resetAiVoices();
    this.rebuildTvCameras();
    this.notifyTrackChange(this.getActiveTrack());
    if (this.phase === 'title') {
      // Defer heavy GLB circuit download/parse until user confirms track or starts race
      return;
    }
    if (this.isGlbCircuitMode(mode)) {
      this.ensureGlbCircuitWorld(mode);
    }
    this.rebuildGrid();
  }

  updateAssists(partial: Partial<DrivingAssists>): void {
    this.assists = { ...this.assists, ...partial };
  }

  startRace(skipCountdown = false): void {
    if (this.isGlbCircuitMode(this.raceMode) && GLB_CIRCUIT_CONFIGS[this.raceMode].comingSoon) {
      return;
    }
    this.audio.unlock();
    this.heldKeys.clear();
    this.pendingShiftUp = false;
    this.pendingShiftDown = false;
    this.physicsAccumulator = 0;
    // Flip phase first so rebuildGrid -> syncWorldVisibility sets exact gameplay visibility in ONE pass
    this.phase = 'playing';
    document.body.dataset.state = 'playing';
    this.audio.setActive(true);
    this.rebuildGrid();
    this.notifyTrackChange(this.getActiveTrack());
    this.applyEnvironmentAndBackground();
    this.syncCameraModeState();
    this.callbacks.onPhaseChange('playing');
    this.snapGameplayCamera();

    // Only compile if a circuit was somehow not warmed up during Boot Loading Screen
    if (this.isGlbCircuitMode(this.raceMode) && !this.isSoftwareGl) {
      const world = this.glbCircuitWorlds[this.raceMode];
      if (world && world.isReady() && !this.compiledCircuitIds.has(this.raceMode)) {
        this.renderer.compile(this.scene, this.camera);
        this.compiledCircuitIds.add(this.raceMode);
      }
    }

    this.emitTelemetry(true);

    if (skipCountdown) {
      this.startCountdownRemaining = 0;
      this.startLightsLit = 0;
      this.startGoFlashTimer = 0;
      this.callbacks.onStartLightsChange?.({ active: false, redLights: 0, goFlash: false });
      this.audio.playLapChime(false);
    } else {
      this.startCountdownRemaining = 3.75;
      this.startLightsLit = 0;
      this.startGoFlashTimer = 0;
      this.callbacks.onStartLightsChange?.({ active: true, redLights: 0, goFlash: false });
    }
  }

  pauseRace(): void {
    if (this.phase !== 'playing') return;
    this.heldKeys.clear();
    this.lookBackButtonHeld = false;
    this.resetCameraOrbit(true);
    this.camBlurInitialized = false;
    this.smoothedCamBlurX = 0;
    this.smoothedCamBlurY = 0;
    this.prevCamMouseAngSpeed = 0;
    this.setPhase('paused');
  }

  resumeRace(): void {
    if (this.phase !== 'paused') return;
    this.audio.unlock();
    this.heldKeys.clear();
    if (this.photoMode) {
      this.setPhotoMode(false);
    }
    this.physicsAccumulator = 0;
    this.lastTimestamp = performance.now();
    this.setPhase('playing');
  }

  returnToTitle(): void {
    this.heldKeys.clear();
    this.lookBackButtonHeld = false;
    this.resetCameraOrbit(true);
    this.camBlurInitialized = false;
    this.smoothedCamBlurX = 0;
    this.smoothedCamBlurY = 0;
    if (this.photoMode) {
      this.setPhotoMode(false);
    }
    this.startCountdownRemaining = 0;
    this.startLightsLit = 0;
    this.startGoFlashTimer = 0;
    this.isRecordingLine = false;
    this.recordedLinePts = [];
    this.recordedLineDistM = 0;
    this.savedLineJson = null;
    this.savedLineCount = 0;
    this.emitLineRecordState();
    this.callbacks.onStartLightsChange?.({ active: false, redLights: 0, goFlash: false });
    this.rebuildGrid();
    this.setPhase('title');
    this.snapTitleCamera();
  }

  repairPlayerCar(): void {
    const p = this.vehicles.find((v) => v.isPlayer);
    if (p) {
      resetVehicleDamage(p);
      this.carRigs.get(p.id)?.resetDamage?.();
      this.glbRigCache.get(p.spec.modelKey)?.resetDamage?.();
    }
    this.crashShakeTimer = 0;
    this.crashShakeAmp = 0;
    this.engineSmokeAccum = 0;
  }

  resetCarToTrack(): void {
    if (this.phase !== 'playing') return;
    this.aiRefLapRecorder.invalidateLap();
    const p = this.getPlayer();
    this.repairPlayerCar();
    const activeGlbCircuit = this.getActiveGlbCircuitWorld();
    const activeTrack = this.getActiveTrack();
    const s = activeTrack.sampleAt(p.trackT);
    p.x = s.x;
    p.z = s.z;
    p.y =
      activeGlbCircuit && activeGlbCircuit.isReady()
        ? activeGlbCircuit.collider.sampleGround(s.x, s.z, s.y).groundY
        : s.y;
    p.heading = Math.atan2(s.tx, s.tz);
    p.vx = 0;
    p.vz = 0;
    p.vy = 0;
    p.yawRate = 0;
    p.gear = 1;
    p.rpm = p.spec.idleRpm;
    p.bodyPitchRad = 0;
    p.bodyPitchVel = 0;
    p.bodyRollRad = 0;
    p.bodyRollVel = 0;
    p.bodyHeaveM = 0;
    p.roadPitchRad = 0;
    p.roadPitchVel = 0;
    p.roadRollRad = 0;
    p.roadRollVel = 0;
    p.wheelGroundY[0] = p.y;
    p.wheelGroundY[1] = p.y;
    p.wheelGroundY[2] = p.y;
    p.wheelGroundY[3] = p.y;
    this.syncPoseSnapshot(p, true);
    this.physicsAccumulator = 0;
    this.smoothedSlipBlend = 0;
    this.resetHelmetCamState();
    this.cameraInitialized = false;
  }

  private resetHelmetCamState(): void {
    this.cockpitHeadLongM = 0;
    this.cockpitHeadPitchRad = 0;
    this.cockpitLookApexRad = 0;
    this.cockpitHeadRollRad = 0;
    this.cockpitCurbHeaveM = 0;
    this.cockpitCurbHeaveVel = 0;
    this.cockpitCurbPhase = 0;
    this.smoothedStableRoadPitch = 0;
  }

  private syncCameraModeState(): void {
    const isInterior =
      this.phase !== 'gameover' &&
      this.phase !== 'title' &&
      (this.cameraMode === 'cockpit' || this.cameraMode === 'dash');
    const isDash = isInterior && this.cameraMode === 'dash';
    const targetNear = isInterior ? 0.05 : 0.18;
    if (Math.abs(this.camera.near - targetNear) > 0.001) {
      this.camera.near = targetNear;
      this.camera.updateProjectionMatrix();
    }
    const p = this.getPlayer();
    if (p) {
      const rig = this.carRigs.get(p.id);
      rig?.setCockpitView?.(isInterior);
      rig?.setDashView?.(isDash);
    }
    this.audio.setCameraMode(this.cameraMode);
  }

  cycleCameraMode(): void {
    const order: CameraMode[] = ['chase', 'cockpit', 'dash', 'hood', 'bumper'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    this.resetCameraOrbit(true);
    this.resetHelmetCamState();
    this.camBlurInitialized = false;
    this.smoothedCamBlurX = 0;
    this.smoothedCamBlurY = 0;
    this.cameraInitialized = false;
    this.syncCameraModeState();
    this.callbacks.onCameraModeChange(this.cameraMode);
  }

  setTimeOfDay(mode: TimeOfDayMode): void {
    if (this.timeOfDay === mode) return;
    this.timeOfDay = mode;
    const preset = TIME_OF_DAY_PRESETS[mode];
    this.currentSunDir.copy(preset.sunDir);

    this.sunLight.color.setHex(preset.sunColor);
    this.sunLight.intensity = preset.sunIntensity;
    this.hemiLight.color.setHex(preset.hemiSky);
    this.hemiLight.groundColor.setHex(preset.hemiGround);
    this.hemiLight.intensity = preset.hemiIntensity;
    this.rimLight.color.setHex(preset.rimColor);
    this.rimLight.intensity = preset.rimIntensity;
    if (this.timeOfDay === 'night') {
      // Align cool silvery-blue silhouette rim light with the moon direction
      this.rimLight.position.set(-68, 42, 54);
    } else {
      this.rimLight.position.set(-70, 28, -55);
    }

    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.setHex(preset.backgroundColor);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(preset.fogColor);
      this.scene.fog.density = this.isGlbCircuitMode() ? preset.fogDensity : preset.fogDensity * 1.35;
    }

    this.renderer.toneMappingExposure = preset.exposure;
    this.scene.environmentIntensity = preset.envIntensity;
    this.syncBloomEnabled();

    this.syncHeadlightBeamStyle();

    updateSkyMode(this.skyDome.material, mode);
    this.trackWorld.setTimeOfDay(mode);
    for (const key of GLB_CIRCUIT_ORDER) {
      this.glbCircuitWorlds[key]?.setTimeOfDay(mode);
    }
    this.effects.setTimeOfDay(mode);
    for (const v of this.vehicles) {
      this.carRigs.get(v.id)?.setHeadlights?.(mode, v.isPlayer);
    }

    // Reuse pre-baked PMREM environment maps (zero GPU stall on Time-of-Day switches!)
    let nextEnv = this.envRenderTargets.get(mode);
    if (!nextEnv) {
      nextEnv = bakeSkyEnvironment(this.renderer, mode);
      this.envRenderTargets.set(mode, nextEnv);
    }
    this.envRenderTarget = nextEnv;
    this.syncVenueNightLights();
    this.applyEnvironmentAndBackground();

    const p = this.getPlayer();
    if (p) {
      const pPose = this.renderPoses.get(p.id);
      if (pPose) {
        this.updateSunFollow(pPose.renderPos, pPose.renderYaw);
        this.syncPlayerHeadlights(pPose.renderPos, pPose.renderYaw, pPose.renderRoadPitch);
      }
    }
    this.syncAiHeadlightPoses();
    this.callbacks.onTimeOfDayChange(mode);
  }

  cycleTimeOfDay(): void {
    const order: TimeOfDayMode[] = ['afternoon', 'golden', 'overcast', 'night'];
    const next = order[(order.indexOf(this.timeOfDay) + 1) % order.length];
    this.setTimeOfDay(next);
  }

  private syncHeadlightBeamStyle(): void {
    const preset = TIME_OF_DAY_PRESETS[this.timeOfDay];
    const carCfg = CAR_CONFIGS[getCarSpecById(this.selectedCarId).modelKey];
    const hlSpec = carCfg.headlightSpec;
    const isNone = hlSpec.style === 'none';
    const isTrackSelect = this.phase === 'title' && this.titleMenuStep !== 'car';
    // Keep playerHeadlights.visible = true PERMANENTLY so NUM_SPOT_LIGHTS / NUM_POINT_LIGHTS never recompile!
    this.playerHeadlights.visible = true;
    const showFrontBeams = !isNone && !isTrackSelect;
    const baseIntensity =
      this.phase === 'title' ? 1.2 : preset.headlightIntensity;

    // Position player front SpotLights strictly ahead of the active car's nose (+0.28 m clearance, elevated)
    // so beams are never occluded by low GT3 bumpers/splitters/hoods or the Dash camera
    const hlOffsets = carCfg.headlightOffsets;
    if (hlOffsets.length >= 2) {
      for (let k = 0; k < 2; k++) {
        const [ox, oy, oz] = hlOffsets[k];
        const spot = this.headlightSpots[k];
        if (spot) {
          spot.position.set(ox, Math.max(0.84, oy + 0.24), oz + 0.28);
          spot.target.position.set(ox * 2.2, -0.18, oz + 92);
        }
      }
    }

    const nightBeamMult =
      this.timeOfDay === 'night' && this.phase !== 'title' ? 1.65 : 1.0;
    for (let i = 0; i < this.headlightSpots.length; i++) {
      const scale = this.headlightSpotScales[i] ?? 1.0;
      const spot = this.headlightSpots[i];
      if (!isNone) {
        spot.color.setHex(hlSpec.beamColor);
      }
      spot.intensity = showFrontBeams ? baseIntensity * nightBeamMult * scale : 0;
    }

    // Position subtle Night cockpit fill light inside the active car's cabin
    this.cockpitNightLight.position.set(
      0,
      (carCfg.dashCam?.heightY ?? carCfg.cockpitCam?.heightY ?? 0.92) + 0.08,
      (carCfg.dashCam?.forwardZ ?? carCfg.cockpitCam?.forwardZ ?? 0.12) - 0.10,
    );

    // Position rear-facing taillight SpotLights behind the active car's actual taillights (-0.08 m clearance)
    const tailOffsets =
      carCfg.taillightOffsets && carCfg.taillightOffsets.length > 0
        ? carCfg.taillightOffsets
        : ([
            [-0.64, 0.64, -(carCfg.targetLength * 0.5 + 0.04)],
            [0.64, 0.64, -(carCfg.targetLength * 0.5 + 0.04)],
          ] as ReadonlyArray<[number, number, number]>);
    if (tailOffsets.length === 1) {
      const [ox, oy, oz] = tailOffsets[0];
      const tl0 = this.tailSpillLights[0];
      if (tl0) {
        tl0.position.set(ox, oy, oz - 0.08);
        tl0.target.position.set(ox, oy - 0.95, oz - 7.5);
        tl0.userData.enabled = true;
      }
      const tl1 = this.tailSpillLights[1];
      if (tl1) {
        tl1.userData.enabled = false;
        tl1.intensity = 0;
      }
    } else {
      for (let k = 0; k < this.tailSpillLights.length; k++) {
        const [ox, oy, oz] = tailOffsets[Math.min(k, tailOffsets.length - 1)];
        const tl = this.tailSpillLights[k];
        if (tl) {
          tl.position.set(ox, oy, oz - 0.08);
          tl.target.position.set(ox * 1.25, oy - 0.95, oz - 7.5);
          tl.userData.enabled = true;
        }
      }
    }

    // Sync AI rival headlight beams (keep group.visible = true PERMANENTLY — gate via intensity = 0!)
    for (let i = 0; i < this.aiHeadlights.length; i++) {
      const aiHl = this.aiHeadlights[i];
      const aiCar = this.phase === 'title' ? undefined : this.vehicles.find((v) => v.id === `ai-${i}`);
      const aiCfg = aiCar ? CAR_CONFIGS[aiCar.spec.modelKey] : null;
      const aiSpec = aiCfg?.headlightSpec ?? null;
      const aiShow = Boolean(aiCar && aiCfg && aiSpec && aiSpec.style !== 'none');
      aiHl.group.visible = true;
      if (aiShow && aiCfg && aiSpec) {
        const aiHlOffsets = aiCfg.headlightOffsets;
        if (aiHlOffsets.length >= 2) {
          const avgY = (aiHlOffsets[0][1] + aiHlOffsets[1][1]) * 0.5;
          const avgZ = (aiHlOffsets[0][2] + aiHlOffsets[1][2]) * 0.5;
          aiHl.spot.position.set(0, avgY, avgZ + 0.10);
          aiHl.spot.target.position.set(0, -0.06, avgZ + 48);
        }
        aiHl.spot.color.setHex(aiSpec.beamColor);
        aiHl.spot.intensity =
          this.timeOfDay === 'night'
            ? preset.headlightIntensity * 1.05
            : preset.headlightIntensity * 0.72;
      } else {
        aiHl.spot.intensity = 0;
      }
    }
  }

  private syncAiHeadlightPoses(): void {
    const preset = TIME_OF_DAY_PRESETS[this.timeOfDay];
    if (this.phase === 'title') {
      for (const aiHl of this.aiHeadlights) aiHl.spot.intensity = 0;
      return;
    }
    const p = this.getPlayer();
    const px = p ? p.x : 0;
    const pz = p ? p.z : 0;
    // Dynamically assign the 2 AI headlight SpotLights to the 2 AI rivals closest to the player
    const candidates = this.vehicles
      .filter((v) => !v.isPlayer && CAR_CONFIGS[v.spec.modelKey].headlightSpec.style !== 'none')
      .map((v) => ({ v, dSq: (v.x - px) * (v.x - px) + (v.z - pz) * (v.z - pz) }))
      .sort((a, b) => a.dSq - b.dSq);

    for (let i = 0; i < this.aiHeadlights.length; i++) {
      const aiHl = this.aiHeadlights[i];
      const pick = candidates[i]?.v;
      const pose = pick ? this.renderPoses.get(pick.id) : undefined;
      if (!pick || !pose) {
        aiHl.spot.intensity = 0;
        continue;
      }
      const aiCfg = CAR_CONFIGS[pick.spec.modelKey];
      const hlOffsets = aiCfg.headlightOffsets;
      if (hlOffsets.length >= 2) {
        const avgY = (hlOffsets[0][1] + hlOffsets[1][1]) * 0.5;
        const avgZ = (hlOffsets[0][2] + hlOffsets[1][2]) * 0.5;
        aiHl.spot.position.set(0, avgY, avgZ + 0.10);
        aiHl.spot.target.position.set(0, -0.06, avgZ + 48);
      }
      aiHl.spot.color.setHex(aiCfg.headlightSpec.beamColor);
      aiHl.spot.intensity =
        this.timeOfDay === 'night'
          ? preset.headlightIntensity * 1.05
          : preset.headlightIntensity * 0.72;
      aiHl.group.position.copy(pose.renderPos);
      aiHl.group.rotation.set(pose.renderRoadPitch, pose.renderYaw, 0, 'YXZ');
      aiHl.group.updateMatrixWorld(true);
    }
  }

  private syncPlayerHeadlights(pos: THREE.Vector3, yaw: number, roadPitch: number): void {
    this.playerHeadlights.position.set(pos.x, pos.y, pos.z);
    this.playerHeadlights.rotation.set(roadPitch, yaw, 0, 'YXZ');
    const p = this.getPlayer();
    const braking = Boolean(p && p.brakeApplied > 0.08);
    let tailIntensity = 0;
    if (this.phase === 'title') {
      tailIntensity = 0;
    } else if (this.timeOfDay === 'night') {
      tailIntensity = braking ? 4.8 : 2.2;
    } else if (this.timeOfDay === 'golden') {
      tailIntensity = braking ? 2.4 : 0.85;
    }
    for (const tl of this.tailSpillLights) {
      tl.intensity = tl.userData.enabled === false ? 0 : tailIntensity;
    }
    this.cockpitNightLight.intensity =
      this.phase !== 'title' &&
      this.timeOfDay === 'night' &&
      (this.cameraMode === 'dash' || this.cameraMode === 'cockpit')
        ? 0.28
        : 0;
    const flameActive = Boolean(p && p.backfirePulse > 0.18 && p.spec.modelKey !== 'porsche');
    this.playerBackfireLight.intensity =
      this.phase === 'title' || !flameActive ? 0 : p!.backfirePulse * 8.5;
    this.playerHeadlights.updateMatrixWorld(true);
  }

  toggleMute(): void {
    this.audio.unlock();
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    this.callbacks.onMuteChange(next);
  }

  setMotionBlurEnabled(enabled: boolean): void {
    this.motionBlurEnabled = enabled;
    if (!enabled) {
      this.smoothedMotionBlur = 0;
      this.smoothedCamBlurX = 0;
      this.smoothedCamBlurY = 0;
      this.prevCamMouseAngSpeed = 0;
      if (this.radialBlurPass) {
        this.radialBlurPass.uniforms.uStrength.value = 0;
        this.radialBlurPass.uniforms.uCamBlurVel.value.set(0, 0);
        this.radialBlurPass.enabled = false;
      }
    }
  }

  isMotionBlurEnabled(): boolean {
    return this.motionBlurEnabled;
  }

  private updateRadialMotionBlur(dt: number): void {
    const pass = this.radialBlurPass;
    if (!pass) return;

    const clampedDt = Math.min(Math.max(dt, 0.0001), 0.05);
    const p = this.getPlayer();
    const baseFov =
      this.cameraMode === 'chase'
        ? this.gameSettings.baseFov
        : this.cameraMode === 'cockpit' || this.cameraMode === 'dash'
          ? Math.min(76, this.gameSettings.baseFov + 8)
          : this.cameraMode === 'hood'
            ? Math.min(78, this.gameSettings.baseFov + 10)
            : Math.min(82, this.gameSettings.baseFov + 14);
    const fovSpan = this.cameraMode === 'chase' ? 14 : this.cameraMode === 'cockpit' || this.cameraMode === 'dash' ? 8 : 12;
    const fovProgress = Math.min(1, Math.max(0, (this.camera.fov - baseFov) / fovSpan));

    const blurSetting = Math.max(0, Math.min(1, this.gameSettings.motionBlurIntensity));
    const blurScale = blurSetting > 0.001 ? Math.pow(blurSetting, 0.52) : 0;
    const targetStrength =
      this.phase === 'playing' && this.motionBlurEnabled && blurScale > 0.001
        ? computeRadialBlurStrength(p.speedKmh, this.cameraMode, fovProgress) * blurScale
        : 0;

    const alpha = 1 - Math.exp(-RADIAL_BLUR_CONFIG.smoothingRate * clampedDt);
    this.smoothedMotionBlur += (targetStrength - this.smoothedMotionBlur) * alpha;

    // Camera-movement directional motion blur from frame-to-frame camera rotation
    this.camera.updateMatrixWorld();
    this._camRight.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    this._camUp.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();
    this.camera.getWorldDirection(this._curCamForward);

    let targetCamX = 0;
    let targetCamY = 0;
    if (!this.camBlurInitialized) {
      this._prevCamForward.copy(this._curCamForward);
      this.camBlurInitialized = true;
    } else {
      const dfx = this._curCamForward.x - this._prevCamForward.x;
      const dfy = this._curCamForward.y - this._prevCamForward.y;
      const dfz = this._curCamForward.z - this._prevCamForward.z;
      this._prevCamForward.copy(this._curCamForward);

      // Directional blur disabled during gameplay (arrow-key orbit replaces mouse-drag whips)
      this.prevCamMouseAngSpeed = 0;
    }

    const curMag = Math.hypot(this.smoothedCamBlurX, this.smoothedCamBlurY);
    const tgtMag = Math.hypot(targetCamX, targetCamY);
    const camRate =
      tgtMag > curMag ? RADIAL_BLUR_CONFIG.camBlurAttackRate : RADIAL_BLUR_CONFIG.camBlurDecayRate;
    const camAlpha = 1 - Math.exp(-camRate * clampedDt);
    this.smoothedCamBlurX += (targetCamX - this.smoothedCamBlurX) * camAlpha;
    this.smoothedCamBlurY += (targetCamY - this.smoothedCamBlurY) * camAlpha;
    if (Math.hypot(this.smoothedCamBlurX, this.smoothedCamBlurY) < 0.0004) {
      this.smoothedCamBlurX = 0;
      this.smoothedCamBlurY = 0;
    }

    const hasCamBlur = Math.hypot(this.smoothedCamBlurX, this.smoothedCamBlurY) > 0.0005;
    const gradeActive = this.phase !== 'title';
    if (!gradeActive && this.smoothedMotionBlur < 0.0005 && !hasCamBlur) {
      pass.uniforms.uStrength.value = 0;
      pass.uniforms.uCamBlurVel.value.set(0, 0);
      pass.uniforms.uGradeEnabled.value = 0;
      pass.uniforms.uSpeedRatio.value = 0;
      pass.uniforms.uSunFlareIntensity.value = 0;
      pass.enabled = false;
      return;
    }

    const speedNorm =
      this.phase === 'playing'
        ? Math.min(1, Math.max(0, (p.speedKmh - 110) / 185))
        : 0;
    pass.enabled = true;
    pass.uniforms.uStrength.value = this.smoothedMotionBlur;
    pass.uniforms.uCamBlurVel.value.set(this.smoothedCamBlurX, this.smoothedCamBlurY);
    pass.uniforms.uAspect.value = this.camera.aspect;
    pass.uniforms.uGradeEnabled.value = gradeActive ? 1.0 : 0.0;
    pass.uniforms.uVignetteStrength.value = 0.15;
    pass.uniforms.uSpeedRatio.value = speedNorm;

    // Compute subtle sun lens flare (screen-space dot + low-angle barrier occlusion)
    let targetFlare = 0;
    if (gradeActive && this.timeOfDay !== 'night') {
      const sunDot = this._curCamForward.dot(this.currentSunDir);
      const presetMax =
        this.timeOfDay === 'golden' ? 0.24 : this.timeOfDay === 'overcast' ? 0.16 : 0.62;
      if (sunDot > 0.68 && this.currentSunDir.y > 0.02) {
        const cone = THREE.MathUtils.clamp((sunDot - 0.68) / 0.30, 0, 1);
        targetFlare = cone * cone * presetMax;

        // Lightweight occlusion check against track walls/banks when sun is low
        const world = this.getActiveGlbCircuitWorld();
        if (world?.collider.raycastWall && this.currentSunDir.y < 0.42) {
          const sx = this.currentSunDir.x;
          const sz = this.currentSunDir.z;
          const sLen = Math.hypot(sx, sz) || 1;
          const hit = world.collider.raycastWall(
            this.camera.position.x,
            this.camera.position.y,
            this.camera.position.z,
            sx / sLen,
            sz / sLen,
            32,
          );
          if (hit) targetFlare *= 0.15;
        }

        this._sunProjVec
          .copy(this.camera.position)
          .addScaledVector(this.currentSunDir, 500)
          .project(this.camera);
        if (this._sunProjVec.z >= -1 && this._sunProjVec.z <= 1) {
          const uvX = this._sunProjVec.x * 0.5 + 0.5;
          const uvY = this._sunProjVec.y * 0.5 + 0.5;
          pass.uniforms.uSunScreenPos.value.set(uvX, uvY);
        } else {
          targetFlare = 0;
        }
      }
      pass.uniforms.uSunFlareColor.value.setHex(TIME_OF_DAY_PRESETS[this.timeOfDay].sunColor);
    }
    this.smoothedSunFlare += (targetFlare - this.smoothedSunFlare) * (1 - Math.exp(-8.5 * clampedDt));
    pass.uniforms.uSunFlareIntensity.value = this.smoothedSunFlare;

    if (this.cameraMode === 'chase') {
      pass.uniforms.uCenter.value.set(0.5, 0.55);
      pass.uniforms.uSafeYRange.value.set(0.32, 0.56);
    } else {
      pass.uniforms.uCenter.value.set(0.5, 0.50);
      pass.uniforms.uSafeYRange.value.set(0.45, 0.56);
    }
  }

  setTouchControl(key: 'throttle' | 'brake' | 'steer' | 'handbrake', value: number | boolean): void {
    if (key === 'handbrake') {
      this.touchInput.handbrake = Boolean(value);
    } else {
      this.touchInput[key] = Number(value);
    }
  }

  // --- Input Handling ---

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.inputBlocked) return;
    const code = e.code;

    // Prevent scrolling on arrow/space
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    if (this.phase === 'title') {
      if (!e.repeat && code === 'KeyT') {
        this.cycleTimeOfDay();
        return;
      }
      if (!this.preloadDone || this.titleMenuStep === 'track') {
        return;
      }
      if (code === 'Enter' || code === 'Space') {
        e.preventDefault();
        this.startRace();
      }
      return;
    }

    if (code === 'Escape') {
      if (!e.repeat) {
        if (this.phase === 'playing') {
          this.pauseRace();
        } else if (this.phase === 'paused') {
          this.resumeRace();
        }
      }
      return;
    }

    if (code === 'KeyP') {
      if (!e.repeat) {
        if (this.phase === 'playing') this.pauseRace();
        else if (this.phase === 'paused') this.resumeRace();
      }
      return;
    }

    if (this.phase !== 'playing') return;

    if (!e.repeat) {
      if (code === 'KeyC') this.cycleCameraMode();
      else if (code === 'KeyT') this.cycleTimeOfDay();
      else if (code === 'KeyR' && e.shiftKey) {
        e.preventDefault();
        this.toggleLineRecording();
      }
      else if (code === 'KeyR') this.resetCarToTrack();
      else if (code === 'KeyF') this.repairPlayerCar();
      else if (code === 'KeyM') this.toggleMute();
      else if (code === 'KeyE') this.pendingShiftUp = true;
      else if (code === 'KeyQ') this.pendingShiftDown = true;
    }

    this.heldKeys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  setLookBack(active: boolean): void {
    this.lookBackButtonHeld = active;
  }

  private handleFirstUserGesture = (): void => {
    if (this.audioUnlockedByGesture && (!this.audio.needsUnlock() || this.phase !== 'playing')) {
      return;
    }
    this.audio.unlock();
    if (!this.audio.needsUnlock()) {
      this.audioUnlockedByGesture = true;
    }
  };

  private clearAiAudioSlots(): void {
    for (let s = 0; s < this.aiAudioSlots.length; s++) {
      this.aiAudioSlots[s].active = false;
    }
    this.audioFrameInput.aiVehicleCount = 0;
  }

  private populateAiProximityAudio(player: VehicleState): void {
    const k = AI_AUDIO_VOICE_COUNT;
    const idxArr = this.aiAudioNearestIdx;
    const distArr = this.aiAudioNearestDistSq;
    for (let s = 0; s < k; s++) {
      idxArr[s] = -1;
      distArr[s] = Infinity;
    }

    // Listener position & right axis derived from the ACTIVE camera (accurate in Chase, Cockpit, Look-Back, Orbit, TV)
    const camPos = this.camera.position;
    const listenerX = Number.isFinite(camPos.x) ? camPos.x : player.x;
    const listenerZ = Number.isFinite(camPos.z) ? camPos.z : player.z;
    const m = this.camera.matrixWorld.elements;
    const rawRightX = m[0];
    const rawRightZ = m[2];
    const rightLen = Math.hypot(rawRightX, rawRightZ);
    const listenerRightX = rightLen > 1e-4 ? rawRightX / rightLen : -Math.cos(player.heading);
    const listenerRightZ = rightLen > 1e-4 ? rawRightZ / rightLen : Math.sin(player.heading);

    // Scan ALL vehicles and strictly skip the player car (player is appended last in rebuildGrid)
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.isPlayer || v === player) continue;
      const dx = v.x - listenerX;
      const dz = v.z - listenerZ;
      const d2 = dx * dx + dz * dz;
      if (!Number.isFinite(d2) || d2 >= distArr[k - 1]) continue;
      let pos = k - 1;
      while (pos > 0 && d2 < distArr[pos - 1]) {
        distArr[pos] = distArr[pos - 1];
        idxArr[pos] = idxArr[pos - 1];
        pos--;
      }
      distArr[pos] = d2;
      idxArr[pos] = i;
    }

    let count = 0;
    for (let s = 0; s < k; s++) {
      const vIdx = idxArr[s];
      const slot = this.aiAudioSlots[s];
      if (vIdx < 0) {
        slot.active = false;
        continue;
      }
      const v = this.vehicles[vIdx];
      slot.active = true;
      slot.x = v.x;
      slot.z = v.z;
      slot.vx = v.vx;
      slot.vz = v.vz;
      slot.rpm = v.rpm;
      slot.maxRpm = v.spec.maxRpm;
      slot.speedKmh = v.speedKmh;
      slot.throttle = v.throttleApplied;
      slot.modelKey = v.spec.modelKey;
      slot.soundProfile = CAR_CONFIGS[v.spec.modelKey].soundProfile;
      count++;
    }

    const afi = this.audioFrameInput;
    afi.listenerX = listenerX;
    afi.listenerZ = listenerZ;
    afi.listenerVx = this.phase === 'gameover' ? 0 : player.vx;
    afi.listenerVz = this.phase === 'gameover' ? 0 : player.vz;
    afi.listenerHeading = player.heading;
    afi.listenerRightX = listenerRightX;
    afi.listenerRightZ = listenerRightZ;
    afi.aiVehicles = this.aiAudioSlots;
    afi.aiVehicleCount = count;
  }

  private resetCameraOrbit(instant = false): void {
    if (instant) {
      this.camOrbitTargetYaw = 0;
      this.camOrbitYaw = 0;
    }
  }

  private handleWindowBlur = (): void => {
    this.heldKeys.clear();
    this.lookBackButtonHeld = false;
    this.resetCameraOrbit(true);
    this.touchInput.throttle = 0;
    this.touchInput.brake = 0;
    this.touchInput.steer = 0;
    this.touchInput.handbrake = false;
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.handleWindowBlur();
      this.audio.setActive(false);
    } else {
      this.audio.setActive(this.phase === 'playing');
    }
  };

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(Math.max(1, Math.round(w * 0.35)), Math.max(1, Math.round(h * 0.35)));
    }
  };

  private readPlayerControls(): DriverControls {
    const k = this.heldKeys;
    // Arrow keys are strictly reserved for horizontal camera rotation; drive with WASD / Touch / Gamepad
    let throttle = Math.max(this.touchInput.throttle, k.has('KeyW') ? 1 : 0);
    let brake = Math.max(this.touchInput.brake, k.has('KeyS') ? 1 : 0);
    const steerLeft = k.has('KeyA') ? 1 : 0;
    const steerRight = k.has('KeyD') ? 1 : 0;
    let steer = steerRight - steerLeft;
    if (steer === 0 && this.touchInput.steer !== 0) {
      steer = this.touchInput.steer;
    }
    let handbrake = this.touchInput.handbrake || k.has('Space');

    let shiftUp = this.pendingShiftUp;
    let shiftDown = this.pendingShiftDown;
    this.pendingShiftUp = false;
    this.pendingShiftDown = false;

    // Optional Gamepad API analog support (standard mapping)
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null;
    const pad = pads ? Array.from(pads).find((gp) => gp && gp.connected) : null;
    if (pad) {
      const rawStick = pad.axes[0] ?? 0;
      const deadzone = 0.08;
      if (Math.abs(rawStick) > deadzone && steer === 0) {
        const norm = (Math.abs(rawStick) - deadzone) / (1 - deadzone);
        steer = Math.sign(rawStick) * Math.pow(Math.min(1, norm), 1.25);
      }
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.04) throttle = Math.max(throttle, rt);
      if (lt > 0.04) brake = Math.max(brake, lt);
      if (pad.buttons[0]?.pressed || pad.buttons[2]?.pressed) handbrake = true;

      const pressed = (idx: number) => Boolean(pad.buttons[idx]?.pressed);
      const justPressed = (idx: number) => pressed(idx) && !this.prevPadButtons[idx];
      if (justPressed(5)) shiftUp = true;
      if (justPressed(4)) shiftDown = true;
      if (justPressed(3)) this.cycleCameraMode();

      this.prevPadButtons = pad.buttons.map((b) => Boolean(b?.pressed));
    }

    return { throttle, brake, steer, handbrake, shiftUp, shiftDown };
  }

  // --- Camera Rig ---

  private snapTitleCamera(): void {
    const p = this.getPlayer();
    // Front-left 3/4 hero studio angle (nose pointing down-left, driver flank visible)
    this.titleOrbitYaw = 0.56;
    this.titleTargetYaw = this.titleOrbitYaw;
    this.titleOrbitPitch = 0.16;
    this.titleTargetPitch = this.titleOrbitPitch;
    this.titleOrbitDist = 5.45;
    this.titleTargetDist = this.titleOrbitDist;
    this.camera.fov = 38;
    this.camera.updateProjectionMatrix();
    const orbitAngle = p.heading + this.titleOrbitYaw;
    const cosP = Math.cos(this.titleOrbitPitch);
    const camOffX = cosP * Math.sin(orbitAngle) * this.titleOrbitDist;
    const camOffZ = cosP * Math.cos(orbitAngle) * this.titleOrbitDist;
    const camOffY = Math.max(0.35, 0.62 + Math.sin(this.titleOrbitPitch) * this.titleOrbitDist);
    // Keep car centered cleanly between left Specs panel and right Color Wheel
    const shiftRight = 0.0;
    const horizLen = Math.hypot(camOffX, camOffZ) || 1;
    const camRightX = camOffZ / horizLen;
    const camRightZ = -camOffX / horizLen;
    this._camTarget.set(p.x + camRightX * shiftRight, p.y + 0.62, p.z + camRightZ * shiftRight);
    this._camPos.set(p.x + camOffX + camRightX * shiftRight, p.y + camOffY, p.z + camOffZ + camRightZ * shiftRight);
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camTarget);
    this.camBlurInitialized = false;
    this.smoothedCamBlurX = 0;
    this.smoothedCamBlurY = 0;
  }

  private snapGameplayCamera(): void {
    const p = this.getPlayer();
    const pPose = this.renderPoses.get(p.id);
    const px = pPose ? pPose.renderPos.x : p.x;
    const py = pPose ? pPose.renderPos.y : p.y;
    const pz = pPose ? pPose.renderPos.z : p.z;
    const yaw = pPose ? pPose.renderYaw : p.heading;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    this._camPos.set(px - fx * 5.45, py + 1.88, pz - fz * 5.45);
    this._camTarget.set(px + fx * 12, py + 0.94, pz + fz * 12);
    this.smoothedChaseYaw = yaw;
    this.smoothedSlipBlend = 0;
    this.resetCameraOrbit(true);
    this.resetHelmetCamState();
    this.camBlurInitialized = false;
    this.smoothedCamBlurX = 0;
    this.smoothedCamBlurY = 0;
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camTarget);
    this.cameraInitialized = true;
  }

  private updateCamera(dt: number): void {
    const p = this.getPlayer();
    const clampedDt = Math.min(Math.max(dt, 0.0001), 0.05);
    const activeTrack = this.getActiveTrack();
    const safeTrackT = Number.isFinite(p.trackT) ? ((p.trackT % 1) + 1) % 1 : 0;
    const trackFallback = activeTrack.sampleAt(safeTrackT);
    const pPose = this.renderPoses.get(p.id);
    const carX = sanitizeFiniteNumber(pPose ? pPose.renderPos.x : p.x, trackFallback.x);
    const carZ = sanitizeFiniteNumber(pPose ? pPose.renderPos.z : p.z, trackFallback.z);
    const rawCarY = pPose ? pPose.renderPos.y : p.y;
    const carGroundY = this.sampleCameraGroundY(carX, carZ, trackFallback.y, p.trackHintIndex);
    const carY = clampElevationAboveGround(rawCarY, carGroundY, trackFallback.y, 0);
    const carYaw = sanitizeFiniteNumber(pPose ? pPose.renderYaw : p.heading, Math.atan2(trackFallback.tx, trackFallback.tz));
    const carRoadPitch = sanitizeFiniteNumber(pPose ? pPose.renderRoadPitch : p.roadPitchRad, 0);

    if (this.phase === 'paused' && this.photoMode) {
      const targetX = carX + Math.cos(this.photoPitch) * Math.sin(this.photoYaw) * this.photoDist;
      const targetZ = carZ + Math.cos(this.photoPitch) * Math.cos(this.photoYaw) * this.photoDist;
      const targetY = Math.max(carY + 0.35, carY + 0.72 + Math.sin(this.photoPitch) * this.photoDist);
      const orbitAlpha = 1 - Math.exp(-14.0 * clampedDt);
      this._desiredPos.set(targetX, targetY, targetZ);
      this._desiredTarget.set(carX, carY + 0.72, carZ);
      this._camPos.lerp(this._desiredPos, orbitAlpha);
      this._camTarget.lerp(this._desiredTarget, orbitAlpha);
      this.enforceCameraSafety(0.55, carY, p.trackHintIndex);
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camTarget);
      if (Math.abs(this.camera.fov - this.photoFov) > 0.05) {
        this.camera.fov = this.photoFov;
        this.camera.updateProjectionMatrix();
      }
      this.updateSunFollow(pPose ? pPose.renderPos : this._desiredTarget, carYaw);
      return;
    }

    if (this.phase === 'gameover') {
      this.camera.up.set(0, 1, 0);
      if (this.tvCameras.length === 0) {
        this.rebuildTvCameras();
      }
      const totalLen = Math.max(1, activeTrack.totalLength);
      if (this.tvCameras.length > 0) {
        this.activeTvCamIdx = Math.max(0, Math.min(this.activeTvCamIdx, this.tvCameras.length - 1));
        this.tvCamCutLock = Math.max(0, this.tvCamCutLock - clampedDt);
        const activeCam = this.tvCameras[this.activeTvCamIdx];
        let deltaT = safeTrackT - activeCam.t;
        if (deltaT < -0.5) deltaT += 1;
        if (deltaT > 0.5) deltaT -= 1;
        const passedMeters = deltaT * totalLen;
        const horizDistSq =
          (activeCam.x - carX) * (activeCam.x - carX) + (activeCam.z - carZ) * (activeCam.z - carZ);
        if (
          !Number.isFinite(horizDistSq) ||
          horizDistSq > 320 * 320 ||
          (this.tvCamCutLock <= 0 && (passedMeters > 42 || passedMeters < -140))
        ) {
          if (!Number.isFinite(horizDistSq) || horizDistSq > 320 * 320) {
            this.rebuildTvCameras();
          }
          this.activeTvCamIdx = selectInitialTvCameraIndex(this.tvCameras, safeTrackT, totalLen);
          this.tvCamCutLock = 1.6;
        }
      }

      const camStation = this.tvCameras[this.activeTvCamIdx];
      if (camStation && Number.isFinite(camStation.x) && Number.isFinite(camStation.z)) {
        const stationDistSq =
          (camStation.x - carX) * (camStation.x - carX) + (camStation.z - carZ) * (camStation.z - carZ);
        if (stationDistSq <= 350 * 350) {
          this._camPos.set(camStation.x, camStation.y, camStation.z);
        } else {
          // Safe elevated fallback above the car if station is still far from the active circuit
          this._camPos.set(carX - Math.sin(carYaw) * 11, carY + 4.8, carZ - Math.cos(carYaw) * 11);
        }
      } else {
        this._camPos.set(carX - Math.sin(carYaw) * 11, carY + 4.8, carZ - Math.cos(carYaw) * 11);
      }

      this._camTarget.set(carX, carY + 0.85, carZ);
      this.enforceCameraSafety(2.0, Math.max(trackFallback.y, carY), p.trackHintIndex);
      const distToCar = this._camPos.distanceTo(this._camTarget);
      const targetTvFov = THREE.MathUtils.clamp(56 - distToCar * 0.42, 28, 52);
      if (Math.abs(this.camera.fov - targetTvFov) > 0.08) {
        const tvFovAlpha = 1 - Math.exp(-4.5 * clampedDt);
        this.camera.fov += (targetTvFov - this.camera.fov) * tvFovAlpha;
        this.camera.updateProjectionMatrix();
      }
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camTarget);
      return;
    }

    if (this.phase === 'title') {
      const now = performance.now();
      // Resume gentle turntable drift after ~3.8s without user orbit input
      if (this.titleMenuStep === 'car' && now - this.titleLastUserOrbitMs > 3800) {
        this.titleTargetYaw += 0.12 * clampedDt;
      }
      const damp = 1 - Math.exp(-9.0 * clampedDt);
      this.titleOrbitYaw += (this.titleTargetYaw - this.titleOrbitYaw) * damp;
      this.titleOrbitPitch += (this.titleTargetPitch - this.titleOrbitPitch) * damp;
      this.titleOrbitDist += (this.titleTargetDist - this.titleOrbitDist) * damp;

      const orbitAngle = carYaw + this.titleOrbitYaw;
      const cosP = Math.cos(this.titleOrbitPitch);
      const camOffX = cosP * Math.sin(orbitAngle) * this.titleOrbitDist;
      const camOffZ = cosP * Math.cos(orbitAngle) * this.titleOrbitDist;
      const camOffY = Math.max(0.35, 0.62 + Math.sin(this.titleOrbitPitch) * this.titleOrbitDist);
      // Keep car dead-center between left Specs panel and right Color Wheel
      const horizLen = Math.hypot(camOffX, camOffZ) || 1;
      const camRightX = camOffZ / horizLen;
      const camRightZ = -camOffX / horizLen;
      const shiftRight = 0.0;

      this._desiredTarget.set(carX + camRightX * shiftRight, carY + 0.62, carZ + camRightZ * shiftRight);
      this._desiredPos.set(
        carX + camOffX + camRightX * shiftRight,
        carY + camOffY,
        carZ + camOffZ + camRightZ * shiftRight,
      );
      const alpha = 1 - Math.exp(-10.0 * clampedDt);
      this._camPos.lerp(this._desiredPos, alpha);
      this._camTarget.lerp(this._desiredTarget, alpha);
      this.enforceCameraSafety(0.35, carY, p.trackHintIndex);
      this.camera.position.copy(this._camPos);
      this.camera.lookAt(this._camTarget);
      return;
    }

    const fx = Math.sin(carYaw);
    const fz = Math.cos(carYaw);
    const speedRatio = Math.min(1, p.speedKmh / 300);
    const lookingBack =
      this.lookBackButtonHeld || this.heldKeys.has('KeyB') || this.heldKeys.has('KeyV');
    const lookBackChanged = lookingBack !== this.wasLookingBack;

    // Reset up vector every frame; only subtle cockpit helmet roll modifies it below
    this.camera.up.set(0, 1, 0);

    // Fast horizontal-only 90° camera snap (~0.25s via rate 14.0/s) using ArrowLeft / ArrowRight
    const MAX_LOOK_RAD = Math.PI * 0.5;
    const arrowYawInput = !lookingBack
      ? (this.heldKeys.has('ArrowLeft') ? 1 : 0) - (this.heldKeys.has('ArrowRight') ? 1 : 0)
      : 0;
    this.camOrbitTargetYaw = lookingBack ? 0 : arrowYawInput * MAX_LOOK_RAD;
    if (lookingBack) {
      this.camOrbitYaw = 0;
    } else {
      const snapAlpha = 1 - Math.exp(-14.0 * clampedDt);
      this.camOrbitYaw += (this.camOrbitTargetYaw - this.camOrbitYaw) * snapAlpha;
      if (Math.abs(this.camOrbitYaw) < 0.0004 && this.camOrbitTargetYaw === 0) {
        this.camOrbitYaw = 0;
      }
    }

    // Smoothly damped road pitch shared by stable interior / hood / bumper views
    const roadPitchAlpha = 1 - Math.exp(-6.0 * clampedDt);
    this.smoothedStableRoadPitch += (carRoadPitch - this.smoothedStableRoadPitch) * roadPitchAlpha;

    // Dynamic speed-dependent FOV (chase: 58° standstill -> 72° at 300 km/h)
    const baseFov =
      this.cameraMode === 'chase'
        ? this.gameSettings.baseFov
        : this.cameraMode === 'cockpit' || this.cameraMode === 'dash'
          ? Math.min(76, this.gameSettings.baseFov + 8)
          : this.cameraMode === 'hood'
            ? Math.min(78, this.gameSettings.baseFov + 10)
            : Math.min(82, this.gameSettings.baseFov + 14);
    const fovSpan = this.gameSettings.dynamicFov
      ? this.cameraMode === 'chase'
        ? 14
        : this.cameraMode === 'cockpit' || this.cameraMode === 'dash'
          ? 8
          : 12
      : 0;
    const targetFov = baseFov + speedRatio * fovSpan;
    const fovAlpha = 1 - Math.exp(-5.5 * clampedDt);
    const nextFov = this.camera.fov + (targetFov - this.camera.fov) * fovAlpha;
    if (Math.abs(nextFov - this.camera.fov) > 0.01) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.cameraMode === 'chase') {
      // GT7 Chase Camera: cohesive follow rate, damped inertia & controlled corner swing
      const targetSlipBlend =
        p.speedMs > 8 && p.vLong > 2
          ? Math.min(0.26, p.tireSlipIntensity * 0.22 + Math.min(0.14, Math.abs(p.rearSlipAngleRad) * 0.36))
          : 0;
      const slipAlpha = 1 - Math.exp(-4.6 * clampedDt);
      this.smoothedSlipBlend += (targetSlipBlend - this.smoothedSlipBlend) * slipAlpha;

      let targetYaw = carYaw;
      if (this.smoothedSlipBlend > 0.002 && p.speedMs > 8 && p.vLong > 2) {
        const vxNorm = p.vx / p.speedMs;
        const vzNorm = p.vz / p.speedMs;
        const blendX = fx * (1 - this.smoothedSlipBlend) + vxNorm * this.smoothedSlipBlend;
        const blendZ = fz * (1 - this.smoothedSlipBlend) + vzNorm * this.smoothedSlipBlend;
        targetYaw = Math.atan2(blendX, blendZ);
      }

      if (!this.cameraInitialized) {
        this.smoothedChaseYaw = targetYaw;
        this.chaseLatLagM = 0;
        this.cameraInitialized = true;
      } else {
        const yawAlpha = 1 - Math.exp(-9.6 * clampedDt);
        this.smoothedChaseYaw = lerpAngle(this.smoothedChaseYaw, targetYaw, yawAlpha);
      }

      // Smooth longitudinal accel/brake inertia (car pulls ahead slightly on full throttle, closes on braking)
      const longG = THREE.MathUtils.clamp(p.accelLong / 9.81, -2.2, 2.2);
      const targetLongOff = THREE.MathUtils.clamp(longG * 0.17, -0.28, 0.34);
      const inertiaAlpha = 1 - Math.exp(-5.5 * clampedDt);
      this.chaseLongOffsetM += (targetLongOff - this.chaseLongOffsetM) * inertiaAlpha;

      // Smooth lateral camera lag in sweeping corners & drifts so you subtly see the side of the car
      const targetLatLag = THREE.MathUtils.clamp(-p.vLat * 0.035 - p.yawRate * 0.16, -0.32, 0.32);
      const latAlpha = 1 - Math.exp(-4.5 * clampedDt);
      this.chaseLatLagM += (targetLatLag - this.chaseLatLagM) * latAlpha;

      // Subtle high-speed (>220 km/h) & curb micro-shake (toggled off with Dynamic FOV setting)
      let vibY = 0;
      let vibX = 0;
      if (this.gameSettings.dynamicFov) {
        const highSpeedVib = THREE.MathUtils.clamp((p.speedKmh - 220) / 100, 0, 1);
        const curbVib = p.surface === 'curb' && p.speedKmh > 25 ? 1.0 : 0.0;
        const vibAmp = highSpeedVib * 0.0042 + curbVib * 0.0048;
        if (vibAmp > 0.0001) {
          this.chaseVibPhase += clampedDt * (curbVib > 0 ? 54 : 70);
          vibY = Math.sin(this.chaseVibPhase) * vibAmp;
          vibX = Math.cos(this.chaseVibPhase * 0.73) * vibAmp * 0.55;
        }
      }

      const camDirX = Math.sin(this.smoothedChaseYaw);
      const camDirZ = Math.cos(this.smoothedChaseYaw);

      if (lookingBack) {
        this._camPos.set(carX + camDirX * 5.45, carY + 1.88, carZ + camDirZ * 5.45);
        this._camTarget.set(carX - camDirX * 12, carY + 0.94, carZ - camDirZ * 12);
      } else {
        const effYaw = this.smoothedChaseYaw + this.camOrbitYaw;
        const dirX = Math.sin(effYaw);
        const dirZ = Math.cos(effYaw);
        const rightX = Math.cos(effYaw);
        const rightZ = -Math.sin(effYaw);
        const followDist = 5.45 + this.chaseLongOffsetM;
        const sideTotal = this.chaseLatLagM + vibX;
        this._camPos.set(
          carX - dirX * followDist + rightX * sideTotal,
          carY + 1.88 + vibY,
          carZ - dirZ * followDist + rightZ * sideTotal,
        );
        this._camTarget.set(
          carX + dirX * 12 + rightX * (this.chaseLatLagM * 0.25),
          carY + 0.94,
          carZ + dirZ * 12 + rightZ * (this.chaseLatLagM * 0.25),
        );
      }

      // Keep chase camera cleanly inside Armco guardrails on procedural circuit maps
      if (!this.isGlbCircuitMode()) {
        const camProj = this.track.project(this._camPos.x, this._camPos.z, p.trackHintIndex);
        const maxCamLat = RUNOFF_HALF_WIDTH - 0.65;
        if (Math.abs(camProj.lateralOffset) > maxCamLat) {
          const camSide = Math.sign(camProj.lateralOffset);
          const excess = Math.abs(camProj.lateralOffset) - maxCamLat;
          this._camPos.x -= camProj.sample.rx * camSide * excess;
          this._camPos.z -= camProj.sample.rz * camSide * excess;
          this._camPos.y += Math.min(0.85, excess * 0.22);
        }
      } else {
        this._camPos.y = Math.max(carY + 0.5, this._camPos.y);
      }
    } else if (this.cameraMode === 'cockpit') {
      // Sim-racer cockpit POV with subtle, heavily damped G-force Helmet Cam (zero world lerp lag, zero center jump)
      const cc = CAR_CONFIGS[p.spec.modelKey].cockpitCam ?? {
        lateralX: 0.29,
        heightY: 0.82,
        forwardZ: 0.09,
        lookAheadZ: 28,
        lookY: 0.76,
      };
      const lx = Math.cos(carYaw);
      const lz = -Math.sin(carYaw);
      const smoothedPitchOffset = this.smoothedStableRoadPitch * 0.12 * 18;

      if (lookingBack) {
        this._camPos.set(carX - fx * 0.55, carY + 1.24, carZ - fz * 0.55);
        this._camTarget.set(carX - fx * 28, carY + 0.92 + smoothedPitchOffset, carZ - fz * 28);
      } else {
        // Longitudinal G: braking shifts head slightly forward (+Z) & nods down; accel shifts back (-Z) & tilts up
        const longG = THREE.MathUtils.clamp(p.accelLong / 9.81, -2.2, 2.2);
        const targetLongM = THREE.MathUtils.clamp(-longG * 0.011, -0.018, 0.020);
        const targetPitchRad = THREE.MathUtils.clamp(longG * 0.011, -0.020, 0.022);
        const headAlpha = 1 - Math.exp(-5.8 * clampedDt);
        this.cockpitHeadLongM += (targetLongM - this.cockpitHeadLongM) * headAlpha;
        this.cockpitHeadPitchRad += (targetPitchRad - this.cockpitHeadPitchRad) * headAlpha;

        // Subtle Look-to-Apex & lateral roll (suppressed when player rotates horizontally with arrow keys)
        const speedGate = THREE.MathUtils.clamp((p.speedKmh - 20) / 55, 0, 1);
        const steerNorm = p.steerAngleRad / Math.max(0.01, p.spec.maxSteerAngleRad);
        const latG = THREE.MathUtils.clamp(p.accelLat / 9.81, -2.2, 2.2);
        const orbitSuppress = 1 - Math.min(1, Math.abs(this.camOrbitYaw) * 2);
        const targetApexRad =
          THREE.MathUtils.clamp(-(steerNorm * 0.055 + latG * 0.018) * speedGate, -0.085, 0.085) *
          orbitSuppress;
        const targetRollRad = THREE.MathUtils.clamp(latG * 0.008 * speedGate, -0.016, 0.016);
        const apexAlpha = 1 - Math.exp(-4.8 * clampedDt);
        this.cockpitLookApexRad += (targetApexRad - this.cockpitLookApexRad) * apexAlpha;
        this.cockpitHeadRollRad += (targetRollRad - this.cockpitHeadRollRad) * apexAlpha;

        // Critically damped curb cushion (soft low-amplitude vertical give, no harsh jitter)
        let curbTarget = 0;
        if (p.surface === 'curb' && p.speedKmh > 18) {
          this.cockpitCurbPhase += clampedDt * (12 + Math.min(18, p.speedKmh * 0.09));
          curbTarget = Math.sin(this.cockpitCurbPhase) * 0.0075;
        }
        const omega = 15;
        const zeta = 0.96;
        const accel =
          omega * omega * (curbTarget - this.cockpitCurbHeaveM) -
          2 * zeta * omega * this.cockpitCurbHeaveVel;
        this.cockpitCurbHeaveVel += accel * clampedDt;
        this.cockpitCurbHeaveM = THREE.MathUtils.clamp(
          this.cockpitCurbHeaveM + this.cockpitCurbHeaveVel * clampedDt,
          -0.011,
          0.011,
        );

        const eyeX = carX + lx * cc.lateralX + fx * (cc.forwardZ + this.cockpitHeadLongM);
        const eyeY = carY + cc.heightY + this.cockpitCurbHeaveM;
        const eyeZ = carZ + lz * cc.lateralX + fz * (cc.forwardZ + this.cockpitHeadLongM);
        const lookYaw = carYaw + this.camOrbitYaw + this.cockpitLookApexRad;
        const lookX = Math.sin(lookYaw);
        const lookZ = Math.cos(lookYaw);
        const baseLookDropY = cc.lookY - cc.heightY;

        this._camPos.set(eyeX, eyeY, eyeZ);
        this._camTarget.set(
          eyeX + lookX * cc.lookAheadZ,
          eyeY + baseLookDropY - smoothedPitchOffset + Math.tan(this.cockpitHeadPitchRad) * cc.lookAheadZ,
          eyeZ + lookZ * cc.lookAheadZ,
        );
        this.camera.up
          .set(
            lx * Math.sin(this.cockpitHeadRollRad),
            Math.cos(this.cockpitHeadRollRad),
            lz * Math.sin(this.cockpitHeadRollRad),
          )
          .normalize();
      }
      this.cameraInitialized = true;
    } else if (this.cameraMode === 'dash') {
      // Rock-solid stabilized interior POV without steering wheel (zero lerp lag, zero G-force movement)
      const cc = CAR_CONFIGS[p.spec.modelKey].cockpitCam ?? {
        lateralX: 0.29,
        heightY: 0.82,
        forwardZ: 0.09,
        lookAheadZ: 28,
        lookY: 0.76,
      };
      const dc = CAR_CONFIGS[p.spec.modelKey].dashCam ?? {
        lateralX: cc.lateralX,
        heightY: cc.heightY,
        forwardZ: cc.forwardZ + 0.26,
        lookAheadZ: cc.lookAheadZ,
        lookY: cc.lookY + 0.02,
      };
      const lx = Math.cos(carYaw);
      const lz = -Math.sin(carYaw);
      const smoothedPitchOffset = this.smoothedStableRoadPitch * 0.12 * 18;

      if (lookingBack) {
        this._camPos.set(carX - fx * 0.55, carY + 1.24, carZ - fz * 0.55);
        this._camTarget.set(carX - fx * 28, carY + 0.92 + smoothedPitchOffset, carZ - fz * 28);
      } else {
        const eyeX = carX + lx * dc.lateralX + fx * dc.forwardZ;
        const eyeY = carY + dc.heightY;
        const eyeZ = carZ + lz * dc.lateralX + fz * dc.forwardZ;
        const lookYaw = carYaw + this.camOrbitYaw;
        this._camPos.set(eyeX, eyeY, eyeZ);
        this._camTarget.set(
          eyeX + Math.sin(lookYaw) * dc.lookAheadZ,
          carY + dc.lookY - smoothedPitchOffset,
          eyeZ + Math.cos(lookYaw) * dc.lookAheadZ,
        );
      }
      this.cameraInitialized = true;
    } else if (this.cameraMode === 'hood') {
      // Rock-solid rigidly locked hood camera (zero trailing lerp lag, damped minimal road slope)
      const hc = CAR_CONFIGS[p.spec.modelKey].hoodCam ?? { forwardZ: 0.66, heightY: 1.24, lookAheadZ: 28, lookY: 0.88 };
      const smoothedPitchOffset = this.smoothedStableRoadPitch * 0.12 * 18;
      if (lookingBack) {
        this._camPos.set(carX - fx * 0.45, carY + 1.32, carZ - fz * 0.45);
        this._camTarget.set(carX - fx * 28, carY + 0.92 + smoothedPitchOffset, carZ - fz * 28);
      } else {
        const posX = carX + fx * hc.forwardZ;
        const posY = carY + hc.heightY;
        const posZ = carZ + fz * hc.forwardZ;
        const lookYaw = carYaw + this.camOrbitYaw;
        this._camPos.set(posX, posY, posZ);
        this._camTarget.set(
          posX + Math.sin(lookYaw) * hc.lookAheadZ,
          carY + hc.lookY - smoothedPitchOffset,
          posZ + Math.cos(lookYaw) * hc.lookAheadZ,
        );
      }
      this.cameraInitialized = true;
    } else {
      // Rock-solid rigidly locked bumper / telemetry camera scaled dynamically to car length
      const halfLen = (CAR_CONFIGS[p.spec.modelKey].targetLength ?? 4.38) * 0.5 + 0.12;
      const smoothedPitchOffset = this.smoothedStableRoadPitch * 0.12 * 18;
      if (lookingBack) {
        this._camPos.set(carX - fx * (halfLen + 0.05), carY + 0.72, carZ - fz * (halfLen + 0.05));
        this._camTarget.set(carX - fx * 28, carY + 0.68 + smoothedPitchOffset, carZ - fz * 28);
      } else {
        const posX = carX + fx * halfLen;
        const posY = carY + 0.68;
        const posZ = carZ + fz * halfLen;
        const lookYaw = carYaw + this.camOrbitYaw;
        this._camPos.set(posX, posY, posZ);
        this._camTarget.set(
          posX + Math.sin(lookYaw) * 28,
          carY + 0.65 - smoothedPitchOffset,
          posZ + Math.cos(lookYaw) * 28,
        );
      }
      this.cameraInitialized = true;
    }
    void lookBackChanged;

    // Normal driving & curb shake intentionally zeroed; only short high-impact crash shake fires
    this.trauma = 0;
    if (this.crashShakeTimer > 0) {
      this.crashShakeTimer = Math.max(0, this.crashShakeTimer - dt);
      const decay = this.crashShakeTimer / 0.28;
      const amp = this.crashShakeAmp * decay * decay;
      const sx = (Math.random() - 0.5) * 2 * amp;
      const sy = (Math.random() - 0.5) * 2 * amp * 0.72;
      const sz = (Math.random() - 0.5) * 2 * amp * 0.65;
      this._camPos.x += sx;
      this._camPos.y += sy;
      this._camPos.z += sz;
      this._camTarget.x += sx * 0.55;
      this._camTarget.y += sy * 0.45;
    }
    const minGameplayClearance = this.cameraMode === 'chase' ? 0.65 : 0.35;
    this.enforceCameraSafety(minGameplayClearance, carY, p.trackHintIndex);
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camTarget);
  }

  private updateSunFollow(pos: THREE.Vector3, yaw: number): void {
    // Tight texel-snapped directional shadow frustum (±35–40 m) centered ahead of the player car
    // to eliminate shadow edge swimming across bodywork, curbs, and guardrails
    const rawX = pos.x + Math.sin(yaw) * 10;
    const rawY = pos.y;
    const rawZ = pos.z + Math.cos(yaw) * 10;

    const frustumSize = this.sunLight.shadow.camera.right - this.sunLight.shadow.camera.left;
    const mapRes = Math.max(256, this.sunLight.shadow.mapSize.width);
    const texelSize = frustumSize / mapRes;

    // Build orthonormal light basis without per-frame allocations
    this._sunRight.crossVectors(this._sunWorldUp, this.currentSunDir);
    if (this._sunRight.lengthSq() < 1e-6) {
      this._sunRight.set(1, 0, 0);
    } else {
      this._sunRight.normalize();
    }
    this._sunUp.crossVectors(this.currentSunDir, this._sunRight).normalize();

    const dotR = rawX * this._sunRight.x + rawY * this._sunRight.y + rawZ * this._sunRight.z;
    const dotU = rawX * this._sunUp.x + rawY * this._sunUp.y + rawZ * this._sunUp.z;
    const dotF = rawX * this.currentSunDir.x + rawY * this.currentSunDir.y + rawZ * this.currentSunDir.z;

    const snapR = Math.floor(dotR / texelSize) * texelSize;
    const snapU = Math.floor(dotU / texelSize) * texelSize;

    const snappedX = this._sunRight.x * snapR + this._sunUp.x * snapU + this.currentSunDir.x * dotF;
    const snappedY = this._sunRight.y * snapR + this._sunUp.y * snapU + this.currentSunDir.y * dotF;
    const snappedZ = this._sunRight.z * snapR + this._sunUp.z * snapU + this.currentSunDir.z * dotF;

    this.sunLight.position.set(
      snappedX + this.currentSunDir.x * 115,
      snappedY + this.currentSunDir.y * 115,
      snappedZ + this.currentSunDir.z * 115,
    );
    this.sunLight.target.position.set(snappedX, snappedY, snappedZ);
    this.sunLight.target.updateMatrixWorld();
  }

  // --- Main Loop & Software-WebGL Pacing ---

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const tTickStart = now;
    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    this.lastFrameMs = rawDt * 1000;
    this.fpsFrameCount++;
    if (this.fpsWindowStartMs === 0) {
      this.fpsWindowStartMs = now;
    } else if (now - this.fpsWindowStartMs >= 250) {
      this.currentFps = Math.round((this.fpsFrameCount * 1000) / (now - this.fpsWindowStartMs));
      this.fpsFrameCount = 0;
      this.fpsWindowStartMs = now;
      if (typeof window !== 'undefined') {
        const useComposerNow = Boolean(
          this.composer && (this.bloomPass?.enabled || this.radialBlurPass?.enabled),
        );
        let shadowCasters = 0;
        this.carRigs.forEach((rig) => {
          if (!rig.root.visible) return;
          rig.root.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh && obj.visible && obj.castShadow) {
              shadowCasters++;
            }
          });
        });
        const profile = {
          fps: this.currentFps,
          frameMs: Math.round(this.lastFrameMs * 100) / 100,
          simMs: Math.round(this.lastSimMs * 100) / 100,
          renderCpuMs: Math.round(this.lastRenderCpuMs * 100) / 100,
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          textures: this.renderer.info.memory.textures,
          geometries: this.renderer.info.memory.geometries,
          programs: this.renderer.info.programs?.length ?? 0,
          useComposer: useComposerNow,
          bloomEnabled: Boolean(this.bloomPass?.enabled),
          radialBlurEnabled: Boolean(this.radialBlurPass?.enabled),
          shadowEnabled: this.sunLight.castShadow,
          shadowMapSize: this.sunLight.shadow.mapSize.width,
          shadowCasters,
          canvasW: this.renderer.domElement.width,
          canvasH: this.renderer.domElement.height,
          dpr: Math.round(this.appliedPixelRatio * 100) / 100,
          carId: this.selectedCarId,
          cameraMode: this.cameraMode,
          timeOfDay: this.timeOfDay,
        };
        (window as unknown as Record<string, unknown>).__APEX_PROFILE__ = profile;
        if (typeof document !== 'undefined' && document.body) {
          document.body.setAttribute('data-apex-profile', JSON.stringify(profile));
        }
      }
    }
    const dt = Math.min(Math.max(rawDt, 0.001), MAX_FRAME_DT);

    // Zero-GPU idle on Step 1 Track Select (2D SVG carousel handles all visuals)
    if (this.phase === 'title' && this.titleMenuStep === 'track') {
      if (this.isSoftwareGl) {
        this.frameId = window.setTimeout(this.tick, 80);
      } else {
        this.frameId = requestAnimationFrame(this.tick);
      }
      return;
    }

    // Strict loop ordering:
    // 1) Fixed-timestep physics steps (including AI cool-down lap after race finish!)
    if (this.phase === 'playing' || this.phase === 'gameover') {
      this.stepSimulation(dt);
    }

    // 2) Visual car mesh interpolation (position + quaternion) + shadow/headlight sync
    const interpAlpha =
      this.phase === 'playing' || this.phase === 'gameover'
        ? THREE.MathUtils.clamp(this.physicsAccumulator / FIXED_DT, 0, 1)
        : 1;
    this.interpolateVehicleMeshes(interpAlpha, dt);

    // 2b) Update Dynamic 3D Racing Line (all circuits incl. Spa & Hungaroring!) & Time-Trial Ghost replay
    const player = this.getPlayer();
    const activeLine = this.getActiveRacingLine();
    if (this.phase === 'playing' && player) {
      const gripDenom = player.spec.drivetrain === 'AWD' ? 1.56 : 1.48;
      const gripScale = Math.max(0.82, Math.min(1.06, Math.sqrt(player.spec.tireGripPeak / gripDenom)));
      activeLine?.update(player.trackT, player.speedMs, gripScale);

      if (!this.isGlbCircuitMode() && this.raceMode === 'timeattack' && this.ghostRecording) {
        const pProg = this.session.racers.find((r) => r.isPlayer);
        const lapElapsed = Math.max(0, this.session.elapsedSec - (pProg?.currentLapStartSec ?? 0));
        const gPose = sampleGhostPose(this.ghostRecording, lapElapsed);
        if (gPose) {
          this.ghostMesh.setVisible(true);
          this.ghostMesh.setPose(gPose.x, gPose.y, gPose.z, gPose.yaw, gPose.roadPitch);
          const dist = Math.hypot(gPose.x - player.x, gPose.z - player.z);
          this.ghostMesh.setOpacity(dist < 4.5 ? Math.max(0.07, 0.30 * (dist / 4.5)) : 0.30);
        } else {
          this.ghostMesh.setVisible(false);
        }
      } else {
        this.ghostMesh.setVisible(false);
      }
    } else if (this.ghostMesh.group.visible) {
      this.ghostMesh.setVisible(false);
    }

    // 3) Update camera strictly from the final interpolated mesh pose, then render
    this.updateCamera(dt);
    this.updateRadialMotionBlur(dt);
    this.skyDome.mesh.position.copy(this.camera.position);
    this.effects.update(dt);
    const useComposer = Boolean(
      this.composer && (this.bloomPass?.enabled || this.radialBlurPass?.enabled),
    );
    const tRenderStart = performance.now();
    this.lastSimMs = tRenderStart - tTickStart;
    this.renderer.info.reset();
    if (useComposer) {
      this.composer!.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.lastRenderCpuMs = performance.now() - tRenderStart;

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private stepSimulation(dt: number): void {
    // Hitstop pauses vehicle physics briefly on heavy impacts while camera shake keeps running
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.physicsAccumulator = 0;
      return;
    }

    const player = this.getPlayer();
    const playerCtrl = this.readPlayerControls();

    // 5-light FIA start signal countdown (all cars stay locked on the grid while player can rev engine!)
    if (this.phase === 'playing' && this.startCountdownRemaining > 0) {
      this.startCountdownRemaining = Math.max(0, this.startCountdownRemaining - dt);
      const elapsed = 3.75 - this.startCountdownRemaining;
      const lit = elapsed < 0.15 ? 0 : Math.min(5, Math.floor((elapsed - 0.15) / 0.60) + 1);
      if (lit > this.startLightsLit) {
        this.startLightsLit = lit;
        this.audio.playStartBeep(false);
        this.callbacks.onStartLightsChange?.({ active: true, redLights: lit, goFlash: false });
      }
      // Allow revving engine cleanly on grid without moving
      player.throttleApplied = playerCtrl.throttle;
      const targetRev =
        player.spec.idleRpm +
        playerCtrl.throttle * (player.spec.redlineRpm * 0.86 - player.spec.idleRpm);
      player.rpm += (targetRev - player.rpm) * (1 - Math.exp(-10 * dt));
      const afi = this.audioFrameInput;
      afi.dt = dt;
      afi.rpm = player.rpm;
      afi.maxRpm = player.spec.maxRpm;
      afi.throttle = player.throttleApplied;
      afi.tireSlipIntensity = 0;
      afi.onGravel = false;
      afi.speedKmh = 0;
      afi.onCurb = false;
      afi.bodyStyle = player.spec.bodyStyle;
      afi.modelKey = player.spec.modelKey;
      afi.soundProfile = CAR_CONFIGS[player.spec.modelKey].soundProfile;
      afi.slipstreamFactor = 0;
      afi.cameraMode = this.cameraMode;
      afi.gear = player.gear;
      afi.surface = player.surface;
      afi.brakeApplied = playerCtrl.brake;
      afi.shiftCutActive = false;
      afi.revLimiterActive = false;
      afi.wheelLockIntensity = 0;
      afi.wheelSpinIntensity = 0;
      afi.wallScrapeIntensity = 0;
      this.populateAiProximityAudio(player);
      this.audio.updateFrame(afi);
      if (this.startCountdownRemaining <= 0) {
        this.audio.playStartBeep(true);
        this.startGoFlashTimer = 0.9;
        this.callbacks.onStartLightsChange?.({ active: true, redLights: 0, goFlash: true });
      }
      this.emitTelemetry(false);
      return;
    }

    if (this.startGoFlashTimer > 0) {
      this.startGoFlashTimer = Math.max(0, this.startGoFlashTimer - dt);
      if (this.startGoFlashTimer <= 0) {
        this.callbacks.onStartLightsChange?.({ active: false, redLights: 0, goFlash: false });
      }
    }

    // Reset per-frame latches once before fixed-timestep substeps
    for (const v of this.vehicles) {
      v.lastImpactIntensity = 0;
      v.lastImpactSpeedMs = 0;
      v.impactKind = 'none';
      v.justShifted = false;
      v.backfirePulse = Math.max(0, v.backfirePulse - dt * 5);
    }
    this.damageDeformCooldown = Math.max(0, this.damageDeformCooldown - dt);
    let bestPlayerImpactSpeed = 0;
    let bestPlayerImpactIntensity = 0;
    let bestPlayerImpactKind: AudioImpactKind = 'none';
    let bestImpactWX = player.x;
    let bestImpactWY = player.y + 0.55;
    let bestImpactWZ = player.z;
    let bestImpactLX = 0;
    let bestImpactLY = 0.55;
    let bestImpactLZ = 0;
    let bestImpactDirX = 0;
    let bestImpactDirY = 0;
    let bestImpactDirZ = -1;
    applyManualShiftEdges(player, playerCtrl, this.assists);

    // 1 & 2. Fixed 120 Hz accumulator loop for physics + car-to-car collisions
    this.physicsAccumulator = Math.min(
      this.physicsAccumulator + dt,
      FIXED_DT * HANDLING_CONFIG.timing.maxSubstepsPerFrame,
    );
    let substeps = 0;
    let frameAbs = false;
    let frameTcs = false;
    let frameEsc = false;
    let frameRevLimiter = false;
    let frameShiftCut = false;
    let frameWheelLock = 0;
    let frameWheelSpin = 0;
    let frameWallScrape = 0;

    while (
      this.physicsAccumulator >= FIXED_DT &&
      substeps < HANDLING_CONFIG.timing.maxSubstepsPerFrame
    ) {
      this.copyCurrToPrevPoses();
      updateVehicleSlipstreams(this.vehicles, FIXED_DT);

      const playerProg = this.session.racers.find((r) => r.isPlayer);
      const isCoolDown = this.phase === 'gameover';
      const activeTrack = this.getActiveTrack();
      const openWorldCollider = this.getActiveGlbCircuitWorld()?.collider;
      for (const v of this.vehicles) {
        if (v.isPlayer && !isCoolDown) {
          stepVehicleSubstep(v, playerCtrl, activeTrack, this.assists, FIXED_DT, openWorldCollider);
          // Drive-to-Train: record clean player telemetry once past the starting grid line
          const waitingForStartLine =
            playerProg !== undefined &&
            playerProg.lap === 1 &&
            playerProg.maxCheckpointPassed === 0 &&
            v.trackT > 0.7;
          if (this.phase === 'playing' && this.startCountdownRemaining <= 0 && !waitingForStartLine) {
            const playerOffTrack =
              v.surface === 'gravel' ||
              v.surface === 'grass' ||
              Math.abs(v.lateralOffset) > activeTrack.trackHalfWidth + 1.1;
            this.aiRefLapRecorder.recordSample({
              t: v.trackT,
              lateralOffset: v.lateralOffset,
              speedMs: v.speedMs,
              brake: v.brakeApplied,
              throttle: v.throttleApplied,
              offTrack: playerOffTrack,
              wrongWay: v.wrongWay,
            });
          }
          if (this.isRecordingLine && this.recordedLinePts.length > 0) {
            const last = this.recordedLinePts[this.recordedLinePts.length - 1];
            const dist = Math.hypot(v.x - last.x, v.z - last.z);
            if (dist >= RECORD_SAMPLE_SPACING_M) {
              this.recordedLinePts.push({
                x: Number(v.x.toFixed(2)),
                y: Number(v.y.toFixed(2)),
                z: Number(v.z.toFixed(2)),
              });
              this.recordedLineDistM += dist;
              this.emitLineRecordState();
            }
          }
        } else {
          const profile = AI_PROFILES_BY_CAR[v.spec.modelKey];
          const aiProg = this.session.racers.find((r) => r.id === v.id);
          const gapToPlayerMeters =
            aiProg && playerProg
              ? (aiProg.totalProgress - playerProg.totalProgress) * activeTrack.totalLength
              : 0;
          const aiCtrl = computeAiControls(v, profile, activeTrack, this.vehicles, {
            dt: FIXED_DT,
            difficulty: isCoolDown ? 'easy' : this.aiDifficulty,
            gapToPlayerMeters: isCoolDown ? 0 : gapToPlayerMeters,
            openWorld: openWorldCollider,
            referenceLap: isCoolDown ? null : this.getAiReferenceLapForCar(v.spec.id),
          });
          stepVehicleSubstep(
            v,
            aiCtrl,
            activeTrack,
            { abs: true, tcs: true, esc: true, transmission: 'auto' },
            FIXED_DT,
            openWorldCollider,
          );
        }
      }

      for (let i = 0; i < this.vehicles.length; i++) {
        for (let j = i + 1; j < this.vehicles.length; j++) {
          const va = this.vehicles[i];
          const vb = this.vehicles[j];
          const intensity = resolveCarToCarCollision(va, vb, this.carContactScratch);
          if (intensity > 0 && (va.isPlayer || vb.isPlayer)) {
            const c = this.carContactScratch;
            if (c.impactSpeedMs > bestPlayerImpactSpeed) {
              bestPlayerImpactSpeed = c.impactSpeedMs;
              bestPlayerImpactIntensity = Math.max(bestPlayerImpactIntensity, intensity);
              bestPlayerImpactKind = 'car';
              bestImpactWX = c.worldX;
              bestImpactWY = c.worldY;
              bestImpactWZ = c.worldZ;
              const pCar = va.isPlayer ? va : vb;
              const pSin = Math.sin(pCar.heading);
              const pCos = Math.cos(pCar.heading);
              // Push direction INTO the player's chassis
              const wnX = va.isPlayer ? -c.nx : c.nx;
              const wnZ = va.isPlayer ? -c.nz : c.nz;
              bestImpactDirX = wnX * pCos - wnZ * pSin;
              bestImpactDirY = 0;
              bestImpactDirZ = wnX * pSin + wnZ * pCos;
              if (va.isPlayer) {
                bestImpactLX = c.localAX;
                bestImpactLY = c.localAY;
                bestImpactLZ = c.localAZ;
              } else {
                bestImpactLX = c.localBX;
                bestImpactLY = c.localBY;
                bestImpactLZ = c.localBZ;
              }
            }
          }
        }
      }

      for (const v of this.vehicles) {
        this.syncPoseSnapshot(v, false);
      }

      if (player.absActive) frameAbs = true;
      if (player.tcsActive) frameTcs = true;
      if (player.escActive) frameEsc = true;
      if (player.revLimiterActive) frameRevLimiter = true;
      if (player.shiftCutActive) frameShiftCut = true;
      if (player.wheelLockIntensity > frameWheelLock) frameWheelLock = player.wheelLockIntensity;
      if (player.wheelSpinIntensity > frameWheelSpin) frameWheelSpin = player.wheelSpinIntensity;
      if (player.wallScrapeIntensity > frameWallScrape) frameWallScrape = player.wallScrapeIntensity;

      this.physicsAccumulator -= FIXED_DT;
      substeps++;
    }

    if (substeps > 0) {
      player.absActive = frameAbs;
      player.tcsActive = frameTcs;
      player.escActive = frameEsc;
      player.revLimiterActive = frameRevLimiter;
      player.shiftCutActive = frameShiftCut;
      player.wheelLockIntensity = frameWheelLock;
      player.wheelSpinIntensity = frameWheelSpin;
      player.wallScrapeIntensity = frameWallScrape;
    }

    // Emit continuous fading ribbon skidmarks, subtle drift smoke & rear diffuser sparks
    this.smokeEmitAccum += dt;
    this.sparkEmitCooldown = Math.max(0, this.sparkEmitCooldown - dt);
    const smokeInterval =
      this.gameSettings.particleQuality === 'high' ? 0.028 : 0.045;
    const emitSmokeNow =
      this.gameSettings.particleQuality !== 'off' && this.smokeEmitAccum >= smokeInterval;
    if (emitSmokeNow) this.smokeEmitAccum = 0;

    for (const v of this.vehicles) {
      const sinH = Math.sin(v.heading);
      const cosH = Math.cos(v.heading);
      const rx = -cosH;
      const rz = sinH;
      const frontZ = v.spec.wheelbaseM * (1 - v.spec.frontWeightBias);
      const rearZ = -v.spec.wheelbaseM * v.spec.frontWeightBias;
      const halfT = v.spec.trackWidthM * 0.48;
      const travelAngle = Math.atan2(v.vx, v.vz);
      const offroad = v.surface === 'gravel' || v.surface === 'grass';
      const driftActive = Math.abs(v.driftAngleDeg) > 8 && v.speedKmh > 30;
      const hardBrake = v.brakeApplied > 0.65 && v.speedKmh > 40;

      const wheelMeta: ReadonlyArray<{ idx: number; zOff: number; side: number }> = [
        { idx: 0, zOff: frontZ, side: 1 },  // FL
        { idx: 1, zOff: frontZ, side: -1 }, // FR
        { idx: 2, zOff: rearZ, side: 1 },   // RL
        { idx: 3, zOff: rearZ, side: -1 },  // RR
      ];
      for (const wm of wheelMeta) {
        const skidding = v.wheels[wm.idx].skidding;
        const isRear = wm.idx >= 2;
        const wx = v.x + sinH * wm.zOff + rx * wm.side * halfT;
        const wz = v.z + cosH * wm.zOff + rz * wm.side * halfT;

        const ribbonActive =
          v.surface === 'asphalt' &&
          v.speedMs > 4 &&
          (skidding || (isRear && (driftActive || hardBrake)));
        const skidStrength = Math.max(
          v.tireSlipIntensity,
          driftActive ? Math.min(1, Math.abs(v.driftAngleDeg) / 28) : 0,
          hardBrake ? 0.65 : 0,
        );
        this.effects.stampSkidRibbon(
          `${v.id}-${wm.idx}`,
          wx,
          v.y,
          wz,
          travelAngle,
          isRear ? 0.30 : 0.25,
          skidStrength,
          ribbonActive,
        );

        if (emitSmokeNow && v.speedMs > 4.5) {
          const driftMag = Math.abs(v.driftAngleDeg);
          const rearSlide =
            isRear &&
            (driftMag > 7.5 ||
              v.tireSlipIntensity > 0.32 ||
              (v.wheelSpinIntensity > 0.35 && v.speedKmh > 15));
          const brakeLockSmoke =
            v.surface === 'asphalt' &&
            v.brakeApplied > 0.72 &&
            v.speedKmh > 55 &&
            (skidding || v.wheelLockIntensity > 0.16 || v.tireSlipIntensity > 0.25);
          const offroadDust = offroad && isRear && v.speedMs > 10;

          if (rearSlide || brakeLockSmoke || offroadDust) {
            const dustColor =
              v.surface === 'gravel'
                ? 0x736a5e
                : v.surface === 'grass'
                  ? 0x5d5b4e
                  : 0xe2e6ee;
            const smokeIntensity = offroadDust
              ? Math.min(1, 0.45 + v.speedMs / 55)
              : Math.min(
                  1,
                  Math.max(
                    rearSlide ? Math.max((driftMag - 5) / 22, v.tireSlipIntensity * 1.15, v.wheelSpinIntensity * 0.9) : 0,
                    brakeLockSmoke ? Math.max(0.38, v.wheelLockIntensity * 1.1, v.tireSlipIntensity * 0.95) : 0,
                  ),
                );
            this.effects.emitSmoke(
              wx,
              v.y + 0.18,
              wz,
              -v.vx * 0.12 + (Math.random() - 0.5) * 0.85,
              0.44 + Math.random() * 0.36 + smokeIntensity * 0.22,
              -v.vz * 0.12 + (Math.random() - 0.5) * 0.85,
              dustColor,
              smokeIntensity,
            );
          }
        }
      }

      // Rear diffuser titanium sparks at high speed on heavy compression or curb strikes
      if (
        v.isPlayer &&
        this.gameSettings.particleQuality !== 'off' &&
        this.sparkEmitCooldown <= 0 &&
        v.speedKmh > 140 &&
        (v.surface === 'curb' || Math.abs(v.roadPitchVel) > 0.28 || Math.abs(v.bodyPitchVel) > 0.22)
      ) {
        this.sparkEmitCooldown = 0.045;
        this.effects.emitDiffuserSparks(
          v.x - sinH * 2.12,
          v.y + 0.14,
          v.z - cosH * 2.12,
          v.vx,
          v.vz,
          this.gameSettings.particleQuality === 'high' ? 8 : 5,
        );
      }
    }

    // Capture strongest barrier hit if stronger than car-to-car hit this frame
    if (player.lastImpactSpeedMs > bestPlayerImpactSpeed) {
      bestPlayerImpactSpeed = player.lastImpactSpeedMs;
      bestPlayerImpactIntensity = Math.max(bestPlayerImpactIntensity, player.lastImpactIntensity);
      bestPlayerImpactKind = player.impactKind !== 'none' ? player.impactKind : 'wall';
      bestImpactWX = player.lastImpactWorldX;
      bestImpactWY = player.lastImpactWorldY;
      bestImpactWZ = player.lastImpactWorldZ;
      bestImpactLX = player.lastImpactLocalX;
      bestImpactLY = player.lastImpactLocalY;
      bestImpactLZ = player.lastImpactLocalZ;
      bestImpactDirX = -bestImpactLX;
      bestImpactDirY = 0.05;
      bestImpactDirZ = -bestImpactLZ;
    }

    // 4. Player impact juice (localized vertex dents >25 km/h, exact-point sparks, crash shake, metallic crunch audio)
    if (bestPlayerImpactIntensity > 0.14 || bestPlayerImpactSpeed > 6.94) {
      const hitInt = Math.max(bestPlayerImpactIntensity, Math.min(1, bestPlayerImpactSpeed / 15));
      this.trauma = Math.min(1, this.trauma + hitInt * 0.72);
      this.crashShakeTimer = 0.28;
      this.crashShakeAmp = Math.min(0.24, hitInt * 0.22);
      this.audio.playImpact(hitInt, bestPlayerImpactSpeed, bestPlayerImpactKind);
      if (this.gameSettings.particleQuality !== 'off') {
        this.effects.emitImpactSparks(
          bestImpactWX,
          bestImpactWY - 0.42,
          bestImpactWZ,
          this.gameSettings.particleQuality === 'high' ? 22 : 14,
        );
      }
      if (bestPlayerImpactSpeed > 6.94 && this.damageDeformCooldown <= 0) {
        this.damageDeformCooldown = 0.16;
        const pRig = this.carRigs.get(player.id);
        pRig?.deformAtLocalPoint?.(
          bestImpactLX,
          bestImpactLY,
          bestImpactLZ,
          bestImpactDirX,
          bestImpactDirY,
          bestImpactDirZ,
          bestPlayerImpactSpeed,
        );
      }
    }

    // Engine-bay smoke above 60% damage
    if (player.damage > 0.60 && this.gameSettings.particleQuality !== 'off') {
      this.engineSmokeAccum += dt;
      if (this.engineSmokeAccum >= 0.095) {
        this.engineSmokeAccum = 0;
        const pSin = Math.sin(player.heading);
        const pCos = Math.cos(player.heading);
        this.effects.emitEngineSmoke(
          player.x + pSin * 1.45,
          player.y + 0.78,
          player.z + pCos * 1.45,
          player.vx * 0.22 + (Math.random() - 0.5) * 0.55,
          1.35 + Math.random() * 0.55,
          player.vz * 0.22 + (Math.random() - 0.5) * 0.55,
        );
      }
    } else {
      this.engineSmokeAccum = 0;
    }
    if (player.justShifted) {
      const isDownshift = player.gear < this.prevPlayerGear && player.gear > 0;
      const rpmNorm = Math.max(0, Math.min(1, player.rpm / Math.max(1000, player.spec.maxRpm)));
      this.audio.playShiftPop(
        isDownshift,
        rpmNorm,
        player.spec.modelKey,
        player.throttleApplied,
        CAR_CONFIGS[player.spec.modelKey].soundProfile,
      );
    }
    this.prevPlayerGear = player.gear;

    // 5. Update race state, checkpoints, laps, drift scoring (works on ALL tracks incl. Hungaroring & Spa!)
    this.raceProgressInput.length = this.vehicles.length;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      let slot = this.raceProgressInput[i];
      if (!slot) {
        slot = { id: v.id, t: v.trackT };
        this.raceProgressInput[i] = slot;
      } else {
        slot.id = v.id;
        slot.t = v.trackT;
      }
    }
    const raceResult = updateRaceSession(
      this.session,
      this.raceProgressInput,
      {
        isDrifting: player.isDrifting,
        driftAngleDeg: player.driftAngleDeg,
        speedMs: player.speedMs,
        onAsphalt: player.surface === 'asphalt' || player.surface === 'curb',
      },
      player.spec.name,
      dt,
      this.storedBestLap,
    );

    if (raceResult.bestLapImproved) {
      const pRec = this.session.racers.find((r) => r.isPlayer);
      if (pRec?.bestLapTimeSec !== null && pRec?.bestLapTimeSec !== undefined) {
        this.storedBestLap = pRec.bestLapTimeSec;
        saveBestLapRecord(pRec.bestLapTimeSec, this.getBestLapTrackKey());
      }
    }

    if (raceResult.lapCompletedByPlayer) {
      const pRec = this.session.racers.find((r) => r.isPlayer);
      const committedRef = this.aiRefLapRecorder.commitLap({
        trackId: this.getBestLapTrackKey(),
        carSpecId: player.spec.id,
        lapTimeSec: pRec?.lastLapTimeSec ?? 0,
        maxAbsLateralOffset: this.getActiveTrack().trackHalfWidth * 0.72,
      });
      if (committedRef) {
        const { saved } = saveAiReferenceLapIfFaster(committedRef);
        if (saved) {
          this.refreshActiveAiReferenceLaps();
        }
      }
    }

    if (!this.isGlbCircuitMode()) {
      // Record Time-Trial ghost pose samples during active play
      if (this.phase === 'playing' && this.raceMode === 'timeattack') {
        const pRec = this.session.racers.find((r) => r.isPlayer);
        const lapElapsed = Math.max(0, this.session.elapsedSec - (pRec?.currentLapStartSec ?? 0));
        this.ghostRecorder.record(lapElapsed, player.x, player.y, player.z, player.heading, player.roadPitchRad);
      }

      if (this.raceMode === 'timeattack' && raceResult.lapCompletedByPlayer) {
        const pRec = this.session.racers.find((r) => r.isPlayer);
        const committed = this.ghostRecorder.commit(
          this.selectedTrackId,
          player.spec.modelKey,
          pRec?.lastLapTimeSec ?? 0,
        );
        if (committed && (raceResult.bestLapImproved || !this.ghostRecording)) {
          this.ghostRecording = committed;
          saveGhostRecording(committed);
        }
      }
    }

    if (raceResult.raceJustFinished && this.session.finishSnapshot) {
      this.audio.playLapChime(true);
      this.rebuildTvCameras();
      this.activeTvCamIdx = selectInitialTvCameraIndex(
        this.tvCameras,
        player.trackT,
        this.getActiveTrack().totalLength,
      );
      this.tvCamCutLock = 1.6;
      this.camera.up.set(0, 1, 0);
      this.setPhase('gameover');
      this.callbacks.onFinish(this.session.finishSnapshot);
    } else if (raceResult.lapCompletedByPlayer) {
      this.audio.playLapChime(false);
    }

    // 6. Continuous multi-layer 0-GC audio coupled to real tire slip, surface, shift/limiter & AI proximity
    const driftSlipFactor =
      player.surface === 'asphalt' || player.surface === 'curb'
        ? Math.min(1, Math.max(0, (Math.abs(player.driftAngleDeg) - 4) / 26))
        : 0;
    const tireSlipAudio =
      player.speedMs > 5
        ? Math.max(
            player.tireSlipIntensity,
            driftSlipFactor,
            player.surface === 'gravel' ? Math.min(1, player.speedMs / 25) : 0,
          )
        : 0;
    const afi = this.audioFrameInput;
    afi.dt = dt;
    afi.rpm = player.rpm;
    afi.maxRpm = player.spec.maxRpm;
    afi.throttle = player.throttleApplied;
    afi.tireSlipIntensity = tireSlipAudio;
    afi.onGravel = player.surface === 'gravel' || player.surface === 'grass';
    afi.speedKmh = player.speedKmh;
    afi.onCurb = player.surface === 'curb';
    afi.bodyStyle = player.spec.bodyStyle;
    afi.modelKey = player.spec.modelKey;
    afi.soundProfile = CAR_CONFIGS[player.spec.modelKey].soundProfile;
    afi.slipstreamFactor = player.slipstreamFactor;
    afi.cameraMode = this.cameraMode;
    afi.gear = player.gear;
    afi.surface = player.surface;
    afi.brakeApplied = player.brakeApplied;
    afi.shiftCutActive = player.shiftCutActive;
    afi.revLimiterActive = player.revLimiterActive;
    afi.wheelLockIntensity = player.wheelLockIntensity;
    afi.wheelSpinIntensity = player.wheelSpinIntensity;
    afi.wallScrapeIntensity = player.wallScrapeIntensity;
    this.populateAiProximityAudio(player);
    this.audio.updateFrame(afi);

    // 7. Emit throttled HUD telemetry (~24 Hz; forced immediately on lap/race events)
    this.emitTelemetry(raceResult.raceJustFinished || raceResult.lapCompletedByPlayer);
  }

  private emitTelemetry(force = false): void {
    const nowMs = performance.now();
    if (!force && nowMs - this.lastTelemetryEmitMs < 42) {
      return;
    }
    this.lastTelemetryEmitMs = nowMs;

    if (
      this.phase !== 'title' &&
      this.isGlbCircuitMode() &&
      (this.timeOfDay === 'night' || this.timeOfDay === 'golden')
    ) {
      this.syncVenueNightLights();
    }

    const p = this.getPlayer();
    const pProg = this.session.racers.find((r) => r.isPlayer);

    this.minimapBuffer.length = 0;
    for (const v of this.vehicles) {
      this.minimapBuffer.push({
        x: v.x,
        z: v.z,
        heading: v.heading,
        isPlayer: v.isPlayer,
        color: v.spec.primaryColor,
      });
    }

    // Populate live race standings with approximate time gaps relative to player
    this.standingsBuffer.length = 0;
    const playerProgVal = pProg?.totalProgress ?? 0;
    const refSpeedMs = Math.max(26, p.speedMs * 0.7 + 14);
    this.sortedRacersScratch.length = this.session.racers.length;
    for (let i = 0; i < this.session.racers.length; i++) {
      this.sortedRacersScratch[i] = this.session.racers[i];
    }
    this.sortedRacersScratch.sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTimeSec ?? 9999) - (b.finishTimeSec ?? 9999);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    const activeTrackLength = this.getActiveTrack().totalLength;
    for (const r of this.sortedRacersScratch) {
      const v = this.vehicles.find((veh) => veh.id === r.id);
      const gapMeters = (r.totalProgress - playerProgVal) * activeTrackLength;
      this.standingsBuffer.push({
        name: r.name,
        isPlayer: r.isPlayer,
        gapSec: r.isPlayer ? 0 : gapMeters / refSpeedMs,
        color: v?.spec.primaryColor ?? '#38bdf8',
      });
    }

    const currentLapSec = Math.max(0, this.session.elapsedSec - (pProg?.currentLapStartSec ?? 0));

    // Update live 3D cockpit Bosch display (~25 Hz throttled) only when interior camera is active
    if (this.cameraMode === 'cockpit' || this.cameraMode === 'dash') {
      const pRig = this.carRigs.get(p.id);
      pRig?.cockpitDisplay?.update(
        {
          rpm: p.rpm,
          redlineRpm: p.spec.redlineRpm,
          maxRpm: p.spec.maxRpm,
          gear: p.gear,
          speedKmh: p.speedKmh,
          speedUnit: this.gameSettings.speedUnit,
          throttle: p.throttleApplied,
          brake: p.brakeApplied,
          currentLapSec,
          lap: pProg?.lap ?? 1,
          totalLaps: this.session.totalLaps,
          position: this.session.playerPosition,
          totalRacers: this.session.racers.length,
          absEnabled: this.assists.abs,
          absActive: p.absActive,
          tcsEnabled: this.assists.tcs,
          tcsActive: p.tcsActive,
        },
        performance.now(),
      );
    }

    this.callbacks.onTelemetry({
      fps: this.currentFps,
      speedKmh: p.speedKmh,
      rpm: p.rpm,
      redlineRpm: p.spec.redlineRpm,
      maxRpm: p.spec.maxRpm,
      gear: p.gear,
      throttle: p.throttleApplied,
      brake: p.brakeApplied,
      accelLongG: p.accelLong / 9.81,
      accelLatG: p.accelLat / 9.81,
      driftAngleDeg: p.driftAngleDeg,
      isDrifting: p.isDrifting,
      driftCombo: Math.round(this.session.driftCurrentCombo),
      driftMultiplier: this.session.driftMultiplier,
      driftTotalScore: this.session.driftTotalScore,
      absActive: p.absActive,
      tcsActive: p.tcsActive,
      escActive: p.escActive,
      wrongWay: p.wrongWay,
      damagePct: Math.round(Math.max(0, Math.min(1, p.damage)) * 100),
      steerNormalized: p.steerAngleRad / Math.max(0.01, p.spec.maxSteerAngleRad),
      steerAuthority: p.steerAuthority,
      surface: p.surface,
      lap: pProg?.lap ?? 1,
      totalLaps: this.session.totalLaps,
      position: this.session.playerPosition,
      totalRacers: this.session.racers.length,
      currentLapSec,
      bestLapSec: pProg?.bestLapTimeSec ?? this.storedBestLap,
      bannerText: this.session.lastLapBannerText,
      hasGhost: this.raceMode === 'timeattack' && this.ghostRecording !== null,
      circuitSector: this.getActiveGlbCircuitWorld()?.collider.getDistrictName(p.x, p.z) ?? null,
      glbCircuitMinimap: this.getActiveGlbCircuitWorld()?.getMinimapSnapshot() ?? null,
      standings: this.standingsBuffer,
      racersMinimap: this.minimapBuffer,
    });
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    cancelAnimationFrame(this.paintApplyRafId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('pointerdown', this.handleFirstUserGesture);
    window.removeEventListener('touchstart', this.handleFirstUserGesture);
    window.removeEventListener('keydown', this.handleFirstUserGesture);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    this.clearCarRigs();
    this.glbRigCache.forEach((rig) => rig.dispose());
    this.glbRigCache.clear();
    this.topDownMapCache.clear();
    this.trackWorld.dispose();
    for (const key of GLB_CIRCUIT_ORDER) {
      this.glbCircuitWorlds[key]?.dispose();
      this.glbCircuitRacingLines[key]?.dispose();
    }
    this.glbCircuitWorlds = {};
    this.glbCircuitRacingLines = {};
    this.racingLine.dispose();
    this.ghostMesh.dispose();
    this.skyDome.dispose();
    const disposedEnvs = new Set<THREE.WebGLRenderTarget>();
    this.envRenderTargets.forEach((rt) => {
      if (!disposedEnvs.has(rt)) {
        disposedEnvs.add(rt);
        rt.dispose();
      }
    });
    this.envRenderTargets.clear();
    if (!disposedEnvs.has(this.envRenderTarget)) {
      this.envRenderTarget.dispose();
    }
    this.studioEnvTarget.dispose();
    this.dayHdri?.dispose();
    this.showroomFloorGeo.dispose();
    this.showroomFloorMat.dispose();
    if (this.composer) {
      for (const pass of this.composer.passes) {
        const disposable = pass as { dispose?: () => void };
        disposable.dispose?.();
      }
    } else {
      this.bloomPass?.dispose();
      this.radialBlurPass?.dispose();
    }
    this.composer?.dispose();
    this.composerTarget?.dispose();
    this.sunLight.shadow.map?.dispose();
    this.textures.dispose();
    this.effects.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
