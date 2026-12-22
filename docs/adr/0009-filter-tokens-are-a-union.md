# ADR 0009: A filter is a union of depots, accounts and PP's grouped accounts

Status: accepted

## Context

Every report takes `filter`. It allowed one depot or one cash account plus taxonomy categories. PP desktop offers more:
each depot together with its reference account, and grouped accounts, which the user names and which count each depot or
account with an ownership share. PP keeps the groups in the portfolio file (`client-filter-definitions`), so desktop and
Folio can share them. The value of `filter` is stored in dashboards and used by API clients, so its format has to last.

## Decision

1. **No new notation.** A token without a colon is a UUID: a depot, else a cash account, else a group. Several of them
   are the union of their bookings, so "depot + reference account" is `<depotUuid>,<accountUuid>`. Categories
   (`<taxonomyId>:<categoryId>`) narrow that union as before.
2. **Shares only through a group.** PP writes a share as `uuid:5000` in the group. In `filter` this would look like a
   category, and an unnamed share is nothing a user could recognise later. When an element is named more than once, the
   highest share counts: adding something to a filter never makes it smaller.
3. **PP calculates.** Folio only reads the definition, as leniently as PP's UI does (unknown UUIDs are skipped, an
   unusable share means 100 %), and passes it to PP's `PortfolioClientFilter`.
4. **Lists of bookings stay real.** They show the bookings of the group with their full amounts and own ids, the rule of
   PP desktop's "All transactions".
5. **The selection is not shared.** PP also stores which filter each of its views last used
   (`client-filter-selection`). Folio neither reads nor writes it: a click on a filter must not change the file.

## Consequences

- A filter of two depots, a `400` before, is now their union.
- A group none of whose depots and accounts exist any more is listed as not usable and is an unknown filter for reports.
- PP's dashboards and data series refer to a group by its UUID, and so may Folio's. Editing a group has to keep it.
