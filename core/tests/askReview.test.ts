/**
 * When the phone app asks for a rating (frontend/src/device/askReview.js): only after cooking on several days, rarely, and never
 * when the person has moved on. The store's own box is a stand-in here.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
// @ts-expect-error a page-side file, plain JavaScript with no types
import { COOKING_DAYS, REST_DAYS, afterCooking, atRest, followCooking, readState } from '../../frontend/src/device/askReview.js';

const day = (n: number) => new Date(2046, 2, 1 + n, 19, 30);
let listeners: Record<string, unknown>;
beforeEach(() => { listeners = {}; vi.stubGlobal('window', { addEventListener: (name: string, f: unknown) => { listeners[name] = f; } }); });
afterEach(() => { vi.unstubAllGlobals(); });

/** A phone: cook on a day, and see whether the store was asked. */
function phone(options: Record<string, unknown> = {}) {
  const box = new Map<string, string>();
  const kept = { get: async (k: string) => box.get(k) ?? null, set: async (k: string, v: string) => { box.set(k, v); } };
  let at = day(0);
  const ask = vi.fn(async () => {});
  const cooked = followCooking({ kept, ask, now: () => at, calm: () => true, place: () => '/recipes', pause: async () => {}, ...options });
  return { ask, box, cookOn: async (n: number) => { at = day(n); await cooked(); return ask.mock.calls.length; } };
}

it('listens for the end of cooking and nothing else', () => {
  phone();
  expect(Object.keys(listeners)).toEqual(['lifeis-cooked']);
});

it('asks on the third day of cooking, not the first, and several dishes on one day count once', async () => {
  const p = phone();
  expect([await p.cookOn(0), await p.cookOn(0), await p.cookOn(0), await p.cookOn(1), await p.cookOn(5)]).toEqual([0, 0, 0, 0, 1]);
});

it('then rests, and needs new days of cooking before it asks again', async () => {
  const p = phone();
  for (const n of [0, 1, 2]) await p.cookOn(n);
  expect(p.ask).toHaveBeenCalledTimes(1);
  for (let n = 3; n < 2 + REST_DAYS; n += 1) await p.cookOn(n); // cooking every day changes nothing until the rest is over
  expect(p.ask).toHaveBeenCalledTimes(1);
  expect(await p.cookOn(2 + REST_DAYS)).toBe(2);
});

it('asks at most 3 times in any 365 days, Apple\'s own limit, for someone who cooks every day', async () => {
  const p = phone();
  const asked: number[] = [];
  for (let n = 0, was = 0; n < 1200; n += 1) { const now = await p.cookOn(n); if (now > was) asked.push(n); was = now; }
  expect(asked.length).toBeGreaterThan(5);
  for (const from of asked) expect(asked.filter((n) => n >= from && n < from + 365).length).toBeLessThanOrEqual(3);
});

it('leaves someone who has moved on alone, and tries the next time instead', async () => {
  let calm = false;
  const p = phone({ calm: () => calm });
  for (const n of [0, 1, 2]) await p.cookOn(n);
  expect(p.ask).not.toHaveBeenCalled();
  calm = true;
  expect(await p.cookOn(3)).toBe(1);
  let at = 0;
  const q = phone({ place: () => `/page-${(at += 1)}` }); // a different page after the pause
  for (const n of [0, 1, 2]) await q.cookOn(n);
  expect(q.ask).not.toHaveBeenCalled();
});

it('does not ask over an open box, while typing, or out of sight', () => {
  const doc = (over: object) => ({ visibilityState: 'visible', querySelector: () => null, activeElement: { tagName: 'BODY' }, ...over }) as unknown as Document;
  expect(atRest(doc({}))).toBe(true);
  expect(atRest(doc({ querySelector: () => ({}) }))).toBe(false);
  expect(atRest(doc({ activeElement: { tagName: 'TEXTAREA' } }))).toBe(false);
  expect(atRest(doc({ visibilityState: 'hidden' }))).toBe(false);
});

it('a phone that cannot show the box, or keep a note of it, is not asked over and over', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  const p = phone({ ask: async () => { throw new Error('not implemented'); } });
  for (const n of [0, 1, 2]) await p.cookOn(n);
  expect(readState(p.box.get('review'))).toEqual({ days: [], asked: '2046-03-03' });
  const ask = vi.fn();
  const cooked = followCooking({ kept: { get: async () => null, set: async () => { throw new Error('full'); } }, ask, now: () => day(0), calm: () => true, place: () => '/', pause: async () => {} });
  for (let n = 0; n < 5; n += 1) await cooked();
  expect(ask).not.toHaveBeenCalled();
  quiet.mockRestore();
});

it('reads what is kept, and anything odd as nothing yet', () => {
  for (const odd of [null, undefined, '', 'x', '[]', 'null', '{"days":3,"asked":4}']) expect(readState(odd)).toEqual({ days: [], asked: null });
  expect(afterCooking({ days: ['a', 'b'], asked: null }, day(0)).ask).toBe(COOKING_DAYS === 3);
});
