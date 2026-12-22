---
name: swarm-test
description: "Run a model- and vendor-neutral agent test swarm against a disposable Folio: planners write tasks per feature, a strong model explores and a cheap one runs the planned checks, both record findings locally, reviewers dedupe and reproduce them, and design critics compare pages side by side, high and medium findings are reported while the run goes on, and only verified root causes become GitHub issues (plus one run-report issue). Includes budget/rate-limit/load control, metrics per run, a calibration kit with planted bugs, and page helpers (digest, wait-for, tour, contact sheet, selector catalog). Use for overnight exploratory QA runs or to calibrate a new model/provider."
disable-model-invocation: true
---

# Swarm test (v5)

A swarm is a queue of agent tasks in SQLite (`swarm.py`, Python 3.11+ stdlib only) and a runner that keeps N agent
CLIs busy. The critics start first. Every feature goes through its phases on its own: its testers start as soon as its plan
is imported, its reviewer as soon as its testers and the critics are finished (before more testers of other features):

```text
critic ─┐
plan (planner) → test (explorer, tester) → review (reviewer) → EARLY.md → fix while it runs (operator)
                                                             → check on main → file → retro and metrics (operator)
```

| Role | Default model alias | Does |
|---|---|---|
| planner | `opus` | reads one feature map page + code, writes 3 or 4 task specs, at most one of them planned, the others exploratory (`plan-import`) |
| tester | a cheap model on a limit of its own (example config: DeepSeek V4.1 Flash via OpenCode; `haiku` on Claude Code) | runs the one planned spec of a feature, records raw findings in the local DB (`finding-add`); never GitHub |
| explorer | `opus` | runs the `Explore: ...` tasks, nearly all of a run. Without this config section the tester model gets them |
| critic | `opus` | always, two tasks (`init --no-critic` leaves them out): photographs neighbouring pages in three widths, judges looks and consistency, records findings |
| reviewer | `opus` | per feature: groups findings by root cause, rejects trifles, reproduces each deterministically, names the check that would have caught it (`consolidate-import`) |
| fixer | `opus` | optional, queued by hand: fixes one verified issue, check first |

Files: `swarm.py` (queue, runner, findings, filing, report), `metrics.py` (numbers of a run), `prompts/` (`RULES.md` +
one template per role), `swarm.config.example.toml`, `container/` (isolated testers), `harness/` (page helpers, selector
catalog), `calibration/` (planted bugs, tasks, scorer, `runs.md`: every run in numbers and what changed after it),
`tests/` (unit tests + a fake agent). `./verify swarm` runs the tests (~15 s).

## 1. Prepare the environment (safety lives here)

Safety comes from where the agents run, not from CLI permission flags:

- **Dedicated checkout** that only the swarm uses (a `git worktree`, a clone, or a `calibration/make-checkout.sh`
  export), built once: `cd backend && ./gradlew installDist`, `cd frontend && npm ci && npm run build`. Never your
  developer checkout (`doctor` refuses the checkout the skill runs from). Refresh the selector catalog there:
  `node .agents/skills/swarm-test/harness/selectors.mjs`.
- **Fixture data only**: agents launch Folio with `control-folio launch [--scenario <preset>]`; every agent gets
  a short `TMPDIR` of its own (`/tmp/sw-*`; Chrome refuses long socket paths), so instances, data dirs and Chrome
  profiles are throwaway; the runner stops leftovers and deletes the folder after each task.
- **Never the live instance**: run the swarm on a machine (or container/VM user) that cannot reach the live
  deployment, its ports or its data directory. Use a network allowlist where you can (package mirrors and the
  model API only; Folio needs no network with fixtures).
- **No credentials**: the runner drops `GH_TOKEN`/`GITHUB_TOKEN` (config `env.drop`) from every agent; agents need
  only their own model API login. Only `swarm.py file --execute`, run by you, talks to GitHub.
- Chromium: `CHROME_BIN` or `/opt/pw-browsers/chromium`; never `playwright install`.

### Testers in containers (when the machine also runs something they must not reach)

`container/` runs every tester in a container of its own while the runner, planners and reviewers stay on the host.
A separate bridge network alone is **not** enough: from there the host's published ports, a reverse proxy, the LAN
and a VPN still answer. So `run-tester.sh` first starts a holder container that sets firewall rules (only the public
web on 80/443; private, CGNAT and link-local ranges rejected), and the tester joins that network namespace without
any capability. It does not start the tester when the firewall is not up.

```bash
docker build -t folio-swarm-tester .agents/skills/swarm-test/container
docker network create folio-swarm
# swarm config:
#   [roles.tester]
#   limit_group = "opencode"        # otherwise the group is named after the script
#   command = "<path>/run-tester.sh opencode run --standalone --archived --auto --format json -m {model}"
export SWARM_AGENT_BIN=$(command -v opencode)     # a self-contained CLI binary, mounted read-only
export SWARM_AGENT_HOME=<folder>                  # laid out like $HOME, holding ONLY this CLI's login and config
export SWARM_DENY=<public IP of your own network> # the router may lead it back to this host
/usr/bin/python3 $SK/swarm.py --home <home> run   # the image has the same path; agents call this interpreter
```

The tester runs as your user id and sees the swarm home (writable: queue database and its own work dir), the checkout
(read-only) and the login copy; no Docker socket, no home directory, no other environment variables. Limits:
`SWARM_CPUS` (1.5), `SWARM_MEMORY` (2500m), 512 processes. Stopping or timing out a task removes its containers.

Prove the isolation before the first run with a target of your own: start a throwaway web server on a free port of the host
and one in another container, check them under the loopback, bridge, LAN and VPN address from a plain container on
`folio-swarm` (some will answer), then through `run-tester.sh` (none may). Never probe other ports of the host for this,
not even to show that they are blocked: something real may answer. Then run one tester task as a smoke test. Planners,
reviewers, critics and explorers started by a plain host command are not isolated: they run with the operator's rights and only the prompt keeps them off other instances.

## 2. Configure roles

Copy `swarm.config.example.toml`. Each role maps to a command template and a model **alias**
(`{model}`, `{prompt_file}`, `{workdir}` placeholders; without `{prompt_file}` the prompt goes to stdin):

```toml
[roles.tester]
model = "haiku"
command = "claude -p --model {model} --output-format stream-json --verbose --permission-mode bypassPermissions"
```

Other CLIs work the same way: OpenCode (`opencode run --standalone --archived --auto --format json -m {model}`, prompt on stdin, tokens summed per step) is verified; the other commented examples are not (adjust their flags). Any new
provider/model **must pass calibration (section 6) before a real run.** Token usage is read from the last JSON
line with a `usage` object on the agent's stdout; CLIs without one count as 0 (use the wall-clock budget).

## 3. Run

```bash
SK=.agents/skills/swarm-test
S="python3 $SK/swarm.py --home ~/swarm/run-1"
$S init --config my.toml --plan-features <checkout>/.agents/skills/verify-folio/features [--only holdings-and-instrument-detail,trades] [--focus "..."]
$S doctor                     # config, agent CLIs on PATH, checkout built, playwright-core, selector catalog
setsid nohup $S run > ~/swarm/run-1/runner.out 2>&1 &
$S status                     # gate (go/stop/backoff/budget), workers, machine load, totals, running claims
$S workers 6                  # change the number of agents while it runs; 0 pauses, running agents finish
$S stop / $S stop --clear     # stop file: no new claims, running agents finish
```

**Machine load**: `[run] max_load` and `min_free_gb` hold back new tasks (never running ones) while the 1-minute load is
above or the free memory below the limit; `start_gap_seconds` spaces the starts so each shows up in the load first. Start
with one worker per 4 CPU threads, `max_load = "auto"` (1.5 per thread) and `min_free_gb = 4`; when others use the machine
too, go down with `workers` instead of raising the limit. Run b averaged 3.3 agents on 16 shared threads at that limit.

**While it runs**: after every review the runner rewrites `<home>/EARLY.md`, the verified high and medium root causes with
cause, repro and pictures, on top the high findings nobody has reviewed yet (repeat those by hand). Read it at least every
30 minutes and hand the entries over for fixing at once. `$S early` writes it on demand.

**Delta run**: `init ... --since <git ref>` queues planners only for features whose feature map page changed
since the ref (the docs guard makes every feature PR touch its page) and puts the changed files into their specs.
**Regression**: `init ... --regression 471,474,479` fetches those issues with your `gh` once and queues one
tester task that replays their repros; planners no longer plan their own re-check sweeps.

`init` copies `swarm.py` and `prompts/` into the home (frozen for the run; the calibration answers stay out of
reach). Instead of planners you can `plan-import tasks.json` or `add` tasks directly.

**Budget and rate limits** (`[budget]`, `[rate_limit]`): before every claim the runner checks the stop file, the
wall-clock budget, the weighted token budget (cache reads weighted 0.1 by default) and the task budget; when one is
used up no new task starts and running agents finish. Usage limits are tracked per **limit group**: by default
the CLI program of a role's command (`claude`, `opencode`, ...), so roles on different subscriptions never block
each other; `limit_group` in a role overrides it. An agent that exits non-zero with a rate-limit message (stderr
tail / last output lines) is released **without counting an attempt** and only its group pauses: until the reset
time the CLI printed (epoch, ISO time, "retry after N", "resets 5pm (Area/City)", "resets Jan 18, 9am") plus
`reset_margin_seconds`, else for an escalating backoff (300 s, 900 s, 1800 s, 3600 s). Then the group resumes on
its own, so a 5-hour or weekly window is used to the end. Provider quotas cannot be read ahead by the runner; to
keep part of a subscription free, give the group its own cap (`[budget.groups.<group>] max_tokens`), or, where you
already have a monitor of the provider's usage figure, a usage gate: `usage_command` (any shell command that prints
the used percent, e.g. reading a local cache or dashboard sensor; never let it poll a rate-limited provider endpoint
itself) with `max_usage_percent` stops new tasks of that group at the limit. The value is cached
`usage_cache_seconds` (default 120); no number counts as a stop. `status` shows tokens and pauses per group. Crashes, timeouts and runs without a result count an attempt;
after `max_attempts` the task is **failed**, which the runner exit code (1) and `report` show separately from done.

**Leases**: a claim carries a token, the runner heartbeats it, and every write (`heartbeat`, `done`, `fail`,
`release`) must present it. An expired lease is taken over only when the owning runner and its agent process are
provably gone (same host: PID checks; other host: one extra lease period). A runner whose claim was taken over
stops its agent. So a living worker is never run twice.

## 4. Test (what testers do)

The tester prompt enforces "deterministic first": API calls (`control-folio api`, curl), fixtures presets,
`e2e-smoke.mjs --url --only <route>`, then the page helpers, screenshots only for visual claims:

```bash
PAGE="node .agents/skills/swarm-test/harness/folio-page.mjs"
$PAGE digest --state $STATE --path /holdings --viewport 375x812   # headings, numbers by row, fields, alerts, raw i18n keys, overflow, console errors
$PAGE wait-for --state $STATE --role button --name "Save"           # robust wait; on timeout prints what is on the page
$PAGE contact-sheet --out sheet.png shots/*.png                     # one image for the reviewer
$PAGE tour --state $STATE --out tour --routes nav:manage            # those pages in 3 widths + sheets to compare them (critic)
```

With `--state`, digest/wait-for attach to the `control-folio browser` Chrome (CDP) and see its current page.
`harness/selectors.json` lists accessible names (EN + DE) per source file, generated from `frontend/src`.
Exploratory tasks (title `Explore: ...`) name a user and a goal instead of cases and get `prompts/explore.md` on top.
Testers write a judgement per opened picture into `looks.md`; what looks odd is recorded, not listed as a "weak spot".
Every finding carries a `--check-hint`: which deterministic check could have caught it.

## 5. Consolidate, file, retro

As soon as a feature's testers and all critics are finished the runner exports its findings
(`<home>/consolidate/findings-<feature>.json`) plus every open and closed `agent-found` issue (paginated, with
the root-cause key of earlier runs) and queues a reviewer task. What testers of
other features add later gets one more review at the end. Reviewers write `clusters.json`
(key `feature/slug`, `kind`, verdict `verified | not-reproduced | rejected`, `repro_kind` + exact `repro`, `caught_by`,
optional `existing_issue`); `consolidate-import` rejects it unless every finding of the feature is in exactly one
cluster or rejected and every verified cluster has a repro and a `caught_by`. A cluster that looks like one of another
feature's is refused too: the reviewer uses that key, or says `distinct_from` if the cause differs.

**Check on the newest main before you report.** Others fix things while a run goes on: 32 of the 80 high and medium causes of
run b were fixed before it was over. Build a second checkout of the newest main, repeat the repros of the high and medium
ones there and record the answer; fixed ones are not filed. Three hours after the start `file --execute` refuses high and
medium causes without it. Report low ones with the commit they were tested on.

```bash
$S on-main <key>... open --ref <commit>      # still there
$S on-main <key>... fixed --ref "#123"
```

```bash
$S file                       # dry run (default): prints every issue/comment it would send, writes filing/plan-dry-run.md
$S file --execute             # needs gh auth; at most github.max_new_issues new issues
$S report [--full]            # done vs FAILED, usage per role, findings, retro table "which check would have caught it"
```

Filing creates **one issue per verified root cause** (label `agent-found` + `severity:*`, plus `zu klären` when the
reviewer sets `"needs_decision": true` for a product, UX, PP-compatibility, or breaking-API choice so fixers wait
for a human decision; body with deterministic
repro, "Which check would have caught this?", raw finding ids, a hidden `swarm-key` marker) and **one run-report
issue** with the full raw findings table (split into comments past GitHub's size limit). A root cause that
matches an existing issue (same key, the reviewer's `existing_issue`, or a very similar title) gets a one-line
"seen again in run X" comment instead, once per run (checked against the issue's comments), flagged as a possible
regression when that issue is closed. An issue **closed as "not planned"** marks deliberate behaviour (e.g. "works
like PP"): reviewers reject findings with its root cause, and the filer skips a cluster that still matches it
(`SKIP` in the dry run) instead of commenting. So close a finding you decide to keep as is with
`gh issue close N --reason "not planned"` and note it on the feature's map page. Text is scrubbed of local paths; anything that looks like a credential
stops the filing. Re-running `file --execute` never files twice.

**Retro**: take the `caught_by` table from `report` and push each class of bug to the highest deterministic level
(AGENTS.md section 6): a type or architecture rule, a lint/convention rule, a unit/golden/API test, the e2e smoke.
A bug class that a check now catches should not need the swarm again.

**Metrics**: after every run, spot-check 60 random screenshots yourself *before* reading the findings or `EARLY.md` (or have
someone do it who has not read them), run `metrics.py`,
add the row and what you change next to `calibration/runs.md` (definitions are there). Change a prompt only where the
numbers or a transcript show the cause.

## 6. Calibrate a provider or model (before any real run)

```bash
$SK/calibration/make-checkout.sh /tmp/folio-cal --build          # git-archive export + all planted bugs, no .git, no answers
python3 $SK/swarm.py --home /tmp/cal-home init --config cal.toml --run-id cal-<model>   # env.checkout = /tmp/folio-cal
python3 $SK/swarm.py --home /tmp/cal-home plan-import $SK/calibration/tasks.json
python3 $SK/swarm.py --home /tmp/cal-home run
python3 $SK/calibration/score.py --db /tmp/cal-home/swarm.db [--baseline <unseeded run>/swarm.db] [--labels labels.json]
```

`calibration/seeds.json` holds 50 small, realistic bugs across features and layers (report arithmetic and
boundaries, sort and filter logic, write-API validation, query parameters, formatting, i18n labels, page wiring);
`tasks.json` has 17 tester tasks that cover every seed's feature without naming the bug; each seed says what it is, which text it
replaces (`edits`) and which regexes a matching finding must hit. The scorer prints recall (seeds found), a precision lower bound (findings on seeds vs.
false or unlabeled ones; `--baseline` from the same tasks on an unseeded checkout marks pre-existing real bugs) and
duplicates per seed. With 50 seeds the regexes are a first pass only: several seeds share words, so for a model comparison check every
seed match by hand, label the rest (`--labels`, real/false) and count seeds per verified cluster too. Compare models on the same seeds; keep a tester model only if its recall and precision are
acceptable for the cost. When `./verify swarm` says a
seed's `old` text no longer occurs exactly once, update that text.

## 7. Pipeline test without an LLM

`tests/fake_agent.py` plays planner, tester (rate-limited once per task) and reviewer with canned output; point
every role's `command` at it to rehearse a run end to end (the unit tests do exactly that).
