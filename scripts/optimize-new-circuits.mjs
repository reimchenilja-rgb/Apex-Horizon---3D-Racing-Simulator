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

const PROTECTED_MAT_RE = {
  silverstone: /^(asphalt|asph_|groove|Curb_new|curb\.|sand|grass|top2|barriers|jersey|tyreswall|box1|box2)/i,
  imola: /^(asphalt|asph_|groove|white_line|redline|starts|pit_conc|curbs|curb_green|sand|grass|green\.|brd\.|top_ext|imola_[abcd]|walls|grail|tyrewall|box_wall|garages)/i,
  zandvoort: /^(Dado_LW_041_(96|75|42|60|61|44|19|24|43|26|71|74|97|86|73|59|55|81)|Merged_materials)$/i,
};

const FOLIAGE_MAT_RE = {
  silverstone: /^(trees|flag)/i,
  imola: /^(trees_new2|it_pines)/i,
  zandvoort: /^(Dado_LW_041_(68|47|5))$/i,
};

const ROAD_HIGH_RES_RE = {
  silverstone: /^(asphalt|asph_|Curb_new|curb\.)/i,
  imola: /^(asphalt|asph_|curbs|curb_green|white_line)/i,
  zandvoort: /^(Dado_LW_041_(96|42|44|75))$/i,
};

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

function thinFoliagePrimitive(prim, foliageRe, keepEvery = 2) {
  if (prim.getMode() !== 4) return 0;
  const matName = prim.getMaterial()?.getName() || '';
  if (!foliageRe || !foliageRe.test(matName)) return 0;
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

function splitLargeMeshesForCulling(doc, parentNodeNames) {
  const root = doc.getRoot();
  const buffer = root.listBuffers()[0] ?? doc.createBuffer('circuit_split_buf');
  let splitMeshes = 0;
  let addedNodes = 0;

  for (const parentNodeName of parentNodeNames) {
    const parentNode = root.listNodes().find((n) => n.getName() === parentNodeName);
    if (!parentNode) {
      console.warn(`  ! Could not find root node ${parentNodeName} for 2x2 split`);
      continue;
    }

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
  }

  return { splitMeshes, addedNodes };
}

async function optimizeCircuit({ key, src, dst, rootNodeNames, simplifyRatio = 0.28, sceneryTexMax = 768, roadTexMax = 2048 }) {
  const t0 = Date.now();
  const srcMB = (fs.statSync(src).size / 1048576).toFixed(1);
  console.log(`\n→ Processing ${path.basename(src)} (${srcMB} MB) -> ${dst} ...`);

  const doc = await io.read(src);
  const trisBefore = countTris(doc);

  await doc.transform(prune(), dedup());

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
  const foliageRe = FOLIAGE_MAT_RE[key];

  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (unsafeShared.has(prim)) continue;

      const td = thinFoliagePrimitive(prim, foliageRe, 2);
      if (td > 0) {
        thinnedTris += td;
        thinnedCount++;
        continue;
      }

      const d = simplifyAndCompactPrimitive(prim, protectedRe, simplifyRatio, 0.045);
      if (d > 0) {
        savedTris += d;
        simplifiedCount++;
      }
    }
  }
  console.log(`  ✓ Thinned ${thinnedCount} foliage prims (-${Math.round(thinnedTris).toLocaleString()} tris)`);
  console.log(`  ✓ Simplified ${simplifiedCount} scenery prims (-${Math.round(savedTris).toLocaleString()} tris)`);

  const splitRes = splitLargeMeshesForCulling(doc, rootNodeNames);
  console.log(`  ✓ 2×2 spatial split: ${splitRes.splitMeshes} giant meshes → ${splitRes.addedNodes} cullable chunks`);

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

  let roadCompressed = 0;
  for (const tex of roadTexSet) {
    const img = tex.getImage();
    if (!img) continue;
    const outBuf = await sharp(Buffer.from(img))
      .resize(roadTexMax, roadTexMax, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    tex.setImage(outBuf).setMimeType('image/webp');
    roadCompressed++;
  }
  console.log(`  ✓ High-res road/curb WebP textures: ${roadCompressed} (max ${roadTexMax}px)`);

  for (const tex of doc.getRoot().listTextures()) {
    if (roadTexSet.has(tex)) continue;
    const img = tex.getImage();
    if (!img) continue;
    const meta = await sharp(Buffer.from(img)).metadata();
    const outBuf = await sharp(Buffer.from(img))
      .resize(sceneryTexMax, sceneryTexMax, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 76, alphaQuality: meta.hasAlpha ? 80 : undefined })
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
    key: 'silverstone',
    rootNodeNames: ['silverstone_24_5', '4gt_24_0'],
    src: '/Users/iljareimchen/Downloads/silverstone_circuit_2024_layout.glb',
    dst: path.join(OUT_DIR, 'silverstone_2024.glb'),
  },
  {
    key: 'imola',
    rootNodeNames: ['rj_imola_2024_0'],
    src: '/Users/iljareimchen/Downloads/imola_circuit_2024_layout.glb',
    dst: path.join(OUT_DIR, 'imola_2024.glb'),
  },
  {
    key: 'zandvoort',
    rootNodeNames: ['zandvoort_f1_0'],
    src: '/Users/iljareimchen/Downloads/circuit_zandvoort_2023_layout.glb',
    dst: path.join(OUT_DIR, 'zandvoort_2023.glb'),
  },
];

for (const circuit of CIRCUITS) {
  await optimizeCircuit(circuit);
}

console.log('\nAll 3 new 1:1 circuit GLBs optimized!');
