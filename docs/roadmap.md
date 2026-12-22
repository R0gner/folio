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

## `v0.3` — Data Maintenance

*Goal: correct or enter everything PP users maintain by hand, in a separate data maintenance area that keeps the analysis views free of edit controls.*

The rules for masks, ⋯ menus and primary actions are [AGENTS.md](../AGENTS.md) §3.15.

- **Data Maintenance, Watchlists v2 & Readable Log (`v0.3.0`, shipped):** masks for bookings, accounts & depots, securities, classifications, savings plans and files, reached through ⋯ menus; automatic savings plan bookings and a stock split wizard; watchlists with per-list columns; a log that reads like what happened.
- **Redesigned Maintenance Masks, Safe File Deletion & Design System (`v0.3.1`, shipped):** direct-tree classification editor with dedicated overview page and inline rename (`EditableTitle`), two-column accordion for accounts & depots, proportional 2-stage portfolio file deletion with pre-delete archive snapshots (`backups/_deleted/`), a 4-tier Design System (`ConfirmDialog`, zero-dep `ColorPicker`, unified `⋯` top-bar actions), and 30+ visual, accessibility and state fixes from Swarm v3.2.
- **Still open in `v0.3`:**
  - **Global security search:** one search across all configured quote sources. New security and the watchlist use it; the booking mask and the import are still to come.

---

## `v0.4` — On-Demand Intraday Quotes & Saved Filters

- **On-Demand Intraday Quotes:** near-time quotes from the quote feeds of the file, loaded only while somebody looks and kept strictly in memory, never in the portfolio file ([ADR 0008](adr/0008-live-quotes.md)). Shown on the overview, holdings, dashboards, watchlists and security pages, with one switch in the settings.
- **Saved Filters:** PP's grouped accounts (`CLIENT_FILTER_DEFINITIONS`) as filter, shared with PP desktop, and depot + reference account as one filter ([ADR 0009](adr/0009-filter-tokens-are-a-union.md)). All reports, the API and MCP use them, and Folio creates, changes, sorts and deletes them.
- **Privacy mode (done):** one switch hides all amounts and share counts on this device; percentages, returns and prices stay.
- **Share a view as an image (done):** the ⋯ menu makes an image laid out for sharing, without amounts unless they are turned on: overview, securities, holdings, allocation, income and costs, monthly returns.
- **Price chart options (done):** average purchase price, logarithmic scale and markers for dividends, splits and notes on a security's price chart, chosen per device.
- **Holdings by classification (done):** the holdings list grouped by a classification with value, gain and weight per category.
- **Columns of your choice (done):** which figures Holdings, Securities and Watchlist show and in which order, also price changes from a day to five years, distance to the all-time high and limit prices; the security page shows its price range and all-time high.
- **Trades by security or classification (done):** the trades list grouped with the sums per group, filtered by profit or loss, plus the turnover rate.
- **Allocation over time as shares (done):** the stacked chart switches between value and percent.
- **Earnings per security and year (done):** the breakdown by security splits into years or the months of a year; the chart compares up to five years as running totals.
- **Savings plans overview (done):** amount per month, next bookings and a page per plan with everything it booked, also as a dashboard tile.
- **Rebalancing (done):** target against actual weight per category and what to buy or sell to get there, also with an amount to invest or withdraw, as a tab of Allocation.
- **Live Day View & Benchmarks:** `1D` on the overview and security pages shows the course of the day and the biggest movers; up to three benchmarks (also inflation, accounts, depots, groups and categories) in the return chart.

---

## `v0.5` — Customizable Dashboards (Pre-1.0 Flagship)

User-configurable KPI and chart grid layouts (Overview widgets, custom date ranges, per-widget filters, multi-column responsive layouts).

Dashboards are Folio's own and live beside the portfolio file ([ADR 0007](adr/0007-dashboards-beside-the-portfolio.md)). A one-time import of PP Desktop's dashboards may follow once Folio has enough widgets.

The tiles cover key figures (value, return, risk, costs), performance, allocation now and over time, holdings by category, target and actual weights, trades, the movers of the last trading day, earnings (also years compared) and securities without new closing prices.

---

## `v0.6+` — Price Alerts & Optional Broker Modules

- **Price Alerts:** Watchlists shipped in `v0.2.8`; add configurable price/drawdown alert notifications (Webhook / Pushover / Telegram).
- **Push notifications (Web Push for the installed PWA):** price alerts and "your agent processed something" (e.g. an import or booking done via MCP). Lives in the pinned sidebar footer next to Alerts and Settings. Open question: one inbox together with the existing Alerts (Meldungen, data problems such as broken quote feeds) with a per-type push switch, or a separate Notifications entry. Not started.
- **AI Auto-Classification:** Lightweight workflow to suggest and apply taxonomy classifications for unassigned securities.
- **Optional Decoupled Broker Modules:** Strictly opt-in, decoupled broker sync/execution adapters (configured externally via user tokens), keeping Folio core 100% broker-agnostic.

## Ideas (not scheduled)

Collected ideas without a version yet; inspired partly by Parqet's demo.

- **Customizable sidebar:** reorder views, hide or show them, add, rename, reorder and delete the section headings (the shipped sections become presets). Combined with configurable dashboards (`v0.5`), every user-built dashboard becomes a page of its own in the sidebar. Curated detail pages (security, account) stay fixed.
- **Wertpapier-/Firmenlogos:** show company logos on security pages and in lists. Needs source research first: free, reliable logo sources/APIs, their licensing, and caching in the data folder. PP's own built-in `Logo` image attribute serves as fallback and override.

## `v1.0` — Public Launch (announcement in the Portfolio Performance forum)

Launch checklist; nothing here ships before it is done.

- **Clarify the PP quote service with the PP maintainers.** Folio signs in to the Portfolio Performance quote service (feed `PP`) with PP's own OAuth client and fetches prices through PP core. PP's [terms](https://www.portfolio-performance.app/terms) describe the service for private use, accessed "via the Portfolio Performance app", and forbid passing data or access on to third parties. They neither allow nor forbid third-party clients explicitly. Ask the maintainers whether Folio is acceptable as a client before announcing it; adjust or drop the PP login otherwise.
- **One PP account per user.** The README already states it; a shared Folio instance must never serve one PP account's prices to several people.
- **Longer real-world use first:** run Folio daily for a while, have a second person set it up from the README quickstart, fix what they stumble over.
