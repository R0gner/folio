package dev.folio.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import dev.folio.api.mcp.McpRoutes;
import dev.folio.api.openapi.ApiRouter;
import dev.folio.api.openapi.OpenApiDocument;
import dev.folio.api.openapi.RouteSpec;
import dev.folio.core.JsonInputs;
import dev.folio.core.CodedException;
import dev.folio.service.AccountingRulesService;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.ImportService;
import dev.folio.service.LiveService;
import dev.folio.service.NoticeService;
import dev.folio.service.QuoteSourceService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import dev.folio.service.ServiceExceptions.ForbiddenOriginException;
import dev.folio.service.WriteService;
import io.javalin.Javalin;
import io.javalin.http.Context;
import io.javalin.http.HttpResponseException;
import io.javalin.http.NotFoundResponse;
import io.javalin.router.exception.HttpResponseExceptionMapper;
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
    private final ApiRouter api;
    private volatile String openApiJson;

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
        this(config, registry, calculations, quoteUpdates, writeService, importService, accountingRules, quoteSources,
            notices, null);
    }

    public FolioServer(FolioConfig config, PortfolioRegistry registry,
                       CalculationService calculations, QuoteUpdateService quoteUpdates,
                       WriteService writeService, ImportService importService,
                       AccountingRulesService accountingRules, QuoteSourceService quoteSources,
                       NoticeService notices, LiveService live) {
        ObjectMapper mapper = JsonInputs.applyTo(new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS));

        Path staticDir = config.staticDir();

        this.app = Javalin.create(javalinConfig -> {
            javalinConfig.useVirtualThreads = true;
            javalinConfig.showJavalinBanner = false;
            javalinConfig.jsonMapper(new JavalinJackson(mapper, false));
            // Requests Jetty rejects before routing (e.g. a malformed %-escape) get a problem body too.
            javalinConfig.jetty.modifyServer(server -> server.setErrorHandler(new BadMessageProblemHandler()));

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
                    sf.mimeTypes.add("application/manifest+json", "webmanifest");
                });
                Path indexHtml = staticDir.resolve("index.html");
                if (Files.exists(indexHtml)) {
                    // Client routes get the app shell; unknown API paths and missing build files stay a 404
                    // (problem+json for /api), so clients never parse HTML they did not ask for.
                    javalinConfig.spaRoot.addHandler("/", ctx -> {
                        if (isServerPath(ctx.path())) throw new NotFoundResponse();
                        ctx.html(Files.readString(indexHtml));
                    });
                }
                log.info("Serving static SPA assets from {}", staticDir);
            }
        });

        this.api = new ApiRouter(app);

        // Ensure SPA fallback HTML responses (e.g. /holdings, /activity) never get cached by mobile browsers/PWAs
        app.after(ctx -> {
            String path = ctx.path();
            if (path.startsWith("/api/") || "/mcp".equals(path)) {
                return;
            }
            if (path.startsWith("/assets/")) {
                if (ctx.status().getCode() < 400) ctx.header("Cache-Control", "public, max-age=31536000, immutable");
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
        if (!allowedOrigins.isEmpty()) {
            // Javalin's CorsPlugin marks a request from a non-allowlisted Origin as 400 and lets it run on,
            // so a normal response went out with status 400. Such an origin only gets no CORS headers (the
            // browser then withholds the response); mutating requests still get 403 below.
            app.before(ctx -> {
                if (ctx.header("Origin") != null && ctx.status() == io.javalin.http.HttpStatus.BAD_REQUEST) {
                    ctx.status(io.javalin.http.HttpStatus.OK);
                }
            });
        }
        app.before("/api/*", ctx -> enforceSameOrAllowedOrigin(ctx, allowedOrigins));
        app.before("/mcp", ctx -> enforceSameOrAllowedOrigin(ctx, allowedOrigins));

        // Auth middleware & routes
        new AuthMiddleware(config).register(api);
        if (quoteUpdates != null && writeService != null) {
            quoteUpdates.setMutations(writeService.executor(), writeService.auditLog());
        }
        new PortfolioRoutes(config, registry, calculations, quoteUpdates).register(api);
        if (quoteSources != null && notices != null) {
            new QuoteSourceRoutes(quoteSources, notices, config.readOnly()).register(api);
        }
        if (live != null) {
            new LiveRoutes(live, config.readOnly()).register(api);
        }
        if (writeService != null) {
            new WriteRoutes(writeService, importService).register(api);
            if (accountingRules != null) {
                new McpRoutes(mapper, config, registry, calculations, writeService, quoteUpdates, accountingRules)
                    .withNotices(notices)
                    .withLive(live)
                    .register(app);
            }
        }

        api.raw(io.javalin.http.HandlerType.GET, "/api/v1/openapi.json", null,
                ctx -> ctx.contentType("application/json").result(openApiJson()))
            .binary("application/json")
            .summary("This OpenAPI document (also committed as docs/openapi.json)");

        // RFC 9457 error handling (status mapping in ProblemDetail.of)
        app.exception(Exception.class, (e, ctx) -> {
            ProblemDetail problem = ProblemDetail.of(ctx.path(), e);
            if (problem.status() == 500) {
                log.error("Unhandled error on {} {}", ctx.method(), ctx.path(), e);
                dev.folio.core.ErrorReporter.report(ctx.method() + " " + ctx.matchedPath(), e);
            }
            ProblemDetail.write(ctx, problem);
        });

        app.exception(HttpResponseException.class, (e, ctx) -> {
            if (isApiPath(ctx.path()) && e.getStatus() >= 400) {
                ProblemDetail.write(ctx, ProblemDetail.of(ctx.path(), e));
            } else {
                HttpResponseExceptionMapper.INSTANCE.handle(e, ctx);
            }
        });

        app.error(404, ctx -> {
            // Keep problem bodies already written by exception handlers (e.g. unknown uuid).
            if (isApiPath(ctx.path()) && !String.valueOf(ctx.res().getContentType()).startsWith(ProblemDetail.CONTENT_TYPE)) {
                ProblemDetail.write(ctx, 404, "not-found", "Endpoint not found",
                    "No API route matches " + ctx.path());
            }
        });
    }

    private static boolean isApiPath(String path) {
        return path.startsWith("/api/") || "/api".equals(path);
    }

    /** Paths the server owns: never answered with the SPA shell. */
    private static boolean isServerPath(String path) {
        return isApiPath(path) || path.startsWith("/assets/") || "/mcp".equals(path);
    }

    /** Jetty's answer to requests it cannot parse, as problem+json instead of its HTML page. */
    private static final class BadMessageProblemHandler extends org.eclipse.jetty.server.handler.ErrorHandler {
        private static final ObjectMapper PROBLEM_JSON = new ObjectMapper();

        @Override
        public java.nio.ByteBuffer badMessageError(int status, String reason, org.eclipse.jetty.http.HttpFields.Mutable fields) {
            fields.put(org.eclipse.jetty.http.HttpHeader.CONTENT_TYPE, ProblemDetail.CONTENT_TYPE);
            String detail = "The request could not be parsed" + (reason == null ? "." : ": " + reason + ".");
            try {
                return java.nio.ByteBuffer.wrap(PROBLEM_JSON.writeValueAsBytes(new ProblemDetail(
                    "https://folio.local/problems/bad-request", "Invalid request", status, detail, null, null, null)));
            } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
                return super.badMessageError(status, reason, fields);
            }
        }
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

    /** The REST routes with their specs, as registered. */
    public java.util.List<RouteSpec> apiRoutes() {
        return api.routes();
    }

    private String openApiJson() {
        String json = openApiJson;
        if (json == null) {
            json = OpenApiDocument.toJson(OpenApiDocument.build(api.routes()));
            openApiJson = json;
        }
        return json;
    }

    @Override
    public void close() {
        app.stop();
    }
}
