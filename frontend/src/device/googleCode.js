/**
 * Google's own code inside the Android app, and what it tells Google by itself.
 *
 * The Android app is built with Google Play Billing (the unlock, LifeIsBilling.java) and Google's ML Kit (Gemini Nano
 * for the assistant, device/phoneModel.js, through @capgo/capacitor-llm). Both report to Google how they are running,
 * whether or not the person buys anything or uses the assistant, and Life Is cannot turn that off. The billing code is
 * given none of the person's records, and Google says what is asked of the built-in model stays on the phone. So the pages that list what is sent (What this app sends, the privacy check-up) say so,
 * in the Android app only. docs/privacy.md has the longer account, with where each fact comes from in
 * docs/store-listing.md.
 *
 * The iPhone app buys through iOS itself and uses Apple's own model, so there is no line there. A Life Is someone hosts
 * has none of this code.
 */
import { Capacitor } from '@capacitor/core';
import { t } from '../lang.js';

/** Whether this is the real Android app (either kind: keeping things on the phone, or signed in to a Life Is). */
export const googleCodeHere = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export const googleCode = () => ({
  name: t("Google's own code in this app"),
  sends: t("This app is built with Google's code for the purchase and for the phone's built-in AI. That code tells Google how it is running: the phone's model, this app's version, an identifier, timings and error codes. Your records are not part of it."),
  noSwitch: t("There is no switch for it. It is Google's code, and it runs by itself."),
});
