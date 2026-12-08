# Graphics V2 (runs ON the VM): MPFB install if needed + batter rebuild (job_human_g4a), then KTX2 compression.
import os, runpy, shutil
runpy.run_path('/content/game/tools/colab/job_human_g4a.py', run_name='__main__')
GT = '/content/node_modules/.bin/gltf-transform'
os.system(f'{GT} uastc /content/out/batter.glb /content/tmp_b.glb --slots "{{normalTexture,occlusionTexture,metallicRoughnessTexture}}" --level 2 --zstd 18')
os.system(f'{GT} etc1s /content/tmp_b.glb /content/out/batter_ktx.glb --slots "{{baseColorTexture,emissiveTexture}}" --quality 160')
open('/content/out/files.txt', 'w').write('batter_ktx.glb\npreview_side.png\npreview_front.png\n')
