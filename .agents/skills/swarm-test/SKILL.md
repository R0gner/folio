---
name: swarm-test
description: "Run a model- and vendor-neutral agent test swarm against a disposable Folio: planners design test matrices per feature, cheap testers run them (deterministic layers first) and record findings locally, reviewers dedupe and reproduce them, and only verified root causes become GitHub issues (plus one run-report issue). Includes budget/rate-limit control, a calibration kit with planted bugs, and page helpers (digest, wait-for, contact sheet, selector catalog). Use for overnight exploratory QA runs or to calibrate a new model/provider."
disable-model-invocation: true
---

# Swarm test (v3)

A swarm is a queue of agent tasks in SQLite (`swarm.py`, Python 3.11+ stdlib only) and a runner that keeps N agent
CLIs busy. Phases run in order per feature: a feature's testers start as soon as that feature's plan is imported;
reviewers start when every planner and tester is finished:

```text
plan (planner) → test (tester) → consolidate (reviewer) → file (operator) → retro (operator)
```

| Role | Default model alias | Does |
|---|---|---|
| planner | `opus` | reads one feature map page + code, writes 3-6 tester task specs (`plan-import`) |
| tester | a cheap, fast model (example config: DeepSeek V4.1 Flash via OpenCode; `haiku` on Claude Code) | runs one spec, records raw findings in the local DB (`finding-add`); never GitHub |
| reviewer | `sonnet` | per feature: groups findings by root cause, reproduces each deterministically, names the check that would have caught it (`consolidate-import`) |
| fixer | `opus` | optional, queued by hand: fixes one verified issue, check first |

Files: `swarm.py` (queue, runner, findings, filing, report), `prompts/` (`RULES.md` + one template per role),
`swarm.config.example.toml`, `container/` (isolated testers), `harness/` (page helpers, selector catalog), `calibration/` (planted bugs, tasks,
scorer), `tests/` (unit tests + a fake agent). `./verify swarm` runs the tests (~1 s).

## 1. Prepare the environment (safety lives here)

Safety comes from where the agents run, not from CLI permission flags:

- **Dedicated checkout** that only the swarm uses (a `git worktree`, a clone, or a `calibration/make-checkout.sh`
  export), built once: `cd backend && ./gradlew installDist`, `cd frontend && npm ci && npm run build`. Never your
  developer checkout (`doctor` refuses the checkout the skill runs from). Refresh the selector catalog there:
  `node .agents/skills/swarm-test/harness/selectors.mjs`.
- **Fixture data only**: agents launch Folio with `control-folio launch [--scenario <preset>]`; every agent gets
  `TMPDIR` inside its own work dir, so instances, data dirs and Chrome profiles are throwaway and the runner stops
  leftovers after each task.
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

Prove the isolation before the first run: note some addresses that answer on the host (loopback, the bridge gateway,
the LAN and VPN address, another container, the live instance), check them from a plain container on `folio-swarm`
(many will answer), then through `run-tester.sh` (none may). Then run one tester task as a smoke test. Planners and
reviewers are not isolated: they run with the operator's rights and only the prompt keeps them off other instances.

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
$S status                     # gate (go/stop/backoff/budget), totals, running claims
$S stop / $S stop --clear     # stop file: no new claims, running agents finish
```

**Delta run** (v3): `init ... --since <git ref>` queues planners only for features whose feature map page changed
since the ref (the docs guard makes every feature PR touch its page) and puts the changed files into their specs.
**Regression** (v3): `init ... --regression 471,474,479` fetches those issues with your `gh` once and queues one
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
```

With `--state`, digest/wait-for attach to the `control-folio browser` Chrome (CDP) and see its current page.
`harness/selectors.json` lists accessible names (EN + DE) per source file, generated from `frontend/src`.
Every finding carries a `--check-hint`: which deterministic check could have caught it.

## 5. Consolidate, file, retro

When all planner/tester tasks are finished the runner exports findings per feature
(`<home>/consolidate/findings-<feature>.json`) plus every open and closed `agent-found` issue (paginated, with
the root-cause key of earlier runs) and queues one reviewer task per feature. Reviewers write `clusters.json`
(key `feature/slug`, verdict `verified | not-reproduced | rejected`, `repro_kind` + exact `repro`, `caught_by`,
optional `existing_issue`); `consolidate-import` rejects it unless every finding of the feature is in exactly one
cluster or rejected and every verified cluster has a repro and a `caught_by`.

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

## 6. Calibrate a provider or model (before any real run)

```bash
$SK/calibration/make-checkout.sh /tmp/folio-cal --build          # git-archive export + all planted bugs, no .git, no answers
python3 $SK/swarm.py --home /tmp/cal-home init --config cal.toml --run-id cal-<model>   # env.checkout = /tmp/folio-cal
python3 $SK/swarm.py --home /tmp/cal-home plan-import $SK/calibration/tasks.json
python3 $SK/swarm.py --home /tmp/cal-home run
python3 $SK/calibration/score.py --db /tmp/cal-home/swarm.db [--baseline <unseeded run>/swarm.db] [--labels labels.json]
```

`calibration/seeds/*.patch` are 50 small, realistic bugs across features and layers (report arithmetic and
boundaries, sort and filter logic, write-API validation, query parameters, formatting, i18n labels, page wiring);
`tasks.json` has 17 tester tasks that cover every seed's feature without naming the bug; `seeds.json` says what each is and which regexes a
matching finding must hit. The scorer prints recall (seeds found), a precision lower bound (findings on seeds vs.
false or unlabeled ones; `--baseline` from the same tasks on an unseeded checkout marks pre-existing real bugs) and
duplicates per seed. With 50 seeds the regexes are a first pass only: several seeds share words, so for a model comparison check every
seed match by hand, label the rest (`--labels`, real/false) and count seeds per verified cluster too. Compare models on the same seeds; keep a tester model only if its recall and precision are
acceptable for the cost. When the code moves and a seed no longer applies (`./verify swarm` checks this),
regenerate it: make the edit in a clean tree, `git diff > seeds/NN-name.patch`, revert.

## 7. Pipeline test without an LLM

`tests/fake_agent.py` plays planner, tester (rate-limited once per task) and reviewer with canned output; point
every role's `command` at it to rehearse a run end to end (the unit tests do exactly that).

## What v3.2 adds over v3

- **Visual, Design-System & UX QA focus**: prompts (`RULES.md`, `planner.md`, `tester.md`, `reviewer.md`) now
  explicitly audit what deterministic CI checks cannot judge — layout craft, spacing, alignment, mid-word title
  wrapping, Desktop + Mobile screenshots, `docs/design-system.md` button roles, analysis `⋯` vs. visible
  maintenance-mask actions, canonical overlays (`ConfirmDialog`, `ColorPicker`, `EditableTitle`), and logical
  Back/Save flows.
- **Antigravity (`agy`) CLI support**: `parse_usage` reads nested `result.usage` (`thinking_tokens`,
  `cache_read_tokens`), `parse_reset` parses relative `Resets in XhYmZs` / `Resets in XmYs` quota windows, and
  `is_rate_limited` recognizes JSON `ERROR` result events.

## What v3 fixes from v2

v2 (two runs on 2026-12-14: 121 raw findings, 79 verified root causes, 60 issues, 0 failed tasks) left three gaps:
a Claude planner that hit the 5-hour limit after importing its plan held all 24 OpenCode testers for 2 h 20 min
(global phase barrier); ~9 issues were the same root cause found under two features (per-feature reviewers);
and nearly every `caught_by` named "an e2e test for this case", so fixes covered symptoms and 6 came back.
v3: per-feature pipeline, a planner with an imported plan is done whatever its CLI does next (its provider still
pauses), same-run twins (title or root-cause words, or two shared code identifiers) become a comment on the first
issue, `caught_by` starts with a check class from `CHECK_CLASSES` (the report counts classes), one regression task
per run, delta runs.

## What v2 fixes from v1

v1 (one overnight run: 85 tasks, 375 issues filed directly, ~6 % false positives, 42 duplicates, 931M tokens,
180 locator timeouts, usage window exhausted) had: rate-limit exits counted as attempts (two = failed forever);
failed tasks counted as finished; a 100-minute stale-claim requeue that could double-run a living worker;
`--comment-on` reposting full bodies; dedupe against only the latest 500 issues with a bypass flag. v2: attempts
count only real failures, `failed` is its own outcome, leases need a dead owner, comments are one line and
idempotent, dedupe sees every `agent-found` issue and a root-cause key, and nothing reaches GitHub unverified.
