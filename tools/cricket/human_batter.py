"""Batter character from a MakeHuman (MPFB) human on the game's rig (build step after characters/rig/animations).

Replaces the batter's Quaternius "Superhero" body and offset-shell kit with a realistically proportioned MakeHuman
body, face, eyes and clothing (CC0 MakeHuman system assets), fitted to the game's existing batter skeleton so the
runtime rig (apps/web/src/rig.ts, poses.ts), sockets and clips are unchanged.

Requires (local, not in the repository): Blender's MPFB extension (extensions.blender.org "mpfb") and the CC0
MakeHuman system assets pack extracted into MPFB's user data folder (see docs/MAKEHUMAN_BATTER.md).

Run: blender --background --factory-startup --python-expr "import sys; sys.path[:0]=['<repo>/tools/cricket','<repo>'];
     import build_all; build_all.run_all(['human_batter'])"
"""
from __future__ import annotations

import importlib
import os
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

try:
    from tools.cricket.common import PUBLIC_ASSETS_DIR, ASSETS_DIR, export_scene_glb, upsert_manifest_entry
except ImportError:  # run from tools/cricket on sys.path
    from common import PUBLIC_ASSETS_DIR, ASSETS_DIR, export_scene_glb, upsert_manifest_entry

BATTER_GLB = PUBLIC_ASSETS_DIR / "batter.glb"
EQUIPMENT_GLB = PUBLIC_ASSETS_DIR / "equipment.glb"
CC0_LICENSE_PATH = ASSETS_DIR / "licenses" / "cc0-1.0.txt"
TEXTURE_LIMIT = 2048

# A young adult male of average build (no real person's likeness). MakeHuman macro sliders, 0..1.
PHENOTYPE = {"gender": 1.0, "age": 0.5, "muscle": 0.6, "weight": 0.5, "proportions": 1.0}
SKIN = "young_asian_male"
ASSETS = {
    "eyes": "high-poly/high-poly.mhclo",
    "eyebrows": "eyebrow001/eyebrow001.mhclo",
    "eyelashes": "eyelashes01/eyelashes01.mhclo",
    "proxy": "male_generic/male_generic.proxy",
    "clothes": ["male_casualsuit01/male_casualsuit01.mhclo", "shoes05/shoes05.mhclo"],
}
# Keep the body at full resolution and only simplify other parts above these ceilings.
TRI_TARGETS = {"clothes": 40000, "shoes": 8000, "eyes": 4000}
CREAM = (0.93, 0.90, 0.83)
SKIN_TINT = (0.86, 0.72, 0.62)
HAND_BONES = {"hand_l", "hand_r"} | {f"{f}_{n:02d}_{s}" for f in ("index", "middle", "ring", "pinky", "thumb") for n in (1, 2, 3) for s in "lr"}
TROUSER_BONES = {"pelvis", "thigh_l", "thigh_r", "calf_l", "calf_r", "foot_l", "foot_r"}
SPINE = ["spine_01", "spine_02", "spine_03"]


def _game_name(name: str) -> str:
    return "Head" if name == "head" else name


def _import_game_rig(source):
    if bpy.ops.import_scene.gltf(filepath=str(source)) != {"FINISHED"}:
        raise RuntimeError(f"Could not import character rig from {source}")
    arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    old_meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    joints = {b.name: (arm.matrix_world @ b.head_local, arm.matrix_world @ b.tail_local) for b in arm.data.bones}
    return arm, old_meshes, joints


def _make_human(module, phenotype_overrides, hair_asset):
    HumanService = importlib.import_module(f"{module}.services.humanservice").HumanService
    TargetService = importlib.import_module(f"{module}.services.targetservice").TargetService
    info = HumanService._create_default_human_info_dict()
    phenotype = TargetService.get_default_macro_info_dict()
    phenotype.update(phenotype_overrides)
    info["phenotype"] = phenotype
    info.update({"rig": "game_engine", "skin_mhmat": f"{SKIN}/{SKIN}.mhmat", "skin_material_type": "GAMEENGINE",
                 "eyes_material_type": "GAMEENGINE", "clothes_material_type": "GAMEENGINE", "name": "Batter", **ASSETS})
    if hair_asset is not None:
        info.update(hair=hair_asset, hair_material_type="GAMEENGINE")
    settings = HumanService.get_default_deserialization_settings()
    settings["subdiv_levels"] = 0
    basemesh = HumanService.deserialize_from_dict(info, settings)
    return basemesh


def _select_hair(module, candidates):
    hair_dir = Path(bpy.utils.extension_path_user(module, path="data")) / "hair"
    for candidate in candidates:
        if (hair_dir / candidate).is_file():
            return candidate
    raise FileNotFoundError(f"No CC0 short hair proxy in {hair_dir}; tried {', '.join(candidates)}")


def _collapse_shape_keys(obj) -> None:
    if not obj.data.shape_keys:
        return
    obj.shape_key_add(name="__mix", from_mix=True)
    for key in list(obj.data.shape_keys.key_blocks)[:-1]:
        obj.shape_key_remove(key)
    obj.shape_key_remove(obj.data.shape_keys.key_blocks[0])


def _apply_modifiers(obj, types) -> None:
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        if mod.type in types:
            bpy.ops.object.modifier_apply(modifier=mod.name)


def _pose_to_game_rest(arm, joints) -> None:
    """Rotate each MPFB bone (parents first) about its head so it points like the game's rest bone."""
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    for pb in sorted(arm.pose.bones, key=lambda b: len(b.parent_recursive)):
        name = _game_name(pb.name)
        if pb.name in {"Root", "pelvis"} or name not in joints:
            continue
        bpy.context.view_layer.update()
        head = arm.matrix_world @ pb.head
        current = (arm.matrix_world @ pb.tail - head).normalized()
        wanted = (joints[name][1] - joints[name][0]).normalized()
        rot = current.rotation_difference(wanted).to_matrix().to_4x4()
        pb.matrix = arm.matrix_world.inverted() @ Matrix.Translation(head) @ rot @ Matrix.Translation(-head) @ arm.matrix_world @ pb.matrix
    bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode="OBJECT")


def _joint_offsets(arm, joints) -> dict[str, Vector]:
    """Per-bone offset (game joint - MPFB joint). Spine joints are laid out differently in the two skeletons, so their
    offsets are interpolated between the pelvis and the neck instead of snapped."""
    mp = {_game_name(b.name): arm.matrix_world @ b.head_local for b in arm.data.bones}
    off = {n: joints[n][0] - mp[n] for n in mp if n in joints}
    if "pelvis" in off and "neck_01" in off:
        z0, z1 = mp["pelvis"].z, mp["neck_01"].z
        for n in SPINE:
            if n in mp:
                k = min(1.0, max(0.0, (mp[n].z - z0) / max(1e-6, z1 - z0)))
                off[n] = off["pelvis"].lerp(off["neck_01"], k)
    return off


def _displace_by_weights(obj, offsets: dict[str, Vector]) -> None:
    """Move each vertex by the weight-blended offsets of the bones it follows (fits the body onto the game joints)."""
    names = {vg.index: _game_name(vg.name) for vg in obj.vertex_groups}
    inv = obj.matrix_world.inverted().to_3x3()
    for v in obj.data.vertices:
        total, acc = 0.0, Vector()
        for g in v.groups:
            o = offsets.get(names.get(g.group, ""))
            if o is not None and g.weight > 0:
                acc += o * g.weight
                total += g.weight
        if total > 0:
            v.co += inv @ (acc / total)


def _rebind(obj, arm) -> None:
    """Bind to the game armature with the object's transform baked into the geometry. The game merges a character's
    skinned meshes into one (stadium.ts mergeSkinned) with the FIRST mesh's bind matrix, so every part must share
    the same (identity) object transform, or parts are offset in game (the eyes stood out of the face)."""
    world = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = world
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for vg in obj.vertex_groups:
        if vg.name == "head":
            vg.name = "Head"
    obj.parent = arm
    obj.matrix_parent_inverse = arm.matrix_world.inverted()
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm


def _decimate(obj, target_tris: int) -> None:
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if tris <= target_tris:
        return
    mod = obj.modifiers.new("Decimate", "DECIMATE")
    mod.ratio = target_tris / tris
    _apply_modifiers(obj, {"DECIMATE"})


def _dominant(obj, poly, names) -> str:
    w: dict[str, float] = {}
    for vi in poly.vertices:
        for g in obj.data.vertices[vi].groups:
            n = names.get(g.group)
            if n:
                w[n] = w.get(n, 0.0) + g.weight
    return max(w, key=w.get) if w else ""


def _principled(material):
    return next((n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if material and material.use_nodes else None


def _base_color_image(bsdf):
    color = bsdf.inputs["Base Color"]
    if color.is_linked:
        node = color.links[0].from_node
        if node.type == "TEX_IMAGE" and node.image is not None:
            return node
    return None


def _image_pixels(image):
    width, height = image.size
    pixels = np.empty((width * height, 4), dtype=np.float32)
    image.pixels.foreach_get(pixels.ravel())
    return pixels


def _replace_color_image(image_node, name, pixels) -> None:
    width, height = image_node.image.size
    img = bpy.data.images.new(name, width, height, alpha=True)
    img.colorspace_settings.name = image_node.image.colorspace_settings.name
    img.pixels.foreach_set(pixels.ravel())
    img.pack()
    image_node.image = img


def _cream_texture(material, tint) -> None:
    """Recolour only the diffuse image, preserving the fabric shading and the other MPFB maps."""
    bsdf = _principled(material)
    if bsdf is None:
        return
    image_node = _base_color_image(bsdf)
    if image_node is None:
        bsdf.inputs["Base Color"].default_value = (*tint, 1.0)
        return
    pixels = _image_pixels(image_node.image)
    luminance = pixels[:, :3] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    shade = np.minimum(1.0, 0.82 + 0.35 * (luminance - luminance.mean()))
    pixels[:, :3] = shade[:, None] * tint
    _replace_color_image(image_node, f"{material.name}_cream", pixels)


def _darken_hair(material) -> None:
    bsdf = _principled(material)
    if bsdf is None:
        return
    image_node = _base_color_image(bsdf)
    if image_node is None:
        color = bsdf.inputs["Base Color"]
        if not color.is_linked and max(color.default_value[:3]) > 0.25:
            color.default_value = (0.09, 0.06, 0.04, 1.0)
        return
    pixels = _image_pixels(image_node.image)
    visible = pixels[:, 3] >= 0.5
    if not visible.any():
        return
    luminance = pixels[visible, :3] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    brightness = float(luminance.mean())
    if brightness > 0.25:
        pixels[:, :3] *= (0.16 / brightness) * np.array([1, 0.85, 0.72], dtype=np.float32)
        _replace_color_image(image_node, f"{material.name}_dark", pixels)


def _fix_alpha(material, cutout: bool, use_diffuse_alpha: bool = False) -> None:
    """MPFB's game-engine materials link the texture alpha, which glTF exports as alphaMode BLEND: the game then
    draws skin and clothing as unsorted transparent layers (eyeballs through the eyelids, the shirt's inside showing
    as shards). Opaque parts get the alpha link removed; hair-like cards (eyebrows, eyelashes) get an alpha cutout
    (a Round node, exported as alphaMode MASK)."""
    bsdf = _principled(material)
    if bsdf is None:
        return
    tree = material.node_tree
    alpha = bsdf.inputs["Alpha"]
    src = None
    if alpha.is_linked:
        link = alpha.links[0]
        src = link.from_socket
        tree.links.remove(link)
    elif use_diffuse_alpha:
        image_node = _base_color_image(bsdf)
        if image_node is not None:
            src = image_node.outputs["Alpha"]
        else:
            raise RuntimeError(f"Hair material {material.name} has no cutout texture")
    if cutout and src is not None:
        rnd = tree.nodes.new("ShaderNodeMath")
        rnd.operation = "ROUND"
        tree.links.new(src, rnd.inputs[0])
        tree.links.new(rnd.outputs[0], alpha)
    elif not cutout:
        alpha.default_value = 1.0


def _flat(name, rgb, roughness):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = _principled(m)
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    return m


def _gloves_from_hands(body, arm) -> None:
    """Batting gloves: an offset shell of the hand polygons (skinned like the hands)."""
    names = {vg.index: vg.name for vg in body.vertex_groups}
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    faces = [f for f in bm.faces if _dominant(body, body.data.polygons[f.index], names) in HAND_BONES]
    keep = set(faces)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f not in keep], context="FACES")
    for v in bm.verts:
        v.co += v.normal * 0.012
    data = bpy.data.meshes.new("BatterGloves")
    bm.to_mesh(data)
    bm.free()
    gloves = bpy.data.objects.new("BatterGloves", data)
    bpy.context.scene.collection.objects.link(gloves)
    gloves.matrix_world = body.matrix_world
    for vg in body.vertex_groups:  # same order: the bmesh deform layer keeps the hand weights by group index
        gloves.vertex_groups.new(name=vg.name)
    gloves.data.materials.clear()
    gloves.data.materials.append(_flat("Batter_Gloves", (0.93, 0.93, 0.92), 0.7))
    _rebind(gloves, arm)


def _navy():
    return next((m for m in bpy.data.materials if m.name == "Batter_PadStraps"), None) or _flat("Batter_PadStraps", (0.04, 0.07, 0.16), 0.5)


def _glove_rolls(arm, joints) -> None:
    """Graphics V2: batting-glove finger rolls (padded tubes along each finger and thumb segment, white with a navy
    roll on the back of the hand), each bound to its own finger bone so the glove bends with the grip. The glove
    shell alone read as a smooth white / orange blob."""
    white = next((m for m in bpy.data.materials if m.name == "Batter_Gloves"), None) or _flat("Batter_Gloves", (0.93, 0.93, 0.92), 0.7)
    navy = _navy()  # shared with the pad straps (material budget: 12 per character)
    parts = []
    for s in "lr":
        for f, r in (("index", 0.0115), ("middle", 0.012), ("ring", 0.0115), ("pinky", 0.0105), ("thumb", 0.0125)):
            for n in (1, 2, 3):
                bone = f"{f}_{n:02d}_{s}"
                if bone not in joints:
                    continue
                head, tail = joints[bone]
                if (tail - head).length < 0.008:
                    continue
                o = _tube(head, tail, r, 10)
                parts.append((o, white, bone))
        hb = f"hand_{s}"
        if hb in joints and f"middle_01_{s}" in joints:
            wrist, knuckle = joints[hb][0], joints[f"middle_01_{s}"][0]
            o = _tube(wrist + (knuckle - wrist) * 0.15, wrist + (knuckle - wrist) * 0.9, 0.024, 12)
            parts.append((o, navy, hb))
    if not parts:
        return
    for o, mat, bone in parts:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        o.data.materials.clear()
        o.data.materials.append(mat)
        vg = o.vertex_groups.new(name=bone)
        vg.add(range(len(o.data.vertices)), 1.0, "REPLACE")
    bpy.ops.object.select_all(action="DESELECT")
    for o, _, _ in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0][0]
    bpy.ops.object.join()
    rolls = bpy.context.view_layer.objects.active
    rolls.name = "BatterGloveRolls"
    bpy.ops.object.shade_smooth()
    _rebind(rolls, arm)


def _equipment_piece(name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(EQUIPMENT_GLB))
    new = [o for o in bpy.data.objects if o not in before]
    piece = next(o for o in new if o.name.startswith(name) and o.type == "MESH")
    for o in new:
        if o is not piece:
            bpy.data.objects.remove(o, do_unlink=True)
    world = piece.matrix_world.copy()
    piece.parent = None
    piece.matrix_world = world
    bpy.context.view_layer.objects.active = piece
    piece.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return piece


def _bind_rigid(obj, arm, bone) -> None:
    obj.vertex_groups.clear()
    vg = obj.vertex_groups.new(name=bone)
    vg.add(range(len(obj.data.vertices)), 1.0, "REPLACE")
    _rebind(obj, arm)


def _world_bounds(obj):
    pts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def _helmet(arm, body, joints) -> None:
    """Procedural cricket helmet sized to this head: a shell over the skull, a peak over the eyes, ear guards and a
    steel grille in front of the face (the equipment helmet was a small dome that sat on top like a cap)."""
    names = {vg.index: vg.name for vg in body.vertex_groups}
    head_pts = [body.matrix_world @ v.co for v in body.data.vertices
                if any(names.get(g.group) in ("Head", "head") and g.weight > 0.6 for g in v.groups)]
    lo = Vector((min(p.x for p in head_pts), min(p.y for p in head_pts), min(p.z for p in head_pts)))
    hi = Vector((max(p.x for p in head_pts), max(p.y for p in head_pts), max(p.z for p in head_pts)))
    cx, cy = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2
    half_w, half_d = (hi.x - lo.x) / 2 + 0.018, (hi.y - lo.y) / 2 + 0.02
    eyes = next((o for o in bpy.context.scene.objects if o.type == "MESH" and "high-poly" in o.name), None)
    eye_top = max((eyes.matrix_world @ v.co).z for v in eyes.data.vertices) if eyes else joints["Head"][0].z + 0.08
    brow_z = eye_top + 0.022                     # just above the eyebrows (from the eye meshes)
    top_z = hi.z + 0.02
    shell_mat = _flat("Batter_Helmet", (0.03, 0.05, 0.12), 0.35)
    steel = _flat("Batter_HelmetGrille", (0.62, 0.65, 0.70), 0.35)
    steel.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 0.8
    parts = []

    # Shell: the upper part of an ellipsoid, open below the brow at the front and lower at the back.
    base_z = brow_z - 0.015
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, location=(cx, cy + 0.008, base_z))
    shell = bpy.context.active_object
    shell.scale = (half_w, half_d, top_z - base_z)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bm = bmesh.new(); bm.from_mesh(shell.data)
    def cut_z(y):  # open at the face, lower over the temples, lowest at the back of the skull
        k = min(1.0, max(0.0, (y - (cy - half_d * 0.4)) / (half_d * 1.2)))
        return brow_z - 0.012 - 0.09 * k
    kill = [v for v in bm.verts if (shell.matrix_world @ v.co).z < cut_z((shell.matrix_world @ v.co).y)]
    bmesh.ops.delete(bm, geom=kill, context="VERTS")
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.012)
    bm.to_mesh(shell.data); bm.free()
    parts.append((shell, shell_mat))

    # Peak: a thin curved plate jutting forward over the eyes.
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1.0, depth=0.008, location=(cx, cy - half_d + 0.02, brow_z + 0.006))
    peak = bpy.context.active_object
    peak.scale = (half_w * 0.92, 0.065, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bm = bmesh.new(); bm.from_mesh(peak.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if (peak.matrix_world @ v.co).y > cy - half_d + 0.02], context="VERTS")
    bm.to_mesh(peak.data); bm.free()
    peak.rotation_euler = (-0.18, 0, 0)
    parts.append((peak, shell_mat))

    # Ear guards: flattened discs over the ears.
    for side in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.045, depth=0.014, location=(cx + side * (half_w - 0.004), cy + 0.005, brow_z - 0.045),
                                            rotation=(0, 1.5708, 0))
        parts.append((bpy.context.active_object, shell_mat))

    # Grille: two horizontal bars across the face and a vertical centre bar, on stays from the shell's sides.
    face_y = lo.y - 0.045
    def bar(p0, p1, r=0.0045):
        d = Vector(p1) - Vector(p0)
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=r, depth=d.length, location=((Vector(p0) + Vector(p1)) / 2))
        o = bpy.context.active_object
        o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
        parts.append((o, steel))
    gw = half_w * 0.86
    for z in (brow_z - 0.035, brow_z - 0.062, brow_z - 0.09, brow_z - 0.118):  # titanium grille: four bars
        bar((cx - gw, face_y + 0.035, z), (cx - gw * 0.55, face_y, z), 0.0038)
        bar((cx - gw * 0.55, face_y, z), (cx + gw * 0.55, face_y, z), 0.0038)
        bar((cx + gw * 0.55, face_y, z), (cx + gw, face_y + 0.035, z), 0.0038)
    for x in (-0.22, 0.0, 0.22):
        bar((cx + gw * x, face_y, brow_z - 0.01), (cx + gw * x, face_y, brow_z - 0.125), 0.0038)
    for side in (-1, 1):
        bar((cx + side * gw, face_y + 0.035, brow_z - 0.01), (cx + side * gw, face_y + 0.035, brow_z - 0.105))

    for o, mat in parts:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        o.data.materials.clear()
        o.data.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    for o, _ in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0][0]
    bpy.ops.object.join()
    helmet = bpy.context.view_layer.objects.active
    helmet.name = "BatterHelmet"
    bpy.ops.object.shade_smooth()
    _bind_rigid(helmet, arm, "Head")


def _tube(p0, p1, r, verts=10):
    """A capped cylinder from p0 to p1 (world), returned as a new mesh object."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d.length, location=(p0 + p1) / 2)
    o = bpy.context.active_object
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    return o


def _pads(arm, joints) -> None:
    """Graphics V2 batting pads, modelled on modern cricket pads (the old ones were stacked cylinders): seven vertical
    cane rolls over the shin, a three-roll knee section, a thigh section, side wings and three navy straps behind the
    calf. Each pad follows its own shin (knee -> ankle) and is bound to the calf bone."""
    import math
    white = _flat("Batter_Pads", (0.95, 0.95, 0.93), 0.62)
    navy = _navy()
    for side in "rl":
        knee, ankle = joints[f"calf_{side}"][0], joints[f"foot_{side}"][0]
        up = (knee - ankle).normalized()
        front = Vector((0, -1, 0))
        front = (front - up * front.dot(up)).normalized()
        right = up.cross(front).normalized()
        R = 0.060  # cane rolls sit on the shin (0.074 floated ~3 cm in front of the leg in the side view)
        ring = lambda c, a, r: c + front * (math.cos(a) * r) + right * (math.sin(a) * r)
        parts = []
        bottom = ankle - up * 0.035 + front * 0.012         # over the instep
        roll_lo = knee + up * 0.10  # the cane rolls run straight through the knee (real pads), not stopping under rings
        for k in range(7):                                  # shin cane rolls
            a = (k - 3) / 3 * 1.15
            parts.append((_tube(ring(bottom, a, R + 0.004), ring(roll_lo, a, R + 0.004), 0.0225), white))  # fat cane rolls: depth in profile
        for h in (0.035,):                                  # ONE knee bolster (three stacked rings read as doughnuts)
            c = knee + up * h
            pts = [ring(c, -1.35 + 2.7 * i / 8, R + 0.014) for i in range(9)]
            for i in range(8):
                parts.append((_tube(pts[i], pts[i + 1], 0.03, 8), white))
        top = knee + up * 0.21
        for k in range(5):                                  # thigh section
            a = (k - 2) / 2 * 0.8
            parts.append((_tube(ring(knee + up * 0.12, a, R + 0.006), ring(top, a, R + 0.006), 0.021), white))
        for sgn in (-1, 1):                                 # side wings
            a = sgn * 1.55
            parts.append((_tube(ring(bottom + up * 0.06, a, R), ring(knee + up * 0.1, a, R), 0.019), white))
        for h in (0.07, 0.27, 0.46):                        # straps behind the calf
            c = ankle + up * h
            pts = [ring(c, 1.55 + (2 * math.pi - 3.1) * i / 8, 0.058) for i in range(9)]
            for i in range(8):
                parts.append((_tube(pts[i], pts[i + 1], 0.006, 6), navy))
        for o, mat in parts:
            bpy.context.view_layer.objects.active = o
            o.select_set(True)
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            o.data.materials.clear()
            o.data.materials.append(mat)
        bpy.ops.object.select_all(action="DESELECT")
        for o, _ in parts:
            o.select_set(True)
        bpy.context.view_layer.objects.active = parts[0][0]
        bpy.ops.object.join()
        pad = bpy.context.view_layer.objects.active
        bpy.ops.object.shade_smooth()
        _bind_rigid(pad, arm, f"calf_{side}")
        pad.name = f"BatterPad_{side}"


def _cap_textures() -> None:
    for image in bpy.data.images:
        w, h = image.size
        if image.users and max(w, h) > TEXTURE_LIMIT:
            k = TEXTURE_LIMIT / max(w, h)
            image.scale(max(1, round(w * k)), max(1, round(h * k)))


def _batting_gear(arm, body, joints, hair) -> None:
    _gloves_from_hands(body, arm)
    _glove_rolls(arm, joints)
    _helmet(arm, body, joints)
    _pads(arm, joints)


def build_scene(*, role="batter", source=BATTER_GLB, tri_targets=TRI_TARGETS, phenotype=PHENOTYPE,
                hair_candidates=(), gear=_batting_gear) -> dict:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    module = os.environ.get("CREASE_MPFB_MODULE", "bl_ext.blender_org.mpfb")
    if bpy.ops.preferences.addon_enable(module=module) != {"FINISHED"}:
        raise RuntimeError(f"Could not enable {module}")
    hair_asset = _select_hair(module, hair_candidates) if hair_candidates else None
    game_arm, old_meshes, joints = _import_game_rig(source)
    basemesh = _make_human(module, phenotype, hair_asset)
    mp_arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE" and o is not game_arm)
    human = [o for o in bpy.context.scene.objects if o.type == "MESH" and o not in old_meshes]
    proxy = next((o for o in human if o is not basemesh and "male_generic" in o.name), None)
    body = proxy or basemesh
    hair = None
    if hair_asset is not None:
        stem = Path(hair_asset).stem.lower()
        hair = next((o for o in human if stem in o.name.lower() or "hair" in o.name.lower()), None)
        if hair is None:
            raise RuntimeError(f"MPFB did not attach {hair_asset}; got {[o.name for o in human]}")
    if proxy is not None:  # the proxy is the visible body; the basemesh only drives fitting
        human.remove(basemesh)
        bpy.data.objects.remove(basemesh, do_unlink=True)
    for o in human:
        bpy.context.view_layer.objects.active = o
        _collapse_shape_keys(o)
        _apply_modifiers(o, {"MASK"})  # removes the skin hidden under the clothes
    _pose_to_game_rest(mp_arm, joints)
    for o in human:
        _apply_modifiers(o, {"ARMATURE"})
    bpy.context.view_layer.objects.active = mp_arm
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    offsets = _joint_offsets(mp_arm, joints)
    for o in human:
        _displace_by_weights(o, offsets)

    # Parts, materials and budgets. The old batter's materials go too, so the new ones take the Batter_* names.
    old_materials = {m for o in old_meshes for m in o.data.materials if m}
    old_data = {o.data for o in old_meshes}
    for o in old_meshes:
        bpy.data.objects.remove(o, do_unlink=True)
    for d in old_data:
        if d.users == 0:
            bpy.data.meshes.remove(d)
    for m in old_materials:
        if m.users == 0:
            bpy.data.materials.remove(m)
    for o in human:
        kind = ("hair" if o is hair else "clothes" if "casualsuit" in o.name else
                "shoes" if "shoes" in o.name else "eyes" if "high-poly" in o.name else
                "body" if o is body else "other")
        if kind in tri_targets:
            _decimate(o, tri_targets[kind])
        if kind == "clothes":
            shirt = o.data.materials[0]
            shirt.name = "Batter_KitWhite"
            _cream_texture(shirt, CREAM)
            trousers = shirt.copy()
            trousers.name = "Batter_Trousers"
            o.data.materials.append(trousers)
            names = {vg.index: _game_name(vg.name) for vg in o.vertex_groups}
            for poly in o.data.polygons:
                if _dominant(o, poly, names) in TROUSER_BONES:
                    poly.material_index = 1
        elif kind == "shoes":
            o.data.materials[0].name = "Batter_Shoes"
        elif kind == "hair":
            materials = [m for m in o.data.materials if m is not None]
            if not materials:
                raise RuntimeError(f"MPFB attached {hair_asset} without a hair material")
            for m in materials:
                m.name = "Batter_Hair"
                _darken_hair(m)
        elif kind == "body":
            skin_mat = o.data.materials[0]
            skin_mat.name = "Batter_Skin"
            # A light tan: the light-skinned texture read washed out under the game's sun and exposure.
            bsdf = _principled(skin_mat)
            link = next((l for l in skin_mat.node_tree.links if l.to_socket == bsdf.inputs["Base Color"]), None) if bsdf else None
            if link is not None:
                mix = skin_mat.node_tree.nodes.new("ShaderNodeMix")
                mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs["Factor"].default_value = 1.0
                mix.inputs["B"].default_value = (*SKIN_TINT, 1.0)
                skin_mat.node_tree.links.new(link.from_socket, mix.inputs["A"])
                skin_mat.node_tree.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    for o in human:
        for m in o.data.materials:
            if m:
                _fix_alpha(m, cutout=(o is hair or "eyebrow" in o.name or "eyelash" in o.name),
                           use_diffuse_alpha=o is hair)
        _rebind(o, game_arm)
    if gear is not None:
        gear(game_arm, body, joints, hair)
    from hq_tailoring import tailor
    tailor(role, game_arm, body, joints, next(o for o in human if "casualsuit" in o.name))
    mp_arm_data = mp_arm.data
    bpy.data.objects.remove(mp_arm, do_unlink=True)
    bpy.data.armatures.remove(mp_arm_data)
    # Anything not skinned to the game armature (e.g. a stray helper primitive) does not belong in the character.
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH" and not any(m.type == "ARMATURE" and m.object == game_arm for m in o.modifiers):
            bpy.data.objects.remove(o, do_unlink=True)
    _cap_textures()
    tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH"}
    return {"tris": tris, "total_tris": sum(tris.values()), "hair_asset": hair_asset,
            "offsets_cm": {k: round(v.length * 100, 1) for k, v in offsets.items()}}


def _preview(outdir: str, views=None, prefix="") -> None:
    """Render the finished character at rest with its exported materials."""
    os.makedirs(outdir, exist_ok=True)
    for o in bpy.context.scene.objects:
        if o.type == "ARMATURE":
            o.data.pose_position = "REST"
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"  # Graphics V2: true materials (Workbench showed flat colours as grey)
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    world = scene.world or bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.55, 0.62, 0.72, 1.0)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
    sun = bpy.data.objects.new("PreviewSun", bpy.data.lights.new("PreviewSun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (0.9, 0.2, -0.6)
    scene.collection.objects.link(sun)
    scene.render.resolution_x, scene.render.resolution_y = 700, 1000
    scene.render.image_settings.file_format = "PNG"
    cam = bpy.data.objects.new("PreviewCam", bpy.data.cameras.new("PreviewCam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    if views is None:
        views = [("front", (0, -4.2, 1.0), 1.0), ("side", (4.2, 0, 1.0), 1.0), ("back", (0, 4.2, 1.0), 1.0),
                 ("face", (0, -1.0, 1.62), 1.62)]
    for tag, pos, target in views:
        cam.location = Vector(pos)
        cam.rotation_euler = (Vector((0, 0, target)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(outdir, f"{prefix}{tag}.png")
        if bpy.ops.render.render(write_still=True) != {"FINISHED"}:
            raise RuntimeError(f"Could not render {scene.render.filepath}")
    bpy.data.objects.remove(cam, do_unlink=True)


def build():
    report = build_scene()
    out = export_scene_glb(BATTER_GLB, export_animations=True, export_apply=False)
    if os.environ.get("CREASE_PREVIEW"):  # after the export: the preview switches the armature to its rest pose
        _preview(os.environ["CREASE_PREVIEW"])
    upsert_manifest_entry(
        "batter", out, category="character", author="MakeHuman (CC0 system assets), Quaternius (rig) and CREASE project",
        license="CC0-1.0", source_url="https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html",
        format="GLB", modifications=(
            "MakeHuman (MPFB) body, face, eyes, eyebrows, eyelashes and clothing (CC0 system assets) fitted to the game's "
            "batter rig; clothing recoloured to cricket cream; gloves from the hands; equipment helmet and pads bound to "
            f"the Head / calf bones; high-detail mesh budgets; textures capped at {TEXTURE_LIMIT} px"),
        status="built by headless Blender harness (human_batter step), structurally verified",
        license_url="https://creativecommons.org/publicdomain/zero/1.0/", license_path=CC0_LICENSE_PATH)
    print("[human_batter]", report)
    return [out]


if __name__ == "__main__":
    build()
