# Graphics V2 (runs ON the VM): bake the 13 hand-keyed fielding + wicket-keeper clips ("Field_Ready", "Field_Walk",
# "Field_Run", "Field_Pickup", "Field_Throw", "Field_Catch", "Field_Dive", "Keep_Crouch", "Keep_Rise", "Keep_Take",
# "Keep_DiveR", "Keep_DiveL", "Keep_Stump") into fielder.glb (tools/cricket/anim_field.py, with preview frames),
# then compress textures to KTX2 into /content/out/fielder_ktx.glb. Needs the MakeHuman fielder.glb on the VM.
#
# Note on fielder_lod.glb: fielder_lod.glb shares the identical 70-joint skeleton and bone names as
# fielder.glb, and apps/web/src/stadium.ts loads both together and binds fielder.glb's AnimationClips onto
# per-actor AnimationMixers for every LOD outfielder. Leaving fielder_lod.glb clip-free (animations: 0)
# avoids duplicating animation tracks across two GLBs.
import os
import shutil
import subprocess

BL = '/content/blender-5.3.0-linux-x64/blender'
GT = '/content/node_modules/.bin/gltf-transform'
PREV_DIR = '/content/out/prev_field'

shutil.rmtree(PREV_DIR, ignore_errors=True)
os.makedirs(PREV_DIR, exist_ok=True)
os.makedirs('/content/out', exist_ok=True)

env = dict(os.environ, CREASE_PREVIEW=PREV_DIR)
expr = (
    "import sys; sys.path[:0]=['/content/game/tools/cricket','/content/game']; "
    f"import anim_field; anim_field.build({PREV_DIR!r})"
)
r = subprocess.run(
    f'cd /content/game && {BL} -b --factory-startup --python-expr "{expr}"',
    shell=True, capture_output=True, text=True, env=env,
)
print(r.stdout[-3000:], r.stderr[-2000:], flush=True)
if r.returncode or 'anim_field] baked' not in r.stdout:
    raise SystemExit('anim_field failed')

shutil.copy('/content/game/public/assets/fielder.glb', '/content/out/fielder.glb')

rc1 = subprocess.run(
    f'{GT} uastc /content/out/fielder.glb /content/tmp_fd.glb '
    '--slots "{normalTexture,occlusionTexture,metallicRoughnessTexture}" --level 2 --zstd 18',
    shell=True,
).returncode
if rc1:
    raise SystemExit(f'gltf-transform uastc failed ({rc1})')

rc2 = subprocess.run(
    f'{GT} etc1s /content/tmp_fd.glb /content/out/fielder_ktx.glb '
    '--slots "{baseColorTexture,emissiveTexture}" --quality 160',
    shell=True,
).returncode
if rc2:
    raise SystemExit(f'gltf-transform etc1s failed ({rc2})')

prev = sorted(p for p in os.listdir(PREV_DIR) if p.endswith('.png'))
for p in prev:
    shutil.copy(f'{PREV_DIR}/{p}', f'/content/out/{p}')

with open('/content/out/files.txt', 'w') as f:
    f.write('\n'.join(['fielder_ktx.glb'] + prev) + '\n')
print(f'[job_fieldclips] wrote fielder_ktx.glb + {len(prev)} previews -> /content/out/files.txt', flush=True)
