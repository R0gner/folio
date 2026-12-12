# PP compatibility matrix (draft, not public)

Which Portfolio Performance desktop features Folio covers. Draft under review; not linked from README.

- `matrix.yaml` — one row per user-facing PP feature (area, logic core/client/mixed, weight 1-3, Folio status for view / edit (web UI) / api, with `since` + `history`).
- `datamodel.yaml` — second metric: PP model fields Folio can read/write.
- `history.json` — parity % per Folio release, computed by `tools/score.py matrix.yaml history.json`.
- `raw/` — research inputs (PP manual, desktop client code, core code, changelog/forum, Folio inventory).
- `tools/build.py` + `page.html` — renders the review page (paths are from the research workspace; adjust before reuse).

Score: per feature, mean of applicable aspects view + edit (done 1, partial 0.5, open 0, n/a skipped); parity = mean over features; weighted variant multiplies by weight. `not_planned` rows are excluded once set.
