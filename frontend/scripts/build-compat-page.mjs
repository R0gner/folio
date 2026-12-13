#!/usr/bin/env node
// Builds the public PP compatibility page (GitHub Pages: /folio/compat/) from
// docs/pp-compat/matrix.yaml + datamodel.yaml. Parity history comes from the
// repo's release tags (vX.Y.Z), so the chart gains a point with every release.
// Usage: node scripts/build-compat-page.mjs --out dist/compat
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const argOut = process.argv.indexOf('--out');
const out = resolve(argOut > 0 ? process.argv[argOut + 1] : join(root, 'frontend/dist/compat'));

const matrix = parse(readFileSync(join(root, 'docs/pp-compat/matrix.yaml'), 'utf8'));
const datamodel = parse(readFileSync(join(root, 'docs/pp-compat/datamodel.yaml'), 'utf8'));

const ASPECTS = ['view', 'edit', 'api'];
const STATUSES = new Set(['done', 'partial', 'open', 'n/a']);
const POINTS = { done: 1, partial: 0.5, open: 0 };
const key = (v) => String(v).split('.').map(Number);
const cmp = (a, b) => {
  const x = key(a), y = key(b);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

// --- validate --------------------------------------------------------------
const areaIds = new Set(matrix.areas.map((a) => a.id));
const ids = new Set();
for (const f of matrix.features) {
  const where = `matrix.yaml ${f.id}`;
  if (ids.has(f.id)) throw new Error(`${where}: duplicate id`);
  ids.add(f.id);
  if (!areaIds.has(f.area)) throw new Error(`${where}: unknown area ${f.area}`);
  if (![1, 2, 3].includes(f.weight)) throw new Error(`${where}: weight must be 1-3`);
  for (const a of ASPECTS) {
    const s = f[a];
    if (!s || !STATUSES.has(s.status)) throw new Error(`${where}: ${a}.status invalid`);
    if ((s.status === 'done' || s.status === 'partial') && !s.since) throw new Error(`${where}: ${a}.since missing`);
    for (const h of s.history ?? []) if (!h.v || !STATUSES.has(h.status)) throw new Error(`${where}: ${a}.history invalid`);
  }
}

// --- releases from git tags ------------------------------------------------
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
let releases = [];
try {
  releases = git('tag', '--list', 'v[0-9]*')
    .split('\n')
    .filter((t) => /^v\d+\.\d+\.\d+$/.test(t))
    .map((t) => ({ v: t.slice(1), date: git('log', '-1', '--format=%cs', t) }))
    .sort((a, b) => cmp(a.v, b.v));
} catch {
  releases = [];
}

// --- scoring -----------------------------------------------------------------
const counted = (f) => f.planned !== false && ASPECTS.some((a) => f[a].status !== 'n/a');
const statusAt = (s, v) => {
  if (s.status === 'n/a') return 'n/a';
  const events = [...(s.history ?? []).map((h) => [String(h.v), h.status])];
  if (s.since) events.push([String(s.since), s.status]);
  let st = 'open';
  for (const [ver, x] of events.sort((a, b) => cmp(a[0], b[0]))) if (v === null || cmp(ver, v) <= 0) st = x;
  return st;
};
const featureScore = (f, v, aspects) => {
  const pts = aspects.map((a) => statusAt(f[a], v)).filter((s) => s !== 'n/a').map((s) => POINTS[s]);
  return pts.length ? pts.reduce((x, y) => x + y, 0) / pts.length : null;
};
const metric = (v, aspects, weighted) => {
  let sum = 0, n = 0;
  for (const f of matrix.features.filter(counted)) {
    const s = featureScore(f, v, aspects);
    if (s === null) continue;
    const w = weighted ? f.weight : 1;
    sum += s * w;
    n += w;
  }
  return n ? Math.round((1000 * sum) / n) / 10 : 0;
};
const point = (v, date) => ({
  v: v ?? 'main',
  date,
  ui: metric(v, ['view', 'edit'], false),
  ui_w: metric(v, ['view', 'edit'], true),
  view: metric(v, ['view'], false),
  edit: metric(v, ['edit'], false),
  api: metric(v, ['api'], false),
});
const hist = releases.map((r) => point(r.v, r.date));
const latest = releases.at(-1)?.v ?? null;
const unreleased = matrix.features.some((f) =>
  ASPECTS.some((a) => [f[a].since, ...(f[a].history ?? []).map((h) => h.v)].some((x) => x && (!latest || cmp(x, latest) > 0))),
);
if (unreleased || hist.length === 0) hist.push(point(null, null));

// --- page data ---------------------------------------------------------------
const pick = (s) => ({ s: s.status, v: s.since ? String(s.since) : null, n: s.note ?? '' });
const data = {
  pp: String(matrix.meta?.pp_version ?? ''),
  folio: latest,
  areas: matrix.areas,
  feats: matrix.features.map((f) => ({
    id: f.id, area: f.area, name: f.name, desc: f.desc, logic: f.logic, weight: f.weight,
    pp_since: String(f.pp_since ?? ''), planned: f.planned !== false,
    view: pick(f.view), edit: pick(f.edit), api: pick(f.api),
  })),
  hist,
  released: releases.map((r) => r.v),
  ents: Object.entries(datamodel.entities).map(([e, fs]) => ({
    e, n: fs.length, r: fs.filter((x) => x.read).length, w: fs.filter((x) => x.write).length,
    miss: fs.filter((x) => !x.read).map((x) => x.field),
  })),
};

const template = readFileSync(join(here, 'compat-page/template.html'), 'utf8');
const json = JSON.stringify(data).replace(/</g, '\\u003c');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.html'), template.replace('__DATA__', () => json));
const last = hist.at(-1);
console.log(`compat page: ${data.feats.length} features, ${hist.length} points, parity ${last.ui} % -> ${out}`);
