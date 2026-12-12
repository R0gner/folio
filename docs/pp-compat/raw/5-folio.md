# Folio inventory: what Folio can do today (v0.2.10 = main, 2026-12-12)

Researcher: folio-inventar. Sources: repo `/home/user/folio` at tag v0.2.10 (= `origin/main`, HEAD ea5885a, nothing after the tag), `git show/ls-tree/grep <tag>` per tag, GitHub release notes (`gh api repos/R0gner/folio/releases`), `docs/api-contract.md` §17, `.agents/skills/verify-folio/features/*.md`, backend `core/model/CoreModels.java`, `core/ops/*.java`, `api/*Routes.java`, frontend `lib/routes.ts`, `hooks/useQueries.ts`, `pages/*`.

Method notes:
- Git history is **grafted at 25e8b8c** (inside v0.2.7..v0.2.8), so commit logs before that don't exist locally. "Since" for v0.1.0..v0.2.7 comes from checking whether a page, route, DTO field or MCP tool exists at each tag (`git show <tag>:...`, `git grep <tag>`) plus the release notes.
- Status values: ✅ full · 🟡 partial (reason given) · ❌ none. "UI" means the web UI. "API/MCP" means REST (`POST /files/{id}/changes`, or older dedicated endpoints) and MCP `folio_apply_changes` / dedicated tools. Every changeset op has been reachable via MCP since v0.2.8.
- What you can read through the API is listed under Anzeigen only when the web UI shows it. When the API returns data that the UI doesn't show, the Gaps column says so.

---

## 1. Release timeline (PP-parity-relevant capabilities only)

All releases published between 2026-12-10 and 2026-12-12 (UTC):

| Release | Date | PP-parity capabilities added |
|---|---|---|
| **v0.1.0** | 2026-12-10 | Reads `.portfolio`/`.xml` files, including encrypted ones (`FOLIO_FILE_PASSWORDS`), with several files and a file switcher. Hot reload on external edits, an mtime/hash guard and atomic save (works alongside PP desktop). **Overview** KPIs: total value, invested capital, absolute gain, TTWROR (+p.a.), IRR, max drawdown, cash, dividends, day change. **Performance chart** (Value / Return %), timeframe presets 1M/3M/YTD/1Y/3Y/5Y/Max, allocation donut with a taxonomy switcher. **Holdings** (list + donut, FIFO cost basis, gain, weight). **Security detail** (`/securities/:uuid`): price chart, position KPIs, bookings list. **Dividends** (KPIs dividends/taxes/net, monthly/annual bar chart, per-security table). **Taxonomies** (drill-down donut, stacked area "over time", treemap). **Transactions** feed (infinite scroll, search, type filter). Global **depot/account filter** (PP `PortfolioClientFilter`) and **reporting-currency selector** (PP FX converter). Manual + nightly **EoD quote refresh** (historical feeds). REST GET: files, accounts, overview, holdings, performance, instruments/{uuid}, dividends, taxonomies (+history), transactions. |
| v0.1.1 | 2026-12-10 | Buy/sell markers on the security price chart. |
| v0.1.2 | 2026-12-10 | Sortable tables (transactions `sortBy/sortDir`), per-security dividend drill-down (`/dividends/:uuid`), fullscreen price chart, donut center totals. |
| **v0.1.3** | 2026-12-10 | **Trades** view (`/trades`, `GET /trades`, PP `TradeCollector` FIFO: open/closed, P&L, return, IRR, holding period, win rate). Trades section on the security page. |
| v0.1.4 | 2026-12-10 | Security page: Transactions / Trades switch, trades total P&L. |
| v0.1.5 | 2026-12-10 | Display fixes only (IRR clamping). |
| v0.1.6 | 2026-12-10 | Inflow/outflow **cashflow bars** in the value chart (`PerformanceIndex.getTransferals`). **Dividends tab** on the security page. |
| v0.1.7 | 2026-12-10 | Cashflow tooltip on mobile. |
| **v0.2.0** | 2026-12-10 | First **write API** (REST only): `POST /transactions` (BUY, SELL, DELIVERY_IN/OUT, cash TRANSFER, all account types such as DEPOSIT/REMOVAL/DIVIDENDS/INTEREST/FEES/TAXES; dryRun, skipDuplicates, externalId), `DELETE /transactions/{uuid}`, `POST/PATCH /instruments` (name, isin, wkn, ticker, currency, feed, feedUrl, note, retired). PP online **security search** `GET /search/securities` (API only). |
| **v0.2.1** | 2026-12-10 | **PDF import** (PP `PDFImportAssistant`, 100+ banks) and **CSV import** (presets auto/scalable/traderepublic/xtb/generic), with dryRun preview → commit, in both UI and API. (MCP server introduced here, Folio-only.) |
| v0.2.2 | 2026-12-10 | `GET /instruments` (security master data incl. feeds and taxonomy refs, API/MCP only). |
| v0.2.3 | 2026-12-10 | **Taxonomy assignment** of a security via API: `PUT /instruments/{uuid}/taxonomies`, MCP `folio_assign_taxonomies`. |
| v0.2.4–v0.2.6 | 2026-12-10/11 | Nothing PP-relevant (UI/auth/PWA fixes, docs). |
| **v0.2.7** | 2026-12-11 | **Accounts & Depots** view (`/accounts`): cash balances, depot values, section totals; **account statement** with running balance; **depot statement** with positions and bookings (`GET /accounts/{uuid}/ledger`). **Active/inactive (retired) switch** for accounts/depots in the UI (`PATCH /accounts/{uuid}`). Import dialog picks the depot/account. |
| **v0.2.8** | 2026-12-12 | **Operation core**, `POST /changes` with 40+ ops: create/update/delete for accounts, depots, securities (incl. targetCurrency, calendar, latestFeed), prices (set/delete), split/note events, transactions (incl. SECURITY_TRANSFER, booking time, `transaction.update`), taxonomies/categories/assignments, watchlists, **savings plans** (incl. execute), **custom attributes**, file base currency. **Watchlists** view with create/rename/delete/add/remove in the UI and a watchlist star on the security page. **Custom reporting periods** (stored in the file, shared with PP desktop) with a period picker in the UI. **Category filter** (taxonomy multi-select, PP `ClientClassificationFilter`). **ECB exchange rates** loaded and refreshed. **Quote source credentials** (PP account login, API keys, desktop `.prefs` import). Stop quote fetching for one security (feed → MANUAL) from a warning. **New file / import PP file** in the browser (first start), `GET /files/{id}/download` (API). Settings: default reporting currency, theme, language. Security page: daily change %, events in the DTO. Transaction DTO gains externalId, fxRate, cross entry, counterparty. Booking detail sheets. |
| v0.2.9 | 2026-12-12 | Nothing PP-relevant (changeset details in the Log, build/CI). |
| **v0.2.10** | 2026-12-12 | Allocation donut: labeled slices, optional **category tree** (browse only), linked legend. **Negative positions counted like PP desktop** (loans/overdrawn accounts, weights add up to the net total). Trade markers at the execution price (`grossPricePerShare` in the DTO). Faster security pages. |

### Folio-only (not counted for PP parity)
v0.1.0: PWA, EN/DE, dark/light, `AUTH_MODE=none|password` + Bearer tokens, Docker multi-arch, `/dev/components` gallery, daily backups. v0.1.1: static GitHub Pages demo. v0.2.0: pre-write snapshot backups + restore, JSONL audit log, accounting rules (`GET`), broker **reconcile** (`POST /reconcile`), `FOLIO_READ_ONLY`, CORS allowlist, formally verified persistence model. v0.2.1: **MCP server** (17 tools, the `folio-broker-sync` prompt and the accounting-rules resource), Activity UI (audit log, backups with 1-click restore, rules). v0.2.2: editable accounting rules (UI + `PUT`), MCP `folio-discover-accounting-rules`. v0.2.3: MCP taxonomy tools, Markdown preview. v0.2.5: forward-auth expiry handling. v0.2.6: PWA install button. v0.2.7: Android **share target** for PDFs, MCP `folio_get_ledger`. v0.2.8: 35 MCP tools (`folio_apply_changes`, `folio_describe_operations`, …), **Alerts/notices** (warnings and errors, error log, rotating log file), Log page, `ghcr.io` images, grouped sidebar. v0.2.9: Log shows the operations of each changeset. No push notifications yet (roadmap v0.6+).

---

## 2. Capability table (state v0.2.10)

Legend: ✅ / 🟡 / ❌, plus the release it first appeared in.

| Area | Capability | Anzeigen | Bearbeiten UI | Bearbeiten API/MCP | Evidence | Gaps/notes |
|---|---|---|---|---|---|---|
| **Datei & Speichern** | Open `.portfolio`/`.xml`, several files, switcher | ✅ v0.1.0 | – | ✅ v0.1.0 (auto-discovery) | `GET /files`, `PortfolioRegistry`, header file selector shown when >1 file | No tab bar; switcher appears only when there are 2+ files. |
| | Encrypted files | ✅ v0.1.0 | ❌ | ❌ | `FOLIO_FILE_PASSWORDS` env | Password only via env. No UI to enter it, can't create or encrypt files. |
| | Save (atomic) next to PP desktop, hot reload | ✅ v0.1.0 | ✅ implicit on every write | ✅ | `PersistenceService`, WatchService, mtime/SHA-256 guard | No "Save as" or format choice. Saves in the file's existing format. |
| | New file | – | ✅ v0.2.8 (first start only) | ✅ v0.2.8 `POST /files`, MCP `folio_create_file`, `file.update baseCurrency` | `first-start.md`, `useAddPortfolioFileMutation` | Create UI only appears when no file exists (file management page is planned for v0.3.2). |
| | Import a PP file (upload) | – | ✅ v0.2.8 (first start) | ✅ v0.2.8 `POST /files/import` | `first-start.md` | Same first-start-only limitation. |
| | Download/export the file | ❌ | ❌ | ✅ v0.2.8 `GET /files/{id}/download` | `WriteRoutes.java:60` | No download button in the UI. |
| | Backups/restore | ✅ v0.2.1 (Log → Backups) | ✅ v0.2.1 restore | ✅ v0.2.0 | `/backups`, `folio_restore_backup` | Folio-specific mechanism. PP only writes backup copies. |
| **Wertpapiere** | Security detail page (name, ISIN, WKN, ticker, price, position) | ✅ v0.1.0 | – | – | `InstrumentDetailPage.tsx`, `GET /instruments/{uuid}` | The UI shows name/ISIN/WKN/ticker/price/daily change only. Feed, note, events, calendar and target currency are not shown (DTO has feed, note, events). |
| | All securities list (incl. not held, retired) | ❌ (only holdings, watchlist picker) | – | ✅ read v0.2.2 `GET /instruments`, MCP `folio_list_instruments` | `InstrumentsListReport` | No securities list page (planned for v0.3.1). |
| | Create security | – | ❌ | ✅ v0.2.0 (`POST /instruments`), full v0.2.8 `instrument.create` | `InstrumentOps.CreateInput` | |
| | Edit master data / retire | – | 🟡 v0.2.8: only feed → MANUAL ("stop quote fetching") from Alerts | ✅ v0.2.0 (PATCH), v0.2.8 `instrument.update` (+targetCurrency, calendar, latestFeed) | `NoticesPage.tsx`, `useSetQuoteFeedMutation` | No security editor in the UI. |
| | Delete security | – | ❌ | ✅ v0.2.8 `instrument.delete` (only without transactions and plans) | | |
| | Online security search (PP `SecuritySearchProvider`) | ❌ | ❌ | ✅ v0.2.0 `GET /search/securities`, `folio_search_securities` | `WriteRoutes.java:93` | |
| | Security events (splits, notes) | ❌ (DTO `events` v0.2.8, not rendered) | ❌ | 🟡 v0.2.8 `instrument.addEvent`/`deleteEvent` | `InstrumentOps.EventInput` | STOCK_SPLIT only **records** the event and does **not** adjust shares or prices (no PP split wizard). DIVIDEND_PAYMENT events can only be deleted. |
| | Custom attributes (security, account, depot, plan) | ❌ | ❌ | ✅ v0.2.8 `attributeType.*`, `attributes.set`, `GET /attributes` | `AttributeOps.java` | Limit price, logo and bookmark-type attributes are read-only (`writable:false`). |
| | Taxonomy assignment of a security | 🟡 v0.1.0 (positions inside the taxonomy donut) | ❌ | ✅ v0.2.3 (`PUT …/taxonomies`), v0.2.8 `instrument.classify`, `taxonomy.assign` | | |
| **Kurse & Kursquellen** | Historical price chart | ✅ v0.1.0 (+buy/sell markers v0.1.1, at execution price v0.2.10) | – | – | `PriceHistoryChart`, `PricePoint(date, close)` | Close only. No high/low/volume, no price table view. |
| | Manually add or delete prices | – | ❌ | ✅ v0.2.8 `instrument.setPrices`, `instrument.deletePrices` | | Close only. |
| | EoD quote update (historical feeds) | ✅ status/notices | ✅ v0.1.0 "Refresh EoD quotes" button + nightly scheduler | ✅ v0.1.0 `POST /quotes/refresh`, v0.2.8 `instrument.refreshQuotes` (single security) | `PortfolioClientAdapter.refreshQuotes` → `QuoteFeed.getHistoricalQuotes` | **Latest/intraday feed (`latestFeed`) is stored but never fetched** (SSE live quotes planned for v0.4). |
| | Configure a quote feed per security | ❌ (feed not shown) | 🟡 only "stop" (MANUAL) v0.2.8 | ✅ v0.2.0 feed/feedUrl, v0.2.8 latestFeed/latestFeedUrl + `POST /instruments/test-feed` / `folio_test_quote_feed` | | No feed picker or test in the UI. |
| | Quote source credentials (PP account, API keys, prefs import) | ✅ v0.2.8 Settings → Quote sources | ✅ v0.2.8 | ✅ v0.2.8 `/quote-sources/*` | `QuoteSourcesSettings.tsx` | Comparable to PP preferences. |
| | Exchange rates (ECB) | ❌ no rates view | – | – | `ExchangeRateService` (v0.2.8) | Loaded and refreshed automatically. Before v0.2.8 only PP's fixed 2015 rates were used. No custom FX series. |
| **Konten & Depots** | List cash accounts + depots with balance/value, totals | ✅ v0.2.7 (`/accounts`) | – | ✅ read v0.1.0 `GET /accounts` | `AccountsPage.tsx`, `AccountsSummary` | |
| | Account statement (bookings + running balance) | ✅ v0.2.7 | – | ✅ v0.2.7 ledger | `LedgerPanel.tsx`, `LedgerReport` | |
| | Depot statement (positions + bookings) | ✅ v0.2.7 | – | ✅ v0.2.7 | `LedgerPosition` | |
| | Create, rename, change currency/reference account/note | – | 🟡 v0.2.8 only on first start (first account + depot) | ✅ v0.2.8 `account.create/update`, `depot.create/update` | `AccountOps.java` | Currency change only allowed without transactions. |
| | Active/inactive (retired) | ✅ v0.2.7 (Active / All filter) | ✅ v0.2.7 switch in the statement header | ✅ v0.2.7 `PATCH /accounts/{uuid}`, v0.2.8 ops | `usePatchAccountMutation` | |
| | Delete account/depot | – | ❌ | ✅ v0.2.8 (only without transactions) | | |
| **Buchungen** | Transaction feed (all types, search, type filter, sort, paging) | ✅ v0.1.0 (sort v0.1.2, detail sheet v0.2.8) | – | ✅ v0.1.0 `GET /transactions` | `TransactionsPage.tsx`, `BookingSheet.tsx` | The UI type filter lacks INTEREST_CHARGE, FEE_REFUND and TAX_REFUND. Fees/taxes appear as totals only, without a per-unit breakdown. |
| | Book buy/sell/delivery | – | ❌ | ✅ v0.2.0 (REST), v0.2.8 `transactions.create` (+time) | `CreateTransactionItem` | Only one `fees` and one `taxes` value per booking (no list of units). FX via `fxRate`. |
| | Book deposit/removal/dividend/interest/fees/taxes (+refunds, interest charge) | – | ❌ | ✅ v0.2.0 / v0.2.8 | | |
| | Cash transfer between accounts (incl. FX) | – | ❌ | ✅ v0.2.0 `TRANSFER` | | |
| | Security transfer between depots | – | ❌ | ✅ v0.2.8 `SECURITY_TRANSFER` | | |
| | Edit booking | – | ❌ | ✅ v0.2.8 `transaction.update` (re-booked, **new UUID**) | `TransactionOps.UpdateInput` | |
| | Delete booking (incl. coupled entry) | – | ❌ | ✅ v0.2.0 `DELETE /transactions/{uuid}`, v0.2.8 `transaction.delete` | | |
| | Duplicate detection / idempotency | – | ✅ in import v0.2.1 | ✅ v0.2.0 (`skipDuplicates`, `[ref:externalId]`) | PP `DetectDuplicatesAction` | |
| **Import & Export** | PDF import (PP extractors) | ✅ preview v0.2.1 | ✅ v0.2.1 (drag & drop, depot/account preselected v0.2.7, progress v0.2.8) | ✅ v0.2.1 `POST /import/pdf`, v0.2.8 `import.pdf` | `ImportModal.tsx` | One bank per import. |
| | CSV import | ✅ v0.2.1 | ✅ v0.2.1 (presets auto/scalable/traderepublic/xtb) | ✅ v0.2.1 | | No column-mapping wizard as in PP: presets only (generic/auto). |
| | Import a PP file | – | ✅ v0.2.8 (first start) | ✅ v0.2.8 | | |
| | Export (CSV, PP export wizards) | ❌ | ❌ | 🟡 v0.2.8 whole file via `/download` only | | No CSV/JSON export of views. |
| **Sparpläne** | List savings plans (interval, amount, last/next execution) | ❌ | ❌ | ✅ read v0.2.8 `GET /plans`, `folio_list_plans` | `PlanOps.PlanState` | No UI (roadmap v0.6+). |
| | Create/edit/delete plan | – | ❌ | ✅ v0.2.8 `plan.create/update/delete` | | Plan `type` can't be changed after creation. |
| | Execute plan (book due executions) | – | ❌ | ✅ v0.2.8 `plan.execute` | | Not triggered automatically. Nothing books `autoGenerate` plans on load the way PP does at startup (only the flag is stored). |
| **Watchlists** | Show watchlist (price, date, daily change) | ✅ v0.2.8 | – | ✅ v0.2.8 `GET /watchlists` | `WatchlistsPage.tsx` | No configurable columns. |
| | Create/rename/delete, add/remove securities | – | ✅ v0.2.8 (+star on security page, swipe-remove with undo) | ✅ v0.2.8 `watchlist.*` | `WatchlistButton.tsx` | Only securities already in the file can be added (no online search). |
| **Klassifizierungen & Rebalancing** | Taxonomy views: donut drill-down, over time, treemap | ✅ v0.1.0 (labels/tree v0.2.10) | – | ✅ v0.1.0 `GET /taxonomies`, `/history` | `TaxonomiesPage.tsx` | Several taxonomies with a switcher. |
| | Category tree (actual weights, unassigned value) | ✅ v0.2.10 (browse only) | – | – | `TaxonomyTree.tsx` | |
| | Create/edit/delete taxonomy and categories (name, color, note, target weight, move) | ❌ (no note or target shown) | ❌ | ✅ v0.2.8 `taxonomy.*`, `category.*` (+PP templates) | `TaxonomyOps.java` | |
| | Assign securities and accounts to categories (weights) | – | ❌ | ✅ v0.2.3 (security), v0.2.8 `taxonomy.assign` (security or cash account) | | No drag & drop UI. |
| | Rebalancing (target vs. actual, delta) | ❌ | ❌ | 🟡 `targetWeight` in the `/taxonomies` DTO since v0.1.0 | `TaxonomyCategoryNode.targetWeight` | No rebalancing view and no computed delta. Planned. |
| **Vermögensaufstellung** | Holdings as of today (securities: shares, price, value, FIFO cost basis, gain, weight) | ✅ v0.1.0 | – | ✅ v0.1.0 `GET /holdings` | `HoldingsPage.tsx`, `HoldingItem` | **FIFO only, no moving average.** The UI hides closed positions (`includeZero=false`). Cash is not in the holdings list (shown in Overview KPIs and on `/accounts`). |
| | Holdings at a past date | ❌ | – | ✅ v0.1.0 `asOf`/`to` param | `PortfolioRoutes.java:99` | The UI always shows today. |
| | Grouped by taxonomy, configurable columns | 🟡 donut per taxonomy only | – | – | | No grouped table. |
| **Performance & Rendite** | TTWROR, TTWROR p.a., IRR, absolute gain, invested capital | ✅ v0.1.0 | – | ✅ v0.1.0 `/overview`, `/performance` | `OverviewKpis`, `PerformanceKpis` | |
| | Performance chart (value / cumulative return) with cashflows | ✅ v0.1.0 (cashflow bars v0.1.6) | – | ✅ | `PerformanceChart` | One series. No per-depot or per-security comparison chart. |
| | Breakdown (realized/unrealized gain, dividends, interest, fees, taxes) | 🟡 v0.1.0 (gain, dividends, cash KPIs) | – | ✅ v0.1.0 (`realizedGain`, `unrealizedGain`, `interest`, `fees`, `taxes`) | `OverviewReports` via `ClientPerformanceSnapshot` | No full PP "Berechnung" (calculation) breakdown table. |
| | Per-security performance (TTWROR/IRR per holding) | 🟡 security page shows gain/cost/dividends | – | ✅ v0.1.0 (`HoldingItem.ttwror/irr`, `InstrumentPosition`) | | No PP "Wertpapiere" performance table with all columns. |
| **Risiko-Kennzahlen** | Max drawdown | ✅ v0.1.0 (Overview "DD") | – | ✅ v0.1.0 (+`maxDrawdownFrom/To`) | `PerformanceKpis` | |
| | Volatility | ❌ | – | ✅ v0.1.0 `volatility` | | Not rendered. No semivariance, Sharpe, or risk/return chart. |
| **Erträge** | Dividends + interest by month/year, taxes, net | ✅ v0.1.0 | – | ✅ v0.1.0 `/dividends` | `DividendsPage.tsx`, `DividendReports` | Counts DIVIDENDS, INTEREST, INTEREST_CHARGE and TAX. No gross/net toggle, no grouping by account, no yield/forecast/calendar. |
| | Per-security payments | ✅ v0.1.2 (drill-down), v0.1.6 security tab | – | ✅ | `SecurityDividends`, `DividendPayment` | |
| **Trades & Gewinne** | Trades (open/closed, P&L, return, IRR, holding period, win rate) | ✅ v0.1.3 | – | ✅ v0.1.3 `/trades` | `TradesPage.tsx`, PP `TradeCollector` | FIFO matching (PP standard). |
| | Realized gains | 🟡 via trades and the Overview KPI | – | ✅ `realizedGain` | | No realized-gains tax report. |
| **Dashboard** | Overview page (fixed layout: KPIs, hero chart, allocation donut) | ✅ v0.1.0 | ❌ | ❌ | `OverviewPage.tsx` | PP **custom dashboards (`client.getDashboards()`) not read or written** (roadmap v0.5). |
| **Filter, Zeiträume & Währungen** | Depot or account filter | ✅ v0.1.0 | – | ✅ v0.1.0 `?filter=<uuid>` | `ClientViews.applyFilter` → `PortfolioClientFilter` | **At most one depot OR one account** per filter. No combinations. |
| | Category filter (taxonomy multi-select) | ✅ v0.2.8 | – | ✅ v0.2.8 `?filter=<tax>:<cat>` | PP `ClientClassificationFilter` | |
| | Saved PP client filters (`CLIENT_FILTER_DEFINITIONS`) | ❌ | ❌ | ❌ | | Roadmap v0.4. |
| | Timeframe presets 1M/3M/YTD/1Y/3Y/5Y/Max | ✅ v0.1.0 | – | ✅ `from`/`to` | `TimeframeBar.tsx` | |
| | Custom reporting periods (PP codes, stored in file) | ✅ v0.2.8 | ✅ v0.2.8 add/remove (16 types) | ✅ v0.2.8 `reportingPeriod.add/remove`, `reportingPeriods.set`, `GET /reporting-periods` | `PeriodPicker.tsx`, `ReportingPeriodOps` | Reordering is API only (`reportingPeriods.set`). |
| | Reporting currency | ✅ v0.1.0 (top bar), v0.2.8 moved to Settings | ✅ | ✅ `?currency=` | `SettingsPage.tsx` | Device preference, not stored in the file. |
| **Benchmarks** | Benchmark / CPI overlay | ❌ | ❌ | ❌ | | Roadmap v0.4. |
| **Ansicht & Personalisierung** | Theme, language (EN/DE), sidebar, list/donut toggles, persisted sort/filters | ✅ v0.1.0+ | ✅ | – | `usePersistentState` | No column chooser, no saved views. PP's per-view config sets are not read. |
| **Einstellungen** | Quote source keys / PP login | ✅ v0.2.8 | ✅ v0.2.8 | ✅ | see above | |
| | Default reporting currency, theme, language | ✅ v0.2.8 | ✅ v0.2.8 | – | `settings.md` | |
| | File base currency | ❌ | ❌ (set at creation) | ✅ v0.2.8 `file.update` (only without transactions) | `FileOps` | |
| | Attribute types, bookmarks, PP preferences such as cost method | ❌ | ❌ | 🟡 attribute types v0.2.8, bookmarks ❌ | | PP **Bookmarks** (`Settings.getBookmarks`) not exposed. No cost-method setting (FIFO hardcoded). |

---

## 3. Data-model field coverage (v0.2.10)

R = readable via REST/MCP DTO. W = writable via operation input (`core/ops`). "–" = not exposed.

**Security**
- R (`SecurityInfo` + `InstrumentMetadata`): uuid, name, isin, wkn, ticker, currency, targetCurrency, calendar, feed, feedUrl, latestFeed, latestFeedUrl, note, retired, latestPrice, latestPriceDate, changePct, previousPriceDate, priceCount, taxonomies (taxonomyName, categoryPath). Events and attributes come via separate DTOs.
- W (`instrument.create/update`): name, isin, wkn, ticker, currency, targetCurrency, calendar, feed, feedUrl, latestFeed, latestFeedUrl, note, retired, fetchQuotes.
- Not exposed: onlineId, updatedAt, feed properties (`getProperties`/`getPropertyValue`, e.g. feed-specific settings), latest quote (`LatestSecurityPrice` high/low/volume), logo.

**Account (cash)**
- R: uuid, name, currency, retired, balance, balanceInReportingCurrency, note (ledger), attributes (`/attributes`).
- W: name, currency (only without transactions), note, retired, plus delete (only without transactions). Attributes via `attributes.set`.

**Portfolio (depot)**
- R: uuid, name, referenceAccountUuid, referenceAccountName, retired, marketValue, positionsCount, note (ledger), positions (securityUuid, name, isin, shares, price, priceDate, marketValue, weight), attributes.
- W: name, referenceAccountUuid, note, retired, plus delete (only without transactions). Attributes.

**AccountTransaction / PortfolioTransaction / BuySellEntry / transfers**
- R (`TransactionItem`): uuid, date, dateTime, source (account/portfolio), type, amount, currency, amountInReportingCurrency, shares, price, fees, taxes, securityUuid/Name/Isin, portfolioUuid/Name, accountUuid/Name, note, externalId, fxRate, crossTransactionUuid, counterpartyUuid/Name. Also `InstrumentTransaction.grossPricePerShare` (v0.2.10) and `LedgerEntry` (running balance).
- W (`CreateTransactionItem`, `transaction.update`): type (BUY, SELL, DELIVERY_INBOUND, DELIVERY_OUTBOUND, DEPOSIT, REMOVAL, DIVIDENDS, INTEREST, INTEREST_CHARGE, FEES, FEE_REFUND, TAXES, TAX_REFUND, TRANSFER, SECURITY_TRANSFER), date, time, amount, currency, shares, fees, taxes, fxRate, securityUuid, portfolioUuid, toPortfolioUuid, accountUuid, fromAccountUuid, toAccountUuid, externalId (stored as `[ref:…]` in note), note.
- Not exposed: individual `Unit`s (only summed fees/taxes; no GROSS_VALUE forex unit read), `updatedAt`, transaction attachments or source document, ex-date on dividends.

**InvestmentPlan**
- R (`PlanState`): name, type, securityUuid, securityName, portfolioUuid, accountUuid, currency, start, intervalMonths, intervalWeeks, amount, fees, taxes, autoGenerate, note, lastExecution, nextExecution, transactionCount. Attributes too.
- W: name/newName, type (create only), securityUuid, portfolioUuid, accountUuid, start, intervalMonths|intervalWeeks, amount, fees, taxes, autoGenerate, note, plus `plan.execute`.
- Not exposed: list of generated transactions per plan (count only).

**Watchlist**
- R: name, securities[] (uuid, name, isin, ticker, currency, latestPrice, latestPriceDate, changePct, previousPriceDate).
- W: name/newName, securityUuids (replace), add, remove, delete. Addressed by name.

**Taxonomy / Classification / Assignment**
- R (`/taxonomies`): taxonomy id, name, totalValue, unassignedValue. Category: id, name, color, targetWeight, actualValue, actualWeight, children, items (kind, uuid, name, value, weight), positions. History: per-category values per date. Op results (`TaxonomyState`) also return category parentId, path, note.
- W: taxonomy name, template (PP templates), delete. Category name, color, note, weight (target), parentId (move), position, delete. Assignment of a security or cash account → categories with weight 1..10000.
- Not exposed in read DTOs: category `note`, assignment `rank`, taxonomy dimensions/source.

**SecurityPrice**
- R: date, close (`PricePoint`), latestPrice/date, previous-price change.
- W: `instrument.setPrices` (date, close), `instrument.deletePrices` (from, to).
- Not exposed: LatestSecurityPrice high/low/volume/previousClose.

**SecurityEvent**
- R (`SecurityEventInfo`, v0.2.8): date, type, details. In the API only, not in the UI.
- W: add STOCK_SPLIT/NOTE (date, details). Delete STOCK_SPLIT/NOTE/DIVIDEND_PAYMENT. Splits don't adjust history.

**AttributeType / Attributes**
- R (`TypeState`): id, name, columnLabel, target (SECURITY/ACCOUNT/DEPOT/PLAN), kind, writable. Values per entity (target, uuid, name, values map).
- W: create (name, columnLabel, target, kind ∈ TEXT, NUMBER, AMOUNT, PERCENT, SHARES, DATE, BOOLEAN), update (name, columnLabel), delete. Values via `attributes.set`. LimitPrice, Image/logo and Bookmark kinds are read-only.

**Dashboard**: – (not read, not written).

**Bookmark** (client settings bookmarks): –.

**ConfigurationSet / ReportingPeriod / ClientFilter**
- ReportingPeriod: R: code, type, params, from, to, `stored` flag. W: add, remove, set (ordered list). Stored in the file's `reporting-periods` configuration set, so PP desktop sees it.
- ClientFilter: ad-hoc only via the `filter` query (one depot or account UUID plus any taxonomy categories). Saved `CLIENT_FILTER_DEFINITIONS` are not read or written.
- Other ConfigurationSets (view column configs, dashboards' settings, etc.): –.

**Client-level**
- R: baseCurrency (files list). W: `file.update baseCurrency` (only without transactions).
- Not exposed: client `properties`, settings other than attribute types and reporting periods.
