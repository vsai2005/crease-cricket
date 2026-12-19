"""Blender authoring in metres. Coordinates in the design functions are glTF X, Y up, Z forward."""
import bpy
import json
import math
import os
from pathlib import Path
from math import sin, cos, pi, exp
from mathutils import Vector, kdtree
import numpy as np

work = Path('/content/premium')
os.chdir(work)
J = json.loads(Path('joints.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(work/'decoded.glb'), import_pack_images=False)
scene = bpy.context.scene
meshes = [o for o in scene.objects if o.type == 'MESH']
print('import', [(o.name,len(o.data.vertices)) for o in meshes],flush=True)
def obj(name):
    return next(o for o in meshes if any(m and m.name == name for m in o.data.materials))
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
shirt_weights=nearest(obj('Batter_KitWhite'))
for ob in meshes:
    ob.hide_render=True
authored={}
def save(node, mesh, name, weights, color=None):
    # Preserve UV splits and corner normals. Joint indices follow the original skin order.
    mesh.calc_loop_triangles()
    uv=mesh.uv_layers.active
    prim=dict(material=name,pos=[],normal=[],uv=[],joints=[],weights=[],indices=[],color=color)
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

class Surface:
    def __init__(self):
        self.points=[]; self.faces=[]; self.uv=[]; self.weights=[]
    def patch(self, u, v, xyz, weight, rect=(0,0,1,1), wrap=False, flip=False):
        start=len(self.points)
        stride=u if wrap else u+1
        for j in range(v+1):
            for i in range(stride):
                q=xyz(i/u,j/v)
                self.points.append(world(q))
                self.weights.append(weight(q) if callable(weight) else weight)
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
    def export(self,node,mat,color=None):
        save(node,self.mesh(mat),mat,self.weights,color)

def link(name,mesh):
    ob=bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(ob)
    return ob
def active(o):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=o
    o.select_set(True)
def lerp(rows,t):
    k=min(len(rows)-2,int(t*(len(rows)-1)))
    f=t*(len(rows)-1)-k
    return [x*(1-f)+y*f for x,y in zip(rows[k],rows[k+1])]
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
from premium_kit import cached
tr=obj('Batter_Trousers')
trouser_weights=nearest(tr)
import bmesh
pants=tr.data.copy()
bm=bmesh.new(); bm.from_mesh(pants)
bmesh.ops.delete(bm,geom=[f for f in bm.faces if tr.data.materials[f.material_index].name!='Batter_Trousers'],context='FACES')
bm.to_mesh(pants); bm.free()
QUICK=os.environ.get('CREASE_QUICK')=='1'
shirt,legs,report=cached(lambda:link('Trousers',pants),1024 if QUICK else 1536,QUICK)
bpy.context.view_layer.update()
Path('bake.json').write_text(json.dumps(report,indent=2))
shirt_bind=[shirt_weights(local(v.co)) for v in shirt.data.vertices]
save('Batter.male_casualsuit01',shirt.data,'Batter_KitWhite',eased(shirt.data,shirt_bind))
save('Batter.male_casualsuit01',legs.data,'Batter_Trousers',eased(legs.data,[trouser_weights(local(v.co)) for v in legs.data.vertices],2))
# Raised welt, folded collar, contrasting woven facing and narrow seam tape.
trim,ivory,ink,metal,lining=Surface(),Surface(),Surface(),Surface(),Surface()
def tube(surface,points,radius,weights,n=6):
    p=[Vector(q) for q in points]
    def path(u,v):
        i=round(v*(len(p)-1))
        t=(p[min(i+1,len(p)-1)]-p[max(0,i-1)]).normalized()
        axis=Vector((0,0,1)) if abs(t.z)<.92 else Vector((0,1,0))
        r=t.cross(axis).normalized()
        return p[i]+radius*(r*cos(2*pi*u)+t.cross(r)*sin(2*pi*u))
    surface.patch(n,len(p)-1,path,weights,wrap=True)
def orb(surface,center,r,bind,n=12,k=6,power=1):
    def rounded(t): return math.copysign(abs(t)**power,t)
    def pos(u,v):
        a,b=u*2*pi,(v-.5)*pi
        return Vector(center)+Vector((r[0]*rounded(sin(a)*cos(b)),r[1]*rounded(sin(b)),r[2]*rounded(cos(a)*cos(b))))
    surface.patch(n,k,pos,bind,wrap=True)
def collar(u,v):
    a=.17+(2*pi-.34)*u
    h=abs(u-.5)*2
    x,y,z=lerp([(.08,1.519,.077),(.082,1.558,.079),(.087,1.566,.084),(.102,1.549,.094),(.123,1.51,.103)],v)
    return (x*sin(a),y-.04*h**6-.032*v*h**12,z*cos(a)-.023+.023*h**5)
def raised(u,v):
    # The piping sits on the outside only, so it does not show along the underside.
    p,du,dv=Vector(collar(u,v)),Vector(collar(u+.01,v))-Vector(collar(u-.01,v)),Vector(collar(u,v+.02))-Vector(collar(u,v-.02))
    n=du.cross(dv).normalized()
    return p+n*(.0018 if n.dot(Vector((p.x,.04,p.z+.02)))>0 else -.0018)
ivory.patch(40,6,collar,shirt_weights)
for v in (.89,.975):
    tube(ink if v==.89 else ivory,[raised(i/40,v) if v==.89 else collar(i/40,v) for i in range(41)],.002 if v==.89 else .0027,shirt_weights,5)
# Collar facing and neck stop the distant grass showing through when the chin turns.
orb(lining,(0,1.523,-.025),(.069,.081,.066),'neck_01',18,8)
for y in (1.345,1.395,1.445):
    hit,spot,normal,_=shirt.ray_cast(world((0,y,.5)),world((0,0,-1)))
    if hit: orb(trim,Vector(local(spot))+Vector((0,0,.0012)),(.0058,.0058,.0022),shirt_weights,10,4)
# The waistband closes over the tucked hem.
def waist(a,y):
    # Distance from the middle of the waist to the trouser cloth.
    way=Vector((sin(a),0,cos(a)))
    hit,spot,_,_=legs.ray_cast(world(Vector((0,y,-.0195))+way*.4),world(-way))
    return Vector((spot.x,-spot.y+.0195)).length if hit else None
rings=[]
for v in range(4):
    ring=[waist(2*pi*(i/44-.5),.984+.012*v) for i in range(44)]
    ring=[r or (rings[-1][i] if rings else Vector((.1765*sin(2*pi*(i/44-.5)),.1165*cos(2*pi*(i/44-.5)))).length) for i,r in enumerate(ring)]
    rings.append([max(sum(ring[(i+k)%44] for k in range(-2,3))/5,ring[i])+.0022 for i in range(44)])
def band(u,v):
    a,r=2*pi*(u-.5),rings[round(v*3)][round(u*44)%44]
    return (r*sin(a),.984+.036*v,-.0195+r*cos(a))
belt=Surface()
belt.patch(44,3,band,trouser_weights,wrap=True)
for v in (0,1): tube(belt,[band(i/44,v) for i in range(45)],.0022,trouser_weights,5)
belt.export('BatterTailoring','Batter_Collar',[.79,.766,.71,1])
trim.export('BatterTailoring','Batter_Seam',[.62,.595,.53,1])
ivory.export('BatterTailoring','Batter_Collar',[.79,.766,.71,1])
lining.export('BatterTailoring','Batter_Neck',[.26,.118,.065,1])
rolls=Surface()
# Rebuild the pads in two separately skinned groups to retain the game's bilateral fit.
for side,sign in (('l',1),('r',-1)):
    x0=.114*sign
    shin='calf_'+side
    knee={J.index('calf_'+side):.88,J.index('thigh_'+side):.12}  # the top flap is part of the shin guard
    guard=Surface()
    def rolled(u,v):
        a=(u-.5)*3.64
        y,w,r,z=lerp([(.074,.092,.096,-.029),(.106,.098,.108,-.026),
                       (.28,.1,.105,-.01),(.418,.106,.106,.006),(.45,.107,.104,.008)],v)
        wave=.0042*cos(2*pi*u*11)
        return (x0+w*sin(a),y+.019*(1-cos(a))*(1-v),z+(r+wave)*cos(a))
    guard.patch(66,8,rolled,shin)
    for i in (0,1):
        tube(guard,[rolled(i,j/8) for j in range(9)],.0055,shin)
    for j in (0,1):
        tube(guard,[rolled(i/24,j) for i in range(25)],.006,shin)
    # Three sculpted knee rolls, segmented thigh shield, tabs, wrap-around webbing.
    for i in range(3):
        y=.461+.032*i
        orb(guard,(x0,y,.077),(.103,.016,.043),shin,16,6,.58)
        tube(guard,[(x0+.1*sin(a),y+.014,.08+.039*cos(a)) for a in np.linspace(-1.48,1.48,11)],.0026,shin,5)
    for j in range(-2,3):
        orb(guard,(x0+j*.034,.605,.074-.006*j*j),(.0176,.097-.006*j*j,.029),knee,8,6,.59)
    for y,bone in ((.17,shin),(.315,shin),(.462,shin)):
        def strap(u,v):
            a=pi*(u+.5)
            return (x0+.094*sin(a),y+.033*(v-.5),-.02+.1*cos(a))
        ink.patch(18,2,strap,bone)
        orb(metal,(x0+sign*.094,y,-.041),(.006,.022,.024),bone,8,4,.52)
        for v in (.09,.91):
            tube(guard,[strap(i/12,v) for i in range(13)],.0017,bone,4)
    guard.export('BatterPad_'+side,'Batter_Pads')
    # Finger padding follows the original knuckle chain. Back-of-hand quilting and an elastic wrist.
    hand='hand_'+side
    for i,(finger,z,length) in enumerate([('index',-.007,.103),('middle',-.032,.116),('ring',-.058,.104),('pinky',-.082,.085)]):
        for j in range(3):
            bone=finger+'_0'+str(j+1)+'_'+side
            orb(ink,(sign*(.793+length*(j+.5)/3),1.447,z),(.016,.006,.013),bone,8,4,.64)
    for i in range(5):
        orb(ink,(sign*(.72+.016*i),1.452,-.042),(.008,.008,.045),hand,8,4,.55)
    # Retain the underlying five-finger glove and add individual rounded leather bolsters.
    for i,(finger,z,length) in enumerate([('index',-.007,.103),('middle',-.032,.116),('ring',-.058,.104),('pinky',-.082,.085)]):
        for j in range(3):
            bone=finger+'_0'+str(j+1)+'_'+side
            orb(rolls,(sign*(.793+length*(j+.5)/3),1.452,z),(length/6-.0015,.012,.012),bone,8,4,.63)
    for j in range(4):
        orb(rolls,(sign*(.722+.017*j),1.457,-.043),(.009,.014,.045),hand,8,4,.62)
    orb(rolls,(sign*.755,1.409,.03),(.041,.022,.021),'thumb_01_'+side,10,5,.76)
    orb(rolls,(sign*.69,1.441,-.045),(.027,.046,.048),hand,12,6,.64)
    orb(ink,(sign*.685,1.441,-.045),(.008,.0475,.05),hand,12,6,.7)
    # Moulded outsole, lacing, heel counter and contrasting stitched side panel.
    foot='foot_'+side
    toe='ball_'+side
    orb(ink,(x0,.02,.007),(.054,.015,.142),foot,18,5,.58)
    for i in range(5):
        z=.016+i*.015
        y=.126-.013*i
        tube(rolls,[(x0+sign*(j-1)*.031,y-.012*abs(j-1),z+.007*(j%2)) for j in range(3)],.003,foot)
    for direction in (-1,1):
        tube(ink,[(x0+direction*.051,.048+.033*sin(pi*j/7),-.088+.019*j) for j in range(8)],.004,foot,5)
    for dx in (-.033,.033):
        for z in (-.088,.05,.105):
            orb(metal,(x0+dx,.008,z),(.007,.008,.007),toe if z>.07 else foot,6,4,.75)
rolls.export('BatterGloveRolls','Batter_Gloves')
# Lacquered shell, rolled peak, ear protectors, grille and rivets.
helmet,grille=Surface(),Surface()
head='Head'
def crown(u,v):
    a=2*pi*u
    t=(.5*pi+.23-.43*max(0,cos(a))**2)*(1-.997*v)
    return (.108*sin(a)*sin(t),1.639+.14*cos(t),-.001+.125*cos(a)*sin(t))
helmet.patch(36,10,crown,head,wrap=True)
tube(helmet,[crown(i/36,0) for i in range(37)],.0045,head)
def peak(u,v):
    a=1.21*(2*u-1)
    reach=v*max(0.,cos(a*1.298))**.6          # the brim runs out to nothing at the temples
    return ((.1+.016*reach)*sin(a),1.673+.008*cos(a)-.011*reach,.105*cos(a)+.082*reach)
helmet.patch(20,4,peak,head,flip=True)
tube(ink,[peak(i/20,1) for i in range(21)],.0032,head)
for sign in (-1,1):
    orb(helmet,(sign*.094,1.603,.001),(.014,.059,.049),head,14,7,.74)
    orb(ink,(sign*.106,1.608,0),(.004,.031,.027),head,14,6)
    for j in (-1,0,1):
        orb(metal,(sign*.111,1.606+.012*j,.002),(.002,.0028,.009),head,8,4)
    for z in (.017,.043):
        tube(grille,[(sign*.103,1.627,z),(sign*.097,1.588,z+.028),(sign*.088,1.524,z+.056)],.003,head)
    orb(metal,(sign*.108,1.629,.039),(.004,.006,.006),head,8,5)
for j in range(4):
    tube(grille,[(.097*sin(a),1.524+j*.027+.008*(1-cos(a)),.082+.075*cos(a)) for a in np.linspace(-1.51,1.51,21)],.00265,head)
for a in (-1.2,-.65,.65,1.2):
    tube(grille,[(.097*sin(a),1.523+j*.044,.082+.075*cos(a)) for j in range(3)],.00235,head)
helmet.export('BatterHelmet','Batter_Helmet')
grille.export('BatterHelmet','Batter_HelmetGrille')
metal.export('BatterTailoring','Batter_Fittings',[.46,.48,.54,1])
ink.export('BatterTailoring','Batter_PadStraps')

# MakeHuman head (CC0, the batter shipped before graphics-v2 step 2) and the bowler's CC0 Quaternius hair.
def extra(path):
    before=set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(work/path),import_pack_images=False)
    return [o for o in scene.objects if o not in before and o.type=='MESH']
def part(objects,name,keep=None):
    """Faces of one material (optionally filtered) as a mesh with its skin weights."""
    o=next(o for o in objects if any(m and m.name.split('.0')[0]==name or m and m.name==name for m in o.data.materials))
    index=[i for i,m in enumerate(o.data.materials) if m.name.split('.0')[0]==name or m.name==name]
    mesh=o.data.copy()
    tag=mesh.attributes.new('source','INT','POINT')
    for i in range(len(mesh.vertices)): tag.data[i].value=i
    bm=bmesh.new(); bm.from_mesh(mesh)
    bmesh.ops.delete(bm,geom=[f for f in bm.faces if f.material_index not in index or (keep and not keep(f.calc_center_median()))],context='FACES')
    bm.to_mesh(mesh); bm.free()
    for f in mesh.polygons: f.use_smooth=True
    mesh.update()
    bind=[skin(o,o.data.vertices[d.value]) for d in mesh.attributes['source'].data]
    return mesh,bind
people=extra('head.glb')
face,bind=part(people,'Batter_Skin',lambda c:c.z>1.475 and abs(c.x)<.1)
for v in face.vertices:
    a=max(0.,min(1.,(1.535-v.co.z)/.045))   # the cut neck narrows under the collar
    v.co.x*=1-.3*a; v.co.y+=a*(.023-v.co.y)*.3
# The lips part slightly: send the mouth lining (hidden behind another face) to the darkest skin texel.
from mathutils.bvhtree import BVHTree
tree=BVHTree.FromPolygons([v.co for v in face.vertices],[p.vertices[:] for p in face.polygons])
inner=[p for p in face.polygons if abs(p.center.x)<.032 and 1.545<p.center.z<1.59 and p.center.y<-.03
       and tree.ray_cast(p.center+Vector((0,-.0012,0)),Vector((0,-1,0)),.06)[0] is not None]
print('mouth lining',len(inner),flush=True)
skinmap=bpy.data.images.load(str(work/'skin-colour.png'))
w,h=skinmap.size
px=np.empty(w*h*4,dtype=np.float32); skinmap.pixels.foreach_get(px); px=px.reshape(h,w,4)
uv=face.uv_layers.active.data
at=min((tuple(uv[l].uv) for p in face.polygons for l in p.loop_indices),
       key=lambda q:px[min(h-1,int(q[1]*h)),min(w-1,int(q[0]*w)),:3].sum())
for p in inner:
    for k,l in enumerate(p.loop_indices): uv[l].uv=(at[0]+.0004*(k%2),at[1]+.0004*(k//2))
# The source head is hollow behind the parted lips. Close the gap with a small dark strip just inside them.
rows=[]
for i in range(41):
    z=1.55+.035*i/40
    spot=tree.ray_cast(Vector((0,-.5,z)),Vector((0,1,0)))[0]
    rows.append((spot.y if spot else 9.,z))
deep,gap=max(rows)
lips=min(y for y,z in rows if abs(z-gap)<.008)
print('mouth gap',round(gap,4),'depth',round(deep,4),'lips',round(lips,4),flush=True)
bm=bmesh.new(); bm.from_mesh(face)
layer=bm.loops.layers.uv.active
grid=[[bm.verts.new((x,lips+.008+14*x*x,gap+dz)) for x in np.linspace(-.026,.026,9)] for dz in (-.007,.007)]
for i in range(8):
    f=bm.faces.new((grid[0][i],grid[0][i+1],grid[1][i+1],grid[1][i])); f.smooth=True
    for k,l in enumerate(f.loops): l[layer].uv=(at[0]+.0004*(k%2),at[1]+.0004*(k//2))
bm.to_mesh(face); bm.free(); face.update()
bind+=[{J.index(head):1}]*18
# The face covers scattered islands of the whole-body maps. Repack them (no rotation, so tangent space holds) and
# copy each map through Cycles onto a head-only atlas.
def repack(mesh,maps,size):
    ob=link('Face bake',mesh)
    old=mesh.uv_layers.active.name
    new=mesh.uv_layers.new(name='Head'); mesh.uv_layers.active=new
    active(ob)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(margin=.004,rotate=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    mat=bpy.data.materials.new('Copy'); mat.use_nodes=True; t=mat.node_tree; t.nodes.clear()
    src,to=t.nodes.new('ShaderNodeTexImage'),t.nodes.new('ShaderNodeTexImage')
    at=t.nodes.new('ShaderNodeUVMap'); at.uv_map=old
    glow,out=t.nodes.new('ShaderNodeEmission'),t.nodes.new('ShaderNodeOutputMaterial')
    t.links.new(at.outputs[0],src.inputs[0]); t.links.new(src.outputs[0],glow.inputs[0]); t.links.new(glow.outputs[0],out.inputs[0])
    mesh.materials.clear(); mesh.materials.append(mat)
    for f in mesh.polygons: f.material_index=0
    for o in scene.objects: o.hide_render=o is not ob
    scene.render.engine='CYCLES'; scene.cycles.samples=4
    scene.render.bake.use_selected_to_active=False; scene.render.bake.use_cage=False; scene.render.bake.margin=10
    for name,edge in maps:
        src.image=bpy.data.images.load(str(work/(name+'.png'))); src.image.colorspace_settings.name='Non-Color'
        to.image=bpy.data.images.new(name+'-game',edge,edge,alpha=False); to.image.colorspace_settings.name='Non-Color'
        t.nodes.active=to
        bpy.ops.object.bake(type='EMIT')
        to.image.filepath_raw=str(work/(name+'-game.png')); to.image.file_format='PNG'; to.image.save()
    bpy.data.objects.remove(ob,do_unlink=True)
repack(face,[('skin-colour',1024),('skin-normal',512),('skin-rough',256)],1024)
save('UBC_Body',face,'Batter_Skin',bind)
for node,name in (('UBC_Brows','Batter.eyebrow001'),('UBC_Brows','Batter.eyelashes01'),('UBC_Eyes','Batter.high-poly')):
    mesh,bind=part(people,name)
    save(node,mesh,name,bind)
hair,bind=part(extra('hair.glb'),'Bowler_Hair')
for v in hair.vertices:
    # Flattened by the helmet: stay inside the shell.
    x,y,z=local(v.co)
    q=Vector((x/.103,(y-1.639)/.133,z/.119))
    if y>1.645 and q.length>1: v.co=world((x/q.length,1.639+(y-1.639)/q.length,z/q.length))
    x,y,z=local(v.co)
    if z>.03: v.co=world((x,y-.010*min(1,(z-.03)/.05),z))     # a lower hairline
hair.update()
save('BatterTailoring',hair,'Batter_Hair',bind)
Path('authored.json').write_text(json.dumps(authored,separators=(',',':')))
