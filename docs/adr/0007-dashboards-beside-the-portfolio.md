# ADR 0007: Dashboards are stored beside the portfolio file

Status: accepted

## Context

Users build their own dashboards from widgets. Portfolio Performance has dashboards too, inside the portfolio file:
columns with stacked widgets, whose types and drawing live in the desktop UI and not in the libraries Folio uses.
Three places were possible: PP's own dashboards, a settings list inside the portfolio file (as for watchlist columns),
or a document of Folio's own.

## Decision

1. **One JSON document per portfolio file: `<dataDir>/dashboards/<fileId>.json`,** written through `SettingsStore`
   (ADR 0003) and registered in `FileSidecars`. Per file, because widgets name depots, categories and watchlists of
   exactly that file. Moving a widget never saves the financial data: no snapshot, no audit entry, no new revision,
   no conflict with a portfolio open in PP.
2. **PP's dashboards are neither read nor changed.** A one-time import may come later; there is no link back.
3. **A dashboard is an ordered list of widgets with a width** (3, 4, 6, 8 or 12 of twelve columns). There are no
   coordinates and no heights, so one definition works on every screen size.
4. **`GET` and `PUT /files/{id}/dashboards` carry the whole document** with `version` / `expectedVersion` (409
   `dashboards-changed`). Order, creation and deletion need no endpoints of their own.
5. **The server checks shape and size, not widget types.** A new widget needs no backend change, and a widget of a
   newer Folio survives a save by an older one. `options` is a map of texts for the same reason.
6. **The server assigns dashboard ids** (`crypto.randomUUID` is missing in browsers on plain HTTP) and resolves PP
   period codes to dates, because trading days need PP's calendar.
7. **An unreadable document is an error (`dashboards-unreadable`), never an empty list:** the next save would
   otherwise replace what is still on disk.

## Consequences

- All devices see the same dashboards; there are no per-user ones, because Folio has no user accounts.
- Dashboards are part of a backup of the data folder, not of Folio's portfolio backups. Deleting a file archives them
  with its backups, or deletes them together with the backups.
- A dashboard does not travel with the portfolio file to another installation.
