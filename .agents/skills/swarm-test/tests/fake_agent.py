#!/usr/bin/env python3
"""Stand-in for an agent CLI (no LLM, no cost): plays the planner, tester and reviewer roles with canned output
so the whole pipeline can be exercised. Reads the prompt on stdin like `claude -p`.

FAKE_RATE_LIMIT_ONCE=1  the first tester attempt of each task prints a rate-limit error and exits 1.
FAKE_CRASH=<task id>    that task always exits 2 (a real failure; ends as `failed`).
FAKE_LINGER=<seconds>   planner/reviewer wait this long after `done` before printing usage (like a CLI finishing up).
"""
import json, os, re, shlex, subprocess, sys, time

sys.stdin.read()  # the prompt
swarm = shlex.split(os.environ["SWARM"])
tid, role, wd, home = (os.environ[k] for k in ("SWARM_TASK_ID", "SWARM_ROLE", "SWARM_WORKDIR", "SWARM_HOME"))


def sw(*args):
    return json.loads(subprocess.run(swarm + list(args), check=True, capture_output=True, text=True).stdout or "null")


def usage(n):
    print(json.dumps({"type": "result", "usage": {"input_tokens": n, "output_tokens": n // 10,
                                                  "cache_read_input_tokens": n * 10, "cache_creation_input_tokens": 0}}))


if os.environ.get("FAKE_CRASH") == tid:
    print("Segmentation fault (simulated)", file=sys.stderr)
    sys.exit(2)

if role == "planner":
    feature = os.environ["SWARM_FEATURE"]
    tasks = [{"feature": feature, "title": ("Explore: " if i == 2 else "") + f"Case group {i}", "spec": f"1. check thing {i}", "priority": 10 * i}
             for i in (1, 2)]
    with open(os.path.join(wd, "tasks.json"), "w") as f:
        json.dump(tasks, f)
    sw("plan-import", os.path.join(wd, "tasks.json"))
    sw("done", tid, "--text", "2 tasks")
    time.sleep(float(os.environ.get("FAKE_LINGER", 0)))
    usage(2000)
elif role in ("tester", "critic"):
    marker = os.path.join(home, f"fake-rl-{tid}")
    if os.environ.get("FAKE_RATE_LIMIT_ONCE") and not os.path.exists(marker):
        open(marker, "w").close()
        print("API Error: 429 rate limit exceeded, usage limit reached", file=sys.stderr)
        sys.exit(1)
    shot = os.path.join(wd, "shot.png")
    open(shot, "wb").close()
    sw("finding-add", "--title", "Total row shows 0,00 EUR after reload", "--severity", "high", "--layer", "ui",
       "--error-class", "wrong-number", "--actual", "0,00 EUR", "--expected", "the API total",
       "--steps", "1. launch --scenario edge-basic 2. reload", "--evidence", shot,
       "--check-hint", "API vs UI golden check")
    with open(os.path.join(wd, "result.md"), "w") as f:
        f.write("case 1: FINDING\n")  # no `done` call: the runner finishes it from result.md
    usage(10000)
elif role == "reviewer":
    feature = os.environ["SWARM_FEATURE"]
    items = sw("findings", "--feature", feature, "--json")
    clusters = {"feature": feature, "clusters": [{
        "key": f"{feature}/total-zero-after-reload", "title": "Total shows zero after reload", "severity": "high", "kind": "wrong-figure",
        "verdict": "verified", "root_cause": "cache key misses the file revision", "repro_kind": "api",
        "repro": "control-folio launch --scenario edge-basic\ncurl $BASE/api/v1/files/<id>/overview",
        "caught_by": "[api-roundtrip] API golden test on the overview total", "finding_ids": [f["id"] for f in items],
        # every feature gets the same canned finding; a real reviewer would join the other one's key
        "distinct_from": sorted({f"{f['feature']}/total-zero-after-reload" for f in sw("findings", "--json")})}]}
    with open(os.path.join(wd, "clusters.json"), "w") as f:
        json.dump(clusters, f)
    sw("consolidate-import", os.path.join(wd, "clusters.json"))
    sw("done", tid, "--text", "1/1 verified")
    time.sleep(float(os.environ.get("FAKE_LINGER", 0)))
    usage(5000)
