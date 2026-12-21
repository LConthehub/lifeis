/**
 * The one-time unlock, as the rest of the app sees it.
 *
 * The Windows add-on is paused (Dec 15, 2026): nothing offers it. The windows logic below
 * (buyWindows, codeForPc, the "windows_added" answer) is kept so it can come back: to bring it back, show
 * <AddWindows /> in Settings again and offer the add_windows product in the stores.
 *
 * Two places, two ways:
 *   - On the PHONE: "Unlock Life Is" ($14.99) unlocks Life Is on this phone. Our own small Android plugin
 *     (LifeIsBilling.java) talks to Google Play and nothing else. A second purchase, "Add the Windows version"
 *     ($5), lets the phone make a code for one Windows PC (pcCode.js). There is no server check; a refund shows
 *     up the next time Google Play is asked (check), and the app locks again.
 *   - On a WINDOWS PC (the device build running off a phone): no buying here. The PC shows its PC number and
 *     unlocks when the person types the code the phone made for that number.
 *
 * The iPhone's plugin (ios/App/App/LifeIsBilling.swift, the App Store) answers the same two calls. Its query() also
 * takes { restore: true }, which asks the App Store to sync first; Android ignores it.
 *
 * The iPhone's free trial (Dec 21, 2026): on the iPhone the 14-day trial starts only when the person claims the free
 * "14-day Trial" item (trial_14_days, price $0) through the App Store, the way Apple's guideline 3.1.1 asks of an app
 * sold with one purchase. query() answers the day it was claimed as `trial`, and that day is kept as "trial_started",
 * the earlier of it and any day already kept, so claiming it again or reinstalling never lengthens the trial.
 * Android is unchanged: there the trial starts at the first thing written. A walk-through can try the iPhone's way in
 * a browser by setting localStorage "lifeis.try-apple-trial" to "on" (with the stand-in on).
 *
 * The stand-in for Google (a pretend purchase kept in the page's storage) is for walk-throughs only. It is on
 * only when a walk-through sets localStorage "lifeis.try-google-stand-in" to "on". Never by default: off a phone
 * without that switch the app is the Windows version, and nothing unlocks without a code.
 *
 * Only the answers are kept, where the device keeps its other settings (kept.js): "unlocked", "windows_added",
 * and the PC's own number "pc_number". Nothing about the person is sent anywhere by Life Is.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { codeFor, codeMatches, isPcNumber, newPcNumber } from './pcCode.js';
import { t } from '../lang.js';
import { storeName } from '../where.js';
import { earlierTrial } from '../../../core/src/index.ts';

export const SWITCH = 'lifeis.try-google-stand-in';
export const TRIAL_SWITCH = 'lifeis.try-apple-trial';
const STAND_IN = { unlock: 'lifeis.stand-in-google-purchase', windows: 'lifeis.stand-in-google-add-windows', trial: 'lifeis.stand-in-apple-trial' };

/** A paid phone locks again only after this many empty answers from Google Play, spread over at least this many days. */
export const LOCK_AFTER_ANSWERS = 3;
export const LOCK_AFTER_DAYS = 3;

/** The native plugin. buy({ product }) answers { purchased }; query() answers { purchased, windows } (and trial, on the iPhone). */
const Billing = registerPlugin('LifeIsBilling');

const flag = (key) => { try { return localStorage.getItem(key) === 'bought'; } catch { return false; } };
const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const standIn = {
  async buy({ product }) {
    // The trial item keeps the day it was claimed, as the App Store does; claiming it again keeps the first day.
    try { localStorage.setItem(STAND_IN[product], product === 'trial' ? read(STAND_IN.trial) || new Date().toISOString() : 'bought'); } catch { /* nowhere to keep it */ }
    return { purchased: true };
  },
  async query() { return { purchased: flag(STAND_IN.unlock), windows: flag(STAND_IN.windows), trial: read(STAND_IN.trial) || null }; },
};
const google = { buy: (what) => Billing.buy(what), query: (options) => Billing.query(options) };

const native = () => Capacitor.isNativePlatform();
const standInOn = () => { try { return localStorage.getItem(SWITCH) === 'on'; } catch { return false; } };
/** 'phone' on a phone (or in a walk-through that turned the stand-in on); otherwise 'windows'. */
const mode = () => (native() || standInOn() ? 'phone' : 'windows');
const real = () => native() && Capacitor.isPluginAvailable('LifeIsBilling');
const canBuy = () => mode() === 'phone' && (real() || (!native() && standInOn()));
/** Whether the trial starts only by claiming the store's free trial item: on the iPhone (and in a walk-through that asks for it). */
export const trialByStore = () => (real() ? Capacitor.getPlatform() === 'ios' : !native() && standInOn() && read(TRIAL_SWITCH) === 'on');

/**
 * @param kept     where the device remembers things (kept.js)
 * @param refresh  tells the part of the app that answers requests to read the kept answers again
 */
export function makeUnlock({ kept, refresh }) {
  const source = () => (real() ? google : standIn);
  const on = async (name) => { const value = await kept.get(name); return value === true || value === 'true'; };
  const state = async () => ({ unlocked: await on('unlocked'), windows: await on('windows_added') });
  /**
   * Reads Google Play's answer into what is kept. A "yes" always counts at once. One empty answer does not lock a phone
   * that was paid for: Google Play answers empty when it is signed in to another Google account, after a reinstall, and
   * for a moment after some updates. So an empty answer is only counted (empty_answers, empty_since, kept with the other
   * settings), and the phone locks once it has been empty at least LOCK_AFTER_ANSWERS times over at least LOCK_AFTER_DAYS
   * days with no "yes" between. A real refund therefore still locks in the end. "Restore my purchase" (explicit)
   * never locks: it says what Google Play holds and leaves what is kept alone, unless Google says yes.
   */
  const sync = async ({ explicit = false } = {}) => {
    // "Restore my purchase" asks the store to sync first. The iPhone's App Store does that; Android ignores it.
    const found = await source().query(explicit ? { restore: true } : undefined);
    const now = { unlocked: found.purchased === true, windows: found.windows === true };
    const was = await state();
    const lost = (was.unlocked && !now.unlocked) || (was.windows && !now.windows);
    let enough = false;
    if (!lost) {
      await kept.remove('empty_answers'); await kept.remove('empty_since');
    } else if (!explicit) {
      // A start day in the future (the phone's clock was wrong, or the value is damaged) would count as days that never passed: it starts again from now.
      const heldSince = String((await kept.get('empty_since')) || '');
      const heldAt = new Date(heldSince).getTime();
      const since = heldSince && Number.isFinite(heldAt) && heldAt <= Date.now() ? heldSince : new Date().toISOString();
      const count = (Number(await kept.get('empty_answers')) || 0) + 1;
      await kept.set('empty_since', since);
      await kept.set('empty_answers', count);
      const days = (Date.now() - new Date(since).getTime()) / 86_400_000;
      enough = count >= LOCK_AFTER_ANSWERS && days >= LOCK_AFTER_DAYS;
    }
    const final = { unlocked: now.unlocked || (was.unlocked && !enough), windows: now.windows || (was.windows && !enough) };
    if (was.unlocked !== final.unlocked) await kept.set('unlocked', final.unlocked);
    if (was.windows !== final.windows) await kept.set('windows_added', final.windows);
    // The iPhone's trial item: the day it was claimed starts the trial. The earlier day always wins.
    const keptDay = await kept.get('trial_started');
    const ownDay = keptDay instanceof Date ? keptDay.toISOString() : keptDay ?? null;
    const day = trialByStore() && typeof found.trial === 'string' ? earlierTrial(ownDay, found.trial) : ownDay;
    const trialMoved = day !== ownDay;
    if (trialMoved) await kept.set('trial_started', day);
    if (was.unlocked !== final.unlocked || trialMoved) await refresh();
    // A restore reports what Google Play holds, so "no purchase" is never shown beside a phone it did not unlock.
    return explicit ? now : final;
  };
  const failed = async (problem) => ({ ...(await state()), problem: problem?.message ? String(problem.message) : t('Life Is could not reach {store} just now.', { store: t(storeName()) }) });
  const purchase = (product) => async () => {
    if (!canBuy()) return failed(new Error(t('Buying is not available here.')));
    try {
      const bought = (await source().buy({ product })).purchased === true;
      return { ...(bought ? await sync() : await state()), bought };
    } catch (problem) { return failed(problem); }
  };

  // A purchase that was pending and clears later (cash at a store) is acknowledged by the plugin, which then tells the page.
  if (real()) Billing.addListener('purchaseCompleted', () => { sync().then(() => window.dispatchEvent(new Event('lifeis-access'))).catch((problem) => console.error(problem)); }).catch(() => {});

  return {
    mode,
    /** Whether the phone's buttons can do anything here. */
    available: canBuy,
    unlocked: () => on('unlocked'),
    windowsAdded: () => on('windows_added'),
    /** "Unlock Life Is": Google Play's own purchase screen. */
    buy: purchase('unlock'),
    /** "Add the Windows version". */
    buyWindows: purchase('windows'),
    /** "Start free trial": the App Store's own sheet for the free trial item (iPhone only). */
    startTrial: async () => {
      if (!trialByStore()) return failed(new Error(t('Buying is not available here.')));
      const got = await purchase('trial')();
      const day = await kept.get('trial_started');
      return { ...got, started: got.bought === true && Boolean(day) };
    },
    trialByStore,
    /** "Restore my purchase": ask Google Play what this account holds (a new phone, or after a reinstall). */
    async restore() {
      if (!canBuy()) return failed(new Error(t('Restoring is not available here.')));
      try { return await sync({ explicit: true }); } catch (problem) { return failed(problem); }
    },
    /** The quiet check, on opening and when the app comes back. If Google Play cannot be reached, what was kept stands. */
    async check() {
      if (!canBuy()) return state();
      try { return await sync(); } catch (problem) { return failed(problem); }
    },
    /** The phone's side: the code for a PC number. Only once the Windows version has been added. */
    async codeFor(pcNumber) {
      if (!(await on('unlocked')) || !(await on('windows_added'))) return { problem: t('Add the Windows version first.') };
      if (!isPcNumber(pcNumber)) return { problem: t('That is not a PC number. It has 8 letters and numbers, like K7QM-2XW9.') };
      return { code: await codeFor(pcNumber) };
    },
    /** The PC's side: this PC's number, made at random the first time and kept. */
    async pcNumber() {
      let number = await kept.get('pc_number');
      if (!number) { number = newPcNumber(); await kept.set('pc_number', number); }
      return number;
    },
    /** The PC's side: unlock if the typed code is the right one for this PC's number. */
    async enterCode(typed) {
      if (mode() !== 'windows') return { unlocked: await on('unlocked'), problem: t('Codes are typed on the Windows version.') };
      if (!(await codeMatches(await this.pcNumber(), typed))) return { unlocked: false, problem: t('That code does not match this PC. Check it and try again.') };
      await kept.set('unlocked', true);
      await refresh();
      return { unlocked: true };
    },
  };
}
