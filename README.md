# Folio

**Hosted Portfolio Performance** — a fast, lightweight, self-hosted web app (PWA), REST API, and MCP server built directly on top of the unmodified [Portfolio Performance](https://github.com/portfolio-performance/portfolio) Java core.

[**Live Interactive Demo**](https://r0gner.github.io/folio/) · [**Component Gallery**](https://r0gner.github.io/folio/dev/components) · [**Design System**](docs/design-system.md) · [**Architecture**](docs/architecture.md) · [**Roadmap**](docs/roadmap.md) · [**PP Compatibility**](https://r0gner.github.io/folio/compat/)

![Folio — Hosted Portfolio Performance](docs/images/hero-collage.png)

## Why Folio?

[Portfolio Performance](https://www.portfolio-performance.info/) has one of the best open-source financial domain models in existence (TTWROR, IRR, multi-currency FX, FIFO/moving-average cost basis, taxes, fees, splits, cash accounts, taxonomies, and 100+ bank PDF importers), but it is a desktop-first Java/SWT application.

Folio keeps **100% native compatibility** with your existing `.portfolio` and `.xml` files and delegates **all financial math** to the unmodified Portfolio Performance core — while giving you a modern, installable PWA for Desktop & Mobile, a single-container homelab footprint (~120–150 MiB RAM), and an agent-ready REST/MCP architecture.

## Highlights

- **Your PP file, in the browser and on your phone:** the same `.portfolio` / `.xml` file the desktop app uses, read and written by the unmodified PP core. Desktop and Folio can work on it side by side.
- **Every number from PP itself:** TTWROR, IRR, FIFO cost basis, multi-currency, taxes and fees come straight from the core, so the results match the desktop app.
- **Built for people who don't want to type bookings:** PDF and CSV import with PP's 100+ bank extractors, and an AI agent can maintain the portfolio over MCP. Masks are there for the corrections.
- **Installable app (PWA)** for desktop and mobile, dark and light, English and German, in one small container (~150 MiB RAM).
- **Safe writes:** a backup before every change, atomic saves that respect edits from the desktop app, and a log of every change with one-tap restore.

## Features

- **Analysis:** overview with performance chart, period KPIs and PP's custom reporting periods; holdings as list or donut; bookings; accounts and depots; dividends by month and year; open and closed trades; allocation by any PP classification (donut, over time, treemap). One page per security with chart, buy/sell markers, bookings, trades and dividends.
- **Global filter:** account, depot or classification categories, applied to every view; any reporting currency.
- **Data maintenance:** create, edit and delete bookings of every PP type, accounts and depots, securities with quote feeds and prices, classifications, savings plans (with automatic booking like PP) and stock splits. Analysis pages stay clean; masks open from the ⋯ menu.
- **Import:** PDF and CSV via drag and drop or the Android share menu, with preview and duplicate check.
- **Quotes:** PP's own quote service (with your PP account), API-key sources (EODHD, Alpha Vantage, Finnhub, ...) imported from the desktop settings, ECB exchange rates, optional nightly updates.
- **Watchlists** with columns chosen per list.
- **Alerts and Log:** missing quote sources, expired logins and errors show up under *Alerts*; *Log* shows every change as readable old → new values and who made it.
- **Agents & API:** REST API and a built-in MCP server (35 tools) that applies changes as one atomic changeset with a dry run, plus a broker-sync prompt for AI agents.
- **Several portfolio files**, optional password protection and a read-only mode.

### How much of Portfolio Performance is covered?

The [PP compatibility matrix](https://r0gner.github.io/folio/compat/) tracks 183 desktop features one by one. As of v0.3.0 Folio covers about **52 %** of them weighted by everyday use (44 % unweighted), and **61 %** are usable through the API. Desktop-only features such as the update check are not counted; the page shows what is done, partial and open per area.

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
| `0.3.3` | exactly this release (recommended: set `FOLIO_VERSION=0.3.3` in `.env`) |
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

1. **Your portfolio file** (`*.portfolio` or `*.xml`): import it on Folio's welcome screen, or put it into `FOLIO_DATA_DIR`. Folio asks for the password of an encrypted file and keeps it only until it restarts.
2. **Recommended: your PP preferences** (`name.abuchen.portfolio.ui.prefs`). They hold the API keys of your quote sources (EODHD, Alpha Vantage, Finnhub, Twelve Data, CoinGecko, ...). Without them, securities on those sources get no prices.

   | OS | File |
   |---|---|
   | Windows | `%LOCALAPPDATA%\PortfolioPerformance\workspace\.metadata\.plugins\org.eclipse.core.runtime\.settings\name.abuchen.portfolio.ui.prefs` |
   | macOS | `~/Library/Application Support/name.abuchen.portfolio.product/workspace/.metadata/.plugins/org.eclipse.core.runtime/.settings/name.abuchen.portfolio.ui.prefs` |
   | Linux | `~/.PortfolioPerformance/workspace/.metadata/.plugins/org.eclipse.core.runtime/.settings/name.abuchen.portfolio.ui.prefs` |

   Either copy it next to your portfolio into `FOLIO_DATA_DIR` (or point `FOLIO_PP_PREFS_FILE` at it); Folio imports the keys on every start when the file changed. Or upload it later in the app under **Settings → Quote sources → Import from Portfolio Performance**.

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
| `FOLIO_FILE_PASSWORDS` | *(empty)* | Comma-separated `filename.portfolio=secret` pairs, to open encrypted files without asking (for example for the nightly quotes after a restart) |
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
- [docs/api-contract.md](docs/api-contract.md) — Full REST API & Streamable HTTP MCP (`/mcp`) contract
- [PP compatibility matrix](https://r0gner.github.io/folio/compat/) — which Portfolio Performance desktop features Folio covers, with progress per release (data: [docs/pp-compat/matrix.yaml](docs/pp-compat/matrix.yaml))

## For Coding Agents & Contributors

Read [AGENTS.md](AGENTS.md) before making any changes. Folio enforces strict architectural boundaries, zero-slop conventions, an automated `control-folio.mjs audit-ui` verification harness (WCAG AA contrast, tap targets, overflow, canvas health), and a maintained user-facing [Feature Map](.agents/skills/verify-folio/features/README.md).

## License

- **Folio:** [Apache License 2.0](LICENSE)
- **Portfolio Performance Core (embedded unmodified):** Eclipse Public License 1.0 (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md))
