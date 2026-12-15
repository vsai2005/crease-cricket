"""Deterministic UV-space finishes for the Blender masters."""
from pathlib import Path
import numpy as np
import bpy
from surfaces import _save_rgb_png

def finish(mat, height, rough, colour=None):
    tree = mat.node_tree
    shader = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    def image(data, suffix, space='Non-Color'):
        path = Path(bpy.app.tempdir) / (mat.name + suffix + '.png')
        _save_rgb_png(data, path, 'hq_scratch', space)
        tex = tree.nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(str(path))
        tex.image.colorspace_settings.name = space
        return tex.outputs[0]
    dy, dx = np.gradient(height)
    normal = np.stack([-dx, -dy, np.ones_like(dx)], axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    bump = tree.nodes.new('ShaderNodeNormalMap')
    tree.links.new(image(.5 + .5 * normal, '_n'), bump.inputs['Color'])
    tree.links.new(bump.outputs[0], shader.inputs['Normal'])
    tree.links.new(image(np.repeat(rough[..., None], 3, axis=2), '_r'), shader.inputs['Roughness'])
    if colour is not None:
        tree.links.new(image(colour, '_c', 'sRGB'), shader.inputs['Base Color'])

def grid(n):
    v, u = (np.indices((n,n), dtype=np.float32) + .5) / n
    return u, v, np.random.default_rng(153).standard_normal(u.shape).astype(np.float32)

def equipment_maps(mats):
    u,v,noise = grid(1024)
    grain = u + .002*np.sin(17*v+u*24) + .001*np.sin(8*v)
    knots = 0
    for x,y in ((.085,.36),(.82,.71),(.38,.49)):
        r = np.hypot(u-x, (v-y)*.8)
        grain -= .009*np.exp(-r*r/.00065)*np.tanh((u-x)*160)
        knots += np.exp(-r*r/.00004)
    late = (.5+.5*np.sin(2*np.pi*(24*grain+.12*np.sin(grain*43))))**9
    fibres = np.sin(1920*grain+v*8)*.013 + noise*.009
    shade = fibres - .112*late - .29*knots + .028*np.cos(grain*80)
    finish(mats['Equipment_BatWillow'], shade*1.9, .47-shade*.44,
           np.array([.913,.789,.605])+shade[...,None])
    u,v,n = grid(512)
    tread = np.cos(2*np.pi*(v*50 + .4*np.sin(u*50.265)))
    finish(mats['Equipment_BatGrip'], .24*tread+.04*n, .73+.05*tread)
    lat = (v-.5)*np.pi
    quarter = np.exp(-np.square(np.sin(2*np.pi*u + (v>.5)*np.pi/2)*64))
    stitches = 0
    for row in (-3,-2,-1,1,2,3):
        d = lat - row*.032
        stitches += np.exp(-np.square(d/.012))*np.maximum(0,np.cos(2*np.pi*64*u+d*26))**.45
    wear = (v>.5)*(.18+.03*np.sin(65*u+v*35)+.04*n)
    finish(mats['Equipment_BallLeather'], n*.087-.35*quarter+.85*stitches,
           .245+wear+.025*n+.16*stitches,
           (.91+.018*n+.16*wear-.25*quarter)[...,None]*np.ones(3))

def skin(mat):
    u,v,n = grid(1024)
    pores = np.minimum(n,0)
    finish(mat, pores*.095, .49+.033*n+.036*np.sin(u*37)*np.cos(v*27))
