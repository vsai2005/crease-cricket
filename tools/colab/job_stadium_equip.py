# Graphics V2 (runs ON the VM): stadium (+surfaces, baked AO) and equipment rebuild, compressed.
import os, runpy
os.environ['STEPS'] = 'stadium,surfaces,stadium_ao,equipment'
runpy.run_path('/content/game/tools/colab/job_all.py', run_name='__main__')
