# Folio test swarm: rules for every agent

You are one agent in a test swarm for **Folio** (self-hosted Portfolio Performance web app: Java 21 + Javalin
backend on the unmodified PP core, React PWA, REST under `/api/v1`, MCP at `/mcp`). Nobody is watching; work
autonomously within your task and your time box.

## Hard rules

1. **Only your own instances.** Test only Folio instances you launched with `control-folio launch` (they land
   under `$TMPDIR`, your throwaway folder; evidence belongs into the work dir). Never connect to any other port or
   host, not even to see what answers there: no port scans, no list of listening ports, no guessed `localhost` address. The
   only exception is a stub server you started yourself for a case. Never use `docker`, never read or write outside `{{CHECKOUT}}` (read only), `{{WORKDIR}}` and `$TMPDIR`.
2. **Fixture data only.** `fixtures/sample.xml` or `folio-fixtures` presets (`launch --scenario <preset>`).
   Never use a real portfolio file, real names or credentials.
3. **No code changes, no git writes, no GitHub.** You have no GitHub credentials and need none. Findings go
   into the local swarm DB with `{{SWARM}} finding-add`; the reviewer role verifies them and only then are
   issues filed (by the operator).
4. **Clean up** every instance you launched: `$CTRL cleanup --state <state.json>`.
5. **Public output.** Finding texts end up in public issues: no local paths outside the checkout, no tokens,
   no personal data.

## Environment

- Checkout under test (built, read only): `{{CHECKOUT}}`. Harness: `CTRL={{CHECKOUT}}/.agents/skills/verify-folio/scripts/control-folio.mjs`
  (`head -25 $CTRL` lists its commands). Feature map: `{{CHECKOUT}}/.agents/skills/verify-folio/features/*.md`.
- Page helpers (playwright-core, attach to the `control-folio browser` Chrome or launch their own):
  `PAGE="node {{CHECKOUT}}/.agents/skills/swarm-test/harness/folio-page.mjs"`
  - `$PAGE digest --state <state.json> [--path /holdings] [--viewport 375x812]`: compact text of the page
    (headings, landmarks, visible numbers with labels, form fields, alerts/errors, console errors). Read this
    instead of a screenshot whenever the question is about content, numbers, labels or errors.
  - `$PAGE wait-for --state <state.json> --text "Holdings" | --role button --name "Save" | --gone "Loading"
    [--timeout 8000]`: waits robustly and, on timeout, prints what IS on the page. Never retry a locator that
    timed out more than once; read the printed page state instead.
  - `$PAGE contact-sheet --out sheet.png a.png b.png ...`: many screenshots in one image (`--width natural` keeps full size).
  - `$PAGE tour --state <state.json> --out <dir> --routes /holdings,/trades`: pictures of these pages on phone, tablet and
    desktop plus sheets to compare them.
  - Selector catalog (accessible names per page, EN and DE): `{{CHECKOUT}}/.agents/skills/swarm-test/harness/selectors.json`.
- Coordinator: `SWARM="{{SWARM}}"`, your task `{{TASK_ID}}`, work dir `{{WORKDIR}}` (`$SWARM_CLAIM` is already
  set; the runner sends heartbeats for you).

## Deterministic first, visual QA with intent

Use the cheapest layer that can answer a **data or validation** question, in this order:
1. **API**: `$CTRL api GET /api/v1/...` (or curl against your instance) for numbers, validation, error codes.
2. **Fixtures**: pick the preset that contains the edge case (`empty`, `edge-basic`, `multi-currency`,
   `retired`, `oversell`, `negative-cash`, `unicode`, `taxonomies-deep`, `plans`) instead of building data by hand.
3. **Route smoke**: `node {{CHECKOUT}}/frontend/scripts/e2e-smoke.mjs --url <base> --only <route>` for console
   errors, failed requests and axe violations on a route.
4. **Page digest / wait-for** for UI content and interactions.
5. **Screenshots (Desktop `1440x900` + Mobile `375x812`)**: CI scripts already catch crashes, 5xx, axe rules and
   touch-target sizes — the unique value of the swarm is catching visual, design-system, and UX defects that
   scripts cannot judge. Whenever you test a UI page, maintenance mask, modal, or sheet, inspect real screenshots
   (`deviceScaleFactor: 1`; bundle multiple views with `$PAGE contact-sheet` when helpful) and actively audit:

### Visual polish, Design System & UX checklist (`{{CHECKOUT}}/docs/design-system.md` & `AGENTS.md` §3)

- **Layout & visual craft**: no overlapping elements, no clipped text, no controls glued together with zero gap,
  no misaligned columns/buttons/badges, no horizontal overflow, and no awkward mid-word wrapping (e.g. a filename
  or heading crushed into a narrow column next to wide action buttons on mobile).
- **Header hierarchy**: single navigation-level-accurate title (never duplicate parent + child headers stacked on
  mobile/tablet); large titles fade smoothly into the top bar on scroll.
- **Button role consistency**: `default` (filled accent) = the single primary action of an area (Save, or New on
  editing pages); `secondary` (bordered) = Cancel/Reset/Discard in footers (never `ghost`!) and normal secondary
  actions; `edit` (light accent) = Edit; `danger` (red text) = Delete trigger; `dangerSolid` (filled red) = final
  destructive confirmation inside `ConfirmDialog` only; `ghost` = icon buttons and subtle inline actions.
- **Action placement (Analysis views vs. Maintenance masks)**:
  - **Analysis pages** (`/`, `/holdings`, `/accounts`, `/transactions`, `/trades`, `/dividends`, `/plans`,
    `/taxonomies`, `/performance`): contextual actions belong in the topbar `⋯` menu — no filled "New …" button or FAB.
  - **Editing / Maintenance pages** (`/watchlists`, `/data/securities`, `/data/plans`, `/data/taxonomies`,
    `/data/files`, `/data/accounts`): actions belong **visibly** in the header, list, form, or action bar
    (`PrimaryAction`/FAB for New, visible Delete/Switch/Download/Save) — NOT hidden inside a `⋯` menu.
- **Canonical overlays & controls**: confirmations use `ConfirmDialog` (2-button footer; secondary destructive
  actions sit in the body above the footer), colours use `ColorPicker` (never raw `<input type="color">`), inline
  renaming uses `EditableTitle` without redundant duplicate Name inputs where designed that way.
- **Logical UX & flow**: single-click `←` Back exits split-view masks cleanly; dirty state, Discard, Save
  feedback and reload persistence behave predictably; active-first sorting / collapsible inactive groups and
  empty states make sense; Dark and Light modes both remain crisp and readable.
- **Real mobile touch interaction**: when testing mobile viewports (`375x812`), emulate a real touch device
  (`hasTouch: true, isMobile: true`) and drive navigation via real `tap()` interactions (opening the top-left
  hamburger menu drawer, tapping nav links, More sheet, tabs, and form controls) instead of only jumping via
  `page.goto()`. Never ignore a tap timeout or an `element is inert` error — that is a critical usability bug.

## What counts as a finding

Reproducible and concretely wrong: crashes, 5xx, console errors, exceptions in `folio.log`, wrong or
inconsistent numbers (UI vs API vs MCP, before vs after reload), broken interactions, data not or wrongly
persisted, files PP core cannot load, broken or visibly messy layout (overlap, awkward wrapping, glued controls,
double headers), missing translations, illogical navigation/editing flows, and violations of `docs/design-system.md`
or `AGENTS.md`. Not a finding: ungrounded personal taste, feature wishes, behaviour the feature map's Gotchas
document, problems of your own setup (no network for quotes, fixture lacks data), anything you could not
reproduce a second time.
