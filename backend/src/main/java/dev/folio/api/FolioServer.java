package dev.folio.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import dev.folio.api.mcp.McpRoutes;
import dev.folio.core.CodedException;
import dev.folio.service.AccountingRulesService;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.ImportService;
import dev.folio.service.NoticeService;
import dev.folio.service.QuoteSourceService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import dev.folio.service.ServiceExceptions.DuplicateConflictException;
import dev.folio.service.ServiceExceptions.ForbiddenOriginException;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import dev.folio.service.ServiceExceptions.OptimisticLockConflictException;
import dev.folio.service.ServiceExceptions.PortfolioNotFoundException;
import dev.folio.service.ServiceExceptions.ReadOnlyException;
import dev.folio.service.ServiceExceptions.ServiceUnavailableException;
import dev.folio.service.ServiceExceptions.ValidationException;
import dev.folio.service.WriteService;
import io.javalin.Javalin;
import io.javalin.http.Context;
import io.javalin.http.staticfiles.Location;
import io.javalin.json.JavalinJackson;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Configures and runs the Javalin 6 HTTP server (Virtual Threads, Jackson, CORS, SPA static files, RFC 9457 errors).
 */
public class FolioServer implements AutoCloseable {

    private static final Logger log = LoggerFactory.getLogger(FolioServer.class);

    private final Javalin app;

    public FolioServer(FolioConfig config, PortfolioRegistry registry,
                       CalculationService calculations, QuoteUpdateService quoteUpdates) {
        this(config, registry, calculations, quoteUpdates, null, null, null);
    }

    public FolioServer(FolioConfig config, PortfolioRegistry registry,
                       CalculationService calculations, QuoteUpdateService quoteUpdates,
                       WriteService writeService) {
        this(config, registry, calculations, quoteUpdates, writeService, null, null);
    }

    public FolioServer(FolioConfig config, PortfolioRegistry registry,
                       CalculationService calculations, QuoteUpdateService quoteUpdates,
                       WriteService writeService, ImportService importService,
                       AccountingRulesService accountingRules) {
        this(config, registry, calculations, quoteUpdates, writeService, importService, accountingRules, null, null);
    }

    public FolioServer(FolioConfig config, PortfolioRegistry registry,
                       CalculationService calculations, QuoteUpdateService quoteUpdates,
                       WriteService writeService, ImportService importService,
                       AccountingRulesService accountingRules, QuoteSourceService quoteSources,
                       NoticeService notices) {
        ObjectMapper mapper = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

        Path staticDir = config.staticDir();

        this.app = Javalin.create(javalinConfig -> {
            javalinConfig.useVirtualThreads = true;
            javalinConfig.showJavalinBanner = false;
            javalinConfig.jsonMapper(new JavalinJackson(mapper, false));

            // Fix #9: Explicit CORS allowlist via FOLIO_CORS_ORIGINS (never blindly reflect any origin with credentials)
            Set<String> allowedOrigins = config.corsOrigins() != null ? config.corsOrigins() : Set.of();
            if (!allowedOrigins.isEmpty()) {
                String[] originsArr = allowedOrigins.toArray(String[]::new);
                javalinConfig.bundledPlugins.enableCors(cors ->
                    cors.addRule(rule -> {
                        if (originsArr.length == 1) {
                            rule.allowHost(originsArr[0]);
                        } else {
                            rule.allowHost(originsArr[0], java.util.Arrays.copyOfRange(originsArr, 1, originsArr.length));
                        }
                        rule.allowCredentials = true;
                    }));
            }

            if (staticDir != null && Files.isDirectory(staticDir)) {
                Path assetsDir = staticDir.resolve("assets");
                if (Files.isDirectory(assetsDir)) {
                    javalinConfig.staticFiles.add(sf -> {
                        sf.hostedPath = "/assets";
                        sf.directory = assetsDir.toString();
                        sf.location = Location.EXTERNAL;
                        sf.headers = java.util.Map.of("Cache-Control", "public, max-age=31536000, immutable");
                    });
                }
                javalinConfig.staticFiles.add(sf -> {
                    sf.hostedPath = "/";
                    sf.directory = staticDir.toString();
                    sf.location = Location.EXTERNAL;
                    sf.headers = java.util.Map.of("Cache-Control", "no-cache, no-store, must-revalidate");
                });
                Path indexHtml = staticDir.resolve("index.html");
                if (Files.exists(indexHtml)) {
                    javalinConfig.spaRoot.addFile("/", indexHtml.toString(), Location.EXTERNAL);
                }
                log.info("Serving static SPA assets from {}", staticDir);
            }
        });

        // Ensure SPA fallback HTML responses (e.g. /holdings, /activity) never get cached by mobile browsers/PWAs
        app.after(ctx -> {
            String path = ctx.path();
            if (path.startsWith("/api/") || "/mcp".equals(path)) {
                return;
            }
            if (path.startsWith("/assets/")) {
                ctx.header("Cache-Control", "public, max-age=31536000, immutable");
            } else if ("/".equals(path) || "/index.html".equals(path) || "/sw.js".equals(path)
                    || "/manifest.webmanifest".equals(path) || !path.contains(".")) {
                ctx.header("Cache-Control", "no-cache, no-store, must-revalidate");
            }
        });

        // The PWA service worker answers POST /share-target itself. This only runs when it is not
        // installed yet (first visit, cleared site data): land on the app with an error hint
        // instead of a bare 404/405, since the shared files cannot be recovered here.
        app.post("/share-target", ctx -> ctx.redirect("./?shared=error", io.javalin.http.HttpStatus.SEE_OTHER));

        // Fix #9: Reject cross-origin mutating requests from untrusted browser origins (CSRF defense for AUTH_MODE=none)
        Set<String> allowedOrigins = config.corsOrigins() != null ? config.corsOrigins() : Set.of();
        app.before("/api/*", ctx -> enforceSameOrAllowedOrigin(ctx, allowedOrigins));
        app.before("/mcp", ctx -> enforceSameOrAllowedOrigin(ctx, allowedOrigins));

        // Auth middleware & routes
        new AuthMiddleware(config).register(app);
        new PortfolioRoutes(config, registry, calculations, quoteUpdates).register(app);
        if (quoteSources != null && notices != null) {
            new QuoteSourceRoutes(quoteSources, notices).register(app);
        }
        if (writeService != null) {
            new WriteRoutes(writeService, importService).register(app);
            if (accountingRules != null) {
                new McpRoutes(mapper, config, registry, calculations, writeService, quoteUpdates, accountingRules)
                    .withNotices(notices)
                    .register(app);
            }
        }

        // RFC 9457 error handling
        app.exception(ForbiddenOriginException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 403, "forbidden-origin", "Forbidden origin", e));

        app.exception(ReadOnlyException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 403, "read-only", "Read-only mode enabled", e));

        app.exception(ServiceUnavailableException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 503, "service-unavailable", "Portfolio temporarily unavailable", e));

        app.exception(PortfolioNotFoundException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 404, "not-found", "Resource not found", e));

        app.exception(InvalidQueryException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 400, "bad-request", "Invalid request", e));

        app.exception(ValidationException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 422, "unprocessable-entity", "Validation failed", e));

        app.exception(IllegalArgumentException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 400, "bad-request", "Invalid request", e.getMessage()));

        app.exception(DuplicateConflictException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 409, "conflict", "Duplicate resource", e));

        app.exception(OptimisticLockConflictException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 409, "conflict", "File modified externally", e));

        app.exception(Exception.class, (e, ctx) -> {
            log.error("Unhandled error on {} {}", ctx.method(), ctx.path(), e);
            dev.folio.core.ErrorReporter.report(ctx.method() + " " + ctx.matchedPath(), e);
            if (CodedException.codeOf(e) != null) {
                ProblemDetail.write(ctx, 500, "internal-error", "Internal server error", e);
            } else {
                ProblemDetail.write(ctx, 500, "internal-error", "Internal server error",
                    e.getMessage() != null ? e.getMessage() : "Unexpected error");
            }
        });

        app.error(404, ctx -> {
            // Keep problem bodies already written by exception handlers (e.g. unknown uuid).
            if (ctx.path().startsWith("/api/") && !String.valueOf(ctx.res().getContentType()).startsWith(ProblemDetail.CONTENT_TYPE)) {
                ProblemDetail.write(ctx, 404, "not-found", "Endpoint not found",
                    "No API route matches " + ctx.path());
            }
        });
    }

    private static void enforceSameOrAllowedOrigin(Context ctx, Set<String> allowedOrigins) {
        String method = ctx.method().name();
        if ("GET".equals(method) || "HEAD".equals(method) || "OPTIONS".equals(method)) {
            return;
        }
        String origin = ctx.header("Origin");
        if (origin == null || origin.isBlank()) {
            return;
        }
        if (allowedOrigins.contains(origin)) {
            return;
        }
        String host = ctx.header("Host");
        if (host != null && !host.isBlank()) {
            try {
                URI uri = URI.create(origin);
                String originHost = uri.getHost() + (uri.getPort() > 0 ? ":" + uri.getPort() : "");
                if (host.equalsIgnoreCase(originHost)) {
                    return;
                }
            } catch (Exception ignored) {
                // Fall through to reject malformed origin
            }
        }
        throw new ForbiddenOriginException(
            "Cross-origin mutating request from '" + origin + "' is not allowed. Configure FOLIO_CORS_ORIGINS to permit it.");
    }

    public int start(int port) {
        app.start(port);
        return app.port();
    }

    public int port() {
        return app.port();
    }

    public Javalin javalin() {
        return app;
    }

    @Override
    public void close() {
        app.stop();
    }
}
