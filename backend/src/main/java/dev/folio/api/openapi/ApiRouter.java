package dev.folio.api.openapi;

import io.javalin.Javalin;
import io.javalin.http.Context;
import io.javalin.http.Handler;
import io.javalin.http.HandlerType;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;
import java.lang.reflect.UndeclaredThrowableException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;

/**
 * Registers the REST routes together with their {@link RouteSpec}, the single source of the OpenAPI document
 * and the generated TypeScript types. A typed route returns its response record; the router writes it as
 * JSON, so the declared response type cannot drift from what the handler returns.
 *
 * <p>With assertions enabled (every test run), each request also checks that the handler reads only
 * declared parameters and that no non-{@code @Nullable} field of the response is null.
 */
public final class ApiRouter {

    /** A handler that returns its response record (or null when it already answered, e.g. a stream). */
    @FunctionalInterface
    public interface Reply<T> {
        T handle(Context ctx) throws Exception;
    }

    private static final boolean CHECKED = ApiRouter.class.desiredAssertionStatus();
    private static final Set<String> QUERY_READS = Set.of("queryParam", "queryParams", "queryParamAsClass");
    private static final Set<String> FORM_READS = Set.of(
        "formParam", "formParams", "formParamAsClass", "uploadedFile", "uploadedFiles");
    private static final Set<String> BODY_READS = Set.of(
        "body", "bodyAsBytes", "bodyAsClass", "bodyStreamAsClass", "bodyInputStream");

    private final Javalin app;
    private final List<RouteSpec> routes = new ArrayList<>();

    public ApiRouter(Javalin app) {
        this.app = app;
    }

    public Javalin javalin() {
        return app;
    }

    public List<RouteSpec> routes() {
        return Collections.unmodifiableList(routes);
    }

    public <T> RouteSpec get(String path, Class<T> response, Reply<? extends T> reply) {
        return add(HandlerType.GET, path, response, reply);
    }

    public <T> RouteSpec post(String path, Class<T> response, Reply<? extends T> reply) {
        return add(HandlerType.POST, path, response, reply);
    }

    public <T> RouteSpec put(String path, Class<T> response, Reply<? extends T> reply) {
        return add(HandlerType.PUT, path, response, reply);
    }

    public <T> RouteSpec patch(String path, Class<T> response, Reply<? extends T> reply) {
        return add(HandlerType.PATCH, path, response, reply);
    }

    public <T> RouteSpec delete(String path, Class<T> response, Reply<? extends T> reply) {
        return add(HandlerType.DELETE, path, response, reply);
    }

    /**
     * A route that writes its own response (file download, own error bodies). {@code response} documents
     * the JSON it writes on success, or is null for a {@link RouteSpec#binary} body.
     */
    public RouteSpec raw(HandlerType method, String path, Class<?> response, Handler handler) {
        RouteSpec spec = new RouteSpec(method.name(), path, response);
        routes.add(spec);
        app.addHttpHandler(method, path, ctx -> {
            if (!CHECKED) {
                handler.handle(ctx);
                return;
            }
            try {
                handler.handle(guarded(ctx, spec));
            } catch (UndeclaredThrowableException e) {
                throw unwrap(e);
            }
        });
        return spec;
    }

    private <T> RouteSpec add(HandlerType method, String path, Class<T> response, Reply<? extends T> reply) {
        RouteSpec spec = new RouteSpec(method.name(), path, response);
        routes.add(spec);
        app.addHttpHandler(method, path, ctx -> {
            T result;
            if (!CHECKED) {
                result = reply.handle(ctx);
            } else {
                try {
                    result = reply.handle(guarded(ctx, spec));
                } catch (UndeclaredThrowableException e) {
                    throw unwrap(e);
                }
                if (result != null) ResponseGuard.check(result, method + " " + path);
            }
            if (result != null) ctx.json(result);
        });
        return spec;
    }

    /** {@code ctx} that fails on a read of a parameter or body the route did not declare. */
    private static Context guarded(Context real, RouteSpec spec) {
        return (Context) Proxy.newProxyInstance(Context.class.getClassLoader(), new Class<?>[] {Context.class},
            (proxy, m, args) -> {
                String name = m.getName();
                String arg = args != null && args.length > 0 && args[0] instanceof String s ? s : null;
                if (arg != null && QUERY_READS.contains(name) && !spec.reads(arg)) {
                    throw undeclared(spec, "query parameter '" + arg + "'");
                }
                if (arg != null && FORM_READS.contains(name) && !spec.readsForm(arg)) {
                    throw undeclared(spec, "form field '" + arg + "'");
                }
                if (arg != null && name.startsWith("pathParam") && !spec.pathParams().contains(arg)) {
                    throw undeclared(spec, "path parameter '" + arg + "'");
                }
                if (BODY_READS.contains(name) && spec.body == null && spec.rawBodyType == null) {
                    throw undeclared(spec, "request body");
                }
                try {
                    return m.invoke(real, args);
                } catch (InvocationTargetException e) {
                    throw e.getCause();
                }
            });
    }

    /** The proxy wraps checked exceptions Context does not declare (Kotlin); hand on the original. */
    private static Exception unwrap(UndeclaredThrowableException e) {
        return e.getCause() instanceof Exception cause ? cause : e;
    }

    private static IllegalStateException undeclared(RouteSpec spec, String what) {
        return new IllegalStateException(spec.method + " " + spec.path + " reads the " + what
            + " but its RouteSpec does not declare it (add it where the route is registered).");
    }
}
