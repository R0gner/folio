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
  TransactionsResponse,
} from './types';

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

export interface CommonQueryParams {
  filter?: string;
  from?: string;
  to?: string;
  currency?: string;
}

export const api = {
  getHealth: () => request<HealthResponse>('/health'),

  getAuthStatus: () => request<AuthStatusResponse>('/auth/status'),

  login: (password: string) =>
    request<AuthActionResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  logout: () =>
    request<AuthActionResponse>('/auth/logout', {
      method: 'POST',
    }),

  getFiles: () => request<FilesResponse>('/files'),

  getAccounts: (fileId: string, params?: { asOf?: string; currency?: string }) =>
    request<AccountsResponse>(
      `/files/${encodeURIComponent(fileId)}/accounts${buildQuery({
        asOf: params?.asOf,
        currency: params?.currency,
      })}`,
    ),

  getOverview: (fileId: string, params?: CommonQueryParams) =>
    request<OverviewResponse>(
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
    request<HoldingsResponse>(
      `/files/${encodeURIComponent(fileId)}/holdings${buildQuery({
        filter: params?.filter,
        to: params?.to,
        currency: params?.currency,
        includeZero: params?.includeZero ? 'true' : undefined,
      })}`,
    ),

  getPerformance: (fileId: string, params?: CommonQueryParams) =>
    request<PerformanceResponse>(
      `/files/${encodeURIComponent(fileId)}/performance${buildQuery({
        filter: params?.filter,
        from: params?.from,
        to: params?.to,
        currency: params?.currency,
      })}`,
    ),

  getInstrumentDetail: (fileId: string, uuid: string, params?: CommonQueryParams) =>
    request<InstrumentDetailResponse>(
      `/files/${encodeURIComponent(fileId)}/instruments/${encodeURIComponent(uuid)}${buildQuery({
        filter: params?.filter,
        from: params?.from,
        to: params?.to,
        currency: params?.currency,
      })}`,
    ),

  getDividends: (fileId: string, params?: CommonQueryParams) =>
    request<DividendsResponse>(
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
    request<TaxonomiesResponse>(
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
    request<TaxonomyHistoryResponse>(
      `/files/${encodeURIComponent(fileId)}/taxonomies/${encodeURIComponent(taxonomyId)}/history${buildQuery({
        filter: params?.filter,
        from: params?.from,
        to: params?.to,
        currency: params?.currency,
      })}`,
    ),

  getTransactions: (
    fileId: string,
    params?: CommonQueryParams & {
      type?: string;
      securityUuid?: string;
      search?: string;
      limit?: number;
      offset?: number;
    },
  ) =>
    request<TransactionsResponse>(
      `/files/${encodeURIComponent(fileId)}/transactions${buildQuery({
        filter: params?.filter,
        from: params?.from,
        to: params?.to,
        currency: params?.currency,
        type: params?.type,
        securityUuid: params?.securityUuid,
        search: params?.search,
        limit: params?.limit,
        offset: params?.offset,
      })}`,
    ),

  refreshQuotes: (fileId: string) =>
    request<QuoteRefreshResponse>(`/files/${encodeURIComponent(fileId)}/quotes/refresh`, {
      method: 'POST',
    }),
};
