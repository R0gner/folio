package dev.folio.core.ops;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Describes an operation input field. {@link JsonSchemas} turns it into the JSON Schema that MCP tools
 * and {@code GET /api/v1/operations} publish, so the description lives next to the field it documents.
 * On a REST request or response record it feeds the OpenAPI document ({@code docs/openapi.json}); there
 * {@code allowed} makes a string field an enum (checked on every response while tests run).
 */
@Retention(RetentionPolicy.RUNTIME)
@Target({ElementType.RECORD_COMPONENT, ElementType.FIELD, ElementType.PARAMETER})
public @interface Doc {
    String value() default "";

    boolean required() default false;

    /** Allowed values for a string field. */
    String[] allowed() default {};
}
