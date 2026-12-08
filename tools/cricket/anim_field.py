"""Hand-keyed fielding animations (Hitwicket-style: clear key poses, anticipation, weight, follow-through),
animated the same way as the bowler (anim_bowl.py) and batter (anim_bat.py) in Blender: IK handles on the hands
and feet, Catmull-Rom key poses, baked with visual keying to plain bone keys inside fielder.glb. Run headless
after human_players (Colab: tools/colab/job_fieldclips.py).

Clips (all 30 fps; looping clips use periodic Catmull-Rom with identical first and last frames):
  "Field_Ready"  0.80 s loop (24 f): fielder's ready crouch walking in (knees bent, hands low and open, on toes)
  "Field_Walk"   0.90 s loop (27 f): natural upright walk, relaxed arm swing, feet planted (0.66 m step / 1.32 m cycle)
  "Field_Run"    0.77 s loop (23 f): athletic sprint (lean, knees up, arms pumping), stride ~1.8 m per cycle
  "Field_Pickup" 0.70 s      (21 f): run-in, bend at hips and knees, one-handed ground pickup near right foot
  "Field_Throw"  0.80 s      (24 f): crow-hop, side-on, throwing arm back, front arm pointing at target, release 0.45 s
  "Field_Catch"  0.70 s      (21 f): two-handed catch at chest height (hands meet, give with the ball), then hold
  "Field_Dive"   1.00 s      (30 f): full-length dive to the fielder's right, arm extended, land on side, get-up start
  "Keep_Crouch"  1.00 s loop (30 f): deep keeper's squat behind the stumps, gloves together low in front, slight rock
  "Keep_Rise"    0.60 s      (18 f): rises from the squat with the bounce of the ball, gloves up together to take it
  "Keep_Take"    0.60 s      (18 f): gloves take the ball at chest / waist height, give with it, then hold
  "Keep_DiveR"   1.00 s      (30 f): full-length keeper dive to the right with both gloves extended
  "Keep_DiveL"   1.00 s      (30 f): full-length keeper dive to the left with both gloves extended
  "Keep_Stump"   0.60 s      (18 f): quick stumping swipe of the gloves across the stumps

Character frame used for the keys (same as poses.ts, right-handed thrower):
  +x = character's left, -x = character's right, +y = up, +z = forward.
Blender world: character faces -Y, character's left = +X, up = +Z, so (x, y, z)_game -> (x, -z, y)_blender.
Note: fielder_lod.glb shares the identical 70-joint skeleton and bone names; the web runtime applies fielder.glb's
clips to LOD actors via per-actor AnimationMixers, keeping fielder_lod.glb clip-free.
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

# ---- 1. Field_Ready (0.80 s loop -> 24 frames, 0..24) ----
# Walking-in ready crouch: athletic knee bend, weight bouncing softly on the balls of the feet,
# subtle left-right ready steps, hands low and open in front of thighs, eyes locked on the batter.
READY_END = 24
READY_DUR = READY_END / FPS  # 0.800 s
READY_T = [i * READY_DUR / 8 for i in range(9)]
READY_K = {
    "turn":    [2, 1, -1, -2, -2, -1, 1, 2, 2],
    "sturn":   [-2, -1, 1, 2, 2, 1, -1, -2, -2],
    "lean":    [22, 24, 23, 21, 22, 24, 23, 21, 22],
    "roll":    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    "drop":    [0.20, 0.23, 0.21, 0.18, 0.20, 0.23, 0.21, 0.18, 0.20],
    "shift":   [0.08, 0.10, 0.09, 0.07, 0.08, 0.10, 0.09, 0.07, 0.08],
    "px":      [0.025, 0.015, -0.010, -0.025, -0.025, -0.015, 0.010, 0.025, 0.025],
    "hpitch":  [-6, -7, -6, -5, -6, -7, -6, -5, -6],
    "hyaw":    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    # Wide balanced stance; subtle weight transfer onto toes (small alternating heel lift)
    "lx":      [0.24, 0.24, 0.24, 0.23, 0.24, 0.24, 0.24, 0.23, 0.24],
    "ly":      [0.00, 0.00, 0.01, 0.03, 0.01, 0.00, 0.00, 0.00, 0.00],
    "lz":      [0.10, 0.08, 0.04, 0.06, 0.10, 0.10, 0.09, 0.10, 0.10],
    "lyaw":    [10, 10, 10, 10, 10, 10, 10, 10, 10],
    "lpitch":  [8, 6, 12, 16, 10, 6, 8, 8, 8],
    "rx":      [-0.24, -0.24, -0.24, -0.23, -0.24, -0.24, -0.24, -0.23, -0.24],
    "ry":      [0.01, 0.00, 0.00, 0.00, 0.00, 0.00, 0.01, 0.03, 0.01],
    "rz":      [-0.02, -0.02, -0.01, -0.02, -0.02, -0.04, -0.06, -0.04, -0.02],
    "ryaw":    [-10, -10, -10, -10, -10, -10, -10, -10, -10],
    "rpitch":  [10, 6, 8, 8, 8, 6, 12, 16, 10],
    # Hands low and open in front of thighs/knees (game space)
    "hlx":     [0.22, 0.22, 0.21, 0.21, 0.22, 0.22, 0.23, 0.23, 0.22],
    "hly":     [0.76, 0.73, 0.75, 0.78, 0.76, 0.73, 0.75, 0.78, 0.76],
    "hlz":     [0.42, 0.44, 0.43, 0.40, 0.42, 0.44, 0.43, 0.40, 0.42],
    "hrx":     [-0.22, -0.22, -0.23, -0.23, -0.22, -0.22, -0.21, -0.21, -0.22],
    "hry":     [0.76, 0.73, 0.75, 0.78, 0.76, 0.73, 0.75, 0.78, 0.76],
    "hrz":     [0.42, 0.44, 0.43, 0.40, 0.42, 0.44, 0.43, 0.40, 0.42],
    "gl":      [0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18],
    "gr":      [0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18, 0.18],
}

# ---- 2. Field_Walk (0.90 s loop -> 27 frames, 0..27) ----
# Upright natural walk, relaxed opposite arm swing, heel-strike to toe-off foot roll.
# Each foot sweeps +0.33 -> -0.33 m during stance (0.66 m per step, 1.32 m per full 2-step cycle;
# at 0.90 s cycle -> 1.47 m/s natural brisk walk, phased by distance / 1.32 in stadium.ts so feet stay planted).
# 8 phases: 0 L heel-strike, 1 L load/flat, 2 L mid-stance (pelvis high), 3 L toe-off,
#           4 R heel-strike, 5 R load/flat, 6 R mid-stance (pelvis high), 7 R toe-off, 8 (= 0).
WALK_END = 27
WALK_DUR = WALK_END / FPS  # 0.900 s
WALK_T = [i * WALK_DUR / 8 for i in range(9)]
WALK_K = {
    "turn":    [-5, -3, 0, 3, 5, 3, 0, -3, -5],
    "sturn":   [9, 5, 0, -5, -9, -5, 0, 5, 9],
    "lean":    [4, 5, 4, 5, 4, 5, 4, 5, 4],
    "roll":    [0, -2, -2.5, -1, 0, 2, 2.5, 1, 0],
    # Walking vertical arc: lowest at double-support contact, highest at single-leg mid-stance passing.
    "drop":    [0.055, 0.045, 0.015, 0.035, 0.055, 0.045, 0.015, 0.035, 0.055],
    "shift":   [0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02],
    "px":      [0.00, 0.022, 0.026, 0.012, 0.00, -0.022, -0.026, -0.012, 0.00],
    "hpitch":  [0, 0, 0, 0, 0, 0, 0, 0, 0],
    "hyaw":    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    # Left foot: stance 0..4 (+0.33 -> -0.33 linearly for constant ground speed), swing 4..8.
    "lx":      [0.10, 0.10, 0.10, 0.10, 0.10, 0.11, 0.11, 0.10, 0.10],
    "ly":      [0.00, 0.00, 0.00, 0.01, 0.04, 0.10, 0.09, 0.05, 0.00],
    "lz":      [0.33, 0.165, 0.00, -0.165, -0.33, -0.14, 0.08, 0.27, 0.33],
    "lyaw":    [3, 3, 3, 3, 3, 3, 3, 3, 3],
    "lpitch":  [-14, 0, 0, 10, 24, 16, 4, -8, -14],
    # Right foot: swing 0..4, stance 4..8 (+0.33 -> -0.33).
    "rx":      [-0.10, -0.11, -0.11, -0.10, -0.10, -0.10, -0.10, -0.10, -0.10],
    "ry":      [0.04, 0.10, 0.09, 0.05, 0.00, 0.00, 0.00, 0.01, 0.04],
    "rz":      [-0.33, -0.14, 0.08, 0.27, 0.33, 0.165, 0.00, -0.165, -0.33],
    "ryaw":    [-3, -3, -3, -3, -3, -3, -3, -3, -3],
    "rpitch":  [24, 16, 4, -8, -14, 0, 0, 10, 24],
    # Shoulder-relative hands (game frame): relaxed opposite arm swing, slightly bent elbows.
    "hlx":     [0.06, 0.07, 0.07, 0.06, 0.04, 0.05, 0.06, 0.06, 0.06],
    "hly":     [-0.50, -0.52, -0.54, -0.51, -0.47, -0.50, -0.53, -0.51, -0.50],
    "hlz":     [-0.18, -0.12, 0.00, 0.14, 0.22, 0.14, 0.00, -0.13, -0.18],
    "hrx":     [-0.04, -0.05, -0.06, -0.06, -0.06, -0.07, -0.07, -0.06, -0.04],
    "hry":     [-0.47, -0.50, -0.53, -0.51, -0.50, -0.52, -0.54, -0.51, -0.47],
    "hrz":     [0.22, 0.14, 0.00, -0.13, -0.18, -0.12, 0.00, 0.14, 0.22],
    "gl":      [0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28],
    "gr":      [0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 0.28],
}

# ---- 3. Field_Run (0.767 s loop -> 23 frames, 0..23) ----
# Athletic outfielder sprint: forward lean, high knee drive, strong opposite arm pump (both arms free),
# stride ~1.8 m per cycle (matching stadium.ts stride / 1.8 phasing).
# 8 phases: 0 L contact, 1 L mid-stance, 2 L push-off / R knee high, 3 flight,
#           4 R contact / L heel kick, 5 R mid-stance, 6 R push-off / L knee high, 7 flight, 8 (= 0).
RUN_END = 23
RUN_DUR = RUN_END / FPS  # 0.7667 s
RUN_T = [i * RUN_DUR / 8 for i in range(9)]
RUN_K = {
    "turn":    [-7, -2, 5, 8, 7, 2, -5, -8, -7],
    "sturn":   [13, 3, -10, -16, -13, -3, 10, 16, 13],
    "lean":    [16, 17, 18, 16, 16, 17, 18, 16, 16],
    "roll":    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    "drop":    [0.08, 0.13, 0.07, 0.015, 0.08, 0.13, 0.07, 0.015, 0.08],
    "shift":   [0.06, 0.07, 0.08, 0.07, 0.06, 0.07, 0.08, 0.07, 0.06],
    "px":      [0.01, 0.02, 0.01, 0.00, -0.01, -0.02, -0.01, 0.00, 0.01],
    "hpitch":  [-6, -6, -7, -6, -6, -6, -7, -6, -6],
    "hyaw":    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    # Feet: strong athletic stride (+0.42..-0.46 m), high knee drive & heel kick-up
    "lx":      [0.10, 0.10, 0.10, 0.11, 0.11, 0.11, 0.11, 0.10, 0.10],
    "ly":      [0.00, 0.00, 0.01, 0.14, 0.38, 0.36, 0.28, 0.12, 0.00],
    "lz":      [0.36, 0.10, -0.18, -0.42, -0.46, -0.04, 0.36, 0.46, 0.36],
    "lyaw":    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    "lpitch":  [-6, 0, 18, 30, 26, 8, -4, -8, -6],
    "rx":      [-0.11, -0.11, -0.11, -0.10, -0.10, -0.10, -0.10, -0.11, -0.11],
    "ry":      [0.38, 0.36, 0.28, 0.12, 0.00, 0.00, 0.01, 0.14, 0.38],
    "rz":      [-0.46, -0.04, 0.36, 0.46, 0.36, 0.10, -0.18, -0.42, -0.46],
    "ryaw":    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    "rpitch":  [26, 8, -4, -8, -6, 0, 18, 30, 26],
    # Shoulder-relative hands: symmetrical athletic sprint arm pump (bent ~90 deg elbows)
    "hlx":     [0.08, 0.06, 0.00, -0.05, -0.06, 0.00, 0.06, 0.08, 0.08],
    "hly":     [-0.34, -0.36, -0.24, -0.14, -0.14, -0.26, -0.36, -0.34, -0.34],
    "hlz":     [-0.22, -0.02, 0.22, 0.35, 0.32, 0.14, -0.08, -0.22, -0.22],
    "hrx":     [0.06, 0.00, -0.06, -0.08, -0.08, -0.06, 0.00, 0.05, 0.06],
    "hry":     [-0.14, -0.26, -0.36, -0.34, -0.34, -0.36, -0.24, -0.14, -0.14],
    "hrz":     [0.32, 0.14, -0.08, -0.22, -0.22, -0.02, 0.22, 0.35, 0.32],
    "gl":      [0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55],
    "gr":      [0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 0.55],
}

# ---- 4. Field_Pickup (0.70 s -> 21 frames, 0..21) ----
# Run-in, deep hip & knee bend, one-handed scoop of a ground ball right beside the right foot (t = 0.34 s),
# then explosive rise into balanced gather ready to throw.
PICKUP_END = 21
PICKUP_T = [0.00, 0.16, 0.34, 0.52, 0.70]
PICKUP_K = {
    "turn":    [-4, 4, 14, -6, -18],
    "sturn":   [6, 6, 10, -4, -6],
    "lean":    [18, 44, 60, 30, 14],
    "roll":    [0, 6, 10, 4, 0],  # slight dip of right shoulder to reach ground cleanly
    "drop":    [0.10, 0.34, 0.48, 0.24, 0.13],
    "shift":   [0.06, 0.12, 0.16, 0.14, 0.10],
    "px":      [0.00, -0.04, -0.08, -0.04, 0.00],
    # Head tracks the ground ball into the right hand, then snaps up to the target.
    "hpitch":  [10, 26, 36, 12, -2],
    "hyaw":    [0, -6, -10, 0, 0],
    # Left foot strides forward to brace; right foot plants beside the ball pickup spot.
    "lx":      [0.12, 0.18, 0.20, 0.18, 0.16],
    "ly":      [0.06, 0.00, 0.00, 0.00, 0.00],
    "lz":      [0.34, 0.44, 0.46, 0.42, 0.32],
    "lyaw":    [4, 10, 12, 8, 6],
    "lpitch":  [0, 0, 0, 0, 0],
    "rx":      [-0.12, -0.20, -0.22, -0.20, -0.18],
    "ry":      [0.14, 0.02, 0.00, 0.04, 0.00],
    "rz":      [-0.28, -0.02, 0.06, 0.00, -0.14],
    "ryaw":    [-4, -14, -18, -22, -28],
    "rpitch":  [16, 8, 6, 12, 4],
    # Game-space hands: right hand drops down to scoop ground ball near right foot (y=0.14 wrist -> fingertips at 0.04 m),
    # left arm swings out/back for athletic counterbalance, then both gather toward chest.
    "hlx":     [0.24, 0.38, 0.46, 0.30, 0.14],
    "hly":     [1.06, 0.92, 0.84, 1.04, 1.12],
    "hlz":     [0.26, 0.12, -0.04, 0.22, 0.32],
    "hrx":     [-0.22, -0.24, -0.20, -0.20, -0.12],
    "hry":     [0.98, 0.42, 0.14, 0.88, 1.10],
    "hrz":     [0.10, 0.34, 0.38, 0.38, 0.32],
    # Right hand opens to scoop, then snaps shut around the ball at pickup!
    "gl":      [0.35, 0.20, 0.15, 0.25, 0.35],
    "gr":      [0.25, 0.15, 0.30, 0.92, 0.92],
}

# ---- 5. Field_Throw (0.80 s -> 24 frames, 0..24; release at 0.45 s) ----
# Athletic cricket overarm throw: gather -> crow-hop -> side-on back-foot plant (throwing arm cocked back,
# front left arm pointing straight at target) -> front-foot brace & hip-shoulder whip -> overarm release at 0.45 s
# -> full athletic follow-through across body and recovery step.
THROW_END = 24
THROW_T = [0.00, 0.13, 0.27, 0.37, 0.45, 0.60, 0.80]
THROW_K = {
    "turn":    [-18, -64, -86, -34, 10, 46, 18],
    "sturn":   [-6, -12, -14, -12, 14, 16, 4],
    "lean":    [14, 4, -6, 10, 22, 36, 16],
    "roll":    [0, -4, -8, -4, 4, 8, 2],
    "drop":    [0.14, -0.06, 0.12, 0.14, 0.08, 0.16, 0.10],
    "shift":   [0.02, 0.10, -0.02, 0.24, 0.32, 0.46, 0.56],
    "px":      [0.00, -0.04, -0.04, 0.02, 0.04, 0.06, 0.02],
    "hpitch":  [0, 0, -2, 0, 2, 6, 2],
    "hyaw":    [0, 0, 0, 0, 0, 0, 0],
    # Feet: crow-hop (0.13) -> back right foot plants side-on (0.27) -> front left braces (0.37..0.60) -> right swings through.
    "lx":      [0.16, 0.14, 0.12, 0.06, 0.06, 0.06, 0.10],
    "ly":      [0.00, 0.20, 0.16, 0.00, 0.00, 0.00, 0.00],
    "lz":      [0.24, 0.34, 0.44, 0.64, 0.64, 0.64, 0.62],
    "lyaw":    [4, -36, -42, -12, -8, -6, 0],
    "lpitch":  [0, 12, 6, 0, 0, 0, 0],
    "rx":      [-0.18, -0.10, -0.06, -0.04, -0.02, 0.04, -0.14],
    "ry":      [0.00, 0.14, 0.00, 0.02, 0.10, 0.22, 0.00],
    "rz":      [-0.14, -0.16, -0.24, -0.24, -0.14, 0.32, 0.58],
    "ryaw":    [-24, -76, -84, -78, -62, -24, -10],
    "rpitch":  [4, 16, 0, 12, 24, 22, 0],
    # Shoulder-relative hands (game frame):
    # Left (front) arm points straight at the target (+Z) at side-on load (0.27), then pulls sharply into left ribs.
    "hlx":     [-0.04, 0.04, 0.02, 0.10, 0.16, 0.24, 0.16],
    "hly":     [-0.22, -0.04, 0.06, -0.22, -0.34, -0.32, -0.40],
    "hlz":     [0.34, 0.46, 0.52, 0.26, 0.06, -0.16, 0.12],
    # Right (throwing) arm: gather -> cock back behind shoulder -> whip high overarm release (0.45) -> slash down & across.
    "hrx":     [0.06, -0.20, -0.22, -0.18, -0.08, 0.30, 0.04],
    "hry":     [-0.22, -0.14, 0.16, 0.34, 0.46, -0.32, -0.40],
    "hrz":     [0.34, -0.18, -0.38, -0.14, 0.26, 0.32, 0.22],
    # Right elbow pole offsets relative to right shoulder (keeps elbow high on cocking/whip, never drops).
    "prx":     [-0.40, -0.55, -0.58, -0.45, -0.32, 0.20, -0.35],
    "pry":     [-0.35, -0.10, 0.18, 0.45, 0.35, -0.15, -0.35],
    "prz":     [-0.35, -0.50, -0.55, -0.10, 0.15, 0.45, -0.30],
    # Grip: holds ball tightly until release at 0.45 s, opens smoothly after release.
    "gl":      [0.35, 0.20, 0.12, 0.55, 0.65, 0.45, 0.25],
    "gr":      [0.92, 0.92, 0.92, 0.92, 0.22, 0.18, 0.25],
}

# ---- 6. Field_Catch (0.70 s -> 21 frames, 0..21) ----
# Two-handed catch at chest height: poised -> hands come together to meet ball (0.16) -> soft-hands give
# absorbing impact into chest with knee cushion (0.28) -> secure hold (0.48..0.70).
CATCH_END = 21
CATCH_T = [0.00, 0.16, 0.28, 0.48, 0.70]
CATCH_K = {
    "turn":    [0, 0, 2, 2, 0],
    "sturn":   [0, 0, 2, 2, 0],
    "lean":    [16, 18, 10, 12, 12],
    "roll":    [0, 0, 0, 0, 0],
    "drop":    [0.16, 0.14, 0.24, 0.16, 0.15],
    "shift":   [0.04, 0.08, -0.02, 0.02, 0.02],
    "px":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "hpitch":  [0, -2, 8, 6, 4],
    "hyaw":    [0, 0, 0, 0, 0],
    # Balanced wide athletic base absorbing the catch
    "lx":      [0.24, 0.24, 0.25, 0.24, 0.24],
    "ly":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "lz":      [0.12, 0.14, 0.14, 0.12, 0.12],
    "lyaw":    [10, 10, 10, 10, 10],
    "lpitch":  [0, 0, 0, 0, 0],
    "rx":      [-0.24, -0.24, -0.25, -0.24, -0.24],
    "ry":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "rz":      [-0.06, -0.06, -0.06, -0.06, -0.06],
    "ryaw":    [-10, -10, -10, -10, -10],
    "rpitch":  [0, 0, 0, 0, 0],
    # Game-space hands: open ready -> meet together at chest height (z=0.48) -> cushion/give back to chest (z=0.24) -> hold.
    "hlx":     [0.16, 0.055, 0.045, 0.048, 0.050],
    "hly":     [1.12, 1.24, 1.12, 1.14, 1.14],
    "hlz":     [0.42, 0.48, 0.24, 0.26, 0.27],
    "hrx":     [-0.16, -0.055, -0.045, -0.048, -0.050],
    "hry":     [1.12, 1.24, 1.12, 1.14, 1.14],
    "hrz":     [0.42, 0.48, 0.24, 0.26, 0.27],
    # Open cupped hands on meet (0.16), snapping shut around ball on give (0.28) and held securely.
    "gl":      [0.12, 0.10, 0.85, 0.85, 0.82],
    "gr":      [0.12, 0.10, 0.85, 0.85, 0.82],
}

# ---- 7. Field_Dive (1.00 s -> 30 frames, 0..30) ----
# Full-length dive to the fielder's right (-X): explosive push-off (0.00) -> full horizontal airborne extension
# with right arm stretched out (0.18) -> land on right side (0.42) -> slide & plant left hand to brace (0.68)
# -> push up onto feet into rising crouch (1.00).
DIVE_END = 30
DIVE_T = [0.00, 0.18, 0.42, 0.68, 0.86, 1.00]
DIVE_K = {
    "turn":    [-12, -10, -8, -16, -10, -4],
    "sturn":   [-6, -4, -4, -6, -4, 0],
    "lean":    [24, 6, 8, 34, 40, 28],
    # Positive roll = dive toward character's right (-X) via Blender R_y(-roll).
    "roll":    [24, 78, 82, 52, 26, 10],
    # Pelvis target height above turf (converted using actual rest pelvis height in build()).
    "py":      [0.62, 0.56, 0.24, 0.34, 0.50, 0.66],
    "shift":   [0.06, 0.08, 0.08, 0.06, 0.08, 0.08],
    "px":      [-0.08, -0.22, -0.26, -0.14, -0.06, -0.02],
    "hpitch":  [0, -10, -6, 12, 10, 4],
    "hyaw":    [-16, -24, -18, -8, -4, 0],
    # Feet (game space, ly/ry are height offsets above foot_y): push off -> airborne trailing (+X) -> land -> tuck under.
    "lx":      [0.28, 0.62, 0.52, 0.34, 0.24, 0.22],
    "ly":      [0.00, 0.44, 0.18, 0.02, 0.00, 0.00],
    "lz":      [-0.04, -0.04, -0.02, 0.14, 0.22, 0.22],
    "lyaw":    [10, 12, 14, 12, 10, 10],
    "lpitch":  [16, 28, 20, 8, 4, 0],
    "rx":      [-0.36, 0.54, 0.54, 0.18, -0.10, -0.20],
    "ry":      [0.04, 0.30, 0.05, 0.02, 0.00, 0.00],
    "rz":      [0.10, 0.08, 0.08, -0.12, -0.10, -0.06],
    "ryaw":    [-28, -14, -12, -16, -14, -12],
    "rpitch":  [6, 26, 18, 12, 8, 4],
    # Game-space hands: right arm fully extended to fielder's right (-X) during dive & landing, then draws ball in;
    # left arm reaches for balance, then plants on turf to push up into get-up start.
    "hlx":     [0.10, -0.58, -0.64, -0.18, 0.08, 0.28],
    "hly":     [0.86, 0.68, 0.24, 0.10, 0.26, 0.72],
    "hlz":     [0.34, 0.34, 0.36, 0.36, 0.36, 0.30],
    "hrx":     [-0.56, -1.26, -1.24, -0.44, -0.28, -0.22],
    "hry":     [0.72, 0.48, 0.16, 0.40, 0.62, 0.80],
    "hrz":     [0.24, 0.20, 0.22, 0.28, 0.28, 0.26],
    # Right hand opens at full stretch, closes around ball on impact and holds through get-up.
    "gl":      [0.20, 0.15, 0.10, 0.05, 0.15, 0.25],
    "gr":      [0.15, 0.12, 0.90, 0.92, 0.92, 0.90],
}

# ---- 8. Keep_Crouch (1.00 s loop -> 30 frames, 0..30) ----
# Deep wicket-keeper squat behind the stumps: thighs near horizontal, balanced on the balls of the feet,
# gloves cupped low together in front of the knees, eyes locked down the pitch, slight athletic rock.
KEEP_CROUCH_END = 30
KEEP_CROUCH_DUR = KEEP_CROUCH_END / FPS  # 1.000 s
KEEP_CROUCH_T = [i * KEEP_CROUCH_DUR / 8 for i in range(9)]
KEEP_CROUCH_K = {
    "turn":    [1.5, 1.0, -0.5, -1.5, -1.5, -1.0, 0.5, 1.5, 1.5],
    "sturn":   [-1.5, -1.0, 0.5, 1.5, 1.5, 1.0, -0.5, -1.5, -1.5],
    "lean":    [35, 37, 36, 34, 35, 37, 36, 34, 35],
    "roll":    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    "drop":    [0.44, 0.46, 0.45, 0.42, 0.44, 0.46, 0.45, 0.42, 0.44],
    "shift":   [0.05, 0.06, 0.055, 0.04, 0.05, 0.06, 0.055, 0.04, 0.05],
    "px":      [0.018, 0.010, -0.008, -0.018, -0.018, -0.010, 0.008, 0.018, 0.018],
    # Head stays level and up so eyes look straight down the pitch from the low squat.
    "hpitch":  [-10, -11, -10.5, -9, -10, -11, -10.5, -9, -10],
    "hyaw":    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    # Wide squat stance, toes turned slightly out, weight poised on the balls of the feet.
    "lx":      [0.27, 0.27, 0.27, 0.265, 0.27, 0.27, 0.27, 0.265, 0.27],
    "ly":      [0.020, 0.025, 0.022, 0.016, 0.020, 0.025, 0.022, 0.016, 0.020],
    "lz":      [0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04],
    "lyaw":    [18, 18, 18, 18, 18, 18, 18, 18, 18],
    "lpitch":  [14, 16, 15, 12, 14, 16, 15, 12, 14],
    "rx":      [-0.27, -0.27, -0.27, -0.265, -0.27, -0.27, -0.27, -0.265, -0.27],
    "ry":      [0.020, 0.025, 0.022, 0.016, 0.020, 0.025, 0.022, 0.016, 0.020],
    "rz":      [-0.02, -0.02, -0.02, -0.02, -0.02, -0.02, -0.02, -0.02, -0.02],
    "ryaw":    [-18, -18, -18, -18, -18, -18, -18, -18, -18],
    "rpitch":  [14, 16, 15, 12, 14, 16, 15, 12, 14],
    # Gloves together low in front of knees (17 cm wrist spacing lets the padded gauntlets touch cleanly).
    "hlx":     [0.090, 0.088, 0.084, 0.082, 0.084, 0.086, 0.090, 0.092, 0.090],
    "hly":     [0.40, 0.38, 0.39, 0.42, 0.40, 0.38, 0.39, 0.42, 0.40],
    "hlz":     [0.45, 0.46, 0.455, 0.44, 0.45, 0.46, 0.455, 0.44, 0.45],
    "hrx":     [-0.082, -0.084, -0.088, -0.090, -0.088, -0.086, -0.082, -0.080, -0.082],
    "hry":     [0.40, 0.38, 0.39, 0.42, 0.40, 0.38, 0.39, 0.42, 0.40],
    "hrz":     [0.45, 0.46, 0.455, 0.44, 0.45, 0.46, 0.455, 0.44, 0.45],
    "gl":      [0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14],
    "gr":      [0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14, 0.14],
}

# ---- 9. Keep_Rise (0.60 s -> 18 frames, 0..18) ----
# Smooth athletic rise from Keep_Crouch with the bounce of the ball: hips lift cleanly, head stays steady,
# gloves rise together from low cup up to waist/chest taking height.
KEEP_RISE_END = 18
KEEP_RISE_T = [0.00, 0.14, 0.30, 0.46, 0.60]
KEEP_RISE_K = {
    "turn":    [0, 0, 0, 0, 0],
    "sturn":   [0, 0, 0, 0, 0],
    "lean":    [35, 31, 24, 18, 16],
    "roll":    [0, 0, 0, 0, 0],
    "drop":    [0.44, 0.37, 0.25, 0.17, 0.14],
    "shift":   [0.05, 0.06, 0.06, 0.05, 0.04],
    "px":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "hpitch":  [-10, -8, -4, -2, -1],
    "hyaw":    [0, 0, 0, 0, 0],
    # Feet settle flat as the keeper rises out of the squat.
    "lx":      [0.27, 0.27, 0.26, 0.25, 0.25],
    "ly":      [0.020, 0.014, 0.005, 0.00, 0.00],
    "lz":      [0.04, 0.05, 0.07, 0.08, 0.08],
    "lyaw":    [18, 16, 14, 12, 12],
    "lpitch":  [14, 10, 4, 0, 0],
    "rx":      [-0.27, -0.27, -0.26, -0.25, -0.25],
    "ry":      [0.020, 0.014, 0.005, 0.00, 0.00],
    "rz":      [-0.02, -0.02, -0.03, -0.04, -0.04],
    "ryaw":    [-18, -16, -14, -12, -12],
    "rpitch":  [14, 10, 4, 0, 0],
    # Gloves stay close together and track up smoothly with the bounce.
    "hlx":     [0.086, 0.086, 0.084, 0.080, 0.078],
    "hly":     [0.40, 0.56, 0.78, 0.96, 1.02],
    "hlz":     [0.45, 0.47, 0.49, 0.49, 0.47],
    "hrx":     [-0.086, -0.086, -0.084, -0.080, -0.078],
    "hry":     [0.40, 0.56, 0.78, 0.96, 1.02],
    "hrz":     [0.45, 0.47, 0.49, 0.49, 0.47],
    "gl":      [0.14, 0.13, 0.12, 0.12, 0.12],
    "gr":      [0.14, 0.13, 0.12, 0.12, 0.12],
}

# ---- 10. Keep_Take (0.60 s -> 18 frames, 0..18) ----
# Gloves take the ball cleanly at waist/chest height (0.12 s), give softly backward into the body with knee
# cushion (0.26 s), then hold securely ready to return or break the stumps (0.44..0.60 s).
KEEP_TAKE_END = 18
KEEP_TAKE_T = [0.00, 0.12, 0.26, 0.44, 0.60]
KEEP_TAKE_K = {
    "turn":    [0, 0, 3, 2, 0],
    "sturn":   [0, 0, 3, 2, 0],
    "lean":    [16, 18, 11, 13, 13],
    "roll":    [0, 0, 0, 0, 0],
    "drop":    [0.14, 0.13, 0.23, 0.16, 0.14],
    "shift":   [0.04, 0.08, -0.04, 0.01, 0.02],
    "px":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "hpitch":  [-1, -2, 8, 5, 3],
    "hyaw":    [0, 0, 0, 0, 0],
    "lx":      [0.25, 0.25, 0.26, 0.25, 0.25],
    "ly":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "lz":      [0.08, 0.10, 0.10, 0.08, 0.08],
    "lyaw":    [12, 12, 12, 12, 12],
    "lpitch":  [0, 0, 0, 0, 0],
    "rx":      [-0.25, -0.25, -0.26, -0.25, -0.25],
    "ry":      [0.00, 0.00, 0.00, 0.00, 0.00],
    "rz":      [-0.04, -0.04, -0.04, -0.04, -0.04],
    "ryaw":    [-12, -12, -12, -12, -12],
    "rpitch":  [0, 0, 0, 0, 0],
    # Gloves meet the ball out in front (z=0.52), give softly to sternum (z=0.25), then hold poised (z=0.30).
    "hlx":     [0.078, 0.072, 0.068, 0.070, 0.072],
    "hly":     [1.02, 1.06, 0.96, 1.04, 1.05],
    "hlz":     [0.47, 0.52, 0.25, 0.30, 0.31],
    "hrx":     [-0.078, -0.072, -0.068, -0.070, -0.072],
    "hry":     [1.02, 1.06, 0.96, 1.04, 1.05],
    "hrz":     [0.47, 0.52, 0.25, 0.30, 0.31],
    # Open cupped gloves at take (0.12 s), closing firmly around the ball through the give and hold.
    "gl":      [0.12, 0.10, 0.86, 0.84, 0.82],
    "gr":      [0.12, 0.10, 0.86, 0.84, 0.82],
}

# ---- 11 & 12. Keep_DiveR / Keep_DiveL (1.00 s -> 30 frames, 0..30) ----
# Full-length wicket-keeper dive to the right (-X) / left (+X): launches out of the keeper crouch with BOTH
# gloves extended together toward the edge/wide, lands on the side protecting the take, then starts pushing up.
KEEP_DIVE_END = 30
KEEP_DIVE_T = [0.00, 0.18, 0.40, 0.66, 0.85, 1.00]
KEEP_DIVER_K = {
    "turn":    [-10, -8, -6, -14, -8, -4],
    "sturn":   [-6, -4, -4, -6, -4, 0],
    "lean":    [28, 8, 10, 34, 38, 28],
    # Positive roll = dive toward keeper's right (-X) via Blender R_y(-roll).
    "roll":    [28, 82, 86, 56, 28, 12],
    "py":      [0.54, 0.58, 0.23, 0.34, 0.50, 0.64],
    "shift":   [0.06, 0.08, 0.08, 0.06, 0.08, 0.08],
    "px":      [-0.10, -0.24, -0.28, -0.16, -0.06, -0.02],
    "hpitch":  [-2, -10, -6, 12, 10, 4],
    "hyaw":    [-18, -26, -20, -10, -4, 0],
    "lx":      [0.28, 0.64, 0.54, 0.34, 0.25, 0.23],
    "ly":      [0.01, 0.46, 0.18, 0.02, 0.00, 0.00],
    "lz":      [-0.02, -0.04, -0.02, 0.14, 0.20, 0.20],
    "lyaw":    [12, 12, 14, 12, 12, 12],
    "lpitch":  [16, 28, 20, 8, 4, 0],
    "rx":      [-0.34, 0.54, 0.52, 0.18, -0.10, -0.22],
    "ry":      [0.04, 0.30, 0.05, 0.02, 0.00, 0.00],
    "rz":      [0.08, 0.08, 0.06, -0.12, -0.10, -0.06],
    "ryaw":    [-28, -14, -12, -16, -14, -12],
    "rpitch":  [8, 26, 18, 12, 8, 4],
    # Both gloves reach out together toward -X during full stretch (0.18..0.40), then right glove cradles ball
    # while left hand braces on turf to start the push-up.
    "hlx":     [-0.22, -1.08, -1.02, -0.20, 0.08, 0.24],
    "hly":     [0.64, 0.64, 0.32, 0.12, 0.30, 0.72],
    "hlz":     [0.42, 0.32, 0.34, 0.38, 0.38, 0.34],
    "hrx":     [-0.44, -1.24, -1.20, -0.40, -0.22, -0.18],
    "hry":     [0.56, 0.52, 0.22, 0.44, 0.66, 0.82],
    "hrz":     [0.38, 0.26, 0.28, 0.32, 0.32, 0.30],
    # Both gloves open at full reach, snapping shut on impact to secure the catch.
    "gl":      [0.14, 0.10, 0.86, 0.20, 0.25, 0.30],
    "gr":      [0.14, 0.10, 0.90, 0.92, 0.92, 0.90],
}


def _mirror_dive_channels(src: dict[str, list[float]]) -> dict[str, list[float]]:
    """Mirror a right-side dive channel table cleanly to the keeper's left (+X)."""
    neg = lambda xs: [-x for x in xs]
    return {
        "turn": neg(src["turn"]),
        "sturn": neg(src["sturn"]),
        "lean": list(src["lean"]),
        "roll": neg(src["roll"]),
        "py": list(src["py"]),
        "shift": list(src["shift"]),
        "px": neg(src["px"]),
        "hpitch": list(src["hpitch"]),
        "hyaw": neg(src["hyaw"]),
        "lx": neg(src["rx"]),
        "ly": list(src["ry"]),
        "lz": list(src["rz"]),
        "lyaw": neg(src["ryaw"]),
        "lpitch": list(src["rpitch"]),
        "rx": neg(src["lx"]),
        "ry": list(src["ly"]),
        "rz": list(src["lz"]),
        "ryaw": neg(src["lyaw"]),
        "rpitch": list(src["lpitch"]),
        "hlx": neg(src["hrx"]),
        "hly": list(src["hry"]),
        "hlz": list(src["hrz"]),
        "hrx": neg(src["hlx"]),
        "hry": list(src["hly"]),
        "hrz": list(src["hlz"]),
        "gl": list(src["gr"]),
        "gr": list(src["gl"]),
    }


KEEP_DIVEL_K = _mirror_dive_channels(KEEP_DIVER_K)

# ---- 13. Keep_Stump (0.60 s -> 18 frames, 0..18) ----
# Quick stumping swipe of the gloves at the stumps: gather to the side (0.00..0.10 s) -> explosive lunge &
# two-gloved whip across the bails at stump height (0.24 s) -> follow-through (0.38 s) -> rise & show ball (0.60 s).
KEEP_STUMP_END = 18
KEEP_STUMP_T = [0.00, 0.10, 0.24, 0.38, 0.60]
KEEP_STUMP_K = {
    "turn":    [-16, -24, 18, 28, 10],
    "sturn":   [-10, -14, 16, 20, 6],
    "lean":    [28, 32, 38, 28, 14],
    "roll":    [4, 6, -4, -6, 0],
    "drop":    [0.30, 0.34, 0.32, 0.22, 0.12],
    "shift":   [0.04, 0.08, 0.28, 0.24, 0.12],
    "px":      [-0.08, -0.10, 0.04, 0.06, 0.02],
    # Eyes locked on the bails during the swipe, then flick up toward the square-leg umpire.
    "hpitch":  [10, 12, 16, 8, -4],
    "hyaw":    [-6, -8, 4, 8, 4],
    # Front left foot lunges forward toward the stumps; back right foot drives off the toes.
    "lx":      [0.24, 0.26, 0.22, 0.22, 0.22],
    "ly":      [0.00, 0.02, 0.00, 0.00, 0.00],
    "lz":      [0.14, 0.24, 0.46, 0.46, 0.32],
    "lyaw":    [14, 14, 10, 10, 12],
    "lpitch":  [0, 4, 0, 0, 0],
    "rx":      [-0.24, -0.24, -0.22, -0.22, -0.22],
    "ry":      [0.00, 0.01, 0.04, 0.02, 0.00],
    "rz":      [-0.08, -0.10, -0.16, -0.14, -0.10],
    "ryaw":    [-18, -22, -26, -20, -14],
    "rpitch":  [8, 12, 22, 14, 4],
    # Gloves gather slightly right -> whip forward/across the bails (y~0.74, z~0.70) -> lift in appeal.
    "hlx":     [-0.10, -0.14, 0.20, 0.34, 0.12],
    "hly":     [0.76, 0.72, 0.74, 0.88, 1.12],
    "hlz":     [0.42, 0.46, 0.66, 0.56, 0.36],
    "hrx":     [-0.26, -0.30, 0.06, 0.20, -0.06],
    "hry":     [0.76, 0.72, 0.74, 0.88, 1.18],
    "hrz":     [0.42, 0.48, 0.72, 0.58, 0.36],
    "gl":      [0.78, 0.82, 0.85, 0.82, 0.75],
    "gr":      [0.90, 0.92, 0.92, 0.90, 0.88],
}

CLIP_ORDER = (
    "Field_Ready",
    "Field_Walk",
    "Field_Run",
    "Field_Pickup",
    "Field_Throw",
    "Field_Catch",
    "Field_Dive",
    "Keep_Crouch",
    "Keep_Rise",
    "Keep_Take",
    "Keep_DiveR",
    "Keep_DiveL",
    "Keep_Stump",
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
    src = Path(src_path) if src_path is not None else PUBLIC_ASSETS_DIR / "fielder.glb"
    dst = Path(out_path) if out_path is not None else src
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src))
    scene = bpy.context.scene
    scene.render.fps = FPS
    arm = next(o for o in scene.objects if o.type == "ARMATURE")

    # Drop legacy generated fielder clips (Ready, Throw, Celebrate — never played at runtime and vulnerable to
    # truncation on re-export, matching anim_bowl.py / anim_bat.py) and any importer ArmatureAction* helpers.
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
    pelvis_z = rest["pelvis"].to_translation().z
    arm_len = {
        s: (
            (rest[f"lowerarm_{s}"].to_translation() - rest[f"upperarm_{s}"].to_translation()).length
            + (rest[f"hand_{s}"].to_translation() - rest[f"lowerarm_{s}"].to_translation()).length
        )
        for s in "lr"
    }

    # Anatomical hand rest bases (columns = fwd, rad, fwd x rad) and local finger curl axes.
    hand_basis_rest: dict[str, Matrix] = {}
    finger_axes: dict[str, list[tuple[str, Vector, float]]] = {"l": [], "r": []}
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
                    finger_axes[s].append((bn, axis_local, ang))
        for seg, ang in ((2, 0.55), (3, 0.45)):
            bn = f"thumb_{seg:02d}_{s}"
            if bn in rest:
                axis_local = (rest[bn].to_quaternion().inverted() @ curl_axis_w).normalized()
                finger_axes[s].append((bn, axis_local, ang))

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

    def set_fingers(side: str, grip: float, frame: int):
        g = max(0.0, min(1.0, grip))
        for bn, axis_local, ang in finger_axes[side]:
            pb = bone(bn)
            pb.rotation_quaternion = Matrix.Rotation(ang * g, 3, axis_local).to_quaternion()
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

    def pose_body_and_legs(v: dict[str, float], tg: dict, *, dive: bool = False):
        roll = v["roll"]
        drop = (pelvis_z - v["py"]) if dive else v["drop"]
        hips = (
            Matrix.Rotation(v["turn"] * D2R, 3, "Z")
            @ Matrix.Rotation(-roll * D2R, 3, "Y")
            @ Matrix.Rotation(v["lean"] * D2R, 3, "X")
        )
        rot_about("pelvis", hips, G(v["px"], -drop, v["shift"]))
        rot_about("spine_02", Matrix.Rotation(v["sturn"] * 0.5 * D2R, 3, "Z"))
        rot_about("spine_03", Matrix.Rotation(v["sturn"] * 0.5 * D2R, 3, "Z"))
        # Head counter-rotates to stay level and track target/ball.
        total_turn = v["turn"] + v["sturn"]
        head_undo_z = 0.85 if not dive else 0.60
        head_undo_x = 0.72 if not dive else 0.55
        head_undo_y = 0.72 if dive else 0.60
        head_R = (
            Matrix.Rotation((-total_turn * head_undo_z + v["hyaw"]) * D2R, 3, "Z")
            @ Matrix.Rotation((roll * head_undo_y) * D2R, 3, "Y")
            @ Matrix.Rotation((-v["lean"] * head_undo_x + v["hpitch"]) * D2R, 3, "X")
        )
        rot_about("Head", head_R)

        # Feet (clamped >= foot_y so shoes never dip into the grass) and forward knee poles.
        ly = max(foot_y, foot_y + v["ly"])
        ry = max(foot_y, foot_y + v["ry"])
        lyaw, ryaw = v["lyaw"] * D2R, v["ryaw"] * D2R
        lpitch, rpitch = v["lpitch"] * D2R, v["rpitch"] * D2R
        tg["foot_l"].location = G(v["lx"], ly, v["lz"])
        tg["foot_r"].location = G(v["rx"], ry, v["rz"])

        if dive:
            pelvis_pos = (W @ bone("pelvis").matrix).to_translation()
            z_l, z_r = (0.15, 0.05) if roll >= 0 else (0.05, 0.15)
            knee_l = (pelvis_pos + tg["foot_l"].location) * 0.5 + Vector((0.0, -0.85, z_l))
            knee_r = (pelvis_pos + tg["foot_r"].location) * 0.5 + Vector((0.0, -0.85, z_r))
            tg["pole_leg_l"].location = knee_l
            tg["pole_leg_r"].location = knee_r
            foot_roll = Matrix.Rotation(-roll * 0.82 * D2R, 3, "Y")
            tg["foot_l"].rotation_quaternion = (Matrix.Rotation(lyaw, 3, "Z") @ foot_roll @ Matrix.Rotation(lpitch, 3, "X") @ rest_rot["foot_l"]).to_quaternion()
            tg["foot_r"].rotation_quaternion = (Matrix.Rotation(ryaw, 3, "Z") @ foot_roll @ Matrix.Rotation(rpitch, 3, "X") @ rest_rot["foot_r"]).to_quaternion()
        else:
            knee_h = 0.40 if drop > 0.32 else 0.58
            tg["pole_leg_l"].location = G(v["lx"] + math.sin(lyaw) * 0.85 + 0.08, knee_h, v["lz"] + math.cos(lyaw) * 0.85)
            tg["pole_leg_r"].location = G(v["rx"] + math.sin(ryaw) * 0.85 - 0.08, knee_h, v["rz"] + math.cos(ryaw) * 0.85)
            tg["foot_l"].rotation_quaternion = (Matrix.Rotation(lyaw, 3, "Z") @ Matrix.Rotation(lpitch, 3, "X") @ rest_rot["foot_l"]).to_quaternion()
            tg["foot_r"].rotation_quaternion = (Matrix.Rotation(ryaw, 3, "Z") @ Matrix.Rotation(rpitch, 3, "X") @ rest_rot["foot_r"]).to_quaternion()

    def key_frame(tg: dict, f: int, gl: float, gr: float):
        set_fingers("l", gl, f)
        set_fingers("r", gr, f)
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
        dive: bool = False,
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
            pose_body_and_legs(v, tg, dive=dive)
            bpy.context.view_layer.update()
            shl = (W @ bone("upperarm_l").matrix).to_translation()
            shr = (W @ bone("upperarm_r").matrix).to_translation()
            hand_fn(v, t, shl, shr, tg)
            key_frame(tg, f, v["gl"], v["gr"])
        act = bake_clip(clip_name, frame_end, tg)
        baked_actions.append((clip_name, act, frame_end))

    # 1. Field_Ready (loop)
    def hands_ready(v, _t, shl, shr, tg):
        tg["hand_l"].location = clamp_reach(G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        tg["hand_r"].location = clamp_reach(G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        tg["pole_arm_l"].location = shl + G(0.45, -0.35, -0.25)
        tg["pole_arm_r"].location = shr + G(-0.45, -0.35, -0.25)
        # Palms slightly upward and inward, ready to react to any hit.
        tg["hand_l"].rotation_quaternion = hand_world_quat("l", G(-0.15, -0.20, 0.96), G(-0.45, 0.85, 0.25))
        tg["hand_r"].rotation_quaternion = hand_world_quat("r", G(0.15, -0.20, 0.96), G(0.45, 0.85, 0.25))

    build_one("Field_Ready", READY_END, READY_T, READY_K, loop=True, hand_fn=hands_ready)

    # 2. Field_Walk (loop)
    def hands_walk(v, _t, shl, shr, tg):
        wl = clamp_reach(shl + G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        wr = clamp_reach(shr + G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        tg["hand_l"].location = wl
        tg["hand_r"].location = wr
        tg["pole_arm_l"].location = shl + G(0.32, -0.45, -0.65)
        tg["pole_arm_r"].location = shr + G(-0.32, -0.45, -0.65)
        tg["hand_l"].rotation_quaternion = hand_world_quat("l", G(0.0, -0.94, 0.34 + v["hlz"] * 0.6), G(-1.0, 0.0, 0.15))
        tg["hand_r"].rotation_quaternion = hand_world_quat("r", G(0.0, -0.94, 0.34 + v["hrz"] * 0.6), G(1.0, 0.0, 0.15))

    build_one("Field_Walk", WALK_END, WALK_T, WALK_K, loop=True, hand_fn=hands_walk)

    # 3. Field_Run (loop)
    def hands_run(v, _t, shl, shr, tg):
        wl = clamp_reach(shl + G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        wr = clamp_reach(shr + G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        tg["hand_l"].location = wl
        tg["hand_r"].location = wr
        tg["pole_arm_l"].location = shl + G(0.35, -0.30, -0.85)
        tg["pole_arm_r"].location = shr + G(-0.35, -0.30, -0.85)
        tg["hand_l"].rotation_quaternion = hand_world_quat("l", G(-0.10, 0.25 + v["hlz"] * 0.8, 0.92), G(-0.95, 0.15, 0.10))
        tg["hand_r"].rotation_quaternion = hand_world_quat("r", G(0.10, 0.25 + v["hrz"] * 0.8, 0.92), G(0.95, 0.15, 0.10))

    build_one("Field_Run", RUN_END, RUN_T, RUN_K, loop=True, hand_fn=hands_run)

    # 4. Field_Pickup (0.70 s)
    def hands_pickup(v, t, shl, shr, tg):
        wl = clamp_reach(G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        wr = clamp_reach(G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.97)
        tg["hand_l"].location = wl
        tg["hand_r"].location = wr
        tg["pole_arm_l"].location = shl + G(0.55, -0.25, -0.55)
        tg["pole_arm_r"].location = shr + G(-0.45, 0.15, -0.45)
        # Right hand opens forward/down to scoop ground ball, then curls palm inward/up as it lifts.
        scoop = max(0.0, min(1.0, (t - 0.14) / 0.22)) * (1.0 - max(0.0, min(1.0, (t - 0.36) / 0.18)))
        tg["hand_l"].rotation_quaternion = hand_world_quat("l", G(0.40 * scoop, -0.35, 0.85), G(-0.65, -0.60, 0.25))
        tg["hand_r"].rotation_quaternion = hand_world_quat(
            "r",
            G(0.05, -0.82 * scoop + 0.15 * (1.0 - scoop), 0.57 * scoop + 0.92 * (1.0 - scoop)),
            G(0.30, 0.55 * scoop + 0.25 * (1.0 - scoop), 0.78 * scoop + 0.30 * (1.0 - scoop)),
        )

    build_one("Field_Pickup", PICKUP_END, PICKUP_T, PICKUP_K, loop=False, hand_fn=hands_pickup)

    # 5. Field_Throw (0.80 s, release at 0.45 s)
    throw_rf = (
        [-0.05, -0.18, -0.20, -0.10, 0.00, 0.42, 0.18],
        [0.10, 0.55, 0.88, 0.95, 0.35, -0.72, -0.68],
        [0.95, 0.25, -0.38, 0.12, 0.92, 0.54, 0.70],
    )
    throw_rp = (
        [0.80, 0.35, 0.25, 0.18, 0.10, 0.65, 0.80],
        [0.10, 0.25, 0.30, 0.15, -0.20, 0.20, 0.05],
        [0.40, 0.85, 0.92, 0.96, 0.95, -0.65, 0.25],
    )

    def hands_throw(v, t, shl, shr, tg):
        wl = clamp_reach(shl + G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        wr = clamp_reach(shr + G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.97)
        tg["hand_l"].location = wl
        tg["hand_r"].location = wr
        tg["pole_arm_l"].location = shl + G(0.55, -0.35, -0.15)
        tg["pole_arm_r"].location = shr + G(v["prx"], v["pry"], v["prz"])
        # Left arm points straight at target during load, then tucks into ribs.
        tg["hand_l"].rotation_quaternion = hand_world_quat("l", G(-0.08, 0.05, 0.98), G(-0.85, -0.45, 0.10))
        # Right hand: smooth Catmull-Rom transition from gather -> cocked back -> overarm wrist snap (0.45 s) -> follow-through.
        f_dir = G(*(catmull(THROW_T, ch, t) for ch in throw_rf))
        p_dir = G(*(catmull(THROW_T, ch, t) for ch in throw_rp))
        tg["hand_r"].rotation_quaternion = hand_world_quat("r", f_dir, p_dir)

    build_one("Field_Throw", THROW_END, THROW_T, THROW_K, loop=False, hand_fn=hands_throw)

    # 6. Field_Catch (0.70 s)
    def hands_catch(v, t, shl, shr, tg):
        wl = clamp_reach(G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        wr = clamp_reach(G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        tg["hand_l"].location = wl
        tg["hand_r"].location = wr
        tg["pole_arm_l"].location = shl + G(0.65, -0.45, -0.10)
        tg["pole_arm_r"].location = shr + G(-0.65, -0.45, -0.10)
        # Reverse-cup / chest-height catch: palms face forward & slightly inward toward the ball, then cradle inward.
        hold = max(0.0, min(1.0, (t - 0.16) / 0.16))
        tg["hand_l"].rotation_quaternion = hand_world_quat("l", G(-0.22, 0.72 - 0.30 * hold, 0.65), G(-0.55 - 0.30 * hold, 0.15, 0.80 - 0.40 * hold))
        tg["hand_r"].rotation_quaternion = hand_world_quat("r", G(0.22, 0.72 - 0.30 * hold, 0.65), G(0.55 + 0.30 * hold, 0.15, 0.80 - 0.40 * hold))

    build_one("Field_Catch", CATCH_END, CATCH_T, CATCH_K, loop=False, hand_fn=hands_catch)

    # 7. Field_Dive (1.00 s)
    dive_rf = (
        [-0.75, -0.92, -0.90, 0.10, 0.25, 0.20],
        [-0.10, 0.05, 0.05, 0.20, 0.25, 0.10],
        [0.65, 0.38, 0.42, 0.95, 0.93, 0.96],
    )
    dive_rp = (
        [0.25, 0.20, 0.22, 0.70, 0.75, 0.75],
        [0.55, 0.65, 0.65, 0.50, 0.45, 0.35],
        [0.75, 0.72, 0.72, 0.40, 0.35, 0.35],
    )
    dive_lf = (
        [-0.30, -0.60, -0.55, -0.05, 0.00, 0.05],
        [-0.25, -0.35, -0.30, -0.25, -0.20, -0.30],
        [0.92, 0.72, 0.78, 0.96, 0.96, 0.94],
    )
    dive_lp = (
        [-0.35, -0.30, -0.25, 0.00, -0.20, -0.65],
        [-0.55, -0.80, -0.85, -0.96, -0.85, -0.45],
        [0.70, 0.50, 0.40, -0.25, 0.20, 0.40],
    )

    def hands_dive(v, t, shl, shr, tg):
        wl = clamp_reach(G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        wr = clamp_reach(G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.97)
        tg["hand_l"].location = wl
        tg["hand_r"].location = wr
        # Keep right elbow trailing behind/above body plane during full extension; left elbow lifts as hand braces on turf.
        tg["pole_arm_r"].location = shr + G(-0.20, 0.15, -0.75)
        tg["pole_arm_l"].location = shl + G(0.40, 0.45, -0.45)
        tg["hand_r"].rotation_quaternion = hand_world_quat(
            "r",
            G(*(catmull(DIVE_T, ch, t) for ch in dive_rf)),
            G(*(catmull(DIVE_T, ch, t) for ch in dive_rp)),
        )
        tg["hand_l"].rotation_quaternion = hand_world_quat(
            "l",
            G(*(catmull(DIVE_T, ch, t) for ch in dive_lf)),
            G(*(catmull(DIVE_T, ch, t) for ch in dive_lp)),
        )

    build_one("Field_Dive", DIVE_END, DIVE_T, DIVE_K, loop=False, dive=True, hand_fn=hands_dive)

    # 8. Keep_Crouch (1.00 s loop)
    def hands_keep_crouch(v, _t, shl, shr, tg):
        tg["hand_l"].location = clamp_reach(G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        tg["hand_r"].location = clamp_reach(G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        tg["pole_arm_l"].location = shl + G(0.45, -0.25, -0.25)
        tg["pole_arm_r"].location = shr + G(-0.45, -0.25, -0.25)
        # Classic wicket-keeper low cup: fingertips down-forward, palms facing forward and up.
        tg["hand_l"].rotation_quaternion = hand_world_quat("l", G(-0.08, -0.76, 0.64), G(-0.25, 0.62, 0.74))
        tg["hand_r"].rotation_quaternion = hand_world_quat("r", G(0.08, -0.76, 0.64), G(0.25, 0.62, 0.74))

    build_one("Keep_Crouch", KEEP_CROUCH_END, KEEP_CROUCH_T, KEEP_CROUCH_K, loop=True, hand_fn=hands_keep_crouch)

    # 9. Keep_Rise (0.60 s)
    def hands_keep_rise(v, t, shl, shr, tg):
        tg["hand_l"].location = clamp_reach(G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        tg["hand_r"].location = clamp_reach(G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        tg["pole_arm_l"].location = shl + G(0.55, -0.35, -0.18)
        tg["pole_arm_r"].location = shr + G(-0.55, -0.35, -0.18)
        # Transition smoothly from low cup (fingers down-forward) to waist/chest cup (fingers forward-up).
        k = max(0.0, min(1.0, t / (KEEP_RISE_END / FPS)))
        fy = -0.76 * (1.0 - k) + 0.35 * k
        fz = 0.64 * (1.0 - k) + 0.92 * k
        px = 0.25 + 0.25 * k
        py = 0.62 * (1.0 - k) + 0.28 * k
        pz = 0.74 + 0.08 * k
        tg["hand_l"].rotation_quaternion = hand_world_quat("l", G(-0.10, fy, fz), G(-px, py, pz))
        tg["hand_r"].rotation_quaternion = hand_world_quat("r", G(0.10, fy, fz), G(px, py, pz))

    build_one("Keep_Rise", KEEP_RISE_END, KEEP_RISE_T, KEEP_RISE_K, loop=False, hand_fn=hands_keep_rise)

    # 10. Keep_Take (0.60 s)
    def hands_keep_take(v, t, shl, shr, tg):
        tg["hand_l"].location = clamp_reach(G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        tg["hand_r"].location = clamp_reach(G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.96)
        tg["pole_arm_l"].location = shl + G(0.62, -0.42, -0.12)
        tg["pole_arm_r"].location = shr + G(-0.62, -0.42, -0.12)
        # Open gloves face the ball on meet (0.12 s), then close inward to cradle through the soft give.
        hold = max(0.0, min(1.0, (t - 0.12) / 0.14))
        tg["hand_l"].rotation_quaternion = hand_world_quat(
            "l", G(-0.12 - 0.10 * hold, 0.35 - 0.15 * hold, 0.92 - 0.12 * hold), G(-0.50 - 0.32 * hold, 0.28 - 0.10 * hold, 0.82 - 0.42 * hold)
        )
        tg["hand_r"].rotation_quaternion = hand_world_quat(
            "r", G(0.12 + 0.10 * hold, 0.35 - 0.15 * hold, 0.92 - 0.12 * hold), G(0.50 + 0.32 * hold, 0.28 - 0.10 * hold, 0.82 - 0.42 * hold)
        )

    build_one("Keep_Take", KEEP_TAKE_END, KEEP_TAKE_T, KEEP_TAKE_K, loop=False, hand_fn=hands_keep_take)

    # 11 & 12. Keep_DiveR & Keep_DiveL (1.00 s each)
    kdiver_rf = (
        [-0.70, -0.92, -0.90, 0.10, 0.25, 0.20],
        [-0.15, 0.05, 0.05, 0.20, 0.25, 0.10],
        [0.68, 0.38, 0.42, 0.95, 0.93, 0.96],
    )
    kdiver_rp = (
        [0.25, 0.20, 0.22, 0.70, 0.75, 0.75],
        [0.55, 0.65, 0.65, 0.50, 0.45, 0.35],
        [0.75, 0.72, 0.72, 0.40, 0.35, 0.35],
    )
    kdiver_lf = (
        [-0.55, -0.88, -0.85, -0.05, 0.00, 0.05],
        [-0.15, 0.02, 0.02, -0.25, -0.20, -0.25],
        [0.80, 0.46, 0.52, 0.96, 0.96, 0.95],
    )
    kdiver_lp = (
        [-0.20, -0.15, -0.18, 0.00, -0.20, -0.60],
        [-0.45, -0.58, -0.62, -0.95, -0.85, -0.45],
        [0.85, 0.78, 0.74, -0.25, 0.20, 0.45],
    )

    def make_hands_keep_dive(sign: int):
        # sign = +1 for Keep_DiveR (dive to -X), -1 for Keep_DiveL (mirrored to +X).
        def _fn(v, t, shl, shr, tg):
            wl = clamp_reach(G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.97)
            wr = clamp_reach(G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.97)
            tg["hand_l"].location = wl
            tg["hand_r"].location = wr
            if sign > 0:
                tg["pole_arm_r"].location = shr + G(-0.20, 0.15, -0.75)
                tg["pole_arm_l"].location = shl + G(0.40, 0.45, -0.45)
                rf = tuple(catmull(KEEP_DIVE_T, ch, t) for ch in kdiver_rf)
                rp = tuple(catmull(KEEP_DIVE_T, ch, t) for ch in kdiver_rp)
                lf = tuple(catmull(KEEP_DIVE_T, ch, t) for ch in kdiver_lf)
                lp = tuple(catmull(KEEP_DIVE_T, ch, t) for ch in kdiver_lp)
                tg["hand_r"].rotation_quaternion = hand_world_quat("r", G(*rf), G(*rp))
                tg["hand_l"].rotation_quaternion = hand_world_quat("l", G(*lf), G(*lp))
            else:
                tg["pole_arm_l"].location = shl + G(0.20, 0.15, -0.75)
                tg["pole_arm_r"].location = shr + G(-0.40, 0.45, -0.45)
                # Mirror right-dive hand orientations onto opposite hands (negate X).
                lf_src = tuple(catmull(KEEP_DIVE_T, ch, t) for ch in kdiver_rf)
                lp_src = tuple(catmull(KEEP_DIVE_T, ch, t) for ch in kdiver_rp)
                rf_src = tuple(catmull(KEEP_DIVE_T, ch, t) for ch in kdiver_lf)
                rp_src = tuple(catmull(KEEP_DIVE_T, ch, t) for ch in kdiver_lp)
                tg["hand_l"].rotation_quaternion = hand_world_quat("l", G(-lf_src[0], lf_src[1], lf_src[2]), G(-lp_src[0], lp_src[1], lp_src[2]))
                tg["hand_r"].rotation_quaternion = hand_world_quat("r", G(-rf_src[0], rf_src[1], rf_src[2]), G(-rp_src[0], rp_src[1], rp_src[2]))

        return _fn

    build_one("Keep_DiveR", KEEP_DIVE_END, KEEP_DIVE_T, KEEP_DIVER_K, loop=False, dive=True, hand_fn=make_hands_keep_dive(1))
    build_one("Keep_DiveL", KEEP_DIVE_END, KEEP_DIVE_T, KEEP_DIVEL_K, loop=False, dive=True, hand_fn=make_hands_keep_dive(-1))

    # 13. Keep_Stump (0.60 s)
    stump_rf = (
        [-0.25, -0.30, 0.35, 0.48, 0.10],
        [-0.10, -0.15, 0.05, 0.32, 0.65],
        [0.95, 0.92, 0.92, 0.80, 0.72],
    )
    stump_rp = (
        [0.65, 0.70, 0.60, 0.50, 0.72],
        [0.20, 0.15, -0.10, 0.10, 0.25],
        [0.70, 0.68, 0.78, 0.85, 0.62],
    )
    stump_lf = (
        [-0.15, -0.20, 0.25, 0.36, -0.05],
        [-0.10, -0.15, 0.05, 0.28, 0.55],
        [0.96, 0.94, 0.95, 0.86, 0.80],
    )
    stump_lp = (
        [-0.70, -0.72, -0.55, -0.55, -0.75],
        [0.15, 0.15, 0.10, 0.20, 0.25],
        [0.68, 0.65, 0.82, 0.80, 0.60],
    )

    def hands_keep_stump(v, t, shl, shr, tg):
        tg["hand_l"].location = clamp_reach(G(v["hlx"], v["hly"], v["hlz"]), shl, arm_len["l"] * 0.96)
        tg["hand_r"].location = clamp_reach(G(v["hrx"], v["hry"], v["hrz"]), shr, arm_len["r"] * 0.97)
        tg["pole_arm_l"].location = shl + G(0.55, -0.30, -0.20)
        tg["pole_arm_r"].location = shr + G(-0.55, -0.30, -0.20)
        tg["hand_r"].rotation_quaternion = hand_world_quat(
            "r",
            G(*(catmull(KEEP_STUMP_T, ch, t) for ch in stump_rf)),
            G(*(catmull(KEEP_STUMP_T, ch, t) for ch in stump_rp)),
        )
        tg["hand_l"].rotation_quaternion = hand_world_quat(
            "l",
            G(*(catmull(KEEP_STUMP_T, ch, t) for ch in stump_lf)),
            G(*(catmull(KEEP_STUMP_T, ch, t) for ch in stump_lp)),
        )

    build_one("Keep_Stump", KEEP_STUMP_END, KEEP_STUMP_T, KEEP_STUMP_K, loop=False, hand_fn=hands_keep_stump)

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
    print(f"[anim_field] baked {len(baked_actions)} clips: {summary} -> {out}")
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
        "Field_Ready": ((0, 6, 12, 18, 24), (-4.2, -2.2, 1.05), (0.0, 0.0, 0.85)),
        "Field_Walk": ((0, 7, 14, 20, 27), (4.8, 0.0, 1.05), (0.0, 0.0, 0.92)),
        "Field_Run": ((0, 6, 12, 17, 23), (4.8, 0.0, 1.05), (0.0, 0.0, 0.92)),
        "Field_Pickup": ((0, 5, 10, 15, 21), (-4.2, -2.0, 1.00), (0.0, -0.15, 0.78)),
        "Field_Throw": ((0, 4, 8, 11, 14, 18, 24), (-4.8, -0.35, 1.10), (0.0, -0.25, 0.95)),
        "Field_Catch": ((0, 5, 9, 14, 21), (-3.2, -3.6, 1.10), (0.0, -0.10, 0.95)),
        "Field_Dive": ((0, 5, 12, 19, 25, 30), (-0.2, -5.2, 0.95), (-0.25, 0.0, 0.55)),
        "Keep_Crouch": ((0, 8, 15, 22, 30), (-3.4, -3.0, 0.90), (0.0, -0.10, 0.65)),
        "Keep_Rise": ((0, 4, 9, 14, 18), (-3.8, -2.6, 0.95), (0.0, -0.10, 0.80)),
        "Keep_Take": ((0, 4, 8, 13, 18), (-3.0, -3.6, 1.05), (0.0, -0.10, 0.92)),
        "Keep_DiveR": ((0, 5, 12, 19, 25, 30), (-0.2, -5.2, 0.95), (-0.25, 0.0, 0.55)),
        "Keep_DiveL": ((0, 5, 12, 19, 25, 30), (0.2, -5.2, 0.95), (0.25, 0.0, 0.55)),
        "Keep_Stump": ((0, 3, 7, 12, 18), (-3.8, -2.4, 1.00), (0.0, -0.25, 0.80)),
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
