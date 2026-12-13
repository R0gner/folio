import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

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
    // A date-only string parsed by `new Date()` is UTC midnight: the previous day west of UTC (#82, #234).
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/lib/dates.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length>0]",
          message:
            'Build dates only in lib/dates: parseIsoDate (YYYY-MM-DD as a local day), parseTimestamp (instants), toIsoDate/todayIsoDate/timeframeStart. `new Date()` (now) is fine.',
        },
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='parse']",
          message: 'Date.parse reads YYYY-MM-DD as UTC midnight. Use isIsoDate/parseIsoDate or parseTimestamp from lib/dates.',
        },
      ],
    },
  },
);
