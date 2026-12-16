"""One CPU job, independent deliverables. Preserve partial output and diagnostics on failure."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import traceback
from zipfile import ZipFile

sys.path.insert(0,'/content/game/tools/colab')
from job_people_v3 import ASSETS, BAKERS, OUT, ROOT, blender, compress, ensure_mpfb
from job_env_a import SCANS, source_plan, download, extract_scan, GLTF_TRANSFORM

OUT.mkdir(exist_ok=True)
errors={}
def attempt(name, task):
    print('Starting',name,flush=True)
    try:
        task()
    except (Exception,SystemExit):
        errors[name]=traceback.format_exc()
        print(errors[name],flush=True)

def encode(name):
    path=ASSETS/(name+'.glb')
    if name=='equipment':
        subprocess.run([GLTF_TRANSFORM,'etc1s',path,OUT/path.name,'--quality','185'],check=True)
    else:
        compress(path,OUT/path.name,Path('/content')/path.name)

def proof(role):
    name='equipment' if role in ('bat','ball','white') else 'stadium' if role=='ground' else role
    blender(role,"import bpy,hq_views; bpy.ops.wm.read_factory_settings(use_empty=True); "
            f"bpy.ops.import_scene.gltf(filepath='{ASSETS}/{name}.glb'); hq_views.render('{role}')")

def people():
    ensure_mpfb()
    blender('rig',"import build_all; build_all.run_all(['characters','rig','animations'])")
    for role in roles:
        module=BAKERS[role]
        def character():
            expr='import human_batter; human_batter.build()' if role=='batter' else f"import human_players; human_players._build_role('{role}')"
            blender(role,expr)
            blender(module,f'import {module}; {module}.build()',marker=f'[{module}] baked')
            encode(role)
        attempt(role,character)

def surface():
    scratch=Path('/content/scans')
    scratch.mkdir(exist_ok=True)
    sources=source_plan()
    for asset,channels in SCANS.items():
        extract_scan(download(sources[asset],scratch),asset,channels,scratch)
    (OUT/'scans.json').write_text(json.dumps({k:sources[k] for k in SCANS},indent=2))
    os.environ['CREASE_ENV_A_SCANS']=str(scratch)
    blender('grounds',"import build_all; build_all.run_all(['stadium','surfaces'])")
    for path in (ASSETS/'textures').glob('stadium_*.png'):
        if any(key in path.name for key in ('pitch','grass','apron')):
            shutil.copy(path,OUT/path.name)
    blender('grass export',f"""import bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='{ASSETS}/stadium.glb')
for obj in list(bpy.context.scene.objects):
    if obj.name not in ('Pitch','PitchShoulders','Outfield'):
        bpy.data.objects.remove(obj,do_unlink=True)
bpy.ops.export_scene.gltf(filepath='/content/ground.glb',export_format='GLB')
""")
    subprocess.run([GLTF_TRANSFORM,'etc1s','/content/ground.glb',OUT/'ground.glb','--quality','215'],check=True)

stride_only = Path('/content/stride-only').exists()
roles = ('batter',) if stride_only else tuple(BAKERS)
if not stride_only:
    attempt('equipment',lambda: (blender('equipment','import equipment; equipment.build()'),encode('equipment')))
attempt('people',people)
if not stride_only:
    attempt('ground',surface)
for role in (roles if stride_only else ('bat','ball','white',*roles,'ground')):
    attempt('render-'+role,lambda: proof(role))
(OUT/'errors.json').write_text(json.dumps(errors,indent=2))
shutil.copy('/content/job.log',OUT/'build.log')
with ZipFile(OUT/'hq.zip','w') as archive:
    for path in OUT.rglob('*'):
        if path.is_file() and path.suffix!='.zip':
            archive.write(path,path.relative_to(OUT))
(OUT/'files.txt').write_text('hq.zip\n')
print('Failed stages:',list(errors),flush=True)
