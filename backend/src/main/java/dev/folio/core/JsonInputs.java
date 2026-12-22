package dev.folio.core;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.cfg.CoercionAction;
import com.fasterxml.jackson.databind.cfg.CoercionInputShape;
import com.fasterxml.jackson.databind.deser.std.StdScalarDeserializer;
import com.fasterxml.jackson.databind.deser.std.StringDeserializer;
import com.fasterxml.jackson.databind.exc.MismatchedInputException;
import com.fasterxml.jackson.databind.module.SimpleModule;
import com.fasterxml.jackson.databind.type.LogicalType;
import dev.folio.core.CoreErrors.CoreValidationException;
import java.io.IOException;

/** Input rules every mapper that reads request bodies applies, so REST, MCP and changesets agree. */
public final class JsonInputs {

    private JsonInputs() {}

    /** Thrown for a string value the portfolio file cannot store; its message is meant for API clients. */
    public static final class InvalidTextException extends MismatchedInputException {
        InvalidTextException(JsonParser p, String msg) {
            super(p, msg, String.class);
        }
    }

    /**
     * Booleans must be JSON booleans (no {@code 1} for true), and strings must not contain characters
     * XML 1.0 forbids: PP writes them as references like {@code &#x1;}, which leave an .xml file unreadable
     * for strict XML parsers.
     */
    public static ObjectMapper applyTo(ObjectMapper mapper) {
        mapper.coercionConfigFor(LogicalType.Boolean).setCoercion(CoercionInputShape.Integer, CoercionAction.Fail);
        mapper.coercionConfigFor(LogicalType.Boolean).setCoercion(CoercionInputShape.String, CoercionAction.Fail);
        // Numbers must be JSON numbers: "2" for 2 hides client bugs and lets an unchecked string write (#513).
        for (LogicalType t : new LogicalType[] {LogicalType.Integer, LogicalType.Float}) {
            mapper.coercionConfigFor(t).setCoercion(CoercionInputShape.String, CoercionAction.Fail);
        }
        // A fraction for a whole-number field (e.g. a weight of 12.5) must fail, not be truncated (#503).
        mapper.coercionConfigFor(LogicalType.Integer).setCoercion(CoercionInputShape.Float, CoercionAction.Fail);
        // Text must be a JSON string: true or 12 for a name or uuid is a client bug, not a value.
        for (CoercionInputShape shape : new CoercionInputShape[] {
                CoercionInputShape.Boolean, CoercionInputShape.Integer, CoercionInputShape.Float}) {
            mapper.coercionConfigFor(LogicalType.Textual).setCoercion(shape, CoercionAction.Fail);
        }
        // A choice is named: 0 would silently pick whichever constant is declared first.
        mapper.enable(DeserializationFeature.FAIL_ON_NUMBERS_FOR_ENUMS);
        mapper.registerModule(new SimpleModule("folio-input")
            .addDeserializer(String.class, new TextDeserializer())
            .addDeserializer(java.time.LocalDate.class, new DateDeserializer()));
        return mapper;
    }

    /**
     * The mapper that reads operation inputs (changesets, REST writes, MCP): strict types, unknown
     * fields and nulls for primitives fail. {@code OperationInputTypesTest} runs every operation's
     * input record through it with wrongly typed values.
     */
    public static ObjectMapper operationInputMapper() {
        return applyTo(new ObjectMapper()
            .registerModule(new com.fasterxml.jackson.datatype.jsr310.JavaTimeModule())
            .enable(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .enable(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES));
    }

    /** For text that does not pass through Jackson's string deserializer (e.g. a JSON node value). */
    public static String requireStorable(String value, String field) {
        String problem = problem(value);
        if (problem != null) throw new CoreValidationException(field + ": " + problem);
        return value;
    }

    private static String problem(String value) {
        if (value == null) return null;
        for (int i = 0; i < value.length(); ) {
            int cp = value.codePointAt(i);
            boolean valid = cp == 0x9 || cp == 0xA || cp == 0xD || (cp >= 0x20 && cp <= 0xD7FF)
                || (cp >= 0xE000 && cp <= 0xFFFD) || cp >= 0x10000;
            if (!valid) {
                return String.format("contains the control character U+%04X, which a portfolio file cannot store.", cp);
            }
            i += Character.charCount(cp);
        }
        return null;
    }

    /**
     * Dates are strings "YYYY-MM-DD" only: Jackson would read a JSON number as epoch days (#501) and
     * a date-time by dropping its time of day (#534).
     */
    private static final class DateDeserializer extends StdScalarDeserializer<java.time.LocalDate> {
        private static final java.util.regex.Pattern ISO = java.util.regex.Pattern.compile("\\d{4}-\\d{2}-\\d{2}");

        DateDeserializer() {
            super(java.time.LocalDate.class);
        }

        @Override
        public java.time.LocalDate deserialize(JsonParser p, DeserializationContext ctxt) throws IOException {
            if (p.currentToken() != com.fasterxml.jackson.core.JsonToken.VALUE_STRING) {
                throw MismatchedInputException.from(p, java.time.LocalDate.class,
                    "a date must be a string YYYY-MM-DD");
            }
            String text = p.getText().trim();
            try {
                if (ISO.matcher(text).matches()) return java.time.LocalDate.parse(text);
            } catch (java.time.format.DateTimeParseException e) {
                // falls through: reported like any unreadable date, with the value
            }
            throw ctxt.weirdStringException(text, java.time.LocalDate.class, "expected a date (YYYY-MM-DD)");
        }
    }

    private static final class TextDeserializer extends StdScalarDeserializer<String> {
        TextDeserializer() {
            super(String.class);
        }

        @Override
        public String deserialize(JsonParser p, DeserializationContext ctxt) throws IOException {
            String value = StringDeserializer.instance.deserialize(p, ctxt);
            String problem = problem(value);
            if (problem != null) throw new InvalidTextException(p, problem);
            return value;
        }
    }
}
