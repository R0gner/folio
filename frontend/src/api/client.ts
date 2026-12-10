import type {
  AccountsResponse,
  AuthActionResponse,
  AuthStatusResponse,
  DividendsResponse,
  FilesResponse,
  HealthResponse,
  HoldingsResponse,
  InstrumentDetailResponse,
  OverviewResponse,
  PerformanceResponse,
  ProblemDetail,
  QuoteRefreshResponse,
  TaxonomiesResponse,
  TaxonomyHistoryResponse,
  TimeframeKey,
  TradeSortField,
  TradesResponse,
  TradeStatusFilter,
  TransactionsResponse,
} from './types';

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

type UnauthorizedHandler = () => void;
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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
    ...init,
  });

  if (res.status === 401) {
    onUnauthorizedHandler?.();
  }

  if (!res.ok) {
    let problem: ProblemDetail | undefined;
    try {
      problem = (await res.json()) as ProblemDetail;
    } catch {
      // non-JSON error body
    }
    const message = problem?.detail || problem?.title || `HTTP ${res.status}`;
    throw new ApiError(res.status, message, problem);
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

function formatLocalIso(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function resolveDemoTimeframe(from?: string): TimeframeKey {
  if (!from) return 'MAX';
  const today = new Date();
  const candidates: TimeframeKey[] = ['1M', '3M', 'YTD', '1Y', '3Y', '5Y'];
  for (const tf of candidates) {
    const start = new Date(today);
    switch (tf) {
      case '1M':
        start.setMonth(start.getMonth() - 1);
        break;
      case '3M':
        start.setMonth(start.getMonth() - 3);
        break;
      case 'YTD':
        start.setMonth(0, 1);
        break;
      case '1Y':
        start.setFullYear(start.getFullYear() - 1);
        break;
      case '3Y':
        start.setFullYear(start.getFullYear() - 3);
        break;
      case '5Y':
        start.setFullYear(start.getFullYear() - 5);
        break;
    }
    if (formatLocalIso(start) === from) return tf;
  }
  return 'MAX';
}

export interface CommonQueryParams {
  filter?: string;
  from?: string;
  to?: string;
  currency?: string;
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
          body: JSON.stringify({ password }),
        }),

  logout: () =>
    IS_DEMO_MODE
      ? Promise.resolve<AuthActionResponse>({ authenticated: true })
      : request<AuthActionResponse>('/auth/logout', {
          method: 'POST',
        }),

  getFiles: () =>
    IS_DEMO_MODE ? fetchDemoJson<FilesResponse>('files.json') : request<FilesResponse>('/files'),

  getAccounts: (fileId: string, params?: { asOf?: string; currency?: string }) =>
    IS_DEMO_MODE
      ? fetchDemoJson<AccountsResponse>(`files/${encodeURIComponent(fileId)}/accounts.json`)
      : request<AccountsResponse>(
          `/files/${encodeURIComponent(fileId)}/accounts${buildQuery({
            asOf: params?.asOf,
            currency: params?.currency,
          })}`,
        ),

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
          })}`,
        ),

  getHoldings: (
    fileId: string,
    params?: { filter?: string; to?: string; currency?: string; includeZero?: boolean },
  ) =>
    IS_DEMO_MODE
      ? fetchDemoJson<HoldingsResponse>(`files/${encodeURIComponent(fileId)}/holdings.json`)
      : request<HoldingsResponse>(
          `/files/${encodeURIComponent(fileId)}/holdings${buildQuery({
            filter: params?.filter,
            to: params?.to,
            currency: params?.currency,
            includeZero: params?.includeZero ? 'true' : undefined,
          })}`,
        ),

  getPerformance: (fileId: string, params?: CommonQueryParams) =>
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
      };
    }
    return request<InstrumentDetailResponse>(
      `/files/${encodeURIComponent(fileId)}/instruments/${encodeURIComponent(uuid)}${buildQuery({
        filter: params?.filter,
        from: params?.from,
        to: params?.to,
        currency: params?.currency,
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

  getTaxonomies: (
    fileId: string,
    params?: { filter?: string; to?: string; currency?: string },
  ) =>
    IS_DEMO_MODE
      ? fetchDemoJson<TaxonomiesResponse>(`files/${encodeURIComponent(fileId)}/taxonomies.json`)
      : request<TaxonomiesResponse>(
          `/files/${encodeURIComponent(fileId)}/taxonomies${buildQuery({
            filter: params?.filter,
            to: params?.to,
            currency: params?.currency,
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
          })}`,
        ),

  getTransactions: async (
    fileId: string,
    params?: CommonQueryParams & {
      type?: string;
      securityUuid?: string;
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
      security?: string;
      sortBy?: TradeSortField;
      sortDir?: 'asc' | 'desc';
    },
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
      const isFiltered = Boolean(params?.security || (params?.status && params.status !== 'all'));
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
        status: params?.status,
        security: params?.security,
        sortBy: params?.sortBy,
        sortDir: params?.sortDir,
      })}`,
    );
  },

  refreshQuotes: (fileId: string) =>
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
        })
      : request<QuoteRefreshResponse>(`/files/${encodeURIComponent(fileId)}/quotes/refresh`, {
          method: 'POST',
        }),
};
