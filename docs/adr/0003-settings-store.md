# ADR 0003: One write path for settings documents

Status: accepted

## Context

Portfolio files are written only by `MutationExecutor` (ADR 0002). Everything else Folio stores beside them
(accounting rules per file or global, quote source keys and PP login state in `quote-sources/state.json`, the
error log) was written by each service on its own: three copies of temp file + move, one without fsync, none
with a revision. Two tabs editing the rules silently lost the first save (#317); a key request with one bad
entry applied the good ones in memory (#343, fixed by hand, but the pattern stayed).

## Decision

1. **`service/SettingsStore` is the only code that writes a settings document.** `update(expectedRevision,
   change)` runs under a per-document lock: read the file, check the revision, apply `change` to that fresh
   copy (a change that throws writes nothing), replace the file atomically (temp file, fsync, atomic move,
   directory fsync), then run a commit hook (e.g. hand keys to PP core) before the lock is released.
   `ArchitectureTest.rawFileWritesOnlyInKnownClasses` allows raw writes only in `PersistenceService`,
   `SettingsStore` and a short list of temp/log writers.
2. **Revisions are opaque strings returned on every read.** A document's revision is a hash of its bytes, so
   an edit on disk is a conflict too, and no counter needs storing. Where one file holds independent parts
   (keys of several quote sources), each part has its own revision (a counter in the file) so editing one
   source never conflicts with another or with background state (last refresh failures, login checks).
3. **Revisions are optional on input.** A write with a stale revision answers `409` (`conflict` problem, one
   code per document kind, `params.version` = current); a write without one replaces what is stored, as
   before, still atomic and serialized.
4. **Public names follow #447.** The API calls the revision `version` on reads and `expectedVersion` on writes
   (REST body, MCP argument; `?expectedVersion=` on `DELETE /quote-sources/{id}/keys`). Each store names its
   conflict code: `rules-changed` for accounting rules (`default` is the starter template's version),
   `keys-changed` for a quote source's keys. There is no `ETag` / `If-Match` variant: one mechanism only.

## Consequences

- An edit form sends the version it loaded, keeps it with an unsaved draft, and offers a reload on 409
  (docs/form-checklist.md).
- In-memory state of a service is replaced, never changed, after a successful save, so readers need no lock.
- `verify-folio-persistence/scripts/check-settings.mjs` model-checks the update protocol (two writers, one
  crash); `SettingsStoreTest` checks the code against a model of two editors and with concurrent writers.
