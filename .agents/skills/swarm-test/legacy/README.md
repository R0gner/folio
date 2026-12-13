# Swarm test tooling v1 (legacy)

v1 swarm tooling as used 2026-12-13, imported for the v2 rewrite; not wired up.

Files: `swarm.py` (SQLite task queue + issue filing), `runner.sh` (keeps N workers busy),
`worker.sh` (claims one task, runs a headless agent), `RULES.md` and the
`PLAN_` / `TEST_` / `REVIEW_PROMPT.md` templates.

Machine-specific paths were replaced with placeholders before import:
`$SWARM_HOME` (swarm working dir holding these files, `tasks.db`, `runs/`, and a
built checkout in `src/`), `$FOLIO_SRC` (developer checkouts, read-only for agents),
`$LIVE_DEPLOY_DIR` (live deployment, off-limits). The prompt templates still contain
`$SWARM_HOME` literally; v1 had absolute paths there.

Known v1 bugs to fix in v2: a rate-limit exit counts as an attempt, `failed` tasks
count as finished, `--comment-on` reposts the full issue body, duplicate search only
sees the latest 500 issues.
