/**
 * Asking for a rating, in the phone app only: the store's own small rating box (LifeIsReview.swift asks Apple,
 * LifeIsReview.java asks Google Play). Life Is draws nothing, asks no question first and offers nothing for a rating.
 *
 * When: an adult has just finished cooking (Done cooking, then Close or Skip, with no other dish open and no timer
 * running). Never on opening, never part way through. CookingView.jsx says "lifeis-cooked" at that moment; only the
 * phone app's own start (main.jsx) listens, so in a browser, or on a Life Is someone hosts, nothing happens.
 *
 * How often: these two numbers are Life Is's own. The stores have limits too, and either may show nothing:
 * Apple at most 3 times in 365 days, Google Play a limit it does not publish. Neither says whether the box was shown.
 *   COOKING_DAYS  finished cooking on this many different days since the last time it asked
 *   REST_DAYS     at least this many days between one time and the next (about four months, so never more than 3 in a year)
 *
 * Kept on the phone (kept.js, "review"): those days, and the day it last asked. Nothing about the person is sent by Life Is.
 */
export const COOKING_DAYS = 3;
export const REST_DAYS = 122;
/** A breath after the cooking screen closes, so the box does not land under a finger. */
export const PAUSE_MS = 2000;

const dayOf = (now) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** What is kept, read back. Anything unreadable counts as nothing cooked yet, so it can only ask later, never sooner. */
export function readState(text) {
  try {
    const { days, asked } = JSON.parse(text);
    return { days: Array.isArray(days) ? days.filter((d) => typeof d === 'string') : [], asked: typeof asked === 'string' ? asked : null };
  } catch { return { days: [], asked: null }; }
}

/** Today counted as a day of cooking, and whether it is time to ask. */
export function afterCooking({ days, asked }, now) {
  const today = dayOf(now);
  const counted = [...new Set([...days, today])].slice(-COOKING_DAYS);
  const rested = asked === null || daysBetween(asked, today) >= REST_DAYS;
  return { state: { days: counted, asked }, ask: counted.length >= COOKING_DAYS && rested };
}

/** Whether the person is doing nothing else right now: the app is showing, no box is open, and nothing is being typed. */
export function atRest(doc = document) {
  if (doc.visibilityState !== 'visible' || doc.querySelector('[role="dialog"], [data-cooking]')) return false;
  return !/^(INPUT|TEXTAREA|SELECT)$/.test(doc.activeElement?.tagName ?? '');
}

/** Listens for the end of cooking. `ask` opens the store's box; `place` is the page showing, so moving on means not asking. */
export function followCooking({ kept, ask, now = () => new Date(), calm = atRest, place = () => window.location.pathname, pause = () => new Promise((done) => setTimeout(done, PAUSE_MS)) }) {
  const cooked = async () => {
    try {
      const next = afterCooking(readState(await kept.get('review')), now());
      await kept.set('review', JSON.stringify(next.state));
      if (!next.ask) return;
      const was = place();
      await pause();
      if (place() !== was || !calm()) return; // they moved on: the next time they finish cooking will do
      // Written down first, so a phone that can't show the box is not asked again and again.
      await kept.set('review', JSON.stringify({ days: [], asked: dayOf(now()) }));
      await ask();
    } catch (problem) { console.error(problem); } // never shown: a rating is not worth an error
  };
  window.addEventListener('lifeis-cooked', cooked);
  return cooked;
}
