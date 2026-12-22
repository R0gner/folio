// Generated from docs/openapi.json (Java records of the REST API). Do not edit.
// Regenerate: cd backend && ./gradlew openApi

/**
 * A calendar day `YYYY-MM-DD` (Java `LocalDate`), not an instant: format it with `formatDate`, turn it into
 * a `Date` only via `lib/dates` (`parseIsoDate`). `new Date('2024-06-03')` is UTC midnight and shows the
 * previous day west of UTC.
 */
export type IsoDate = string & { readonly __isoDate: true };

export interface AccountCost {
  accountUuid: string;
  kind: 'ACCOUNT' | 'PORTFOLIO';
  name: string;
  paid: number;
  refunds: number;
  net: number;
  count: number;
  lastDate: IsoDate | null;
}

export interface AccountEarnings {
  accountUuid: string;
  name: string;
  dividends: number;
  interest: number;
  totalAmount: number;
  taxes: number;
  netAmount: number;
  paymentsCount: number;
  lastPaymentDate: IsoDate | null;
}

export interface AccountItem {
  uuid: string;
  name: string;
  currency: string;
  retired: boolean;
  balance: number;
  balanceInReportingCurrency: number;
  note: string | null;
  transactionCount: number;
}

export interface AccountMutationResponse {
  fileId: string;
  revision: number;
  backupId: string | null;
  uuid: string;
  kind: 'ACCOUNT' | 'PORTFOLIO';
  name: string;
  retired: boolean;
}

export interface AccountStatus {
  loggedIn: boolean;
  expired: boolean;
  email: string | null;
  plan: string | null;
  lastCheckAt: string | null;
  lastCheckResult: string | null;
}

export interface AccountingRulesResponse {
  fileId: string;
  custom: boolean;
  source: string;
  content: string;
  markdown: string;
  /** Hash of the rules in effect for this file (`default` while the starter template applies); send it back as `expectedVersion` when saving, so a save based on rules that changed in the meantime is refused (409 rules-changed) instead of overwriting them. */
  version: string;
}

export interface AccountsSummary {
  fileId: string;
  currency: string;
  asOf: IsoDate;
  cashTotal: number;
  securitiesTotal: number;
  /** cashTotal over active (not retired) accounts only */
  activeCashTotal: number;
  /** securitiesTotal over active (not retired) depots only */
  activeSecuritiesTotal: number;
  portfolios: PortfolioItem[];
  accounts: AccountItem[];
}

export interface AllocationSlice {
  id: string;
  name: string;
  color: string | null;
  value: number;
  weight: number | null;
}

export interface AllocationSummary {
  taxonomyId: string | null;
  taxonomyName: string;
  slices: AllocationSlice[];
}

export interface AssignTaxonomiesRequest {
  dryRun?: boolean;
  source?: string;
  assignments?: TaxonomyAssignmentInput[];
}

export interface AssignTaxonomiesResponse {
  fileId: string;
  securityUuid: string;
  dryRun: boolean;
  revision: number;
  backupId: string | null;
  assigned: AssignedTaxonomyResult[];
}

export interface AssignedTaxonomyResult {
  taxonomyId: string;
  taxonomyName: string;
  categoryId: string;
  categoryPath: string;
  weight: number;
}

export interface AttributesReport {
  fileId: string;
  types: TypeState[];
  values: EntityValues[];
  limits: LimitState[];
}

export interface AuditEntry {
  timestamp: string;
  action: string;
  summary: string;
  backupId: string | null;
  transactionUuids: string[];
  source: string | null;
  operations: string[];
  changes: ChangeDetail[];
}

export interface AuditLogResponse {
  fileId: string;
  entries: AuditEntry[];
  offset: number;
  totalCount: number;
}

export interface AuthActionResponse {
  authenticated: boolean;
}

export interface AuthStatusResponse {
  authMode: 'none' | 'password' | 'token';
  authenticated: boolean;
}

export interface BackupItem {
  backupId: string;
  createdAt: string;
  sizeBytes: number;
  sha256: string;
  trigger: AuditEntry | null;
}

export interface BackupsListResponse {
  fileId: string;
  backups: BackupItem[];
  dailyBackupsCount: number;
  hasCustomAccountingRules: boolean;
  auditEntriesCount: number;
}

export interface BatchTransactionRequest {
  dryRun?: boolean;
  skipDuplicates?: boolean;
  source?: string;
  transactions?: CreateTransactionItem[];
}

export interface BatchTransactionResponse {
  fileId: string;
  dryRun: boolean;
  revision: number;
  backupId: string | null;
  created: CreatedTransactionSummary[];
  skippedDuplicates: SkippedDuplicateItem[];
  warnings: WriteWarning[];
}

export interface Benchmark {
  id: string;
  kind: 'SECURITY' | 'PORTFOLIO' | 'DEPOT' | 'DEPOT_WITH_ACCOUNT' | 'ACCOUNT' | 'GROUP' | 'CATEGORY';
  /** Empty for the whole portfolio. */
  name: string;
}

export interface BenchmarkSeries {
  id: string;
  kind: 'SECURITY' | 'PORTFOLIO' | 'DEPOT' | 'DEPOT_WITH_ACCOUNT' | 'ACCOUNT' | 'GROUP' | 'CATEGORY';
  /** Empty for the whole portfolio. */
  name: string;
  /** Day of the last value; null without prices or holdings in the period. */
  lastDate: IsoDate | null;
  /** Accumulated return per point of `series`; null before the first and after the last price or holding. */
  values: (number | null)[];
}

export interface BenchmarksResponse {
  fileId: string;
  /** In the order chosen. */
  benchmarks: Benchmark[];
}

export interface BrokerCashInput {
  accountUuid?: string;
  balance?: number;
  currency?: string;
}

export interface BrokerHoldingInput {
  isin?: string;
  ticker?: string;
  shares?: number;
}

export interface CalculationBooking {
  date: IsoDate;
  type: string;
  accountName: string | null;
  securityName: string | null;
  amount: number;
}

export interface CalculationItem {
  /** What the part stands for */
  kind: 'SECURITY' | 'ACCOUNT' | 'INTEREST' | 'OTHER' | 'CURRENCY' | 'DEPOSITS' | 'REMOVALS';
  uuid: string | null;
  name: string | null;
  amount: number;
  currencyGain: number | null;
  bookings: CalculationBooking[];
}

export interface CalculationLine {
  /** Line, in display order */
  type: 'INITIAL_VALUE' | 'CAPITAL_GAINS' | 'REALIZED_CAPITAL_GAINS' | 'EARNINGS' | 'FEES' | 'TAXES' | 'CURRENCY_GAINS' | 'TRANSFERS' | 'DIFFERENCE' | 'FINAL_VALUE';
  amount: number;
  items: CalculationItem[];
}

export interface CashHoldingItem {
  accountUuid: string;
  name: string;
  accountCurrency: string;
  balance: number;
  valueInReportingCurrency: number;
  weight: number | null;
}

export interface CashReconcileItem {
  accountUuid: string;
  name: string;
  currency: string;
  brokerBalance: number;
  folioBalance: number;
  diff: number;
}

export interface CashflowDay {
  date: IsoDate;
  netAmount: number;
  items: CashflowItem[];
}

export interface CashflowItem {
  type: string;
  label: string;
  amount: number;
}

export interface ChangeDetail {
  op: string;
  target: string | null;
  fields: string[];
  count: number | null;
  summary: string;
  values: FieldChange[];
  diff: string | null;
}

export interface ChangeRequest {
  /** Operation name from folio_describe_operations / GET /api/v1/operations. */
  op: string;
  /** Optional temporary reference such as '$cash'. Later changes may use it wherever a UUID is expected; it resolves to the UUID this change created or changed. */
  ref?: string;
  /** Operation input object. */
  input: unknown;
}

export interface ChangeResult {
  index: number;
  op: string;
  ref: string | null;
  uuid: string | null;
  changed: boolean;
  result: unknown;
}

export interface ChangesetRequest {
  /** Validate and preview on a copy without writing. Default false. */
  dryRun?: boolean;
  /** Caller label for the audit log and PP's transaction source. */
  source?: string;
  /** Changes applied in order, all or nothing. */
  changes: ChangeRequest[];
}

export interface ChangesetResponse {
  fileId: string;
  dryRun: boolean;
  revision: number;
  backupId: string | null;
  changed: boolean;
  results: ChangeResult[];
  warnings: WriteWarning[];
}

export interface ClientFilterElement {
  uuid: string;
  /** What it is */
  kind: 'PORTFOLIO' | 'ACCOUNT';
  name: string;
  /** Ownership share in percent, 0.01 to 100 */
  sharePercent: number;
}

export interface ClientFilterState {
  /** Use it as filter in every report; it stays the same when the group is changed */
  uuid: string;
  name: string;
  /** Depots first, then cash accounts */
  elements: ClientFilterElement[];
  /** Entries whose depot or account is no longer in the file; they count for nothing */
  unknownElements: number;
  /** false when no depot or account of the group exists any more: such a group cannot be used as filter */
  usable: boolean;
}

export interface ClientFiltersReport {
  fileId: string;
  filters: ClientFilterState[];
}

export interface Contributor {
  securityUuid: string;
  name: string;
  gain: number;
  ttwror: number | null;
  closed: boolean;
}

export interface ContributorsReport {
  fileId: string;
  filter: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  totalGain: number;
  securitiesGain: number;
  otherGain: number;
  contributors: Contributor[];
}

export interface CostCalendar {
  years: CostCalendarRow[];
  monthTotals: CostCalendarCell[];
  grandPaid: number;
  grandRefunds: number;
  grandNet: number;
  grandCount: number;
}

export interface CostCalendarCell {
  month: number;
  paid: number;
  refunds: number;
  net: number;
  count: number;
}

export interface CostCalendarRow {
  year: number;
  months: CostCalendarCell[];
  paid: number;
  refunds: number;
  net: number;
  count: number;
}

export interface CostReport {
  fileId: string;
  filter: string;
  currency: string;
  kind: 'FEES' | 'TAXES';
  from: IsoDate;
  to: IsoDate;
  totalPaid: number;
  totalRefunds: number;
  netTotal: number;
  byMonth: MonthlyCost[];
  byQuarter: QuarterlyCost[];
  byYear: YearlyCost[];
  calendar: CostCalendar;
  bySecurity: SecurityCost[];
  byAccount: AccountCost[];
}

export interface CreateFileRequest {
  name?: string;
  baseCurrency?: string;
  format?: string;
  source?: string;
  accountName?: string;
  depotName?: string;
}

export interface CreateInput {
  /** Display name. */
  name: string;
  /** ISIN; must be unique in the file. */
  isin?: string;
  /** WKN. */
  wkn?: string;
  /** Ticker symbol, e.g. 'SAP.DE' for Yahoo. */
  ticker?: string;
  /** ISO 4217 currency of the quotes. Defaults to the file's base currency. */
  currency?: string;
  /** ISO 4217 target currency for exchange-rate securities (PP 'Zielwährung'). */
  targetCurrency?: string;
  /** Trading calendar id, e.g. 'de', 'nyse'. Empty = PP default. */
  calendar?: string;
  /** PP quote feed id for historical quotes, e.g. YAHOO, GENERIC_HTML_TABLE, MANUAL (default). */
  feed?: string;
  /** URL for URL-based historical feeds. */
  feedUrl?: string;
  /** PP quote feed id for the latest (intraday) quote. Empty = same as 'feed'. */
  latestFeed?: string;
  /** URL for a URL-based latest-quote feed. */
  latestFeedUrl?: string;
  /** What the feed needs besides ticker and URL, by PP property name, e.g. GENERIC-JSON-DATE and GENERIC-JSON-CLOSE (JSON paths). GET /quote-feeds lists them per feed. */
  feedProperties?: Record<string, string>;
  /** Free-text note. */
  note?: string;
  /** Download historical quotes right after creating it. */
  fetchQuotes?: boolean;
}

export interface CreateTransactionItem {
  /** Transaction type. TRANSFER moves cash between accounts (different currencies need fxRate), SECURITY_TRANSFER moves shares between depots. */
  type: 'BUY' | 'SELL' | 'DELIVERY_INBOUND' | 'DELIVERY_OUTBOUND' | 'DEPOSIT' | 'REMOVAL' | 'DIVIDENDS' | 'INTEREST' | 'INTEREST_CHARGE' | 'FEES' | 'FEES_REFUND' | 'FEE_REFUND' | 'TAXES' | 'TAX_REFUND' | 'TRANSFER' | 'SECURITY_TRANSFER';
  /** Booking date (YYYY-MM-DD). */
  date: IsoDate;
  /** Booking time (HH:mm or HH:mm:ss). Default 00:00. */
  time?: string;
  /** Total amount in 'currency': for BUY the cash leaving the account incl. fees and taxes, for SELL the net proceeds, for DIVIDENDS the net amount credited. */
  amount: number;
  /** ISO 4217 currency. Defaults to the booking account's currency. */
  currency?: string;
  /** Number of shares (BUY, SELL, deliveries; optional on DIVIDENDS). */
  shares?: number;
  /** Fees in 'currency' (security transactions, DIVIDENDS, INTEREST). */
  fees?: number;
  /** Taxes in 'currency' (security transactions, DIVIDENDS, INTEREST). */
  taxes?: number;
  /** Exchange rate. Transactions with a security: 'currency' per security currency, required when they differ. TRANSFER: target account currency per source currency (target amount = amount * fxRate). */
  fxRate?: number;
  /** Security UUID (BUY, SELL, deliveries, DIVIDENDS). */
  securityUuid?: string;
  /** Depot UUID (BUY, SELL, deliveries; source depot of SECURITY_TRANSFER). */
  portfolioUuid?: string;
  /** Target depot UUID (SECURITY_TRANSFER). */
  toPortfolioUuid?: string;
  /** Cash account UUID. BUY/SELL default to the depot's reference account. */
  accountUuid?: string;
  /** Source cash account UUID (TRANSFER). */
  fromAccountUuid?: string;
  /** Target cash account UUID (TRANSFER). */
  toAccountUuid?: string;
  /** Stable broker reference; stored as [ref:...] in the note and used for idempotent retries. */
  externalId?: string;
  /** Free-text note (must not contain '[ref:'). */
  note?: string;
  /** Ex-dividend date (YYYY-MM-DD), DIVIDENDS only. */
  exDate?: IsoDate;
  /** Where the booking comes from, e.g. a file name (PP's 'source'). Default: the 'source' of the request; an empty string stores none. */
  bookingSource?: string;
}

export interface CreatedTransactionSummary {
  index: number;
  uuid: string;
  type: string;
  date: IsoDate;
  amount: number;
  currency: string;
  externalId: string | null;
}

export interface CsvColumn {
  index: number;
  /** Name in the header; empty without one */
  name: string;
  field: string | null;
  format: string | null;
  /** The caller or the template decided on the format */
  formatChosen: boolean;
  /** The field was guessed from the name or the values */
  guessed: boolean;
  /** Date: the formats that fit the values as well. More than one means the days are ambiguous */
  formats: string[];
  /** The first different values */
  samples: string[];
}

export interface CsvField {
  code: string;
  required: boolean;
}

export interface CsvLayout {
  /** Saved template or Portfolio Performance configuration that fits the file */
  template: string | null;
  kind: string;
  delimiter: string;
  skipLines: number;
  header: boolean;
  columns: CsvColumn[];
  /** Values of the type column, the most frequent first */
  types: CsvTypeValue[];
  /** What a column can be in this kind of file */
  fields: CsvField[];
  /** Codes of required fields no column has */
  missing: string[];
  /** False: something is missing, guessed or ambiguous, so the user should look at it before importing */
  complete: boolean;
}

export interface CsvMapping {
  /** What the rows are: bookings with a cash account, or of a depot only */
  kind?: 'account-transaction' | 'portfolio-transaction';
  /** Separator of the columns: one of , ; | and the tab character */
  delimiter?: string;
  /** Lines before the header, or before the first row without one */
  skipLines?: number;
  /** Whether there is a line with the names of the columns */
  header?: boolean;
  /** What the columns are; a column that is not listed is ignored. Omit the list to detect them */
  columns?: CsvMappingColumn[];
  /** What the values of the type column mean; others are detected */
  types?: CsvMappingType[];
}

export interface CsvMappingColumn {
  /** Position from 0; counts without a header, and between columns of the same name */
  index?: number;
  /** Name in the header */
  name?: string;
  /** One of csv.fields[].code of a dry run; null: ignored */
  field?: string;
  /** Date: one of csv.columns[].formats. Amounts: 0.000,00 (decimal comma) or 0,000.00. Null: detected */
  format?: string;
}

export interface CsvMappingType {
  /** Value in the file */
  value: string;
  /** Booking type such as BUY or DEPOSIT; null: these rows are left out */
  type?: string;
}

export interface CsvTemplateInfo {
  name: string;
}

export interface CsvTemplatesResponse {
  templates: CsvTemplateInfo[];
}

export interface CsvTypeValue {
  value: string;
  /** Rows with it */
  count: number;
  /** Booking type; null: unknown, these rows are left out */
  type: string | null;
  /** The type was guessed */
  guessed: boolean;
}

export interface Dashboard {
  id: string;
  name: string;
  /** Fixed period: 1M, 3M, YTD, 1Y, 3Y, 5Y, MAX or a PP period code (e.g. Y2024, S2018-12-31). null = follows the app. */
  period: string | null;
  /** Fixed filter, written like the `filter` query parameter of the reports; it replaces the one in the app. null = follows the app. */
  filter: string | null;
  /** In display order. */
  widgets: DashboardWidget[];
}

export interface DashboardInput {
  /** Omitted for a new dashboard: the server assigns one. */
  id?: string;
  /** 1 to 60 characters. */
  name: string;
  /** Fixed period: 1M, 3M, YTD, 1Y, 3Y, 5Y, MAX or a PP period code (e.g. Y2024, S2018-12-31). null = follows the app. */
  period?: string;
  /** Fixed filter, written like the `filter` query parameter of the reports; it replaces the one in the app. null = follows the app. */
  filter?: string;
  /** In display order. */
  widgets?: DashboardWidgetInput[];
}

export interface DashboardWidget {
  /** Unique within the dashboard. */
  id: string;
  /** Widget type of the web UI (e.g. kpi). */
  type: string;
  /** Width in columns of twelve: 3, 4, 6, 8 or 12. */
  width: number;
  /** Own title; null = the one of its type. */
  title: string | null;
  /** Fixed period: 1M, 3M, YTD, 1Y, 3Y, 5Y, MAX or a PP period code (e.g. Y2024, S2018-12-31). null = follows the dashboard. */
  period: string | null;
  /** Fixed filter, written like the `filter` query parameter of the reports; it replaces the one in the app. null = follows the dashboard. */
  filter: string | null;
  /** Settings of the widget type, as text. */
  options: Record<string, string>;
}

export interface DashboardWidgetInput {
  /** Unique within the dashboard. */
  id: string;
  /** Widget type of the web UI (e.g. kpi). Not checked: unknown ones are kept. */
  type: string;
  /** Width in columns of twelve: 3, 4, 6, 8 or 12. */
  width: number;
  /** Own title; null = the one of its type. */
  title?: string;
  /** Fixed period: 1M, 3M, YTD, 1Y, 3Y, 5Y, MAX or a PP period code (e.g. Y2024, S2018-12-31). null = follows the dashboard. */
  period?: string;
  /** Fixed filter, written like the `filter` query parameter of the reports; it replaces the one in the app. null = follows the dashboard. */
  filter?: string;
  /** Settings of the widget type, as text. */
  options?: Record<string, string>;
}

export interface DashboardsResponse {
  fileId: string;
  /** Send it back as `expectedVersion` when saving; `0` while nothing is stored. */
  version: string;
  /** In display order. */
  dashboards: Dashboard[];
  /** Every PP period code the dashboards use, with its dates as of today. */
  periods: PeriodState[];
}

export interface DeleteFileResponse {
  fileId: string;
  fileName: string;
  deletedBackups: boolean;
  deletedSnapshotsCount: number;
  deletedDailyBackupsCount: number;
  keptBackupsCount: number;
  preDeleteSnapshotId: string | null;
  deletedAccountingRules: boolean;
  deletedAuditLog: boolean;
}

export interface DeleteTransactionResult {
  fileId: string;
  deletedUuid: string;
  deletedCrossEntry: boolean;
  revision: number;
  backupId: string | null;
}

export interface DividendPayment {
  uuid: string;
  date: IsoDate;
  securityUuid: string | null;
  securityName: string | null;
  accountUuid: string | null;
  accountName: string | null;
  type: string;
  grossAmount: number;
  taxes: number;
  netAmount: number;
  currency: string;
  shares: number;
}

export interface DividendsReport {
  fileId: string;
  filter: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  totalDividends: number;
  totalInterest: number;
  totalTaxes: number;
  netEarnings: number;
  byMonth: MonthlyEarnings[];
  byQuarter: QuarterlyEarnings[];
  byYear: YearlyEarnings[];
  calendar: EarningsCalendar;
  bySecurity: SecurityDividends[];
  byAccount: AccountEarnings[];
  payments: DividendPayment[];
}

export interface DrawdownPoint {
  date: IsoDate;
  drawdown: number;
}

export interface EarningsCalendar {
  years: EarningsCalendarRow[];
  monthTotals: EarningsCalendarCell[];
  grandGross: number;
  grandNet: number;
  grandCount: number;
}

export interface EarningsCalendarCell {
  month: number;
  gross: number;
  dividends: number;
  interest: number;
  taxes: number;
  net: number;
  paymentsCount: number;
}

export interface EarningsCalendarRow {
  year: number;
  months: EarningsCalendarCell[];
  gross: number;
  net: number;
  paymentsCount: number;
  /** Gross earnings from January to the end of each month (12 values); null for months after `to`. */
  cumulative: (number | null)[];
}

export interface EntityValues {
  target: string;
  uuid: string | null;
  name: string;
  values: Record<string, unknown>;
}

export interface ErrorEntry {
  id: string;
  where: string;
  type: string;
  message: string | null;
  count: number;
  firstAt: string;
  lastAt: string;
  resolved: boolean;
  stackTrace: string;
}

export interface FeedSetting {
  /** PP's name of the feed property, the key in `feedProperties`. */
  name: string;
  /** Whether the feed reads it for the closing prices (as `feed`), for the latest quote (as `latestFeed`) or for both. */
  use: 'HISTORICAL' | 'LATEST' | 'BOTH';
  /** The feed returns nothing without it. */
  required: boolean;
  /** The only values the feed knows; empty = free text. */
  options: string[];
}

export interface FeedTestInput {
  /** Existing security UUID to start from; the other fields override its settings for this test only. */
  uuid?: string;
  /** PP quote feed id, e.g. YAHOO, GENERIC_HTML_TABLE, GENERIC-JSON, PORTFOLIO_REPORT. */
  feed?: string;
  /** Feed URL for URL-based feeds. */
  feedUrl?: string;
  /** Feed of the latest quote; tested as well unless it is empty (same as 'feed') or MANUAL. */
  latestFeed?: string;
  /** URL for a URL-based latest-quote feed. */
  latestFeedUrl?: string;
  /** What the feed needs besides ticker and URL, by PP property name, e.g. GENERIC-JSON-DATE and GENERIC-JSON-CLOSE (JSON paths). GET /quote-feeds lists them per feed. */
  feedProperties?: Record<string, string>;
  /** Ticker symbol. */
  ticker?: string;
  /** ISIN. */
  isin?: string;
  /** WKN. */
  wkn?: string;
  /** ISO 4217 currency of the quotes. */
  currency?: string;
}

export interface FeedTestResult {
  feed: string;
  priceCount: number;
  firstDate: IsoDate | null;
  lastDate: IsoDate | null;
  lastPrices: PriceInput[];
  errors: string[];
  /** The latest quote; null when it comes from 'feed' or is MANUAL. */
  latest: LatestTest | null;
  /** Set when the closes clearly differ from the stored ones of the same days: a refresh keeps those, so the series would get a jump. */
  historyDiffers: HistoryDifference | null;
}

export interface FieldChange {
  field: string;
  from: string | null;
  to: string | null;
}

export interface FileSummary {
  id: string;
  name: string;
  baseCurrency: string;
  revision: number;
  lastModified: string;
  securitiesCount: number;
  accountsCount: number;
  portfoliosCount: number;
  transactionsCount: number;
  encrypted: boolean;
}

export interface FilesResponse {
  files: FileSummary[];
  locked: LockedFile[];
}

export interface Gap {
  from: IsoDate;
  to: IsoDate;
  days: number;
}

export interface HealthResponse {
  status: string;
  version: string;
  ppCoreVersion: string;
  authMode: string;
  readOnly: boolean;
  filesLoaded: number;
}

export interface HistoryDifference {
  /** Newest day whose stored close differs and stays when quotes are refreshed. */
  date: IsoDate;
  /** The stored close. */
  stored: number;
  /** The close of the source. */
  offered: number;
}

export interface HoldingGroup {
  id: string;
  name: string;
  color: string;
  /** Securities and cash of the category. */
  value: number;
  /** Share of the total value; null while the total is not positive. */
  weight: number | null;
  /** Purchase value of the securities. */
  costBasis: number;
  unrealizedGain: number;
  /** Null without a cost basis or without any quote. */
  unrealizedGainPct: number | null;
  cashValue: number;
  cashWeight: number | null;
  /** Shares and amounts are the part that belongs to this category; prices and returns are those of the whole position. */
  holdings: HoldingItem[];
  cashAccounts: CashHoldingItem[];
  /** Securities and accounts divided among categories, by uuid: the part in this one (0.6 = 60 %). */
  parts: Record<string, number>;
}

export interface HoldingItem {
  securityUuid: string;
  name: string;
  isin: string | null;
  wkn: string | null;
  ticker: string | null;
  securityCurrency: string;
  shares: number;
  currentPrice: number | null;
  currentPriceDate: IsoDate | null;
  marketValue: number;
  costBasis: number;
  averagePurchasePrice: number;
  unrealizedGain: number;
  unrealizedGainPct: number | null;
  realizedGain: number;
  totalGain: number;
  totalGainPct: number | null;
  ttwror: number | null;
  irr: number | null;
  closed: boolean;
  weight: number | null;
  dividendsTotal: number;
  retired: boolean;
  negativeShares: boolean;
  risk: SecurityRisk | null;
}

export interface HoldingReconcileItem {
  isin: string | null;
  ticker: string | null;
  securityUuid: string | null;
  name: string;
  brokerShares: number;
  folioShares: number;
  diff: number;
}

export interface HoldingsGrouping {
  taxonomyId: string;
  taxonomyName: string;
  /** Names of the positions assigned to more than 100 %: they count with more than their value, so the categories do not add up to the total. */
  overAssigned: string[];
  /** In the order of the classification, `$unassigned$` last; categories without a position are left out. */
  groups: HoldingGroup[];
}

export interface HoldingsReport {
  fileId: string;
  filter: string;
  currency: string;
  asOf: IsoDate;
  totalValue: number;
  securitiesValue: number;
  cashValue: number;
  cashWeight: number | null;
  holdings: HoldingItem[];
  cashAccounts: CashHoldingItem[];
  /** The same positions by category; only with `groupBy`. */
  grouping: HoldingsGrouping | null;
}

export interface ImportDuplicateOf {
  /** Depot of a purchase, sale or delivery, else the cash account */
  ownerUuid: string | null;
  ownerName: string | null;
  /** Its own date; a booking of a savings plan can be some days off */
  date: IsoDate;
}

export interface ImportErrorLine {
  type: 'error';
  problem: ProblemDetail;
}

export interface ImportFileLine {
  type: 'file';
  progress: ImportFileProgress;
}

export interface ImportFileProgress {
  index: number;
  done: number;
  total: number;
  file: ImportedFileSummary;
}

export interface ImportNewSecurity {
  /** Names it in 'securities' of the import; the same in every document */
  key: string;
  name: string | null;
  isin: string | null;
  wkn: string | null;
  ticker: string | null;
  currency: string | null;
  /** Security of the file its bookings go to; null: the import creates a new one */
  securityUuid: string | null;
}

export interface ImportProblem {
  /** unsupported, unreadable, missing-field, missing-security, invalid-value or other */
  code: string;
  /** Line of the CSV file; such a row is not imported */
  line: number | null;
  /** Portfolio Performance's code of the CSV field, e.g. date, value, shares */
  field: string | null;
  value: string | null;
  message: string;
}

export interface ImportResponse {
  fileId: string;
  dryRun: boolean;
  revision: number;
  backupId: string | null;
  importedCount: number;
  skippedDuplicates: number;
  files: ImportedFileSummary[];
  items: ImportedItemPreview[];
  /** Securities the file did not know before the import, in order of the items */
  newSecurities: ImportNewSecurity[];
}

export interface ImportResult {
  imported: string[];
  keys: number;
}

export interface ImportResultLine {
  type: 'result';
  response: ImportResponse;
}

export type ImportStreamLine = ImportFileLine | ImportResultLine | ImportErrorLine;

export interface ImportTargetAccount {
  currency: string;
  accountUuid: string | null;
}

export interface ImportedFileSummary {
  /** Names the document by its content, for a target of its own */
  document: string;
  filename: string;
  extractorLabel: string | null;
  /** CSV read by Portfolio Performance's general importer: the kind of rows, e.g. account-transaction */
  csvType: string | null;
  /** CSV read by Portfolio Performance's general importer: how its columns were read */
  csv: CsvLayout | null;
  /** Bookings found in the file; new securities are not counted */
  itemCount: number;
  errors: string[];
  /** The same errors with a code and their values, for display */
  problems: ImportProblem[];
  /** Depot its bookings go to; null while the file is only analyzed */
  portfolioUuid: string | null;
  /** Cash account per currency of its bookings */
  accounts: ImportTargetAccount[];
}

export interface ImportedItemPreview {
  /** Stays the same for the same document, whatever else the batch holds; names the item in 'items' of the import */
  id: string;
  index: number;
  filename: string;
  type: string;
  date: IsoDate;
  securityName: string | null;
  isin: string | null;
  ticker: string | null;
  /** The file does not have this security yet: booking the item creates it from the document's data */
  newSecurity: boolean;
  /** newSecurities[].key of its security, also when that is assigned to one of the file; null when the file knows it */
  newSecurityKey: string | null;
  shares: number;
  amount: number;
  fees: number;
  taxes: number;
  currency: string;
  /** False: never booked. Portfolio Performance reports an error (see warnings), or it is in sameDocumentAs */
  importable: boolean;
  duplicate: boolean;
  duplicateReason: string | null;
  /** The booking of the file it duplicates; null when it is none, or only a copy of another document */
  duplicateOf: ImportDuplicateOf | null;
  /** Earlier file of the same batch with byte-identical content; such items are never booked */
  sameDocumentAs: string | null;
  warnings: string[];
  /** Depot it goes to; null when it needs none */
  portfolioUuid: string | null;
  /** Cash account it goes to; null when it needs none */
  accountUuid: string | null;
  /** What the portfolio file has none of, so the item cannot be imported: a cash account in its currency, or a depot */
  missingTarget: 'account' | 'depot' | null;
}

export interface InstrumentDetail {
  fileId: string;
  currency: string;
  security: SecurityInfo;
  position: InstrumentPosition;
  prices: PricePoint[];
  transactions: InstrumentTransaction[];
  events: SecurityEventInfo[];
  allTimeRange: PriceRange | null;
  periodRange: PriceRange | null;
  risk: SecurityRisk | null;
  quoteCompleteness: QuoteCompleteness | null;
}

export interface InstrumentMetadata {
  uuid: string;
  name: string;
  isin: string | null;
  wkn: string | null;
  ticker: string | null;
  currency: string | null;
  feed: string | null;
  feedUrl: string | null;
  latestFeed: string | null;
  latestFeedUrl: string | null;
  feedProperties: Record<string, string>;
  retired: boolean;
  note: string | null;
  priceCount: number;
  latestPriceDate: IsoDate | null;
  taxonomies: InstrumentTaxonomyRef[];
  targetCurrency: string | null;
  calendar: string | null;
}

export interface InstrumentMutationResponse {
  fileId: string;
  revision: number;
  backupId: string | null;
  quotesFetched: boolean;
  security: SecurityInfo;
}

export interface InstrumentPosition {
  shares: number;
  marketValue: number;
  costBasis: number;
  averagePurchasePrice: number;
  averagePurchasePriceInSecurityCurrency: number | null;
  unrealizedGain: number;
  unrealizedGainPct: number | null;
  realizedGain: number;
  dividendsTotal: number;
  irr: number | null;
  ttwror: number | null;
}

export interface InstrumentTaxonomyRef {
  taxonomyName: string;
  categoryPath: string;
}

export interface InstrumentTransaction {
  uuid: string;
  date: IsoDate;
  dateTime: string;
  type: string;
  amount: number;
  currency: string;
  shares: number;
  /** Price per share in the booking currency, before fees and taxes. */
  price: number | null;
  /** Price per share before fees and taxes in the currency it was paid in. */
  paidPrice: number | null;
  /** Currency of `paidPrice`: the original one of a converted booking, else the booking's; null without a price. */
  paidPriceCurrency: string | null;
  /** Exchange rate of a converted booking: booking currency per unit of `paidPriceCurrency`. */
  fxRate: number | null;
  grossPricePerShare: number | null;
  fees: number;
  taxes: number;
  portfolioName: string | null;
  accountName: string | null;
  /** The other side of a transfer: the target of TRANSFER_OUT, the source of TRANSFER_IN. */
  counterpartyName: string | null;
  note: string | null;
  /** Ex-dividend date of a dividend. */
  exDate: IsoDate | null;
  /** Where the booking comes from, e.g. the imported file (PP's 'source'). */
  bookingSource: string | null;
}

export interface InstrumentsListReport {
  fileId: string;
  instruments: InstrumentMetadata[];
}

export interface KeyCheck {
  at: string;
  ok: boolean;
  security: string | null;
  error: string | null;
}

export interface KeyState {
  key: string;
  set: boolean;
  hint: string | null;
}

export interface KeysRequest {
  keys?: Record<string, string>;
  /** Optional: the source's `version` the change is based on (from GET /quote-sources); a newer one answers 409 keys-changed. Omitted = last write wins. */
  expectedVersion?: string;
}

export interface LastRefresh {
  at: string;
  updated: number;
  failed: number;
}

export interface LatestTest {
  feed: string;
  price: PriceInput | null;
  errors: string[];
}

export interface LedgerEntry {
  uuid: string;
  date: IsoDate;
  dateTime: string;
  type: string;
  amount: number;
  currency: string;
  balance: number | null;
  shares: number;
  fees: number;
  taxes: number;
  securityUuid: string | null;
  securityName: string | null;
  counterpartyUuid: string | null;
  counterpartyName: string | null;
  note: string | null;
  externalId: string | null;
  /** Ex-dividend date of a dividend. */
  exDate: IsoDate | null;
  /** Where the booking comes from, e.g. the imported file (PP's 'source'). */
  bookingSource: string | null;
}

export interface LedgerPosition {
  securityUuid: string;
  name: string;
  isin: string | null;
  securityCurrency: string;
  shares: number;
  price: number | null;
  priceDate: IsoDate | null;
  marketValue: number;
  weight: number | null;
}

export interface LedgerReport {
  fileId: string;
  uuid: string;
  kind: 'ACCOUNT' | 'PORTFOLIO';
  name: string;
  currency: string;
  reportingCurrency: string;
  asOf: IsoDate;
  retired: boolean;
  note: string | null;
  balance: number;
  balanceInReportingCurrency: number;
  referenceAccountUuid: string | null;
  referenceAccountName: string | null;
  positions: LedgerPosition[];
  totalCount: number;
  limit: number;
  offset: number;
  entries: LedgerEntry[];
}

export interface LimitState {
  uuid: string;
  typeId: string;
  operator: string;
  price: number;
  distance: number | null;
  reached: boolean;
}

export interface LiveBar {
  time: string;
  price: number;
}

export interface LiveDay {
  fileId: string;
  filter: string;
  currency: string;
  /** As in LiveReport; 0 without a live quote. */
  version: number;
  day: IsoDate | null;
  /** Value without the change of the day: that of the day before plus deposits and removals; null without points. */
  previousValue: number | null;
  /** In order; the last one is the value of now. Empty when no held security has a course of the day. */
  points: LivePoint[];
  /** Securities whose source states no course of the day; they count with their newest quote all day. */
  withoutCurve: SecurityName[];
}

export interface LiveGap {
  securityUuid: string;
  name: string;
  reason: 'manual' | 'end-of-day-only' | 'needs-login' | 'needs-key' | 'needs-plan' | 'no-quote' | 'closes-missing' | 'rate-limited' | 'error';
}

export interface LivePoint {
  time: string;
  value: number;
  /** Against previousValue. */
  change: number;
  /** Ratio; null without a change to report. */
  changePct: number | null;
}

export interface LiveQuote {
  securityUuid: string;
  price: number;
  currency: string | null;
  /** Ratio to the close before; null without one. */
  changePct: number | null;
  date: IsoDate;
  /** When the price was made; null when the source states only the day. */
  quotedAt: string | null;
  feedId: string;
  /** Whether `/live/securities/{uuid}` has the course of the day. */
  hasCurve: boolean;
}

export interface LiveReport {
  fileId: string;
  filter: string;
  currency: string;
  /** Changes whenever a value computed with live quotes can have changed; 0 while there is no live quote. */
  version: number;
  /** off: live quotes are turned off; refreshing: quotes are being loaded, ask again after nextPollSeconds; live; closed: every quote is from a market that is closed now; unavailable: no security has a live quote. */
  status: 'off' | 'refreshing' | 'live' | 'closed' | 'unavailable';
  /** When to ask again. Nothing is loaded unless someone asks. */
  nextPollSeconds: number;
  /** The day dayChange belongs to: the newest one with a price of a held security. */
  day: IsoDate | null;
  /** Time of the newest live quote of a held security; null when no source states one. */
  quotedAt: string | null;
  totalValue: number;
  dayChange: number;
  /** Ratio; null without a change to report. */
  dayChangePct: number | null;
  /** Whether `/live/day` has points for this selection. */
  hasCurve: boolean;
  quotes: LiveQuote[];
  /** Securities without a live quote; they count with their last closing price. */
  gaps: LiveGap[];
}

export interface LiveSecurityDay {
  fileId: string;
  securityUuid: string;
  /** As in LiveReport; 0 without a live quote. */
  version: number;
  quote: LiveQuote | null;
  /** The last close before the day of the quote. */
  previousClose: number | null;
  /** Highest and lowest price of the day: as the source states them, but never inside the course or the price of the quote. */
  high: number | null;
  low: number | null;
  /** Trading hours of the day; null when the source states none. */
  opensAt: string | null;
  closesAt: string | null;
  /** One price per minute with a trade, in order; empty when the source has none. */
  bars: LiveBar[];
}

export interface LiveSettings {
  /** Whether live quotes are loaded while somebody looks; for every file and device of this Folio. */
  enabled: boolean;
}

export interface LiveSettingsRequest {
  enabled?: boolean;
}

export interface LockedFile {
  id: string;
  name: string;
}

export interface LoginCompleteRequest {
  redirectUrl?: string;
}

export interface LoginRequest {
  password?: string;
}

export interface LoginStart {
  authorizeUrl: string;
}

export interface MonthlyCost {
  year: number;
  month: number;
  yearMonth: string;
  paid: number;
  refunds: number;
  net: number;
  count: number;
}

export interface MonthlyEarnings {
  year: number;
  month: number;
  yearMonth: string;
  dividends: number;
  interest: number;
  taxes: number;
  net: number;
  paymentsCount: number;
}

export interface MonthlyReturnsReport {
  fileId: string;
  filter: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  years: YearReturns[];
}

export interface Notice {
  id: string;
  kind: 'quote-source-missing' | 'quote-source-expired' | 'quote-key-rejected' | 'quote-refresh-failed' | 'quote-feed-discontinued' | 'search-source-failed' | 'file-unreadable' | 'file-locked';
  severity: 'warning' | 'error';
  count: number;
  sourceId: string | null;
  sourceName: string | null;
  detail: string | null;
  action: 'quote-sources' | null;
  message: string;
  items: NoticeItem[];
}

export interface NoticeItem {
  name: string;
  detail: string | null;
  fileId: string | null;
  securityUuid: string | null;
}

export interface NoticeList {
  notices: Notice[];
  errorLog: ErrorEntry[];
  warnings: number;
  errors: number;
}

export interface OperationInfo {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface OperationsResponse {
  operations: OperationInfo[];
}

export interface OverviewKpis {
  totalValue: number;
  securitiesValue: number;
  cashValue: number;
  investedCapital: number;
  absoluteChange: number;
  netTransfers: number;
  absoluteGain: number;
  unrealizedGain: number;
  realizedGain: number;
  dividends: number;
  interest: number;
  taxes: number;
  fees: number;
  ttwror: number | null;
  ttwrorAnnualized: number | null;
  irr: number | null;
  maxDrawdown: number | null;
  volatility: number | null;
  turnoverRate: number | null;
  dayChange: number;
  dayChangePct: number | null;
  dayChangeDate: IsoDate | null;
}

export interface OverviewReport {
  fileId: string;
  filter: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  kpis: OverviewKpis;
  allocation: AllocationSummary;
}

export interface PatchAccountRequest {
  retired?: boolean;
  source?: string;
  name?: string;
  note?: string;
  referenceAccountUuid?: string;
}

export interface PerformanceCalculation {
  fileId: string;
  filter: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  absoluteGain: number;
  lines: CalculationLine[];
}

export interface PerformanceKpis {
  startValue: number;
  endValue: number;
  netTransfers: number;
  absoluteGain: number;
  ttwror: number | null;
  ttwrorAnnualized: number | null;
  irr: number | null;
  volatility: number | null;
  maxDrawdown: number | null;
  maxDrawdownFrom: IsoDate | null;
  maxDrawdownTo: IsoDate | null;
}

export interface PerformancePoint {
  date: IsoDate;
  totalValue: number;
  investedCapital: number;
  accumulatedReturn: number | null;
  delta: number;
  netTransfer: number;
}

export interface PerformanceReport {
  fileId: string;
  filter: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  kpis: PerformanceKpis;
  series: PerformancePoint[];
  cashflows: CashflowDay[];
  /** One per id in `benchmarks`, in that order. */
  benchmarks: BenchmarkSeries[];
}

export interface PeriodChange {
  /** Period code. */
  period: '1D' | '1W' | '1M' | '3M' | '6M' | 'YTD' | '1Y' | '3Y' | '5Y';
  /** Ratio, e.g. 0.0082 for +0.82 %; null without a price that old. */
  pct: number | null;
  since: IsoDate | null;
}

export interface PeriodParams {
  years?: number;
  months?: number;
  days?: number;
  from?: IsoDate;
  to?: IsoDate;
  year?: number;
}

export interface PeriodState {
  code: string;
  /** Kind of period, from the code's first letter. */
  type: 'LAST_YEARS_MONTHS' | 'LAST_DAYS' | 'LAST_TRADING_DAYS' | 'SINCE' | 'FROM_TO' | 'YEAR' | 'YEAR_TO_DATE' | 'CURRENT_WEEK' | 'CURRENT_MONTH' | 'CURRENT_QUARTER' | 'PREVIOUS_DAY' | 'PREVIOUS_TRADING_DAY' | 'PREVIOUS_WEEK' | 'PREVIOUS_MONTH' | 'PREVIOUS_QUARTER' | 'PREVIOUS_YEAR' | 'PAST' | 'FUTURE' | 'UNKNOWN';
  params: PeriodParams;
  from: IsoDate;
  to: IsoDate;
}

export interface PlanMonthlyTotal {
  type: 'PURCHASE_OR_DELIVERY' | 'DEPOSIT' | 'REMOVAL' | 'INTEREST';
  /** Sum of the plans' monthlyAmount. */
  monthlyAmount: number;
  planCount: number;
}

export interface PlanOverviewItem {
  plan: PlanState;
  portfolioName: string | null;
  accountName: string | null;
  /** UPCOMING: the next execution is ahead. DUE: it is today or up to one interval ago. DORMANT: more than one interval overdue; PP cannot pause a plan. */
  status: 'UPCOMING' | 'DUE' | 'DORMANT';
  /** Amount per execution spread over an average month, at today's rate. Calculated by Folio, PP has no such figure. */
  monthlyAmount: number | null;
  /** Sum of the plan's bookings in the plan's currency; sales and deleted bookings are not taken into account. */
  bookedTotal: number | null;
  /** bookedTotal in the reporting currency, each booking at the rate of its day. */
  bookedTotalInReportingCurrency: number;
}

export interface PlanState {
  name: string;
  type: string;
  securityUuid: string | null;
  securityName: string | null;
  portfolioUuid: string | null;
  accountUuid: string | null;
  currency: string | null;
  start: IsoDate;
  intervalMonths: number | null;
  intervalWeeks: number | null;
  amount: number;
  fees: number;
  taxes: number;
  autoGenerate: boolean;
  note: string | null;
  lastExecution: IsoDate | null;
  nextExecution: IsoDate | null;
  transactionCount: number;
}

export interface PlansOverview {
  fileId: string;
  filter: string;
  currency: string;
  /** Per plan type that has any, without dormant plans. Types are not added up: a deposit usually pays for a purchase. */
  totals: PlanMonthlyTotal[];
  /** By next execution, dormant plans last. */
  plans: PlanOverviewItem[];
}

export interface PlansReport {
  fileId: string;
  plans: PlanState[];
}

export interface PortfolioItem {
  uuid: string;
  name: string;
  referenceAccountUuid: string | null;
  retired: boolean;
  marketValue: number;
  positionsCount: number;
  note: string | null;
  transactionCount: number;
}

export interface PrefsFileStatus {
  path: string;
  present: boolean;
  importedAt: string | null;
}

export interface PriceInput {
  /** Quote date (YYYY-MM-DD). */
  date: IsoDate;
  /** Closing price in the security's currency. */
  close: number | null;
}

export interface PricePoint {
  date: IsoDate;
  close: number;
}

export interface PriceRange {
  high: number;
  highDate: IsoDate;
  low: number;
  lowDate: IsoDate;
  /** Distance of the last price of the span to the high, e.g. -0.12 for 12 % below; 0 at the high. */
  fromHigh: number;
}

export interface ProblemDetail {
  type?: string;
  title?: string;
  status: number;
  detail?: string;
  instance?: string;
  code?: string;
  params?: Record<string, unknown>;
}

export interface QuarterlyCost {
  year: number;
  quarter: number;
  yearQuarter: string;
  paid: number;
  refunds: number;
  net: number;
  count: number;
}

export interface QuarterlyEarnings {
  year: number;
  quarter: number;
  yearQuarter: string;
  dividends: number;
  interest: number;
  taxes: number;
  net: number;
  paymentsCount: number;
}

export interface QuoteCompleteness {
  /** Day of the first stored quote. */
  from: IsoDate;
  /** Last day that counts: today, or the last stored quote when nothing fetches new ones. */
  to: IsoDate;
  /** Days that should have a quote: present + missing. */
  expected: number;
  present: number;
  missing: number;
  /** The stretches of missing trading days, oldest first. */
  gaps: Gap[];
}

export interface QuoteFeedInfo {
  id: string;
  name: string;
  urlBased: boolean;
  /** Whether it answers during the trading day, not only with closing prices. PORTFOLIO-PERFORMANCE does so for US tickers only, a page (`urlBased`) when it is set as `latestFeed`. */
  live: boolean;
  /** What the feed needs besides ticker and URL. */
  settings: FeedSetting[];
}

export interface QuoteFeedList {
  feeds: QuoteFeedInfo[];
}

export interface QuoteOffer {
  id: string;
  feed: string;
  feedName: string;
  state: 'READY' | 'NEEDS_LOGIN' | 'NEEDS_KEY';
  /** Whether it also has quotes of the running day, not only closing prices */
  live: boolean;
}

export interface QuotePreview {
  offer: string;
  feed: string;
  /** Unit the quotes really come in and the only currency instrument.createFromSearch accepts for this offer; goes before the listing's currency where they differ. Null when neither listing nor feed states it */
  currency: string | null;
  priceCount: number;
  firstDate: IsoDate | null;
  lastDate: IsoDate | null;
  /** Closing prices of the last months, oldest first */
  prices: PricePoint[];
  errors: string[];
}

export interface QuoteRefreshResult {
  fileId: string;
  revision: number;
  updatedSecurities: number;
  failedSecurities: number;
  skippedSecurities: number;
  saved: boolean;
  durationMs: number;
  errors: string[];
  missingCredentials: number;
}

export interface QuoteSourcesStatus {
  sources: SourceStatus[];
  ppAccount: AccountStatus;
  prefsFile: PrefsFileStatus;
}

export interface QuoteStatusReport {
  fileId: string;
  /** The last download of all closing prices, nightly or by hand; null when there was none yet. */
  lastRefresh: LastRefresh | null;
  /** When the nightly download runs next; null when it is off (`FOLIO_QUOTE_REFRESH_ENABLED`) or Folio is read-only. */
  nextRefresh: string | null;
  /** Every security that is not retired. */
  securities: SecurityQuoteStatus[];
}

export interface RebalancingCategory {
  id: string;
  name: string;
  color: string | null;
  targetWeight: number;
  actualWeight: number | null;
  targetValue: number;
  actualValue: number;
  change: number;
  weightsComplete: boolean;
  children: RebalancingCategory[];
}

export interface RebalancingPosition {
  kind: 'SECURITY' | 'ACCOUNT';
  uuid: string;
  name: string;
  categories: string[];
  value: number;
  included: boolean;
  change: number | null;
  changeShares: number | null;
  moreThanHeld: boolean;
  exact: boolean;
  ambiguous: boolean;
}

export interface RebalancingReport {
  fileId: string;
  filter: string;
  currency: string;
  asOf: IsoDate;
  taxonomyId: string;
  taxonomyName: string;
  totalValue: number;
  unassignedValue: number;
  /** Names of the positions assigned to more than 100 %: they count in `totalValue` with more than their value. */
  overAssigned: string[];
  amountToInvest: number;
  weightsComplete: boolean;
  /** The changes do not add up to `amountToInvest` and one of them is for a position assigned to less or more than 100 %: a change is for the whole position, but only its assigned part counts for the categories. */
  partlyAssigned: boolean;
  categories: RebalancingCategory[];
  positions: RebalancingPosition[];
}

export interface ReconcileRequest {
  portfolioUuid?: string;
  accountUuid?: string;
  asOf?: IsoDate;
  holdings?: BrokerHoldingInput[];
  cashBalances?: BrokerCashInput[];
  shareTolerance?: number;
  cashTolerance?: number;
}

export interface ReconcileResponse {
  fileId: string;
  asOf: IsoDate;
  reconciled: boolean;
  shareTolerance: number;
  cashTolerance: number;
  holdingMatches: HoldingReconcileItem[];
  holdingDiscrepancies: HoldingReconcileItem[];
  missingInFolio: HoldingReconcileItem[];
  missingAtBroker: HoldingReconcileItem[];
  cashMatches: CashReconcileItem[];
  cashDiscrepancies: CashReconcileItem[];
}

export interface ReportingPeriodsReport {
  fileId: string;
  stored: boolean;
  periods: PeriodState[];
}

export interface RestoreResult {
  fileId: string;
  restoredBackupId: string;
  preRestoreBackupId: string;
  revision: number;
}

export interface RiskFigures {
  maxDrawdown: number | null;
  maxDrawdownHigh: IsoDate | null;
  maxDrawdownLow: IsoDate | null;
  maxDrawdownRecovered: IsoDate | null;
  longestDrawdown: RiskSpan | null;
  longestRecovery: RiskSpan | null;
  currentDrawdown: number | null;
  lastHigh: IsoDate | null;
  lastHighReturn: number | null;
  highestValue: number | null;
  highestValueDate: IsoDate | null;
  belowHighestValue: number | null;
  volatility: number | null;
  volatilityAnnualized: number | null;
  semiVolatility: number | null;
  sharpeRatio: number | null;
  riskFreeRate: number | null;
}

export interface RiskReport {
  fileId: string;
  filter: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  figures: RiskFigures;
  series: DrawdownPoint[];
}

export interface RiskSpan {
  from: IsoDate;
  to: IsoDate;
  days: number;
  open: boolean;
}

export interface SaveAccountingRulesRequest {
  content?: string;
  scope?: string;
  /** Optional: the `version` the edit started from. When the rules in effect for the file moved on, nothing is saved (409 rules-changed). Omitted = last write wins. */
  expectedVersion?: string;
}

export interface SaveBenchmarksRequest {
  /** Up to 3 ids as in the `benchmarks` parameter of the performance; replaces the stored choice. */
  ids: string[];
}

export interface SaveDashboardsRequest {
  /** Optional: the `version` the edit started from. When the dashboards changed since, nothing is saved (409 dashboards-changed). Omitted = last write wins. */
  expectedVersion?: string;
  /** All dashboards of the file in display order; replaces what is stored. */
  dashboards: DashboardInput[];
}

export interface SearchSource {
  id: string;
  name: string;
  state: 'PENDING' | 'DONE' | 'FAILED' | 'PAUSED' | 'SKIPPED';
  hits: number;
}

export interface SecurityCost {
  securityUuid: string;
  name: string;
  isin: string | null;
  paid: number;
  refunds: number;
  net: number;
  count: number;
  lastDate: IsoDate | null;
}

export interface SecurityDividends {
  securityUuid: string;
  name: string;
  isin: string | null;
  totalAmount: number;
  paymentsCount: number;
  lastPaymentDate: IsoDate | null;
  /** Years with a payment, newest first. */
  years: SecurityEarningsYear[];
}

export interface SecurityEarningsYear {
  year: number;
  gross: number;
  /** Gross amount per month (12 values); null without a payment. */
  months: (number | null)[];
}

export interface SecurityEventInfo {
  date: IsoDate;
  type: string;
  details: string | null;
}

export interface SecurityHit {
  key: string;
  securityUuid: string | null;
  name: string;
  isin: string | null;
  wkn: string | null;
  type: 'SHARE' | 'ETF' | 'FUND' | 'BOND' | 'CRYPTO' | 'INDEX' | 'OTHER';
  /** Trading venues, the best one for the file first (its base currency, then PP's order) */
  listings: SecurityListing[];
}

export interface SecurityHitReport {
  fileId: string;
  hit: SecurityHit;
  /** The hit may lack listings and offers of a source that is FAILED or PAUSED; ask again in a moment */
  sources: SearchSource[];
}

export interface SecurityInfo {
  uuid: string;
  name: string;
  isin: string | null;
  wkn: string | null;
  ticker: string | null;
  currency: string | null;
  feed: string | null;
  feedName: string | null;
  latestFeed: string | null;
  latestFeedName: string | null;
  targetCurrency: string | null;
  calendar: string | null;
  note: string | null;
  retired: boolean;
  latestPrice: number | null;
  latestPriceDate: IsoDate | null;
  changePct: number | null;
  previousPriceDate: IsoDate | null;
}

export interface SecurityListing {
  ticker: string | null;
  currency: string | null;
  /** Exchange code of the source, e.g. XETR */
  exchange: string | null;
  /** Readable name of the exchange */
  exchangeName: string | null;
  /** Quote feeds for this listing, the preferred one first: usable feeds before blocked ones, PP's quote service first when signed in, then feeds without account or key */
  offers: QuoteOffer[];
}

export interface SecurityMarket {
  ticker: string | null;
  currency: string | null;
  exchange: string | null;
}

export interface SecurityName {
  securityUuid: string;
  name: string;
}

export interface SecurityPerformanceItem {
  securityUuid: string;
  name: string;
  isin: string | null;
  ticker: string | null;
  securityCurrency: string | null;
  retired: boolean;
  closed: boolean;
  shares: number;
  currentPrice: number | null;
  currentPriceDate: IsoDate | null;
  allTimeRange: PriceRange | null;
  periodRange: PriceRange | null;
  marketValue: number;
  costBasis: number;
  averagePurchasePrice: number | null;
  totalGain: number;
  totalGainPct: number | null;
  ttwror: number | null;
  ttwrorAnnualized: number | null;
  irr: number | null;
  unrealizedGain: number;
  realizedGain: number;
  holdingsGain: number;
  holdingsGainPct: number | null;
  dividends: number;
  fees: number;
  taxes: number;
  dividendYieldOnCost: number | null;
  dividendYieldOnMarketValue: number | null;
  dividendYieldPerYear: number | null;
  dividendPaymentsCount: number;
  lastDividendDate: IsoDate | null;
  /** Payment periodicity detected by PP */
  dividendPeriodicity: 'NONE' | 'ANNUAL' | 'SEMIANNUAL' | 'QUARTERLY' | 'MONTHLY' | 'IRREGULAR' | 'INDEFINITE' | 'UNKNOWN';
}

export interface SecurityPerformanceReport {
  fileId: string;
  filter: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  /** Cost method used for cost basis, gains and dividend yield on cost */
  costMethod: 'fifo' | 'moving_average';
  securities: SecurityPerformanceItem[];
}

export interface SecurityPriceFigures {
  uuid: string;
  name: string;
  isin: string | null;
  ticker: string | null;
  currency: string | null;
  retired: boolean;
  latestPrice: number | null;
  latestPriceDate: IsoDate | null;
  changePct: number | null;
  previousPriceDate: IsoDate | null;
  changes: PeriodChange[];
  /** Highest and lowest price ever; null without prices. */
  allTimeRange: PriceRange | null;
  /** The limit price that is reached, or else the closest one; null without any. */
  limit: LimitState | null;
}

export interface SecurityPricesReport {
  fileId: string;
  asOf: IsoDate;
  securities: SecurityPriceFigures[];
}

export interface SecurityQuoteStatus {
  uuid: string;
  /** Feed of the closing prices; null when none was ever set. */
  feed: string | null;
  /** PP's name of that feed. */
  feedName: string | null;
  /** Day of the last closing price. */
  lastDate: IsoDate | null;
  /** `current`; `stale`: the source answers, but its last price is old (more than 7 days, for a source with rarer prices three times their usual distance); `error`: the last download failed and the prices are more than 4 days old; `needs-login` / `needs-key`: not asked without it; `manual`: prices are entered by hand; `manual-old`: so, and the last one is 30 days old or more; `no-source`: neither a source nor prices. */
  state: 'current' | 'stale' | 'error' | 'needs-login' | 'needs-key' | 'manual' | 'manual-old' | 'no-source';
  /** What the source answered (`error` only). */
  error: string | null;
  /** No new prices arrive although somebody needs them: the security is held, on a watchlist, in an active savings plan or an exchange rate. */
  needsAttention: boolean;
}

export interface SecurityRisk {
  maxDrawdown: number | null;
  maxDrawdownHigh: IsoDate | null;
  maxDrawdownLow: IsoDate | null;
  maxDrawdownRecovered: IsoDate | null;
  longestDrawdown: RiskSpan | null;
  volatility: number | null;
  volatilityAnnualized: number | null;
  semiVolatility: number | null;
}

export interface SecuritySearchCandidate {
  key: string;
  name: string | null;
  isin: string | null;
  wkn: string | null;
  ticker: string | null;
  currency: string | null;
  feed: string | null;
  feedUrl: string | null;
  exchange: string | null;
  source: string;
  markets: SecurityMarket[];
}

export interface SecuritySearchReport {
  fileId: string;
  query: string;
  complete: boolean;
  /** Number of sources that have finished (answered, failed or timed out) */
  answered: number;
  sources: SearchSource[];
  /** Best match first; securities of the file rank above online hits */
  results: SecurityHit[];
  totalCount: number;
}

export interface SecuritySearchResponse {
  query: string;
  results: SecuritySearchCandidate[];
  totalCount: number;
}

export interface SkippedDuplicateItem {
  index: number;
  type: string;
  date: IsoDate;
  externalId: string | null;
  reason: string;
}

export interface SourceStatus {
  id: string;
  name: string;
  kind: 'account' | 'api_key';
  required: boolean;
  ready: boolean;
  keys: KeyState[];
  securities: number;
  helpUrl: string | null;
  lastCheck: KeyCheck | null;
  /** Version of this source's keys (a counter); send it back as `expectedVersion` when changing them, so a change made elsewhere in the meantime is not overwritten (409 keys-changed). */
  version: string;
}

export interface StructureAssignment {
  uuid: string;
  name: string;
  kind: string;
  weight: number;
  usedForRebalancing: boolean;
}

export interface StructureCategory {
  id: string;
  name: string;
  color: string | null;
  note: string | null;
  weight: number;
  children: StructureCategory[];
  assignments: StructureAssignment[];
}

export interface StructureTaxonomy {
  id: string;
  name: string;
  rootId: string;
  categories: StructureCategory[];
}

export interface TaxonomiesReport {
  fileId: string;
  filter: string;
  currency: string;
  asOf: IsoDate;
  taxonomies: TaxonomyTree[];
}

export interface TaxonomyAssignmentInput {
  /** Taxonomy id from folio_list_taxonomies. */
  taxonomyId: string;
  /** Category id within that taxonomy. */
  categoryId: string;
  /** Weight in basis points, 1..10000 (default 10000 = 100%). */
  weight?: number;
}

export interface TaxonomyCategoryNode {
  id: string;
  name: string;
  color: string | null;
  targetWeight: number | null;
  actualValue: number;
  actualWeight: number | null;
  children: TaxonomyCategoryNode[];
  items: TaxonomyLeafItem[];
  positions: TaxonomyPositionItem[];
}

export interface TaxonomyHistoryCategory {
  id: string;
  name: string;
  color: string | null;
  values: number[];
  /** Share of the total value on each date as a ratio; null while the total is zero or negative. */
  weights: (number | null)[];
}

export interface TaxonomyHistoryReport {
  fileId: string;
  filter: string;
  taxonomyId: string;
  taxonomyName: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  dates: IsoDate[];
  categories: TaxonomyHistoryCategory[];
}

export interface TaxonomyLeafItem {
  kind: string;
  uuid: string;
  name: string;
  value: number;
  weight: number | null;
}

export interface TaxonomyPositionItem {
  id: string;
  uuid: string;
  name: string;
  ticker: string | null;
  type: string;
  marketValue: number;
  weight: number | null;
}

export interface TaxonomyStructure {
  fileId: string;
  taxonomies: StructureTaxonomy[];
}

export interface TaxonomyTree {
  id: string;
  name: string;
  totalValue: number;
  unassignedValue: number;
  /** Names of the positions assigned to more than 100 %: they count with more than their value, so the categories do not add up to the total. */
  overAssigned: string[];
  categories: TaxonomyCategoryNode[];
}

export interface TradeGroup {
  id: string;
  name: string;
  path: string[];
  entryValue: number;
  exitValue: number;
  profitLoss: number;
  returnPct: number | null;
  irr: number | null;
  averageHoldingPeriodDays: number;
  trades: TradeGroupMember[];
}

export interface TradeGroupMember {
  tradeId: string;
  weight: number;
}

export interface TradeItem {
  id: string;
  securityUuid: string;
  securityName: string;
  ticker: string | null;
  portfolioName: string | null;
  status: 'OPEN' | 'CLOSED';
  shares: number;
  entryDate: IsoDate;
  exitDate: IsoDate | null;
  holdingPeriodDays: number;
  entryValue: number;
  exitValue: number;
  profitLoss: number;
  returnPct: number | null;
  irr: number | null;
  currency: string;
}

export interface TradeWarning {
  securityUuid: string;
  securityName: string;
  reason: 'NO_HOLDINGS_FOR_SELL' | 'MISSING_HOLDINGS_FOR_SELL' | 'NO_HOLDINGS_FOR_TRANSFER' | 'MISSING_HOLDINGS_FOR_TRANSFER';
}

export interface TradesReport {
  fileId: string;
  filter: string;
  currency: string;
  status: 'all' | 'open' | 'closed';
  summary: TradesSummary;
  unfilteredTrades: number;
  trades: TradeItem[];
  groups: TradeGroup[] | null;
  warnings: TradeWarning[];
}

export interface TradesSummary {
  totalTrades: number;
  openTrades: number;
  closedTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number | null;
  totalProfitLoss: number;
  averageReturnPct: number | null;
  averageHoldingPeriodDays: number | null;
}

export interface TransactionDraft {
  fileId: string;
  /** UUID the draft was asked for. */
  uuid: string;
  /** Type in transactions.create terms. */
  type: 'BUY' | 'SELL' | 'DELIVERY_INBOUND' | 'DELIVERY_OUTBOUND' | 'DEPOSIT' | 'REMOVAL' | 'DIVIDENDS' | 'INTEREST' | 'INTEREST_CHARGE' | 'FEES' | 'FEES_REFUND' | 'TAXES' | 'TAX_REFUND' | 'TRANSFER' | 'SECURITY_TRANSFER';
  date: IsoDate;
  /** Booking time HH:mm, or HH:mm:ss when it has seconds; null for midnight. */
  time: string | null;
  amount: number;
  currency: string;
  shares: number | null;
  fees: number | null;
  taxes: number | null;
  fxRate: number | null;
  securityUuid: string | null;
  portfolioUuid: string | null;
  toPortfolioUuid: string | null;
  accountUuid: string | null;
  fromAccountUuid: string | null;
  toAccountUuid: string | null;
  externalId: string | null;
  note: string | null;
  /** Ex-dividend date of a dividend. */
  exDate: IsoDate | null;
}

export interface TransactionItem {
  uuid: string;
  date: IsoDate;
  dateTime: string;
  source: string;
  /** Transaction type (PP's own). */
  type: 'BUY' | 'SELL' | 'DELIVERY_INBOUND' | 'DELIVERY_OUTBOUND' | 'DEPOSIT' | 'REMOVAL' | 'DIVIDENDS' | 'INTEREST' | 'INTEREST_CHARGE' | 'FEES' | 'FEES_REFUND' | 'TAXES' | 'TAX_REFUND' | 'TRANSFER_IN' | 'TRANSFER_OUT';
  amount: number;
  currency: string;
  amountInReportingCurrency: number;
  shares: number;
  /** Price per share in the booking currency, before fees and taxes. */
  price: number | null;
  /** Price per share before fees and taxes in the currency it was paid in. */
  paidPrice: number | null;
  /** Currency of `paidPrice`: the original one of a converted booking, else the booking's; null without a price. */
  paidPriceCurrency: string | null;
  fees: number;
  taxes: number;
  securityUuid: string | null;
  securityName: string | null;
  securityIsin: string | null;
  portfolioUuid: string | null;
  portfolioName: string | null;
  accountUuid: string | null;
  accountName: string | null;
  note: string | null;
  externalId: string | null;
  fxRate: number | null;
  crossTransactionUuid: string | null;
  counterpartyUuid: string | null;
  counterpartyName: string | null;
  /** Ex-dividend date of a dividend. */
  exDate: IsoDate | null;
  /** Where the booking comes from, e.g. the imported file (PP's 'source'). */
  bookingSource: string | null;
}

export interface TransactionsPage {
  fileId: string;
  filter: string;
  currency: string;
  totalCount: number;
  limit: number;
  offset: number;
  transactions: TransactionItem[];
}

export interface TypeState {
  id: string;
  name: string;
  columnLabel: string | null;
  target: string | null;
  kind: string | null;
  writable: boolean;
}

export interface UnlockFileRequest {
  password?: string;
}

export interface UpdateInput {
  /** Security UUID. */
  uuid: string;
  /** New display name. */
  name?: string;
  /** ISIN; must stay unique in the file. Empty string clears it. */
  isin?: string;
  /** WKN; empty string clears it. */
  wkn?: string;
  /** Ticker symbol; empty string clears it. */
  ticker?: string;
  /** ISO 4217 currency. Only allowed while the security has no transactions. */
  currency?: string;
  /** ISO 4217 target currency (exchange-rate securities); empty string clears it. */
  targetCurrency?: string;
  /** Trading calendar id; empty string resets to the PP default. */
  calendar?: string;
  /** PP quote feed id for historical quotes. */
  feed?: string;
  /** Historical feed URL; empty string clears it. */
  feedUrl?: string;
  /** Latest-quote feed id; empty string = same as 'feed'. */
  latestFeed?: string;
  /** Latest-quote feed URL; empty string clears it. */
  latestFeedUrl?: string;
  /** What the feed needs besides ticker and URL, by PP property name, e.g. GENERIC-JSON-DATE and GENERIC-JSON-CLOSE (JSON paths). GET /quote-feeds lists them per feed. Properties not named stay; an empty string clears one. */
  feedProperties?: Record<string, string>;
  /** Note; empty string clears it. */
  note?: string;
  /** Retired (inactive) flag. */
  retired?: boolean;
  /** Download historical quotes after the update. */
  fetchQuotes?: boolean;
}

export interface WatchlistState {
  name: string;
  /** Table columns in display order (defaults until set, see watchlist.update `columns`). */
  columns: string[];
  securities: SecurityPriceFigures[];
}

export interface WatchlistsReport {
  fileId: string;
  watchlists: WatchlistState[];
}

export interface WealthReport {
  fileId: string;
  filter: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  dates: IsoDate[];
  totalValue: number[];
  investedCapital: number[];
  gain: number[];
  earnings: number[];
  fees: number[];
  taxes: number[];
}

export interface WriteWarning {
  /** Stable warning code; clients translate warnings.<code>. */
  code: string;
  /** Parameters of the translated warning message. */
  params: Record<string, unknown>;
  /** English warning text for API/MCP clients and logs. */
  message: string;
}

export interface YahooAnswer {
  fileId: string;
  /** UUIDs of the securities that now take the latest quote from Yahoo Finance. */
  switched: string[];
  /** Securities left as they are. */
  refused: YahooRefusal[];
}

export interface YahooAnswerRequest {
  /** The securities of the offer to switch; an empty list declines it. */
  securityUuids?: string[];
}

export interface YahooCandidate {
  securityUuid: string;
  name: string;
  ticker: string;
  /** Id of the feed that is asked for the latest quote now. */
  feed: string;
  /** PP's name of that feed. */
  source: string;
  reason: 'end-of-day-only' | 'needs-plan';
}

export interface YahooOffer {
  fileId: string;
  /** Whether somebody accepted or declined it before; the web UI then only shows it in the settings. */
  answered: boolean;
  /** Held securities whose sources have closing prices only and that have a ticker to ask Yahoo Finance with. */
  securities: YahooCandidate[];
}

export interface YahooRefusal {
  securityUuid: string;
  name: string;
  ticker: string;
  /** no-quote: Yahoo does not know the ticker; other-currency: its price is in another currency; price-differs: its price is far from the last close, probably another security. */
  reason: 'no-quote' | 'other-currency' | 'price-differs' | 'rate-limited' | 'error';
}

export interface YearReturns {
  year: number;
  months: (number | null)[];
  total: number;
}

export interface YearlyCost {
  year: number;
  paid: number;
  refunds: number;
  net: number;
  count: number;
}

export interface YearlyEarnings {
  year: number;
  dividends: number;
  interest: number;
  taxes: number;
  net: number;
  paymentsCount: number;
}
