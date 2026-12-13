# MCP Server, PDF/CSV Import, and Activity & Backups

Folio v0.2 exposes a native Streamable HTTP MCP server (`POST /mcp`), safe atomic REST Write & Reconciliation endpoints, PP Core PDF/CSV import (`dryRun=true` preview → `dryRun=false` commit), and the `/activity` Web UI ("Log": activity entries and Pre-Write Snapshot Backups + Restore). Accounting rules are edited under Settings → Rules (see [`settings.md`](settings.md)).

## Sub-features

- `mcp-streamable-http` exposes 35 read/write/safety tools, `folio://accounting-rules` resources, and the `folio-broker-sync` prompt at `POST /mcp` (JSON-RPC 2.0, `AuthMiddleware` + `FOLIO_READ_ONLY` enforced).
- `write-dryrun-and-idempotency` validates batches atomically (`dryRun=true` zero side effects), embeds portable `[ref:<externalId>]` in `transaction.note`, skips duplicates when `skipDuplicates=true`, and creates 1 Pre-Write Snapshot Backup before every structural commit.
- `pdf-csv-import` previews (`dryRun=true`) and commits (`dryRun=false`) broker statements via PP Core `PDFImportAssistant` and CSV extractors (`POST /import/pdf`, `POST /import/csv`, and `ImportModal` in the Web UI).
- `os-file-handoff` registers the installed PWA as an Android share target (`share_target`, POST `/share-target`, PDF + CSV) and a desktop file handler (`file_handlers` + `window.launchQueue`). `public/share-target-sw.js` (imported into the Workbox SW) parks shared files in IndexedDB `folio-share-target` and 303-redirects to `/?shared=1`; `AppShell` consumes them and opens `ImportModal` with `initialFiles`, which previews automatically.
- `import-target-preselection` pre-selects the target depot after the first preview when all recognized files share one extractor label: last committed choice for that label (localStorage `folio.importTarget.<fileId>.<label>`), else exactly one depot sharing a distinctive name word (`lib/importTarget.ts`), else the default order. Re-runs the preview (duplicates are per depot) and never overrides a manual pick. No extra hint text: the selects show the choice. UI only; REST/MCP callers pass targets explicitly.
- `import-file-list` lists each selected file with its recognized bank and booking count (or a wrapped "not recognized" line) and an X to remove it. While a PDF preview runs (streamed NDJSON, `stream=true`), a sticky header above the list shows `Dateien werden analysiert…`, `12 von 85` and a progress bar; each row says `Wird analysiert…` until its own file is done, then switches to its result; the footer button shows a spinner with `Dateien werden analysiert…`. Several PDFs that mention the same new security create it once. Removing a file drops its row and bookings locally without a new request (each document is extracted on its own); only a removal during a running analysis restarts it. While a preview is recomputed (e.g. new depot), the booking list stays visible, dimmed. `Dateien hinzufügen` appends (deduped by name+size) instead of replacing. Files from more than one bank block the commit with a short message (one import books into one depot). Duplicates show an orange `Duplikat` badge and are muted and struck through while `Duplikate überspringen` is on.
- `activity-and-backups` renders `/activity` (nav "Log" / "Protokoll" in the pinned sidebar footer) with `Activity` (all entries, loaded page by page while scrolling; the tab badge is the total; event rows: a tap opens a `DetailSheet` listing each operation of the changeset with its target, changed fields and count) and `Backups` (event rows: a tap opens a `DetailSheet` with full ID, time, triggering change (carried by `GET /backups` as `trigger`), size, SHA-256 and `Restore`, which asks in a Radix confirmation dialog and takes a pre-restore safety snapshot; no per-row buttons). Restore is disabled in Demo Mode / `FOLIO_READ_ONLY=true`.

## How to get to it (user POV)

- Click `Import` in the Desktop header (or the Mobile top bar) to open the PDF/CSV Import Modal (hidden when `FOLIO_READ_ONLY=true` or in Demo Mode).
- Choose `Log` in the pinned footer of the desktop sidebar or mobile slide-out drawer (route `/activity`).
- Connect an MCP client to `POST /mcp`, or call `POST /api/v1/files/{id}/transactions`, `POST /api/v1/files/{id}/import/pdf`, `POST /api/v1/files/{id}/import/csv`, `POST /api/v1/files/{id}/reconcile`, `GET /api/v1/files/{id}/backups`, `POST /api/v1/files/{id}/backups/{backupId}/restore`, `GET /api/v1/files/{id}/audit`, and `GET /api/v1/files/{id}/accounting-rules`.

## Driving it with control-folio

Preconditions:

- Folio is launched against a disposable copy of `fixtures/` via `control-folio launch` and `control-folio doctor` reports `ok: true` with `readOnly: false`.
- Headless Chrome is running via `control-folio browser start`.

- **Verify MCP discovery.** Run `$CTRL api POST /mcp --body '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`. Returns HTTP `200` with 35 tools. Run `resources/read` for `folio://accounting-rules` and `prompts/get` for `folio-broker-sync`.
- **Verify MCP dry-run → commit → duplicate skip → reconcile → restore.** Call `folio_create_transactions` with `dryRun: true` (`backupId: null`), then `dryRun: false` (`created.length === 1`, non-null `backupId`), repeat with same `externalId` (`skippedDuplicates.length === 1`), call `folio_reconcile_portfolio` (`reconciled: true`), then call `folio_restore_backup` with the created `backupId`.
- **Verify CSV Import preview & commit.** `POST /api/v1/files/sample/import/csv` with a multipart CSV and `dryRun=true` (HTTP `200`, `items.length >= 1`), then `dryRun=false` (HTTP `201`, `importedCount >= 1`, `backupId` returned).
- **Verify real PDF import.** `POST /api/v1/files/sample/import/pdf?dryRun=true` with a real broker PDF (the backend test `pdfImportExtractsRealBrokerPdfOutsideOsgiIncludingInvisibleOcrLayer` renders one); expect `extractorLabel` of the broker and `items.length >= 1`. A 5-byte `%PDF` stub only proves graceful failure.
- **Verify share target.** In the browser, wait for `navigator.serviceWorker.controller`, then `fetch('/share-target', {method: 'POST', body: FormData('files', File(pdf, 'NoExtension', {type: 'application/pdf'}))})`; expect `r.url` to end in `/?shared=1`. Navigate there: the `PDF / CSV importieren` dialog opens with `NoExtension.pdf` and the extractor preview, and the query param is removed. A second visit to `/?shared=1` shows the `shareFailed` hint (IndexedDB entry consumed).
- **Verify `/activity` & `ImportModal` UI.** Open `/activity` at `1440x900` and `375x812`, run `$CTRL audit-ui` (`findingsCount: 0`, `contrastIssueCount: 0`, zero mobile overflow), switch through `Activity` (tap an entry, the sheet lists its operations) and `Backups` (tap a backup row, the detail sheet shows the full ID; click `Restore` in it to confirm the Radix dialog opens); click `Import` in header to confirm `ImportModal` opens.
- **Proof.** Capture `$CTRL browser screenshot --path "$EVIDENCE_DIR/activity.png"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/import-modal.png"`.

## Gotchas

- Never run write, import, or restore recipes against a real portfolio directory — always use `control-folio launch` against `/tmp/folio-verify-*`.
- PP's `PDFInputFile.convertPDFtoText()` NPEs outside OSGi (`FrameworkUtil.getBundle(..)` is null), so `PortfolioImportAdapter` extracts text itself and feeds PP a `.txt` input. Unrecognized PDFs are retried without invisible (render mode 3) text: Android OCR layers ("VDI generated content") otherwise interleave every glyph twice. The PDFBox 1 legacy fallback is not available on the flat classpath.
- Android only rebuilds the share sheet entry when the WebAPK is reinstalled or its manifest refreshes (up to ~1 day). Without an active service worker, the backend answers `POST /share-target` with `303 ./?shared=error`.
- With every depot (or cash account) retired, the import dialog's target select is disabled and reads `No active depot` / `No active cash account`.
- When `FOLIO_READ_ONLY=true` or `VITE_DEMO_MODE=true`, the `Import` button is hidden, `Restore` is disabled, and mutating REST/MCP calls return HTTP `403 read-only`.
- MCP: `"id": null` is answered like any request (only a missing `id` is a notification); an unknown or missing tool name is JSON-RPC error `-32602`, not `isError`.
- CSV extractors (Trade Republic, XTB) run through `runExtractor` (own `SecurityCache` + post-processing, like PP desktop). PP's `Extractor.extract(List, List)` is a test helper that only knows PDF/IB Flex extractors and answers "can't evaluate client" for everything else.
- PP guesses a CSV date column's format from its first value with lenient `SimpleDateFormat`s (`15.06.2026` → `yyyy.MM.dd` → 0020-12-13, `2025-02-29` → 2025-03-01). Folio picks the first of PP's date formats that parses every value of the column strictly and parses strictly, so an impossible date is a line error in `files[].errors`. Amount format (decimal comma vs. point) is still PP's guess from the server locale.
- A CSV row shorter than the header makes PP's `CSVImporter` throw while mapping columns; Folio reports it as a file error, not a 500.
- PDF stream: `progress.done` is counted and emitted under one lock, so it only increases.
- The Log lists refetch on tab switch and window focus, so writes by agents or another tab show up without a reload.
- Writes that change nothing (same name, already retired, a quote download without new quotes) return `changed: false` and leave no audit entry, backup or revision bump. A failed save removes its pre-write snapshot again (rolled back, nothing replaced).
- Restore entries read "Backup restored · <backupId>" (translated); entries written before this change still show the English backend summary.
- MCP read tools validate their arguments with the REST rules and messages (shared `QueryParams`): `limit`/`offset` out of range or not an integer, unknown currency, `from` after `to` and bad dates are `isError: true`, never clamped or defaulted; `tools/list` names every argument. An unknown file id in `resources/read`/`prompts/get` is `-32602`; a JSON-RPC body over 1 MB (large base64 imports) is `-32600` "Request too large" (use the REST multipart import).
- A double activation of Restore backup sends one restore request (`Button` repeat guard).
