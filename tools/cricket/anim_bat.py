"""Hand-keyed batting shot animations (Hitwicket-style: clear key poses, anticipation, overlap, strong follow-through),
animated the way an animator does it in Blender: IK handles on the hands and feet, key poses on Catmull-Rom curves,
then baked to the bones as the six clips inside batter.glb. Run headless after human_batter
(Colab: tools/colab/job_batclips.py).

Clips (all 1.0 s at 30 fps -> frames 0..30, identical stance at t = 0.0 s, backlift around 0.17 s, ball contact at
exactly 0.42 s / ~frame 13, athletic follow-through ending near a balanced finish):
  "Shot_straight"  front-foot straight drive (long 0.7 m stride, head over the ball, bat vertical, high finish)
  "Shot_cover"     front-foot cover drive (stride toward off side, bat angled to cover, high finish)
  "Shot_pull"      back-foot pull (weight back, horizontal bat across the body, finish over the front shoulder)
  "Shot_sweep"     sweep (low front/back knee near the ground, horizontal bat, finish round to leg)
  "Shot_defend"    forward defence (soft hands, bat angled down beside the front pad, held still after contact)
  "Shot_loft"      lofted drive (high backlift, full swing, very high finish)

Character frame used for the keys (same as the game's poses.ts, right-handed batter):
  +x = character's left (leg side), -x = character's right (off side), +y = up, +z = forward (toward the bowler).
Blender: character faces -Y, character's left = +X, up = +Z, so (x, y, z)_game -> (x, -z, y)_blender.
The bat is NOT part of batter.glb: both palm sockets ("Socket_BatGrip_L" top hand, "Socket_BatGrip" bottom hand) stay
0.13 m apart along the intended handle axis, and hand_l's knuckle axis aligns with the bat face normal so the game's
runtime derives the exact bat transform directly from the hands.
"""
from __future__ import annotations

import math
import os

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector

try:
    from tools.cricket.common import PUBLIC_ASSETS_DIR, export_scene_glb
except ModuleNotFoundError:
    from common import PUBLIC_ASSETS_DIR, export_scene_glb

FPS = 30
DURATION_S = 1.0
END_FRAME = int(round(DURATION_S * FPS))  # 30 -> 31 frames (0..30)
D2R = math.pi / 180
HANDLE_GAP = 0.13  # metres between top-hand (Socket_BatGrip_L) and bottom-hand (Socket_BatGrip) palm sockets

# Shared key times (s): stance, backlift, stride/downswing, contact (0.42 s), mid follow-through, peak finish, balanced finish.
T = [0.0, 0.17, 0.30, 0.42, 0.56, 0.74, 1.0]

# Shared stance (t = 0.0 s) matching poses.ts poseBatter(progress <= 0):
# side-on (-62 deg), flexed knees (drop 0.11 m), hands together in front of thighs, bat tapped behind the back toe.
STANCE = {
    "turn": -62, "sturn": -4, "lean": 16, "drop": 0.11, "shift": 0.0, "px": 0.0,
    "lx": 0.0, "ly": 0.0, "lz": 0.30, "lyaw": -62,
    "rx": 0.0, "ry": 0.0, "rz": -0.20, "ryaw": -88,
    "gx": -0.22, "gy": 0.92, "gz": 0.12,
    "bx": 0.04, "by": -0.97, "bz": -0.24,
    "fx": 0.00, "fy": -0.24, "fz": 0.97,
}

# Per-shot channel tables aligned with T.
# Angles in degrees; positions in metres (game character frame); ly/ry are height offsets above rest ankle height.
# (bx, by, bz) = blade direction (hands -> toe); (fx, fy, fz) = bat hitting face normal.
SHOTS: dict[str, dict[str, list[float]]] = {
    "straight": {
        "turn":  [STANCE["turn"], -68, -52, -32, -18,  -4,  -8],
        "sturn": [STANCE["sturn"], -10, -10,   4,  10,  14,  10],
        "lean":  [STANCE["lean"],  12,  22,  28,  20,  10,  12],
        "drop":  [STANCE["drop"], 0.08, 0.16, 0.22, 0.18, 0.14, 0.15],
        "shift": [STANCE["shift"], 0.02, 0.22, 0.40, 0.42, 0.42, 0.40],
        "px":    [STANCE["px"],  -0.02, -0.04, -0.05, -0.04, -0.02, -0.02],
        # Long 0.70 m front-foot stride (0.30 -> 1.00 m); back foot anchored, heel lifts slightly in follow-through
        "lx":    [STANCE["lx"],  -0.02, -0.05, -0.05, -0.05, -0.05, -0.05],
        "ly":    [0.0,            0.08,  0.00,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.42,  0.95,  1.00,  1.00,  1.00,  0.98],
        "lyaw":  [STANCE["lyaw"],  -52,   -28,   -26,   -24,   -22,   -24],
        "rx":    [STANCE["rx"],   0.00,  0.00,  0.00,  0.00,  0.00,  0.00],
        "ry":    [0.0,            0.00,  0.00,  0.01,  0.03,  0.03,  0.02],
        "rz":    [STANCE["rz"],  -0.20, -0.20, -0.20, -0.18, -0.18, -0.18],
        "ryaw":  [STANCE["ryaw"],  -88,   -82,   -78,   -74,   -70,   -72],
        # Top-hand palm target (Socket_BatGrip_L)
        "gx":    [STANCE["gx"],  -0.28, -0.18, -0.16, -0.10, -0.04, -0.06],
        "gy":    [STANCE["gy"],   1.14,  1.00,  0.86,  1.18,  1.48,  1.42],
        "gz":    [STANCE["gz"],   0.16,  0.48,  0.74,  0.84,  0.72,  0.70],
        # Blade direction: backlift high behind -> vertical at contact -> full arc to high finish
        "bx":    [STANCE["bx"],  -0.08, -0.04,  0.00,  0.00,  0.12,  0.10],
        "by":    [STANCE["by"],   0.42, -0.62, -0.99,  0.05,  0.90,  0.85],
        "bz":    [STANCE["bz"],  -0.90, -0.78,  0.14,  1.00,  0.42,  0.52],
        "fx":    [STANCE["fx"],   0.00,  0.00,  0.00,  0.00,  0.00,  0.00],
        "fy":    [STANCE["fy"],  -0.90, -0.78,  0.14,  1.00,  0.42,  0.52],
        "fz":    [STANCE["fz"],  -0.42,  0.62,  0.99, -0.05, -0.90, -0.85],
    },
    "cover": {
        "turn":  [STANCE["turn"], -68, -46, -26,  -8,   6,   2],
        "sturn": [STANCE["sturn"], -10, -10,   4,  12,  16,  12],
        "lean":  [STANCE["lean"],  12,  22,  26,  18,  10,  12],
        "drop":  [STANCE["drop"], 0.08, 0.16, 0.22, 0.18, 0.14, 0.15],
        "shift": [STANCE["shift"], 0.02, 0.22, 0.36, 0.38, 0.38, 0.36],
        "px":    [STANCE["px"],  -0.04, -0.12, -0.16, -0.16, -0.14, -0.14],
        # Stride out toward the off side (-X) toward the pitch of the cover drive
        "lx":    [STANCE["lx"],  -0.10, -0.28, -0.34, -0.34, -0.34, -0.32],
        "ly":    [0.0,            0.08,  0.00,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.40,  0.88,  0.92,  0.92,  0.92,  0.90],
        "lyaw":  [STANCE["lyaw"],  -56,   -46,   -46,   -44,   -42,   -44],
        "rx":    [STANCE["rx"],   0.00,  0.00,  0.00,  0.00,  0.00,  0.00],
        "ry":    [0.0,            0.00,  0.00,  0.01,  0.03,  0.03,  0.02],
        "rz":    [STANCE["rz"],  -0.20, -0.20, -0.20, -0.18, -0.18, -0.18],
        "ryaw":  [STANCE["ryaw"],  -88,   -86,   -84,   -80,   -76,   -78],
        "gx":    [STANCE["gx"],  -0.28, -0.26, -0.34, -0.34, -0.22, -0.22],
        "gy":    [STANCE["gy"],   1.14,  1.00,  0.86,  1.20,  1.50,  1.44],
        "gz":    [STANCE["gz"],   0.16,  0.44,  0.68,  0.76,  0.64,  0.62],
        # Blade angled out toward extra cover (-X, +Z), sweeping into a high flowing finish
        "bx":    [STANCE["bx"],  -0.10, -0.12, -0.22, -0.58, -0.40, -0.38],
        "by":    [STANCE["by"],   0.42, -0.64, -0.96,  0.05,  0.82,  0.78],
        "bz":    [STANCE["bz"],  -0.90, -0.76,  0.18,  0.81,  0.40,  0.49],
        "fx":    [STANCE["fx"],  -0.14, -0.24, -0.52, -0.24, -0.26, -0.26],
        "fy":    [STANCE["fy"],  -0.90, -0.74,  0.22,  0.96,  0.44,  0.52],
        "fz":    [STANCE["fz"],  -0.42,  0.63,  0.83, -0.12, -0.86, -0.81],
    },
    "pull": {
        "turn":  [STANCE["turn"], -74, -40,   8,  34,  54,  46],
        "sturn": [STANCE["sturn"], -14, -16,  10,  18,  20,  14],
        "lean":  [STANCE["lean"],   8,   4,   4,   2,  -2,   2],
        "drop":  [STANCE["drop"], 0.08, 0.12, 0.12, 0.10, 0.08, 0.10],
        "shift": [STANCE["shift"], -0.06, -0.12, -0.14, -0.12, -0.10, -0.10],
        "px":    [STANCE["px"],   0.02,  0.04,  0.06,  0.08,  0.08,  0.06],
        # Weight shifts back onto back (right) foot; front foot opens toward leg side
        "lx":    [STANCE["lx"],   0.04,  0.06,  0.08,  0.08,  0.08,  0.06],
        "ly":    [0.0,            0.08,  0.00,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.24,  0.20,  0.20,  0.20,  0.20,  0.22],
        "lyaw":  [STANCE["lyaw"],  -52,   -28,   -12,    10,    22,    18],
        "rx":    [STANCE["rx"],   0.04,  0.04,  0.04,  0.04,  0.04,  0.04],
        "ry":    [0.0,            0.04,  0.00,  0.00,  0.00,  0.02,  0.01],
        "rz":    [STANCE["rz"],  -0.34, -0.40, -0.40, -0.40, -0.40, -0.38],
        "ryaw":  [STANCE["ryaw"],  -82,   -74,   -68,   -52,   -40,   -46],
        # Hands pull across chest and finish high over the front (left) shoulder
        "gx":    [STANCE["gx"],  -0.26, -0.18,  0.12,  0.26,  0.34,  0.32],
        "gy":    [STANCE["gy"],   1.20,  1.18,  1.16,  1.24,  1.44,  1.40],
        "gz":    [STANCE["gz"],   0.14,  0.28,  0.26,  0.16, -0.02,  0.02],
        # Horizontal bat sweeping from off-side across the body and finishing high over the front shoulder
        "bx":    [STANCE["bx"],  -0.15, -0.99, -0.62,  0.67,  0.58,  0.56],
        "by":    [STANCE["by"],   0.42,  0.15, -0.08,  0.12,  0.52,  0.48],
        "bz":    [STANCE["bz"],  -0.89,  0.09,  0.78,  0.73, -0.63, -0.67],
        "fx":    [STANCE["fx"],   0.04,  0.09,  0.78,  0.74, -0.63, -0.67],
        "fy":    [STANCE["fy"],  -0.89, -0.15, -0.08,  0.10,  0.35,  0.32],
        "fz":    [STANCE["fz"],  -0.44,  0.98,  0.62, -0.67, -0.69, -0.67],
    },
    "sweep": {
        "turn":  [STANCE["turn"], -66, -36,   0,  24,  42,  36],
        "sturn": [STANCE["sturn"], -10, -12,   8,  16,  18,  14],
        "lean":  [STANCE["lean"],  20,  26,  28,  26,  22,  22],
        "drop":  [STANCE["drop"], 0.18, 0.40, 0.46, 0.46, 0.42, 0.36],
        "shift": [STANCE["shift"], 0.08, 0.20, 0.24, 0.24, 0.22, 0.20],
        "px":    [STANCE["px"],  -0.02, -0.04, -0.04,  0.00,  0.02,  0.02],
        # Deep kneeling sweep: front knee bent low near the turf, back knee dropped down behind
        "lx":    [STANCE["lx"],  -0.06, -0.12, -0.12, -0.12, -0.12, -0.10],
        "ly":    [0.0,            0.06,  0.00,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.46,  0.78,  0.80,  0.80,  0.80,  0.78],
        "lyaw":  [STANCE["lyaw"],  -52,   -40,   -36,   -28,   -22,   -26],
        "rx":    [STANCE["rx"],   0.02,  0.04,  0.04,  0.04,  0.04,  0.04],
        "ry":    [0.0,            0.02,  0.04,  0.04,  0.04,  0.04,  0.03],
        "rz":    [STANCE["rz"],  -0.30, -0.42, -0.44, -0.44, -0.44, -0.42],
        "ryaw":  [STANCE["ryaw"],  -86,   -82,   -78,   -72,   -68,   -70],
        "gx":    [STANCE["gx"],  -0.26, -0.22,  0.04,  0.24,  0.32,  0.30],
        "gy":    [STANCE["gy"],   1.06,  0.78,  0.64,  0.70,  0.88,  0.86],
        "gz":    [STANCE["gz"],   0.18,  0.40,  0.68,  0.56,  0.32,  0.34],
        # Low horizontal sweep across the line of the ball, finishing round to leg
        "bx":    [STANCE["bx"],  -0.08, -0.88, -0.58,  0.64,  0.82,  0.80],
        "by":    [STANCE["by"],   0.35,  0.05, -0.14,  0.05,  0.25,  0.22],
        "bz":    [STANCE["bz"],  -0.93, -0.47,  0.80,  0.77, -0.51, -0.56],
        "fx":    [STANCE["fx"],   0.04, -0.47,  0.80,  0.77, -0.51, -0.56],
        "fy":    [STANCE["fy"],  -0.93, -0.08, -0.12,  0.05,  0.20,  0.18],
        "fz":    [STANCE["fz"],  -0.36,  0.88,  0.58, -0.64, -0.84, -0.81],
    },
    "defend": {
        "turn":  [STANCE["turn"], -64, -54, -46, -48, -48, -48],
        "sturn": [STANCE["sturn"],  -6,  -4,  -2,  -2,  -2,  -2],
        "lean":  [STANCE["lean"],  18,  26,  30,  30,  29,  28],
        "drop":  [STANCE["drop"], 0.12, 0.18, 0.22, 0.21, 0.21, 0.20],
        "shift": [STANCE["shift"], 0.04, 0.24, 0.34, 0.34, 0.34, 0.33],
        "px":    [STANCE["px"],  -0.02, -0.04, -0.05, -0.05, -0.05, -0.05],
        # Controlled forward stride; held still after contact
        "lx":    [STANCE["lx"],  -0.02, -0.04, -0.04, -0.04, -0.04, -0.04],
        "ly":    [0.0,            0.06,  0.00,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.42,  0.88,  0.92,  0.92,  0.92,  0.92],
        "lyaw":  [STANCE["lyaw"],  -52,   -36,   -34,   -34,   -34,   -34],
        "rx":    [STANCE["rx"],   0.00,  0.00,  0.00,  0.00,  0.00,  0.00],
        "ry":    [0.0,            0.00,  0.00,  0.01,  0.01,  0.01,  0.01],
        "rz":    [STANCE["rz"],  -0.20, -0.20, -0.20, -0.20, -0.20, -0.20],
        "ryaw":  [STANCE["ryaw"],  -88,   -84,   -84,   -84,   -84,   -84],
        # Soft hands: slight give after contact, then held still beside front pad
        "gx":    [STANCE["gx"],  -0.24, -0.18, -0.16, -0.16, -0.16, -0.16],
        "gy":    [STANCE["gy"],   1.06,  0.94,  0.86,  0.86,  0.86,  0.86],
        "gz":    [STANCE["gz"],   0.16,  0.52,  0.72,  0.69,  0.69,  0.69],
        # Dead bat angled downward beside front pad (toe slightly behind hands)
        "bx":    [STANCE["bx"],  -0.04, -0.02,  0.00,  0.00,  0.00,  0.00],
        "by":    [STANCE["by"],  -0.15, -0.88, -0.96, -0.96, -0.96, -0.96],
        "bz":    [STANCE["bz"],  -0.99, -0.47, -0.28, -0.26, -0.26, -0.26],
        "fx":    [STANCE["fx"],   0.00,  0.00,  0.00,  0.00,  0.00,  0.00],
        "fy":    [STANCE["fy"],  -0.99, -0.47, -0.28, -0.26, -0.26, -0.26],
        "fz":    [STANCE["fz"],   0.15,  0.88,  0.96,  0.96,  0.96,  0.96],
    },
    "loft": {
        "turn":  [STANCE["turn"], -72, -50, -24,   0,  16,  12],
        "sturn": [STANCE["sturn"], -14, -12,   8,  16,  20,  14],
        "lean":  [STANCE["lean"],  10,  16,  10,   2,  -6,  -2],
        "drop":  [STANCE["drop"], 0.08, 0.14, 0.12, 0.08, 0.05, 0.07],
        "shift": [STANCE["shift"], -0.02, 0.16, 0.28, 0.28, 0.28, 0.26],
        "px":    [STANCE["px"],  -0.02, -0.02, -0.02,  0.00,  0.02,  0.02],
        # Braced front stride to get under the ball and launch it
        "lx":    [STANCE["lx"],  -0.02, -0.02, -0.02, -0.02, -0.02, -0.02],
        "ly":    [0.0,            0.10,  0.00,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.38,  0.76,  0.78,  0.78,  0.78,  0.76],
        "lyaw":  [STANCE["lyaw"],  -52,   -26,   -22,   -18,   -16,   -18],
        "rx":    [STANCE["rx"],   0.00,  0.00,  0.00,  0.00,  0.00,  0.00],
        "ry":    [0.0,            0.00,  0.00,  0.01,  0.02,  0.03,  0.02],
        "rz":    [STANCE["rz"],  -0.20, -0.20, -0.20, -0.18, -0.18, -0.18],
        "ryaw":  [STANCE["ryaw"],  -88,   -80,   -74,   -66,   -60,   -64],
        # High backlift -> full upward swing -> very high finish
        "gx":    [STANCE["gx"],  -0.28, -0.18, -0.12, -0.04,  0.08,  0.06],
        "gy":    [STANCE["gy"],   1.24,  0.98,  1.02,  1.44,  1.72,  1.64],
        "gz":    [STANCE["gz"],   0.12,  0.42,  0.56,  0.68,  0.42,  0.44],
        "bx":    [STANCE["bx"],  -0.10, -0.04,  0.00,  0.06,  0.18,  0.16],
        "by":    [STANCE["by"],   0.68, -0.68, -0.84,  0.48,  0.96,  0.97],
        "bz":    [STANCE["bz"],  -0.73, -0.73,  0.54,  0.88, -0.22, -0.14],
        "fx":    [STANCE["fx"],   0.00,  0.00,  0.00,  0.00,  0.00,  0.00],
        "fy":    [STANCE["fy"],  -0.73, -0.73,  0.54,  0.88, -0.22, -0.14],
        "fz":    [STANCE["fz"],  -0.68,  0.68,  0.84, -0.48, -0.96, -0.98],
    },
}

PREVIEW_FRAMES = (0, 5, 9, 13, 20, 29)
FINGER_CURL = (
    ("index", (1.15, 1.45, 1.05)),
    ("middle", (1.15, 1.45, 1.05)),
    ("ring", (1.15, 1.45, 1.05)),
    ("pinky", (1.10, 1.40, 1.00)),
)


def catmull(ts, vs, t):
    """Smooth key interpolation (Catmull-Rom through the key poses: no stops at keys, natural ease)."""
    if t <= ts[0]:
        return vs[0]
    if t >= ts[-1]:
        return vs[-1]
    i = max(j for j in range(len(ts) - 1) if ts[j] <= t)
    t0, t1 = ts[i], ts[i + 1]
    u = (t - t0) / (t1 - t0)
    p0, p1, p2, p3 = vs[max(0, i - 1)], vs[i], vs[i + 1], vs[min(len(vs) - 1, i + 2)]
    return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3)


def G(x, y, z):
    """Game character frame -> Blender world (character faces -Y, left = +X, up = +Z)."""
    return Vector((x, -z, y))


def empty(name):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.rotation_mode = "QUATERNION"
    return o


def build(preview_dir: str | None = None):
    src = PUBLIC_ASSETS_DIR / "batter.glb"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src))
    scene = bpy.context.scene
    scene.render.fps = FPS
    arm = next(o for o in scene.objects if o.type == "ARMATURE")

    # Drop legacy generated batter clips (Idle_Stance, Shot_Straight..Shot_Loft, Celebrate — never played at runtime
    # and vulnerable to truncation on re-export, matching anim_bowl.py) and any importer ArmatureAction* helpers.
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    if arm.animation_data:
        for tr in list(arm.animation_data.nla_tracks):
            arm.animation_data.nla_tracks.remove(tr)
    arm.animation_data_create()
    arm.animation_data.action = None
    keep_actions: set[bpy.types.Action] = set()

    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")

    def reset_pose():
        for pb in arm.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.matrix_basis = Matrix.Identity(4)
        bpy.context.view_layer.update()

    reset_pose()
    W, Wi = arm.matrix_world, arm.matrix_world.inverted()
    bone = lambda n: arm.pose.bones[n]
    rest = {pb.name: (W @ pb.matrix).copy() for pb in arm.pose.bones}
    rest_rot = {n: m.to_quaternion().to_matrix() for n, m in rest.items()}

    foot_y = 0.5 * (rest["foot_l"].to_translation().z + rest["foot_r"].to_translation().z)
    arm_len = {
        s: (
            (rest[f"lowerarm_{s}"].to_translation() - rest[f"upperarm_{s}"].to_translation()).length
            + (rest[f"hand_{s}"].to_translation() - rest[f"lowerarm_{s}"].to_translation()).length
        )
        for s in "lr"
    }
    palm_off_rest = {
        "l": rest["Socket_BatGrip_L"].to_translation() - rest["hand_l"].to_translation(),
        "r": rest["Socket_BatGrip"].to_translation() - rest["hand_r"].to_translation(),
    }

    # Anatomical hand rest bases: columns = (wrist->knuckles, pinky->index, cross).
    hand_basis_rest: dict[str, Matrix] = {}
    finger_curl_quats: dict[str, Quaternion] = {}
    for s in "lr":
        w_pos = rest[f"hand_{s}"].to_translation()
        idx_pos = rest[f"index_01_{s}"].to_translation()
        mid_pos = rest[f"middle_01_{s}"].to_translation()
        pnk_pos = rest[f"pinky_01_{s}"].to_translation()
        fwd = (mid_pos - w_pos).normalized()
        rad = idx_pos - pnk_pos
        rad = (rad - fwd * rad.dot(fwd)).normalized()
        palm = fwd.cross(rad).normalized() if s == "l" else rad.cross(fwd).normalized()
        z_col = fwd.cross(rad).normalized()
        hand_basis_rest[s] = Matrix((fwd, rad, z_col)).transposed()
        curl_axis_w = fwd.cross(palm).normalized()
        for fname, angles in FINGER_CURL:
            for seg, ang in enumerate(angles, start=1):
                bn = f"{fname}_{seg:02d}_{s}"
                if bn in rest:
                    axis_local = (rest[bn].to_quaternion().inverted() @ curl_axis_w).normalized()
                    finger_curl_quats[bn] = Matrix.Rotation(ang, 3, axis_local).to_quaternion()
        for seg, ang in ((2, 0.55), (3, 0.45)):
            bn = f"thumb_{seg:02d}_{s}"
            if bn in rest:
                axis_local = (rest[bn].to_quaternion().inverted() @ curl_axis_w).normalized()
                finger_curl_quats[bn] = Matrix.Rotation(ang, 3, axis_local).to_quaternion()

    def setup_ik():
        """IK handles for hands & feet, pole targets for elbows & knees, and world rotation controls on hands & feet."""
        names = ("hand_r", "hand_l", "foot_r", "foot_l", "pole_arm_r", "pole_arm_l", "pole_leg_r", "pole_leg_l")
        handles = {n: empty(n) for n in names}
        for side in "rl":
            c = bone(f"lowerarm_{side}").constraints.new("IK")
            c.target, c.pole_target, c.chain_count, c.pole_angle = handles[f"hand_{side}"], handles[f"pole_arm_{side}"], 2, -math.pi / 2
            c = bone(f"calf_{side}").constraints.new("IK")
            c.target, c.pole_target, c.chain_count, c.pole_angle = handles[f"foot_{side}"], handles[f"pole_leg_{side}"], 2, -math.pi / 2
            r = bone(f"hand_{side}").constraints.new("COPY_ROTATION")
            r.target, r.target_space, r.owner_space = handles[f"hand_{side}"], "WORLD", "WORLD"
            rf = bone(f"foot_{side}").constraints.new("COPY_ROTATION")
            rf.target, rf.target_space, rf.owner_space = handles[f"foot_{side}"], "WORLD", "WORLD"
        return handles

    def rot_about(name, R, offset=Vector()):
        """Rotate a bone (world space) about its head by R and move it by offset; parents must be posed first."""
        pb = bone(name)
        bpy.context.view_layer.update()
        Mw = W @ pb.matrix
        h = Mw.to_translation()
        pb.matrix = Wi @ (Matrix.Translation(h + offset) @ R.to_4x4() @ Matrix.Translation(-h) @ Mw)
        bpy.context.view_layer.update()

    def bake_clip(name, frame_end, handles):
        """Bake IK + constraints to plain bone keys, then remove handles and helper actions."""
        bpy.ops.pose.select_all(action="SELECT")
        bpy.ops.nla.bake(
            frame_start=0, frame_end=frame_end, only_selected=False, visual_keying=True,
            clear_constraints=True, use_current_action=False, bake_types={"POSE"},
        )
        act = arm.animation_data.action
        act.name = name
        act.use_fake_user = True
        keep_actions.add(act)
        arm.animation_data.action = None
        for o in handles.values():
            bpy.data.objects.remove(o, do_unlink=True)
        for a in list(bpy.data.actions):
            if a not in keep_actions:
                bpy.data.actions.remove(a)
        return act

    baked_actions: list[tuple[str, bpy.types.Action]] = []
    for shot_name, channels in SHOTS.items():
        clip_name = f"Shot_{shot_name}"
        reset_pose()
        tg = setup_ik()
        for f in range(END_FRAME + 1):
            t = f / FPS
            v = {k: catmull(T, vals, t) for k, vals in channels.items()}
            scene.frame_set(f)
            for pb in arm.pose.bones:
                pb.matrix_basis = Matrix.Identity(4)
            bpy.context.view_layer.update()

            # Torso: pelvis turn + forward lean, spine overlap turn, head tracks the ball / shot.
            hips = Matrix.Rotation(v["turn"] * D2R, 3, "Z") @ Matrix.Rotation(v["lean"] * D2R, 3, "X")
            rot_about("pelvis", hips, G(v["px"], -v["drop"], v["shift"]))
            rot_about("spine_02", Matrix.Rotation(v["sturn"] * 0.5 * D2R, 3, "Z"))
            rot_about("spine_03", Matrix.Rotation(v["sturn"] * 0.5 * D2R, 3, "Z"))
            total_turn = v["turn"] + v["sturn"]
            head_undo = 0.85 if total_turn <= 0 else 0.65
            rot_about(
                "Head",
                Matrix.Rotation(-total_turn * head_undo * D2R, 3, "Z") @ Matrix.Rotation(-v["lean"] * 0.55 * D2R, 3, "X"),
            )

            # Feet (clamped >= foot_y so shoes never dip below the turf) and knee poles aligned with toes.
            ly = max(foot_y, foot_y + v["ly"])
            ry = max(foot_y, foot_y + v["ry"])
            lyaw, ryaw = v["lyaw"] * D2R, v["ryaw"] * D2R
            tg["foot_l"].location = G(v["lx"], ly, v["lz"])
            tg["foot_r"].location = G(v["rx"], ry, v["rz"])
            knee_h_l = 0.30 if v["drop"] > 0.32 else 0.55
            knee_h_r = 0.16 if v["drop"] > 0.32 else 0.55
            tg["pole_leg_l"].location = G(v["lx"] + math.sin(lyaw) * 0.8, knee_h_l, v["lz"] + math.cos(lyaw) * 0.8)
            tg["pole_leg_r"].location = G(v["rx"] + math.sin(ryaw) * 0.8, knee_h_r, v["rz"] + math.cos(ryaw) * 0.8)
            tg["foot_l"].rotation_quaternion = (Matrix.Rotation(lyaw, 3, "Z") @ rest_rot["foot_l"]).to_quaternion()
            # Back foot tilts slightly forward onto toes when heel lifts or during deep sweep crouch.
            r_heel_pitch = min(0.45, max(0.0, (ry - foot_y) * 8.0 + (0.25 if v["drop"] > 0.32 else 0.0)))
            tg["foot_r"].rotation_quaternion = (
                Matrix.Rotation(ryaw, 3, "Z") @ Matrix.Rotation(r_heel_pitch, 3, "X") @ rest_rot["foot_r"]
            ).to_quaternion()

            # Bat handle axis and face normal (both hands stay HANDLE_GAP apart along the handle).
            blade_g = Vector((v["bx"], v["by"], v["bz"]))
            if blade_g.length < 1e-6:
                blade_g = Vector((0.0, -1.0, 0.0))
            blade_g.normalize()
            face_g = Vector((v["fx"], v["fy"], v["fz"]))
            face_g = face_g - blade_g * face_g.dot(blade_g)
            if face_g.length < 1e-6:
                face_g = Vector((0.0, 0.0, 1.0)) - blade_g * blade_g.z
            face_g.normalize()

            bat_up_b = G(-blade_g.x, -blade_g.y, -blade_g.z).normalized()
            bat_face_b = G(face_g.x, face_g.y, face_g.z).normalized()
            z_col = bat_face_b.cross(bat_up_b).normalized()
            b_target = Matrix((bat_face_b, bat_up_b, z_col)).transposed()

            dR = {s: b_target @ hand_basis_rest[s].inverted() for s in "lr"}
            palm_top = G(v["gx"], v["gy"], v["gz"])
            palm_bot = palm_top - bat_up_b * HANDLE_GAP

            # Ensure both wrists stay inside comfortable arm reach by pulling the grip pair together if needed.
            bpy.context.view_layer.update()
            shl = (W @ bone("upperarm_l").matrix).to_translation()
            shr = (W @ bone("upperarm_r").matrix).to_translation()
            sh_mid = (shl + shr) * 0.5
            for _ in range(4):
                wl = palm_top - (dR["l"] @ palm_off_rest["l"])
                wr = palm_bot - (dR["r"] @ palm_off_rest["r"])
                ex_l = (wl - shl).length - arm_len["l"] * 0.96
                ex_r = (wr - shr).length - arm_len["r"] * 0.96
                if ex_l <= 0.0 and ex_r <= 0.0:
                    break
                if ex_l >= ex_r:
                    pull_dir = (shl - wl).normalized()
                    step = ex_l + 0.002
                else:
                    pull_dir = (shr - wr).normalized()
                    step = ex_r + 0.002
                # Blend toward shoulder midpoint so the grip never oscillates between shoulders.
                corr = (pull_dir * 0.7 + (sh_mid - (palm_top + palm_bot) * 0.5).normalized() * 0.3).normalized() * step
                palm_top = palm_top + corr
                palm_bot = palm_top - bat_up_b * HANDLE_GAP

            tg["hand_l"].location = palm_top - (dR["l"] @ palm_off_rest["l"])
            tg["hand_r"].location = palm_bot - (dR["r"] @ palm_off_rest["r"])
            tg["hand_l"].rotation_quaternion = (dR["l"] @ rest_rot["hand_l"]).to_quaternion()
            tg["hand_r"].rotation_quaternion = (dR["r"] @ rest_rot["hand_r"]).to_quaternion()
            # Natural batting elbow poles: front (left) elbow up/forward, bottom (right) elbow out/down/back.
            tg["pole_arm_l"].location = shl + G(0.45, -0.18, 0.55)
            tg["pole_arm_r"].location = shr + G(-0.65, -0.45, -0.35)

            # Curl fingers firmly around the handle.
            for bn, q in finger_curl_quats.items():
                bone(bn).rotation_quaternion = q
                bone(bn).keyframe_insert("rotation_quaternion", frame=f)

            for o in tg.values():
                o.keyframe_insert("location", frame=f)
            for n in ("hand_l", "hand_r", "foot_l", "foot_r"):
                tg[n].keyframe_insert("rotation_quaternion", frame=f)
            for n in ("pelvis", "spine_02", "spine_03", "Head"):
                bone(n).keyframe_insert("rotation_quaternion", frame=f)
                bone(n).keyframe_insert("location", frame=f)

        act = bake_clip(clip_name, END_FRAME, tg)
        baked_actions.append((clip_name, act))

    for name, act in baked_actions:
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 0, act)
        act.use_fake_user = False
    arm.animation_data.action = None
    bpy.ops.object.mode_set(mode="OBJECT")

    # Verify baked palm-socket separation across all frames and optionally render side-view previews with a proxy bat.
    stats = _verify_and_preview(arm, baked_actions, preview_dir)

    out = export_scene_glb(
        PUBLIC_ASSETS_DIR / "batter.glb",
        export_animations=True,
        export_apply=False,
        export_animation_mode="ACTIONS",
    )
    summary = ", ".join(f"{name}({END_FRAME + 1}f, err={err * 1000:.1f}mm)" for name, err in stats)
    print(f"[anim_bat] baked {len(baked_actions)} clips: {summary} -> {out}")
    return out


def _make_preview_bat() -> bpy.types.Object:
    """Temporary proxy cricket bat for preview renders (deleted before GLB export)."""
    bm = bmesh.new()
    # Blade: Z in [-0.78, -0.12], width X = 0.108, thickness Y = 0.036 (face toward -Y).
    bmesh.ops.create_cube(
        bm, size=1.0,
        matrix=Matrix.Translation((0.0, 0.0, -0.45)) @ Matrix.Diagonal((0.108, 0.036, 0.66, 1.0)),
    )
    # Handle: Z in [-0.12, +0.18], radius 0.015.
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=10,
        radius1=0.015, radius2=0.016, depth=0.30,
        matrix=Matrix.Translation((0.0, 0.0, 0.03)),
    )
    mesh = bpy.data.meshes.new("__PreviewBat")
    bm.to_mesh(mesh)
    bm.free()
    mat = bpy.data.materials.new("__PreviewBatMat")
    mat.diffuse_color = (0.82, 0.68, 0.45, 1.0)
    mesh.materials.append(mat)
    obj = bpy.data.objects.new("__PreviewBat", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def _place_preview_bat(bat_obj: bpy.types.Object, arm: bpy.types.Object) -> float:
    """Orient and place the preview bat from the two palm sockets (exact same logic as stadium.ts).
    Returns the palm-socket distance in metres."""
    W = arm.matrix_world
    p_top = (W @ arm.pose.bones["Socket_BatGrip_L"].matrix).to_translation()
    p_bot = (W @ arm.pose.bones["Socket_BatGrip"].matrix).to_translation()
    sep = (p_top - p_bot).length
    if sep < 1e-5:
        return sep
    y_axis = (p_top - p_bot) / sep  # handle UP
    z_axis = (W @ arm.pose.bones["middle_01_l"].matrix).to_translation() - (W @ arm.pose.bones["hand_l"].matrix).to_translation()
    z_axis = z_axis - y_axis * z_axis.dot(y_axis)
    if z_axis.length < 1e-5:
        z_axis = Vector((0.0, -1.0, 0.0)) - y_axis * (-y_axis.y)
    z_axis.normalize()
    x_axis = y_axis.cross(z_axis).normalized()
    # Proxy bat local axes: +X = width, -Y = hitting face (+z_axis), +Z = handle UP (+y_axis).
    rot = Matrix((x_axis, -z_axis, y_axis)).transposed().to_4x4()
    origin = p_top - y_axis * 0.06
    bat_obj.matrix_world = Matrix.Translation(origin) @ rot
    return sep


def _verify_and_preview(arm, baked_actions, preview_dir: str | None) -> list[tuple[str, float]]:
    prev_use_nla = arm.animation_data.use_nla
    arm.animation_data.use_nla = False
    scene = bpy.context.scene

    bat_obj = _make_preview_bat() if preview_dir else None
    cam = None
    if preview_dir:
        os.makedirs(preview_dir, exist_ok=True)
        scene.render.engine = "BLENDER_WORKBENCH"
        scene.display.shading.light = "STUDIO"
        scene.render.resolution_x, scene.render.resolution_y = 360, 420
        cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
        scene.collection.objects.link(cam)
        scene.camera = cam
        # View from the off side (-X) so the side-on right-handed batter's chest, hands and bat face the camera.
        cam.location = Vector((-4.8, -0.35, 1.05))
        cam.rotation_euler = (Vector((0.0, -0.35, 0.92)) - cam.location).to_track_quat("-Z", "Y").to_euler()

    W = arm.matrix_world
    stats: list[tuple[str, float]] = []
    for clip_name, action in baked_actions:
        arm.animation_data.action = action
        max_err = 0.0
        for f in range(END_FRAME + 1):
            scene.frame_set(f)
            bpy.context.view_layer.update()
            p_top = (W @ arm.pose.bones["Socket_BatGrip_L"].matrix).to_translation()
            p_bot = (W @ arm.pose.bones["Socket_BatGrip"].matrix).to_translation()
            max_err = max(max_err, abs((p_top - p_bot).length - HANDLE_GAP))
        stats.append((clip_name, max_err))

        if preview_dir and bat_obj is not None:
            shot_slug = clip_name.removeprefix("Shot_")
            for f in PREVIEW_FRAMES:
                if f > END_FRAME:
                    continue
                scene.frame_set(f)
                bpy.context.view_layer.update()
                _place_preview_bat(bat_obj, arm)
                scene.render.filepath = os.path.join(preview_dir, f"shot_{shot_slug}_{f:02d}.png")
                bpy.ops.render.render(write_still=True)

    arm.animation_data.action = None
    arm.animation_data.use_nla = prev_use_nla
    if cam is not None:
        cam_data = cam.data
        bpy.data.objects.remove(cam, do_unlink=True)
        bpy.data.cameras.remove(cam_data)
    if bat_obj is not None:
        bat_mesh = bat_obj.data
        bat_mats = list(bat_mesh.materials)
        bpy.data.objects.remove(bat_obj, do_unlink=True)
        bpy.data.meshes.remove(bat_mesh)
        for m in bat_mats:
            if m and m.users == 0:
                bpy.data.materials.remove(m)
    return stats


if __name__ == "__main__":
    build(os.environ.get("CREASE_PREVIEW"))
