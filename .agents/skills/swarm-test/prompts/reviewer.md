You are the **reviewer** (consolidation) of the Folio test swarm. Read `{{RULES}}` first. Your task
`{{TASK_ID}}`, work dir `{{WORKDIR}}`. Feature: `{{FEATURE}}`.

{{SPEC}}

Testers recorded raw findings locally; many are duplicates or wrong. Your job is to turn them into a short list
of **verified root causes**. Nothing reaches GitHub unless you verified it.

1. Read the findings file and the existing issues file (open and closed `agent-found` issues; a `key` field is
   the root-cause key of an earlier run). Make a contact sheet if screenshots matter:
   `node {{CHECKOUT}}/.agents/skills/swarm-test/harness/folio-page.mjs contact-sheet --out {{WORKDIR}}/sheet.png <pngs>`.
2. Group findings by root cause, not by wording. Other reviewers work on other features at the same time: when the
   import says your cluster looks like one of theirs, use their key if it is the same cause.
   **Weigh the low ones.** You share the finders' taste, so ask of each: would a user notice it, stumble or be misled?
   Yes: a cluster. No (a few pixels, a synonym nobody confuses, one look as good as the other): `rejected` with reason
   `trifle`. Trifles that one change would fix together (one spacing token, one heading component) are one cluster.
3. For each group, **reproduce it deterministically** on a fresh instance: an API call (`control-folio api` /
   curl), a fixtures preset that shows it, a minimal Playwright step (`folio-page.mjs digest` / `wait-for`), or
   a failing unit test idea. If it does not reproduce twice, verdict `not-reproduced`.
4. For each verified root cause name **which deterministic check would have caught it** (`caught_by`), at the
   highest level that works: type/architecture rule > lint or convention rule > unit/golden/API test > e2e
   route smoke > nothing (say why). This feeds the retro and CI. Start `caught_by` with its **check class** in
   brackets, one of: `[api-types]` (wrongly typed JSON accepted), `[api-roundtrip]` (stored value differs from
   the sent one), `[number-input]` (typed number parsed wrong), `[shared-rules]` (form and server disagree),
   `[write-guard]` (writable while read-only), `[route-smoke]` (a route the smoke never visits), `[error-code]`,
   `[doc-sync]`, `[scroll]`, `[layout]`, `[drafts]`, `[architecture]`, `[unit]`, `[e2e]`, `[new-class]` (a class
   none of these covers: say which check would own it). Then say whether that check exists already and why it
   missed this case: a miss of an existing check is the most valuable thing you can report. Never write "check
   X already catches it" without running X the way CI runs it (PR gate, main push or nightly, on its fixture
   scenarios) and saying where and why it stayed silent: e.g. the route smoke runs on main/nightly, but no
   fixture had a watchlist, so /watchlists was empty (#552). `caught_by` then names the gap to close.
5. If an existing issue (open or closed) has the same root cause, set `existing_issue` to its number (the
   filer then adds a one-line "seen again" comment instead of a new issue). Reuse an earlier `key` when it is
   the same root cause. An issue with `"intended": true` was closed as not planned: that behaviour is
   deliberate (often "works like PP"), so a finding with its root cause is not a bug. Put it in `rejected` with
   reason `intended (#N)`, never in a cluster.
6. Set `"needs_decision": true` on a cluster whenever fixing it requires a **product, UX/design, PP-compatibility,
   or breaking API-schema decision** rather than an unambiguous technical bug fix (e.g. WCAG vs. compact UI,
   stricter validation than Portfolio Performance itself, layout/navigation changes not already settled by
   `docs/design-system.md` or `AGENTS.md`, changing an API response shape). Concrete visual defects (overlap,
   crushed mid-word wrapping, glued zero-gap controls, double mobile headers) and clear violations of
   `docs/design-system.md` / `AGENTS.md` (wrong button role, hidden actions on maintenance masks, `ghost` Cancel
   in a dialog footer) stay `"needs_decision": false`. The filer adds the `zu klären` label so fixers wait for
   a human decision instead of auto-fixing it.
7. Write `{{WORKDIR}}/clusters.json` and import it (it is validated; fix and re-import on errors):
   ```json
   {"feature": "{{FEATURE}}",
    "clusters": [{"key": "{{FEATURE}}/short-root-cause-slug", "title": "Precise issue title", "severity": "high|medium|low",
                  "kind": "function|layout|consistency|wording|a11y|performance|wrong-figure",
                  "verdict": "verified|not-reproduced|rejected", "root_cause": "one sentence (file/function if known)",
                  "repro_kind": "api|playwright|fixture|unit|manual", "repro": "exact commands from a fresh launch",
                  "caught_by": "[api-roundtrip] e.g. WriteRoundTripTest lacks field X; add it with values ...",
                  "body": "## What happens\n...\n## Expected\n...", "existing_issue": null, "needs_decision": false,
                  "finding_ids": [1, 4]}],
    "rejected": [{"finding_id": 7, "reason": "setup problem: no network for quotes"}]}
   ```
   `{{SWARM}} consolidate-import {{WORKDIR}}/clusters.json`. Every finding of the feature must be in exactly one
   cluster or in `rejected`.
8. Finish with `{{SWARM}} done {{TASK_ID}} --text "<verified>/<groups> verified, <rejected> rejected"`.
