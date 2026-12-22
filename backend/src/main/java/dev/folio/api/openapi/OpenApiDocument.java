package dev.folio.api.openapi;

import static dev.folio.api.openapi.Schemas.ordered;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.util.DefaultIndenter;
import com.fasterxml.jackson.core.util.DefaultPrettyPrinter;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.api.ProblemDetail;
import dev.folio.api.openapi.Schemas.Use;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

/**
 * The OpenAPI 3.1 document of the REST API, built from the route table ({@link RouteSpec}) and the response
 * and request records. Committed as {@code docs/openapi.json}; {@link TypeScriptTypes} renders its schemas
 * for the web UI.
 */
public final class OpenApiDocument {

    private static final List<String> METHOD_ORDER = List.of("GET", "POST", "PUT", "PATCH", "DELETE");

    /** Error statuses with their meaning; every error body is a {@link ProblemDetail}. */
    private record ErrorResponse(String name, String description) {}

    private static final Map<Integer, ErrorResponse> ERRORS = new TreeMap<>(Map.ofEntries(
        Map.entry(400, new ErrorResponse("BadRequest", "Invalid parameter or malformed body")),
        Map.entry(401, new ErrorResponse("Unauthorized", "Authentication required (password mode or API tokens configured)")),
        Map.entry(403, new ErrorResponse("Forbidden", "Cross-origin request from a non-allowed origin, or Folio runs read-only")),
        Map.entry(404, new ErrorResponse("NotFound", "Unknown file, object or backup")),
        Map.entry(409, new ErrorResponse("Conflict", "Duplicate, the file was changed outside Folio since it was loaded, or settings changed since the version the request is based on (codes rules-changed, keys-changed)")),
        Map.entry(413, new ErrorResponse("TooLarge", "Request body exceeds the size limit")),
        Map.entry(422, new ErrorResponse("Unprocessable", "Well-formed input that fails validation")),
        Map.entry(423, new ErrorResponse("Locked", "The file is password protected and not open (see POST /api/v1/files/{id}/unlock)")),
        Map.entry(429, new ErrorResponse("TooManyAttempts", "Too many wrong passwords in a row; try again later")),
        Map.entry(500, new ErrorResponse("ServerError", "Unexpected server error")),
        Map.entry(503, new ErrorResponse("Unavailable", "The portfolio file is temporarily unavailable"))));

    private static final Map<String, String> PATH_PARAMS = Map.of(
        "id", "Portfolio file id (see GET /api/v1/files)",
        "uuid", "UUID of the object in the portfolio file",
        "taxonomyId", "Taxonomy id (see GET /api/v1/files/{id}/taxonomies)",
        "backupId", "Backup id (see GET /api/v1/files/{id}/backups)");

    private OpenApiDocument() {}

    public static Map<String, Object> build(List<RouteSpec> routes) {
        Schemas schemas = new Schemas();
        Map<String, Object> problem = schemas.of(ProblemDetail.class, Use.RESPONSE);

        Map<String, Map<String, Object>> paths = new TreeMap<>();
        List<RouteSpec> sorted = new ArrayList<>(routes);
        sorted.sort(Comparator.comparing((RouteSpec r) -> r.path).thenComparing(r -> METHOD_ORDER.indexOf(r.method)));
        for (RouteSpec route : sorted) {
            paths.computeIfAbsent(route.path, p -> new LinkedHashMap<>())
                .put(route.method.toLowerCase(Locale.ROOT), operation(route, schemas));
        }

        Map<String, Object> responses = new LinkedHashMap<>();
        responses.put("Problem", problemResponse("Error (RFC 9457 problem details)", problem));
        for (ErrorResponse error : ERRORS.values()) {
            responses.put(error.name(), problemResponse(error.description(), problem));
        }

        Map<String, Object> components = new LinkedHashMap<>();
        components.put("schemas", schemas.components());
        components.put("responses", responses);
        components.put("securitySchemes", ordered(
            "bearer", ordered("type", "http", "scheme", "bearer",
                "description", "One of the tokens in FOLIO_API_TOKENS"),
            "session", ordered("type", "apiKey", "in", "cookie", "name", "folio_session",
                "description", "Set by POST /api/v1/auth/login (AUTH_MODE=password)")));

        Map<String, Object> doc = new LinkedHashMap<>();
        doc.put("openapi", "3.1.0");
        doc.put("info", ordered(
            "title", "Folio REST API",
            "version", "v1",
            "description", "Generated from the route table and the Java records (OpenApiContractTest)."
                + " Human-readable contract: docs/api-contract.md."));
        // Without AUTH_MODE=password or FOLIO_API_TOKENS every route is open, hence the empty alternative.
        doc.put("security", List.of(Map.of(), Map.of("bearer", List.of()), Map.of("session", List.of())));
        doc.put("paths", paths);
        doc.put("components", components);
        return doc;
    }

    /** {@code doc} as stable, pretty-printed JSON with a trailing newline. */
    public static String toJson(Map<String, Object> doc) {
        DefaultPrettyPrinter printer = new DefaultPrettyPrinter()
            .withObjectIndenter(new DefaultIndenter("  ", "\n"))
            .withArrayIndenter(new DefaultIndenter("  ", "\n"));
        try {
            return new ObjectMapper().writer(printer).writeValueAsString(doc) + "\n";
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private static Map<String, Object> operation(RouteSpec route, Schemas schemas) {
        Map<String, Object> op = new LinkedHashMap<>();
        op.put("operationId", operationId(route));
        if (route.summary != null) op.put("summary", route.summary);
        if (route.isPublic) op.put("security", List.of(Map.of()));

        List<Object> parameters = new ArrayList<>();
        for (String name : route.pathParams()) {
            Map<String, Object> p = ordered("name", name, "in", "path", "required", true);
            if (PATH_PARAMS.containsKey(name)) p.put("description", PATH_PARAMS.get(name));
            p.put("schema", Map.of("type", "string"));
            parameters.add(p);
        }
        for (ApiParam param : route.query) parameters.add(queryParam(param));
        for (ApiParam param : route.form) {
            if (!"array".equals(param.schema().get("type")) && !param.schema().containsKey("contentMediaType")) {
                parameters.add(queryParam(param));
            }
        }
        if (!parameters.isEmpty()) op.put("parameters", parameters);

        Map<String, Object> body = requestBody(route, schemas);
        if (body != null) op.put("requestBody", body);

        Map<String, Object> responses = new LinkedHashMap<>();
        for (int status : route.statuses) {
            responses.put(String.valueOf(status), success(route, schemas));
        }
        for (int status : errorStatuses(route)) {
            responses.put(String.valueOf(status), Map.of("$ref", "#/components/responses/" + ERRORS.get(status).name()));
        }
        responses.put("default", Map.of("$ref", "#/components/responses/Problem"));
        op.put("responses", responses);
        return op;
    }

    private static Map<String, Object> problemResponse(String description, Map<String, Object> schema) {
        return ordered("description", description, "content", Map.of(ProblemDetail.CONTENT_TYPE, Map.of("schema", schema)));
    }

    private static Map<String, Object> queryParam(ApiParam param) {
        Map<String, Object> p = ordered("name", param.name(), "in", "query");
        if (param.description() != null) p.put("description", param.description());
        p.put("schema", param.schema());
        return p;
    }

    private static Map<String, Object> requestBody(RouteSpec route, Schemas schemas) {
        Map<String, Object> content = new LinkedHashMap<>();
        if (route.body != null) {
            Map<String, Object> schema = schemas.of(route.body, Use.REQUEST);
            if (route.lenientBody) schema = lenient(schemas.component(route.body), route);
            content.put("application/json", Map.of("schema", schema));
        }
        if (route.rawBodyType != null) {
            content.put(route.rawBodyType, Map.of());
        }
        if (!route.form.isEmpty()) {
            Map<String, Object> props = new LinkedHashMap<>();
            for (ApiParam param : route.form) {
                Map<String, Object> s = new LinkedHashMap<>(param.schema());
                if (param.description() != null) s.put("description", param.description());
                props.put(param.name(), s);
            }
            content.put("multipart/form-data", Map.of("schema", ordered("type", "object", "properties", props)));
        }
        if (content.isEmpty()) return null;
        boolean required = route.body == null || route.bodyRequired;
        return ordered("required", required, "content", content);
    }

    /** The body record's fields inline (unknown fields are ignored), plus the envelope fields. */
    @SuppressWarnings("unchecked")
    private static Map<String, Object> lenient(Map<String, Object> component, RouteSpec route) {
        Map<String, Object> props = new LinkedHashMap<>((Map<String, Object>) component.get("properties"));
        route.pathFilled.forEach(props::remove);
        for (String field : route.envelope) props.put(field, Map.of("type", "string"));
        List<String> required = new ArrayList<>((List<String>) component.getOrDefault("required", List.of()));
        required.removeAll(route.pathFilled);
        Map<String, Object> schema = ordered("type", "object", "properties", props);
        if (!required.isEmpty()) schema.put("required", required);
        return schema;
    }

    private static Map<String, Object> success(RouteSpec route, Schemas schemas) {
        Map<String, Object> content = new LinkedHashMap<>();
        if (route.response != null) {
            content.put("application/json", Map.of("schema", schemas.of(route.response, Use.RESPONSE)));
        }
        for (String type : route.binaryTypes) content.put(type, Map.of());
        if (route.streamType != null) {
            content.put(route.streamType, ordered(
                "schema", schemas.of(route.streamLine, Use.RESPONSE),
                "x-folio-stream", "One JSON value of this schema per line"));
        }
        return ordered("description", "OK", "content", content);
    }

    private static List<Integer> errorStatuses(RouteSpec route) {
        boolean reads = !route.query.isEmpty() || !route.form.isEmpty() || route.body != null || route.rawBodyType != null;
        boolean hasBody = !route.form.isEmpty() || route.body != null || route.rawBodyType != null;
        boolean mutating = !"GET".equals(route.method);
        boolean fileRoute = route.path.startsWith("/api/v1/files/{id}");
        List<Integer> statuses = new ArrayList<>();
        if (reads) statuses.add(400);
        if (!route.isPublic) statuses.add(401);
        if (mutating) statuses.add(403);
        if (!route.pathParams().isEmpty()) statuses.add(404);
        if (mutating && fileRoute) statuses.add(409);
        if (hasBody) statuses.add(413);
        if (hasBody) statuses.add(422);
        if (fileRoute) statuses.add(423);
        if (route.path.endsWith("/unlock")) statuses.add(429);
        statuses.add(500);
        if (fileRoute) statuses.add(503);
        return statuses;
    }

    /** {@code GET /api/v1/files/{id}/holdings} becomes {@code getFilesByIdHoldings}. */
    static String operationId(RouteSpec route) {
        StringBuilder id = new StringBuilder(route.method.toLowerCase(Locale.ROOT));
        for (String segment : route.path.replaceFirst("^/api/v1/?", "").split("[/.-]")) {
            if (segment.isEmpty()) continue;
            boolean param = segment.startsWith("{");
            String word = param ? segment.substring(1, segment.length() - 1) : segment;
            if (param) id.append("By");
            id.append(Character.toUpperCase(word.charAt(0))).append(word.substring(1));
        }
        return id.toString();
    }
}
