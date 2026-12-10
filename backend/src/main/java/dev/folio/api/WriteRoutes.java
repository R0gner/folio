package dev.folio.api;

import dev.folio.core.model.WriteModels.*;
import dev.folio.service.PersistenceService.BackupInfo;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import dev.folio.service.WriteService;
import io.javalin.Javalin;
import io.javalin.http.Context;
import java.util.List;

/**
 * Registers all v0.2.0 write, security search, reconciliation, backup, audit, and accounting-rules routes.
 */
public class WriteRoutes {

    public record BackupsListResponse(String fileId, List<BackupInfo> backups) {}

    private final WriteService writeService;

    public WriteRoutes(WriteService writeService) {
        this.writeService = writeService;
    }

    public void register(Javalin app) {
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
            CreateInstrumentRequest req = parseBody(ctx, CreateInstrumentRequest.class);
            ctx.status(201).json(writeService.createInstrument(id, req));
        });

        app.patch("/api/v1/files/{id}/instruments/{uuid}", ctx -> {
            String id = ctx.pathParam("id");
            String uuid = ctx.pathParam("uuid");
            PatchInstrumentRequest req = parseBody(ctx, PatchInstrumentRequest.class);
            ctx.json(writeService.patchInstrument(id, uuid, req));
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
            int limit = parseOptionalInt(ctx, "limit", 50, 1, 500);
            ctx.json(writeService.listAudit(id, limit));
        });

        app.get("/api/v1/files/{id}/accounting-rules", ctx -> {
            String id = ctx.pathParam("id");
            ctx.json(writeService.getAccountingRules(id));
        });
    }

    private static <T> T parseBody(Context ctx, Class<T> clazz) {
        try {
            T body = ctx.bodyAsClass(clazz);
            if (body == null) {
                throw new InvalidQueryException("Request body must not be empty.");
            }
            return body;
        } catch (InvalidQueryException e) {
            throw e;
        } catch (Exception e) {
            throw new InvalidQueryException("Invalid JSON request body: " + e.getMessage());
        }
    }

    private static Boolean parseOptionalBoolean(Context ctx, String param) {
        String raw = ctx.queryParam(param);
        if (raw == null || raw.isBlank()) return null;
        if ("true".equalsIgnoreCase(raw.trim())) return Boolean.TRUE;
        if ("false".equalsIgnoreCase(raw.trim())) return Boolean.FALSE;
        throw new InvalidQueryException("Invalid boolean for '" + param + "': " + raw);
    }

    private static int parseOptionalInt(Context ctx, String param, int fallback, int min, int max) {
        String raw = ctx.queryParam(param);
        if (raw == null || raw.isBlank()) return fallback;
        try {
            int val = Integer.parseInt(raw.trim());
            if (val < min || val > max) {
                throw new InvalidQueryException("Query parameter '" + param + "' must be between " + min + " and " + max);
            }
            return val;
        } catch (NumberFormatException e) {
            throw new InvalidQueryException("Invalid integer for '" + param + "': " + raw);
        }
    }
}
