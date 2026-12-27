import { useCallback, useEffect, useRef, useState } from 'react';
import { CAR_SPECS } from './sim/carSpecs';
import { AiDifficulty, DrivingAssists } from './sim/vehiclePhysics';
import { DEFAULT_TRACK_ID, TrackId } from './sim/track';
import {
  GamePhase,
  loadBestLapRecord,
  RaceFinishSnapshot,
  RaceMode,
} from './sim/raceState';
import {
  CameraMode,
  LineRecordUiState,
  PerformanceMode,
  PreloadProgress,
  RacingEngine,
  StartLightState,
} from './scene/RacingEngine';
import { PlayerPaintId } from './scene/carModels';
import { TimeOfDayMode } from './scene/skyShader';
import { GLB_CIRCUIT_CONFIGS, isGlbCircuitMode } from './scene/glbCircuitWorld';
import { LanguageCode, loadLanguage, saveLanguage } from './sim/i18n';
import { BootLoadingScreen } from './components/BootLoadingScreen';
import { TitleOverlay } from './components/TitleOverlay';
import { HudRefHandle, RacingHud } from './components/RacingHud';
import { StatusModal } from './components/StatusModal';
import { PhotoModeOverlay } from './components/PhotoModeOverlay';
import { SettingsModal } from './components/SettingsModal';
import {
  DEFAULT_GAME_SETTINGS,
  GameSettings,
  loadGameSettings,
  saveGameSettings,
} from './sim/gameSettings';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const hudRef = useRef<HudRefHandle>(null);

  const [initialUrlParams] = useState(() => {
    if (typeof window === 'undefined') {
      return {
        autostart: false,
        skipCountdown: false,
        timeOfDay: null as TimeOfDayMode | null,
        camera: null as CameraMode | null,
        car: null as string | null,
        track: null as string | null,
        forceFullGraphics: false,
        demoAction: null as 'accel' | 'brake' | 'corner' | null,
        autoFreeze: false,
      };
    }
    const p = new URLSearchParams(window.location.search);
    const todRaw = p.get('timeOfDay');
    const timeOfDay: TimeOfDayMode | null =
      todRaw === 'afternoon' || todRaw === 'golden' || todRaw === 'overcast' || todRaw === 'night'
        ? todRaw
        : null;
    const camRaw = p.get('camera');
    const camera: CameraMode | null =
      camRaw === 'chase' || camRaw === 'cockpit' || camRaw === 'dash' || camRaw === 'hood' || camRaw === 'bumper'
        ? camRaw
        : null;
    const carRaw = p.get('car');
    const matchedCar = carRaw
      ? (CAR_SPECS.find((c) => c.id === carRaw || c.modelKey === carRaw)?.id ?? null)
      : null;
    const demoRaw = p.get('demoAction');
    const demoAction: 'accel' | 'brake' | 'corner' | null =
      demoRaw === 'accel' || demoRaw === 'brake' || demoRaw === 'corner' ? demoRaw : null;
    return {
      autostart: p.get('autostart') === '1',
      skipCountdown: p.get('skipCountdown') === '1',
      timeOfDay,
      camera,
      car: matchedCar,
      track: p.get('track'),
      forceFullGraphics: p.get('forceFullGraphics') === '1',
      demoAction,
      autoFreeze: p.get('autoFreeze') === '1',
    };
  });

  const [phase, setPhase] = useState<GamePhase>('title');
  const [titleStep, setTitleStep] = useState<'track' | 'car'>('track');
  const [language, setLanguage] = useState<LanguageCode>(() => loadLanguage());
  const [preloadProgress, setPreloadProgress] = useState<PreloadProgress>(() => ({
    loaded: initialUrlParams.autostart ? CAR_SPECS.length : 0,
    total: CAR_SPECS.length,
    label: '',
    stage: initialUrlParams.autostart ? 'done' : 'cars',
    done: initialUrlParams.autostart,
  }));
  const [selectedCarId, setSelectedCarId] = useState<string>(initialUrlParams.car ?? CAR_SPECS[0].id);
  const [selectedTrackId, setSelectedTrackId] = useState<TrackId>(
    initialUrlParams.track === 'alpine-gp' ||
      initialUrlParams.track === 'monza-speed' ||
      initialUrlParams.track === 'canyon-rush'
      ? initialUrlParams.track
      : DEFAULT_TRACK_ID,
  );
  const [playerPaintId, setPlayerPaintId] = useState<PlayerPaintId>('rosso');
  const [raceMode, setRaceMode] = useState<RaceMode>(() => {
    const tr = initialUrlParams.track;
    if (tr === 'alpine-gp' || tr === 'monza-speed' || tr === 'canyon-rush') return 'race';
    if (tr && isGlbCircuitMode(tr)) return tr;
    return 'hungaroring';
  });
  const [cameraMode, setCameraMode] = useState<CameraMode>(initialUrlParams.camera ?? 'chase');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDayMode>(initialUrlParams.timeOfDay ?? 'afternoon');
  const [muted, setMuted] = useState<boolean>(false);
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>('medium');
  const [performanceMode, setPerformanceMode] = useState<PerformanceMode>('fps60');
  const [racingLineEnabled, setRacingLineEnabled] = useState<boolean>(true);
  const [photoMode, setPhotoMode] = useState<boolean>(false);
  const [photoDistance, setPhotoDistance] = useState<number>(6.0);
  const [photoFov, setPhotoFov] = useState<number>(42);
  const [settings, setSettings] = useState<GameSettings>(() => loadGameSettings());
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [motionBlurEnabled, setMotionBlurEnabled] = useState<boolean>(
    () => loadGameSettings().motionBlurIntensity > 0.001,
  );
  const [assists, setAssists] = useState<DrivingAssists>(() => {
    const s = loadGameSettings();
    return {
      abs: true,
      tcs: true,
      esc: true,
      transmission: s.transmission,
      steerSensitivity: s.steerSensitivity,
      brakePowerScale: s.brakePower,
    };
  });
  const [finishSnapshot, setFinishSnapshot] = useState<RaceFinishSnapshot | null>(null);
  const [startLights, setStartLights] = useState<StartLightState>({
    active: false,
    redLights: 0,
    goFlash: false,
  });
  const [bestLapSec, setBestLapSec] = useState<number | null>(() => loadBestLapRecord('hungaroring'));
  const [readyTrack, setReadyTrack] = useState<RacingEngine['track'] | null>(null);
  const [lineRecordState, setLineRecordState] = useState<LineRecordUiState>({
    recording: false,
    pointCount: 0,
    distanceM: 0,
    circuitId: 'hungaroring',
    hasCustomLine: false,
    savedJson: null,
    savedCount: 0,
    notice: null,
  });
  const raceModeRef = useRef<RaceMode>(raceMode);
  useEffect(() => {
    raceModeRef.current = raceMode;
  }, [raceMode]);

  // Mount Three.js RacingEngine strictly once so React HUD updates never recreate WebGL
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const autostart = initialUrlParams.autostart;

    const engine = new RacingEngine(
      mount,
      {
        onPhaseChange: (nextPhase) => {
          setPhase(nextPhase);
          if (nextPhase === 'title' || nextPhase === 'playing') {
            const key = isGlbCircuitMode(raceModeRef.current)
              ? raceModeRef.current
              : (engineRef.current?.track.config.id ?? DEFAULT_TRACK_ID);
            setBestLapSec(loadBestLapRecord(key));
          }
        },
        onTrackChange: (track) => {
          setReadyTrack(track);
          const key = isGlbCircuitMode(raceModeRef.current) ? raceModeRef.current : track.config.id;
          setBestLapSec(loadBestLapRecord(key));
        },
        onCameraModeChange: (mode) => setCameraMode(mode),
        onTimeOfDayChange: (mode) => setTimeOfDay(mode),
        onPlayerPaintChange: (paintId) => setPlayerPaintId(paintId),
        onTelemetry: (frame) => {
          hudRef.current?.updateTelemetry(frame);
        },
        onFinish: (snapshot) => {
          setFinishSnapshot(snapshot);
          const key = isGlbCircuitMode(raceModeRef.current)
            ? raceModeRef.current
            : (engineRef.current?.track.config.id ?? DEFAULT_TRACK_ID);
          setBestLapSec(loadBestLapRecord(key));
        },
        onMuteChange: (isMuted) => setMuted(isMuted),
        onStartLightsChange: (lights) => setStartLights(lights),
        onPreloadProgress: (progress) => setPreloadProgress(progress),
        onLineRecordStateChange: (st) => setLineRecordState(st),
      },
      autostart,
      {
        skipCountdown: initialUrlParams.skipCountdown,
        timeOfDay: initialUrlParams.timeOfDay ?? undefined,
        cameraMode: initialUrlParams.camera ?? undefined,
        carId: initialUrlParams.car ?? undefined,
        track: initialUrlParams.track ?? undefined,
        forceFullGraphics: initialUrlParams.forceFullGraphics,
        demoAction: initialUrlParams.demoAction ?? undefined,
        autoFreeze: initialUrlParams.autoFreeze,
      },
    );

    engineRef.current = engine;
    const initialSettings = loadGameSettings();
    const effectiveSettings = initialUrlParams.camera
      ? { ...initialSettings, cameraMode: initialUrlParams.camera }
      : initialSettings;
    setPerformanceMode(effectiveSettings.performanceMode);
    setAiDifficulty(effectiveSettings.aiDifficulty);
    setRacingLineEnabled(effectiveSettings.racingLineEnabled);
    setMotionBlurEnabled(effectiveSettings.motionBlurIntensity > 0.001);
    engine.applyGameSettings(effectiveSettings);
    setReadyTrack(engine.track);

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [initialUrlParams]);

  const handleSelectLanguage = useCallback((lang: LanguageCode) => {
    setLanguage(lang);
    saveLanguage(lang);
  }, []);

  const handleSetTitleStep = useCallback((step: 'track' | 'car') => {
    const mode = raceModeRef.current;
    if (step === 'car' && isGlbCircuitMode(mode) && GLB_CIRCUIT_CONFIGS[mode].comingSoon) {
      return;
    }
    setTitleStep(step);
    engineRef.current?.setTitleMenuStep(step);
  }, []);

  const handleOrbitTitleCamera = useCallback((dYaw: number, dPitch: number, dDist: number) => {
    engineRef.current?.orbitTitleCamera(dYaw, dPitch, dDist);
  }, []);

  const handleSelectCar = useCallback((id: string) => {
    setSelectedCarId(id);
    engineRef.current?.selectCar(id);
  }, []);

  const handleSelectTrack = useCallback((id: TrackId) => {
    setSelectedTrackId(id);
    engineRef.current?.selectTrack(id);
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<GameSettings>) => {
    setSettings((prev) => {
      const next: GameSettings = { ...prev, ...patch };
      saveGameSettings(next);
      engineRef.current?.applyGameSettings(next);
      if (patch.performanceMode !== undefined) setPerformanceMode(next.performanceMode);
      if (patch.aiDifficulty !== undefined) setAiDifficulty(next.aiDifficulty);
      if (patch.racingLineEnabled !== undefined) setRacingLineEnabled(next.racingLineEnabled);
      if (patch.motionBlurIntensity !== undefined) setMotionBlurEnabled(next.motionBlurIntensity > 0.001);
      if (patch.cameraMode !== undefined && patch.cameraMode !== 'tv') setCameraMode(patch.cameraMode);
      if (
        patch.transmission !== undefined ||
        patch.steerSensitivity !== undefined ||
        patch.brakePower !== undefined
      ) {
        setAssists((a) => ({
          ...a,
          transmission: next.transmission,
          steerSensitivity: next.steerSensitivity,
          brakePowerScale: next.brakePower,
        }));
      }
      return next;
    });
  }, []);

  const handleResetSettings = useCallback(() => {
    const next = { ...DEFAULT_GAME_SETTINGS };
    setSettings(next);
    saveGameSettings(next);
    engineRef.current?.applyGameSettings(next);
    setPerformanceMode(next.performanceMode);
    setAiDifficulty(next.aiDifficulty);
    setRacingLineEnabled(next.racingLineEnabled);
    setMotionBlurEnabled(next.motionBlurIntensity > 0.001);
    setAssists({
      abs: true,
      tcs: true,
      esc: true,
      transmission: next.transmission,
      steerSensitivity: next.steerSensitivity,
      brakePowerScale: next.brakePower,
    });
  }, []);

  const handleSelectAiDifficulty = useCallback((diff: AiDifficulty) => {
    handleUpdateSettings({ aiDifficulty: diff });
  }, [handleUpdateSettings]);

  const handleTogglePerformanceMode = useCallback(() => {
    setPerformanceMode((prev) => {
      const next: PerformanceMode = prev === 'fps60' ? 'ultra' : 'fps60';
      handleUpdateSettings({ performanceMode: next });
      return next;
    });
  }, [handleUpdateSettings]);

  const handleSelectPaint = useCallback((paintId: PlayerPaintId) => {
    setPlayerPaintId(paintId);
    engineRef.current?.setPlayerPaint(paintId);
  }, []);

  const handleSelectMode = useCallback((mode: RaceMode) => {
    setRaceMode(mode);
    raceModeRef.current = mode;
    setBestLapSec(loadBestLapRecord(isGlbCircuitMode(mode) ? mode : selectedTrackId));
    engineRef.current?.setRaceMode(mode);
  }, [selectedTrackId]);

  const handleStart = useCallback(() => {
    const mode = raceModeRef.current;
    if (isGlbCircuitMode(mode) && GLB_CIRCUIT_CONFIGS[mode].comingSoon) {
      return;
    }
    setFinishSnapshot(null);
    engineRef.current?.startRace();
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.resumeRace();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.pauseRace();
  }, []);

  const handleReturnTitle = useCallback(() => {
    setFinishSnapshot(null);
    setTitleStep('track');
    engineRef.current?.setTitleMenuStep('track');
    engineRef.current?.returnToTitle();
  }, []);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCameraMode();
  }, []);

  const handleLookBack = useCallback((active: boolean) => {
    engineRef.current?.setLookBack(active);
  }, []);

  const handleSelectTimeOfDay = useCallback((mode: TimeOfDayMode) => {
    engineRef.current?.setTimeOfDay(mode);
  }, []);

  const handleCycleTimeOfDay = useCallback(() => {
    engineRef.current?.cycleTimeOfDay();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleToggleMotionBlur = useCallback(() => {
    handleUpdateSettings({
      motionBlurIntensity: settings.motionBlurIntensity > 0.001 ? 0 : DEFAULT_GAME_SETTINGS.motionBlurIntensity,
    });
  }, [handleUpdateSettings, settings.motionBlurIntensity]);

  const handleToggleRacingLine = useCallback(() => {
    handleUpdateSettings({ racingLineEnabled: !settings.racingLineEnabled });
  }, [handleUpdateSettings, settings.racingLineEnabled]);

  const handleResetCustomLine = useCallback(() => {
    engineRef.current?.resetCustomLineForActiveCircuit();
  }, []);

  const handleDismissSavedLine = useCallback(() => {
    engineRef.current?.dismissSavedLinePanel();
  }, []);

  const handleEnterPhotoMode = useCallback(() => {
    setPhotoDistance(6.0);
    setPhotoFov(42);
    setPhotoMode(true);
    engineRef.current?.setPhotoMode(true);
  }, []);

  const handleExitPhotoMode = useCallback(() => {
    setPhotoMode(false);
    engineRef.current?.setPhotoMode(false);
  }, []);

  const handlePhotoOrbit = useCallback((dYaw: number, dPitch: number, dDist: number) => {
    engineRef.current?.orbitPhotoCamera(dYaw, dPitch, dDist);
    if (dDist !== 0) {
      setPhotoDistance((prev) => Math.max(3.0, Math.min(12.0, prev + dDist)));
    }
  }, []);

  const handlePhotoDistance = useCallback((dist: number) => {
    setPhotoDistance(dist);
    engineRef.current?.setPhotoDistance(dist);
  }, []);

  const handlePhotoFov = useCallback((fov: number) => {
    setPhotoFov(fov);
    engineRef.current?.setPhotoFov(fov);
  }, []);

  const handleCapturePhoto = useCallback(() => {
    const dataUrl = engineRef.current?.captureScreenshot();
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `apex-horizon-${selectedTrackId}-${Date.now()}.png`;
    link.click();
  }, [selectedTrackId]);

  const handleResetCar = useCallback(() => {
    engineRef.current?.resetCarToTrack();
  }, []);

  const handleRepairCar = useCallback(() => {
    engineRef.current?.repairPlayerCar();
  }, []);

  const handleAssistsChange = useCallback((partial: Partial<DrivingAssists>) => {
    setAssists((prev) => {
      const next = { ...prev, ...partial };
      engineRef.current?.updateAssists(next);
      return next;
    });
  }, []);

  const handleTouchControl = useCallback(
    (key: 'throttle' | 'brake' | 'steer' | 'handbrake', val: number | boolean) => {
      engineRef.current?.setTouchControl(key, val);
    },
    [],
  );

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#030406]">
      {/* Dedicated isolated WebGL canvas mount */}
      <div ref={canvasMountRef} className="fixed inset-0 w-full h-full" />

      {/* Full-Screen Pre-Game Boot Loader */}
      <BootLoadingScreen progress={preloadProgress} language={language} />

      {/* Title / 2-Step Track & Car Studio Screen */}
      {phase === 'title' && (
        <TitleOverlay
          titleStep={titleStep}
          language={language}
          selectedCarId={selectedCarId}
          playerPaintId={playerPaintId}
          raceMode={raceMode}
          aiDifficulty={aiDifficulty}
          timeOfDay={timeOfDay}
          bestLapSec={bestLapSec}
          preloadDone={preloadProgress.done}
          settingsOpen={settingsOpen}
          onSetTitleStep={handleSetTitleStep}
          onSelectLanguage={handleSelectLanguage}
          onSelectCar={handleSelectCar}
          onSelectPaint={handleSelectPaint}
          onSelectMode={handleSelectMode}
          onSelectAiDifficulty={handleSelectAiDifficulty}
          onSelectTimeOfDay={handleSelectTimeOfDay}
          onOrbitTitleCamera={handleOrbitTitleCamera}
          onOpenSettings={() => setSettingsOpen(true)}
          onStart={handleStart}
        />
      )}

      {/* Active Motorsport HUD (hidden during Photo Mode) */}
      {(phase === 'playing' || phase === 'paused') && !photoMode && readyTrack && (
        <RacingHud
          ref={hudRef}
          language={language}
          track={readyTrack}
          raceMode={raceMode}
          cameraMode={cameraMode}
          timeOfDay={timeOfDay}
          muted={muted}
          aiDifficulty={aiDifficulty}
          performanceMode={performanceMode}
          racingLineEnabled={racingLineEnabled}
          motionBlurEnabled={motionBlurEnabled}
          showFpsCounter={settings.showFpsCounter}
          speedUnit={settings.speedUnit}
          glbCircuitAiEnabled={settings.glbCircuitAiEnabled}
          startLights={startLights}
          lineRecordState={lineRecordState}
          onResetCustomLine={handleResetCustomLine}
          onDismissSavedLine={handleDismissSavedLine}
          assists={assists}
          onCycleCamera={handleCycleCamera}
          onLookBack={handleLookBack}
          onCycleTimeOfDay={handleCycleTimeOfDay}
          onToggleMute={handleToggleMute}
          onSelectAiDifficulty={handleSelectAiDifficulty}
          onTogglePerformanceMode={handleTogglePerformanceMode}
          onToggleRacingLine={handleToggleRacingLine}
          onToggleMotionBlur={handleToggleMotionBlur}
          onOpenSettings={() => setSettingsOpen(true)}
          onResetCar={handleResetCar}
          onRepairCar={handleRepairCar}
          onPause={handlePause}
          onAssistsChange={handleAssistsChange}
          onTouchControl={handleTouchControl}
        />
      )}

      {/* Free-Orbit Photo Mode */}
      {phase === 'paused' && photoMode && (
        <PhotoModeOverlay
          language={language}
          timeOfDay={timeOfDay}
          distance={photoDistance}
          fov={photoFov}
          onOrbit={handlePhotoOrbit}
          onDistanceChange={handlePhotoDistance}
          onFovChange={handlePhotoFov}
          onTimeOfDayChange={handleSelectTimeOfDay}
          onCapture={handleCapturePhoto}
          onExit={handleExitPhotoMode}
        />
      )}

      {/* Pause & Finish Status Modals */}
      {!photoMode && !settingsOpen && (
        <StatusModal
          language={language}
          phase={phase}
          raceMode={raceMode}
          trackName={
            isGlbCircuitMode(raceMode)
              ? GLB_CIRCUIT_CONFIGS[raceMode].name
              : (readyTrack?.config.name ?? 'ALPINE GP')
          }
          finishSnapshot={finishSnapshot}
          onResume={handleResume}
          onRestart={handleStart}
          onReturnTitle={handleReturnTitle}
          onEnterPhotoMode={handleEnterPhotoMode}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {/* 20-Option Settings Menu */}
      <SettingsModal
        open={settingsOpen}
        language={language}
        settings={settings}
        assists={assists}
        onSelectLanguage={handleSelectLanguage}
        onUpdateSettings={handleUpdateSettings}
        onResetSettings={handleResetSettings}
        onToggleAssist={(k) => handleAssistsChange({ [k]: !assists[k] })}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
