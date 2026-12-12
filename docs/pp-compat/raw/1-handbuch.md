# PP feature inventory: source 1, the official manual (portfolio-help)

Source: `/home/user/research/help/docs` (mkdocs; nav in `help/config/{de,en}/mkdocs.yml`). All paths below are relative to `help/docs`.

## 1. How the manual is structured

The manual follows the Diataxis framework and has four top-level chapters (DE / EN):

| DE (nav) | EN (nav) | Content |
|---|---|---|
| Erste Schritte | Getting Started | Installation, new portfolio wizard, adding securities, first transactions (Einzahlung, Kauf, Verkauf, Einlieferung, Dividende, Anleihen), evaluating the portfolio. EN also has *classify-assets*, *rebalancing*, *updating-portfolio* (no DE counterpart). |
| Grundlagen | Basic Concepts | Terminology, system overview, Berichtszeitraum, Einstandspreis, IRR/TTWROR, historical prices. EN also has *cost-methodology* (FIFO vs moving average) and *purchase-value*. |
| Referenzhandbuch | Reference Manual | Mirrors the menu bar: **File** (New, Save, Import [PDF, CSV, IB Flex], Export, Currency), **View** (Options, Securities, Accounts, Reports > Statement of Assets / Performance, Taxonomies, General Data), **Transaction** (15 types), **Online** (quote updates), **Help** (Preferences, updates, about, error log, welcome). |
| How-to | How-to | Corporate actions (split, spin-off, merger, choice dividend, insolvency), quote sources (Yahoo, Alpha Vantage, EODHD, JSON, HTML table, CSV, Morningstar, gold, Indian MF, built-in), currencies, copying securities between files, benchmarking, fees paid in shares, shortcuts, requesting a PDF importer. |

**Important for the consolidator:**
- **The German reference manual is almost all stubs.** Nearly every page under `de/referenzhandbuch/` is 20 to 60 bytes, holding only a title. The exceptions are `datei/neu.md`, `menue.md` and `ansichten/stammdaten/waehrungen.md`. The **EN reference** (`en/reference/**`) is the real source. EN also has pages that have no DE counterpart: Taxonomies (3 pages), Grouped Accounts, Price Update Status, Dashboard, CSV/PDF/IBFlex import, Preferences, Trouble-shooting and Welcome.
- **The German how-to pages are mostly image-only stubs.** Text is only in `buchungen_erfassen`, `konten_anlegen`, `kursdaten_laden` and `waehrungen`. These pages hold some details that are only in DE: dynamic quote URL macros (`{DATE}`, `{PAGE}`, `{ISIN}`…), custom exchange rates (Yahoo `EURVND=X`), the exchange-rate weighting rules in the currency converter, and the guide to account types (Tagesgeld, Festgeld).
- **Menu items with no manual page:** `Return / Volatility` chart, `Tools > Sanity Check` / `Fix: Restore`, `Import > XML Documents (experimental)`, `Import > Templates`, `Debug: Reset GUI` (covered in trouble-shooting), `Multiple charts` (empty heading in statement/index.md).

## 2. Feature table

Abbreviations used: SoA = Statement of Assets (Vermögensaufstellung); IP = information pane (the lower detail pane); ⚙ = column/settings gear.

| Bereich (proposed) | Feature | Description | What the user does / gets | Manual page(s) |
|---|---|---|---|---|
| Datei & Speichern | Neue Portfoliodatei (Assistent) | Wizard: base currency, ≥1 depot + reference account (mandatory), extra accounts, securities from index lists, taxonomies | File > New > File | en/reference/file/new.md; en/getting-started/create-portfolio.md; de/erste-schritte/intro-neue-portfoliodatei-anlegen.md |
| Datei & Speichern | Datei öffnen / zuletzt geöffnet | Open .xml/.portfolio files; recent-files list with "Clear list" | File > Open, Open Recent | en/reference/index.md; en/reference/help/welcome.md |
| Datei & Speichern | Mehrere Portfolios gleichzeitig | Several files open as tabs, dirty marker (*), side-by-side arrangement | Portfolio tab bar; drag a tab to split | en/how-to/user-interface.md; en/how-to/copy-securities.md |
| Datei & Speichern | Speichern / Speichern unter / Alle speichern | Save the active file, save in a chosen format/name, save all open files; prompt on close if modified | File > Save / Save as / Save All | en/reference/file/save.md |
| Datei & Speichern | Dateiformat XML | Human-readable XML storage of the whole portfolio | Save as > XML | en/reference/file/save.md |
| Datei & Speichern | Dateiformat Binär | Compact protobuf-based .portfolio format, faster load | Save as > Binary | en/reference/file/save.md |
| Datei & Speichern | Verschlüsselte Datei (AES-256) | Password-protected file (min. 6 characters) | Save as > Password protected | en/reference/file/save.md |
| Datei & Speichern | Automatisches Backup | Backup copy before overwrite (next to file / chosen dir / subfolder), plus a backup-after-open | Preferences > General > Backups | en/reference/help/preferences.md |
| Datei & Speichern | Autosave | Autosave copy every X minutes | Preferences > Backups | en/reference/help/preferences.md |
| Datei & Speichern | GUI-Settings-Datei | View/column settings stored in a .settings file, either next to the portfolio or in the workspace | Preferences > General | en/reference/help/preferences.md |
| Datei & Speichern | Datei schließen / Beenden | Close file, quit with a save prompt | File > Close, Quit | en/reference/index.md |
| Datei & Speichern | Datei-Werkzeuge (Sanity Check, Fix/Restore) | Consistency check and repair tools (menu only, undocumented) | File > Tools | en/reference/index.md (menu tree only) |
| Datei & Speichern | Demo-Portfolio (Kommer) | Open the built-in sample portfolio | Welcome page | en/reference/help/welcome.md; de/how-to/reconstruct-sample-portfolio.md (stub) |
| Datei & Speichern | XML manuell bearbeiten | Hand-editing of the XML (DE how-to stub only) | external editor | de/how-to/xml bearbeiten.md (stub); en/reference/file/save.md |
| Wertpapiere (Stammdaten) | Wertpapier anlegen per Suche | Search online instruments by name/ISIN/ticker, filter (EUR/USD/Share/Crypto/Commodity/Provider), choose exchange, preview 3 months of prices, apply | File > New > Security; green + in sidebar / All Securities | en/reference/file/new.md; en/getting-started/adding-securities.md |
| Wertpapiere (Stammdaten) | Wertpapier manuell anlegen | Empty security; only the name is required | New > Security > empty instrument | en/reference/file/new.md |
| Wertpapiere (Stammdaten) | Stammdaten bearbeiten | Name, currency (locked once transactions exist), ISIN, WKN, symbol, calendar, note | Edit security > Master Data | en/reference/file/new.md |
| Wertpapiere (Stammdaten) | Aktiv/Inaktiv-Status | Inactive securities are hidden in buy/sell dialogs and skipped by auto price updates | Master data "inactive" checkbox | en/reference/file/new.md; en/reference/online.md |
| Wertpapiere (Stammdaten) | Handelskalender pro Wertpapier | Exchange calendar per security; affects trading days, gaps, savings-plan execution | Master data > Calendar | en/reference/file/new.md; en/reference/help/preferences.md |
| Wertpapiere (Stammdaten) | Benutzerdefinierte Attribute (Wertpapier) | Custom fields (text, yes/no, number, %, date, limit price, logo, TER…) shown as columns | View > General Data > Settings > Attributes: Securities; Edit security > Additional Attributes | en/reference/view/general-data/settings.md; en/reference/file/new.md |
| Wertpapiere (Stammdaten) | Limitkurs (Limit price) | Attribute type "limit price" (e.g. `> 17`); shown as a filter, a chart line and a dashboard widget | Attribute + column/filter | en/reference/view/securities/all-securities.md; en/reference/view/reports/performance/dashboard.md |
| Wertpapiere (Stammdaten) | Logo | Logo attribute for securities | Additional attributes | en/reference/file/new.md |
| Wertpapiere (Stammdaten) | Kryptowährung anlegen | Pick a coin from the CoinGecko list; created as a security | File > New > Cryptocurrency | en/reference/file/new.md |
| Wertpapiere (Stammdaten) | Verbraucherpreisindex (HICP) anlegen | Create a per-country Eurostat HICP series, usable as an inflation benchmark | File > New > Consumer Price Index | en/reference/file/new.md |
| Wertpapiere (Stammdaten) | Index / Wertpapier ohne Währung | A security without a currency is treated as an index (benchmark only) | Master data | de/how-to/waehrungen.md |
| Wertpapiere (Stammdaten) | Liste "Alle Wertpapiere" | Table of all instruments with sorting, column config, search, CSV export | View > Securities > All Securities | en/reference/view/securities/all-securities.md |
| Wertpapiere (Stammdaten) | Wertpapierfilter | Filter: active/inactive, securities only, exchange rates only, shares held ≠0 / =0, limit price exceeded | All Securities filter icon | en/reference/view/securities/all-securities.md |
| Wertpapiere (Stammdaten) | Spalten Kurs-Kennzahlen | Δ vs previous day (amount/%), price change over a period, distance to SMA, distance from ATH, price range | ⚙ columns in All Securities / SoA | en/concepts/portfolio-performance-terminology.md; en/reference/view/reports/statement/index.md |
| Wertpapiere (Stammdaten) | Datenqualität der Kurse | Columns: actual/expected/missing number of prices, first/last price date, completeness | ⚙ > Data Quality | en/concepts/portfolio-performance-terminology.md |
| Wertpapiere (Stammdaten) | Wertpapier-Kontextmenü | Right-click on a security: buy/sell/dividend/delivery/transfer, new plan, split, event, edit, browser bookmarks, quotes submenu | Right-click on a security | en/reference/view/securities/context-menu.md |
| Wertpapiere (Stammdaten) | Ereignisse (Events) | Dated notes on a security (manual note, auto split event, dividend announcement); edit/delete; shown on the chart | Context menu > Event; IP > Events tab | en/reference/view/securities/context-menu.md |
| Wertpapiere (Stammdaten) | Dividendenankündigungen (DivvyDiary) | Upcoming dividends (ex-date, pay date) loaded via a DivvyDiary API key, by ISIN | Preferences > API keys; IP Events; dashboard widget | en/reference/view/reports/performance/dashboard.md; en/reference/view/securities/context-menu.md |
| Wertpapiere (Stammdaten) | Im Browser öffnen (Lesezeichen) | URL templates with placeholders (ISIN, WKN, name…) to open financial websites; manage, reorder, separators | View > General Data > Settings > Bookmarks; context menu > Open in browser | en/reference/view/general-data/settings.md |
| Wertpapiere (Stammdaten) | Wertpapier löschen | Delete a security (only possible without transactions, implied) | Context menu | en/reference/view/securities/context-menu.md (figure only) |
| Wertpapiere (Stammdaten) | Wertpapiere zwischen Dateien kopieren | Drag and drop a security (master data and prices, no transactions) into another open portfolio; or copy/paste rows as TSV | Side-by-side portfolios | en/how-to/copy-securities.md |
| Kurse & Kursquellen | Historische Kurse: Kursquelle konfigurieren | Per-security quote-feed provider (+ exchange, URL, API key) on the Historical Quotes tab | Edit security > Historical Quotes | en/reference/file/new.md; en/how-to/downloading-historical-prices/index.md |
| Kurse & Kursquellen | Aktueller Kurs: separate Quelle | Separate feed for the latest/real-time quote (latest, day high/low, volume) | Edit security > Latest Quote | en/reference/file/new.md |
| Kurse & Kursquellen | Kursquelle PP (built-in) | Built-in PP provider: login with a PP ID, 20+ EU exchanges + US, delayed quotes for subscribers | Preferences login; feed = Portfolio Performance | en/how-to/downloading-historical-prices/portfolioperformance.md |
| Kurse & Kursquellen | Kursquelle Yahoo Finance | Ticker-based Yahoo download | Feed = Yahoo Finance | en/how-to/downloading-historical-prices/yahoo-finance.md; de/how-to/kursdaten_laden.md |
| Kurse & Kursquellen | Kursquellen mit API-Key | Alpha Vantage, EODHD, Finnhub, Leeway, Twelve Data, Quandl, CoinGecko; keys stored globally | Preferences > API Keys | en/how-to/downloading-historical-prices/alpha-vantage.md, eodhd.md; en/reference/help/preferences.md |
| Kurse & Kursquellen | Spezialquellen (Eurostat, ECB, AMFI, MFAPI) | Statistical/regional feeds: HICP, Indian mutual funds | Feed selection | en/how-to/downloading-historical-prices/indian.md; en/reference/file/new.md |
| Kurse & Kursquellen | JSON-Kursquelle | Generic JSON API: URL + JSONPath for date/close/high/low/volume, date format, time zone, factor | Feed = JSON | en/how-to/downloading-historical-prices/json.md; de/how-to/kursdaten_laden.md |
| Kurse & Kursquellen | HTML-Tabelle auf Webseite | Scrape a price table from a URL (e.g. ariva.de) | Feed = Table on website | en/how-to/downloading-historical-prices/table-website.md |
| Kurse & Kursquellen | Dynamische Kurs-URLs (Makros) | URL macros {DATE:fmt}, {PAGE}, {ISIN}, {WKN}, {TICKER}, {CURRENCY}, {TODAY} for paged/iterated requests | Feed URL | de/how-to/kursdaten_laden.md |
| Kurse & Kursquellen | Morningstar / Gold / Fonds-Rezepte | How-to recipes for funds, gold (LBMA, ariva…), bonds, very old prices | How-to | en/how-to/downloading-historical-prices/morningstar.md; en/how-to/gold-prices.md; …/index.md |
| Kurse & Kursquellen | Kurse aktualisieren (alle) | Background download of all feeds; restores deleted downloaded prices, keeps manual edits | Online > Update Quotes (Ctrl+U,K) | en/reference/online.md |
| Kurse & Kursquellen | Kurse aktualisieren (Teilmengen) | Only active / only held / selected securities / a watchlist | Online menu variants | en/reference/online.md |
| Kurse & Kursquellen | Automatische Kursaktualisierung | On file open; periodic (latest every 30 min, history every 6 h); update mode (active, held, watchlist) | Preferences > Update Quotes | en/reference/help/preferences.md |
| Kurse & Kursquellen | Kursaktualisierungs-Status | Report per security: latest price/date, status (updated/no change/skipped), feed, errors; in progress / completed / error views | View > General Data > Price Update Status | en/reference/view/general-data/price-update-status.md |
| Kurse & Kursquellen | Migration von Portfolio Report | Switch securities from the old Portfolio Report source to the built-in provider | Price Update Status > Migrate button | en/reference/view/general-data/price-update-status.md |
| Kurse & Kursquellen | Kurstabelle bearbeiten | Table of date/quote per security; edit inline, add, delete, delete all | IP > Historical Quotes | en/reference/view/securities/all-securities.md |
| Kurse & Kursquellen | Kurse aus CSV importieren | Import date+quote CSV into a security (append, no overwrite) | Quotes context > Import CSV; File > Import > CSV (Historical Quotes) | en/reference/file/import/csv-import.md; en/how-to/downloading-historical-prices/csv-file.md |
| Kurse & Kursquellen | HTML-Tabelle einfügen | Paste page source / a table to import prices manually | Quotes context > Import HTML table | en/reference/view/securities/all-securities.md |
| Kurse & Kursquellen | Kurse aus Buchungen erzeugen | Create historical prices from transaction prices | Quotes context menu | en/reference/view/securities/all-securities.md |
| Kurse & Kursquellen | Kurse runden / letzten Kurs löschen | Round history to X decimals; delete latest price | Quotes context menu | en/reference/view/securities/all-securities.md |
| Kurse & Kursquellen | Debug: Serverantwort anzeigen | Show the raw HTTP response of the feed | Quotes context menu | en/reference/view/securities/all-securities.md |
| Kurse & Kursquellen | GBX/GBP-Handling | Pence-priced securities via CSV (factor) | How-to | en/how-to/import-gbx.md |
| Kurse & Kursquellen | Close-Kurs-Logik | Close used; latest quote merged into close; crypto close at local midnight | concept | en/concepts/historical-prices.md |
| Konten & Depots | Verrechnungskonten verwalten | Create/rename/change currency of deposit (cash) accounts; negative balance allowed | View > Accounts > Deposit Accounts (+ icon) | en/reference/view/accounts/deposit-account.md |
| Konten & Depots | Depots verwalten | Create securities accounts with a reference account; show depot volume and reference balance | View > Accounts > Securities Accounts | en/reference/view/accounts/security-account.md |
| Konten & Depots | Referenzkonto ändern | Change the default cash account of a depot | Securities Accounts table, double-click | en/reference/view/accounts/index.md |
| Konten & Depots | Konto deaktivieren / löschen | Deactivate (greyed, hidden in dialogs, filterable); delete only when there are no transactions | Context menu | en/reference/view/accounts/deposit-account.md |
| Konten & Depots | Kontoumsätze + Saldenverlauf | IP: transactions with running balance; account-balance chart | Deposit account IP tabs | en/reference/view/accounts/deposit-account.md |
| Konten & Depots | Depot-Detailansicht | IP tabs: SoA of the depot, transactions, chart (market value vs invested capital, delta, cumulative fees/taxes), holdings pie | Securities Accounts IP | en/reference/view/accounts/security-account.md |
| Konten & Depots | Saldenabweichung analysieren | Enter expected monthly balances; PP points to likely wrong transactions | Context > Troubleshoot Balance Discrepancy | en/reference/view/accounts/deposit-account.md |
| Konten & Depots | Attribute für Konten/Depots/Pläne | Custom attributes for deposit accounts, depots, investment plans (e.g. interest rate, maturity) | Settings > Attributes: … | en/reference/view/general-data/settings.md; de/how-to/konten_anlegen.md |
| Konten & Depots | Kontoarten abbilden (Tagesgeld, Festgeld, P2P) | Recipe for modelling account types with attributes | How-to | de/how-to/konten_anlegen.md |
| Konten & Depots | Kontengruppen (Grouped Accounts) | Named account combinations (filters) managed in a dedicated view; reorder; IP shows SoA/chart/holdings | View > Accounts > Grouped Accounts | en/reference/view/accounts/grouped-accounts.md |
| Buchungen | Kauf / Verkauf | Buy/sell with shares, quote, gross, fees, taxes, net; auto-fill price from history; time; note; Save & New | Transaction > Buy/Sell | en/reference/transaction/buy-sell.md; en/getting-started/manage-portfolio/buy.md, sell.md |
| Buchungen | Fremdwährungsbuchung | Security currency ≠ account currency: ECB rate prefilled, editable/invertible; fees/taxes in either currency | Buy/Sell/Dividend dialogs | en/reference/transaction/buy-sell.md; en/reference/transaction/dividend.md |
| Buchungen | Einlieferung / Auslieferung | Add/remove shares without cash (inheritance, gifts, reconstruction); any currency | Transaction > Delivery (Inbound/Outbound) | en/reference/transaction/delivery.md; en/getting-started/manage-portfolio/delivery.md |
| Buchungen | Depotwechsel (Umbuchung Wertpapier) | Move shares between depots (paired outbound/inbound transfer, quote required) | Transaction > Security transfer | en/reference/transaction/transfer.md |
| Buchungen | Umbuchung zwischen Konten | Cash transfer between accounts, incl. FX with an ECB rate | Transaction > Transfer between accounts | en/reference/transaction/transfer.md |
| Buchungen | Einlage / Entnahme | Deposit/withdrawal on a cash account | Transaction > Deposit/Withdrawal | en/reference/transaction/deposit-withdrawal.md |
| Buchungen | Dividende erfassen | Dividend per share or gross, shares auto-filled from holdings, ex-date (informational), FX, fees/taxes | Transaction > Dividend | en/reference/transaction/dividend.md |
| Buchungen | Zinsen / Zinsbelastung | Interest income/charge on a cash account, with tax | Transaction > Interest / Interest Charge | en/reference/transaction/interest.md |
| Buchungen | Gebühren / Steuern (+ Erstattungen) | Standalone fee, fee refund, tax, tax refund (optionally tied to a security) | Transaction > Fees/Taxes… | en/reference/transaction/fees-taxes.md |
| Buchungen | Alle Buchungen (Journal) | Table of all transactions with configurable columns | View > Accounts > All transactions | en/reference/view/accounts/all-transactions.md |
| Buchungen | Buchungssuche + Typ/Kontofilter | Full-text search over all columns; filter by transaction type and account; custom filters | All Transactions search & filter | en/reference/view/accounts/all-transactions.md |
| Buchungen | Buchung bearbeiten / duplizieren / löschen | Edit (Ctrl+E), duplicate (Ctrl+D), delete; change buy↔sell↔delivery type inline | tables, context menu | en/how-to/shortcuts.md; en/reference/transaction/index.md |
| Buchungen | Buchungs-Notiz & Quelle | Note per transaction; source column (e.g. imported file) | All Transactions columns | en/reference/view/accounts/all-transactions.md |
| Buchungen | Anleihen erfassen | Bond as security priced in %, accrued interest options, coupon as dividend | How-to/getting started | en/getting-started/manage-portfolio/bonds.md |
| Buchungen | Gebühren in Stücken | Management fees paid by selling fractional shares (outbound delivery with fee) | How-to | en/how-to/fees-on-shares.md |
| Buchungen | Startbestand / Stichtagsbestand | Strategy: full history vs. holdings as of a key date (delivery) | Getting started | en/getting-started/create-portfolio.md; de/erste-schritte/intro-bestaende-erstmalig-aufbauen.md |
| Buchungen | Aktiensplit (Assistent) | 3-step wizard: ratio, convert transactions, convert historical quotes; creates an event | Context > Stock split | en/reference/view/securities/context-menu.md; en/how-to/recording-stock-split.md |
| Buchungen | Spin-off erfassen | Workflow: rename, dividend + buy of the new security | How-to | en/how-to/recording-spin-off.md |
| Buchungen | Fusion erfassen | Sell the old shares, buy the new ones | How-to | en/how-to/recording-merger.md |
| Buchungen | Wahldividende erfassen | Stock vs. cash dividend recording | How-to | en/how-to/handling-choice-dividend.md |
| Buchungen | Insolvenz / Abschreibung | Disable the feed, delete prices, set a near-zero quote | How-to | en/how-to/insolvency.md |
| Import & Export | PDF-Import (Bankbelege) | Import transactions from 90+ bank/broker PDFs, several files at once; preview, set accounts, exclude rows | File > Import > PDF (Ctrl+I,P) | en/reference/file/import/pdf-import.md |
| Import & Export | Neue Wertpapiere beim Import | Auto-create securities and search a quote feed (built-in/Yahoo) during import | Import wizard step | en/reference/file/import/pdf-import.md; csv-import.md |
| Import & Export | PDF-zu-Text (Debug) / Importer anfragen | Extract PDF text, anonymise, request a new importer | File > Import > Debug: Create text from PDF | en/how-to/requesting-new-importer.md |
| Import & Export | CSV-Import Assistent | Delimiter, encoding, skip lines, header, column mapping, date/number format | File > Import > CSV (Ctrl+I,C) | en/reference/file/import/csv-import.md |
| Import & Export | CSV-Import: Wertpapiere | Create securities from CSV | type "Securities" | en/reference/file/import/csv-import.md |
| Import & Export | CSV-Import: Kontoumsätze | Deposits, withdrawals, interest, dividends, fees, taxes, transfers | type "Account Transactions" | en/reference/file/import/csv-import.md |
| Import & Export | CSV-Import: Depotumsätze | Buy/sell/delivery/transfer with fees, taxes, FX; oversell check | type "Portfolio Transactions" | en/reference/file/import/csv-import.md |
| Import & Export | CSV-Import: Depotbestand | Create securities + initial buy in one go | type "Securities Account" | en/reference/file/import/csv-import.md |
| Import & Export | CSV-Import: Kurse | Historical quotes for one security | type "Historical Quotes" | en/reference/file/import/csv-import.md |
| Import & Export | CSV-Importvorlagen | Built-in bank templates + user-saved mapping configs (export/import as JSON) | ⚙ in CSV wizard; File > Import > Templates | en/reference/file/import/csv-import.md |
| Import & Export | Interactive Brokers Flex-Query | Import IB Activity Flex XML; account matching via ID/alias; multi-currency rule | File > Import > IB Activity Flex Query | en/reference/file/import/ibflex-import.md |
| Import & Export | XML-Import (experimentell) | Import XML documents (undocumented) | File > Import > XML Documents | en/reference/index.md |
| Import & Export | Klassifizierung importieren (JSON) | Bulk import of taxonomies from JSON | File > Import (taxonomy) | en/reference/file/import/index.md |
| Import & Export | CSV-Export Kontoumsätze | All transactions of one deposit account | File > Export > CSV > Account Transactions | en/reference/file/export.md |
| Import & Export | CSV-Export Depotumsätze | Buy/sell of a depot | File > Export > CSV | en/reference/file/export.md |
| Import & Export | CSV-Export Wertpapiere/Kurse | Master data; all quotes as a matrix; one security's quotes; all buys/sells/dividends; option to convert quotes to base currency | File > Export > CSV | en/reference/file/export.md |
| Import & Export | Export für VINIS-App | Export format for the VINIS app | File > Export > CSV | en/reference/file/export.md |
| Import & Export | Klassifizierung exportieren (JSON) | All taxonomies to JSON | File > Export > Export taxonomy | en/reference/file/export.md |
| Import & Export | XML-Export | Same as save as XML | File > Export > PP XML | en/reference/file/export.md |
| Import & Export | Tabellen-Export (CSV/JSON) | Each table view can be exported (visible rows/columns, or the selection); All Transactions as CSV or JSON | Export icon in views (Ctrl+Shift+S) | en/reference/view/accounts/all-transactions.md; en/how-to/user-interface.md |
| Import & Export | Diagramm als Bild speichern | Save any chart as PNG/JPG | Chart context > Save diagram | en/reference/view/reports/statement/statement-chart.md |
| Import & Export | Kopieren in Zwischenablage | Copy table rows (TSV) | Ctrl+C | en/how-to/copy-securities.md |
| Sparpläne | Sparplan anlegen | Plan types: deposit, withdrawal, interest, security purchase/delivery; name, accounts, amount, fees, start, interval 1-12 months | View > Accounts > Investment Plans > New Plan; context > New Plan | en/reference/view/accounts/investment-plans.md |
| Sparpläne | Buchungen aus Sparplan generieren | Generate due transactions manually or automatically on file open (with notice); holiday shift via calendar; no double run | Context > Generate transactions; Auto-Generate flag | en/reference/view/accounts/investment-plans.md |
| Sparpläne | Sparplan bearbeiten / löschen | Edit all fields (fills missing periods); delete also removes generated transactions | Context menu | en/reference/view/accounts/investment-plans.md |
| Sparpläne | Generierte Buchungen anzeigen | IP lists the plan's generated transactions (editable); last/next execution columns | Investment Plans IP | en/reference/view/accounts/investment-plans.md |
| Watchlists | Watchlist anlegen / verwalten | Manual security lists in the sidebar; rename, delete, move | File > New > Watchlist; sidebar context | en/reference/file/new.md |
| Watchlists | Wertpapiere zur Watchlist | Drag from All Securities; remove via context | Drag & drop | en/reference/file/new.md |
| Watchlists | Watchlist-Ansicht | Shares columns/views with All Securities; own filter state | Sidebar > watchlist | en/reference/file/new.md |
| Klassifizierungen & Rebalancing | Klassifizierung anlegen (Vorlagen) | New taxonomy, empty or from a template (Asset Classes, GICS, GICS Sectors, Industry, Asset Allocation, Regions, Regions MSCI, Type of Security) | File > New > Taxonomy; sidebar + | en/reference/view/taxonomies/index.md; managing-taxonomies.md |
| Klassifizierungen & Rebalancing | Klassifizierungen verwalten | Rename, copy, delete, reorder taxonomies | Sidebar context | en/reference/view/taxonomies/managing-taxonomies.md |
| Klassifizierungen & Rebalancing | Kategorienbaum bearbeiten | Add/rename/delete/drag categories (nested), colours, sort, expand/collapse all | Taxonomy definition view | en/reference/view/taxonomies/managing-taxonomies.md |
| Klassifizierungen & Rebalancing | Zuordnung Wertpapiere/Konten | Assign securities and cash accounts by drag & drop, the context "Assign", or the security edit dialog; split weights up to 100% | Taxonomy view; Edit security > Taxonomies | en/reference/view/taxonomies/managing-taxonomies.md; en/reference/file/new.md |
| Klassifizierungen & Rebalancing | Definitionsansicht mit Werten | Actual value, actual %, % of total per category; extra columns; filter (non-zero, active, account); search; CSV | Taxonomy > Definition | en/reference/view/taxonomies/using-taxonomies.md |
| Klassifizierungen & Rebalancing | Rebalancing | Target allocation per category, weights; delta, rebalance amount and shares; warning when the sum ≠ 100% | Taxonomy > Rebalancing view | en/reference/view/taxonomies/using-taxonomies.md; en/getting-started/rebalancing.md |
| Klassifizierungen & Rebalancing | Erwartete Rendite je Kategorie | "Expected return" column in the taxonomy | ⚙ columns | en/reference/view/taxonomies/using-taxonomies.md |
| Klassifizierungen & Rebalancing | Klassifizierung: Kreis-/Donut-Diagramm | Drill-down pie; donut of % of total (optionally with unclassified) | Taxonomy chart icons | en/reference/view/taxonomies/using-taxonomies.md |
| Klassifizierungen & Rebalancing | Klassifizierung: Treemap | Rectangles by value; colour by taxonomy or TTWROR; colour schemes; headlines; zoom | Taxonomy > Tree map | en/reference/view/taxonomies/using-taxonomies.md |
| Klassifizierungen & Rebalancing | Klassifizierung: Zeitverlauf | Stacked (100%) and stacked-area (absolute) charts over the reporting period | Taxonomy > Stacked charts | en/reference/view/taxonomies/using-taxonomies.md |
| Klassifizierungen & Rebalancing | Klassifizierung als Filter in Diagrammen | Taxonomy categories as data series / dashboard widgets (earnings by taxonomy, target vs actual) | Dashboard widgets | en/reference/view/reports/performance/dashboard.md |
| Vermögensaufstellung | Vermögensaufstellung (Tabelle) | Snapshot of holdings + cash: shares, quote, market value, share %, totals top/bottom | View > Reports > Statement of Assets | en/reference/view/reports/statement/index.md |
| Vermögensaufstellung | Zeitmaschine (Stichtag) | Value holdings as of today / previous trading day / any date | Calendar icon | en/reference/view/reports/statement/index.md |
| Vermögensaufstellung | Gruppierung nach Klassifizierung | SoA grouped by taxonomy categories ("Without classification") | SoA toolbar | en/reference/view/reports/statement/index.md |
| Vermögensaufstellung | Spalten: Einstand FIFO / gleitender Ø | Purchase price/value FIFO and moving average; profit/loss | ⚙ columns | en/reference/view/reports/statement/index.md |
| Vermögensaufstellung | Spalten: Devisen (Forex) | Quote currency, FX rate, market value/purchase price/P&L in the original currency | ⚙ > Forex | en/reference/view/reports/statement/index.md |
| Vermögensaufstellung | Spalten: Kursspanne, ATH, SMA | Price-range bar, distance from ATH, distance to SMA(n) | ⚙ columns | en/reference/view/reports/statement/index.md |
| Vermögensaufstellung | Spalten: Performance & Dividenden in SoA | Add performance/dividend metrics as SoA columns | ⚙ columns | en/reference/view/reports/statement/index.md |
| Vermögensaufstellung | Vermögensdiagramm | Value over time: Total, net deposits, invested capital, delta, dividends/fees/taxes/interest (instance + cumulative), per account/security | View > Reports > SoA > Chart | en/reference/view/reports/statement/statement-chart.md |
| Vermögensaufstellung | Bestandsdiagramm (Holdings) | Doughnut of positions (portfolio or account), tooltip details, time machine | SoA > Holdings | en/reference/view/reports/statement/holdings.md |
| Performance & Rendite | Performance-Kennzahlen | TTWROR cumulative + p.a., IRR, absolute change, delta, last day (TTWROR, abs.) | View > Reports > Performance (dashboard) | en/reference/view/reports/performance/index.md |
| Performance & Rendite | Performance-Berechnung (Herleitung) | Waterfall MVB → capital gains (realized/unrealized, FX part), earnings, fees, taxes, cash currency gains, neutral transfers → MVE; hover details; collapse | Performance > Calculation | en/reference/view/reports/performance/calculation.md |
| Performance & Rendite | Detailtabs Berechnung | Assets at start/end, earnings, earnings by account, taxes, fees tables; CSV per tab | Calculation tabs | en/reference/view/reports/performance/calculation.md |
| Performance & Rendite | Vor Steuern (Pre-tax) | Toggle that treats taxes as neutral transfers | Calculation toolbar | en/reference/view/reports/performance/calculation.md |
| Performance & Rendite | Kostenmethode FIFO vs gleitender Ø | Switch for realized/unrealized gains | Calculation toolbar "Cost methodology" | en/reference/view/reports/performance/calculation.md; en/concepts/cost-methodology.md |
| Performance & Rendite | Performance-Diagramm | Cumulative TTWROR over time for portfolio, accounts, securities, before-tax series; aggregation daily → yearly; periodic bars | Performance > Chart | en/reference/view/reports/performance/performance-chart.md |
| Performance & Rendite | Periodische Renditebalken | Daily/weekly/monthly/quarterly/yearly return bars with pos/neg colours | Chart data series | en/reference/view/reports/performance/performance-chart.md |
| Performance & Rendite | Rendite/Volatilität-Diagramm | Risk/return scatter (menu only; data series reusable) | Performance > Return/Volatility | en/reference/index.md; statement-chart.md |
| Performance & Rendite | Wertpapier-Performance | Per-security table: purchase value/price, market value, Σ dividends, TTWROR, IRR, absolute performance, sums, filters (held/sold, account) | Performance > Securities | en/reference/view/reports/performance/securities.md |
| Performance & Rendite | Wertpapier-Performance Zusatzspalten | TTWROR p.a., capital gains FIFO/MA (abs, %), realized/unrealized + FX parts, fees & taxes | ⚙ columns | en/reference/view/reports/performance/securities.md |
| Performance & Rendite | Performance je Depot/Kontengruppe | All performance views filterable by account/group | Filter icon | en/reference/view/reports/performance/calculation.md |
| Performance & Rendite | Tägliche Werte exportieren | CSV of daily portfolio/security values & returns from the charts | Chart export | en/concepts/performance/time-weighted.md |
| Performance & Rendite | Renditemethodik (Doku) | TTWROR/IRR at portfolio, security, trade level; fee/tax treatment | concept | en/concepts/performance/*.md; en/concepts/system-overview/index.md |
| Risiko-Kennzahlen | Max. Drawdown & Dauer | MDD %, MDD duration, longest recovery; hover dates | Performance dashboard; securities columns | en/reference/view/reports/performance/index.md |
| Risiko-Kennzahlen | Volatilität & Semideviation | Annualized std-dev of daily log returns; downside volatility | Performance dashboard; columns | en/reference/view/reports/performance/index.md |
| Risiko-Kennzahlen | Sharpe Ratio | With a configurable risk-free rate | Dashboard widget | en/reference/view/reports/performance/dashboard.md |
| Risiko-Kennzahlen | Drawdown-Diagramm | Drawdown chart widget | Dashboard | en/reference/view/reports/performance/dashboard.md |
| Risiko-Kennzahlen | Risiko je Wertpapier | MDD, duration, volatility, semideviation per security | Performance > Securities ⚙ | en/reference/view/reports/performance/securities.md |
| Erträge (Dividenden/Zinsen) | Zahlungen-Übersicht | Payments by period: dividends, interest, earnings, taxes & fees, closed trades, Σ, savings; filter, CSV | View > Reports > Performance > Payments | en/reference/view/reports/performance/payments.md |
| Erträge (Dividenden/Zinsen) | Zahlungen Tabellen Monat/Quartal/Jahr | Instrument × period matrix with sums | Payments secondary menu | en/reference/view/reports/performance/payments.md |
| Erträge (Dividenden/Zinsen) | Zahlungen Diagramme | Bar charts by month/quarter/year (year comparison); cumulative monthly line | Payments secondary menu | en/reference/view/reports/performance/payments.md |
| Erträge (Dividenden/Zinsen) | Zahlungskalender (Overview) | Boxed year×month grid with count and amount | Payments > Overview | en/reference/view/reports/performance/payments.md |
| Erträge (Dividenden/Zinsen) | Zahlungen Buchungsliste | Underlying transactions of the selected payment type | Payments > Transactions | en/reference/view/reports/performance/payments.md |
| Erträge (Dividenden/Zinsen) | Dividendenkennzahlen | Div %, Div % MA, Div %/year, number of payments, last payment date, periodicity | Performance > Securities ⚙ | en/reference/view/reports/performance/securities.md |
| Erträge (Dividenden/Zinsen) | Kommende Dividenden | Upcoming ex/pay dates (DivvyDiary) | Dashboard widget | en/reference/view/reports/performance/dashboard.md |
| Erträge (Dividenden/Zinsen) | Erträge nach Konto | Dividend/interest/fees/taxes per account | Calculation > Earnings by Account | en/reference/view/reports/performance/calculation.md |
| Trades & Gewinne | Trades-Liste | Open/closed trades (FIFO), entry/exit value, P/L, gross P/L, holding period, IRR, return | View > Reports > Performance > Trades | en/reference/view/reports/performance/trades.md |
| Trades & Gewinne | Trade-Filter | Open/closed, profitable/loss-making | Trades filter | en/reference/view/reports/performance/trades.md |
| Trades & Gewinne | Trade-Gruppierung | Combine acquisitions vs. each acquisition as a separate trade (global setting) | Trades ⚙ | en/reference/view/reports/performance/trades.md |
| Trades & Gewinne | Trades je Wertpapier | Trades tab in the IP of other views | IP > Trades | en/reference/view/reports/performance/trades.md |
| Trades & Gewinne | Realisierte/unrealisierte Gewinne | FIFO & MA, with currency-gain split | Calculation; Securities columns | en/reference/view/reports/performance/calculation.md; securities.md |
| Trades & Gewinne | Trade-Statistik | Number of trades with profit/loss, trade P/L, average holding period, turnover rate, trading activity chart | Dashboard widgets | en/reference/view/reports/performance/dashboard.md |
| Dashboard | Dashboards anlegen/verwalten | Multiple dashboards (blank / key indicators / earnings templates), rename, duplicate, delete, bring to front; columns | Performance view > New dashboard | en/reference/view/reports/performance/dashboard.md |
| Dashboard | Widget-Verwaltung | Add/move/copy (Ctrl-drag) widgets; per-widget label, data series, reporting period, height | Context menus | en/reference/view/reports/performance/dashboard.md |
| Dashboard | Widgets: Allgemein | Heading, description, date, collapsible section, FX rate, limit exceeded, date reached, events, latest price, distance from ATH, website embed, spacer | New Widget > Common | en/reference/view/reports/performance/dashboard.md |
| Dashboard | Widgets: Vermögen | Total, abs. change, delta, neutral transfers (+ monthly), invested capital, ratio, mini charts, taxonomy pies, target vs actual, ATH | New Widget > SoA | en/reference/view/reports/performance/dashboard.md |
| Dashboard | Widget: FIRE-Rechner | FIRE number, savings, return → time to FIRE | SoA widget | en/reference/view/reports/performance/dashboard.md |
| Dashboard | Widgets: Performance | TTWROR, IRR, mini calculation, top contributors, top performers, mini chart, monthly/yearly heatmap, tax rate, fee rate | New Widget > Performance | en/reference/view/reports/performance/dashboard.md |
| Dashboard | Widgets: Risiko | MDD, current drawdown, MDD duration, volatility, semideviation, Sharpe, drawdown chart | New Widget > Risk | en/reference/view/reports/performance/dashboard.md |
| Dashboard | Widgets: Erträge | Earnings table, monthly earnings, upcoming dividends, earnings per month/quarter/year charts, by taxonomy | New Widget > Earnings | en/reference/view/reports/performance/dashboard.md |
| Dashboard | Widgets: Trades | Trades P/L count, P/L, average holding, turnover, monthly investments/fees/taxes tables | New Widget > Trades | en/reference/view/reports/performance/dashboard.md |
| Dashboard | Monatsrenditen-Heatmap | Month×year return heatmap (also yearly) | Performance widget | en/reference/view/reports/performance/dashboard.md |
| Filter, Zeiträume & Währungen | Berichtszeitraum | Dropdown 1/2/3 years; New (last X years/months, X days, X trading days, from-to, since, year, current/previous week/month/quarter/year/day, YTD); Manage | Top right in report views | en/concepts/reporting-period.md |
| Filter, Zeiträume & Währungen | Kontenfilter (Portfolio/Depot/Gruppe) | Entire portfolio, a single depot (± reference account), custom combinations; manage | Layers icon in views | en/reference/view/accounts/grouped-accounts.md; calculation.md |
| Filter, Zeiträume & Währungen | Basiswährung / Berichtswährung | Change the portfolio base currency (File > Currency); per-view currency switch in SoA | File > Currency; SoA currency button | en/reference/file/currency.md; en/reference/view/reports/statement/index.md |
| Filter, Zeiträume & Währungen | EZB-Wechselkurse | 50+ ECB pairs since 1999, auto-loaded; chart | View > General Data > Currencies | en/reference/view/general-data/currencies.md |
| Filter, Zeiträume & Währungen | Währungsrechner | Convert an amount for a date, shows the conversion path, swap | Currencies > Converter tab | de/referenzhandbuch/ansichten/stammdaten/waehrungen.md; de/how-to/waehrungen.md |
| Filter, Zeiträume & Währungen | Eigene Wechselkurse | Security-based FX rate with its own feed (e.g. Yahoo `EURVND=X`); weighting vs ECB | File > New > Exchange Rate | en/reference/file/new.md; de/how-to/waehrungen.md |
| Filter, Zeiträume & Währungen | Mengen-/Preisnotierung | Direct vs indirect FX quotation | Preferences > Presentation | en/reference/help/preferences.md |
| Filter, Zeiträume & Währungen | Börsenkalender | 14 exchange calendars + None/Default/First of month/TARGET2; holiday list per year | Preferences > Calendar | en/reference/help/preferences.md |
| Benchmarks & Vergleich | Benchmark im Performance-Diagramm | Add any security (incl. index/CPI) as a benchmark series (hypothetical buy-and-hold) | Performance > Chart ⚙ > Benchmark | en/reference/view/reports/performance/performance-chart.md; en/how-to/benchmarking.md |
| Benchmarks & Vergleich | Wertpapier vs. eigener Benchmark | Compare an actual position with its own price performance | Chart series | en/how-to/benchmarking.md |
| Benchmarks & Vergleich | Inflationsvergleich (HICP) | CPI as benchmark | File > New > CPI | en/reference/file/new.md |
| Benchmarks & Vergleich | Datenreihen kopieren zwischen Diagrammen | "Copy from" / "Replace by" series of other charts | Chart ⚙ | en/reference/view/reports/statement/statement-chart.md |
| Ansicht & Personalisierung | Wertpapier-Kursdiagramm | Price chart with ranges 1M…10Y, YTD, holding period, all; crosshair, measure distance | All Securities IP > Chart | en/reference/view/securities/all-securities.md |
| Ansicht & Personalisierung | Chart-Markierungen | Buys/sells, shares step line, dividends, events, high/low, FIFO/MA purchase value line, limits, missing trading days | Chart ⚙ > Marking/Settings | en/reference/view/securities/all-securities.md |
| Ansicht & Personalisierung | Technische Indikatoren | SMA/EMA (5…200), Bollinger Bands, MACD, market trend line, log scale, % axis | Chart ⚙ | en/reference/view/securities/all-securities.md |
| Ansicht & Personalisierung | Diagramm-Interaktion | Zoom/scroll via keys/mouse, original size, legend (colour, line style, area, order, hide/remove) | Charts context/legend | en/reference/view/reports/statement/statement-chart.md |
| Ansicht & Personalisierung | Gespeicherte Diagramm-Ansichten | Multiple named chart views (New/duplicate/rename/delete) | SoA/Performance charts | en/reference/view/reports/statement/statement-chart.md |
| Ansicht & Personalisierung | Tabellenansichten (Views) | Named column layouts per table (Standard + custom; duplicate/rename/delete/reset) | Table toolbar | en/reference/view/securities/all-securities.md; statement/index.md |
| Ansicht & Personalisierung | Spaltenkonfiguration | Show/hide, rename, reorder, resize, sort columns; sum rows top/bottom | ⚙ and header context | en/how-to/user-interface.md |
| Ansicht & Personalisierung | Sidebar & Infobereich ein/aus | Toggle sidebar (Ctrl+K) and info pane (Ctrl+L); divider bars | View > Options | en/reference/view/options.md |
| Ansicht & Personalisierung | Startansicht | Always start with a given view / last view | View > Options | en/reference/view/options.md |
| Ansicht & Personalisierung | Diskreter Modus | Mask money values (***) for privacy | View > Options > Discreet mode | en/reference/view/options.md |
| Ansicht & Personalisierung | Theme & Schriftgröße | Light/dark/system theme, font size 8-20 | Preferences > Presentation > Theme | en/reference/help/preferences.md |
| Ansicht & Personalisierung | Farbschema Gewinn/Verlust | Green/red, blue/orange, Asia (red=gain) | Preferences > Theme | en/reference/help/preferences.md |
| Ansicht & Personalisierung | Zahlenformat & Präzision | Decimals for shares and quotes; currency code always; "p.a." suffix | Preferences > Presentation/Formatting | en/reference/help/preferences.md; en/reference/file/currency.md |
| Ansicht & Personalisierung | Sprache & Gebietsschema | 18+ UI languages; country → locale for date/number formats, week start | Preferences > Language | en/reference/help/preferences.md |
| Ansicht & Personalisierung | Befehlspalette & Shortcuts | Ctrl+G command palette (~40 commands), Ctrl+F search, Ctrl+N new, Ctrl+E edit, Ctrl+D duplicate… | keyboard | en/how-to/shortcuts.md |
| Ansicht & Personalisierung | Willkommensseite | Start page: actions, recent files, demo file, docs links, mobile app link | Help > Welcome | en/reference/help/welcome.md |
| Einstellungen & Sonstiges | Globale vs. Datei-Einstellungen | Preferences (app-wide) vs View > General Data > Settings (per file) | both menus | en/reference/help/preferences.md |
| Einstellungen & Sonstiges | Proxy | Proxy settings for downloads | Preferences > Proxy | en/reference/help/preferences.md |
| Einstellungen & Sonstiges | PP-ID Login / Abo | Account login (refresh token in workspace), premium subscription shared with the mobile app | Preferences | en/how-to/downloading-historical-prices/portfolioperformance.md |
| Einstellungen & Sonstiges | Experimentelle Features | Toggle experimental features | Preferences > Experimental | en/reference/help/preferences.md |
| Einstellungen & Sonstiges | Update-Prüfung | Manual/automatic update check on start, release notes | Help > Check for Updates | en/reference/help/check-updates.md |
| Einstellungen & Sonstiges | Fehlerprotokoll | Show/save the error log; copy entries | Help > Show/Save Error Log | en/reference/help/trouble-shooting.md |
| Einstellungen & Sonstiges | GUI zurücksetzen | Reset window/pane layout | Help > Debug: Reset UI | en/reference/help/trouble-shooting.md |
| Einstellungen & Sonstiges | Über / Installationsdetails | Version, Java, paths, contributors, libs | Help > About | en/reference/help/about.md |
| Einstellungen & Sonstiges | Hilfe-Links | Manual, forum, how-tos, changelog, new & noteworthy, report issue, source code, translation teams | Help menu | en/reference/index.md; en/reference/help/join-translation-teams.md |
| Einstellungen & Sonstiges | Pie-Chart-Bibliothek (SWTChart) | Linux workaround for pie charts | Preferences > General | en/reference/help/preferences.md |
| Einstellungen & Sonstiges | Installation / Plattformen | Win/macOS/Linux (Flatpak), workspace directory | Getting started | en/getting-started/installation.md |

(Row count: 219.)

## 3. Cut decisions I was unsure about (recommendations)

1. **Transaction types: one row or many?** I listed 9 rows (Kauf/Verkauf, Ein-/Auslieferung, Depotwechsel, Kontoumbuchung, Einlage/Entnahme, Dividende, Zinsen, Gebühren/Steuern + Erstattungen, plus FX). *Recommendation:* keep about 8 rows, because Folio may support some types and not others. Merge pairs (buy/sell, fee/fee refund…). Keep FX handling as its own row, since it is a separate capability.
2. **CSV import types (5) vs a single CSV import row.** *Recommendation:* use one row "CSV-Import" plus a sub-note, or 2 rows (transactions vs. securities/prices). Split further only if Folio partially supports it. Keep the templates/saved-mapping row separate.
3. **Dashboard widgets (6 rows + heatmap + FIRE).** *Recommendation:* the matrix needs one "Dashboard (configurable)" row plus maybe 3 to 4 rows for distinctive widget groups (KPI widgets, charts/heatmap, earnings widgets, FIRE). Many widgets duplicate metrics that already sit under Performance/Risk/Trades, so cut them by metric, not by widget.
4. **Chart features (Kursdiagramm, Markierungen, Indikatoren, Interaktion, Gespeicherte Ansichten).** *Recommendation:* merge into about 3 rows: price chart with markers, technical indicators, chart customization/saved views.
5. **Statement-of-assets column groups (FIFO/MA, Forex, Kursspanne/ATH/SMA, perf columns).** *Recommendation:* merge into "Konfigurierbare Kennzahl-Spalten" plus a separate "Einstand FIFO vs gleitender Durchschnitt". Cost methodology is a real capability and appears in Calculation, SoA, Securities and chart.
6. **Quote sources: per provider or grouped.** *Recommendation:* use 4 rows: built-in/Yahoo; API providers (key-based); generic JSON/HTML/URL macros; manual/CSV/paste. Folio likely differs here, so this granularity is useful.
7. **Kontenfilter vs Kontengruppen view.** These are the same underlying object (custom account filters), with a dedicated management view. *Recommendation:* use 1 row.
8. **Corporate actions.** Only the stock split has a real built-in function. Spin-off, merger, choice dividend and insolvency are *workflows using existing transactions*. *Recommendation:* use one row "Aktiensplit (Assistent)" and one row "Kapitalmaßnahmen-Workflows (Spin-off, Fusion, Wahldividende, Insolvenz)". Mark the second as "documented workaround", not a feature.
9. **Events / dividend announcements / upcoming dividends.** These overlap. *Recommendation:* use 2 rows: "Ereignisse am Wertpapier" (manual + split), and "Dividendenankündigungen (DivvyDiary)", the external integration.
10. **Global preferences.** Many small toggles. *Recommendation:* group into "Darstellung" (theme, colours, format, language), "Backup/Autosave", "Kursupdate-Automatik", and "Konnektivität" (proxy, API keys, PP login).
11. **Watchlists:** 3 rows → 1 row is probably enough.
12. **Rows that are probably out of scope for a web app** (consolidator may drop or mark n/a): binary/AES file formats (maps to Folio's own storage/backup), GUI settings file, SWTChart, Reset GUI, error log, update check, installation, side-by-side portfolios, translation team. Still listed for completeness.
13. **Undocumented menu items** (Sanity Check, Fix/Restore, XML import, Return/Volatility chart, CSV templates menu): they exist in the menu tree, but the manual has no page for them. Verify them against the source code or UI inventory from the other researchers.
