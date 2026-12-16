"""CPU Cycles master proofs, before KTX encoding."""
import math
from pathlib import Path
import bpy
from mathutils import Vector

def render(role, resolution=600, samples=6):
    out=Path('/content/out/proofs')
    out.mkdir(exist_ok=True)
    scene=bpy.context.scene
    prop=role in ('bat','ball','white')
    ground=role=='ground'
    for o in scene.objects:
        if o.type=='ARMATURE':
            o.data.pose_position='REST'
        if prop and o.type=='MESH':
            o.hide_render=o.name!=('Bat' if role=='bat' else 'Ball')
            if not o.hide_render:
                o.location=(0,0,0)
        if ground:
            o.hide_render=o.name not in ('Pitch','PitchShoulders','Outfield','Boundary')
    if role in ('ball','white'):
        tree=bpy.data.materials['Equipment_BallLeather'].node_tree
        base=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED').inputs['Base Color']
        src=base.links[0].from_socket
        tint=tree.nodes.new('ShaderNodeMixRGB')
        tint.blend_type='MULTIPLY'
        tint.inputs[0].default_value=1
        tint.inputs[2].default_value=(.48,.012,.021,1) if role=='ball' else (1,1,1,1)
        tree.links.new(src,tint.inputs[1])
        tree.links.new(tint.outputs[0],base)
    scene.render.engine='CYCLES'
    scene.cycles.samples=samples
    scene.cycles.max_bounces=3
    scene.cycles.use_denoising=True
    scene.world=bpy.data.worlds.new('Softbox')
    scene.world.use_nodes=True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value=(.41,.48,.59,1)
    def add(data):
        obj=bpy.data.objects.new(data.name,data)
        scene.collection.objects.link(obj)
        return obj
    for angle,power in [((.85,-.55,-.5),3.9),((-.95,.3,.25),2.1)]:
        sun=add(bpy.data.lights.new('Key','SUN'))
        sun.data.energy=power
        sun.data.angle=.32
        sun.rotation_euler=angle
    cam=add(bpy.data.cameras.new('Studio'))
    scene.camera=cam
    cam.data.type='ORTHO'
    cam.data.clip_start=.001
    cam.data.clip_end=600
    scene.render.resolution_x=scene.render.resolution_y=resolution
    scene.render.image_settings.file_format='PNG'
    def shot(label,center,span,angle=0,elev=.08):
        a=math.radians(angle)
        offset=Vector((math.sin(a),-math.cos(a),elev))*max(2,span)
        cam.location=Vector(center)+offset
        cam.rotation_euler=(-offset).to_track_quat('-Z','Y').to_euler()
        cam.data.ortho_scale=span
        scene.render.filepath=str(out/f'{role}-{label}.png')
        bpy.ops.render.render(write_still=True)
    z,span=((- .297,1.04) if role=='bat' else (0,.085) if prop else (0,153) if ground else (.91,2.04))
    for name,a in [('front',0),('side',90),('three-quarter',42),('back',180)]:
        shot(name,(0,0,z),span,a,.78 if ground else .12 if prop and role!='bat' else .02)
    if role=='bat':
        shot('grain',(0,0,-.55),.159,12)
        shot('grip',(0,0,.075),.136,40)
    elif prop:
        shot('seam',(0,-.034,0),.031,0,.16)
    elif ground:
        shot('crease',(0,8.4,0),4,25,1.3)
        shot('rope',(64,0,0),6,55,.8)
    else:
        shot('face',(0,0,1.661),.36,24)
        shot('hands',(.79,.04,1.44),.32,12,1.1)
        shot('pads' if role in ('batter','fielder') else 'boots',(0,0,.343),.74,28)
