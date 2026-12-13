# Folio — Roadmap

This document tracks what has shipped in **Folio** and what is planned across upcoming releases. For system architecture and tech stack details, see [docs/architecture.md](architecture.md).

---

## `v0.1` — Read-Only MVP & Homelab Foundation (Shipped)

- **Build & Packaging:** Gradle task to fetch/extract pinned Portfolio Performance core JARs (SHA-256 verified), multi-stage multi-arch Dockerfile (`linux/amd64` + `linux/arm64`) published to `ghcr.io/r0gner/folio`, `docker-compose.yml`, and ~120–150 MiB idle RAM footprint.
- **File Registry & Safety:** Multi-file auto-discovery in `/data`, optional password support (`ClientFactory.load`), debounced `WatchService` auto-reload, per-file `ReentrantReadWriteLock`, Caffeine cache, and optimistic `mtime`/hash guard before any save.
- **EoD Quote Updater:** Configurable nightly scheduler updating historical EoD prices (`Security.prices`) and FX rates, saved atomically with daily backup retention.
- **Read-Only REST API (`/api/v1/files/{id}/...`):** Files, Accounts & Portfolios (Depots), Holdings, Performance (KPIs + daily timeseries), Instrument detail, Dividends/Earnings, Taxonomies, and Transactions — filterable by depot/account (`ClientFilter`), date range, and reporting currency.
- **Web App (PWA, Dark & Light Mode, EN + DE):** Overview dashboard, Holdings (`List | Donut`), Instrument detail, Dividends, Taxonomies (Drill-Down Donut, Over Time, Treemap), infinite-scroll Transactions, global depot/account filter, and automatic file switcher.

---

## `v0.2` — Safe Write API, MCP Server, PDF/CSV Import & Trades (Shipped)

- **Safe Write REST API & Reconciliation:** Atomic all-or-nothing `POST /transactions` (`?dryRun=true`, `skipDuplicates`, portable `[ref:<externalId>]` idempotency in `transaction.note`), `DELETE /transactions/{uuid}`, `GET /search/securities`, `POST`/`PATCH /instruments`, `PUT /instruments/{uuid}/taxonomies`, and `POST /reconcile` (holdings + cash balance verification).
- **Native Streamable HTTP MCP Server (`POST /mcp`):** JSON-RPC 2.0 MCP endpoint with 35 read/write/safety tools, accounting-rules resources (`folio://accounting-rules`, `folio://files/{id}/accounting-rules`), and the `folio-broker-sync` prompt enforcing `dryRun` → commit → `reconcile` → rollback-on-discrepancy for AI agents.
- **PDF & CSV Import (`POST /import/pdf`, `POST /import/csv` + Web UI):** Drag-and-drop multi-PDF and CSV import powered by Portfolio Performance's 100+ native bank extractors (`PDFImportAssistant` + `CSVImporter`) with mandatory `dryRun=true` preview before committing.
- **Activity, Pre-Write Backups & Accounting Rules (`/activity`):** Automatic fsynced Pre-Write Snapshot Backup before every structural mutation, 1-click safe restore, append-only JSONL Audit Log, and editable `/data/accounting-rules.md`.
- **Formally Verified Persistence Protocol:** Exhaustive zero-dependency BFS model checker (`.agents/skills/verify-folio-persistence/`) verifying 5 safety invariants across 89,059 reachable states in CI.
- **Trades & PWA Polish:** Matched FIFO Trades view (`/trades`) via PP `TradeCollector`, `Transactions | Trades | Dividends` security detail tabs with `▲ Buy` / `▼ Sell` chart markers, collapsible Desktop & Mobile navigation, and installable PWA prompt.
- **Accounts & Depots and Import Polish (`v0.2.7`):** Read-only `/accounts` view (balances with running-balance bookings per cash account, positions per depot, `GET /accounts/{uuid}/ledger`, MCP `folio_get_ledger`) with an active/inactive switch (`PATCH /accounts/{uuid}`); PDF import working outside OSGi, Android share target, broker-based depot preselection, and a leaner import dialog (add/remove files, clear duplicate marking, one bank per import). Paged lists auto-load via `InfiniteScrollSentinel`.
- **Agent Write Access, Quote Sources & New Navigation (`v0.2.8`):** Full agent write API over REST and MCP (accounts, depots, securities, transactions, taxonomies, watchlists, savings plans, files; 35 MCP tools) on atomic changesets; watchlists; ECB exchange rates; quote source credentials (PP account login, API keys, desktop `.prefs` import); Alerts with warnings, errors and a rotating log file; custom reporting periods shared with PP desktop; category filter as multi-select taxonomy tree; mobile filter sheet; first start without a portfolio file; faster PDF import with per-file progress; multi-arch images on `ghcr.io`; grouped sidebar with Settings and Log.
- **Changeset Log, Leaner Frontend & Faster CI (`v0.2.9`):** The Log shows the operations of each changeset (what changed, on which object); Vite 8 and echarts 6.1 with only the chart parts in use (about 0.5 MB less JavaScript, 0.4 s frontend builds); CI on Node 24 actions, jobs only for changed areas and a Docs check; refreshed docs, Feature Map and scripted README screenshots.
- **Allocation Donut & Faster Security Pages (`v0.2.10`):** Allocation donut in focus with persistent slice labels on desktop, optional category tree, touch scrubbing with a center readout and a legend linked to the ring, full-screen layout on phones; negative positions counted like PP desktop; security pages open fast even with thousands of bookings, trade markers at the execution price, Buchungen naming in German.
- **PP-Exact Figures, 250 Fixes & Calmer Charts (`v0.2.11`):** PP's own states shown (negative positions, no quote, cash in Holdings, negative categories), all-time period and consistent figures like PP desktop; CSV number format detected from the values; tables on tablets, inline list search, touch targets and print layout; open tabs follow external changes; edit conflicts for rules and quote-source keys; file ids without umlauts; price card with scrubbing in the header instead of tooltips on the security page, calendar date axis, clean period changes and full-screen cards, calmer Overview tooltip with booking details on hover (desktop); about 250 fixes from automated product testing and many new automatic checks.
- **Faster Saving (`v0.2.12`):** every change is saved in about 0.2 s instead of 1 s (PP's file format, compressed at a medium level); automated product testing with several AI models and per-tool usage limits.

---

## `v0.3` — Analysis vs. Data Management UI (`v0.3.0` – `v0.3.3`)

*Goal: Make Folio a clean, standalone Portfolio Performance replacement for daily curation without cluttering the read-only analysis views.*

See the full design and phased delivery specification in **[docs/v0.3-plan.md](v0.3-plan.md)**:

- **`v0.3.0` — Navigation & Information Architecture Cleanup:** Partly shipped in `v0.2.8`: sidebar groups `Portfolio` / `Analysis` with a pinned footer (`Alerts`, `Log`, `Settings`), quote sources and accounting rules in Settings. Still open: where the management pages (`Data`) go in that navigation, full-page import, non-blocking EoD staleness refresh.
- **`v0.3.1` — Securities, Quote Feeds & Taxonomy Assignment (`/manage/data/securities`):** Filterable securities table, Security Drawer/Editor with live `POST /instruments/{uuid}/test-quote` feed check, retire flag, and taxonomy assignment.
  - **Complete imports like PP desktop:** after a PDF/CSV import, list the securities it created and offer a quote source for each (suggestion/search, PP's own quote service as default), then fetch their prices right away, so an import never leaves securities without prices. Builds on the per-security quote source management above.
- **`v0.3.2` — Depots, Cash Accounts & File Management (`/manage/data/accounts`, `/manage/data/files`):** `POST`/`PATCH /portfolios` and `/accounts`, `.portfolio` export (`GET /files/{id}/download`). File management page for every portfolio file in the data folder: create a new one and import a PP file (same flows as the first-start welcome screen, shipped in `v0.2`), remove a file or switch its tracking off so it leaves the analysis views. The analysis views keep only a slim file switcher in the top bar, shown only when more than one file is tracked; no desktop-style tab bar.
- **`v0.3.3` — Manual Transaction Booking & Editing (`/manage/data/transactions`):** Atomic `PATCH /transactions/{uuid}` preserving PP cross-entry invariants, plus guided booking/edit UI for all transaction types.

---

## `v0.4` — On-Demand Intraday Quotes (SSE) & Saved Filters

- **On-Demand Intraday Quotes Engine (SSE):** Zero idle polling — intraday/near-time quotes (`Security.latest`) are fetched only while an active browser session is connected, kept strictly in memory (never written into `.portfolio` XML), and streamed via Server-Sent Events (`/api/v1/files/{id}/quotes/stream`).
- **Saved Filters:** Read and expose PP's native saved `CLIENT_FILTER_DEFINITIONS` (category filter and custom reporting periods shipped in `v0.2.8`).
- **Live Day View & Benchmarks:** Intraday P&L, top daily movers, and benchmark / CPI chart overlays.

---

## `v0.5` — Customizable Dashboards (Pre-1.0 Flagship)

User-configurable KPI and chart grid layouts (Overview widgets, custom date ranges, per-widget filters, multi-column responsive layouts).

### Architectural Decision to Finalize Before Implementation

Before implementing `v0.5`, Folio will explicitly decide between three dashboard persistence models:

| Option | Description | Trade-offs |
|---|---|---|
| **1. PP Native (`client.getDashboards()`)** | Read and write Portfolio Performance's built-in dashboard definitions directly inside the `.portfolio` file. | Full round-trip compatibility with PP Desktop, but tightly constrained to PP's desktop widget types and fixed column model, and mixes UI layout edits into financial file commits/backups. |
| **2. Folio-Native Storage (Outside `.portfolio`)** | Store dashboard layouts in a separate Folio config store under `/data` (e.g. `/data/dashboards.json`). | Full freedom for responsive desktop/mobile web grids and Folio-specific widgets; zero risk of polluting or mutating `.portfolio` XML; does not sync back to PP Desktop. |
| **3. Hybrid (Recommended Candidate)** | Store Folio dashboards outside `.portfolio` for clean responsive layouts, with optional one-way import from PP's `client.getDashboards()` to bootstrap existing PP Desktop dashboards. | Gives PP Desktop users instant migration while keeping `.portfolio` strictly financial data and letting Folio evolve modern web widgets freely. |

---

## `v0.6+` — Price Alerts, Savings Plans & Optional Broker Modules

- **Price Alerts:** Watchlists shipped in `v0.2.8`; add configurable price/drawdown alert notifications (Webhook / Pushover / Telegram).
- **Push notifications (Web Push for the installed PWA):** price alerts and "your agent processed something" (e.g. an import or booking done via MCP). Lives in the pinned sidebar footer next to Alerts and Settings. Open question: one inbox together with the existing Alerts (Meldungen, data problems such as broken quote feeds) with a per-type push switch, or a separate Notifications entry. Not started.
- **Savings Plans Overview:** Visualize and track PP native `client.getPlans()` (Sparpläne) in the web UI (already writable via REST/MCP since `v0.2.8`).
- **AI Auto-Classification:** Lightweight workflow to suggest and apply taxonomy classifications for unassigned securities.
- **Optional Decoupled Broker Modules:** Strictly opt-in, decoupled broker sync/execution adapters (configured externally via user tokens), keeping Folio core 100% broker-agnostic.

## Ideas (not scheduled)

Collected ideas without a version yet; inspired partly by Parqet's demo.

- **Privacy mode:** global toggle that hides all absolute amounts and shows only relative values (percentages, shares, returns), like the privacy switch in banking apps. Lets you show your allocation to others without revealing how much is invested.
- **Share button per view:** a share action on individual charts and views (allocation donut with its legend table, dividends chart, performance chart on the overview, …). It opens a share screen with a generated image laid out for sharing rather than a literal screenshot: lists are expanded (up to a limit) even if the page needs scrolling. The share screen has a Privacy toggle with live preview, then copy or share the image. Rolled out view by view, each with its own layout.
- **Wertpapier-/Firmenlogos:** show company logos on security pages and in lists. Needs source research first: free, reliable logo sources/APIs, their licensing, and caching in the data folder. PP's own built-in `Logo` image attribute serves as fallback and override.

## `v1.0` — Public Launch (announcement in the Portfolio Performance forum)

Launch checklist; nothing here ships before it is done.

- **Clarify the PP quote service with the PP maintainers.** Folio signs in to the Portfolio Performance quote service (feed `PP`) with PP's own OAuth client and fetches prices through PP core. PP's [terms](https://www.portfolio-performance.app/terms) describe the service for private use, accessed "via the Portfolio Performance app", and forbid passing data or access on to third parties. They neither allow nor forbid third-party clients explicitly. Ask the maintainers whether Folio is acceptable as a client before announcing it; adjust or drop the PP login otherwise.
- **One PP account per user.** The README already states it; a shared Folio instance must never serve one PP account's prices to several people.
- **Longer real-world use first:** run Folio daily for a while, have a second person set it up from the README quickstart, fix what they stumble over.
