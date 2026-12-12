# 2 – PP desktop client (name.abuchen.portfolio.ui): feature inventory

Source: /home/user/research/pp (shallow clone, current master). Paths are relative to `name.abuchen.portfolio.ui/src/name/abuchen/portfolio/ui/` (UI) or `name.abuchen.portfolio/src/name/abuchen/portfolio/` (core). The menu structure comes from `name.abuchen.portfolio.bootstrap/Application.e4xmi` and German labels from `bootstrap/OSGI-INF/l10n/bundle_de.properties`. The sidebar comes from `editor/Navigation.java`. Other UI labels come from `messages_de.properties`.

**What the Logic column means:**
- **Core:** the computation lives in the non-UI bundle. A web client only needs an API and UI on top.
- **Client:** the logic lives only in the UI bundle, so a web client must rebuild it.
- **Mixed:** core supplies the data or model, but meaningful aggregation, calculation or business rules sit in the UI.
- **n/a:** pure UI or presentation.

Rows marked **[Desktop]** are desktop-only or make little sense in a web app.

---

## 1. Navigation and menu tree

### Sidebar (`editor/Navigation.java`, `editor/ClientEditorSidebar.java`)
```
Wertpapiere                      (section "+" menu: Neue Watchliste, Neues Wertpapier..., Neue Kryptowährung..., Neuer Wechselkurs..., Neuer Verbraucherpreisindex...)
  ├ Alle Wertpapiere             SecurityListView
  └ <Watchliste n>               SecurityListView(param=Watchlist); ctx: Kurse aktualisieren, Umbenennen, Löschen, Nach oben/unten
Stammdaten
  ├ Konten                       AccountListView
  ├ Depots                       PortfolioListView
  ├ Gruppierte Konten            GroupedAccountsListView  (client filters)
  ├ Sparpläne                    InvestmentPlanListView
  └ Alle Buchungen               AllTransactionsView
Berichte
  ├ Vermögensaufstellung         StatementOfAssetsView (DEFAULT view)
  │   ├ Diagramm                 StatementOfAssetsHistoryView
  │   └ Bestand                  HoldingsPieChartView
  └ Performance                  DashboardView (dashboards)
      ├ Berechnung               PerformanceView
      ├ Diagramm                 PerformanceChartView
      ├ Rendite / Volatilität    ReturnsVolatilityChartView
      ├ Wertpapiere              SecuritiesPerformanceView
      ├ Zahlungen                PaymentsView
      └ Trades                   TradeDetailsView
Klassifizierungen                (section menu: Neue Klassifizierung, Vorlagen <TaxonomyTemplate.list()>, Klassifizierung importieren, exportieren)
  └ <Taxonomie n>                TaxonomyView(param=Taxonomy); ctx: Umbenennen, Kopieren, Löschen, Nach oben/unten
Allgemeine Daten
  ├ Währungen                    CurrencyView (Tabs: Wechselkurse, Währungsumrechner)
  ├ Einstellungen                SettingsView (Tabs: Bookmarks, Attribute Wertpapiere/Konten/Depots/Sparpläne)
  └ (hidden) Status der Preisaktualisierung  SecurityPriceUpdateView
```
Most list views include an **Information pane** at the bottom (`editor/InformationPane`, `views/panes/*`). Its tabs, depending on the view, are: Diagramm (Kurschart), Historische Kurse, Datenqualität, Umsätze, Bestand, Kontosaldenverlauf, Ereignisse, Trades, Vermögensaufstellung (Depot), and the Payments tooltip.

### Main menu (`Application.e4xmi`)
```
Datei
  Neu ▸ Datei / (dynamic: Neues Wertpapier, Konto, Depot, Watchliste, Klassifizierung ... NewDomainElementMenuContribution)
  Öffnen... | Zuletzt verwendet ▸ (list, Liste löschen)
  Speichern | Speichern unter ▸ Passwortgeschützt (AES-256) / Binär / XML / XML mit "id"-Attributen / XML komprimiert | Alle speichern
  Währung ▸ (Berichtswährung wählen, SelectReportingCurrencyMenuContribution)
  Werkzeuge ▸ Konsistenzprüfung... | Ex-Datum nachtragen... | Integrierten Kursanbieter anstelle von Portfolio Report konfigurieren |
              Fix: Attribut "Quelle" wiederherstellen | Debug-Datei für einzelnes Wertpapier erstellen...
  Importieren ▸ PDF-Bankdokumente | Debug: Text aus PDF extrahieren | Debug: Import text from PDF | Debug: Diffs aus PDF erstellen |
                CSV-Dateien | Vorlagen ▸ (CSV configs) | Trade Republic (CSV) | XTB | XML-Dokumente (experimentell) |
                Interactive Brokers: Kontoumsatz-Flex-Query | Klassifizierung importieren…
  Exportieren ▸ CSV-Dateien | Portfolio Performance XML | Klassifizierung exportieren…
  Datei schließen | Beenden
Ansicht
  Optionen ▸ Mit aktueller Ansicht starten | Im aktuellen Fenster immer mit letzter Ansicht starten | Seitenleiste ein/aus | Diskreter Modus
  (dynamic list of all views = ViewNavigationMenuContribution)
Buchung  (dynamic NewTransactionMenuContribution: Kauf, Verkauf, Einlieferung, Auslieferung, Wertpapierumbuchung,
          Dividende, Einlage, Entnahme, Zinsen, Zinsbelastung, Gebühren, Gebührenerstattung, Steuern, Steuerrückerstattung, Umbuchung Konto)
Online
  Kurse aktualisieren | (nur aktive Wertpapiere) | (nur gehaltene Wertpapiere) | (selektiertes Wertpapier) | (Watchliste) ▸
  Auf DivvyDiary.com hochladen | Auf myDividends24.de hochladen
Hilfe
  Willkommen | Über Portfolio Performance | Einstellungen... | Nach Aktualisierungen suchen... |
  Neues & Nennenswertes | Änderungsprotokoll | Handbuch | Forum | Anleitungen | Ein Problem melden | Übersetzungs-Teams | Quelltext auf GitHub |
  Fehlerprotokoll anzeigen | Fehlerprotokoll speichern... | Debug: GUI zurücksetzen...
Toolbar/global: Command palette (OpenCommandPaletteHandler, dialogs/palette), Suchleiste fokussieren, Bookmarks (OpenBookmarksHandler)
```

### Preferences dialog (`handlers/OpenPreferenceDialogHandler.java`)
```
Allgemein (GeneralPreferencePage: Doppelklick zum Editieren, Einstellungen neben Datei speichern, SWT-Chart-Bibliothek, Kurse nach Öffnen aktualisieren)
  ├ Kurse/Historische Kurse (HistoricalPricesPreferencePage: Preisaktualisierungs-Strategie, periodisch)
  ├ Voreinstellungen (PresetsPreferencePage: Uhrzeit für neue Buchungen: jetzt / Tagesbeginn / fix)
  └ Backups (BackupsPreferencePage: Backup vor Speichern, Backup-Verzeichnis, Auto-Save-Intervall)
Darstellung (PresentationPreferencePage: Währungscode immer anzeigen, "p.a." anzeigen, Mengennotierung/indirekte Notierung)
  ├ Sprache (LanguagePreferencePage: Sprache, Land/Format, erster Wochentag)
  ├ Theme (ThemePreferencePage: Light/Dark/auto, Schriftgröße, Farbschema für Werte)
  └ Formatierung (FormattingPreferencePage: Nachkommastellen Kurse/Stück, Präfix im Wertpapiernamen)
Kalender (CalendarPreferencePage: Handelskalender/Feiertage ansehen)
API-Schlüssel ├ Portfolio Performance ID (Login/Abo) ├ Alpha Vantage ├ CoinGecko ├ DivvyDiary ├ EODHistoricalData ├ Finnhub ├ Leeway ├ myDividends24 ├ Sifting ├ Twelve Data └ Quandl
REST-API (RestApiPreferencePage: aktivieren, Port, Token, Clients/MCP-URL)
Proxy | Experimentelle Funktionen | Updates (nur wenn In-App-Update aktiv)
```

---

## 2. Feature table

| Bereich | Feature | Description | Entry point | Logic | Key classes |
|---|---|---|---|---|---|
| Datei & Speichern | Neue Datei (Assistent) | Wizard that creates a new file: base currency, depots with reference accounts, extra accounts, taxonomy templates | Datei > Neu; Welcome | Mixed | wizards/client/NewClientWizard, BaseCurrencySelectionPage, NewPortfolioAccountPage, NewAccountPage, AddTaxonomyPage; core TaxonomyTemplate |
| Datei & Speichern | Datei öffnen | Opens a .xml/.portfolio file (format detected automatically, password prompt if encrypted) | Datei > Öffnen | Core | handlers/OpenFileHandler, editor/LoadClientThread; core ClientFactory |
| Datei & Speichern | Zuletzt verwendete Dateien | Most-recently-used file list, which can be cleared | Datei > Zuletzt verwendet; Welcome | Client | RecentFilesMenuContribution, util/RecentFilesCache, ClearRecentFilesHandler |
| Datei & Speichern | Speichern | Saves the file | Datei > Speichern (Ctrl+S) | Core | SaveFileHandler, editor/ClientInput; core ClientFactory.save |
| Datei & Speichern | Speichern unter: Formate | Save as binary (protobuf), password-protected AES-256, XML, XML with ids, or compressed XML | Datei > Speichern unter ▸ | Core | SaveAsFileHandler, dialogs/PasswordDialog; core ClientFactory, ProtobufWriter, SaveFlag |
| Datei & Speichern | Alle speichern | Saves every open file | Datei > Alle speichern | Client | SaveAllFileHandler |
| Datei & Speichern | Passwortschutz/Verschlüsselung | AES-256 encrypted file with a password dialog | Speichern unter ▸ Passwortgeschützt | Core | PasswordDialog; core ClientFactory (encryption) |
| Datei & Speichern | Automatisches Speichern | Saves at a set interval | Einstellungen > Backups | Client | jobs/AutoSaveJob, BackupsPreferencePage |
| Datei & Speichern | Backups vor dem Speichern | Copies the file to a backup directory (relative or absolute) before saving | Einstellungen > Backups | Client | preferences/BackupMode, BackupsPreferencePage, editor/ClientInput |
| Datei & Speichern | Mehrere Dateien parallel | Several files open as tabs, plus "Datei schließen" | Datei-Tabs | Client [Desktop-ish] | editor/PortfolioPart, CloseFileHandler, addons/MainPartStackAddon |
| Datei & Speichern | Beispieldateien | Opens sample files (e.g. the Kommer sample) | Willkommen | Client | parts/WelcomePart, OpenSampleHandler, parts/kommer.xml |
| Datei & Speichern | Willkommensseite | Start page with actions, recent files, links and a mobile-app QR code | Hilfe > Willkommen | n/a | parts/WelcomePart |
| Datei & Speichern | Dateimigration Währungen | Migrates old files without currencies by choosing a base currency | when opening old files | Mixed | wizards/client/ClientMigrationDialog, MarkSecurityAsIndexPage |
| Datei & Speichern | Konsistenzprüfung | Checks the file for inconsistencies and offers quick fixes | Datei > Werkzeuge > Konsistenzprüfung | Core | RunConsistencyChecksHandler, jobs/ConsistencyChecksJob; core checks/impl/* (~25 checks) |
| Datei & Speichern | Attribut "Quelle" wiederherstellen | Restores the transaction "source" attribute from another version of the file | Werkzeuge > Fix | Client | handlers/tools/RestoreSourceAttributeHandler |
| Datei & Speichern | Dateieigenschaften (Risikofreier Zinssatz) | Client-level properties such as the risk-free rate used for Sharpe | Dashboard config / EditClientPropertiesDialog | Mixed | dialogs/EditClientPropertiesDialog; core ClientProperties |
| Wertpapiere (Stammdaten) | Wertpapierliste | Table of all securities with configurable columns, search and sorting | Wertpapiere > Alle Wertpapiere | Mixed | views/SecurityListView, SecuritiesTable, views/columns/* |
| Wertpapiere (Stammdaten) | Wertpapier anlegen (Suche) | Online search (PP, Yahoo, CoinGecko, EOD, Finnhub, TwelveData, Leeway, DivvyDiary) with market selection and price preview | Wertpapiere "+" > Wertpapier hinzufügen | Core | wizards/search/SearchSecurityWizard, SelectMarketsWizardPage, SearchSecurityPreviewPricesWizardPage; core online/impl/*SearchProvider |
| Wertpapiere (Stammdaten) | Leeres Wertpapier anlegen | Creates a security manually without searching | Search dialog > Leeres Wertpapier | Core | SearchSecurityWizardDialog, EditSecurityDialog |
| Wertpapiere (Stammdaten) | Kryptowährung anlegen | Creates a crypto security (CoinGecko etc.) | Neu ▸ Neue Kryptowährung... | Core | editor/DomainElement, NewDomainElementHandler; core CoinGeckoQuoteFeed |
| Wertpapiere (Stammdaten) | Wechselkurs als Wertpapier | Creates an exchange-rate instrument with a target currency | Neu ▸ Neuer Wechselkurs... | Core | DomainElement; core Security.targetCurrency |
| Wertpapiere (Stammdaten) | Verbraucherpreisindex anlegen | Creates an HICP/CPI instrument from Eurostat | Neu ▸ Neuer Verbraucherpreisindex... | Core | DomainElement; core EurostatHICPQuoteFeed, ConsumerPriceIndex |
| Wertpapiere (Stammdaten) | Wertpapier bearbeiten: Stammdaten | Name, currency, target currency, ISIN, WKN, ticker, calendar, note, inactive flag | Editieren... (EditSecurityDialog) | Core | wizards/security/EditSecurityDialog, SecurityMasterDataPage, EditSecurityModel |
| Wertpapiere (Stammdaten) | Wertpapier: Klassifizierung zuweisen | Assigns categories with weights per taxonomy, with validation (≤100%) | EditSecurityDialog > Klassifizierungen | Mixed | SecurityTaxonomyPage, EditSecurityModel (validation in UI) |
| Wertpapiere (Stammdaten) | Wertpapier: Attribute | Free attributes (text, amount, %, date, limit, bookmark, image/logo) | EditSecurityDialog > Weitere Attribute | Core | AttributesPage; core AttributeType, AttributeFieldType |
| Wertpapiere (Stammdaten) | Logo/Bild | Logo for a security, account, depot or investment plan (image attribute); "Logo entfernen" | Context menu, AttributesPage | Mixed | util/LogoManager; core ImageManager |
| Wertpapiere (Stammdaten) | Wertpapier duplizieren | Copies a security | Context menu Wertpapier duplizieren | Core | SecuritiesTable; core Security.deepCopy |
| Wertpapiere (Stammdaten) | Wertpapier löschen | Deletes a security only if it has no transactions; supports multi-select | Context menu | Mixed | SecuritiesTable (check in UI) |
| Wertpapiere (Stammdaten) | Aktiv/Inaktiv setzen | Marks securities as inactive (hidden in dropdowns, no updates); multi-select | Context menu | Core | SecuritiesTable; core Security.isRetired |
| Wertpapiere (Stammdaten) | Wertpapierfilter | Filters: Bestand=0/≠0, active/inactive only, securities only, exchange rates only, limit exceeded | SecurityListView filter dropdown | Mixed | SecurityListView, ClientSecurityFilter |
| Wertpapiere (Stammdaten) | Ad-hoc-Filter (Konten/Depots) | Restricts the list to holdings of selected depots/accounts | SecurityListView | Mixed | util/ClientFilterMenu, core PortfolioClientFilter |
| Wertpapiere (Stammdaten) | Spalten der Wertpapierliste | ISIN, WKN, ticker, last price, Δ to previous day, Δ period, distance to ATH, distance to SMA, price range, last transaction date, dividend columns, taxonomy columns, attribute columns, note, quote data quality, quote feed URL | Spalten anzeigen/ausblenden | Mixed | views/columns/*, SecuritiesTable; core AllTimeHigh, QuoteQualityMetrics |
| Wertpapiere (Stammdaten) | Dividenden-Spalten (erwartete/nächste Dividende) | Columns from SecurityEvent dividend payments (next ex-date, payment, rate) | Wertpapierliste Spalten | Mixed | views/columns/DividendPaymentColumns |
| Wertpapiere (Stammdaten) | Abstand zum gleitenden Durchschnitt | Column showing % distance to SMA(n) | Wertpapierliste Spalten | Client | views/columns/DistanceFromMovingAverageColumn |
| Wertpapiere (Stammdaten) | Limits (Limit-Preis) | Limit-price attribute (> or < price) with coloring and a "Limit überschritten" filter/widget | Attribute type LIMIT_PRICE | Core | core LimitPrice, LimitPriceSettings; views/AttributeSettingsPane |
| Wertpapiere (Stammdaten) | Wiedervorlage (Datum erreicht) | Date attribute that triggers "Termin erreicht" | Attribute type DATE + widget | Mixed | dashboard/lists/FollowUpWidget |
| Wertpapiere (Stammdaten) | Ereignisse (Notizen/Ereignis) | Custom events (date + text) on a security, shown in the chart and lists | Context menu Ereignis...; Pane Ereignisse | Core | wizards/events/CustomEventWizard, views/panes/SecurityEventsPane; core SecurityEvent NOTE |
| Wertpapiere (Stammdaten) | Aktiensplit-Assistent | Records a split: preview of affected transactions and prices, adjusts shares and historical prices | Context menu Aktiensplit... | Client | wizards/splits/StockSplitWizard, StockSplitModel, PreviewTransactionsPage, PreviewQuotesPage |
| Wertpapiere (Stammdaten) | Split-Warnung bei Buchungen | Warns when a transaction date is around a known split event | Transaction dialogs | Client | dialogs/transactions/StockSplitWarning |
| Wertpapiere (Stammdaten) | Drag & Drop Wertpapiere | Drags securities into watchlists or taxonomies | SecurityListView | Client | dnd/SecurityDragListener, SecurityTransfer |
| Wertpapiere (Stammdaten) | Bookmarks (Links) | Configurable URL templates with placeholders ({isin}, {tickerSymbol}, attributes), opened for a security | Einstellungen > Bookmarks; security context menu; palette | Mixed | views/settings/BookmarksListTab, util/BookmarkMenu; core Bookmark, ClientSettings |
| Wertpapiere (Stammdaten) | Attribut-Definitionen | Defines custom attributes per object type (security, account, depot, investment plan) with field type | Einstellungen > Attribute | Core | views/settings/AttributeListTab; core AttributeType, ClientSettings |
| Wertpapiere (Stammdaten) | Handelskalender pro Wertpapier | Exchange calendar used to work out missing trading days | SecurityMasterDataPage > Kalender | Core | core util/TradeCalendarManager |
| Kurse & Kursquellen | Kurse aktualisieren (alle/aktiv/gehalten/selektiert/Watchlist) | Online update of historical and latest prices with different scopes | Online menu; toolbar | Mixed | handlers/UpdateQuotesHandler, jobs/priceupdate/UpdatePricesJob, PriceUpdateStrategy; core online QuoteFeed |
| Kurse & Kursquellen | Periodische Kursaktualisierung | Automatic updates (latest every 30 min, historical every 6 h) and after opening a file | Einstellungen > Allgemein/Kurse | Client | jobs/priceupdate/PeriodicUpdatePricesJob, HistoricalPricesPreferencePage |
| Kurse & Kursquellen | Status der Preisaktualisierung | Progress and status view per security/feed with errors | sidebar (hidden) / progress control | Client | views/SecurityPriceUpdateView, editor/PriceUpdateProgressControl, PriceUpdateProgress |
| Kurse & Kursquellen | Kurslieferant historisch konfigurieren | Chooses the feed (PP, Yahoo, Alpha Vantage, Finnhub, EOD, TwelveData, CoinGecko, Binance, Bitfinex, Kraken, MEXC, ECB, Eurostat, AMFI, MFAPI, Leeway, Sifting, Quandl, CS, HTML table, JSON, manual), ticker/exchange/URL, sample preview | EditSecurityDialog > Historische Kurse | Core | wizards/security/HistoricalQuoteProviderPage, AbstractQuoteProviderPage; core online/impl/* |
| Kurse & Kursquellen | Kurslieferant aktueller Kurs | Separate feed for the latest price (or same as historical) | EditSecurityDialog > Aktueller Kurs | Core | LatestQuoteProviderPage |
| Kurse & Kursquellen | Generischer JSON/HTML-Feed | URL template plus JSON paths, date format, locale and timezone, for any web source | Kurslieferant JSON/HTML | Core | AbstractQuoteProviderPage; core GenericJSONQuoteFeed, HTMLTableQuoteFeed, online/impl/variableurl |
| Kurse & Kursquellen | Suche nach Kurslieferanten | Automatically finds a suitable feed for securities (single or bulk) and shows candidates | Context menu "Suche nach Kurslieferanten" | Mixed | wizards/security/FindQuoteProviderDialog |
| Kurse & Kursquellen | Rohantwort anzeigen (Debug) | Shows the server response of a feed (format JSON, clean HTML) | Kurse ▸ Debug: Serverantwort | Client | wizards/security/RawResponsesDialog |
| Kurse & Kursquellen | Historische Kurse ansehen/bearbeiten | Table of prices: add, edit, delete, delete all | Pane Historische Kurse | Core | views/panes/HistoricalPricesPane, util/QuotesTableViewer, dialogs/SecurityPriceDialog |
| Kurse & Kursquellen | Kurs manuell erfassen | Dialog for a single price | Kurse ▸ Manuell erfassen | Core | QuotesContextMenu, SecurityPriceDialog |
| Kurse & Kursquellen | Kurse aus CSV importieren | Import of a price CSV for a security, with preview | Kurse ▸ CSV-Datei importieren | Core | wizards/datatransfer/ImportQuotesWizard, ReviewImportedQuotesPage; core CSVSecurityPriceExtractor |
| Kurse & Kursquellen | Kurse aus HTML-Tabelle importieren | Imports prices from a web page with a table | Kurse ▸ HTML-Tabelle importieren | Core | ImportQuotesWizard; core HTMLTableQuoteFeed |
| Kurse & Kursquellen | Kurse als CSV exportieren | Exports a security's prices | Kurse ▸ CSV-Datei exportieren | Core | QuotesContextMenu; core CSVExporter.exportSecurityPrices |
| Kurse & Kursquellen | Kurse aus Buchungen erzeugen | Derives historical prices from buy/sell transactions | Kurse ▸ Historische Kurse aus Buchungen erzeugen | Core | QuotesContextMenu; core util/QuoteFromTransactionExtractor |
| Kurse & Kursquellen | Kurse runden | Rounds historical prices to X decimal places | Kurse ▸ runden | Client | QuotesContextMenu |
| Kurse & Kursquellen | Letzten Kurs löschen | Deletes the stored latest price | Kurse ▸ Letzten Kurs löschen | Core | QuotesContextMenu |
| Kurse & Kursquellen | Datenqualität der Kurse | Completeness: expected vs. actual vs. missing price days per calendar | Pane Datenqualität; columns | Core | views/panes/HistoricalPricesDataQualityPane, SecurityQuoteQualityMetricsViewer; core QuoteQualityMetrics |
| Kurse & Kursquellen | Kurschart (Wertpapierdiagramm) | Price chart with periods (1M…10Y, YTD, holding period), linear/log scale, % secondary axis | Pane Diagramm; SecuritiesChart | Client | views/SecuritiesChart, securitychart/PriceTimelineChart |
| Kurse & Kursquellen | Chart: Einstandskurs-Linie | Purchase-price trend (FIFO / moving average) in the price chart | SecuritiesChart options | Mixed | SecuritiesChart; core CostCalculation |
| Kurse & Kursquellen | Chart: Markierungen | Buys/sells, dividends, events, high/low, limits, missing trading days, shares held | SecuritiesChart > Markierungen | Mixed | SecuritiesChart, securitychart/SharesHeldChartSeries |
| Kurse & Kursquellen | Chart: Indikatoren SMA/EMA/Bollinger/MACD | Technical indicators in the price chart (5–200 days) | SecuritiesChart > Indikator | Client | views/SimpleMovingAverage, ExponentialMovingAverage, BollingerBands, MovingAverageConvergenceDivergence |
| Kurse & Kursquellen | Chart: Vergleich mehrerer Wertpapiere | Multi-security / benchmark comparison in the price chart | SecuritiesChart (multi-selection) | Client | SecuritiesChart |
| Kurse & Kursquellen | Login für Kursdaten (PP-ID) | Portfolio Performance ID login and subscription for built-in price data | Einstellungen > API > PP; AuthenticationRequiredDialog | Mixed [Desktop: OAuth flow] | preferences/PPIDPreferencePage, util/OAuthHelper, dialogs/AuthenticationRequiredDialog; core oauth/* |
| Kurse & Kursquellen | API-Schlüssel Kursanbieter | Keys for Alpha Vantage, CoinGecko, EOD, Finnhub, Leeway, Sifting, TwelveData, Quandl | Einstellungen > API-Schlüssel | Client (prefs) | preferences/*PreferencePage, addons/Preference2EnvAddon |
| Kurse & Kursquellen | Migration Portfolio Report | Switches the Portfolio Report feed to the built-in provider | Werkzeuge | Mixed | handlers/tools/MigratePortfolioReportHandler |
| Kurse & Kursquellen | Dividenden-Ereignisse laden | Fetches dividend events (DivvyDiary) for securities | background job | Mixed | jobs/UpdateDividendsJob; core DivvyDiaryDividendFeed |
| Kurse & Kursquellen | Ex-Datum nachtragen | Fills in ex-dates on dividend transactions from dividend events | Werkzeuge > Ex-Datum nachtragen | Client | handlers/tools/BackfillExDatesHandler |
| Konten & Depots | Kontenliste | Accounts with balance, currency and note; inline editing | Stammdaten > Konten | Core | views/AccountListView |
| Konten & Depots | Konto anlegen/löschen/(de)aktivieren | CRUD, hide inactive accounts | AccountListView menu | Core | AccountListView, AccountContextMenu |
| Konten & Depots | Kontoumsätze | Transaction list per account with running balance | Pane Umsätze | Mixed | views/panes/AccountTransactionsPane |
| Konten & Depots | Kontosaldenverlauf | Balance chart of an account | Pane Kontosaldenverlauf | Mixed | views/panes/AccountBalancePane, AccountBalanceChart |
| Konten & Depots | Saldodifferenzen finden | Troubleshoots balance differences against bank statements | AccountListView > Saldodifferenzen finden | Mixed | dialogs/balance/TroubleshootBalanceDiscrepancyDialog; core snapshot/balance/BalanceCollector |
| Konten & Depots | Depotliste | Depots with reference account and volume | Stammdaten > Depots | Core | views/PortfolioListView |
| Konten & Depots | Depot anlegen/löschen/(de)aktivieren | CRUD, reference account, hide inactive depots | PortfolioListView | Core | PortfolioListView |
| Konten & Depots | Depotbestand | Current holdings of a depot | Pane Bestand / Vermögensaufstellung | Core | views/panes/PortfolioHoldingsPane, StatementOfAssetsPane; core PortfolioSnapshot |
| Konten & Depots | Depotumsätze | Transactions of a depot | Pane Umsätze | Core | views/panes/TransactionsPane |
| Konten & Depots | Depot-Wertverlauf | Value chart of a depot | Pane Diagramm | Mixed | views/panes/PortfolioBalancePane, PortfolioBalanceChart |
| Konten & Depots | Gruppierte Konten (Filter) | Named groups of accounts and depots (with weighting) used as report filters; drag & drop | Stammdaten > Gruppierte Konten | Mixed | views/GroupedAccountsListView, dialogs/EditClientFilterDialog, util/ClientFilterMenu; core PortfolioClientFilter |
| Konten & Depots | Gruppierte Konten Saldo | Chart for a group | Pane Diagramm | Mixed | views/panes/GroupedAccountBalancePane |
| Buchungen | Alle Buchungen | Global list of all account and depot transactions with search | Stammdaten > Alle Buchungen | Core | views/AllTransactionsView, TransactionsViewer |
| Buchungen | Buchungsfilter nach Typ | Filters: purchases, sales, deliveries, deposits, withdrawals, dividends, interest, fees, taxes, transfers, with security | Filter dropdown | Client | util/searchfilter/TransactionFilterCriteria, TransactionFilterDropDown, TransactionSearchField |
| Buchungen | Wertpapierbuchung erfassen | Buy, sell, inbound and outbound delivery with fx, fees, taxes and gross/net calculation | Buchung menu, context menus | Mixed | dialogs/transactions/SecurityTransactionDialog, BuySellModel, SecurityDeliveryModel, AbstractSecurityTransactionModel |
| Buchungen | Kontobuchung erfassen | Dividend, deposit, withdrawal, interest, interest charge, fees (+refund), taxes (+refund) | Buchung menu | Mixed | AccountTransactionDialog, AccountTransactionModel |
| Buchungen | Umbuchung Konto | Transfer between accounts, including cross-currency with rate | Buchung > Umbuchung | Mixed | AccountTransferDialog, AccountTransferModel |
| Buchungen | Wertpapierumbuchung | Transfers shares between depots | Buchung > Wertpapierumbuchung | Mixed | SecurityTransferDialog, SecurityTransferModel |
| Buchungen | Buchung editieren/duplizieren/löschen | Edit, copy or delete a transaction | context menu | Core | TransactionContextMenu, OpenDialogAction |
| Buchungen | Inline-Bearbeitung | Edits date, amount, note, ex-date and type directly in tables | tables | Mixed | util/viewers/*EditingSupport |
| Buchungen | Buchungstyp umwandeln | Buy/sell ↔ delivery, buy ↔ sell, deposit ↔ withdrawal, transfer → deposit/withdrawal, invert interest/transfer | Typ column / context | Client | views/actions/Convert*Action, Revert*Action, util/viewers/TransactionTypeEditingSupport |
| Buchungen | Ausgleichende Entnahme für Dividende | Adds a withdrawal matching a dividend (for payouts) | Kontoumsätze context | Client | views/actions/CreateRemovalForDividendAction |
| Buchungen | Ex-Tag bei Dividenden | Ex-date field on dividends | Dialog/column | Core | util/viewers/ExDateEditingSupport; core AccountTransaction.exDate |
| Buchungen | Fremdwährungs-Buchungen | Forex gross value, exchange rate and converted amount in the dialogs | dialogs | Mixed | AbstractSecurityTransactionModel, AccountTransactionModel |
| Buchungen | Voreinstellungen Buchungszeit | Default time for new transactions (now, start of day, fixed) | Einstellungen > Voreinstellungen | Client | PresetsPreferencePage, dialogs/transactions/PresetValues |
| Buchungen | Warnungen in Buchungsdialogen | Plausibility warnings (e.g. no holdings, split) | dialogs | Client | dialogs/transactions/WarningMessages, StockSplitWarning |
| Buchungen | Notiz & Quelle an Buchung | Note and source (file name of the import) | columns | Core | TransactionsViewer |
| Buchungen | Copy & Paste aus Tabellen | Copies table cells and rows to the clipboard | tables | Client | util/viewers/CopyPasteSupport |
| Import & Export | PDF-Import Bankdokumente | Imports bank statements as PDFs (>100 banks), with review, account/depot mapping and duplicate check | Datei > Importieren > PDF; drag & drop; Konten/Depots "PDF importieren" | Core (extractors) + Mixed (review) | handlers/ImportPDFHandler, wizards/datatransfer/ImportExtractedItemsWizard, ReviewExtractedItemsPage, ImportController; core datatransfer/pdf/*, actions/DetectDuplicatesAction |
| Import & Export | Import-Optionen | Convert purchases to deliveries, import notes, generate a withdrawal for dividends | ReviewExtractedItemsPage | Mixed | ReviewExtractedItemsPage, ImportController |
| Import & Export | Drag & Drop Import | Dropping PDF/CSV files onto the window starts the import | main window | Client [Desktop-ish] | dnd/ImportFromFileDropAdapter |
| Import & Export | CSV-Import | Column mapping for account/depot transactions, securities, prices and depot transfers; delimiter, encoding, formats | Datei > Importieren > CSV | Mixed | wizards/datatransfer/CSVImportWizard, CSVImportDefinitionPage; core datatransfer/csv/CSVImporter, CSVExtractor* |
| Import & Export | CSV-Vorlagen | Saved and built-in CSV configurations (Vorlagen) | Importieren ▸ Vorlagen | Core | CSVConfigurationsMenuContribution; core CSVConfigManager, csv-config.json |
| Import & Export | Trade Republic CSV | Special import of the TR CSV export | Importieren ▸ Trade Republic | Core | ImportTradeRepublicHandler; core datatransfer/traderepublic |
| Import & Export | XTB Import | Import of XTB exports | Importieren ▸ XTB | Core | ImportXTBHandler; core datatransfer/xtb |
| Import & Export | Interactive Brokers Flex-Query | XML flex-query import (trades, cash, corporate actions) | Importieren ▸ IB | Core | ImportIBHandler; core datatransfer/ibflex/IBFlexStatementExtractor |
| Import & Export | XML-Import (Datei zusammenführen) | Imports a PP XML file (experimental) | Importieren ▸ XML-Dokumente | Core | Application.e4xmi DirectMenuItem; core ClientFactory |
| Import & Export | Manueller Import-Text (Debug) | Imports or debugs from extracted PDF text | Importieren ▸ Debug | Client | ImportPDFTextHandler, wizards/datatransfer/ManualTransactionEntryPage |
| Import & Export | PDF-Debug: Text/Diff extrahieren, anonymisieren | Extracts PDF text, creates diffs, anonymizes for bug reports | Importieren ▸ Debug | Client | CreateTextFromPDFHandler, CreateDiffFromPDFHandler, wizards/pdfdebug/* |
| Import & Export | Fehlerhafte Importdateien | Shows unrecognized PDFs and caches them | Import wizard | Client | ErroneousImportFilesPage, util/UnrecognizedPDFCache |
| Import & Export | Wertpapier bei Import auswählen | Mapping to existing or new securities during import | Import wizard | Mixed | SelectSecurityPage; core SecurityCache |
| Import & Export | CSV-Export Buchungen/Kurse/Stammdaten | Exports account transactions, depot transactions, master data, prices and merged prices | Datei > Exportieren > CSV | Core | wizards/datatransfer/ExportWizard, ExportSelectionPage; core csv/exporter/CSVExporter |
| Import & Export | VINIS-App Export | Export for the VINIS app | ExportWizard | Core | core VINISExporter |
| Import & Export | XML-Export | Exports as PP XML | Exportieren ▸ PP XML | Core | ExportHandler; core ClientFactory |
| Import & Export | Tabellen als CSV exportieren | Any table or tree as CSV ("Daten exportieren") | toolbar of every view | Client | util/TableViewerCSVExporter, TreeViewerCSVExporter, AbstractCSVExporter |
| Import & Export | Diagrammdaten exportieren | Exports chart series as CSV, or saves the chart as an image | chart menu | Client | util/chart/TimelineChartCSVExporter, StackedChartCSVExporter, ScatterChartCSVExporter, ChartContextMenu |
| Import & Export | Buchungen als JSON exportieren | Exports all or selected transactions as JSON | AllTransactionsView export | Client | views/AllTransactionsView.exportToJSON, util/JSONExporterDialog |
| Import & Export | Klassifizierung importieren/exportieren (JSON) | Taxonomies as JSON (one or all) with preview and merge | Datei > Import/Export; Klassifizierungen menu | Core | handlers/ImportTaxonomiesHandler, ExportTaxonomiesHandler, wizards/datatransfer/taxonomy/*; core TaxonomyJSONImporter/Exporter |
| Import & Export | Upload DivvyDiary | Uploads the depot to DivvyDiary.com | Online > Auf DivvyDiary hochladen | Core | UploadToDivvyDiaryHandler; core DivvyDiaryUploader |
| Import & Export | Upload myDividends24 | Uploads the depot to myDividends24.de | Online | Core | UploadToMyDividends24Handler; core MyDividends24Uploader |
| Sparpläne | Sparplanliste | Investment plans with interval, next/last run, amount and fees | Stammdaten > Sparpläne | Core | views/InvestmentPlanListView |
| Sparpläne | Sparplan anlegen/bearbeiten | Types: buy/delivery, deposit, withdrawal, interest; interval, start, fees, taxes | Neuer Sparplan... | Mixed | dialogs/transactions/InvestmentPlanDialog, InvestmentPlanModel; core InvestmentPlan |
| Sparpläne | Buchungen erzeugen | Generates due transactions for a plan | Sparplan > Buchungen erstellen | Core | core InvestmentPlan.generateTransactions |
| Sparpläne | Automatisch erstellen | On file open, auto-generates due transactions for plans flagged "automatisch" | Option in plan | Mixed | jobs/CreateInvestmentPlanTxJob |
| Sparpläne | Sparplan-Buchungen ansehen | Transactions of a plan | Pane Umsätze | Core | InvestmentPlanListView |
| Watchlists | Watchlisten | Named security lists in the sidebar (create, rename, delete, reorder) | Wertpapiere "+" | Core | editor/Navigation.createWatchlistItem; core Watchlist |
| Watchlists | Wertpapier zu Watchlist hinzufügen/entfernen | Via drag & drop or context menu "Aus ... entfernen" | SecurityListView | Core | SecuritiesTable, dnd |
| Watchlists | Watchlist-Kurse aktualisieren | Price update only for one watchlist | Online ▸ Watchliste / context | Mixed | WatchlistPriceUpdateMenuContribution |
| Klassifizierungen & Rebalancing | Klassifizierung anlegen | New taxonomy, empty or from a template (asset classes, regions, industries GICS, security type, …) | Klassifizierungen menu | Core | Navigation.createTaxonomyDataSection; core TaxonomyTemplate, model/taxonomy_templates |
| Klassifizierungen & Rebalancing | Klassifizierung umbenennen/kopieren/löschen/sortieren | Taxonomy management | sidebar context | Core | Navigation.createTaxonomyItem; core Taxonomy.copy |
| Klassifizierungen & Rebalancing | Definition (Baum bearbeiten) | Categories tree: add, rename, colors (random/inherited), assign securities and accounts by drag & drop with weights | TaxonomyView > Definition | Mixed | views/taxonomy/DefinitionViewer, AbstractNodeTreeViewer, TaxonomyModel, TaxonomyNodeTransfer |
| Klassifizierungen & Rebalancing | Rebalancing | Target weights per category, delta %, delta value, rebalance in shares/value | TaxonomyView > Rebalancing | Mixed | views/taxonomy/ReBalancingViewer, TaxonomyModel, RecalculateTargetsAttachedModel |
| Klassifizierungen & Rebalancing | Rebalancing-Lösung mit Anlagebetrag | Distributes an investment amount across securities (least-squares solver) | Rebalancing > Anlagebetrag anzeigen | Mixed | TaxonomyModel.rebalance (constraints built in UI); core math/Rebalancer |
| Klassifizierungen & Rebalancing | Gewichtung korrigieren | Normalizes target weights to 100% | Rebalancing menu | Client | ReBalancingViewer |
| Klassifizierungen & Rebalancing | Rebalancing-Färbung | Rules for coloring deviations | Rebalancing | Client | EditRebalancingColoringRuleDialog, RebalancingColoringRule, DeltaPercentageIndicatorLabelProvider |
| Klassifizierungen & Rebalancing | Erwartete Rendite | Expected-return column per category, aggregated over the tree | Definition/Rebalancing column | Client | views/taxonomy/ExpectedReturnsAttachedModel |
| Klassifizierungen & Rebalancing | Kreisdiagramm | Pie chart of the taxonomy (optionally including securities) | TaxonomyView > Kreisdiagramm | Mixed | PieChartViewer, TaxonomyPieChartSWT/Browser |
| Klassifizierungen & Rebalancing | Donut-Diagramm | Donut chart (optionally including securities) | TaxonomyView > Donut | Mixed | DonutViewer, DonutChartBuilder |
| Klassifizierungen & Rebalancing | Baumkarte (TreeMap) | Treemap, color by TTWROR and similar, with color scheme | TaxonomyView > Baumkarte | Mixed | TreeMapViewer, TreeMapLegend |
| Klassifizierungen & Rebalancing | Flächendiagramm (historisch %) | Stacked chart of category shares over time | TaxonomyView > Flächendiagramm | Mixed | StackedChartViewer, AbstractStackedChartViewer |
| Klassifizierungen & Rebalancing | Flächendiagramm (absolute Werte) | Stacked chart of category values over time | TaxonomyView | Mixed | StackedChartActualValueViewer |
| Klassifizierungen & Rebalancing | Filter in Klassifizierung | Only active accounts/securities, value ≠ 0, include "Ohne Klassifizierung" | TaxonomyView toolbar | Client | TaxonomyView, AbstractChartPage |
| Klassifizierungen & Rebalancing | Klassifizierung als Spalte | Taxonomy columns in lists (category, weight) | Spalten | Mixed | views/columns/TaxonomyColumn |
| Vermögensaufstellung | Vermögensaufstellung | Statement of assets on the reference date, grouped by depot/account or by taxonomy, with many columns (market value, share %, cost FIFO/moving avg, gain/loss, TTWROR, IRR, dividends, base currency) | Berichte > Vermögensaufstellung | Core | views/StatementOfAssetsView, StatementOfAssetsViewer; core ClientSnapshot, GroupByTaxonomy, AssetPosition |
| Vermögensaufstellung | Periodenbezogene Spalten | TTWROR, IRR, abs. performance and gain for any reporting period per row | column options | Core | StatementOfAssetsViewer, ReportingPeriodColumnOptions; core LazySecurityPerformanceSnapshot |
| Vermögensaufstellung | Portfolio Time Machine | Statement of assets as of a past date (previous trading day, other date) | TimeMachine dropdown | Core | util/TimeMachineDropDown; core ClientSnapshot.create(date) |
| Vermögensaufstellung | Summenzeile oben/unten | Position of the total row | Darstellung | n/a | StatementOfAssetsViewer |
| Vermögensaufstellung | Vermögensaufstellung – Historie (Diagramm) | Asset value over time with deposits/withdrawals, invested capital, delta, earnings, taxes and fees as data series | Vermögensaufstellung > Diagramm | Mixed | views/StatementOfAssetsHistoryView, dataseries/StatementOfAssetsSeriesBuilder, DataSeriesSet; core PerformanceIndex |
| Vermögensaufstellung | Bestand (Kreisdiagramm) | Pie chart of holdings by security | Vermögensaufstellung > Bestand | Core | views/holdings/HoldingsPieChartView; core ClientSnapshot |
| Vermögensaufstellung | Abgeleitete Datenreihen | Derived series (e.g. invested capital, delta) for any account/depot/filter | Chart > Abgeleitete Datenreihen hinzufügen | Mixed | dataseries/DerivedDataSeries; core ClientDataSeries |
| Vermögensaufstellung | Aggregation täglich/wöchentlich/monatlich… | Compresses charts | Chart dropdown | Core | core snapshot/Aggregation |
| Performance & Rendite | Performance-Berechnung | Waterfall: start value → capital gains, realized, dividends, interest, fees, taxes, fx → end value, with details per position | Performance > Berechnung | Core | views/PerformanceView; core ClientPerformanceSnapshot |
| Performance & Rendite | Performance vor Steuern | Calculation and charts excluding taxes (pre-tax filter) | "Vor Steuern" option, PreTax series | Core | PerformanceView; core snapshot/filter/WithoutTaxesFilter |
| Performance & Rendite | Anschaffungskostenmethode | Switches FIFO / moving average for capital gains | Berechnung, Zahlungen, widgets | Core | core CostMethod, CapitalGainsCalculation, CapitalGainsCalculationMovingAverage |
| Performance & Rendite | Erträge nach Konten | Tab with earnings grouped by account | PerformanceView tab | Core | core GroupEarningsByAccount |
| Performance & Rendite | Performance-Diagramm | Cumulative TTWROR of portfolio, accounts, depots, filters, taxonomy categories and securities | Performance > Diagramm | Mixed | views/PerformanceChartView, dataseries/PerformanceChartSeriesBuilder; core PerformanceIndex |
| Performance & Rendite | Datenreihen konfigurieren | Add or remove series, colors, line/area, width, sort order; saved per view | chart legend / configurator | Client | dataseries/DataSeriesConfigurator, DataSeriesChartLegend, DataSeriesSelectionDialog, DataSeriesSerializer |
| Performance & Rendite | Gespeicherte Diagramm-/Spaltenkonfigurationen | Named views ("Ansichten") per chart or table: new, rename, duplicate, delete | chart/table config menu | Mixed | util/ConfigurationStore, util/viewers/ShowHideColumnHelper; core ConfigurationSet |
| Performance & Rendite | Wertpapier-Performance | Table per security: TTWROR, IRR, abs. performance, realized/unrealized gains, dividends, Div%, expected dividend, fees, taxes, MDD, volatility | Performance > Wertpapiere | Core | views/SecuritiesPerformanceView; core LazySecurityPerformanceSnapshot, SecurityPerformanceSnapshotBuilder |
| Performance & Rendite | Wertpapier-Performance: Berechnungsdetails | Line items of a position (Umsätze) | Pane | Core | views/panes/CalculationLineItemPane; core CalculationLineItem |
| Performance & Rendite | IZF (Interner Zinsfuß) | Money-weighted return | widgets, columns | Core | core math/IRR, ClientIRRYield, IRRCalculation |
| Performance & Rendite | TTWROR kumuliert/annualisiert | True time-weighted return | widgets, columns | Core | core PerformanceIndex |
| Performance & Rendite | Monatsrenditen-Heatmap | Monthly returns per year with ornaments (sum/geometric mean/std), compared with benchmark (excess return) | Dashboard widget | Mixed | dashboard/heatmap/PerformanceHeatmapWidget, HeatmapModel, ExcessReturnOperator |
| Performance & Rendite | Jahresrenditen-Heatmap | Yearly returns | Dashboard widget | Mixed | heatmap/YearlyPerformanceHeatmapWidget |
| Performance & Rendite | Top Contributors / Top Performer | Biggest contributors by value or TTWROR | Dashboard widgets | Mixed | AbstractTopContributorsWidget, TopContributorsWidget, TopContributorsReturnWidget |
| Performance & Rendite | Fremdwährungsgewinne | Fx gains shown separately | Berechnung/columns | Core | core ClientPerformanceSnapshot (CURRENCY_GAINS) |
| Performance & Rendite | Steuer-/Gebührenquote | Taxes or fees relative to the portfolio | Dashboard widgets | Mixed | dashboard/PortfolioTaxOrFeeRateWidget |
| Risiko-Kennzahlen | Rendite/Volatilität-Diagramm | Scatter chart of return (TTWROR/IRR) against volatility/semivolatility, with risk line | Performance > Rendite/Volatilität | Mixed | views/ReturnsVolatilityChartView, util/chart/ScatterChart; core math/Risk |
| Risiko-Kennzahlen | Maximaler Drawdown + Dauer | MDD and MDD duration | widgets, columns | Core | core math/Risk.Drawdown |
| Risiko-Kennzahlen | Aktueller Drawdown | Distance from the high within the period | widget | Mixed | WidgetFactory.CURRENT_DRAWDOWN (computed in UI lambda) |
| Risiko-Kennzahlen | Drawdown-Diagramm | Underwater chart | widget | Mixed | dashboard/charts/DrawdownChartWidget |
| Risiko-Kennzahlen | Volatilität / Semivolatilität | Std. dev. (also annualized) | widgets, columns | Core | core math/Risk.Volatility |
| Risiko-Kennzahlen | Sharpe Ratio | Uses the risk-free rate from client properties | widget | Mixed | WidgetFactory.SHARPE_RATIO (formula in UI), RiskFreeRateOfReturnConfig |
| Risiko-Kennzahlen | Allzeithoch / Abstand ATH | ATH of a series or security and its distance | widgets, column | Core | core math/AllTimeHigh; views/columns/DistanceFromAllTimeHighColumn |
| Erträge (Dividenden/Zinsen) | Zahlungen-Matrix Monat/Quartal/Jahr | Table of earnings per security and month/quarter/year with average and inverted order | Performance > Zahlungen | Client | views/payments/PaymentsViewModel, PaymentsPerMonthMatrixTab, PaymentsPerQuarterMatrixTab, PaymentsPerYearMatrixTab |
| Erträge (Dividenden/Zinsen) | Zahlungen-Diagramme | Bar charts per month/quarter/year plus an accumulated line | Zahlungen tabs | Client | PaymentsPerMonthChartBuilder, PaymentsPerQuarterChartBuilder, PaymentsPerYearChartBuilder, PaymentsAccumulatedChartBuilder |
| Erträge (Dividenden/Zinsen) | Jahresübersicht Zahlungen | Calendar-style list of payments per year | Zahlungen > Übersicht | Client | PaymentsYearlyOverviewTab |
| Erträge (Dividenden/Zinsen) | Zahlungen-Modi | Dividends, interest, earnings, taxes, fees, closed trades, savings, Σ | Zahlungen dropdown | Client | PaymentsViewModel.Mode |
| Erträge (Dividenden/Zinsen) | Brutto/Netto, Start-Jahr, Konsolidierung inaktiver Wertpapiere | Options for the payments view | Zahlungen config | Client | PaymentsView, PaymentsViewInput, StartYearSelectionDropDown |
| Erträge (Dividenden/Zinsen) | Ertragsbuchungen-Liste | Transaction list in the payments view | Zahlungen > Buchungen | Client | views/payments/TransactionsTab |
| Erträge (Dividenden/Zinsen) | Anstehende Dividenden | List of upcoming dividends from dividend events (ex-date/pay date), with expected amount from holdings | Dashboard widget | Mixed | dashboard/DividendListWidget; core SecurityEvent.DividendEvent |
| Erträge (Dividenden/Zinsen) | Erträge nach Klassifikation | Earnings split by taxonomy | Dashboard widget | Client | earnings/EarningsByTaxonomyChartWidget |
| Erträge (Dividenden/Zinsen) | Erwartete Dividende / Div-Rendite | Columns eDiv, Div%, Div%/Jahr, periodicity | Wertpapier-Performance | Core | core snapshot/security/DividendCalculation |
| Trades & Gewinne | Trades | List of all trades (open/closed) with holding period, IRR, return, P/L, gross P/L | Performance > Trades | Core | views/trades/TradeDetailsView, TradesTableViewer; core snapshot/trades/TradeCollector, Trade |
| Trades & Gewinne | Trade-Gruppierung | Combined or per lot | TradeDetailsView | Core | core TradeGrouping |
| Trades & Gewinne | Trade-Filter | Open, closed, with gain, with loss; grouped by taxonomy | TradeDetailsView | Mixed | TradeDetailsView; core TradesGroupedByTaxonomy |
| Trades & Gewinne | Trades in Wertpapierwährung | Shows trades in security currency instead of base currency | option | Core | TradeDetailsView |
| Trades & Gewinne | Trades je Wertpapier | Trades pane under a security | Pane Trades | Core | views/panes/TradesPane |
| Trades & Gewinne | Realisierte/nicht realisierte Gewinne | Capital gains FIFO / moving average | columns, Berechnung | Core | core CapitalGainsCalculation(MovingAverage), CapitalGainsRecord |
| Trades & Gewinne | Portfolio Turnover Rate | Turnover ratio | widget | Mixed | WidgetFactory.TRADES_TURNOVER_RATIO |
| Dashboard | Dashboards verwalten | Multiple dashboards: new (from template), rename, duplicate, delete, reorder | Performance (DashboardView) | Mixed | views/dashboard/DashboardView, NewDashboardDialog; core model/Dashboard |
| Dashboard | Spalten-Layout | Add, delete and duplicate columns, adjust width, move | Dashboard menu | Client | DashboardView, DashboardLayout |
| Dashboard | Widgets hinzufügen/konfigurieren | ~60 widget types, each with config (period, series, filter, label, …) | Dashboard > Neues Widget | Mixed | WidgetFactory, WidgetDelegate, *Config |
| Dashboard | Dashboard-Zeitraum / "Auf alle anwenden" | Global dashboard period, applied to all widgets | Dashboard config | Client | ReportingPeriodApplyToAll, DataSeriesApplyToAll |
| Dashboard | Widget drag & drop | Moves widgets between columns | Dashboard | Client [UI] | DashboardView |
| Filter, Zeiträume & Währungen | Berichtszeiträume | Defines periods: last X years/months/days/trading days, from–to, since, year X, current/previous week/month/quarter/year, YTD, previous (trading) day | Period dropdown in views | Core (definition) / Client (list) | dialogs/ReportingPeriodDialog, EditReportingPeriodsDialog, editor/ReportingPeriods, util/ReportingPeriodDropDown; core snapshot/ReportingPeriod |
| Filter, Zeiträume & Währungen | Kundenfilter (Konten/Depots) | Restricts views to a group of accounts/depots (statement, performance, payments, trades, dashboards) | Filter dropdown | Mixed | util/ClientFilterDropDown, ClientFilterMenu; core PortfolioClientFilter, ClientFilterHelper |
| Filter, Zeiträume & Währungen | Filter nach Klassifizierung | Series and filters per taxonomy category | dataseries CLASSIFICATION | Core | core ClientClassificationFilter |
| Filter, Zeiträume & Währungen | Berichtswährung umschalten | Changes the base/reporting currency of the file | Datei > Währung | Core | SelectReportingCurrencyHandler; core Client.baseCurrency, CurrencyConverterImpl |
| Filter, Zeiträume & Währungen | Wechselkurse anzeigen | List of exchange rates (ECB etc.) with history | Allgemeine Daten > Währungen | Core | views/currency/ExchangeRatesListTab; core money/ExchangeRateProviderFactory |
| Filter, Zeiträume & Währungen | Währungsumrechner | Converter for a date, with currency swap | Währungen > Währungsumrechner | Core | views/currency/CurrencyConverterTab |
| Filter, Zeiträume & Währungen | Indirekte Notierung | Displays rates as an indirect quotation | Einstellungen > Darstellung | Client | PresentationPreferencePage |
| Filter, Zeiträume & Währungen | Suche/Schnellsuche | Search fields in lists; "Fokus Suchleiste" | Ctrl+F style | Client | FocusSearchBarHandler |
| Benchmarks & Vergleich | Benchmark-Datenreihen | Securities as benchmark ([b]Security) in the performance chart and widgets | Diagramm > Benchmark hinzufügen | Core | dataseries/DataSeries SECURITY_BENCHMARK; core SecurityIndex/PerformanceIndex.forSecurity |
| Benchmarks & Vergleich | Verbraucherpreisindex (Inflation) | CPI as a comparison series | Performance-Diagramm | Core | core ConsumerPriceIndex, PerformanceIndex.forConsumerPriceIndex |
| Benchmarks & Vergleich | Vergleich Konten/Depots/Filter/Kategorien | Per-entity series, with or without taxes, depot+account | Datenreihe hinzufügen | Core | DataSeries.Type (PORTFOLIO_PLUS_ACCOUNT, *_PRETAX, CLIENT_FILTER, CLASSIFICATION) |
| Benchmarks & Vergleich | Überrendite (Excess Return) | Heatmap of the difference vs. a benchmark | Heatmap widget | Client | heatmap/ExcessReturnDataSeriesConfig, ExcessReturnOperator |
| Ansicht & Personalisierung | Spalten ein-/ausblenden/umbenennen/sortieren | Column configuration in all tables (reset, rename, move) | Spalten menu | Client | util/viewers/ShowHideColumnHelper, ColumnViewerSorter |
| Ansicht & Personalisierung | Diskreter Modus | Hides amounts (privacy) | Ansicht > Optionen > Diskreter Modus; palette | Client | handlers/ActivateDiscreetModeHandler |
| Ansicht & Personalisierung | Startansicht | Starts with the current or last view | Ansicht > Optionen | Client | SetCurrentViewAsInitialViewHandler, OpenWithLastViewHandler |
| Ansicht & Personalisierung | Seitenleiste ein/aus | Toggles the navigation sidebar | Ansicht > Optionen | Client | ShowHideSidebarHandler |
| Ansicht & Personalisierung | Informationsbereich (Pane) | Detail pane below the lists with tabs | all list views | Client | editor/InformationPane, views/panes/* |
| Ansicht & Personalisierung | Befehlspalette | Quick search for views, transactions, new elements, bookmarks and actions | Ctrl+3 / palette | Client | dialogs/palette/CommandPalettePopup and *Elements |
| Ansicht & Personalisierung | Theme Hell/Dunkel | Light, dark or automatic, font size, color scheme for positive/negative values | Einstellungen > Theme | Client | preferences/ThemePreferencePage, theme/*, util/ValueColorScheme |
| Ansicht & Personalisierung | Sprache & Format | UI language, locale for number/date formats, first day of week | Einstellungen > Sprache | Client [Desktop: ini file] | LanguagePreferencePage |
| Ansicht & Personalisierung | Nachkommastellen | Decimal places for prices and shares | Einstellungen > Formatierung | Mixed | FormattingPreferencePage; core money/Values |
| Ansicht & Personalisierung | Wertpapiername-Präfix | Display of the security name (with ticker/ISIN prefix) | Formatierung | Core | core SecurityNameConfig |
| Ansicht & Personalisierung | Währungscode / p.a. anzeigen | Presentation options | Einstellungen > Darstellung | Client | PresentationPreferencePage |
| Ansicht & Personalisierung | Doppelklick zum Editieren | Edit mode in tables | Einstellungen > Allgemein | Client | GeneralPreferencePage |
| Ansicht & Personalisierung | Diagramm-Werkzeuge | Crosshair, distance measurement, zoom/pan, save chart as image | chart context menu | Client | util/chart/ChartToolsManager, CrosshairTool, MeasurementTool, ChartContextMenu |
| Ansicht & Personalisierung | Tooltips & Info | Info tooltips on values (explanation of calculations) | many | Client | util/InfoToolTip |
| Ansicht & Personalisierung | Einstellungen neben Datei speichern | View settings stored next to the file instead of in the workspace | Einstellungen > Allgemein | Client | GeneralPreferencePage, editor/ClientInput |
| Einstellungen & Sonstiges | Handelskalender ansehen | Holiday calendars of the exchanges per year | Einstellungen > Kalender | Core | CalendarPreferencePage; core util/TradeCalendarManager |
| Einstellungen & Sonstiges | Proxy | HTTP proxy host/port | Einstellungen > Proxy | Client [Desktop] | ProxyPreferencePage, addons/ProxyAddon |
| Einstellungen & Sonstiges | Experimentelle Funktionen | Enables feature flags | Einstellungen > Experimentell | Client | ExperimentsPreferencePage, Experiments |
| Einstellungen & Sonstiges | REST-API / MCP-Server | Local REST API with token management, client pairing, approval dialog, MCP URL | Einstellungen > REST-API | Core (rest bundle) + Client (UI) [Desktop-specific] | RestApiPreferencePage, addons/RestApiAddon, dialogs/ApiAccessApprovalDialog; name.abuchen.portfolio.rest/* |
| Einstellungen & Sonstiges | Fehlerprotokoll | Shows, saves and clears the error log | Hilfe | Client | views/ExceptionView, SaveErrorLogHandler, log/* |
| Einstellungen & Sonstiges | Debug-Datei Wertpapier | Exports one security with prices as a debug file | Werkzeuge | Client | handlers/tools/CreateSingleSecurityDebugFileHandler |
| Einstellungen & Sonstiges | Hilfe-Links | Manual, forum, how-tos, changelog, new & noteworthy, GitHub, report an issue | Hilfe | n/a | Application.e4xmi |
| Einstellungen & Sonstiges | Über / Installationsdetails | About dialog with contributors and software list | Hilfe > Über | n/a | dialogs/AboutDialog |
| Einstellungen & Sonstiges | GUI zurücksetzen | Deletes the persisted UI state | Hilfe > Debug | Client [Desktop] | ForceClearPersistedStateHandler |
| Einstellungen & Sonstiges | Updates | Update check, stable/beta channel, check on startup, update indicator | Hilfe > Nach Aktualisierungen suchen; Einstellungen > Updates | Client [Desktop] | update/*, UpdateHandler, UpdatePreferencePage |

---

## 3. Dashboard widget types (`views/dashboard/WidgetFactory.java`)

Group labels: Allgemein = LabelCommon, Vermögensaufstellung, Performance, Risikokennzahlen, Erträge, Trades. Logic: "Core" means the value is a direct read of a core object (PerformanceIndex/ClientPerformanceSnapshot/Risk). "Mixed" means meaningful aggregation happens inside the widget.

**Allgemein**
- HEADING – Überschrift – n/a
- DESCRIPTION – Beschreibung (free text) – n/a
- CURRENT_DATE – Aktuelles Datum – n/a
- COLLAPSIBLE_SECTION – Klappbarer Abschnitt – n/a (Client UI)
- VERTICAL_SPACEER – Vertikaler Abstandshalter – n/a
- EXCHANGE_RATE – Wechselkurs (rate plus change in period) – Core (ExchangeRateTimeSeries)
- ACTIVITY_CHART – Handelsaktivität (bar chart of buys/sells per month: count or sum) – Client (ActivityWidget, 459 LOC)
- LIMIT_EXCEEDED – Wertpapiere: Limit überschritten – Mixed (lists/LimitExceededWidget; core LimitPrice)
- FOLLOW_UP – Wertpapiere: Termin erreicht – Mixed (lists/FollowUpWidget)
- EVENT_LIST – Wertpapiere: Ereignisse (events from date X, filter by type/securities) – Mixed (lists/EventListWidget)
- LATEST_SECURITY_PRICE – Wertpapier: letzter Kurs – Core (series lambda in WidgetFactory)
- DISTANCE_TO_ATH – Wertpapier: Abstand vom ATH – Core (math/AllTimeHigh)
- WEBSITE – Website (embedded browser) – Client [Desktop-ish; iframe in web] (BrowserWidget)

**Vermögensaufstellung**
- TOTAL_SUM – Gesamtsumme – Core (PerformanceIndex totals)
- ABSOLUTE_CHANGE – Absolute Veränderung – Core
- DELTA – Delta (im Berichtszeitraum) – Core
- ABSOLUTE_DELTA – Delta (seit der ersten Buchung) – Core
- SAVINGS – Performanceneutrale Bewegungen – Core
- MONTHLY_PN_TRANSFERS – Monatliche performanceneutrale Bewegungen – Mixed (MonthlyPNTransfersWidget averages per month)
- INVESTED_CAPITAL – Investiertes Kapital (im Berichtszeitraum) – Core
- ABSOLUTE_INVESTED_CAPITAL – Investiertes Kapital (seit der ersten Buchung) – Core
- FIRE – FIRE-Berechnung (FIRE number, savings rate, estimated return → FIRE date) – Client (FIREWidget, 875 LOC, no core calc)
- RATIO – Verhältnis (ratio of two series) – Mixed (RatioWidget)
- ALL_TIME_HIGH – Allzeit-Höchststand – Mixed (lambda in WidgetFactory)
- ASSET_CHART – Vermögensaufstellung – Diagramm – Mixed (ChartWidget + StatementOfAssetsSeriesBuilder)
- HOLDINGS_CHART – Vermögensaufstellung – Bestand (pie) – Core (charts/HoldingsChartWidget, ClientSnapshot)
- CLIENT_DATA_SERIES_CHART – Abgeleitete Datenreihen – Mixed (charts/ClientDataSeriesChartWidget)
- TAXONOMY_CHART – Klassifizierungen (pie/donut) – Mixed (charts/TaxonomyChartWidget via TaxonomyModel)
- REBALANCING_TARGET_CHART – Klassifizierungen: Soll-Wert (pie of targets) – Mixed (RebalancingTargetChartWidget)
- REBALANCING_CHART – Ist-Zuweisung vs. Soll-Zuweisung (bars) – Mixed (RebalancingChartWidget, TaxonomyModel)

**Performance**
- TTWROR – TTWROR (kumulativ) – Core
- TTWROR_ANNUALIZED – TTWROR (annualisiert) – Core
- IRR – Interner Zinsfuß (IZF) – Core
- CALCULATION – Performance-Berechnung (compact waterfall) – Core (ClientPerformanceSnapshot; layout in PerformanceCalculationWidget)
- PERFORMANCE_TOP_CONTRIBUTORS – Top Contributors (Wert) – Mixed
- PERFORMANCE_TOP_CONTRIBUTORS_RETURN – Top Performer (TTWROR) – Mixed
- CHART – Performance-Diagramm – Mixed (ChartWidget + PerformanceChartSeriesBuilder)
- HEATMAP – Monatsrenditen in einer Heatmap – Mixed (PerformanceHeatmapWidget, HeatmapModel)
- HEATMAP_YEARLY – Jahresrenditen in einer Heatmap – Mixed
- PORTFOLIO_TAX_RATE – Portfolio-Steuerquote – Mixed
- PORTFOLIO_FEE_RATE – Portfolio-Gebührenquote – Mixed

**Risikokennzahlen**
- MAXDRAWDOWN – Maximaler Drawdown – Core (Risk.Drawdown)
- CURRENT_DRAWDOWN – Aktueller Drawdown – Mixed (computed in WidgetFactory lambda)
- MAXDRAWDOWNDURATION – Maximale Drawdown Duration – Core
- DRAWDOWN_CHART – Drawdown-Diagramm – Mixed (charts/DrawdownChartWidget)
- VOLATILITY – Volatilität – Core
- ANNUALIZED_VOLATILITY – Volatilität (annualisiert) – Core
- SHARPE_RATIO – Sharpe ratio – Mixed (formula in WidgetFactory using the risk-free rate)
- SEMIVOLATILITY – Semivolatilität – Core

**Erträge**
- EARNINGS – Übersicht der Transaktionen (list of earnings in the period) – Mixed (earnings/EarningsListWidget)
- HEATMAP_EARNINGS – Monatliche Erträge (heatmap) – Client (EarningsHeatmapWidget via PaymentsViewModel)
- DIVIDEND_EVENT_LIST – Anstehende Dividenden – Mixed (DividendListWidget)
- EARNINGS_PER_YEAR_CHART – Erträge pro Jahr – Client (EarningsChartWidget/PaymentsViewModel)
- EARNINGS_PER_QUARTER_CHART – Erträge pro Quartal – Client
- EARNINGS_PER_MONTH_CHART – Erträge pro Monat – Client
- EARNINGS_BY_TAXONOMY – Erträge nach Klassifikation – Client (EarningsByTaxonomyChartWidget)

**Trades**
- TRADES_BASIC_STATISTICS – Anzahl Trades (mit Gewinn/mit Verlust) – Core (TradeCollector)
- TRADES_PROFIT_LOSS – Trades Gewinn/Verlust – Core
- TRADES_AVERAGE_HOLDING_PERIOD – Mittlere Haltedauer – Mixed (averaging in widget)
- TRADES_TURNOVER_RATIO – Portfolio Turnover Rate – Mixed (lambda)
- HEATMAP_INVESTMENTS – Monatliche Investitionen – Client (InvestmentHeatmapWidget)
- HEATMAP_TAXES – Monatliche Steuern – Client (CostHeatmapWidget)
- HEATMAP_FEES – Monatliche Gebühren – Client (CostHeatmapWidget)

**Widget config options (shared)**
- Reporting period (or dashboard period), data series, benchmark, client filter, taxonomy, cost method, gross/net, earning type, start year, chart height, Y-axis, colored value, count (top N), sorting, heatmap ornament/color scheme/average, excess-return operator, label, URL, risk-free rate.
- Classes: views/dashboard/*Config.java, heatmap/*Config, earnings/*Config.

---

## 4. Transaction types and entry dialogs

**Core model types**
- AccountTransaction.Type: DEPOSIT (Einlage), REMOVAL (Entnahme), INTEREST (Zinsen), INTEREST_CHARGE (Zinsbelastung), DIVIDENDS (Dividende), FEES (Gebühren), FEES_REFUND (Gebührenerstattung), TAXES (Steuern), TAX_REFUND (Steuerrückerstattung), BUY/SELL (account side of a buy/sell), TRANSFER_IN/TRANSFER_OUT (account side of a transfer).
- PortfolioTransaction.Type: BUY (Kauf), SELL (Verkauf), TRANSFER_IN/TRANSFER_OUT (Wertpapierumbuchung), DELIVERY_INBOUND (Einlieferung), DELIVERY_OUTBOUND (Auslieferung).
- Compound entries (core): BuySellEntry, AccountTransferEntry, PortfolioTransferEntry (CrossEntry).
- InvestmentPlan.Type: PURCHASE_OR_DELIVERY, DEPOSIT, REMOVAL, INTEREST.
- SecurityEvent.Type: STOCK_SPLIT, NOTE (custom event), DIVIDEND_PAYMENT (online dividend events).

**Entry dialogs** (`dialogs/transactions`, all launched via `NewTransactionMenuContribution` / `OpenDialogAction`, context menus and the command palette)

| Dialog | Types | UI-side model (logic) |
|---|---|---|
| SecurityTransactionDialog | Kauf, Verkauf, Einlieferung, Auslieferung | BuySellModel, SecurityDeliveryModel, AbstractSecurityTransactionModel (667 LOC: gross/net, fx, fees/taxes, shares × price consistency) → Mixed |
| AccountTransactionDialog | Dividende, Einlage, Entnahme, Zinsen, Zinsbelastung, Gebühren, Gebührenerstattung, Steuern, Steuerrückerstattung | AccountTransactionModel (746 LOC: dividend per share, fx, ex-date, shares on date) → Mixed |
| AccountTransferDialog | Umbuchung zwischen Konten (inkl. Fremdwährung) | AccountTransferModel → Mixed |
| SecurityTransferDialog | Wertpapierumbuchung zwischen Depots | SecurityTransferModel → Mixed |
| InvestmentPlanDialog | Sparplan (Kauf/Einlieferung, Einlage, Entnahme, Zinsen) | InvestmentPlanModel → Mixed |
| SecurityPriceDialog | single historical price | Core |
| CustomEventWizard | Ereignis on security | Core |
| StockSplitWizard | Aktiensplit (adjust transactions and prices) | StockSplitModel → Client |

**Post-hoc transformations**
- views/actions: ConvertBuySellToDelivery, ConvertDeliveryToBuySell, ConvertTransferToDepositRemoval, RevertBuySell, RevertDelivery, RevertDepositRemoval, RevertInterest, RevertTransfer, CreateRemovalForDividend. All are Client.
- Also available: duplicate a transaction (MenuDuplicateTransaction), edit, delete, and inline type change (TransactionTypeEditingSupport).

---

## 5. Desktop-only or of limited use in a web app (still listed)

- **[Desktop] Software-Updates:** update check, stable/beta channel, startup check, update indicator, Windows uninstall registry (update/*, UpdatePreferencePage, UpdateHandler).
- **[Desktop] Proxy settings:** ProxyPreferencePage, ProxyAddon. A server would configure this centrally.
- **[Desktop] Language via ini file:** LanguagePreferencePage writes the eclipse .ini (MsgErrorSavingIniFile). A web app would use per-user locale.
- **[Desktop] GUI zurücksetzen / persisted e4 state:** ForceClearPersistedStateHandler, PartPersistedState.
- **[Desktop] OS integration:** OSXStartupAddon (macOS open-file events), UnityDesktopHelper (Linux), FlatpakDocumentPortal, DesktopAPI (open browser), CopyMenuToNewWindowAddon, StartupAddon.
- **[Desktop] File-system concepts:** recent files, "Einstellungen neben Datei speichern", backup directory, auto-save interval, Speichern unter (file formats/encryption), Alle speichern, multiple file tabs, drag & drop of files from the OS, PDF/CSV import via file dialogs. In a web app this becomes upload/download plus server-side persistence.
- **[Desktop] SWT vs. Browser chart library switch:** PrefLabelUseSWTChartLibrary; *SWT/*Browser chart variants, EmbeddedBrowser.
- **[Desktop] Embedded Website widget:** BrowserWidget becomes an iframe on the web.
- **[Desktop] Local REST API / MCP server with pairing and approval dialog:** RestApiAddon, ApiAccessApprovalDialog. A web server is already an API.
- **[Desktop] PP-ID OAuth login via system browser:** OAuthHelper, LoginButton. The concept survives, the flow changes.
- **[Desktop] Debug tools:** PDF text extraction, diff, anonymization, single-security debug file, raw-response dialog, "Debug: Import text from PDF", BrowserTestView, error log view/save. These are developer support functions.
- **[Desktop] Help menu links, About dialog, Welcome page with mobile-app QR code.**
- **[Desktop-ish] Theme/font-size settings:** CSS theme engine. The web uses its own theming.
- **[Desktop-ish] Keyboard-driven command palette, sidebar show/hide, "Startansicht" options:** these translate to web routing and UI.
