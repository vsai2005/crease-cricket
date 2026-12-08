# Graphics V2 fast path (runs ON the Colab VM, MPFB already installed by job_human_g4a.py): ONE job per round.
# Builds the stadium + surfaces and the character chain, then compresses everything for the web:
#   stadium   -> meshopt + KTX2 (names / materials kept)
#   characters-> KTX2 textures only (skins, animations, Socket_* nodes untouched)
# No preview renders (the in-game screenshot is the check). Env STEPS overrides the build steps.
import os, subprocess, shutil
BL = '/content/blender-5.3.0-linux-x64/blender'
GT = '/content/node_modules/.bin/gltf-transform'
A = '/content/game/public/assets'
os.makedirs('/content/out', exist_ok=True)
def sh(cmd):
    print('$', cmd[:200], flush=True)
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    print((r.stdout or '')[-1500:], (r.stderr or '')[-1500:], flush=True)
    if r.returncode: raise SystemExit(f'failed ({r.returncode})')
steps = os.environ.get('STEPS', 'stadium,surfaces,characters,rig,animations,equipment,human_batter').split(',')
expr = ("import sys; sys.path[:0]=['/content/game/tools/cricket','/content/game']; import build_all; "
        f"build_all.run_all({steps!r})")
sh(f'cd /content/game && {BL} -b --factory-startup --python-expr "{expr}"')
files = []
if os.path.exists(f'{A}/stadium.glb') and 'stadium' in steps:
    sh(f'{GT} optimize {A}/stadium.glb /content/out/stadium.glb --compress meshopt --texture-compress ktx2 --simplify false --join false --flatten false --palette false --instance false')
    files.append('stadium.glb')
for name in ('batter', 'bowler', 'fielder', 'fielder_lod', 'umpire'):  # fielder_lod exists once 'lod' ran
    src = f'{A}/{name}.glb'
    if not os.path.exists(src) or 'characters' not in steps and not (name == 'batter' and 'human_batter' in steps):
        continue
    sh(f'{GT} uastc {src} /content/tmp_{name}.glb --slots "{{normalTexture,occlusionTexture,metallicRoughnessTexture}}" --level 2 --zstd 18')
    sh(f'{GT} etc1s /content/tmp_{name}.glb /content/out/{name}.glb --slots "{{baseColorTexture,emissiveTexture}}" --quality 160')
    files.append(f'{name}.glb')
if os.path.exists(f'{A}/equipment.glb') and 'equipment' in steps:
    shutil.copy(f'{A}/equipment.glb', '/content/out/equipment.glb'); files.append('equipment.glb')
for f in files: print(f, os.path.getsize(f'/content/out/{f}') // 1024, 'KB', flush=True)
open('/content/out/files.txt', 'w').write('\n'.join(files) + '\n')
