"""Put the Colab results for the fielding side, the crowd and the stadium's sunlight into the game and its manifest.

python3 tools/install_match.py <folder> [<folder> ...]   # any of squad_premium.glb, crowd_people.ktx2,
                                                         # stadium.glb with stadium_seats_light.bin
Each earlier file stays in Git. Run from the repo root.
"""
import json
import sys
from pathlib import Path
from validate_assets import file_record, inspect_asset

SYSTEM = 'https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html'
CC0 = dict(license='CC0-1.0', license_url='https://creativecommons.org/publicdomain/zero/1.0/', license_path='assets/licenses/cc0-1.0.txt')
PEOPLE = dict(CC0, author='MakeHuman Community and CREASE project', source_url=SYSTEM, acquired='2026-12-19')
TIERS = 'Optional: Balanced on desktop, High and Ultra. '
NEW = {
    'squad_premium.glb': dict(PEOPLE, asset_id='squad-premium', category='character', format='GLB', path='public/assets/squad_premium.glb',
        modifications='Three heads with hands (MPFB sliders on the CC0 system pack, short02 hair, no real person), and original CREASE '
        'baggy cap, sun hat and wicketkeeping gloves with vertex-baked contact shade, on the shared rig. The game adds the shirt, '
        'trousers, shoes and pads of batter_premium.glb. Built by tools/colab/job_squad.py.',
        status=TIERS+'Without it the standard fielder, bowler and umpire files are drawn whole; their clips are always used.'),
    'crowd_people.ktx2': dict(PEOPLE, asset_id='crowd-people', category='texture', format='KTX2', path='public/assets/textures/crowd_people.ktx2',
        modifications='32 spectators sitting and cheering, rendered in Cycles from MPFB bodies in CC0 system clothes with changed colours '
        'and chest prints painted out (no real person, no logo). 1024 x 1792, ETC1S with alpha and mipmaps. Built by tools/colab/job_people.py.',
        status=TIERS+'Without it the instanced crowd.glb is drawn.'),
    'stadium_seats_light.bin': dict(asset_id='stadium-seats-light', category='data', format='BIN', path='public/assets/stadium_seats_light.bin',
        author='CREASE project', license='Original project work', source_url='tools/colab/premium_sun.py', acquired='2026-12-19',
        modifications='Share of the day sun and of the open sky that reaches each seat of stadium_seats.bin, one byte each, by ray casts '
        'against stadium.glb. Built by tools/colab/job_stadium_sun.py.', status=TIERS+'Read together with crowd_people.ktx2.'),
}
SUN = (' Sun layer of the light map and seat shade baked again for the premium day sun (30, 33, 15) by tools/colab/job_stadium_sun.py '
       '(2026-12-19); geometry, names and all other maps unchanged.')

def main(folders):
    manifest = Path('assets/manifest.json')
    entries = json.loads(manifest.read_text())
    found = {f.name: f for folder in folders for f in Path(folder).iterdir()}
    for name, entry in NEW.items():
        if name not in found: continue
        target = Path(entry['path'])
        target.write_bytes(found[name].read_bytes())
        entry = dict(entry, **file_record(target, Path('.')))
        if name.endswith('.glb'): entry['statistics'] = inspect_asset(target)
        entries = [e for e in entries if e['asset_id'] != entry['asset_id']]+[entry]
        print(entry['path'], entry['bytes'], entry['sha256'])
    if 'stadium.glb' in found:
        stadium = next(e for e in entries if e['asset_id'] == 'stadium')
        target = Path(stadium['path'])
        target.write_bytes(found['stadium.glb'].read_bytes())
        stadium.update(file_record(target, Path('.')), statistics=inspect_asset(target))
        if SUN not in stadium['modifications']: stadium['modifications'] += SUN
        print(stadium['path'], stadium['bytes'], stadium['sha256'])
    manifest.write_text(json.dumps(entries, indent=2, ensure_ascii=False)+'\n')

if __name__ == '__main__':
    main(sys.argv[1:])
