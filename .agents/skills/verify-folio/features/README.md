# Folio Verification Feature Map

This directory is the maintained source of truth for verifying all user-facing behavior of **Folio**. Every coding agent that adds or changes a user-facing feature must add or update the corresponding feature file here and prove it live.

> **Status:** Maintained since `v0.1`, last brought up to date for `v0.2.8`. Proven via [`../SKILL.md`](../SKILL.md) and [`../scripts/control-folio.mjs`](../scripts/control-folio.mjs). Update the relevant feature file and re-prove live whenever a user-facing behavior changes.

## Baseline Preconditions

- Launch Folio against a disposable copy of `fixtures/` (never against a user's real portfolio directory).
- Set `FOLIO_DATA_DIR=/tmp/folio-verify-$RUN_ID` and an isolated port so concurrent runs never collide.
- Run the verification harness `doctor` check and confirm healthy status, expected URL, data directory, and build version before driving any feature.
- Never drive an instance that was not started by the current verification run.

## Driving Conventions

- Start every recipe from the baseline state unless its `Preconditions:` say otherwise.
- Prefer ARIA roles and accessible names over CSS selectors or DOM positions.
- Treat every command as literal; keep quoted names and flags unchanged.
- Verify both UI rendering and underlying API/file side effects where applicable.
- Clean up disposable state after the run, **never** deleting captured proof artifacts.

## Proof & Skip Reporting

- Capture both the user action and the resulting observable state (not just a final screenshot).
- UI proof includes an accessibility/ARIA snapshot and a screenshot showing Folio's rendered state.
- API proof includes the exact command, HTTP status, and key response fields.
- Mutation proof (from `v0.2` / EoD quote saves) includes reloading from disk and confirming persistence + atomic safety.
- Report an unreachable path honestly with the attempted command and the unmet precondition; never report a skipped entry point as verified via a different path.

## Feature Entry Contract

Every feature file `<feature-id>.md` starts with an H1 title and one concise paragraph describing the user-visible behavior, followed by **exactly four H2 sections** in this order:

1. `## Sub-features` — short IDs with one line per behavior.
2. `## How to get to it (user POV)` — every user entry point (nav link, shortcut, URL, API endpoint).
3. `## Driving it with <harness>` — starts with `Preconditions:` and uses labeled bullets pairing each user action with an exact command and observable result.
4. `## Gotchas` — traps, edge cases, or fixture limitations that can invalidate a run.

Keep implementation details out of the map. Document only user paths, stable handles, required state, commands, and observable proof.

## Features

- [`dashboard-overview.md`](dashboard-overview.md) — Portfolio KPIs, performance chart, timeframe pills incl. custom reporting periods, allocation donut, app shell navigation and PWA.
- [`dashboards.md`](dashboards.md) — The user's own dashboards: view, tiles with their own period and filter, templates, order, rename, delete.
- [`depot-and-file-filtering.md`](depot-and-file-filtering.md) — Global depot/account and category filter, reporting currency, and multi-file switcher.
- [`holdings-and-instrument-detail.md`](holdings-and-instrument-detail.md) — Sortable/searchable holdings table (Desktop), card list (Mobile), and single-instrument detail view.
- [`accounts-and-depots.md`](accounts-and-depots.md) — Read-only list of cash accounts (balance) and depots (value), with per-item statement: running-balance bookings or current positions.
- [`watchlists.md`](watchlists.md) — PP watchlists: list with prices, create/rename/delete, add securities, star on the security page.
- [`first-start.md`](first-start.md) — empty data folder: welcome screen to import a PP file or create a new portfolio.
- [`quote-sources-and-notices.md`](quote-sources-and-notices.md) — PP account login, API keys (typed, uploaded or mounted desktop prefs), Alerts (warnings + errors) with nav badge.
- [`privacy-mode.md`](privacy-mode.md) — hides all amounts and share counts on this device; percentages and prices stay.
- [`share-image.md`](share-image.md) — a view as an image to share, copy or save, without amounts unless turned on.
- [`settings.md`](settings.md) — Settings page: theme, language, default currency, quote sources and accounting rules.
- [`performance.md`](performance.md) — How a period's result came about: calculation from the initial to the final value, monthly returns, winners and losers.
- [`trades.md`](trades.md) — Native FIFO-matched open & closed trades (`TradeCollector`), KPIs, status filters, sorting, and per-security Trades table.
- [`dividends-and-taxonomies.md`](dividends-and-taxonomies.md) — Monthly/annual dividend breakdown and taxonomy Donut/Treemap allocation views.
- [`transactions-feed.md`](transactions-feed.md) — Searchable, type-filterable, paginated transaction history across accounts and depots.
- [`data-maintenance.md`](data-maintenance.md) — Maintenance masks (v0.3): entry through ⋯ menus, accounts & depots and bookings masks with drafts.
- [`securities-management.md`](securities-management.md) — Securities mask (v0.3): all securities, master data, quote feeds with test, price table, events, classification tab.
- [`taxonomy-management.md`](taxonomy-management.md) — Classification mask (v0.3): taxonomies from templates, category tree, weights, assignments.
- [`savings-plans.md`](savings-plans.md) — Savings plans: amounts per month, next bookings, one page per plan, and the mask (create/edit/delete, book due executions).
- [`files-management.md`](files-management.md) — Files mask (v0.3): list, download, open, base currency, new or imported file.
- [`agent-write-api.md`](agent-write-api.md) — Operation catalog and atomic changesets over REST (`/changes`) and MCP (`folio_apply_changes`), one backup per batch.
- [`mcp-and-import.md`](mcp-and-import.md) — Streamable HTTP MCP server (`/mcp`), safe atomic Write & Reconciliation API, PDF/CSV import modal with per-file progress, and `/activity` (Log: activity entries with their operations, Backups + Restore).
- [`eod-quote-update-and-reload.md`](eod-quote-update-and-reload.md) — EoD quote refresh, atomic save, external file-watcher auto-reload, and password/Bearer auth.
