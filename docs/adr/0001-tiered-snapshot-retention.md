# ADR 0001: Tiered retention for Pre-Write Snapshot Backups

Status: accepted (issue #1)

## Context

Every structural write takes one fsynced pre-write snapshot in `<dataDir>/backups/<fileId>/`.
Retention was "keep the newest `FOLIO_WRITE_BACKUP_KEEP` (20)". A bulk taxonomy re-classification
(~100 writes in a few minutes) therefore evicted every older restore point within a minute, exactly
when a restore is most likely to be needed. Raising the count only moves the cliff.

## Decision

Keep `keepLast` newest snapshots, plus one anchor per hour (`FOLIO_BACKUP_KEEP_HOURLY`, 48),
per day (`FOLIO_BACKUP_KEEP_DAILY`, 30) and per ISO week (`FOLIO_BACKUP_KEEP_WEEKLY`, 52), counted
over the newest periods *that contain snapshots* (restic semantics). The anchor is the period's
**oldest** snapshot: the state before the first write of that hour/day/week. A burst collapses to
`keepLast` + one "before the burst" anchor, and earlier anchors only age out as new periods with
writes appear, never because of write volume. Worst case ~150 files per portfolio.

Implemented once in `SnapshotRetention` (pure policy) and applied by `PersistenceService.pruneWriteSnapshots`,
so a future shared write kernel or changeset API reuses it unchanged.

## Rejected / deferred

- **Time-window coalescing (skip snapshots during a burst):** every write still needs a snapshot of
  exactly the content it replaces. The failure rollback reloads it, the persistence model checks it
  (invariant I4), and agents restore the returned `backupId` to undo *their own* write (MCP safety
  gate). A shared window snapshot would make that restore silently undo earlier writes, possibly from
  other clients. Tiered retention gives the same long-term thinning without weakening any of this.
- **Batch writes (one snapshot per multi-item change):** the right fix for the cause, but it belongs
  to the shared write kernel / changeset work of the API coverage round, not to retention.
- **Content dedupe, size budget, deltas/journal, pinning:** low value at ~1.3 MB per snapshot; revisit if needed.
- **Merging the daily `.backups/` copies into the tiers:** separate mechanism for quote-refresh saves; left unchanged.
