"""Fit high-detail CC0 MakeHuman players and umpire to the existing game rigs."""
from __future__ import annotations

import json
from math import cos, pi, sin, tau

import bmesh
import bpy
from mathutils import Vector

try:
    from tools.cricket import human_batter as hb
    from tools.cricket.common import PUBLIC_ASSETS_DIR, export_scene_glb
except ModuleNotFoundError:
    import human_batter as hb
    from common import PUBLIC_ASSETS_DIR, export_scene_glb

ROLES = {
    "bowler": {"file": "bowler.glb", "prefix": "Bowler", "shirt": "KitWhite", "cap": False},
    "fielder": {"file": "fielder.glb", "prefix": "Fielder", "shirt": "TeamKit", "cap": True},
    # Umpires (Graphics V2): fitted on the fielder skeleton, light shirt, dark trousers (tinted in game), wide-brim hat.
    "umpire": {"file": "fielder.glb", "out": "umpire.glb", "prefix": "Umpire", "shirt": "Shirt", "cap": False, "hat": True},
}
# Leave room for the full-resolution body and headwear within the 80k character budget.
TRI_TARGETS = {"clothes": 25000, "shoes": 6000, "eyes": 3000, "hair": 15000}
HAIR_CANDIDATES = (
    "short02/short02.mhclo",
    "short04/short04.mhclo",
    "short01/short01.mhclo",
    "short03/short03.mhclo",
)


def _head_bounds(body):
    names = {vg.index: vg.name for vg in body.vertex_groups}
    pts = [body.matrix_world @ v.co for v in body.data.vertices
           if any(names.get(g.group) in ("Head", "head") and g.weight > 0.6 for g in v.groups)]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def _cap(arm, body, joints, hair) -> None:
    """Fit the navy cap to the skull, then trim the hair under its crown."""
    lo, hi = _head_bounds(body)
    cx, cy = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2
    hw, hd = (hi.x - lo.x) / 2 + 0.008, (hi.y - lo.y) / 2 + 0.008
    base = lo.z + (hi.z - lo.z) * 0.62
    rise = hi.z + 0.012 - base
    if hair is not None:
        bm = bmesh.new()
        bm.from_mesh(hair.data)
        covered, protruding = [], []
        for face in bm.faces:
            center = hair.matrix_world @ face.calc_center_median()
            if center.z < base:
                continue
            footprint = ((center.x - cx) / hw) ** 2 + ((center.y - cy) / hd) ** 2
            if footprint + ((center.z - base) / rise) ** 2 <= 1:
                covered.append(face)
            elif footprint <= 1.15:
                protruding.append(face)
        if protruding:
            # Keep the fringe below the cap. If the proxy has no fringe, leave concealed cards in place.
            faces = covered + protruding
            if len(faces) == len(bm.faces):
                faces = protruding
            bmesh.ops.delete(bm, geom=faces, context="FACES")
            bm.to_mesh(hair.data)
        bm.free()
    mat = hb._flat("Fielder_Cap", (0.03, 0.05, 0.12), 0.8)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, location=(cx, cy, base))
    shell = bpy.context.active_object
    shell.scale = (hw, hd, rise)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bm = bmesh.new(); bm.from_mesh(shell.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.0005], context="VERTS")
    bm.to_mesh(shell.data); bm.free()
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=1.0, depth=0.006, location=(cx, cy - hd + 0.01, base + 0.004))
    peak = bpy.context.active_object
    peak.scale = (hw * 0.85, 0.075, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bm = bmesh.new(); bm.from_mesh(peak.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if (peak.matrix_world @ v.co).y > cy - hd + 0.01], context="VERTS")
    bm.to_mesh(peak.data); bm.free()
    for o in (shell, peak):
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        o.data.materials.clear(); o.data.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    shell.select_set(True); peak.select_set(True)
    bpy.context.view_layer.objects.active = shell
    bpy.ops.object.join()
    cap = bpy.context.view_layer.objects.active
    cap.name = "FielderCap"
    bpy.ops.object.shade_smooth()
    hb._bind_rigid(cap, arm, "Head")


def _hat(arm, body, joints, hair) -> None:
    """Build the thick, drooping brim, raised band and rounded crown as one mesh."""
    lo, hi = _head_bounds(body)
    cx, cy = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2
    hw, hd = (hi.x - lo.x) / 2 + 0.012, (hi.y - lo.y) / 2 + 0.012
    base = lo.z + (hi.z - lo.z) * 0.66
    top = hi.z + 0.065
    segments = 64
    angles = [tau * i / segments for i in range(segments)]
    vertices, faces, material_indices = [], [], []

    def add_ring(rx, ry, z, material=0):
        start = len(vertices)
        vertices.extend((cx + rx * cos(a), cy + ry * sin(a), z) for a in angles)
        if start:
            for i in range(segments):
                j = (i + 1) % segments
                faces.append((start - segments + i, start - segments + j, start + j, start + i))
                material_indices.append(material)

    # Trace the underside outwards and the top back inwards, rounding the rim between them.
    for thickness, fractions in ((-0.005, (0, 0.25, 0.5, 0.75, 0.98)),
                                 (0, (0.98, 0.75, 0.5, 0.25, 0))):
        for f in fractions:
            add_ring(hw + 0.07 * f, hd + 0.07 * f, base - 0.015 * f * f + thickness)
        if thickness < 0:
            add_ring(hw + 0.07, hd + 0.07, base - 0.015 - 0.0025)

    crown_base = base + 0.012
    add_ring(hw + 0.002, hd + 0.002, base + 0.002, material=1)
    add_ring(hw + 0.002, hd + 0.002, crown_base - 0.002, material=1)
    add_ring(hw, hd, crown_base, material=1)
    for i in range(1, 13):
        angle = pi * i / 26
        radius = cos(angle) * (1 - 0.08 * sin(angle))
        add_ring(hw * radius, hd * radius, crown_base + (top - crown_base) * sin(angle))
    pole = len(vertices)
    vertices.append((cx, cy, top))
    for i in range(segments):
        faces.append((pole - segments + i, pole - segments + (i + 1) % segments, pole))
        material_indices.append(0)

    mesh = bpy.data.meshes.new("UmpireHat")
    mesh.from_pydata(vertices, [], faces)
    mesh.materials.append(hb._flat("Umpire_Hat", (0.92, 0.91, 0.86), 0.85))
    mesh.materials.append(hb._flat("Umpire_HatBand", (0.025, 0.022, 0.020), 0.85))
    for polygon, material in zip(mesh.polygons, material_indices):
        polygon.material_index = material
        polygon.use_smooth = True
    hat = bpy.data.objects.new("UmpireHat", mesh)
    bpy.context.scene.collection.objects.link(hat)
    hb._bind_rigid(hat, arm, "Head")


def _build_role(role: str):
    cfg = ROLES[role]
    report = hb.build_scene(
        role=role, source=PUBLIC_ASSETS_DIR / cfg["file"], tri_targets=TRI_TARGETS,
        phenotype={**hb.PHENOTYPE, "height": 0.62,
                   "age": {"umpire": .69, "fielder": .46, "bowler": .42}[role],
                   "muscle": {"umpire": .43, "fielder": .64, "bowler": .77}[role],
                   "weight": {"umpire": .59, "fielder": .52, "bowler": .46}[role]}, hair_candidates=HAIR_CANDIDATES,
        gear=_cap if cfg["cap"] else _hat if cfg.get("hat") else None,
    )
    for m in bpy.data.materials:
        if m.name.startswith("Batter_"):
            rest = m.name[len("Batter_"):]
            if rest == "KitWhite":
                rest = cfg["shirt"]
            m.name = f"{cfg['prefix']}_{rest}"
    out = export_scene_glb(PUBLIC_ASSETS_DIR / cfg.get("out", cfg["file"]), export_animations=True, export_apply=False)
    details = {"triangles": report["total_tris"], "hair_asset": report["hair_asset"]}
    print(f"[human_players] {role}: {json.dumps(details)}", flush=True)
    return out


def build():
    return [_build_role(r) for r in ROLES]


def render_previews(outdir: str) -> None:
    for role, config in ROLES.items():
        source = PUBLIC_ASSETS_DIR / config.get("out", config["file"])
        bpy.ops.wm.read_factory_settings(use_empty=True)
        if bpy.ops.import_scene.gltf(filepath=str(source)) != {"FINISHED"}:
            raise RuntimeError(f"Could not import {source} for previews")
        views = [("front", (0, -4.2, 0.92), 0.92), ("three_quarter", (2.5, -3.4, 1.25), 0.92),
                 ("face", (0, -1.1, 1.66), 1.66)]
        hb._preview(outdir, views, prefix=f"{role}_")


if __name__ == "__main__":
    build()
