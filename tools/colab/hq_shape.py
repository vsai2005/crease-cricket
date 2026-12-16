"""Bind-space refinements on uncompressed MakeHuman exports, before meshopt."""
from math import hypot
import struct


def ease(a, b, value):
    t = min(1., max(0., (value-a)/(b-a)))
    return t*t*(3-2*t)


def shape_pads(doc, binary, stream, attributes, name):
    if name not in ('Batter_Pads', 'Batter_PadStraps', 'Fielder_Gloves'):
        return
    bones = [doc['nodes'][i]['name'] for i in doc['skins'][0]['joints']]
    assert doc['accessors'][attributes['JOINTS_0']]['componentType'] == 5121
    positions = stream(attributes['POSITION'], '<3f')
    normals = stream(attributes['NORMAL'], '<3f')
    joints = stream(attributes['JOINTS_0'], '<4B')
    weights = stream(attributes['WEIGHTS_0'], '<4f')
    keeper = name == 'Fielder_Gloves'
    for (at, (x,y,z)), (ji, ids), (wi, w), (ni, (nx,ny,nz)) in zip(positions, joints, weights, normals):
        calf = bones[ids[0]]
        if not calf.startswith('calf_') or y < .47:
            continue
        assert w[0] == 1
        # Guard wings sit below the crown. Curve the keeper's flat knee roll
        # around the shin and feather its top edge toward the femur.
        edge = min(1., abs(abs(x)-.1155)/.08)
        if keeper:
            crown = ease(.48,.542,y)
            y -= .018*edge**2*crown
            z += (.015-.02*edge**2)*crown
            flex = .43*ease(.488,.584,y)
        else:
            crown = ease(.62,.742,y)
            y -= (.014+.031*edge**2)*crown
            z += .017*ease(.49,.59,y) + .012*crown
            flex = .52*ease(.56,.736,y)
        # Tilt the bevel normals with the curved edge.
        slope = 2*(abs(x)-.1155)*crown/.08**2*(1 if x>0 else -1) if edge < 1 else 0
        nx += slope*(.018*ny+.02*nz if keeper else .031*ny)
        length = hypot(nx,ny,nz)
        if length:
            struct.pack_into('<3f',binary,ni,nx/length,ny/length,nz/length)
        thigh = bones.index('thigh_'+calf[-1])
        struct.pack_into('<3f',binary,at,x,y,z)
        struct.pack_into('<4B',binary,ji,ids[0],thigh,0,0)
        struct.pack_into('<4f',binary,wi,1-flex,flex,0,0)
    bounds(doc, attributes, stream)


def bounds(doc, attributes, stream):
    acc = doc['accessors'][attributes['POSITION']]
    axes = list(zip(*(v for _,v in stream(attributes['POSITION'], '<3f'))))
    acc['min'] = list(map(min,axes))
    acc['max'] = list(map(max,axes))

