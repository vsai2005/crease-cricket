"""Offline adjustments for the MPFB system pack after the opaque glTF export."""
import json
from pathlib import Path
import struct
import sys
from hq_cloth import tailor
from hq_hands import hands
from hq_portrait import sculpt
from hq_shape import shape_pads, bounds

def fit(src,dest):
    blob=bytearray(src.read_bytes())
    length=struct.unpack_from('<I',blob,12)[0]
    doc=json.loads(blob[20:20+length])
    binary=memoryview(blob)[28+length:]
    def stream(index,fmt):
        acc=doc['accessors'][index]
        view=doc['bufferViews'][acc['bufferView']]
        assert view['buffer']==0 and 'extensions' not in view
        base=view.get('byteOffset',0)+acc.get('byteOffset',0)
        stride=view.get('byteStride',struct.calcsize(fmt))
        return [(base+i*stride,struct.unpack_from(fmt,binary,base+i*stride)) for i in range(acc['count'])]
    removed=0
    for mesh in doc['meshes']:
        for p in mesh['primitives']:
            name=doc['materials'][p['material']]['name']
            if name.endswith('high-poly'):
                # The lens occupies a separate UV island. Opaque export turns this
                # transparent shell white and hides the iris on the inner globe.
                uv=stream(p['attributes']['TEXCOORD_0'],'<ff')
                acc=doc['accessors'][p['indices']]
                assert acc['componentType']==5123
                ix=stream(p['indices'],'<H')
                kept=[]
                for i in range(0,len(ix),3):
                    tri=[v[0] for _,v in ix[i:i+3]]
                    lens=[all(c>.8 for c in uv[j][1]) for j in tri]
                    assert all(lens) or not any(lens)
                    if all(lens):
                        removed+=1
                    else:
                        kept.extend(tri)
                for (at,_),j in zip(ix,kept):
                    struct.pack_into('<H',binary,at,j)
                acc['count']=len(kept)
            if name.endswith('_Skin'):
                # Tuck the lateral chest under the shirt without moving the exposed V-neck.
                for at,(x,y,z) in stream(p['attributes']['POSITION'],'<fff'):
                    if .056<abs(x)<.18 and 1.30<y<1.48 and z>0:
                        blend=min(1,(abs(x)-.056)/.024,(1.48-y)/.045)
                        struct.pack_into('<f',binary,at+8,z-.022*blend)
            attrs = p['attributes']
            shape_pads(doc,binary,stream,attrs,name)
            sculpt(src.stem,doc['materials'][p['material']],attrs,stream,binary)
            hands(doc,attrs,name,stream,binary)
            tailor(attrs,name,stream,binary)
            bounds(doc,attrs,stream)
    if removed!=980:
        raise ValueError(f'Unexpected lens topology in {src}: {removed} triangles')
    header=json.dumps(doc,separators=(',',':')).encode()
    header+=b' '*(-len(header)%4)
    dest.write_bytes(struct.pack('<4sIII4s',b'glTF',2,28+len(header)+len(binary),len(header),b'JSON')+
                     header+struct.pack('<I4s',len(binary),b'BIN\0')+binary.tobytes())

if __name__=='__main__':
    raw,output=map(Path,sys.argv[1:])
    output.mkdir(exist_ok=True)
    for role in ('batter','fielder','bowler','umpire'):
        fit(raw/(role+'.glb'),output/(role+'.glb'))
    if (raw/'fielder_lod.glb').exists():
        fit(raw/'fielder_lod.glb',output/'fielder_lod.glb')
