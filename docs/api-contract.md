# Folio v0.1 REST API Contract

Base path: `/api/v1`
Content-Type: `application/json; charset=utf-8`
Error Content-Type: `application/problem+json` (RFC 9457)

---

## 1. Conventions

- **Monetary amounts:** Decimal numbers in major currency units (e.g. `12345.67` for EUR). The active reporting currency is always included as `currency` (ISO 4217, e.g. `"EUR"`, `"USD"`).
- **Shares & unit prices:** Decimal numbers with full PP precision (shares up to 8 decimal places, unit prices up to 4–8 decimal places).
- **Rates & ratios (`ttwror`, `irr`, `volatility`, `maxDrawdown`, `unrealizedGainPct`, `weight`, `yieldOnCost`):** Expressed as **fractions** (`0.0723` = `7.23%`), rounded to 8 decimal places. `null` when mathematically undefined for the interval.
- **Dates & timestamps:** Dates use ISO 8601 `YYYY-MM-DD`. Timestamps use ISO 8601 UTC `YYYY-MM-DDTHH:mm:ssZ`.
- **Common query parameters** (on `/api/v1/files/{id}/*` read endpoints):
  - `filter`: `"all"` (default), a portfolio (depot) UUID, or a cash account UUID. When a depot UUID is given, PP's `PortfolioClientFilter` (including its reference account or strictly the depot) is applied; when an account UUID is given, `AccountClientFilter` is applied.
  - `from`: Start date `YYYY-MM-DD` (inclusive). Optional; defaults to earliest transaction date (or 1 year ago where noted).
  - `to`: End date `YYYY-MM-DD` (inclusive). Optional; defaults to today.
  - `currency`: 3-letter ISO 4217 reporting currency (e.g. `EUR`, `USD`). Optional; defaults to the portfolio file's `baseCurrency`.

---

## 2. Authentication

Controlled by `AUTH_MODE` (`none` default, or `password`) and optional `FOLIO_API_TOKENS` (comma-separated static Bearer tokens).

- When `AUTH_MODE=none`: All `/api/v1/*` endpoints are accessible without credentials.
- When `AUTH_MODE=password`:
  - `GET /api/v1/health`, `GET /api/v1/auth/status`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout` are public.
  - All other `/api/v1/*` endpoints require either:
    - A valid `folio_session` HTTP-only cookie (obtained via `POST /api/v1/auth/login`), OR
    - An `Authorization: Bearer <token>` header matching one of `FOLIO_API_TOKENS`.
  - Unauthenticated requests receive `401 Unauthorized` (RFC 9457 Problem JSON).

### `GET /api/v1/auth/status`
```json
{
  "authMode": "none",
  "authenticated": true
}
```

### `POST /api/v1/auth/login`
Request:
```json
{
  "password": "secret"
}
```
Response (`200 OK`, sets `Set-Cookie: folio_session=...; HttpOnly; SameSite=Lax; Path=/`):
```json
{
  "authenticated": true
}
```

### `POST /api/v1/auth/logout`
Response (`200 OK`, clears `folio_session` cookie):
```json
{
  "authenticated": false
}
```

---

## 3. Error Format (RFC 9457)

All `4xx`/`5xx` responses return `Content-Type: application/problem+json`:
```json
{
  "type": "https://folio.local/problems/not-found",
  "title": "Portfolio file not found",
  "status": 404,
  "detail": "No portfolio file with id 'unknown' is registered.",
  "instance": "/api/v1/files/unknown/overview"
}
```

Standard problem types:
- `bad-request` (400)
- `unauthorized` (401)
- `not-found` (404)
- `conflict` (409 — e.g. optimistic `mtime`/hash conflict during save)
- `internal-error` (500)

---

## 4. System & File Discovery Endpoints

### `GET /api/v1/health`
```json
{
  "status": "ok",
  "version": "0.1.0",
  "ppCoreVersion": "0.91.0",
  "authMode": "none",
  "filesLoaded": 1
}
```

### `GET /api/v1/files`
Lists all discovered `.portfolio` and `.xml` files in `FOLIO_DATA_DIR`.
```json
{
  "files": [
    {
      "id": "sample",
      "name": "sample.xml",
      "baseCurrency": "EUR",
      "revision": 1,
      "lastModified": "2026-12-09T19:00:00Z",
      "securitiesCount": 14,
      "accountsCount": 2,
      "portfoliosCount": 1,
      "transactionsCount": 420,
      "encrypted": false
    }
  ]
}
```

---

## 5. Accounts & Portfolios (Depots)

### `GET /api/v1/files/{id}/accounts`
Query params: `asOf` (or `to`), `currency`.

Returns all depots (portfolios) and cash accounts for populating the global filter selector and account summaries.
```json
{
  "fileId": "sample",
  "currency": "EUR",
  "asOf": "2026-12-09",
  "portfolios": [
    {
      "uuid": "8c5d0b4f-...",
      "name": "Depot",
      "referenceAccountUuid": "3f1e2a9c-...",
      "retired": false,
      "marketValue": 124500.50,
      "positionsCount": 8
    }
  ],
  "accounts": [
    {
      "uuid": "3f1e2a9c-...",
      "name": "Verrechnungskonto",
      "currency": "EUR",
      "retired": false,
      "balance": 3420.15,
      "balanceInReportingCurrency": 3420.15
    }
  ]
}
```

---

## 6. Overview Dashboard

### `GET /api/v1/files/{id}/overview`
Query params: `filter`, `from`, `to`, `currency`.

Aggregates top-level KPIs and an allocation summary for the Overview dashboard.
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "from": "2018-01-01",
  "to": "2026-12-09",
  "kpis": {
    "totalValue": 127920.65,
    "securitiesValue": 124500.50,
    "cashValue": 3420.15,
    "investedCapital": 95000.00,
    "absoluteGain": 32920.65,
    "unrealizedGain": 29500.50,
    "realizedGain": 1200.00,
    "dividends": 2450.15,
    "interest": 120.00,
    "taxes": 350.00,
    "fees": 0.00,
    "ttwror": 0.4125,
    "ttwrorAnnualized": 0.0785,
    "irr": 0.0812,
    "maxDrawdown": -0.2415,
    "volatility": 0.1432,
    "dayChange": 412.30,
    "dayChangePct": 0.0032
  },
  "allocation": {
    "taxonomyId": "asset-classes",
    "taxonomyName": "Asset Classes",
    "slices": [
      {
        "id": "equity",
        "name": "Equity",
        "color": "#4f46e5",
        "value": 98500.50,
        "weight": 0.770012
      },
      {
        "id": "cash",
        "name": "Cash",
        "color": "#10b981",
        "value": 29420.15,
        "weight": 0.229988
      }
    ]
  }
}
```
*Note:* If the file has no taxonomies, `allocation` falls back to grouping top holdings + `"Cash"` with `taxonomyId: null` and `taxonomyName: "Holdings"`.

---

## 7. Holdings

### `GET /api/v1/files/{id}/holdings`
Query params: `filter`, `to` (or `asOf`), `currency`, `includeZero` / `includeClosed` (boolean, default `false` — either alias includes closed positions with `shares == 0`).

```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "asOf": "2026-12-09",
  "totalValue": 127920.65,
  "securitiesValue": 124500.50,
  "cashValue": 3420.15,
  "holdings": [
    {
      "securityUuid": "c770a389-0a84-442c-ad85-2a58c3066924",
      "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
      "isin": "IE00B1YZSC51",
      "wkn": "A0MZWQ",
      "ticker": "IQQY.DE",
      "securityCurrency": "EUR",
      "shares": 450.0,
      "currentPrice": 32.15,
      "currentPriceDate": "2026-12-08",
      "marketValue": 14467.50,
      "costBasis": 10200.00,
      "averagePurchasePrice": 22.6667,
      "unrealizedGain": 4267.50,
      "unrealizedGainPct": 0.41838235,
      "realizedGain": 0.0,
      "totalGain": 5112.70,
      "totalGainPct": 0.5012451,
      "ttwror": 0.4412,
      "irr": 0.0891,
      "closed": false,
      "weight": 0.11309746,
      "dividendsTotal": 845.20,
      "retired": false
    }
  ],
  "cashAccounts": [
    {
      "accountUuid": "3f1e2a9c-...",
      "name": "Verrechnungskonto",
      "accountCurrency": "EUR",
      "balance": 3420.15,
      "valueInReportingCurrency": 3420.15,
      "weight": 0.0267365
    }
  ]
}
```

---

## 8. Performance & Timeseries

### `GET /api/v1/files/{id}/performance`
Query params: `filter`, `from`, `to`, `currency`.

```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "from": "2025-12-09",
  "to": "2026-12-09",
  "kpis": {
    "startValue": 105200.00,
    "endValue": 127920.65,
    "netTransfers": 12000.00,
    "absoluteGain": 10720.65,
    "ttwror": 0.0984,
    "ttwrorAnnualized": 0.0984,
    "irr": 0.1012,
    "volatility": 0.1285,
    "maxDrawdown": -0.0842,
    "maxDrawdownFrom": "2026-03-10",
    "maxDrawdownTo": "2026-04-02"
  },
  "series": [
    {
      "date": "2025-12-09",
      "totalValue": 105200.00,
      "investedCapital": 83000.00,
      "accumulatedReturn": 0.0,
      "delta": 0.0,
      "netTransfer": 0.0
    },
    {
      "date": "2025-12-10",
      "totalValue": 105620.40,
      "investedCapital": 83000.00,
      "accumulatedReturn": 0.0039962,
      "delta": 420.40,
      "netTransfer": 0.0
    }
  ],
  "cashflows": [
    {
      "date": "2026-03-15",
      "netAmount": 1000.00,
      "items": [
        {
          "type": "DEPOSIT",
          "label": "Verrechnungskonto",
          "amount": 1000.00
        }
      ]
    }
  ]
}
```
*Note:* `cashflows` contains only dates within `[from, to]` that have non-zero net transferals (`PerformanceIndex.getTransferals()`), respecting `filter` and `currency`. `items` lists the underlying `DEPOSIT`, `REMOVAL`, `DELIVERY_INBOUND`, and `DELIVERY_OUTBOUND` events on that date with signed `amount` (+ inflow, - outflow).

---

## 9. Instrument Detail

### `GET /api/v1/files/{id}/instruments/{uuid}`
Query params: `filter`, `from`, `to`, `currency`.

```json
{
  "fileId": "sample",
  "currency": "EUR",
  "security": {
    "uuid": "c770a389-0a84-442c-ad85-2a58c3066924",
    "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
    "isin": "IE00B1YZSC51",
    "wkn": "A0MZWQ",
    "ticker": "IQQY.DE",
    "currency": "EUR",
    "feed": "PP",
    "note": null,
    "retired": false,
    "latestPrice": 32.15,
    "latestPriceDate": "2026-12-08"
  },
  "position": {
    "shares": 450.0,
    "marketValue": 14467.50,
    "costBasis": 10200.00,
    "averagePurchasePrice": 22.6667,
    "unrealizedGain": 4267.50,
    "unrealizedGainPct": 0.41838235,
    "realizedGain": 0.0,
    "dividendsTotal": 845.20,
    "irr": 0.0891,
    "ttwror": 0.4412
  },
  "prices": [
    { "date": "2025-12-09", "close": 29.40 },
    { "date": "2025-12-10", "close": 29.55 }
  ],
  "transactions": [
    {
      "uuid": "tx-uuid-1",
      "date": "2025-01-15",
      "dateTime": "2025-01-15T00:00:00Z",
      "type": "BUY",
      "amount": 1500.00,
      "currency": "EUR",
      "shares": 50.0,
      "price": 30.00,
      "fees": 0.0,
      "taxes": 0.0,
      "portfolioName": "Depot",
      "accountName": "Verrechnungskonto",
      "note": null
    }
  ]
}
```

---

## 10. Dividends & Earnings

### `GET /api/v1/files/{id}/dividends`
Query params: `filter`, `from`, `to`, `currency`.

```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "from": "2018-01-01",
  "to": "2026-12-09",
  "totalDividends": 2450.15,
  "totalInterest": 120.00,
  "totalTaxes": 350.00,
  "netEarnings": 2220.15,
  "byMonth": [
    {
      "year": 2025,
      "month": 1,
      "yearMonth": "2025-01",
      "dividends": 85.40,
      "interest": 10.00,
      "taxes": 12.50,
      "net": 82.90
    }
  ],
  "byYear": [
    {
      "year": 2025,
      "dividends": 1120.50,
      "interest": 120.00,
      "taxes": 180.00,
      "net": 1060.50
    }
  ],
  "bySecurity": [
    {
      "securityUuid": "c770a389-0a84-442c-ad85-2a58c3066924",
      "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
      "isin": "IE00B1YZSC51",
      "totalAmount": 845.20,
      "paymentsCount": 16,
      "lastPaymentDate": "2026-09-15"
    }
  ],
  "payments": [
    {
      "uuid": "tx-uuid-div-1",
      "date": "2026-09-15",
      "securityUuid": "c770a389-0a84-442c-ad85-2a58c3066924",
      "securityName": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
      "accountUuid": "3f1e2a9c-...",
      "accountName": "Verrechnungskonto",
      "type": "DIVIDENDS",
      "grossAmount": 72.50,
      "taxes": 10.20,
      "netAmount": 62.30,
      "currency": "EUR",
      "shares": 450.0
    }
  ]
}
```

---

## 11. Taxonomies

### `GET /api/v1/files/{id}/taxonomies`
Query params: `filter`, `to` (or `asOf`), `currency`.

Returns all taxonomies in the portfolio file with hierarchical category allocations computed via `GroupByTaxonomy`.
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "asOf": "2026-12-09",
  "taxonomies": [
    {
      "id": "f4c1a2b3-...",
      "name": "Asset Classes",
      "totalValue": 127920.65,
      "unassignedValue": 0.0,
      "categories": [
        {
          "id": "cat-uuid-1",
          "name": "Equity",
          "color": "#4f46e5",
          "targetWeight": 0.70,
          "actualValue": 98500.50,
          "actualWeight": 0.770012,
          "children": [
            {
              "id": "cat-uuid-1a",
              "name": "Developed Markets",
              "color": "#6366f1",
              "targetWeight": 0.50,
              "actualValue": 74500.00,
              "actualWeight": 0.582392,
              "children": [],
              "items": [
                {
                  "kind": "SECURITY",
                  "uuid": "c770a389-0a84-442c-ad85-2a58c3066924",
                  "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
                  "value": 14467.50,
                  "weight": 0.113097
                }
              ],
              "positions": [
                {
                  "id": "c770a389-0a84-442c-ad85-2a58c3066924",
                  "uuid": "c770a389-0a84-442c-ad85-2a58c3066924",
                  "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
                  "ticker": "IQQY.DE",
                  "type": "security",
                  "marketValue": 14467.50,
                  "weight": 0.113097
                }
              ]
            }
          ],
          "items": [],
          "positions": []
        }
      ]
    }
  ]
}
```
*Note:* `positions` lists all securities (`type: "security"`) and accounts (`type: "account"`) directly assigned to that category node (sorted descending by `marketValue`, in the active reporting `currency`, respecting `filter`). Multi-level taxonomies populate `children` (with their own `actualValue` and `positions`) as well as any direct `positions` at every level, including the `Unassigned` (`"$unassigned$"`) node when present.

### `GET /api/v1/files/{id}/taxonomies/{taxonomyId}/history`
Query params: `filter`, `from`, `to`, `currency`.

Returns historical category valuations for a single taxonomy over the requested date range (downsampled to at most 140 evenly spaced dates including `from` and `to`, computed via PP's `ClientSnapshot` + `GroupByTaxonomy`). Includes an `Unassigned` (`"$unassigned$"`) series only if non-zero at any sampled date. `values` aligns 1:1 with `dates`.
```json
{
  "fileId": "sample",
  "filter": "all",
  "taxonomyId": "f4c1a2b3-...",
  "taxonomyName": "Asset Classes",
  "currency": "EUR",
  "from": "2019-01-01",
  "to": "2026-12-09",
  "dates": ["2019-01-01", "2019-01-22", "2026-12-09"],
  "categories": [
    {
      "id": "cat-uuid-1",
      "name": "Equity",
      "color": "#4f46e5",
      "values": [12000.00, 12450.50, 98500.50]
    },
    {
      "id": "cat-uuid-2",
      "name": "Cash",
      "color": "#10b981",
      "values": [3000.00, 2950.00, 29420.15]
    }
  ]
}
```

---

## 12. Transactions

### `GET /api/v1/files/{id}/transactions`
Query params:
- `filter`: `"all"` | portfolio UUID | account UUID
- `from`, `to`: date range `YYYY-MM-DD`
- `currency`: reporting currency
- `type`: comma-separated transaction types (e.g. `BUY,SELL,DIVIDENDS,DEPOSIT,REMOVAL,DELIVERY_INBOUND,DELIVERY_OUTBOUND,INTEREST,FEES,TAXES,TRANSFER_IN,TRANSFER_OUT`)
- `securityUuid`: filter by instrument UUID
- `search`: case-insensitive substring match against security name, ISIN, account/portfolio name, or note
- `sortBy`: sort column — `date` (default), `type`, `security`, `account`, `shares`, `amount`, `fees`, `taxes` (unknown value returns `400 bad-request`)
- `sortDir`: sort direction — `desc` (default) or `asc` (unknown value returns `400 bad-request`)
- `limit`: integer (default `100`, max `1000`)
- `offset`: integer (default `0`)

Returns transactions sorted across the full filtered result set before pagination (with `dateTime` descending + `uuid` as deterministic tie-breakers).
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "totalCount": 420,
  "limit": 100,
  "offset": 0,
  "transactions": [
    {
      "uuid": "tx-uuid-1",
      "date": "2026-11-15",
      "dateTime": "2026-11-15T00:00:00Z",
      "source": "PORTFOLIO",
      "type": "BUY",
      "amount": 1500.00,
      "currency": "EUR",
      "amountInReportingCurrency": 1500.00,
      "shares": 50.0,
      "price": 30.00,
      "fees": 1.50,
      "taxes": 0.0,
      "securityUuid": "c770a389-0a84-442c-ad85-2a58c3066924",
      "securityName": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
      "securityIsin": "IE00B1YZSC51",
      "portfolioUuid": "8c5d0b4f-...",
      "portfolioName": "Depot",
      "accountUuid": "3f1e2a9c-...",
      "accountName": "Verrechnungskonto",
      "note": "Monthly savings plan"
    }
  ]
}
```

---

## 13. Trades (Matched FIFO Trades)

### `GET /api/v1/files/{id}/trades`
Query params:
- `filter`: `"all"` (default) | portfolio UUID | account UUID (respects `ClientFilter`)
- `currency`: 3-letter ISO-4217 reporting currency (optional; default file's `baseCurrency`)
- `status`: `"all"` (default) | `"open"` | `"closed"` (invalid returns `400 bad-request`)
- `security`: optional security UUID to filter trades for a single instrument
- `sortBy`: `"entryDate"` (default) | `"exitDate"` | `"security"` | `"shares"` | `"entryValue"` | `"exitValue"` | `"profitLoss"` | `"returnPct"` | `"irr"` | `"holdingPeriodDays"` (invalid returns `400 bad-request`)
- `sortDir`: `"desc"` (default) | `"asc"` (invalid returns `400 bad-request`)

Computes matched FIFO trades directly via Portfolio Performance's native `TradeCollector`. `summary` reflects the filtered trades (after `filter`, `status`, and `security`). Per-security collector exceptions (if any) are reported in `warnings` rather than failing the whole request.

```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "status": "all",
  "summary": {
    "totalTrades": 14,
    "openTrades": 10,
    "closedTrades": 4,
    "winningTrades": 9,
    "losingTrades": 5,
    "winRate": 0.64285714,
    "totalProfitLoss": 1245.60,
    "averageReturnPct": 0.084215,
    "averageHoldingPeriodDays": 412.5
  },
  "trades": [
    {
      "id": "c770a389-0a84-442c-ad85-2a58c3066924:8c5d0b4f-...:2019-01-15:open:0",
      "securityUuid": "c770a389-0a84-442c-ad85-2a58c3066924",
      "securityName": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
      "ticker": "IQQY.DE",
      "portfolioName": "Depot",
      "status": "OPEN",
      "shares": 45.0,
      "entryDate": "2019-01-15",
      "exitDate": null,
      "holdingPeriodDays": 1240,
      "entryValue": 1000.00,
      "exitValue": 1250.00,
      "profitLoss": 250.00,
      "returnPct": 0.25,
      "irr": 0.0682,
      "currency": "EUR"
    }
  ],
  "warnings": []
}
```

---

## 14. Quote Refresh (EoD)

### `POST /api/v1/files/{id}/quotes/refresh`
Triggers an on-demand End-of-Day quote refresh for all non-retired securities in the file using Portfolio Performance's configured `QuoteFeed` providers, persists the updated file atomically (with optimistic `mtime`/hash guard), bumps `revision`, and invalidates caches.

Response (`200 OK`):
```json
{
  "fileId": "sample",
  "revision": 2,
  "updatedSecurities": 6,
  "failedSecurities": 0,
  "skippedSecurities": 2,
  "saved": true,
  "durationMs": 1420,
  "errors": []
}
```
