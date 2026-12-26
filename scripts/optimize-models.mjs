import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import {
  ALL_EXTENSIONS,
  EXTMeshoptCompression,
  EXTTextureWebP,
} from '@gltf-transform/extensions';
import { dedup, meshopt, prune, simplify } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const SOURCE_DIR = '/Users/iljareimchen/Downloads';
const OUTPUT_DIR = path.join(PROJECT_ROOT, 'public', 'models');

const MODEL_SPECS = [
  {
    file: 'ferrari_296_gt3__www.vecarz.com.glb',
    label: 'Ferrari 296 GT3 (Player)',
    ratio: 0.6,
    error: 0.0008,
    maxTexSize: 1024,
    heroTexSize: 2048,
    heroMaterials: new Set(['mat_220', 'mat_235']),
    texQuality: 82,
    heroTexQuality: 86,
  },
  {
    file: 'lamborghini_huracan_trofeo__www.vecarz.com.glb',
    label: 'Lamborghini Huracán Trofeo (AI 1)',
    ratio: 0.16,
    error: 0.002,
    maxTexSize: 1024,
    heroTexSize: 1024,
    heroMaterials: new Set(),
    texQuality: 82,
    heroTexQuality: 82,
  },
  {
    file: 'toyotagr_supra_gt300__www.vecarz.com.glb',
    label: 'Toyota GR Supra GT300 (AI 2)',
    ratio: 0.55,
    error: 0.0015,
    maxTexSize: 1024,
    heroTexSize: 1024,
    heroMaterials: new Set(),
    texQuality: 82,
    heroTexQuality: 82,
  },
  {
    file: '2023_porsche_mission_x_concept.glb',
    label: 'Porsche Mission X (AI 3)',
    ratio: 0.42,
    error: 0.0015,
    maxTexSize: 1024,
    heroTexSize: 1024,
    heroMaterials: new Set(),
    texQuality: 82,
    heroTexQuality: 82,
  },
];

function countTriangles(doc) {
  let tris = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const mode = prim.getMode();
      if (mode !== 4 && mode !== undefined) continue; // TRIANGLES only
      const indices = prim.getIndices();
      if (indices) {
        tris += Math.floor(indices.getCount() / 3);
      } else {
        const pos = prim.getAttribute('POSITION');
        if (pos) tris += Math.floor(pos.getCount() / 3);
      }
    }
  }
  return tris;
}

function collectHeroAndNormalTextures(doc, heroMaterials) {
  const heroTextures = new Set();
  const normalTextures = new Set();

  for (const mat of doc.getRoot().listMaterials()) {
    const name = mat.getName();
    const isHero = heroMaterials.has(name);

    const nTex = mat.getNormalTexture();
    if (nTex) normalTextures.add(nTex);

    if (isHero) {
      for (const tex of [
        mat.getBaseColorTexture(),
        mat.getNormalTexture(),
        mat.getMetallicRoughnessTexture(),
        mat.getOcclusionTexture(),
        mat.getEmissiveTexture(),
      ]) {
        if (tex) heroTextures.add(tex);
      }
    }
  }

  return { heroTextures, normalTextures };
}

async function resolveInputPath(filename) {
  const downloadPath = path.join(SOURCE_DIR, filename);
  try {
    await fs.access(downloadPath);
    return downloadPath;
  } catch {
    return path.join(OUTPUT_DIR, filename);
  }
}

async function convertTexturesToWebP(doc, spec) {
  const textures = doc.getRoot().listTextures();
  if (textures.length === 0) return { converted: 0, skipped: 0, beforeBytes: 0, afterBytes: 0 };

  doc.createExtension(EXTTextureWebP).setRequired(false);
  const { heroTextures, normalTextures } = collectHeroAndNormalTextures(doc, spec.heroMaterials);

  let converted = 0;
  let skipped = 0;
  let beforeBytes = 0;
  let afterBytes = 0;

  for (const tex of textures) {
    const raw = tex.getImage();
    if (!raw || raw.byteLength === 0) {
      skipped++;
      continue;
    }

    const mime = tex.getMimeType();
    if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') {
      skipped++;
      continue;
    }

    const isHero = heroTextures.has(tex);
    const isNormal = normalTextures.has(tex);
    const maxDim = isHero ? spec.heroTexSize : spec.maxTexSize;
    const quality = isNormal ? 90 : isHero ? spec.heroTexQuality : spec.texQuality;

    beforeBytes += raw.byteLength;

    try {
      const inputBuf = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
      const meta = await sharp(inputBuf).metadata();
      const width = meta.width ?? 0;
      const height = meta.height ?? 0;

      let pipeline = sharp(inputBuf);
      if (width > maxDim || height > maxDim) {
        pipeline = pipeline.resize({
          width: maxDim,
          height: maxDim,
          fit: 'inside',
          withoutEnlargement: true,
        });
      }

      const webpOptions = {
        quality,
        effort: 4,
        alphaQuality: meta.hasAlpha ? 95 : 100,
        smartSubsample: !isNormal,
      };

      const outBuf = await pipeline.webp(webpOptions).toBuffer();
      afterBytes += outBuf.byteLength;

      tex.setImage(new Uint8Array(outBuf.buffer, outBuf.byteOffset, outBuf.byteLength));
      tex.setMimeType('image/webp');
      converted++;
    } catch (err) {
      afterBytes += raw.byteLength;
      skipped++;
      console.warn(`  [warn] Texture "${tex.getName() || '(unnamed)'}" failed WebP conversion:`, err.message);
    }
  }

  return { converted, skipped, beforeBytes, afterBytes };
}

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function main() {
  await Promise.all([
    MeshoptDecoder.ready,
    MeshoptEncoder.ready,
    MeshoptSimplifier.ready,
  ]);

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
    });

  await fs.mkdir(OUTPUT_DIR, { recursive: true });

  let grandBefore = 0;
  let grandAfter = 0;
  let grandTrisBefore = 0;
  let grandTrisAfter = 0;

  console.log('=== APEX HORIZON GLB Optimizer ===\n');

  for (const spec of MODEL_SPECS) {
    const inputPath = await resolveInputPath(spec.file);
    const outputPath = path.join(OUTPUT_DIR, spec.file);
    const statBefore = await fs.stat(inputPath);
    grandBefore += statBefore.size;

    console.log(`> ${spec.label}`);
    console.log(`  Source: ${inputPath} (${formatMB(statBefore.size)})`);

    const doc = await io.read(inputPath);
    const trisBefore = countTriangles(doc);
    grandTrisBefore += trisBefore;

    // Preserve exact hierarchy & material/wheel node names: NEVER call join() or flatten()
    await doc.transform(
      dedup(),
      prune(),
    );

    const texStats = await convertTexturesToWebP(doc, spec);

    await doc.transform(
      simplify({
        simplifier: MeshoptSimplifier,
        ratio: spec.ratio,
        error: spec.error,
        lockBorder: true,
      }),
    );

    const trisAfter = countTriangles(doc);
    grandTrisAfter += trisAfter;

    doc.createExtension(EXTMeshoptCompression).setRequired(true);
    await doc.transform(
      meshopt({
        encoder: MeshoptEncoder,
        level: 'medium',
      }),
    );

    await io.write(outputPath, doc);
    const statAfter = await fs.stat(outputPath);
    grandAfter += statAfter.size;

    const sizePct = ((1 - statAfter.size / statBefore.size) * 100).toFixed(1);
    const triPct = trisBefore > 0 ? ((1 - trisAfter / trisBefore) * 100).toFixed(1) : '0.0';

    console.log(
      `  Size: ${formatMB(statBefore.size)} -> ${formatMB(statAfter.size)} (-${sizePct}%) | ` +
      `Tris: ${trisBefore.toLocaleString()} -> ${trisAfter.toLocaleString()} (-${triPct}%) | ` +
      `Textures WebP: ${texStats.converted} converted (${formatMB(texStats.beforeBytes)} -> ${formatMB(texStats.afterBytes)})\n`,
    );
  }

  const totalSizePct = ((1 - grandAfter / grandBefore) * 100).toFixed(1);
  const totalTriPct = grandTrisBefore > 0 ? ((1 - grandTrisAfter / grandTrisBefore) * 100).toFixed(1) : '0.0';
  console.log('=== SUMMARY ===');
  console.log(`Total size: ${formatMB(grandBefore)} -> ${formatMB(grandAfter)} (-${totalSizePct}%)`);
  console.log(`Total tris: ${grandTrisBefore.toLocaleString()} -> ${grandTrisAfter.toLocaleString()} (-${totalTriPct}%)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
