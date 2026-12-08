"""Hand-keyed umpire animations (Hitwicket-style: clear authoritative silhouettes, natural weight, smooth ease),
animated the same way as the bowler (anim_bowl.py), batter (anim_bat.py) and fielders (anim_field.py) in Blender:
IK handles on the hands and feet, Catmull-Rom key poses, baked with visual keying to plain bone keys inside
public/assets/umpire.glb. Run headless after human_players (Colab: tools/colab/job_umpclips.py).

Clips (all 30 fps; looping clips use periodic Catmull-Rom with identical first and last frames):
  "Ump_Stand"  2.00 s loop (60 f): relaxed standing, hands clasped in front, small weight shift
  "Ump_Watch"  1.00 s      (30 f): bowler's-end umpire leans forward, hands low on thighs/knees, watching delivery
  "Ump_Out"    1.20 s      (36 f): raises the right index finger high (out), holds
  "Ump_Four"   1.40 s      (42 f): sweeps the right arm across the body back and forth at waist height (boundary four)
  "Ump_Six"    1.40 s      (42 f): both arms raised straight above the head (six)
  "Ump_Wide"   1.20 s      (36 f): both arms stretched out horizontally to the sides (wide)
  "Ump_NoBall" 1.20 s      (36 f): one arm (right) stretched out horizontally (no-ball)

Character frame used for the keys (same as anim_field.py / poses.ts):
  +x = character's left, -x = character's right, +y = up, +z = forward.
Blender world: character faces -Y, character's left = +X, up = +Z, so (x, y, z)_game -> (x, -z, y)_blender.
"""
from __future__ import annotations

import math
import os
from pathlib import Path

import bpy
from mathutils import Matrix, Quaternion, Vector

try:
    from tools.cricket.common import PUBLIC_ASSETS_DIR, export_scene_glb
except ModuleNotFoundError:
    from common import PUBLIC_ASSETS_DIR, export_scene_glb

FPS = 30
D2R = math.pi / 180

# ---- Finger curl presets (anatomical curl axis computed per hand from rest bone positions) ----
FINGER_CURL = (
    ("index", (1.15, 1.45, 1.05)),
    ("middle", (1.15, 1.45, 1.05)),
    ("ring", (1.15, 1.45, 1.05)),
    ("pinky", (1.10, 1.40, 1.00)),
)

# ---- 1. Ump_Stand (2.00 s loop -> 60 frames, 0..60) ----
# Composed upright stance, hands gently clasped in front of waist, subtle breathing and gentle left-right weight shift.
STAND_END = 60
STAND_DUR = STAND_END / FPS  # 2.000 s
STAND_T = [i * STAND_DUR / 8 for i in range(9)]
STAND_K = {
    "turn":    [1.5, 1.0, -0.5, -1.5, -1.5, -1.0, 0.5, 1.5, 1.5],
    "sturn":   [-1.0, -0.5, 0.5, 1.0, 1.0, 0.5, -0.5, -1.0, -1.0],
    "lean":    [3.0, 3.5, 3.0, 2.5, 3.0, 3.5, 3.0, 2.5, 3.0],
    "roll":    [-1.0, -0.5, 0.5, 1.0, 1.0, 0.5, -0.5, -1.0, -1.0],
    "drop":    [0.016, 0.020, 0.016, 0.012, 0.016, 0.020, 0.016, 0.012, 0.016],
    "shift":   [0.00, 0.004, 0.00, -0.004, 0.00, 0.004, 0.00, -0.004, 0.00],
    "px":      [0.020, 0.012, -0.008, -0.020, -0.020, -0.012, 0.008, 0.020, 0.020],
    "hpitch":  [2.0, 2.5, 2.0, 1.5, 2.0, 2.5, 2.0, 1.5, 2.0],
    "hyaw":    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    "lx":      [0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17],
    "ly":      [0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
    "lz":      [0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02],
    "lyaw":    [10, 10, 10, 10, 10, 10, 10, 10, 10],
    "lpitch":  [0, 0, 0, 0, 0, 0, 0, 0, 0],
    "rx":      [-0.17, -0.17, -0.17, -0.17, -0.17, -0.17, -0.17, -0.17, -0.17],
    "ry":      [0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
    "rz":      [-0.02, -0.02, -0.02, -0.02, -0.02, -0.02, -0.02, -0.02, -0.02],
    "ryaw":    [-10, -10, -10, -10, -10, -10, -10, -10, -10],
    "rpitch":  [0, 0, 0, 0, 0, 0, 0, 0, 0],
    # Game-space hands: clasped calmly in front of the waist.
    "hlx":     [0.055, 0.050, 0.042, 0.038, 0.038, 0.042, 0.050, 0.055, 0.055],
    "hly":     [0.91, 0.90, 0.91, 0.92, 0.91, 0.90, 0.91, 0.92, 0.91],
    "hlz":     [0.21, 0.215, 0.21, 0.205, 0.21, 0.215, 0.21, 0.205, 0.21],
    "hrx":     [-0.038, -0.042, -0.050, -0.055, -0.055, -0.050, -0.042, -0.038, -0.038],
    "hry":     [0.91, 0.90, 0.91, 0.92, 0.91, 0.90, 0.91, 0.92, 0.91],
    "hrz":     [0.21, 0.215, 0.21, 0.205, 0.21, 0.215, 0.21, 0.205, 0.21],
    "gl":      [0.45, 0.45, 0.45, 0.45, 0.45, 0.45, 0.45, 0.45, 0.45],
    "gr":      [0.45, 0.45, 0.45, 0.45, 0.45, 0.45, 0.45, 0.45, 0.45],
}

# ---- 2. Ump_Watch (1.00 s -> 30 frames, 0..30) ----
# Bowler's-end umpire leans forward from upright stand, knees slightly bent, hands resting low on thighs/knees,
# head level and alert watching the bowler's front foot and delivery down the pitch.
WATCH_END = 30
WATCH_T = [0.00, 0.24, 0.52, 0.78, 1.00]
WATCH_K = {
    "turn":    [0, 0, 0, 0, 0],
    "sturn":   [0, 0, 0, 0, 0],
    "lean":    [3, 14, 26, 27, 26],
    "roll":    [0, 0, 0, 0, 0],
    "drop":    [0.016, 0.065, 0.135, 0.140, 0.135],
    "shift":   [0.00, 0.03, 0.06, 0.06, 0.06],
    "px":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "hpitch":  [2, 0, -4, -4.5, -4],
    "hyaw":    [0, 0, 0, 0, 0],
    "lx":      [0.17, 0.19, 0.21, 0.21, 0.21],
    "ly":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "lz":      [0.02, 0.03, 0.04, 0.04, 0.04],
    "lyaw":    [10, 12, 14, 14, 14],
    "lpitch":  [0, 0, 0, 0, 0],
    "rx":      [-0.17, -0.19, -0.21, -0.21, -0.21],
    "ry":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "rz":      [-0.02, -0.02, -0.03, -0.03, -0.03],
    "ryaw":    [-10, -12, -14, -14, -14],
    "rpitch":  [0, 0, 0, 0, 0],
    # Hands move cleanly from clasped waist to rest on the lower thighs / knees.
    "hlx":     [0.05, 0.12, 0.17, 0.17, 0.17],
    "hly":     [0.91, 0.78, 0.65, 0.64, 0.65],
    "hlz":     [0.21, 0.27, 0.31, 0.31, 0.31],
    "hrx":     [-0.05, -0.12, -0.17, -0.17, -0.17],
    "hry":     [0.91, 0.78, 0.65, 0.64, 0.65],
    "hrz":     [0.21, 0.27, 0.31, 0.31, 0.31],
    "gl":      [0.45, 0.32, 0.22, 0.22, 0.22],
    "gr":      [0.45, 0.32, 0.22, 0.22, 0.22],
}

# ---- 3. Ump_Out (1.20 s -> 36 frames, 0..36) ----
# Authoritative OUT signal: deliberate beat -> raises right arm cleanly overhead with right index finger
# extended straight up while other fingers curl into a firm fist; left arm relaxes to the side; holds steady.
OUT_END = 36
OUT_T = [0.00, 0.16, 0.34, 0.52, 0.85, 1.20]
OUT_K = {
    "turn":    [0, -2, -4, -3, -3, -3],
    "sturn":   [0, -1, -2, -1, -1, -1],
    "lean":    [3, 2, 0, -1, -1, -1],
    "roll":    [0, 1, 2, 1.5, 1.5, 1.5],
    "drop":    [0.016, 0.015, 0.012, 0.010, 0.010, 0.012],
    "shift":   [0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
    "px":      [0.00, 0.00, 0.01, 0.01, 0.01, 0.01],
    "hpitch":  [2, 1, -1, -2, -2, -2],
    "hyaw":    [0, 1, 3, 2, 2, 2],
    "lx":      [0.17, 0.17, 0.17, 0.17, 0.17, 0.17],
    "ly":      [0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
    "lz":      [0.02, 0.02, 0.02, 0.02, 0.02, 0.02],
    "lyaw":    [10, 10, 10, 10, 10, 10],
    "lpitch":  [0, 0, 0, 0, 0, 0],
    "rx":      [-0.17, -0.17, -0.17, -0.17, -0.17, -0.17],
    "ry":      [0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
    "rz":      [-0.02, -0.02, -0.02, -0.02, -0.02, -0.02],
    "ryaw":    [-10, -10, -10, -10, -10, -10],
    "rpitch":  [0, 0, 0, 0, 0, 0],
    # Shoulder-relative hands (game frame): left relaxes to left side; right lifts clearly outside the hat brim.
    "hlx":     [-0.12, -0.04, 0.05, 0.06, 0.06, 0.06],
    "hly":     [-0.50, -0.52, -0.53, -0.54, -0.54, -0.54],
    "hlz":     [0.18, 0.12, 0.06, 0.04, 0.04, 0.04],
    "hrx":     [0.12, -0.02, -0.12, -0.09, -0.09, -0.09],
    "hry":     [-0.50, -0.14, 0.34, 0.49, 0.50, 0.49],
    "hrz":     [0.18, 0.28, 0.20, 0.12, 0.12, 0.12],
    "gl":      [0.45, 0.35, 0.28, 0.25, 0.25, 0.25],
    # Right hand closes middle/ring/pinky/thumb tightly while index stays straight (point_index=True).
    "gr":      [0.45, 0.80, 0.95, 0.96, 0.96, 0.96],
}

# ---- 4. Ump_Four (1.40 s -> 42 frames, 0..42) ----
# Boundary FOUR signal: sweeps the right arm across the front of the body back and forth twice at waist/chest height,
# open flat hand, subtle natural shoulder counter-turn, left hand resting calmly by left side.
FOUR_END = 42
FOUR_T = [0.00, 0.20, 0.46, 0.72, 0.98, 1.22, 1.40]
FOUR_K = {
    "turn":    [0, -3, 2, -3, 2, -2, 0],
    "sturn":   [0, -5, 5, -5, 5, -3, 0],
    "lean":    [3, 3, 4, 3, 4, 3, 3],
    "roll":    [0, 1.5, -1.0, 1.5, -1.0, 1.0, 0],
    "drop":    [0.016, 0.018, 0.016, 0.018, 0.016, 0.016, 0.016],
    "shift":   [0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
    "px":      [0.00, -0.012, 0.010, -0.012, 0.010, -0.008, 0.00],
    "hpitch":  [2, 2, 2, 2, 2, 2, 2],
    "hyaw":    [0, 0, 0, 0, 0, 0, 0],
    "lx":      [0.17, 0.17, 0.17, 0.17, 0.17, 0.17, 0.17],
    "ly":      [0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
    "lz":      [0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02],
    "lyaw":    [10, 10, 10, 10, 10, 10, 10],
    "lpitch":  [0, 0, 0, 0, 0, 0, 0],
    "rx":      [-0.17, -0.17, -0.17, -0.17, -0.17, -0.17, -0.17],
    "ry":      [0.00, 0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
    "rz":      [-0.02, -0.02, -0.02, -0.02, -0.02, -0.02, -0.02],
    "ryaw":    [-10, -10, -10, -10, -10, -10, -10],
    "rpitch":  [0, 0, 0, 0, 0, 0, 0],
    # Game-space hands: left arm rests calmly at left hip; right arm sweeps wide across waist/chest back and forth.
    "hlx":     [0.06, 0.22, 0.24, 0.23, 0.24, 0.22, 0.20],
    "hly":     [0.91, 0.88, 0.87, 0.87, 0.87, 0.88, 0.88],
    "hlz":     [0.21, 0.08, 0.06, 0.06, 0.06, 0.08, 0.10],
    "hrx":     [-0.06, -0.44, 0.24, -0.46, 0.22, -0.38, -0.24],
    "hry":     [0.91, 1.06, 1.09, 1.06, 1.09, 1.04, 0.98],
    "hrz":     [0.21, 0.28, 0.36, 0.28, 0.36, 0.28, 0.24],
    "gl":      [0.45, 0.28, 0.26, 0.26, 0.26, 0.26, 0.28],
    "gr":      [0.35, 0.06, 0.06, 0.06, 0.06, 0.06, 0.12],
}

# ---- 5. Ump_Six (1.40 s -> 42 frames, 0..42) ----
# Boundary SIX signal: both arms sweep cleanly out and straight up above the head (clearing the wide-brim hat),
# palms facing inward, fingers straight and together, chest tall, held proudly.
SIX_END = 42
SIX_T = [0.00, 0.22, 0.46, 0.78, 1.12, 1.40]
SIX_K = {
    "turn":    [0, 0, 0, 0, 0, 0],
    "sturn":   [0, 0, 0, 0, 0, 0],
    "lean":    [3, 1, -2, -2, -2, -1],
    "roll":    [0, 0, 0, 0, 0, 0],
    "drop":    [0.016, 0.014, 0.008, 0.008, 0.010, 0.010],
    "shift":   [0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
    "px":      [0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
    "hpitch":  [2, 0, -4, -4, -3, -3],
    "hyaw":    [0, 0, 0, 0, 0, 0],
    "lx":      [0.17, 0.18, 0.18, 0.18, 0.18, 0.18],
    "ly":      [0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
    "lz":      [0.02, 0.02, 0.02, 0.02, 0.02, 0.02],
    "lyaw":    [10, 10, 10, 10, 10, 10],
    "lpitch":  [0, 0, 0, 0, 0, 0],
    "rx":      [-0.17, -0.18, -0.18, -0.18, -0.18, -0.18],
    "ry":      [0.00, 0.00, 0.00, 0.00, 0.00, 0.00],
    "rz":      [-0.02, -0.02, -0.02, -0.02, -0.02, -0.02],
    "ryaw":    [-10, -10, -10, -10, -10, -10],
    "rpitch":  [0, 0, 0, 0, 0, 0],
    # Shoulder-relative hands (game frame): sweep slightly wide at 0.22 s, then straight overhead (+0.50 m above shoulder).
    "hlx":     [-0.12, 0.24, 0.09, 0.08, 0.08, 0.08],
    "hly":     [-0.50, 0.06, 0.50, 0.51, 0.50, 0.50],
    "hlz":     [0.18, 0.14, 0.06, 0.05, 0.05, 0.05],
    "hrx":     [0.12, -0.24, -0.09, -0.08, -0.08, -0.08],
    "hry":     [-0.50, 0.06, 0.50, 0.51, 0.50, 0.50],
    "hrz":     [0.18, 0.14, 0.06, 0.05, 0.05, 0.05],
    "gl":      [0.45, 0.12, 0.05, 0.05, 0.05, 0.05],
    "gr":      [0.45, 0.12, 0.05, 0.05, 0.05, 0.05],
}

# ---- 6. Ump_Wide (1.20 s -> 36 frames, 0..36) ----
# WIDE signal: both arms stretch cleanly out horizontally to the sides at shoulder height, palms forward, held steady.
WIDE_END = 36
WIDE_T = [0.00, 0.18, 0.38, 0.78, 1.20]
WIDE_K = {
    "turn":    [0, 0, 0, 0, 0],
    "sturn":   [0, 0, 0, 0, 0],
    "lean":    [3, 2, 1, 1, 1],
    "roll":    [0, 0, 0, 0, 0],
    "drop":    [0.016, 0.016, 0.014, 0.014, 0.014],
    "shift":   [0.00, 0.00, 0.00, 0.00, 0.00],
    "px":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "hpitch":  [2, 1, 0, 0, 0],
    "hyaw":    [0, 0, 0, 0, 0],
    "lx":      [0.17, 0.18, 0.18, 0.18, 0.18],
    "ly":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "lz":      [0.02, 0.02, 0.02, 0.02, 0.02],
    "lyaw":    [10, 10, 10, 10, 10],
    "lpitch":  [0, 0, 0, 0, 0],
    "rx":      [-0.17, -0.18, -0.18, -0.18, -0.18],
    "ry":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "rz":      [-0.02, -0.02, -0.02, -0.02, -0.02],
    "ryaw":    [-10, -10, -10, -10, -10],
    "rpitch":  [0, 0, 0, 0, 0],
    # Shoulder-relative hands: sweep cleanly outward to full horizontal extension at shoulder height.
    "hlx":     [-0.12, 0.28, 0.50, 0.51, 0.50],
    "hly":     [-0.50, -0.18, 0.02, 0.02, 0.01],
    "hlz":     [0.18, 0.14, 0.04, 0.04, 0.04],
    "hrx":     [0.12, -0.28, -0.50, -0.51, -0.50],
    "hry":     [-0.50, -0.18, 0.02, 0.02, 0.01],
    "hrz":     [0.18, 0.14, 0.04, 0.04, 0.04],
    "gl":      [0.45, 0.14, 0.05, 0.05, 0.05],
    "gr":      [0.45, 0.14, 0.05, 0.05, 0.05],
}

# ---- 7. Ump_NoBall (1.20 s -> 36 frames, 0..36) ----
# NO-BALL signal: right arm stretches cleanly out horizontally to the right at shoulder height, palm forward,
# left arm relaxes down by the left side, held steady.
NOBALL_END = 36
NOBALL_T = [0.00, 0.18, 0.36, 0.78, 1.20]
NOBALL_K = {
    "turn":    [0, -2, -3, -3, -3],
    "sturn":   [0, -2, -2, -2, -2],
    "lean":    [3, 2, 1, 1, 1],
    "roll":    [0, 1, 1.5, 1.5, 1.5],
    "drop":    [0.016, 0.016, 0.014, 0.014, 0.014],
    "shift":   [0.00, 0.00, 0.00, 0.00, 0.00],
    "px":      [0.00, -0.006, -0.010, -0.010, -0.010],
    "hpitch":  [2, 1, 0, 0, 0],
    "hyaw":    [0, 2, 3, 3, 3],
    "lx":      [0.17, 0.17, 0.17, 0.17, 0.17],
    "ly":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "lz":      [0.02, 0.02, 0.02, 0.02, 0.02],
    "lyaw":    [10, 10, 10, 10, 10],
    "lpitch":  [0, 0, 0, 0, 0],
    "rx":      [-0.17, -0.17, -0.17, -0.17, -0.17],
    "ry":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "rz":      [-0.02, -0.02, -0.02, -0.02, -0.02],
    "ryaw":    [-10, -10, -10, -10, -10],
    "rpitch":  [0, 0, 0, 0, 0],
    # Shoulder-relative hands: left relaxes naturally to side; right extends straight horizontally to -X.
    "hlx":     [-0.12, -0.02, 0.06, 0.06, 0.06],
    "hly":     [-0.50, -0.52, -0.53, -0.53, -0.53],
    "hlz":     [0.18, 0.10, 0.05, 0.05, 0.05],
    "hrx":     [0.12, -0.28, -0.50, -0.51, -0.50],
    "hry":     [-0.50, -0.16, 0.02, 0.02, 0.01],
    "hrz":     [0.18, 0.14, 0.06, 0.06, 0.06],
    "gl":      [0.45, 0.32, 0.25, 0.25, 0.25],
    "gr":      [0.45, 0.12, 0.05, 0.05, 0.05],
}

CLIP_ORDER = (
    "Ump_Stand",
    "Ump_Watch",
    "Ump_Out",
    "Ump_Four",
    "Ump_Six",
    "Ump_Wide",
    "Ump_NoBall",
)


def catmull(ts, vs, t):
    """Smooth Catmull-Rom interpolation through key poses (natural ease, no flat stops)."""
    if t <= ts[0]:
        return vs[0]
    if t >= ts[-1]:
        return vs[-1]
    i = max(j for j in range(len(ts) - 1) if ts[j] <= t)
    t0, t1 = ts[i], ts[i + 1]
    u = (t - t0) / (t1 - t0)
    p0, p1, p2, p3 = vs[max(0, i - 1)], vs[i], vs[i + 1], vs[min(len(vs) - 1, i + 2)]
    return 0.5 * (
        (2 * p1)
        + (-p0 + p2) * u
        + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u
        + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3
    )


def catmull_loop(ts, vs, t):
    """Periodic Catmull-Rom for looping clips (vs[-1] == vs[0]): identical pose and velocity at start and end."""
    if t <= ts[0] or t >= ts[-1]:
        return vs[0]
    i = max(j for j in range(len(ts) - 1) if ts[j] <= t)
    t0, t1 = ts[i], ts[i + 1]
    u = (t - t0) / (t1 - t0)
    m = len(vs) - 1
    p0, p1, p2, p3 = vs[(i - 1) % m], vs[i % m], vs[(i + 1) % m], vs[(i + 2) % m]
    return 0.5 * (
        (2 * p1)
        + (-p0 + p2) * u
        + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u
        + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3
    )


def G(x: float, y: float, z: float) -> Vector:
    """Game character frame (+x left, +y up, +z forward) -> Blender world (faces -Y, +X left, +Z up)."""
    return Vector((x, -z, y))


def empty(name: str):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    o.rotation_mode = "QUATERNION"
    return o


def clamp_reach(target: Vector, origin: Vector, max_len: float) -> Vector:
    d = target - origin
    dist = d.length
    if dist > max_len and dist > 1e-6:
        return origin + d * (max_len / dist)
    return target


def build(
    preview_dir: str | None = None,
    src_path: str | Path | None = None,
    out_path: str | Path | None = None,
):
    src = Path(src_path) if src_path is not None else PUBLIC_ASSETS_DIR / "umpire.glb"
    dst = Path(out_path) if out_path is not None else src
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src))
    scene = bpy.context.scene
    scene.render.fps = FPS
    arm = next(o for o in scene.objects if o.type == "ARMATURE")

    # Drop any inherited fielder clips or importer ArmatureAction* helpers so umpire.glb exports only Ump_* clips.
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

    # Anatomical hand rest bases and per-finger local curl axes (track finger name so index can stay straight in Ump_Out).
    hand_basis_rest: dict[str, Matrix] = {}
    finger_axes: dict[str, list[tuple[str, str, Vector, float]]] = {"l": [], "r": []}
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
                    finger_axes[s].append((fname, bn, axis_local, ang))
        for seg, ang in ((2, 0.55), (3, 0.45)):
            bn = f"thumb_{seg:02d}_{s}"
            if bn in rest:
                axis_local = (rest[bn].to_quaternion().inverted() @ curl_axis_w).normalized()
                finger_axes[s].append(("thumb", bn, axis_local, ang))

    def hand_world_quat(side: str, fingers_b: Vector, palm_b: Vector) -> Quaternion:
        """World rotation for hand_{side} aligning wrist->knuckles with fingers_b and palm normal with palm_b."""
        fwd = fingers_b.normalized() if fingers_b.length > 1e-6 else Vector((0.0, -1.0, 0.0))
        palm = palm_b - fwd * palm_b.dot(fwd)
        if palm.length < 1e-6:
            fallback = Vector((0.0, 0.0, -1.0))
            palm = fallback - fwd * fallback.dot(fwd)
            if palm.length < 1e-6:
                palm = Vector((1.0, 0.0, 0.0)) - fwd * fwd.x
        palm.normalize()
        if side == "l":
            rad = palm.cross(fwd).normalized()
            z_col = palm
        else:
            rad = fwd.cross(palm).normalized()
            z_col = -palm
        target_basis = Matrix((fwd, rad, z_col)).transposed()
        dR = target_basis @ hand_basis_rest[side].inverted()
        return (dR @ rest_rot[f"hand_{side}"]).to_quaternion()

    def set_fingers(side: str, grip: float, frame: int, *, point_index: float = 0.0):
        g = max(0.0, min(1.0, grip))
        p = max(0.0, min(1.0, point_index))
        for fname, bn, axis_local, ang in finger_axes[side]:
            pb = bone(bn)
            fg = g * (1.0 - p) if fname == "index" else g
            pb.rotation_quaternion = Matrix.Rotation(ang * fg, 3, axis_local).to_quaternion()
            pb.keyframe_insert("rotation_quaternion", frame=frame)

    def setup_ik():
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

    def rot_about(name: str, R: Matrix, offset: Vector = Vector()):
        pb = bone(name)
        bpy.context.view_layer.update()
        Mw = W @ pb.matrix
        h = Mw.to_translation()
        pb.matrix = Wi @ (Matrix.Translation(h + offset) @ R.to_4x4() @ Matrix.Translation(-h) @ Mw)
        bpy.context.view_layer.update()

    def bake_clip(name: str, frame_end: int, handles: dict):
        bpy.ops.pose.select_all(action="SELECT")
        bpy.ops.nla.bake(
            frame_start=0,
            frame_end=frame_end,
            only_selected=False,
            visual_keying=True,
            clear_constraints=True,
            use_current_action=False,
            bake_types={"POSE"},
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

    def pose_body_and_legs(v: dict[str, float], tg: dict):
        roll = v["roll"]
        drop = v["drop"]
        hips = (
            Matrix.Rotation(v["turn"] * D2R, 3, "Z")
            @ Matrix.Rotation(-roll * D2R, 3, "Y")
            @ Matrix.Rotation(v["lean"] * D2R, 3, "X")
        )
        rot_about("pelvis", hips, G(v["px"], -drop, v["shift"]))
        rot_about("spine_02", Matrix.Rotation(v["sturn"] * 0.5 * D2R, 3, "Z"))
        rot_about("spine_03", Matrix.Rotation(v["sturn"] * 0.5 * D2R, 3, "Z"))
        total_turn = v["turn"] + v["sturn"]
        head_R = (
            Matrix.Rotation((-total_turn * 0.85 + v["hyaw"]) * D2R, 3, "Z")
            @ Matrix.Rotation((roll * 0.65) * D2R, 3, "Y")
            @ Matrix.Rotation((-v["lean"] * 0.72 + v["hpitch"]) * D2R, 3, "X")
        )
        rot_about("Head", head_R)

        ly = max(foot_y, foot_y + v["ly"])
        ry = max(foot_y, foot_y + v["ry"])
        lyaw, ryaw = v["lyaw"] * D2R, v["ryaw"] * D2R
        lpitch, rpitch = v["lpitch"] * D2R, v["rpitch"] * D2R
        tg["foot_l"].location = G(v["lx"], ly, v["lz"])
        tg["foot_r"].location = G(v["rx"], ry, v["rz"])
        tg["pole_leg_l"].location = G(v["lx"] + math.sin(lyaw) * 0.85 + 0.06, 0.56, v["lz"] + math.cos(lyaw) * 0.85)
        tg["pole_leg_r"].location = G(v["rx"] + math.sin(ryaw) * 0.85 - 0.06, 0.56, v["rz"] + math.cos(ryaw) * 0.85)
        tg["foot_l"].rotation_quaternion = (Matrix.Rotation(lyaw, 3, "Z") @ Matrix.Rotation(lpitch, 3, "X") @ rest_rot["foot_l"]).to_quaternion()
        tg["foot_r"].rotation_quaternion = (Matrix.Rotation(ryaw, 3, "Z") @ Matrix.Rotation(rpitch, 3, "X") @ rest_rot["foot_r"]).to_quaternion()

    def key_frame(tg: dict, f: int, gl: float, gr: float, *, point_r: float = 0.0):
        set_fingers("l", gl, f)
        set_fingers("r", gr, f, point_index=point_r)
        for o in tg.values():
            o.keyframe_insert("location", frame=f)
        for n in ("hand_l", "hand_r", "foot_l", "foot_r"):
            tg[n].keyframe_insert("rotation_quaternion", frame=f)
        for n in ("pelvis", "spine_02", "spine_03", "Head"):
            bone(n).keyframe_insert("rotation_quaternion", frame=f)
            bone(n).keyframe_insert("location", frame=f)

    baked_actions: list[tuple[str, bpy.types.Action, int]] = []

    def build_one(
        clip_name: str,
        frame_end: int,
        ts: list[float],
        channels: dict[str, list[float]],
        *,
        loop: bool = False,
        point_r_span: tuple[float, float] | None = None,
        hand_fn,
    ):
        reset_pose()
        tg = setup_ik()
        interp = catmull_loop if loop else catmull
        for f in range(frame_end + 1):
            t = f / FPS
            v = {k: interp(ts, vals, t) for k, vals in channels.items()}
            scene.frame_set(f)
            for pb in arm.pose.bones:
                pb.matrix_basis = Matrix.Identity(4)
            bpy.context.view_layer.update()
            pose_body_and_legs(v, tg)
            bpy.context.view_layer.update()
            shl = (W @ bone("upperarm_l").matrix).to_translation()
            shr = (W @ bone("upperarm_r").matrix).to_translation()
            hand_fn(v, t, shl, shr, tg)
            point_r = (
                max(0.0, min(1.0, (t - point_r_span[0]) / max(1e-6, point_r_span[1] - point_r_span[0])))
                if point_r_span is not None
                else 0.0
            )
            key_frame(tg, f, v["gl"], v["gr"], point_r=point_r)
        act = bake_clip(clip_name, frame_end, tg)
        baked_actions.append((clip_name, act, frame_end))

    # 1. Ump_Stand (2.00 s loop)
    def hands_stand(v, _t, shl, shr, tg):
        tg["hand_l"].location = clamp_reach(G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        tg["hand_r"].location = clamp_reach(G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        tg["pole_arm_l"].location = shl + G(0.45, -0.40, -0.35)
        tg["pole_arm_r"].location = shr + G(-0.45, -0.40, -0.35)
        # Hands clasped gently in front of waist, palms turned slightly back/inward.
        tg["hand_l"].rotation_quaternion = hand_world_quat("l", G(-0.72, -0.46, 0.50), G(-0.20, 0.25, -0.94))
        tg["hand_r"].rotation_quaternion = hand_world_quat("r", G(0.72, -0.46, 0.50), G(0.20, 0.25, -0.94))

    build_one("Ump_Stand", STAND_END, STAND_T, STAND_K, loop=True, hand_fn=hands_stand)

    # 2. Ump_Watch (1.00 s)
    def hands_watch(v, t, shl, shr, tg):
        tg["hand_l"].location = clamp_reach(G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        tg["hand_r"].location = clamp_reach(G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        tg["pole_arm_l"].location = shl + G(0.55, -0.25, -0.30)
        tg["pole_arm_r"].location = shr + G(-0.55, -0.25, -0.30)
        # Smooth transition from clasped waist (0.00 s) to hands resting firmly on thighs/knees (0.52..1.00 s).
        k = max(0.0, min(1.0, t / 0.52))
        tg["hand_l"].rotation_quaternion = hand_world_quat(
            "l", G(-0.72 * (1.0 - k) - 0.15 * k, -0.46 * (1.0 - k) - 0.85 * k, 0.50), G(-0.20 - 0.35 * k, 0.25 * (1.0 - k) - 0.45 * k, -0.94 * (1.0 - k) - 0.55 * k)
        )
        tg["hand_r"].rotation_quaternion = hand_world_quat(
            "r", G(0.72 * (1.0 - k) + 0.15 * k, -0.46 * (1.0 - k) - 0.85 * k, 0.50), G(0.20 + 0.35 * k, 0.25 * (1.0 - k) - 0.45 * k, -0.94 * (1.0 - k) - 0.55 * k)
        )

    build_one("Ump_Watch", WATCH_END, WATCH_T, WATCH_K, loop=False, hand_fn=hands_watch)

    # 3. Ump_Out (1.20 s; right index finger extended straight up from 0.14 s onward)
    def hands_out(v, t, shl, shr, tg):
        tg["hand_l"].location = clamp_reach(shl + G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        tg["hand_r"].location = clamp_reach(shr + G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        k = max(0.0, min(1.0, (t - 0.10) / 0.36))
        tg["pole_arm_l"].location = shl + G(0.35, -0.45, -0.50)
        # Right elbow moves smoothly outward & slightly forward as the arm rises above the shoulder.
        tg["pole_arm_r"].location = shr + G(-0.45, -0.35 * (1.0 - k) + 0.15 * k, -0.35 * (1.0 - k) + 0.25 * k)
        tg["hand_l"].rotation_quaternion = hand_world_quat(
            "l", G(-0.72 * (1.0 - k), -0.46 * (1.0 - k) - 0.96 * k, 0.50 * (1.0 - k) + 0.24 * k), G(-0.20 - 0.78 * k, 0.25 * (1.0 - k), -0.94 * (1.0 - k) + 0.10 * k)
        )
        # Right hand aligns straight upward with palm facing forward toward the batter so the raised index reads clearly.
        tg["hand_r"].rotation_quaternion = hand_world_quat(
            "r", G(0.72 * (1.0 - k), -0.46 * (1.0 - k) + 0.98 * k, 0.50 * (1.0 - k) + 0.14 * k), G(0.20, 0.25 * (1.0 - k) - 0.14 * k, -0.94 * (1.0 - k) + 0.96 * k)
        )

    build_one("Ump_Out", OUT_END, OUT_T, OUT_K, loop=False, point_r_span=(0.08, 0.26), hand_fn=hands_out)

    # 4. Ump_Four (1.40 s)
    four_rf = (
        [0.65, -0.78, 0.82, -0.80, 0.80, -0.72, -0.45],
        [-0.40, 0.08, 0.10, 0.08, 0.10, 0.04, -0.15],
        [0.58, 0.62, 0.56, 0.60, 0.58, 0.68, 0.86],
    )
    four_rp = (
        [0.15, 0.20, -0.15, 0.20, -0.15, 0.20, 0.25],
        [0.10, -0.82, -0.82, -0.82, -0.82, -0.80, -0.65],
        [-0.90, 0.52, -0.52, 0.52, -0.52, 0.55, 0.68],
    )

    def hands_four(v, t, shl, shr, tg):
        tg["hand_l"].location = clamp_reach(G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        tg["hand_r"].location = clamp_reach(G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        tg["pole_arm_l"].location = shl + G(0.35, -0.45, -0.50)
        tg["pole_arm_r"].location = shr + G(-0.55, -0.35, -0.25)
        k = max(0.0, min(1.0, t / 0.20))
        tg["hand_l"].rotation_quaternion = hand_world_quat(
            "l", G(-0.72 * (1.0 - k), -0.46 * (1.0 - k) - 0.96 * k, 0.50 * (1.0 - k) + 0.22 * k), G(-0.20 - 0.78 * k, 0.25 * (1.0 - k), -0.94 * (1.0 - k) + 0.10 * k)
        )
        tg["hand_r"].rotation_quaternion = hand_world_quat(
            "r",
            G(*(catmull(FOUR_T, ch, t) for ch in four_rf)),
            G(*(catmull(FOUR_T, ch, t) for ch in four_rp)),
        )

    build_one("Ump_Four", FOUR_END, FOUR_T, FOUR_K, loop=False, hand_fn=hands_four)

    # 5. Ump_Six (1.40 s)
    def hands_six(v, t, shl, shr, tg):
        tg["hand_l"].location = clamp_reach(shl + G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        tg["hand_r"].location = clamp_reach(shr + G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        k = max(0.0, min(1.0, t / 0.44))
        # Elbows sweep cleanly outward as arms lift straight overhead outside the wide-brim hat.
        tg["pole_arm_l"].location = shl + G(0.45, -0.35 * (1.0 - k) + 0.12 * k, -0.35 * (1.0 - k) + 0.15 * k)
        tg["pole_arm_r"].location = shr + G(-0.45, -0.35 * (1.0 - k) + 0.12 * k, -0.35 * (1.0 - k) + 0.15 * k)
        # Fingers straight up, palms facing inward toward each other at the top of the SIX signal.
        tg["hand_l"].rotation_quaternion = hand_world_quat(
            "l", G(-0.72 * (1.0 - k), -0.46 * (1.0 - k) + 0.99 * k, 0.50 * (1.0 - k) + 0.08 * k), G(-0.20 - 0.76 * k, 0.25 * (1.0 - k), -0.94 * (1.0 - k) + 0.20 * k)
        )
        tg["hand_r"].rotation_quaternion = hand_world_quat(
            "r", G(0.72 * (1.0 - k), -0.46 * (1.0 - k) + 0.99 * k, 0.50 * (1.0 - k) + 0.08 * k), G(0.20 + 0.76 * k, 0.25 * (1.0 - k), -0.94 * (1.0 - k) + 0.20 * k)
        )

    build_one("Ump_Six", SIX_END, SIX_T, SIX_K, loop=False, hand_fn=hands_six)

    # 6. Ump_Wide (1.20 s)
    def hands_wide(v, t, shl, shr, tg):
        tg["hand_l"].location = clamp_reach(shl + G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        tg["hand_r"].location = clamp_reach(shr + G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        k = max(0.0, min(1.0, t / 0.36))
        tg["pole_arm_l"].location = shl + G(0.25, -0.35, -0.55)
        tg["pole_arm_r"].location = shr + G(-0.25, -0.35, -0.55)
        # Both arms straight horizontal out to sides (+X / -X) with open palms facing forward (+Z).
        tg["hand_l"].rotation_quaternion = hand_world_quat(
            "l", G(-0.72 * (1.0 - k) + 0.99 * k, -0.46 * (1.0 - k), 0.50 * (1.0 - k) + 0.08 * k), G(-0.20 * (1.0 - k), 0.25 * (1.0 - k), -0.94 * (1.0 - k) + 0.99 * k)
        )
        tg["hand_r"].rotation_quaternion = hand_world_quat(
            "r", G(0.72 * (1.0 - k) - 0.99 * k, -0.46 * (1.0 - k), 0.50 * (1.0 - k) + 0.08 * k), G(0.20 * (1.0 - k), 0.25 * (1.0 - k), -0.94 * (1.0 - k) + 0.99 * k)
        )

    build_one("Ump_Wide", WIDE_END, WIDE_T, WIDE_K, loop=False, hand_fn=hands_wide)

    # 7. Ump_NoBall (1.20 s)
    def hands_noball(v, t, shl, shr, tg):
        tg["hand_l"].location = clamp_reach(shl + G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        tg["hand_r"].location = clamp_reach(shr + G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        k = max(0.0, min(1.0, t / 0.34))
        tg["pole_arm_l"].location = shl + G(0.35, -0.45, -0.50)
        tg["pole_arm_r"].location = shr + G(-0.25, -0.35, -0.55)
        # Left arm relaxed by side; right arm straight horizontal to -X with palm forward.
        tg["hand_l"].rotation_quaternion = hand_world_quat(
            "l", G(-0.72 * (1.0 - k), -0.46 * (1.0 - k) - 0.96 * k, 0.50 * (1.0 - k) + 0.22 * k), G(-0.20 - 0.78 * k, 0.25 * (1.0 - k), -0.94 * (1.0 - k) + 0.10 * k)
        )
        tg["hand_r"].rotation_quaternion = hand_world_quat(
            "r", G(0.72 * (1.0 - k) - 0.99 * k, -0.46 * (1.0 - k), 0.50 * (1.0 - k) + 0.10 * k), G(0.20 * (1.0 - k), 0.25 * (1.0 - k), -0.94 * (1.0 - k) + 0.99 * k)
        )

    build_one("Ump_NoBall", NOBALL_END, NOBALL_T, NOBALL_K, loop=False, hand_fn=hands_noball)

    for name, act, _end in baked_actions:
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 0, act)
        act.use_fake_user = False
    arm.animation_data.action = None
    bpy.ops.object.mode_set(mode="OBJECT")

    if preview_dir:
        _render_previews(arm, baked_actions, preview_dir)

    out = export_scene_glb(
        dst,
        export_animations=True,
        export_apply=False,
        export_animation_mode="ACTIONS",
    )
    summary = ", ".join(f"{name}({end + 1}f/{end / FPS:.2f}s)" for name, _act, end in baked_actions)
    print(f"[anim_umpire] baked {len(baked_actions)} clips: {summary} -> {out}")
    return out


def _render_previews(arm, baked_actions, preview_dir: str):
    os.makedirs(preview_dir, exist_ok=True)
    prev_use_nla = arm.animation_data.use_nla
    arm.animation_data.use_nla = False
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.render.resolution_x, scene.render.resolution_y = 360, 420

    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam

    views = {
        "Ump_Stand": ((0, 15, 30, 45, 60), (-2.2, -4.4, 1.15), (0.0, 0.0, 0.95)),
        "Ump_Watch": ((0, 8, 16, 24, 30), (-3.8, -2.6, 1.05), (0.0, -0.10, 0.90)),
        "Ump_Out": ((0, 6, 12, 18, 30), (-1.4, -4.8, 1.25), (0.0, 0.0, 1.12)),
        "Ump_Four": ((0, 6, 14, 22, 30, 42), (-1.0, -4.6, 1.15), (0.0, 0.0, 1.00)),
        "Ump_Six": ((0, 7, 15, 28, 42), (-1.0, -5.0, 1.28), (0.0, 0.0, 1.15)),
        "Ump_Wide": ((0, 6, 12, 24, 36), (0.0, -5.0, 1.15), (0.0, 0.0, 1.02)),
        "Ump_NoBall": ((0, 6, 12, 24, 36), (-0.8, -5.0, 1.15), (-0.10, 0.0, 1.02)),
    }

    for clip_name, action, end in baked_actions:
        arm.animation_data.action = action
        frames, cam_loc, look_at = views[clip_name]
        cam.location = Vector(cam_loc)
        cam.rotation_euler = (Vector(look_at) - cam.location).to_track_quat("-Z", "Y").to_euler()
        slug = clip_name.lower()
        for f in frames:
            if f > end:
                continue
            scene.frame_set(f)
            scene.render.filepath = os.path.join(preview_dir, f"{slug}_{f:02d}.png")
            bpy.ops.render.render(write_still=True)

    arm.animation_data.action = None
    arm.animation_data.use_nla = prev_use_nla
    cam_data = cam.data
    bpy.data.objects.remove(cam, do_unlink=True)
    bpy.data.cameras.remove(cam_data)


if __name__ == "__main__":
    build(os.environ.get("CREASE_PREVIEW"))
