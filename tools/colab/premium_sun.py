"""Where the day sun falls in the stadium (Blender, run by job_stadium_sun.py).

The premium light moved the sun, so the sun half of the baked stadium light is made again on the maps it already has:
sun.png (visibility on the shell's light map), seat-sun.bin (old and new visibility per seat) and stadium_seats_light.bin
(sun and open sky per seat, for the crowd). Ambient shade does not depend on the sun and is kept.
"""
import json
import math
import random
import struct
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

OLD, NEW = (-22, 38, -25), (30, 33, 15)                # three.js axes; NEW is SUN_POSITION.day, stadiumLighting.ts
UNBAKED = {'Pitch', 'PitchShoulders', 'Outfield', 'Seats'}
SIZE = 4096
blender = lambda x, y, z: Vector((x, -z, y))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='stadium-plain.glb')
scene = bpy.context.scene
meshes = [o for o in scene.objects if o.type == 'MESH']
base = lambda o: o.name.split('.')[0]

points, faces = [], []
for o in meshes:
    if base(o) == 'Seats': continue
    start = len(points)
    points += [o.matrix_world @ v.co for v in o.data.vertices]
    faces += [tuple(start+i for i in p.vertices) for p in o.data.polygons]
tree = BVHTree.FromPolygons(points, faces)
rng, sky = random.Random(5), []
while len(sky) < 24:                                   # cosine-weighted directions over the upper half
    a, r = rng.random()*2*math.pi, math.sqrt(rng.random())
    sky.append(Vector((r*math.cos(a), r*math.sin(a), math.sqrt(1-r*r))))
cones = [[(blender(*sun).normalized()+Vector([rng.gauss(0, .02) for _ in range(3)])).normalized() for _ in range(6)] for sun in (OLD, NEW)]
pairs, light = bytearray(), bytearray()
for x, y, z, _ in struct.iter_unpack('<4f', Path('/content/game/public/assets/stadium_seats.bin').read_bytes()):
    share = lambda eye, ways: round(255*sum(tree.ray_cast(eye+d*.3, d)[0] is None for d in ways)/len(ways))
    seat, head = blender(x, y+.15, z), blender(x, y+.60, z)
    pairs += bytes(share(seat, c) for c in cones)
    light += bytes((share(head, cones[1]), share(head, sky)))
Path('seat-sun.bin').write_bytes(pairs)
Path('/content/out/stadium_seats_light.bin').write_bytes(light)
mean = lambda data, k: round(sum(data[k::2])/255/(len(data)//2), 3)
print('[sun] seats', len(pairs)//2, 'sunlit before', mean(pairs, 0), 'after', mean(pairs, 1), 'sky', mean(light, 1), flush=True)

# Two bakes on white: the sun each texel receives, and how squarely it faces the sun. Their ratio is what is not in shadow.
def picture(name):
    image = bpy.data.images.new(name, SIZE, SIZE, alpha=False, float_buffer=True); image.colorspace_settings.name = 'Non-Color'
    return image
received, facing = picture('Received'), picture('Facing')
mat = bpy.data.materials.new('Sun'); mat.use_nodes = True; t = mat.node_tree; t.nodes.clear()
node = t.nodes.new
white, out, target = node('ShaderNodeBsdfDiffuse'), node('ShaderNodeOutputMaterial'), node('ShaderNodeTexImage')
geometry, dot, glow = node('ShaderNodeNewGeometry'), node('ShaderNodeVectorMath'), node('ShaderNodeEmission')
to_sun = blender(*NEW).normalized()
white.inputs['Color'].default_value = (1, 1, 1, 1)
dot.operation = 'DOT_PRODUCT'; dot.inputs[1].default_value = to_sun
t.links.new(geometry.outputs['Normal'], dot.inputs[0]); t.links.new(dot.outputs['Value'], glow.inputs['Strength'])
t.links.new(white.outputs[0], out.inputs[0]); t.nodes.active = target
shell = [o for o in meshes if base(o) not in UNBAKED]
wants_second = {m['name']: m.get('occlusionTexture', {}).get('texCoord', 0) for m in json.loads(Path('stadium-materials.json').read_text())}
for o in shell:
    mesh = o.data; layers = [l.name for l in mesh.uv_layers]
    new = mesh.uv_layers.new(name='Bake')
    read = {n: np.empty(2*len(mesh.loops), np.float32) for n in layers}
    for n, a in read.items(): mesh.uv_layers[n].data.foreach_get('uv', a)
    second = np.zeros(len(mesh.loops), bool)
    for p in mesh.polygons:
        if wants_second[mesh.materials[p.material_index].name.split('.')[0]]: second[p.loop_start:p.loop_start+p.loop_total] = True
    uv = read[layers[0]].copy()
    if second.any(): uv[np.repeat(second, 2)] = read[layers[1]][np.repeat(second, 2)]
    mesh.uv_layers['Bake'].data.foreach_set('uv', uv)
    mesh.uv_layers.active = mesh.uv_layers['Bake']; mesh.uv_layers['Bake'].active_render = True
    for i in range(len(mesh.materials)): mesh.materials[i] = mat
sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN')); scene.collection.objects.link(sun)
sun.data.energy = math.pi; sun.data.angle = math.radians(1.2); sun.rotation_euler = (-to_sun).to_track_quat('-Z', 'Y').to_euler()
scene.render.engine = 'CYCLES'; scene.cycles.samples = 8; scene.cycles.use_denoising = False
scene.render.bake.use_pass_direct = True
scene.render.bake.use_pass_indirect = scene.render.bake.use_pass_color = False
bpy.ops.object.select_all(action='DESELECT')
for o in shell: o.select_set(True)
bpy.context.view_layer.objects.active = shell[0]
def bake(kind, image):
    target.image = image
    bpy.ops.object.bake(type=kind, target='IMAGE_TEXTURES', margin=8, use_clear=True)
    px = np.empty(SIZE*SIZE*4, np.float32); image.pixels.foreach_get(px)
    return px[::4]
got = bake('DIFFUSE', received)
t.links.new(glow.outputs[0], out.inputs[0])
scene.cycles.samples = 1
cos = bake('EMIT', facing)
seen = np.where(cos > .04, np.clip(got/np.maximum(cos, .04), 0, 1), 0)
towards = cos > .04
print('[sun] shell towards the sun', round(float(towards.mean()), 3), 'of it lit', round(float((seen[towards] > .9).mean()), 3),
      'in shadow', round(float((seen[towards] < .1).mean()), 3), 'received max', round(float(got.max()), 3), flush=True)
image = picture('Seen'); px = np.ones(SIZE*SIZE*4, np.float32)
for k in range(3): px[k::4] = seen
image.pixels.foreach_set(px)
image.filepath_raw = str(Path('sun.png').resolve()); image.file_format = 'PNG'; image.save()
