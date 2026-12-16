"""Procedural premium cricket stadium geometry generator for headless Blender."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Callable

import bmesh
import bpy
from mathutils import Matrix, Vector

try:
    from tools.cricket.common import PUBLIC_ASSETS_DIR, export_scene_glb, upsert_manifest_entry
except ImportError:
    from common import PUBLIC_ASSETS_DIR, export_scene_glb, upsert_manifest_entry

# Stadium dimensions in metres (Blender Z-up -> glTF/Three.js Y-up on export).
PITCH_LENGTH = 20.12
PITCH_WIDTH = 3.05
# Flat shoulders carry the popping crease past the sides of the named match strip.
PITCH_PAINT_WIDTH = 3.86
POPPING_CREASE_Y = 8.84
BOWLING_CREASE_Y = 10.035
RETURN_CREASE_X = 1.32
WIDE_GUIDE_X = 0.89
STUMP_SPACING = 0.114

OVAL_RX = 64.0
OVAL_RY = 70.0
CIRCLE_30YD_RADIUS = 27.43

# Graphics V3: 32 sectors (was 16) for a smooth bowl; individual seats (SEAT_PITCH) instead of continuous strips.
NUM_SECTORS = 32
BAYS_PER_SECTOR = 2
AISLE_DEG = 1.1
SEAT_PITCH = 0.52


def _hex_to_linear_rgb(hex_color: str) -> tuple[float, float, float]:
    """Convert an sRGB #RRGGBB hex string to linear RGB floats."""
    cleaned = hex_color.lstrip("#")
    if len(cleaned) != 6:
        raise ValueError(f"Expected #RRGGBB hex color, got: {hex_color!r}")
    srgb = [int(cleaned[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    linear = [
        c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        for c in srgb
    ]
    return (linear[0], linear[1], linear[2])


def _make_material(
    name: str,
    hex_color: str,
    *,
    roughness: float = 0.7,
    metallic: float = 0.0,
    emission_hex: str | None = None,
    emission_strength: float = 0.0,
) -> bpy.types.Material:
    """Create a Principled BSDF material compatible with Blender 4/5 glTF export."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=name)
    if not getattr(mat, "use_nodes", True) or mat.node_tree is None:
        mat.use_nodes = True

    linear_rgb = _hex_to_linear_rgb(hex_color)
    rgba = (*linear_rgb, 1.0)
    mat.diffuse_color = rgba

    tree = mat.node_tree
    bsdf = next((n for n in tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
    output = next((n for n in tree.nodes if n.type == "OUTPUT_MATERIAL"), None)
    if output is None:
        output = tree.nodes.new("ShaderNodeOutputMaterial")
    if not output.inputs["Surface"].is_linked:
        tree.links.new(bsdf.outputs["BSDF"], output.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic

    if emission_hex is not None and emission_strength > 0.0:
        em_rgba = (*_hex_to_linear_rgb(emission_hex), 1.0)
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = em_rgba
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength

    return mat


def _create_materials() -> dict[str, bpy.types.Material]:
    """Create the Stadium* materials using the Horizon palette."""
    specs = [
        ("Stadium_Grass", "#2D5D40", 0.92, 0.0, None, 0.0),
        ("Stadium_OutfieldApron", "#234733", 0.95, 0.0, None, 0.0),
        ("Stadium_Pitch", "#B8A27A", 0.88, 0.0, None, 0.0),
        ("Stadium_BoundaryRope", "#F4F7FA", 0.75, 0.0, None, 0.0),
        ("Stadium_BoundaryPad", "#FF7A18", 0.55, 0.0, None, 0.0),
        ("Stadium_Concrete", "#3A4656", 0.88, 0.0, None, 0.0),
        ("Stadium_StandsNavy", "#0B1426", 0.62, 0.15, None, 0.0),
        ("Stadium_SeatRoyal", "#1649B8", 0.50, 0.05, None, 0.0),
        ("Stadium_SeatOrange", "#FF7A18", 0.50, 0.05, None, 0.0),
        ("Stadium_SeatGold", "#FFCA65", 0.45, 0.10, None, 0.0),
        ("Stadium_RoofCanopy", "#E6EDF5", 0.45, 0.05, None, 0.0),
        ("Stadium_SteelDark", "#182129", 0.42, 0.75, None, 0.0),
        ("Stadium_FloodlightTower", "#C8D2DC", 0.38, 0.70, None, 0.0),
        ("Stadium_FloodlightLamp", "#FFF6E5", 0.20, 0.0, "#FFF6E5", 3.5),
        ("Stadium_ScoreboardScreen", "#0A1A36", 0.20, 0.10, "#1649B8", 0.35),
        ("Stadium_AdBoardPanel", "#1649B8", 0.35, 0.05, "#1649B8", 0.15),
        ("Stadium_SightScreen", "#F4F7FA", 0.92, 0.0, None, 0.0),
        ("Stadium_PavilionWhite", "#EEE7D8", 0.80, 0.0, None, 0.0),
        ("Stadium_PavilionRoof", "#8E3B2E", 0.70, 0.0, None, 0.0),
        ("Stadium_PavilionGlass", "#1B2A3A", 0.15, 0.30, "#3A5A7A", 0.2),
        # Graphics V3: seat materials are used by the Seats object only (it carries baked vertex light); the bands and
        # trims that shared the seat colours get their own materials (they carry the lightmap UVs).
        ("Stadium_TrimGold", "#E0B45A", 0.45, 0.10, None, 0.0),
        ("Stadium_TrimOrange", "#E86A1C", 0.50, 0.05, None, 0.0),
        ("Stadium_GlassBalustrade", "#9DB4C8", 0.08, 0.0, None, 0.0),
        ("Stadium_Vomitory", "#07090C", 0.95, 0.0, None, 0.0),
        ("Stadium_Soffit", "#C9CDD2", 0.75, 0.10, None, 0.0),
        ("Stadium_Timber", "#6E4A2E", 0.65, 0.0, None, 0.0),
        ("Stadium_ClockFace", "#F6F1E3", 0.40, 0.0, "#F6F1E3", 0.15),
        ("Stadium_AdBoardLED", "#FFFFFF", 0.35, 0.0, "#FFFFFF", 1.0),
    ]
    return {
        name: _make_material(
            name,
            color,
            roughness=rough,
            metallic=metal,
            emission_hex=em_hex,
            emission_strength=em_str,
        )
        for name, color, rough, metal, em_hex, em_str in specs
    }


def _oval_point_and_normal(
    rx: float, ry: float, theta: float, dr: float = 0.0
) -> tuple[Vector, Vector, Vector]:
    """Return (point_xy0, outward_normal_xy0, clockwise_tangent_xy0) on an offset oval."""
    st = math.sin(theta)
    ct = math.cos(theta)
    nx_raw = ry * st
    ny_raw = rx * ct
    n_len = math.hypot(nx_raw, ny_raw)
    if n_len < 1e-8:
        normal = Vector((st, ct, 0.0)).normalized()
    else:
        normal = Vector((nx_raw / n_len, ny_raw / n_len, 0.0))
    base = Vector((rx * st, ry * ct, 0.0))
    point = base + normal * dr
    tangent = Vector((normal.y, -normal.x, 0.0)).normalized()
    return point, normal, tangent


class MeshBuilder:
    """Helper wrapping bmesh construction with explicit outward normals, UVs, and materials."""

    def __init__(self) -> None:
        self.bm = bmesh.new()
        self.uv_layer = self.bm.loops.layers.uv.verify()
        self.materials: list[bpy.types.Material] = []
        self._mat_indices: dict[str, int] = {}

    def _mat_index(self, mat: bpy.types.Material) -> int:
        idx = self._mat_indices.get(mat.name)
        if idx is None:
            idx = len(self.materials)
            self.materials.append(mat)
            self._mat_indices[mat.name] = idx
        return idx

    def _make_face(
        self,
        verts: list[bmesh.types.BMVert],
        mat: bpy.types.Material,
        uvs: list[tuple[float, float]] | None = None,
        smooth: bool = False,
    ) -> bmesh.types.BMFace:
        face = self.bm.faces.new(verts)
        face.material_index = self._mat_index(mat)
        face.smooth = smooth
        if uvs is not None:
            for loop, uv in zip(face.loops, uvs):
                loop[self.uv_layer].uv = uv
        return face

    def add_quad(
        self,
        p0: Vector | tuple[float, float, float],
        p1: Vector | tuple[float, float, float],
        p2: Vector | tuple[float, float, float],
        p3: Vector | tuple[float, float, float],
        mat: bpy.types.Material,
        uvs: list[tuple[float, float]] | None = None,
        smooth: bool = False,
    ) -> None:
        verts = [self.bm.verts.new(p) for p in (p0, p1, p2, p3)]
        if uvs is None:
            v0 = Vector(p0)
            v1 = Vector(p1)
            v3 = Vector(p3)
            u_len = (v1 - v0).length
            v_len = (v3 - v0).length
            uvs = [(0.0, 0.0), (u_len * 0.25, 0.0), (u_len * 0.25, v_len * 0.25), (0.0, v_len * 0.25)]
        self._make_face(verts, mat, uvs, smooth=smooth)

    def add_polygon(
        self,
        points: list[Vector],
        mat: bpy.types.Material,
        uvs: list[tuple[float, float]] | None = None,
        smooth: bool = False,
    ) -> None:
        if len(points) < 3:
            return
        verts = [self.bm.verts.new(p) for p in points]
        if uvs is None:
            uvs = [(0.0, 0.0) for _ in points]
        self._make_face(verts, mat, uvs, smooth=smooth)

    def add_box(
        self,
        center: tuple[float, float, float] | Vector,
        size: tuple[float, float, float],
        mat: bpy.types.Material,
        *,
        rot_x: float = 0.0,
        rot_y: float = 0.0,
        rot_z: float = 0.0,
        uv_scale: float = 0.25,
        top_uv_fn: Callable[[Vector], tuple[float, float]] | None = None,
    ) -> None:
        sx, sy, sz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        local_corners = [
            Vector((-sx, -sy, -sz)),
            Vector((sx, -sy, -sz)),
            Vector((sx, sy, -sz)),
            Vector((-sx, sy, -sz)),
            Vector((-sx, -sy, sz)),
            Vector((sx, -sy, sz)),
            Vector((sx, sy, sz)),
            Vector((-sx, sy, sz)),
        ]
        xform = (
            Matrix.Translation(Vector(center))
            @ Matrix.Rotation(rot_z, 4, "Z")
            @ Matrix.Rotation(rot_y, 4, "Y")
            @ Matrix.Rotation(rot_x, 4, "X")
        )
        world_corners = [xform @ pt for pt in local_corners]

        # Outward-wound faces: (v0, v1, v2, v3) where (v1-v0) x (v3-v0) points outward.
        faces_spec = [
            ((0, 3, 2, 1), size[0], size[1], False),  # -Z bottom
            ((4, 5, 6, 7), size[0], size[1], True),   # +Z top
            ((0, 1, 5, 4), size[0], size[2], False),  # -Y front
            ((2, 3, 7, 6), size[0], size[2], False),  # +Y back
            ((3, 0, 4, 7), size[1], size[2], False),  # -X left
            ((1, 2, 6, 5), size[1], size[2], False),  # +X right
        ]
        for indices, uw, vh, is_top in faces_spec:
            pts = [world_corners[idx] for idx in indices]
            if is_top and top_uv_fn is not None:
                uvs = [top_uv_fn(pt) for pt in pts]
            else:
                su, sv = uw * uv_scale, vh * uv_scale
                uvs = [(0.0, 0.0), (su, 0.0), (su, sv), (0.0, sv)]
            self.add_quad(pts[0], pts[1], pts[2], pts[3], mat, uvs=uvs, smooth=False)

    def add_cylinder(
        self,
        p0: Vector | tuple[float, float, float],
        p1: Vector | tuple[float, float, float],
        r0: float,
        r1: float,
        segments: int,
        mat: bpy.types.Material,
        *,
        cap_ends: bool = True,
        smooth: bool = True,
    ) -> None:
        v0 = Vector(p0)
        v1 = Vector(p1)
        axis = v1 - v0
        length = axis.length
        if length < 1e-6:
            return
        z_dir = axis / length
        ref = Vector((0.0, 0.0, 1.0)) if abs(z_dir.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        x_dir = ref.cross(z_dir).normalized()
        y_dir = z_dir.cross(x_dir).normalized()

        ring0: list[bmesh.types.BMVert] = []
        ring1: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = s * math.tau / segments
            radial = x_dir * math.cos(ang) + y_dir * math.sin(ang)
            ring0.append(self.bm.verts.new(v0 + radial * r0))
            ring1.append(self.bm.verts.new(v1 + radial * r1))

        for s in range(segments):
            s_next = (s + 1) % segments
            u0 = s / segments
            u1 = (s + 1) / segments
            # (ring0[s], ring0[s_next], ring1[s_next], ring1[s]) -> (+tangent_phi) x (+z_dir) = +radial
            self._make_face(
                [ring0[s], ring0[s_next], ring1[s_next], ring1[s]],
                mat,
                uvs=[(u0, 0.0), (u1, 0.0), (u1, length * 0.25), (u0, length * 0.25)],
                smooth=smooth,
            )

        if cap_ends:
            cap_uvs = [
                (0.5 + 0.5 * math.cos(s * math.tau / segments), 0.5 + 0.5 * math.sin(s * math.tau / segments))
                for s in range(segments)
            ]
            if r0 > 1e-5:
                b_verts = [self.bm.verts.new(v.co) for v in reversed(ring0)]
                self._make_face(b_verts, mat, uvs=list(reversed(cap_uvs)), smooth=False)
            if r1 > 1e-5:
                t_verts = [self.bm.verts.new(v.co) for v in ring1]
                self._make_face(t_verts, mat, uvs=cap_uvs, smooth=False)

    def add_oval_tube(
        self,
        rx: float,
        ry: float,
        z_center: float,
        tube_radius: float,
        major_segments: int,
        minor_segments: int,
        mat: bpy.types.Material,
        *,
        smooth: bool = True,
    ) -> None:
        rings: list[list[bmesh.types.BMVert]] = []
        up = Vector((0.0, 0.0, 1.0))
        for i in range(major_segments):
            theta = i * math.tau / major_segments
            center, normal, _ = _oval_point_and_normal(rx, ry, theta, 0.0)
            center.z = z_center
            ring: list[bmesh.types.BMVert] = []
            for j in range(minor_segments):
                phi = j * math.tau / minor_segments
                offset = normal * (math.cos(phi) * tube_radius) + up * (math.sin(phi) * tube_radius)
                ring.append(self.bm.verts.new(center + offset))
            rings.append(ring)

        for i in range(major_segments):
            i_next = (i + 1) % major_segments
            u0 = i / major_segments * 40.0
            u1 = (i + 1) / major_segments * 40.0
            for j in range(minor_segments):
                j_next = (j + 1) % minor_segments
                v0 = j / minor_segments
                v1 = (j + 1) / minor_segments
                self._make_face(
                    [rings[i][j], rings[i][j_next], rings[i_next][j_next], rings[i_next][j]],
                    mat,
                    uvs=[(u0, v0), (u0, v1), (u1, v1), (u1, v0)],
                    smooth=smooth,
                )

    def add_swept_profile_arc(
        self,
        profile_dr_z: list[tuple[float, float]],
        rx: float,
        ry: float,
        angles: list[float],
        mat: bpy.types.Material,
        *,
        closed_ring: bool = False,
        closed_profile: bool = True,
        cap_ends: bool = True,
        z_mod_fn: Callable[[float, float, float], float] | None = None,
        uv_u_scale: float = 0.08,
        uv_v_scale: float = 0.25,
        smooth: bool = False,
    ) -> None:
        """Sweep a CCW (dr, z) profile along an oval arc defined by clockwise azimuth angles."""
        m = len(profile_dr_z)
        n = len(angles)
        if m < 2 or n < 2:
            return

        rings: list[list[bmesh.types.BMVert]] = []
        arc_u: list[float] = [0.0]
        prev_pt: Vector | None = None
        for idx, theta in enumerate(angles):
            pt, normal, _ = _oval_point_and_normal(rx, ry, theta, 0.0)
            if prev_pt is not None:
                arc_u.append(arc_u[-1] + (pt - prev_pt).length)
            prev_pt = pt
            ring: list[bmesh.types.BMVert] = []
            for dr, z in profile_dr_z:
                z_val = z_mod_fn(theta, dr, z) if z_mod_fn is not None else z
                pos = pt + normal * dr
                pos.z = z_val
                ring.append(self.bm.verts.new(pos))
            rings.append(ring)

        prof_v: list[float] = [0.0]
        for j in range(1, m):
            d_dr = profile_dr_z[j][0] - profile_dr_z[j - 1][0]
            d_z = profile_dr_z[j][1] - profile_dr_z[j - 1][1]
            prof_v.append(prof_v[-1] + math.hypot(d_dr, d_z))

        seg_count = n if closed_ring else n - 1
        edge_count = m if closed_profile else m - 1

        for i in range(seg_count):
            i_next = (i + 1) % n
            u0 = arc_u[i] * uv_u_scale
            u1 = (arc_u[i] + (rings[i_next][0].co - rings[i][0].co).length) * uv_u_scale
            for j in range(edge_count):
                j_next = (j + 1) % m
                v0 = prof_v[j] * uv_v_scale
                v1 = (prof_v[j_next] if j_next > j else prof_v[-1] + 0.5) * uv_v_scale
                self._make_face(
                    [rings[i][j], rings[i][j_next], rings[i_next][j_next], rings[i_next][j]],
                    mat,
                    uvs=[(u0, v0), (u0, v1), (u1, v1), (u1, v0)],
                    smooth=smooth,
                )

        if cap_ends and not closed_ring and closed_profile and m >= 3:
            start_pts = [v.co for v in reversed(rings[0])]
            end_pts = [v.co for v in rings[-1]]
            cap_uvs = [(dr * uv_v_scale, z * uv_v_scale) for dr, z in profile_dr_z]
            self.add_polygon(start_pts, mat, uvs=list(reversed(cap_uvs)), smooth=False)
            self.add_polygon(end_pts, mat, uvs=cap_uvs, smooth=False)

    def finish(self, name: str) -> bpy.types.Object:
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        mesh.validate(clean_customdata=False)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def _sector_layout() -> tuple[list[list[float]], list[list[float]], list[float]]:
    """Partition 360 deg into 16 sectors of (3 seating sub-bays + 1 narrow aisle)."""
    sector_step = math.tau / NUM_SECTORS
    aisle_rad = math.radians(AISLE_DEG)
    seat_arc = sector_step - aisle_rad
    sub_step = seat_arc / BAYS_PER_SECTOR

    seating_arcs: list[list[float]] = []
    aisle_arcs: list[list[float]] = []
    full_ring_angles: list[float] = []

    for s in range(NUM_SECTORS):
        base = -aisle_rad * 0.5 + s * sector_step
        aisle_start = base
        aisle_end = base + aisle_rad
        aisle_arcs.append([aisle_start, aisle_end])
        full_ring_angles.append(aisle_start)

        arc = [aisle_end + k * sub_step for k in range(BAYS_PER_SECTOR + 1)]
        seating_arcs.append(arc)
        full_ring_angles.extend(arc[:-1])

    return seating_arcs, aisle_arcs, full_ring_angles


def _build_pitch(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Fit the named 3.05 x 20.12 m playing strip into the outfield's ground plane."""
    half_length = PITCH_LENGTH / 2
    edge, shoulder = PITCH_WIDTH / 2, PITCH_PAINT_WIDTH / 2

    def strip(builder: MeshBuilder, left: float, right: float) -> None:
        points = [(left, -half_length, 0), (right, -half_length, 0),
                  (right, half_length, 0), (left, half_length, 0)]
        uv = [(x / PITCH_PAINT_WIDTH + 0.5, y / PITCH_LENGTH + 0.5) for x, y, _ in points]
        builder.add_quad(*points, mats["Stadium_Pitch"], uvs=uv)

    margins = MeshBuilder()
    strip(margins, -shoulder, -edge)
    strip(margins, edge, shoulder)
    margins.finish("PitchShoulders")
    pitch = MeshBuilder()
    strip(pitch, -edge, edge)
    return pitch.finish("Pitch")


def _build_outfield(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build the grass and apron in one plane with an exact opening for the pitch."""
    mb = MeshBuilder()
    segments = 160
    radial_rings = [0.22, 0.48, 0.75, .963, .987, 1.0]

    def grass_uv(pt: Vector) -> tuple[float, float]:
        return ((pt.x + 76.5) / 153.0, (pt.y + 76.5) / 153.0)

    # Add exact corner bearings so the hole and the pitch edges share the same outline.
    half_width, half_length = PITCH_PAINT_WIDTH / 2, PITCH_LENGTH / 2
    angles = sorted({i * math.tau / segments for i in range(segments)} | {
        math.atan2(x, y) % math.tau for x in (-half_width, half_width) for y in (-half_length, half_length)
    })
    segments = len(angles)
    hole = []
    for angle in angles:
        x, y = math.sin(angle), math.cos(angle)
        distance = min(half_width / max(abs(x), 1e-10), half_length / max(abs(y), 1e-10))
        hole.append(Vector((x * distance, y * distance, 0)))

    ring_pts = [hole]
    for scale in radial_rings:
        pts = [
            Vector((OVAL_RX * scale * math.sin(angle), OVAL_RY * scale * math.cos(angle), .014 if scale == .987 else 0.0))
            for angle in angles
        ]
        ring_pts.append(pts)

    # ring_pts = [pitch hole, *radial rings]: one band per consecutive pair, out to the rope (scale 1.0). Graphics V3
    # step 5 fix: this looped over len(radial_rings) - 1, which dropped the 0.75 -> 1.0 band and left a hole from
    # ~50 m to the rope (the grey outfield edge: the sky environment showed through).
    for r_idx in range(len(ring_pts) - 1):
        inner = ring_pts[r_idx]
        outer = ring_pts[r_idx + 1]
        for i in range(segments):
            i_next = (i + 1) % segments
            p0, p1, p2, p3 = inner[i], inner[i_next], outer[i_next], outer[i]
            mb.add_quad(p0, p1, p2, p3, mats["Stadium_Grass"], uvs=[grass_uv(p) for p in (p0, p1, p2, p3)])

    apron_inner = ring_pts[-1]
    apron_outer = [_oval_point_and_normal(OVAL_RX, OVAL_RY, angle, 6.8)[0] for angle in angles]

    for i in range(segments):
        i_next = (i + 1) % segments
        p0, p1, p2, p3 = apron_inner[i], apron_inner[i_next], apron_outer[i_next], apron_outer[i]
        mb.add_quad(p0, p1, p2, p3, mats["Stadium_OutfieldApron"], uvs=[grass_uv(p) for p in (p0, p1, p2, p3)])

    return mb.finish("Outfield")


def _build_boundary(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build the 70 m oval boundary rope and triangular cushion pads."""
    mb = MeshBuilder()

    # Smooth boundary rope along (OVAL_RX=64 m, OVAL_RY=70 m)
    mb.add_oval_tube(
        OVAL_RX,
        OVAL_RY,
        z_center=0.05,
        tube_radius=0.05,
        major_segments=96,
        minor_segments=10,
        mat=mats["Stadium_BoundaryRope"],
        smooth=True,
    )

    # 32 triangular prismatic cushion bolsters spaced around the oval
    pad_count = 32
    pad_len = 2.6
    pad_half_w = 0.16
    pad_h = 0.24
    for i in range(pad_count):
        theta = (i + 0.5) * math.tau / pad_count
        pt, normal, tangent = _oval_point_and_normal(OVAL_RX, OVAL_RY, theta, 0.22)
        half_t = tangent * (pad_len * 0.5)
        inner_b = -normal * pad_half_w
        outer_b = normal * pad_half_w
        apex = normal * (pad_half_w * 0.2) + Vector((0.0, 0.0, pad_h))

        s_in = pt - half_t + inner_b
        s_out = pt - half_t + outer_b
        s_top = pt - half_t + apex
        e_in = pt + half_t + inner_b
        e_out = pt + half_t + outer_b
        e_top = pt + half_t + apex

        mb.add_quad(s_in, s_top, e_top, e_in, mats["Stadium_BoundaryPad"])
        mb.add_quad(s_out, e_out, e_top, s_top, mats["Stadium_BoundaryPad"])
        mb.add_quad(s_in, e_in, e_out, s_out, mats["Stadium_BoundaryPad"])
        mb.add_polygon([s_in, s_out, s_top], mats["Stadium_BoundaryPad"])
        mb.add_polygon([e_in, e_top, e_out], mats["Stadium_BoundaryPad"])

    return mb.finish("Boundary")


# Graphics V3: original LED ad-board graphics (invented slogans only, no real brands) drawn with a 5x7 pixel font.
_GLYPHS = {
    "A": "01110 10001 10001 11111 10001 10001 10001", "B": "11110 10001 10001 11110 10001 10001 11110",
    "C": "01111 10000 10000 10000 10000 10000 01111", "D": "11110 10001 10001 10001 10001 10001 11110",
    "E": "11111 10000 10000 11110 10000 10000 11111", "F": "11111 10000 10000 11110 10000 10000 10000",
    "G": "01111 10000 10000 10011 10001 10001 01111", "H": "10001 10001 10001 11111 10001 10001 10001",
    "I": "11111 00100 00100 00100 00100 00100 11111", "K": "10001 10010 10100 11000 10100 10010 10001",
    "L": "10000 10000 10000 10000 10000 10000 11111", "N": "10001 11001 10101 10011 10001 10001 10001",
    "O": "01110 10001 10001 10001 10001 10001 01110", "P": "11110 10001 10001 11110 10000 10000 10000",
    "R": "11110 10001 10001 11110 10100 10010 10001", "S": "01111 10000 10000 01110 00001 00001 11110",
    "T": "11111 00100 00100 00100 00100 00100 00100", "U": "10001 10001 10001 10001 10001 10001 01110",
    "V": "10001 10001 10001 10001 01010 01010 00100", "W": "10001 10001 10001 10101 10101 11011 10001",
    "X": "10001 01010 00100 00100 00100 01010 10001", "Y": "10001 01010 00100 00100 00100 00100 00100",
    "Z": "11111 00010 00100 00100 01000 10000 11111", " ": "00000 00000 00000 00000 00000 00000 00000",
}
_AD_DESIGNS = [  # (text, background, text colour, accent colour)
    ("CREASE", "#0F2A6B", "#FFFFFF", "#FF7A18"), ("HORIZON OVAL", "#F2F2EE", "#0F2A6B", "#E0B45A"),
    ("SIXES", "#C2261E", "#FFFFFF", "#FFD24A"), ("BOUNDARY", "#101418", "#3FE07A", "#FFFFFF"),
    ("PLAY FAIR", "#1E6E3A", "#FFFFFF", "#F2E6B8"), ("GO BIG", "#FF7A18", "#101418", "#FFFFFF"),
    ("CRICKET LIVE", "#3B1C6E", "#FFFFFF", "#25C9F0"), ("FOLLOW THE BALL", "#F4C430", "#101418", "#C2261E"),
    ("CREASE", "#FFFFFF", "#C2261E", "#0F2A6B"), ("HORIZON", "#0B6E78", "#FFFFFF", "#F4C430"),
    ("WICKET", "#101418", "#FF7A18", "#FFFFFF"), ("BIG HIT", "#25C9F0", "#0F2A6B", "#FFFFFF"),
    ("OVAL", "#7A1630", "#F2E6B8", "#E0B45A"), ("SPIN", "#2B2B30", "#FFFFFF", "#3FE07A"),
    ("PACE", "#0F2A6B", "#25C9F0", "#FFFFFF"), ("CREASE", "#1E6E3A", "#F4C430", "#FFFFFF"),
]
AD_TEX_W, AD_TEX_H, AD_ROWS = 2048, 1024, 8  # 16 designs: 8 rows x 2 halves, each 1024 x 128 px


def _adboard_image() -> bpy.types.Image:
    import numpy as np
    img = np.zeros((AD_TEX_H, AD_TEX_W, 3), dtype=np.float32)
    row_h, cell_w = AD_TEX_H // AD_ROWS, AD_TEX_W // 2

    def lin(hex_color: str) -> np.ndarray:
        return np.array(_hex_to_linear_rgb(hex_color), dtype=np.float32) ** (1 / 2.2)  # stored sRGB

    for d, (text, bg, fg, accent) in enumerate(_AD_DESIGNS):
        y0, x0 = (d // 2) * row_h, (d % 2) * cell_w
        cell = img[y0:y0 + row_h, x0:x0 + cell_w]
        cell[:] = lin(bg)
        # Accent: a slanted stripe band at both ends and a thin rule along the bottom.
        yy, xx = np.mgrid[0:row_h, 0:cell_w]
        for cx in (70, cell_w - 70):
            cell[np.abs((xx - cx) + (yy - row_h / 2) * 0.45) < 16] = lin(accent)
        cell[row_h - 10:row_h - 4, 130:cell_w - 130] = lin(accent)
        # Text, centred, as large as fits.
        cols = len(text) * 6 - 1
        px = max(4, min(int((cell_w - 300) / cols), int((row_h - 30) / 7)))
        tx = (cell_w - cols * px) // 2
        ty = (row_h - 7 * px) // 2 - 2
        for i, ch in enumerate(text):
            rows = _GLYPHS.get(ch, _GLYPHS[" "]).split()
            for r, bits in enumerate(rows):
                for c, bit in enumerate(bits):
                    if bit == "1":
                        gx = tx + (i * 6 + c) * px
                        gy = ty + r * px
                        cell[gy:gy + px - 1, gx:gx + px - 1] = lin(fg)
        # LED pixel grid: faint dark lines every 4 px.
        cell[::4, :, :] *= 0.82
        cell[:, ::4, :] *= 0.82
    flipped = img[::-1]  # Blender images start at the bottom row
    rgba = np.concatenate([flipped, np.ones((AD_TEX_H, AD_TEX_W, 1), dtype=np.float32)], axis=2)
    image = bpy.data.images.new("Stadium_AdBoardLED", AD_TEX_W, AD_TEX_H, alpha=False)
    image.colorspace_settings.name = "sRGB"
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    return image


def _texture_adboard_material(mat: bpy.types.Material) -> None:
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = _adboard_image()
    tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    tree.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 0.6


def _build_ad_boards(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build the perimeter LED advertising board ring with structural framing and struts."""
    mb = MeshBuilder()
    num_bays = 64
    dr_panel = 3.5

    for i in range(num_bays):
        # Leave 4 northern bays open behind the bowler for the SightScreen view corridor
        if i in (0, 1, num_bays - 2, num_bays - 1, num_bays // 2 - 1, num_bays // 2):
            continue
        theta = (i + 0.5) * math.tau / num_bays
        t0 = i * math.tau / num_bays
        t1 = (i + 1) * math.tau / num_bays
        p0, _, _ = _oval_point_and_normal(OVAL_RX, OVAL_RY, t0, dr_panel)
        p1, _, _ = _oval_point_and_normal(OVAL_RX, OVAL_RY, t1, dr_panel)
        bay_w = max(1.0, (p1 - p0).length - 0.14)

        pt, normal, tangent = _oval_point_and_normal(OVAL_RX, OVAL_RY, theta, dr_panel)
        yaw = math.atan2(tangent.y, tangent.x)

        # Main LED screen panel
        panel_center = pt + Vector((0.0, 0.0, 0.60))
        mb.add_box(panel_center, (bay_w, 0.20, 1.02), mats["Stadium_AdBoardPanel"], rot_z=yaw)
        # Graphics V3: the LED face (field side) with one of the 16 original designs.
        design = (i * 7) % len(_AD_DESIGNS)
        u0, u1 = (design % 2) * 0.5, (design % 2) * 0.5 + 0.5
        v1 = 1.0 - (design // 2) / AD_ROWS
        v0 = v1 - 1.0 / AD_ROWS
        face_c = pt - normal * 0.105 + Vector((0.0, 0.0, 0.60))
        half_w, half_h = tangent * (bay_w * 0.5 - 0.02), Vector((0.0, 0.0, 0.48))
        mb.add_quad(face_c - half_w - half_h, face_c + half_w - half_h, face_c + half_w + half_h, face_c - half_w + half_h,
                    mats["Stadium_AdBoardLED"], uvs=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)])

        # Top and bottom dark steel rails
        mb.add_box(pt + Vector((0.0, 0.0, 1.15)), (bay_w + 0.06, 0.24, 0.08), mats["Stadium_SteelDark"], rot_z=yaw)
        mb.add_box(pt + Vector((0.0, 0.0, 0.045)), (bay_w + 0.06, 0.24, 0.09), mats["Stadium_SteelDark"], rot_z=yaw)

        # Vertical orange bay divider post at t0
        post_pt, _, post_tan = _oval_point_and_normal(OVAL_RX, OVAL_RY, t0, dr_panel)
        post_yaw = math.atan2(post_tan.y, post_tan.x)
        mb.add_box(post_pt + Vector((0.0, 0.0, 0.60)), (0.12, 0.26, 1.20), mats["Stadium_BoundaryPad"], rot_z=post_yaw)

        # Rear angled steel support struts
        for side in (-0.32, 0.32):
            base_pt = pt + tangent * (bay_w * side) + normal * 0.65
            top_pt = pt + tangent * (bay_w * side) + normal * 0.10 + Vector((0.0, 0.0, 1.05))
            mb.add_cylinder(base_pt, top_pt, 0.045, 0.045, 6, mats["Stadium_SteelDark"], smooth=False)

    return mb.finish("AdBoards")


def _build_sight_screen(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Graphics V3: matte off-white panelled sight screens at BOTH ends (the old 12 louvres aliased into moire), on
    wheeled steel frames with rear A-frame braces."""
    mb = MeshBuilder()
    white, steel = mats["Stadium_SightScreen"], mats["Stadium_SteelDark"]
    width, height, panels = 14.0, 6.2, 6
    for sign in (1, -1):
        y = 73.6 * sign
        face = y - 0.07 * sign  # field side
        pw = width / panels
        for k in range(panels):
            x0 = -width / 2 + k * pw + 0.03
            x1 = x0 + pw - 0.06
            pts = [Vector((x0, face, 0.55)), Vector((x1, face, 0.55)), Vector((x1, face, 0.55 + height)), Vector((x0, face, 0.55 + height))]
            if sign < 0:
                pts = [pts[1], pts[0], pts[3], pts[2]]
            mb.add_quad(*pts, white, uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
            mb.add_box((0.5 * (x0 + x1), y + 0.04 * sign, 0.55 + height / 2), (pw - 0.06, 0.08, height), white)
        # Frame: posts, beams, panel joints.
        for x in (-width / 2 - 0.12, width / 2 + 0.12):
            mb.add_box((x, y, 0.55 + height / 2), (0.24, 0.3, height + 0.3), steel)
        mb.add_box((0.0, y, 0.55 + height + 0.12), (width + 0.5, 0.3, 0.24), steel)
        mb.add_box((0.0, y, 0.42), (width + 0.5, 0.42, 0.26), steel)
        for bx in (-5.5, -1.8, 1.8, 5.5):
            mb.add_box((bx, y + 1.25 * sign, 0.14), (0.20, 2.50, 0.18), steel)
            mb.add_cylinder((bx, y + 2.35 * sign, 0.20), (bx, y + 0.25 * sign, 5.60), 0.09, 0.09, 8, steel, smooth=False)
            for wx in (-0.16, 0.16):  # wheels
                mb.add_cylinder((bx + wx - 0.05, y + 0.1 * sign, 0.14), (bx + wx + 0.05, y + 0.1 * sign, 0.14), 0.14, 0.14, 12, steel)
    return mb.finish("SightScreen")


def _arc_stations(arc: list[float], dr: float, spacing: float, margin: float) -> list[tuple[Vector, Vector, Vector]]:
    """Points every `spacing` metres along the offset oval between the arc's first and last angle (point, outward
    normal, tangent), `margin` metres in from both ends."""
    samples = 96
    t0, t1 = arc[0], arc[-1]
    pts = [_oval_point_and_normal(OVAL_RX, OVAL_RY, t0 + (t1 - t0) * i / samples, dr) for i in range(samples + 1)]
    lengths = [0.0]
    for a, b in zip(pts, pts[1:]):
        lengths.append(lengths[-1] + (b[0] - a[0]).length)
    total = lengths[-1]
    count = int((total - 2 * margin) // spacing) + 1
    if count < 1:
        return []
    start = (total - (count - 1) * spacing) / 2
    out, k = [], 0
    for n in range(count):
        target = start + n * spacing
        while k < samples - 1 and lengths[k + 1] < target:
            k += 1
        f = (target - lengths[k]) / max(1e-9, lengths[k + 1] - lengths[k])
        p = pts[k][0].lerp(pts[k + 1][0], f)
        nrm = pts[k][1].lerp(pts[k + 1][1], f).normalized()
        tan = Vector((nrm.y, -nrm.x, 0.0))
        out.append((p, nrm, tan))
    return out


SEAT_RECORDS: list[tuple[float, float, float, float]] = []  # three.js (x, y, z, yaw) of every seat pan, for the crowd


def _write_seat_records() -> Path:
    """public/assets/stadium_seats.bin: little-endian float32 [x, y, z, yaw] per seat in three.js coordinates (Y up),
    the seat pan's top centre and the yaw that turns a +Z-facing spectator toward the field."""
    import struct
    out = PUBLIC_ASSETS_DIR / "stadium_seats.bin"
    out.write_bytes(b"".join(struct.pack("<4f", *r) for r in SEAT_RECORDS))
    print(f"[stadium] {len(SEAT_RECORDS)} seats -> {out.name}", flush=True)
    return out


def _add_seat(mb: "MeshBuilder", p: Vector, nrm: Vector, tan: Vector, z: float, mat: bpy.types.Material) -> None:
    """One moulded stadium seat facing the field (-normal): pan top, pan front lip, raked back with a top edge, and
    the back's rear face (seen from the upper tiers). 10 triangles."""
    up = Vector((0.0, 0.0, 1.0))
    hw = 0.22
    c = p + nrm * 0.25
    SEAT_RECORDS.append((c.x, z + 0.43, -c.y, math.atan2(-nrm.x, nrm.y)))

    def at(t: float, n: float, h: float) -> Vector:
        return p + tan * t + nrm * n + up * (z + h)

    # Pan (seat) 0.05..0.44 m from the riser edge, 0.42 m high.
    mb.add_quad(at(-hw, 0.05, 0.42), at(hw, 0.05, 0.42), at(hw, 0.44, 0.44), at(-hw, 0.44, 0.44), mat,
                uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
    mb.add_quad(at(-hw, 0.05, 0.36), at(hw, 0.05, 0.36), at(hw, 0.05, 0.42), at(-hw, 0.05, 0.42), mat,
                uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
    # Back, raked 14 degrees, top at 0.82 m.
    mb.add_quad(at(-hw, 0.44, 0.44), at(hw, 0.44, 0.44), at(hw, 0.54, 0.82), at(-hw, 0.54, 0.82), mat,
                uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
    mb.add_quad(at(-hw, 0.54, 0.82), at(hw, 0.54, 0.82), at(hw, 0.58, 0.81), at(-hw, 0.58, 0.81), mat,
                uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
    mb.add_quad(at(hw, 0.48, 0.44), at(-hw, 0.48, 0.44), at(-hw, 0.58, 0.81), at(hw, 0.58, 0.81), mat,
                uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])


def _build_stands(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build three cantilevered stadium tiers with steps, radial aisles, seats, piers, and roof."""
    mb = MeshBuilder()
    seats = MeshBuilder()  # Graphics V3: individual seats in their own object ("Seats", baked vertex light)
    seating_arcs, aisle_arcs, full_ring = _sector_layout()

    # 1. Perimeter front retaining wall & safety rail around full oval
    wall_profile = [(6.55, 0.0), (7.05, 0.0), (7.05, 1.45), (6.55, 1.45)]
    mb.add_swept_profile_arc(wall_profile, OVAL_RX, OVAL_RY, full_ring, mats["Stadium_Concrete"], closed_ring=True)

    coping_profile = [(6.50, 1.45), (7.10, 1.45), (7.10, 1.62), (6.50, 1.62)]
    mb.add_swept_profile_arc(coping_profile, OVAL_RX, OVAL_RY, full_ring, mats["Stadium_StandsNavy"], closed_ring=True)

    rail_profile = [(6.62, 2.15), (6.74, 2.15), (6.74, 2.26), (6.62, 2.26)]
    mb.add_swept_profile_arc(rail_profile, OVAL_RX, OVAL_RY, full_ring, mats["Stadium_SteelDark"], closed_ring=True)

    # Helper to build stepped concrete riser profile + L-profile seating rows
    def build_tier_bowl(
        *,
        dr_start: float,
        z_start: float,
        num_steps: int,
        tread: float,
        rise: float,
        skip_north: bool,
        seat_mat_fn: Callable[[int], bpy.types.Material],
        include_aisle_stairs: bool = True,
    ) -> None:
        # Concrete steps profile (CCW in (dr, z))
        step_profile: list[tuple[float, float]] = [(dr_start, z_start - 0.55)]
        step_profile.append((dr_start + num_steps * tread, z_start + (num_steps - 1) * rise - 0.45))
        step_profile.append((dr_start + num_steps * tread, z_start + num_steps * rise))
        for k in range(num_steps - 1, -1, -1):
            step_profile.append((dr_start + k * tread, z_start + (k + 1) * rise))
            step_profile.append((dr_start + k * tread, z_start + k * rise))

        for s_idx, arc in enumerate(seating_arcs):
            if skip_north and s_idx in (0, NUM_SECTORS - 1):
                continue
            mb.add_swept_profile_arc(
                step_profile,
                OVAL_RX,
                OVAL_RY,
                arc,
                mats["Stadium_Concrete"],
                closed_ring=False,
                closed_profile=True,
                cap_ends=True,
            )

            # Individual seats on each concrete step (Graphics V3; were continuous L-profile strips).
            for row_idx in range(num_steps):
                r_dr = dr_start + row_idx * tread + 0.18
                r_z = z_start + (row_idx + 1) * rise
                for p, nrm, tan in _arc_stations(arc, r_dr, SEAT_PITCH, 0.35):
                    _add_seat(seats, p, nrm, tan, r_z, seat_mat_fn(row_idx))

        if include_aisle_stairs:
            sub_steps = num_steps * 2
            sub_tread = (num_steps * tread) / sub_steps
            sub_rise = (num_steps * rise) / sub_steps
            aisle_step_prof: list[tuple[float, float]] = [(dr_start, z_start - 0.55)]
            aisle_step_prof.append((dr_start + num_steps * tread, z_start + num_steps * rise - 0.45))
            aisle_step_prof.append((dr_start + num_steps * tread, z_start + num_steps * rise))
            for k in range(sub_steps - 1, -1, -1):
                aisle_step_prof.append((dr_start + k * sub_tread, z_start + (k + 1) * sub_rise))
                aisle_step_prof.append((dr_start + k * sub_tread, z_start + k * sub_rise))

            for a_idx, a_arc in enumerate(aisle_arcs):
                if skip_north and a_idx == 0:
                    continue
                mb.add_swept_profile_arc(
                    aisle_step_prof,
                    OVAL_RX,
                    OVAL_RY,
                    a_arc,
                    mats["Stadium_Concrete"],
                    closed_ring=False,
                    closed_profile=True,
                    cap_ends=True,
                )
                # Central steel handrail along the aisle staircase
                theta_mid = 0.5 * (a_arc[0] + a_arc[1])
                p_bot, _, _ = _oval_point_and_normal(OVAL_RX, OVAL_RY, theta_mid, dr_start + 0.35)
                p_top, _, _ = _oval_point_and_normal(OVAL_RX, OVAL_RY, theta_mid, dr_start + num_steps * tread - 0.25)
                p_bot.z = z_start + 0.95
                p_top.z = z_start + num_steps * rise + 0.95
                mb.add_cylinder(p_bot, p_top, 0.045, 0.045, 6, mats["Stadium_SteelDark"], smooth=False)
                for post_t in (0.0, 0.5, 1.0):
                    p_base = p_bot.lerp(p_top, post_t) - Vector((0.0, 0.0, 0.95))
                    p_rail = p_bot.lerp(p_top, post_t)
                    mb.add_cylinder(p_base, p_rail, 0.035, 0.035, 6, mats["Stadium_SteelDark"], smooth=False)

    # 2. Tier 1 (Lower Bowl): dr = 6.8..18.8 m, z = 1.4..6.8 m (10 steps)
    build_tier_bowl(
        dr_start=6.8,
        z_start=1.4,
        num_steps=10,
        tread=1.20,
        rise=0.54,
        skip_north=False,
        seat_mat_fn=lambda r: mats["Stadium_SeatOrange"] if r in (2, 7) else mats["Stadium_SeatRoyal"],
    )

    # Tier 1 rear concourse deck & vomitory portals
    concourse_prof = [(18.8, 6.2), (21.5, 6.2), (21.5, 6.8), (18.8, 6.8)]
    mb.add_swept_profile_arc(concourse_prof, OVAL_RX, OVAL_RY, full_ring, mats["Stadium_Concrete"], closed_ring=True)

    # Rear enclosing wall for Tier 1 concourse (with dark vomitory portal openings at each aisle)
    for s_idx, arc in enumerate(seating_arcs):
        t1_wall_prof = [(21.2, 6.8), (21.8, 6.8), (21.8, 10.6), (21.2, 10.6)]
        mb.add_swept_profile_arc(t1_wall_prof, OVAL_RX, OVAL_RY, arc, mats["Stadium_StandsNavy"], closed_ring=False)
    # Graphics V3: dark vomitory portals (concourse tunnels) in the tier-1 back wall at every second aisle, with a
    # concrete lintel; and a glazed hospitality / media band in the tier-1 back wall between them.
    for a_idx, a_arc in enumerate(aisle_arcs):
        theta = 0.5 * (a_arc[0] + a_arc[1])
        pt, nrm, tan = _oval_point_and_normal(OVAL_RX, OVAL_RY, theta, 21.15)
        yaw = math.atan2(tan.y, tan.x)
        if a_idx % 2 == 0:
            mb.add_box(pt + Vector((0.0, 0.0, 8.0)), (3.2, 0.08, 2.4), mats["Stadium_Vomitory"], rot_z=yaw)
            mb.add_box(pt + Vector((0.0, 0.0, 9.35)), (3.8, 0.3, 0.3), mats["Stadium_Concrete"], rot_z=yaw)
    for s_idx, arc in enumerate(seating_arcs):
        mb.add_swept_profile_arc([(21.12, 9.55), (21.16, 9.55), (21.16, 10.45), (21.12, 10.45)], OVAL_RX, OVAL_RY, arc,
                                 mats["Stadium_PavilionGlass"], closed_ring=False)

    # 3. Tier 2 (Middle / Club Tier): cantilevered dr = 17.5..26.5 m, z = 10.2..15.6 m (7 steps)
    t2_fascia = [
        (17.1, 9.2),
        (18.6, 9.2),
        (26.8, 14.2),
        (26.8, 15.6),
        (17.5, 10.2),
        (17.1, 10.6),
    ]
    mb.add_swept_profile_arc(t2_fascia, OVAL_RX, OVAL_RY, full_ring, mats["Stadium_StandsNavy"], closed_ring=True)
    t2_gold_band = [(16.98, 9.55), (17.12, 9.55), (17.12, 10.10), (16.98, 10.10)]
    mb.add_swept_profile_arc(t2_gold_band, OVAL_RX, OVAL_RY, full_ring, mats["Stadium_TrimGold"], closed_ring=True)
    # Glass balustrade on the tier-2 front (Graphics V3).
    mb.add_swept_profile_arc([(17.20, 10.6), (17.24, 10.6), (17.24, 11.55), (17.20, 11.55)], OVAL_RX, OVAL_RY, full_ring,
                             mats["Stadium_GlassBalustrade"], closed_ring=True)
    t2_rail = [(17.18, 10.60), (17.30, 10.60), (17.30, 11.45), (17.18, 11.45)]
    mb.add_swept_profile_arc(t2_rail, OVAL_RX, OVAL_RY, full_ring, mats["Stadium_SteelDark"], closed_ring=True)

    build_tier_bowl(
        dr_start=17.5,
        z_start=10.2,
        num_steps=7,
        tread=1.28,
        rise=0.77,
        skip_north=False,
        seat_mat_fn=lambda r: mats["Stadium_SeatGold"] if r < 2 else mats["Stadium_SeatRoyal"],
    )

    # Tier 2 rear concourse deck
    t2_concourse = [(26.4, 15.0), (28.5, 15.0), (28.5, 15.6), (26.4, 15.6)]
    mb.add_swept_profile_arc(t2_concourse, OVAL_RX, OVAL_RY, full_ring, mats["Stadium_Concrete"], closed_ring=True)

    # 4. Tier 3 (Upper Deck): cantilevered dr = 24.5..35.5 m, z = 19.2..26.9 m (8 steps)
    # Skip the northernmost scoreboard bay for Tier 3 bowl/fascia where the Scoreboard sits.
    t3_fascia = [
        (24.1, 18.0),
        (25.8, 18.0),
        (35.8, 25.8),
        (35.8, 26.9),
        (24.5, 19.2),
        (24.1, 19.6),
    ]
    t3_orange_band = [(23.98, 18.35), (24.12, 18.35), (24.12, 18.95), (23.98, 18.95)]
    t3_rail = [(24.18, 19.60), (24.30, 19.60), (24.30, 20.45), (24.18, 20.45)]
    t3_back_wall = [(35.3, 15.6), (36.1, 15.6), (36.1, 29.2), (35.3, 29.2)]
    mb.add_swept_profile_arc(t3_back_wall, OVAL_RX, OVAL_RY, full_ring, mats["Stadium_StandsNavy"], closed_ring=True)

    for s_idx, arc in enumerate(seating_arcs):
        if s_idx in (0, NUM_SECTORS - 1):
            continue
        mb.add_swept_profile_arc(t3_fascia, OVAL_RX, OVAL_RY, arc, mats["Stadium_StandsNavy"], closed_ring=False)
        mb.add_swept_profile_arc(t3_orange_band, OVAL_RX, OVAL_RY, arc, mats["Stadium_TrimOrange"], closed_ring=False)
        mb.add_swept_profile_arc([(24.12, 20.45), (24.16, 20.45), (24.16, 21.4), (24.12, 21.4)], OVAL_RX, OVAL_RY, arc,
                                 mats["Stadium_GlassBalustrade"], closed_ring=False)
        mb.add_swept_profile_arc(t3_rail, OVAL_RX, OVAL_RY, arc, mats["Stadium_SteelDark"], closed_ring=False)

    build_tier_bowl(
        dr_start=24.5,
        z_start=19.2,
        num_steps=8,
        tread=1.375,
        rise=0.96,
        skip_north=True,
        seat_mat_fn=lambda r: mats["Stadium_SeatOrange"] if r in (0, 7) else mats["Stadium_SeatRoyal"],
    )

    # 5. Exterior piers and radial cantilever trusses tucked under the scalloped canopy.
    num_piers = 32
    roof_inner, roof_outer = 16.2, 37.6
    roof_inner_z, roof_outer_z = 33.55, 30.65
    roof_angles = [i * math.tau / (num_piers * 4) for i in range(num_piers * 4)]
    roof_steel = mats["Stadium_SteelDark"]

    def roof_wave(theta: float, dr: float, z: float) -> float:
        inner_weight = (roof_outer - dr) / (roof_outer - roof_inner)
        return z + 0.42 * math.cos(theta * 16.0) * inner_weight

    for i in range(num_piers):
        theta = roof_angles[i * 4]
        pt, _, tangent = _oval_point_and_normal(OVAL_RX, OVAL_RY, theta, 36.4)
        yaw = math.atan2(tangent.y, tangent.x)
        mb.add_box(pt + Vector((0.0, 0.0, 15.5)), (1.15, 1.85, 31.0), mats["Stadium_Concrete"], rot_z=yaw)

        upper, lower = [], []
        for dr, depth in ((36.4, 1.80), (31.4, 2.55), (26.4, 2.05), (21.4, 1.15), (16.4, 0.0)):
            node, _, _ = _oval_point_and_normal(OVAL_RX, OVAL_RY, theta, dr)
            t = (dr - roof_inner) / (roof_outer - roof_inner)
            soffit = roof_inner_z + (roof_outer_z - roof_inner_z) * t
            node.z = roof_wave(theta, dr, soffit) - 0.16
            upper.append(node)
            lower.append(node - Vector((0.0, 0.0, depth)))

        mb.add_cylinder(upper[0], upper[-1], 0.23, 0.16, 6, roof_steel, smooth=False)
        for a, b in zip(lower, lower[1:]):
            mb.add_cylinder(a, b, 0.19, 0.19, 6, roof_steel, smooth=False)
        for i, (top, bottom) in enumerate(zip(upper[1:-1], lower[1:-1]), start=1):
            mb.add_cylinder(top, bottom, 0.10, 0.10, 4, roof_steel, smooth=True)
            a, b = (lower[i - 1], top) if i % 2 else (upper[i - 1], bottom)
            mb.add_cylinder(a, b, 0.12, 0.12, 4, roof_steel, smooth=True)

    # 6. Scalloped canopy and inner compression beam linking the rafter tips.
    roof_profile = [
        (roof_inner, roof_inner_z),
        (roof_outer, roof_outer_z),
        (roof_outer, roof_outer_z + 0.45),
        (roof_inner, roof_inner_z + 0.45),
    ]
    mb.add_swept_profile_arc(
        roof_profile,
        OVAL_RX,
        OVAL_RY,
        roof_angles,
        mats["Stadium_RoofCanopy"],
        closed_ring=True,
        z_mod_fn=roof_wave,
    )

    mb.add_swept_profile_arc(
        [(16.23, 33.16), (16.62, 33.16), (16.62, 33.51), (16.23, 33.51)],
        OVAL_RX, OVAL_RY, roof_angles, roof_steel,
        closed_ring=True, z_mod_fn=roof_wave,
    )

    # Graphics V3: circumferential purlins under the canopy, a fascia with a gutter on the inner edge, and a row of
    # fascia light fittings.
    for dr in (19.0, 22.5, 26.0, 29.5, 33.0, 36.4):
        t = (dr - roof_inner) / (roof_outer - roof_inner)
        z = roof_inner_z + (roof_outer_z - roof_inner_z) * t - 0.32
        mb.add_swept_profile_arc([(dr - 0.11, z - 0.24), (dr + 0.11, z - 0.24), (dr + 0.11, z), (dr - 0.11, z)],
                                 OVAL_RX, OVAL_RY, roof_angles, roof_steel, closed_ring=True, z_mod_fn=roof_wave)
    mb.add_swept_profile_arc([(16.05, 32.75), (16.25, 32.75), (16.25, 34.15), (16.05, 34.15)], OVAL_RX, OVAL_RY,
                             roof_angles, mats["Stadium_Soffit"], closed_ring=True, z_mod_fn=roof_wave)
    for i in range(len(roof_angles)):
        if i % 2:
            continue
        theta = roof_angles[i]
        pt, _, tan = _oval_point_and_normal(OVAL_RX, OVAL_RY, theta, 16.6)
        pt.z = roof_wave(theta, 16.6, roof_inner_z - 0.55)
        mb.add_box(pt, (0.9, 0.5, 0.22), mats["Stadium_FloodlightLamp"], rot_z=math.atan2(tan.y, tan.x))

    seats.finish("Seats")
    return mb.finish("Stands")


def _build_floodlights(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build four tubular lattice towers with service decks and raked LED arrays."""
    mb = MeshBuilder()
    tower = mats["Stadium_FloodlightTower"]
    steel = mats["Stadium_SteelDark"]
    lamp = mats["Stadium_FloodlightLamp"]
    vertical = Vector((0.0, 0.0, 1.0))
    corners = ((-1, -1), (1, -1), (1, 1), (-1, 1))

    for deg in (42.0, 138.0, 222.0, 318.0):
        theta = math.radians(deg)
        base_pt, normal, tangent = _oval_point_and_normal(OVAL_RX, OVAL_RY, theta, 42.0)
        mast_foot = base_pt + vertical * 0.95
        mast_top = base_pt - normal * 3.0 + vertical * 44.0
        mb.add_cylinder(base_pt, mast_foot, 3.25, 2.95, 8, mats["Stadium_Concrete"], smooth=False)

        # Taper the footprint and tube diameters. Alternating bracing keeps all
        # four sides of each bay open and transfers the head load into the legs.
        rings = []
        for frac in (0.0, 0.16, 0.33, 0.50, 0.67, 0.83, 1.0):
            center = mast_foot.lerp(mast_top, frac)
            half_w = 2.05 - 1.20 * frac
            half_d = 1.55 - 0.87 * frac
            rings.append([center + tangent * (x * half_w) + normal * (y * half_d) for x, y in corners])

        for foot, top in zip(rings[0], rings[-1]):
            mb.add_cylinder(foot, top, 0.24, 0.14, 8, tower)
        for ring in rings:
            for i in range(4):
                mb.add_cylinder(ring[i], ring[(i + 1) % 4], 0.11, 0.11, 6, steel, cap_ends=False)
        for bay, (low, high) in enumerate(zip(rings, rings[1:])):
            for i in range(4):
                j = (i + 1) % 4
                a, b = (low[i], high[j]) if (bay + i) % 2 == 0 else (low[j], high[i])
                mb.add_cylinder(a, b, 0.12, 0.09, 6, tower, cap_ends=False)

        # Service deck with knee rails and braces back to the mast.
        yaw = math.atan2(tangent.y, tangent.x)
        deck = mast_top + normal * 0.42
        mb.add_box(deck, (4.6, 3.3, 0.24), steel, rot_z=yaw)
        rail_feet = [
            deck + tangent * (x * 2.18) + normal * (y * 1.53) + vertical * 0.12
            for x, y in corners
        ]
        for foot, leg in zip(rail_feet, rings[-1]):
            mb.add_cylinder(foot, foot + vertical * 1.08, 0.055, 0.055, 6, steel)
            mb.add_cylinder(leg - vertical * 1.3, foot - vertical * 0.20, 0.13, 0.095, 6, steel)
        for z in (0.47, 1.06):
            for a, b in zip(rail_feet, rail_feet[1:] + rail_feet[:1]):
                mb.add_cylinder(a + vertical * z, b + vertical * z, 0.047, 0.047, 6, steel, cap_ends=False)

        # The frame's local +Y points down at the pitch. Open rails behind the
        # lamp housings let the separate fixtures read from the side.
        head_center = mast_top - normal * 1.25 + vertical * 5.4
        aim_dir = (Vector((0.0, 0.0, 2.0)) - head_center).normalized()
        right_dir = aim_dir.cross(vertical).normalized()
        up_dir = right_dir.cross(aim_dir).normalized()
        frame_rot = Matrix((right_dir, aim_dir, up_dir)).transposed()
        euler = frame_rot.to_euler("XYZ")
        frame_w, frame_h = 11.3, 6.2

        def head_box(lx: float, ly: float, lz: float, sx: float, sy: float, sz: float, mat: bpy.types.Material) -> None:
            world_pos = head_center + frame_rot @ Vector((lx, ly, lz))
            mb.add_box(world_pos, (sx, sy, sz), mat, rot_x=euler.x, rot_y=euler.y, rot_z=euler.z)

        for side in (-1, 1):
            head_box(0.0, -0.16, side * frame_h * 0.5, frame_w + 0.24, 0.38, 0.26, steel)
            head_box(side * frame_w * 0.5, -0.16, 0.0, 0.24, 0.38, frame_h, steel)
            head_box(side * 3.35, -0.37, 0.0, 0.28, 0.29, frame_h, tower)
            arm_base = mast_top + tangent * (side * 0.72) + vertical * 0.10
            arm_tip = head_center + frame_rot @ Vector((side * 3.35, -0.42, -1.42))
            mb.add_cylinder(arm_base, arm_tip, 0.30, 0.19, 8, tower)

        # 6 x 4 grid of boxed fixtures with field-facing emissive lenses.
        for row in range(4):
            lz = (row - 1.5) * 1.40
            head_box(0.0, -0.13, lz, frame_w, 0.29, 0.24, steel)
            for col in range(6):
                lx = (col - 2.5) * 1.72
                head_box(lx, 0.20, lz, 1.43, 0.49, 1.08, steel)
                lens = [
                    head_center + frame_rot @ Vector((lx + dx, 0.447, lz + dz))
                    for dx, dz in ((-0.63, -0.46), (-0.63, 0.46), (0.63, 0.46), (0.63, -0.46))
                ]
                mb.add_quad(*lens, lamp)

    return mb.finish("Floodlights")


def _build_scoreboard(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build the giant north upper-deck scoreboard frame and LED screen."""
    mb = MeshBuilder()
    sb_y = 97.5
    sb_z = 23.5
    frame_w = 24.0
    frame_h = 10.6
    frame_d = 1.5

    # Twin structural steel columns & rear truss braces anchored to the Tier 2/3 deck
    for sx in (-8.5, 8.5):
        mb.add_box((sx, sb_y + 0.4, 21.8), (0.85, 0.85, 13.5), mats["Stadium_SteelDark"])
        mb.add_cylinder(
            (sx, sb_y + 4.8, 15.6),
            (sx, sb_y + 0.6, 27.6),
            0.22,
            0.22,
            6,
            mats["Stadium_SteelDark"],
            smooth=False,
        )

    # Horizon Navy backing housing and perimeter bezel frame
    mb.add_box((0.0, sb_y + 0.35, sb_z), (frame_w, frame_d * 0.75, frame_h), mats["Stadium_StandsNavy"])
    mb.add_box((0.0, sb_y - 0.15, sb_z + frame_h * 0.5 - 0.55), (frame_w, frame_d * 0.6, 1.1), mats["Stadium_StandsNavy"])
    mb.add_box((0.0, sb_y - 0.15, sb_z - frame_h * 0.5 + 0.55), (frame_w, frame_d * 0.6, 1.1), mats["Stadium_StandsNavy"])
    mb.add_box((-frame_w * 0.5 + 0.6, sb_y - 0.15, sb_z), (1.2, frame_d * 0.6, frame_h - 2.2), mats["Stadium_StandsNavy"])
    mb.add_box((frame_w * 0.5 - 0.6, sb_y - 0.15, sb_z), (1.2, frame_d * 0.6, frame_h - 2.2), mats["Stadium_StandsNavy"])

    # Horizon Gold architectural header/footer trim bars
    mb.add_box((0.0, sb_y - 0.48, sb_z + frame_h * 0.5 - 0.18), (frame_w + 0.3, 0.25, 0.28), mats["Stadium_TrimGold"])
    mb.add_box((0.0, sb_y - 0.48, sb_z - frame_h * 0.5 + 0.18), (frame_w + 0.3, 0.25, 0.28), mats["Stadium_TrimGold"])

    # Recessed LED screen panel facing -Y (toward batter/camera)
    mb.add_box((0.0, sb_y - 0.18, sb_z), (21.2, 0.24, 8.1), mats["Stadium_ScoreboardScreen"])

    return mb.finish("Scoreboard")


def _build_pavilion(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Graphics V3 heritage pavilion at the south end, on the upper deck: three storeys of deep shaded verandas with
    white columns, timber balcony fronts and balustrade posts, glazed walls with mullions, a pitched roof with eaves,
    gable pediment, and a clock tower with a white face and hands."""
    mb = MeshBuilder()
    white, roof, glass, navy = mats["Stadium_PavilionWhite"], mats["Stadium_PavilionRoof"], mats["Stadium_PavilionGlass"], mats["Stadium_StandsNavy"]
    timber, dark, steel, clock = mats["Stadium_Timber"], mats["Stadium_Vomitory"], mats["Stadium_SteelDark"], mats["Stadium_ClockFace"]
    y0, base, w, h, d = -99.0, 18.0, 34.0, 15.0, 10.0
    front = y0 + d / 2
    mb.add_box((0.0, y0 - 0.6, base + h / 2), (w, d - 1.2, h), white)                    # main block, set back
    storeys = (base + 0.4, base + 5.2, base + 10.0)
    for z in storeys:
        mb.add_box((0.0, front - 0.55, z + 2.3), (w - 1.0, 0.12, 3.6), glass)            # glazed wall
        for k in range(17):                                                             # mullions
            x = -16.0 + k * 2.0
            mb.add_box((x, front - 0.47, z + 2.3), (0.12, 0.1, 3.6), white)
        mb.add_box((0.0, front - 0.5, z + 4.2), (w - 1.0, 0.3, 0.35), white)            # transom
        mb.add_box((0.0, front + 1.25, z), (w + 0.8, 3.6, 0.32), white)                 # veranda floor slab
        mb.add_box((0.0, front + 3.0, z + 0.55), (w + 0.8, 0.1, 0.9), timber)           # timber balcony front
        mb.add_box((0.0, front + 3.0, z + 1.05), (w + 1.0, 0.22, 0.1), white)           # handrail
        for k in range(69):                                                             # balustrade posts
            x = -17.0 + k * 0.5
            mb.add_box((x, front + 3.05, z + 0.62), (0.05, 0.05, 0.8), white)
        mb.add_box((0.0, front + 1.25, z + 4.55), (w + 0.8, 3.6, 0.25), white)          # veranda ceiling
        mb.add_box((0.0, front + 0.2, z + 2.3), (w - 1.2, 0.05, 3.8), dark)             # deep shade at the back
    for k in range(9):                                                                  # columns + capitals
        x = -16.0 + k * 4.0
        mb.add_cylinder((x, front + 2.6, base), (x, front + 2.6, base + h), 0.34, 0.30, 16, white)
        for z in storeys:
            mb.add_box((x, front + 2.6, z + 4.35), (0.85, 0.85, 0.25), white)
            mb.add_box((x, front + 2.6, z + 0.45), (0.8, 0.8, 0.3), white)
    # Pitched roof with eaves overhang, ridge and a central gable pediment facing the field.
    for sgn in (-1, 1):
        mb.add_box((0.0, y0 + sgn * 3.1 + 0.6, base + h + 2.0), (w + 2.4, 7.6, 0.35), roof, rot_x=sgn * -0.55)
    mb.add_box((0.0, y0 + 0.6, base + h + 4.05), (w + 2.4, 0.4, 0.4), roof)
    mb.add_box((0.0, front + 3.2, base + h + 0.25), (w + 2.6, 0.5, 0.5), white)        # eaves fascia
    ped = [Vector((-7.0, front + 3.25, base + h + 0.5)), Vector((7.0, front + 3.25, base + h + 0.5)), Vector((0.0, front + 3.25, base + h + 4.2))]
    mb.add_polygon([ped[1], ped[0], ped[2]], white)
    # Clock tower and face.
    tx, ty = 0.0, y0 + 0.6
    mb.add_box((tx, ty, base + h + 5.6), (4.2, 4.2, 7.0), white)
    mb.add_box((tx, ty, base + h + 9.3), (5.0, 5.0, 0.5), roof)
    for sgn in (-1, 1):
        mb.add_box((tx, ty + sgn * 1.25, base + h + 10.6), (5.2, 2.9, 0.3), roof, rot_x=sgn * -0.8)
    fy = ty + 2.12
    mb.add_cylinder((tx, fy, base + h + 6.0), (tx, fy + 0.12, base + h + 6.0), 1.45, 1.45, 32, navy)
    mb.add_cylinder((tx, fy + 0.1, base + h + 6.0), (tx, fy + 0.2, base + h + 6.0), 1.3, 1.3, 32, clock)
    for k in range(12):                                                                 # hour marks
        a = k * math.tau / 12
        mb.add_box((tx + math.sin(a) * 1.1, fy + 0.23, base + h + 6.0 + math.cos(a) * 1.1), (0.08, 0.04, 0.22), steel,
                   rot_y=-a)
    mb.add_box((tx + 0.25, fy + 0.26, base + h + 6.0 + 0.25), (0.08, 0.04, 0.75), steel, rot_y=-0.8)   # hands
    mb.add_box((tx - 0.3, fy + 0.27, base + h + 6.0 + 0.1), (0.06, 0.04, 0.95), steel, rot_y=1.25)
    return mb.finish("Pavilion")


def build() -> Path:
    """Build the procedural cricket stadium, export public/assets/stadium.glb, and update the manifest."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.scale_length = 1.0

    mats = _create_materials()
    SEAT_RECORDS.clear()
    _texture_adboard_material(mats["Stadium_AdBoardLED"])

    _build_pitch(mats)
    _build_outfield(mats)
    _build_boundary(mats)
    _build_ad_boards(mats)
    _build_sight_screen(mats)
    _build_stands(mats)
    _build_floodlights(mats)
    _build_scoreboard(mats)
    _build_pavilion(mats)

    _write_seat_records()
    output_path = PUBLIC_ASSETS_DIR / "stadium.glb"
    exported = export_scene_glb(output_path, export_animations=False)

    upsert_manifest_entry(
        "stadium",
        exported,
        category="stadium",
        author="CREASE project",
        license="Original project procedural work",
        source_url="tools/cricket/stadium.py",
        format="GLB",
        modifications=(
            "Original procedural stadium with 20.12 m pitch, 70 m oval boundary, "
            "three-tier stands with steps and radial aisles, steel-trussed roof, four lattice floodlight towers, "
            "sight screen, scoreboard frame, and perimeter ad boards"
        ),
        status="built by headless Blender harness, structurally verified",
        attribution="Original CREASE procedural cricket kit",
        originals=None,
    )
    return exported


if __name__ == "__main__":
    build()
