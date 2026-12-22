import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import { DASHBOARD_TEMPLATES, filterValue, freeName, parseFilter, placeTiles, resolvePeriod, templateWidgets, toDashboardInput } from './dashboards';

const phone = (widths: number[]) => placeTiles(widths).map((p) => p.phone);
const tablet = (widths: number[]) => placeTiles(widths).map((p) => p.tablet);

describe('placeTiles', () => {
  it('puts two quarter tiles side by side on phones and everything else in full width', () => {
    expect(phone([3, 3, 4, 6, 8, 12])).toEqual([1, 1, 2, 2, 2, 2]);
  });
  it('lets the last quarter tile of an odd run fill its row on phones', () => {
    expect(phone([3, 3, 3, 12, 3])).toEqual([1, 1, 2, 2, 2]);
  });
  it('fills half-empty rows on tablets with their last tile', () => {
    expect(tablet([3, 4, 6, 12, 6, 6])).toEqual([1, 1, 2, 2, 1, 1]);
    expect(tablet([6])).toEqual([2]);
    expect(tablet([8, 4])).toEqual([2, 2]);
  });
  it('knows the right tile of a pair and which quarter tiles form one block', () => {
    const places = placeTiles([3, 3, 3, 3, 12, 3]);
    expect(places.map((p) => p.phoneRight)).toEqual([false, true, false, true, false, false]);
    expect(places.map((p) => p.phoneJoined)).toEqual([false, true, true, true, false, false]);
  });
  it('keeps the stored width on desktops', () => {
    expect(placeTiles([3, 8]).map((p) => p.desktop)).toEqual([3, 8]);
    expect(placeTiles([])).toEqual([]);
  });
});

describe('resolvePeriod', () => {
  const y2024 = { code: 'Y2024', type: 'YEAR', params: {}, from: '2023-12-31', to: '2024-12-31' } as never;
  it('takes presets and the PP codes the server resolved', () => {
    expect(resolvePeriod('MAX', [])?.timeframe).toBe('MAX');
    expect(resolvePeriod('Y2024', [y2024])?.dateRange).toEqual({ from: '2023-12-31', to: '2024-12-31' });
  });
  it('is null for a period nobody knows', () => {
    expect(resolvePeriod('Y1999', [y2024])).toBeNull();
  });
});

describe('parseFilter', () => {
  it('splits a filter into depot and categories', () => {
    expect(parseFilter('all')).toEqual({ depot: 'all', categories: [] });
    expect(parseFilter('d1,t:a,t:b')).toEqual({ depot: 'd1', categories: ['t:a', 't:b'] });
  });
});

describe('templates', () => {
  it('give every tile an id of its own', () => {
    const ids = templateWidgets('keyFigures').map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('only use tiles Folio has', () => {
    const types = DASHBOARD_TEMPLATES.flatMap((template) => templateWidgets(template).map((w) => w.type));
    expect(types.filter((type) => !(type in en.dashboards.widgets))).toEqual([]);
  });
  it('leave out of the request what is not set', () => {
    const [first] = toDashboardInput({ name: 'A', period: null, filter: null, widgets: templateWidgets('overview') }).widgets!;
    expect(JSON.parse(JSON.stringify(first))).toEqual({ id: first.id, type: 'kpi', width: 3, options: { metric: 'totalValue' } });
  });
});

describe('freeName', () => {
  it('counts up until the name is free and keeps to the limit', () => {
    expect(freeName('Overview', [])).toBe('Overview');
    expect(freeName('Overview', ['overview', 'Overview 2'])).toBe('Overview 3');
    expect(freeName('x'.repeat(60), ['x'.repeat(60)])).toHaveLength(60);
  });
  it('cuts neither through an emoji nor behind a space', () => {
    const emoji = `${'x'.repeat(57)}🚀!`;
    expect(freeName(emoji, [emoji])).toBe(`${'x'.repeat(57)} 2`);
    const space = `${'x'.repeat(57)} yy`;
    expect(freeName(space, [space])).toBe(`${'x'.repeat(57)} 2`);
  });
});

describe('filterValue', () => {
  it('puts back together what parseFilter takes apart', () => {
    for (const filter of ['all', 'depot', 'tax:cat', 'depot,tax:a,tax:b', 'depot,account', 'depot,account,tax:a']) {
      const { depot, categories } = parseFilter(filter);
      expect(filterValue(depot, categories)).toBe(filter);
    }
  });
});
