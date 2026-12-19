"""The fielding side's own parts for premium play: three heads with bare hands, caps, sun hats, hair and keeper's gloves.

The game dresses them in the batter's shirt, trousers, collar, shoes and pads (apps/web/src/render/squadKit.ts), so those
are not repeated here. Run by job_squad.py after job_premium.py. Writes squad.json for premium_io.mjs.
"""
import math
import os
import sys
from pathlib import Path
from math import sin, cos, pi

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

os.chdir('/content/premium')
sys.path.insert(0, str(Path(__file__).parent))
bpy.ops.wm.read_factory_settings(use_empty=True)
import premium_gear as G
from premium_gear import *
from premium_kit import cached

scene = bpy.context.scene
PEOPLE = ('ash', 'oak', 'elm')
shirt, legs, _ = cached(None, 1536, False)
people = {}
for who in PEOPLE:
    with bpy.data.libraries.load(str(work/f'human-{who}.blend')) as (_, dst): dst.objects = ['Skin', 'Eyes', 'Brows', 'Lashes', 'Hair']
    parts = {}
    for o in dst.objects:
        scene.collection.objects.link(o)
        parts[o.name.split('.')[0]] = o
    people[who] = parts
bpy.context.view_layer.update()

# ---- Skin: the same faces for everyone, one atlas, hands and forearms thinned out (they are the densest part of the base).
source = 'skin-source'+Path('skin-source.txt').read_text()
def numbers(o): return [d.value for d in o.data.attributes['Source'].data]
shared = set.intersection(*(set(numbers(people[w]['Skin'])) for w in PEOPLE))
def lining(o):
    """The red mouth lining and tongue behind closed lips: never seen, and a fifth of the map."""
    img = bpy.data.images.load(str(work/source)); w, h = img.size
    px = np.empty(w*h*4, np.float32); img.pixels.foreach_get(px); px = px.reshape(h, w, 4)
    uv, tree = o.data.uv_layers.active.data, BVHTree.FromPolygons([v.co for v in o.data.vertices], [p.vertices[:] for p in o.data.polygons])
    tag = numbers(o)
    for p in o.data.polygons:
        if abs(p.center.x) > .2 or p.center.y > .02: continue
        u, v = np.mean([uv[l].uv for l in p.loop_indices], 0)
        r, g = px[min(h-1, int(v*h)), min(w-1, int(u*w)), :2]
        if r > 1.75*g and tree.ray_cast(p.center+p.normal*.0006, Vector((0, -1, 0)), .09)[0] is not None: yield tag[p.index]
shared -= set.intersection(*(set(lining(people[w]['Skin'])) for w in PEOPLE))
def faces_of(o, wanted):
    tag = numbers(o)
    return cutout(o, lambda f: tag[f.index] in wanted)
heads = {w: faces_of(people[w]['Skin'], shared) for w in PEOPLE}
first = heads[PEOPLE[0]][0]
atlas = repack(first, source, 1024, 'squad-')
HEAD = first.uv_layers.active.name                                 # Blender renames it: a joint of the rig is called Head too
uv = np.empty(len(first.loops)*2, np.float32); first.uv_layers[HEAD].data.foreach_get('uv', uv)
flesh = {}
for w, (mesh, bind) in heads.items():
    if mesh is not first:
        if len(mesh.loops) != len(first.loops): raise RuntimeError('Different faces on '+w)
        layer = mesh.uv_layers.new(name=HEAD); layer.name = HEAD; mesh.uv_layers.active = layer; layer.data.foreach_set('uv', uv)
    if mesh is first: ob = atlas
    else: ob = link('Skin '+w, mesh)
    flesh[w] = ob
def split(ob, arms, ratio):
    """Head or arms of a person as an object of its own, with skin weights by nearest original vertex after thinning."""
    mesh = ob.data.copy()
    for name in [l.name for l in mesh.uv_layers if l.name != mesh.uv_layers.active.name]: mesh.uv_layers.remove(mesh.uv_layers[name])
    bm = bmesh.new(); bm.from_mesh(mesh)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if (abs(f.calc_center_median().x) > .2) != arms], context='FACES')
    bm.to_mesh(mesh); bm.free()
    mesh.materials.clear()
    for f in mesh.polygons: f.use_smooth = True
    part = link('Arms' if arms else 'Face', mesh)
    if ratio < 1:
        m = part.modifiers.new('Thin', 'DECIMATE'); m.ratio = ratio
        active(part); bpy.ops.object.modifier_apply(modifier=m.name)
    return part
skins = {}
for w in PEOPLE:
    follow = G.nearest(people[w]['Skin'])
    skins[w] = []
    for arms, ratio in ((False, .80), (True, .34)):
        part = split(flesh[w], arms, ratio)
        if not arms:
            for v in part.data.vertices:
                a = max(0., min(1., (1.530-v.co.z)/.045))                    # the cut neck narrows under the collar
                v.co.x *= 1-.3*a; v.co.y += a*(.023-v.co.y)*.3
        part.data.update()
        skins[w].append((part, [follow(local(v.co)) for v in part.data.vertices]))
        print('[squad]', w, 'arms' if arms else 'face', len(part.data.polygons), 'faces', flush=True)

bpy.context.view_layer.update()
# ---- Hats fit the largest of the three heads at every angle, so any player can wear any of them.
ZC, TOP = -.004, max(v.co.z for w in PEOPLE for v in flesh[w].data.vertices)
def skull(a, y):
    way = Vector((sin(a), 0, cos(a))); far = .060
    for w in PEOPLE:
        hit, spot, _, _ = flesh[w].ray_cast(world(Vector((0, y, ZC))+way*.3), world(-way))
        if hit: far = max(far, (Vector(local(spot))-Vector((0, y, ZC))).dot(way))
    return far
SEG = 48
def fit(height, rise=0):
    raw = [max(skull(a, height(a)+d) for d in (0, .008)) for a in (2*pi*i/SEG for i in range(SEG))]
    return [max(raw[i], sum(raw[(i+k) % SEG] for k in range(-3, 4))/7)+.0035 for i in range(SEG)]
def at(values, a):
    k = (a/(2*pi)*SEG) % SEG; i = int(k); f = k-i
    return values[i % SEG]*(1-f)+values[(i+1) % SEG]*f
NAVY, SKY, CREAM, GOLD = (.016, .027, .075), (.10, .27, .52), (.78, .755, .68), (.60, .45, .16)
hats = []
# The baggy cap: eight panels gathered into a band, a soft crown that settles to the back, a short stiff peak.
cap = Surface()
edge = lambda a: 1.668-.016*ramp(.5, 1.5, abs((a+pi) % (2*pi)-pi))-.020*ramp(1.8, 2.8, abs((a+pi) % (2*pi)-pi))
ring = fit(edge)
def crown(u, v, out=0.):
    a = 2*pi*u; r = at(ring, a); low = edge(a)
    t = max(0., (v-.14)/.86)                                        # the first rows are the upright band
    lift = low+.019*min(1, v/.14)
    high = TOP+.007                                                # one height, where all the panels meet
    slope = .004*cos(a)-.002                                        # a little fuller at the front than at the nape
    y = lift+(high-lift)*sin(min(1, t)*pi/2)**.86+slope*sin(pi*min(1, t))
    k = r*(1+.15*sin(pi*min(1, t*1.45))**.9*(1-.30*max(0, cos(a))))*max(0., cos(min(1, t)*pi/2))**.56
    if .02 < t < .97 and y < TOP-.002: k = max(k, skull(a, y)+.0045)
    seam = math.exp(-((((a/(2*pi)*8+.5) % 1)-.5)/.055)**2)*ramp(0, .12, t)
    soft = .0045*(cloud((sin(a)*.1, y, cos(a)*.1), .045)-.5)*ramp(.02, .25, t)
    k = max(k-.0016*seam+soft+out, 0)
    return Vector((k*sin(a), y+out*t-.004*seam*t*(1-t), ZC+k*cos(a)-.010*t*(1-.2*cos(a))))
cap.pen = lambda q, u=0, v=0: tuple(c*(.78 if v < .14 else 1-.18*math.exp(-((((u*8+.5) % 1)-.5)/.04)**2)) for c in NAVY)
cap.patch(SEG, 18, crown, 'Head', wrap=True, flip=True)
cap.pen = NAVY; orb(cap, crown(0, 1)+Vector((0, .002, 0)), (.0065, .0035, .0065), 'Head', 10, 4)
def peak(u, v, under=0.):
    a = (u-.5)*2*1.16; r = at(ring, a)-.001
    reach = .060*v*max(0., 1-(a/1.16)**2)**.62
    side = Vector((sin(a), 0, cos(a)))
    p = side*r+Vector((sin(a)*.25, 0, 1)).normalized()*reach
    return Vector((p.x, edge(a)+.004-.016*v**1.4-.30*p.x*p.x/.09*v-under, ZC+p.z))
cap.pen = tuple(c*.92 for c in NAVY)
cap.patch(22, 5, peak, 'Head', flip=False); cap.patch(22, 5, lambda u, v: peak(u, v, .0032), 'Head', flip=True)
tube(cap, [peak(i/22, 1, .0016) for i in range(23)], .0021, 'Head', 5)
badge = crown(0, .40, .0022)
cap.pen = GOLD; orb(cap, badge, (.0085, .0105, .0016), 'Head', 12, 4)
cap.pen = NAVY; orb(cap, badge+Vector((0, 0, .0011)), (.0062, .0080, .0014), 'Head', 12, 4)
hats.append(('Squad_Cap', cap))
# The wide-brimmed sun hat: felt crown with a pinched top, a navy band and a brim that waves a little.
hat = Surface()
brow = lambda a: 1.663-.010*ramp(.6, 2.6, abs((a+pi) % (2*pi)-pi))
round_ = fit(brow)
def felt(u, v):
    a = 2*pi*u; r = at(round_, a)+.002; low = brow(a); high = TOP+.026
    if v < .66:
        t = v/.66
        k = r*(1-.075*t**2); y = low+(high-.012-low)*t
    else:
        t = (v-.66)/.34
        k = r*.925*(cos(t*pi/2)**.62); y = high-.012+.012*sin(t*pi/2)
        pinch = math.exp(-(sin(a)*k/.018)**2)*(k < r*.9)*.011*ramp(.0, .5, t)
        y -= pinch
    k += .0022*(cloud((sin(a)*.1, y, cos(a)*.1), .035)-.5)*ramp(0, .15, v)
    return Vector((k*sin(a), y, ZC+k*cos(a)))
def brim(u, v, under=0.):
    a = 2*pi*u; r = at(round_, a)+.002
    wave = .0065*sin(3*a+.6)+.004*sin(5*a+1.9)
    k = r+.076*v*(1+.05*sin(2*a+.4))
    return Vector((k*sin(a), brow(a)-.001-.017*v**1.35+wave*v**2-under, ZC+k*cos(a)*1.02))
hat.pen = lambda q, u=0, v=0: tuple(c*(.94+.10*cloud(q, .02)) for c in CREAM)
hat.patch(SEG, 14, felt, 'Head', wrap=True, flip=True)
hat.patch(SEG, 5, brim, 'Head', wrap=True, flip=False)
hat.pen = tuple(c*.82 for c in CREAM)
hat.patch(SEG, 5, lambda u, v: brim(u, v, .0026), 'Head', wrap=True, flip=True)
hat.pen = CREAM; tube(hat, [brim(i/SEG, 1, .0013) for i in range(SEG+1)], .0021, 'Head', 5)
hat.pen = NAVY
def ribbon(u, v):
    p = felt(u, .05+.22*v); d = Vector((p.x, 0, p.z-ZC)).normalized()
    return p+d*(.0016+.0008*sin(pi*v))
hat.patch(SEG, 3, ribbon, 'Head', wrap=True, flip=True)
hats.append(('Squad_Hat', hat))

# ---- Keeper's gloves: long gauntlets, deep padded fingers with rubber faces, and webbing from thumb to first finger.
mitts = Surface()
CLOTH, RUBBER, TRIM = (.74, .74, .72), (.50, .17, .05), NAVY
for side, sign in (('l', 1), ('r', -1)):
    hand = 'hand_'+side
    def faced(q, u=0, v=0): return RUBBER if .52 < u < .98 else CLOTH          # the palm half of every roll is ribbed rubber
    mitts.pen = faced
    for finger, half in (('index', .0158), ('middle', .0160), ('ring', .0158), ('pinky', .0150)):
        joints = [Vector(KNUCKLES[finger][k]) for k in range(4)]
        joints[3] = joints[3]+(joints[3]-joints[2]).normalized()*.010
        heel = Vector((.715, 1.4480, -.0440+(joints[0].z+.0440)*.86)); mid = heel.lerp(joints[0], .55)
        sausage(mitts, [heel, mid]+joints, [hand, hand]+[finger+'_0%d_%s' % (j, side) for j in (1, 2, 3)], half, .0185, .0155, sign)
    thumb = [Vector(q) for q in KNUCKLES['thumb']]
    sausage(mitts, thumb, ['thumb_0%d_%s' % (j, side) for j in (1, 2, 3)], .0185, .0185, .0165, sign)
    mitts.pen = RUBBER; orb(mitts, Vector((sign*.757, 1.4335, -.046)), (.052, .0125, .043), hand, 16, 8)   # the palm
    web0, web1 = [Vector(q) for q in KNUCKLES['index'][:3]], thumb[1:]
    def web(u, v, off=0.):
        k = u*1.9; i = min(1, int(k)); a = web0[i].lerp(web0[i+1], k-i); b = web1[i].lerp(web1[i+1], k-i)
        p = a.lerp(b, v)+Vector((0, -.006*sin(pi*v)+off, .004*sin(pi*v)))
        return (p.x*sign, p.y, p.z)
    def hinge(q):
        k = ramp(1.440, 1.400, q[1])
        return {J.index('index_01_'+side): 1-k, J.index('thumb_02_'+side): k}
    mitts.pen = RUBBER
    mitts.patch(6, 5, web, hinge, flip=sign < 0); mitts.patch(6, 5, lambda u, v: web(u, v, .004), hinge, flip=sign > 0)
    def gauntlet(r):
        def spot(u, v):
            a = 2*pi*u; x = .585+.150*v
            swell = 1+.30*(1-v)**1.5+.03*abs(sin(pi*4*v))**.6
            return (sign*x, 1.4475+.0385*r*swell*sin(a), -.030-.012*(1-v)+.0450*r*swell*cos(a))
        return spot
    def wrist(q):
        k = ramp(.715, .640, abs(q[0]))
        return {J.index(hand): 1-k, J.index('lowerarm_'+side): k}
    mitts.pen = lambda q, u=0, v=0: TRIM if v < .16 or .48 < v < .58 else CLOTH
    mitts.patch(26, 12, gauntlet(1), wrist, wrap=True, flip=sign > 0)
    mitts.pen = TRIM; tube(mitts, [gauntlet(1.01)(i/22, 0) for i in range(23)], .0036, wrist, 5)
    mitts.pen = (.05, .05, .06); mitts.patch(18, 3, gauntlet(.90), wrist, wrap=True, flip=sign < 0)

# ---- Save. Everyone stands in the same place, so each person's shade is baked with only their own parts visible.
wear = {name: (link(name, s.mesh(name)), s) for name, s in (*hats, ('Squad_Gloves', mitts))}
for w in PEOPLE:
    group = []
    for part, bind in skins[w]: group.append(('Squad_Skin_'+w, 'Squad_Skin', part, bind, [(1, 1, 1)]*len(part.data.vertices)))
    eyes = people[w]['Eyes']; eye_uv = eyes.data.uv_layers.active.data
    iris = {p.index for p in eyes.data.polygons if np.mean([eye_uv[l].uv[0] for l in p.loop_indices]) < .875 or np.mean([eye_uv[l].uv[1] for l in p.loop_indices]) > .13}
    mesh, bind = cutout(eyes, lambda f: f.normal.y < .35 and f.index in iris)
    group.append(('Squad_Eyes_'+w, 'Batter.high-poly', link('Eye', mesh), bind, [(1, 1, 1)]*len(mesh.vertices)))
    contact_shade(group, (shirt, wear['Squad_Cap'][0]))
    for name, mat in (('Brows', 'Batter.eyebrow001'), ('Lashes', 'Batter.eyelashes01')):
        mesh, bind = cutout(people[w][name]); save('Squad_Eyes_'+w, mesh, mat, bind)
    strands = people[w]['Hair']
    if w == 'ash': save('Squad_Hair_'+w, *[(m, 'Squad_Hair', b) for m, b in [cutout(strands)]][0])
    under = cutout(strands, lambda f: local(f.calc_center_median())[1] < edge(math.atan2(f.calc_center_median().x, -f.calc_center_median().y-ZC))+.010)
    for v in under[0].vertices:                                                # pressed in under the band
        x, y, z = local(v.co); a = math.atan2(x, z-ZC); r = math.hypot(x, z-ZC); k = ramp(edge(a)-.018, edge(a), y)
        most = r+(min(r, at(ring, a)-.002)-r)*k
        if r: v.co = world((x*most/r, y, ZC+(z-ZC)*most/r))
    save('Squad_HairCap_'+w, under[0], 'Squad_Hair', under[1])
for name, (ob, s) in wear.items():
    contact_shade([(name, name, ob, s.weights, s.tint)], (flesh['oak'],) if name != 'Squad_Gloves' else ())
# ---- Trouser legs for players without pads. The batter's cloth is bunched below the knee, where his pads hide it. Here
# the clean cloth above it is mirrored downwards, so weave and folds run on without a seam, and shaped to a hem over the shoe.
cloth = next(p for parts in json.loads(Path('authored.json').read_text()).values() for p in parts if p['material'] == 'Batter_Trousers')
near = KDTree(len(cloth['pos'])//3)
for i in range(len(cloth['pos'])//3): near.insert(cloth['pos'][3*i:3*i+3], i)
near.balance()
def as_cloth(q):
    held = {}
    for _, i, d in near.find_n(q, 10):
        for j, w in zip(cloth['joints'][4*i:4*i+4], cloth['weights'][4*i:4*i+4]): held[j] = held.get(j, 0)+w/(1e-9+d*d)
    return held
CUT, FOLD, TOP = .400, .360, .640                    # the game keeps triangles wholly above CUT (squadKit.ts, SHIN)
before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath='decoded.glb', import_pack_images=False)
boot = next(o for o in set(bpy.data.objects)-before if o.type == 'MESH' and any(m and m.name.startswith('Batter_Shoes') for m in o.data.materials))
bm = bmesh.new(); bm.from_mesh(boot.data); names = [m.name if m else '' for m in boot.data.materials]
bmesh.ops.delete(bm, geom=[f for f in bm.faces if not names[f.material_index].startswith('Batter_Shoes') or any(v.co.z > .135 for v in f.verts)], context='FACES')
print('[squad] shoe', [[round(g(v.co[k] for v in bm.verts if v.link_faces and v.co.x > 0 and v.co.z > .09), 3) for g in (min, max)] for k in range(3)], flush=True)
boot = BVHTree.FromBMesh(bm); bm.free()
bm = bmesh.new()
for mirrored in (False, True):
    part = bmesh.new(); part.from_mesh(legs.data)
    def unwanted(f):
        z = [v.co.z for v in f.verts]
        return max(z) < FOLD or (min(z) > TOP if mirrored else min(z) > CUT)
    bmesh.ops.delete(part, geom=[f for f in part.faces if unwanted(f)], context='FACES')
    bmesh.ops.bisect_plane(part, geom=[*part.verts, *part.edges, *part.faces], dist=1e-6, plane_co=(0, 0, FOLD), plane_no=(0, 0, -1), clear_outer=True)
    if mirrored:
        for sign in (1, -1):
            side = [v for v in part.verts if v.co.x*sign > 0]
            def ring(z):
                """Middle and low-order outline of the leg at one height."""
                q = np.array([v.co[:2] for v in side if abs(v.co.z-z) < .03])
                c = (q.min(0)+q.max(0))/2; d = q-c; a = np.arctan2(d[:, 1], d[:, 0])
                return c, np.linalg.lstsq(np.stack([np.ones(len(a)), np.cos(a), np.sin(a), np.cos(2*a), np.sin(2*a)], 1), np.hypot(*d.T), rcond=None)[0]
            rows = np.linspace(FOLD, TOP, 12); rings = [ring(z) for z in rows]
            def at_height(z):
                k = min(max((z-FOLD)/(TOP-FOLD)*11, 0), 10.999); i, m = int(k), k % 1
                return [(1-m)*p+m*q for p, q in zip(rings[i], rings[i+1])]
            outline = lambda f, a: f @ np.array([1, cos(a), sin(a), cos(2*a), sin(2*a)])
            foot = np.array([sign*.122, .090])
            for v in side:
                z = 2*FOLD-v.co.z; s = ramp(FOLD, .115, z); c, f = at_height(v.co.z)
                d = np.array(v.co[:2])-c; a = math.atan2(d[1], d[0]); r = np.hypot(*d)
                hem = 1/math.hypot(cos(a)/.067, sin(a)/.079)                    # 23 cm wide when laid flat
                hem += .009*max(0, -sin(a))*math.exp(-((z-.150)/.032)**2)       # a soft break over the instep
                c = (1-s)*rings[0][0]+s*foot
                r = ((1-s)*outline(rings[0][1], a)+s*hem)*(1+(1-.25*s)*(r/outline(f, a)-1))
                way = Vector((cos(a), sin(a), 0)); hit = boot.ray_cast(Vector((*c, z))+way*.16, -way, .16)[0]
                if hit: r = max(r, min(r+.015, (hit.xy-Vector(c)).length+.005))
                v.co = (c[0]+r*cos(a), c[1]+r*sin(a), z)
        bmesh.ops.reverse_faces(part, faces=part.faces)
        # The hem: lower at the heel, turned in.
        bmesh.ops.bisect_plane(part, geom=[*part.verts, *part.edges, *part.faces], dist=1e-6, plane_co=(0, .090, .098), plane_no=Vector((0, -.16, -1)), clear_outer=True)
        edge_ = [e for e in part.edges if e.is_boundary and all(v.co.z < .14 for v in e.verts)]
        for depth, rise in ((.0035, .0005), (.0010, .022)):
            made = bmesh.ops.extrude_edge_only(part, edges=edge_)['geom']
            for v in made:
                if isinstance(v, bmesh.types.BMVert):
                    way = Vector((math.copysign(.122, v.co.x)-v.co.x, .090-v.co.y, 0)).normalized(); v.co += way*depth+Vector((0, 0, rise))
            edge_ = [e for e in made if isinstance(e, bmesh.types.BMEdge)]
    piece = bpy.data.meshes.new('Leg'); part.to_mesh(piece); part.free(); bm.from_mesh(piece)
seam = [v for v in bm.verts if abs(v.co.z-FOLD) < 1e-5]
bmesh.ops.remove_doubles(bm, verts=seam, dist=1e-4)
open_ = sum(e.is_boundary and all(abs(v.co.z-FOLD) < 1e-5 for v in e.verts) for e in bm.edges)
print('[squad] fold: open edges', open_, 'of', len(seam)//2, flush=True)
if open_ > 4: raise RuntimeError('The mirrored cloth does not meet the trousers')
bmesh.ops.triangulate(bm, faces=bm.faces)
trouser = bpy.data.meshes.new('Legs'); bm.to_mesh(trouser); bm.free()
for f in trouser.polygons: f.use_smooth = True
trouser.update()
save('Squad_Legs', trouser, 'Batter_Trousers', [as_cloth(local(v.co)) for v in trouser.vertices])
made = authored['Squad_Legs'][0]                     # where the two files meet, the shading of the batter's cloth
for v in range(len(made['pos'])//3):
    if made['pos'][3*v+1] < FOLD+.01: continue
    _, i, d = near.find(made['pos'][3*v:3*v+3])
    if d < 1e-5: made['normal'][3*v:3*v+3] = cloth['normal'][3*i:3*i+3]

# Every head is drawn 16 % larger than modelled (HEAD_SCALE, render/proportions.ts). That suits the batter's helmet, but a
# bare head then measures 26 cm, so these are made 8 % smaller about the neck joint.
head, pivot = J.index('Head'), (0, 1.540, -.010)
for parts in authored.values():
    for p in parts:
        for v in range(len(p['pos'])//3):
            k = 1-.08*sum(w for j, w in zip(p['joints'][4*v:4*v+4], p['weights'][4*v:4*v+4]) if j == head)
            for c in range(3): p['pos'][3*v+c] = pivot[c]+(p['pos'][3*v+c]-pivot[c])*k
Path('squad.json').write_text(json.dumps(authored, separators=(',', ':')))
print('[squad] done', {k: sum(len(p['indices'])//3 for p in v) for k, v in authored.items()}, flush=True)
