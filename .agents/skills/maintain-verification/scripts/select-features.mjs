#!/usr/bin/env node
/**
 * Picks the feature map entries a nightly gardening run should verify.
 *
 * Reads .agents/skills/verify-folio/features/verification-state.json and git history:
 * - nothing to do when main has no commit since `lastRun` (prints {"due": false}),
 * - otherwise every feature whose `sources` changed since its last verification (never
 *   verified counts as changed), oldest verification first, then the least recently verified
 *   features, up to --max (default 4).
 *
 * Usage: node .agents/skills/maintain-verification/scripts/select-features.mjs [--max 4] [--head <sha>]
 * Output (stdout, JSON): {"due": true, "head": "<sha>", "features": [{"id", "reason", "changedFiles"}]}
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../..');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
};
const max = Number(arg('--max', '4'));
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

const statePath = path.join(root, '.agents/skills/verify-folio/features/verification-state.json');
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
const head = arg('--head', git('rev-parse', 'HEAD'));

if (state.lastRun && state.lastRun === head) {
  console.log(JSON.stringify({ due: false, head, reason: 'no commits since the last run' }));
  process.exit(0);
}

const knownCommit = (sha) => {
  try {
    git('cat-file', '-e', `${sha}^{commit}`);
    return true;
  } catch {
    return false;
  }
};

const candidates = Object.entries(state.features).map(([id, f]) => {
  const since = f.verified?.commit;
  if (!since || !knownCommit(since)) {
    return { id, changed: true, changedFiles: [], verifiedAt: f.verified?.date ?? '' };
  }
  const changedFiles = git('diff', '--name-only', `${since}..${head}`, '--', ...f.sources, `.agents/skills/verify-folio/features/${id}.md`)
    .split('\n')
    .filter(Boolean);
  return { id, changed: changedFiles.length > 0, changedFiles, verifiedAt: f.verified.date };
});

const byAge = (a, b) => a.verifiedAt.localeCompare(b.verifiedAt) || a.id.localeCompare(b.id);
const changed = candidates.filter((c) => c.changed).sort(byAge);
const rest = candidates.filter((c) => !c.changed).sort(byAge);
const picked = [
  ...changed.map((c) => ({ id: c.id, reason: c.verifiedAt ? 'sources changed' : 'never verified', changedFiles: c.changedFiles })),
  ...rest.map((c) => ({ id: c.id, reason: 'least recently verified', changedFiles: [] })),
].slice(0, max);

console.log(JSON.stringify({ due: true, head, features: picked }, null, 2));
