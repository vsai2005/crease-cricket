import pathlib,urllib.request,re
out=pathlib.Path('public/fonts');out.mkdir(parents=True,exist_ok=True)
url='https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=Inter:wght@400;500;600&display=swap'
req=urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'})
css=urllib.request.urlopen(req,timeout=20).read().decode()
for i,u in enumerate(dict.fromkeys(re.findall(r'url\((https[^)]+)\)',css))):
 name='font_'+str(i)+'.woff2';(out/name).write_bytes(urllib.request.urlopen(u,timeout=20).read());css=css.replace(u,'/fonts/'+name)
(out/'fonts.css').write_text(css)
for repo,name in [('google/fonts','ofl/barlowcondensed/OFL.txt'),('google/fonts','ofl/inter/OFL.txt')]:
 try:(pathlib.Path('assets/licenses')/(name.split('/')[1]+'-OFL.txt')).write_bytes(urllib.request.urlopen('https://raw.githubusercontent.com/'+repo+'/main/'+name,timeout=20).read())
 except Exception as e:print(e)
print('Local fonts downloaded')
