"""Keep the connected suit seam intact and inset the concealed shoulder skin."""
import numpy as np
from hq_portrait import ramp, warp


def tailor(attributes,name,stream,binary):
    if name=='Fielder_Hair':
        # The original cap cut deleted whole triangles. Extend the cropped
        # perimeter under the cap instead of exposing a sawtooth at the temple.
        def under_cap(xyz):
            x,y,z=xyz.T
            tuck=ramp(1.629,1.66,y)
            return np.column_stack((x*(1-.04*tuck),y+.024*tuck,z*(1-.05*tuck)))
        warp(attributes,stream,binary,under_cap)
        return
    skin=name.endswith('_Skin')
    if not skin and not name.endswith(('_Trousers','_KitWhite','_TeamKit','_Shirt')):
        return
    def field(xyz):
        x,y,z=xyz.T
        u=abs(x)
        if skin:
            # Keep the visible neck, wrists and exposed hands. Inset both sides
            # of the upper chest where a flexed arm pulls the shirt inward.
            mask=ramp(.045,.083,u)*(1-ramp(.15,.21,u))*(1-ramp(1.434,1.494,y))
            return np.column_stack((x*(1-.055*mask),y,z*(1-.16*mask)))
        # Shirt and trousers are two material groups on one continuous suit.
        # Apply the same warp across the shared edge to avoid opening a slit.
        waist=ramp(.95,1.025,y)*(1-ramp(1.027,1.095,y))
        inner=(1-ramp(.012,.082,u))*ramp(.74,.853,y)*(1-ramp(.9,.99,y))
        sleeve=ramp(.57,.685,u)*(1-ramp(.717,.751,u))
        return np.column_stack((x*(1-.026*waist),y+.014*inner+(1.44-y)*.125*sleeve,
                                z*(1-.045*waist-.11*inner)+(-.04-z)*.12*sleeve))
    warp(attributes,stream,binary,field)
