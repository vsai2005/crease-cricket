"""CPU-only round trip. Inspect the uploaded batter and export a tiny Blender mesh report."""
from pathlib import Path
import subprocess

out = Path('/content/out')
out.mkdir(exist_ok=True)
subprocess.run([
    '/content/blender-5.3.0-linux-x64/blender', '-b', '--factory-startup', '--disable-autoexec',
    '--python-exit-code', '1', '--python-expr', """
import bpy, hashlib, json, pathlib
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=.036)
mesh = bpy.context.object.data
mesh.calc_loop_triangles()
report = dict(blender=bpy.app.version_string, triangles=len(mesh.loop_triangles),
              batter_sha256=hashlib.sha256(pathlib.Path('public/assets/batter.glb').read_bytes()).hexdigest())
pathlib.Path('/content/out/smoke.json').write_text(json.dumps(report, indent=2) + '\\n')
""" ], check=True, cwd='/content/game')
(out / 'files.txt').write_text('smoke.json\n')
