import urllib.request,json,pathlib,hashlib
base='https://raw.githubusercontent.com/olccamy/CanvasPro/master/assets/characters/quaternius/universal-base/'
out=pathlib.Path('assets/originals/quaternius');out.mkdir(parents=True,exist_ok=True)
names=['SOURCE.md','Superhero_Male_FullBody.gltf','Superhero_Male_FullBody.bin']
for name in names:
 data=urllib.request.urlopen(base+name,timeout=40).read();(out/name).write_bytes(data)
d=json.loads((out/names[1]).read_text()); textures={i['uri'] for i in d.get('images',[]) if 'uri' in i}
for name in textures:
 data=urllib.request.urlopen(base+name,timeout=40).read();(out/name).write_bytes(data)
print('Character acquired:',len(textures),'textures');print((out/'SOURCE.md').read_text())
