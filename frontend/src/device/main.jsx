/**
 * Where the app starts. The same pages as always (App), with one difference made here: where their requests
 * go. Either they are answered inside the app (answer.js) from a database on the phone, or they are sent to
 * a Life Is the person hosts (remote.js). Which one is asked once (Welcome) and remembered (kept.js).
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import axios from 'axios';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { makeBackup, migrate, remindHooks, tidyTrash } from '../../../core/src/index.ts';
import App from '../App';
import '../index.css';
import '../look.css';
import '../themes.css';
import '../themeTouches.css';
import '../timeZone.js';
import '../reachSetup.js';
import { answerInside } from './adapter.js';
import { kept } from './kept.js';
import Welcome from './Welcome.jsx';
import CouldNotOpen from './CouldNotOpen.jsx';
import { makeUnlock } from './unlock.js';
import { printOnPhone } from './phonePrint.js';
import { followCooking } from './askReview.js';
import { clearSignOutState } from '../screenGuard.js';
import { leaveForFresh, olderOnes, switchToOld } from './oldData.js';
import { t } from '../lang.js';
import { onApple } from '../where.js';

const root = ReactDOM.createRoot(document.getElementById('root'));
const onPhone = Capacitor.isNativePlatform();
// The phone's own reminders. In a browser, where the app is only tried out, a walk-through can hand in a stand-in.
const remindsHere = onPhone || (typeof window !== 'undefined' && !Capacitor.isNativePlatform() && Boolean(window.lifeisTryNotifications));
// A tap on a reminder, or on its "Later" button, may be the only reason the phone wakes the app (on the lock screen or
// from a watch), so this listens from the first moment, before the database is opened or anything else is waited on.
if (remindsHere) import('./phoneReminders.js').then((m) => m.followReminderTaps(goTo)).catch((problem) => console.error(problem));
// Printing works the same wherever the household is kept. Only the phone apps need this: Android's plugin is
// LifeIsPrint.java, the iPhone's is LifeIsPrint.swift. A browser prints by itself.
if (['android', 'ios'].includes(Capacitor.getPlatform())) printOnPhone();
// The store's own rating box, now and then after cooking (askReview.js). In a browser, where the app is only tried out, a
// walk-through can hand in a stand-in as window.lifeisTryReview; without one nothing listens.
const Review = registerPlugin('LifeIsReview');
if (onPhone) followCooking({ kept, ask: () => Review.ask() });
else if (window.lifeisTryReview) followCooking({ kept, ask: async () => window.lifeisTryReview() });
/** The one-time unlock (unlock.js), once Life Is is keeping things on this device. */
let unlock = null;

/** Says which kind of trouble it was, on the error itself, without changing its words. */
function tagged(problem, stage) {
  const error = problem instanceof Error ? problem : new Error(String(problem));
  error.stage = stage;
  return error;
}

const leftBehind = () => olderOnes(kept);

/** Everything kept on this phone: the handlers and the database are inside the app. */
async function onThisPhone() {
  // On a phone the database is encrypted. In a browser, where the app is only tried out, a stand-in is used.
  // A phone that had to start fresh (CouldNotOpen) holds its database under a new name; the old file is left alone.
  const name = (await kept.get('database_name')) || undefined;
  // Two kinds of trouble are told apart (CouldNotOpen): the database or its key won't open ('open'), or an update to what
  // is kept fails part way ('upgrade'). In the second the key is fine and the data is whole; a fixed update reads it.
  let opened;
  try { opened = onPhone ? await (await import('./nativeDatabase.js')).openNativeDatabase(name) : await (await import('./database.js')).openDeviceDatabase(name); } catch (problem) { throw tagged(problem, 'open'); }
  const { db, saved } = opened;
  // An update that changes the database first makes a copy of it, when weekly backups are on (autoBackup.js).
  // The trial day goes into that copy too, so it can bring the trial back with it.
  const withTrial = async (d, pass, clock) => { const day = await kept.get('trial_started'); return makeBackup(d, pass, clock, day instanceof Date ? day.toISOString() : day ?? null); };
  try { await migrate(db, () => import('./autoBackup.js').then((m) => m.backupBeforeUpdate(db, withTrial)).then(() => {})); } catch (problem) { throw tagged(problem, 'upgrade'); }
  // What has been in the trash 30 days is deleted for good each time the app opens (and when the Trash page opens).
  await tidyTrash(db, new Date()).catch(() => {});
  const { deviceAnswers } = await import('./answer.js');
  // In a browser nothing reaches outside, unless a walk-through brought a stand-in.
  const fetcher = onPhone ? (await import('./outside.js')).phoneFetcher : window.lifeisTryOutside;
  // Webhook reminders (a chore come due, pantry food run low) go only while the app is open: looked at now and every 5 minutes.
  if (fetcher) { const remind = () => remindHooks(db, fetcher, new Date()).catch(() => {}); remind(); setInterval(remind, 5 * 60_000); }
  // The phone's own built-in AI, where it has one. In a browser, where the app is only tried out, a test can
  // hand in a stand-in as window.lifeisTryPhoneModel.
  const phone = onPhone ? (await import('./phoneModel.js')).phoneModel() : window.lifeisTryPhoneModel ?? null;
  const outside = { ...(fetcher ? { fetcher } : {}), ...(fetcher || phone ? { assistant: { ...(fetcher ? { fetcher } : {}), ...(phone ? { phone } : {}) } } : {}) };
  // When the free trial began is kept in the phone's keystore, not the database, so bringing a backup back
  // neither restarts it nor ends it. Whether it is unlocked comes from Google Play (unlock.js); only the answer is kept here.
  // The keystore turns a stored date back into a Date, so it is made text again here.
  // On the iPhone the trial waits for a tap (asks_first), and unlock.js keeps the day Apple says it began.
  const trialDay = async () => { const day = await kept.get('trial_started'); return day instanceof Date ? day.toISOString() : day ?? null; };
  const held = {
    read: async () => ({ trial_started: await trialDay(), unlocked: [true, 'true'].includes(await kept.get('unlocked')), asks_first: onApple() }),
    begin: (iso) => kept.set('trial_started', iso),
  };
  const answer = await deviceAnswers(db, outside, held);

  // Every request the pages make with axios comes here instead of going out.
  answerInside(answer);
  // For trying it out: lets a test wait until what was written is kept.
  window.lifeisDevice = { saved };
  unlock = makeUnlock({ kept, refresh: () => axios.post('/api/access/refresh') });
}

/** A window onto a Life Is the person hosts: every request goes to that address. */
async function onTheirServer(address) {
  const { remoteAdapter } = await import('./remote.js');
  axios.defaults.adapter = await remoteAdapter(address, kept);
}

async function start() {
  const place = await kept.get('place');
  if (!place) {
    const chosen = async (next) => { await kept.set('place', next); window.location.replace('/'); };
    // A backup from another phone, brought back before anything else. The phone's own Life Is is opened (once)
    // to put it in. If the phone already holds one, nothing is changed until the person says to replace it.
    let opened = null;
    const bringBack = async (file, passphrase, sure, carried = false) => {
      opened ??= onThisPhone();
      try { await opened; } catch (problem) { opened = null; throw problem; }
      if (!sure && (await axios.get('/api/start')).data.status !== 'new') return { holds: true };
      const bytes = new Uint8Array(await file.arrayBuffer());
      let text = '';
      for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
      await axios.post('/api/device/restore', { passphrase, file: btoa(text) });
      await window.lifeisDevice?.saved?.();
      // One the phone's own backup brought across: weekly backups carry on as they were, with the same passphrase.
      if (carried) await (await import('./autoBackup.js')).carryOnWith(passphrase).catch((problem) => console.error(problem));
      await chosen({ kind: 'device' });
      return {};
    };
    const old = await leftBehind();
    root.render(<React.StrictMode><Welcome onChosen={chosen} onBringBack={bringBack} findCarried={() => import('./autoBackup.js').then((m) => m.findCarriedBackup())} hasOldData={old.length > 0} onUseOldData={useOldData} /></React.StrictMode>);
    return;
  }
  if (place.kind === 'server') await onTheirServer(place.address);
  else {
    try { await onThisPhone(); } catch (problem) {
      // Life Is is kept on this phone and it won't open: a way out, instead of an error and nothing else.
      console.error(problem);
      root.render(<React.StrictMode><CouldNotOpen problem={problem} stage={problem?.stage} onStartFresh={startFresh} /></React.StrictMode>);
      return;
    }
  }
  window.lifeisApp = {
    place,
    /** The one-time unlock: { available, unlocked, buy, restore, check }. Only when Life Is is kept on this device. */
    unlock: place.kind === 'device' ? unlock : null,
    /** Older databases that "Start fresh" left on this phone, and how to switch to the newest one. Only when kept on this device. */
    oldData: place.kind === 'device' ? { count: (await leftBehind()).length, use: useOldData } : null,
    /**
     * Back to the first question. Nothing held in either place is touched; only the pass to a server is dropped. The old Life Is
     * is asked to end the session for at most 8 seconds, and whatever it says the pass is then forgotten. Only after that has
     * finished are the sign-out and cover flags cleared. If forgetting fails nothing is cleared and nothing moves: it answers
     * false, and the page says so and offers to try again.
     */
    async chooseAgain() {
      try {
        if (place.kind === 'server') {
          await Promise.race([axios.post('/api/auth/logout', null, { timeout: 8000 }).catch(() => {}), new Promise((done) => setTimeout(done, 8000))]);
          await (await import('./remote.js')).forget(kept);
        }
        clearSignOutState();
        await kept.remove('place');
      } catch (problem) { console.error(problem); return false; }
      window.location.replace('/');
      return true;
    },
  };
  root.render(<React.StrictMode><App /></React.StrictMode>);
  if (place.kind === 'device') { weeklyBackup(); lookAtUnlock(); }
  if (onPhone) await followLinks();
  import('./sharedIn.js').then((m) => m.followShares(goTo)).catch((problem) => console.error(problem));
  if (remindsHere) await phoneReminders();
}

/**
 * A way out when the phone's database won't open. The old file is never deleted or written over, and the phone's key is
 * never replaced: a new database is opened under a new name and remembered, and the old name is put on a list
 * ("old_databases") so "Use my old data again" (on the first screen, and in Settings) can take it back, now or after a fixed update. If a
 * new database won't open either, nothing is changed and it throws, so the person can try again.
 */
async function startFresh() {
  const name = `lifeis-${Date.now().toString(36)}`;
  if (onPhone) await (await import('./nativeDatabase.js')).openNativeDatabase(name);
  else await (await import('./database.js')).openDeviceDatabase(name);
  const current = (await kept.get('database_name')) || (await import(onPhone ? './nativeDatabase.js' : './database.js')).FIRST_NAME;
  await leaveForFresh(kept, name, current);
  window.location.replace('/');
}

/**
 * Switches to the newest database that "Start fresh" left behind. It opens as before, or the could-not-open screen comes
 * back. The two are swapped, never combined: the one being left goes onto the same list, so what was added since starting
 * fresh stays on the phone and can be switched back to the same way.
 */
async function useOldData() {
  const first = (await import(onPhone ? './nativeDatabase.js' : './database.js')).FIRST_NAME;
  if (await switchToOld(kept, first)) window.location.replace('/');
}

/** The morning reminders made on the phone: scheduled now, again whenever the app comes back, and when changed. */
async function phoneReminders() {
  const tools = await import('./phoneReminders.js');
  const { scheduleReminders } = tools;
  // Only a walk-through's stand-in is given the module (to set a timer notice) and the app's own requests (to set things up).
  if (!Capacitor.isNativePlatform() && window.lifeisTryNotifications) Object.assign(window.lifeisTryNotifications, { module: tools, axios });
  const { App: Phone } = await import('@capacitor/app');
  // A change of what reminders say (Settings) sets them all again at once, so no old words are left waiting.
  const again = (event) => scheduleReminders({ reword: Boolean(event?.detail?.reword) }).catch((problem) => console.error(problem));
  Phone.addListener('appStateChange', ({ isActive }) => { if (isActive) again(); });
  window.addEventListener('lifeis-reminders', again);
  await again();
}

/** Asks Google Play again whether Life Is is still unlocked (a refund locks it): on opening, and whenever the app comes back. */
function lookAtUnlock() {
  const look = () => unlock?.check().then(() => window.dispatchEvent(new Event('lifeis-access'))).catch((problem) => console.error(problem));
  look();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); });
}

/** The backup that makes itself (autoBackup.js): looked at a moment after opening, and whenever the app comes back. */
function weeklyBackup() {
  const look = () => import('./autoBackup.js').then((m) => m.autoBackupIfDue()).catch((problem) => console.error(problem));
  setTimeout(look, 3000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); });
}

/** Show a page of the app, as if it had been tapped to. */
function goTo(path) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/**
 * A link that opens the app (living.lifeis.app://do/add-to-groceries?item=eggs, from a shortcut on the icon,
 * Siri or Google) goes to that page in the app, as if it had been tapped there. So does a tap on the Home Screen widget
 * (living.lifeis.app://open/groceries), which can only open the pages named here.
 */
const WIDGET_OPENS = { '/open/week': '/week', '/open/groceries': '/groceries', '/open/widgets': '/settings/connections#home-widget' };
async function followLinks() {
  const { App: Phone } = await import('@capacitor/app');
  const go = (address) => {
    // Read as an ordinary web address: a phone whose web view is from before late 2024 finds no host in "living.lifeis.app://do".
    const inside = /^living\.lifeis\.app:\/\/(.+)$/i.exec(String(address));
    let url;
    try { url = new URL(`https://lifeis.invalid/${inside?.[1] ?? ''}`); } catch { return; }
    const path = url.pathname.replace(/\/+$/, '');
    if (WIDGET_OPENS[path]) { goTo(WIDGET_OPENS[path]); return; }
    if (!/^\/do\/[a-z-]{1,40}$/.test(path)) return;
    window.history.pushState({}, '', path + url.search);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  const first = await Phone.getLaunchUrl().catch(() => null);
  if (first?.url) go(first.url);
  Phone.addListener('appUrlOpen', ({ url }) => go(url));
}

start().catch((problem) => {
  console.error(problem);
  root.render(<p style={{ padding: 24, fontFamily: 'sans-serif' }}>{t("Life Is couldn't open on this device.")} {String(problem?.message ?? problem)}</p>);
});
