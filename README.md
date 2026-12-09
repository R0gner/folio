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

## Architecture & Roadmap

See [docs/architecture.md](docs/architecture.md) for the full system design, tech stack, and milestone roadmap (`v0.1` → `v0.3`).

## For Coding Agents & Contributors

Read [AGENTS.md](AGENTS.md) before making any changes. Folio enforces strict architectural boundaries, zero-slop conventions, and a maintained user-facing [Feature Map](.agents/skills/verify-folio/features/README.md).

## License

- **Folio:** [Apache License 2.0](LICENSE)
- **Portfolio Performance Core (embedded unmodified):** Eclipse Public License 1.0 (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md))
