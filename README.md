# Folio

**Hosted Portfolio Performance** — a fast, lightweight, self-hosted web app (PWA), REST API, and MCP server built directly on top of the unmodified [Portfolio Performance](https://github.com/portfolio-performance/portfolio) Java core.

[**Live Interactive Demo**](https://r0gner.github.io/folio/) · [**Component Gallery**](https://r0gner.github.io/folio/dev/components) · [**Architecture**](docs/architecture.md) · [**Roadmap**](docs/roadmap.md) · [**PP Feature Coverage**](docs/feature-coverage.md)

![Folio — Hosted Portfolio Performance](docs/images/hero-collage.png)

## Why Folio?

[Portfolio Performance](https://www.portfolio-performance.info/) has one of the best open-source financial domain models in existence (TTWROR, IRR, multi-currency FX, FIFO/moving-average cost basis, taxes, fees, splits, cash accounts, taxonomies, and 100+ bank PDF importers), but it is a desktop-first Java/SWT application.

Folio keeps **100% native compatibility** with your existing `.portfolio` and `.xml` files and delegates **all financial math** to the unmodified Portfolio Performance core — while giving you a modern, installable PWA for Desktop & Mobile, a single-container homelab footprint (~120–150 MiB RAM), and an agent-ready REST/MCP architecture.

## What's in v0.2 (Safe Write API, MCP Server & PDF/CSV Import)

- **Native Streamable HTTP MCP Server (`POST /mcp`):** JSON-RPC 2.0 MCP endpoint with **35 read/write/safety tools**, accounting-rules resources (`folio://accounting-rules`, `folio://files/{id}/accounting-rules`), and a built-in `folio-broker-sync` prompt embedding your accounting rules and mandatory `dryRun` → commit → `reconcile` → rollback-on-discrepancy workflow for AI agents (OpenClaw, Claude, etc.).
- **Safe Write REST API & Broker Reconciliation:** Atomic all-or-nothing `POST /transactions` (`?dryRun=true`, `skipDuplicates`, portable `[ref:<externalId>]` idempotency inside `transaction.note`), `DELETE /transactions/{uuid}`, `GET /search/securities`, `POST/PATCH /instruments`, and `POST /reconcile` (holdings + cash balance verification).
- **PDF & CSV Import (`POST /import/pdf`, `POST /import/csv` + Web UI):** Drag-and-drop multi-PDF and CSV import powered by Portfolio Performance's 100+ native bank extractors (`PDFImportAssistant` + `CSVImporter`), with mandatory `dryRun=true` preview before committing.
- **Activity, Pre-Write Snapshot Backups & Accounting Rules (`/activity`):** Automatic fsynced Pre-Write Snapshot Backup before every structural mutation, 1-click safe restore (with pre-restore safety snapshot), append-only JSONL Audit Log, and customizable `/data/accounting-rules.md`.
- **Formally Verified Persistence Protocol:** Exhaustive zero-dependency BFS model checker (`.agents/skills/verify-folio-persistence/`) verifying 5 safety invariants across 89,059 reachable states in CI.

## Core Views (v0.1+)

- **Overview & Hero Performance:** Cohesive Hero module combining Total Value, symmetrical 2×2/4-col period KPIs (Total Gain, TTWROR, IRR, Cash), interactive ECharts performance line (`Value` & `Return %` with green/red period-baseline fill, subtle inflow/outflow cashflow bars, compact currency Y-axis, 200ms hold-to-scrub on mobile, and Desktop in-content / Mobile fullscreen expand), plus smart-default Allocation Donut and Top Holdings.
- **Holdings (`List | Donut` & Sort) & Trades (`/trades`):** Clean segmented `List | Donut` view over open positions with centered Donut totals, plus native PP `TradeCollector` matched FIFO Trades view (`All | Open | Closed`, win rate, P&L, IRR) and Security Detail (`Transactions | Trades | Dividends` tabs + `▲ Buy` / `▼ Sell` chart markers).
- **Dividends & Taxonomies:** Monthly/Annual stacked bar chart with per-security dividend drill-down (`/dividends/:uuid`), zero-jump inline Drill-Down Donut (`Root › Category`), **Over Time** stacked area chart, and non-roaming **Treemap**.
- **Infinite-Scroll Transactions & Homelab Safety:** Sortable `useInfiniteQuery` feed, collapsible Desktop & Mobile slide-out sidebar, multi-file auto-discovery, `WatchService` reload, EoD quote updater, `AUTH_MODE=none|password` + Bearer tokens, `FOLIO_READ_ONLY` gate, Linear Dark & Notion Light themes, EN + DE i18n, and auto-updating PWA.

## Quickstart (Docker)

Folio ships as a multi-arch image (`linux/amd64`, `linux/arm64`) on the GitHub Container Registry: `ghcr.io/r0gner/folio`.

```bash
mkdir folio && cd folio
curl -fsSLO https://raw.githubusercontent.com/R0gner/folio/main/docker/docker-compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/R0gner/folio/main/.env.example
mkdir data   # put your .portfolio / .xml files here
docker compose up -d
```

Open [http://localhost:8080](http://localhost:8080). With an empty data folder Folio offers to **import** your Portfolio Performance file (drag & drop, `.portfolio` or `.xml`) or to **start a new portfolio**; files you put into the data folder yourself are picked up automatically. Health check: `GET /api/v1/health`. The container runs as UID `1000`; if your user has another UID, run `sudo chown -R 1000:1000 data`.

| Tag | Follows |
|---|---|
| `0.2.8` | exactly this release (recommended: set `FOLIO_VERSION=0.2.8` in `.env`) |
| `0.2` | the newest patch release of `0.2` |
| `latest` | the newest release (default) |
| `edge` | the current `main` branch, unreleased |

**Update:** set the new `FOLIO_VERSION` in `.env` (or keep `latest`), then `docker compose pull && docker compose up -d`.

### Install as app

Browsers only install Folio as an app (PWA) over HTTPS; on `http://<LAN-IP>` you only get a bookmark on the home screen. Two ways:

- **Simple: [Tailscale Serve](https://tailscale.com/kb/1312/serve).** On the server, run `tailscale serve --bg 8080` and open `https://<server>.<tailnet>.ts.net` on any device in your tailnet. The certificate is automatic (enable HTTPS certificates once in the Tailscale admin console).
- **Own domain:** a reverse proxy with Let's Encrypt in front of Folio (Caddy, Traefik, Nginx Proxy Manager). To keep it LAN-only, point the domain at the server in your local DNS (split DNS) and get the certificate via DNS challenge.

### Build from source

For development, build the image from a checkout instead of pulling it:

```bash
git clone https://github.com/R0gner/folio.git && cd folio
cp .env.example .env   # FOLIO_DATA_DIR=../fixtures runs the bundled sample portfolio
docker compose --env-file .env -f docker/docker-compose.yml -f docker/docker-compose.build.yml up -d --build
```

### Coming from Portfolio Performance

Folio runs on the unchanged Portfolio Performance core, so your desktop data works as is. Take two files from the desktop app:

1. **Your portfolio file** (`*.portfolio` or `*.xml`): import it on Folio's welcome screen, or put it into `FOLIO_DATA_DIR`. Encrypted files need their password in `FOLIO_FILE_PASSWORDS`.
2. **Recommended: your PP preferences** (`name.abuchen.portfolio.ui.prefs`). They hold the API keys of your quote sources (EODHD, Alpha Vantage, Finnhub, Twelve Data, CoinGecko, ...). Without them, securities on those sources get no prices.

   | OS | File |
   |---|---|
   | Windows | `%LOCALAPPDATA%\PortfolioPerformance\workspace\.metadata\.plugins\org.eclipse.core.runtime\.settings\name.abuchen.portfolio.ui.prefs` |
   | macOS | `~/Library/Application Support/name.abuchen.portfolio.product/workspace/.metadata/.plugins/org.eclipse.core.runtime/.settings/name.abuchen.portfolio.ui.prefs` |
   | Linux | `~/.PortfolioPerformance/workspace/.metadata/.plugins/org.eclipse.core.runtime/.settings/name.abuchen.portfolio.ui.prefs` |

   Either copy it next to your portfolio into `FOLIO_DATA_DIR` (or point `FOLIO_PP_PREFS_FILE` at it); Folio imports the keys on every start when the file changed. Or upload it later in the app under **Quote sources → Import PP preferences**.

Securities on the **Portfolio Performance quote service** (feed `PP`) need a PP account. Sign in under **Quote sources**: Folio opens PP's login page; after the login your browser lands on an error page at `localhost`, copy that address back into Folio. Folio uses its own login session (the desktop app keeps its own; PP rotates the token, so copying it would log one of them out) and checks it daily. Every Folio user signs in with their **own** PP account: the PP quote service is for private use and its access must not be shared with others ([PP terms](https://www.portfolio-performance.app/terms)).

Anything that still needs your attention (a source without key or login, an expired login, a source that failed in the last refresh) shows up under **Alerts** as a warning with an orange count in the navigation until it is fixed. Unexpected backend errors show up there too (red, with stack trace) until you mark them done. Credentials live in `<dataDir>/quote-sources/` (file mode `600`), never in the portfolio file.

### Key Environment Variables

See [.env.example](.env.example) for the full list:

| Variable | Default | Description |
|---|---|---|
| `FOLIO_VERSION` | `latest` | Image tag to run (see [Quickstart](#quickstart-docker)) |
| `FOLIO_DATA_DIR` | `./data` | Host directory mounted to `/data` (auto-discovers `*.portfolio` and `*.xml`) |
| `FOLIO_PORT` | `8080` | Host port mapped to container port `8080` |
| `AUTH_MODE` | `none` | `none` (behind Authelia/Tailscale) or `password` |
| `FOLIO_PASSWORD` | *(empty)* | Web UI password when `AUTH_MODE=password` |
| `FOLIO_API_TOKENS` | *(empty)* | Comma-separated Bearer tokens for API scripts |
| `FOLIO_FILE_PASSWORDS` | *(empty)* | Comma-separated `filename.portfolio=secret` pairs for encrypted files |
| `FOLIO_QUOTE_REFRESH_ENABLED` | `false` | Enable automatic nightly EoD quote updates (writes the portfolio file) |
| `FOLIO_FX_REFRESH_ENABLED` | `true` | ECB exchange rates: loaded from `<dataDir>/exchange-rates/` at start, fetched from the ECB in the background and daily at `FOLIO_QUOTE_REFRESH_HOUR_UTC`, and with every quote refresh. Never touches portfolio files |
| `FOLIO_LOG_FILE` | `true` | Also write the log to `<dataDir>/logs/folio.log` (rotated, 5 × 5 MB), so it survives container updates |
| `FOLIO_PP_PREFS_FILE` | `<dataDir>/name.abuchen.portfolio.ui.prefs` | Desktop PP preferences to import quote source API keys from at start (only when its content changed) |
| `FOLIO_QUOTE_REFRESH_HOUR_UTC` | `22` | UTC hour (`0`–`23`) for scheduled EoD quote updates |
| `FOLIO_BACKUP_ENABLED` | `true` | Keep daily backup snapshots before saving files |
| `FOLIO_BACKUP_RETENTION_DAYS` | `7` | Days to retain daily backups |
| `FOLIO_READ_ONLY` | `false` | When `true`, blocks all mutating REST & MCP endpoints (`403 read-only`) |
| `FOLIO_WRITE_BACKUP_KEEP` | `20` | Newest pre-write snapshot backups always retained per file |
| `FOLIO_BACKUP_KEEP_HOURLY` | `48` | Additionally keep one snapshot (the state before the first write) per hour, for the newest N hours with writes |
| `FOLIO_BACKUP_KEEP_DAILY` | `30` | ... per day, for the newest N days with writes |
| `FOLIO_BACKUP_KEEP_WEEKLY` | `52` | ... per ISO week, for the newest N weeks with writes |
| `FOLIO_CORS_ORIGINS` | *(empty)* | Optional comma-separated browser origins allowed for CORS |

## Documentation & Roadmap

- [docs/roadmap.md](docs/roadmap.md) — Release roadmap (`v0.1` shipped through `v0.6+`)
- [docs/architecture.md](docs/architecture.md) — System architecture and tech stack
- [docs/v0.3-plan.md](docs/v0.3-plan.md) — Folio `v0.3` Analysis vs. Data Management UI design plan
- [docs/api-contract.md](docs/api-contract.md) — Full REST API & Streamable HTTP MCP (`/mcp`) contract
- [docs/feature-coverage.md](docs/feature-coverage.md) — Portfolio Performance 0.91.0 vs. Folio coverage matrix

## For Coding Agents & Contributors

Read [AGENTS.md](AGENTS.md) before making any changes. Folio enforces strict architectural boundaries, zero-slop conventions, an automated `control-folio.mjs audit-ui` verification harness (WCAG AA contrast, tap targets, overflow, canvas health), and a maintained user-facing [Feature Map](.agents/skills/verify-folio/features/README.md).

## License

- **Folio:** [Apache License 2.0](LICENSE)
- **Portfolio Performance Core (embedded unmodified):** Eclipse Public License 1.0 (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md))
