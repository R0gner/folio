import { describe, expect, it } from 'vitest';
import type { ImportProblem } from '@/api/types';
import i18n from '@/i18n';
import { importProblemText } from './importProblem';

const problem = (p: Partial<ImportProblem>): ImportProblem => ({ code: 'other', line: null, field: null, value: null, message: 'PP text', ...p });
const text = (p: Partial<ImportProblem>, lng: string) => importProblemText(problem(p), i18n.getFixedT(lng));

describe('importProblemText', () => {
  it('names the row, the column and the value in the user\'s language', () => {
    expect(text({ code: 'missing-field', line: 3, field: 'value' }, 'de')).toBe('Zeile 3: Wert fehlt');
    expect(text({ code: 'missing-field', line: 3, field: 'value' }, 'en')).toBe('Line 3: Value is missing');
    expect(text({ code: 'invalid-value', line: 2, field: 'date', value: '2025-02-29' }, 'de')).toBe('Zeile 2: „2025-02-29“ passt nicht zu Datum');
    expect(text({ code: 'invalid-value', line: 2, value: 'x' }, 'en')).toBe('Line 2: “x” is not valid for this column');
  });

  it('keeps the message of the importer for everything it does not know', () => {
    expect(text({ line: 4 }, 'de')).toBe('PP text');
    expect(text({ code: 'from-a-newer-server', line: 4 }, 'de')).toBe('PP text');
    expect(text({ code: 'missing-field', line: 4, field: 'attribute:ter' }, 'en')).toBe('Line 4: attribute:ter is missing');
  });
});
