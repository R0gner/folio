#!/usr/bin/env node
/**
 * Cheap, deterministic guard for the Feature Map (runs in CI as the "Docs" check).
 *
 * 1. Every feature file is listed in features/README.md and every listed file exists.
 * 2. Every feature file has exactly the four H2 sections of the entry contract, in order.
 * 3. Every nav route in frontend/src/lib/routes.ts is named (`/path`) in at least one feature file.
 * 4. With --changed <file> (one path per line, e.g. from `git diff --name-only`): a change to
 *    user-facing code must come with a Feature Map or API contract change, unless --skip is set
 *    (PR title contains "[no-docs]").
 *
 * Usage: node .agents/skills/verify-folio/scripts/check-feature-map.mjs [--changed files.txt] [--skip]
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../..');
const featuresDir = path.join(root, '.agents/skills/verify-folio/features');
const args = process.argv.slice(2);
const errors = [];

const SECTIONS = ['Sub-features', 'How to get to it (user POV)', /^Driving it with /, 'Gotchas'];

const readme = fs.readFileSync(path.join(featuresDir, 'README.md'), 'utf8');
const listed = new Set([...readme.matchAll(/\]\(([a-z0-9-]+\.md)\)/g)].map((m) => m[1]));
const files = fs.readdirSync(featuresDir).filter((f) => f.endsWith('.md') && f !== 'README.md');
const corpus = [];

for (const file of files) {
  if (!listed.has(file)) errors.push(`features/${file} is missing from the index in features/README.md`);
  const text = fs.readFileSync(path.join(featuresDir, file), 'utf8');
  corpus.push(text);
  const h2 = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
  const ok =
    h2.length === SECTIONS.length &&
    SECTIONS.every((s, i) => (typeof s === 'string' ? h2[i] === s : s.test(h2[i])));
  if (!text.startsWith('# ')) errors.push(`features/${file} must start with an H1 title`);
  if (!ok) errors.push(`features/${file} needs exactly these H2 sections in order: Sub-features, How to get to it (user POV), Driving it with <harness>, Gotchas (found: ${h2.join(' | ') || 'none'})`);
}
for (const file of listed) {
  if (!files.includes(file)) errors.push(`features/README.md lists ${file}, which does not exist`);
}

const routes = fs.readFileSync(path.join(root, 'frontend/src/lib/routes.ts'), 'utf8');
const navPaths = [...routes.matchAll(/\{\s*to:\s*'([^']+)'/g)].map((m) => m[1]).filter((p) => p !== '/');
const allText = corpus.join('\n');
for (const p of navPaths) {
  if (!allText.includes('`' + p)) errors.push(`nav route ${p} (frontend/src/lib/routes.ts) is not mapped in any feature file`);
}

const changedIdx = args.indexOf('--changed');
if (changedIdx !== -1 && !args.includes('--skip')) {
  const changed = fs.readFileSync(args[changedIdx + 1], 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  const touches = (re) => changed.some((f) => re.test(f));
  const userFacing = touches(/^frontend\/src\/(pages|lib\/routes\.ts|components\/(layout|domain)\/)/);
  const api = touches(/^backend\/src\/main\/java\/dev\/folio\/(api|core\/ops)\//);
  const mapTouched = touches(/^\.agents\/skills\/verify-folio\//);
  const contractTouched = touches(/^docs\/api-contract\.md$/);
  if (userFacing && !mapTouched) {
    errors.push('user-facing frontend code changed (pages, routes, layout or domain components) but no Feature Map file under .agents/skills/verify-folio/ changed. Update the feature entry, or put [no-docs] in the PR title if nothing user-visible changed.');
  }
  if (api && !contractTouched && !mapTouched) {
    errors.push('API routes or operations changed but neither docs/api-contract.md nor the Feature Map changed. Update them, or put [no-docs] in the PR title if the contract is unchanged.');
  }
}

if (errors.length) {
  for (const e of errors) console.error(`✗ ${e}`);
  process.exit(1);
}
console.log(`✓ feature map: ${files.length} features, ${navPaths.length} nav routes mapped`);
