#!/usr/bin/env python3
"""Folio test swarm coordinator: race-safe task list + issue filing helper.

All state lives in tasks.db (SQLite, WAL). Claims use BEGIN IMMEDIATE, so two
workers can never claim the same task. Run `swarm.py -h` for commands.
"""
import argparse, fcntl, json, os, re, shutil, sqlite3, subprocess, sys, time
from datetime import datetime, timezone

HOME = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join(HOME, "tasks.db")
REPO = "R0gner/folio"
EVIDENCE_DIR = os.path.join(HOME, "evidence-repo")
EVIDENCE_BRANCH = "swarm-evidence"
STALE_MIN = 100  # a claim without heartbeat for this long goes back to pending

KIND_ORDER = {"plan": 0, "test": 1, "review": 2}


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def db():
    c = sqlite3.connect(DB, timeout=30, isolation_level=None)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA journal_mode=WAL")
    c.executescript(
        """
        CREATE TABLE IF NOT EXISTS tasks(
          id TEXT PRIMARY KEY, kind TEXT NOT NULL, feature TEXT NOT NULL,
          title TEXT NOT NULL, spec TEXT NOT NULL DEFAULT '', model TEXT,
          priority INTEGER NOT NULL DEFAULT 50, status TEXT NOT NULL DEFAULT 'pending',
          worker TEXT, attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT,
          claimed_at TEXT, heartbeat_at TEXT, finished_at TEXT, result TEXT,
          parent TEXT);
        CREATE TABLE IF NOT EXISTS log(
          id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, worker TEXT,
          ts TEXT, kind TEXT, text TEXT);
        CREATE TABLE IF NOT EXISTS issues(
          number INTEGER, task_id TEXT, feature TEXT, title TEXT,
          severity TEXT, url TEXT, ts TEXT, action TEXT);
        """
    )
    return c


def out(obj):
    print(json.dumps(obj, indent=2, ensure_ascii=False))


def read_text(args_text, args_file):
    if args_file:
        return open(args_file, encoding="utf-8").read()
    return args_text or ""


def cmd_add(a):
    c = db()
    spec = read_text(a.spec, a.spec_file)
    tid = a.id
    if not tid:
        base = re.sub(r"[^a-z0-9]+", "-", f"{a.kind}-{a.feature}").strip("-")
        n = c.execute("SELECT COUNT(*) FROM tasks WHERE id LIKE ?", (base + "%",)).fetchone()[0]
        tid = f"{base}-{n + 1:02d}"
    model = a.model or {"plan": "claude-sonnet-5-5", "review": "claude-sonnet-5-5"}.get(a.kind, "claude-haiku-5-5")
    c.execute(
        "INSERT INTO tasks(id,kind,feature,title,spec,model,priority,created_at,parent) VALUES(?,?,?,?,?,?,?,?,?)",
        (tid, a.kind, a.feature, a.title, spec, model, a.priority, now(), a.parent),
    )
    out({"added": tid})


def requeue_stale(c):
    c.execute(
        """UPDATE tasks SET status='pending', worker=NULL
           WHERE status='claimed' AND heartbeat_at < strftime('%Y-%m-%dT%H:%M:%SZ','now',?)""",
        (f"-{STALE_MIN} minutes",),
    )


def cmd_claim(a):
    c = db()
    c.execute("BEGIN IMMEDIATE")
    try:
        requeue_stale(c)
        open_plan = c.execute("SELECT COUNT(*) FROM tasks WHERE kind='plan' AND status IN ('pending','claimed')").fetchone()[0]
        open_test = c.execute("SELECT COUNT(*) FROM tasks WHERE kind='test' AND status IN ('pending','claimed')").fetchone()[0]
        rows = c.execute(
            "SELECT * FROM tasks WHERE status='pending' AND attempts < ? ORDER BY priority, created_at",
            (a.max_attempts,),
        ).fetchall()
        rows = sorted(rows, key=lambda r: (KIND_ORDER.get(r["kind"], 9), r["priority"], r["created_at"]))
        pick = None
        for r in rows:
            if a.kind and r["kind"] != a.kind:
                continue
            # review tasks only once every plan and test task is finished
            if r["kind"] == "review" and (open_plan or open_test):
                continue
            pick = r
            break
        if not pick:
            c.execute("COMMIT")
            out({"task": None})
            return
        c.execute(
            "UPDATE tasks SET status='claimed', worker=?, attempts=attempts+1, claimed_at=?, heartbeat_at=? WHERE id=?",
            (a.worker, now(), now(), pick["id"]),
        )
        c.execute("COMMIT")
    except Exception:
        c.execute("ROLLBACK")
        raise
    out({"task": dict(pick) | {"status": "claimed", "worker": a.worker}})


def cmd_get(a):
    r = db().execute("SELECT * FROM tasks WHERE id=?", (a.task,)).fetchone()
    out(dict(r) if r else None)


def cmd_heartbeat(a):
    db().execute("UPDATE tasks SET heartbeat_at=? WHERE id=?", (now(), a.task))


def add_log(c, task, worker, kind, text):
    c.execute("INSERT INTO log(task_id,worker,ts,kind,text) VALUES(?,?,?,?,?)", (task, worker, now(), kind, text))
    c.execute("UPDATE tasks SET heartbeat_at=? WHERE id=?", (now(), task))


def cmd_log(a):
    c = db()
    add_log(c, a.task, os.environ.get("SWARM_WORKER", ""), a.kind, read_text(a.text, a.file))
    out({"logged": a.kind})


def cmd_finish(a, status):
    c = db()
    text = read_text(a.text, a.file)
    c.execute(
        "UPDATE tasks SET status=?, finished_at=?, result=? WHERE id=?",
        (status, now(), text, a.task),
    )
    add_log(c, a.task, os.environ.get("SWARM_WORKER", ""), status, text)
    out({a.task: status})


def cmd_release(a):
    """Worker wrapper: put a task back if the agent ended without finishing it."""
    c = db()
    r = c.execute("SELECT status, attempts FROM tasks WHERE id=?", (a.task,)).fetchone()
    if r and r["status"] == "claimed":
        new = "pending" if r["attempts"] < a.max_attempts else "failed"
        c.execute("UPDATE tasks SET status=?, worker=NULL WHERE id=?", (new, a.task))
        add_log(c, a.task, "runner", "released", f"{a.reason} -> {new}")
        out({a.task: new})
    else:
        out({a.task: r["status"] if r else None})


def cmd_status(a):
    c = db()
    rows = c.execute("SELECT kind, status, COUNT(*) n FROM tasks GROUP BY kind, status ORDER BY kind, status").fetchall()
    res = {f"{r['kind']}/{r['status']}": r["n"] for r in rows}
    res["issues"] = c.execute("SELECT COUNT(*) FROM issues WHERE action='created'").fetchone()[0]
    res["issue_comments"] = c.execute("SELECT COUNT(*) FROM issues WHERE action='commented'").fetchone()[0]
    res["claimed"] = [dict(r) for r in c.execute("SELECT id, worker, claimed_at, heartbeat_at FROM tasks WHERE status='claimed'")]
    out(res)


def cmd_list(a):
    c = db()
    q = "SELECT id, kind, feature, status, title, model FROM tasks"
    args = []
    if a.status:
        q += " WHERE status=?"
        args.append(a.status)
    q += " ORDER BY feature, id"
    for r in c.execute(q, args):
        print(f"{r['status']:8} {r['kind']:6} {r['id']:45} {r['title']}")


def cmd_report(a):
    c = db()
    print(f"# Swarm coverage report ({now()})\n")
    for f in [r[0] for r in c.execute("SELECT DISTINCT feature FROM tasks ORDER BY feature")]:
        print(f"## {f}\n")
        for t in c.execute("SELECT * FROM tasks WHERE feature=? ORDER BY kind, id", (f,)):
            print(f"- **{t['id']}** [{t['kind']}/{t['status']}] {t['title']}")
            if a.full and t["result"]:
                print("  - result: " + t["result"].strip().replace("\n", "\n    "))
            if a.full:
                for l in c.execute("SELECT kind, text FROM log WHERE task_id=? AND kind='matrix'", (t["id"],)):
                    print("  - matrix:\n    " + l["text"].strip().replace("\n", "\n    "))
        for i in c.execute("SELECT * FROM issues WHERE feature=?", (f,)):
            print(f"- issue #{i['number']} ({i['action']}, {i['severity']}): {i['title']}")
        print()


# ---------------- issues ----------------

STOP = set("the a an in on of to is and or for with when not does doesn t after on at by be it as from are".split())


def tokens(s):
    return {w for w in re.findall(r"[a-z0-9]+", s.lower()) if w not in STOP and len(w) > 2}


def gh(*args, input=None):
    r = subprocess.run(["gh", *args], capture_output=True, text=True, input=input)
    if r.returncode != 0:
        raise SystemExit(f"gh {' '.join(args[:3])} failed: {r.stderr.strip()}")
    return r.stdout


def ensure_labels():
    have = {l["name"] for l in json.loads(gh("label", "list", "-R", REPO, "--limit", "200", "--json", "name"))}
    want = {
        "agent-found": ("5319e7", "Found by the overnight test swarm, not yet triaged"),
        "severity:high": ("b60205", "Broken feature, wrong numbers or data risk"),
        "severity:medium": ("d93f0b", "Feature partly broken or clearly wrong UI"),
        "severity:low": ("fbca04", "Cosmetic or minor"),
    }
    for name, (color, desc) in want.items():
        if name not in have:
            gh("label", "create", name, "-R", REPO, "--color", color, "--description", desc)


def upload_evidence(task, files):
    """Commit evidence files to the orphan swarm-evidence branch, return raw URLs."""
    if not files:
        return []
    if not os.path.isdir(os.path.join(EVIDENCE_DIR, ".git")):
        raise SystemExit("evidence repo missing; runner setup must create it")
    urls = []
    dest_dir = os.path.join(EVIDENCE_DIR, task)
    os.makedirs(dest_dir, exist_ok=True)
    stamp = time.strftime("%H%M%S")
    for f in files:
        if not os.path.isfile(f):
            raise SystemExit(f"evidence file not found: {f}")
        name = f"{stamp}-{re.sub(r'[^A-Za-z0-9._-]', '_', os.path.basename(f))}"
        shutil.copy(f, os.path.join(dest_dir, name))
        urls.append((os.path.basename(f), f"https://raw.githubusercontent.com/{REPO}/{EVIDENCE_BRANCH}/{task}/{name}"))
    g = ["git", "-C", EVIDENCE_DIR]
    subprocess.run(g + ["add", "-A"], check=True)
    subprocess.run(g + ["commit", "-qm", f"evidence for {task}"], check=True)
    for attempt in range(4):
        if subprocess.run(g + ["push", "-q", "origin", EVIDENCE_BRANCH]).returncode == 0:
            break
        time.sleep(2 ** attempt * 3)
    else:
        raise SystemExit("could not push evidence")
    return urls


def cmd_issue(a):
    lock = open(os.path.join(HOME, "issue.lock"), "w")
    fcntl.flock(lock, fcntl.LOCK_EX)
    c = db()
    task = c.execute("SELECT * FROM tasks WHERE id=?", (a.task,)).fetchone()
    if not task:
        raise SystemExit(f"unknown task {a.task}")
    feature = task["feature"]
    body_in = read_text(a.body, a.body_file).strip()
    ensure_labels()

    if a.comment_on is None:
        existing = json.loads(gh("issue", "list", "-R", REPO, "--state", "all", "--limit", "500", "--json", "number,title,state,labels"))
        mine = tokens(a.title)
        cands = []
        for i in existing:
            t = tokens(i["title"])
            if not mine or not t:
                continue
            sim = len(mine & t) / len(mine | t)
            if sim >= 0.3 or (f"[{feature}]" in i["title"] and sim >= 0.2):
                cands.append({"number": i["number"], "title": i["title"], "state": i["state"], "similarity": round(sim, 2)})
        if cands and not a.confirm_new:
            out({
                "result": "possible_duplicates",
                "candidates": sorted(cands, key=lambda x: -x["similarity"])[:8],
                "next": "Read them with `gh issue view N -R R0gner/folio`. Same bug -> rerun with --comment-on N "
                        "(adds your evidence). Different bug -> rerun with --confirm-new.",
            })
            return

    urls = upload_evidence(a.task, a.attach or [])
    ev = ""
    for name, u in urls:
        if re.search(r"\.(png|jpe?g|gif|webp)$", name, re.I):
            ev += f"\n![{name}]({u})\n"
        else:
            ev += f"\n- [{name}]({u})\n"
    sha = open(os.path.join(HOME, "BUILD_SHA")).read().strip() if os.path.exists(os.path.join(HOME, "BUILD_SHA")) else "?"
    footer = (
        f"\n\n---\n<sub>Found by the overnight test swarm (task `{a.task}`, model `{task['model']}`, "
        f"build `{sha}`, fixture data only). Not yet triaged by a human.</sub>"
    )

    if a.comment_on is not None:
        body = f"Also reproduced by task `{a.task}`.\n\n{body_in}\n{('## Evidence' + ev) if ev else ''}{footer}"
        gh("issue", "comment", str(a.comment_on), "-R", REPO, "--body-file", "-", input=body)
        c.execute("INSERT INTO issues VALUES(?,?,?,?,?,?,?,?)",
                  (a.comment_on, a.task, feature, a.title, a.severity, f"https://github.com/{REPO}/issues/{a.comment_on}", now(), "commented"))
        add_log(c, a.task, os.environ.get("SWARM_WORKER", ""), "issue", f"commented on #{a.comment_on}: {a.title}")
        out({"result": "commented", "issue": a.comment_on})
        return

    body = f"**Feature:** `{feature}`  \n**Severity:** {a.severity}\n\n{body_in}\n"
    if ev:
        body += "\n## Evidence\n" + ev
    body += footer
    title = a.title if a.title.startswith("[") else f"[{feature}] {a.title}"
    url = gh("issue", "create", "-R", REPO, "--title", title, "--body-file", "-",
             "--label", "agent-found", "--label", f"severity:{a.severity}", input=body).strip()
    num = int(url.rstrip("/").split("/")[-1])
    c.execute("INSERT INTO issues VALUES(?,?,?,?,?,?,?,?)", (num, a.task, feature, title, a.severity, url, now(), "created"))
    add_log(c, a.task, os.environ.get("SWARM_WORKER", ""), "issue", f"created #{num}: {title}")
    out({"result": "created", "issue": num, "url": url})


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)

    x = s.add_parser("add", help="add a task (planners use kind=test)")
    x.add_argument("--kind", default="test", choices=["plan", "test", "review"])
    x.add_argument("--feature", required=True)
    x.add_argument("--title", required=True)
    x.add_argument("--spec"); x.add_argument("--spec-file")
    x.add_argument("--id"); x.add_argument("--model"); x.add_argument("--parent")
    x.add_argument("--priority", type=int, default=50)
    x.set_defaults(f=cmd_add)

    x = s.add_parser("claim"); x.add_argument("--worker", required=True); x.add_argument("--kind")
    x.add_argument("--max-attempts", type=int, default=2); x.set_defaults(f=cmd_claim)
    x = s.add_parser("get"); x.add_argument("task"); x.set_defaults(f=cmd_get)
    x = s.add_parser("heartbeat"); x.add_argument("task"); x.set_defaults(f=cmd_heartbeat)

    x = s.add_parser("log", help="record matrix / note / result details for a task")
    x.add_argument("task"); x.add_argument("--kind", default="note", choices=["matrix", "note", "evidence"])
    x.add_argument("--text"); x.add_argument("--file"); x.set_defaults(f=cmd_log)

    for name, st in (("done", "done"), ("fail", "failed")):
        x = s.add_parser(name); x.add_argument("task"); x.add_argument("--text"); x.add_argument("--file")
        x.set_defaults(f=lambda a, st=st: cmd_finish(a, st))

    x = s.add_parser("release"); x.add_argument("task"); x.add_argument("--reason", default="agent exited")
    x.add_argument("--max-attempts", type=int, default=2); x.set_defaults(f=cmd_release)
    x = s.add_parser("status"); x.set_defaults(f=cmd_status)
    x = s.add_parser("list"); x.add_argument("--status"); x.set_defaults(f=cmd_list)
    x = s.add_parser("report"); x.add_argument("--full", action="store_true"); x.set_defaults(f=cmd_report)

    x = s.add_parser("issue", help="file a GitHub issue (dedupes, uploads evidence)")
    x.add_argument("--task", required=True); x.add_argument("--title", required=True)
    x.add_argument("--severity", required=True, choices=["high", "medium", "low"])
    x.add_argument("--body"); x.add_argument("--body-file")
    x.add_argument("--attach", nargs="*", help="screenshots / log excerpts to upload")
    x.add_argument("--confirm-new", action="store_true", help="file even though similar issues exist")
    x.add_argument("--comment-on", type=int, help="add evidence to an existing issue instead")
    x.set_defaults(f=cmd_issue)

    a = p.parse_args()
    a.f(a)


if __name__ == "__main__":
    main()
