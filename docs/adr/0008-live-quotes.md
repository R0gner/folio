# ADR 0008: Live quotes in a second copy of the portfolio, polled

Status: accepted

## Context

Folio should show the value and the change of the running day. PP has one place for an intraday price,
`Security.latest`, and it is part of the portfolio file. PP's calculations read it through
`Security.getSecurityPrice`, so a live quote there gives every report without a line of own arithmetic. But a quote
every few minutes in the loaded client would mean new revisions, conflicts with open forms, and quotes in the file
with the next booking. The roadmap planned a server-sent event stream.

## Decision

1. **A second client in memory.** `LivePortfolios` loads one copy per file from the bytes Folio last loaded or saved
   (`WorkingCopies`, the loader of write previews) and puts live quotes only there. The loaded client, the file and its
   revision never change. After a write the copy is rebuilt with the quotes already known. `ArchitectureTest` allows
   `Security.setLatest` only in the update of closing prices and in `LiveClient`.
2. **Polling, no stream.** `GET /files/{id}/live` answers at once with what there is and says when to ask again. An
   event would only have told the browser to fetch the reports anyway; polling survives proxies, sleep and lost
   connections without code, and is typed like every other endpoint.
3. **Asking is what loads quotes.** There is no schedule on the server: no open page, no request. A quote is loaded
   every 5 minutes, that of an open security page every minute, once for all tabs and files. After the close a market is
   left alone until its next opening.
4. **PP's own feeds, and only the ones the user set.** The feed PP desktop would ask for the latest quote is asked.
   A security whose feed has closing prices only keeps its last close and is listed under `gaps` with the reason.
   Grouping by source, limits and rate-limit detection are those of the closing-price update (`QuoteRequests`).
   Yahoo's answer is fetched once and also gives the time of the quote and the trading hours, which PP drops.
5. **A change of one day needs the close of the day before.** If the file lacks it, Folio loads the missing closing
   prices into the copy first and holds the live quote back until they are there. A feed can lack yesterday's close until
   late the next morning (Yahoo sends `null`); the previous close that Yahoo's quote states then fills that one day,
   also while the closing prices are still loading or when their source does not answer.

6. **Reports exist once.** `prices=live` runs the same report on the copy (`CalculationService.with`). The version of
   the quotes is part of the cache key, so a report is computed again only when a quote changed.
7. **On by default, one switch for the installation.** Live quotes send a source nothing the update of closing prices
   does not send already, and only while somebody looks. The switch is under Settings, `Quote sources`; off, no source
   is asked and every view shows the closing prices.
8. **One question per open page.** The web UI asks `/live` once for the whole app, with the securities the visible
   page needs, and loads its reports again only when `version` changed. A tile, header or list never asks by itself.
9. **Yahoo only after one confirmation.** For held securities whose source has no live quote, Folio offers Yahoo once
   per file. Accepting tells Yahoo the tickers and stores the choice in PP's own field (`latestFeed`), so PP desktop
   uses it too. Each ticker is checked first: the same letters can be another security at Yahoo.
10. **The course of the day is PP's calculation, repeated.** Yahoo's answer already holds the prices of every minute.
    For the curve Folio puts the prices of each moment into the copy and lets PP value it, then restores the newest
    ones; no other report can run on the copy meanwhile. It is computed only when somebody asks, once per version.

## Consequences

- One more client in memory per file somebody looks at, dropped 45 minutes after the last look.
- Live values are never "real time": exchanges delay quotes, often by 15 minutes. The answer carries the time of the
  quote, or none where the feed states only a day.
- Quotes dated after the server's day are not used, because PP values nothing beyond today.
- Closing prices loaded into the copy are loaded again by the next update of the file.
- When the file on disk is not the loaded one, there are no live quotes until it has been reloaded.
