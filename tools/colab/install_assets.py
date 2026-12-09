"""Graphics V2: install the GLBs downloaded from a Colab job into public/assets and update their manifest entries
(bytes, sha256, animation count). Usage: python tools/colab/install_assets.py <download dir>"""
import hashlib, json, struct, sys
from pathlib import Path
root = Path(__file__).resolve().parents[2]
src = Path(sys.argv[1])
manifest = root / 'assets' / 'manifest.json'
raw = manifest.read_text(encoding='utf-8')
entries = json.loads(raw)
for glb in sorted(src.glob('*.glb')):
    dest = root / 'public' / 'assets' / glb.name
    data = glb.read_bytes()
    magic, version, total, length, chunk_type = struct.unpack_from('<4sIII4s', data)
    if (magic, version, total, chunk_type) != (b'glTF', 2, len(data), b'JSON'):
        raise ValueError(f'Invalid GLB: {glb}')
    document = json.loads(data[20:20 + length])
    rel = f'public/assets/{glb.name}'
    e = next((x for x in entries if x.get('path') == rel), None)
    dest.write_bytes(data)
    if not e:
        print('no manifest entry for', rel); continue
    raw = raw.replace(e['sha256'], hashlib.sha256(data).hexdigest())
    i = raw.index(f'"path": "{rel}"'); j = raw.index('"bytes":', i); k = raw.index(',', j)
    raw = raw[:j] + f'"bytes": {len(data)}' + raw[k:]
    if 'animations' in e.get('statistics', {}):
        i = raw.index('"animations":', j)
        k = raw.index(',', i)
        raw = raw[:i] + f'"animations": {len(document.get("animations", []))}' + raw[k:]
    print('installed', glb.name, len(data) // 1024, 'KB')
manifest.write_bytes(raw.encode('utf-8'))
json.loads(manifest.read_text(encoding='utf-8'))
