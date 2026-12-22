import { describe, expect, test } from 'vitest';
import { layoutShareImage, MAX_SHARE_BLOCKS, MAX_SHARE_ROWS, SHARE_WIDTH, wrapText, type DrawCommand, type Measure, type ShareColors } from './layout';
import { formatCurrency, formatPercent } from '@/lib/format';
import { hasAmounts, type ShareFigure, type ShareModel } from './model';

const COLORS: ShareColors = { background: '#fff', text: '#111', muted: '#777', border: '#ddd', positive: '#0a0', negative: '#c00' };
/** Wider than a real font on average, so what fits here fits there. */
const measure: Measure = (text, { size, weight }) => [...text].length * size * (weight >= 600 ? 0.6 : 0.56);

const NAMES = ['Aktien', 'Vanguard FTSE All-World High Dividend Yield UCITS ETF (USD) Distributing', 'Donaudampfschifffahrtsgesellschaftskapitänsanwärterpatent', 'Cash'];

function model(count: number, factor = 1, options: Partial<ShareModel> = {}): ShareModel {
  const amount = (value: number): ShareFigure['text'] => (locale) => formatCurrency(value * factor, 'EUR', locale);
  const percent = (value: number): ShareFigure['text'] => (locale) => formatPercent(value, locale, { isRatio: true });
  return {
    title: 'Asset Allocation (all of my accounts, depots and everything else)',
    subtitle: 'As of Dec 22, 2026 · Part of the portfolio',
    chart: { width: 236, height: 236, option: () => ({}), center: { label: 'Total', amount: amount(1_234_567.89), note: ['12 categories', '3 positions'] } },
    figures: [
      { label: 'Total value', amount: true, text: amount(1_234_567_890.12) },
      { label: 'Total gain in the whole period', amount: true, trend: 'positive', text: amount(987_654_321.98) },
      { label: 'TTWROR', trend: 'negative', text: percent(-0.1234) },
      { label: 'IRR (annualized)', text: percent(0.05) },
    ],
    legend: [
      { label: 'Dividends', color: () => '#0a0', shape: 'dot' },
      { label: 'Invested', color: () => '#777', shape: 'dash', amount: true },
    ],
    columns: ['Value', 'Weight'],
    rows: Array.from({ length: count }, (_, i) => ({
      id: String(i),
      name: NAMES[i % NAMES.length],
      color: '#123456',
      detail: i % 3 === 0 ? { text: amount(98_765.43), amount: true } : i % 3 === 1 ? { text: () => 'to Dec 1, 2026, and some more words' } : undefined,
      cells: [
        { tone: 'muted' as const, amount: true, text: amount(i === 1 ? -12_345.67 : 123_456.78) },
        { text: percent(i === 1 ? -0.0312 : 0.123) },
      ],
    })),
    blocks: Array.from({ length: Math.ceil(count / 2) }, (_, i) => ({
      id: String(i),
      title: String(2026 - i),
      value: { tone: 'positive' as const, text: percent(12.3456) },
      tiles: Array.from({ length: 12 }, (_, m) => ({ label: () => `Sept${m}`, text: percent(-1.2345), tint: { tone: 'negative' as const, strength: 0.4 } })),
    })),
    moreLabel: (n) => `+${n} more`,
    ...options,
  };
}

type TextCommand = Extract<DrawCommand, { type: 'text' }>;
const texts = (commands: DrawCommand[]) => commands.filter((c): c is TextCommand => c.type === 'text');
const box = (c: TextCommand) => {
  const width = measure(c.text, c);
  const left = c.align === 'left' ? c.x : c.align === 'right' ? c.x - width : c.x - width / 2;
  return { left, right: left + width, top: c.y - c.size * 0.8, bottom: c.y + c.size * 0.25 };
};

describe('layoutShareImage', () => {
  test('without amounts the image is the same whatever the amounts are', () => {
    const one = layoutShareImage(model(20), 'en-x-private', 'light', COLORS, measure);
    expect(layoutShareImage(model(20, 10), 'en-x-private', 'light', COLORS, measure)).toEqual(one);
    expect(JSON.stringify(texts(one.commands).map((c) => c.text))).not.toMatch(/€|•/);
    // With amounts it differs, else this test proves nothing.
    expect(layoutShareImage(model(20, 10), 'en', 'light', COLORS, measure)).not.toEqual(layoutShareImage(model(20), 'en', 'light', COLORS, measure));
  });

  test.each([
    ['en', 1],
    ['en', 20],
    ['en', 27],
    ['de', 20],
    ['de-x-private', 1],
    ['de-x-private', 27],
  ] as const)('%s with %i rows: no text leaves the image or covers another', (locale, count) => {
    const { height, commands } = layoutShareImage(model(count, 1, { hint: 'Negative values are not shown in the chart' }), locale, 'light', COLORS, measure);
    const boxes = texts(commands).map((c) => ({ text: c.text, ...box(c) }));
    for (const b of boxes) {
      expect(b.left, b.text).toBeGreaterThanOrEqual(23.9);
      expect(b.right, b.text).toBeLessThanOrEqual(SHARE_WIDTH - 23.9);
      expect(b.bottom, b.text).toBeLessThan(height - 10);
    }
    boxes.forEach((a, i) =>
      boxes.slice(i + 1).forEach((b) => {
        const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        expect(apart, `"${a.text}" and "${b.text}"`).toBe(true);
      }),
    );
  });

  test('the first figure that is shown is the headline', () => {
    const largest = (locale: 'en' | 'en-x-private') =>
      texts(layoutShareImage(model(1), locale, 'light', COLORS, () => 50).commands).reduce((a, b) => (b.size > a.size ? b : a)).text;
    expect(largest('en')).toBe('€1,234,567,890.12');
    expect(largest('en-x-private')).toBe('-12.34%');
  });

  test('rows beyond the limit are counted', () => {
    const shown = (count: number) => texts(layoutShareImage(model(count), 'en-x-private', 'light', COLORS, measure).commands).map((c) => c.text);
    expect(shown(Math.min(MAX_SHARE_ROWS, MAX_SHARE_BLOCKS * 2)).some((s) => s.startsWith('+'))).toBe(false);
    expect(shown(MAX_SHARE_ROWS + 7)).toContain('+7 more');
    expect(shown(MAX_SHARE_BLOCKS * 2 + 6)).toContain('+3 more');
  });
});

test('hasAmounts tells whether there is an amount to turn on', () => {
  expect(hasAmounts(model(1))).toBe(true);
  const plain = { chart: undefined, legend: undefined, figures: undefined };
  expect(hasAmounts(model(1, 1, plain))).toBe(true);
  expect(hasAmounts(model(0, 1, plain))).toBe(false);
});

describe('wrapText', () => {
  const style = { size: 10, weight: 400 } as const;
  const wrap = (text: string, width: number, lines: number) => wrapText(text, style, width, lines, (s) => [...s].length * 10);

  test('breaks at spaces, cuts the last line, breaks a long word anywhere', () => {
    expect(wrap('one two three', 70, 3)).toEqual(['one two', 'three']);
    expect(wrap('one two three four', 70, 2)).toEqual(['one two', 'three…']);
    expect(wrap('abcdefghij', 40, 2)).toEqual(['abcd', 'efg…']);
    expect(wrap('', 40, 2)).toEqual([]);
  });
});
