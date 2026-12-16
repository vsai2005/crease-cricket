"""Build fielder_lod.glb: a decimated copy of fielder.glb for distant fielders (same rig, no clips)."""

from __future__ import annotations

import bpy

try:
    from tools.cricket.common import ASSETS_DIR, PUBLIC_ASSETS_DIR, export_scene_glb, upsert_manifest_entry
except ImportError:
    from common import ASSETS_DIR, PUBLIC_ASSETS_DIR, export_scene_glb, upsert_manifest_entry

RATIO = 0.3


def build() -> list:
    source = PUBLIC_ASSETS_DIR / "fielder.glb"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    status = bpy.ops.import_scene.gltf(filepath=str(source))
    if status != {"FINISHED"}:
        raise RuntimeError(f"Failed to import {source}")
    # The high-resolution fielder doubles as keeper. His gloves and guards
    # must never be inherited by the nine unpadded outfielders.
    for obj in list(bpy.context.scene.objects):
        if obj.type == "MESH" and obj.name.startswith(("FielderTailoring", "BatterGlove")):
            bpy.data.objects.remove(obj, do_unlink=True)
    before = after = 0
    for obj in [o for o in bpy.context.scene.objects if o.type == "MESH" and o.find_armature() is not None]:
        polys = len(obj.data.polygons)
        if polys < 3000:  # keep face/eye meshes; decimate the body and kit
            continue
        before += polys
        bpy.context.view_layer.objects.active = obj
        for other in bpy.context.scene.objects:
            other.select_set(other == obj)
        modifier = obj.modifiers.new("lod", "DECIMATE")
        modifier.ratio = RATIO
        modifier.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=modifier.name)
        after += len(obj.data.polygons)
    print(f"[lod] body polygons {before} -> {after}")
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    for obj in bpy.context.scene.objects:
        if obj.animation_data:
            obj.animation_data_clear()
    output = PUBLIC_ASSETS_DIR / "fielder_lod.glb"
    exported = export_scene_glb(output, export_animations=False, export_apply=False)
    upsert_manifest_entry(
        "fielder-lod", exported, category="character", author="Quaternius and CREASE project", license="CC0-1.0",
        source_url="https://quaternius.com/packs/universalbasecharacters.html", format="GLB",
        modifications=f"Decimated (collapse ratio {RATIO}) copy of fielder.glb for distant fielders; same 65-joint rig, no clips",
        status="built by headless Blender harness, structurally verified",
        license_url="https://creativecommons.org/publicdomain/zero/1.0/",
        license_path=ASSETS_DIR / "licenses" / "cc0-1.0.txt",
        attribution="Quaternius Universal Base Characters", source_asset_id="quaternius-original",
    )
    return [exported]


if __name__ == "__main__":
    build()
