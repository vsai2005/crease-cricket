"""Headless Blender builder for the three Quaternius-derived cricket player GLBs."""

from __future__ import annotations

import math
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import bpy
from mathutils import Vector

try:
    from tools.cricket.common import (
        ASSETS_DIR,
        PUBLIC_ASSETS_DIR,
        export_scene_glb,
        upsert_manifest_entry,
    )
except ImportError:
    from common import (
        ASSETS_DIR,
        PUBLIC_ASSETS_DIR,
        export_scene_glb,
        upsert_manifest_entry,
    )

TARGET_HEIGHT = 1.80
TEXTURE_LIMIT = 1024

QUATERNIUS_DIR = ASSETS_DIR / "originals" / "quaternius"
DEFAULT_SOURCE_GLTF = QUATERNIUS_DIR / "Superhero_Male_FullBody.gltf"
CC0_LICENSE_PATH = ASSETS_DIR / "licenses" / "cc0-1.0.txt"

QUATERNIUS_SOURCE_URL = "https://quaternius.com/packs/universalbasecharacters.html"
CC0_LICENSE_URL = "https://creativecommons.org/publicdomain/zero/1.0/"
QUATERNIUS_SOURCE_ASSET_ID = "quaternius-original"
QUATERNIUS_ATTRIBUTION = "Quaternius Universal Base Characters"

_PAD_BONES = frozenset(
    {
        "calf_l",
        "calf_r",
        "foot_l",
        "foot_r",
        "ball_l",
        "ball_r",
        "ball_leaf_l",
        "ball_leaf_r",
    }
)
_BOWLER_NUMBER_BONES = frozenset({"spine_02", "spine_03"})
_FIELDER_TRIM_BONES = frozenset({"clavicle_l", "clavicle_r", "spine_03"})


@dataclass(frozen=True)
class CharacterVariant:
    """Configuration for a single material-tinted cricket character GLB variant."""

    asset_id: str
    filename: str
    root_name: str
    primary_mat_name: str
    primary_hex: str
    hair_hex: str
    modifications: str
    zone_colors: dict[str, str]
    resolve_zone: Callable[[str | None, float, float, float], str]


def _resolve_batter_zone(
    dominant_bone: str | None,
    poly_z: float,
    head_z_min: float,
    head_z_max: float,
) -> str:
    if (
        dominant_bone == "Head"
        and head_z_max > head_z_min
        and poly_z >= head_z_min + 0.40 * (head_z_max - head_z_min)
    ):
        return "Batter_Helmet"
    if dominant_bone in _PAD_BONES:
        return "Batter_Pads"
    return "Batter_KitWhite"


def _resolve_bowler_zone(
    dominant_bone: str | None,
    _poly_z: float,
    _head_z_min: float,
    _head_z_max: float,
) -> str:
    if dominant_bone in _BOWLER_NUMBER_BONES:
        return "Bowler_NumberAccent"
    return "Bowler_KitWhite"


def _resolve_fielder_zone(
    dominant_bone: str | None,
    _poly_z: float,
    _head_z_min: float,
    _head_z_max: float,
) -> str:
    if dominant_bone in _FIELDER_TRIM_BONES:
        return "Fielder_TeamTrim"
    return "Fielder_TeamKit"


VARIANTS: tuple[CharacterVariant, ...] = (
    CharacterVariant(
        asset_id="batter",
        filename="batter.glb",
        root_name="BatterRoot",
        primary_mat_name="Batter_KitWhite",
        primary_hex="#F4F7FA",
        hair_hex="#0B1426",
        modifications=(
            "Imported Quaternius humanoid normalized to 1.80 m height with feet at y=0, "
            "preserved 65-joint skeleton and skin weights, 1024 px texture cap, "
            "material-tinted cricket batter variant (white kit, pads and navy helmet colour)"
        ),
        zone_colors={
            "Batter_Pads": "#DCE6F2",
            "Batter_Helmet": "#0B1426",
        },
        resolve_zone=_resolve_batter_zone,
    ),
    CharacterVariant(
        asset_id="bowler",
        filename="bowler.glb",
        root_name="BowlerRoot",
        primary_mat_name="Bowler_KitWhite",
        primary_hex="#F4F7FA",
        hair_hex="#3B281E",
        modifications=(
            "Imported Quaternius humanoid normalized to 1.80 m height with feet at y=0, "
            "preserved 65-joint skeleton and skin weights, 1024 px texture cap, "
            "material-tinted cricket bowler variant (white kit with orange shirt number accent)"
        ),
        zone_colors={
            "Bowler_NumberAccent": "#FF7A18",
        },
        resolve_zone=_resolve_bowler_zone,
    ),
    CharacterVariant(
        asset_id="fielder",
        filename="fielder.glb",
        root_name="FielderRoot",
        primary_mat_name="Fielder_TeamKit",
        primary_hex="#1649B8",
        hair_hex="#1F1B18",
        modifications=(
            "Imported Quaternius humanoid normalized to 1.80 m height with feet at y=0, "
            "preserved 65-joint skeleton and skin weights, 1024 px texture cap, "
            "material-tinted cricket fielder variant (royal blue coloured team kit with gold trim)"
        ),
        zone_colors={
            "Fielder_TeamTrim": "#FFCA65",
        },
        resolve_zone=_resolve_fielder_zone,
    ),
)


def _find_source_gltf() -> Path:
    """Locate the Quaternius glTF source file inside assets/originals/quaternius."""
    if DEFAULT_SOURCE_GLTF.is_file():
        return DEFAULT_SOURCE_GLTF
    if QUATERNIUS_DIR.is_dir():
        candidates = sorted(QUATERNIUS_DIR.glob("*.gltf"))
        if candidates:
            return candidates[0]
    raise FileNotFoundError(f"Missing Quaternius glTF source in {QUATERNIUS_DIR}")


def _quaternius_originals() -> list[Path]:
    """Return sorted file paths in assets/originals/quaternius for manifest provenance."""
    if not QUATERNIUS_DIR.is_dir():
        raise FileNotFoundError(f"Missing Quaternius originals folder: {QUATERNIUS_DIR}")
    files = sorted(path for path in QUATERNIUS_DIR.iterdir() if path.is_file())
    if not files:
        raise FileNotFoundError(f"No original files found in {QUATERNIUS_DIR}")
    return files


def _hex_to_linear_rgba(hex_color: str) -> tuple[float, float, float, float]:
    """Convert an sRGB #RRGGBB hex string to linear RGBA floats."""
    cleaned = hex_color.lstrip("#")
    if len(cleaned) != 6:
        raise ValueError(f"Expected #RRGGBB hex color, got: {hex_color!r}")
    srgb = [int(cleaned[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    linear = [
        channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4
        for channel in srgb
    ]
    return (linear[0], linear[1], linear[2], 1.0)


def _bone_shape_objects() -> set[bpy.types.Object]:
    """Collect custom bone shape helper objects created by Blender's glTF importer."""
    shapes: set[bpy.types.Object] = set()
    for obj in bpy.context.scene.objects:
        if obj.type == "ARMATURE" and obj.pose:
            for pbone in obj.pose.bones:
                if pbone.custom_shape is not None:
                    shapes.add(pbone.custom_shape)
    return shapes


def _is_not_exported(obj: bpy.types.Object, bone_shapes: set[bpy.types.Object]) -> bool:
    """Return True for glTF importer helper objects that are excluded from GLB export."""
    if obj in bone_shapes:
        return True
    collections = list(obj.users_collection)
    if collections and all(col.name == "glTF_not_exported" for col in collections):
        return True
    return False


def _character_meshes(bone_shapes: set[bpy.types.Object]) -> list[bpy.types.Object]:
    """Return exportable character mesh objects, excluding non-exported importer helpers."""
    candidates = [
        obj
        for obj in bpy.context.scene.objects
        if obj.type == "MESH" and not _is_not_exported(obj, bone_shapes)
    ]
    skinned = [obj for obj in candidates if obj.find_armature() is not None]
    result = skinned or candidates
    if not result:
        raise ValueError("Imported Quaternius glTF contains no exportable character meshes")
    return result


def _evaluated_mesh_bounds(objects: list[bpy.types.Object]) -> tuple[Vector, Vector]:
    """Compute exact world-space AABB across evaluated vertices of the given mesh objects."""
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    min_coords = [math.inf, math.inf, math.inf]
    max_coords = [-math.inf, -math.inf, -math.inf]
    has_verts = False

    for obj in objects:
        eval_obj = obj.evaluated_get(depsgraph)
        eval_mesh = eval_obj.to_mesh()
        try:
            world = eval_obj.matrix_world
            for vert in eval_mesh.vertices:
                pt = world @ vert.co
                has_verts = True
                for axis in range(3):
                    if pt[axis] < min_coords[axis]:
                        min_coords[axis] = pt[axis]
                    if pt[axis] > max_coords[axis]:
                        max_coords[axis] = pt[axis]
        finally:
            eval_obj.to_mesh_clear()

    if not has_verts:
        raise ValueError("Character meshes contain no vertices")
    return Vector(min_coords), Vector(max_coords)


def _normalize_character(
    root_name: str,
    char_meshes: list[bpy.types.Object],
    bone_shapes: set[bpy.types.Object],
) -> None:
    """Parent the imported hierarchy under one root, scale to 1.80 m, and ground feet at z=0."""
    top_level = [
        obj
        for obj in bpy.context.scene.objects
        if obj.parent is None and not _is_not_exported(obj, bone_shapes)
    ]
    root = bpy.data.objects.new(root_name, None)
    bpy.context.scene.collection.objects.link(root)
    for obj in top_level:
        obj.parent = root

    low, high = _evaluated_mesh_bounds(char_meshes)
    raw_height = high.z - low.z
    if raw_height < 1e-6:
        raise ValueError(f"Character has zero height: {raw_height}")
    scale_factor = TARGET_HEIGHT / raw_height
    root.scale = (scale_factor, scale_factor, scale_factor)

    low, high = _evaluated_mesh_bounds(char_meshes)
    root.location = (-(low.x + high.x) * 0.5, -(low.y + high.y) * 0.5, -low.z)

    low, high = _evaluated_mesh_bounds(char_meshes)
    final_height = high.z - low.z
    if abs(final_height - TARGET_HEIGHT) > 1e-3 or abs(low.z) > 1e-3:
        raise RuntimeError(
            f"Character normalization out of bounds: height={final_height:.4f}, min_z={low.z:.4f}"
        )


def _tint_material(material: bpy.types.Material, hex_color: str) -> None:
    """Apply a multiplicative linear RGB tint to a Principled BSDF material without losing textures."""
    factor = _hex_to_linear_rgba(hex_color)
    node_tree = material.node_tree
    shader = (
        next((node for node in node_tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
        if node_tree is not None
        else None
    )
    if shader is None:
        raise ValueError(f"Material has no Principled BSDF: {material.name}")

    color_input = shader.inputs["Base Color"]
    if color_input.is_linked:
        texture_socket = color_input.links[0].from_socket
        multiply = node_tree.nodes.new("ShaderNodeMix")
        multiply.data_type = "RGBA"
        multiply.blend_type = "MULTIPLY"
        multiply.inputs[0].default_value = 1.0
        left = next(sock for sock in multiply.inputs if sock.identifier == "A_Color")
        right = next(sock for sock in multiply.inputs if sock.identifier == "B_Color")
        result = next(sock for sock in multiply.outputs if sock.identifier == "Result_Color")
        right.default_value = factor
        node_tree.links.new(texture_socket, left)
        node_tree.links.new(result, color_input)
    else:
        color_input.default_value = factor
    material.diffuse_color = factor


def _polygon_dominant_bone(
    mesh: bpy.types.Mesh,
    poly: bpy.types.MeshPolygon,
    group_names: dict[int, str],
) -> str | None:
    """Return the bone vertex group name with the largest summed weight on a polygon."""
    weights: dict[str, float] = {}
    for vert_idx in poly.vertices:
        for group_elem in mesh.vertices[vert_idx].groups:
            name = group_names.get(group_elem.group)
            if name is not None:
                weights[name] = weights.get(name, 0.0) + group_elem.weight
    if not weights:
        return None
    return max(weights, key=weights.__getitem__)


# --- Real kit geometry -------------------------------------------------------------------------
# Each kit piece is an offset shell duplicated from the skinned body polygons it covers. Duplicated
# vertices keep their deform weights, so every shell is already skinned to the shared 65-joint rig.
# Pieces use flat PBR materials; the original skin texture is never tinted into clothing.

_SHIRT_BONES = frozenset({"spine_01", "spine_02", "spine_03", "clavicle_l", "clavicle_r", "upperarm_l", "upperarm_r"})
_TRIM_BONES = frozenset({"clavicle_l", "clavicle_r"})
_TROUSER_BONES = frozenset({"pelvis", "thigh_l", "thigh_r", "calf_l", "calf_r"})
_CALF_BONES = frozenset({"calf_l", "calf_r"})
_SHOE_BONES = frozenset({"foot_l", "foot_r", "ball_l", "ball_r", "ball_leaf_l", "ball_leaf_r"})
_HAND_BONES = frozenset(
    {"hand_l", "hand_r"}
    | {f"{f}_{n:02d}_{side}" for f in ("index", "middle", "ring", "pinky", "thumb") for n in (1, 2, 3) for side in ("l", "r")}
)


@dataclass(frozen=True)
class KitPiece:
    name: str
    bones: frozenset[str]
    offset: float  # metres, along vertex normals
    color: str
    roughness: float = 0.65
    only_above: float | None = None  # fraction of head height for the Head bone (helmet and cap)


def _kit_for(variant_id: str) -> list[KitPiece]:
    if variant_id == "batter":
        return [
            KitPiece("Batter_Shoes", _SHOE_BONES, 0.012, "#F4F7FA", 0.5),
            KitPiece("Batter_Trousers", _TROUSER_BONES, 0.010, "#F4F7FA", 0.85),
            KitPiece("Batter_Pads", _CALF_BONES, 0.032, "#E9EEF5", 0.55),
            KitPiece("Batter_KitWhite", _SHIRT_BONES, 0.009, "#F4F7FA", 0.85),
            KitPiece("Batter_Gloves", _HAND_BONES, 0.010, "#F4F7FA", 0.7),
            KitPiece("Batter_Helmet", frozenset({"Head"}), 0.022, "#0B1426", 0.35, only_above=0.40),
        ]
    if variant_id == "bowler":
        return [
            KitPiece("Bowler_Shoes", _SHOE_BONES, 0.012, "#F4F7FA", 0.5),
            KitPiece("Bowler_Trousers", _TROUSER_BONES, 0.010, "#101B33", 0.85),
            KitPiece("Bowler_KitWhite", _SHIRT_BONES, 0.009, "#D6A93F", 0.85),
        ]
    return [
        KitPiece("Fielder_Shoes", _SHOE_BONES, 0.012, "#F4F7FA", 0.5),
        KitPiece("Fielder_Trousers", _TROUSER_BONES, 0.010, "#101B33", 0.85),
        KitPiece("Fielder_TeamKit", _SHIRT_BONES, 0.009, "#1649B8", 0.85),
        KitPiece("Fielder_Cap", frozenset({"Head"}), 0.016, "#101B33", 0.8, only_above=0.55),
    ]


def _flat_material(name: str, hex_color: str, roughness: float) -> bpy.types.Material:
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    rgba = _hex_to_linear_rgba(hex_color)
    shader.inputs["Base Color"].default_value = rgba
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = 0.0
    material.diffuse_color = rgba
    return material


def _apply_variant_tints(
    variant: CharacterVariant,
    char_meshes: list[bpy.types.Object],
) -> None:
    """Build cricket kit shells from the skinned body and tint hair. Body skin texture stays untouched."""
    import bmesh

    body_obj = next((obj for obj in char_meshes if obj.name.lower() == "superhero_male"), None)
    if body_obj is None:
        body_obj = max(char_meshes, key=lambda obj: len(obj.data.polygons))
    mesh = body_obj.data
    if not mesh.materials or mesh.materials[0] is None:
        raise ValueError(f"Body mesh {body_obj.name} has no base material")

    group_names = {vg.index: vg.name for vg in body_obj.vertex_groups}
    bpy.context.view_layer.update()
    world = body_obj.matrix_world
    poly_bones = [_polygon_dominant_bone(mesh, poly, group_names) for poly in mesh.polygons]
    poly_zs = [(world @ poly.center).z for poly in mesh.polygons]
    head_zs = [z for bone, z in zip(poly_bones, poly_zs) if bone == "Head"]
    head_lo, head_hi = (min(head_zs), max(head_zs)) if head_zs else (0.0, 0.0)
    world_scale = max(world.to_scale()[0], 1e-6)

    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    faces = list(bm.faces)

    hidden_sources: list = []
    for piece in _kit_for(variant.asset_id):
        material = _flat_material(piece.name, piece.color, piece.roughness)
        mesh.materials.append(material)
        slot = len(mesh.materials) - 1
        selected = []
        for index, face in enumerate(faces):
            if poly_bones[index] not in piece.bones:
                continue
            if piece.only_above is not None and not (
                head_hi > head_lo and poly_zs[index] >= head_lo + piece.only_above * (head_hi - head_lo)
            ):
                continue
            selected.append(face)
        if not selected:
            raise ValueError(f"Kit piece {piece.name} matched no polygons")
        result = bmesh.ops.duplicate(bm, geom=selected)
        new_faces = [g for g in result["geom"] if isinstance(g, bmesh.types.BMFace)]
        new_verts = {v for f in new_faces for v in f.verts}
        # Source vertex normals drive the offset; duplicate vertices carry matching normals.
        for vert in new_verts:
            vert.co += vert.normal * (piece.offset / world_scale)
        for face in new_faces:
            face.material_index = slot
            face.smooth = True
        bm.normal_update()
        if piece.name.endswith(("Trousers", "Shoes")):
            hidden_sources.extend(selected)  # fully covered and bounded by other shells: not visible
    bmesh.ops.delete(bm, geom=hidden_sources, context="FACES")
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    hair_mat = bpy.data.materials.get("MI_Hair_1")
    if hair_mat is not None:
        _tint_material(hair_mat, variant.hair_hex)


def _cap_textures(limit: int = TEXTURE_LIMIT) -> None:
    """Downscale used images whose longest edge exceeds limit to keep GLB sizes compact."""
    for image in bpy.data.images:
        width, height = image.size
        longest = max(width, height)
        if not image.users or longest <= limit:
            continue
        target_w = max(1, round(width * limit / longest))
        target_h = max(1, round(height * limit / longest))
        image.scale(target_w, target_h)


def prepare_variant_scene(variant: CharacterVariant, source_gltf: Path) -> None:
    """Import Quaternius glTF into a fresh scene and apply normalization, tinting, and texture cap."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.scale_length = 1.0

    status = bpy.ops.import_scene.gltf(filepath=str(source_gltf))
    if status != {"FINISHED"}:
        raise RuntimeError(f"Failed to import Quaternius glTF {source_gltf}: {status}")

    bone_shapes = _bone_shape_objects()
    char_meshes = _character_meshes(bone_shapes)
    _normalize_character(variant.root_name, char_meshes, bone_shapes)
    _apply_variant_tints(variant, char_meshes)
    _cap_textures(TEXTURE_LIMIT)


def build_variant(
    variant: CharacterVariant,
    source_gltf: Path,
    originals: list[Path],
) -> Path:
    """Import Quaternius glTF, apply variant normalization/tinting, export GLB, and update manifest."""
    prepare_variant_scene(variant, source_gltf)

    output_path = PUBLIC_ASSETS_DIR / variant.filename
    exported = export_scene_glb(
        output_path,
        export_animations=True,
        export_apply=False,
    )

    upsert_manifest_entry(
        variant.asset_id,
        exported,
        category="character",
        author="Quaternius and CREASE project",
        license="CC0-1.0",
        source_url=QUATERNIUS_SOURCE_URL,
        format="GLB",
        modifications=variant.modifications,
        status="built by headless Blender harness, structurally verified",
        license_url=CC0_LICENSE_URL,
        license_path=CC0_LICENSE_PATH,
        attribution=QUATERNIUS_ATTRIBUTION,
        source_asset_id=QUATERNIUS_SOURCE_ASSET_ID,
        originals=originals,
    )
    return exported


def build() -> list[Path]:
    """Build batter.glb, bowler.glb, and fielder.glb from the CC0 Quaternius humanoid."""
    source_gltf = _find_source_gltf()
    originals = _quaternius_originals()
    return [build_variant(variant, source_gltf, originals) for variant in VARIANTS]


if __name__ == "__main__":
    build()
