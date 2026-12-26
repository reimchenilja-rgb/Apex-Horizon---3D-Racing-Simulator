import React, { useMemo } from 'react';
import { Clock, Cog, Gauge, Scale, Zap } from 'lucide-react';
import { CarSpec, evaluateTorqueCurve } from '../sim/carSpecs';

interface CarSpecsCardProps {
  car: CarSpec;
  statSpeed?: string;
  statGrip?: string;
  statDrift?: string;
  className?: string;
}

const SEG_COUNT = 20;

const SegmentedBar: React.FC<{ filled: number }> = ({ filled }) => {
  const clamped = Math.max(1, Math.min(SEG_COUNT, Math.round(filled)));
  return (
    <div className="flex items-center gap-[3px] mt-1.5" aria-hidden="true">
      {Array.from({ length: SEG_COUNT }, (_, i) => (
        <span
          key={i}
          className="h-[4px] flex-1 rounded-[1px] transition-colors duration-200"
          style={{
            backgroundColor: i < clamped ? '#f1f5f9' : 'rgba(255,255,255,0.12)',
            boxShadow: i < clamped ? '0 0 6px rgba(241,245,249,0.28)' : 'none',
          }}
        />
      ))}
    </div>
  );
};

/**
 * High-contrast motorsport telemetry specs card matching the user's reference image:
 * glowing left crimson rail, corner L-brackets, split class/PI badge, 20-segment bars,
 * axle drivetrain diagram, and real-time SVG Dyno power curve from `evaluateTorqueCurve`.
 */
export const CarSpecsCard: React.FC<CarSpecsCardProps> = ({
  car,
  statSpeed = 'SPEED',
  statGrip = 'GRIP',
  statDrift = 'DRIFT',
  className = '',
}) => {
  const [classCode, piCode] = useMemo(() => {
    const parts = car.classTag.split('·').map((s) => s.trim());
    return [parts[0] || car.classTag, parts[1] || String(Math.round(car.stats.speed * 9.5))];
  }, [car.classTag, car.stats.speed]);

  const powerToWeight = (car.massKg / Math.max(1, car.horsepowerPs)).toFixed(2);
  const powerFilled = (car.horsepowerPs / 1200) * SEG_COUNT;
  const speedFilled = ((car.topSpeedKmh - 200) / 240) * SEG_COUNT;
  const accelFilled = ((4.6 - car.zeroToHundredSec) / 3.8) * SEG_COUNT;

  const { linePath, areaPath, gradId } = useMemo(() => {
    const samples = 28;
    const w = 240;
    const h = 58;
    const topPad = 7;
    const bottomPad = 6;
    const usableH = h - topPad - bottomPad;

    const pts: Array<{ x: number; y: number; pwr: number }> = [];
    let maxPwr = 1e-3;
    for (let i = 0; i <= samples; i++) {
      const ratio = i / samples;
      const rpm = car.idleRpm + (car.redlineRpm - car.idleRpm) * ratio;
      const torque = evaluateTorqueCurve(car, rpm);
      // True power curve proportional to torque * rpm
      const pwr = torque * (rpm / Math.max(1000, car.redlineRpm));
      if (pwr > maxPwr) maxPwr = pwr;
      pts.push({ x: ratio * w, y: 0, pwr });
    }

    for (const p of pts) {
      const norm = p.pwr / maxPwr;
      p.y = h - bottomPad - norm * usableH;
    }

    let dLine = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      dLine += ` L ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)}`;
    }
    const dArea = `${dLine} L ${w} ${h} L 0 ${h} Z`;
    return { linePath: dLine, areaPath: dArea, gradId: `dyno-${car.id}` };
  }, [car]);

  const isAwd = car.drivetrain === 'AWD';

  return (
    <aside
      className={`relative w-[272px] lg:w-[292px] rounded-xl bg-[#090b10]/92 backdrop-blur-md border border-white/10 px-5 py-4 shadow-[0_24px_60px_rgba(0,0,0,0.88)] overflow-hidden pointer-events-none select-none ${className}`}
      aria-label="Specifications Telemetry"
    >
      {/* Glowing vertical crimson bar along left edge */}
      <div
        className="absolute left-0 top-0 bottom-0 w-[3px]"
        style={{
          background: 'linear-gradient(180deg, #e11d2e 0%, #ef4444 55%, rgba(225,29,46,0.35) 100%)',
          boxShadow: '0 0 18px rgba(225,29,46,0.82)',
        }}
      />

      {/* Crisp corner L-brackets (top-right & bottom-right) */}
      <span className="absolute top-2.5 right-2.5 w-2.5 h-2.5 border-t border-r border-white/35 pointer-events-none" />
      <span className="absolute bottom-2.5 right-2.5 w-2.5 h-2.5 border-b border-r border-white/35 pointer-events-none" />

      {/* Header */}
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-white/10">
        <div className="min-w-0">
          <div className="font-mono-tech text-[8.5px] uppercase tracking-[0.2em] text-white/45">
            SPECIFICATIONS // TELEMETRY
          </div>
          <h2 className="font-display font-bold text-[19px] tracking-wide text-white leading-tight truncate mt-0.5">
            {car.name}
          </h2>
        </div>

        <div className="flex items-stretch rounded overflow-hidden border border-white/18 shrink-0 font-mono-tech text-[9.5px] font-bold">
          <span className="px-1.5 py-0.5 bg-[#e11d2e] text-white tracking-wider">{classCode}</span>
          <span className="px-1.5 py-0.5 bg-[#11151d] text-white/90 hud-num">{piCode}</span>
        </div>
      </div>

      {/* Telemetry Rows */}
      <div className="divide-y divide-white/[0.07]">
        {/* 1. POWER */}
        <div className="py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-white/55">
              <Zap className="w-3.5 h-3.5 text-white/45" />
              <span className="font-mono-tech text-[9.5px] uppercase tracking-[0.16em]">POWER</span>
            </div>
            <div className="flex items-baseline gap-1 font-mono-tech">
              <span className="text-[18px] font-bold text-white leading-none hud-num">
                {car.horsepowerPs}
              </span>
              <span className="text-[9.5px] text-white/45">PS</span>
            </div>
          </div>
          <SegmentedBar filled={powerFilled} />
        </div>

        {/* 2. WEIGHT */}
        <div className="py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="w-3.5 h-3.5 text-white/45 shrink-0" />
            <div className="flex flex-col leading-tight">
              <span className="font-mono-tech text-[9.5px] uppercase tracking-[0.16em] text-white/55">
                WEIGHT
              </span>
              <span className="font-mono-tech text-[9px] text-white/38 mt-0.5 hud-num">
                {powerToWeight} kg/PS
              </span>
            </div>
          </div>
          <div className="flex items-baseline gap-1 font-mono-tech">
            <span className="text-[18px] font-bold text-white leading-none hud-num">
              {car.massKg}
            </span>
            <span className="text-[9.5px] text-white/45">kg</span>
          </div>
        </div>

        {/* 3. TOP SPEED */}
        <div className="py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-white/55">
              <Gauge className="w-3.5 h-3.5 text-white/45" />
              <span className="font-mono-tech text-[9.5px] uppercase tracking-[0.16em]">
                TOP SPEED
              </span>
            </div>
            <div className="flex items-baseline gap-1 font-mono-tech">
              <span className="text-[18px] font-bold text-white leading-none hud-num">
                {car.topSpeedKmh}
              </span>
              <span className="text-[9.5px] text-white/45">km/h</span>
            </div>
          </div>
          <SegmentedBar filled={speedFilled} />
        </div>

        {/* 4. 0-100 KM/H */}
        <div className="py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-white/55">
              <Clock className="w-3.5 h-3.5 text-white/45" />
              <span className="font-mono-tech text-[9.5px] uppercase tracking-[0.16em]">
                0–100 KM/H
              </span>
            </div>
            <div className="flex items-baseline gap-1 font-mono-tech">
              <span className="text-[18px] font-bold text-white leading-none hud-num">
                {car.zeroToHundredSec.toFixed(1)}
              </span>
              <span className="text-[9.5px] text-white/45">s</span>
            </div>
          </div>
          <SegmentedBar filled={accelFilled} />
        </div>

        {/* 5. DRIVETRAIN */}
        <div className="py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-white/55">
            <Cog className="w-3.5 h-3.5 text-white/45" />
            <span className="font-mono-tech text-[9.5px] uppercase tracking-[0.16em]">
              DRIVETRAIN
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Inline mini chassis/axle diagram (driven wheels glow crimson) */}
            <svg width="34" height="20" viewBox="0 0 34 20" aria-hidden="true">
              <rect
                x="5"
                y="4"
                width="24"
                height="12"
                rx="3"
                fill="none"
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="1.2"
              />
              {/* Axles + driveshaft */}
              <line x1="9" y1="3" x2="9" y2="17" stroke="rgba(255,255,255,0.28)" strokeWidth="1.2" />
              <line x1="25" y1="3" x2="25" y2="17" stroke="rgba(255,255,255,0.28)" strokeWidth="1.2" />
              <line x1="9" y1="10" x2="25" y2="10" stroke="rgba(255,255,255,0.22)" strokeWidth="1.2" />
              {/* Front wheels (left) */}
              <rect
                x="6.5"
                y="1"
                width="5"
                height="3.2"
                rx="1"
                fill={isAwd ? '#ef4444' : 'rgba(148,163,184,0.65)'}
              />
              <rect
                x="6.5"
                y="15.8"
                width="5"
                height="3.2"
                rx="1"
                fill={isAwd ? '#ef4444' : 'rgba(148,163,184,0.65)'}
              />
              {/* Rear wheels (right — always driven on RWD & AWD) */}
              <rect x="22.5" y="1" width="5" height="3.2" rx="1" fill="#ef4444" />
              <rect x="22.5" y="15.8" width="5" height="3.2" rx="1" fill="#ef4444" />
            </svg>

            <span className="font-mono-tech text-[10px] font-bold tracking-[0.12em] px-2.5 py-0.5 rounded bg-white/[0.06] border border-white/18 text-white">
              {car.drivetrain}
            </span>
          </div>
        </div>
      </div>

      {/* Compact Handling Ratings (moved from bottom bar) */}
      <div className="pt-2 mt-0.5 border-t border-white/10 space-y-1.5">
        <RatingBar label={statSpeed} value={car.stats.speed} color="#e11d2e" />
        <RatingBar label={statGrip} value={car.stats.handling} color="#38bdf8" />
        <RatingBar label={statDrift} value={car.stats.drift} color="#f5b82e" />
      </div>

      {/* Dyno Power Curve */}
      <div className="pt-2 mt-2 border-t border-white/10">
        <div className="flex items-center justify-between gap-2 font-mono-tech text-[8.5px] uppercase tracking-[0.16em] mb-1.5">
          <span className="text-white/45">DYNO // POWER CURVE</span>
          <span className="text-white/75 truncate">{car.engineLabel}</span>
        </div>

        <div className="relative rounded-md bg-black/50 border border-white/[0.08] overflow-hidden h-[52px]">
          <svg
            viewBox="0 0 240 58"
            preserveAspectRatio="none"
            className="w-full h-full block"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ef4444" stopOpacity="0.38" />
                <stop offset="100%" stopColor="#ef4444" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            {/* Subtle dyno grid lines */}
            <line x1="60" y1="0" x2="60" y2="58" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
            <line x1="120" y1="0" x2="120" y2="58" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
            <line x1="180" y1="0" x2="180" y2="58" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
            <line x1="0" y1="19" x2="240" y2="19" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
            <line x1="0" y1="38" x2="240" y2="38" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />

            <path d={areaPath} fill={`url(#${gradId})`} />
            <path
              d={linePath}
              fill="none"
              stroke="#ef4444"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ filter: 'drop-shadow(0 0 6px rgba(239,68,68,0.85))' }}
            />
          </svg>

          <span className="absolute bottom-1 left-2 font-mono-tech text-[7.5px] uppercase tracking-wider text-white/35">
            0 RPM
          </span>
          <span className="absolute bottom-1 right-2 font-mono-tech text-[7.5px] uppercase tracking-wider text-white/35">
            REDLINE
          </span>
        </div>
      </div>
    </aside>
  );
};

const RatingBar: React.FC<{ label: string; value: number; color: string }> = ({
  label,
  value,
  color,
}) => (
  <div className="flex items-center gap-2.5 font-mono-tech">
    <span className="w-12 text-[9px] uppercase tracking-[0.14em] text-white/50 truncate">
      {label}
    </span>
    <div className="flex-1 h-1.5 bg-white/10 rounded-full overflow-hidden">
      <div
        className="h-full rounded-full transition-all duration-200"
        style={{ width: `${value}%`, backgroundColor: color }}
      />
    </div>
    <span className="w-6 text-right text-[10px] font-bold text-white/90 hud-num">{value}</span>
  </div>
);
