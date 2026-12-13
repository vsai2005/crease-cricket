"""Graphics V3: baked stadium lighting (Cycles, offline on a Colab GPU), replacing the coarse vertex AO of
stadium_ao.py for the shell.

Shell (stands, roof, floodlights, scoreboard, boards, sight screens, pavilion, boundary): one shared second UV set
"Light" packed into a single LIGHTMAP_SIZE atlas. Channels:
  R = ambient occlusion (sky / bounce visibility, AO_DISTANCE),
  G = sun visibility (soft shadow of the roof, tiers, towers for the game's day sun),
  B = 1.
It is exported as the glTF occlusionTexture on TEXCOORD_1 (R is standard AO for any viewer); the game additionally
multiplies DIRECT light by G (apps/web/src/stadium.ts, stadium lightmap patch).
Seats (tens of thousands of small parts) get the same two terms baked to vertex colours instead (COLOR_0 =
ao * (0.45 + 0.55 * sun)), which the game already multiplies into the albedo.
The ground (pitch, shoulders, outfield) is shaded by the game itself and is not baked.
Run after `stadium` and `surfaces` (instead of `stadium_ao`). Env: CREASE_LIGHTMAP_SIZE, CREASE_BAKE_SAMPLES.
"""
from __future__ import annotations

import math
import os
import time

import bpy
import numpy as np
from mathutils import Vector

try:
    from tools.cricket.common import PUBLIC_ASSETS_DIR, export_scene_glb
except ModuleNotFoundError:
    from common import PUBLIC_ASSETS_DIR, export_scene_glb

LIGHTMAP_SIZE = int(os.environ.get("CREASE_LIGHTMAP_SIZE", "4096"))
SAMPLES = int(os.environ.get("CREASE_BAKE_SAMPLES", "128"))
AO_DISTANCE = 6.0
AO_FLOOR = 0.22
UNBAKED = {"Pitch", "PitchShoulders", "Outfield", "Seats"}
# The game's sun (stadium.ts: sun.position (-22, 38, -25) aimed at the origin, three.js Y-up) in Blender Z-up.
SUN_POSITION = Vector((-22.0, 25.0, 38.0))
REPORT: dict = {}


def _use_gpu(scene) -> str:
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == kind]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type == kind
                scene.cycles.device = "GPU"
                return kind
        except TypeError:
            continue
    scene.cycles.device = "CPU"
    return "CPU"


def _base_name(obj) -> str:
    return obj.name.split(".")[0]


def _unwrap(shell) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for o in shell:
        uv = o.data.uv_layers.get("Light") or o.data.uv_layers.new(name="Light")
        o.data.uv_layers.active = uv
        o.select_set(True)
    bpy.context.view_layer.objects.active = shell[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0004, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=0.0012, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in shell:  # the base colour UV set stays the render / first set
        o.data.uv_layers.active = o.data.uv_layers[0]
        o.data.uv_layers[0].active_render = True


def _bake_target_nodes(materials, image):
    nodes = []
    for m in materials:
        tree = m.node_tree
        uv = tree.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "Light"
        uv.name = "LightUV"
        tex = tree.nodes.new("ShaderNodeTexImage")
        tex.name = "LightBake"
        tex.image = image
        tex.interpolation = "Linear"
        tree.links.new(uv.outputs["UV"], tex.inputs["Vector"])
        for n in tree.nodes:
            n.select = False
        tex.select = True
        tree.nodes.active = tex
        nodes.append(tex)
    return nodes


def _bake(kind: str, objects, target: str, margin: int = 16) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    t = time.time()
    bpy.ops.object.bake(type=kind, target=target, margin=margin, use_clear=True)
    REPORT[f"bake_{kind}_{target}_s"] = round(time.time() - t, 1)
    print(f"[stadium_lightmap] baked {kind} -> {target} in {time.time() - t:.0f} s", flush=True)


def _pixels(image) -> np.ndarray:
    px = np.empty(image.size[0] * image.size[1] * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    return px.reshape(-1, 4)


def _sun():
    data = bpy.data.lights.new("BakeSun", "SUN")
    data.energy = 4.0
    data.angle = math.radians(1.2)
    sun = bpy.data.objects.new("BakeSun", data)
    bpy.context.scene.collection.objects.link(sun)
    sun.location = SUN_POSITION
    sun.rotation_euler = (-SUN_POSITION).to_track_quat("-Z", "Y").to_euler()
    return sun


def _sun_visibility(kind_target: str, objects, image=None) -> str:
    """Bake the sun's visibility. Blender's SHADOW bake when available; otherwise the direct diffuse irradiance divided
    by the cosine term (from a world-space normal bake)."""
    try:
        _bake("SHADOW", objects, kind_target)
        return "SHADOW"
    except (TypeError, RuntimeError) as error:
        print(f"[stadium_lightmap] SHADOW bake unavailable ({error}); using DIFFUSE/NORMAL", flush=True)
    if kind_target != "IMAGE_TEXTURES":
        raise RuntimeError("vertex-colour sun fallback not implemented")
    scene = bpy.context.scene
    scene.render.bake.use_pass_direct, scene.render.bake.use_pass_indirect, scene.render.bake.use_pass_color = True, False, False
    _bake("DIFFUSE", objects, kind_target)
    direct = _pixels(image)[:, 0].copy()
    scene.render.bake.normal_space = "OBJECT"
    _bake("NORMAL", objects, kind_target)
    n = _pixels(image)[:, :3] * 2.0 - 1.0
    to_sun = np.array(SUN_POSITION.normalized(), dtype=np.float32)
    cos = n @ to_sun
    lit = cos > 0.1
    ratio = np.where(lit, direct / np.maximum(cos, 0.1), 0.0)
    full = np.percentile(ratio[lit], 98) if lit.any() else 1.0  # an unshadowed, sun-facing texel
    vis = np.where(lit, np.clip(ratio / max(full, 1e-6), 0.0, 1.0), 0.0)
    out = np.zeros((vis.size, 4), dtype=np.float32)
    out[:, 0] = out[:, 1] = out[:, 2] = vis
    out[:, 3] = 1.0
    image.pixels.foreach_set(out.ravel())
    return "DIFFUSE/NORMAL"


def _occlusion_output(material, image) -> None:
    """glTF occlusion on TEXCOORD_1: UVMap('Light') -> image -> Separate Color.R -> 'glTF Material Output'.Occlusion."""
    group = bpy.data.node_groups.get("glTF Material Output")
    if group is None:
        group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        group.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    tree = material.node_tree
    tex = tree.nodes.get("LightBake")
    sep = tree.nodes.new("ShaderNodeSeparateColor")
    tree.links.new(tex.outputs["Color"], sep.inputs["Color"])
    node = tree.nodes.new("ShaderNodeGroup")
    node.node_tree = group
    tree.links.new(sep.outputs[0], node.inputs["Occlusion"])


def build():
    path = PUBLIC_ASSETS_DIR / "stadium.glb"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    scene = bpy.context.scene
    REPORT["device"] = _use_gpu(scene)
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = False
    meshes = [o for o in scene.objects if o.type == "MESH"]
    shell = [o for o in meshes if _base_name(o) not in UNBAKED]
    seats = [o for o in meshes if _base_name(o) == "Seats"]
    unbaked = [o for o in meshes if _base_name(o) in UNBAKED and o not in seats]
    REPORT["shell"] = sorted(o.name for o in shell)
    shell_materials = {m for o in shell for m in o.data.materials if m}
    shared = shell_materials & {m for o in unbaked + seats for m in o.data.materials if m}
    if shared:
        raise RuntimeError(f"materials shared between baked and unbaked parts: {sorted(m.name for m in shared)}")

    t = time.time()
    _unwrap(shell)
    REPORT["unwrap_s"] = round(time.time() - t, 1)
    image = bpy.data.images.new("StadiumLight", LIGHTMAP_SIZE, LIGHTMAP_SIZE, alpha=False, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    _bake_target_nodes(shell_materials, image)

    # The ground hides nothing from the shell's AO (it is below), but it does take sun / sky: keep it in the scene.
    world = scene.world or bpy.data.worlds.new("BakeWorld")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.6, 0.7, 0.85, 1.0)
    bg.inputs["Strength"].default_value = 1.0
    world.light_settings.distance = AO_DISTANCE

    _bake("AO", shell, "IMAGE_TEXTURES")
    ao = _pixels(image)[:, 0].copy()
    bg.inputs["Strength"].default_value = 0.0
    _sun()
    scene.cycles.samples = max(16, SAMPLES // 4)
    REPORT["sun_method"] = _sun_visibility("IMAGE_TEXTURES", shell, image)
    sun = _pixels(image)[:, 0].copy()
    out = np.ones((ao.size, 4), dtype=np.float32)
    out[:, 0] = np.clip(AO_FLOOR + (1.0 - AO_FLOOR) * ao, 0.0, 1.0)
    out[:, 1] = np.clip(sun, 0.0, 1.0)
    image.pixels.foreach_set(out.ravel())
    image.file_format = "PNG"
    image.pack()
    REPORT["ao_mean"], REPORT["sun_mean"] = float(out[:, 0].mean()), float(out[:, 1].mean())
    for m in shell_materials:
        _occlusion_output(m, image)

    # Seats: vertex light. Disable image targets (no active image needed for vertex bakes).
    if seats:
        bg.inputs["Strength"].default_value = 1.0
        scene.cycles.samples = SAMPLES
        for o in seats:
            for name in ("AO", "Sun", "Col"):
                if o.data.color_attributes.get(name) is None:
                    o.data.color_attributes.new(name, "FLOAT_COLOR", "CORNER")
        for o in seats:
            o.data.color_attributes.active_color = o.data.color_attributes["AO"]
        bpy.data.objects["BakeSun"].hide_render = True
        _bake("AO", seats, "VERTEX_COLORS", margin=0)
        bg.inputs["Strength"].default_value = 0.0
        bpy.data.objects["BakeSun"].hide_render = False
        for o in seats:
            o.data.color_attributes.active_color = o.data.color_attributes["Sun"]
        scene.cycles.samples = max(16, SAMPLES // 4)
        try:
            _bake("SHADOW", seats, "VERTEX_COLORS", margin=0)
        except (TypeError, RuntimeError) as error:  # no SHADOW bake in this Blender: seats get AO only
            print(f"[stadium_lightmap] seat sun bake skipped ({error})", flush=True)
            for o in seats:
                o.data.color_attributes["Sun"].data.foreach_set("color", np.ones(len(o.data.color_attributes["Sun"].data) * 4, dtype=np.float32))
        for o in seats:
            ca = o.data.color_attributes
            n = len(ca["AO"].data)
            a, s, c = (np.empty(n * 4, dtype=np.float32) for _ in range(3))
            ca["AO"].data.foreach_get("color", a)
            ca["Sun"].data.foreach_get("color", s)
            f = (AO_FLOOR + (1 - AO_FLOOR) * a[0::4]) * (0.45 + 0.55 * s[0::4])
            c[0::4] = c[1::4] = c[2::4] = f
            c[3::4] = 1.0
            ca["Col"].data.foreach_set("color", c)
            ca.active_color = ca["Col"]
            ca.render_color_index = ca.active_color_index
            for name in ("AO", "Sun"):
                ca.remove(ca[name])
        REPORT["seat_vertices"] = sum(len(o.data.vertices) for o in seats)

    bpy.data.objects.remove(bpy.data.objects["BakeSun"], do_unlink=True)
    for o in meshes:  # objects without baked vertex light must not export a COLOR_0
        if o not in seats:
            for ca in list(o.data.color_attributes):
                o.data.color_attributes.remove(ca)
    out_path = export_scene_glb(path, export_animations=False, export_vertex_color="ACTIVE")
    REPORT["lightmap_size"] = LIGHTMAP_SIZE
    REPORT["samples"] = SAMPLES
    REPORT["triangles"] = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
    print("[stadium_lightmap] report", REPORT, flush=True)
    return out_path


if __name__ == "__main__":
    build()
