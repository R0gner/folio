# MCP Server, PDF/CSV Import, and Activity & Backups

Folio v0.2 exposes a native Streamable HTTP MCP server (`POST /mcp`), safe atomic REST Write & Reconciliation endpoints, PP Core PDF/CSV import (`dryRun=true` preview → `dryRun=false` commit), and the `/activity` Web UI (Audit Log, Pre-Write Snapshot Backups + Restore, and Accounting Rules).

## Sub-features

- `mcp-streamable-http` exposes 17 read/write/safety tools, `folio://accounting-rules` resources, and the `folio-broker-sync` prompt at `POST /mcp` (JSON-RPC 2.0, `AuthMiddleware` + `FOLIO_READ_ONLY` enforced).
- `write-dryrun-and-idempotency` validates batches atomically (`dryRun=true` zero side effects), embeds portable `[ref:<externalId>]` in `transaction.note`, skips duplicates when `skipDuplicates=true`, and creates 1 Pre-Write Snapshot Backup before every structural commit.
- `pdf-csv-import` previews (`dryRun=true`) and commits (`dryRun=false`) broker statements via PP Core `PDFImportAssistant` and CSV extractors (`POST /import/pdf`, `POST /import/csv`, and `ImportModal` in the Web UI).
- `activity-backups-rules` renders `/activity` with `Audit Log`, `Backups` (with Radix confirmation dialog + pre-restore safety snapshot), and `Accounting Rules` tabs (read-only in Demo Mode / `FOLIO_READ_ONLY=true`).

## How to get to it (user POV)

- Click `Import` in the Desktop header (or Mobile Settings drawer) to open the PDF/CSV Import Modal (hidden when `FOLIO_READ_ONLY=true` or in Demo Mode).
- Choose `Activity` in the desktop sidebar or mobile slide-out sidebar drawer (route `/activity`).
- Connect an MCP client to `POST /mcp`, or call `POST /api/v1/files/{id}/transactions`, `POST /api/v1/files/{id}/import/pdf`, `POST /api/v1/files/{id}/import/csv`, `POST /api/v1/files/{id}/reconcile`, `GET /api/v1/files/{id}/backups`, `POST /api/v1/files/{id}/backups/{backupId}/restore`, `GET /api/v1/files/{id}/audit`, and `GET /api/v1/files/{id}/accounting-rules`.

## Driving it with control-folio

Preconditions:

- Folio is launched against a disposable copy of `fixtures/` via `control-folio launch` and `control-folio doctor` reports `ok: true` with `readOnly: false`.
- Headless Chrome is running via `control-folio browser start`.

- **Verify MCP discovery.** Run `$CTRL api POST /mcp --body '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`. Returns HTTP `200` with 17 tools. Run `resources/read` for `folio://accounting-rules` and `prompts/get` for `folio-broker-sync`.
- **Verify MCP dry-run → commit → duplicate skip → reconcile → restore.** Call `folio_create_transactions` with `dryRun: true` (`backupId: null`), then `dryRun: false` (`created.length === 1`, non-null `backupId`), repeat with same `externalId` (`skippedDuplicates.length === 1`), call `folio_reconcile_portfolio` (`reconciled: true`), then call `folio_restore_backup` with the created `backupId`.
- **Verify CSV Import preview & commit.** `POST /api/v1/files/sample/import/csv` with a multipart CSV and `dryRun=true` (HTTP `200`, `items.length >= 1`), then `dryRun=false` (HTTP `201`, `importedCount >= 1`, `backupId` returned).
- **Verify `/activity` & `ImportModal` UI.** Open `/activity` at `1440x900` and `375x812`, run `$CTRL audit-ui` (`findingsCount: 0`, `contrastIssueCount: 0`, zero mobile overflow), switch through `Audit Log`, `Backups` (click `Restore` to confirm Radix dialog opens), and `Accounting Rules`; click `Import` in header to confirm `ImportModal` opens.
- **Proof.** Capture `$CTRL browser screenshot --path "$EVIDENCE_DIR/activity.png"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/import-modal.png"`.

## Gotchas

- Never run write, import, or restore recipes against a real portfolio directory — always use `control-folio launch` against `/tmp/folio-verify-*`.
- When `FOLIO_READ_ONLY=true` or `VITE_DEMO_MODE=true`, the `Import` button is hidden, `Restore` is disabled, and mutating REST/MCP calls return HTTP `403 read-only`.
