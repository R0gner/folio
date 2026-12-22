import { describe, expect, it } from 'vitest';
import { hoursOfCourse, mergeScopes } from './liveQuotes';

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

describe('hoursOfCourse', () => {
  const hours = { opensAt: '2026-12-22T08:00:00Z', closesAt: '2026-12-22T16:30:00Z' };

  it('leaves out the hours of today for the course of the day before', () => {
    expect(hoursOfCourse(hours, '2026-12-21T16:30:00Z')).toEqual({ opensAt: null, closesAt: null });
  });

  it('keeps them from the first trade on', () => {
    expect(hoursOfCourse(hours, '2026-12-22T08:00:00Z')).toEqual(hours);
  });
});
