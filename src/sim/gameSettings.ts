import type { AiDifficulty } from './vehiclePhysics';

export type PerformanceMode = 'fps60' | 'ultra';
export type ResolutionScale = 0.75 | 0.85 | 1.0 | 1.25;
export type ShadowQuality = 'off' | 'medium' | 'high';
export type BloomMode = 'off' | 'subtle' | 'strong';
export type DrawDistanceOption = 700 | 1150 | 1600;
export type CameraPerspective = 'chase' | 'cockpit' | 'dash' | 'hood' | 'bumper' | 'tv';
export type ParticleQuality = 'off' | 'normal' | 'high';
export type TransmissionMode = 'auto' | 'manual';
export type SpeedUnit = 'kmh' | 'mph';

/**
 * 20 user-configurable game, graphics, camera, driving, AI, audio, and HUD settings.
 */
export interface GameSettings {
  // GRAFIK (6)
  performanceMode: PerformanceMode;       // 1
  resolutionScale: ResolutionScale;       // 2
  shadowQuality: ShadowQuality;           // 3
  contactShadowIntensity: number;         // 4 (0..1)
  bloomMode: BloomMode;                   // 5
  drawDistance: DrawDistanceOption;       // 6 (m)
  // KAMERA & EFFEKTE (5)
  motionBlurIntensity: number;            // 7 (0..1)
  baseFov: number;                        // 8 (50..72)
  dynamicFov: boolean;                    // 9
  cameraMode: CameraPerspective;          // 10
  particleQuality: ParticleQuality;       // 11
  // FAHREN & KI (5)
  steerSensitivity: number;               // 12 (0.75..1.35)
  brakePower: number;                     // 13 (0.80..1.35)
  aiDifficulty: AiDifficulty;             // 14
  glbCircuitAiEnabled: boolean;           // 15
  transmission: TransmissionMode;         // 16
  // AUDIO & HUD (4)
  masterVolume: number;                   // 17 (0..1)
  racingLineEnabled: boolean;             // 18
  showFpsCounter: boolean;                // 19
  speedUnit: SpeedUnit;                   // 20
}

export const SETTINGS_STORAGE_KEY = 'apex_horizon_settings_v1';

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  // Grafik
  performanceMode: 'fps60',
  resolutionScale: 1.0,
  shadowQuality: 'high',
  contactShadowIntensity: 1.0,
  bloomMode: 'subtle',
  drawDistance: 1150,
  // Kamera & Effekte
  motionBlurIntensity: 0.20,
  baseFov: 58,
  dynamicFov: true,
  cameraMode: 'chase',
  particleQuality: 'normal',
  // Fahren & KI
  steerSensitivity: 1.0,
  brakePower: 1.0,
  aiDifficulty: 'medium',
  glbCircuitAiEnabled: true,
  transmission: 'auto',
  // Audio & HUD
  masterVolume: 0.85,
  racingLineEnabled: true,
  showFpsCounter: true,
  speedUnit: 'kmh',
};

export const GAME_SETTINGS_COUNT = Object.keys(DEFAULT_GAME_SETTINGS).length;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function loadGameSettings(): GameSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GAME_SETTINGS };
    const p = JSON.parse(raw) as Partial<GameSettings>;
    return {
      performanceMode: p.performanceMode === 'ultra' ? 'ultra' : 'fps60',
      resolutionScale: ([0.75, 0.85, 1.0, 1.25] as const).includes(p.resolutionScale as ResolutionScale)
        ? (p.resolutionScale as ResolutionScale)
        : DEFAULT_GAME_SETTINGS.resolutionScale,
      shadowQuality: (['off', 'medium', 'high'] as const).includes(p.shadowQuality as ShadowQuality)
        ? (p.shadowQuality as ShadowQuality)
        : DEFAULT_GAME_SETTINGS.shadowQuality,
      contactShadowIntensity:
        typeof p.contactShadowIntensity === 'number'
          ? clamp(p.contactShadowIntensity, 0, 1)
          : DEFAULT_GAME_SETTINGS.contactShadowIntensity,
      bloomMode: (['off', 'subtle', 'strong'] as const).includes(p.bloomMode as BloomMode)
        ? (p.bloomMode as BloomMode)
        : DEFAULT_GAME_SETTINGS.bloomMode,
      drawDistance: ([700, 1150, 1600] as const).includes(p.drawDistance as DrawDistanceOption)
        ? (p.drawDistance as DrawDistanceOption)
        : DEFAULT_GAME_SETTINGS.drawDistance,
      motionBlurIntensity:
        typeof p.motionBlurIntensity === 'number'
          ? clamp(p.motionBlurIntensity, 0, 1)
          : DEFAULT_GAME_SETTINGS.motionBlurIntensity,
      baseFov: typeof p.baseFov === 'number' ? clamp(Math.round(p.baseFov), 50, 72) : DEFAULT_GAME_SETTINGS.baseFov,
      dynamicFov: typeof p.dynamicFov === 'boolean' ? p.dynamicFov : DEFAULT_GAME_SETTINGS.dynamicFov,
      cameraMode: (['chase', 'cockpit', 'dash', 'hood', 'bumper', 'tv'] as const).includes(p.cameraMode as CameraPerspective)
        ? (p.cameraMode as CameraPerspective)
        : DEFAULT_GAME_SETTINGS.cameraMode,
      particleQuality: (['off', 'normal', 'high'] as const).includes(p.particleQuality as ParticleQuality)
        ? (p.particleQuality as ParticleQuality)
        : DEFAULT_GAME_SETTINGS.particleQuality,
      steerSensitivity:
        typeof p.steerSensitivity === 'number'
          ? clamp(p.steerSensitivity, 0.75, 1.35)
          : DEFAULT_GAME_SETTINGS.steerSensitivity,
      brakePower:
        typeof p.brakePower === 'number' ? clamp(p.brakePower, 0.80, 1.35) : DEFAULT_GAME_SETTINGS.brakePower,
      aiDifficulty: (['easy', 'medium', 'pro'] as const).includes(p.aiDifficulty as AiDifficulty)
        ? (p.aiDifficulty as AiDifficulty)
        : DEFAULT_GAME_SETTINGS.aiDifficulty,
      glbCircuitAiEnabled:
        typeof p.glbCircuitAiEnabled === 'boolean' ? p.glbCircuitAiEnabled : DEFAULT_GAME_SETTINGS.glbCircuitAiEnabled,
      transmission: p.transmission === 'manual' ? 'manual' : 'auto',
      masterVolume:
        typeof p.masterVolume === 'number' ? clamp(p.masterVolume, 0, 1) : DEFAULT_GAME_SETTINGS.masterVolume,
      racingLineEnabled:
        typeof p.racingLineEnabled === 'boolean' ? p.racingLineEnabled : DEFAULT_GAME_SETTINGS.racingLineEnabled,
      showFpsCounter:
        typeof p.showFpsCounter === 'boolean' ? p.showFpsCounter : DEFAULT_GAME_SETTINGS.showFpsCounter,
      speedUnit: p.speedUnit === 'mph' ? 'mph' : 'kmh',
    };
  } catch {
    return { ...DEFAULT_GAME_SETTINGS };
  }
}

export function saveGameSettings(settings: GameSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}
