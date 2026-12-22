import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

// A date-only string parsed by `new Date()` is UTC midnight: the previous day west of UTC (#82, #234).
const DATE_PARSING = [
  {
    selector: "NewExpression[callee.name='Date'][arguments.length>0]",
    message:
      'Build dates only in lib/dates: parseIsoDate (YYYY-MM-DD as a local day), parseTimestamp (instants), todayIsoDate/timeframeStart. `new Date()` (now) is fine.',
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='parse']",
    message: 'Date.parse reads YYYY-MM-DD as UTC midnight. Use isIsoDate/parseIsoDate or parseTimestamp from lib/dates.',
  },
];

// Hard-coded UI text (English aria-labels in the German UI, #199, #378). A word with a lowercase letter
// counts as text; acronyms (ISIN, SHA-256) do not. Exempt a non-language string (URL example, endonym)
// with `// eslint-disable-next-line no-restricted-syntax -- <reason>`.
const WORD = '/[A-Za-zÄÖÜäöüß][a-zäöüß]/';
const TEXT_PROPS = '/^(aria-label|aria-description|aria-roledescription|aria-valuetext|title|subtitle|description|placeholder|alt|label|hint|header|emptyText)$/';
const TEXT_KEYS = '/^(label|title|subtitle|description|placeholder|hint|header|ariaLabel|emptyText)$/';
const I18N_FIX = 'add the key to src/i18n/en.json and de.json and use t().';
const LITERAL_UI_TEXT = [
  `JSXText[value=${WORD}]`,
  `JSXElement > JSXExpressionContainer > Literal[value=${WORD}]`,
  `JSXElement > JSXExpressionContainer > :matches(ConditionalExpression, LogicalExpression) > Literal[value=${WORD}]`,
  `JSXAttribute[name.name=${TEXT_PROPS}] > Literal[value=${WORD}]`,
  `JSXAttribute[name.name=${TEXT_PROPS}] > JSXExpressionContainer > Literal[value=${WORD}]`,
  `JSXAttribute[name.name=${TEXT_PROPS}] > JSXExpressionContainer > :matches(ConditionalExpression, LogicalExpression) > Literal[value=${WORD}]`,
  `JSXAttribute[name.name=${TEXT_PROPS}] > JSXExpressionContainer > TemplateLiteral > TemplateElement[value.raw=${WORD}]`,
  `Property[key.name=${TEXT_KEYS}] > Literal[value=${WORD}]`,
  `Property[key.name=${TEXT_KEYS}] > TemplateLiteral > TemplateElement[value.raw=${WORD}]`,
].map((selector) => ({ selector, message: `Hard-coded UI text: ${I18N_FIX}` }));

// AGENTS.md "Dependencies flow strictly downward": pages → components → hooks → api; lib and i18n serve all.
const LAYERS = ['pages', 'components', 'hooks', 'api'];
const importsBelow = (layer, forbidden) => ({
  files: [`src/${layer}/**/*.{ts,tsx}`],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          { group: ['../*'], message: 'Import other folders via `@/` so the layer boundaries stay checkable.' },
          ...forbidden.map((dir) => ({
            group: [`@/${dir}`, `@/${dir}/*`],
            message: `${layer}/ must not import from ${dir}/: dependencies flow downward (${LAYERS.join(' → ')}; lib/ serves all). Move the shared code down into a lower layer or lib/.`,
          })),
        ],
      },
    ],
  },
});

export default tseslint.config(
  { ignores: ['dist', 'node_modules'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    // One file per dashboard tile: its component and the definition the registry lists.
    files: ['src/components/widgets/*Widget.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/lib/dates.ts'],
    rules: { 'no-restricted-syntax': ['error', ...DATE_PARSING] },
  },
  {
    files: ['src/pages/**/*.tsx', 'src/components/**/*.tsx'],
    ignores: ['src/pages/DevComponentsPage.tsx'],
    rules: { 'no-restricted-syntax': ['error', ...DATE_PARSING, ...LITERAL_UI_TEXT] },
  },
  importsBelow('pages', []),
  importsBelow('components', ['pages']),
  importsBelow('hooks', ['pages', 'components']),
  importsBelow('api', ['pages', 'components', 'hooks']),
  importsBelow('lib', ['pages', 'components', 'hooks']),
  importsBelow('i18n', ['pages', 'components', 'hooks', 'api']),
);
