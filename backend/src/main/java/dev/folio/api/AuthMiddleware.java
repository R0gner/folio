package dev.folio.api;

import dev.folio.service.FolioConfig;
import dev.folio.api.openapi.ApiRouter;
import dev.folio.core.ops.Doc;
import io.javalin.http.HandlerType;
import io.javalin.http.Context;
import io.javalin.http.Cookie;
import io.javalin.http.SameSite;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Handles AUTH_MODE=none|password and optional Bearer API tokens.
 */
public class AuthMiddleware {

    private static final Logger log = LoggerFactory.getLogger(AuthMiddleware.class);

    private static final String SESSION_COOKIE = "folio_session";
    private static final long SESSION_TTL_SECONDS = 7L * 24 * 3600;
    private static final Set<String> PUBLIC_API_PATHS = Set.of(
        "/api/v1/health",
        "/api/v1/auth/status",
        "/api/v1/auth/login",
        "/api/v1/auth/logout"
    );

    /** @param authMode effective mode: {@code token} = only Bearer API tokens (FOLIO_API_TOKENS without AUTH_MODE=password) */
    public record AuthStatusResponse(@Doc(allowed = {"none", "password", "token"}) String authMode, boolean authenticated) {}
    public record LoginRequest(String password) {}
    public record AuthActionResponse(boolean authenticated) {}

    private final String authMode;
    private final String password;
    private final Set<String> apiTokens;
    private final SecureRandom secureRandom = new SecureRandom();
    private final ConcurrentHashMap<String, Instant> sessions = new ConcurrentHashMap<>();

    public AuthMiddleware(FolioConfig config) {
        this.authMode = config.authMode() != null ? config.authMode() : "none";
        this.password = config.password();
        this.apiTokens = config.apiTokens() != null ? config.apiTokens() : Set.of();
        if ("password".equalsIgnoreCase(authMode) && (password == null || password.isBlank())) {
            log.warn("AUTH_MODE=password but FOLIO_PASSWORD is not set: nobody can sign in.");
        }
        if (tokensOnly()) {
            log.warn("FOLIO_API_TOKENS is set without AUTH_MODE=password: only API/MCP clients with a Bearer token "
                + "can use this instance; the web UI cannot sign in.");
        }
    }

    public void register(ApiRouter api) {
        api.javalin().before("/api/*", this::enforceAuth);
        api.javalin().before("/mcp", this::enforceAuth);

        api.get("/api/v1/auth/status", AuthStatusResponse.class, ctx ->
            new AuthStatusResponse(tokensOnly() ? "token" : authMode, isAuthenticated(ctx))).publicRoute();

        api.raw(HandlerType.POST, "/api/v1/auth/login", AuthActionResponse.class, this::handleLogin)
            .optionalBody(LoginRequest.class).publicRoute();
        api.raw(HandlerType.POST, "/api/v1/auth/logout", AuthActionResponse.class, this::handleLogout).publicRoute();
    }

    private void enforceAuth(Context ctx) {
        if ("OPTIONS".equalsIgnoreCase(ctx.method().name())) {
            return;
        }
        if (PUBLIC_API_PATHS.contains(ctx.path())) {
            return;
        }
        if (isAuthenticated(ctx)) {
            return;
        }
        ProblemDetail.write(ctx, 401, "unauthorized", "Unauthorized",
            "Authentication required. Provide a valid session cookie or Bearer token.");
        ctx.skipRemainingHandlers();
    }

    public boolean isAuthenticated(Context ctx) {
        boolean requiresAuth = "password".equalsIgnoreCase(authMode) || !apiTokens.isEmpty();
        if (!requiresAuth) {
            return true;
        }
        String authHeader = ctx.header("Authorization");
        // RFC 7235: the auth scheme is case-insensitive ("bearer", "BEARER")
        if (authHeader != null && authHeader.regionMatches(true, 0, "Bearer ", 0, "Bearer ".length())) {
            String token = authHeader.substring("Bearer ".length()).trim();
            for (String validToken : apiTokens) {
                if (constantTimeEquals(token, validToken)) {
                    return true;
                }
            }
        }
        String sessionToken = ctx.cookie(SESSION_COOKIE);
        if (sessionToken != null) {
            Instant expiry = sessions.get(sessionToken);
            if (expiry != null) {
                if (expiry.isAfter(Instant.now())) {
                    return true;
                }
                sessions.remove(sessionToken);
            }
        }
        return false;
    }

    /** API tokens without password mode: nothing a browser can sign in with (#147). */
    private boolean tokensOnly() {
        return !"password".equalsIgnoreCase(authMode) && !apiTokens.isEmpty();
    }

    private void handleLogin(Context ctx) {
        if (tokensOnly()) {
            ProblemDetail.write(ctx, 401, "unauthorized", "Token required",
                "This instance accepts only Bearer API tokens (FOLIO_API_TOKENS); set AUTH_MODE=password for browser sign-in.");
            return;
        }
        if (!"password".equalsIgnoreCase(authMode)) {
            ctx.json(new AuthActionResponse(true));
            return;
        }
        if (password == null || password.isBlank()) {
            ProblemDetail.write(ctx, 500, "internal-error", "Auth misconfigured",
                "AUTH_MODE=password is enabled but FOLIO_PASSWORD is not set.");
            return;
        }
        LoginRequest req;
        try {
            req = ctx.bodyAsClass(LoginRequest.class);
        } catch (Exception e) {
            ProblemDetail.write(ctx, 400, "bad-request", "Invalid request body", "Expected JSON with 'password'.");
            return;
        }
        if (req == null || req.password() == null || !constantTimeEquals(req.password(), password)) {
            ProblemDetail.write(ctx, 401, "unauthorized", "Invalid credentials", "The provided password is incorrect.");
            return;
        }

        String token = generateSessionToken();
        sessions.put(token, Instant.now().plusSeconds(SESSION_TTL_SECONDS));

        Cookie cookie = new Cookie(SESSION_COOKIE, token);
        cookie.setHttpOnly(true);
        cookie.setPath("/");
        cookie.setMaxAge((int) SESSION_TTL_SECONDS);
        cookie.setSameSite(SameSite.LAX);
        ctx.cookie(cookie);
        ctx.json(new AuthActionResponse(true));
    }

    private void handleLogout(Context ctx) {
        String sessionToken = ctx.cookie(SESSION_COOKIE);
        if (sessionToken != null) {
            sessions.remove(sessionToken);
        }
        Cookie clear = new Cookie(SESSION_COOKIE, "");
        clear.setHttpOnly(true);
        clear.setPath("/");
        clear.setMaxAge(0);
        clear.setSameSite(SameSite.LAX);
        ctx.cookie(clear);
        ctx.json(new AuthActionResponse(false));
    }

    private String generateSessionToken() {
        byte[] bytes = new byte[32];
        secureRandom.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null) return false;
        return MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }
}
