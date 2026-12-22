package dev.folio.api.openapi;

import static dev.folio.api.openapi.Schemas.ordered;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * A query or multipart form parameter a route reads. Routes declare every parameter they read; while tests
 * run, the {@link ApiRouter} fails a request whose handler reads an undeclared one.
 */
public record ApiParam(String name, Map<String, Object> schema, String description) {

    public static ApiParam string(String name, String description) {
        return new ApiParam(name, Map.of("type", "string"), description);
    }

    public static ApiParam date(String name, String description) {
        return new ApiParam(name, ordered("type", "string", "format", "date"), description);
    }

    public static ApiParam number(String name, String description) {
        return new ApiParam(name, Map.of("type", "number"), description);
    }

    public static ApiParam bool(String name, String description) {
        return new ApiParam(name, Map.of("type", "boolean"), description);
    }

    public static ApiParam integer(String name, String description, int min, int max, int fallback) {
        Map<String, Object> schema = new LinkedHashMap<>();
        schema.put("type", "integer");
        schema.put("minimum", min);
        schema.put("maximum", max);
        schema.put("default", fallback);
        return new ApiParam(name, schema, description);
    }

    public static ApiParam longInteger(String name, String description, long min) {
        Map<String, Object> schema = new LinkedHashMap<>();
        schema.put("type", "integer");
        schema.put("format", "int64");
        schema.put("minimum", min);
        return new ApiParam(name, schema, description);
    }

    /** One of {@code allowed}; {@code fallback} applies when absent. */
    public static ApiParam oneOf(String name, String description, Set<String> allowed, String fallback) {
        Map<String, Object> schema = new LinkedHashMap<>();
        schema.put("type", "string");
        schema.put("enum", allowed.stream().sorted().toList());
        if (fallback != null) schema.put("default", fallback);
        return new ApiParam(name, schema, description);
    }

    /** A file part of a multipart body. */
    public static ApiParam file(String name, String description) {
        return new ApiParam(name, binary(), description);
    }

    /** Several file parts with the same name. */
    public static ApiParam files(String name, String description) {
        return new ApiParam(name, ordered("type", "array", "items", binary()), description);
    }

    private static Map<String, Object> binary() {
        return ordered("type", "string", "contentMediaType", "application/octet-stream");
    }
}
