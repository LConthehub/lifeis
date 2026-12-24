/**
 * The grocery list, today's meals and "add a grocery item" on the Apple Watch, from the pages' side. The iPhone
 * app has it (LifeIsWatch.swift talks to the watch app in frontend/ios/App/Watch). The Android app has a smaller one:
 * an Android watch gets only the grocery list (groceryPicture), and nothing else below is even read for it. Everywhere
 * else this does nothing.
 *
 * It starts only once the person turned "Apple Watch" on in Settings (watchCook.js, WATCH), which says what is copied.
 *
 * The iPhone hands the watch a small picture of what this signed-in person can already see: the grocery list and
 * today's planned meals, with the watch's words in the app's language. It is sent when the app starts, when the app
 * comes back to the front, and after a check or an added line from the watch has been applied. The watch keeps only
 * the last picture.
 *
 * What the person does on the watch comes back as "fromWatch" events: { kind: 'grocery', id, done, at } for a check
 * and { kind: 'addGrocery', text, at } for a typed or dictated line, and { kind: 'outOf', id, at } for "We're out of
 * it" on a pantry food, and { kind: 'trip', store, at } when a store trip is started there. They are applied through the same addresses the
 * Groceries page uses, one after the other in the order they arrive. A check for a line that is gone is dropped.
 *
 * "Out of it": the picture also carries the names of up to 150 pantry foods (no amounts), foods running low
 * first. The Pantry page has no button that puts one food on the grocery list (its "running low" button on the
 * Groceries page adds every low food), so an "outOf" adds the food's name through the same address as a typed line
 * and changes nothing in the pantry.
 *
 * Project steps: the picture also carries up to 12 of this person's open projects that still have a step to do, each
 * with its name and up to 3 next steps (id and text only), from /api/projects and /api/projects/:id, the same
 * addresses the Projects page reads. A "projectStep" event { kind, project, step, at } is checked only when that
 * project and step are in the person's current result and the step is not done; it then does what ticking the step on
 * the Projects page does: PUT /api/projects/steps/:id with { done: true }. Anything else changes nothing.
 *
 * "What's next" on the watch face (a complication, the WatchFace target): the picture also carries `next`, up to 8 timed
 * events still ahead today and tomorrow, soonest first, each { at (ms since 1970), text }. Source: the same address the
 * calendar page and shareCards.js use (GET /api/calendar), events only, with a clock time; all-day items, yearly dates,
 * plans and care visits are left out, and so is any event marked "just me" (read the same way shareCards.js does it).
 * A watch face is seen by other people, so the picture also says `faceWords`: "names" only when this person chose "Say
 * what each thing is" for reminders (settings.say.phone from GET /api/reminders, the exact rule phoneReminders.js uses,
 * where anything but a plain yes is private); otherwise, and when the setting cannot be read, "counts". In "counts"
 * mode the `next` items carry only their time (no `text` at all), so no title can reach the face. The empty picture
 * sent on sign-out has an empty `next` and "counts".
 *
 * The watch face piece (WatchFace/WatchFace.swift) also shows how many lines are still to buy during a store trip. The watch
 * counts them itself from this picture and what was checked there, so a check changes the count at once. `faceWords` also
 * decides whether it may name the store, the project, the dish and the step (setWatchNames in watchCook.js for cooking).
 *
 * `day`: the picture also says which day it was made for (the phone's own date, YYYY-MM-DD, the same as `today` here).
 * The watch face drops the dinner line when that is not the watch's today, and shows only counts (no titles, no dinner)
 * when the copy is more than 3 hours old.
 *
 * Also for the watch's pages: `stores` and each line's `store` (/api/shopping, as the Groceries page lays them out),
 * `things` (your own things, name and place only, from /api/things/items, which leaves out guns and ammunition),
 * `dinner` (tonight's recipe and its steps, so it can be started with the iPhone locked), `agenda` (today's events with
 * names, shown on the watch's Today page only, never written for the face) and `heard` (the newest thing from the watch
 * that has been dealt with, so the watch knows which of its own checks to stop holding). Things and then pantry foods are
 * cut if the picture is too big for Apple's link.
 *
 * `colors`: a few dark colors of the theme picked in Settings, so the watch app matches (watchColors.js).
 *
 * How often things are read (each is a quiet background request, X-Background, so it shows nothing and does not count
 * as the person using Life Is): the grocery list, today's plan and the pantry every 30 seconds while the page shows;
 * the stores every 30 seconds; things, tonight's recipe, the reminders setting, the calendar and each event's "just me" flag at most every 5 minutes; the projects list every
 * 30 seconds, but a project's own steps (GET /api/projects/:id) only when its row in the list changed since last time.
 * Coming back to the front, and anything that arrives from the watch, read the affected parts again at once.
 *
 * Covered: when the app's cover goes up, the signed-in page is taken away, so this stops (and hands the watch the empty
 * picture, see below); nothing new is read or sent until the person uncovers and the page starts again.
 *
 * In a browser, where the app is only tried out, a test can hand in window.lifeisTryWatch (with showHome and
 * addListener), as for the cooking remote. It may also set homeEvery and faceEvery (milliseconds) to look sooner.
 *
 * Compiled in the cloud only; not yet tried on a real iPhone and watch.
 */
import axios from 'axios';
import { t } from '../lang.js';
import { minutesWords } from '../components/CookTimers.jsx';
import { LOOK_CHANGED, nothingCooking, onWatch, setWatchNames, showOnWatch, themeColors, watchIsAndroid, watchLink, watchSteps } from './watchCook.js';

/** Background requests: no spinner, no "can't be reached" bar (reach.js). */
const quietly = (params) => ({ headers: { 'X-Background': '1' }, quiet: true, ...(params ? { params } : {}) });
const DAY = 24 * 60 * 60 * 1000;
/** How often the picture is looked at again while the page is showing. It is sent only if it changed. */
const EVERY = 30_000;
/** How often the reminders setting, the calendar and the events' "just me" flags are read again. */
const FACE_EVERY = 5 * 60_000;
const randomHex = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
/** A random stamp for this person on this phone. It is not the person's id. The watch sends it back with everything it queues. */
function stampFor(userId) {
  const key = `lifeis.watchWho.${userId}`;
  try {
    let stamp = localStorage.getItem(key);
    if (!stamp) { stamp = randomHex(); localStorage.setItem(key, stamp); }
    return stamp;
  } catch { return randomHex(); }
}
const STOP = { stopped: true };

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
  outTitle: t("Out of it"),
  onList: t('On the list'),
  noPantry: t('Nothing in the pantry yet.'),
  waiting: t('Saved. Your iPhone gets it when Life Is opens.'),
  // The watch face (WatchFace target).
  nothingNext: t('Nothing coming up.'),
  dinner: t('Dinner'),
  tomorrow: t('Tomorrow'),
  more1: t('1 more ahead'),
  moreN: t('{n} more ahead', { n: '{n}' }),
  left0: t('Nothing to buy.'),
  leftN: t('{n} to buy', { n: '{n}' }),
  projects: t('Projects'),
  noProjectSteps: t('No project steps to do.'),
  // Home and the pages under it.
  shop: t('Shop'),
  cook: t('Cook'),
  timers: t('Timers'),
  find: t('Find'),
  more: t('More'),
  backButton: t('Back'),
  shopWhere: t('Shop where?'),
  shopping: t('Shopping'),
  shopStart: t('Start shopping'),
  shopDone: t('Done shopping'),
  addOrFind: t('Add or find'),
  addThis: t('Add {name}', { name: '{name}' }),
  tonight: t('Tonight'),
  startCooking: t('Start cooking'),
  doneCooking: t('Done cooking'),
  nextDinner: t('Next: dinner'),
  startOne: t('Start one'),
  minutes: t('{n} min', { n: '{n}' }),
  stopTimer: t('Stop timer'),
  sayFind: t('Say what to find'),
  findElse: t('Find something else'),
  itsIn: t("It's in"),
  noPlace: t('No place set.'),
  notFound: t('Nothing by that name.'),
  doneStep: t('Done, next step'),
  finishProject: t('Finish the project'),
  stepOf: t('Step {n} of {total}'),
  doneButton: t('Done'),
  repair: t('Project'),
  next: t('Next'),
});

const FACE_MOST = 8;
const FACE_TEXT = 60;
const FACE_LOOK = 16;
const FACE_KEEP = 120_000;
/** Whether this person chose to say what each thing is in reminders. Anything but a plain yes is private. Same rule as phoneReminders.js. */
const saying = (settings) => settings?.say?.phone === true;
/** The moment a day ("2026-12-18") and a clock time ("14:30") name, on this phone, in ms since 1970. */
const momentOf = (day, time) => {
  const [y, m, d] = String(day).split('-').map(Number);
  const [h, min] = String(time).split(':').map(Number);
  const at = new Date(y, m - 1, d, h, min).getTime();
  return Number.isFinite(at) ? at : null;
};

/**
 * The timed events still ahead, soonest first, from the calendar's entries. Events only: no all-day items, yearly dates,
 * plans or visits. Not yet checked for "just me": the caller does that.
 */
export function eventsAhead(entries, now = Date.now()) {
  const seen = new Set();
  const found = [];
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || e.kind !== 'event' || e.yearly || !Number.isInteger(e.id) || !/^\d{1,2}:\d{2}$/.test(String(e.time ?? ''))) continue;
    const at = momentOf(e.day, e.time);
    const key = `${e.id}-${e.day}`;
    if (at === null || at <= now || seen.has(key)) continue;
    seen.add(key);
    found.push({ id: e.id, at, title: e.title });
  }
  return found.sort((a, b) => a.at - b.at);
}

const MOST_PROJECTS = 12;
const MOST_STEPS = 6;
const MOST_THINGS = 300;
const MOST_STORES = 12;
/** The most the whole picture may weigh. Apple's link drops one that is too big, and the cooking picture travels with it. */
export const MOST_BYTES = 40_000;
/**
 * This person's open projects that still have a step to do, as the Projects page's own addresses give them. `read` is
 * an axios-style get. Names and step texts only: no notes, costs, dates or pictures.
 */
async function openProjects(read, kept = null) {
  const { data: list } = await read('/api/projects');
  const open = (Array.isArray(list) ? list : [])
    .filter((p) => p && !['done', 'dropped'].includes(p.status) && Number(p.steps_total) > Number(p.steps_done))
    .slice(0, MOST_PROJECTS);
  const found = [];
  const next = new Map();
  for (const p of open) {
    const row = JSON.stringify(p);
    const before = kept?.get(p.id);
    let steps;
    if (before && before.row === row) steps = before.steps;   // the list row did not change: keep the steps from last time
    else {
      const { data } = await read(`/api/projects/${p.id}`);
      steps = (Array.isArray(data?.steps) ? data.steps : []).filter((x) => x && !x.done_on).slice(0, MOST_STEPS)
        .map((x) => ({ id: Number(x.id), text: cut(x.text, 80) }));
    }
    next.set(p.id, { row, steps });
    if (steps.length) found.push({ id: Number(p.id), name: cut(p.name, 60), done: Number(p.steps_done) || 0, total: Number(p.steps_total) || 0, steps });
  }
  if (kept) { kept.clear(); next.forEach((value, key) => kept.set(key, value)); }
  return found;
}

/** Tonight's planned recipe that is not cooked yet, or null. */
const dinnerMeal = (meals, today) => (Array.isArray(meals) ? meals : []).find((m) => m.day === today && m.meal === 'dinner' && !m.any_time && m.recipe_id && !m.cooked_on) ?? null;

/** The stores to offer: the ones with something to get first, then the one picked last, then the rest. */
function storeNames(shop) {
  const names = [...(shop?.stops ?? []).filter((x) => x.store && x.open > 0).map((x) => x.store), ...(shop?.store ? [shop.store] : []), ...(shop?.stores ?? [])];
  return [...new Set(names.map((n) => cut(n, 40)).filter(Boolean))].slice(0, MOST_STORES);
}

/** Takes things, then pantry foods, off the end until the picture is small enough to travel. The grocery list stays. */
function trim(picture) {
  const size = () => new TextEncoder().encode(JSON.stringify(picture)).length;
  for (const key of ['things', 'pantry']) {
    while (size() > MOST_BYTES && picture[key]?.length) picture[key] = picture[key].slice(0, Math.floor(picture[key].length * 0.8));
  }
  return picture;
}

/**
 * The picture for the watch, from the list and the day's meals the API gave this person. `more` is the rest: `shop`
 * (/api/shopping), `things` (/api/things/items), `dinner` (tonight's recipe with its steps), `agenda` (today's events,
 * for the Today page, never for the face) and `heard` (the time of the newest thing from the watch already applied).
 */
export function homePicture(list, meals, today, pantry = [], who = null, face = null, projects = null, more = {}) {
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
  const storeOf = new Map((more.shop?.lines ?? []).filter((l) => l.store).map((l) => [Number(l.id), cut(l.store, 40)]));
  return trim({
    at: Date.now(),
    day: today,
    heard: Number(more.heard) || 0,
    stores: storeNames(more.shop),
    things: (Array.isArray(more.things) ? more.things : []).filter((x) => x && !x.guard && String(x.name ?? '').trim()).slice(0, MOST_THINGS)
      .map((x) => ({ id: Number(x.id), name: cut(x.name, 50), ...(x.place ? { place: cut(x.place, 60) } : {}) })),
    ...(more.dinner ? { dinner: more.dinner } : {}),
    agenda: (Array.isArray(more.agenda) ? more.agenda : []).slice(0, FACE_MOST).map((e) => ({ at: Number(e.at), text: cut(e.text, FACE_TEXT) })),
    ...(who ? { who } : {}),
    groceries: ordered.map((g) => ({
      id: Number(g.id),
      text: cut(g.amount ? `${g.label} (${g.amount})` : g.label, 80),
      done: Boolean(g.done),
      ...(g.aisle ? { group: cut(g.aisle, 40) } : {}),
      ...(storeOf.has(Number(g.id)) ? { store: storeOf.get(Number(g.id)) } : {}),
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
    ...(Array.isArray(projects) ? { projects } : {}),
    words: words(),
    colors: themeColors(),
    // The watch face. Without the person's yes to names, an item is only a time.
    faceWords: face?.names === true ? 'names' : 'counts',
    next: (Array.isArray(face?.next) ? face.next : []).slice(0, FACE_MOST).map((x) => (face.names === true && x.text
      ? { at: Number(x.at), text: cut(x.text, FACE_TEXT) }
      : { at: Number(x.at) })),
  });
}

/** The picture for an Android watch: the same grocery lines, whose they are, and only the words and colors that watch shows. */
export function groceryPicture(list, today, who = null) {
  const { at, groceries, words: all, colors } = homePicture(list, [], today);
  const { addTitle, checked, noGroceries } = all;
  return { at, ...(who ? { who } : {}), groceries, words: { groceries: all.groceries, addTitle, checked, noGroceries, waiting: t('Saved. Your phone gets it when Life Is opens.') }, colors };
}
/** Nothing at all, for whichever watch this is. */
const emptyPicture = (who = null) => (watchIsAndroid() ? groceryPicture([], '', who) : homePicture([], [], dayText(new Date()), [], who, null, []));

/**
 * Starts the watch's home pictures and listens for what the watch sends. Call it once for a signed-in person; it gives
 * back how to stop. `putAway` is what ticking a line does on the Groceries page for this person (an adult's check puts
 * the food in the pantry; a kid's does not). `userId` only picks this person's stamp (`who`) on this phone: every
 * picture carries it, the watch sends it back with everything it queues, and an event with another stamp, or none,
 * or one more than a day old is ignored. With no watch it does nothing at all.
 *
 * When it is stopped (sign out, another person signing in, the page going away) the watch is handed an empty picture,
 * so it does not keep showing one person's things. So is a person who is refused the grocery list.
 */
/** Empties the watch: the app opened with nobody signed in, so nothing of theirs may stay there. Quiet with no watch. */
export function clearWatchHome() {
  setWatchNames(false);
  showOnWatch(nothingCooking());   // a timer left running, or a step on the Lock Screen, was theirs too
  const link = watchLink();
  if (!link || typeof link.showHome !== 'function') return;
  try { Promise.resolve(link.showHome({ home: JSON.stringify(emptyPicture()) })).catch(() => {}); } catch { /* no watch */ }
}

export function startWatchHome({ putAway = true, userId = 'none' } = {}) {
  const link = watchLink();
  if (!link || typeof link.showHome !== 'function') return () => {};
  const who = stampFor(userId);
  let stopped = false;
  let lastShown = '';   // the last picture sent, without its time
  const newest = new Map();   // a line's id -> the time of the newest check applied to it
  const newestOut = new Map();   // a pantry food's id -> the time of the newest "out of it" applied to it
  const newestStep = new Map();   // a project step's id -> the time of the newest check applied to it
  // The newest thing from the watch that has been dealt with. The picture says it back, so the watch knows its marks arrived.
  const heardKey = `lifeis.watchHeard.${who}`;
  let dealt = 0;
  try { dealt = Number(localStorage.getItem(heardKey)) || 0; } catch { /* none kept */ }
  let thingsKept = { at: 0, value: [] };
  let dinnerKept = { key: '', at: 0, value: null };
  const appliedKey = `lifeis.watchApplied.${who}`;
  let applied = new Set();   // "text|at" of every added line already applied, kept for a remount
  try { applied = new Set(JSON.parse(sessionStorage.getItem(appliedKey) ?? '[]')); } catch { /* none kept */ }
  const rememberApplied = (key) => {
    applied.add(key);
    const kept = [...applied].slice(-200);
    applied = new Set(kept);
    try { sessionStorage.setItem(appliedKey, JSON.stringify(kept)); } catch { /* kept here only */ }
  };
  const justMe = new Map();   // an event's id -> { until, hidden: true when it is marked "just me" or could not be read }
  const projectRows = new Map();   // a project's id -> { row (its list entry as text), steps }: its steps are read again only when the row changed
  let faceKept = { at: 0, value: { next: [], names: false } };   // the last reminders setting and calendar read
  let again = true;   // the next send reads the face and the projects afresh (the page came to the front, or the watch sent something)
  const faceEvery = Number.isFinite(link.faceEvery) && link.faceEvery >= 100 ? link.faceEvery : FACE_EVERY;
  const get = (address, params) => { if (stopped) throw STOP; return axios.get(address, quietly(params)); };
  const post = (address, body) => { if (stopped) throw STOP; return axios.post(address, body, quietly()); };
  const put = (address, body) => { if (stopped) throw STOP; return axios.put(address, body, quietly()); };

  const show = async (picture, force) => {
    setWatchNames(picture.faceWords === 'names');
    const same = JSON.stringify({ ...picture, at: 0 });
    if (!force && same === lastShown) return;
    lastShown = same;
    try { await Promise.resolve(link.showHome({ home: JSON.stringify(picture) })); } catch { /* no watch */ }
  };
  const empty = () => emptyPicture(who);

  /** Tonight's recipe with its steps, so the watch can start it with the iPhone locked. Read again when it changes, or now and then. */
  async function dinnerFor(meals, today) {
    const meal = dinnerMeal(meals, today);
    if (!meal) return null;
    const key = `${meal.recipe_id}|${meal.servings ?? ''}|${meal.id}`;
    if (dinnerKept.key === key && Date.now() - dinnerKept.at < faceEvery) return dinnerKept.value;
    try {
      const params = meal.servings ? { servings: meal.servings } : undefined;
      const recipe = (await axios.get(`/api/kitchen/recipes/${meal.recipe_id}`, quietly(params))).data;
      const steps = (await axios.get(`/api/cooking/recipes/${meal.recipe_id}/steps`, quietly(params))).data.steps;
      const value = { id: Number(meal.recipe_id), title: cut(meal.recipe_title || meal.title, 80), steps: watchSteps(steps, recipe, (m) => t('Start {time} timer', { time: minutesWords(m) })).slice(0, 30) };
      dinnerKept = { key, at: Date.now(), value };
      return value;
    } catch { return dinnerKept.key === key ? dinnerKept.value : null; }
  }

  /** Own things and their places, read now and then: they move far less often than the grocery list. */
  async function thingsFor() {
    if (thingsKept.at > 0 && Date.now() - thingsKept.at < faceEvery) return thingsKept.value;
    let value = thingsKept.value;
    try { value = (await axios.get('/api/things/items', quietly())).data; } catch { /* keep what was read */ }
    thingsKept = { at: Date.now(), value };
    return value;
  }

  /** What is next on the watch face: { next, names }. Nothing (and counts only) when the calendar or setting cannot be read. */
  async function faceFor(fresh) {
    if (!fresh && faceKept.at > 0 && Date.now() - faceKept.at < faceEvery) {
      const now = Date.now();
      return { names: faceKept.value.names, next: faceKept.value.next.filter((x) => x.at > now) };   // what passed drops off
    }
    const found = await faceRead();
    faceKept = { at: Date.now(), value: found };
    return found;
  }

  async function faceRead() {
    let names = false;
    try { names = saying((await axios.get('/api/reminders', quietly())).data?.settings); } catch { /* private */ }
    let next = [];
    try {
      const now = Date.now();
      const today = dayText(new Date(now));
      const entries = (await axios.get('/api/calendar', quietly({ start: today, days: 2 }))).data;
      const ahead = eventsAhead(entries, now).slice(0, FACE_LOOK);
      const ids = [...new Set(ahead.map((e) => e.id))].filter((id) => !(justMe.get(id)?.until > now));
      await Promise.all(ids.map(async (id) => {
        let hidden = true;   // an event that cannot be read is left out, as in shareCards.js
        try { hidden = (await axios.get(`/api/calendar/events/${id}`, quietly())).data?.just_me !== false; } catch { /* left out */ }
        justMe.set(id, { until: now + FACE_KEEP, hidden });
      }));
      next = ahead.filter((e) => justMe.get(e.id)?.hidden === false).slice(0, FACE_MOST).map((e) => ({ at: e.at, text: e.title }));
    } catch { /* nothing to show */ }
    return { next, names };
  }

  async function send(force = true) {
    if (stopped) return;
    const heardNow = dealt;   // taken before the list is read, so the picture never claims more than it shows
    let list;
    try { list = (await axios.get('/api/kitchen/grocery', quietly())).data; } catch (problem) {
      const code = problem?.response?.status;
      // Refused (a helper who may not see groceries): show nothing. A network failure keeps the last picture.
      if ((code === 401 || code === 403) && !stopped) await show(empty(), true);
      return;
    }
    const today = dayText(new Date());
    if (watchIsAndroid()) { if (!stopped) await show(groceryPicture(list, today, who), force); return; }
    let meals = [];
    try { meals = (await axios.get('/api/kitchen/plan', quietly({ start: today, days: 1 }))).data; } catch { /* no plan to show */ }
    let pantry = [];
    try { pantry = (await axios.get('/api/kitchen/pantry', quietly({ look: 1 }))).data.items; } catch { /* no pantry to show */ }
    const fresh = again;
    again = false;
    const face = await faceFor(fresh);
    let projects = null;   // no key at all when the projects could not be read
    try {
      if (fresh) projectRows.clear();
      projects = await openProjects((address) => axios.get(address, quietly()), projectRows);
    } catch { /* no projects to show */ }
    let shop = null;
    try { shop = (await axios.get('/api/shopping', quietly())).data; } catch { /* no stores to offer */ }
    const dinner = await dinnerFor(meals, today);
    const things = await thingsFor();
    if (stopped) return;
    const agenda = face.next.filter((e) => dayText(new Date(e.at)) === today);
    await show(homePicture(list, meals, today, pantry, who, face, projects, { shop, things, dinner, agenda, heard: heardNow }), force);
  }

  async function apply(message) {
    if (message.kind === 'trip') {
      const { data } = await get('/api/shopping');
      const store = storeNames(data).find((name) => name === message.store);
      if (store && data.store !== store) await put('/api/shopping/settings', { store });   // what tapping the store on the Groceries page does
    } else if (message.kind === 'grocery') {
      const id = Number(message.id);
      if (!Number.isInteger(id)) return;
      const at = Number(message.at) || 0;
      if (at < (newest.get(id) ?? 0)) return;
      const { data } = await get('/api/kitchen/grocery');
      const line = data.find((g) => g.id === id);
      if (!line) return;   // gone since the watch last heard: nothing to do
      newest.set(id, at);
      const done = Boolean(message.done);
      if (line.done !== done) await post(`/api/kitchen/grocery/${id}/tick`, { done, put_away: putAway });
    } else if (message.kind === 'outOf') {
      const id = Number(message.id);
      if (!Number.isInteger(id)) return;
      const at = Number(message.at) || 0;
      if (at <= (newestOut.get(id) ?? 0)) return;   // the same tap, delivered twice
      const { data } = await get('/api/kitchen/pantry', { look: 1 });
      const food = (data.items ?? []).find((p) => p.id === id);
      if (!food) return;   // gone since the watch last heard: nothing to do
      newestOut.set(id, at);
      const label = cut(food.name, 120);
      const { data: list } = await get('/api/kitchen/grocery');
      if (label && !list.some((g) => !g.done && String(g.label).trim().toLowerCase() === label.toLowerCase())) await post('/api/kitchen/grocery', { label });
    } else if (message.kind === 'projectStep') {
      const projectId = Number(message.project);
      const stepId = Number(message.step);
      if (!Number.isInteger(projectId) || !Number.isInteger(stepId)) return;
      const at = Number(message.at) || 0;
      if (at <= (newestStep.get(stepId) ?? 0)) return;   // the same tap, delivered twice
      const project = (await openProjects(get)).find((p) => p.id === projectId);
      if (!project || !project.steps.some((x) => x.id === stepId)) return;   // gone, done or not theirs: nothing to do
      newestStep.set(stepId, at);
      await put(`/api/projects/steps/${stepId}`, { done: true });   // what ticking the step on the Projects page sends
    } else if (message.kind === 'addGrocery') {
      const label = cut(message.text, 120);
      const key = `${message.text}|${message.at}`;
      if (!label || applied.has(key)) return;   // blank, or the same line delivered twice
      rememberApplied(key);
      await post('/api/kitchen/grocery', { label });
    }
  }

  // One at a time, in the order they arrived. Whatever happens (done, refused, failed), a fresh picture follows, so the
  // watch shows the truth: a refused check comes back unchecked, a refused add is not there.
  let line = Promise.resolve();
  const heard = (message) => {
    if (stopped) return;
    if (!message || (message.kind !== 'grocery' && message.kind !== 'addGrocery' && message.kind !== 'outOf' && message.kind !== 'projectStep' && message.kind !== 'trip')) return;   // not ours
    if (watchIsAndroid() && message.kind !== 'grocery' && message.kind !== 'addGrocery') return;
    if (typeof message.who !== 'string' || message.who !== who) return;   // queued for someone else, or by an older watch app
    const at = Number(message.at);
    if (!Number.isFinite(at) || Date.now() - at > DAY) return;   // too old to trust
    again = true;   // whatever the watch did, the affected part is read again at once
    line = line.then(() => apply(message)).catch(() => {}).then(() => {
      dealt = Math.max(dealt, at);
      try { localStorage.setItem(heardKey, String(dealt)); } catch { /* kept here only */ }
      return send(true);
    });
  };

  const showing = () => { if (typeof document === 'undefined' || document.visibilityState === 'visible') { again = true; send(true); } };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', showing);
  const stopListening = onWatch(heard);
  const recolor = () => send(false);   // another theme was picked in Settings
  window.addEventListener(LOOK_CHANGED, recolor);
  // Changes made on the phone reach the watch: look again every so often while the page shows, and send only if it changed.
  const every = Number.isFinite(link.homeEvery) && link.homeEvery >= 100 ? link.homeEvery : EVERY;
  const timer = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') send(false); }, every);
  send(true);
  return () => {
    stopped = true;
    clearInterval(timer);
    window.removeEventListener(LOOK_CHANGED, recolor);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', showing);
    stopListening();
    setWatchNames(false);
    // Nobody is signed in here any more: the watch must not keep showing their things.
    try { Promise.resolve(link.showHome({ home: JSON.stringify(empty()) })).catch(() => {}); } catch { /* no watch */ }
  };
}
