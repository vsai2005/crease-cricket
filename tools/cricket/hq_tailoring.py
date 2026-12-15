"""Role-specific equipment in rest space, before the animation bake."""
from math import cos, sin, tau, exp
import bpy
from mathutils import Vector
from tools.cricket import human_batter as hb
from hq_pbr import skin

def tailor(role, arm, body, joints, clothes):
    skin(bpy.data.materials['Batter_Skin'])
    keeper = role == 'fielder'
    if keeper:
        hb._gloves_from_hands(body,arm)
        hb._glove_rolls(arm,joints)
    white = bpy.data.materials.get('Batter_Gloves') or hb._flat('Batter_Trim',(.86,.83,.76),.59)
    navy = hb._navy()
    # Fit the guard under the front trouser leg. Work in world units even for MPFB's scaled meshes.
    matrix = clothes.matrix_world
    inv = matrix.inverted()
    front = []
    for vert in clothes.data.vertices:
        p = matrix @ vert.co
        x,y,z = p
        if role=='batter' and x>0 and y<0:
            p.y -= .024*exp(-((z-.76)/.135)**4-((x-.114)/.086)**4)
        if abs(x)<.19 and 1.14<z<1.46:
            front.append(p.copy())
        vert.co = inv @ p
    def surface(x,z):
        return min((p.y for p in front if abs(p.x-x)<.027 and abs(p.z-z)<.029),default=-.10)
    # Bevelled rectangular sections with edge piping. Consolidate into one skin.
    pieces=[]
    def panel(bone, center, dims, mat, radius=.004, tilt=0):
        bpy.ops.mesh.primitive_cube_add(size=1,location=center)
        obj=bpy.context.object
        obj.dimensions=dims
        bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
        obj.rotation_euler.y=tilt
        mod=obj.modifiers.new('Welt','BEVEL')
        mod.width=min(radius,min(dims)*.46)
        mod.segments=3
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.data.materials.append(mat)
        obj.vertex_groups.new(name=bone).add(range(len(obj.data.vertices)),1,'REPLACE')
        pieces.append(obj)
    for i in range(3):
        z=1.366-.042*i
        panel('spine_03',(0,surface(0,z)-.004,z),(.013,.009,.013),white,.006)
    if role=='umpire':
        for x in [-.086,.086]:
            y=surface(x,1.285)
            panel('spine_03',(x,y,1.285),(.098,.018,.105),white)
            panel('spine_03',(x,y-.009,1.324),(.102,.013,.026),white)
            panel('spine_03',(x,y-.016,1.319),(.01,.005,.01),navy)
        palm=joints['hand_l'][0].lerp(joints['middle_01_l'][0],.85)
        panel('hand_l',palm+Vector((0,0,-.035)),(.06,.039,.048),navy,.016)
        panel('hand_l',palm+Vector((.01,0,-.061)),(.029,.023,.01),white)
    for side,d in [('l',1),('r',-1)]:
        hand='hand_'+side
        wrist=joints[hand][0]
        foot='foot_'+side
        ankle=joints[foot][0]
        calf='calf_'+side
        knee=joints[calf][0]
        if role!='umpire':
            for t in (.06,.1,.17,.221):
                for dx in (-.028,.028):
                    panel(foot,(ankle.x+dx,ankle.y+.08-t,.009),(.014,.014,.016),navy)
        if role=='bowler':
            panel(foot,(ankle.x,ankle.y-.049,.029),(.107,.265,.028),navy,.013)
            for k in range(4):
                panel(foot,(ankle.x,ankle.y-.07-k*.014,.079-k*.005),(.074,.007,.008),white)
        if role in ('batter','fielder') or (role=='bowler' and d==1):
            bone='lowerarm_'+side
            for off,w,mat in [(.047,.077,white),(.078,.01,navy),(.017,.006,navy)]:
                panel(bone,wrist-Vector((d*off,0,0)),(w,.108,.098),mat,.032)
        if role not in ('batter','fielder'):
            continue
        if keeper:
            thumb=joints['thumb_02_'+side][0]
            index=joints['index_02_'+side][0]
            # Stepped leather gusset between the index and thumb.
            for k in range(7):
                p=thumb.lerp(index,k/6)
                panel(hand,p,(.064,.029,.022),navy,.009)
            for k in range(-3,4):
                a=k*.342
                panel(calf,ankle.lerp(knee,.52)+Vector((.069*sin(a),-.07*cos(a),0)),
                      (.028,.046,.393-.005*k*k),white,.012)
            panel(calf,knee+Vector((0,-.069,-.016)),(.158,.063,.077),white,.027)
        for t in (.23,.62,.89):
            c=ankle.lerp(knee,t)
            panel(calf,c+Vector((0,.048,0)),(.128,.027,.035),navy)
            for sign in (-1,1):
                panel(calf,c+Vector((sign*.066,.017,0)),(.016,.088,.033),white)
            panel(calf,c+Vector((d*.077,.019,0)),(.009,.046,.039),navy)
            panel(calf,c+Vector((d*.083,.019,0)),(.006,.027,.022),white)
        panel(calf,ankle+Vector((0,-.082,.013)),(.149,.076,.069),white,.027)
        if role=='batter':
            head=joints['Head'][0]
            panel('Head',head+Vector((d*.081,.058,.018)),(.036,.068,.113),navy,.016)
            panel('Head',head+Vector((d*.061,-.049,-.008)),(.014,.02,.117),navy,.005,-d*.44)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in pieces:
        obj.select_set(True)
    bpy.context.view_layer.objects.active=pieces[0]
    bpy.ops.object.join()
    obj=bpy.context.object
    obj.name=role.title()+'Tailoring'
    hb._rebind(obj,arm)
