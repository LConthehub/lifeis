/**
 * The cooking remote on the Apple Watch, from the pages' side. Only the iPhone app has it (LifeIsWatch.swift talks
 * to the watch app in frontend/ios/App/Watch). Everywhere else these do nothing.
 *
 * While cooking mode is open the iPhone hands the watch a small picture of it: the open dishes with their steps,
 * the running timers, and the words for the buttons in the app's language. The watch shows the open step with a
 * big Next step button (Double Tap presses it). When the person moves a step there, the watch sends the new place
 * back and cooking mode follows. Leaving cooking mode clears the watch.
 *
 * Nothing is sent until the person turns "Apple Watch" on in Settings (WATCH below), kept on this phone. That one switch
 * covers this and watchHome.js. Turning it off hands the watch an empty picture.
 *
 * Nothing goes anywhere but the person's own watch. With no watch, or the watch app not installed, nothing is sent.
 *
 * In a browser, where the app is only tried out, a test can hand in a stand-in for the plugin as
 * window.lifeisTryWatch (with show and addListener).
 *
 * Compiled in the cloud only; not yet tried on a real iPhone and watch.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { t } from '../lang.js';

const standIn = () => (typeof window !== 'undefined' ? window.lifeisTryWatch : undefined);
const onIphone = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';

export const WATCH = {
  name: 'Apple Watch',
  sends: "Life Is copies to your Apple Watch: your grocery list, today's meals, the names of your pantry foods, your open projects with their next steps, your next events (not ones marked just me) and the recipe you are cooking. An event is only a time unless your reminders say what each thing is. The copy stays on your iPhone and your watch.",
};
const KEY = 'lifeis.watchOn';
export const WATCH_CHANGED = 'lifeis-watch-on';
/** Whether the person has turned the watch on, on this phone. Off until then. */
export function watchOn() { try { return localStorage.getItem(KEY) === 'on'; } catch { return false; } }
export function setWatchOn(on) {
  if (!on && watchOn()) showOnWatch(nothingCooking());   // the watch lets go of the recipe; watchHome.js empties the rest as it stops
  try { if (on) localStorage.setItem(KEY, 'on'); else localStorage.removeItem(KEY); } catch { return; /* storage closed: stays off */ }
  window.dispatchEvent(new Event(WATCH_CHANGED));
}

let plugin = null;
function reachWatch() {
  const tryOut = standIn();
  if (tryOut) return tryOut;
  if (!onIphone()) return null;
  if (!plugin) plugin = registerPlugin('LifeIsWatch');
  return plugin;
}

const watch = () => (watchOn() ? reachWatch() : null);

/** Whether this is the iPhone app (or a test with a stand-in), where the switch is shown. */
export const watchCould = () => Boolean(reachWatch());
/** Whether there is a watch to hand things to: the iPhone app, with the switch on. */
export const watchOffered = () => Boolean(watch());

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
  idle: t('Start cooking a recipe on your iPhone. Its steps show here.'),
  open: t('Open Life Is on your iPhone to start a timer.'),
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
      const all = d.data?.steps ?? [];
      return {
        id: Number(d.id), title: cut(d.title, 80), step: d.step, cs: d.cs ?? [], at: when(d.updatedAt),
        steps: all.filter((s) => !s.is_heading).map((s) => {
          const minutes = d.recipe?.steps?.[s.position]?.timer_minutes ?? null;
          return {
            p: s.position, text: cut(s.text, 700), head: headingBefore(all, s.position),
            uses: (s.uses ?? []).slice(0, 12).map((u) => cut(u.text, 120)),
            min: minutes, tl: minutes ? timerWords(minutes) : null,
          };
        }),
      };
    }),
    timers: timers.map((tm) => ({ id: String(tm.id), label: cut(tm.label, 60), dish: tm.recipeId ?? null, ends: tm.endsAt })),
    words: words(),
  };
}

/** What the watch shows when nobody is cooking. */
export const nothingCooking = () => ({ at: Date.now(), active: null, dishes: [], timers: [], words: words() });

/** Hands the watch a picture (watchPicture or nothingCooking). Quiet when there is no watch. */
export function showOnWatch(picture) {
  const w = watch();
  if (!w) return;
  try { Promise.resolve(w.show({ cook: JSON.stringify(picture) })).catch(() => {}); } catch { /* no watch: cooking goes on */ }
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
