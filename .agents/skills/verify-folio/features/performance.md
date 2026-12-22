# Performance

The Performance page explains the result of the selected period and filter: PP's "Performance calculation" leads from the initial value through gains, earnings, fees, taxes, currency gains and transfers to the final value, and every line opens to what is behind it.

## Sub-features

- `performance-calculation` lists `Initial value`, `Unrealized gains`, `Realized gains`, `Earnings`, `Fees`, `Taxes`, `Currency gains on accounts`, the subtotal `Total Gain` (the figure of the Overview), `Deposits and removals` and `Final value`; every line before `Final value` is signed and they add up to it.
- `calculation-drilldown` opens a line (whole row, `aria-expanded`) to its parts: securities open the security page, accounts (initial and final value) their statement, and `Interest`, `Without a security`, `Deposits` and `Removals` a sheet with the bookings behind them. Gains on securities in another currency show `of which currency`. Open lines stay open on Back (session).
- `calculation-difference` shows a `Difference` line before `Final value` only when PP's own figures leave a gap.

## How to get to it (user POV)

- Choose `Performance` in the sidebar section `Analysis` or in the phone drawer (route `/performance`).
- Tap the `Total Gain` figure on the Overview; Back returns there.
- API: `GET /api/v1/files/{id}/performance/calculation?from=&to=&filter=&currency=`; MCP `folio_get_performance_calculation`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch --scenario multi-currency,oversell,empty` and `control-folio doctor` reports `ok: true`; headless Chrome is running via `control-folio browser start`.

- **From the Overview.** `$CTRL browser open / --viewport 1440x900`, `$CTRL browser click --role link --name "Total Gain"`: heading `Performance`, and the `Total Gain` row shows the same amount as the Overview.
- **Open a line.** `$CTRL browser click --role button --name "Earnings"`: rows per security and `Interest` appear. Click `Interest`: a sheet lists the interest bookings; their amounts add up to its subtitle.
- **Period and filter.** `$CTRL browser click --role button --name "1Y"`: the dates under `Initial value` and `Final value` and all amounts change.
- **API.** `$CTRL api GET "/api/v1/files/multi-currency/performance/calculation"`: the amounts of all `lines` before `FINAL_VALUE` add up to it; `absoluteGain` equals `kpis.absoluteGain` of `/performance`.
- **Phone.** `$CTRL browser open /performance --viewport 375x812`, `$CTRL browser audit`: `horizontalOverflow` is `false`, `errors` is `[]`.
- **Empty.** With the file `empty` the section reads `There is nothing to calculate for this period.`

## Gotchas

- The `Difference` line is not a Folio bug: PP rounds every converted booking (a few cents), values a trade in a foreign currency with the booked exchange rate but the holding with the day's rate, and counts no gain on shares that were never bought (`oversell`: 267.85 EUR). PP desktop hides the gap.
- `Initial value` is the close of the period's first day; that day's bookings are part of it. With `Max` it is the day before the first booking, so 0.
- Deliveries count as deposits and removals, as in PP. With a depot filter, a purchase paid from an account outside the filter is a delivery too.
