# Graphics V2 (runs ON the VM): rebuild the MakeHuman bowler (human_players), bake the hand-keyed "Bowl" clip into it
# (anim_bowl.py, with previews), compress textures to KTX2.
import os, runpy, subprocess, shutil
runpy.run_path('/content/game/tools/colab/job_anim_bowl.py', run_name='__main__')
GT = '/content/node_modules/.bin/gltf-transform'
os.system(f'{GT} uastc /content/out/bowler.glb /content/tmp_bw.glb --slots "{{normalTexture,occlusionTexture,metallicRoughnessTexture}}" --level 2 --zstd 18')
os.system(f'{GT} etc1s /content/tmp_bw.glb /content/out/bowler_ktx.glb --slots "{{baseColorTexture,emissiveTexture}}" --quality 160')
files = open('/content/out/files.txt').read().split() + ['bowler_ktx.glb']
open('/content/out/files.txt', 'w').write('\n'.join(files) + '\n')
