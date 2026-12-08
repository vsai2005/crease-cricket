"""Headless Blender step that authors 30 fps cricket animation clips on the rigged characters."""

from __future__ import annotations

import json
import math
import struct
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import bpy
from mathutils import Euler, Quaternion, Vector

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
    )
    from tools.cricket.common import (
        ASSETS_DIR,
        PUBLIC_ASSETS_DIR,
        export_scene_glb,
        upsert_manifest_entry,
    )
    from tools.cricket.rig import (
        ROOT_MOTION,
        _verify_exported_glb,
        find_character_armature,
        prepare_rigged_variant,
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
    )
    from common import (
        ASSETS_DIR,
        PUBLIC_ASSETS_DIR,
        export_scene_glb,
        upsert_manifest_entry,
    )
    from rig import (
        ROOT_MOTION,
        _verify_exported_glb,
        find_character_armature,
        prepare_rigged_variant,
    )

from validate_assets import read_document

FPS = 30
MIN_CLIP_DURATION_S = 0.3
MAX_CLIP_DURATION_S = 3.0
REPORT_PATH = ASSETS_DIR / "processing" / "animation-report.json"

SHOT_CLIP_TO_SHOT: dict[str, str] = {
    "Shot_Straight": "straight",
    "Shot_Cover": "cover",
    "Shot_Pull": "pull",
    "Shot_Sweep": "sweep",
    "Shot_Defend": "defend",
    "Shot_Loft": "loft",
}

_EXCLUDED_BONE_SUBSTRINGS: tuple[str, ...] = (
    "socket_",
    "leaf",
    "_end",
    "thumb",
    "index",
    "middle",
    "ring",
    "pinky",
)

_BONE_SPECS: dict[str, tuple[tuple[str, ...], tuple[str, ...], str | None, bool]] = {
    "root_motion": ((ROOT_MOTION,), ("root_motion",), None, True),
    "pelvis": (("pelvis", "Pelvis", "Hips", "hips", "mixamorig:Hips"), ("pelvis", "hips"), None, True),
    "spine_01": (("spine_01", "Spine_01", "Spine", "spine", "mixamorig:Spine"), ("spine",), None, True),
    "spine_02": (("spine_02", "Spine_02", "Spine1", "spine1", "Chest", "mixamorig:Spine1"), ("spine1", "chest"), None, False),
    "spine_03": (("spine_03", "Spine_03", "Spine2", "spine2", "UpperChest", "mixamorig:Spine2"), ("spine2", "upperchest"), None, False),
    "neck": (("neck_01", "Neck_01", "Neck", "neck", "mixamorig:Neck"), ("neck",), None, False),
    "head": (("Head", "head", "head_01", "mixamorig:Head"), ("head",), None, True),
    "clavicle_l": (("clavicle_l", "Clavicle_L", "shoulder_l", "LeftShoulder", "mixamorig:LeftShoulder"), ("clavicle", "shoulder"), "l", False),
    "clavicle_r": (("clavicle_r", "Clavicle_R", "shoulder_r", "RightShoulder", "mixamorig:RightShoulder"), ("clavicle", "shoulder"), "r", False),
    "upperarm_l": (("upperarm_l", "UpperArm_L", "upper_arm_l", "LeftArm", "mixamorig:LeftArm"), ("upperarm", "upper_arm"), "l", True),
    "upperarm_r": (("upperarm_r", "UpperArm_R", "upper_arm_r", "RightArm", "mixamorig:RightArm"), ("upperarm", "upper_arm"), "r", True),
    "lowerarm_l": (("lowerarm_l", "LowerArm_L", "forearm_l", "LeftForeArm", "mixamorig:LeftForeArm"), ("lowerarm", "forearm"), "l", True),
    "lowerarm_r": (("lowerarm_r", "LowerArm_R", "forearm_r", "RightForeArm", "mixamorig:RightForeArm"), ("lowerarm", "forearm"), "r", True),
    "hand_l": (("hand_l", "Hand_L", "hand.l", "Hand.L", "LeftHand", "mixamorig:LeftHand", "wrist_l", "Wrist_L"), ("hand", "wrist"), "l", True),
    "hand_r": (("hand_r", "Hand_R", "hand.r", "Hand.R", "RightHand", "mixamorig:RightHand", "wrist_r", "Wrist_R"), ("hand", "wrist"), "r", True),
    "thigh_l": (("thigh_l", "Thigh_L", "thigh.l", "LeftUpLeg", "mixamorig:LeftUpLeg"), ("thigh", "upleg"), "l", True),
    "thigh_r": (("thigh_r", "Thigh_R", "thigh.r", "RightUpLeg", "mixamorig:RightUpLeg"), ("thigh", "upleg"), "r", True),
    "calf_l": (("calf_l", "Calf_L", "shin_l", "LeftLeg", "mixamorig:LeftLeg"), ("calf", "shin"), "l", True),
    "calf_r": (("calf_r", "Calf_R", "shin_r", "RightLeg", "mixamorig:RightLeg"), ("calf", "shin"), "r", True),
    "foot_l": (("foot_l", "Foot_L", "LeftFoot", "mixamorig:LeftFoot"), ("foot",), "l", False),
    "foot_r": (("foot_r", "Foot_R", "RightFoot", "mixamorig:RightFoot"), ("foot",), "r", False),
}


@dataclass(frozen=True)
class KeyframeSpec:
    """Explicit pose keyframe with Euler bone rotations in degrees and optional root metre offset."""

    frame: int
    rotations: dict[str, tuple[float, float, float]]
    root_offset: tuple[float, float, float] = (0.0, 0.0, 0.0)


@dataclass(frozen=True)
class ClipSpec:
    """Definition of one character animation clip at 30 fps."""

    name: str
    end_frame: int
    keyframes: tuple[KeyframeSpec, ...]
    marker_name: str | None = None
    marker_frame: int | None = None
    contact_frame_range: tuple[int, int] | None = None


_BATTER_STANCE_BASE: dict[str, tuple[float, float, float]] = {
    "pelvis": (8.0, -30.0, 0.0),
    "spine_01": (14.0, 6.0, 0.0),
    "spine_02": (10.0, 8.0, 0.0),
    "spine_03": (4.0, 6.0, 0.0),
    "neck": (-8.0, 12.0, 0.0),
    "head": (-10.0, 16.0, 0.0),
    "clavicle_l": (0.0, 6.0, -4.0),
    "clavicle_r": (0.0, -6.0, 4.0),
    "upperarm_l": (-32.0, 18.0, 14.0),
    "lowerarm_l": (-56.0, -14.0, 0.0),
    "hand_l": (12.0, 18.0, -10.0),
    "upperarm_r": (-36.0, -20.0, -16.0),
    "lowerarm_r": (-62.0, 16.0, 0.0),
    "hand_r": (-14.0, -22.0, 8.0),
    "thigh_l": (-18.0, 4.0, 6.0),
    "calf_l": (26.0, 0.0, 0.0),
    "foot_l": (-8.0, 0.0, 0.0),
    "thigh_r": (-18.0, -4.0, -6.0),
    "calf_r": (26.0, 0.0, 0.0),
    "foot_r": (-8.0, 0.0, 0.0),
}

_BATTER_BACKLIFT: dict[str, tuple[float, float, float]] = {
    "pelvis": (10.0, -34.0, 0.0),
    "spine_01": (16.0, -10.0, -4.0),
    "spine_02": (12.0, -12.0, -4.0),
    "spine_03": (6.0, -8.0, 0.0),
    "neck": (-10.0, 18.0, 0.0),
    "head": (-12.0, 24.0, 0.0),
    "clavicle_l": (-6.0, 8.0, -8.0),
    "clavicle_r": (6.0, -10.0, 10.0),
    "upperarm_l": (-58.0, 24.0, 22.0),
    "lowerarm_l": (-82.0, -18.0, 0.0),
    "hand_l": (20.0, 22.0, -14.0),
    "upperarm_r": (-74.0, -32.0, -26.0),
    "lowerarm_r": (-88.0, 20.0, 0.0),
    "hand_r": (-26.0, -28.0, 14.0),
    "thigh_l": (-22.0, 6.0, 8.0),
    "calf_l": (32.0, 0.0, 0.0),
    "foot_l": (-10.0, 0.0, 0.0),
    "thigh_r": (-18.0, -6.0, -6.0),
    "calf_r": (26.0, 0.0, 0.0),
    "foot_r": (-8.0, 0.0, 0.0),
}


def _pose(
    base: dict[str, tuple[float, float, float]],
    **overrides: tuple[float, float, float],
) -> dict[str, tuple[float, float, float]]:
    merged = dict(base)
    merged.update(overrides)
    return merged


BATTER_CLIPS: tuple[ClipSpec, ...] = (
    ClipSpec(
        name="Idle_Stance",
        end_frame=60,
        keyframes=(
            KeyframeSpec(0, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
            KeyframeSpec(
                20,
                _pose(
                    _BATTER_STANCE_BASE,
                    spine_01=(16.0, 8.0, 0.0),
                    upperarm_l=(-36.0, 20.0, 15.0),
                    lowerarm_l=(-62.0, -16.0, 0.0),
                    upperarm_r=(-40.0, -22.0, -18.0),
                    lowerarm_r=(-68.0, 18.0, 0.0),
                ),
                (0.0, 0.0, -0.05),
            ),
            KeyframeSpec(
                40,
                _pose(
                    _BATTER_STANCE_BASE,
                    spine_01=(13.0, 4.0, 0.0),
                    head=(-9.0, 14.0, 0.0),
                    upperarm_l=(-30.0, 16.0, 13.0),
                    lowerarm_l=(-52.0, -12.0, 0.0),
                    upperarm_r=(-34.0, -18.0, -15.0),
                    lowerarm_r=(-58.0, 14.0, 0.0),
                ),
                (0.0, 0.0, -0.03),
            ),
            KeyframeSpec(60, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
        ),
    ),
    ClipSpec(
        name="Shot_Straight",
        end_frame=36,
        marker_name="Bat_Contact",
        marker_frame=15,
        contact_frame_range=(14, 16),
        keyframes=(
            KeyframeSpec(0, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
            KeyframeSpec(6, _pose(_BATTER_BACKLIFT), (0.0, 0.02, -0.05)),
            KeyframeSpec(
                12,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(12.0, -10.0, 0.0),
                    spine_01=(22.0, 10.0, 0.0),
                    spine_02=(14.0, 12.0, 0.0),
                    upperarm_l=(-48.0, 10.0, 8.0),
                    lowerarm_l=(-40.0, -10.0, 0.0),
                    upperarm_r=(-52.0, -12.0, -10.0),
                    lowerarm_r=(-44.0, 12.0, 0.0),
                    thigh_l=(-36.0, 4.0, 6.0),
                    calf_l=(44.0, 0.0, 0.0),
                    thigh_r=(14.0, -4.0, -4.0),
                    calf_r=(16.0, 0.0, 0.0),
                ),
                (0.0, -0.14, -0.08),
            ),
            KeyframeSpec(
                15,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(14.0, 8.0, 0.0),
                    spine_01=(24.0, 18.0, 4.0),
                    spine_02=(16.0, 16.0, 4.0),
                    head=(-14.0, -6.0, 0.0),
                    upperarm_l=(-64.0, 4.0, 6.0),
                    lowerarm_l=(-18.0, -6.0, 0.0),
                    hand_l=(8.0, 10.0, -4.0),
                    upperarm_r=(-58.0, -6.0, -6.0),
                    lowerarm_r=(-22.0, 6.0, 0.0),
                    hand_r=(-8.0, -10.0, 4.0),
                    thigh_l=(-42.0, 2.0, 4.0),
                    calf_l=(50.0, 0.0, 0.0),
                    thigh_r=(18.0, -4.0, -4.0),
                    calf_r=(14.0, 0.0, 0.0),
                ),
                (0.0, -0.22, -0.10),
            ),
            KeyframeSpec(
                26,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(10.0, 22.0, 0.0),
                    spine_01=(10.0, 24.0, 6.0),
                    spine_02=(6.0, 22.0, 6.0),
                    head=(-6.0, -14.0, 0.0),
                    upperarm_l=(-118.0, -12.0, 10.0),
                    lowerarm_l=(-24.0, 0.0, 0.0),
                    upperarm_r=(-112.0, 14.0, -12.0),
                    lowerarm_r=(-28.0, 0.0, 0.0),
                    thigh_l=(-34.0, 2.0, 4.0),
                    calf_l=(40.0, 0.0, 0.0),
                    thigh_r=(16.0, -4.0, -4.0),
                    calf_r=(18.0, 0.0, 0.0),
                ),
                (0.0, -0.20, -0.06),
            ),
            KeyframeSpec(36, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
        ),
    ),
    ClipSpec(
        name="Shot_Cover",
        end_frame=36,
        marker_name="Bat_Contact",
        marker_frame=15,
        contact_frame_range=(14, 16),
        keyframes=(
            KeyframeSpec(0, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
            KeyframeSpec(6, _pose(_BATTER_BACKLIFT), (0.0, 0.02, -0.05)),
            KeyframeSpec(
                12,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(12.0, 6.0, -6.0),
                    spine_01=(20.0, 22.0, -8.0),
                    spine_02=(14.0, 18.0, -6.0),
                    upperarm_l=(-52.0, 28.0, 18.0),
                    lowerarm_l=(-36.0, -10.0, 0.0),
                    upperarm_r=(-46.0, -18.0, -12.0),
                    lowerarm_r=(-40.0, 12.0, 0.0),
                    thigh_l=(-38.0, 14.0, 14.0),
                    calf_l=(46.0, 0.0, 0.0),
                    thigh_r=(14.0, -8.0, -6.0),
                    calf_r=(16.0, 0.0, 0.0),
                ),
                (0.12, -0.14, -0.09),
            ),
            KeyframeSpec(
                15,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(14.0, 24.0, -8.0),
                    spine_01=(22.0, 32.0, -10.0),
                    spine_02=(14.0, 28.0, -8.0),
                    head=(-12.0, -18.0, 0.0),
                    upperarm_l=(-68.0, 28.0, 16.0),
                    lowerarm_l=(-16.0, -8.0, 0.0),
                    hand_l=(10.0, 18.0, -8.0),
                    upperarm_r=(-60.0, 12.0, -10.0),
                    lowerarm_r=(-20.0, 8.0, 0.0),
                    hand_r=(-10.0, -14.0, 6.0),
                    thigh_l=(-44.0, 16.0, 16.0),
                    calf_l=(52.0, 0.0, 0.0),
                    thigh_r=(18.0, -10.0, -6.0),
                    calf_r=(16.0, 0.0, 0.0),
                ),
                (0.20, -0.20, -0.11),
            ),
            KeyframeSpec(
                26,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(10.0, 42.0, -6.0),
                    spine_01=(10.0, 38.0, -6.0),
                    spine_02=(6.0, 34.0, -6.0),
                    head=(-6.0, -26.0, 0.0),
                    upperarm_l=(-122.0, 32.0, 20.0),
                    lowerarm_l=(-26.0, 0.0, 0.0),
                    upperarm_r=(-116.0, 24.0, -14.0),
                    lowerarm_r=(-30.0, 0.0, 0.0),
                    thigh_l=(-34.0, 12.0, 12.0),
                    calf_l=(40.0, 0.0, 0.0),
                    thigh_r=(16.0, -8.0, -6.0),
                    calf_r=(18.0, 0.0, 0.0),
                ),
                (0.18, -0.18, -0.07),
            ),
            KeyframeSpec(36, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
        ),
    ),
    ClipSpec(
        name="Shot_Pull",
        end_frame=33,
        marker_name="Bat_Contact",
        marker_frame=14,
        contact_frame_range=(13, 15),
        keyframes=(
            KeyframeSpec(0, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
            KeyframeSpec(
                6,
                _pose(
                    _BATTER_BACKLIFT,
                    pelvis=(8.0, -48.0, 6.0),
                    spine_01=(10.0, -24.0, 6.0),
                    upperarm_l=(-64.0, 30.0, 32.0),
                    upperarm_r=(-84.0, -42.0, -34.0),
                    thigh_l=(-12.0, 4.0, 8.0),
                    thigh_r=(-28.0, -8.0, -10.0),
                    calf_r=(38.0, 0.0, 0.0),
                ),
                (-0.08, 0.14, -0.06),
            ),
            KeyframeSpec(
                11,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(10.0, -56.0, 6.0),
                    spine_01=(8.0, -36.0, 10.0),
                    spine_02=(6.0, -28.0, 8.0),
                    head=(-6.0, 32.0, 0.0),
                    upperarm_l=(-72.0, -24.0, 46.0),
                    lowerarm_l=(-48.0, -20.0, 0.0),
                    upperarm_r=(-78.0, -38.0, -42.0),
                    lowerarm_r=(-52.0, 18.0, 0.0),
                    thigh_l=(-14.0, 8.0, 10.0),
                    calf_l=(20.0, 0.0, 0.0),
                    thigh_r=(-30.0, -10.0, -10.0),
                    calf_r=(42.0, 0.0, 0.0),
                ),
                (-0.14, 0.18, -0.07),
            ),
            KeyframeSpec(
                14,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(12.0, -68.0, 8.0),
                    spine_01=(6.0, -44.0, 12.0),
                    spine_02=(4.0, -36.0, 10.0),
                    head=(-6.0, 40.0, 0.0),
                    upperarm_l=(-78.0, -52.0, 56.0),
                    lowerarm_l=(-26.0, -18.0, 0.0),
                    hand_l=(12.0, -20.0, -14.0),
                    upperarm_r=(-74.0, -48.0, -46.0),
                    lowerarm_r=(-30.0, 18.0, 0.0),
                    hand_r=(-12.0, 18.0, 14.0),
                    thigh_l=(-16.0, 10.0, 10.0),
                    calf_l=(22.0, 0.0, 0.0),
                    thigh_r=(-32.0, -12.0, -10.0),
                    calf_r=(44.0, 0.0, 0.0),
                ),
                (-0.18, 0.16, -0.05),
            ),
            KeyframeSpec(
                24,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(10.0, -82.0, 6.0),
                    spine_01=(6.0, -52.0, 10.0),
                    spine_02=(4.0, -42.0, 8.0),
                    head=(-4.0, 44.0, 0.0),
                    upperarm_l=(-84.0, -78.0, 48.0),
                    lowerarm_l=(-56.0, -16.0, 0.0),
                    upperarm_r=(-80.0, -62.0, -38.0),
                    lowerarm_r=(-58.0, 16.0, 0.0),
                    thigh_l=(-16.0, 8.0, 8.0),
                    calf_l=(24.0, 0.0, 0.0),
                    thigh_r=(-26.0, -10.0, -8.0),
                    calf_r=(36.0, 0.0, 0.0),
                ),
                (-0.14, 0.12, -0.04),
            ),
            KeyframeSpec(33, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
        ),
    ),
    ClipSpec(
        name="Shot_Sweep",
        end_frame=39,
        marker_name="Bat_Contact",
        marker_frame=16,
        contact_frame_range=(15, 17),
        keyframes=(
            KeyframeSpec(0, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
            KeyframeSpec(7, _pose(_BATTER_BACKLIFT), (0.0, -0.04, -0.08)),
            KeyframeSpec(
                13,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(18.0, -40.0, 8.0),
                    spine_01=(28.0, -24.0, 10.0),
                    spine_02=(20.0, -22.0, 8.0),
                    head=(-14.0, 26.0, 0.0),
                    upperarm_l=(-54.0, -18.0, 42.0),
                    lowerarm_l=(-46.0, -18.0, 0.0),
                    upperarm_r=(-60.0, -34.0, -38.0),
                    lowerarm_r=(-50.0, 18.0, 0.0),
                    thigh_l=(-64.0, 12.0, 14.0),
                    calf_l=(86.0, 0.0, 0.0),
                    thigh_r=(18.0, -8.0, -10.0),
                    calf_r=(94.0, 0.0, 0.0),
                ),
                (-0.08, -0.12, -0.18),
            ),
            KeyframeSpec(
                16,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(20.0, -58.0, 10.0),
                    spine_01=(30.0, -38.0, 12.0),
                    spine_02=(22.0, -32.0, 10.0),
                    head=(-16.0, 34.0, 0.0),
                    upperarm_l=(-62.0, -48.0, 52.0),
                    lowerarm_l=(-22.0, -16.0, 0.0),
                    hand_l=(10.0, -24.0, -14.0),
                    upperarm_r=(-58.0, -44.0, -44.0),
                    lowerarm_r=(-26.0, 16.0, 0.0),
                    hand_r=(-10.0, 20.0, 14.0),
                    thigh_l=(-68.0, 14.0, 16.0),
                    calf_l=(92.0, 0.0, 0.0),
                    thigh_r=(22.0, -10.0, -10.0),
                    calf_r=(100.0, 0.0, 0.0),
                ),
                (-0.14, -0.18, -0.20),
            ),
            KeyframeSpec(
                28,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(16.0, -76.0, 8.0),
                    spine_01=(22.0, -48.0, 10.0),
                    spine_02=(14.0, -40.0, 8.0),
                    head=(-12.0, 38.0, 0.0),
                    upperarm_l=(-70.0, -74.0, 48.0),
                    lowerarm_l=(-44.0, -14.0, 0.0),
                    upperarm_r=(-66.0, -58.0, -36.0),
                    lowerarm_r=(-48.0, 14.0, 0.0),
                    thigh_l=(-56.0, 10.0, 12.0),
                    calf_l=(76.0, 0.0, 0.0),
                    thigh_r=(16.0, -8.0, -8.0),
                    calf_r=(78.0, 0.0, 0.0),
                ),
                (-0.10, -0.12, -0.15),
            ),
            KeyframeSpec(39, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
        ),
    ),
    ClipSpec(
        name="Shot_Defend",
        end_frame=30,
        marker_name="Bat_Contact",
        marker_frame=13,
        contact_frame_range=(12, 14),
        keyframes=(
            KeyframeSpec(0, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
            KeyframeSpec(
                5,
                _pose(
                    _BATTER_STANCE_BASE,
                    spine_01=(16.0, -2.0, 0.0),
                    upperarm_l=(-46.0, 18.0, 16.0),
                    lowerarm_l=(-70.0, -14.0, 0.0),
                    upperarm_r=(-52.0, -22.0, -18.0),
                    lowerarm_r=(-74.0, 16.0, 0.0),
                    thigh_l=(-24.0, 4.0, 6.0),
                    calf_l=(32.0, 0.0, 0.0),
                ),
                (0.0, -0.04, -0.05),
            ),
            KeyframeSpec(
                10,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(14.0, -12.0, 0.0),
                    spine_01=(24.0, 4.0, 0.0),
                    spine_02=(18.0, 6.0, 0.0),
                    head=(-16.0, 4.0, 0.0),
                    upperarm_l=(-48.0, 10.0, 8.0),
                    lowerarm_l=(-42.0, -8.0, 0.0),
                    upperarm_r=(-50.0, -12.0, -10.0),
                    lowerarm_r=(-46.0, 10.0, 0.0),
                    thigh_l=(-38.0, 4.0, 6.0),
                    calf_l=(48.0, 0.0, 0.0),
                    thigh_r=(14.0, -4.0, -4.0),
                    calf_r=(18.0, 0.0, 0.0),
                ),
                (0.0, -0.14, -0.10),
            ),
            KeyframeSpec(
                13,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(16.0, -6.0, 0.0),
                    spine_01=(26.0, 8.0, 0.0),
                    spine_02=(20.0, 10.0, 0.0),
                    head=(-18.0, 0.0, 0.0),
                    upperarm_l=(-54.0, 6.0, 6.0),
                    lowerarm_l=(-30.0, -6.0, 0.0),
                    hand_l=(14.0, 10.0, -6.0),
                    upperarm_r=(-52.0, -8.0, -8.0),
                    lowerarm_r=(-34.0, 8.0, 0.0),
                    hand_r=(-14.0, -12.0, 6.0),
                    thigh_l=(-42.0, 4.0, 6.0),
                    calf_l=(54.0, 0.0, 0.0),
                    thigh_r=(16.0, -4.0, -4.0),
                    calf_r=(16.0, 0.0, 0.0),
                ),
                (0.0, -0.18, -0.12),
            ),
            KeyframeSpec(
                21,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(14.0, -8.0, 0.0),
                    spine_01=(22.0, 6.0, 0.0),
                    spine_02=(16.0, 8.0, 0.0),
                    head=(-14.0, 4.0, 0.0),
                    upperarm_l=(-46.0, 10.0, 8.0),
                    lowerarm_l=(-40.0, -8.0, 0.0),
                    upperarm_r=(-46.0, -12.0, -10.0),
                    lowerarm_r=(-44.0, 10.0, 0.0),
                    thigh_l=(-34.0, 4.0, 6.0),
                    calf_l=(44.0, 0.0, 0.0),
                ),
                (0.0, -0.12, -0.09),
            ),
            KeyframeSpec(30, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
        ),
    ),
    ClipSpec(
        name="Shot_Loft",
        end_frame=42,
        marker_name="Bat_Contact",
        marker_frame=18,
        contact_frame_range=(17, 19),
        keyframes=(
            KeyframeSpec(0, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
            KeyframeSpec(
                7,
                _pose(
                    _BATTER_BACKLIFT,
                    spine_01=(18.0, -16.0, -6.0),
                    spine_02=(14.0, -16.0, -6.0),
                    upperarm_l=(-64.0, 26.0, 24.0),
                    upperarm_r=(-82.0, -36.0, -28.0),
                ),
                (0.0, 0.04, -0.07),
            ),
            KeyframeSpec(
                14,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(10.0, 4.0, 0.0),
                    spine_01=(14.0, 14.0, 4.0),
                    spine_02=(8.0, 14.0, 4.0),
                    upperarm_l=(-56.0, 12.0, 10.0),
                    lowerarm_l=(-32.0, -8.0, 0.0),
                    upperarm_r=(-60.0, -14.0, -12.0),
                    lowerarm_r=(-36.0, 10.0, 0.0),
                    thigh_l=(-36.0, 4.0, 6.0),
                    calf_l=(44.0, 0.0, 0.0),
                    thigh_r=(14.0, -4.0, -4.0),
                    calf_r=(16.0, 0.0, 0.0),
                ),
                (0.0, -0.16, -0.08),
            ),
            KeyframeSpec(
                18,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(8.0, 18.0, 4.0),
                    spine_01=(4.0, 24.0, 8.0),
                    spine_02=(-4.0, 22.0, 8.0),
                    head=(-4.0, -14.0, 0.0),
                    upperarm_l=(-88.0, 4.0, 8.0),
                    lowerarm_l=(-14.0, -4.0, 0.0),
                    hand_l=(6.0, 8.0, -4.0),
                    upperarm_r=(-84.0, -6.0, -8.0),
                    lowerarm_r=(-18.0, 6.0, 0.0),
                    hand_r=(-6.0, -8.0, 4.0),
                    thigh_l=(-38.0, 4.0, 4.0),
                    calf_l=(44.0, 0.0, 0.0),
                    thigh_r=(18.0, -4.0, -4.0),
                    calf_r=(14.0, 0.0, 0.0),
                ),
                (0.0, -0.24, -0.06),
            ),
            KeyframeSpec(
                31,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(6.0, 36.0, 4.0),
                    spine_01=(-8.0, 34.0, 10.0),
                    spine_02=(-12.0, 30.0, 10.0),
                    head=(6.0, -24.0, 0.0),
                    upperarm_l=(-146.0, -16.0, 14.0),
                    lowerarm_l=(-34.0, 0.0, 0.0),
                    upperarm_r=(-142.0, 18.0, -16.0),
                    lowerarm_r=(-38.0, 0.0, 0.0),
                    thigh_l=(-28.0, 4.0, 4.0),
                    calf_l=(32.0, 0.0, 0.0),
                    thigh_r=(16.0, -4.0, -4.0),
                    calf_r=(18.0, 0.0, 0.0),
                ),
                (0.0, -0.22, -0.02),
            ),
            KeyframeSpec(42, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
        ),
    ),
    ClipSpec(
        name="Celebrate",
        end_frame=60,
        keyframes=(
            KeyframeSpec(0, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
            KeyframeSpec(
                8,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(10.0, 0.0, 0.0),
                    spine_01=(12.0, 0.0, 0.0),
                    thigh_l=(-30.0, 4.0, 8.0),
                    calf_l=(42.0, 0.0, 0.0),
                    thigh_r=(-30.0, -4.0, -8.0),
                    calf_r=(42.0, 0.0, 0.0),
                ),
                (0.0, 0.0, -0.10),
            ),
            KeyframeSpec(
                20,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(-4.0, 0.0, 0.0),
                    spine_01=(-8.0, 0.0, 0.0),
                    spine_02=(-6.0, 0.0, 0.0),
                    head=(10.0, 0.0, 0.0),
                    upperarm_l=(-148.0, 12.0, 26.0),
                    lowerarm_l=(-22.0, 0.0, 0.0),
                    upperarm_r=(-156.0, -12.0, -24.0),
                    lowerarm_r=(-18.0, 0.0, 0.0),
                    thigh_l=(-10.0, 0.0, 6.0),
                    calf_l=(18.0, 0.0, 0.0),
                    thigh_r=(-10.0, 0.0, -6.0),
                    calf_r=(18.0, 0.0, 0.0),
                ),
                (0.0, 0.0, 0.10),
            ),
            KeyframeSpec(
                36,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(0.0, 8.0, 0.0),
                    spine_01=(-6.0, 6.0, 4.0),
                    spine_02=(-4.0, 4.0, 4.0),
                    head=(8.0, -6.0, 0.0),
                    upperarm_l=(-136.0, 16.0, 32.0),
                    lowerarm_l=(-36.0, 0.0, 0.0),
                    upperarm_r=(-162.0, -8.0, -18.0),
                    lowerarm_r=(-14.0, 0.0, 0.0),
                    thigh_l=(-14.0, 0.0, 6.0),
                    calf_l=(20.0, 0.0, 0.0),
                    thigh_r=(-14.0, 0.0, -6.0),
                    calf_r=(20.0, 0.0, 0.0),
                ),
                (0.0, 0.0, 0.0),
            ),
            KeyframeSpec(
                48,
                _pose(
                    _BATTER_STANCE_BASE,
                    pelvis=(6.0, -12.0, 0.0),
                    spine_01=(6.0, 4.0, 0.0),
                    upperarm_l=(-84.0, 14.0, 18.0),
                    lowerarm_l=(-48.0, -10.0, 0.0),
                    upperarm_r=(-92.0, -16.0, -18.0),
                    lowerarm_r=(-52.0, 12.0, 0.0),
                ),
                (0.0, 0.0, -0.04),
            ),
            KeyframeSpec(60, _pose(_BATTER_STANCE_BASE), (0.0, 0.0, -0.04)),
        ),
    ),
)

_BOWLER_RUN_STRIDE_A: dict[str, tuple[float, float, float]] = {
    "pelvis": (10.0, -10.0, 0.0),
    "spine_01": (12.0, 8.0, 0.0),
    "spine_02": (8.0, 8.0, 0.0),
    "neck": (-10.0, -4.0, 0.0),
    "head": (-10.0, -4.0, 0.0),
    "upperarm_l": (32.0, 0.0, 12.0),
    "lowerarm_l": (-84.0, 0.0, 0.0),
    "upperarm_r": (-48.0, 0.0, -14.0),
    "lowerarm_r": (-92.0, 0.0, 0.0),
    "thigh_l": (-52.0, 0.0, 4.0),
    "calf_l": (64.0, 0.0, 0.0),
    "foot_l": (-10.0, 0.0, 0.0),
    "thigh_r": (34.0, 0.0, -4.0),
    "calf_r": (28.0, 0.0, 0.0),
    "foot_r": (14.0, 0.0, 0.0),
}

_BOWLER_RUN_STRIDE_B: dict[str, tuple[float, float, float]] = {
    "pelvis": (10.0, 10.0, 0.0),
    "spine_01": (12.0, -8.0, 0.0),
    "spine_02": (8.0, -8.0, 0.0),
    "neck": (-10.0, 4.0, 0.0),
    "head": (-10.0, 4.0, 0.0),
    "upperarm_l": (-48.0, 0.0, 14.0),
    "lowerarm_l": (-92.0, 0.0, 0.0),
    "upperarm_r": (32.0, 0.0, -12.0),
    "lowerarm_r": (-84.0, 0.0, 0.0),
    "thigh_l": (34.0, 0.0, 4.0),
    "calf_l": (28.0, 0.0, 0.0),
    "foot_l": (14.0, 0.0, 0.0),
    "thigh_r": (-52.0, 0.0, -4.0),
    "calf_r": (64.0, 0.0, 0.0),
    "foot_r": (-10.0, 0.0, 0.0),
}

BOWLER_CLIPS: tuple[ClipSpec, ...] = (
    ClipSpec(
        name="Run_Up",
        end_frame=24,
        keyframes=(
            KeyframeSpec(0, dict(_BOWLER_RUN_STRIDE_A), (0.0, 0.0, -0.02)),
            KeyframeSpec(
                6,
                _pose(
                    _BOWLER_RUN_STRIDE_A,
                    thigh_l=(-22.0, 0.0, 4.0),
                    calf_l=(74.0, 0.0, 0.0),
                    thigh_r=(14.0, 0.0, -4.0),
                    calf_r=(48.0, 0.0, 0.0),
                ),
                (0.0, 0.0, 0.05),
            ),
            KeyframeSpec(12, dict(_BOWLER_RUN_STRIDE_B), (0.0, 0.0, -0.02)),
            KeyframeSpec(
                18,
                _pose(
                    _BOWLER_RUN_STRIDE_B,
                    thigh_l=(14.0, 0.0, 4.0),
                    calf_l=(48.0, 0.0, 0.0),
                    thigh_r=(-22.0, 0.0, -4.0),
                    calf_r=(74.0, 0.0, 0.0),
                ),
                (0.0, 0.0, 0.05),
            ),
            KeyframeSpec(24, dict(_BOWLER_RUN_STRIDE_A), (0.0, 0.0, -0.02)),
        ),
    ),
    ClipSpec(
        name="Deliver",
        end_frame=48,
        marker_name="Ball_Release",
        marker_frame=22,
        keyframes=(
            KeyframeSpec(0, dict(_BOWLER_RUN_STRIDE_A), (0.0, 0.0, -0.02)),
            KeyframeSpec(
                10,
                _pose(
                    _BOWLER_RUN_STRIDE_A,
                    pelvis=(6.0, -34.0, -4.0),
                    spine_01=(4.0, -24.0, -8.0),
                    spine_02=(2.0, -18.0, -8.0),
                    neck=(-6.0, 28.0, 0.0),
                    head=(-6.0, 32.0, 0.0),
                    upperarm_l=(-108.0, 12.0, 18.0),
                    lowerarm_l=(-28.0, 0.0, 0.0),
                    upperarm_r=(44.0, -22.0, -18.0),
                    lowerarm_r=(-34.0, 0.0, 0.0),
                    thigh_l=(-62.0, 4.0, 6.0),
                    calf_l=(74.0, 0.0, 0.0),
                    thigh_r=(18.0, -4.0, -4.0),
                    calf_r=(24.0, 0.0, 0.0),
                ),
                (0.0, 0.0, 0.08),
            ),
            KeyframeSpec(
                22,
                _pose(
                    _BOWLER_RUN_STRIDE_A,
                    pelvis=(14.0, 14.0, 4.0),
                    spine_01=(18.0, 16.0, 6.0),
                    spine_02=(12.0, 14.0, 6.0),
                    neck=(-14.0, -14.0, 0.0),
                    head=(-14.0, -14.0, 0.0),
                    upperarm_l=(18.0, -10.0, 16.0),
                    lowerarm_l=(-72.0, 0.0, 0.0),
                    upperarm_r=(-172.0, 0.0, -10.0),
                    lowerarm_r=(-8.0, 0.0, 0.0),
                    hand_r=(10.0, 0.0, 0.0),
                    thigh_l=(-46.0, 0.0, 4.0),
                    calf_l=(26.0, 0.0, 0.0),
                    thigh_r=(38.0, 0.0, -4.0),
                    calf_r=(34.0, 0.0, 0.0),
                ),
                (0.0, -0.18, -0.06),
            ),
            KeyframeSpec(
                34,
                _pose(
                    _BOWLER_RUN_STRIDE_A,
                    pelvis=(18.0, 36.0, 6.0),
                    spine_01=(28.0, 32.0, 10.0),
                    spine_02=(18.0, 26.0, 8.0),
                    neck=(-20.0, -28.0, 0.0),
                    head=(-20.0, -28.0, 0.0),
                    upperarm_l=(36.0, -14.0, 18.0),
                    lowerarm_l=(-64.0, 0.0, 0.0),
                    upperarm_r=(-22.0, 44.0, -12.0),
                    lowerarm_r=(-54.0, 24.0, 0.0),
                    thigh_l=(-32.0, 0.0, 4.0),
                    calf_l=(38.0, 0.0, 0.0),
                    thigh_r=(-38.0, 0.0, -4.0),
                    calf_r=(54.0, 0.0, 0.0),
                ),
                (0.0, -0.28, -0.08),
            ),
            KeyframeSpec(
                48,
                _pose(
                    _BOWLER_RUN_STRIDE_A,
                    pelvis=(6.0, 0.0, 0.0),
                    spine_01=(8.0, 0.0, 0.0),
                    spine_02=(4.0, 0.0, 0.0),
                    neck=(-6.0, 0.0, 0.0),
                    head=(-6.0, 0.0, 0.0),
                    upperarm_l=(-18.0, 0.0, 12.0),
                    lowerarm_l=(-46.0, 0.0, 0.0),
                    upperarm_r=(-20.0, 0.0, -12.0),
                    lowerarm_r=(-46.0, 0.0, 0.0),
                    thigh_l=(-14.0, 0.0, 4.0),
                    calf_l=(20.0, 0.0, 0.0),
                    thigh_r=(-14.0, 0.0, -4.0),
                    calf_r=(20.0, 0.0, 0.0),
                ),
                (0.0, -0.20, -0.02),
            ),
        ),
    ),
)

_FIELDER_READY_BASE: dict[str, tuple[float, float, float]] = {
    "pelvis": (14.0, 0.0, 0.0),
    "spine_01": (20.0, 0.0, 0.0),
    "spine_02": (12.0, 0.0, 0.0),
    "neck": (-18.0, 0.0, 0.0),
    "head": (-14.0, 0.0, 0.0),
    "upperarm_l": (-34.0, 14.0, 18.0),
    "lowerarm_l": (-54.0, 0.0, 0.0),
    "upperarm_r": (-34.0, -14.0, -18.0),
    "lowerarm_r": (-54.0, 0.0, 0.0),
    "thigh_l": (-34.0, 6.0, 10.0),
    "calf_l": (48.0, 0.0, 0.0),
    "foot_l": (-14.0, 0.0, 0.0),
    "thigh_r": (-34.0, -6.0, -10.0),
    "calf_r": (48.0, 0.0, 0.0),
    "foot_r": (-14.0, 0.0, 0.0),
}

FIELDER_CLIPS: tuple[ClipSpec, ...] = (
    ClipSpec(
        name="Ready",
        end_frame=54,
        keyframes=(
            KeyframeSpec(0, _pose(_FIELDER_READY_BASE), (0.0, 0.0, -0.10)),
            KeyframeSpec(
                18,
                _pose(
                    _FIELDER_READY_BASE,
                    pelvis=(14.0, 4.0, 0.0),
                    spine_01=(22.0, 4.0, 0.0),
                    upperarm_l=(-38.0, 16.0, 20.0),
                    upperarm_r=(-38.0, -16.0, -20.0),
                    thigh_l=(-38.0, 8.0, 12.0),
                    calf_l=(52.0, 0.0, 0.0),
                ),
                (0.03, 0.0, -0.12),
            ),
            KeyframeSpec(
                36,
                _pose(
                    _FIELDER_READY_BASE,
                    pelvis=(14.0, -4.0, 0.0),
                    spine_01=(22.0, -4.0, 0.0),
                    upperarm_l=(-32.0, 12.0, 16.0),
                    upperarm_r=(-32.0, -12.0, -16.0),
                    thigh_r=(-38.0, -8.0, -12.0),
                    calf_r=(52.0, 0.0, 0.0),
                ),
                (-0.03, 0.0, -0.12),
            ),
            KeyframeSpec(54, _pose(_FIELDER_READY_BASE), (0.0, 0.0, -0.10)),
        ),
    ),
    ClipSpec(
        name="Throw",
        end_frame=36,
        marker_name="Ball_Release",
        marker_frame=18,
        keyframes=(
            KeyframeSpec(
                0,
                _pose(
                    _FIELDER_READY_BASE,
                    spine_01=(28.0, -8.0, 0.0),
                    upperarm_r=(-44.0, -10.0, -12.0),
                    lowerarm_r=(-38.0, 0.0, 0.0),
                ),
                (0.0, 0.0, -0.12),
            ),
            KeyframeSpec(
                10,
                _pose(
                    _FIELDER_READY_BASE,
                    pelvis=(8.0, -40.0, -4.0),
                    spine_01=(6.0, -28.0, -8.0),
                    spine_02=(4.0, -20.0, -8.0),
                    neck=(-6.0, 30.0, 0.0),
                    head=(-6.0, 34.0, 0.0),
                    upperarm_l=(-88.0, 14.0, 20.0),
                    lowerarm_l=(-26.0, 0.0, 0.0),
                    upperarm_r=(-74.0, -56.0, -48.0),
                    lowerarm_r=(-78.0, 18.0, 0.0),
                    thigh_l=(-36.0, 6.0, 10.0),
                    calf_l=(44.0, 0.0, 0.0),
                    thigh_r=(-20.0, -6.0, -8.0),
                    calf_r=(32.0, 0.0, 0.0),
                ),
                (0.0, 0.08, -0.04),
            ),
            KeyframeSpec(
                18,
                _pose(
                    _FIELDER_READY_BASE,
                    pelvis=(14.0, 16.0, 4.0),
                    spine_01=(18.0, 18.0, 6.0),
                    spine_02=(12.0, 16.0, 6.0),
                    neck=(-14.0, -18.0, 0.0),
                    head=(-14.0, -18.0, 0.0),
                    upperarm_l=(16.0, -10.0, 18.0),
                    lowerarm_l=(-68.0, 0.0, 0.0),
                    upperarm_r=(-164.0, 0.0, -12.0),
                    lowerarm_r=(-12.0, 0.0, 0.0),
                    hand_r=(12.0, 0.0, 0.0),
                    thigh_l=(-46.0, 4.0, 6.0),
                    calf_l=(42.0, 0.0, 0.0),
                    thigh_r=(26.0, -4.0, -6.0),
                    calf_r=(24.0, 0.0, 0.0),
                ),
                (0.0, -0.16, -0.06),
            ),
            KeyframeSpec(
                27,
                _pose(
                    _FIELDER_READY_BASE,
                    pelvis=(18.0, 34.0, 6.0),
                    spine_01=(26.0, 28.0, 10.0),
                    spine_02=(18.0, 22.0, 8.0),
                    neck=(-18.0, -26.0, 0.0),
                    head=(-18.0, -26.0, 0.0),
                    upperarm_l=(28.0, -14.0, 20.0),
                    lowerarm_l=(-58.0, 0.0, 0.0),
                    upperarm_r=(-24.0, 42.0, -14.0),
                    lowerarm_r=(-52.0, 22.0, 0.0),
                    thigh_l=(-36.0, 4.0, 6.0),
                    calf_l=(44.0, 0.0, 0.0),
                    thigh_r=(-24.0, -4.0, -6.0),
                    calf_r=(40.0, 0.0, 0.0),
                ),
                (0.0, -0.22, -0.08),
            ),
            KeyframeSpec(36, _pose(_FIELDER_READY_BASE), (0.0, 0.0, -0.10)),
        ),
    ),
    ClipSpec(
        name="Celebrate",
        end_frame=54,
        keyframes=(
            KeyframeSpec(0, _pose(_FIELDER_READY_BASE), (0.0, 0.0, -0.10)),
            KeyframeSpec(
                8,
                _pose(
                    _FIELDER_READY_BASE,
                    thigh_l=(-44.0, 6.0, 10.0),
                    calf_l=(62.0, 0.0, 0.0),
                    thigh_r=(-44.0, -6.0, -10.0),
                    calf_r=(62.0, 0.0, 0.0),
                ),
                (0.0, 0.0, -0.16),
            ),
            KeyframeSpec(
                20,
                _pose(
                    _FIELDER_READY_BASE,
                    pelvis=(-4.0, 0.0, 0.0),
                    spine_01=(-8.0, 0.0, 0.0),
                    spine_02=(-6.0, 0.0, 0.0),
                    neck=(8.0, 0.0, 0.0),
                    head=(10.0, 0.0, 0.0),
                    upperarm_l=(-162.0, 10.0, 22.0),
                    lowerarm_l=(-16.0, 0.0, 0.0),
                    upperarm_r=(-162.0, -10.0, -22.0),
                    lowerarm_r=(-16.0, 0.0, 0.0),
                    thigh_l=(-10.0, 0.0, 6.0),
                    calf_l=(16.0, 0.0, 0.0),
                    thigh_r=(-10.0, 0.0, -6.0),
                    calf_r=(16.0, 0.0, 0.0),
                ),
                (0.0, 0.0, 0.12),
            ),
            KeyframeSpec(
                34,
                _pose(
                    _FIELDER_READY_BASE,
                    pelvis=(4.0, 10.0, 0.0),
                    spine_01=(-4.0, 8.0, 4.0),
                    spine_02=(-2.0, 6.0, 4.0),
                    neck=(6.0, -8.0, 0.0),
                    head=(8.0, -8.0, 0.0),
                    upperarm_l=(-132.0, 18.0, 28.0),
                    lowerarm_l=(-64.0, 0.0, 0.0),
                    upperarm_r=(-144.0, -18.0, -28.0),
                    lowerarm_r=(-54.0, 0.0, 0.0),
                    thigh_l=(-22.0, 4.0, 8.0),
                    calf_l=(32.0, 0.0, 0.0),
                    thigh_r=(-22.0, -4.0, -8.0),
                    calf_r=(32.0, 0.0, 0.0),
                ),
                (0.0, 0.0, -0.02),
            ),
            KeyframeSpec(
                45,
                _pose(
                    _FIELDER_READY_BASE,
                    upperarm_l=(-78.0, 14.0, 20.0),
                    lowerarm_l=(-58.0, 0.0, 0.0),
                    upperarm_r=(-78.0, -14.0, -20.0),
                    lowerarm_r=(-58.0, 0.0, 0.0),
                ),
                (0.0, 0.0, -0.12),
            ),
            KeyframeSpec(54, _pose(_FIELDER_READY_BASE), (0.0, 0.0, -0.10)),
        ),
    ),
)

CLIPS_BY_VARIANT: dict[str, tuple[ClipSpec, ...]] = {
    "batter": BATTER_CLIPS,
    "bowler": BOWLER_CLIPS,
    "fielder": FIELDER_CLIPS,
}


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


def _find_pose_bone(
    pose_bones: bpy.types.bpy_prop_collection,
    candidates: tuple[str, ...],
    fallback_tokens: tuple[str, ...],
    side_suffix: str | None,
) -> bpy.types.PoseBone | None:
    """Locate a pose bone by exact, case-insensitive, or filtered token match."""
    for candidate in candidates:
        pbone = pose_bones.get(candidate)
        if pbone is not None:
            return pbone

    by_lower = {pbone.name.lower(): pbone for pbone in pose_bones}
    for candidate in candidates:
        pbone = by_lower.get(candidate.lower())
        if pbone is not None:
            return pbone

    for pbone in pose_bones:
        lower = pbone.name.lower()
        if any(tok in lower for tok in _EXCLUDED_BONE_SUBSTRINGS):
            continue
        if not any(token in lower for token in fallback_tokens):
            continue
        if side_suffix is not None and not _matches_side(lower, side_suffix):
            continue
        return pbone

    return None


def _resolve_rig_bones(armature_obj: bpy.types.Object) -> dict[str, str]:
    """Resolve logical cricket animation bone keys to actual bone names on the armature."""
    pose_bones = armature_obj.pose.bones
    resolved: dict[str, str] = {}
    missing_required: list[str] = []

    for logical_name, (candidates, tokens, side_suffix, required) in _BONE_SPECS.items():
        pbone = _find_pose_bone(pose_bones, candidates, tokens, side_suffix)
        if pbone is not None:
            resolved[logical_name] = pbone.name
        elif required:
            missing_required.append(logical_name)

    if missing_required:
        available = [bone.name for bone in armature_obj.data.bones]
        raise KeyError(
            f"Unable to resolve required animation bones {missing_required}; "
            f"available bones: {available}"
        )
    return resolved


def _euler_deg_to_quat(deg_xyz: tuple[float, float, float]) -> Quaternion:
    """Convert XYZ Euler angles in degrees to a normalized Blender Quaternion."""
    euler = Euler(
        (math.radians(deg_xyz[0]), math.radians(deg_xyz[1]), math.radians(deg_xyz[2])),
        "XYZ",
    )
    return euler.to_quaternion().normalized()


def _iter_action_fcurves(action: bpy.types.Action, slot: Any = None):
    """Yield F-Curves from either Blender 5.0 slotted action layers or legacy action.fcurves."""
    if hasattr(action, "layers"):
        for layer in action.layers:
            for strip in getattr(layer, "strips", ()):
                if slot is not None and hasattr(strip, "channelbag"):
                    bag = strip.channelbag(slot)
                    if bag is not None:
                        yield from bag.fcurves
                        continue
                for bag in getattr(strip, "channelbags", ()):
                    if slot is None or getattr(bag, "slot_handle", None) == getattr(slot, "handle", None):
                        yield from bag.fcurves
        return
    if hasattr(action, "fcurves"):
        yield from action.fcurves


def _reset_armature_pose(armature_obj: bpy.types.Object) -> None:
    """Reset every pose bone to its rest transform and update the view layer."""
    for pbone in armature_obj.pose.bones:
        pbone.location = (0.0, 0.0, 0.0)
        pbone.rotation_mode = "QUATERNION"
        pbone.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
        pbone.rotation_euler = (0.0, 0.0, 0.0)
        pbone.scale = (1.0, 1.0, 1.0)
    bpy.context.view_layer.update()


def _author_clip_action(
    armature_obj: bpy.types.Object,
    bone_map: dict[str, str],
    clip: ClipSpec,
) -> tuple[bpy.types.Action, Any]:
    """Create and keyframe a Blender Action with explicit pose bone rotations and markers."""
    anim_data = armature_obj.animation_data
    if anim_data is None:
        anim_data = armature_obj.animation_data_create()

    action = bpy.data.actions.new(name=clip.name)
    action.use_fake_user = True
    anim_data.action = action
    slot = None
    if hasattr(action, "slots") and hasattr(anim_data, "action_slot"):
        slot = action.slots.new(id_type="OBJECT", name=armature_obj.name)
        anim_data.action_slot = slot

    _reset_armature_pose(armature_obj)

    root_bone_name = bone_map["root_motion"]
    root_pbone = armature_obj.pose.bones[root_bone_name]
    root_rest_world_rot = (
        armature_obj.matrix_world @ armature_obj.data.bones[root_bone_name].matrix_local
    ).to_3x3()
    root_world_to_local = root_rest_world_rot.inverted()

    animated_keys: list[str] = sorted(
        {
            logical_key
            for kf in clip.keyframes
            for logical_key in kf.rotations
            if logical_key in bone_map
        }
    )
    use_root_offset = any(
        abs(axis) > 1e-6 for kf in clip.keyframes for axis in kf.root_offset
    )

    prev_quats: dict[str, Quaternion] = {}
    for kf in clip.keyframes:
        bpy.context.scene.frame_set(kf.frame)

        if use_root_offset:
            local_offset = root_world_to_local @ Vector(kf.root_offset)
            root_pbone.location = local_offset
            root_pbone.keyframe_insert(data_path="location", frame=kf.frame)

        for logical_key in animated_keys:
            pbone = armature_obj.pose.bones[bone_map[logical_key]]
            pbone.rotation_mode = "QUATERNION"
            deg_xyz = kf.rotations.get(logical_key, (0.0, 0.0, 0.0))
            quat = _euler_deg_to_quat(deg_xyz)
            prev = prev_quats.get(logical_key)
            if prev is not None and prev.dot(quat) < 0.0:
                quat = -quat
            prev_quats[logical_key] = quat
            pbone.rotation_quaternion = quat
            pbone.keyframe_insert(data_path="rotation_quaternion", frame=kf.frame)

    slot = getattr(anim_data, "action_slot", slot)
    for fcurve in _iter_action_fcurves(action, slot):
        for kp in fcurve.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.handle_left_type = "AUTO_CLAMPED"
            kp.handle_right_type = "AUTO_CLAMPED"

    if hasattr(action, "use_frame_range"):
        action.use_frame_range = True
    action.frame_start = 0.0
    action.frame_end = float(clip.end_frame)

    if clip.marker_name is not None and clip.marker_frame is not None:
        marker = action.pose_markers.new(clip.marker_name)
        marker.frame = clip.marker_frame
        action["marker_name"] = clip.marker_name
        action["marker_frame"] = int(clip.marker_frame)
        action["contact_time"] = round(clip.marker_frame / FPS, 6)
        if clip.contact_frame_range is not None:
            action["contact_frame_range"] = [
                int(clip.contact_frame_range[0]),
                int(clip.contact_frame_range[1]),
            ]

    anim_data.action = None
    return action, slot


def _author_variant_clips(
    armature_obj: bpy.types.Object,
    clip_specs: tuple[ClipSpec, ...],
) -> None:
    """Author all clips onto the armature as Actions stashed on NLA tracks, leaving rest pose clean."""
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.render.fps_base = 1.0
    scene.frame_start = 0
    scene.frame_end = max(clip.end_frame for clip in clip_specs)

    if armature_obj.animation_data is not None:
        armature_obj.animation_data_clear()
    anim_data = armature_obj.animation_data_create()
    bone_map = _resolve_rig_bones(armature_obj)

    for clip in clip_specs:
        action, slot = _author_clip_action(armature_obj, bone_map, clip)
        track = anim_data.nla_tracks.new()
        track.name = clip.name
        strip = track.strips.new(clip.name, 0, action)
        strip.action_frame_start = 0.0
        strip.action_frame_end = float(clip.end_frame)
        strip.frame_start = 0.0
        strip.frame_end = float(clip.end_frame)
        if hasattr(strip, "action_slot") and slot is not None:
            strip.action_slot = slot
        track.mute = True

    anim_data.action = None
    scene.frame_set(0)
    _reset_armature_pose(armature_obj)


def _supported_gltf_options(options: dict[str, Any]) -> dict[str, Any]:
    """Filter glTF export keyword arguments to those supported by the active Blender version."""
    valid_props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    return {key: value for key, value in options.items() if key in valid_props}


def _inspect_exported_animations(glb_path: Path) -> dict[str, dict[str, Any]]:
    """Read exported glTF animations and exact sampler time spans from a GLB file."""
    document, binary = read_document(glb_path)
    if binary is None:
        raise RuntimeError(f"{glb_path.name} missing BIN chunk")

    accessors = document.get("accessors", [])
    buffer_views = document.get("bufferViews", [])
    animations = document.get("animations", [])

    result: dict[str, dict[str, Any]] = {}
    for idx, anim in enumerate(animations):
        name = anim.get("name") or f"Animation_{idx}"
        min_time = math.inf
        max_time = -math.inf
        for sampler in anim.get("samplers", []):
            acc = accessors[sampler["input"]]
            if acc.get("componentType") != 5126 or acc.get("type") != "SCALAR":
                raise RuntimeError(f"{glb_path.name} animation '{name}' input accessor is not SCALAR FLOAT")
            bv = buffer_views[acc["bufferView"]]
            base_offset = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
            stride = bv.get("byteStride") or 4
            for i in range(acc["count"]):
                (timestamp,) = struct.unpack_from("<f", binary, base_offset + i * stride)
                if timestamp < min_time:
                    min_time = timestamp
                if timestamp > max_time:
                    max_time = timestamp

        if not math.isfinite(min_time) or not math.isfinite(max_time):
            raise RuntimeError(f"{glb_path.name} animation '{name}' has no timing keyframes")

        result[name] = {
            "min_time": min_time,
            "max_time": max_time,
            "duration": max_time - min_time,
            "channels": len(anim.get("channels", [])),
        }
    return result


def _export_with_animation_verification(
    output_path: Path,
    armature_obj: bpy.types.Object,
    clip_specs: tuple[ClipSpec, ...],
    min_joints: int,
) -> dict[str, dict[str, Any]]:
    """Export rigged + animated GLB, falling back to NLA_TRACKS mode if ACTIONS omits any clip."""
    expected_names = {clip.name for clip in clip_specs}
    common_options = _supported_gltf_options(
        {
            "export_rest_position_armature": True,
            "export_force_sampling": True,
            "export_frame_step": 1,
            "export_frame_range": False,
            "export_optimize_animation_size": False,
            "export_anim_single_armature": True,
        }
    )

    modes_to_try = ("ACTIONS", "NLA_TRACKS")
    exported_clips: dict[str, dict[str, Any]] = {}
    for mode in modes_to_try:
        anim_data = armature_obj.animation_data
        if anim_data is not None:
            anim_data.action = None
            for track in anim_data.nla_tracks:
                track.mute = mode != "NLA_TRACKS"
        bpy.context.scene.frame_set(0)
        _reset_armature_pose(armature_obj)

        export_opts = {
            **common_options,
            **_supported_gltf_options({"export_animation_mode": mode}),
        }
        exported = export_scene_glb(
            output_path,
            export_animations=True,
            export_apply=False,
            **export_opts,
        )
        _verify_exported_glb(exported, min_joints)
        exported_clips = _inspect_exported_animations(exported)
        if set(exported_clips.keys()) == expected_names:
            break

    actual_names = set(exported_clips.keys())
    if actual_names != expected_names:
        missing = sorted(expected_names - actual_names)
        extra = sorted(actual_names - expected_names)
        raise RuntimeError(
            f"{output_path.name} animation clip mismatch: missing={missing}, extra={extra}"
        )

    for clip in clip_specs:
        expected_duration = clip.end_frame / FPS
        info = exported_clips[clip.name]
        duration = info["duration"]
        if duration <= MIN_CLIP_DURATION_S or duration > MAX_CLIP_DURATION_S:
            raise RuntimeError(
                f"{output_path.name} clip '{clip.name}' duration {duration:.3f}s out of (0.3, 3.0]"
            )
        if abs(duration - expected_duration) > 0.05:
            raise RuntimeError(
                f"{output_path.name} clip '{clip.name}' duration {duration:.3f}s != expected {expected_duration:.3f}s"
            )
        if info["channels"] <= 0:
            raise RuntimeError(f"{output_path.name} clip '{clip.name}' has no animation channels")
        if clip.marker_frame is not None:
            marker_time = clip.marker_frame / FPS
            if not (0.0 < marker_time < duration):
                raise RuntimeError(
                    f"{output_path.name} clip '{clip.name}' marker time {marker_time:.3f}s outside (0, {duration:.3f})"
                )

    return exported_clips


def _build_variant_animations(
    variant: CharacterVariant,
    source_gltf: Path | None,
    originals: list[Path] | None,
) -> dict[str, Any]:
    """Build one rigged + animated character GLB, update manifest, and return clip metadata."""
    clip_specs = CLIPS_BY_VARIANT[variant.asset_id]
    rig_summary = prepare_rigged_variant(variant, source_gltf)
    armature_obj = find_character_armature()
    _author_variant_clips(armature_obj, clip_specs)

    output_path = PUBLIC_ASSETS_DIR / variant.filename
    exported_clips = _export_with_animation_verification(
        output_path,
        armature_obj,
        clip_specs,
        rig_summary["original_bone_count"],
    )

    clip_names = ", ".join(clip.name for clip in clip_specs)
    upsert_kwargs: dict[str, Any] = {
        "category": "character",
        "author": "Quaternius and CREASE project",
        "license": "CC0-1.0",
        "source_url": QUATERNIUS_SOURCE_URL,
        "format": "GLB",
        "modifications": (
            f"{variant.modifications}; added cricket rig sockets "
            "(Socket_BatGrip, Socket_BatGrip_L, Socket_Ball, Socket_Helmet) and Root_Motion bone; "
            f"authored 30 fps animation clips ({clip_names})"
        ),
        "status": "built by headless Blender harness, structurally verified",
        "license_url": CC0_LICENSE_URL,
        "license_path": CC0_LICENSE_PATH,
        "attribution": QUATERNIUS_ATTRIBUTION,
        "source_asset_id": QUATERNIUS_SOURCE_ASSET_ID,
    }
    if originals is not None:
        upsert_kwargs["originals"] = originals
    upsert_manifest_entry(variant.asset_id, output_path, **upsert_kwargs)

    character_clips: dict[str, Any] = {}
    for clip in clip_specs:
        duration = round(exported_clips[clip.name]["duration"], 6)
        entry: dict[str, Any] = {
            "frames": clip.end_frame,
            "duration": duration,
        }
        if clip.marker_name is not None and clip.marker_frame is not None:
            marker_time = round(clip.marker_frame / FPS, 6)
            entry["marker"] = clip.marker_name
            if clip.name in SHOT_CLIP_TO_SHOT:
                entry["contact_frame"] = clip.marker_frame
                entry["contact_time"] = marker_time
                if clip.contact_frame_range is not None:
                    entry["contact_frame_range"] = [
                        clip.contact_frame_range[0],
                        clip.contact_frame_range[1],
                    ]
            else:
                entry["release_frame"] = clip.marker_frame
                entry["release_time"] = marker_time
        character_clips[clip.name] = entry

    return {
        "path": f"public/assets/{variant.filename}",
        "clips": character_clips,
    }


def _write_animation_report(characters_report: dict[str, Any]) -> Path:
    """Write and validate assets/processing/animation-report.json with all six shot contact times."""
    shots_report: dict[str, Any] = {}
    batter_clips = characters_report["batter"]["clips"]
    for clip_name, shot_name in SHOT_CLIP_TO_SHOT.items():
        clip_meta = batter_clips[clip_name]
        shots_report[clip_name] = {
            "shot": shot_name,
            "asset": "public/assets/batter.glb",
            "marker": clip_meta["marker"],
            "contact_frame": clip_meta["contact_frame"],
            "contact_frame_range": clip_meta["contact_frame_range"],
            "contact_time": clip_meta["contact_time"],
            "duration": clip_meta["duration"],
        }

    report = {
        "fps": FPS,
        "generated_by": "tools/cricket/animations.py",
        "characters": characters_report,
        "shots": shots_report,
    }
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

    parsed = json.loads(REPORT_PATH.read_text(encoding="utf-8"))
    for clip_name in SHOT_CLIP_TO_SHOT:
        shot_entry = parsed["shots"][clip_name]
        contact_time = shot_entry["contact_time"]
        duration = shot_entry["duration"]
        if not (0.0 < contact_time < duration):
            raise RuntimeError(
                f"Report shot '{clip_name}' contact_time {contact_time} outside (0, {duration})"
            )
    return REPORT_PATH


def build() -> list[Path]:
    """Author all 13 cricket animation clips on batter, bowler, and fielder GLBs and write report."""
    try:
        source_gltf: Path | None = _find_source_gltf()
    except FileNotFoundError:
        source_gltf = None

    try:
        originals: list[Path] | None = _quaternius_originals()
    except FileNotFoundError:
        originals = None

    characters_report: dict[str, Any] = {}
    outputs: list[Path] = []
    for variant in VARIANTS:
        characters_report[variant.asset_id] = _build_variant_animations(
            variant, source_gltf, originals
        )
        outputs.append(PUBLIC_ASSETS_DIR / variant.filename)

    outputs.append(_write_animation_report(characters_report))
    return outputs


if __name__ == "__main__":
    build()
