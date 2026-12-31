import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Camera,
  Clock,
  Cloud,
  Eye,
  Flame,
  Moon,
  Pause,
  RotateCcw,
  Route,
  SlidersHorizontal,
  Sun,
  Sunset,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { RaceTrack } from '../sim/track';
import { AI_DIFFICULTY_CONFIG, AiDifficulty, DrivingAssists } from '../sim/vehiclePhysics';
import { AiReferenceLapSummary } from '../sim/aiReferenceLap';
import { formatLapTime, RaceMode } from '../sim/raceState';
import { CameraMode, LineRecordUiState, LiveTelemetryFrame, PerformanceMode, StartLightState } from '../scene/RacingEngine';
import { TIME_OF_DAY_PRESETS, TimeOfDayMode } from '../scene/skyShader';
import { GLB_CIRCUIT_CONFIGS, isGlbCircuitMode } from '../scene/glbCircuitWorld';
import { GLB_CIRCUIT_CONTROL_POINTS } from '../sim/glbCircuitLines';
import { LanguageCode, TRANSLATIONS } from '../sim/i18n';

export interface HudRefHandle {
  updateTelemetry: (frame: LiveTelemetryFrame) => void;
}

interface RacingHudProps {
  language?: LanguageCode;
  track: RaceTrack;
  raceMode: RaceMode;
  cameraMode: CameraMode;
  timeOfDay: TimeOfDayMode;
  muted: boolean;
  aiDifficulty: AiDifficulty;
  performanceMode: PerformanceMode;
  racingLineEnabled: boolean;
  motionBlurEnabled: boolean;
  showFpsCounter: boolean;
  speedUnit: 'kmh' | 'mph';
  glbCircuitAiEnabled: boolean;
  startLights?: StartLightState;
  lineRecordState?: LineRecordUiState;
  onResetCustomLine?: () => void;
  onDismissSavedLine?: () => void;
  aiReferenceLap?: AiReferenceLapSummary | null;
  onExportAiReferenceLap?: () => void;
  onDeleteAiReferenceLap?: () => void;
  assists: DrivingAssists;
  onCycleCamera: () => void;
  onLookBack: (active: boolean) => void;
  onCycleTimeOfDay: () => void;
  onToggleMute: () => void;
  onSelectAiDifficulty: (diff: AiDifficulty) => void;
  onTogglePerformanceMode: () => void;
  onToggleRacingLine: () => void;
  onToggleMotionBlur: () => void;
  onOpenSettings: () => void;
  hasCustomIdealLine?: boolean;
  onOpenLineEditor?: () => void;
  onResetCar: () => void;
  onRepairCar?: () => void;
  onPause: () => void;
  onAssistsChange: (partial: Partial<DrivingAssists>) => void;
  onTouchControl: (key: 'throttle' | 'brake' | 'steer' | 'handbrake', val: number | boolean) => void;
}

// Main tachometer ring geometry (170x170 viewBox)
const TACHO_R = 68;
const TACHO_CIRC = 2 * Math.PI * TACHO_R;
const TACHO_SWEEP_DEG = 260;
const TACHO_SWEEP = (TACHO_CIRC * TACHO_SWEEP_DEG) / 360;
const TACHO_START_DEG = 140;

// Left-side curved pedal arcs flanking the tachometer
const PEDAL_ARC_R_THROTTLE = 84;
const PEDAL_ARC_R_BRAKE = 77;
const PEDAL_ARC_CIRC_T = 2 * Math.PI * PEDAL_ARC_R_THROTTLE;
const PEDAL_ARC_CIRC_B = 2 * Math.PI * PEDAL_ARC_R_BRAKE;
const PEDAL_ARC_SWEEP_T = PEDAL_ARC_CIRC_T * (64 / 360);
const PEDAL_ARC_SWEEP_B = PEDAL_ARC_CIRC_B * (56 / 360);

const SHIFT_LED_COUNT = 10;

export const RacingHud = React.forwardRef<HudRefHandle, RacingHudProps>(
  (
    {
      language = 'de',
      track,
      raceMode,
      cameraMode,
      timeOfDay,
      muted,
      aiDifficulty,
      performanceMode,
      racingLineEnabled,
      motionBlurEnabled,
      showFpsCounter,
      speedUnit,
      glbCircuitAiEnabled,
      startLights,
      lineRecordState,
      onResetCustomLine,
      onDismissSavedLine,
      aiReferenceLap,
      onExportAiReferenceLap,
      onDeleteAiReferenceLap,
      assists,
      onCycleCamera,
      onLookBack,
      onCycleTimeOfDay,
      onToggleMute,
      onSelectAiDifficulty,
      onTogglePerformanceMode,
      onToggleRacingLine,
      onToggleMotionBlur,
      onOpenSettings,
      hasCustomIdealLine = false,
      onOpenLineEditor,
      onResetCar,
      onRepairCar,
      onPause,
      onAssistsChange,
      onTouchControl,
    },
    ref,
  ) => {
    const t = TRANSLATIONS[language];
    const tRef = useRef(t);
    useEffect(() => {
      tRef.current = t;
    }, [t]);
    const isGlb = isGlbCircuitMode(raceMode);
    const glbCfg = isGlb ? GLB_CIRCUIT_CONFIGS[raceMode] : null;
    const [setupOpen, setSetupOpen] = useState(false);
    const [copiedLineJson, setCopiedLineJson] = useState(false);
    const assistsRef = useRef<DrivingAssists>(assists);
    useEffect(() => {
      assistsRef.current = assists;
    }, [assists]);
    const speedUnitRef = useRef<'kmh' | 'mph'>(speedUnit);
    useEffect(() => {
      speedUnitRef.current = speedUnit;
    }, [speedUnit]);

    // Direct DOM refs updated without React re-renders for rock-solid 75 FPS
    const speedRef = useRef<HTMLSpanElement>(null);
    const gearRef = useRef<HTMLSpanElement>(null);
    const rpmValRef = useRef<HTMLSpanElement>(null);
    const rpmArcRef = useRef<SVGCircleElement>(null);
    const shiftLedRefs = useRef<Array<HTMLSpanElement | null>>([]);
    const throttleArcRef = useRef<SVGCircleElement>(null);
    const brakeArcRef = useRef<SVGCircleElement>(null);
    const absLedRef = useRef<HTMLSpanElement>(null);
    const tcsLedRef = useRef<HTMLSpanElement>(null);
    const escLedRef = useRef<HTMLSpanElement>(null);
    const gDotRef = useRef<HTMLDivElement>(null);
    const gValRef = useRef<HTMLSpanElement>(null);
    const steerAuthBarRef = useRef<HTMLDivElement>(null);
    const steerPipRef = useRef<HTMLDivElement>(null);
    const damageBoxRef = useRef<HTMLDivElement>(null);
    const damageBarRef = useRef<HTMLDivElement>(null);
    const damagePctRef = useRef<HTMLSpanElement>(null);

    const posRef = useRef<HTMLSpanElement>(null);
    const lapRef = useRef<HTMLSpanElement>(null);
    const lapTimeRef = useRef<HTMLSpanElement>(null);
    const bestTimeRef = useRef<HTMLSpanElement>(null);
    const driftTotalRef = useRef<HTMLSpanElement>(null);
    const circuitSectorRef = useRef<HTMLSpanElement>(null);
    const fpsRef = useRef<HTMLSpanElement>(null);
    const standingRowRefs = useRef<Array<HTMLDivElement | null>>([null, null, null, null]);
    const standingNameRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null, null]);
    const standingGapRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null, null]);
    const standingDotRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null, null]);
    const ghostBadgeRef = useRef<HTMLDivElement>(null);

    const driftToastRef = useRef<HTMLDivElement>(null);
    const driftToastPointsRef = useRef<HTMLSpanElement>(null);
    const driftToastMultRef = useRef<HTMLSpanElement>(null);
    const lapBannerRef = useRef<HTMLDivElement>(null);
    const warningBadgeRef = useRef<HTMLDivElement>(null);
    const minimapCanvasRef = useRef<HTMLCanvasElement>(null);

    // Precompute smooth track outline points + S1/S2/S3 points (used for both procedural & 1:1 GLB circuits)
    const minimapTrackPts = useRef<Array<{ x: number; y: number }>>([]);
    const minimapTransform = useRef<{ minX: number; minZ: number; scale: number; ox: number; oz: number }>({
      minX: 0,
      minZ: 0,
      scale: 1,
      ox: 0,
      oz: 0,
    });

    useEffect(() => {
      const size = 152;
      const pad = 18;
      const sourcePts =
        isGlb && raceMode in GLB_CIRCUIT_CONTROL_POINTS && !lineRecordState?.hasCustomLine
          ? GLB_CIRCUIT_CONTROL_POINTS[raceMode as keyof typeof GLB_CIRCUIT_CONTROL_POINTS]
          : track.samples;

      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < sourcePts.length; i++) {
        const s = sourcePts[i];
        if (s.x < minX) minX = s.x;
        if (s.x > maxX) maxX = s.x;
        if (s.z < minZ) minZ = s.z;
        if (s.z > maxZ) maxZ = s.z;
      }

      const spanX = Math.max(1, maxX - minX);
      const spanZ = Math.max(1, maxZ - minZ);
      const scale = (size - pad * 2) / Math.max(spanX, spanZ);
      const ox = (size - spanX * scale) * 0.5;
      const oz = (size - spanZ * scale) * 0.5;
      minimapTransform.current = { minX, minZ, scale, ox, oz };

      const pts: Array<{ x: number; y: number }> = [];
      const stride = Math.max(1, Math.floor(sourcePts.length / 180));
      for (let i = 0; i < sourcePts.length; i += stride) {
        const s = sourcePts[i];
        pts.push({
          x: size - (ox + (s.x - minX) * scale),
          y: size - (oz + (s.z - minZ) * scale),
        });
      }
      minimapTrackPts.current = pts;
    }, [track, isGlb, raceMode, lineRecordState?.hasCustomLine]);

    useImperativeHandle(
      ref,
      () => ({
        updateTelemetry(f: LiveTelemetryFrame) {
          // Speedometer & Gear
          if (speedRef.current) {
            const shown = speedUnitRef.current === 'mph' ? f.speedKmh * 0.621371 : f.speedKmh;
            speedRef.current.textContent = String(Math.round(shown));
          }
          if (gearRef.current) {
            gearRef.current.textContent = f.gear === -1 ? 'R' : String(f.gear);
          }
          if (rpmValRef.current) {
            rpmValRef.current.textContent = `${Math.round(f.rpm).toLocaleString('en-US')}`;
          }

          const rpmRatio = Math.max(0, Math.min(1, f.rpm / Math.max(1000, f.maxRpm)));
          if (rpmArcRef.current) {
            rpmArcRef.current.style.strokeDashoffset = String(TACHO_SWEEP * (1 - rpmRatio));
          }

          // 10-LED Shift Light Strip (green -> amber -> crimson -> flashing blue near redline)
          const redNorm = Math.max(0.55, Math.min(0.98, f.redlineRpm / Math.max(1000, f.maxRpm)));
          const shiftProg = Math.max(0, Math.min(1, (rpmRatio - 0.45) / Math.max(0.1, redNorm - 0.45)));
          const litLeds = f.rpm > 1400 ? Math.round(shiftProg * SHIFT_LED_COUNT) : 0;
          const flash = rpmRatio >= redNorm * 0.96 && Math.floor(performance.now() / 65) % 2 === 0;
          for (let i = 0; i < SHIFT_LED_COUNT; i++) {
            const el = shiftLedRefs.current[i];
            if (!el) continue;
            const on = flash || i < litLeds;
            if (!on) {
              el.style.backgroundColor = 'rgba(255,255,255,0.10)';
              el.style.boxShadow = 'none';
            } else if (flash) {
              el.style.backgroundColor = '#38bdf8';
              el.style.boxShadow = '0 0 8px rgba(56,189,248,0.95)';
            } else if (i < 4) {
              el.style.backgroundColor = '#22c55e';
              el.style.boxShadow = '0 0 6px rgba(34,197,94,0.8)';
            } else if (i < 7) {
              el.style.backgroundColor = '#f59e0b';
              el.style.boxShadow = '0 0 6px rgba(245,158,11,0.85)';
            } else {
              el.style.backgroundColor = '#ef4444';
              el.style.boxShadow = '0 0 8px rgba(239,68,68,0.95)';
            }
          }

          // Curved left-side pedal arcs
          if (throttleArcRef.current) {
            const val = Math.max(0.015, Math.min(1, f.throttle));
            throttleArcRef.current.style.strokeDashoffset = String(PEDAL_ARC_SWEEP_T * (1 - val));
          }
          if (brakeArcRef.current) {
            const val = Math.max(0.015, Math.min(1, f.brake));
            brakeArcRef.current.style.strokeDashoffset = String(PEDAL_ARC_SWEEP_B * (1 - val));
          }

          const applyAssistLed = (
            el: HTMLSpanElement | null,
            enabled: boolean,
            active: boolean,
            activeColor: string,
          ) => {
            if (!el) return;
            if (!enabled) {
              el.style.color = 'rgba(100,116,139,0.28)';
              el.style.textDecoration = 'line-through';
              el.style.textShadow = 'none';
            } else if (active) {
              el.style.color = activeColor;
              el.style.textDecoration = 'none';
              el.style.textShadow = `0 0 8px ${activeColor}`;
            } else {
              el.style.color = 'rgba(148,163,184,0.68)';
              el.style.textDecoration = 'none';
              el.style.textShadow = 'none';
            }
          };
          applyAssistLed(absLedRef.current, assistsRef.current.abs, f.absActive, '#f5b82e');
          applyAssistLed(tcsLedRef.current, assistsRef.current.tcs, f.tcsActive, '#38bdf8');
          applyAssistLed(escLedRef.current, assistsRef.current.esc, f.escActive, '#34d399');

          // Circular G-Force Ball & numeric G value
          const gTotal = Math.hypot(f.accelLatG, f.accelLongG);
          if (gDotRef.current) {
            const gx = Math.max(-1, Math.min(1, -f.accelLatG / 1.6)) * 26;
            const gy = Math.max(-1, Math.min(1, f.accelLongG / 1.6)) * 26;
            gDotRef.current.style.transform = `translate(${gx.toFixed(1)}px, ${gy.toFixed(1)}px)`;
          }
          if (gValRef.current) {
            gValRef.current.textContent = `${gTotal.toFixed(2)} G`;
          }
          if (steerAuthBarRef.current) {
            steerAuthBarRef.current.style.width = `${Math.max(8, Math.min(100, f.steerAuthority * 100)).toFixed(1)}%`;
          }
          if (steerPipRef.current) {
            steerPipRef.current.style.left = `${Math.max(0, Math.min(100, 50 + f.steerNormalized * 50)).toFixed(1)}%`;
          }

          // Vehicle damage readout (visible only when damage > 0%)
          if (damageBoxRef.current) {
            const dmg = Math.max(0, Math.min(100, f.damagePct ?? 0));
            const visible = dmg > 0;
            damageBoxRef.current.style.opacity = visible ? '1' : '0';
            damageBoxRef.current.style.pointerEvents = visible ? 'auto' : 'none';
            if (visible) {
              const color = dmg >= 60 ? '#ef4444' : dmg >= 35 ? '#f97316' : '#f5b82e';
              if (damageBarRef.current) {
                damageBarRef.current.style.width = `${dmg}%`;
                damageBarRef.current.style.backgroundColor = color;
              }
              if (damagePctRef.current) {
                damagePctRef.current.textContent = `${dmg}%`;
                damagePctRef.current.style.color = color;
              }
            }
          }

          // Top-left unified race telemetry card
          if (posRef.current) {
            posRef.current.textContent = `${f.position}/${f.totalRacers}`;
          }
          if (lapRef.current) {
            lapRef.current.textContent =
              raceMode === 'race' || (raceMode !== 'timeattack' && f.totalRacers > 1)
                ? `${Math.min(f.lap, f.totalLaps)}/${f.totalLaps}`
                : `R${f.lap}`;
          }
          if (lapTimeRef.current) {
            lapTimeRef.current.textContent = formatLapTime(f.currentLapSec);
          }
          if (bestTimeRef.current) {
            bestTimeRef.current.textContent = formatLapTime(f.bestLapSec);
          }
          if (driftTotalRef.current) {
            driftTotalRef.current.textContent = `${f.driftTotalScore} PTS`;
          }
          if (circuitSectorRef.current && f.circuitSector) {
            circuitSectorRef.current.textContent = f.circuitSector;
          }
          if (fpsRef.current) {
            fpsRef.current.textContent = `${f.fps} FPS`;
            fpsRef.current.style.color =
              f.fps >= 50 ? '#34d399' : f.fps >= 30 ? '#f5b82e' : '#ff5a6b';
          }
          if (ghostBadgeRef.current) {
            ghostBadgeRef.current.style.opacity = f.hasGhost ? '1' : '0';
          }
          if (raceMode === 'race' || (isGlb && f.totalRacers > 1)) {
            for (let i = 0; i < 4; i++) {
              const entry = f.standings[i];
              const rowEl = standingRowRefs.current[i];
              if (!rowEl) continue;
              if (!entry) {
                rowEl.style.display = 'none';
                continue;
              }
              rowEl.style.display = 'flex';
              if (entry.isPlayer) {
                rowEl.style.backgroundColor = 'rgba(245,184,46,0.14)';
                rowEl.style.borderColor = 'rgba(245,184,46,0.55)';
                rowEl.style.color = '#f8fafc';
              } else {
                rowEl.style.backgroundColor = 'transparent';
                rowEl.style.borderColor = 'transparent';
                rowEl.style.color = '#dbe4f0';
              }
              const dotEl = standingDotRefs.current[i];
              if (dotEl) dotEl.style.backgroundColor = entry.isPlayer ? '#f5b82e' : entry.color;
              const nameEl = standingNameRefs.current[i];
              if (nameEl) {
                nameEl.textContent = entry.isPlayer
                  ? `${i + 1}. ${tRef.current.common.you}`
                  : `${i + 1}. ${entry.name}`;
              }
              const gapEl = standingGapRefs.current[i];
              if (gapEl) {
                if (entry.isPlayer) {
                  gapEl.textContent = tRef.current.common.you.toUpperCase();
                  gapEl.style.backgroundColor = '#e11d2e';
                  gapEl.style.color = '#ffffff';
                  gapEl.style.padding = '1px 6px';
                  gapEl.style.borderRadius = '4px';
                } else {
                  const sign = entry.gapSec >= 0 ? '+' : '-';
                  gapEl.textContent = `${sign}${Math.abs(entry.gapSec).toFixed(1)}s`;
                  gapEl.style.backgroundColor = 'transparent';
                  gapEl.style.color = entry.gapSec > 0 ? '#fb7185' : '#34d399';
                  gapEl.style.padding = '0';
                }
              }
            }
          }

          // Center-top Drift combo toast
          if (driftToastRef.current) {
            const showDrift = f.driftCombo > 15;
            driftToastRef.current.style.opacity = showDrift ? '1' : '0';
            if (showDrift) {
              if (driftToastPointsRef.current) driftToastPointsRef.current.textContent = `+${f.driftCombo}`;
              if (driftToastMultRef.current) driftToastMultRef.current.textContent = `×${f.driftMultiplier}`;
            }
          }

          if (lapBannerRef.current) {
            if (f.bannerText) {
              lapBannerRef.current.textContent = f.bannerText;
              lapBannerRef.current.style.opacity = '1';
            } else {
              lapBannerRef.current.style.opacity = '0';
            }
          }

          if (warningBadgeRef.current) {
            if (f.wrongWay) {
              warningBadgeRef.current.textContent = tRef.current.hud.wrongWay;
              warningBadgeRef.current.style.borderColor = '#e02438';
              warningBadgeRef.current.style.color = '#ff6b7a';
              warningBadgeRef.current.style.opacity = '1';
            } else if (f.surface === 'gravel' || f.surface === 'grass') {
              warningBadgeRef.current.textContent = f.surface === 'gravel' ? 'KIES' : 'GRAS';
              warningBadgeRef.current.style.borderColor = '#f5b82e';
              warningBadgeRef.current.style.color = '#f5b82e';
              warningBadgeRef.current.style.opacity = '1';
            } else {
              warningBadgeRef.current.style.opacity = '0';
            }
          }

          // Bottom-left floating glowing vector minimap (works cleanly for both GLB & procedural circuits)
          const canvas = minimapCanvasRef.current;
          if (canvas) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
              const size = 152;
              ctx.clearRect(0, 0, size, size);
              const pts = minimapTrackPts.current;
              const tf = minimapTransform.current;
              if (pts.length > 2) {
                // Soft dark outer halo for legibility over bright grass/asphalt
                ctx.beginPath();
                ctx.moveTo(pts[0].x, pts[0].y);
                for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
                ctx.closePath();
                ctx.strokeStyle = 'rgba(6, 10, 18, 0.72)';
                ctx.lineWidth = 8.5;
                ctx.lineJoin = 'round';
                ctx.stroke();

                // Soft cyan telemetry glow
                ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
                ctx.lineWidth = 5.5;
                ctx.stroke();

                // Crisp white-ice track centerline
                ctx.strokeStyle = 'rgba(240, 249, 255, 0.94)';
                ctx.lineWidth = 2.6;
                ctx.stroke();

                // Start/finish red tick mark perpendicular to track
                const p0 = pts[0];
                const p1 = pts[1];
                const dx = p1.x - p0.x;
                const dy = p1.y - p0.y;
                const mag = Math.hypot(dx, dy) || 1;
                const nx = (-dy / mag) * 6.5;
                const ny = (dx / mag) * 6.5;
                ctx.beginPath();
                ctx.moveTo(p0.x - nx, p0.y - ny);
                ctx.lineTo(p0.x + nx, p0.y + ny);
                ctx.strokeStyle = '#ef4444';
                ctx.lineWidth = 3;
                ctx.lineCap = 'round';
                ctx.stroke();

                // Subtle S1 / S2 / S3 badges
                ctx.font = 'bold 7.5px JetBrains Mono, monospace';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                for (const [frac, label] of [
                  [0.28, 'S1'],
                  [0.60, 'S2'],
                  [0.86, 'S3'],
                ] as const) {
                  const pt = pts[Math.floor(frac * pts.length) % pts.length];
                  ctx.fillStyle = 'rgba(8, 12, 20, 0.85)';
                  ctx.beginPath();
                  ctx.roundRect(pt.x - 8, pt.y - 5.5, 16, 11, 3);
                  ctx.fill();
                  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
                  ctx.lineWidth = 0.8;
                  ctx.stroke();
                  ctx.fillStyle = 'rgba(226,232,240,0.85)';
                  ctx.fillText(label, pt.x, pt.y + 0.3);
                }

                // Rival blue dots
                for (const r of f.racersMinimap) {
                  if (r.isPlayer) continue;
                  const mx = size - (tf.ox + (r.x - tf.minX) * tf.scale);
                  const my = size - (tf.oz + (r.z - tf.minZ) * tf.scale);
                  ctx.beginPath();
                  ctx.arc(mx, my, 3.6, 0, Math.PI * 2);
                  ctx.fillStyle = '#38bdf8';
                  ctx.fill();
                  ctx.lineWidth = 1.4;
                  ctx.strokeStyle = '#060a12';
                  ctx.stroke();
                }

                // Player bright gold directional dot + YOU pill
                const player = f.racersMinimap.find((r) => r.isPlayer);
                if (player) {
                  const mx = size - (tf.ox + (player.x - tf.minX) * tf.scale);
                  const my = size - (tf.oz + (player.z - tf.minZ) * tf.scale);
                  ctx.beginPath();
                  ctx.arc(mx, my, 7.5, 0, Math.PI * 2);
                  ctx.fillStyle = 'rgba(245, 184, 46, 0.28)';
                  ctx.fill();

                  const dirX = -Math.sin(player.heading);
                  const dirY = -Math.cos(player.heading);
                  const perpX = -dirY;
                  const perpY = dirX;
                  ctx.beginPath();
                  ctx.moveTo(mx + dirX * 6.5, my + dirY * 6.5);
                  ctx.lineTo(mx - dirX * 4 + perpX * 4.2, my - dirY * 4 + perpY * 4.2);
                  ctx.lineTo(mx - dirX * 2, my - dirY * 2);
                  ctx.lineTo(mx - dirX * 4 - perpX * 4.2, my - dirY * 4 - perpY * 4.2);
                  ctx.closePath();
                  ctx.fillStyle = '#f5b82e';
                  ctx.fill();
                  ctx.lineWidth = 1.3;
                  ctx.strokeStyle = '#060a12';
                  ctx.stroke();
                }
              }
            }
          }
        },
      }),
      [raceMode, isGlb],
    );

    const camLabel =
      cameraMode === 'chase'
        ? t.hud.cameras.chase
        : cameraMode === 'cockpit'
          ? t.hud.cameras.cockpit
          : cameraMode === 'dash'
            ? t.hud.cameras.dash
            : cameraMode === 'hood'
              ? t.hud.cameras.hood
              : t.hud.cameras.bumper;
    const timeLabel = t.time[timeOfDay].toUpperCase();
    const TimeIcon =
      timeOfDay === 'night'
        ? Moon
        : timeOfDay === 'golden'
          ? Sunset
          : timeOfDay === 'overcast'
            ? Cloud
            : Sun;
    const circuitTitle = glbCfg ? glbCfg.name : track.config.name.toUpperCase();
    const circuitLen = glbCfg ? glbCfg.lengthLabel : track.config.lengthLabel;

    return (
      <div className="fixed inset-0 z-10 pointer-events-none select-none">
        {/* TOP-LEFT: Unified Dark-Glass Telemetry Card matching reference */}
        <div className="absolute top-3.5 left-3.5 sm:top-5 sm:left-5 flex flex-col gap-1.5">
          <div className="rounded-xl bg-[#0b0f17]/88 border border-white/[0.12] shadow-[0_14px_38px_rgba(0,0,0,0.48)] px-3.5 py-2.5 min-w-[242px] max-w-[285px]">
            {/* Circuit & Live Sector Header */}
            <div className="flex items-center gap-2 pb-2 border-b border-white/[0.08]">
              {glbCfg && <span className="text-sm leading-none shrink-0">{glbCfg.flag}</span>}
              <div className="flex items-center gap-1.5 min-w-0 font-mono-tech text-[9.5px] uppercase tracking-[0.12em]">
                <span className="font-bold text-white truncate">{circuitTitle}</span>
                <span className="text-white/30">·</span>
                <span
                  ref={circuitSectorRef}
                  data-testid="hud-circuit-sector"
                  className="text-sky-300/90 truncate"
                >
                  START-ZIEL
                </span>
              </div>
            </div>

            {/* Primary Stats: POS / LAP + TIME / BEST / DRIFT */}
            {!(isGlb && !glbCircuitAiEnabled) && (
              <div className="flex items-center justify-between gap-4 py-2 border-b border-white/[0.08]">
                <div className="flex items-center gap-3.5">
                  {(raceMode === 'race' || (isGlb && glbCircuitAiEnabled)) && (
                    <div className="flex flex-col">
                      <span className="text-[8.5px] font-mono-tech uppercase tracking-[0.16em] text-white/45 leading-none">
                        {t.hud.pos}
                      </span>
                      <span
                        ref={posRef}
                        data-testid="hud-position"
                        className="font-rajdhani font-bold text-[24px] leading-tight text-white tabular-nums mt-0.5"
                      >
                        4/4
                      </span>
                    </div>
                  )}
                  <div className="flex flex-col">
                    <span className="text-[8.5px] font-mono-tech uppercase tracking-[0.16em] text-white/45 leading-none">
                      {t.hud.lap}
                    </span>
                    <span
                      ref={lapRef}
                      data-testid="hud-lap"
                      className="font-rajdhani font-bold text-[24px] leading-tight text-white tabular-nums mt-0.5"
                    >
                      {raceMode === 'timeattack' ? 'R1' : '1/3'}
                    </span>
                  </div>
                </div>

                <div className="hidden sm:flex flex-col gap-0.5 min-w-[116px] text-[10px] font-mono-tech">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 text-white/45">
                      <Clock className="w-2.5 h-2.5" />
                      {t.hud.time}
                    </span>
                    <span ref={lapTimeRef} className="text-white font-semibold tabular-nums">
                      00:00.00
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 text-white/45">
                      <Timer className="w-2.5 h-2.5" />
                      {t.hud.best}
                    </span>
                    <span ref={bestTimeRef} className="text-sky-300 font-semibold tabular-nums">
                      --:--.--
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 text-white/45">
                      <Flame className="w-2.5 h-2.5" />
                      {t.hud.drift}
                    </span>
                    <span ref={driftTotalRef} className="text-amber-300 font-semibold tabular-nums">
                      0 PTS
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Live Standings */}
            {raceMode === 'race' || (isGlb && glbCircuitAiEnabled) ? (
              <div className="hidden sm:flex flex-col gap-1 pt-2">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    ref={(el) => {
                      standingRowRefs.current[i] = el;
                    }}
                    className="flex items-center justify-between gap-2 px-2 py-0.5 rounded-md border border-transparent text-[10px] font-mono-tech leading-tight transition-colors"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        ref={(el) => {
                          standingDotRefs.current[i] = el;
                        }}
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                      />
                      <span
                        ref={(el) => {
                          standingNameRefs.current[i] = el;
                        }}
                        className="truncate font-semibold"
                      >
                        -
                      </span>
                    </div>
                    <span
                      ref={(el) => {
                        standingGapRefs.current[i] = el;
                      }}
                      className="text-[9.5px] font-bold tabular-nums shrink-0"
                    >
                      --
                    </span>
                  </div>
                ))}
              </div>
            ) : raceMode === 'timeattack' ? (
              <div
                ref={ghostBadgeRef}
                className="hidden sm:flex items-center gap-1.5 pt-2 text-[9.5px] font-mono-tech font-bold uppercase tracking-wider text-sky-300 opacity-0 transition-opacity"
              >
                <span className="w-2 h-2 rounded-full bg-sky-400" />
                <span>GHOST AKTIV</span>
              </div>
            ) : null}

            {/* Minimal Drive-to-Train AI Reference Lap status badge */}
            {aiReferenceLap && (
              <div
                data-testid="hud-ai-ref-badge"
                className="pointer-events-auto flex items-center justify-between gap-2 pt-2 mt-1.5 border-t border-white/10 text-[9.5px] font-mono-tech"
              >
                <div className="flex items-center gap-1.5 min-w-0 text-emerald-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                  <span className="uppercase tracking-wider font-bold">KI-REF</span>
                  <span className="tabular-nums text-white/80 font-semibold">
                    {formatLapTime(aiReferenceLap.lapTimeSec)}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {onExportAiReferenceLap && (
                    <button
                      type="button"
                      tabIndex={-1}
                      title="KI-Referenzrunde als JSON exportieren"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onExportAiReferenceLap();
                      }}
                      className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/30 uppercase tracking-wider font-semibold text-[8.5px] transition-colors cursor-pointer"
                    >
                      JSON
                    </button>
                  )}
                  {onDeleteAiReferenceLap && (
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label="KI-Referenzrunde löschen"
                      title="KI-Referenzrunde löschen"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onDeleteAiReferenceLap();
                      }}
                      className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/15 text-white/60 hover:text-rose-300 hover:border-rose-400/50 text-[9.5px] leading-none transition-colors cursor-pointer"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* CENTER-TOP: REC LINE badge + JSON export bar + FIA 5-Light Start Gantry + Drift Combo / Lap Banner / Off-Track Badge */}
        <div className="absolute top-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2">
          {lineRecordState?.recording && (
            <div
              data-testid="hud-rec-line"
              className="pointer-events-auto flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#1a0a0d]/95 border border-[#ef4444]/80 shadow-[0_0_20px_rgba(239,68,68,0.45)]"
            >
              <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444] animate-pulse shadow-[0_0_8px_rgba(239,68,68,0.95)]" />
              <span className="font-mono-tech font-bold text-[10.5px] uppercase tracking-[0.16em] text-white">
                REC LINE
              </span>
              <span className="font-mono-tech text-[10px] text-white/70 tabular-nums">
                · {lineRecordState.pointCount} PTS · {lineRecordState.distanceM} m · SHIFT+R
              </span>
            </div>
          )}
          {!lineRecordState?.recording && lineRecordState?.notice && (
            <div className="rounded-full bg-[#0b0f17]/92 border border-[#34d399]/50 px-4 py-1 font-mono-tech font-semibold text-[10px] uppercase tracking-[0.14em] text-[#34d399]">
              {lineRecordState.notice}
            </div>
          )}
          {!lineRecordState?.recording && lineRecordState?.savedJson && (
            <div
              data-testid="hud-saved-line"
              className="pointer-events-auto flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-[#090d14]/95 border border-white/15 shadow-[0_10px_28px_rgba(0,0,0,0.75)]"
            >
              <span className="font-mono-tech text-[10px] text-white/80 uppercase tracking-[0.12em]">
                {lineRecordState.circuitId.toUpperCase()} · {lineRecordState.savedCount} PTS
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  const blob = new Blob([lineRecordState.savedJson!], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `apex-line-${lineRecordState.circuitId}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="px-2.5 py-0.5 rounded-md bg-[#22c55e]/20 border border-[#22c55e]/60 font-mono-tech font-semibold text-[9.5px] uppercase tracking-wider text-[#4ade80] hover:bg-[#22c55e]/35 transition-colors cursor-pointer"
              >
                Download JSON
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  navigator.clipboard?.writeText(lineRecordState.savedJson!).catch(() => {});
                  setCopiedLineJson(true);
                  window.setTimeout(() => setCopiedLineJson(false), 1800);
                }}
                className="px-2.5 py-0.5 rounded-md bg-white/[0.08] border border-white/20 font-mono-tech font-semibold text-[9.5px] uppercase tracking-wider text-white/85 hover:bg-white/[0.16] transition-colors cursor-pointer"
              >
                {copiedLineJson ? 'KOPIERT' : 'Copy JSON'}
              </button>
              {onResetCustomLine && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onResetCustomLine();
                  }}
                  className="px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/15 font-mono-tech font-semibold text-[9.5px] uppercase tracking-wider text-white/60 hover:text-white transition-colors cursor-pointer"
                >
                  Standard
                </button>
              )}
              {onDismissSavedLine && (
                <button
                  type="button"
                  aria-label="Schließen"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onDismissSavedLine();
                  }}
                  className="px-1.5 py-0.5 font-mono-tech text-[11px] text-white/50 hover:text-white cursor-pointer"
                >
                  ×
                </button>
              )}
            </div>
          )}
          {startLights?.active && (
            <div
              data-testid="hud-start-lights"
              className="flex items-center gap-2.5 px-5 py-3 rounded-xl bg-[#090c12]/95 border border-white/20 shadow-[0_12px_36px_rgba(0,0,0,0.85)]"
            >
              {startLights.goFlash ? (
                <div className="font-rajdhani font-bold italic text-2xl sm:text-3xl tracking-[0.22em] text-[#34d399] drop-shadow-[0_0_16px_rgba(52,211,153,0.9)] px-6">
                  {t.hud.go}
                </div>
              ) : (
                [1, 2, 3, 4, 5].map((idx) => {
                  const lit = startLights.redLights >= idx;
                  return (
                    <div
                      key={idx}
                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-full border-2 transition-all duration-100"
                      style={{
                        borderColor: lit ? '#ff8a96' : 'rgba(255,255,255,0.16)',
                        backgroundColor: lit ? '#ef4444' : '#1b1416',
                        boxShadow: lit
                          ? '0 0 22px rgba(239,68,68,0.95), inset 0 0 8px rgba(255,255,255,0.65)'
                          : 'inset 0 2px 6px rgba(0,0,0,0.85)',
                      }}
                    />
                  );
                })
              )}
            </div>
          )}
          <div
            ref={warningBadgeRef}
            className="rounded-lg bg-[#0b0f17]/90 px-4 py-1 font-mono-tech font-bold text-[10.5px] uppercase tracking-[0.18em] border-b-2 transition-opacity duration-150 opacity-0"
          />
          <div
            ref={lapBannerRef}
            className="rounded-lg bg-[#0b0f17]/90 px-5 py-1.5 font-rajdhani font-bold text-base uppercase tracking-[0.14em] text-[#f5b82e] border-b-2 border-b-[#f5b82e] transition-opacity duration-200 opacity-0"
          />
          <div
            ref={driftToastRef}
            className="rounded-lg bg-[#0b0f17]/90 px-4 py-1.5 flex items-center gap-2.5 border-l-[3px] border-l-[#f5b82e] transition-opacity duration-150 opacity-0"
          >
            <span className="text-[10px] font-mono-tech font-bold uppercase tracking-widest text-white/60">
              DRIFT
            </span>
            <span ref={driftToastPointsRef} className="font-rajdhani font-bold text-xl text-[#f5b82e] tabular-nums">
              +0
            </span>
            <span
              ref={driftToastMultRef}
              className="font-mono-tech font-bold text-[10px] px-1.5 py-0.5 rounded bg-[#e11d2e] text-white tabular-nums"
            >
              ×1
            </span>
          </div>
        </div>

        {/* TOP-RIGHT: Single Unified Horizontal Utility Pill Bar matching reference */}
        <div className="absolute top-3.5 right-3.5 sm:top-5 sm:right-5 flex flex-col items-end gap-2 pointer-events-auto">
          <div className="rounded-xl bg-[#0b0f17]/88 border border-white/[0.12] shadow-[0_14px_38px_rgba(0,0,0,0.48)] px-1.5 py-1 flex items-center gap-0.5">
            {showFpsCounter && (
              <div
                data-testid="hud-fps"
                title="Bilder pro Sekunde (FPS)"
                className="px-2.5 py-1 rounded-lg bg-emerald-500/12 border border-emerald-400/25 flex items-center select-none pointer-events-none mr-1"
              >
                <span
                  ref={fpsRef}
                  className="font-mono-tech font-bold text-[10px] tabular-nums text-emerald-400"
                >
                  60 FPS
                </span>
              </div>
            )}

            <button
              type="button"
              tabIndex={-1}
              aria-label={`Kamera wechseln (${camLabel})`}
              title="Kamera wechseln [C]"
              onClick={(e) => {
                e.currentTarget.blur();
                onCycleCamera();
              }}
              className="px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 text-white/80 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span className="hidden md:inline font-mono-tech text-[9.5px] font-semibold uppercase tracking-wider">
                {camLabel}
              </span>
            </button>

            <span className="w-px h-4 bg-white/10" />

            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-lookback"
              aria-label="Nach hinten schauen"
              title="Nach hinten schauen halten [B / V]"
              onPointerDown={(e) => {
                e.currentTarget.blur();
                onLookBack(true);
              }}
              onPointerUp={() => onLookBack(false)}
              onPointerLeave={() => onLookBack(false)}
              onPointerCancel={() => onLookBack(false)}
              className="px-2 py-1.5 rounded-lg flex items-center justify-center text-white/75 hover:text-white hover:bg-white/[0.08] active:text-[#f5b82e] transition-colors cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-white/10" />

            <button
              type="button"
              tabIndex={-1}
              data-testid="hud-time-toggle"
              aria-label={`Lichtstimmung wechseln (${TIME_OF_DAY_PRESETS[timeOfDay].label})`}
              title="Lichtstimmung wechseln [T]"
              onClick={(e) => {
                e.currentTarget.blur();
                onCycleTimeOfDay();
              }}
              className="px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 text-white/80 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <TimeIcon className="w-3.5 h-3.5 text-[#f5b82e]" />
              <span className="hidden md:inline font-mono-tech text-[9.5px] font-semibold uppercase tracking-wider">
                {timeLabel}
              </span>
            </button>

            <span className="w-px h-4 bg-white/10" />

            {onOpenLineEditor && (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  data-testid="hud-ideal-line-editor"
                  aria-label="2D Ideallinien-Editor öffnen"
                  title="2D Ideallinien-Editor"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onOpenLineEditor();
                  }}
                  className="relative px-2 py-1.5 rounded-lg flex items-center justify-center text-white/80 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <Route className="w-3.5 h-3.5 text-[#34d399]" />
                  {hasCustomIdealLine && (
                    <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.95)]" />
                  )}
                </button>
                <span className="w-px h-4 bg-white/10" />
              </>
            )}

            <button
              type="button"
              tabIndex={-1}
              aria-label="Physik-Setup öffnen"
              aria-expanded={setupOpen}
              title="Physik & Fahrhilfen"
              onClick={(e) => {
                e.currentTarget.blur();
                setSetupOpen((v) => !v);
              }}
              className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
                setupOpen ? 'text-[#f5b82e] bg-white/[0.08]' : 'text-white/80 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden lg:inline font-mono-tech text-[9.5px] font-semibold uppercase tracking-wider">
                {t.common.options}
              </span>
            </button>

            <span className="w-px h-4 bg-white/10" />

            <button
              type="button"
              tabIndex={-1}
              aria-label={muted ? 'Ton einschalten' : 'Ton stummschalten'}
              title="Ton [M]"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              className="px-2 py-1.5 rounded-lg flex items-center justify-center text-white/80 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5 text-[#ef4444]" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            <span className="w-px h-4 bg-white/10" />

            <button
              type="button"
              tabIndex={-1}
              aria-label="Fahrzeug zurücksetzen"
              title="Auf Strecke zurücksetzen [R]"
              onClick={(e) => {
                e.currentTarget.blur();
                onResetCar();
              }}
              className="px-2 py-1.5 rounded-lg flex items-center justify-center text-white/80 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-white/10" />

            <button
              type="button"
              tabIndex={-1}
              aria-label="Pause"
              title="Pause [P / Esc]"
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              className="px-2 py-1.5 rounded-lg flex items-center justify-center text-white/80 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5" />
            </button>
          </div>

          {setupOpen && (
            <div className="glass-panel info-bar-panel rounded-xl p-3.5 pl-4 w-60 space-y-2 text-xs">
              <div className="font-mono-tech font-semibold text-[10px] uppercase tracking-[0.16em] text-white/60 border-b border-white/10 pb-2 flex items-center justify-between">
                <span>Physik &amp; Fahrhilfen</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setSetupOpen(false);
                    onOpenSettings();
                  }}
                  className="text-[9.5px] text-[#f5b82e] hover:text-white transition-colors cursor-pointer"
                >
                  ALLE 20 ▸
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[10.5px] text-slate-300">ABS (Bremse)</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onAssistsChange({ abs: !assists.abs });
                  }}
                  className={`settings-seg-btn font-mono-tech font-semibold px-2.5 py-0.5 rounded-full border text-[10px] cursor-pointer ${
                    assists.abs
                      ? 'bg-[#e11d2e]/25 border-[#f43f5e]/70 text-white'
                      : 'bg-black/45 border-white/15 text-slate-400'
                  }`}
                >
                  {assists.abs ? 'AN' : 'AUS'}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[10.5px] text-slate-300">TCS (Traktion)</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onAssistsChange({ tcs: !assists.tcs });
                  }}
                  className={`settings-seg-btn font-mono-tech font-semibold px-2.5 py-0.5 rounded-full border text-[10px] cursor-pointer ${
                    assists.tcs
                      ? 'bg-[#e11d2e]/25 border-[#f43f5e]/70 text-white'
                      : 'bg-black/45 border-white/15 text-slate-400'
                  }`}
                >
                  {assists.tcs ? 'AN' : 'AUS'}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[10.5px] text-slate-300">ESC (Stabilität)</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onAssistsChange({ esc: !assists.esc });
                  }}
                  className={`settings-seg-btn font-mono-tech font-semibold px-2.5 py-0.5 rounded-full border text-[10px] cursor-pointer ${
                    assists.esc
                      ? 'bg-[#e11d2e]/25 border-[#f43f5e]/70 text-white'
                      : 'bg-black/45 border-white/15 text-slate-400'
                  }`}
                >
                  {assists.esc ? 'AN' : 'AUS'}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-tech text-[10.5px] text-slate-300">Getriebe</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onAssistsChange({
                      transmission: assists.transmission === 'auto' ? 'manual' : 'auto',
                    });
                  }}
                  className="settings-seg-btn font-mono-tech font-semibold px-2.5 py-0.5 rounded-full border bg-white/[0.06] border-white/20 text-[#f5b82e] text-[10px] cursor-pointer"
                >
                  {assists.transmission === 'auto' ? 'AUTO' : 'MANUELL (Q/E)'}
                </button>
              </div>
              <div className="border-t border-white/10 pt-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-[10.5px] text-slate-300">KI-Stärke</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      const order: AiDifficulty[] = ['easy', 'medium', 'pro'];
                      const next = order[(order.indexOf(aiDifficulty) + 1) % order.length];
                      onSelectAiDifficulty(next);
                    }}
                    className="settings-seg-btn font-mono-tech font-semibold px-2.5 py-0.5 rounded-full border bg-[#e11d2e]/22 border-[#f43f5e]/65 text-white text-[10px] uppercase cursor-pointer"
                  >
                    {AI_DIFFICULTY_CONFIG[aiDifficulty].label}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-[10.5px] text-slate-300">Grafik-Modus</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onTogglePerformanceMode();
                    }}
                    className={`settings-seg-btn font-mono-tech font-semibold px-2.5 py-0.5 rounded-full border text-[10px] cursor-pointer ${
                      performanceMode === 'fps60'
                        ? 'bg-emerald-500/18 border-emerald-400/65 text-emerald-300'
                        : 'bg-white/[0.06] border-white/20 text-[#f5b82e]'
                    }`}
                  >
                    {performanceMode === 'fps60' ? '60 FPS' : 'ULTRA'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-[10.5px] text-slate-300">Ideallinie</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onToggleRacingLine();
                    }}
                    className={`settings-seg-btn font-mono-tech font-semibold px-2.5 py-0.5 rounded-full border text-[10px] cursor-pointer ${
                      racingLineEnabled
                        ? 'bg-emerald-500/18 border-emerald-400/65 text-emerald-300'
                        : 'bg-black/45 border-white/15 text-slate-400'
                    }`}
                  >
                    {racingLineEnabled ? 'AN' : 'AUS'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-[10.5px] text-slate-300">Motion Blur</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onToggleMotionBlur();
                    }}
                    className={`settings-seg-btn font-mono-tech font-semibold px-2.5 py-0.5 rounded-full border text-[10px] cursor-pointer ${
                      motionBlurEnabled
                        ? 'bg-[#e11d2e]/25 border-[#f43f5e]/70 text-white'
                        : 'bg-black/45 border-white/15 text-slate-400'
                    }`}
                  >
                    {motionBlurEnabled ? 'AN' : 'AUS'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* BOTTOM-LEFT: Clean Floating Glowing Vector Minimap (no boxy frame) */}
        <div className="hidden md:flex flex-col items-center absolute bottom-4 left-5">
          <canvas
            ref={minimapCanvasRef}
            width={152}
            height={152}
            className="block w-[152px] h-[152px]"
            aria-label="Streckenkarte"
          />
          <span
            className="mt-0.5 text-[9.5px] font-mono-tech uppercase tracking-[0.14em] text-white/80 font-semibold"
            style={{ textShadow: '0 2px 6px rgba(0,0,0,0.9)' }}
          >
            {circuitTitle} · {circuitLen}
          </span>
        </div>

        {/* BOTTOM-RIGHT: Modern Tachometer + 10-LED Shift Strip + Curved Pedal Arcs + G-Force Circle */}
        <div className="absolute bottom-3.5 right-3.5 sm:bottom-5 sm:right-5 flex items-end gap-3">
          {/* Discreet Vehicle Damage Indicator & Repair Button (visible strictly when damage > 0%) */}
          <div
            ref={damageBoxRef}
            data-testid="hud-damage"
            className="hidden sm:flex flex-col gap-1.5 rounded-xl bg-[#0b0f17]/90 border border-white/[0.12] px-3 py-2 transition-opacity duration-200"
            style={{ opacity: 0, pointerEvents: 'none' }}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-[8.5px] font-mono-tech font-bold tracking-[0.16em] text-white/50">
                {t.hud.damage}
              </span>
              <span ref={damagePctRef} className="text-[10px] font-mono-tech font-bold tabular-nums text-[#f5b82e]">
                0%
              </span>
            </div>
            <div className="w-24 h-1.5 rounded-full bg-black/70 border border-white/15 overflow-hidden">
              <div
                ref={damageBarRef}
                className="h-full transition-all duration-150"
                style={{ width: '0%', backgroundColor: '#f5b82e' }}
              />
            </div>
            {onRepairCar && (
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onRepairCar();
                }}
                className="settings-action-btn mt-0.5 text-[8.5px] font-mono-tech font-bold tracking-[0.14em] uppercase px-2 py-0.5 rounded border border-white/18 bg-white/5 text-slate-200 cursor-pointer"
              >
                [F] {t.hud.repair}
              </button>
            )}
          </div>

          {/* Main Circular Tachometer + Curved Left Pedal Arcs + Shift LEDs */}
          <div className="relative flex flex-col items-center">
            {/* 10-LED Shift-Light Strip */}
            <div className="mb-1.5 px-2.5 py-1 rounded-full bg-[#090d14]/92 border border-white/[0.14] flex items-center gap-1 shadow-[0_6px_20px_rgba(0,0,0,0.55)]">
              {Array.from({ length: SHIFT_LED_COUNT }).map((_, i) => (
                <span
                  key={i}
                  ref={(el) => {
                    shiftLedRefs.current[i] = el;
                  }}
                  className="w-2 h-2 rounded-full bg-white/10 transition-colors duration-75"
                />
              ))}
            </div>

            <div className="relative w-[154px] h-[154px] sm:w-[172px] sm:h-[172px] flex items-center justify-center">
              {/* Circular Gauge Face */}
              <div className="absolute inset-0 rounded-full bg-[#090d14]/92 border border-white/[0.14] shadow-[0_14px_40px_rgba(0,0,0,0.68)]" />

              {/* Curved Throttle/Brake Arcs hugging left outer edge */}
              <svg
                viewBox="0 0 184 184"
                className="hidden sm:block absolute -inset-[10px] w-[calc(100%+20px)] h-[calc(100%+20px)] overflow-visible pointer-events-none"
              >
                {/* Throttle background & fill */}
                <circle
                  cx="92"
                  cy="92"
                  r={PEDAL_ARC_R_THROTTLE}
                  fill="none"
                  stroke="rgba(255,255,255,0.10)"
                  strokeWidth="4.5"
                  strokeDasharray={`${PEDAL_ARC_SWEEP_T} ${PEDAL_ARC_CIRC_T}`}
                  strokeLinecap="round"
                  transform="rotate(148 92 92)"
                />
                <circle
                  ref={throttleArcRef}
                  cx="92"
                  cy="92"
                  r={PEDAL_ARC_R_THROTTLE}
                  fill="none"
                  stroke="#22c55e"
                  strokeWidth="4.5"
                  strokeDasharray={`${PEDAL_ARC_SWEEP_T} ${PEDAL_ARC_CIRC_T}`}
                  strokeDashoffset={PEDAL_ARC_SWEEP_T}
                  strokeLinecap="round"
                  transform="rotate(148 92 92)"
                />
                {/* Brake background & fill */}
                <circle
                  cx="92"
                  cy="92"
                  r={PEDAL_ARC_R_BRAKE}
                  fill="none"
                  stroke="rgba(255,255,255,0.10)"
                  strokeWidth="4.5"
                  strokeDasharray={`${PEDAL_ARC_SWEEP_B} ${PEDAL_ARC_CIRC_B}`}
                  strokeLinecap="round"
                  transform="rotate(152 92 92)"
                />
                <circle
                  ref={brakeArcRef}
                  cx="92"
                  cy="92"
                  r={PEDAL_ARC_R_BRAKE}
                  fill="none"
                  stroke="#ef4444"
                  strokeWidth="4.5"
                  strokeDasharray={`${PEDAL_ARC_SWEEP_B} ${PEDAL_ARC_CIRC_B}`}
                  strokeDashoffset={PEDAL_ARC_SWEEP_B}
                  strokeLinecap="round"
                  transform="rotate(152 92 92)"
                />
              </svg>

              {/* Main RPM Arc & Graduations */}
              <svg viewBox="0 0 172 172" className="absolute inset-0 w-full h-full">
                <defs>
                  <linearGradient id="hudRpmGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#e2e8f0" />
                    <stop offset="55%" stopColor="#f59e0b" />
                    <stop offset="100%" stopColor="#ef4444" />
                  </linearGradient>
                </defs>
                {/* Background track */}
                <circle
                  cx="86"
                  cy="86"
                  r={TACHO_R}
                  fill="none"
                  stroke="rgba(255,255,255,0.12)"
                  strokeWidth="9"
                  strokeDasharray={`${TACHO_SWEEP} ${TACHO_CIRC}`}
                  strokeLinecap="butt"
                  transform={`rotate(${TACHO_START_DEG} 86 86)`}
                />
                {/* Active RPM arc */}
                <circle
                  ref={rpmArcRef}
                  cx="86"
                  cy="86"
                  r={TACHO_R}
                  fill="none"
                  stroke="url(#hudRpmGrad)"
                  strokeWidth="9"
                  strokeDasharray={`${TACHO_SWEEP} ${TACHO_CIRC}`}
                  strokeDashoffset={TACHO_SWEEP}
                  strokeLinecap="butt"
                  transform={`rotate(${TACHO_START_DEG} 86 86)`}
                />
                {/* Scale numbers 0..9 */}
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
                  const deg = TACHO_START_DEG + (n / 9) * TACHO_SWEEP_DEG;
                  const rad = (deg * Math.PI) / 180;
                  const tx = 86 + Math.cos(rad) * 53;
                  const ty = 86 + Math.sin(rad) * 53;
                  return (
                    <text
                      key={n}
                      x={tx.toFixed(1)}
                      y={ty.toFixed(1)}
                      fill={n >= 7 ? '#fb7185' : 'rgba(255,255,255,0.52)'}
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight="600"
                      textAnchor="middle"
                      dominantBaseline="central"
                    >
                      {n}
                    </text>
                  );
                })}
              </svg>

              {/* Center Telemetry Stack */}
              <div className="relative z-10 flex flex-col items-center justify-center mt-2">
                <span
                  ref={speedRef}
                  data-testid="hud-speed"
                  className="font-rajdhani font-bold text-[42px] sm:text-[48px] leading-none text-white tabular-nums"
                >
                  0
                </span>
                <span className="text-[9px] font-mono-tech font-semibold tracking-[0.2em] text-white/45 mt-0.5">
                  {speedUnit === 'mph' ? 'MPH' : 'KM/H'}
                </span>
                <div className="flex items-center gap-2 mt-1.5">
                  <span
                    ref={gearRef}
                    data-testid="hud-gear"
                    className="font-rajdhani font-bold text-base w-6 h-6 rounded flex items-center justify-center bg-[#e11d2e] text-white tabular-nums shadow-[0_0_10px_rgba(225,29,46,0.55)]"
                  >
                    1
                  </span>
                  <div className="flex flex-col leading-none">
                    <span ref={rpmValRef} className="text-[10.5px] font-mono-tech font-semibold text-white/85 tabular-nums">
                      1,100
                    </span>
                    <span className="text-[7px] font-mono-tech uppercase tracking-widest text-white/40">RPM</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 mt-1.5 text-[8.5px] font-mono-tech font-bold tracking-widest">
                  <span ref={absLedRef} className="text-slate-500">
                    ABS
                  </span>
                  <span ref={tcsLedRef} className="text-slate-500">
                    TCS
                  </span>
                  <span ref={escLedRef} className="text-slate-500">
                    ESC
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Circular G-Force & Steering Authority Dial */}
          <div className="hidden sm:flex flex-col items-center justify-center w-[108px] h-[108px] rounded-full bg-[#090d14]/92 border border-white/[0.14] shadow-[0_14px_38px_rgba(0,0,0,0.62)] p-2">
            <div className="relative w-[62px] h-[62px] rounded-full border border-white/20 flex items-center justify-center">
              <div className="absolute w-8 h-8 rounded-full border border-white/10" />
              <div className="absolute w-full h-px bg-white/10" />
              <div className="absolute h-full w-px bg-white/10" />
              <div
                ref={gDotRef}
                className="w-2.5 h-2.5 rounded-full bg-[#f5b82e] shadow-[0_0_10px_rgba(245,184,46,0.9)]"
              />
            </div>
            <span
              ref={gValRef}
              className="text-[9.5px] font-mono-tech font-bold text-[#f5b82e] tabular-nums mt-1 leading-none"
            >
              0.00 G
            </span>
            <div className="w-12 h-1.5 mt-1 bg-black/70 border border-white/15 rounded-full overflow-hidden relative flex items-center justify-center">
              <div
                ref={steerAuthBarRef}
                className="h-full bg-sky-400/35 border-x border-sky-300/60"
                style={{ width: '100%' }}
              />
              <div
                ref={steerPipRef}
                className="absolute top-0 bottom-0 w-1 -translate-x-1/2 bg-[#f5b82e]"
                style={{ left: '50%' }}
              />
            </div>
          </div>
        </div>

        {/* MOBILE TOUCH CONTROLS (only on narrow viewports < 768px) */}
        <div className="md:hidden fixed bottom-4 left-3.5 flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            aria-label="Links lenken"
            onPointerDown={() => onTouchControl('steer', -1)}
            onPointerUp={() => onTouchControl('steer', 0)}
            onPointerLeave={() => onTouchControl('steer', 0)}
            onPointerCancel={() => onTouchControl('steer', 0)}
            className="hud-plate touch-none w-14 h-14 rounded-xl flex items-center justify-center font-display font-bold text-lg text-white active:bg-white/20"
          >
            ◀
          </button>
          <button
            type="button"
            aria-label="Rechts lenken"
            onPointerDown={() => onTouchControl('steer', 1)}
            onPointerUp={() => onTouchControl('steer', 0)}
            onPointerLeave={() => onTouchControl('steer', 0)}
            onPointerCancel={() => onTouchControl('steer', 0)}
            className="hud-plate touch-none w-14 h-14 rounded-xl flex items-center justify-center font-display font-bold text-lg text-white active:bg-white/20"
          >
            ▶
          </button>
        </div>

        <div className="md:hidden fixed bottom-48 right-3.5 flex flex-col gap-2 pointer-events-auto">
          <button
            type="button"
            aria-label="Gas geben"
            onPointerDown={() => onTouchControl('throttle', 1)}
            onPointerUp={() => onTouchControl('throttle', 0)}
            onPointerLeave={() => onTouchControl('throttle', 0)}
            onPointerCancel={() => onTouchControl('throttle', 0)}
            className="hud-plate touch-none w-14 h-14 rounded-xl flex items-center justify-center font-display font-bold text-xs text-emerald-400 active:bg-emerald-500/30"
          >
            GAS
          </button>
          <button
            type="button"
            aria-label="Bremsen"
            onPointerDown={() => onTouchControl('brake', 1)}
            onPointerUp={() => onTouchControl('brake', 0)}
            onPointerLeave={() => onTouchControl('brake', 0)}
            onPointerCancel={() => onTouchControl('brake', 0)}
            className="hud-plate touch-none w-14 h-12 rounded-xl flex items-center justify-center font-display font-bold text-xs text-rose-400 active:bg-rose-500/30"
          >
            BRM
          </button>
          <button
            type="button"
            aria-label="Handbremse"
            onPointerDown={() => onTouchControl('handbrake', true)}
            onPointerUp={() => onTouchControl('handbrake', false)}
            onPointerLeave={() => onTouchControl('handbrake', false)}
            onPointerCancel={() => onTouchControl('handbrake', false)}
            className="hud-plate touch-none w-14 h-10 rounded-xl flex items-center justify-center font-display font-bold text-[11px] text-[#f5b82e] active:bg-amber-500/30"
          >
            HB
          </button>
        </div>
      </div>
    );
  },
);

RacingHud.displayName = 'RacingHud';
