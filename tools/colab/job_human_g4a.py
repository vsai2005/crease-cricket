# Graphics V2 G4a (runs ON the Colab VM): MakeHuman players built on Colab, not on the laptop.
# 1) Install the MPFB extension (MakeHuman for Blender, extensions.blender.org) into the VM's Blender 5.3 and the CC0
#    MakeHuman system assets pack into MPFB's user data folder (idempotent).
# 2) Rebuild the character chain (characters -> rig -> animations -> equipment -> human_batter) exactly as the local
#    build does, with preview renders, and return batter.glb + previews for comparison with the laptop build.
import glob, os, re, subprocess, urllib.parse, urllib.request, zipfile
BL = '/content/blender-5.3.0-linux-x64/blender'
CFG = '/root/.config/blender/5.3'
def sh(cmd, check=True):
    print('$', cmd[:300], flush=True)
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    print((r.stdout or '')[-2500:], (r.stderr or '')[-2500:], flush=True)
    if check and r.returncode: raise SystemExit(f'failed ({r.returncode})')
    return r

def ensure_mpfb():
    """Install the existing MPFB extension and CC0 assets without rebuilding the batter."""
    extension_pattern = f'{CFG}/extensions/*/mpfb/__init__.py'
    if not glob.glob(extension_pattern):
        sh(f'{BL} --online-mode -b --factory-startup --command extension sync', check=False)
        sh(f'{BL} --online-mode -b --factory-startup --command extension install --enable mpfb', check=False)
        if not glob.glob(extension_pattern):
            # Fallback: the extensions.blender.org JSON API lists the package archive URL.
            api = urllib.request.urlopen('https://extensions.blender.org/api/v1/extensions/').read().decode()
            m = re.search(r'"id":\s*"mpfb".*?"archive_url":\s*"([^"]+)"', api, re.S)
            if not m: raise SystemExit('MPFB archive URL not found')
            urllib.request.urlretrieve(m.group(1), '/content/mpfb.zip')
            sh(f'{BL} -b --factory-startup --command extension install-file -r user_default --enable /content/mpfb.zip')
    extensions = sorted(glob.glob(extension_pattern))
    if not extensions:
        raise SystemExit('MPFB extension was not installed')
    print('mpfb:', extensions, flush=True)
    ext_dir = os.path.dirname(extensions[0])
    repo = os.path.basename(os.path.dirname(ext_dir))
    os.environ['CREASE_MPFB_MODULE'] = f'bl_ext.{repo}.mpfb'
    data = f'{CFG}/extensions/.user/{repo}/mpfb/data'

    # --- 2. CC0 MakeHuman system assets (267 MB) --------------------------------------------------------------------------
    if not os.path.isdir(f'{data}/clothes'):
        page = urllib.request.urlopen('https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html').read().decode()
        link = re.search(r'href="([^"]*makehuman_system_assets_cc0\.zip)"', page)
        if not link: raise SystemExit('system assets zip link not found')
        url = urllib.parse.urljoin('https://static.makehumancommunity.org/assets/assetpacks/', link.group(1))
        print('assets:', url, flush=True)
        sh(f'wget -q "{url}" -O /content/mh_assets.zip')
        os.makedirs(data, exist_ok=True)
        import hashlib
        with open('/content/mh_assets.zip', 'rb') as pack:
            digest = hashlib.file_digest(pack, 'sha256').hexdigest()
        if digest != 'b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107':
            raise ValueError('MakeHuman CC0 system pack changed. Review its licence and hash before use.')
        with zipfile.ZipFile('/content/mh_assets.zip') as z: z.extractall(data)
        os.remove('/content/mh_assets.zip')
        # The pack may extract into a subfolder: MPFB expects data/clothes, data/skins, ...
        if not os.path.isdir(f'{data}/clothes'):
            sub = sorted(glob.glob(f'{data}/*/clothes'))
            if sub: sh(f'cp -rn {os.path.dirname(sub[0])}/* {data}/')
    if not all(os.path.isdir(f'{data}/{category}') for category in ('clothes', 'skins')):
        raise SystemExit(f'MPFB system assets were not installed in {data}')
    print('mpfb data:', sorted(os.listdir(data))[:20], flush=True)


def main():
    ensure_mpfb()
    os.makedirs('/content/out', exist_ok=True)
    # --- 3. Character chain -------------------------------------------------------------------------------------------------
    os.environ['CREASE_PREVIEW'] = '/content/out/preview'
    os.makedirs('/content/out/preview', exist_ok=True)
    expr = ("import sys; sys.path[:0]=['/content/game/tools/cricket','/content/game']; import build_all; "
            "build_all.run_all(['characters','rig','animations','equipment','human_batter'])")
    sh(f'cd /content/game && {BL} -b --factory-startup --python-exit-code 1 --python-expr "{expr}"')
    sh('cp /content/game/public/assets/batter.glb /content/out/batter.glb')
    previews = []
    for f in sorted(os.listdir('/content/out/preview')):
        os.replace(f'/content/out/preview/{f}', f'/content/out/preview_{f}'); previews.append(f'preview_{f}')
    files = ['batter.glb'] + previews
    for f in files: print(f, os.path.getsize(f'/content/out/{f}') // 1024, 'KB', flush=True)
    open('/content/out/files.txt', 'w').write('\n'.join(files) + '\n')


if __name__ == "__main__":
    main()
