# Graphics V2 (runs ON the VM): bake the seven hand-keyed umpire clips ("Ump_Stand", "Ump_Watch",
# "Ump_Out", "Ump_Four", "Ump_Six", "Ump_Wide", "Ump_NoBall") into umpire.glb
# (tools/cricket/anim_umpire.py, with preview frames), then compress textures to KTX2 into
# /content/out/umpire_ktx.glb. Needs the MakeHuman umpire.glb on the VM.
import os
import shutil
import subprocess

BL = '/content/blender-5.3.0-linux-x64/blender'
GT = '/content/node_modules/.bin/gltf-transform'
PREV_DIR = '/content/out/prev_ump'

shutil.rmtree(PREV_DIR, ignore_errors=True)
os.makedirs(PREV_DIR, exist_ok=True)
os.makedirs('/content/out', exist_ok=True)

env = dict(os.environ, CREASE_PREVIEW=PREV_DIR)
expr = (
    "import sys; sys.path[:0]=['/content/game/tools/cricket','/content/game']; "
    f"import anim_umpire; anim_umpire.build({PREV_DIR!r})"
)
r = subprocess.run(
    f'cd /content/game && {BL} -b --factory-startup --python-expr "{expr}"',
    shell=True, capture_output=True, text=True, env=env,
)
print(r.stdout[-3000:], r.stderr[-2000:], flush=True)
if r.returncode or 'anim_umpire] baked' not in r.stdout:
    raise SystemExit('anim_umpire failed')

shutil.copy('/content/game/public/assets/umpire.glb', '/content/out/umpire.glb')

rc1 = subprocess.run(
    f'{GT} uastc /content/out/umpire.glb /content/tmp_ump.glb '
    '--slots "{normalTexture,occlusionTexture,metallicRoughnessTexture}" --level 2 --zstd 18',
    shell=True,
).returncode
if rc1:
    raise SystemExit(f'gltf-transform uastc failed ({rc1})')

rc2 = subprocess.run(
    f'{GT} etc1s /content/tmp_ump.glb /content/out/umpire_ktx.glb '
    '--slots "{baseColorTexture,emissiveTexture}" --quality 160',
    shell=True,
).returncode
if rc2:
    raise SystemExit(f'gltf-transform etc1s failed ({rc2})')

prev = sorted(p for p in os.listdir(PREV_DIR) if p.endswith('.png'))
for p in prev:
    shutil.copy(f'{PREV_DIR}/{p}', f'/content/out/{p}')

with open('/content/out/files.txt', 'w') as f:
    f.write('\n'.join(['umpire_ktx.glb'] + prev) + '\n')
print(f'[job_umpclips] wrote umpire_ktx.glb + {len(prev)} previews -> /content/out/files.txt', flush=True)
