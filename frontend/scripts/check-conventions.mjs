#!/usr/bin/env node
/**
 * Folio's own conventions (AGENTS.md, "Page Standard"), checked by plain text rules in a few
 * milliseconds. Each rule names the shared building block to use instead.
 *
 * Escape hatch for a justified exception, on the offending line or the line above:
 *   // folio-allow <rule-id>: <reason>
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../src', import.meta.url));
const FRONTEND = fileURLToPath(new URL('..', import.meta.url));
const REPO = fileURLToPath(new URL('../..', import.meta.url));

function walkWith(dir, match) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walkWith(p, match) : match(e.name) ? [p] : [];
  });
}

function walk(dir) {
  return walkWith(dir, (name) => /\.(tsx?|json|css)$/.test(name));
}

const files = walk(ROOT).map((abs) => {
  const path = relative(ROOT, abs).split(sep).join('/');
  return { path, text: readFileSync(abs, 'utf8') };
});
// Verification scripts live outside frontend/src; the rules marked `scripts` scan them too.
for (const dir of [join(FRONTEND, 'scripts'), join(REPO, '.agents/skills')]) {
  for (const abs of walkWith(dir, (name) => /\.mjs$/.test(name))) {
    files.push({ path: relative(REPO, abs).split(sep).join('/'), text: readFileSync(abs, 'utf8'), external: true });
  }
}
const code = files.filter((f) => !/\.(json|css)$/.test(f.path));

const under = (...prefixes) => (path) => prefixes.some((p) => path === p || path.startsWith(p));
const GALLERY = 'pages/DevComponentsPage.tsx';

/**
 * `pattern` is searched line by line in every file that `scope` selects and `allow` does not.
 * Keep rules few and high-signal: every one runs on every agent check.
 */
const RULES = [
  {
    id: 'raw-h1',
    pattern: /<h1[\s>]/,
    scope: under('pages/', 'components/'),
    allow: under('components/layout/', 'components/ui/MarkdownView.tsx', GALLERY),
    message: 'Page titles come from <PageHeader> (one h1 per page).',
  },
  {
    id: 'mask-title',
    pattern: /variant="pane"/,
    scope: under('pages/maintenance/', 'components/maintenance/'),
    allow: under('components/maintenance/MaskLayout.tsx'),
    message: 'A mask takes its title from <EditorPane> or <MaskFrame> (docs/design-system.md, "The Mask Pattern").',
  },
  {
    id: 'mask-footer',
    pattern: /(?:^|[\s"'`])(?:max-md:)?fixed (?:max-md:)?inset-x-0 (?:max-md:)?bottom-0/,
    scope: under('pages/', 'components/maintenance/', 'components/widgets/'),
    allow: under('components/maintenance/MaskLayout.tsx'),
    message: 'The footer of a mask is <MaskFooter> (docs/design-system.md, "The Mask Pattern").',
  },
  {
    id: 'raw-table',
    pattern: /<table[\s>]/,
    scope: under(''),
    allow: under('components/ui/DataTable.tsx', 'components/ui/MarkdownView.tsx'),
    message: 'Lists and tables use <PagedList> (DataTable on desktop, cards on mobile).',
  },
  {
    id: 'direct-datatable',
    pattern: /import\s*\{[^}]*\bDataTable\b(?!Column)[^}]*\}\s*from\s*'@\/components\/ui\/DataTable'/,
    scope: under(''),
    allow: under('components/ui/PagedList.tsx'),
    message: 'Use <PagedList>; DataTable is its desktop half. Import only `type DataTableColumn`.',
  },
  {
    id: 'mobile-list',
    pattern: /className="[^"]*\bmd:hidden\b[^"]*\bdivide-y\b|className="[^"]*\bdivide-y\b[^"]*\bmd:hidden\b/,
    scope: under(''),
    allow: under('components/ui/PagedList.tsx'),
    message: 'Hand-rolled mobile list: pass renderMobileRow to <PagedList>.',
  },
  {
    id: 'load-more',
    pattern: /\b(load|show) more\b|mehr (laden|anzeigen)|weitere laden/i,
    scope: under(''),
    message: 'Paged lists load automatically (PagedList pagination → InfiniteScrollSentinel). No "load more".',
  },
  {
    id: 'manual-paging',
    pattern: /\bfetchNextPage\b/,
    scope: under('pages/', 'components/'),
    allow: under('components/ui/PagedList.tsx', 'components/ui/InfiniteScrollSentinel.tsx', GALLERY),
    message: 'Pass usePagedRows(query).pagination to <PagedList>; never trigger pages by hand.',
  },
  {
    id: 'error-boilerplate',
    pattern: /instanceof Error/,
    scope: under(''),
    allow: under('lib/errors.ts', 'api/'),
    message: 'Use <QueryState>/<QueryError>/<MutationError> or errorMessage() from lib/errors.',
  },
  {
    id: 'page-error-banner',
    pattern: /\bErrorBanner\b/,
    scope: under('pages/'),
    message: 'Pages show query errors via <QueryState> or <QueryError>.',
  },
  {
    id: 'web-storage',
    pattern: /\b(sessionStorage|localStorage)\b/,
    scope: under('pages/', 'components/'),
    message: 'Persist page state with usePersistentState (hooks/usePersistentState).',
  },
  {
    id: 'entity-url',
    pattern: /['`"]\/securities\//,
    scope: under('pages/', 'components/', 'hooks/'),
    message: 'Open securities with useOpenSecurity (fromTab + scroll handled).',
  },
  {
    id: 'row-hit-area',
    pattern: /\bstopPropagation\b/,
    scope: under('pages/', 'components/domain/', 'components/layout/'),
    message: 'One row = one action: no link or button inside a row. Put actions in a DetailSheet (AGENTS.md "List rows").',
  },
  {
    id: 'button-spinner',
    pattern: /\banimate-spin\b/,
    scope: under('pages/', 'components/'),
    allow: under('components/ui/'),
    message: 'A running action shows <Button busy={mutation.isPending}> (spinner + disabled), no own spinner.',
  },
  {
    id: 'bar-title',
    pattern: /\bsetDetailTitle\b/,
    scope: under('pages/', 'components/'),
    allow: under('components/layout/PageHeader.tsx'),
    message: 'Titles come from <PageHeader>.',
  },
  {
    id: 'row-aria-label',
    pattern: /<(?:li|tr)\b[^>]*\saria-label=|role="row"[^>]*\saria-label=|\saria-label=[^>]*role="row"/,
    scope: under('pages/', 'components/'),
    message: 'Rows get their name from their visible cells; an aria-label hides them (axe label-content-name-mismatch, #511, #552). Use RowLabel (components/ui/DataTable).',
  },
  {
    id: 'tab-label-truncate',
    pattern: /\btruncate\b/,
    scope: (path) => path === 'components/ui/PageTabs.tsx',
    message: 'Page tab labels never truncate; the tab strip scrolls horizontally on phones (#529).',
  },
  {
    id: 'raw-number-parse',
    pattern: /\b(?:Number\.)?(?:parseFloat|parseInt)\(|\bNumber\((?:e\.target\.)?(?:value|text)\)/,
    scope: under('pages/', 'components/'),
    allow: under('components/charts/', GALLERY),
    message: 'Parse typed numbers with parseNumber/parseWholeNumber (lib/numberInput): locale-aware, refuse instead of truncate.',
  },
  {
    id: 'intl-only-in-format',
    pattern: /\bIntl\.NumberFormat\b|\.toFixed\(|\.toLocaleString\(/,
    scope: (path) => !/\.test\.tsx?$/.test(path),
    allow: under('lib/format.ts', 'lib/numberInput.ts', GALLERY),
    message:
      'Format numbers through lib/format, by meaning: amounts formatCurrency, share counts formatShares, prices per share formatPrice, percentages formatPercent, axes formatCompactAxis/formatPriceAxis/formatPercentAxis (field values: formatNumberInput). Only then can amounts be hidden everywhere.',
  },
  {
    id: 'domain-dialog-sheet',
    pattern: /\bModalDialog\b/,
    scope: under('components/domain/'),
    allow: under('components/domain/ImportModal.tsx'), // multi-step import workflow uses ModalDialog size="lg"
    message: 'Settings and short forms in domain components use BottomSheet (bottom sheet on phones, centered dialog from md), not ModalDialog.',
  },
  {
    id: 'no-adhoc-danger-button',
    pattern: /\bbg-negative\b[^\n]*\btext-white\b|\btext-white\b[^\n]*\bbg-negative\b/,
    scope: under('pages/', 'components/'),
    message: 'Use semantic danger styling: variant="dangerSolid" (ConfirmDialog) or bg-negative-solid text-negative-fg (WCAG AA in dark mode).',
  },
  {
    id: 'tap-size',
    pattern: /\btap:[hw]-(?:[1-9]|10)(?![0-9.])/,
    scope: under('pages/', 'components/maintenance/'),
    message: 'Touch targets need 44 px on touch input: use tap:h-11 / tap:w-11 (or min-w-11) on controls (#537).',
  },
  {
    id: 'width-boundary',
    scripts: true,
    // A width media query with a number, a comparison of a width with one of the boundaries, or an
    // arbitrary Tailwind breakpoint.
    pattern:
      /\((?:(?:min|max)-)?width\s*(?::|[<>]=?)\s*[\d.]+(?:px|r?em)|[\d.]+(?:px|r?em)\s*[<>]=?\s*width\b|\b(?:\w*[wW]idth|v?w)\s*[<>]=?\s*(?:76[78]|102[34]|1279|1280)\b|\b(?:min|max)-\[[\d.]+(?:px|r?em)\]:/,
    scope: under(''),
    allow: under('lib/breakpoints.ts'),
    message:
      'Layout switches only at the shared widths: Tailwind md/lg/xl, `@variant md` or theme(--breakpoint-md) in CSS, FROM_TABLET/BELOW_TABLET/FROM_DESKTOP (lib/breakpoints) in TypeScript, BREAKPOINT_REM in scripts.',
  },
  {
    id: 'import-outside-frontend',
    pattern: /\b(?:from|import)\s*\(?\s*['"](?:\.\.\/)+(?:docs|backend|fixtures|docker|\.agents)\//,
    scope: under(''),
    message:
      'The Docker image builds frontend/ alone, so this import breaks it. Use the generated types (@/api/types) or a copy inside frontend/.',
  },
  {
    id: 'fixed-wait',
    scripts: true,
    pattern: /\bwaitForTimeout\s*\(|\bnew\s+Promise\b[^\n]*\bsetTimeout\s*\(|\b(?:sleep|delay)\s*\(/,
    scope: (path) =>
      path.startsWith('frontend/scripts/') ||
      path.startsWith('.agents/skills/') ||
      /\.(?:test|spec)\.(?:ts|tsx)$/.test(path),
    allow: (path) => path === 'frontend/scripts/wait.mjs',
    message:
      'Wait for the signal (locator/expect, waitForFunction, aria-busy gone, request finished, requestAnimationFrame) with a timeout; poll only through waitUntil (frontend/scripts/wait.mjs), else annotate // folio-allow fixed-wait: <reason>.',
  },
];

const violations = [];
const report = (path, line, id, message) => violations.push(`${path}:${line}  ${id}  ${message}`);
const allowed = (lines, i, id) => [lines[i], lines[i - 1] ?? ''].some((l) => l.includes(`folio-allow ${id}`));

for (const rule of RULES) {
  for (const f of files) {
    if (f.external && !rule.scripts) continue;
    if (!rule.scope(f.path) || rule.allow?.(f.path)) continue;
    const lines = f.text.split('\n');
    lines.forEach((l, i) => {
      if (rule.pattern.test(l) && !allowed(lines, i, rule.id)) report(f.path, i + 1, rule.id, rule.message);
    });
  }
}

// Multi-line JSX checks: ad-hoc danger buttons (`variant="ghost"` + `text-negative`) and raw checkboxes.
for (const f of code) {
  if (!under('pages/', 'components/')(f.path)) continue;
  const lines = f.text.split('\n');
  for (const m of f.text.matchAll(/<Button\b(?:=>|[^<>])*>/g)) {
    const lineIdx = f.text.slice(0, m.index).split('\n').length - 1;
    if (/\bvariant="ghost"/.test(m[0]) && /\btext-negative\b/.test(m[0]) && !allowed(lines, lineIdx, 'no-adhoc-danger-button')) {
      report(f.path, lineIdx + 1, 'no-adhoc-danger-button', 'Use variant="danger" instead of variant="ghost" with text-negative.');
    }
    if (/\bbg-negative\b/.test(m[0]) && /\btext-white\b/.test(m[0]) && !allowed(lines, lineIdx, 'no-adhoc-danger-button')) {
      const sameLine = lines[lineIdx]?.includes('bg-negative') && lines[lineIdx]?.includes('text-white');
      if (!sameLine) {
        report(f.path, lineIdx + 1, 'no-adhoc-danger-button', 'Use variant="dangerSolid" (or ConfirmDialog) instead of bg-negative with text-white.');
      }
    }
  }
  for (const m of f.text.matchAll(/<input\b(?:=>|[^<>])*\btype="checkbox"(?:=>|[^<>])*>/g)) {
    const lineIdx = f.text.slice(0, m.index).split('\n').length - 1;
    if (!allowed(lines, lineIdx, 'no-raw-checkbox')) {
      report(f.path, lineIdx + 1, 'no-raw-checkbox', 'Use <Switch> for boolean settings instead of a raw <input type="checkbox">.');
    }
  }
  for (const m of f.text.matchAll(/<(?:input|Input)\b(?:=>|[^<>])*\btype="color"(?:=>|[^<>])*>/g)) {
    const lineIdx = f.text.slice(0, m.index).split('\n').length - 1;
    if (!allowed(lines, lineIdx, 'no-raw-color-input')) {
      report(f.path, lineIdx + 1, 'no-raw-color-input', 'Use <ColorPicker> (components/ui/ColorPicker) instead of a raw <input type="color">.');
    }
  }
}

// A save settles its draft itself, also when the mask is left while it runs (`mutate` skips its callbacks then).
for (const f of code) {
  if (!under('pages/', 'components/')(f.path)) continue;
  for (const m of f.text.matchAll(/\bonSuccess:\s*\([^)]*\)\s*=>\s*(?:\{[^}]*?)?\bdraft\.reset\(\)|\bmutateAsync\([^\n]*\n\s*draft\.reset\(\)/g)) {
    report(f.path, f.text.slice(0, m.index).split('\n').length, 'draft-save', 'Save with draft.save(mutation, variables, callbacks) (hooks/useDraft), not draft.reset() after a mutate().');
  }
}

// Every route page is <Page> + <PageHeader> (a maintenance mask's header is its <EditorPane>'s).
for (const f of code) {
  if (!f.path.startsWith('pages/') || f.path === GALLERY) continue;
  for (const tag of ['<Page>', '<PageHeader']) {
    const mask = tag === '<PageHeader' && f.path.startsWith('pages/maintenance/') && f.text.includes('<EditorPane');
    if (!mask && !f.text.includes(tag) && !f.text.includes(tag.replace('>', ' '))) {
      report(f.path, 1, 'page-skeleton', `Missing ${tag}: every page is <Page> → <PageHeader> → <PageSection>s.`);
    }
  }
}

// Swipe tabs and swipe-to-remove rows fight over the same gesture: never on one page.
// Only a PagedList with both `removable` and `renderMobileRow` renders SwipeRow on phones
// (table-only PagedLists without `renderMobileRow` render an inline delete button instead).
for (const f of code) {
  if (!f.path.startsWith('pages/') || f.path === GALLERY) continue;
  const swipeTabs = /<PageTabs(?![^>]*swipe=\{false\})/.test(f.text);
  if (swipeTabs && /\bremovable=/.test(f.text) && /\brenderMobileRow=/.test(f.text)) {
    report(f.path, 1, 'swipe-conflict', 'A page with swipe PageTabs cannot have removable (swipe) rows (AGENTS.md "List rows").');
  }
}

// Every shared building block has a gallery entry (/dev/components).
const NOT_IN_GALLERY = new Set([
  'layout/AppShell.tsx',
  'layout/GlobalControls.tsx',
  'layout/LoginScreen.tsx',
  'layout/WelcomeScreen.tsx', // full screen on first start
  'layout/LockedFileScreen.tsx', // full screen while the file used last is locked
  'ui/DataTable.tsx', // shown through PagedList
  'ui/InfiniteScrollSentinel.tsx', // shown through PagedList
  'ui/MarkdownView.tsx',
  'ui/Skeleton.tsx', // shown through QueryState / KpiCard
]);
const gallery = files.find((f) => f.path === GALLERY)?.text ?? '';
for (const f of code) {
  const m = f.path.match(/^components\/((?:ui|layout)\/(\w+)\.tsx)$/);
  if (!m || NOT_IN_GALLERY.has(m[1])) continue;
  if (!gallery.includes(`@/components/${m[1].replace('.tsx', '')}'`)) {
    report(f.path, 1, 'gallery', `Add ${m[2]} to the component gallery (${GALLERY}).`);
  }
}

if (violations.length > 0) {
  console.error(violations.join('\n'));
  console.error(`\n${violations.length} convention violation(s). See AGENTS.md "Page Standard".`);
  process.exit(1);
}
console.log(`conventions ok (${RULES.length + 5} rules, ${files.length} files)`);
