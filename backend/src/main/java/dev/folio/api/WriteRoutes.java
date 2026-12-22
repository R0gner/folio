package dev.folio.api;

import dev.folio.core.model.ChangeModels.ChangesetRequest;
import dev.folio.core.model.ChangeModels.OperationsResponse;
import dev.folio.core.model.CoreModels.BenchmarksResponse;
import dev.folio.core.model.CoreModels.SaveBenchmarksRequest;
import dev.folio.core.model.DashboardModels.DashboardsResponse;
import dev.folio.core.model.DashboardModels.SaveDashboardsRequest;
import dev.folio.core.model.ImportModels.ImportOptions;
import dev.folio.core.model.ImportModels.ImportResponse;
import dev.folio.core.model.CsvModels.CsvMapping;
import dev.folio.core.model.CsvModels.CsvTemplatesResponse;
import dev.folio.core.model.ImportModels.ImportSecurity;
import dev.folio.core.model.ImportModels.ImportTarget;
import dev.folio.core.model.SearchModels.QuotePreview;
import dev.folio.core.model.SearchModels.SecurityHitReport;
import dev.folio.core.model.SearchModels.SecuritySearchReport;
import dev.folio.core.model.WriteModels.*;
import dev.folio.service.ImportService;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import dev.folio.service.ServiceExceptions.ValidationException;
import dev.folio.core.JsonInputErrors;
import dev.folio.core.JsonInputs;
import com.fasterxml.jackson.core.JsonProcessingException;
import dev.folio.service.WriteService;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.folio.core.ops.InstrumentOps;
import dev.folio.api.openapi.ApiParam;
import dev.folio.api.openapi.ApiRouter;
import dev.folio.core.model.ChangeModels.ChangesetResponse;
import dev.folio.core.model.ImportModels.ImportFileProgress;
import dev.folio.core.ops.Doc;
import dev.folio.service.AccountingRulesService.AccountingRulesResponse;
import dev.folio.service.AccountingRulesService.SaveAccountingRulesRequest;
import dev.folio.service.AuditLogService.AuditLogResponse;
import dev.folio.service.PersistenceService.RestoreResult;
import dev.folio.service.PortfolioRegistry.FileSummary;
import io.javalin.http.HandlerType;
import io.javalin.http.Context;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import static dev.folio.api.QueryParams.DRY_RUN;
import static dev.folio.api.QueryParams.OFFSET;
import static dev.folio.api.QueryParams.SOURCE;

/**
 * Registers all v0.2.0 write, security search, reconciliation, backup, audit, accounting-rules, dashboard and benchmark routes.
 */
public class WriteRoutes {

    public record BackupsListResponse(
        String fileId,
        List<WriteService.BackupItem> backups,
        int dailyBackupsCount,
        boolean hasCustomAccountingRules,
        int auditEntriesCount
    ) {}

    /** One line of a streamed PDF preview ({@code stream=true}). */
    public sealed interface ImportStreamLine permits ImportFileLine, ImportResultLine, ImportErrorLine {}

    /** A document was analyzed; {@code progress.done} counts in completion order. */
    public record ImportFileLine(@Doc(allowed = "file") String type, ImportFileProgress progress)
        implements ImportStreamLine {}

    /** The last line on success. */
    public record ImportResultLine(@Doc(allowed = "result") String type, ImportResponse response)
        implements ImportStreamLine {}

    /** The last line when the preview failed after the first line was sent. */
    public record ImportErrorLine(@Doc(allowed = "error") String type, ProblemDetail problem)
        implements ImportStreamLine {}

    private static final ApiParam FILE = ApiParam.file("file", "The uploaded file");
    private static final ApiParam FILES = ApiParam.files("files", "Uploaded files (several allowed)");
    private static final ApiParam FILE_PASSWORD = ApiParam.string("password", "Password of an encrypted file");
    private static final ApiParam IMPORT_DRY_RUN = ApiParam.bool("dryRun", "Preview only (default true)");
    private static final ApiParam SKIP_DUPLICATES = ApiParam.bool("skipDuplicates",
        "Leave out items that are already booked (default true)");
    private static final ApiParam ITEMS = ApiParam.string("items",
        "Import exactly these items: comma-separated items[].id of a dry run, also ones already booked. An empty value "
            + "imports none. Omit it for every item, minus duplicates when skipDuplicates is on");
    private static final ApiParam PORTFOLIO_UUID = ApiParam.string("portfolioUuid", "Target depot UUID");
    private static final ApiParam ACCOUNT_UUID = ApiParam.string("accountUuid",
        "Target cash account UUID; a booking in another currency goes to an account in that currency");
    private static final ApiParam TARGETS = ApiParam.string("targets",
        "Targets for single documents or banks, a JSON array of {document|bank, portfolioUuid, accountUuids}");
    private static final ApiParam SECURITIES = ApiParam.string("securities",
        "Securities of the file to book on instead of creating new ones, a JSON array of {key, securityUuid} with "
            + "newSecurities[].key of a dry run");
    private static final ApiParam CONVERT_TO_DELIVERY = ApiParam.bool("convertToDelivery",
        "Book purchases and sales as deliveries, without a cash account (default false)");
    private static final ApiParam REMOVE_DIVIDENDS = ApiParam.bool("removeDividends",
        "Book a withdrawal of the same amount for every dividend (default false)");
    private static final ApiParam IMPORT_NOTES = ApiParam.bool("importNotes",
        "Keep the notes from the documents, such as order numbers (default true)");

    public record CreateFileRequest(
        String name,
        String baseCurrency,
        String format,
        String source,
        @dev.folio.core.model.Nullable String accountName,
        @dev.folio.core.model.Nullable String depotName
    ) {}

    private final WriteService writeService;
    private final ImportService importService;

    public WriteRoutes(WriteService writeService) {
        this(writeService, null);
    }

    public WriteRoutes(WriteService writeService, ImportService importService) {
        this.writeService = writeService;
        this.importService = importService;
    }

    public void register(ApiRouter api) {
        api.get("/api/v1/operations", OperationsResponse.class, ctx ->
            new OperationsResponse(writeService.executor().describe()));

        api.post("/api/v1/files", FileSummary.class, ctx -> {
            CreateFileRequest req = parseBody(ctx, CreateFileRequest.class);
            ctx.status(201);
            return writeService.createFile(req.name(), req.baseCurrency(), req.format(),
                req.source() != null ? req.source() : "api", req.accountName(), req.depotName());
        }).body(CreateFileRequest.class).status(201);

        api.post("/api/v1/files/import", FileSummary.class, ctx -> {
            List<dev.folio.core.model.ImportModels.UploadedFile> uploads = extractUploads(ctx);
            if (uploads.size() != 1) throw new InvalidQueryException("Send exactly one multipart file field 'file'.");
            var upload = uploads.get(0);
            ctx.status(201);
            // Form field only: a query parameter would end up in the logs of a proxy.
            String password = ctx.formParam("password");
            return writeService.importFile(upload.filename(), upload.bytes(), paramOrForm(ctx, "source"),
                password == null || password.isEmpty() ? null : password.toCharArray());
        }).form(FILE, FILES, FILE_PASSWORD, SOURCE).status(201);

        api.raw(HandlerType.GET, "/api/v1/files/{id}/download", null, ctx -> {
            WriteService.Download d = writeService.download(ctx.pathParam("id"));
            String ascii = d.fileName().replaceAll("[^A-Za-z0-9._-]", "_");
            ctx.header("Content-Disposition", "attachment; filename=\"" + ascii + "\"; filename*=UTF-8''"
                + java.net.URLEncoder.encode(d.fileName(), java.nio.charset.StandardCharsets.UTF_8).replace("+", "%20"));
            ctx.header("Cache-Control", "no-store");
            ctx.contentType(d.fileName().toLowerCase(java.util.Locale.ROOT).endsWith(".xml")
                ? "application/xml" : "application/octet-stream");
            ctx.result(d.bytes());
        }).binary("application/xml", "application/octet-stream");

        api.delete("/api/v1/files/{id}", WriteService.DeleteFileResponse.class, ctx -> {
            String id = ctx.pathParam("id");
            boolean deleteBackups = Boolean.TRUE.equals(parseOptionalBoolean(ctx, "deleteBackups"));
            Long expectedRevision = parseOptionalLong(ctx, "expectedRevision");
            return writeService.deleteFile(id, deleteBackups, expectedRevision, ctx.queryParam("source"));
        }).query(
            ApiParam.bool("deleteBackups",
                "Also delete all pre-write snapshots, daily backups, per-file accounting rules, dashboards and benchmarks (default false)"),
            ApiParam.longInteger("expectedRevision",
                "Expected file revision; fails with 409 file-changed if the file was modified in the meantime", 1),
            SOURCE);

        api.post("/api/v1/files/{id}/changes", ChangesetResponse.class, ctx -> {
            String id = ctx.pathParam("id");
            Boolean queryDryRun = parseOptionalBoolean(ctx, "dryRun");
            ChangesetRequest req = parseBody(ctx, ChangesetRequest.class);
            return writeService.executor().applyChangeset(id, req, queryDryRun, "api");
        }).query(DRY_RUN).body(ChangesetRequest.class);

        api.post("/api/v1/files/{id}/transactions", BatchTransactionResponse.class, ctx -> {
            String id = ctx.pathParam("id");
            Boolean queryDryRun = parseOptionalBoolean(ctx, "dryRun");
            BatchTransactionRequest req = parseBody(ctx, BatchTransactionRequest.class);
            BatchTransactionResponse res = writeService.createTransactions(id, req, queryDryRun);
            ctx.status(res.dryRun() ? 200 : 201);
            return res;
        }).query(DRY_RUN).body(BatchTransactionRequest.class).status(200, 201);

        api.get("/api/v1/files/{id}/transactions/{uuid}", TransactionDraft.class, ctx ->
            writeService.describeTransaction(ctx.pathParam("id"), ctx.pathParam("uuid")));

        api.get("/api/v1/files/{id}/taxonomy-structure", dev.folio.core.ops.TaxonomyOps.TaxonomyStructure.class, ctx ->
            writeService.describeTaxonomies(ctx.pathParam("id")));

        api.delete("/api/v1/files/{id}/transactions/{uuid}", DeleteTransactionResult.class, ctx ->
            writeService.deleteTransaction(ctx.pathParam("id"), ctx.pathParam("uuid"), ctx.queryParam("source"))
        ).query(SOURCE);

        api.get("/api/v1/search/securities", SecuritySearchResponse.class, ctx ->
            writeService.searchSecurities(ctx.queryParam("q"), QueryParams.optionalInt("limit", ctx.queryParam("limit"),
                QueryParams.SEARCH_LIMIT, 1, QueryParams.MAX_LIMIT))
        ).query(ApiParam.string("q", "Name, ISIN, WKN or ticker"),
            ApiParam.integer("limit", "Max hits (totalCount says how many there are)", 1, QueryParams.MAX_LIMIT,
                QueryParams.SEARCH_LIMIT));

        api.get("/api/v1/files/{id}/search/securities", SecuritySearchReport.class, ctx ->
            writeService.searchSecurities(ctx.pathParam("id"), ctx.queryParam("q"),
                QueryParams.optionalInt("answered", ctx.queryParam("answered"), -1, -1, QueryParams.MAX_LIMIT),
                QueryParams.optionalInt("limit", ctx.queryParam("limit"), QueryParams.SEARCH_LIMIT, 1,
                    QueryParams.MAX_LIMIT))
        ).query(ApiParam.string("q", "Name, ISIN, WKN or ticker"),
            ApiParam.integer("answered", "Wait until more than this many sources have finished (default: answer at once "
                + "with what is there)", -1, QueryParams.MAX_LIMIT, -1),
            ApiParam.integer("limit", "Max hits (totalCount says how many there are)", 1, QueryParams.MAX_LIMIT,
                QueryParams.SEARCH_LIMIT));

        api.get("/api/v1/files/{id}/search/securities/{key}", SecurityHitReport.class, ctx ->
            writeService.describeSearchHit(ctx.pathParam("id"), ctx.pathParam("key")));

        api.get("/api/v1/files/{id}/search/quote-preview", QuotePreview.class, ctx ->
            writeService.previewQuotes(ctx.pathParam("id"), ctx.queryParam("offer"))
        ).query(ApiParam.string("offer", "Offer id of a search hit"));

        api.post("/api/v1/files/{id}/instruments", InstrumentMutationResponse.class, ctx -> {
            String id = ctx.pathParam("id");
            JsonNode body = parseBody(ctx, JsonNode.class);
            ctx.status(201);
            return writeService.createInstrument(id, bodyAs(body, InstrumentOps.CreateInput.class), sourceOf(body));
        }).lenientBody(InstrumentOps.CreateInput.class, List.of("source")).status(201);

        api.patch("/api/v1/files/{id}/instruments/{uuid}", InstrumentMutationResponse.class, ctx -> {
            String id = ctx.pathParam("id");
            String uuid = ctx.pathParam("uuid");
            ObjectNode body = parseBody(ctx, ObjectNode.class);
            body.put("uuid", uuid);
            return writeService.patchInstrument(id, bodyAs(body, InstrumentOps.UpdateInput.class), sourceOf(body));
        }).lenientBody(InstrumentOps.UpdateInput.class, List.of("source"), "uuid");

        api.patch("/api/v1/files/{id}/accounts/{uuid}", AccountMutationResponse.class, ctx -> {
            PatchAccountRequest req = parseBody(ctx, PatchAccountRequest.class);
            return writeService.patchAccount(ctx.pathParam("id"), ctx.pathParam("uuid"), req);
        }).body(PatchAccountRequest.class);

        api.post("/api/v1/files/{id}/instruments/test-feed", InstrumentOps.FeedTestResult.class, ctx ->
            writeService.testQuoteFeed(ctx.pathParam("id"),
                bodyAs(parseBody(ctx, JsonNode.class), InstrumentOps.FeedTestInput.class))
        ).lenientBody(InstrumentOps.FeedTestInput.class, List.of());

        api.put("/api/v1/files/{id}/instruments/{uuid}/taxonomies", AssignTaxonomiesResponse.class, ctx -> {
            Boolean queryDryRun = parseOptionalBoolean(ctx, "dryRun");
            AssignTaxonomiesRequest req = parseBody(ctx, AssignTaxonomiesRequest.class);
            return writeService.assignTaxonomies(ctx.pathParam("id"), ctx.pathParam("uuid"), req, queryDryRun);
        }).query(DRY_RUN).body(AssignTaxonomiesRequest.class);

        api.post("/api/v1/files/{id}/reconcile", ReconcileResponse.class, ctx ->
            writeService.reconcile(ctx.pathParam("id"), parseBody(ctx, ReconcileRequest.class))
        ).body(ReconcileRequest.class);

        api.get("/api/v1/files/{id}/backups", BackupsListResponse.class, ctx -> {
            String id = ctx.pathParam("id");
            return new BackupsListResponse(
                id,
                writeService.listBackups(id),
                writeService.dailyBackupsCount(id),
                writeService.hasCustomAccountingRules(id),
                writeService.auditEntriesCount(id)
            );
        });

        api.post("/api/v1/files/{id}/backups/{backupId}/restore", RestoreResult.class, ctx ->
            writeService.restoreBackup(ctx.pathParam("id"), ctx.pathParam("backupId"), ctx.queryParam("source"))
        ).query(SOURCE);

        api.get("/api/v1/files/{id}/audit", AuditLogResponse.class, ctx -> {
            int limit = QueryParams.optionalInt("limit", ctx.queryParam("limit"), 50, 1, QueryParams.MAX_AUDIT_LIMIT);
            int offset = QueryParams.optionalInt("offset", ctx.queryParam("offset"), 0, 0, Integer.MAX_VALUE);
            return writeService.listAudit(ctx.pathParam("id"), limit, offset);
        }).query(ApiParam.integer("limit", "Page size", 1, QueryParams.MAX_AUDIT_LIMIT, 50), OFFSET);

        api.get("/api/v1/files/{id}/accounting-rules", AccountingRulesResponse.class, ctx ->
            writeService.getAccountingRules(ctx.pathParam("id"), ctx.queryParam("lang"))
        ).query(ApiParam.string("lang", "Language of the default rules (en, de)"));

        api.put("/api/v1/files/{id}/accounting-rules", AccountingRulesResponse.class, ctx -> {
            var req = parseBody(ctx, SaveAccountingRulesRequest.class);
            return writeService.saveAccountingRules(ctx.pathParam("id"), req.content(), req.scope(),
                req.expectedVersion(), ctx.queryParam("source"));
        }).query(SOURCE).body(SaveAccountingRulesRequest.class);

        api.get("/api/v1/files/{id}/dashboards", DashboardsResponse.class, ctx ->
            writeService.getDashboards(ctx.pathParam("id")));

        api.put("/api/v1/files/{id}/dashboards", DashboardsResponse.class, ctx ->
            writeService.saveDashboards(ctx.pathParam("id"), parseBody(ctx, SaveDashboardsRequest.class))
        ).body(SaveDashboardsRequest.class);

        api.get("/api/v1/files/{id}/benchmarks", BenchmarksResponse.class, ctx ->
            writeService.getBenchmarks(ctx.pathParam("id")));

        api.put("/api/v1/files/{id}/benchmarks", BenchmarksResponse.class, ctx ->
            writeService.saveBenchmarks(ctx.pathParam("id"), parseBody(ctx, SaveBenchmarksRequest.class))
        ).body(SaveBenchmarksRequest.class);

        api.get("/api/v1/csv-templates", CsvTemplatesResponse.class, ctx -> writeService.csvTemplates());
        api.put("/api/v1/csv-templates/{name}", CsvTemplatesResponse.class, ctx ->
            writeService.saveCsvTemplate(ctx.pathParam("name"), parseBody(ctx, CsvMapping.class))
        ).body(CsvMapping.class);
        api.delete("/api/v1/csv-templates/{name}", CsvTemplatesResponse.class, ctx ->
            writeService.deleteCsvTemplate(ctx.pathParam("name")));

        if (importService != null) {
            api.post("/api/v1/files/{id}/import/pdf", ImportResponse.class, ctx -> {
                String id = ctx.pathParam("id");
                List<dev.folio.core.model.ImportModels.UploadedFile> uploads = extractUploads(ctx);
                boolean dryRun = parseImportDryRun(ctx);
                ImportOptions options = importOptions(ctx);
                String source = paramOrForm(ctx, "source");
                if (dryRun && parseImportBool(ctx, "stream", false)) {
                    streamPdfPreview(ctx, id, uploads, options, source);
                    return null;
                }
                ImportResponse res = importService.importPdf(id, uploads, options, dryRun, source);
                ctx.status(res.dryRun() ? 200 : 201);
                return res;
            }).form(FILES, FILE, IMPORT_DRY_RUN, SKIP_DUPLICATES, ITEMS, PORTFOLIO_UUID, ACCOUNT_UUID, TARGETS, SECURITIES,
                CONVERT_TO_DELIVERY, REMOVE_DIVIDENDS, IMPORT_NOTES, SOURCE,
                ApiParam.bool("stream", "With dryRun: answer as NDJSON, one line per analyzed file, then the result"))
              .status(200, 201)
              .stream("application/x-ndjson", ImportStreamLine.class);

            api.post("/api/v1/files/{id}/import/csv", ImportResponse.class, ctx -> {
                String id = ctx.pathParam("id");
                List<dev.folio.core.model.ImportModels.UploadedFile> uploads = extractUploads(ctx);
                if (uploads.isEmpty()) {
                    throw new InvalidQueryException("Missing multipart file field ('file' or 'files').");
                }
                boolean dryRun = parseImportDryRun(ctx);
                ImportOptions options = importOptions(ctx);
                String preset = paramOrForm(ctx, "preset");
                String numberFormat = paramOrForm(ctx, "numberFormat");
                String language = paramOrForm(ctx, "language");
                String source = paramOrForm(ctx, "source");
                ImportResponse res = importService.importCsv(
                    id, uploads.get(0), preset, numberFormat, language,
                    json(ctx, "mapping", CsvMapping.class, "a JSON object {kind, delimiter, skipLines, header, columns, types}"),
                    options, dryRun, source);
                ctx.status(res.dryRun() ? 200 : 201);
                return res;
            }).form(FILE, FILES, IMPORT_DRY_RUN, SKIP_DUPLICATES, ITEMS, PORTFOLIO_UUID, ACCOUNT_UUID, TARGETS, SECURITIES,
                CONVERT_TO_DELIVERY, REMOVE_DIVIDENDS, IMPORT_NOTES, SOURCE,
                ApiParam.string("preset", "CSV preset: auto (default), generic, traderepublic, xtb, the name of a saved template, or a part of the name of one of "
                    + "Portfolio Performance's configurations, such as scalable"),
                ApiParam.string("mapping", "How to read the columns, a JSON object {kind, delimiter, skipLines, header, columns, types}; "
                    + "what is left out is detected. files[].csv of a dry run shows the outcome"),
                ApiParam.string("numberFormat", "Amount format: 1.234,56 (decimal comma) or 1,234.56 (decimal point); "
                    + "overrides the detection from the column values"),
                ApiParam.string("language", "UI language (e.g. de, en); decides the decimal separator only when "
                    + "every amount value is ambiguous (e.g. 1.234)"))
              .status(200, 201);
        }
    }

    /** Parses the multipart body (Javalin keeps the parts for later form fields); a malformed one is a 400. */
    private static List<dev.folio.core.model.ImportModels.UploadedFile> extractUploads(Context ctx) throws Exception {
        List<io.javalin.http.UploadedFile> raw = new ArrayList<>();
        try {
            raw.addAll(ctx.uploadedFiles("files"));
            raw.addAll(ctx.uploadedFiles("file"));
            if (raw.isEmpty()) {
                raw.addAll(ctx.uploadedFiles());
            }
        } catch (Exception e) {
            // Jetty's parse errors: an IOException (undeclared through Kotlin; the test-time ApiRouter guard wraps
            // it once more) or an IllegalStateException.
            Throwable cause = e instanceof java.lang.reflect.UndeclaredThrowableException u ? u.getCause() : e;
            if (cause instanceof java.io.IOException || cause instanceof IllegalStateException) {
                throw new InvalidQueryException("Malformed multipart/form-data body.");
            }
            throw e;
        }
        List<dev.folio.core.model.ImportModels.UploadedFile> out = new ArrayList<>(raw.size());
        for (io.javalin.http.UploadedFile uf : raw) {
            try (var in = uf.content()) {
                out.add(new dev.folio.core.model.ImportModels.UploadedFile(uf.filename(), in.readAllBytes()));
            }
        }
        return out;
    }

    private static String paramOrForm(Context ctx, String name) {
        String q = ctx.queryParam(name);
        if (q != null && !q.isBlank()) return q.trim();
        String f = ctx.formParam(name);
        return (f != null && !f.isBlank()) ? f.trim() : null;
    }

    /**
     * PDF preview as NDJSON: one {@code {"type":"file",...}} line per analyzed document as soon as it is
     * done, then {@code {"type":"result","response":...}} or {@code {"type":"error","problem":...}}.
     * Errors before the first line still answer with a normal problem response.
     */
    private void streamPdfPreview(Context ctx, String fileId, List<dev.folio.core.model.ImportModels.UploadedFile> uploads,
                                  ImportOptions options, String source)
            throws java.io.IOException {
        java.io.OutputStream out = ctx.res().getOutputStream();
        boolean[] started = {false};
        Object lock = new Object();
        java.util.function.Consumer<ImportStreamLine> emit = line -> {
            synchronized (lock) {
                try {
                    if (!started[0]) {
                        ctx.res().setStatus(200);
                        ctx.res().setContentType("application/x-ndjson");
                        started[0] = true;
                    }
                    out.write((ctx.jsonMapper().toJsonString(line, Object.class) + "\n")
                        .getBytes(java.nio.charset.StandardCharsets.UTF_8));
                    out.flush();
                } catch (java.io.IOException e) {
                    throw new java.io.UncheckedIOException(e);
                }
            }
        };
        try {
            ImportResponse res = importService.previewPdf(fileId, uploads, options, source,
                p -> emit.accept(new ImportFileLine("file", p)));
            emit.accept(new ImportResultLine("result", res));
        } catch (Exception e) {
            synchronized (lock) {
                if (!started[0]) throw e;
            }
            emit.accept(new ImportErrorLine("error", ProblemDetail.of(ctx.path(), e)));
        }
    }

    private static ImportOptions importOptions(Context ctx) {
        // Not paramOrForm: an empty list means none, a missing one means all.
        String items = ctx.queryParam("items") != null ? ctx.queryParam("items") : ctx.formParam("items");
        return new ImportOptions(paramOrForm(ctx, "portfolioUuid"), paramOrForm(ctx, "accountUuid"),
            jsonList(ctx, "targets", ImportTarget[].class, "{document|bank, portfolioUuid, accountUuids}"),
            jsonList(ctx, "securities", ImportSecurity[].class, "{key, securityUuid}"), parseImportBool(ctx, "skipDuplicates", true),
            items == null ? null : Stream.of(items.split(",")).map(String::trim).filter(id -> !id.isEmpty()).toList(),
            parseImportBool(ctx, "convertToDelivery", false), parseImportBool(ctx, "removeDividends", false),
            parseImportBool(ctx, "importNotes", true));
    }

    private static <T> List<T> jsonList(Context ctx, String name, Class<T[]> type, String element) {
        T[] list = json(ctx, name, type, "a JSON array of " + element);
        try {
            return list == null ? List.of() : List.of(list);
        } catch (NullPointerException e) {
            throw new InvalidQueryException("Invalid '" + name + "': expected a JSON array of " + element + ".");
        }
    }

    private static <T> T json(Context ctx, String name, Class<T> type, String expected) {
        String json = paramOrForm(ctx, name);
        if (json == null) return null;
        try {
            return LENIENT.readValue(json, type);
        } catch (JsonProcessingException e) {
            throw new InvalidQueryException("Invalid '" + name + "': expected " + expected + ".");
        }
    }

    private static boolean parseImportDryRun(Context ctx) {
        String q = ctx.queryParam("dryRun");
        String f = ctx.formParam("dryRun");
        if (q == null && f == null) return true; // default dryRun=true
        return "true".equalsIgnoreCase(q) || "true".equalsIgnoreCase(f);
    }

    private static boolean parseImportBool(Context ctx, String name, boolean fallback) {
        String raw = paramOrForm(ctx, name);
        if (raw == null) return fallback;
        if ("true".equalsIgnoreCase(raw)) return true;
        if ("false".equalsIgnoreCase(raw)) return false;
        throw new InvalidQueryException("Invalid boolean for '" + name + "': " + raw);
    }

    private static final ObjectMapper LENIENT = JsonInputs.applyTo(new ObjectMapper()
        .registerModule(new com.fasterxml.jackson.datatype.jsr310.JavaTimeModule())
        .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES));

    /** Reads a resource-style body into an operation input; 'source'/'dryRun' are envelope fields. */
    private static <T> T bodyAs(JsonNode body, Class<T> type) {
        try {
            return LENIENT.treeToValue(body, type);
        } catch (JsonProcessingException e) {
            throw new ValidationException(JsonInputErrors.describe(e));
        }
    }

    private static String sourceOf(JsonNode body) {
        JsonNode s = body.get("source");
        return s != null && s.isTextual() ? s.asText() : null;
    }

    /**
     * Jackson and body-size errors propagate to the central mapping in {@link ProblemDetail#of}. An empty body or a
     * literal {@code null} is rejected first: Javalin answers {@code null} with a NullPointerException (a 500).
     */
    static <T> T parseBody(Context ctx, Class<T> clazz) {
        String raw = ctx.body().strip();
        if (raw.isEmpty() || raw.equals("null")) {
            throw new InvalidQueryException("Request body must be a JSON object.");
        }
        return ctx.bodyAsClass(clazz);
    }

    private static Boolean parseOptionalBoolean(Context ctx, String param) {
        String raw = ctx.queryParam(param);
        if (raw == null || raw.isBlank()) return null;
        if ("true".equalsIgnoreCase(raw.trim())) return Boolean.TRUE;
        if ("false".equalsIgnoreCase(raw.trim())) return Boolean.FALSE;
        throw new InvalidQueryException("Invalid boolean for '" + param + "': " + raw);
    }

    private static Long parseOptionalLong(Context ctx, String param) {
        String raw = ctx.queryParam(param);
        if (raw == null || raw.isBlank()) return null;
        try {
            long val = Long.parseLong(raw.trim());
            if (val < 1) {
                throw new InvalidQueryException("Parameter '" + param + "' must be >= 1");
            }
            return val;
        } catch (NumberFormatException e) {
            throw new InvalidQueryException("Invalid integer for '" + param + "': " + raw);
        }
    }
}
