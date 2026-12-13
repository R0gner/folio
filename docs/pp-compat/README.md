# PP compatibility matrix

Which features of the Portfolio Performance (PP) desktop app Folio already covers, for people deciding whether they can switch. Published at https://r0gner.github.io/folio/compat/ (built on every push to `main` by `.github/workflows/pages.yml` via `frontend/scripts/build-compat-page.mjs`). This folder is the only place that tracks PP parity; Folio-only features go to `docs/roadmap.md`.

Content is German, because the audience is the (mostly German) PP community.

## Files

- `matrix.yaml`: one row per user-facing PP capability (not per dialog), grouped into areas.
- `datamodel.yaml`: second metric, which user-relevant fields of the PP data model Folio can read/write via REST/MCP.

## Row schema (`matrix.yaml`)

| Field | Meaning |
|---|---|
| `id` | Stable `<AREA>-<NN>`. Never renumber; append new rows with the next free number. |
| `area`, `name`, `desc` | Area id, short German name, one German sentence. |
| `logic` | `core` (logic in PP core, Folio only needs API + UI), `client` (only in the desktop UI bundle, Folio must rebuild it), `mixed`. |
| `weight` | 3 = daily driver for switchers, 2 = commonly used, 1 = niche. Confirmed by the owner 2026-12-13. |
| `pp_since` | PP version that introduced it (`vor 2021` if older). |
| `planned` | Optional. `false` = owner decided Folio will not build it; excluded from all percentages. |
| `view` | Web UI shows it. |
| `edit` | Web UI can create/change/delete it. |
| `api` | Usable via REST/MCP: reading for display features, writing for edit features, both where both apply. |

Each aspect is `{status, since, note, history}`:
- `status`: `done` (comparable to PP), `partial` (note says what is missing), `open`, `n/a` (aspect does not exist for this feature). A row whose aspects are all `n/a` is "entfällt" (desktop-only, e.g. update check) and not counted.
- `since`: Folio version in which the aspect reached its current status. For unreleased work use the version it will ship in; the page shows it as "in Arbeit" until that tag exists.
- `history`: optional earlier, lower statuses, e.g. `[{v: 0.1.0, status: partial}]`.

## Scoring

Per feature, the applicable aspects `view` and `edit` are averaged (done 1, partial 0.5, open 0, n/a skipped). Parity = mean over counted features; the weighted variant multiplies by `weight`. "Per API/MCP" is the mean of `api` alone. The chart has one point per release tag `vX.Y.Z` (status as of that version), plus a `main` point while rows carry unreleased versions. A release without new capabilities leaves the numbers unchanged.

## Updating

- Feature PRs: update the matching rows in the same PR (see AGENTS.md section 5).
- Preview locally: `cd frontend && node scripts/build-compat-page.mjs --out /tmp/compat` (validates the YAML and fails on bad rows).
- The initial matrix (2026-12-12/13) was researched from the PP manual (portfolio-help), PP source (UI + core), PP release notes and forum, and Folio's code; weight-3 rows and all doubtful rows were verified against the code.
