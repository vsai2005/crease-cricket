"""Bake right-arm fast bowling, spin bowling and the seamless run-up for bowler.glb."""
from __future__ import annotations

import json
import math
import os
from pathlib import Path
import sys

if "--selftest" not in sys.argv:
    import bpy
    from mathutils import Matrix, Quaternion, Vector

    try:
        from tools.cricket.common import PUBLIC_ASSETS_DIR, export_scene_glb
    except ModuleNotFoundError:
        from common import PUBLIC_ASSETS_DIR, export_scene_glb

FRAMES = json.loads(Path(__file__).with_name("bowling_timing.json").read_text(encoding="utf-8"))
FPS = FRAMES["fps"]
RELEASE = FRAMES["release"] / FPS
RELEASE_BEHIND_FOOT = 0.31  # packages/cricket/bowling.ts, measured from the middle knuckle to the ankle
D2R = math.pi / 180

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
    (FRAMES["spinFfc"] / FPS,    -35,  -68,    8,   6,   6,    150,    247,  75,  .23,  .11,   -24,  7,    2),
    (20 / FPS,     -8,  -32,   16,   8,  12,    154,    207,  38,  .28,  .10,   -13, 12,    2),
    (RELEASE,      18,   10,   18,  10,  14,    156,    168,  20,  .32,  .09,     0, 20,    4),
    (0.82,         37,   45,   14,  12,  14,    150,    115,  -4,  .37,  .10,    38, 40,    5),
    (0.95,         52,   62,    8,  14,  14,    148,     68, -28,  .44,  .10,    20, 32,    6),
    (1.30,         24,   26,    2,   8,   6,    160,     20,  -8,  .55,  .07,     5,  8,    4),
    (1.60,          0,    0,    0,   6,   4,    165,     10,  12,  .62,  .06,     0,  0,    4),
)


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


def selftest():
    assert FPS == 30 and RELEASE == 22 / 30
    for keys, style in ((FAST, "fast"), (SPIN, "spin")):
        assert all(len(row) == len(COLUMNS) for row in keys)
        assert all(a[0] < b[0] for a, b in zip(keys, keys[1:]))
        assert all(a[9] <= b[9] for a, b in zip(keys, keys[1:]))
        assert all(a[7] > b[7] for a, b in zip(keys, keys[1:]))
        t = FRAMES[style + "Ffc"] / FPS
        plant, release = sample(keys, t), sample(keys, RELEASE)
        assert plant["hip"] - plant["thorax"] in range(30, 41)
        assert abs(plant["knee"] - release["knee"]) <= 15
        speeds = [(sample(keys, f / 300)["bowl"] - sample(keys, (f + 1) / 300)["bowl"]) * 300
                  for f in range(479)]
        assert min(speeds) >= 0 and max(speeds[195:250]) > 1.6 * max(speeds[115:160])
        assert speeds[-1] < 10
    assert all(values[0] == values[-1] for values in RUN_K.values())
    print("anim_bowl selftest passed (frame 22, plant timing, brace, acceleration and run-up loop)")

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

    def unit_blend(t, a, b):
        k = max(0, min(1, (t - a) / (b - a)))
        return k * k * (3 - 2 * k)

    def pos(name):
        return (W @ bone(name).matrix).translation

    def lengths(a, b, c):
        return (rest[a].translation - rest[b].translation).length, (rest[b].translation - rest[c].translation).length

    upper, lower = lengths("upperarm_r", "lowerarm_r", "hand_r")
    thigh, calf = lengths("thigh_l", "calf_l", "foot_l")
    foot_y = rest["foot_l"].translation.z

    def build_delivery(name, keys, spin):
        style = "spin" if spin else "fast"
        ffc = FRAMES[style + "Ffc"] / FPS
        bfc = FRAMES[style + "Bfc"] / FPS
        end = round(keys[-1][0] * FPS)
        tg = setup_ik(rotate_feet=True)

        def pose(t, plant_z, brace, trim=0):
            v = sample(keys, t)
            reset_pose()
            hip = v["hip"]
            hips = rotation(hip, "Z") @ rotation(v["pelvis_pitch"], "X")
            rot_about("pelvis", hips, G(0, -v["drop"], v["shift"]))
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
            step = unit_blend(t, RELEASE + .08, end / FPS)
            high_knee = unit_blend(t, 0, bfc - .05) * (1 - arrive)
            lift = (.15 if spin else .36) * high_knee
            front_x = .04 - .10 * step
            front_z = .23 + (plant_z - .23) * approach + .10 * step
            rear_lift = (.06 if spin else .21) * unit_blend(t, 0, .15) * (1 - unit_blend(t, .15, bfc))
            push = unit_blend(t, ffc - .12, RELEASE + .16) * (1 - unit_blend(t, RELEASE + .16, 1.22))
            rear_z = -.24 + (1.02 if spin else 1.11) * unit_blend(t, ffc, 1.30)
            tg["foot_l"].location = G(front_x, foot_y + lift, front_z)
            tg["foot_r"].location = G(-.07 - .14 * step, foot_y + rear_lift + (.14 if spin else .27) * push, rear_z)

            if brace:
                # Preserve ankle position and solve for the requested knee angle by adjusting hip height.
                hip_point = pos("thigh_l")
                foot_point = tg["foot_l"].location
                d2 = thigh * thigh + calf * calf - 2 * thigh * calf * math.cos(v["knee"] * D2R)
                horizontal2 = (hip_point.x - foot_point.x) ** 2 + (hip_point.y - foot_point.y) ** 2
                height = math.sqrt(max(.04, d2 - horizontal2)) + foot_point.z
                weight = unit_blend(t, ffc - .09, ffc) * (1 - unit_blend(t, RELEASE, RELEASE + .1))
                rot_about("pelvis", Matrix.Identity(3), G(0, (height - hip_point.z) * weight, 0))

            yaw_r = -24 - (60 if spin else 58) * unit_blend(t, 0, bfc) + 78 * unit_blend(t, ffc, 1.4)
            yaw_l = (-28 if spin else -12) * (1 - step)
            if spin:
                yaw_l += 80 * unit_blend(t, ffc, .97) * (1 - unit_blend(t, .97, 1.6))
            launch = unit_blend(t, 0, .09) * (1 - unit_blend(t, .09, .20))
            pivot = unit_blend(t, ffc, .9) * (1 - step) if spin else 0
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
            release_weight = unit_blend(t, ffc, RELEASE) * (1 - unit_blend(t, RELEASE, RELEASE + .10))
            a, b = (v["bowl"] + trim * release_weight) * D2R, v["front"] * D2R
            across = unit_blend(t, RELEASE, RELEASE + .30) * (1 - unit_blend(t, RELEASE + .30, 1.6))
            extend = unit_blend(t, .12, bfc + .05) * (1 - .18 * unit_blend(t, .85, 1.2))
            radius = (upper + lower) * (.64 + .36 * extend) - .0003
            arm = G((-.19 if spin else -.065) + .77 * across, -math.cos(a), math.sin(a)).normalized()
            tg["hand_r"].location = shr + arm * radius
            tg["hand_l"].location = shl + G(.12, -.35 * math.cos(b), .35 * math.sin(b))
            tg["pole_arm_r"].location = shr + G(-1, 0, 0)
            tg["pole_arm_l"].location = shl + G(.8, 0, .35)
            bone("hand_r").rotation_quaternion = rotation(v["pronation"], "Y").to_quaternion() @ rotation(v["wrist"], "Z").to_quaternion()
            flick = unit_blend(t, RELEASE - .065, RELEASE + .045)
            for index, digit in enumerate(("index", "middle", "ring", "pinky")):
                curl = (.67 if index < 2 else .98) * (1 - flick * (.92 if spin and index < 2 else .66))
                for joint in range(1, 4):
                    bone(f"{digit}_{joint:02d}_r").rotation_quaternion = rotation(-curl * (1 if joint == 1 else .8) / D2R, "Z").to_quaternion()
            bpy.context.view_layer.update()

        # Only the hip's vertical correction depends on the plant. The release knuckle's longitudinal coordinate
        # does not, so we can measure it once before setting the baked plant for the whole release interval.
        scene.frame_set(FRAMES["release"])
        # Keep both release-height profiles within the renderer's 0.95?1.12 scale interval.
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
        digits = tuple(f"{digit}_{joint:02d}_r" for digit in ("index", "middle", "ring", "pinky") for joint in range(1, 4))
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
        foot_start = elbow_start = knee_start = None
        drift = extension = head_drift = separation = 0
        knee_change = 0
        previous = None
        for frame in range(FRAMES[style + "Bfc"], FRAMES["release"] + 1):
            scene.frame_set(frame)
            bpy.context.view_layer.update()

            def angle(a, b, c):
                return math.degrees((pos(a) - pos(b)).angle(pos(c) - pos(b)))

            elbow = angle("upperarm_r", "lowerarm_r", "hand_r")
            above = pos("lowerarm_r").z - pos("upperarm_r").z
            if elbow_start is None and above >= 0:
                elbow_start = elbow if previous is None else previous[1] + (elbow - previous[1]) * (-previous[0] / (above - previous[0]))
            previous = (above, elbow)
            if elbow_start is not None:
                extension = max(extension, elbow - elbow_start)
            delta = (W @ bone("Head").matrix).to_quaternion() @ rest["Head"].to_quaternion().inverted()
            head_drift = max(head_drift, math.degrees(min(delta.angle, math.tau - delta.angle)))
            if frame < FRAMES[style + "Ffc"]:
                continue
            f = pos("foot_l")
            knee = angle("thigh_l", "calf_l", "foot_l")
            if foot_start is None:
                foot_start, knee_start = f, knee

                def yaw(n):
                    q = (W @ bone(n).matrix).to_quaternion() @ rest[n].to_quaternion().inverted()
                    v = q @ G(0, 0, 1)
                    return math.degrees(math.atan2(v.x, -v.y))

                separation = yaw("pelvis") - yaw("spine_03")
            drift = max(drift, math.hypot(f.x - foot_start.x, f.y - foot_start.y))
            knee_change = max(knee_change, abs(knee - knee_start))
        release_gap = pos("middle_01_r").y - pos("foot_l").y
        release_height = pos("middle_01_r").z
        knee_release = angle("thigh_l", "calf_l", "foot_l")
        metrics = {
            "elbow_extension_deg": extension, "head_drift_deg": head_drift, "ffc_separation_deg": separation,
            "knee_change_deg": knee_change, "release_knee_deg": knee_release, "plant_slip_m": drift,
            "release_height_m": release_height, "release_foot_ahead_m": release_gap,
        }
        print(f"[anim_bowl] {action.name} {json.dumps(metrics)}", flush=True)
        arm.animation_data.action = None
        lo, hi = (25, 45) if style == "fast" else (20, 40)
        release_targets = (2.08, 2.22) if style == "fast" else (1.88, 1.95)
        height_error = max(abs(release_height * max(.95, min(1.12, h / release_height)) - h) for h in release_targets)
        if (elbow_start is None or extension > 15 or head_drift >= 8 or drift >= .01 or knee_change > 15
                or not lo <= separation <= hi or abs(release_gap - RELEASE_BEHIND_FOOT) >= .01 or height_error > .03):
            raise RuntimeError(f"{action.name}: baked bowling geometry failed verification")
        return metrics

    fast_metrics = verify_delivery(bowl_action, "fast")
    spin_metrics = verify_delivery(spin_action, "spin")
    if preview_dir:
        Path(preview_dir).mkdir(parents=True, exist_ok=True)
        Path(preview_dir, "bowling_metrics.json").write_text(json.dumps({
            "Bowl": fast_metrics, "Bowl_Spin": spin_metrics,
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
        _preview(arm, bowl_action, preview_dir, (0, 5, 10, 14, 19, 21, 22, 25, 31, 38, 48), "bowl", end,
                 cam_loc=(5.0, -0.5, 1.1), look_at=(0, -0.5, 0.95))
        _preview(arm, spin_action, preview_dir, (0, 5, 11, 17, 20, 22, 25, 29, 39, 48), "spin", end)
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
