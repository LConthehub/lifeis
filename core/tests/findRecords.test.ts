/** Finding things: several words, a time limit, pages with totals, and one search across the checked parts. */
import { expect, it } from 'vitest';
import { hasAll, pageOf, readSearch } from '../src/findRecords.ts';

it('reads a search of several words, and a time limit said in words', () => {
  expect(readSearch('unwatched family films')).toEqual({ words: ['unwatched', 'family', 'film'], maxMinutes: null });
  expect(readSearch('desserts under 30 min')).toEqual({ words: ['dessert'], maxMinutes: 30 });
  expect(readSearch('soup less than 2 hours')).toEqual({ words: ['soup'], maxMinutes: 120 });
  expect(readSearch('the pie for my birthday')).toEqual({ words: ['pie', 'birthday'], maxMinutes: null });
});

it('finds every word in any order, and "watched" does not find "unwatched"', () => {
  expect(hasAll(['family', 'film'], 'Paddington', 'Family, Comedy', 'film')).toBe(true);
  expect(hasAll(['family', 'film'], 'Paddington', 'film')).toBe(false);
  expect(hasAll(['watched'], 'unwatched unseen')).toBe(false);
  expect(hasAll(['berry'], 'Berries, frozen')).toBe(true);
});

it('hands a long list over a page at a time, with the total, and says when it was cut', () => {
  const all = Array.from({ length: 150 }, (_, n) => `item ${n + 1}`);
  const first = pageOf(all, undefined, 100_000);
  expect([first.total, first.first, first.last, first.items.length]).toEqual([150, 1, 60, 60]);
  expect(first.more).toBe('Cut short: 90 more. Ask again with start 60 to see them.');
  const third = pageOf(all, 120, 100_000);
  expect([third.first, third.last, third.more]).toEqual([121, 150, undefined]);
  // No room for 60: fewer come, and the next page starts where this one stopped.
  const tight = pageOf(all, 0, 100);
  expect(JSON.stringify(tight.items).length).toBeLessThanOrEqual(100);
  expect(tight.more).toContain(`start ${tight.last}`);
  expect(pageOf([], 0, 100)).toEqual({ items: [], total: 0, first: 0, last: 0 });
});

it('a word of 3 letters or more is also found inside a word', () => {
  expect(hasAll(['man'], 'Batman')).toBe(true);
  expect(hasAll(['cake'], 'Cheesecake')).toBe(true);
  expect(hasAll(['at'], 'Batman')).toBe(false);
  expect(hasAll(['watched'], 'unwatched')).toBe(false);
});
