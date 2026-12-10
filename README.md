# Folio

**Hosted Portfolio Performance** — a fast, lightweight, self-hosted web app (PWA), REST API, and MCP server built directly on top of the unmodified [Portfolio Performance](https://github.com/portfolio-performance/portfolio) Java core.

[**Live Interactive Demo**](https://r0gner.github.io/folio/) · [**Component Gallery**](https://r0gner.github.io/folio/dev/components) · [**Architecture & Roadmap**](docs/architecture.md) · [**PP Feature Coverage**](docs/feature-coverage.md)

![Folio — Hosted Portfolio Performance](docs/images/hero-collage.png)

## Why Folio?

[Portfolio Performance](https://www.portfolio-performance.info/) has one of the best open-source financial domain models in existence (TTWROR, IRR, multi-currency FX, FIFO/moving-average cost basis, taxes, fees, splits, cash accounts, taxonomies, and 100+ bank PDF importers), but it is a desktop-first Java/SWT application.

Folio keeps **100% native compatibility** with your existing `.portfolio` and `.xml` files and delegates **all financial math** to the unmodified Portfolio Performance core — while giving you a modern, installable PWA for Desktop & Mobile, a single-container homelab footprint (~120–150 MiB RAM), and an agent-ready REST/MCP architecture.

## What's in v0.1

- **Overview & Hero Performance:** Cohesive Hero module combining Total Value, symmetrical 2×2/4-col period KPIs (Total Gain, TTWROR, IRR, Cash), interactive ECharts performance line (`Return %` & `Value` with green/red period-baseline fill, compact currency Y-axis, 200ms hold-to-scrub on mobile, and Portrait 2-row / Landscape 1-row Fullscreen mode), plus smart-default Allocation Donut and Top Holdings.
- **Holdings (`List | Donut` & Sort):** Clean segmented `List | Donut` view over open positions with live search, Mobile + Desktop sorting (`Market Value`, `Weight`, `Return %`, `Gain`, `Name`), and zero-jump state & scroll restoration.
- **Security Detail & Buy/Sell Markers:** Canonical `/securities/:uuid` view with persistent sticky `←` Back navigation + security title, position KPIs, period-baseline green/red price history with high-contrast `▲ Buy` / `▼ Sell` trade markers and scrub-snapped trade tooltips, and unified `TransactionBadge` history.
- **Dividends & Earnings:** Gross dividends, taxes paid, net earnings, Monthly/Annual stacked bar chart with inline legend, timeframe filtering, and per-security breakdown.
- **Taxonomies & Allocation:** Shared smart-default taxonomy selector (`Wertpapierart` / `Asset` / `Anlagekategorien` or highest classified), multi-level **Drill-Down Donut** (categories → sub-categories → individual holdings), **Over Time** stacked area chart, and non-roaming **Treemap**.
- **Infinite-Scroll Transactions:** Smooth `useInfiniteQuery` feed with 600px background prefetch (zero scroll jump), search, type filter, depot filter, and consistent semantic `TransactionBadge` styling.
- **Homelab-Ready & Native-Safe:** Multi-file auto-discovery (header file switcher when >1 file exists), debounced `WatchService` auto-reload, per-file `ReentrantReadWriteLock`, atomic `.tmp` → `fsync` → rename saves with `mtime`/SHA-256 conflict guard, scheduled/manual EoD quote & FX updates, `AUTH_MODE=none|password` + Bearer tokens, Linear Dark & Notion Light themes, EN + DE localization, and auto-updating PWA (`skipWaiting` + `clientsClaim`).

## Quickstart (Docker)

Run Folio against the included Kommer sample portfolio (`fixtures/sample.xml`) or your own `.portfolio` / `.xml` directory:

```bash
# 1. Copy the example configuration
cp .env.example .env

# 2. (Optional) Point FOLIO_DATA_DIR in .env to your portfolio directory
#    Defaults to ../fixtures (relative to docker/docker-compose.yml)

# 3. Build and start the container
docker compose --env-file .env -f docker/docker-compose.yml up -d --build
```

Open [http://localhost:8080](http://localhost:8080) in your browser. Health check is available at `GET /api/v1/health`.

### Key Environment Variables

See [.env.example](.env.example) for the full list:

| Variable | Default | Description |
|---|---|---|
| `FOLIO_DATA_DIR` | `../fixtures` | Host directory mounted to `/data` (auto-discovers `*.portfolio` and `*.xml`) |
| `FOLIO_PORT` | `8080` | Host port mapped to container port `8080` |
| `AUTH_MODE` | `none` | `none` (behind Authelia/Tailscale) or `password` |
| `FOLIO_PASSWORD` | *(empty)* | Web UI password when `AUTH_MODE=password` |
| `FOLIO_API_TOKENS` | *(empty)* | Comma-separated Bearer tokens for API scripts |
| `FOLIO_FILE_PASSWORDS` | *(empty)* | Comma-separated `filename.portfolio=secret` pairs for encrypted files |
| `FOLIO_QUOTE_REFRESH_ENABLED` | `false` | Enable automatic nightly EoD quote & FX updates |
| `FOLIO_QUOTE_REFRESH_HOUR_UTC` | `22` | UTC hour (`0`–`23`) for scheduled EoD quote updates |
| `FOLIO_BACKUP_ENABLED` | `true` | Keep daily backup snapshots before saving files |
| `FOLIO_BACKUP_RETENTION_DAYS` | `7` | Days to retain daily backups |

## Documentation & Roadmap

- [docs/architecture.md](docs/architecture.md) — System architecture, tech stack, and `v0.1` → `v0.4` roadmap (Automated Agent Transaction Sync, PDF Import API, MCP Server, Trades & All-Securities views)
- [docs/api-contract.md](docs/api-contract.md) — Full v0.1 REST API schemas and conventions
- [docs/feature-coverage.md](docs/feature-coverage.md) — Portfolio Performance 0.91.0 vs. Folio v0.1 coverage matrix

## For Coding Agents & Contributors

Read [AGENTS.md](AGENTS.md) before making any changes. Folio enforces strict architectural boundaries, zero-slop conventions, an automated `control-folio.mjs audit-ui` verification harness (WCAG AA contrast, tap targets, overflow, canvas health), and a maintained user-facing [Feature Map](.agents/skills/verify-folio/features/README.md).

## License

- **Folio:** [Apache License 2.0](LICENSE)
- **Portfolio Performance Core (embedded unmodified):** Eclipse Public License 1.0 (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md))
