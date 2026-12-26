import React, { useEffect, useState } from 'react';
import { PreloadProgress } from '../scene/RacingEngine';
import { LanguageCode, TRANSLATIONS } from '../sim/i18n';

interface BootLoadingScreenProps {
  progress: PreloadProgress;
  language: LanguageCode;
}

export const BootLoadingScreen: React.FC<BootLoadingScreenProps> = ({
  progress,
  language,
}) => {
  const [mounted, setMounted] = useState(!progress.done);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (!progress.done) return;
    setFading(true);
    const timer = window.setTimeout(() => setMounted(false), 450);
    return () => window.clearTimeout(timer);
  }, [progress.done]);

  if (!mounted) return null;

  const t = TRANSLATIONS[language].loading;
  const pct =
    progress.total > 0
      ? Math.min(100, Math.round((progress.loaded / progress.total) * 100))
      : 0;

  let statusText = t.preparing;
  if (progress.stage === 'cars' && progress.label) {
    statusText = `${t.loadingCar}: ${progress.label}`;
  } else if (progress.stage === 'shaders') {
    statusText = progress.label ? `${t.compiling} (${progress.label})` : t.compiling;
  } else if (progress.stage === 'circuit') {
    statusText = progress.label ? `${t.loadingCircuit} (${progress.label})` : t.loadingCircuit;
  } else if (progress.stage === 'done') {
    statusText = t.readyText;
  }

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#030406] px-6 transition-opacity duration-400 ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{
        backgroundImage:
          'radial-gradient(ellipse at 50% 44%, rgba(224,36,56,0.09) 0%, rgba(3,4,6,0.96) 58%, #020304 100%)',
      }}
      role="status"
      aria-live="polite"
      aria-label={t.title}
    >
      {/* Apex Horizon Crest */}
      <svg
        viewBox="0 0 380 76"
        className="w-[260px] sm:w-[340px] h-auto mb-8"
        aria-hidden="true"
      >
        <polygon points="8,12 32,12 21,44 0,44" fill="#e02438" />
        <polygon points="37,12 51,12 40,44 26,44" fill="#f5b82e" />
        <rect x="61" y="12" width="2.5" height="32" fill="#ffffff" opacity="0.28" />
        <text
          x="74"
          y="40"
          fill="#ffffff"
          fontFamily="Chakra Petch, sans-serif"
          fontWeight="700"
          fontStyle="italic"
          fontSize="38"
          letterSpacing="2.5"
        >
          APEX
        </text>
        <text
          x="186"
          y="40"
          fill="#e02438"
          fontFamily="Chakra Petch, sans-serif"
          fontWeight="700"
          fontStyle="italic"
          fontSize="38"
          letterSpacing="2"
        >
          HORIZON
        </text>
        <rect x="0" y="52" width="320" height="1.5" fill="#ffffff" opacity="0.16" />
        <rect x="0" y="52" width="110" height="1.5" fill="#e02438" />
        <text
          x="2"
          y="68"
          fill="#94a3b8"
          fontFamily="Chakra Petch, sans-serif"
          fontWeight="600"
          fontSize="11"
          letterSpacing="3.4"
        >
          {t.subtitle}
        </text>
      </svg>

      {/* Progress Bar */}
      <div className="w-full max-w-[420px]">
        <div className="flex items-center justify-between mb-2 font-display text-xs uppercase tracking-[0.16em]">
          <span className="text-slate-300 truncate pr-3">{statusText}</span>
          <span className="text-[#f5b82e] font-bold hud-num shrink-0">
            {progress.loaded}/{progress.total} · {pct}%
          </span>
        </div>
        <div className="relative h-1.5 w-full bg-white/10 overflow-hidden">
          <div
            className="h-full transition-all duration-200 ease-out"
            style={{
              width: `${pct}%`,
              background: 'linear-gradient(90deg, #e02438 0%, #f5b82e 100%)',
              boxShadow: '0 0 18px rgba(224,36,56,0.75)',
            }}
          />
        </div>
      </div>
    </div>
  );
};
