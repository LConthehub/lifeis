/** A paid phone is not locked by one empty answer from Google Play (frontend/src/device/unlock.js), but a real refund still locks it in the end. */
import { beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error a page-side file, plain JavaScript with no types
import { makeUnlock } from '../../frontend/src/device/unlock.js';

const store = new Map<string, unknown>();
const kept = {
  get: async (name: string) => store.get(name) ?? null,
  set: async (name: string, value: unknown) => { store.set(name, value); },
  remove: async (name: string) => { store.delete(name); },
};
const local = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => local.get(k) ?? null,
  setItem: (k: string, v: string) => { local.set(k, v); },
  removeItem: (k: string) => { local.delete(k); },
};
const DAY = 86_400_000;

describe('locking a paid phone', () => {
  let refreshed = 0;
  let unlock: ReturnType<typeof makeUnlock>;
  beforeEach(async () => {
    store.clear(); local.clear(); refreshed = 0;
    local.set('lifeis.try-google-stand-in', 'on');
    unlock = makeUnlock({ kept, refresh: async () => { refreshed += 1; } });
    local.set('lifeis.stand-in-google-purchase', 'bought');
    await unlock.check();
    expect(await unlock.unlocked()).toBe(true);
  });

  it('stays unlocked after one or several empty answers on the same day', async () => {
    local.delete('lifeis.stand-in-google-purchase');
    for (let i = 0; i < 5; i += 1) await unlock.check();
    expect(await unlock.unlocked()).toBe(true);
  });

  it('a "yes" in between starts the count again', async () => {
    local.delete('lifeis.stand-in-google-purchase');
    await unlock.check(); await unlock.check();
    local.set('lifeis.stand-in-google-purchase', 'bought');
    await unlock.check();
    expect(store.get('empty_answers')).toBeUndefined();
  });

  it('a real refund locks once the answers have been empty for days', async () => {
    local.delete('lifeis.stand-in-google-purchase');
    await unlock.check();
    store.set('empty_since', new Date(Date.now() - 4 * DAY).toISOString());
    await unlock.check(); await unlock.check();
    expect(await unlock.unlocked()).toBe(false);
    expect(refreshed).toBeGreaterThan(1);
  });

  it('a start day in the future (a wrong clock, or a damaged value) starts again from now instead of counting days that never passed', async () => {
    local.delete('lifeis.stand-in-google-purchase');
    store.set('empty_since', new Date(Date.now() + 10 * DAY).toISOString());
    store.set('empty_answers', 5);
    await unlock.check();
    expect(await unlock.unlocked()).toBe(true);
    expect(new Date(String(store.get('empty_since'))).getTime()).toBeLessThanOrEqual(Date.now());
    store.set('empty_since', 'not a day');
    await unlock.check();
    expect(await unlock.unlocked()).toBe(true);
    expect(Number.isFinite(new Date(String(store.get('empty_since'))).getTime())).toBe(true);
  });

  it('"Restore my purchase" with nothing found never locks, and says nothing was found', async () => {
    local.delete('lifeis.stand-in-google-purchase');
    const got = await unlock.restore();
    expect(got.unlocked).toBe(false);
    expect(await unlock.unlocked()).toBe(true);
  });
});

describe("the iPhone's free trial item", () => {
  let refreshed = 0;
  let unlock: ReturnType<typeof makeUnlock>;
  beforeEach(() => {
    store.clear(); local.clear(); refreshed = 0;
    local.set('lifeis.try-google-stand-in', 'on');
    local.set('lifeis.try-apple-trial', 'on');
    unlock = makeUnlock({ kept, refresh: async () => { refreshed += 1; } });
  });

  it('starts the trial on the day the item is claimed, and claiming it again keeps that day', async () => {
    expect(unlock.trialByStore()).toBe(true);
    const got = await unlock.startTrial();
    expect(got.started).toBe(true);
    const day = store.get('trial_started') as string;
    expect(Number.isNaN(Date.parse(day))).toBe(false);
    expect(refreshed).toBe(1);
    await unlock.startTrial();
    await unlock.check();
    expect(store.get('trial_started')).toBe(day);
    expect(refreshed).toBe(1);
  });

  it('a reinstall reads the claimed day back from the store, and an earlier kept day wins', async () => {
    const claimed = new Date(Date.now() - 5 * DAY).toISOString();
    local.set('lifeis.stand-in-apple-trial', claimed);
    await unlock.check();
    expect(store.get('trial_started')).toBe(claimed);
    const earlier = new Date(Date.now() - 9 * DAY).toISOString();
    store.set('trial_started', earlier);
    await unlock.check();
    expect(store.get('trial_started')).toBe(earlier);
  });

  it('off the iPhone the store has no say in the trial', async () => {
    local.delete('lifeis.try-apple-trial');
    expect(unlock.trialByStore()).toBe(false);
    local.set('lifeis.stand-in-apple-trial', new Date().toISOString());
    await unlock.check();
    expect(store.get('trial_started') ?? null).toBeNull();
    expect((await unlock.startTrial()).problem).toBeTruthy();
  });
});
