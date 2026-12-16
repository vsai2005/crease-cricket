"""Validate browser captures and publish a local paired index. Run from repo root."""
from hashlib import sha256
import json
from pathlib import Path

from PIL import Image, ImageStat

base = Path("test-results/hq/pass5")
cameras = json.loads((base / "cameras.json").read_bytes())
phases = [
    ("before", "models", "batter keeper bowler slip umpire boots hands"),
    ("models", "stances", "stance crouch runup watch square"),
    ("stances", "bowling", "pace medium finger-spin wrist-spin"),
    ("bowling", "batting", "straight cover cut pull sweep defend leave loft"),
    ("batting", "fielding", "Field_Ready Field_Run Field_Dive Field_Pickup Field_Throw Field_Catch low overhead Keep_Take Keep_Stump Keep_DiveL"),
    ("fielding", "umpire", "Four Six Out Wide NoBall Bye LegBye DeadBall ShortRun NewBall Cancel TV"),
    ("umpire", "finish", "transition"),
]
html = ['''<!doctype html><meta charset="utf-8"><title>Pass 5 comparisons</title>
<style>body{background:#111922;color:white;font:16px system-ui;max-width:1440px;margin:auto;padding:2rem}
article{display:grid;grid-template-columns:1fr 1fr;gap:1rem}img{width:100%;display:block}img.still{width:50%;aspect-ratio:1/1}
a{color:#8ddfd8}h2{border-top:1px solid #567;padding-top:1rem}h3{margin-top:2.5rem}</style>
<h1>Pass 5 comparisons</h1><p>Before on the left, after on the right. Open either sheet for full size. Each step is 80 ms.</p>''']
records = {}
for before, after, names in phases:
    html.append(f'<h2 id="{after}">{after.title()}</h2>')
    for name in names.split():
        html.append(f'<h3>{name}</h3><article>')
        record = records[name] = dict(camera=cameras[name], before=before, after=after, hashes={})
        for folder in (before, after):
            html.append(f'<div><p>{folder}</p>')
            for ext, cls in [('png', 'still'), ('jpg', 'sheet')]:
                rel = f'{folder}/{name}.{ext}'
                with Image.open(base / rel) as frame:
                    assert frame.size == ((520, 700) if ext == 'png' else (1568, 440)), rel
                    assert max(ImageStat.Stat(frame.convert('RGB')).stddev) > 5, rel
                record['hashes'][rel] = sha256((base / rel).read_bytes()).hexdigest()
                html.append(f'<a href="{rel}"><img loading="lazy" class="{cls}" alt="{folder} {name} {cls}" src="{rel}"></a>')
            html.append('</div>')
        html.append('</article>')
(base / 'index.html').write_text('\n'.join(html), encoding='utf8')
(base / 'frames.json').write_text(json.dumps(records, indent=2))
print(len(records), 'matched views')
for key, choices in [('models', ['batter','keeper','bowler','slip','umpire','boots','hands']),
                     ('motion', ['stance','medium','leave','overhead','LegBye','TV','transition'])]:
    # One equal crop per side for stills. For motion, select a contiguous
    # 480 ms sequence, top row before, bottom row after.
    sheet = Image.new('RGB',(640,320*len(choices)) if key=='models' else (7*156,312*len(choices)))
    for row,name in enumerate(choices):
        record=records[name]
        for j,folder in enumerate([record['before'], record['after']]):
            if key=='models':
                with Image.open(base/f'{folder}/{name}.png') as im:
                    sheet.paste(im.resize((320,320),Image.Resampling.LANCZOS),(j*320,row*320))
            else:
                start=dict(stance=4,medium=5,leave=0,overhead=0,LegBye=0,TV=6,transition=7)[name]
                with Image.open(base/f'{folder}/{name}.jpg') as im:
                    for k in range(7):
                        x,y=(start+k)%8*196,(start+k)//8*220
                        sheet.paste(im.crop((x,y,x+196,y+196)).resize((156,156)),(156*k,312*row+156*j))
    sheet.save(f'docs/hq/pass5-{key}.jpg',quality=91)
