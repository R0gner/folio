#!/usr/bin/env node
/**
 * `npm run check`: the fast gate agents run after every change. Type check (TypeScript 7 native
 * compiler), ESLint (cached), Folio's convention rules, the locale parity check, knip (dead files, exports, dependencies)
 * and the lib/ unit tests (Vitest, three time zones) run in parallel; prints each step's time.
 * The production build (`npm run build`) is not part of it: run it only before a deploy.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const STEPS = [
  ['typecheck', 'node', ['node_modules/typescript-7/bin/tsc', '-b']],
  ['lint', 'node', ['node_modules/eslint/bin/eslint.js', '.', '--max-warnings', '0', '--cache', '--cache-location', 'node_modules/.cache/eslint/']],
  ['conventions', 'node', ['scripts/check-conventions.mjs']],
  ['i18n', 'node', ['scripts/check-i18n.mjs']],
  ['knip', 'node', ['node_modules/knip/bin/knip.js', '--no-progress']],
  ['test', 'node', ['node_modules/vitest/vitest.mjs', 'run']],
];

const started = performance.now();
const results = await Promise.all(
  STEPS.map(
    ([name, cmd, args]) =>
      new Promise((resolve) => {
        const t0 = performance.now();
        const child = spawn(cmd, args, { cwd });
        let out = '';
        child.stdout.on('data', (d) => (out += d));
        child.stderr.on('data', (d) => (out += d));
        child.on('close', (code) => resolve({ name, code, out, ms: performance.now() - t0 }));
      }),
  ),
);

let failed = 0;
for (const r of results) {
  const ok = r.code === 0;
  if (!ok) failed += 1;
  console.log(`${ok ? '✓' : '✗'} ${r.name.padEnd(12)} ${(r.ms / 1000).toFixed(2)}s`);
  if (!ok) console.log(r.out.trimEnd().replace(/^/gm, '    '));
  // Warnings don't fail the gate; keep the output short and point to the details.
  else if (/\d+ warnings?\)/.test(r.out)) console.log(`    ${r.out.match(/\d+ warnings?/)[0]} (npm run ${r.name} for details)`);
}
console.log(`${failed ? 'FAILED' : 'ok'} in ${((performance.now() - started) / 1000).toFixed(2)}s`);
process.exit(failed ? 1 : 0);
