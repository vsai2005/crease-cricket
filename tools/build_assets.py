"""Original cricket kit. Run with Blender --background --python tools/build_assets.py.
No external add-ons. All mesh parts use metres. Originals are retained in assets/originals.
The shared articulated rig is a provisional procedural athlete, not captured animation.
"""
import bpy, math, pathlib, json, hashlib
from mathutils import Vector
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'public/assets'; OUT.mkdir(parents=True,exist_ok=True)
def clear():
 bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
def mat(name,hexcolor,metal=0,rough=.7):
 m=bpy.data.materials.new(name); m.diffuse_color=(*[int(hexcolor[i:i+2],16)/255 for i in (0,2,4)],1)
 m.use_nodes=True; p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=m.diffuse_color; p.inputs['Metallic'].default_value=metal; p.inputs['Roughness'].default_value=rough
 return m
def box(name,loc,scale,m):
 # Direct mesh construction avoids repeated scene-wide operator updates.
 sx,sy,sz=[v/2 for v in scale]
 verts=[(-sx,-sy,-sz),(-sx,-sy,sz),(-sx,sy,-sz),(-sx,sy,sz),(sx,-sy,-sz),(sx,-sy,sz),(sx,sy,-sz),(sx,sy,sz)]
 faces=[(0,4,6,2),(1,3,7,5),(0,1,5,4),(2,6,7,3),(0,2,3,1),(4,5,7,6)]
 mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces);mesh.materials.append(m)
 o=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(o);o.location=loc;return o
def ball(name,loc,scale,m):
 bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=10,location=loc); o=bpy.context.object; o.name=name; o.scale=scale; o.data.materials.append(m)
 for p in o.data.polygons:p.use_smooth=True
 return o
def export(name):
 print('Exporting '+name,flush=True)
 bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'assets/originals'/f'{name}.blend'))
 bpy.ops.export_scene.gltf(filepath=str(OUT/f'{name}.glb'),export_format='GLB',export_yup=True,export_animations=True)
clear(); navy=mat('Deep navy','0B1426'); blue=mat('Royal blue','1649B8'); white=mat('Ice white','F4F7FA'); gold=mat('Gold','FFCA65'); orange=mat('Orange','FF7A18'); concrete=mat('Concrete','283342'); grass=mat('Grass','285a42'); soil=mat('Pitch clay','b6a07b')
box('Field',(0,0,-.16),(118,118,.3),grass)
box('Pitch',(0,0,.015),(3.05,20.12,.035),soil)
for y in [-8.84,8.84]:
 box('Popping crease',(0,y,.04),(3.6,.05,.02),white)
 for x in [-1.32,1.32]:box('Return crease',(x,y+(.7 if y>0 else -.7),.04),(.045,2,.02),white)
for i in range(48):
 a=i*math.tau/48; x=math.sin(a); y=math.cos(a)
 for row in range(4):
  r=53+row*2.7; o=box('Stand tier',(x*r,y*r,1+row*1.35),(6.7,3.1,1.5),navy if row%2 else concrete); o.rotation_euler[2]=-a
  for seat in range(5):
   off=(seat-2)*1.16; o=box('Seat',(x*r+math.cos(a)*off,y*r-math.sin(a)*off,2+row*1.35),(.8,.65,.55),blue if (i+seat)%4 else orange);o.rotation_euler[2]=-a
 # top canopy
 o=box('Canopy',(x*63,y*63,8.3),(8,8,.28),white);o.rotation_euler[2]=-a
for a in [math.pi/4,3*math.pi/4,5*math.pi/4,7*math.pi/4]:
 x,y=math.sin(a)*49,math.cos(a)*49;box('Floodlight tower',(x,y,11),(.55,.55,22),concrete);o=box('Floodlight panel',(x,y,22),(5,1,2.6),white);o.rotation_euler[2]=-a
box('Scoreboard',(0,-54,9),(15,1,7),navy)
export('stadium')
clear(); skin=mat('Fictional athlete skin','aa7256'); blue=mat('Royal blue jersey','1649B8'); navy=mat('Helmet navy','0B1426'); white=mat('Protective equipment','F4F7FA'); gold=mat('Bat willow','d4b27a'); orange=mat('Kit accent','FF7A18'); black=mat('Face guard','182129',.5)
# Articulated glTF node rig. Each limb uses a stable pivot and can be animated in Three.js.
def pivot(name,loc,parent=None):
 o=bpy.data.objects.new(name,None);bpy.context.collection.objects.link(o);o.location=loc;o.parent=parent;return o
rig=pivot('AthleteRig',(0,0,0));hips=pivot('Hips',(0,0,.88),rig);torso=pivot('Torso',(0,0,.18),hips)
def part(o,parent):o.parent=parent;return o
part(ball('Jersey',(0,0,.17),(.25,.15,.31),blue),torso)
part(box('Jersey stripe',(0,-.145,.2),(.45,.015,.065),orange),torso)
head=pivot('Head',(0,0,.59),torso);part(ball('Face',(0,0,0),(.115,.11,.145),skin),head);part(ball('Helmet',(0,.015,.075),(.142,.14,.12),navy),head)
part(box('Helmet brim',(0,-.13,.045),(.3,.14,.025),navy),head)
for z in [-.025,-.075]:part(box('Face grille',(0,-.115,z),(.24,.018,.012),black),head)
for side,s in [('Left',-1),('Right',1)]:
 arm=pivot(side+'Arm',(s*.26,0,.37),torso);part(ball('Sleeve',(0,0,-.09),(.095,.105,.16),blue),arm);part(ball('Forearm',(0,0,-.31),(.065,.067,.18),skin),arm);part(ball('Glove',(0,0,-.49),(.08,.08,.09),white),arm)
 leg=pivot(side+'Leg',(s*.13,0,-.02),hips);part(ball('Trousers',(0,0,-.24),(.11,.12,.3),blue),leg);part(ball('Pad',(0,-.09,-.47),(.105,.075,.23),white),leg);part(box('Shoe',(0,-.055,-.8),(.18,.32,.11),white),leg)
bat=pivot('Bat',(.29,-.07,-.1),torso);part(box('Bat blade',(0,0,-.34),(.105,.055,.56),gold),bat);part(box('Bat grip',(0,0,.02),(.035,.035,.2),orange),bat)
# A bone skeleton retained for future retargeting. The runtime uses named rigid nodes at this gate.
bpy.ops.object.armature_add();arm=bpy.context.object;arm.name='SharedHumanoidSkeleton';arm.hide_render=True
export('athlete')
clear();white=mat('Stumps','F4F7FA');wood=mat('Willow','d4b27a');red=mat('Leather','b22c36')
for x in [-.114,0,.114]:box('Stump',(x,0,.355),(.035,.035,.71),white)
for x in [-.057,.057]:box('Bail',(x,0,.724),(.114,.025,.025),wood)
ball('Cricket ball',(.5,0,.036),(.036,.036,.036),red)
export('equipment')
records=[]
for path in OUT.glob('*.glb'):
 records.append({'asset_id':path.stem,'category':path.stem,'source_url':'tools/build_assets.py','author':'CREASE project','license':'Original project procedural work','attribution':'Original procedural cricket kit','format':'GLB','acquired':'2026-12-02','modifications':'Generated from blueprint dimensions and palette','path':str(path.relative_to(ROOT)).replace('\\','/'),'bytes':path.stat().st_size,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'status':'exported; visual QA pending'})
(ROOT/'assets/manifest.json').write_text(json.dumps(records,indent=2))
