# Fixtures

- `sample.xml`: the hand-made sample portfolio used by backend tests, the verify harness default and README screenshots.
- Everything else is generated on demand by **folio-fixtures** (below), so scenarios are reproducible and never committed.

## folio-fixtures (generated scenarios)

A CLI in the backend (`dev.folio.fixtures.FixturesCli`) builds a PP `Client` with PP core model classes, books
everything the way PP's dialogs do (buy/sell as `BuySellEntry` with cross entry, transfers as `AccountTransferEntry`
with forex unit, dividends with tax/fee/forex units, prices as `SecurityPrice` series) and saves it through PP's own
`ClientFactory`, so PP desktop opens the files. Same seed + `--as-of` = byte-identical XML (the binary format differs
only in zip timestamps). Names are generic; ISINs are fake (`XF…`) with valid check digits; all securities use the
`MANUAL` quote feed, so nothing goes online.

```bash
cd backend && ./gradlew installDist                  # adds bin/folio-fixtures next to bin/folio-backend
B=backend/build/install/folio-backend/bin/folio-fixtures
$B --list
$B edge-basic --out /tmp/edge.xml [--seed 42] [--format xml|portfolio] [--as-of 2025-12-31] [--scale 1]
$B edge-basic --out /tmp/edge-x10.xml --amount-factor 10  # amounts and share counts x10; prices, ids, texts unchanged
$B edge-basic --out /tmp/edge.portfolio --password secret  # encrypted like PP desktop does
$B unicode,retired,plans --out-dir /tmp/scenarios  # one <preset>.xml per preset
./gradlew fixtures --args="large --out /tmp/large.xml"   # without installDist
```

Launch a disposable Folio on generated scenarios (instead of copying this folder):

```bash
.agents/skills/verify-folio/scripts/control-folio.mjs launch --scenario multi-currency,retired [--seed 7]
```

`./verify e2e` (E2E smoke) uses the same launch with `multi-currency`; nightly CI runs it on every preset but `large`/`huge`.

| Preset | What it covers | XML size | Generation |
|---|---|---|---|
| `empty` | no accounts, depots or securities | 6 KB | < 0.1 s |
| `edge-basic` | one EUR account + depot, deposit, buys, daily prices, dividend on 2024-02-29, partial sell, removal, interest | 52 KB | < 0.1 s |
| `multi-currency` | EUR reporting; USD/GBP/CHF/JPY accounts and securities; FX transfers, FX buys, FX dividends, security transfer | 256 KB | < 0.1 s |
| `retired` | retired accounts (zero and residual balance), retired depots (empty and still holding), retired securities | 126 KB | < 0.1 s |
| `oversell` | sells 15 shares while 10 are held (PP's consistency check reports exactly this) | 89 KB | < 0.1 s |
| `negative-cash` | buys without cash, overdraft fees and interest charges, an unfunded USD margin account | 88 KB | < 0.1 s |
| `unicode` | emoji (incl. ZWJ), `<b>x</b>`/`<script>`, quotes, 375-char names, Arabic/Hebrew (RTL), CJK, newlines in notes | 56 KB | < 0.1 s |
| `taxonomies-deep` | six-level taxonomy, assignments summing to 100 %, 50 % and 120 %, sibling weights not summing to 100 %, a flat second taxonomy | 95 KB | < 0.1 s |
| `plans` | weekly, bi-weekly, monthly, quarterly, yearly plans; buy, deposit, removal, interest; executions up to `--as-of` | 300 KB | < 0.1 s |
| `client-filters` | PP's grouped accounts: full, half and mixed shares, one with a deleted account, one with deleted ones only; two depots with bookings across them | 97 KB | < 0.1 s |
| `large` | 20 years, 500 securities, ~22,000 bookings, 324k prices (daily for 10 %), delistings, asset-class taxonomy | 46 MB (3.6 MB `.portfolio`) | ~1 s |
| `huge` | `large` × 5 for load tests: 2,500 securities, ~110,000 bookings, 1.6M prices | 236 MB (18 MB `.portfolio`) | ~5 s |

`FixturesRoundTripTest` writes every preset except `huge` (and `large` at 5 % scale), loads it with the same
adapter Folio uses, saves and reloads it, compares counts, balances, share sums and all names/notes, and runs PP's
own consistency checks (`Checker.runAll`, what PP desktop runs on open): clean for every preset but `oversell`.

## Optional external corpus: PP's own test files

The Portfolio Performance repository (github.com/portfolio-performance/portfolio, EPL-2.0) has many real-world
test files under `name.abuchen.portfolio.tests/src/` (`issues/`, `scenarios/`). They are useful for compatibility
checks, but **do not commit them here** (license and repository size). `pp-corpus.txt` pins a small list (tag +
SHA-256 per file); fetch it only when you need it:

```bash
node fixtures/scripts/fetch-pp-corpus.mjs     # -> fixtures/.pp-corpus/ (git-ignored), verifies hashes
```

To extend the list, add `<sha256> <path>` lines for files at the pinned tag and keep the tag in step with
`ppVersion` in `backend/gradle.properties`.
