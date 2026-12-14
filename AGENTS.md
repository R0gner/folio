# AGENTS.md — Folio Engineering Constitution

Folio is built primarily by coding agents. **Architectural cleanliness is Priority #1.** Slop compounds: every shortcut, duplicated calculation, or leaky abstraction gets copy-pasted by the next agent. Follow these rules strictly.

## 1. Repository Layout

```text
folio/
├── backend/       # Java 21 + Javalin 6 + Gradle (Kotlin DSL) wrapping Portfolio Performance Core
├── frontend/      # React 19 + TypeScript + Vite + Tailwind v4 + shadcn/ui + Apache ECharts (PWA)
│   └── scripts/   # check gate, perf budget, E2E smoke, GitHub Pages demo export
├── docker/        # Multi-stage Dockerfile (amd64 + arm64), docker-compose.yml (ghcr.io image) + .build.yml override
├── docs/          # ADRs, architecture, roadmap, API contract, PP compatibility matrix (pp-compat/), README images
├── fixtures/      # Sample portfolio + README of the folio-fixtures scenario generator (backend dev.folio.fixtures)
└── .agents/skills/
    ├── verify-folio/            # Live verification skill + maintained Feature Map
    ├── verify-folio-persistence/ # Model checker for the save protocol (runs in CI)
    ├── maintain-verification/   # Periodic gardening & drift-audit skill
    └── swarm-test/              # Agent test swarm: queue/runner, role prompts, page helpers, calibration kit
```

Language: **All code, comments, commit messages, docs, and skills must be in English.** (The Web UI itself supports EN + DE via `react-i18next`.)

## 2. Hard Architectural Boundaries

### Backend (`backend/`)
Dependencies flow strictly **downward**. Never invert a layer:

1. `api/` — Javalin HTTP routes, request validation, query parsing, JSON DTO serialization, auth middleware, MCP transport. **Zero business logic or direct `Client` mutation.** REST routes are registered through `api/openapi/ApiRouter` with their response record, parameters and body; that route table and the records generate `docs/openapi.json` and the web UI's API types (`./gradlew openApi`).
2. `service/` — Application services (`PortfolioRegistry`, `CalculationService`, `QuoteUpdateService`, `PersistenceService`), per-file `ReadWriteLock`, Caffeine caching keyed by `(fileId, revision, params)`, file-watcher auto-reload, optimistic `mtime`/hash guards.
3. `core/` — Thin, isolated adapter over `name.abuchen.portfolio` (`ClientFactory`, `ClientSnapshot`, `PerformanceIndex`, `ClientFilter`, `QuoteFeed`, `PDFImportAssistant`). **No Javalin/HTTP types allowed here.** Read reports live in `core/report/`, one class per topic (`HoldingsReports`, `TransactionReports`, ...), built on `ReportScope` (filter + currency + converter) and `ReportSupport`; `PortfolioClientAdapter` stays the single entry point and only delegates. Every paged list uses `Page.of(list, limit, offset)`; shared helpers are `ClientViews`, `CoreStrings` and `PpNumberUtil`.

**Writes go through the operation core (ADR 0002).** Every mutation of a portfolio file is an `Operation` in `core/ops/` (name like `account.create`, an input record whose fields carry `@Doc`, and `apply(client, input, ctx)` that only maps and validates), registered in `OperationCatalog` and executed by `service/MutationExecutor`. Only the executor locks, previews on a copy, snapshots, saves, rolls back and audits; never add that flow anywhere else. A new operation is automatically reachable via `POST /api/v1/files/{id}/changes` and MCP `folio_apply_changes`; MCP tool schemas come from `JsonSchemas` / `opToolSchema`, never hand-written maps. Update the catalog table in `docs/api-contract.md` §17 in the same change. **Settings beside the portfolios** (accounting rules, quote source keys, error log) are written only through `service/SettingsStore` (ADR 0003): per-document lock, optional `expectedVersion` checked against the stored `version` (409 with one code per document kind: `rules-changed`, `keys-changed`), change applied to a fresh copy, atomic replace. A new settings document gets a store, never its own temp-file code.

**Non-negotiable backend invariants:**
- **Never re-implement Portfolio Performance math.** All valuations, TTWROR, IRR, FX conversions, FIFO/moving-average cost basis, and taxonomy aggregations must come from `name.abuchen.portfolio`.
- **Never mutate `Client` outside a write lock.** Portfolio Performance's `Client` is not thread-safe. Reads acquire a read lock (or read from an immutable cached DTO); writes acquire the write lock, bump `revision`, and invalidate caches.
- **Never write directly to the user's file in place.** Always write to a sibling `.tmp` file, `fsync`, verify `mtime`/hash matches what was loaded (preventing silent clobber of external desktop edits), and perform an atomic `Files.move(..., ATOMIC_MOVE, REPLACE_EXISTING)`.
- **Never embed broker credentials or broker-specific sync logic inside Folio.** Folio is broker-agnostic; broker syncs live externally and talk to Folio's REST/MCP API.
- **Use Java 21 `record`s for all API DTOs.** Keep payloads explicit, typed, and stable. A reference field that can be `null` carries `@Nullable` (`core/model/Nullable`); boxed numbers/booleans are nullable anyway.
- **Errors a user can see carry an `ErrorCode`** (`core/ErrorCode`): throw the service/core exception with `(ErrorCode.X, Map.of(params), "English message")`. The problem body then has `code` + `params`, and the web UI shows `errors.<code>` from `frontend/src/i18n` via `errorMessage()`; the English message stays for MCP agents and logs. A new code needs a key in every locale (`QuoteSourcesTest.everyErrorCodeIsTranslated` fails otherwise). Pure API/agent input errors may stay uncoded.

### Frontend (`frontend/`)
Dependencies flow strictly **downward**:

1. `pages/` — Route-level views composing hooks and components.
2. `components/` — Reusable UI components (`ui/` for shadcn primitives, `charts/` for ECharts wrappers, domain components).
3. `hooks/` — TanStack Query hooks and shared UI state (selected file, depot filter, timeframe, currency).
4. `api/` — Typed HTTP client and the API types: `generated.ts` (generated from the backend, never edited) re-exported by `types.ts`, which adds only UI-side types.

`lib/` (pure helpers: formatting, dates, routes) and `i18n/` serve every layer and import no UI layer. Cross-folder imports use `@/`; ESLint `no-restricted-imports` enforces the direction.

**Non-negotiable frontend invariants:**
- **Zero financial calculation in TypeScript.** Display values computed by the backend. Only format numbers/dates via `Intl.NumberFormat` / `Intl.DateTimeFormat` according to the active locale. API date-only fields are `IsoDate` (a calendar day, not an instant); strings become `Date`s only in `lib/dates.ts`.
- **Strict TypeScript:** `strict: true`, no `any`, no `@ts-ignore`.
- **Theme & Accessibility:** Every component must work cleanly in both Dark Mode (Linear-style charcoal) and Light Mode (Notion-style warm light), use `tabular-nums` for financial figures, and expose stable accessible roles/names (`aria-label`, semantic HTML) so verification harnesses never rely on brittle CSS selectors.
- **i18n:** Never hardcode user-visible strings; add both `en` and `de` keys in `frontend/src/i18n/`. ESLint flags literal JSX text and text props; a non-language string (URL example, endonym) carries `// eslint-disable-next-line no-restricted-syntax -- <reason>`.
- **Mobile-first responsiveness:** Every view must be usable on a 375px mobile viewport as well as desktop.
- **Touch targets:** Controls are at least 44 px for touch input: phones (below `md`) and touch screens at any width (`pointer: coarse`, tablets). Shared primitives get this through the Tailwind variant `tap:` (`index.css`, e.g. `h-8 tap:h-11`); mouse desktop stays compact. `audit-ui` checks it at phone widths and under `browser open ... --touch on`.
- **Paged lists load automatically:** Every paginated list uses `useInfiniteQuery` → `usePagedRows` → `<PagedList pagination>`, whose `InfiniteScrollSentinel` fetches the next page in the background before the user reaches the end. Never add a "Load more" button or numbered paging. Client-side lists (no `pagination`) render their first 50 rows and reveal more through the same sentinel, so a list of thousands of rows never blocks a page; rows that open a security page pass `prefetchRow` (`usePrefetchSecurity`) so the request starts on press. Construct `Intl` formatters only through `lib/format.ts` (it caches them; charts format thousands of labels).
- **Pages follow the Page Standard (section 3).** `npm run check` enforces it.
- **Page titles (one convention for every page):** Detail pages (security, account, depot and every future detail view) render their title large in the content via `PageHeader variant="detail"` (or `"pane"` inside a master/detail pane); the app top bar then shows only back + actions and fades the title in compactly once the large title has scrolled out of view (iOS large title / Material large top app bar). Never hand-roll a detail title. Overview pages (Overview, Holdings, ...) use `PageHeader` (default `variant="section"`): title on desktop, in the mobile top bar only. Desktop: the collapsed sidebar parks the Folio brand at the start of the top bar, so the compact title sits after it.
- **Canonical UI Primitives:** Always reuse the shared building blocks: `components/layout/` (`Page`, `PageSection`, `PageHeader`), `components/ui/` (`PagedList`, `ConfigurableList` + `ColumnsEditor` (user-chosen, ordered columns), `Fab` (phones: the primary action of a page whose purpose is editing, see §3.15), `QueryState`, `QueryError`, `MutationError`, `ListSkeleton`, `EmptyState`, `SearchInput`, `ListHeader`/`FilterGroup`, `PageTabs`/`TabPanel`, `SegmentedControl`, `Switch`, `Notice`, `ModalDialog`, `BottomSheet`, `DetailSheet`/`DetailFields`, `ErrorDetail` (long technical error text: wraps, scrolls inside, copy button), `Snackbar`, `FormField`, `TransactionBadge`, `Card`, `Button`, `Badge`, `Input`, `Select`), `components/domain/BookingSheet`, and `components/charts/` (`EChart`, `DonutChart`; ECharts is imported only through `charts/echartsCore.ts`, which registers the series types and components in use, so a chart needing a new one adds it there) instead of writing raw tables, ad-hoc toggles or one-off dialogs. Every block has an entry in `/dev/components` (`DevComponentsPage.tsx`); a new block gets one in the same change.

## 3. Page Standard (frontend)

Every route is built from the same parts, so a new page is mostly configuration. `npm run check` (in `frontend/`) enforces the rules marked ✓; fix the code, don't weaken a rule. A justified one-off exception carries `// folio-allow <rule-id>: <reason>` on or above the line (ESLint rules: `// eslint-disable-next-line <rule> -- <reason>`).

1. **Route** — add the nav entry or detail pattern to `lib/routes.ts` (`NAV_ROUTES`, `DETAIL_ROUTES`). AppShell, back navigation (`useBack`) and nav highlighting read it; never add route regexes elsewhere.
2. **Skeleton** ✓ — `<Page>` → exactly one `<PageHeader>` → content blocks as `<PageSection>` (full-bleed on mobile, card on desktop). No page-level padding/border/bleed classes, no raw `<h1>`.
3. **Title** — `PageHeader` `section` for overview pages, `detail` for detail pages, `pane` inside master/detail (see section 2). Never set the shell title yourself ✓.
4. **Data states** ✓ — loading, error and empty go through `QueryState` (or `QueryError` for pages that render progressively, `MutationError` for writes). Shape the loading skeleton like the final layout. No `error instanceof Error` boilerplate; use `errorMessage()` from `lib/errors`.
5. **Lists** ✓ — every list or table is a `<PagedList>`: columns for desktop, `renderMobileRow` for the phone card, `sort` from `useSortState` (phones sort via `ListHeader`), `pagination` from `usePagedRows` for server-paged data, `secondary: true` on columns that make way below xl (1280 px) so the key figures (value, gain, amount, balance) stay in view, but only for values the row's target (sheet, detail page, tab) also shows, `fill: true` on the name column (takes the rest of the width, truncates), `useSortedRows` + module-level comparators for client-side lists. Never use `DataTable` directly, never hand-roll an `md:hidden` card list, never add "load more".
6. **Entity links** ✓ — open a security with `useOpenSecurity(uuid, tab?)` (keeps `fromTab` and the list's scroll position; `tab` selects and scrolls to an activity tab). Never build `/securities/...` URLs.
7. **Page state** ✓ — filters, sort and view modes persist with `usePersistentState` (session for filters/sort, `storage: 'local'` for preferences). Never touch `sessionStorage`/`localStorage` in pages or components.
8. **Forms** — follow [docs/form-checklist.md](docs/form-checklist.md). Fields use `FormField` (label, hint, inline error, aria wiring); data edits open in a maintenance mask (item 15), small settings in `ModalDialog` (desktop) or `BottomSheet` (phone); a mutation invalidates its queries and shows its error inline (`MutationError`), never as a toast. A button that starts something async passes `busy={mutation.isPending}`: `Button` swaps its icon for a spinner, disables itself, sets `aria-busy` and drops a repeat press (double click) that lands before `busy` renders; the result then shows visibly (updated value, status line or `MutationError`). Never hand-roll a spinner (`animate-spin`) ✓. Typed numbers go through `lib/numberInput` (`parseNumber` locale-aware, `parseWholeNumber`), never `Number()`/`parseFloat`/`parseInt` on user text ✓ (rule `raw-number-parse`). A rule both the form and the server enforce gets its cases in `lib/validationCases.json`, which vitest and JUnit both run.
9. **Gallery** ✓ — every `components/ui` and `components/layout` block appears in `/dev/components`.
10. **List rows (one row = one action)** ✓ — every `PagedList` declares its `rowType` (required prop, type-checked); a tap on a row shows exactly what the row stands for. No second hit area inside a row (no title links, no icon buttons, no per-row action buttons; `stopPropagation` in pages/domain components is flagged ✓); extra actions live one level deeper. Desktop has the same semantics with whole-row hover and no special title links.
    - `object` (account, depot, holding, watchlist entry): opens the object's detail page; chevron.
    - `aggregate` (e.g. dividends per security): drills into the aggregated items, e.g. the security page with the matching tab selected and scrolled into view (`useOpenSecurity(..., { tab })`); chevron. No extra sub-view that duplicates a tab of a detail page.
    - `event` (trade, booking, backup, activity entry): opens a detail sheet (`DetailSheet` + `DetailFields`, bookings via `BookingSheet`: BottomSheet on the phone, side panel on desktop) with every field plus the actions (e.g. "Zum Wertpapier", "Wiederherstellen"). Destructive actions only ever run from inside the sheet, never from a row tap.
    - `display` (taxonomy table, import preview): not clickable, no chevron, no hover.
    - Optional `removable` (watchlist entries): swipe a card left on phones / bin on hover on desktop; remove optimistically and offer undo with `Snackbar`, write only after it times out. Never on a page with swipe `PageTabs` ✓ (same gesture).
    - One dynamic security page serves every security: the position block shows only with a holding, trades/bookings only with history, price and master data always.

11. **Tabs vs. modes** — views of one page with different content (Aktivitäten | Backups | Regeln, a section's Buchungen | Trades | Dividenden) are `PageTabs` (via `PageHeader tabs=` for page level, content in `<TabPanel>`): underline that glides, full width on phones, swipe left/right on phones (`swipe={false}` for tabs inside a section). Page-level tabs stick under the top bar. A tab may carry an `icon` and a `count` badge; the content below then has no heading repeating the tab (no "Backups 21" under the Backups tab). Keep tab labels short ("Regeln", not "Buchungsregeln"). Two presentations of the same data (Liste | Donut on Holdings) are a `ListHeader views=` switch, the rightmost control in the list header. A mode inside a view (Monatlich | Jährlich, Vorschau | Bearbeiten) is a `SegmentedControl` (compact pill, sliding thumb, optional icons). Never nest one tab bar in another.
12. **Sheets** — `BottomSheet`/`DetailSheet` share `SheetShell`: bottom sheets are a phone pattern; from md the same sheet opens as a centered dialog of fixed width, or as a side panel (`panel`, event details). 200 ms slide-in, swipe down to close on phones, `prefers-reduced-motion` respected. Lists open event sheets with `useRowSheet` + `<RowSheet>` so a tap never re-renders the list. Sheets with a search or input that changes the content use `tall` + `pinned={<SearchInput/>}` (fixed height, field never moves, keyboard-safe via `interactive-widget=resizes-content`).
13. **Text selection** — on touch devices UI text is not selectable (no Chrome "Touch to Search" on taps). Fields, Markdown and `.select-text` stay selectable; IDs in sheets get `DetailField.copy` (copy button) instead.

14. **List header** — search, sort and filter of a list live in one `<ListHeader>` row directly above the `PagedList` (inside its `PageSection`, outside its `QueryState` so typing never remounts it): count on the left (`"3 von 12"` while filtered); the page's key figure goes large in `PageHeader figure=`, not repeated in the list header or chart center, then small actions, each optional, in a fixed order: sort label, search, filter, view switch (rightmost, so it never moves). Search: on phones (< md) an icon that turns the row into a field with ✕; from md an inline field (✕ clears) next to filter and view switch, so search and filter combine and the active-filter dot stays visible. Sort shows the active field with its arrow ("Marktwert ↓") and opens a sheet; tapping the active field flips the direction (desktop sorts via the column heads). Filter is an icon (dot when active) that opens a sheet of `FilterGroup` chips with "Zurücksetzen"/"Fertig". No sort/filter dropdowns or search fields in the page header, no separate direction button. Dropdowns that remain (`Select`) swallow the click after an outside tap that closed them (`suppressNextClick`).

15. **Editing: masks behind ⋯ menus** — views show data; changing portfolio data happens in a maintenance mask (`pages/maintenance/`, routes `/data/...`, `EditorPane` with a Save bar that is fixed on phones and sticky from md). A mask is its own page: never an edit mode that transforms a view, never a form in a sheet or dialog. Views keep their layout and only offer the way in, through a ⋯ menu:
    - **Top bar actions** (`usePageActions`) are the actions on what the page shows: on a detail page that object (Edit account, New booking for this security), on a list page the collection (New booking, New account), on a master/detail page both, for the open item. Desktop (`PageActionBar`): up to two stand as buttons after a divider; with more, all of them go into one ⋯ dropdown (no divider, none left outside). Phones list the entries at the top of the shell's one ⋯ sheet (above import and quotes).
    - **Global bar per page** (`topBarScope`): analysis views get file switcher, account/depot filter and category filter; object pages and masks only the file switcher (locked while a mask holds unsaved changes, `useReportUnsavedEdits`); app pages (settings, log, notices) no portfolio controls. Import and quote refresh stay on every portfolio page.
    - **Button colours by role:** `default` (filled accent) = the one main action of an area (Save, New …), `edit` (light accent) = Edit, `danger` (red text) = Delete, everything else `secondary`/`ghost`. No other colours for actions.
    - **FAB** (`Fab`, phones) only on pages whose purpose is editing what they show, which the user curates by hand (the watchlist). Analysis-first pages (bookings, trades, holdings, accounts …) never float an add button: there "New …" lives in the top bar actions, so entering data barely touches the view.
    - **Section ⋯** (`<PageMenu label=…>` in a `PageSection` `aside`) only for a section that shows a different kind of object than the page and has its own actions; it is a shortcut, never the only way in.
    - **Event rows** carry their actions in their sheet (`BookingSheet`: Edit); rows never get edit buttons (item 10).
    - Entries come from `useEditActions(context)` (one place for labels, icons, targets), so moving one between top bar and section is a one-line change. No "+" buttons or pencil icons on views; hidden without write access (read-only, demo). Inside masks the write guard is structural: `MaskForm` puts its fields in a `<fieldset disabled>` while writes are locked, so a new field needs no check of its own; list-side New buttons check `useCanWrite`. The nightly `./verify e2e --read-only` fails any `/data/*` route with an enabled control. Scroll restoration on Back/Forward is owned by `AppShell` for every route (ready when no query is fetching); pages do not call `useScrollRestoration` themselves.
    - Sidebar entries only for masks without a view of their own (e.g. managing securities), in the "Verwaltung" section (collapsible, collapsed by default). Never a second sidebar entry that repeats a view in editable form.
    - Saving or deleting returns to where the mask was opened from (`useBack`); PP warnings keep the mask open on the saved item.

**The check gate:** run `npm run check` after every change (type check with the TypeScript 7 native compiler, cached ESLint incl. the date, UI-text and layer rules, the convention rules, locale parity, `knip` and the `lib/` unit tests (Vitest, each run in three time zones) in parallel, ~1.5 s warm). knip fails on an unused file, export or dependency: delete it rather than ignore it. `npm run build` is for deploys only. Add a convention rule only when a pattern has actually been copied wrongly at least twice, and keep each rule a single cheap text match.

**E2E smoke:** `./verify e2e` (~30-45 s; Java 21 + Chromium) launches Folio on a generated fixtures scenario and opens every route (`NAV_ROUTES` + detail views, settings tabs, gallery) on phone and desktop in light and dark mode; it fails on a console error, an uncaught exception, a failed API call, a request to another host, or a serious/critical axe-core violation not in `frontend/scripts/e2e-axe-allowlist.json` (the backlog: fix and remove entries, never add one for new code). Run it after changes to routes, the shell or shared components.

**Interaction budget:** `npm run perf -- --url <running Folio>` (separate from the check gate, ~30 s, read-only) opens sheets, a security page and a page tab on a phone viewport at 4x CPU throttling and fails when a median exceeds its budget (sheet ≤ 250 ms). Run it after changes to lists, sheets, tabs or shared state, against a disposable instance with realistic data. Re-render traps it catches: state for one row's sheet in the list's owner (use `useRowSheet`), rendering both list layouts, unstable props on long lists.

## 4. Anti-Slop Discipline

- **Subtract before adding:** Delete dead code, unused props, and obsolete helpers immediately.
- **No copy-paste drift:** Extract shared helpers once a pattern repeats across 2+ files.
- **Test behavior, not implementation:** Backend tests verify real Portfolio Performance calculations against `fixtures/` and HTTP/concurrency contracts. Avoid brittle mock-heavy tests.
- **Keep comments minimal and high-signal:** Explain *why* (workarounds, concurrency ordering, PP core quirks), never *what* the code already says.
- **Public, deployment-independent content only:** The repo, its commits and PRs contain only public project information that holds for every installation; nothing about any specific local setup, deployment or person. Examples use placeholders like `<server>`.
- **Record non-trivial decisions:** Add a short ADR in `docs/adr/` whenever changing an architectural invariant, API contract, or persistence rule.

## 5. Verification & Feature Map Contract

Inspired by [pstack](https://github.com/backnotprop/pstack), Folio maintains a live, agent-executable verification suite under `.agents/skills/verify-folio/`:

- **Every user-facing feature must be mapped** in `.agents/skills/verify-folio/features/<feature-id>.md` using the exact 4-section contract documented in [features/README.md](.agents/skills/verify-folio/features/README.md):
  1. `Sub-features`
  2. `How to get to it (user POV)`
  3. `Driving it with <harness>`
  4. `Gotchas`
- **Prove changes live:** Whenever you add or change a user-facing feature, update its feature map entry and prove the real user path end-to-end (backend + frontend + observable side effects) against a disposable fixture directory.
- **The `Docs` check enforces it:** `.agents/skills/verify-folio/scripts/check-feature-map.mjs` (CI workflow `docs.yml`) fails when a feature file breaks the 4-section contract or the index, when a nav route in `lib/routes.ts` is not named in any feature file, or when a PR changes pages, routes, layout/domain components without touching the Feature Map, or API routes/operations without touching `docs/api-contract.md`. Only a PR that changes nothing user-visible may opt out with `[no-docs]` in its title. A PR is not mergeable while `Docs` is red.
- **PP compatibility matrix:** `docs/pp-compat/matrix.yaml` is the single source for "how much of Portfolio Performance works in Folio" (public page `/folio/compat/`, built in `pages.yml`). A PR that adds or changes a capability PP desktop also has updates the matching row: status per aspect (`view`/`edit` = web UI, `api` = usable via REST/MCP) and `since` = the version it will ship in. Folio-only features belong in `docs/roadmap.md`, not here. Rules in [docs/pp-compat/README.md](docs/pp-compat/README.md). Never state a second parity number elsewhere.
- **Releases:** release notes format and the release checklist live in [.agents/skills/release/SKILL.md](.agents/skills/release/SKILL.md). A GitHub release is only created after the maintainer has tested and approved the build.
- **README images per minor release:** `node frontend/scripts/screenshots.mjs --url <disposable instance>` regenerates `docs/images/` (desktop + phone shots and the hero collage) from the sample portfolio; see the script header.
- **Never weaken a check to make it pass.** If a feature or fixture lacks a precondition, report the failure honestly and document it under `Gotchas`.
- **Periodic gardening:** After development sessions, run `.agents/skills/maintain-verification/SKILL.md` to audit source vs. feature map drift and verify every mapped feature live.
- **Agent test swarm:** `.agents/skills/swarm-test/SKILL.md` runs planner/tester/reviewer agents (any CLI, roles mapped in a config) against a disposable instance. Raw findings stay local; only reproduced root causes become `agent-found` issues, each naming the deterministic check that would have caught it, so the retro can push it into the table below. Calibrate a new model on the planted bugs first.
- **Formal verification:** `.agents/skills/verify-folio-persistence/` model-checks the save protocol (lost external edits, torn files, ghost mutations, pre-write snapshots, restore). Use it whenever a change touches the files in its Coverage Record.

## 6. Rules and What Enforces Them

Prefer a check over a sentence: a rule nothing enforces gets skipped. When an agent is corrected for a rule, fix the mistake and look it up here. If its enforcement says "none" and it has now been broken twice, add a check in the same change, at the highest level that works: architecture or types first, then a lint or convention rule whose message names the fix, then a test; prose last. Remove a row once its mistake can no longer be written. **An escaped bug's fix adds or extends the deterministic check that catches it**, in the same PR: naming the check is not enough. Show it fails without the fix. It goes into PR CI when it stays fast, else into the nightly. If an existing check "would catch it" but did not, find out why (not run on PRs, route not visited, **fixture data without the case**, allowlisted) and close that gap instead: #552 slipped past the route smoke because no fixture had a watchlist, so the smoke saw an empty page. `./verify` runs every check below that CI runs; `./verify backend-deep` runs the nightly ones. Per-PR checks stay fast: a slow or long-running variant goes into a nightly workflow behind `-Pdeep`.

| Rule | Enforced by |
|---|---|
| Escaped bug → its fix PR adds/extends the catching check (or the fixture data it needs) | swarm `fixer`/`reviewer` prompts (`caught_by` check class, verified on CI scenario data); review |
| Strict TypeScript, no `any`, no `@ts-ignore` | `tsc` strict, ESLint (`no-explicit-any`, `ban-ts-comment`) — CI `Frontend` |
| Frontend layers import only downward (pages → components → hooks → api; lib for all) | ESLint `no-restricted-imports` per folder — CI `Frontend` |
| Page Standard rules marked ✓ (skeleton, data states, lists, entity links, page state, spinners, row hit areas, titles) | `frontend/scripts/check-conventions.mjs` — CI `Frontend` |
| Every UI string exists in every locale with the same placeholders | `frontend/scripts/check-i18n.mjs` — CI `Frontend` |
| High-signal Java bug patterns (BigDecimal equals, locale-less case mapping, narrowing math, ...) | Error Prone in `compileJava` — CI `Backend` |
| Visible error codes are translated | `QuoteSourcesTest.everyErrorCodeIsTranslated` — CI `Backend` |
| Atomic, guarded saves; snapshot before every write; restore keeps its source | `check-persistence.mjs` (+ `--self-test`) — CI `Frontend`; `PersistenceAndConcurrencyTest` |
| Feature Map and API contract follow user-facing changes | `check-feature-map.mjs` — CI `Docs` (not required) |
| No hard-coded user-visible strings, translated `aria-label`s | ESLint `no-restricted-syntax` on JSX text and text props/keys (`aria-label`, `title`, `label`, `placeholder`, ...) in `pages/` and `components/` — CI `Frontend` |
| Date-only values (`LocalDate`) are calendar days, never parsed with `new Date()` | `IsoDate` brand in `api/types.ts` (`formatDate` takes only `IsoDate`); ESLint `no-restricted-syntax`: `new Date(x)`/`Date.parse` only in `lib/dates.ts` — CI `Frontend` |
| No dead files, exports or dependencies ("Subtract before adding") | `knip` (`frontend/knip.jsonc`) in `npm run check` — CI `Frontend` |
| Gallery entry for every shared block | convention rule — CI `Frontend` |
| Every route renders on phone + desktop, light + dark, without console errors, exceptions, failed API calls or new serious/critical axe violations | `frontend/scripts/e2e-smoke.mjs` (`./verify e2e`) — CI `Docker image` on pushes to main (one scenario, against the built image), workflow `Nightly frontend` (all scenarios) |
| Interaction budget (sheets, tabs, security page) | `npm run perf` — manual |
| All portfolio writes go through `MutationExecutor` (save primitives only from the modeled paths); layering `api` → `service` → `core`; `api/` never touches PP types (no `Client` mutation) | `ArchitectureTest` (ArchUnit) — CI `Backend` |
| `lib/` helpers keep calendar days, month ends and locale formats right in every time zone | `src/lib/*.test.ts` (Vitest, Berlin / Los Angeles / Kiritimati) in `npm run check` — CI `Frontend` |
| Settings documents are written only through `SettingsStore` (revision check, validate-then-apply, atomic replace); no raw file write elsewhere | `ArchitectureTest.rawFileWritesOnlyInKnownClasses` (`Files` writes, `FileChannel.open`, Jackson `writeValue(File)`) — CI `Backend` |
| A settings write with a stale `expectedVersion` changes nothing (409 `rules-changed` / `keys-changed`); a rejected one changes nothing in memory or on disk; concurrent writers never lose an acknowledged write | `SettingsStoreTest` (incl. jqwik model of two editors), `SettingsRevisionApiTest` — CI `Backend`; `check-settings.mjs --self-test` (two writers, crash) — CI `Frontend` |
| Edit forms follow `docs/form-checklist.md` (version + reload on conflict, server validation, busy save, inline errors, i18n, phone sheet, e2e route) | per row in the checklist; client-side version/conflict handling: none (review) |
| `Intl` formatters only via `lib/format.ts` | none |
| Zero financial calculation in TypeScript; PP math only from PP core | none (review) |
| Java DTOs are records | `ArchitectureTest.apiDtosAreRecords`, `dtoRecordsOnlyNestRecords` — CI `Backend` |
| TS API types match the Java DTOs | `frontend/src/api/generated.ts` and `docs/openapi.json` are generated from the routes (`ApiRouter`) and records (`cd backend && ./gradlew openApi`); `OpenApiContractTest` fails when either is stale; while tests run, `ApiRouter` fails a response with `null` in a non-`@Nullable` field and a handler reading an undeclared parameter — CI `Backend` |
| Writes keep the file consistent: on disk = in memory = PP reload, cash and share balances add up, a rejected write changes nothing, restoring a write's snapshot undoes it | `WritePropertiesTest` (jqwik: random op sequences on a fixture, fixed seed, 50 tries) — CI `Backend`; 2000 tries, fresh seed — `nightly-backend.yml` |
| A write never adds orphan references or broken cross entries | `core/Invariants`, checked by `MutationExecutor` after every commit when `-Dfolio.invariants=true` (tests, fuzzing; off in production) — CI `Backend` |
| Reported numbers never change silently; the API shows what PP core computes | `GoldenReportsTest`: golden files in `backend/src/test/resources/golden/` (regenerate with `./gradlew test -PupdateGolden`, review the diff) and a pp-ref differential check against PP's own snapshot/performance index — CI `Backend` |
| No 5xx for any request the OpenAPI document allows | Schemathesis, `backend/scripts/api-fuzz.sh` on fixture data — `nightly-backend.yml` (report only) |
| Tests catch injected bugs in the write core | PIT `./gradlew pitest` — `nightly-backend.yml` (report artifact; not a gate yet) |
| Swarm findings reach GitHub only reproduced, deduped (all `agent-found` issues) and with a "which check would have caught this?"; the queue never double-runs a live task or counts a rate limit as a failure | `swarm.py consolidate-import` validation and `file` (dry run unless `--execute`), `tests/test_swarm.py` + seed-patch check (`./verify swarm`) — CI `Swarm tooling` (only when `.agents/skills/swarm-test/` changes) |
| English in code, docs and commits | none (review) |
| Only public, deployment-independent content in files, commits, PRs | none (review) |
