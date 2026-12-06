# G0 pipeline proof (runs ON the VM): rebuild the current stadium with Blender 5.3 on Linux, then compress it with
# meshopt + KTX2 (ETC1S colour, UASTC normals) and report sizes.
import os, subprocess, shutil
BL = '/content/blender-5.3.0-linux-x64/blender'
os.makedirs('/content/out', exist_ok=True)
def sh(cmd):
    print('$', cmd, flush=True)
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    print((r.stdout or '')[-2500:], (r.stderr or '')[-2500:], flush=True)
    if r.returncode: raise SystemExit(f'failed ({r.returncode})')
expr = "import sys; sys.path.insert(0,'/content/game'); sys.path.insert(0,'/content/game/tools'); from tools.cricket import build_all; build_all.run_all(['stadium', 'surfaces'])"
sh(f'cd /content/game && {BL} -b --factory-startup --python-expr "{expr}"')
src = '/content/game/public/assets/stadium.glb'
shutil.copy(src, '/content/out/stadium_raw.glb')
gt = '/content/node_modules/.bin/gltf-transform'
sh(f'{gt} optimize {src} /content/out/stadium_opt.glb --compress meshopt --texture-compress ktx2 --simplify false --join false --flatten false --palette false --instance false')
files = ['stadium_raw.glb', 'stadium_opt.glb']
for f in files: print(f, os.path.getsize(f'/content/out/{f}') // 1024, 'KB', flush=True)
open('/content/out/files.txt', 'w').write('\n'.join(files) + '\n')
