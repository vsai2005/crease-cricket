"""Repack the shipped five characters without decoding or recompressing any data.

Run from the checkout root with python3 tools/share_players.py <new staging directory>.
The original embedded GLBs are pinned in Git. The output mirrors the checkout paths.
"""
from pathlib import Path
import hashlib
import json
import struct
import subprocess
import sys
from validate_assets import file_record, inspect_asset, read_document

BASE = '094bcbcca68e143ab2e27b7fa5f659b5b5336818'
ROLES = ('batter', 'bowler', 'fielder', 'fielder-lod', 'umpire')
SOURCES = {
    'male_casualsuit01_normal': 'kit-normal',
    'Batter_KitWhite_cream': 'kit-cream',
    'shoes05_diffuse': 'shoes',
    'T_Hair_1_BaseColor': 'hair',
    'T_Eye_Brown': 'eyes',
    'T_Superhero_Male_Normal': 'skin-normal',
    'T_Superhero_Male_Dark': 'skin',
}

def original(path):
    return subprocess.check_output(['git', 'show', f'{BASE}:{path}'])

def pack(doc, binary):
    header = json.dumps(doc, ensure_ascii=False, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    return (struct.pack('<4s4I', b'glTF', 2, 28 + len(header) + len(binary), len(header), 0x4e4f534a)
            + header + struct.pack('<I4s', len(binary), b'BIN\0') + binary)

def extract(doc, binary, folder):
    images, views = doc['images'], doc['bufferViews']
    # These source GLBs have a contiguous KTX2 prefix, then only meshopt views.
    if [i['bufferView'] for i in images] != list(range(len(SOURCES))):
        raise ValueError('Unexpected source layout')
    end = 0
    for image in images:
        view = views[image.pop('bufferView')]
        if view['buffer'] or view.get('byteOffset', 0) != end:
            raise ValueError('Noncontiguous image data')
        data = binary[end:end + view['byteLength']]
        end += (len(data) + 7) & ~7
        slug = SOURCES[image['name']]
        uri = f"players/{slug}-{hashlib.sha256(data).hexdigest()[:16]}.ktx2"
        target = folder / uri
        if target.exists() and target.read_bytes() != data:
            raise ValueError('Texture collision')
        if not target.exists():
            target.write_bytes(data)
        image['uri'] = uri
    doc['bufferViews'] = views[len(images):]
    for accessor in doc['accessors']:
        if accessor['bufferView'] < len(images) or 'sparse' in accessor:
            raise ValueError('Unexpected accessor')
        accessor['bufferView'] -= len(images)
    for view in doc['bufferViews']:
        source = view['extensions']['EXT_meshopt_compression']
        if source['buffer'] or source['byteOffset'] < end:
            raise ValueError('Invalid meshopt payload')
        source['byteOffset'] -= end
    doc['buffers'][0]['byteLength'] -= end
    return pack(doc, binary[end:])

def main(out):
    out.mkdir(parents=True, exist_ok=False)
    textures = out / 'public/assets/players'
    textures.mkdir(parents=True)
    manifest = Path('assets/manifest.json')
    entries = json.loads(original(manifest))
    by_id = {e['asset_id']: e for e in entries}
    for role in ROLES:
        entry = by_id[role]
        path = out / entry['path']
        path.write_bytes(original(entry['path']))
        if file_record(path, out)['sha256'] != entry['sha256']:
            raise ValueError('Unexpected source bytes for ' + role)
        doc, binary = read_document(path)
        path.write_bytes(extract(doc, binary, path.parent))
        metrics = inspect_asset(path, allow_external=True)
        if dict(metrics, external_files=[]) != entry['statistics']:
            raise ValueError('Structure changed for ' + role)
        entry.update(file_record(path, out), statistics=metrics)
        entry['modifications'] += ' Original KTX2 images shared by URI using tools/share_players.py.'
        print(role, entry['bytes'], entry['sha256'])
    if len(list(textures.iterdir())) != len(SOURCES):
        raise ValueError('The players no longer share exactly seven images')
    for path in sorted(textures.iterdir()):
        slug = path.stem.rsplit('-', 1)[0]
        origin = by_id['batter' if slug.startswith(('kit-', 'shoes')) else 'quaternius-original']
        record = file_record(path, out)
        entries.append(dict(record, asset_id='player-' + slug, category='texture', format='KTX2',
                            author=origin['author'], license=origin['license'], source_url=origin['source_url'],
                            license_path=origin['license_path'], license_url=origin['license_url'],
                            modifications=f'Unchanged KTX2 from batter.glb at {BASE}.', status='shared runtime map'))
        print(slug, record['bytes'], record['sha256'])
    (out / manifest).parent.mkdir()
    (out / manifest).write_text(json.dumps(entries, indent=2, ensure_ascii=False) + '\n')

if __name__ == '__main__':
    main(Path(sys.argv[1]))
