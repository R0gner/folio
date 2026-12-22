#!/usr/bin/env node
// Exhaustive explicit-state model checker for Folio's file persistence protocol.
// Zero dependencies, deterministic (BFS => shortest counterexample). Node >= 20.
//
// Models the atomic steps of:
//   PersistenceService.saveAtomically / createPreWriteSnapshot / restoreBackup / deleteFile / verifyOptimisticGuard
//   MutationExecutor.execute (commit of every changeset; the preview on a copy only reads the file)
//   MutationExecutor.rollbackFromSnapshotOrPoison (rollback on failed write)
//   QuoteUpdateService.refreshWithoutSnapshot (non-structural save) / rollbackFromDiskOrPoison
//   WriteService.createFile / deleteFile (including delete -> immediate recreate)
//   PortfolioRegistry.loadOrReloadFile / watcher debounce task / removeFile / unregisterUnderWriteLock
// A file read is one atomic step; two reads of the same file (hash, then parse) are two steps.
// interleaved with a concurrent external editor (PP Desktop), a Folio process crash, and an IO failure.
//
// Usage:
//   node check-persistence.mjs                      # check the model of the code as it is (CODE flags)
//   node check-persistence.mjs --variant=pre-audit  # the v0.2.0 code before the audit fixes (expected FAIL)
//   node check-persistence.mjs --break=<flag>       # flip one protocol guarantee off (expected FAIL)
//   node check-persistence.mjs --self-test          # clean model passes AND every --break fails
//   node check-persistence.mjs --list-breaks
//   Bounds: --ops=N (Folio ops, default 2) --ext=N (external actions, default 2) --keep=N (FOLIO_WRITE_BACKUP_KEEP, default 2)
//           --no-crash --no-io-fail

// ---------------------------------------------------------------------------------------------
// Protocol flags. Each flag = one concrete code-level guarantee. `true` = guarantee present.
// ---------------------------------------------------------------------------------------------
const FLAGS = {
  guard:             'verifyOptimisticGuard compares disk mtime+SHA-256 with the loaded fingerprint before writing',
  guardAtMove:       'the optimistic guard is re-run immediately before Files.move (no serialize/fsync/PP-load in between)',
  missingIsConflict: 'a missing target file is treated as an external modification (409), not as "OK to write"',
  fsyncTmp:          'the sibling .tmp file is fsynced (FileChannel.force) before the atomic move',
  hashFromTmp:       'the new loaded fingerprint (mtime+SHA) is computed from the fsynced .tmp BEFORE the move, not re-read from the target after it',
  fsyncSnapshot:     'the pre-write snapshot is fsynced before the atomic replace of the live file',
  restoreCopyFirst:  'restoreBackup copies the backup into its .tmp before taking (and pruning for) the pre-restore snapshot',
  reloadHashFirst:   'reloads (watcher, quote rollback) hash the file before parsing it (fingerprint can never be newer than the parsed Client)',
  parseMatchesHash:  'reloads (watcher, quote rollback) hash the file again after parsing it and drop the parse when the SHA changed (the parse may be newer than the fingerprint)',
  snapshotIsLoaded:  'createPreWriteSnapshot refuses (409) when the copied snapshot is not exactly the loaded content, so a write rollback from it restores the loaded state',
  rollbackFallback:  'if a rollback cannot load a clean Client (snapshot or file unreadable), the portfolio is poisoned (503) instead of serving the mutated Client',
  quoteRollback:      'QuoteUpdateService.refreshWithoutSnapshot rolls back the in-memory Client when its save fails',
  watcherLocked:      'the watcher computes the disk fingerprint and parses the file under the write lock, from the same bytes',
  deleteGuard:        'deleteFile verifies the optimistic guard before taking a pre-delete snapshot or unlinking the live file',
  deleteSnapshot:     'deleteFile(deleteBackups=false) creates and fsyncs a final pre-delete snapshot of the live file before unlinking it',
  watcherCheckExists: 'the watcher debounced task checks !Files.exists(path) instead of blindly removing on ENTRY_DELETE (delete -> recreate race)',
};

// Model of the code as it currently is. Update together with the coverage record in SKILL.md.
const CODE = Object.fromEntries(Object.keys(FLAGS).map((k) => [k, true]));

// The v0.2.0 working tree as first audited (findings #1-#8 of board post #156).
const PRE_AUDIT = {
  guard: true, guardAtMove: false, missingIsConflict: false, fsyncTmp: true, hashFromTmp: false,
  fsyncSnapshot: false, restoreCopyFirst: false, reloadHashFirst: false, parseMatchesHash: false, snapshotIsLoaded: false,
  rollbackFallback: false,
  quoteRollback: false, watcherLocked: false,
  deleteGuard: true, deleteSnapshot: true, watcherCheckExists: false,
};

// ---------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
const BOUNDS = {
  ops: Number(args.ops ?? 2),
  ext: Number(args.ext ?? 2),
  keep: Number(args.keep ?? 2),
  crash: !args['no-crash'],
  ioFail: !args['no-io-fail'],
};

// ---------------------------------------------------------------------------------------------
// State
//   toks[]  content table: {kind: ok|extPartial|crashPartial|missing, ext: bitmask of external edits in its history}
//           A token id doubles as the file's SHA-256 (same id <=> same bytes).
//   disk    token id of the live portfolio file; diskDur = durable on stable storage
//   tmp     {tok, dur} sibling .tmp (Folio thread only)
//   snaps   [{tok, dur, id}] <dataDir>/backups/<fileId>/ oldest -> newest
//   mem     {reg, base, loaded, dirty}: base = content the live Client represents, loaded = fingerprint Folio
//           believes is on disk, dirty = Client holds uncommitted mutations
//   lock    null | 'F' (request thread) | 'W' (watcher)
//   f       Folio request thread {op, pc, ...locals} | null
//   w       watcher {pc, fp} | null ; evt = a watch event is pending (debounced/coalesced)
// ---------------------------------------------------------------------------------------------
function initialState() {
  return {
    toks: [
      { kind: 'ok', ext: 0, name: 'v0' },     // 0: live file as loaded at startup
      { kind: 'ok', ext: 0, name: 'bkA' },    // 1: older backup A
      { kind: 'ok', ext: 0, name: 'bkB' },    // 2: older backup B
    ],
    disk: 0, diskDur: true,
    tmp: null,
    snaps: [{ tok: 1, dur: true, id: 'A' }, { tok: 2, dur: true, id: 'B' }],
    snapSeq: 0,
    mem: { reg: true, base: 0, loaded: 0, dirty: false },
    lock: null, f: null, w: null, evt: null,
    ext: 0, extPartial: false, crashed: false, ioFails: 0, ops: 0,
  };
}

const clone = (s) => JSON.parse(JSON.stringify(s));
const key = (s) => JSON.stringify(s);
const tokName = (s, t) => {
  const k = s.toks[t];
  return k.name;
};

function newTok(s, kind, ext, name) {
  s.toks.push({ kind, ext, name });
  return s.toks.length - 1;
}

class Violation extends Error {
  constructor(inv, detail) { super(detail); this.inv = inv; }
}

const INVARIANTS = {
  I1: ['No Lost External Edit', 'An external modification on disk is never silently replaced or deleted by Folio.'],
  I2: ['No Corrupt Disk File', 'A crash at any point leaves the live file holding exactly the old valid content, the new valid content, or cleanly removed.'],
  I3: ['Memory/Disk Consistency', 'Whenever the write lock is free, the live Client holds no uncommitted (ghost) mutation, Folio\'s recorded fingerprint matches the Client, and a stale ENTRY_DELETE never evicts a live recreated file.'],
  I4: ['Pre-Write Snapshot Guarantee', 'Every structural replace of the live file (and DELETE with deleteBackups=false) is preceded by a durable (fsynced) snapshot of exactly the content being replaced or removed.'],
  I5: ['Restore Source Survives', 'restoreBackup never loses the backup it is restoring to its own pre-restore snapshot pruning.'],
};

// ---------------------------------------------------------------------------------------------
// Transition relation
// ---------------------------------------------------------------------------------------------
function successors(s, F) {
  const out = [];
  const step = (actor, text, mut) => {
    const n = clone(s);
    try {
      mut(n);
      out.push({ actor, text, state: n });
    } catch (e) {
      if (e instanceof Violation) out.push({ actor, text, state: n, violation: e });
      else throw e;
    }
  };
  if (s.crashed) return out;

  // Guard semantics: returns true if writing may proceed.
  const guardOk = (n) => {
    if (!F.guard) return true;
    const t = n.toks[n.disk];
    if (t.kind === 'missing') return !F.missingIsConflict;
    return n.disk === n.mem.loaded;
  };

  const changeDisk = (n, tok, dur, kind = 'modify') => {
    n.disk = tok; n.diskDur = dur; n.evt = kind;
  };

  // Folio's atomic replace of the live file (Files.move ATOMIC_MOVE). Checks I1 and (structural) I4.
  const folioRename = (n, structural) => {
    const replaced = n.disk;
    const lost = n.toks[replaced].ext & ~n.toks[n.mem.base].ext;
    const tmp = n.tmp;
    changeDisk(n, tmp.tok, tmp.dur);
    n.tmp = null;
    if (lost) {
      throw new Violation('I1', `Folio replaced ${tokName(n, replaced)} (containing external edit(s) the live Client never saw) with ${tokName(n, tmp.tok)}.`);
    }
    if (structural && !n.snaps.some((x) => x.tok === replaced && x.dur)) {
      throw new Violation('I4', `Folio replaced ${tokName(n, replaced)} but no fsynced snapshot of exactly that content exists.`);
    }
  };

  const release = (n) => { n.f = null; n.lock = null; };
  const prune = (n) => { while (n.snaps.length > BOUNDS.keep) n.snaps.shift(); };

  // ---------------- Folio request thread ----------------
  if (s.f === null) {
    if (s.ops < BOUNDS.ops && s.mem.reg && s.lock === null) {
      step('Folio', 'a changeset commit (MutationExecutor.execute) acquires the write lock', (n) => {
        n.ops++; n.lock = 'F'; n.f = { op: 'WRITE', pc: 'snapGuard' };
      });
      step('Folio', 'the nightly quote refresh (QuoteUpdateService.refreshWithoutSnapshot) acquires the write lock', (n) => {
        n.ops++; n.lock = 'F'; n.f = { op: 'QUOTE', pc: 'qMutate' };
      });
      for (const sn of s.snaps) {
        if (s.toks[sn.tok].kind !== 'ok') continue;
        step('Folio', `POST /backups/${sn.id}/restore (WriteService.restoreBackup) acquires the write lock`, (n) => {
          n.ops++; n.lock = 'F';
          n.f = { op: 'RESTORE', b: sn.id, bTok: sn.tok, pc: F.restoreCopyFirst ? 'rCopy' : 'rSnapGuard' };
        });
      }
      step('Folio', 'DELETE /files/{id} (deleteBackups=false) acquires the write lock', (n) => {
        n.ops++; n.lock = 'F';
        n.f = { op: 'DELETE', delBackups: false, pc: F.deleteGuard ? 'dGuard' : (F.deleteSnapshot ? 'dSnapCopy' : 'dUnlink') };
      });
      step('Folio', 'DELETE /files/{id} (deleteBackups=true) acquires the write lock', (n) => {
        n.ops++; n.lock = 'F';
        n.f = { op: 'DELETE', delBackups: true, pc: F.deleteGuard ? 'dGuard' : 'dUnlink' };
      });
    } else if (s.ops < BOUNDS.ops && !s.mem.reg && s.lock === null && s.toks[s.disk].kind === 'missing') {
      // Immediate recreate of the same filename after DELETE (even while a delayed ENTRY_DELETE event is queued).
      step('Folio', 'POST /files (WriteService.createFile) creates and registers a fresh file at the same path', (n) => {
        n.ops++;
        const t = newTok(n, 'ok', 0, 'new' + n.toks.length);
        n.disk = t;
        n.diskDur = true;
        n.mem = { reg: true, base: t, loaded: t, dirty: false };
      });
    }
  } else {
    const f = s.f;
    const failNoMutation = (why) => (n) => { n.tmp = null; release(n); n.lastError = why; };
    switch (f.pc) {
      // ----- createPreWriteSnapshot (WRITE + RESTORE) -----
      case 'snapGuard':
      case 'rSnapGuard': {
        const next = f.pc === 'snapGuard' ? 'snapCopy' : 'rSnapCopy';
        if (guardOk(s)) {
          step('Folio', 'createPreWriteSnapshot: verifyOptimisticGuard passes', (n) => { n.f.pc = next; });
        } else {
          step('Folio', 'createPreWriteSnapshot: verifyOptimisticGuard detects an external change -> 409, nothing mutated', failNoMutation('409'));
        }
        break;
      }
      case 'snapCopy':
      case 'rSnapCopy': {
        const restore = f.pc === 'rSnapCopy';
        if (s.toks[s.disk].kind === 'missing') {
          step('Folio', 'createPreWriteSnapshot: Files.copy(target) fails (file missing) -> 500, nothing mutated', failNoMutation('500'));
          break;
        }
        step('Folio', `createPreWriteSnapshot: Files.copy(target -> backups/S${s.snapSeq + 1}) copies ${tokName(s, s.disk)}` +
          (F.fsyncSnapshot ? '' : ' (no fsync) and prunes to FOLIO_WRITE_BACKUP_KEEP'), (n) => {
          n.snapSeq++;
          n.snaps.push({ tok: n.disk, dur: false, id: 'S' + n.snapSeq });
          n.f.snapTok = n.disk;
          if (F.fsyncSnapshot) {
            n.f.pc = restore ? 'rSnapFsync' : 'snapFsync';
          } else {
            prune(n);
            n.f.pc = restore ? (F.restoreCopyFirst ? 'rLoad' : 'rCopy') : 'mutate';
          }
        });
        break;
      }
      case 'snapFsync':
      case 'rSnapFsync': {
        const restore = f.pc === 'rSnapFsync';
        if (F.snapshotIsLoaded && f.snapTok !== s.mem.loaded) {
          step('Folio', `createPreWriteSnapshot: the copy holds ${tokName(s, f.snapTok)}, not the loaded content -> deletes it, 409, nothing mutated`, (n) => {
            n.snaps.pop(); failNoMutation('409')(n);
          });
          break;
        }
        step('Folio', 'createPreWriteSnapshot: fsyncs the snapshot and prunes to FOLIO_WRITE_BACKUP_KEEP', (n) => {
          n.snaps[n.snaps.length - 1].dur = true;
          prune(n);
          n.f.pc = restore ? (F.restoreCopyFirst ? 'rLoad' : 'rCopy') : 'mutate';
        });
        break;
      }
      // ----- WRITE: mutate live Client, then saveAtomically(managed, false) -----
      case 'mutate':
        step('Folio', 'MutationExecutor.run applies the operations to the live Client', (n) => {
          n.mem.dirty = true; n.f.prevLoaded = n.mem.loaded; n.f.pc = 'saveGuard';
        });
        break;
      case 'qMutate':
        step('Folio', 'QuoteRefresh.store mutates the live Client (new prices)', (n) => {
          n.mem.dirty = true; n.f.prevLoaded = n.mem.loaded; n.f.pc = 'saveGuard';
        });
        break;
      case 'saveGuard':
        if (guardOk(s)) {
          step('Folio', 'saveAtomically: verifyOptimisticGuard passes', (n) => { n.f.pc = 'serialize'; });
        } else {
          step('Folio', 'saveAtomically: verifyOptimisticGuard detects an external change -> throws 409', (n) => { n.f.pc = 'fail'; });
        }
        break;
      case 'serialize':
        step('Folio', 'saveAtomically: adapter.save(Client -> .tmp) writes the new file', (n) => {
          const t = newTok(n, 'ok', n.toks[n.mem.base].ext, 'folio' + n.toks.length);
          n.tmp = { tok: t, dur: false };
          n.f.newTok = t;
          n.f.pc = F.fsyncTmp ? 'fsyncTmp' : 'preMove';
        });
        if (BOUNDS.ioFail && s.ioFails < 1) {
          step('Folio', 'saveAtomically: adapter.save throws IOException (disk full)', (n) => {
            n.ioFails++; n.f.pc = 'fail';
          });
        }
        break;
      case 'fsyncTmp':
        step('Folio', 'saveAtomically: FileChannel.force(true) on .tmp', (n) => {
          n.tmp.dur = true; n.f.pc = 'preMove';
        });
        break;
      case 'preMove': {
        const structural = f.op !== 'QUOTE';
        if (F.guardAtMove) {
          if (guardOk(s)) {
            step('Folio', 'saveAtomically: re-verifies the guard and Files.move(.tmp -> target, ATOMIC_MOVE)', (n) => {
              if (F.hashFromTmp) n.f.fp = n.tmp.tok;
              folioRename(n, structural);
              n.f.pc = F.hashFromTmp ? 'markSaved' : 'fpTarget';
            });
          } else {
            step('Folio', 'saveAtomically: guard re-check right before the move detects an external change -> throws 409', (n) => { n.f.pc = 'fail'; });
          }
        } else {
          step('Folio', 'saveAtomically: Files.move(.tmp -> target, ATOMIC_MOVE) without re-checking the guard', (n) => {
            if (F.hashFromTmp) n.f.fp = n.tmp.tok;
            folioRename(n, structural);
            n.f.pc = F.hashFromTmp ? 'markSaved' : 'fpTarget';
          });
        }
        break;
      }
      case 'fpTarget':
        step('Folio', `saveAtomically: reads mtime+SHA of the target after the move (sees ${tokName(s, s.disk)})`, (n) => {
          n.f.fp = n.disk; n.f.pc = 'markSaved';
        });
        break;
      case 'markSaved':
        step('Folio', `managed.markSaved(fingerprint=${tokName(s, f.fp)}); audit append; write lock released`, (n) => {
          n.mem.base = n.f.newTok; n.mem.loaded = n.f.fp; n.mem.dirty = false;
          release(n);
        });
        break;
      case 'fail': {
        // finally { deleteIfExists(tmp) }, then WRITE: rollbackFromSnapshotOrPoison, QUOTE: rollbackFromDiskOrPoison
        if (f.op === 'WRITE') {
          if (s.toks[f.snapTok].kind === 'ok') {
            step('Folio', `rollbackFromSnapshotOrPoison: parses snapshot ${tokName(s, f.snapTok)}, rollbackState(fingerprint=${tokName(s, f.prevLoaded)}); write lock released`, (n) => {
              n.mem.base = n.f.snapTok; n.mem.loaded = n.f.prevLoaded; n.mem.dirty = false; n.tmp = null; release(n);
            });
          } else {
            rollbackFailure(s, F, step, `rollbackFromSnapshotOrPoison: parse of snapshot ${tokName(s, f.snapTok)} fails`);
          }
        } else if (!F.quoteRollback) {
          step('Folio', 'refreshWithoutSnapshot propagates the save error; write lock released WITHOUT rolling back the Client', (n) => {
            n.tmp = null; release(n);
          });
        } else if (F.reloadHashFirst) {
          step('Folio', `rollbackFromDiskOrPoison: reads mtime+SHA of the target (${tokName(s, s.disk)})`, (n) => {
            n.tmp = null;
            if (n.toks[n.disk].kind === 'missing') { n.f.pc = 'rbGone'; return; }
            n.f.fp = n.disk; n.f.pc = 'rbParse';
          });
        } else {
          step('Folio', 'rollbackFromDiskOrPoison: adapter.load(target) re-parses the live file', (n) => {
            n.tmp = null; n.f.pc = 'rbLoad';
          });
        }
        break;
      }
      case 'rbGone':
        rollbackFailure(s, F, step, 'rollbackFromDiskOrPoison: the target is missing');
        break;
      case 'rbParse':
        if (s.toks[s.disk].kind === 'ok' && F.parseMatchesHash) {
          step('Folio', `rollbackFromDiskOrPoison: adapter.load parses ${tokName(s, s.disk)}`, (n) => {
            n.f.parsed = n.disk; n.f.pc = 'rbRehash';
          });
        } else if (s.toks[s.disk].kind === 'ok') {
          step('Folio', `rollbackFromDiskOrPoison: adapter.load parses ${tokName(s, s.disk)}; rollbackState(fingerprint=${tokName(s, f.fp)}); write lock released`, (n) => {
            n.mem.base = n.disk; n.mem.loaded = n.f.fp; n.mem.dirty = false; release(n);
          });
        } else {
          rollbackFailure(s, F, step, `rollbackFromDiskOrPoison: parse of ${tokName(s, s.disk)} fails`);
        }
        break;
      case 'rbLoad':
        if (s.toks[s.disk].kind === 'ok') {
          step('Folio', `rollbackFromDiskOrPoison: parse succeeds (${tokName(s, s.disk)})`, (n) => { n.f.rbTok = n.disk; n.f.pc = 'rbHash'; });
        } else {
          rollbackFailure(s, F, step, `rollbackFromDiskOrPoison: parse of ${tokName(s, s.disk)} fails`);
        }
        break;
      case 'rbHash':
        if (s.toks[s.disk].kind === 'missing') {
          rollbackFailure(s, F, step, 'rollbackFromDiskOrPoison: getLastModifiedTime fails (file missing)');
        } else {
          step('Folio', `rollbackFromDiskOrPoison: reads mtime+SHA (${tokName(s, s.disk)}) and calls rollbackState; write lock released`, (n) => {
            n.mem.base = n.f.rbTok; n.mem.loaded = n.disk; n.mem.dirty = false; release(n);
          });
        }
        break;
      case 'rbRehash':
        if (s.disk === f.fp) {
          step('Folio', `rollbackFromDiskOrPoison: SHA unchanged after parsing; rollbackState(fingerprint=${tokName(s, f.fp)}); write lock released`, (n) => {
            n.mem.base = n.f.parsed; n.mem.loaded = n.f.fp; n.mem.dirty = false; release(n);
          });
        } else {
          rollbackFailure(s, F, step, `rollbackFromDiskOrPoison: the file changed while parsing (now ${tokName(s, s.disk)})`);
        }
        break;
      // ----- RESTORE -----
      case 'rCopy': {
        const exists = s.snaps.some((x) => x.id === f.b);
        if (!exists) {
          step('Folio', `restoreBackup: Files.copy(backups/${f.b} -> .restore.tmp) fails: the backup was pruned by this restore's own pre-restore snapshot -> 500`, (n) => {
            n.tmp = null; release(n);
            throw new Violation('I5', `Restoring backup ${f.b} failed because createPreWriteSnapshot pruned it.`);
          });
        } else {
          step('Folio', `restoreBackup: Files.copy(backups/${f.b} -> .restore.tmp) + fsync`, (n) => {
            n.tmp = { tok: n.f.bTok, dur: true };
            n.f.pc = F.restoreCopyFirst ? 'rSnapGuard' : 'rLoad';
          });
        }
        break;
      }
      case 'rLoad':
        step('Folio', 'restoreBackup: adapter.load(.restore.tmp) validates the backup parses', (n) => { n.f.pc = 'rMove'; });
        break;
      case 'rMove':
        if (F.guardAtMove) {
          if (guardOk(s)) {
            step('Folio', 'restoreBackup: re-verifies the guard and Files.move(.restore.tmp -> target, ATOMIC_MOVE)', (n) => {
              if (F.hashFromTmp) n.f.fp = n.tmp.tok;
              folioRename(n, true);
              n.f.pc = F.hashFromTmp ? 'rUpdate' : 'rFpTarget';
            });
          } else {
            step('Folio', 'restoreBackup: guard re-check right before the move detects an external change -> 409, nothing mutated', failNoMutation('409'));
          }
        } else {
          step('Folio', 'restoreBackup: Files.move(.restore.tmp -> target, ATOMIC_MOVE) without re-checking the guard', (n) => {
            if (F.hashFromTmp) n.f.fp = n.tmp.tok;
            folioRename(n, true);
            n.f.pc = F.hashFromTmp ? 'rUpdate' : 'rFpTarget';
          });
        }
        break;
      case 'rFpTarget':
        step('Folio', `restoreBackup: reads mtime+SHA of the target after the move (sees ${tokName(s, s.disk)})`, (n) => {
          n.f.fp = n.disk; n.f.pc = 'rUpdate';
        });
        break;
      case 'rUpdate':
        step('Folio', `restoreBackup: managed.updateState(Client of ${f.b}, fingerprint=${tokName(s, f.fp)}); write lock released`, (n) => {
          n.mem.base = n.f.bTok; n.mem.loaded = n.f.fp; n.mem.dirty = false; release(n);
        });
        break;
      // ----- DELETE -----
      case 'dGuard':
        if (f.delBackups) {
          // No snapshot step: verifyOptimisticGuard runs immediately before unlink (same atomic step).
          if (guardOk(s)) {
            step('Folio', 'deleteFile(deleteBackups=true): verifyOptimisticGuard passes + unregisterUnderWriteLock + Files.deleteIfExists(target); lock released', (n) => {
              const replaced = n.disk;
              const lost = n.toks[replaced].ext & ~n.toks[n.mem.base].ext;
              if (lost) {
                throw new Violation('I1', `Folio deleted ${tokName(n, replaced)} (containing external edit(s) the live Client never saw).`);
              }
              n.snaps = [];
              n.mem.reg = false;
              n.mem.dirty = false;
              const t = newTok(n, 'missing', n.toks[replaced].ext, 'deleted-by-folio');
              changeDisk(n, t, true, 'delete');
              release(n);
            });
          } else {
            step('Folio', 'deleteFile(deleteBackups=true): verifyOptimisticGuard detects an external change -> 409, nothing deleted', failNoMutation('409'));
          }
        } else if (guardOk(s)) {
          step('Folio', 'deleteFile: verifyOptimisticGuard passes', (n) => {
            n.f.pc = F.deleteSnapshot ? 'dSnapCopy' : 'dUnlink';
          });
        } else {
          step('Folio', 'deleteFile: verifyOptimisticGuard detects an external change -> 409, nothing deleted', failNoMutation('409'));
        }
        break;
      case 'dSnapCopy':
        if (s.toks[s.disk].kind === 'missing') {
          step('Folio', 'deleteFile: pre-delete snapshot copy fails (file missing) -> 500, nothing deleted', failNoMutation('500'));
        } else {
          step('Folio', `deleteFile: copies ${tokName(s, s.disk)} to pre-delete snapshot` +
            (F.fsyncSnapshot ? '' : ' (no fsync)'), (n) => {
            n.snapSeq++;
            n.snaps.push({ tok: n.disk, dur: false, id: 'D' + n.snapSeq });
            n.f.snapTok = n.disk;
            if (F.fsyncSnapshot) {
              n.f.pc = 'dSnapFsync';
            } else {
              n.f.pc = 'dUnlink';
            }
          });
        }
        break;
      case 'dSnapFsync':
        if (F.snapshotIsLoaded && f.snapTok !== s.mem.loaded) {
          step('Folio', `deleteFile: pre-delete snapshot holds ${tokName(s, f.snapTok)}, not loaded content -> deletes it, 409`, (n) => {
            n.snaps.pop(); failNoMutation('409')(n);
          });
        } else {
          step('Folio', 'deleteFile: fsyncs pre-delete snapshot', (n) => {
            n.snaps[n.snaps.length - 1].dur = true;
            n.f.pc = 'dUnlink';
          });
        }
        break;
      case 'dUnlink': {
        const doUnlink = (n) => {
          const replaced = n.disk;
          const lost = n.toks[replaced].ext & ~n.toks[n.mem.base].ext;
          if (lost) {
            throw new Violation('I1', `Folio deleted ${tokName(n, replaced)} (containing external edit(s) the live Client never saw).`);
          }
          if (!n.f.delBackups && !n.snaps.some((x) => x.tok === replaced && x.dur)) {
            throw new Violation('I4', `Folio deleted ${tokName(n, replaced)} with deleteBackups=false without an fsynced pre-delete snapshot of exactly that content.`);
          }
          // Backups are archived to backups/_deleted/<fileId>-<ts>/ (or deleted if delBackups=true),
          // leaving backups/<fileId>/ empty for any recreated file of the same name.
          n.snaps = [];
          n.mem.reg = false;
          n.mem.dirty = false;
          const t = newTok(n, 'missing', n.toks[replaced].ext, 'deleted-by-folio');
          changeDisk(n, t, true, 'delete');
          release(n);
        };
        if (F.deleteGuard && F.guardAtMove) {
          if (guardOk(s)) {
            step('Folio', `deleteFile(deleteBackups=${f.delBackups}): re-verifies guard + unregisterUnderWriteLock + Files.deleteIfExists(target) + archives backups; lock released`, doUnlink);
          } else {
            step('Folio', 'deleteFile: guard re-check right before unlink detects an external change -> 409, nothing deleted', failNoMutation('409'));
          }
        } else {
          step('Folio', `deleteFile(deleteBackups=${f.delBackups}): unregisterUnderWriteLock + Files.deleteIfExists(target) without re-checking guard; lock released`, doUnlink);
        }
        break;
      }
      default:
        throw new Error('unknown pc ' + f.pc);
    }
  }

  // ---------------- Watcher (PortfolioRegistry debounce task) ----------------
  if (s.w === null && s.evt !== null) {
    if (s.evt === 'delete' && !F.watcherCheckExists) {
      step('Watcher', 'debounced ENTRY_DELETE blindly calls removeFile without checking Files.exists(path)', (n) => {
        const liveExists = n.toks[n.disk].kind === 'ok' && n.mem.reg;
        n.evt = null;
        n.mem.reg = false;
        n.mem.dirty = false;
        if (liveExists) {
          throw new Violation('I3', `Watcher evicted live file ${tokName(n, n.disk)} on a stale ENTRY_DELETE event after recreate.`);
        }
      });
    } else if (F.watcherLocked) {
      if (s.lock === null) {
        step('Watcher', 'debounced watch event: loadOrReloadFile/removeFile acquires the write lock', (n) => {
          n.evt = null; n.lock = 'W'; n.w = { pc: 'wRead' };
        });
      }
    } else {
      const t = s.toks[s.disk];
      if (t.kind === 'missing') {
        if (s.mem.reg) {
          step('Watcher', 'debounced watch event: file missing -> removeFile unregisters the portfolio (no lock)', (n) => {
            n.evt = null; n.mem.reg = false; n.mem.dirty = false;
          });
        } else {
          step('Watcher', 'debounced watch event: file missing, already unregistered', (n) => { n.evt = null; });
        }
      } else {
        step('Watcher', `debounced watch event: loadOrReloadFile reads mtime+SHA OUTSIDE the lock (sees ${tokName(s, s.disk)})`, (n) => {
          n.evt = null; n.w = { pc: 'wLock', fp: n.disk };
        });
      }
    }
  } else if (s.w !== null) {
    const w = s.w;
    if (w.pc === 'wLock') {
      if (s.lock === null && (s.mem.reg || s.f === null)) {
        step('Watcher', 'loadOrReloadFile acquires the write lock', (n) => { n.lock = 'W'; n.w.pc = 'wCmp'; });
      }
    } else if (w.pc === 'wCmp') {
      if (s.mem.reg && w.fp === s.mem.loaded) {
        step('Watcher', 'SHA equals loaded fingerprint -> treated as Folio\'s own save, skip; lock released', (n) => { n.w = null; n.lock = null; });
      } else if (s.toks[s.disk].kind === 'ok') {
        step('Watcher', `adapter.load(target) parses ${tokName(s, s.disk)}; updateState(fingerprint=${tokName(s, w.fp)}); lock released`, (n) => {
          n.mem = { reg: true, base: n.disk, loaded: n.w.fp, dirty: false };
          n.w = null; n.lock = null;
        });
      } else {
        step('Watcher', `adapter.load(target) fails on ${tokName(s, s.disk)} (logged); lock released`, (n) => { n.w = null; n.lock = null; });
      }
    } else if (w.pc === 'wParse') {
      if (s.toks[s.disk].kind === 'ok' && F.parseMatchesHash) {
        step('Watcher', `adapter.load parses ${tokName(s, s.disk)}`, (n) => { n.w = { pc: 'wRehash', fp: n.w.fp, parsed: n.disk }; });
      } else if (s.toks[s.disk].kind === 'ok') {
        step('Watcher', `adapter.load parses ${tokName(s, s.disk)}; updateState(fingerprint=${tokName(s, w.fp)}); lock released`, (n) => {
          n.mem = { reg: true, base: n.disk, loaded: n.w.fp, dirty: false };
          n.w = null; n.lock = null;
        });
      } else {
        step('Watcher', `adapter.load fails on ${tokName(s, s.disk)} (logged); lock released`, (n) => { n.w = null; n.lock = null; });
      }
    } else if (w.pc === 'wHashAfter') {
      if (s.toks[s.disk].kind === 'missing') {
        step('Watcher', 'reading mtime fails (file missing, logged); lock released', (n) => { n.w = null; n.lock = null; });
      } else {
        step('Watcher', `reads mtime+SHA after parsing (${tokName(s, s.disk)}); updateState; lock released`, (n) => {
          n.mem = { reg: true, base: n.w.parsed, loaded: n.disk, dirty: false };
          n.w = null; n.lock = null;
        });
      }
    } else if (w.pc === 'wRead') {
      const t = s.toks[s.disk];
      if (t.kind === 'missing') {
        step('Watcher', 'file missing -> unregister portfolio; lock released', (n) => {
          n.mem.reg = false; n.mem.dirty = false; n.w = null; n.lock = null;
        });
      } else if (s.mem.reg && s.disk === s.mem.loaded) {
        step('Watcher', 'SHA of the bytes equals loaded fingerprint -> own save, adoptMtime, skip; lock released', (n) => { n.w = null; n.lock = null; });
      } else if (F.reloadHashFirst) {
        step('Watcher', `reads mtime+SHA (${tokName(s, s.disk)})`, (n) => { n.w = { pc: 'wParse', fp: n.disk }; });
      } else if (t.kind === 'ok') {
        step('Watcher', `adapter.load parses ${tokName(s, s.disk)} before hashing`, (n) => { n.w = { pc: 'wHashAfter', parsed: n.disk }; });
      } else {
        step('Watcher', `parse fails on ${tokName(s, s.disk)} (logged; next event retries); lock released`, (n) => { n.w = null; n.lock = null; });
      }
    } else if (w.pc === 'wRehash') {
      if (s.disk === w.fp) {
        step('Watcher', `SHA unchanged after parsing; updateState(fingerprint=${tokName(s, w.fp)}); lock released`, (n) => {
          n.mem = { reg: true, base: n.w.parsed, loaded: n.w.fp, dirty: false };
          n.w = null; n.lock = null;
        });
      } else {
        step('Watcher', `the file changed while parsing (now ${tokName(s, s.disk)}) -> keeps the old state, its own event reloads; lock released`, (n) => { n.w = null; n.lock = null; });
      }
    }
  }

  // ---------------- External editor (PP Desktop / sync client) ----------------
  if (s.extPartial) {
    step('PP Desktop', 'finishes writing its in-place save', (n) => {
      const p = n.toks[n.disk];
      if (p.kind === 'extPartial') {
        const t = newTok(n, 'ok', p.ext, 'ext' + n.ext);
        changeDisk(n, t, true);
      }
      // else: PP Desktop was writing to an inode Folio already unlinked by its rename; the edit vanishes.
      n.extPartial = false;
    });
  } else if (s.ext < BOUNDS.ext) {
    const lin = s.toks[s.disk].ext;
    step('PP Desktop', 'saves the file atomically (external edit)', (n) => {
      n.ext++;
      const t = newTok(n, 'ok', lin | (1 << n.ext), 'ext' + n.ext);
      changeDisk(n, t, true);
    });
    step('PP Desktop', 'starts an in-place save (file temporarily half-written)', (n) => {
      n.ext++;
      const t = newTok(n, 'extPartial', lin | (1 << n.ext), 'half-written-ext' + n.ext);
      changeDisk(n, t, true);
      n.extPartial = true;
    });
    if (s.toks[s.disk].kind !== 'missing') {
      step('PP Desktop', 'user deletes/renames the portfolio file', (n) => {
        n.ext++;
        const t = newTok(n, 'missing', lin | (1 << n.ext), 'deleted-by-user' + n.ext);
        changeDisk(n, t, true, 'delete');
      });
    }
  }

  // ---------------- Crash ----------------
  if (BOUNDS.crash && s.f !== null) {
    step('System', 'Folio process crashes / power loss (unsynced page cache is lost)', (n) => {
      n.crashed = true;
      for (const sn of n.snaps) {
        if (!sn.dur) { sn.tok = newTok(n, 'crashPartial', 0, `torn-${sn.id}`); sn.dur = true; }
      }
      if (!n.diskDur) {
        n.disk = newTok(n, 'crashPartial', 0, 'torn-live-file');
        n.diskDur = true;
        throw new Violation('I2', 'After the crash the live portfolio file is torn (renamed before its contents were durable).');
      }
    });
  }
  return out;
}

// Poisoning is modeled as unregistering: no request is served until a reload (updateState) clears it.
function rollbackFailure(s, F, step, text) {
  if (!F.rollbackFallback) {
    step('Folio', `${text}; exception swallowed, live Client keeps the mutation; write lock released`, (n) => {
      n.tmp = null; n.f = null; n.lock = null;
    });
    return;
  }
  step('Folio', `${text}; poisons the portfolio (503) instead of serving the mutated Client; write lock released`, (n) => {
    n.mem.reg = false; n.mem.dirty = false;
    n.tmp = null; n.f = null; n.lock = null;
  });
}

// State invariants (checked on every reachable state). Transition invariants (I1, I2, I4, I5) throw in successors().
function checkState(s) {
  if (s.crashed) return null;
  if (s.lock === null && s.f === null && s.mem.reg) {
    if (s.mem.dirty) return new Violation('I3', 'The write lock is free but the live Client still holds the mutation of a write that failed (ghost mutation).');
    if (s.mem.base !== s.mem.loaded) {
      return new Violation('I3', `The live Client represents ${tokName(s, s.mem.base)} but Folio's loaded fingerprint names ${tokName(s, s.mem.loaded)}.`);
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// BFS
// ---------------------------------------------------------------------------------------------
function check(F, { quiet = false } = {}) {
  const t0 = Date.now();
  const init = initialState();
  const seen = new Map();          // key -> parent index
  const nodes = [{ state: init, parent: -1, actor: null, text: null }];
  seen.set(key(init), 0);
  let transitions = 0;
  let maxDepth = 0;
  const depth = [0];
  for (let i = 0; i < nodes.length; i++) {
    const s = nodes[i].state;
    for (const succ of successors(s, F)) {
      transitions++;
      const v = succ.violation || checkState(succ.state);
      if (v) {
        const trace = [];
        trace.push({ actor: succ.actor, text: succ.text });
        for (let j = i; nodes[j].parent !== -1; j = nodes[j].parent) trace.push({ actor: nodes[j].actor, text: nodes[j].text });
        trace.reverse();
        return { ok: false, inv: v.inv, detail: v.message, trace, states: nodes.length, transitions, ms: Date.now() - t0 };
      }
      const k = key(succ.state);
      if (!seen.has(k)) {
        seen.set(k, nodes.length);
        nodes.push({ state: succ.state, parent: i, actor: succ.actor, text: succ.text });
        depth.push(depth[i] + 1);
        if (depth[i] + 1 > maxDepth) maxDepth = depth[i] + 1;
      }
    }
  }
  return { ok: true, states: nodes.length, transitions, maxDepth, ms: Date.now() - t0 };
}

function report(label, res) {
  const b = `bounds: ops=${BOUNDS.ops} externalActions=${BOUNDS.ext} keep=${BOUNDS.keep} crash=${BOUNDS.crash ? '<=1' : 'off'} ioFailures=${BOUNDS.ioFail ? '<=1' : 'off'}`;
  if (res.ok) {
    console.log(`PASS  ${label}`);
    console.log(`      ${b}`);
    console.log(`      ${res.states} states, ${res.transitions} transitions, max depth ${res.maxDepth}, ${res.ms} ms`);
    for (const [id, [name]] of Object.entries(INVARIANTS)) console.log(`      ${id} ${name}: holds`);
  } else {
    const [name, prop] = INVARIANTS[res.inv];
    console.log(`FAIL  ${label}`);
    console.log(`      ${b}`);
    console.log(`      Violated ${res.inv} ${name}: ${prop}`);
    console.log(`      Harm: ${res.detail}`);
    console.log(`      Shortest counterexample (${res.trace.length} steps; initial: live file v0 loaded, backups A,B exist):`);
    res.trace.forEach((t, i) => console.log(`        ${String(i + 1).padStart(2)}. [${t.actor}] ${t.text}`));
    console.log(`      (${res.states} states explored, ${res.ms} ms)`);
  }
}

// ---------------------------------------------------------------------------------------------
if (args['list-breaks']) {
  for (const [k, v] of Object.entries(FLAGS)) console.log(`${k.padEnd(18)} ${v}`);
  process.exit(0);
}

if (args['self-test']) {
  let failures = 0;
  const clean = check(CODE);
  report('model of current code (CODE)', clean);
  if (!clean.ok) failures++;
  for (const flag of Object.keys(FLAGS)) {
    if (!CODE[flag]) continue;
    const res = check({ ...CODE, [flag]: false });
    console.log(`${res.ok ? 'MISSED' : 'caught'}  --break=${flag.padEnd(18)} ${res.ok ? '' : `-> ${res.inv} in ${res.trace.length} steps`}`);
    if (res.ok) failures++;
  }
  const pre = check(PRE_AUDIT);
  console.log(`${pre.ok ? 'MISSED' : 'caught'}  --variant=pre-audit          ${pre.ok ? '' : `-> ${pre.inv} in ${pre.trace.length} steps`}`);
  if (pre.ok) failures++;
  console.log(failures === 0 ? 'SELF-TEST OK' : `SELF-TEST FAILED (${failures})`);
  process.exit(failures === 0 ? 0 : 1);
}

let F = CODE;
let label = 'model of current code (CODE)';
if (args.variant === 'pre-audit') { F = PRE_AUDIT; label = 'v0.2.0 pre-audit variant'; }
if (args.break) {
  for (const flag of String(args.break).split(',')) {
    if (!(flag in FLAGS)) { console.error(`unknown flag ${flag}; see --list-breaks`); process.exit(2); }
    F = { ...F, [flag]: false };
  }
  label += ` with --break=${args.break}`;
}
const res = check(F);
report(label, res);
process.exit(res.ok ? 0 : 1);
