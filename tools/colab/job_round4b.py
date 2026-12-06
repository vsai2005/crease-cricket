# Graphics V2 round 4b (runs ON the VM): a recreated VM has no MPFB: install it (job_human_g4a, idempotent), then the
# characters with MakeHuman bowler / fielders and LOD, then the seated crowd from the MakeHuman fielder.
import os, runpy
runpy.run_path('/content/game/tools/colab/job_human_g4a.py', run_name='__main__')
os.environ['STEPS'] = 'characters,rig,animations,equipment,human_batter,human_players,lod'
runpy.run_path('/content/game/tools/colab/job_all.py', run_name='__main__')
first = open('/content/out/files.txt').read().split()
runpy.run_path('/content/game/tools/colab/job_crowd.py', run_name='__main__')
crowd = open('/content/out/files.txt').read().split()
open('/content/out/files.txt', 'w').write('\n'.join(f for f in first + crowd if not f.startswith('preview_')) + '\n')
