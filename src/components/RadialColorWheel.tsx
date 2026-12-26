import React, { useEffect, useRef, useState } from 'react';
import { PlayerPaintId, PlayerPaintPreset } from '../scene/carModels';

interface RadialColorWheelProps {
  paints: readonly PlayerPaintPreset[];
  selectedPaintId: PlayerPaintId;
  onSelectPaint: (paintId: PlayerPaintId) => void;
  /** Which viewport side the wheel sits on; defaults to 'right' so colors face left toward the car. */
  side?: 'right' | 'left';
  /** Disable global ArrowUp/ArrowDown key handling when a modal is open. */
  keysEnabled?: boolean;
  labelPaint?: string;
  labelHint?: string;
  originalLabel?: string;
}

const WHEEL_SIZE = 240;
const ORBIT_RADIUS = 88;
const SWATCH_SIZE = 28;

function shortestAngleDiffDeg(a: number, b: number): number {
  let d = (((a - b) % 360) + 540) % 360 - 180;
  if (d < -180) d += 360;
  return d;
}

/**
 * Dynamic rotating circular paint selector emerging out of deep shadow on a pure-black disc.
 * Supports mouse-wheel scroll, ArrowUp/ArrowDown keys, and direct click on swatches.
 */
export const RadialColorWheel: React.FC<RadialColorWheelProps> = ({
  paints,
  selectedPaintId,
  onSelectPaint,
  side = 'right',
  keysEnabled = true,
  labelPaint = 'Lackierung',
  labelHint = 'Scrollen / ↑↓',
  originalLabel,
}) => {
  const count = paints.length;
  const stepDeg = 360 / Math.max(1, count);
  const selectedIdx = Math.max(
    0,
    paints.findIndex((p) => p.id === selectedPaintId),
  );

  // Continuous cumulative wheel rotation step so wrapping never spins backwards awkwardly
  const [wheelStep, setWheelStep] = useState<number>(selectedIdx);
  const wheelLockRef = useRef(0);
  const deltaAccumRef = useRef(0);
  const lastWheelEventRef = useRef(0);

  // Sync wheel rotation smoothly when selectedPaintId changes externally (e.g. car switch)
  useEffect(() => {
    setWheelStep((prev) => {
      const curMod = ((prev % count) + count) % count;
      if (curMod === selectedIdx) return prev;
      let delta = selectedIdx - curMod;
      if (delta > count / 2) delta -= count;
      if (delta < -count / 2) delta += count;
      return prev + delta;
    });
  }, [selectedIdx, count]);

  useEffect(() => {
    if (!keysEnabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'ArrowUp') {
        e.preventDefault();
        const nextIdx = (((selectedIdx - 1) % count) + count) % count;
        setWheelStep((prev) => prev - 1);
        onSelectPaint(paints[nextIdx].id);
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        const nextIdx = (((selectedIdx + 1) % count) + count) % count;
        setWheelStep((prev) => prev + 1);
        onSelectPaint(paints[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keysEnabled, selectedIdx, count, paints, onSelectPaint]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const raw = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    const delta = e.deltaMode === 1 ? raw * 32 : raw;
    if (Math.abs(delta) < 0.5) return;

    const now = performance.now();
    const gap = now - lastWheelEventRef.current;
    lastWheelEventRef.current = now;
    const dir: 1 | -1 = delta > 0 ? -1 : 1;

    if (gap > 90) {
      // Discrete mouse-wheel click / notch: always step strictly 1 color immediately
      deltaAccumRef.current = 0;
      if (now - wheelLockRef.current < 65) return;
      wheelLockRef.current = now;
      const nextIdx = (((selectedIdx + dir) % count) + count) % count;
      setWheelStep((prev) => prev + dir);
      onSelectPaint(paints[nextIdx].id);
      return;
    }

    // Continuous trackpad stream: step 1 color per smooth 24px chunk with gentle cooldown
    deltaAccumRef.current += delta;
    if (Math.abs(deltaAccumRef.current) < 24) return;
    if (now - wheelLockRef.current < 80) return;
    wheelLockRef.current = now;
    const accumDir: 1 | -1 = deltaAccumRef.current > 0 ? -1 : 1;
    deltaAccumRef.current = 0;
    const nextIdx = (((selectedIdx + accumDir) % count) + count) % count;
    setWheelStep((prev) => prev + accumDir);
    onSelectPaint(paints[nextIdx].id);
  };

  const activePaint = paints[selectedIdx];
  const activePaintLabel =
    activePaint.id === 'silver' && originalLabel ? originalLabel : activePaint.label;
  const center = WHEEL_SIZE / 2;
  const isRightSide = side === 'right';

  return (
    <div
      className="relative flex flex-col items-center select-none pointer-events-auto"
      onWheel={handleWheel}
      onPointerDown={(e) => e.stopPropagation()}
      role="radiogroup"
      aria-label={`${labelPaint} (${labelHint})`}
    >
      <div
        className="relative rounded-full"
        style={{
          width: WHEEL_SIZE,
          height: WHEEL_SIZE,
          background:
            'radial-gradient(circle at 26% 50%, #10131a 0%, #050608 58%, #020203 100%)',
          boxShadow:
            '0 0 0 1px rgba(255,255,255,0.09), 0 24px 60px rgba(0,0,0,0.92), inset -34px 0 48px rgba(0,0,0,0.98)',
        }}
      >
        {/* Subtle circular track ring */}
        <div
          className="absolute rounded-full pointer-events-none"
          style={{
            inset: center - ORBIT_RADIUS,
            border: '1px solid rgba(255,255,255,0.09)',
          }}
        />

        {/* Dynamic soft radial spotlight at 9 o'clock active slot */}
        <div
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background: `radial-gradient(circle at 14% 50%, ${activePaint.swatch}45 0%, rgba(0,0,0,0) 46%)`,
            transition: 'background 240ms ease',
          }}
        />

        {/* Paint swatches orbiting the dial via GPU-composited translate3d + scale */}
        {paints.map((paint, idx) => {
          // 180° = 9 o'clock active position (faces left toward the car when anchored right)
          const angleDeg = 180 + (idx - wheelStep) * stepDeg;
          const angleRad = (angleDeg * Math.PI) / 180;
          const x = center + Math.cos(angleRad) * ORBIT_RADIUS - SWATCH_SIZE / 2;
          const y = center + Math.sin(angleRad) * ORBIT_RADIUS - SWATCH_SIZE / 2;
          const absDiff = Math.abs(shortestAngleDiffDeg(angleDeg, 180));

          const isActive = paint.id === selectedPaintId;
          let opacity = 0.05;
          let scale = 0.68;
          if (absDiff < 9) {
            opacity = 1;
            scale = 1.28;
          } else if (absDiff <= 72) {
            const t = 1 - (absDiff - 9) / 63;
            opacity = 0.56 + 0.36 * t;
            scale = 0.86 + 0.16 * t;
          } else {
            const t = Math.max(0, 1 - (absDiff - 72) / 108);
            opacity = 0.05 + 0.18 * t;
            scale = 0.68 + 0.10 * t;
          }

          const swatchTitle =
            paint.id === 'silver' && originalLabel ? originalLabel : paint.label;

          return (
            <button
              key={paint.id}
              type="button"
              role="radio"
              aria-checked={isActive}
              aria-label={swatchTitle}
              title={swatchTitle}
              data-paint-id={paint.id}
              onClick={(e) => {
                e.stopPropagation();
                let delta = idx - selectedIdx;
                if (delta > count / 2) delta -= count;
                if (delta < -count / 2) delta += count;
                setWheelStep((prev) => prev + delta);
                onSelectPaint(paint.id);
              }}
              className="absolute top-0 left-0 rounded-full cursor-pointer focus:outline-none"
              style={{
                width: SWATCH_SIZE,
                height: SWATCH_SIZE,
                backgroundColor: paint.swatch,
                opacity,
                transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`,
                willChange: 'transform, opacity',
                border: isActive
                  ? '2.5px solid #ffffff'
                  : '1.5px solid rgba(255,255,255,0.62)',
                boxShadow: isActive
                  ? `0 0 18px ${paint.swatch}cc, 0 0 0 4px rgba(255,255,255,0.14)`
                  : '0 4px 12px rgba(0,0,0,0.65)',
                transition:
                  'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease, box-shadow 220ms ease',
                zIndex: isActive ? 10 : Math.round(10 - absDiff / 20),
              }}
            />
          );
        })}

        {/* Directional shadow vignette hiding the rear/right arc */}
        <div
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            background: isRightSide
              ? 'linear-gradient(90deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.16) 40%, rgba(2,3,5,0.92) 74%, rgba(2,3,5,1) 100%)'
              : 'linear-gradient(90deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.18) 38%, rgba(2,3,5,0.92) 72%, rgba(2,3,5,1) 100%)',
          }}
        />

        {/* Crisp 9-o'clock active pointer notch pointing left toward the car */}
        <div
          className="absolute left-[-12px] top-1/2 -translate-y-1/2 pointer-events-none"
          style={{
            width: 0,
            height: 0,
            borderTop: '5px solid transparent',
            borderBottom: '5px solid transparent',
            borderRight: isRightSide ? '7px solid #ffffff' : undefined,
            borderLeft: isRightSide ? undefined : '7px solid #ffffff',
            filter: 'drop-shadow(0 0 6px rgba(255,255,255,0.7))',
          }}
        />

        {/* Center active paint readout */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none pl-7 pr-5 text-center">
          <span className="text-[8.5px] font-display uppercase tracking-[0.22em] text-slate-400">
            {labelPaint}
          </span>
          <span className="font-display font-bold text-xs tracking-wide text-white mt-0.5 leading-tight">
            {activePaintLabel}
          </span>
          <span className="text-[8.5px] font-display uppercase tracking-[0.14em] text-slate-500 mt-1.5">
            {labelHint}
          </span>
        </div>
      </div>
    </div>
  );
};
