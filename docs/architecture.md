# Folio — Architecture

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
│  │  • MCP Endpoint (/mcp, Streamable HTTP — shipped in v0.2)                     │  │
│  │  • SSE Intraday Stream (/api/v1/files/{id}/quotes/stream — planned v0.4)      │  │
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

## 4. Roadmap

See **[docs/roadmap.md](roadmap.md)** for the full release roadmap (`v0.1` shipped through `v0.6+`), and **[docs/v0.3-plan.md](v0.3-plan.md)** for the detailed `v0.3` Analysis vs. Data Management specification.
