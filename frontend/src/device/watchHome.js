/**
 * The grocery list, today's meals and "add a grocery item" on the Apple Watch, from the pages' side. Only the iPhone
 * app has it (LifeIsWatch.swift talks to the watch app in frontend/ios/App/Watch). Everywhere else this does nothing.
 *
 * The iPhone hands the watch a small picture of what this signed-in person can already see: the grocery list and
 * today's planned meals, with the watch's words in the app's language. It is sent when the app starts, when the app
 * comes back to the front, and after a check or an added line from the watch has been applied. The watch keeps only
 * the last picture.
 *
 * What the person does on the watch comes back as "fromWatch" events: { kind: 'grocery', id, done, at } for a check
 * and { kind: 'addGrocery', text, at } for a typed or dictated line, and { kind: 'outOf', id, at } for "We're out of
 * it" on a pantry food. They are applied through the same addresses the
 * Groceries page uses, one after the other in the order they arrive. A check for a line that is gone is dropped.
 *
 * "We're out of it": the picture also carries the names of up to 150 pantry foods (no amounts), foods running low
 * first. The Pantry page has no button that puts one food on the grocery list (its "running low" button on the
 * Groceries page adds every low food), so an "outOf" adds the food's name through the same address as a typed line
 * and changes nothing in the pantry. Projects with steps are not on the watch yet: the steps address is not here.
 *
 * In a browser, where the app is only tried out, a test can hand in window.lifeisTryWatch (with showHome and
 * addListener), as for the cooking remote.
 *
 * Compiled in the cloud only; not yet tried on a real iPhone and watch.
 */
import axios from 'axios';
import { t } from '../lang.js';
import { onWatch, watchLink } from './watchCook.js';

const MOST_LINES = 150;
const cut = (words, most) => { const s = String(words ?? '').trim(); return s.length > most ? `${s.slice(0, most - 1)}…` : s; };
const dayText = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const MEALS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

/** The words the watch shows, in the app's language. */
const words = () => ({
  groceries: t('Groceries'),
  today: t('Today'),
  cooking: t('Cooking'),
  checked: t('Checked off'),
  add: t('Add to list'),
  addTitle: t('Add a grocery item'),
  noGroceries: t('The grocery list is empty.'),
  nothingToday: t('Nothing planned for today.'),
  outTitle: t("We're out of it"),
  onList: t('On the list'),
  noPantry: t('Nothing in the pantry yet.'),
  waiting: t('Saved. Your iPhone gets it when Life Is opens.'),
});

/** The picture for the watch, from the list and the day's meals the API gave this person. */
export function homePicture(list, meals, today, pantry = []) {
  const lines = Array.isArray(list) ? list : [];
  // Lines still to buy come first, so the cap never hides one of them.
  const ordered = [...lines.filter((g) => !g.done), ...lines.filter((g) => g.done)].slice(0, MOST_LINES);
  const open = lines.filter((g) => !g.done).map((g) => String(g.label ?? '').trim().toLowerCase());
  // Foods running low come first, then A to Z. Names only.
  const foods = (Array.isArray(pantry) ? pantry : []).filter((p) => p && String(p.name ?? '').trim());
  const sorted = [...foods.filter((p) => p.low), ...foods.filter((p) => !p.low)]
    .map((p) => ({ p, name: cut(p.name, 60) }));
  const byName = (a, b) => a.name.localeCompare(b.name);
  const pantryOut = [...sorted.filter((x) => x.p.low).sort(byName), ...sorted.filter((x) => !x.p.low).sort(byName)].slice(0, MOST_LINES);
  return {
    at: Date.now(),
    groceries: ordered.map((g) => ({
      id: Number(g.id),
      text: cut(g.amount ? `${g.label} (${g.amount})` : g.label, 80),
      done: Boolean(g.done),
      ...(g.aisle ? { group: cut(g.aisle, 40) } : {}),
    })),
    today: (Array.isArray(meals) ? meals : []).filter((m) => m.day === today).slice(0, 12).map((m) => ({
      label: cut(m.any_time ? t('Any time') : m.meal_name || t(MEALS[m.meal] ?? 'Dinner'), 30),
      title: cut(m.recipe_title || m.title, 80),
    })),
    pantry: pantryOut.map((x) => ({
      id: Number(x.p.id),
      name: x.name,
      ...(open.includes(x.name.toLowerCase()) ? { onList: true } : {}),
    })),
    words: words(),
  };
}

/**
 * Starts the watch's home pictures and listens for what the watch sends. Call it once for a signed-in person; it gives
 * back how to stop. `putAway` is what ticking a line does on the Groceries page for this person (an adult's check puts
 * the food in the pantry; a kid's does not). With no watch it does nothing at all.
 */
export function startWatchHome({ putAway = true } = {}) {
  const link = watchLink();
  if (!link || typeof link.showHome !== 'function') return () => {};
  let stopped = false;
  const newest = new Map();   // a line's id -> the time of the newest check applied to it
  const newestOut = new Map();   // a pantry food's id -> the time of the newest "out of it" applied to it

  async function send() {
    if (stopped) return;
    let list;
    try { list = (await axios.get('/api/kitchen/grocery')).data; } catch { return; }
    const today = dayText(new Date());
    let meals = [];
    try { meals = (await axios.get('/api/kitchen/plan', { params: { start: today, days: 1 } })).data; } catch { /* no plan to show */ }
    let pantry = [];
    try { pantry = (await axios.get('/api/kitchen/pantry', { params: { look: 1 } })).data.items; } catch { /* no pantry to show */ }
    if (stopped) return;
    try { await Promise.resolve(link.showHome({ home: JSON.stringify(homePicture(list, meals, today, pantry)) })); } catch { /* no watch */ }
  }

  async function apply(message) {
    if (message.kind === 'grocery') {
      const id = Number(message.id);
      if (!Number.isInteger(id)) return;
      const at = Number(message.at) || 0;
      if (at < (newest.get(id) ?? 0)) return;
      const { data } = await axios.get('/api/kitchen/grocery');
      const line = data.find((g) => g.id === id);
      if (!line) return;   // gone since the watch last heard: nothing to do
      newest.set(id, at);
      const done = Boolean(message.done);
      if (line.done !== done) await axios.post(`/api/kitchen/grocery/${id}/tick`, { done, put_away: putAway });
    } else if (message.kind === 'outOf') {
      const id = Number(message.id);
      if (!Number.isInteger(id)) return;
      const at = Number(message.at) || 0;
      if (at <= (newestOut.get(id) ?? 0)) return;   // the same tap, delivered twice
      const { data } = await axios.get('/api/kitchen/pantry', { params: { look: 1 } });
      const food = (data.items ?? []).find((p) => p.id === id);
      if (!food) return;   // gone since the watch last heard: nothing to do
      newestOut.set(id, at);
      const label = cut(food.name, 120);
      const { data: list } = await axios.get('/api/kitchen/grocery');
      if (label && !list.some((g) => !g.done && String(g.label).trim().toLowerCase() === label.toLowerCase())) await axios.post('/api/kitchen/grocery', { label });
    } else if (message.kind === 'addGrocery') {
      const label = cut(message.text, 120);
      if (label) await axios.post('/api/kitchen/grocery', { label });
    }
  }

  // One at a time, in the order they arrived.
  let line = Promise.resolve();
  const heard = (message) => {
    if (!message || (message.kind !== 'grocery' && message.kind !== 'addGrocery' && message.kind !== 'outOf')) return;   // not ours
    line = line.then(() => apply(message)).catch(() => {}).then(send);
  };

  const showing = () => { if (typeof document === 'undefined' || document.visibilityState === 'visible') send(); };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', showing);
  const stopListening = onWatch(heard);
  send();
  return () => {
    stopped = true;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', showing);
    stopListening();
  };
}
