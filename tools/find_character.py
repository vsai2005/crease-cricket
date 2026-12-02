import urllib.request,json,pathlib
base='https://api.github.com/repos/olccamy/CanvasPro/git/trees/master?recursive=1'
try:
 d=json.load(urllib.request.urlopen(urllib.request.Request(base,headers={'User-Agent':'Cricket'}),timeout=20))
 paths=[x for x in d['tree'] if 'assets/characters/quaternius/universal-base' in x['path']]
 pathlib.Path('.research/character-tree.json').write_text(json.dumps(paths))
 for x in paths: print(x['path'],x.get('size'))
except Exception as e: print(e)
