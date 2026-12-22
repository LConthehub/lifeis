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
 * On the iPhone only, the free trial is a $0 purchase of its own ("14-day Trial", trial_14_day), because Apple asks for that. startTrial() gets it,
 * and the day the trial began is the day Apple first recorded it, kept under "trial_started". query() answers it as
 * `trial_started`, apart from `purchased`, so having the trial never counts as having unlocked Life Is. The earlier of that day
 * and one already kept on this phone counts, so a trial never gets longer.
 *
 * The stand-in for Google (a pretend purchase kept in the page's storage) is for walk-throughs only. It is on
 * only when a walk-through sets localStorage "lifeis.try-google-stand-in" to "on". Never by default: off a phone
 * without that switch the app is the Windows version, and nothing unlocks without a code. A second switch, APPLE_SWITCH
 * (where.js), makes the stand-in act as Apple's store, with the trial. "lifeis.stand-in-store-says" then holds what the store
 * does next: "cancel", "pending" or "unreachable" (nothing there: it goes through).
 *
 * Only the answers are kept, where the device keeps its other settings (kept.js): "unlocked", "windows_added",
 * and the PC's own number "pc_number". Nothing about the person is sent anywhere by Life Is.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { codeFor, codeMatches, isPcNumber, newPcNumber } from './pcCode.js';
import { t } from '../lang.js';
import { onApple, storeName } from '../where.js';
import { sayUnlocked } from '../unlocked.js';
import { earlierTrial } from '../../../core/src/access.ts';

export const SWITCH = 'lifeis.try-google-stand-in';
const STAND_IN = { unlock: 'lifeis.stand-in-google-purchase', windows: 'lifeis.stand-in-google-add-windows' };
const STAND_IN_TRIAL = 'lifeis.stand-in-apple-trial';   // the day the pretend Apple first recorded the trial
const STAND_IN_SAYS = 'lifeis.stand-in-store-says';

/** A paid phone locks again only after this many empty answers from Google Play, spread over at least this many days. */
export const LOCK_AFTER_ANSWERS = 3;
export const LOCK_AFTER_DAYS = 3;

/**
 * The native plugin. buy({ product }) answers { purchased }; query() answers { purchased, windows }. The iPhone's also answers
 * { pending: true } while a purchase waits for approval, and `trial_started` (Apple's first purchase date, as text) once the trial is held.
 */
const Billing = registerPlugin('LifeIsBilling');

const flag = (key) => { try { return localStorage.getItem(key) === 'bought'; } catch { return false; } };
const inStore = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const standInTrial = () => (onApple() && inStore(STAND_IN_TRIAL) ? { trial_started: inStore(STAND_IN_TRIAL) } : {});
const standIn = {
  async buy({ product }) {
    const says = onApple() ? inStore(STAND_IN_SAYS) : null;
    if (says === 'unreachable') throw new Error('The App Store could not be reached just now.');
    if (says === 'cancel' || says === 'pending') return { purchased: false, ...(says === 'pending' ? { pending: true } : {}) };
    // Like Apple, a trial held already keeps its first day.
    if (product === 'trial') { if (!inStore(STAND_IN_TRIAL)) localStorage.setItem(STAND_IN_TRIAL, new Date().toISOString()); return { purchased: true, ...standInTrial() }; }
    try { localStorage.setItem(STAND_IN[product], 'bought'); } catch { /* nowhere to keep it */ }
    return { purchased: true };
  },
  async query() {
    if (onApple() && inStore(STAND_IN_SAYS) === 'unreachable') throw new Error('The App Store could not be reached just now.');
    return { purchased: flag(STAND_IN.unlock), windows: flag(STAND_IN.windows), ...standInTrial() };
  },
};
const google = { buy: (what) => Billing.buy(what), query: (options) => Billing.query(options) };

const native = () => Capacitor.isNativePlatform();
const standInOn = () => inStore(SWITCH) === 'on' || onApple();
/** 'phone' on a phone (or in a walk-through that turned the stand-in on); otherwise 'windows'. */
const mode = () => (native() || standInOn() ? 'phone' : 'windows');
const real = () => native() && Capacitor.isPluginAvailable('LifeIsBilling');
const canBuy = () => mode() === 'phone' && (real() || (!native() && standInOn()));

/**
 * @param kept     where the device remembers things (kept.js)
 * @param refresh  tells the part of the app that answers requests to read the kept answers again
 */
export function makeUnlock({ kept, refresh }) {
  const source = () => (real() ? google : standIn);
  const on = async (name) => { const value = await kept.get(name); return value === true || value === 'true'; };
  const state = async () => ({ unlocked: await on('unlocked'), windows: await on('windows_added') });
  /**
   * The iPhone only: keeps the day Apple first recorded the trial, unless this phone already has an earlier day (a trial begun before
   * this existed, or brought back in a backup). Answers the day now kept, or null when Apple gave none.
   */
  const keepTrial = async (day) => {
    const apple = onApple() && typeof day === 'string' ? Date.parse(day) : NaN;
    if (Number.isNaN(apple)) return null;
    const own = await kept.get('trial_started');
    const had = own ? new Date(own).getTime() : NaN;
    const mine = Number.isNaN(had) ? null : new Date(had).toISOString();
    const began = earlierTrial(mine, new Date(apple).toISOString());
    if (began === mine) return began;
    await kept.set('trial_started', began);
    await refresh();
    return began;
  };
  /**
   * Reads Google Play's answer into what is kept. A "yes" always counts at once. One empty answer does not lock a phone
   * that was paid for: Google Play answers empty when it is signed in to another Google account, after a reinstall, and
   * for a moment after some updates. So an empty answer is only counted (empty_answers, empty_since, kept with the other
   * settings), and the phone locks once it has been empty at least LOCK_AFTER_ANSWERS times over at least LOCK_AFTER_DAYS
   * days with no "yes" between. A real refund therefore still locks in the end. "Restore my purchase" (explicit)
   * never locks: it says what Google Play holds and leaves what is kept alone, unless Google says yes.
   * An answer that holds only the iPhone's trial is an empty answer about the unlock, like any other.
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
    if (was.unlocked !== final.unlocked) await refresh();
    // After a reinstall, or on a second iPhone: the trial carries on from its first day. If the day can't be kept just now, the next look tries again.
    const began = await keepTrial(found.trial_started).catch((problem) => { console.error(problem); return null; });
    // A restore reports what Google Play holds, so "no purchase" is never shown beside a phone it did not unlock.
    return { ...(explicit ? now : final), ...(began ? { began } : {}) };
  };
  const failed = async (problem) => ({ ...(await state()), problem: problem?.message ? String(problem.message) : t('Life Is could not reach {store} just now.', { store: t(storeName()) }) });
  const purchase = (product) => async () => {
    if (!canBuy()) return failed(new Error(t('Buying is not available here.')));
    try {
      const got = await source().buy({ product });
      const bought = got.purchased === true;
      // Paid is paid: kept at once, before the store is asked again. Its list of purchases can lag behind, or not be reached.
      if (bought && product === 'unlock' && !(await on('unlocked'))) { await kept.set('unlocked', true); await refresh(); }
      const now = bought ? await sync().catch((problem) => { console.error(problem); return state(); }) : await state();
      if (bought && product === 'unlock') sayUnlocked('bought');
      return { ...now, bought, ...(got.pending === true ? { pending: true } : {}) };
    } catch (problem) { return failed(problem); }
  };

  /** A look nobody asked for. A purchase it finds that this phone did not know of (approved later, or after a reinstall) is said. */
  const look = async () => {
    const was = await on('unlocked');
    const now = await sync();
    if (!was && now.unlocked) sayUnlocked('found');
    return now;
  };

  // A purchase that was pending and clears later (cash at a store) is acknowledged by the plugin, which then tells the page.
  if (real()) Billing.addListener('purchaseCompleted', () => { look().then(() => window.dispatchEvent(new Event('lifeis-access'))).catch((problem) => console.error(problem)); }).catch(() => {});

  /** Whether the free trial is started by hand here, through the store (the iPhone and iPad app). */
  const trialByHand = () => onApple() && canBuy();

  return {
    mode,
    trialByHand,
    /**
     * "Start free trial", on the iPhone only. Answers { started: true, began } with the day Apple first recorded it, which can be long
     * ago after a reinstall. Backed out: { started: false }. Waiting for approval: also { pending: true }. Trouble: { problem }. In each
     * of those nothing is started and nothing kept is changed.
     */
    async startTrial() {
      if (!trialByHand()) return failed(new Error(t('Buying is not available here.')));
      try {
        const got = await source().buy({ product: 'trial' });
        if (got.purchased !== true) return { ...(await state()), started: false, pending: got.pending === true };
        const began = await keepTrial(got.trial_started);
        if (!began) throw new Error(t('Life Is could not reach {store} just now.', { store: t(storeName()) }));
        // This account may hold the unlock as well (an earlier phone): the same look finds it.
        await look().catch((problem) => console.error(problem));
        return { ...(await state()), started: true, began };
      } catch (problem) { return failed(problem); }
    },
    /** Whether the phone's buttons can do anything here. */
    available: canBuy,
    unlocked: () => on('unlocked'),
    windowsAdded: () => on('windows_added'),
    /** "Unlock Life Is": Google Play's own purchase screen. */
    buy: purchase('unlock'),
    /** "Add the Windows version". */
    buyWindows: purchase('windows'),
    /** "Restore my purchase": ask Google Play what this account holds (a new phone, or after a reinstall). */
    async restore() {
      if (!canBuy()) return failed(new Error(t('Restoring is not available here.')));
      try {
        const got = await sync({ explicit: true });
        if (got.unlocked) sayUnlocked('restored');
        return got;
      } catch (problem) { return failed(problem); }
    },
    /** The quiet check, on opening and when the app comes back. If Google Play cannot be reached, what was kept stands. */
    async check() {
      if (!canBuy()) return state();
      try { return await look(); } catch (problem) { return failed(problem); }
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
      sayUnlocked('code');
      return { unlocked: true };
    },
  };
}
