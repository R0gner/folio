#!/usr/bin/env bash
# Fuzzes the REST API against its OpenAPI document (served, = docs/openapi.json) with Schemathesis: a Folio server on fixture data only
# (folio-fixtures presets, never a real portfolio), the invariant checker on; a 5xx or a response that
# breaks the documented schema is a failure.
#   backend/scripts/api-fuzz.sh [max-examples per operation, default 20]
# Needs `./gradlew installDist` and `schemathesis` on PATH (pip install schemathesis). Port: FOLIO_FUZZ_PORT (8941).
# Reports (JUnit + reproducible pytest cases) land in backend/build/reports/api-fuzz/.
set -euo pipefail
cd "$(dirname "$0")/.."
examples="${1:-20}"
port="${FOLIO_FUZZ_PORT:-8941}"
data="$(mktemp -d)"
reports="build/reports/api-fuzz"
mkdir -p "$reports"
trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; rm -rf "$data"' EXIT

build/install/folio-backend/bin/folio-fixtures edge-basic,multi-currency,oversell,plans,taxonomies-deep --out-dir "$data" >/dev/null

FOLIO_PORT="$port" FOLIO_DATA_DIR="$data" FOLIO_FX_REFRESH_ENABLED=false FOLIO_LOG_FILE=false \
  JAVA_OPTS="-Dfolio.invariants=true" build/install/folio-backend/bin/folio-backend >"$reports/server.log" 2>&1 &
server=$!

# Network-bound routes (quote feeds, the PP login) would fuzz third-party services, not Folio.
schemathesis --config-file scripts/schemathesis.toml run "http://127.0.0.1:$port/api/v1/openapi.json" \
  --wait-for-schema 60 \
  --checks not_a_server_error,response_schema_conformance,content_type_conformance \
  --max-examples "$examples" \
  --exclude-path-regex '/quote-sources/|/quotes/refresh|/instruments/test-feed|/search/securities' \
  --report junit,pytest --report-dir "$reports" --generation-database build/schemathesis-db \
  --no-color

# Writes only: schema-violating input must get a 4xx (negative_data_rejection). Read endpoints are left out on
# purpose: they read an empty query value ("?to=") as "not given". Known, open write leniencies: login accepts a
# non-string password shape, reconcile reads a null tolerance as the default, PDF import ignores a malformed
# `stream` flag.
schemathesis --config-file scripts/schemathesis.toml run "http://127.0.0.1:$port/api/v1/openapi.json" \
  --checks negative_data_rejection \
  --mode negative \
  --include-method POST --include-method PUT --include-method PATCH --include-method DELETE \
  --max-examples "$examples" \
  --exclude-path-regex '/quote-sources/|/quotes/refresh|/instruments/test-feed|/search/securities|/auth/login|/reconcile|/import/pdf' \
  --report junit --report-dir "$reports/negative" \
  --no-color
