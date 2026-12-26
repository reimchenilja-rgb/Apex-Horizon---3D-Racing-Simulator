import React, { useEffect, useMemo, useRef } from 'react';
import { GLB_CIRCUIT_CONTROL_POINTS } from '../sim/glbCircuitLines';
import { GlbCircuitId } from '../scene/glbCircuitWorld';
import type { TimeOfDayMode } from '../scene/skyShader';

interface CircuitOutlineSvgProps {
  circuitId: GlbCircuitId;
  interactive?: boolean;
  timeOfDay?: TimeOfDayMode;
  className?: string;
}

const CORNER_CALLOUTS: Record<GlbCircuitId, ReadonlyArray<{ t: number; label: string }>> = {
  hungaroring: [
    { t: 0.11, label: 'TURN 1' },
    { t: 0.44, label: 'CHICANE' },
    { t: 0.78, label: 'MANSELL' },
  ],
  spa: [
    { t: 0.08, label: 'EAU ROUGE' },
    { t: 0.34, label: 'LES COMBES' },
    { t: 0.86, label: 'BLANCHIMONT' },
  ],
  silverstone: [
    { t: 0.40, label: 'COPSE' },
    { t: 0.56, label: 'MAGGOTTS' },
    { t: 0.74, label: 'STOWE' },
  ],
  imola: [
    { t: 0.14, label: 'TAMBURELLO' },
    { t: 0.34, label: 'TOSA' },
    { t: 0.84, label: 'RIVAZZA' },
  ],
  zandvoort: [
    { t: 0.14, label: 'TARZAN' },
    { t: 0.52, label: 'SCHEIVLAK' },
    { t: 0.90, label: 'LUYENDYK' },
  ],
};

const TIME_STROKE: Record<TimeOfDayMode, { stroke: string; glow: string }> = {
  afternoon: { stroke: '#f0f9ff', glow: 'rgba(125, 211, 252, 0.78)' },
  golden: { stroke: '#fff7ed', glow: 'rgba(251, 146, 60, 0.84)' },
  overcast: { stroke: '#e2e8f0', glow: 'rgba(148, 163, 184, 0.76)' },
  night: { stroke: '#eef2ff', glow: 'rgba(129, 140, 248, 0.88)' },
};

const TRAIL_COUNT = 6;

/**
 * Vector silhouette built directly from real 1:1 GLB circuit control points.
 * In `interactive` mode, renders outer neon glow, crimson start/finish line,
 * S1/S2/S3 sector markers, corner callouts, and an animated white telemetry dot
 * with a fading 6-dot comet trail via requestAnimationFrame (zero React re-renders).
 */
export const CircuitOutlineSvg: React.FC<CircuitOutlineSvgProps> = ({
  circuitId,
  interactive = false,
  timeOfDay = 'afternoon',
  className = '',
}) => {
  const pathRef = useRef<SVGPathElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const trailRefs = useRef<Array<SVGCircleElement | null>>([]);

  const { pathD, startTick, sectors, callouts } = useMemo(() => {
    const pts = GLB_CIRCUIT_CONTROL_POINTS[circuitId];
    if (!pts || pts.length < 3) {
      return {
        pathD: '',
        startTick: null as null | { x1: number; y1: number; x2: number; y2: number },
        sectors: [] as Array<{ x: number; y: number; lx: number; ly: number; label: string }>,
        callouts: [] as Array<{ x: number; y: number; label: string; anchor: 'start' | 'end' | 'middle' }>,
      };
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }

    const size = 260;
    const pad = interactive ? 40 : 28;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = (size - pad * 2) / Math.max(spanX, spanZ);
    const ox = (size - spanX * scale) * 0.5;
    const oz = (size - spanZ * scale) * 0.5;

    // Flip X & Z to match in-game minimap orientation (+X = left, +Z = up)
    // Stride dense 600-1000 pt standard splines down to ~220 SVG vertices for smooth 75 FPS menu rendering
    const stride = Math.max(1, Math.floor(pts.length / 220));
    const proj: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < pts.length; i += stride) {
      const p = pts[i];
      proj.push({
        x: size - (ox + (p.x - minX) * scale),
        y: size - (oz + (p.z - minZ) * scale),
      });
    }

    let cx = 0;
    let cy = 0;
    for (const p of proj) {
      cx += p.x;
      cy += p.y;
    }
    cx /= proj.length;
    cy /= proj.length;

    let d = `M ${proj[0].x.toFixed(1)} ${proj[0].y.toFixed(1)}`;
    for (let i = 1; i < proj.length; i++) {
      d += ` L ${proj[i].x.toFixed(1)} ${proj[i].y.toFixed(1)}`;
    }
    d += ' Z';

    const outwardNormalAt = (idx: number): { x: number; y: number; nx: number; ny: number } => {
      const n = proj.length;
      const p = proj[idx];
      const prev = proj[(idx - 1 + n) % n];
      const next = proj[(idx + 1) % n];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      let nx = -dy / len;
      let ny = dx / len;
      if ((p.x - cx) * nx + (p.y - cy) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      return { x: p.x, y: p.y, nx, ny };
    };

    const p0 = outwardNormalAt(0);
    const half = 7.5;

    const sectorList = [
      { t: 0.28, label: 'S1' },
      { t: 0.62, label: 'S2' },
      { t: 0.88, label: 'S3' },
    ].map((sec) => {
      const idx = Math.floor(sec.t * proj.length) % proj.length;
      const pt = outwardNormalAt(idx);
      return {
        x: pt.x,
        y: pt.y,
        lx: Math.max(18, Math.min(size - 18, pt.x + pt.nx * 16)),
        ly: Math.max(14, Math.min(size - 14, pt.y + pt.ny * 16)),
        label: sec.label,
      };
    });

    const calloutList = CORNER_CALLOUTS[circuitId].map((co) => {
      const idx = Math.floor(co.t * proj.length) % proj.length;
      const pt = outwardNormalAt(idx);
      const lx = Math.max(24, Math.min(size - 24, pt.x + pt.nx * 24));
      const ly = Math.max(14, Math.min(size - 10, pt.y + pt.ny * 20));
      const anchor: 'start' | 'end' | 'middle' =
        Math.abs(pt.nx) < 0.35 ? 'middle' : pt.nx > 0 ? 'start' : 'end';
      return { x: lx, y: ly, label: co.label, anchor };
    });

    return {
      pathD: d,
      startTick: {
        x1: p0.x - p0.nx * half,
        y1: p0.y - p0.ny * half,
        x2: p0.x + p0.nx * half,
        y2: p0.y + p0.ny * half,
      },
      sectors: sectorList,
      callouts: calloutList,
    };
  }, [circuitId, interactive]);

  useEffect(() => {
    if (!interactive) return;
    const pathEl = pathRef.current;
    if (!pathEl) return;
    const totalLen = pathEl.getTotalLength();
    if (!totalLen || !Number.isFinite(totalLen)) return;

    let rafId = 0;
    let progress = 0;

    const tick = () => {
      progress = (progress + 0.0024) % 1;
      const head = pathEl.getPointAtLength(progress * totalLen);
      const dot = dotRef.current;
      if (dot) {
        dot.setAttribute('cx', head.x.toFixed(1));
        dot.setAttribute('cy', head.y.toFixed(1));
      }
      for (let i = 0; i < TRAIL_COUNT; i++) {
        const c = trailRefs.current[i];
        if (!c) continue;
        const backT = (progress - (i + 1) * 0.009 + 1) % 1;
        const pt = pathEl.getPointAtLength(backT * totalLen);
        c.setAttribute('cx', pt.x.toFixed(1));
        c.setAttribute('cy', pt.y.toFixed(1));
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [interactive, circuitId, pathD]);

  const theme = TIME_STROKE[timeOfDay];

  if (!interactive) {
    return (
      <svg viewBox="0 0 260 260" className={`select-none ${className}`} fill="none" aria-hidden="true">
        <path
          d={pathD}
          stroke="#cbd5e1"
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg
      key={circuitId}
      viewBox="0 0 260 260"
      className={`select-none overflow-visible track-fade-enter ${className}`}
      fill="none"
      role="img"
      aria-label={`${circuitId} layout`}
      style={{ filter: `drop-shadow(0 0 14px ${theme.glow})` }}
    >
      {/* Wide soft ambient outer neon glow */}
      <path
        d={pathD}
        stroke={theme.glow}
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.30"
      />

      {/* Crisp bright vector racing line */}
      <path
        ref={pathRef}
        d={pathD}
        stroke={theme.stroke}
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Crimson start/finish line perpendicular to path */}
      {startTick && (
        <line
          x1={startTick.x1.toFixed(1)}
          y1={startTick.y1.toFixed(1)}
          x2={startTick.x2.toFixed(1)}
          y2={startTick.y2.toFixed(1)}
          stroke="#e11d2e"
          strokeWidth="4"
          strokeLinecap="round"
        />
      )}

      {/* 6-dot fading white telemetry comet trail */}
      {Array.from({ length: TRAIL_COUNT }, (_, i) => (
        <circle
          key={i}
          ref={(el) => {
            trailRefs.current[i] = el;
          }}
          cx="0"
          cy="0"
          r={(3.4 - i * 0.42).toFixed(2)}
          fill="#ffffff"
          opacity={(0.58 - i * 0.085).toFixed(2)}
        />
      ))}

      {/* Bright animated white telemetry dot */}
      <circle ref={dotRef} cx="0" cy="0" r="4.4" fill="#ffffff" />

      {/* Sector dots + S1/S2/S3 mono labels */}
      {sectors.map((sec) => (
        <g key={sec.label}>
          <circle cx={sec.x.toFixed(1)} cy={sec.y.toFixed(1)} r="2.4" fill="#e11d2e" />
          <text
            x={sec.lx.toFixed(1)}
            y={sec.ly.toFixed(1)}
            fill="rgba(255,255,255,0.62)"
            fontSize="8"
            fontFamily="JetBrains Mono, monospace"
            fontWeight="600"
            textAnchor="middle"
            dominantBaseline="middle"
          >
            {sec.label}
          </text>
        </g>
      ))}

      {/* Famous corner callouts */}
      {callouts.map((co) => (
        <text
          key={co.label}
          x={co.x.toFixed(1)}
          y={co.y.toFixed(1)}
          fill="rgba(255,255,255,0.38)"
          fontSize="6.8"
          fontFamily="JetBrains Mono, monospace"
          letterSpacing="0.12em"
          textAnchor={co.anchor}
        >
          {co.label}
        </text>
      ))}
    </svg>
  );
};
