"""Build pass 3 comparison sheets and verify all full-resolution local frames."""
from pathlib import Path
from hashlib import sha256
import json
from PIL import Image, ImageDraw

base = Path('test-results/hq/pass3')
docs = Path('docs/hq')
pairs = [
    ('stride','Footwork','baseline','stride','drive cover'),
    ('guards','Knee flexion','baseline','guards','sweep crouch'),
    ('faces','Portraits','baseline','faces','batter0 keeper0 bowler0 umpire0 slip0'),
    ('hands','Hands','faces','hands','gloves grip fingers'),
    ('fit','Hair and clothing','hands','fittedViews','keeper45 bowler45 shirt crouch'),
    ('ground','Match view','fittedViews','final','team boots batter45 ball game'),
]
frames = {}
def check(path):
    with Image.open(path) as im:
        im.load()
        assert im.format=='PNG' and max(b-a for a,b in im.convert('RGB').getextrema())>12, path
        frames[path.relative_to(base).as_posix()] = [*im.size,sha256(path.read_bytes()).hexdigest()]
        return im.convert('RGB')

html = ['''<!doctype html><meta charset="utf-8"><title>HQ · Pass 3</title>
<style>body{max-width:1280px;margin:auto;background:#121924;color:#eef4ff;font:16px system-ui}
section{display:grid;grid-template-columns:1fr 1fr;gap:8px}img{width:100%}a{color:#bad5f4}
h2{border-top:1px solid #485469;padding-top:20px}</style>
<h1>Pass 3 · Browser comparisons</h1><p>Before on the left, after on the right. Select any frame for full resolution.
<a href="cameras.json">Camera coordinates</a> · <a href="frames.json">Frame hashes</a></p>''']
for key,title,before,after,views in pairs:
    html.append(f'<h2>{title}</h2>')
    sheet=Image.new('RGB',(960,390*len(views.split())), '#121924')
    pen=ImageDraw.Draw(sheet)
    for j,view in enumerate(views.split()):
        html.append(f'<h3>{view}</h3><section>')
        for i,stage in enumerate((before,after)):
            # The intermediate cap-only capture reverted to whites on load.
            # Use the original orange kit to compare the same team colours.
            if view=='team' and i==0:
                stage='baseline'
            link=f'{stage}/{view}.png'
            im=check(base/link)
            assert im.size==(960,720)
            html.append(f'<a href="{link}"><img loading="lazy" src="{link}" alt="{stage} {view}"></a>')
            pen.text((480*i+10,390*j+8),view.upper()+'   /   '+('AFTER' if i else 'BEFORE'),fill='white')
            sheet.paste(im.resize((480,360),Image.Resampling.LANCZOS),(480*i,390*j+30))
        html.append('</section>')
    sheet.save(docs/f'pass3-{key}.jpg',quality=90)
for folder,title in [('baseline','Original browser frames'),('final','Installed browser frames'),('studio','Fitted studio masters')]:
    html.append(f'<h2>{title}</h2><section>')
    for path in sorted((base/folder).glob('*.png')):
        link=path.relative_to(base).as_posix()
        html.append(f'<a href="{link}">{path.stem}<img loading="lazy" src="{link}" alt="{path.stem}"></a>')
    html.append('</section>')
for path in base.rglob('*.png'):
    check(path)
(base/'frames.json').write_text(json.dumps(frames,indent=2))
(base/'index.html').write_text(''.join(html),encoding='utf8')
print('Verified',len(frames),'frames')
