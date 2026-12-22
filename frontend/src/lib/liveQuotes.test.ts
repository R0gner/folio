import { describe, expect, it } from 'vitest';
import { mergeScopes } from './liveQuotes';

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
