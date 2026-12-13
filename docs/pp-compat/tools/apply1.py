import yaml
p='/home/user/research/matrix.yaml'; d=yaml.safe_load(open(p))
F={f['id']:f for f in d['features']}
NA=lambda n=None: {'status':'n/a','since':None, **({'note':n} if n else {})}
for i,n in [('DAT-08','entfällt: Folio speichert jede Änderung sofort'),('EIN-04','entfällt: Proxy ist Serverkonfiguration'),('EIN-05','entfällt: Updates über das Docker-Image'),('EIN-06','entfällt: Web-Pendant ist Upload/Drop im Import'),('EIN-07','entfällt: Desktop-Startseite')]:
    F[i]['view']=NA(n); F[i]['edit']=NA(); F[i]['api']=NA()
for f in d['features']: f.pop('desktop_only',None)
F['DAT-07']['view']['note']='Log > Backups; eigener Mechanismus, kann mehr als PP'
for i in ('DSH-02','DSH-03','DSH-04'):
    F[i]['view']={'status':'open','since':None,'note':'konfigurierbare Dashboards noch nicht begonnen; feste Übersichtsseite zählt nicht'}
F['EIN-03']['view']={'status':'done','since':'0.1.0','note':'Folio-API liest alles, was die PP-API liest (Dateien, Wertpapiere, Konten, Bestände, Performance, Trades)'}
F['EIN-03']['api']={'status':'done','since':'0.2.0','note':'PP-API schreibt nur Wertpapier ändern/löschen; Folio schreibt fast das ganze Modell. Fehlt: Kostenmethode gleitender Durchschnitt als Parameter'}
F['EIN-03']['desc']='PP hat seit 0.89 eine lokale REST-API mit 16 MCP-Tools; Folio bietet dasselbe über das Netz.'
def add(after, f):
    i=[x['id'] for x in d['features']].index(after); d['features'].insert(i+1,f)
add('BUC-18',{'id':'BUC-19','area':'BUC','name':'Kapitalmaßnahmen abbilden','desc':'Spin-off, Fusion, Wahldividende, Insolvenz; PP hat dafür keine eigene Funktion, sondern dokumentierte Abläufe aus normalen Buchungen (Ein-/Auslieferung, Einlage).','logic':'core','weight':2,'pp_since':'vor 2021',
 'view':NA('Ergebnis erscheint in den normalen Buchungen'),'edit':{'status':'open','since':None,'note':'hängt an der Buchungserfassung in der UI'},'api':{'status':'done','since':'0.2.0','note':'über die passenden Buchungstypen'},
 'sources':['handbuch: en/how-to/corporate-actions/*','client: keine eigene Maske']})
add('DAT-09',{'id':'DAT-10','area':'DAT','name':'Beispieldatei','desc':'Mitgeliefertes Demo-Portfolio (Kommer) zum Ausprobieren.','logic':'client','weight':1,'pp_since':'vor 2021',
 'view':{'status':'done','since':'0.1.0','note':'öffentliche Live-Demo mit der Kommer-Beispieldatei'},'edit':NA(),'api':NA(),'sources':['client: OpenSampleHandler, parts/kommer.xml','folio: Live-Demo (GitHub Pages)']})
last_ans=[x['id'] for x in d['features'] if x['area']=='ANS'][-1]
n=max(int(x['id'][4:]) for x in d['features'] if x['area']=='ANS')+1
add(last_ans,{'id':f'ANS-{n:02d}','area':'ANS','name':'Erklär-Tooltips zu Kennzahlen','desc':'Info-Symbole, die erklären, wie eine Kennzahl berechnet wird (z. B. TTWROR, IZF, Kaufkraft).','logic':'client','weight':1,'pp_since':'vor 2021',
 'view':{'status':'open','since':None,'note':'Inspirationsquelle: welche Erklärungen PP zeigt, prüfen'},'edit':NA(),'api':NA(),'sources':['client: util/InfoToolTip']})
yaml.safe_dump(d,open(p,'w'),allow_unicode=True,sort_keys=False,width=200)
print(len(d['features']))
