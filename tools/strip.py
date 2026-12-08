"""Join PNG frames side by side: python tools/strip.py out.png in1.png in2.png ... (8-bit RGB/RGBA, no deps)."""
import struct, sys, zlib
def read(p):
    d = open(p, 'rb').read(); i = 8; idat = b''
    while i < len(d):
        L = struct.unpack('>I', d[i:i + 4])[0]; t = d[i + 4:i + 8]; c = d[i + 8:i + 8 + L]
        if t == b'IHDR': w, h, _, ct = struct.unpack('>IIBB', c[:10])
        elif t == b'IDAT': idat += c
        i += 12 + L
    raw = zlib.decompress(idat); bpp = 4 if ct == 6 else 3; st = w * bpp; rows = []; prev = bytearray(st); q = 0
    for _ in range(h):
        f = raw[q]; line = bytearray(raw[q + 1:q + 1 + st]); q += 1 + st
        for x in range(st):
            a = line[x - bpp] if x >= bpp else 0; b = prev[x]; c = prev[x - bpp] if x >= bpp else 0
            if f == 1: line[x] = (line[x] + a) & 255
            elif f == 2: line[x] = (line[x] + b) & 255
            elif f == 3: line[x] = (line[x] + ((a + b) >> 1)) & 255
            elif f == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(bytes(v for k, v in enumerate(line) if k % bpp < 3)); prev = line
    return w, h, rows
imgs = [read(p) for p in sys.argv[2:]]
h = imgs[0][1]; rows = [b''.join(im[2][y] for im in imgs) for y in range(h)]
ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
open(sys.argv[1], 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', sum(i[0] for i in imgs), h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(b''.join(b'\x00' + r for r in rows), 6)) + ch(b'IEND', b''))
