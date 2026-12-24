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
 * What is copied, and only what the signed-in person is already shown: the grocery list (lines still to buy), their own
 * media lists, the planned meals of the coming week (titles), their next two weeks of calendar events (title, day
 * and time; events marked "just me" are left out), and their 25 most recently changed recipes (title, ingredients,
 * steps). It also says which theme is picked, and light, dark or the phone's own, so the cards match (ios/App/Messages/
 * CardPicture.swift); picking another writes it again at once. It is made when the app starts, when the app comes back to the front (at most once every 5 minutes), when the
 * switch is turned on and after an action was applied. The words the extension shows come in the picture, in the app's
 * language.
 *
 * The copy is deleted whenever the app starts or shows its signed-out screen, whenever it starts with the switch off,
 * while the app's cover (Hide now) is up, when a different person signs in (before the new copy is made) and when the
 * person signs out. The extension also ignores a picture whose `at` is more than 24 hours old. Every request is a quiet
 * background request (X-Background): no spinner, no error bar, and it does not count as the person using Life Is.
 * Recipe and event details are kept in memory by id for 10 minutes (a recipe also by its changed time).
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
 * within 24 hours, nothing when stopped, covered or the switch is off, an action applied only once, quiet background
 * requests. A planMeal title longer than 40 characters is refused (the extension cuts it to 40 before it is shown, so
 * a longer one did not come from it).
 * Notes are taken when the app starts, when the page shows again and once a minute while it shows, and never while the
 * switch is off or the app is covered. A fresh picture is written after any were applied.
 * An action is forgotten only when its request succeeded or was refused for good (a 4xx other than 401, 408, 429, or a
 * check that said there is nothing to do). After a network error, a 401, 408, 429 or a 5xx it stays in a small list
 * kept in localStorage (at most 20, each for at most 24 hours from its `at`) and is tried again on the next pass.
 * One small gap remains: the Messages app and the iPhone app are two programs, and a note the extension writes in the
 * instant between the app's read and its remove (LifeIsShare.takeActions) is lost, which is a missed button, never a
 * wrong change. Inside the app, the read and the remove are one step on one queue.
 *
 * In a browser, where the app is only tried out, a test can hand in window.lifeisTryShare (with setPicture, clear,
 * status and takeActions), as for the watch.
 *
 * Compiled in the cloud only; not yet tried on a real iPhone.
 */
import axios from 'axios';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { dateLocale, plural, t } from '../lang.js';
import { LOOK_CHANGED } from './watchCook.js';

export const SHARE_CARDS = {
  name: 'Messages cards',
  sends: "Life Is copies your grocery list, your own media lists, this week's planned meals, your events for the next 2 weeks (not ones marked just me), your 25 most recently changed recipes and which theme you picked. The copy stays on this iPhone, for the Messages app part of Life Is to read. A card goes only to the chat you send it to, through Apple's Messages. A card button changes Life Is only after you tap it.",
};

const KEY = 'lifeis.shareCards';
const CHANGED = 'lifeis-share-cards';
const MOST_LISTS = 40;
const MOST_LINES = 150;
const MOST_STEPS = 100;
const MOST_RECIPES = 25;
const MOST_EVENTS = 40;
const ONE_MINUTE = 60_000;
const FIVE_MINUTES = 5 * ONE_MINUTE;
const TEN_MINUTES = 10 * ONE_MINUTE;
const DAY = 24 * 60 * ONE_MINUTE;
const MOST_PENDING = 20;
const PENDING = 'lifeis.sharePending.';
const MADE_FOR = 'lifeis.shareMadeFor';
const STOP = { stopped: true };

// True while the app's cover (Hide now) is up. Nothing is read, written or applied meanwhile.
let covered = false;
/** Called by App.jsx when the cover goes up (true) and when it comes down (false). */
export function setShareCovered(on) {
  const next = Boolean(on);
  if (next === covered) return;
  covered = next;
  if (covered) clearSharePicture({ all: true });   // the person chose to hide: everything goes
  else if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGED));   // rebuilt once, if anything is running
}
export const shareCovered = () => covered;

/** Recipe and event details kept for 10 minutes: id -> { key, at, data }. Emptied whenever the copy is deleted. */
const details = new Map();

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

// True after the server said the session ran out (a 401), until the person signs in again or signs out by choice.
let sessionExpired = false;
/** Called by App.jsx when a 401 ends the session. The notes waiting for a retry are kept (they are keyed by the person). */
export function markSessionExpired() { sessionExpired = true; }

/**
 * Deletes the copy on this phone. Used when the switch goes off and when the person signs out.
 * After an expired session the waiting Messages card actions are kept, so they can be tried again after sign-in;
 * `all: true` (a sign-out the person chose, Hide now, the switch off) removes them too.
 */
export async function clearSharePicture({ all = false, keepFor = '' } = {}) {
  if (all) sessionExpired = false;
  const keep = sessionExpired && !all;
  epoch += 1;
  details.clear();
  try {
    localStorage.removeItem(MADE_FOR);
    if (!keep) for (const key of Object.keys(localStorage)) if (key.startsWith(PENDING) && key !== `${PENDING}${keepFor}`) localStorage.removeItem(key);
  } catch { /* storage closed */ }
  const p = link();
  if (!p) return;
  try {
    if (keep && typeof p.takeActions === 'function') {
      // The phone's clear() also removes the notes the Messages app left. Take them first and keep them with the others.
      let taken = [];
      try { taken = (await p.takeActions())?.actions; } catch { /* nothing to take */ }
      if (Array.isArray(taken)) {
        const by = new Map();
        for (const a of taken.slice(-MOST_PENDING)) {
          if (a && typeof a.who === 'string' && a.who && (a.kind === 'planMeal' || a.kind === 'groceryDone')) by.set(a.who, [...(by.get(a.who) ?? []), a]);
        }
        for (const [who, more] of by) {
          let list = [];
          try { const old = JSON.parse(localStorage.getItem(`${PENDING}${who}`) ?? '[]'); if (Array.isArray(old)) list = old; } catch { /* none */ }
          try { localStorage.setItem(`${PENDING}${who}`, JSON.stringify([...list, ...more].slice(-MOST_PENDING))); } catch { /* not kept */ }
        }
      }
    }
    await p.clear();
  } catch { /* nothing was written */ }
}

export function setShareCardsOn(on) {
  try { if (on) localStorage.setItem(KEY, 'on'); else localStorage.removeItem(KEY); } catch { return; /* storage closed: stays off */ }
  if (!on) clearSharePicture({ all: true });
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGED));
}

// Counted and cut by what a person sees as one character (emoji and accents), like the Messages extension does.
const letters = (s) => {
  try { if (typeof Intl !== 'undefined' && Intl.Segmenter) return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment); } catch { /* use the fallback */ }
  return [...s];
};
const cut = (words, most) => { const s = String(words ?? '').replace(/\s+/g, ' ').trim(); const all = letters(s); return all.length > most ? `${all.slice(0, most - 1).join('')}…` : s; };
const pad = (n) => String(n).padStart(2, '0');
const dayText = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The words the extension shows, in the app's language. It has English for any that are missing. */
export const shareWords = () => ({
  off: t('Turn on Messages cards in Life Is, under Settings.'),
  stale: t('Open Life Is to bring your cards up to date.'),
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
  kindList: t('List'),
  kindRecipe: t('Recipe'),
  kindEvent: t('Event'),
  tapToVote: t('Tap to vote'),
  steps1: plural(1, '{n} step', '{n} steps', { n: '1' }),
  stepsN: plural(5, '{n} step', '{n} steps', { n: '{n}' }),
  back: t('Back'),
});

/** The look picked in Life Is: the theme showing (none is the classic look), and light, dark or as the phone is set. */
export function cardLook() {
  let mode = 'system';
  try { const c = localStorage.getItem('lifeis.theme'); if (c === 'light' || c === 'dark') mode = c; } catch { /* as the phone is set */ }
  return { theme: document.documentElement.getAttribute('data-theme') ?? 'classic', mode };
}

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

const clockTime = (time) => {
  const [h, min] = String(time).split(':').map(Number);
  return new Date(2000, 0, 1, h, min).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' });
};
const eventWhen = (day, time) => {
  const [y, m, d] = String(day).split('-').map(Number);
  const dayWords = new Date(y, m - 1, d).toLocaleDateString(dateLocale(), { weekday: 'long', month: 'short', day: 'numeric' });
  if (!time) return `${dayWords}, ${t('All day')}`;
  return `${dayWords}, ${clockTime(time)}`;
};

/** Background requests: no spinner, no "can't be reached" bar (reach.js), and not counted as the person using Life Is. */
const quietly = (params) => ({ headers: { 'X-Background': '1' }, quiet: true, ...(params ? { params } : {}) });
const get = async (address, params) => { try { return (await axios.get(address, quietly(params))).data; } catch { return null; } };

/** A detail read, kept in memory for 10 minutes by id (and by the changed time when the list gives one). */
async function getDetail(address, id, changed = '') {
  const key = `${address}|${id}|${changed}`;
  const kept = details.get(address + id);
  if (kept && kept.key === key && Date.now() - kept.at < TEN_MINUTES) return kept.data;
  const data = await get(`${address}${id}`);
  if (data) details.set(address + id, { key, at: Date.now(), data });
  return data;
}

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
  const detail = await inGroups(newest, (r) => getDetail('/api/kitchen/recipes/', r.id, String(r.updated_at ?? '')));
  const recipes = newest.map((r, i) => {
    const d = detail[i];
    if (!d || d.from_book) return null;   // a recipe out of a book is never sent out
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
  const kept = await inGroups(entries, (e) => getDetail('/api/calendar/events/', e.id));
  const events = entries.map((e, i) => (kept[i] && kept[i].just_me === false
    ? { id: `${e.id}-${e.day}`, title: cut(e.title, 80), when: eventWhen(e.day, e.time), ...(e.time ? { time: clockTime(e.time) } : {}) }
    : null)).filter(Boolean);

  const titles = [];
  for (const m of Array.isArray(plan) ? plan : []) {
    const title = cut(m.recipe_title || m.title, 80);
    if (title && !titles.includes(title)) titles.push(title);
  }

  return { at: Date.now(), ...(who ? { who } : {}), words: shareWords(), look: cardLook(), lists, recipes, events, meals: titles.slice(0, 30).map((title) => ({ title })) };
}

/**
 * Starts keeping the picture up to date for a signed-in person. Call it once; it gives back how to stop (which also
 * deletes the copy). With the switch off nothing is written at all, and a copy left from before is deleted once, here.
 * A copy made for a different person is deleted before the new one is made; if the new one cannot be made, none is left.
 */
export function startShareCards({ putAway = true, userId = 'none' } = {}) {
  if (!link()) return () => {};
  sessionExpired = false;   // someone is signed in again
  const who = stampFor(userId);
  let stopped = false;
  let lastAt = 0;
  let written = null;   // { picture, epoch } as last written, so a new look does not need everything read again
  let busy = false;
  let ready = false;   // true once an older copy that is not this person's (or not wanted) is gone
  const appliedKey = `lifeis.shareApplied.${who}`;
  const pendingKey = `${PENDING}${who}`;
  let applied = new Set();   // keys of actions already dealt with, kept for a remount
  try { applied = new Set(JSON.parse(sessionStorage.getItem(appliedKey) ?? '[]')); } catch { /* none kept */ }
  const rememberApplied = (key) => {
    applied.add(key);
    const kept = [...applied].slice(-200);
    applied = new Set(kept);
    try { sessionStorage.setItem(appliedKey, JSON.stringify(kept)); } catch { /* kept here only */ }
  };
  const live = () => !stopped && !covered && shareCardsOn();
  const read = (address, params) => { if (!live()) throw STOP; return axios.get(address, quietly(params)); };
  const write = (address, body) => { if (!live()) throw STOP; return axios.post(address, body, quietly()); };

  // Actions that were taken but not dealt with yet (a network error, a sign-in that ran out, a busy server).
  const keyOf = (action) => `${action.kind}|${Number(action.at)}|${action.kind === 'planMeal' ? action.title : action.id}`;
  const recent = (action) => { const at = Number(action?.at); return Number.isFinite(at) && Date.now() - at <= DAY && at - Date.now() <= ONE_MINUTE; };
  const loadPending = () => {
    try { const list = JSON.parse(localStorage.getItem(pendingKey) ?? '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
  };
  const savePending = (list) => {
    try {
      if (list.length > 0) localStorage.setItem(pendingKey, JSON.stringify(list.slice(-MOST_PENDING)));
      else localStorage.removeItem(pendingKey);
    } catch { /* storage closed: not kept */ }
  };

  /** Tonight's dinner: the same request the Week page's "add a meal" makes (POST /api/kitchen/plan). */
  async function planMeal(action) {
    const whole = String(action.title ?? '').replace(/\s+/g, ' ').trim();
    if (!whole || letters(whole).length > 40) return;   // the Messages app cuts a title to 40 before it shows it: a longer one is not from it
    const title = whole;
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

  /**
   * Answers 'done' (it worked, or was refused for good, or has nothing to do), 'retry' (a network error, a 401, 408, 429
   * or a 5xx: keep it for the next pass) or 'stop' (the switch went off, the app was covered or stopped: keep it).
   */
  async function applyAction(action) {
    const key = keyOf(action);
    if (applied.has(key)) return 'done';   // the same tap, delivered twice
    try {
      if (action.kind === 'planMeal') await planMeal(action); else await groceryDone(action);
    } catch (problem) {
      if (problem === STOP) return 'stop';
      const code = problem?.response?.status;
      if (code === undefined || code === 401 || code === 408 || code === 429 || code >= 500) return 'retry';
    }
    rememberApplied(key);
    return 'done';
  }

  /** Takes what the Messages app left, adds it to what was waiting, and applies it one at a time. Only while the switch is on. */
  async function takeAndApply() {
    if (busy || !ready || !live()) return;
    const p = link();
    if (typeof p.takeActions !== 'function') return;
    busy = true;
    try {
      let taken = [];
      try { taken = (await p.takeActions())?.actions; } catch { /* nothing to take */ }
      let list = loadPending();
      if (Array.isArray(taken)) {
        for (const action of taken.slice(-MOST_PENDING)) {
          if (!action || (action.kind !== 'planMeal' && action.kind !== 'groceryDone')) continue;   // not ours
          if (typeof action.who !== 'string' || action.who !== who) continue;   // for someone else, or an older extension
          if (!recent(action) || list.some((x) => keyOf(x) === keyOf(action))) continue;   // too old, from the future, or already here
          list.push(action);
        }
      }
      list = list.filter((x) => x && recent(x)).slice(-MOST_PENDING);
      if (!live()) return;
      savePending(list);   // kept before any request, so nothing taken is lost if the app is closed now
      if (list.length === 0) return;
      const left = [];
      let changed = false;
      for (let i = 0; i < list.length; i += 1) {
        if (!live()) { left.push(...list.slice(i)); break; }
        const verdict = await applyAction(list[i]);
        if (verdict === 'done') { changed = true; continue; }
        left.push(list[i]);
        if (verdict === 'stop') { left.push(...list.slice(i + 1)); break; }
      }
      if (live()) savePending(left);
      if (changed) { lastAt = 0; await refresh(true); }
    } finally { busy = false; }
  }

  /** Makes the picture and writes it. Without `force`, at most once every 5 minutes. */
  async function refresh(force) {
    if (!ready || !live()) return;
    if (!force && Date.now() - lastAt < FIVE_MINUTES) return;
    lastAt = Date.now();
    const mine = epoch;
    const picture = await buildPicture(who);
    if (!picture) { lastAt = Date.now() - FIVE_MINUTES + ONE_MINUTE; return; }   // could not read: try again in a minute
    if (!live() || mine !== epoch) return;
    try {
      await link().setPicture({ picture: JSON.stringify(picture) });
      written = { picture, epoch };
      try { localStorage.setItem(MADE_FOR, who); } catch { /* not kept */ }
    } catch { /* no shared space: nothing is shared */ }
  }

  const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';
  const showing = () => { if (visible()) { takeAndApply().then(() => refresh(false)); } };
  // Another theme, or light or dark: the same picture with the new look.
  const recolor = async () => {
    if (!written || written.epoch !== epoch || !live()) return;   // deleted since: only a fresh one is written
    const picture = { ...written.picture, look: cardLook() };
    written = { picture, epoch };
    try { await link().setPicture({ picture: JSON.stringify(picture) }); } catch { /* the next refresh has it */ }
  };
  const switched = () => { lastAt = 0; refresh(true); };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', showing);
  window.addEventListener(CHANGED, switched);
  window.addEventListener(LOOK_CHANGED, recolor);
  const timer = setInterval(() => { if (visible()) takeAndApply(); }, Number.isFinite(link().actionsEvery) && link().actionsEvery >= 100 ? link().actionsEvery : ONE_MINUTE);

  // First, whatever an earlier start left is dealt with: nothing is kept with the switch off, and a copy made for another
  // person is deleted BEFORE this person's is built (if the build fails, none is left).
  (async () => {
    if (!shareCardsOn()) await clearSharePicture({ all: true });
    else {
      let made = null;
      try { made = localStorage.getItem(MADE_FOR); } catch { /* unknown */ }
      if (made !== who) await clearSharePicture({ keepFor: who });   // this person's own waiting notes stay
    }
    ready = true;
    if (stopped) return;
    await refresh(true);
    await takeAndApply();
  })();
  return () => {
    stopped = true;
    clearInterval(timer);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', showing);
    window.removeEventListener(CHANGED, switched);
    window.removeEventListener(LOOK_CHANGED, recolor);
    clearSharePicture();
  };
}
