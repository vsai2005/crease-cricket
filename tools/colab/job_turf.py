"""CPU Colab job: the premium turf scan. GFX_BATTER_ONLY=1 bash tools/colab/gfx.sh job tools/colab/job_turf.py <staging>.

ambientCG Grass004 (CC0) divided by its own mean colour and halved, so the shader can multiply it over the painted field.
"""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import subprocess
import urllib.request
import zipfile
import numpy as np
from PIL import Image

URL = 'https://ambientcg.com/get?file=Grass004_1K-JPG.zip'
DIGEST = '9e1c60da44b34a9738b1256ba827541f097dc583521b1d281e61b5f4b4217bc5'
out = Path('/content/out'); out.mkdir(exist_ok=True)
data = urllib.request.urlopen(urllib.request.Request(URL, headers={'User-Agent': 'asset-fetch/1.0'}), timeout=120).read()
with zipfile.ZipFile(BytesIO(data)) as z:
    scan = z.read('Grass004_1K-JPG_Color.jpg')
digest = sha256(scan).hexdigest()
print('Grass004 colour', digest)
if digest != DIGEST:
    raise ValueError('Grass004 changed. Check its licence and hash before use.')
srgb = np.asarray(Image.open(BytesIO(scan)).convert('RGB'), np.float64)/255
linear = np.where(srgb <= .04045, srgb/12.92, ((srgb+.055)/1.055)**2.4)
# Flatten slow lighting across the scan, which would show as a grid when it repeats (wrap-around blur, 1/8 of the tile).
f = np.fft.fftfreq(linear.shape[0])
low = np.exp(-(f[:, None]**2+f[None, :]**2)*2*(np.pi*linear.shape[0]/16)**2)
for c in range(3):
    slow = np.fft.ifft2(np.fft.fft2(linear[:, :, c])*low).real
    linear[:, :, c] /= slow
ratio = np.clip(linear/linear.mean((0, 1))*.5, 0, 1)
encoded = np.where(ratio <= .0031308, ratio*12.92, 1.055*np.maximum(ratio, 1e-9)**(1/2.4)-.055)
Image.fromarray(np.uint8(encoded*255+.5)).save('/content/turf.png')
subprocess.run(['toktx', '--t2', '--genmipmap', '--assign_oetf', 'srgb', '--assign_primaries', 'bt709', '--encode', 'etc1s', '--qlevel', '190',
                str(out/'turf_scan.ktx2'), '/content/turf.png'], check=True)
Image.open('/content/turf.png').convert('RGB').save(out/'turf.jpg', quality=90)
print('turf', (out/'turf_scan.ktx2').stat().st_size, 'bytes')
(out/'files.txt').write_text('turf_scan.ktx2\nturf.jpg\n')
