// A recipe's web page (or a recipe's words) shared to Life Is from another app, handed to the Recipes page.
//
// Like photoHandoff.js, it is held in memory only and given out once. device/sharedIn.js puts it here when the phone
// says something was shared; Recipes.jsx opens it as a draft. Nothing is saved until the person saves it.
import { noteParts } from './noteLinks.js';

const held = [];   // { url }, { url, page } or { text }, the oldest first
let kept = 0;
let ask = null;
const listeners = new Set();

/**
 * What was shared, as something the import screen can use: { url } when there is a web address in it (browsers and apps
 * often put the page's title in front), otherwise { text }. Null when there is nothing.
 */
export function readShared(words) {
  const text = String(words ?? '').trim();
  if (!text) return null;
  const found = noteParts(text).find((part) => part.href);
  return found ? { url: found.href } : { text: text.slice(0, 20_000) };
}

/**
 * Whether an address is an ordinary public website. One that is not (an address at home, or only numbers) is put in the
 * box but not read until the person taps, so another app can't make Life Is knock on things inside the house.
 */
export function publicAddress(address) {
  let host;
  try { const url = new URL(address); if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return false; host = url.hostname.toLowerCase().replace(/\.$/, ''); } catch { return false; }
  if (!host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host)) return false;
  return !/\.(local|lan|home|internal|intranet|localhost|corp|private|home\.arpa|test|invalid)$/.test(host);
}

export const recipeShared = {
  /** Holds what was shared and tells a page that is already open. `left` is how many more the phone is still keeping. */
  give(shared, left = 0) { held.push(shared); kept = left; for (const fn of [...listeners]) fn(); },
  has() { return held.length > 0; },
  /** The oldest one, once. */
  take() { return held.shift() ?? null; },
  /** How many are waiting, here and on the phone: on an iPhone several can be shared before Life Is is opened. */
  waiting() { return held.length + kept; },
  /** Asks the phone for the next one, once the person is done with this one. device/sharedIn.js says how. */
  next() { if (!held.length && kept > 0) { kept = 0; ask?.(); } },
  from(fn) { ask = fn; },
  /** Calls fn() when something is shared while a page is open. Returns the way to stop. */
  listen(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
