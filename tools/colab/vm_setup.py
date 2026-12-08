# Runs ON the Colab VM (via `colab exec -f`): installs Blender 5.3.0 (Linux), unpacks the uploaded game bundle and
# installs the glTF optimiser (gltf-transform + KTX-Software's toktx for KTX2). Idempotent: a second run reuses them.
import os, subprocess, tarfile, urllib.request, shutil
BL_VER = '5.3.0'
BL_DIR = f'/content/blender-{BL_VER}-linux-x64'
def sh(cmd):
    print('$', cmd, flush=True)
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    print((r.stdout or '')[-1500:], (r.stderr or '')[-1500:], flush=True)
    if r.returncode: raise SystemExit(f'failed ({r.returncode}): {cmd}')
if not os.path.exists(f'{BL_DIR}/blender'):
    url = f'https://download.blender.org/release/Blender{BL_VER.rsplit(".", 1)[0]}/blender-{BL_VER}-linux-x64.tar.xz'
    sh(f'cd /content && wget -q {url} -O blender.tar.xz && tar -xf blender.tar.xz && rm blender.tar.xz')
sh('apt-get -qq install -y libxi6 libxkbcommon0 libsm6 libxrender1 libgl1 > /dev/null 2>&1 || true')
sh(f'{BL_DIR}/blender --version | head -1')
if os.path.exists('/content/game.tgz'):
    shutil.rmtree('/content/game', ignore_errors=True); os.makedirs('/content/game')
    with tarfile.open('/content/game.tgz') as t: t.extractall('/content/game')
    print('bundle unpacked', flush=True)
if not shutil.which('toktx'):
    sh('cd /content && wget -q https://github.com/KhronosGroup/KTX-Software/releases/download/v4.4.0/KTX-Software-4.4.0-Linux-x86_64.deb -O ktx.deb && dpkg -i ktx.deb > /dev/null && rm ktx.deb')
sh('toktx --version || true')
if not os.path.exists('/content/node_modules/@gltf-transform/cli'):
    sh('cd /content && npm install --silent --no-audit --no-fund @gltf-transform/cli@4 > /dev/null')
sh('node --version && /content/node_modules/.bin/gltf-transform --version')
