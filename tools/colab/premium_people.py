"""The crowd as pictures: spectators built with MakeHuman (MPFB, CC0 system assets), each rendered sitting and cheering.

Run by job_people.py as several processes: CREASE_PEOPLE=first,step renders people first, first+step, ... below COUNT into
/content/premium/people/<n>-<pose>.png.
Nobody here is a likeness: bodies, faces, clothes and colours are drawn from a seeded random generator.
"""
import importlib
import math
import os
import random
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path[:0] = ['/content/game/tools/cricket', '/content/game', str(Path(__file__).parent)]
import human_batter as H

COUNT = 32
WIDE, HIGH, LOW = 1.0, 1.75, -.40                     # metres in a picture, and its lower edge below the seat
WORK = Path('/content/premium/people'); WORK.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

first, step = map(int, os.environ['CREASE_PEOPLE'].split(','))
module = os.environ.get('CREASE_MPFB_MODULE', 'bl_ext.blender_org.mpfb')
bpy.ops.preferences.addon_enable(module=module)
service = importlib.import_module(module+'.services.humanservice').HumanService
targets = importlib.import_module(module+'.services.targetservice').TargetService
MEN = ['male_casualsuit%02d' % n for n in (1, 2, 3, 4, 5, 6)]+['male_elegantsuit01', 'male_worksuit01']
WOMEN = ['male_casualsuit%02d' % n for n in (1, 2, 3, 5, 6)]           # shirts and jeans; a skirt does not survive sitting down
SHOES = ['shoes%02d' % n for n in range(1, 7)]
HAIR = {1: ['short01', 'short02', 'short03', 'short04', 'short02', 'afro01'], 0: ['bob01', 'bob02', 'braid01', 'long01', 'ponytail01']}

scene.render.engine = 'CYCLES'
scene.cycles.samples = 24; scene.cycles.use_denoising = True; scene.cycles.max_bounces = 4
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = 256, 448
scene.view_settings.view_transform = 'Standard'
world = bpy.data.worlds.new('Sky'); scene.world = world; world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (.86, .93, 1, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = .62
key = bpy.data.objects.new('Key', bpy.data.lights.new('Key', 'SUN')); scene.collection.objects.link(key)
key.data.energy = 1.5; key.data.angle = .6                      # soft: the game adds each stand's own sun
key.rotation_euler = Vector((-.25, .62, -1)).to_track_quat('-Z', 'Y').to_euler()
camera = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera')); scene.collection.objects.link(camera); scene.camera = camera
camera.data.type = 'ORTHO'; camera.data.ortho_scale = HIGH; camera.data.sensor_fit = 'VERTICAL'
camera.location = (0, -6, LOW+HIGH/2); camera.rotation_euler = (math.pi/2, 0, 0)

def aim(arm, name, way):
    """Point a bone, parents first, like the spectator in job_crowd.py."""
    pb = arm.pose.bones.get(name)
    if pb is None: return
    bpy.context.view_layer.update()
    turn = (pb.tail-pb.head).normalized().rotation_difference(Vector(way).normalized()).to_matrix().to_4x4()
    pb.matrix = Matrix.Translation(pb.head) @ turn @ Matrix.Translation(-pb.head) @ pb.matrix
    bpy.context.view_layer.update()

def pose(arm, rng, cheer):
    for pb in arm.pose.bones: pb.matrix_basis = Matrix()
    lean, sway = rng.uniform(-.14, .16), rng.uniform(-.06, .06)
    if cheer: lean = .02
    for name in ('spine_01', 'spine_02', 'spine_03'): aim(arm, name, (sway, -lean, 1))
    aim(arm, 'neck_01', (sway, -.12, 1)); aim(arm, 'head', (sway*1.4, -.02+.06*rng.random(), 1))
    knees = rng.uniform(.04, .20)
    style = rng.choice(('lap', 'lap', 'knees', 'clap', 'folded', 'point')) if not cheer else rng.choice(('up', 'up', 'wide', 'fist'))
    for s, k in (('l', 1), ('r', -1)):
        aim(arm, 'thigh_'+s, (k*knees, -1, .02)); aim(arm, 'calf_'+s, (k*.02, -.04, -1)); aim(arm, 'foot_'+s, (k*.15, -1, -.35))
        upper, lower = {
            'lap': ((k*.16, -.30, -1), (-k*.42, -1, -.18)), 'knees': ((k*.20, -.62, -1), (k*.02, -1, -.50)),
            'clap': ((k*.22, -.55, -.9), (-k*.72, -.8, .55)), 'folded': ((k*.20, -.45, -1), (-k*1.2, -.5, .12)),
            'point': ((k*.30, -.5, -.8), (-k*.2, -.8, .7)) if k > 0 else ((k*.16, -.30, -1), (-k*.42, -1, -.18)),
            'up': ((k*.42, -.18, 1), (k*.10, -.12, 1)), 'wide': ((k*.95, -.2, .62), (k*.12, -.15, 1)),
            'fist': ((k*.35, -.2, 1), (k*.02, -.15, 1)) if k > 0 else ((k*.35, -.5, -.8), (-k*.2, -.9, .75)),
        }[style]
        jitter = lambda v: tuple(c+rng.uniform(-.09, .09) for c in v)
        aim(arm, 'upperarm_'+s, jitter(upper)); way = jitter(lower); aim(arm, 'lowerarm_'+s, way); aim(arm, 'hand_'+s, way)

def plain(o):
    """Paint out chest prints (the pack's T-shirts carry the MakeHuman sign): no logos in the stands."""
    mesh = o.data; uv = mesh.uv_layers.active.data
    tall = max(v.co.z for v in mesh.vertices); low = min(v.co.z for v in mesh.vertices)
    front = [p for p in mesh.polygons if .62 < (p.center.z-low)/(tall-low) < .92 and abs(p.center.x) < .13*(tall-low) and p.normal.y < -.35]
    for m in mesh.materials:
        for node in [n for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'norm' not in n.image.name.lower()]:
            img = node.image; w, h = img.size
            px = np.empty(w*h*4, np.float32); img.pixels.foreach_get(px); px = px.reshape(h, w, 4)
            chest = np.zeros((h, w), bool)
            for p in front:
                a = np.array([uv[l].uv for l in p.loop_indices]) % 1
                (x0, y0), (x1, y1) = (a.min(0)*(w, h)).astype(int), (a.max(0)*(w, h)).astype(int)+1
                if x1-x0 < w*.2 and y1-y0 < h*.2: chest[y0:y1, x0:x1] = True
            if not chest.any(): continue
            cloth = np.median(px[chest][:, :3], 0); spread = np.abs(px[..., :3]-cloth).max(-1)
            share = float((spread[chest] > .10).mean())
            print('[people] chest', o.name, 'cloth', cloth.round(2).tolist(), 'print', round(share, 3), flush=True)
            if share < .40:                                            # more than that is a pattern or an open jacket
                px[..., :3][chest & (spread > .05)] = cloth
                img.pixels.foreach_set(px.ravel()); img.update()

def recolour(mat, rng):
    """Shift a garment's hue and strength, so that twelve outfits become thirty-two."""
    tree = mat.node_tree
    for node in [n for n in tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'norm' not in n.image.name.lower()]:
        hsv = tree.nodes.new('ShaderNodeHueSaturation')
        hsv.inputs['Hue'].default_value = rng.choice((.5, .5, .5+rng.uniform(-.08, .08), rng.random()))
        hsv.inputs['Saturation'].default_value = rng.uniform(.7, 1.35); hsv.inputs['Value'].default_value = rng.uniform(.8, 1.7)
        for link in list(node.outputs['Color'].links):
            tree.links.new(hsv.outputs['Color'], link.to_socket)
        tree.links.new(node.outputs['Color'], hsv.inputs['Color'])

for n in range(first, COUNT, step):
    rng = random.Random(1000+n)
    for o in list(bpy.data.objects):
        if o not in (key, camera): bpy.data.objects.remove(o, do_unlink=True)
    male = n % 8 not in (2, 5, 7)
    race, tone = rng.choice((('caucasian', None), ('south', (.74, .60, .50)), ('south', (.62, .48, .39)), ('south', (.82, .68, .58)), ('asian', None), ('african', None)))
    age = rng.choice(('young', 'young', 'young', 'middleage', 'old'))
    mix = {k: .06 for k in ('asian', 'caucasian', 'african')}
    if race == 'south': mix = dict(asian=.28, caucasian=.52, african=.20)
    else: mix[race] = .88
    skin = f"{age}_{'caucasian' if race == 'south' else race}_{'male' if male else 'female'}"
    info = service._create_default_human_info_dict()
    info['phenotype'] = {**targets.get_default_macro_info_dict(), 'gender': float(male), 'age': {'young': .5, 'middleage': .72, 'old': .9}[age],
                         'muscle': rng.uniform(.4, .7), 'weight': rng.uniform(.4, .75), 'proportions': rng.uniform(.4, .8), 'race': mix}
    outfit = (MEN if male else WOMEN)[(n//2) % (len(MEN) if male else len(WOMEN))]
    clothes = [f'{outfit}/{outfit}.mhclo']+(['fedora01/fedora01.mhclo'] if n % 9 == 3 else [])+[(lambda q: f'{q}/{q}.mhclo')(rng.choice(SHOES))]
    hair = rng.choice(HAIR[int(male)])
    info.update(name='Fan', rig='game_engine', skin_mhmat=f'{skin}/{skin}.mhmat', skin_material_type='GAMEENGINE', eyes_material_type='GAMEENGINE',
                clothes_material_type='GAMEENGINE', hair_material_type='GAMEENGINE', eyes='high-poly/high-poly.mhclo', eyebrows='eyebrow001/eyebrow001.mhclo',
                eyelashes='eyelashes01/eyelashes01.mhclo', clothes=clothes, hair=f'{hair}/{hair}.mhclo')
    settings = service.get_default_deserialization_settings(); settings['subdiv_levels'] = 0
    body = service.deserialize_from_dict(info, settings)
    arm = next(o for o in scene.objects if o.type == 'ARMATURE')
    for o in scene.objects:
        if o.type == 'MESH' and 'suit' in o.name.lower():
            plain(o)
            for m in o.data.materials: recolour(m, rng)
    if tone:                                                           # browner than the pack's lightest skin
        for m in body.data.materials:
            for node in [q for q in m.node_tree.nodes if q.type == 'TEX_IMAGE']:
                mul = m.node_tree.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1
                mul.inputs['B'].default_value = (*tone, 1)
                for link in list(node.outputs['Color'].links): m.node_tree.links.new(mul.outputs['Result'], link.to_socket)
                m.node_tree.links.new(node.outputs['Color'], mul.inputs['A'])
    for mood in ('sit', 'cheer'):
        pose(arm, rng, mood == 'cheer')
        arm.location = (0, 0, 0); bpy.context.view_layer.update()
        hip = arm.matrix_world @ arm.pose.bones['thigh_l'].head; other = arm.matrix_world @ arm.pose.bones['thigh_r'].head
        mid = (hip+other)/2
        arm.location = (-mid.x, -mid.y, .095-mid.z)              # sitting on z = 0
        scene.render.filepath = str(WORK/f'{n:02d}-{mood}.png'); bpy.ops.render.render(write_still=True)
    print('[people]', n, skin, outfit, hair, flush=True)
