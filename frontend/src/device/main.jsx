/**
 * Where the app starts. The same pages as always (App), with one difference made here: where their requests
 * go. Either they are answered inside the app (answer.js) from a database on the phone, or they are sent to
 * a Life Is the person hosts (remote.js). Which one is asked once (Welcome) and remembered (kept.js).
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import axios from 'axios';
import { Capacitor } from '@capacitor/core';
import { migrate, trialKept } from '../../../core/src/index.ts';
import App from '../App';
import '../index.css';
import '../timeZone.js';
import { answerInside } from './adapter.js';
import { kept } from './kept.js';
import Welcome from './Welcome.jsx';
import { makeUnlock } from './unlock.js';
import { printOnPhone } from './phonePrint.js';
import { clearSignOutState } from '../screenGuard.js';

const root = ReactDOM.createRoot(document.getElementById('root'));
const onPhone = Capacitor.isNativePlatform();
// Printing works the same wherever the household is kept. Only Android needs this, and only it has the plugin.
if (Capacitor.getPlatform() === 'android') printOnPhone();
/** The one-time unlock (unlock.js), once Life Is is keeping things on this device. */
let unlock = null;

/** Everything kept on this phone: the handlers and the database are inside the app. */
async function onThisPhone() {
  // On a phone the database is encrypted. In a browser, where the app is only tried out, a stand-in is used.
  const { db, saved } = onPhone ? await (await import('./nativeDatabase.js')).openNativeDatabase() : await (await import('./database.js')).openDeviceDatabase();
  // An update that changes the database first makes a copy of it, when weekly backups are on (autoBackup.js).
  await migrate(db, () => import('./autoBackup.js').then((m) => m.backupBeforeUpdate(db)).then(() => {}));
  const { deviceAnswers } = await import('./answer.js');
  const fetcher = onPhone ? (await import('./outside.js')).phoneFetcher : undefined;
  // The phone's own built-in AI, where it has one. In a browser, where the app is only tried out, a test can
  // hand in a stand-in as window.lifeisTryPhoneModel.
  const phone = onPhone ? (await import('./phoneModel.js')).phoneModel() : window.lifeisTryPhoneModel ?? null;
  const outside = { ...(fetcher ? { fetcher } : {}), ...(fetcher || phone ? { assistant: { ...(fetcher ? { fetcher } : {}), ...(phone ? { phone } : {}) } } : {}) };
  // When the free trial began is kept twice (core/src/trialKept.ts): in the phone's keystore, and in the database's
  // settings, which every backup carries. The earlier day wins, so clearing the app's data and then bringing a backup
  // back cannot restart the trial; a backup can only make it older. Whether it is unlocked comes from Google Play
  // (unlock.js); only the answer is kept here, in the keystore.
  const trial = trialKept(db, { get: () => kept.get('trial_started'), set: (day) => kept.set('trial_started', day) });
  const held = {
    read: async () => ({ trial_started: await trial.read(), unlocked: [true, 'true'].includes(await kept.get('unlocked')) }),
    begin: (iso) => trial.begin(iso),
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
    root.render(<React.StrictMode><Welcome onChosen={chosen} onBringBack={bringBack} findCarried={() => import('./autoBackup.js').then((m) => m.findCarriedBackup())} /></React.StrictMode>);
    return;
  }
  if (place.kind === 'server') await onTheirServer(place.address); else await onThisPhone();
  window.lifeisApp = {
    place,
    /** The one-time unlock: { available, unlocked, buy, restore, check }. Only when Life Is is kept on this device. */
    unlock: place.kind === 'device' ? unlock : null,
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
  if (onPhone) {
    await followLinks();
    await phoneReminders();
  }
}

/** The morning reminders made on the phone: scheduled now, again whenever the app comes back, and when changed. */
async function phoneReminders() {
  const { scheduleReminders, followReminderTaps } = await import('./phoneReminders.js');
  const { App: Phone } = await import('@capacitor/app');
  // A change of what reminders say (Settings) sets them all again at once, so no old words are left waiting.
  const again = (event) => scheduleReminders({ reword: Boolean(event?.detail?.reword) }).catch((problem) => console.error(problem));
  followReminderTaps(goTo);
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
 * Siri or Google) goes to that page in the app, as if it had been tapped there.
 */
async function followLinks() {
  const { App: Phone } = await import('@capacitor/app');
  const go = (address) => {
    let url;
    try { url = new URL(address); } catch { return; }
    const path = `/${url.host}${url.pathname}`.replace(/\/+$/, '');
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
  root.render(<p style={{ padding: 24, fontFamily: 'sans-serif' }}>Life Is couldn't open on this device. {String(problem?.message ?? problem)}</p>);
});
