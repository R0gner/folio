#!/usr/bin/env python3
"""How well did a swarm run work? The same few numbers for every run, whatever its scope.

  python3 metrics.py <swarm home> [--extra extra.json] [--spotcheck spotcheck.json] [--score score.json] [--row]

Reads the queue database (read-only), the transcripts and the screenshot names; prints JSON, or with --row the line for
calibration/runs.md. What each number means and how it is computed is written there.

extra.json       corrections by hand: {"kinds": {"<cluster key>": kind}, "duplicate_clusters": ["<cluster key>", ...]}
                 for clusters that turned out to be another cluster's root cause, "notes": [...].
spotcheck.json   {"sample": 60, "flaws": [{"id", "what", "reported": bool, "opened": bool}]}: every visible flaw a second
                 pair of eyes saw on a random sample of the run's screenshots.
score.json       output of calibration/score.py --json for a run on the seeded checkout.
"""
import argparse
import collections
import glob
import json
import os
import re
import sqlite3

from swarm import EXPLORE, KINDS

ROLES = ("planner", "tester", "critic", "reviewer")
PAGES = {  # words in a screenshot name -> page; first match wins
    "securities-mask": r"data-securit|new-security|security-editor|securities", "bookings-mask": r"data-transaction|booking|buchung",
    "accounts-mask": r"data-accounts", "classes-mask": r"data-taxonom", "plans": r"plan", "files": r"files?\b",
    "overview": r"overview|uebersicht", "holdings": r"holdings|bestaende", "transactions": r"transactions", "watchlists": r"watchlists?",
    "performance": r"perf", "allocation": r"taxonom|alloc", "dividends": r"dividend", "trades": r"trades?\b", "accounts": r"accounts?",
    "security": r"security|instrument", "import": r"import", "settings": r"settings", "activity": r"activity|log\b", "notices": r"notices|alerts"}


def weighted(a):
    return (a["tokens_in"] or 0) + (a["tokens_out"] or 0) + (a["cache_write"] or 0) + 0.1 * (a["cache_read"] or 0)


def width_class(w):
    return "phone" if w < 768 else "tablet" if w < 1024 else "desktop"


def pictures(home):
    """(all screenshots, those an agent opened, covered cells page x width x theme x language, names without a cell)."""
    total, opened, cells, unnamed = 0, 0, set(), 0
    for d in glob.glob(os.path.join(home, "runs", "[tc]-*", "attempt-*")):
        shots = {os.path.basename(p) for p in glob.glob(d + "/**/*.png", recursive=True)}
        seen = set()
        with open(os.path.join(d, "transcript.out"), encoding="utf-8", errors="replace") as f:
            for line in f:  # OpenCode: "tool":"read" ... "path"; Claude Code: "name":"Read" ... "file_path"
                if re.search(r'"(?:tool|name)": ?"[Rr]ead"', line):
                    seen |= {os.path.basename(p) for p in re.findall(r'"(?:path|file_path|filePath)": ?"([^"]+\.png)"', line)}
        total += len(shots)
        opened += len(shots & seen)
        for name in shots:
            m = re.search(r"(?<!\d)(\d{3,4})(?:x\d{3,4})?-(?:.*?)(dark|light)-(de|en)\b(.*)", name)
            page = m and next((p for p, rx in PAGES.items() if re.search(rx, m[4], re.I)), None)
            if page:
                cells.add((page, width_class(int(m[1])), m[2], m[3]))
            else:
                unnamed += 1
    return total, opened, cells, unnamed


def compute(home, extra=None, spotcheck=None, score=None):
    extra = extra or {}
    c = sqlite3.connect(f"file:{os.path.abspath(home)}/swarm.db?mode=ro", uri=True)
    c.row_factory = sqlite3.Row
    rows = lambda q: [dict(r) for r in c.execute(q)]  # noqa: E731
    tasks = {t["id"]: t for t in rows("SELECT * FROM tasks")}
    attempts = [a for a in rows("SELECT * FROM attempts") if a["ended_at"]]
    for a in attempts:  # a paused runner notices the end of its agent late: the task's own finish time counts
        done = tasks.get(a["task_id"], {}).get("finished_at")
        if a["outcome"] == "done" and done:
            a["ended_at"] = min(a["ended_at"], done)
    phases = {}
    for role in ROLES:
        mine = [a for a in attempts if tasks.get(a["task_id"], a)["role"] == role]
        if mine:
            phases[role] = {
                "tasks": sum(t["role"] == role for t in tasks.values()),
                "wall_minutes": round((max(a["ended_at"] for a in mine) - min(a["started_at"] for a in mine)) / 60),
                "agent_minutes": round(sum(a["ended_at"] - a["started_at"] for a in mine) / 60),
                "weighted_tokens_m": round(sum(map(weighted, mine)) / 1e6, 2),
                "models": sorted({a["model"] or "-" for a in mine}),
                "not_done": sum(a["outcome"] != "done" for a in mine)}

    dup = set(extra.get("duplicate_clusters", []))
    findings = rows("SELECT * FROM findings")
    clusters = [k for k in rows("SELECT * FROM clusters WHERE verdict='verified'") if k["key"] not in dup]
    kind = lambda k: extra.get("kinds", {}).get(k["key"]) or k.get("kind") or "unlabelled"  # noqa: E731

    def origin(tid):
        t = tasks.get(tid)
        if not t or t["role"] != "tester":
            return t["role"] if t else "unknown"
        return "exploratory" if t["title"].startswith(EXPLORE) else "planned"

    by_origin = {}
    for o in ("planned", "exploratory", "critic"):
        n = sum(t["role"] in ("tester", "critic") and origin(t["id"]) == o for t in tasks.values())
        ok = sum(f["verdict"] == "verified" and origin(f["task_id"]) == o for f in findings)
        if n:
            by_origin[o] = {"tasks": n, "verified_findings": ok, "per_task": round(ok / n, 1)}
    judged = [f for f in findings if f["verdict"]]
    verified = [f for f in judged if f["verdict"] == "verified"]
    hours = sum(phases.get(r, {}).get("agent_minutes", 0) for r in ("tester", "critic")) / 60
    tokens = sum(map(weighted, attempts)) / 1e6
    total, opened, cells, unnamed = pictures(home)
    res = {
        "root_causes": len(clusters),
        "per_tester_hour": round(len(clusters) / hours, 1) if hours else None,
        "per_million_tokens": round(len(clusters) / tokens, 2) if tokens else None,
        "precision": round(len(verified) / len(judged), 2) if judged else None,
        "duplicates": round(1 - len(clusters) / len(verified), 2) if verified else None,
        "severity": {s: sum(k["severity"] == s for k in clusters) for s in ("high", "medium", "low")},
        "kind": {k: n for k in (*KINDS, "unlabelled") if (n := sum(kind(x) == k for x in clusters))},
        "origin": by_origin,
        "coverage": {"cells": len(cells), "of": len(PAGES) * 3 * 2 * 2, "names_without_a_cell": unnamed,
                     "by_width": dict(collections.Counter(x[1] for x in sorted(cells))),
                     "pages": sorted({x[0] for x in cells})},
        "pictures": {"taken": total, "opened": opened, "share": round(opened / total, 2) if total else None},
        "phases": phases,
        "wall_minutes": round((max(a["ended_at"] for a in attempts) - min(a["started_at"] for a in attempts)) / 60) if attempts else 0,
        "weighted_tokens_m": round(tokens, 1),
        "recall_on_seeds": score and score["recall"],
        "spotcheck": None,
    }
    if spotcheck:
        flaws = spotcheck["flaws"]
        missed = [f for f in flaws if not f["reported"]]
        res["spotcheck"] = {"pictures": spotcheck["sample"], "flaws": len(flaws), "reported": len(flaws) - len(missed),
                            "share": round(1 - len(missed) / len(flaws), 2) if flaws else None,
                            "missed_on_an_opened_picture": sum(bool(f.get("opened")) for f in missed)}
    if extra.get("notes"):
        res["notes"] = extra["notes"]
    return res


def row(m):
    pct = lambda x: "-" if x is None else f"{x * 100:.0f} %"  # noqa: E731
    s, sp = m["severity"], m["spotcheck"]
    kinds = ", ".join(f"{k} {n}" for k, n in m["kind"].items())
    origin = ", ".join(f"{k} {v['per_task']} ({v['tasks']})" for k, v in m["origin"].items())
    cells = [m["root_causes"], m["per_tester_hour"], m["per_million_tokens"], pct(m["precision"]), pct(m["duplicates"]),
             f"{s['high']}/{s['medium']}/{s['low']}", kinds, origin, f"{m['coverage']['cells']}/{m['coverage']['of']}",
             pct(m["pictures"]["share"]), f"{sp['reported']}/{sp['flaws']}" if sp else "-", pct(m["recall_on_seeds"]),
             "/".join(str(m["phases"].get(r, {}).get("wall_minutes", "-")) for r in ROLES) + f" = {m['wall_minutes']}",
             m["weighted_tokens_m"]]
    return "| " + " | ".join("-" if c is None else str(c) for c in cells) + " |"


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("home")
    for name in ("extra", "spotcheck", "score"):
        p.add_argument(f"--{name}", type=lambda f: json.load(open(f, encoding="utf-8")))
    p.add_argument("--row", action="store_true")
    a = p.parse_args()
    m = compute(a.home, a.extra, a.spotcheck, a.score)
    print(row(m) if a.row else json.dumps(m, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
