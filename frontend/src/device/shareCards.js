/**
 * Cards for the iPhone's Messages app, from the pages' side. Only the iPhone app has it (LifeIsShare.swift keeps the
 * picture, and the Messages extension in frontend/ios/App/Messages reads it). Everywhere else this does nothing.
 *
 * The Messages extension cannot run these pages or open the encrypted database, so the iPhone app hands it a
 * "share picture": one piece of JSON text kept in a shared space on the phone (an App Group). The picture is a plain
 * copy, so it is written ONLY when the person turns "Messages cards" on in Settings. The switch is off until then
 * and is kept per phone, in this app's own storage (like voice search on Android). Turning it off, or signing out,
 * deletes the copy.
 *
 * What is copied, and only what the signed-in person is already shown: the grocery list (lines still to buy), the
 * lists they made, the planned meals of the coming week (titles), their next two weeks of calendar events (title, day
 * and time; events marked "just me" are left out), and their 25 most recently changed recipes (title, ingredients,
 * steps). It is made when the app starts, when the app comes back to the front (at most once a minute) and when the
 * switch is turned on. The words the extension shows come in the picture, in the app's language.
 *
 * Two card buttons can change things, only after the person taps them. The Messages app cannot reach the database, so
 * it leaves a note ("shareActions" in the shared space) and takeActions() hands the notes over (and removes them):
 *   { kind: 'planMeal', title, recipeId?, at, who }  puts a meal on today's dinner. Same request as the Week page's add
 *     (POST /api/kitchen/plan { day, meal: 'dinner', title } or { ..., recipe_id }). recipeId is used only when this
 *     person has a recipe with that id AND that title (GET /api/kitchen/recipes); otherwise the title alone is used.
 *     Nothing is added when tonight's dinner already has the same meal.
 *   { kind: 'groceryDone', id, text, at, who }  ticks a grocery line, only when this person's own fresh list has that id
 *     with the same text and the line is not done. Same request as watchHome.js (POST /api/kitchen/grocery/:id/tick
 *     { done: true, put_away }), with the same adult-or-not put_away rule.
 * Guards, as in watchHome.js: `who` must be this person's stamp (the stamp watchHome.js uses, also in the picture), `at`
 * within 24 hours, nothing when stopped or the switch is off, an action applied only once, quiet background requests.
 * Notes are taken when the app starts, when the page shows again and once a minute while it shows, and never while the
 * switch is off. A fresh picture is written after any were applied.
 *
 * In a browser, where the app is only tried out, a test can hand in window.lifeisTryShare (with setPicture, clear,
 * status and takeActions), as for the watch.
 *
 * Compiled in the cloud only; not yet tried on a real iPhone.
 */
import axios from 'axios';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { dateLocale, t } from '../lang.js';

export const SHARE_CARDS = {
  name: 'Messages cards',
  sends: "Life Is copies your grocery list, the lists you made, this week's planned meals, your events for the next 2 weeks and your 25 most recently changed recipes to a file on this iPhone. The Messages app part of Life Is reads that file so you can pick something to send. The copy stays on this iPhone. A card goes only to the chat you send it to, through Apple's Messages. A card can ask Life Is to add tonight's meal or check off a grocery line, but only after you tap its button.",
};

const KEY = 'lifeis.shareCards';
const CHANGED = 'lifeis-share-cards';
const MOST_LISTS = 40;
const MOST_LINES = 150;
const MOST_STEPS = 100;
const MOST_RECIPES = 25;
const MOST_EVENTS = 40;
const ONE_MINUTE = 60_000;
const DAY = 24 * 60 * ONE_MINUTE;
const STOP = { stopped: true };

const standIn = () => (typeof window !== 'undefined' ? window.lifeisTryShare : undefined);
const onIphone = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
let plugin = null;
function link() {
  const tryOut = standIn();
  if (tryOut) return tryOut;
  if (!onIphone()) return null;
  if (!plugin) plugin = registerPlugin('LifeIsShare');
  return plugin;
}

/** Whether this is the iPhone app (or a test with a stand-in), where Messages cards can be offered at all. */
export const shareCardsOffered = () => Boolean(link());

/** Whether the person has turned Messages cards on, on this phone. */
export function shareCardsOn() {
  try { return shareCardsOffered() && localStorage.getItem(KEY) === 'on'; } catch { return false; }
}

/** Whether the shared space on this phone can be opened. Writes nothing. */
export async function shareCardsCan() {
  const p = link();
  if (!p) return false;
  try { return Boolean((await p.status())?.available); } catch { return false; }
}

// Bumped whenever the copy is deleted, so a picture that was still being made is thrown away, not written.
let epoch = 0;

/** Deletes the copy on this phone. Used when the switch goes off and when the person signs out. */
export async function clearSharePicture() {
  epoch += 1;
  const p = link();
  if (!p) return;
  try { await p.clear(); } catch { /* nothing was written */ }
}

export function setShareCardsOn(on) {
  try { if (on) localStorage.setItem(KEY, 'on'); else localStorage.removeItem(KEY); } catch { return; /* storage closed: stays off */ }
  if (!on) clearSharePicture();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGED));
}

const cut = (words, most) => { const s = String(words ?? '').replace(/\s+/g, ' ').trim(); return s.length > most ? `${s.slice(0, most - 1)}…` : s; };
const pad = (n) => String(n).padStart(2, '0');
const dayText = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The words the extension shows, in the app's language. It has English for any that are missing. */
export const shareWords = () => ({
  off: t('Turn on Messages cards in Life Is, under Settings.'),
  send: t('Send a card'),
  list: t('A list'),
  recipe: t('A recipe'),
  event: t('An event'),
  vote: t('Dinner vote'),
  grab: t('Can you grab this?'),
  pickList: t('Choose a list'),
  pickRecipe: t('Choose a recipe'),
  pickEvent: t('Choose an event'),
  pickMeals: t('Pick 2 to 4 meals'),
  pickLine: t('Choose a grocery line'),
  nothing: t('Nothing to choose yet.'),
  lines1: t('1 line'),
  linesN: t('{n} lines', { n: '{n}' }),
  andMore: t('and {n} more', { n: '{n}' }),
  ingredients: t('Ingredients'),
  steps: t('Steps'),
  question: t("What's for dinner?"),
  tapOne: t('Tap your choice.'),
  vote1: t('1 vote'),
  voteN: t('{n} votes', { n: '{n}' }),
  yours: t('Your vote'),
  gotIt: t('Got it'),
  readOnly: t('Read only. Your own copy in Life Is is not changed.'),
  addToMessage: t('Add to message'),
  pressSend: t('Press send to share it.'),
  cancel: t('Cancel'),
  grabNote: t("Tapping Got it does not change anyone's grocery list."),
  planWinner: t("Put the winner on tonight's plan"),
  winnerSoFar: t('Winner so far: {title}', { title: '{title}' }),
  checkOff: t('Check it off my list'),
  actionSaved: t('Saved. Life Is does it the next time it opens.'),
});

/** A grocery line as the picture and the cards write it. */
const groceryText = (g) => cut(g.amount ? `${g.label} (${g.amount})` : g.label, 80);
const randomHex = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
/** The random stamp for this person on this phone: the same value watchHome.js uses, so one person has one stamp. */
function stampFor(userId) {
  const key = `lifeis.watchWho.${userId}`;
  try {
    let stamp = localStorage.getItem(key);
    if (!stamp) { stamp = randomHex(); localStorage.setItem(key, stamp); }
    return stamp;
  } catch { return randomHex(); }
}

const eventWhen = (day, time) => {
  const [y, m, d] = String(day).split('-').map(Number);
  const dayWords = new Date(y, m - 1, d).toLocaleDateString(dateLocale(), { weekday: 'long', month: 'short', day: 'numeric' });
  if (!time) return `${dayWords}, ${t('All day')}`;
  const [h, min] = String(time).split(':').map(Number);
  return `${dayWords}, ${new Date(2000, 0, 1, h, min).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })}`;
};

const get = async (address, params) => { try { return (await axios.get(address, { params })).data; } catch { return null; } };

/** Runs `job` over `items`, a few at a time, and gives back the results in order. */
async function inGroups(items, job, size = 5) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...await Promise.all(items.slice(i, i + size).map(job)));
  return out;
}

/** The picture for the extension. Gives null when nothing could be read (for example after signing out). */
export async function buildPicture(who = null) {
  const now = new Date();
  const today = dayText(now);
  const [grocery, mediaLists, plan, recipeList, calendar] = await Promise.all([
    get('/api/kitchen/grocery'),
    get('/api/media/lists'),
    get('/api/kitchen/plan', { start: today, days: 7 }),
    get('/api/kitchen/recipes'),
    get('/api/calendar', { start: today, days: 14 }),
  ]);
  if (!grocery && !mediaLists && !plan && !recipeList && !calendar) return null;

  const lists = [];
  const open = (Array.isArray(grocery) ? grocery : []).filter((g) => !g.done && String(g.label ?? '').trim());
  if (open.length > 0) {
    const shown = open.slice(0, MOST_LINES);
    lists.push({ id: 'grocery', name: cut(t('Groceries'), 60), lines: shown.map(groceryText), ids: shown.map((g) => Number(g.id)) });
  }
  // Only lists the person owns: a list someone else shared is theirs to send.
  const mine = (Array.isArray(mediaLists) ? mediaLists : []).filter((l) => l.mine && l.count > 0).slice(0, MOST_LISTS - lists.length);
  const full = await inGroups(mine, (l) => get(`/api/media/lists/${l.id}`));
  mine.forEach((l, i) => {
    const entries = full[i]?.entries;
    if (!Array.isArray(entries) || entries.length === 0) return;
    lists.push({ id: `media-${l.id}`, name: cut(l.name, 60), lines: entries.slice(0, MOST_LINES).map((e) => cut(e.year ? `${e.title} (${e.year})` : e.title, 80)) });
  });

  const newest = (Array.isArray(recipeList) ? recipeList : []).slice().sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? ''))).slice(0, MOST_RECIPES);
  const detail = await inGroups(newest, (r) => get(`/api/kitchen/recipes/${r.id}`));
  const recipes = newest.map((r, i) => {
    const d = detail[i];
    if (!d) return null;
    return {
      id: Number(r.id),
      title: cut(r.title, 80),
      ingredients: (d.ingredients ?? []).slice(0, MOST_LINES).map((x) => cut(x.text, 200)).filter(Boolean),
      steps: (d.steps ?? []).slice(0, MOST_STEPS).map((x) => cut(x.text, 500)).filter(Boolean),
    };
  }).filter(Boolean);

  // Events: the day's entries of the calendar that are events. One marked "just me" is left out; so is one that cannot be read.
  const seen = new Set();
  const entries = (Array.isArray(calendar) ? calendar : []).filter((e) => e.kind === 'event' && Number.isInteger(e.id)).filter((e) => {
    const key = `${e.id}-${e.day}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, MOST_EVENTS);
  const kept = await inGroups(entries, (e) => get(`/api/calendar/events/${e.id}`));
  const events = entries.map((e, i) => (kept[i] && kept[i].just_me === false
    ? { id: `${e.id}-${e.day}`, title: cut(e.title, 80), when: eventWhen(e.day, e.time), place: '' }
    : null)).filter(Boolean);

  const titles = [];
  for (const m of Array.isArray(plan) ? plan : []) {
    const title = cut(m.recipe_title || m.title, 80);
    if (title && !titles.includes(title)) titles.push(title);
  }

  return { at: Date.now(), ...(who ? { who } : {}), words: shareWords(), lists, recipes, events, meals: titles.slice(0, 30).map((title) => ({ title })) };
}

/**
 * Starts keeping the picture up to date for a signed-in person. Call it once; it gives back how to stop (which also
 * deletes the copy). With the switch off nothing is written at all.
 */
export function startShareCards({ putAway = true, userId = 'none' } = {}) {
  if (!link()) return () => {};
  const who = stampFor(userId);
  let stopped = false;
  let lastAt = 0;
  let busy = false;
  const appliedKey = `lifeis.shareApplied.${who}`;
  let applied = new Set();   // keys of actions already applied, kept for a remount
  try { applied = new Set(JSON.parse(sessionStorage.getItem(appliedKey) ?? '[]')); } catch { /* none kept */ }
  const rememberApplied = (key) => {
    applied.add(key);
    const kept = [...applied].slice(-200);
    applied = new Set(kept);
    try { sessionStorage.setItem(appliedKey, JSON.stringify(kept)); } catch { /* kept here only */ }
  };
  const live = () => !stopped && shareCardsOn();
  const quiet = (params) => ({ headers: { 'X-Background': '1' }, quiet: true, ...(params ? { params } : {}) });
  const read = (address, params) => { if (!live()) throw STOP; return axios.get(address, quiet(params)); };
  const write = (address, body) => { if (!live()) throw STOP; return axios.post(address, body, quiet()); };

  /** Tonight's dinner: the same request the Week page's "add a meal" makes (POST /api/kitchen/plan). */
  async function planMeal(action) {
    const title = cut(action.title, 40);
    if (!title) return;
    const today = dayText(new Date());
    // The recipe id only means something in the sender's Life Is: use it only when this person has that recipe with that title.
    let recipeId = null;
    const wanted = Number(action.recipeId);
    if (Number.isInteger(wanted) && wanted > 0) {
      const recipes = (await read('/api/kitchen/recipes')).data;
      const found = (Array.isArray(recipes) ? recipes : []).find((r) => Number(r.id) === wanted && cut(r.title, 40).toLowerCase() === title.toLowerCase());
      if (found) recipeId = wanted;
    }
    const plan = (await read('/api/kitchen/plan', { start: today, days: 1 })).data;
    const same = (Array.isArray(plan) ? plan : []).some((m) => m.day === today && m.meal === 'dinner' && !m.any_time
      && ((recipeId !== null && Number(m.recipe_id) === recipeId) || cut(m.recipe_title || m.title, 40).toLowerCase() === title.toLowerCase()));
    if (same) return;   // tonight already has it
    await write('/api/kitchen/plan', { day: today, meal: 'dinner', ...(recipeId !== null ? { recipe_id: recipeId } : { title }) });
  }

  /** The same tick the Groceries page makes (POST /api/kitchen/grocery/:id/tick), only for a line that still matches. */
  async function groceryDone(action) {
    const id = Number(action.id);
    if (!Number.isInteger(id) || id <= 0) return;
    const text = cut(action.text, 80);
    const list = (await read('/api/kitchen/grocery')).data;
    const line = (Array.isArray(list) ? list : []).find((g) => Number(g.id) === id);
    if (!line || line.done || !text || groceryText(line) !== text) return;
    await write(`/api/kitchen/grocery/${id}/tick`, { done: true, put_away: putAway });
  }

  async function applyAction(action) {
    if (!action || (action.kind !== 'planMeal' && action.kind !== 'groceryDone')) return;   // not ours
    if (typeof action.who !== 'string' || action.who !== who) return;   // for someone else, or an older extension
    const at = Number(action.at);
    if (!Number.isFinite(at) || Date.now() - at > DAY || at - Date.now() > ONE_MINUTE) return;   // too old, or from the future
    const key = `${action.kind}|${at}|${action.kind === 'planMeal' ? action.title : action.id}`;
    if (applied.has(key)) return;   // the same tap, delivered twice
    rememberApplied(key);
    if (action.kind === 'planMeal') await planMeal(action); else await groceryDone(action);
  }

  /** Takes what the Messages app left and applies it, one at a time. Only while the switch is on. */
  async function takeAndApply() {
    if (busy || !live()) return;
    const p = link();
    if (typeof p.takeActions !== 'function') return;
    busy = true;
    try {
      let taken = [];
      try { taken = (await p.takeActions())?.actions; } catch { /* nothing to take */ }
      if (!Array.isArray(taken) || taken.length === 0) return;
      for (const action of taken.slice(-20)) {
        if (!live()) return;   // switched off meanwhile: the rest is dropped
        try { await applyAction(action); } catch { /* refused or failed: nothing changed */ }
      }
      lastAt = 0;
      await refresh(true);
    } finally { busy = false; }
  }

  async function refresh(force) {
    if (stopped || !shareCardsOn()) return;
    if (!force && Date.now() - lastAt < ONE_MINUTE) return;
    lastAt = Date.now();
    const mine = epoch;
    const picture = await buildPicture(who);
    if (stopped || !picture || mine !== epoch || !shareCardsOn()) return;
    try { await link().setPicture({ picture: JSON.stringify(picture) }); } catch { /* no shared space: nothing is shared */ }
  }

  const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';
  const showing = () => { if (visible()) { takeAndApply().then(() => refresh(false)); } };
  const switched = () => { lastAt = 0; refresh(true); };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', showing);
  window.addEventListener(CHANGED, switched);
  const timer = setInterval(() => { if (visible()) takeAndApply(); }, Number.isFinite(link().actionsEvery) && link().actionsEvery >= 100 ? link().actionsEvery : ONE_MINUTE);
  refresh(true).then(() => takeAndApply());
  return () => {
    stopped = true;
    clearInterval(timer);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', showing);
    window.removeEventListener(CHANGED, switched);
    clearSharePicture();
  };
}
