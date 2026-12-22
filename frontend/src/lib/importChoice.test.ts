import { describe, expect, it } from 'vitest';
import { chooseAll, isChosen, summarizeChoice } from './importChoice';

const item = (id: string, over: { importable?: boolean; duplicate?: boolean } = {}) => ({ id, importable: true, duplicate: false, ...over });
const fresh = item('a-1');
const second = item('a-2');
const booked = item('a-3', { duplicate: true });
const broken = item('a-4', { importable: false });
const items = [fresh, second, booked, broken];

describe('import choice', () => {
  it('takes new items and leaves duplicates and errors out', () => {
    expect(summarizeChoice(items, {})).toEqual({ all: true, onlyDuplicates: false, chosen: ['a-1', 'a-2'], possible: 3, duplicatesLeft: 1 });
  });

  it('follows the user, except for an item that cannot be imported', () => {
    const choice = { 'a-1': false, 'a-3': true, 'a-4': true };
    expect(isChosen(broken, choice)).toBe(false);
    expect(summarizeChoice(items, choice)).toMatchObject({ all: 'mixed', chosen: ['a-2', 'a-3'], duplicatesLeft: 0 });
  });

  it('"all" never ticks a duplicate next to new items, and leaves a ticked one alone', () => {
    const none = chooseAll(items, { 'a-3': true }, false);
    expect(summarizeChoice(items, none)).toMatchObject({ all: false, chosen: ['a-3'] });
    expect(summarizeChoice(items, chooseAll(items, {}, true)).chosen).toEqual(['a-1', 'a-2']);
  });

  it('"all" ticks the duplicates when there is nothing else', () => {
    expect(summarizeChoice([booked], {})).toMatchObject({ all: false, onlyDuplicates: true, chosen: [] });
    expect(summarizeChoice([booked], chooseAll([booked], {}, true))).toMatchObject({ all: true, chosen: ['a-3'] });
  });

  it('has nothing to tick without importable items', () => {
    expect(summarizeChoice([broken], chooseAll([broken], {}, true))).toMatchObject({ all: false, chosen: [], possible: 0 });
  });
});
