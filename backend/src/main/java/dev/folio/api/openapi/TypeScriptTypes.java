package dev.folio.api.openapi;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Renders the schemas of the OpenAPI document as TypeScript declarations
 * ({@code frontend/src/api/generated.ts}): one interface per record, one union type per sealed interface.
 * Dates ({@code format: date}) become the branded {@code IsoDate}.
 */
public final class TypeScriptTypes {

    private TypeScriptTypes() {}

    @SuppressWarnings("unchecked")
    public static String render(Map<String, Object> openApi) {
        Map<String, Object> components = (Map<String, Object>) openApi.get("components");
        Map<String, Map<String, Object>> schemas = (Map<String, Map<String, Object>>) components.get("schemas");
        StringBuilder out = new StringBuilder();
        out.append("// Generated from docs/openapi.json (Java records of the REST API). Do not edit.\n");
        out.append("// Regenerate: cd backend && ./gradlew openApi\n\n");
        out.append("""
            /**
             * A calendar day `YYYY-MM-DD` (Java `LocalDate`), not an instant: format it with `formatDate`, turn it into
             * a `Date` only via `lib/dates` (`parseIsoDate`). `new Date('2024-06-03')` is UTC midnight and shows the
             * previous day west of UTC.
             */
            export type IsoDate = string & { readonly __isoDate: true };
            """);
        for (Map.Entry<String, Map<String, Object>> e : schemas.entrySet()) {
            out.append('\n');
            Map<String, Object> schema = e.getValue();
            if (schema.containsKey("properties")) {
                out.append("export interface ").append(e.getKey()).append(' ');
                out.append(object(schema, "")).append('\n');
            } else {
                out.append("export type ").append(e.getKey()).append(" = ").append(type(schema, "")).append(";\n");
            }
        }
        return out.toString();
    }

    @SuppressWarnings("unchecked")
    private static String object(Map<String, Object> schema, String indent) {
        Map<String, Map<String, Object>> props = (Map<String, Map<String, Object>>) schema.get("properties");
        List<String> required = (List<String>) schema.getOrDefault("required", List.of());
        if (props.isEmpty()) return "{}";
        StringBuilder out = new StringBuilder("{\n");
        String inner = indent + "  ";
        for (Map.Entry<String, Map<String, Object>> p : props.entrySet()) {
            Object description = p.getValue().get("description");
            if (description != null) out.append(inner).append("/** ").append(description).append(" */\n");
            out.append(inner).append(key(p.getKey())).append(required.contains(p.getKey()) ? ": " : "?: ")
                .append(type(p.getValue(), inner)).append(";\n");
        }
        return out.append(indent).append('}').toString();
    }

    @SuppressWarnings("unchecked")
    private static String type(Map<String, Object> schema, String indent) {
        if (schema.containsKey("$ref")) {
            String ref = (String) schema.get("$ref");
            return ref.substring(ref.lastIndexOf('/') + 1);
        }
        if (schema.containsKey("oneOf")) {
            return ((List<Map<String, Object>>) schema.get("oneOf")).stream()
                .map(s -> type(s, indent)).collect(Collectors.joining(" | "));
        }
        if (schema.containsKey("enum")) {
            return ((List<Object>) schema.get("enum")).stream()
                .map(v -> v == null ? "null" : "'" + v + "'").collect(Collectors.joining(" | "));
        }
        Object t = schema.get("type");
        if (t instanceof List<?> types) {
            List<String> parts = new ArrayList<>();
            for (Object single : types) {
                Map<String, Object> copy = new java.util.LinkedHashMap<>(schema);
                copy.put("type", single);
                parts.add(type(copy, indent));
            }
            return String.join(" | ", parts);
        }
        if (t == null) return "unknown";
        return switch ((String) t) {
            case "null" -> "null";
            case "string" -> "date".equals(schema.get("format")) ? "IsoDate" : "string";
            case "integer", "number" -> "number";
            case "boolean" -> "boolean";
            case "array" -> {
                String item = type((Map<String, Object>) schema.get("items"), indent);
                yield (item.contains(" ") ? "(" + item + ")" : item) + "[]";
            }
            case "object" -> {
                if (schema.containsKey("properties")) yield object(schema, indent);
                Object values = schema.get("additionalProperties");
                yield "Record<string, " + (values instanceof Map<?, ?> v ? type((Map<String, Object>) v, indent) : "unknown") + ">";
            }
            default -> throw new IllegalArgumentException("Unsupported schema type " + t);
        };
    }

    private static String key(String name) {
        return name.matches("[A-Za-z_$][A-Za-z0-9_$]*") ? name : "'" + name + "'";
    }
}
