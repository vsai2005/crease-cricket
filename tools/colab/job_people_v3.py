"""Build, bake, and compress the People V3 assets on the Colab VM."""

import json
from math import isclose
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

# The Colab launcher runs a copy of this file from /content/job.py and uploads tools/ separately.
sys.path.insert(0, "/content/game/tools/colab")
from animation_job import BLENDER, GLTF_TRANSFORM, OUT, ROOT
from bowler_asset import read_glb
from job_human_g4a import ensure_mpfb

ASSETS = ROOT / "public/assets"
BUILD_STEPS = ["characters", "rig", "animations", "equipment", "human_batter", "human_players", "lod"]
BAKERS = {"batter": "anim_bat", "bowler": "anim_bowl", "fielder": "anim_field", "umpire": "anim_umpire"}
CHARACTERS = ("batter", "bowler", "fielder", "fielder_lod", "umpire")

# The first three lists mirror tests/assets.test.ts (the Colab upload does not include tests/).
# The umpire list comes from job_umpclips.py. The shared fielder LOD uses fielder.glb's clips in game.
EXPECTED_CLIPS = {
    "batter": ("Stance", "Shot_straight", "Shot_cover", "Shot_pull", "Shot_sweep", "Shot_defend", "Shot_loft"),
    "bowler": ("RunUp", "Bowl", "Bowl_Spin"),
    "fielder": ("Field_Ready", "Field_Walk", "Field_Run", "Field_Pickup", "Field_Throw", "Field_Catch", "Field_Dive",
                "Keep_Crouch", "Keep_Rise", "Keep_Take", "Keep_DiveR", "Keep_DiveL", "Keep_Stump"),
    "fielder_lod": (),
    "umpire": ("Ump_Stand", "Ump_Watch", "Ump_Out", "Ump_Four", "Ump_Six", "Ump_Wide", "Ump_NoBall"),
    "equipment": (),
}
REQUIRED_MATERIALS = {
    "Batter": ("KitWhite", "Trousers", "Shoes", "Gloves", "Pads", "Helmet"),
    "Bowler": ("KitWhite", "Trousers", "Shoes", "Hair"),
    "Fielder": ("TeamKit", "Trousers", "Shoes", "Cap", "Hair"),
    "Umpire": ("Shirt", "Trousers", "Shoes", "Hat", "HatBand", "Hair"),
}
REQUIRED_NODES = {"Socket_BatGrip", "Socket_BatGrip_L", "Socket_Ball", "Socket_Helmet", "Root_Motion"}
IDENTITY = {
    "translation": (0, 0, 0), "scale": (1, 1, 1), "rotation": (0, 0, 0, 1),
    "matrix": (1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
}


def blender(label, expr, marker=None):
    print(f"[people_v3] {label}", flush=True)
    paths = [str(ROOT / directory) for directory in ("tools/cricket", "tools", "")]
    bootstrap = f"import sys; sys.dont_write_bytecode = True; sys.path[:0] = {paths!r}; "
    env = os.environ.copy()
    env.pop("CREASE_PREVIEW", None)
    result = subprocess.run(
        [BLENDER, "-b", "--factory-startup", "--python-exit-code", "1", "--python-expr", bootstrap + expr],
        cwd=ROOT, env=env, capture_output=True, text=True,
    )
    if result.returncode or (marker is not None and marker not in result.stdout):
        print(result.stdout[-6000:], result.stderr[-6000:], flush=True)
        raise RuntimeError(f"{label} failed (Blender exit {result.returncode})")
    for line in result.stdout.splitlines():
        if line.startswith(("[build_all]", "[human_", "[anim_")):
            print(line, flush=True)
    return result.stdout


def check_clips(path, document):
    clips = [clip["name"] for clip in document.get("animations", [])]
    expected = EXPECTED_CLIPS[path.stem]
    if sorted(clips) != sorted(expected):
        raise RuntimeError(f"{path.name}: expected clips {expected}, found {clips}")
    return clips


def joint_names(document):
    nodes = document["nodes"]
    return {nodes[index]["name"] for skin in document.get("skins", []) for index in skin["joints"]}


def asset_report(path, hair_asset=None, source_joints=None):
    document = read_glb(path)
    clips = check_clips(path, document)
    materials = {material["name"]: material for material in document["materials"]}
    if any(material.get("alphaMode") == "BLEND" for material in materials.values()):
        raise RuntimeError(f"{path.name}: contains an alpha BLEND material")

    accessors = document["accessors"]
    mesh_triangles, bounds = [], []
    for mesh in document["meshes"]:
        triangles = 0
        for primitive in mesh["primitives"]:
            positions = accessors[primitive["attributes"]["POSITION"]]
            index = primitive.get("indices")
            count = positions["count"] if index is None else accessors[index]["count"]
            if primitive.get("mode", 4) != 4 or count % 3:
                raise RuntimeError(f"{path.name}: expected triangle primitives")
            triangles += count // 3
            bounds.append((positions["min"][1], positions["max"][1]))
        mesh_triangles.append(triangles)
    mesh_nodes = [node for node in document["nodes"] if "mesh" in node]
    triangles = sum(mesh_triangles[node["mesh"]] for node in mesh_nodes)

    if path.stem in CHARACTERS:
        prefix = path.stem.split("_")[0].title()
        missing = {f"{prefix}_{name}" for name in REQUIRED_MATERIALS[prefix]} - materials.keys()
        if missing or len(document["materials"]) > 20:
            raise RuntimeError(f"{path.name}: missing materials {sorted(missing)} or exceeded the material budget")
        if hair_asset and materials[f"{prefix}_Hair"].get("alphaMode") != "MASK":
            raise RuntimeError(f"{path.name}: {prefix}_Hair must use alpha MASK")
        budget = 120_000 if path.stem == "batter" else 80_000
        if not 0 < triangles <= budget or sum(mesh_triangles) > budget:
            raise RuntimeError(f"{path.name}: {triangles} node triangles, {sum(mesh_triangles)} mesh triangles, budget {budget}")

        joints = joint_names(document)
        missing_nodes = REQUIRED_NODES - {node.get("name") for node in document["nodes"]}
        if missing_nodes or len(joints) < 65 or joints != source_joints:
            raise RuntimeError(f"{path.name}: changed skin joints or missing rig nodes {sorted(missing_nodes)}")
        for node in mesh_nodes:
            for key, identity in IDENTITY.items():
                values = node.get(key, identity)
                if not all(isclose(value, target, abs_tol=1e-5) for value, target in zip(values, identity)):
                    raise RuntimeError(f"{path.name}: mesh node {node.get('name')} has nonidentity {key}")
        floor = min(lo for lo, _ in bounds)
        height = max(hi for _, hi in bounds) - floor
        if abs(floor) > 0.05 or abs(height - 1.80) > 0.05:
            raise RuntimeError(f"{path.name}: ground {floor:.4f} m, height {height:.4f} m")

        images = document.get("images", [])
        if ("KHR_texture_basisu" not in document.get("extensionsRequired", []) or not images
                or any(image.get("mimeType") != "image/ktx2" for image in images)):
            raise RuntimeError(f"{path.name}: expected embedded KTX2 textures")

    return {"triangles": triangles, "materials": sorted(materials), "clips": clips, "hair_asset": hair_asset}


def compress(source, output, intermediate):
    print(f"[people_v3] Compressing {source.name}", flush=True)
    subprocess.run([
        GLTF_TRANSFORM, "uastc", str(source), str(intermediate),
        "--slots", "{normalTexture,occlusionTexture,metallicRoughnessTexture}", "--level", "2", "--zstd", "18",
    ], check=True)
    subprocess.run([
        GLTF_TRANSFORM, "etc1s", str(intermediate), str(output),
        "--slots", "{baseColorTexture,emissiveTexture}", "--quality", "160",
    ], check=True)


def main():
    OUT.mkdir(exist_ok=True)
    ensure_mpfb()
    log = blender("Build character meshes and equipment", f"import build_all; build_all.run_all({BUILD_STEPS!r})")
    hair_assets = {}
    for role in ("bowler", "fielder", "umpire"):
        marker = f"[human_players] {role}: "
        details = next((json.loads(line[len(marker):]) for line in log.splitlines() if line.startswith(marker)), {})
        if not details.get("hair_asset"):
            raise RuntimeError(f"{role}: MakeHuman build did not report a hair asset")
        hair_assets[role] = details["hair_asset"]
    hair_assets["fielder_lod"] = hair_assets["fielder"]

    source_joints = {role: joint_names(read_glb(ASSETS / f"{role}.glb")) for role in CHARACTERS}
    for role, module in BAKERS.items():
        blender(f"Bake {role} clips", f"import {module}; {module}.build()", marker=f"[{module}] baked")
        path = ASSETS / f"{role}.glb"
        check_clips(path, read_glb(path))

    report = {}
    with TemporaryDirectory(prefix="people_v3_") as temporary:
        for role in CHARACTERS:
            name = f"{role}.glb"
            output = OUT / name
            compress(ASSETS / name, output, Path(temporary) / name)
            report[name] = asset_report(output, hair_assets.get(role), source_joints[role])
    equipment = OUT / "equipment.glb"
    shutil.copyfile(ASSETS / equipment.name, equipment)
    report[equipment.name] = asset_report(equipment)

    previews = []
    if os.environ.get("PEOPLE_V3_PREVIEWS", "1") != "0":
        preview_dir = OUT / "prev_people"
        blender("Render Cycles previews", f"import human_players; human_players.render_previews({str(preview_dir)!r})")
        for role in ("bowler", "fielder", "umpire"):
            for view in ("front", "three_quarter", "face"):
                image = preview_dir / f"{role}_{view}.png"
                with image.open("rb") as stream:
                    if stream.read(8) != b"\x89PNG\r\n\x1a\n":
                        raise RuntimeError(f"Invalid preview image: {image}")
                previews.append(image.relative_to(OUT).as_posix())

    report_name = "people_v3_report.json"
    (OUT / report_name).write_text(json.dumps({"glbs": report}, indent=2) + "\n", encoding="utf-8")
    files = [*report, report_name, *previews]
    (OUT / "files.txt").write_text("\n".join(files) + "\n", encoding="utf-8")
    print(f"[people_v3] Wrote {len(report)} GLBs, {len(previews)} previews, and {report_name}", flush=True)


if __name__ == "__main__":
    main()
