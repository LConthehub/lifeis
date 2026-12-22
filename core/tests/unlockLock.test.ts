/** A paid phone is not locked by one empty answer from Google Play (frontend/src/device/unlock.js), but a real refund still locks it in the end. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error a page-side file, plain JavaScript with no types
import { makeUnlock } from '../../frontend/src/device/unlock.js';
// @ts-expect-error the same
import { closeUnlocked, unlockedSaying } from '../../frontend/src/unlocked.js';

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

describe('saying that Life Is is unlocked', () => {
  let unlock: ReturnType<typeof makeUnlock>;
  const BOUGHT = 'lifeis.stand-in-google-purchase';
  let later = 0;
  beforeEach(() => {
    // An hour later each time, so what one test said does not hold back the next.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + (later += 3_600_000) });
    store.clear(); local.clear(); closeUnlocked();
    local.set('lifeis.try-google-stand-in', 'on');
    unlock = makeUnlock({ kept, refresh: async () => {} });
  });
  afterEach(() => { vi.useRealTimers(); });

  it('says a purchase went through, and holds it until it is closed', async () => {
    await unlock.buy();
    expect(unlockedSaying()).toBe('bought');
    await unlock.check();
    expect(unlockedSaying()).toBe('bought');
    closeUnlocked();
    expect(unlockedSaying()).toBeNull();
    await unlock.check();
    expect(unlockedSaying()).toBeNull();
  });

  it('says a restored purchase, and nothing when there was none to restore', async () => {
    await unlock.restore();
    expect(unlockedSaying()).toBeNull();
    local.set(BOUGHT, 'bought');
    await unlock.restore();
    expect(unlockedSaying()).toBe('restored');
  });

  it('says a purchase that was approved later, once', async () => {
    await unlock.check();
    expect(unlockedSaying()).toBeNull();
    local.set(BOUGHT, 'bought');
    await unlock.check();
    expect(unlockedSaying()).toBe('found');
    closeUnlocked();
    await unlock.check();
    expect(unlockedSaying()).toBeNull();
  });

  it('one purchase, found again by a look that was already under way, is said once', async () => {
    await unlock.buy();
    closeUnlocked();
    store.delete('unlocked');   // as that look read it, before the purchase was kept
    await unlock.check();
    expect(await unlock.unlocked()).toBe(true);
    expect(unlockedSaying()).toBeNull();
  });

  it('says nothing about the Windows add-on, or when opening a phone that was already unlocked', async () => {
    await unlock.buyWindows();
    expect(unlockedSaying()).toBeNull();
    store.set('unlocked', true); local.set(BOUGHT, 'bought');
    await unlock.check();
    expect(unlockedSaying()).toBeNull();
  });
});
