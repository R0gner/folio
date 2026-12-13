package dev.folio.api.openapi;

import java.lang.reflect.AnnotatedParameterizedType;
import java.lang.reflect.AnnotatedType;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import dev.folio.core.ops.Doc;
import java.util.Collection;
import java.util.List;
import java.util.Map;

/** Test-time check that a response honors its schema's nullability (see {@link ApiRouter}). */
final class ResponseGuard {

    private static final ClassValue<Method[]> ACCESSORS = new ClassValue<>() {
        @Override
        protected Method[] computeValue(Class<?> type) {
            RecordComponent[] components = type.getRecordComponents();
            Method[] accessors = new Method[components.length];
            for (int i = 0; i < components.length; i++) {
                accessors[i] = components[i].getAccessor();
                accessors[i].setAccessible(true);
            }
            return accessors;
        }
    };

    private ResponseGuard() {}

    static void check(Object response, String route) {
        walk(response, null, route, "$");
    }

    private static void walk(Object value, AnnotatedType type, String route, String at) {
        // An Object-typed value (e.g. an operation's result) is "any value" in the schema: nothing to check.
        if (type != null && type.getType() == Object.class) return;
        if (value instanceof Collection<?> items) {
            AnnotatedType element = typeArgument(type, 0);
            int i = 0;
            for (Object item : items) {
                String where = at + "[" + i++ + "]";
                if (item == null) requireNullable(element != null && Schemas.nullableArgument(element), route, where);
                else walk(item, element, route, where);
            }
        } else if (value instanceof Map<?, ?> map) {
            AnnotatedType element = typeArgument(type, 1);
            for (Map.Entry<?, ?> e : map.entrySet()) {
                String where = at + "." + e.getKey();
                if (e.getValue() == null) requireNullable(element == null || Schemas.nullableArgument(element), route, where);
                else walk(e.getValue(), element, route, where);
            }
        } else if (value != null && value.getClass().isRecord()) {
            RecordComponent[] components = value.getClass().getRecordComponents();
            Method[] accessors = ACCESSORS.get(value.getClass());
            for (int i = 0; i < components.length; i++) {
                Object field;
                try {
                    field = accessors[i].invoke(value);
                } catch (IllegalAccessException | InvocationTargetException e) {
                    throw new IllegalStateException(e);
                }
                String where = at + "." + components[i].getName();
                if (field == null) requireNullable(Schemas.nullable(components[i]), route, where);
                else walk(field, components[i].getAnnotatedType(), route, where);
                Doc doc = components[i].getAnnotation(Doc.class);
                if (field instanceof String text && doc != null && doc.allowed().length > 0
                    && !List.of(doc.allowed()).contains(text)) {
                    throw new IllegalStateException(route + ": " + where + " is '" + text
                        + "', not one of its @Doc(allowed) values " + List.of(doc.allowed()));
                }
            }
        }
    }

    private static AnnotatedType typeArgument(AnnotatedType type, int index) {
        return type instanceof AnnotatedParameterizedType p ? p.getAnnotatedActualTypeArguments()[index] : null;
    }

    private static void requireNullable(boolean nullable, String route, String where) {
        if (!nullable) {
            throw new IllegalStateException(route + ": " + where
                + " is null, but its type is not @Nullable (annotate the record component, then regenerate the"
                + " OpenAPI document and TypeScript types)");
        }
    }
}
