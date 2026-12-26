import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const SRC = '/Users/iljareimchen/Downloads/2026_redbull_rb22.glb';
const OUT_DIR = 'public/models';
const DST = path.join(OUT_DIR, 'redbull_rb22.glb');
fs.mkdirSync(OUT_DIR, { recursive: true });

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

const WHEEL_MAT_RE = /^(sidewall\.007|redbull_wheel_hub\.007|discs\.007)$/i;
const PRESERVE_MAT_RE =
  /paint|decal|number|steeringwheel|sidewall|wheel_hub|discs|rear_light|lcd|led|mirror|glass|cinture|kers|color/i;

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

/**
 * Splits merged F1 wheel/tire/hub/disc meshes into 4 quadrant nodes under `f1_2026_rb22_0`:
 *   f1_2026_rb22_0 local +X -> world +X (left), local +Y -> world +Z (front), local Z -> world -Y
 *   cx >= 0 && cy >= 0 -> WHEEL_LF
 *   cx <  0 && cy >= 0 -> WHEEL_RF
 *   cx >= 0 && cy <  0 -> WHEEL_LR
 *   cx <  0 && cy <  0 -> WHEEL_RR
 */
function splitWheelsIntoQuadrants(doc) {
  const root = doc.getRoot();
  const parentNode = root.listNodes().find((n) => n.getName() === 'f1_2026_rb22_0');
  if (!parentNode) {
    throw new Error('Could not find parent node f1_2026_rb22_0 in GLB');
  }

  const buffer = root.listBuffers()[0] ?? doc.createBuffer('rb22_buffer');
  const wheelNodes = {
    LF: doc.createNode('WHEEL_LF'),
    RF: doc.createNode('WHEEL_RF'),
    LR: doc.createNode('WHEEL_LR'),
    RR: doc.createNode('WHEEL_RR'),
  };
  const quadrantTris = { LF: 0, RF: 0, LR: 0, RR: 0 };

  const toRemove = [];
  for (const child of [...parentNode.listChildren()]) {
    const mesh = child.getMesh();
    if (!mesh) continue;
    const prims = mesh.listPrimitives();
    const hasWheelMat = prims.some((p) => WHEEL_MAT_RE.test(p.getMaterial()?.getName() || ''));
    if (!hasWheelMat) continue;

    let replaced = false;
    for (let pi = 0; pi < prims.length; pi++) {
      const prim = prims[pi];
      const mat = prim.getMaterial();
      const matName = mat?.getName() || '';
      if (!WHEEL_MAT_RE.test(matName)) continue;

      const posAttr = prim.getAttribute('POSITION');
      if (!posAttr) continue;
      const idxAttr = prim.getIndices();
      const vCount = posAttr.getCount();
      const triCount = idxAttr ? Math.floor(idxAttr.getCount() / 3) : Math.floor(vCount / 3);
      if (triCount === 0) continue;

      const getIdx = idxAttr
        ? (k) => idxAttr.getScalar(k)
        : (k) => k;

      const buckets = { LF: [], RF: [], LR: [], RR: [] };
      const aPos = [0, 0, 0];
      const bPos = [0, 0, 0];
      const cPos = [0, 0, 0];

      for (let t = 0; t < triCount; t++) {
        const i0 = getIdx(t * 3);
        const i1 = getIdx(t * 3 + 1);
        const i2 = getIdx(t * 3 + 2);
        posAttr.getElement(i0, aPos);
        posAttr.getElement(i1, bPos);
        posAttr.getElement(i2, cPos);
        const cx = (aPos[0] + bPos[0] + cPos[0]) / 3;
        const cy = (aPos[1] + bPos[1] + cPos[1]) / 3;
        const key = cx >= 0 ? (cy >= 0 ? 'LF' : 'LR') : (cy >= 0 ? 'RF' : 'RR');
        buckets[key].push(i0, i1, i2);
      }

      const semantics = prim.listSemantics();
      for (const qKey of ['LF', 'RF', 'LR', 'RR']) {
        const srcIndices = buckets[qKey];
        if (srcIndices.length === 0) continue;

        // Build compact vertex map for this quadrant primitive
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
        const newIdxAcc = doc.createAccessor(`${child.getName()}_${qKey}_idx`).setArray(finalIdxArr).setBuffer(buffer);

        const newPrim = doc.createPrimitive()
          .setMode(prim.getMode())
          .setIndices(newIdxAcc);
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
            .createAccessor(`${child.getName()}_${qKey}_${sem}`)
            .setType(srcAcc.getType())
            .setNormalized(srcAcc.getNormalized())
            .setArray(dstArr)
            .setBuffer(buffer);
          newPrim.setAttribute(sem, newAttrAcc);
        }

        const qMesh = doc.createMesh(`${mesh.getName()}_${qKey}_${pi}`).addPrimitive(newPrim);
        const qNode = doc.createNode(`${child.getName()}_${qKey}`).setMesh(qMesh);
        wheelNodes[qKey].addChild(qNode);
        quadrantTris[qKey] += srcIndices.length / 3;
      }
      replaced = true;
    }

    if (replaced) {
      toRemove.push({ node: child, mesh });
    }
  }

  for (const { node, mesh } of toRemove) {
    parentNode.removeChild(node);
    node.dispose();
    mesh.dispose();
  }

  for (const qKey of ['LF', 'RF', 'LR', 'RR']) {
    parentNode.addChild(wheelNodes[qKey]);
  }

  console.log('✓ Split wheel quadrants (tris):', quadrantTris);
  for (const qKey of ['LF', 'RF', 'LR', 'RR']) {
    if (quadrantTris[qKey] === 0) {
      throw new Error(`Wheel quadrant WHEEL_${qKey} ended up with 0 triangles!`);
    }
  }
}

function simplifyAndCompactPrimitive(prim, ratio, error) {
  const mode = prim.getMode();
  if (mode !== 4) return 0; // TRIANGLES only
  const posAttr = prim.getAttribute('POSITION');
  const idxAttr = prim.getIndices();
  if (!posAttr || !idxAttr) return 0;

  const triCount = idxAttr.getCount() / 3;
  if (triCount <= 12000) return 0;

  const matName = prim.getMaterial()?.getName() || '';
  if (PRESERVE_MAT_RE.test(matName)) return 0;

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
    ['LockBorder'],
  );

  if (!simplified || simplified.length === 0 || simplified.length >= indices.length * 0.92) {
    return 0;
  }

  const vCount = posAttr.getCount();
  const oldToNew = new Int32Array(vCount);
  oldToNew.fill(-1);
  const newToOld = [];
  const compactIndices = new Uint32Array(simplified.length);

  for (let i = 0; i < simplified.length; i++) {
    const oldIdx = simplified[i];
    let mapped = oldToNew[oldIdx];
    if (mapped === -1) {
      mapped = newToOld.length;
      oldToNew[oldIdx] = mapped;
      newToOld.push(oldIdx);
    }
    compactIndices[i] = mapped;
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

  return triCount - finalIndices.length / 3;
}

const t0 = Date.now();
const srcMB = (fs.statSync(SRC).size / 1048576).toFixed(1);
console.log(`→ Processing ${path.basename(SRC)} (${srcMB} MB) -> ${DST} ...`);

const doc = await io.read(SRC);
const trisBefore = countTris(doc);

// 1. Split merged wheel meshes into 4 quadrant nodes BEFORE prune/dedup/meshopt
splitWheelsIntoQuadrants(doc);

await doc.transform(prune(), dedup());

// 2. Gently simplify only large carbon/detail meshes
let savedTris = 0;
let simplifiedPrims = 0;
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

for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    if (unsafeShared.has(prim)) continue;
    let sharedAttr = false;
    for (const a of prim.listAttributes()) {
      if (a.listParents().length > 1) {
        sharedAttr = true;
        break;
      }
    }
    if (sharedAttr) continue;
    const d = simplifyAndCompactPrimitive(prim, 0.55, 0.006);
    if (d > 0) {
      savedTris += d;
      simplifiedPrims++;
      console.log(`  simplified ${prim.getMaterial()?.getName()}: -${Math.round(d).toLocaleString()} tris`);
    }
  }
}

// 3. Compress textures to WebP 1024x1024 & apply meshopt
await doc.transform(
  prune(),
  dedup(),
  textureCompress({
    encoder: sharp,
    targetFormat: 'webp',
    resize: [1024, 1024],
    quality: 86,
  }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);

await io.write(DST, doc);

const dstMB = (fs.statSync(DST).size / 1048576).toFixed(2);
const trisAfter = countTris(doc);
console.log(
  `✓ Done ${DST}: ${srcMB} MB → ${dstMB} MB | ${trisBefore.toLocaleString()} → ${trisAfter.toLocaleString()} tris (saved ${Math.round(savedTris).toLocaleString()} across ${simplifiedPrims} prims) | ${((Date.now() - t0) / 1000).toFixed(1)}s`,
);
