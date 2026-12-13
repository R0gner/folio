#!/usr/bin/env node
/**
 * Downloads the pinned list in fixtures/pp-corpus.txt (PP's own test files, EPL-2.0) into the git-ignored
 * fixtures/.pp-corpus/ and verifies each SHA-256. Runs only when invoked explicitly; nothing in CI calls it.
 *
 *   node fixtures/scripts/fetch-pp-corpus.mjs [--out <dir>]
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fixturesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outFlag = process.argv.indexOf('--out');
const outDir = outFlag > 0 ? path.resolve(process.argv[outFlag + 1]) : path.join(fixturesDir, '.pp-corpus');

let tag;
const entries = [];
for (const raw of fs.readFileSync(path.join(fixturesDir, 'pp-corpus.txt'), 'utf8').split('\n')) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const [a, b] = line.split(/\s+/);
  if (a === 'tag') tag = b;
  else entries.push({ sha256: a, file: b });
}
if (!tag) throw new Error('pp-corpus.txt has no "tag" line');

fs.mkdirSync(outDir, { recursive: true });
let failed = 0;
for (const { sha256, file } of entries) {
  const target = path.join(outDir, file.replaceAll('/', '__'));
  if (fs.existsSync(target) && hash(fs.readFileSync(target)) === sha256) {
    console.log(`cached  ${file}`);
    continue;
  }
  const url = `https://raw.githubusercontent.com/portfolio-performance/portfolio/${tag}/name.abuchen.portfolio.tests/src/${file}`;
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`FAILED  ${file}: HTTP ${res.status}`);
    failed++;
    continue;
  }
  const body = Buffer.from(await res.arrayBuffer());
  const actual = hash(body);
  if (actual !== sha256) {
    console.error(`FAILED  ${file}: sha256 ${actual}, expected ${sha256}`);
    failed++;
    continue;
  }
  fs.writeFileSync(target, body);
  console.log(`fetched ${file}`);
}
console.log(`${entries.length - failed}/${entries.length} files in ${outDir}`);
process.exit(failed ? 1 : 0);

function hash(buf) {
  return createHash('sha256').update(buf).digest('hex');
}
