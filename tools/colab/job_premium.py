"""CPU Colab job: GFX_BATTER_ONLY=1 bash tools/colab/gfx.sh job tools/colab/job_premium.py <staging>.

Takes about ten minutes. CREASE_QUICK=1 on the VM gives a rough version in about three. gfx.sh supplies the three pinned
CC0 sources from Git: the shipped batter (rig, clips, gloves, shoes), an earlier MakeHuman head and the bowler's hair.
"""
from pathlib import Path
from hashlib import sha256
import os
import shutil
import subprocess
from PIL import Image

src = Path('/content/game/public/assets/batter.glb')
if sha256(src.read_bytes()).hexdigest() != '88eae40d723f7a110ac0e7db27e71636ea87073798bf7d779f89e69f8a17461d':
    raise ValueError('Use GFX_BATTER_ONLY=1 to supply the original release GLB')
work = Path('/content/premium')
out = Path('/content/out')
scripts = Path('/content/game/tools/colab')
for path in (work, out):
    path.mkdir(exist_ok=True)
os.chdir(work)

def run(*cmd):
    print(*cmd, flush=True)
    subprocess.run(cmd, check=True)

SOURCES = {'decoded.glb': (src, '88eae40d723f7a11'), 'head.glb': (Path('/content/game/sources/head.glb'), 'f8231b28c959e868'),
           'hair.glb': (Path('/content/game/sources/hair.glb'), '950de711fb3a1b0f')}
for name, (path, digest) in SOURCES.items():
    if not sha256(path.read_bytes()).hexdigest().startswith(digest):
        raise ValueError(f'{path} is not the recorded release')
    if not Path(name).exists():
        run('node', scripts/'premium_io.mjs', 'decode', path, name)
run('/content/blender-5.3.0-linux-x64/blender', '-b', '--factory-startup', '--disable-autoexec',
    '--python-exit-code', '1', '--python-expr', f"import sys;sys.path.insert(0,'{scripts}')",
    '--python', scripts/'premium_batter.py')
# AO and roughness vary slowly; the folds keep the full size.
with Image.open('kit-orm.png') as img:
    img.resize((512, 512), Image.Resampling.BOX).save('kit-orm.png')
for label, file, kind in [('kit-colour', 'kit-colour', 'srgb'), ('kit-normal', 'kit-normal', 'linear'), ('kit-orm', 'kit-orm', 'linear'),
                          ('skin-colour', 'skin-colour-game', 'srgb'), ('skin-normal', 'skin-normal-game', 'linear'),
                          ('skin-rough', 'skin-rough-game', 'linear')]:
    opts = (['--encode', 'etc1s', '--qlevel', '200'] if kind == 'srgb' else
            ['--encode', 'uastc', '--uastc_quality', '1', '--uastc_rdo_l', '.8', '--zcmp', '18'])
    run('toktx', '--t2', '--genmipmap', '--assign_oetf', kind, '--assign_primaries', 'bt709', *opts, label+'.ktx2', file+'.png')
run('node', scripts/'premium_io.mjs', 'assemble', src, out/'batter.glb')
shutil.copy('bake.json', out)
for name in ['kit-normal', 'kit-colour', 'kit-orm']:
    img = Image.open(name+'.png')
    img.thumbnail((512, 512))
    img.save(out/(name+'.png'))
(out/'files.txt').write_text('batter.glb\nbake.json\nkit-normal.png\nkit-colour.png\nkit-orm.png\n')
