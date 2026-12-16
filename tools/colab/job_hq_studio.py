"""Colab-only studio views of the fitted, pre-meshopt characters.

Upload a flat zip of the fitted character GLBs to /content/fitted.zip.
Decode the embedded KTX2 level zero into PNGs before invoking Blender.
"""
import json
from pathlib import Path
import struct
import subprocess
import sys
from zipfile import ZipFile

sys.path.insert(0, '/content/game/tools/colab')
from job_people_v3 import OUT, blender


def unpack(role, blob):
    work = Path('/content') / ('proof-' + role)
    work.mkdir(exist_ok=True)
    length = struct.unpack_from('<I', blob, 12)[0]
    doc = json.loads(blob[20:20+length])
    data = blob[28+length:]
    (work/'mesh.bin').write_bytes(data)
    doc['buffers'][0]['uri'] = 'mesh.bin'
    for key in ('extensionsRequired', 'extensionsUsed'):
        doc[key].remove('KHR_texture_basisu')
        if not doc[key]:
            del doc[key]
    for tex in doc['textures']:
        tex['source'] = tex['extensions'].pop('KHR_texture_basisu')['source']
        if not tex['extensions']:
            del tex['extensions']
    for i, image in enumerate(doc['images']):
        view = doc['bufferViews'][image.pop('bufferView')]
        offset = view.get('byteOffset', 0)
        source = work/f'{i}.ktx2'
        source.write_bytes(data[offset:offset+view['byteLength']])
        image.update(mimeType='image/png', uri=f'{i}.png')
        subprocess.run(['ktx','extract','--transcode','rgba8',source,work/image['uri']],check=True)
    path = work/'actor.gltf'
    path.write_text(json.dumps(doc))
    return path


OUT.mkdir(exist_ok=True)
with ZipFile('/content/fitted.zip') as archive:
    for role in ('batter','fielder','bowler','umpire','fielder_lod'):
        print('Preparing',role,flush=True)
        path = unpack(role, archive.read(role+'.glb'))
        blender(role, "import bpy,hq_views; bpy.ops.wm.read_factory_settings(use_empty=True); "
                f"assert bpy.ops.import_scene.gltf(filepath='{path}') == {{'FINISHED'}}; hq_views.render('{role}',resolution=432,samples=2)")
with ZipFile(OUT/'studio.zip','w') as archive:
    for path in (OUT/'proofs').glob('*.png'):
        archive.write(path,path.name)
    assert len(archive.namelist()) == 35
(OUT/'files.txt').write_text('studio.zip\n')
