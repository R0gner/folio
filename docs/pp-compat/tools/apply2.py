import yaml
p='/home/user/research/matrix.yaml'; d=yaml.safe_load(open(p)); F={f['id']:f for f in d['features']}
n=0
for k in 'abcd':
    for e in yaml.safe_load(open(f'/home/user/research/verify/out-{k}.yaml')):
        f=F[e['id']]
        for a in ('view','edit','api'):
            if a in e and e[a]:
                v=dict(e[a]); 
                hs=[{'v':str(h.get('v') or h.get('version')),'status':h['status']} for h in (v.get('history') or []) if h.get('status') and h['status']!=v['status']]
                v.pop('history',None)
                if hs: v['history']=hs
                if v.get('since') is not None: v['since']=str(v['since'])
                if not v.get('note'): v.pop('note',None)
                f[a]=v
        f['verified']='2026-12-13'
        n+=1
F['DSH-01']['view']={'status':'open','since':None,'note':'noch nicht begonnen; feste Übersichtsseite zählt nicht'}
for f in d['features']:
    for a in ('view','edit','api'):
        x=f[a]
        if x['status'] in ('open','n/a'): x['since']=None
        for h in x.get('history') or []: assert 'v' in h and 'status' in h, (f['id'],h)
yaml.safe_dump(d,open(p,'w'),allow_unicode=True,sort_keys=False,width=200)
print(n, sum(1 for f in d['features'] if f.get('verified')))
