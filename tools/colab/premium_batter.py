"""Blender authoring in metres. Coordinates in the design functions are glTF X, Y up, Z forward."""
import bpy
import json
import math
import os
from pathlib import Path
from math import sin, cos, pi, exp
from mathutils import Vector
import numpy as np

work = Path('/content/premium')
os.chdir(work)
bpy.ops.wm.read_factory_settings(use_empty=True)
from premium_gear import *
bpy.ops.import_scene.gltf(filepath=str(work/'decoded.glb'), import_pack_images=False)
scene = bpy.context.scene
meshes = [o for o in scene.objects if o.type == 'MESH']
print('import', [(o.name,len(o.data.vertices)) for o in meshes],flush=True)
def obj(name):
    return next(o for o in meshes if any(m and m.name == name for m in o.data.materials))
shirt_weights=nearest(obj('Batter_KitWhite'))
for ob in meshes:
    ob.hide_render=True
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
def sleeve(p):
    """A loose sleeve hangs from the upper arm. The old long sleeve also followed the forearm."""
    w=shirt_weights(p); reach=abs(p[0]); total=sum(w.values())
    k=ramp(.24,.33,reach)
    arm=J.index('upperarm_'+('l' if p[0]>0 else 'r'))
    w={j:v/total*(1-k) for j,v in w.items()}
    w[arm]=w.get(arm,0)+k
    return w
shirt_bind=eased(shirt.data,[sleeve(local(v.co)) for v in shirt.data.vertices],12)
save('Batter.male_casualsuit01',shirt.data,'Batter_KitWhite',shirt_bind)
save('Batter.male_casualsuit01',legs.data,'Batter_Trousers',eased(legs.data,[trouser_weights(local(v.co)) for v in legs.data.vertices],2))

# ---- Gear. Every part is a skinned surface with a colour per vertex; contact shade is baked into those colours below.
NAVY,SKY,WHITE,CREAM,FOAM,DARK=(.030,.052,.135),(.10,.27,.52),(.80,.79,.75),(.74,.71,.62),(.66,.64,.58),(.035,.037,.045)
gear=[]
def part_of(surface,node,mat):
    ob=link(node+' '+mat,surface.mesh(mat))
    gear.append((node,mat,ob,surface.weights,surface.tint))
    return ob
cloth,straps=Surface(),Surface()            # collar, waistband, buttons / webbing, buckles, rubber and trims
def collar(u,v):
    a=.17+(2*pi-.34)*u
    h=abs(u-.5)*2
    x,y,z=lerp([(.08,1.519,.077),(.082,1.558,.079),(.087,1.566,.084),(.104,1.546,.096),(.127,1.502,.107)],v)
    return (x*sin(a),y-.044*h**6-.036*v*h**12,z*cos(a)-.023+.023*h**5)
cloth.pen=(.78,.77,.725)
cloth.patch(36,6,collar,shirt_weights)
tube(cloth,[collar(i/36,.985) for i in range(37)],.0022,shirt_weights,4)
def raised(u,v):
    p,du,dv=Vector(collar(u,v)),Vector(collar(u+.01,v))-Vector(collar(u-.01,v)),Vector(collar(u,v+.02))-Vector(collar(u,v-.02))
    n=du.cross(dv).normalized()
    return p+n*(.0014 if n.dot(Vector((p.x,.04,p.z+.02)))>0 else -.0014)
cloth.pen=NAVY
tube(cloth,[raised(i/36,.9) for i in range(37)],.0016,shirt_weights,4)
# Collar facing and neck stop the distant grass showing through when the chin turns.
cloth.pen=(.30,.17,.11)
orb(cloth,(0,1.523,-.022),(.062,.081,.060),'neck_01',18,8)
cloth.pen=(.62,.60,.53)
for y in (1.345,1.395,1.445):
    hit,spot,normal,_=shirt.ray_cast(world((0,y,.5)),world((0,0,-1)))
    if hit: orb(cloth,Vector(local(spot))+Vector((0,0,.0012)),(.0058,.0058,.0022),shirt_weights,10,4)
# The waistband closes over the tucked hem.
def waist(a,y):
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
cloth.pen=(.76,.75,.705)
cloth.patch(44,3,band,trouser_weights,wrap=True)
for v in (0,1): tube(cloth,[band(i/44,v) for i in range(45)],.0022,trouser_weights,3)

# ---- Batting pads: seven upright canes, three knee rolls, a tall top flap, side wings and three wide straps.
RIBS,FACE=7,1.32                             # canes across the front, half angle of the caned face
BOTTOM,ROLL0,ROLL1,TOP=.070,.440,.548,.690
GIRTH=[(.060,.072,.104),(.11,.075,.090),(.20,.081,.085),(.30,.087,.089),(.40,.092,.095),(.47,.095,.100),(.55,.094,.099),(.63,.088,.090),(.72,.078,.078)]
def girth(y): return [float(np.interp(y,[r[0] for r in GIRTH],[r[k] for r in GIRTH])) for k in (1,2)]
def shell(x0,a,y,out=0.):
    """Point on the pad at angle a from the front (positive outwards) and height y, raised by `out`."""
    w,front=girth(y); mid=.004
    if abs(a)<pi/2:
        x,z=w*math.copysign(abs(sin(a))**.82,a),mid+(front-mid)*abs(cos(a))**.74
    else:
        b=abs(a)-pi/2
        x,z=math.copysign(w-.030*(1-cos(b)),a),mid-.085*sin(b)
    d=Vector((x/(w*w),0,(z-mid)/max(.03,front-mid)**2)).normalized()
    return Vector((x0+x,y,z))+d*out
rows=([BOTTOM+(ROLL0-BOTTOM)*t for t in (0,.02,.06,.15,.32,.55,.8,.94,1)]
     +[ROLL0+(ROLL1-ROLL0)*t for t in (.03,.10,1/6,.24,.31,1/3,.36,.43,.5,.57,.64,2/3,.69,.76,5/6,.90,.97,1)]+[ROLL1+(TOP-ROLL1)*t for t in (.06,.2,.45,.7,.86,.95,1)])
cols=[-1.98,-1.80,-1.52]+[FACE*(2*i/42-1) for i in range(43)]+[1.52,1.80,1.98]
for side,sign in (('l',1),('r',-1)):
    x0=.114*sign
    shin='calf_'+side
    def flap(q):
        # The top flap is part of the shin guard, but it leans back on the thigh as the knee bends.
        k=.42*ramp(.50,.68,q[1])
        return {J.index(shin):1-k,J.index('thigh_'+side):k} if k else {J.index(shin):1}
    guard=Surface()
    def height(a,y):
        # The top is a dome and each cane ends in its own round shoulder.
        if y<=ROLL1: return y
        t=(y-ROLL1)/(TOP-ROLL1)
        s=abs(sin(pi*RIBS*(a/FACE+1)/2)) if abs(a)<FACE else .5
        return ROLL1+t*(TOP-.085*(min(abs(a),1.9)/1.9)**2.2-.010*(1-s)-ROLL1)
    def pad(u,v):
        a,y=cols[round(u*(len(cols)-1))],rows[round(v*(len(rows)-1))]
        cane=abs(sin(pi*RIBS*(a/FACE+1)/2))**.55 if abs(a)<=FACE else .35
        edge=ramp(1.98,1.75,abs(a))
        if ROLL0<y<ROLL1:
            t=(y-ROLL0)/(ROLL1-ROLL0)
            out=.0155*abs(sin(pi*3*t))**.5*ramp(1.72,1.30,abs(a))+.003
        else:
            ends=ramp(0,.028,min(y-BOTTOM+.004,TOP-y+.004)) if y>ROLL1 or y<.2 else 1
            near=ramp(0,.012,abs(y-(ROLL0 if y<=ROLL0 else ROLL1)))
            out=.0135*cane*ends*(.35+.65*near)*(1 if y<ROLL0 else .9)
        return shell(x0,a,height(a,y),out*edge)
    def soil(q,u=0,v=0):
        # Rolled turf leaves dust low down and on the knee; red-ball scuffs stay faint.
        dust=.55*ramp(.26,.08,q[1])*cloud(q,.05)+.16*ramp(.10,.0,abs(q[1]-.50))*cloud((q[0],q[1]+3,q[2]),.035)+.10*cloud((q[0]+7,q[1],q[2]),.12)
        c=Vector(WHITE).lerp(Vector((.46,.38,.25)),min(.6,dust*.75))
        green=.30*ramp(.62,.80,cloud((q[0]-4,q[1]*.6,q[2]),.06))*ramp(.60,.30,q[1])
        return tuple(c.lerp(Vector((.30,.36,.16)),green))
    guard.pen=soil
    guard.patch(len(cols)-1,len(rows)-1,pad,flap)
    for i in (0,1):
        tube(guard,[pad(i,j/(len(rows)-1)) for j in range(0,len(rows),2)]+[pad(i,1)],.0048,flap,5)
    for j in (0,1):
        tube(guard,[pad(i/(len(cols)-1),j) for i in range(len(cols))],.0048,flap,4)
    # Padded lining, seen from behind between the wings.
    guard.pen=(.66,.64,.58)
    guard.patch(16,10,lambda u,v:shell(x0,-1.95+3.9*u,height(-1.95+3.9*u,BOTTOM+.004+(TOP-BOTTOM-.012)*v),-.006),flap,flip=True)
    part_of(guard,'BatterPad_'+side,'Batter_Pads')
    for y,bone,wide in ((.145,shin,.036),(.315,shin,.040),(.500,shin,.040)):
        # Webbing lies on the trouser cloth behind the leg and meets the wings at the sides.
        w,_=girth(y); axis=Vector((x0,y,-.012))
        around=[]
        for i in range(17):
            a=pi*(i/16-.5); way=Vector((sin(a),0,-cos(a))); far=0.
            for dy in (-.4*wide,0,.4*wide):
                reach=.3 if way.x*sign>-.05 else min(.3,.112/-(way.x*sign))      # start on this side of the other leg
                hit=legs.ray_cast(world(axis+Vector((0,dy,0))+way*reach),world(-way))
                if hit[0]: far=max(far,(Vector(local(hit[1]))-axis-Vector((0,dy,0))).dot(way))
            around.append(max(far+.0035,(w-.012)*abs(sin(a))**3))
        around=[max(around[i],(around[max(0,i-1)]+around[min(16,i+1)])/2) for i in range(17)]
        def strap(u,v):
            a=pi*(u-.5); k=u*16; i=min(15,int(k)); r=around[i]+(around[i+1]-around[i])*(k-i)
            return tuple(axis+Vector((sin(a),0,-cos(a)))*(r+.0015*cos(pi*(v-.5)))+Vector((0,wide*(v-.5),0)))
        straps.pen=NAVY; straps.patch(16,3,strap,bone)
        straps.pen=(.55,.56,.58)
        for v in (.14,.86): tube(straps,[Vector(strap(i/10,v))+Vector((0,0,-.0006)) for i in range(11)],.0012,bone,3)
        tab=Vector(strap(.5+.30*sign,.5))
        straps.pen=SKY; orb(straps,(tab.x+sign*.0015,tab.y,tab.z-.0025),(.018,wide*.42,.0045),bone,10,4,.45)
    # ---- Gloves: fat split-finger sausages, thumb shield, stepped knuckle rolls and a deep wrist cuff.
    hand='hand_'+side
    rolls=gloves if side=='r' else Surface()
    gloves=rolls
    def leather(q,u=0,v=0): return tuple(Vector(WHITE)*(1-.16*cloud(q,.03)))
    rolls.pen=leather
    for finger,half in (('index',.0134),('middle',.0136),('ring',.0132),('pinky',.0122)):
        knuckles=[Vector(KNUCKLES[finger][k]) for k in range(4)]
        # Each roll starts behind the knuckles, so the back of the hand carries the same columns.
        heel=Vector((.728,1.4500,-.0440+(knuckles[0].z+.0440)*.80)); mid=heel.lerp(knuckles[0],.55)
        sausage(rolls,[heel,mid]+knuckles,[hand,hand]+[finger+'_0%d_%s'%(j,side) for j in (1,2,3)],half,.0170,.0105,sign)
    sausage(rolls,[Vector(q) for q in KNUCKLES['thumb']],['thumb_0%d_%s'%(j,side) for j in (1,2,3)],.0150,.0165,.0135,sign)
    def cuff(r):
        def at(u,v):
            a=2*pi*u; x=.646+.096*v
            swell=1+.10*(1-v)**2+.035*abs(sin(pi*3*v))**.6
            return (sign*x,1.4475+.0385*r*swell*sin(a),-.030+.0455*r*swell*cos(a))
        return at
    def wrist(q):
        # The open end rides on the forearm, the other end on the hand, so a cocked wrist stays covered.
        k=.65*ramp(.712,.655,abs(q[0]))
        return {J.index(hand):1-k,J.index('lowerarm_'+side):k}
    rolls.pen=lambda q,u=0,v=0:NAVY if .22<v<.46 else leather(q)
    rolls.patch(24,10,cuff(1),wrist,wrap=True,flip=sign>0)
    rolls.pen=SKY
    for v in (.0,.22,.46): tube(rolls,[cuff(1.012)(i/20,v) for i in range(21)],.0020 if v else .0034,wrist,4)
    rolls.pen=DARK; rolls.patch(16,3,cuff(.90),wrist,wrap=True,flip=sign<0)
    # Lacing on the boots.
    foot='foot_'+side
    straps.pen=(.72,.72,.70)
    for i in range(5):
        z=.016+i*.015
        y=.126-.013*i
        tube(straps,[(x0+sign*(j-1)*.031,y-.012*abs(j-1),z+.007*(j%2)) for j in range(3)],.0026,foot,5)
part_of(gloves,'BatterGloveRolls','Batter_Gloves')

# ---- Helmet: one shell over crown, temples and nape, a flat cloth peak, vents and a welded steel grille.
helmet,grille=Surface(),Surface()
head='Head'
CX,CY,CZ,MID,ZC=.0985,.134,.1185,1.640,-.004
def rim(a):
    """Height of the shell's lower edge: over the brow, down past the ears, up a little at the nape."""
    a=abs(a)
    return 1.6745-.1135*ramp(.98,1.50,a)+.020*ramp(2.15,2.9,a)
def dome(a,y,out=0.):
    t=(y-MID)/CY
    r=math.sqrt(max(0.,1-min(1.,t)**2))**.94 if t>0 else 1-.22*t*t
    ridge=.0042*ramp(.030,.016,abs(CX*r*sin(a)))*ramp(0,.3,t) if t>0 else 0
    k=r+(out+ridge)/CZ
    return Vector((CX*k*sin(a),y+(out+ridge)*max(0,t),ZC+CZ*k*cos(a)))
def crown(u,v):
    a=2*pi*u-pi
    y=rim(a)+(MID+CY-rim(a))*sin(v*pi/2)
    return dome(a,min(y,MID+CY*.9995))
helmet.pen=(1,1,1)
helmet.patch(52,14,crown,head,wrap=True)
tube(helmet,[crown(i/52,0) for i in range(53)],.0040,head,5)
def peak(u,v,drop=0.):
    a=1.16*(2*u-1)
    reach=v*max(0.,cos(a*1.354))**.55
    base=dome(a,1.6765)
    return (base.x*(1+.10*reach),base.y-.004*reach-.010*reach*reach-drop+.004*cos(a),base.z+.060*reach-.003*(1-v))
helmet.patch(28,5,peak,head,flip=True)
helmet.patch(28,3,lambda u,v:peak(u,v,.0045),head)
straps.pen=NAVY; tube(straps,[peak(i/28,1,.002) for i in range(29)],.0034,head,6)
straps.pen=DARK
for sgn in (-1,1):
    for k,(a,y) in enumerate(((.50,1.728),(1.02,1.716),(1.60,1.712),(2.16,1.714),(1.18,1.664),(1.62,1.656),(2.06,1.660))):
        c=dome(sgn*a,y,-.0012); f=dome(sgn*(a+.13),y,-.0012); d=(f-c)
        tube(straps,[c-d*.9,c,c+d*.9],.0032,head,6)
    # Ear opening and the strap under the chin.
    c=dome(sgn*1.60,1.598,-.001)
    orb(straps,c,(.0035,.0175,.0135),head,12,6,.8)
    tube(straps,[(sgn*.088,1.566,.016),(sgn*.082,1.545,.030),(sgn*.066,1.519,.048),(sgn*.038,1.503,.066),(0,1.499,.074)],.0042,head,5)
    straps.pen=(.50,.52,.55)
    for a,y in ((1.06,1.632),(1.12,1.600)): orb(straps,dome(sgn*a,y,.002),(.0055,.0055,.0055),head,8,5)
    straps.pen=DARK
# The crest on the cloth front.
c=dome(0,1.712,.0022); tip=dome(0,1.716,.0022)-c
def disc(r,out,z=0): return lambda u,v:c+tip.normalized()*(r*v*sin(2*pi*u)+z)+Vector((r*v*cos(2*pi*u),0,out+.0012*(1-v*v)))
for r,out,tone in ((.0155,.0012,(.60,.42,.13)),(.0130,.0026,NAVY)):
    straps.pen=tone; straps.patch(20,2,disc(r,out),head,wrap=True)
straps.pen=(.74,.70,.58)
for dx in (-.0045,0,.0045): tube(straps,[c+Vector((dx,0,.0045))-tip.normalized()*.0065,c+Vector((dx,0,.0045))+tip.normalized()*.0035],.0011,head,4)
BARS=(1.612,1.590,1.567,1.543,1.516)
def bar(a,y):
    low=(1.612-y)/.096
    return Vector(((.101-.010*low)*sin(a),y+.010*(1-cos(a)),.060-.004*low+(.090+.006*sin(pi*low))*cos(a)))
for y in BARS: tube(grille,[bar(a,y) for a in np.linspace(-1.52,1.52,21)],.0023,head,5)
for a in (-1.15,-.36,.36,1.15): tube(grille,[bar(a,1.516+.096*j/6) for j in range(7)],.0021,head,6)
for sgn in (-1,1): tube(grille,[bar(sgn*1.50,1.612-.096*j/5) for j in range(6)],.0030,head,6)
part_of(helmet,'BatterHelmet','Batter_Helmet')
part_of(grille,'BatterHelmet','Batter_HelmetGrille')
part_of(cloth,'BatterTailoring','Batter_Collar')
part_of(straps,'BatterTailoring','Batter_PadStraps')

# ---- The five-finger glove under the rolls keeps its fitted grip shape: pale palm, navy gussets.
def extra(path):
    before=set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(work/path),import_pack_images=False)
    return [o for o in scene.objects if o not in before and o.type=='MESH']
def part(objects,name,keep=None):
    """Faces of one material (optionally filtered) as a mesh with its skin weights."""
    o=next(o for o in objects if any(m and m.name.split('.0')[0]==name or m and m.name==name for m in o.data.materials))
    index=[i for i,m in enumerate(o.data.materials) if m.name.split('.0')[0]==name or m.name==name]
    return cutout(o,lambda f:f.material_index in index and (not keep or keep(f.calc_center_median())))
inner=next(o for o in meshes if o.name.split('.0')[0]=='BatterGloves' or o.data.name.split('.0')[0]=='BatterGloves')
thin=inner.modifiers.new('Thin','DECIMATE'); thin.ratio=.56          # the rolls cover most of it
for m in list(inner.modifiers):
    if m.type=='ARMATURE': inner.modifiers.remove(m)
active(inner); bpy.ops.object.modifier_apply(modifier=thin.name)
mesh,bind=cutout(inner)
def palm(v):
    x,y,z=local(v.co)
    if abs(x)<.70: return NAVY
    back=ramp(1.428,1.440,y)                                     # white leather behind, worn tan on the palm
    return tuple(Vector((.50,.44,.33)).lerp(Vector(WHITE),back)*(1-.2*cloud((x,y,z),.025)))
glove=link('Glove',mesh)
gear.append(('BatterGloves','Batter_Gloves',glove,bind,[palm(v) for v in mesh.vertices]))

# ---- MakeHuman head and forearms (premium_human.py), and the bowler's CC0 Quaternius hair pressed under the shell.
with bpy.data.libraries.load(str(work/'human.blend')) as (_,dst): dst.objects=['Skin','Eyes','Brows','Lashes']
for o in dst.objects: scene.collection.objects.link(o)
human={o.name.split('.')[0]:o for o in dst.objects}
bpy.context.view_layer.update()
flesh=human['Skin']
# Drop what can never be seen: the scalp under the shell and the red lining and tongue behind closed lips.
skinmap=bpy.data.images.load(str(work/('skin-source'+Path('skin-source.txt').read_text())))
w,h=skinmap.size
px=np.empty(w*h*4,dtype=np.float32); skinmap.pixels.foreach_get(px); px=px.reshape(h,w,4)
skin_uv=flesh.data.uv_layers.active.data
from mathutils.bvhtree import BVHTree
tree=BVHTree.FromPolygons([v.co for v in flesh.data.vertices],[p.vertices[:] for p in flesh.data.polygons])
inside=set()
for p in flesh.data.polygons:
    if abs(p.center.x)>.708 or p.center.z>1.705 or (p.center.z>1.66 and p.center.y>-.03): inside.add(p.index); continue
    if abs(p.center.x)>.2 or p.center.y>.02: continue
    u,v=np.mean([skin_uv[l].uv for l in p.loop_indices],0)
    r,g,b=px[min(h-1,int(v*h)),min(w-1,int(u*w)),:3]
    if r>1.75*g and tree.ray_cast(p.center+p.normal*.0006,Vector((0,-1,0)),.09)[0] is not None: inside.add(p.index)
print('hidden skin faces',len(inside),flush=True)
drop=flesh.data.attributes.new('Hidden','INT','FACE')
for i in inside: drop.data[i].value=1
bm=bmesh.new(); bm.from_mesh(flesh.data); tag=bm.faces.layers.int['Hidden']
bmesh.ops.delete(bm,geom=[f for f in bm.faces if f[tag]],context='FACES'); bm.to_mesh(flesh.data); bm.free()
face,bind=cutout(flesh)
for v in face.vertices:
    if abs(v.co.x)>.2: continue
    a=max(0.,min(1.,(1.530-v.co.z)/.045))   # the cut neck narrows under the collar
    v.co.x*=1-.3*a; v.co.y+=a*(.023-v.co.y)*.3
print('skin faces',len(face.polygons),flush=True)
whole=repack(face,'skin-source'+Path('skin-source.txt').read_text(),1024)
gear.append(('UBC_Body','Batter_Skin',whole,bind,[(1,1,1)]*len(face.vertices)))
for name,node,mat in (('Brows','UBC_Brows','Batter.eyebrow001'),('Lashes','UBC_Brows','Batter.eyelashes01'),('Eyes','UBC_Eyes','Batter.high-poly')):
    # The eyes' clear outer cornea maps to one corner of the atlas. The game's eyes are opaque, so it would hide the iris.
    eye_uv=human[name].data.uv_layers.active.data
    seen=lambda f,ob=human[name]:f.normal.y<.35 and f.index in front
    front={p.index for p in human[name].data.polygons if name!='Eyes' or np.mean([eye_uv[l].uv[0] for l in p.loop_indices])<.875 or np.mean([eye_uv[l].uv[1] for l in p.loop_indices])>.13}
    mesh,bind=cutout(human[name],seen if name=='Eyes' else None)
    if name=='Eyes': gear.append((node,mat,link('Eye',mesh),bind,[(1,1,1)]*len(mesh.vertices)))
    else: save(node,mesh,mat,bind)
hair,bind=part(extra('hair.glb'),'Bowler_Hair',lambda c:c.z<1.695)
for v in hair.vertices:
    # Flattened by the helmet: stay inside the shell.
    x,y,z=local(v.co)
    q=Vector((x/(CX-.006),(y-MID)/(CY-.008),(z-ZC)/(CZ-.006)))
    if y>1.645 and q.length>1: v.co=world((x/q.length,MID+(y-MID)/q.length,ZC+(z-ZC)/q.length))
    x,y,z=local(v.co)
    if z>.03: v.co=world((x,y-.010*min(1,(z-.03)/.05),z))     # a lower hairline
hair.update()
save('BatterTailoring',hair,'Batter_Hair',bind)

# ---- Contact shade: ambient occlusion baked into the vertex colours (no texture, so nothing more to download).
hair_ob=link('Hair',hair)
contact_shade(gear,(shirt,legs,hair_ob))
Path('authored.json').write_text(json.dumps(authored,separators=(',',':')))
