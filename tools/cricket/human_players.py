"""Graphics V2: MakeHuman (MPFB, CC0) bowler and fielder on the game's rig, built like the batter (human_batter.py).

The bowler and fielders were the Quaternius "superhero" body, which looked toy-like next to the MakeHuman batter.
This step reuses the batter's fitting (human pose -> game rest pose, joint offsets, MPFB game_engine weights) for
each role's own GLB, dresses them in cricket whites (no pads / helmet / gloves), gives the fielder a navy cap, keeps
the material names the game and tests use (Bowler_* / Fielder_*), and decimates to the 25k character budget.
Run after characters / rig / animations (on Colab: tools/colab/job_all.py with STEPS including human_players).
"""
from __future__ import annotations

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
# 25k character budget (tests/assets.test.ts MAX_CHARACTER_TRIANGLES): body 13k, clothes 6k, shoes 1.2k, eyes 0.6k.
TRI_TARGETS = {"body": 13000, "clothes": 6000, "shoes": 1200, "eyes": 600}


def _cap(arm, body, joints) -> None:
    """A navy cricket cap: the upper skull shell and a forward peak, bound to the head."""
    names = {vg.index: vg.name for vg in body.vertex_groups}
    pts = [body.matrix_world @ v.co for v in body.data.vertices
           if any(names.get(g.group) in ("Head", "head") and g.weight > 0.6 for g in v.groups)]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    cx, cy = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2
    hw, hd = (hi.x - lo.x) / 2 + 0.008, (hi.y - lo.y) / 2 + 0.008
    base = lo.z + (hi.z - lo.z) * 0.62
    mat = hb._flat("Fielder_Cap", (0.03, 0.05, 0.12), 0.8)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, location=(cx, cy, base))
    shell = bpy.context.active_object
    shell.scale = (hw, hd, hi.z + 0.012 - base)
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


def _hat(arm, body, joints) -> None:
    """An umpire's wide-brim white hat: a crown over the skull and a full round brim, bound to the head."""
    names = {vg.index: vg.name for vg in body.vertex_groups}
    pts = [body.matrix_world @ v.co for v in body.data.vertices
           if any(names.get(g.group) in ("Head", "head") and g.weight > 0.6 for g in v.groups)]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    cx, cy = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2
    hw, hd = (hi.x - lo.x) / 2 + 0.012, (hi.y - lo.y) / 2 + 0.012
    base = lo.z + (hi.z - lo.z) * 0.66
    mat = hb._flat("Umpire_Hat", (0.92, 0.91, 0.86), 0.85)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1.0, depth=hi.z + 0.03 - base, location=(cx, cy, (base + hi.z + 0.03) / 2))
    crown = bpy.context.active_object
    crown.scale = (hw, hd, 1.0)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=1.0, depth=0.008, location=(cx, cy, base + 0.004))
    brim = bpy.context.active_object
    brim.scale = (hw + 0.07, hd + 0.07, 1.0)
    for o in (crown, brim):
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        o.data.materials.clear(); o.data.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    crown.select_set(True); brim.select_set(True)
    bpy.context.view_layer.objects.active = crown
    bpy.ops.object.join()
    hat = bpy.context.view_layer.objects.active
    hat.name = "UmpireHat"
    hb._bind_rigid(hat, arm, "Head")


def _build_role(role: str):
    cfg = ROLES[role]
    saved = {k: getattr(hb, k) for k in ("BATTER_GLB", "TRI_TARGETS", "PHENOTYPE", "_gloves_from_hands", "_glove_rolls", "_helmet", "_pads")}
    try:
        hb.BATTER_GLB = PUBLIC_ASSETS_DIR / cfg["file"]
        hb.TRI_TARGETS = TRI_TARGETS
        # Taller than the batter build (1.74 m without a helmet): the game rig and the asset test use 1.80 m.
        hb.PHENOTYPE = {**hb.PHENOTYPE, "height": 0.62}
        hb._gloves_from_hands = lambda *a, **k: None
        hb._glove_rolls = lambda *a, **k: None
        hb._pads = lambda *a, **k: None
        hb._helmet = _cap if cfg["cap"] else _hat if cfg.get("hat") else (lambda *a, **k: None)
        report = hb.build_scene()
    finally:
        for k, v in saved.items():
            setattr(hb, k, v)
    for m in bpy.data.materials:
        if m.name.startswith("Batter_"):
            rest = m.name[len("Batter_"):]
            if rest == "KitWhite":
                rest = cfg["shirt"]
            m.name = f"{cfg['prefix']}_{rest}"
    out = export_scene_glb(PUBLIC_ASSETS_DIR / cfg.get("out", cfg["file"]), export_animations=True, export_apply=False)
    print(f"[human_players] {role}: total_tris {report['total_tris']}")
    return out


def build():
    return [_build_role(r) for r in ROLES]


if __name__ == "__main__":
    build()
