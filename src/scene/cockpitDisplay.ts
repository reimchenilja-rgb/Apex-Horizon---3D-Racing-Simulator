import * as THREE from 'three';
import { formatLapTime } from '../sim/raceState';

export interface CockpitDisplayTelemetry {
  rpm: number;
  redlineRpm: number;
  maxRpm: number;
  gear: number;
  speedKmh: number;
  speedUnit: 'kmh' | 'mph';
  throttle: number;
  brake: number;
  currentLapSec: number;
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  absEnabled: boolean;
  absActive: boolean;
  tcsEnabled: boolean;
  tcsActive: boolean;
}

const CANVAS_W = 512;
const CANVAS_H = 320;
const UPDATE_INTERVAL_MS = 40; // ~25 Hz for crisp dash updates with minimal GPU upload overhead

const DEFAULT_TELEMETRY: CockpitDisplayTelemetry = {
  rpm: 1050,
  redlineRpm: 8000,
  maxRpm: 8500,
  gear: 1,
  speedKmh: 0,
  speedUnit: 'kmh',
  throttle: 0,
  brake: 0,
  currentLapSec: 0,
  lap: 1,
  totalLaps: 3,
  position: 1,
  totalRacers: 4,
  absEnabled: true,
  absActive: false,
  tcsEnabled: true,
  tcsActive: false,
};

/**
 * Live emissive GT3 Bosch-style race display drawn to a CanvasTexture at ~25 Hz.
 * Uses emissiveMap = canvasTexture and emissiveIntensity = 1.2 so it stays razor sharp in shadow and night.
 */
export class CockpitRaceDisplay {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  readonly texture: THREE.CanvasTexture;
  readonly material: THREE.MeshStandardMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private lastDrawMs = -Infinity;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;

    this.material = new THREE.MeshStandardMaterial({
      name: 'cockpit_live_dash_mat',
      map: this.texture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: this.texture,
      emissiveIntensity: 1.2,
      roughness: 0.25,
      metalness: 0.05,
      side: THREE.FrontSide,
    });

    this.update(DEFAULT_TELEMETRY, 0, true);
  }

  /**
   * Creates a plane mesh facing the driver (-Z) and tilted upward by `tiltX` radians
   * without mirroring the canvas horizontally.
   */
  createMesh(
    width: number,
    height: number,
    tiltX: number,
    pos: [number, number, number],
  ): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(width, height);
    this.geometries.push(geo);
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.name = 'cockpit_live_bosch_display';
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = Math.PI;
    mesh.rotation.x = -tiltX;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  }

  update(t: CockpitDisplayTelemetry, nowMs: number, force = false): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!force && nowMs - this.lastDrawMs < UPDATE_INTERVAL_MS) return;
    this.lastDrawMs = nowMs;

    const rpmNorm = Math.max(0, Math.min(1, t.rpm / Math.max(1000, t.redlineRpm)));
    const barNorm = Math.max(0, Math.min(1, t.rpm / Math.max(1000, t.maxRpm)));
    const flash = rpmNorm >= 0.96;
    const flashOn = flash && Math.floor(nowMs / 85) % 2 === 0;

    // Dark Bosch bezel background
    ctx.fillStyle = '#090c12';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Subtle metallic frame border
    ctx.strokeStyle = flashOn ? '#ef4444' : '#2b3444';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, CANVAS_W - 8, CANVAS_H - 8);

    // --- TOP: 15 Shift-LEDs (Green -> Yellow -> Red) ---
    const ledCount = 15;
    const ledPadX = 24;
    const ledGap = 7;
    const ledW = (CANVAS_W - ledPadX * 2 - ledGap * (ledCount - 1)) / ledCount;
    const ledH = 22;
    const ledY = 16;

    for (let i = 0; i < ledCount; i++) {
      const lx = ledPadX + i * (ledW + ledGap);
      let active = false;
      let onColor = '#22c55e';
      let offColor = '#14221a';

      if (i < 5) {
        onColor = '#22c55e';
        offColor = '#132219';
        active = rpmNorm >= 0.58 + i * 0.032;
      } else if (i < 10) {
        onColor = '#facc15';
        offColor = '#26210f';
        active = rpmNorm >= 0.74 + (i - 5) * 0.026;
      } else {
        onColor = '#ef4444';
        offColor = '#2a1214';
        active = rpmNorm >= 0.87 + (i - 10) * 0.02;
      }

      if (flash) {
        active = true;
        onColor = flashOn ? '#22d3ee' : '#ef4444';
      }

      ctx.fillStyle = active ? onColor : offColor;
      this.roundRect(ctx, lx, ledY, ledW, ledH, 5);
      ctx.fill();

      if (active) {
        ctx.fillStyle = 'rgba(255,255,255,0.42)';
        this.roundRect(ctx, lx + 3, ledY + 3, ledW - 6, 5, 2);
        ctx.fill();
      }
    }

    // RPM label + segmented bar
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 13px "Chakra Petch", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('BOSCH DDU', 24, 52);

    ctx.fillStyle = flashOn ? '#ef4444' : '#e2e8f0';
    ctx.font = '700 15px "Chakra Petch", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(t.rpm)} RPM`, CANVAS_W - 24, 52);

    const barX = 24;
    const barY = 64;
    const barW = CANVAS_W - 48;
    const barH = 12;
    ctx.fillStyle = '#151c28';
    ctx.fillRect(barX, barY, barW, barH);
    const fillW = Math.round(barW * barNorm);
    const barGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    barGrad.addColorStop(0.0, '#22c55e');
    barGrad.addColorStop(0.65, '#facc15');
    barGrad.addColorStop(0.88, '#f97316');
    barGrad.addColorStop(1.0, '#ef4444');
    ctx.fillStyle = barGrad;
    ctx.fillRect(barX, barY, fillW, barH);

    // Subtle divider below RPM bar
    ctx.fillStyle = '#1e2736';
    ctx.fillRect(16, 86, CANVAS_W - 32, 2);

    // --- CENTER: Pedal bars + Large Gear Box + Large Speed Readout ---
    const centerTop = 98;
    const centerH = 152;

    // Left mini brake bar (red)
    const pBarW = 14;
    ctx.fillStyle = '#1a1216';
    ctx.fillRect(20, centerTop, pBarW, centerH);
    const brakeH = Math.round(centerH * Math.max(0, Math.min(1, t.brake)));
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(20, centerTop + (centerH - brakeH), pBarW, brakeH);
    ctx.strokeStyle = '#3b2026';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(20, centerTop, pBarW, centerH);

    // Right mini throttle bar (green)
    ctx.fillStyle = '#111e18';
    ctx.fillRect(CANVAS_W - 20 - pBarW, centerTop, pBarW, centerH);
    const thrH = Math.round(centerH * Math.max(0, Math.min(1, t.throttle)));
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(CANVAS_W - 20 - pBarW, centerTop + (centerH - thrH), pBarW, thrH);
    ctx.strokeStyle = '#1f3b2b';
    ctx.strokeRect(CANVAS_W - 20 - pBarW, centerTop, pBarW, centerH);

    // Center-left Gear box
    const gearBoxX = 50;
    const gearBoxW = 156;
    ctx.fillStyle = flashOn ? 'rgba(239,68,68,0.22)' : '#101622';
    this.roundRect(ctx, gearBoxX, centerTop, gearBoxW, centerH, 8);
    ctx.fill();
    ctx.strokeStyle = flashOn ? '#ef4444' : rpmNorm > 0.88 ? '#f59e0b' : '#334155';
    ctx.lineWidth = 3;
    this.roundRect(ctx, gearBoxX, centerTop, gearBoxW, centerH, 8);
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = '700 12px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('GEAR', gearBoxX + gearBoxW / 2, centerTop + 8);

    const gearText = t.gear === -1 ? 'R' : t.gear === 0 ? 'N' : String(t.gear);
    ctx.fillStyle = flashOn ? '#ef4444' : rpmNorm > 0.9 ? '#facc15' : '#f8fafc';
    ctx.font = '800 112px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(gearText, gearBoxX + gearBoxW / 2, centerTop + centerH * 0.56);

    // Center-right Speed readout
    const spdX = 224;
    const spdW = CANVAS_W - 224 - 50;
    ctx.fillStyle = '#0d121b';
    this.roundRect(ctx, spdX, centerTop, spdW, centerH, 8);
    ctx.fill();
    ctx.strokeStyle = '#243042';
    ctx.lineWidth = 2;
    this.roundRect(ctx, spdX, centerTop, spdW, centerH, 8);
    ctx.stroke();

    const shownSpeed = Math.round(t.speedUnit === 'mph' ? t.speedKmh * 0.621371 : t.speedKmh);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 84px "Chakra Petch", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(shownSpeed), spdX + spdW / 2, centerTop + centerH * 0.46);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 19px "Chakra Petch", sans-serif';
    ctx.textBaseline = 'bottom';
    ctx.fillText(t.speedUnit === 'mph' ? 'MPH' : 'KM/H', spdX + spdW / 2, centerTop + centerH - 12);

    // --- BOTTOM STATUS BAR: Lap time + Position + ABS / TCS ---
    const botY = 262;
    const botH = 44;
    ctx.fillStyle = '#111722';
    ctx.fillRect(14, botY, CANVAS_W - 28, botH);
    ctx.strokeStyle = '#253042';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(14, botY, CANVAS_W - 28, botH);

    // Lap time + Lap counter
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 22px "Chakra Petch", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatLapTime(t.currentLapSec), 26, botY + botH / 2 + 1);

    ctx.fillStyle = '#64748b';
    ctx.font = '700 14px "Chakra Petch", sans-serif';
    const lapLabel = t.totalLaps < 90 ? `L${Math.min(t.lap, t.totalLaps)}/${t.totalLaps}` : `L${t.lap}`;
    ctx.fillText(lapLabel, 148, botY + botH / 2 + 1);

    // Position
    ctx.fillStyle = '#f5b82e';
    ctx.font = '800 22px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`P${t.position}/${t.totalRacers}`, 272, botY + botH / 2 + 1);

    // ABS & TCS badges
    this.drawAssistBadge(ctx, 356, botY + 8, 62, 28, 'ABS', t.absEnabled, t.absActive, '#f5b82e');
    this.drawAssistBadge(ctx, 426, botY + 8, 62, 28, 'TCS', t.tcsEnabled, t.tcsActive, '#38bdf8');

    this.texture.needsUpdate = true;
  }

  private drawAssistBadge(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    enabled: boolean,
    active: boolean,
    activeColor: string,
  ): void {
    if (!enabled) {
      ctx.fillStyle = '#12151c';
      ctx.strokeStyle = '#262b36';
      ctx.lineWidth = 1.5;
      this.roundRect(ctx, x, y, w, h, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#475569';
    } else if (active) {
      ctx.fillStyle = activeColor;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      this.roundRect(ctx, x, y, w, h, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#090c12';
    } else {
      ctx.fillStyle = '#17202e';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      this.roundRect(ctx, x, y, w, h, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
    }
    ctx.font = '800 14px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    this.material.dispose();
    this.texture.dispose();
  }
}
