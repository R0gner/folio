# 4. PP changelog timeline and user-interest signals (forum)

Researcher: pp-changelog-forum. Date: 2026-12-12.

Sources:
- Release notes: `/home/user/research/pp/portfolio-product/metainfo/info.portfolio_performance.PortfolioPerformance.metainfo.xml`. It lists 131 releases from 0.50.4 (2021-02) to 0.91.0 (2026-12-06), but only 0.64.2 (2023-07) and later have description text.
- 0.50.4 to 0.64.1 (2021-02 to 2023-06): taken from the forum's official changelog topic "Neues & Nennenswertes" (t/23, 322k views, 2297 likes, the most-liked topic in the forum) and from GitHub releases page 11.
- Forum: forum.portfolio-performance.info was reachable through WebFetch using the Discourse `.json` endpoints (`/top.json`, `/c/<id>/l/top.json`, `/t/<slug>/<id>.json`). `search.json` is blocked by robots.txt. All view, like and post counts below are all-time figures as of late 2026.
- GitHub: the issue search is blocked by robots.txt, so there are no reaction counts. The releases pages were rate-limited after two fetches.

Forum category ids, for reference: 10 Deutsch (5 How-to, 9 Forum, 11 Installation, 12 PDF-Import, 13 Auswertungen/Wünsche, 14 Kurse, 15 Buchungen), 16 English (18–23).

---

## 1. Timeline of notable user-facing features (2021+)

Format: `version (YYYY-MM)`: feature. Fixes and per-bank PDF importer lists are omitted.

### Pre-2021 baseline (already present before 0.50)
- Core model: deposit accounts, securities accounts (Depots) and reference accounts. Transaction types: buy, sell, inbound/outbound delivery, deposit, withdrawal, interest, dividend, fees, taxes, fee/tax refunds, transfers between accounts and between depots.
- Performance: TTWROR and IRR (IZF), absolute performance, the performance calculation tree ("Performance-Berechnung"), benchmarks, and the securities performance view (Performance > Wertpapiere).
- Reports: Statement of Assets (Vermögensaufstellung) with the Time Machine, the asset chart, the performance chart, the returns/volatility chart, Earnings & Expenses (renamed Zahlungen in 0.55), trades, rebalancing (taxonomy target weights), and the monthly-returns heatmap.
- Taxonomies (Klassifizierungen) with weights. Templates include asset class, region, industry (GICS) and "Pantoffel".
- Dashboard with configurable widget columns, introduced around 2018.
- Prices: Yahoo, Alpha Vantage, Finnhub, HTML table, JSON, ECB exchange rates, Portfolio Report and others. Stock split dialog. Savings plans (Sparpläne). Filters, called "grouped accounts" since 0.75. Bookmarks (links to external sites). Attributes and limits. DivvyDiary upload.
- Import: PDF importers (the killer feature in the DACH region), CSV import with templates, and the IB Flex Query.
- Files: XML file, password-protected AES file, and portable versions.

### Buchungen / transactions
- 0.52 (2021-04): CSV import of foreign-currency dividends.
- 0.56.5 (2022-02): option to prefill new transactions with the current time.
- 0.57 (2022-04): savings plans of type "withdrawal" (recurring withdrawals).
- 0.62.1 (2023-05): booking dialogs accept subtraction in number fields.
- 0.69 (2024-06): savings plan of type "Interest". Balance-discrepancy finder dialog ("Saldodifferenzen finden").
- 0.71 (2024-09): dividend dialog prefills the share count from current holdings.
- 0.72 (2024-11): weekly and bi-weekly savings plans.
- 0.73 (2024-12): Ctrl-D duplicates a transaction.
- 0.79 (2025-08): taxes on savings-plan purchases.
- 0.80 (2025-09): context action to generate removal transactions for a dividend.
- 0.81 (2025-12): the input dialog presets the date from the last entry.
- 0.82 (2026-03): ex-date field on dividends and other security account transactions. 0.83 (2026-04): backfill tool for ex-dates.
- 0.85 (2026-07): ownership percentage on grouped accounts, for jointly held accounts.
- 0.86 (2026-07): source field editable inline. 0.88 (2026-10): converting a transaction (e.g. buy to delivery) keeps its source.

### Import / Export
- 0.51.2 (2021-03): CSV config for "free brokers".
- 0.53 (2021-06): import PDFs from ZIP files.
- 0.56 (2021-11): document file name stored in a new "Quelle" (source) attribute.
- 0.62 (2023-04): separate last-used folders for PDF import, CSV import and CSV export. Export of security prices in the display currency.
- 0.65 (2023-08): price-provider suggestions for newly imported securities. Matching new PDF securities to existing ones.
- 0.68 (2024-03): simplified CSV number format (choose the decimal separator). Merge the "source" attribute from another file.
- 0.69.1 (2024-07): CSV export of the stacked taxonomy chart.
- 0.70 (2024-08): alternative XML format with `id` references. CSV import of transfers between accounts in different currencies.
- 0.78 (2025-08): CSV export now includes taxes, fees and shares, sorted by date. Taxonomy structure export/import as JSON.
- 0.79 (2025-08): bulk import/export of classifications.
- 0.81.1 (2026-01): better duplicate detection, including transfers matched across accounts.
- 0.83.1 (2026-04): Trade Republic full-history CSV import.
- 0.85 (2026-07): for unrecognized PDFs, the wizard shows the PDF next to a transaction editor for manual entry by copy and paste.
- 0.86 (2026-07): import/export of custom security attributes via CSV. 0.86.1: last directory remembered per account.
- 0.88 (2026-10): CSV export of the lists of deposit accounts, securities accounts and savings plans.
- 0.90 (2026-11): XTB CSV import.
- 0.89 (2026-10): experimental MCP endpoint so AI assistants can read and update portfolio data. Off by default.
- 0.58 (2022-05): experimental binary file format, which loads faster. 0.68 (2024-03): simplified Save / Save as.
- 0.61.1 (2023-02): file lock while saving, so network or cloud storage does not sync half-written files.

### Kurse / prices
- 0.50.4 (2021-02): Binance feed; Vienna and Moscow trading calendars.
- 0.51.2 (2021-03): custom date formats for the JSON feed.
- 0.52 (2021-04): inactive securities are not updated on file open.
- 0.54 (2021-07): CoinGecko; Euribor/Libor indices.
- 0.56 (2021-11): EOD Historical Data. "Limit" attribute type with colours and distance to the limit.
- 0.59.5 (2022-12): simplified crypto entry.
- 0.61.4 (2023-03): €STR/EONIA feed; more currencies.
- 0.62 (2023-04): JSON feed scaling factor.
- 0.68.4 (2024-04): CoinGecko API key.
- 0.69 (2024-06): Portfolio Report supports crypto and prices in other currencies.
- 0.71 (2024-09): India mutual fund API; update prices of the selected securities.
- 0.75 (2025-04): new instrument search dialog.
- 0.76 (2025-05): PP's own built-in price provider in beta (forum t/32800: 16.7k views, 109 likes, 145 posts). TwelveData.
- 0.77.2 (2025-06): CoinGecko demo key; JSON feed time zone.
- 0.78/0.79 (2025-08): price update status view. Configure which instruments update on open or periodically. Menu item to update only held securities.
- 0.80.x (2025-09 to 11): Binance futures and MEXC feeds; exact ticker lookup; option to disable automatic downloads in the provider search.
- 0.83 (2026-04): different tickers for historical and latest quotes.
- 0.88 (2026-10): Sifting provider.
- Trading calendars added over time: Toronto, Santiago, ASX, Tel Aviv, Brazil, Borsa İstanbul (Hijri).

### Berichte / Vermögensaufstellung (Statement of Assets)
- 0.54 (2021-07): Time Machine "last trading day". Annualized performance shown in many places.
- 0.56 (2021-11): totals shown at the top and bottom of the statement of assets.
- 0.58 (2022-05): rename columns via right-click on the header; column for distance to the SMA.
- 0.59.1 (2022-08): distance-to-ATH column.
- 0.59.2 (2022-10): expand/collapse all.
- 0.71 (2024-09): TTWROR and IRR shown for categories and the total in the statement of assets.
- 0.72 (2024-11): account balance history when an account is selected.
- 0.73 (2024-12): price-range indicator column; purchase value with and without fees/taxes.
- 0.77.2 (2025-06): price column in the reporting currency.
- 0.80 (2025-09): holdings pie chart for any date.
- 0.81 (2025-12): flat view without taxonomy grouping.
- 0.82/0.87 (2026-03 to 08): collapsible categories, with state remembered per file.
- 0.86 (2026-07): type a date directly into the Time Machine; P/L column on the moving-average basis.
- 0.89 (2026-10): deposit-account attributes as columns; "Open in new window".

### Charts (asset, performance, security price)
- 0.54.3 (2021-08): hide a chart series temporarily with a right-click; the chosen period persists.
- 0.55 (2021-09): limits drawn in price charts.
- 0.56.6 (2022-03): distinct marker symbols.
- 0.59.1 (2022-08): "Fees" and "Fees (accumulated)" series.
- 0.63 (2023-06): second percentage axis on the price chart.
- 0.64.2 (2023-07): MACD indicator and measurement tool.
- 0.65 (2023-08): crosshair.
- 0.65.6 (2023-11): holdings (share count) series in the price chart.
- 0.67 (2023-12): "Taxes" series.
- 0.68 (2024-03): stacked area chart of taxonomy categories, which users had requested (t/10954).
- 0.69 (2024-06): holdings and balance charts in the Securities Accounts view.
- 0.70.4 (2024-08): "accumulated movements" series (in/outflows).
- 0.71 (2024-09): double-click a legend entry to toggle a series; hidden series are remembered.
- 0.73 (2024-12): derived series (e.g. invested capital) for any classification.
- 0.77 (2025-06): compare several securities in one price chart.
- 0.79 (2025-08): daily performance bars coloured green or red.
- 0.81.1 (2026-01): unit risk line in the returns/volatility chart.
- 0.87 (2026-08): line width setting.

### Dashboard / widgets
- 0.52 (2021-04): monthly investments widget.
- 0.53.3/0.54.x (2021): adjustable chart heights.
- 0.54.3 (2021-08): widget for performance-neutral movements.
- 0.56 (2021-11): widgets for "limit reached" and "date reached".
- 0.59 (2022-07): trading activity widget with grouping by year; notes widget.
- 0.59.1 (2022-08): distance-to-ATH widget; experimental browser/website widget; current-price widget; Y-axis toggle.
- 0.59.4 (2022-11): "Ratio" widget comparing two assets or classifications.
- 0.60 (2022-12): pie charts of holdings or classifications on the dashboard; "p.a." display option.
- 0.60.1 (2022-12): click a dashboard chart to jump to its view.
- 0.62 (2023-04): performance tooltip lists the top and bottom 5 positions.
- 0.63 (2023-06): earnings widgets per month, quarter or year; current bookings list; dashboard templates.
- 0.65.5 (2023-11): trading activity widget filtered by transaction type.
- 0.67.2 (2024-01): monthly heatmaps of taxes and fees.
- 0.68.4 (2024-04): change the data series for a whole column at once.
- 0.69 (2024-06): Sharpe ratio widget (requested in t/523); benchmark in the IRR widget; earnings widget can expand or collapse its months.
- 0.70 (2024-08): drawdown chart widget; derived-series chart widget (sum, taxes, fees, invested capital, delta).
- 0.74 (2025-01): security events widget.
- 0.76 (2025-05): rebalancing status widgets (bar or pie).
- 0.77 (2025-06): current drawdown and portfolio ATH widgets (requested in t/"All Time High des ganzen Portfolios").
- 0.78 (2025-08): Trades widget can use the moving average.
- 0.80 (2025-09): monthly savings widget.
- 0.81.5 (2026-02): upcoming dividend events widget (ex-date and pay date).
- 0.83 (2026-04): Top Contributors widgets; FIRE calculator widget.
- 0.84 (2026-06): collapsible section widget.
- 0.85 (2026-07): move dashboards and columns left or right; option to switch off value colouring.
- 0.90 (2026-11): annualized volatility widget.

### Klassifizierungen / taxonomies and rebalancing
- 0.54.1 (2021-07): search inside taxonomies.
- 0.55 (2021-09): new rebalancing view that handles split assignments, with an include/exclude column.
- 0.56.3 (2022-01): more rebalancing columns.
- 0.64.1 (2023-06): create a classification from the menu.
- 0.64.2 (2023-07): ticker column in taxonomies.
- 0.73 (2024-12): sort order of classifications when editing a security.
- 0.78/0.79 (2025-08): taxonomy JSON import/export and bulk classification import, which formalises the community script (t/14672).
- 0.80.1 (2025-09): recursive sort by name, value or type.
- 0.85 (2026-07): pie and donut charts created on demand.
- 0.86 (2026-07): rebalancing with an additional amount to invest or withdraw. This was a long-standing request ("Rebalancing durch Zukauf", cat 13, 6.9k views).
- 0.90 (2026-11): searchable classification picker; renaming or copying a taxonomy renames its root.

### Performance / trades / payments
- 0.51 (2021-03): closed trades can appear under earnings.
- 0.51.2 (2021-03): trade list filters for open/closed and win/loss.
- 0.53 (2021-06): current week and current quarter as reporting periods.
- 0.54 (2021-07): previous week, month, quarter and year as periods.
- 0.55 (2021-09): "Earnings & Expenses" renamed "Payments" (Zahlungen), now including savings. Ctrl-C copies rows.
- 0.56.3 (2022-01): "last trading day" as a period.
- 0.57.x (2022-04): ISIN/WKN columns and entry/exit prices in trades.
- 0.58 (2022-05): security events shown in security performance.
- 0.64 (2023-06): annual overview of earnings with monthly distribution.
- 0.66 (2023-12): the closing transaction of a trade appears in Payments.
- 0.68.4 (2024-04): search field in trades.
- 0.70 (2024-08): filter-based columns in Performance > Securities.
- 0.71 (2024-09): summary row in Performance > Securities.
- 0.75 (2025-04): moving average as an alternative cost basis for realized and unrealized gains.
- 0.77.2 (2025-06): trade metrics excluding taxes and fees, and in the security's currency.
- 0.78 (2025-08): IRR for short trades.
- 0.81 (2025-12): Payments gains average columns; trades grouped by taxonomy; search in security performance.
- 0.86 (2026-07): moving average in Payments; show only the first year in the quarterly matrix.
- 0.87 (2026-08): trades grouped by lot.
- 0.91 (2026-12): IRR treats account transfers as internal.

### UX / platform
- 0.53 (2021-06): Ctrl-L toggles the info pane.
- 0.53.3 (2021-06): font size setting.
- 0.56 (2021-11): Apple M1.
- 0.58.5 (2022-06): discreet mode (Ctrl-G hides absolute amounts), requested in t/14273. 0.91 (2026-12): discreet mode remembered across sessions.
- 0.59.2 (2022-10): always-show-currency setting.
- 0.64.2 (2023-07): Ctrl-N creates a new instrument.
- 0.70.4 (2024-08): Ctrl-F focuses search.
- 0.72 (2024-11): colour-blind-friendly heatmap schemes.
- 0.73 (2024-12): Windows ARM.
- 0.77.2 (2025-06): Alt/Option-double-click copies a cell.
- 0.80.1 (2025-09): Ctrl-E edits an instrument.
- 0.81.1 (2026-01): option to disable editing by double-click.
- 0.82 (2026-03): Asian colour scheme (red up).
- 0.83 (2026-04): "Vivid" colour scheme.
- Translations added: IT, CS, RU, SK, PL, ZH, DA, zh-TW, pt-BR, TR, VI, CA and FI.

---

## 2. Importance signals and proposed weights

Weight scale: **3** = daily driver, a must-have before switching. **2** = commonly used. **1** = niche.

Interest comes from four kinds of evidence:
- topic views and likes;
- repeated requests;
- how-to volume;
- the 2023 survey (more than 15,000 responses). Its main pain points were the price data supply, finding securities, and maintaining provider URLs. PDF import was also discussed. 83% of respondents buy and hold, and about a fifth check their portfolio only monthly.

| Area / feature | Evidence | W | Reason |
|---|---|---|---|
| TTWROR / IRR performance, understanding returns | t/44 "Wie ist meine Rendite?": 195k views, the most viewed topic; many "Rendite falsch?" threads in cat 13 | **3** | the product's core promise |
| Transaction entry (buy/sell/dividend/deposit/delivery, fees, taxes) | Buchungen category: "Kauf vs Einlieferung" 46k, "Gebühren buchen" 23k, "Neueinstieg mit bestehendem Depot" 46k | **3** | everything depends on it |
| PDF import of bank documents | t/38: 107k views; Trade Republic thread 91k views / 455 likes / 863 posts; Comdirect 634 posts; Baader 456; Consorsbank 351; DeGiro 281. The 2026 farewell of the importer maintainer prompted "core feature" replies | **3** | main data-entry path for DACH users |
| Historical/latest price feeds and provider config | t/46 "Quellen für historische Kurse": 263k views, second highest; Kurse category with many topics of 15–38k views; survey top pain point; PP's own feed thread has 109 likes | **3** | valuations are useless without prices |
| Statement of Assets with the Time Machine | central view; many column-related threads | **3** | the home screen of PP |
| Dashboard with widgets | "Dashboards anlegen" 26k; "Absolute Performance widget" request 105 likes; "Beispiele für Auswertungen" 317 likes; dashboards are the paid feature of the mobile app | **3** (core widgets) / **2** (exotic widgets) | how people look at PP daily |
| Dividends / earnings (Payments, monthly/yearly, personal dividend yield) | "Persönliche Dividendenrendite" 26k / 130 likes; run-rate (7.5k) and per-quarter requests; earnings widgets were the first ones ported to mobile | **3** | income investors are a large group |
| Taxonomies / classifications | "Klassifikationen erstellen" 45k; "Automatic import of classifications" (EN) 27k / 180 likes / 410 posts | **3** (basic) / **2** (auto import) | asset allocation is a top use |
| Rebalancing | t/19: 49k views, 109 posts; "Rebalancing durch Zukauf" request implemented in 0.86 | **2** | common among passive investors |
| Corporate actions: split, spin-off, exchange of securities | "Aktiensplit buchen" 33k / 213 posts; spin-off 44k / 310 posts; Umtausch 33k; Depotübertrag 18k | **2** | rare per user but a blocker when missing |
| Asset and performance charts with benchmark, inflation and derived series | benchmark thread 15.7k; IRR-vs-TTWROR chart request 11.8k; showcase thread | **3** | key visual answer to "how am I doing" |
| Security price chart (markers, SMA, MACD, crosshair, compare) | crosshair request 38 likes; multi-security price chart request 14 likes | **2** | used constantly but secondary |
| Trades view / realized gains (FIFO, moving average) | "Veräußerungsgewinne" 8k; "realisierte Kurserfolge" 5k; FIFO 8k; many cost-basis threads | **2** | tax and P/L questions |
| Savings plans | "Wie lege ich einen ETF-Sparplan an" 26k | **2** | very common among German ETF savers |
| CSV import | "Import CSV file" (EN) 27k; IB 17k / 42k | **2** | non-DACH brokers |
| Bonds, accrued interest, options, short sales | bonds 20k; options premiums 16k / 83 likes; short sales 12k | **1–2** | niche but vocal |
| Crypto | crypto as currency request 47 likes; Bitcoin in EUR 29k | **2** | common secondary asset |
| Precious metals, real estate, pension (non-securities assets) | gold/silver prices 54k; rental property 10.5k; state pension 5.5k | **1–2** | holistic-net-worth users |
| Discreet / privacy mode | t/14273, 29 likes; persisted in 0.91 | **2** | cheap and much liked, especially on mobile and web |
| Risk metrics (volatility, drawdown, Sharpe, correlation) | Sharpe 54 likes; correlation 36 likes; drawdown widget request | **1–2** | power users |
| Filters / grouped accounts | "Bestehende Filter erweitern"; "Gruppieren von Konto und Depot" | **2** | needed for multi-person households |
| Tax simulation (Vorabpauschale, tax-rate widget) | Vorabpauschale booking 9k; simulation 4k; "Steuersimulation" 6.5k | **1** | Germany-specific |
| Inflation-adjusted return | "Rendite nach Inflation" 6k / 22 likes; HICP feed threads 41 likes | **1–2** | |
| Multi-device / server access (Docker, NAS, sync) | "PP in Docker" 20k views / 77 posts (cat 10) plus 5k (cat 11); Raspberry Pi 5.5k; Chromebook 3.7k; Dropbox sync on Android 1.2k; Synology NAS issues; "PP wird immer langsamer" 10k / 111 likes | **3** (Folio's raison d'être) | direct demand for a web client |
| Performance at scale (large files) | "PP wird immer langsamer" 111 likes; EN "insanely slow opening" | **2** | a web client must stay fast |
| Bookmarks / external links | used in tips; app supports them | **1** | |
| AI / MCP | t/39852 (2026-10): 2.4k views / 35 likes | **1** (rising) | new |

Implication for Folio: the minimum set for users to switch is weight-3 areas (performance metrics, transactions, PDF/CSV import, prices, Statement of Assets, core dashboard, earnings/payments, taxonomies, charts with benchmark, and the multi-device angle).

---

## 3. Hidden gems: features that are hard to discover

- **Time Machine** in the Statement of Assets shows holdings on any past date. Since 0.86 you can type the date; "last trading day" is a preset.
- **Delta and Invested capital series** in the asset chart, shown as filled areas, give a "gain over time" view. Derived series also exist per classification and filter (0.73): invested capital, accumulated movements, fees, taxes, and accumulated earnings.
- **Benchmarking against custom indices or inflation**: create an index or HICP (Eurostat feed) as a security and add it as a benchmark series.
- **Right-click a chart legend** to change colours and fill areas. Double-click a legend entry to toggle a series.
- **Performance-calculation widget tooltip** lists the top and bottom 5 contributors (0.62). There are separate Top Contributors widgets (0.83).
- **Performance-neutral movements** widget, the **Ratio widget** (asset A vs B or classification ratios), and the **Notes**, **Heading**, **Description**, **Website/browser**, **Exchange rate**, **Current date** and **Vertical spacer** widgets.
- **Limit attribute type** (0.56) with colours and distance columns, plus "Limit reached" and "Date reached" widgets. This acts as a watchlist and alert system.
- **Discreet mode** (Ctrl-G / Cmd-G).
- **Keyboard shortcuts**: Ctrl-N new instrument, Ctrl-D duplicate transaction, Ctrl-E edit instrument, Ctrl-F search, Ctrl-L toggle the info pane, Ctrl-C copy rows, Alt-double-click copy a cell. Number fields accept arithmetic, including subtraction.
- **Monthly-returns heatmap** plus heatmaps of taxes and fees, with colour-blind schemes.
- **Measurement tool and crosshair** in charts. Holdings series in the price chart. A second percentage axis.
- **Balance discrepancy finder** (0.69) for reconciling against a bank statement.
- **Generate removal transactions for a dividend** (0.80), used for dividend payouts.
- **Ex-date backfill** (0.83) and the upcoming-dividends widget, powered by DivvyDiary ex-date and pay-date data.
- **Rebalancing with an additional cash amount** (0.86).
- **Trades grouped by lot** (0.87) or by taxonomy (0.81). Moving-average cost basis (0.75).
- **Rename column headers** (0.58) and rename dashboard widgets.
- **Bookmarks** open external sites (aktien.guide, aktienfinder, etc.) for up to 10 securities at once.
- **Alternative XML format with ids** (0.70), useful for external tools; the community has ppxml2db (EN t/28839). There is also the **MCP endpoint** (0.89).
- **Ownership percentage** for joint accounts (0.85).
- **FIRE widget** (0.83).

---

## 4. PP's own mobile app

- **Release:** "Portfolio Performance App" launched on iOS and Android on 2024-02-20 (forum t/27333, 16.5k views / 97 likes; EN t/27334). It is written in Flutter by the PP author (Andreas Buchen), about 41k lines of code, and is a separate codebase from the Java desktop app.
- **Read-only companion.** "No changes can be made (yet)." No release up to 1.7.0 (2025-01) adds transaction entry or editing. The app-changelog topic (t/28320) lists no releases after 1.7.0.
- **Data:** you save the portfolio file from the desktop (binary or AES-encrypted format) and open it through cloud storage: iCloud and Files at first; native OneDrive, Dropbox, Google Drive and WebDAV since 1.2.0 (2024-05). All calculations run on the device. Biometric file lock. Not available in some markets (e.g. France) because of encryption export rules.
- **Covers:**
  - Statement of Assets with today's and total performance;
  - performance;
  - charts, including asset charts with derived series since 1.7;
  - earnings (dividends and interest);
  - classifications with rebalancing data;
  - price updates (EODHD historical; Yahoo/JSON/HTML latest quotes since 1.4);
  - watchlist with sparklines;
  - SMA on price charts;
  - bookmarks;
  - a yearly review ("Year in review 2024");
  - colour schemes.
- **Mobile dashboard (subscription):** most desktop widgets were ported, including all earnings widgets, TTWROR/IRR, the performance calc and chart, monthly and yearly heatmaps, trade counts, taxes, fees, monthly investments and most Statement of Assets widgets. Added in 1.5–1.7: ATH distance, max drawdown and duration, yearly-performance comparison, ratio and derived-series widgets. Missing at first: limit/date widgets, tax-rate and fee-rate widgets, volatility and semivolatility, holding period and turnover (t/27412).
- **Business model:** free, with dashboards and ad-hoc charts behind a subscription ("less than a coffee per month"). Contributors get a year free.
- **What users asked for first** (a good signal for a web client's must-haves):
  - faster and automatic background price refresh;
  - sorting holdings by value or daily performance;
  - showing today's performance (t/27956, 17 likes);
  - all bottom-navigation entries on phones;
  - Family Sharing;
  - OneDrive and iCloud folder access;
  - support for the encrypted file format.
  - Editing transactions on mobile was implied but never delivered.
- **Community web/server workarounds** (t/10062 "PP in Docker", about 25k views combined): users run the desktop SWT app in a noVNC/jlesage-style container (images by Loader23, sunsided, totti4ever, lenusch) on a NAS, Synology or EC2 to reach PP from a tablet or browser. Reported pain points:
  - no authentication;
  - plain HTTP;
  - a passwordless VNC;
  - UID/GID permission problems on NAS;
  - no browser for bookmarks.
  - Related demand: "PP auf Chromebook", "PP auf Raspberry Pi", "Sync mit Dropbox (Android)".
  - Takeaway for Folio: real multi-device access with authentication and in-browser editing is exactly the gap that neither PP desktop nor the read-only app fills.
- **Project context:** on 2026-06-06 the main PDF-importer maintainer ("Nirus", who built more than 122 importers with more than 4,300 tests) left the project (t/39393). Users fear importer regressions. This makes a strong import story a differentiator.
