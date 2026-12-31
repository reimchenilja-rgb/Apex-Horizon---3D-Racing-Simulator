import React, { useEffect, useLayoutEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Cloud,
  Lock,
  Moon,
  Route,
  SlidersHorizontal,
  Sun,
  Sunset,
} from 'lucide-react';
import { CAR_SPECS, CarSpec } from '../sim/carSpecs';
import { AI_DIFFICULTY_CONFIG, AiDifficulty } from '../sim/vehiclePhysics';
import { formatLapTime, RaceMode } from '../sim/raceState';
import { PLAYER_PAINTS, PlayerPaintId } from '../scene/carModels';
import { TimeOfDayMode } from '../scene/skyShader';
import {
  GLB_CIRCUIT_CONFIGS,
  GLB_CIRCUIT_ORDER,
  GlbCircuitId,
  isGlbCircuitMode,
} from '../scene/glbCircuitWorld';
import { LanguageCode, LANGUAGES, TRANSLATIONS } from '../sim/i18n';
import { RadialColorWheel } from './RadialColorWheel';
import { CircuitOutlineSvg } from './CircuitOutlineSvg';
import { CarSpecsCard } from './CarSpecsCard';

interface TitleOverlayProps {
  titleStep: 'track' | 'car';
  language: LanguageCode;
  selectedCarId: string;
  playerPaintId: PlayerPaintId;
  raceMode: RaceMode;
  aiDifficulty: AiDifficulty;
  timeOfDay: TimeOfDayMode;
  bestLapSec: number | null;
  preloadDone?: boolean;
  settingsOpen?: boolean;
  hasCustomIdealLine?: boolean;
  onSetTitleStep: (step: 'track' | 'car') => void;
  onSelectLanguage: (lang: LanguageCode) => void;
  onSelectCar: (id: string) => void;
  onSelectPaint: (paintId: PlayerPaintId) => void;
  onSelectMode: (mode: RaceMode) => void;
  onSelectAiDifficulty: (difficulty: AiDifficulty) => void;
  onSelectTimeOfDay: (mode: TimeOfDayMode) => void;
  onOrbitTitleCamera: (dYaw: number, dPitch: number, dDist: number) => void;
  onOpenSettings: () => void;
  onOpenLineEditor?: () => void;
  onStart: () => void;
}

const TIME_AMBIENT: Record<
  TimeOfDayMode,
  { primary: string; secondary: string; indClass: string }
> = {
  afternoon: {
    primary: 'rgba(186, 230, 253, 0.16)',
    secondary: 'rgba(255, 255, 255, 0.08)',
    indClass: 'ind-time-day',
  },
  golden: {
    primary: 'rgba(245, 158, 11, 0.22)',
    secondary: 'rgba(234, 88, 12, 0.12)',
    indClass: 'ind-time-sunset',
  },
  overcast: {
    primary: 'rgba(148, 163, 184, 0.20)',
    secondary: 'rgba(100, 116, 139, 0.10)',
    indClass: 'ind-time-overcast',
  },
  night: {
    primary: 'rgba(99, 102, 241, 0.24)',
    secondary: 'rgba(56, 189, 248, 0.12)',
    indClass: 'ind-time-night',
  },
};

const DIFF_IND_CLASS: Record<AiDifficulty, string> = {
  easy: 'ind-diff-easy',
  medium: 'ind-diff-medium',
  pro: 'ind-diff-pro',
};

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  titleStep,
  language,
  selectedCarId,
  playerPaintId,
  raceMode,
  aiDifficulty,
  timeOfDay,
  bestLapSec,
  preloadDone = true,
  settingsOpen = false,
  hasCustomIdealLine = false,
  onSetTitleStep,
  onSelectLanguage,
  onSelectCar,
  onSelectPaint,
  onSelectMode,
  onSelectAiDifficulty,
  onSelectTimeOfDay,
  onOrbitTitleCamera,
  onOpenSettings,
  onOpenLineEditor,
  onStart,
}) => {
  const t = TRANSLATIONS[language];
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  // Smooth scroll accumulator for track carousel
  const wheelAccumRef = useRef(0);
  const wheelLockRef = useRef(0);
  const wheelIdleRef = useRef(0);

  // Sliding segmented-control indicator refs
  const diffTrackRef = useRef<HTMLDivElement>(null);
  const diffIndRef = useRef<HTMLDivElement>(null);
  const timeTrackRef = useRef<HTMLDivElement>(null);
  const timeIndRef = useRef<HTMLDivElement>(null);

  const activeCircuitId: GlbCircuitId = isGlbCircuitMode(raceMode)
    ? raceMode
    : GLB_CIRCUIT_ORDER[0];
  const circuitIdx = Math.max(0, GLB_CIRCUIT_ORDER.indexOf(activeCircuitId));
  const activeCircuit = GLB_CIRCUIT_CONFIGS[activeCircuitId];

  const activeCarIdx = Math.max(
    0,
    CAR_SPECS.findIndex((c) => c.id === selectedCarId),
  );
  const activeCar: CarSpec = CAR_SPECS[activeCarIdx] ?? CAR_SPECS[0];

  const cycleCircuit = (dir: -1 | 1) => {
    const nextIdx = (circuitIdx + dir + GLB_CIRCUIT_ORDER.length) % GLB_CIRCUIT_ORDER.length;
    onSelectMode(GLB_CIRCUIT_ORDER[nextIdx]);
  };

  const cycleCar = (dir: -1 | 1) => {
    const nextIdx = (activeCarIdx + dir + CAR_SPECS.length) % CAR_SPECS.length;
    onSelectCar(CAR_SPECS[nextIdx].id);
  };

  const syncIndicators = () => {
    const moveInd = (
      trackEl: HTMLDivElement | null,
      indEl: HTMLDivElement | null,
      selector: string,
    ) => {
      if (!trackEl || !indEl) return;
      const btn = trackEl.querySelector(selector) as HTMLButtonElement | null;
      if (!btn) return;
      indEl.style.width = `${btn.offsetWidth}px`;
      indEl.style.transform = `translateX(${btn.offsetLeft}px)`;
    };
    moveInd(diffTrackRef.current, diffIndRef.current, `[data-ai-difficulty="${aiDifficulty}"]`);
    moveInd(timeTrackRef.current, timeIndRef.current, `[data-time-mode="${timeOfDay}"]`);
  };

  useLayoutEffect(() => {
    if (titleStep === 'track') syncIndicators();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [titleStep, aiDifficulty, timeOfDay, language]);

  useEffect(() => {
    const onResize = () => {
      if (titleStep === 'track') syncIndicators();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [titleStep, aiDifficulty, timeOfDay, language]);

  useEffect(() => {
    if (settingsOpen || !preloadDone) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (titleStep === 'track') {
        if (e.code === 'ArrowLeft') {
          e.preventDefault();
          cycleCircuit(-1);
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          cycleCircuit(1);
        } else if (e.code === 'Enter') {
          e.preventDefault();
          if (!activeCircuit.comingSoon) onSetTitleStep('car');
        } else if (e.code === 'KeyO') {
          e.preventDefault();
          onOpenSettings();
        } else if (e.code === 'KeyL' && onOpenLineEditor) {
          e.preventDefault();
          onOpenLineEditor();
        }
      } else {
        if (e.code === 'ArrowLeft') {
          e.preventDefault();
          cycleCar(-1);
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          cycleCar(1);
        } else if (e.code === 'Escape') {
          e.preventDefault();
          onSetTitleStep('track');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleTrackWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (titleStep !== 'track' || settingsOpen || !preloadDone) return;
    const raw = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    const delta = e.deltaMode === 1 ? raw * 32 : raw;
    if (Math.abs(delta) < 0.5) return;

    const now = performance.now();
    const gap = now - wheelIdleRef.current;
    wheelIdleRef.current = now;
    const dir: -1 | 1 = delta > 0 ? 1 : -1;

    if (gap > 90) {
      // Discrete mouse-wheel notch: step strictly 1 circuit immediately
      wheelAccumRef.current = 0;
      if (now - wheelLockRef.current < 95) return;
      wheelLockRef.current = now;
      cycleCircuit(dir);
      return;
    }

    // Continuous trackpad stream: step 1 circuit per smooth 26px chunk
    wheelAccumRef.current += delta;
    if (Math.abs(wheelAccumRef.current) < 26) return;
    if (now - wheelLockRef.current < 130) return;
    wheelLockRef.current = now;
    const accumDir: -1 | 1 = wheelAccumRef.current > 0 ? 1 : -1;
    wheelAccumRef.current = 0;
    cycleCircuit(accumDir);
  };

  const ambient = TIME_AMBIENT[timeOfDay];

  const timeOptions: ReadonlyArray<{
    mode: TimeOfDayMode;
    label: string;
    Icon: typeof Sun;
  }> = [
    { mode: 'afternoon', label: t.time.afternoon, Icon: Sun },
    { mode: 'golden', label: t.time.golden, Icon: Sunset },
    { mode: 'overcast', label: t.time.overcast, Icon: Cloud },
    { mode: 'night', label: t.time.night, Icon: Moon },
  ];

  const diffDotColor: Record<AiDifficulty, string> = {
    easy: 'bg-emerald-400',
    medium: 'bg-amber-400',
    pro: 'bg-[#f43f5e]',
  };

  return (
    <div
      className={`fixed inset-0 z-20 flex flex-col justify-between select-none ${
        titleStep === 'track' ? 'pointer-events-auto bg-[#06070a]' : 'pointer-events-none'
      }`}
      onWheel={titleStep === 'track' ? handleTrackWheel : undefined}
    >
      {/* Background atmospheric layers (Step 1 Circuit Select from HTML reference) */}
      {titleStep === 'track' ? (
        <>
          <div className="bg-grid" />
          <svg
            className="bg-topo w-full h-full"
            preserveAspectRatio="xMidYMid slice"
            viewBox="0 0 1440 900"
            fill="none"
            aria-hidden="true"
          >
            <g stroke="#ffffff" strokeWidth="1">
              <path d="M-80 220 C 180 120, 380 340, 680 260 C 980 180, 1180 60, 1520 180" />
              <path d="M-60 280 C 200 180, 410 400, 710 310 C 1010 220, 1210 110, 1520 240" />
              <path d="M-80 360 C 220 260, 440 460, 740 370 C 1040 280, 1220 180, 1520 310" />
              <path d="M-60 560 C 240 480, 480 680, 820 590 C 1100 510, 1280 420, 1520 520" />
              <path d="M-80 640 C 260 560, 500 750, 850 660 C 1130 580, 1300 490, 1520 600" />
              <ellipse cx="720" cy="430" rx="340" ry="200" strokeDasharray="4 8" />
              <ellipse cx="720" cy="430" rx="470" ry="285" strokeDasharray="2 10" />
            </g>
          </svg>
          <div
            className="fixed inset-0 pointer-events-none"
            style={{
              background: `radial-gradient(circle 340px at 50% 45%, ${ambient.primary} 0%, transparent 72%), radial-gradient(circle 520px at 50% 48%, ${ambient.secondary} 0%, transparent 75%)`,
              transition: 'background 0.55s ease',
            }}
          />
          <div className="bg-vignette" />
        </>
      ) : (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse at 50% 52%, rgba(0,0,0,0) 30%, rgba(2,3,5,0.62) 78%, rgba(0,0,0,0.92) 100%)',
          }}
        />
      )}

      {/* Interactive 360° Mouse Orbit Layer (active strictly during Step 2 Car Studio) */}
      {titleStep === 'car' && (
        <div
          className="absolute inset-0 z-0 pointer-events-auto cursor-grab active:cursor-grabbing"
          onPointerDown={(e) => {
            dragRef.current = { active: true, x: e.clientX, y: e.clientY };
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!dragRef.current.active) return;
            const dx = e.clientX - dragRef.current.x;
            const dy = e.clientY - dragRef.current.y;
            dragRef.current.x = e.clientX;
            dragRef.current.y = e.clientY;
            onOrbitTitleCamera(-dx * 0.0068, dy * 0.0048, 0);
          }}
          onPointerUp={(e) => {
            dragRef.current.active = false;
            try {
              (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
            } catch {
              // ignore
            }
          }}
          onPointerCancel={() => {
            dragRef.current.active = false;
          }}
          onWheel={(e) => {
            if (Math.abs(e.deltaY) < 2) return;
            onOrbitTitleCamera(0, 0, Math.sign(e.deltaY) * 0.35);
          }}
        />
      )}

      {/* TOP HEADER BAR */}
      <header className="relative z-10 w-full max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3 px-5 sm:px-8 pt-4 sm:pt-5 pointer-events-none shrink-0">
        <div className="flex items-center gap-3 pointer-events-auto">
          {titleStep === 'car' && (
            <button
              type="button"
              onClick={() => onSetTitleStep('track')}
              className="settings-action-btn btn-dyn-secondary flex items-center gap-1.5 px-3 py-2 glass-pill rounded-md text-slate-200 font-display font-bold text-[10.5px] uppercase tracking-[0.14em] cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>{t.carSelect.backToTrack}</span>
            </button>
          )}

          <div className="flex flex-col">
            <div className="flex items-center gap-2.5">
              <div className="flex items-center gap-1" aria-hidden="true">
                <span className="block w-1.5 h-5 bg-[#e11d2e] -skew-x-[18deg] rounded-[1px]" />
                <span className="block w-1.5 h-5 bg-[#f59e0b] -skew-x-[18deg] rounded-[1px]" />
              </div>
              <span className="w-px h-4 bg-white/15" />
              <div className="font-rajdhani italic font-bold text-[22px] sm:text-[24px] tracking-[0.12em] leading-none">
                <span className="text-white">APEX</span>
                <span className="text-[#e11d2e] ml-1.5">HORIZON</span>
              </div>
            </div>
            <div className="text-[10px] font-mono-tech uppercase tracking-[0.22em] text-white/40 mt-1 pl-0.5">
              {titleStep === 'track' ? t.trackSelect.stepLabel : t.carSelect.stepLabel}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 pointer-events-auto">
          {/* Language Switcher */}
          <div
            className="glass-pill rounded-md p-1 flex items-center gap-0.5"
            role="group"
            aria-label={t.common.language}
          >
            {LANGUAGES.map((lang) => {
              const active = lang.code === language;
              return (
                <button
                  key={lang.code}
                  type="button"
                  data-lang={lang.code}
                  title={lang.nativeName}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSelectLanguage(lang.code);
                  }}
                  className={`settings-seg-btn px-2 py-1 text-[10px] font-mono-tech font-semibold rounded border cursor-pointer ${
                    active
                      ? 'bg-[#e11d2e] border-[#f43f5e]/70 text-white shadow-[0_0_12px_rgba(225,29,46,0.45)]'
                      : 'border-transparent text-white/50'
                  }`}
                >
                  {lang.label}
                </button>
              );
            })}
          </div>

          {onOpenLineEditor && (
            <button
              type="button"
              data-testid="title-ideal-line-editor"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenLineEditor();
              }}
              className="settings-action-btn glass-pill rounded-md px-3.5 py-1.5 flex items-center gap-2 text-[10.5px] font-mono-tech font-semibold uppercase tracking-[0.14em] text-white/80 hover:bg-white/[0.06] cursor-pointer"
              title="2D Ideallinien-Editor [L]"
            >
              <Route className="w-3.5 h-3.5 text-[#34d399]" />
              <span className="hidden sm:inline">Ideallinie</span>
              {hasCustomIdealLine && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
              )}
            </button>
          )}

          <button
            type="button"
            data-open-settings="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenSettings();
            }}
            className="settings-action-btn glass-pill rounded-md px-3.5 py-1.5 flex items-center gap-2 text-[10.5px] font-mono-tech font-semibold uppercase tracking-[0.14em] text-white/80 hover:bg-white/[0.06] cursor-pointer"
            title={t.common.options}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-white/65" />
            <span className="hidden sm:inline">{t.common.options}</span>
          </button>
        </div>
      </header>

      {/* --- STEP 1: CIRCUIT SELECT (HTML Reference Layout + Real 1:1 Animated Track Outlines) --- */}
      {titleStep === 'track' && (
        <>
          <main className="relative z-10 w-full max-w-[1440px] mx-auto flex-1 min-h-0 flex flex-col items-center justify-center px-4 sm:px-8 py-2">
            <div className="relative w-full h-[270px] sm:h-[320px] lg:h-[350px] flex items-center justify-between gap-2 sm:gap-4">
              {/* Left Arrow (outside overflow-hidden so golden glow ring is never clipped) */}
              <button
                type="button"
                aria-label={t.trackSelect.prevTrack}
                title={`${t.trackSelect.prevTrack} [←]`}
                onClick={(e) => {
                  e.currentTarget.blur();
                  cycleCircuit(-1);
                }}
                className="relative z-50 btn-dyn-arrow glass-pill w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center text-white/75 hover:text-white shrink-0 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              {/* 5-Track Depth-Sliding Carousel Stage (GPU translate3d + scale, zero CSS blur) */}
              <div className="relative flex-1 h-full overflow-hidden">
                {/* Soft edge vignette masks so outer sliding tracks dissolve into shadow */}
                <div
                  className="pointer-events-none absolute inset-y-0 left-0 w-16 sm:w-32 z-40"
                  style={{
                    background: 'linear-gradient(90deg, #06070a 0%, rgba(6,7,10,0) 100%)',
                  }}
                />
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 w-16 sm:w-32 z-40"
                  style={{
                    background: 'linear-gradient(270deg, #06070a 0%, rgba(6,7,10,0) 100%)',
                  }}
                />
                {GLB_CIRCUIT_ORDER.map((id, idx) => {
                  const total = GLB_CIRCUIT_ORDER.length;
                  let rel = idx - circuitIdx;
                  if (rel > total / 2) rel -= total;
                  if (rel < -total / 2) rel += total;

                  const isCenter = rel === 0;
                  const isNeighbor = Math.abs(rel) === 1;
                  const cfg = GLB_CIRCUIT_CONFIGS[id];
                  const tx = isCenter ? 0 : isNeighbor ? rel * 128 : rel * 215;
                  const ty = isCenter ? 0 : isNeighbor ? 12 : 26;
                  const scale = isCenter ? 1 : isNeighbor ? 0.56 : 0.36;
                  const opacity = isCenter ? 1 : isNeighbor ? 0.36 : 0;
                  const zIndex = isCenter ? 30 : isNeighbor ? 20 : 10;

                  return (
                    <button
                      key={id}
                      type="button"
                      tabIndex={isCenter || isNeighbor ? 0 : -1}
                      aria-label={cfg.name}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        if (!isCenter) onSelectMode(id);
                      }}
                      className={`carousel-track-slot w-[235px] h-[235px] sm:w-[295px] sm:h-[295px] lg:w-[325px] lg:h-[325px] flex flex-col items-center justify-center focus:outline-none ${
                        isNeighbor ? 'carousel-track-neighbor cursor-pointer' : isCenter ? 'cursor-default' : 'pointer-events-none'
                      }`}
                      style={{
                        transform: `translate3d(calc(-50% + ${tx}%), calc(-50% + ${ty}px), 0) scale(${scale})`,
                        opacity,
                        zIndex,
                      }}
                    >
                      <div className={`relative w-full h-full ${cfg.comingSoon ? 'opacity-55' : ''}`}>
                        <CircuitOutlineSvg
                          circuitId={id}
                          interactive={isCenter && !cfg.comingSoon}
                          timeOfDay={timeOfDay}
                          className="w-full h-full"
                        />
                        {cfg.comingSoon && (
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#090c12]/88 border border-amber-400/55 text-amber-300 font-mono-tech text-[11px] font-semibold uppercase tracking-[0.18em] shadow-[0_0_24px_rgba(245,158,11,0.28)]">
                              <Lock className="w-3 h-3" />
                              <span>{t.trackSelect.comingSoon}</span>
                            </span>
                          </div>
                        )}
                      </div>
                      {!isCenter && (
                        <span className="mt-1 text-[13px] font-mono-tech font-semibold uppercase tracking-[0.18em] text-white/85 whitespace-nowrap">
                          {cfg.name}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Right Arrow */}
              <button
                type="button"
                aria-label={t.trackSelect.nextTrack}
                title={`${t.trackSelect.nextTrack} [→]`}
                onClick={(e) => {
                  e.currentTarget.blur();
                  cycleCircuit(1);
                }}
                className="relative z-50 btn-dyn-arrow glass-pill w-10 h-10 sm:w-12 sm:h-12 rounded-full flex items-center justify-center text-white/75 hover:text-white shrink-0 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {/* Glowing Pagination Indicator Bars */}
            <div
              className="flex items-center justify-center gap-2 mt-3"
              role="radiogroup"
              aria-label={t.trackSelect.chooseTrack}
            >
              {GLB_CIRCUIT_ORDER.map((id) => {
                const cfg = GLB_CIRCUIT_CONFIGS[id];
                const active = id === activeCircuitId;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={cfg.name}
                    title={cfg.name}
                    data-mode={id}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSelectMode(id);
                    }}
                    className="py-2 px-0.5 cursor-pointer focus:outline-none"
                  >
                    <span
                      className={`block h-1 rounded-full transition-all duration-300 ${
                        active
                          ? 'w-8 bg-sky-300 shadow-[0_0_10px_rgba(125,211,252,0.8)]'
                          : 'w-2.5 bg-white/20 hover:bg-white/45'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </main>

          <footer className="relative z-10 w-full max-w-[1440px] mx-auto px-5 sm:px-8 pb-4 sm:pb-5 flex flex-col gap-3 shrink-0">
            {/* Segmented Controls Row (Difficulty & Time of Day) with Sliding Indicator & Yellow Hover Ring */}
            <div className="flex flex-wrap items-center justify-center gap-3">
              {/* DIFFICULTY */}
              <div className="seg-control rounded-full pl-3.5 pr-1.5 py-1.5 flex items-center gap-2.5">
                <span className="text-[9.5px] font-mono-tech uppercase tracking-[0.18em] text-white/40">
                  {t.trackSelect.difficultyLabel}
                </span>
                <div ref={diffTrackRef} className="seg-track" role="group" aria-label={t.trackSelect.difficultyLabel}>
                  <div
                    ref={diffIndRef}
                    className={`seg-indicator ${DIFF_IND_CLASS[aiDifficulty]}`}
                  />
                  {(['easy', 'medium', 'pro'] as const).map((diff) => {
                    const active = aiDifficulty === diff;
                    const label = t.difficulty[diff] || AI_DIFFICULTY_CONFIG[diff].label;
                    return (
                      <button
                        key={diff}
                        type="button"
                        data-ai-difficulty={diff}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onSelectAiDifficulty(diff);
                        }}
                        className={`seg-btn px-3 py-1 rounded-full text-[10px] font-mono-tech font-semibold uppercase flex items-center gap-1.5 cursor-pointer ${
                          active ? 'text-white' : 'text-white/55'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${diffDotColor[diff]} ${
                            active ? 'opacity-100' : 'opacity-70'
                          }`}
                        />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* TIME OF DAY */}
              <div className="seg-control rounded-full pl-3.5 pr-1.5 py-1.5 flex items-center gap-2.5">
                <span className="text-[9.5px] font-mono-tech uppercase tracking-[0.18em] text-white/40">
                  {t.trackSelect.timeLabel}
                </span>
                <div ref={timeTrackRef} className="seg-track" role="group" aria-label={t.trackSelect.timeLabel}>
                  <div
                    ref={timeIndRef}
                    className={`seg-indicator ${ambient.indClass}`}
                  />
                  {timeOptions.map(({ mode, label, Icon }) => {
                    const active = timeOfDay === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        data-time-mode={mode}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onSelectTimeOfDay(mode);
                        }}
                        className={`seg-btn px-3 py-1 rounded-full text-[10px] font-mono-tech font-semibold uppercase flex items-center gap-1.5 cursor-pointer ${
                          active ? 'text-white' : 'text-white/55'
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Main Bottom Info Bar */}
            <section
              className="glass-panel info-bar-panel rounded-lg pl-6 pr-5 sm:pl-7 sm:pr-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              data-track-id={activeCircuit.id}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5 text-[10.5px] font-mono-tech uppercase tracking-[0.16em]">
                  <span className="text-sky-300 font-semibold">
                    {String(circuitIdx + 1).padStart(2, '0')} / {String(GLB_CIRCUIT_ORDER.length).padStart(2, '0')}
                  </span>
                  <span className="text-white/25">·</span>
                  <span className="inline-flex items-center gap-1.5 text-white/85 font-medium">
                    <span className="text-sm leading-none">{activeCircuit.flag}</span>
                    <span>{t.countries[activeCircuit.countryKey]}</span>
                  </span>
                  <span className="text-white/25">·</span>
                  <span className="px-2 py-0.5 rounded bg-white/[0.06] border border-white/15 text-[9.5px] text-white/75 tracking-[0.14em]">
                    1:1 GP CIRCUIT
                  </span>
                  {activeCircuit.comingSoon && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/50 text-[9.5px] text-amber-300 font-semibold tracking-[0.14em]">
                      <Lock className="w-2.5 h-2.5" />
                      <span>{t.trackSelect.comingSoon}</span>
                    </span>
                  )}
                </div>

                <h1 className="font-rajdhani italic font-bold text-[28px] sm:text-[34px] tracking-[0.04em] text-white leading-tight mt-0.5 truncate">
                  {activeCircuit.name}
                </h1>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 mt-1 text-[11px] font-mono-tech">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-white/40 text-[10px] uppercase tracking-wider">
                      {t.trackSelect.lengthLabel}
                    </span>
                    <span className="text-white font-semibold">{activeCircuit.lengthLabel}</span>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-white/40 text-[10px] uppercase tracking-wider">
                      {t.trackSelect.turnsLabel}
                    </span>
                    <span className="text-white font-semibold">{activeCircuit.turnsLabel}</span>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-white/40 text-[10px] uppercase tracking-wider">
                      ELEVATION
                    </span>
                    <span className="text-white font-semibold">{activeCircuit.elevationLabel}</span>
                  </div>
                  <div className="flex items-baseline gap-1.5 pl-0 sm:pl-3 sm:border-l sm:border-white/10">
                    <span className="text-white/45 text-[10px] uppercase tracking-wider">
                      {t.common.best}
                    </span>
                    <span className="text-sky-300 font-bold">
                      {bestLapSec !== null ? formatLapTime(bestLapSec) : '--:--.--'}
                    </span>
                  </div>
                </div>
              </div>

              {/* AAA Motorsport Chamfered CTA (locked when circuit is Coming Soon) */}
              {activeCircuit.comingSoon ? (
                <div className="w-full lg:w-auto shrink-0">
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    data-select-car-step="true"
                    className="w-full lg:w-auto px-7 py-3.5 rounded-md border border-amber-400/40 bg-[#14171f]/90 font-rajdhani font-bold text-[15px] uppercase tracking-[0.16em] text-amber-300/90 flex items-center justify-center gap-2.5 cursor-not-allowed opacity-85"
                  >
                    <Lock className="w-4 h-4" />
                    <span>{t.trackSelect.comingSoon}</span>
                  </button>
                </div>
              ) : (
                <div className="cta-wrap w-full lg:w-auto shrink-0">
                  <button
                    type="button"
                    data-select-car-step="true"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSetTitleStep('car');
                    }}
                    className="cta-btn w-full lg:w-auto px-7 py-3.5 font-rajdhani font-bold text-[16px] uppercase tracking-[0.16em] text-white flex items-center justify-center gap-3 cursor-pointer"
                  >
                    <span>{t.trackSelect.selectCarBtn}</span>
                    <span className="font-mono-tech text-[9px] font-semibold tracking-[0.12em] px-1.5 py-0.5 rounded bg-black/30 border border-white/20 text-white/85">
                      ENTER
                    </span>
                    <span className="cta-arrows" aria-hidden="true">
                      <ChevronRight className="w-4 h-4 -mr-2.5 opacity-60" />
                      <ChevronRight className="w-4 h-4" />
                    </span>
                  </button>
                </div>
              )}
            </section>

            {/* Tactile Keybind Bar */}
            <div className="hidden sm:flex flex-wrap items-center gap-x-5 gap-y-1.5 px-1 text-[10px] font-mono-tech uppercase tracking-[0.14em] text-white/40">
              <div className="flex items-center gap-1.5">
                <kbd className="keycap">←</kbd>
                <kbd className="keycap">→</kbd>
                <span className="ml-0.5">SWITCH</span>
              </div>
              <div className="flex items-center gap-1.5">
                <kbd className="keycap">SCROLL</kbd>
                <span className="ml-0.5">CIRCUIT</span>
              </div>
              <div className="flex items-center gap-1.5">
                <kbd className="keycap">ENTER</kbd>
                <span className="ml-0.5">GARAGE</span>
              </div>
              <div className="flex items-center gap-1.5">
                <kbd className="keycap">O</kbd>
                <span className="ml-0.5">{t.common.options}</span>
              </div>
            </div>
          </footer>
        </>
      )}

      {/* --- STEP 2: CAR STUDIO (Image 1 Telemetry Card Left + Centered 360° Car + Right Color Wheel) --- */}
      {titleStep === 'car' && (
        <>
          <main className="relative z-10 flex-1 flex items-center justify-between px-5 sm:px-9 md:px-12 pointer-events-none">
            <CarSpecsCard
              car={activeCar}
              statSpeed={t.carSelect.statSpeed}
              statGrip={t.carSelect.statGrip}
              statDrift={t.carSelect.statDrift}
              className="hidden md:block studio-step-enter"
            />

            <div className="ml-auto pointer-events-auto flex flex-col items-center gap-2 studio-step-enter">
              <RadialColorWheel
                paints={PLAYER_PAINTS}
                selectedPaintId={playerPaintId}
                onSelectPaint={onSelectPaint}
                side="right"
                keysEnabled={!settingsOpen}
                labelPaint={t.carSelect.paintLabel}
                labelHint={t.carSelect.paintHint}
                originalLabel={t.carSelect.originalPaint}
              />
            </div>
          </main>

          <footer className="relative z-10 px-5 sm:px-8 pb-4 sm:pb-5 flex flex-col gap-2 pointer-events-none">
            <div className="hidden sm:flex justify-start pointer-events-none">
              <span className="px-2.5 py-1 bg-black/55 border border-white/10 text-[9.5px] font-mono-tech uppercase tracking-[0.16em] text-slate-300">
                {t.carSelect.orbitHint} · {activeCircuit.name}
              </span>
            </div>

            <div className="pointer-events-auto flex flex-col md:flex-row md:items-end justify-between gap-4 glass-panel info-bar-panel rounded-lg pl-6 pr-5 py-3.5 studio-step-enter">
              <div className="flex items-center gap-3 min-w-0 flex-1" data-car-id={activeCar.id}>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    aria-label={t.carSelect.prevCar}
                    title={`${t.carSelect.prevCar} [←]`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      cycleCar(-1);
                    }}
                    className="btn-dyn-arrow w-10 h-10 rounded-full bg-black/70 hover:bg-white/10 border border-white/22 text-slate-200 hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    aria-label={t.carSelect.nextCar}
                    title={`${t.carSelect.nextCar} [→]`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      cycleCar(1);
                    }}
                    className="btn-dyn-arrow w-10 h-10 rounded-full bg-black/70 hover:bg-white/10 border border-white/22 text-slate-200 hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5 text-[10px] font-mono-tech uppercase tracking-[0.18em] text-slate-400">
                    <span className="text-[#f5b82e] font-bold">
                      {String(activeCarIdx + 1).padStart(2, '0')} / {String(CAR_SPECS.length).padStart(2, '0')}
                    </span>
                    <span>·</span>
                    <span className="text-slate-200 font-semibold">{activeCar.classTag}</span>
                    <span>·</span>
                    <span>{activeCar.drivetrain}</span>
                  </div>
                  <h1 className="font-rajdhani font-bold italic text-2xl sm:text-3xl tracking-wide text-white leading-tight truncate mt-0.5">
                    {activeCar.name}
                  </h1>
                  <p className="text-[11px] font-mono-tech text-slate-400 tracking-wide truncate">
                    {activeCar.horsepowerPs} PS · {activeCar.massKg} kg · {activeCar.drivetrain} · {activeCar.topSpeedKmh} km/h · 0–100: {activeCar.zeroToHundredSec.toFixed(1)} s
                  </p>
                </div>
              </div>

              <div className="cta-wrap shrink-0">
                <button
                  type="button"
                  data-start="true"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onStart();
                  }}
                  className="cta-btn py-3.5 px-7 text-white font-rajdhani font-bold text-[15.5px] uppercase tracking-[0.16em] cursor-pointer flex items-center justify-center gap-2.5"
                >
                  <span>{t.carSelect.startRaceBtn}</span>
                  <span className="cta-arrows" aria-hidden="true">
                    <ChevronRight className="w-4 h-4 -mr-2.5 opacity-60" />
                    <ChevronRight className="w-4 h-4" />
                  </span>
                </button>
              </div>
            </div>

            <p className="hidden sm:block text-[10px] font-mono-tech tracking-wider uppercase text-slate-400/90 text-center md:text-left">
              {t.carSelect.hint}
            </p>
          </footer>
        </>
      )}
    </div>
  );
};
