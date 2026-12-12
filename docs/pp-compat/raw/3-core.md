# 3 - PP core capability inventory (name.abuchen.portfolio)

Source: /home/user/research/pp, master = bundle version 0.91.1-SNAPSHOT (Folio embeds 0.91.0, so this is near-identical).
Core path: `name.abuchen.portfolio/src/name/abuchen/portfolio/` (packages: model 54 classes, snapshot 61, datatransfer 182, online 73, money 25, checks 29, math 8, util 35, oauth 10, json 6, events 4).
File format version: `Client.CURRENT_VERSION = 70`.

Key counts: **145 PDF extractors**, **25 quote feeds** (+1 dividend feed, 8 search providers, 3 exchange-rate providers), **12 account tx types + 6 portfolio tx types** (5 cross-entry kinds), **17 consistency checks** (9 report issues with quick fixes, 8 fix silently).

---

## 1. Capability inventory

### 1.1 Data model (model/*)

- **Client**: the whole portfolio file: base currency, securities, watchlists, accounts, portfolios, investment plans, taxonomies, dashboards, properties map and settings. `model/Client`
- **Security**: an instrument (stock, ETF, crypto, index, CPI, FX pair) with master data, price history, latest quote, events, attributes, feed config and a retired flag. `model/Security`
- **Exchange-rate security**: a security that has `targetCurrencyCode` set becomes a currency pair, and the FX provider can use it. `Security.isExchangeRate()`
- **SecurityPrice / LatestSecurityPrice**: one historical close (date, value), plus a latest quote that also carries high, low and volume. `model/SecurityPrice`, `LatestSecurityPrice`
- **SecurityEvent**: a dated event on a security. Types: `STOCK_SPLIT`, `NOTE` (the only type users can edit), `DIVIDEND_PAYMENT` (a `DividendEvent` with payment date and amount, filled by a dividend feed). `model/SecurityEvent`
- **SecurityProperty**: a type/name/value pair for feed settings (`FEED`) or a market symbol (`MARKET`, deprecated). `model/SecurityProperty`
- **Account**: a cash account in one currency, with note, retired flag, attributes and account transactions. `model/Account`
- **Portfolio** (Depot): a securities account with a reference cash account, note, retired flag, attributes and portfolio transactions. `model/Portfolio`
- **Transaction** (abstract): uuid, datetime, currency, amount, security, shares, note, source (import origin), units, crossEntry, updatedAt. `model/Transaction`
- **Transaction.Unit**: the breakdown of a transaction into `GROSS_VALUE`, `TAX` and `FEE`. Each unit has an amount and can carry a forex amount and exchange rate. `Transaction.Unit`
- **AccountTransaction**: 12 types: DEPOSIT, REMOVAL, INTEREST, INTEREST_CHARGE, DIVIDENDS, FEES, FEES_REFUND, TAXES, TAX_REFUND, BUY, SELL, TRANSFER_IN, TRANSFER_OUT. Extra field: `exDate` (only for transactions that have a security). Each type has an isDebit flag. `model/AccountTransaction`
- **PortfolioTransaction**: 6 types: BUY, SELL, TRANSFER_IN, TRANSFER_OUT, DELIVERY_INBOUND, DELIVERY_OUTBOUND. Each type has an isPurchase flag. `model/PortfolioTransaction`
- **CrossEntry kinds**: BuySellEntry (portfolio tx + account tx), AccountTransferEntry (cash between accounts, can be forex), PortfolioTransferEntry (shares between portfolios). Deliveries and plain account transactions have no cross entry. `model/BuySellEntry`, `AccountTransferEntry`, `PortfolioTransferEntry`, `CrossEntry`
- **TransactionPair**: an (owner, transaction) tuple, used everywhere in snapshots and imports. `model/TransactionPair`
- **InvestmentPlan** (Sparplan): 4 types: PURCHASE_OR_DELIVERY, DEPOSIT, REMOVAL, INTEREST. Settings: start, interval (1-99 = months, 101-199 = weeks), amount, fees, taxes, autoGenerate. It generates its own transactions (`generateTransactions`, `getDateOfNextTransactionToBeGenerated`) and respects the trade calendar. `model/InvestmentPlan`
- **Watchlist**: a named list of securities. `model/Watchlist`
- **Taxonomy / Classification / Assignment**: a hierarchical classification with weights (in basis points, 10000 = 100%), colours, rank and description. Assignments link a security or account to a classification with a weight, so one position can be split partially across classifications. `model/Taxonomy`, `Classification`
- **Rebalancing flag**: a per-vehicle "used for rebalancing" flag, stored in the root classification's data map. `Taxonomy.isUsedForRebalancing`
- **TaxonomyTemplate**: 8 built-in templates: assetclasses, industry-gics, industry-gics-1st-level, industry-simple, kommer, regions, regions-msci, security-type. `model/TaxonomyTemplate`
- **TaxonomyJSONImporter / TaxonomyJSONExporter**: import and export a taxonomy (structure and assignments) as JSON, with a change report. `model/TaxonomyJSON*`
- **AttributeType / Attributes**: user-defined custom fields on Security, Account, Portfolio or InvestmentPlan. Converters: String, LimitPrice, Amount, AmountPlain, Quote, Share, Percent, PercentPlain, Date, Boolean, Bookmark(URL), Image(logo). `model/AttributeType`
- **Default attribute types**: logo (for each target), ter, aum, vendor, acquisitionFee, managementFee. `ClientSettings.addDefaultAttributeTypes`
- **LimitPrice**: a limit attribute value (operator `>=`, `<=`, `>`, `<` plus a value). It can tell whether a price exceeds the limit and how far away the price is. `model/LimitPrice`
- **LimitPriceSettings**: display options for limits (show relative or absolute difference, colours). `model/LimitPriceSettings`
- **Dashboard**: id, name, a configuration map, and columns (each with a weight) that hold widgets (type, label, config map). `Dashboard.Config` lists 36 config keys, for example REPORTING_PERIOD, DATA_SERIES, CLIENT_FILTER, TAXONOMY, COST_METHOD and FIRE_*. `model/Dashboard`
- **ClientSettings**: holds bookmarks, attribute types and configuration sets. `model/ClientSettings`
- **Bookmark**: a label plus a URL pattern with placeholders such as `{isin}`, `{tickerSymbol}`, `{tickerSymbolPrefix}` and `{name}`. There are 18 default bookmarks (Yahoo, onvista, justETF and others). `model/Bookmark`
- **ConfigurationSet**: generic named config lists keyed by string. Well-known keys: `client-filter-definitions`, `client-filter-selection`, `reporting-periods`. The UI also stores view and column settings here. `model/ConfigurationSet`
- **Client properties**: a free-form string map. Typed helper keys: `risk-free-rate-of-return` and `security-name-config` (show NONE, ISIN, TICKER or WKN after the name). `model/ClientProperties`, `SecurityNameConfig`
- **CostMethod**: FIFO or MOVING_AVERAGE. **TaxesAndFees**: INCLUDED or NOT_INCLUDED. `model/CostMethod`, `TaxesAndFees`
- **Exchange**: id, name and display format for markets, used by search and MIC labels. `model/Exchange`, `online/impl/MarketIdentifierCodes`
- **ConsumerPriceIndex**: legacy stored CPI list (deprecated 2019). CPI is now an ordinary security fed by EurostatHICP. `model/ConsumerPriceIndex`
- **ImageManager**: decodes the logo attribute (an embedded data URI image, max 64px). It uses SWT `Image`, so it is not usable headless. `model/ImageManager`

### 1.2 Calculations (snapshot/*, math/*)

- **ClientSnapshot**: the value of the whole client at one date: accounts, portfolios, joint portfolio, monetary assets, asset positions, group by taxonomy. `snapshot/ClientSnapshot`
- **PortfolioSnapshot / AccountSnapshot / SecurityPosition**: holdings (shares × price) at a date, and merged snapshots. `snapshot/PortfolioSnapshot`, `AccountSnapshot`, `SecurityPosition`
- **AssetPosition / AssetCategory / GroupByTaxonomy**: the statement of assets (Vermögensaufstellung) grouped by taxonomy, including partial weights and the unassigned category. `snapshot/GroupByTaxonomy`
- **ClientSnapshotIterator**: computes valuations day by day, incrementally. `snapshot/ClientSnapshotIterator`
- **PerformanceIndex** (TTWROR series). Daily arrays of: dates, totals, inbound/outbound transferals, taxes, dividends, fees, interest, interestCharge, buys, sells, accumulated %, delta %. Also final cumulative and annualised TTWROR, IRR, drawdown, volatility, performance(interval), and CSV export. `snapshot/PerformanceIndex`
- **PerformanceIndex factories**: forClient, forAccount, forPortfolio, forPortfolioPlusAccount, forClassification, forInvestment (one security, total return), and forSecurity (a security as a benchmark, price-only). `ClientIndex`, `SecurityIndex`
- **ClientPerformanceSnapshot** ("Performance > Calculation" statement). Categories: INITIAL_VALUE, CAPITAL_GAINS, REALIZED_CAPITAL_GAINS, EARNINGS, FEES, TAXES, CURRENCY_GAINS, TRANSFERS, FINAL_VALUE. Each category has positions (label, security, value, forex gain, trail). Also lists of earnings, fees and taxes transactions, IRR, absolute performance and portfolio tax/fee rate. It runs in FIFO or moving-average mode. `snapshot/ClientPerformanceSnapshot`
- **LazySecurityPerformanceSnapshot / Record** ("Securities performance" table). Per security:
  - IRR, TTWROR, TTWROR p.a., drawdown, volatility
  - delta, delta %, market value, opening value
  - quote, quote in term currency, latest price
  - cost (FIFO/MA, with or without taxes and fees), cost per share
  - capital gains on holdings, realized and unrealized capital gains (each with a forex part)
  - fees, taxes, shares held
  - sum of dividends, dividend event count, last dividend payment, dividend periodicity
  - rate of return per year (dividend yield), total rate of return incl. dividends
  - calculation line items and `explain(key)` trails
  
  `snapshot/security/*`
- **Calculation building blocks**: CostCalculation (FIFO and moving average), CapitalGainsCalculation (FIFO), CapitalGainsCalculationMovingAverage, DeltaCalculation, DividendCalculation (with periodicity), IRRCalculation, SharesHeldCalculation. `snapshot/security/*`
- **Trails**: drill-down explanations of how a value was computed ("explain this number"). `snapshot/trail/*`
- **TradeCollector / Trade**: builds trades from portfolio transactions. Grouping is COMBINED or PER_LOT. Each trade has start, end, shares, entry and exit value (FIFO and moving average, with or without taxes and fees), P/L, holding period, IRR, return, and closed/loss/gross-loss flags. Short trades are supported (`isLong`). `snapshot/trades/*`
- **TradeTotals / TradesGroupedByTaxonomy / TradeCategory**: trade statistics and trades grouped by taxonomy, using weighted assignments. `snapshot/trades/*`
- **Risk.Drawdown**: max drawdown, interval of max drawdown, max drawdown duration, longest recovery time. `math/Risk`
- **Risk.Volatility**: standard deviation (plain and annualised), semi-deviation, expected semi-deviation. `math/Risk`
- **IRR**: money-weighted IRR (Newton goal seek) for client, portfolio or security. `math/IRR`, `snapshot/ClientIRRYield`
- **AllTimeHigh**: all-time high and low (with dates) over an interval, and the distance from the ATH. `math/AllTimeHigh`
- **Rebalancer**: a linear-constraint solver that turns target amounts into per-vehicle amounts (FixedSumRebalancer). Only the UI's TaxonomyModel uses it, and the rebalancing view logic itself is UI. `math/Rebalancer`
- **Apportionment**: splits an amount into parts without rounding loss (used by weighted filters). `math/Apportionment`
- **Aggregation.Period**: WEEKLY, MONTHLY, QUARTERLY, YEARLY aggregation of index series. `snapshot/Aggregation`
- **GroupEarningsByAccount**: dividends, interest, fees and taxes summed per account. `snapshot/GroupEarningsByAccount`
- **BalanceCollector / Balance.Proposal**: the running account balance, and proposals for fixing a balance discrepancy (used by the "Troubleshoot balance" dialog). `snapshot/balance/*`
- **QuoteQualityMetrics**: how complete a price history is: expected versus actual quotes, missing intervals and unexpected intervals, based on the trade calendar. `snapshot/QuoteQualityMetrics`
- **ReportingPeriod**: 18 period types: LAST_X_DAYS, LAST_X_TRADING_DAYS, LAST_X_YEARS_Y_MONTHS, PREVIOUS_DAY, PREVIOUS_TRADING_DAY, PREVIOUS_WEEK, PREVIOUS_MONTH, PREVIOUS_QUARTER, PREVIOUS_YEAR, CURRENT_WEEK, CURRENT_MONTH, CURRENT_QUARTER, YEAR_TO_DATE, SINCE_X, FROM_X_TO_Y, YEAR_X, PAST, FUTURE. Periods are serialised as a code string (`ReportingPeriod.from(code)`). `snapshot/ReportingPeriod`
- **ClientFilter variants**:
  - PortfolioClientFilter: a selection of portfolios and accounts, now with ownership weights (for example a 50% share of a joint account).
  - ClientClassificationFilter: one classification, with partial weights.
  - ClientSecurityFilter: only some securities.
  - ClientTransactionFilter: cut transactions at a given transaction, used for moving-average cost per trade.
  - WithoutTaxesFilter: pre-tax view.
  - EmptyFilter.
  
  All are built on ReadOnlyClient, ReadOnlyAccount and ReadOnlyPortfolio. `snapshot/filter/*`
- **Currency conversion**: CurrencyConverter(Impl) with a term currency, ExchangeRateProviderFactory, ExchangeRateTimeSeries (chained and inverse series). `money/*`
- **Exchange-rate providers** (3): ECBExchangeRateProvider (ECB euro reference rates, downloaded and cached, ~30 currencies), FixedExchangeRateProvider (fixed legacy euro conversions such as DEM and FRF, plus fixed sub-units), SecurityBasedExchangeRateProvider (user securities that have a target currency). `money/impl/*`
- **Inflation / CPI**: there is no dedicated calculation. CPI is a security with the EUROSTATHICP feed and is used as a benchmark data series (via SecurityIndex). `online/impl/EurostatHICPQuoteFeed`
- **InterestRateToSecurityPricesConverter**: turns an interest-rate series (for example from ECB) into a synthetic price index (act/360 and similar conventions). The ECB Data Portal feed uses it. `online/InterestRateToSecurityPricesConverter`
- **Trade calendars**: holiday calendars that decide trading days: default, de, nyse, lse, euronext, six, vse, asx, tsx, ibov, bist, sse, ise (Tel Aviv), MICEX-RTS, empty, first-of-the-month, minimum. `util/TradeCalendarManager`, `Holiday*`
- **QuoteFromTransactionExtractor**: creates price history from buy and sell prices when no feed exists. `util/QuoteFromTransactionExtractor`

### 1.3 Importers / exporters (datatransfer/*)

- **Extractor framework**: an `Extractor` interface returns `Item`s: TransactionItem, BuySellEntryItem, AccountTransferItem, PortfolioTransferItem, SecurityItem, SecurityUpdateItem, SecurityPriceItem, SkippedItem. `datatransfer/Extractor`
- **ImportAction pipeline**: CheckCurrencies, CheckForexGrossValue, CheckSecurityRelatedValues, CheckTransactionDate, CheckValidTypes, DetectDuplicates and InsertAction validate items, then insert them into the client. SecurityCache matches existing securities by ISIN, WKN, ticker or name. `datatransfer/actions/*`, `SecurityCache`
- **PDF import**: **145 bank/broker extractors**, all registered in `PDFImportAssistant`. They are built on `AbstractPDFExtractor` and a regex DSL (`PDFParser`: DocumentType → Block → Transaction → Section, plus DocumentContext). Text comes from PDFBox through the pdfbox1/pdfbox3 bundles (`PDFInputFile`). There is also a "PDF text" debug and import path. `datatransfer/pdf/*`
  - Full list of extractors: ABNAMROGroup, AJBellSecuritiesLimited, AdvanziaBank, AkfBank, AlpacCapital, Alpian, ApoBank, ArkeaDirectBank, AudiBank, AustrianAnadiBank, AvivaPLC, AyvensBank, BSDEX, BaaderBank, BBVA, Bank11, Bank99, BankSLM, BarclaysBankIreland, BasellandschaftlicheKB, BawagAG, Bigbank, Bison, BondoraCapital, BourseDirect, BoursoBank, Bundesschatz, C24Bank, CetesDirecto, Chase, Comdirect, CommSec, Commerzbank, Computershare, Consorsbank, CreditMutuel, CreditSuisseAG, Crowdestor, DAB, DADATBankenhaus, DZBankGruppe, DebitumInvestments, Degiro, DekaBank, DeutscheBank, DirectaSim, Direkt1822Bank, Dkb, DreiBankenEDV, ETrade, EasyBankAG, Ebase, ErsteBank, EstateGuru, FILFondbank, FidelityInternational, FinTechGroupBank(flatex), FindependentAG, FinecoBank, Firstrade, FondsdepotBank, FordMoney, FreiburgerKB, GenoBroker, Ginmon, GladbacherBank, HargreavesLansdown, HelloBank, HypothekarbankLenzburg, INGDiBa, JTDirektbank, KBCGroup, KFintech, KeytradeBank, LGTBank, LibertyVorsorge, LiechtensteinischeLB, LimeTrading, MLPBanking, MeDirectBank, MerkurPrivatBank, ModenaEstonia, MorganStanley, N26, NIBCBank, NeonSwitzerland, NordaxBank, NordLB, OldenburgischeLB, Onvista, OpenBank, OrangeBank, Pictet, Postbank, Postfinance, Questrade, QuirinBank, RaiffeisenBankgruppe, RaisinBank, Relai, RenaultBank, Revolut, Robinhood, SBroker, SantanderConsumer, SaxoBank, SberbankEurope, ScalableCapital, Schelhammer, Schwab, ScorePriority, ScotiaCapital, SelfWealth, Simpel, Solarisbank, StGallerKB, Stakeshop, Sunrise, SuresseDirekt, SutorBank, SwisscardAECS, Swissquote, Sydbank, Targobank, ThurgauerKB, TigerBrokers, TradeRepublic, TradegateAG, Trading212, Twino, UBS, UmweltbankAG, Unicredit, Upvest, VBankAG, VDKBank, VZVermoegenszentrum, VanguardEurope, VolksbankWien, VolkswagenBank, WealthsimpleInvestments, Weberbank, WirBank, WitheBox, ZuercherKB.
- **CSV import**: `CSVImporter` (delimiter, encoding, skip lines, header, column mapping, value formats) with 5 import types:
  1. Account transactions: date, time, ISIN, ticker, WKN, value, currency, type, name, shares, note, taxes, fees, account, 2nd account, portfolio, gross, gross currency, exchange rate.
  2. Portfolio transactions: like account transactions, plus fees, taxes and a 2nd portfolio.
  3. Securities (master data plus an optional quote and date, plus any custom attribute columns).
  4. Historical quotes (date, close).
  5. Portfolio (Depotauszug: creates deliveries for current holdings).
  
  `datatransfer/csv/*`
- **CSV import templates**: `CSVConfigManager` with 9 built-in templates (comdirect x2, Consorsbank watchlist, Deutsche Bank, ebase, Finpension, Gratisbroker, Targobank, Scalable Capital). Users can save their own templates. `csv-config.json`
- **Other file importers**: Interactive Brokers Flex Query XML (`ibflex/IBFlexStatementExtractor`), Trade Republic CSV including dividend-correction matching (`traderepublic/TradeRepublicCSVExtractor`), XTB CSV (`xtb/XTBCSVExtractor`).
- **CSV export**: account transactions, portfolio transactions, security master data, prices for one or many securities, merged prices (optionally currency-converted), and the special VINIS-App format. `csv/exporter/CSVExporter`, `VINISExporter`
- **JSON export of transactions**: `json/JClient`, `JTransaction` (Gson). The UI uses it to copy transactions as JSON. There is no JSON importer for transactions; the only JSON import is for taxonomies.
- **Online uploaders**: DivvyDiary portfolio upload (`online/impl/DivvyDiaryUploader`) and MyDividends24 upload (`MyDividends24Uploader`). Both need a user API key.

### 1.4 Online services (online/*)

- **25 QuoteFeed implementations**, registered via META-INF/services (ID - name):
  - Built-in and generic: Manual (none), PP (Portfolio Performance built-in, needs a PP account login via OAuth), YAHOO (Yahoo Finance), YAHOO-ADJUSTEDCLOSE, GENERIC_HTML_TABLE (HTML table scraping from a URL), GENERIC-JSON (JSON path on a URL), CREDITSUISSE_HTML_TABLE, SIFTING.
  - Commercial data APIs: ALPHAVANTAGE, EODHISTORICALDATA, FINNHUB-CANDLE, TWELVEDATA, LEEWAY (PWP Leeway), QUANDL-DATASETS, PORTFOLIO-REPORT.
  - Crypto exchanges: COINGECKO, BINANCE (spot), BINANCEUSDSMFUTURE, BITFINEX, KRAKEN, MEXC.
  - Macro data: ECBSDW (ECB Data Portal), EUROSTATHICP (CPI).
  - India: AMFIINDIA, MFAPI (Indian mutual funds).
  
  Feeds offer historical and latest quotes and return raw responses (`QuoteFeedData`). The URL feeds support URL macros and iterators (`online/impl/variableurl`: date and page iterators).
- **Dividend feed** (1): DivvyDiaryDividendFeed. It loads future and past dividend events into SecurityEvent DIVIDEND_PAYMENT, which feeds the dividend calendar and event list. `online/DividendFeed`
- **SecuritySearchProvider** (8): PortfolioPerformance, Yahoo, CoinGecko, TwelveData, Finnhub, EODHistoricalData, Leeway, DivvyDiary. Results carry a SecurityType (share, fund, ETF, bond, crypto and so on), markets and exchanges. `online/SecuritySearchProvider`
- **OAuth client**: PP account login (PKCE, local callback server, token storage). This is a desktop-centric flow. `oauth/*`
- **ECBUpdater**: downloads ECB FX reference rates. `money/impl/ECBUpdater`
- **Logos**: no logo service in the core. A logo is just the `logo` attribute holding an embedded image (data URI). The UI's LogoManager renders it.

### 1.5 Persistence (model/ClientFactory, ProtobufWriter)

- **Formats** (ClientFileType): XML (XStream), XML_ID (XML with id references), XML_ZIP (compressed XML), BINARY (`.portfolio`: protobuf, compressed; schema in `model/client.proto`). `ClientFactory`
- **SaveFlags**: XML, BINARY, ID_REFERENCES, COMPRESSED, ENCRYPTED, AES128, AES256. `model/SaveFlag`
- **Encryption**: password-based AES-128 or AES-256 (CBC, PBKDF2WithHmacSHA1). Files start with the "PORTFOLIO" signature. Related calls: `isEncrypted(file)`, `load(file, password)`, `saveAs` and `exportAs` (with flags). `ClientFactory.Decryptor`
- **Model upgrade**: migrates files from older format versions on load (about 70 version steps). Protobuf `Any` extensions are kept across load and save. `ClientFactory.upgradeModel`
- **Utilities**: `ClientFactory.duplicate(client)` makes a deep copy; `setAllCurrencies` sets every currency at once.

### 1.6 Consistency checks (checks/*, "Konsistenzprüfung")

`Checker.runAll(client)` loads the checks via ServiceLoader: **17 checks**. Each one returns `Issue`s, and each issue offers `QuickFix`es.

**A. Checks that report issues and offer fixes**

| Check | Issue (user-facing) | Quick fixes |
|---|---|---|
| CrossEntryCheck: BuySellMissingSecurityIssue | Account buy/sell without a security | delete tx |
| CrossEntryCheck: MissingBuySellPortfolioIssue | Account buy/sell without its portfolio counterpart | create cross entry in portfolio X; delete |
| CrossEntryCheck: MissingBuySellAccountIssue | Portfolio buy/sell without its account counterpart | convert to delivery; create cross entry with reference account / any account; delete |
| CrossEntryCheck: MissingAccountTransferIssue | Account transfer without its counterpart | create transfer to account X; delete |
| CrossEntryCheck: MissingPortfolioTransferIssue | Portfolio transfer without its counterpart | create transfer to portfolio X; delete |
| ReferenceAccountCheck | Portfolio without a reference account | create a new reference account; assign an existing account |
| DividendsAndInterestCheck | Dividend without a security / interest with a security | convert to interest/dividend; delete |
| SharesHeldConsistencyCheck | Negative or inconsistent shares held | none (report only) |
| PortfolioTransactionWithoutSecurityCheck | Portfolio tx without a security | set security X; delete |
| MissingCurrencyCheck | Client or objects without a currency | assign EUR, CHF, USD or any other currency |
| TransactionCurrencyCheck | Tx currency missing or not matching its account or transfer | fix currency; delete |
| NegativeExchangeRateCheck | Unit with a negative exchange rate | delete tx |
| MissingTransactionDateCheck | Transaction without a date | set date to today |

**B. Checks that fix silently (they return no issues)**

- DanglingAccountsCheck: restores reference accounts that are missing from the account list.
- FixTaxRefundsCheck: removes empty securities from tax refunds.
- FixOrphanedSecurtiesCheck: adds securities that only appear in transactions to the security list.
- FixWrongTransfersCheck: repairs a TRANSFER_IN that has a BuySellEntry.
- FixDepositsWithSecurityCheck: removes the security from deposits.
- MissingUUIDCheck: assigns missing UUIDs.
- NullSecurityPricesCheck: removes null prices.
- OnlyAccountTransactionsWithSecurityCanHaveExDateCheck: clears exDate on transactions that have no security.

The desktop runs all checks after loading a file, in `ui/jobs/ConsistencyChecksJob`, and shows a dialog where the user picks the fixes.

### 1.7 Events / calendar

- **SecurityEvent DIVIDEND_PAYMENT**: comes from the DivvyDiary dividend feed (the UI's UpdateDividendsJob triggers it).
- **STOCK_SPLIT events**: the stock split wizard (UI) records them; they also come from feeds and imports.
- **NOTE events**: user custom events (UI wizard `wizards/events`).
- **There is no "calendar" calculation in core.** The dashboard EVENT_LIST and DIVIDEND_EVENT_LIST widgets and the payments views assemble events and transactions in the UI.
- **`events/*` package**: in-process change events (ChangeEvent, SecurityChangeEvent, SecurityCreatedEvent). This is internal plumbing, not a user feature.

### 1.8 Other

- **Values / Money / Quote**: fixed-point scaling. Amount = 10^2, Quote = 10^8, Share = 10^8, weights = 10^4. `money/Values` (formatting only)
- **CurrencyUnit**: a currency list with ~250 currencies and localised names. `money/CurrencyUnit`
- **DiscreetMode**: a flag that hides amounts. The core only holds the flag; it is effectively a UI feature. `money/DiscreetMode`
- **Isin validation**. `util/Isin`
- **rest bundle**: a separate `name.abuchen.portfolio.rest` bundle (a local REST API with pairing) exists in master. It is not part of the core.

---

## 2. Data model field coverage baseline

Types: money values are `long` (scaled) plus a currency code. "internal" marks bookkeeping that is not user-relevant.

| Entity | User-relevant fields (name: type) | Internal / skip |
|---|---|---|
| **Security** (16) | name: String; currencyCode: String; targetCurrencyCode: String (makes it an FX pair); note: String; isin: String; tickerSymbol: String; wkn: String; calendar: String (trade calendar id); feed: String (historical feed id); feedURL: String; latestFeed: String; latestFeedURL: String; isRetired: boolean; attributes: Attributes; events: List<SecurityEvent>; properties: List<SecurityProperty> (feed parameters, e.g. JSON paths / API symbols) | uuid, onlineId (PP search id, semi-internal), prices (separate entity), latest (separate entity), updatedAt, transient ephemeral data (feedLastUpdate etc.), deprecated type, industryClassification |
| **SecurityPrice** (2) | date: LocalDate; value: long (quote ×10^8) | - |
| **LatestSecurityPrice** (5) | date; value; high: long; low: long; volume: long | - |
| **SecurityEvent** (4+2) | date: LocalDate (ex-date for dividends); type: enum {STOCK_SPLIT, NOTE, DIVIDEND_PAYMENT}; details: String (split ratio "2:1" / note text); source: String; DividendEvent adds paymentDate: LocalDate and amount: Money | - |
| **SecurityProperty** (3) | type: enum {FEED, MARKET(deprecated)}; name: String; value: String | - |
| **Account** (5+1) | name: String; currencyCode: String; note: String; isRetired: boolean; attributes: Attributes; transactions: List<AccountTransaction> | uuid, updatedAt |
| **Portfolio** (5+1) | name: String; note: String; isRetired: boolean; referenceAccount: Account; attributes: Attributes; transactions: List<PortfolioTransaction> | uuid, updatedAt |
| **AccountTransaction** (10) | type: enum(12); dateTime: LocalDateTime; currencyCode: String; amount: long; security: Security (dividends/fees/taxes...); shares: long (dividends: shares held); note: String; source: String (import file name); units: List<Unit>; exDate: LocalDateTime | uuid, crossEntry (structural), updatedAt |
| **PortfolioTransaction** (9) | type: enum(6); dateTime: LocalDateTime; currencyCode: String; amount: long; security: Security; shares: long; note: String; source: String; units: List<Unit> | uuid, crossEntry, updatedAt |
| **Transaction.Unit** (4) | type: enum {GROSS_VALUE, TAX, FEE}; amount: Money; forex: Money (optional); exchangeRate: BigDecimal (optional) | - |
| **BuySellEntry** (4) | portfolio: Portfolio; portfolioTransaction; account: Account; accountTransaction (shares date/note/source/amount kept in sync) | - |
| **AccountTransferEntry** (4) | accountFrom; transactionFrom; accountTo; transactionTo (different currencies supported via forex unit on target) | - |
| **PortfolioTransferEntry** (4) | portfolioFrom; transactionFrom; portfolioTo; transactionTo | - |
| **InvestmentPlan** (13) | name: String; note: String; type: enum {PURCHASE_OR_DELIVERY, DEPOSIT, REMOVAL, INTEREST}; security: Security; portfolio: Portfolio; account: Account (null ⇒ delivery); attributes: Attributes; autoGenerate: boolean; start: LocalDateTime; interval: int (months <100, weeks 101-199); amount: long; fees: long; taxes: long | transactions (list of generated tx refs, derived) |
| **Watchlist** (2) | name: String; securities: List<Security> | - |
| **Taxonomy** (4) | name: String; source: String (template id); dimensions: List<String>; root: Classification | id; rebalancing-included flags live in root.data |
| **Classification** (8) | name: String; description: String; color: String (hex); parent: Classification; children: List; assignments: List<Assignment>; weight: int (target allocation, 10000=100%); rank: int (sort) | id; data: Map (e.g. portfolioClassificationKey, UI expected-returns keys) |
| **Assignment** (3) | investmentVehicle: Security or Account; weight: int (10000=100%); rank: int | data: Map |
| **AttributeType** (6) | name: String; columnLabel: String; source: String; target: Class (Security/Account/Portfolio/InvestmentPlan); type: Class (String/Long/Double/LocalDate/Boolean/LimitPrice/Bookmark); converterClass (12 converters); properties: TypedMap (e.g. limit price display settings) | id |
| **Attributes** (1) | map attributeTypeId → value | - |
| **LimitPrice** (2) | operator: enum {>=, <=, >, <}; value: long | - |
| **Dashboard** (4) | name: String; configuration: Map<String,String>; columns: List<Column> | id |
| **Dashboard.Column** (2) | weight: int; widgets: List<Widget> | - |
| **Dashboard.Widget** (3) | type: String (62 widget types defined in UI WidgetFactory); label: String; configuration: Map<String,String> (keys from Dashboard.Config, 36) | - |
| **ClientSettings** (3) | bookmarks: List<Bookmark>; attributeTypes: List<AttributeType>; configurationSets: Map<String, ConfigurationSet> | - |
| **Bookmark** (2) | label: String; pattern: String (URL template) | - |
| **ConfigurationSet / Configuration** (3) | per key: list of Configuration{name: String; data: String (serialized, e.g. filter UUID list / reporting-period code)} | uuid |
| **Client (top level)** (3) | baseCurrency: String; properties: Map<String,String> (risk-free-rate, security-name-config, ...); saveFlags/password (file-level) | version, fileVersionAfterRead, extensions, deprecated industryTaxonomyId/rootCategory/consumerPriceIndeces |

Approximate denominator: about 150 user-relevant fields across 25 entity rows.

---

## 3. Core-looking features whose logic lives in the desktop UI (name.abuchen.portfolio.ui)

These look user-facing but are assembled in the UI bundle, so Folio must rebuild them ("Client" side) even though core primitives exist.

1. **Quote update orchestration**: the core feeds only fetch quotes. The UI's `jobs/priceupdate/*` (UpdatePricesJob, PeriodicUpdatePricesJob, PriceUpdateStrategy, throttling) decides which securities to update, when to update them and how to merge results.
2. **Dividend event update**: `ui/jobs/UpdateDividendsJob` calls DivvyDiaryDividendFeed and writes the SecurityEvents.
3. **Investment plan auto-generation**: `generateTransactions` is core. Running it on file open (`CreateInvestmentPlanTxJob`) and the plan dialog model (`InvestmentPlanModel`) are UI.
4. **Consistency check run and dialog**: core Checker and QuickFix exist, but the UI job `ConsistencyChecksJob` runs them on load and shows the issue and fix chooser.
5. **Transaction entry and editing**: the dialog models compute gross value, forex, fees, taxes and the cross-entry wiring (`dialogs/transactions/*Model`: BuySellModel, AccountTransactionModel, AccountTransferModel, SecurityTransferModel, SecurityDeliveryModel, InvestmentPlanModel). The core only has the entities.
6. **Transaction conversions**: buy/sell ↔ delivery, transfer → deposit/removal, create a removal for a dividend, and reverse (revert) transactions are all in `ui/views/actions/*`.
7. **Stock split wizard**: `wizards/splits/StockSplitModel` adjusts shares, transactions and historic quotes. The core only stores the STOCK_SPLIT event.
8. **Custom events and notes**: `wizards/events/CustomEventModel`.
9. **Rebalancing view**: `views/taxonomy/TaxonomyModel`, ReBalancingViewer, RecalculateTargetsAttachedModel, ExpectedReturnsAttachedModel, rebalancing colouring rules. These use core `Rebalancer` and `Taxonomy.isUsedForRebalancing`. Target and actual allocation charts, treemap, donut and pie charts are UI too.
10. **Payments / earnings views**: monthly, quarterly and yearly matrices and charts, averages and the yearly overview (`views/payments/PaymentsViewModel` and others). They aggregate account transactions in the UI.
11. **Statement-of-assets history and charts, and the performance chart**: data series definition, caching and serialisation (`views/dataseries/*`, DataSeriesCache, DataSeriesSerializer, DerivedDataSeries). PerformanceIndex variants are core, but series selection, benchmarks, CPI overlay and aggregation are UI.
12. **Dashboard**: all 62 widget types and their calculations are UI (`views/dashboard/WidgetFactory`). Examples: Sharpe ratio (IRR - rf) / annualised volatility, FIRE, savings, monthly net transfers, invested capital, heatmaps (monthly and yearly performance, earnings, investments, taxes, fees, with excess return versus a benchmark), top contributors, trade statistics (turnover ratio, average holding period), limit exceeded, follow-up, event list, dividend event list, distance to ATH, portfolio tax and fee rate. The core provides only the Dashboard model and the base metrics.
13. **Chart indicators**: SMA, EMA, MACD and Bollinger Bands on the security chart (`ui/views/*MovingAverage*`, BollingerBands). The securities chart markers and the shares-held series are also UI.
14. **Returns/volatility scatter chart**: `ReturnsVolatilityChartView`.
15. **Table columns with derived values**: distance from moving average, quote range, calculated quote, last transaction date, dividend payment columns, distance from ATH (uses core AllTimeHigh) (`ui/views/columns/*`).
16. **Client filter management**: creating and editing custom filters (`EditClientFilterDialog`, `ClientFilterMenu`, `ClientFilterMigration`). The UI serialises them into ConfigurationSet `client-filter-definitions`; the core only evaluates the PortfolioClientFilter.
17. **Reporting period management**: the list of custom periods (`editor/ReportingPeriods`, `EditReportingPeriodsDialog`). The core parses the period codes.
18. **Transaction search and filters**: `util/searchfilter/TransactionFilterCriteria`.
19. **Security search wizard and feed configuration**: market selection, preview prices and finding a quote provider (`wizards/search/*`, `wizards/security/*`). The core provides the providers and feeds.
20. **Import review**: `ImportController`, `ReviewExtractedItemsPage` and `ShadowSession` handle per-item accept/skip, account and portfolio selection, and security assignment. The core provides the extractors and ImportActions. CSV mapping UI and template management (`CSVImportWizard`, `CSVImportDefinitionPage`) and quote import (`ImportQuotesWizard`) are UI too.
21. **Export wizard**: `ExportWizard` chooses which CSV export to run. Taxonomy import and export dialogs (`wizards/datatransfer/taxonomy/*`) are UI; the JSON (de)serialisation itself is core.
22. **New file wizard and sample files**: picking a taxonomy template, base currency and the "mark security as index" option (`wizards/client/*`).
23. **Logos**: `util/LogoManager` renders the `logo` attribute. The core `ImageManager` depends on SWT.
24. **Bookmark menu**: opens bookmark URLs; placeholder substitution is in core `Bookmark`.
25. **Currency view / converter tab**: lists exchange rates (`views/currency/*`). The data comes from the core providers.
26. **Account balance troubleshooting dialog**: uses core BalanceCollector.
27. **Discreet mode**, the command palette, auto-save and recent files are UI.
28. **DivvyDiary and MyDividends24 upload**: the uploader logic is core; the handlers and API-key dialogs are UI.
29. **PDF debug and anonymise wizard**: `wizards/pdfdebug/*`.
