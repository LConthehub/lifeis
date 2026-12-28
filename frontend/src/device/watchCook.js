/**
 * The cooking remote on the Apple Watch, from the pages' side. The iPhone app has it (LifeIsWatch.swift talks
 * to the watch app in frontend/ios/App/Watch), and so does the Android app, for an Android watch (see below). Everywhere
 * else these do nothing.
 *
 * While cooking mode is open the iPhone hands the watch a small picture of it: the open dishes with their steps,
 * the running timers, and the words for the buttons in the app's language. The watch shows the open step with a
 * big Next step button (Double Tap presses it). When the person moves a step there, the watch sends the new place
 * back and cooking mode follows. Leaving cooking mode clears the watch, except timers that are still running.
 *
 * The iPhone and the watch also boil each picture down to a few words for the places other people can see: the iPhone's
 * Lock Screen, the watch's Smart Stack and the "Cooking" piece on the watch face (frontend/ios/App/Shared/CookGlance.swift).
 * The picture's `names` says whether the dish and the step's words may show on the watch face. It is true only when this person
 * chose "Say what each thing is" for reminders (watchHome.js reads that and calls setWatchNames); otherwise only "Step 3 of 8"
 * and the timer show. `lockNames` says the same for the Lock Screen and the Smart Stack: yes, unless the person unchecks
 * "Show the dish and step" in Settings (owner, Dec 21, 2026).
 *
 * Nothing is sent until the person turns "Apple Watch" on in Settings (WATCH below), kept on this phone. That one switch
 * covers this and watchHome.js. Turning it off hands the watch an empty picture.
 *
 * The Lock Screen has its own switch, "Cooking on the Lock Screen" (LOCK below), so it works with no watch. Until the person
 * touches it, it goes with the Apple Watch switch. With only the Lock Screen on, the picture stays in the iPhone app
 * (`watch: false` in show); Apple itself copies what is on the Lock Screen to a paired watch's Smart Stack.
 *
 * Nothing goes anywhere but the person's own watch. With no watch, or the watch app not installed, nothing is sent.
 *
 * An Android watch (Wear OS, such as a Pixel Watch) has its own app in frontend/android/wear, and LifeIsWatch.java talks to it
 * under the same names. It gets less: only cooking and the grocery list, with its own words (WATCH_ANDROID says what). It never
 * names a dish or a step on the watch face. The Lock Screen there is the Android phone's own card (cookCard.js), made from the same
 * picture, with the same two choices in Settings. It is a switch by itself: turning on the watch does not turn it on.
 *
 * In a browser, where the app is only tried out, a test can hand in a stand-in for the plugin as
 * window.lifeisTryWatch (with show and addListener; `android: true` makes it an Android one).
 *
 * Each picture also carries `colors`, a few dark colors of the theme picked in Settings (watchColors.js), for the watch app,
 * the Lock Screen and the Smart Stack. The pieces on the watch face keep the face's own colors.
 *
 * Compiled in the cloud only; not yet tried on a real iPhone and watch.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { withoutNumber } from '../cookShape.js';
import { t } from '../lang.js';
import { cookCard, reachCard, showCard } from './cookCard.js';
import { WATCH_COLORS } from './watchColors.js';

const standIn = () => (typeof window !== 'undefined' ? window.lifeisTryWatch : undefined);
const onPhone = () => Capacitor.isNativePlatform() && ['ios', 'android'].includes(Capacitor.getPlatform());
/** Whether the watch here is an Android one: the Android app, or a test's Android stand-in. */
export const watchIsAndroid = () => (standIn() ? standIn().android === true : Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android');

export const WATCH = {
  name: 'Apple Watch',
  sends: "Life Is copies to your Apple Watch: your grocery list and stores, today's meals, the names of your pantry foods, your things and where they are (not guns or ammunition), your open projects with their next steps, your next events (not ones marked just me), the recipe you are cooking and your theme's colors. While you cook, your step and timers also show on your iPhone's Lock Screen, unless you turn that off. Apple may show them on a Mac or car screen you linked to your iPhone. The Lock Screen names the dish and the step, unless you hide them there. On the watch face, events, recipes and steps have no names unless your reminders say what each thing is. Life Is keeps the copy only on your iPhone and your watch.",
};
export const LOCK = {
  name: 'Cooking on the Lock Screen',
  sends: "While you cook, Life Is shows the dish, your step and your timers on your iPhone's Lock Screen, where others can see them. Apple also shows them on an Apple Watch paired with your iPhone, and may show them on a Mac or car screen you linked to it. You can hide the dish and step.",
};
/** The Android app's own: an Android watch gets only these. */
export const WATCH_ANDROID = {
  name: 'Android watch',
  sends: "Life Is copies to your watch: your grocery list, the recipe you are cooking with its steps and timers, and your theme's colors. It uses Google's link between your phone and your watch, and only while the two are connected directly, such as by Bluetooth. While you cook, a small icon on the watch face shows your step number and timer, with no names. If you speak a grocery item, the watch's own voice typing may send the sound to Google. Life Is keeps the copy only on your phone and your watch.",
};
const KEY = 'lifeis.watchOn';
const LOCK_KEY = 'lifeis.cookLock';
const LOCK_NAMES_KEY = 'lifeis.cookLockNames';
export const WATCH_CHANGED = 'lifeis-watch-on';
/** Whether the person has turned the watch on, on this phone. Off until then. */
export function watchOn() { try { return localStorage.getItem(KEY) === 'on'; } catch { return false; } }
export function setWatchOn(on) {
  const before = lastCook;
  if (!on && watchOn()) showOnWatch(nothingCooking());   // the watch lets go of the recipe; watchHome.js empties the rest as it stops
  try { if (on) localStorage.setItem(KEY, 'on'); else localStorage.removeItem(KEY); } catch { return; /* storage closed: stays off */ }
  if (!on) setWatchNames(false);
  if (before && cookShown()) showOnWatch({ ...before, at: Date.now() });   // a timer still on the Lock Screen by its own switch stays
  window.dispatchEvent(new Event(WATCH_CHANGED));
}

/**
 * Whether cooking shows on this phone's Lock Screen. On an iPhone it is the person's own choice, or the same as Apple Watch until
 * they make one. On Android it is off until they turn it on: the watch there names no dish or step where others can see, this does.
 */
export function cookLockOn() {
  let kept = null;
  try { kept = localStorage.getItem(LOCK_KEY); } catch { /* storage closed: as the watch */ }
  if (reachCard() || watchIsAndroid()) return kept === 'on' && Boolean(reachCard());
  return kept === 'on' || (kept !== 'off' && watchOn());
}
export function setCookLock(on) {
  try { localStorage.setItem(LOCK_KEY, on ? 'on' : 'off'); } catch { return; }
  hand({ ...(lastCook ?? nothingCooking()), at: Date.now() });   // shows, or goes, at once
}
/** Whether the Lock Screen may name the dish and the step. Yes, unless the person hid them. With storage closed it says no. */
export function cookLockNames() { try { return localStorage.getItem(LOCK_NAMES_KEY) !== 'off'; } catch { return false; } }
export function setCookLockNames(show) {
  try { if (show) localStorage.removeItem(LOCK_NAMES_KEY); else localStorage.setItem(LOCK_NAMES_KEY, 'off'); } catch { return; }
  if (cookShown()) hand({ ...(lastCook ?? nothingCooking()), at: Date.now() });   // with nothing shown yet, an old card with names goes
}

let plugin = null;
function reachWatch() {
  const tryOut = standIn();
  if (tryOut) return tryOut;
  if (!onPhone()) return null;
  if (!plugin) plugin = registerPlugin('LifeIsWatch');
  return plugin;
}

const watch = () => (watchOn() ? reachWatch() : null);

/** Whether this is the iPhone or Android app (or a test with a stand-in), where the switch is shown. */
export const watchCould = () => Boolean(reachWatch());
/** What the watch is called here, and what is copied to it. */
export const watchKind = () => (watchIsAndroid() ? WATCH_ANDROID : WATCH);
/** Whether there is a watch to hand things to: the phone app, with the switch on. */
export const watchOffered = () => Boolean(watch());
/** Whether this phone can show cooking on its Lock Screen: the iPhone app or the Android app. */
export const lockCould = () => (watchCould() && !watchIsAndroid()) || Boolean(reachCard());
/** Whether cooking shows anywhere outside cooking mode: on the watch, or on the Lock Screen. */
export const cookShown = () => (Boolean(reachWatch()) && (watchOn() || cookLockOn())) || (Boolean(reachCard()) && cookLockOn());

/** The plugin (or the test stand-in) that talks to the watch, or null. Used by watchHome.js too. */
export const watchLink = watch;

const cut = (words, most) => { const s = String(words ?? ''); return s.length > most ? `${s.slice(0, most - 1)}…` : s; };
const when = (iso) => { const ms = Date.parse(iso); return Number.isFinite(ms) ? ms : 0; };
const headingBefore = (steps, position) => {
  for (let i = position - 1; i >= 0; i -= 1) if (steps[i]?.is_heading) return steps[i].text;
  return null;
};

/** The words the watch shows, in the app's language. */
const words = () => ({
  next: t('Next step'),
  back: t('Back'),
  stepOf: t('Step {n} of {total}'),
  last: t('That is the last step.'),
  noSteps: t('This recipe has no steps.'),
  timer: t('Timer'),
  done: t('Timer done'),
  otherDish: t('Next dish'),
  idle: watchIsAndroid() ? t('Start cooking a recipe on your phone. Its steps show here.') : t('Nothing planned to cook tonight.'),
  open: watchIsAndroid() ? t('Open Life Is on your phone to start a timer.') : t('Open Life Is on your iPhone to start a timer.'),
  timers: t('Timers'),
  noTimers: t('No timers running.'),
  cooking: t('Cooking'),
  notCooking: t('Nothing cooking.'),
  channel: t('Cooking on the Lock Screen'),
});

/** The colors of the theme showing on this device (public/theme.js puts it on the page), or the classic ones. */
export const themeColors = () => WATCH_COLORS[document.documentElement.getAttribute('data-theme')] ?? WATCH_COLORS.classic;
export const LOOK_CHANGED = 'lifeis-look';
// Another theme picked while a step or a timer is showing outside cooking mode: its colors follow.
if (typeof window !== 'undefined') window.addEventListener(LOOK_CHANGED, () => { if (lastCook && (lastCook.dishes.length || lastCook.timers.length)) showOnWatch({ ...lastCook, at: Date.now() }); });

/** The step a timer was started from: a timer's name is the start of its step's words (shortName in CookTimers.jsx). */
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const stepOfTimer = (tm, dishes) => {
  const name = oneLine(tm.label).replace(/…$/, '');
  const steps = dishes.find((d) => Number(d.id) === Number(tm.recipeId))?.data?.steps ?? [];
  return name ? steps.find((s) => !s.is_heading && oneLine(s.text).startsWith(name))?.position ?? null : null;
};
const timersFor = (timers, dishes = []) => timers.map((tm) => ({ id: String(tm.id), label: cut(withoutNumber(String(tm.label ?? '')), 60), dish: tm.recipeId ?? null, p: stepOfTimer(tm, dishes), ends: tm.endsAt }));

/** A recipe's steps as the watch shows them: `all` from /api/cooking/recipes/:id/steps, `recipe` from /api/kitchen/recipes/:id. */
export const watchSteps = (all, recipe, timerWords) => all.filter((s) => !s.is_heading).map((s) => {
  const minutes = recipe?.steps?.[s.position]?.timer_minutes ?? null;
  return {
    p: s.position, text: cut(withoutNumber(s.text), 700), head: headingBefore(all, s.position),
    uses: (s.uses ?? []).slice(0, 12).map((u) => cut(u.text, 120)),
    min: minutes, tl: minutes ? timerWords(minutes) : null,
  };
});

/**
 * The picture of cooking mode for the watch. `dishes` and `timers` are the cooking view's own; `timerWords(minutes)`
 * gives a step's timer button its words ("Start 12 min timer"). Six dishes at most, and long steps are cut.
 */
export function watchPicture(dishes, activeId, timers, timerWords) {
  return {
    at: Date.now(),
    active: activeId ?? null,
    dishes: dishes.slice(0, 6).map((d) => {
      return {
        id: Number(d.id), title: cut(d.title, 80), step: d.step, cs: d.cs ?? [], at: when(d.updatedAt),
        steps: watchSteps(d.data?.steps ?? [], d.recipe, timerWords),
      };
    }),
    timers: timersFor(timers, dishes),
    words: words(),
  };
}

/** What the watch shows when nobody is cooking. Timers handed in are still running, so they stay and still tap the wrist. */
export const nothingCooking = (timers = []) => ({ at: Date.now(), active: null, dishes: [], timers: timersFor(timers.filter((tm) => tm.endsAt > Date.now())), words: words() });

let names = false;
let lastCook = null;
/** Whether names may show on the watch face, where other people can see (see the top). A change is sent at once, so names never linger. */
export function setWatchNames(may) {
  if (names === (may === true)) return;
  names = may === true;
  if (lastCook && (lastCook.dishes.length || lastCook.timers.length)) showOnWatch({ ...lastCook, at: Date.now() });
}

/** Hands over a picture (watchPicture or nothingCooking), for the watch, the Lock Screen or both. Quiet when neither is on. */
export function showOnWatch(picture) { if (cookShown()) hand(picture); }

/**
 * The iPhone can close the page behind a locked screen and load it again, with the step it last showed still on the Lock Screen.
 * If cooking mode has not said anything a while after the page opened, and the person is looking at it, that old step goes. Only the
 * Lock Screen: someone may still be cooking from the watch. Gives back how to call it off.
 */
export function clearOldCooking() {
  let timer = null;
  const look = () => {
    clearTimeout(timer);
    if (lastCook || !cookLockOn() || document.visibilityState !== 'visible') return;
    timer = setTimeout(() => {
      if (lastCook || !cookLockOn() || document.visibilityState !== 'visible') return;
      const w = reachWatch();
      try { Promise.resolve(w?.show({ cook: JSON.stringify(nothingCooking()), watch: false, lock: true })).catch(() => {}); } catch { /* nothing to clear */ }
    }, OLD_WAIT);
  };
  look();
  document.addEventListener('visibilitychange', look);
  return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', look); };
}
const OLD_WAIT = 10_000;

/** `watch` and `lock` say where it may go: with `watch` false nothing is sent to the watch, with `lock` false the Lock Screen is cleared. */
function hand(picture) {
  const card = Boolean(reachCard());   // an Android phone draws its own Lock Screen, and hands its watch only the watch's part
  const w = card ? watch() : reachWatch();
  if (!card && !w) return;
  lastCook = picture;
  if (card) showCard(cookLockOn() ? cookCard(picture, cookLockNames(), themeColors().button) : null);
  if (!w) return;
  try { Promise.resolve(w.show({ cook: JSON.stringify({ ...picture, names, lockNames: cookLockNames(), colors: themeColors() }), watch: watchOn(), lock: !card && cookLockOn() })).catch(() => {}); } catch { /* no watch: cooking goes on */ }
}

/**
 * Listens for what the person does on the watch: `handler({ kind: 'place', id, step, cs, at })` after Next step or
 * Back there, `handler({ kind: 'timer', id, p, minutes })` to start a step's timer. Gives back how to stop listening.
 */
export function onWatch(handler, { cooking = false } = {}) {
  const w = watch();
  if (!w) return () => {};
  const entry = { handler, cooking };
  hub.subscribers.add(entry);
  hubListen(w);
  return () => {
    hub.subscribers.delete(entry);
    if (!hub.subscribers.size) hubStop();   // nobody wants watch events: stop listening (signed out)
  };
}

// The phone holds watch events until a listener takes them, and only the first listener gets them. So one listener is
// kept here for good and hands each event on. A step moved or a timer started on the watch while cooking mode is closed
// is kept (the newest place for each dish, and timers for ten minutes) until cooking mode opens and asks for it.
const hub = { link: null, handle: null, gone: false, subscribers: new Set(), places: new Map(), timers: [] };
const TIMER_KEEP = 10 * 60_000;

function hubHear(message) {
  const kind = message?.kind;
  const cookers = [...hub.subscribers].filter((s) => s.cooking);
  if (kind === 'place' || kind === 'timer') {
    if (cookers.length) { cookers.forEach((s) => { try { s.handler(message); } catch { /* one listener failing does not stop the rest */ } }); return; }
    if (kind === 'place') hub.places.set(Number(message.id), message);
    else hub.timers.push({ message, heard: Date.now() });
    return;
  }
  [...hub.subscribers].forEach((s) => { try { s.handler(message); } catch { /* as above */ } });
}

function hubListen(w) {
  if (hub.link === w) return;
  hubStop();
  hub.link = w;
  const mine = { remove: null, gone: false };
  hub.handle = mine;
  try {
    Promise.resolve(w.addListener('fromWatch', hubHear)).then((h) => { if (mine.gone) h?.remove?.(); else mine.remove = h; }).catch(() => {});
  } catch { /* no watch */ }
}

function hubStop() {
  const mine = hub.handle;
  hub.handle = null;
  hub.link = null;
  hub.places.clear();
  hub.timers = [];
  if (!mine) return;
  mine.gone = true;
  mine.remove?.remove?.();
}

/** What the watch sent while cooking mode was closed: the newest place for each dish, and recent timers. Gives it once. */
export function takeWatchPending() {
  const now = Date.now();
  const found = [...hub.places.values(), ...hub.timers.filter((x) => now - x.heard < TIMER_KEEP).map((x) => x.message)];
  hub.places.clear();
  hub.timers = [];
  return found;
}
