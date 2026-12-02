import urllib.request,json,pathlib
repos=['harun-yardimci/agentflow','andyyaro/orkestra','ryderderder/orchestrator','zetbrush/multiagents']
results=[]
for repo in repos:
 try:
  req=urllib.request.Request('https://api.github.com/repos/'+repo,headers={'User-Agent':'Cricket-Development'})
  d=json.load(urllib.request.urlopen(req,timeout=20))
  results.append({k:d.get(k) for k in ['full_name','pushed_at','archived','license','default_branch','size']})
  for name in ['README.md','LICENSE']:
   try:
    b=urllib.request.urlopen('https://raw.githubusercontent.com/'+repo+'/'+d['default_branch']+'/'+name,timeout=15).read()
    pathlib.Path('docs/research/'+repo.split('/')[1]+'-'+name).write_bytes(b)
   except Exception: pass
 except Exception as e: results.append({'repo':repo,'error':str(e)})
pathlib.Path('docs/research/repositories.json').write_text(json.dumps(results,indent=2))
req=urllib.request.Request('https://api.github.com/repos/NoLimitNexus/game-models/git/trees/main?recursive=1',headers={'User-Agent':'Cricket-Development'})
d=json.load(urllib.request.urlopen(req,timeout=20))
pathlib.Path('.research/model-tree.json').write_text(json.dumps(d))
for f in d.get('tree',[]):
 if any(x in f['path'].lower() for x in ['license','base','human','mannequin']): print(f['path'],f.get('size'))
