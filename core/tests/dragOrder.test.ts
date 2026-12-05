/** The arithmetic behind dragging a card in Customize Home (frontend/src/components/dragOrder.js). */
import { expect, it } from 'vitest';
// @ts-expect-error -- plain JavaScript, no types
import { landingIndex, placeAt, scrollStep } from '../../frontend/src/components/dragOrder.js';

it('a dragged row lands after the rows whose middle is above its middle, whatever their heights', () => {
  // Four other rows: 0-50, 50-150 (tall), 150-200, 200-300 (tall): middles 25, 100, 175, 250.
  const mids = [25, 100, 175, 250];
  expect([0, 24, 26, 99, 101, 174, 176, 249, 251, 900].map((c) => landingIndex(mids, c))).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  expect(landingIndex([], 10)).toBe(0);
});

it('placeAt puts a key at an index and leaves the others in order', () => {
  expect(placeAt(['a', 'b', 'c', 'd'], 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
  expect(placeAt(['a', 'b', 'c', 'd'], 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
  expect(placeAt(['a', 'b', 'c', 'd'], 'b', 1)).toEqual(['a', 'b', 'c', 'd']);
  expect(placeAt(['a', 'b', 'c', 'd'], 'a', 99)).toEqual(['b', 'c', 'd', 'a']);
  expect(placeAt(['a', 'b'], 'zzz', 0)).toEqual(['a', 'b']);
});

it('the pop-up scrolls up near the top, down near the bottom, faster at the edge, and not in the middle', () => {
  expect(scrollStep(300, 100, 500)).toBe(0);
  expect(scrollStep(100, 100, 500)).toBe(-18);
  expect(scrollStep(50, 100, 500)).toBe(-18);
  expect(scrollStep(500, 100, 500)).toBe(18);
  expect(scrollStep(900, 100, 500)).toBe(18);
  expect(scrollStep(140, 100, 500)).toBeLessThan(0);
  expect(Math.abs(scrollStep(140, 100, 500))).toBeLessThan(18);
  expect(scrollStep(460, 100, 500)).toBeGreaterThan(0);
});
