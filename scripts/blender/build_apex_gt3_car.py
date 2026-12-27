"""
Headless Blender 4.0.2 generator for the APEX X-1000 GT3 / Hypercar hero model.

Usage:
    blender --background --python scripts/blender/build_apex_gt3_car.py

Outputs:
    public/models/apex_x1000_gt3.glb

Coordinate system (before glTF export_yup=True maps Blender (X,Y,Z) -> glTF (X,Z,-Y)):
    - X: width (+X left, -X right; LHD driver at X = +0.29 m)
    - Y: length (-Y front nose at -2.19 m, +Y rear tail at +2.19 m; total 4.38 m)
    - Z: height (Z = 0.00 m exact tire ground contact)
"""

from __future__ import annotations

import math
import os
import random
import struct
import sys
import tempfile
import zlib
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_PATH = REPO_ROOT / "public" / "models" / "apex_x1000_gt3.glb"

# Core motorsport dimensions (Blender meters)
HALF_LEN = 2.19
WHEEL_Y_F = -1.34
WHEEL_Y_R = 1.34
TRACK_X_F = 0.855
TRACK_X_R = 0.885
TIRE_R_F = 0.335
TIRE_R_R = 0.355
TIRE_W_F = 0.295
TIRE_W_R = 0.345
RIM_R_F = 0.242
RIM_R_R = 0.252
ROTOR_R_F = 0.194
ROTOR_R_R = 0.186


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
    """Pure-Python 8-bit RGBA PNG writer (rows_rgba is top-to-bottom flat floats in [0, 1])."""
    stride = width * 4
    raw = bytearray((stride + 1) * height)
    dst = 0
    for y in range(height):
        raw[dst] = 0  # PNG filter type 0 (None)
        dst += 1
        src_off = y * stride
        for i in range(stride):
            v = rows_rgba[src_off + i]
            raw[dst] = int((0.0 if v < 0.0 else (1.0 if v > 1.0 else v)) * 255.0 + 0.5)
            dst += 1
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    png_bytes = (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", idat)
        + _png_chunk(b"IEND", b"")
    )
    filepath.write_bytes(png_bytes)


def make_image_from_rgba(
    name: str,
    width: int,
    height: int,
    rows_rgba: list[float],
    tmpdir: str,
    colorspace: str = "sRGB",
) -> bpy.types.Image:
    """Writes a real PNG to tmpdir before bpy.data.images.load + pack so Blender 4.0 never packs blank buffers."""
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


def build_textures(tmpdir: str) -> dict[str, bpy.types.Image]:
    rng = random.Random(42)
    tex: dict[str, bpy.types.Image] = {}

    # 1. Carbon 2x2 Twill Weave (256x256 seamless; bright enough in sRGB so weave reads crisply)
    sz = 256
    cell = 8.0
    c_alb = [1.0] * (sz * sz * 4)
    c_rgh = [1.0] * (sz * sz * 4)
    c_h = [0.0] * (sz * sz)
    for y in range(sz):
        iy = math.floor(y / cell)
        fy = (y / cell) % 1.0
        for x in range(sz):
            ix = math.floor(x / cell)
            fx = (x / cell) % 1.0
            twill = ((ix + iy) % 4) < 2
            u_along = fx if twill else fy
            u_across = fy if twill else fx
            arch = math.sin(u_along * math.pi) * (0.65 + 0.35 * math.sin(u_across * math.pi))
            micro = 0.08 * math.sin(u_across * math.pi * 10.0)
            hval = _clamp01(arch + micro)
            idx = y * sz + x
            c_h[idx] = hval
            alb = (0.14 + 0.06 * hval) if twill else (0.045 + 0.030 * hval)
            rv = (0.34 + 0.10 * (1.0 - hval)) if twill else (0.40 + 0.10 * (1.0 - hval))
            i4 = idx * 4
            c_alb[i4] = alb * 0.96
            c_alb[i4 + 1] = alb * 1.00
            c_alb[i4 + 2] = alb * 1.06
            c_rgh[i4] = c_rgh[i4 + 1] = c_rgh[i4 + 2] = rv
    tex["carbon_alb"] = make_image_from_rgba("CarbonAlbedo", sz, sz, c_alb, tmpdir, "sRGB")
    tex["carbon_rgh"] = make_image_from_rgba("CarbonRough", sz, sz, c_rgh, tmpdir, "Non-Color")
    tex["carbon_nrm"] = make_image_from_rgba("CarbonNorm", sz, sz, height_to_normal_flat(c_h, sz, sz, 2.4), tmpdir, "Non-Color")

    # 2. Slotted Carbon-Ceramic Brake Rotor (256x256 radial polar disc)
    sz = 256
    r_alb = [1.0] * (sz * sz * 4)
    r_rgh = [1.0] * (sz * sz * 4)
    r_h = [0.8] * (sz * sz)
    holes: list[tuple[float, float]] = []
    for k in range(12):
        base_a = k * (2.0 * math.pi / 12.0) + 0.22
        for rad in (0.56, 0.70, 0.84):
            holes.append((math.cos(base_a + rad * 0.35) * rad, math.sin(base_a + rad * 0.35) * rad))
    half = sz * 0.5
    slot_period = math.pi / 4.0
    hole_r2 = 0.026 * 0.026
    for y in range(sz):
        cy = (y - half) / half
        for x in range(sz):
            cx = (x - half) / half
            rr = math.sqrt(cx * cx + cy * cy)
            ang = math.atan2(cy, cx)
            ring_grain = 0.5 + 0.5 * math.sin(rr * 190.0)
            swept = (ang + rr * 2.2) % slot_period
            cut = 1.0 if (abs(swept - 0.14) < 0.022 and 0.44 < rr < 0.94) else 0.0
            if cut < 1.0 and 0.50 < rr < 0.90:
                for hx, hy in holes:
                    if (cx - hx) * (cx - hx) + (cy - hy) * (cy - hy) < hole_r2:
                        cut = 1.0
                        break
            hat = 1.0 if rr < 0.42 else 0.0
            idx = y * sz + x
            r_h[idx] = 0.82 - 0.65 * cut + 0.04 * ring_grain
            bg = (0.34 + 0.10 * ring_grain) * (1.0 - 0.78 * cut) * (1.0 - hat) + 0.14 * hat
            rv = _clamp01(0.38 + 0.10 * ring_grain + 0.42 * cut)
            i4 = idx * 4
            r_alb[i4] = bg * 1.02
            r_alb[i4 + 1] = bg * 0.99
            r_alb[i4 + 2] = bg * 0.96
            r_rgh[i4] = r_rgh[i4 + 1] = r_rgh[i4 + 2] = rv
    tex["rotor_alb"] = make_image_from_rgba("RotorAlbedo", sz, sz, r_alb, tmpdir, "sRGB")
    tex["rotor_rgh"] = make_image_from_rgba("RotorRough", sz, sz, r_rgh, tmpdir, "Non-Color")
    tex["rotor_nrm"] = make_image_from_rgba("RotorNorm", sz, sz, height_to_normal_flat(r_h, sz, sz, 3.2), tmpdir, "Non-Color")

    # 3. Vulcanized Slick Race Tire Rubber (256x256)
    sz = 256
    raw_n = [[rng.gauss(0.5, 0.14) for _ in range(sz)] for _ in range(sz)]
    t_alb = [1.0] * (sz * sz * 4)
    t_rgh = [1.0] * (sz * sz * 4)
    t_h = [0.5] * (sz * sz)
    for y in range(sz):
        rings = 0.06 * math.sin((y / sz) * math.pi * 24.0)
        rn = raw_n[y]
        for x in range(sz):
            sm = 0.5 * rn[x] + 0.25 * rn[(x - 1) % sz] + 0.25 * rn[(x + 1) % sz]
            hv = _clamp01(sm + rings)
            idx = y * sz + x
            t_h[idx] = hv
            tv = 0.08 + 0.04 * hv
            rv = _clamp01(0.85 + 0.09 * (1.0 - hv))
            i4 = idx * 4
            t_alb[i4] = t_alb[i4 + 1] = t_alb[i4 + 2] = tv
            t_rgh[i4] = t_rgh[i4 + 1] = t_rgh[i4 + 2] = rv
    tex["tire_alb"] = make_image_from_rgba("TireAlbedo", sz, sz, t_alb, tmpdir, "sRGB")
    tex["tire_rgh"] = make_image_from_rgba("TireRough", sz, sz, t_rgh, tmpdir, "Non-Color")
    tex["tire_nrm"] = make_image_from_rgba("TireNorm", sz, sz, height_to_normal_flat(t_h, sz, sz, 1.3), tmpdir, "Non-Color")

    # 4. Metallic Paint Micro-Flake Normal & Roughness (128x128)
    sz = 128
    p_rgh = [1.0] * (sz * sz * 4)
    p_h = [0.5] * (sz * sz)
    for i in range(sz * sz):
        fv = rng.random()
        p_h[i] = fv
        rv = 0.18 + 0.06 * fv
        i4 = i * 4
        p_rgh[i4] = p_rgh[i4 + 1] = p_rgh[i4 + 2] = rv
    tex["paint_rgh"] = make_image_from_rgba("PaintRough", sz, sz, p_rgh, tmpdir, "Non-Color")
    tex["paint_nrm"] = make_image_from_rgba("PaintNorm", sz, sz, height_to_normal_flat(p_h, sz, sz, 0.35), tmpdir, "Non-Color")

    return tex


def create_material(
    name: str,
    base_color=(0.5, 0.5, 0.5, 1.0),
    metallic: float = 0.0,
    roughness: float = 0.5,
    coat: float = 0.0,
    coat_rough: float = 0.05,
    alpha: float = 1.0,
    emission=None,
    emission_strength: float = 0.0,
    albedo_img: bpy.types.Image | None = None,
    rough_img: bpy.types.Image | None = None,
    norm_img: bpy.types.Image | None = None,
    norm_strength: float = 1.0,
    uv_scale: tuple[float, float] = (1.0, 1.0),
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (500, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (180, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    set_bsdf_input(bsdf, ("Base Color",), base_color)
    set_bsdf_input(bsdf, ("Metallic",), metallic)
    set_bsdf_input(bsdf, ("Roughness",), roughness)
    set_bsdf_input(bsdf, ("Coat Weight", "Clearcoat"), coat)
    set_bsdf_input(bsdf, ("Coat Roughness", "Clearcoat Roughness"), coat_rough)
    set_bsdf_input(bsdf, ("Specular IOR Level", "Specular"), 0.44)
    set_bsdf_input(bsdf, ("Alpha",), alpha)
    if emission is not None and emission_strength > 0.0:
        set_bsdf_input(bsdf, ("Emission Color", "Emission"), emission)
        set_bsdf_input(bsdf, ("Emission Strength",), emission_strength)

    if alpha < 0.999:
        mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else "HASHED"

    tex_coord = None
    mapping = None
    if any(i is not None for i in (albedo_img, rough_img, norm_img)):
        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        tex_coord.location = (-680, 0)
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.location = (-480, 0)
        mapping.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
        nt.links.new(tex_coord.outputs["UV"], mapping.inputs["Vector"])

    if albedo_img is not None:
        n_alb = nt.nodes.new("ShaderNodeTexImage")
        n_alb.image = albedo_img
        n_alb.location = (-220, 260)
        nt.links.new(mapping.outputs["Vector"], n_alb.inputs["Vector"])
        nt.links.new(n_alb.outputs["Color"], bsdf.inputs["Base Color"])

    if rough_img is not None:
        n_rgh = nt.nodes.new("ShaderNodeTexImage")
        n_rgh.image = rough_img
        n_rgh.location = (-220, -20)
        nt.links.new(mapping.outputs["Vector"], n_rgh.inputs["Vector"])
        nt.links.new(n_rgh.outputs["Color"], bsdf.inputs["Roughness"])

    if norm_img is not None:
        n_nrm_tex = nt.nodes.new("ShaderNodeTexImage")
        n_nrm_tex.image = norm_img
        n_nrm_tex.location = (-220, -300)
        nt.links.new(mapping.outputs["Vector"], n_nrm_tex.inputs["Vector"])
        n_nrm_map = nt.nodes.new("ShaderNodeNormalMap")
        n_nrm_map.location = (0, -300)
        n_nrm_map.inputs["Strength"].default_value = norm_strength
        nt.links.new(n_nrm_tex.outputs["Color"], n_nrm_map.inputs["Color"])
        nt.links.new(n_nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def box_project_uv(bm: bmesh.types.BMesh, scale: float = 1.0) -> None:
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u, v)


def finalize_bmesh_object(
    name: str,
    bm: bmesh.types.BMesh,
    mat: bpy.types.Material,
    smooth: bool = True,
    uv_scale: float = 1.0,
    compute_uv: bool = True,
    subsurf_levels: int = 0,
    edge_split_deg: float = 0.0,
    parent: bpy.types.Object | None = None,
) -> bpy.types.Object:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if compute_uv:
        box_project_uv(bm, scale=uv_scale)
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

    bpy.context.view_layer.objects.active = obj
    if subsurf_levels > 0:
        mod = obj.modifiers.new(name="Subsurf", type="SUBSURF")
        mod.levels = subsurf_levels
        mod.render_levels = subsurf_levels
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if edge_split_deg > 0.0:
        es = obj.modifiers.new(name="EdgeSplit", type="EDGE_SPLIT")
        es.use_edge_angle = True
        es.split_angle = math.radians(edge_split_deg)
        es.use_edge_sharp = False
        bpy.ops.object.modifier_apply(modifier=es.name)

    return obj


def add_box(bm: bmesh.types.BMesh, center, size, rot_euler=(0.0, 0.0, 0.0), bevel_w: float = 0.0) -> None:
    sx, sy, sz = size
    mat = (
        Matrix.Translation(Vector(center))
        @ Matrix.Rotation(rot_euler[2], 4, "Z")
        @ Matrix.Rotation(rot_euler[1], 4, "Y")
        @ Matrix.Rotation(rot_euler[0], 4, "X")
        @ Matrix.Diagonal((sx, sy, sz, 1.0))
    )
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    if bevel_w > 0.0:
        verts = res["verts"]
        edges = [e for e in bm.edges if e.verts[0] in verts and e.verts[1] in verts]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel_w, segments=2, affect="EDGES", clamp_overlap=True)


def add_extruded_profile_x(
    bm: bmesh.types.BMesh,
    profile_yz: list[tuple[float, float]],
    x_min: float,
    x_max: float,
    sweep_fn=None,
    segs_x: int = 1,
) -> None:
    """Lofts a closed YZ airfoil/blade profile from x_min to x_max with optional sweep/dihedral."""
    rings = []
    n_p = len(profile_yz)
    for ix in range(segs_x + 1):
        t = ix / segs_x
        x = x_min + (x_max - x_min) * t
        dy_off, dz_off, sc = (0.0, 0.0, 1.0)
        if sweep_fn is not None:
            dy_off, dz_off, sc = sweep_fn(x)
        cy = sum(p[0] for p in profile_yz) / n_p
        cz = sum(p[1] for p in profile_yz) / n_p
        ring = []
        for py, pz in profile_yz:
            y = cy + (py - cy) * sc + dy_off
            z = cz + (pz - cz) * sc + dz_off
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    for ix in range(segs_x):
        r0 = rings[ix]
        r1 = rings[ix + 1]
        for j in range(n_p):
            jn = (j + 1) % n_p
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])


def eval_wheel_arch_z(y: float, ay: float, arch_r: float, base_z: float) -> float:
    dy = y - ay
    if abs(dy) >= arch_r:
        return base_z
    return max(base_z, (TIRE_R_F if ay < 0 else TIRE_R_R) + math.sqrt(max(0.0, arch_r * arch_r - dy * dy)) - 0.01)


def interp_station(y: float, knots: list[tuple[float, float]]) -> float:
    if y <= knots[0][0]:
        return knots[0][1]
    if y >= knots[-1][0]:
        return knots[-1][1]
    for i in range(len(knots) - 1):
        y0, v0 = knots[i]
        y1, v1 = knots[i + 1]
        if y0 <= y <= y1:
            t = (y - y0) / (y1 - y0)
            s = t * t * (3.0 - 2.0 * t)
            return v0 + (v1 - v0) * s
    return knots[-1][1]


def build_hero_body(mat_body: bpy.types.Material, mat_dark: bpy.types.Material) -> list[bpy.types.Object]:
    """Builds a sculpted multi-station GT3/Hypercar fuselage with real recessed wheel arches and crisp Kamm-tail."""
    objs: list[bpy.types.Object] = []

    half_w_knots = [
        (-2.14, 0.56), (-2.04, 0.78), (-1.86, 0.91), (-1.58, 0.995),
        (-1.34, 1.015), (-1.08, 0.985), (-0.82, 0.925), (-0.42, 0.895),
        (0.08, 0.915), (0.56, 0.965), (0.94, 1.025), (1.34, 1.05),
        (1.68, 1.015), (1.96, 0.955), (2.10, 0.91),
    ]
    hood_deck_z_knots = [
        (-2.14, 0.28), (-2.02, 0.43), (-1.82, 0.54), (-1.56, 0.63),
        (-1.34, 0.66), (-1.02, 0.65), (-0.70, 0.72), (-0.25, 0.75),
        (0.28, 0.77), (0.78, 0.80), (1.18, 0.81), (1.52, 0.77),
        (1.86, 0.725), (2.06, 0.705), (2.10, 0.70),
    ]
    fender_crest_z_knots = [
        (-2.14, 0.30), (-2.00, 0.47), (-1.78, 0.63), (-1.54, 0.75),
        (-1.34, 0.77), (-1.06, 0.745), (-0.80, 0.715), (-0.36, 0.735),
        (0.16, 0.765), (0.68, 0.845), (1.06, 0.90), (1.34, 0.915),
        (1.66, 0.855), (1.92, 0.785), (2.06, 0.735), (2.10, 0.715),
    ]
    center_z_knots = [
        (-2.14, 0.29), (-2.02, 0.44), (-1.80, 0.53), (-1.50, 0.595),
        (-1.20, 0.625), (-0.98, 0.675), (-0.60, 0.70), (0.0, 0.71),
        (0.65, 0.79), (1.15, 0.77), (1.55, 0.735), (1.92, 0.705), (2.10, 0.69),
    ]
    under_z_knots = [
        (-2.14, 0.11), (-1.92, 0.105), (-1.72, 0.11), (-0.92, 0.11),
        (0.88, 0.11), (1.76, 0.135), (1.98, 0.21), (2.10, 0.32),
    ]

    ys = [
        -2.14, -2.06, -1.94, -1.80, -1.68, -1.56, -1.45, -1.34, -1.23, -1.12, -1.00,
        -0.88, -0.72, -0.48, -0.22, 0.04, 0.30, 0.56, 0.78, 0.94, 1.06, 1.18,
        1.34, 1.50, 1.62, 1.74, 1.88, 1.99, 2.07, 2.10,
    ]

    bm = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []

    arch_r_f = TIRE_R_F + 0.055
    arch_r_r = TIRE_R_R + 0.058

    for y in ys:
        hw = interp_station(y, half_w_knots)
        hz = interp_station(y, hood_deck_z_knots)
        fz = interp_station(y, fender_crest_z_knots)
        cz = interp_station(y, center_z_knots)
        uz = interp_station(y, under_z_knots)

        in_f = abs(y - WHEEL_Y_F) < arch_r_f
        in_r = abs(y - WHEEL_Y_R) < arch_r_r
        sill_z = uz
        lip_x = hw
        if in_f:
            sill_z = eval_wheel_arch_z(y, WHEEL_Y_F, arch_r_f, uz)
            depth = math.sqrt(max(0.0, 1.0 - ((y - WHEEL_Y_F) / arch_r_f) ** 2))
            lower_x = hw - 0.33 * depth
            waist_x = hw - 0.16 * depth
        elif in_r:
            sill_z = eval_wheel_arch_z(y, WHEEL_Y_R, arch_r_r, uz)
            depth = math.sqrt(max(0.0, 1.0 - ((y - WHEEL_Y_R) / arch_r_r) ** 2))
            lower_x = hw - 0.35 * depth
            waist_x = hw - 0.16 * depth
        else:
            door_t = 0.0
            if -0.85 < y < 0.78:
                door_t = math.sin(((y + 0.85) / 1.63) * math.pi)
            lower_x = hw - 0.04 - 0.08 * door_t
            waist_x = hw - 0.11 * door_t

        # Sculpted rear buttress crest accentuating wide rear fenders vs sunken engine valley
        buttress = 0.0
        if 0.65 < y < 2.02:
            buttress = 0.032 * math.sin(((y - 0.65) / 1.37) * math.pi)

        mid_side_z = max(sill_z + 0.04, sill_z + (fz - sill_z) * 0.42)
        shoulder_z = max(mid_side_z + 0.03, fz - 0.06)

        pts_half = [
            (0.0, uz),
            (min(lower_x, hw * 0.68), uz),
            (lower_x, sill_z),
            (waist_x, mid_side_z),
            (lip_x, shoulder_z),
            (lip_x * 0.945, fz - 0.012),
            (hw * 0.72, fz + buttress),
            (hw * 0.48, hz + buttress * 0.4),
            (hw * 0.24, cz + 0.004),
            (0.0, cz),
        ]

        full_pts = [(x, y, z) for (x, z) in pts_half]
        for x, z in reversed(pts_half[1:-1]):
            full_pts.append((-x, y, z))

        rings.append([bm.verts.new(p) for p in full_pts])

    n_ring = len(rings[0])
    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for j in range(n_ring):
            jn = (j + 1) % n_ring
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))

    # Quad-paired caps avoid Subsurf pinching on nose and rear Kamm-tail
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])

    body_obj = finalize_bmesh_object(
        "Body_Main",
        bm,
        mat_body,
        smooth=True,
        uv_scale=0.65,
        subsurf_levels=1,
        edge_split_deg=38.0,
    )
    objs.append(body_obj)

    # Inner dark wheel-well liner shells
    bm_well = bmesh.new()
    for ay, ax, tr, tw, arch_r in (
        (WHEEL_Y_F, TRACK_X_F, TIRE_R_F, TIRE_W_F, arch_r_f),
        (WHEEL_Y_R, TRACK_X_R, TIRE_R_R, TIRE_W_R, arch_r_r),
    ):
        for side in (1.0, -1.0):
            n_seg = 16
            r_in = arch_r - 0.008
            x_out = side * (ax + tw * 0.42)
            x_in = side * (ax - tw * 0.65)
            prev_pair = None
            for k in range(n_seg + 1):
                ang = -0.06 + (math.pi + 0.12) * (k / n_seg)
                vy = ay + math.cos(ang) * r_in
                vz = tr + math.sin(ang) * r_in
                v0 = bm_well.verts.new((x_in, vy, max(0.09, vz)))
                v1 = bm_well.verts.new((x_out, vy, max(0.09, vz)))
                if prev_pair is not None:
                    if side > 0:
                        bm_well.faces.new((prev_pair[0], prev_pair[1], v1, v0))
                    else:
                        bm_well.faces.new((prev_pair[1], prev_pair[0], v0, v1))
                prev_pair = (v0, v1)
            add_box(bm_well, (x_in, ay, tr + 0.04), (0.02, r_in * 1.92, r_in * 1.06))

    objs.append(finalize_bmesh_object("WheelWells_Inner", bm_well, mat_dark, smooth=True, uv_scale=1.5))
    return objs


def build_greenhouse_and_interior(
    mat_glass: bpy.types.Material,
    mat_carbon: bpy.types.Material,
    mat_dark: bpy.types.Material,
    mat_accent: bpy.types.Material,
) -> list[bpy.types.Object]:
    objs: list[bpy.types.Object] = []

    # 1. Wide, sleek teardrop wrap-around cockpit canopy glass
    ys = [-1.14, -0.96, -0.72, -0.44, -0.14, 0.18, 0.50, 0.84, 1.18, 1.50]
    hw_g = [0.64, 0.72, 0.75, 0.73, 0.69, 0.63, 0.56, 0.46, 0.34, 0.22]
    base_z = [0.63, 0.66, 0.70, 0.72, 0.74, 0.76, 0.78, 0.80, 0.80, 0.76]
    top_z = [0.66, 0.82, 0.99, 1.10, 1.12, 1.10, 1.05, 0.97, 0.88, 0.78]

    bm_g = bmesh.new()
    rings = []
    n_arc = 14
    for i, y in enumerate(ys):
        w = hw_g[i]
        zb = base_z[i]
        zt = top_z[i]
        ring = []
        for k in range(n_arc + 1):
            t = -1.0 + 2.0 * (k / n_arc)
            x = t * w
            dome = math.sqrt(max(0.0, 1.0 - t * t * 0.84))
            z = zb + (zt - zb) * dome
            ring.append(bm_g.verts.new((x, y, z)))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0 = rings[i]
        r1 = rings[i + 1]
        for k in range(n_arc):
            bm_g.faces.new((r0[k], r1[k], r1[k + 1], r0[k + 1]))

    objs.append(finalize_bmesh_object("Canopy_Glass", bm_g, mat_glass, smooth=True, uv_scale=1.0, subsurf_levels=1))

    # 2. Slim curved carbon A/B-pillars, sleek roof cap & rear engine-bay cooling louvers
    bm_frame = bmesh.new()
    for side in (1.0, -1.0):
        for s in range(7):
            t0 = s / 7.0
            t1 = (s + 1) / 7.0
            tm = 0.5 * (t0 + t1)
            px = side * (0.71 - 0.14 * tm)
            py = -1.02 + 0.68 * tm
            pz = 0.68 + 0.42 * math.sin(tm * math.pi * 0.54)
            add_box(bm_frame, (px, py, pz), (0.032, 0.13, 0.032), rot_euler=(-0.54, 0.0, side * 0.15), bevel_w=0.005)
        add_box(bm_frame, (side * 0.48, 0.56, 0.96), (0.030, 0.98, 0.028), rot_euler=(0.24, 0.0, -side * 0.22), bevel_w=0.004)
    # Contoured thin roof crown cap (never boxy!)
    roof_prof = [(-0.34, 1.095), (-0.08, 1.128), (0.28, 1.112), (0.56, 1.045), (0.56, 1.028), (0.28, 1.092), (-0.08, 1.106), (-0.34, 1.078)]
    add_extruded_profile_x(bm_frame, roof_prof, -0.44, 0.44, sweep_fn=lambda x: (0.0, -0.14 * (x * x), 1.0), segs_x=8)
    # Engine-bay horizontal carbon cooling louvers
    for k in range(6):
        ly = 0.88 + k * 0.165
        lz = 0.835 - k * 0.015
        lw = 0.62 - k * 0.025
        add_box(bm_frame, (0.0, ly, lz), (lw, 0.105, 0.016), rot_euler=(0.26, 0.0, 0.0), bevel_w=0.003)
    objs.append(finalize_bmesh_object("Canopy_Frame", bm_frame, mat_carbon, smooth=True, uv_scale=2.6, edge_split_deg=32.0))

    # 3. Dark interior cockpit tub, bucket seats, roll hoop, dashboard
    bm_int = bmesh.new()
    add_box(bm_int, (0.0, -0.02, 0.34), (1.16, 1.24, 0.14))
    add_box(bm_int, (0.0, -0.62, 0.66), (1.12, 0.42, 0.24), rot_euler=(-0.15, 0.0, 0.0), bevel_w=0.03)
    for sx in (0.29, -0.29):
        add_box(bm_int, (sx, 0.08, 0.44), (0.38, 0.44, 0.10), bevel_w=0.02)
        add_box(bm_int, (sx, 0.29, 0.68), (0.36, 0.10, 0.54), rot_euler=(0.24, 0.0, 0.0), bevel_w=0.02)
        add_box(bm_int, (sx - 0.17, 0.22, 0.64), (0.05, 0.24, 0.36), rot_euler=(0.22, 0.0, 0.0), bevel_w=0.01)
        add_box(bm_int, (sx + 0.17, 0.22, 0.64), (0.05, 0.24, 0.36), rot_euler=(0.22, 0.0, 0.0), bevel_w=0.01)
    add_box(bm_int, (0.0, -0.08, 0.52), (0.14, 0.96, 0.24), bevel_w=0.015)
    for side in (1.0, -1.0):
        add_box(bm_int, (side * 0.42, 0.36, 0.80), (0.045, 0.045, 0.58), bevel_w=0.01)
    add_box(bm_int, (0.0, 0.36, 1.07), (0.86, 0.045, 0.045), bevel_w=0.01)
    objs.append(finalize_bmesh_object("Cockpit_Interior", bm_int, mat_dark, smooth=True, uv_scale=1.5, edge_split_deg=40.0))

    # 4. Steering wheel (exact node name STEER_HR)
    bm_sw = bmesh.new()
    add_box(bm_sw, (0.0, 0.0, 0.0), (0.24, 0.028, 0.105), bevel_w=0.008)
    for side in (1.0, -1.0):
        add_box(bm_sw, (side * 0.132, 0.0, 0.0), (0.036, 0.042, 0.145), bevel_w=0.012)
    steer_obj = finalize_bmesh_object("STEER_HR", bm_sw, mat_carbon, smooth=True, uv_scale=3.0, edge_split_deg=35.0)
    steer_obj.location = (0.29, -0.26, 0.72)
    steer_obj.rotation_euler = (0.22, 0.0, 0.0)
    objs.append(steer_obj)

    bm_tdc = bmesh.new()
    add_box(bm_tdc, (0.0, 0.0, 0.056), (0.018, 0.032, 0.012))
    tdc_obj = finalize_bmesh_object("STEER_TDC", bm_tdc, mat_accent, smooth=False, parent=steer_obj)
    objs.append(tdc_obj)

    return objs


def add_hollow_pipe_y(bm: bmesh.types.BMesh, cx: float, y0: float, y1: float, cz: float, r_out: float, r_in: float, segs: int = 24) -> None:
    rings_out0, rings_out1 = [], []
    rings_in0, rings_in1 = [], []
    for i in range(segs):
        a = (i / segs) * 2.0 * math.pi
        ca, sa = math.cos(a), math.sin(a)
        rings_out0.append(bm.verts.new((cx + ca * r_out, y0, cz + sa * r_out)))
        rings_out1.append(bm.verts.new((cx + ca * r_out * 0.94, y1, cz + sa * r_out * 0.94)))
        rings_in0.append(bm.verts.new((cx + ca * r_in, y0, cz + sa * r_in)))
        rings_in1.append(bm.verts.new((cx + ca * r_in, y1, cz + sa * r_in)))
    for i in range(segs):
        inext = (i + 1) % segs
        bm.faces.new((rings_out0[i], rings_out0[inext], rings_out1[inext], rings_out1[i]))
        bm.faces.new((rings_in0[inext], rings_in0[i], rings_in1[i], rings_in1[inext]))
        bm.faces.new((rings_out1[i], rings_out1[inext], rings_in1[inext], rings_in1[i]))
        bm.faces.new((rings_in0[i], rings_in0[inext], rings_out0[inext], rings_out0[i]))


def build_aero_kit(
    mat_carbon: bpy.types.Material,
    mat_exhaust: bpy.types.Material,
    mat_dark: bpy.types.Material,
) -> list[bpy.types.Object]:
    objs: list[bpy.types.Object] = []
    bm = bmesh.new()

    # 1. Front carbon splitter with curved leading edge & endplates
    splitter_prof = [(-2.22, 0.085), (-1.78, 0.085), (-1.78, 0.116), (-2.16, 0.116), (-2.22, 0.100)]
    add_extruded_profile_x(
        bm,
        splitter_prof,
        -0.96,
        0.96,
        sweep_fn=lambda x: (0.095 * (x * x), 0.0, 1.0),
        segs_x=10,
    )
    for side in (1.0, -1.0):
        add_box(bm, (side * 0.96, -1.94, 0.165), (0.024, 0.34, 0.16), bevel_w=0.004)
        add_box(bm, (side * 0.94, -1.86, 0.34), (0.14, 0.28, 0.015), rot_euler=(-0.18, side * 0.12, side * 0.22), bevel_w=0.003)
        add_box(bm, (side * 0.92, -1.78, 0.45), (0.10, 0.20, 0.014), rot_euler=(-0.22, side * 0.10, side * 0.18), bevel_w=0.003)
        add_box(bm, (side * 0.915, 0.0, 0.112), (0.17, 1.88, 0.026), bevel_w=0.006)
        add_box(bm, (side * 0.97, 0.72, 0.19), (0.024, 0.38, 0.17), rot_euler=(0.0, 0.0, side * 0.08), bevel_w=0.004)
        add_box(bm, (side * 0.87, 0.44, 0.56), (0.16, 0.42, 0.26), rot_euler=(0.0, 0.0, -side * 0.12), bevel_w=0.02)
        # Sleek carbon teardrop side mirrors on slender stalks
        add_box(bm, (side * 0.88, -0.58, 0.79), (0.16, 0.042, 0.018), rot_euler=(0.0, -side * 0.36, 0.0), bevel_w=0.004)
        add_box(bm, (side * 0.985, -0.56, 0.845), (0.125, 0.175, 0.064), rot_euler=(0.0, 0.0, -side * 0.18), bevel_w=0.022)

    # 2. Roof air scoop & LMP shark fin spine
    scoop_prof = [(0.16, 1.11), (0.64, 1.04), (0.58, 1.215), (0.24, 1.21)]
    add_extruded_profile_x(bm, scoop_prof, -0.10, 0.10, segs_x=2)
    fin_prof = [(0.52, 0.82), (1.76, 0.77), (1.76, 0.91), (1.10, 1.04), (0.52, 1.145)]
    add_extruded_profile_x(bm, fin_prof, -0.012, 0.012, segs_x=1)

    # 3. Rear GT3 Swan-Neck Wing (cambered airfoil + Gurney lip + curved teardrop endplates)
    wing_prof = [
        (1.86, 1.065),
        (1.96, 1.032),
        (2.12, 1.048),
        (2.21, 1.095),
        (2.15, 1.102),
        (1.99, 1.072),
    ]
    add_extruded_profile_x(
        bm,
        wing_prof,
        -0.96,
        0.96,
        sweep_fn=lambda x: (-0.032 * (x * x), 0.020 * abs(x), 1.0),
        segs_x=12,
    )
    for side in (1.0, -1.0):
        pylon_prof = [
            (1.66, 0.76),
            (1.76, 0.76),
            (1.84, 1.108),
            (1.95, 1.114),
            (1.95, 1.068),
            (1.83, 1.068),
            (1.75, 0.92),
        ]
        add_extruded_profile_x(bm, pylon_prof, side * 0.25 - 0.016, side * 0.25 + 0.016, segs_x=1)
        end_prof = [
            (1.78, 0.90),
            (1.94, 0.875),
            (2.14, 0.915),
            (2.22, 1.06),
            (2.20, 1.145),
            (1.94, 1.142),
            (1.81, 1.08),
        ]
        add_extruded_profile_x(bm, end_prof, side * 0.96 - 0.012, side * 0.96 + 0.012, segs_x=1)

    # 4. Rear carbon bumper frame + deep 6-strake tapered venturi diffuser
    add_box(bm, (0.0, 2.09, 0.67), (1.78, 0.07, 0.08), bevel_w=0.010)
    add_box(bm, (0.0, 1.98, 0.14), (1.50, 0.44, 0.030), rot_euler=(0.18, 0.0, 0.0), bevel_w=0.005)
    for sx in (-0.66, -0.40, -0.14, 0.14, 0.40, 0.66):
        add_box(bm, (sx, 2.00, 0.21), (0.020, 0.42, 0.23), rot_euler=(0.18, 0.0, 0.0), bevel_w=0.003)
    # Rear horizontal carbon splitter lip framing the exhaust zone
    add_box(bm, (0.0, 2.125, 0.34), (1.64, 0.08, 0.026), bevel_w=0.004)
    for side in (1.0, -1.0):
        # Side rear vent surround trim
        add_box(bm, (side * 0.81, 2.10, 0.49), (0.08, 0.09, 0.30), bevel_w=0.008)

    objs.append(finalize_bmesh_object("Aero_Carbon", bm, mat_carbon, smooth=True, uv_scale=2.6, edge_split_deg=32.0))

    # 5. Deep recessed dark rear vent grille & front splitter intake
    bm_gr = bmesh.new()
    add_box(bm_gr, (0.0, 2.105, 0.49), (1.56, 0.05, 0.28), bevel_w=0.006)
    add_box(bm_gr, (0.0, 2.115, 0.67), (1.74, 0.05, 0.068), bevel_w=0.005)
    add_box(bm_gr, (0.0, -2.115, 0.24), (1.24, 0.08, 0.20), bevel_w=0.01)
    for side in (1.0, -1.0):
        add_box(bm_gr, (side * 0.84, 0.42, 0.55), (0.14, 0.32, 0.22), rot_euler=(0.0, 0.0, -side * 0.10))
        # Dark recessed exhaust backing cavity behind pipes
        add_box(bm_gr, (side * 0.16, 2.09, 0.39), (0.16, 0.06, 0.16))
    objs.append(finalize_bmesh_object("Grilles_Dark", bm_gr, mat_dark, smooth=False, uv_scale=2.0))

    # 6. True hollow chamfered dual titanium exhaust tips
    bm_ex = bmesh.new()
    for sx in (-0.17, 0.17):
        add_hollow_pipe_y(bm_ex, sx, 2.06, 2.195, 0.435, r_out=0.064, r_in=0.049, segs=24)
    objs.append(finalize_bmesh_object("Exhaust_Titanium", bm_ex, mat_exhaust, smooth=True, uv_scale=2.0, edge_split_deg=42.0))
    return objs


def build_lights(
    mat_hl_led: bpy.types.Material,
    mat_hl_glass: bpy.types.Material,
    mat_tl_led: bpy.types.Material,
    mat_dark: bpy.types.Material,
) -> list[bpy.types.Object]:
    objs: list[bpy.types.Object] = []

    bm_h_bg = bmesh.new()
    bm_h_led = bmesh.new()
    bm_h_gl = bmesh.new()
    for side in (1.0, -1.0):
        add_box(bm_h_bg, (side * 0.67, -1.94, 0.50), (0.28, 0.28, 0.10), rot_euler=(0.24, side * 0.12, -side * 0.22), bevel_w=0.01)
        for dx, dz, lw in ((-0.075, 0.012, 0.036), (-0.015, 0.008, 0.036), (0.045, 0.002, 0.036), (0.095, -0.004, 0.028)):
            add_box(
                bm_h_led,
                (side * (0.67 + dx * side), -2.01, 0.505 + dz),
                (lw, 0.09, 0.022),
                rot_euler=(0.26, 0.0, -side * 0.20),
                bevel_w=0.004,
            )
        add_box(
            bm_h_led,
            (side * 0.67, -1.99, 0.478),
            (0.22, 0.06, 0.014),
            rot_euler=(0.24, 0.0, -side * 0.22),
            bevel_w=0.003,
        )
        add_box(
            bm_h_gl,
            (side * 0.67, -1.98, 0.515),
            (0.295, 0.24, 0.022),
            rot_euler=(0.30, side * 0.12, -side * 0.22),
            bevel_w=0.008,
        )

    objs.append(finalize_bmesh_object("Headlight_Housing", bm_h_bg, mat_dark, smooth=True))
    objs.append(finalize_bmesh_object("Headlight_LED", bm_h_led, mat_hl_led, smooth=True))
    objs.append(finalize_bmesh_object("Headlight_Glass", bm_h_gl, mat_hl_glass, smooth=True))

    # Zero-clip full-width slim rear LED blade bar mounted strictly behind the flat carbon rear bezel (Y=2.142..2.168)
    bm_tl = bmesh.new()
    bar_prof = [(2.142, 0.658), (2.168, 0.658), (2.168, 0.684), (2.142, 0.684)]
    add_extruded_profile_x(
        bm_tl,
        bar_prof,
        -0.81,
        0.81,
        sweep_fn=lambda x: (-0.012 * (x * x), 0.008 * (x * x), 1.0),
        segs_x=14,
    )
    for side in (1.0, -1.0):
        add_box(bm_tl, (side * 0.80, 2.150, 0.625), (0.026, 0.030, 0.125), bevel_w=0.004)
    # Central F1/GT3 diffuser rain light
    add_box(bm_tl, (0.0, 2.178, 0.255), (0.068, 0.024, 0.092), bevel_w=0.005)
    objs.append(finalize_bmesh_object("Taillight_LED", bm_tl, mat_tl_led, smooth=True, edge_split_deg=35.0))

    return objs


def build_wheel_assembly(
    corner_empty_name: str,
    corner_tag: str,
    center_xyz: tuple[float, float, float],
    tire_r: float,
    tire_w: float,
    rim_r: float,
    rotor_r: float,
    is_left: bool,
    is_front: bool,
    mat_tire: bpy.types.Material,
    mat_rim: bpy.types.Material,
    mat_rotor: bpy.types.Material,
    mat_caliper: bpy.types.Material,
) -> list[bpy.types.Object]:
    objs: list[bpy.types.Object] = []
    side = 1.0 if is_left else -1.0
    hw = tire_w * 0.5

    # Empty parent at exact axle center (matched by CAR_CONFIGS.apex1000.wheelNodePatterns)
    empty = bpy.data.objects.new(corner_empty_name, None)
    empty.location = center_xyz
    bpy.context.scene.collection.objects.link(empty)
    objs.append(empty)

    # 1. Slick Tire (toroidal cross-section around X axis)
    n_rad = 44
    prof = [
        (-hw * 0.90, rim_r + 0.005),
        (-hw, rim_r + 0.042),
        (-hw * 0.98, tire_r - 0.022),
        (-hw * 0.84, tire_r),
        (0.0, tire_r + 0.002),
        (hw * 0.84, tire_r),
        (hw * 0.98, tire_r - 0.022),
        (hw, rim_r + 0.042),
        (hw * 0.90, rim_r + 0.005),
        (hw * 0.82, rim_r - 0.004),
        (-hw * 0.82, rim_r - 0.004),
    ]
    bm_t = bmesh.new()
    uv_t = bm_t.loops.layers.uv.verify()
    rings = []
    for i in range(n_rad):
        a = (i / n_rad) * 2.0 * math.pi
        ca, sa = math.cos(a), math.sin(a)
        rings.append([bm_t.verts.new((px, ca * pr, sa * pr)) for (px, pr) in prof])
    np_len = len(prof)
    for i in range(n_rad):
        r0 = rings[i]
        r1 = rings[(i + 1) % n_rad]
        u0 = (i / n_rad) * 3.0
        u1 = ((i + 1) / n_rad) * 3.0
        for j in range(np_len):
            jn = (j + 1) % np_len
            f = bm_t.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
            v0 = j / np_len
            v1 = (j + 1) / np_len
            uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_t].uv = uv
    objs.append(finalize_bmesh_object(f"Tyre_{corner_tag}", bm_t, mat_tire, smooth=True, compute_uv=False, parent=empty))

    # 2. Forged Deep-Dish 10-Spoke Concave Rim
    bm_r = bmesh.new()
    # Barrel rim cylinder profile
    rim_prof = [
        (-hw * 0.80, rim_r + 0.008),
        (-hw * 0.72, rim_r - 0.016),
        (hw * 0.56, rim_r - 0.018),
        (hw * 0.78, rim_r + 0.010),
        (hw * 0.84, rim_r + 0.008),
        (hw * 0.84, rim_r - 0.010),
        (hw * 0.68, rim_r - 0.024),
        (-hw * 0.68, rim_r - 0.024),
        (-hw * 0.80, rim_r - 0.010),
    ]
    rrings = []
    for i in range(n_rad):
        a = (i / n_rad) * 2.0 * math.pi
        ca, sa = math.cos(a), math.sin(a)
        rrings.append([bm_r.verts.new((side * px, ca * pr, sa * pr)) for (px, pr) in rim_prof])
    nrp = len(rim_prof)
    for i in range(n_rad):
        r0 = rrings[i]
        r1 = rrings[(i + 1) % n_rad]
        for j in range(nrp):
            jn = (j + 1) % nrp
            if side > 0:
                bm_r.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
            else:
                bm_r.faces.new((r0[j], r0[jn], r1[jn], r1[j]))

    # 5 twin Y-spokes (= 10 concave spokes) sweeping inward toward hub
    hub_x = side * hw * 0.36
    outer_x = side * hw * 0.74
    for s in range(5):
        base_a = s * (2.0 * math.pi / 5.0)
        for fork in (-1.0, 1.0):
            a_in = base_a + fork * 0.09
            a_out = base_a + fork * 0.255
            p0 = Vector((hub_x, math.cos(a_in) * 0.068, math.sin(a_in) * 0.068))
            p1 = Vector((outer_x, math.cos(a_out) * (rim_r - 0.018), math.sin(a_out) * (rim_r - 0.018)))
            mid = (p0 + p1) * 0.5
            vec = p1 - p0
            length = vec.length
            quat = vec.normalized().to_track_quat("Y", "X")
            mat_sp = Matrix.Translation(mid) @ quat.to_matrix().to_4x4() @ Matrix.Diagonal((0.022, length, 0.021, 1.0))
            bmesh.ops.create_cube(bm_r, size=1.0, matrix=mat_sp)

    # Central hub bell
    bmesh.ops.create_cone(
        bm_r,
        cap_ends=True,
        segments=24,
        radius1=0.078,
        radius2=0.072,
        depth=0.07,
        matrix=Matrix.Translation((hub_x, 0.0, 0.0)) @ Matrix.Rotation(math.pi * 0.5, 4, "Y"),
    )
    objs.append(finalize_bmesh_object(f"Rim_{corner_tag}", bm_r, mat_rim, smooth=True, uv_scale=2.0, parent=empty))

    # Anodized cyan center-lock nut accent
    bm_nut = bmesh.new()
    bmesh.ops.create_cone(
        bm_nut,
        cap_ends=True,
        segments=6,
        radius1=0.040,
        radius2=0.036,
        depth=0.036,
        matrix=Matrix.Translation((hub_x + side * 0.042, 0.0, 0.0)) @ Matrix.Rotation(math.pi * 0.5, 4, "Y"),
    )
    objs.append(finalize_bmesh_object(f"CenterLock_{corner_tag}", bm_nut, mat_caliper, smooth=False, uv_scale=3.0, parent=empty))

    # 3. Slotted Carbon-Ceramic Brake Rotor (with planar circular UVs for radial texture!)
    bm_d = bmesh.new()
    uv_d = bm_d.loops.layers.uv.verify()
    disc_x = side * (hw * 0.12)
    bmesh.ops.create_cone(
        bm_d,
        cap_ends=True,
        segments=36,
        radius1=rotor_r,
        radius2=rotor_r,
        depth=0.032,
        matrix=Matrix.Translation((disc_x, 0.0, 0.0)) @ Matrix.Rotation(math.pi * 0.5, 4, "Y"),
    )
    for f in bm_d.faces:
        for loop in f.loops:
            co = loop.vert.co
            u = 0.5 + (co.y / (rotor_r * 2.04))
            v = 0.5 + (co.z / (rotor_r * 2.04))
            loop[uv_d].uv = (u, v)
    objs.append(finalize_bmesh_object(f"BrakeDisc_{corner_tag}", bm_d, mat_rotor, smooth=True, compute_uv=False, parent=empty))

    # 4. Stationary 6-piston Brake Caliper (parented at scene root, NEVER spins!)
    bm_cal = bmesh.new()
    cal_y_sign = 1.0 if is_front else -1.0  # inward-mounted between axles
    cx, cy, cz = center_xyz
    cal_world_x = cx + side * (hw * 0.14)
    cal_world_y = cy + cal_y_sign * (rotor_r * 0.86)
    cal_world_z = cz + 0.035
    add_box(
        bm_cal,
        (cal_world_x, cal_world_y, cal_world_z),
        (0.088, 0.115, 0.215),
        rot_euler=(cal_y_sign * -0.18, 0.0, 0.0),
        bevel_w=0.016,
    )
    objs.append(finalize_bmesh_object(f"Caliper_{corner_tag}", bm_cal, mat_caliper, smooth=True, uv_scale=2.5))

    return objs


def count_total_triangles() -> int:
    total = 0
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            for p in obj.data.polygons:
                total += max(1, len(p.vertices) - 2)
    return total


def main() -> None:
    clear_scene()
    with tempfile.TemporaryDirectory() as tmpdir:
        textures = build_textures(tmpdir)

        mat_body = create_material(
            "EXT_BODY",
            base_color=(0.085, 0.105, 0.145, 1.0),
            metallic=0.36,
            roughness=0.20,
            coat=0.90,
            coat_rough=0.06,
            rough_img=textures["paint_rgh"],
            norm_img=textures["paint_nrm"],
            norm_strength=0.08,
            uv_scale=(6.0, 6.0),
        )
        mat_carbon = create_material(
            "EXT_CARBON",
            base_color=(0.05, 0.055, 0.065, 1.0),
            metallic=0.10,
            roughness=0.42,
            coat=0.22,
            coat_rough=0.28,
            albedo_img=textures["carbon_alb"],
            rough_img=textures["carbon_rgh"],
            norm_img=textures["carbon_nrm"],
            norm_strength=0.75,
            uv_scale=(4.0, 4.0),
        )
        mat_glass = create_material(
            "EXT_GLASS",
            base_color=(0.04, 0.075, 0.115, 1.0),
            metallic=0.12,
            roughness=0.04,
            coat=1.0,
            coat_rough=0.02,
            alpha=0.56,
        )
        mat_hl_glass = create_material(
            "HEADLIGHT_GLASS",
            base_color=(0.82, 0.90, 0.96, 1.0),
            metallic=0.08,
            roughness=0.03,
            coat=1.0,
            coat_rough=0.02,
            alpha=0.28,
        )
        mat_hl_led = create_material(
            "HEADLIGHT_LED",
            base_color=(0.74, 0.94, 1.0, 1.0),
            metallic=0.0,
            roughness=0.12,
            emission=(0.72, 0.94, 1.0, 1.0),
            emission_strength=3.8,
        )
        mat_tl_led = create_material(
            "REAR_LED",
            base_color=(1.0, 0.12, 0.14, 1.0),
            metallic=0.0,
            roughness=0.12,
            coat=1.0,
            coat_rough=0.04,
            emission=(1.0, 0.08, 0.11, 1.0),
            emission_strength=3.2,
        )
        mat_tire = create_material(
            "EXT_Tyre",
            base_color=(0.06, 0.062, 0.066, 1.0),
            metallic=0.0,
            roughness=0.89,
            albedo_img=textures["tire_alb"],
            rough_img=textures["tire_rgh"],
            norm_img=textures["tire_nrm"],
            norm_strength=0.45,
            uv_scale=(2.0, 2.0),
        )
        mat_rim = create_material(
            "RIM_METAL",
            base_color=(0.14, 0.165, 0.20, 1.0),
            metallic=0.90,
            roughness=0.20,
        )
        mat_rotor = create_material(
            "BRAKE_DISC",
            base_color=(0.32, 0.31, 0.30, 1.0),
            metallic=0.72,
            roughness=0.42,
            albedo_img=textures["rotor_alb"],
            rough_img=textures["rotor_rgh"],
            norm_img=textures["rotor_nrm"],
            norm_strength=0.90,
        )
        mat_caliper = create_material(
            "BRAKE_CALIPER",
            base_color=(0.0, 0.80, 1.0, 1.0),
            metallic=0.55,
            roughness=0.22,
            coat=0.85,
            coat_rough=0.06,
            emission=(0.0, 0.55, 0.82, 1.0),
            emission_strength=0.35,
        )
        mat_exhaust = create_material(
            "EXHAUST_METAL",
            base_color=(0.44, 0.41, 0.39, 1.0),
            metallic=0.94,
            roughness=0.24,
        )
        mat_dark = create_material(
            "INT_DARK",
            base_color=(0.035, 0.038, 0.045, 1.0),
            metallic=0.08,
            roughness=0.78,
        )

        build_hero_body(mat_body, mat_dark)
        build_greenhouse_and_interior(mat_glass, mat_carbon, mat_dark, mat_caliper)
        build_aero_kit(mat_carbon, mat_exhaust, mat_dark)
        build_lights(mat_hl_led, mat_hl_glass, mat_tl_led, mat_dark)

        build_wheel_assembly("WHEEL_LF", "FL", (TRACK_X_F, WHEEL_Y_F, TIRE_R_F), TIRE_R_F, TIRE_W_F, RIM_R_F, ROTOR_R_F, True, True, mat_tire, mat_rim, mat_rotor, mat_caliper)
        build_wheel_assembly("WHEEL_RF", "FR", (-TRACK_X_F, WHEEL_Y_F, TIRE_R_F), TIRE_R_F, TIRE_W_F, RIM_R_F, ROTOR_R_F, False, True, mat_tire, mat_rim, mat_rotor, mat_caliper)
        build_wheel_assembly("WHEEL_LR", "RL", (TRACK_X_R, WHEEL_Y_R, TIRE_R_R), TIRE_R_R, TIRE_W_R, RIM_R_R, ROTOR_R_R, True, False, mat_tire, mat_rim, mat_rotor, mat_caliper)
        build_wheel_assembly("WHEEL_RR", "RR", (-TRACK_X_R, WHEEL_Y_R, TIRE_R_R), TIRE_R_R, TIRE_W_R, RIM_R_R, ROTOR_R_R, False, False, mat_tire, mat_rim, mat_rotor, mat_caliper)

        tri_count = count_total_triangles()
        OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.export_scene.gltf(
            filepath=str(OUT_PATH),
            export_format="GLB",
            export_yup=True,
            export_apply=True,
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
            export_image_format="AUTO",
        )
        size_mb = OUT_PATH.stat().st_size / (1024.0 * 1024.0)
        print(f"[APEX BLENDER] Exported {OUT_PATH} | Tris={tri_count} | Size={size_mb:.2f} MB")


if __name__ == "__main__":
    main()
