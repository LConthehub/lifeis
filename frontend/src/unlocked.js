/**
 * "Life Is is unlocked": what is waiting to be said, from the moment the unlock goes through until the person closes the message.
 * device/unlock.js says it, whichever button was tapped; components/UnlockedDialog.jsx shows it. It is kept here, not in the
 * buttons, because every place with the buttons takes them away as soon as Life Is is unlocked, and their words went too.
 *
 * `how`: 'bought', 'restored' (Restore my purchase), 'found' (a purchase approved later, or found when the app opened), 'code' (Windows).
 */
let saying = null;
let saidAt = 0;
// Trouble showing the message must never make a purchase that went through look as if it failed.
const tell = () => { try { window.dispatchEvent(new Event('lifeis-unlocked')); } catch { /* the unlock itself is already kept */ } };

export const unlockedSaying = () => saying;

export function sayUnlocked(how) {
  // The app also looks when it comes back from the store's own screen, so one purchase can be found twice: it is said once.
  if (how === 'found' && (saying || Date.now() - saidAt < 60_000)) return;
  saying = how;
  saidAt = Date.now();
  tell();
}

export function closeUnlocked() { saying = null; tell(); }
