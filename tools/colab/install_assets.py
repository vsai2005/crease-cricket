"""Graphics V2: install the GLBs downloaded from a Colab job into public/assets and update their manifest entries
(bytes, sha256). Usage: python tools/colab/install_assets.py <download dir>"""
import hashlib, json, shutil, sys
from pathlib import Path
root = Path(__file__).resolve().parents[2]
src = Path(sys.argv[1])
manifest = root / 'assets' / 'manifest.json'
raw = manifest.read_text(encoding='utf-8')
entries = json.loads(raw)
for glb in sorted(src.glob('*.glb')):
    dest = root / 'public' / 'assets' / glb.name
    shutil.copyfile(glb, dest)
    data = dest.read_bytes()
    rel = f'public/assets/{glb.name}'
    e = next((x for x in entries if x.get('path') == rel), None)
    if not e:
        print('no manifest entry for', rel); continue
    raw = raw.replace(e['sha256'], hashlib.sha256(data).hexdigest())
    i = raw.index(f'"path": "{rel}"'); j = raw.index('"bytes":', i); k = raw.index(',', j)
    raw = raw[:j] + f'"bytes": {len(data)}' + raw[k:]
    print('installed', glb.name, len(data) // 1024, 'KB')
manifest.write_bytes(raw.encode('utf-8'))
json.loads(manifest.read_text(encoding='utf-8'))
