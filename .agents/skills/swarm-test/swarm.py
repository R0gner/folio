#!/usr/bin/env python3
"""Folio test swarm v2: task queue, runner, local findings, consolidation and issue filing.

Python 3.11+ standard library only. All state lives in <home>/swarm.db (SQLite, WAL).
Run `swarm.py -h` and `swarm.py <command> -h`; the workflow is in SKILL.md next to this file.

Roles: planner -> tester -> reviewer (consolidation) -> fixer (optional). Testers never talk to
GitHub: findings stay in the DB until the reviewer has verified them; only `file --execute`
(run by the operator, not by an agent) creates issues.
"""
from __future__ import annotations

import argparse
import contextlib
import copy
import json
import os
import re
import shlex
import shutil
import signal
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import uuid
from datetime import datetime, timezone

SKILL_DIR = os.path.dirname(os.path.abspath(__file__))
ROLES = ("planner", "tester", "critic", "reviewer", "fixer")
CONFIG_ROLES = (*ROLES, "explorer")  # [roles.explorer]: optional other agent for the testers' `Explore:` tasks
# Order in which waiting tasks start. Critics first (few, short, and the reviews wait for them), and a review that is
# ready goes before more testers, so fixes can start while the run goes on. `claim` says what each role waits for.
PHASE = {"critic": 0, "planner": 1, "reviewer": 2, "tester": 3, "fixer": 4}
EXPLORE = "Explore:"  # title prefix of an exploratory tester task; its prompt gets prompts/explore.md
SEVERITIES = ("high", "medium", "low")
VERDICTS = ("verified", "not-reproduced", "rejected")
KINDS = ("function", "layout", "consistency", "wording", "a11y", "performance", "wrong-figure")
REPRO_KINDS = ("api", "playwright", "fixture", "unit", "manual")
MARK_KEY = "swarm-key:"
# v3: `caught_by` starts with one of these classes in brackets, so the retro counts classes, not symptoms
# (v2: nearly every caught_by was "an e2e test for exactly this case"). Keep in sync with prompts/reviewer.md.
CHECK_CLASSES = ("api-types", "api-roundtrip", "number-input", "shared-rules", "write-guard", "route-smoke",
                 "error-code", "doc-sync", "scroll", "layout", "drafts", "architecture", "unit", "e2e", "new-class")
MARK_RUN = "swarm-run:"
BODY_LIMIT = 60000  # GitHub caps issue/comment bodies at 65536 characters

DEFAULTS = {
    "run": {
        "workers": 5,
        "max_load": 0,  # no new agent while the 1 minute load is above this; "auto" = 1.5 per CPU thread, 0 = no limit
        "min_free_gb": 0,  # ... or while less memory is available
        "start_gap_seconds": 30,  # with a limit: one start at a time, so the load shows it before the next
        "task_timeout_minutes": 60,
        "heartbeat_seconds": 60,
        "lease_seconds": 300,
        "max_attempts": 2,
        "max_lease_expiries": 3,
        "poll_seconds": 2.0,
        "auto_consolidate": True,
    },
    "budget": {
        "max_tokens": 0,  # 0 = unlimited; weighted, see cache_read_weight
        "cache_read_weight": 0.1,
        "max_wall_minutes": 0,
        "max_tasks": 0,  # attempts started in this run
        # Per limit group (see limit_group): {"claude": {"max_tokens": N}} stops new tasks of that group only,
        # e.g. to keep part of a subscription for other work. Weighted like max_tokens.
        # A group can also stop on the provider's own usage figure: {"usage_command": "...", "max_usage_percent": 85}
        # runs the command (cached usage_cache_seconds) and stops new tasks of the group once the number it
        # prints is at or above the limit. No number (error, stale source) also stops (fail closed).
        "groups": {},
    },
    "rate_limit": {
        "patterns": [r"rate.?limit", r"usage limit", r"too many requests", r"\b429\b", r"quota",
                     r"overloaded", r"resource.?exhausted"],
        "backoff_seconds": [300, 900, 1800, 3600],
        "reset_margin_seconds": 120,  # added to a reset time read from the limit message
    },
    "env": {
        "checkout": "",  # built Folio checkout the agents test (never your dev checkout)
        "drop": ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"],
        "set": {},
    },
    "github": {"repo": "R0gner/folio", "label": "agent-found", "decision_label": "zu klären", "max_new_issues": 120},
    "roles": {},
}


# ---------------------------------------------------------------- basics

def now_ts() -> float:
    return time.time()


def iso(ts: float | None = None) -> str:
    return datetime.fromtimestamp(ts if ts is not None else now_ts(), timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def out(obj) -> None:
    print(json.dumps(obj, indent=2, ensure_ascii=False))


def die(msg: str, code: int = 2):
    print(f"swarm: {msg}", file=sys.stderr)
    raise SystemExit(code)


def owner_id() -> str:
    return f"{socket.gethostname()}:{os.getpid()}"


def pid_alive(pid: int | None) -> bool:
    if not pid:
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    try:  # a zombie is dead for our purposes
        with open(f"/proc/{pid}/stat", encoding="ascii") as f:
            return f.read().rsplit(")", 1)[1].split()[0] != "Z"
    except OSError:
        return True


def slug(s: str, n: int = 40) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:n].strip("-") or "x"


STOP_WORDS = set("the a an in on of to is and or for with when not does doesn after at by be it as from are "
                 "shows show page wrong".split())


def tokens(s: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", s.lower()) if w not in STOP_WORDS and len(w) > 2}


def jaccard(a: str, b: str) -> float:
    x, y = tokens(a), tokens(b)
    return len(x & y) / len(x | y) if x and y else 0.0


def merge(base: dict, over: dict) -> dict:
    res = copy.deepcopy(base)
    for k, v in over.items():
        res[k] = merge(res[k], v) if isinstance(v, dict) and isinstance(res.get(k), dict) else v
    return res


def load_config(path: str | None) -> dict:
    if not path:
        return merge(DEFAULTS, {})
    with open(path, "rb") as f:
        if path.endswith(".json"):
            data = json.load(f)
        else:
            import tomllib
            data = tomllib.load(f)
    cfg = merge(DEFAULTS, data)
    for role, rc in cfg["roles"].items():
        if role not in CONFIG_ROLES:
            die(f"config: unknown role '{role}' (known: {', '.join(CONFIG_ROLES)})")
        if not rc.get("command"):
            die(f"config: roles.{role}.command is required")
    return cfg


# ---------------------------------------------------------------- store

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS tasks(
  id TEXT PRIMARY KEY, role TEXT NOT NULL, feature TEXT NOT NULL, title TEXT NOT NULL,
  spec TEXT NOT NULL DEFAULT '', model TEXT, priority INTEGER NOT NULL DEFAULT 50,
  status TEXT NOT NULL DEFAULT 'pending', parent TEXT,
  attempts INTEGER NOT NULL DEFAULT 0, rate_limit_hits INTEGER NOT NULL DEFAULT 0,
  lease_expiries INTEGER NOT NULL DEFAULT 0,
  claim_token TEXT, owner TEXT, agent_pid INTEGER, claimed_at REAL, heartbeat_at REAL, lease_until REAL,
  finished_at REAL, result TEXT, created_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS attempts(
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, role TEXT, model TEXT, owner TEXT,
  started_at REAL, ended_at REAL, exit_code INTEGER, outcome TEXT, workdir TEXT,
  tokens_in INTEGER DEFAULT 0, tokens_out INTEGER DEFAULT 0, cache_read INTEGER DEFAULT 0,
  cache_write INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS findings(
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, feature TEXT NOT NULL,
  title TEXT NOT NULL, severity TEXT NOT NULL, layer TEXT, error_class TEXT,
  actual TEXT, expected TEXT, steps TEXT, evidence TEXT NOT NULL DEFAULT '[]', check_hint TEXT,
  signature TEXT, cluster_key TEXT, verdict TEXT, verdict_note TEXT, created_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS clusters(
  key TEXT PRIMARY KEY, feature TEXT NOT NULL, title TEXT NOT NULL, severity TEXT NOT NULL,
  root_cause TEXT, verdict TEXT NOT NULL, repro_kind TEXT, repro TEXT, caught_by TEXT,
  body TEXT, existing_issue INTEGER, needs_decision INTEGER NOT NULL DEFAULT 0,
  finding_ids TEXT NOT NULL DEFAULT '[]', task_id TEXT, imported_at REAL, kind TEXT, on_main TEXT);
CREATE TABLE IF NOT EXISTS filings(
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT, cluster_key TEXT, action TEXT, number INTEGER,
  url TEXT, ts REAL);
CREATE TABLE IF NOT EXISTS log(
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, ts REAL, kind TEXT, text TEXT);
"""


class Store:
    def __init__(self, home: str):
        self.home = os.path.abspath(home)
        os.makedirs(self.home, exist_ok=True)
        self.c = sqlite3.connect(os.path.join(self.home, "swarm.db"), timeout=30, isolation_level=None)
        self.c.row_factory = sqlite3.Row
        self.c.execute("PRAGMA journal_mode=WAL")
        self.c.execute("PRAGMA busy_timeout=30000")
        self.c.executescript(SCHEMA)
        cols = {r[1] for r in self.c.execute("PRAGMA table_info(clusters)").fetchall()}
        for col, spec in (("needs_decision", "INTEGER NOT NULL DEFAULT 0"), ("kind", "TEXT"), ("on_main", "TEXT")):
            if col not in cols:
                self.c.execute(f"ALTER TABLE clusters ADD COLUMN {col} {spec}")

    @contextlib.contextmanager
    def tx(self):
        self.c.execute("BEGIN IMMEDIATE")
        try:
            yield self.c
        except BaseException:
            self.c.execute("ROLLBACK")
            raise
        self.c.execute("COMMIT")

    def q(self, sql, args=()):
        return self.c.execute(sql, args).fetchall()

    def one(self, sql, args=()):
        r = self.c.execute(sql, args).fetchone()
        return r[0] if r else None

    def meta(self, key, default=None):
        v = self.one("SELECT value FROM meta WHERE key=?", (key,))
        return default if v is None else v

    def set_meta(self, key, value, c=None):
        (c or self.c).execute("INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                              (key, str(value)))

    def log(self, task_id, kind, text, c=None):
        (c or self.c).execute("INSERT INTO log(task_id,ts,kind,text) VALUES(?,?,?,?)", (task_id, now_ts(), kind, text))

    def task(self, tid):
        r = self.c.execute("SELECT * FROM tasks WHERE id=?", (tid,)).fetchone()
        return dict(r) if r else None

    @property
    def stop_file(self):
        return os.path.join(self.home, "STOP")

    def config(self) -> dict:
        return load_config(self.meta("config"))


def add_task(st: Store, role, feature, title, spec="", priority=50, parent=None, model=None, tid=None, c=None):
    if role not in ROLES:
        die(f"unknown role {role}")
    c = c or st.c
    if not tid:
        base = f"{role[0]}-{slug(feature, 30)}"
        n = c.execute("SELECT COUNT(*) FROM tasks WHERE id LIKE ?", (base + "-%",)).fetchone()[0]
        tid = f"{base}-{n + 1:02d}"
        while c.execute("SELECT 1 FROM tasks WHERE id=?", (tid,)).fetchone():
            n += 1
            tid = f"{base}-{n + 1:02d}"
    c.execute("INSERT INTO tasks(id,role,feature,title,spec,model,priority,parent,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
              (tid, role, feature, title, spec, model, int(priority), parent, now_ts()))
    return tid


# ---------------------------------------------------------------- budget, leases, claims

def tokens_used(st: Store, cfg: dict, group: str | None = None) -> int:
    where, args = "", []
    if group is not None:
        roles = [r for r in CONFIG_ROLES if limit_group(cfg, r) == group]
        if not roles:
            return 0
        where, args = " WHERE role IN (%s)" % ",".join("?" * len(roles)), roles
    r = st.c.execute("SELECT COALESCE(SUM(tokens_in),0), COALESCE(SUM(tokens_out),0), COALESCE(SUM(cache_read),0),"
                     " COALESCE(SUM(cache_write),0) FROM attempts" + where, args).fetchone()
    return int(r[0] + r[1] + r[3] + r[2] * float(cfg["budget"]["cache_read_weight"]))


def agent_role(cfg: dict, t) -> str:
    """The [roles.*] section whose agent runs this task."""
    explore = t["role"] == "tester" and t["title"].startswith(EXPLORE) and "explorer" in cfg["roles"]
    return "explorer" if explore else t["role"]


def limit_group(cfg: dict, role: str) -> str:
    """Which usage limit a role draws from. Roles sharing a CLI/subscription share a group, so a rate limit of
    one provider pauses only its own roles. Default: the program name of the role's command (`claude`,
    `opencode`, ...); set `limit_group` in [roles.<role>] to group differently."""
    rc = cfg["roles"].get(role) or {}
    if rc.get("limit_group"):
        return str(rc["limit_group"])
    try:
        argv = shlex.split(rc.get("command", ""))
    except ValueError:
        argv = []
    return os.path.basename(argv[0]) if argv else "default"


def group_block(st: Store, cfg: dict, group: str) -> tuple[str | None, str]:
    """Why tasks of this limit group may not start now: ("backoff" | "budget", detail) or (None, "")."""
    until = float(st.meta(f"backoff_until:{group}", 0) or 0)
    if until > now_ts():
        return "backoff", f"{group}: rate limit, paused until {iso(until)}"
    gcfg = cfg["budget"]["groups"].get(group) or {}
    cap = gcfg.get("max_tokens", 0)
    if cap and tokens_used(st, cfg, group) >= cap:
        return "budget", f"{group}: token budget used up"
    limit = gcfg.get("max_usage_percent")
    if limit and gcfg.get("usage_command"):
        used = usage_percent(gcfg["usage_command"], float(gcfg.get("usage_cache_seconds", 120)))
        if used is None:
            return "budget", f"{group}: usage unknown (usage_command printed no number), stopped to be safe"
        if used >= float(limit):
            return "budget", f"{group}: usage {used:g} % >= {limit} %"
    return None, ""


_USAGE_CACHE: dict[str, tuple[float, float | None]] = {}


def usage_percent(command: str, cache_seconds: float = 120) -> float | None:
    """The usage figure (percent) a configured command prints, e.g. a subscription's weekly use from a local
    monitor. Cached, so a rate-limited source is not asked on every claim. None when it prints no number."""
    hit = _USAGE_CACHE.get(command)
    if hit and now_ts() - hit[0] < cache_seconds:
        return hit[1]
    value = None
    try:
        out = subprocess.run(command, shell=True, capture_output=True, text=True, timeout=30)
        m = re.search(r"-?\d+(?:\.\d+)?", out.stdout) if out.returncode == 0 else None
        value = float(m.group(0)) if m else None
    except (OSError, subprocess.SubprocessError):
        value = None
    _USAGE_CACHE[command] = (now_ts(), value)
    return value


_MONTHS = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}


def parse_reset(text: str, now: float | None = None) -> float | None:
    """Reads when a usage limit resets from a CLI's limit message, as a timestamp; None when it says nothing
    usable. Understands an epoch after '|' (older Claude Code), ISO timestamps, 'retry after N s/min',
    relative 'resets in 2h15m30s' / 'resets in 27m56s' (Antigravity agy), and 'resets [at] 5pm' /
    'resets Dec 16, 9am' with an optional '(Area/City)' time zone (else local time)."""
    now = now or now_ts()
    horizon = now + 8 * 86400
    ok = lambda ts: ts if ts and now < ts <= horizon else None  # noqa: E731
    m = re.search(r"\|(\d{10})\b", text)
    if m:
        return ok(float(m.group(1)))
    m = re.search(r"retry[- ]?after\D{0,3}(\d+)\s*(s|sec|seconds?|m|min|minutes?)?\b", text, re.I)
    if m:
        n = int(m.group(1)) * (60 if (m.group(2) or "s").lower().startswith("m") else 1)
        return ok(now + n)
    m = re.search(r"resets?\s+in\s+(?:(\d+)\s*h\s*)?(?:(\d+)\s*m\s*)?(?:(\d+)\s*s)?\b", text, re.I)
    if m and any(m.groups()):
        secs = int(m.group(1) or 0) * 3600 + int(m.group(2) or 0) * 60 + int(m.group(3) or 0)
        if secs > 0:
            return ok(now + secs)
    m = re.search(r"reset\w*\D{0,12}(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)",
                  text, re.I)
    if m:
        try:
            d = datetime.fromisoformat(m.group(1).replace("Z", "+00:00"))
            return ok((d if d.tzinfo else d.astimezone()).timestamp())
        except ValueError:
            pass
    m = re.search(r"resets?\s+(?:at\s+|on\s+)?(?:([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(?:at\s+)?)?"
                  r"(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b(?:\s*\(([A-Za-z_]+/[A-Za-z_/]+)\))?", text, re.I)
    if m:
        mon, day, hour, minute, ampm, zone = m.groups()
        tz = None
        if zone:
            with contextlib.suppress(Exception):
                from zoneinfo import ZoneInfo
                tz = ZoneInfo(zone)
        base = datetime.fromtimestamp(now, tz) if tz else datetime.fromtimestamp(now).astimezone()
        h = int(hour) % 12 + (12 if ampm.lower() == "pm" else 0)
        try:
            cand = base.replace(hour=h, minute=int(minute or 0), second=0, microsecond=0)
            if mon and mon.lower()[:3] in _MONTHS:
                cand = cand.replace(month=_MONTHS[mon.lower()[:3]], day=int(day))
                if cand.timestamp() <= now:
                    cand = cand.replace(year=cand.year + 1)
            elif cand.timestamp() <= now:
                cand = datetime.fromtimestamp(cand.timestamp() + 86400, cand.tzinfo)
        except ValueError:
            return None
        return ok(cand.timestamp())
    return None


def gate(st: Store, cfg: dict) -> tuple[str | None, str]:
    """Why no new task may start now: (reason, detail); reason None = go."""
    if os.path.exists(st.stop_file):
        return "stop", "stop file present"
    b = cfg["budget"]
    started = float(st.meta("run_started_at", 0) or 0)
    if b["max_wall_minutes"] and started and now_ts() - started > b["max_wall_minutes"] * 60:
        return "budget", "wall-clock budget used up"
    if b["max_tokens"] and tokens_used(st, cfg) >= b["max_tokens"]:
        return "budget", "token budget used up"
    if b["max_tasks"] and st.one("SELECT COUNT(*) FROM attempts") >= b["max_tasks"]:
        return "budget", "task budget used up"
    return None, ""


def reap_leases(st: Store, cfg: dict, c) -> list[str]:
    """Requeue claims whose lease expired AND whose owner/agent is provably gone. Never double-runs:
    while the owning runner or its agent process is alive on this host, the claim stays (reported as stuck)."""
    host = socket.gethostname()
    requeued = []
    for t in c.execute("SELECT * FROM tasks WHERE status='claimed' AND lease_until < ?", (now_ts(),)).fetchall():
        o_host, _, o_pid = (t["owner"] or "").rpartition(":")
        if o_host == host and (pid_alive(int(o_pid or 0)) or pid_alive(t["agent_pid"])):
            continue  # alive but silent: stuck, not stale
        if o_host != host and now_ts() < t["lease_until"] + cfg["run"]["lease_seconds"]:
            continue  # other host: give it a second lease period before taking over
        exp = t["lease_expiries"] + 1
        status = "failed" if exp >= cfg["run"]["max_lease_expiries"] else "pending"
        c.execute("UPDATE tasks SET status=?, claim_token=NULL, owner=NULL, agent_pid=NULL, lease_expiries=?,"
                  " finished_at=? WHERE id=?", (status, exp, now_ts() if status == "failed" else None, t["id"]))
        st.log(t["id"], "lease-expired", f"owner {t['owner']} gone -> {status}", c)
        requeued.append(t["id"])
    return requeued


def claim(st: Store, cfg: dict, owner: str, role: str | None = None, roles=None) -> dict:
    """Returns {"task": row|None, "reason": go|stop|backoff|budget|waiting|empty, "detail": ...}."""
    with st.tx() as c:
        reap_leases(st, cfg, c)
        reason, detail = gate(st, cfg)
        if reason:
            return {"task": None, "reason": reason, "detail": detail}
        open_by_phase = {r: 0 for r in ROLES}
        open_planners = set()  # features whose plan is not in yet
        testing = set()  # features that still get findings
        for r in c.execute("SELECT role, feature, COUNT(*) n FROM tasks WHERE status IN ('pending','claimed') GROUP BY role, feature"):
            open_by_phase[r["role"]] += r["n"]
            if r["role"] == "planner":
                open_planners.add(r["feature"])
            if r["role"] in ("planner", "tester"):
                testing.add(r["feature"])
        rows = c.execute("SELECT * FROM tasks WHERE status='pending'").fetchall()
        rows = sorted(rows, key=lambda r: (PHASE[r["role"]], r["priority"], r["created_at"], r["id"]))
        pick, blocked = None, {}
        for r in rows:
            if (role and r["role"] != role) or (roles is not None and r["role"] not in roles):
                continue
            if r["role"] == "tester":
                # v3: a feature's testers start as soon as that feature's plan is in, not when every planner
                # is done (v2 run 2: one rate-limited planner held 24 testers on another provider for 2 h 20 min).
                if r["feature"] in open_planners:
                    continue
            elif r["role"] == "reviewer":
                if open_by_phase["critic"] or r["feature"] in testing:
                    continue
            elif r["role"] == "fixer" and any(open_by_phase[x] for x in ROLES if x != "fixer"):
                continue
            g = limit_group(cfg, agent_role(cfg, r))
            if g not in blocked:
                blocked[g] = group_block(st, cfg, g)
            if blocked[g][0]:
                continue  # this provider is paused or over its budget; other groups may still run
            pick = r
            break
        if not pick:
            why = [b for b in blocked.values() if b[0]]
            if why:
                reason = "backoff" if any(b[0] == "backoff" for b in why) else "budget"
                return {"task": None, "reason": reason, "detail": "; ".join(b[1] for b in why)}
            return {"task": None, "reason": "waiting" if rows or any(open_by_phase.values()) else "empty",
                    "detail": f"{len(rows)} pending, gated by earlier phases" if rows else "nothing pending"}
        token = uuid.uuid4().hex
        t = now_ts()
        c.execute("UPDATE tasks SET status='claimed', claim_token=?, owner=?, agent_pid=NULL, claimed_at=?, heartbeat_at=?,"
                  " lease_until=? WHERE id=?", (token, owner, t, t, t + cfg["run"]["lease_seconds"], pick["id"]))
        st.log(pick["id"], "claimed", owner, c)
    return {"task": st.task(pick["id"]), "reason": "go", "detail": ""}


def heartbeat(st: Store, cfg: dict, tid: str, token: str, agent_pid: int | None = None) -> bool:
    with st.tx() as c:
        t = now_ts()
        n = c.execute("UPDATE tasks SET heartbeat_at=?, lease_until=?, agent_pid=COALESCE(?, agent_pid)"
                      " WHERE id=? AND status='claimed' AND claim_token=?",
                      (t, t + cfg["run"]["lease_seconds"], agent_pid, tid, token)).rowcount
    return n == 1


def release(st: Store, cfg: dict, tid: str, token: str | None, outcome: str, note: str = "",
            reset_at: float | None = None) -> str | None:
    """Ends a claim that did not finish. outcome: rate_limited (no attempt counted; the task's limit group pauses
    until reset_at + margin when the CLI said when the limit resets, else for an escalating backoff),
    interrupted (operator stopped the runner; no attempt), error | timeout | no_result (attempt counted;
    failed after max_attempts)."""
    with st.tx() as c:
        t = c.execute("SELECT * FROM tasks WHERE id=?", (tid,)).fetchone()
        if not t or t["status"] != "claimed" or (token is not None and t["claim_token"] != token):
            return t["status"] if t else None
        if outcome == "rate_limited":
            g = limit_group(cfg, agent_role(cfg, t))
            hits = int(st.meta(f"consecutive_rate_limits:{g}", 0) or 0) + 1
            steps = cfg["rate_limit"]["backoff_seconds"] or [0]
            st.set_meta(f"consecutive_rate_limits:{g}", hits, c)
            if reset_at and reset_at > now_ts():
                until = reset_at + float(cfg["rate_limit"]["reset_margin_seconds"])
            else:
                until = now_ts() + steps[min(hits - 1, len(steps) - 1)]
            st.set_meta(f"backoff_until:{g}", until, c)
            c.execute("UPDATE tasks SET status='pending', claim_token=NULL, owner=NULL, agent_pid=NULL,"
                      " rate_limit_hits=rate_limit_hits+1 WHERE id=?", (tid,))
            new = "pending"
        elif outcome == "interrupted":
            c.execute("UPDATE tasks SET status='pending', claim_token=NULL, owner=NULL, agent_pid=NULL WHERE id=?", (tid,))
            new = "pending"
        else:
            att = t["attempts"] + 1
            new = "failed" if att >= cfg["run"]["max_attempts"] else "pending"
            c.execute("UPDATE tasks SET status=?, attempts=?, claim_token=NULL, owner=NULL, agent_pid=NULL,"
                      " finished_at=? WHERE id=?", (new, att, now_ts() if new == "failed" else None, tid))
        st.log(tid, "released", f"{outcome} -> {new} {note}".strip(), c)
    return new


def finish(st: Store, tid: str, token: str | None, status: str, text: str) -> str:
    with st.tx() as c:
        t = c.execute("SELECT * FROM tasks WHERE id=?", (tid,)).fetchone()
        if not t:
            die(f"unknown task {tid}")
        if t["status"] != "claimed":
            die(f"task {tid} is {t['status']}, not claimed", 3)
        if token is not None and t["claim_token"] != token:
            die(f"task {tid} was claimed again by someone else; your claim is void", 3)
        c.execute("UPDATE tasks SET status=?, finished_at=?, result=?, claim_token=NULL, agent_pid=NULL,"
                  " attempts=attempts+? WHERE id=?", (status, now_ts(), text, 1 if status == "failed" else 0, tid))
        if status == "done":
            st.set_meta(f"consecutive_rate_limits:{limit_group(st.config(), agent_role(st.config(), t))}", 0, c)
        st.log(tid, status, text[:500], c)
    return status


# ---------------------------------------------------------------- findings

def rel_evidence(st: Store, paths) -> list[str]:
    res = []
    for p in paths or []:
        ap = os.path.abspath(p)
        res.append(os.path.relpath(ap, st.home) if ap.startswith(st.home + os.sep) else p)
    return res


def signature(feature, error_class, title) -> str:
    return f"{feature}|{error_class or '-'}|{' '.join(sorted(tokens(title))[:8])}"


def add_finding(st: Store, tid: str, f: dict) -> int:
    t = st.task(tid)
    if not t:
        die(f"unknown task {tid}")
    title = (f.get("title") or "").strip()
    if not title:
        die("finding needs a title")
    sev = f.get("severity", "medium")
    if sev not in SEVERITIES:
        die(f"severity must be one of {SEVERITIES}")
    feature = f.get("feature") or t["feature"]
    cur = st.c.execute(
        "INSERT INTO findings(task_id,feature,title,severity,layer,error_class,actual,expected,steps,evidence,check_hint,"
        "signature,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (tid, feature, title, sev, f.get("layer"), f.get("error_class"), f.get("actual"), f.get("expected"),
         f.get("steps"), json.dumps(rel_evidence(st, f.get("evidence"))), f.get("check_hint"),
         signature(feature, f.get("error_class"), title), now_ts()))
    return cur.lastrowid


def findings(st: Store, where="1=1", args=()) -> list[dict]:
    rows = [dict(r) for r in st.q(f"SELECT * FROM findings WHERE {where} ORDER BY feature, id", args)]
    for r in rows:
        r["evidence"] = json.loads(r["evidence"] or "[]")
    return rows


# ---------------------------------------------------------------- GitHub (read for dedupe, write only on --execute)

def gh(*args, input=None) -> str:
    cmd = [os.environ.get("SWARM_GH", "gh"), *args]
    r = subprocess.run(cmd, capture_output=True, text=True, input=input)
    if r.returncode != 0:
        die(f"gh {' '.join(args[:3])} failed: {r.stderr.strip()}", 4)
    return r.stdout


def existing_issues(cfg: dict) -> list[dict]:
    """Every issue (open and closed) with the swarm label; paginated, no cap."""
    repo, label = cfg["github"]["repo"], cfg["github"]["label"]
    raw = gh("api", "--paginate", f"repos/{repo}/issues?labels={label}&state=all&per_page=100",
             "--jq", ".[] | select(.pull_request == null) | {number, title, state, state_reason, body}")
    res = []
    for line in raw.splitlines():
        if line.strip():
            i = json.loads(line)
            m = re.search(re.escape(MARK_KEY) + r"\s*([^\s>]+)", i.get("body") or "")
            # closed as "not planned" = the behaviour is deliberate (e.g. like PP): never file or comment it again
            intended = i["state"] == "closed" and i.get("state_reason") == "not_planned"
            res.append({"number": i["number"], "title": i["title"], "state": i["state"], "intended": intended,
                        "key": m.group(1) if m else None})
    return res


def load_existing(cfg: dict, path: str | None, required: bool) -> list[dict]:
    if path:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    if not required and not shutil.which(os.environ.get("SWARM_GH", "gh")):
        print("swarm: gh not available, dedupe against existing issues skipped (dry run only)", file=sys.stderr)
        return []
    try:
        return existing_issues(cfg)
    except SystemExit:
        if required:
            raise
        print("swarm: could not list existing issues, dedupe skipped (dry run only)", file=sys.stderr)
        return []


# The prefixes must start a token: "mask-list-scroll-..." in a cluster key is not an "sk-" key.
SECRET_RE = re.compile(r"(?<![A-Za-z0-9_-])(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|"
                       r"AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY)")


def public_text(st: Store, text: str) -> str:
    """Issues are public: strip local paths, refuse anything that looks like a secret."""
    if SECRET_RE.search(text):
        die("refusing to publish text that looks like a credential; fix the cluster/finding text first", 5)
    text = text.replace(st.home, "$SWARM_HOME")
    home = os.path.expanduser("~")
    if home not in ("/", ""):
        text = text.replace(home, "~")
    return re.sub(r"/(?:home|Users)/[^/\s]+", "~", text)


# ---------------------------------------------------------------- consolidation

def consolidate_export(st: Store, cfg: dict, outdir: str, existing: list[dict], features=None) -> dict:
    os.makedirs(outdir, exist_ok=True)
    by_feature: dict[str, list[dict]] = {}
    for f in findings(st, "verdict IS NULL"):
        by_feature.setdefault(f["feature"], []).append(f)
    files = {}
    for feature, items in sorted(by_feature.items()):
        if features is not None and feature not in features:
            continue  # its reviewer may be reading the file right now
        groups: dict[str, list[int]] = {}
        for f in items:
            groups.setdefault(f["signature"], []).append(f["id"])
        path = os.path.join(outdir, f"findings-{slug(feature, 60)}.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({"feature": feature, "findings": items,
                       "signature_groups": [{"signature": k, "finding_ids": v} for k, v in groups.items()]},
                      fh, indent=2, ensure_ascii=False)
        files[feature] = path
    path = os.path.join(outdir, "existing-issues.json")
    with open(path + ".tmp", "w", encoding="utf-8") as fh:
        json.dump(existing, fh, indent=2, ensure_ascii=False)
    os.replace(path + ".tmp", path)  # other reviewers may be reading it
    return files


def consolidate_import(st: Store, path: str, task_id: str | None = None) -> dict:
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    with st.tx() as c:  # check and write in one step: reviewers finish at the same time and must see each other's clusters
        return import_clusters(st, c, data, task_id)


def import_clusters(st: Store, c, data: dict, task_id: str | None) -> dict:
    feature = data.get("feature")
    errors = []
    known = {r["id"]: r for r in st.q("SELECT id, feature, created_at FROM findings")}
    seen: dict[int, str] = {}
    others = [dict(r) for r in st.q("SELECT * FROM clusters WHERE verdict='verified' AND task_id IS NOT ?", (task_id,))]
    joined = {o["key"] for o in others}  # another reviewer's root cause: findings are added, its text stays
    for i, cl in enumerate(data.get("clusters", [])):
        where = f"clusters[{i}]"
        for k in ("key", "title", "severity", "verdict", "finding_ids"):
            if not cl.get(k):
                errors.append(f"{where}: '{k}' is required")
        if cl.get("key") and not re.fullmatch(r"[a-z0-9][a-z0-9-]*/[a-z0-9][a-z0-9-]*", cl["key"]):
            errors.append(f"{where}: key must look like 'feature-id/short-root-cause-slug'")
        if cl.get("severity") and cl["severity"] not in SEVERITIES:
            errors.append(f"{where}: severity must be one of {SEVERITIES}")
        if cl.get("verdict") and cl["verdict"] not in VERDICTS:
            errors.append(f"{where}: verdict must be one of {VERDICTS}")
        if cl.get("verdict") == "verified":
            if not cl.get("repro") or cl.get("repro_kind") not in REPRO_KINDS:
                errors.append(f"{where}: a verified cluster needs 'repro' and 'repro_kind' in {REPRO_KINDS}")
            if not cl.get("caught_by"):
                errors.append(f"{where}: a verified cluster needs 'caught_by' (which deterministic check would have caught it)")
            if cl.get("kind") not in KINDS:
                errors.append(f"{where}: 'kind' must be one of {KINDS}")
            if cl.get("caught_by") and check_class(cl["caught_by"]) is None:
                errors.append(f"{where}: 'caught_by' must start with a check class in brackets, one of "
                              + ", ".join(f"[{c}]" for c in CHECK_CLASSES))
            if cl.get("key") in joined and cl.get("verdict") != "verified":
                errors.append(f"{where}: {cl['key']} was verified by another reviewer; use a key of your own")
            twin = max(((similar(cl, o), o["key"]) for o in others if o["key"] != cl.get("key")), default=(0, None))
            if (cl.get("title") and twin[0] >= SAME_RUN_SIMILARITY and cl.get("key") not in joined
                    and twin[1] not in (cl.get("distinct_from") or [])):
                errors.append(f"{where}: looks like {twin[1]}, already verified by another reviewer. Same root cause: use that "
                              f"key (your findings join it). Really another one: add \"distinct_from\": [\"{twin[1]}\"]")
        for fid in cl.get("finding_ids") or []:
            if fid not in known:
                errors.append(f"{where}: unknown finding {fid}")
            elif fid in seen:
                errors.append(f"{where}: finding {fid} already in {seen[fid]}")
            seen[fid] = cl.get("key", where)
    for rj in data.get("rejected", []):
        fid = rj.get("finding_id")
        if fid not in known:
            errors.append(f"rejected: unknown finding {fid}")
        elif fid in seen:
            errors.append(f"rejected: finding {fid} is also in {seen[fid]}")
        seen[fid] = "rejected"
    # Findings that other features' testers added after this reviewer's export go to the feature's next review.
    until = st.one("SELECT created_at FROM tasks WHERE id=?", (task_id,)) or float("inf")
    missing = [fid for fid, r in known.items() if feature and r["feature"] == feature and fid not in seen
               and r["created_at"] <= until
               and st.one("SELECT verdict FROM findings WHERE id=?", (fid,)) is None]
    if missing:
        errors.append(f"findings of '{feature}' neither clustered nor rejected: {missing}")
    if errors:
        return {"ok": False, "errors": errors}
    for cl in data.get("clusters", []):
        prev = c.execute("SELECT finding_ids FROM clusters WHERE key=?", (cl["key"],)).fetchone()
        fids = sorted(set(json.loads(prev[0]) if prev else []) | set(cl["finding_ids"]))
        if cl["key"] in joined and cl["verdict"] == "verified":
            c.execute("UPDATE clusters SET finding_ids=? WHERE key=?", (json.dumps(fids), cl["key"]))
        else:
            c.execute("INSERT OR REPLACE INTO clusters(key,feature,title,severity,root_cause,verdict,repro_kind,repro,"
                      "caught_by,body,existing_issue,needs_decision,finding_ids,task_id,imported_at,kind)"
                      " VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                      (cl["key"], cl.get("feature") or feature or cl["key"].split("/")[0], cl["title"], cl["severity"],
                       cl.get("root_cause"), cl["verdict"], cl.get("repro_kind"), cl.get("repro"), cl.get("caught_by"),
                       cl.get("body"), cl.get("existing_issue"), 1 if cl.get("needs_decision") else 0,
                       json.dumps(fids), task_id, now_ts(), cl.get("kind")))
        for fid in cl["finding_ids"]:
            c.execute("UPDATE findings SET cluster_key=?, verdict=? WHERE id=?", (cl["key"], cl["verdict"], fid))
    for rj in data.get("rejected", []):
        c.execute("UPDATE findings SET verdict='rejected', verdict_note=? WHERE id=?", (rj.get("reason"), rj["finding_id"]))
    return {"ok": True, "clusters": len(data.get("clusters", [])), "rejected": len(data.get("rejected", []))}


# ---------------------------------------------------------------- filing

def check_class(caught_by: str | None) -> str | None:
    m = re.match(r"\s*\[([a-z0-9-]+)\]", caught_by or "")
    return m.group(1) if m and m.group(1) in CHECK_CLASSES else None


def plan_filing(st: Store, cfg: dict, existing: list[dict], run_id: str) -> list[dict]:
    """One action per verified cluster: comment on a matching existing issue, or create one."""
    done = {(r["cluster_key"], r["action"]) for r in st.q("SELECT cluster_key, action FROM filings WHERE run_id=?", (run_id,))}
    by_key = {i["key"]: i for i in existing if i.get("key")}
    by_num = {i["number"]: i for i in existing}
    plan, created = [], []
    for cl in st.q("SELECT * FROM clusters WHERE verdict='verified' ORDER BY severity='high' DESC, severity='medium' DESC, key"):
        cl = dict(cl)
        if (cl["key"], "created") in done or (cl["key"], "commented") in done:
            continue
        if (cl["on_main"] or "").startswith("fixed"):
            plan.append({"action": "skip", "cluster": cl, "issue": None, "why": f"on the newest main: {cl['on_main']}"})
            continue
        target, why = None, ""
        if cl["key"] in by_key:
            target, why = by_key[cl["key"]], "same root-cause key"
        elif cl["existing_issue"] and cl["existing_issue"] in by_num:
            target, why = by_num[cl["existing_issue"]], "reviewer matched it"
        else:
            tag = f"[{cl['feature']}]"
            best = max(((jaccard(cl["title"], i["title"]) + (0.1 if tag in i["title"] else 0), i) for i in existing),
                       key=lambda x: x[0], default=(0, None))
            if best[0] >= 0.6:
                target, why = best[1], f"similar title ({best[0]:.2f})"
        if not target:
            # v3: the same root cause found under two features (v2 run 2 filed ~9 such duplicates) becomes a
            # comment on the issue this run creates for the first one.
            twin = max(((similar(cl, o), o) for o in created), key=lambda x: x[0], default=(0, None))
            if twin[0] >= SAME_RUN_SIMILARITY:
                plan.append({"action": "comment", "cluster": cl, "issue": None, "into": twin[1]["key"],
                             "why": f"same run, same root cause as {twin[1]['key']} ({twin[0]:.2f})", "closed": False})
                continue
        if target and target.get("intended"):
            plan.append({"action": "skip", "cluster": cl, "issue": target["number"],
                         "why": f"{why}; closed as not planned: intended behaviour"})
            continue
        if target:
            if str(target.get("state", "")).lower() == "closed":
                why += "; issue is closed: possible regression"
            plan.append({"action": "comment", "cluster": cl, "issue": target["number"], "why": why,
                         "closed": str(target.get("state", "")).lower() == "closed"})
        else:
            plan.append({"action": "create", "cluster": cl})
            created.append(cl)
    return plan


SAME_RUN_SIMILARITY = 0.45


def similar(a: dict, b: dict) -> float:
    """Root-cause similarity of two clusters: title words, plus the root cause text when both have one."""
    t = jaccard(a["title"], b["title"])
    if a.get("root_cause") and b.get("root_cause"):
        t = max(t, jaccard(a["root_cause"], b["root_cause"]))
        # Two code identifiers in common (TaxonomyForm + MaskLayout, text-fg-subtle + bg-accent/10) name the same spot.
        if len(code_idents(a["root_cause"]) & code_idents(b["root_cause"])) >= 2:
            t = max(t, SAME_RUN_SIMILARITY)
    return t


def code_idents(text: str) -> set[str]:
    """CamelCase, dotted, dashed or slashed words of a root cause: the names of the code it points at."""
    words = re.findall(r"[A-Za-z_][\w./-]*", text)
    return {w.rstrip(".,") for w in words if len(w) > 4 and re.search(r"[a-z][A-Z]|[./-]\w", w)}


def issue_body(st: Store, cl: dict, run_id: str) -> str:
    fids = json.loads(cl["finding_ids"])
    raw = findings(st, f"id IN ({','.join('?' * len(fids))})", fids) if fids else []
    first = raw[0] if raw else {}
    parts = [f"**Feature:** `{cl['feature']}` · **Severity:** {cl['severity']}"]
    if cl.get("root_cause"):
        parts.append(f"**Root cause:** {cl['root_cause']}")
    parts.append(cl.get("body") or "\n".join(
        [f"## What happens\n{first.get('actual') or cl['title']}", f"## Expected\n{first.get('expected') or '-'}"]))
    parts.append(f"## Reproduce ({cl['repro_kind']})\n```\n{cl['repro'].strip()}\n```")
    parts.append(f"## Which check would have caught this?\n{cl['caught_by']}\n\n"
                 "_The fix PR adds or extends this check (or closes the gap that kept an existing one silent), "
                 "not just the code: AGENTS.md section 6._")
    parts.append("## Raw findings\n" + "\n".join(f"- F{f['id']} (task `{f['task_id']}`, {f['layer'] or '?'}): {f['title']}"
                                                 for f in raw))
    parts.append(f"---\n<sub>Found by the agent test swarm (run `{run_id}`), reproduced by the reviewer role on "
                 f"fixture data. Not yet triaged by a human.</sub>\n<!-- {MARK_KEY} {cl['key']} -->")
    return public_text(st, "\n\n".join(parts))


def seen_again_comment(cl: dict, run_id: str, closed: bool = False) -> str:
    n = len(json.loads(cl["finding_ids"]))
    return (f"Seen again in swarm run `{run_id}` ({n} raw finding{'s' if n != 1 else ''}, reproduced: "
            f"{cl['repro_kind']}){' although this issue is closed: possible regression' if closed else ''}."
            f"\n<!-- {MARK_RUN} {run_id} {MARK_KEY} {cl['key']} -->")


def run_report(st: Store, run_id: str, plan: list[dict]) -> list[str]:
    """The transparency issue: summary plus the full raw findings table, split into chunks that fit GitHub."""
    target = {p["cluster"]["key"]: ("new" if p["action"] == "create" else
                                     p["why"] if p["issue"] is None and p["action"] == "skip" else
                                     f"#{p['issue']}" + (" (intended)" if p["action"] == "skip" else "")) for p in plan}
    for r in st.q("SELECT cluster_key, number FROM filings WHERE run_id=? AND number IS NOT NULL", (run_id,)):
        target[r["cluster_key"]] = f"#{r['number']}"
    s = summary(st)
    head = [f"Run `{run_id}`: {s['tasks_line']}.",
            f"Raw findings: {s['findings']}; verified root causes: {s['clusters'].get('verified', 0)}, "
            f"not reproduced: {s['clusters'].get('not-reproduced', 0)}, rejected findings: {s['rejected_findings']}.",
            "", "| # | Task | Feature | Sev | Layer | Finding | Verdict | Root cause | Issue |",
            "|---|---|---|---|---|---|---|---|---|"]
    rows = []
    for f in findings(st):
        cell = lambda x: (x or "").replace("|", "\\|").replace("\n", " ")[:140]
        rows.append(f"| F{f['id']} | `{f['task_id']}` | {f['feature']} | {f['severity']} | {f['layer'] or ''} | "
                    f"{cell(f['title'])} | {f['verdict'] or 'unreviewed'} | {f['cluster_key'] or ''} | "
                    f"{target.get(f['cluster_key'], '') if f['verdict'] == 'verified' else ''} |")
    chunks, cur = [], "\n".join(head)
    for row in rows:
        if len(cur) + len(row) + 1 > BODY_LIMIT:
            chunks.append(cur)
            cur = "| # | Task | Feature | Sev | Layer | Finding | Verdict | Root cause | Issue |\n|---|---|---|---|---|---|---|---|---|"
        cur += "\n" + row
    chunks.append(cur)
    chunks[0] += f"\n\n<!-- {MARK_RUN} {run_id} report -->"
    return [public_text(st, c) for c in chunks]


def cmd_file(a, st: Store):
    cfg = st.config()
    run_id = st.meta("run_id")
    repo, label = cfg["github"]["repo"], cfg["github"]["label"]
    existing = load_existing(cfg, a.existing, required=a.execute)
    plan = plan_filing(st, cfg, existing, run_id)
    creates = [p for p in plan if p["action"] == "create"]
    comments = [p for p in plan if p["action"] == "comment"]
    skips = [p for p in plan if p["action"] == "skip"]
    cap = a.max_new if a.max_new is not None else cfg["github"]["max_new_issues"]
    if len(creates) > cap:
        die(f"{len(creates)} new issues planned, cap is {cap}: consolidate harder or raise --max-new", 6)
    started = float(st.meta("run_started_at", 0) or 0)
    unchecked = [p["cluster"]["key"] for p in creates + comments
                 if p["cluster"]["severity"] != "low" and not p["cluster"]["on_main"]
                 ] if started and now_ts() - started > RECHECK_AFTER_HOURS * 3600 else []
    if unchecked and a.execute and not a.unchecked:
        die(f"the run started more than {RECHECK_AFTER_HOURS} h ago; repeat these on the newest main first and record it with "
            f"`on-main <key> open|fixed` (or pass --unchecked): {', '.join(unchecked)}", 7)
    report_done = st.one("SELECT 1 FROM filings WHERE run_id=? AND action='report'", (run_id,))
    report = run_report(st, run_id, plan)
    lines = [f"# Filing plan for run `{run_id}` ({'EXECUTE' if a.execute else 'dry run'})", "",
             f"{len(creates)} new issue(s), {len(comments)} 'seen again' comment(s), "
             f"{len(skips)} skipped (intended behaviour or fixed on main), "
             f"{'no' if report_done else 'one'} run-report issue ({len(report)} part(s)); "
             f"deduped against {len(existing)} existing `{label}` issue(s).", ""]
    if unchecked:
        lines += [f"**Not repeated on the newest main yet:** {', '.join(unchecked)}", ""]
    decision_label = cfg["github"].get("decision_label", "zu klären")
    for p in plan:
        cl = p["cluster"]
        if p["action"] == "create":
            lbls = [label, f"severity:{cl['severity']}"] + ([decision_label] if cl.get("needs_decision") else [])
            lines += [f"## CREATE [{cl['feature']}] {cl['title']}", f"labels: {', '.join(lbls)}", "",
                      issue_body(st, cl, run_id), ""]
        elif p["action"] == "skip":
            lines += [f"## SKIP {cl['key']}: " + (f"matches #{p['issue']} ({p['why']})" if p["issue"] else p["why"]), ""]
        else:
            on = f"#{p['issue']}" if p["issue"] else f"the new issue for {p['into']}"
            lines += [f"## COMMENT on {on} ({p['why']}): {cl['key']}", seen_again_comment(cl, run_id, p["closed"]), ""]
    if not report_done:
        lines += [f"## CREATE [swarm] Run report {run_id}", report[0][:3000] + ("\n..." if len(report[0]) > 3000 else "")]
    text = "\n".join(lines)
    os.makedirs(os.path.join(st.home, "filing"), exist_ok=True)
    with open(os.path.join(st.home, "filing", f"plan-{'execute' if a.execute else 'dry-run'}.md"), "w", encoding="utf-8") as f:
        f.write(text)
    if not a.execute:
        print(text)
        print("\n(dry run: nothing was sent; rerun with --execute to file)", file=sys.stderr)
        return
    ensure_labels(repo, label, decision_label)
    for p in plan:
        cl = p["cluster"]
        if p["action"] == "skip":
            continue
        if p["action"] == "create":
            lbl_args = ["--label", label, "--label", f"severity:{cl['severity']}"]
            if cl.get("needs_decision"):
                lbl_args += ["--label", decision_label]
            url = gh("issue", "create", "-R", repo, "--title", f"[{cl['feature']}] {cl['title']}", "--body-file", "-",
                     *lbl_args, input=issue_body(st, cl, run_id)).strip()
            st.c.execute("INSERT INTO filings(run_id,cluster_key,action,number,url,ts) VALUES(?,?,?,?,?,?)",
                         (run_id, cl["key"], "created", int(url.rstrip("/").rsplit("/", 1)[-1]), url, now_ts()))
        else:
            if p["issue"] is None:  # same-run twin: the issue was created a few lines above
                p["issue"] = st.one("SELECT number FROM filings WHERE run_id=? AND cluster_key=? AND action='created'",
                                    (run_id, p["into"]))
            marker = f"{MARK_RUN} {run_id} {MARK_KEY} {cl['key']}"
            already = gh("api", "--paginate", f"repos/{repo}/issues/{p['issue']}/comments", "--jq",
                         f".[] | select(.body | contains({json.dumps(marker)})) | .id").strip()
            if not already:
                gh("issue", "comment", str(p["issue"]), "-R", repo, "--body-file", "-", input=seen_again_comment(cl, run_id, p["closed"]))
            st.c.execute("INSERT INTO filings(run_id,cluster_key,action,number,url,ts) VALUES(?,?,?,?,?,?)",
                         (run_id, cl["key"], "commented", p["issue"], f"https://github.com/{repo}/issues/{p['issue']}", now_ts()))
    if not report_done:
        report = run_report(st, run_id, plan)  # now with the new issue numbers
        url = gh("issue", "create", "-R", repo, "--title", f"[swarm] Run report {run_id}", "--body-file", "-",
                 "--label", label, input=report[0]).strip()
        num = int(url.rstrip("/").rsplit("/", 1)[-1])
        for part in report[1:]:
            gh("issue", "comment", str(num), "-R", repo, "--body-file", "-", input=part)
        st.c.execute("INSERT INTO filings(run_id,cluster_key,action,number,url,ts) VALUES(?,?,?,?,?,?)",
                     (run_id, None, "report", num, url, now_ts()))
    out({"created": len(creates), "commented": len(comments), "skipped": len(skips), "report": not report_done})


RECHECK_AFTER_HOURS = 3  # run b: 32 of 80 high and medium causes were fixed on main before the run was over


def cmd_on_main(a, st: Store):
    for key in a.keys:
        text = a.state + (f" ({a.ref})" if a.ref else "")
        if not st.c.execute("UPDATE clusters SET on_main=? WHERE key=?", (text, key)).rowcount:
            die(f"no cluster {key}")
    out({"on_main": a.state, "keys": a.keys, "report": early_report(st)})


def early_report(st: Store) -> str:
    """EARLY.md: high and medium root causes as soon as they are verified, oldest first, so fixes start during the run."""
    todo = st.q("SELECT * FROM findings WHERE severity='high' AND verdict IS NULL ORDER BY id")
    rows = st.q("SELECT * FROM clusters WHERE verdict='verified' AND severity!='low' ORDER BY imported_at, key")
    parts = [f"# Run {st.meta('run_id')}: high and medium root causes so far",
             "Written by the runner after every review; do not edit. Tested is the run's checkout, not the newest main."]
    if todo:
        parts.append("## High, not reviewed yet: check these by hand\n" + "\n".join(
            f"- F{f['id']} [{f['feature']}] {f['title']} (`runs/{f['task_id']}`)" for f in todo))
    for r in rows:
        ids = json.loads(r["finding_ids"])
        shots = [e for f in findings(st, f"id IN ({','.join('?' * len(ids))})", ids) for e in f["evidence"]]
        parts.append(f"## [{r['severity']}] {r['title']}\n`{r['key']}` · on the newest main: {r['on_main'] or 'not checked'}"
                     + (" · needs a decision" if r["needs_decision"] else "")
                     + f"\n\n**Root cause:** {r['root_cause'] or '-'}\n\n{r['body'] or ''}\n\n**Repro ({r['repro_kind']}):**\n```\n"
                     f"{r['repro']}\n```\n**Check:** {r['caught_by']}\n\n**Evidence:** {', '.join(shots) or '-'}")
    path = os.path.join(st.home, "EARLY.md")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n\n".join(parts) + "\n")
    return path


def ensure_labels(repo, label, decision_label="zu klären"):
    have = {line.strip() for line in gh("label", "list", "-R", repo, "--limit", "500", "--json", "name", "--jq", ".[].name").splitlines()}
    want = {label: ("5319e7", "Found by the agent test swarm, not yet triaged"),
            decision_label: ("d876e3", "Needs a product, UX or PP-compatibility decision before fixing"),
            "severity:high": ("b60205", "Broken feature, wrong numbers or data risk"),
            "severity:medium": ("d93f0b", "Feature partly broken or clearly wrong UI"),
            "severity:low": ("fbca04", "Cosmetic or minor")}
    for name, (color, desc) in want.items():
        if name not in have:
            gh("label", "create", name, "-R", repo, "--color", color, "--description", desc)


# ---------------------------------------------------------------- reporting

def summary(st: Store) -> dict:
    by = {}
    for r in st.q("SELECT role, status, COUNT(*) n FROM tasks GROUP BY role, status"):
        by.setdefault(r["role"], {})[r["status"]] = r["n"]
    total = {s: st.one("SELECT COUNT(*) FROM tasks WHERE status=?", (s,)) for s in ("pending", "claimed", "done", "failed")}
    clusters = {r["verdict"]: r["n"] for r in st.q("SELECT verdict, COUNT(*) n FROM clusters GROUP BY verdict")}
    return {
        "tasks": by, "totals": total,
        "tasks_line": f"{total['done']} done, {total['failed']} FAILED, {total['pending']} pending, {total['claimed']} running",
        "complete": total["pending"] == 0 and total["claimed"] == 0,
        "findings": st.one("SELECT COUNT(*) FROM findings"),
        "rejected_findings": st.one("SELECT COUNT(*) FROM findings WHERE verdict='rejected'"),
        "clusters": clusters,
    }


def cmd_report(a, st: Store):
    cfg = st.config()
    s = summary(st)
    print(f"# Swarm run report: {st.meta('run_id')}\n")
    print(f"Tasks: {s['tasks_line']}" + ("" if s["complete"] else "  (run not complete)"))
    for role, d in s["tasks"].items():
        print(f"- {role}: " + ", ".join(f"{k} {v}" for k, v in sorted(d.items())))
    failed = st.q("SELECT id, attempts, lease_expiries, result FROM tasks WHERE status='failed'")
    if failed:
        print("\n## Failed tasks (not covered; rerun or re-plan)")
        for t in failed:
            last = st.one("SELECT text FROM log WHERE task_id=? AND kind IN ('released','failed','lease-expired') ORDER BY id DESC",
                          (t["id"],))
            print(f"- `{t['id']}` attempts={t['attempts']} lease_expiries={t['lease_expiries']}: {last or t['result'] or ''}")
    att = st.q("SELECT role, COUNT(*) n, SUM(tokens_in) ti, SUM(tokens_out) tout, SUM(cache_read) cr, SUM(cache_write) cw,"
               " SUM(ended_at-started_at) secs, SUM(outcome='rate_limited') rl FROM attempts GROUP BY role")
    print(f"\n## Usage (weighted tokens used: {tokens_used(st, cfg):,})")
    print("| role | attempts | input | output | cache read | cache write | agent minutes | rate-limited |\n|---|---|---|---|---|---|---|---|")
    for r in att:
        print(f"| {r['role']} | {r['n']} | {r['ti'] or 0:,} | {r['tout'] or 0:,} | {r['cr'] or 0:,} | {r['cw'] or 0:,} | "
              f"{(r['secs'] or 0) / 60:.0f} | {r['rl'] or 0} |")
    print(f"\n## Findings: {s['findings']} raw, {s['rejected_findings']} rejected, clusters {s['clusters']}")
    for r in st.q("SELECT feature, COUNT(*) n, SUM(verdict IS NULL) open FROM findings GROUP BY feature ORDER BY feature"):
        print(f"- {r['feature']}: {r['n']} raw ({r['open'] or 0} not yet consolidated)")
    rows = st.q("SELECT caught_by FROM clusters WHERE verdict='verified'")
    if rows:
        print("\n## Retro: which deterministic check class would have caught the verified bugs")
        by_class: dict[str, list[str]] = {}
        for r in rows:
            by_class.setdefault(check_class(r["caught_by"]) or "unclassified", []).append(r["caught_by"])
        for cls, items in sorted(by_class.items(), key=lambda kv: -len(kv[1])):
            print(f"- {len(items)} x [{cls}]" + "".join(f"\n  - {x}" for x in items))
    fil = st.q("SELECT action, COUNT(*) n FROM filings WHERE run_id=? GROUP BY action", (st.meta("run_id"),))
    if fil:
        print("\n## Filed: " + ", ".join(f"{r['action']} {r['n']}" for r in fil))
    if a.full:
        print("\n## Raw findings")
        for f in findings(st):
            print(f"- F{f['id']} [{f['feature']}/{f['severity']}/{f['verdict'] or 'open'}] {f['title']} (task {f['task_id']})")


# ---------------------------------------------------------------- runner

def role_cfg(cfg: dict, role: str) -> dict:
    rc = cfg["roles"].get(role)
    if not rc:
        die(f"config has no [roles.{role}] section")
    return rc


def render_prompt(st: Store, cfg: dict, t: dict, workdir: str) -> str:
    tpl_path = os.path.join(st.home, "prompts", f"{t['role']}.md")
    if not os.path.exists(tpl_path):
        tpl_path = os.path.join(SKILL_DIR, "prompts", f"{t['role']}.md")
    with open(tpl_path, encoding="utf-8") as f:
        tpl = f.read()
    if t["role"] == "tester" and t["title"].startswith(EXPLORE):
        with open(os.path.join(os.path.dirname(tpl_path), "explore.md"), encoding="utf-8") as f:
            tpl += "\n" + f.read()
    rules = os.path.join(os.path.dirname(tpl_path), "RULES.md")
    vals = {"TASK_ID": t["id"], "ROLE": t["role"], "FEATURE": t["feature"], "TITLE": t["title"], "SPEC": t["spec"],
            "WORKDIR": workdir, "SWARM": swarm_cmd(st), "RULES": rules, "CHECKOUT": cfg["env"]["checkout"] or "(not set)",
            "SWARM_HOME": st.home, "RUN_ID": st.meta("run_id", "")}
    return re.sub(r"\{\{([A-Z_]+)\}\}", lambda m: vals.get(m.group(1), m.group(0)), tpl)


def swarm_cmd(st: Store) -> str:
    script = os.path.join(st.home, "swarm.py")
    if not os.path.exists(script):
        script = os.path.abspath(__file__)
    # -I: the home is writable for agents; never import modules from it.
    return f"{shlex.quote(sys.executable)} -I {shlex.quote(script)} --home {shlex.quote(st.home)}"


def build_argv(rc: dict, model: str | None, prompt_file: str, workdir: str) -> tuple[list[str], bool]:
    raw = shlex.split(rc["command"])
    vals = {"model": model or rc.get("model", ""), "prompt_file": prompt_file, "workdir": workdir}
    uses_file = any("{prompt_file}" in x for x in raw)
    argv = [x.format(**vals) for x in raw]
    return argv, not uses_file


def parse_usage(path: str) -> dict:
    """Token counts from the agent's JSON output. Two formats:
    - one final event with a `usage` object (claude -p --output-format stream-json): the last one wins;
    - per-step events with `part.tokens` (opencode run --format json, `step_finish`): summed over all steps.
    Unknown formats -> zeros."""
    res = {"tokens_in": 0, "tokens_out": 0, "cache_read": 0, "cache_write": 0}
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            lines = f.readlines()
    except OSError:
        return res
    steps = dict(res)
    seen_steps = False
    for line in lines:
        line = line.strip()
        if not line.startswith("{") or '"tokens"' not in line:
            continue
        try:
            part = json.loads(line).get("part")
        except (ValueError, AttributeError):
            continue
        t = part.get("tokens") if isinstance(part, dict) else None
        if isinstance(t, dict):
            seen_steps = True
            cache = t.get("cache") if isinstance(t.get("cache"), dict) else {}
            steps["tokens_in"] += int(t.get("input", 0) or 0)
            steps["tokens_out"] += int(t.get("output", 0) or 0) + int(t.get("reasoning", 0) or 0)
            steps["cache_read"] += int(cache.get("read", 0) or 0)
            steps["cache_write"] += int(cache.get("write", 0) or 0)
    if seen_steps:
        return steps
    for line in reversed(lines):
        line = line.strip()
        if not line.startswith("{") or "usage" not in line:
            continue
        try:
            obj = json.loads(line)
            u = obj.get("usage")
            if not isinstance(u, dict) and isinstance(obj.get("result"), dict):
                u = obj["result"].get("usage")
        except (ValueError, AttributeError):
            continue
        if isinstance(u, dict):
            res["tokens_in"] = int(u.get("input_tokens", 0) or u.get("prompt_tokens", 0) or 0)
            res["tokens_out"] = (int(u.get("output_tokens", 0) or u.get("completion_tokens", 0) or 0)
                                 + int(u.get("thinking_tokens", 0) or 0))
            res["cache_read"] = int(u.get("cache_read_input_tokens", 0) or u.get("cache_read_tokens", 0)
                                    or u.get("cached_tokens", 0) or 0)
            res["cache_write"] = int(u.get("cache_creation_input_tokens", 0) or 0)
            break
    return res


def tail(path: str, n: int = 4000) -> str:
    try:
        with open(path, "rb") as f:
            f.seek(0, 2)
            f.seek(max(0, f.tell() - n))
            return f.read().decode("utf-8", "replace")
    except OSError:
        return ""


def is_rate_limited(cfg: dict, rc: int, stdout_path: str, stderr_path: str) -> bool:
    last_out = "\n".join(tail(stdout_path, 3000).splitlines()[-3:])
    if rc == 0 and '"status":"ERROR"' not in last_out and '"status": "ERROR"' not in last_out:
        return False
    # Only the stderr tail and the last stdout lines: the transcript body may legitimately mention "429".
    text = tail(stderr_path) + "\n" + last_out
    return any(re.search(p, text, re.I) for p in cfg["rate_limit"]["patterns"])


FINISH_GRACE_SECONDS = 120


class Running:
    def __init__(self, task, proc, attempt_id, workdir, tmp, started, last_hb):
        self.task, self.proc, self.attempt_id, self.workdir, self.tmp = task, proc, attempt_id, workdir, tmp
        self.started, self.last_hb, self.killed = started, last_hb, None
        self.finished_at = None  # when the agent marked its own task done/failed (it is still exiting)


def agent_tmp() -> str:
    """A throwaway TMPDIR with a short path: Chrome puts a socket below it and those paths end at 108 characters."""
    return tempfile.mkdtemp(prefix="sw-", dir="/tmp" if os.access("/tmp", os.W_OK) else None)


def agent_env(st: Store, cfg: dict, t: dict, workdir: str, tmp: str) -> dict:
    env = {k: v for k, v in os.environ.items() if k not in set(cfg["env"]["drop"])}
    env.update({str(k): str(v) for k, v in cfg["env"]["set"].items()})
    env.update({"SWARM": swarm_cmd(st), "SWARM_HOME": st.home, "SWARM_TASK_ID": t["id"], "SWARM_CLAIM": t["claim_token"],
                "SWARM_ROLE": t["role"], "SWARM_FEATURE": t["feature"], "SWARM_WORKDIR": workdir, "TMPDIR": tmp,
                "FOLIO_CHECKOUT": cfg["env"]["checkout"] or ""})
    return env


def start_agent(st: Store, cfg: dict, t: dict, owner: str) -> Running:
    role = agent_role(cfg, t)
    rc = role_cfg(cfg, role)
    model = t["model"] or rc.get("model")
    cur = st.c.execute("INSERT INTO attempts(task_id, role, model, owner, started_at) VALUES(?,?,?,?,?)",
                       (t["id"], role, model, owner, now_ts()))
    aid = cur.lastrowid
    workdir = os.path.join(st.home, "runs", t["id"], f"attempt-{aid}")
    os.makedirs(workdir, exist_ok=True)
    st.c.execute("UPDATE attempts SET workdir=? WHERE id=?", (os.path.relpath(workdir, st.home), aid))
    prompt_file = os.path.join(workdir, "prompt.md")
    with open(prompt_file, "w", encoding="utf-8") as f:
        f.write(render_prompt(st, cfg, t, workdir))
    argv, via_stdin = build_argv(rc, model, prompt_file, workdir)
    tmp = agent_tmp()
    stdin = open(prompt_file, "rb") if via_stdin else subprocess.DEVNULL
    try:
        with open(os.path.join(workdir, "transcript.out"), "wb") as so, open(os.path.join(workdir, "stderr.log"), "wb") as se:
            proc = subprocess.Popen(argv, stdin=stdin, stdout=so, stderr=se, cwd=workdir, env=agent_env(st, cfg, t, workdir, tmp),
                                    start_new_session=True)
    except OSError as e:
        shutil.rmtree(tmp, ignore_errors=True)
        st.c.execute("UPDATE attempts SET ended_at=?, outcome='error' WHERE id=?", (now_ts(), aid))
        release(st, cfg, t["id"], t["claim_token"], "error", f"could not start agent: {e}")
        return None
    finally:
        if via_stdin:
            stdin.close()
    heartbeat(st, cfg, t["id"], t["claim_token"], proc.pid)
    return Running(t, proc, aid, workdir, tmp, now_ts(), now_ts())


def kill_group(proc, grace=10.0):
    for sig, wait in ((signal.SIGTERM, grace), (signal.SIGKILL, 5.0)):
        try:
            os.killpg(proc.pid, sig)
        except ProcessLookupError:
            return
        try:
            proc.wait(timeout=wait)
            return
        except subprocess.TimeoutExpired:
            continue


def cleanup_instances(cfg: dict, tmp: str):
    """Stops Folio/Chrome instances the agent launched (control-folio state files under its TMPDIR)."""
    ctrl = os.path.join(cfg["env"]["checkout"] or "", ".agents/skills/verify-folio/scripts/control-folio.mjs")
    if not cfg["env"]["checkout"] or not os.path.exists(ctrl) or not os.path.isdir(tmp) or not shutil.which("node"):
        return
    for d in os.listdir(tmp):
        state = os.path.join(tmp, d, "state.json")
        if d.startswith("folio-verify-") and os.path.exists(state):
            subprocess.run(["node", ctrl, "cleanup", "--state", state], capture_output=True, timeout=60)


def end_agent(st: Store, cfg: dict, r: Running, rc: int):
    t = r.task
    so, se = os.path.join(r.workdir, "transcript.out"), os.path.join(r.workdir, "stderr.log")
    usage = parse_usage(so)
    try:
        cleanup_instances(cfg, r.tmp)
    except subprocess.TimeoutExpired:
        print(f"swarm: cleanup of {r.tmp} timed out, folder kept", file=sys.stderr)
    else:
        shutil.rmtree(r.tmp, ignore_errors=True)
    cur = st.task(t["id"])
    if cur["status"] != "claimed" or cur["claim_token"] != t["claim_token"]:
        # The agent finished it itself (done/fail clear the token), or the claim was lost to a lease takeover.
        outcome = cur["status"] if cur["status"] in ("done", "failed") else "lost"
    elif r.killed == "timeout":
        outcome = "timeout"
        release(st, cfg, t["id"], t["claim_token"], "timeout", f"after {cfg['run']['task_timeout_minutes']} min")
    elif r.killed == "lost":
        outcome = "lost"
    elif r.killed == "interrupted":
        outcome = "interrupted"
        release(st, cfg, t["id"], t["claim_token"], "interrupted")
    elif t["role"] == "planner" and st.one("SELECT COUNT(*) FROM tasks WHERE parent=?", (t["id"],)):
        # The plan is imported; whatever the CLI did afterwards (rate limit, missing result.md) must not re-run it.
        finish(st, t["id"], t["claim_token"], "done", f"plan imported (exit {rc})")
        outcome = "done"
        if is_rate_limited(cfg, rc, so, se):  # still pause the provider until its reset
            reset_at = parse_reset(tail(se) + "\n" + "\n".join(tail(so, 3000).splitlines()[-3:]))
            until = (reset_at + float(cfg["rate_limit"]["reset_margin_seconds"]) if reset_at and reset_at > now_ts()
                     else now_ts() + (cfg["rate_limit"]["backoff_seconds"] or [0])[0])
            st.set_meta(f"backoff_until:{limit_group(cfg, agent_role(cfg, t))}", until)
            st.log(t["id"], "released", f"plan imported, then rate limited: {limit_group(cfg, agent_role(cfg, t))} paused until {iso(until)}")
    elif is_rate_limited(cfg, rc, so, se):
        outcome = "rate_limited"
        msg = tail(se) + "\n" + "\n".join(tail(so, 3000).splitlines()[-3:])
        reset_at = parse_reset(msg)
        release(st, cfg, t["id"], t["claim_token"], "rate_limited",
                f"exit {rc}" + (f", resets {iso(reset_at)}" if reset_at else ""), reset_at=reset_at)
    elif rc == 0 and os.path.exists(os.path.join(r.workdir, "result.md")):
        with open(os.path.join(r.workdir, "result.md"), encoding="utf-8") as f:
            finish(st, t["id"], t["claim_token"], "done", f.read())
        outcome = "done"
    else:
        outcome = "error" if rc != 0 else "no_result"
        release(st, cfg, t["id"], t["claim_token"], outcome, f"exit {rc}")
    st.c.execute("UPDATE attempts SET ended_at=?, exit_code=?, outcome=?, tokens_in=?, tokens_out=?, cache_read=?, cache_write=?"
                 " WHERE id=?", (now_ts(), rc, outcome, usage["tokens_in"], usage["tokens_out"], usage["cache_read"],
                                 usage["cache_write"], r.attempt_id))
    return outcome


def ready_for_review(st: Store) -> list[str]:
    """Features a reviewer can take now: findings are waiting, the feature's own planner and testers and all critics (they
    write under every feature) are finished. Findings that other features' testers add later get one more review at the end."""
    busy = {(r["role"], r["feature"]) for r in st.q("SELECT role, feature FROM tasks WHERE status IN ('pending','claimed')")}
    if any(role == "critic" for role, _ in busy):
        return []
    testing = {f for role, f in busy if role in ("planner", "tester")}
    ready = []
    for r in st.q("SELECT feature, MAX(created_at) newest FROM findings WHERE verdict IS NULL GROUP BY feature ORDER BY feature"):
        f = r["feature"]
        reviewed = st.one("SELECT MAX(created_at) FROM tasks WHERE role='reviewer' AND feature=?", (f,))
        if ("reviewer", f) in busy or f in testing or (reviewed and (testing or r["newest"] <= reviewed)):
            continue
        ready.append(f)
    return ready


def maybe_consolidate(st: Store, cfg: dict, quiet=False) -> bool:
    """Export the findings of every feature that is done and queue a reviewer for it."""
    if not cfg["run"]["auto_consolidate"] or not ready_for_review(st):
        return False
    outdir = os.path.join(st.home, "consolidate")
    try:
        existing = existing_issues(cfg) if shutil.which(os.environ.get("SWARM_GH", "gh")) else []
    except SystemExit:
        existing = []
        print("swarm: could not list existing issues for the reviewer; dedupe happens again at `file`", file=sys.stderr)
    with st.tx() as c:  # check, export and queue under one lock: several runners may arrive here together
        files = consolidate_export(st, cfg, outdir, existing, ready_for_review(st))
        for feature, path in files.items():
            add_task(st, "reviewer", feature, f"Consolidate and verify findings of {feature}",
                     spec=f"Findings: {path}\nExisting issues: {os.path.join(outdir, 'existing-issues.json')}", priority=50, c=c)
    if files and not quiet:
        print(f"swarm: review queued for {', '.join(files)}", file=sys.stderr)
    return bool(files)


def machine_block(cfg: dict) -> str | None:
    """Why the machine should not get another agent now (config run.max_load, run.min_free_gb)."""
    limit, free_min = cfg["run"]["max_load"], cfg["run"]["min_free_gb"]
    if limit == "auto":
        limit = 1.5 * (os.cpu_count() or 1)
    if limit and os.getloadavg()[0] > limit:
        return f"load {os.getloadavg()[0]:.1f} > {limit}"
    if free_min and os.path.exists("/proc/meminfo"):
        with open("/proc/meminfo", encoding="ascii") as f:
            free = next(int(x.split()[1]) for x in f if x.startswith("MemAvailable")) / 1e6
        if free < free_min:
            return f"{free:.1f} GB free < {free_min}"
    return None


def workers(st: Store, cfg: dict) -> int:
    """`swarm.py workers N` changes the number while the runner is busy; 0 pauses new starts."""
    return int(st.meta("workers", cfg["run"]["workers"]))


def cmd_workers(a, st: Store):
    if a.n is not None:
        if a.n < 0:
            die("workers must be 0 or more")
        st.set_meta("workers", a.n)
    out({"workers": workers(st, st.config())})


def cmd_run(a, st: Store):
    cfg = st.config()
    if a.workers:
        st.set_meta("workers", a.workers)
    last_start, paused = 0.0, None
    poll = a.poll if a.poll is not None else cfg["run"]["poll_seconds"]
    owner = owner_id()
    if not st.meta("run_started_at"):
        st.set_meta("run_started_at", now_ts())
    running: dict[str, Running] = {}
    stopping = None
    timeout_s = cfg["run"]["task_timeout_minutes"] * 60
    hb_s = cfg["run"]["heartbeat_seconds"]

    def log(msg):
        line = f"{iso()} {msg}"
        print(line, file=sys.stderr)
        with open(os.path.join(st.home, "runner.log"), "a", encoding="utf-8") as f:
            f.write(line + "\n")

    def on_signal(signum, _):
        nonlocal stopping
        stopping = "signal"
        for r in running.values():
            r.killed = r.killed or "interrupted"
            kill_group(r.proc, 5)

    signal.signal(signal.SIGTERM, on_signal)
    try:
        while True:
            for tid, r in list(running.items()):
                rc = r.proc.poll()
                if rc is None:
                    if now_ts() - r.started > timeout_s:
                        r.killed = "timeout"
                        kill_group(r.proc)
                        rc = r.proc.wait()
                    elif r.finished_at is not None:
                        # The agent marked its task done/failed itself and is still printing its final output
                        # (the usage line comes last): let it exit, stop it only after a grace period.
                        if now_ts() - r.finished_at > FINISH_GRACE_SECONDS:
                            log(f"{tid}: agent still running {FINISH_GRACE_SECONDS}s after finishing its task, stopping it")
                            kill_group(r.proc)
                            rc = r.proc.wait()
                    elif now_ts() - r.last_hb >= hb_s:
                        r.last_hb = now_ts()
                        if not heartbeat(st, cfg, tid, r.task["claim_token"]):
                            cur = st.task(tid)
                            if cur and cur["status"] in ("done", "failed"):
                                r.finished_at = now_ts()
                            else:
                                log(f"{tid}: claim lost, stopping its agent")
                                r.killed = "lost"
                                kill_group(r.proc)
                                rc = r.proc.wait()
                if rc is not None:
                    outcome = end_agent(st, cfg, r, rc)
                    log(f"end {tid} ({r.task['role']}) rc={rc} outcome={outcome} status={st.task(tid)['status']}")
                    if r.task["role"] == "reviewer":
                        early_report(st)
                    del running[tid]
            if stopping is None:
                maybe_consolidate(st, cfg)
            limited = cfg["run"]["max_load"] or cfg["run"]["min_free_gb"]
            # A stop or used-up budget must get through while the machine is busy or workers is 0.
            while stopping is None and (len(running) < workers(st, cfg) or gate(st, cfg)[0]):
                if limited and not gate(st, cfg)[0]:
                    why = machine_block(cfg)
                    if bool(why) != bool(paused):
                        log(f"machine busy, no new agents: {why}" if why else "machine has room again")
                    paused = why
                    if why or now_ts() - last_start < cfg["run"]["start_gap_seconds"]:
                        last_reason = "machine"
                        break
                res = claim(st, cfg, owner, roles=set(cfg["roles"]))
                if res["task"]:
                    t = res["task"]
                    r = start_agent(st, cfg, t, owner)
                    last_start = now_ts()
                    if r:
                        running[t["id"]] = r
                        log(f"start {t['id']} ({t['role']}, {t['model'] or role_cfg(cfg, agent_role(cfg, t)).get('model') or '-'})")
                    else:
                        log(f"could not start an agent for {t['id']}; see `swarm.py report`")
                    continue
                if res["reason"] in ("stop", "budget"):
                    stopping = res["reason"]
                    log(f"no new tasks: {res['detail']}; waiting for {len(running)} running agent(s)")
                elif res["reason"] == "backoff" and st.meta("logged_backoff") != res["detail"]:
                    st.set_meta("logged_backoff", res["detail"])
                    log(res["detail"])
                last_reason = res["reason"]
                break
            else:
                last_reason = "busy" if stopping is None else stopping
            if not running and (stopping or last_reason == "empty"):
                break
            if not running and last_reason == "waiting" and not st.one("SELECT COUNT(*) FROM tasks WHERE status='claimed'"):
                left = sorted({r["role"] for r in st.q("SELECT role FROM tasks WHERE status='pending'")})
                log(f"pending tasks need roles without a [roles.*] config: {', '.join(left)}")
                break
            time.sleep(poll)
    except KeyboardInterrupt:
        on_signal(signal.SIGINT, None)
        for tid, r in list(running.items()):
            end_agent(st, cfg, r, r.proc.wait())
        raise
    s = summary(st)
    log(f"runner exits ({stopping or 'queue empty'}): {s['tasks_line']}")
    if s["totals"]["failed"]:
        log(f"WARNING: {s['totals']['failed']} task(s) failed; see `swarm.py report`")
    return 0 if s["complete"] and not s["totals"]["failed"] else 1


# ---------------------------------------------------------------- commands

# What the design critics look at: `folio-page.mjs tour` arguments per task (prompts/critic.md).
CRITIC_TOURS = {
    "analysis pages": "Launch with `--scenario multi-currency`. `tour --routes nav:view`, plus the detail page of one security,"
                      " one account and one depot (ids from the API).",
    "management pages": "Launch without --scenario (sample file). `tour --routes nav:manage`, plus /data/accounts,"
                        " /data/transactions/new, /data/securities/new and the mask of one existing security, booking and file"
                        " (ids from the API).",
}


def cmd_init(a, st: Store):
    if a.config:
        cfg = load_config(a.config)
        dst = os.path.join(st.home, "swarm.config" + (".json" if a.config.endswith(".json") else ".toml"))
        if os.path.abspath(a.config) != dst:
            shutil.copy(a.config, dst)
        st.set_meta("config", dst)
    else:
        cfg = st.config()
    # Freeze the tooling for this run and keep calibration answers out of the agents' reach.
    shutil.copy(os.path.abspath(__file__), os.path.join(st.home, "swarm.py"))
    shutil.copytree(os.path.join(SKILL_DIR, "prompts"), os.path.join(st.home, "prompts"), dirs_exist_ok=True)
    st.set_meta("run_id", a.run_id or st.meta("run_id") or datetime.now().strftime("swarm-%Y%m%d-%H%M"))
    added = []
    changed: list[str] | None = None
    if a.since:
        # v3 delta mode: only features whose feature map page changed since the ref. The docs guard makes every
        # feature PR touch its page, so the page is a reliable marker; the changed files go into the spec.
        res = subprocess.run(["git", "-C", cfg["env"]["checkout"] or ".", "diff", "--name-only", f"{a.since}...HEAD"],
                             capture_output=True, text=True)
        if res.returncode != 0:
            die(f"git diff {a.since}...HEAD failed: {res.stderr.strip()}")
        changed = [x for x in res.stdout.splitlines() if x.strip()]
    if a.plan_features:
        fdir = a.plan_features
        for name in sorted(os.listdir(fdir)):
            if not name.endswith(".md") or name == "README.md":
                continue
            feature = name[:-3]
            if a.only and feature not in a.only.split(","):
                continue
            if changed is not None and not any(x.endswith(f"/features/{name}") for x in changed):
                continue
            if st.one("SELECT 1 FROM tasks WHERE role='planner' AND feature=?", (feature,)):
                continue
            spec = f"Feature map: {os.path.join(fdir, name)}" + (f"\nFocus: {a.focus}" if a.focus else "")
            if changed is not None:
                code = [x for x in changed if not x.endswith(".md")][:60]
                spec += (f"\nDelta run: test what changed since {a.since} and its direct neighbours, not the whole "
                         f"feature. Changed files:\n" + "\n".join(f"- {x}" for x in code))
            added.append(add_task(st, "planner", feature, f"Plan tests for {feature}", spec))
    if a.plan_features and "critic" not in cfg["roles"]:
        print("swarm: no [roles.critic] in the config, so nobody compares the pages side by side", file=sys.stderr)
    elif a.plan_features and not a.no_critic and not st.one("SELECT 1 FROM tasks WHERE role='critic'"):
        for name, spec in CRITIC_TOURS.items():
            added.append(add_task(st, "critic", "design", f"Design review: {name}", spec))
    if a.regression:
        # v3: one regression task for the whole run instead of a re-check sweep in every planner's plan
        # (v2 run 2: 5 planners planned overlapping sweeps, ~8 of 24 tester tasks, and filed the same bug twice).
        nums = [n.strip().lstrip("#") for n in a.regression.split(",") if n.strip()]
        # Agents have no GitHub access: the operator's gh fetches the issue texts once, here.
        path = os.path.join(st.home, "regression-issues.md")
        with open(path, "w", encoding="utf-8") as f:
            for n in nums:
                issue = json.loads(gh("issue", "view", n, "-R", cfg["github"]["repo"], "--json", "title,body"))
                f.write(f"# #{n} {issue['title']}\n\n{issue['body'].strip()}\n\n")
        added.append(add_task(st, "tester", "regression", "Regression replay of fixed issues",
                              f"Replay the exact `Repro` section of each issue in {path} against this checkout. "
                              "Deterministic first: API/curl and fixture repros before any browser step. One finding per "
                              "issue that still reproduces, with the issue number in the title. Issues: "
                              + ", ".join(f"#{n}" for n in nums), priority=20))
    out({"home": st.home, "run_id": st.meta("run_id"), "config": st.meta("config"), "planner_tasks": added,
         "checkout": cfg["env"]["checkout"] or None})


def read_text(text, file):
    if file:
        with open(file, encoding="utf-8") as f:
            return f.read()
    return text or ""


def cmd_add(a, st):
    out({"added": add_task(st, a.role, a.feature, a.title, read_text(a.spec, a.spec_file), a.priority, a.parent, a.model, a.id)})


def cmd_plan_import(a, st):
    with open(a.file, encoding="utf-8") as f:
        items = json.load(f)
    if isinstance(items, dict):
        items = items.get("tasks", [])
    errs = [f"tasks[{i}]: needs feature, title and spec" for i, t in enumerate(items)
            if not (t.get("feature") and t.get("title") and t.get("spec"))]
    errs += [f"tasks[{i}]: role {t.get('role')} unknown" for i, t in enumerate(items) if t.get("role", "tester") not in ROLES]
    planned = sum(not t.get("title", "").startswith(EXPLORE) for t in items)
    if os.environ.get("SWARM_ROLE") == "planner" and planned > 1:
        errs.append(f"{planned} of {len(items)} tasks are planned: at most one may be, the others are '{EXPLORE} ...'")
    if errs:
        out({"ok": False, "errors": errs})
        raise SystemExit(1)
    with st.tx() as c:
        ids = [add_task(st, t.get("role", "tester"), t["feature"], t["title"], t["spec"], t.get("priority", 50),
                        a.parent or os.environ.get("SWARM_TASK_ID"), t.get("model"), c=c) for t in items]
    out({"ok": True, "added": ids})


def token_arg(a):
    return a.token if a.token is not None else os.environ.get("SWARM_CLAIM")


def cmd_claim(a, st):
    out(claim(st, st.config(), a.owner or owner_id(), a.role))


def cmd_heartbeat(a, st):
    ok = heartbeat(st, st.config(), a.task, token_arg(a))
    out({"ok": ok})
    raise SystemExit(0 if ok else 3)


def cmd_release(a, st):
    out({a.task: release(st, st.config(), a.task, None if a.force else token_arg(a), a.outcome, a.note or "")})


def cmd_done(a, st, status):
    out({a.task: finish(st, a.task, token_arg(a), status, read_text(a.text, a.file))})


def cmd_finding_add(a, st):
    tid = a.task or os.environ.get("SWARM_TASK_ID")
    if not tid:
        die("--task is required (or SWARM_TASK_ID)")
    if a.json:
        with open(a.json, encoding="utf-8") as f:
            data = json.load(f)
        ids = [add_finding(st, tid, x) for x in (data if isinstance(data, list) else [data])]
    else:
        ids = [add_finding(st, tid, {
            "title": a.title, "severity": a.severity, "feature": a.feature, "layer": a.layer, "error_class": a.error_class,
            "actual": a.actual, "expected": a.expected, "steps": read_text(a.steps, a.steps_file),
            "evidence": a.evidence, "check_hint": a.check_hint})]
    out({"added": ids})


def cmd_findings(a, st):
    where, args = ["1=1"], []
    for col in ("task_id", "feature", "verdict"):
        v = getattr(a, col)
        if v:
            where.append(f"{col}=?")
            args.append(v)
    rows = findings(st, " AND ".join(where), args)
    if a.json:
        out(rows)
    else:
        for f in rows:
            print(f"F{f['id']:<4} {f['severity']:6} {f['feature']:28} {f['verdict'] or 'open':14} {f['title']}")


def cmd_consolidate_export(a, st):
    cfg = st.config()
    files = consolidate_export(st, cfg, a.out or os.path.join(st.home, "consolidate"),
                               load_existing(cfg, a.existing, required=False))
    out({"files": files})


def cmd_consolidate_import(a, st):
    res = consolidate_import(st, a.file, a.task or os.environ.get("SWARM_TASK_ID"))
    out(res)
    raise SystemExit(0 if res["ok"] else 1)


def cmd_status(a, st):
    cfg = st.config()
    s = summary(st)
    reason, detail = gate(st, cfg)
    s.update({"workers": workers(st, cfg), "machine": machine_block(cfg) or "ok", "run_id": st.meta("run_id"), "gate": reason or "go", "gate_detail": detail,
              "weighted_tokens": tokens_used(st, cfg),
              "limit_groups": {g: {"weighted_tokens": tokens_used(st, cfg, g),
                                   "blocked": group_block(st, cfg, g)[1] or None}
                               for g in sorted({limit_group(cfg, r) for r in cfg["roles"]})},
              "claimed": [{k: r[k] for k in ("id", "role", "owner", "agent_pid")} | {"heartbeat": iso(r["heartbeat_at"])}
                          for r in st.q("SELECT * FROM tasks WHERE status='claimed'")]})
    out(s)


def cmd_list(a, st):
    q, args = "SELECT * FROM tasks", []
    if a.status:
        q += " WHERE status=?"
        args.append(a.status)
    for r in st.q(q + " ORDER BY role='planner' DESC, role='tester' DESC, feature, id", args):
        print(f"{r['status']:8} {r['role']:8} {r['id']:40} a={r['attempts']} rl={r['rate_limit_hits']} {r['title']}")


def cmd_stop(a, st):
    if a.clear:
        with contextlib.suppress(FileNotFoundError):
            os.remove(st.stop_file)
        with st.tx() as c:
            c.execute("DELETE FROM meta WHERE key LIKE 'backoff_until:%'")
        out({"stop": False})
    else:
        open(st.stop_file, "w").close()
        out({"stop": True, "file": st.stop_file})


def cmd_doctor(a, st):
    cfg = st.config()
    problems, notes = [], []
    for role in CONFIG_ROLES:
        rc = cfg["roles"].get(role)
        if not rc:
            (notes if role in ("explorer", "critic", "fixer") else problems).append(f"no [roles.{role}] in config")
            continue
        exe = shlex.split(rc["command"])[0]
        if not shutil.which(exe):
            problems.append(f"roles.{role}: '{exe}' not on PATH")
    co = cfg["env"]["checkout"]
    if not co:
        problems.append("env.checkout is not set (a dedicated, built Folio checkout)")
    else:
        for p in ("backend/build/install/folio-backend/bin/folio-backend", "backend/build/install/folio-backend/bin/folio-fixtures",
                  "frontend/dist/index.html"):
            if not os.path.exists(os.path.join(co, p)):
                problems.append(f"checkout not built: {p} missing")
        if os.path.abspath(co) == os.path.abspath(os.path.join(SKILL_DIR, "../../..")):
            problems.append("env.checkout is the checkout this skill runs from; use a dedicated copy")
        if not os.path.isdir(os.path.join(co, "frontend/node_modules/playwright-core")):
            notes.append("playwright-core missing in the checkout (npm ci in frontend/): harness helpers will not run")
        sel = os.path.join(co, ".agents/skills/swarm-test/harness/selectors.mjs")
        if shutil.which("node") and os.path.exists(sel) and subprocess.run(["node", sel, "--check"], capture_output=True).returncode:
            notes.append(f"selector catalog is stale: node {sel}")
    leaked = [k for k in cfg["env"]["drop"] if os.environ.get(k)]
    if leaked:
        notes.append(f"dropped from agent env: {', '.join(leaked)}")
    chrome = os.environ.get("CHROME_BIN") or ("/opt/pw-browsers/chromium" if os.path.exists("/opt/pw-browsers/chromium") else None)
    if not chrome:
        notes.append("no CHROME_BIN and no /opt/pw-browsers/chromium: harness helpers need one")
    out({"ok": not problems, "problems": problems, "notes": notes})
    raise SystemExit(0 if not problems else 1)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--home", default=os.environ.get("SWARM_HOME") or "swarm-home",
                   help="swarm working dir (DB, runs/, STOP); default $SWARM_HOME or ./swarm-home")
    s = p.add_subparsers(dest="cmd", required=True)

    x = s.add_parser("init", help="create the swarm home, freeze tooling, optionally queue one planner per feature")
    x.add_argument("--config"); x.add_argument("--run-id")
    x.add_argument("--plan-features", metavar="DIR", help="features/*.md dir: one planner task per feature")
    x.add_argument("--only", help="comma-separated feature ids"); x.add_argument("--focus")
    x.add_argument("--since", metavar="REF", help="delta run: only features whose feature map page changed since REF")
    x.add_argument("--regression", metavar="N,N,...", help="one tester task that replays these fixed issues' repros")
    x.add_argument("--no-critic", action="store_true", help="leave out the design critics that come with --plan-features")
    x.set_defaults(f=cmd_init)

    x = s.add_parser("add", help="add one task")
    x.add_argument("--role", default="tester", choices=ROLES); x.add_argument("--feature", required=True)
    x.add_argument("--title", required=True); x.add_argument("--spec"); x.add_argument("--spec-file")
    x.add_argument("--priority", type=int, default=50); x.add_argument("--parent"); x.add_argument("--model"); x.add_argument("--id")
    x.set_defaults(f=cmd_add)

    x = s.add_parser("plan-import", help="add tasks from a JSON list [{feature,title,spec,priority?,role?,model?}]")
    x.add_argument("file"); x.add_argument("--parent"); x.set_defaults(f=cmd_plan_import)

    x = s.add_parser("claim", help="claim the next task (respects stop file, backoff, budget, phases)")
    x.add_argument("--owner"); x.add_argument("--role", choices=ROLES); x.set_defaults(f=cmd_claim)

    x = s.add_parser("heartbeat"); x.add_argument("task"); x.add_argument("--token"); x.set_defaults(f=cmd_heartbeat)
    x = s.add_parser("release", help="end an unfinished claim")
    x.add_argument("task"); x.add_argument("--token")
    x.add_argument("--outcome", default="error", choices=["error", "timeout", "no_result", "rate_limited", "interrupted"])
    x.add_argument("--note"); x.add_argument("--force", action="store_true", help="ignore the claim token")
    x.set_defaults(f=cmd_release)
    for name, status in (("done", "done"), ("fail", "failed")):
        x = s.add_parser(name, help=f"mark your claimed task {status}")
        x.add_argument("task"); x.add_argument("--token"); x.add_argument("--text"); x.add_argument("--file")
        x.set_defaults(f=lambda a, st, status=status: cmd_done(a, st, status))

    x = s.add_parser("finding-add", help="record a raw finding locally (never goes to GitHub directly)")
    x.add_argument("--task"); x.add_argument("--title"); x.add_argument("--severity", default="medium", choices=SEVERITIES)
    x.add_argument("--feature"); x.add_argument("--layer", help="api|ui|mcp|persistence|log|a11y|i18n|perf")
    x.add_argument("--error-class", help="e.g. http-5xx, wrong-number, console-error, layout, i18n-missing")
    x.add_argument("--actual"); x.add_argument("--expected"); x.add_argument("--steps"); x.add_argument("--steps-file")
    x.add_argument("--evidence", nargs="*"); x.add_argument("--check-hint", help="deterministic check that could catch it")
    x.add_argument("--json", help="file with one finding object or a list")
    x.set_defaults(f=cmd_finding_add)

    x = s.add_parser("findings", help="list raw findings")
    x.add_argument("--task", dest="task_id"); x.add_argument("--feature"); x.add_argument("--verdict")
    x.add_argument("--json", action="store_true"); x.set_defaults(f=cmd_findings)

    x = s.add_parser("consolidate-export", help="write findings per feature + existing agent-found issues for reviewers")
    x.add_argument("--out"); x.add_argument("--existing", help="JSON list instead of asking GitHub")
    x.set_defaults(f=cmd_consolidate_export)
    x = s.add_parser("consolidate-import", help="import a reviewer's clusters JSON (validated)")
    x.add_argument("file"); x.add_argument("--task"); x.set_defaults(f=cmd_consolidate_import)

    x = s.add_parser("file", help="file verified root causes + the run report (dry run unless --execute)")
    x.add_argument("--execute", action="store_true"); x.add_argument("--existing", help="JSON list (dry run/testing)")
    x.add_argument("--max-new", type=int)
    x.add_argument("--unchecked", action="store_true", help="file high and medium causes of an old run without `on-main`")
    x.set_defaults(f=cmd_file)
    x = s.add_parser("on-main", help="record that root causes were repeated on the newest main (fixed ones are not filed)")
    x.add_argument("keys", nargs="+", metavar="key"); x.add_argument("state", choices=["open", "fixed"])
    x.add_argument("--ref", help="commit tested or PR that fixed it"); x.set_defaults(f=cmd_on_main)
    x = s.add_parser("early", help="write EARLY.md now (the runner does it after every review)")
    x.set_defaults(f=lambda a, st: out({"report": early_report(st)}))

    x = s.add_parser("run", help="keep N agents busy until the queue is empty, stopped or out of budget")
    x.add_argument("--workers", type=int); x.add_argument("--poll", type=float); x.set_defaults(f=cmd_run)
    x = s.add_parser("workers", help="show or change the number of parallel agents, also during a run (0 = pause)")
    x.add_argument("n", type=int, nargs="?"); x.set_defaults(f=cmd_workers)

    x = s.add_parser("report", help="run summary, failed tasks, usage, retro table")
    x.add_argument("--full", action="store_true"); x.set_defaults(f=cmd_report)
    x = s.add_parser("status"); x.set_defaults(f=cmd_status)
    x = s.add_parser("list"); x.add_argument("--status"); x.set_defaults(f=cmd_list)
    x = s.add_parser("stop", help="create the stop file (no new claims); --clear removes it and any backoff")
    x.add_argument("--clear", action="store_true"); x.set_defaults(f=cmd_stop)
    x = s.add_parser("doctor", help="check config, agent CLIs and the test checkout"); x.set_defaults(f=cmd_doctor)

    a = p.parse_args(argv)
    st = Store(a.home)
    try:
        return a.f(a, st) or 0
    finally:
        st.c.close()


if __name__ == "__main__":
    sys.exit(main())
