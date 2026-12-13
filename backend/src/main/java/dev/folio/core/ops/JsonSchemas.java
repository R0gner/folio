package dev.folio.core.ops;

import java.lang.reflect.ParameterizedType;
import java.lang.reflect.RecordComponent;
import java.lang.reflect.Type;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Derives JSON Schema (draft 2020-12 subset) from operation input records, so MCP tool schemas and the
 * REST operation catalog can never drift from the records the server actually deserializes.
 */
public final class JsonSchemas {

    private JsonSchemas() {}

    public static Map<String, Object> of(Class<?> recordType) {
        if (!recordType.isRecord()) {
            throw new IllegalArgumentException(recordType + " is not a record");
        }
        Map<String, Object> props = new LinkedHashMap<>();
        List<String> required = new ArrayList<>();
        for (RecordComponent rc : recordType.getRecordComponents()) {
            Map<String, Object> prop = new LinkedHashMap<>(typeSchema(rc.getGenericType()));
            Doc doc = rc.getAnnotation(Doc.class);
            if (doc != null) {
                if (!doc.value().isBlank()) prop.put("description", doc.value());
                if (doc.allowed().length > 0) prop.put("enum", Arrays.asList(doc.allowed()));
                if (doc.required()) required.add(rc.getName());
            }
            props.put(rc.getName(), prop);
        }
        Map<String, Object> schema = new LinkedHashMap<>();
        schema.put("type", "object");
        schema.put("properties", props);
        if (!required.isEmpty()) schema.put("required", required);
        schema.put("additionalProperties", false);
        return schema;
    }

    /** Field names of a record, in declaration order. */
    public static List<String> fieldNames(Class<?> recordType) {
        return Arrays.stream(recordType.getRecordComponents()).map(RecordComponent::getName).toList();
    }

    private static Map<String, Object> typeSchema(Type type) {
        if (type instanceof ParameterizedType pt) {
            Class<?> raw = (Class<?>) pt.getRawType();
            if (List.class.isAssignableFrom(raw)) {
                return Map.of("type", "array", "items", typeSchema(pt.getActualTypeArguments()[0]));
            }
            if (Map.class.isAssignableFrom(raw)) {
                return Map.of("type", "object", "additionalProperties", typeSchema(pt.getActualTypeArguments()[1]));
            }
            throw new IllegalArgumentException("Unsupported generic type " + type);
        }
        Class<?> c = (Class<?>) type;
        if (c == String.class) return Map.of("type", "string");
        if (c == Boolean.class || c == boolean.class) return Map.of("type", "boolean");
        if (c == Integer.class || c == int.class || c == Long.class || c == long.class) return Map.of("type", "integer");
        if (c == Double.class || c == double.class) return Map.of("type", "number");
        if (c == LocalDate.class) return Map.of("type", "string", "format", "date");
        if (c == LocalDateTime.class) return Map.of("type", "string", "format", "date-time");
        if (c == java.time.LocalTime.class) return Map.of("type", "string", "format", "time");
        if (c == byte[].class) return Map.of("type", "string", "contentEncoding", "base64");
        if (c.isEnum()) {
            return Map.of("type", "string", "enum", Arrays.stream(c.getEnumConstants()).map(Object::toString).toList());
        }
        if (c.isRecord()) return of(c);
        if (c == Object.class) return Map.of();
        if (com.fasterxml.jackson.databind.JsonNode.class.isAssignableFrom(c)) return Map.of("type", "object");
        throw new IllegalArgumentException("Unsupported schema type " + c);
    }
}
