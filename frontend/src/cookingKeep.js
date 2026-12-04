import { useSyncExternalStore } from 'react';

/**
 * What cooking mode keeps on this device. Plain functions, so the cooking screen and App.jsx ask the same way.
 *
 *   lifeis.cooking.layout        "one" or "all": which way the cooking screen is laid out. Only a word.
 *   lifeis.cooking.place.<who>.<recipe>
 *                                the latest place in a dish (the step, what is checked, the servings), and whether the
 *                                server has it yet. So cooking goes on with no connection, and the place is sent when the
 *                                connection is back. Kept for the signed-in person only, and wiped when they sign out.
 *
 * And in memory only (never in storage): the open dishes, held for the screen that stays up after the idle sign-out. They
 * are gone on a reload, on Done cooking, on Sign out, on Hide now, and after 4 hours without a touch.
 */

const LAYOUT = 'lifeis.cooking.layout';
const PLACE = 'lifeis.cooking.place.';

const memory = {};
const store = {
  get(key) { try { return window.localStorage.getItem(key); } catch { return memory[key] ?? null; } },
  set(key, value) { memory[key] = value; try { window.localStorage.setItem(key, value); } catch { /* kept in memory for this tab */ } },
  remove(key) { delete memory[key]; try { window.localStorage.removeItem(key); } catch { /* nothing to remove */ } },
  keys() {
    const found = new Set(Object.keys(memory));
    try { for (let i = 0; i < window.localStorage.length; i += 1) found.add(window.localStorage.key(i)); } catch { /* memory only */ }
    return [...found];
  },
};

export const getLayout = () => (store.get(LAYOUT) === 'all' ? 'all' : 'one');
export const setLayout = (way) => store.set(LAYOUT, way === 'all' ? 'all' : 'one');

// ---------- the latest place in each dish, on this device ----------

const placeKey = (who, recipe) => `${PLACE}${who}.${recipe}`;
/** `record` is { place, pending, title }. `pending` is true until the server has it. */
export const rememberPlace = (who, recipe, record) => store.set(placeKey(who, recipe), JSON.stringify(record));
export const forgetPlace = (who, recipe) => store.remove(placeKey(who, recipe));
export function readPlace(who, recipe) {
  try {
    const record = JSON.parse(store.get(placeKey(who, recipe)) ?? 'null');
    return record && record.place && typeof record.place.updated_at === 'string' ? record : null;
  } catch { return null; }
}
/** Every place kept here for this person: [{ recipe, record }]. */
export function readPlaces(who) {
  const out = [];
  for (const key of store.keys()) {
    if (!key.startsWith(`${PLACE}${who}.`)) continue;
    const recipe = Number(key.slice(`${PLACE}${who}.`.length));
    const record = Number.isInteger(recipe) ? readPlace(who, recipe) : null;
    if (record) out.push({ recipe, record });
  }
  return out;
}
/** Sign out, Hide now: every place kept here goes. */
export function wipePlaces() { for (const key of store.keys()) if (key.startsWith(PLACE)) store.remove(key); }

// ---------- the open dishes, held in memory for the screen that stays up after the idle sign-out ----------

const FOUR_HOURS = 4 * 60 * 60_000;
let kept = null;
let holding = false;
let touched = 0;
const listeners = new Set();
const tell = () => { for (const fn of listeners) fn(); };

/** The cooking screen says what it shows now (dishes, the open one, the layout, the timers). */
export function keepNow(snapshot) { kept = snapshot; }
/** The cooking screen is closing by itself (Done cooking, Leave): nothing is held, unless a sign-out is taking it over. */
export function leaveCooking() { if (!holding) kept = null; }
/** The idle limit ran out: whatever is open is held for the screen that stays up. Answers whether anything is. */
export function holdForSignOut() {
  if (!kept || !kept.dishes?.length) { kept = null; return false; }
  holding = true; touched = Date.now(); tell();
  return true;
}
/** Forget it all at once (Sign out, Hide now, the end of the 4 hours, leaving that screen). */
export function clearKept() { kept = null; holding = false; tell(); }
/** What the signed-out screen shows, or null. */
export const heldDishes = () => (holding ? kept : null);
/** Something is open in a signed-in cooking screen, or held. */
export const cookingOpen = () => Boolean(kept && kept.dishes?.length);
/** A touch on the held screen. */
export function touchHeld() { touched = Date.now(); }
/** True once 4 hours have passed with no touch on the held screen. */
export const heldRanOut = () => holding && Date.now() - touched > FOUR_HOURS;

export const useHeldCooking = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, heldDishes, () => null);
