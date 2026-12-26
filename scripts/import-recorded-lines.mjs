import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

await MeshoptDecoder.ready;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

const ROOT = process.cwd();
const OUT_TS = path.join(ROOT, 'src/sim/glbCircuitLines.ts');
const SCRATCH_DIR =
  '/Users/iljareimchen/.gemini/antigravity/brain/86e6df13-fff7-41e5-b479-de5cc67df592/scratch';
const WRITE_PNGS = process.argv.includes('--png');
const TARGET_SPACING_M = 7.0;

const JOBS = [
  {
    id: 'spa',
    jsonPath: '/Users/iljareimchen/Downloads/apex-line-spa.json',
    glbPath: path.join(ROOT, 'public/models/spa_2009.glb'),
    spawn: { x: -91.82, y: 4.53, z: -748.91, heading: 0.738 },
    isAsphalt: (m) => /^(asph|groove|line|road-ext)/i.test(m),
    isCurb: (m) => /^(kerb|curb)/i.test(m),
    isGround: (m) => /^(asph|groove|line|road-ext|kerb|curb|sand|grass|carpet|top-ext|sbancamento)/i.test(m),
    zooms: [
      { name: 'spa_eau_rouge.png', cx: 145, cz: -490, half: 110 },
      { name: 'spa_les_combes.png', cx: 520, cz: 790, half: 160 },
      { name: 'spa_bus_stop_start.png', cx: -195, cz: -840, half: 185 },
    ],
  },
  {
    id: 'hungaroring',
    jsonPath: '/Users/iljareimchen/Downloads/apex-line-hungaroring.json',
    glbPath: path.join(ROOT, 'public/models/hungaroring_2020.glb'),
    spawn: { x: -222.0, y: 37.86, z: 382.6, heading: 0.89 },
    isAsphalt: (m) =>
      /^drs_floor_a_01\.001_(76|14|46|11|78|10|3|18|31)$/.test(m),
    isCurb: (m) => /^drs_floor_a_01\.001_(2|56|6)$/.test(m),
    isGround: (m) =>
      /^drs_floor_a_01\.001_(76|14|46|11|78|10|3|18|31|2|56|6|75|73|13|19|74)$/.test(m) ||
      m === 'Merged_materials',
    zooms: [
      { name: 'hungaroring_start_t1.png', cx: -90, cz: 460, half: 190 },
      { name: 'hungaroring_chicane.png', cx: 295, cz: -230, half: 140 },
    ],
  },
  {
    id: 'imola',
    jsonPath: '/Users/iljareimchen/Downloads/apex-line-imola.json',
    glbPath: path.join(ROOT, 'public/models/imola_2024.glb'),
    spawn: { x: 203.7, y: -14.23, z: -384.6, heading: -1.633 },
    isAsphalt: (m) =>
      /^(asphalt|asph_old|groove|white_line|redline|starts|pit_conc|imola_paint|marbles|tyres_add2)/i.test(m),
    isCurb: (m) => /^(curbs|curb_green)/i.test(m),
    isGround: (m) =>
      /^(asphalt|asph_old|groove|white_line|redline|starts|pit_conc|imola_paint|marbles|tyres_add2|curbs|curb_green|sand|grass|green\.|brd\.|top_ext|imola_[abcd])/i.test(m),
    zooms: [
      { name: 'imola_variante_alta.png', cx: 245, cz: -18, half: 150 },
      { name: 'imola_rivazza_start.png', cx: 520, cz: -380, half: 240 },
    ],
  },
];

// --- Math helpers ---
function multMat4(a, b) {
  const out = new Float64Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[0 * 4 + r] * b[c * 4 + 0] +
        a[1 * 4 + r] * b[c * 4 + 1] +
        a[2 * 4 + r] * b[c * 4 + 2] +
        a[3 * 4 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleClosedCatmullRom(pts, u) {
  const n = pts.length;
  const wrapped = ((u % 1) + 1) % 1;
  const scaled = wrapped * n;
  const i1 = Math.floor(scaled) % n;
  const f = scaled - Math.floor(scaled);
  const p0 = pts[(i1 - 1 + n) % n];
  const p1 = pts[i1];
  const p2 = pts[(i1 + 1) % n];
  const p3 = pts[(i1 + 2) % n];
  return {
    x: catmullRom(p0.x, p1.x, p2.x, p3.x, f),
    y: catmullRom(p0.y, p1.y, p2.y, p3.y, f),
    z: catmullRom(p0.z, p1.z, p2.z, p3.z, f),
  };
}

function resampleClosedUniform(pts, targetSpacingM) {
  const lutCount = Math.max(pts.length * 8, 2400);
  const raw = new Array(lutCount + 1);
  const cum = new Float64Array(lutCount + 1);
  for (let i = 0; i <= lutCount; i++) {
    raw[i] = sampleClosedCatmullRom(pts, i / lutCount);
    if (i > 0) {
      cum[i] =
        cum[i - 1] +
        Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y, raw[i].z - raw[i - 1].z);
    }
  }
  const totalLen = cum[lutCount];
  const outCount = Math.max(60, Math.round(totalLen / targetSpacingM));
  const out = new Array(outCount);
  for (let i = 0; i < outCount; i++) {
    const targetLen = (i / outCount) * totalLen;
    let lo = 0;
    let hi = lutCount;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= targetLen) lo = mid;
      else hi = mid;
    }
    const seg = Math.max(1e-6, cum[hi] - cum[lo]);
    const alpha = (targetLen - cum[lo]) / seg;
    const a = raw[lo];
    const b = raw[hi];
    out[i] = {
      x: a.x + (b.x - a.x) * alpha,
      y: a.y + (b.y - a.y) * alpha,
      z: a.z + (b.z - a.z) * alpha,
    };
  }
  return { pts: out, totalLen };
}

function taubinStepXZ(pts, weight) {
  const n = pts.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const avgX = 0.5 * (prev.x + next.x);
    const avgZ = 0.5 * (prev.z + next.z);
    out[i] = {
      x: curr.x + weight * (avgX - curr.x),
      y: curr.y,
      z: curr.z + weight * (avgZ - curr.z),
    };
  }
  return out;
}

function optimizeClosedLine(rawPts, spawn) {
  // 1. Clean consecutive duplicates closer than 2.0 m in XZ
  const dedup = [];
  for (const p of rawPts) {
    if (
      dedup.length === 0 ||
      Math.hypot(p.x - dedup[dedup.length - 1].x, p.z - dedup[dedup.length - 1].z) >= 2.0
    ) {
      dedup.push({ x: p.x, y: p.y, z: p.z });
    }
  }

  // 2. Seamless loop closure: detect overlapped tail or clean gap
  const n0 = dedup.length;
  const searchStart = Math.floor(n0 * 0.72);
  let bestTailIdx = n0 - 1;
  let bestTailDist = Infinity;
  for (let i = searchStart; i < n0; i++) {
    const d = Math.hypot(dedup[i].x - dedup[0].x, dedup[i].z - dedup[0].z);
    if (d < bestTailDist) {
      bestTailDist = d;
      bestTailIdx = i;
    }
  }

  let closed;
  let closureInfo;
  if (bestTailIdx < n0 - 1 && bestTailDist < 15.0) {
    // Trim overlapped tail; drop bestTailIdx if very close to pts[0] to prevent double point
    const endExclusive = bestTailDist < 3.5 ? bestTailIdx : bestTailIdx + 1;
    closed = dedup.slice(0, endExclusive);
    closureInfo = `trimmed overlap (${n0 - endExclusive} pts removed, bestTailIdx=${bestTailIdx}/${n0 - 1}, tailDist=${bestTailDist.toFixed(2)}m)`;
  } else {
    closed = dedup.slice();
    const endDist = Math.hypot(closed[closed.length - 1].x - closed[0].x, closed[closed.length - 1].z - closed[0].z);
    closureInfo = `direct close via Catmull-Rom (endGap=${endDist.toFixed(2)}m)`;
  }

  // Smoothly remove any tiny seam step over 8 points around index 0 (cosine blend)
  const nc = closed.length;
  const seamWin = Math.min(8, Math.floor(nc / 20));
  const smoothedSeam = closed.map((p) => ({ ...p }));
  for (let k = -seamWin; k <= seamWin; k++) {
    const idx = (k + nc) % nc;
    const w = 0.5 * (1 + Math.cos((Math.PI * k) / (seamWin + 1))); // 1 at seam, 0 at edge
    const pPrev = closed[(idx - 1 + nc) % nc];
    const pNext = closed[(idx + 1) % nc];
    smoothedSeam[idx].x += w * 0.5 * (0.5 * (pPrev.x + pNext.x) - closed[idx].x);
    smoothedSeam[idx].z += w * 0.5 * (0.5 * (pPrev.z + pNext.z) - closed[idx].z);
  }
  closed = smoothedSeam;

  // 3. Initial uniform Catmull-Rom resampling (~7.0 m spacing)
  let { pts } = resampleClosedUniform(closed, TARGET_SPACING_M);

  // 4. 3 passes of zero-shrinkage Taubin smoothing (λ = +0.34, μ = -0.355)
  for (let pass = 0; pass < 3; pass++) {
    pts = taubinStepXZ(pts, 0.34);
    pts = taubinStepXZ(pts, -0.355);
  }

  // 5. Final uniform Catmull-Rom resampling (~7.0 m spacing)
  const finalRes = resampleClosedUniform(pts, TARGET_SPACING_M);
  pts = finalRes.pts;
  const totalLen = finalRes.totalLen;

  // 6. Rotate so index 0 is nearest spawnSeed and verify direction matches spawn.heading
  let bestSpawnIdx = 0;
  let bestSpawnDist = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - spawn.x, pts[i].z - spawn.z);
    if (d < bestSpawnDist) {
      bestSpawnDist = d;
      bestSpawnIdx = i;
    }
  }
  pts = [...pts.slice(bestSpawnIdx), ...pts.slice(0, bestSpawnIdx)];

  const fwdX = Math.sin(spawn.heading);
  const fwdZ = Math.cos(spawn.heading);
  const t0x = pts[1].x - pts[pts.length - 1].x;
  const t0z = pts[1].z - pts[pts.length - 1].z;
  const t0Len = Math.hypot(t0x, t0z) || 1;
  let dirDot = (t0x * fwdX + t0z * fwdZ) / t0Len;
  if (dirDot < 0) {
    pts = [pts[0], ...pts.slice(1).reverse()];
    const rt0x = pts[1].x - pts[pts.length - 1].x;
    const rt0z = pts[1].z - pts[pts.length - 1].z;
    const rt0Len = Math.hypot(rt0x, rt0z) || 1;
    dirDot = (rt0x * fwdX + rt0z * fwdZ) / rt0Len;
  }

  // Compute max/avg XZ deviation from raw recorded polyline segments
  let maxDev = 0;
  let sumDev = 0;
  for (const p of pts) {
    let bestD2 = Infinity;
    for (let i = 0; i < rawPts.length - 1; i++) {
      const a = rawPts[i];
      const b = rawPts[i + 1];
      const sx = b.x - a.x;
      const sz = b.z - a.z;
      const sl2 = sx * sx + sz * sz || 1;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * sx + (p.z - a.z) * sz) / sl2));
      const dx = p.x - (a.x + sx * t);
      const dz = p.z - (a.z + sz * t);
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) bestD2 = d2;
    }
    const d = Math.sqrt(bestD2);
    sumDev += d;
    if (d > maxDev) maxDev = d;
  }

  return {
    pts,
    totalLen,
    closureInfo,
    spawnDist: bestSpawnDist,
    dirDot,
    maxDev,
    avgDev: sumDev / pts.length,
  };
}

// --- GLB Ground Triangle Grid ---
const CELL = 10;
function cellKey(cx, cz) {
  return `${cx},${cz}`;
}

async function buildGroundGrid(job) {
  const doc = await io.read(job.glbPath);
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const asphaltGrid = new Map();
  const groundGrid = new Map();
  const asphaltTris = [];
  const curbTris = [];

  function addTri(map, tri) {
    const minCx = Math.floor(Math.min(tri[0], tri[3], tri[6]) / CELL);
    const maxCx = Math.floor(Math.max(tri[0], tri[3], tri[6]) / CELL);
    const minCz = Math.floor(Math.min(tri[2], tri[5], tri[8]) / CELL);
    const maxCz = Math.floor(Math.max(tri[2], tri[5], tri[8]) / CELL);
    if ((maxCx - minCx) * (maxCz - minCz) > 120) return;
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const k = cellKey(cx, cz);
        let arr = map.get(k);
        if (!arr) {
          arr = [];
          map.set(k, arr);
        }
        arr.push(tri);
      }
    }
  }

  function visitNode(node, parentMat) {
    const worldMat = multMat4(parentMat, node.getMatrix());
    const mesh = node.getMesh();
    if (mesh) {
      for (const prim of mesh.listPrimitives()) {
        const matName = prim.getMaterial()?.getName() ?? '';
        const isA = job.isAsphalt(matName);
        const isC = job.isCurb(matName);
        const isG = job.isGround(matName);
        if (!isA && !isC && !isG) continue;

        const posAcc = prim.getAttribute('POSITION');
        if (!posAcc) continue;
        const idxAcc = prim.getIndices();
        const vCount = posAcc.getCount();
        const wPts = new Float64Array(vCount * 3);
        const v = [0, 0, 0];
        for (let i = 0; i < vCount; i++) {
          posAcc.getElement(i, v);
          wPts[i * 3] = worldMat[0] * v[0] + worldMat[4] * v[1] + worldMat[8] * v[2] + worldMat[12];
          wPts[i * 3 + 1] = worldMat[1] * v[0] + worldMat[5] * v[1] + worldMat[9] * v[2] + worldMat[13];
          wPts[i * 3 + 2] = worldMat[2] * v[0] + worldMat[6] * v[1] + worldMat[10] * v[2] + worldMat[14];
        }
        const triCount = Math.floor((idxAcc ? idxAcc.getCount() : vCount) / 3);

        for (let t = 0; t < triCount; t++) {
          const i0 = (idxAcc ? idxAcc.getScalar(t * 3) : t * 3) * 3;
          const i1 = (idxAcc ? idxAcc.getScalar(t * 3 + 1) : t * 3 + 1) * 3;
          const i2 = (idxAcc ? idxAcc.getScalar(t * 3 + 2) : t * 3 + 2) * 3;

          const ax = wPts[i0], ay = wPts[i0 + 1], az = wPts[i0 + 2];
          const bx = wPts[i1], by = wPts[i1 + 1], bz = wPts[i1 + 2];
          const cx = wPts[i2], cy = wPts[i2 + 1], cz = wPts[i2 + 2];

          const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
          const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
          const nx = e1y * e2z - e1z * e2y;
          const ny = e1z * e2x - e1x * e2z;
          const nz = e1x * e2y - e1y * e2x;
          const nLen = Math.hypot(nx, ny, nz);
          if (nLen < 1e-6) continue;
          if (Math.abs(ny / nLen) <= 0.55) continue;

          const tri = [ax, ay, az, bx, by, bz, cx, cy, cz];
          if (isA) {
            addTri(asphaltGrid, tri);
            if (WRITE_PNGS) asphaltTris.push(tri);
          }
          if (isC && WRITE_PNGS) {
            curbTris.push(tri);
          }
          if (isG) {
            addTri(groundGrid, tri);
          }
        }
      }
    }
    for (const child of node.listChildren()) {
      visitNode(child, worldMat);
    }
  }

  const identity = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  for (const child of scene.listChildren()) {
    visitNode(child, identity);
  }
  return { asphaltGrid, groundGrid, asphaltTris, curbTris };
}

function sampleTriY(tri, x, z) {
  const ax = tri[0], ay = tri[1], az = tri[2];
  const bx = tri[3], by = tri[4], bz = tri[5];
  const cx = tri[6], cy = tri[7], cz = tri[8];
  const v0x = bx - ax, v0z = bz - az;
  const v1x = cx - ax, v1z = cz - az;
  const v2x = x - ax, v2z = z - az;
  const denom = v0x * v1z - v1x * v0z;
  if (Math.abs(denom) < 1e-9) return null;
  const inv = 1 / denom;
  const u = (v2x * v1z - v1x * v2z) * inv;
  const v = (v0x * v2z - v2x * v0z) * inv;
  const eps = -1e-4;
  if (u >= eps && v >= eps && u + v <= 1 - eps) {
    return ay + u * (by - ay) + v * (cy - ay);
  }
  return null;
}

function queryGridY(grid, x, z, hintY, maxDy = 4.0) {
  const cx = Math.floor(x / CELL);
  const cz = Math.floor(z / CELL);
  const tris = grid.get(cellKey(cx, cz));
  if (!tris) return null;
  let bestY = null;
  let bestDy = maxDy;
  for (let i = 0; i < tris.length; i++) {
    const y = sampleTriY(tris[i], x, z);
    if (y === null) continue;
    const dy = Math.abs(y - hintY);
    if (dy < bestDy) {
      bestDy = dy;
      bestY = y;
    }
  }
  return bestY;
}

// --- Pure Node PNG writer (zero external deps) ---
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}

function savePng(filePath, w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, png);
}

function renderTopDownPng(filePath, size, minX, maxX, minZ, maxZ, asphaltTris, curbTris, rawPts, finalPts, spawn) {
  const rgb = Buffer.alloc(size * size * 3);
  // Dark background
  for (let i = 0; i < size * size; i++) {
    rgb[i * 3] = 18;
    rgb[i * 3 + 1] = 22;
    rgb[i * 3 + 2] = 28;
  }

  const pad = 24;
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const scale = (size - pad * 2) / Math.max(spanX, spanZ);
  const ox = (size - spanX * scale) * 0.5;
  const oz = (size - spanZ * scale) * 0.5;

  const toPx = (x, z) => [
    Math.round(size - (ox + (x - minX) * scale)),
    Math.round(size - (oz + (z - minZ) * scale)),
  ];

  function drawTri(tri, r, g, b) {
    const [x0, y0] = toPx(tri[0], tri[2]);
    const [x1, y1] = toPx(tri[3], tri[5]);
    const [x2, y2] = toPx(tri[6], tri[8]);
    const bx0 = Math.max(0, Math.min(x0, x1, x2));
    const bx1 = Math.min(size - 1, Math.max(x0, x1, x2));
    const by0 = Math.max(0, Math.min(y0, y1, y2));
    const by1 = Math.min(size - 1, Math.max(y0, y1, y2));
    if (bx1 < bx0 || by1 < by0) return;
    if (bx0 === bx1 && by0 === by1) {
      const idx = (by0 * size + bx0) * 3;
      rgb[idx] = r; rgb[idx + 1] = g; rgb[idx + 2] = b;
      return;
    }
    const denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
    if (denom === 0) return;
    for (let py = by0; py <= by1; py++) {
      for (let px = bx0; px <= bx1; px++) {
        const w1 = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) / denom;
        const w2 = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) / denom;
        const w3 = 1 - w1 - w2;
        if (w1 >= -0.02 && w2 >= -0.02 && w3 >= -0.02) {
          const idx = (py * size + px) * 3;
          rgb[idx] = r; rgb[idx + 1] = g; rgb[idx + 2] = b;
        }
      }
    }
  }

  function plotDisc(x, y, rad, r, g, b) {
    const r2 = rad * rad;
    for (let dy = -rad; dy <= rad; dy++) {
      const py = y + dy;
      if (py < 0 || py >= size) continue;
      for (let dx = -rad; dx <= rad; dx++) {
        if (dx * dx + dy * dy > r2) continue;
        const px = x + dx;
        if (px < 0 || px >= size) continue;
        const idx = (py * size + px) * 3;
        rgb[idx] = r; rgb[idx + 1] = g; rgb[idx + 2] = b;
      }
    }
  }

  function drawLine(x0, y0, x1, y1, rad, r, g, b) {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      plotDisc(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), rad, r, g, b);
    }
  }

  for (let i = 0; i < asphaltTris.length; i++) {
    drawTri(asphaltTris[i], 72, 78, 92);
  }
  for (let i = 0; i < curbTris.length; i++) {
    drawTri(curbTris[i], 205, 65, 65);
  }

  // Raw recorded line (amber)
  for (let i = 0; i < rawPts.length - 1; i++) {
    const [x0, y0] = toPx(rawPts[i].x, rawPts[i].z);
    const [x1, y1] = toPx(rawPts[i + 1].x, rawPts[i + 1].z);
    drawLine(x0, y0, x1, y1, 2, 245, 184, 46);
  }

  // Optimized final closed loop (bright green)
  for (let i = 0; i < finalPts.length; i++) {
    const a = finalPts[i];
    const b = finalPts[(i + 1) % finalPts.length];
    const [x0, y0] = toPx(a.x, a.z);
    const [x1, y1] = toPx(b.x, b.z);
    drawLine(x0, y0, x1, y1, 1, 52, 255, 130);
  }

  // Start/finish point (cyan) and grid slots 0..3 (blue/white)
  const [sx, sy] = toPx(finalPts[0].x, finalPts[0].z);
  plotDisc(sx, sy, 5, 0, 235, 255);
  const [ssx, ssy] = toPx(spawn.x, spawn.z);
  plotDisc(ssx, ssy, 3, 255, 80, 100);

  savePng(filePath, size, size, rgb);
}

// --- Process all 3 jobs ---
const results = {};
if (WRITE_PNGS) fs.mkdirSync(SCRATCH_DIR, { recursive: true });

for (const job of JOBS) {
  const rawJson = JSON.parse(fs.readFileSync(job.jsonPath, 'utf8'));
  const rawPts = rawJson.points;
  const opt = optimizeClosedLine(rawPts, job.spawn);

  // Snap Y strictly onto GLB asphalt / ground triangles
  const { asphaltGrid, groundGrid, asphaltTris, curbTris } = await buildGroundGrid(job);
  let onAsphalt = 0;
  let onGroundFallback = 0;
  let missed = 0;
  const snappedPts = opt.pts.map((p) => {
    const ay = queryGridY(asphaltGrid, p.x, p.z, p.y, 4.0);
    if (ay !== null) {
      onAsphalt++;
      return {
        x: Number(p.x.toFixed(2)),
        y: Number(ay.toFixed(2)),
        z: Number(p.z.toFixed(2)),
      };
    }
    const gy = queryGridY(groundGrid, p.x, p.z, p.y, 4.0);
    if (gy !== null) {
      onGroundFallback++;
      return {
        x: Number(p.x.toFixed(2)),
        y: Number(gy.toFixed(2)),
        z: Number(p.z.toFixed(2)),
      };
    }
    missed++;
    return {
      x: Number(p.x.toFixed(2)),
      y: Number(p.y.toFixed(2)),
      z: Number(p.z.toFixed(2)),
    };
  });

  // Compute spacing & seam turn angle diagnostics
  let minSeg = Infinity;
  let maxSeg = 0;
  let sumSeg = 0;
  let maxTurnDeg = 0;
  let maxTurnIdx = 0;
  let seamTurnDeg = 0;
  const n = snappedPts.length;
  for (let i = 0; i < n; i++) {
    const prev = snappedPts[(i - 1 + n) % n];
    const curr = snappedPts[i];
    const next = snappedPts[(i + 1) % n];
    const seg = Math.hypot(next.x - curr.x, next.y - curr.y, next.z - curr.z);
    minSeg = Math.min(minSeg, seg);
    maxSeg = Math.max(maxSeg, seg);
    sumSeg += seg;

    const v1x = curr.x - prev.x, v1z = curr.z - prev.z;
    const v2x = next.x - curr.x, v2z = next.z - curr.z;
    const ang =
      Math.abs(Math.atan2(v1x * v2z - v1z * v2x, v1x * v2x + v1z * v2z)) * (180 / Math.PI);
    if (ang > maxTurnDeg) {
      maxTurnDeg = ang;
      maxTurnIdx = i;
    }
    if (i === 0) seamTurnDeg = ang;
  }

  // Verify 4 starting grid slots (-8, -15.5, -23, -30.5 m behind index 0)
  const gridSlots = [];
  for (let slot = 0; slot < 4; slot++) {
    const metersBehind = 8 + slot * 7.5;
    const avgDs = sumSeg / n;
    const backIdx = (n - Math.round(metersBehind / avgDs)) % n;
    const s = snappedPts[backIdx];
    const sNext = snappedPts[(backIdx + 1) % n];
    const tx = sNext.x - s.x;
    const tz = sNext.z - s.z;
    const hLen = Math.hypot(tx, tz) || 1;
    const rx = -tz / hLen;
    const rz = tx / hLen;
    const laneOffset = slot % 2 === 0 ? -2.15 : 2.15;
    const gx = s.x + rx * laneOffset;
    const gz = s.z + rz * laneOffset;
    const gay = queryGridY(asphaltGrid, gx, gz, s.y, 4.0);
    const ggy = gay === null ? queryGridY(groundGrid, gx, gz, s.y, 4.0) : null;
    gridSlots.push({
      slot,
      surface: gay !== null ? 'asphalt' : ggy !== null ? 'ground' : 'MISS',
      y: gay !== null ? gay : ggy !== null ? ggy : s.y,
      dy: gay !== null ? Math.abs(gay - s.y) : ggy !== null ? Math.abs(ggy - s.y) : -1,
    });
  }

  console.log(`\n=== ${job.id.toUpperCase()} ===`);
  console.log(`Raw: ${rawPts.length} pts | Closure: ${opt.closureInfo}`);
  console.log(
    `Final: ${n} pts | Len: ${opt.totalLen.toFixed(1)} m | Seg: [${minSeg.toFixed(2)}..${maxSeg.toFixed(2)}] avg=${(sumSeg / n).toFixed(2)} m`,
  );
  const mtp = snappedPts[maxTurnIdx];
  console.log(
    `Seam turn: ${seamTurnDeg.toFixed(2)}° | Max turn: ${maxTurnDeg.toFixed(2)}° @ idx=${maxTurnIdx} (${mtp.x}, ${mtp.z}) | Dir dot: ${opt.dirDot.toFixed(4)} | Spawn dist: ${opt.spawnDist.toFixed(2)} m`,
  );
  console.log(
    `XZ dev from raw: avg=${opt.avgDev.toFixed(2)} m, max=${opt.maxDev.toFixed(2)} m`,
  );
  console.log(
    `GLB Y-snap: asphalt=${onAsphalt} (${((onAsphalt / n) * 100).toFixed(1)}%), groundFallback=${onGroundFallback}, missed=${missed}`,
  );
  console.log(
    `Grid slots: ${gridSlots.map((g) => `S${g.slot}:${g.surface}(y=${g.y.toFixed(2)},dy=${g.dy.toFixed(2)})`).join(' | ')}`,
  );

  results[job.id] = snappedPts;

  if (WRITE_PNGS) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of snappedPts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const fullPath = path.join(SCRATCH_DIR, `${job.id}_full.png`);
    renderTopDownPng(fullPath, 900, minX, maxX, minZ, maxZ, asphaltTris, curbTris, rawPts, snappedPts, job.spawn);
    console.log(`  Wrote ${fullPath}`);
    for (const z of job.zooms) {
      const zp = path.join(SCRATCH_DIR, z.name);
      renderTopDownPng(
        zp,
        700,
        z.cx - z.half,
        z.cx + z.half,
        z.cz - z.half,
        z.cz + z.half,
        asphaltTris,
        curbTris,
        rawPts,
        snappedPts,
        job.spawn,
      );
      console.log(`  Wrote ${zp}`);
    }
  }
}

// --- Replace ONLY hungaroring, spa, and imola inside src/sim/glbCircuitLines.ts ---
let tsText = fs.readFileSync(OUT_TS, 'utf8');
for (const id of ['hungaroring', 'spa', 'imola']) {
  const pts = results[id];
  const block = pts.map((p) => `    { x: ${p.x}, y: ${p.y}, z: ${p.z} },`).join('\n');
  const re = new RegExp(`(  ${id}: \\[\\n)[\\s\\S]*?(\\n  \\],)`);
  if (!re.test(tsText)) {
    throw new Error(`Could not find array block for "${id}" in ${OUT_TS}`);
  }
  tsText = tsText.replace(re, `$1${block}$2`);
}
fs.writeFileSync(OUT_TS, tsText, 'utf8');
console.log(`\nUpdated ${OUT_TS} (hungaroring, spa, imola replaced; silverstone & zandvoort preserved).`);
