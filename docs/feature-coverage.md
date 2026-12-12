# Portfolio Performance vs. Folio — Feature Coverage Matrix

This document provides an honest, ground-truth comparison between [Portfolio Performance](https://github.com/portfolio-performance/portfolio) (Core `0.91.0`) and **Folio v0.2.8**, along with what Portfolio Performance stores natively inside `.portfolio` / `.xml` files so future Folio versions can unlock those features without inventing proprietary formats.

---

## 1. Executive Summary (v0.2.8)

| Dimension | Estimated Coverage | Notes |
|---|---:|---|
| **Core Portfolio Read & Analytics** | **~65%** | Daily-driver read views (Overview, Performance, Holdings, Security detail, Dividends, Taxonomies, Transactions, Accounts & Depots, Trades, Watchlists), category filter and PP's custom reporting periods. |
| **Data Maintenance & Automation** | **~60% (API) / ~25% (UI)** | Agents can change nearly the whole PP model via REST/MCP changesets; the web UI covers import, quote sources, watchlists and backups. Manual editing UIs follow in v0.3. |
| **Advanced PP Analytics & Customization** | **~15%** | Custom dashboards, saved client filters, benchmarks, rebalancing and savings plan views are still open. |
| **Overall PP Feature Parity** | **~40–45%** | Focus stays on native file compatibility, exact PP math, homelab deployment and a clean mobile/desktop UX. |

---

## 2. Feature Coverage Matrix

Legend: `✅ Implemented` · `🟡 Partial` · `📋 Planned` · `❌ Not in Scope`

| Category | Portfolio Performance Capability | Stored Natively in `.portfolio`/`.xml`? | Folio Backend API | Folio Web UI | Target Version |
|---|---|---|---|---|---|
| **Files & Persistence** | Read `.portfolio` (binary/zip) & `.xml` files | Yes (`ClientFactory`) | ✅ Multi-file auto-discovery | ✅ Auto file switcher (>1 file) | v0.1 |
| **Files & Persistence** | Password-protected / encrypted files | Yes (`SaveFlag.ENCRYPTED`) | ✅ `FOLIO_FILE_PASSWORDS` | ✅ Transparent | v0.1 |
| **Files & Persistence** | Coexistence with PP Desktop (hot-reload + conflict guard) | N/A | ✅ WatchService + mtime/SHA-256 guard + atomic move + daily backups | ✅ Auto-reflects latest revision | v0.1 |
| **Portfolio Overview** | Total value, invested capital, absolute/unrealized/realized gain | Computed (`ClientSnapshot`, `ClientPerformanceSnapshot`) | ✅ `GET /overview` | ✅ KPI grid + global timeframe bar | v0.1 |
| **Portfolio Overview** | TTWROR, annualized TTWROR, IRR, volatility, max drawdown | Computed (`PerformanceIndex`, `Risk`) | ✅ `GET /overview`, `/performance` | ✅ KPI cards + chart | v0.1 |
| **Portfolio Overview** | Daily performance & wealth timeseries | Computed (`PerformanceIndex`) | ✅ `GET /performance` | ✅ ECharts (Return % / Value toggle, fullscreen, touch scrub) | v0.1 |
| **Portfolio Overview** | Benchmark / CPI comparison overlay on chart | Yes (`Security` / `EurostatHICP`) | 📋 Planned | 📋 Planned | v0.3 |
| **Portfolio Overview** | Customizable multi-widget Dashboards | Yes (`client.getDashboards()` — columns, widgets, configs) | 📋 Planned (readable natively) | 📋 Planned | v0.3 / v0.4 |
| **Holdings & Instruments** | Open positions, shares, FIFO cost basis, unrealized P&L, weight | Computed (`LazySecurityPerformanceSnapshot`) | ✅ `GET /holdings` | ✅ Desktop table + dense mobile list | v0.1 |
| **Holdings & Instruments** | Moving-average cost basis toggle (vs. FIFO) | Computed (`CostMethod.MOVING_AVERAGE`) | 📋 Planned (currently FIFO) | 📋 Planned | v0.2 / v0.3 |
| **Holdings & Instruments** | Instrument detail: metadata, price chart, position stats, tx history | Yes (`Security`, `SecurityPrice`) | ✅ `GET /instruments/{uuid}` | ✅ Dedicated detail view | v0.1 |
| **Holdings & Instruments** | Corporate actions / stock splits / events | Yes (`Security.getEvents()`) | 🟡 Applied by PP math; split/note events writable via `POST /changes` | 📋 Planned | v0.3 |
| **Holdings & Instruments** | Custom security attributes & bookmarks | Yes (`client.getSettings().getAttributeTypes()`) | ✅ Read + write via `POST /changes` | 📋 Planned | v0.2.8 / v0.4 |
| **Dividends & Earnings** | Dividends, interest, taxes by month/year/security + payment feed | Computed (`AccountTransaction`, `GroupEarningsByAccount`) | ✅ `GET /dividends` | ✅ KPIs, monthly/annual chart, tables | v0.1 |
| **Dividends & Earnings** | Dividend calendar / yield-on-cost / forward estimates | Partial (historical in file) | 📋 Planned | 📋 Planned | v0.3 |
| **Taxonomies & Allocation** | Hierarchical taxonomies, colors, target vs. actual weights | Yes (`client.getTaxonomies()`, `GroupByTaxonomy`) | ✅ `GET /taxonomies`, smart default in `/overview` | ✅ Donut + Treemap + tree breakdown + Overview switcher | v0.1 |
| **Taxonomies & Allocation** | Filter entire portfolio by Taxonomy / Category (e.g. `Wertpapierart`) | Computed (`ClientClassificationFilter`) | ✅ `?filter=<taxonomyId>:<categoryId>` (multi-select) | ✅ Category filter in the top bar / filter sheet | v0.2.8 |
| **Taxonomies & Allocation** | Rebalancing calculator (target vs. actual delta) | Yes (`Classification.getWeight()`) | 🟡 Target weights exposed | 📋 Planned | v0.3 |
| **Taxonomies & Allocation** | AI auto-classification of unassigned securities | Writes `Classification.Assignment` | ✅ `PUT /instruments/{uuid}/taxonomies`, MCP `folio_list_taxonomies` & `folio_assign_taxonomies` | 📋 Planned (agent-driven via MCP) | v0.2.3 |
| **Accounts & Filtering** | Depots (portfolios) & cash accounts balances + multi-currency FX | Yes (`Account`, `Portfolio`, `ExchangeRateProviderFactory`) | ✅ `GET /accounts`, `?currency=` | ✅ Global depot/account filter + currency selector | v0.1 |
| **Accounts & Filtering** | Saved custom `ClientFilter` groups & saved `ReportingPeriod`s | Yes (`ConfigurationSet`: `CLIENT_FILTER_DEFINITIONS`, `REPORTING_PERIODS`) | 🟡 Reporting periods ✅ (`GET /reporting-periods`, shared with PP desktop); saved client filters 📋 | 🟡 Custom period picker ✅; saved filters 📋 | v0.2.8 / v0.4 |
| **Transactions** | Paginated, searchable, type-filtered transaction feed | Yes (`client.getAllTransactions()`) | ✅ `GET /transactions` | ✅ Searchable, filterable feed | v0.1 |
| **Transactions** | Create / edit / delete transactions & securities | Yes (`BuySellEntry`, `AccountTransaction`, etc.) | ✅ Operation catalog via `POST /changes` (create/update/delete transactions, securities, prices, accounts, depots, taxonomies), `POST /reconcile` | 🟡 Log & Backups (`/activity`); editing UIs 📋 v0.3 | v0.2.8 |
| **Transactions** | Automated PDF / CSV broker statement import (100+ brokers) | Yes (`PDFImportAssistant`, `CSVImporter`) | ✅ `POST /import/pdf`, `POST /import/csv` (`dryRun` preview → commit) | ✅ Drag-and-drop / Android share `ImportModal` with per-file progress | v0.2.8 |
| **Quotes & Market Data** | Historical End-of-Day quote updates via PP `QuoteFeed`s | Yes (`Security.feed`, `Security.prices`) | ✅ `POST /quotes/refresh` + nightly scheduler | ✅ Manual refresh button | v0.1 |
| **Quotes & Market Data** | Quote source credentials (PP account, API keys) | Desktop prefs (outside the file) | ✅ `/quote-sources` (PP login, keys, `.prefs` import), MCP `folio_list_notices` | ✅ Settings → Quote sources, Alerts | v0.2.8 |
| **Quotes & Market Data** | On-demand intraday streaming quotes (SSE, zero idle polling) | In-memory (`Security.latest`) | 📋 Planned | 📋 Planned | v0.3 |
| **Trades & Planning** | Closed/open trades analysis (holding period, return per trade) | Computed (`TradeCollector`) | ✅ `GET /trades` (status, security, sort) | ✅ `/trades` & Security Detail table | v0.1.3 |
| **Trades & Planning** | Watchlists | Yes (`client.getWatchlists()`) | ✅ Read + write | ✅ `/watchlists` | v0.2.8 |
| **Trades & Planning** | Price Alerts | N/A (Folio extension) | 📋 Planned | 📋 Planned | v0.6+ |
| **Trades & Planning** | Savings Plans (Investment Plans / Sparpläne) | Yes (`client.getPlans()`) | ✅ Read + write | 📋 Planned | v0.2.8 / v0.6+ |
| **AI & External Automation** | MCP Server (`/mcp`, Streamable HTTP) + reconciliation Skill | N/A (Folio extension) | ✅ `POST /mcp` (35 tools, accounting-rules resources, `folio-broker-sync` prompt) | N/A | v0.2.8 |
| **Broker Execution** | Optional broker order execution module (user-supplied tokens) | N/A (external/optional module) | 📋 Planned (opt-in) | 📋 Planned | v0.4+ |

---

## 3. Native `.portfolio` / `.xml` Structures Available in PP Core

Inspection of `name.abuchen.portfolio.model.Client` confirms that Portfolio Performance persists rich configuration directly inside the portfolio file — meaning Folio can read (and optionally stay in sync with) user setups created in the desktop app:

1. **Custom Dashboards (`client.getDashboards()`)**: Each `Dashboard` has an `id`, `name`, `configuration` map, and ordered `Column`s containing typed `Widget`s (`type`, `label`, `configuration`).
2. **Saved Custom Filters (`ConfigurationSet.WellKnownConfigurationSets.CLIENT_FILTER_DEFINITIONS`)**: Named combinations of portfolio and account UUIDs configured by the user in PP Desktop.
3. **Saved Reporting Periods (`ConfigurationSet.WellKnownConfigurationSets.REPORTING_PERIODS`)**: Custom date ranges (e.g., "Last 2 Years", "Since 2020").
4. **Taxonomies (`client.getTaxonomies()`)**: Full category hierarchy, hex colors, target weights (`Classification.getWeight()`), and vehicle assignments (`Classification.Assignment`).
5. **Watchlists (`client.getWatchlists()`)**: Named lists of watched securities.
6. **Investment Plans (`client.getPlans()`)**: Recurring savings plans (`InvestmentPlan`) with interval, amount, security, portfolio, and reference account.
7. **Security Events & Custom Attributes (`security.getEvents()`, `client.getSettings().getAttributeTypes()`)**: Splits, custom notes, and typed security metadata.
