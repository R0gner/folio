#!/usr/bin/env node
/**
 * Locale parity gate (part of `npm run check` and CI): every key exists in every locale, and each
 * translation uses the same {{placeholders}} as English. A missing key shows the raw key in the UI;
 * a missing placeholder silently drops a value.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../src/i18n/', import.meta.url));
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

if (problems.length) {
  console.error(`i18n: ${problems.length} problem(s). Add the key to every locale in frontend/src/i18n/.\n`);
  for (const p of problems) console.error('  ' + p);
  process.exit(1);
}
console.log(`i18n: ${Object.keys(locales).length} locales, ${base.size} keys, in sync`);
