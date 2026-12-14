# Folio

**Hosted Portfolio Performance** — a fast, lightweight, self-hosted web app (PWA), REST API, and MCP server built directly on top of the unmodified [Portfolio Performance](https://github.com/portfolio-performance/portfolio) Java core.

[**Live Interactive Demo**](https://r0gner.github.io/folio/) · [**Component Gallery**](https://r0gner.github.io/folio/dev/components) · [**Architecture**](docs/architecture.md) · [**Roadmap**](docs/roadmap.md) · [**PP Compatibility**](https://r0gner.github.io/folio/compat/)

![Folio — Hosted Portfolio Performance](docs/images/hero-collage.png)

## Why Folio?

[Portfolio Performance](https://www.portfolio-performance.info/) has one of the best open-source financial domain models in existence (TTWROR, IRR, multi-currency FX, FIFO/moving-average cost basis, taxes, fees, splits, cash accounts, taxonomies, and 100+ bank PDF importers), but it is a desktop-first Java/SWT application.

Folio keeps **100% native compatibility** with your existing `.portfolio` and `.xml` files and delegates **all financial math** to the unmodified Portfolio Performance core — while giving you a modern, installable PWA for Desktop & Mobile, a single-container homelab footprint (~120–150 MiB RAM), and an agent-ready REST/MCP architecture.

## What's new in v0.3

- **Edit your data in Folio:** full-screen masks for bookings (every PP booking type, incl. edit, delete and foreign currency), accounts & depots, securities (master data, quote feeds, prices, events), classifications, savings plans and portfolio files. Analysis views stay free of edit controls; you reach a mask through the ⋯ menu of the page you are on.
- **Savings plans book themselves** like in PP desktop: plans marked "book automatically" get their due executions booked.
- **Stock splits** with a wizard that adjusts earlier bookings and prices like PP's split wizard.
- **Watchlists v2:** list and detail side by side, columns chosen per watchlist.
- **Log** shows every change as readable text (old → new values) and who made it (app, agent, automatic booking).

## From v0.2

- **Agent write access over REST and MCP:** every change to a portfolio file is an operation in one catalog (accounts, depots, securities, prices, transactions, taxonomies, watchlists, savings plans, custom attributes, files), applied as an atomic changeset (`POST /api/v1/files/{id}/changes`, MCP `folio_apply_changes`, `dryRun` preview). The native Streamable HTTP MCP server (`POST /mcp`) offers **35 tools**, accounting-rules resources and the `folio-broker-sync` prompt (`dryRun` → commit → `reconcile` → rollback) for AI agents.
- **PDF & CSV import:** drag-and-drop or Android share target, powered by Portfolio Performance's 100+ bank extractors, with a preview, per-file progress, duplicate marking and depot preselection before anything is booked.
- **Quote sources:** sign in with your Portfolio Performance account for PP's quote service, add API keys (EODHD, Alpha Vantage, Finnhub, ...) or import them from the desktop `.prefs` file; ECB exchange rates included.
- **Alerts and Log:** missing quote sources, expired logins and backend errors show up under *Alerts* with a badge; *Log* lists every change with its operations, and a backup before each write allows a one-tap restore.
- **Safe persistence:** atomic writes with `mtime`/hash guard next to PP desktop, tiered backup retention, and a BFS model checker (`.agents/skills/verify-folio-persistence/`) that verifies the save protocol in CI.

## Views

- **Overview:** total value, period KPIs (gain, TTWROR, IRR, cash), performance chart (`Value` / `Return %`, timeframes plus PP's custom reporting periods), allocation donut and top holdings.
- **Holdings, Transactions, Accounts & Depots, Watchlist:** positions as list or donut, infinite-scroll bookings, cash accounts with running balance and depots with positions, PP watchlists with prices. One security page shows position, chart with buy/sell markers, bookings, trades and dividends.
- **Allocation, Dividends, Trades:** taxonomy donut / over time / treemap, monthly and annual dividends, FIFO-matched open and closed trades.
- **Global filter:** account or depot and taxonomy categories (multi-select), applied to every view; reporting currency in *Settings*.
- **Settings:** theme, language, currency, quote sources and accounting rules. Dark and light theme, English and German, installable PWA, multiple portfolio files, first start without a file.

## Quickstart (Docker)

Folio ships as a multi-arch image (`linux/amd64`, `linux/arm64`) on the GitHub Container Registry: `ghcr.io/r0gner/folio`.

```bash
mkdir folio && cd folio
curl -fsSLO https://raw.githubusercontent.com/R0gner/folio/main/docker/docker-compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/R0gner/folio/main/.env.example
mkdir data   # put your .portfolio / .xml files here
docker compose up -d
```

Open [http://localhost:8080](http://localhost:8080). With an empty data folder Folio offers to **import** your Portfolio Performance file (drag & drop, `.portfolio` or `.xml`) or to **start a new portfolio**; files you put into the data folder yourself are picked up automatically. Folio has **no login by default** (`AUTH_MODE=none`, meant for a reverse proxy with its own login or a private network like Tailscale); if anyone else can reach the port, set `AUTH_MODE=password` and `FOLIO_PASSWORD` in `.env`. Health check: `GET /api/v1/health`. The container runs as UID `1000`; if your user has another UID, run `sudo chown -R 1000:1000 data`.

| Tag | Follows |
|---|---|
| `0.3.0` | exactly this release (recommended: set `FOLIO_VERSION=0.3.0` in `.env`) |
| `0.3` | the newest patch release of `0.3` |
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
- [PP compatibility matrix](https://r0gner.github.io/folio/compat/) — which Portfolio Performance desktop features Folio covers, with progress per release (data: [docs/pp-compat/matrix.yaml](docs/pp-compat/matrix.yaml))

## For Coding Agents & Contributors

Read [AGENTS.md](AGENTS.md) before making any changes. Folio enforces strict architectural boundaries, zero-slop conventions, an automated `control-folio.mjs audit-ui` verification harness (WCAG AA contrast, tap targets, overflow, canvas health), and a maintained user-facing [Feature Map](.agents/skills/verify-folio/features/README.md).

## License

- **Folio:** [Apache License 2.0](LICENSE)
- **Portfolio Performance Core (embedded unmodified):** Eclipse Public License 1.0 (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md))
