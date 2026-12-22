import { describe, expect, it } from 'vitest';
import { attributeText, attributeValue, parseLink, splitLimit } from './attributes';

describe('attributes', () => {
  it.each([
    ['PERCENT', 0.0022, 'de', '0,22'],
    ['PERCENT', 0.0007, 'en', '0.07'],
    ['PERCENT', 0.29, 'de', '29'],
    ['PERCENT_PLAIN', 30, 'de', '30'],
    ['NUMBER', 1234567890.12, 'de', '1234567890,12'],
    ['SHARES', 1.23456789, 'en', '1.23456789'],
    ['LIMIT_PRICE', '>= 1250.5', 'de', '>= 1250,5'],
    ['LIMIT_PRICE', '< 0.0001', 'en', '< 0.0001'],
    ['BOOLEAN', false, 'de', 'false'],
    ['DATE', '2025-11-03', 'de', '2025-11-03'],
    ['TEXT', 'a = b', 'en', 'a = b'],
  ])('%s %s in %s is typed as "%s" and back', (kind, value, language, text) => {
    expect(attributeText(kind, value, language)).toBe(text);
    expect(attributeValue(kind, text, language)).toBe(value);
  });

  it('an empty field removes the value, whatever the kind', () => {
    for (const kind of ['TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'LINK', 'LIMIT_PRICE']) expect(attributeValue(kind, ' ', 'de')).toBeNull();
    expect(attributeValue('LIMIT_PRICE', '<= ', 'de')).toBeNull();
    expect(attributeText('LIMIT_PRICE', undefined, 'de')).toBe('');
  });

  it('refuses text that is no number, and a limit of zero or less', () => {
    expect(attributeValue('AMOUNT', '1.5', 'de')).toBeUndefined();
    expect(attributeValue('LIMIT_PRICE', '> abc', 'de')).toBeUndefined();
    expect(attributeValue('LIMIT_PRICE', '> 0', 'de')).toBeUndefined();
    expect(attributeValue('LIMIT_PRICE', '> -1', 'de')).toBeUndefined();
  });

  it('splits limits and links', () => {
    expect(splitLimit('<=5')).toEqual({ operator: '<=', price: '5' });
    expect(parseLink('[Sheet](https://example.com/a)')).toEqual({ label: 'Sheet', url: 'https://example.com/a' });
    expect(parseLink('https://example.com')).toEqual({ label: 'https://example.com', url: 'https://example.com' });
    expect(parseLink('[x](javascript:alert(1))')).toBeNull();
  });
});
