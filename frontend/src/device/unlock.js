/**
 * The one-time unlock, as the rest of the app sees it.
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
 * The stand-in for Google (a pretend purchase kept in the page's storage) is for walk-throughs only. It is on
 * only when a walk-through sets localStorage "lifeis.try-google-stand-in" to "on". Never by default: off a phone
 * without that switch the app is the Windows version, and nothing unlocks without a code.
 *
 * Only the answers are kept, where the device keeps its other settings (kept.js): "unlocked", "windows_added",
 * and the PC's own number "pc_number". Nothing about the person is sent anywhere by Life Is.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { codeFor, codeMatches, isPcNumber, newPcNumber } from './pcCode.js';

export const SWITCH = 'lifeis.try-google-stand-in';
const STAND_IN = { unlock: 'lifeis.stand-in-google-purchase', windows: 'lifeis.stand-in-google-add-windows' };

/** The native plugin. buy({ product }) answers { purchased }; query() answers { purchased, windows }. */
const Billing = registerPlugin('LifeIsBilling');

const flag = (key) => { try { return localStorage.getItem(key) === 'bought'; } catch { return false; } };
const standIn = {
  async buy({ product }) { try { localStorage.setItem(STAND_IN[product], 'bought'); } catch { /* nowhere to keep it */ } return { purchased: true }; },
  async query() { return { purchased: flag(STAND_IN.unlock), windows: flag(STAND_IN.windows) }; },
};
const google = { buy: (what) => Billing.buy(what), query: (options) => Billing.query(options) };

const native = () => Capacitor.isNativePlatform();
const standInOn = () => { try { return localStorage.getItem(SWITCH) === 'on'; } catch { return false; } };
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
  /** Reads Google Play's answer into what is kept. A refund turns a "yes" into a "no". */
  const sync = async (options) => {
    const found = await source().query(options);
    const now = { unlocked: found.purchased === true, windows: found.windows === true };
    const was = await state();
    if (was.unlocked !== now.unlocked) await kept.set('unlocked', now.unlocked);
    if (was.windows !== now.windows) await kept.set('windows_added', now.windows);
    if (was.unlocked !== now.unlocked) await refresh();
    return now;
  };
  const failed = async (problem) => ({ ...(await state()), problem: problem?.message ? String(problem.message) : 'Google Play could not be reached just now.' });
  const purchase = (product) => async () => {
    if (!canBuy()) return failed(new Error('Buying is not available here.'));
    try {
      const bought = (await source().buy({ product })).purchased === true;
      return { ...(bought ? await sync() : await state()), bought };
    } catch (problem) { return failed(problem); }
  };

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
    /** "Restore my purchase": ask Google Play what this account holds (a new phone, or after a reinstall). */
    async restore() {
      if (!canBuy()) return failed(new Error('Restoring is not available here.'));
      try { return await sync({ restore: true }); } catch (problem) { return failed(problem); }
    },
    /** The quiet check, on opening and when the app comes back. If Google Play cannot be reached, what was kept stands. */
    async check() {
      if (!canBuy()) return state();
      try { return await sync(); } catch (problem) { return failed(problem); }
    },
    /** The phone's side: the code for a PC number. Only once the Windows version has been added. */
    async codeFor(pcNumber) {
      if (!(await on('unlocked')) || !(await on('windows_added'))) return { problem: 'Add the Windows version first.' };
      if (!isPcNumber(pcNumber)) return { problem: 'That is not a PC number. It has 8 letters and numbers, like K7QM-2XW9.' };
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
      if (mode() !== 'windows') return { unlocked: await on('unlocked'), problem: 'Codes are typed on the Windows version.' };
      if (!(await codeMatches(await this.pcNumber(), typed))) return { unlocked: false, problem: 'That code does not match this PC. Check it and try again.' };
      await kept.set('unlocked', true);
      await refresh();
      return { unlocked: true };
    },
  };
}
