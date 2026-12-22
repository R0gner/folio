# Performance

The Performance page explains the result of the selected period and filter: PP's "Performance calculation" leads from the initial value through gains, earnings, fees, taxes, currency gains and transfers to the final value, and every line opens to what is behind it. Below it follow the wealth over time as a line chart, the monthly returns as a heatmap, the risk (drawdown chart and figures) and the securities that gained and lost most.

## Sub-features

- `performance-calculation` lists `Initial value`, `Unrealized gains`, `Realized gains`, `Earnings`, `Fees`, `Taxes`, `Currency gains on accounts`, the subtotal `Total Gain` (the figure of the Overview), `Deposits and withdrawals` and `Final value`; every line before `Final value` is signed and they add up to it.
- `calculation-drilldown` opens a line (whole row, `aria-expanded`) to its parts: securities open the security page, accounts (initial and final value) their statement, and `Interest`, `Without a security`, `Deposits` and `Withdrawals` a sheet with the bookings behind them. Gains on securities in another currency show `of which currency`. Open lines stay open on Back (session).
- `calculation-difference` shows a `Difference` line before `Final value` only when PP's own figures leave a gap; its hint names exchange rates and overselling, or rounding below 0.10.
- `wealth` (`Wealth over time`) draws one line per day for `Total value`, `Invested capital` (dashed), `Gain`, `Earnings`, `Fees` and `Taxes`; the last three add up from the start of the period. The legend (group `Lines in the chart`) switches the lines with `aria-pressed` buttons, by default the first three; the choice is kept per device (`localStorage` `folio.performance.wealthSeries`), without any line the chart says `Choose at least one line`. Hover or long-press lists the day's amounts of the lines shown; `Fullscreen chart` opens the same card with the timeframe bar.
- `monthly-returns` is one table of years (newest first) and months with the return of the year: six years, the rest behind `Show all years`. In a narrow container a year becomes a block of two lines with six months. The tint is full at ±7 %; `—` is a month before the first holding or after the period. A tooltip shows two decimals.
- `risk` shows the distance to the last high per day as a red area below zero (`Drawdown over time`; hover or long-press shows day and percentage) and nine figures, each with a sentence that explains it: `Maximum drawdown` (high, low, recovery), `Current drawdown`, `Longest drawdown`, `Longest recovery`, `Volatility` (with the annualized one), `Semivolatility`, `Sharpe ratio` (with the risk-free rate of the file; the pencil `Change risk-free rate` next to it opens the sheet `Risk-free rate` and writes `file.update riskFreeRate`, missing without write access), `Highest value` and `Below highest value`. An undefined figure reads `—`.
- `contributors` lists `Winners` and `Losers` (five each, `Show all <n>` for the rest) with gain and TTWROR; a row opens the security, `Sold` marks a security that is no longer held. `Other` is the part of the total gain that belongs to no security.
- `security-performance` is PP's Performance → Securities table (`GET /api/v1/files/{id}/performance/securities?costMethod=fifo|moving_average`, MCP `folio_list_security_performance`): a per-device `FIFO` / `Moving avg.` segmented toggle (default `FIFO`, stored in `localStorage`), search, position status filter (`All`/`Open`/`Sold`), and sortable columns (name, TTWROR, IRR, gain, dividends on tablets; plus unrealized and realized gains, cost basis and dividend yield on cost from `xl` 1280 px; the table never scrolls sideways). On phones each row shows name, return and gain. Clicking any row opens a detail sheet with all figures (also fees, taxes, annualized TTWROR, holdings gain, yields on value and per year, payments and their frequency, shares, price, price range in the period, all-time high and distance to it) and `Open security`. For a period with a start the sheet (and the hover text of the column) says that cost basis and average purchase price count what was held then with its value on that day, as in PP; for `Max` it does not. Amounts and share counts follow privacy mode.
- `figure-info` (see `dashboard-overview.md`): info buttons beside `Total Gain` in the calculation, `Monthly returns`, `Winners and losers` and `Securities` (gain, TTWROR, IRR, purchase value by FIFO and by moving average, dividend yield). `Risk` and `Wealth over time` already show their sentences on the page.

## How to get to it (user POV)

- Choose `Performance` in the sidebar section `Analysis` or in the phone drawer (route `/performance`).
- Tap the `Total Gain` figure on the Overview; Back returns there.
- API: `GET /api/v1/files/{id}/performance/calculation?from=&to=&filter=&currency=`; MCP `folio_get_performance_calculation`. The sections below use `/performance/wealth` (MCP `folio_get_wealth`), `/performance/monthly`, `/performance/risk`, `/performance/contributors` and `/performance/securities` (MCP `folio_get_monthly_returns`, `folio_get_risk`, `folio_list_contributors`, `folio_list_security_performance`).

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch --scenario multi-currency,oversell,empty` and `control-folio doctor` reports `ok: true`; headless Chrome is running via `control-folio browser start`.

- **From the Overview.** `$CTRL browser open / --viewport 1440x900`, `$CTRL browser click --role link --name "Total Gain"`: heading `Performance`, and the `Total Gain` row shows the same amount as the Overview.
- **Open a line.** `$CTRL browser click --role button --name "Earnings"`: rows per security and `Interest` appear. Click `Interest`: a sheet lists the interest bookings; their amounts add up to its subtitle.
- **Period and filter.** `$CTRL browser click --role button --name "1Y"`: the dates under `Initial value` and `Final value` and all amounts change.
- **API.** `$CTRL api GET "/api/v1/files/multi-currency/performance/calculation"`: the amounts of all `lines` before `FINAL_VALUE` add up to it; `absoluteGain` equals `kpis.absoluteGain` of `/performance`.
- **Wealth.** `$CTRL browser open /performance --viewport 1440x900`, `$CTRL browser click --role button --name "Taxes"`: a line is added and the button is pressed, also after a reload. The last entries of `$CTRL api GET "/api/v1/files/multi-currency/performance/wealth"` equal the lines of `/performance/calculation` (`totalValue` = `FINAL_VALUE`, `earnings` = `EARNINGS`; fees and taxes with the opposite sign). With amounts hidden the axis is empty and the tooltip shows `•••`.
- **Monthly returns.** `$CTRL browser open /performance --viewport 1440x900`: the table `Monthly returns` has a row per year with twelve months and `Total`; the totals equal `years[].total` of `$CTRL api GET "/api/v1/files/multi-currency/performance/monthly"`.
- **Risk.** On the same page the section `Risk` shows the chart `Drawdown over time` and nine figures; they equal `figures` of `$CTRL api GET "/api/v1/files/multi-currency/performance/risk"`. With amounts hidden only the amounts of `Highest value` and `Below highest value` turn into `•••`.
- **Risk-free rate.** On a disposable copy click `Change risk-free rate`, enter `2.5`, `Save`: the note reads `Risk-free rate 2.50%`, the Sharpe ratio falls, `GET …/audit?limit=1` shows `FILE_UPDATED` with `riskFreeRate` `0 %` → `2.5 %`. `150` or letters show an error and disable `Save`.
- **Winners and losers.** Click a row under `Winners`: the security page opens; Back returns. All gains plus `Other` add up to `Total Gain`.
- **Securities table.** Scroll to `Securities`: switch between `FIFO` and `Moving avg.` (persisted across reload), sort by clicking a column header (or `Sort` on phone), click a security row to open its detail sheet with all metrics and `Open security`.
- **Phone.** `$CTRL browser open /performance --viewport 375x812`, `$CTRL browser audit`: `horizontalOverflow` is `false`, `errors` is `[]`.
- **Empty.** With the file `empty` the section reads `There is nothing to calculate for this period`

## Gotchas

- `Invested capital` in `Wealth over time` starts with the value on the first day of the period, so that total value minus invested capital is the period's gain. The Overview's `Invested` counts since the first booking; both agree for `Max`.
- `Gain` in the chart is PP's delta, so its last day is `Total Gain` plus the `Difference` line, if there is one.
- The `Difference` line is not a Folio bug: PP rounds every converted booking (a few cents), values a trade in a foreign currency with the booked exchange rate but the holding with the day's rate, and counts no gain on shares that were never bought (`oversell`: 267.85 EUR). PP desktop hides the gap.
- `Initial value` is the close of the period's first day; that day's bookings are part of it. With `Max` it is the day before the first booking, so 0.
- Earnings, fees and taxes here equal the totals on the Dividends page for the same period: all reports leave out the bookings of the start day. Only the transactions list (`GET /transactions?from=`) includes it.
- The first and the last month count in full, also when the period starts or ends inside them (as PP's heatmap); the year's total covers the same months.
- Deliveries count as deposits and removals, as in PP. With a depot filter, a purchase paid from an account outside the filter is a delivery too.
- The risk-free rate is a property of the portfolio file, shared with PP desktop, so a change moves the Sharpe ratio everywhere (also dashboard tiles). A file without one counts with 0 %.
- A period with fewer than two trading days has no volatility and no Sharpe ratio (`—`). In a period that only lost, `Current drawdown` is the loss since the first day, while PP's widget shows 0 %.
- `Volatility` grows with the length of the period, like PP's widget of that name; the figure `p.a.` below it is comparable between periods.
- `Winners` and `Losers` keep their heading when nobody is in them (`No security with a loss.`). A calculation line opens only when something behind it is not zero. The sort sheet on phones spells the figures out (`Unrealized gain`), its button keeps the short column name.
