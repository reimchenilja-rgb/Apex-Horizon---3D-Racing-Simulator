import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';

await MeshoptDecoder.ready;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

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

const CIRCUITS = [
  {
    id: 'hungaroring',
    file: 'public/models/hungaroring_2020.glb',
    mats: new Set(['drs_floor_a_01.001_76']),
    curbMats: new Set(['drs_floor_a_01.001_2', 'drs_floor_a_01.001_56']),
    edgeLineMats: new Set(['drs_floor_a_01.001_6']),
    exclBarrier: (m) => m === 'drs_floor_a_01.001_77' || m === 'drs_floor_a_01.001_90',
    groundLike: (m) => /^drs_floor_a_01\.001_(76|14|46|11|78|10|2|56|6|75|73|13|19|74)$/.test(m) || m === 'Merged_materials',
    spawn: { x: -222.0, z: 382.6, heading: 0.872 },
    waypoints: [
      { x: 105, z: 560 },
      { x: -10, z: 350 },
      { x: 460, z: 155 },
      { x: 405, z: -175 },
      { x: 315, z: -205 },
      { x: 250, z: -360 },
      { x: 245, z: -440 },
      { x: 35, z: -610 },
      { x: -185, z: -25 },
      { x: -200, z: 40 },
      { x: -160, z: 205 },
      { x: -585, z: 55 },
    ],
    cell: 2.5,
    centerStartGrid: true,
    targetPoints: 200,
  },
  {
    id: 'spa',
    file: 'public/models/spa_2009.glb',
    mats: new Set(['asph.010']),
    curbMats: new Set(['kerb_new.005', 'CURB_B.005']),
    edgeLineMats: new Set(['line.005']),
    exclBarrier: (m) => /^(trees|bushes|hedge|bbgrass|flag|transp-alpha|texts|Vehicles|bridge|gantry|banner|grilles\.005)/i.test(m),
    groundLike: (m) => /^(asph|groove|line|road-ext|kerb|curb|sand|grass|carpet|top-ext|sbancamento)/i.test(m),
    spawn: { x: -92.0, z: -748.73, heading: 0.749 },
    gateHalf: 14,
    waypoints: [
      { x: 155, z: -505 },
      { x: 172, z: -470 },
      { x: 182, z: -430 },
      { x: 190, z: -385 },
      { x: 560, z: 780 },
      { x: 585, z: 890 },
      { x: 60, z: 310 },
      { x: -36, z: 454 },
      { x: -620, z: 889 },
      { x: -197, z: -340 },
      { x: -158, z: -478 },
      { x: -195, z: -543 },
      { x: -370, z: -820 },
      { x: -455, z: -975 },
      { x: -395, z: -960 },
    ],
    cell: 2.5,
    centerStartGrid: true,
    targetPoints: 280,
  },
  {
    id: 'silverstone',
    file: 'public/models/silverstone_2024.glb',
    mats: new Set(['asphalt.001']),
    grooveMats: new Set(['groove.001', 'groove2.001', 'groove3.001']),
    curbMats: new Set(['Curb_new.001', 'curb.001']),
    edgeLineMats: new Set(),
    exclBarrier: (m) => /^(trees|flag|marshall|cameraman|MB_Sprinter|tractor|Gazebo_Tent|bridges|bridge\.|NewBridge|ADV_add|miscalpha|Hotel|Transparent|TV_Stuff|tyreswall\.001)/i.test(m),
    groundLike: (m) => /^(asphalt|asph_pitlane|groove|Curb_new|curb\.|sand|grass|top2)/i.test(m),
    // Dead center of asphalt.001 directly at the Silverstone Start/Finish gantry (never in pitlane!)
    spawn: { x: -371.1, z: 219.0, heading: 2.614 },
    gateHalf: 14,
    // True 2024 F1 GP clockwise loop along the racing groove:
    // Hamilton Straight → Abbey/Farm/Village/The Loop/Aintree → Wellington → Brooklands/Luffield/Woodcote → Copse → Maggotts/Becketts/Chapel → Hangar Straight → Stowe → Vale/Club
    waypoints: [
      { x: -130, z: -8 },
      { x: 110, z: -65 },
      { x: 250, z: -135 },
      { x: 270, z: -65 },
      { x: 300, z: -33 },
      { x: 335, z: -70 },
      { x: 350, z: -200 },
      { x: 140, z: -405 },
      { x: -195, z: -645 },
      { x: -255, z: -590 },
      { x: -330, z: -555 },
      { x: -120, z: -830 },
      { x: 180, z: -855 },
      { x: 372, z: -775 },
      { x: 465, z: -260 },
      { x: 475, z: 30 },
      { x: 440, z: 105 },
      { x: 230, z: 420 },
      { x: -60, z: 845 },
      { x: -275, z: 550 },
      { x: -355, z: 535 },
      { x: -455, z: 555 },
      { x: -495, z: 455 },
    ],
    cell: 2.0,
    centerStartGrid: true,
    targetPoints: 580,
  },
  {
    id: 'imola',
    file: 'public/models/imola_2024.glb',
    mats: new Set(['asphalt.001', 'asphalt_dark.001', 'starts.001', 'groove.001']),
    curbMats: new Set(['curbs.001', 'curb_green.001']),
    edgeLineMats: new Set(['white_line.001']),
    exclBarrier: (m) => /^(trees_new2|it_pines|driver_suit|driver_face|Vehicles|Parasol|Digiflag_pole|f40|bronze|track_bridges|bridges_sponsor|bridges\.|StartBridge|glob_logos|red_light|green_light|lightmat|podium)/i.test(m),
    groundLike: (m) => /^(asphalt|asph_old|groove|white_line|redline|starts|pit_conc|imola_paint|marbles|tyres_add2|curbs|curb_green|sand|grass|green\.|brd\.|top_ext|imola_[abcd])/i.test(m),
    spawn: { x: 203.7, z: -384.6, heading: -1.572 },
    gateHalf: 16,
    waypoints: [
      { x: -340, z: -350 }, // Tamburello
      { x: -640, z: -260 }, // Villeneuve
      { x: -860, z: 435 },  // Tosa (far west hairpin)
      { x: -290, z: 220 },  // Piratella
      { x: -210, z: -15 },  // Acque Minerali
      { x: 185, z: -15 },   // Variante Alta entry
      { x: 310, z: -20 },   // Variante Alta exit
      { x: 680, z: -225 },  // Rivazza approach
      { x: 830, z: -390 },  // Rivazza 1
      { x: 780, z: -460 },  // Rivazza 2 exit onto main straight
    ],
    cell: 2.5,
    centerStartGrid: true,
    targetPoints: 240,
  },
  {
    id: 'zandvoort',
    file: 'public/models/zandvoort_2023.glb',
    mats: new Set(['Dado_LW_041_96', 'Dado_LW_041_42', 'Dado_LW_041_61']),
    curbMats: new Set(['Dado_LW_041_44', 'Dado_LW_041_19', 'Dado_LW_041_24']),
    edgeLineMats: new Set(),
    exclBarrier: (m) => /^Dado_LW_041_(68|47|5|85|20|54|1|9|14|53)$/.test(m),
    groundLike: (m) => /^Dado_LW_041_(96|75|42|60|61|59|44|19|24|43|26|71|74|55|97|86|73|81)$/.test(m) || m === 'Merged_materials',
    // Real Start/Finish Gantry centerline heading South (+Z, clockwise!)
    spawn: { x: 245.0, z: 1.0, heading: -0.02 },
    gateHalf: 11,
    waypoints: [
      { x: 241, z: 200 },
      { x: 200, z: 382 },
      { x: 158, z: 310 },
      { x: 145, z: 155 },
      { x: 195, z: 25 },
      { x: 206, z: -18 },
      { x: 170, z: -38 },
      { x: 120, z: -12 },
      { x: 40, z: 58 },
      { x: -130, z: 100 },
      { x: -270, z: 220 },
      { x: -460, z: 295 },
      { x: -555, z: 140 },
      { x: -535, z: -65 },
      { x: -365, z: -55 },
      { x: -455, z: 115 },
      { x: -365, z: 165 },
      { x: -175, z: 65 },
      { x: -40, z: -30 },
      { x: 18, z: -85 },
      { x: 68, z: -72 },
      { x: 105, z: -115 },
      { x: -18, z: -365 },
      { x: 95, z: -455 },
      { x: 247, z: -280 },
      { x: 246, z: -100 },
    ],
    cell: 2.5,
    centerStartGrid: true,
    targetPoints: 220,
  },
];

async function extractCircuit(cfg) {
  const doc = await io.read(cfg.file);
  const tris = [];
  const rawBarrierTris = [];
  const curbTris = [];
  const edgeLineTris = [];
  const grooveTris = [];
  const hasGrooveGuidance = Boolean(cfg.grooveMats && cfg.grooveMats.size > 0);

  function walk(node, parentM) {
    const wm = multMat4(parentM, node.getMatrix());
    const mesh = node.getMesh();
    if (mesh) {
      for (const prim of mesh.listPrimitives()) {
        const mat = prim.getMaterial();
        const matName = mat?.getName() || '';
        const isMainAsph = cfg.mats.has(matName);
        const isGroove = cfg.grooveMats?.has(matName) ?? false;
        const isCurb = cfg.curbMats?.has(matName) ?? false;
        const isEdgeLine = cfg.edgeLineMats?.has(matName) ?? false;
        const isBarrierCand =
          !isMainAsph &&
          !isGroove &&
          !isCurb &&
          !isEdgeLine &&
          !cfg.groundLike(matName) &&
          !cfg.exclBarrier(matName) &&
          !(mat?.getAlphaMode() === 'BLEND' && (mat?.getBaseColorFactor?.()?.[3] ?? 1) < 0.1 && !mat?.getBaseColorTexture());
        if (!isMainAsph && !isGroove && !isCurb && !isEdgeLine && !isBarrierCand) continue;

        const pos = prim.getAttribute('POSITION');
        const idx = prim.getIndices();
        const pts = [];
        const v = [0, 0, 0];
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, v);
          pts.push([
            wm[0] * v[0] + wm[4] * v[1] + wm[8] * v[2] + wm[12],
            wm[1] * v[0] + wm[5] * v[1] + wm[9] * v[2] + wm[13],
            wm[2] * v[0] + wm[6] * v[1] + wm[10] * v[2] + wm[14],
          ]);
        }
        const triCnt = idx ? idx.getCount() / 3 : pos.getCount() / 3;
        for (let t = 0; t < triCnt; t++) {
          const a = pts[idx ? idx.getScalar(t * 3) : t * 3];
          const b = pts[idx ? idx.getScalar(t * 3 + 1) : t * 3 + 1];
          const c = pts[idx ? idx.getScalar(t * 3 + 2) : t * 3 + 2];
          if (isMainAsph) {
            tris.push({
              a,
              b,
              c,
              minX: Math.min(a[0], b[0], c[0]),
              maxX: Math.max(a[0], b[0], c[0]),
              minZ: Math.min(a[2], b[2], c[2]),
              maxZ: Math.max(a[2], b[2], c[2]),
            });
          } else if (isGroove) {
            grooveTris.push({
              a,
              b,
              c,
              minX: Math.min(a[0], b[0], c[0]),
              maxX: Math.max(a[0], b[0], c[0]),
              minZ: Math.min(a[2], b[2], c[2]),
              maxZ: Math.max(a[2], b[2], c[2]),
            });
          } else if (isCurb) {
            curbTris.push({ a, b, c });
          } else if (isEdgeLine) {
            edgeLineTris.push({ a, b, c });
          } else {
            const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
            const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
            const nx = e1y * e2z - e1z * e2y;
            const ny = e1z * e2x - e1x * e2z;
            const nz = e1x * e2y - e1y * e2x;
            const nLen = Math.hypot(nx, ny, nz);
            if (nLen < 1e-4 || Math.abs(ny) / nLen >= 0.35) continue;
            const triMinY = Math.min(a[1], b[1], c[1]);
            const triMaxY = Math.max(a[1], b[1], c[1]);
            if (triMaxY - triMinY < 0.35) continue;
            rawBarrierTris.push({ a, b, c, triMinY, triMaxY });
          }
        }
      }
    }
    for (const ch of node.listChildren()) walk(ch, wm);
  }

  const identity = new Float64Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ]);
  for (const sc of doc.getRoot().listScenes()) {
    for (const n of sc.listChildren()) walk(n, identity);
  }

  const CELL = cfg.cell;
  const TRI_CELL = 6;
  const triGrid = new Map();
  tris.forEach((tr, ti) => {
    const x0 = Math.floor(tr.minX / TRI_CELL);
    const x1 = Math.floor(tr.maxX / TRI_CELL);
    const z0 = Math.floor(tr.minZ / TRI_CELL);
    const z1 = Math.floor(tr.maxZ / TRI_CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const k = `${gx},${gz}`;
        let arr = triGrid.get(k);
        if (!arr) {
          arr = [];
          triGrid.set(k, arr);
        }
        arr.push(ti);
      }
    }
  });

  function sampleAsph(x, z, refY = null) {
    const b = triGrid.get(`${Math.floor(x / TRI_CELL)},${Math.floor(z / TRI_CELL)}`);
    if (!b) return null;
    let bestY = null;
    let bestDiff = Infinity;
    for (const ti of b) {
      const t = tris[ti];
      if (x < t.minX || x > t.maxX || z < t.minZ || z > t.maxZ) continue;
      const denom = (t.b[2] - t.c[2]) * (t.a[0] - t.c[0]) + (t.c[0] - t.b[0]) * (t.a[2] - t.c[2]);
      if (Math.abs(denom) < 1e-6) continue;
      const w1 = ((t.b[2] - t.c[2]) * (x - t.c[0]) + (t.c[0] - t.b[0]) * (z - t.c[2])) / denom;
      if (w1 < -0.02) continue;
      const w2 = ((t.c[2] - t.a[2]) * (x - t.c[0]) + (t.a[0] - t.c[0]) * (z - t.c[2])) / denom;
      if (w2 < -0.02) continue;
      const w3 = 1 - w1 - w2;
      if (w3 < -0.02) continue;
      const y = w1 * t.a[1] + w2 * t.b[1] + w3 * t.c[1];
      const d = refY === null ? 0 : Math.abs(y - refY);
      if (d < bestDiff && d < 12) {
        bestDiff = d;
        bestY = y;
      }
    }
    return bestY;
  }

  // Build rasterized asphalt occupancy grid at fine resolution (CELL = 2.5m)
  const roadCells = new Map();
  for (const tr of tris) {
    const x0 = Math.floor(tr.minX / CELL);
    const x1 = Math.floor(tr.maxX / CELL);
    const z0 = Math.floor(tr.minZ / CELL);
    const z1 = Math.floor(tr.maxZ / CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const k = `${gx},${gz}`;
        if (roadCells.has(k)) continue;
        const cx = (gx + 0.5) * CELL;
        const cz = (gz + 0.5) * CELL;
        const y = sampleAsph(cx, cz);
        if (y !== null) roadCells.set(k, { gx, gz, x: cx, y, z: cz, distEdge: 0 });
      }
    }
  }

  // Mark road cells intersected by ANY edge of a car-height vertical barrier face so Dijkstra never cuts through walls
  const barrierCells = new Set();
  const markEdge = (p0, p1, triMinY, triMaxY) => {
    const len = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
    const steps = Math.max(1, Math.ceil(len / (CELL * 0.45)));
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const sx = p0[0] + (p1[0] - p0[0]) * f;
      const sz = p0[2] + (p1[2] - p0[2]) * f;
      const gKey = `${Math.floor(sx / CELL)},${Math.floor(sz / CELL)}`;
      const rc = roadCells.get(gKey);
      if (!rc) continue;
      if (triMaxY < rc.y + 0.48 || triMinY > rc.y + 1.55) continue;
      barrierCells.add(gKey);
    }
  };
  for (const bt of rawBarrierTris) {
    markEdge(bt.a, bt.b, bt.triMinY, bt.triMaxY);
    markEdge(bt.b, bt.c, bt.triMinY, bt.triMaxY);
    markEdge(bt.c, bt.a, bt.triMinY, bt.triMaxY);
  }

  // Rasterize curb & track-edge white-line triangles (edges + centroid) into fine cells so Dijkstra stays inside curbs!
  const rasterizeFlatTris = (triList, targetSet) => {
    const markPt = (sx, sy, sz) => {
      const gKey = `${Math.floor(sx / CELL)},${Math.floor(sz / CELL)}`;
      const rc = roadCells.get(gKey);
      if (!rc) return;
      if (Math.abs(sy - rc.y) > 2.2) return;
      targetSet.add(gKey);
    };
    const markFlatEdge = (p0, p1) => {
      const len = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
      const steps = Math.max(1, Math.ceil(len / (CELL * 0.45)));
      for (let s = 0; s <= steps; s++) {
        const f = s / steps;
        markPt(
          p0[0] + (p1[0] - p0[0]) * f,
          p0[1] + (p1[1] - p0[1]) * f,
          p0[2] + (p1[2] - p0[2]) * f,
        );
      }
    };
    for (const ft of triList) {
      markFlatEdge(ft.a, ft.b);
      markFlatEdge(ft.b, ft.c);
      markFlatEdge(ft.c, ft.a);
      markPt(
        (ft.a[0] + ft.b[0] + ft.c[0]) / 3,
        (ft.a[1] + ft.b[1] + ft.c[1]) / 3,
        (ft.a[2] + ft.b[2] + ft.c[2]) / 3,
      );
    }
  };
  const curbCells = new Set();
  const edgeLineCells = new Set();
  rasterizeFlatTris(curbTris, curbCells);
  rasterizeFlatTris(edgeLineTris, edgeLineCells);

  const grooveGrid = new Map();
  if (hasGrooveGuidance) {
    grooveTris.forEach((tr, ti) => {
      const x0 = Math.floor(tr.minX / TRI_CELL);
      const x1 = Math.floor(tr.maxX / TRI_CELL);
      const z0 = Math.floor(tr.minZ / TRI_CELL);
      const z1 = Math.floor(tr.maxZ / TRI_CELL);
      for (let gx = x0; gx <= x1; gx++) {
        for (let gz = z0; gz <= z1; gz++) {
          const k = `${gx},${gz}`;
          let arr = grooveGrid.get(k);
          if (!arr) {
            arr = [];
            grooveGrid.set(k, arr);
          }
          arr.push(ti);
        }
      }
    });
  }

  function sampleGroove(x, z, refY = null) {
    if (!hasGrooveGuidance) return null;
    const b = grooveGrid.get(`${Math.floor(x / TRI_CELL)},${Math.floor(z / TRI_CELL)}`);
    if (!b) return null;
    let bestY = null;
    let bestDiff = Infinity;
    for (const ti of b) {
      const t = grooveTris[ti];
      if (x < t.minX || x > t.maxX || z < t.minZ || z > t.maxZ) continue;
      const denom = (t.b[2] - t.c[2]) * (t.a[0] - t.c[0]) + (t.c[0] - t.b[0]) * (t.a[2] - t.c[2]);
      if (Math.abs(denom) < 1e-6) continue;
      const w1 = ((t.b[2] - t.c[2]) * (x - t.c[0]) + (t.c[0] - t.b[0]) * (z - t.c[2])) / denom;
      if (w1 < -0.02) continue;
      const w2 = ((t.c[2] - t.a[2]) * (x - t.c[0]) + (t.a[0] - t.c[0]) * (z - t.c[2])) / denom;
      if (w2 < -0.02) continue;
      const w3 = 1 - w1 - w2;
      if (w3 < -0.02) continue;
      const y = w1 * t.a[1] + w2 * t.b[1] + w3 * t.c[1];
      const d = refY === null ? 0 : Math.abs(y - refY);
      if (d < bestDiff && d < 8) {
        bestDiff = d;
        bestY = y;
      }
    }
    return bestY;
  }

  const grooveCells = new Set();
  const nearGrooveCells = new Set();
  if (hasGrooveGuidance) {
    for (const [k, c] of roadCells) {
      if (sampleGroove(c.x, c.z, c.y) !== null) grooveCells.add(k);
    }
    for (const k of grooveCells) {
      const c = roadCells.get(k);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const nk = `${c.gx + dx},${c.gz + dz}`;
          if (roadCells.has(nk)) nearGrooveCells.add(nk);
        }
      }
    }
  }

  // Seed distEdge = 1 on road edge OR any curb / white-line / barrier cell, and DO NOT propagate through them!
  const isBorderCell = (k) => barrierCells.has(k) || curbCells.has(k) || edgeLineCells.has(k);
  const q = [];
  for (const [k, c] of roadCells) {
    let edge = isBorderCell(k);
    if (!edge) {
      for (let dx = -1; dx <= 1 && !edge; dx++) {
        for (let dz = -1; dz <= 1 && !edge; dz++) {
          if (dx === 0 && dz === 0) continue;
          if (!roadCells.has(`${c.gx + dx},${c.gz + dz}`)) edge = true;
        }
      }
    }
    if (edge) {
      c.distEdge = 1;
      q.push(c);
    }
  }
  for (let head = 0; head < q.length; head++) {
    const cur = q[head];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nk = `${cur.gx + dx},${cur.gz + dz}`;
      const nb = roadCells.get(nk);
      if (nb && nb.distEdge === 0 && !isBorderCell(nk)) {
        nb.distEdge = cur.distEdge + 1;
        q.push(nb);
      }
    }
  }

  // Place thin gate across track at spawn so Dijkstra traces full forward lap back to behind spawn
  const fx = Math.sin(cfg.spawn.heading);
  const fz = Math.cos(cfg.spawn.heading);
  const rx = -fz;
  const rz = fx;
  const blocked = new Set();
  const gateHalf = cfg.gateHalf ?? 22;
  for (const [k, c] of roadCells) {
    const dx = c.x - cfg.spawn.x;
    const dz = c.z - cfg.spawn.z;
    const along = dx * fx + dz * fz;
    const across = Math.abs(dx * rx + dz * rz);
    if (Math.abs(along) < CELL * 1.15 && across < gateHalf) blocked.add(k);
  }

  function findNearestCell(tx, tz) {
    if (hasGrooveGuidance) {
      let bestGrooveK = null;
      let bestGrooveD = Infinity;
      for (const k of grooveCells) {
        if (blocked.has(k) || isBorderCell(k)) continue;
        const c = roadCells.get(k);
        const d = Math.hypot(c.x - tx, c.z - tz);
        if (d < bestGrooveD) {
          bestGrooveD = d;
          bestGrooveK = k;
        }
      }
      if (bestGrooveK !== null) return bestGrooveK;
    }
    let bestCleanK = null;
    let bestCleanD = Infinity;
    let bestAnyK = null;
    let bestAnyD = Infinity;
    for (const [k, c] of roadCells) {
      if (blocked.has(k)) continue;
      const d = Math.hypot(c.x - tx, c.z - tz);
      if (d < bestAnyD) {
        bestAnyD = d;
        bestAnyK = k;
      }
      if (!isBorderCell(k) && d < bestCleanD) {
        bestCleanD = d;
        bestCleanK = k;
      }
    }
    return bestCleanK !== null && bestCleanD <= bestAnyD + 12 ? bestCleanK : bestAnyK;
  }

  function runDijkstra(fromKey, toKey) {
    const dist = new Map([[fromKey, 0]]);
    const prev = new Map();
    const heap = [[0, fromKey]];
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        while (true) {
          const l = i * 2 + 1;
          const r = i * 2 + 2;
          let s = i;
          if (l < heap.length && heap[l][0] < heap[s][0]) s = l;
          if (r < heap.length && heap[r][0] < heap[s][0]) s = r;
          if (s === i) break;
          [heap[i], heap[s]] = [heap[s], heap[i]];
          i = s;
        }
      }
      return top;
    };
    const push = (item) => {
      heap.push(item);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414],
    ];
    while (heap.length > 0) {
      const [d, k] = pop();
      if (k === toKey) break;
      if (d > dist.get(k)) continue;
      const c = roadCells.get(k);
      for (const [dx, dz, step] of dirs) {
        const nk = `${c.gx + dx},${c.gz + dz}`;
        if (blocked.has(nk)) continue;
        const nb = roadCells.get(nk);
        if (!nb) continue;
        if (Math.abs(nb.y - c.y) > 5) continue;
        // Cap distance-from-edge bonus at 3 cells so wide paved runoffs NEVER attract the racing line!
        const effEdge = Math.min(nb.distEdge || 1, 3);
        const centerPenalty = 1 + (hasGrooveGuidance ? 1.8 : 2.2) / (effEdge * effEdge);
        const groovePenalty = hasGrooveGuidance
          ? (grooveCells.has(nk) ? 1 : nearGrooveCells.has(nk) ? 2.5 : 30)
          : 1;
        const wallPenalty = barrierCells.has(nk) ? 800 : 1;
        const curbPenalty = curbCells.has(nk) ? (hasGrooveGuidance ? 400 : 140) : 1;
        const linePenalty = edgeLineCells.has(nk) ? 12 : 1;
        const nd = d + step * CELL * centerPenalty * groovePenalty * wallPenalty * curbPenalty * linePenalty;
        if (nd < (dist.get(nk) ?? Infinity)) {
          dist.set(nk, nd);
          prev.set(nk, k);
          push([nd, nk]);
        }
      }
    }

    const seg = [];
    let cur = toKey;
    while (cur) {
      const c = roadCells.get(cur);
      seg.push({ x: c.x, y: c.y, z: c.z });
      cur = prev.get(cur);
    }
    seg.reverse();
    return seg;
  }

  const startKey = findNearestCell(cfg.spawn.x + fx * CELL * 2.2, cfg.spawn.z + fz * CELL * 2.2);
  const goalKey = findNearestCell(cfg.spawn.x - fx * CELL * 2.2, cfg.spawn.z - fz * CELL * 2.2);
  const chainKeys = [startKey];
  if (cfg.waypoints && cfg.waypoints.length > 0) {
    for (const wp of cfg.waypoints) {
      const wk = findNearestCell(wp.x, wp.z);
      if (wk && wk !== chainKeys[chainKeys.length - 1]) chainKeys.push(wk);
    }
  }
  chainKeys.push(goalKey);

  const chain = [];
  for (let s = 0; s < chainKeys.length - 1; s++) {
    const seg = runDijkstra(chainKeys[s], chainKeys[s + 1]);
    if (seg.length < 4) {
      console.warn(`  ! Short segment ${s} for ${cfg.id}: ${seg.length} pts`);
    }
    if (s > 0 && seg.length > 0) seg.shift();
    chain.push(...seg);
  }
  if (chain.length < 40) {
    throw new Error(`Failed to extract closed loop for ${cfg.id}: only ${chain.length} points`);
  }

  // Insert exact spawn seed bridging start -> end
  const spawnY = sampleAsph(cfg.spawn.x, cfg.spawn.z) ?? chain[0].y;
  chain.unshift({ x: cfg.spawn.x, y: spawnY, z: cfg.spawn.z });

  const isCellSafe = (x, z) => !isBorderCell(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
  const isSegmentSafe = (ax, az, bx, bz) => {
    const midX = (ax + bx) * 0.5;
    const midZ = (az + bz) * 0.5;
    return isCellSafe(bx, bz) && isCellSafe(midX, midZ);
  };

  // 2 gentle passes of curb-safe Laplacian smoothing (avoids cutting tight corners like Les Combes / Eau Rouge)
  for (let pass = 0; pass < 2; pass++) {
    const next = chain.map((pt) => ({ ...pt }));
    for (let i = 1; i < chain.length - 1; i++) {
      const a = chain[(i - 1 + chain.length) % chain.length];
      const b = chain[i];
      const c = chain[(i + 1) % chain.length];
      const mx = b.x * 0.64 + (a.x + c.x) * 0.18;
      const mz = b.z * 0.64 + (a.z + c.z) * 0.18;
      if (!isSegmentSafe(b.x, b.z, mx, mz)) continue;
      const my = sampleAsph(mx, mz, b.y);
      if (my !== null) {
        next[i] = { x: mx, y: my, z: mz };
      }
    }
    for (let i = 0; i < chain.length; i++) chain[i] = next[i];
  }

  // Uniform arc-length resampling to targetPoints
  const cum = [0];
  for (let i = 1; i <= chain.length; i++) {
    const a = chain[i - 1];
    const b = chain[i % chain.length];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const totalLen = cum[chain.length];

  const out = [];
  for (let i = 0; i < cfg.targetPoints; i++) {
    const target = (i / cfg.targetPoints) * totalLen;
    let lo = 0;
    let hi = chain.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= target) lo = mid;
      else hi = mid;
    }
    const segLen = Math.max(1e-6, cum[hi] - cum[lo]);
    const t = (target - cum[lo]) / segLen;
    const a = chain[lo];
    const b = chain[hi % chain.length];
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    const yApprox = a.y + (b.y - a.y) * t;
    const y = sampleAsph(x, z, yApprox) ?? yApprox;
    out.push({
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      z: Number(z.toFixed(2)),
    });
  }

  // Full-lap transverse curb-bounded centering pass so every point sits cleanly between left & right curbs/white-lines!
  {
    const n = out.length;
    const centered = out.map((p) => ({ ...p }));
    for (let idx = 0; idx < n; idx++) {
      // Anchor start/finish point 0 exact for deterministic spawn alignment
      if (idx === 0) continue;
      const prev = out[(idx - 1 + n) % n];
      const cur = out[idx];
      const next = out[(idx + 1) % n];
      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const tLen = Math.hypot(tx, tz) || 1;
      const nrx = -tz / tLen;
      const nrz = tx / tLen;

      let lLeft = 0;
      for (let l = -0.25; l >= -11; l -= 0.25) {
        const px = cur.x + nrx * l;
        const pz = cur.z + nrz * l;
        const py = sampleAsph(px, pz, cur.y);
        if (py === null || !isCellSafe(px, pz)) break;
        lLeft = l;
      }
      let lRight = 0;
      for (let l = 0.25; l <= 11; l += 0.25) {
        const px = cur.x + nrx * l;
        const pz = cur.z + nrz * l;
        const py = sampleAsph(px, pz, cur.y);
        if (py === null || !isCellSafe(px, pz)) break;
        lRight = l;
      }
      const openWidth = lRight - lLeft;
      let shiftL = 0;
      if (hasGrooveGuidance) {
        let gL = null;
        let gR = null;
        for (let l = Math.max(-12, lLeft); l <= Math.min(12, lRight); l += 0.5) {
          const px = cur.x + nrx * l;
          const pz = cur.z + nrz * l;
          if (sampleGroove(px, pz, cur.y) !== null) {
            if (gL === null) gL = l;
            gR = l;
          }
        }
        if (openWidth >= 6.0 && openWidth <= 18.5) {
          shiftL = (lLeft + lRight) * 0.5;
        } else if (openWidth > 18.5) {
          const leftBounded = lLeft > -11.5;
          const rightBounded = lRight < 11.5;
          const gMid = gL !== null ? (gL + gR) * 0.5 : 0;
          if (leftBounded && !rightBounded) {
            const cand = lLeft + 6.5;
            shiftL = gL !== null ? 0.55 * gMid + 0.45 * Math.max(gMid - 2.0, Math.min(gMid + 2.0, cand)) : cand;
          } else if (rightBounded && !leftBounded) {
            const cand = lRight - 6.5;
            shiftL = gL !== null ? 0.55 * gMid + 0.45 * Math.max(gMid - 2.0, Math.min(gMid + 2.0, cand)) : cand;
          } else if (gL !== null) {
            shiftL = gMid;
          }
        }
        shiftL = Math.max(-6, Math.min(6, shiftL));
        const nx = cur.x + nrx * shiftL;
        const nz = cur.z + nrz * shiftL;
        if (isCellSafe(nx, nz)) {
          const ny = sampleAsph(nx, nz, cur.y) ?? cur.y;
          centered[idx] = {
            x: Number(nx.toFixed(2)),
            y: Number(ny.toFixed(2)),
            z: Number(nz.toFixed(2)),
          };
        }
      } else if (openWidth >= 5.0 && openWidth <= 20.0) {
        shiftL = (lLeft + lRight) * 0.5 * 0.75;
        const nx = cur.x + nrx * shiftL;
        const nz = cur.z + nrz * shiftL;
        if (isCellSafe(nx, nz)) {
          const ny = sampleAsph(nx, nz, cur.y) ?? cur.y;
          centered[idx] = {
            x: Number(nx.toFixed(2)),
            y: Number(ny.toFixed(2)),
            z: Number(nz.toFixed(2)),
          };
        }
      }
    }
    for (let i = 0; i < n; i++) out[i] = centered[i];

    // Gentle zero-shrinkage Taubin smoothing after centering when groove-guided
    if (hasGrooveGuidance) {
      for (let pass = 0; pass < 8; pass++) {
        for (const w of [0.35, -0.34]) {
          const next = out.map((p) => ({ ...p }));
          for (let i = 1; i < n; i++) {
            const a = out[(i - 1 + n) % n];
            const b = out[i];
            const c = out[(i + 1) % n];
            const mx = b.x + w * (0.5 * (a.x + c.x) - b.x);
            const mz = b.z + w * (0.5 * (a.z + c.z) - b.z);
            const wasGroove = nearGrooveCells.has(`${Math.floor(b.x / CELL)},${Math.floor(b.z / CELL)}`);
            const newNearGroove = nearGrooveCells.has(`${Math.floor(mx / CELL)},${Math.floor(mz / CELL)}`);
            if (isCellSafe(mx, mz) && (!wasGroove || newNearGroove)) {
              const my = sampleAsph(mx, mz, b.y);
              if (my !== null) {
                next[i] = {
                  x: Number(mx.toFixed(2)),
                  y: Number(my.toFixed(2)),
                  z: Number(mz.toFixed(2)),
                };
              }
            }
          }
          for (let i = 0; i < n; i++) out[i] = next[i];
        }
      }
    } else {
      // 1 gentle pass of curb-safe smoothing after centering (preserves tight corner geometry)
      for (let pass = 0; pass < 1; pass++) {
        const next = out.map((p) => ({ ...p }));
        for (let i = 1; i < n; i++) {
          const a = out[(i - 1 + n) % n];
          const b = out[i];
          const c = out[(i + 1) % n];
          const mx = b.x * 0.64 + (a.x + c.x) * 0.18;
          const mz = b.z * 0.64 + (a.z + c.z) * 0.18;
          if (!isSegmentSafe(b.x, b.z, mx, mz)) continue;
          const my = sampleAsph(mx, mz, b.y);
          if (my !== null) {
            next[i] = {
              x: Number(mx.toFixed(2)),
              y: Number(my.toFixed(2)),
              z: Number(mz.toFixed(2)),
            };
          }
        }
        for (let i = 0; i < n; i++) out[i] = next[i];
      }
    }
  }

  // Verify direction matches spawn heading
  const p0 = out[0];
  const p1 = out[1];
  const dot = (p1.x - p0.x) * fx + (p1.z - p0.z) * fz;
  if (dot < 0) {
    out.reverse();
  }

  console.log(`✓ ${cfg.id}: ${out.length} control pts | rawLen=${totalLen.toFixed(0)} m | start=(${out[0].x}, ${out[0].y}, ${out[0].z})`);
  return out;
}

const results = {};
for (const cfg of CIRCUITS) {
  results[cfg.id] = await extractCircuit(cfg);
}

const IDS = CIRCUITS.map((c) => c.id);
const lines = [
  `// Auto-generated by scripts/extract-circuit-lines.mjs — do not edit by hand.`,
  `import type { Vec3 } from './track';`,
  ``,
  `export const GLB_CIRCUIT_CONTROL_POINTS: Record<'hungaroring' | 'spa' | 'silverstone' | 'imola' | 'zandvoort', readonly Vec3[]> = {`,
];

for (const id of IDS) {
  lines.push(`  ${id}: [`);
  for (const p of results[id]) {
    lines.push(`    { x: ${p.x}, y: ${p.y}, z: ${p.z} },`);
  }
  lines.push(`  ],`);
}
lines.push(`};`);
lines.push(``);

fs.writeFileSync('src/sim/glbCircuitLines.ts', lines.join('\n'), 'utf8');
console.log('✓ Wrote src/sim/glbCircuitLines.ts');
