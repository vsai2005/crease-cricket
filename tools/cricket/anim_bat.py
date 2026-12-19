"""Hand-keyed batting animations with Catmull-Rom curves, a two-bone arm solve and foot IK.
Bakes the stance and eight shots into batter.glb. Run headless after human_batter
using tools/colab/job_batclips.py.

Stance is a 1.6 s idle loop with planted feet, a weight shift, a knee dip and a small waggle of the raised bat.
Shots (all 1.0 s at 50 fps, identical stance at t = 0.0 s, backlift and trigger step around 0.17 s, ball contact at
exactly 0.42 s / frame 21, athletic follow-through ending near a balanced finish):
  "Shot_straight"  front-foot straight drive (0.56 m stride, head over the ball, bat vertical, high finish)
  "Shot_cover"     front-foot cover drive (stride toward off side, bat angled to cover, high finish)
  "Shot_pull"      back-foot pull (weight back, horizontal bat across the body, finish over the front shoulder)
  "Shot_sweep"     sweep (low front/back knee near the ground, horizontal bat, finish round to leg)
  "Shot_defend"    forward defence (soft hands, bat angled down beside the front pad, held still after contact)
  "Shot_loft"      lofted drive (high backlift, full swing, very high finish)
  "Shot_cut"       back-foot square cut (weight back, horizontal bat down through off, high finish)
  "Shot_backdefend" back-foot defence (tall, bat vertical and close, held still after contact)

Character frame used for the keys (same as the game's poses.ts, right-handed batter):
  +x = character's left (leg side), -x = character's right (off side), +y = up, +z = forward (toward the bowler).
Blender: character faces -Y, character's left = +X, up = +Z, so (x, y, z)_game -> (x, -z, y)_blender.
The bat pose is authored by the blade and face channels. Both hands solve to that pose.
"""
from __future__ import annotations

import json
import math
import os
from pathlib import Path
import sys
from typing import NamedTuple

try:
    from tools.cricket.common import PUBLIC_ASSETS_DIR, export_scene_glb
except ModuleNotFoundError:
    from common import PUBLIC_ASSETS_DIR, export_scene_glb
from validate_assets import read_document

GRIP = json.loads(Path(__file__).with_name("batting_grip.json").read_text(encoding="utf-8"))
TOP_PALM_Y = GRIP["handleEnd"] - GRIP["gloveHalfWidth"] - GRIP["gloveClearance"]
FPS = 50  # Sample the authored contact directly and export it as a glTF key.
DURATION_S = 1.0
END_FRAME = int(round(DURATION_S * FPS))
STANCE_END_FRAME = 80
D2R = math.pi / 180
HANDLE_GAP = GRIP["spacing"]

# Shared key times (s): stance, backlift, stride/downswing, contact (0.42 s), mid follow-through, peak finish, balanced finish.
T = [0.0, 0.17, 0.30, 0.42, 0.56, 0.74, 1.0]

# Shared stance (t = 0.0 s), drawn from photographs of batters waiting for the ball (docs/GRAPHICS_V2.md): side-on, feet
# 44 cm apart, knees soft, chest over the toes with a rounded back, hands together in front of the back thigh, and the bat
# held up behind them, above the stumps. Until 2026-12-19 the batter stood upright with the toe of the bat on the turf.
STANCE = {
    "turn": -80, "sturn": -6, "lean": 34, "drop": 0.095, "shift": 0.01, "px": 0.02,
    "lx": 0.0, "ly": 0.0, "lz": 0.26, "lyaw": -72, "lheel": 0.0,
    "rx": 0.0, "ry": 0.0, "rz": -0.18, "ryaw": -92, "rheel": 0.0,
    "gx": -0.28, "gy": 0.84, "gz": 0.02,
    "bx": -0.17, "by": 0.34, "bz": -0.92,
    "fx": 0.60, "fy": -0.75, "fz": -0.39,  # wrists above the handle, on the body side
}
# The forward lean is shared down the back, so it curves like a spine instead of tipping over at the hips.
LEAN_SHARE = {"pelvis": 0.50, "spine_02": 0.28, "spine_03": 0.22}

# Per-shot channel tables aligned with T.
# Angles in degrees; positions in metres (game character frame); ly/ry are height offsets above rest ankle height.
# (bx, by, bz) = blade direction (hands -> toe); (fx, fy, fz) = bat hitting face normal.
# The back-foot trigger at T[1] is 5 cm toward off (-X) and 4 cm back (-Z) from stance.
SHOTS: dict[str, dict[str, list[float]]] = {
    "straight": {
        "turn":  [STANCE["turn"], -68, -52, -32, -18,  -4,  -8],
        "sturn": [STANCE["sturn"], -12, -12, 2, 10, 14, 10],
        "lean": [STANCE["lean"], 24, 32, 36, 30, 20, 20],
        "drop": [STANCE["drop"], 0.1, 0.2, 0.265, 0.24, 0.2, 0.2],
        "shift": [STANCE["shift"], 0, 0.26, 0.46, 0.49, 0.49, 0.47],
        "px":    [STANCE["px"],  -0.02, -0.04, -0.05, -0.04, -0.02, -0.02],
        # Compact front-foot stride; back foot anchored after the trigger, heel lifts slightly in follow-through
        "lx":    [STANCE["lx"],  -0.02, -0.05, -0.05, -0.05, -0.05, -0.05],
        "ly":    [0.0,            0.08,  0.00,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.34,  0.73,  0.78,  0.78,  0.78,  0.77],
        "lyaw":  [STANCE["lyaw"],  -52,   -28,   -26,   -24,   -22,   -24],
        "rx":    [STANCE["rx"],  -0.05, -0.05, -0.05, -0.05, -0.05, -0.05],
        "ry": [STANCE["ry"], 0, 0, 0, 0, 0, 0],
        "rz":    [STANCE["rz"],  -0.22, -0.22, -0.22, -0.22, -0.22, -0.22],
        "ryaw":  [STANCE["ryaw"],  -88,   -82,   -78,   -74,   -70,   -72],
        # Top-hand palm target (Socket_BatGrip_L)
        "gx":    [STANCE["gx"],  -0.28, -0.18, -0.16, -0.10, -0.04, -0.06],
        "gy":    [STANCE["gy"],   1.14,  1.00,  0.86,  1.18,  1.48,  1.42],
        "gz":    [STANCE["gz"],   0.16,  0.48,  0.74,  0.84,  0.72,  0.70],
        # Blade direction: backlift high behind -> vertical at contact -> full arc to high finish
        "bx":    [STANCE["bx"],  -0.08, -0.04,  0.00,  0.00,  0.12,  0.10],
        "by":    [STANCE["by"],   0.60, -0.62, -0.99,  0.05,  0.90,  0.85],
        "bz":    [STANCE["bz"],  -0.80, -0.78,  0.14,  1.00,  0.42,  0.52],
        "fx":    [STANCE["fx"],  -0.25,  0.00,  0.00,  0.00,  0.00,  0.00],
        "fy":    [STANCE["fy"],  -0.80, -0.78,  0.14,  1.00,  0.42,  0.52],
        "fz":    [STANCE["fz"],  -0.60,  0.62,  0.99, -0.05, -0.90, -0.85],
        "rheel": [STANCE["rheel"], 0, 14, 44, 56, 58, 54],
        "lheel": [STANCE["lheel"], 0, 0, 0, 0, 0, 0],
    },
    "cover": {
        "turn":  [STANCE["turn"], -68, -46, -26,  -8,   6,   2],
        "sturn": [STANCE["sturn"], -12, -12, 2, 12, 16, 12],
        "lean": [STANCE["lean"], 24, 32, 35, 28, 19, 20],
        "drop": [STANCE["drop"], 0.1, 0.2, 0.262, 0.24, 0.2, 0.2],
        "shift": [STANCE["shift"], 0, 0.26, 0.43, 0.46, 0.46, 0.44],
        "px":    [STANCE["px"],  -0.04, -0.12, -0.16, -0.16, -0.14, -0.14],
        # Stride out toward the off side (-X) toward the pitch of the cover drive
        "lx":    [STANCE["lx"],  -0.10, -0.28, -0.34, -0.34, -0.34, -0.32],
        "ly":    [0.0,            0.08,  0.00,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.37,  0.79,  0.82,  0.82,  0.82,  0.80],
        "lyaw":  [STANCE["lyaw"],  -56,   -46,   -46,   -44,   -42,   -44],
        "rx":    [STANCE["rx"],  -0.05, -0.05, -0.05, -0.05, -0.05, -0.05],
        "ry": [STANCE["ry"], 0, 0, 0, 0, 0, 0],
        "rz":    [STANCE["rz"],  -0.22, -0.22, -0.22, -0.22, -0.22, -0.22],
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
        "rheel": [STANCE["rheel"], 0, 14, 42, 56, 60, 56],
        "lheel": [STANCE["lheel"], 0, 0, 0, 0, 0, 0],
    },
    "pull": {
        "turn":  [STANCE["turn"], -74, -40,   8,  34,  54,  46],
        "sturn": [STANCE["sturn"], -14, -16,  10,  18,  20,  14],
        "lean": [STANCE["lean"], 22, 14, 12, 8, 4, 8],
        "drop": [STANCE["drop"], 0.1, 0.12, 0.13, 0.11, 0.09, 0.1],
        "shift": [STANCE["shift"], -0.06, -0.12, -0.14, -0.12, -0.10, -0.10],
        "px":    [STANCE["px"],   0.02,  0.04,  0.06,  0.08,  0.08,  0.06],
        # Weight shifts back onto back (right) foot; front foot opens toward leg side
        "lx":    [STANCE["lx"],   0.04,  0.06,  0.08,  0.08,  0.08,  0.06],
        "ly":    [0.0,            0.08,  0.00,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.24,  0.20,  0.20,  0.20,  0.20,  0.22],
        "lyaw":  [STANCE["lyaw"],  -52,   -28,   -12,    10,    22,    18],
        "rx":    [STANCE["rx"],  -0.05, -0.09, -0.09, -0.09, -0.09, -0.09],
        "ry":    [0.0,            0.04,  0.00,  0.00,  0.00,  0.02,  0.01],
        "rz":    [STANCE["rz"],  -0.22, -0.39, -0.40, -0.40, -0.40, -0.40],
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
        "rheel": [STANCE["rheel"], 0, 0, 0, 0, 0, 0],
        "lheel": [STANCE["lheel"], 6, 22, 30, 34, 30, 24],
    },
    "sweep": {
        "turn":  [STANCE["turn"], -66, -36,   0,  24,  42,  36],
        "sturn": [STANCE["sturn"], -10, -12,   8,  16,  18,  14],
        "lean": [STANCE["lean"], 28, 34, 36, 34, 30, 28],
        "drop":  [STANCE["drop"], 0.18, 0.40, 0.46, 0.46, 0.43, 0.40],
        "shift": [STANCE["shift"], 0.08, 0.20, 0.24, 0.24, 0.24, 0.24],
        "px":    [STANCE["px"],  -0.02, -0.04, -0.04,  0.00,  0.02,  0.02],
        # Deep kneeling sweep: front knee bent low near the turf, back knee dropped down behind
        "lx":    [STANCE["lx"],  -0.06, -0.12, -0.12, -0.12, -0.12, -0.12],
        "ly":    [0.0,            0.06,  0.00,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.46,  0.78,  0.80,  0.80,  0.80,  0.80],
        "lyaw":  [STANCE["lyaw"],  -52,   -40,   -36,   -28,   -22,   -26],
        "rx":    [STANCE["rx"],  -0.05, -0.05, -0.05, -0.05, -0.05, -0.05],
        "ry":    [0.0,            0.02,  0.04,  0.04,  0.04,  0.04,  0.03],
        "rz":    [STANCE["rz"],  -0.22, -0.22, -0.22, -0.22, -0.22, -0.22],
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
        "rheel": [STANCE["rheel"], 0, 0, 0, 0, 0, 0],
        "lheel": [STANCE["lheel"], 0, 0, 0, 0, 0, 0],
    },
    "defend": {
        "turn":  [STANCE["turn"], -64, -54, -46, -48, -48, -48],
        "sturn": [STANCE["sturn"],  -6,  -4,  -2,  -2,  -2,  -2],
        "lean": [STANCE["lean"], 26, 34, 38, 38, 37, 36],
        "drop": [STANCE["drop"], 0.11, 0.2, 0.255, 0.25, 0.25, 0.245],
        "shift": [STANCE["shift"], 0, 0.26, 0.42, 0.42, 0.42, 0.41],
        "px":    [STANCE["px"],  -0.02, -0.04, -0.05, -0.05, -0.05, -0.05],
        # Controlled forward stride; held still after contact
        "lx":    [STANCE["lx"],  -0.02, -0.04, -0.04, -0.04, -0.04, -0.04],
        "ly":    [0.0,            0.06,  0.00,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.38,  0.77,  0.80,  0.80,  0.80,  0.80],
        "lyaw":  [STANCE["lyaw"],  -52,   -36,   -34,   -34,   -34,   -34],
        "rx":    [STANCE["rx"],  -0.05, -0.05, -0.05, -0.05, -0.05, -0.05],
        "ry": [STANCE["ry"], 0, 0, 0, 0, 0, 0],
        "rz":    [STANCE["rz"],  -0.22, -0.22, -0.22, -0.22, -0.22, -0.22],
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
        "rheel": [STANCE["rheel"], 0, 12, 34, 36, 36, 36],
        "lheel": [STANCE["lheel"], 0, 0, 0, 0, 0, 0],
    },
    "loft": {
        "turn":  [STANCE["turn"], -72, -50, -24,   0,  16,  12],
        "sturn": [STANCE["sturn"], -14, -12,   8,  16,  20,  14],
        "lean": [STANCE["lean"], 22, 26, 20, 8, -2, 2],
        "drop": [STANCE["drop"], 0.1, 0.17, 0.175, 0.17, 0.155, 0.15],
        "shift": [STANCE["shift"], -0.02, 0.18, 0.32, 0.35, 0.37, 0.35],
        "px":    [STANCE["px"],  -0.02, -0.02, -0.02,  0.00,  0.02,  0.02],
        # Braced front stride to get under the ball and launch it
        "lx":    [STANCE["lx"],  -0.02, -0.02, -0.02, -0.02, -0.02, -0.02],
        "ly":    [0.0,            0.10,  0.00,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.38,  0.70,  0.70,  0.70,  0.70,  0.70],
        "lyaw":  [STANCE["lyaw"],  -52,   -26,   -22,   -18,   -16,   -18],
        "rx":    [STANCE["rx"],  -0.05, -0.05, -0.05, -0.05, -0.05, -0.05],
        "ry": [STANCE["ry"], 0, 0, 0, 0, 0, 0],
        "rz":    [STANCE["rz"],  -0.22, -0.22, -0.22, -0.22, -0.22, -0.22],
        "ryaw":  [STANCE["ryaw"],  -88,   -80,   -74,   -66,   -60,   -64],
        # High backlift -> full upward swing -> very high finish
        "gx":    [STANCE["gx"],  -0.28, -0.18, -0.12, -0.04,  0.08,  0.06],
        "gy":    [STANCE["gy"],   1.24,  0.98,  1.02,  1.41,  1.66,  1.59],
        "gz":    [STANCE["gz"],   0.12,  0.42,  0.56,  0.68,  0.42,  0.44],
        "bx":    [STANCE["bx"],  -0.10, -0.04,  0.00,  0.06,  0.18,  0.16],
        "by":    [STANCE["by"],   0.68, -0.68, -0.84,  0.48,  0.96,  0.97],
        "bz":    [STANCE["bz"],  -0.73, -0.73,  0.54,  0.88, -0.22, -0.14],
        "fx":    [STANCE["fx"],   0.00,  0.00,  0.00,  0.00,  0.00,  0.00],
        "fy":    [STANCE["fy"],  -0.73, -0.73,  0.54,  0.88, -0.22, -0.14],
        "fz":    [STANCE["fz"],  -0.68,  0.68,  0.84, -0.48, -0.96, -0.98],
        "rheel": [STANCE["rheel"], 0, 10, 30, 48, 58, 52],
        "lheel": [STANCE["lheel"], 0, 0, 0, 0, 0, 0],
    },
    "cut": {
        "turn":  [STANCE["turn"], -76, -68, -49, -38, -32, -40],
        "sturn": [STANCE["sturn"], -12, -16,  -4,  10,  15,  10],
        "lean": [STANCE["lean"], 22, 18, 18, 16, 12, 14],
        "drop": [STANCE["drop"], 0.09, 0.12, 0.14, 0.12, 0.09, 0.1],
        "shift": [STANCE["shift"], -0.06, -0.19, -0.23, -0.21, -0.19, -0.19],
        "px":    [STANCE["px"],  -0.03, -0.13, -0.16, -0.16, -0.14, -0.14],
        # Back foot goes deep and across toward off; the front foot stays light.
        "lx":    [STANCE["lx"],   0.00, -0.03, -0.03, -0.03, -0.03, -0.03],
        "ly":    [0.0,            0.00,  0.02,  0.02,  0.01,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.22,  0.17,  0.17,  0.17,  0.17,  0.17],
        "lyaw":  [STANCE["lyaw"],  -68,   -62,   -58,   -51,   -48,   -50],
        "rx":    [STANCE["rx"],  -0.05, -0.23, -0.23, -0.23, -0.23, -0.23],
        "ry":    [0.0,            0.04,  0.00,  0.00,  0.00,  0.00,  0.00],
        "rz":    [STANCE["rz"],  -0.22, -0.45, -0.45, -0.45, -0.45, -0.45],
        "ryaw":  [STANCE["ryaw"],  -86,   -78,   -76,   -76,   -76,   -76],
        # Hands come down from a high pickup, then travel through off and finish high.
        "gx":    [STANCE["gx"],  -0.30, -0.34, -0.40, -0.48, -0.39, -0.35],
        "gy":    [STANCE["gy"],   1.31,  1.29,  1.13,  1.12,  1.46,  1.40],
        "gz":    [STANCE["gz"],  -0.07, -0.06, -0.02, -0.02, -0.07, -0.03],
        # Nearly horizontal blade at contact; the hitting face is angled down toward square off.
        "bx":    [STANCE["bx"],  -0.12,  0.10, -0.26, -0.98, -0.42, -0.44],
        "by":    [STANCE["by"],   0.60,  0.27, -0.17,  0.01,  0.75,  0.68],
        "bz":    [STANCE["bz"],  -0.80,  0.96,  0.95,  0.20, -0.51, -0.58],
        "fx":    [STANCE["fx"],  -0.40, -0.98, -0.96, -0.21,  0.22,  0.24],
        "fy":    [STANCE["fy"],  -0.73, -0.14, -0.18, -0.24, -0.47, -0.49],
        "fz":    [STANCE["fz"],  -0.55,  0.14, -0.30, -0.94, -0.85, -0.84],
        "rheel": [STANCE["rheel"], 0, 0, 0, 0, 0, 0],
        "lheel": [STANCE["lheel"], 4, 16, 24, 24, 20, 18],
    },
    "backdefend": {
        "turn":  [STANCE["turn"], -76, -69, -65, -65, -65, -65],
        "sturn": [STANCE["sturn"],  -8,  -6,  -3,  -3,  -3,  -3],
        "lean": [STANCE["lean"], 20, 15, 14, 14, 14, 14],
        "drop":  [STANCE["drop"], 0.06, 0.06, 0.07, 0.07, 0.07, 0.07],
        "shift": [STANCE["shift"], -0.06, -0.19, -0.23, -0.23, -0.23, -0.23],
        "px":    [STANCE["px"],  -0.03, -0.10, -0.13, -0.13, -0.13, -0.13],
        # Step back and across, stay tall over the back pad, then hold the contact pose.
        "lx":    [STANCE["lx"],   0.00, -0.02, -0.02, -0.02, -0.02, -0.02],
        "ly":    [0.0,            0.00,  0.02,  0.00,  0.00,  0.00,  0.00],
        "lz":    [STANCE["lz"],   0.22,  0.16,  0.16,  0.16,  0.16,  0.16],
        "lyaw":  [STANCE["lyaw"],  -68,   -64,   -62,   -62,   -62,   -62],
        "rx":    [STANCE["rx"],  -0.05, -0.20, -0.20, -0.20, -0.20, -0.20],
        "ry":    [0.0,            0.04,  0.00,  0.00,  0.00,  0.00,  0.00],
        "rz":    [STANCE["rz"],  -0.22, -0.41, -0.41, -0.41, -0.41, -0.41],
        "ryaw":  [STANCE["ryaw"],  -86,   -80,   -78,   -78,   -78,   -78],
        # Compact hands and an upright dead bat, with the face to the bowler.
        "gx":    [STANCE["gx"],  -0.27, -0.28, -0.31, -0.31, -0.31, -0.31],
        "gy":    [STANCE["gy"],   1.12,  1.19,  1.23,  1.23,  1.23,  1.23],
        "gz":    [STANCE["gz"],  -0.04, -0.02,  0.04,  0.04,  0.04,  0.04],
        "bx":    [STANCE["bx"],  -0.06, -0.07,  0.00,  0.00,  0.00,  0.00],
        "by":    [STANCE["by"],   0.18, -0.88, -1.00, -1.00, -1.00, -1.00],
        "bz":    [STANCE["bz"],  -0.98, -0.47,  0.00,  0.00,  0.00,  0.00],
        "fx":    [STANCE["fx"],   0.00,  0.00,  0.00,  0.00,  0.00,  0.00],
        "fy":    [STANCE["fy"],  -0.98, -0.47,  0.00,  0.00,  0.00,  0.00],
        "fz":    [STANCE["fz"],  -0.18,  0.88,  1.00,  1.00,  1.00,  1.00],
        "rheel": [STANCE["rheel"], 0, 0, 0, 0, 0, 0],
        "lheel": [STANCE["lheel"], 4, 14, 18, 18, 18, 18],
    },
}

# Show each authored shot key at the nearest baked frame, including the trigger and held finish.
PREVIEW_FRAMES = tuple(math.floor(t * FPS + 0.5) for t in T)
CLIPS = {
    "Stance": (None, STANCE_END_FRAME),
    **{f"Shot_{shot}": (channels, END_FRAME) for shot, channels in SHOTS.items()},
}
# A shared second-slip pickup. Keep all downswing/contact/finish keys from the original shot tables.
for channels in SHOTS.values():
    by, bz = channels["by"][1], channels["bz"][1]
    pickup_y = max(0.42, by / math.hypot(by, bz))
    horizontal = math.sqrt(1 - pickup_y * pickup_y)
    azimuth = 22 * D2R
    channels["bx"][1], channels["by"][1], channels["bz"][1] = (
        -horizontal * math.sin(azimuth), pickup_y, -horizontal * math.cos(azimuth)
    )


def hand_angles(top):
    return GRIP["topAngle" if top else "bottomAngle"] * D2R


def hand_frame(up, face, top):
    outside = face.cross(up)
    angle = hand_angles(top)
    fingers = outside * math.cos(angle) + face * math.sin(angle)
    palm = fingers.cross(up) * (1 if top else -1)
    offset = up * (TOP_PALM_Y - (0 if top else HANDLE_GAP)) - palm * GRIP["palmRadius"]
    return fingers, palm, offset


def basis(fingers, palm):
    return Matrix((fingers, palm.cross(fingers), palm)).transposed()


def catmull(ts, vs, t, *, preserve_holds=False):
    """Smooth key interpolation, with zero tangents at the edges of authored holds when requested."""
    if t <= ts[0]:
        return vs[0]
    if t >= ts[-1]:
        return vs[-1]
    i = max(j for j in range(len(ts) - 1) if ts[j] <= t)
    t0, t1 = ts[i], ts[i + 1]
    u = (t - t0) / (t1 - t0)
    p0, p1, p2, p3 = vs[max(0, i - 1)], vs[i], vs[i + 1], vs[min(len(vs) - 1, i + 2)]
    if preserve_holds and p1 == p2:
        return p1
    m1 = 0 if preserve_holds and p0 == p1 else (p2 - p0) * 0.5
    m2 = 0 if preserve_holds and p2 == p3 else (p3 - p1) * 0.5
    delta = p2 - p1
    return p1 + m1 * u + (3 * delta - 2 * m1 - m2) * u ** 2 + (-2 * delta + m1 + m2) * u ** 3


class Vec(NamedTuple):
    x: float
    y: float
    z: float

    def __add__(self, other):
        return Vec(self.x + other.x, self.y + other.y, self.z + other.z)

    def __neg__(self):
        return self * -1

    def __sub__(self, other):
        return self + -other

    def __mul__(self, s):
        return Vec(self.x * s, self.y * s, self.z * s)

    def dot(self, other):
        return self.x * other.x + self.y * other.y + self.z * other.z

    def cross(self, other):
        return Vec(self.y * other.z - self.z * other.y, self.z * other.x - self.x * other.z,
                   self.x * other.y - self.y * other.x)

    @property
    def length(self):
        return math.hypot(*self)

    def normalized(self):
        return self * (1 / self.length)

    def angle(self, other):
        return math.atan2(self.cross(other).length, self.dot(other))

    def rotate(self, axis, angle):
        c, s = math.cos(angle), math.sin(angle)
        return self * c + axis.cross(self) * s + axis * (axis.dot(self) * (1 - c))


X = Vec(1, 0, 0)
Y = Vec(0, 1, 0)
Z = Vec(0, 0, 1)
TOP_GLOVE_JOINTS = ("thumb_01", "thumb_02", "thumb_03", "index_01", "index_02", "index_03", "pinky_01")
ARM_POLES = {"l": Vec(*GRIP["topElbowPole"]), "r": Vec(*GRIP["bottomElbowPole"])}


def sample_channels(channels, t):
    if channels is None:
        phase = t * FPS / STANCE_END_FRAME
        shift = math.sin(phase * math.tau)
        lift = shift ** 2
        waggle = math.sin(phase * math.pi) ** 2 * math.sin(phase * math.tau * 2)
        dip = math.sin(phase * math.pi) ** 8
        return {
            **STANCE,
            "shift": STANCE["shift"] + 0.018 * shift,
            "drop": STANCE["drop"] + 0.014 * dip,
            "lean": STANCE["lean"] + 1.2 * dip,
            "gy": STANCE["gy"] + 0.014 * lift - 0.010 * dip,
            "gz": STANCE["gz"] + 0.010 * lift,
            "by": STANCE["by"] + 0.085 * waggle,
            "bx": STANCE["bx"] + 0.035 * waggle,
        }
    hold_finish = channels is SHOTS["backdefend"]
    return {k: catmull(T, vals, t, preserve_holds=hold_finish or k in ("rx", "rz")) for k, vals in channels.items()}


def bat_target(v, t, shot):
    blade = Vec(v["bx"], v["by"], v["bz"])
    if blade.length < 1e-6:
        raise ValueError(f"{shot}: degenerate blade direction at {t:.3f} s")
    up = -blade.normalized()
    face = radial(Vec(v["fx"], v["fy"], v["fz"]), up)
    if face.length < 1e-6:
        raise ValueError(f"{shot}: degenerate bat face at {t:.3f} s")
    face = face.normalized()
    if shot in SHOTS and 0 < t < T[3]:
        pickup = t / T[1] if t <= T[1] else (T[3] - t) / (T[3] - T[1])
        face = face.rotate(up, -28 * D2R * pickup * pickup * (3 - 2 * pickup))
    origin = Vec(v["gx"], v["gy"], v["gz"]) - up * GRIP["physicsGripY"]
    return origin, up, face


def stance_bat_heights(origin, up, face):
    """Height of the blade's lowest edge at the toe, and where it passes over the stumps (0.56 m behind the batter)."""
    toe = origin - up * 0.780
    k = max(0.0, min(1.0, (origin.z + 0.56) / max(1e-6, origin.z - toe.z)))
    return tuple((origin + (toe - origin) * q).y - 0.055 * abs(up.cross(face).y) - 0.02 for q in (1, k))


def check_stance_bat(heights):
    """The bat waits above the bails (0.72 m) and never touches the stumps or the turf."""
    toe, stumps = (min(column) for column in zip(*heights))
    if toe < 0.85 or stumps < 0.80:
        raise RuntimeError(f"The raised bat is too low in the stance: toe {toe:.3f} m, over the stumps {stumps:.3f} m")
    return {"toe_min": toe, "over_stumps_min": stumps}


def radial(vector, axis):
    return vector - axis * vector.dot(axis)


def reach_adjustment(shoulders, wrists, arm_lengths):
    directions = {side: wrists[side] - shoulders[side] for side in wrists}
    excess = {side: direction.length - (sum(arm_lengths[side]) - 0.005) for side, direction in directions.items()}
    side = max(excess, key=excess.get)
    if excess[side] < 0.001:
        return None
    return directions[side].normalized() * excess[side]


def limb_lengths(rest):
    return {side: tuple((rest[f"{child}_{side}"] - rest[f"{parent}_{side}"]).length
                        for parent, child in (("upperarm", "lowerarm"), ("lowerarm", "hand"))) for side in "lr"}


def solve_arm(shoulder, target, pole, lengths):
    upper, lower = lengths
    direction = (target - shoulder).normalized()
    distance = min(upper + lower - 0.001, max(abs(upper - lower) + 0.001, (target - shoulder).length))
    along = (upper * upper - lower * lower + distance * distance) / (2 * distance)
    bend = math.sqrt(max(0, upper * upper - along * along))
    elbow = shoulder + direction * along + elbow_perpendicular(pole, direction) * bend
    return elbow, shoulder + direction * distance


def elbow_perpendicular(pole, direction):
    perp = radial(pole, direction)
    if perp.length < 1e-4:
        perp = radial(Y if abs(direction.y) < 0.9 else Z, direction)
    return perp.normalized()


def grip_metrics(origin, up, face, pos, thumb_angle):
    palms = []
    hands = []
    sockets = []
    for side, top in (("l", True), ("r", False)):
        socket = pos("Socket_BatGrip_L" if top else "Socket_BatGrip")
        fingers = (pos(f"middle_01_{side}") - pos(f"hand_{side}")).normalized()
        across = pos(f"index_01_{side}") - pos(f"pinky_01_{side}")
        web = radial(fingers.cross(across).normalized(), up)
        palms.append(web if top else -web)
        sockets.append(socket)
        hands.append({
            "radial_m": radial(socket - origin, up).length,
            "v_deg": math.degrees(math.atan2(web.dot(face.cross(up)), web.dot(-face))),
            "thumb_rotation_deg": math.degrees(thumb_angle(side)),
            "thumb_end_radius_m": radial(pos(f"thumb_03_{side}") - origin, up).length,
            "seat_error_m": (socket - origin - hand_frame(up, face, top)[2]).length,
        })
    top_joint = max((pos(f"{joint}_l") - origin).dot(up) for joint in TOP_GLOVE_JOINTS)
    return {
        "spacing_m": (sockets[0] - sockets[1]).dot(up),
        "opposition_deg": math.degrees(palms[0].angle(palms[1])),
        "glove_clearance_m": GRIP["handleEnd"] - top_joint - GRIP["glovePadding"],
        "top": hands[0], "bottom": hands[1],
    }


def grip_passes(m):
    return (.08 <= m["spacing_m"] <= .10 and 140 <= m["opposition_deg"] <= 180
            and .01 <= m["glove_clearance_m"] <= .03 and 15 <= m["top"]["v_deg"] <= 45
            and 5 <= m["bottom"]["v_deg"] <= 35 and all(
                g["radial_m"] <= .025 and g["seat_error_m"] <= .01 and g["thumb_end_radius_m"] <= .035
                and g["thumb_rotation_deg"] >= math.degrees(GRIP["thumbOppositionMin"])
                for g in (m["top"], m["bottom"])))


def hand_axes(rest, side):
    fingers = (rest[f"middle_01_{side}"] - rest[f"hand_{side}"]).normalized()
    across = rest[f"index_01_{side}"] - rest[f"pinky_01_{side}"]
    palm = fingers.cross(across).normalized() * (1 if side == "l" else -1)
    return fingers, palm


def thumb_direction(fingers, palm, side):
    up = palm.cross(fingers) * (1 if side == "l" else -1)
    forward, axial, inward = GRIP["thumbDirection"]
    return (fingers * forward + up * axial + palm * inward).normalized()


def curl_amount(side, shot, finger):
    if side == "l":
        return 1
    if shot in ("defend", "backdefend"):
        if finger == "ring":
            return GRIP["defenceRing"]
        if finger == "pinky":
            return GRIP["defencePinky"]
    return GRIP["bottomPressure"]


def _rest_joints(path):
    """Resolve the GLB's rest joint transforms (glTF coordinates are the game frame)."""
    doc, _ = read_document(path)
    joints = {index for skin in doc["skins"] for index in skin["joints"]}
    rest = {}

    def visit(index, parent_to_world):
        node = doc["nodes"][index]
        matrix = node.get("matrix")
        if matrix is None:
            q = node.get("rotation", (0, 0, 0, 1))
            axis, w = Vec(*q[:3]), q[3]
            scale = Vec(*node.get("scale", (1, 1, 1)))
            offset = Vec(*node.get("translation", (0, 0, 0)))
            cols = [unit + (axis.cross(unit) * w + axis.cross(axis.cross(unit))) * 2 for unit in (X, Y, Z)]
            x, y, z = (col * s for col, s in zip(cols, scale))
        else:
            x, y, z, offset = (Vec(*matrix[i:i+3]) for i in (0, 4, 8, 12))

        def to_world(v):
            return parent_to_world(offset + x * v.x + y * v.y + z * v.z)

        if index in joints:
            rest[node["name"]] = to_world(Vec(0, 0, 0))
        for child in node.get("children", ()):
            visit(child, to_world)

    for index in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        visit(index, lambda v: v)
    return rest


def _analytic_grip(rest, arm_lengths, v, t, shot):
    origin, up, face = bat_target(v, t, shot)
    shoulders, wrists, frames = {}, {}, {}
    pelvis = rest["pelvis"]

    def torso(pos):
        relative = (pos - pelvis).rotate(X, v["lean"] * LEAN_SHARE["pelvis"] * D2R).rotate(Y, v["turn"] * D2R)
        return pelvis + Vec(v["px"], -v["drop"], v["shift"]) + relative

    spine2 = torso(rest["spine_02"])
    half_turn = v["sturn"] * D2R / 2
    across = X.rotate(Y, v["turn"] * D2R)
    across3 = across.rotate(Y, half_turn)

    def upper(name):
        bent = (torso(rest[name]) - spine2).rotate(across, v["lean"] * LEAN_SHARE["spine_02"] * D2R)
        return spine2 + bent.rotate(Y, half_turn)

    spine3 = upper("spine_03")
    for side, top in (("l", True), ("r", False)):
        bent = (upper(f"upperarm_{side}") - spine3).rotate(across3, v["lean"] * LEAN_SHARE["spine_03"] * D2R)
        shoulders[side] = spine3 + bent.rotate(Y, half_turn)
        fwd, palm = hand_axes(rest, side)
        fingers, normal, offset = hand_frame(up, face, top)
        frames[side] = (fwd, palm, fingers, normal)
        socket = "Socket_BatGrip_L" if top else "Socket_BatGrip"
        wrists[side] = origin + offset - _reframe(rest[socket] - rest[f"hand_{side}"], *frames[side])

    reach_before = {side: (wrists[side] - shoulder).length - sum(arm_lengths[side]) for side, shoulder in shoulders.items()}
    for _ in range(12):
        move = reach_adjustment(shoulders, wrists, arm_lengths)
        if move is None:
            break
        shoulders = {side: shoulder + move for side, shoulder in shoulders.items()}

    posed, thumb_angles = {}, {}
    for side, shoulder in shoulders.items():
        _, wrist = solve_arm(shoulder, wrists[side], ARM_POLES[side], arm_lengths[side])
        posed[f"hand_{side}"] = wrist
        fwd, palm, _, _ = frames[side]
        for joint in ("middle_01", "index_01", "pinky_01", "thumb_01"):
            name = f"{joint}_{side}"
            posed[name] = wrist + _reframe(rest[name] - rest[f"hand_{side}"], *frames[side])
        socket = "Socket_BatGrip_L" if side == "l" else "Socket_BatGrip"
        posed[socket] = wrist + _reframe(rest[socket] - rest[f"hand_{side}"], *frames[side])

        curl_axis = fwd.cross(palm)
        angle = 0
        for j in (1, 2):
            a, b = f"index_{j:02d}_{side}", f"index_{j+1:02d}_{side}"
            angle += GRIP["fingerCurl"]["index"][j - 1] * curl_amount(side, shot, "index")
            posed[b] = posed[a] + _reframe((rest[b] - rest[a]).rotate(curl_axis, angle), *frames[side])

        a, b, c = (f"thumb_{j:02d}_{side}" for j in (1, 2, 3))
        neutral = (rest[b] - rest[a]).normalized()
        direction = thumb_direction(fwd, palm, side)
        angle = thumb_angles[side] = neutral.angle(direction)
        posed[b] = posed[a] + _reframe(direction * (rest[b] - rest[a]).length, *frames[side])
        opposed = (rest[c] - rest[b]).rotate(neutral.cross(direction).normalized(), angle)
        flexed = opposed.rotate(palm.cross(direction).normalized(), GRIP["thumbFlexion"][0])
        posed[c] = posed[b] + _reframe(flexed, *frames[side])

    return grip_metrics(origin, up, face, posed.__getitem__, thumb_angles.__getitem__), reach_before


def _reframe(vector, old_fwd, old_palm, fwd, palm):
    return fwd * vector.dot(old_fwd) + palm.cross(fwd) * vector.dot(old_palm.cross(old_fwd)) + palm * vector.dot(old_palm)


def selftest():
    assert len(SHOTS) == 8 and T[1] == 0.17 and T[3] == 0.42 and all(a < b for a, b in zip(T, T[1:]))
    assert math.isclose(T[3] * FPS, round(T[3] * FPS))
    assert len(CLIPS) == 9 and "Stance" in CLIPS
    rest = _rest_joints(PUBLIC_ASSETS_DIR / "batter.glb")
    arm_lengths = limb_lengths(rest)
    start = sample_channels(None, 0)
    end = sample_channels(None, STANCE_END_FRAME / FPS)
    assert all(math.isclose(start[k], value, abs_tol=1e-9) and math.isclose(end[k], value, abs_tol=1e-9)
               for k, value in STANCE.items())
    for clip_name, (channels, end_frame) in CLIPS.items():
        shot = clip_name.removeprefix("Shot_")
        if channels is not None:
            assert channels.keys() == STANCE.keys()
            assert all(len(v) == len(T) for v in channels.values())
            assert all(channels[k][0] == value for k, value in STANCE.items())
            assert math.isclose(channels["rx"][1] - STANCE["rx"], -0.05)
            assert math.isclose(channels["rz"][1] - STANCE["rz"], -0.04)
        times = sorted(set(T if channels is not None else ()) | {f / (FPS * 4) for f in range(end_frame * 4 + 1)})
        max_seat = max_reach = 0.0
        toe_heights = []
        for t in times:
            pose = sample_channels(channels, t)
            m, reach = _analytic_grip(rest, arm_lengths, pose, t, shot)
            if not grip_passes(m) or abs(m["spacing_m"] - HANDLE_GAP) >= .01:
                raise RuntimeError(f"{clip_name}: analytic grip failed at {t:.3f} s: {json.dumps(m)}")
            if channels is None:
                assert all(pose[k] == STANCE[k] for k in ("lx", "ly", "lz", "lyaw", "lheel", "rx", "ry", "rz", "ryaw", "rheel"))
                toe_heights.append(stance_bat_heights(*bat_target(pose, t, shot)))
            elif shot in ("straight", "cover", "sweep", "defend", "loft") and t >= T[1]:
                assert all(pose[k] == channels[k][1] for k in ("rx", "rz"))
            elif shot == "backdefend" and t >= T[3]:
                assert all(pose[k] == values[3] for k, values in channels.items())
            max_seat = max(max_seat, m["top"]["seat_error_m"], m["bottom"]["seat_error_m"])
            max_reach = max(max_reach, *reach.values())
            if t == (0 if channels is None else T[3]):
                contact_reach = reach["r"]
        if channels is None:
            print("Stance: planted feet and matching endpoints", check_stance_bat(toe_heights))
        print(f"{clip_name}: {len(times)} samples passed, max seat error {max_seat * 1000:.3f} mm, "
              f"max unadjusted overreach {max_reach * 1000:.1f} mm, "
              f"bottom wrist excess at {'stance' if channels is None else 'contact'} {contact_reach * 1000:+.1f} mm")


def G(x, y, z):
    """Game character frame -> Blender world (character faces -Y, left = +X, up = +Z)."""
    return Vector((x, -z, y))


def to_game(v):
    return Vec(v.x, v.z, -v.y)


def empty(name):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.rotation_mode = "QUATERNION"
    return o


def build(preview_dir: str | None = None):
    global bmesh, bpy, Matrix, Quaternion, Vector
    import bmesh
    import bpy
    from mathutils import Matrix, Quaternion, Vector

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
    rest_pos = {name: m.translation for name, m in rest.items()}
    arm_lengths = limb_lengths(rest_pos)
    leg_lengths = {side: (rest_pos[f"calf_{side}"] - rest_pos[f"thigh_{side}"]).length
                   + (rest_pos[f"foot_{side}"] - rest_pos[f"calf_{side}"]).length for side in "lr"}
    palm_off_rest = {
        "l": rest["Socket_BatGrip_L"].to_translation() - rest["hand_l"].to_translation(),
        "r": rest["Socket_BatGrip"].to_translation() - rest["hand_r"].to_translation(),
    }

    hand_basis_rest = {}
    finger_axes = {}
    thumbs = {}
    rest_fingers = {}
    for side in "lr":
        fwd, palm = hand_axes(rest_pos, side)
        hand_basis_rest[side] = basis(fwd, palm)
        rest_fingers[side] = rest_rot[f"hand_{side}"].inverted() @ fwd
        for finger in GRIP["fingerCurl"]:
            for joint in range(1, 4):
                name = f"{finger}_{joint:02d}_{side}"
                finger_axes[name] = rest_rot[name].inverted() @ fwd.cross(palm)
        direction = thumb_direction(fwd, palm, side)
        cmc = f"thumb_01_{side}"
        neutral_axis = rest_rot[cmc] @ Vector((0, 1, 0))
        opposition = neutral_axis.rotation_difference(direction)
        # Change the CMC in its rest coordinate frame. Express distal hinges in the new opposed frame.
        rest_cmc = rest_rot[cmc].to_quaternion()
        thumbs[cmc] = rest_cmc.inverted() @ opposition @ rest_cmc
        flex = palm.cross(direction).normalized()
        for joint in range(2, 4):
            name = f"thumb_{joint:02d}_{side}"
            opposed = opposition @ rest_rot[name].to_quaternion()
            thumbs[name] = Quaternion(opposed.inverted() @ flex, GRIP["thumbFlexion"][joint - 2])

    def setup_ik():
        """Feet still use Blender's IK. The arms use the same two-bone geometry as the runtime."""
        names = ("foot_r", "foot_l", "pole_leg_r", "pole_leg_l")
        handles = {n: empty(n) for n in names}
        for side in "rl":
            c = bone(f"calf_{side}").constraints.new("IK")
            c.target, c.pole_target, c.chain_count, c.pole_angle = handles[f"foot_{side}"], handles[f"pole_leg_{side}"], 2, -math.pi / 2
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

    def solve_pose_arm(side, shoulder, target, want):
        upper, lower, hand = (f"{part}_{side}" for part in ("upperarm", "lowerarm", "hand"))
        elbow, wrist = solve_arm(to_game(shoulder), to_game(target), ARM_POLES[side], arm_lengths[side])
        for name, child, dest in ((upper, lower, G(*elbow)), (lower, hand, G(*wrist))):
            head = (W @ bone(name).matrix).translation
            current = (W @ bone(child).matrix).translation - head
            rot_about(name, current.rotation_difference(dest - head).to_matrix())

        # Share roll before keying so the local quaternion curves are baked together.
        lower_world = W @ bone(lower).matrix
        neutral = lower_world.to_quaternion() @ (rest_rot[lower].inverted() @ rest_rot[hand]).to_quaternion()
        fwd = rest_fingers[side]
        neutral = (neutral @ fwd).rotation_difference(want @ fwd) @ neutral
        delta = want @ neutral.inverted()
        axis = (G(*wrist) - lower_world.translation).normalized()
        twist = 2 * math.atan2(axis.dot(Vector((delta.x, delta.y, delta.z))), delta.w)
        twist = math.atan2(math.sin(twist), math.cos(twist))
        share = max(-80 * D2R, min(80 * D2R, twist * GRIP["forearmShare"]))
        rot_about(lower, Quaternion(axis, share).to_matrix())
        head = (W @ bone(hand).matrix).translation
        bone(hand).matrix = Wi @ (Matrix.Translation(head) @ want.to_matrix().to_4x4())
        bpy.context.view_layer.update()

    baked_actions: list[tuple[str, bpy.types.Action, int]] = []
    for clip_name, (channels, end_frame) in CLIPS.items():
        shot_name = clip_name.removeprefix("Shot_")
        reset_pose()
        tg = setup_ik()
        previous_rotations = {}
        leg_excess = {"l": -9.0, "r": -9.0}
        for f in range(end_frame + 1):
            t = f / FPS
            v = sample_channels(channels, t)
            scene.frame_set(f)
            for pb in arm.pose.bones:
                pb.matrix_basis = Matrix.Identity(4)
            bpy.context.view_layer.update()

            # Torso: pelvis turn + forward lean, spine overlap turn, head tracks the ball / shot.
            lean = {name: v["lean"] * share * D2R for name, share in LEAN_SHARE.items()}
            hips = Matrix.Rotation(v["turn"] * D2R, 3, "Z") @ Matrix.Rotation(lean["pelvis"], 3, "X")
            rot_about("pelvis", hips, G(v["px"], -v["drop"], v["shift"]))
            half_turn = Matrix.Rotation(v["sturn"] * 0.5 * D2R, 3, "Z")
            across = Matrix.Rotation(v["turn"] * D2R, 3, "Z") @ Vector((1, 0, 0))
            rot_about("spine_02", half_turn @ Matrix.Rotation(lean["spine_02"], 3, across))
            rot_about("spine_03", half_turn @ Matrix.Rotation(lean["spine_03"], 3, half_turn @ across))
            head = W @ bone("Head").matrix
            rot_about("Head", (rest["Head"].to_quaternion() @ head.to_quaternion().inverted()).to_matrix())

            # Feet (clamped >= foot_y so shoes never dip below the turf) and knee poles aligned with toes. A raised heel
            # turns the foot about the ball, which stays planted, and the toes stay flat.
            for side in "lr":
                yaw = Matrix.Rotation(v[f"{side}yaw"] * D2R, 3, "Z")
                lift = max(0.0, v[f"{side}y"])
                pitch = v[f"{side}heel"] * D2R
                if side == "r" and v["drop"] > 0.32:        # the sweep kneels on the back leg
                    pitch = max(pitch, min(0.45, lift * 8.0 + 0.25))
                tilt = Matrix.Rotation(pitch, 3, "X")
                from_ball = rest_pos[f"foot_{side}"] - rest_pos[f"ball_{side}"]
                ankle = G(v[f"{side}x"], foot_y + lift, v[f"{side}z"])
                if v[f"{side}heel"]:
                    ankle += yaw @ (tilt @ from_ball - from_ball)
                tg[f"foot_{side}"].location = ankle
                tg[f"foot_{side}"].rotation_quaternion = (yaw @ tilt @ rest_rot[f"foot_{side}"]).to_quaternion()
                hinge = rest_rot[f"ball_{side}"].inverted() @ Vector((1, 0, 0))
                toes = bone(f"ball_{side}")
                toes.rotation_quaternion = Quaternion(hinge, -v[f"{side}heel"] * D2R)
                toes.keyframe_insert("rotation_quaternion", frame=f)
                knee_h = (0.30 if side == "l" else 0.16) if v["drop"] > 0.32 else 0.55
                toward = yaw @ Vector((0, -0.8, 0))
                tg[f"pole_leg_{side}"].location = G(v[f"{side}x"], knee_h, v[f"{side}z"]) + toward
                hip = (W @ bone(f"thigh_{side}").matrix).translation
                leg_excess[side] = max(leg_excess[side], (ankle - hip).length - leg_lengths[side])

            origin, bat_up_b, bat_face_b = (G(*value) for value in bat_target(v, t, shot_name))
            wrist_targets = {}
            hand_rotations = {}
            for side in "lr":
                fingers, palm, offset = hand_frame(bat_up_b, bat_face_b, side == "l")
                delta = basis(fingers, palm) @ hand_basis_rest[side].inverted()
                wrist = origin + offset - delta @ palm_off_rest[side]
                wrist_targets[side] = wrist
                hand_rotations[side] = (delta @ rest_rot[f"hand_{side}"]).to_quaternion()

            # Keep the authored bat path, including at contact. Move the body if a wrist exceeds arm reach.
            shoulders = {side: (W @ bone(f"upperarm_{side}").matrix).translation for side in "lr"}
            for _ in range(12):
                move = reach_adjustment(shoulders, wrist_targets, arm_lengths)
                if move is None:
                    break
                rot_about("pelvis", Matrix.Identity(3), move)
                shoulders = {side: (W @ bone(f"upperarm_{side}").matrix).translation for side in "lr"}

            for side in "lr":
                solve_pose_arm(side, shoulders[side], wrist_targets[side], hand_rotations[side])
            for name, q in thumbs.items():
                bone(name).rotation_quaternion = q
                bone(name).keyframe_insert("rotation_quaternion", frame=f)
            for side in "lr":
                for finger, angles in GRIP["fingerCurl"].items():
                    amount = curl_amount(side, shot_name, finger)
                    for joint, angle in enumerate(angles, 1):
                        name = f"{finger}_{joint:02d}_{side}"
                        bone(name).rotation_quaternion = Quaternion(finger_axes[name], angle * amount)
                        bone(name).keyframe_insert("rotation_quaternion", frame=f)

            for o in tg.values():
                o.keyframe_insert("location", frame=f)
            for n in ("foot_l", "foot_r"):
                tg[n].keyframe_insert("rotation_quaternion", frame=f)
            moving_bones = ("pelvis", "spine_02", "spine_03", "Head", *(
                f"{part}_{side}" for side in "lr" for part in ("upperarm", "lowerarm", "hand")))
            for n in moving_bones:
                pb = bone(n)
                q = pb.rotation_quaternion.copy()
                if n in previous_rotations and q.dot(previous_rotations[n]) < 0:
                    q.negate()
                pb.rotation_quaternion = q
                previous_rotations[n] = q
                pb.keyframe_insert("rotation_quaternion", frame=f)
                pb.keyframe_insert("location", frame=f)

        print(f"[anim_bat] {clip_name}: leg reach left {-leg_excess['l'] * 1000:.0f} mm, right {-leg_excess['r'] * 1000:.0f} mm")
        if max(leg_excess.values()) > 0.005:  # an over-stretched leg drags its planted shoe along the turf
            raise RuntimeError(f"{clip_name}: a foot target is out of the leg's reach")
        act = bake_clip(clip_name, end_frame, tg)
        baked_actions.append((clip_name, act, end_frame))

    for name, act, _ in baked_actions:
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
    document, _ = read_document(out)
    exported = sorted(clip["name"] for clip in document.get("animations", []))
    if exported != sorted(CLIPS):
        raise RuntimeError(f"Unexpected exported batter clips: {exported}")
    for clip in document["animations"]:
        name = clip["name"]
        inputs = [document["accessors"][sampler["input"]] for sampler in clip["samplers"]]
        start = min(accessor["min"][0] for accessor in inputs)
        end = max(accessor["max"][0] for accessor in inputs)
        if abs(start) > 1e-4 or abs(end - CLIPS[name][1] / FPS) > 1e-4:
            raise RuntimeError(f"{name}: unexpected exported time range {start:.4f}..{end:.4f} s")
    summary = ", ".join(f"{name}({CLIPS[name][1] + 1}f, err={err * 1000:.1f}mm)" for name, err in stats)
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
    # Handle and butt match the dimensions in equipment.py.
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=10,
        radius1=0.015, radius2=0.016, depth=GRIP["handleEnd"] + 0.100,
        matrix=Matrix.Translation((0.0, 0.0, (GRIP["handleEnd"] - 0.100) * 0.5)),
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


def _hand_bat_frame(arm):
    W = arm.matrix_world
    pos = lambda name: (W @ arm.pose.bones[name].matrix).translation
    fingers = (pos("middle_01_l") - pos("hand_l")).normalized()
    palm = fingers.cross(pos("index_01_l") - pos("pinky_01_l")).normalized()
    up = palm.cross(fingers).normalized()
    face = Quaternion(up, -hand_angles(True)) @ -palm
    origin = pos("Socket_BatGrip_L") - hand_frame(up, face, True)[2]
    return origin, up, face


def _place_preview_bat(bat_obj: bpy.types.Object, arm: bpy.types.Object):
    """Recover the clip's bat from the anatomical hand frame, matching the runtime."""
    origin, up, face = _hand_bat_frame(arm)
    rot = Matrix((up.cross(face), -face, up)).transposed().to_4x4()
    bat_obj.matrix_world = Matrix.Translation(origin) @ rot


def _grip_metrics(arm):
    origin, up, face = _hand_bat_frame(arm)
    W = arm.matrix_world

    def pos(name):
        return (W @ arm.pose.bones[name].matrix).translation

    def thumb_angle(side):
        thumb = arm.pose.bones[f"thumb_01_{side}"].matrix_basis.to_quaternion()
        return min(thumb.angle, math.tau - thumb.angle)

    return grip_metrics(origin, up, face, pos, thumb_angle)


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
    evidence = {}
    for clip_name, action, end_frame in baked_actions:
        arm.animation_data.action = action
        max_err = 0.0
        is_stance = clip_name == "Stance"
        toe_heights = []
        for f in range(end_frame + 1):
            scene.frame_set(f)
            bpy.context.view_layer.update()
            p_top = (W @ arm.pose.bones["Socket_BatGrip_L"].matrix).to_translation()
            p_bot = (W @ arm.pose.bones["Socket_BatGrip"].matrix).to_translation()
            get = lambda n: (W @ arm.pose.bones[n].matrix).translation
            fingers = (get("middle_01_l") - get("hand_l")).normalized()
            palm = fingers.cross(get("index_01_l") - get("pinky_01_l")).normalized()
            up = palm.cross(fingers)
            max_err = max(max_err, abs((p_top - p_bot).dot(up) - HANDLE_GAP))
            if is_stance:
                toe_heights.append(stance_bat_heights(*(to_game(v) for v in _hand_bat_frame(arm))))
                m = _grip_metrics(arm)
                if not grip_passes(m):
                    raise RuntimeError(f"{clip_name}: baked grip failed at {f / FPS:.2f} s: {json.dumps(m)}")
        stats.append((clip_name, max_err))
        if max_err >= 0.01:
            raise RuntimeError(f"{clip_name}: baked palm spacing drift {max_err * 100:.2f} cm")

        sample = 0 if is_stance else T[3]
        scene.frame_set(round(sample * FPS))
        bpy.context.view_layer.update()
        m = _grip_metrics(arm)
        evidence[clip_name] = {"clip_seconds": sample, **m}
        if not grip_passes(m):
            raise RuntimeError(f"{clip_name}: baked grip failed at {sample:.2f} s: {json.dumps(m)}")
        if is_stance:
            evidence[clip_name]["bat_height_m"] = check_stance_bat(toe_heights)

        if preview_dir and bat_obj is not None:
            shot_slug = clip_name.removeprefix("Shot_")
            for f in ((0, end_frame // 4, end_frame // 2) if is_stance else PREVIEW_FRAMES):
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
    if preview_dir:
        Path(preview_dir, "grip_metrics.json").write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
    return stats


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        selftest()
    else:
        build(os.environ.get("CREASE_PREVIEW"))
