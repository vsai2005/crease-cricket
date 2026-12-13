"""Bake right-arm fast bowling, spin bowling and the seamless run-up for bowler.glb."""
from __future__ import annotations

import json
import math
import os
from pathlib import Path
import sys

try:
    from tools.cricket.common import PUBLIC_ASSETS_DIR, export_scene_glb
except ModuleNotFoundError:
    from common import PUBLIC_ASSETS_DIR, export_scene_glb

if "--selftest" not in sys.argv:
    import bpy
    from mathutils import Matrix, Quaternion, Vector

FRAMES = json.loads(Path(__file__).with_name("bowling_timing.json").read_text(encoding="utf-8"))
FPS = FRAMES["fps"]
RELEASE = FRAMES["release"] / FPS
RELEASE_BEHIND_FOOT = 0.31  # packages/cricket/bowling.ts, measured from the middle knuckle to the ankle
D2R = math.pi / 180
MAX_ELBOW_EXTENSION = 15
MIN_FRONT_KNEE = 150
ARM_SUBSTEPS = 8

# Phase times and angles. Hip and thorax yaw are absolute in the character frame.
# Positive side flexion is toward the left. Knee is the included hip-knee-ankle angle.
COLUMNS = ("time", "hip", "thorax", "side", "pelvis_pitch", "thorax_pitch", "knee",
           "bowl", "front", "shift", "drop", "wrist", "pronation", "head")
FAST = (
    # time       hip   thorax side  pelvis/chest knee   arm/front  shift/drop    wrist/roll  head
    (0.00,        -25,  -28,    0,  10,   4,    135,    430,  70,  .00,  .06,    -6,  0,    2),
    (0.16,        -62,  -68,   -4,   2,  -4,     95,    385, 125,  .08, -.09,    -8,  0,    0),
    (FRAMES["fastBfc"] / FPS,    -82,  -88,  -10,  -4,  -8,    110,    326, 152,  .14,  .06,   -11,  0,    0),
    (0.48,        -62,  -78,    0,   0,  -2,    150,    284, 132,  .24,  .08,   -12,  0,    0),
    (FRAMES["fastFfc"] / FPS,    -26,  -62,   14,   6,   6,    158,    243,  66,  .34,  .08,   -14,  0,    2),
    (21 / FPS,     -8,  -28,   26,  10,  18,    164,    207,  31,  .36,  .07,    -9,  1,    2),
    (RELEASE,       4,    2,   30,  12,  26,    168,    180,  18,  .38,  .05,     0,  2,    4),
    (0.84,         28,   38,   22,  20,  36,    142,    105, -22,  .48,  .10,    22, 16,    8),
    (1.02,         44,   52,   10,  22,  42,    132,     42, -40,  .62,  .17,    12, 24,   12),
    (1.28,         22,   24,    2,  14,  20,    148,     15, -15,  .78,  .12,     4, 10,    6),
    (1.60,          6,    6,    0,   6,   8,    162,      8,  10,  .88,  .05,     0,  0,    4),
)
SPIN = (
    (0.00,        -18,  -20,    0,   6,   4,    155,    410,  55,  .00,  .08,    -7,  0,    4),
    (0.18,        -58,  -64,   -2,   4,   0,    135,    365, 105,  .06, -.02,   -16,  0,    2),
    (FRAMES["spinBfc"] / FPS,    -84,  -88,   -6,   0,  -2,    140,    315, 138,  .13,  .08,   -20,  3,    2),
    (FRAMES["spinFfc"] / FPS,    -35,  -68,    8,   6,   6,    155,    247,  75,  .23,  .11,   -24,  7,    2),
    (20 / FPS,     -8,  -32,   16,   8,  12,    158,    207,  38,  .28,  .10,   -18, 12,    2),
    (RELEASE,      18,   10,   18,  10,  14,    160,    175,  20,  .32,  .09,    -6, 20,    4),
    (0.82,         37,   45,   14,  12,  14,    150,    115,  -4,  .37,  .10,    38, 40,    5),
    (0.95,         52,   62,    8,  14,  14,    148,     68, -28,  .44,  .10,    20, 32,    6),
    (1.30,         24,   26,    2,   8,   6,    160,     20,  -8,  .55,  .07,     5,  8,    4),
    (1.60,          0,    0,    0,   6,   4,    165,     10,  12,  .62,  .06,     0,  0,    4),
)

# Curl at grip and after the flick, in index-to-pinky order. Off-break uses the two seam
# fingers. Leg-break hooks the ring finger and lets it uncurl while the index guides the ball.
SPIN_FINGERS = {
    "off-break": ((45, 49, 68, 72), (7, 10, 60, 64)),
    "leg-break": ((35, 40, 76, 69), (29, 35, 8, 61)),
}
DIGITS = ("index", "middle", "ring", "pinky")


def sample(keys, t):
    """Time-aware monotone cubic Hermite with continuous angular speed through nonuniform keys."""
    times = [row[0] for row in keys]
    if t <= times[0]:
        return dict(zip(COLUMNS, keys[0]))
    if t >= times[-1]:
        return dict(zip(COLUMNS, keys[-1]))
    i = max(j for j in range(len(times) - 1) if times[j] <= t)
    dt = times[i + 1] - times[i]
    u = (t - times[i]) / dt

    def channel(j):
        def speed(k):
            return (keys[k + 1][j] - keys[k][j]) / (times[k + 1] - times[k])

        def tangent(k):
            if k == 0 or k == len(times) - 1:
                return 0
            a, b = speed(k - 1), speed(k)
            return 2 * a * b / (a + b) if a * b > 0 else 0

        a, b = keys[i][j], keys[i + 1][j]
        e = u * u * (3 - 2 * u)
        return a + e * (b - a) + dt * u * (1 - u) * ((1 - u) * tangent(i) - u * tangent(i + 1))

    return {name: channel(j) for j, name in enumerate(COLUMNS)}


def unit_blend(t, a, b):
    k = max(0, min(1, (t - a) / (b - a)))
    return k * k * (3 - 2 * k)


def pulse(t, start, peak, end):
    return unit_blend(t, start, peak) * (1 - unit_blend(t, peak, end))


def limb_span_squared(a, b, angle):
    return a * a + b * b - 2 * a * b * math.cos(angle * D2R)


def angle_from_span(a, b, span_squared):
    cosine = (a * a + b * b - span_squared) / (2 * a * b)
    return math.degrees(math.acos(max(-1, min(1, cosine))))


def brace_height(a, b, angle, horizontal_squared):
    return math.sqrt(limb_span_squared(a, b, angle) - horizontal_squared)


def bowling_arm(t, v, spin, bfc, ffc, upper, lower, trim=0):
    """Return the shoulder-to-wrist unit direction in game coordinates and the IK reach."""
    trim_weight = pulse(t, ffc, RELEASE, RELEASE + .10)
    a = (v["bowl"] + trim * trim_weight) * D2R
    across = pulse(t, RELEASE, RELEASE + .30, 1.6)
    extend = unit_blend(t, .12, bfc + .05) * (1 - .18 * unit_blend(t, .85, 1.2))
    reach = (upper + lower) * (.64 + .36 * extend) - .0003
    axis = ((-.15 if spin else -.065) + .77 * across, -math.cos(a), math.sin(a))
    norm = math.hypot(*axis)
    return tuple(component / norm for component in axis), reach


def analytic_elbow(direction, reach, upper, lower):
    """Measure the two-link IK triangle; the elbow pole points toward -X."""
    along = (upper * upper - lower * lower + reach * reach) / (2 * reach)
    bend = math.sqrt(max(0, upper * upper - along * along))
    x, y, _ = direction
    pole_y = x * y / math.sqrt(1 - x * x)
    rise = along * y + bend * pole_y
    return rise, angle_from_span(upper, lower, reach * reach)


def elbow_extension(samples):
    """Use the first upward horizontal crossing of the delivery swing and every sample through release."""
    angles = []
    previous = None
    for rise, elbow in samples:
        if not angles and previous is not None and previous[0] <= 0 <= rise and previous[0] < rise:
            last_rise, last_elbow = previous
            fraction = -last_rise / (rise - last_rise)
            angles.append(last_elbow + fraction * (elbow - last_elbow))
        if angles:
            angles.append(elbow)
        previous = rise, elbow
    if len(angles) < 3:
        raise RuntimeError("Bowling upper arm did not rise through horizontal before release")
    minimum, extension = angles[0], 0
    for elbow in angles:
        minimum = min(minimum, elbow)
        extension = max(extension, elbow - minimum)
    return extension


def delivery_times(style):
    start = FRAMES[style + "Bfc"] * ARM_SUBSTEPS
    stop = FRAMES["release"] * ARM_SUBSTEPS
    return (step / (FPS * ARM_SUBSTEPS) for step in range(start, stop + 1))


def selftest():
    from validate_assets import read_document

    document, _ = read_document(PUBLIC_ASSETS_DIR / "bowler.glb")
    nodes = {node["name"]: node for node in document["nodes"] if "name" in node}
    # These unscaled child offsets are the segment lengths of the delivered rig.
    upper, lower, thigh, calf = (math.hypot(*nodes[name]["translation"])
                                 for name in ("lowerarm_r", "hand_r", "calf_l", "foot_l"))
    assert FPS == 30 and RELEASE == 22 / 30
    for keys, style in ((FAST, "fast"), (SPIN, "spin")):
        assert all(len(row) == len(COLUMNS) for row in keys)
        assert all(a[0] < b[0] for a, b in zip(keys, keys[1:]))
        assert all(a[9] <= b[9] for a, b in zip(keys, keys[1:]))
        assert all(a[7] > b[7] for a, b in zip(keys, keys[1:]))
        bfc, ffc = (FRAMES[style + phase] / FPS for phase in ("Bfc", "Ffc"))
        back, plant, release = (sample(keys, t) for t in (bfc, ffc, RELEASE))
        assert -105 <= back["hip"] <= -45 and -105 <= back["thorax"] <= -45
        assert abs(back["hip"] - back["thorax"]) < 30
        assert plant["hip"] - plant["thorax"] in range(30, 41)
        assert abs(plant["knee"] - release["knee"]) <= 15
        # Exercise the same brace solve across the horizontal hip-to-ankle distances at the plant.
        for span in (.40, .50, .60):
            height = brace_height(thigh, calf, plant["knee"], span * span)
            knee = angle_from_span(thigh, calf, span * span + height * height)
            assert knee >= MIN_FRONT_KNEE, f"{style}: front knee {knee:.2f}° at landing"
        for trim in (0, 3, -3, 6, -6, 9, -9):
            extension = elbow_extension(
                analytic_elbow(*bowling_arm(t, sample(keys, t), style == "spin", bfc, ffc, upper, lower, trim),
                               upper, lower)
                for t in delivery_times(style)
            )
            assert extension <= MAX_ELBOW_EXTENSION, f"{style}: elbow extended {extension:.2f}°"
        speeds = [(sample(keys, f / 300)["bowl"] - sample(keys, (f + 1) / 300)["bowl"]) * 300
                  for f in range(479)]
        assert min(speeds) >= 0 and max(speeds[195:250]) > 1.6 * max(speeds[115:160])
        assert speeds[-1] < 10
    assert all(values[0] == values[-1] for values in RUN_K.values())
    print("anim_bowl selftest passed (frame 22, back-foot alignment, front knee, elbow extension, acceleration and run-up loop)")

# Seamless 2-stride looping run-up cycle (2.6 Hz, 0.769 s -> 23 frames at 30 fps, ~1.9 m/cycle in game), in place.
# 8 evenly spaced phases around the loop (last key = first key for exact loop closure):
# 0 L contact, 1 L mid-stance, 2 L push-off / R knee high, 3 flight,
# 4 R contact / L heel kick, 5 R mid-stance, 6 R push-off / L knee high, 7 flight, 8 (= 0) L contact.
RUN_CYCLE_S = 0.769
RUN_END = int(round(RUN_CYCLE_S * FPS))
RUN_DUR = RUN_END / FPS
RUN_T = [i * RUN_DUR / 8 for i in range(9)]
RUN_K = {
    # hips: athletic turn (+ = left) with counter-rotating shoulders (sturn), 12-15 deg forward lean, double-frequency bounce
    "turn":  [-6, -2, 4, 7, 6, 2, -4, -7, -6],
    "sturn": [11, 3, -9, -15, -12, -3, 8, 13, 11],
    "lean":  [13, 14, 15, 13, 13, 14, 15, 13, 13],
    "drop":  [0.08, 0.12, 0.07, 0.02, 0.08, 0.12, 0.07, 0.02, 0.08],
    "shift": [0.05, 0.06, 0.07, 0.06, 0.05, 0.06, 0.07, 0.06, 0.05],
    # feet (ankle targets, game frame): +-0.48 m stride, planted under hips on contact (y = 0.09), high knee drive & heel kick-up
    "lx": [0.10, 0.10, 0.10, 0.11, 0.11, 0.11, 0.11, 0.10, 0.10],
    "ly": [0.09, 0.09, 0.09, 0.20, 0.46, 0.44, 0.36, 0.20, 0.09],
    "lz": [0.36, 0.12, -0.14, -0.40, -0.48, -0.06, 0.38, 0.48, 0.36],
    "rx": [-0.11, -0.11, -0.11, -0.10, -0.10, -0.10, -0.10, -0.11, -0.11],
    "ry": [0.46, 0.44, 0.36, 0.20, 0.09, 0.09, 0.09, 0.20, 0.46],
    "rz": [-0.48, -0.06, 0.38, 0.48, 0.36, 0.12, -0.14, -0.40, -0.48],
    # hands relative to their shoulders (game frame: +x left, +y up, +z forward):
    # left arm pumps strongly opposite to left leg; right arm holds the ball near the chest and pumps compactly.
    "hlx": [0.06, 0.05, 0.00, -0.05, -0.06, 0.04, 0.05, 0.06, 0.06],
    "hly": [-0.32, -0.34, -0.24, -0.14, -0.14, -0.30, -0.34, -0.30, -0.32],
    "hlz": [-0.16, 0.02, 0.22, 0.34, 0.32, 0.14, -0.06, -0.18, -0.16],
    "hrx": [0.10, 0.08, 0.05, 0.04, 0.05, 0.07, 0.09, 0.10, 0.10],
    "hry": [-0.15, -0.20, -0.26, -0.28, -0.26, -0.22, -0.16, -0.14, -0.15],
    "hrz": [0.33, 0.29, 0.22, 0.17, 0.18, 0.24, 0.30, 0.34, 0.33],
}


def catmull_loop(ts, vs, t):
    """Periodic Catmull-Rom for a looping clip (vs[-1] == vs[0]): identical pose and velocity at start and end."""
    if t <= ts[0] or t >= ts[-1]:
        return vs[0]
    i = max(j for j in range(len(ts) - 1) if ts[j] <= t)
    t0, t1 = ts[i], ts[i + 1]
    u = (t - t0) / (t1 - t0)
    m = len(vs) - 1
    p0, p1, p2, p3 = vs[(i - 1) % m], vs[i % m], vs[(i + 1) % m], vs[(i + 2) % m]
    return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u ** 3)


def G(x, y, z):
    """Game character frame -> Blender world (character faces -Y)."""
    return Vector((x, -z, y))


def empty(name):
    o = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(o)
    return o


def build(preview_dir: str | None = None):
    # Both spin profiles bake under Bowl_Spin, the single spin clip used by the game.
    spin_grip = os.environ.get("CREASE_SPIN_GRIP", "off-break")
    if spin_grip not in SPIN_FINGERS:
        raise ValueError(f"Unknown spin grip {spin_grip!r}. Use off-break or leg-break.")
    src = PUBLIC_ASSETS_DIR / "bowler.glb"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src))
    scene = bpy.context.scene
    scene.render.fps = FPS
    arm = next(o for o in scene.objects if o.type == "ARMATURE")
    # Keep only the game's named clips: the importer / baker leaves helper actions ("ArmatureAction...") that would be
    # exported as junk clips (tests/assets.test.ts checks each GLB's clip list).
    if arm.animation_data:
        arm.animation_data.action = None
        for tr in list(arm.animation_data.nla_tracks):
            arm.animation_data.nla_tracks.remove(tr)
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    arm.animation_data_create()
    arm.animation_data.action = None
    keep_actions = set()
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
    rest = {pb.name: (W @ pb.matrix).copy() for pb in arm.pose.bones}  # rest pose, world

    def setup_ik(rotate_feet=False):
        """IK handles (the animator's controls): hands, feet, elbow / knee poles."""
        handles = {n: empty(n) for n in ("hand_r", "hand_l", "foot_r", "foot_l", "pole_arm_r", "pole_arm_l", "pole_leg_r", "pole_leg_l")}
        for side in "rl":
            c = bone(f"lowerarm_{side}").constraints.new("IK")
            c.target, c.pole_target, c.chain_count, c.pole_angle = handles[f"hand_{side}"], handles[f"pole_arm_{side}"], 2, -math.pi / 2
            c = bone(f"calf_{side}").constraints.new("IK")
            c.target, c.pole_target, c.chain_count, c.pole_angle = handles[f"foot_{side}"], handles[f"pole_leg_{side}"], 2, -math.pi / 2
            if rotate_feet:
                c = bone(f"foot_{side}").constraints.new("COPY_ROTATION")
                c.target, c.target_space, c.owner_space = handles[f"foot_{side}"], "WORLD", "WORLD"
        return handles

    def bake_clip(name, frame_end, handles):
        """Bake the IK result to plain bone keys (what the game plays), then drop the handles and helper actions."""
        bpy.ops.pose.select_all(action="SELECT")
        bpy.ops.nla.bake(frame_start=0, frame_end=frame_end, only_selected=False, visual_keying=True, clear_constraints=True,
                         use_current_action=False, bake_types={"POSE"})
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

    def rot_about(name, R, offset=Vector()):
        """Rotate a bone (world space) about its head by R and move it by offset."""
        pb = bone(name)
        bpy.context.view_layer.update()
        Mw = W @ pb.matrix
        h = Mw.to_translation()
        pb.matrix = Wi @ (Matrix.Translation(h + offset) @ R.to_4x4() @ Matrix.Translation(-h) @ Mw)
        bpy.context.view_layer.update()

    def rotation(degrees, axis):
        return Matrix.Rotation(degrees * D2R, 3, axis)

    def orient(name, delta):
        current = (W @ bone(name).matrix).to_quaternion().to_matrix()
        want = delta @ rest[name].to_quaternion().to_matrix()
        rot_about(name, want @ current.transposed())

    def pos(name):
        return (W @ bone(name).matrix).translation

    def lengths(a, b, c):
        return (rest[a].translation - rest[b].translation).length, (rest[b].translation - rest[c].translation).length

    upper, lower = lengths("upperarm_r", "lowerarm_r", "hand_r")
    thigh, calf = lengths("thigh_l", "calf_l", "foot_l")
    foot_y = rest["foot_l"].translation.z
    fingers = (rest["middle_01_r"].translation - rest["hand_r"].translation).normalized()
    across_palm = rest["index_01_r"].translation - rest["pinky_01_r"].translation
    palm = -fingers.cross(across_palm).normalized()
    curl_axis = fingers.cross(palm)
    digits = tuple(f"{digit}_{joint:02d}_r" for digit in DIGITS for joint in range(1, 4))
    curl_axes = {name: rest[name].to_quaternion().inverted() @ curl_axis for name in digits}
    index_spread = rest["index_01_r"].to_quaternion().inverted() @ -palm

    def build_delivery(name, keys, spin):
        style = "spin" if spin else "fast"
        ffc = FRAMES[style + "Ffc"] / FPS
        bfc = FRAMES[style + "Bfc"] / FPS
        end = round(keys[-1][0] * FPS)
        follow_width = .28 if spin else .36
        tg = setup_ik(rotate_feet=True)

        def pose(t, plant_z, brace, trim=0):
            v = sample(keys, t)
            reset_pose()
            # Transfer weight onto the off side (+X) only after the ball leaves the hand.
            recovery = unit_blend(t, RELEASE + .07, 1.55)
            hip = v["hip"]
            hips = rotation(hip, "Z") @ rotation(v["pelvis_pitch"], "X")
            rot_about("pelvis", hips, G(follow_width * recovery, -v["drop"], v["shift"]))
            for n, share in (("spine_01", .3), ("spine_02", .65), ("spine_03", 1)):
                yaw = hip + share * (v["thorax"] - hip)
                pitch = v["pelvis_pitch"] + share * (v["thorax_pitch"] - v["pelvis_pitch"])
                orient(n, rotation(yaw, "Z") @ rotation(v["side"] * share, "Y") @ rotation(pitch, "X"))
            orient("neck_01", rotation(v["head"] * 0.45, "X"))
            orient("Head", rotation(v["head"], "X"))
            shoulder_drive = unit_blend(t, ffc - .12, RELEASE) * (1 - unit_blend(t, RELEASE, 1.06))
            front_pull = unit_blend(t, bfc, ffc) * (1 - unit_blend(t, ffc, RELEASE + .12))
            rot_about("clavicle_r", rotation((10 if spin else 18) * shoulder_drive, "Y"))
            rot_about("clavicle_l", rotation(10 * front_pull, "Y"))

            approach = unit_blend(t, 0, ffc)
            arrive = unit_blend(t, bfc - .06, ffc)
            # The left foot drives up during the bound. The right foot lands first at BFC.
            high_knee = unit_blend(t, .045, bfc - .05) * (1 - arrive)
            rear_lift = (.12 if spin else .23) * pulse(t, .07, bfc - 4 / FPS, bfc)
            # Keep the front foot planted through release, then pick it up for the recovery step.
            front_step = unit_blend(t, 1.05, 1.55)
            rear_step = unit_blend(t, RELEASE + .025, 1.22)
            lift = (.17 if spin else .36) * high_knee + .14 * pulse(t, 1.05, 1.29, 1.55)
            front_x = .04 + (follow_width + .05) * front_step
            front_z = .23 + (plant_z - .23) * approach + (.10 if spin else .19) * front_step
            push = pulse(t, ffc - .12, RELEASE + .16, 1.22)
            rear_z = -.24 + (1.02 if spin else 1.11) * unit_blend(t, ffc, 1.22)
            tg["foot_l"].location = G(front_x, foot_y + lift, front_z)
            tg["foot_r"].location = G(-.07 + follow_width * rear_step,
                                      foot_y + rear_lift + (.14 if spin else .27) * push, rear_z)

            weight = unit_blend(t, ffc - .09, ffc) * (1 - unit_blend(t, RELEASE, RELEASE + .1))
            if brace and weight > 0:
                # Preserve ankle position and solve for the requested knee angle by adjusting hip height.
                hip_point = pos("thigh_l")
                foot_point = tg["foot_l"].location
                horizontal2 = (hip_point.x - foot_point.x) ** 2 + (hip_point.y - foot_point.y) ** 2
                height = brace_height(thigh, calf, v["knee"], horizontal2) + foot_point.z
                rot_about("pelvis", Matrix.Identity(3), G(0, (height - hip_point.z) * weight, 0))

            yaw_r = -24 - (60 if spin else 58) * unit_blend(t, 0, bfc) + 78 * unit_blend(t, ffc, 1.4)
            yaw_l = (-28 if spin else -12) * (1 - front_step)
            if spin:
                yaw_l += 80 * unit_blend(t, ffc, .97) * (1 - unit_blend(t, .97, 1.6))
            launch = pulse(t, 0, .09, .20)
            pivot = pulse(t, ffc, .9, 1.05) if spin else 0
            for side, yaw, heel in (("l", yaw_l, 12 * (launch + pivot)), ("r", yaw_r, 24 * push)):
                target = tg[f"foot_{side}"]
                target.rotation_euler = (rotation(yaw, "Z") @ rotation(heel, "X")
                                         @ rest[f"foot_{side}"].to_quaternion().to_matrix()).to_euler()
                # Point the knee in the direction of the planted shoe.
                a = yaw * D2R
                tg[f"pole_leg_{side}"].location = target.location + G(.8 * math.sin(a), .35, .8 * math.cos(a))
            for side, amount in (("r", 30 * push + 20 * rear_lift), ("l", 22 * launch + 15 * pivot)):
                rot_about(f"ball_{side}", rotation(-amount, "X"))

            shr, shl = pos("upperarm_r"), pos("upperarm_l")
            direction, reach = bowling_arm(t, v, spin, bfc, ffc, upper, lower, trim)
            b = v["front"] * D2R
            tg["hand_r"].location = shr + G(*direction) * reach
            tg["hand_l"].location = shl + G(.12, -.35 * math.cos(b), .35 * math.sin(b))
            tg["pole_arm_r"].location = shr + G(-1, 0, 0)
            tg["pole_arm_l"].location = shl + G(.8, 0, .35)
            roll, cock = v["pronation"], v["wrist"]
            if spin and spin_grip == "leg-break":
                turn = pulse(t, bfc, RELEASE - 1 / FPS, .89)
                roll -= 62 * turn
                cock -= 16 * turn
            bone("hand_r").rotation_quaternion = rotation(roll, "Y").to_quaternion() @ rotation(cock, "Z").to_quaternion()
            closed, opened = SPIN_FINGERS[spin_grip] if spin else ((38, 38, 56, 56), (13, 13, 19, 19))
            flick = unit_blend(t, RELEASE - .065, RELEASE + .045)
            for digit, grip, finish in zip(DIGITS, closed, opened):
                curl = grip + flick * (finish - grip)
                for joint in range(1, 4):
                    joint_name = f"{digit}_{joint:02d}_r"
                    q = Quaternion(curl_axes[joint_name], curl * (1 if joint == 1 else .8) * D2R)
                    if spin and joint_name == "index_01_r":
                        spread = (8 if spin_grip == "off-break" else 4) * (1 - .4 * flick)
                        q = Quaternion(index_spread, spread * D2R) @ q
                    bone(joint_name).rotation_quaternion = q
            bpy.context.view_layer.update()

        # Only the hip's vertical correction depends on the plant. The release knuckle's longitudinal coordinate
        # does not, so we can measure it once before setting the baked plant for the whole release interval.
        scene.frame_set(FRAMES["release"])
        # Keep both release-height profiles within the renderer's 0.95 to 1.12 scale interval.
        low, high = (1.95 / 1.12, 1.88 / .95) if spin else (2.22 / 1.12, 2.08 / .95)
        candidates = []
        for trim in (0, 3, -3, 6, -6, 9, -9):
            pose(RELEASE, .73, False, trim)
            plant_z = -pos("middle_01_r").y + RELEASE_BEHIND_FOOT
            pose(RELEASE, plant_z, True, trim)
            height = pos("middle_01_r").z
            candidates.append((max(low - height, height - high, 0), abs(trim), trim, plant_z))
            if low + .005 <= height <= high - .005:
                break
        _, _, trim, plant_z = min(candidates)
        print(f"[anim_bowl] {name} release arm trim {trim:+d} degrees", flush=True)
        rotating = ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head",
                    "clavicle_l", "clavicle_r", "ball_l", "ball_r", "hand_r")
        for f in range(end + 1):
            scene.frame_set(f)
            pose(f / FPS, plant_z, True, trim)
            for o in tg.values():
                o.keyframe_insert("location", frame=f)
            for side in "lr":
                tg[f"foot_{side}"].keyframe_insert("rotation_euler", frame=f)
            for n in rotating + digits:
                bone(n).keyframe_insert("rotation_quaternion", frame=f)
            bone("pelvis").keyframe_insert("location", frame=f)
        return bake_clip(name, end, tg)

    bowl_action = build_delivery("Bowl", FAST, False)
    spin_action = build_delivery("Bowl_Spin", SPIN, True)
    end = round(FAST[-1][0] * FPS)

    def verify_delivery(action, style):
        arm.animation_data.action = action
        bfc, ffc, release = FRAMES[style + "Bfc"], FRAMES[style + "Ffc"], FRAMES["release"]

        def set_frame(frame, subframe=0):
            scene.frame_set(frame, subframe=subframe)
            bpy.context.view_layer.update()

        def angle(a, b, c):
            return math.degrees((pos(a) - pos(b)).angle(pos(c) - pos(b)))

        def yaw(n):
            q = (W @ bone(n).matrix).to_quaternion() @ rest[n].to_quaternion().inverted()
            v = q @ G(0, 0, 1)
            return math.degrees(math.atan2(v.x, -v.y))

        samples = []
        for step in range(bfc * ARM_SUBSTEPS, release * ARM_SUBSTEPS + 1):
            frame, substep = divmod(step, ARM_SUBSTEPS)
            set_frame(frame, substep / ARM_SUBSTEPS)
            samples.append((pos("lowerarm_r").z - pos("upperarm_r").z, angle("upperarm_r", "lowerarm_r", "hand_r")))
        extension = elbow_extension(samples)

        set_frame(bfc - 4)
        bound_clearance = min(pos(n).z - rest[n].translation.z for n in ("foot_l", "foot_r", "ball_l", "ball_r"))
        set_frame(bfc)
        rear_landing_error = abs(pos("foot_r").z - foot_y)
        back_hip, back_thorax = yaw("pelvis"), yaw("spine_03")
        set_frame(ffc)
        foot_start = pos("foot_l")
        front_landing_error = abs(foot_start.z - foot_y)
        knee_start = angle("thigh_l", "calf_l", "foot_l")
        separation = yaw("pelvis") - yaw("spine_03")
        drift = head_drift = knee_change = 0
        for frame in range(bfc, release + 1):
            set_frame(frame)
            delta = (W @ bone("Head").matrix).to_quaternion() @ rest["Head"].to_quaternion().inverted()
            head_drift = max(head_drift, math.degrees(min(delta.angle, math.tau - delta.angle)))
            if frame < ffc:
                continue
            f = pos("foot_l")
            knee = angle("thigh_l", "calf_l", "foot_l")
            drift = max(drift, math.hypot(f.x - foot_start.x, f.y - foot_start.y))
            knee_change = max(knee_change, abs(knee - knee_start))
        release_gap = pos("middle_01_r").y - pos("foot_l").y
        release_height = pos("middle_01_r").z
        wrist_above_head = pos("hand_r").z - pos("Head").z
        arm_from_vertical = math.degrees((pos("hand_r") - pos("upperarm_r")).angle(G(0, 1, 0)))
        knee_release = angle("thigh_l", "calf_l", "foot_l")
        recovery_bones = ("pelvis", "foot_l", "foot_r")
        release_x = {n: pos(n).x for n in recovery_bones}
        set_frame(end)
        off_side_step = min(pos(n).x - release_x[n] for n in recovery_bones)
        metrics = {
            "bound_clearance_m": bound_clearance, "bfc_rear_landing_error_m": rear_landing_error,
            "ffc_front_landing_error_m": front_landing_error,
            "bfc_hip_yaw_deg": back_hip, "bfc_thorax_yaw_deg": back_thorax, "off_side_step_m": off_side_step,
            "elbow_extension_deg": extension, "head_drift_deg": head_drift, "ffc_separation_deg": separation,
            "ffc_knee_deg": knee_start, "wrist_above_head_joint_m": wrist_above_head,
            "release_arm_from_vertical_deg": arm_from_vertical,
            "knee_change_deg": knee_change, "release_knee_deg": knee_release, "plant_slip_m": drift,
            "release_height_m": release_height, "release_foot_ahead_m": release_gap,
        }
        print(f"[anim_bowl] {action.name} {json.dumps(metrics)}", flush=True)
        arm.animation_data.action = None
        lo, hi = (25, 45) if style == "fast" else (20, 40)
        release_targets = (2.08, 2.22) if style == "fast" else (1.88, 1.95)
        height_error = max(abs(release_height * max(.95, min(1.12, h / release_height)) - h) for h in release_targets)
        if (extension > MAX_ELBOW_EXTENSION or knee_start < MIN_FRONT_KNEE or head_drift >= 8
                or bound_clearance < .04 or max(rear_landing_error, front_landing_error) > .01 or off_side_step < .20
                or not (-105 <= back_hip <= -45 and -105 <= back_thorax <= -45) or abs(back_hip - back_thorax) >= 30
                or arm_from_vertical > 25 or wrist_above_head < .20 or drift >= .01 or knee_change > 15
                or not lo <= separation <= hi or abs(release_gap - RELEASE_BEHIND_FOOT) >= .01 or height_error > .03):
            raise RuntimeError(f"{action.name}: baked bowling geometry failed verification")
        return metrics

    fast_metrics = verify_delivery(bowl_action, "fast")
    spin_metrics = verify_delivery(spin_action, "spin")
    if preview_dir:
        Path(preview_dir).mkdir(parents=True, exist_ok=True)
        Path(preview_dir, "bowling_metrics.json").write_text(json.dumps({
            "Bowl": fast_metrics, "Bowl_Spin": {"grip": spin_grip, **spin_metrics},
        }, indent=2) + "\n", encoding="utf-8")

    reset_pose()
    tg = setup_ik()
    for f in range(RUN_END + 1):
        t = f / FPS
        v = {k: catmull_loop(RUN_T, vals, t) for k, vals in RUN_K.items()}
        scene.frame_set(f)
        for pb in arm.pose.bones:
            pb.matrix_basis = Matrix.Identity(4)
        bpy.context.view_layer.update()
        hips = Matrix.Rotation(v["turn"] * D2R, 3, "Z") @ Matrix.Rotation(v["lean"] * D2R, 3, "X")
        rot_about("pelvis", hips, G(0, -v["drop"], v["shift"]))
        rot_about("spine_02", Matrix.Rotation(v["sturn"] * 0.5 * D2R, 3, "Z"))
        rot_about("spine_03", Matrix.Rotation(v["sturn"] * 0.5 * D2R, 3, "Z"))
        # Head stays steady and level looking straight at the batter.
        rot_about("Head", Matrix.Rotation(-(v["turn"] + v["sturn"]) * D2R, 3, "Z") @ Matrix.Rotation(-v["lean"] * 0.9 * D2R, 3, "X"))
        # Feet (clamped >= 0.09 m so Catmull-Rom never dips below the turf) and forward knee poles.
        ly, ry = max(0.09, v["ly"]), max(0.09, v["ry"])
        tg["foot_l"].location = G(v["lx"], ly, v["lz"])
        tg["foot_r"].location = G(v["rx"], ry, v["rz"])
        tg["pole_leg_l"].location = G(v["lx"] + 0.08, 0.65, 0.9)
        tg["pole_leg_r"].location = G(v["rx"] - 0.08, 0.65, 0.9)
        # Arms pumping opposite to the legs with bent elbows; right hand holds the ball near the chest.
        bpy.context.view_layer.update()
        shr = (W @ bone("upperarm_r").matrix).to_translation()
        shl = (W @ bone("upperarm_l").matrix).to_translation()
        tg["hand_l"].location = shl + G(v["hlx"], v["hly"], v["hlz"])
        tg["hand_r"].location = shr + G(v["hrx"], v["hry"], v["hrz"])
        tg["pole_arm_l"].location = shl + G(0.35, -0.25, -0.85)
        tg["pole_arm_r"].location = shr + G(-0.35, -0.35, -0.85)
        for o in tg.values():
            o.keyframe_insert("location", frame=f)
        for n in ("pelvis", "spine_02", "spine_03", "Head"):
            bone(n).keyframe_insert("rotation_quaternion", frame=f)
            bone(n).keyframe_insert("location", frame=f)

    runup_action = bake_clip("RunUp", RUN_END, tg)

    for name, act in (("Bowl", bowl_action), ("Bowl_Spin", spin_action), ("RunUp", runup_action)):
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 0, act)
        act.use_fake_user = False
    arm.animation_data.action = None
    bpy.ops.object.mode_set(mode="OBJECT")
    if preview_dir:
        _preview(arm, bowl_action, preview_dir, (0, 6, 10, 14, 19, 21, 22, 25, 31, 38, 48), "bowl", end,
                 cam_loc=(5.0, -0.5, 1.1), look_at=(0, -0.5, 0.95))
        _preview(arm, spin_action, preview_dir, (0, 7, 11, 17, 20, 22, 25, 29, 39, 48), "spin", end)
        _preview(arm, runup_action, preview_dir, (0, 6, 12, 17, RUN_END), "runup", RUN_END,
                 cam_loc=(5.0, 0.0, 1.1), look_at=(0, 0.0, 0.95))
    out = export_scene_glb(PUBLIC_ASSETS_DIR / "bowler.glb", export_animations=True, export_apply=False,
                           export_animation_mode="ACTIONS")
    print("[anim_bowl] baked Bowl and Bowl_Spin frames", end + 1, "RunUp frames", RUN_END + 1, "->", out)
    return out


def _preview(arm, action, outdir, frames, prefix, end, cam_loc=(5.0, -0.5, 1.1), look_at=(0, -0.5, 0.95)):
    os.makedirs(outdir, exist_ok=True)
    prev_use_nla = arm.animation_data.use_nla
    arm.animation_data.use_nla = False
    arm.animation_data.action = action
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.render.resolution_x, scene.render.resolution_y = 360, 420
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.location = cam_loc
    cam.rotation_euler = (Vector(look_at) - cam.location).to_track_quat("-Z", "Y").to_euler()
    for f in frames:
        if f > end:
            continue
        scene.frame_set(f)
        scene.render.filepath = os.path.join(outdir, f"{prefix}_{f:02d}.png")
        bpy.ops.render.render(write_still=True)
    arm.animation_data.action = None
    arm.animation_data.use_nla = prev_use_nla
    bpy.data.objects.remove(cam, do_unlink=True)


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        selftest()
    else:
        build(os.environ.get("CREASE_PREVIEW"))
