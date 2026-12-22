---
name: verify-folio-persistence
description: "Formal exhaustive state-space verification of Folio's file persistence, optimistic locking, pre-write snapshot backups, restore, crash recovery, and file-watcher reload protocol. Use whenever modifying PersistenceService, PortfolioRegistry, ManagedPortfolio, MutationExecutor (the single write path), or QuoteUpdateService."
---

# Verify Folio Persistence

An exhaustive, deterministic, zero-dependency BFS state-space model checker (Node 22+) for Folio's atomic persistence protocol across concurrent external edits (Portfolio Performance Desktop / sync clients), the `WatchService` reload thread, I/O failures, and sudden process crashes / power loss.

Checker script: `.agents/skills/verify-folio-persistence/scripts/check-persistence.mjs`

## Properties Checked

1. **I1 — No Lost External Edit:** An external modification on disk is never silently replaced or deleted by a Folio save, backup restore, or file delete.
   *Harm prevented:* User changes saved in Portfolio Performance Desktop are silently overwritten or deleted by Folio.
2. **I2 — No Corrupt Disk File:** A process crash or power loss at any point leaves the live portfolio file holding either the exact old valid content, the exact new valid content, or cleanly removed, never a torn/unflushed file.
   *Harm prevented:* Power loss during a save corrupts the user's portfolio file.
3. **I3 — Memory/Disk Consistency:** Whenever the write lock is free and a portfolio is healthy (not poisoned), the live `Client` holds no uncommitted (ghost) mutations from a failed write, Folio's recorded fingerprint matches the content the `Client` represents, and a stale `ENTRY_DELETE` watch event never evicts a newly recreated file.
   *Harm prevented:* Subsequent reads serve phantom transactions/quotes, subsequent writes pass the optimistic guard against an unseen external edit, or a rapid delete→recreate vanishes from the registry.
4. **I4 — Pre-Write Snapshot Guarantee:** Every committed structural mutation (every changeset committed by `MutationExecutor.execute`, which serves `POST /changes`, all resource-style write routes, MCP write tools and imports, plus `POST /backups/{id}/restore`) and every `DELETE /files/{id}` with `deleteBackups=false` is preceded by a durable (`fsync`ed) snapshot of the exact live file content being replaced or removed.
   *Harm prevented:* A structural write or backup-preserving file deletion cannot be rolled back cleanly after a mistake or crash.
5. **I5 — Restore Source Survives:** `restoreBackup` never loses the backup file it is restoring to its own pre-restore snapshot pruning (even when `FOLIO_WRITE_BACKUP_KEEP=1`).
   *Harm prevented:* Restoring the oldest retained backup fails with `NoSuchFileException` after already creating a pre-restore snapshot.

## One-Command Invocation

Run from the repository root:

```bash
# 1. Verify the current protocol model (default bounds: ~1s, 96k states)
node .agents/skills/verify-folio-persistence/scripts/check-persistence.mjs

# 2. Prove the checker still catches every modeled protocol regression (including the v0.2.0 pre-audit baseline)
node .agents/skills/verify-folio-persistence/scripts/check-persistence.mjs --self-test
```

Useful options:
- `--break=<flag>` — disable one protocol guarantee and print the shortest plain-English counterexample trace (list all flags with `--list-breaks`).
- `--variant=pre-audit` — run against the pre-audit v0.2.0 protocol (fails in 4 steps).
- `--ops=3 --ext=2` — deeper bound check (~8s, ~724k states, max depth 44).
- `--keep=1` — stress-test `FOLIO_WRITE_BACKUP_KEEP=1`.

`prune` models only the `keepLast` floor of `SnapshotRetention` (newest N + protected restore source). The hourly/daily/weekly anchors only ever retain *more* snapshots, so the floor is the worst case for I4/I5 and the model stays sound without modeling time.

## Coverage Record

**Sync base commit:** `35a9129` + safe file deletion (`DELETE /api/v1/files/{id}`) & `WatchService` delete→recreate race fix (`deleteGuard`, `deleteSnapshot`, `watcherCheckExists` added).
*(Move this sync commit forward only after confirming that `check-persistence.mjs` still accurately describes every listed function at the new commit and `--self-test` passes.)*

| File | Covered Functions | Modeled Guarantees (`FLAGS`) |
|---|---|---|
| `backend/src/main/java/dev/folio/service/PersistenceService.java` | `saveAtomically`, `createPreWriteSnapshot`, `restoreBackup`, `deleteFile`, `verifyOptimisticGuard`, `verifyOptimisticGuardForDelete`, `pruneWriteSnapshots` (+ `SnapshotRetention.selectKept`), `fsyncFile`, `fsyncDirectory`, `moveAtomically` | `guard`, `guardAtMove`, `missingIsConflict`, `fsyncTmp`, `hashFromTmp`, `fsyncSnapshot`, `snapshotIsLoaded`, `restoreCopyFirst`, `deleteGuard`, `deleteSnapshot` |
| `backend/src/main/java/dev/folio/service/MutationExecutor.java` | `execute` (commit: snapshot -> apply to live Client -> `saveAtomically` -> `rollbackFromSnapshotOrPoison`), `WorkingCopies.load` (read-only preview, no disk writes; also the copy for live quotes, which is never saved, ADR 0008). Not modeled: a commit that turns out a no-op, or a rolled-back failed save, deletes its own snapshot via `PersistenceService.discardSnapshotIfUnchanged` only while the live file still equals it byte for byte; it never replaces the live file, so I1-I5 are unaffected | `snapshotIsLoaded` (rollback source), `rollbackFallback` |
| `backend/src/main/java/dev/folio/service/WriteService.java` | `restoreBackup`, `deleteFile`, `createFile` (recreate after delete). All other writes to existing files delegate to `MutationExecutor` | `restoreCopyFirst`, `deleteGuard`, `deleteSnapshot` |
| `backend/src/main/java/dev/folio/service/QuoteUpdateService.java` | `refreshWithoutSnapshot` (the nightly refresh, and the first quotes of a security created from the search: the model's `QUOTE` op; the quotes are downloaded before the write lock is taken), `rollbackFromDiskOrPoison`. A manual `refreshFile` runs as a `MutationExecutor` changeset (the model's `WRITE` op, #125) | `quoteRollback`, `reloadHashFirst`, `parseMatchesHash`, `rollbackFallback` |
| `backend/src/main/java/dev/folio/service/PortfolioRegistry.java` | `loadOrReloadFile`, `scheduleDebouncedEvent`, `removeFile`, `unregisterUnderWriteLock`, `readLocked`, `writeLocked` | `watcherLocked`, `watcherCheckExists`, `reloadHashFirst`, `parseMatchesHash`, `rollbackFallback` (poisoned 503 gate). Not modeled: a reload whose parse fails only marks the file unreadable (notice + `file-unreadable` 409, #224); state and disk stay as they were. Not modeled either: a password changed outside Folio unregisters the file under its write lock and opens it anew (ADR 0010), the same step as an external delete and recreate; the disk is only read |
| `backend/src/main/java/dev/folio/service/ManagedPortfolio.java` | `updateState`, `rollbackState`, `markSaved`, `markDeleted`, `adoptMtime` (same SHA, new mtime: the model's fingerprint is the content token, so it is a no-op there), `poison`, `isPoisoned` | `I3` state tracking, deletion & poisoning |

Check whether a change touches covered code:
```bash
git diff --name-only <sync-commit>..HEAD -- \
  backend/src/main/java/dev/folio/service/PersistenceService.java \
  backend/src/main/java/dev/folio/service/MutationExecutor.java \
  backend/src/main/java/dev/folio/service/WriteService.java \
  backend/src/main/java/dev/folio/service/QuoteUpdateService.java \
  backend/src/main/java/dev/folio/service/PortfolioRegistry.java \
  backend/src/main/java/dev/folio/service/ManagedPortfolio.java
```

## Interpreting Results & Maintaining the Model

- **When a check fails:** Read the numbered counterexample trace step by step against the real Java methods in the Coverage Record.
  - **Real bug:** Every step in the trace is possible in the actual Java code (same lock scope, same call order, same error handling). Fix the Java code and add a JUnit 5 regression test in `AuditRegressionTest.java` / `PersistenceAndConcurrencyTest.java`.
  - **Modeling drift:** The Java code intentionally changed its step order or guarantee (e.g., a new save path or lock strategy) so a trace step no longer matches the code. Update the transition relation and `FLAGS`/`CODE` in `check-persistence.mjs` to match the real code, run `--self-test` to verify the updated model still catches regressions, and update the Coverage Record + sync commit here.
- **Never weaken an invariant (`I1`–`I5`)** to make a failing check pass without explicit architectural approval.

## Settings documents (`check-settings.mjs`)

A second, small checker models `SettingsStore.update` (accounting rules, quote source state, error log; ADR 0003):
two writers, each one revision-based write that may fail validation, at most one crash, every interleaving
(~160 states, instant). `--self-test` runs the clean model and fails unless every `--break=<flag>` is caught.

- **S1 — No torn settings file:** a crash leaves the old or the new document, never a half-written one (`fsyncTmp`).
- **S2 — No lost acknowledged write:** every write answered 200 stays in the history of the stored document;
  a write based on an older revision (API: a stale `expectedVersion`, 409 `rules-changed` / `keys-changed`) is refused (`lock`, `revisionCheck`, `dirFsyncBeforeAck`).
- **S3 — Rejected writes leave no trace:** a change that fails validation never reaches the in-memory state,
  and memory equals disk whenever no write is in flight (`copyOnWrite`).

Covered code: `backend/src/main/java/dev/folio/service/SettingsStore.java` (`update`, `writeAtomically`,
`requireRevision`). Not modeled: writers without a revision (last write wins by design), the shared `.tmp` name
(safe only because of `lock`), and reads of the rules from two documents (file, then global; serialized by
`AccountingRulesService.saveRules`).

```bash
node .agents/skills/verify-folio-persistence/scripts/check-settings.mjs --self-test
node .agents/skills/verify-folio-persistence/scripts/check-settings.mjs --break=revisionCheck   # shortest trace
```

## Scope & Bounds

- **Default bounds:** `ops=2` Folio operations (`WRITE`, `QUOTE`, `RESTORE`, `DELETE`, `CREATE` after delete), `ext=2` external filesystem actions (atomic PP Desktop save, half-written in-place save, or external delete/rename), `keep=2` retained snapshots, up to `1` sudden crash/power loss, up to `1` disk I/O failure.
- **What this check does NOT cover:**
  - OS/kernel-level non-atomic rename races *within* the `verifyOptimisticGuard -> Files.move` microsecond window (Linux `rename(2)` has no conditional compare-and-swap on file content without `flock`/advisory locking, which PP Desktop does not acquire).
  - Filesystems that ignore `FileChannel.force(true)` or do not support `ATOMIC_MOVE`.
  - Portfolio Performance XML/binary parsing bugs, HTTP authentication/CORS, or financial calculation accuracy (covered by `WriteApiAndSafetyTest.java`, `AuditRegressionTest.java`, and `PortfolioCalculationTest.java`).
