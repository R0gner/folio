import yaml, json, sys, re
R = '/home/user/research/'
m = yaml.safe_load(open(R+'matrix.yaml'))
dm = yaml.safe_load(open(R+'datamodel.yaml'))
hist = json.load(open(R+'history.json'))
dates = {"0.1.0":"10.12.","0.1.3":"10.12.","0.2.0":"10.12.","0.2.1":"10.12.","0.2.7":"11.12.","0.2.8":"12.12.","0.2.10":"12.12."}
notes = open(R+'consolidation-notes.md').read()
qn = open(R+'questions.md').read().split('## Umgesetzt')
qs = re.findall(r'^- (.+)$', qn[0], re.M)
done = re.findall(r'^- (.+)$', qn[1], re.M)
unsure = re.findall(r'^- (.+)$', notes.split('## Zeilen')[1], re.M)[:-1]
feats = [{k: f[k] for k in ('id','area','name','desc','logic','weight','pp_since')} | {a: {'s': f[a]['status'], 'v': f[a].get('since'), 'n': f[a].get('note') or ''} for a in ('view','edit','api')} for f in m['features']]
ents = [{'e': e, 'n': len(fs), 'r': sum(1 for x in fs if x['read']), 'w': sum(1 for x in fs if x['write']),
         'miss': [x['field'] for x in fs if not x['read']]} for e, fs in dm['entities'].items()]
data = {'areas': m['areas'], 'feats': feats, 'hist': hist, 'ents': ents, 'qs': qs, 'done': done, 'unsure': unsure}
tpl = open(R+'tools/page.html').read()
js = json.dumps(data, ensure_ascii=False).replace('</', '<\\/')
open(R+'out/index.html','w').write(tpl.replace('__DATA__', js))
print(len(qs), len(unsure), len(ents))
