# Graphics V2 crowd (runs ON the Colab VM): a seated spectator from the MakeHuman fielder built by human_players.
# Pose seated (bones aimed in armature space), apply, join, decimate to ~140 triangles, bake vertex colours:
# RGB = skin / trousers / shoes / hair colour, A = 0 on the shirt + cap (tinted per instance in the game), 1 elsewhere.
# Export public/assets/crowd.glb (no materials, pelvis at the origin, facing +Z in glTF) + a small Cycles preview.
import subprocess, os
BL = '/content/blender-5.3.0-linux-x64/blender'
os.makedirs('/content/out', exist_ok=True)
script = r'''
import bpy, bmesh
from mathutils import Vector, Matrix
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='/content/game/public/assets/fielder.glb')
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
for pb in arm.pose.bones: pb.rotation_mode = 'QUATERNION'
def aim(name, target):
    pb = arm.pose.bones.get(name)
    if pb is None: return
    bpy.context.view_layer.update()
    cur = (pb.tail - pb.head).normalized()
    q = cur.rotation_difference(Vector(target).normalized())
    h = pb.head.copy()
    pb.matrix = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ pb.matrix
    bpy.context.view_layer.update()
# Blender: front = -Y, up = +Z. Upright torso first (the first pose was a crouch: the spine bent forward), then
# thighs forward, shins down, upper arms down, forearms on the lap; twice so children see their parents' final pose.
for name in ('spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'head'):
    aim(name, (0, 0.08, 1))
for _ in range(2):
  for s in 'lr':
    aim(f'thigh_{s}', (0, -1, 0))
    aim(f'calf_{s}', (0, -0.05, -1))
    aim(f'upperarm_{s}', (0.1 if s == 'l' else -0.1, -0.25, -1))
    aim(f'lowerarm_{s}', (-0.3 if s == 'l' else 0.3, -1, -0.1))
bpy.ops.object.mode_set(mode='OBJECT')
skin, dark, shoes = (0.72, 0.53, 0.42), (0.12, 0.13, 0.16), (0.2, 0.2, 0.22)
def colour_of(mat):
    n = (mat.name if mat else '').lower()
    if 'teamkit' in n or 'kitwhite' in n or 'cap' in n: return (1, 1, 1, 0)   # tinted per spectator
    if 'trouser' in n: return (*dark, 1)
    if 'shoe' in n: return (*shoes, 1)
    if 'eye' in n or 'brow' in n or 'lash' in n: return (0.1, 0.08, 0.07, 1)
    return (*skin, 1)
for o in meshes:
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        if m.type == 'ARMATURE': bpy.ops.object.modifier_apply(modifier=m.name)
    o.parent = None
    attr = o.data.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    for poly in o.data.polygons:
        c = colour_of(o.data.materials[poly.material_index] if o.data.materials else None)
        for li in poly.loop_indices: attr.data[li].color = c
bpy.data.objects.remove(arm, do_unlink=True)
bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    if 'eyelash' in o.name or 'eyebrow' in o.name or 'high-poly' in o.name:
        bpy.data.objects.remove(o, do_unlink=True); continue
    o.select_set(True)
keep = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.context.view_layer.objects.active = keep[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
mod = body.modifiers.new('dec', 'DECIMATE'); mod.ratio = max(0.005, 140 / tris)  # 140 tris: 2400 spectators ~ 336k triangles (budget)
bpy.ops.object.modifier_apply(modifier='dec')
body.data.materials.clear()
# Origin at the seat: pelvis bottom ~ the lowest thigh point.
zs = [v.co.z for v in body.data.vertices]; ys = [v.co.y for v in body.data.vertices]
seat = sorted(zs)[int(len(zs) * 0.30)]
for v in body.data.vertices: v.co.z -= seat
body.name = 'Spectator'
body.data.color_attributes.active_color = body.data.color_attributes['Col']
print('crowd tris', sum(len(p.vertices) - 2 for p in body.data.polygons))
bpy.ops.export_scene.gltf(filepath='/content/out/crowd.glb', export_format='GLB', use_selection=False,
    export_materials='NONE', export_vertex_color='ACTIVE', export_animations=False, export_skins=False)
# Preview: a few spectators with tints.
mat = bpy.data.materials.new('p'); mat.use_nodes = True
nt = mat.node_tree; ca = nt.nodes.new('ShaderNodeVertexColor'); ca.layer_name = 'Col'
mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.inputs['A'].default_value = (0.1, 0.35, 0.8, 1)
nt.links.new(ca.outputs['Alpha'], mix.inputs['Factor']); nt.links.new(ca.outputs['Color'], mix.inputs['B'])
nt.links.new(mix.outputs['Result'], nt.nodes['Principled BSDF'].inputs['Base Color'])
body.data.materials.append(mat)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 16; sc.render.resolution_x = 500; sc.render.resolution_y = 500
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.2
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam
cam.location = (1.2, -2.6, 0.9); cam.rotation_euler = (Vector((0, 0, 0.3)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
sc.render.filepath = '/content/out/crowd_preview.png'; bpy.ops.render.render(write_still=True)
'''
open('/content/crowd_build.py', 'w').write(script)
r = subprocess.run(f'{BL} -b --python /content/crowd_build.py', shell=True, capture_output=True, text=True)
print(r.stdout[-2500:], r.stderr[-1500:], flush=True)
if r.returncode or not os.path.exists('/content/out/crowd.glb'): raise SystemExit('crowd build failed')
open('/content/out/files.txt', 'w').write('crowd.glb\ncrowd_preview.png\n')
