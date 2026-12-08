"""Headless Blender step that adds cricket rig sockets and Root_Motion to character GLBs."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import bpy
from mathutils import Vector

try:
    from tools.cricket.characters import (
        CC0_LICENSE_PATH,
        CC0_LICENSE_URL,
        QUATERNIUS_ATTRIBUTION,
        QUATERNIUS_SOURCE_ASSET_ID,
        QUATERNIUS_SOURCE_URL,
        VARIANTS,
        CharacterVariant,
        _find_source_gltf,
        _quaternius_originals,
        prepare_variant_scene,
    )
    from tools.cricket.common import (
        PUBLIC_ASSETS_DIR,
        export_scene_glb,
        upsert_manifest_entry,
    )
except ImportError:
    from characters import (
        CC0_LICENSE_PATH,
        CC0_LICENSE_URL,
        QUATERNIUS_ATTRIBUTION,
        QUATERNIUS_SOURCE_ASSET_ID,
        QUATERNIUS_SOURCE_URL,
        VARIANTS,
        CharacterVariant,
        _find_source_gltf,
        _quaternius_originals,
        prepare_variant_scene,
    )
    from common import (
        PUBLIC_ASSETS_DIR,
        export_scene_glb,
        upsert_manifest_entry,
    )

from validate_assets import read_document

SOCKET_BAT_GRIP = "Socket_BatGrip"
SOCKET_BAT_GRIP_L = "Socket_BatGrip_L"
SOCKET_BALL = "Socket_Ball"
SOCKET_HELMET = "Socket_Helmet"
ROOT_MOTION = "Root_Motion"

REQUIRED_RIG_BONES: tuple[str, ...] = (
    SOCKET_BAT_GRIP,
    SOCKET_BAT_GRIP_L,
    SOCKET_BALL,
    SOCKET_HELMET,
    ROOT_MOTION,
)

_RIGHT_HAND_CANDIDATES: tuple[str, ...] = (
    "hand_r",
    "Hand_R",
    "hand.r",
    "Hand.R",
    "RightHand",
    "mixamorig:RightHand",
    "wrist_r",
    "Wrist_R",
)
_LEFT_HAND_CANDIDATES: tuple[str, ...] = (
    "hand_l",
    "Hand_L",
    "hand.l",
    "Hand.L",
    "LeftHand",
    "mixamorig:LeftHand",
    "wrist_l",
    "Wrist_L",
)
_HEAD_CANDIDATES: tuple[str, ...] = (
    "Head",
    "head",
    "head_01",
    "mixamorig:Head",
)
_EXCLUDED_FALLBACK_SUBSTRINGS: tuple[str, ...] = (
    "leaf",
    "_end",
    "thumb",
    "index",
    "middle",
    "ring",
    "pinky",
)


def find_character_armature() -> bpy.types.Object:
    """Locate the primary character Armature object in the active Blender scene."""
    armatures = [obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"]
    if not armatures:
        raise ValueError("Scene contains no Armature object")

    mesh_driven = [
        arm
        for arm in armatures
        if any(
            obj.type == "MESH" and obj.find_armature() == arm
            for obj in bpy.context.scene.objects
        )
    ]
    candidates = mesh_driven or armatures
    return max(candidates, key=lambda obj: len(obj.data.bones))


def _matches_side(bone_name_lower: str, side_suffix: str) -> bool:
    """Return True when a lower-cased bone name clearly belongs to the requested side."""
    side_word = "right" if side_suffix == "r" else "left"
    return (
        bone_name_lower.endswith(f"_{side_suffix}")
        or bone_name_lower.endswith(f".{side_suffix}")
        or f"_{side_suffix}_" in bone_name_lower
        or f".{side_suffix}." in bone_name_lower
        or side_word in bone_name_lower
    )


def _find_edit_bone(
    edit_bones: bpy.types.ArmatureEditBones,
    candidates: tuple[str, ...],
    fallback_tokens: tuple[str, ...],
    side_suffix: str | None = None,
) -> bpy.types.EditBone:
    """Resolve an existing edit bone by exact, case-insensitive, or token match."""
    for candidate in candidates:
        bone = edit_bones.get(candidate)
        if bone is not None:
            return bone

    by_lower = {bone.name.lower(): bone for bone in edit_bones}
    for candidate in candidates:
        bone = by_lower.get(candidate.lower())
        if bone is not None:
            return bone

    for bone in edit_bones:
        lower = bone.name.lower()
        if lower.startswith("socket_") or any(tok in lower for tok in _EXCLUDED_FALLBACK_SUBSTRINGS):
            continue
        if not any(token in lower for token in fallback_tokens):
            continue
        if side_suffix is not None and not _matches_side(lower, side_suffix):
            continue
        return bone

    raise KeyError(f"Unable to locate bone matching {candidates}")


def _hand_palm_anchor(
    hand_bone: bpy.types.EditBone,
    mat_world,
) -> tuple[Vector, Vector]:
    """Compute world-space palm center and outward hand axis from a hand edit bone."""
    wrist_world = mat_world @ hand_bone.head
    child_heads = [
        mat_world @ child.head
        for child in hand_bone.children
        if not child.name.startswith("Socket_")
    ]
    if child_heads:
        mean_child_world = sum(child_heads, Vector((0.0, 0.0, 0.0))) / len(child_heads)
        delta = mean_child_world - wrist_world
        palm_center = wrist_world.lerp(mean_child_world, 0.65)
    else:
        tail_world = mat_world @ hand_bone.tail
        delta = tail_world - wrist_world
        palm_center = wrist_world.lerp(tail_world, 0.5)

    axis = delta.normalized() if delta.length > 1e-5 else Vector((0.0, 0.0, -1.0))
    return palm_center, axis


def _upsert_edit_bone(
    edit_bones: bpy.types.ArmatureEditBones,
    name: str,
    head_local: Vector,
    tail_local: Vector,
    parent_name: str | None,
) -> bpy.types.EditBone:
    """Create or update a non-zero-length edit bone with explicit local coordinates and parent."""
    if (tail_local - head_local).length <= 1e-5:
        raise ValueError(f"Edit bone '{name}' must have non-zero length")

    bone = edit_bones.get(name) or edit_bones.new(name)
    bone.use_connect = False
    bone.parent = edit_bones[parent_name] if parent_name is not None else None
    bone.head = head_local.copy()
    bone.tail = tail_local.copy()
    bone.roll = 0.0
    bone.use_deform = True
    return bone


def add_cricket_sockets(armature_obj: bpy.types.Object) -> dict[str, Any]:
    """Add the four cricket socket bones and Root_Motion to an armature without renaming originals."""
    bpy.context.view_layer.update()
    mat_world = armature_obj.matrix_world.copy()
    inv_world = mat_world.inverted()

    if bpy.context.object is not None and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")

    armature_obj.hide_viewport = False
    armature_obj.hide_set(False)
    bpy.ops.object.select_all(action="DESELECT")
    armature_obj.select_set(True)
    bpy.context.view_layer.objects.active = armature_obj

    bpy.ops.object.mode_set(mode="EDIT")
    try:
        edit_bones = armature_obj.data.edit_bones
        original_bone_names = [
            bone.name for bone in edit_bones if bone.name not in REQUIRED_RIG_BONES
        ]
        original_top_level_names = [
            bone.name
            for bone in edit_bones
            if bone.parent is None and bone.name not in REQUIRED_RIG_BONES
        ]

        right_hand_name = _find_edit_bone(
            edit_bones,
            _RIGHT_HAND_CANDIDATES,
            ("hand", "wrist"),
            side_suffix="r",
        ).name
        left_hand_name = _find_edit_bone(
            edit_bones,
            _LEFT_HAND_CANDIDATES,
            ("hand", "wrist"),
            side_suffix="l",
        ).name
        head_name = _find_edit_bone(
            edit_bones,
            _HEAD_CANDIDATES,
            ("head",),
            side_suffix=None,
        ).name

        root_motion = _upsert_edit_bone(
            edit_bones,
            ROOT_MOTION,
            inv_world @ Vector((0.0, 0.0, 0.0)),
            inv_world @ Vector((0.0, 0.0, 0.15)),
            parent_name=None,
        )

        # Re-parent original top-level bones under Root_Motion while preserving exact rest transforms.
        for top_name in original_top_level_names:
            top_bone = edit_bones[top_name]
            saved_head = top_bone.head.copy()
            saved_tail = top_bone.tail.copy()
            saved_roll = top_bone.roll
            top_bone.use_connect = False
            top_bone.parent = root_motion
            top_bone.head = saved_head
            top_bone.tail = saved_tail
            top_bone.roll = saved_roll

        right_palm, right_axis = _hand_palm_anchor(edit_bones[right_hand_name], mat_world)
        _upsert_edit_bone(
            edit_bones,
            SOCKET_BAT_GRIP,
            inv_world @ right_palm,
            inv_world @ (right_palm + right_axis * 0.08),
            parent_name=right_hand_name,
        )

        left_palm, left_axis = _hand_palm_anchor(edit_bones[left_hand_name], mat_world)
        _upsert_edit_bone(
            edit_bones,
            SOCKET_BAT_GRIP_L,
            inv_world @ left_palm,
            inv_world @ (left_palm + left_axis * 0.08),
            parent_name=left_hand_name,
        )

        ball_head = right_palm + right_axis * 0.035
        _upsert_edit_bone(
            edit_bones,
            SOCKET_BALL,
            inv_world @ ball_head,
            inv_world @ (ball_head + right_axis * 0.06),
            parent_name=right_hand_name,
        )

        head_eb = edit_bones[head_name]
        head_dir = (mat_world @ head_eb.tail) - (mat_world @ head_eb.head)
        up_axis = (
            head_dir.normalized()
            if head_dir.length > 1e-5 and head_dir.normalized().z > 0.3
            else Vector((0.0, 0.0, 1.0))
        )
        helmet_head = (mat_world @ head_eb.head) + up_axis * 0.08
        _upsert_edit_bone(
            edit_bones,
            SOCKET_HELMET,
            inv_world @ helmet_head,
            inv_world @ (helmet_head + up_axis * 0.10),
            parent_name=head_name,
        )
    finally:
        if bpy.context.object is not None and bpy.context.object.mode != "OBJECT":
            bpy.ops.object.mode_set(mode="OBJECT")

    bones = armature_obj.data.bones
    missing_originals = [name for name in original_bone_names if name not in bones]
    if missing_originals:
        raise RuntimeError(f"Original bones missing after rig edit: {missing_originals}")

    expected_parents = {
        SOCKET_BAT_GRIP: right_hand_name,
        SOCKET_BAT_GRIP_L: left_hand_name,
        SOCKET_BALL: right_hand_name,
        SOCKET_HELMET: head_name,
        ROOT_MOTION: None,
    }
    for bone_name, expected_parent in expected_parents.items():
        if bone_name not in bones:
            raise RuntimeError(f"Added rig bone '{bone_name}' missing after leaving Edit Mode")
        actual_parent = bones[bone_name].parent.name if bones[bone_name].parent is not None else None
        if actual_parent != expected_parent:
            raise RuntimeError(
                f"Rig bone '{bone_name}' parent mismatch: expected {expected_parent!r}, got {actual_parent!r}"
            )

    return {
        "original_bone_count": len(original_bone_names),
        "total_bone_count": len(bones),
        "parents": expected_parents,
    }


def _verify_exported_glb(glb_path: Path, min_joints: int) -> None:
    """Confirm the exported GLB contains all five new node names and preserves joint count."""
    document, _ = read_document(glb_path)
    node_names = {
        node.get("name")
        for node in document.get("nodes", [])
        if isinstance(node, dict)
    }
    missing = [name for name in REQUIRED_RIG_BONES if name not in node_names]
    if missing:
        raise RuntimeError(f"{glb_path.name} missing required rig nodes: {missing}")

    skins = document.get("skins", [])
    if not skins:
        raise RuntimeError(f"{glb_path.name} has no skin after rig export")
    unique_joints = {
        joint_idx
        for skin in skins
        if isinstance(skin, dict)
        for joint_idx in skin.get("joints", [])
    }
    if len(unique_joints) < min_joints:
        raise RuntimeError(
            f"{glb_path.name} joint count decreased: {len(unique_joints)} < {min_joints}"
        )


def prepare_rigged_variant(
    variant: CharacterVariant,
    source_gltf: Path | None = None,
) -> dict[str, Any]:
    """Load a character variant scene and attach the cricket socket and Root_Motion bones."""
    resolved_source = source_gltf
    if resolved_source is None:
        try:
            resolved_source = _find_source_gltf()
        except FileNotFoundError:
            resolved_source = None

    if resolved_source is not None:
        prepare_variant_scene(variant, resolved_source)
    else:
        existing_glb = PUBLIC_ASSETS_DIR / variant.filename
        if not existing_glb.is_file():
            raise FileNotFoundError(
                f"Neither Quaternius glTF source nor {existing_glb} is available"
            )
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.scene.unit_settings.system = "METRIC"
        bpy.context.scene.unit_settings.scale_length = 1.0
        status = bpy.ops.import_scene.gltf(filepath=str(existing_glb))
        if status != {"FINISHED"}:
            raise RuntimeError(f"Failed to import {existing_glb}: {status}")

    armature_obj = find_character_armature()
    return add_cricket_sockets(armature_obj)


def build_variant_rig(
    variant: CharacterVariant,
    source_gltf: Path | None,
    originals: list[Path] | None,
) -> Path:
    """Build and export one rigged character GLB variant and update its manifest entry."""
    summary = prepare_rigged_variant(variant, source_gltf)
    output_path = PUBLIC_ASSETS_DIR / variant.filename
    exported = export_scene_glb(
        output_path,
        export_animations=True,
        export_apply=False,
    )
    _verify_exported_glb(exported, summary["original_bone_count"])

    upsert_kwargs: dict[str, Any] = {
        "category": "character",
        "author": "Quaternius and CREASE project",
        "license": "CC0-1.0",
        "source_url": QUATERNIUS_SOURCE_URL,
        "format": "GLB",
        "modifications": (
            f"{variant.modifications}; added cricket rig sockets "
            "(Socket_BatGrip, Socket_BatGrip_L, Socket_Ball, Socket_Helmet) and Root_Motion bone"
        ),
        "status": "built by headless Blender harness, structurally verified",
        "license_url": CC0_LICENSE_URL,
        "license_path": CC0_LICENSE_PATH,
        "attribution": QUATERNIUS_ATTRIBUTION,
        "source_asset_id": QUATERNIUS_SOURCE_ASSET_ID,
    }
    if originals is not None:
        upsert_kwargs["originals"] = originals
    upsert_manifest_entry(variant.asset_id, exported, **upsert_kwargs)
    return exported


def build() -> list[Path]:
    """Attach cricket sockets and Root_Motion to batter.glb, bowler.glb, and fielder.glb."""
    try:
        source_gltf: Path | None = _find_source_gltf()
    except FileNotFoundError:
        source_gltf = None

    try:
        originals: list[Path] | None = _quaternius_originals()
    except FileNotFoundError:
        originals = None

    return [build_variant_rig(variant, source_gltf, originals) for variant in VARIANTS]


if __name__ == "__main__":
    build()
