import React, { useEffect, useState } from 'react';
import { Camera, Route, SlidersHorizontal, Tv } from 'lucide-react';
import { formatLapTime, GamePhase, RaceFinishSnapshot, RaceMode } from '../sim/raceState';
import { GLB_CIRCUIT_CONFIGS, isGlbCircuitMode } from '../scene/glbCircuitWorld';
import { LanguageCode, TRANSLATIONS } from '../sim/i18n';

interface StatusModalProps {
  language?: LanguageCode;
  phase: GamePhase;
  raceMode?: RaceMode;
  trackName?: string;
  finishSnapshot: RaceFinishSnapshot | null;
  hasCustomIdealLine?: boolean;
  onResume: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
  onEnterPhotoMode?: () => void;
  onOpenSettings?: () => void;
  onOpenLineEditor?: () => void;
}

export const StatusModal: React.FC<StatusModalProps> = ({
  language = 'de',
  phase,
  raceMode,
  trackName = 'ALPINE GP',
  finishSnapshot,
  hasCustomIdealLine = false,
  onResume,
  onRestart,
  onReturnTitle,
  onEnterPhotoMode,
  onOpenSettings,
  onOpenLineEditor,
}) => {
  const t = TRANSLATIONS[language].status;
  const [tvFullscreen, setTvFullscreen] = useState(false);

  useEffect(() => {
    if (phase !== 'gameover') setTvFullscreen(false);
  }, [phase]);

  if (phase !== 'paused' && phase !== 'gameover') return null;

  const isFinish = phase === 'gameover' && finishSnapshot !== null;
  const podiumLabel =
    finishSnapshot && finishSnapshot.position === 1
      ? t.raceWin
      : finishSnapshot
        ? `${t.finishPos} ${finishSnapshot.position}`
        : t.raceFinished;

  const circuitHeader =
    raceMode && isGlbCircuitMode(raceMode)
      ? `${GLB_CIRCUIT_CONFIGS[raceMode].name} · 1:1`
      : `${trackName.toUpperCase()} CIRCUIT`;

  if (isFinish && tvFullscreen) {
    return (
      <div className="fixed bottom-5 right-5 z-30 flex items-center gap-2">
        <span className="hud-plate px-3 py-2 text-[11px] font-display font-bold uppercase tracking-wider text-[#f5b82e] flex items-center gap-1.5">
          <Tv className="w-3.5 h-3.5" />
          {t.tvOutLap}
        </span>
        <button
          type="button"
          onClick={() => setTvFullscreen(false)}
          className="btn-dyn-primary px-4 py-2 text-white font-display font-bold text-xs uppercase tracking-wider cursor-pointer"
        >
          {t.showResult}
        </button>
      </div>
    );
  }

  return (
    <div
      className={`fixed inset-0 z-30 flex items-center justify-center p-4 ${
        isFinish ? 'bg-[#070a10]/38' : 'bg-[#070a10]/78'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={isFinish ? podiumLabel : t.pause}
    >
      <div className="hud-plate w-full max-w-md border-t-[3px] border-t-[#e02438] p-6 sm:p-7">
        <div className="flex items-center justify-between mb-5">
          <div>
            <p className="font-display text-[11px] uppercase tracking-[0.2em] text-[#f5b82e] font-semibold">
              {isFinish ? finishSnapshot.carName : circuitHeader}
            </p>
            <h2 className="font-display font-bold italic text-2xl sm:text-3xl tracking-wide text-white mt-0.5">
              {isFinish ? podiumLabel : t.pause}
            </h2>
          </div>
          {isFinish && finishSnapshot.isNewRecord && (
            <span className="font-display font-bold text-[11px] uppercase tracking-wider px-2.5 py-1 bg-[#f5b82e] text-[#0b0e14]">
              {t.newRecord}
            </span>
          )}
        </div>

        {isFinish && (
          <div className="grid grid-cols-3 gap-2.5 mb-6">
            <div className="bg-[#0a0f18] border border-white/10 p-3">
              <div className="text-[10px] font-display uppercase tracking-wider text-slate-400">
                {t.totalTime}
              </div>
              <div className="font-display font-bold text-base text-white hud-num mt-1">
                {formatLapTime(finishSnapshot.totalTimeSec)}
              </div>
            </div>
            <div className="bg-[#0a0f18] border border-white/10 p-3">
              <div className="text-[10px] font-display uppercase tracking-wider text-slate-400">
                {t.bestLap}
              </div>
              <div className="font-display font-bold text-base text-[#f5b82e] hud-num mt-1">
                {formatLapTime(finishSnapshot.bestLapTimeSec)}
              </div>
            </div>
            <div className="bg-[#0a0f18] border border-white/10 p-3">
              <div className="text-[10px] font-display uppercase tracking-wider text-slate-400">
                {t.driftPoints}
              </div>
              <div className="font-display font-bold text-base text-sky-300 hud-num mt-1">
                {finishSnapshot.driftScore}
              </div>
            </div>
          </div>
        )}

        <div className="space-y-2.5">
          {!isFinish && (
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onResume();
              }}
              className="btn-dyn-primary w-full py-3 px-5 text-white font-display font-bold text-sm uppercase tracking-[0.14em] cursor-pointer"
            >
              {t.resume}
            </button>
          )}

          {!isFinish && onOpenLineEditor && (
            <button
              type="button"
              data-testid="pause-ideal-line-editor"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenLineEditor();
              }}
              className="btn-dyn-secondary w-full py-2.5 px-5 bg-[#151d2d] hover:bg-[#1d283d] text-slate-100 font-display font-bold text-xs uppercase tracking-[0.14em] border border-emerald-400/35 cursor-pointer flex items-center justify-center gap-2"
            >
              <Route className="w-4 h-4 text-[#34d399]" />
              <span>2D Ideallinien-Editor</span>
              {hasCustomIdealLine && (
                <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-[9px] font-mono-tech text-emerald-300">
                  AKTIV
                </span>
              )}
            </button>
          )}

          {!isFinish && onOpenSettings && (
            <button
              type="button"
              data-open-settings="true"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenSettings();
              }}
              className="btn-dyn-secondary w-full py-2.5 px-5 bg-[#151d2d] hover:bg-[#1d283d] text-slate-100 font-display font-bold text-xs uppercase tracking-[0.14em] border border-white/20 cursor-pointer flex items-center justify-center gap-2"
            >
              <SlidersHorizontal className="w-4 h-4 text-[#f5b82e]" />
              <span>{t.settingsBtn}</span>
            </button>
          )}

          {!isFinish && onEnterPhotoMode && (
            <button
              type="button"
              data-testid="photo-mode-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                onEnterPhotoMode();
              }}
              className="btn-dyn-secondary w-full py-2.5 px-5 bg-[#151d2d] hover:bg-[#1d283d] text-[#f5b82e] font-display font-bold text-xs uppercase tracking-[0.14em] border border-[#f5b82e]/45 cursor-pointer flex items-center justify-center gap-2"
            >
              <Camera className="w-4 h-4" />
              <span>{t.photoMode}</span>
            </button>
          )}

          {isFinish && (
            <button
              type="button"
              data-testid="tv-camera-btn"
              onClick={() => setTvFullscreen(true)}
              className="btn-dyn-secondary w-full py-2.5 px-5 bg-[#151d2d] hover:bg-[#1d283d] text-[#f5b82e] font-display font-bold text-xs uppercase tracking-[0.14em] border border-[#f5b82e]/45 cursor-pointer flex items-center justify-center gap-2"
            >
              <Tv className="w-4 h-4" />
              <span>{t.tvCamera}</span>
            </button>
          )}

          <button
            type="button"
            data-start={isFinish ? 'true' : undefined}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            className={`w-full py-3 px-5 font-display font-bold text-sm uppercase tracking-[0.14em] cursor-pointer ${
              isFinish
                ? 'btn-dyn-primary text-white'
                : 'btn-dyn-secondary bg-[#151d2d] hover:bg-[#1d283d] text-white border border-white/15'
            }`}
          >
            {isFinish ? t.raceAgain : t.restartRace}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onReturnTitle();
            }}
            className="btn-dyn-secondary w-full py-2.5 px-5 bg-transparent hover:bg-white/5 text-slate-300 hover:text-white font-display font-semibold text-xs uppercase tracking-[0.14em] border border-white/15 cursor-pointer"
          >
            {t.garageMenu}
          </button>
        </div>
      </div>
    </div>
  );
};
