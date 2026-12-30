"""
Headless Blender 4.0.2 generator for Apex Horizon 3D trackside PBR assets.

Usage:
    blender --background --python scripts/blender/build_track_props.py

Outputs (public/models/track/):
    - fia_curb_segment.glb  (4m beveled sawtooth FIA red/white curb)
    - armco_barrier.glb     (4m corrugated W-beam guardrail + I-beam posts + plinth)
    - catch_fence.glb       (4m angled steel stanchions + tension cables + alpha wire mesh)
    - start_gantry.glb      (20m steel truss gantry bridge + sponsor fascia + 5 LED pods)
    - vegetation_pack.glb   (Tree_Conifer, Tree_Deciduous, Shrub_Cluster alpha-cutout cards)
"""

from __future__ import annotations

import math
import random
import struct
import tempfile
import zlib
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = REPO_ROOT / "public" / "models" / "track"


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_bsdf_input(bsdf: bpy.types.Node, names: tuple[str, ...], value) -> None:
    for name in names:
        sock = bsdf.inputs.get(name)
        if sock is not None:
            sock.default_value = value
            return


def _clamp01(v: float) -> float:
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


def _png_chunk(tag: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(tag + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)


def write_png_rgba(filepath: Path, width: int, height: int, rows_rgba: list[float]) -> None:
    stride = width * 4
    raw = bytearray((stride + 1) * height)
    dst = 0
    for y in range(height):
        raw[dst] = 0
        dst += 1
        src_off = y * stride
        for i in range(stride):
            v = rows_rgba[src_off + i]
            raw[dst] = int((0.0 if v < 0.0 else (1.0 if v > 1.0 else v)) * 255.0 + 0.5)
            dst += 1
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    filepath.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", idat)
        + _png_chunk(b"IEND", b"")
    )


def load_packed_image(name: str, width: int, height: int, rows_rgba: list[float], tmpdir: str, colorspace: str = "sRGB") -> bpy.types.Image:
    png_path = Path(tmpdir) / f"{name}.png"
    write_png_rgba(png_path, width, height, rows_rgba)
    img = bpy.data.images.load(str(png_path))
    img.name = name
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def height_to_normal_flat(heights: list[float], w: int, h: int, strength: float = 2.0) -> list[float]:
    out = [1.0] * (w * h * 4)
    for y in range(h):
        ym = (y - 1) % h
        yp = (y + 1) % h
        row = y * w
        row_m = ym * w
        row_p = yp * w
        for x in range(w):
            xm = (x - 1) % w
            xp = (x + 1) % w
            dx = (heights[row + xp] - heights[row + xm]) * 0.5 * strength
            dy = (heights[row_p + x] - heights[row_m + x]) * 0.5 * strength
            nx = -dx
            ny = dy
            nz = 1.0
            inv = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            i4 = (row + x) * 4
            out[i4] = nx * inv * 0.5 + 0.5
            out[i4 + 1] = ny * inv * 0.5 + 0.5
            out[i4 + 2] = nz * inv * 0.5 + 0.5
            out[i4 + 3] = 1.0
    return out


def make_pbr_mat(
    name: str,
    base_color=(0.5, 0.5, 0.5, 1.0),
    metallic: float = 0.0,
    roughness: float = 0.65,
    albedo_img: bpy.types.Image | None = None,
    rough_img: bpy.types.Image | None = None,
    norm_img: bpy.types.Image | None = None,
    norm_strength: float = 1.0,
    alpha_clip: bool = False,
    emission=None,
    emission_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    set_bsdf_input(bsdf, ("Base Color",), base_color)
    set_bsdf_input(bsdf, ("Metallic",), metallic)
    set_bsdf_input(bsdf, ("Roughness",), roughness)
    set_bsdf_input(bsdf, ("Specular IOR Level", "Specular"), 0.42)
    if emission is not None and emission_strength > 0.0:
        set_bsdf_input(bsdf, ("Emission Color", "Emission"), emission)
        set_bsdf_input(bsdf, ("Emission Strength",), emission_strength)

    if albedo_img is not None:
        n_a = nt.nodes.new("ShaderNodeTexImage")
        n_a.image = albedo_img
        nt.links.new(n_a.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha_clip:
            nt.links.new(n_a.outputs["Alpha"], bsdf.inputs["Alpha"])
            if hasattr(mat, "blend_method"):
                mat.blend_method = "CLIP"
            if hasattr(mat, "alpha_threshold"):
                mat.alpha_threshold = 0.45

    if rough_img is not None:
        n_r = nt.nodes.new("ShaderNodeTexImage")
        n_r.image = rough_img
        nt.links.new(n_r.outputs["Color"], bsdf.inputs["Roughness"])

    if norm_img is not None:
        n_t = nt.nodes.new("ShaderNodeTexImage")
        n_t.image = norm_img
        n_m = nt.nodes.new("ShaderNodeNormalMap")
        n_m.inputs["Strength"].default_value = norm_strength
        nt.links.new(n_t.outputs["Color"], n_m.inputs["Color"])
        nt.links.new(n_m.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def box_uv(bm: bmesh.types.BMesh, scale: float = 1.0) -> None:
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * scale, co.y * scale)
            elif ax >= ay:
                loop[uv_layer].uv = (co.y * scale, co.z * scale)
            else:
                loop[uv_layer].uv = (co.x * scale, co.z * scale)


def finish_obj(name: str, bm: bmesh.types.BMesh, mat: bpy.types.Material, smooth: bool = False, uv_scale: float = 1.0, compute_uv: bool = True, parent=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if compute_uv:
        box_uv(bm, uv_scale)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def add_box(bm: bmesh.types.BMesh, center, size, rot=(0.0, 0.0, 0.0), bevel_w: float = 0.0) -> None:
    sx, sy, sz = size
    mat = (
        Matrix.Translation(Vector(center))
        @ Matrix.Rotation(rot[2], 4, "Z")
        @ Matrix.Rotation(rot[1], 4, "Y")
        @ Matrix.Rotation(rot[0], 4, "X")
        @ Matrix.Diagonal((sx, sy, sz, 1.0))
    )
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    if bevel_w > 0.0:
        verts = res["verts"]
        edges = [e for e in bm.edges if e.verts[0] in verts and e.verts[1] in verts]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel_w, segments=1, affect="EDGES", clamp_overlap=True)


def export_glb(filename: str) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / filename
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="AUTO",
    )
    tris = sum(max(1, len(p.vertices) - 2) for o in bpy.context.scene.objects if o.type == "MESH" for p in o.data.polygons)
    print(f"[TRACK PROP] {out_path.name:22s} | Tris={tris:5d} | Size={out_path.stat().st_size/1024:.1f} KB")


BITMAP_FONT_5X7: dict[str, list[str]] = {
    "A": [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "P": ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
    "E": ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
    "X": ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
    "H": ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "O": [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
    "R": ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
    "I": ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
    "Z": ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
    "N": ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
    "G": [".####", "#....", "#....", "#.###", "#...#", "#...#", ".####"],
    "T": ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
    "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
    " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
}


def draw_banner_text(alb: list[float], w: int, h: int, text: str, scale: int, color: tuple[float, float, float]) -> None:
    char_w = 6 * scale
    total_w = len(text) * char_w - scale
    start_x = (w - total_w) // 2
    start_y = (h - 7 * scale) // 2
    for idx, ch in enumerate(text):
        glyph = BITMAP_FONT_5X7.get(ch.upper(), BITMAP_FONT_5X7[" "])
        ox = start_x + idx * char_w
        for gy, row in enumerate(glyph):
            for gx, px in enumerate(row):
                if px != "#":
                    continue
                for dy in range(scale):
                    yy = start_y + gy * scale + dy
                    if yy < 0 or yy >= h:
                        continue
                    for dx in range(scale):
                        xx = ox + gx * scale + dx
                        if 0 <= xx < w:
                            i4 = (yy * w + xx) * 4
                            alb[i4], alb[i4 + 1], alb[i4 + 2] = color


def make_empty_root(name: str):
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    return root


def build_fia_curb(tmpdir: str, do_clear: bool = True, do_export: bool = True) -> None:
    if do_clear:
        clear_scene()
    rng = random.Random(101)
    w, h = 256, 128
    alb = [1.0] * (w * h * 4)
    rgh = [1.0] * (w * h * 4)
    ht = [0.5] * (w * h)
    for y in range(h):
        for x in range(w):
            stripe = ((x // 32) % 2) == 0  # alternating red/white FIA blocks
            grit = rng.uniform(-0.08, 0.08)
            scuff = 0.08 * math.sin(y * 0.14 + x * 0.05) + 0.05 * math.sin(x * 0.45)
            idx = y * w + x
            ht[idx] = _clamp01(0.5 + grit * 2.5 + (0.18 if (x % 32) < 3 else 0.0))
            if stripe:
                r, g, b = 0.72 + grit - scuff * 0.3, 0.11 + grit * 0.4, 0.11 + grit * 0.4
            else:
                r, g, b = 0.80 + grit - scuff * 0.35, 0.79 + grit - scuff * 0.35, 0.75 + grit - scuff * 0.35
            rub = 0.76 + 0.24 * (y / h)
            i4 = idx * 4
            alb[i4], alb[i4 + 1], alb[i4 + 2] = r * rub, g * rub, b * rub
            rv = _clamp01(0.76 + grit * 0.9)
            rgh[i4] = rgh[i4 + 1] = rgh[i4 + 2] = rv
    mat = make_pbr_mat(
        "FIA_CURB_MAT",
        albedo_img=load_packed_image("CurbAlb", w, h, alb, tmpdir, "sRGB"),
        rough_img=load_packed_image("CurbRgh", w, h, rgh, tmpdir, "Non-Color"),
        norm_img=load_packed_image("CurbNrm", w, h, height_to_normal_flat(ht, w, h, 2.2), tmpdir, "Non-Color"),
        norm_strength=0.65,
    )

    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    segs = 8
    y0, y1 = -2.0, 2.0
    rings = []
    for i in range(segs + 1):
        t = i / segs
        y = y0 + (y1 - y0) * t
        saw = 0.022 if (i % 2 == 1) else 0.0
        prof = [
            (-0.46, 0.0),
            (-0.46, 0.030),
            (-0.14, 0.072 + saw * 0.65),
            (0.32, 0.085 + saw),
            (0.46, 0.055),
            (0.46, 0.0),
        ]
        rings.append([bm.verts.new((px, y, pz)) for (px, pz) in prof])
    np_len = len(rings[0])
    for i in range(segs):
        r0, r1 = rings[i], rings[i + 1]
        u0, u1 = i / segs, (i + 1) / segs
        for j in range(np_len):
            jn = (j + 1) % np_len
            f = bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
            v0, v1 = j / np_len, (j + 1) / np_len
            for lp, coord in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                lp[uv].uv = coord
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    finish_obj("FIA_Curb_Segment", bm, mat, smooth=False, compute_uv=False)
    if do_export:
        export_glb("fia_curb_segment.glb")


def build_armco_barrier(tmpdir: str, do_clear: bool = True, do_export: bool = True, parent=None) -> None:
    if do_clear:
        clear_scene()
    rng = random.Random(202)
    sz = 128
    alb = [1.0] * (sz * sz * 4)
    rgh = [1.0] * (sz * sz * 4)
    ht = [0.5] * (sz * sz)
    for y in range(sz):
        wave = 0.5 + 0.5 * math.sin((y / sz) * math.pi * 6.0)
        for x in range(sz):
            n = rng.uniform(-0.07, 0.07)
            idx = y * sz + x
            ht[idx] = _clamp01(wave * 0.75 + 0.12 + n)
            v = 0.52 + 0.12 * wave + n
            i4 = idx * 4
            alb[i4], alb[i4 + 1], alb[i4 + 2] = v * 0.96, v * 0.99, v * 1.03
            rv = _clamp01(0.38 + 0.16 * (1.0 - wave) + abs(n))
            rgh[i4] = rgh[i4 + 1] = rgh[i4 + 2] = rv
    mat_steel = make_pbr_mat(
        "ARMCO_STEEL",
        metallic=0.72,
        albedo_img=load_packed_image("ArmcoAlb", sz, sz, alb, tmpdir, "sRGB"),
        rough_img=load_packed_image("ArmcoRgh", sz, sz, rgh, tmpdir, "Non-Color"),
        norm_img=load_packed_image("ArmcoNrm", sz, sz, height_to_normal_flat(ht, sz, sz, 2.0), tmpdir, "Non-Color"),
        norm_strength=0.7,
    )
    mat_post = make_pbr_mat("ARMCO_POST", base_color=(0.30, 0.31, 0.33, 1.0), metallic=0.65, roughness=0.52)

    bm_rail = bmesh.new()
    prof = [
        (0.00, 0.28), (0.055, 0.34), (0.015, 0.44), (0.055, 0.54),
        (0.015, 0.64), (0.055, 0.74), (0.00, 0.80),
        (-0.025, 0.80), (0.025, 0.74), (-0.015, 0.64), (0.025, 0.54),
        (-0.015, 0.44), (0.025, 0.34), (-0.025, 0.28),
    ]
    r0 = [bm_rail.verts.new((px, -2.0, pz)) for (px, pz) in prof]
    r1 = [bm_rail.verts.new((px, 2.0, pz)) for (px, pz) in prof]
    for j in range(len(prof)):
        jn = (j + 1) % len(prof)
        bm_rail.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    bm_rail.faces.new(r0[::-1])
    bm_rail.faces.new(r1)
    finish_obj("Armco_WBeam", bm_rail, mat_steel, smooth=False, uv_scale=1.0, parent=parent)

    bm_posts = bmesh.new()
    for py in (-1.35, 0.0, 1.35):
        add_box(bm_posts, (-0.08, py, 0.35), (0.09, 0.08, 1.02))
        add_box(bm_posts, (-0.08, py, -0.05), (0.24, 0.24, 0.14))
    finish_obj("Armco_Posts", bm_posts, mat_post, smooth=False, uv_scale=1.5, parent=parent)
    if do_export:
        export_glb("armco_barrier.glb")


def build_catch_fence(tmpdir: str, do_clear: bool = True, do_export: bool = True, parent=None) -> None:
    if do_clear:
        clear_scene()
    sz = 128
    mesh_alb = [0.0] * (sz * sz * 4)
    for y in range(sz):
        for x in range(sz):
            d1 = (x + y) % 16
            d2 = (x - y) % 16
            wire = d1 < 2 or d2 < 2
            i4 = (y * sz + x) * 4
            if wire:
                mesh_alb[i4], mesh_alb[i4 + 1], mesh_alb[i4 + 2], mesh_alb[i4 + 3] = 0.24, 0.26, 0.28, 0.95
            else:
                mesh_alb[i4], mesh_alb[i4 + 1], mesh_alb[i4 + 2], mesh_alb[i4 + 3] = 0.1, 0.1, 0.1, 0.0
    mat_wire = make_pbr_mat(
        "CATCH_WIRE",
        metallic=0.55,
        roughness=0.50,
        albedo_img=load_packed_image("CatchWire", sz, sz, mesh_alb, tmpdir, "sRGB"),
        alpha_clip=True,
    )
    mat_pole = make_pbr_mat("CATCH_POLE", base_color=(0.22, 0.24, 0.27, 1.0), metallic=0.72, roughness=0.44)

    bm_p = bmesh.new()
    for py in (-1.9, 0.0, 1.9):
        add_box(bm_p, (0.0, py, 1.32), (0.08, 0.08, 2.86))
        add_box(bm_p, (0.28, py, 3.05), (0.07, 0.07, 0.92), rot=(0.0, -0.62, 0.0))
    for cz in (0.95, 1.75, 2.55, 3.30):
        ox = 0.48 if cz > 2.8 else 0.0
        add_box(bm_p, (ox, 0.0, cz), (0.025, 4.0, 0.025))
    finish_obj("CatchFence_Poles", bm_p, mat_pole, smooth=False, parent=parent)

    bm_w = bmesh.new()
    uv = bm_w.loops.layers.uv.verify()
    v0 = bm_w.verts.new((0.02, -2.0, 0.72))
    v1 = bm_w.verts.new((0.02, 2.0, 0.72))
    v2 = bm_w.verts.new((0.02, 2.0, 2.75))
    v3 = bm_w.verts.new((0.02, -2.0, 2.75))
    f = bm_w.faces.new((v0, v1, v2, v3))
    for lp, c in zip(f.loops, ((0, 0), (4, 0), (4, 2), (0, 2))):
        lp[uv].uv = c
    finish_obj("CatchFence_Mesh", bm_w, mat_wire, smooth=False, compute_uv=False, parent=parent)
    if do_export:
        export_glb("catch_fence.glb")


def build_start_gantry(tmpdir: str, do_clear: bool = True, do_export: bool = True, parent=None) -> None:
    if do_clear:
        clear_scene()
    # Dark woven carbon motorsport fascia with crisp "APEX HORIZON  GT3" typography
    w, h = 512, 128
    alb = [1.0] * (w * h * 4)
    for y in range(h):
        for x in range(w):
            stripe_l = 0 < (x + y * 0.6) < 28 or 38 < (x + y * 0.6) < 50
            stripe_r = (w - 28) < (x - y * 0.6) < w or (w - 50) < (x - y * 0.6) < (w - 38)
            border = y < 8 or y > h - 9
            i4 = (y * w + x) * 4
            if border:
                alb[i4], alb[i4 + 1], alb[i4 + 2] = 0.85, 0.10, 0.13
            elif stripe_l or stripe_r:
                alb[i4], alb[i4 + 1], alb[i4 + 2] = 0.04, 0.68, 0.90
            else:
                tw = 0.018 if ((x // 4 + y // 4) % 2 == 0) else 0.0
                alb[i4], alb[i4 + 1], alb[i4 + 2] = 0.055 + tw, 0.062 + tw, 0.078 + tw
    draw_banner_text(alb, w, h, "APEX HORIZON  GT3", 4, (0.94, 0.96, 0.98))

    mat_steel = make_pbr_mat("GANTRY_STEEL", base_color=(0.15, 0.17, 0.20, 1.0), metallic=0.80, roughness=0.38)
    mat_conc = make_pbr_mat("GANTRY_CONCRETE", base_color=(0.33, 0.33, 0.32, 1.0), metallic=0.0, roughness=0.90)
    mat_fascia = make_pbr_mat(
        "GANTRY_FASCIA",
        roughness=0.38,
        metallic=0.14,
        albedo_img=load_packed_image("GantryBanner", w, h, alb, tmpdir, "sRGB"),
    )
    mat_led = make_pbr_mat(
        "GANTRY_LIGHT_RED",
        base_color=(0.95, 0.08, 0.08, 1.0),
        roughness=0.18,
        emission=(1.0, 0.08, 0.08, 1.0),
        emission_strength=1.8,
    )

    bm_s = bmesh.new()
    bm_c = bmesh.new()
    span = 24.4
    half_x = span * 0.5
    h_bot = 6.20
    h_top = 7.70

    # Deep concrete plinth piers extending to z = -0.65m so sloped shoulders never expose undersides
    for sx in (-half_x, half_x):
        add_box(bm_c, (sx, 0.0, 0.15), (1.35, 1.65, 1.60))
        for sy in (-0.48, 0.48):
            add_box(bm_s, (sx, sy, 4.35), (0.30, 0.30, 6.80))
        for cz in (2.2, 3.8, 5.4):
            add_box(bm_s, (sx, 0.0, cz), (0.14, 1.02, 0.14))
            add_box(bm_s, (sx, 0.0, cz + 0.72), (0.10, 1.25, 0.10), rot=(0.82, 0.0, 0.0))

    # Horizontal truss box bridge chords
    for sy in (-0.52, 0.52):
        for cz in (h_bot, h_top):
            add_box(bm_s, (0.0, sy, cz), (span + 0.4, 0.22, 0.22))
    n_bays = 12
    bay_w = span / n_bays
    for b in range(n_bays + 1):
        bx = -half_x + b * bay_w
        for sy in (-0.52, 0.52):
            add_box(bm_s, (bx, sy, (h_bot + h_top) * 0.5), (0.11, 0.11, h_top - h_bot))
        add_box(bm_s, (bx, 0.0, h_bot), (0.11, 1.05, 0.11))
        add_box(bm_s, (bx, 0.0, h_top), (0.11, 1.05, 0.11))
        if b < n_bays:
            mx = bx + bay_w * 0.5
            diag_ang = math.atan2(h_top - h_bot, bay_w) * (1.0 if b % 2 == 0 else -1.0)
            for sy in (-0.52, 0.52):
                add_box(bm_s, (mx, sy, (h_bot + h_top) * 0.5), (2.52, 0.08, 0.08), rot=(0.0, diag_ang, 0.0))

    # 5 bolted steel mounting struts + dark hooded signal housings attached cleanly to h_bot = 6.20m
    bm_l = bmesh.new()
    for k in range(5):
        lx = -2.4 + k * 1.2
        # Solid steel vertical mounting bracket + cross plate intersecting bottom chord
        add_box(bm_s, (lx, 0.0, 6.02), (0.10, 0.24, 0.56))
        add_box(bm_s, (lx, 0.0, 6.14), (0.28, 0.88, 0.08))
        # Matte dark signal housing hanging directly from strut (z = 5.20..5.92)
        add_box(bm_s, (lx, 0.0, 5.56), (0.42, 0.32, 0.72))
        # Top visor hoods front & back
        for vs in (-1.0, 1.0):
            add_box(bm_s, (lx, vs * 0.22, 5.88), (0.44, 0.14, 0.05))
            # Recessed glowing red LED lens discs inside both front and rear faces
            for lz in (5.38, 5.58):
                bmesh.ops.create_cone(
                    bm_l,
                    cap_ends=True,
                    segments=12,
                    radius1=0.072,
                    radius2=0.072,
                    depth=0.04,
                    matrix=Matrix.Translation((lx, vs * 0.155, lz)) @ Matrix.Rotation(math.pi * 0.5, 4, "X"),
                )

    finish_obj("Gantry_Steel", bm_s, mat_steel, smooth=False, parent=parent)
    finish_obj("Gantry_Plinths", bm_c, mat_conc, smooth=False, parent=parent)

    # Double-sided sponsor fascia board oriented left-to-right on BOTH faces
    bm_f = bmesh.new()
    uv = bm_f.loops.layers.uv.verify()
    for sy in (-0.64, 0.64):
        v0 = bm_f.verts.new((-11.0, sy, 6.26))
        v1 = bm_f.verts.new((11.0, sy, 6.26))
        v2 = bm_f.verts.new((11.0, sy, 7.64))
        v3 = bm_f.verts.new((-11.0, sy, 7.64))
        if sy < 0:
            f = bm_f.faces.new((v0, v1, v2, v3))
            uv_coords = ((0, 0), (1, 0), (1, 1), (0, 1))
        else:
            f = bm_f.faces.new((v1, v0, v3, v2))
            uv_coords = ((0, 0), (1, 0), (1, 1), (0, 1))
        for lp, c in zip(f.loops, uv_coords):
            lp[uv].uv = c
    finish_obj("Gantry_Fascia", bm_f, mat_fascia, smooth=False, compute_uv=False, parent=parent)
    finish_obj("Gantry_StartLights", bm_l, mat_led, smooth=False, parent=parent)
    if do_export:
        export_glb("start_gantry.glb")


def make_foliage_texture(tmpdir: str, name: str, pine: bool) -> bpy.types.Image:
    rng = random.Random(303 if pine else 404)
    sz = 128
    rows = [0.0] * (sz * sz * 4)
    for y in range(sz):
        ny = (y - sz * 0.5) / (sz * 0.5)
        for x in range(sz):
            nx = (x - sz * 0.5) / (sz * 0.5)
            d = math.sqrt(nx * nx + ny * ny)
            ang = math.atan2(ny, nx)
            if pine:
                lobe = 0.62 + 0.28 * math.sin(ang * 9.0) + 0.14 * math.sin(ang * 17.0 + d * 4.0)
                solid = d < lobe * (0.94 + rng.uniform(-0.18, 0.12)) and d > 0.02
                r_col, g_col, b_col = 0.075, 0.165, 0.082
            else:
                lobe = 0.72 + 0.20 * math.sin(ang * 5.0 + 0.4) + 0.12 * math.cos(ang * 11.0)
                solid = d < lobe * (0.90 + rng.uniform(-0.16, 0.14))
                r_col, g_col, b_col = 0.135, 0.235, 0.095
            i4 = (y * sz + x) * 4
            if solid:
                jit = rng.uniform(0.76, 1.24)
                shade = 0.70 + 0.30 * max(0.0, 1.0 - d)
                rows[i4] = _clamp01(r_col * jit * shade)
                rows[i4 + 1] = _clamp01(g_col * jit * shade)
                rows[i4 + 2] = _clamp01(b_col * jit * shade)
                rows[i4 + 3] = 1.0
    return load_packed_image(name, sz, sz, rows, tmpdir, "sRGB")


def add_card(bm: bmesh.types.BMesh, uv_layer, center, width: float, height: float, yaw: float, tilt: float) -> None:
    rot = Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(tilt, 4, "X")
    c = Vector(center)
    hw, hh = width * 0.5, height * 0.5
    pts = [(-hw, 0.0, -hh), (hw, 0.0, -hh), (hw, 0.0, hh), (-hw, 0.0, hh)]
    vs = [bm.verts.new(c + (rot @ Vector(p))) for p in pts]
    f = bm.faces.new(vs)
    for lp, coord in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        lp[uv_layer].uv = coord


def build_vegetation_pack(tmpdir: str, do_clear: bool = True, do_export: bool = True) -> None:
    if do_clear:
        clear_scene()
    mat_bark = make_pbr_mat("TREE_BARK", base_color=(0.14, 0.10, 0.07, 1.0), roughness=0.92)
    mat_pine = make_pbr_mat("TREE_PINE_LEAF", roughness=0.82, albedo_img=make_foliage_texture(tmpdir, "PineLeaf", True), alpha_clip=True)
    mat_leaf = make_pbr_mat("TREE_DECID_LEAF", roughness=0.78, albedo_img=make_foliage_texture(tmpdir, "DecidLeaf", False), alpha_clip=True)

    root_con = make_empty_root("Tree_Conifer")
    bm_tr = bmesh.new()
    bmesh.ops.create_cone(bm_tr, cap_ends=True, segments=8, radius1=0.22, radius2=0.05, depth=7.2, matrix=Matrix.Translation((0, 0, 3.35)))
    finish_obj("Tree_Conifer_Trunk", bm_tr, mat_bark, smooth=True, parent=root_con)
    bm_pl = bmesh.new()
    uv_pl = bm_pl.loops.layers.uv.verify()
    for ring_i, (rz, rad, cw, ch) in enumerate(((1.8, 1.05, 2.8, 2.2), (3.1, 0.90, 2.5, 2.0), (4.4, 0.72, 2.2, 1.8), (5.7, 0.50, 1.8, 1.6), (6.9, 0.18, 1.3, 1.4))):
        for k in range(4):
            a = k * (math.pi * 0.5) + ring_i * 0.42
            add_card(bm_pl, uv_pl, (math.cos(a) * rad * 0.35, math.sin(a) * rad * 0.35, rz), cw, ch, a, 0.48)
    finish_obj("Tree_Conifer_Foliage", bm_pl, mat_pine, smooth=False, compute_uv=False, parent=root_con)

    root_dec = make_empty_root("Tree_Deciduous")
    bm_dt = bmesh.new()
    bmesh.ops.create_cone(bm_dt, cap_ends=True, segments=8, radius1=0.26, radius2=0.10, depth=4.4, matrix=Matrix.Translation((0, 0, 1.95)))
    for side in (-1.0, 1.0):
        bmesh.ops.create_cone(bm_dt, cap_ends=True, segments=6, radius1=0.11, radius2=0.05, depth=2.1, matrix=Matrix.Translation((side * 0.55, 0.2, 4.1)) @ Matrix.Rotation(side * 0.55, 4, "Y"))
    finish_obj("Tree_Deciduous_Trunk", bm_dt, mat_bark, smooth=True, parent=root_dec)
    bm_dl = bmesh.new()
    uv_dl = bm_dl.loops.layers.uv.verify()
    for cz, cw, ch, n in ((4.2, 4.0, 3.4, 5), (5.5, 3.2, 2.8, 4)):
        for k in range(n):
            a = (k / n) * math.pi + cz * 0.3
            add_card(bm_dl, uv_dl, (math.cos(a * 2) * 0.45, math.sin(a * 2) * 0.45, cz), cw, ch, a, 0.24)
    finish_obj("Tree_Deciduous_Foliage", bm_dl, mat_leaf, smooth=False, compute_uv=False, parent=root_dec)

    root_sh = make_empty_root("Shrub_Cluster")
    bm_sh = bmesh.new()
    uv_sh = bm_sh.loops.layers.uv.verify()
    for k in range(5):
        a = k * (math.pi * 0.4)
        add_card(bm_sh, uv_sh, (math.cos(a) * 0.32, math.sin(a) * 0.32, 0.52), 1.65, 1.25, a, 0.32)
    finish_obj("Shrub_Cluster_Foliage", bm_sh, mat_leaf, smooth=False, compute_uv=False, parent=root_sh)

    if do_export:
        export_glb("vegetation_pack.glb")


def build_track_props_pack(tmpdir: str) -> None:
    clear_scene()
    build_fia_curb(tmpdir, do_clear=False, do_export=False)
    build_armco_barrier(tmpdir, do_clear=False, do_export=False, parent=make_empty_root("Armco_Barrier"))
    build_catch_fence(tmpdir, do_clear=False, do_export=False, parent=make_empty_root("Catch_Fence"))
    build_start_gantry(tmpdir, do_clear=False, do_export=False, parent=make_empty_root("Start_Gantry"))
    build_vegetation_pack(tmpdir, do_clear=False, do_export=False)
    export_glb("track_props_pack.glb")


def main() -> None:
    with tempfile.TemporaryDirectory() as tmpdir:
        build_fia_curb(tmpdir)
        build_armco_barrier(tmpdir)
        build_catch_fence(tmpdir)
        build_start_gantry(tmpdir)
        build_vegetation_pack(tmpdir)
        build_track_props_pack(tmpdir)


if __name__ == "__main__":
    main()

