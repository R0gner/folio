# ADR 0005: Coded write validation errors and structured warnings

Status: accepted

## Context

User-visible write errors (account lifecycle checks, batch transaction validation) were returned as English
`detail` without an `ErrorCode`, so the web UI fell back to raw English text in German mode. Post-save warnings
were plain English strings, so they could not be translated either.

## Decision

1. Write validation errors use the existing `ErrorCode` + `params` mechanism: stable kebab-case ids in
   `ErrorCode`, `errors.<id>` translations in every locale, English exception `detail` unchanged for agents
   and logs. Duplicate/blocked operations (account/depot/transaction) carry their own codes; malformed write
   body values are `422 invalid-input`; batch validation is `422 batch-validation-failed`.
2. Non-fatal write warnings are structured `WriteWarning` objects `{code, params, message}` (`ChangeModels`,
   `WriteModels`). Codes live in `WarningCode`, translations in `warnings.<id>`, and `message` stays the
   English PP/Folio text for API/MCP clients and logs. The web UI translates `warnings.<code>` and falls back
   to `message`.
3. Account/transaction operations must not throw uncoded `Core*` exceptions (`ArchitectureTest`); low-level
   field validation (`Inputs.required`) stays uncoded for agents. API contract tests pin the write error codes
   and the locale parity test covers every `ErrorCode` and `WarningCode`.

## Consequences

The API warning schema changed from `string[]` to `WriteWarning[]` (OpenAPI and generated TS types updated).
Existing `message` text is preserved, so agent consumers reading `message` do not lose detail.
