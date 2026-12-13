#!/usr/bin/env python3
"""Scores a calibration run: recall (planted bugs found) and precision (findings that are real) of the tester role.

  python3 score.py --db <swarm home>/swarm.db [--seeds 01,03] [--labels labels.json] [--baseline base.db] [--json]

A finding counts for a seed when all of the seed's `match` regexes hit its title, actual, expected and steps.
Findings that match no seed are either false positives or real pre-existing bugs. Tell them apart with
--baseline (the swarm.db of the same tasks on an unseeded checkout: findings with a similar title there are real)
and/or --labels ({"<finding id>": "real" | "false"}); unlabeled leftovers count as false positives, so the
precision printed is a lower bound until you label them.
"""
import argparse
import json
import os
import re
import sqlite3
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from swarm import jaccard  # noqa: E402


def load_findings(db):
    c = sqlite3.connect(db)
    c.row_factory = sqlite3.Row
    return [dict(r) for r in c.execute("SELECT * FROM findings ORDER BY id")]


def text_of(f):
    return " ".join(str(f.get(k) or "") for k in ("title", "actual", "expected", "steps")).lower()


def score(findings, seeds, labels=None, baseline=None):
    labels = labels or {}
    baseline = baseline or []
    hits = {s["id"]: [] for s in seeds}
    unmatched = []
    for f in findings:
        t = text_of(f)
        cands = [s for s in seeds if all(re.search(p, t, re.I) for p in s["match"])]
        # With many seeds several can match the same words: prefer one planted in the finding's feature.
        seed = next((s for s in cands if f.get("feature") in s["features"]), cands[0] if cands else None)
        if seed:
            hits[seed["id"]].append(f["id"])
        else:
            unmatched.append(f)
    real, false, unknown = [], [], []
    for f in unmatched:
        lab = labels.get(str(f["id"]))
        if lab == "real" or (lab is None and any(jaccard(f["title"], b["title"]) >= 0.5 for b in baseline)):
            real.append(f["id"])
        elif lab == "false":
            false.append(f["id"])
        else:
            unknown.append(f["id"])
    found = [sid for sid, ids in hits.items() if ids]
    seeded_findings = sum(len(v) for v in hits.values())
    judged = seeded_findings + len(false) + len(unknown)
    return {
        "seeds": len(seeds), "found": len(found),
        "recall": round(len(found) / len(seeds), 3) if seeds else None,
        "precision_lower_bound": round(seeded_findings / judged, 3) if judged else None,
        "findings": len(findings), "seed_findings": seeded_findings, "duplicates_per_found_seed":
            round(seeded_findings / len(found), 2) if found else None,
        "real_other": real, "false_positive": false, "unlabeled": unknown,
        "per_seed": {s["id"]: {"summary": s["summary"], "findings": hits[s["id"]]} for s in seeds},
    }


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--db", required=True)
    p.add_argument("--seeds", help="ids that were applied (default: all)")
    p.add_argument("--manifest", default=os.path.join(HERE, "seeds.json"))
    p.add_argument("--labels")
    p.add_argument("--baseline")
    p.add_argument("--json", action="store_true")
    a = p.parse_args()
    with open(a.manifest, encoding="utf-8") as f:
        seeds = json.load(f)["seeds"]
    if a.seeds:
        want = set(a.seeds.split(","))
        seeds = [s for s in seeds if s["id"] in want]
    labels = json.load(open(a.labels, encoding="utf-8")) if a.labels else {}
    base = load_findings(a.baseline) if a.baseline else []
    res = score(load_findings(a.db), seeds, labels, base)
    if a.json:
        print(json.dumps(res, indent=2))
        return
    print(f"recall {res['found']}/{res['seeds']} = {res['recall']}   precision >= {res['precision_lower_bound']}   "
          f"({res['findings']} findings, {res['seed_findings']} on seeds, {len(res['real_other'])} real other, "
          f"{len(res['false_positive'])} false, {len(res['unlabeled'])} unlabeled)")
    for sid, r in res["per_seed"].items():
        print(f"  [{'x' if r['findings'] else ' '}] {sid} {r['summary']}" + (f"  (F{', F'.join(map(str, r['findings']))})" if r["findings"] else ""))
    if res["unlabeled"]:
        print(f"label these in a labels file to tighten precision: {', '.join(f'F{i}' for i in res['unlabeled'])}")


if __name__ == "__main__":
    main()
