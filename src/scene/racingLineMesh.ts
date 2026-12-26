import * as THREE from 'three';
import { RaceTrack } from '../sim/track';

export interface RacingLineBundle {
  mesh: THREE.InstancedMesh;
  update: (playerTrackT: number, playerSpeedMs: number, playerGripScale: number) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

export interface RacingLineOptions {
  chevronCount?: number;
  heightOffset?: number;
  sampleSurface?: (
    x: number,
    z: number,
    hintY: number,
  ) => { groundY: number; slopeX: number; slopeZ: number } | null;
}

const CHEVRON_COUNT = 180;

/**
 * Single 1-draw-call InstancedMesh dynamic 3D racing line along track.samples.idealLaneOffset.
 * Chevrons smoothly shift green (flat out) -> amber (lift) -> red (brake now) relative to player speed.
 */
export function createRacingLine(track: RaceTrack, options?: RacingLineOptions): RacingLineBundle {
  const count = options?.chevronCount ?? CHEVRON_COUNT;
  const heightOffset = options?.heightOffset ?? 0.055;
  const sampleSurface = options?.sampleSurface;

  // Sleek forward-pointing chevron arrow shape in XZ lying flat on tarmac (apex at +Z)
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.90);
  shape.lineTo(0.78, -0.32);
  shape.lineTo(0.48, -0.52);
  shape.lineTo(0, 0.14);
  shape.lineTo(-0.48, -0.52);
  shape.lineTo(-0.78, -0.32);
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape);
  // Rotate so shape +Y points along +Z and lies flat on XZ facing +Y
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(Math.PI);

  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.60,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.renderOrder = 1;

  const sampleTs = new Float32Array(count);
  const sampleRecSpeed = new Float32Array(count);
  const mat4 = new THREE.Matrix4();
  const upVec = new THREE.Vector3();
  const fwdVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();
  const tanVec = new THREE.Vector3();
  const effectiveHeight = Math.max(heightOffset, 0.06);

  for (let i = 0; i < count; i++) {
    const t = i / count;
    const s = track.sampleAt(t);
    sampleTs[i] = t;
    sampleRecSpeed[i] = s.recommendedSpeedMs;

    const px = s.x + s.rx * s.idealLaneOffset;
    const pz = s.z + s.rz * s.idealLaneOffset;
    const hitCenter = sampleSurface ? sampleSurface(px, pz, s.y) : null;
    const hitFwd = sampleSurface ? sampleSurface(px + s.tx * 0.65, pz + s.tz * 0.65, s.y) : null;
    const hitLeft = sampleSurface ? sampleSurface(px - s.rx * 0.65, pz - s.rz * 0.65, s.y) : null;
    const hitRight = sampleSurface ? sampleSurface(px + s.rx * 0.65, pz + s.rz * 0.65, s.y) : null;

    const baseY = hitCenter ? hitCenter.groundY : s.y;
    const maxY = Math.max(
      baseY,
      hitFwd ? hitFwd.groundY : baseY,
      hitLeft ? hitLeft.groundY : baseY,
      hitRight ? hitRight.groundY : baseY,
    );
    const py = maxY + effectiveHeight;

    // Exact orthonormal surface-normal basis avoids Euler roll sign tilting chevrons into cambered asphalt
    if (hitCenter) {
      upVec.set(-hitCenter.slopeX, 1, -hitCenter.slopeZ).normalize();
    } else {
      upVec.set(0, 1, 0);
    }
    tanVec.set(s.tx, s.ty, s.tz).normalize();
    fwdVec.copy(tanVec).addScaledVector(upVec, -tanVec.dot(upVec));
    if (fwdVec.lengthSq() < 1e-6) {
      fwdVec.set(0, 0, 1);
    } else {
      fwdVec.normalize();
    }
    rightVec.crossVectors(upVec, fwdVec).normalize();
    fwdVec.crossVectors(rightVec, upVec).normalize();

    mat4.makeBasis(rightVec, upVec, fwdVec);
    mat4.setPosition(px, py, pz);
    mesh.setMatrixAt(i, mat4);
    mesh.setColorAt(i, new THREE.Color(0x22c55e));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const green = new THREE.Color(0x22c55e);
  const amber = new THREE.Color(0xf5b82e);
  const red = new THREE.Color(0xef4444);
  const mutedGreen = new THREE.Color(0x165b36);
  const mutedAmber = new THREE.Color(0x7c5d19);
  const mutedRed = new THREE.Color(0x7f1d1d);
  const tmpCol = new THREE.Color();

  const update = (playerTrackT: number, playerSpeedMs: number, playerGripScale: number): void => {
    if (!mesh.visible) return;
    const totalLen = track.totalLength;
    const effectiveSpeed = Math.max(playerSpeedMs, 10);

    for (let i = 0; i < count; i++) {
      let dt = sampleTs[i] - playerTrackT;
      if (dt < -0.5) dt += 1;
      if (dt > 0.5) dt -= 1;
      const distM = dt * totalLen;

      const targetCornerSpd = Math.max(10, sampleRecSpeed[i] * playerGripScale);
      const ratio = effectiveSpeed / targetCornerSpd;

      // Active highlighted window: 2m..155m ahead of player car
      if (distM >= -4 && distM <= 155) {
        if (ratio <= 0.94) {
          tmpCol.copy(green);
        } else if (ratio < 1.08) {
          tmpCol.copy(green).lerp(amber, (ratio - 0.94) / 0.14);
        } else if (ratio < 1.24) {
          tmpCol.copy(amber).lerp(red, (ratio - 1.08) / 0.16);
        } else {
          tmpCol.copy(red);
        }
        // Subtle gentle fade beyond 115m
        if (distM > 115) {
          const fade = Math.min(1, (distM - 115) / 40);
          tmpCol.lerp(mutedGreen, fade * 0.55);
        }
      } else {
        // Muted static preview hint outside active braking horizon
        if (targetCornerSpd < 28) tmpCol.copy(mutedRed);
        else if (targetCornerSpd < 42) tmpCol.copy(mutedAmber);
        else tmpCol.copy(mutedGreen);
      }

      mesh.setColorAt(i, tmpCol);
    }

    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  return {
    mesh,
    update,
    setVisible: (visible) => {
      mesh.visible = visible;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
