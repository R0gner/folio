import yaml, json, sys
d = yaml.safe_load(open(sys.argv[1]))
V = ["0.1.0","0.1.1","0.1.2","0.1.3","0.1.4","0.1.5","0.1.6","0.1.7","0.2.0","0.2.1","0.2.2","0.2.3","0.2.4","0.2.5","0.2.6","0.2.7","0.2.8","0.2.9","0.2.10"]
key = lambda v: tuple(int(x) for x in v.split('.'))
PTS = {"done":1,"partial":0.5,"open":0}
def at(a, v):
    if a["status"] == "n/a": return "n/a"
    ev = [(h["v"], h["status"]) for h in (a.get("history") or [])]
    if a.get("since"): ev.append((a["since"], a["status"]))
    st = "open"
    for ver, s in sorted(ev, key=lambda e: key(e[0])):
        if key(ver) <= key(v): st = s
    return st
def score(f, v, aspects):
    s = [PTS[at(f[a], v)] for a in aspects if at(f[a], v) != "n/a"]
    return sum(s)/len(s) if s else None
feats = [f for f in d["features"] if f.get("view",{}).get("status") != "not_planned"]
out = []
for v in V:
    row = {"v": v}
    for name, asp in [("ui", ["view","edit"]), ("view", ["view"]), ("edit", ["edit"]), ("api", ["view","api"])]:
        sc = [(score(f, v, asp), f["weight"]) for f in feats]
        sc = [x for x in sc if x[0] is not None]
        row[name] = round(100*sum(s for s,_ in sc)/len(sc), 1)
        row[name+"_w"] = round(100*sum(s*w for s,w in sc)/sum(w for _,w in sc), 1)
    out.append(row)
json.dump(out, open(sys.argv[2], "w"), indent=1)
for r in out: print(r)
