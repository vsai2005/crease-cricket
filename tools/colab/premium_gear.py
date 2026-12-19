"""Shared Blender helpers for the premium players: skinned surfaces, glove fingers, skin atlas and contact shade.

Design coordinates are metres in glTF axes: X to the player's left, Y up, Z forward. Import after the factory reset.
"""
import bpy
import bmesh
import json
import math
from pathlib import Path
from math import sin, cos, pi
from mathutils import Vector, kdtree, noise
import numpy as np

work=Path('/content/premium')
J=json.loads((work/'joints.json').read_text())
def world(p):
    return Vector((p[0],-p[2],p[1]))
def local(p):
    return (p.x,p.z,-p.y)
def skin(o,v):
    return {J.index(o.vertex_groups[g.group].name):g.weight for g in v.groups
            if o.vertex_groups[g.group].name in J and g.weight>0}
def nearest(o):
    kd=kdtree.KDTree(len(o.data.vertices))
    source=[]
    for v in o.data.vertices:
        kd.insert(v.co,v.index)
        source.append(skin(o,v))
    kd.balance()
    def transfer(p):
        blend={}
        for _,i,d in kd.find_n(world(p),5):
            for j,w in source[i].items():
                blend[j]=blend.get(j,0)+w/(.000015+d*d)
        return blend
    return transfer
authored={}
def save(node, mesh, name, weights, tint=None):
    # Preserve UV splits and corner normals. Joint indices follow the original skin order.
    mesh.calc_loop_triangles()
    uv=mesh.uv_layers.active
    prim=dict(material=name,pos=[],normal=[],uv=[],joints=[],weights=[],indices=[],tint=[])
    ids={}
    for tri in mesh.loop_triangles:
        for loop in tri.loops:
            v=mesh.vertices[mesh.loops[loop].vertex_index]
            n=mesh.corner_normals[loop].vector
            st=tuple(uv.data[loop].uv) if uv else (0.,0.)
            key=(v.index,st,tuple(n))
            if key not in ids:
                ids[key]=len(ids)
                prim['pos'].extend(local(v.co))
                prim['normal'].extend(local(n))
                prim['uv'].extend((st[0],1-st[1]))
                if tint is not None: prim['tint'].extend(round(255*min(1.,max(0.,float(c)))) for c in tint[v.index])
                w=weights[v.index]
                if isinstance(w,str): w={J.index(w):1}
                top=sorted(w.items(),key=lambda k:-k[1])[:4]
                total=sum(v for _,v in top)
                assert total>0,(node,v.index)
                top += [(0,0)]*(4-len(top))
                prim['joints'].extend(k for k,_ in top)
                prim['weights'].extend(v/total for _,v in top)
            prim['indices'].append(ids[key])
    authored.setdefault(node,[]).append(prim)
    print(node,name,len(prim['indices'])//3,flush=True)

def ramp(a,b,x):
    t=min(1.,max(0.,(x-a)/(b-a)))
    return t*t*(3-2*t)
def eased(mesh, weights, n=5):
    """Average skin weights along edges so the folds bend as one cloth."""
    near=[[] for _ in mesh.vertices]
    for e in mesh.edges:
        a,b=e.vertices
        near[a].append(b); near[b].append(a)
    norm=lambda w:{k:v/sum(w.values()) for k,v in w.items()}
    weights=[norm(w) for w in weights]
    for _ in range(n):
        out=[]
        for i,w in enumerate(weights):
            mix=dict(w)
            for j in near[i]:
                for k,v in weights[j].items(): mix[k]=mix.get(k,0)+v/len(near[i])
            out.append(norm(mix))
        weights=out
    return weights
class Surface:
    def __init__(self):
        self.points=[]; self.faces=[]; self.uv=[]; self.weights=[]; self.tint=[]; self.pen=(1,1,1)
    def patch(self, u, v, xyz, weight, rect=(0,0,1,1), wrap=False, flip=False):
        start=len(self.points)
        stride=u if wrap else u+1
        for j in range(v+1):
            for i in range(stride):
                q=xyz(i/u,j/v)
                self.points.append(world(q))
                self.weights.append(weight(q) if callable(weight) else weight)
                self.tint.append(self.pen(q,i/u,j/v) if callable(self.pen) else self.pen)
        x,y,w,h=rect
        for j in range(v):
            for i in range(u):
                a=start+j*stride+i
                b=start+j*stride+(i+1)%stride
                face=[a,b,b+stride,a+stride]
                tex=[(x+w*(i+di)/u,y+h*(j+dj)/v) for di,dj in [(0,0),(1,0),(1,1),(0,1)]]
                self.faces.append(face[::-1] if flip else face)
                self.uv.extend(tex[::-1] if flip else tex)
    def mesh(self,label):
        m=bpy.data.meshes.new(label)
        m.from_pydata(self.points,[],self.faces)
        m.update()
        for face in m.polygons: face.use_smooth=True
        uv=m.uv_layers.new()
        for i,q in enumerate(self.uv): uv.data[i].uv=q
        return m

def link(name,mesh):
    ob=bpy.data.objects.new(name,mesh)
    bpy.context.scene.collection.objects.link(ob)
    return ob
def active(o):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=o
    o.select_set(True)
def lerp(rows,t):
    k=min(len(rows)-2,int(t*(len(rows)-1)))
    f=t*(len(rows)-1)-k
    return [x*(1-f)+y*f for x,y in zip(rows[k],rows[k+1])]
def tube(surface,points,radius,weights,n=6):
    p=[Vector(q) for q in points]
    def path(u,v):
        i=round(v*(len(p)-1))
        t=(p[min(i+1,len(p)-1)]-p[max(0,i-1)]).normalized()
        axis=Vector((0,0,1)) if abs(t.z)<.92 else Vector((0,1,0))
        r=t.cross(axis).normalized()
        return p[i]+radius*(r*cos(2*pi*u)+t.cross(r)*sin(2*pi*u))
    surface.patch(n,len(p)-1,path,weights,wrap=True)
def orb(surface,center,r,bind,n=12,k=6,power=1,turn=0):
    def rounded(t): return math.copysign(abs(t)**power,t)
    c,s=cos(turn),sin(turn)
    def pos(u,v):
        a,b=u*2*pi,(v-.5)*pi
        x,y,z=r[0]*rounded(sin(a)*cos(b)),r[1]*rounded(sin(b)),r[2]*rounded(cos(a)*cos(b))
        return Vector(center)+Vector((x*c-y*s,x*s+y*c,z))
    surface.patch(n,k,pos,bind,wrap=True)
# Finger joints of the rest pose (left hand): where the padded fingers of the gloves must bend.
KNUCKLES={'index':((.8150,1.4422,-.0070),(.8473,1.4409,-.0074),(.8748,1.4399,-.0079),(.8987,1.4390,-.0082)),
          'middle':((.8131,1.4446,-.0322),(.8502,1.4432,-.0331),(.8799,1.4421,-.0337),(.9101,1.4409,-.0344)),
          'ring':((.8071,1.4445,-.0594),(.8427,1.4432,-.0592),(.8707,1.4421,-.0590),(.8994,1.4410,-.0589)),
          'pinky':((.7964,1.4433,-.0814),(.8276,1.4421,-.0824),(.8547,1.4410,-.0833),(.8760,1.4402,-.0840)),
          'thumb':((.7323,1.4221,-.0066),(.7631,1.4031,.0083),(.7907,1.3860,.0216),(.8176,1.3694,.0346))}
def sausage(surface,joints,bones,half,back,front,sign,n=10):
    """One padded glove finger: a single skin with a full roll on every bone and a soft crease at every joint."""
    k=len(bones)
    rows=[-.14,.02]+[j+f for j in range(k) for f in (.10,.34,.66,.90)]+[k+.10,k+.26,k+.34]
    here=[0.]
    def at(u,v):
        t=here[0]=rows[round(v*(len(rows)-1))]
        i=max(0,min(k-1,int(t))); a,b=joints[i],joints[i+1]; c=a+(b-a)*(t-i)
        way=(joints[min(k,i+1)]-joints[max(0,i-1)] if t-i<.5 else joints[min(k,i+2)]-joints[i]).normalized()
        side=way.cross(Vector((0,1,0))).normalized(); up=side.cross(way)
        roll=abs(sin(pi*max(0,min(k,t))))**.55 if .05<t<k-.3 else 1
        end={rows[0]:.45,rows[1]:.85,rows[-3]:.93,rows[-2]:.62,rows[-1]:.06}.get(t,1)
        a=2*pi*u; x=math.copysign(abs(cos(a))**.8,cos(a)); y=math.copysign(abs(sin(a))**.8,sin(a))
        p=c+side*(half*(.88+.12*roll)*end*x)+up*((back*(.70+.30*roll) if y>0 else front)*end*y)
        return (p.x*sign,p.y,p.z)
    def bend(q):
        t=here[0]; j=round(t)
        if not 0<j<k or bones[j-1]==bones[j]: return {J.index(bones[max(0,min(k-1,int(t)))]):1}
        w=ramp(j-.30,j+.30,t)
        return {J.index(bones[j-1]):1-w,J.index(bones[j]):w}
    surface.patch(n,len(rows)-1,at,bend,wrap=True,flip=sign>0)
def cloud(q,size): return .5+.5*noise.fractal(Vector(q)/size,1.,2.,3)

def cutout(o,wanted=None):
    mesh=o.data.copy()
    tag=mesh.attributes.new('source','INT','POINT')
    for i in range(len(mesh.vertices)): tag.data[i].value=i
    if wanted:
        bm=bmesh.new(); bm.from_mesh(mesh)
        bmesh.ops.delete(bm,geom=[f for f in bm.faces if not wanted(f)],context='FACES')
        bm.to_mesh(mesh); bm.free()
    for f in mesh.polygons: f.use_smooth=True
    mesh.update()
    bind=[skin(o,o.data.vertices[d.value]) for d in mesh.attributes['source'].data]
    return mesh,bind
def repack(mesh,source,size,tag=''):
    """Crop the head and arm islands of the whole-body map onto their own atlas; add pores as a tangent normal map."""
    scene=bpy.context.scene
    ob=link('Face bake',mesh)
    old=mesh.uv_layers.active.name
    new=mesh.uv_layers.new(name='Head'); mesh.uv_layers.active=new
    for p in mesh.polygons:                  # the face gets twice the arms' texel density
        k=1. if mesh.vertices[p.vertices[0]].co.z>1.5 or abs(mesh.vertices[p.vertices[0]].co.x)<.2 else .5
        for l in p.loop_indices: new.data[l].uv=mesh.uv_layers[old].data[l].uv*k
    active(ob)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin=.004,rotate=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    mat=bpy.data.materials.new('Copy'); mat.use_nodes=True; t=mat.node_tree; t.nodes.clear(); n,l=t.nodes.new,t.links.new
    src,to=n('ShaderNodeTexImage'),n('ShaderNodeTexImage')
    at=n('ShaderNodeUVMap'); at.uv_map=old
    glow,out=n('ShaderNodeEmission'),n('ShaderNodeOutputMaterial')
    l(at.outputs[0],src.inputs[0]); l(src.outputs[0],glow.inputs[0])
    place=n('ShaderNodeTexCoord'); pores=n('ShaderNodeTexNoise'); pores.inputs['Scale'].default_value=620; pores.inputs['Detail'].default_value=3
    lumps=n('ShaderNodeTexNoise'); lumps.inputs['Scale'].default_value=90
    for q in (pores,lumps): l(place.outputs['Object'],q.inputs['Vector'])
    grey=n('ShaderNodeRGBToBW'); l(src.outputs[0],grey.inputs[0])
    def maths(op,a,b):
        m=n('ShaderNodeMath'); m.operation=op
        for socket,q in zip(m.inputs,(a,b)):
            if isinstance(q,(int,float)): socket.default_value=q
            else: l(q,socket)
        return m.outputs[0]
    relief=maths('ADD',maths('ADD',maths('MULTIPLY',pores.outputs[0],.22),maths('MULTIPLY',lumps.outputs[0],.25)),maths('MULTIPLY',grey.outputs[0],1.6))
    bump=n('ShaderNodeBump'); bump.inputs['Distance'].default_value=.0016; bump.inputs['Strength'].default_value=1; l(relief,bump.inputs['Height'])
    bsdf=n('ShaderNodeBsdfDiffuse'); l(bump.outputs[0],bsdf.inputs['Normal'])
    mesh.materials.clear(); mesh.materials.append(mat)
    for f in mesh.polygons: f.material_index=0
    for o in scene.objects: o.hide_render=o is not ob
    scene.render.engine='CYCLES'; scene.cycles.samples=4
    bake=scene.render.bake; bake.use_selected_to_active=False; bake.use_cage=False; bake.margin=10; bake.target='IMAGE_TEXTURES'
    src.image=bpy.data.images.load(str(work/source)); src.image.colorspace_settings.name='Non-Color'
    for name,edge,kind,shader in (('skin-colour',size,'EMIT',glow),('skin-normal',size//2,'NORMAL',bsdf)):
        l(shader.outputs[0],out.inputs[0])
        to.image=bpy.data.images.new(tag+name+'-game',edge,edge,alpha=False); to.image.colorspace_settings.name='Non-Color'
        t.nodes.active=to
        bpy.ops.object.bake(type=kind)
        to.image.filepath_raw=str(work/(tag+name+'-game.png')); to.image.file_format='PNG'; to.image.save()
    return ob
def contact_shade(gear,others):
    """Bake ambient occlusion into the vertex colours of every (node, material, object, weights, paint), then save it."""
    scene=bpy.context.scene
    scene.world=scene.world or bpy.data.worlds.new('World')
    scene.world.light_settings.distance=.09
    plain=bpy.data.materials.new('Plain'); plain.use_nodes=True
    solid=[ob for _,_,ob,_,_ in gear]
    for o in scene.objects: o.hide_render=o not in (*solid,*others)
    scene.render.engine='CYCLES'; scene.cycles.samples=24; scene.render.bake.target='VERTEX_COLORS'
    for node,mat,ob,weights,tint in gear:
        ob.data.materials.clear(); ob.data.materials.append(plain)
        for f in ob.data.polygons: f.material_index=0
        shade=ob.data.color_attributes.new('Shade','FLOAT_COLOR','POINT'); ob.data.color_attributes.active_color=shade
        active(ob); bpy.ops.object.bake(type='AO')
        got=np.empty(len(ob.data.vertices)*4,np.float32); ob.data.color_attributes['Shade'].data.foreach_get('color',got)
        ao=got.reshape(-1,4)[:,0]
        # Average along edges: single vertices that start inside a neighbouring part would be black.
        near=[[] for _ in ao]
        for e in ob.data.edges: near[e.vertices[0]].append(e.vertices[1]); near[e.vertices[1]].append(e.vertices[0])
        soft=np.array([.5*ao[i]+.5*(np.mean(ao[n]) if n else ao[i]) for i,n in enumerate(near)])
        flesh=mat.endswith('_Skin')
        low=.45 if flesh or mat=='Batter.high-poly' else .46 if mat.endswith('_Gloves') else .28      # the glove's rolls touch, so half their shade is enough
        k=low+(1-low)*np.clip(soft/.92,0,1)**(.9 if flesh else 1.15)
        print('[shade]',mat,round(float(ao.mean()),3),flush=True)
        warm=np.stack([k**.94,k,k**1.04],1)                         # shade on cream cloth and skin stays warm
        save(node,ob.data,mat,weights,np.array(tint)*warm)
