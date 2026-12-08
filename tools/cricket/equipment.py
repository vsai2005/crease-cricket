"""Procedural cricket equipment geometry generator for headless Blender."""

from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

try:
    from tools.cricket.common import PUBLIC_ASSETS_DIR, export_scene_glb, upsert_manifest_entry
except ImportError:
    from common import PUBLIC_ASSETS_DIR, export_scene_glb, upsert_manifest_entry

# Official cricket equipment dimensions in metres (Blender Z-up -> glTF Y-up on export).
BAT_LENGTH = 0.965
BAT_BLADE_WIDTH = 0.108
BALL_RADIUS = 0.0356
BALL_DIAMETER = BALL_RADIUS * 2.0  # 0.0712 m
STUMP_HEIGHT = 0.711
STUMPS_TOTAL_WIDTH = 0.2286
STUMP_RADIUS = 0.0175
STUMP_OUTER_OFFSET = STUMPS_TOTAL_WIDTH * 0.5 - STUMP_RADIUS
BAIL_SPIGOT_RADIUS = 0.0046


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
    roughness: float = 0.6,
    metallic: float = 0.0,
) -> bpy.types.Material:
    """Create a Principled BSDF material compatible with Blender 4/5 glTF export."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=name)
    if not getattr(mat, "use_nodes", True) or mat.node_tree is None:
        mat.use_nodes = True

    rgba = (*_hex_to_linear_rgb(hex_color), 1.0)
    mat.diffuse_color = rgba

    tree = mat.node_tree
    bsdf = next((node for node in tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
    output = next((node for node in tree.nodes if node.type == "OUTPUT_MATERIAL"), None)
    if output is None:
        output = tree.nodes.new("ShaderNodeOutputMaterial")
    if not output.inputs["Surface"].is_linked:
        tree.links.new(bsdf.outputs["BSDF"], output.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def _create_materials() -> dict[str, bpy.types.Material]:
    """Create PBR materials for the cricket equipment kit."""
    specs = [
        ("Equipment_BatWillow", "#D9B77C", 0.52, 0.00),
        ("Equipment_BatCane", "#EBD6A4", 0.58, 0.00),
        ("Equipment_BatGrip", "#182129", 0.85, 0.00),
        ("Equipment_BatSticker", "#FF7A18", 0.35, 0.08),
        ("Equipment_BallLeather", "#9E1B24", 0.28, 0.02),
        ("Equipment_BallSeam", "#F2EFE6", 0.82, 0.00),
        ("Equipment_StumpWood", "#E6D2A8", 0.48, 0.00),
        ("Equipment_BailWood", "#D2B078", 0.45, 0.00),
        ("Equipment_PadWhite", "#F4F7FA", 0.62, 0.00),
        ("Equipment_PadTrim", "#0B1426", 0.55, 0.00),
        ("Equipment_HelmetShell", "#0B1426", 0.58, 0.05),
        ("Equipment_HelmetPadding", "#182129", 0.88, 0.00),
        ("Equipment_HelmetGrille", "#465464", 0.26, 0.85),
    ]
    return {
        name: _make_material(name, color, roughness=rough, metallic=metal)
        for name, color, rough, metal in specs
    }


def _ortho_frame(z_dir: Vector) -> tuple[Vector, Vector]:
    """Return orthonormal (x_dir, y_dir) such that x_dir.cross(y_dir) == z_dir."""
    ref = Vector((0.0, 0.0, 1.0)) if abs(z_dir.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    x_dir = ref.cross(z_dir).normalized()
    y_dir = z_dir.cross(x_dir).normalized()
    return x_dir, y_dir


class MeshBuilder:
    """Helper wrapping bmesh construction with outward normals, UVs, and materials."""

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

    def add_tri(
        self,
        p0: Vector | tuple[float, float, float],
        p1: Vector | tuple[float, float, float],
        p2: Vector | tuple[float, float, float],
        mat: bpy.types.Material,
        uvs: list[tuple[float, float]] | None = None,
        smooth: bool = False,
    ) -> None:
        verts = [self.bm.verts.new(p) for p in (p0, p1, p2)]
        self._make_face(verts, mat, uvs or [(0.0, 0.0), (1.0, 0.0), (0.5, 1.0)], smooth=smooth)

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
            uvs = [(0.0, 0.0), (u_len, 0.0), (u_len, v_len), (0.0, v_len)]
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
        self._make_face(verts, mat, uvs or [(0.0, 0.0) for _ in points], smooth=smooth)

    def add_box(
        self,
        center: tuple[float, float, float] | Vector,
        size: tuple[float, float, float],
        mat: bpy.types.Material,
        *,
        rot_x: float = 0.0,
        rot_y: float = 0.0,
        rot_z: float = 0.0,
        uv_scale: float = 2.0,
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
        corners = [xform @ pt for pt in local_corners]
        faces_spec = [
            ((0, 3, 2, 1), size[0], size[1]),  # -Z
            ((4, 5, 6, 7), size[0], size[1]),  # +Z
            ((0, 1, 5, 4), size[0], size[2]),  # -Y
            ((2, 3, 7, 6), size[0], size[2]),  # +Y
            ((3, 0, 4, 7), size[1], size[2]),  # -X
            ((1, 2, 6, 5), size[1], size[2]),  # +X
        ]
        for indices, uw, vh in faces_spec:
            pts = [corners[idx] for idx in indices]
            su, sv = uw * uv_scale, vh * uv_scale
            self.add_quad(
                pts[0],
                pts[1],
                pts[2],
                pts[3],
                mat,
                uvs=[(0.0, 0.0), (su, 0.0), (su, sv), (0.0, sv)],
                smooth=False,
            )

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
        x_dir, y_dir = _ortho_frame(z_dir)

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
            self._make_face(
                [ring0[s], ring0[s_next], ring1[s_next], ring1[s]],
                mat,
                uvs=[(u0, 0.0), (u1, 0.0), (u1, length), (u0, length)],
                smooth=smooth,
            )

        if cap_ends:
            cap_uvs = [
                (0.5 + 0.5 * math.cos(s * math.tau / segments), 0.5 + 0.5 * math.sin(s * math.tau / segments))
                for s in range(segments)
            ]
            if r0 > 1e-6:
                b_verts = [self.bm.verts.new(v.co) for v in reversed(ring0)]
                self._make_face(b_verts, mat, uvs=list(reversed(cap_uvs)), smooth=False)
            if r1 > 1e-6:
                t_verts = [self.bm.verts.new(v.co) for v in ring1]
                self._make_face(t_verts, mat, uvs=cap_uvs, smooth=False)

    def add_lathe(
        self,
        origin: Vector | tuple[float, float, float],
        axis: Vector | tuple[float, float, float],
        profile: list[tuple[float, float]],
        segments: int,
        mat: bpy.types.Material,
        *,
        cap_bottom: bool = True,
        cap_top: bool = True,
        smooth: bool = True,
        rx_scale: float = 1.0,
        ry_scale: float = 1.0,
    ) -> None:
        """Revolve a (axial_dist, radius) profile around axis starting at origin."""
        cleaned: list[tuple[float, float]] = []
        for dist, rad in profile:
            if not cleaned or math.hypot(dist - cleaned[-1][0], rad - cleaned[-1][1]) > 1e-7:
                cleaned.append((dist, max(0.0, rad)))
        if len(cleaned) < 2:
            return

        orig = Vector(origin)
        z_dir = Vector(axis).normalized()
        x_dir, y_dir = _ortho_frame(z_dir)

        rings: list[list[bmesh.types.BMVert] | bmesh.types.BMVert] = []
        for idx, (dist, rad) in enumerate(cleaned):
            center = orig + z_dir * dist
            if rad <= 1e-6:
                if idx in (0, len(cleaned) - 1):
                    rings.append(self.bm.verts.new(center))
                    continue
                rad = 1e-5
            ring: list[bmesh.types.BMVert] = []
            for s in range(segments):
                ang = s * math.tau / segments
                radial = x_dir * (math.cos(ang) * rx_scale) + y_dir * (math.sin(ang) * ry_scale)
                ring.append(self.bm.verts.new(center + radial * rad))
            rings.append(ring)

        v_coords = [0.0]
        for idx in range(1, len(cleaned)):
            v_coords.append(
                v_coords[-1] + math.hypot(cleaned[idx][0] - cleaned[idx - 1][0], cleaned[idx][1] - cleaned[idx - 1][1])
            )
        total_v = max(v_coords[-1], 1e-6)

        for idx in range(len(rings) - 1):
            low = rings[idx]
            high = rings[idx + 1]
            v0 = v_coords[idx] / total_v
            v1 = v_coords[idx + 1] / total_v

            if isinstance(low, bmesh.types.BMVert) and isinstance(high, list):
                for s in range(segments):
                    s_next = (s + 1) % segments
                    u0, u1 = s / segments, (s + 1) / segments
                    self._make_face(
                        [low, high[s_next], high[s]],
                        mat,
                        uvs=[(0.5 * (u0 + u1), v0), (u1, v1), (u0, v1)],
                        smooth=smooth,
                    )
            elif isinstance(low, list) and isinstance(high, bmesh.types.BMVert):
                for s in range(segments):
                    s_next = (s + 1) % segments
                    u0, u1 = s / segments, (s + 1) / segments
                    self._make_face(
                        [low[s], low[s_next], high],
                        mat,
                        uvs=[(u0, v0), (u1, v0), (0.5 * (u0 + u1), v1)],
                        smooth=smooth,
                    )
            elif isinstance(low, list) and isinstance(high, list):
                for s in range(segments):
                    s_next = (s + 1) % segments
                    u0, u1 = s / segments, (s + 1) / segments
                    self._make_face(
                        [low[s], low[s_next], high[s_next], high[s]],
                        mat,
                        uvs=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
                        smooth=smooth,
                    )

        cap_uvs = [
            (0.5 + 0.5 * math.cos(s * math.tau / segments), 0.5 + 0.5 * math.sin(s * math.tau / segments))
            for s in range(segments)
        ]
        if cap_bottom and isinstance(rings[0], list):
            b_verts = [self.bm.verts.new(v.co) for v in reversed(rings[0])]
            self._make_face(b_verts, mat, uvs=list(reversed(cap_uvs)), smooth=False)
        if cap_top and isinstance(rings[-1], list):
            t_verts = [self.bm.verts.new(v.co) for v in rings[-1]]
            self._make_face(t_verts, mat, uvs=cap_uvs, smooth=False)

    def add_loft(
        self,
        rings: list[list[Vector]],
        mat: bpy.types.Material,
        *,
        cap_start: bool = True,
        cap_end: bool = True,
        smooth: bool = True,
        face_materials: dict[tuple[int, int], bpy.types.Material] | None = None,
    ) -> None:
        """Connect ordered CCW point rings into a manifold lofted surface."""
        if len(rings) < 2 or len(rings[0]) < 3:
            return
        m = len(rings[0])
        bm_rings = [[self.bm.verts.new(pt) for pt in ring] for ring in rings]
        face_materials = face_materials or {}

        for r_idx in range(len(bm_rings) - 1):
            r0 = bm_rings[r_idx]
            r1 = bm_rings[r_idx + 1]
            v0 = r_idx / (len(bm_rings) - 1)
            v1 = (r_idx + 1) / (len(bm_rings) - 1)
            for s in range(m):
                s_next = (s + 1) % m
                u0 = s / m
                u1 = (s + 1) / m
                self._make_face(
                    [r0[s], r0[s_next], r1[s_next], r1[s]],
                    face_materials.get((r_idx, s), mat),
                    uvs=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)],
                    smooth=smooth,
                )

        if cap_start:
            start_pts = [v.co for v in reversed(bm_rings[0])]
            cap_uvs = [(0.5 + 0.5 * math.cos(s * math.tau / m), 0.5 + 0.5 * math.sin(s * math.tau / m)) for s in range(m)]
            self.add_polygon(start_pts, mat, uvs=list(reversed(cap_uvs)), smooth=False)
        if cap_end:
            end_pts = [v.co for v in bm_rings[-1]]
            cap_uvs = [(0.5 + 0.5 * math.cos(s * math.tau / m), 0.5 + 0.5 * math.sin(s * math.tau / m)) for s in range(m)]
            self.add_polygon(end_pts, mat, uvs=cap_uvs, smooth=False)

    def add_tube_path(
        self,
        points: list[Vector],
        radius: float,
        segments: int,
        mat: bpy.types.Material,
        *,
        cap_ends: bool = True,
        smooth: bool = True,
    ) -> None:
        """Sweep a circular cross-section along a 3D polyline using parallel transport."""
        cleaned: list[Vector] = []
        for pt in points:
            vec = Vector(pt)
            if not cleaned or (vec - cleaned[-1]).length > 1e-6:
                cleaned.append(vec)
        if len(cleaned) < 2:
            return

        tangents: list[Vector] = []
        for idx in range(len(cleaned)):
            if idx == 0:
                t = (cleaned[1] - cleaned[0]).normalized()
            elif idx == len(cleaned) - 1:
                t = (cleaned[-1] - cleaned[-2]).normalized()
            else:
                t0 = (cleaned[idx] - cleaned[idx - 1]).normalized()
                t1 = (cleaned[idx + 1] - cleaned[idx]).normalized()
                t = t0 + t1
                t = t.normalized() if t.length > 1e-6 else t1
            tangents.append(t)

        x_dir, y_dir = _ortho_frame(tangents[0])
        rings: list[list[Vector]] = []
        prev_t = tangents[0]
        for idx, pt in enumerate(cleaned):
            cur_t = tangents[idx]
            if idx > 0:
                rot = prev_t.rotation_difference(cur_t)
                x_dir = (rot @ x_dir).normalized()
                x_dir = (x_dir - cur_t * x_dir.dot(cur_t)).normalized()
                y_dir = cur_t.cross(x_dir).normalized()
            prev_t = cur_t

            ring = [
                pt + (x_dir * math.cos(s * math.tau / segments) + y_dir * math.sin(s * math.tau / segments)) * radius
                for s in range(segments)
            ]
            rings.append(ring)

        self.add_loft(rings, mat, cap_start=cap_ends, cap_end=cap_ends, smooth=smooth)

    def finish(
        self,
        name: str,
        *,
        location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    ) -> bpy.types.Object:
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        mesh.validate(clean_customdata=False)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = location
        return obj


def _bat_section_ring(
    z: float,
    half_w: float,
    front_y: float,
    edge_depth: float,
    spine_depth: float,
    splice_fraction: float,
    back_inlay_fraction: float,
) -> list[Vector]:
    """Build a CCW section with a shallow dish on the face and a raised back."""
    dish = min(0.0015, half_w * 0.04)
    bevel = min(0.003, half_w * 0.15)
    edge_back_y = front_y + edge_depth
    spine_y = front_y + spine_depth
    spine_rise = spine_y - edge_back_y
    right_side = [
        (splice_fraction, front_y + dish * (1.0 - (splice_fraction / 0.94) ** 2)),
        (0.62, front_y + dish * (1.0 - (0.62 / 0.94) ** 2)),
        (0.94, front_y),
        (1.0, front_y + bevel),
        (1.0, edge_back_y - bevel),
        (0.94, edge_back_y),
        (0.70, spine_y - spine_rise * 0.70 ** 1.2),
        (back_inlay_fraction, spine_y - spine_rise * back_inlay_fraction ** 1.2),
    ]
    return [
        Vector((0.0, front_y + dish, z)),
        *(Vector((half_w * x, y, z)) for x, y in right_side),
        Vector((0.0, spine_y, z)),
        *(Vector((-half_w * x, y, z)) for x, y in reversed(right_side)),
    ]


def _build_bat(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build a full-size cricket bat around the existing grip pivot."""
    mb = MeshBuilder()
    half_w = BAT_BLADE_WIDTH * 0.5
    toe_z = -0.780
    sticker_bottom, sticker_top = -0.565, -0.353
    splice_tip = -0.300

    # Z, fraction of full width, face edge Y, edge depth, spine depth,
    # front splice width fraction, rear sticker or splice width fraction.
    sections = [
        (toe_z, 0.82, -0.0130, 0.019, 0.026, 0.24, 0.40),
        (-0.776, 0.92, -0.0160, 0.021, 0.029, 0.24, 0.40),
        (-0.767, 0.98, -0.0180, 0.024, 0.033, 0.24, 0.40),
        (-0.748, 1.00, -0.0190, 0.029, 0.041, 0.24, 0.40),
        (-0.680, 1.00, -0.0190, 0.036, 0.054, 0.24, 0.40),
        (-0.605, 1.00, -0.0200, 0.039, 0.061, 0.24, 0.40),
        (sticker_bottom, 1.00, -0.0205, 0.040, 0.064, 0.24, 0.18),
        (-0.535, 1.00, -0.0205, 0.040, 0.064, 0.24, 0.60),
        (-0.400, 0.99, -0.0190, 0.038, 0.059, 0.24, 0.58),
        (sticker_top, 0.98, -0.0180, 0.036, 0.054, 0.24, 0.44),
        (splice_tip, 0.97, -0.0170, 0.034, 0.048, 0.015, 0.015),
        (-0.230, 0.96, -0.0160, 0.031, 0.041, 0.15, 0.15),
        (-0.181, 0.87, -0.0150, 0.028, 0.035, 0.30, 0.30),
        (-0.147, 0.54, -0.0140, 0.025, 0.030, 0.50, 0.50),
        (-0.126, 0.29, -0.0125, 0.024, 0.026, 0.59, 0.59),
    ]
    rings = [_bat_section_ring(z, half_w * width, *shape) for z, width, *shape in sections]
    ring_size = len(rings[0])
    spine = ring_size // 2
    face_materials = {}
    cane = mats["Equipment_BatCane"]
    for row, (z, *_) in enumerate(sections[:-1]):
        if sticker_bottom <= z < sticker_top:
            for edge in (spine - 1, spine):
                face_materials[row, edge] = mats["Equipment_BatSticker"]
        if z >= splice_tip:
            for edge in (ring_size - 1, 0, spine - 1, spine):
                face_materials[row, edge] = cane
    mb.add_loft(
        rings,
        mats["Equipment_BatWillow"],
        face_materials=face_materials,
    )

    # Exposed cane neck overlaps the splice and enters the rubber sleeve.
    handle_origin = (0.0, 0.0, 0.0)
    handle_axis = (0.0, 0.0, 1.0)
    mb.add_lathe(
        handle_origin, handle_axis,
        [(-0.134, 0.0110), (-0.124, 0.0118), (-0.095, 0.0122)],
        12, cane,
    )

    # Circular ribbed rubber sleeve and rounded butt flare.
    grip_profile: list[tuple[float, float]] = [
        (-0.100, 0.0128),
        (-0.096, 0.0148),
    ]
    num_ribs = 12
    rib_z0 = -0.091
    rib_z1 = 0.155
    for idx in range(num_ribs):
        za = rib_z0 + (rib_z1 - rib_z0) * (idx / num_ribs)
        zb = rib_z0 + (rib_z1 - rib_z0) * ((idx + 0.5) / num_ribs)
        grip_profile.append((za, 0.0145))
        grip_profile.append((zb, 0.0158))
    grip_profile.extend([
        (0.155, 0.0150),
        (0.165, 0.0185),
        (0.173, 0.0175),
        (0.181, 0.0110),
        (toe_z + BAT_LENGTH, 0.0000),
    ])
    mb.add_lathe(
        handle_origin,
        handle_axis,
        grip_profile,
        12,
        mats["Equipment_BatGrip"],
        cap_bottom=True,
        cap_top=False,
        smooth=True,
    )

    return mb.finish("Bat", location=(-0.50, 0.0, -toe_z))


def _build_ball(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build a 0.0356 m radius leather cricket ball with a raised equatorial seam."""
    mb = MeshBuilder()

    # Even number of latitude steps ensures poles (-R, +R) and equator (R) are exact.
    lat_steps = 20
    sphere_profile: list[tuple[float, float]] = []
    for k in range(lat_steps + 1):
        phi = -0.5 * math.pi + k * math.pi / lat_steps
        z_val = BALL_RADIUS * math.sin(phi)
        r_val = 0.0 if k in (0, lat_steps) else BALL_RADIUS * math.cos(phi)
        sphere_profile.append((z_val, r_val))

    mb.add_lathe(
        (0.0, 0.0, 0.0),
        (0.0, 0.0, 1.0),
        sphere_profile,
        32,
        mats["Equipment_BallLeather"],
        cap_bottom=False,
        cap_top=False,
        smooth=True,
    )

    # Raised central leather seam ridge (total diameter <= 0.0722 m, well within 0.002 m tolerance).
    seam_r = BALL_RADIUS + 0.00045
    seam_profile = [
        (-0.0032, BALL_RADIUS - 0.0003),
        (-0.0026, seam_r),
        (0.0026, seam_r),
        (0.0032, BALL_RADIUS - 0.0003),
    ]
    mb.add_lathe(
        (0.0, 0.0, 0.0),
        (0.0, 0.0, 1.0),
        seam_profile,
        32,
        mats["Equipment_BallLeather"],
        cap_bottom=True,
        cap_top=True,
        smooth=True,
    )

    # Twin rows of raised linen stitch dashes straddling the equatorial seam.
    stitch_count = 32
    stitch_r = BALL_RADIUS + 0.00015
    for idx in range(stitch_count):
        theta = idx * math.tau / stitch_count
        cos_t, sin_t = math.cos(theta), math.sin(theta)
        for z_off in (-0.0016, 0.0016):
            mb.add_box(
                (stitch_r * cos_t, stitch_r * sin_t, z_off),
                (0.0007, 0.0032, 0.0009),
                mats["Equipment_BallSeam"],
                rot_z=theta,
            )

    return mb.finish("Ball", location=(0.45, 0.0, BALL_RADIUS))


def _build_stumps(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build three rounded stumps with a transverse bail groove across each crown."""
    mb = MeshBuilder()
    wood = mats["Equipment_StumpWood"]
    crown_r = 0.0155
    # Sample the groove more closely than the rest of the rim. The two sides of
    # the crown share these samples so the groove runs straight along X.
    crown_y = (-crown_r, -0.0143, -0.011, -0.0074, -0.0054, -0.003, 0.0,
               0.003, 0.0054, 0.0074, 0.011, 0.0143, crown_r)
    groove_r = 0.0055
    groove_depths = [
        max(0.0, BAIL_SPIGOT_RADIUS - groove_r + math.sqrt(max(0.0, groove_r**2 - y**2)))
        for y in crown_y
    ]
    crown_angles = [math.asin(y / crown_r) for y in crown_y]

    # Height, radius, groove depth multiplier. The cut opens through the rolled rim.
    stump_profile = [
        (0.000, STUMP_RADIUS, 0.0),
        (0.702, STUMP_RADIUS, 0.0),
        (0.708, 0.0169, 1.0),
        (STUMP_HEIGHT, crown_r, 1.0),
    ]
    for x_pos in (-STUMP_OUTER_OFFSET, 0.0, STUMP_OUTER_OFFSET):
        rings = []
        for height, radius, depth_scale in stump_profile:
            rim = [
                (radius * math.cos(angle), radius * math.sin(angle), height - depth * depth_scale)
                for angle, depth in zip(crown_angles, groove_depths)
            ]
            right = [mb.bm.verts.new((x_pos + x, y, z)) for x, y, z in rim]
            left = [right[0], *(mb.bm.verts.new((x_pos - x, y, z)) for x, y, z in rim[1:-1]), right[-1]]
            rings.append(right + left[-2:0:-1])

        mb._make_face(list(reversed(rings[0])), wood)
        for low, high in zip(rings, rings[1:]):
            for i in range(len(low)):
                j = (i + 1) % len(low)
                mb._make_face([low[i], low[j], high[j], high[i]], wood, smooth=True)

        mb._make_face([right[0], right[1], left[1]], wood, smooth=True)
        for i in range(1, len(right) - 2):
            mb._make_face([right[i], right[i + 1], left[i + 1], left[i]], wood, smooth=True)
        mb._make_face([right[-2], right[-1], left[-2]], wood, smooth=True)

    return mb.finish("Stumps", location=(0.0, 0.0, 0.0))


def _build_bails(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build two turned wooden bails resting across the top of the three stumps."""
    mb = MeshBuilder()

    # The 54 mm barrel sits between the stumps. The longer spigot faces out so
    # the two short spigots can share the middle groove without touching.
    bail_z = STUMP_HEIGHT + 0.00035
    spigot_r = BAIL_SPIGOT_RADIUS
    bail_profile = [
        (0.000, 0.0000),
        (0.0015, spigot_r),
        (0.0206, spigot_r),
        (0.0214, 0.0090),
        (0.0230, 0.0104),
        (0.0476, 0.0110),
        (0.0722, 0.0104),
        (0.0738, 0.0090),
        (0.0746, spigot_r),
        (0.1080, spigot_r),
        (0.1095, 0.0000),
    ]

    for side in (-1.0, 1.0):
        mb.add_lathe(
            (side * 0.0013, 0.0, bail_z),
            (side, 0.0, 0.0),
            bail_profile,
            12,
            mats["Equipment_BailWood"],
            cap_bottom=False,
            cap_top=False,
        )

    return mb.finish("Bails", location=(0.0, 0.0, 0.0))


def _build_single_pad(
    mb: MeshBuilder,
    x_center: float,
    side_sign: float,
    mats: dict[str, bpy.types.Material],
) -> None:
    """Build one contoured batting leg pad with vertical bolsters, knee roll, and straps."""
    # 7 vertical front cane bolsters wrapping a curved shin arc.
    num_bolsters = 7
    arc_span = math.radians(102.0)
    shin_r = 0.076
    for idx in range(num_bolsters):
        ang = -0.5 * arc_span + idx * (arc_span / (num_bolsters - 1))
        bx = x_center + math.sin(ang) * shin_r
        by = -math.cos(ang) * shin_r
        # Central bolsters rise slightly over the instep cutout.
        z_bot = 0.028 * (1.0 - abs(idx - 3) / 3.0)
        z_top = 0.440 + 0.015 * (1.0 - abs(idx - 3) / 3.0)
        bolster_profile = [
            (z_bot, 0.000),
            (z_bot + 0.008, 0.013),
            (z_top - 0.008, 0.013),
            (z_top, 0.000),
        ]
        mb.add_lathe(
            (bx, by, 0.0),
            (0.0, 0.0, 1.0),
            bolster_profile,
            10,
            mats["Equipment_PadWhite"],
            cap_bottom=False,
            cap_top=False,
            smooth=True,
            rx_scale=1.15,
            ry_scale=0.90,
        )

    # Curved internal foam backing shell behind the vertical bolsters.
    back_rings: list[list[Vector]] = []
    for z_val in (0.015, 0.220, 0.445):
        outer_arc = [
            Vector((
                x_center + math.sin(-0.5 * arc_span + k * arc_span / 6) * 0.068,
                -math.cos(-0.5 * arc_span + k * arc_span / 6) * 0.068,
                z_val,
            ))
            for k in range(7)
        ]
        inner_arc = [
            Vector((
                x_center + math.sin(0.5 * arc_span - k * arc_span / 6) * 0.052,
                -math.cos(0.5 * arc_span - k * arc_span / 6) * 0.052,
                z_val,
            ))
            for k in range(7)
        ]
        back_rings.append(outer_arc + inner_arc)
    mb.add_loft(back_rings, mats["Equipment_PadWhite"], cap_start=True, cap_end=True, smooth=True)

    # 3-piece articulated horizontal knee roll (z = 0.445..0.545).
    for row_idx, kz in enumerate((0.458, 0.492, 0.526)):
        k_rad = 0.0165 if row_idx == 1 else 0.0145
        pts = [
            Vector((
                x_center + math.sin(-0.52 * arc_span + k * (1.04 * arc_span) / 6) * 0.080,
                -math.cos(-0.52 * arc_span + k * (1.04 * arc_span) / 6) * 0.080,
                kz,
            ))
            for k in range(7)
        ]
        mb.add_tube_path(pts, k_rad, 10, mats["Equipment_PadWhite"], cap_ends=True, smooth=True)

    # Tapered top-hat upper thigh guard with navy Horizon trim piping.
    top_rings: list[list[Vector]] = []
    for z_val, width_s, y_off in ((0.540, 1.00, 0.000), (0.605, 0.90, 0.006), (0.655, 0.68, 0.014)):
        ring_outer = [
            Vector((
                x_center + math.sin(-0.46 * arc_span + k * (0.92 * arc_span) / 6) * (0.078 * width_s),
                -math.cos(-0.46 * arc_span + k * (0.92 * arc_span) / 6) * 0.072 + y_off,
                z_val,
            ))
            for k in range(7)
        ]
        ring_inner = [
            Vector((
                x_center + math.sin(0.46 * arc_span - k * (0.92 * arc_span) / 6) * (0.058 * width_s),
                -math.cos(0.46 * arc_span - k * (0.92 * arc_span) / 6) * 0.054 + y_off,
                z_val,
            ))
            for k in range(7)
        ]
        top_rings.append(ring_outer + ring_inner)
    mb.add_loft(top_rings, mats["Equipment_PadWhite"], cap_start=True, cap_end=True, smooth=True)

    trim_pts = [
        Vector((
            x_center + math.sin(-0.45 * arc_span + k * (0.90 * arc_span) / 6) * 0.068,
            -math.cos(-0.45 * arc_span + k * (0.90 * arc_span) / 6) * 0.066 + 0.011,
            0.652,
        ))
        for k in range(7)
    ]
    mb.add_tube_path(trim_pts, 0.006, 8, mats["Equipment_PadTrim"], cap_ends=True, smooth=True)

    # Outer side wing flap.
    wing_x = x_center + side_sign * 0.072
    mb.add_box(
        (wing_x, -0.010, 0.310),
        (0.016, 0.052, 0.440),
        mats["Equipment_PadWhite"],
        rot_z=side_sign * math.radians(-18.0),
    )

    # Three rear calf straps with metallic buckles.
    for sz in (0.110, 0.285, 0.485):
        strap_pts = [
            Vector((x_center - 0.060, -0.020, sz)),
            Vector((x_center - 0.052, 0.042, sz)),
            Vector((x_center, 0.064, sz)),
            Vector((x_center + 0.052, 0.042, sz)),
            Vector((x_center + 0.060, -0.020, sz)),
        ]
        mb.add_tube_path(strap_pts, 0.006, 8, mats["Equipment_PadTrim"], cap_ends=True, smooth=True)
        mb.add_box(
            (x_center + side_sign * 0.056, 0.036, sz),
            (0.010, 0.018, 0.018),
            mats["Equipment_HelmetGrille"],
        )


def _build_pads(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build a matched pair of cricket batting leg pads."""
    mb = MeshBuilder()
    _build_single_pad(mb, -0.125, -1.0, mats)
    _build_single_pad(mb, 0.125, 1.0, mats)
    return mb.finish("Pads", location=(0.95, 0.0, 0.0))


def _helmet_rim_z(angle: float) -> float:
    """Sculpted lower shell rim height (higher over brow -Y, lower over occiput +Y)."""
    # angle=0 corresponds to -Y (front brow), angle=pi corresponds to +Y (rear nape).
    front_weight = 0.5 * (1.0 + math.cos(angle))
    ear_dip = math.sin(angle) ** 4
    return 0.028 + 0.092 * front_weight - 0.018 * ear_dip


def _build_helmet(mats: dict[str, bpy.types.Material]) -> bpy.types.Object:
    """Build a cricket batting helmet with sun peak, ear guards, inner padding, and steel grille."""
    mb = MeshBuilder()
    az_steps = 24
    lat_steps = 8
    rx = 0.106
    ry = 0.128
    crown_z = 0.260
    thick = 0.014

    def shell_ring(t_lat: float, radial_offset: float, z_offset: float) -> list[Vector]:
        # t_lat=0 at sculpted rim, t_lat=1 near crown.
        ang_lat = t_lat * (math.pi * 0.44)
        horiz = math.cos(ang_lat)
        vert = math.sin(ang_lat)
        pts: list[Vector] = []
        for i in range(az_steps):
            theta = i * math.tau / az_steps
            # theta=0 -> -Y (front), CCW around +Z: x = sin(theta), y = -cos(theta)
            rim_z = _helmet_rim_z(theta)
            z = rim_z + (crown_z - rim_z) * vert + z_offset
            x = (rx + radial_offset) * horiz * math.sin(theta)
            y = -(ry + radial_offset) * horiz * math.cos(theta)
            pts.append(Vector((x, y, z)))
        return pts

    # Outer dome shell + inner liner thickness (lofted closed wall with smooth outer shell).
    outer_rings = [shell_ring(k / lat_steps, 0.0, 0.0) for k in range(lat_steps + 1)]
    # Cap crown dome cleanly using a small central ring before closing.
    outer_rings.append([Vector((0.008 * math.sin(i * math.tau / az_steps), -0.008 * math.cos(i * math.tau / az_steps), crown_z)) for i in range(az_steps)])
    mb.add_loft(outer_rings, mats["Equipment_HelmetShell"], cap_start=False, cap_end=True, smooth=True)

    inner_rings = [shell_ring(k / lat_steps, -thick, -0.004) for k in range(lat_steps + 1)]
    inner_rings.append([Vector((0.008 * math.sin(i * math.tau / az_steps), -0.008 * math.cos(i * math.tau / az_steps), crown_z - thick)) for i in range(az_steps)])
    # Reverse inner ring winding so normals point inward into the helmet cavity.
    mb.add_loft(
        [list(reversed(ring)) for ring in inner_rings],
        mats["Equipment_HelmetPadding"],
        cap_start=False,
        cap_end=True,
        smooth=True,
    )

    # Connect outer rim to inner rim around the helmet opening to seal the shell manifold.
    rim_out = outer_rings[0]
    rim_in = inner_rings[0]
    for i in range(az_steps):
        i_next = (i + 1) % az_steps
        mb.add_quad(rim_in[i], rim_in[i_next], rim_out[i_next], rim_out[i], mats["Equipment_HelmetPadding"])

    # Rear foam nape cushion grounding the helmet at z = 0.000.
    mb.add_box((0.0, 0.112, 0.018), (0.110, 0.030, 0.036), mats["Equipment_HelmetPadding"])

    # Swept forward sun peak / visor brim above brow (z ~ 0.120).
    visor_steps = 11
    visor_arc = math.radians(126.0)
    visor_rings: list[list[Vector]] = []
    for k in range(visor_steps):
        ang = -0.5 * visor_arc + k * (visor_arc / (visor_steps - 1))
        sa, ca = math.sin(ang), math.cos(ang)
        z_base = _helmet_rim_z(ang)
        p_in = Vector((rx * 0.99 * sa, -ry * 0.99 * ca, z_base + 0.003))
        p_out = Vector(((rx + 0.060 * ca) * sa, -(ry + 0.064 * ca) * ca, z_base - 0.016))
        ring = [
            p_in + Vector((0.0, 0.0, 0.006)),
            p_out + Vector((0.0, 0.0, 0.005)),
            p_out + Vector((0.0, 0.0, -0.004)),
            p_in + Vector((0.0, 0.0, -0.005)),
        ]
        visor_rings.append(ring)
    mb.add_loft(visor_rings, mats["Equipment_HelmetShell"], cap_start=True, cap_end=True, smooth=True)

    # Left and right sculpted ear/jaw guards.
    for side in (-1.0, 1.0):
        mb.add_box(
            (side * 0.104, -0.025, 0.088),
            (0.014, 0.095, 0.068),
            mats["Equipment_HelmetShell"],
            rot_x=math.radians(8.0),
            rot_z=side * math.radians(10.0),
        )
        mb.add_box(
            (side * 0.096, -0.025, 0.088),
            (0.010, 0.080, 0.054),
            mats["Equipment_HelmetPadding"],
            rot_x=math.radians(8.0),
            rot_z=side * math.radians(10.0),
        )

    # Protective steel face grille: 3 curved horizontal bars + 5 vertical struts + temple mounts.
    grille_arc = math.radians(118.0)
    bar_specs = [
        (0.088, 0.168, 0.140),
        (0.056, 0.162, 0.132),
        (0.024, 0.150, 0.122),
    ]
    bar_pts_all: list[list[Vector]] = []
    for bar_z, bar_ry, bar_rx in bar_specs:
        pts: list[Vector] = []
        for k in range(9):
            ang = -0.5 * grille_arc + k * (grille_arc / 8)
            pts.append(Vector((bar_rx * math.sin(ang), -bar_ry * math.cos(ang), bar_z)))
        bar_pts_all.append(pts)
        mb.add_tube_path(pts, 0.0028, 8, mats["Equipment_HelmetGrille"], cap_ends=True, smooth=True)

    # 5 vertical wire struts tying the three horizontal bars up to the visor underside.
    for col_idx in (1, 2, 4, 6, 7):
        ang = -0.5 * grille_arc + col_idx * (grille_arc / 8)
        top_pt = Vector(((rx + 0.042 * math.cos(ang)) * math.sin(ang), -(ry + 0.046 * math.cos(ang)) * math.cos(ang), 0.114))
        strut_pts = [bar_pts_all[2][col_idx], bar_pts_all[1][col_idx], bar_pts_all[0][col_idx], top_pt]
        mb.add_tube_path(strut_pts, 0.0024, 8, mats["Equipment_HelmetGrille"], cap_ends=True, smooth=True)

    # Side temple mounting brackets connecting outer grille bars to the helmet shell.
    for side_idx, side in ((0, -1.0), (-1, 1.0)):
        for bar_idx in (0, 2):
            end_pt = bar_pts_all[bar_idx][side_idx]
            mount_pt = Vector((side * 0.104, -0.055, end_pt.z + 0.015))
            mb.add_tube_path([end_pt, mount_pt], 0.0032, 8, mats["Equipment_HelmetGrille"], cap_ends=True, smooth=True)
            mb.add_box(mount_pt, (0.012, 0.018, 0.018), mats["Equipment_HelmetGrille"])

    return mb.finish("Helmet", location=(-0.95, 0.0, 0.0))


def _world_aabb(obj: bpy.types.Object) -> tuple[Vector, Vector]:
    """Compute world-space axis-aligned bounding box for a Blender mesh object."""
    bpy.context.view_layer.update()
    world = obj.matrix_world
    min_c = [math.inf, math.inf, math.inf]
    max_c = [-math.inf, -math.inf, -math.inf]
    for vert in obj.data.vertices:
        pt = world @ vert.co
        for axis in range(3):
            if pt[axis] < min_c[axis]:
                min_c[axis] = pt[axis]
            if pt[axis] > max_c[axis]:
                max_c[axis] = pt[axis]
    return Vector(min_c), Vector(max_c)


def _verify_dimensions(objects: dict[str, bpy.types.Object]) -> None:
    """Fail fast if any named equipment model drifts outside its target dimensions."""
    bat_min, bat_max = _world_aabb(objects["Bat"])
    bat_len = bat_max.z - bat_min.z
    bat_w = bat_max.x - bat_min.x
    if abs(bat_len - BAT_LENGTH) > 0.002 or abs(bat_w - BAT_BLADE_WIDTH) > 0.002:
        raise RuntimeError(f"Bat bounds out of spec: length={bat_len:.4f}, width={bat_w:.4f}")

    ball_min, ball_max = _world_aabb(objects["Ball"])
    ball_spans = ball_max - ball_min
    for axis, span in enumerate((ball_spans.x, ball_spans.y, ball_spans.z)):
        if abs(span - BALL_DIAMETER) > 0.0018:
            raise RuntimeError(f"Ball span on axis {axis} out of spec: {span:.4f}")

    stumps_min, stumps_max = _world_aabb(objects["Stumps"])
    stumps_h = stumps_max.z - stumps_min.z
    stumps_w = stumps_max.x - stumps_min.x
    if abs(stumps_h - STUMP_HEIGHT) > 0.002 or abs(stumps_w - STUMPS_TOTAL_WIDTH) > 0.002:
        raise RuntimeError(f"Stumps bounds out of spec: height={stumps_h:.4f}, width={stumps_w:.4f}")


def build() -> Path:
    """Build procedural cricket equipment, export public/assets/equipment.glb, and update manifest."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.scale_length = 1.0

    mats = _create_materials()
    objects = {
        "Bat": _build_bat(mats),
        "Ball": _build_ball(mats),
        "Stumps": _build_stumps(mats),
        "Bails": _build_bails(mats),
        "Pads": _build_pads(mats),
        "Helmet": _build_helmet(mats),
    }
    _verify_dimensions(objects)

    output_path = PUBLIC_ASSETS_DIR / "equipment.glb"
    exported = export_scene_glb(output_path, export_animations=False)

    upsert_manifest_entry(
        "equipment",
        exported,
        category="equipment",
        author="CREASE project",
        license="Original project procedural work",
        source_url="tools/cricket/equipment.py",
        format="GLB",
        modifications=(
            "Original procedural cricket equipment: 0.965 m bat with a 0.108 m bowed blade and cane splice, "
            "0.0356 m radius ball with raised seam, 0.711 m grooved stumps spanning 0.2286 m with two bails, "
            "batting pads, and helmet with protective steel grille"
        ),
        status="built by headless Blender harness, structurally verified",
        attribution="Original CREASE procedural cricket kit",
        originals=None,
    )
    return exported


if __name__ == "__main__":
    build()
