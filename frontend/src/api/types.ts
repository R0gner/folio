/**
 * A calendar day `YYYY-MM-DD` (Java `LocalDate`), not an instant: format it with `formatDate`, turn it into
 * a `Date` only via `lib/dates` (`parseIsoDate`). `new Date('2024-06-03')` is UTC midnight and shows the
 * previous day west of UTC.
 */
export type IsoDate = string & { readonly __isoDate: true };

export interface ProblemDetail {
  type?: string;
  title?: string;
  status: number;
  /** English text for agents and logs; the UI prefers the translated `code`. */
  detail?: string;
  instance?: string;
  /** Stable error code (backend ErrorCode); translated via `errors.<code>`. */
  code?: string;
  params?: Record<string, string | number>;
}

export interface AuthStatusResponse {
  authMode: 'none' | 'password';
  authenticated: boolean;
}

export interface AuthActionResponse {
  authenticated: boolean;
}

export interface HealthResponse {
  status: string;
  version: string;
  ppCoreVersion: string;
  authMode: 'none' | 'password';
  filesLoaded: number;
  readOnly?: boolean;
}

export interface PortfolioFileSummary {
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
  files: PortfolioFileSummary[];
}

export interface PortfolioAccountSummary {
  uuid: string;
  name: string;
  referenceAccountUuid: string | null;
  retired: boolean;
  marketValue: number;
  positionsCount: number;
}

export interface CashAccountSummary {
  uuid: string;
  name: string;
  currency: string;
  retired: boolean;
  balance: number;
  balanceInReportingCurrency: number;
}

export interface AccountsResponse {
  fileId: string;
  currency: string;
  asOf: IsoDate;
  /** Sum of all cash accounts, converted to `currency`. */
  cashTotal: number;
  /** Market value of all depots, in `currency`. */
  securitiesTotal: number;
  portfolios: PortfolioAccountSummary[];
  accounts: CashAccountSummary[];
}

export type LedgerKind = 'ACCOUNT' | 'PORTFOLIO';

export interface LedgerPosition {
  securityUuid: string;
  name: string;
  isin: string | null;
  securityCurrency: string;
  shares: number;
  price: number;
  priceDate: IsoDate | null;
  /** In the report's `reportingCurrency`. */
  marketValue: number;
  weight: number;
}

export interface LedgerEntry {
  uuid: string;
  date: IsoDate;
  dateTime: string;
  type: string;
  /** Accounts: signed (inflow positive). Depots: gross transaction value. */
  amount: number;
  currency: string;
  /** Running account balance after this booking; null for depots. */
  balance: number | null;
  /** Depots: signed share delta (outbound negative). */
  shares: number;
  fees: number;
  taxes: number;
  securityUuid: string | null;
  securityName: string | null;
  counterpartyUuid: string | null;
  counterpartyName: string | null;
  note: string | null;
  /** Folio's idempotency key, stored as `[ref:…]` in the PP note (not part of `note`). */
  externalId: string | null;
}

/** Read-only statement of one cash account or depot (entries newest first). */
export interface LedgerResponse {
  fileId: string;
  uuid: string;
  kind: LedgerKind;
  name: string;
  /** Account currency (accounts) or reporting currency (depots). */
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

export interface OverviewKpis {
  totalValue: number;
  securitiesValue: number;
  cashValue: number;
  investedCapital: number;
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
  dayChange: number | null;
  dayChangePct: number | null;
}

export interface AllocationSlice {
  id: string;
  name: string;
  color: string | null;
  value: number;
  weight: number;
}

export interface OverviewAllocation {
  taxonomyId: string | null;
  taxonomyName: string;
  slices: AllocationSlice[];
}

export interface OverviewResponse {
  fileId: string;
  filter: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  kpis: OverviewKpis;
  allocation: OverviewAllocation;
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
  averagePurchasePrice: number | null;
  unrealizedGain: number;
  unrealizedGainPct: number | null;
  realizedGain?: number;
  totalGain?: number;
  totalGainPct?: number | null;
  ttwror?: number | null;
  irr?: number | null;
  closed?: boolean;
  weight: number;
  dividendsTotal: number;
  retired: boolean;
}

export interface HoldingCashAccount {
  accountUuid: string;
  name: string;
  accountCurrency: string;
  balance: number;
  valueInReportingCurrency: number;
  weight: number;
}

export interface HoldingsResponse {
  fileId: string;
  filter: string;
  currency: string;
  asOf: IsoDate;
  totalValue: number;
  securitiesValue: number;
  cashValue: number;
  holdings: HoldingItem[];
  cashAccounts: HoldingCashAccount[];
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
  maxDrawdownFrom: string | null;
  maxDrawdownTo: string | null;
}

export interface PerformanceSeriesPoint {
  date: IsoDate;
  totalValue: number;
  investedCapital: number;
  accumulatedReturn: number;
  delta: number;
  netTransfer: number;
}

export interface PerformanceCashflowItem {
  type: 'DEPOSIT' | 'REMOVAL' | 'DELIVERY_INBOUND' | 'DELIVERY_OUTBOUND' | string;
  label: string;
  amount: number;
}

export interface PerformanceCashflow {
  date: IsoDate;
  netAmount: number;
  items: PerformanceCashflowItem[];
}

export interface PerformanceResponse {
  fileId: string;
  filter: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  kpis: PerformanceKpis;
  series: PerformanceSeriesPoint[];
  cashflows?: PerformanceCashflow[];
}

export interface InstrumentSecurity {
  uuid: string;
  name: string;
  isin: string | null;
  wkn: string | null;
  ticker: string | null;
  /** Null for securities without currency (PP indices). */
  currency: string | null;
  feed: string | null;
  note: string | null;
  retired: boolean;
  latestPrice: number | null;
  latestPriceDate: IsoDate | null;
  /** Ratio against the price before the latest one; same number as in the watchlist. */
  changePct: number | null;
  previousPriceDate: IsoDate | null;
}

export interface InstrumentPosition {
  shares: number;
  marketValue: number;
  costBasis: number;
  averagePurchasePrice: number | null;
  unrealizedGain: number;
  unrealizedGainPct: number | null;
  realizedGain: number;
  dividendsTotal: number;
  irr: number | null;
  ttwror: number | null;
}

export interface PricePoint {
  date: IsoDate;
  close: number;
}

export interface InstrumentTransaction {
  uuid: string;
  date: IsoDate;
  dateTime: string;
  type: string;
  amount: number;
  currency: string;
  shares: number | null;
  price: number | null;
  /** Execution price per share (fees/taxes excluded) in the security's quote currency; trades only. */
  grossPricePerShare: number | null;
  fees: number;
  taxes: number;
  portfolioName: string | null;
  accountName: string | null;
  note: string | null;
}

export interface InstrumentDetailResponse {
  fileId: string;
  currency: string;
  security: InstrumentSecurity;
  position: InstrumentPosition;
  prices: PricePoint[];
  transactions: InstrumentTransaction[];
}

export interface DividendByMonth {
  year: number;
  month: number;
  yearMonth: string;
  dividends: number;
  interest: number;
  taxes: number;
  net: number;
}

export interface DividendByYear {
  year: number;
  dividends: number;
  interest: number;
  taxes: number;
  net: number;
}

export interface DividendBySecurity {
  securityUuid: string;
  name: string;
  isin: string | null;
  totalAmount: number;
  paymentsCount: number;
  lastPaymentDate: IsoDate | null;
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
  shares: number | null;
}

export interface DividendsResponse {
  fileId: string;
  filter: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  totalDividends: number;
  totalInterest: number;
  totalTaxes: number;
  netEarnings: number;
  byMonth: DividendByMonth[];
  byYear: DividendByYear[];
  bySecurity: DividendBySecurity[];
  payments: DividendPayment[];
}

export interface TaxonomyItem {
  kind: 'SECURITY' | 'ACCOUNT' | string;
  uuid: string;
  name: string;
  value: number;
  weight: number;
}

export interface TaxonomyPositionItem {
  id: string;
  uuid: string;
  name: string;
  ticker: string | null;
  type: 'security' | 'account' | string;
  marketValue: number;
  weight: number;
}

export interface TaxonomyCategory {
  id: string;
  name: string;
  color: string | null;
  targetWeight: number | null;
  actualValue: number;
  actualWeight: number;
  children: TaxonomyCategory[];
  items: TaxonomyItem[];
  positions?: TaxonomyPositionItem[];
}

export interface TaxonomyDetail {
  id: string;
  name: string;
  totalValue: number;
  unassignedValue: number;
  categories: TaxonomyCategory[];
}

export interface TaxonomiesResponse {
  fileId: string;
  filter: string;
  currency: string;
  asOf: IsoDate;
  taxonomies: TaxonomyDetail[];
}

export interface TaxonomyHistorySeries {
  id: string;
  name: string;
  color: string | null;
  values: number[];
}

export interface TaxonomyHistoryResponse {
  fileId: string;
  filter: string;
  taxonomyId: string;
  taxonomyName: string;
  currency: string;
  from: IsoDate;
  to: IsoDate;
  dates: string[];
  categories: TaxonomyHistorySeries[];
}

export interface TransactionItem {
  uuid: string;
  date: IsoDate;
  dateTime: string;
  source: 'PORTFOLIO' | 'ACCOUNT' | string;
  type: string;
  amount: number;
  currency: string;
  amountInReportingCurrency: number;
  shares: number | null;
  price: number | null;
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
}

export interface TransactionsResponse {
  fileId: string;
  filter: string;
  currency: string;
  totalCount: number;
  limit: number;
  offset: number;
  transactions: TransactionItem[];
}

export interface QuoteRefreshResponse {
  fileId: string;
  revision: number;
  updatedSecurities: number;
  failedSecurities: number;
  skippedSecurities: number;
  saved: boolean;
  durationMs: number;
  errors: string[];
  /** Skipped: their quote source has no API key / login in Folio yet (see notices). */
  missingCredentials?: number;
}

export type TradeStatus = 'OPEN' | 'CLOSED';
export type TradeStatusFilter = 'all' | 'open' | 'closed';
export type TradeSortField =
  | 'entryDate'
  | 'exitDate'
  | 'security'
  | 'shares'
  | 'entryValue'
  | 'exitValue'
  | 'profitLoss'
  | 'returnPct'
  | 'irr'
  | 'holdingPeriodDays';

export const TRADE_SORT_FIELDS: readonly TradeSortField[] = [
  'entryDate',
  'exitDate',
  'holdingPeriodDays',
  'shares',
  'entryValue',
  'exitValue',
  'profitLoss',
  'returnPct',
  'irr',
  'security',
];

export interface TradeItem {
  id: string;
  securityUuid: string;
  securityName: string;
  ticker: string | null;
  portfolioName: string | null;
  status: TradeStatus;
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

export interface BackupItem {
  backupId: string;
  createdAt: string;
  sizeBytes: number;
  sha256: string;
  /** Audit entry of the write that took this snapshot; null when the log no longer holds it. */
  trigger: AuditEntry | null;
}

export interface BackupsResponse {
  fileId: string;
  backups: BackupItem[];
}

export interface RestoreBackupResponse {
  fileId: string;
  restoredBackupId: string;
  preRestoreBackupId: string;
  revision: number;
}

export interface AuditEntry {
  timestamp: string;
  action: string;
  summary: string;
  backupId: string | null;
  transactionUuids: string[];
  source: string | null;
  /** Catalog operations of a changeset (empty for other actions). */
  operations?: string[];
  /** One item per applied operation (empty for actions outside the operation core). */
  changes?: AuditChange[];
}

export interface AuditChange {
  /** Catalog operation, e.g. `instrument.update`. */
  op: string;
  /** Display name of the touched entity. */
  target: string | null;
  /** Fields whose value changed (update operations). */
  fields: string[];
  /** Prices / transactions the operation touched. */
  count: number | null;
  /** English one-liner from the backend (fallback text). */
  summary: string;
}

export interface AuditResponse {
  fileId: string;
  /** One page, newest first. */
  entries: AuditEntry[];
  offset: number;
  totalCount: number;
}

export interface AccountingRulesResponse {
  fileId: string;
  custom?: boolean;
  source: string;
  content?: string;
  markdown: string;
}

export type CsvImportPreset = 'auto' | 'traderepublic' | 'xtb' | 'scalable' | 'generic';

export interface ImportFileResult {
  filename: string;
  extractorLabel: string | null;
  itemCount: number;
  errors: string[];
}

/** One analyzed document of a streamed PDF preview; `done` counts in completion order. */
export interface ImportFileProgress {
  index: number;
  done: number;
  total: number;
  file: ImportFileResult;
}

export interface ImportPreviewItem {
  index: number;
  filename: string;
  type: string;
  date: IsoDate;
  securityName: string | null;
  isin: string | null;
  ticker: string | null;
  shares: number | null;
  amount: number;
  fees: number;
  taxes: number;
  currency: string;
  duplicate: boolean;
  duplicateReason: string | null;
  warnings: string[];
}

export interface ImportResponse {
  fileId: string;
  dryRun: boolean;
  revision: number;
  backupId: string | null;
  importedCount: number;
  skippedDuplicates: number;
  files: ImportFileResult[];
  items: ImportPreviewItem[];
}

export interface TradesResponse {
  fileId: string;
  filter: string;
  currency: string;
  status: TradeStatusFilter;
  summary: TradesSummary;
  trades: TradeItem[];
  warnings?: string[];
}

export type TimeframeKey = '1M' | '3M' | 'YTD' | '1Y' | '3Y' | '5Y' | 'MAX';

export type ReportingPeriodType =
  | 'LAST_YEARS_MONTHS' | 'LAST_DAYS' | 'LAST_TRADING_DAYS' | 'SINCE' | 'FROM_TO' | 'YEAR'
  | 'YEAR_TO_DATE' | 'CURRENT_WEEK' | 'CURRENT_MONTH' | 'CURRENT_QUARTER'
  | 'PREVIOUS_DAY' | 'PREVIOUS_TRADING_DAY' | 'PREVIOUS_WEEK' | 'PREVIOUS_MONTH' | 'PREVIOUS_QUARTER'
  | 'PREVIOUS_YEAR' | 'PAST' | 'FUTURE' | 'UNKNOWN';

/** A PP custom reporting period ("Berichtszeitraum") with its interval as of today. */
export interface ReportingPeriod {
  code: string;
  type: ReportingPeriodType;
  params: { years?: number; months?: number; days?: number; from?: IsoDate; to?: IsoDate; year?: number };
  /** PP's interval start (the day before the first day); pass it on as `from`. */
  from: IsoDate;
  to: IsoDate;
}

export interface ReportingPeriodsResponse {
  fileId: string;
  /** False while the file holds no list and PP's defaults are shown. */
  stored: boolean;
  periods: ReportingPeriod[];
}

/** The global timeframe: a preset or one of the file's reporting periods (range kept for the first render). */
export type Timeframe = TimeframeKey | { code: string; from: IsoDate; to: IsoDate };

export interface PatchAccountRequest {
  retired: boolean;
  source?: string;
}

export interface AccountMutationResponse {
  fileId: string;
  revision: number;
  backupId: string;
  uuid: string;
  kind: LedgerKind;
  name: string;
  retired: boolean;
}

// --- Watchlists (PP watchlists; addressed by name) ---

export interface WatchlistEntry {
  uuid: string;
  name: string;
  isin: string | null;
  ticker: string | null;
  /** Null for securities without currency (PP indices). */
  currency: string | null;
  latestPrice: number | null;
  latestPriceDate: IsoDate | null;
  /** Ratio against the price before the latest one (with daily quotes: the previous trading day). */
  changePct: number | null;
  previousPriceDate: IsoDate | null;
}

export interface Watchlist {
  name: string;
  securities: WatchlistEntry[];
}

export interface WatchlistsResponse {
  fileId: string;
  watchlists: Watchlist[];
}

/** Security master data as listed by `GET /instruments` (fields the UI uses). */
export interface InstrumentListItem {
  uuid: string;
  name: string;
  isin: string | null;
  wkn: string | null;
  ticker: string | null;
  /** Null for securities without currency (PP indices). */
  currency: string | null;
  retired: boolean;
}

export interface InstrumentsResponse {
  fileId: string;
  instruments: InstrumentListItem[];
}

/** One change of a `POST /changes` changeset (see docs/api-contract.md, operation catalog). */
export interface Change {
  op: string;
  /** `$name` that later changes of the same changeset use in place of the new object's UUID. */
  ref?: string;
  input: Record<string, unknown>;
}

export interface ChangesResponse {
  fileId: string;
  revision: number;
  backupId: string | null;
  changed: boolean;
  /** Per change, in order; `result` is the operation's own response record. */
  results: { op: string; uuid: string | null; changed: boolean; result: unknown }[];
}

// --- Quote sources & notices ---

export type NoticeKind =
  | 'quote-source-missing'
  | 'quote-source-expired'
  | 'quote-key-rejected'
  | 'quote-refresh-failed'
  | 'quote-feed-discontinued';

/** A problem that stays until it is fixed; derived from the current state, never dismissed. */
export interface FolioNotice {
  id: string;
  kind: NoticeKind;
  severity: 'warning' | 'error';
  count: number;
  sourceId: string | null;
  sourceName: string | null;
  /** `account` | `api_key` for missing credentials, the provider's error text for failed refreshes. */
  detail: string | null;
  action: 'quote-sources' | null;
  message: string;
  /** Affected securities with their own error text (failed refreshes). */
  items: { name: string; detail: string | null; fileId: string | null; securityUuid: string | null }[];
}

/** An unexpected backend error, grouped by kind and place; open until marked done. */
export interface ErrorLogEntry {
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

export interface NoticeList {
  /** Warnings: derived from state, gone once fixed. */
  notices: FolioNotice[];
  /** Errors: unexpected failures, open until marked done. */
  errorLog: ErrorLogEntry[];
  warnings: number;
  errors: number;
}

export interface QuoteSourceKey {
  key: string;
  set: boolean;
  /** Masked tail of the stored key (`••••1234`); the key itself never leaves the server. */
  hint: string | null;
}

export interface QuoteSource {
  id: string;
  name: string;
  kind: 'account' | 'api_key';
  required: boolean;
  ready: boolean;
  keys: QuoteSourceKey[];
  /** Securities (all files) whose quotes come from this source. */
  securities: number;
  helpUrl: string | null;
  /** Last test fetch with the stored key (runs after every key change and on "Check"). */
  lastCheck: { at: string; ok: boolean; security: string | null; error: string | null } | null;
}

export interface QuoteSourcesStatus {
  sources: QuoteSource[];
  ppAccount: {
    loggedIn: boolean;
    expired: boolean;
    email: string | null;
    plan: string | null;
    lastCheckAt: string | null;
    lastCheckResult: string | null;
  };
  prefsFile: { path: string; present: boolean; importedAt: string | null };
}

export interface PrefsImportResult {
  imported: string[];
  keys: number;
}
