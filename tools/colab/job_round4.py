# Graphics V2 round 4 (runs ON the VM): stadium + pavilion + pitch + baked AO, all characters (thicker pads), then the
# seated crowd from the new fielder. One job; file lists merged.
import os, runpy
os.environ['STEPS'] = 'stadium,surfaces,stadium_ao,characters,rig,animations,equipment,human_batter,human_players,lod'
runpy.run_path('/content/game/tools/colab/job_all.py', run_name='__main__')
first = open('/content/out/files.txt').read().split()
runpy.run_path('/content/game/tools/colab/job_crowd.py', run_name='__main__')
crowd = open('/content/out/files.txt').read().split()
open('/content/out/files.txt', 'w').write('\n'.join(first + crowd) + '\n')
