"""Hand-keyed bowling action (Hitwicket-style: clear key poses, anticipation, overlap, big follow-through), animated
the way an animator does it in Blender: IK handles on the hands and feet, key poses on smooth curves, then baked to
the bones as the clip "Bowl" inside bowler.glb. Run headless after human_players (Colab: tools/colab/job_anim_bowl.py).

Timing (30 fps): 0 gather / jump off the last stride, 0.30 back-foot contact (side-on, leaning back, front arm high),
0.55 front-foot contact (braced), 0.7333 release (arm vertical, as the game's release point expects), 1.6 recovered.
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
T = [0.0, 0.14, 0.30, 0.44, 0.55, 0.65, 0.7333, 0.84, 1.0, 1.25, 1.6]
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
    # arms: angle in the bowling plane (0 = straight down, 90 = forward, 180 = straight up, 270 = behind)
    "bowl":   [20, 330, 290, 250, 215, 195, 182, 120, 50, 20, 10],
    "front":  [40, 150, 170, 150, 110, 70, 40, 340, 320, 330, 20],
    "frontx": [0.10, 0.05, 0.02, 0.05, 0.12, 0.18, 0.22, 0.25, 0.22, 0.18, 0.15],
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
        if a.name.lower().startswith("bowl") or a.name.startswith("ArmatureAction"):
            bpy.data.actions.remove(a)
    arm.animation_data_create()
    arm.animation_data.action = None
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    W, Wi = arm.matrix_world, arm.matrix_world.inverted()
    bone = lambda n: arm.pose.bones[n]
    rest = {pb.name: (W @ pb.matrix).copy() for pb in arm.pose.bones}  # rest pose, world

    # IK handles (the animator's controls): hands, feet, elbow / knee poles.
    tg = {n: empty(n) for n in ("hand_r", "hand_l", "foot_r", "foot_l", "pole_arm_r", "pole_arm_l", "pole_leg_r", "pole_leg_l")}
    for side in "rl":
        c = bone(f"lowerarm_{side}").constraints.new("IK")
        c.target, c.pole_target, c.chain_count, c.pole_angle = tg[f"hand_{side}"], tg[f"pole_arm_{side}"], 2, -math.pi / 2
        c = bone(f"calf_{side}").constraints.new("IK")
        c.target, c.pole_target, c.chain_count, c.pole_angle = tg[f"foot_{side}"], tg[f"pole_leg_{side}"], 2, -math.pi / 2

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
        # Arms in the bowling plane from the posed shoulders; elbows point down / out.
        bpy.context.view_layer.update()
        shr = (W @ bone("upperarm_r").matrix).to_translation()
        shl = (W @ bone("upperarm_l").matrix).to_translation()
        a, b = v["bowl"] * D2R, v["front"] * D2R
        tg["hand_r"].location = shr + Vector((-0.04, -math.sin(a) * 0.56, -math.cos(a) * 0.56))
        tg["hand_l"].location = shl + Vector((v["frontx"], -math.sin(b) * 0.5, -math.cos(b) * 0.5))
        tg["pole_arm_r"].location = shr + Vector((-0.6, 0.3, -0.3))
        tg["pole_arm_l"].location = shl + Vector((0.6, 0.0, -0.4))
        for o in tg.values():
            o.keyframe_insert("location", frame=f)
        for n in ("pelvis", "spine_02", "spine_03", "Head"):
            bone(n).keyframe_insert("rotation_quaternion", frame=f)
            bone(n).keyframe_insert("location", frame=f)

    # Bake the IK result to plain bone keys (what the game plays), then drop the handles.
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.nla.bake(frame_start=0, frame_end=end, only_selected=False, visual_keying=True, clear_constraints=True,
                     use_current_action=False, bake_types={"POSE"})
    action = arm.animation_data.action
    action.name = "Bowl"
    for o in tg.values():
        bpy.data.objects.remove(o, do_unlink=True)
    track = arm.animation_data.nla_tracks.new()
    track.name = "Bowl"
    track.strips.new("Bowl", 0, action)
    arm.animation_data.action = None
    bpy.ops.object.mode_set(mode="OBJECT")
    for a in list(bpy.data.actions):
        if a.name.startswith("ArmatureAction") or a.name.endswith("Action") and a is not action:
            bpy.data.actions.remove(a)
    if preview_dir:
        _preview(arm, action, preview_dir, end)
    out = export_scene_glb(PUBLIC_ASSETS_DIR / "bowler.glb", export_animations=True, export_apply=False,
                           export_animation_mode="ACTIONS")
    print("[anim_bowl] baked frames", end + 1, "->", out)
    return out


def _preview(arm, action, outdir, end):
    os.makedirs(outdir, exist_ok=True)
    arm.animation_data.action = action
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.render.resolution_x, scene.render.resolution_y = 360, 420
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.location = (5.0, -0.5, 1.1)
    cam.rotation_euler = (Vector((0, -0.5, 0.95)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    for f in (0, 4, 9, 13, 17, 20, 22, 25, 30, 38, 48):
        if f > end:
            continue
        scene.frame_set(f)
        scene.render.filepath = os.path.join(outdir, f"bowl_{f:02d}.png")
        bpy.ops.render.render(write_still=True)
    arm.animation_data.action = None
    bpy.data.objects.remove(cam, do_unlink=True)


if __name__ == "__main__":
    build(os.environ.get("CREASE_PREVIEW"))
