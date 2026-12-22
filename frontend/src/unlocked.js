/**
 * "Life Is is unlocked": what is waiting to be said, from the moment the unlock goes through until the person closes the message.
 * device/unlock.js says it, whichever button was tapped; components/UnlockedDialog.jsx shows it. It is kept here, not in the
 * buttons, because every place with the buttons takes them away as soon as Life Is is unlocked, and their words went too.
 *
 * `how`: 'bought', 'restored' (Restore my purchase), 'found' (a purchase approved later, or found when the app opened), 'code' (Windows).
 */
let saying = null;
let saidAt = 0;
const tell = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event('lifeis-unlocked')); };

export const unlockedSaying = () => saying;

export function sayUnlocked(how) {
  // The app also looks when it comes back from the store's own screen, so one purchase can be found twice: it is said once.
  if (how === 'found' && (saying || Date.now() - saidAt < 60_000)) return;
  saying = how;
  saidAt = Date.now();
  tell();
}

export function closeUnlocked() { saying = null; tell(); }
