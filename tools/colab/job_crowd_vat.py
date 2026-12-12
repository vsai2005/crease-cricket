# Graphics V3 step 7 crowd (runs ON the Colab VM): the seated spectator of job_crowd.py, now with a vertex animation
# texture (VAT) baked in Blender: a looping seated idle (breathing, sway, head turns) and a looping cheer (arms up and
# waving, torso bouncing). Needs /content/game/public/assets/fielder.glb (uploaded by the caller).
#
# Outputs (/content/out):
#   crowd.glb           seated base pose, ~140 triangles, vertex colours as before (A = 0: shirt / cap, tinted per
#                       spectator), TEXCOORD_0.x = (VAT vertex index + 0.5) / VAT width (the glTF exporter splits and
#                       reorders vertices, so the game looks rows up by this, not by vertex order)
#   crowd_vat.bin       little-endian float16, [frame][vertex][x, y, z, 0], glTF/three.js coordinates (Y up, metres,
#                       origin at the seat), the same frame of reference as crowd.glb's positions
#   crowd_vat.json      { vertices, idleFrames, cheerFrames, fps }
#   crowd_preview.png   Cycles preview of a few spectators (idle frame 0 and cheer frame 4)
import json, os, struct, subprocess
BL = '/content/blender-5.3.0-linux-x64/blender'
os.makedirs('/content/out', exist_ok=True)

# Blender cannot decode KHR_texture_basisu: import a geometry-only copy (materials keep their names; no textures).
src = '/content/game/public/assets/fielder.glb'
raw = open(src, 'rb').read()
jlen = struct.unpack_from('<I', raw, 12)[0]
doc = json.loads(raw[20:20 + jlen])
for k in ('extensionsRequired', 'extensionsUsed'):
    if k in doc: doc[k] = [e for e in doc[k] if e != 'KHR_texture_basisu']
for k in ('textures', 'images', 'samplers'): doc.pop(k, None)
for m in doc.get('materials', []):
    pbr = m.get('pbrMetallicRoughness', {})
    for t in ('baseColorTexture', 'metallicRoughnessTexture'): pbr.pop(t, None)
    for t in ('normalTexture', 'occlusionTexture', 'emissiveTexture'): m.pop(t, None)
j = json.dumps(doc).encode(); j += b' ' * (-len(j) % 4)
rest = raw[20 + jlen:]
body = struct.pack('<II', len(j), 0x4E4F534A) + j + rest
open('/content/fielder_geo.glb', 'wb').write(struct.pack('<III', 0x46546C67, 2, 12 + len(body)) + body)

script = r'''
import bpy, json, math, struct
from mathutils import Vector, Matrix, Quaternion
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='/content/fielder_geo.glb')
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
skin, dark, shoes = (0.72, 0.53, 0.42), (0.12, 0.13, 0.16), (0.2, 0.2, 0.22)
def colour_of(mat):
    n = (mat.name if mat else '').lower()
    if 'teamkit' in n or 'kitwhite' in n or 'cap' in n: return (1, 1, 1, 0)   # tinted per spectator
    if 'trouser' in n: return (*dark, 1)
    if 'shoe' in n: return (*shoes, 1)
    if 'hair' in n: return (0.09, 0.07, 0.06, 1)
    if 'eye' in n or 'brow' in n or 'lash' in n: return (0.1, 0.08, 0.07, 1)
    return (*skin, 1)
# Join the body parts (keeping vertex groups and the armature modifier), colour per corner, decimate in the bind pose.
for o in meshes:
    attr = o.data.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    for poly in o.data.polygons:
        c = colour_of(o.data.materials[poly.material_index] if o.data.materials else None)
        for li in poly.loop_indices: attr.data[li].color = c
bpy.ops.object.select_all(action='DESELECT')
for o in list(meshes):
    if 'eyelash' in o.name or 'eyebrow' in o.name or 'high-poly' in o.name:
        bpy.data.objects.remove(o, do_unlink=True); continue
    o.select_set(True)
keep = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.context.view_layer.objects.active = keep[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.data.materials.clear()
tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
dec = body.modifiers.new('dec', 'DECIMATE'); dec.ratio = max(0.005, 140 / tris)
while body.modifiers[0].name != 'dec': bpy.ops.object.modifier_move_up(modifier='dec')
bpy.ops.object.modifier_apply(modifier='dec')
if not any(m.type == 'ARMATURE' for m in body.modifiers):
    m = body.modifiers.new('arm', 'ARMATURE'); m.object = arm
N = len(body.data.vertices)
print('crowd tris', sum(len(p.vertices) - 2 for p in body.data.polygons), 'verts', N, flush=True)
# VAT index per vertex in a UV map (one value per corner = its vertex).
uv = body.data.uv_layers.new(name='VAT')
for loop in body.data.loops: uv.data[loop.index].uv = ((loop.vertex_index + 0.5) / N, 0.5)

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
def reset():
    for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
    bpy.context.view_layer.update()
def seated(torso=(0, 0.08, 1), head=(0, 0.08, 1), arms=None, bounce=0.0):
    """Blender: front = -Y, up = +Z. Same seated pose as job_crowd.py, plus torso / head / arm targets."""
    reset()
    root = arm.pose.bones.get('pelvis') or arm.pose.bones.get('root')
    for name in ('spine_01', 'spine_02', 'spine_03'): aim(name, torso)
    for name in ('neck_01', 'Head', 'head'): aim(name, head)
    for _ in range(2):
        for s in 'lr':
            aim(f'thigh_{s}', (0, -1, 0))
            aim(f'calf_{s}', (0, -0.05, -1))
            if arms is None:
                aim(f'upperarm_{s}', (0.1 if s == 'l' else -0.1, -0.25, -1))
                aim(f'lowerarm_{s}', (-0.3 if s == 'l' else 0.3, -1, -0.1))
            else:
                up, fore = arms(s)
                aim(f'upperarm_{s}', up); aim(f'lowerarm_{s}', fore)
    bpy.context.view_layer.update()
    return bounce

FPS, IDLE, CHEER = 12, 36, 12   # idle loop 3 s, cheer loop 1 s
def pose_idle(t):   # t in [0, 1)
    a = 2 * math.pi * t
    sway, nod, turn = 0.05 * math.sin(a), 0.03 * math.sin(2 * a), 0.35 * math.sin(a + 0.8)
    seated(torso=(sway, 0.08 + 0.02 * math.sin(2 * a), 1), head=(turn, 0.08 + nod, 1))
    return 0.0
def pose_cheer(t):
    a = 2 * math.pi * t
    wave = 0.35 * math.sin(a)
    def arms(s):
        side = 1 if s == 'l' else -1
        return (side * (0.35 + 0.1 * math.sin(a)), -0.1, 1), (side * (0.15 + wave * side), -0.05, 1)
    seated(torso=(0, -0.02, 1), head=(0, -0.15, 1), arms=arms)
    return 0.06 * max(0.0, math.sin(a))   # bounce off the seat (m)

def positions(bounce):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = body.evaluated_get(dg); me = ev.to_mesh()
    assert len(me.vertices) == N, (len(me.vertices), N)
    mw = body.matrix_world
    out = [mw @ v.co + Vector((0, 0, bounce)) for v in me.vertices]
    ev.to_mesh_clear()
    return out
frames = [positions(pose_idle(i / IDLE)) for i in range(IDLE)] + [positions(pose_cheer(i / CHEER)) for i in range(CHEER)]
# Origin at the seat, from the seated base pose (job_crowd.py rule: the 30th percentile height of the base pose).
base = positions(seated())
zs = sorted(p.z for p in base); seat = zs[int(len(zs) * 0.30)]
with open('/content/out/crowd_vat.bin', 'wb') as f:
    for fr in frames:
        for p in fr:   # Blender (x, y, z) -> glTF (x, z, -y)
            f.write(struct.pack('<4e', p.x, p.z - seat, -p.y, 0.0))
json.dump({'vertices': N, 'idleFrames': IDLE, 'cheerFrames': CHEER, 'fps': FPS}, open('/content/out/crowd_vat.json', 'w'))
# Base mesh = seated pose, armature applied (same topology and vertex order as the VAT rows).
bpy.ops.object.mode_set(mode='OBJECT')
bpy.context.view_layer.objects.active = body
for m in list(body.modifiers):
    if m.type == 'ARMATURE': bpy.ops.object.modifier_apply(modifier=m.name)
body.parent = None
bpy.data.objects.remove(arm, do_unlink=True)
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for v in body.data.vertices: v.co.z -= seat
body.name = 'Spectator'
body.data.color_attributes.active_color = body.data.color_attributes['Col']
bpy.ops.export_scene.gltf(filepath='/content/out/crowd.glb', export_format='GLB', use_selection=False,
    export_materials='NONE', export_vertex_color='ACTIVE', export_animations=False, export_skins=False, export_texcoords=True)
# Preview: base pose with a tint.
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
open('/content/crowd_vat_build.py', 'w').write(script)
r = subprocess.run(f'{BL} -b --python /content/crowd_vat_build.py', shell=True, capture_output=True, text=True)
print(r.stdout[-3000:], r.stderr[-2000:], flush=True)
for f in ('crowd.glb', 'crowd_vat.bin', 'crowd_vat.json'):
    if r.returncode or not os.path.exists('/content/out/' + f): raise SystemExit('crowd VAT build failed: ' + f)
open('/content/out/files.txt', 'w').write('crowd.glb\ncrowd_vat.bin\ncrowd_vat.json\ncrowd_preview.png\n')
