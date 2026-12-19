"""CPU Colab job: the crowd pictures. GFX_BATTER_ONLY=1 bash tools/colab/gfx.sh job tools/colab/job_people.py <staging>.

Writes crowd_people.ktx2 (32 people by 2 poses, 8 cells by 8, each 128 x 224) and a preview. About forty minutes on two cores.
"""
from pathlib import Path
import os
import subprocess
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

work, out, scripts = Path('/content/premium'), Path('/content/out'), Path('/content/game/tools/colab')
for folder in (work, out): folder.mkdir(exist_ok=True)
os.chdir(work)
sys.path.insert(0, str(scripts))
from job_human_g4a import ensure_mpfb
BLENDER = '/content/blender-5.3.0-linux-x64/blender'
COUNT, CELL = 32, (128, 224)

ensure_mpfb()
jobs = {what: subprocess.Popen([BLENDER, '-b', '--python-exit-code', '1', '--python', str(scripts/'premium_people.py')],
                               env={**os.environ, 'CREASE_PEOPLE': what}, stdout=open(f'people-{what}.log', 'w'), stderr=subprocess.STDOUT)
        for what in os.environ.get('CREASE_PEOPLE_JOBS', '0,2 1,2').split()}
for what, job in jobs.items():
    if job.wait(): raise RuntimeError(what+Path(f'people-{what}.log').read_text()[-3000:])
    print(*[l for l in Path(f'people-{what}.log').read_text().splitlines() if l.startswith('[people]')], sep='\n', flush=True)

sheet = Image.new('RGBA', (8*CELL[0], 8*CELL[1]))
for n in range(COUNT):
    for k, mood in enumerate(('sit', 'cheer')):
        file = work/'people'/f'{n:02d}-{mood}.png'
        if not file.exists(): continue
        cell = Image.open(file).convert('RGBA').resize(CELL, Image.Resampling.LANCZOS)
        edge = cell.getbbox()
        if edge[0] == 0 or edge[2] == CELL[0]: print('touches the side', file.name, edge, flush=True)
        # Colour spreads out under the clear part: smaller mip levels must not mix in black.
        solid = np.asarray(cell, np.float32)/255; colour, weight = solid[..., :3]*solid[..., 3:], solid[..., 3:]
        fill, left = colour.copy(), weight.copy()
        for radius in (1, 2, 4, 8, 16, 40, 90):
            blur = lambda a: np.stack([gaussian_filter(a[..., c], radius) for c in range(a.shape[-1])], -1)
            more, ink = blur(colour), blur(weight)
            gap = np.clip(1-left, 0, 1)*(ink > 1e-4)
            fill += gap*more/np.maximum(ink, 1e-4); left += gap
        rgb = fill/np.maximum(left, 1e-4)
        cell = Image.fromarray((np.concatenate([rgb, solid[..., 3:]], -1).clip(0, 1)*255+.5).astype('uint8'), 'RGBA')
        sheet.paste(cell, ((n % 8)*CELL[0], (n//8+4*k)*CELL[1]))
sheet.save('crowd-people.png')
subprocess.run(['toktx', '--t2', '--genmipmap', '--assign_oetf', 'srgb', '--assign_primaries', 'bt709', '--target_type', 'RGBA',
                '--encode', 'etc1s', '--clevel', '4', '--qlevel', '230', str(out/'crowd_people.ktx2'), 'crowd-people.png'], check=True)
grey = Image.new('RGBA', sheet.size, (70, 78, 96, 255)); grey.alpha_composite(sheet)
grey.convert('RGB').save(out/'crowd-people.png')
print('atlas', (out/'crowd_people.ktx2').stat().st_size, 'bytes', flush=True)
(out/'files.txt').write_text('crowd_people.ktx2\ncrowd-people.png\n')
