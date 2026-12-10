package dev.folio.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import dev.folio.service.ServiceExceptions.InvalidQueryException;
import dev.folio.service.ServiceExceptions.OptimisticLockConflictException;
import dev.folio.service.ServiceExceptions.PortfolioNotFoundException;
import io.javalin.Javalin;
import io.javalin.http.staticfiles.Location;
import io.javalin.json.JavalinJackson;
import java.nio.file.Files;
import java.nio.file.Path;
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
        ObjectMapper mapper = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

        Path staticDir = config.staticDir();

        this.app = Javalin.create(javalinConfig -> {
            javalinConfig.useVirtualThreads = true;
            javalinConfig.showJavalinBanner = false;
            javalinConfig.jsonMapper(new JavalinJackson(mapper, false));

            // Permissive CORS for local Vite dev server (localhost:5173)
            javalinConfig.bundledPlugins.enableCors(cors ->
                cors.addRule(rule -> {
                    rule.reflectClientOrigin = true;
                    rule.allowCredentials = true;
                }));

            if (staticDir != null && Files.isDirectory(staticDir)) {
                javalinConfig.staticFiles.add(sf -> {
                    sf.directory = staticDir.toString();
                    sf.location = Location.EXTERNAL;
                });
                Path indexHtml = staticDir.resolve("index.html");
                if (Files.exists(indexHtml)) {
                    javalinConfig.spaRoot.addFile("/", indexHtml.toString(), Location.EXTERNAL);
                }
                log.info("Serving static SPA assets from {}", staticDir);
            }
        });

        // Auth middleware & routes
        new AuthMiddleware(config).register(app);
        new PortfolioRoutes(config, registry, calculations, quoteUpdates).register(app);

        // RFC 9457 error handling
        app.exception(PortfolioNotFoundException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 404, "not-found", "Resource not found", e.getMessage()));

        app.exception(InvalidQueryException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 400, "bad-request", "Invalid request", e.getMessage()));

        app.exception(IllegalArgumentException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 400, "bad-request", "Invalid request", e.getMessage()));

        app.exception(OptimisticLockConflictException.class, (e, ctx) ->
            ProblemDetail.write(ctx, 409, "conflict", "File modified externally", e.getMessage()));

        app.exception(Exception.class, (e, ctx) -> {
            log.error("Unhandled error on {} {}", ctx.method(), ctx.path(), e);
            ProblemDetail.write(ctx, 500, "internal-error", "Internal server error",
                e.getMessage() != null ? e.getMessage() : "Unexpected error");
        });

        app.error(404, ctx -> {
            if (ctx.path().startsWith("/api/")) {
                ProblemDetail.write(ctx, 404, "not-found", "Endpoint not found",
                    "No API route matches " + ctx.path());
            }
        });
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
