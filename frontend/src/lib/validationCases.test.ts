import { describe, expect, test } from 'vitest';
import cases from './validationCases.json';
import { splitRatio } from './splitRatio';

/** The form side of the shared rule table; backend SharedValidationCasesTest runs the same cases. */
describe('shared validation cases', () => {
  test.each(cases.splitRatio)('split ratio $input', ({ input, valid, sent }) => {
    const ratio = splitRatio(input);
    expect(ratio !== null).toBe(valid);
    if (ratio) expect(`${ratio[0]}:${ratio[1]}`).toBe(sent);
  });
});
