import * as THREE from 'three';
import type { VehicleState } from '../sim/vehiclePhysics';

export const WHEEL_BLUR_START_KMH = 25;
export const WHEEL_BLUR_FULL_KMH = 95;

/**
 * Pure smoothstep(25, 95, |wheelSpeedKmh|) crossfade factor (unit-testable in Node).
 */
export function computeWheelBlurFactor(wheelSpeedKmh: number): number {
  const s = Math.abs(wheelSpeedKmh);
  if (s <= WHEEL_BLUR_START_KMH) return 0;
  if (s >= WHEEL_BLUR_FULL_KMH) return 1;
  const x = (s - WHEEL_BLUR_START_KMH) / (WHEEL_BLUR_FULL_KMH - WHEEL_BLUR_START_KMH);
  return x * x * (3 - 2 * x);
}

/**
 * Controlled forward-only angular sweep rate (rad/s) for the blur disc reflections.
 * Smoothly saturates below the 75 FPS Nyquist aliasing limit so reflections NEVER appear
 * to run backward (anti-wagon-wheel effect).
 */
export function computeAntiWagonWheelSpinRate(wheelSpeedKmh: number): number {
  const s = Math.max(0, Math.abs(wheelSpeedKmh));
  if (s < 1.0) return 0;
  // ~3.5 rad/s at 40 km/h, ~7.6 rad/s at 120 km/h, capped gently around ~10.8 rad/s at 320 km/h
  return Math.min(11.0, 11.0 * (1 - Math.exp(-s / 98)) + s * 0.002);
}

interface SharedBlurTextures {
  spokeColorTex: THREE.CanvasTexture;
  spokeRoughTex: THREE.CanvasTexture;
  sidewallTex: THREE.CanvasTexture;
}

let cachedBlurTextures: SharedBlurTextures | null = null;

function getSharedBlurTextures(): SharedBlurTextures | null {
  if (cachedBlurTextures) return cachedBlurTextures;
  if (typeof document === 'undefined') return null;

  const size = 512;
  const half = size * 0.5;

  // 1) Color + Alpha radial spoke motion blur (opaque outer horn & hub, 0.68–0.84 semi-transparent spoke sweep)
  const colCanvas = document.createElement('canvas');
  colCanvas.width = size;
  colCanvas.height = size;
  const colCtx = colCanvas.getContext('2d');
  if (!colCtx) return null;

  const colImg = colCtx.createImageData(size, size);
  const colData = colImg.data;

  // 2) Roughness map (glossy lip 0.16, brushed spoke sweep 0.28–0.42, matte hub recess 0.55)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d');
  const roughImg = roughCtx ? roughCtx.createImageData(size, size) : null;
  const roughData = roughImg ? roughImg.data : null;

  // 3) Subtle tire sidewall blur ring (blurred rubber ring + soft faint sidewall lettering streak)
  const sideCanvas = document.createElement('canvas');
  sideCanvas.width = size;
  sideCanvas.height = size;
  const sideCtx = sideCanvas.getContext('2d');
  const sideImg = sideCtx ? sideCtx.createImageData(size, size) : null;
  const sideData = sideImg ? sideImg.data : null;

  for (let y = 0; y < size; y++) {
    const dy = (y + 0.5 - half) / half;
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - half) / half;
      const r = Math.hypot(dx, dy);
      const idx = (y * size + x) * 4;

      if (r > 1.0) {
        colData[idx] = 200;
        colData[idx + 1] = 200;
        colData[idx + 2] = 200;
        colData[idx + 3] = 0;
        if (roughData) {
          roughData[idx] = roughData[idx + 1] = roughData[idx + 2] = 100;
          roughData[idx + 3] = 255;
        }
        if (sideData) {
          sideData[idx] = sideData[idx + 1] = sideData[idx + 2] = 20;
          sideData[idx + 3] = 0;
        }
        continue;
      }

      const ang = Math.atan2(dy, dx);
      // Soft radial-symmetric metallic reflection lobes (keeps smooth motion blur, no hard spokes!)
      const lobeA = 0.5 + 0.5 * Math.cos(ang * 2 + 0.4);
      const lobeB = 0.5 + 0.5 * Math.cos(ang * 6 - 0.9);
      const lobeC = 0.5 + 0.5 * Math.sin(ang * 12 + r * 3.0);
      const fineRing =
        0.5 +
        0.3 * Math.sin(r * 92) +
        0.2 * Math.cos(r * 165 + 0.6);

      let lum = 0.78;
      let alpha = 0.80;
      let rough = 0.30;

      if (r < 0.14) {
        // Center-lock nut recess (dark solid core with machined highlight edge)
        const nutRing = Math.exp(-Math.pow((r - 0.088) / 0.024, 2));
        lum = 0.24 + 0.52 * nutRing;
        alpha = 1.0;
        rough = 0.52 - 0.22 * nutRing;
      } else if (r < 0.24) {
        // Solid inner hub flange transitioning smoothly into blurred spokes
        const t = (r - 0.14) / 0.10;
        const hubShadow = Math.sin(t * Math.PI) * 0.12;
        lum = 0.66 + 0.22 * t - hubShadow + lobeA * 0.14;
        alpha = 1.0 - 0.18 * (t * t);
        rough = 0.36 - 0.08 * t;
      } else if (r < 0.87) {
        // Main radial spoke motion-blur sweep (0.65–0.84 alpha lets brake rotor/caliper shimmer through!)
        const t = (r - 0.24) / 0.63;
        const innerBand = Math.exp(-Math.pow((t - 0.18) / 0.18, 2));
        const midBand = Math.exp(-Math.pow((t - 0.58) / 0.24, 2));
        const dishHighlight = 0.18 * lobeA + 0.09 * lobeB + 0.04 * lobeC;
        const concentric = (fineRing - 0.5) * 0.09;
        // Darker recessed ring behind outer barrel for authentic GT7 wheel depth
        const barrelShadow = Math.exp(-Math.pow((r - 0.84) / 0.045, 2)) * 0.28;
        lum = Math.max(
          0.32,
          Math.min(1.0, 0.72 + dishHighlight + innerBand * 0.10 + midBand * 0.08 + concentric - barrelShadow),
        );
        alpha = 0.68 + 0.15 * (0.55 + 0.45 * Math.sin(t * Math.PI * 1.15)) + 0.05 * lobeB - 0.06 * innerBand;
        alpha = Math.max(0.64, Math.min(0.86, alpha));
        rough = Math.max(0.20, Math.min(0.46, 0.30 + 0.10 * (1 - lobeA) - concentric * 0.4));
      } else {
        // Crisp opaque outer rim lip / horn with strong bright brushed metallic specular ring
        const t = (r - 0.87) / 0.13;
        const lipPeak = Math.exp(-Math.pow((t - 0.42) / 0.28, 2));
        const edgeDark = t > 0.88 ? (t - 0.88) / 0.12 : 0;
        lum = Math.max(0.22, Math.min(1.0, 0.68 + lipPeak * 0.32 + lobeA * 0.12 - edgeDark * 0.55));
        alpha = t > 0.94 ? Math.max(0, 1.0 - (t - 0.94) / 0.06) : 1.0;
        rough = 0.16 + 0.12 * (1 - lipPeak);
      }

      const cByte = Math.round(lum * 255);
      colData[idx] = cByte;
      colData[idx + 1] = cByte;
      colData[idx + 2] = cByte;
      colData[idx + 3] = Math.round(alpha * 255);

      if (roughData) {
        const rByte = Math.round(rough * 255);
        roughData[idx] = rByte;
        roughData[idx + 1] = rByte;
        roughData[idx + 2] = rByte;
        roughData[idx + 3] = 255;
      }

      // Subtle tire sidewall blur ring (sits outside rim lip r = 0.62..0.98)
      if (sideData) {
        if (r < 0.60 || r > 0.99) {
          sideData[idx] = 24;
          sideData[idx + 1] = 24;
          sideData[idx + 2] = 26;
          sideData[idx + 3] = 0;
        } else {
          const rubberEdge =
            Math.min(1, (r - 0.60) / 0.08) * Math.min(1, (0.99 - r) / 0.07);
          // Delicate blurred white/silver sidewall lettering streaks (two subtle opposite bands)
          const letterBandA = Math.exp(-Math.pow((r - 0.785) / 0.028, 2));
          const letterBandB = Math.exp(-Math.pow((r - 0.855) / 0.016, 2));
          const streakMod = 0.62 + 0.38 * Math.sin(ang * 2 + 0.8);
          const letterGlow = Math.min(1, (letterBandA * 0.78 + letterBandB * 0.32) * streakMod);
          const baseDark = 28 + Math.round(letterGlow * 165);
          sideData[idx] = baseDark;
          sideData[idx + 1] = baseDark;
          sideData[idx + 2] = Math.min(255, baseDark + 3);
          const sAlpha = rubberEdge * (0.28 + letterGlow * 0.54);
          sideData[idx + 3] = Math.round(Math.min(1, sAlpha) * 255);
        }
      }
    }
  }

  colCtx.putImageData(colImg, 0, 0);
  const spokeColorTex = new THREE.CanvasTexture(colCanvas);
  spokeColorTex.colorSpace = THREE.SRGBColorSpace;
  spokeColorTex.anisotropy = 4;
  spokeColorTex.needsUpdate = true;

  if (roughCtx && roughImg) roughCtx.putImageData(roughImg, 0, 0);
  const spokeRoughTex = new THREE.CanvasTexture(roughCanvas);
  spokeRoughTex.colorSpace = THREE.NoColorSpace;
  spokeRoughTex.needsUpdate = true;

  if (sideCtx && sideImg) sideCtx.putImageData(sideImg, 0, 0);
  const sidewallTex = new THREE.CanvasTexture(sideCanvas);
  sidewallTex.colorSpace = THREE.SRGBColorSpace;
  sidewallTex.needsUpdate = true;

  cachedBlurTextures = { spokeColorTex, spokeRoughTex, sidewallTex };
  return cachedBlurTextures;
}

export interface SpokeFadeTarget {
  mesh: THREE.Mesh;
  origMats: THREE.Material[];
  fadeMats: THREE.Material[];
  isTransparentFade: boolean;
}

export interface WheelBlurRig {
  wheelIndex: number; // 0=FL, 1=FR, 2=RL, 3=RR
  blurSpinGroup: THREE.Group;
  discMesh: THREE.Mesh;
  discPlayerMat: THREE.MeshPhysicalMaterial;
  discAiMat: THREE.MeshStandardMaterial;
  sidewallMesh: THREE.Mesh | null;
  sidewallMat: THREE.MeshStandardMaterial | null;
  spokeTargets: SpokeFadeTarget[];
  lastFactor: number;
  setQualityRole: (isPlayer: boolean) => void;
  dispose: () => void;
}

function buildDishedDiscGeometry(radius: number, dishDepth: number): THREE.BufferGeometry {
  const geo = new THREE.CircleGeometry(radius, 40);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const rNorm = Math.min(1, Math.hypot(x, y) / Math.max(0.001, radius));
    // Subtle concave dish toward wheel center (0 at outer rim lip, -dishDepth at hub)
    const z = -dishDepth * (1 - rNorm * rNorm);
    pos.setZ(i, z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function attachWheelBlurDisc(params: {
  parentAxle: THREE.Group;
  wheelIndex: number;
  isLeftSide: boolean; // +X side = true (FL, RL), -X side = false (FR, RR)
  rimRadius: number;
  tireRadius: number;
  outerFaceX: number; // Signed local X of the wheel's outer face inside parentAxle
  rimColor: THREE.Color;
  rimMetalness: number;
  rimRoughness: number;
  spokeMeshes: THREE.Mesh[];
  isPlayerInitially?: boolean;
}): WheelBlurRig | null {
  const tex = getSharedBlurTextures();
  if (!tex) return null;

  const {
    parentAxle,
    wheelIndex,
    isLeftSide,
    rimRadius,
    tireRadius,
    outerFaceX,
    rimColor,
    rimMetalness,
    rimRoughness,
    spokeMeshes,
    isPlayerInitially = true,
  } = params;

  const sideSign = isLeftSide ? 1 : -1;
  const blurSpinGroup = new THREE.Group();
  blurSpinGroup.name = `wheel_blur_spin_${wheelIndex}`;
  parentAxle.add(blurSpinGroup);

  const safeRimR = Math.max(0.16, Math.min(0.32, rimRadius));
  const safeTireR = Math.max(safeRimR + 0.04, Math.min(0.46, tireRadius));
  const dishDepth = Math.min(0.036, safeRimR * 0.14);

  // Subtle metallic tint matched directly to the original 3D rim color (lifted slightly if ultra-dark)
  const tinted = rimColor.clone();
  const maxC = Math.max(tinted.r, tinted.g, tinted.b);
  if (maxC < 0.08) {
    tinted.setRGB(0.22, 0.23, 0.25);
  } else if (maxC < 0.22) {
    tinted.multiplyScalar(1.35);
  }

  const discGeo = buildDishedDiscGeometry(safeRimR, dishDepth);
  // Orient CircleGeometry normal along +X (left wheel) or -X (right wheel)
  discGeo.rotateY(isLeftSide ? Math.PI * 0.5 : -Math.PI * 0.5);

  const discPlayerMat = new THREE.MeshPhysicalMaterial({
    color: tinted,
    map: tex.spokeColorTex,
    roughnessMap: tex.spokeRoughTex,
    metalness: Math.max(0.75, Math.min(0.96, rimMetalness || 0.85)),
    roughness: Math.max(0.18, Math.min(0.48, rimRoughness || 0.26)),
    clearcoat: 0.6,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.5,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const discAiMat = new THREE.MeshStandardMaterial({
    color: tinted,
    map: tex.spokeColorTex,
    roughnessMap: tex.spokeRoughTex,
    metalness: Math.max(0.75, Math.min(0.94, rimMetalness || 0.85)),
    roughness: Math.max(0.20, Math.min(0.50, rimRoughness || 0.28)),
    envMapIntensity: 1.25,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const discMesh = new THREE.Mesh(discGeo, isPlayerInitially ? discPlayerMat : discAiMat);
  discMesh.name = `wheel_blur_disc_${wheelIndex}`;
  discMesh.position.x = outerFaceX + sideSign * 0.008;
  discMesh.visible = false;
  discMesh.castShadow = false;
  discMesh.receiveShadow = false;
  discMesh.renderOrder = 3;
  blurSpinGroup.add(discMesh);

  // Optional subtle tire sidewall blur ring sitting right outside the rim lip
  const sideGeo = new THREE.PlaneGeometry(safeTireR * 2.0, safeTireR * 2.0);
  sideGeo.rotateY(isLeftSide ? Math.PI * 0.5 : -Math.PI * 0.5);
  const sidewallMat = new THREE.MeshStandardMaterial({
    map: tex.sidewallTex,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.30,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const sidewallMesh = new THREE.Mesh(sideGeo, sidewallMat);
  sidewallMesh.name = `wheel_blur_sidewall_${wheelIndex}`;
  sidewallMesh.position.x = outerFaceX + sideSign * 0.012;
  sidewallMesh.visible = false;
  sidewallMesh.castShadow = false;
  sidewallMesh.receiveShadow = false;
  sidewallMesh.renderOrder = 4;
  blurSpinGroup.add(sidewallMesh);

  // Clone spoke materials so fading a wheel's 3D spokes never mutates non-wheel parts or sibling wheels
  const spokeTargets: SpokeFadeTarget[] = [];
  for (const mesh of spokeMeshes) {
    const srcArr = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const clonedArr = srcArr.map((m) => (m ? m.clone() : m));
    mesh.material = Array.isArray(mesh.material) ? clonedArr : clonedArr[0];
    spokeTargets.push({
      mesh,
      origMats: clonedArr,
      fadeMats: clonedArr,
      isTransparentFade: false,
    });
  }

  return {
    wheelIndex,
    blurSpinGroup,
    discMesh,
    discPlayerMat,
    discAiMat,
    sidewallMesh,
    sidewallMat,
    spokeTargets,
    lastFactor: -1,
    setQualityRole: (isPlayer: boolean) => {
      discMesh.material = isPlayer ? discPlayerMat : discAiMat;
    },
    dispose: () => {
      discGeo.dispose();
      discPlayerMat.dispose();
      discAiMat.dispose();
      sideGeo.dispose();
      sidewallMat.dispose();
      for (const st of spokeTargets) {
        for (const m of st.fadeMats) m?.dispose();
      }
    },
  };
}

/**
 * Updates per-wheel radial blur crossfade & controlled anti-wagon-wheel sweep for all 4 wheels.
 * Below 25 km/h: 3D spokes 100%, blur hidden.
 * 25–95 km/h: smoothstep crossfade.
 * Above 95 km/h: 3D spokes hidden (saves draw calls!), blur disc 100%.
 */
export function updateWheelBlur(
  rigs: readonly WheelBlurRig[],
  state: VehicleState,
  dt: number,
  freezeStatic = false,
): void {
  const dir = state.vLong >= -0.05 ? 1 : -1;
  for (let i = 0; i < rigs.length; i++) {
    const rig = rigs[i];
    const w = state.wheels[rig.wheelIndex];
    const wSpeedKmh = w ? w.wheelSpeedKmh : Math.abs(state.speedKmh);
    const isStopped =
      freezeStatic || (Math.abs(state.speedKmh) < 0.5 && Math.abs(wSpeedKmh) < 0.5);
    const t = isStopped ? 0 : computeWheelBlurFactor(wSpeedKmh);

    if (!isStopped && t > 0.005) {
      const spinRate = computeAntiWagonWheelSpinRate(wSpeedKmh);
      rig.blurSpinGroup.rotation.x += dir * spinRate * dt;
    }

    if (Math.abs(t - rig.lastFactor) < 0.002 && (t <= 0.005 || t >= 0.995)) {
      continue;
    }
    rig.lastFactor = t;

    if (t <= 0.005) {
      rig.discMesh.visible = false;
      if (rig.sidewallMesh) rig.sidewallMesh.visible = false;
      for (const st of rig.spokeTargets) {
        st.mesh.visible = true;
        if (st.isTransparentFade) {
          for (const m of st.fadeMats) {
            if (!m) continue;
            m.transparent = false;
            m.opacity = 1.0;
            m.depthWrite = true;
          }
          st.isTransparentFade = false;
        }
      }
    } else if (t >= 0.995) {
      rig.discMesh.visible = true;
      rig.discPlayerMat.opacity = 1.0;
      rig.discAiMat.opacity = 1.0;
      if (rig.sidewallMesh && rig.sidewallMat) {
        rig.sidewallMesh.visible = true;
        rig.sidewallMat.opacity = 0.52;
      }
      for (const st of rig.spokeTargets) {
        // Hide 3D spokes completely at high speed (zero stroboscope + saves draw calls!)
        st.mesh.visible = false;
      }
    } else {
      rig.discMesh.visible = true;
      rig.discPlayerMat.opacity = t;
      rig.discAiMat.opacity = t;
      if (rig.sidewallMesh && rig.sidewallMat) {
        rig.sidewallMesh.visible = true;
        rig.sidewallMat.opacity = t * 0.52;
      }
      const spokeOp = 1.0 - t;
      for (const st of rig.spokeTargets) {
        st.mesh.visible = true;
        if (!st.isTransparentFade) {
          for (const m of st.fadeMats) {
            if (!m) continue;
            m.transparent = true;
            m.depthWrite = false;
          }
          st.isTransparentFade = true;
        }
        for (const m of st.fadeMats) {
          if (m) m.opacity = spokeOp;
        }
      }
    }
  }
}

export function disposeWheelBlurResources(): void {
  if (!cachedBlurTextures) return;
  cachedBlurTextures.spokeColorTex.dispose();
  cachedBlurTextures.spokeRoughTex.dispose();
  cachedBlurTextures.sidewallTex.dispose();
  cachedBlurTextures = null;
}
