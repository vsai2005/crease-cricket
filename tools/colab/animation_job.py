"""VM setup and KTX2 export shared by the two character animation jobs."""
import os
from pathlib import Path
import runpy
import shutil
import subprocess

from bowler_asset import is_makehuman_bowler, read_glb, validate_bowler

ROOT = Path("/content/game")
OUT = Path("/content/out")
BLENDER = "/content/blender-5.3.0-linux-x64/blender"
GLTF_TRANSFORM = "/content/node_modules/.bin/gltf-transform"


def blender(expr, marker, preview):
    bootstrap = "import sys; sys.path[:0]=['/content/game/tools/cricket','/content/game']; "
    result = subprocess.run(
        [BLENDER, "-b", "--factory-startup", "--python-exit-code", "1", "--python-expr", bootstrap + expr],
        cwd=ROOT, env=dict(os.environ, CREASE_PREVIEW=str(preview)), capture_output=True, text=True,
    )
    print("\n".join(line for line in result.stdout.splitlines() if line.startswith(("[anim_", "[human_players]"))), flush=True)
    if result.returncode or marker not in result.stdout:
        print(result.stdout[-3000:], result.stderr[-3000:], flush=True)
        raise SystemExit(f"Blender job failed: {marker}")


def build_character_clip(role, module, expected):
    OUT.mkdir(exist_ok=True)
    preview = OUT / f"prev_{role}"
    preview.mkdir(exist_ok=True)
    source = ROOT / "public" / "assets" / f"{role}.glb"
    document = read_glb(source) if source.exists() else {}
    # A previous job can leave an uncompressed Quaternius bowler on the VM.
    needs_source = (not document or "KHR_texture_basisu" in document.get("extensionsUsed", [])
                    or (role == "bowler" and not is_makehuman_bowler(document)))
    if needs_source:
        # Reuse the existing Blender 5.3 MPFB extension/system-assets guards on a fresh VM.
        runpy.run_path(str(ROOT / "tools/colab/job_human_g4a.py"), run_name="__main__")
        if role == "bowler":
            blender("import human_players; human_players._build_role('bowler')", "[human_players] bowler:", preview)
        (OUT / "files.txt").unlink(missing_ok=True)
    if role == "bowler" and not is_makehuman_bowler(read_glb(source)):
        raise SystemExit("MakeHuman bowler build did not produce a textured bowler")
    blender(f"import {module}; {module}.build({str(preview)!r})", f"[{module}] baked", preview)
    intermediate = Path(f"/content/tmp_{role}.glb")
    result = OUT / source.name
    subprocess.run([
        GLTF_TRANSFORM, "uastc", str(source), str(intermediate),
        "--slots", "{normalTexture,occlusionTexture,metallicRoughnessTexture}", "--level", "2", "--zstd", "18",
    ], check=True)
    subprocess.run([
        GLTF_TRANSFORM, "etc1s", str(intermediate), str(result),
        "--slots", "{baseColorTexture,emissiveTexture}", "--quality", "160",
    ], check=True)
    clips = sorted(clip["name"] for clip in read_glb(result).get("animations", []))
    if clips != sorted(expected):
        raise SystemExit(f"{result.name} has unexpected clips: {clips}")
    if role == "bowler":
        validate_bowler(result.read_bytes())
    previews = sorted(preview.glob("*.png"))
    if not previews:
        raise SystemExit(f"No {role} previews rendered")
    evidence = [*previews, *sorted(preview.glob("*_metrics.json"))]
    for path in evidence:
        shutil.copyfile(path, OUT / path.name)
    (OUT / "files.txt").write_text("\n".join([result.name, *(p.name for p in evidence)]) + "\n", encoding="utf-8")
    print(f"{result.name}: {clips}, {len(previews)} previews", flush=True)
