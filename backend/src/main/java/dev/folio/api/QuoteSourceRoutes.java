package dev.folio.api;

import dev.folio.core.ErrorCode;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.model.Nullable;
import dev.folio.core.ops.Doc;
import dev.folio.service.NoticeService;
import dev.folio.service.QuoteSourceService;
import dev.folio.service.ServiceExceptions.ReadOnlyException;
import dev.folio.service.ServiceExceptions.ValidationException;
import dev.folio.api.openapi.ApiParam;
import dev.folio.api.openapi.ApiRouter;
import dev.folio.service.NoticeService.NoticeList;
import dev.folio.service.QuoteSourceService.ImportResult;
import dev.folio.service.QuoteSourceService.LoginStart;
import dev.folio.service.QuoteSourceService.QuoteSourcesStatus;
import io.javalin.http.UploadedFile;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Map;

/** Quote source credentials (API keys, PP account) and the notices derived from them. */
public class QuoteSourceRoutes {

    public record KeysRequest(
        Map<String, String> keys,
        @Doc("Optional: the source's `version` the change is based on (from GET /quote-sources); a newer one "
            + "answers 409 keys-changed. Omitted = last write wins.")
        @Nullable String expectedVersion) {}

    public record LoginCompleteRequest(String redirectUrl) {}

    private static final int MAX_PREFS_BYTES = 1024 * 1024;

    private final QuoteSourceService quoteSources;
    private final NoticeService notices;
    private final boolean readOnly;

    public QuoteSourceRoutes(QuoteSourceService quoteSources, NoticeService notices, boolean readOnly) {
        this.quoteSources = quoteSources;
        this.notices = notices;
        this.readOnly = readOnly;
    }

    /** FOLIO_READ_ONLY means nothing changes, credentials in state.json included (#344). */
    private void requireWritable() {
        if (readOnly) {
            throw new ReadOnlyException(ErrorCode.READ_ONLY, Map.of(),
                "Folio is running in read-only mode (FOLIO_READ_ONLY=true).");
        }
    }

    public void register(ApiRouter api) {
        api.get("/api/v1/notices", NoticeList.class, ctx -> notices.list());
        api.post("/api/v1/notices/errors/{id}/resolve", NoticeList.class, ctx -> {
            requireWritable();
            return notices.resolveError(ctx.pathParam("id"));
        });
        api.post("/api/v1/notices/errors/resolve", NoticeList.class, ctx -> {
            requireWritable();
            return notices.resolveError(null);
        });

        api.get("/api/v1/quote-sources", QuoteSourcesStatus.class, ctx -> quoteSources.status());
        api.get("/api/v1/quote-feeds", QuoteSourceCatalog.QuoteFeedList.class, ctx -> QuoteSourceCatalog.feeds());

        // The fixed /pp/... routes must come before /{id}/...: Javalin matches in registration order,
        // so /{id}/check would otherwise take /pp/check as an API key source named "pp".
        api.post("/api/v1/quote-sources/pp/login", LoginStart.class, ctx -> {
            requireWritable();
            return quoteSources.startPpLogin();
        });

        api.post("/api/v1/quote-sources/pp/login/complete", QuoteSourcesStatus.class, ctx -> {
            requireWritable();
            LoginCompleteRequest body = ctx.bodyAsClass(LoginCompleteRequest.class);
            return quoteSources.completePpLogin(body == null ? null : body.redirectUrl());
        }).body(LoginCompleteRequest.class);

        api.post("/api/v1/quote-sources/pp/logout", QuoteSourcesStatus.class, ctx -> {
            requireWritable();
            return quoteSources.logoutPp();
        });

        api.post("/api/v1/quote-sources/pp/check", QuoteSourcesStatus.class, ctx -> quoteSources.checkPpLogin());

        api.put("/api/v1/quote-sources/{id}/keys", QuoteSourcesStatus.class, ctx -> {
            requireWritable();
            KeysRequest body = ctx.bodyAsClass(KeysRequest.class);
            return quoteSources.setKeys(ctx.pathParam("id"), body == null ? null : body.keys(),
                body == null ? null : body.expectedVersion());
        }).body(KeysRequest.class);

        api.post("/api/v1/quote-sources/{id}/check", QuoteSourcesStatus.class,
            ctx -> quoteSources.checkKey(ctx.pathParam("id")));

        api.delete("/api/v1/quote-sources/{id}/keys", QuoteSourcesStatus.class, ctx -> {
            requireWritable();
            return quoteSources.clearKeys(ctx.pathParam("id"), ctx.queryParam("expectedVersion"));
        }).query(ApiParam.string("expectedVersion",
            "Optional: the source's version the removal is based on; a newer one answers 409 keys-changed"));

        api.post("/api/v1/quote-sources/import-prefs", ImportResult.class, ctx -> {
            requireWritable();
            List<UploadedFile> files;
            try {
                files = ctx.uploadedFiles();
            } catch (Exception e) {
                Throwable cause = e instanceof java.lang.reflect.UndeclaredThrowableException u ? u.getCause() : e;
                if (cause instanceof IOException || cause instanceof IllegalStateException) {
                    throw new dev.folio.service.ServiceExceptions.InvalidQueryException("Malformed multipart/form-data body.");
                }
                throw e;
            }
            byte[] content;
            if (!files.isEmpty()) {
                try (InputStream in = files.get(0).content()) {
                    content = readLimited(in);
                }
            } else {
                content = ctx.bodyAsBytes();
                if (content.length > MAX_PREFS_BYTES) throw tooLarge();
            }
            return quoteSources.importPrefs(content);
        }).rawBody("application/octet-stream")
          .form(ApiParam.file("file", "Portfolio Performance preferences file (name.abuchen.portfolio.ui.prefs)"));
    }

    private static byte[] readLimited(InputStream in) throws IOException {
        byte[] data = in.readNBytes(MAX_PREFS_BYTES + 1);
        if (data.length > MAX_PREFS_BYTES) throw tooLarge();
        return data;
    }

    private static ValidationException tooLarge() {
        return new ValidationException(ErrorCode.PREFS_TOO_LARGE, Map.of(), "File too large.");
    }
}
