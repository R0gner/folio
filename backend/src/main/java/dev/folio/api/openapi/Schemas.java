package dev.folio.api.openapi;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.model.Nullable;
import dev.folio.core.ops.Doc;
import java.lang.reflect.AnnotatedParameterizedType;
import java.lang.reflect.AnnotatedType;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.RecordComponent;
import java.lang.reflect.Type;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * JSON Schemas (OpenAPI 3.1 components) for the records of the REST API, derived by reflection.
 *
 * <p>Response records: every field is always serialized, so every field is required; a field is nullable
 * when it is {@link Nullable} or a boxed primitive. A record with {@code @JsonInclude(NON_NULL)} omits null
 * fields instead. Request records: a field is required when its {@link Doc} says so, otherwise it may be
 * left out. {@link Doc} adds a description and, with {@code allowed}, the enum of a string field.
 */
final class Schemas {

    enum Use { RESPONSE, REQUEST }

    private static final Set<Class<?>> BOXED = Set.of(
        Boolean.class, Short.class, Integer.class, Long.class, Float.class, Double.class);

    private final Map<String, Map<String, Object>> components = new TreeMap<>();
    private final Map<Class<?>, String> names = new HashMap<>();
    private final Map<String, Class<?>> classes = new HashMap<>();
    private final Map<Class<?>, Use> uses = new HashMap<>();

    Map<String, Map<String, Object>> components() {
        return components;
    }

    /** Schema of a top-level body type; records become {@code $ref}s. */
    Map<String, Object> of(Class<?> type, Use use) {
        return classSchema(type, use);
    }

    /** The component a record (or sealed interface) is published under. */
    Map<String, Object> component(Class<?> type) {
        return components.get(names.get(type));
    }

    static boolean nullable(RecordComponent rc) {
        Class<?> type = rc.getType();
        return BOXED.contains(type) || isAny(type) || rc.isAnnotationPresent(Nullable.class)
            || rc.getAnnotatedType().isAnnotationPresent(Nullable.class);
    }

    /** A type argument (list element, map value) is nullable only when marked. */
    static boolean nullableArgument(AnnotatedType type) {
        return type.isAnnotationPresent(Nullable.class) || (type.getType() instanceof Class<?> c && isAny(c));
    }

    private static boolean isAny(Class<?> type) {
        return type == Object.class || JsonNode.class.isAssignableFrom(type);
    }

    private Map<String, Object> schema(AnnotatedType annotated, Use use) {
        Type type = annotated.getType();
        if (type instanceof Class<?> c) return classSchema(c, use);
        if (type instanceof ParameterizedType pt && annotated instanceof AnnotatedParameterizedType apt) {
            Class<?> raw = (Class<?>) pt.getRawType();
            AnnotatedType[] args = apt.getAnnotatedActualTypeArguments();
            if (Collection.class.isAssignableFrom(raw)) {
                Map<String, Object> s = new LinkedHashMap<>();
                s.put("type", "array");
                s.put("items", argument(args[0], use));
                if (Set.class.isAssignableFrom(raw)) s.put("uniqueItems", true);
                return s;
            }
            if (Map.class.isAssignableFrom(raw) && args[0].getType() == String.class) {
                return ordered("type", "object", "additionalProperties", argument(args[1], use));
            }
        }
        throw new IllegalArgumentException("Unsupported API type " + type + " (use records, lists, maps, scalars)");
    }

    private Map<String, Object> argument(AnnotatedType type, Use use) {
        Map<String, Object> s = schema(type, use);
        return nullableArgument(type) ? withNull(s) : s;
    }

    private Map<String, Object> classSchema(Class<?> c, Use use) {
        if (c == String.class) return Map.of("type", "string");
        if (c == boolean.class || c == Boolean.class) return Map.of("type", "boolean");
        if (c == int.class || c == Integer.class || c == short.class || c == Short.class) {
            return ordered("type", "integer", "format", "int32");
        }
        if (c == long.class || c == Long.class) return ordered("type", "integer", "format", "int64");
        if (c == double.class || c == Double.class || c == float.class || c == Float.class
            || c == java.math.BigDecimal.class) {
            return Map.of("type", "number");
        }
        if (c == LocalDate.class) return ordered("type", "string", "format", "date");
        if (c == Instant.class) return ordered("type", "string", "format", "date-time");
        // Jackson writes ISO local times without zone, e.g. 09:30 or 09:30:15 (not RFC 3339 "time").
        if (c == LocalTime.class) return ordered("type", "string", "pattern", "^\\d{2}:\\d{2}(:\\d{2}(\\.\\d+)?)?$");
        if (c.isEnum()) {
            return ordered("type", "string", "enum",
                Arrays.stream(c.getEnumConstants()).map(e -> ((Enum<?>) e).name()).toList());
        }
        if (isAny(c)) return Map.of();
        if (c.isRecord() || (c.isInterface() && c.isSealed())) return ref(c, use);
        throw new IllegalArgumentException("Unsupported API type " + c.getName()
            + " (use records, lists, maps, scalars, LocalDate, Instant)");
    }

    private Map<String, Object> ref(Class<?> c, Use use) {
        String name = names.get(c);
        if (name == null) {
            name = c.getSimpleName();
            Class<?> other = classes.putIfAbsent(name, c);
            if (other != null) {
                throw new IllegalStateException("Two API types are named " + name + ": " + other.getName()
                    + " and " + c.getName() + ". Rename one: the name is the TypeScript type name.");
            }
            names.put(c, name);
            uses.put(c, use);
            components.put(name, Map.of());
            components.put(name, c.isRecord() ? recordSchema(c, use) : unionSchema(c, use));
        } else if (uses.get(c) != use) {
            throw new IllegalStateException(name + " is used in a request and in a response. Their schemas differ"
                + " (required vs. nullable fields): give each direction its own record.");
        }
        return Map.of("$ref", "#/components/schemas/" + name);
    }

    private Map<String, Object> recordSchema(Class<?> c, Use use) {
        JsonInclude include = c.getAnnotation(JsonInclude.class);
        boolean omitsNulls = include != null && include.value() == JsonInclude.Include.NON_NULL;
        Map<String, Object> props = new LinkedHashMap<>();
        List<String> required = new ArrayList<>();
        for (RecordComponent rc : c.getRecordComponents()) {
            Map<String, Object> s = new LinkedHashMap<>(schema(rc.getAnnotatedType(), use));
            Doc doc = rc.getAnnotation(Doc.class);
            if (doc != null && doc.allowed().length > 0) s.put("enum", List.of(doc.allowed()));
            if (use == Use.RESPONSE) {
                boolean nullable = nullable(rc);
                if (nullable && !omitsNulls) s = new LinkedHashMap<>(withNull(s));
                if (!nullable || !omitsNulls) required.add(rc.getName());
            } else if (doc != null && doc.required()) {
                required.add(rc.getName());
            }
            if (doc != null && !doc.value().isBlank()) s.put("description", doc.value());
            props.put(rc.getName(), s);
        }
        Map<String, Object> schema = new LinkedHashMap<>();
        schema.put("type", "object");
        schema.put("properties", props);
        if (!required.isEmpty()) schema.put("required", required);
        return schema;
    }

    private Map<String, Object> unionSchema(Class<?> c, Use use) {
        List<Map<String, Object>> variants = new ArrayList<>();
        for (Class<?> sub : c.getPermittedSubclasses()) variants.add(ref(sub, use));
        return Map.of("oneOf", variants);
    }

    /** {@code s} that also accepts null. */
    static Map<String, Object> withNull(Map<String, Object> s) {
        if (s.isEmpty()) return s;
        Object type = s.get("type");
        if (!(type instanceof String t)) {
            return ordered("oneOf", List.of(s, Map.of("type", "null")));
        }
        Map<String, Object> copy = new LinkedHashMap<>(s);
        copy.put("type", List.of(t, "null"));
        if (copy.get("enum") instanceof List<?> values) {
            List<Object> withNull = new ArrayList<>(values);
            withNull.add(null);
            copy.put("enum", withNull);
        }
        return copy;
    }

    /** An insertion-ordered map, so the generated files are stable ({@code Map.of} iterates in random order). */
    static Map<String, Object> ordered(Object... keyValues) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < keyValues.length; i += 2) m.put((String) keyValues[i], keyValues[i + 1]);
        return m;
    }
}
