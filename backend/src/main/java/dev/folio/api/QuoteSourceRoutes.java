package dev.folio.api;

import dev.folio.core.ErrorCode;
import dev.folio.service.NoticeService;
import dev.folio.service.QuoteSourceService;
import dev.folio.service.ServiceExceptions.ValidationException;
import io.javalin.Javalin;
import io.javalin.http.UploadedFile;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Map;

/** Quote source credentials (API keys, PP account) and the notices derived from them. */
public class QuoteSourceRoutes {

    record KeysRequest(Map<String, String> keys) {}

    record LoginCompleteRequest(String redirectUrl) {}

    private static final int MAX_PREFS_BYTES = 1024 * 1024;

    private final QuoteSourceService quoteSources;
    private final NoticeService notices;

    public QuoteSourceRoutes(QuoteSourceService quoteSources, NoticeService notices) {
        this.quoteSources = quoteSources;
        this.notices = notices;
    }

    public void register(Javalin app) {
        app.get("/api/v1/notices", ctx -> ctx.json(notices.list()));
        app.post("/api/v1/notices/errors/{id}/resolve", ctx -> ctx.json(notices.resolveError(ctx.pathParam("id"))));
        app.post("/api/v1/notices/errors/resolve", ctx -> ctx.json(notices.resolveError(null)));

        app.get("/api/v1/quote-sources", ctx -> ctx.json(quoteSources.status()));

        // The fixed /pp/... routes must come before /{id}/...: Javalin matches in registration order,
        // so /{id}/check would otherwise take /pp/check as an API key source named "pp".
        app.post("/api/v1/quote-sources/pp/login", ctx -> ctx.json(quoteSources.startPpLogin()));

        app.post("/api/v1/quote-sources/pp/login/complete", ctx -> {
            LoginCompleteRequest body = ctx.bodyAsClass(LoginCompleteRequest.class);
            ctx.json(quoteSources.completePpLogin(body == null ? null : body.redirectUrl()));
        });

        app.post("/api/v1/quote-sources/pp/logout", ctx -> ctx.json(quoteSources.logoutPp()));

        app.post("/api/v1/quote-sources/pp/check", ctx -> ctx.json(quoteSources.checkPpLogin()));

        app.put("/api/v1/quote-sources/{id}/keys", ctx -> {
            KeysRequest body = ctx.bodyAsClass(KeysRequest.class);
            ctx.json(quoteSources.setKeys(ctx.pathParam("id"), body == null ? null : body.keys()));
        });

        app.post("/api/v1/quote-sources/{id}/check", ctx -> ctx.json(quoteSources.checkKey(ctx.pathParam("id"))));

        app.delete("/api/v1/quote-sources/{id}/keys", ctx -> ctx.json(quoteSources.clearKeys(ctx.pathParam("id"))));

        app.post("/api/v1/quote-sources/import-prefs", ctx -> {
            List<UploadedFile> files = ctx.uploadedFiles();
            byte[] content;
            if (!files.isEmpty()) {
                try (InputStream in = files.get(0).content()) {
                    content = readLimited(in);
                }
            } else {
                content = ctx.bodyAsBytes();
                if (content.length > MAX_PREFS_BYTES) throw tooLarge();
            }
            ctx.json(quoteSources.importPrefs(content));
        });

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
