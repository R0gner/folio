# Folio

**Hosted Portfolio Performance** — a fast, lightweight, self-hosted web app (PWA), REST API, and MCP server built directly on top of the unmodified [Portfolio Performance](https://github.com/portfolio-performance/portfolio) Java core.

> **Status:** Early development (`v0.1` architecture & prototype phase).

## Why Folio?

[Portfolio Performance](https://www.portfolio-performance.info/) has one of the best open-source financial domain models in existence (TTWROR, IRR, multi-currency, taxes, fees, splits, cash accounts, taxonomies, and 100+ bank PDF importers), but it is a desktop-first Java/SWT application.

Folio keeps **100% native compatibility** with your existing `.portfolio` and `.xml` files and delegates all calculations to the real Portfolio Performance core — while giving you:

- **Modern, fast Web UI & PWA** (Desktop & Mobile, Linear/Notion-inspired Dark & Light Mode, EN + DE)
- **Zero lock-in:** Continue opening the exact same file in the Portfolio Performance desktop app whenever you want (with automatic file-watcher reload and safe atomic writes)
- **Lightweight Homelab Docker container** (single container, multi-arch `amd64`/`arm64`, Java 21 + Javalin + static React bundle)
- **Built-in EoD Quote Updater** using Portfolio Performance's own quote & FX feeds
- **Agent-ready (v0.2):** Clean Write REST API, PDF import endpoint, and MCP server for automated broker syncing (e.g., Scalable Capital, Trading 212, OpenClaw)

## Quickstart (Docker)

Run Folio against the included sample portfolio (`fixtures/sample.xml`) or your own `.portfolio` / `.xml` directory:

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

## Architecture & Roadmap

See [docs/architecture.md](docs/architecture.md) for the full system design, tech stack, and milestone roadmap (`v0.1` → `v0.3`).

## For Coding Agents & Contributors

Read [AGENTS.md](AGENTS.md) before making any changes. Folio enforces strict architectural boundaries, zero-slop conventions, and a maintained user-facing [Feature Map](.agents/skills/verify-folio/features/README.md).

## License

- **Folio:** [Apache License 2.0](LICENSE)
- **Portfolio Performance Core (embedded unmodified):** Eclipse Public License 1.0 (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md))
