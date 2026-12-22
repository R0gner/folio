# ADR 0006: Security search, and network calls before the write lock

Status: accepted

## Context

PP desktop asks its search providers one after the other. Folio did the same in `PortfolioWriteAdapter`, so one
slow provider delayed the whole answer. Creating a found security meant copying ticker and feed into
`instrument.create`, which loses PP's feed properties (the CoinGecko coin id) and left the currency to the caller:
Yahoo states none, and PP then silently uses the base currency of the file.

`instrument.createFromSearch` needs the network twice: to look the offer up again, and to download the historical
quotes. Operations run under the file's write lock (ADR 0002), and a slow feed must not block every reader.

## Decision

1. **`service/SecuritySearchService` asks every provider at the same time.** Each source has its own two threads,
   5 s limit, 10 min cache and 60 s pause after a rate limit (`LookupPool`). Merging, ranking and offers are pure
   functions in `core/search/`; the search keeps no session on the server.
2. **An offer id names the lookup that found it** (source, search term, ticker, exchange, currency) instead of
   carrying feed settings. Folio repeats the lookup, normally from the cache, and lets PP's own
   `ResultItem.create(client)` build the security. A forged id can only name another lookup.
3. **The currency is the unit the quotes come in, and never guessed.** Where the feed states another one than the
   listing (pence, cents), the feed decides. If no source states any, the caller has to; a contradicting one is refused.
4. **An operation may declare a `preparation()`**, which `MutationExecutor` runs before it takes any lock, once per
   changeset, for dry runs and commits. `apply` stays free of network calls and reads the result from `OpContext`.
5. **Quotes of a new security load after the commit.** `QuoteUpdateService` downloads them on detached copies
   without a lock and then saves like the nightly refresh: write lock, optimistic guard, atomic save, no snapshot,
   audit entry with source `folio`. Prices are dropped when the feed was changed in the meantime.
6. **A download that depends on the file is planned under the lock and sent without it.** A quote refresh needs feed
   settings and stored prices, which `preparation()` cannot see, and refs may be bound only by the same changeset. So
   the operation asks for it in the preview (`OpContext.downloaded`), on copies of the securities. `MutationExecutor`
   then releases the lock, sends the requests, takes the lock again, previews once more on the file as it is now and
   commits. The nightly refresh and the first quotes of a new security do the same without a changeset. The answers
   are stored in the live security only if its quote settings and prices are still the ones the feeds were asked with.

## Consequences

- Creating answers without waiting for a download. The quotes arrive with a later revision; if the download fails,
  the security stays, the failure appears under Alerts and the next refresh tries again.
- Reads and edits of a file never wait for a quote feed. Refreshes of the same file run one after the other.
- A preparation sees the raw input: refs of the same changeset are not bound yet.
- An offer can disappear between search and creation (`search-offer-gone`), and a source can be down
  (`search-source-unavailable`). Nothing is written then.
