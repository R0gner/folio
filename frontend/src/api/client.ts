import type {
  AttributesReport,
  AccountingRulesResponse,
  AccountMutationResponse,
  AccountsResponse,
  ImportFileProgress,
  ImportStreamLine,
  IsoDate,
  LedgerResponse,
  LiveDay,
  LiveReport,
  LiveSecurityDay,
  LiveSettings,
  YahooAnswer,
  YahooOffer,
  LoginStart,
  PatchAccountRequest,
  AuditResponse,
  AuthActionResponse,
  AuthStatusResponse,
  BackupsResponse,
  CostsResponse,
  CostMethod,
  CsvImportPreset,
  CsvMapping,
  CsvTemplatesResponse,
  DashboardInput,
  DashboardsResponse,
  DeleteFileResponse,
  DividendsResponse,
  FilesResponse,
  PortfolioFileSummary,
  HealthResponse,
  HoldingsResponse,
  ImportResponse,
  InstrumentDetailResponse,
  OverviewResponse,
  BenchmarksResponse,
  ContributorsResponse,
  MonthlyReturnsResponse,
  PerformanceCalculationResponse,
  PerformanceResponse,
  ProblemDetail,
  NoticeList,
  PrefsImportResult,
  QuoteRefreshResponse,
  QuoteStatusReport,
  QuoteSourcesStatus,
  QuoteFeedList,
  QuotePreview,
  TaxonomyStructure,
  PlansOverview,
  PlansReport,
  FeedTestInput,
  FeedTestResult,
  RestoreBackupResponse,
  SecurityHitReport,
  SecurityPerformanceResponse,
  SecuritySearchReport,
  RebalancingReport,
  TaxonomiesResponse,
  TaxonomyHistoryResponse,
  TimeframeKey,
  TradeSortField,
  TradesResponse,
  TradeLots,
  TradeResultFilter,
  TradeStatusFilter,
  TransactionDraft,
  TransactionsResponse,
  Change,
  ChangesResponse,
  InstrumentsResponse,
  WatchlistsResponse,
  ClientFiltersResponse,
  ReportingPeriodsResponse,
  RiskReport,
  WealthReport,
  SecurityPricesReport,
} from './types';
import type {
  ChangesetRequest,
  CreateFileRequest,
  KeysRequest,
  LiveSettingsRequest,
  YahooAnswerRequest,
  LoginCompleteRequest,
  LoginRequest,
  SaveAccountingRulesRequest,
  SaveBenchmarksRequest,
  SaveDashboardsRequest,
  UnlockFileRequest,
} from './generated';
import { dayBefore, timeframeStart } from '@/lib/dates';

export const IS_DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';

export class ApiError extends Error {
  public readonly status: number;
  public readonly problem?: ProblemDetail;

  constructor(status: number, message: string, problem?: ProblemDetail) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
  }
}

/** The request never reached Folio (server down, offline). */
export class NetworkError extends Error {
  constructor() {
    super('Folio is not reachable');
    this.name = 'NetworkError';
  }
}

/** `fetch` whose connection failures become a {@link NetworkError}; aborts stay aborts. */
async function apiFetch(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(`/api/v1${path}`, init);
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new NetworkError();
  }
}

/**
 * Runs a request that fails with a {@link NetworkError} when the browser is or goes offline,
 * instead of waiting on a connection that may never answer.
 */
export async function failWhenOffline<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new NetworkError();
  const controller = new AbortController();
  const abort = () => controller.abort();
  window.addEventListener('offline', abort);
  try {
    return await run(controller.signal);
  } catch (e) {
    if (controller.signal.aborted) throw new NetworkError();
    throw e;
  } finally {
    window.removeEventListener('offline', abort);
  }
}

export type UnauthorizedReason = 'folio' | 'external';
type UnauthorizedHandler = (reason: UnauthorizedReason) => void;
let onUnauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorizedHandler = handler;
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      sp.set(key, String(value));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

async function toApiError(res: Response, contentType: string): Promise<ApiError> {
  let problem: ProblemDetail | undefined;
  try {
    problem = (await res.json()) as ProblemDetail;
  } catch {
    // non-JSON error body
  }
  if (res.status === 401) {
    const isFolioUnauthorized =
      contentType.includes('application/problem+json') &&
      typeof problem?.type === 'string' &&
      problem.type.startsWith('https://folio.local/problems/');
    onUnauthorizedHandler?.(isFolioUnauthorized ? 'folio' : 'external');
  }
  const message = problem?.detail || problem?.title || `HTTP ${res.status}`;
  return new ApiError(res.status, message, problem);
}

/** Form field `targets`: where the documents of one bank, or a single one, go. */
export interface ImportRequestTarget {
  document: string | null;
  bank: string | null;
  portfolioUuid: string | null;
  accountUuids: string[];
}

/** Form field `securities`: a security of the file for one only the documents name. */
export interface ImportRequestSecurity {
  key: string;
  securityUuid: string;
}

/** Where an import goes and PP's options for all its entries. */
export interface ImportSettings {
  targets: ImportRequestTarget[];
  securities: ImportRequestSecurity[];
  convertToDelivery: boolean;
  removeDividends: boolean;
  importNotes: boolean;
}

function appendImportSettings(fd: FormData, settings: ImportSettings): void {
  fd.append('targets', JSON.stringify(settings.targets));
  fd.append('securities', JSON.stringify(settings.securities));
  fd.append('convertToDelivery', String(settings.convertToDelivery));
  fd.append('removeDividends', String(settings.removeDividends));
  fd.append('importNotes', String(settings.importNotes));
}

/** Reads an NDJSON PDF preview: reports each analyzed file, resolves with the final result. */
async function requestImportStream(
  path: string,
  body: FormData,
  onFile: (progress: ImportFileProgress) => void,
): Promise<ImportResponse> {
  const res = await apiFetch(path, {
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/x-ndjson' },
    body,
  });
  const contentType = res.headers.get('content-type') ?? '';
  if (!res.ok) throw await toApiError(res, contentType);
  if (!contentType.includes('application/x-ndjson') || !res.body) {
    onUnauthorizedHandler?.('external');
    throw new ApiError(401, 'External authentication required');
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += value ?? '';
    const lines = buffer.split('\n');
    buffer = done ? '' : (lines.pop() ?? '');
    for (const raw of lines) {
      if (!raw.trim()) continue;
      const line = JSON.parse(raw) as ImportStreamLine;
      if (line.type === 'file') onFile(line.progress);
      else if (line.type === 'result') return line.response;
      else throw new ApiError(line.problem.status, line.problem.detail || line.problem.title || 'Import failed', line.problem);
    }
    if (done) throw new ApiError(500, 'Import preview ended without a result');
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
  const res = await apiFetch(path, {
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(init?.body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
    ...init,
  });

  const contentType = res.headers.get('content-type') ?? '';

  if (!res.ok) throw await toApiError(res, contentType);

  if (contentType.includes('text/html')) {
    onUnauthorizedHandler?.('external');
    throw new ApiError(401, 'External authentication required');
  }

  return (await res.json()) as T;
}

// --- Static Demo Mode support (serves pre-exported PP Core JSON from public/demo-api) ---

const demoCache = new Map<string, Promise<unknown>>();

function fetchDemoJson<T>(relativePath: string): Promise<T> {
  const base = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;
  const url = `${base}demo-api/${relativePath}`;
  const existing = demoCache.get(url);
  if (existing) return existing as Promise<T>;

  const promise = fetch(url, { headers: { Accept: 'application/json' } }).then(async (res) => {
    if (!res.ok) {
      throw new ApiError(res.status, `Demo asset not found: ${relativePath}`);
    }
    return (await res.json()) as T;
  });
  demoCache.set(url, promise);
  return promise;
}

const DEMO_TIMEFRAMES: TimeframeKey[] = ['1M', '3M', 'YTD', '1Y', '3Y', '5Y'];

/** The demo export has one file per preset timeframe; a custom period falls back to MAX. */
function resolveDemoTimeframe(from?: string): TimeframeKey {
  if (!from) return 'MAX';
  const today = new Date();
  return DEMO_TIMEFRAMES.find((tf) => timeframeStart(tf, today) === from) ?? 'MAX';
}

/** `live`: valued with the live quotes the server has loaded; without any the same as leaving it out. */
export interface PriceParams {
  prices?: 'live';
}

export interface CommonQueryParams extends PriceParams {
  filter?: string;
  from?: string;
  to?: string;
  currency?: string;
}

export type CsvExportParams =
  | {
      kind: 'transactions';
      filter?: string;
      from?: string;
      to?: string;
      type?: string;
      securityUuid?: string;
      search?: string;
    }
  | { kind: 'account'; uuid: string; from?: string; to?: string }
  | { kind: 'securities'; includeRetired?: boolean }
  | { kind: 'prices'; uuid: string };

export function csvExportUrl(fileId: string, params: CsvExportParams): string {
  const qs = buildQuery(params);
  return `/api/v1/files/${encodeURIComponent(fileId)}/export/csv${qs}`;
}

/** One classification, or all of them, as the JSON file PP desktop imports. */
export function taxonomyExportUrl(fileId: string, taxonomyId?: string): string {
  return `/api/v1/files/${encodeURIComponent(fileId)}/export/taxonomies${buildQuery({ taxonomyId })}`;
}

export function triggerFileDownload(url: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = '';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export const api = {
  getHealth: () =>
    IS_DEMO_MODE
      ? fetchDemoJson<HealthResponse>('health.json')
      : request<HealthResponse>('/health'),

  getAuthStatus: () =>
    IS_DEMO_MODE
      ? Promise.resolve<AuthStatusResponse>({ authMode: 'none', authenticated: true })
      : request<AuthStatusResponse>('/auth/status'),

  login: (password: string) =>
    IS_DEMO_MODE
      ? Promise.resolve<AuthActionResponse>({ authenticated: true })
      : request<AuthActionResponse>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ password } satisfies LoginRequest),
        }),

  logout: () =>
    IS_DEMO_MODE
      ? Promise.resolve<AuthActionResponse>({ authenticated: true })
      : request<AuthActionResponse>('/auth/logout', {
          method: 'POST',
        }),

  getFiles: () =>
    IS_DEMO_MODE ? fetchDemoJson<FilesResponse>('files.json') : request<FilesResponse>('/files'),

  getAccounts: (fileId: string, params?: { asOf?: string; currency?: string } & PriceParams) =>
    IS_DEMO_MODE
      ? fetchDemoJson<AccountsResponse>(`files/${encodeURIComponent(fileId)}/accounts.json`)
      : request<AccountsResponse>(
          `/files/${encodeURIComponent(fileId)}/accounts${buildQuery({
            asOf: params?.asOf,
            currency: params?.currency,
            prices: params?.prices,
          })}`,
        ),

  getLedger: async (
    fileId: string,
    uuid: string,
    params?: { currency?: string; limit?: number; offset?: number },
  ): Promise<LedgerResponse> => {
    const limit = params?.limit ?? 100;
    const offset = params?.offset ?? 0;
    if (IS_DEMO_MODE) {
      const full = await fetchDemoJson<LedgerResponse>(
        `files/${encodeURIComponent(fileId)}/ledger/${encodeURIComponent(uuid)}.json`,
      );
      return { ...full, limit, offset, entries: full.entries.slice(offset, offset + limit) };
    }
    return request<LedgerResponse>(
      `/files/${encodeURIComponent(fileId)}/accounts/${encodeURIComponent(uuid)}/ledger${buildQuery({
        currency: params?.currency,
        limit,
        offset,
      })}`,
    );
  },

  getOverview: (fileId: string, params?: CommonQueryParams) =>
    IS_DEMO_MODE
      ? fetchDemoJson<OverviewResponse>(
          `files/${encodeURIComponent(fileId)}/overview/${resolveDemoTimeframe(params?.from)}.json`,
        )
      : request<OverviewResponse>(
          `/files/${encodeURIComponent(fileId)}/overview${buildQuery({
            filter: params?.filter,
            from: params?.from,
            to: params?.to,
            currency: params?.currency,
            prices: params?.prices,
          })}`,
        ),

  /** Asking makes the server load quotes; it answers at once with those it has. */
  getLive: (
    fileId: string,
    params: { filter: string; currency: string; securities?: string; focus?: string },
  ) => request<LiveReport>(`/files/${encodeURIComponent(fileId)}/live${buildQuery(params)}`),

  /** The course of the day with the quotes `getLive` has loaded. */
  getLiveDay: (fileId: string, params: { filter: string; currency: string }) =>
    request<LiveDay>(`/files/${encodeURIComponent(fileId)}/live/day${buildQuery(params)}`),

  getLiveSecurityDay: (fileId: string, uuid: string) =>
    request<LiveSecurityDay>(`/files/${encodeURIComponent(fileId)}/live/securities/${encodeURIComponent(uuid)}`),

  getYahooOffer: (fileId: string) => request<YahooOffer>(`/files/${encodeURIComponent(fileId)}/live/yahoo-offer`),

  /** Without securities the offer is declined. */
  answerYahooOffer: (fileId: string, securityUuids: string[]) =>
    request<YahooAnswer>(`/files/${encodeURIComponent(fileId)}/live/yahoo-offer`, {
      method: 'POST',
      body: JSON.stringify({ securityUuids } satisfies YahooAnswerRequest),
    }),

  getLiveSettings: () =>
    IS_DEMO_MODE ? Promise.resolve<LiveSettings>({ enabled: false }) : request<LiveSettings>('/live-settings'),

  setLiveSettings: (enabled: boolean) =>
    request<LiveSettings>('/live-settings', {
      method: 'PUT',
      body: JSON.stringify({ enabled } satisfies LiveSettingsRequest),
    }),

  getHoldings: (
    fileId: string,
    params?: { filter?: string; to?: string; currency?: string; includeZero?: boolean; groupBy?: string } & PriceParams,
  ) =>
    IS_DEMO_MODE
      ? fetchDemoJson<HoldingsResponse>(
          `files/${encodeURIComponent(fileId)}/${params?.groupBy ? `holdings-grouped/${encodeURIComponent(params.groupBy)}` : 'holdings'}.json`,
        )
      : request<HoldingsResponse>(
          `/files/${encodeURIComponent(fileId)}/holdings${buildQuery({
            filter: params?.filter,
            to: params?.to,
            currency: params?.currency,
            prices: params?.prices,
            includeZero: params?.includeZero ? 'true' : undefined,
            groupBy: params?.groupBy,
          })}`,
        ),

  /** `benchmarks`: ids of what to compare with (the demo has none). */
  getPerformance: (fileId: string, params?: CommonQueryParams & { benchmarks?: readonly string[] }) =>
    IS_DEMO_MODE
      ? fetchDemoJson<PerformanceResponse>(
          `files/${encodeURIComponent(fileId)}/performance/${resolveDemoTimeframe(params?.from)}.json`,
        )
      : request<PerformanceResponse>(
          `/files/${encodeURIComponent(fileId)}/performance${buildQuery({
            filter: params?.filter,
            from: params?.from,
            to: params?.to,
            currency: params?.currency,
            benchmarks: params?.benchmarks?.join(',') || undefined,
            prices: params?.prices,
          })}`,
        ),

  getBenchmarks: (fileId: string) =>
    request<BenchmarksResponse>(`/files/${encodeURIComponent(fileId)}/benchmarks`),

  saveBenchmarks: (fileId: string, ids: string[]) =>
    request<BenchmarksResponse>(`/files/${encodeURIComponent(fileId)}/benchmarks`, {
      method: 'PUT',
      body: JSON.stringify({ ids } satisfies SaveBenchmarksRequest),
    }),

  getPerformanceCalculation: (fileId: string, params?: CommonQueryParams) =>
    IS_DEMO_MODE
      ? fetchDemoJson<PerformanceCalculationResponse>(
          `files/${encodeURIComponent(fileId)}/performance-calculation/${resolveDemoTimeframe(params?.from)}.json`,
        )
      : request<PerformanceCalculationResponse>(
          `/files/${encodeURIComponent(fileId)}/performance/calculation${buildQuery({
            filter: params?.filter,
            from: params?.from,
            to: params?.to,
            currency: params?.currency,
            prices: params?.prices,
          })}`,
        ),

  getMonthlyReturns: (fileId: string, params?: CommonQueryParams) =>
    IS_DEMO_MODE
      ? fetchDemoJson<MonthlyReturnsResponse>(
          `files/${encodeURIComponent(fileId)}/performance-monthly/${resolveDemoTimeframe(params?.from)}.json`,
        )
      : request<MonthlyReturnsResponse>(
          `/files/${encodeURIComponent(fileId)}/performance/monthly${buildQuery({
            filter: params?.filter,
            from: params?.from,
            to: params?.to,
            currency: params?.currency,
            prices: params?.prices,
          })}`,
        ),

  getContributors: (fileId: string, params?: CommonQueryParams) =>
    IS_DEMO_MODE
      ? fetchDemoJson<ContributorsResponse>(
          `files/${encodeURIComponent(fileId)}/performance-contributors/${params?.to && params.from === dayBefore(params.to as IsoDate) ? 'DAY' : resolveDemoTimeframe(params?.from)}.json`,
        )
      : request<ContributorsResponse>(
          `/files/${encodeURIComponent(fileId)}/performance/contributors${buildQuery({
            filter: params?.filter,
            from: params?.from,
            to: params?.to,
            currency: params?.currency,
            prices: params?.prices,
          })}`,
        ),

  getSecurityPerformance: (fileId: string, params?: CommonQueryParams & { costMethod?: CostMethod }) =>
    IS_DEMO_MODE
      ? fetchDemoJson<SecurityPerformanceResponse>(
          `files/${encodeURIComponent(fileId)}/performance-securities/${resolveDemoTimeframe(params?.from)}.json`,
        )
      : request<SecurityPerformanceResponse>(
          `/files/${encodeURIComponent(fileId)}/performance/securities${buildQuery({
            filter: params?.filter,
            from: params?.from,
            to: params?.to,
            currency: params?.currency,
            prices: params?.prices,
            costMethod: params?.costMethod,
          })}`,
        ),

  getRisk: (fileId: string, params?: CommonQueryParams) =>
    IS_DEMO_MODE
      ? fetchDemoJson<RiskReport>(
          `files/${encodeURIComponent(fileId)}/performance-risk/${resolveDemoTimeframe(params?.from)}.json`,
        )
      : request<RiskReport>(
          `/files/${encodeURIComponent(fileId)}/performance/risk${buildQuery({
            filter: params?.filter,
            from: params?.from,
            to: params?.to,
            currency: params?.currency,
            prices: params?.prices,
          })}`,
        ),

  getWealth: (fileId: string, params?: CommonQueryParams) =>
    IS_DEMO_MODE
      ? fetchDemoJson<WealthReport>(
          `files/${encodeURIComponent(fileId)}/performance-wealth/${resolveDemoTimeframe(params?.from)}.json`,
        )
      : request<WealthReport>(
          `/files/${encodeURIComponent(fileId)}/performance/wealth${buildQuery({
            filter: params?.filter,
            from: params?.from,
            to: params?.to,
            currency: params?.currency,
            prices: params?.prices,
          })}`,
        ),

  getInstrumentDetail: async (fileId: string, uuid: string, params?: CommonQueryParams) => {
    if (IS_DEMO_MODE) {
      const full = await fetchDemoJson<InstrumentDetailResponse>(
        `files/${encodeURIComponent(fileId)}/instruments/${encodeURIComponent(uuid)}.json`,
      );
      if (!params?.from && !params?.to) return full;
      const filteredPrices = full.prices.filter(
        (p) => (!params.from || p.date >= params.from) && (!params.to || p.date <= params.to),
      );
      return {
        ...full,
        prices: filteredPrices.length > 0 ? filteredPrices : full.prices,
        // Exported for the whole history only: no figure rather than one of another period.
        risk: null,
      };
    }
    return request<InstrumentDetailResponse>(
      `/files/${encodeURIComponent(fileId)}/instruments/${encodeURIComponent(uuid)}${buildQuery({
        filter: params?.filter,
        from: params?.from,
        to: params?.to,
        currency: params?.currency,
        prices: params?.prices,
      })}`,
    );
  },

  getDividends: (fileId: string, params?: CommonQueryParams) =>
    IS_DEMO_MODE
      ? fetchDemoJson<DividendsResponse>(
          `files/${encodeURIComponent(fileId)}/dividends/${resolveDemoTimeframe(params?.from)}.json`,
        )
      : request<DividendsResponse>(
          `/files/${encodeURIComponent(fileId)}/dividends${buildQuery({
            filter: params?.filter,
            from: params?.from,
            to: params?.to,
            currency: params?.currency,
          })}`,
        ),

  getFees: (fileId: string, params?: CommonQueryParams) =>
    request<CostsResponse>(
      `/files/${encodeURIComponent(fileId)}/fees${buildQuery({
        filter: params?.filter,
        from: params?.from,
        to: params?.to,
        currency: params?.currency,
      })}`,
    ),

  getTaxes: (fileId: string, params?: CommonQueryParams) =>
    request<CostsResponse>(
      `/files/${encodeURIComponent(fileId)}/taxes${buildQuery({
        filter: params?.filter,
        from: params?.from,
        to: params?.to,
        currency: params?.currency,
      })}`,
    ),

  getTaxonomies: (
    fileId: string,
    params?: { filter?: string; to?: string; currency?: string } & PriceParams,
  ) =>
    IS_DEMO_MODE
      ? fetchDemoJson<TaxonomiesResponse>(`files/${encodeURIComponent(fileId)}/taxonomies.json`)
      : request<TaxonomiesResponse>(
          `/files/${encodeURIComponent(fileId)}/taxonomies${buildQuery({
            filter: params?.filter,
            to: params?.to,
            currency: params?.currency,
            prices: params?.prices,
          })}`,
        ),

  getTaxonomyHistory: (
    fileId: string,
    taxonomyId: string,
    params?: CommonQueryParams,
  ) =>
    IS_DEMO_MODE
      ? fetchDemoJson<TaxonomyHistoryResponse>(
          `files/${encodeURIComponent(fileId)}/taxonomy-history/${encodeURIComponent(taxonomyId)}/${resolveDemoTimeframe(params?.from)}.json`,
        )
      : request<TaxonomyHistoryResponse>(
          `/files/${encodeURIComponent(fileId)}/taxonomies/${encodeURIComponent(taxonomyId)}/history${buildQuery({
            filter: params?.filter,
            from: params?.from,
            to: params?.to,
            currency: params?.currency,
            prices: params?.prices,
          })}`,
        ),

  getRebalancing: (
    fileId: string,
    taxonomyId: string,
    params?: { filter?: string; currency?: string; amountToInvest?: number; includeNotHeld?: boolean } & PriceParams,
  ) =>
    IS_DEMO_MODE
      ? fetchDemoJson<RebalancingReport>(
          `files/${encodeURIComponent(fileId)}/rebalancing/${encodeURIComponent(taxonomyId)}.json`,
        )
      : request<RebalancingReport>(
          `/files/${encodeURIComponent(fileId)}/taxonomies/${encodeURIComponent(taxonomyId)}/rebalancing${buildQuery({
            filter: params?.filter,
            currency: params?.currency,
            amountToInvest: params?.amountToInvest || undefined,
            includeNotHeld: params?.includeNotHeld,
            prices: params?.prices,
          })}`,
        ),

  getTransactions: async (
    fileId: string,
    params?: CommonQueryParams & {
      type?: string;
      securityUuid?: string;
      /** Name of a savings plan: only what it booked. */
      plan?: string;
      search?: string;
      sortBy?: string;
      sortDir?: 'asc' | 'desc';
      limit?: number;
      offset?: number;
    },
  ) => {
    if (IS_DEMO_MODE) {
      const full = await fetchDemoJson<TransactionsResponse>(
        `files/${encodeURIComponent(fileId)}/transactions.json`,
      );
      let list = full.transactions.slice();
      if (params?.type) {
        const allowed = new Set(params.type.split(',').map((s) => s.trim()));
        list = list.filter((tx) => allowed.has(tx.type));
      }
      if (params?.securityUuid) {
        list = list.filter((tx) => tx.securityUuid === params.securityUuid);
      }
      if (params?.filter && params.filter !== 'all') {
        list = list.filter(
          (tx) => tx.portfolioUuid === params.filter || tx.accountUuid === params.filter,
        );
      }
      if (params?.search) {
        const q = params.search.toLowerCase();
        list = list.filter(
          (tx) =>
            (tx.securityName?.toLowerCase().includes(q) ?? false) ||
            (tx.securityIsin?.toLowerCase().includes(q) ?? false) ||
            (tx.accountName?.toLowerCase().includes(q) ?? false) ||
            (tx.portfolioName?.toLowerCase().includes(q) ?? false) ||
            (tx.note?.toLowerCase().includes(q) ?? false),
        );
      }
      const sortBy = params?.sortBy || 'date';
      const dir = params?.sortDir === 'asc' ? 1 : -1;
      list.sort((a, b) => {
        let cmp = 0;
        switch (sortBy) {
          case 'type':
            cmp = a.type.localeCompare(b.type);
            break;
          case 'security':
            cmp = (a.securityName ?? '').localeCompare(b.securityName ?? '');
            break;
          case 'account':
            cmp = ([a.portfolioName, a.accountName].filter(Boolean).join(' ')).localeCompare(
              [b.portfolioName, b.accountName].filter(Boolean).join(' '),
            );
            break;
          case 'shares':
            cmp = (a.shares ?? 0) - (b.shares ?? 0);
            break;
          case 'amount':
            cmp = a.amountInReportingCurrency - b.amountInReportingCurrency;
            break;
          case 'fees':
            cmp = a.fees - b.fees;
            break;
          case 'taxes':
            cmp = a.taxes - b.taxes;
            break;
          case 'date':
          default:
            cmp = a.dateTime.localeCompare(b.dateTime);
            break;
        }
        if (cmp !== 0) return cmp * dir;
        return b.dateTime.localeCompare(a.dateTime);
      });
      const offset = params?.offset ?? 0;
      const limit = params?.limit ?? 50;
      return {
        ...full,
        totalCount: list.length,
        limit,
        offset,
        transactions: list.slice(offset, offset + limit),
      };
    }
    return request<TransactionsResponse>(
      `/files/${encodeURIComponent(fileId)}/transactions${buildQuery({
        filter: params?.filter,
        from: params?.from,
        to: params?.to,
        currency: params?.currency,
        type: params?.type,
        securityUuid: params?.securityUuid,
        plan: params?.plan,
        search: params?.search,
        sortBy: params?.sortBy,
        sortDir: params?.sortDir,
        limit: params?.limit,
        offset: params?.offset,
      })}`,
    );
  },

  getTrades: async (
    fileId: string,
    params?: {
      filter?: string;
      currency?: string;
      status?: TradeStatusFilter;
      result?: TradeResultFilter;
      search?: string;
      security?: string;
      lots?: TradeLots;
      /** `security` or the id of a taxonomy. The demo has neither groups nor separate lots. */
      groupBy?: string;
      sortBy?: TradeSortField;
      sortDir?: 'asc' | 'desc';
    } & PriceParams,
  ) => {
    if (IS_DEMO_MODE) {
      const full = await fetchDemoJson<TradesResponse>(
        `files/${encodeURIComponent(fileId)}/trades.json`,
      );
      let list = full.trades.slice();
      if (params?.security) {
        list = list.filter((tr) => tr.securityUuid === params.security);
      }
      if (params?.status && params.status !== 'all') {
        const want = params.status.toUpperCase();
        list = list.filter((tr) => tr.status === want);
      }
      if (params?.result === 'profit') list = list.filter((tr) => tr.profitLoss > 0);
      if (params?.result === 'loss') list = list.filter((tr) => tr.profitLoss < 0);
      const search = params?.search?.trim().toLowerCase();
      if (search) {
        list = list.filter((tr) =>
          [tr.securityName, tr.ticker, tr.portfolioName].some((field) => field?.toLowerCase().includes(search)),
        );
      }
      const sortBy = params?.sortBy || 'entryDate';
      const dir = params?.sortDir === 'asc' ? 1 : -1;
      const compareNullableNum = (aVal: number | null | undefined, bVal: number | null | undefined): number => {
        const aNull = aVal === null || aVal === undefined || Number.isNaN(aVal);
        const bNull = bVal === null || bVal === undefined || Number.isNaN(bVal);
        if (aNull && bNull) return 0;
        if (aNull) return 1; // nulls ALWAYS last
        if (bNull) return -1;
        return (aVal - bVal) * dir;
      };
      const compareNullableStr = (aVal: string | null | undefined, bVal: string | null | undefined): number => {
        const aNull = !aVal;
        const bNull = !bVal;
        if (aNull && bNull) return 0;
        if (aNull) return 1; // nulls ALWAYS last
        if (bNull) return -1;
        return aVal.localeCompare(bVal) * dir;
      };
      list.sort((a, b) => {
        let cmp = 0;
        switch (sortBy) {
          case 'exitDate':
            cmp = compareNullableStr(a.exitDate, b.exitDate);
            if (cmp !== 0) return cmp;
            return b.entryDate.localeCompare(a.entryDate);
          case 'returnPct':
            cmp = compareNullableNum(a.returnPct, b.returnPct);
            if (cmp !== 0) return cmp;
            return b.entryDate.localeCompare(a.entryDate);
          case 'irr':
            cmp = compareNullableNum(a.irr, b.irr);
            if (cmp !== 0) return cmp;
            return b.entryDate.localeCompare(a.entryDate);
          case 'security':
            cmp = a.securityName.localeCompare(b.securityName);
            break;
          case 'shares':
            cmp = a.shares - b.shares;
            break;
          case 'entryValue':
            cmp = a.entryValue - b.entryValue;
            break;
          case 'exitValue':
            cmp = a.exitValue - b.exitValue;
            break;
          case 'profitLoss':
            cmp = a.profitLoss - b.profitLoss;
            break;
          case 'holdingPeriodDays':
            cmp = a.holdingPeriodDays - b.holdingPeriodDays;
            break;
          case 'entryDate':
          default:
            cmp = a.entryDate.localeCompare(b.entryDate);
            break;
        }
        if (cmp !== 0) return cmp * dir;
        return b.entryDate.localeCompare(a.entryDate);
      });
      const isFiltered = list.length !== full.trades.length;
      const summary = isFiltered
        ? {
            ...full.summary,
            totalTrades: list.length,
            openTrades: list.filter((tr) => tr.status === 'OPEN').length,
            closedTrades: list.filter((tr) => tr.status === 'CLOSED').length,
            totalProfitLoss: list.reduce((sum, tr) => sum + tr.profitLoss, 0),
          }
        : full.summary;
      return {
        ...full,
        status: params?.status ?? 'all',
        summary,
        trades: list,
      };
    }
    return request<TradesResponse>(
      `/files/${encodeURIComponent(fileId)}/trades${buildQuery({
        filter: params?.filter,
        currency: params?.currency,
        prices: params?.prices,
        status: params?.status,
        result: params?.result,
        search: params?.search,
        security: params?.security,
        lots: params?.lots,
        groupBy: params?.groupBy,
        sortBy: params?.sortBy,
        sortDir: params?.sortDir,
      })}`,
    );
  },

  /** Which securities get closing prices, what keeps the others from it, and when they are loaded. */
  getQuoteStatus: (fileId: string) =>
    IS_DEMO_MODE
      ? Promise.resolve<QuoteStatusReport>({ fileId, lastRefresh: null, nextRefresh: null, securities: [] })
      : request<QuoteStatusReport>(`/files/${encodeURIComponent(fileId)}/quotes/status`),

  refreshQuotes: (fileId: string, signal?: AbortSignal) =>
    IS_DEMO_MODE
      ? Promise.resolve<QuoteRefreshResponse>({
          fileId,
          revision: 1,
          updatedSecurities: 0,
          failedSecurities: 0,
          skippedSecurities: 0,
          saved: false,
          durationMs: 0,
          errors: [],
          missingCredentials: 0,
        })
      : request<QuoteRefreshResponse>(`/files/${encodeURIComponent(fileId)}/quotes/refresh${buildQuery({ source: 'web-ui' })}`, {
          method: 'POST',
          signal,
        }),

  getBackups: (fileId: string) =>
    IS_DEMO_MODE
      ? Promise.resolve<BackupsResponse>({
          fileId,
          backups: [],
          dailyBackupsCount: 0,
          hasCustomAccountingRules: false,
          auditEntriesCount: 0,
        })
      : request<BackupsResponse>(`/files/${encodeURIComponent(fileId)}/backups`),

  patchAccount: (fileId: string, uuid: string, body: PatchAccountRequest) =>
    request<AccountMutationResponse>(
      `/files/${encodeURIComponent(fileId)}/accounts/${encodeURIComponent(uuid)}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  getSecurityPrices: (fileId: string, params?: PriceParams & { to?: string }) =>
    request<SecurityPricesReport>(
      `/files/${encodeURIComponent(fileId)}/security-prices${buildQuery({ to: params?.to, prices: params?.prices })}`,
    ),

  getWatchlists: (fileId: string, params?: PriceParams) =>
    IS_DEMO_MODE
      ? Promise.resolve<WatchlistsResponse>({ fileId, watchlists: [] })
      : request<WatchlistsResponse>(`/files/${encodeURIComponent(fileId)}/watchlists${buildQuery({ prices: params?.prices })}`),

  getDashboards: (fileId: string) =>
    IS_DEMO_MODE
      ? Promise.resolve<DashboardsResponse>({ fileId, version: '0', dashboards: [], periods: [] })
      : request<DashboardsResponse>(`/files/${encodeURIComponent(fileId)}/dashboards`),

  /** Replaces all dashboards of the file; `expectedVersion` is the version the edit started from. */
  saveDashboards: (fileId: string, dashboards: DashboardInput[], expectedVersion: string) =>
    request<DashboardsResponse>(`/files/${encodeURIComponent(fileId)}/dashboards`, {
      method: 'PUT',
      body: JSON.stringify({ dashboards, expectedVersion } satisfies SaveDashboardsRequest),
    }),

  getClientFilters: (fileId: string) =>
    IS_DEMO_MODE
      ? Promise.resolve<ClientFiltersResponse>({ fileId, filters: [] })
      : request<ClientFiltersResponse>(`/files/${encodeURIComponent(fileId)}/client-filters`),

  getReportingPeriods: (fileId: string) =>
    IS_DEMO_MODE
      ? Promise.resolve<ReportingPeriodsResponse>({ fileId, stored: false, periods: [] })
      : request<ReportingPeriodsResponse>(`/files/${encodeURIComponent(fileId)}/reporting-periods`),

  getInstruments: (fileId: string) =>
    IS_DEMO_MODE
      ? Promise.resolve<InstrumentsResponse>({ fileId, instruments: [] })
      : request<InstrumentsResponse>(`/files/${encodeURIComponent(fileId)}/instruments`),

  /** New, empty portfolio file in the data folder (optionally seeded with an initial account and depot). */
  createFile: (name: string, baseCurrency: string, options?: { accountName?: string; depotName?: string }) =>
    request<PortfolioFileSummary>('/files', {
      method: 'POST',
      body: JSON.stringify({
        name,
        baseCurrency,
        source: 'web-ui',
        ...(options?.accountName ? { accountName: options.accountName } : {}),
        ...(options?.depotName ? { depotName: options.depotName } : {}),
      } satisfies CreateFileRequest),
    }),

  /** Opens a password protected file; Folio keeps the password in memory until it restarts. */
  unlockFile: (fileId: string, password: string) =>
    request<PortfolioFileSummary>(`/files/${encodeURIComponent(fileId)}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ password } satisfies UnlockFileRequest),
    }),

  /** Copies an existing Portfolio Performance file into the data folder. */
  importFile: (file: File, password?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    if (password) fd.append('password', password);
    fd.append('source', 'web-ui');
    return request<PortfolioFileSummary>('/files/import', { method: 'POST', body: fd });
  },

  /** Deletes a portfolio file from the data folder (optionally also removing its backups and rules). */
  deleteFile: (fileId: string, params?: { deleteBackups?: boolean; expectedRevision?: number }) =>
    request<DeleteFileResponse>(
      `/files/${encodeURIComponent(fileId)}${buildQuery({
        deleteBackups: params?.deleteBackups ? 'true' : undefined,
        expectedRevision: params?.expectedRevision,
        source: 'web-ui',
      })}`,
      { method: 'DELETE' },
    ),

  /** One stored booking in the fields of `transaction.update` (booking editor). */
  getTransactionDraft: (fileId: string, uuid: string) =>
    request<TransactionDraft>(`/files/${encodeURIComponent(fileId)}/transactions/${encodeURIComponent(uuid)}`),

  /** Custom attributes: the types the file defines, the values set, and limit prices against the latest price. */
  getAttributes: (fileId: string) =>
    IS_DEMO_MODE
      ? fetchDemoJson<AttributesReport>(`files/${encodeURIComponent(fileId)}/attributes.json`)
      : request<AttributesReport>(`/files/${encodeURIComponent(fileId)}/attributes`),

  /** Every taxonomy's category tree with weights, notes and all assignments (classification masks). */
  /** Plans with their amount per month, status and what they booked so far. */
  getPlansOverview: (fileId: string, params?: CommonQueryParams) =>
    IS_DEMO_MODE
      ? fetchDemoJson<PlansOverview>(`files/${encodeURIComponent(fileId)}/plans-overview.json`)
      : request<PlansOverview>(
          `/files/${encodeURIComponent(fileId)}/plans/overview${buildQuery({ filter: params?.filter, currency: params?.currency })}`,
        ),
  getPlans: (fileId: string) => request<PlansReport>(`/files/${encodeURIComponent(fileId)}/plans`),
  getTaxonomyStructure: (fileId: string) =>
    request<TaxonomyStructure>(`/files/${encodeURIComponent(fileId)}/taxonomy-structure`),

  /** PP core's quote feeds (security mask: historical and latest quote source). */
  getQuoteFeeds: () =>
    IS_DEMO_MODE ? Promise.resolve<QuoteFeedList>({ feeds: [] }) : request<QuoteFeedList>('/quote-feeds'),

  /** Downloads quotes for a throwaway copy of a security with the given feed settings; changes nothing. */
  testQuoteFeed: (fileId: string, input: FeedTestInput) =>
    request<FeedTestResult>(`/files/${encodeURIComponent(fileId)}/instruments/test-feed`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  /**
   * Online search over every source at once, as far as they have answered. With `answered` (from the last
   * report) the request waits for the next source instead of answering at once.
   */
  searchSecurities: (fileId: string, q: string, answered: number | undefined, signal: AbortSignal) =>
    request<SecuritySearchReport>(`/files/${encodeURIComponent(fileId)}/search/securities${buildQuery({ q, answered })}`, { signal }),

  /** One search hit with all its trading venues and quote sources. */
  getSearchHit: (fileId: string, key: string, signal: AbortSignal) =>
    request<SecurityHitReport>(`/files/${encodeURIComponent(fileId)}/search/securities/${encodeURIComponent(key)}`, { signal }),

  /** Recent prices of a quote source of a search hit; saves nothing. */
  previewQuotes: (fileId: string, offer: string, signal: AbortSignal) =>
    request<QuotePreview>(`/files/${encodeURIComponent(fileId)}/search/quote-preview${buildQuery({ offer })}`, { signal }),

  /** Atomic changeset through the operation core (one backup + audit entry for all changes). */
  /** `keepalive`: the request outlives the page (a write sent while the tab closes or reloads). */
  applyChanges: (fileId: string, changes: Change[], opts?: { keepalive?: boolean }) =>
    request<ChangesResponse>(`/files/${encodeURIComponent(fileId)}/changes`, {
      method: 'POST',
      body: JSON.stringify({ source: 'web-ui', changes } satisfies ChangesetRequest),
      keepalive: opts?.keepalive,
    }),

  /** What `applyChanges` would do; writes nothing. */
  previewChanges: (fileId: string, changes: Change[], signal: AbortSignal) =>
    request<ChangesResponse>(`/files/${encodeURIComponent(fileId)}/changes`, {
      method: 'POST',
      body: JSON.stringify({ source: 'web-ui', dryRun: true, changes } satisfies ChangesetRequest),
      signal,
    }),

  restoreBackup: (fileId: string, backupId: string) =>
    request<RestoreBackupResponse>(
      `/files/${encodeURIComponent(fileId)}/backups/${encodeURIComponent(backupId)}/restore${buildQuery({ source: 'web-ui' })}`,
      { method: 'POST' },
    ),

  getAuditLog: (fileId: string, params: { limit: number; offset: number }) =>
    IS_DEMO_MODE
      ? Promise.resolve<AuditResponse>({ fileId, entries: [], offset: 0, totalCount: 0 })
      : request<AuditResponse>(
          `/files/${encodeURIComponent(fileId)}/audit${buildQuery(params)}`,
        ),

  getAccountingRules: (fileId: string, lang: 'en' | 'de' = 'en') => {
    if (IS_DEMO_MODE) {
      const md =
        lang === 'de'
          ? '# Folio Buchungsregeln (Demo-Modus)\n\n' +
            '## 1. Kauf- & Verkaufsbuchungen\n' +
            '- Wertpapierkäufe und -verkäufe als gekoppelte Buchung (`BUY`/`SELL`) über Depot + Verrechnungskonto erfassen.\n\n' +
            '## 2. Ein- & Auszahlungen\n' +
            '- Externe Einzahlungen als `DEPOSIT` auf dem Verrechnungskonto verbuchen.\n\n' +
            '## 3. Dividenden & Zinsen\n' +
            '- Dividenden und Zinsen verbleiben auf dem jeweiligen Verrechnungskonto.\n\n' +
            '## 4. Abstimmung & Sicherheit\n' +
            '- Vor jedem Schreibvorgang immer eine `dryRun`-Vorschau prüfen und anschließend Bestände & Kontostände abgleichen.\n'
          : '# Folio Accounting Rules (Demo Mode)\n\n' +
            '## 1. Trade Booking Model\n' +
            '- Record BUY and SELL transactions via coupled Portfolio + Cash Account counter-entries.\n\n' +
            '## 2. Cash Funding\n' +
            '- Record external cash inflows as `DEPOSIT` on the settlement cash account.\n\n' +
            '## 3. Dividends & Interest\n' +
            '- Keep dividends and interest on the settlement cash account.\n\n' +
            '## 4. Reconciliation & Safety\n' +
            '- Always run `dryRun` preview before committing and reconcile holdings & cash balances afterwards.\n';
      return Promise.resolve<AccountingRulesResponse>({
        fileId,
        custom: false,
        source: 'default',
        content: md,
        markdown: md,
        version: 'default',
      });
    }
    return request<AccountingRulesResponse>(
      `/files/${encodeURIComponent(fileId)}/accounting-rules${buildQuery({ lang })}`,
    );
  },

  saveAccountingRules: (fileId: string, content: string, scope: 'file' | 'global' = 'file', expectedVersion?: string) =>
    request<AccountingRulesResponse>(
      `/files/${encodeURIComponent(fileId)}/accounting-rules`,
      {
        method: 'PUT',
        body: JSON.stringify({ content, scope, expectedVersion } satisfies SaveAccountingRulesRequest),
      },
    ),

  importPdf: (
    fileId: string,
    params: {
      files: File[];
      dryRun: boolean;
      settings?: ImportSettings;
      /** Ids of the previewed items to import. */
      items?: string[];
      source?: string;
      /** Dry run only: streams each analyzed file before the result. */
      onFile?: (progress: ImportFileProgress) => void;
    },
  ) => {
    const fd = new FormData();
    for (const file of params.files) {
      fd.append('files', file);
    }
    fd.append('dryRun', String(params.dryRun));
    if (params.items) fd.append('items', params.items.join(','));
    if (params.settings) appendImportSettings(fd, params.settings);
    if (params.source) fd.append('source', params.source);
    const stream = params.dryRun && params.onFile !== undefined;
    const path = `/files/${encodeURIComponent(fileId)}/import/pdf${buildQuery({
      dryRun: params.dryRun,
      stream: stream || undefined,
    })}`;
    if (stream && params.onFile) return requestImportStream(path, fd, params.onFile);
    return request<ImportResponse>(path, { method: 'POST', body: fd });
  },

  importCsv: (
    fileId: string,
    params: {
      file: File;
      preset?: CsvImportPreset;
      /** What the user decided about the columns; without it a template or the file itself says. */
      mapping?: CsvMapping;
      dryRun: boolean;
      settings?: ImportSettings;
      /** Ids of the previewed items to import. */
      items?: string[];
      source?: string;
      /** UI language: decides the decimal separator only when every amount in the file is ambiguous. */
      language?: string;
    },
  ) => {
    const fd = new FormData();
    fd.append('file', params.file);
    fd.append('dryRun', String(params.dryRun));
    if (params.items) fd.append('items', params.items.join(','));
    if (params.preset) fd.append('preset', params.preset);
    if (params.mapping) fd.append('mapping', JSON.stringify(params.mapping));
    if (params.settings) appendImportSettings(fd, params.settings);
    if (params.source) fd.append('source', params.source);
    if (params.language) fd.append('language', params.language);
    return request<ImportResponse>(
      `/files/${encodeURIComponent(fileId)}/import/csv${buildQuery({
        preset: params.preset,
        dryRun: params.dryRun,
      })}`,
      { method: 'POST', body: fd },
    );
  },

  getCsvTemplates: () => request<CsvTemplatesResponse>('/csv-templates'),

  saveCsvTemplate: (name: string, mapping: CsvMapping) =>
    request<CsvTemplatesResponse>(`/csv-templates/${encodeURIComponent(name)}`, { method: 'PUT', body: JSON.stringify(mapping) }),

  deleteCsvTemplate: (name: string) =>
    request<CsvTemplatesResponse>(`/csv-templates/${encodeURIComponent(name)}`, { method: 'DELETE' }),

  // --- Quote sources & notices (instance-wide, not per file) ---

  getNotices: () =>
    IS_DEMO_MODE
      ? Promise.resolve<NoticeList>({ notices: [], errorLog: [], warnings: 0, errors: 0 })
      : request<NoticeList>('/notices'),

  /** Marks one error done, or all with `null`. */
  resolveError: (id: string | null) =>
    request<NoticeList>(id ? `/notices/errors/${encodeURIComponent(id)}/resolve` : '/notices/errors/resolve', {
      method: 'POST',
    }),

  getQuoteSources: () =>
    IS_DEMO_MODE
      ? Promise.resolve<QuoteSourcesStatus>({
          sources: [],
          ppAccount: { loggedIn: false, expired: false, email: null, plan: null, lastCheckAt: null, lastCheckResult: null },
          prefsFile: { path: '', present: false, importedAt: null },
        })
      : request<QuoteSourcesStatus>('/quote-sources'),

  /** `expectedVersion`: the source's `version` the dialog opened with; a newer one answers 409 keys-changed. */
  setQuoteSourceKeys: (sourceId: string, keys: Record<string, string>, expectedVersion?: string) =>
    request<QuoteSourcesStatus>(`/quote-sources/${encodeURIComponent(sourceId)}/keys`, {
      method: 'PUT',
      body: JSON.stringify({ keys, expectedVersion } satisfies KeysRequest),
    }),

  checkQuoteSourceKey: (sourceId: string) =>
    request<QuoteSourcesStatus>(`/quote-sources/${encodeURIComponent(sourceId)}/check`, { method: 'POST' }),

  clearQuoteSourceKeys: (sourceId: string, expectedVersion?: string) =>
    request<QuoteSourcesStatus>(
      `/quote-sources/${encodeURIComponent(sourceId)}/keys${expectedVersion ? `?expectedVersion=${encodeURIComponent(expectedVersion)}` : ''}`,
      { method: 'DELETE' },
    ),

  importPpPrefs: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<PrefsImportResult>('/quote-sources/import-prefs', { method: 'POST', body: fd });
  },

  startPpLogin: () => request<LoginStart>('/quote-sources/pp/login', { method: 'POST' }),

  completePpLogin: (redirectUrl: string) =>
    request<QuoteSourcesStatus>('/quote-sources/pp/login/complete', {
      method: 'POST',
      body: JSON.stringify({ redirectUrl } satisfies LoginCompleteRequest),
    }),

  logoutPp: () => request<QuoteSourcesStatus>('/quote-sources/pp/logout', { method: 'POST' }),

  checkPpLogin: () => request<QuoteSourcesStatus>('/quote-sources/pp/check', { method: 'POST' }),
};
