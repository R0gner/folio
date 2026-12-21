package dev.folio.core;

import java.io.IOException;
import java.lang.reflect.Field;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicReference;
import name.abuchen.portfolio.oauth.AccessToken;
import name.abuchen.portfolio.oauth.AuthenticationException;
import name.abuchen.portfolio.oauth.OAuthClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The Portfolio Performance account login, run by PP core's own {@link OAuthClient}.
 *
 * <p>PP's client is built for the desktop: the token file lives in the OSGi workspace and the
 * login redirect lands on a callback server on {@code localhost} of the machine running PP. In a
 * container that machine is not the user's browser, so the browser's redirect fails and the user
 * pastes its address into Folio; Folio replays that request against PP's callback server inside
 * the container. PKCE, state check, token exchange, refresh and storage all stay PP's code. The
 * only adaptation is pointing PP's token file at {@code <dataDir>/quote-sources/}.
 */
public final class PpAccount {

    private static final Logger log = LoggerFactory.getLogger(PpAccount.class);

    public enum CheckResult { OK, EXPIRED, NOT_LOGGED_IN, UNREACHABLE }

    public record Identity(String email, String plan) {}

    private final OAuthClient client = OAuthClient.INSTANCE;
    private final Object tokenStorage;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    /** Points PP's token storage at {@code tokenFile} and loads a refresh token stored there. */
    public PpAccount(Path tokenFile) throws IOException {
        try {
            this.tokenStorage = field(OAuthClient.class, "tokenStorage").get(client);
            Files.createDirectories(tokenFile.getParent());
            field(tokenStorage.getClass(), "tokenFile").set(tokenStorage, tokenFile);
            if (Files.isRegularFile(tokenFile)) {
                List<String> lines = Files.readAllLines(tokenFile, StandardCharsets.UTF_8);
                if (!lines.isEmpty() && !lines.get(0).isBlank()) {
                    String token = new String(Base64.getDecoder().decode(lines.get(0).trim()), StandardCharsets.UTF_8);
                    tokenStorage.getClass().getMethod("setRefreshToken", String.class).invoke(tokenStorage, token);
                }
            } else {
                tokenStorage.getClass().getMethod("clear").invoke(tokenStorage);
            }
        } catch (ReflectiveOperationException | IllegalArgumentException e) {
            throw new IOException("PP core's OAuth client changed; the PP login is unavailable: " + e, e);
        }
    }

    public boolean isLoggedIn() {
        return client.isAuthenticated();
    }

    /** Starts a login and returns the address the user opens in their browser. */
    public String startLogin() throws AuthenticationException {
        cancelOngoing();
        AtomicReference<String> url = new AtomicReference<>();
        client.signIn(url::set);
        return url.get();
    }

    /**
     * Completes the login with the address the browser was redirected to (it ends in
     * {@code /success?code=...&state=...}). Only its query is used; the request always goes to PP's
     * own callback server, never to a host taken from the pasted text.
     */
    public Identity completeLogin(String redirectedTo) throws AuthenticationException {
        String query = extractQuery(redirectedTo);
        if (query == null || !query.contains("code=") || !query.contains("state=")) {
            throw new dev.folio.core.CoreErrors.CoreValidationException(ErrorCode.PP_LOGIN_NO_CODE, java.util.Map.of(),
                "The pasted address contains no login code (…/success?code=…&state=…).");
        }
        String endpoint;
        try {
            Object callbackServer = field(OAuthClient.class, "callbackServer").get(client);
            endpoint = (String) callbackServer.getClass().getMethod("getSuccessEndpoint").invoke(callbackServer);
        } catch (ReflectiveOperationException e) {
            throw new AuthenticationException("No login is in progress. Start the login again.", e);
        }
        CompletableFuture<?> pending = ongoing();
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create(endpoint + "?" + query))
                .timeout(Duration.ofSeconds(10)).GET().build();
            http.send(request, HttpResponse.BodyHandlers.discarding());
        } catch (IOException e) {
            throw new AuthenticationException("No login is in progress. Start the login again.", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AuthenticationException("Interrupted", e);
        }
        awaitLogin(pending);
        if (!client.isAuthenticated()) {
            throw new AuthenticationException("Portfolio Performance did not accept the login. Start the login again.");
        }
        return identity().orElse(new Identity(null, null));
    }

    /** Refreshes the access token now: proves the stored login still works. */
    public CheckResult check() {
        if (!client.isAuthenticated()) return CheckResult.NOT_LOGGED_IN;
        try {
            client.clearAPIAccessToken();
            client.getAPIAccessToken();
            return CheckResult.OK;
        } catch (AuthenticationException e) {
            // PP clears all tokens when the refresh token is rejected (HTTP 400).
            if (!client.isAuthenticated()) return CheckResult.EXPIRED;
            log.warn("PP login check could not reach the PP server: {}", e.getMessage());
            return CheckResult.UNREACHABLE;
        }
    }

    /** Loads a new access token if PP's one has expired; when that fails, the next PP request reports it. */
    static void renewAccessToken() {
        try {
            if (OAuthClient.INSTANCE.isAuthenticated()) OAuthClient.INSTANCE.getAPIAccessToken();
        } catch (AuthenticationException | RuntimeException e) {
            log.warn("Could not renew the PP access token: {}", e.getMessage());
        }
    }

    public Optional<Identity> identity() {
        if (!client.isAuthenticated()) return Optional.empty();
        try {
            Optional<AccessToken> token = client.getAPIAccessToken();
            return token.map(t -> t.getClaims() == null ? new Identity(null, null)
                : new Identity(t.getClaims().getEmail(), t.getClaims().getPlan()));
        } catch (AuthenticationException e) {
            return Optional.empty();
        }
    }

    public void logout() {
        try {
            client.signOut();
        } catch (AuthenticationException e) {
            // No id token after a restart: revocation is skipped, the local token still goes.
            try {
                tokenStorage.getClass().getMethod("clear").invoke(tokenStorage);
            } catch (ReflectiveOperationException re) {
                log.warn("Could not clear the PP token: {}", re.getMessage());
            }
        }
    }

    private void awaitLogin(CompletableFuture<?> pending) throws AuthenticationException {
        if (pending != null) {
            try {
                pending.get(20, TimeUnit.SECONDS);
                return;
            } catch (ExecutionException e) {
                Throwable cause = e.getCause();
                throw new AuthenticationException(cause != null && cause.getMessage() != null
                    ? cause.getMessage() : "Login failed", e);
            } catch (CancellationException | TimeoutException e) {
                // PP cancels its future after a minute but still finishes the token exchange.
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
        }
        long deadline = System.currentTimeMillis() + 15_000;
        while (!client.isAuthenticated() && System.currentTimeMillis() < deadline) {
            try {
                Thread.sleep(250);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
        }
    }

    private CompletableFuture<?> ongoing() {
        try {
            return (CompletableFuture<?>) field(OAuthClient.class, "ongoingAuthentication").get(client);
        } catch (ReflectiveOperationException e) {
            return null;
        }
    }

    private void cancelOngoing() {
        CompletableFuture<?> pending = ongoing();
        if (pending != null && !pending.isDone()) pending.cancel(true);
    }

    static String extractQuery(String pasted) {
        if (pasted == null) return null;
        String s = pasted.trim();
        int q = s.indexOf('?');
        String query = q >= 0 ? s.substring(q + 1) : s;
        int hash = query.indexOf('#');
        if (hash >= 0) query = query.substring(0, hash);
        // Only forward the two parameters PP reads, re-encoded, so nothing else reaches the callback.
        String code = param(query, "code");
        String state = param(query, "state");
        if (code == null || state == null) return null;
        return "code=" + enc(code) + "&state=" + enc(state);
    }

    private static String param(String query, String name) {
        for (String part : query.split("&")) {
            int eq = part.indexOf('=');
            if (eq > 0 && part.substring(0, eq).equals(name)) {
                return java.net.URLDecoder.decode(part.substring(eq + 1), StandardCharsets.UTF_8);
            }
        }
        return null;
    }

    private static String enc(String v) {
        return java.net.URLEncoder.encode(v, StandardCharsets.UTF_8);
    }

    private static Field field(Class<?> type, String name) throws NoSuchFieldException {
        Field f = type.getDeclaredField(name);
        f.setAccessible(true);
        return f;
    }

}
