/**
 * What the pages keep about signing out (frontend/src/screenGuard.js), read by its address with a stand-in for the browser's
 * storage: a sign-out counts as done only when Life Is confirms it, one request is shared, and nothing but a confirmed
 * answer clears the flag (in particular, not a sign-in and not a new start of the idle time).
 */
import { beforeEach, expect, it } from 'vitest';

const kept = new Map<string, string>();
const fake = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, String(v)); }, removeItem: (k: string) => { kept.delete(k); } };
const g = globalThis as Record<string, unknown>;
g.window = { localStorage: fake, dispatchEvent: () => true, addEventListener: () => {}, removeEventListener: () => {} };
g.BroadcastChannel = undefined; // no open handle in a test
const file = new URL('../../frontend/src/screenGuard.js', import.meta.url).href;
const guard = await import(/* @vite-ignore */ file) as {
  confirmsSignOut: (s: unknown) => boolean; finishSignOut: (post: () => Promise<number | null>) => Promise<boolean>;
  markSignOutPending: () => void; signOutPending: () => boolean; signInBlocked: () => boolean;
  resetUse: (now?: number) => void; lastUse: () => number; markUse: (now?: number, force?: boolean) => void;
};

beforeEach(() => { kept.clear(); });

it('only a success answer, or a 401, confirms a sign-out', () => {
  for (const ok of [200, 204, 401]) expect(guard.confirmsSignOut(ok)).toBe(true);
  for (const no of [null, undefined, 0, 404, 403, 429, 500, 502, 503, 'ok']) expect(guard.confirmsSignOut(no)).toBe(false);
});

it('a failed or unconfirmed logout leaves the flag, and nobody can sign in until a confirmed one clears it', async () => {
  guard.markSignOutPending();
  expect(guard.signInBlocked()).toBe(true);
  expect(await guard.finishSignOut(async () => null)).toBe(false); // no answer
  expect(guard.signOutPending()).toBe(true);
  expect(await guard.finishSignOut(async () => 500)).toBe(false); // a 500
  expect(await guard.finishSignOut(async () => 404)).toBe(false);
  expect(guard.signOutPending()).toBe(true);
  expect(guard.signInBlocked()).toBe(true);
  // Starting the idle time again, or marking use, does not clear it.
  guard.resetUse(); guard.markUse(Date.now(), true);
  expect(guard.signOutPending()).toBe(true);
  expect(await guard.finishSignOut(async () => 204)).toBe(true);
  expect(guard.signOutPending()).toBe(false);
  expect(guard.signInBlocked()).toBe(false);
});

it('one request is shared by every caller, and it blocks sign-in while it is in flight', async () => {
  guard.markSignOutPending();
  let sent = 0; let answer: (s: number) => void = () => {};
  const post = () => { sent += 1; return new Promise<number>((r) => { answer = r; }); };
  const first = guard.finishSignOut(post); const second = guard.finishSignOut(post); const third = guard.finishSignOut(post);
  await new Promise((r) => setTimeout(r, 20));
  expect(guard.signInBlocked()).toBe(true);
  answer(204);
  expect(await Promise.all([first, second, third])).toEqual([true, true, true]);
  expect(sent).toBe(1);
  expect(guard.signInBlocked()).toBe(false);
});

it('when another tab has already confirmed, nothing is sent', async () => {
  let sent = 0;
  expect(await guard.finishSignOut(async () => { sent += 1; return 204; })).toBe(true); // no flag: nothing to finish
  expect(sent).toBe(0);
});

it('without Web Locks, a live lease from another tab is waited for, and its answer is taken', async () => {
  // This Node has Web Locks (navigator.locks), so the page would use them: take them away to test the lease the page falls back on.
  Object.defineProperty(globalThis.navigator, 'locks', { value: undefined, configurable: true });
  try {
    guard.markSignOutPending();
    kept.set('lifeis.signout-lease', String(Date.now() + 600));
    setTimeout(() => kept.delete('lifeis.signout'), 300); // the other tab's logout is confirmed
    let sent = 0;
    expect(await guard.finishSignOut(async () => { sent += 1; return 204; })).toBe(true);
    expect(sent).toBe(0);
    // With no live lease it sends one itself, and leaves no lease behind.
    guard.markSignOutPending();
    expect(await guard.finishSignOut(async () => { sent += 1; return 204; })).toBe(true);
    expect(sent).toBe(1);
    expect(kept.has('lifeis.signout-lease')).toBe(false);
  } finally { delete (globalThis.navigator as unknown as Record<string, unknown>).locks; }
});

it('with Web Locks, the request is sent inside the lock, once', async () => {
  const seen: string[] = [];
  Object.defineProperty(globalThis.navigator, 'locks', { value: { request: async (name: string, run: () => Promise<boolean>) => { seen.push(name); return run(); } }, configurable: true });
  try {
    guard.markSignOutPending();
    let sent = 0;
    expect(await guard.finishSignOut(async () => { sent += 1; return 204; })).toBe(true);
    expect([seen, sent]).toEqual([['lifeis-logout'], 1]);
  } finally { delete (globalThis.navigator as unknown as Record<string, unknown>).locks; }
});

it('the sign-out flag and the idle time are kept apart: an hour-old time is replaced by a new sign-in', () => {
  guard.resetUse(0); // this page has made no use of its own yet (the module's memory is fresh from the tests above)
  kept.set('lifeis.active', String(Date.now() - 3_600_000));
  expect(Date.now() - guard.lastUse()).toBeGreaterThan(3_000_000);
  guard.resetUse();
  expect(Date.now() - guard.lastUse()).toBeLessThan(2000);
});
