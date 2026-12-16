"""Index unmodified Colab and game frames. Reject missing, corrupt or flat images."""
from pathlib import Path
import hashlib
import json
from PIL import Image

root = Path(__file__).resolve().parents[2]
out = root / 'test-results/hq/pass2'
roles = {
    'bat': ('Willow bat', 'grain grip'),
    'ball': ('Red leather', 'seam'),
    'white': ('White leather', 'seam'),
    'batter': ('Batter', 'face hands pads'),
    'fielder': ('Wicketkeeper', 'face hands pads'),
    'bowler': ('Bowler', 'face hands boots'),
    'umpire': ('Umpire', 'face hands boots'),
    'ground': ('Playing surface', 'crease rope'),
}
frames = {}
def figure(path, caption):
    blob = (out / path).read_bytes()
    with Image.open(out / path) as frame:
        w,h = frame.size
        if frame.format != 'PNG' or max(hi-lo for lo,hi in frame.convert('RGB').getextrema()) < 8:
            raise ValueError(f'Blank or invalid PNG: {path}')
    frames[path] = dict(width=w, height=h, sha256=hashlib.sha256(blob).hexdigest())
    return (f'<figure><a href="{path}"><img loading="lazy" width="{w}" height="{h}" '
            f'src="{path}" alt="{caption}"></a><figcaption>{caption}</figcaption></figure>')

def pair(name, label):
    return '<div class="pair">' + ''.join(
        figure(f'{state}/'+name.replace('STATE',state), label+' / '+state)
        for state in ('before','after')) + '</div>'

def main():
    html = ['''<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>CREASE · Pass 2 model review</title>
<style>
body{margin:0 auto;padding:3vw;max-width:1320px;color:#172624;background:#f4f3ed;font:16px/1.5 system-ui}
h1,h2{font:normal clamp(32px,4.8vw,68px)/1.12 Georgia;margin:.45em 0}
h2{font-size:36px;border-top:1px solid #899d94;padding-top:24px;margin-top:52px}
nav{display:flex;flex-wrap:wrap;gap:16px;margin:24px 0}a{color:#135849}
p{max-width:80ch}figure{margin:0}figcaption{font-size:13px;color:#35524b;margin:.35em 0 1.25em}
img{display:block;width:100%;height:auto}div{display:grid;gap:12px;grid-template-columns:repeat(4,1fr)}
.pair{grid-template-columns:repeat(2,1fr)}@media(max-width:760px){div{grid-template-columns:repeat(2,1fr)}}
</style><main><b>CREASE &nbsp; / &nbsp; MODEL REVIEW &nbsp; / &nbsp; PASS 2</b>
<h1>From the crease to the rope</h1>
<p>Open any frame at full resolution. The studio views show the uncompressed Blender masters in rest pose.
The game views include the final eye and shirt fixes, animation, KTX2 textures and mesh compression.
The two leather colours share one mesh. The game applies its own kit colours and lighting.</p><nav>''']
    for role,(title,_) in roles.items():
        html.append(f'<a href="#{role}">{title}</a>')
    html.extend(['<a href="#action">Action</a></nav>',pair('game.png','Broadcast')])
    for role,(title,detail) in roles.items():
        html.append(f'<h2 id="{role}">{title}</h2><h3>Colab · Cycles</h3><div>')
        for view in ['front','side','three-quarter','back',*detail.split()]:
            html.append(figure(f'proofs/{role}-{view}.png',title+' / '+view))
        html.append('</div><h3>Game camera</h3>')
        if role=='ground':
            html.append(pair('game.png','Broadcast'))
            html.append('<div class="pair">'+figure('after/crease.png','Popping crease')+
                        figure('after/rope.png','Apron')+'</div>')
        else:
            subject='keeper' if role=='fielder' else role
            for angle in [0,45,90,180]:
                html.append(pair(f'{subject}-{angle}.png',f'{title} · {angle}°'))
    html.append('<h2 id="action">Action cameras</h2>')
    for view in ('bowlerEnd','side','offSide','wide'):
        html.append(pair(f'pass2-STATE-{view}.png',view))
    for key in ('stance','backlift','contact','bowler-bfc','bowler-ffc','bowler-release','keeper-crouch','slip-crouch'):
        for view in ('side-on','behind-bowler'):
            html.append(pair(f'after-{key}-{view}.png',key+' · '+view))
    (out/'index.html').write_text('\n'.join(html)+'\n</main></html>\n',encoding='utf8')
    (out/'frames.json').write_text(json.dumps(frames,indent=2)+'\n',encoding='utf8')
    print(len(frames),'verified PNG frames')

if __name__=='__main__':
    main()
