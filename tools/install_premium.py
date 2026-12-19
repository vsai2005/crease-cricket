"""Stage the remote bake for review. Run from the repo root with a new output folder.

python3 tools/install_premium.py <downloaded directory>/batter.glb <output folder>
"""
import json
import sys
from pathlib import Path
from hashlib import sha256
from share_players import BASE, pack
from validate_assets import read_document, inspect_asset, file_record

def repack(doc, binary):
    # The batter's own maps stay inside the optional GLB, so it either loads whole or falls back to batter.glb.
    known = {sha256(p.read_bytes()).hexdigest(): 'players/' + p.name
             for p in Path('public/assets/players').glob('*.ktx2')}
    views = doc['bufferViews']
    images = doc['images']
    if [i['bufferView'] for i in images] != list(range(len(images))):
        raise ValueError('Unexpected KTX2 layout')
    embedded = []
    prefix = bytearray()
    shared = set()
    for image in images:
        view = views[image.pop('bufferView')]
        start = view.get('byteOffset', 0)
        data = binary[start:start+view['byteLength']]
        if data[:4] != b'\xabKTX':
            raise ValueError('Expected KTX2')
        digest = sha256(data).hexdigest()
        if digest in known:
            image['uri'] = known[digest]
            shared.add(known[digest])
        else:
            image['bufferView'] = len(embedded)
            embedded.append(dict(view, byteOffset=len(prefix)))
            prefix.extend(data)
            prefix.extend(bytes(-len(prefix) % 8))
            print(image['name'], len(data), digest)
    if len(embedded) != 9 or shared != {u for u in known.values() if '/shoes-' in u or '/hair-' in u}:
        raise ValueError('Unexpected texture set')
    geometry = views[len(images):]
    streams = [v['extensions']['EXT_meshopt_compression'] for v in geometry]
    start = min(s.get('byteOffset', 0) for s in streams)
    shift = start - len(prefix)
    for stream in streams:
        if stream['buffer'] != 0:
            raise ValueError('Unexpected compressed buffer')
        stream['byteOffset'] -= shift
    doc['bufferViews'] = embedded + geometry
    for a in doc['accessors']:
        if a['bufferView'] < len(images) or 'sparse' in a:
            raise ValueError('Unexpected accessor')
        a['bufferView'] -= len(images) - len(embedded)
    doc['buffers'][0]['byteLength'] -= shift
    data = pack(doc, bytes(prefix) + binary[start:])
    total = len(data) + sum((Path('public/assets')/f).stat().st_size for f in shared)
    print('including shared', total)
    if total > 5275320:
        raise ValueError('Over the original batter download budget')
    return data, shared

def main(source, out):
    out.mkdir(parents=True, exist_ok=False)
    path = out / 'public/assets/batter_premium.glb'
    path.parent.mkdir(parents=True)
    payload, shared = repack(*read_document(source))
    path.write_bytes(payload)
    for uri in shared:
        dependency = path.parent/uri
        dependency.parent.mkdir(exist_ok=True)
        dependency.write_bytes((Path('public/assets')/uri).read_bytes())
    stats = inspect_asset(path, allow_external=True)
    manifest = Path('assets/manifest.json')
    entries = [e for e in json.loads(manifest.read_text()) if e['asset_id'] != 'batter-premium']
    base = next(e for e in entries if e['asset_id'] == 'batter')
    entry = dict(base, **file_record(path, out), asset_id='batter-premium', statistics=stats,
                 status='Optional full-detail striker and non-striker (Balanced on desktop, High and Ultra)', acquired='2026-12-19',
                 modifications='Original CREASE shirt, trousers (Blender cloth solve, Cycles selected-to-active bakes), pads, glove bolsters and helmet on the unchanged rig, clips, gloves and shoes of batter.glb at '+BASE+'. MakeHuman head and face maps (repacked) from batter.glb at babd69cff86fe9d8305fcc4f89c577575a84aca9; Quaternius hair. Built by tools/colab/job_premium.py and tools/install_premium.py.')
    entries.append(entry)
    (out/manifest).parent.mkdir()
    (out/manifest).write_text(json.dumps(entries, indent=2, ensure_ascii=False)+'\n')
    print(entry['bytes'], entry['sha256'], stats)

if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]))
