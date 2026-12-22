import { describe, expect, it } from 'vitest';
import { asIsoDate, parseTimestamp } from './dates';
import { dayAxis, mergeScopes, quoteTime } from './liveQuotes';

describe('mergeScopes', () => {
  it('asks for what every part of the page needs, once', () => {
    expect(mergeScopes([{ securities: 'b,a' }, { focus: 'f' }, { securities: 'c,b' }])).toEqual({ securities: 'a,b,c', focus: 'f' });
  });

  it('is the same request whichever part comes first', () => {
    expect(mergeScopes([{ securities: 'a' }, { securities: 'b' }])).toEqual(mergeScopes([{ securities: 'b' }, { securities: 'a' }]));
  });

  it('asks for nothing extra without parts', () => {
    expect(mergeScopes([])).toEqual({ securities: undefined, focus: undefined });
  });
});

describe('dayAxis', () => {
  const opensAt = '2026-12-22T08:00:00Z';
  const closesAt = '2026-12-22T16:30:00Z';
  const at = (time: string) => parseTimestamp(time).getTime();

  it('leaves out the hours of today for the course of the day before', () => {
    const times = [at('2026-12-21T08:00:00Z'), at('2026-12-21T16:30:00Z')];
    expect(dayAxis(times, opensAt, closesAt)).toEqual({ start: times[0], end: times[1] });
  });

  it('covers the whole trading day from the first trade on', () => {
    expect(dayAxis([at(opensAt)], opensAt, closesAt)).toEqual({ start: at(opensAt), end: at(closesAt) });
  });

  it('has a length with a single point', () => {
    expect(dayAxis([at(opensAt)])).toEqual({ start: at(opensAt), end: at('2026-12-22T09:00:00Z') });
  });
});

describe('quoteTime', () => {
  const noon = parseTimestamp('2026-12-22T12:00:00').toISOString();

  it('is the time of a quote of today', () => {
    expect(quoteTime(noon, asIsoDate('2026-12-22'), 'en', asIsoDate('2026-12-22'))).toBeDefined();
  });

  it('is left out for the price of yesterday that was published today', () => {
    expect(quoteTime(noon, asIsoDate('2026-12-21'), 'en', asIsoDate('2026-12-22'))).toBeUndefined();
  });
});
