"""Narrow the inflated shell between fingers and flatten distal pads in bind space."""
import numpy as np
from hq_portrait import ramp, warp

# Centre across the palm, end, proximal and distal creases (metres).
DIGITS = {
    'index': (-.007,.905,.846,.875),
    'middle': (-.032,.909,.851,.881),
    'ring': (-.058,.901,.842,.872),
    'pinky': (-.083,.878,.825,.85),
}


def hands(doc, attributes, name, stream, binary):
    glove = name.endswith('_Gloves')
    if not (glove or name.endswith('_Skin')):
        return
    bones = [doc['nodes'][i]['name'] for i in doc['skins'][0]['joints']]
    groups = np.array([bones[ids[0]].split('_')[0] for _,ids in stream(attributes['JOINTS_0'],'<4B')])
    if 'middle' not in groups:
        return
    rolls = glove and len(groups)==1260
    def field(xyz):
        result=xyz.copy()
        for digit,(center,end,first,last) in DIGITS.items():
            mask=groups==digit
            x,y,z=xyz[mask].T
            u=abs(x)
            t=ramp(first-.038,first+.002,u)
            tip=ramp(last,end,u)
            # A soft groove on each side of the flexion joints, broader on leather.
            radius=.005 if glove else .003
            groove=np.exp(-((u-first)/radius)**2)+np.exp(-((u-last)/radius)**2)
            width=(.63 if glove and not rolls else 1.)-.10*tip
            height=(.91 if glove and not rolls else 1.)-.13*tip
            seam=(.16 if glove else .08)*groove
            result[mask,2] += t*(width-seam-1)*(z-center)
            result[mask,1] += t*(height-seam-1)*(y-1.439)
            # Flatten the nail end, preserve length at the first two joints.
            cap=end+(.009 if glove and not rolls else -.003)
            result[mask,0] -= np.sign(x)*np.maximum(0,u-cap+.006)*(.53 if glove else .34)
        thumb=groups=='thumb'
        x,y,z=xyz[thumb].T
        tip=ramp(.783,.82,abs(x))
        result[thumb,2]-=(z-.025)*tip*(.26 if glove else .1)
        result[thumb,1]+=.003*tip
        return result
    warp(attributes,stream,binary,field)
