/**
 * The one-time unlock, as the rest of the app sees it: is it unlocked, buy it, restore it, check again.
 *
 * The real path asks our own small Android plugin (LifeIsBilling, in android/app/.../LifeIsBilling.java), which
 * talks to Google Play and nothing else. There is no server check: Google Play is asked, on the phone, whether
 * this Google account owns "Unlock Life Is". A refund shows up the next time that question is asked (check),
 * and the app locks again.
 *
 * Where there is no plugin (a browser, a walk-through, the Windows version for now) a stand-in for Google is
 * used: it keeps a pretend purchase in the page's storage. On a phone WITHOUT the plugin the stand-in is never
 * used, so nothing can be unlocked by accident.
 *
 * Only the answer (unlocked or not) is kept, in the same place as everything else the device remembers
 * (kept.js, under "unlocked"). Nothing about the person is sent anywhere by Life Is.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

const STAND_IN_KEY = 'lifeis.stand-in-google-purchase';

/** The native plugin. Each call answers { purchased: boolean }; a refusal means Google Play could not be reached. */
const Billing = registerPlugin('LifeIsBilling');

/** A stand-in for Google Play: remembers a pretend purchase. A walk-through can remove it to pretend a refund. */
const standIn = {
  async buy() { try { localStorage.setItem(STAND_IN_KEY, 'bought'); } catch { /* nothing to keep it in */ } return { purchased: true }; },
  async query() { try { return { purchased: localStorage.getItem(STAND_IN_KEY) === 'bought' }; } catch { return { purchased: false }; } },
};
const google = {
  buy: () => Billing.buy(),
  query: () => Billing.query(),
};

/** Whether the real plugin is the one to ask. */
const real = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LifeIsBilling');
/** Whether anything can be bought here: the real plugin, or the stand-in (only off a phone). */
const canBuy = () => real() || !Capacitor.isNativePlatform();

/**
 * @param kept     where the device remembers things (kept.js)
 * @param refresh  tells the part of the app that answers requests to read the kept answer again
 */
export function makeUnlock({ kept, refresh }) {
  const source = () => (real() ? google : standIn);
  const isOn = async () => { const value = await kept.get('unlocked'); return value === true || value === 'true'; };
  const remember = async (purchased) => {
    if ((await isOn()) !== purchased) { await kept.set('unlocked', purchased); await refresh(); }
    return purchased;
  };
  const failed = (problem) => ({ unlocked: null, problem: problem?.message ? String(problem.message) : 'Google Play could not be reached just now.' });

  return {
    /** Whether anything can be bought here. */
    available: canBuy,
    /** Whether it is unlocked, as last remembered. */
    unlocked: isOn,
    /** Start the purchase, in Google Play's own screen. */
    async buy() {
      if (!canBuy()) return failed(new Error('Buying is not available here.'));
      try { return { unlocked: await remember((await source().buy()).purchased === true) }; } catch (problem) { return failed(problem); }
    },
    /** Ask Google Play whether this account already bought it (a new phone, or after a reinstall). */
    async restore() {
      if (!canBuy()) return failed(new Error('Restoring is not available here.'));
      try { return { unlocked: await remember((await source().query()).purchased === true) }; } catch (problem) { return failed(problem); }
    },
    /**
     * The quiet check, on opening and when the app comes back. If Google Play cannot be reached, what was last
     * remembered stands; only a clear "not bought" (a refund) locks the app again.
     */
    async check() {
      if (!canBuy()) return { unlocked: await isOn() };
      try { return { unlocked: await remember((await source().query()).purchased === true) }; } catch (problem) { return { ...failed(problem), unlocked: await isOn() }; }
    },
  };
}
