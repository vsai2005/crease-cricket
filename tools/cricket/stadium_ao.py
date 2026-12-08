"""Graphics V2: bake ambient occlusion into the stadium's vertex colours (Cycles, offline on Colab), so the soft contact
shading under the roof, between seat rows, around the boards and the pavilion costs nothing at runtime (phones
included). Run after `stadium` and `surfaces`; the game multiplies the albedo by COLOR_0 (stadium.ts)."""
from __future__ import annotations

import bpy

try:
    from tools.cricket.common import PUBLIC_ASSETS_DIR, export_scene_glb
except ModuleNotFoundError:
    from common import PUBLIC_ASSETS_DIR, export_scene_glb

AO_DISTANCE = 2.5  # m: seat rows, roof underside, board bases; not the whole bowl
SAMPLES = 48


def build():
    path = PUBLIC_ASSETS_DIR / "stadium.glb"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = SAMPLES
    world = scene.world or bpy.data.worlds.new("AOWorld")
    scene.world = world
    world.light_settings.distance = AO_DISTANCE
    meshes = [o for o in scene.objects if o.type == "MESH"]
    for o in meshes:
        attr = o.data.color_attributes.get("AO") or o.data.color_attributes.new("AO", "BYTE_COLOR", "CORNER")
        o.data.color_attributes.active_color = attr
        o.data.color_attributes.render_color_index = o.data.color_attributes.active_color_index
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS", use_clear=True)
    # Never darker than 35 %: an open-air ground, the sky still lights the stands.
    for o in meshes:
        attr = o.data.color_attributes["AO"]
        for c in attr.data:
            v = max(0.35, c.color[0])
            c.color = (v, v, v, 1.0)
    out = export_scene_glb(path, export_animations=False, export_vertex_color="ACTIVE")
    print("[stadium_ao] baked", len(meshes), "meshes")
    return out


if __name__ == "__main__":
    build()
