import React, { useEffect, useRef, useState } from 'react';
import { Camera, Eye, EyeOff, Moon, Sun, Sunset, X } from 'lucide-react';
import { TimeOfDayMode } from '../scene/skyShader';
import { LanguageCode, TRANSLATIONS } from '../sim/i18n';

interface PhotoModeOverlayProps {
  language?: LanguageCode;
  timeOfDay: TimeOfDayMode;
  distance: number;
  fov: number;
  onOrbit: (dYaw: number, dPitch: number, dDist: number) => void;
  onDistanceChange: (dist: number) => void;
  onFovChange: (fov: number) => void;
  onTimeOfDayChange: (mode: TimeOfDayMode) => void;
  onCapture: () => void;
  onExit: () => void;
}

export const PhotoModeOverlay: React.FC<PhotoModeOverlayProps> = ({
  language = 'de',
  timeOfDay,
  distance,
  fov,
  onOrbit,
  onDistanceChange,
  onFovChange,
  onTimeOfDayChange,
  onCapture,
  onExit,
}) => {
  const t = TRANSLATIONS[language];
  const [uiHidden, setUiHidden] = useState(false);
  const [flash, setFlash] = useState(false);
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'KeyH') {
        setUiHidden((v) => !v);
      } else if (e.code === 'Escape') {
        e.stopPropagation();
        onExit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onExit]);

  const handleCaptureClick = () => {
    setFlash(true);
    window.setTimeout(() => setFlash(false), 180);
    onCapture();
  };

  return (
    <div
      className="fixed inset-0 z-40 select-none cursor-grab active:cursor-grabbing"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button, input, label')) return;
        dragRef.current = { active: true, x: e.clientX, y: e.clientY };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.x;
        const dy = e.clientY - dragRef.current.y;
        dragRef.current.x = e.clientX;
        dragRef.current.y = e.clientY;
        onOrbit(-dx * 0.0065, dy * 0.0055, 0);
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
        onOrbit(0, 0, Math.sign(e.deltaY) * 0.55);
      }}
    >
      {/* Subtle shutter flash */}
      {flash && <div className="fixed inset-0 bg-white/75 pointer-events-none transition-opacity" />}

      {!uiHidden ? (
        <>
          {/* Top bar */}
          <div className="fixed top-4 left-4 right-4 flex items-center justify-between pointer-events-none">
            <div className="hud-plate px-3.5 py-2 border-l-[3px] border-l-[#f5b82e] pointer-events-auto">
              <div className="font-display font-bold text-xs uppercase tracking-[0.18em] text-[#f5b82e]">
                {t.photo.title}
              </div>
              <div className="text-[11px] text-slate-300 mt-0.5">{t.photo.hint}</div>
            </div>

            <div className="flex items-center gap-1.5 pointer-events-auto">
              <button
                type="button"
                onClick={() => setUiHidden(true)}
                title={t.photo.hideUi}
                className="btn-dyn-secondary hud-plate h-9 px-3 flex items-center gap-1.5 text-slate-200 hover:text-white cursor-pointer text-xs font-display font-semibold uppercase tracking-wider"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>{t.photo.hideUi}</span>
              </button>
              <button
                type="button"
                onClick={onExit}
                title={t.photo.back}
                className="btn-dyn-secondary hud-plate h-9 px-3 flex items-center gap-1.5 text-slate-200 hover:text-white cursor-pointer text-xs font-display font-semibold uppercase tracking-wider border-l-2 border-l-[#e02438]"
              >
                <X className="w-4 h-4" />
                <span>{t.photo.back}</span>
              </button>
            </div>
          </div>

          {/* Bottom compact toolbar */}
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 hud-plate px-4 py-3 flex flex-wrap items-center justify-center gap-4 max-w-[95vw] pointer-events-auto cursor-default">
            <div className="flex items-center gap-1">
              {(
                [
                  { mode: 'afternoon' as const, label: t.time.afternoon.toUpperCase(), Icon: Sun },
                  { mode: 'golden' as const, label: t.time.golden.toUpperCase(), Icon: Sunset },
                  { mode: 'night' as const, label: t.time.night.toUpperCase(), Icon: Moon },
                ] as const
              ).map(({ mode, label, Icon }) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onTimeOfDayChange(mode)}
                  className={`px-2.5 py-1.5 border font-display text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                    timeOfDay === mode
                      ? 'bg-[#f5b82e]/20 border-[#f5b82e] text-[#f5b82e]'
                      : 'bg-[#0e1420] border-white/15 text-slate-300 hover:border-white/40'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 text-[11px] font-display uppercase tracking-wider text-slate-300">
              <span>{t.photo.zoom}</span>
              <input
                type="range"
                min={3}
                max={12}
                step={0.1}
                value={distance}
                onChange={(e) => onDistanceChange(Number(e.target.value))}
                className="w-24 accent-[#f5b82e] cursor-pointer"
              />
              <span className="hud-num w-9 text-right text-white">{distance.toFixed(1)}m</span>
            </label>

            <label className="flex items-center gap-2 text-[11px] font-display uppercase tracking-wider text-slate-300">
              <span>{t.photo.fov}</span>
              <input
                type="range"
                min={24}
                max={75}
                step={1}
                value={Math.round(fov)}
                onChange={(e) => onFovChange(Number(e.target.value))}
                className="w-24 accent-[#f5b82e] cursor-pointer"
              />
              <span className="hud-num w-8 text-right text-white">{Math.round(fov)}°</span>
            </label>

            <button
              type="button"
              onClick={handleCaptureClick}
              className="btn-dyn-primary px-4 py-1.5 text-white font-display font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{t.photo.capture}</span>
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setUiHidden(false)}
          className="fixed bottom-4 right-4 hud-plate h-8 px-2.5 flex items-center gap-1.5 text-[11px] font-display font-semibold text-slate-300 hover:text-white opacity-60 hover:opacity-100 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>{t.photo.showUi}</span>
        </button>
      )}
    </div>
  );
};
