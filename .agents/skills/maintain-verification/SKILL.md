---
name: maintain-verification
description: "Periodic gardening pass (full, or nightly partial via a scheduled Claude Code task) that keeps Folio's verification skill and feature map honest: parallel source audits per feature, one live session driving every feature, and at most one PR of proven doc/harness corrections."
disable-model-invocation: true
---

# Maintain Folio's Verification Skill & Feature Map

A feature map rots the moment the app changes. This skill is the upkeep loop for `.agents/skills/verify-folio/` (adapted from `pstack/skills/maintain-verification-skill`). The unit of rigor is the **feature**: audit every mapped feature against current source code and exercise every feature live.

## Outcomes

Pick exactly one and state it clearly:

- **clean** — every feature received source and live coverage; no drift found. No branch, no PR.
- **changed** — one PR ships proven doc, harness, or feature-map corrections.
- **blocked** — coverage could not finish or a proven fix could not ship safely. State the exact blocker.

## Edit Scope

Only edit files inside `.agents/skills/verify-folio/` (its `SKILL.md`, `features/`, and harness scripts it owns). **Never edit product code (`backend/`, `frontend/`, `docker/`) during a gardening run.** If the app no longer behaves as documented:
- Intentional change -> **doc drift** (update the map and prove the updated recipe live).
- Unintended breakage -> **product regression** (report it to the user; do not paper over it in the map).

## Pass

1. **Locate & Index Hygiene.**
   Read `.agents/skills/verify-folio/SKILL.md` and `.agents/skills/verify-folio/features/README.md`. Glob all sibling feature files. Fix missing, extra, duplicate, or dead index entries. If `verify-folio/SKILL.md` does not exist yet, stop (`blocked`) and report that the initial verification skill must be created and proven first.

2. **Source Wave (parallel, read-only).**
   Launch one read-only subagent per feature file. Each subagent inspects the relevant `backend/` and `frontend/` source, summarizes how the feature currently works from a user POV, flags likely doc drift with file/line citations, and returns one concise live-verification recipe. Subagents never drive the app and never edit files.

3. **Reconcile & Missing-Surface Sweep.**
   Merge overlapping recipes into minimal app states. Spot-check cited drift. Check recent commits (`git log`) for new user-facing routes, views, or API endpoints missing from `features/README.md` (require a concrete source path before flagging a surface as missing).

4. **Live Pass (mandatory, even when source looks clean).**
   The coordinator owns all driving and follows `verify-folio/SKILL.md`'s Launch/Doctor/Cleanup model against a disposable fixture directory. Exercise every mapped feature at least once while holding three invariants:
   - Never drive an instance without a passing `doctor` check since startup or any prior failure; if UI state wedges on a healthy process, reset or relaunch.
   - Captured evidence survives every cleanup (verify at the named artifact path, never assume).
   - Nothing started by a drive outlives the run; clean up residue on both success and failure.

5. **Triage.**
   - Wrong/missing user-POV description -> **doc drift** (fix in edit scope, re-verify live).
   - Working app behavior the harness cannot drive -> **harness gap** (fix helper script, re-verify live).
   - Broken app behavior -> **product regression** (record clearly for the user; keep out of this PR).

6. **Ship or Stop.**
   - `changed`: open at most one PR with the proven verification/map corrections after re-reading every changed file.
   - `clean` or `blocked`: no PR; report outcome, feature coverage, and any regressions or blockers honestly.

## Nightly Mode (scheduled run)

The scheduled job (a Claude Code cloud task, daily 06:00 Europe/Berlin) runs a **partial** pass so each night costs a handful of features, not the whole map. It replaces steps 2 and 4 above with the selected features only; everything else (edit scope, triage, never weakening a check) applies unchanged.

1. **Gate.** `git fetch origin main && git checkout origin/main`, then `node .agents/skills/maintain-verification/scripts/select-features.mjs`. If it prints `"due": false`, stop immediately: outcome `clean`, no branch, no PR, no build.
2. **Selected features.** At most 4: features whose `sources` (in `.agents/skills/verify-folio/features/verification-state.json`) changed since their last verification, then the least recently verified. For each, launch one read-only subagent (source wave) with the feature file, its `sources` and `changedFiles`.
3. **Live pass** for the selected features only, one shared `control-folio` instance (build once: `cd backend && ./gradlew --no-daemon installDist -x test`, `cd frontend && npm ci && npm run build`; in the cloud container set `CHROME_BIN=/opt/pw-browsers/chromium`). Outbound quote/ECB hosts may be blocked there: such failures are environment gaps, not doc drift.
4. **Record.** In `verification-state.json` set `verified = {"date": "<UTC date>", "commit": "<head>"}` for every feature that got both source and live coverage, and `lastRun = <head>`. A feature that could not be verified keeps its old entry, so it is picked again.
5. **Ship.** One PR on a fresh branch `claude/nightly-docs-<date>` with the state file and any proven corrections; title `docs(feature-map): nightly verification <date>`, body listing per feature: verified / fixed (what) / regression found (details, kept out of the PR). Merge it yourself (squash) once all checks are green and it has no conflicts; never merge with a red check. Product regressions go into the PR body under "Regressions" so they surface in the morning; never fix product code in this run.
