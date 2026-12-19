# Graphics V2 high-end step 4: export Universal Animation Library 1 clips (Unreal FBX, UE bone names) to GLB in Blender
# on Colab (never on the laptop). Then: node tools/retarget_ual.mjs (game rig) -> public/assets/anim/field_ual.json.
# Run: blender -b --python ual_export.py  (expects /content/al.fbx = "Animation Library[Standard]/Unreal Engine/AL_Standard.fbx").
import bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath='/content/al.fbx', ignore_leaf_bones=True)
KEEP = {'Idle_Loop': 'UAL_Idle', 'Walk_Loop': 'UAL_Walk', 'Jog_Fwd_Loop': 'UAL_Jog', 'Sprint_Loop': 'UAL_Sprint', 'Crouch_Idle_Loop': 'UAL_CrouchIdle'}
for o in [o for o in bpy.data.objects if o.type != 'ARMATURE']: bpy.data.objects.remove(o, do_unlink=True)
for a in list(bpy.data.actions):
    short = a.name.split('|')[-1]
    if short in KEEP: a.name = KEEP[short]; a.use_fake_user = True
    else: bpy.data.actions.remove(a)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
arm.animation_data_create()
for a in bpy.data.actions:
    tr = arm.animation_data.nla_tracks.new(); tr.name = a.name
    st = tr.strips.new(a.name, int(a.frame_range[0]), a)
arm.animation_data.action = None
print('ACTIONS', [a.name for a in bpy.data.actions])
bpy.ops.export_scene.gltf(filepath='/content/ual1_clips.glb', export_format='GLB', export_animations=True,
    export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_frame_step=1, export_def_bones=False,
    export_anim_single_armature=True, export_reset_pose_bones=True, export_optimize_animation_size=True)
print('DONE')
