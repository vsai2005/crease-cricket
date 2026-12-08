# Graphics V2 (runs ON the VM): hand-keyed bowling clip "Bowl" baked into bowler.glb (tools/cricket/anim_bowl.py),
# with side-view preview frames. Needs the MakeHuman bowler.glb on the VM (job_players / job_round4b).
import os, subprocess
BL = '/content/blender-5.3.0-linux-x64/blender'
os.makedirs('/content/out/prev', exist_ok=True)
env = dict(os.environ, CREASE_PREVIEW='/content/out/prev')
expr = "import sys; sys.path[:0]=['/content/game/tools/cricket','/content/game']; import anim_bowl; anim_bowl.build('/content/out/prev')"
r = subprocess.run(f'cd /content/game && {BL} -b --factory-startup --python-expr "{expr}"', shell=True, capture_output=True, text=True, env=env)
print(r.stdout[-3000:], r.stderr[-2000:], flush=True)
if r.returncode or 'anim_bowl] baked' not in r.stdout: raise SystemExit('anim failed')
import shutil
shutil.copy('/content/game/public/assets/bowler.glb', '/content/out/bowler.glb')
prev = sorted(os.listdir('/content/out/prev'))
for p in prev: shutil.copy(f'/content/out/prev/{p}', f'/content/out/{p}')
open('/content/out/files.txt', 'w').write('\n'.join(['bowler.glb'] + prev) + '\n')
