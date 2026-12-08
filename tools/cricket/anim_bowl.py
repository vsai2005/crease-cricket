"""Hand-keyed bowling animations (Hitwicket-style: clear key poses, anticipation, overlap, big follow-through),
animated the way an animator does it in Blender: IK handles on the hands and feet, key poses on smooth curves, then
baked to the bones as the clips "Bowl" and "RunUp" inside bowler.glb. Run headless after human_players
(Colab: tools/colab/job_anim_bowl.py).

"Bowl" timing (30 fps): 0 gather / jump off the last stride, 0.30 back-foot contact (side-on, leaning back, front arm
high), 0.55 front-foot contact (braced), 0.7333 release (arm vertical, as the game's release point expects), 1.6
recovered.
"RunUp" timing (30 fps): one seamless looping 2-stride run cycle (0.769 s -> 23 frames, 2.6 Hz, ~1.9 m/cycle in game),
in place (no root travel; the game moves the root), first and last frame identical.
Character frame used for the keys (same as the game's poses.ts): x = character's left, y = up, z = forward (toward the
batter). Blender: character faces -Y, so (x, y, z)_game -> (x, -z, y)_blender.
"""
from __future__ import annotations

import math
import os

import bpy
from mathutils import Matrix, Vector

try:
    from tools.cricket.common import PUBLIC_ASSETS_DIR, export_scene_glb
except ModuleNotFoundError:
    from common import PUBLIC_ASSETS_DIR, export_scene_glb

FPS = 30
D2R = math.pi / 180
# Key times (s) and channels. Angles in degrees; feet / pelvis in metres (game character frame).
T = [0.0, 0.14, 0.30, 0.44, 0.55, 0.65, 22 / 30, 0.84, 1.0, 1.25, 1.6]
K = {
    # hips: turn (+ = toward the character's left), lean forward; shoulders add their own extra turn (overlap)
    "turn":   [-55, -75, -92, -70, -40, -10, 8, 30, 45, 35, 15],
    "sturn":  [-8, -12, -14, -10, -4, 6, 14, 20, 12, 4, 0],
    "lean":   [6, -2, -12, -4, 10, 18, 24, 34, 42, 26, 8],
    "drop":   [0.06, -0.10, 0.07, 0.04, 0.10, 0.06, 0.03, 0.10, 0.17, 0.12, 0.05],
    "shift":  [0.05, 0.20, -0.04, 0.08, 0.22, 0.26, 0.28, 0.38, 0.50, 0.68, 0.80],
    # feet (ankle targets): left = front foot
    "lx": [0.08, 0.08, 0.06, 0.03, 0.02, 0.01, 0.0, 0.0, 0.0, 0.02, 0.06],
    "ly": [0.09, 0.40, 0.42, 0.25, 0.09, 0.09, 0.09, 0.09, 0.09, 0.09, 0.09],
    "lz": [0.20, 0.45, 0.42, 0.62, 0.73, 0.73, 0.73, 0.73, 0.74, 0.80, 0.84],
    "rx": [-0.06, -0.08, -0.04, -0.03, -0.02, -0.02, 0.0, 0.06, 0.08, -0.06, -0.12],
    "ry": [0.09, 0.30, 0.09, 0.09, 0.10, 0.14, 0.18, 0.32, 0.20, 0.09, 0.09],
    "rz": [-0.25, -0.05, -0.18, -0.20, -0.22, -0.18, -0.12, 0.20, 0.55, 0.72, 0.80],
    # arms: unwrapped angle in the bowling plane (0/360 = straight down, 90/450 = forward, 180 = straight up, 270 = behind).
    # Unwrapped so Catmull-Rom never jumps across 0/360: bowl decreases monotonically through one continuous over-arm circle
    # (gather near chest/chin -> down past hip -> back behind body -> up & over the top -> vertical release -> down & across to left hip).
    "bowl":   [425, 374, 316, 276, 244, 213, 180, 128, 62, 18, 8],
    "bowlr":  [0.30, 0.48, 0.56, 0.56, 0.56, 0.56, 0.56, 0.56, 0.48, 0.40, 0.48],
    "bowlx":  [0.09, -0.02, -0.05, -0.05, -0.04, -0.04, -0.02, 0.06, 0.26, 0.30, 0.02],
    # bowling wrist flexion (local Z deg: - = slightly cocked back, 0 = firm behind ball at release, + = post-release snap)
    "wrist":  [-6, -8, -10, -12, -14, -12, 0, 22, 12, 4, 0],
    # front (left) arm: rises high pointing at batter at BFC, pulls down & tucks into left side by release, swings back in follow-through
    "front":  [65, 120, 148, 128, 85, 48, 25, -15, -42, -25, 12],
    "frontr": [0.34, 0.44, 0.50, 0.48, 0.40, 0.33, 0.30, 0.36, 0.44, 0.44, 0.46],
    "frontx": [0.04, 0.02, 0.00, 0.04, 0.10, 0.14, 0.12, 0.18, 0.22, 0.18, 0.12],
}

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
    for a in list(bpy.data.actions):
        if a.name.lower().startswith(("bowl", "runup")) or a.name.startswith("ArmatureAction"):
            bpy.data.actions.remove(a)
    if arm.animation_data:
        for tr in list(arm.animation_data.nla_tracks):
            if tr.name.lower().startswith(("bowl", "runup")):
                arm.animation_data.nla_tracks.remove(tr)
    arm.animation_data_create()
    arm.animation_data.action = None
    keep_actions = set(bpy.data.actions)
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

    def setup_ik():
        """IK handles (the animator's controls): hands, feet, elbow / knee poles."""
        handles = {n: empty(n) for n in ("hand_r", "hand_l", "foot_r", "foot_l", "pole_arm_r", "pole_arm_l", "pole_leg_r", "pole_leg_l")}
        for side in "rl":
            c = bone(f"lowerarm_{side}").constraints.new("IK")
            c.target, c.pole_target, c.chain_count, c.pole_angle = handles[f"hand_{side}"], handles[f"pole_arm_{side}"], 2, -math.pi / 2
            c = bone(f"calf_{side}").constraints.new("IK")
            c.target, c.pole_target, c.chain_count, c.pole_angle = handles[f"foot_{side}"], handles[f"pole_leg_{side}"], 2, -math.pi / 2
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

    tg = setup_ik()

    def rot_about(name, R, offset=Vector()):
        """Rotate a bone (world space) about its head by R and move it by offset; parents must be posed first."""
        pb = bone(name)
        bpy.context.view_layer.update()
        Mw = W @ pb.matrix
        h = Mw.to_translation()
        pb.matrix = Wi @ (Matrix.Translation(h + offset) @ R.to_4x4() @ Matrix.Translation(-h) @ Mw)
        bpy.context.view_layer.update()

    end = int(round(T[-1] * FPS))
    for f in range(end + 1):
        t = f / FPS
        v = {k: catmull(T, vals, t) for k, vals in K.items()}
        scene.frame_set(f)
        for pb in arm.pose.bones:
            pb.matrix_basis = Matrix.Identity(4)
        bpy.context.view_layer.update()
        hips = Matrix.Rotation(v["turn"] * D2R, 3, "Z") @ Matrix.Rotation(v["lean"] * D2R, 3, "X")
        rot_about("pelvis", hips, G(0, -v["drop"], v["shift"]))
        rot_about("spine_02", Matrix.Rotation(v["sturn"] * 0.5 * D2R, 3, "Z"))
        rot_about("spine_03", Matrix.Rotation(v["sturn"] * 0.5 * D2R, 3, "Z"))
        # Head stays level and on the target (the batter): undo most of the body's turn and lean.
        rot_about("Head", Matrix.Rotation(-(v["turn"] + v["sturn"]) * 0.8 * D2R, 3, "Z") @ Matrix.Rotation(-v["lean"] * 0.6 * D2R, 3, "X"))
        # Feet and knee poles (knees point forward / slightly out).
        tg["foot_l"].location = G(v["lx"], v["ly"], v["lz"])
        tg["foot_r"].location = G(v["rx"], v["ry"], v["rz"])
        tg["pole_leg_l"].location = G(v["lx"] + 0.1, 0.6, v["lz"] + 0.8)
        tg["pole_leg_r"].location = G(v["rx"] - 0.1, 0.6, v["rz"] + 0.8)
        # Arms in the bowling plane from the posed shoulders.
        # pole_arm_r purely to the right (-X, perpendicular to the YZ bowling plane): with pole_angle=-pi/2, upperarm_r's
        # elbow tip (-Z local) stays perpendicular to the plane with zero twist, and the palm (-X local) faces forward (-Y)
        # toward the batter at release (a = 180 deg).
        bpy.context.view_layer.update()
        shr = (W @ bone("upperarm_r").matrix).to_translation()
        shl = (W @ bone("upperarm_l").matrix).to_translation()
        a, b = v["bowl"] * D2R, v["front"] * D2R
        tg["hand_r"].location = shr + Vector((v["bowlx"], -math.sin(a) * v["bowlr"], -math.cos(a) * v["bowlr"]))
        tg["hand_l"].location = shl + Vector((v["frontx"], -math.sin(b) * v["frontr"], -math.cos(b) * v["frontr"]))
        tg["pole_arm_r"].location = shr + Vector((-1.0, 0.0, 0.0))
        tg["pole_arm_l"].location = shl + Vector((0.8, 0.35, 0.0))
        bone("hand_r").rotation_quaternion = Matrix.Rotation(v["wrist"] * D2R, 3, "Z").to_quaternion()
        for o in tg.values():
            o.keyframe_insert("location", frame=f)
        for n in ("pelvis", "spine_02", "spine_03", "Head"):
            bone(n).keyframe_insert("rotation_quaternion", frame=f)
            bone(n).keyframe_insert("location", frame=f)
        bone("hand_r").keyframe_insert("rotation_quaternion", frame=f)

    # Bake "Bowl" to plain bone keys, then reset and key + bake the looping "RunUp" clip.
    bowl_action = bake_clip("Bowl", end, tg)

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

    for name, act in (("Bowl", bowl_action), ("RunUp", runup_action)):
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 0, act)
        act.use_fake_user = False
    arm.animation_data.action = None
    bpy.ops.object.mode_set(mode="OBJECT")
    if preview_dir:
        _preview(arm, bowl_action, preview_dir, (0, 4, 9, 13, 17, 20, 22, 25, 30, 38, 48), "bowl", end,
                 cam_loc=(5.0, -0.5, 1.1), look_at=(0, -0.5, 0.95))
        _preview(arm, runup_action, preview_dir, (0, 6, 12, 17, RUN_END), "runup", RUN_END,
                 cam_loc=(5.0, 0.0, 1.1), look_at=(0, 0.0, 0.95))
    # The old generated clips "Run_Up" / "Deliver" (animations.py) are superseded by "RunUp" / "Bowl" and were never
    # played at runtime; re-exporting them truncated Run_Up to 0.23 s, so they are dropped.
    for a in list(bpy.data.actions):
        if a.name in ("Run_Up", "Deliver"):
            bpy.data.actions.remove(a)
    out = export_scene_glb(PUBLIC_ASSETS_DIR / "bowler.glb", export_animations=True, export_apply=False,
                           export_animation_mode="ACTIONS")
    print("[anim_bowl] baked Bowl frames", end + 1, "RunUp frames", RUN_END + 1, "->", out)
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
    build(os.environ.get("CREASE_PREVIEW"))
