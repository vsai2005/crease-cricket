# Graphics V2 (runs ON the Colab VM): compress the character textures to KTX2 only. Meshes, skins, animations and the
# empty socket nodes (Socket_BatGrip...) are untouched: `optimize` would prune empty leaf nodes and quantize skinned
# positions. Colour maps -> ETC1S (small), normal / data maps -> UASTC (quality). Inputs uploaded to /content/in.
import os, subprocess
GT = '/content/node_modules/.bin/gltf-transform'
os.makedirs('/content/out', exist_ok=True)
def sh(cmd):
    print('$', cmd, flush=True)
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    print((r.stdout or '')[-1200:], (r.stderr or '')[-1200:], flush=True)
    if r.returncode: raise SystemExit(f'failed ({r.returncode})')
files = []
for name in sorted(f for f in os.listdir('/content/in') if f.endswith('.glb')):
    src, mid, out = f'/content/in/{name}', f'/content/tmp_{name}', f'/content/out/{name}'
    sh(f'{GT} uastc {src} {mid} --slots "{{normalTexture,occlusionTexture,metallicRoughnessTexture}}" --level 2 --zstd 18')
    sh(f'{GT} etc1s {mid} {out} --slots "{{baseColorTexture,emissiveTexture}}" --quality 160')
    print(name, os.path.getsize(src) // 1024, '->', os.path.getsize(out) // 1024, 'KB', flush=True)
    files.append(name)
open('/content/out/files.txt', 'w').write('\n'.join(files) + '\n')
