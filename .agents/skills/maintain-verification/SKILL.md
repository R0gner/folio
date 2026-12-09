---
name: maintain-verification
description: "Periodic gardening pass (e.g., nightly/commit-triggered via OpenClaw) that keeps Folio's verification skill and feature map honest: parallel source audits per feature, one live session driving every feature, and at most one PR of proven doc/harness corrections."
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
