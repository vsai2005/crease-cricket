"""MakeHuman (MPFB, CC0 system assets) head and bare forearms on the game's rest pose, for the premium players.

Writes /content/premium/human.blend (Skin, Eyes, Brows, Lashes) and the skin's colour PNG for the batter, or with
CREASE_PERSON=ash|oak|elm a fielding side player with bare hands and hair (human-<name>.blend). No real person's likeness:
each face is a mix of MakeHuman's slider targets. Run by the jobs after job_human_g4a.ensure_mpfb() has installed MPFB.
"""
import importlib
import json
import os
import shutil
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

sys.path[:0] = ['/content/game/tools/cricket', '/content/game']
import human_batter as H

MODULE = os.environ.get('CREASE_MPFB_MODULE', 'bl_ext.blender_org.mpfb')
WORK = Path('/content/premium')
SKIN = 'young_caucasian_male'
PEOPLE = {
    '': dict(gender=1., age=.58, muscle=.70, weight=.47, proportions=.9, race=dict(asian=.28, caucasian=.57, african=.15)),
    'ash': dict(gender=1., age=.60, muscle=.74, weight=.44, proportions=.95, race=dict(asian=.08, caucasian=.84, african=.08)),
    'oak': dict(gender=1., age=.66, muscle=.66, weight=.56, proportions=.8, race=dict(asian=.46, caucasian=.40, african=.14)),
    'elm': dict(gender=1., age=.56, muscle=.80, weight=.42, proportions=.9, race=dict(asian=.10, caucasian=.16, african=.74)),
}
PERSON = os.environ.get('CREASE_PERSON', '')
PHENOTYPE = PEOPLE[PERSON]
HAIR = 'short02/short02.mhclo' if PERSON else None
ASSETS = dict(eyes='high-poly/high-poly.mhclo', eyebrows='eyebrow001/eyebrow001.mhclo', eyelashes='eyelashes01/eyelashes01.mhclo')
# The runtime narrows every forearm to FOREARM_SLIM (.8, render/proportions.ts). Undo it, and keep a strong batter's arm.
FOREARM = 1/.8*.98

bpy.ops.wm.read_factory_settings(use_empty=True)
if bpy.ops.preferences.addon_enable(module=MODULE) != {'FINISHED'}:
    raise RuntimeError('Could not enable '+MODULE)
rig, old, joints = H._import_game_rig(WORK/'decoded.glb')
known = set(json.loads((WORK/'joints.json').read_text()))
service = importlib.import_module(MODULE+'.services.humanservice').HumanService
targets = importlib.import_module(MODULE+'.services.targetservice').TargetService
info = service._create_default_human_info_dict()
info['phenotype'] = {**targets.get_default_macro_info_dict(), **PHENOTYPE}
info.update(rig='game_engine', skin_mhmat=f'{SKIN}/{SKIN}.mhmat', skin_material_type='GAMEENGINE',
            eyes_material_type='GAMEENGINE', clothes_material_type='GAMEENGINE', name='Batter', **ASSETS)
if HAIR: info.update(hair=HAIR, hair_material_type='GAMEENGINE')
settings = service.get_default_deserialization_settings(); settings['subdiv_levels'] = 0
before = set(bpy.context.scene.objects)
body = service.deserialize_from_dict(info, settings)
made = [o for o in bpy.context.scene.objects if o not in before]
arm = next(o for o in made if o.type == 'ARMATURE')
parts = [o for o in made if o.type == 'MESH']
for o in parts:
    bpy.context.view_layer.objects.active = o
    H._collapse_shape_keys(o); H._apply_modifiers(o, {'MASK'})
H._pose_to_game_rest(arm, joints)
for o in parts: H._apply_modifiers(o, {'ARMATURE'})
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode='OBJECT')
offsets = H._joint_offsets(arm, joints)
for o in parts: H._displace_by_weights(o, offsets)
print('[human] offsets cm', {k: round(v.length*100, 1) for k, v in offsets.items() if v.length > .01}, flush=True)

image = next(n.image for n in body.data.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'diff' in n.image.name.lower())
print('[human] skin', image.filepath, tuple(image.size), flush=True)
if not PERSON: shutil.copy(bpy.path.abspath(image.filepath), WORK/('skin-source'+Path(image.filepath).suffix))

def label(o):
    n = o.name.lower()
    return 'Skin' if o is body else 'Brows' if 'eyebrow' in n else 'Lashes' if 'eyelash' in n else 'Eyes' if 'high-poly' in n else 'Hair' if HAIR and 'short' in n else None
keep = []
for o in parts:
    name = label(o)
    if name is None: raise RuntimeError('Unexpected part '+o.name)
    world = o.matrix_world.copy(); o.parent = None; o.matrix_world = world
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for g in o.vertex_groups:
        if g.name == 'head': g.name = 'Head'
    if name == 'Hair':
        strands = next(q.image for q in o.data.materials[0].node_tree.nodes if q.type == 'TEX_IMAGE' and q.image and 'diff' in q.image.name.lower())
        shutil.copy(bpy.path.abspath(strands.filepath), WORK/'hair-source.png')
        print('[human] hair', strands.filepath, tuple(strands.size), flush=True)
    if name == 'Skin':
        index = o.data.attributes.new('Source', 'INT', 'FACE')          # the same faces on everyone share one atlas
        for i in range(len(o.data.polygons)): index.data[i].value = i
        bm = bmesh.new(); bm.from_mesh(o.data)
        def wanted(c):
            return (c.z > 1.47 and abs(c.x) < .115) or (c.z > 1.25 and .345 < abs(c.x) < (1.2 if PERSON else .735))
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if not wanted(f.calc_center_median())], context='FACES')
        bm.to_mesh(o.data); bm.free()
        sides = {s: (joints['lowerarm_'+s][0], joints['hand_'+s][0]) for s in 'lr'}
        for v in o.data.vertices:
            if abs(v.co.x) < .3: continue
            a, b = sides['l' if v.co.x > 0 else 'r']
            t = (v.co-a).dot(b-a)/(b-a).length_squared
            axis = a+(b-a)*t
            k = min(1, max(0, (t+.08)/.2))
            if PERSON:                                                 # the hand keeps its size: follow the forearm's weight
                held = {o.vertex_groups[g.group].name: g.weight for g in v.groups}
                k = min(k, sum(w for n, w in held.items() if n.startswith('lowerarm'))/max(1e-6, sum(held.values())))
            inside = min(1, max(0, (.435-abs(v.co.x))/.05))            # slimmer where the sleeve covers it
            v.co = axis+(v.co-axis)*(1+(FOREARM-1)*k)*(1-.42*inside)
    stray = {o.vertex_groups[g.group].name for v in o.data.vertices for g in v.groups if g.weight > 0}-known
    print('[human]', name, len(o.data.vertices), 'verts', len(o.data.polygons), 'faces', 'z %.3f..%.3f' % (
        min(v.co.z for v in o.data.vertices), max(v.co.z for v in o.data.vertices)), 'unknown bones', sorted(stray), flush=True)
    o.name = name; o.data.name = name; o.modifiers.clear(); o.data.materials.clear()
    keep.append(o)
for s in 'lr': print('[human] joints', s, [tuple(round(c, 3) for c in joints[n+s][0]) for n in ('upperarm_', 'lowerarm_', 'hand_')], flush=True)
bpy.data.libraries.write(str(WORK/(f'human-{PERSON}.blend' if PERSON else 'human.blend')), set(keep))
if not PERSON: (WORK/'skin-source.txt').write_text(Path(image.filepath).suffix)
