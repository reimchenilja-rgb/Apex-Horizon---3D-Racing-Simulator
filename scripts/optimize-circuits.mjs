import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const OUT_DIR = 'public/models';
fs.mkdirSync(OUT_DIR, { recursive: true });

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

// Protect ALL drivable road, curb, gravel, barrier, pit wall, trackside grass border, and main grandstand materials from simplification
const PROTECTED_MAT_RE = {
  spa: /^(asph|groove|line|kerb|curb|sand|GRASS|grass-side|carpet|sbancamento|walls|barriers|jersey|box1_multimap|main-gstand)/i,
  hungaroring: /^(drs_floor_a_01\.001_(76|14|46|11|78|10|2|56|6|35|15|75|73)|Merged_materials)$/i,
};

const FOLIAGE_MAT_RE = /^(trees1|trees2|bushes|drs_floor_a_01\.001_77)/i;

// Materials whose Sketchfab export baked transparent cutout backgrounds into pure black RGB
const BLACK_ALPHA_REPAIR = {
  spa: [
    { re: /^(carpet|sand\.005|bbgrassb|fence2_at)/i, threshold: 16 },
  ],
  hungaroring: [
    { re: /^drs_floor_a_01\.001_44$/, threshold: 16 },
    { re: /^drs_floor_a_01\.001_82$/, threshold: 12 },
  ],
};

// High-detail road/curb textures preserve sharper resolution (2048px max axis instead of 768px)
const ROAD_HIGH_RES_RE = {
  spa: /^(asph|kerb|curb)/i,
  hungaroring: /^drs_floor_a_01\.001_(76|14|46|2|56|6)$/,
};

/**
 * Converts baked pure-black cutout borders back into a real alpha channel with 3-pass
 * RGB color dilation from opaque neighbors so WebP compression & mipmaps never create dark halos.
 */
async function repairBakedBlackAlpha(doc, key) {
  const rules = BLACK_ALPHA_REPAIR[key] ?? [];
  if (rules.length === 0) return 0;
  let repaired = 0;

  for (const mat of doc.getRoot().listMaterials()) {
    const name = mat.getName() || '';
    const rule = rules.find((r) => r.re.test(name));
    if (!rule) continue;
    const tex = mat.getBaseColorTexture();
    if (!tex) continue;
    const rawImg = tex.getImage();
    if (!rawImg) continue;

    const { data, info } = await sharp(Buffer.from(rawImg))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width, height } = info;
    const out = new Uint8Array(data);
    const thr = rule.threshold;
    const softTop = thr + 10;

    // 1. Key out baked pure-black pixels into alpha = 0 with soft anti-aliased edge ramp
    for (let i = 0; i < width * height; i++) {
      const idx = i * 4;
      const peak = Math.max(out[idx], out[idx + 1], out[idx + 2]);
      if (peak <= thr) {
        out[idx + 3] = 0;
      } else if (peak < softTop) {
        out[idx + 3] = Math.round(((peak - thr) / (softTop - thr)) * out[idx + 3]);
      }
    }

    // 2. 3-pass 8-neighbor RGB dilation from opaque pixels into transparent pixels (stops black mip halos)
    const work = new Uint8Array(out);
    for (let pass = 0; pass < 3; pass++) {
      work.set(out);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const idx = (y * width + x) * 4;
          if (work[idx + 3] >= 128) continue;
          let sr = 0;
          let sg = 0;
          let sb = 0;
          let cnt = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= height) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = x + dx;
              if (nx < 0 || nx >= width) continue;
              const nIdx = (ny * width + nx) * 4;
              if (work[nIdx + 3] >= 128) {
                sr += work[nIdx];
                sg += work[nIdx + 1];
                sb += work[nIdx + 2];
                cnt++;
              }
            }
          }
          if (cnt > 0) {
            out[idx] = Math.round(sr / cnt);
            out[idx + 1] = Math.round(sg / cnt);
            out[idx + 2] = Math.round(sb / cnt);
          }
        }
      }
    }

    const pngBuf = await sharp(Buffer.from(out.buffer, out.byteOffset, out.byteLength), {
      raw: { width, height, channels: 4 },
    })
      .png({ compressionLevel: 6 })
      .toBuffer();

    tex.setImage(pngBuf).setMimeType('image/png');
    mat.setAlphaMode('MASK').setAlphaCutoff(0.40).setDoubleSided(true);
    repaired++;
    console.log(`  ✓ Repaired baked-black alpha: ${name} (${width}x${height}, thr=${thr})`);
  }
  return repaired;
}

function countTris(doc) {
  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      if (idx) tris += idx.getCount() / 3;
      else if (pos) tris += pos.getCount() / 3;
    }
  }
  return Math.round(tris);
}

function compactFromIndexList(prim, keptIndices) {
  const posAttr = prim.getAttribute('POSITION');
  const idxAttr = prim.getIndices();
  if (!posAttr || !idxAttr) return;

  const vCount = posAttr.getCount();
  const oldToNew = new Int32Array(vCount);
  oldToNew.fill(-1);
  const newToOld = [];
  const compactIndices = new Uint32Array(keptIndices.length);

  for (let i = 0; i < keptIndices.length; i++) {
    const oi = keptIndices[i];
    let ni = oldToNew[oi];
    if (ni === -1) {
      ni = newToOld.length;
      oldToNew[oi] = ni;
      newToOld.push(oi);
    }
    compactIndices[i] = ni;
  }

  const newVCount = newToOld.length;
  const finalIndices = newVCount <= 65535 ? Uint16Array.from(compactIndices) : compactIndices;
  idxAttr.setArray(finalIndices);

  for (const attr of prim.listAttributes()) {
    const arr = attr.getArray();
    const elemSize = attr.getElementSize();
    const Ctor = arr.constructor;
    const next = new Ctor(newVCount * elemSize);
    for (let ni = 0; ni < newVCount; ni++) {
      const oi = newToOld[ni];
      const srcOff = oi * elemSize;
      const dstOff = ni * elemSize;
      for (let k = 0; k < elemSize; k++) {
        next[dstOff + k] = arr[srcOff + k];
      }
    }
    attr.setArray(next);
  }
}

/**
 * Thins heavy alpha-cutout forest billboards by keeping every Nth quad (triangle pair),
 * immediately cutting forest alpha-test overdraw by ~50% with intact quads.
 */
function thinFoliagePrimitive(prim, keepEvery = 2) {
  if (prim.getMode() !== 4) return 0;
  const matName = prim.getMaterial()?.getName() || '';
  if (!FOLIAGE_MAT_RE.test(matName)) return 0;
  const idxAttr = prim.getIndices();
  if (!idxAttr) return 0;

  const triCount = Math.floor(idxAttr.getCount() / 3);
  if (triCount < 8000) return 0;

  const kept = [];
  for (let t = 0; t < triCount; t++) {
    if (Math.floor(t / 2) % keepEvery === 0) {
      kept.push(idxAttr.getScalar(t * 3), idxAttr.getScalar(t * 3 + 1), idxAttr.getScalar(t * 3 + 2));
    }
  }
  if (kept.length === 0 || kept.length >= idxAttr.getCount() * 0.9) return 0;

  compactFromIndexList(prim, kept);
  return triCount - kept.length / 3;
}

/**
 * Simplifies non-protected scenery primitives (> 6,000 tris) WITHOUT 'LockBorder'
 * so Sketchfab split-normal vertices genuinely reduce in triangle count.
 */
function simplifyAndCompactPrimitive(prim, protectedRe, ratio = 0.28, error = 0.045) {
  if (prim.getMode() !== 4) return 0;
  const posAttr = prim.getAttribute('POSITION');
  const idxAttr = prim.getIndices();
  if (!posAttr || !idxAttr) return 0;

  const triCount = idxAttr.getCount() / 3;
  if (triCount <= 6000) return 0;

  const matName = prim.getMaterial()?.getName() || '';
  if (protectedRe.test(matName)) return 0;

  const rawPos = posAttr.getArray();
  const pos = rawPos instanceof Float32Array ? rawPos : Float32Array.from(rawPos);
  const rawIdx = idxAttr.getArray();
  const indices = rawIdx instanceof Uint32Array ? rawIdx : Uint32Array.from(rawIdx);

  const targetIndexCount = Math.max(3, Math.floor((indices.length * ratio) / 3) * 3);
  const [simplified] = MeshoptSimplifier.simplify(
    indices,
    pos,
    3,
    targetIndexCount,
    error,
    [],
  );

  if (!simplified || simplified.length === 0 || simplified.length >= indices.length * 0.92) {
    return 0;
  }

  compactFromIndexList(prim, simplified);
  return triCount - simplified.length / 3;
}

/**
 * Splits giant track-spanning meshes (> 22,000 tris & two largest bbox axes > 400 m)
 * into a 2×2 spatial grid so draw calls stay lean (~90–120) while still culling behind-camera halves.
 */
function splitLargeMeshesForCulling(doc, parentNodeName) {
  const root = doc.getRoot();
  const parentNode = root.listNodes().find((n) => n.getName() === parentNodeName);
  if (!parentNode) {
    console.warn(`  ! Could not find root node ${parentNodeName} for 2x2 split`);
    return { splitMeshes: 0, addedNodes: 0 };
  }

  const buffer = root.listBuffers()[0] ?? doc.createBuffer('circuit_split_buf');
  let splitMeshes = 0;
  let addedNodes = 0;

  for (const child of [...parentNode.listChildren()]) {
    const mesh = child.getMesh();
    if (!mesh) continue;
    const prims = mesh.listPrimitives();
    if (prims.length !== 1) continue;
    const prim = prims[0];
    if (prim.getMode() !== 4) continue;
    const posAttr = prim.getAttribute('POSITION');
    const idxAttr = prim.getIndices();
    if (!posAttr || !idxAttr) continue;

    const triCount = Math.floor(idxAttr.getCount() / 3);
    if (triCount <= 22000) continue;

    const vCount = posAttr.getCount();
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    const pTmp = [0, 0, 0];
    for (let i = 0; i < vCount; i++) {
      posAttr.getElement(i, pTmp);
      if (pTmp[0] < min[0]) min[0] = pTmp[0];
      if (pTmp[1] < min[1]) min[1] = pTmp[1];
      if (pTmp[2] < min[2]) min[2] = pTmp[2];
      if (pTmp[0] > max[0]) max[0] = pTmp[0];
      if (pTmp[1] > max[1]) max[1] = pTmp[1];
      if (pTmp[2] > max[2]) max[2] = pTmp[2];
    }

    const axes = [
      { axis: 0, span: max[0] - min[0] },
      { axis: 1, span: max[1] - min[1] },
      { axis: 2, span: max[2] - min[2] },
    ].sort((a, b) => b.span - a.span);

    if (axes[0].span <= 400 || axes[1].span <= 400) continue;

    const axA = axes[0].axis;
    const axB = axes[1].axis;
    const minA = min[axA];
    const minB = min[axB];
    const spanA = axes[0].span;
    const spanB = axes[1].span;

    const buckets = Array.from({ length: 4 }, () => []);
    const pa = [0, 0, 0];
    const pb = [0, 0, 0];
    const pc = [0, 0, 0];

    for (let t = 0; t < triCount; t++) {
      const i0 = idxAttr.getScalar(t * 3);
      const i1 = idxAttr.getScalar(t * 3 + 1);
      const i2 = idxAttr.getScalar(t * 3 + 2);
      posAttr.getElement(i0, pa);
      posAttr.getElement(i1, pb);
      posAttr.getElement(i2, pc);
      const ca = (pa[axA] + pb[axA] + pc[axA]) / 3;
      const cb = (pa[axB] + pb[axB] + pc[axB]) / 3;
      const ix = ca >= minA + spanA * 0.5 ? 1 : 0;
      const ib = cb >= minB + spanB * 0.5 ? 1 : 0;
      buckets[ix * 2 + ib].push(i0, i1, i2);
    }

    const mat = prim.getMaterial();
    const semantics = prim.listSemantics();
    const baseName = child.getName() || mesh.getName() || 'chunk';
    let createdAny = 0;

    for (let bIdx = 0; bIdx < 4; bIdx++) {
      const srcIndices = buckets[bIdx];
      if (srcIndices.length === 0) continue;

      const oldToNew = new Int32Array(vCount);
      oldToNew.fill(-1);
      const newToOld = [];
      const compactIdx = new Uint32Array(srcIndices.length);

      for (let k = 0; k < srcIndices.length; k++) {
        const oi = srcIndices[k];
        let ni = oldToNew[oi];
        if (ni === -1) {
          ni = newToOld.length;
          oldToNew[oi] = ni;
          newToOld.push(oi);
        }
        compactIdx[k] = ni;
      }

      const newVCount = newToOld.length;
      const finalIdxArr = newVCount <= 65535 ? Uint16Array.from(compactIdx) : compactIdx;
      const newIdxAcc = doc.createAccessor(`${baseName}_q${bIdx}_idx`).setArray(finalIdxArr).setBuffer(buffer);
      const newPrim = doc.createPrimitive().setMode(4).setIndices(newIdxAcc);
      if (mat) newPrim.setMaterial(mat);

      for (const sem of semantics) {
        const srcAcc = prim.getAttribute(sem);
        if (!srcAcc) continue;
        const srcArr = srcAcc.getArray();
        const elemSize = srcAcc.getElementSize();
        const Ctor = srcArr.constructor;
        const dstArr = new Ctor(newVCount * elemSize);
        for (let ni = 0; ni < newVCount; ni++) {
          const oi = newToOld[ni];
          const srcOff = oi * elemSize;
          const dstOff = ni * elemSize;
          for (let e = 0; e < elemSize; e++) {
            dstArr[dstOff + e] = srcArr[srcOff + e];
          }
        }
        const newAttrAcc = doc
          .createAccessor(`${baseName}_q${bIdx}_${sem}`)
          .setType(srcAcc.getType())
          .setNormalized(srcAcc.getNormalized())
          .setArray(dstArr)
          .setBuffer(buffer);
        newPrim.setAttribute(sem, newAttrAcc);
      }

      const cMesh = doc.createMesh(`${baseName}_q${bIdx}`).addPrimitive(newPrim);
      const cNode = doc.createNode(`${baseName}_q${bIdx}`).setMesh(cMesh);
      parentNode.addChild(cNode);
      createdAny++;
      addedNodes++;
    }

    if (createdAny > 0) {
      parentNode.removeChild(child);
      child.dispose();
      mesh.dispose();
      splitMeshes++;
    }
  }

  return { splitMeshes, addedNodes };
}

async function optimizeCircuit({ key, src, dst, rootNodeName }) {
  const t0 = Date.now();
  const srcMB = (fs.statSync(src).size / 1048576).toFixed(1);
  console.log(`\n→ Processing ${path.basename(src)} (${srcMB} MB) -> ${dst} ...`);

  const doc = await io.read(src);
  const trisBefore = countTris(doc);

  await doc.transform(prune(), dedup());

  // Identify shared accessors before mutating primitives in place
  const seenPos = new Set();
  const seenIdx = new Set();
  const unsafeShared = new Set();
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const p = prim.getAttribute('POSITION');
      const ix = prim.getIndices();
      if (p) {
        if (seenPos.has(p)) unsafeShared.add(prim);
        seenPos.add(p);
      }
      if (ix) {
        if (seenIdx.has(ix)) unsafeShared.add(prim);
        seenIdx.add(ix);
      }
    }
  }

  let thinnedTris = 0;
  let thinnedCount = 0;
  let savedTris = 0;
  let simplifiedCount = 0;
  const protectedRe = PROTECTED_MAT_RE[key];

  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (unsafeShared.has(prim)) continue;

      // 1. Thin dense forest/bush alpha-cutout overdraw by 50% (preserving whole quads)
      const td = thinFoliagePrimitive(prim, 2);
      if (td > 0) {
        thinnedTris += td;
        thinnedCount++;
        continue;
      }

      // 2. Simplify heavy non-road scenery without LockBorder
      const d = simplifyAndCompactPrimitive(prim, protectedRe, 0.28, 0.045);
      if (d > 0) {
        savedTris += d;
        simplifiedCount++;
      }
    }
  }
  console.log(`  ✓ Thinned ${thinnedCount} foliage prims (-${Math.round(thinnedTris).toLocaleString()} tris)`);
  console.log(`  ✓ Simplified ${simplifiedCount} scenery prims (-${Math.round(savedTris).toLocaleString()} tris)`);

  // 3. 2×2 spatial split ONLY on remaining giant meshes (> 22k tris, > 400 m)
  const splitRes = splitLargeMeshesForCulling(doc, rootNodeName);
  console.log(`  ✓ 2×2 spatial split: ${splitRes.splitMeshes} giant meshes → ${splitRes.addedNodes} cullable chunks`);

  // 4. Repair baked pure-black alpha cutout borders before texture compression
  await repairBakedBlackAlpha(doc, key);

  // 5. Compress textures (keep road/curb textures sharper up to 2048px, scenery at 768px) & apply meshopt
  const roadTexSet = new Set();
  const roadMatRe = ROAD_HIGH_RES_RE[key];
  for (const mat of doc.getRoot().listMaterials()) {
    if (roadMatRe && roadMatRe.test(mat.getName() || '')) {
      const bt = mat.getBaseColorTexture();
      const nt = mat.getNormalTexture();
      if (bt) roadTexSet.add(bt);
      if (nt) roadTexSet.add(nt);
    }
  }

  await doc.transform(prune(), dedup());

  // Compress high-res road/curb textures separately up to 2048px max dimension
  let roadCompressed = 0;
  for (const tex of roadTexSet) {
    const img = tex.getImage();
    if (!img) continue;
    const outBuf = await sharp(Buffer.from(img))
      .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer();
    tex.setImage(outBuf).setMimeType('image/webp');
    roadCompressed++;
  }
  console.log(`  ✓ High-res road/curb WebP textures: ${roadCompressed} (max 2048px)`);

  // Compress all remaining scenery textures down to 768px max dimension
  for (const tex of doc.getRoot().listTextures()) {
    if (roadTexSet.has(tex)) continue;
    const img = tex.getImage();
    if (!img) continue;
    const meta = await sharp(Buffer.from(img)).metadata();
    const outBuf = await sharp(Buffer.from(img))
      .resize(768, 768, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78, alphaQuality: meta.hasAlpha ? 82 : undefined })
      .toBuffer();
    tex.setImage(outBuf).setMimeType('image/webp');
  }

  await doc.transform(
    prune(),
    dedup(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );

  await io.write(dst, doc);

  const dstMB = (fs.statSync(dst).size / 1048576).toFixed(2);
  const trisAfter = countTris(doc);
  const meshCount = doc.getRoot().listMeshes().length;
  console.log(
    `✓ Done ${dst}: ${srcMB} MB → ${dstMB} MB | ${trisBefore.toLocaleString()} → ${trisAfter.toLocaleString()} tris | meshes=${meshCount} | ${((Date.now() - t0) / 1000).toFixed(1)}s`,
  );
}

const CIRCUITS = [
  {
    key: 'hungaroring',
    rootNodeName: 'hungaroring_0',
    src: '/Users/iljareimchen/Downloads/hungaroring_2020_layout.glb',
    dst: path.join(OUT_DIR, 'hungaroring_2020.glb'),
  },
  {
    key: 'spa',
    rootNodeName: 'fn_spa_0',
    src: '/Users/iljareimchen/Downloads/circuit_de_spa-francorchamps_2009_layout.glb',
    dst: path.join(OUT_DIR, 'spa_2009.glb'),
  },
];

for (const circuit of CIRCUITS) {
  await optimizeCircuit(circuit);
}

console.log('\nAll 1:1 circuit GLBs aggressively optimized for locked 60+ FPS!');
