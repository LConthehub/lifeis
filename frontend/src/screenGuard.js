/**
 * What the pages keep on this device, and tell other tabs, about clearing the screen: signing out when nobody is
 * using Life Is, and Hide now. Plain functions with no React in them, so every tab and every page asks the same way.
 *
 * Kept in this browser's own storage (or the phone app's), and only plain flags and times, never anything a person
 * typed or anything from their records:
 *   lifeis.active   the last time anyone used Life Is in any tab (a time)
 *   lifeis.hide-now "1" when the Hide button is turned on for this device
 *   lifeis.covered  "covered" or "pending" while Life Is is hidden. "pending" means the server has not yet been told
 *                   to sign out. Both cover the screen again after a reload, in every tab.
 * If storage is blocked, the same things are kept in memory, for this tab only.
 */
import { t } from './lang.js';

const ACTIVE = 'lifeis.active';
const HIDE = 'lifeis.hide-now';
const COVER = 'lifeis.covered';

/** What a person reads after the page signed them out for being left alone. */
export const IDLE_NOTICE = t('You were signed out because nobody was using Life Is.');

const memory = {};
const store = {
  get(key) { try { return window.localStorage.getItem(key); } catch { return memory[key] ?? null; } },
  set(key, value) { memory[key] = value; try { window.localStorage.setItem(key, value); } catch { /* kept in memory for this tab */ } },
  remove(key) { delete memory[key]; try { window.localStorage.removeItem(key); } catch { /* nothing to remove */ } },
};

// ---------- use ----------

let lastHere = 0;
let lastWritten = 0;
/** Someone used Life Is in this tab. The time is kept for the other tabs at most every 5 seconds, unless `force`. */
export function markUse(now = Date.now(), force = false) {
  lastHere = now;
  if (force || now - lastWritten >= 5000) { lastWritten = now; store.set(ACTIVE, String(now)); }
}
/** The last time anyone used Life Is in any tab of this browser, or in this one. */
export function lastUse() {
  const other = Number(store.get(ACTIVE));
  return Math.max(lastHere, Number.isFinite(other) ? other : 0);
}
/** Forget past use (a new sign-in starts from now). A cooking timer's hold from before goes too. */
export function resetUse(now = Date.now()) { lastHere = now; lastWritten = now; store.set(ACTIVE, String(now)); store.remove(HELD); }

// ---------- a running cooking timer ----------

/**
 * While Start cooking has a timer running, the idle clock waits: the person is cooking, not gone. The page keeps the time
 * the last of its timers ends (`lifeis.held-until`), so every tab sees it, and a tablet that slept still knows when the wait
 * ended. Up to that time counts as use; after it, the idle clock starts again from that time. Hide now and Sign out do not
 * look at it.
 */
const HELD = 'lifeis.held-until';
/** The idle clock waits until `until` (a time). 0 takes the wait away. */
export function holdUseUntil(until) {
  if (until) store.set(HELD, String(until)); else store.remove(HELD);
}
/** The time the idle clock waits until, or 0. It can be in the past: then it is only the last moment that counted as use. */
export function heldUntil() {
  const kept = Number(store.get(HELD));
  return Number.isFinite(kept) && kept > 0 ? kept : 0;
}

// ---------- Hide now ----------

/** Whether the Hide button is turned on for this device. Off until the person turns it on. */
export const hideNowOn = () => store.get(HIDE) === '1';
export function setHideNowOn(on) {
  if (on) store.set(HIDE, '1'); else store.remove(HIDE);
  window.dispatchEvent(new Event('lifeis:hide-changed'));
}
/** 'covered', 'pending' (the server is not yet told) or null. */
export function coverState() {
  const v = store.get(COVER);
  return v === 'covered' || v === 'pending' ? v : null;
}
export function setCoverState(state) {
  if (state) store.set(COVER, state); else store.remove(COVER);
}

// ---------- other tabs ----------

const TELL = 'lifeis.tell';
const tabId = Math.random().toString(36).slice(2);
let channel = null;
try { channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('lifeis-screen') : null; } catch { channel = null; }

/** Tell the other tabs of this browser that this one signed out ('out') or covered the screen ('cover'). */
export function tellOtherTabs(kind) {
  const message = { id: tabId, kind, t: Date.now() };
  try { channel?.postMessage(message); } catch { /* the storage write below still reaches them */ }
  try { window.localStorage.setItem(TELL, JSON.stringify(message)); } catch { /* blocked storage: the channel above is what is left */ }
}

/** Calls `handle(kind)` when another tab signs out or covers. Returns the way to stop listening. */
export function onOtherTabs(handle) {
  const seen = new Set();
  const take = (message) => {
    if (!message || message.id === tabId || seen.has(message.t + message.id)) return;
    seen.add(message.t + message.id);
    handle(message.kind);
  };
  const fromChannel = (event) => take(event.data);
  const fromStorage = (event) => {
    if (event.key !== TELL || !event.newValue) return;
    try { take(JSON.parse(event.newValue)); } catch { /* not ours */ }
  };
  channel?.addEventListener('message', fromChannel);
  window.addEventListener('storage', fromStorage);
  return () => { channel?.removeEventListener('message', fromChannel); window.removeEventListener('storage', fromStorage); };
}

// ---------- a shield, put up before anything can be drawn ----------

/**
 * A blank cover in the page's own background, put straight into the page (not through React), so it is there at the
 * moment a tab wakes or comes back from the browser's memory, before the page has had time to draw what it held.
 * It holds no words, no name and no picture.
 */
export const shield = {
  show() {
    if (typeof document === 'undefined' || document.getElementById('lifeis-shield')) return;
    const cover = document.createElement('div');
    cover.id = 'lifeis-shield';
    cover.setAttribute('role', 'presentation');
    cover.className = 'fixed inset-0 z-[2147483647] bg-paper dark:bg-night';
    // Not just a class: the cover has to hold even before the page's styles have loaded.
    cover.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:' + (window.getComputedStyle(document.body).backgroundColor || '#f1e5c8');
    document.body.appendChild(cover);
  },
  hide() { document.getElementById('lifeis-shield')?.remove(); },
};

// ---------- signing out on the server: one request, and nobody signs in until it is confirmed ----------

const SIGNOUT = 'lifeis.signout';
const LEASE = 'lifeis.signout-lease';
let inflight = null;

/** Whether a sign-out was started in any tab of this browser and the server has not yet confirmed it. */
export const signOutPending = () => store.get(SIGNOUT) === 'pending';
/** Written BEFORE the logout request is sent, and cleared only when the server confirms. A sign-in clears nothing. */
export function markSignOutPending() { store.set(SIGNOUT, 'pending'); }
/** No sign-in (password, passkey, second step, demo, first setup) while a sign-out is in flight or not yet confirmed, here or in another tab. */
export const signInBlocked = () => signOutPending() || inflight !== null;
/** Only a success answer, or a 401 (no such session), confirms a sign-out. A network error, a timeout, a 5xx or anything else does not. */
export const confirmsSignOut = (status) => typeof status === 'number' && ((status >= 200 && status < 300) || status === 401);

/**
 * Finishes a pending sign-out, with one request per tab at a time (the same promise is handed to every caller). `post()`
 * sends the logout and answers the HTTP status, or null when no answer came. Across tabs it takes the Web Locks lock
 * "lifeis-logout" where the browser has one, and asks again inside it whether another tab has already confirmed.
 * Without Web Locks it uses a 15-second lease kept in storage (see the comment below for what that cannot cover).
 * Answers true once the server has confirmed (or another tab did).
 */
export function finishSignOut(post) {
  if (inflight) return inflight;
  const run = async () => {
    if (!signOutPending()) return true; // another tab got the answer first
    const ok = confirmsSignOut(await post());
    if (ok) store.remove(SIGNOUT); // cleared here and nowhere else
    return ok;
  };
  const withLease = async () => {
    // No Web Locks: a tab that sees a live lease waits for the other tab's answer. This cannot make two tabs that read the
    // lease in the same instant take turns, and a tab that closes mid-request leaves its lease up to 15 seconds. Both only
    // cost an extra logout (harmless), never a sign-in: signing in stays blocked while the flag is pending.
    for (let waited = 0; Number(store.get(LEASE)) > Date.now() && waited < 16000; waited += 250) {
      await new Promise((r) => setTimeout(r, 250));
      if (!signOutPending()) return true;
    }
    store.set(LEASE, String(Date.now() + 15000));
    try { return await run(); } finally { store.remove(LEASE); }
  };
  inflight = (async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.locks?.request) return await navigator.locks.request('lifeis-logout', run);
      return await withLease();
    } catch { return false; } finally { inflight = null; }
  })();
  return inflight;
}

/** Leaving a Life Is: forget what a sign-out in progress or a cover left behind, so the next Life Is starts clean. */
export function clearSignOutState() {
  store.remove(SIGNOUT); store.remove(LEASE); store.remove(COVER);
}
