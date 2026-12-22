/**
 * The free trial on the iPhone: it starts with a tap and never by itself, on the day Apple first recorded it, and having it never
 * counts as having unlocked Life Is. The real pieces (the app's answers, the adapter, unlock.js) with a pretend App Store.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { migrate, type Db } from '../../core/src/index.ts';
import { memoryDb } from '../../core/tests/memoryDb.ts';
// @ts-expect-error -- plain JavaScript, no types
import { deviceAnswers } from '../../frontend/src/device/answer.js';
// @ts-expect-error -- plain JavaScript, no types
import { answerInside } from '../../frontend/src/device/adapter.js';
// @ts-expect-error -- plain JavaScript, no types
import { makeUnlock } from '../../frontend/src/device/unlock.js';
// @ts-expect-error -- plain JavaScript, no types
import { setTrialScreen } from '../../frontend/src/trialStart.js';
// @ts-expect-error -- plain JavaScript, no types
import { onApple, storeName } from '../../frontend/src/where.js';
// @ts-ignore -- the pages' own copy of axios, so the adapter set above is the one used here
import axios from '../../frontend/node_modules/axios/index.js';

const local = new Map<string, string>();
const storage = { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => { local.set(k, v); }, removeItem: (k: string) => { local.delete(k); } };
(globalThis as any).window = globalThis;
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const TRIAL = 'lifeis.stand-in-apple-trial';
const BOUGHT = 'lifeis.stand-in-google-purchase';
const SAYS = 'lifeis.stand-in-store-says';

/** A phone with its own data. `apple` picks the store; `trial` is a day kept from before. */
async function phone({ apple = true, trial = null as string | null } = {}) {
  local.set(apple ? 'lifeis.try-apple-stand-in' : 'lifeis.try-google-stand-in', 'on');
  const store = new Map<string, unknown>(trial ? [['trial_started', trial]] : []);
  const kept = { get: async (n: string) => store.get(n) ?? null, set: async (n: string, v: unknown) => { store.set(n, v); }, remove: async (n: string) => { store.delete(n); } };
  const db: Db = memoryDb();
  await migrate(db);
  const held = {
    read: async () => ({ trial_started: (store.get('trial_started') as string) ?? null, unlocked: store.get('unlocked') === true, asks_first: onApple() }),
    begin: async (iso: string) => { store.set('trial_started', iso); },
  };
  answerInside(await deviceAnswers(db, {}, held));
  const unlock = makeUnlock({ kept, refresh: () => axios.post('/api/access/refresh') });
  const access = async () => (await axios.get('/api/access')).data;
  const add = (name = 'Shelf', more = {}) => axios.post('/api/projects', { name }, { validateStatus: null, ...more }).then((r: any) => r.status, (e: any) => e.response.status);
  const names = async () => (await axios.get('/api/projects')).data.map((p: any) => p.name);
  return { store, unlock, access, add, names };
}

let close = () => {};
/** The screen that asks, answered by `choose`. Counts how often it opened. */
function screen(choose: () => Promise<boolean>) {
  const seen = { times: 0 };
  close = setTrialScreen(async () => { seen.times += 1; return choose(); });
  return seen;
}
beforeEach(() => { close(); local.clear(); });

describe('on the iPhone', () => {
  it('names only the App Store, and says the trial waits to be started', async () => {
    const p = await phone();
    expect(storeName()).toBe('the App Store');
    expect(await p.access()).toMatchObject({ state: 'unstarted', asks_first: true, trial_days: 14, price: '$14.99' });
  });

  it('a change does not start the trial or go through until it is started; then it is made, once', async () => {
    const p = await phone();
    const seen = screen(async () => {
      expect(p.store.has('trial_started')).toBe(false);
      expect(await p.names()).toEqual([]);
      return (await p.unlock.startTrial()).started;
    });
    expect(await p.add()).toBe(201);
    expect(seen.times).toBe(1);
    expect(await p.names()).toEqual(['Shelf']);
    expect(p.store.get('trial_started')).toBe(local.get(TRIAL));
    const now = await p.access();
    expect(now.state).toBe('trial');
    expect(now.asks_first).toBeUndefined();
    expect(await p.add('Bench')).toBe(201);
    expect(seen.times).toBe(1);
  });

  it('"Not now" leaves everything as it was, and the next change asks again', async () => {
    const p = await phone();
    const seen = screen(async () => false);
    expect(await p.add()).toBe(428);
    expect(await p.add()).toBe(428);
    expect(seen.times).toBe(2);
    expect(await p.names()).toEqual([]);
    expect(p.store.has('trial_started')).toBe(false);
  });

  it('"Not now" answers a whole batch, until the person next touches the app', async () => {
    const p = await phone();
    const heard = new Map<string, () => void>();
    (globalThis as any).addEventListener = (name: string, f: () => void) => heard.set(name, f);
    (globalThis as any).removeEventListener = (name: string) => heard.delete(name);
    try {
      const seen = screen(async () => false);
      for (let i = 0; i < 5; i += 1) expect(await p.add(`Photo ${i}`)).toBe(428);
      expect(seen.times).toBe(1);
      heard.get('pointerdown')!();
      expect(heard.size).toBe(0);
      expect(await p.add()).toBe(428);
      expect(seen.times).toBe(2);
      heard.get('pointerdown')!();
    } finally { delete (globalThis as any).addEventListener; delete (globalThis as any).removeEventListener; }
  });

  it('a payment that went through unlocks at once, even if the store cannot be asked again or its list lags', async () => {
    for (const later of ['unreachable', 'lags']) {
      local.clear();
      const p = await phone();
      const real = storage.setItem;
      storage.setItem = (k, v) => { if (k !== BOUGHT) { real(k, v); return; } if (later === 'unreachable') { real(k, v); real(SAYS, 'unreachable'); } };
      try { expect(await p.unlock.buy()).toMatchObject({ bought: true, unlocked: true }); } finally { storage.setItem = real; }
      expect((await p.access()).state).toBe('unlocked');
      expect(await p.add()).toBe(201);
    }
  });

  it('the earlier day counts when the phone already has one', async () => {
    local.set(TRIAL, ago(10));
    const later = await phone({ trial: ago(2) });
    await later.unlock.check();
    expect((await later.access()).days_left).toBe(4);
    const earlier = await phone({ trial: ago(12) });
    await earlier.unlock.check();
    expect((await earlier.access()).days_left).toBe(2);
  });

  it('several changes at once ask once, and all go through', async () => {
    const p = await phone();
    const seen = screen(async () => (await p.unlock.startTrial()).started);
    expect(await Promise.all([p.add('One'), p.add('Two'), p.add('Three')])).toEqual([201, 201, 201]);
    expect(seen.times).toBe(1);
    expect((await p.names()).sort()).toEqual(['One', 'Three', 'Two']);
  });

  it('background work never opens the screen, and the free kitchen never meets it', async () => {
    const p = await phone();
    const seen = screen(async () => true);
    expect(await p.add('Quiet', { quiet: true })).toBe(428);
    expect((await axios.post('/api/kitchen/grocery', { label: 'Eggs' })).status).toBeLessThan(300);
    expect((await axios.get('/api/projects')).status).toBe(200);
    expect(seen.times).toBe(0);
    expect(p.store.has('trial_started')).toBe(false);
  });

  it('cancelled, waiting for approval, or no store: nothing starts, and each is told apart', async () => {
    const p = await phone();
    local.set(SAYS, 'cancel');
    expect(await p.unlock.startTrial()).toMatchObject({ started: false, pending: false });
    local.set(SAYS, 'pending');
    expect(await p.unlock.startTrial()).toMatchObject({ started: false, pending: true });
    local.set(SAYS, 'unreachable');
    expect((await p.unlock.startTrial()).problem).toMatch(/App Store could not be reached/);
    expect(p.store.has('trial_started')).toBe(false);
    expect((await p.access()).state).toBe('unstarted');
    // Approved later: the next quiet look finds it.
    local.delete(SAYS);
    local.set(TRIAL, ago(0));
    await p.unlock.check();
    expect((await p.access()).state).toBe('trial');
  });

  it("uses Apple's first day, so a reinstall or a restore gives no second trial", async () => {
    local.set(TRIAL, ago(10));
    const again = await phone();
    expect(await again.unlock.startTrial()).toMatchObject({ started: true, began: local.get(TRIAL) });
    expect(await again.access()).toMatchObject({ state: 'trial', days_left: 4 });

    const restored = await phone();
    const got = await restored.unlock.restore();
    expect(got).toMatchObject({ unlocked: false, began: local.get(TRIAL) });
    expect(await restored.access()).toMatchObject({ state: 'trial', days_left: 4 });

    // Long over: tapping Start brings back a trial that has ended, and the change is refused as it is after any trial.
    local.set(TRIAL, ago(40));
    const old = await phone();
    screen(async () => (await old.unlock.startTrial()).started);
    expect(await old.add()).toBe(402);
    expect((await old.access()).state).toBe('ended');
  });

  it('a trial already begun on this phone keeps its own day', async () => {
    const mine = ago(5);
    const p = await phone({ trial: mine });
    const seen = screen(async () => true);
    expect(await p.add()).toBe(201);
    local.set(TRIAL, ago(1));
    await p.unlock.check();
    await p.unlock.restore();
    expect(p.store.get('trial_started')).toBe(mine);
    expect(seen.times).toBe(0);
  });

  it('a damaged day counts as none, so the trial can still be started', async () => {
    const p = await phone({ trial: 'not a day' });
    expect((await p.unlock.startTrial()).started).toBe(true);
    expect((await p.access()).state).toBe('trial');
  });

  it('the trial alone never unlocks: not by starting, checking or restoring', async () => {
    const p = await phone();
    await p.unlock.startTrial();
    await p.unlock.check();
    expect((await p.unlock.restore()).unlocked).toBe(false);
    expect(await p.unlock.unlocked()).toBe(false);
    expect((await p.access()).recipes).toMatchObject({ free: 25 });
  });

  it('a refunded unlock still locks when only the trial is left, and one empty answer still does not', async () => {
    const p = await phone();
    await p.unlock.startTrial();
    await p.unlock.buy();
    expect(await p.unlock.unlocked()).toBe(true);
    local.delete(BOUGHT);
    await p.unlock.check();
    expect(await p.unlock.unlocked()).toBe(true);
    expect(p.store.get('empty_answers')).toBe(1);
    p.store.set('empty_since', ago(4));
    await p.unlock.check(); await p.unlock.check();
    expect(await p.unlock.unlocked()).toBe(false);
  });

  it('unlocking from the screen makes the change too, and starts no trial', async () => {
    const p = await phone();
    screen(async () => (await p.unlock.buy()).bought);
    expect(await p.add()).toBe(201);
    expect(p.store.has('trial_started')).toBe(false);
    expect((await p.access()).state).toBe('unlocked');
  });
});

describe('everywhere else', () => {
  it('on Android the first change starts the trial by itself, asks nothing, and has no trial to buy', async () => {
    const p = await phone({ apple: false });
    const seen = screen(async () => true);
    local.set(TRIAL, ago(10));                     // means nothing off the iPhone
    expect(storeName()).toBe('Google Play');
    expect((await p.access()).asks_first).toBeUndefined();
    await p.unlock.check();
    expect(p.store.has('trial_started')).toBe(false);
    expect(p.unlock.trialByHand()).toBe(false);
    expect((await p.unlock.startTrial()).problem).toBeTruthy();
    expect(p.store.has('trial_started')).toBe(false);
    expect(await p.add()).toBe(201);
    expect(Date.now() - Date.parse(p.store.get('trial_started') as string)).toBeLessThan(60_000);
    expect(seen.times).toBe(0);
  });

  it('a real Android phone never looks at the pretend Apple switch', () => {
    local.set('lifeis.try-apple-stand-in', 'on');
    const real = (globalThis as any).Capacitor.getPlatform;
    (globalThis as any).Capacitor.getPlatform = () => 'android';
    try { expect(onApple()).toBe(false); expect(storeName()).toBe('Google Play'); } finally { (globalThis as any).Capacitor.getPlatform = real; }
  });
});
