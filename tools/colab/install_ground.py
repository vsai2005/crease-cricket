"""Replace only the playing surface. Preserve the V3 stand lightmap, seats and compressed shell."""
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import sys

root=Path(__file__).resolve().parents[2]

def read(path):
    data=path.read_bytes()
    end=20+struct.unpack_from('<I',data,12)[0]
    return json.loads(data[20:end]),data[end+8:]

def install(src, dest):
    doc, old=read(root/'public/assets/stadium.glb')
    if any(n.get('name')=='Outfield' and 'scale' not in n for n in doc['nodes']):
        raise ValueError('Start from the quantized V3 stadium to avoid appending duplicate surface buffers')
    new, raw=read(src/'ground.glb')
    dest.mkdir(exist_ok=True)
    # Match by material semantic, since glTF encoders can reorder and rename images.
    def channels(d):
        for mat in d['materials']:
            if mat['name'] not in ('Stadium_Grass','Stadium_OutfieldApron','Stadium_Pitch'):
                continue
            for key,tex in {**mat,**mat['pbrMetallicRoughness']}.items():
                if key not in ('normalTexture','baseColorTexture','metallicRoughnessTexture'):
                    continue
                idx=d['textures'][tex['index']]['extensions']['KHR_texture_basisu']['source']
                yield (mat['name'],key),d['images'][idx]['bufferView']
    previous=dict(channels(doc))
    updated=dict(channels(new))
    assert previous.keys()==updated.keys() and len(previous)==7
    replacements={previous[k]:updated[k] for k in previous}
    data=bytearray()
    def put(blob):
        data.extend(bytes(-len(data)%4))
        offset=len(data)
        data.extend(blob)
        return offset
    def copy_view(view,source):
        a=view.get('byteOffset',0)
        return put(source[a:a+view['byteLength']])
    for i,v in enumerate(doc['bufferViews']):
        compressed=v.get('extensions',{}).get('EXT_meshopt_compression')
        if compressed:
            compressed['byteOffset']=copy_view(compressed,old)
        elif i in replacements:
            original=new['bufferViews'][replacements[i]]
            v.update(byteOffset=copy_view(original,raw),byteLength=original['byteLength'])
        else:
            assert v['buffer']==0
            v['byteOffset']=copy_view(v,old)
    views={}
    def accessor(index):
        a=new['accessors'][index].copy()
        i=a['bufferView']
        if i not in views:
            view=new['bufferViews'][i].copy()
            assert view['buffer']==0 and 'extensions' not in view
            view['byteOffset']=copy_view(view,raw)
            views[i]=len(doc['bufferViews'])
            doc['bufferViews'].append(view)
        a['bufferView']=views[i]
        doc['accessors'].append(a)
        return len(doc['accessors'])-1
    materials={m['name']:i for i,m in enumerate(doc['materials'])}
    for name in ('Outfield','Pitch','PitchShoulders'):
        target=next(n for n in doc['nodes'] if n.get('name')==name)
        source=next(n for n in new['nodes'] if n.get('name')==name)
        target.pop('scale',None)
        assert not any(k in source for k in ('scale','translation','rotation','matrix'))
        primitives=new['meshes'][source['mesh']]['primitives']
        for p in primitives:
            p['material']=materials[new['materials'][p['material']]['name']]
            p['indices']=accessor(p['indices'])
            p['attributes']={k:accessor(v) for k,v in p['attributes'].items()}
        doc['meshes'][target['mesh']]['primitives']=primitives
    data.extend(bytes(-len(data)%4))
    doc['buffers'][0]['byteLength']=len(data)
    header=json.dumps(doc,separators=(',',':')).encode()
    header+=b' '*(-len(header)%4)
    (dest/'stadium.glb').write_bytes(struct.pack('<4sIII4s',b'glTF',2,28+len(header)+len(data),len(header),b'JSON')+
        header+struct.pack('<I4s',len(data),b'BIN\0')+data)
    manifest=root/'assets/manifest.json'
    entries=json.loads(manifest.read_bytes())
    scans=json.loads((src/'scans.json').read_bytes())
    pending=[]
    for e in entries:
        path=root/e['path']
        if path.parent!=root/'public/assets/textures' or not (src/path.name).is_file():
            continue
        blob=(src/path.name).read_bytes()
        e.update(bytes=len(blob),sha256=hashlib.sha256(blob).hexdigest())
        pending.append((path,blob))
    assert len(pending)==7
    stadium=next(e for e in entries if e['asset_id']=='stadium')
    for scan in scans.values():
        assert any(s['sha256']==scan['sha256'] for s in stadium['source_assets'])
    stadium['status']='HQ ground built on Colab, V3 stands and lightmap retained. Live camera review pending.'
    stadium['modifications']+='. HQ turf collar, mower passes, worn clay and bevelled boundary approach.'
    for path,blob in pending:
        path.write_bytes(blob)
    manifest.write_bytes((json.dumps(entries,indent=2)+'\n').encode())
    subprocess.run([sys.executable,root/'tools/colab/install_assets.py',dest],check=True)

if __name__=='__main__':
    install(*map(Path,sys.argv[1:]))
