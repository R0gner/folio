/**
 * API types of the web UI. Everything that mirrors a Java record of the REST API comes from `generated.ts`
 * (generated from the backend, see docs/api-contract.md "OpenAPI"); the names here are the UI's names for
 * them. Only types the backend has no record for (query parameter values, UI-side unions) are written here.
 */
import type { IsoDate, PeriodState } from './generated';

export type {
  AccountingRulesResponse,
  AccountCost,
  AccountEarnings,
  AccountItem as CashAccountSummary,
  AccountMutationResponse,
  AccountsSummary as AccountsResponse,
  AuditEntry,
  AttributesReport,
  AuditLogResponse as AuditResponse,
  AuthActionResponse,
  AuthStatusResponse,
  CalculationItem,
  CalculationLine,
  CashHoldingItem,
  BackupItem,
  BackupsListResponse as BackupsResponse,
  CashflowDay as PerformanceCashflow,
  ChangeDetail as AuditChange,
  ChangeRequest as Change,
  ChangesetResponse as ChangesResponse,
  Benchmark,
  BenchmarksResponse,
  Contributor,
  ContributorsReport as ContributorsResponse,
  CostCalendarCell,
  CostReport as CostsResponse,
  Dashboard,
  DashboardInput,
  DashboardWidget,
  DashboardsResponse,
  DeleteFileResponse,
  CsvColumn,
  CsvLayout,
  CsvMapping,
  CsvTemplatesResponse,
  DividendsReport as DividendsResponse,
  EarningsCalendarCell,
  ErrorEntry as ErrorLogEntry,
  FileSummary as PortfolioFileSummary,
  FilesResponse,
  LockedFile as LockedPortfolioFile,
  HealthResponse,
  HoldingGroup,
  HoldingItem,
  HoldingsReport as HoldingsResponse,
  ImportedFileSummary as ImportFileResult,
  ImportedItemPreview as ImportPreviewItem,
  ImportFileProgress,
  ImportProblem,
  ImportResponse,
  ImportResult as PrefsImportResult,
  ImportStreamLine,
  InstrumentDetail as InstrumentDetailResponse,
  InstrumentsListReport as InstrumentsResponse,
  InstrumentTransaction,
  IsoDate,
  LedgerEntry,
  LedgerPosition,
  LedgerReport as LedgerResponse,
  LimitState,
  LiveDay,
  LiveGap,
  LiveReport,
  LiveSecurityDay,
  LiveSettings,
  RebalancingCategory,
  RebalancingPosition,
  RebalancingReport,
  YahooAnswer,
  YahooOffer,
  LoginStart,
  MonthlyCost,
  MonthlyReturnsReport as MonthlyReturnsResponse,
  MonthlyEarnings as DividendByMonth,
  Notice as FolioNotice,
  NoticeList,
  OverviewReport as OverviewResponse,
  PatchAccountRequest,
  PerformanceCalculation as PerformanceCalculationResponse,
  PerformancePoint as PerformanceSeriesPoint,
  PerformanceReport as PerformanceResponse,
  PeriodChange,
  PriceRange,
  SecurityPriceFigures,
  SecurityPricesReport,
  PortfolioItem as PortfolioAccountSummary,
  PeriodState as ReportingPeriod,
  DrawdownPoint,
  RiskFigures,
  RiskReport,
  SecurityRisk,
  RiskSpan,
  WealthReport,
  PricePoint,
  ProblemDetail,
  QuarterlyCost,
  QuarterlyEarnings as DividendByQuarter,
  QuoteRefreshResult as QuoteRefreshResponse,
  QuoteSourcesStatus,
  QuoteFeedInfo,
  QuoteFeedList,
  QuoteOffer,
  QuotePreview,
  StructureAssignment,
  StructureCategory,
  StructureTaxonomy,
  TaxonomyStructure,
  PlanState,
  PlanOverviewItem,
  PlansOverview,
  PlansReport,
  InstrumentMetadata,
  SecurityEventInfo,
  SearchSource,
  SecurityHit,
  SecurityHitReport,
  SecurityInfo,
  SecurityListing,
  SecuritySearchReport,
  FeedSetting,
  QuoteStatusReport,
  SecurityQuoteStatus,
  FeedTestInput,
  FeedTestResult,
  HistoryDifference,
  ClientFiltersReport as ClientFiltersResponse,
  ClientFilterState,
  ReportingPeriodsReport as ReportingPeriodsResponse,
  RestoreResult as RestoreBackupResponse,
  SecurityCost,
  SecurityDividends as DividendBySecurity,
  SecurityPerformanceItem,
  SecurityPerformanceReport as SecurityPerformanceResponse,
  SourceStatus as QuoteSource,
  TaxonomiesReport as TaxonomiesResponse,
  TaxonomyCategoryNode as TaxonomyCategory,
  TaxonomyHistoryCategory as TaxonomyHistorySeries,
  TaxonomyHistoryReport as TaxonomyHistoryResponse,
  TaxonomyPositionItem,
  TaxonomyTree as TaxonomyDetail,
  TradeGroup,
  TradeItem,
  TradeWarning,
  TradesReport as TradesResponse,
  TransactionDraft,
  TransactionItem,
  TransactionsPage as TransactionsResponse,
  TypeState as AttributeTypeInfo,
  WatchlistState as Watchlist,
  WatchlistsReport as WatchlistsResponse,
  WriteWarning,
  YearlyCost,
  YearlyEarnings as DividendByYear,
} from './generated';

export type ReportingPeriodType = PeriodState['type'];

/** `status` query parameter of `GET /trades`. */
export type TradeStatusFilter = 'all' | 'open' | 'closed';
/** `result` query parameter of `GET /trades`. */
export type TradeResultFilter = 'all' | 'profit' | 'loss';
/** `lots` query parameter of `GET /trades`: `separate` makes every purchase a trade of its own. */
export type TradeLots = 'combined' | 'separate';
/** `sortBy` query parameter of `GET /trades`. */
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

/** `preset` form field of `POST /import/csv`. */
/** One of Folio's presets, or the name of a saved template. */
export type CsvImportPreset = 'auto' | 'traderepublic' | 'xtb' | 'scalable' | 'generic' | (string & {});

export type CostMethod = 'fifo' | 'moving_average';

export type TimeframeKey = '1M' | '3M' | 'YTD' | '1Y' | '3Y' | '5Y' | 'MAX';

/** The global timeframe: a preset or one of the file's reporting periods (range kept for the first render). */
export type Timeframe = TimeframeKey | { code: string; from: IsoDate; to: IsoDate };
