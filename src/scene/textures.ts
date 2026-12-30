import * as THREE from 'three';

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  curbNormal: THREE.CanvasTexture;
  curbRoughness: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  terrainNormal: THREE.CanvasTexture;
  gravelMap: THREE.CanvasTexture;
  gravelNormal: THREE.CanvasTexture;
  startGridMap: THREE.CanvasTexture;
  gantryBannerMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  barrierMap: THREE.CanvasTexture;
  barrierNormal: THREE.CanvasTexture;
  fenceAlphaMap: THREE.CanvasTexture;
  facadeMap: THREE.CanvasTexture;
  facadeNormal: THREE.CanvasTexture;
  facadeRoughness: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  concreteNormal: THREE.CanvasTexture;
  concreteRoughness: THREE.CanvasTexture;
  rollerDoorMap: THREE.CanvasTexture;
  rollerDoorNormal: THREE.CanvasTexture;
  pitInteriorMap: THREE.CanvasTexture;
  pitSignMap: THREE.CanvasTexture;
  raceControlBannerMap: THREE.CanvasTexture;
  brakeBoard200: THREE.CanvasTexture;
  brakeBoard100: THREE.CanvasTexture;
  brakeBoard50: THREE.CanvasTexture;
  chevronMap: THREE.CanvasTexture;
  coniferCardMap: THREE.CanvasTexture;
  shrubCardMap: THREE.CanvasTexture;
  grassTuftMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a wrapped float heightfield (0..1) into a tileable tangent-space normal map canvas.
 */
function heightFieldToNormalCanvas(
  heightData: Float32Array,
  w: number,
  h: number,
  strength: number,
): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(w, h);
  const img = ctx.createImageData(w, h);
  const data = img.data;

  for (let y = 0; y < h; y++) {
    const yUp = (y - 1 + h) % h;
    const yDn = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xL = (x - 1 + w) % w;
      const xR = (x + 1) % w;
      const hL = heightData[y * w + xL];
      const hR = heightData[y * w + xR];
      const hU = heightData[yUp * w + x];
      const hD = heightData[yDn * w + x];

      const nx = (hL - hR) * strength;
      const ny = (hU - hD) * strength;
      const nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);

      const idx = (y * w + x) * 4;
      data[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function makeBrakingBoardCanvas(distance: 200 | 100 | 50, stripes: 3 | 2 | 1): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#f2f4f7';
  ctx.fillRect(0, 0, 256, 128);
  // Crisp motorsport frame
  ctx.strokeStyle = '#141820';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 120);

  // Diagonal countdown bars on the right side
  ctx.fillStyle = '#141820';
  for (let s = 0; s < stripes; s++) {
    const x = 186 + s * 20;
    ctx.beginPath();
    ctx.moveTo(x, 12);
    ctx.lineTo(x + 11, 12);
    ctx.lineTo(x - 10, 116);
    ctx.lineTo(x - 21, 116);
    ctx.closePath();
    ctx.fill();
  }

  // Bold high-contrast numeral
  ctx.fillStyle = '#11161f';
  ctx.font = '700 72px "Chakra Petch", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(distance), 22, 68);
  return c;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // Deterministic PRNG
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 1. Dark Anthracite Fine-Grain Asphalt PBR (Albedo 1024px + Normal 512px + Roughness 512px)
  const [aCanvas, aCtx] = makeCanvas(1024, 1024);
  aCtx.fillStyle = '#1c1f25';
  aCtx.fillRect(0, 0, 1024, 1024);

  // Subtle longitudinal bituminous wear bands & slightly darker twin rubber grooves
  const groove = aCtx.createLinearGradient(0, 0, 1024, 0);
  groove.addColorStop(0.0, 'rgba(12,14,18,0.12)');
  groove.addColorStop(0.14, 'rgba(28,32,39,0.06)');
  groove.addColorStop(0.28, 'rgba(10,12,15,0.42)');
  groove.addColorStop(0.42, 'rgba(24,27,32,0.08)');
  groove.addColorStop(0.50, 'rgba(30,33,40,0.06)');
  groove.addColorStop(0.58, 'rgba(24,27,32,0.08)');
  groove.addColorStop(0.72, 'rgba(10,12,15,0.42)');
  groove.addColorStop(0.86, 'rgba(28,32,39,0.06)');
  groove.addColorStop(1.0, 'rgba(12,14,18,0.12)');
  aCtx.fillStyle = groove;
  aCtx.fillRect(0, 0, 1024, 1024);

  // Soft longitudinal seam/oil patches
  for (let i = 0; i < 180; i++) {
    const x = rand() * 1024;
    const w = 4 + rand() * 20;
    const dark = rand() > 0.45;
    aCtx.fillStyle = dark ? 'rgba(10,12,16,0.10)' : 'rgba(54,58,66,0.06)';
    aCtx.fillRect(x, 0, w, 1024);
  }

  // Fine-grain mineral aggregate speckle (52,000 crisp 1-2px grains + dark bituminous tar streaks)
  for (let i = 0; i < 52000; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const v = 20 + Math.floor(rand() * 24);
    const sz = rand() > 0.88 ? 2 : 1;
    aCtx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    aCtx.fillRect(x, y, sz, sz);
  }
  for (let i = 0; i < 95; i++) {
    const x = rand() * 1024;
    const w = 1 + rand() * 3;
    aCtx.fillStyle = `rgba(8,9,12,${0.18 + rand() * 0.22})`;
    aCtx.fillRect(x, 0, w, 1024);
  }

  // Crisp weathered FIA white edge lines
  aCtx.fillStyle = '#dce2ea';
  aCtx.fillRect(26, 0, 18, 1024);
  aCtx.fillRect(980, 0, 18, 1024);
  // Subtle rubber scuffs across white limit lines
  for (let i = 0; i < 120; i++) {
    const y = rand() * 1024;
    aCtx.fillStyle = `rgba(22,25,30,${0.12 + rand() * 0.22})`;
    aCtx.fillRect(24, y, 22, 4 + rand() * 10);
    aCtx.fillRect(978, y, 22, 4 + rand() * 10);
  }

  // Subtle center motorsport dashes
  aCtx.fillStyle = 'rgba(220, 228, 238, 0.20)';
  for (let y = 40; y < 1024; y += 256) {
    aCtx.fillRect(508, y, 8, 96);
  }
  const asphaltMap = configureTexture(aCanvas, maxAnisotropy, true);

  // Asphalt Tangent Normal Map (1024x1024 fine stone micro-relief)
  const nSize = 1024;
  const asphaltHeight = new Float32Array(nSize * nSize);
  for (let i = 0; i < nSize * nSize; i++) {
    asphaltHeight[i] = rand();
  }
  // Light 3x3 smoothing pass for realistic pebble micro-facets
  const asphaltHeightSmooth = new Float32Array(nSize * nSize);
  for (let y = 0; y < nSize; y++) {
    const yU = (y - 1 + nSize) % nSize;
    const yD = (y + 1) % nSize;
    for (let x = 0; x < nSize; x++) {
      const xL = (x - 1 + nSize) % nSize;
      const xR = (x + 1) % nSize;
      asphaltHeightSmooth[y * nSize + x] =
        asphaltHeight[y * nSize + x] * 0.44 +
        (asphaltHeight[y * nSize + xL] +
          asphaltHeight[y * nSize + xR] +
          asphaltHeight[yU * nSize + x] +
          asphaltHeight[yD * nSize + x]) *
          0.14;
    }
  }
  const asphaltNormal = configureTexture(
    heightFieldToNormalCanvas(asphaltHeightSmooth, nSize, nSize, 1.75),
    maxAnisotropy,
    false,
  );

  // Asphalt Roughness Map (512x512: rough ~0.92 aggregate outside, sleek flat-sheen ~0.34 in rubber grooves)
  const [arCanvas, arCtx] = makeCanvas(512, 512);
  arCtx.fillStyle = '#ebebeb'; // ~0.92 roughness
  arCtx.fillRect(0, 0, 512, 512);
  const rGrad = arCtx.createLinearGradient(0, 0, 512, 0);
  rGrad.addColorStop(0.0, 'rgba(95,95,95,0.0)');
  rGrad.addColorStop(0.28, 'rgba(48,48,48,0.88)');
  rGrad.addColorStop(0.50, 'rgba(155,155,155,0.08)');
  rGrad.addColorStop(0.72, 'rgba(48,48,48,0.88)');
  rGrad.addColorStop(1.0, 'rgba(95,95,95,0.0)');
  arCtx.fillStyle = rGrad;
  arCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const g = 135 + Math.floor(rand() * 105);
    arCtx.fillStyle = `rgba(${g},${g},${g},0.32)`;
    arCtx.fillRect(x, y, 2, 2);
  }
  const asphaltRoughness = configureTexture(arCanvas, maxAnisotropy, false);

  // 2. Crisp Weathered Painted Concrete FIA Curbs (512x512 Albedo + 256x256 Fine Micro-Groove Normal)
  const [cCanvas, cCtx] = makeCanvas(512, 512);
  cCtx.fillStyle = '#c81e28';
  cCtx.fillRect(0, 0, 512, 256);
  cCtx.fillStyle = '#e6e9ef';
  cCtx.fillRect(0, 256, 512, 256);
  // Subtle fine concrete pores (keeps red/white color edges crisp and clean)
  for (let i = 0; i < 6500; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.065)' : 'rgba(255,255,255,0.06)';
    cCtx.fillRect(x, y, 2, 2);
  }
  // Light realistic tire rubber scuffs only along the inner track edge (left side u -> 0)
  for (let i = 0; i < 28; i++) {
    const y = rand() * 512;
    cCtx.fillStyle = `rgba(22,24,28,${0.08 + rand() * 0.12})`;
    cCtx.fillRect(0, y, 36 + rand() * 44, 3 + rand() * 5);
  }
  // Crisp thin mortar joints between red and white painted concrete blocks
  cCtx.fillStyle = 'rgba(25,28,34,0.34)';
  cCtx.fillRect(0, 0, 512, 3);
  cCtx.fillRect(0, 254, 512, 4);
  cCtx.fillRect(0, 509, 512, 3);
  const curbMap = configureTexture(cCanvas, maxAnisotropy, true);

  const cw = 256;
  const ch = 256;
  const curbHeight = new Float32Array(cw * ch);
  for (let y = 0; y < ch; y++) {
    const isJoint = y < 2 || y >= 254 || Math.abs(y - 128) < 2;
    const shallowGroove = Math.sin((y / 32) * Math.PI * 2) * 0.18 + 0.5;
    for (let x = 0; x < cw; x++) {
      const edgeBevel = Math.min(1, Math.min(x, cw - 1 - x) / 14);
      const baseH = isJoint ? 0.25 : 0.45 + shallowGroove * 0.35;
      curbHeight[y * cw + x] = baseH * edgeBevel + (rand() - 0.5) * 0.035;
    }
  }
  const curbNormal = configureTexture(
    heightFieldToNormalCanvas(curbHeight, cw, ch, 1.55),
    maxAnisotropy,
    false,
  );

  // Curb Roughness Map (256x256: semi-matte painted concrete ~0.58 with rougher rubber-scuffed edge & joints ~0.88)
  const [curbRoughCanvas, curbRoughCtx] = makeCanvas(cw, ch);
  curbRoughCtx.fillStyle = '#9c9c9c'; // ~0.61 painted concrete
  curbRoughCtx.fillRect(0, 0, cw, ch);
  for (let i = 0; i < 3200; i++) {
    const x = rand() * cw;
    const y = rand() * ch;
    const g = 128 + Math.floor(rand() * 76);
    curbRoughCtx.fillStyle = `rgba(${g},${g},${g},0.35)`;
    curbRoughCtx.fillRect(x, y, 2, 2);
  }
  const edgeScuffGrad = curbRoughCtx.createLinearGradient(0, 0, 56, 0);
  edgeScuffGrad.addColorStop(0.0, 'rgba(224,224,224,0.72)');
  edgeScuffGrad.addColorStop(1.0, 'rgba(224,224,224,0.0)');
  curbRoughCtx.fillStyle = edgeScuffGrad;
  curbRoughCtx.fillRect(0, 0, 56, ch);
  curbRoughCtx.fillStyle = '#e0e0e0';
  curbRoughCtx.fillRect(0, 0, cw, 3);
  curbRoughCtx.fillRect(0, 127, cw, 3);
  curbRoughCtx.fillRect(0, ch - 3, cw, 3);
  const curbRoughness = configureTexture(curbRoughCanvas, maxAnisotropy, false);

  // 3. Light-Neutral Organic Alpine Grass/Moss/Soil Detail Map (512x512, seamless wrap)
  //    Multiplied by sunlit vertex colors so slopes stay naturally bright without muddy dark squares.
  const [gCanvas, gCtx] = makeCanvas(512, 512);
  gCtx.fillStyle = '#9cab8f';
  gCtx.fillRect(0, 0, 512, 512);
  // Seamless wrap-around organic moss, dry grass & earth patches
  for (let i = 0; i < 420; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 10 + rand() * 36;
    const tone = rand();
    gCtx.fillStyle =
      tone < 0.32
        ? 'rgba(116,134,102,0.22)'
        : tone < 0.64
          ? 'rgba(176,188,154,0.20)'
          : tone < 0.86
            ? 'rgba(190,178,136,0.18)'
            : 'rgba(148,140,122,0.16)';
    for (const ox of [-512, 0, 512]) {
      for (const oy of [-512, 0, 512]) {
        if (x + ox + r < 0 || x + ox - r > 512 || y + oy + r < 0 || y + oy - r > 512) continue;
        gCtx.beginPath();
        gCtx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        gCtx.fill();
      }
    }
  }
  // Fine organic grass blades, dry straw & tiny mineral specks (no stripes/grids)
  for (let i = 0; i < 24000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const pick = rand();
    if (pick < 0.14) {
      const e = 150 + Math.floor(rand() * 44);
      gCtx.fillStyle = `rgb(${e},${e - 4},${e - 12})`;
      gCtx.fillRect(x, y, 2, 2);
    } else if (pick < 0.28) {
      gCtx.fillStyle = `rgb(${182 + Math.floor(rand() * 30)},${174 + Math.floor(rand() * 24)},${128 + Math.floor(rand() * 22)})`;
      gCtx.fillRect(x, y, 1, 2);
    } else {
      const r = 128 + Math.floor(rand() * 46);
      const g = 148 + Math.floor(rand() * 48);
      const b = 112 + Math.floor(rand() * 38);
      gCtx.fillStyle = `rgb(${r},${g},${b})`;
      gCtx.fillRect(x, y, 1, 2);
    }
  }
  const grassMap = configureTexture(gCanvas, maxAnisotropy, true, 34, 34);

  // Seamless 4-octave periodic value-noise FBM terrain normal map (zero sine stripes / zero grids)
  const hashGrid = (ix: number, iy: number, period: number, salt: number): number => {
    const wx = ((ix % period) + period) % period;
    const wy = ((iy % period) + period) % period;
    let h = Math.imul(wx, 374761393) + Math.imul(wy, 668265263) + Math.imul(salt, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const periodicNoise = (u: number, v: number, period: number, salt: number): number => {
    const px = u * period;
    const py = v * period;
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const fx = px - x0;
    const fy = py - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = hashGrid(x0, y0, period, salt);
    const n10 = hashGrid(x0 + 1, y0, period, salt);
    const n01 = hashGrid(x0, y0 + 1, period, salt);
    const n11 = hashGrid(x0 + 1, y0 + 1, period, salt);
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };

  const tSize = 512;
  const terrHeight = new Float32Array(tSize * tSize);
  for (let y = 0; y < tSize; y++) {
    const v = y / tSize;
    for (let x = 0; x < tSize; x++) {
      const u = x / tSize;
      const o1 = periodicNoise(u, v, 6, 11);
      const o2 = periodicNoise(u, v, 14, 29);
      const o3 = periodicNoise(u, v, 30, 53);
      const o4 = periodicNoise(u, v, 64, 97);
      terrHeight[y * tSize + x] = o1 * 0.48 + o2 * 0.27 + o3 * 0.16 + o4 * 0.09;
    }
  }
  const terrainNormal = configureTexture(
    heightFieldToNormalCanvas(terrHeight, tSize, tSize, 1.1),
    maxAnisotropy,
    false,
    18,
    18,
  );

  // 4. Structured Natural Gravel Trap (Albedo 512px + subtle Normal 256px)
  const [grCanvas, grCtx] = makeCanvas(512, 512);
  grCtx.fillStyle = '#847968';
  grCtx.fillRect(0, 0, 512, 512);
  // Very subtle raked gravel furrows (natural, not harsh stripes)
  for (let x = 0; x < 512; x += 24) {
    grCtx.fillStyle = 'rgba(42,36,28,0.06)';
    grCtx.fillRect(x, 0, 6, 512);
    grCtx.fillStyle = 'rgba(182,172,154,0.05)';
    grCtx.fillRect(x + 9, 0, 5, 512);
  }
  // Multi-tone slate, warm quartz & limestone pebbles
  for (let i = 0; i < 24000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = rand();
    if (v < 0.25) {
      const d = 74 + Math.floor(rand() * 28);
      grCtx.fillStyle = `rgb(${d},${d - 2},${d - 5})`;
    } else if (v < 0.78) {
      const m = 114 + Math.floor(rand() * 34);
      grCtx.fillStyle = `rgb(${m},${m - 7},${m - 17})`;
    } else {
      const l = 148 + Math.floor(rand() * 30);
      grCtx.fillStyle = `rgb(${l},${l - 6},${l - 13})`;
    }
    const sz = rand() > 0.72 ? 2 : 1;
    grCtx.fillRect(x, y, sz, sz);
  }
  const gravelMap = configureTexture(grCanvas, maxAnisotropy, true);

  const gSize = 256;
  const gravHeight = new Float32Array(gSize * gSize);
  for (let y = 0; y < gSize; y++) {
    for (let x = 0; x < gSize; x++) {
      const furrow = Math.sin((x / 16) * Math.PI * 2) * 0.08;
      gravHeight[y * gSize + x] = 0.5 + furrow + (rand() - 0.5) * 0.28;
    }
  }
  const gravelNormal = configureTexture(
    heightFieldToNormalCanvas(gravHeight, gSize, gSize, 1.05),
    maxAnisotropy,
    false,
  );

  // 5. Checkered Start/Finish Strip
  const [sfCanvas, sfCtx] = makeCanvas(512, 128);
  const sq = 32;
  for (let y = 0; y < 128; y += sq) {
    for (let x = 0; x < 512; x += sq) {
      const dark = (x / sq + y / sq) % 2 === 0;
      sfCtx.fillStyle = dark ? '#11141a' : '#e2e6ed';
      sfCtx.fillRect(x, y, sq, sq);
    }
  }
  // Light tire scuffing
  for (let i = 0; i < 650; i++) {
    sfCtx.fillStyle = `rgba(16,18,22,${0.06 + rand() * 0.14})`;
    sfCtx.fillRect(rand() * 512, rand() * 128, 3, 2);
  }
  const startGridMap = configureTexture(sfCanvas, maxAnisotropy, true);
  startGridMap.wrapS = THREE.ClampToEdgeWrapping;
  startGridMap.wrapT = THREE.ClampToEdgeWrapping;

  // 6. Refined Start Gantry Motorsport Banner
  const [bnCanvas, bnCtx] = makeCanvas(1024, 192);
  const bnGrad = bnCtx.createLinearGradient(0, 0, 0, 192);
  bnGrad.addColorStop(0.0, '#10141d');
  bnGrad.addColorStop(0.5, '#19202e');
  bnGrad.addColorStop(1.0, '#0d1118');
  bnCtx.fillStyle = bnGrad;
  bnCtx.fillRect(0, 0, 1024, 192);
  bnCtx.fillStyle = '#c81e2d';
  bnCtx.fillRect(0, 0, 1024, 14);
  bnCtx.fillRect(0, 178, 1024, 14);
  bnCtx.fillStyle = '#f2b705';
  bnCtx.fillRect(0, 14, 1024, 5);
  bnCtx.fillRect(0, 173, 1024, 4);
  // Subtle diagonal speed stripes in corners
  bnCtx.fillStyle = 'rgba(200,30,45,0.22)';
  for (let k = 0; k < 3; k++) {
    const ox = 24 + k * 28;
    bnCtx.beginPath();
    bnCtx.moveTo(ox, 20);
    bnCtx.lineTo(ox + 16, 20);
    bnCtx.lineTo(ox - 10, 172);
    bnCtx.lineTo(ox - 26, 172);
    bnCtx.closePath();
    bnCtx.fill();
  }
  bnCtx.fillStyle = '#f5f8fc';
  bnCtx.font = 'italic 700 50px "Chakra Petch", sans-serif';
  bnCtx.textAlign = 'center';
  bnCtx.textBaseline = 'middle';
  bnCtx.fillText('APEX HORIZON  //  ALPINE GP', 512, 98);
  const gantryBannerMap = configureTexture(bnCanvas, maxAnisotropy, true);
  gantryBannerMap.wrapS = THREE.ClampToEdgeWrapping;
  gantryBannerMap.wrapT = THREE.ClampToEdgeWrapping;

  // 7. Sculpted 512x512 Underbody AO + Soft Penumbra + 4 Ultra-Dark Tire Contact Footprints
  const [shCanvas, shCtx] = makeCanvas(512, 512);
  shCtx.clearRect(0, 0, 512, 512);

  // Soft outer ambient-occlusion penumbra framing the full chassis footprint
  shCtx.save();
  shCtx.translate(256, 256);
  shCtx.scale(0.92, 1.06);
  const penumbra = shCtx.createRadialGradient(0, 0, 72, 0, 0, 232);
  penumbra.addColorStop(0.0, 'rgba(2, 4, 8, 0.90)');
  penumbra.addColorStop(0.45, 'rgba(2, 4, 8, 0.68)');
  penumbra.addColorStop(0.75, 'rgba(2, 4, 8, 0.28)');
  penumbra.addColorStop(1.0, 'rgba(2, 4, 8, 0.0)');
  shCtx.fillStyle = penumbra;
  shCtx.fillRect(-260, -260, 520, 520);
  shCtx.restore();

  // Helper for rounded-rect sculpted floorpan / belly AO
  const fillRoundRect = (x: number, y: number, w: number, h: number, r: number, style: string) => {
    shCtx.fillStyle = style;
    shCtx.beginPath();
    shCtx.moveTo(x + r, y);
    shCtx.lineTo(x + w - r, y);
    shCtx.quadraticCurveTo(x + w, y, x + w, y + r);
    shCtx.lineTo(x + w, y + h - r);
    shCtx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    shCtx.lineTo(x + r, y + h);
    shCtx.quadraticCurveTo(x, y + h, x, y + h - r);
    shCtx.lineTo(x, y + r);
    shCtx.quadraticCurveTo(x, y, x + r, y);
    shCtx.closePath();
    shCtx.fill();
  };

  // Grounded ambient-occlusion underbody silhouette + 4 compact tire-contact pads
  shCtx.save();
  // Wide soft outer ambient-occlusion penumbra (fades smoothly to 0 well inside canvas borders)
  shCtx.filter = 'blur(26px)';
  fillRoundRect(82, 48, 348, 416, 102, 'rgba(0, 0, 0, 0.36)');
  // Dense underbody AO core (side-skirts, floor pan, splitter & diffuser cavity)
  shCtx.filter = 'blur(12px)';
  fillRoundRect(108, 72, 296, 368, 68, 'rgba(0, 0, 0, 0.78)');
  // Deep tight center underfloor occlusion
  shCtx.filter = 'blur(6px)';
  fillRoundRect(136, 102, 240, 308, 48, 'rgba(0, 0, 0, 0.56)');
  shCtx.filter = 'none';
  shCtx.restore();

  // 4 precise tire contact footprints (FL, FR, RL, RR) with sharp rubber-to-asphalt core
  const pads: ReadonlyArray<[number, number, number]> = [
    [104, 126, 48],
    [408, 126, 48],
    [104, 386, 52],
    [408, 386, 52],
  ];
  for (const [px, py, rad] of pads) {
    shCtx.save();
    shCtx.translate(px, py);
    shCtx.scale(0.86, 1.50);
    const tg = shCtx.createRadialGradient(0, 0, 3, 0, 0, rad);
    tg.addColorStop(0.0, 'rgba(0, 0, 0, 0.96)');
    tg.addColorStop(0.45, 'rgba(0, 0, 0, 0.74)');
    tg.addColorStop(0.76, 'rgba(0, 0, 0, 0.28)');
    tg.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    shCtx.fillStyle = tg;
    shCtx.beginPath();
    shCtx.arc(0, 0, rad, 0, Math.PI * 2);
    shCtx.fill();
    shCtx.restore();
  }
  const contactShadowMap = configureTexture(shCanvas, 4, true);
  contactShadowMap.wrapS = THREE.ClampToEdgeWrapping;
  contactShadowMap.wrapT = THREE.ClampToEdgeWrapping;

  // 8. Galvanized Armco Steel Guardrail (Albedo + Corrugation Normal)
  const [brCanvas, brCtx] = makeCanvas(256, 128);
  const railBands: Array<[number, number, string]> = [
    [0, 16, '#c41e2b'],
    [16, 26, '#e3e8ef'],
    [26, 38, '#b9c3cf'],
    [38, 56, '#7a8594'],
    [56, 72, '#ced6e0'],
    [72, 92, '#697482'],
    [92, 110, '#a6b1be'],
    [110, 128, '#4e5662'],
  ];
  for (const [y0, y1, col] of railBands) {
    brCtx.fillStyle = col;
    brCtx.fillRect(0, y0, 256, y1 - y0);
  }
  brCtx.fillStyle = '#ebeff4';
  brCtx.fillRect(128, 0, 128, 16);
  // Subtle galvanized metal streaks & vertical seam bolts
  for (let i = 0; i < 650; i++) {
    brCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(15,20,28,0.09)';
    brCtx.fillRect(rand() * 256, 26 + rand() * 102, 10 + rand() * 20, 1);
  }
  brCtx.fillStyle = 'rgba(16,22,30,0.48)';
  brCtx.fillRect(0, 26, 4, 102);
  brCtx.fillRect(126, 26, 4, 102);
  const barrierMap = configureTexture(brCanvas, maxAnisotropy, true);

  const brH = new Float32Array(128 * 128);
  for (let y = 0; y < 128; y++) {
    const corr = y < 26 ? 0.5 : Math.sin(((y - 26) / 34) * Math.PI * 2) * 0.45 + 0.5;
    for (let x = 0; x < 128; x++) {
      brH[y * 128 + x] = corr + (rand() - 0.5) * 0.04;
    }
  }
  const barrierNormal = configureTexture(
    heightFieldToNormalCanvas(brH, 128, 128, 2.8),
    maxAnisotropy,
    false,
  );

  // 9. Wire-Mesh Catch Fence Alpha Texture (cutout alphaTest)
  const [fnCanvas, fnCtx] = makeCanvas(256, 256);
  fnCtx.clearRect(0, 0, 256, 256);
  fnCtx.strokeStyle = '#c5ced9';
  fnCtx.lineWidth = 4;
  const step = 32;
  for (let i = -256; i <= 512; i += step) {
    fnCtx.beginPath();
    fnCtx.moveTo(i, 0);
    fnCtx.lineTo(i + 256, 256);
    fnCtx.stroke();
    fnCtx.beginPath();
    fnCtx.moveTo(i, 256);
    fnCtx.lineTo(i + 256, 0);
    fnCtx.stroke();
  }
  // Horizontal reinforcement tension cables
  fnCtx.strokeStyle = '#d8e0ea';
  fnCtx.lineWidth = 5;
  for (const y of [4, 84, 170, 252]) {
    fnCtx.beginPath();
    fnCtx.moveTo(0, y);
    fnCtx.lineTo(256, y);
    fnCtx.stroke();
  }
  const fenceAlphaMap = configureTexture(fnCanvas, maxAnisotropy, true);

  // 10. Architectural Exposed Concrete PBR (512x512 Albedo + 256px Normal + Roughness)
  const [ccCanvas, ccCtx] = makeCanvas(512, 512);
  ccCtx.fillStyle = '#9ea5af';
  ccCtx.fillRect(0, 0, 512, 512);
  // Subtle board-formwork variation across panels
  for (let py = 0; py < 4; py++) {
    for (let px = 0; px < 4; px++) {
      const shade = 152 + Math.floor((rand() - 0.5) * 18);
      ccCtx.fillStyle = `rgb(${shade},${shade + 4},${shade + 9})`;
      ccCtx.fillRect(px * 128, py * 128, 126, 126);
      // Recessed formwork joints
      ccCtx.fillStyle = 'rgba(42,48,58,0.42)';
      ccCtx.fillRect(px * 128, py * 128 + 126, 128, 2);
      ccCtx.fillRect(px * 128 + 126, py * 128, 2, 128);
      // Tie-rod dimples (2x2 per panel)
      ccCtx.fillStyle = 'rgba(48,54,64,0.52)';
      for (const tx of [24, 104]) {
        for (const ty of [24, 104]) {
          ccCtx.beginPath();
          ccCtx.arc(px * 128 + tx, py * 128 + ty, 3, 0, Math.PI * 2);
          ccCtx.fill();
        }
      }
    }
  }
  for (let i = 0; i < 6500; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const d = rand() > 0.5 ? 255 : 35;
    ccCtx.fillStyle = `rgba(${d},${d},${d},${0.03 + rand() * 0.05})`;
    ccCtx.fillRect(x, y, 2, 2);
  }
  // Subtle ground-splash weathering gradient along bottom edge
  const dirtGrad = ccCtx.createLinearGradient(0, 385, 0, 512);
  dirtGrad.addColorStop(0.0, 'rgba(38,36,30,0.0)');
  dirtGrad.addColorStop(1.0, 'rgba(38,36,30,0.44)');
  ccCtx.fillStyle = dirtGrad;
  ccCtx.fillRect(0, 385, 512, 127);
  const concreteMap = configureTexture(ccCanvas, maxAnisotropy, true, 4, 1);

  const ccSize = 256;
  const ccH = new Float32Array(ccSize * ccSize);
  for (let y = 0; y < ccSize; y++) {
    for (let x = 0; x < ccSize; x++) {
      const seam = x % 64 < 2 || y % 64 < 2 ? -0.35 : 0;
      ccH[y * ccSize + x] = 0.65 + seam + (rand() - 0.5) * 0.09;
    }
  }
  const concreteNormal = configureTexture(
    heightFieldToNormalCanvas(ccH, ccSize, ccSize, 1.8),
    maxAnisotropy,
    false,
    4,
    1,
  );

  const [crCanvas, crCtx] = makeCanvas(256, 256);
  crCtx.fillStyle = '#dedede'; // ~0.87 matte concrete
  crCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    const g = 200 + Math.floor(rand() * 44);
    crCtx.fillStyle = `rgba(${g},${g},${g},0.35)`;
    crCtx.fillRect(rand() * 256, rand() * 256, 3, 3);
  }
  const dampGrad = crCtx.createLinearGradient(0, 195, 0, 256);
  dampGrad.addColorStop(0.0, 'rgba(120,120,120,0.0)');
  dampGrad.addColorStop(1.0, 'rgba(120,120,120,0.38)');
  crCtx.fillStyle = dampGrad;
  crCtx.fillRect(0, 195, 256, 61);
  const concreteRoughness = configureTexture(crCanvas, maxAnisotropy, false, 4, 1);

  // 10b. Pit Building Architectural Brushed Aluminum Cassette Cladding PBR
  const [faCanvas, faCtx] = makeCanvas(512, 512);
  faCtx.fillStyle = '#9aa3b0';
  faCtx.fillRect(0, 0, 512, 512);
  for (let py = 0; py < 8; py++) {
    for (let px = 0; px < 4; px++) {
      const shade = 148 + Math.floor((rand() - 0.5) * 18);
      faCtx.fillStyle = `rgb(${shade},${shade + 4},${shade + 9})`;
      faCtx.fillRect(px * 128 + 2, py * 64 + 2, 124, 60);
      // Recessed shadow joints
      faCtx.fillStyle = '#333b48';
      faCtx.fillRect(px * 128, py * 64 + 62, 128, 2);
      faCtx.fillRect(px * 128 + 126, py * 64, 2, 64);
      // Highlight bevel
      faCtx.fillStyle = 'rgba(235,242,250,0.16)';
      faCtx.fillRect(px * 128 + 2, py * 64 + 2, 124, 2);
    }
  }
  for (let i = 0; i < 4200; i++) {
    faCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(20,25,32,0.06)';
    faCtx.fillRect(rand() * 512, rand() * 512, 14, 1);
  }
  const facadeMap = configureTexture(faCanvas, maxAnisotropy, true, 6, 1);

  const faSize = 256;
  const faH = new Float32Array(faSize * faSize);
  for (let y = 0; y < faSize; y++) {
    const sy = y % 32;
    for (let x = 0; x < faSize; x++) {
      const sx = x % 64;
      const joint = sy < 2 || sx < 2 ? -0.55 : sy === 2 || sx === 2 ? -0.18 : 0;
      faH[y * faSize + x] = 0.72 + joint + (rand() - 0.5) * 0.025;
    }
  }
  const facadeNormal = configureTexture(
    heightFieldToNormalCanvas(faH, faSize, faSize, 2.2),
    maxAnisotropy,
    false,
    6,
    1,
  );

  const [frCanvas, frCtx] = makeCanvas(256, 256);
  frCtx.fillStyle = '#5c5c5c'; // ~0.36 satin brushed aluminum
  frCtx.fillRect(0, 0, 256, 256);
  for (let py = 0; py < 8; py++) {
    for (let px = 0; px < 4; px++) {
      const g = 68 + Math.floor(rand() * 44); // 0.27..0.44
      frCtx.fillStyle = `rgb(${g},${g},${g})`;
      frCtx.fillRect(px * 64 + 1, py * 32 + 1, 62, 30);
    }
  }
  const facadeRoughness = configureTexture(frCanvas, maxAnisotropy, false, 6, 1);

  // 11. Pit Garage Corrugated Steel Roller Door (Albedo + Normal)
  const [rdCanvas, rdCtx] = makeCanvas(256, 256);
  rdCtx.fillStyle = '#38404d';
  rdCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 244; y += 14) {
    rdCtx.fillStyle = '#556071';
    rdCtx.fillRect(0, y, 256, 6);
    rdCtx.fillStyle = '#363e4b';
    rdCtx.fillRect(0, y + 6, 256, 5);
    rdCtx.fillStyle = '#181c23';
    rdCtx.fillRect(0, y + 11, 256, 3);
  }
  rdCtx.fillStyle = '#101318';
  rdCtx.fillRect(0, 240, 256, 16);
  const rollerDoorMap = configureTexture(rdCanvas, maxAnisotropy, true);

  const rdW = 128;
  const rdH = 256;
  const rdHeight = new Float32Array(rdW * rdH);
  for (let y = 0; y < rdH; y++) {
    const slat = Math.sin(((y % 14) / 14) * Math.PI * 2) * 0.45 + 0.5;
    for (let x = 0; x < rdW; x++) {
      rdHeight[y * rdW + x] = y > 240 ? 0.2 : slat;
    }
  }
  const rollerDoorNormal = configureTexture(
    heightFieldToNormalCanvas(rdHeight, rdW, rdH, 2.6),
    maxAnisotropy,
    false,
  );

  // 11b. VIP Gallery & Race Control Recessed Parallax Interior Texture (1024x256)
  const [piCanvas, piCtx] = makeCanvas(1024, 256);
  piCtx.fillStyle = '#0e131b';
  piCtx.fillRect(0, 0, 1024, 256);
  // Subtle rear wall paneling
  for (let x = 0; x < 1024; x += 128) {
    piCtx.fillStyle = x % 256 === 0 ? '#161d28' : '#121822';
    piCtx.fillRect(x + 8, 0, 112, 256);
    // Structural dark columns
    piCtx.fillStyle = '#090c11';
    piCtx.fillRect(x, 0, 10, 256);
    // Warm recessed ceiling light strip
    piCtx.fillStyle = '#ffe4b3';
    piCtx.fillRect(x + 28, 18, 72, 10);
    // Soft ambient warm wash below light strip
    const wash = piCtx.createLinearGradient(0, 28, 0, 130);
    wash.addColorStop(0.0, 'rgba(255,214,148,0.28)');
    wash.addColorStop(1.0, 'rgba(255,214,148,0.0)');
    piCtx.fillStyle = wash;
    piCtx.fillRect(x + 12, 28, 104, 102);

    // Desk / hospitality table silhouette
    piCtx.fillStyle = '#1c2430';
    piCtx.fillRect(x + 20, 190, 88, 14);
    piCtx.fillStyle = '#0d1118';
    piCtx.fillRect(x + 26, 204, 76, 52);

    // Glowing telemetry monitors & race-control wall displays
    const monColor = (x / 128) % 3 === 0 ? '#38bdf8' : (x / 128) % 3 === 1 ? '#f5b82e' : '#34d399';
    piCtx.fillStyle = monColor;
    piCtx.fillRect(x + 30, 132, 34, 24);
    piCtx.fillStyle = '#93c5fd';
    piCtx.fillRect(x + 70, 136, 26, 20);
    // Faint scan/data bars inside monitors
    piCtx.fillStyle = 'rgba(8,14,22,0.55)';
    piCtx.fillRect(x + 33, 139, 28, 2);
    piCtx.fillRect(x + 33, 146, 20, 2);
  }
  const pitInteriorMap = configureTexture(piCanvas, maxAnisotropy, true);
  pitInteriorMap.wrapS = THREE.ClampToEdgeWrapping;
  pitInteriorMap.wrapT = THREE.ClampToEdgeWrapping;

  // 12. Numbered Pit Bay Header Signboard (BOX 01 .. BOX 08, 2048x128)
  const [psCanvas, psCtx] = makeCanvas(2048, 128);
  psCtx.fillStyle = '#10151f';
  psCtx.fillRect(0, 0, 2048, 128);
  psCtx.fillStyle = '#c81e2d';
  psCtx.fillRect(0, 0, 2048, 10);
  const teams = [
    ['BOX 01', 'APEX RACING', '#e02438'],
    ['BOX 02', 'SCUDERIA ALPINA', '#dc2626'],
    ['BOX 03', 'SQUADRA CORSE', '#f2b705'],
    ['BOX 04', 'GAZOO GT300', '#e2e8f0'],
    ['BOX 05', 'MISSION MS', '#3b82f6'],
    ['BOX 06', 'KRONOS GT', '#0fa3a0'],
    ['BOX 07', 'AERO WORKS', '#f97316'],
    ['BOX 08', 'ALPINE GP', '#38bdf8'],
  ] as const;
  const bayW = 2048 / teams.length;
  teams.forEach(([num, label, accent], idx) => {
    const x0 = idx * bayW;
    if (idx > 0) {
      psCtx.fillStyle = '#2d3748';
      psCtx.fillRect(x0 - 2, 10, 4, 118);
    }
    psCtx.fillStyle = accent;
    psCtx.fillRect(x0 + 10, 24, 90, 78);
    psCtx.fillStyle = '#0c0f16';
    psCtx.font = '700 24px "Chakra Petch", sans-serif';
    psCtx.textAlign = 'center';
    psCtx.textBaseline = 'middle';
    psCtx.fillText(num, x0 + 55, 64);

    psCtx.fillStyle = '#f1f5f9';
    psCtx.font = '700 18px "Chakra Petch", sans-serif';
    psCtx.textAlign = 'left';
    psCtx.fillText(label, x0 + 112, 64);
  });
  const pitSignMap = configureTexture(psCanvas, maxAnisotropy, true);
  pitSignMap.wrapS = THREE.ClampToEdgeWrapping;
  pitSignMap.wrapT = THREE.ClampToEdgeWrapping;

  // 12b. Race Control Tower Signboard (1024x160)
  const [rcCanvas, rcCtx] = makeCanvas(1024, 160);
  const rcGrad = rcCtx.createLinearGradient(0, 0, 0, 160);
  rcGrad.addColorStop(0.0, '#10151f');
  rcGrad.addColorStop(1.0, '#090d14');
  rcCtx.fillStyle = rcGrad;
  rcCtx.fillRect(0, 0, 1024, 160);
  rcCtx.fillStyle = '#c81e2d';
  rcCtx.fillRect(0, 0, 1024, 14);
  rcCtx.fillStyle = '#f5b82e';
  rcCtx.fillRect(0, 14, 1024, 6);
  rcCtx.fillRect(0, 148, 1024, 12);
  rcCtx.fillStyle = '#f8fafc';
  rcCtx.font = 'italic 700 54px "Chakra Petch", sans-serif';
  rcCtx.textAlign = 'center';
  rcCtx.textBaseline = 'middle';
  rcCtx.fillText('ALPINE GP  //  RACE CONTROL', 512, 86);
  const raceControlBannerMap = configureTexture(rcCanvas, maxAnisotropy, true);
  raceControlBannerMap.wrapS = THREE.ClampToEdgeWrapping;
  raceControlBannerMap.wrapT = THREE.ClampToEdgeWrapping;

  // 13. Braking Distance Marker Boards (200m / 100m / 50m)
  const brakeBoard200 = configureTexture(makeBrakingBoardCanvas(200, 3), maxAnisotropy, true);
  brakeBoard200.wrapS = THREE.ClampToEdgeWrapping;
  brakeBoard200.wrapT = THREE.ClampToEdgeWrapping;
  const brakeBoard100 = configureTexture(makeBrakingBoardCanvas(100, 2), maxAnisotropy, true);
  brakeBoard100.wrapS = THREE.ClampToEdgeWrapping;
  brakeBoard100.wrapT = THREE.ClampToEdgeWrapping;
  const brakeBoard50 = configureTexture(makeBrakingBoardCanvas(50, 1), maxAnisotropy, true);
  brakeBoard50.wrapS = THREE.ClampToEdgeWrapping;
  brakeBoard50.wrapT = THREE.ClampToEdgeWrapping;

  // 14. High-contrast Motorsport Corner Directional Chevron (>>>)
  const [chCanvas, chCtx] = makeCanvas(256, 128);
  chCtx.fillStyle = '#12161f';
  chCtx.fillRect(0, 0, 256, 128);
  chCtx.fillStyle = '#f5b82e';
  for (const ox of [16, 102, 188]) {
    chCtx.beginPath();
    chCtx.moveTo(ox, 16);
    chCtx.lineTo(ox + 36, 16);
    chCtx.lineTo(ox + 68, 64);
    chCtx.lineTo(ox + 36, 112);
    chCtx.lineTo(ox, 112);
    chCtx.lineTo(ox + 32, 64);
    chCtx.closePath();
    chCtx.fill();
  }
  chCtx.strokeStyle = '#e5e9f0';
  chCtx.lineWidth = 6;
  chCtx.strokeRect(3, 3, 250, 122);
  const chevronMap = configureTexture(chCanvas, maxAnisotropy, true);
  chevronMap.wrapS = THREE.ClampToEdgeWrapping;
  chevronMap.wrapT = THREE.ClampToEdgeWrapping;

  // 13. Alpha-Cutout Alpine Spruce / Conifer Card (512x512)
  const [cfCanvas, cfCtx] = makeCanvas(512, 512);
  cfCtx.clearRect(0, 0, 512, 512);
  // Dark tapered central trunk
  cfCtx.fillStyle = '#2a1f16';
  cfCtx.beginPath();
  cfCtx.moveTo(243, 512);
  cfCtx.lineTo(269, 512);
  cfCtx.lineTo(259, 44);
  cfCtx.lineTo(253, 44);
  cfCtx.closePath();
  cfCtx.fill();

  // ~20 irregular drooping feathered bough whorls from bottom to apex
  const boughTiers = 20;
  for (let t = 0; t < boughTiers; t++) {
    const frac = t / (boughTiers - 1); // 0 bottom .. 1 top
    const yBase = 468 - frac * 424;
    const span = (198 * Math.pow(1 - frac, 0.78) + 18) * (0.86 + rand() * 0.28);
    const branchCount = Math.max(5, Math.round(14 - frac * 8));

    for (let s = 0; s < branchCount; s++) {
      const side = s % 2 === 0 ? -1 : 1;
      const reach = span * (0.35 + 0.65 * rand());
      const droop = 18 + (1 - frac) * 32 + rand() * 14;
      const bx = 256 + side * reach;
      const by = yBase + droop * (reach / Math.max(20, span));
      const thickness = (12 + (1 - frac) * 18) * (0.75 + rand() * 0.45);

      // Layered needle clusters along each drooping branch
      const segs = 7;
      for (let k = 0; k < segs; k++) {
        const u = k / (segs - 1);
        const cx = 256 + (bx - 256) * u + (rand() - 0.5) * 10;
        const cy = yBase + (by - yBase) * u + (rand() - 0.5) * 9;
        const r = thickness * (1.0 - u * 0.35) * (0.7 + rand() * 0.5);

        const col =
          u < 0.35
            ? '#1d3820'
            : u < 0.72
              ? '#2b4f2e'
              : '#436b3b';
        cfCtx.fillStyle = col;
        // Jagged feathered needle cluster
        for (let n = 0; n < 9; n++) {
          const ang = (n / 9) * Math.PI * 2 + rand() * 0.5;
          const len = r * (0.75 + rand() * 0.75);
          cfCtx.beginPath();
          cfCtx.moveTo(cx, cy);
          cfCtx.lineTo(cx + Math.cos(ang - 0.28) * len * 0.6, cy + Math.sin(ang - 0.28) * len * 0.6);
          cfCtx.lineTo(cx + Math.cos(ang) * len * 1.25, cy + Math.sin(ang) * len * 1.25 + 3);
          cfCtx.lineTo(cx + Math.cos(ang + 0.28) * len * 0.6, cy + Math.sin(ang + 0.28) * len * 0.6);
          cfCtx.closePath();
          cfCtx.fill();
        }
      }
    }
  }
  const coniferCardMap = configureTexture(cfCanvas, maxAnisotropy, true);
  coniferCardMap.wrapS = THREE.ClampToEdgeWrapping;
  coniferCardMap.wrapT = THREE.ClampToEdgeWrapping;

  // 14. Alpha-Cutout Low Alpine Scrub / Bush Card (256x256)
  const [sbCanvas, sbCtx] = makeCanvas(256, 256);
  sbCtx.clearRect(0, 0, 256, 256);
  sbCtx.strokeStyle = '#31261b';
  sbCtx.lineWidth = 4;
  for (let i = 0; i < 8; i++) {
    const ang = -Math.PI * 0.5 + (i - 3.5) * 0.28 + (rand() - 0.5) * 0.12;
    const len = 85 + rand() * 85;
    sbCtx.beginPath();
    sbCtx.moveTo(128, 252);
    sbCtx.quadraticCurveTo(128 + Math.cos(ang) * len * 0.45, 252 + Math.sin(ang) * len * 0.5, 128 + Math.cos(ang) * len, 252 + Math.sin(ang) * len);
    sbCtx.stroke();
  }
  const bushCols = ['#20361b', '#2d4924', '#3f5c2d', '#546635', '#4b4d2b'];
  for (let i = 0; i < 140; i++) {
    const ang = rand() * Math.PI;
    const rad = Math.pow(rand(), 0.62) * 102;
    const cx = 128 + Math.cos(ang) * rad * 1.08;
    const cy = 224 - Math.sin(ang) * rad * 1.48;
    const r = 7 + rand() * 14;
    sbCtx.fillStyle = bushCols[Math.floor(rand() * bushCols.length)];
    sbCtx.beginPath();
    sbCtx.ellipse(cx, cy, r, r * 0.72, rand() * Math.PI, 0, Math.PI * 2);
    sbCtx.fill();
  }
  const shrubCardMap = configureTexture(sbCanvas, maxAnisotropy, true);
  shrubCardMap.wrapS = THREE.ClampToEdgeWrapping;
  shrubCardMap.wrapT = THREE.ClampToEdgeWrapping;

  // 15. Alpha-Cutout Roadside Grass Tuft Card (256x256)
  const [gtCanvas, gtCtx] = makeCanvas(256, 256);
  gtCtx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 52; i++) {
    const baseX = 76 + rand() * 104;
    const lean = (baseX - 128) * 0.85 + (rand() - 0.5) * 58;
    const h = 95 + rand() * 142;
    const w = 3 + rand() * 4;
    const dry = rand() > 0.72;
    gtCtx.fillStyle = dry
      ? (rand() > 0.5 ? '#8f8448' : '#736c3e')
      : (rand() > 0.5 ? '#355728' : '#4a6e34');
    gtCtx.beginPath();
    gtCtx.moveTo(baseX - w, 256);
    gtCtx.quadraticCurveTo(baseX + lean * 0.45, 256 - h * 0.58, baseX + lean, 256 - h);
    gtCtx.quadraticCurveTo(baseX + lean * 0.45 + w * 0.7, 256 - h * 0.58, baseX + w, 256);
    gtCtx.closePath();
    gtCtx.fill();
  }
  const grassTuftMap = configureTexture(gtCanvas, maxAnisotropy, true);
  grassTuftMap.wrapS = THREE.ClampToEdgeWrapping;
  grassTuftMap.wrapT = THREE.ClampToEdgeWrapping;

  const all = [
    asphaltMap,
    asphaltNormal,
    asphaltRoughness,
    curbMap,
    curbNormal,
    curbRoughness,
    grassMap,
    terrainNormal,
    gravelMap,
    gravelNormal,
    startGridMap,
    gantryBannerMap,
    contactShadowMap,
    barrierMap,
    barrierNormal,
    fenceAlphaMap,
    facadeMap,
    facadeNormal,
    facadeRoughness,
    concreteMap,
    concreteNormal,
    concreteRoughness,
    rollerDoorMap,
    rollerDoorNormal,
    pitInteriorMap,
    pitSignMap,
    raceControlBannerMap,
    brakeBoard200,
    brakeBoard100,
    brakeBoard50,
    chevronMap,
    coniferCardMap,
    shrubCardMap,
    grassTuftMap,
  ];

  return {
    asphaltMap,
    asphaltNormal,
    asphaltRoughness,
    curbMap,
    curbNormal,
    curbRoughness,
    grassMap,
    terrainNormal,
    gravelMap,
    gravelNormal,
    startGridMap,
    gantryBannerMap,
    contactShadowMap,
    barrierMap,
    barrierNormal,
    fenceAlphaMap,
    facadeMap,
    facadeNormal,
    facadeRoughness,
    concreteMap,
    concreteNormal,
    concreteRoughness,
    rollerDoorMap,
    rollerDoorNormal,
    pitInteriorMap,
    pitSignMap,
    raceControlBannerMap,
    brakeBoard200,
    brakeBoard100,
    brakeBoard50,
    chevronMap,
    coniferCardMap,
    shrubCardMap,
    grassTuftMap,
    dispose: () => {
      for (const tex of all) tex.dispose();
    },
  };
}

let cachedMetallicFlakeNormal: THREE.CanvasTexture | null = null;

/**
 * Generates and caches a seamless 256×256 tiled metallic-flake normal map (GT7 clearcoat sparkle).
 * Perturbs normals subtly around flat (128, 128, 255) so sunlit paint shimmers naturally at low normalScale (~0.04).
 */
export function getSharedMetallicFlakeNormalMap(): THREE.CanvasTexture | null {
  if (cachedMetallicFlakeNormal) return cachedMetallicFlakeNormal;
  if (typeof document === 'undefined') return null;

  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  let seed = 7331;
  const rng = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    // Sparse bright micro-flakes tilted in random directions
    const isFlake = rng() < 0.34;
    const nx = isFlake ? (rng() - 0.5) * 0.72 : (rng() - 0.5) * 0.08;
    const ny = isFlake ? (rng() - 0.5) * 0.72 : (rng() - 0.5) * 0.08;
    const nz = Math.sqrt(Math.max(0.2, 1 - nx * nx - ny * ny));
    data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
    data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    data[idx + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(18, 18);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedMetallicFlakeNormal = tex;
  return tex;
}
