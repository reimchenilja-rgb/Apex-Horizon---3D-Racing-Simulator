import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Download,
  Eye,
  EyeOff,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Route,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { RaceTrack, TrackSample } from '../sim/track';
import type { TopDownTrackMap } from '../scene/RacingEngine';
import {
  IdealLineControlPoint,
  clampFreeLateralOffset,
  classifyPointZone,
  evaluateClosedWorldSpline,
  evaluateCyclicIdealLineOffsets,
  formatCustomIdealLineJson,
  formatIdealLineForTrackTs,
  loadCustomIdealLine,
  normalizeControlPoints,
  projectPointNearT,
  seedControlPointsFromAutoLine,
} from '../sim/idealLineEditor';

/**
 * Prevents bowtie/spike self-intersections on tight inside corners when extruding edge loops.
 */
function sanitizeClosedEdgeLoop(
  pts: Array<{ x: number; z: number }>,
  samples: readonly TrackSample[],
): Array<{ x: number; z: number }> {
  const n = pts.length;
  if (n < 3) return pts;
  const out = pts.map((p) => ({ x: p.x, z: p.z }));
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const s = samples[i];
      const dx = out[next].x - out[i].x;
      const dz = out[next].z - out[i].z;
      if (dx * s.tx + dz * s.tz < 0) {
        const mx = (out[i].x + out[next].x) * 0.5;
        const mz = (out[i].z + out[next].z) * 0.5;
        out[i].x = mx;
        out[i].z = mz;
        out[next].x = mx;
        out[next].z = mz;
      }
    }
  }
  return out;
}

/**
 * Traces a C1-smooth closed path using quadratic Bezier midpoint interpolation so
 * curves remain silky-smooth even at 28x zoom.
 */
function traceSmoothClosedScreenSubpath(
  ctx: CanvasRenderingContext2D,
  screenPts: ReadonlyArray<{ x: number; y: number }>,
  reverse = false,
): void {
  const n = screenPts.length;
  if (n === 0) return;
  if (n < 3) {
    ctx.moveTo(screenPts[0].x, screenPts[0].y);
    for (let i = 1; i < n; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
    ctx.closePath();
    return;
  }
  const at = (idx: number) => {
    const wrapped = ((idx % n) + n) % n;
    return screenPts[reverse ? n - 1 - wrapped : wrapped];
  };
  const pLast = at(n - 1);
  const p0 = at(0);
  ctx.moveTo((pLast.x + p0.x) * 0.5, (pLast.y + p0.y) * 0.5);
  for (let i = 0; i < n; i++) {
    const curr = at(i);
    const next = at(i + 1);
    ctx.quadraticCurveTo(curr.x, curr.y, (curr.x + next.x) * 0.5, (curr.y + next.y) * 0.5);
  }
  ctx.closePath();
}

interface IdealLineEditorOverlayProps {
  open: boolean;
  track: RaceTrack;
  trackId: string;
  topDownMap?: TopDownTrackMap | null;
  onSave: (controlPoints: IdealLineControlPoint[]) => void;
  onReset: () => void;
  onClose: () => void;
}

interface EditorPoint extends IdealLineControlPoint {
  id: string;
  x: number;
  z: number;
}

interface ViewState {
  zoom: number;
  panX: number;
  panY: number;
}

type DragState =
  | { mode: 'none' }
  | { mode: 'point'; id: string; startX: number; startY: number }
  | { mode: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
  | { mode: 'maybe-add-or-pan'; startX: number; startY: number; origPanX: number; origPanY: number };

const HIT_RADIUS_PX = 13;
const DELETE_HIT_RADIUS_PX = 14;
const PAN_DRAG_THRESHOLD_PX = 5;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 28;

export const IdealLineEditorOverlay: React.FC<IdealLineEditorOverlayProps> = ({
  open,
  track,
  trackId,
  topDownMap = null,
  onSave,
  onReset,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const idCounterRef = useRef(1);
  const noticeTimerRef = useRef<number | null>(null);
  const spaceHeldRef = useRef(false);
  const dragRef = useRef<DragState>({ mode: 'none' });

  const [points, setPoints] = useState<EditorPoint[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [showCenterline, setShowCenterline] = useState<boolean>(true);
  const [showAutoLine, setShowAutoLine] = useState<boolean>(true);
  const [dirty, setDirty] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedTs, setCopiedTs] = useState<boolean>(false);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 960, h: 600 });
  const [view, setView] = useState<ViewState>({ zoom: 1, panX: 0, panY: 0 });
  const [isDraggingPoint, setIsDraggingPoint] = useState<boolean>(false);

  const getPointZone = useCallback(
    (t: number, lateralOffset: number) => {
      const s = track.sampleAt(t);
      return classifyPointZone(lateralOffset, s.leftEdgeWidth, s.rightEdgeWidth);
    },
    [track],
  );

  const makePointId = useCallback(() => {
    const id = `pt-${idCounterRef.current}`;
    idCounterRef.current += 1;
    return id;
  }, []);

  const showToast = useCallback((msg: string, ms = 2600) => {
    setNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNotice(null);
    }, ms);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  // Load saved/active control points when opened or when switching tracks
  useEffect(() => {
    if (!open) return;
    const saved = loadCustomIdealLine(trackId);
    const source = saved?.controlPoints ?? track.customIdealLineControlPoints ?? [];
    const hydrated: EditorPoint[] = source.map((p) => {
      const lat = clampFreeLateralOffset(p.lateralOffset);
      if (
        typeof p.x === 'number' &&
        typeof p.z === 'number' &&
        Number.isFinite(p.x) &&
        Number.isFinite(p.z)
      ) {
        const proj = projectPointNearT(track, p.x, p.z, p.t, 45, false, false);
        return {
          id: makePointId(),
          t: proj.t,
          lateralOffset: clampFreeLateralOffset(proj.lateralOffset),
          x: p.x,
          z: p.z,
        };
      }
      const s = track.sampleAt(p.t);
      return {
        id: makePointId(),
        t: p.t,
        lateralOffset: lat,
        x: s.x + s.rx * lat,
        z: s.z + s.rz * lat,
      };
    });
    hydrated.sort((a, b) => a.t - b.t);
    setPoints(hydrated);
    setSelectedId(hydrated[0]?.id ?? null);
    setHoveredId(null);
    setDirty(false);
    setCopiedTs(false);
    setView({ zoom: 1, panX: 0, panY: 0 });
    dragRef.current = { mode: 'none' };
    setIsDraggingPoint(false);
  }, [open, track, trackId, makePointId]);

  // Track canvas container size via ResizeObserver
  useEffect(() => {
    if (!open) return;
    const wrap = canvasWrapRef.current;
    if (!wrap) return;
    const update = () => {
      const rect = wrap.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        setCanvasSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [open]);

  // Compute world bounds & base fit scale (matching Apex Horizon handedness: +Z up, -X right)
  const worldMetrics = useMemo(() => {
    const padMeters = track.trackHalfWidth + 14;
    const minX = track.bounds.minX - padMeters;
    const maxX = track.bounds.maxX + padMeters;
    const minZ = track.bounds.minZ - padMeters;
    const maxZ = track.bounds.maxZ + padMeters;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const spanX = Math.max(10, maxX - minX);
    const spanZ = Math.max(10, maxZ - minZ);
    const padPx = 48;
    const fitScale = Math.min(
      Math.max(20, canvasSize.w - padPx * 2) / spanX,
      Math.max(20, canvasSize.h - padPx * 2) / spanZ,
    );
    return { cx, cz, fitScale: Math.max(0.05, fitScale) };
  }, [track, canvasSize]);

  const effectiveScale = worldMetrics.fitScale * view.zoom;

  const worldToScreen = useCallback(
    (wx: number, wz: number) => ({
      x: canvasSize.w * 0.5 - (wx - worldMetrics.cx) * effectiveScale + view.panX,
      y: canvasSize.h * 0.5 - (wz - worldMetrics.cz) * effectiveScale + view.panY,
    }),
    [canvasSize, worldMetrics, effectiveScale, view.panX, view.panY],
  );

  const screenToWorld = useCallback(
    (sx: number, sy: number) => ({
      x: worldMetrics.cx - (sx - canvasSize.w * 0.5 - view.panX) / effectiveScale,
      z: worldMetrics.cz - (sy - canvasSize.h * 0.5 - view.panY) / effectiveScale,
    }),
    [canvasSize, worldMetrics, effectiveScale, view.panX, view.panY],
  );

  const sampleWorldAtOffset = useCallback(
    (t: number, lateralOffset: number) => {
      const s = track.sampleAt(t);
      return {
        x: s.x + s.rx * lateralOffset,
        z: s.z + s.rz * lateralOffset,
        cx: s.x,
        cz: s.z,
      };
    },
    [track],
  );

  const sortedPoints = useMemo(() => {
    const copy = points.slice();
    copy.sort((a, b) => a.t - b.t);
    return copy;
  }, [points]);

  const worldSplinePts = useMemo(() => {
    if (sortedPoints.length < 3) return null;
    return evaluateClosedWorldSpline(sortedPoints);
  }, [sortedPoints]);

  const customOffsets = useMemo(() => {
    if (sortedPoints.length === 0 || sortedPoints.length >= 3) return null;
    return evaluateCyclicIdealLineOffsets(sortedPoints, track.sampleCount, track.trackHalfWidth);
  }, [sortedPoints, track.sampleCount, track.trackHalfWidth]);

  const selectedPointInfo = useMemo(() => {
    if (!selectedId) return null;
    const idx = sortedPoints.findIndex((p) => p.id === selectedId);
    if (idx < 0) return null;
    const point = sortedPoints[idx];
    return { idx, point, zone: getPointZone(point.t, point.lateralOffset) };
  }, [sortedPoints, selectedId, getPointZone]);

  const findHitPointId = useCallback(
    (sx: number, sy: number, maxDistPx: number): string | null => {
      let bestId: string | null = null;
      let bestDistSq = maxDistPx * maxDistPx;
      for (let i = 0; i < sortedPoints.length; i++) {
        const pt = sortedPoints[i];
        const p = worldToScreen(pt.x, pt.z);
        const d2 = (sx - p.x) * (sx - p.x) + (sy - p.y) * (sy - p.y);
        if (d2 <= bestDistSq) {
          bestDistSq = d2;
          bestId = pt.id;
        }
      }
      return bestId;
    },
    [sortedPoints, worldToScreen],
  );

  const buildNormalizedExportPoints = useCallback((): IdealLineControlPoint[] => {
    const projected: IdealLineControlPoint[] = sortedPoints.map((pt) => {
      const proj = projectPointNearT(track, pt.x, pt.z, pt.t, 45, false, false);
      return {
        t: proj.t,
        lateralOffset: clampFreeLateralOffset(proj.lateralOffset),
        x: Number(pt.x.toFixed(2)),
        z: Number(pt.z.toFixed(2)),
      };
    });
    return normalizeControlPoints(projected, track.trackHalfWidth);
  }, [sortedPoints, track]);

  // Actions
  const handleSave = useCallback(() => {
    const norm = buildNormalizedExportPoints();
    if (norm.length === 0) {
      showToast('Bitte zuerst mindestens einen Kontrollpunkt setzen');
      return;
    }
    onSave(norm);
    setDirty(false);
    showToast(`Ideallinie gespeichert (${norm.length} Punkte)`);
  }, [buildNormalizedExportPoints, onSave, showToast]);

  const handleReset = useCallback(() => {
    onReset();
    setPoints([]);
    setSelectedId(null);
    setHoveredId(null);
    setDirty(false);
    showToast('Auto-Ideallinie wiederhergestellt');
  }, [onReset, showToast]);

  const handleSeedAutoLine = useCallback(() => {
    const seedCount = Math.max(24, Math.min(80, Math.round(track.totalLength / 80)));
    const seeded = seedControlPointsFromAutoLine(track, seedCount, { adaptive: true }).map((p) => {
      const w =
        typeof p.x === 'number' && typeof p.z === 'number' && Number.isFinite(p.x) && Number.isFinite(p.z)
          ? { x: p.x, z: p.z }
          : sampleWorldAtOffset(p.t, p.lateralOffset);
      return {
        id: makePointId(),
        t: p.t,
        lateralOffset: p.lateralOffset,
        x: w.x,
        z: w.z,
      };
    });
    setPoints(seeded);
    setSelectedId(seeded[0]?.id ?? null);
    setDirty(true);
    showToast(`${seeded.length} Punkte aus Auto-Ideallinie geladen`);
  }, [track, makePointId, sampleWorldAtOffset, showToast]);

  const handleClearDraft = useCallback(() => {
    setPoints([]);
    setSelectedId(null);
    setHoveredId(null);
    setDirty(true);
    showToast('Kontrollpunkte geleert');
  }, [showToast]);

  const handleDeletePoint = useCallback((id: string) => {
    setPoints((prev) => prev.filter((p) => p.id !== id));
    setSelectedId((prev) => (prev === id ? null : prev));
    setHoveredId((prev) => (prev === id ? null : prev));
    setDirty(true);
  }, []);

  const handleDownloadJson = useCallback(() => {
    const norm = buildNormalizedExportPoints();
    const json = formatCustomIdealLineJson(track, trackId, norm);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `apex-ideal-line-${trackId}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('JSON heruntergeladen');
  }, [buildNormalizedExportPoints, track, trackId, showToast]);

  const handleCopyTrackTs = useCallback(() => {
    const norm = buildNormalizedExportPoints();
    const snippet = formatIdealLineForTrackTs(trackId, norm, track.trackHalfWidth);
    navigator.clipboard?.writeText(snippet).catch(() => {});
    setCopiedTs(true);
    showToast('track.ts Snippet kopiert');
    window.setTimeout(() => setCopiedTs(false), 2000);
  }, [buildNormalizedExportPoints, track.trackHalfWidth, trackId, showToast]);

  const zoomAt = useCallback((factor: number, anchorX?: number, anchorY?: number) => {
    const ax = anchorX ?? canvasSize.w * 0.5;
    const ay = anchorY ?? canvasSize.h * 0.5;
    setView((prev) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * factor));
      const ratio = nextZoom / prev.zoom;
      const dx = ax - canvasSize.w * 0.5 - prev.panX;
      const dy = ay - canvasSize.h * 0.5 - prev.panY;
      return {
        zoom: nextZoom,
        panX: prev.panX - dx * (ratio - 1),
        panY: prev.panY - dy * (ratio - 1),
      };
    });
  }, [canvasSize]);

  const fitView = useCallback(() => {
    setView({ zoom: 1, panX: 0, panY: 0 });
  }, []);

  // Keyboard shortcuts while editor is open
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        spaceHeldRef.current = true;
        return;
      }
      if ((e.code === 'Delete' || e.code === 'Backspace') && selectedId) {
        e.preventDefault();
        handleDeletePoint(selectedId);
        return;
      }
      if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && selectedId) {
        e.preventDefault();
        const step = e.shiftKey ? 0.05 : 0.25;
        // Screen right = +lateralOffset (right of centerline), screen left = -lateralOffset
        const delta = e.code === 'ArrowRight' ? step : -step;
        setPoints((prev) =>
          prev.map((p) => {
            if (p.id !== selectedId) return p;
            const s = track.sampleAt(p.t);
            const nextLat = clampFreeLateralOffset(p.lateralOffset + delta);
            const effDelta = nextLat - p.lateralOffset;
            return {
              ...p,
              lateralOffset: nextLat,
              x: p.x + s.rx * effDelta,
              z: p.z + s.rz * effDelta,
            };
          }),
        );
        setDirty(true);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceHeldRef.current = false;
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      spaceHeldRef.current = false;
    };
  }, [open, onClose, selectedId, handleDeletePoint, track]);

  // Draw HiDPI 2D track canvas
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { w, h } = canvasSize;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Background: cached orthographic top-down 3D circuit map OR fallback dark grid
    ctx.fillStyle = '#070a10';
    ctx.fillRect(0, 0, w, h);

    const hasTopDownMap = Boolean(topDownMap && topDownMap.canvas);
    if (topDownMap && hasTopDownMap) {
      // World coord alignment: +Z up (minY on screen = maxZ), -X right (minX on screen = maxX)
      const tl = worldToScreen(topDownMap.maxX, topDownMap.maxZ);
      const br = worldToScreen(topDownMap.minX, topDownMap.minZ);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(topDownMap.canvas, tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      ctx.restore();
    } else {
      const gridStepPx = 48;
      const offX = ((view.panX % gridStepPx) + gridStepPx) % gridStepPx;
      const offY = ((view.panY % gridStepPx) + gridStepPx) % gridStepPx;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = offX; x < w; x += gridStepPx) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, h);
      }
      for (let y = offY; y < h; y += gridStepPx) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
      }
      ctx.stroke();
    }

    const samples = track.samples;
    const n = track.sampleCount;

    const toSmoothScreenLoop = (worldPts: ReadonlyArray<{ x: number; z: number }>) =>
      worldPts.map((wp) => worldToScreen(wp.x, wp.z));

    const buildOffsetWorldLoop = (getOffset: (i: number) => number, sanitize = false) => {
      const raw = new Array<{ x: number; z: number }>(n);
      for (let i = 0; i < n; i++) {
        const s = samples[i];
        const off = getOffset(i);
        raw[i] = { x: s.x + s.rx * off, z: s.z + s.rz * off };
      }
      return sanitize ? sanitizeClosedEdgeLoop(raw, samples) : raw;
    };

    const traceOffsetPath = (getOffset: (i: number) => number, sanitize = false) => {
      const screenPts = toSmoothScreenLoop(buildOffsetWorldLoop(getOffset, sanitize));
      ctx.beginPath();
      traceSmoothClosedScreenSubpath(ctx, screenPts, false);
    };

    // 2. Fallback vector asphalt ribbon + curbs only when 3D top-down map is not yet ready
    if (!hasTopDownMap) {
      const rightEdgeScreen = toSmoothScreenLoop(buildOffsetWorldLoop((i) => samples[i].rightEdgeWidth, true));
      const leftEdgeScreen = toSmoothScreenLoop(buildOffsetWorldLoop((i) => -samples[i].leftEdgeWidth, true));

      ctx.beginPath();
      traceSmoothClosedScreenSubpath(ctx, rightEdgeScreen, false);
      traceSmoothClosedScreenSubpath(ctx, leftEdgeScreen, true);
      ctx.fillStyle = '#1b2230';
      ctx.fill('evenodd');

      ctx.strokeStyle = 'rgba(203, 213, 225, 0.88)';
      ctx.lineWidth = Math.max(1.25, Math.min(2.4, effectiveScale * 0.24));
      ctx.lineJoin = 'round';
      ctx.beginPath();
      traceSmoothClosedScreenSubpath(ctx, rightEdgeScreen, false);
      ctx.stroke();
      ctx.beginPath();
      traceSmoothClosedScreenSubpath(ctx, leftEdgeScreen, false);
      ctx.stroke();

      ctx.lineWidth = Math.max(2, Math.min(4.5, effectiveScale * 0.55));
      for (const side of [-1, 1] as const) {
        let inRun = false;
        ctx.beginPath();
        for (let i = 0; i <= n; i++) {
          const s = samples[i % n];
          const hasCurb = side === 1 ? s.hasRightCurb : s.hasLeftCurb;
          if (hasCurb) {
            const edge = side === 1 ? s.rightEdgeWidth + 0.45 : -(s.leftEdgeWidth + 0.45);
            const p = worldToScreen(s.x + s.rx * edge, s.z + s.rz * edge);
            if (!inRun) {
              ctx.moveTo(p.x, p.y);
              inRun = true;
            } else {
              ctx.lineTo(p.x, p.y);
            }
          } else {
            inRun = false;
          }
        }
        ctx.strokeStyle = 'rgba(225, 29, 46, 0.65)';
        ctx.setLineDash([6, 6]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // 3. Optional Centerline + Driving direction chevrons + Start/Finish marker
    if (showCenterline) {
      ctx.save();
      ctx.strokeStyle = 'rgba(5, 8, 13, 0.55)';
      ctx.lineWidth = 3.0;
      ctx.setLineDash([6, 6]);
      traceOffsetPath(() => 0);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.80)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([6, 6]);
      traceOffsetPath(() => 0);
      ctx.stroke();
      ctx.restore();

      const arrowCount = 8;
      ctx.save();
      for (let a = 0; a < arrowCount; a++) {
        const idx = Math.floor(((a + 0.5) / arrowCount) * n) % n;
        const s = samples[idx];
        const p0 = worldToScreen(s.x, s.z);
        const p1 = worldToScreen(s.x + s.tx * 5, s.z + s.tz * 5);
        const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
        ctx.save();
        ctx.translate(p0.x, p0.y);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(6.5, 0);
        ctx.lineTo(-4.5, -4);
        ctx.lineTo(-2.4, 0);
        ctx.lineTo(-4.5, 4);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.strokeStyle = 'rgba(5, 8, 13, 0.75)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      const s0 = samples[0];
      const pl = worldToScreen(s0.x - s0.rx * (s0.leftEdgeWidth + 1.0), s0.z - s0.rz * (s0.leftEdgeWidth + 1.0));
      const pr = worldToScreen(s0.x + s0.rx * (s0.rightEdgeWidth + 1.0), s0.z + s0.rz * (s0.rightEdgeWidth + 1.0));
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(pl.x, pl.y);
      ctx.lineTo(pr.x, pr.y);
      ctx.stroke();
      ctx.strokeStyle = '#070a10';
      ctx.lineWidth = 4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(pl.x, pl.y);
      ctx.lineTo(pr.x, pr.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '700 10px ui-monospace, SFMono-Regular, monospace';
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = 'rgba(5, 8, 13, 0.9)';
      ctx.lineWidth = 3;
      ctx.textAlign = 'left';
      ctx.strokeText('S/F', Math.max(pl.x, pr.x) + 6, (pl.y + pr.y) * 0.5 + 3);
      ctx.fillText('S/F', Math.max(pl.x, pr.x) + 6, (pl.y + pr.y) * 0.5 + 3);
      ctx.restore();
    }

    // 4. Auto-computed ideal line (optional overlay with dark casing for contrast on 3D tarmac)
    if (showAutoLine) {
      ctx.save();
      ctx.strokeStyle = 'rgba(5, 8, 13, 0.65)';
      ctx.lineWidth = 4.2;
      ctx.setLineDash([7, 5]);
      traceOffsetPath((i) => track.defaultIdealLaneOffsets[i]);
      ctx.stroke();

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.0;
      ctx.globalAlpha = 0.92;
      ctx.setLineDash([7, 5]);
      traceOffsetPath((i) => track.defaultIdealLaneOffsets[i]);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Edited custom closed world-space spline curve (passes exactly through placed (x, z) handles)
    if (worldSplinePts && worldSplinePts.length >= 3) {
      const traceWorldSpline = () => {
        ctx.beginPath();
        const p0 = worldToScreen(worldSplinePts[0].x, worldSplinePts[0].z);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < worldSplinePts.length; i++) {
          const sp = worldToScreen(worldSplinePts[i].x, worldSplinePts[i].z);
          ctx.lineTo(sp.x, sp.y);
        }
        ctx.closePath();
      };
      ctx.save();
      ctx.strokeStyle = 'rgba(5, 8, 13, 0.72)';
      ctx.lineWidth = 5.5;
      ctx.lineJoin = 'round';
      traceWorldSpline();
      ctx.stroke();

      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      traceWorldSpline();
      ctx.stroke();
      ctx.restore();
    } else if (customOffsets) {
      ctx.save();
      ctx.strokeStyle = 'rgba(5, 8, 13, 0.72)';
      ctx.lineWidth = 5.5;
      ctx.lineJoin = 'round';
      traceOffsetPath((i) => customOffsets[i]);
      ctx.stroke();

      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      traceOffsetPath((i) => customOffsets[i]);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Control point handles + perpendicular tick + non-blocking off-asphalt warning
    for (let i = 0; i < sortedPoints.length; i++) {
      const pt = sortedPoints[i];
      const isSelected = pt.id === selectedId;
      const isHovered = pt.id === hoveredId;
      const zone = getPointZone(pt.t, pt.lateralOffset);
      const centerSample = track.sampleAt(pt.t);
      const sp = worldToScreen(pt.x, pt.z);
      const cp = worldToScreen(centerSample.x, centerSample.z);

      if (isSelected || isHovered) {
        ctx.save();
        ctx.strokeStyle =
          zone === 'offtrack'
            ? 'rgba(244, 63, 94, 0.80)'
            : zone === 'curb'
              ? 'rgba(245, 158, 11, 0.80)'
              : isSelected
                ? 'rgba(245, 184, 46, 0.78)'
                : 'rgba(255, 255, 255, 0.65)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cp.x, cp.y);
        ctx.lineTo(sp.x, sp.y);
        ctx.stroke();
        ctx.restore();
      }

      const r = isSelected ? 7.5 : isHovered ? 7 : 5.5;
      if (isSelected && zone === 'offtrack') {
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, r + 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      ctx.fillStyle = isSelected
        ? '#f5b82e'
        : isHovered
          ? '#ffffff'
          : zone === 'offtrack'
            ? '#f43f5e'
            : zone === 'curb'
              ? '#f59e0b'
              : '#10b981';
      ctx.fill();
      ctx.lineWidth = isSelected ? 2.2 : 1.6;
      ctx.strokeStyle = '#070a10';
      ctx.stroke();

      if (isSelected || isHovered) {
        const sideLabel =
          Math.abs(pt.lateralOffset) < 0.05
            ? '0.0 m'
            : `${pt.lateralOffset > 0 ? '+' : ''}${pt.lateralOffset.toFixed(1)} m ${pt.lateralOffset > 0 ? 'R' : 'L'}`;
        const zoneSuffix =
          zone === 'offtrack' ? ' · ⚠ Außerhalb' : zone === 'curb' ? ' · Curb/Rand' : '';
        const label = `#${i + 1} · ${sideLabel}${zoneSuffix}`;
        ctx.font = '700 11px ui-monospace, SFMono-Regular, monospace';
        const tw = ctx.measureText(label).width;
        const bx = sp.x + 12;
        const by = sp.y - 22;
        ctx.fillStyle = 'rgba(7, 10, 16, 0.92)';
        ctx.strokeStyle =
          zone === 'offtrack'
            ? 'rgba(244, 63, 94, 0.85)'
            : zone === 'curb'
              ? 'rgba(245, 158, 11, 0.85)'
              : isSelected
                ? 'rgba(245, 184, 46, 0.75)'
                : 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw + 12, 20, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle =
          zone === 'offtrack'
            ? '#fda4af'
            : zone === 'curb'
              ? '#fcd34d'
              : isSelected
                ? '#f5b82e'
                : '#f8fafc';
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 6, by + 13.5);
      }
    }
  }, [
    open,
    canvasSize,
    view,
    effectiveScale,
    track,
    topDownMap,
    showCenterline,
    showAutoLine,
    worldSplinePts,
    customOffsets,
    sortedPoints,
    selectedId,
    hoveredId,
    worldToScreen,
    getPointZone,
  ]);

  // Pointer & wheel interaction handlers
  const getLocalPos = (e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    zoomAt(factor, lx, ly);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = getLocalPos(e);

    if (e.button === 1 || (e.button === 0 && spaceHeldRef.current)) {
      e.preventDefault();
      dragRef.current = { mode: 'pan', startX: x, startY: y, origPanX: view.panX, origPanY: view.panY };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (e.button !== 0) return;

    const hitId = findHitPointId(x, y, HIT_RADIUS_PX);
    if (hitId) {
      setSelectedId(hitId);
      dragRef.current = { mode: 'point', id: hitId, startX: x, startY: y };
      setIsDraggingPoint(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    dragRef.current = {
      mode: 'maybe-add-or-pan',
      startX: x,
      startY: y,
      origPanX: view.panX,
      origPanY: view.panY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = getLocalPos(e);
    const drag = dragRef.current;

    if (drag.mode === 'point') {
      const world = screenToWorld(x, y);
      setPoints((prev) =>
        prev.map((p) => {
          if (p.id !== drag.id) return p;
          if (e.shiftKey) {
            const proj = projectPointNearT(track, world.x, world.z, p.t, 45, true, false);
            const lat = clampFreeLateralOffset(proj.lateralOffset);
            const s = track.sampleAt(p.t);
            return {
              ...p,
              t: proj.t,
              lateralOffset: lat,
              x: s.x + s.rx * lat,
              z: s.z + s.rz * lat,
            };
          }
          const proj = projectPointNearT(track, world.x, world.z, p.t, 45, false, false);
          return {
            ...p,
            t: proj.t,
            lateralOffset: clampFreeLateralOffset(proj.lateralOffset),
            x: world.x,
            z: world.z,
          };
        }),
      );
      setDirty(true);
      return;
    }

    if (drag.mode === 'pan') {
      setView((prev) => ({
        ...prev,
        panX: drag.origPanX + (x - drag.startX),
        panY: drag.origPanY + (y - drag.startY),
      }));
      return;
    }

    if (drag.mode === 'maybe-add-or-pan') {
      const dist = Math.hypot(x - drag.startX, y - drag.startY);
      if (dist > PAN_DRAG_THRESHOLD_PX) {
        dragRef.current = {
          mode: 'pan',
          startX: drag.startX,
          startY: drag.startY,
          origPanX: drag.origPanX,
          origPanY: drag.origPanY,
        };
        setView((prev) => ({
          ...prev,
          panX: drag.origPanX + (x - drag.startX),
          panY: drag.origPanY + (y - drag.startY),
        }));
      }
      return;
    }

    setHoveredId(findHitPointId(x, y, HIT_RADIUS_PX));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = getLocalPos(e);
    const drag = dragRef.current;
    dragRef.current = { mode: 'none' };
    setIsDraggingPoint(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if capture was already released
    }

    if (drag.mode === 'maybe-add-or-pan') {
      const world = screenToWorld(x, y);
      const proj = track.project(world.x, world.z);
      const newPt: EditorPoint = {
        id: makePointId(),
        t: proj.t,
        lateralOffset: clampFreeLateralOffset(proj.lateralOffset),
        x: world.x,
        z: world.z,
      };
      setPoints((prev) => [...prev, newPt]);
      setSelectedId(newPt.id);
      setDirty(true);
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const { x, y } = getLocalPos(e);
    const hitId = findHitPointId(x, y, DELETE_HIT_RADIUS_PX);
    if (hitId) {
      handleDeletePoint(hitId);
      showToast('Kontrollpunkt gelöscht', 1500);
    }
  };

  if (!open) return null;

  const isCustomActive = track.hasCustomIdealLine;
  const cursorClass = isDraggingPoint
    ? 'cursor-grabbing'
    : hoveredId
      ? 'cursor-grab'
      : 'cursor-crosshair';

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#05080d]/92 backdrop-blur-md text-white select-none"
      role="dialog"
      aria-modal="true"
      aria-label="2D Ideallinien-Editor"
      data-testid="ideal-line-editor-overlay"
    >
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-[#090d14]/95 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#10b981]/15 border border-[#10b981]/45 flex items-center justify-center text-[#34d399] shrink-0">
            <Route className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-rajdhani italic font-bold text-lg sm:text-xl tracking-wide text-white leading-none truncate">
                {track.config.name} · 2D Ideallinien-Editor
              </h2>
              {dirty ? (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 font-mono-tech text-[9.5px] font-semibold uppercase tracking-wider text-amber-300">
                  Ungespeichert
                </span>
              ) : isCustomActive ? (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/50 font-mono-tech text-[9.5px] font-semibold uppercase tracking-wider text-emerald-300">
                  Eigene Ideallinie aktiv
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/40 font-mono-tech text-[9.5px] font-semibold uppercase tracking-wider text-sky-300">
                  Auto-Ideallinie
                </span>
              )}
            </div>
            <p className="font-mono-tech text-[10px] text-white/50 uppercase tracking-wider mt-0.5">
              {(track.totalLength / 1000).toFixed(2)} km ·{' '}
              {topDownMap ? '3D-Umgebungskarte' : 'Vektor-Ansicht'}
              {track.hasMeasuredAsphaltEdges
                ? ` · Ø ${track.getAverageTrackWidth().toFixed(1)} m Asphalt`
                : ''}{' '}
              · Freie Platzierung · {sortedPoints.length} Kontrollpunkte
            </p>
          </div>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCenterline((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border font-mono-tech text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors ${
              showCenterline
                ? 'bg-white/15 border-white/40 text-white'
                : 'bg-white/[0.04] border-white/15 text-white/60 hover:text-white'
            }`}
          >
            {showCenterline ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">Mittellinie</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAutoLine((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border font-mono-tech text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors ${
              showAutoLine
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                : 'bg-white/[0.04] border-white/15 text-white/60 hover:text-white'
            }`}
          >
            {showAutoLine ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">Auto-Linie</span>
          </button>

          <button
            type="button"
            onClick={handleSeedAutoLine}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/15 font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-white/85 flex items-center gap-1.5 cursor-pointer transition-colors"
            title="24 bearbeitbare Kontrollpunkte aus der berechneten Auto-Ideallinie übernehmen"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#f5b82e]" />
            <span>Auto-Linie laden</span>
          </button>

          <button
            type="button"
            onClick={handleClearDraft}
            disabled={sortedPoints.length === 0}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 border border-white/15 hover:border-rose-400/45 disabled:opacity-40 font-mono-tech text-[10px] font-semibold uppercase tracking-wider text-white/75 hover:text-rose-200 flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Leeren</span>
          </button>

          <div className="flex items-center rounded-lg bg-black/50 border border-white/15 p-0.5">
            <button
              type="button"
              onClick={() => zoomAt(1 / 1.25)}
              aria-label="Herauszoomen"
              className="p-1.5 rounded text-white/70 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-mono-tech text-[10px] font-semibold tabular-nums text-white/80 min-w-[44px] text-center">
              {Math.round(view.zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => zoomAt(1.25)}
              aria-label="Hineinzoomen"
              className="p-1.5 rounded text-white/70 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={fitView}
              title="Ansicht einpassen"
              aria-label="Ansicht einpassen"
              className="p-1.5 rounded text-white/70 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Editor schließen"
            className="p-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.15] border border-white/15 text-white/80 hover:text-white cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main 2D Canvas Viewport */}
      <div ref={canvasWrapRef} className="relative flex-1 min-h-0 overflow-hidden">
        <canvas
          ref={canvasRef}
          className={`block w-full h-full touch-none ${cursorClass}`}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onContextMenu={handleContextMenu}
        />

        {/* Floating toast notice */}
        {notice && (
          <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-[#090d14]/95 border border-emerald-400/50 font-mono-tech text-[10.5px] font-semibold uppercase tracking-wider text-emerald-300 shadow-[0_8px_24px_rgba(0,0,0,0.65)]">
            {notice}
          </div>
        )}

        {/* Floating map loading indicator while GLB circuit world loads */}
        {!topDownMap && (
          <div className="pointer-events-none absolute top-3 right-3 px-3 py-1 rounded-full bg-[#090d14]/90 border border-white/15 font-mono-tech text-[9.5px] uppercase tracking-wider text-white/65">
            Lade 3D-Umgebungskarte…
          </div>
        )}

        {/* Legend overlay */}
        <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap items-center gap-3 px-3 py-1.5 rounded-lg bg-[#090d14]/85 border border-white/10 font-mono-tech text-[9.5px] uppercase tracking-wider text-white/75">
          {!topDownMap && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-[2px] bg-[#cbd5e1]" /> Rand
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 border-t border-dashed border-white/70" /> Mitte
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 border-t-2 border-dashed border-[#38bdf8]" /> Auto-Ideallinie
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-[2.5px] bg-[#34d399]" /> Eigene Linie
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-300">
            <span className="w-2 h-2 rounded-full bg-[#f59e0b]" /> Curb
          </span>
          <span className="inline-flex items-center gap-1.5 text-rose-300">
            <span className="w-2 h-2 rounded-full bg-[#f43f5e]" /> Außerhalb
          </span>
        </div>

        {/* Selected point quick readout */}
        {selectedPointInfo && (
          <div className="absolute bottom-3 left-3 flex items-center gap-3 px-3 py-1.5 rounded-lg bg-[#090d14]/92 border border-[#f5b82e]/45 font-mono-tech text-[10.5px]">
            <span className="text-[#f5b82e] font-bold">#{selectedPointInfo.idx + 1}</span>
            <span className="text-white/60 tabular-nums">
              t={selectedPointInfo.point.t.toFixed(3)} ({Math.round(selectedPointInfo.point.t * track.totalLength)} m)
            </span>
            <span className="text-white font-semibold tabular-nums">
              {selectedPointInfo.point.lateralOffset > 0 ? '+' : ''}
              {selectedPointInfo.point.lateralOffset.toFixed(2)} m{' '}
              {selectedPointInfo.point.lateralOffset > 0.05
                ? 'R'
                : selectedPointInfo.point.lateralOffset < -0.05
                  ? 'L'
                  : 'M'}
            </span>
            {selectedPointInfo.zone === 'curb' && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[9px] font-semibold uppercase tracking-wider text-amber-300">
                Curb/Rand
              </span>
            )}
            {selectedPointInfo.zone === 'offtrack' && (
              <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/55 text-[9px] font-semibold uppercase tracking-wider text-rose-300">
                ⚠ Außerhalb Asphalt
              </span>
            )}
            <button
              type="button"
              onClick={() => handleDeletePoint(selectedPointInfo.point.id)}
              title="Ausgewählten Punkt löschen [Entf]"
              className="ml-1 p-1 rounded bg-white/[0.06] hover:bg-rose-500/25 border border-white/15 hover:border-rose-400/50 text-white/75 hover:text-rose-200 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <footer className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-[#090d14]/95 border-t border-white/10">
        <div className="hidden lg:flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-tech text-[9.5px] uppercase tracking-wider text-white/45">
          <span>Klick: Punkt setzen</span>
          <span>Ziehen: Verschieben (Shift = nur quer)</span>
          <span>Rechtsklick / Entf: Löschen</span>
          <span>Mausrad: Zoom</span>
          <span>Drag / Space: Verschieben</span>
          <span>←/→: Feinjustieren</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <button
            type="button"
            onClick={handleReset}
            className="px-3 py-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] border border-white/15 font-mono-tech text-[10.5px] font-semibold uppercase tracking-wider text-white/80 flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadJson}
            disabled={sortedPoints.length === 0}
            className="px-3 py-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/28 border border-sky-400/45 disabled:opacity-40 font-mono-tech text-[10.5px] font-semibold uppercase tracking-wider text-sky-200 flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON-Download</span>
          </button>

          <button
            type="button"
            onClick={handleCopyTrackTs}
            disabled={sortedPoints.length === 0}
            className="px-3 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/28 border border-amber-400/45 disabled:opacity-40 font-mono-tech text-[10.5px] font-semibold uppercase tracking-wider text-amber-200 flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {copiedTs ? <Check className="w-3.5 h-3.5" /> : <Code2 className="w-3.5 h-3.5" />}
            <span>{copiedTs ? 'Kopiert!' : 'track.ts Export'}</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={sortedPoints.length === 0}
            className="px-4 py-2 rounded-lg bg-[#10b981] hover:bg-[#059669] disabled:opacity-40 font-mono-tech text-[10.5px] font-bold uppercase tracking-wider text-[#04120c] flex items-center gap-1.5 cursor-pointer transition-colors shadow-[0_0_18px_rgba(16,185,129,0.35)]"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Speichern</span>
          </button>
        </div>
      </footer>
    </div>
  );
};
