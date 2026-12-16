"""Continuous bind-space portrait fields shared by skin, lashes, brows and eyes."""
import numpy as np

# Temple width, jaw breadth, chin drop, nasal projection, brow ridge, ear flare
# (fractional widths, metric offsets), then linear RGB skin albedo.
PROFILES = {
    'batter': (.016, .115, .004, .004, .002, .001, (.67,.445,.34)),
    'fielder': (-.035,-.09, .009, .007, .003,-.002, (.94,.79,.68)),
    'bowler': (.049, .13, -.003,-.004, .004, .004, (.39,.238,.172)),
    'umpire': (.022, .045,.006, .003, .001, .006, (.79,.598,.49)),
    'fielder_lod': (-.018,.06,-.002,-.002,.002,.003,(.58,.38,.27)),
}


def ramp(a,b,v):
    t=np.clip((v-a)/(b-a),0,1)
    return t*t*(3-2*t)


def portrait(role, hair, xyz):
    width,jaw,chin,nose,brow,ear,_ = PROFILES[role]
    x,y,z = xyz.T
    u = abs(x)
    face = ramp(1.486,1.54,y)*(1-ramp(.105,.145,u))
    front = ramp(.051,.094,z)
    mandible = ramp(1.51,1.546,y)*(1-ramp(1.56,1.614,y))
    tip = np.exp(-((x/.015)**2+((y-1.598)/.024)**2))*front
    ridge = np.exp(-(((u-.031)/.028)**2+((y-1.636)/.010)**2))*front
    pinna = ramp(.064,.078,u)*(1-ramp(.021,.053,abs(z-.01)))*ramp(1.55,1.58,y)*(1-ramp(1.62,1.66,y))
    dx = x*(width*(1-ramp(1.65,1.715,y))+jaw*mandible+tip*(.10 if nose<0 else -.075))
    dx += np.sign(x)*ear*pinna
    dy = -chin*mandible+.45*brow*ridge-.55*ear*pinna
    dz = nose*tip+brow*ridge+.003*mandible*front+.002*pinna
    if hair:
        if role=='bowler':
            # Short temples and a swept crest, leaving the roots attached.
            crown = ramp(1.651,1.751,y)
            dy += crown*(.012+.009*np.tanh(x/.04))
            dx += .016*crown
            dz -= .012*crown
        elif role=='umpire':
            dy += .016*(1-ramp(1.57,1.65,y))
        elif role=='fielder':
            dy -= .009*(1-ramp(1.57,1.64,y))*(1-front)
    return xyz+face[:,None]*np.column_stack((dx,dy,dz))


def sculpt(role,material,attributes,stream,binary):
    name=material['name']
    if name.endswith('_Skin'):
        material['pbrMetallicRoughness']['baseColorFactor']=[*PROFILES[role][-1],1]
    elif name.endswith('_Hair'):
        colour={'bowler':(.33,.26,.22),'umpire':(.88,.86,.84),'fielder':(.6,.39,.24),'fielder_lod':(.27,.24,.22)}
        material['pbrMetallicRoughness']['baseColorFactor']=[*colour[role],1]
    elif not any(part in name for part in ('eyebrow','eyelash','high-poly')):
        return
    def field(xyz):
        return portrait(role,name.endswith('_Hair'),xyz)
    warp(attributes,stream,binary,field)


def warp(attributes,stream,binary,field):
    import struct
    pos=stream(attributes['POSITION'],'<3f')
    normals=stream(attributes['NORMAL'],'<3f')
    xyz=np.array([v for _,v in pos])
    original=np.array([v for _,v in normals])
    result=field(xyz)
    # Transport smooth normals by the inverse transpose of the local deformation.
    eps=.00005
    jac=np.stack([(field(xyz+axis)-field(xyz-axis))/(2*eps) for axis in np.eye(3)*eps],axis=1)
    normal=np.linalg.solve(jac,original[:,:,None])[:,:,0]
    normal/=np.maximum(np.linalg.norm(normal,axis=1,keepdims=True),1e-10)
    for i in np.flatnonzero(np.any(result!=xyz,axis=1)):
        struct.pack_into('<3f',binary,pos[i][0],*result[i])
        struct.pack_into('<3f',binary,normals[i][0],*normal[i])
