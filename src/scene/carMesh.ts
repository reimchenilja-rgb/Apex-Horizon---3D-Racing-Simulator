import * as THREE from 'three';
import { CarSpec } from '../sim/carSpecs';
import { HANDLING_CONFIG, VehicleState } from '../sim/vehiclePhysics';
import type { CockpitRaceDisplay } from './cockpitDisplay';
import type { TimeOfDayMode } from './skyShader';
import { attachWheelBlurDisc, updateWheelBlur, WheelBlurRig } from './wheelBlur';

export interface ProceduralCarRig {
  root: THREE.Group;
  chassis: THREE.Group;
  frontWheelPivots: THREE.Group[]; // [FL, FR] or [] if wheels are merged
  wheelSpinGroups: THREE.Group[]; // [FL, FR, RL, RR] or [] if wheels are merged
  wheelBlurRigs?: WheelBlurRig[];
  steeringWheelPivot?: THREE.Group;
  steeringWheelMaxRad?: number;
  cockpitDisplay?: CockpitRaceDisplay;
  brakeLightMat?: THREE.MeshStandardMaterial;
  brakeLightMats: THREE.MeshStandardMaterial[];
  reverseLightMat?: THREE.MeshStandardMaterial;
  rotorMat?: THREE.MeshStandardMaterial;
  rotorMats?: THREE.MeshStandardMaterial[];
  backfireGroup?: THREE.Group;
  backfireMat?: THREE.MeshBasicMaterial;
  backfireCoreMat?: THREE.MeshBasicMaterial;
  backfireLight?: THREE.PointLight;
  contactShadowMat?: THREE.MeshBasicMaterial;
  isGlb?: boolean;
  setPaint?: (paintId: string) => void;
  setHeadlights?: (mode: TimeOfDayMode, isPlayer: boolean) => void;
  setQualityRole?: (isPlayer: boolean, enableShadows: boolean) => void;
  setCockpitView?: (active: boolean) => void;
  setDashView?: (hideWheel: boolean) => void;
  deformAtLocalPoint?: (
    lx: number,
    ly: number,
    lz: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    impactSpeedMs: number,
  ) => void;
  resetDamage?: () => void;
  dispose: () => void;
}

export type CarRig = ProceduralCarRig;

interface DeformableMeshSnapshot {
  geo: THREE.BufferGeometry;
  pos: THREE.BufferAttribute;
  origPos: Float32Array;
  origNorm: Float32Array | null;
  meshToChassis: THREE.Matrix4;
  chassisToMesh: THREE.Matrix4;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  dirty: boolean;
}

/**
 * Shared bodywork vertex-deformation controller for both procedural & GLB rigs.
 * Snapshots original vertex positions/normals once at load time, pushes vertices inward
 * around local chassis impact points (strictly capped at 0.15 m total displacement), and
 * restores original geometry instantaneously on reset/repair with zero allocations.
 */
export function createChassisDeformationController(
  chassis: THREE.Object3D,
  candidateMeshes: readonly THREE.Mesh[],
): {
  deformAtLocalPoint: NonNullable<ProceduralCarRig['deformAtLocalPoint']>;
  resetDamage: () => void;
} {
  chassis.updateMatrixWorld(true);
  const invChassis = new THREE.Matrix4().copy(chassis.matrixWorld).invert();
  const seenGeos = new Set<THREE.BufferGeometry>();
  const entries: DeformableMeshSnapshot[] = [];

  for (const mesh of candidateMeshes) {
    const geo = mesh.geometry;
    if (!geo || seenGeos.has(geo)) continue;
    const pos = geo.getAttribute('position');
    if (!pos || !(pos instanceof THREE.BufferAttribute) || pos.count < 3) continue;
    // Skip interleaved/non-Float32 buffers to keep deformation safe across all GLBs
    if (!(pos.array instanceof Float32Array)) continue;
    seenGeos.add(geo);

    mesh.updateMatrixWorld(true);
    const meshToChassis = new THREE.Matrix4().multiplyMatrices(invChassis, mesh.matrixWorld);
    const chassisToMesh = new THREE.Matrix4().copy(meshToChassis).invert();
    const normAttr = geo.getAttribute('normal');
    const origNorm =
      normAttr instanceof THREE.BufferAttribute && normAttr.array instanceof Float32Array
        ? new Float32Array(normAttr.array)
        : null;

    // Precompute chassis-space AABB so impacts skip untouched sub-meshes instantly
    const m2c = meshToChassis.elements;
    const rawPos = pos.array as Float32Array;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const i3 = i * 3;
      const px = rawPos[i3];
      const py = rawPos[i3 + 1];
      const pz = rawPos[i3 + 2];
      const cx = m2c[0] * px + m2c[4] * py + m2c[8] * pz + m2c[12];
      const cy = m2c[1] * px + m2c[5] * py + m2c[9] * pz + m2c[13];
      const cz = m2c[2] * px + m2c[6] * py + m2c[10] * pz + m2c[14];
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
      if (cz < minZ) minZ = cz;
      if (cz > maxZ) maxZ = cz;
    }

    entries.push({
      geo,
      pos,
      origPos: new Float32Array(pos.array),
      origNorm,
      meshToChassis,
      chassisToMesh,
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
      dirty: false,
    });
  }

  const MAX_TOTAL_DISP = 0.15;
  const MAX_TOTAL_DISP_SQ = MAX_TOTAL_DISP * MAX_TOTAL_DISP;
  const vChassis = new THREE.Vector3();
  const vOrig = new THREE.Vector3();
  const vOut = new THREE.Vector3();
  const vDir = new THREE.Vector3();
  const vInward = new THREE.Vector3();

  const deformAtLocalPoint = (
    lx: number,
    ly: number,
    lz: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    impactSpeedMs: number,
  ): void => {
    if (entries.length === 0 || impactSpeedMs <= 6.94) return;
    const radius = Math.min(0.95, 0.48 + (impactSpeedMs / 35) * 0.42);
    const radiusSq = radius * radius;
    const depth = Math.min(0.12, 0.03 + ((impactSpeedMs - 6.94) / 30) * 0.09);

    // Blend impact normal 50/50 with inward vector toward chassis center so dents always go INWARD
    vInward.set(-lx, 0.55 - ly, -lz);
    if (vInward.lengthSq() > 1e-5) vInward.normalize();
    else vInward.set(0, 0, -1);

    vDir.set(dirX, dirY, dirZ);
    if (vDir.lengthSq() > 1e-5) {
      vDir.normalize().add(vInward).normalize();
    } else {
      vDir.copy(vInward);
    }

    for (let eIdx = 0; eIdx < entries.length; eIdx++) {
      const entry = entries[eIdx];
      // Fast AABB rejection: skip any mesh far from the impact sphere
      if (
        lx + radius < entry.minX ||
        lx - radius > entry.maxX ||
        ly + radius < entry.minY ||
        ly - radius > entry.maxY ||
        lz + radius < entry.minZ ||
        lz - radius > entry.maxZ
      ) {
        continue;
      }

      const arr = entry.pos.array as Float32Array;
      const orig = entry.origPos;
      const count = entry.pos.count;
      const m2c = entry.meshToChassis.elements;
      const c2m = entry.chassisToMesh.elements;
      const normAttr = entry.geo.getAttribute('normal');
      const useFastNormalPerturb =
        count > 18000 &&
        normAttr instanceof THREE.BufferAttribute &&
        normAttr.array instanceof Float32Array;
      const normArr = useFastNormalPerturb ? (normAttr.array as Float32Array) : null;
      let moved = 0;

      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const px = arr[i3];
        const py = arr[i3 + 1];
        const pz = arr[i3 + 2];

        // Transform vertex to chassis local space
        const cx = m2c[0] * px + m2c[4] * py + m2c[8] * pz + m2c[12];
        const cy = m2c[1] * px + m2c[5] * py + m2c[9] * pz + m2c[13];
        const cz = m2c[2] * px + m2c[6] * py + m2c[10] * pz + m2c[14];

        const ddx = cx - lx;
        const ddy = cy - ly;
        const ddz = cz - lz;
        const dSq = ddx * ddx + ddy * ddy + ddz * ddz;
        if (dSq >= radiusSq) continue;

        const d = Math.sqrt(dSq);
        const fall = 1 - d / radius;
        const ripple = 0.84 + 0.16 * Math.sin(cx * 18 + cz * 14);
        const push = depth * fall * fall * ripple;

        let nx = cx + vDir.x * push;
        let ny = cy + vDir.y * push;
        let nz = cz + vDir.z * push;

        // Clamp total cumulative displacement from original vertex strictly to 0.15 m in chassis space
        const ox = orig[i3];
        const oy = orig[i3 + 1];
        const oz = orig[i3 + 2];
        vOrig.set(
          m2c[0] * ox + m2c[4] * oy + m2c[8] * oz + m2c[12],
          m2c[1] * ox + m2c[5] * oy + m2c[9] * oz + m2c[13],
          m2c[2] * ox + m2c[6] * oy + m2c[10] * oz + m2c[14],
        );
        vChassis.set(nx - vOrig.x, ny - vOrig.y, nz - vOrig.z);
        if (vChassis.lengthSq() > MAX_TOTAL_DISP_SQ) {
          vChassis.setLength(MAX_TOTAL_DISP);
          nx = vOrig.x + vChassis.x;
          ny = vOrig.y + vChassis.y;
          nz = vOrig.z + vChassis.z;
        }

        // Convert back into mesh geometry local space
        vOut.set(
          c2m[0] * nx + c2m[4] * ny + c2m[8] * nz + c2m[12],
          c2m[1] * nx + c2m[5] * ny + c2m[9] * nz + c2m[13],
          c2m[2] * nx + c2m[6] * ny + c2m[10] * nz + c2m[14],
        );
        arr[i3] = vOut.x;
        arr[i3 + 1] = vOut.y;
        arr[i3 + 2] = vOut.z;

        // Fast O(moved) normal perturbation for giant high-poly GLB meshes (>18k verts)
        if (normArr) {
          const bend = fall * 0.42;
          const bnx = normArr[i3] - ddx * bend;
          const bny = normArr[i3 + 1] - ddy * bend * 0.5;
          const bnz = normArr[i3 + 2] - ddz * bend;
          const bLen = Math.hypot(bnx, bny, bnz) || 1;
          normArr[i3] = bnx / bLen;
          normArr[i3 + 1] = bny / bLen;
          normArr[i3 + 2] = bnz / bLen;
        }
        moved++;
      }

      if (moved > 0) {
        entry.dirty = true;
        entry.pos.needsUpdate = true;
        if (useFastNormalPerturb && normAttr instanceof THREE.BufferAttribute) {
          normAttr.needsUpdate = true;
        } else {
          entry.geo.computeVertexNormals();
        }
      }
    }
  };

  const resetDamage = (): void => {
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry.dirty) continue;
      (entry.pos.array as Float32Array).set(entry.origPos);
      entry.pos.needsUpdate = true;
      if (entry.origNorm) {
        const normAttr = entry.geo.getAttribute('normal');
        if (normAttr instanceof THREE.BufferAttribute && normAttr.array instanceof Float32Array) {
          normAttr.array.set(entry.origNorm);
          normAttr.needsUpdate = true;
        }
      } else {
        entry.geo.computeVertexNormals();
      }
      entry.dirty = false;
    }
  };

  return { deformAtLocalPoint, resetDamage };
}

/**
 * Creates a sculpted extruded side-profile body silhouette for each car archetype.
 * Extrusion runs along width (X), then centered at X=0.
 */
function createBodyProfileGeometry(style: CarSpec['bodyStyle']): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // 2D shape: X = longitudinal Z (+front, -rear), Y = height above ground
  if (style === 'supercar') {
    shape.moveTo(-2.22, 0.24);
    shape.lineTo(2.26, 0.22);
    shape.lineTo(2.32, 0.36);
    shape.lineTo(2.08, 0.62);
    shape.lineTo(1.18, 0.78);
    shape.lineTo(0.42, 0.84);
    shape.lineTo(-1.35, 0.86);
    shape.lineTo(-2.18, 0.78);
    shape.lineTo(-2.28, 0.42);
    shape.closePath();
  } else if (style === 'gt') {
    shape.moveTo(-2.12, 0.24);
    shape.lineTo(2.14, 0.23);
    shape.lineTo(2.20, 0.42);
    shape.lineTo(1.88, 0.68);
    shape.lineTo(1.02, 0.80);
    shape.lineTo(-1.40, 0.84);
    shape.lineTo(-2.08, 0.74);
    shape.lineTo(-2.18, 0.38);
    shape.closePath();
  } else {
    // Drift JDM coupe — longer hood, sharp rear deck
    shape.moveTo(-2.18, 0.24);
    shape.lineTo(2.18, 0.24);
    shape.lineTo(2.24, 0.46);
    shape.lineTo(1.96, 0.68);
    shape.lineTo(0.88, 0.76);
    shape.lineTo(-1.46, 0.80);
    shape.lineTo(-2.14, 0.74);
    shape.lineTo(-2.20, 0.40);
    shape.closePath();
  }

  const width = style === 'supercar' ? 1.84 : style === 'gt' ? 1.78 : 1.72;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 2,
    curveSegments: 8,
  });

  // ExtrudeGeometry extrudes along +Z from XY plane.
  // Rotate so shape's X becomes +Z (car forward) and extrusion depth becomes X (car width).
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createGreenhouseGeometry(style: CarSpec['bodyStyle']): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  if (style === 'supercar') {
    shape.moveTo(-1.38, 0.80);
    shape.lineTo(0.82, 0.78);
    shape.lineTo(0.18, 1.18);
    shape.lineTo(-0.62, 1.20);
    shape.closePath();
  } else if (style === 'gt') {
    shape.moveTo(-1.44, 0.78);
    shape.lineTo(0.84, 0.78);
    shape.lineTo(0.24, 1.24);
    shape.lineTo(-0.56, 1.24);
    shape.closePath();
  } else {
    shape.moveTo(-1.25, 0.76);
    shape.lineTo(0.72, 0.76);
    shape.lineTo(0.16, 1.24);
    shape.lineTo(-0.74, 1.24);
    shape.closePath();
  }

  const width = style === 'supercar' ? 1.30 : style === 'gt' ? 1.32 : 1.28;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a subtly domed, sculpted front hood surface with central crown & power-bulge ridges
 * so the HAUBE camera catches realistic sweeping sky & cloud reflections across the paint.
 */
function createSculptedHoodGeometry(style: CarSpec['bodyStyle']): THREE.BufferGeometry {
  const segX = 14;
  const segZ = 10;
  const halfW = style === 'supercar' ? 0.68 : style === 'gt' ? 0.65 : 0.64;
  const zRear = style === 'supercar' ? 0.80 : style === 'gt' ? 0.84 : 0.78;
  const zFront = style === 'supercar' ? 2.10 : style === 'gt' ? 1.98 : 2.02;
  const yRear = style === 'supercar' ? 0.835 : style === 'gt' ? 0.815 : 0.78;
  const yFront = style === 'supercar' ? 0.645 : style === 'gt' ? 0.655 : 0.675;

  const positions: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= segZ; iz++) {
    const tz = iz / segZ;
    const z = zRear + (zFront - zRear) * tz;
    // Graceful nose taper near front bumper
    const widthScale = 1.0 - 0.14 * Math.pow(tz, 1.8);
    // Slight parabolic hood arch along length
    const baseY = yRear + (yFront - yRear) * tz + Math.sin(tz * Math.PI) * 0.032;

    for (let ix = 0; ix <= segX; ix++) {
      const tx = (ix / segX) * 2 - 1; // -1..1
      const x = tx * halfW * widthScale;
      // Central crown dome + subtle twin power-bulge ridges around |tx| = 0.45
      const centerCrown = (1 - tx * tx) * 0.038 * (1 - tz * 0.35);
      const bulge = Math.exp(-Math.pow((Math.abs(tx) - 0.46) / 0.18, 2)) * 0.015 * Math.sin(tz * Math.PI);
      const y = baseY + centerCrown + bulge;
      positions.push(x, y, z);
    }
  }

  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * (segX + 1) + ix;
      const b = a + 1;
      const c = a + (segX + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a 12-part procedural motorsport vehicle with clearcoat paint, tinted cockpit glass,
 * aero splitter/diffuser/wing, emissive headlights & live brake lights, and 4 articulated
 * wheels with metallic rims and painted brake calipers.
 */
export function buildProceduralCar(
  spec: CarSpec,
  contactShadowMap: THREE.Texture,
  castShadow: boolean,
): ProceduralCarRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Deep, rich Rosso Corsa clearcoat enamel calibrated for AgX (stays deep red even in direct grazing afternoon sun!)
  const paintColor = new THREE.Color(spec.primaryColor);
  const hsl = { h: 0, s: 0, l: 0 };
  paintColor.getHSL(hsl);
  paintColor.setHSL(hsl.h, Math.min(1, hsl.s * 1.18), Math.max(0.11, hsl.l * 0.54));

  const bodyPaintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: paintColor,
      metalness: 0.14,
      roughness: 0.28,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
      envMapIntensity: 0.62,
    }),
  );

  const carbonTrimMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x12151c,
      metalness: 0.28,
      roughness: 0.48,
      clearcoat: 0.25,
      clearcoatRoughness: 0.32,
    }),
  );

  const seamMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x090b0f,
      metalness: 0.1,
      roughness: 0.88,
    }),
  );

  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x060b12,
      metalness: 0.12,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.85,
    }),
  );

  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a1c20,
      metalness: 0.05,
      roughness: 0.86,
    }),
  );

  const rimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.rimColor),
      metalness: 0.88,
      roughness: 0.22,
    }),
  );

  const rotorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7a808a,
      emissive: 0xff4a12,
      emissiveIntensity: 0,
      metalness: 0.82,
      roughness: 0.38,
    }),
  );

  const caliperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.caliperColor),
      metalness: 0.35,
      roughness: 0.32,
    }),
  );

  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdce3ec,
      metalness: 0.94,
      roughness: 0.14,
    }),
  );

  const headlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf6fbff,
      emissive: 0xdff2ff,
      emissiveIntensity: 2.2,
      roughness: 0.12,
      metalness: 0.1,
    }),
  );

  const brakeLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xaa1118,
      emissive: 0xff1a24,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.1,
    }),
  );

  const reverseLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6edf5,
      emissive: 0xf4f9ff,
      emissiveIntensity: 0.05,
      roughness: 0.18,
      metalness: 0.1,
    }),
  );

  const wheelWellMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0b0d12,
      roughness: 0.94,
      metalness: 0.05,
    }),
  );

  const backfireMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff9d2e,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );

  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  // 1. Primary sculpted fuselage
  const bodyGeo = trackGeo(createBodyProfileGeometry(spec.bodyStyle));
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyPaintMat);
  bodyMesh.castShadow = castShadow;
  bodyMesh.receiveShadow = true;
  chassis.add(bodyMesh);

  // 2. Sculpted cockpit greenhouse (dark reflective glass canopy + crisp A/B/C pillars)
  const cabinGeo = trackGeo(createGreenhouseGeometry(spec.bodyStyle));
  const cabinMesh = new THREE.Mesh(cabinGeo, glassMat);
  cabinMesh.castShadow = castShadow;
  chassis.add(cabinMesh);

  // Slim matte-black A-pillars framing the windshield
  const aPillarGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.055, 0.68));
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(aPillarGeo, carbonTrimMat);
    pillar.position.set(side * 0.62, 1.02, 0.54);
    pillar.rotation.x = 0.55;
    pillar.rotation.y = side * -0.06;
    chassis.add(pillar);
  }

  // 2b. Domed sculpted motorhaube (hood), crisp shut-lines (Spaltmaße), dual recessed louvers & wipers
  const hoodGeo = trackGeo(createSculptedHoodGeometry(spec.bodyStyle));
  const hoodMesh = new THREE.Mesh(hoodGeo, bodyPaintMat);
  hoodMesh.castShadow = castShadow;
  hoodMesh.receiveShadow = true;
  chassis.add(hoodMesh);

  // Side hood panel shut-lines (Spaltmaße) & front nose seam
  const sideSeamGeo = trackGeo(new THREE.BoxGeometry(0.016, 0.012, 1.24));
  for (const side of [-1, 1]) {
    const seam = new THREE.Mesh(sideSeamGeo, seamMat);
    seam.position.set(side * 0.64, 0.77, 1.44);
    seam.rotation.x = 0.145;
    seam.rotation.y = side * -0.065;
    chassis.add(seam);
  }
  const frontSeamGeo = trackGeo(new THREE.BoxGeometry(1.16, 0.012, 0.018));
  const frontSeam = new THREE.Mesh(frontSeamGeo, seamMat);
  frontSeam.position.set(0, 0.665, 2.02);
  frontSeam.rotation.x = 0.20;
  chassis.add(frontSeam);

  // Dual recessed hood air intakes / louvers sitting flush along the curved hood crown
  const intakeRecessGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.014, 0.42));
  const louverSlatGeo = trackGeo(new THREE.BoxGeometry(0.21, 0.014, 0.045));
  for (const side of [-1, 1]) {
    const ventGroup = new THREE.Group();
    ventGroup.position.set(side * 0.28, 0.806, 1.34);
    ventGroup.rotation.x = 0.148;
    ventGroup.rotation.z = side * -0.025;

    const pocket = new THREE.Mesh(intakeRecessGeo, seamMat);
    ventGroup.add(pocket);

    for (const lz of [-0.12, 0.0, 0.12]) {
      const slat = new THREE.Mesh(louverSlatGeo, carbonTrimMat);
      slat.position.set(0, 0.008, lz);
      slat.rotation.x = -0.18;
      ventGroup.add(slat);
    }
    chassis.add(ventGroup);
  }

  // Windshield cowl scuttle & resting wiper arms/blades visible from HAUBE camera
  const cowlGeo = trackGeo(new THREE.BoxGeometry(1.36, 0.045, 0.16));
  const cowl = new THREE.Mesh(cowlGeo, seamMat);
  cowl.position.set(0, 0.83, 0.77);
  chassis.add(cowl);

  const wiperArmGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.018, 0.024));
  for (const [wx, rotY] of [
    [-0.22, -0.06],
    [0.24, -0.10],
  ] as const) {
    const wiper = new THREE.Mesh(wiperArmGeo, carbonTrimMat);
    wiper.position.set(wx, 0.86, 0.79);
    wiper.rotation.y = rotY;
    chassis.add(wiper);
  }

  // 3. Flush sculpted roof panel & muscular rear/front wheel-arch haunches
  const roofGeo = trackGeo(new THREE.BoxGeometry(1.18, 0.04, 0.76));
  const roofMesh = new THREE.Mesh(roofGeo, carbonTrimMat);
  roofMesh.position.set(0, 1.245, -0.22);
  chassis.add(roofMesh);

  const fenderGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.34, 1.05));
  const wheelWellGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.44, 0.86));
  const frontFenderZ = spec.wheelbaseM * (1 - spec.frontWeightBias);
  const rearFenderZ = -spec.wheelbaseM * spec.frontWeightBias;
  for (const side of [-1, 1]) {
    const fArch = new THREE.Mesh(fenderGeo, bodyPaintMat);
    fArch.position.set(side * 0.92, 0.52, frontFenderZ);
    chassis.add(fArch);

    const rArch = new THREE.Mesh(fenderGeo, bodyPaintMat);
    rArch.position.set(side * 0.94, 0.54, rearFenderZ);
    chassis.add(rArch);

    const fWell = new THREE.Mesh(wheelWellGeo, wheelWellMat);
    fWell.position.set(side * 0.72, 0.40, frontFenderZ);
    chassis.add(fWell);

    const rWell = new THREE.Mesh(wheelWellGeo, wheelWellMat);
    rWell.position.set(side * 0.72, 0.40, rearFenderZ);
    chassis.add(rWell);
  }

  // 4. Front carbon aero splitter & lower intake grille
  const splitterGeo = trackGeo(new THREE.BoxGeometry(1.94, 0.07, 0.52));
  const splitterMesh = new THREE.Mesh(splitterGeo, carbonTrimMat);
  splitterMesh.position.set(0, 0.19, 2.08);
  chassis.add(splitterMesh);

  const grilleGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.24, 0.08));
  const grilleMesh = new THREE.Mesh(grilleGeo, carbonTrimMat);
  grilleMesh.position.set(0, 0.38, 2.26);
  chassis.add(grilleMesh);

  // 5. Side aerodynamic skirts & sculpted side intake scoops
  const skirtGeo = trackGeo(new THREE.BoxGeometry(1.98, 0.11, 2.32));
  const skirtMesh = new THREE.Mesh(skirtGeo, carbonTrimMat);
  skirtMesh.position.set(0, 0.21, 0.0);
  chassis.add(skirtMesh);

  const sideScoopGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.26, 0.52));
  for (const side of [-1, 1]) {
    const scoop = new THREE.Mesh(sideScoopGeo, seamMat);
    scoop.position.set(side * 0.96, 0.56, -0.45);
    chassis.add(scoop);
  }

  // 6. Rear diffuser + vertical aero fins + twin exhaust pipes + backfire cones
  const diffuserGeo = trackGeo(new THREE.BoxGeometry(1.76, 0.22, 0.36));
  const diffuserMesh = new THREE.Mesh(diffuserGeo, carbonTrimMat);
  diffuserMesh.position.set(0, 0.26, -2.14);
  chassis.add(diffuserMesh);

  const diffFinGeo = trackGeo(new THREE.BoxGeometry(0.035, 0.19, 0.28));
  for (const fx of [-0.62, -0.22, 0.22, 0.62]) {
    const fin = new THREE.Mesh(diffFinGeo, seamMat);
    fin.position.set(fx, 0.24, -2.26);
    chassis.add(fin);
  }

  const exhaustGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.065, 0.26, 12));
  exhaustGeo.rotateX(Math.PI / 2);
  const flameGeo = trackGeo(new THREE.ConeGeometry(0.055, 0.32, 8));
  flameGeo.rotateX(-Math.PI / 2);
  for (const side of [-0.46, 0.46]) {
    const ex = new THREE.Mesh(exhaustGeo, chromeMat);
    ex.position.set(side, 0.26, -2.28);
    chassis.add(ex);

    const flame = new THREE.Mesh(flameGeo, backfireMat);
    flame.position.set(side, 0.26, -2.46);
    chassis.add(flame);
  }

  // 7. Rear aero spoiler / GT wing tailored per bodyStyle
  const wingHeight = spec.bodyStyle === 'gt' ? 1.15 : spec.bodyStyle === 'drift' ? 1.12 : 0.99;
  const wingWidth = spec.bodyStyle === 'supercar' ? 1.74 : 1.88;
  const wingBladeGeo = trackGeo(new THREE.BoxGeometry(wingWidth, 0.055, 0.32));
  const wingBlade = new THREE.Mesh(wingBladeGeo, carbonTrimMat);
  wingBlade.position.set(0, wingHeight, -2.06);
  wingBlade.rotation.x = -0.10;
  wingBlade.castShadow = castShadow;
  chassis.add(wingBlade);

  const wingPylonGeo = trackGeo(new THREE.BoxGeometry(0.06, wingHeight - 0.76, 0.22));
  const wingEndplateGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.24, 0.38));
  for (const side of [-1, 1]) {
    const pylon = new THREE.Mesh(wingPylonGeo, carbonTrimMat);
    pylon.position.set(side * 0.46, (wingHeight + 0.76) * 0.5, -2.02);
    chassis.add(pylon);

    const endplate = new THREE.Mesh(wingEndplateGeo, bodyPaintMat);
    endplate.position.set(side * (wingWidth * 0.5), wingHeight, -2.06);
    chassis.add(endplate);
  }

  // 8. Side mirrors
  const mirrorGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.10, 0.16));
  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(mirrorGeo, bodyPaintMat);
    mirror.position.set(side * 0.92, 0.92, 0.46);
    chassis.add(mirror);
  }

  // 9. Emissive LED headlights & wide rear brake light bar
  const headGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.11, 0.14));
  for (const side of [-0.66, 0.66]) {
    const hl = new THREE.Mesh(headGeo, headlightMat);
    hl.position.set(side, 0.58, 2.15);
    hl.rotation.y = side > 0 ? 0.22 : -0.22;
    chassis.add(hl);
  }

  const tailRecessGeo = trackGeo(new THREE.BoxGeometry(1.76, 0.22, 0.06));
  const tailRecess = new THREE.Mesh(tailRecessGeo, carbonTrimMat);
  tailRecess.position.set(0, 0.64, -2.23);
  chassis.add(tailRecess);

  const tailBarGeo = trackGeo(new THREE.BoxGeometry(1.66, 0.09, 0.08));
  const tailBar = new THREE.Mesh(tailBarGeo, brakeLightMat);
  tailBar.position.set(0, 0.66, -2.25);
  chassis.add(tailBar);

  // White reverse light lamps flanking the rear tail recess
  const revGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.055, 0.08));
  for (const side of [-0.62, 0.62]) {
    const revLamp = new THREE.Mesh(revGeo, reverseLightMat);
    revLamp.position.set(side, 0.57, -2.25);
    chassis.add(revLamp);
  }

  // 10. Four articulated wheels (Tire + Multi-spoke Alloy Rim + Brake Rotor + Caliper)
  const wheelR = spec.wheelRadiusM;
  const wheelW = 0.29;
  const tireGeo = trackGeo(new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 22));
  tireGeo.rotateZ(Math.PI / 2);

  const rimGeo = trackGeo(new THREE.CylinderGeometry(wheelR * 0.66, wheelR * 0.66, wheelW + 0.012, 16));
  rimGeo.rotateZ(Math.PI / 2);

  const spokeGeo = trackGeo(new THREE.BoxGeometry(wheelW + 0.022, wheelR * 1.18, 0.055));
  const rotorGeo = trackGeo(new THREE.CylinderGeometry(wheelR * 0.52, wheelR * 0.52, 0.05, 14));
  rotorGeo.rotateZ(Math.PI / 2);
  const caliperGeo = trackGeo(new THREE.BoxGeometry(0.09, 0.18, 0.13));

  const halfTrack = spec.trackWidthM * 0.5;
  const frontZ = spec.wheelbaseM * (1 - spec.frontWeightBias);
  const rearZ = -spec.wheelbaseM * spec.frontWeightBias;

  // Positions: FL (+X, +Z), FR (-X, +Z), RL (+X, -Z), RR (-X, -Z)
  // Remember in Three.js right-handed space facing +Z: +X is car's LEFT, -X is car's RIGHT
  const wheelCoords: Array<[number, number, boolean]> = [
    [halfTrack, frontZ, true],
    [-halfTrack, frontZ, true],
    [halfTrack, rearZ, false],
    [-halfTrack, rearZ, false],
  ];

  const frontWheelPivots: THREE.Group[] = [];
  const wheelSpinGroups: THREE.Group[] = [];
  const wheelBlurRigs: WheelBlurRig[] = [];

  for (let i = 0; i < 4; i++) {
    const [wx, wz, isFront] = wheelCoords[i];
    const pivot = new THREE.Group();
    pivot.position.set(wx, wheelR, wz);
    pivot.userData.baseY = wheelR;
    root.add(pivot);

    // Non-spinning brake caliper attached to hub pivot
    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(wx > 0 ? -0.04 : 0.04, 0.04, isFront ? -0.14 : 0.14);
    pivot.add(caliper);

    const spinGroup = new THREE.Group();
    pivot.add(spinGroup);

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = castShadow;
    spinGroup.add(tire);

    const rim = new THREE.Mesh(rimGeo, rimMat);
    spinGroup.add(rim);

    // 5-spoke star pattern using 3 crossed bars
    const spokeMeshes: THREE.Mesh[] = [];
    for (let s = 0; s < 3; s++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.rotation.x = (s * Math.PI) / 3;
      spinGroup.add(spoke);
      spokeMeshes.push(spoke);
    }

    const rotor = new THREE.Mesh(rotorGeo, rotorMat);
    rotor.position.set(wx > 0 ? -0.06 : 0.06, 0, 0);
    spinGroup.add(rotor);

    const wb = attachWheelBlurDisc({
      parentAxle: pivot,
      wheelIndex: i,
      isLeftSide: wx > 0,
      rimRadius: wheelR * 0.68,
      tireRadius: wheelR,
      outerFaceX: wx > 0 ? 0.145 : -0.145,
      rimColor: rimMat.color.clone(),
      rimMetalness: rimMat.metalness,
      rimRoughness: rimMat.roughness,
      spokeMeshes,
      isPlayerInitially: true,
    });
    if (wb) wheelBlurRigs.push(wb);

    if (isFront) frontWheelPivots.push(pivot);
    wheelSpinGroups.push(spinGroup);
  }

  // 11. Grounded sculpted contact shadow disc (zero floating!)
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(2.60, 5.10));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: contactShadowMap,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.position.set(0, 0.014, 0);
  shadowDisc.renderOrder = 2;
  root.add(shadowDisc);

  const damageCtrl = createChassisDeformationController(chassis, [bodyMesh, hoodMesh]);

  return {
    root,
    chassis,
    frontWheelPivots: [frontWheelPivots[0], frontWheelPivots[1]],
    wheelSpinGroups: [
      wheelSpinGroups[0],
      wheelSpinGroups[1],
      wheelSpinGroups[2],
      wheelSpinGroups[3],
    ],
    wheelBlurRigs,
    brakeLightMat,
    brakeLightMats: [brakeLightMat],
    reverseLightMat,
    rotorMat,
    rotorMats: [rotorMat],
    backfireMat,
    contactShadowMat: shadowMat,
    isGlb: false,
    deformAtLocalPoint: damageCtrl.deformAtLocalPoint,
    resetDamage: damageCtrl.resetDamage,
    dispose: () => {
      wheelBlurRigs.forEach((wb) => wb.dispose());
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

export interface InterpolatedCarPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

/**
 * Applies live physics state (position, heading, road slope, sprung chassis pitch/roll/heave,
 * front wheel steering, rolling wheel spin, brake lights, and exhaust backfire) to the 3D rig.
 * When `interpPose` is provided, uses the fixed-timestep interpolated world position & quaternion.
 */
const _rotorCoolColor = new THREE.Color(0x6e1000);
const _rotorHotColor = new THREE.Color(0xff4a08);
const _rotorWorkColor = new THREE.Color();

export function syncCarRigToPhysics(
  rig: ProceduralCarRig,
  state: VehicleState,
  interpPose?: InterpolatedCarPose,
  dt = 1 / 60,
  freezeWheels = false,
): void {
  if (interpPose) {
    rig.root.position.copy(interpPose.position);
    rig.root.quaternion.copy(interpPose.quaternion);
  } else {
    rig.root.position.set(state.x, state.y, state.z);
    rig.root.rotation.order = 'YXZ';
    rig.root.rotation.y = state.heading;
    rig.root.rotation.x = state.roadPitchRad;
    rig.root.rotation.z = state.roadRollRad;
  }

  // Visible sprung chassis weight transfer (brake dive, throttle squat, cornering roll, aero compression)
  const visualPitch = THREE.MathUtils.clamp(state.bodyPitchRad * 0.92, -0.028, 0.042);
  const visualRoll = THREE.MathUtils.clamp(state.bodyRollRad * 0.88, -0.045, 0.045);
  rig.chassis.position.y =
    -Math.min(0.032, Math.max(0, state.chassisCompressionM)) - Math.abs(visualPitch) * 0.14;
  rig.chassis.rotation.x = visualPitch;
  rig.chassis.rotation.z = visualRoll;

  // True visual Ackermann steering geometry (inside front wheel turns sharper than outside wheel)
  // Remember: steerAngleRad > 0 is right turn -> negative Y rotation in Three.js
  // FL is index 0 (+X, car's left), FR is index 1 (-X, car's right)
  if (rig.frontWheelPivots.length >= 2) {
    const absSteer = Math.abs(state.steerAngleRad);
    if (absSteer > 0.005) {
      const R = state.spec.wheelbaseM / Math.tan(absSteer);
      const halfT = state.spec.trackWidthM * 0.5;
      const innerAngle = Math.atan(state.spec.wheelbaseM / Math.max(1.2, R - halfT));
      const outerAngle = Math.atan(state.spec.wheelbaseM / (R + halfT));
      if (state.steerAngleRad > 0) {
        // Turning RIGHT: FR is inside wheel, FL is outside wheel
        rig.frontWheelPivots[0].rotation.y = -outerAngle;
        rig.frontWheelPivots[1].rotation.y = -innerAngle;
      } else {
        // Turning LEFT: FL is inside wheel, FR is outside wheel
        rig.frontWheelPivots[0].rotation.y = innerAngle;
        rig.frontWheelPivots[1].rotation.y = outerAngle;
      }
    } else {
      rig.frontWheelPivots[0].rotation.y = -state.steerAngleRad;
      rig.frontWheelPivots[1].rotation.y = -state.steerAngleRad;
    }
  }

  // Wheel suspension compression (procedural hubs only so GLB wheels never shift out of arches) & spin
  for (let i = 0; i < rig.wheelSpinGroups.length; i++) {
    const spinGroup = rig.wheelSpinGroups[i];
    if (!rig.isGlb && i < 4) {
      const comp = Math.max(-0.05, Math.min(0.05, state.wheels[i].suspensionCompression));
      const parent = spinGroup.parent;
      if (parent && typeof parent.userData.baseY === 'number') {
        parent.position.y = parent.userData.baseY + comp * 0.45;
      }
    }
    spinGroup.rotation.x = i < 4 && state.wheels[i] ? state.wheels[i].spinAngleRad : state.wheelSpinRad;
  }

  // GT7 Radial Wheel Motion Blur crossfade (coupled to actual per-wheel speed so lockups sharpen immediately!)
  if (rig.wheelBlurRigs && rig.wheelBlurRigs.length > 0) {
    updateWheelBlur(rig.wheelBlurRigs, state, freezeWheels ? 0 : dt, freezeWheels);
  }

  // Proportional steering wheel rotation (driver facing +Z: +rotation.z rotates wheel top right/clockwise)
  if (rig.steeringWheelPivot) {
    const steerNorm = THREE.MathUtils.clamp(
      state.steerAngleRad / Math.max(0.01, state.spec.maxSteerAngleRad),
      -1,
      1,
    );
    rig.steeringWheelPivot.rotation.z = steerNorm * (rig.steeringWheelMaxRad ?? 2.15);
  }

  // Dynamic HDR brake lights, reverse lamps & glowing carbon-ceramic brake rotors
  const braking = state.brakeApplied > 0.08;
  for (const blMat of rig.brakeLightMats) {
    const baseEmissive = typeof blMat.userData.baseEmissive === 'number' ? blMat.userData.baseEmissive : 1.38;
    blMat.emissiveIntensity = braking ? 4.6 : baseEmissive;
  }
  if (rig.reverseLightMat) {
    rig.reverseLightMat.emissiveIntensity = state.gear === -1 ? 2.6 : 0.05;
  }
  const heat = Math.max(0, Math.min(1, state.brakeTemp));
  _rotorWorkColor.copy(_rotorCoolColor).lerp(_rotorHotColor, heat);
  const rotorIntensity = heat * heat * 3.2;
  if (rig.rotorMats && rig.rotorMats.length > 0) {
    for (let i = 0; i < rig.rotorMats.length; i++) {
      const rm = rig.rotorMats[i];
      rm.emissive.copy(_rotorWorkColor);
      rm.emissiveIntensity = rotorIntensity;
    }
  } else if (rig.rotorMat) {
    rig.rotorMat.emissive.copy(_rotorWorkColor);
    rig.rotorMat.emissiveIntensity = rotorIntensity;
  }
  const flameActive = state.backfirePulse > 0.18 && state.spec.modelKey !== 'porsche';
  if (rig.backfireGroup) {
    rig.backfireGroup.visible = flameActive;
    if (flameActive) {
      const flick = 0.72 + Math.abs(Math.sin(state.wheelSpinRad * 19 + state.backfirePulse * 27)) * 0.65;
      rig.backfireGroup.scale.set(
        0.85 + state.backfirePulse * 0.25,
        0.85 + state.backfirePulse * 0.25,
        flick * (0.65 + state.backfirePulse * 0.65),
      );
    }
  }
  if (rig.backfireMat) {
    rig.backfireMat.opacity = flameActive ? Math.min(1, state.backfirePulse * 0.95) : 0;
  }
  if (rig.backfireCoreMat) {
    rig.backfireCoreMat.opacity = flameActive ? Math.min(1, state.backfirePulse * 0.9) : 0;
  }
  if (rig.backfireLight) {
    rig.backfireLight.intensity = flameActive && state.isPlayer ? state.backfirePulse * 8.5 : 0;
  }
}
