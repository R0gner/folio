package dev.folio.core.model;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Marks a reference-typed API record component (or a list element type) that is serialized as JSON
 * {@code null}. Unmarked references are never null; boxed numbers and booleans ({@code Double},
 * {@code Integer}, ...) are nullable without it. The OpenAPI document and the generated TypeScript types
 * read it, and the API router asserts it on every response while tests run.
 */
@Retention(RetentionPolicy.RUNTIME)
@Target({ElementType.TYPE_USE, ElementType.RECORD_COMPONENT, ElementType.FIELD, ElementType.PARAMETER, ElementType.METHOD})
public @interface Nullable {}
