#!/usr/bin/env node
// Exhaustive model checker for SettingsStore.update (settings documents: accounting rules, quote source state).
// Zero dependencies, deterministic BFS (shortest counterexample). Node >= 20.
//
// Two writers (two tabs, an agent) each make one revision-based write that may fail validation, interleaved
// step by step, plus at most one crash / power loss. Models the steps of SettingsStore.update:
//   read (GET, outside the lock) -> lock -> read disk + compare revision -> apply change to a copy
//   -> write .tmp -> fsync .tmp -> atomic move -> fsync directory -> commit hook (in-memory state) -> unlock -> 200
//
// Usage:
//   node check-settings.mjs                 # the code as it is (all guarantees on)
//   node check-settings.mjs --break=<flag>  # one guarantee off (expected FAIL, prints the trace)
//   node check-settings.mjs --self-test     # clean model passes AND every --break fails
//   node check-settings.mjs --list-breaks

const FLAGS = {
  lock: 'update holds a per-document lock from the revision check to the move (two writers cannot both pass the check)',
  revisionCheck: 'update refuses (409) when the stored revision is not the one the edit was based on',
  copyOnWrite: 'the change is applied to a fresh copy; the in-memory state is replaced only after the save',
  fsyncTmp: 'the .tmp file is fsynced before the atomic move',
  dirFsyncBeforeAck: 'the directory is fsynced after the move and before the write is acknowledged',
};
const CODE = Object.fromEntries(Object.keys(FLAGS).map((k) => [k, true]));

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));

// State: disk = content token on disk; durable = token that survives a crash (null = same as disk);
// pendingTorn = a crash now may leave a torn file (move of an unflushed .tmp); mem = in-memory committed value;
// lock = writer id | null; w[] = writers {pc, invalid, seen}; acked = tokens acknowledged with 200;
// parent = token -> token the edit was based on; crashed = crash used.
// Tokens: 'v0' initial, 'w0'/'w1' a writer's new content, 'x0'/'x1' a writer's invalid content, 'T' torn file.
const init = () => ({
  disk: 'v0', durable: null, pendingTorn: false, mem: 'v0', lock: null,
  w: [{ pc: 'start' }, { pc: 'start' }], acked: [], parent: {}, crashed: false,
});

const CRITICAL = new Set(['apply', 'writeTmp', 'fsync', 'move', 'dirsync', 'commit']);

function successors(s, F) {
  const out = [];
  const next = (label, fn) => {
    const t = structuredClone(s);
    fn(t);
    out.push([label, t]);
  };
  s.w.forEach((w, i) => {
    const me = `W${i}`;
    switch (w.pc) {
      case 'start':
        for (const invalid of [false, true]) {
          next(`${me} reads the document (${s.disk})${invalid ? ' and will send an invalid change' : ''}`, (t) => {
            t.w[i] = { pc: 'lock', invalid, seen: t.disk };
          });
        }
        break;
      case 'lock':
        if (F.lock && s.lock !== null) break;
        next(`${me} ${F.lock ? 'takes the document lock' : 'enters update (no lock)'}`, (t) => {
          if (F.lock) t.lock = i;
          t.w[i].pc = 'check';
        });
        break;
      case 'check':
        if (F.revisionCheck && s.disk !== w.seen) {
          next(`${me} sees revision ${s.disk}, expected ${w.seen}: 409, nothing written`, (t) => {
            t.w[i].pc = 'done';
            if (t.lock === i) t.lock = null;
          });
        } else {
          next(`${me} revision check passes`, (t) => { t.w[i].pc = 'apply'; });
        }
        break;
      case 'apply':
        next(`${me} applies its change${w.invalid ? ', which fails validation (422)' : ''}`, (t) => {
          if (w.invalid) {
            if (!F.copyOnWrite) t.mem = `x${i}`;
            t.w[i].pc = 'done';
            if (t.lock === i) t.lock = null;
          } else {
            t.parent[`w${i}`] = w.seen;
            t.w[i].pc = 'writeTmp';
          }
        });
        break;
      case 'writeTmp':
        next(`${me} writes .tmp`, (t) => { t.w[i].pc = F.fsyncTmp ? 'fsync' : 'move'; t.w[i].flushed = false; });
        break;
      case 'fsync':
        next(`${me} fsyncs .tmp`, (t) => { t.w[i].pc = 'move'; t.w[i].flushed = true; });
        break;
      case 'move':
        next(`${me} moves .tmp over the document (w${i})`, (t) => {
          if (t.durable === null) t.durable = t.disk;
          t.pendingTorn = !w.flushed;
          t.disk = `w${i}`;
          t.w[i].pc = F.dirFsyncBeforeAck ? 'dirsync' : 'commit';
        });
        break;
      case 'dirsync':
        next(`${me} fsyncs the directory`, (t) => {
          if (!t.pendingTorn) t.durable = null;
          t.w[i].pc = 'commit';
        });
        break;
      case 'commit':
        next(`${me} replaces the in-memory state, unlocks, answers 200`, (t) => {
          t.mem = `w${i}`;
          t.acked.push(`w${i}`);
          t.w[i].pc = 'done';
          if (t.lock === i) t.lock = null;
        });
        break;
      default:
        break;
    }
  });
  if (!s.crashed) {
    const outcomes = s.durable === null ? [s.disk] : [s.durable, s.pendingTorn ? 'T' : s.disk];
    for (const disk of new Set(outcomes)) {
      next(`power loss; after restart the document is ${disk}`, (t) => {
        t.crashed = true;
        t.disk = disk;
        t.durable = null;
        t.pendingTorn = false;
        t.mem = disk;
        t.lock = null;
        t.w = t.w.map((w) => (w.pc === 'done' ? w : { pc: 'dead' }));
      });
    }
  }
  return out;
}

function ancestors(s, tok) {
  const seen = new Set();
  for (let t = tok; t !== undefined && !seen.has(t); t = s.parent[t]) seen.add(t);
  return seen;
}

function violation(s) {
  if (s.disk === 'T') return 'S1 torn document: a crash left a half-written settings file';
  const kept = ancestors(s, s.disk);
  const lost = s.acked.find((t) => !kept.has(t));
  if (lost) return `S2 lost acknowledged write: ${lost} was answered 200 but the document (${s.disk}) is not based on it`;
  if (s.mem.startsWith('x')) return `S3 rejected write in memory: ${s.mem} failed validation but is in the in-memory state`;
  if (!s.w.some((w) => CRITICAL.has(w.pc)) && s.mem !== s.disk) {
    return `S3 memory/disk mismatch: memory ${s.mem}, disk ${s.disk}`;
  }
  return null;
}

function check(F) {
  const start = init();
  const key = (s) => JSON.stringify(s);
  const prev = new Map([[key(start), null]]);
  const queue = [start];
  while (queue.length) {
    const s = queue.shift();
    const bad = violation(s);
    if (bad) {
      const trace = [];
      for (let k = key(s); prev.get(k); k = prev.get(k)[0]) trace.unshift(prev.get(k)[1]);
      return { ok: false, bad, trace, states: prev.size };
    }
    for (const [label, t] of successors(s, F)) {
      const k = key(t);
      if (!prev.has(k)) {
        prev.set(k, [key(s), label]);
        queue.push(t);
      }
    }
  }
  return { ok: true, states: prev.size };
}

function report(name, res) {
  if (res.ok) {
    console.log(`PASS ${name}: S1-S3 hold in all ${res.states} states`);
  } else {
    console.log(`FAIL ${name}: ${res.bad} (${res.states} states)`);
    res.trace.forEach((step, n) => console.log(`  ${n + 1}. ${step}`));
  }
}

if (args['list-breaks']) {
  for (const [k, v] of Object.entries(FLAGS)) console.log(`${k.padEnd(18)} ${v}`);
  process.exit(0);
}
if (args['self-test']) {
  let failures = 0;
  const clean = check(CODE);
  report('code', clean);
  if (!clean.ok) failures++;
  for (const flag of Object.keys(FLAGS)) {
    const res = check({ ...CODE, [flag]: false });
    console.log(`${res.ok ? 'MISSED' : 'caught'} --break=${flag}${res.ok ? '' : `: ${res.bad}`}`);
    if (res.ok) failures++;
  }
  process.exit(failures === 0 ? 0 : 1);
}
const F = { ...CODE };
if (args.break) {
  if (!(args.break in FLAGS)) {
    console.error(`unknown flag ${args.break}; see --list-breaks`);
    process.exit(2);
  }
  F[args.break] = false;
}
const res = check(F);
report(args.break ? `--break=${args.break}` : 'code', res);
process.exit(res.ok ? 0 : 1);
