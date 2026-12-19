"""CPU Colab job: the stadium's baked sunlight for the premium day sun. Needs the node packages of job_premium.py (same VM).

Reads public/assets/stadium.glb as it was before the sun moved (gfx.sh sends that release) and writes
the same file with a new sun layer, plus stadium_seats_light.bin. About twenty minutes.
"""
from hashlib import sha256
from pathlib import Path
import json
import os
import subprocess
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
work, out, scripts = Path('/content/premium'), Path('/content/out'), Path('/content/game/tools/colab')
for folder in (work, out): folder.mkdir(exist_ok=True)
os.chdir(work)
source = '/content/game/public/assets/stadium.glb'
if not sha256(Path(source).read_bytes()).hexdigest().startswith('4bc62605443359b2'):
    raise ValueError('Use GFX_BATTER_ONLY=1 to supply the stadium from before the sun moved: its seat shade changes only once')
def run(*cmd):
    print(*cmd, flush=True)
    subprocess.run([str(c) for c in cmd], check=True)
run('node', scripts/'stadium_light.mjs', 'read', source, 'stadium-plain.glb')
glb = Path(source).read_bytes()
Path('stadium-materials.json').write_text(json.dumps(json.loads(glb[20:20+int.from_bytes(glb[12:16], 'little')])['materials']))
run('ktx', 'extract', '--transcode', 'rgba8', 'stadium-light-old.ktx2', 'stadium-light-old.png')
run('/content/blender-5.3.0-linux-x64/blender', '-b', '--factory-startup', '--python-exit-code', '1', '--python', scripts/'premium_sun.py')
old = np.array(Image.open('stadium-light-old.png').convert('RGB'))
sun = np.array(Image.open('sun.png').convert('RGB'))[..., 0]
print('sun layer mean', old[..., 1].mean().round(1), '->', sun.mean().round(1), 'size', old.shape, sun.shape, flush=True)
old[..., 1] = sun
Image.fromarray(old).save('stadium-light.png')
run('toktx', '--t2', '--genmipmap', '--assign_oetf', 'linear', '--assign_primaries', 'bt709', '--encode', 'uastc', '--uastc_quality', '2',
    '--uastc_rdo_l', '.75', '--zcmp', '18', 'stadium-light.ktx2', 'stadium-light.png')
print('light map', Path('stadium-light-old.ktx2').stat().st_size, '->', Path('stadium-light.ktx2').stat().st_size, flush=True)
run('node', scripts/'stadium_light.mjs', 'write', source, out/'stadium.glb')
small = Image.fromarray(old); small.thumbnail((1024, 1024)); small.save(out/'stadium-light.png')
(out/'files.txt').write_text('stadium.glb\nstadium_seats_light.bin\nstadium-light.png\n')
