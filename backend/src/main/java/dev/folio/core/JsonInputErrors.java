package dev.folio.core;

import com.fasterxml.jackson.core.JsonLocation;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.exc.StreamReadException;
import com.fasterxml.jackson.databind.JsonMappingException;
import com.fasterxml.jackson.databind.exc.InvalidFormatException;
import com.fasterxml.jackson.databind.exc.MismatchedInputException;
import com.fasterxml.jackson.databind.exc.UnrecognizedPropertyException;
import com.fasterxml.jackson.databind.exc.ValueInstantiationException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.Collection;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Turns Jackson input errors into short messages for API clients: the JSON path of the bad value and
 * what was expected, never Java class names or parser internals (those stay in Jackson's own message).
 */
public final class JsonInputErrors {

    private JsonInputErrors() {}

    /** True for errors in the JSON text itself (syntax, empty body), as opposed to a wrong value. */
    public static boolean isMalformed(JsonProcessingException e) {
        return e instanceof StreamReadException || isEmptyInput(e);
    }

    public static String describe(JsonProcessingException e) {
        if (isEmptyInput(e)) return "Request body must not be empty.";
        if (e instanceof StreamReadException) {
            JsonLocation loc = e.getLocation();
            return "Malformed JSON" + (loc != null && loc.getLineNr() > 0
                ? " at line " + loc.getLineNr() + ", column " + loc.getColumnNr() : "") + ".";
        }
        String path = e instanceof JsonMappingException m ? path(m) : "";
        String at = path.isEmpty() ? "" : path + ": ";
        if (e instanceof UnrecognizedPropertyException u) {
            return "Unrecognized field \"" + (path.isEmpty() ? u.getPropertyName() : path) + "\".";
        }
        if (e instanceof InvalidFormatException f) {
            return at + "invalid value '" + f.getValue() + "', expected " + expected(f.getTargetType()) + ".";
        }
        if (e instanceof JsonInputs.InvalidTextException t) {
            return at + t.getOriginalMessage();
        }
        if (e instanceof MismatchedInputException m) {
            return at + "expected " + expected(m.getTargetType()) + ".";
        }
        if (e instanceof ValueInstantiationException v && v.getCause() != null && v.getCause().getMessage() != null
                && (v.getCause() instanceof IllegalArgumentException || v.getCause() instanceof CodedException)) {
            return at + v.getCause().getMessage();
        }
        return at + "invalid value.";
    }

    private static boolean isEmptyInput(JsonProcessingException e) {
        return e instanceof MismatchedInputException && e.getOriginalMessage() != null
            && e.getOriginalMessage().startsWith("No content to map");
    }

    /** {@code transactions[1].date} style path of the failing value. */
    private static String path(JsonMappingException e) {
        StringBuilder sb = new StringBuilder();
        for (JsonMappingException.Reference ref : e.getPath()) {
            if (ref.getFieldName() != null) {
                if (!sb.isEmpty()) sb.append('.');
                sb.append(ref.getFieldName());
            } else if (ref.getIndex() >= 0) {
                sb.append('[').append(ref.getIndex()).append(']');
            }
        }
        return sb.toString();
    }

    private static String expected(Class<?> type) {
        if (type == null) return "a different value";
        if (type == LocalDate.class) return "a date (YYYY-MM-DD)";
        if (type == LocalTime.class) return "a time (HH:mm)";
        if (type == LocalDateTime.class) return "a date and time (YYYY-MM-DDTHH:mm:ss)";
        if (type == Instant.class || type == OffsetDateTime.class) return "an ISO 8601 timestamp";
        if (type == boolean.class || type == Boolean.class) return "true or false";
        if (type == String.class || type == char.class || type == Character.class) return "a string";
        if (Number.class.isAssignableFrom(type) || type.isPrimitive()) return "a number";
        if (type.isEnum()) {
            return "one of " + Arrays.stream(type.getEnumConstants()).map(Object::toString)
                .collect(Collectors.joining(", "));
        }
        if (type.isArray() || Collection.class.isAssignableFrom(type)) return "an array";
        if (Map.class.isAssignableFrom(type) || type.isRecord() || !type.getName().startsWith("java.")) return "an object";
        return "a different value";
    }
}
