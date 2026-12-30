import * as THREE from 'three';
import {
  CURB_WIDTH,
  RaceTrack,
  RUNOFF_HALF_WIDTH,
  TRACK_HALF_WIDTH,
  TrackProjection,
  TrackTheme,
} from '../sim/track';
import { ProceduralTextureSet } from './textures';
import { TimeOfDayMode } from './skyShader';

export interface TrackNightLightAnchor {
  x: number;
  y: number;
  z: number;
  color: number;
  dist: number;
  nightInt: number;
  goldInt: number;
}

export interface TrackWorldBundle {
  group: THREE.Group;
  getNightLightAnchors: () => ReadonlyArray<TrackNightLightAnchor>;
  setTimeOfDay: (mode: TimeOfDayMode) => void;
  dispose: () => void;
}

function createTrackBannerTexture(bannerTitle: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 192);
  grad.addColorStop(0.0, '#10141d');
  grad.addColorStop(0.5, '#19202e');
  grad.addColorStop(1.0, '#0d1118');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 192);
  ctx.fillStyle = '#c81e2d';
  ctx.fillRect(0, 0, 1024, 14);
  ctx.fillRect(0, 178, 1024, 14);
  ctx.fillStyle = '#f2b705';
  ctx.fillRect(0, 14, 1024, 5);
  ctx.fillRect(0, 173, 1024, 4);
  ctx.fillStyle = 'rgba(200,30,45,0.22)';
  for (let k = 0; k < 3; k++) {
    const ox = 24 + k * 28;
    ctx.beginPath();
    ctx.moveTo(ox, 20);
    ctx.lineTo(ox + 16, 20);
    ctx.lineTo(ox - 10, 172);
    ctx.lineTo(ox - 26, 172);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#f5f8fc';
  ctx.font = 'italic 700 46px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`APEX HORIZON  //  ${bannerTitle}`, 512, 98);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Soft C-infinity ridged-multifractal Alpine heightfield for broad majestic mountain massifs
 * without spiky needle triangles. Strictly matches trackProj.groundY inside RUNOFF_HALF_WIDTH.
 */
function smoothRidge(v: number): number {
  return 1.0 - Math.sqrt(v * v + 0.09);
}

function ridgedNoise(x: number, z: number): number {
  const n1 = smoothRidge(Math.sin(x * 0.009 + Math.cos(z * 0.008) * 1.2));
  const n2 = smoothRidge(Math.sin(x * 0.019 - z * 0.016 + 1.1));
  const n3 = smoothRidge(Math.cos(x * 0.036 + z * 0.032 - 0.7));
  return Math.max(0, Math.min(1, n1 * 0.54 + n2 * 0.30 + n3 * 0.16));
}

function getVisualTerrainHeight(
  x: number,
  z: number,
  trackProj: TrackProjection,
  centerX: number,
  centerZ: number,
  theme: TrackTheme,
): number {
  const distFromTrack = Math.abs(trackProj.lateralOffset);
  if (distFromTrack <= RUNOFF_HALF_WIDTH) {
    return trackProj.groundY;
  }
  const blend = Math.min(1, (distFromTrack - RUNOFF_HALF_WIDTH) / 36);
  const smoothBlend = blend * blend * (3 - 2 * blend);

  // Broad amphitheater distance from circuit center
  const cx = x - centerX;
  const cz = z - centerZ;
  const radial = Math.hypot(cx, cz);
  const angle = Math.atan2(cz, cx);

  const foothills =
    Math.sin(x * 0.015) * Math.cos(z * 0.017) * (theme === 'parkland' ? 6.5 : 9.5) +
    Math.sin(x * 0.036 + 0.8) * Math.cos(z * 0.033) * (theme === 'parkland' ? 2.8 : 4.2);

  // Broad mountain/mesa ring rising outside track footprint
  const mountainRing = Math.max(0, radial - 185);
  const azMask = 0.78 + 0.34 * Math.sin(angle * 3.0 + 0.6) + 0.16 * Math.cos(angle * 6.0 - 0.4);
  const ridge = ridgedNoise(x, z);
  let peaks = Math.pow(mountainRing / 175, 1.18) * (28 + 82 * ridge) * azMask;

  if (theme === 'parkland') {
    peaks *= 0.45;
  } else if (theme === 'canyon') {
    // Terraced sandstone mesas with soft horizontal strata ledges
    const mesaRaw = peaks * 0.92;
    const step = 13.0;
    const terrace = Math.floor(mesaRaw / step) * step;
    const frac = (mesaRaw - terrace) / step;
    const softStep = frac * frac * (3 - 2 * frac);
    peaks = terrace + softStep * step * 0.65 + mesaRaw * 0.25;
  }

  // Keep a flat staging pad right behind Pit Building (-X) & Grandstand (+X) along main straight
  let buildingFlatten = 1.0;
  if (z > -22 && z < 56 && x > -46 && x < 44) {
    const bx = Math.max(0, Math.abs(x) - 34) / 12;
    const bz = Math.max(0, Math.abs(z - 17) - 30) / 12;
    buildingFlatten = Math.min(1, Math.hypot(bx, bz));
  }

  const targetY = trackProj.sample.y - 0.35 + (foothills + peaks) * buildingFlatten;
  return trackProj.groundY * (1 - smoothBlend) + targetY * smoothBlend;
}

/**
 * Builds a closed ribbon BufferGeometry along the track centerline between [innerOffset, outerOffset].
 */
function buildTrackRibbonGeometry(
  track: RaceTrack,
  leftOffset: number,
  rightOffset: number,
  yOffset: number,
  vRepeatPerMeter: number,
): THREE.BufferGeometry {
  const n = track.sampleCount;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const normals = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = track.samples[i % n];
    const dist = i === n ? track.totalLength : s.distance;

    const lx = s.x + s.rx * leftOffset;
    const ly = s.y + yOffset;
    const lz = s.z + s.rz * leftOffset;

    const rx = s.x + s.rx * rightOffset;
    const ry = s.y + yOffset;
    const rz = s.z + s.rz * rightOffset;

    const vBase = i * 2;
    positions[vBase * 3] = lx;
    positions[vBase * 3 + 1] = ly;
    positions[vBase * 3 + 2] = lz;

    positions[(vBase + 1) * 3] = rx;
    positions[(vBase + 1) * 3 + 1] = ry;
    positions[(vBase + 1) * 3 + 2] = rz;

    normals[vBase * 3 + 1] = 1;
    normals[(vBase + 1) * 3 + 1] = 1;

    const vCoord = dist * vRepeatPerMeter;
    uvs[vBase * 2] = 0;
    uvs[vBase * 2 + 1] = vCoord;
    uvs[(vBase + 1) * 2] = 1;
    uvs[(vBase + 1) * 2 + 1] = vCoord;

    if (i < n) {
      const a = vBase;
      const b = vBase + 1;
      const c = vBase + 2;
      const d = vBase + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a darker rubbered-in ideal racing line ribbon shifting toward corner apexes.
 */
function buildIdealLineGeometry(track: RaceTrack, halfWidth: number, yOffset: number): THREE.BufferGeometry {
  const n = track.sampleCount;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = track.samples[i % n];
    const dist = i === n ? track.totalLength : s.distance;
    const apexOffset = Math.max(-4.3, Math.min(4.3, s.curvature * 195));

    const lx = s.x + s.rx * (apexOffset - halfWidth);
    const lz = s.z + s.rz * (apexOffset - halfWidth);
    const rx = s.x + s.rx * (apexOffset + halfWidth);
    const rz = s.z + s.rz * (apexOffset + halfWidth);

    const vBase = i * 2;
    positions[vBase * 3] = lx;
    positions[vBase * 3 + 1] = s.y + yOffset;
    positions[vBase * 3 + 2] = lz;
    positions[(vBase + 1) * 3] = rx;
    positions[(vBase + 1) * 3 + 1] = s.y + yOffset;
    positions[(vBase + 1) * 3 + 2] = rz;

    const vCoord = dist * 0.08;
    uvs[vBase * 2] = 0;
    uvs[vBase * 2 + 1] = vCoord;
    uvs[(vBase + 1) * 2] = 1;
    uvs[(vBase + 1) * 2 + 1] = vCoord;

    if (i < n) {
      const a = vBase;
      const b = vBase + 1;
      const c = vBase + 2;
      const d = vBase + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds continuous Armco safety barrier wall ribbon along a given lateral offset.
 */
function buildBarrierWallGeometry(
  track: RaceTrack,
  lateralOffset: number,
  height: number,
): THREE.BufferGeometry {
  const n = track.sampleCount;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = track.samples[i % n];
    const dist = i === n ? track.totalLength : s.distance;
    const bx = s.x + s.rx * lateralOffset;
    const bz = s.z + s.rz * lateralOffset;
    const by = s.y - 0.14;

    const base = i * 2;
    positions[base * 3] = bx;
    positions[base * 3 + 1] = by;
    positions[base * 3 + 2] = bz;

    positions[(base + 1) * 3] = bx;
    positions[(base + 1) * 3 + 1] = by + height;
    positions[(base + 1) * 3 + 2] = bz;

    uvs[base * 2] = dist * 0.18;
    uvs[base * 2 + 1] = 0;
    uvs[(base + 1) * 2] = dist * 0.18;
    uvs[(base + 1) * 2 + 1] = 1;

    if (i < n) {
      const a = base;
      const b = base + 1;
      const c = base + 2;
      const d = base + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds 3D beveled raised apex curbs (inner ramp -> ribbed flat crown -> outer bevel).
 */
function buildCurbsGeometry(track: RaceTrack): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const n = track.sampleCount;
  let vertCursor = 0;

  const addSideCurbs = (side: -1 | 1) => {
    const o0 = side * (TRACK_HALF_WIDTH - 0.08);
    const o1 = side * (TRACK_HALF_WIDTH + 0.16);
    const o2 = side * (TRACK_HALF_WIDTH + CURB_WIDTH - 0.18);
    const o3 = side * (TRACK_HALF_WIDTH + CURB_WIDTH + 0.08);
    const h0 = 0.032;
    const h1 = 0.095;
    const h2 = 0.095;
    const h3 = 0.015;
    const uVals = [0.0, 0.16, 0.84, 1.0];

    for (let i = 0; i < n; i++) {
      const s0 = track.samples[i];
      const s1 = track.samples[(i + 1) % n];
      const active = side === 1 ? s0.hasRightCurb : s0.hasLeftCurb;
      if (!active) continue;

      const v0 = s0.distance * 0.38;
      const v1 = (i === n - 1 ? track.totalLength : s1.distance) * 0.38;
      const offs = [o0, o1, o2, o3];
      const hs = [h0, h1, h2, h3];

      for (let k = 0; k < 4; k++) {
        positions.push(s0.x + s0.rx * offs[k], s0.y + hs[k], s0.z + s0.rz * offs[k]);
        uvs.push(uVals[k], v0);
      }
      for (let k = 0; k < 4; k++) {
        positions.push(s1.x + s1.rx * offs[k], s1.y + hs[k], s1.z + s1.rz * offs[k]);
        uvs.push(uVals[k], v1);
      }

      for (let k = 0; k < 3; k++) {
        const a = vertCursor + k;
        const b = vertCursor + k + 1;
        const c = vertCursor + 4 + k;
        const d = vertCursor + 4 + k + 1;
        // Match winding per side so both left and right curbs face strictly upward (+Y normals)
        if (side === 1) {
          indices.push(a, b, c, b, d, c);
        } else {
          indices.push(a, c, b, b, c, d);
        }
      }
      vertCursor += 8;
    }
  };

  addSideCurbs(-1);
  addSideCurbs(1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a multi-plane crossed alpha-cutout card star (base sitting at y=0) with explicit
 * front & back faces and unified upward-spherical normals so `side: THREE.FrontSide` never
 * flips normals along the center intersection seam.
 */
function createCrossedCardGeo(width: number, height: number, planes: number, yStagger = 0): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const hw = width * 0.5;

  const pushNorm = (nx: number, ny: number, nz: number) => {
    const inv = 1 / Math.hypot(nx, ny, nz);
    normals.push(nx * inv, ny * inv, nz * inv);
  };

  for (let p = 0; p < planes; p++) {
    const ang = (p * Math.PI) / planes;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const yOff = p % 2 === 1 ? yStagger : 0;

    // Emit both front and back faces explicitly with identical upward-biased normals
    for (let face = 0; face < 2; face++) {
      const base = positions.length / 3;

      // Bottom row: left, center spine, right
      positions.push(-hw * c, yOff, -hw * s);
      pushNorm(-c * 0.36, 0.86, -s * 0.36);
      uvs.push(0, 0);

      positions.push(0, yOff, 0);
      pushNorm(0, 1, 0);
      uvs.push(0.5, 0);

      positions.push(hw * c, yOff, hw * s);
      pushNorm(c * 0.36, 0.86, s * 0.36);
      uvs.push(1, 0);

      // Top row: left, center spine, right
      positions.push(-hw * c, height + yOff, -hw * s);
      pushNorm(-c * 0.30, 0.94, -s * 0.30);
      uvs.push(0, 1);

      positions.push(0, height + yOff, 0);
      pushNorm(0, 1, 0);
      uvs.push(0.5, 1);

      positions.push(hw * c, height + yOff, hw * s);
      pushNorm(c * 0.30, 0.94, s * 0.30);
      uvs.push(1, 1);

      if (face === 0) {
        indices.push(
          base + 0, base + 1, base + 3, base + 1, base + 4, base + 3,
          base + 1, base + 2, base + 4, base + 2, base + 5, base + 4,
        );
      } else {
        indices.push(
          base + 0, base + 3, base + 1, base + 1, base + 3, base + 4,
          base + 1, base + 4, base + 2, base + 2, base + 4, base + 5,
        );
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Generates an angular displaced granite boulder geometry for alpine embankments.
 */
function createAlpineRockGeo(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.65, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = 0.72 + 0.34 * Math.sin(x * 4.3 + y * 2.9) * Math.cos(z * 3.7 - y * 2.1);
    pos.setXYZ(i, x * n * 1.18, y * n * 0.72 + 0.14, z * n);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the entire Alpine GP 3D environment: dark anthracite PBR asphalt with rubbered racing line,
 * 3D beveled curbs, structured gravel, jagged snow-capped alpine peaks, multi-tier instanced conifers,
 * steel truss Start/Finish gantry, detailed recessed pit complex, steel-framed grandstand with spectators,
 * alpha wire-mesh catch fences, braking boards, marshal towers, guardrail posts, and tire stacks.
 */
export function buildTrackWorld(
  track: RaceTrack,
  textures: ProceduralTextureSet,
  enableShadows: boolean,
): TrackWorldBundle {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];
  const theme = track.config.theme;

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  let seed = theme === 'canyon' ? 9137 : theme === 'parkland' ? 6701 : 4201;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // --- BLOCK 2: THEMED TERRAIN, PBR ASPHALT, IDEAL LINE, CURBS & VEGETATION ---

  // 1. Dynamic Themed Terrain (1040m x 1040m, 128x128 segs for fast 60 FPS rendering)
  const terrainSize = 1040;
  const terrainSegs = 128;
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs));
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
  const centerX = (track.bounds.minX + track.bounds.maxX) * 0.5;
  const centerZ = (track.bounds.minZ + track.bounds.maxZ) * 0.5;
  const tDistFromTrack = new Float32Array(tPos.count);

  for (let i = 0; i < tPos.count; i++) {
    const wx = tPos.getX(i) + centerX;
    const wz = tPos.getZ(i) + centerZ;
    const proj = track.project(wx, wz);
    tDistFromTrack[i] = Math.abs(proj.lateralOffset);
    const wy = getVisualTerrainHeight(wx, wz, proj, centerX, centerZ, theme) - 0.14;
    tPos.setXYZ(i, wx, wy, wz);
  }

  // 1-pass 3x3 Laplacian smoothing strictly outside the track buffer to soften distant mountain ridges
  const rowStride = terrainSegs + 1;
  const origY = new Float32Array(tPos.count);
  for (let i = 0; i < tPos.count; i++) origY[i] = tPos.getY(i);
  for (let rz = 1; rz < terrainSegs; rz++) {
    for (let rx = 1; rx < terrainSegs; rx++) {
      const idx = rz * rowStride + rx;
      if (tDistFromTrack[idx] <= RUNOFF_HALF_WIDTH + 22) continue;
      let sum = origY[idx] * 2.0;
      let wSum = 2.0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          const w = dx === 0 || dz === 0 ? 1.0 : 0.65;
          sum += origY[(rz + dz) * rowStride + (rx + dx)] * w;
          wSum += w;
        }
      }
      tPos.setY(idx, sum / wSum);
    }
  }
  terrainGeo.computeVertexNormals();

  // Slope-, distance- & elevation-aware biome vertex colors per map theme
  const tNorm = terrainGeo.attributes.normal as THREE.BufferAttribute;
  const tColors = new Float32Array(tPos.count * 3);
  const earthShoulder = new THREE.Color(
    theme === 'canyon' ? '#b4875e' : theme === 'parkland' ? '#96886e' : '#847a66',
  );
  const meadowLow = new THREE.Color(
    theme === 'canyon' ? '#a8754c' : theme === 'parkland' ? '#607339' : '#56743c',
  );
  const meadowMid = new THREE.Color(
    theme === 'canyon' ? '#965d3b' : theme === 'parkland' ? '#768245' : '#647e45',
  );
  const rockDark = new THREE.Color(
    theme === 'canyon' ? '#6e3c28' : theme === 'parkland' ? '#696256' : '#47505c',
  );
  const rockLight = new THREE.Color(
    theme === 'canyon' ? '#b36b43' : theme === 'parkland' ? '#918774' : '#6e7785',
  );
  const snowCol = new THREE.Color(
    theme === 'canyon' ? '#d4a373' : theme === 'parkland' ? '#b5aa93' : '#eef4fb',
  );
  const tmpCol = new THREE.Color();

  for (let i = 0; i < tPos.count; i++) {
    const wy = tPos.getY(i);
    const wx = tPos.getX(i);
    const wz = tPos.getZ(i);
    const ny = Math.max(0, tNorm.getY(i));
    // Non-periodic multi-frequency organic variation (eliminates stripe/grid artifacts)
    const microVar =
      0.90 +
      0.20 *
        (0.5 +
          0.22 * Math.sin(wx * 0.017 + wz * 0.029) +
          0.16 * Math.sin(wx * -0.041 + wz * 0.019 + 1.7) +
          0.12 * Math.cos(wx * 0.063 - wz * 0.053 + 0.9));

    if (wy < 16) {
      tmpCol.copy(meadowLow).lerp(meadowMid, Math.max(0, wy / 16));
    } else if (wy < 30) {
      tmpCol.copy(meadowMid).lerp(rockDark, (wy - 16) / 14);
    } else if (wy < 48) {
      tmpCol.copy(rockDark).lerp(rockLight, (wy - 30) / 18);
    } else {
      tmpCol.copy(rockLight).lerp(snowCol, Math.min(1, (wy - 48) / 24));
    }

    // Subtle gravel/earth transition right behind the Armco guardrail
    const edgeDist = tDistFromTrack[i];
    if (edgeDist >= RUNOFF_HALF_WIDTH - 0.5 && edgeDist <= RUNOFF_HALF_WIDTH + 5.5) {
      const shoulderMix = 1 - Math.max(0, (edgeDist - RUNOFF_HALF_WIDTH) / 5.5);
      tmpCol.lerp(earthShoulder, Math.min(1, shoulderMix) * 0.72);
    }

    // Steep cliff faces sharply expose dark fractured slate/granite walls
    if (ny < 0.80 && wy > 8) {
      const rockMix = Math.min(1, (0.80 - ny) / 0.22);
      tmpCol.lerp(rockDark, rockMix * 0.92);
    }
    // Snow settles cleanly on upper ridges and couloirs above 42m
    if (wy > 42 && ny > 0.56) {
      const snowMix = Math.min(1, ((wy - 42) / 24) * ((ny - 0.56) / 0.28));
      tmpCol.lerp(snowCol, snowMix);
    }

    tmpCol.multiplyScalar(microVar);
    tColors[i * 3] = tmpCol.r;
    tColors[i * 3 + 1] = tmpCol.g;
    tColors[i * 3 + 2] = tmpCol.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(tColors, 3));

  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.grassMap,
      normalMap: textures.terrainNormal,
      normalScale: new THREE.Vector2(0.36, 0.36),
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
    }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = enableShadows;
  group.add(terrainMesh);

  // 2. Structured Natural Gravel Runoff Shoulders
  const gravelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.gravelMap,
      normalMap: textures.gravelNormal,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughness: 0.96,
      metalness: 0.0,
      side: THREE.DoubleSide,
    }),
  );
  const leftRunoff = new THREE.Mesh(
    trackGeo(buildTrackRibbonGeometry(track, -RUNOFF_HALF_WIDTH, -TRACK_HALF_WIDTH + 0.15, -0.02, 0.16)),
    gravelMat,
  );
  const rightRunoff = new THREE.Mesh(
    trackGeo(buildTrackRibbonGeometry(track, TRACK_HALF_WIDTH - 0.15, RUNOFF_HALF_WIDTH, -0.02, 0.16)),
    gravelMat,
  );
  leftRunoff.receiveShadow = enableShadows;
  rightRunoff.receiveShadow = enableShadows;
  group.add(leftRunoff, rightRunoff);

  // 3. Dark Anthracite Fine-Grain PBR Asphalt Racing Surface
  const asphaltGeo = trackGeo(
    buildTrackRibbonGeometry(track, -TRACK_HALF_WIDTH, TRACK_HALF_WIDTH, 0.03, 0.24),
  );
  const asphaltMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.asphaltMap,
      normalMap: textures.asphaltNormal,
      normalScale: new THREE.Vector2(0.36, 0.36),
      roughnessMap: textures.asphaltRoughness,
      roughness: 1.0, // Driven by asphaltRoughness map (~0.34 rubber sheen .. ~0.92 aggregate)
      metalness: 0.06,
      envMapIntensity: 0.62,
      side: THREE.DoubleSide,
    }),
  );
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphaltMesh.receiveShadow = enableShadows;
  group.add(asphaltMesh);

  // 3b. Rubbered-In Slightly Glossier Ideal Racing Line Overlay
  const idealLineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0f1115,
      roughness: 0.42,
      metalness: 0.06,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const idealLineMesh = new THREE.Mesh(trackGeo(buildIdealLineGeometry(track, 1.55, 0.036)), idealLineMat);
  idealLineMesh.receiveShadow = enableShadows;
  group.add(idealLineMesh);

  // 4. 3D Beveled Weathered Red/White FIA Curbs
  const curbGeo = trackGeo(buildCurbsGeometry(track));
  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.curbMap,
      normalMap: textures.curbNormal,
      normalScale: new THREE.Vector2(0.46, 0.46),
      roughnessMap: textures.curbRoughness,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.72,
      side: THREE.FrontSide,
    }),
  );
  const curbMesh = new THREE.Mesh(curbGeo, curbMat);
  curbMesh.receiveShadow = enableShadows;
  curbMesh.castShadow = enableShadows;
  group.add(curbMesh);

  // 5. Checkered Start/Finish Line & Starting Grid Brackets with Launch Tire Marks
  const startSample = track.sampleAt(0);
  const startLineGeo = trackGeo(new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 1.92, 3.2));
  startLineGeo.rotateX(-Math.PI / 2);
  const startLineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.startGridMap,
      roughness: 0.68,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const startLineMesh = new THREE.Mesh(startLineGeo, startLineMat);
  startLineMesh.position.set(startSample.x, startSample.y + 0.048, startSample.z);
  startLineMesh.rotation.y = Math.atan2(startSample.tx, startSample.tz);
  startLineMesh.receiveShadow = enableShadows;
  group.add(startLineMesh);

  const gridLineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6ecf3,
      roughness: 0.65,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const launchSkidMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x0b0c0f,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const gridFrontBarGeo = trackGeo(new THREE.PlaneGeometry(2.5, 0.22));
  gridFrontBarGeo.rotateX(-Math.PI / 2);
  const gridSideBarGeo = trackGeo(new THREE.PlaneGeometry(0.18, 2.6));
  gridSideBarGeo.rotateX(-Math.PI / 2);
  const launchTrackGeo = trackGeo(new THREE.PlaneGeometry(0.32, 4.6));
  launchTrackGeo.rotateX(-Math.PI / 2);

  for (let slotIdx = 0; slotIdx < 4; slotIdx++) {
    const slot = track.getGridTransform(slotIdx);
    const box = new THREE.Group();
    box.position.set(slot.x, slot.y + 0.046, slot.z);
    box.rotation.y = slot.headingRad;

    const frontBar = new THREE.Mesh(gridFrontBarGeo, gridLineMat);
    frontBar.position.set(0, 0, 2.45);
    const leftBar = new THREE.Mesh(gridSideBarGeo, gridLineMat);
    leftBar.position.set(1.16, 0, 1.24);
    const rightBar = new THREE.Mesh(gridSideBarGeo, gridLineMat);
    rightBar.position.set(-1.16, 0, 1.24);
    box.add(frontBar, leftBar, rightBar);

    for (const tx of [-0.88, 0.88]) {
      const skid = new THREE.Mesh(launchTrackGeo, launchSkidMat);
      skid.position.set(tx, -0.002, 0.9);
      box.add(skid);
    }
    group.add(box);
  }

  // 6. Galvanized Corrugated Armco Guardrails + Instanced Steel Support Posts
  const barrierMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.barrierMap,
      normalMap: textures.barrierNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      metalness: 0.62,
      roughness: 0.42,
      side: THREE.DoubleSide,
    }),
  );
  const leftBarrier = new THREE.Mesh(
    trackGeo(buildBarrierWallGeometry(track, -RUNOFF_HALF_WIDTH, 1.06)),
    barrierMat,
  );
  const rightBarrier = new THREE.Mesh(
    trackGeo(buildBarrierWallGeometry(track, RUNOFF_HALF_WIDTH, 1.06)),
    barrierMat,
  );
  leftBarrier.castShadow = enableShadows;
  leftBarrier.receiveShadow = enableShadows;
  rightBarrier.castShadow = enableShadows;
  rightBarrier.receiveShadow = enableShadows;
  group.add(leftBarrier, rightBarrier);

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  // Instanced steel I-beam guardrail posts behind the barrier every ~6m
  const postStep = 2;
  const postCount = Math.floor(track.sampleCount / postStep) * 2;
  const guardPostGeo = trackGeo(new THREE.BoxGeometry(0.14, 1.15, 0.14));
  guardPostGeo.translate(0, 0.42, 0);
  const guardPostMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3a4352, metalness: 0.72, roughness: 0.45 }));
  const guardPostInst = new THREE.InstancedMesh(guardPostGeo, guardPostMat, postCount);
  guardPostInst.castShadow = enableShadows;
  let pIdx = 0;
  for (let i = 0; i < track.sampleCount; i += postStep) {
    const s = track.samples[i];
    const yaw = Math.atan2(s.tx, s.tz);
    for (const side of [-1, 1]) {
      if (pIdx >= postCount) break;
      const px = s.x + s.rx * side * (RUNOFF_HALF_WIDTH + 0.15);
      const pz = s.z + s.rz * side * (RUNOFF_HALF_WIDTH + 0.15);
      dummy.position.set(px, s.y - 0.12, pz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      guardPostInst.setMatrixAt(pIdx++, dummy.matrix);
    }
  }
  guardPostInst.instanceMatrix.needsUpdate = true;
  guardPostInst.computeBoundingSphere();
  group.add(guardPostInst);

  // --- BLOCK 3: STEEL TRUSS GANTRY, RECESSED PIT BUILDING, GRANDSTAND & MOTORSPORT DETAILS ---

  const steelDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e242e, metalness: 0.78, roughness: 0.36 }),
  );
  const steelGalvMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x768291, metalness: 0.80, roughness: 0.38 }),
  );
  const gantryRedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb81d2b, metalness: 0.28, roughness: 0.44 }),
  );
  const bannerTex = createTrackBannerTexture(track.config.bannerTitle, textures.gantryBannerMap.anisotropy || 4);
  ownedTextures.push(bannerTex);
  const gantryBannerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: bannerTex,
      emissive: 0xffffff,
      emissiveMap: bannerTex,
      emissiveIntensity: 0.0,
      roughness: 0.48,
      metalness: 0.12,
    }),
  );

  // 7. Detailed Steel Truss Start/Finish Gantry Bridge with Catwalk & 5 Hooded Start Lights
  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(startSample.x, startSample.y, startSample.z);
  gantryGroup.rotation.y = Math.atan2(startSample.tx, startSample.tz);

  const towerX = RUNOFF_HALF_WIDTH + 0.85;
  const spanWidth = (RUNOFF_HALF_WIDTH + 1.45) * 2;
  const legGeo = trackGeo(new THREE.BoxGeometry(0.24, 9.4, 0.24));
  const towerGirtGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.16, 1.42));
  const towerDiagGeo = trackGeo(new THREE.BoxGeometry(0.11, 2.35, 0.11));
  const concretePlinthGeo = trackGeo(new THREE.BoxGeometry(2.1, 1.15, 2.1));

  for (const side of [-1, 1]) {
    const tx = side * towerX;
    // Chamfered red/concrete crash base
    const plinth = new THREE.Mesh(concretePlinthGeo, gantryRedMat);
    plinth.position.set(tx, 0.56, 0);
    plinth.castShadow = enableShadows;
    plinth.receiveShadow = enableShadows;
    gantryGroup.add(plinth);

    // 4 steel tower corner legs
    for (const ox of [-0.6, 0.6]) {
      for (const oz of [-0.6, 0.6]) {
        const leg = new THREE.Mesh(legGeo, steelDarkMat);
        leg.position.set(tx + ox, 4.9, oz);
        leg.castShadow = enableShadows;
        gantryGroup.add(leg);
      }
    }
    // Horizontal girts & diagonal X-bracing tiers
    for (let y = 2.0; y <= 8.6; y += 2.2) {
      const girt = new THREE.Mesh(towerGirtGeo, steelDarkMat);
      girt.position.set(tx, y, 0);
      gantryGroup.add(girt);
    }
    for (let y = 2.0; y < 8.4; y += 2.2) {
      for (const oz of [-0.6, 0.6]) {
        const d1 = new THREE.Mesh(towerDiagGeo, steelDarkMat);
        d1.position.set(tx, y + 1.1, oz);
        d1.rotation.z = 0.52;
        gantryGroup.add(d1);
        const d2 = new THREE.Mesh(towerDiagGeo, steelDarkMat);
        d2.position.set(tx, y + 1.1, oz);
        d2.rotation.z = -0.52;
        gantryGroup.add(d2);
      }
    }
  }

  // Main overhead truss chords (top/bottom front & rear) + vertical posts + diagonal truss struts
  const chordGeo = trackGeo(new THREE.BoxGeometry(spanWidth, 0.28, 0.28));
  for (const cy of [6.45, 8.85]) {
    for (const cz of [-0.72, 0.72]) {
      const chord = new THREE.Mesh(chordGeo, steelDarkMat);
      chord.position.set(0, cy, cz);
      chord.castShadow = enableShadows;
      gantryGroup.add(chord);
    }
  }
  const trussVertGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.4, 0.18));
  const trussDiagGeo = trackGeo(new THREE.BoxGeometry(0.13, 3.25, 0.13));
  for (let x = -towerX + 1.5; x <= towerX - 1.4; x += 2.8) {
    for (const cz of [-0.72, 0.72]) {
      const vPost = new THREE.Mesh(trussVertGeo, steelDarkMat);
      vPost.position.set(x, 7.65, cz);
      vPost.castShadow = enableShadows;
      gantryGroup.add(vPost);
      if (x + 2.8 <= towerX - 1.0) {
        const diag = new THREE.Mesh(trussDiagGeo, steelDarkMat);
        diag.position.set(x + 1.4, 7.65, cz);
        diag.rotation.z = 0.72;
        gantryGroup.add(diag);
      }
    }
  }

  // Maintenance catwalk (`Wartungssteg`) on top of truss with handrails & stanchions
  const catwalkGeo = trackGeo(new THREE.BoxGeometry(spanWidth - 1.2, 0.12, 1.85));
  const catwalk = new THREE.Mesh(catwalkGeo, steelGalvMat);
  catwalk.position.set(0, 8.98, 0);
  catwalk.castShadow = enableShadows;
  gantryGroup.add(catwalk);

  const railGeo = trackGeo(new THREE.BoxGeometry(spanWidth - 1.2, 0.06, 0.06));
  const stanchionGeo = trackGeo(new THREE.BoxGeometry(0.06, 1.05, 0.06));
  for (const rz of [-0.90, 0.90]) {
    const topRail = new THREE.Mesh(railGeo, steelGalvMat);
    topRail.position.set(0, 10.0, rz);
    gantryGroup.add(topRail);
    const midRail = new THREE.Mesh(railGeo, steelGalvMat);
    midRail.position.set(0, 9.5, rz);
    gantryGroup.add(midRail);
    for (let sx = -towerX + 1.5; sx <= towerX - 1.5; sx += 3.0) {
      const st = new THREE.Mesh(stanchionGeo, steelGalvMat);
      st.position.set(sx, 9.5, rz);
      gantryGroup.add(st);
    }
  }

  // Cleanly framed double-sided gantry banner
  const bannerFrameGeo = trackGeo(new THREE.BoxGeometry(spanWidth - 6.0, 2.15, 0.16));
  const signGeo = trackGeo(new THREE.PlaneGeometry(spanWidth - 6.5, 1.9));
  for (const [zPos, rotY] of [
    [-0.84, Math.PI],
    [0.84, 0],
  ] as const) {
    const frame = new THREE.Mesh(bannerFrameGeo, steelDarkMat);
    frame.position.set(0, 7.65, zPos);
    frame.castShadow = enableShadows;
    gantryGroup.add(frame);

    const sign = new THREE.Mesh(signGeo, gantryBannerMat);
    sign.position.set(0, 7.65, zPos + (rotY === Math.PI ? -0.09 : 0.09));
    sign.rotation.y = rotY;
    gantryGroup.add(sign);
  }

  // 5 Deep Hooded Starting Signal Light Pods (smoked lens faceplate, standby red + glowing green + halo)
  const podHousingGeo = trackGeo(new THREE.BoxGeometry(0.62, 1.05, 0.54));
  const visorTopGeo = trackGeo(new THREE.BoxGeometry(0.66, 0.06, 0.34));
  const visorSideGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.98, 0.28));
  const podBackplateMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x090b10, roughness: 0.22, metalness: 0.3 }));
  const podMountGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.55, 0.14));
  const lampLensGeo = trackGeo(new THREE.CircleGeometry(0.16, 16));
  const lampGlowGeo = trackGeo(new THREE.CircleGeometry(0.28, 16));

  const dimRedLampMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2c090c,
      emissive: 0x3b080b,
      emissiveIntensity: 0.45,
      roughness: 0.18,
    }),
  );
  const brightGreenLampMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4eff8a,
      emissive: 0x1aff6b,
      emissiveIntensity: 3.2,
      roughness: 0.12,
    }),
  );
  const greenHaloMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0x22ff74,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  for (let l = -2; l <= 2; l++) {
    const px = l * 1.48;
    const mount = new THREE.Mesh(podMountGeo, steelDarkMat);
    mount.position.set(px, 6.32, -0.45);
    gantryGroup.add(mount);

    const housing = new THREE.Mesh(podHousingGeo, steelDarkMat);
    housing.position.set(px, 5.65, -0.45);
    housing.castShadow = enableShadows;
    gantryGroup.add(housing);

    const face = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.54, 0.96)), podBackplateMat);
    face.position.set(px, 5.65, -0.725);
    face.rotation.y = Math.PI;
    gantryGroup.add(face);

    const vTop = new THREE.Mesh(visorTopGeo, steelDarkMat);
    vTop.position.set(px, 6.16, -0.84);
    gantryGroup.add(vTop);
    for (const vs of [-0.31, 0.31]) {
      const vSide = new THREE.Mesh(visorSideGeo, steelDarkMat);
      vSide.position.set(px + vs, 5.68, -0.82);
      gantryGroup.add(vSide);
    }

    const redLamp = new THREE.Mesh(lampLensGeo, dimRedLampMat);
    redLamp.position.set(px, 5.88, -0.732);
    redLamp.rotation.y = Math.PI;
    gantryGroup.add(redLamp);

    const greenLamp = new THREE.Mesh(lampLensGeo, brightGreenLampMat);
    greenLamp.position.set(px, 5.42, -0.732);
    greenLamp.rotation.y = Math.PI;
    gantryGroup.add(greenLamp);

    const halo = new THREE.Mesh(lampGlowGeo, greenHaloMat);
    halo.position.set(px, 5.42, -0.738);
    halo.rotation.y = Math.PI;
    gantryGroup.add(halo);
  }
  group.add(gantryGroup);

  // Shared emissive lamp lens material (used by both trackside floodlight poles & Pit Building rooftop masts)
  const poleLampMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdbe5f4,
      emissive: 0xffe6bd,
      emissiveIntensity: 0.0,
      roughness: 0.18,
    }),
  );

  // 8. Architectural Pit Building Complex (`BOX 01`..`BOX 08` + VIP Gallery + Cantilevered `RACE CONTROL` Tower)
  const pitGroup = new THREE.Group();
  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.concreteMap,
      normalMap: textures.concreteNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: textures.concreteRoughness,
      roughness: 1.0,
      metalness: 0.04,
    }),
  );
  const facadeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.facadeMap,
      normalMap: textures.facadeNormal,
      normalScale: new THREE.Vector2(0.50, 0.50),
      roughnessMap: textures.facadeRoughness,
      roughness: 1.0,
      metalness: 0.62,
      envMapIntensity: 1.05,
    }),
  );
  const redCladdingMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0xb81826,
      normalMap: textures.facadeNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      metalness: 0.42,
      roughness: 0.28,
      clearcoat: 0.45,
      clearcoatRoughness: 0.18,
    }),
  );
  const garageInteriorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0d1016, roughness: 0.92, metalness: 0.08 }),
  );
  const rollerDoorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.rollerDoorMap,
      normalMap: textures.rollerDoorNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.44,
      metalness: 0.68,
    }),
  );
  const pitGlassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x081320,
      roughness: 0.04,
      metalness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.2,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    }),
  );
  const pitInteriorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.pitInteriorMap,
      emissive: 0xffffff,
      emissiveMap: textures.pitInteriorMap,
      emissiveIntensity: 0.35,
      roughness: 0.82,
    }),
  );
  const pitLightStripMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf4f8ff, emissive: 0xe6f0ff, emissiveIntensity: 2.2 }),
  );
  const pitSignMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.pitSignMap,
      emissive: 0xffffff,
      emissiveMap: textures.pitSignMap,
      emissiveIntensity: 0.10,
      roughness: 0.38,
      metalness: 0.18,
    }),
  );
  const raceControlBannerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.raceControlBannerMap,
      emissive: 0xffffff,
      emissiveMap: textures.raceControlBannerMap,
      emissiveIntensity: 0.12,
      roughness: 0.38,
      metalness: 0.22,
    }),
  );
  const monitorScreenMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x16384d, emissive: 0x38bdf8, emissiveIntensity: 0.85, roughness: 0.2 }),
  );
  const plinthDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3a404a, roughness: 0.88, metalness: 0.08 }),
  );

  // Main structural massing (`z = -9.5..39.5`, center `z = 15`, length `49m`)
  const pitBackCore = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(9.2, 4.1, 49.0)), concreteMat);
  pitBackCore.position.set(-29.8, 2.05, 15);
  pitBackCore.castShadow = enableShadows;
  pitBackCore.receiveShadow = enableShadows;
  pitGroup.add(pitBackCore);

  // Upper floor recessed shell behind VIP gallery
  const pitUpperBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.6, 3.9, 49.2)), facadeMat);
  pitUpperBack.position.set(-28.9, 6.0, 15);
  pitUpperBack.castShadow = enableShadows;
  pitUpperBack.receiveShadow = enableShadows;
  pitGroup.add(pitUpperBack);

  // Upper floor solid front spandrel bands (bottom sill wall & top lintel) framing the recessed window ribbon
  const upperBandBot = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 0.96, 49.2)), facadeMat);
  upperBandBot.position.set(-22.75, 4.55, 15);
  upperBandBot.castShadow = enableShadows;
  upperBandBot.receiveShadow = enableShadows;
  pitGroup.add(upperBandBot);

  const upperBandTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 0.72, 49.2)), facadeMat);
  upperBandTop.position.set(-22.75, 7.62, 15);
  upperBandTop.castShadow = enableShadows;
  pitGroup.add(upperBandTop);

  // Side end caps enclosing VIP gallery
  for (const ez of [-9.0, 39.0]) {
    const endCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 2.5, 1.2)), facadeMat);
    endCap.position.set(-22.75, 6.2, ez);
    pitGroup.add(endCap);
  }

  // Overhanging roof slab + dark shadow-reveal strip + sculptural red metallic cladding fascia + aluminum cap
  const pitRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(15.2, 0.65, 50.8)), steelDarkMat);
  pitRoof.position.set(-26.8, 8.15, 15);
  pitRoof.castShadow = enableShadows;
  pitRoof.receiveShadow = enableShadows;
  pitGroup.add(pitRoof);

  const shadowReveal = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.14, 50.6)), garageInteriorMat);
  shadowReveal.position.set(-19.35, 7.82, 15);
  pitGroup.add(shadowReveal);

  const pitRoofFascia = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.78, 51.0)), redCladdingMat);
  pitRoofFascia.position.set(-19.05, 8.32, 15);
  pitRoofFascia.castShadow = enableShadows;
  pitGroup.add(pitRoofFascia);

  const roofCoping = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.48, 0.08, 51.1)), steelGalvMat);
  roofCoping.position.set(-19.05, 8.74, 15);
  pitGroup.add(roofCoping);

  // Pit-lane canopy overhang (`Boxenmauer-Überhang`) + instanced cantilever brackets + gutters/downspouts
  const pitCanopy = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.8, 0.30, 49.0)), steelDarkMat);
  pitCanopy.position.set(-20.45, 4.02, 15);
  pitCanopy.castShadow = enableShadows;
  pitGroup.add(pitCanopy);

  const canopyEdge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.12, 49.0)), steelGalvMat);
  canopyEdge.position.set(-18.54, 4.10, 15);
  pitGroup.add(canopyEdge);

  const bracketGeo = trackGeo(new THREE.BoxGeometry(2.8, 0.16, 0.16));
  const bracketInst = new THREE.InstancedMesh(bracketGeo, steelGalvMat, 14);
  for (let i = 0; i < 14; i++) {
    dummy.position.set(-20.75, 3.80, -8.2 + i * 3.57);
    dummy.rotation.set(0, 0, -0.06);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    bracketInst.setMatrixAt(i, dummy.matrix);
  }
  bracketInst.instanceMatrix.needsUpdate = true;
  bracketInst.computeBoundingSphere();
  pitGroup.add(bracketInst);

  // Continuous roof gutter & 6 vertical rainwater downspouts
  const gutter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.16, 49.2)), steelGalvMat);
  gutter.position.set(-21.75, 7.82, 15);
  pitGroup.add(gutter);

  const downspoutGeo = trackGeo(new THREE.CylinderGeometry(0.065, 0.065, 7.9, 6));
  const downspoutInst = new THREE.InstancedMesh(downspoutGeo, steelDarkMat, 6);
  for (let i = 0; i < 6; i++) {
    dummy.position.set(-21.78, 3.95, -9.0 + i * 9.6);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    downspoutInst.setMatrixAt(i, dummy.matrix);
  }
  downspoutInst.instanceMatrix.needsUpdate = true;
  downspoutInst.computeBoundingSphere();
  pitGroup.add(downspoutInst);

  // Continuous `BOX 01` .. `BOX 08` header signboard across all 8 bays
  const pitHeaderSign = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(48.0, 0.92)), pitSignMat);
  pitHeaderSign.position.set(-18.55, 4.48, 15);
  pitHeaderSign.rotation.y = Math.PI / 2;
  pitGroup.add(pitHeaderSign);

  // Recessed VIP Gallery Interior (`1.8m` behind reflective glass) + Instanced Aluminum Mullions
  const vipInteriorWall = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(45.5, 2.35)), pitInteriorMat);
  vipInteriorWall.position.set(-23.58, 6.18, 15);
  vipInteriorWall.rotation.y = Math.PI / 2;
  pitGroup.add(vipInteriorWall);

  const vipCeiling = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.9, 0.12, 46.2)), garageInteriorMat);
  vipCeiling.position.set(-22.72, 7.30, 15);
  pitGroup.add(vipCeiling);

  const pitGlass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(46.0, 2.25)), pitGlassMat);
  pitGlass.position.set(-21.82, 6.18, 15);
  pitGlass.rotation.y = Math.PI / 2;
  pitGroup.add(pitGlass);

  // Aluminum window sill ledge + header bar + 18 instanced vertical mullions
  const sillLedge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.10, 46.4)), steelGalvMat);
  sillLedge.position.set(-21.72, 5.04, 15);
  pitGroup.add(sillLedge);

  const headBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.10, 46.4)), steelDarkMat);
  headBar.position.set(-21.78, 7.32, 15);
  pitGroup.add(headBar);

  const mullionGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.32, 0.11));
  const mullionInst = new THREE.InstancedMesh(mullionGeo, steelDarkMat, 18);
  for (let i = 0; i < 18; i++) {
    dummy.position.set(-21.76, 6.18, -7.8 + i * 2.68);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    mullionInst.setMatrixAt(i, dummy.matrix);
  }
  mullionInst.instanceMatrix.needsUpdate = true;
  mullionInst.computeBoundingSphere();
  pitGroup.add(mullionInst);

  // 8 Deeply Recessed Pit Garage Bays (`BOX 01`..`BOX 08`, 6.0m pitch from z = -6.0 .. +36.0)
  const bayCount = 8;
  const bayPitch = 6.0;
  const firstBayZ = -6.0;

  const bayPierGeo = trackGeo(new THREE.BoxGeometry(1.8, 4.0, 0.95));
  const bayPlinthGeo = trackGeo(new THREE.BoxGeometry(1.92, 0.42, 1.08));
  const pierInst = new THREE.InstancedMesh(bayPierGeo, concreteMat, bayCount + 1);
  const plinthInst = new THREE.InstancedMesh(bayPlinthGeo, plinthDarkMat, bayCount + 1);
  pierInst.castShadow = enableShadows;
  pierInst.receiveShadow = enableShadows;

  for (let b = 0; b <= bayCount; b++) {
    const pz = firstBayZ - bayPitch * 0.5 + b * bayPitch;
    dummy.position.set(-22.7, 2.0, pz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    pierInst.setMatrixAt(b, dummy.matrix);

    dummy.position.set(-22.7, 0.21, pz);
    dummy.updateMatrix();
    plinthInst.setMatrixAt(b, dummy.matrix);
  }
  pierInst.instanceMatrix.needsUpdate = true;
  plinthInst.instanceMatrix.needsUpdate = true;
  pierInst.computeBoundingSphere();
  plinthInst.computeBoundingSphere();
  pitGroup.add(pierInst, plinthInst);

  const shutterDrops = [0.30, 1.55, 0.35, 2.35, 0.30, 1.25, 0.35, 1.80];
  const rollerGeo = trackGeo(new THREE.PlaneGeometry(5.05, 1.0));
  const sealBarGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.10, 5.05));
  const bayRoomGeo = trackGeo(new THREE.BoxGeometry(3.4, 3.35, 5.05));
  const bayLampGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.08, 3.6));

  const ledLampCoords: Array<[number, number, number]> = [];
  const garageTireCoords: Array<[number, number, number]> = [];
  const cabinetCoords: Array<{ x: number; y: number; z: number; col: number }> = [];

  for (let b = 0; b < bayCount; b++) {
    const bz = firstBayZ + b * bayPitch;
    const room = new THREE.Mesh(bayRoomGeo, garageInteriorMat);
    room.position.set(-23.9, 1.68, bz);
    pitGroup.add(room);

    // Structured corrugated roller door shutter + bottom rubber seal bar
    const drop = shutterDrops[b];
    const roller = new THREE.Mesh(rollerGeo, rollerDoorMat);
    roller.position.set(-22.12, 3.32 - drop * 0.5, bz);
    roller.scale.y = drop;
    roller.rotation.y = Math.PI / 2;
    pitGroup.add(roller);

    const seal = new THREE.Mesh(sealBarGeo, garageInteriorMat);
    seal.position.set(-22.10, 3.32 - drop, bz);
    pitGroup.add(seal);

    // Twin cool-white ceiling LED bars for open/half-open bays (zero per-bay PointLights!)
    if (drop < 2.2) {
      ledLampCoords.push([-22.8, 3.55, bz], [-24.1, 3.55, bz]);
    }
    // Simple motorsport props inside visible open bays
    if (drop < 1.6) {
      for (let h = 0; h < 3; h++) {
        garageTireCoords.push([-22.45, 0.18 + h * 0.34, bz - 1.75]);
      }
      cabinetCoords.push({
        x: -22.65,
        y: 0.52,
        z: bz + 1.65,
        col: b % 2 === 0 ? 0xc81e2d : 0x1e40af,
      });
    }
  }

  if (ledLampCoords.length > 0) {
    const ledInst = new THREE.InstancedMesh(bayLampGeo, pitLightStripMat, ledLampCoords.length);
    ledLampCoords.forEach(([x, y, z], i) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      ledInst.setMatrixAt(i, dummy.matrix);
    });
    ledInst.instanceMatrix.needsUpdate = true;
    ledInst.computeBoundingSphere();
    pitGroup.add(ledInst);
  }

  if (garageTireCoords.length > 0) {
    const gTireGeo = trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.30, 10));
    const gTireMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x181b21, roughness: 0.90, metalness: 0.04 }));
    const gTireInst = new THREE.InstancedMesh(gTireGeo, gTireMat, garageTireCoords.length);
    garageTireCoords.forEach(([x, y, z], i) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      gTireInst.setMatrixAt(i, dummy.matrix);
    });
    gTireInst.instanceMatrix.needsUpdate = true;
    gTireInst.computeBoundingSphere();
    pitGroup.add(gTireInst);
  }

  if (cabinetCoords.length > 0) {
    const cabGeo = trackGeo(new THREE.BoxGeometry(0.68, 1.04, 1.15));
    const cabMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.55 }));
    const cabInst = new THREE.InstancedMesh(cabGeo, cabMat, cabinetCoords.length);
    cabinetCoords.forEach((cb, i) => {
      dummy.position.set(cb.x, cb.y, cb.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      cabInst.setMatrixAt(i, dummy.matrix);
      cabInst.setColorAt(i, cTmp.setHex(cb.col));
    });
    cabInst.instanceMatrix.needsUpdate = true;
    if (cabInst.instanceColor) cabInst.instanceColor.needsUpdate = true;
    cabInst.computeBoundingSphere();
    pitGroup.add(cabInst);
  }

  // 4 Pit-Wall Command Stands (`Kommandostände`) with glowing telemetry monitors facing track
  const standZs = [-1.5, 9.5, 20.5, 31.5];
  const standDeskGeo = trackGeo(new THREE.BoxGeometry(0.85, 1.25, 2.8));
  const standRoofGeo = trackGeo(new THREE.BoxGeometry(1.15, 0.10, 3.0));
  const standDeskInst = new THREE.InstancedMesh(standDeskGeo, steelDarkMat, standZs.length);
  const standRoofInst = new THREE.InstancedMesh(standRoofGeo, steelGalvMat, standZs.length);
  const monGeo = trackGeo(new THREE.PlaneGeometry(0.62, 0.36));
  const monInst = new THREE.InstancedMesh(monGeo, monitorScreenMat, standZs.length * 3);
  standZs.forEach((sz, idx) => {
    dummy.position.set(-18.2, 0.62, sz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    standDeskInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(-18.2, 2.15, sz);
    dummy.updateMatrix();
    standRoofInst.setMatrixAt(idx, dummy.matrix);

    for (let m = 0; m < 3; m++) {
      dummy.position.set(-17.76, 1.48, sz - 0.78 + m * 0.78);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.updateMatrix();
      monInst.setMatrixAt(idx * 3 + m, dummy.matrix);
    }
  });
  for (const inst of [standDeskInst, standRoofInst, monInst]) {
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    pitGroup.add(inst);
  }

  // Cantilevered Glazed `RACE CONTROL` Tower (`z = 40.0..47.5`, north end near Turn 1 / gantry)
  const rcBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.8, 8.2, 7.6)), concreteMat);
  rcBase.position.set(-28.0, 4.1, 43.8);
  rcBase.castShadow = enableShadows;
  rcBase.receiveShadow = enableShadows;
  pitGroup.add(rcBase);

  const rcCore = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.6, 3.8, 7.6)), facadeMat);
  rcCore.position.set(-26.2, 10.1, 43.8);
  rcCore.castShadow = enableShadows;
  pitGroup.add(rcCore);

  // Cantilevered panoramic glass control cabin projecting trackside (`x = -23.4..-19.8`)
  const rcFloor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 0.35, 8.2)), steelDarkMat);
  rcFloor.position.set(-21.6, 8.38, 43.8);
  rcFloor.castShadow = enableShadows;
  pitGroup.add(rcFloor);

  const rcInterior = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(7.2, 2.35)), pitInteriorMat);
  rcInterior.position.set(-23.3, 9.75, 43.8);
  rcInterior.rotation.y = Math.PI / 2;
  pitGroup.add(rcInterior);

  const rcGlassFront = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(8.0, 2.55)), pitGlassMat);
  rcGlassFront.position.set(-19.72, 9.8, 43.8);
  rcGlassFront.rotation.y = Math.PI / 2;
  pitGroup.add(rcGlassFront);

  for (const rz of [39.8, 47.8]) {
    const sideGlass = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.8, 2.55)), pitGlassMat);
    sideGlass.position.set(-21.6, 9.8, rz);
    pitGroup.add(sideGlass);
  }
  const rcCornerGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.7, 0.18));
  for (const cz of [39.8, 42.4, 45.2, 47.8]) {
    const cm = new THREE.Mesh(rcCornerGeo, steelDarkMat);
    cm.position.set(-19.74, 9.8, cz);
    pitGroup.add(cm);
  }

  const rcRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(8.8, 0.45, 8.8)), steelDarkMat);
  rcRoof.position.set(-23.8, 11.28, 43.8);
  rcRoof.castShadow = enableShadows;
  pitGroup.add(rcRoof);

  const rcFascia = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.85, 8.9)), redCladdingMat);
  rcFascia.position.set(-19.45, 11.45, 43.8);
  pitGroup.add(rcFascia);

  const rcBanner = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(8.2, 1.15)), raceControlBannerMat);
  rcBanner.position.set(-19.26, 11.48, 43.8);
  rcBanner.rotation.y = Math.PI / 2;
  pitGroup.add(rcBanner);

  // Rooftop Silhouette & Details: safety railings, 4 HVAC units, radio mast, satellite dish & 4 floodlights
  const roofStanchionGeo = trackGeo(new THREE.BoxGeometry(0.06, 1.05, 0.06));
  const roofStanchionInst = new THREE.InstancedMesh(roofStanchionGeo, steelGalvMat, 18);
  for (let i = 0; i < 18; i++) {
    dummy.position.set(-19.4, 9.18, -9.5 + i * 2.88);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    roofStanchionInst.setMatrixAt(i, dummy.matrix);
  }
  roofStanchionInst.instanceMatrix.needsUpdate = true;
  roofStanchionInst.computeBoundingSphere();
  pitGroup.add(roofStanchionInst);

  for (const ry of [9.68, 9.20]) {
    const rRail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.06, 49.4)), steelGalvMat);
    rRail.position.set(-19.4, ry, 15);
    pitGroup.add(rRail);
  }

  // 4 HVAC / air-conditioning units on main roof
  const hvacGeo = trackGeo(new THREE.BoxGeometry(2.6, 1.25, 3.6));
  const hvacInst = new THREE.InstancedMesh(hvacGeo, steelGalvMat, 4);
  for (let i = 0; i < 4; i++) {
    dummy.position.set(-28.0, 9.1, -2.0 + i * 11.5);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    hvacInst.setMatrixAt(i, dummy.matrix);
  }
  hvacInst.instanceMatrix.needsUpdate = true;
  hvacInst.computeBoundingSphere();
  pitGroup.add(hvacInst);

  // Radio antenna mast + red aviation beacon + tilted satellite dish on Race Control roof
  const antenna = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.05, 0.14, 5.2, 6)), steelGalvMat);
  antenna.position.set(-23.2, 14.1, 46.2);
  pitGroup.add(antenna);

  const beaconMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xff1616, emissiveIntensity: 3.4, roughness: 0.2 }),
  );
  const beacon = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.14, 8, 8)), beaconMat);
  beacon.position.set(-23.2, 16.75, 46.2);
  pitGroup.add(beacon);

  const dishPedestal = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.16, 0.22, 1.1, 8)), steelDarkMat);
  dishPedestal.position.set(-25.6, 12.0, 41.6);
  pitGroup.add(dishPedestal);

  const satDish = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(1.15, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.36)), concreteMat);
  satDish.position.set(-25.6, 12.9, 41.6);
  satDish.rotation.set(0.65, 0.4, Math.PI * 0.85);
  pitGroup.add(satDish);

  // 4 rooftop floodlight masts reusing `poleLampMat` (auto-lit at Golden Hour & Night)
  const rMastGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.12, 3.6, 6));
  const rHeadGeo = trackGeo(new THREE.BoxGeometry(0.95, 0.22, 1.4));
  const rLampGeo = trackGeo(new THREE.BoxGeometry(0.75, 0.08, 1.2));
  const rMastInst = new THREE.InstancedMesh(rMastGeo, steelDarkMat, 4);
  const rHeadInst = new THREE.InstancedMesh(rHeadGeo, steelGalvMat, 4);
  const rLampInst = new THREE.InstancedMesh(rLampGeo, poleLampMat, 4);
  for (let i = 0; i < 4; i++) {
    const mz = -5.5 + i * 13.8;
    dummy.position.set(-19.8, 10.25, mz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    rMastInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(-19.45, 12.05, mz);
    dummy.rotation.set(0, 0, -0.35);
    dummy.updateMatrix();
    rHeadInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(-19.35, 11.96, mz);
    dummy.updateMatrix();
    rLampInst.setMatrixAt(i, dummy.matrix);
  }
  for (const inst of [rMastInst, rHeadInst, rLampInst]) {
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    pitGroup.add(inst);
  }

  group.add(pitGroup);

  // 9. Detailed Grandstand (Left side: x = +27, z = -4..40) with Steel Roof Frame & Spectators
  const standGroup = new THREE.Group();
  const standBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.4, 1.6, 44)), concreteMat);
  standBase.position.set(27.5, 0.8, 18);
  standBase.castShadow = enableShadows;
  standBase.receiveShadow = enableShadows;
  standGroup.add(standBase);

  const standFascia = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.72, 44.2)), gantryRedMat);
  standFascia.position.set(21.2, 1.38, 18);
  standGroup.add(standFascia);

  // 6 finely stepped concrete seating tiers
  const tierColors = [0x24344d, 0x353c48, 0xb81d2b, 0x24344d, 0x353c48, 0x1e2838];
  for (let t = 0; t < 6; t++) {
    const stepH = 0.78;
    const tx = 22.4 + t * 1.9;
    const ty = 1.95 + t * stepH;
    const tierConcrete = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.92, stepH, 43.2)), concreteMat);
    tierConcrete.position.set(tx, ty - 0.3, 18);
    tierConcrete.receiveShadow = enableShadows;
    standGroup.add(tierConcrete);

    const benchMat = trackMat(
      new THREE.MeshStandardMaterial({ color: tierColors[t], roughness: 0.72, metalness: 0.08 }),
    );
    const bench = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.22, 42.6)), benchMat);
    bench.position.set(tx - 0.2, ty + 0.14, 18);
    standGroup.add(bench);
  }

  // Visible structural steel rear columns, angled roof rafters (`Querträger`) & rear bracing
  const rearColGeo = trackGeo(new THREE.BoxGeometry(0.38, 10.6, 0.38));
  const rafterGeo = trackGeo(new THREE.BoxGeometry(15.2, 0.42, 0.32));
  const rearBraceGeo = trackGeo(new THREE.BoxGeometry(0.16, 8.2, 0.16));
  for (let k = 0; k < 6; k++) {
    const sz = -2.5 + k * 8.2;
    const col = new THREE.Mesh(rearColGeo, steelDarkMat);
    col.position.set(33.2, 5.4, sz);
    col.castShadow = enableShadows;
    standGroup.add(col);

    const rafter = new THREE.Mesh(rafterGeo, steelDarkMat);
    rafter.position.set(26.6, 9.65, sz);
    rafter.rotation.z = 0.16;
    rafter.castShadow = enableShadows;
    standGroup.add(rafter);

    if (k < 5) {
      const brace = new THREE.Mesh(rearBraceGeo, steelGalvMat);
      brace.position.set(33.2, 4.8, sz + 4.1);
      brace.rotation.x = k % 2 === 0 ? 0.62 : -0.62;
      standGroup.add(brace);
    }
  }

  const standCanopy = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(15.6, 0.32, 45.2)), steelGalvMat);
  standCanopy.position.set(26.6, 10.0, 18);
  standCanopy.rotation.z = 0.16;
  standCanopy.castShadow = enableShadows;
  standGroup.add(standCanopy);

  // Instanced Spectators across the 6 grandstand tiers (~220 silhouettes with varied clothing colors)
  const specCoords: Array<{ x: number; y: number; z: number; col: number }> = [];
  const palette = [0xd8323e, 0xf2b705, 0x2b6cb0, 0xe8ecf2, 0x2f855a, 0x1e2430, 0xdd6b20, 0x718096];
  for (let t = 0; t < 6; t++) {
    const tx = 22.3 + t * 1.9;
    const ty = 2.15 + t * 0.78;
    for (let sz = -2.2; sz <= 38.2; sz += 1.05) {
      if (rand() < 0.24) continue;
      specCoords.push({
        x: tx + (rand() - 0.5) * 0.32,
        y: ty + (rand() - 0.5) * 0.05,
        z: sz + (rand() - 0.5) * 0.35,
        col: palette[Math.floor(rand() * palette.length)],
      });
    }
  }
  if (specCoords.length > 0) {
    const torsoGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.68, 6));
    torsoGeo.translate(0, 0.34, 0);
    const headGeo = trackGeo(new THREE.SphereGeometry(0.13, 6, 6));
    headGeo.translate(0, 0.82, 0);
    const torsoMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 }));
    const headMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd8b498, roughness: 0.82 }));
    const torsoInst = new THREE.InstancedMesh(torsoGeo, torsoMat, specCoords.length);
    const headInst = new THREE.InstancedMesh(headGeo, headMat, specCoords.length);

    specCoords.forEach((sp, i) => {
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.rotation.set(0, -Math.PI * 0.5 + (rand() - 0.5) * 0.3, 0);
      dummy.scale.set(1, 0.92 + rand() * 0.18, 1);
      dummy.updateMatrix();
      torsoInst.setMatrixAt(i, dummy.matrix);
      headInst.setMatrixAt(i, dummy.matrix);
      torsoInst.setColorAt(i, cTmp.setHex(sp.col));
    });
    torsoInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    if (torsoInst.instanceColor) torsoInst.instanceColor.needsUpdate = true;
    torsoInst.computeBoundingSphere();
    headInst.computeBoundingSphere();
    standGroup.add(torsoInst, headInst);
  }
  group.add(standGroup);

  // 10. High Wire-Mesh Catch Fences (`Fangzäune`) with Cutout Alpha ahead of Grandstand & Pit Wall
  const fenceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd0d8e2,
      map: textures.fenceAlphaMap,
      alphaTest: 0.35,
      transparent: false,
      metalness: 0.65,
      roughness: 0.42,
      side: THREE.DoubleSide,
    }),
  );
  const addCatchFence = (xCoord: number, zStart: number, zEnd: number) => {
    const len = zEnd - zStart;
    const midZ = (zStart + zEnd) * 0.5;
    const fTex = textures.fenceAlphaMap.clone();
    fTex.needsUpdate = true;
    fTex.repeat.set(Math.round(len / 2.2), 2);
    const mat = trackMat(fenceMat.clone());
    mat.map = fTex;
    const fenceMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(len, 3.3)), mat);
    fenceMesh.position.set(xCoord, 2.6, midZ);
    fenceMesh.rotation.y = Math.PI / 2;
    group.add(fenceMesh);

    const fPostGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 4.4, 6));
    const numPosts = Math.floor(len / 4.2) + 1;
    const fPostInst = new THREE.InstancedMesh(fPostGeo, steelGalvMat, numPosts);
    for (let i = 0; i < numPosts; i++) {
      dummy.position.set(xCoord, 2.1, zStart + i * (len / (numPosts - 1)));
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      fPostInst.setMatrixAt(i, dummy.matrix);
    }
    fPostInst.instanceMatrix.needsUpdate = true;
    fPostInst.computeBoundingSphere();
    group.add(fPostInst);

    const topBar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.08, len)), steelGalvMat);
    topBar.position.set(xCoord, 4.25, midZ);
    group.add(topBar);
  };
  // Strictly behind the barrier (RUNOFF_HALF_WIDTH = 16.0 -> 16.22)
  addCatchFence(RUNOFF_HALF_WIDTH + 0.22, -8, 44);
  addCatchFence(-(RUNOFF_HALF_WIDTH + 0.22), -12, 46);

  // 11. Alpha-Cutout Crossed-Card Forest (Alpine dense / Parkland sparser / Canyon treeless)
  const nearTrees: Array<{ x: number; y: number; z: number; scaleXZ: number; scaleY: number; rotY: number; tint: number; tilt: number }> = [];
  const farTrees: Array<{ x: number; y: number; z: number; scaleXZ: number; scaleY: number; rotY: number; tint: number; tilt: number }> = [];

  if (theme !== 'canyon') {
    const step = theme === 'parkland' ? 3 : 2;
    for (let i = 0; i < track.sampleCount; i += step) {
      const s = track.samples[i];
      if (s.z > -20 && s.z < 52 && Math.abs(s.x) < 28) continue;

      for (const side of [-1, 1]) {
        const count = theme === 'parkland' ? (rand() > 0.4 ? 1 : 0) : 1 + (rand() > 0.35 ? 1 : 0);
        for (let c = 0; c < count; c++) {
          const distOff = RUNOFF_HALF_WIDTH + 5.2 + rand() * 58;
          const offset = side * distOff;
          const jitterFwd = (rand() - 0.5) * 14;
          const tx = s.x + s.rx * offset + s.tx * jitterFwd;
          const tz = s.z + s.rz * offset + s.tz * jitterFwd;
          const proj = track.project(tx, tz, i);
          if (Math.abs(proj.lateralOffset) < RUNOFF_HALF_WIDTH + 4.0) continue;
          if (tx > -44 && tx < 42 && tz > -22 && tz < 52) continue;

          const ty = getVisualTerrainHeight(tx, tz, proj, centerX, centerZ, theme) - 0.25;
          if (ty > 42) continue; // Keep high rocky peaks above treeline bare

          const entry = {
            x: tx,
            y: ty,
            z: tz,
            scaleXZ: 0.70 + rand() * 0.60,
            scaleY: 0.72 + rand() * 0.83,
            rotY: rand() * Math.PI * 2,
            tint: 0.72 + rand() * 0.42,
            tilt: (rand() - 0.5) * 0.06,
          };
          if (Math.abs(proj.lateralOffset) < 42 && nearTrees.length < 150) {
            nearTrees.push(entry);
          } else {
            farTrees.push(entry);
          }
        }
      }
    }
  }

  const coniferCardGeo = trackGeo(createCrossedCardGeo(7.4, 11.4, 3, -0.22));
  const coniferCardMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.coniferCardMap,
      alphaTest: 0.42,
      transparent: false,
      side: THREE.FrontSide,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );

  const spruceTones = [
    new THREE.Color('#80967f'),
    new THREE.Color('#6f8572'),
    new THREE.Color('#8ea083'),
    new THREE.Color('#637a68'),
    new THREE.Color('#778c79'),
  ];

  const spawnForestBatch = (list: typeof nearTrees, castShadow: boolean) => {
    if (list.length === 0) return;
    const treeInst = new THREE.InstancedMesh(coniferCardGeo, coniferCardMat, list.length);
    treeInst.castShadow = castShadow;
    treeInst.receiveShadow = enableShadows;

    for (let i = 0; i < list.length; i++) {
      const tp = list[i];
      dummy.position.set(tp.x, tp.y, tp.z);
      dummy.rotation.set(tp.tilt, tp.rotY, -tp.tilt * 0.6);
      dummy.scale.set(tp.scaleXZ, tp.scaleY, tp.scaleXZ);
      dummy.updateMatrix();
      treeInst.setMatrixAt(i, dummy.matrix);

      cTmp.copy(spruceTones[i % spruceTones.length]).multiplyScalar(tp.tint);
      treeInst.setColorAt(i, cTmp);
    }

    treeInst.instanceMatrix.needsUpdate = true;
    if (treeInst.instanceColor) treeInst.instanceColor.needsUpdate = true;
    treeInst.computeBoundingSphere();
    group.add(treeInst);
  };
  // Disable alpha-tested shadow casting on trees for steady 60 FPS (solid geometry still casts crisp shadows)
  spawnForestBatch(nearTrees, false);
  spawnForestBatch(farTrees, false);

  // 11b. Trackside Embankment Vegetation & Boulders (InstancedMesh, trimmed for 60 FPS)
  const grassTuftData: Array<{ x: number; y: number; z: number; s: number; sy: number; r: number }> = [];
  const shrubData: Array<{ x: number; y: number; z: number; s: number; sy: number; r: number }> = [];
  const rockData: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rx: number; ry: number; rz: number }> = [];

  const isBuildingPad = (x: number, z: number) => x > -45 && x < 43 && z > -20 && z < 52;

  for (let i = 0; i < 420; i++) {
    const idx = Math.floor(rand() * track.sampleCount);
    const s = track.samples[idx];
    const side = rand() > 0.5 ? 1 : -1;
    const dist = RUNOFF_HALF_WIDTH + 0.8 + Math.pow(rand(), 1.3) * 14.0;
    const gx = s.x + s.rx * side * dist + s.tx * (rand() - 0.5) * 8;
    const gz = s.z + s.rz * side * dist + s.tz * (rand() - 0.5) * 8;
    if (isBuildingPad(gx, gz)) continue;
    const proj = track.project(gx, gz, idx);
    if (Math.abs(proj.lateralOffset) < RUNOFF_HALF_WIDTH + 0.7) continue;
    const gy = getVisualTerrainHeight(gx, gz, proj, centerX, centerZ, theme) - 0.14;
    grassTuftData.push({ x: gx, y: gy, z: gz, s: 0.7 + rand() * 0.9, sy: 0.65 + rand() * 0.95, r: rand() * Math.PI * 2 });
  }

  for (let i = 0; i < 240; i++) {
    const idx = Math.floor(rand() * track.sampleCount);
    const s = track.samples[idx];
    const side = rand() > 0.5 ? 1 : -1;
    const dist = RUNOFF_HALF_WIDTH + 1.8 + rand() * 24.0;
    const bx = s.x + s.rx * side * dist + s.tx * (rand() - 0.5) * 10;
    const bz = s.z + s.rz * side * dist + s.tz * (rand() - 0.5) * 10;
    if (isBuildingPad(bx, bz)) continue;
    const proj = track.project(bx, bz, idx);
    if (Math.abs(proj.lateralOffset) < RUNOFF_HALF_WIDTH + 1.4) continue;
    const by = getVisualTerrainHeight(bx, bz, proj, centerX, centerZ, theme) - 0.18;
    if (by > 34) continue;
    shrubData.push({ x: bx, y: by, z: bz, s: 0.65 + rand() * 0.95, sy: 0.6 + rand() * 0.85, r: rand() * Math.PI * 2 });
  }

  for (let i = 0; i < 140; i++) {
    const idx = Math.floor(rand() * track.sampleCount);
    const s = track.samples[idx];
    const side = rand() > 0.5 ? 1 : -1;
    const dist = RUNOFF_HALF_WIDTH + 2.2 + rand() * 34.0;
    const rx = s.x + s.rx * side * dist + s.tx * (rand() - 0.5) * 10;
    const rz = s.z + s.rz * side * dist + s.tz * (rand() - 0.5) * 10;
    if (isBuildingPad(rx, rz)) continue;
    const proj = track.project(rx, rz, idx);
    if (Math.abs(proj.lateralOffset) < RUNOFF_HALF_WIDTH + 1.8) continue;
    const ry = getVisualTerrainHeight(rx, rz, proj, centerX, centerZ, theme) - 0.20;
    rockData.push({
      x: rx,
      y: ry,
      z: rz,
      sx: 0.5 + rand() * 1.4,
      sy: 0.45 + rand() * 1.25,
      sz: 0.5 + rand() * 1.4,
      rx: (rand() - 0.5) * 0.5,
      ry: rand() * Math.PI * 2,
      rz: (rand() - 0.5) * 0.5,
    });
  }

  if (grassTuftData.length > 0) {
    const tuftGeo = trackGeo(createCrossedCardGeo(0.95, 0.72, 2));
    const tuftMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.grassTuftMap,
        alphaTest: 0.35,
        transparent: false,
        side: THREE.FrontSide,
        roughness: 0.92,
      }),
    );
    const tuftInst = new THREE.InstancedMesh(tuftGeo, tuftMat, grassTuftData.length);
    tuftInst.receiveShadow = enableShadows;
    grassTuftData.forEach((g, i) => {
      dummy.position.set(g.x, g.y, g.z);
      dummy.rotation.set(0, g.r, 0);
      dummy.scale.set(g.s, g.sy, g.s);
      dummy.updateMatrix();
      tuftInst.setMatrixAt(i, dummy.matrix);
      const t = 0.8 + rand() * 0.36;
      tuftInst.setColorAt(i, cTmp.setRGB(t, t * (0.96 + rand() * 0.08), t * 0.9));
    });
    tuftInst.instanceMatrix.needsUpdate = true;
    if (tuftInst.instanceColor) tuftInst.instanceColor.needsUpdate = true;
    tuftInst.computeBoundingSphere();
    group.add(tuftInst);
  }

  if (shrubData.length > 0) {
    const shrubGeo = trackGeo(createCrossedCardGeo(1.85, 1.38, 2));
    const shrubMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.shrubCardMap,
        alphaTest: 0.38,
        transparent: false,
        side: THREE.FrontSide,
        roughness: 0.92,
      }),
    );
    const shrubInst = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubData.length);
    shrubInst.castShadow = false;
    shrubInst.receiveShadow = enableShadows;
    shrubData.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.r, 0);
      dummy.scale.set(b.s, b.sy, b.s);
      dummy.updateMatrix();
      shrubInst.setMatrixAt(i, dummy.matrix);
      const t = 0.78 + rand() * 0.36;
      if (theme === 'canyon') {
        shrubInst.setColorAt(i, cTmp.setRGB(t * 1.05, t * 0.86, t * 0.62));
      } else {
        shrubInst.setColorAt(i, cTmp.setRGB(t, t, t * 0.94));
      }
    });
    shrubInst.instanceMatrix.needsUpdate = true;
    if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
    shrubInst.computeBoundingSphere();
    group.add(shrubInst);
  }

  if (rockData.length > 0) {
    const rockGeo = trackGeo(createAlpineRockGeo());
    const rockMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        normalMap: textures.terrainNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.93,
        metalness: 0.04,
      }),
    );
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockData.length);
    rockInst.receiveShadow = enableShadows;
    rockData.forEach((rk, i) => {
      dummy.position.set(rk.x, rk.y, rk.z);
      dummy.rotation.set(rk.rx, rk.ry, rk.rz);
      dummy.scale.set(rk.sx, rk.sy, rk.sz);
      dummy.updateMatrix();
      rockInst.setMatrixAt(i, dummy.matrix);
      const base = 0.28 + rand() * 0.20;
      if (theme === 'canyon') {
        rockInst.setColorAt(i, cTmp.setRGB(base * 1.48, base * 0.92, base * 0.62));
      } else {
        const moss = rand() > 0.65 ? 0.04 : 0;
        rockInst.setColorAt(i, cTmp.setRGB(base, base + 0.01 + moss, base + 0.03));
      }
    });
    rockInst.instanceMatrix.needsUpdate = true;
    if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
    rockInst.computeBoundingSphere();
    group.add(rockInst);
  }

  // 12. Trackside Light Poles + emissive floodlight lenses
  const poleSamples: number[] = [];
  for (let i = 0; i < track.sampleCount; i += 12) {
    poleSamples.push(i);
  }
  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.10, 0.16, 7.6, 6));
  poleGeo.translate(0, 3.8, 0);
  const poleHeadGeo = trackGeo(new THREE.BoxGeometry(1.5, 0.22, 0.36));
  poleHeadGeo.translate(0.65, 7.5, 0);
  const poleLampGeo = trackGeo(new THREE.BoxGeometry(1.32, 0.06, 0.28));
  poleLampGeo.translate(0.65, 7.36, 0);
  const poleInst = new THREE.InstancedMesh(poleGeo, steelDarkMat, poleSamples.length);
  poleInst.castShadow = enableShadows;
  const poleHeadInst = new THREE.InstancedMesh(poleHeadGeo, steelGalvMat, poleSamples.length);
  const poleLampInst = new THREE.InstancedMesh(poleLampGeo, poleLampMat, poleSamples.length);
  for (let k = 0; k < poleSamples.length; k++) {
    const s = track.samples[poleSamples[k]];
    const side = k % 2 === 0 ? -1 : 1;
    const px = s.x + s.rx * side * (RUNOFF_HALF_WIDTH + 0.95);
    const pz = s.z + s.rz * side * (RUNOFF_HALF_WIDTH + 0.95);
    dummy.position.set(px, s.y - 0.1, pz);
    dummy.rotation.set(0, Math.atan2(s.tx, s.tz) + (side > 0 ? Math.PI : 0), 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(k, dummy.matrix);
    poleHeadInst.setMatrixAt(k, dummy.matrix);
    poleLampInst.setMatrixAt(k, dummy.matrix);
  }
  poleInst.instanceMatrix.needsUpdate = true;
  poleHeadInst.instanceMatrix.needsUpdate = true;
  poleLampInst.instanceMatrix.needsUpdate = true;
  poleInst.computeBoundingSphere();
  poleHeadInst.computeBoundingSphere();
  poleLampInst.computeBoundingSphere();
  group.add(poleInst, poleHeadInst, poleLampInst);

  // 4 localized venue light anchors (start gantry + pit apron) driven by RacingEngine's permanent light pool
  const venueLightSpecs: TrackNightLightAnchor[] = [
    { x: startSample.x - 5.5, y: startSample.y + 6.2, z: startSample.z, color: 0xffe4b8, dist: 46, nightInt: 52, goldInt: 14 },
    { x: startSample.x + 5.5, y: startSample.y + 6.2, z: startSample.z, color: 0xffe4b8, dist: 46, nightInt: 52, goldInt: 14 },
    { x: -17.5, y: 5.4, z: 6, color: 0xffd59e, dist: 48, nightInt: 48, goldInt: 16 },
    { x: -17.5, y: 5.4, z: 26, color: 0xffd59e, dist: 48, nightInt: 48, goldInt: 16 },
  ];

  // 13. Braking Distance Marker Boards (200m / 100m / 50m) ahead of major braking zones
  const boardGeo = trackGeo(new THREE.PlaneGeometry(2.1, 1.05));
  const boardPostGeo = trackGeo(new THREE.BoxGeometry(0.08, 1.45, 0.08));
  const boardMats: Record<200 | 100 | 50, THREE.MeshStandardMaterial> = {
    200: trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: textures.brakeBoard200, roughness: 0.45, side: THREE.DoubleSide })),
    100: trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: textures.brakeBoard100, roughness: 0.45, side: THREE.DoubleSide })),
    50: trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, map: textures.brakeBoard50, roughness: 0.45, side: THREE.DoubleSide })),
  };
  // Auto-detect top 4 distinct high-curvature braking corners for accurate boards on every track
  const candidates = track.samples
    .filter((s) => s.t >= 0.08 && s.t <= 0.94)
    .map((s) => ({ t: s.t, curv: Math.abs(s.curvature), side: (s.curvature >= 0 ? -1 : 1) as -1 | 1 }))
    .sort((a, b) => b.curv - a.curv);
  const brakingZones: Array<{ cornerT: number; side: -1 | 1 }> = [];
  for (const c of candidates) {
    if (brakingZones.length >= 4) break;
    const tooClose = brakingZones.some((z) => {
      const dt = Math.abs(z.cornerT - c.t);
      return Math.min(dt, 1 - dt) < 0.15;
    });
    if (!tooClose) brakingZones.push({ cornerT: c.t, side: c.side });
  }
  for (const zone of brakingZones) {
    for (const dist of [200, 100, 50] as const) {
      // Scale distance modestly for our ~1km circuit so boards sit visually at natural braking spacing
      const boardT = (zone.cornerT - (dist * 0.36) / track.totalLength + 1) % 1;
      const s = track.sampleAt(boardT);
      const bx = s.x + s.rx * zone.side * (RUNOFF_HALF_WIDTH + 0.55);
      const bz = s.z + s.rz * zone.side * (RUNOFF_HALF_WIDTH + 0.55);
      const rotY = Math.atan2(-s.tx, -s.tz);
      const bGrp = new THREE.Group();
      bGrp.position.set(bx, s.y, bz);
      bGrp.rotation.y = rotY;

      const board = new THREE.Mesh(boardGeo, boardMats[dist]);
      board.position.set(0, 1.55, 0);
      board.castShadow = enableShadows;
      bGrp.add(board);

      for (const px of [-0.72, 0.72]) {
        const post = new THREE.Mesh(boardPostGeo, steelDarkMat);
        post.position.set(px, 0.72, -0.04);
        post.castShadow = enableShadows;
        bGrp.add(post);
      }
      group.add(bGrp);
    }
  }

  // 14. Instanced Corner Directional Chevron Boards (outside barrier)
  const chevronSamples: Array<{ x: number; y: number; z: number; rotY: number; isLeftTurn: boolean }> = [];
  for (let i = 0; i < track.sampleCount; i += 4) {
    const s = track.samples[i];
    if (Math.abs(s.curvature) <= 0.015) continue;
    const isRightTurn = s.curvature > 0;
    const outsideSide = isRightTurn ? -1 : 1;
    const bx = s.x + s.rx * outsideSide * (RUNOFF_HALF_WIDTH + 0.32);
    const bz = s.z + s.rz * outsideSide * (RUNOFF_HALF_WIDTH + 0.32);
    chevronSamples.push({
      x: bx,
      y: s.y + 1.65,
      z: bz,
      rotY: Math.atan2(-s.tx, -s.tz),
      isLeftTurn: !isRightTurn,
    });
  }
  let chevronMatRef: THREE.MeshStandardMaterial | null = null;
  if (chevronSamples.length > 0) {
    const chevronGeo = trackGeo(new THREE.PlaneGeometry(2.6, 1.3));
    const chevronMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.chevronMap,
        emissive: 0x3b2d08,
        emissiveIntensity: 0.30,
        roughness: 0.44,
        metalness: 0.1,
        side: THREE.DoubleSide,
      }),
    );
    chevronMatRef = chevronMat;
    const chevInst = new THREE.InstancedMesh(chevronGeo, chevronMat, chevronSamples.length);
    const chevPostGeo = trackGeo(new THREE.BoxGeometry(0.12, 1.75, 0.12));
    const chevPostInst = new THREE.InstancedMesh(chevPostGeo, steelDarkMat, chevronSamples.length);
    for (let k = 0; k < chevronSamples.length; k++) {
      const ch = chevronSamples[k];
      dummy.position.set(ch.x, ch.y, ch.z);
      dummy.rotation.set(0, ch.rotY, ch.isLeftTurn ? Math.PI : 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      chevInst.setMatrixAt(k, dummy.matrix);

      dummy.position.set(ch.x, ch.y - 0.85, ch.z);
      dummy.rotation.set(0, ch.rotY, 0);
      dummy.updateMatrix();
      chevPostInst.setMatrixAt(k, dummy.matrix);
    }
    chevInst.instanceMatrix.needsUpdate = true;
    chevPostInst.instanceMatrix.needsUpdate = true;
    chevInst.computeBoundingSphere();
    chevPostInst.computeBoundingSphere();
    group.add(chevInst, chevPostInst);
  }

  // 15. Instanced Tire Barrier Stacks (`Reifenstapel`) behind high-curvature outer walls
  const tirePositions: Array<{ x: number; y: number; z: number; isRed: boolean }> = [];
  for (let i = 0; i < track.sampleCount; i += 2) {
    const s = track.samples[i];
    if (Math.abs(s.curvature) <= 0.020) continue;
    const outsideSide = s.curvature > 0 ? -1 : 1;
    const bx = s.x + s.rx * outsideSide * (RUNOFF_HALF_WIDTH + 0.56);
    const bz = s.z + s.rz * outsideSide * (RUNOFF_HALF_WIDTH + 0.56);
    const isRed = Math.floor(i / 4) % 2 === 0;
    for (let h = 0; h < 3; h++) {
      tirePositions.push({ x: bx, y: s.y + 0.22 + h * 0.42, z: bz, isRed });
    }
  }
  if (tirePositions.length > 0) {
    const stackTireGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.46, 0.39, 10));
    const stackTireMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.90, metalness: 0.04 }));
    const tireInst = new THREE.InstancedMesh(stackTireGeo, stackTireMat, tirePositions.length);
    tireInst.castShadow = enableShadows;
    tireInst.receiveShadow = enableShadows;
    const tireRed = new THREE.Color('#b81d2b');
    const tireBlk = new THREE.Color('#1d2128');
    tirePositions.forEach((tp, i) => {
      dummy.position.set(tp.x, tp.y, tp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      tireInst.setMatrixAt(i, dummy.matrix);
      tireInst.setColorAt(i, tp.isRed ? tireRed : tireBlk);
    });
    tireInst.instanceMatrix.needsUpdate = true;
    if (tireInst.instanceColor) tireInst.instanceColor.needsUpdate = true;
    tireInst.computeBoundingSphere();
    group.add(tireInst);
  }

  // 16. 4 Trackside Marshal Towers (`Streckenposten-Türmchen`) outside key corners
  const marshalTs = [0.19, 0.44, 0.75, 0.91];
  const marshalSafetyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.55, metalness: 0.1 }));
  for (const mt of marshalTs) {
    const s = track.sampleAt(mt);
    const side = s.curvature >= 0 ? -1 : 1;
    const mx = s.x + s.rx * side * (RUNOFF_HALF_WIDTH + 3.1);
    const mz = s.z + s.rz * side * (RUNOFF_HALF_WIDTH + 3.1);
    const mTower = new THREE.Group();
    mTower.position.set(mx, s.y, mz);
    mTower.rotation.y = Math.atan2(-s.tx, -s.tz);

    const legs = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 2.2, 2.1)), steelDarkMat);
    legs.position.set(0, 1.1, 0);
    legs.castShadow = enableShadows;
    mTower.add(legs);

    const booth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.4, 1.5, 2.4)), concreteMat);
    booth.position.set(0, 2.95, 0);
    booth.castShadow = enableShadows;
    mTower.add(booth);

    const safetyBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.48, 0.28, 2.48)), marshalSafetyMat);
    safetyBand.position.set(0, 2.38, 0);
    mTower.add(safetyBand);

    const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.85, 0.18, 2.85)), steelDarkMat);
    roof.position.set(0, 4.1, 0);
    roof.castShadow = enableShadows;
    mTower.add(roof);

    const glass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 0.72, 2.46)), pitGlassMat);
    glass.position.set(0, 3.32, 0);
    mTower.add(glass);

    group.add(mTower);
  }

  const setTimeOfDay = (mode: TimeOfDayMode) => {
    const isNight = mode === 'night';
    const isGold = mode === 'golden';
    const isOvercast = mode === 'overcast';

    poleLampMat.emissiveIntensity = isNight ? 4.2 : isGold ? 1.1 : isOvercast ? 0.6 : 0.0;
    gantryBannerMat.emissiveIntensity = isNight ? 0.85 : isGold ? 0.22 : isOvercast ? 0.12 : 0.0;
    pitLightStripMat.emissiveIntensity = isNight ? 4.2 : isGold ? 2.8 : isOvercast ? 2.6 : 2.2;
    pitInteriorMat.emissiveIntensity = isNight ? 2.2 : isGold ? 1.0 : isOvercast ? 0.65 : 0.35;
    pitSignMat.emissiveIntensity = isNight ? 0.95 : isGold ? 0.35 : isOvercast ? 0.20 : 0.10;
    raceControlBannerMat.emissiveIntensity = isNight ? 1.15 : isGold ? 0.45 : isOvercast ? 0.25 : 0.12;
    monitorScreenMat.emissiveIntensity = isNight ? 2.2 : isGold ? 1.35 : isOvercast ? 1.05 : 0.85;
    if (chevronMatRef) {
      chevronMatRef.emissiveIntensity = isNight ? 1.15 : isGold ? 0.55 : isOvercast ? 0.42 : 0.30;
    }
  };

  return {
    group,
    getNightLightAnchors: () => venueLightSpecs,
    setTimeOfDay,
    dispose: () => {
      ownedTextures.forEach((t) => t.dispose());
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
