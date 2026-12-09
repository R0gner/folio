# Folio — Architecture & Roadmap

**Folio** (*Hosted Portfolio Performance*) is a self-hosted web application (PWA), REST API, and MCP server built directly on top of the unmodified [Portfolio Performance](https://github.com/portfolio-performance/portfolio) Java core (`name.abuchen.portfolio`).

---

## 1. Design Goals

1. **100% Native File Compatibility:** Read and write standard `.portfolio` and `.xml` files (including password-protected files) via `ClientFactory`, allowing seamless coexistence with the Portfolio Performance desktop app.
2. **Zero Re-Implementation of Financial Math:** Reuse Portfolio Performance's battle-tested calculation engine (`ClientSnapshot`, `PerformanceIndex`, `ClientIRRYield`, `GroupByTaxonomy`, `GroupEarningsByAccount`, `ClientFilter`) and 100+ community PDF/CSV importers.
3. **Homelab-First Footprint:** Single multi-arch Docker container (`linux/amd64` + `linux/arm64`), low idle RAM (~100–180 MB), fast startup (< 1 s), sub-10 ms cached API responses.
4. **Modern, Clean UX:** Linear-inspired Dark Mode and Notion-inspired Light Mode, Parqet-inspired portfolio views, responsive PWA for mobile and desktop, EN + DE localization.
5. **Broker-Agnostic & Agent-Ready:** Clean REST API and MCP server so external scripts or AI agents (e.g., OpenClaw, Scalable Capital CLI, Trading 212 API) can automate transaction maintenance without coupling broker secrets into Folio.

---

## 2. System Architecture

```text
Clients:
  [Web App / PWA (Desktop & Mobile)]   [AI Agents / MCP]   [External Broker Sync Scripts]
                 |                             |                          |
                 +-----------------------------+--------------------------+
                                               v
┌─────────────────────────────────────────────────────────────────────────────────────┐
│                     Docker Container: Folio (Single Container)                      │
│                                                                                     │
│  ┌───────────────────────────────────────────────────────────────────────────────┐  │
│  │  HTTP Layer: Java 21 + Javalin 6 (Virtual Threads)                            │  │
│  │  • Static PWA Assets (React/Vite dist/)                                       │  │
│  │  • REST API (/api/v1/files/{id}/...)                                          │  │
│  │  • MCP Endpoint (/mcp, Streamable HTTP — v0.2)                                │  │
│  │  • SSE Intraday Stream (/api/v1/files/{id}/quotes/stream — v0.3)              │  │
│  └──────────────────────────────────────┬────────────────────────────────────────┘  │
│                                         v                                           │
│  ┌───────────────────────────────────────────────────────────────────────────────┐  │
│  │  Service Layer                                                                │  │
│  │  • PortfolioRegistry (Multi-file auto-discovery in /data + FileWatcher)       │  │
│  │  • Per-file ReentrantReadWriteLock + Revision Counter                         │  │
│  │  • Caffeine In-Memory Cache (keyed by fileId + revision + filter/params)      │  │
│  │  • PersistenceService (mtime/hash guard, atomic write, optional daily backup) │  │
│  │  • QuoteUpdateScheduler (nightly EoD updates via PP QuoteFeeds)               │  │
│  └──────────────────────────────────────┬────────────────────────────────────────┘  │
│                                         v                                           │
│  ┌───────────────────────────────────────────────────────────────────────────────┐  │
│  │  Core Adapter -> Unmodified Portfolio Performance Core (EPL-1.0 JARs)         │  │
│  │  • name.abuchen.portfolio + name.abuchen.portfolio.pdfbox3                    │  │
│  │  • Plain Java 21 classpath (no OSGi, no SWT/Eclipse UI)                       │  │
│  └───────────────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────────────┘
                                          |
                                          v
                          Docker Volume: /data (*.portfolio / *.xml)
```

### Why Build Directly on `name.abuchen.portfolio` Instead of `name.abuchen.portfolio.rest`?

Portfolio Performance ships a local REST/MCP bundle (`name.abuchen.portfolio.rest`) tailored to the running desktop app: it binds strictly to loopback (`127.0.0.1`), blocks browser `Origin` headers, uses a 2-thread pool, has no save endpoint, and in v1 has no transaction, chart/timeseries, dividend, taxonomy, or quote-refresh endpoints.

By embedding `name.abuchen.portfolio` directly on a plain Java 21 classpath (proven by PP's own `DevServer.java`), Folio gets full access to the entire domain model and calculation engine with complete control over concurrency, caching, persistence, and web security.

### Upstream Maintenance Strategy (Independent Repo, Not a Fork)

Folio is an independent repository (Apache-2.0) that never modifies Portfolio Performance source code. A pinned `PP_VERSION` in Gradle downloads and extracts the core JARs from the official Portfolio Performance GitHub release archive (verified by SHA-256). Updating to a new Portfolio Performance release is a single version bump plus CI test verification.

---

## 3. Tech Stack

| Layer | Choice | Rationale |
|---|---|---|
| **Runtime** | Java 21 (Eclipse Temurin JRE Alpine) | Required by PP core; Virtual Threads for lightweight concurrency. |
| **Backend Build** | Gradle (Kotlin DSL) | Clean custom tasks for PP core JAR extraction and optimal Docker layer caching. |
| **HTTP Server** | Javalin 6 (Jetty + Virtual Threads) | Minimal RAM (~100–180 MB), < 1 s startup, zero DI/classpath friction with PP JARs. |
| **Cache** | Caffeine | Fast, bounded in-memory cache invalidated per file revision. |
| **Frontend** | React 19 + TypeScript + Vite | Static bundle served directly by Javalin (no Node.js at runtime); easy future path to Capacitor or React Native (Expo). |
| **UI & i18n** | Tailwind CSS v4 + shadcn/ui + `react-i18next` | Linear/Notion Dark & Light Mode aesthetic; EN + DE + `Intl.NumberFormat` from day 1. |
| **Data & Tables** | TanStack Query + TanStack Table | Smooth virtualization, sorting, and filtering for 10+ years of transactions. |
| **Charts** | Apache ECharts | Canvas-based (60 FPS for 4,000+ daily data points); covers line, donut, treemap, stacked bar, and heatmap charts. |
| **Auth** | `none` (default behind Authelia/Tailscale), `password`, Bearer API tokens | Fits reverse-proxy homelabs and standalone setups alike. |

---

## 4. Phased Roadmap

### v0.1 — Read-Only MVP & Homelab Foundation
- **Build & Packaging:** Gradle task to fetch/extract pinned PP core JARs (SHA-256 verified), multi-stage multi-arch Dockerfile (`amd64` + `arm64`), `docker-compose.yml`.
- **File Registry & Safety:** Multi-file auto-discovery in `/data`, optional password support (`ClientFactory.load`), debounced file-watcher auto-reload, per-file `ReadWriteLock`, Caffeine cache, optimistic `mtime`/hash check before any save.
- **EoD Quote Updater:** Configurable nightly scheduler updating historical EoD prices (`Security.prices`) and FX rates, saved atomically with optional daily backup retention.
- **Read-Only REST API (`/api/v1/files/{id}/...`):**
  - Files list, Accounts & Portfolios (Depots), Holdings, Performance (KPIs + daily timeseries), Instrument detail, Dividends/Earnings, Taxonomies, Transactions — filterable by depot/account (`ClientFilter`), date range, and reporting currency.
- **Web App (PWA, Dark & Light Mode, EN + DE):**
  - Overview dashboard (KPIs, performance chart with range pills, allocation donut), Holdings table, Instrument detail view, Dividends view, Taxonomies view, Transactions feed, global depot/account filter, automatic file switcher when > 1 file exists.
- **Verification:** Live `verify-folio` skill and complete Feature Map covering every v0.1 view and API contract.

### v0.2 — Write API, PDF Import, MCP Server & Broker Sync
- **Write REST API:** Create/update/delete transactions (`BuySellEntry`, `AccountTransaction`, `AccountTransferEntry`), manage securities, duplicate detection, snapshot backup before structural mutations.
- **PDF Import Endpoint:** `POST /api/v1/files/{id}/import/pdf` (preview → confirm) powered by PP's 100+ community `PDFImportAssistant` extractors.
- **MCP Server (`/mcp`):** Streamable HTTP MCP tools (read + write + reconciliation) for AI agents (OpenClaw, Claude, etc.).
- **External Broker Sync Templates/Guides:** Decoupled sync workflows for Scalable Capital (`scalable-cli`) and Trading 212 (Public API CSV exports) with holdings reconciliation.
- **Frontend:** Drag-and-drop PDF import wizard and clean transaction editor dialogs.

### v0.3 — On-Demand Intraday Quotes & Advanced Analytics
- **On-Demand Intraday Engine (SSE):** Zero idle polling — intraday/near-time quotes (`Security.latest`) are fetched only while an active frontend client is connected, kept strictly in memory (no constant disk writes), and streamed via Server-Sent Events (SSE).
- **Live Day View:** Intraday P&L, top daily movers, subtle live price indicators during market hours.
- **Extras:** Watchlists, savings plan overview, optional Capacitor native mobile wrapper.
