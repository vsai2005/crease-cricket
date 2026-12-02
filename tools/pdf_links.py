from pypdf import PdfReader
r=PdfReader('Cricket_Game_Master_Blueprint_v4.2.pdf')
for i in [5,6,20]:
 for a in r.pages[i].get('/Annots',[]):
  d=a.get_object().get('/A',{});u=d.get('/URI')
  if u: print(u)
