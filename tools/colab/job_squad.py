"""CPU Colab job, after job_premium.py on the same VM: GFX_BATTER_ONLY=1 bash tools/colab/gfx.sh job tools/colab/job_squad.py <staging>.

Builds squad_premium.glb: heads, hands, hats, hair and keeper's gloves for the fielding side and umpires. About three minutes.
"""
from hashlib import sha256
from pathlib import Path
import os
import shutil
import subprocess
import sys
from PIL import Image

work, out, scripts = Path('/content/premium'), Path('/content/out'), Path('/content/game/tools/colab')
out.mkdir(exist_ok=True)
os.chdir(work)
if not Path('animated.glb').exists():
    raise RuntimeError('Run job_premium.py first: the squad wears the batter kit and rig')
sys.path.insert(0, str(scripts))
from job_human_g4a import ensure_mpfb
BLENDER = '/content/blender-5.3.0-linux-x64/blender'

def run(*cmd):
    print(*cmd, flush=True)
    subprocess.run(cmd, check=True)

key, stamp = sha256((scripts/'premium_human.py').read_bytes()).hexdigest(), Path('people.key')
if not (stamp.exists() and stamp.read_text() == key):
    ensure_mpfb()
    jobs = {who: subprocess.Popen([BLENDER, '-b', '--python-exit-code', '1', '--python', str(scripts/'premium_human.py')],
                                  env={**os.environ, 'CREASE_PERSON': who}, stdout=open(who+'.log', 'w'), stderr=subprocess.STDOUT)
            for who in ('ash', 'oak', 'elm')}
    for who, job in jobs.items():
        if job.wait(): raise RuntimeError(who+Path(who+'.log').read_text()[-3000:])
    stamp.write_text(key)
run(BLENDER, '-b', '--factory-startup', '--disable-autoexec', '--python-exit-code', '1', '--python', scripts/'premium_squad.py')
hair = Image.open('hair-source.png').convert('RGBA')
print('hair map', hair.size, flush=True)
hair.resize((512, 512), Image.Resampling.LANCZOS).save('squad-hair.png')
for label, file, kind, opts in [
        ('squad-skin-colour', 'squad-skin-colour-game', 'srgb', ['--encode', 'etc1s', '--qlevel', '200']),
        ('squad-skin-normal', 'squad-skin-normal-game', 'linear', ['--encode', 'uastc', '--uastc_quality', '1', '--uastc_rdo_l', '.8', '--zcmp', '18']),
        ('squad-hair', 'squad-hair', 'srgb', ['--target_type', 'RGBA', '--encode', 'etc1s', '--qlevel', '220'])]:
    run('toktx', '--t2', '--genmipmap', '--assign_oetf', kind, '--assign_primaries', 'bt709', *opts, label+'.ktx2', file+'.png')
run('node', scripts/'premium_io.mjs', 'squad', 'animated.glb', out/'squad_premium.glb')
for name in ('squad-skin-colour-game', 'squad-hair'):
    img = Image.open(name+'.png'); img.thumbnail((900, 900)); img.save(out/(name+'.png'))
(out/'files.txt').write_text('squad_premium.glb\nsquad-skin-colour-game.png\nsquad-hair.png\n')
