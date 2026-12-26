import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const OUT_DIR = 'public/models';
fs.mkdirSync(OUT_DIR, { recursive: true });

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

const PRESERVE_MAT_RE =
  /carpaint|paint|body|window|glass|light|rear|front|tail|head|decal|tyre|tire|banner|logo|grid|net|dash|screen|display|led|blur|mirror|607|568|572|306|330|347|804|220|305/i;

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
 * Safely compacts an indexed primitive's vertex attributes after MeshoptSimplifier.simplify.
 */
function compactPrimitive(doc, prim, newIndices) {
  const posAttr = prim.getAttribute('POSITION');
  if (!posAttr) return;
  const oldVertexCount = posAttr.getCount();
  const remap = new Uint32Array(oldVertexCount);
  const uniqueCount = MeshoptSimplifier.compactMesh(newIndices);
  // Wait: compactMesh mutates indices in-place and returns unique vertex count,
  // but we need the old->new remap table to compact attributes!
  // Let's not double-call; see caller below.
  void remap;
  void uniqueCount;
}

/**
 * Computes old->new vertex remap and compacts indices + all vertex attributes.
 */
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

  // Build compact old->new vertex mapping while remapping indices in place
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
  // Choose Uint16Array when possible to shrink buffer size even further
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

async function optimizeCar({ src, dst, ratio = 0.45, error = 0.008, maxTexSize = 1024, quality = 85 }) {
  const t0 = Date.now();
  const srcMB = (fs.statSync(src).size / 1048576).toFixed(1);
  console.log(`\n→ Processing ${path.basename(src)} (${srcMB} MB) -> ${dst} ...`);

  const doc = await io.read(src);
  const trisBefore = countTris(doc);

  await doc.transform(prune(), dedup());

  let savedTris = 0;
  let simplifiedPrims = 0;
  // Deduplicate shared accessors across primitives before in-place compaction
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
      // Also guard against any attribute shared with another primitive
      const attrs = prim.listAttributes();
      let sharedAttr = false;
      for (const a of attrs) {
        if (a.listParents().length > 1) {
          sharedAttr = true;
          break;
        }
      }
      if (sharedAttr) continue;
      const d = simplifyAndCompactPrimitive(prim, ratio, error);
      if (d > 0) {
        savedTris += d;
        simplifiedPrims++;
      }
    }
  }

  await doc.transform(
    prune(),
    dedup(),
    textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      resize: [maxTexSize, maxTexSize],
      quality,
    }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );

  await io.write(dst, doc);

  const dstMB = (fs.statSync(dst).size / 1048576).toFixed(2);
  const trisAfter = countTris(doc);
  console.log(
    `✓ Done ${dst}: ${srcMB} MB → ${dstMB} MB | ${trisBefore.toLocaleString()} → ${trisAfter.toLocaleString()} tris (saved ${Math.round(savedTris).toLocaleString()} across ${simplifiedPrims} prims) | ${((Date.now() - t0) / 1000).toFixed(1)}s`,
  );
}

void compactPrimitive;

const CARS = [
  {
    src: '/Users/iljareimchen/Downloads/2024_porsche_992_gt3_r.glb',
    dst: path.join(OUT_DIR, 'porsche_992_gt3_r.glb'),
  },
  {
    src: '/Users/iljareimchen/Downloads/ford_mustang_gt3_2024.glb',
    dst: path.join(OUT_DIR, 'ford_mustang_gt3_2024.glb'),
  },
  {
    src: '/Users/iljareimchen/Downloads/ford_mustang_gt3.glb',
    dst: path.join(OUT_DIR, 'ford_mustang_gt3.glb'),
  },
  {
    src: '/Users/iljareimchen/Downloads/bmw_m_hybrid_v8__www.vecarz.com.glb',
    dst: path.join(OUT_DIR, 'bmw_m_hybrid_v8.glb'),
  },
];

for (const car of CARS) {
  await optimizeCar(car);
}

console.log('\nAll 4 new car GLBs optimized successfully!');
