/**
 * The morning reminders, made on the phone itself. Whenever the app opens or comes back to the front, this
 * morning's digest (if its time hasn't come) and the next seven mornings' are worked out from what Life Is holds
 * and handed to the phone to show at the person's time, so a week without opening the app is not a week without
 * reminders. Each opening replaces them with fresh ones. Nothing is sent anywhere: the phone shows them by itself.
 *
 * Works the same whether Life Is lives on the phone or on the person's own server: the digest is asked for
 * the way every page asks for things.
 *
 * Every notification this phone shows is made in this file, and every one takes its words from phoneWords.js, which
 * says only how many things are due unless the person chose "Say what each thing is" (settings.say.phone, off by
 * default). The ones made here: the morning (this one and seven ahead), prep steps, routine times and cooking
 * timers. Two others: the cooking card on an Android Lock Screen (cookCard.js), which has its own switch, and on an
 * iPhone "a recipe is waiting" after sharing a page to Life Is (ios/App/ShareExt), shown only if notices are already
 * allowed. The Android channel is the plugin's own, named "Default".
 *
 * Every one but a cooking timer carries one button, "Later" (action type LATER_TYPE): pressing it, on the lock screen or
 * on a paired watch, shows the same words again an hour on. The button briefly opens the app (the "foreground" option),
 * so the code is sure to run and set the new reminder; a phone may stop an app that is only woken in the background
 * before it gets that far. There is no "Done" button: no
 * reminder here means exactly one thing finished (a morning covers many things, a prep step has no done state, a
 * routine time covers several steps, and medicines are never done from a notice). The buttons say nothing about the
 * reminder, so they follow the same private wording as the reminder itself. A tap on the words still opens the page.
 *
 * In a browser, where the app is only tried out, a walk-through can hand in window.lifeisTryNotifications (the same
 * methods as the plugin) in place of it.
 */
import axios from 'axios';
import { Capacitor } from '@capacitor/core';
import { held } from '../storeHold.js';
import { LocalNotifications as Plugin } from '@capacitor/local-notifications';
import { laterButtons, morningNote, prepNote, routineNote, timerNote } from './phoneWords.js';

// A walk-through's stand-in counts only in a browser, never on a real phone.
const standIn = () => (typeof window !== 'undefined' && !Capacitor.isNativePlatform() ? window.lifeisTryNotifications : undefined);
// Only real method names answer: `then` and symbols do not, so the proxy is never mistaken for a promise.
const LocalNotifications = new Proxy({}, { get: (_, name) => (typeof name === 'symbol' || name === 'then' ? undefined : (...args) => (standIn() ?? Plugin)[name](...args)) });

/** The one set of buttons, and its one button. */
export const LATER_TYPE = 'later';
export const LATER = 'later';
/** How long "Later" waits. */
export const LATER_MINUTES = 60;
/** Ids set aside for reminders that were pressed "Later" on: 4000 to 4199. The first one not waiting is used. */
const LATER_FIRST = 4000;
const LATER_MOST = 200;
const LATER_IDS = Array.from({ length: LATER_MOST }, (_, i) => ({ id: LATER_FIRST + i }));

// The mornings that are ever waiting: this one and the next seven. Each new schedule replaces them.
const DAYS_AHEAD = 7;
const TODAY = 1001;
const MORNING_IDS = Array.from({ length: DAYS_AHEAD + 1 }, (_, ahead) => ({ id: TODAY + ahead }));

/** Whether this phone says what each thing is. Anything but a plain yes (or no answer) is private. */
const saying = (settings) => settings?.say?.phone === true;

// The cooking timers set while the app is open, so a change of wording can set them again in the new words.
const TIMER_FIRST = 3000;
const TIMER_IDS = Array.from({ length: 20 }, (_, i) => ({ id: TIMER_FIRST + i }));
const timersWaiting = new Map();

/**
 * Sets every reminder again. `reword` is for when the person has just changed what reminders say: the timers
 * still waiting are set again in the new words, and any timer notice this run of the app does not know about (it was
 * set before the app was last closed) is cancelled, because its old words cannot be changed.
 * Notices already shown in the notification shade are left alone: the app never clears those.
 */
export async function scheduleReminders({ reword = false } = {}) {
  const { data } = await axios.get('/api/reminders');
  await LocalNotifications.cancel({ notifications: [...MORNING_IDS, ...PREP_IDS, ...ROUTINE_IDS] }).catch(() => {});
  if (reword) await rewordTimers(saying(data.settings));
  // Turned off: no "Later" copy should show. Reworded: the copies carry the old words. Otherwise they are left waiting.
  if (reword || !data.settings.phone) await LocalNotifications.cancel({ notifications: LATER_IDS }).catch(() => {});
  if (!data.settings.phone) return;
  let allowed = (await LocalNotifications.checkPermissions()).display;
  if (allowed !== 'granted') allowed = (await LocalNotifications.requestPermissions()).display;
  if (allowed !== 'granted') return;
  await registerButtons();

  const say = saying(data.settings);
  const [hour, minute] = data.settings.time.split(':').map(Number);
  const now = new Date();
  const waiting = [];
  for (const [ahead, { id }] of MORNING_IDS.entries()) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead, hour, minute);
    if (at <= now) continue;
    const { data: digest } = await axios.get('/api/reminders/digest', { params: ahead ? { ahead } : {} });
    // A line about a part this app leaves out (a medicine refill on Android) isn't said either.
    digest.lines = digest.lines.filter((line) => !held(line.link));
    if (!digest.lines.length) continue;
    const { url, ...words } = morningNote(digest, say);
    waiting.push({ id, ...words, actionTypeId: LATER_TYPE, schedule: { at, allowWhileIdle: true }, extra: { url } });
  }
  if (waiting.length) await LocalNotifications.schedule({ notifications: waiting });
  await schedulePrep(say);
  await scheduleRoutines(say);
}

// Prep steps ("Thaw the chicken") are kept apart from the morning ones: each waits for its own time. A run of
// ids is set aside for them, and every schedule replaces what was waiting, so a meal that moved or went off the
// week takes its reminders with it. A step whose time has gone is never shown late (the server leaves it out).
const PREP_FIRST = 2000;
const PREP_MOST = 60;
const PREP_IDS = Array.from({ length: PREP_MOST }, (_, i) => ({ id: PREP_FIRST + i }));

async function schedulePrep(say) {
  const { data: coming } = await axios.get('/api/prep/coming', { params: { days: 8 } });
  const now = new Date();
  const waiting = [];
  for (const step of coming) {
    const [y, m, d] = step.due_day.split('-').map(Number);
    const [hour, minute] = step.due_time.split(':').map(Number);
    const at = new Date(y, m - 1, d, hour, minute);
    if (at <= now || waiting.length >= PREP_MOST) continue;
    const { url, ...words } = prepNote(step, say);
    waiting.push({ id: PREP_FIRST + waiting.length, ...words, actionTypeId: LATER_TYPE, schedule: { at, allowWhileIdle: true }, extra: { url } });
  }
  if (waiting.length) await LocalNotifications.schedule({ notifications: waiting });
}

// A time of a routine that has a clock time ("Evening, 9 pm") is kept apart the same way: its own run of ids, replaced
// on every schedule, and one that is already finished (or whose time has gone) is left out by the server or here.
const ROUTINE_FIRST = 2100;
const ROUTINE_MOST = 60;
const ROUTINE_IDS = Array.from({ length: ROUTINE_MOST }, (_, i) => ({ id: ROUTINE_FIRST + i }));

async function scheduleRoutines(say) {
  const { data: coming } = await axios.get('/api/routines/coming', { params: { days: 8 } });
  const now = new Date();
  const waiting = [];
  for (const one of coming) {
    const [y, m, d] = one.day.split('-').map(Number);
    const [hour, minute] = one.at.split(':').map(Number);
    const at = new Date(y, m - 1, d, hour, minute);
    if (at <= now || waiting.length >= ROUTINE_MOST) continue;
    const { url, ...words } = routineNote(one, say);
    waiting.push({ id: ROUTINE_FIRST + waiting.length, ...words, actionTypeId: LATER_TYPE, schedule: { at, allowWhileIdle: true }, extra: { url } });
  }
  if (waiting.length) await LocalNotifications.schedule({ notifications: waiting });
}

/** Tells the phone about the "Later" button. The words are made now, so a change of language is followed. */
export async function registerButtons() {
  // `foreground` makes the button open the app on iPhone, so the page's code is sure to run and set the new reminder.
  // Without it the phone may stop the app before that happens. (On Android a button opens the app anyway.)
  const types = laterButtons(LATER_TYPE, LATER).map((type) => ({ ...type, actions: type.actions.map((a) => ({ ...a, foreground: true })) }));
  await LocalNotifications.registerActionTypes({ types }).catch(() => {});
}

/**
 * Shows a reminder again an hour on, in the same words. Everything about it is copied from the notice itself, so it
 * needs no look at the database and no sign-in, and the copy has the button too (it can be put off again).
 */
export async function showLater(notification, now = new Date()) {
  const { body, largeBody, extra } = notification ?? {};
  let title = notification?.title;
  if (!title && !body) return;   // nothing to say again
  if (!title) title = 'Life Is';   // the app's name, as the other notices use
  const run = laterQueue.then(async () => {
    const id = await freeLaterId();
    const at = new Date(now.getTime() + LATER_MINUTES * 60_000);
    await LocalNotifications.schedule({
      notifications: [{ id, title, body, ...(largeBody ? { largeBody } : {}), actionTypeId: LATER_TYPE, schedule: { at, allowWhileIdle: true }, extra: { ...(extra || {}) } }],
    });
  });
  laterQueue = run.catch(() => {});   // one at a time, so two presses at once never take the same id
  return run;
}

let laterQueue = Promise.resolve();

/** The first id in the "Later" block that is not waiting. If all are, the one that fires soonest is replaced. */
async function freeLaterId() {
  let waiting = [];
  try { waiting = (await LocalNotifications.getPending()).notifications ?? []; } catch { return LATER_FIRST; }
  const mine = waiting.filter((n) => n.id >= LATER_FIRST && n.id < LATER_FIRST + LATER_MOST);
  const taken = new Set(mine.map((n) => n.id));
  for (const { id } of LATER_IDS) if (!taken.has(id)) return id;
  const soonest = (n) => { const ms = new Date(n.schedule?.at ?? 0).getTime(); return Number.isFinite(ms) ? ms : 0; };
  return mine.reduce((best, n) => (soonest(n) < soonest(best) ? n : best)).id;
}

/**
 * What happens at a tap on a reminder or on its button. Called as the app starts, before anything is waited on, because
 * the phone may wake the app only to run this. "Later" shows the reminder again an hour on (the app comes to the front for it,
 * and stays on the page it was on); a tap on the words opens the page the reminder is about.
 */
export function followReminderTaps(go) {
  LocalNotifications.addListener('localNotificationActionPerformed', ({ actionId, notification }) => {
    if (actionId === LATER) showLater(notification).catch((problem) => console.error(problem));
    else go(notification.extra?.url || '/');
  });
  registerButtons();
}

/** Whether the phone lets Life Is show notices. With `ask`, the phone asks the person first if it has not yet. */
export async function mayNotify(ask = false) {
  let allowed = (await LocalNotifications.checkPermissions()).display;
  if (ask && allowed !== 'granted') allowed = (await LocalNotifications.requestPermissions()).display;
  return allowed === 'granted';
}

// A cooking timer on a phone that keeps everything on the phone: its end is handed to the phone to show, so it goes
// off even when the app is closed. A run of ids is set aside for them; the same id replaces the old one.
export async function scheduleTimerNotice(id, label, at, recipeId) {
  // Read now, so a timer follows what the person chose most recently. If it can't be read, it stays private.
  const say = await axios.get('/api/reminders').then(({ data }) => saying(data.settings)).catch(() => false);
  let allowed = (await LocalNotifications.checkPermissions()).display;
  if (allowed !== 'granted') allowed = (await LocalNotifications.requestPermissions()).display;
  if (allowed !== 'granted') return;
  await LocalNotifications.cancel({ notifications: [{ id }] }).catch(() => {});
  timersWaiting.set(id, { label, at, recipeId });
  const { url, ...words } = timerNote(label, recipeId, say);
  await LocalNotifications.schedule({ notifications: [{ id, ...words, schedule: { at, allowWhileIdle: true }, extra: { url } }] });
}

export async function cancelTimerNotice(id) {
  timersWaiting.delete(id);
  await LocalNotifications.cancel({ notifications: [{ id }] }).catch(() => {});
}

/** After a change of wording: the timers still waiting are set again in the new words, and the rest are cancelled. */
async function rewordTimers(say) {
  await LocalNotifications.cancel({ notifications: TIMER_IDS }).catch(() => {});
  const now = new Date();
  const again = [];
  for (const [id, { label, at, recipeId }] of timersWaiting) {
    if (at <= now) { timersWaiting.delete(id); continue; }
    const { url, ...words } = timerNote(label, recipeId, say);
    again.push({ id, ...words, schedule: { at, allowWhileIdle: true }, extra: { url } });
  }
  if (again.length) await LocalNotifications.schedule({ notifications: again }).catch(() => {});
}
