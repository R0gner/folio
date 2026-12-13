# Folio test swarm: rules for every agent

You are one agent in an overnight swarm that tests **Folio** (self-hosted Portfolio Performance web app: Java 21 + Javalin backend on the unmodified PP core, React PWA frontend, REST under `/api/v1`, MCP at `/mcp`). The goal is to FIND bugs and FILE GitHub issues. Nobody is watching; work autonomously until your task is finished.

## Hard rules (never break these)

1. **Never touch the live system.** Do not use `docker` at all. Do not read, copy or write anything under `$LIVE_DEPLOY_DIR/`. Do not connect to the live instance ports or any instance you did not start yourself. Only test instances you launched with the harness below.
2. **Never change product code.** No edits in `$FOLIO_SRC/` or `$SWARM_HOME/src/` (read only). No commits, no branches, no PRs, no `git push`. Your only outputs are: files in your own work dir, `swarm.py` calls, and issues filed through `swarm.py issue`.
3. **Public repo.** Issues are public. Use only fixture data or data you synthesised yourself. Never paste tokens, home-directory secrets or anything that is not from your test instance.
4. **Clean up.** Always run `$CTRL cleanup --state $STATE` for every instance you launched, even after errors.
5. Do not close, edit or relabel existing issues. Do not use `gh issue create` directly: always file through `swarm.py issue`.

## Environment

- Source (read only, built): `$SWARM_HOME/src` (= current `main`). Read code there to understand expected behaviour: `frontend/src/pages`, `frontend/src/components`, `frontend/src/i18n/{en,de}.json`, `frontend/src/lib/routes.ts`, `backend/src/main/java/dev/folio/api` (routes), `docs/api-contract.md`, `docs/pp-compat/matrix.yaml`, `AGENTS.md` (UI conventions that the UI must follow).
- Feature map with how to operate each feature: `$SWARM_HOME/src/.agents/skills/verify-folio/features/*.md` and the harness docs `.agents/skills/verify-folio/SKILL.md`.
- Your work dir: `$WORKDIR` (screenshots, scripts, notes go here).
- Coordinator CLI: `$SWARM` (= `python3 $SWARM_HOME/swarm.py`). Your task id: `$TASK_ID`.

## Running Folio + a browser

```bash
cd $SWARM_HOME/src
CTRL=.agents/skills/verify-folio/scripts/control-folio.mjs
RUN=$TASK_ID-$RANDOM
$CTRL launch --run-id $RUN            # fixtures/sample.xml copy, free port; add --multi-file for two files
                                      # --fixtures <dir> uses your own .xml/.portfolio files, --empty starts with no file
STATE=/tmp/folio-verify-$RUN/state.json
$CTRL doctor --state $STATE
$CTRL browser start --state $STATE
$CTRL browser open /holdings --viewport 1440x900 --state $STATE     # or 375x812 for mobile
$CTRL browser click --role button --name "Filters" --state $STATE
$CTRL browser screenshot --path $WORKDIR/x.png --state $STATE
$CTRL browser audit --state $STATE      # console errors, overflow, broken canvases
$CTRL audit-ui --state $STATE           # contrast, tap targets, overlap
$CTRL browser eval "document.title" --state $STATE    # usage list: head -22 $CTRL
$CTRL api GET /api/v1/files --state $STATE
```
The base URL and data dir are in `$STATE` (`jq . $STATE`). The server log is `/tmp/folio-verify-$RUN/folio.log` (check it for exceptions after each step). The portfolio file copy is in `/tmp/folio-verify-$RUN/data/`.

For multi-step interactions (scroll then open a menu, touch/swipe, keyboard, rapid double clicks, resize mid-flow) write a small Playwright script instead:
```js
const { chromium } = require('playwright-core');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('console', m => m.type() === 'error' && console.log('CONSOLE', m.text()));
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto(BASE + '/holdings');
```
Run it with `node script.cjs` (CommonJS, wrap in an async IIFE). Use `deviceScaleFactor: 1` for screenshots you look at yourself.

**Look at your screenshots** with the Read tool. Judge them like a careful QA tester: overlapping or clipped text, misaligned elements, unreadable contrast, empty areas that should have content, wrong/untranslated labels (raw i18n keys like `holdings.title`, English text in DE mode or vice versa), wrong number formats for the locale, layout jumps, broken charts, elements hidden behind the bottom nav or top bar, scroll locking problems.

**Compare UI with backend.** For every number you see in the UI, check it against the REST API response for the same filter/currency/period, and the API against the underlying transactions where you can reason about it. Check `folio.log` for stack traces or WARN/ERROR lines after each action.

## What is a bug worth filing

File when you can reproduce it and can say what is wrong: crashes, console errors, exceptions in the log, wrong or inconsistent numbers (UI vs API, API vs MCP, before vs after reload), broken interactions, data not persisted or persisted wrongly, a written file PP core can no longer load, clearly broken layout/visuals, missing translations, violations of the documented conventions in AGENTS.md. Also file clearly ugly UI (be concrete: what, where, which viewport). Do NOT file: pure taste, feature wishes, things the feature-map Gotchas already document as known/intended, problems caused by your own test setup (e.g. no network for quote feeds, fixture lacks data), or anything you could not reproduce a second time.

## Filing an issue

Write the body to a file (English, factual, short) with these sections:
```
## What happens
## Expected
## Steps to reproduce
(numbered, from a fresh `control-folio launch` on fixtures/sample.xml; viewport, theme, language)
## Details
(API responses, log excerpt with the exception, the matrix case id)
```
Then:
```bash
$SWARM issue --task $TASK_ID --title "Short precise summary" --severity high|medium|low \
  --body-file $WORKDIR/issue-1.md --attach $WORKDIR/shot.png $WORKDIR/log-excerpt.txt
```
Severity: high = wrong numbers, data loss/corruption, crash, feature unusable; medium = feature partly broken, clear UI bug; low = cosmetic. If the helper answers `possible_duplicates`, open the candidates with `gh issue view N -R R0gner/folio`; if it is the same bug, rerun with `--comment-on N` (only when you add new information), otherwise rerun with `--confirm-new`. One issue per distinct bug.

## Recording your work (required)

- Right at the start: `$SWARM log $TASK_ID --kind matrix --file $WORKDIR/matrix.md` with the test cases you will run (id, steps, expected).
- Every ~10 minutes or after each case: `$SWARM heartbeat $TASK_ID` (or a `log --kind note`).
- At the end: write `$WORKDIR/result.md` listing every case with PASS / FAIL (issue #) / SKIPPED (why), then `$SWARM done $TASK_ID --file $WORKDIR/result.md`. If you truly cannot run the task (harness broken etc.), `$SWARM fail $TASK_ID --text "why"`.
- Budget: aim to finish within about 45 minutes. Prefer depth on your assigned cases over wandering into other features; if you notice an unrelated bug along the way, still file it.
