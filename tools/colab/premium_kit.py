"""One-piece cricket shirt and trousers: cloth-simulated folds, then selected-to-active Cycles bakes.

Blender coordinates in metres: X across the arms (T-pose), -Y in front of the chest, Z up.
  1. A closed torso and two sleeves are voxel-remeshed into one continuous surface, so the shoulder has no joint.
  2. The garment is larger than the body form it falls on. Pinned hem, cuffs and ankles move inwards during the solve,
     which gathers real folds at the waist, elbows and shins.
  3. The solved surface, subdivided and given seams, is the high mesh. Its decimation is the game mesh.
"""
import math
import time
import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

CUFF, HEM = .435, .958     # loose sleeves that stop just above the elbow (joint at .458)
# z, half width, front y, back y
TORSO = [(.90,.160,-.080,.122),(.94,.163,-.084,.126),(1.0,.180,-.104,.143),(1.05,.192,-.118,.155),(1.12,.199,-.124,.164),
         (1.2,.201,-.123,.168),(1.3,.203,-.119,.170),(1.38,.200,-.106,.166),(1.44,.190,-.086,.152),
         (1.485,.160,-.062,.131),(1.52,.117,-.046,.106),(1.55,.088,-.040,.088),(1.61,.082,-.036,.084)]
# x, centre y, centre z, half depth, half height
SLEEVE = [(.07,.045,1.425,.070,.070),(.15,.050,1.426,.088,.084),(.21,.055,1.430,.091,.084),(.28,.059,1.434,.084,.078),
          (.36,.060,1.436,.076,.071),(.44,.060,1.434,.071,.068),(.50,.060,1.434,.071,.068)]

def clock(label, since=[time.time()]):
    print('[kit] %-18s %.1f s' % (label, time.time()-since[0]), flush=True)
    since[0] = time.time()

def activate(ob):
    if bpy.context.object and bpy.context.object.mode != 'OBJECT': bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)

def add(name, mesh):
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    return ob

def evaluated(ob, name):
    dg = bpy.context.evaluated_depsgraph_get()
    return add(name, bpy.data.meshes.new_from_object(ob.evaluated_get(dg)))

def closed(rings):
    n = len(rings[0])
    faces = [(j*n+i, j*n+(i+1)%n, (j+1)*n+(i+1)%n, (j+1)*n+i) for j in range(len(rings)-1) for i in range(n)]
    faces += [tuple(range(n))[::-1], tuple(range((len(rings)-1)*n, len(rings)*n))]
    return [p for r in rings for p in r], faces

def spline(rows, count):
    rows = np.array(rows)
    t = np.linspace(rows[0,0], rows[-1,0], count)
    return np.column_stack([t]+[np.interp(t, rows[:,0], rows[:,k]) for k in range(1, rows.shape[1])])

def form(name, slack, voxel):
    """Torso and sleeves as one surface, `slack(z or None)` metres inside the garment pattern."""
    parts = []
    ring = np.linspace(0, 2*math.pi, 48, endpoint=False)
    box = lambda c, p: math.copysign(abs(c)**p, c)
    rings = []
    for z, rx, f, b in spline(TORSO, 40):
        d = slack(z)
        cy, ry = (f+b)/2, (b-f)/2-d
        rings.append([((rx-d)*box(math.sin(a), .86), cy-ry*box(math.cos(a), .9), z) for a in ring])
    parts.append(closed(rings))
    for s in (1, -1):
        rings = []
        for x, cy, cz, ry, rz in spline(SLEEVE, 40):
            d = slack(None)
            rings.append([(s*x, cy+s*(ry-d)*math.sin(a), cz+(rz-d)*math.cos(a)) for a in ring])
        parts.append(closed(rings))
    points, faces = [], []
    for p, f in parts:
        faces += [tuple(i+len(points) for i in q) for q in f]
        points += p
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    bm = bmesh.new(); bm.from_mesh(mesh); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(mesh); bm.free()
    ob = add(name, mesh)
    re = ob.modifiers.new('Union', 'REMESH'); re.mode = 'VOXEL'; re.voxel_size = voxel
    sm = ob.modifiers.new('Ease', 'SMOOTH'); sm.factor = .5; sm.iterations = 10
    out = evaluated(ob, name+' form')
    bpy.data.objects.remove(ob)
    return out

def cut(ob):
    bm = bmesh.new(); bm.from_mesh(ob.data)
    planes = [((0,0,HEM),(0,0,-1)), ((CUFF,0,0),(1,0,0)), ((-CUFF,0,0),(-1,0,0))]
    for co, no in planes:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)
    # Neck opening, low enough to stay under the fall of the collar. The shoulders reach the same height, so limit it.
    neck, up = Vector((0,.02,1.512)), Vector((0,-.06,1))
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:], plane_co=neck, plane_no=up)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.calc_center_median()-neck).dot(up) > 0 and abs(f.calc_center_median().x) < .116], context='FACES')
    bm.to_mesh(ob.data); bm.free()

def simulate(ob, body, pin, move, frames, **cfg):
    """Cloth solve over `body`. pin(p) is the pin weight; move(p) is where a pinned point has gone by 60 % of the solve."""
    s = bpy.context.scene
    hit = body.modifiers.new('Body', 'COLLISION')
    body.collision.thickness_outer = .003
    body.collision.cloth_friction = 12
    group = ob.vertex_groups.new(name='Pin')
    base = [v.co.copy() for v in ob.data.vertices]
    for i, p in enumerate(base):
        w = pin(p)
        if w > 0: group.add([i], min(1, w), 'REPLACE')
    ob.shape_key_add(name='Basis')
    key = ob.shape_key_add(name='Gather')
    for i, p in enumerate(base): key.data[i].co = move(p)
    key.value = 0; key.keyframe_insert('value', frame=1)
    key.value = 1; key.keyframe_insert('value', frame=int(frames*.6))
    cloth = ob.modifiers.new('Cotton', 'CLOTH')
    c = cloth.settings
    c.quality = 6; c.vertex_group_mass = 'Pin'; c.pin_stiffness = 30
    c.mass = .12; c.air_damping = 2
    c.tension_stiffness = c.compression_stiffness = 12
    c.shear_stiffness = 4; c.bending_stiffness = cfg.get('bend', .12)
    c.shrink_min = cfg.get('shrink', -.05)
    c.effector_weights.gravity = cfg.get('gravity', .7)
    cloth.collision_settings.distance_min = .003
    cloth.collision_settings.collision_quality = 3
    cloth.point_cache.frame_end = frames
    s.frame_start, s.frame_end = 1, frames
    for f in range(1, frames+1):
        s.frame_set(f)
    out = evaluated(ob, ob.name+' solved')
    moved = [(v.co-p).length for v, p in zip(out.data.vertices, base)]
    body.modifiers.remove(hit)
    stats = dict(vertices=len(base), mean_mm=round(1000*float(np.mean(moved)),2), max_mm=round(1000*max(moved),2))
    print('[kit] solve', ob.name, stats, flush=True)
    return out, stats

def smooth(ob, factor, n):
    m = ob.modifiers.new('Relax', 'SMOOTH'); m.factor = factor; m.iterations = n
    activate(ob); bpy.ops.object.modifier_apply(modifier=m.name)

def untangle(ob, rounds=25):
    """Relax only where the cloth creased over itself (neighbouring faces turned past about 80 degrees)."""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    first = None
    for _ in range(rounds):
        bm.normal_update()
        bad = {v for e in bm.edges if len(e.link_faces) == 2 and e.link_faces[0].normal.dot(e.link_faces[1].normal) < .17 for v in e.verts}
        if first is None: first = len(bad)
        if not bad: break
        bad |= {e.other_vert(v) for v in list(bad) for e in v.link_edges}
        moved = {v: sum((e.other_vert(v).co for e in v.link_edges), Vector())/len(v.link_edges) for v in bad if not v.is_boundary}
        for v, q in moved.items(): v.co = v.co.lerp(q, .6)
    print('[kit] untangled', ob.name, first, '->', len(bad), flush=True)
    bm.to_mesh(ob.data); bm.free(); ob.data.update()

def bump(x, width): return math.exp(-(x/width)**2)

def tailor_shirt(p):
    """Raised detail (m) and tint at a point of the shirt. `paint` adds the piping and crest to the finished map."""
    x, y, z = p
    ax = abs(x)
    h, dark = 0., 0.
    if ax > .3:
        h += .0012/(1+math.exp((CUFF-.020-ax)/.0010))                    # turned sleeve hem, twin stitched
        dark += .26*bump(ax-(CUFF-.0205), .0014)+.10*bump(ax-(CUFF-.0165), .0011)
        if z < 1.45: h -= .0009*bump(y-.060, .0016); dark += .2*bump(y-.060, .0016)  # sleeve seam
    r = raglan(ax, z)
    if z > 1.34 and abs(r) < .02: h += .0012*bump(r, .0026)-.0010*bump(abs(r)-.0042, .0014); dark += .22*bump(abs(r)-.0042, .0015)
    if ax < .21 and z < 1.36 and ax > .12:
        h -= .0010*bump(y-.024, .0017); dark += .24*bump(y-.024, .0017) # side seam
    if y < 0 and ax < .05:
        inside = 1/(1+math.exp((ax-.0165)/.0007))/(1+math.exp(-(z-1.318)/.0007))
        h += .0016*inside                                              # placket
        dark += inside*(.16*bump(ax-.0135, .0012))+.3*bump(ax-.0172, .0012)/(1+math.exp(-(z-1.318)/.0007))
        if ax < .0175: dark += .3*bump(z-1.3172, .0012)+.14*bump(z-1.336, .0012)
    return h, dark, 0.

def raglan(ax, z):
    """Signed distance (m) from the seam that runs from the collar to the armpit. Works on numbers and arrays."""
    s = (1.520-z)/.160
    return (ax-.094-.100*s-.016*s*(1-s))*.85

def paint(p, colour):
    """Navy piping and the original CREASE crest, drawn per texel. `p` is each texel's place on the cloth (Z up)."""
    x, y, z = p[...,0], p[...,1], p[...,2]
    ax = np.abs(x)
    soft = lambda d, w: np.clip((w-d)/.0007+.5, 0, 1)                    # d metres from a line of half width w
    navy = soft(np.abs(raglan(ax, z)), .0021)*(z > 1.352)*(z < 1.53)
    navy = np.maximum(navy, soft(np.abs(y-.018), .0019)*(ax > .15)*(z < .965)*(z > .12))
    # Crest on the left chest: a shield with three stumps and a ball. It is symmetrical, so left-handers can mirror it.
    u, v = x-.083, z-1.352
    side = .0165*np.clip(1-np.clip((-.002-v)/.0225, 0, 1)**2.2, 0, 1)
    inside = np.minimum(side-np.abs(u), .0195-v)*(v > -.0245)
    chest = (y < .02)&(np.abs(u) < .03)&(np.abs(v) < .03)
    shield, field = np.clip(inside/.0007+.5, 0, 1)*chest, np.clip((inside-.0019)/.0007+.5, 0, 1)*chest
    stumps = np.max([soft(np.abs(u-d), .0011) for d in (-.0058, 0, .0058)], 0)*np.clip((v+.013)/.0007, 0, 1)*np.clip((.0055-v)/.0007, 0, 1)
    ball = np.clip((.0034-np.hypot(u, v-.0118))/.0007+.5, 0, 1)
    for mask, tone in ((navy, (.030,.052,.135)), (shield, (.60,.42,.13)), (field, (.022,.040,.115)),
                       (stumps*field, (.74,.70,.58)), (ball*field, (.42,.045,.035))):
        colour[..., :3] = colour[..., :3]*(1-mask[...,None])+np.array(tone)*mask[...,None]

def tailor_trousers(p):
    x, y, z = p
    ax = abs(x)
    h, dark = 0., 0.
    outer = ax-.114 > .03
    if outer and z < .98: h -= .0010*bump(y-.018, .0017); dark += .24*bump(y-.018, .0017)
    if not outer and z < .86: h -= .0008*bump(y-.018, .0016); dark += .16*bump(y-.018, .0016)
    if z > .98:
        h += .0015/(1+math.exp(-(z-1.018)/.0012)); dark += .3*bump(z-1.0165, .0015)
    pocket = (ax-.128)-.45*(1.0-z)                                      # slant pockets
    if y < .02 and .86 < z < 1.005: h -= .0012*bump(pocket, .0018); dark += .34*bump(pocket, .0017)
    if y < 0 and z > .9: h -= .0008*bump(x-.004, .0016); dark += .2*bump(x-.004, .0015)
    h += .0006*bump(z-.125, .002); dark += .2*bump(z-.122, .0014)
    return h, dark, 0.

def crease(u, v, path, height, width, anchored, wrap=None):
    """Height of one fold: a ridge between two shallow valleys along `path` (points in metres on the cloth).
    `anchored` folds start strong at their first point and die out; the others fade at both ends."""
    path = np.array(path)
    step = np.hypot(*np.diff(path, axis=0).T)
    total, run = step.sum(), 0.
    best, along = np.full(len(u), 9.), np.zeros(len(u))
    for a, b, size in zip(path[:-1], path[1:], step):
        du, dv = u-a[0], v-a[1]
        if wrap: du = (du+wrap/2) % wrap-wrap/2
        t = np.clip((du*(b[0]-a[0])+dv*(b[1]-a[1]))/size**2, 0, 1)
        d = np.hypot(du-t*(b[0]-a[0]), dv-t*(b[1]-a[1]))
        near = d < best
        best[near] = d[near]; along[near] = ((run+t*size)/total)[near]
        run += size
    along = np.clip(along, 0, 1)
    fade = np.clip(along/.12, 0, 1)*(1-along)**.7*1.25 if anchored else np.maximum(0, np.sin(np.pi*along))**.7
    return height*fade*(np.exp(-(best/width)**2)-.45*np.exp(-(best/(2.1*width))**2))

def curve(rng, a, b, bow=.0, n=9):
    """A slightly uneven line from a to b, bowed sideways by `bow` metres."""
    a, b = np.array(a), np.array(b)
    t = np.linspace(0, 1, n)[:,None]
    side = np.array([a[1]-b[1], b[0]-a[0]])/np.linalg.norm(b-a)
    wave = bow*np.sin(np.pi*t)+.0022*np.sin(2*np.pi*(t*rng.uniform(1.2, 2.2)+rng.random()))
    return a+(b-a)*t+side*wave

def shirt_folds(p):
    """Where a cotton shirt creases on a batter: gathers over the belt, pulls from the armpits, elbow, forearm, cuff."""
    rng = np.random.default_rng(11)
    out = np.zeros(len(p))
    x, y, z = p.T
    ax = np.abs(x)
    # Torso: arc length from the middle of the chest, and height.
    R = .165
    body = (ax < .2)&((z < 1.36)|(ax < .185))
    u, v = R*np.arctan2(x[body], .02-y[body]), z[body]
    loop = 2*np.pi*R
    total = np.zeros(body.sum())
    for i in range(27):
        a = 2*np.pi*(i+rng.uniform(-.3, .3))/27
        if min(a, 2*np.pi-a) < .16: continue
        top = rng.uniform(.045, .14)
        total += crease(u, v, curve(rng, (R*a, .982), (R*a+rng.uniform(-.018, .018), .982+top), rng.uniform(-.005, .005)),
                        rng.uniform(.0022, .0038), rng.uniform(.0065, .0095), True, loop)
    deg = lambda a: R*math.radians(a)
    for s in (1, -1):
        for (a0, z0), (a1, z1), h, w in [((74,1.392),(34,1.335),.0036,.010), ((76,1.372),(30,1.262),.0042,.011), ((80,1.350),(46,1.180),.0038,.012),
                                         ((106,1.388),(150,1.345),.0034,.010), ((104,1.366),(148,1.258),.0042,.011), ((100,1.344),(132,1.165),.0036,.012),
                                         ((64,1.215),(50,1.060),.0028,.011), ((120,1.22),(136,1.055),.0030,.012)]:
            j = lambda k: rng.uniform(-k, k)
            total += crease(u, v, curve(rng, (s*deg(a0), z0), (s*deg(a1+j(5)), z1+j(.012)), j(.010)), h, w, True, loop)
    total *= 1-np.exp(-(x[body]/.026)**2)*(y[body] < .02)           # the placket stays flat
    out[body] += total
    # Sleeves: arc length round the arm (0 = front, positive upwards), and reach. Long soft pulls from the armpit to the
    # hem, and the cloth that piles in front of the shoulder when the arms come together on the bat.
    R = .084
    loop = 2*np.pi*R
    for s in (1, -1):
        arm = (s*x > .185)&(z > 1.33)
        u, v = R*np.arctan2(z[arm]-1.434, .060-y[arm]), ax[arm]
        deg = lambda a: R*math.radians(a)
        total = np.zeros(arm.sum())
        for (a0, x0), (a1, x1), h, w in [((-78,.206),(-4,.345),.0046,.011), ((-96,.222),(-40,.402),.0044,.012), ((-112,.206),(-188,.335),.0046,.011),
                                         ((-100,.236),(-150,.410),.0040,.012), ((30,.200),(8,.315),.0032,.010), ((150,.200),(172,.320),.0032,.010),
                                         ((62,.215),(48,.380),.0026,.012), ((112,.225),(126,.395),.0026,.012), ((-58,.300),(-20,.425),.0030,.011),
                                         ((-128,.300),(-170,.424),.0030,.011)]:
            j = lambda k: rng.uniform(-k, k)
            total += crease(u, v, curve(rng, (deg(a0), x0), (deg(a1+j(8)), x1+j(.008)), j(.010)), h, w, x0 < .24, loop)
        out[arm] += total*np.clip((CUFF-.022-ax[arm])/.02, 0, 1)
    return np.clip(out*1.7, -.0035, .0055)

def trouser_folds(p):
    """Pulls from the crotch and hip, and a little cloth piled on top of the pads."""
    rng = np.random.default_rng(5)
    out = np.zeros(len(p))
    x, y, z = p.T
    R = .086
    for s in (1, -1):
        leg = (s*x > .004)&(z < .97)&(z > .52)
        u, v = R*np.arctan2(s*x[leg]-.114, .018-y[leg]), z[leg]       # 0 = front, positive = outside
        deg = lambda a: R*math.radians(a)
        total = np.zeros(leg.sum())
        for (a0, z0), (a1, z1), h, w, hold in [((-62,.868),(26,.815),.0040,.010,True), ((-70,.842),(14,.742),.0042,.011,True), ((-74,.815),(-12,.690),.0034,.010,True),
                                               ((58,.925),(-18,.884),.0032,.010,False), ((-118,.850),(-176,.772),.0040,.010,True), ((-112,.815),(-160,.705),.0034,.010,True),
                                               ((152,.880),(205,.842),.0032,.011,False), ((-58,.672),(50,.690),.0030,.009,False), ((-40,.640),(64,.650),.0032,.009,False),
                                               ((88,.80),(62,.665),.0026,.011,False), ((140,.665),(220,.650),.0036,.009,False), ((135,.628),(225,.622),.0036,.009,False)]:
            j = lambda k: rng.uniform(-k, k)
            total += crease(u, v, curve(rng, (deg(a0), z0), (deg(a1+j(8)), z1+j(.010)), j(.010)), h, w, hold, 2*np.pi*R)
        out[leg] += total
    return np.clip(out*1.4, -.0035, .005)

def high_mesh(ob, detail, levels, shift, folds):
    m = ob.modifiers.new('Fine', 'SUBSURF'); m.levels = levels
    high = evaluated(ob, ob.name+' high')
    ob.modifiers.remove(m)
    mesh = high.data
    normals = np.empty(len(mesh.vertices)*3, np.float32); mesh.vertices.foreach_get('normal', normals); normals = normals.reshape(-1,3)
    tint = np.ones((len(mesh.vertices), 4), np.float32)
    flat = np.empty(len(mesh.vertices)*3, np.float32); mesh.vertices.foreach_get('co', flat)
    relief = folds(flat.reshape(-1,3).astype(float))
    for i, v in enumerate(mesh.vertices):
        h, dark, navy = detail(v.co)
        v.co += Vector(normals[i])*(h+relief[i])
        dark += .10*min(1, max(0, -relief[i]/.0025))           # a little dust and shade sits in the valleys
        tint[i,:3] = np.array([.78,.77,.725])*(1-min(.6, dark*1.15))*(1-navy)+np.array([.035,.06,.15])*navy
        v.co.z += shift
    attr = mesh.color_attributes.new('Tint', 'FLOAT_COLOR', 'POINT')
    attr.data.foreach_set('color', tint.ravel())
    for f in mesh.polygons: f.use_smooth = True
    mesh.update()
    return high

def shirt_seams(ob):
    """Front, back and two one-seam sleeve panels."""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    def region(f):
        c = f.calc_center_median()
        if abs(c.x) > .187 and c.z > 1.335: return 2 if c.x > 0 else 3
        return 0 if c.y < .024+.03*max(0, (c.z-1.40)/.1) else 1
    for e in bm.edges:
        if len(e.link_faces) != 2: continue
        a, b = e.link_faces
        ra, rb = region(a), region(b)
        e.seam = ra != rb
        if ra == rb and ra > 1:
            ca, cb = a.calc_center_median(), b.calc_center_median()
            e.seam = (ca.y < .064) != (cb.y < .064) and (ca.z+cb.z)/2 < 1.45
    bm.to_mesh(ob.data); bm.free()
    activate(ob)
    if not ob.data.uv_layers: ob.data.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.unwrap(method='CONFORMAL', margin=.003)
    bpy.ops.object.mode_set(mode='OBJECT')

def build(trousers_source, size=1536, quick=False):
    """Returns (shirt, trousers, report) game meshes sharing one UV atlas; writes kit-normal/orm/colour PNGs."""
    clock('start')
    report = {}
    voxel = .013 if quick else .0088
    waist = lambda z: .024 if z is None else .014+.022*bump(z-1.10, .10)
    body = form('Torso', waist, .012)
    pattern = form('Shirt', lambda z: 0, voxel)
    cut(pattern)
    clock('patterns')
    def pin(p):
        if p.z < HEM+.02: return 1
        return 1 if p.z > 1.496 and abs(p.x) < .135 else 0
    def gather(p):
        q = p.copy()
        if p.z < HEM+.02: q.z += .046
        return q
    shirt, report['shirt'] = simulate(pattern, body, pin, gather, 16 if quick else 34, shrink=-.045, bend=.4)
    clock('shirt solve')
    smooth(shirt, .5, 5)                                # drops ripples at the size of the voxel grid
    untangle(shirt)

    legs = trousers_source
    bm = bmesh.new(); bm.from_mesh(legs.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.00015)
    bm.to_mesh(legs.data); bm.free()
    for v in legs.data.vertices:                        # cricket trousers hang straight from the hip
        k = min(1, max(0, (.90-v.co.z)/.16))*min(1, max(0, (v.co.z-.10)/.06))
        c = Vector((math.copysign(.114, v.co.x), .012, v.co.z))
        d = v.co-c
        wide = .12 if d.x*c.x > 0 else .03              # the inner legs stay apart
        v.co += d*Vector((wide, .12, 0))*k
    inner = add('Legs', legs.data.copy())
    for v, n in zip(inner.data.vertices, [v.normal.copy() for v in inner.data.vertices]): v.co -= n*.014
    original = [v.co.copy() for v in legs.data.vertices]
    # Drop the folded-in lining at the waist and ankles: it catches bake rays and is never seen.
    bm = bmesh.new(); bm.from_mesh(legs.data); bm.normal_update()
    lining, layers = [], BVHTree.FromBMesh(bm)
    for f in bm.faces:
        c = f.calc_center_median()
        if .80 < c.z < .98: continue
        out = Vector((c.x-(0 if c.z > .9 else math.copysign(.114, c.x)), c.y-.018, 0))
        if f.normal.x*out.x+f.normal.y*out.y >= -.15*out.length: continue
        # At the ankle the cloth also folds inwards over the boot: only what lies behind another layer is lining.
        if c.z > .4 or layers.ray_cast(c+out.normalized()*.0004, out, .05)[0] is not None: lining.append(f)
    print('[kit] lining faces', len(lining), flush=True)
    bmesh.ops.delete(bm, geom=lining, context='FACES')
    bm.to_mesh(legs.data); bm.free()
    original = [v.co.copy() for v in legs.data.vertices]
    def leg_move(p):
        q = p.copy()
        if p.z < .15: q.z += .016
        return q
    pants, report['trousers'] = simulate(legs, inner, lambda p: 1 if p.z > 1.0 or p.z < .15 else 0, leg_move,
                                         12 if quick else 28, shrink=-.035)
    for v, p in zip(pants.data.vertices, original):
        d = v.co-p
        if p.z < .55: d.z -= .016*min(1, max(0, (.55-p.z)/.4))
        if .74 < p.z < .93 and abs(p.x) < .05: d *= .25    # fly and crotch keep their tailored shape
        if p.z < .72 and p.y < .03: d *= .3        # the pads sit against the front of the shin
        if d.length > .02: d *= .02/d.length
        v.co = p+d
    smooth(pants, .3, 1)
    untangle(pants, 80)
    clock('trouser solve')

    low = shirt.copy(); low.data = shirt.data.copy(); bpy.context.scene.collection.objects.link(low)
    dec = low.modifiers.new('Game', 'DECIMATE')
    dec.ratio = min(1, 7200/(2*len(low.data.polygons)))
    activate(low); bpy.ops.object.modifier_apply(modifier=dec.name)
    low.vertex_groups.clear()
    shirt_seams(low)
    plow = pants.copy(); plow.data = pants.data.copy(); bpy.context.scene.collection.objects.link(plow)
    clock('game meshes')
    drop = -1.5                                         # bake the trousers apart from the shirt hem
    highs = [high_mesh(shirt, tailor_shirt, 1 if quick else 2, 0, shirt_folds),
             high_mesh(pants, tailor_trousers, 1 if quick else 2, drop, trouser_folds)]
    report['high_faces'] = sum(len(h.data.polygons) for h in highs)
    clock('high detail')

    for ob in (low, plow):
        while len(ob.data.uv_layers) > 1: ob.data.uv_layers.remove(ob.data.uv_layers[-1])
        ob.data.uv_layers[0].name = 'UVMap'
        ob.data.materials.clear()
        for f in ob.data.polygons: f.material_index = 0; f.use_smooth = True
        ob.data.update()
        ob.data.normals_split_custom_set([(0,0,0)]*len(ob.data.loops))
    for v in plow.data.vertices: v.co.z += drop
    mat = bpy.data.materials.new('Receiver'); mat.use_nodes = True
    node = mat.node_tree.nodes.new('ShaderNodeTexImage'); mat.node_tree.nodes.active = node
    counts = (len(low.data.vertices), len(low.data.polygons))
    joined = low.copy(); joined.data = low.data.copy(); bpy.context.scene.collection.objects.link(joined)
    extra = plow.copy(); extra.data = plow.data.copy(); bpy.context.scene.collection.objects.link(extra)
    activate(joined); extra.select_set(True); bpy.ops.object.join()
    joined.data.materials.clear(); joined.data.materials.append(mat)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=.005, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    clock('uv atlas')

    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.use_denoising = False
    glow = bpy.data.materials.new('Tint'); glow.use_nodes = True
    t = glow.node_tree; t.nodes.clear()
    a = t.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Tint'
    e = t.nodes.new('ShaderNodeEmission'); o = t.nodes.new('ShaderNodeOutputMaterial')
    t.links.new(a.outputs[0], e.inputs[0]); t.links.new(e.outputs[0], o.inputs[0])
    for ob in s.objects: ob.hide_render = ob not in (joined, *highs)
    for h in highs: h.data.materials.clear(); h.data.materials.append(glow)
    b = s.render.bake
    b.use_selected_to_active = True; b.use_cage = True; b.max_ray_distance = .020
    # Where two layers nearly touch (inner thighs, armpits, gathers) a full cage would start its rays behind the
    # neighbouring layer. Pull it in to a third of the measured gap there.
    tree = BVHTree.FromObject(joined, bpy.context.evaluated_depsgraph_get())
    cage = add('Cage', joined.data.copy()); cage.hide_render = True
    tight = 0
    for v, q in zip(cage.data.vertices, joined.data.vertices):
        gap = tree.ray_cast(q.co+q.normal*.0015, q.normal, .03)[3]
        reach = .008 if gap is None else max(.0012, min(.008, gap*.33))
        tight += gap is not None
        v.co = q.co+q.normal*reach
    print('[kit] tight cage vertices', tight, flush=True)
    b.cage_object = cage
    b.margin = 8; b.normal_space = 'TANGENT'
    activate(joined)
    for h in highs: h.select_set(True)
    def shoot(kind, samples):
        s.cycles.samples = samples
        img = bpy.data.images.new(kind, size, size, alpha=True, float_buffer=True)
        img.generated_color = (0,0,0,0)
        img.colorspace_settings.name = 'Non-Color'
        node.image = img
        bpy.ops.object.bake(type=kind)
        data = np.empty(size*size*4, np.float32); img.pixels.foreach_get(data)
        clock('bake '+kind)
        return data.reshape(size, size, 4)
    normal, ao, colour = shoot('NORMAL', 1), shoot('AO', 8 if quick else 24), shoot('EMIT', 1)
    # Coverage from the UV triangles themselves, so margins and empty space never count as good rays.
    mask = np.zeros((size, size), bool); place = np.zeros((size, size, 3))
    mesh = joined.data; mesh.calc_loop_triangles(); uv = mesh.uv_layers.active.data
    for tri in mesh.loop_triangles:
        q = np.array([uv[l].uv for l in tri.loops])*size
        x0, y0 = np.floor(q.min(0)).astype(int); x1, y1 = np.ceil(q.max(0)).astype(int)
        gx, gy = np.meshgrid(np.arange(x0, x1)+.5, np.arange(y0, y1)+.5)
        d = (q[1,0]-q[0,0])*(q[2,1]-q[0,1])-(q[2,0]-q[0,0])*(q[1,1]-q[0,1])
        if abs(d) < 1e-9: continue
        u = ((gx-q[0,0])*(q[2,1]-q[0,1])-(q[2,0]-q[0,0])*(gy-q[0,1]))/d
        v = ((q[1,0]-q[0,0])*(gy-q[0,1])-(gx-q[0,0])*(q[1,1]-q[0,1]))/d
        inside = (u >= 0)&(v >= 0)&(u+v <= 1)
        row, col = np.clip(gy[inside].astype(int),0,size-1), np.clip(gx[inside].astype(int),0,size-1)
        mask[row, col] = True
        c = [np.array(mesh.vertices[i].co) for i in tri.vertices]
        if c[0][2] < -.2: c = [q-np.array((0, 0, drop)) for q in c]
        place[row, col] = c[0]+u[inside][:,None]*(c[1]-c[0])+v[inside][:,None]*(c[2]-c[0])
    n = normal[:,:,:3]*2-1
    miss = mask&(np.linalg.norm(n, axis=2) < .5)
    flipped = mask&(n[:,:,2] < 0)&~miss
    skew = mask&(n[:,:,2] < .35)&~miss
    report.update(coverage=round(float(mask.mean()),3), missed=round(float(miss.sum()/mask.sum()),5),
                  inverted=round(float(flipped.sum()/mask.sum()),5), skewed=round(float(skew.sum()/mask.sum()),5),
                  ao_mean=round(float(ao[:,:,0][mask].mean()),3))
    where = {}
    for tri in mesh.loop_triangles:
        q = np.array([uv[l].uv for l in tri.loops]).mean(0)*size
        if flipped[min(size-1,int(q[1])), min(size-1,int(q[0]))]:
            c = sum((mesh.vertices[i].co for i in tri.vertices), Vector())/3
            key = ('shirt' if c.z > .6 else 'trousers', round(c.z-(0 if c.z > .6 else drop), 1), 'front' if c.y < .02 else 'back')
            where[key] = where.get(key, 0)+1
    print('[kit] inverted at', sorted(where.items(), key=lambda k:-k[1])[:8], flush=True)
    bad = (np.linalg.norm(n, axis=2) < .5)|(n[:,:,2] < .1)
    normal[bad] = (.5,.5,1,1)
    ao[bad] = np.where(mask[bad][:,None], .7, 1)
    colour[np.linalg.norm(colour[:,:,:3], axis=2) < .02] = (.78,.77,.725,1)
    wet = colour.copy(); paint(place, wet); colour[mask] = wet[mask]
    rng = np.random.default_rng(7)
    orm = np.ones_like(normal)
    orm[:,:,0] = np.clip(ao[:,:,0], .3, 1)
    orm[:,:,1] = np.clip(.83+.04*rng.standard_normal((size,size))+.08*(1-orm[:,:,0]), .6, 1)
    orm[:,:,2] = 0
    normal[:,:,3] = colour[:,:,3] = 1
    def write(name, data, srgb=False):
        if srgb: data = np.where(data <= .0031308, data*12.92, 1.055*np.maximum(data,1e-6)**(1/2.4)-.055); data[:,:,3] = 1
        img = bpy.data.images.new(name, size, size, alpha=False)
        img.colorspace_settings.name = 'Non-Color'
        img.pixels.foreach_set(np.ascontiguousarray(np.clip(data,0,1), np.float32).ravel())
        img.filepath_raw = bpy.path.abspath('//')+name+'.png' if bpy.data.filepath else '/content/premium/'+name+'.png'
        img.file_format = 'PNG'; img.save()
        return img
    maps = write('kit-normal', normal), write('kit-orm', orm), write('kit-colour', colour, True)
    for ob, start, n in ((low, 0, len(low.data.loops)), (plow, len(low.data.loops), len(plow.data.loops))):
        for i in range(n): ob.data.uv_layers[0].data[i].uv = joined.data.uv_layers.active.data[start+i].uv
    for v in plow.data.vertices: v.co.z -= drop
    for ob in (joined, cage, *highs, body, inner, shirt, pants, pattern, legs): bpy.data.objects.remove(ob)
    clock('maps')
    print('[kit] report', report, flush=True)
    return low, plow, report, maps

def cached(build_trousers, size, quick):
    """Reuse the solved kit while this file and the settings are unchanged (the solve and bakes are the slow part)."""
    import hashlib, json, pathlib
    store = pathlib.Path('/content/premium/kit-cache'); store.mkdir(exist_ok=True)
    key = hashlib.sha256(pathlib.Path(__file__).read_bytes()+repr((size, quick)).encode()).hexdigest()[:16]
    blend = store/(key+'.blend')
    names = ['kit-normal', 'kit-orm', 'kit-colour']
    if blend.exists():
        with bpy.data.libraries.load(str(blend)) as (_, dst): dst.objects = ['KitShirt', 'KitTrousers']
        for ob in dst.objects: bpy.context.scene.collection.objects.link(ob)
        for n in names: pathlib.Path('/content/premium/'+n+'.png').write_bytes((store/(key+n)).read_bytes())
        print('[kit] cached', flush=True)
        return dst.objects[0], dst.objects[1], json.loads((store/(key+'.json')).read_text())
    low, plow, report, _ = build(build_trousers(), size, quick)
    check(report)
    low.name, plow.name = 'KitShirt', 'KitTrousers'
    bpy.data.libraries.write(str(blend), {low, plow})
    (store/(key+'.json')).write_text(json.dumps(report))
    for n in names: (store/(key+n)).write_bytes(pathlib.Path('/content/premium/'+n+'.png').read_bytes())
    return low, plow, report

def check(report):
    if report['missed'] > .005 or report['inverted'] > .002 or report['skewed'] > .01:
        raise RuntimeError('Bake has bad rays: %s' % report)

if __name__ == '__main__':
    import sys
    quick = 'full' not in sys.argv
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath='/content/premium/decoded.glb', import_pack_images=False)
    src = next(o for o in bpy.data.objects if 'casualsuit' in o.name)
    mesh = src.data.copy(); names = [m.name for m in src.data.materials]
    for o in list(bpy.data.objects): o.hide_render = True
    bm = bmesh.new(); bm.from_mesh(mesh)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if names[f.material_index] != 'Batter_Trousers'], context='FACES')
    bm.to_mesh(mesh); bm.free()
    low, plow, report, maps = build(add('Trousers', mesh), 1024 if quick else 1536, quick)
    mat = bpy.data.materials.new('Show'); mat.use_nodes = True
    t = mat.node_tree; bsdf = t.nodes['Principled BSDF']
    def tex(i, space):
        n = t.nodes.new('ShaderNodeTexImage'); n.image = maps[i]; n.image.colorspace_settings.name = space; return n.outputs[0]
    nm = t.nodes.new('ShaderNodeNormalMap'); t.links.new(tex(0,'Non-Color'), nm.inputs['Color']); t.links.new(nm.outputs[0], bsdf.inputs['Normal'])
    t.links.new(tex(2,'sRGB'), bsdf.inputs['Base Color']); bsdf.inputs['Roughness'].default_value = .85
    for o in (low, plow): o.data.materials.append(mat); o.hide_render = False
    s = bpy.context.scene
    s.cycles.samples = 4; s.cycles.use_denoising = True; s.cycles.max_bounces = 3
    s.render.resolution_x, s.render.resolution_y = 520, 460
    s.world = bpy.data.worlds.new('W'); s.world.use_nodes = True
    s.world.node_tree.nodes['Background'].inputs[0].default_value = (.4,.5,.65,1)
    s.world.node_tree.nodes['Background'].inputs[1].default_value = .6
    l = bpy.data.lights.new('Sun','SUN'); l.energy = 3.4; lo = bpy.data.objects.new('Sun', l); s.collection.objects.link(lo); lo.rotation_euler = (.85,.35,.7)
    cam = bpy.data.objects.new('C', bpy.data.cameras.new('C')); s.collection.objects.link(cam); s.camera = cam; cam.data.lens = 50
    for i, (az, h, d) in enumerate([(22,1.25,1.5),(200,1.25,1.5),(20,.6,1.9),(8,1.0,3.0)]):
        t0 = Vector((0,.02,h)); a = math.radians(az)
        cam.location = t0+Vector((math.sin(a)*d, -math.cos(a)*d, .12*d)); cam.rotation_euler = (t0-cam.location).to_track_quat('-Z','Y').to_euler()
        s.render.filepath = '/content/kit/%d.png' % i; bpy.ops.render.render(write_still=True)
    clock('previews')
    check(report)
