"""Build the Environment A stadium and sky assets on the existing Colab VM."""

import argparse
import hashlib
import json
import math
import os
from pathlib import Path, PurePosixPath
import shutil
import struct
import subprocess
import tempfile
import urllib.request
import zipfile


ROOT = Path('/content/game')
OUT = Path('/content/out')
BLENDER = Path('/content/blender-5.3.0-linux-x64/blender')
GLTF_TRANSFORM = Path('/content/node_modules/.bin/gltf-transform')
METRICS_FILE = 'env_a_metrics.json'
CC0 = 'CC0 1.0'
SKIES = {
    'day': 'kloofendal_48d_partly_cloudy_puresky',
    'night': 'qwantani_moonrise_puresky',
}
SCANS = {'Grass001': ('Color', 'NormalGL'), 'Ground037': ('Color', 'NormalGL', 'Roughness')}
TEXTURES = (
    'grass_color', 'grass_normal', 'grass_detail_color', 'pitch_color', 'pitch_normal', 'pitch_roughness',
    'concrete_color', 'concrete_normal', 'apron_color', 'boundary_color',
)
GLB_DESTINATION = 'public/assets/stadium.glb'
OUTPUT_PATHS = {
    'stadium.glb': GLB_DESTINATION,
    **{f'stadium_{name}.png': f'public/assets/textures/stadium_{name}.png' for name in TEXTURES},
    **{f'stadium_{preset}.hdr': f'public/assets/env/stadium_{preset}.hdr' for preset in SKIES},
}


def source_plan():
    plan = {}
    for asset in SKIES.values():
        filename = f'{asset}_1k.hdr'
        plan[asset] = {
            'author': 'Poly Haven', 'license': CC0, 'license_url': 'https://polyhaven.com/license',
            'asset_url': f'https://polyhaven.com/a/{asset}', 'filename': filename,
            'source_url': f'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/{filename}',
        }
    for asset in SCANS:
        filename = f'{asset}_1K-PNG.zip'
        plan[asset] = {
            'author': 'ambientCG', 'license': CC0, 'license_url': 'https://docs.ambientcg.com/license/',
            'asset_url': f'https://ambientcg.com/view?id={asset}', 'filename': filename,
            'source_url': f'https://ambientcg.com/get?file={filename}',
        }
    return plan


def record(path):
    with path.open('rb') as handle:
        digest = hashlib.file_digest(handle, 'sha256').hexdigest()
    return {'bytes': path.stat().st_size, 'sha256': digest}


def download(source, directory):
    path = directory / source['filename']
    print('Downloading', source['source_url'], flush=True)
    request = urllib.request.Request(source['source_url'], headers={'User-Agent': 'CREASE asset preparation'})
    with urllib.request.urlopen(request, timeout=90) as response, path.open('wb') as output:
        shutil.copyfileobj(response, output)
    source.update(record(path))
    return path


def extract_scan(path, asset, channels, directory):
    with zipfile.ZipFile(path) as archive:
        for channel in channels:
            filename = f'{asset}_1K-PNG_{channel}.png'
            matches = [name for name in archive.namelist() if PurePosixPath(name).name == filename]
            if len(matches) != 1:
                raise ValueError(f'{path.name}: expected exactly one {filename}')
            with archive.open(matches[0]) as source, (directory / f'{asset}_{channel}.png').open('wb') as target:
                shutil.copyfileobj(source, target)


def convert_sky(source, target, preset):
    # OpenCV and NumPy are provided by the Colab Python runtime. HDR input/output is linear RGBE.
    import cv2
    import numpy as np

    image = cv2.imread(str(source), cv2.IMREAD_UNCHANGED)
    if image is None or image.dtype != np.float32 or image.ndim != 3 or image.shape[2] != 3:
        raise ValueError(f'Invalid RGBE sky: {source}')
    sky = cv2.resize(image, (512, 256), interpolation=cv2.INTER_AREA)
    if not np.all(np.isfinite(sky)) or sky.min() < 0:
        raise ValueError(f'Invalid sky radiance: {source}')
    luminance = sky @ np.array([.0722, .7152, .2126], dtype=np.float32)  # OpenCV BGR
    horizon = float(np.median(luminance[119:123]))
    if horizon <= 0:
        raise ValueError(f'No horizon radiance: {source}')
    target_luminance, neutral, peak = (.60, .20, 8.) if preset == 'day' else (.22, .075, 3.)
    sky *= target_luminance / horizon
    # Leave HDR highlights while keeping the direct key separate from the sky's energy.
    sky *= np.minimum(1., peak / np.maximum(sky.max(axis=2), 1e-6))[..., None]
    if preset == 'day':
        brightest = np.unravel_index(np.argmax(luminance[:116]), luminance[:116].shape)[1]
        key_column = round((.5 + math.atan2(-25, -22) / math.tau) * sky.shape[1])
        sky = np.roll(sky, key_column - brightest, axis=1)
    blend = np.clip((np.arange(256, dtype=np.float32) - 128) / 8, 0, 1)[:, None, None]
    sky = sky * (1 - blend) + neutral * blend
    if not cv2.imwrite(str(target), sky):
        raise RuntimeError(f'Could not write sky: {target}')


def run(args, **kwargs):
    print('$', ' '.join(map(str, args)), flush=True)
    result = subprocess.run(args, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, **kwargs)
    print(result.stdout[-4000:], flush=True)
    result.check_returncode()


def stadium_metrics(path):
    data = path.read_bytes()
    magic, version, length, json_length, kind = struct.unpack_from('<4sIII4s', data)
    if (magic, version, length, kind) != (b'glTF', 2, len(data), b'JSON'):
        raise ValueError(f'Invalid GLB: {path}')
    document = json.loads(data[20:20 + json_length])
    accessors = document['accessors']
    used_triangles = []
    uv_primitives = 0
    for mesh in document['meshes']:
        triangles = 0
        for primitive in mesh['primitives']:
            if primitive.get('mode', 4) != 4:
                raise ValueError('Expected triangle lists in the stadium')
            attributes = primitive['attributes']
            if 'COLOR_0' not in attributes:
                raise ValueError('Missing baked stadium vertex AO')
            triangles += accessors[primitive.get('indices', attributes['POSITION'])]['count'] // 3
            uv_primitives += int('TEXCOORD_0' in attributes)
        used_triangles.append(triangles)
    material_names = [material['name'] for material in document['materials']]
    nodes = document['nodes']
    node_names = {node.get('name') for node in nodes}
    required = {'Pitch', 'Boundary', 'Stands', 'Floodlights', 'Scoreboard', 'AdBoards'}
    node_triangles = sum(used_triangles[node['mesh']] for node in nodes if 'mesh' in node)
    if not required <= node_names or len(material_names) > 24 or any(not n.startswith('Stadium') for n in material_names):
        raise ValueError('Stadium node or material contract failed')
    if max(sum(used_triangles), node_triangles) > 120_000 or len(data) > 12 * 1024**2:
        raise ValueError('Stadium triangle or size budget failed')
    pitch = next(material for material in document['materials'] if material['name'] == 'Stadium_Pitch')
    if 'metallicRoughnessTexture' not in pitch['pbrMetallicRoughness']:
        raise ValueError('Missing packed pitch roughness map')
    image_sizes = []
    binary_start = 20 + json_length + 8
    for image in document['images']:
        view = document['bufferViews'][image['bufferView']]
        offset = binary_start + view.get('byteOffset', 0)
        if data[offset:offset + 12] != b'\xabKTX 20\xbb\r\n\x1a\n':
            raise ValueError(f'Expected embedded KTX2 texture: {image}')
        width, height = struct.unpack_from('<II', data, offset + 20)
        if not 0 < max(width, height) <= 2048:
            raise ValueError(f'Stadium texture budget failed: {width} x {height}')
        image_sizes.append({'name': image.get('name'), 'width': width, 'height': height, 'bytes': view['byteLength']})
    return {
        'statistics': {
            'nodes': len(nodes), 'meshes': len(used_triangles), 'triangles': sum(used_triangles),
            'node_triangles': node_triangles, 'materials': len(material_names), 'images': len(image_sizes),
            'skins': 0, 'joints': 0, 'uv_primitives': uv_primitives, 'weighted_primitives': 0,
            'animations': len(document.get('animations', [])), 'external_files': [],
        },
        'textures': image_sizes,
    }


def artifact_records(sources, metrics):
    manifest = json.loads((ROOT / 'assets/manifest.json').read_text(encoding='utf-8'))
    entries = {entry['path']: entry for entry in manifest}
    artifacts = {}
    status = 'Built on Colab for Environment A. Browser and live camera review pending.'
    for filename, destination in OUTPUT_PATHS.items():
        if filename.endswith('.hdr'):
            preset = 'day' if filename.endswith('_day.hdr') else 'night'
            source = sources[SKIES[preset]]
            entry = {
                'asset_id': f'stadium-sky-{preset}', 'path': destination, 'category': 'environment',
                'format': 'HDR', 'width': 512, 'height': 256, 'author': source['author'],
                'license': CC0, 'source_url': source['source_url'], 'source_assets': [source],
                'modifications': 'Resampled linear RGBE sky, normalized horizon and neutral lower hemisphere',
            }
        else:
            entry = dict(entries[destination])
            if filename == 'stadium.glb':
                entry['statistics'] = metrics['statistics']
                entry['modifications'] += '; baked vertex AO and meshopt/KTX2 compression'
            scan_ids = [asset for asset, label in [('Grass001', 'grass'), ('Ground037', 'pitch')]
                        if filename.startswith(f'stadium_{label}_') and filename != 'stadium_grass_color.png']
            if filename == 'stadium.glb':
                scan_ids = list(SCANS)
            if scan_ids:
                entry['source_assets'] = [sources[key] for key in scan_ids]
                entry['license'] = f"{entry['license']}; scan inputs {CC0}"
        artifacts[filename] = {**entry, **record(OUT / filename), 'status': status}
    return artifacts


def build(sources):
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='env-a-', dir='/content') as temp:
        scratch = Path(temp)
        for asset, source in sources.items():
            path = download(source, scratch)
            if asset in SCANS:
                extract_scan(path, asset, SCANS[asset], scratch)
        for preset, asset in SKIES.items():
            convert_sky(scratch / sources[asset]['filename'], OUT / f'stadium_{preset}.hdr', preset)
        expression = ("import sys; sys.path.insert(0, '/content/game'); "
                      "from tools.cricket import build_all; build_all.run_all(['stadium', 'surfaces', 'stadium_ao'])")
        run([BLENDER, '-b', '--factory-startup', '--python-exit-code', '1', '--python-expr', expression],
            cwd=ROOT, env={**os.environ, 'CREASE_ENV_A_SCANS': str(scratch)})
        run([GLTF_TRANSFORM, 'optimize', ROOT / GLB_DESTINATION, OUT / 'stadium.glb', '--compress', 'meshopt',
             '--texture-compress', 'ktx2', '--simplify', 'false', '--join', 'false', '--flatten', 'false',
             '--palette', 'false', '--instance', 'false'])
        for filename, destination in OUTPUT_PATHS.items():
            if filename.endswith('.png'):
                shutil.copyfile(ROOT / destination, OUT / filename)
    metrics = stadium_metrics(OUT / 'stadium.glb')
    if sum((OUT / name).stat().st_size for name in OUTPUT_PATHS if name.endswith('.png')) > 16 * 1024**2:
        raise ValueError('Combined stadium PNGs exceed 16 MiB')
    report = {'job': 'env_a', 'sources': sources, 'stadium': metrics, 'artifacts': artifact_records(sources, metrics)}
    (OUT / METRICS_FILE).write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    (OUT / 'files.txt').write_text('\n'.join([*OUTPUT_PATHS, METRICS_FILE]) + '\n', encoding='utf-8')
    print(json.dumps({'stadium': metrics['statistics'], 'outputs': {name: (OUT / name).stat().st_size
                                                                  for name in OUTPUT_PATHS}}), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dry-run', action='store_true', help='Print the plan without network, Blender or writes')
    args = parser.parse_args()
    sources = source_plan()
    if args.dry_run:
        print(json.dumps({'sources': sources, 'blender': ['stadium', 'surfaces', 'stadium_ao'],
                          'compression': ['meshopt', 'KTX2'], 'outputs': OUTPUT_PATHS,
                          'reports': [METRICS_FILE, 'files.txt']}, indent=2))
        return
    build(sources)


if __name__ == '__main__':
    main()
