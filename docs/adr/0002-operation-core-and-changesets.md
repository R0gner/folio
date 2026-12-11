# ADR 0002: Operation core and changesets for every write

Status: accepted

## Context

Writes covered about 9 of ~45 useful operations on the Portfolio Performance model. Each write
method in `WriteService` and `ImportService` repeated the same ~30-line flow (validate, snapshot,
apply, atomic save, rollback or poison, cache invalidation, audit), MCP tool schemas were
hand-written maps that had drifted from the REST records (e.g. no account retired toggle in MCP),
and an agent that changed 80 securities produced 80 snapshots (issue #1).

## Decision

1. **Every write is an `Operation`** (`core/ops/`): a name such as `account.create`, an input record
   with `@Doc` field descriptions, and `apply(client, input, ctx)` that maps and validates against
   the PP model. Operations never lock, snapshot, save or audit. `OperationCatalog` lists them all.
2. **`MutationExecutor` (`service/`) is the only code that mutates a portfolio file.** It runs a
   changeset (one or more operations, in order, all or nothing):
   - preview: load a throwaway copy of the file (SHA-256-checked against the loaded state), apply
     every change to it. Invalid input fails here, before the live client or disk is touched.
     A dry run returns this preview; there is no second "dry run" code path per operation.
   - if the preview changed nothing (e.g. only duplicates), return without snapshot or save.
   - commit: exactly one pre-write snapshot, apply to the live client, one atomic save; on failure
     restore from that snapshot or poison. The commit protocol is unchanged, so the persistence model
     in `.agents/skills/verify-folio-persistence/` still describes it.
   - one cache invalidation and one audit entry (with the list of operations) per changeset.
3. **Temporary refs**: a change may set `ref: "$name"`; any later string value equal to `$name`
   is replaced by the UUID that change produced. This makes "create account, then a depot that uses
   it as reference account" one atomic changeset.
4. **Transports are thin**: REST `POST /api/v1/files/{id}/changes` + `GET /api/v1/operations`,
   MCP `folio_apply_changes` + `folio_describe_operations`. Schemas are generated from the input
   records (`JsonSchemas`), so they cannot drift. Resource-style REST routes and MCP tools that
   already existed stay and delegate to the same operations; new convenience tools reuse
   `opToolSchema` and a test asserts they expose every input field.
5. Changeset inputs are deserialized strictly (unknown fields are a 422), so agents learn about
   typos instead of silently losing data.

## Consequences

- A preview costs one load of the file (~0.1–0.5 s for real files); every commit pays it once too.
  In exchange invalid changesets never touch the live client and no-op writes take no snapshot.
- New operations need no persistence code and are reachable from REST and MCP immediately.
- A CLI, if ever needed, is a client of `/changes` and `/operations`; nothing in the core assumes HTTP.
- Issue #1: a batch of N changes is one snapshot and one audit entry; no-op commits take none.

## Note: headless SWT colour classes

PP core's taxonomy templates and category colours call `ColorConversion`, which needs
`org.eclipse.swt.graphics.RGB`/`RGBA`. Folio runs without SWT, so `backend/src/main/java/org/eclipse/swt/graphics/`
holds minimal stand-ins with the same public shape (fields, HSB conversion). Nothing else from SWT is used.
