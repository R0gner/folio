#!/usr/bin/env node
/**
 * Locale parity gate (part of `npm run check` and CI): every key exists in every locale, each translation uses
 * the same {{placeholders}} as English, the source uses no unknown key, and no key is left over. A missing key
 * shows the raw key in the UI; a missing placeholder silently drops a value.
 */
import { globSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const dir = src + 'i18n/';
const BASE = 'en';

const flatten = (obj, prefix = '', out = new Map()) => {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') flatten(value, path, out);
    else out.set(path, String(value));
  }
  return out;
};
const placeholders = (text) => [...text.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}/g)].map((m) => m[1]).sort().join(',');

const locales = Object.fromEntries(
  readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => [f.slice(0, -5), flatten(JSON.parse(readFileSync(dir + f, 'utf8')))]),
);
const base = locales[BASE];
const problems = [];
for (const [locale, keys] of Object.entries(locales)) {
  if (locale === BASE) continue;
  for (const [key, text] of base) {
    if (!keys.has(key)) problems.push(`${locale}.json  missing key  ${key}`);
    else if (placeholders(keys.get(key)) !== placeholders(text))
      problems.push(`${locale}.json  placeholders differ  ${key}  (${BASE}: {{${placeholders(text)}}})`);
  }
  for (const key of keys.keys()) if (!base.has(key)) problems.push(`${locale}.json  key not in ${BASE}.json  ${key}`);
}

const source = globSync('**/*.{ts,tsx}', { cwd: src, exclude: (f) => f.endsWith('generated.ts') })
  .map((f) => readFileSync(src + f, 'utf8'))
  .join('\n');
const has = (key) => base.has(key) || base.has(`${key}_other`);
const matches = (pattern) => new Set([...source.matchAll(pattern)].map((m) => m[1]));
for (const key of matches(/\bt\(\s*'([^']+)'/g)) if (!has(key)) problems.push(`source  unknown key  ${key}`);
// Keys also travel through variables, so any string of the key's form counts as use, as does the fixed start of a
// template (`report.${name}`).
const literals = matches(/['"`]([a-zA-Z]\w*(?:\.\w+)+)['"`]/g);
const templates = [...matches(/`((?:[a-zA-Z]\w*\.)+\w*)\$\{/g)];
for (const key of base.keys()) {
  const name = key.replace(/_(one|other)$/, '');
  if (!literals.has(name) && !templates.some((start) => name.startsWith(start))) problems.push(`${BASE}.json  unused key  ${key}`);
}

// One word per thing, the one Portfolio Performance uses, so nobody wonders whether two words mean two things.
const WORDS = {
  en: [[/\bbookings?\b/i, 'transaction'], [/\bremovals?\b/i, 'withdrawal'], [/\w\(s\)/, '_one and _other']],
  de: [[/Verrechnungskonto/, 'Konto (a depot\'s: Referenzkonto)'], [/Depotwechsel/, 'Umbuchung'], [/\b(Ein|Aus)zahlung/, 'Einlage / Entnahme'], [/\w\((e|en|er|n|s)\)/, '_one and _other']],
};
for (const [locale, words] of Object.entries(WORDS))
  for (const [key, text] of locales[locale])
    for (const [wrong, right] of words) if (wrong.test(text)) problems.push(`${locale}.json  ${key}  says "${text.match(wrong)[0]}", use "${right}"`);

// The title of an empty list or pane is a phrase like a heading: no full stop, unless it is more than one sentence.
for (const { index, 0: start } of source.matchAll(/(?:<EmptyState\s+title|\bemptyTitle|\bemptyHint)=\{/g)) {
  let end = index + start.length;
  for (let depth = 1; depth > 0; end++) depth += { '{': 1, '}': -1 }[source[end]] ?? 0;
  for (const [, key] of source.slice(index, end).matchAll(/'([a-zA-Z]\w*(?:\.\w+)+)'/g))
    for (const [locale, keys] of Object.entries(locales)) {
      const text = keys.get(key) ?? '';
      if (text.endsWith('.') && !/[.!?] /.test(text)) problems.push(`${locale}.json  ${key}  title of an empty state ends with a full stop`);
    }
}

if (problems.length) {
  console.error(`i18n: ${problems.length} problem(s). Add a missing key to every locale in frontend/src/i18n/, remove an unused one.\n`);
  for (const p of problems) console.error('  ' + p);
  process.exit(1);
}
console.log(`i18n: ${Object.keys(locales).length} locales, ${base.size} keys, in sync`);
