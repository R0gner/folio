package dev.folio.api;

import dev.folio.core.model.ChangeModels.ChangesetRequest;
import dev.folio.core.model.ChangeModels.OperationsResponse;
import dev.folio.core.model.ImportModels.ImportResponse;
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
import io.javalin.Javalin;
import io.javalin.http.Context;
import java.util.ArrayList;
import java.util.List;

/**
 * Registers all v0.2.0 write, security search, reconciliation, backup, audit, and accounting-rules routes.
 */
public class WriteRoutes {

    public record BackupsListResponse(String fileId, List<WriteService.BackupItem> backups) {}

    public record CreateFileRequest(String name, String baseCurrency, String format, String source) {}

    private final WriteService writeService;
    private final ImportService importService;

    public WriteRoutes(WriteService writeService) {
        this(writeService, null);
    }

    public WriteRoutes(WriteService writeService, ImportService importService) {
        this.writeService = writeService;
        this.importService = importService;
    }

    public void register(Javalin app) {
        app.get("/api/v1/operations", ctx ->
            ctx.json(new OperationsResponse(writeService.executor().describe())));

        app.post("/api/v1/files", ctx -> {
            CreateFileRequest req = parseBody(ctx, CreateFileRequest.class);
            if (req == null) throw new InvalidQueryException("Request body is required.");
            ctx.status(201).json(writeService.createFile(req.name(), req.baseCurrency(), req.format(),
                req.source() != null ? req.source() : "api"));
        });

        app.post("/api/v1/files/import", ctx -> {
            List<dev.folio.core.model.ImportModels.UploadedFile> uploads = extractUploads(ctx);
            if (uploads.size() != 1) throw new InvalidQueryException("Send exactly one multipart file field 'file'.");
            var upload = uploads.get(0);
            ctx.status(201).json(writeService.importFile(upload.filename(), upload.bytes(), paramOrForm(ctx, "source")));
        });

        app.get("/api/v1/files/{id}/download", ctx -> {
            WriteService.Download d = writeService.download(ctx.pathParam("id"));
            String ascii = d.fileName().replaceAll("[^A-Za-z0-9._-]", "_");
            ctx.header("Content-Disposition", "attachment; filename=\"" + ascii + "\"; filename*=UTF-8''"
                + java.net.URLEncoder.encode(d.fileName(), java.nio.charset.StandardCharsets.UTF_8).replace("+", "%20"));
            ctx.header("Cache-Control", "no-store");
            ctx.contentType(d.fileName().toLowerCase(java.util.Locale.ROOT).endsWith(".xml")
                ? "application/xml" : "application/octet-stream");
            ctx.result(d.bytes());
        });

        app.post("/api/v1/files/{id}/changes", ctx -> {
            String id = ctx.pathParam("id");
            Boolean queryDryRun = parseOptionalBoolean(ctx, "dryRun");
            ChangesetRequest req = parseBody(ctx, ChangesetRequest.class);
            ctx.json(writeService.executor().applyChangeset(id, req, queryDryRun, "api"));
        });

        app.post("/api/v1/files/{id}/transactions", ctx -> {
            String id = ctx.pathParam("id");
            Boolean queryDryRun = parseOptionalBoolean(ctx, "dryRun");
            BatchTransactionRequest req = parseBody(ctx, BatchTransactionRequest.class);
            BatchTransactionResponse res = writeService.createTransactions(id, req, queryDryRun);
            ctx.status(res.dryRun() ? 200 : 201).json(res);
        });

        app.delete("/api/v1/files/{id}/transactions/{uuid}", ctx -> {
            String id = ctx.pathParam("id");
            String uuid = ctx.pathParam("uuid");
            String source = ctx.queryParam("source");
            ctx.json(writeService.deleteTransaction(id, uuid, source));
        });

        app.get("/api/v1/search/securities", ctx -> {
            String q = ctx.queryParam("q");
            ctx.json(writeService.searchSecurities(q));
        });

        app.post("/api/v1/files/{id}/instruments", ctx -> {
            String id = ctx.pathParam("id");
            JsonNode body = parseBody(ctx, JsonNode.class);
            ctx.status(201).json(writeService.createInstrument(id,
                bodyAs(body, InstrumentOps.CreateInput.class), sourceOf(body)));
        });

        app.patch("/api/v1/files/{id}/instruments/{uuid}", ctx -> {
            String id = ctx.pathParam("id");
            String uuid = ctx.pathParam("uuid");
            ObjectNode body = parseBody(ctx, ObjectNode.class);
            body.put("uuid", uuid);
            ctx.json(writeService.patchInstrument(id, bodyAs(body, InstrumentOps.UpdateInput.class), sourceOf(body)));
        });

        app.patch("/api/v1/files/{id}/accounts/{uuid}", ctx -> {
            String id = ctx.pathParam("id");
            String uuid = ctx.pathParam("uuid");
            PatchAccountRequest req = parseBody(ctx, PatchAccountRequest.class);
            ctx.json(writeService.patchAccount(id, uuid, req));
        });

        app.post("/api/v1/files/{id}/instruments/test-feed", ctx -> {
            String id = ctx.pathParam("id");
            ctx.json(writeService.testQuoteFeed(id, bodyAs(parseBody(ctx, JsonNode.class), InstrumentOps.FeedTestInput.class)));
        });

        app.put("/api/v1/files/{id}/instruments/{uuid}/taxonomies", ctx -> {
            String id = ctx.pathParam("id");
            String uuid = ctx.pathParam("uuid");
            Boolean queryDryRun = parseOptionalBoolean(ctx, "dryRun");
            AssignTaxonomiesRequest req = parseBody(ctx, AssignTaxonomiesRequest.class);
            ctx.json(writeService.assignTaxonomies(id, uuid, req, queryDryRun));
        });

        app.post("/api/v1/files/{id}/reconcile", ctx -> {
            String id = ctx.pathParam("id");
            ReconcileRequest req = parseBody(ctx, ReconcileRequest.class);
            ctx.json(writeService.reconcile(id, req));
        });

        app.get("/api/v1/files/{id}/backups", ctx -> {
            String id = ctx.pathParam("id");
            ctx.json(new BackupsListResponse(id, writeService.listBackups(id)));
        });

        app.post("/api/v1/files/{id}/backups/{backupId}/restore", ctx -> {
            String id = ctx.pathParam("id");
            String backupId = ctx.pathParam("backupId");
            String source = ctx.queryParam("source");
            ctx.json(writeService.restoreBackup(id, backupId, source));
        });

        app.get("/api/v1/files/{id}/audit", ctx -> {
            String id = ctx.pathParam("id");
            int limit = QueryParams.optionalInt("limit", ctx.queryParam("limit"), 50, 1, QueryParams.MAX_AUDIT_LIMIT);
            int offset = QueryParams.optionalInt("offset", ctx.queryParam("offset"), 0, 0, Integer.MAX_VALUE);
            ctx.json(writeService.listAudit(id, limit, offset));
        });

        app.get("/api/v1/files/{id}/accounting-rules", ctx -> {
            String id = ctx.pathParam("id");
            String lang = ctx.queryParam("lang");
            ctx.json(writeService.getAccountingRules(id, lang));
        });

        app.put("/api/v1/files/{id}/accounting-rules", ctx -> {
            String id = ctx.pathParam("id");
            var req = parseBody(ctx, dev.folio.service.AccountingRulesService.SaveAccountingRulesRequest.class);
            String source = ctx.queryParam("source");
            ctx.json(writeService.saveAccountingRules(id, req.content(), req.scope(), source));
        });

        if (importService != null) {
            app.post("/api/v1/files/{id}/import/pdf", ctx -> {
                String id = ctx.pathParam("id");
                List<dev.folio.core.model.ImportModels.UploadedFile> uploads = extractUploads(ctx);
                boolean dryRun = parseImportDryRun(ctx);
                boolean skipDuplicates = parseImportBool(ctx, "skipDuplicates", true);
                String portfolioUuid = paramOrForm(ctx, "portfolioUuid");
                String accountUuid = paramOrForm(ctx, "accountUuid");
                String source = paramOrForm(ctx, "source");
                if (dryRun && parseImportBool(ctx, "stream", false)) {
                    streamPdfPreview(ctx, id, uploads, portfolioUuid, accountUuid, skipDuplicates, source);
                    return;
                }
                ImportResponse res = importService.importPdf(
                    id, uploads, portfolioUuid, accountUuid, dryRun, skipDuplicates, source);
                ctx.status(res.dryRun() ? 200 : 201).json(res);
            });

            app.post("/api/v1/files/{id}/import/csv", ctx -> {
                String id = ctx.pathParam("id");
                List<dev.folio.core.model.ImportModels.UploadedFile> uploads = extractUploads(ctx);
                if (uploads.isEmpty()) {
                    throw new InvalidQueryException("Missing multipart file field ('file' or 'files').");
                }
                boolean dryRun = parseImportDryRun(ctx);
                boolean skipDuplicates = parseImportBool(ctx, "skipDuplicates", true);
                String preset = paramOrForm(ctx, "preset");
                String portfolioUuid = paramOrForm(ctx, "portfolioUuid");
                String accountUuid = paramOrForm(ctx, "accountUuid");
                String source = paramOrForm(ctx, "source");
                ImportResponse res = importService.importCsv(
                    id, uploads.get(0), preset, portfolioUuid, accountUuid, dryRun, skipDuplicates, source);
                ctx.status(res.dryRun() ? 200 : 201).json(res);
            });
        }
    }

    private static List<dev.folio.core.model.ImportModels.UploadedFile> extractUploads(Context ctx) throws Exception {
        List<io.javalin.http.UploadedFile> raw = new ArrayList<>();
        raw.addAll(ctx.uploadedFiles("files"));
        raw.addAll(ctx.uploadedFiles("file"));
        if (raw.isEmpty()) {
            raw.addAll(ctx.uploadedFiles());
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
                                  String portfolioUuid, String accountUuid, boolean skipDuplicates, String source)
            throws java.io.IOException {
        java.io.OutputStream out = ctx.res().getOutputStream();
        boolean[] started = {false};
        Object lock = new Object();
        java.util.function.Consumer<Object> emit = line -> {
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
            ImportResponse res = importService.previewPdf(fileId, uploads, portfolioUuid, accountUuid,
                skipDuplicates, source, p -> emit.accept(java.util.Map.of("type", "file", "progress", p)));
            emit.accept(java.util.Map.of("type", "result", "response", res));
        } catch (Exception e) {
            synchronized (lock) {
                if (!started[0]) throw e;
            }
            emit.accept(java.util.Map.of("type", "error", "problem", ProblemDetail.of(ctx.path(), e)));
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

    /** Jackson and body-size errors propagate to the central mapping in {@link ProblemDetail#of}. */
    private static <T> T parseBody(Context ctx, Class<T> clazz) {
        T body = ctx.bodyAsClass(clazz);
        if (body == null) {
            throw new InvalidQueryException("Request body must not be empty.");
        }
        return body;
    }

    private static Boolean parseOptionalBoolean(Context ctx, String param) {
        String raw = ctx.queryParam(param);
        if (raw == null || raw.isBlank()) return null;
        if ("true".equalsIgnoreCase(raw.trim())) return Boolean.TRUE;
        if ("false".equalsIgnoreCase(raw.trim())) return Boolean.FALSE;
        throw new InvalidQueryException("Invalid boolean for '" + param + "': " + raw);
    }
}
