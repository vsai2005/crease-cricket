# Graphics V2 G4 (runs ON the VM): MakeHuman bowler + fielders (human_players.py) and the matching fielder LOD.
import os, runpy
os.environ['STEPS'] = 'characters,rig,animations,equipment,human_batter,human_players,lod'
runpy.run_path('/content/game/tools/colab/job_all.py', run_name='__main__')
