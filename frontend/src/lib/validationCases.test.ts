import { describe, expect, test } from 'vitest';
import cases from './validationCases.json';
import { EMPTY_BOOKING, type BookingType, missingField } from './bookingForm';
import { splitRatio } from './splitRatio';

/** The form side of the shared rule table; backend SharedValidationCasesTest runs the same cases. */
describe('shared validation cases', () => {
  test.each(cases.splitRatio)('split ratio $input', ({ input, valid, sent }) => {
    const ratio = splitRatio(input);
    expect(ratio !== null).toBe(valid);
    if (ratio) expect(`${ratio[0]}:${ratio[1]}`).toBe(sent);
  });

  test.each(cases.bookingNumbers)('booking $type with $field $value', ({ type, field, value, valid }) => {
    const complete = { ...EMPTY_BOOKING, date: '2026-01-02', securityUuid: 's', portfolioUuid: 'p', accountUuid: 'a', shares: '3', price: '80', amount: '240' };
    const pair = field === 'fxRate' ? { from: 'USD', to: 'EUR' } : null;
    expect(missingField({ ...complete, type: type as BookingType, [field]: String(value) }, 'en', pair)).toBe(valid ? null : field);
  });
});
