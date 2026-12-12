"""Graphics V3 stadium on a Colab (GPU) VM: stadium -> surfaces (CC0 ground scans) -> stadium_lightmap (Cycles bake)
-> meshopt + KTX2 -> /content/out/stadium.glb + stadium_v3_report.json + files.txt.
Run: GFX_SESSION=bake GFX_GPU=L4 tools/colab/gfx.sh job tools/colab/job_stadium_v3.py <out dir>"""
import json
import os
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, '/content/game/tools/colab')
from job_env_a import (BLENDER, GLTF_TRANSFORM, OUT, ROOT, SCANS, GLB_DESTINATION, download, extract_scan, run,
                       source_plan, stadium_metrics)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    sources = {k: v for k, v in source_plan().items() if k in SCANS}
    t0 = time.time()
    with tempfile.TemporaryDirectory(prefix='stadium-v3-', dir='/content') as temp:
        scratch = Path(temp)
        for asset, source in sources.items():
            extract_scan(download(source, scratch), asset, SCANS[asset], scratch)
        expression = ("import sys; sys.path.insert(0, '/content/game'); "
                      "from tools.cricket import build_all; build_all.run_all(['stadium', 'surfaces', 'stadium_lightmap'])")
        log = Path('/content/out/blender_stadium.log')
        env = {**os.environ, 'CREASE_ENV_A_SCANS': str(scratch)}
        import subprocess
        result = subprocess.run([str(BLENDER), '-b', '--factory-startup', '--python-exit-code', '1', '--python-expr', expression],
                                cwd=ROOT, env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        log.write_text(result.stdout, encoding='utf-8')
        print('\n'.join(l for l in result.stdout.splitlines() if l.startswith(('[build_all]', '[stadium', 'Error', 'Traceback'))
                        or 'Error' in l)[-6000:], flush=True)
        if result.returncode:
            print(result.stdout[-6000:], flush=True)
            raise SystemExit(f'Blender failed ({result.returncode})')
        run([GLTF_TRANSFORM, 'optimize', ROOT / GLB_DESTINATION, OUT / 'stadium.glb', '--compress', 'meshopt',
             '--texture-compress', 'ktx2', '--simplify', 'false', '--join', 'false', '--flatten', 'false',
             '--palette', 'false', '--instance', 'false', '--texture-size', '4096'])
    report_line = next((l for l in log.read_text(encoding='utf-8').splitlines() if l.startswith('[stadium_lightmap] report')), '')
    try:  # env-a's metrics expect vertex AO on every primitive; V3 bakes a lightmap (only the seats keep COLOR_0)
        metrics = stadium_metrics(OUT / 'stadium.glb')
    except ValueError as error:
        metrics = {'statistics': {'note': f'env-a metrics skipped: {error}'}}
    report = {'job': 'stadium_v3', 'minutes': round((time.time() - t0) / 60, 1), 'bake': report_line,
              'stadium': metrics.get('statistics', metrics), 'bytes': (OUT / 'stadium.glb').stat().st_size}
    (OUT / 'stadium_v3_report.json').write_text(json.dumps(report, indent=2, default=str) + '\n', encoding='utf-8')
    import shutil
    shutil.copyfile(ROOT / 'public/assets/stadium_seats.bin', OUT / 'stadium_seats.bin')
    (OUT / 'files.txt').write_text('stadium.glb\nstadium_seats.bin\nstadium_v3_report.json\nblender_stadium.log\n', encoding='utf-8')
    print(json.dumps({k: report[k] for k in ('minutes', 'bytes', 'bake')}), flush=True)


if __name__ == '__main__':
    main()
