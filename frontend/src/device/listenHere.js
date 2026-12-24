/**
 * Voice search that stays on the phone: what is said is turned into words by the phone itself, and the sound is never
 * sent anywhere. So this is not an outside connection and has no switch; the phone asks for the microphone the first
 * time the mic is tapped.
 *
 *   iPhone and iPad  LifeIsListen.swift, where the device can do it for the app's language (requiresOnDeviceRecognition).
 *   Android 12 on    LifeIsListen.java, Android's own on-device recognizer, where the phone has one. On Android 13 and
 *                    later the phone may need to fetch its voice file for the language first ("download").
 *
 * Where the phone cannot, an iPhone shows no mic, and an Android phone is offered its usual voice typing, which may send
 * the sound to Google and is off until turned on (phoneVoice.js). A browser has its own mic in Search.jsx.
 *
 * In a browser, where the app is only tried out, a test can hand in a stand-in for the plugin as window.lifeisTryListen
 * (with hearAvailable, hear, hearStop, getVoiceFile and addListener).
 *
 * Not yet tried on a real phone.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { dateLocale, t } from '../lang.js';
import { inApp } from '../where';
import { saveHeardHere } from './phoneVoice';

// The languages this phone turned out not to have, on a phone that cannot say so beforehand (Android 12).
const MISSING = 'lifeis.voiceMissing';
const missing = () => { try { return (localStorage.getItem(MISSING) ?? '').split(' ').includes(dateLocale()); } catch { return false; } };
const noteMissing = () => { try { localStorage.setItem(MISSING, `${localStorage.getItem(MISSING) ?? ''} ${dateLocale()}`.trim()); } catch { /* asked again next time */ } };

const standIn = () => (typeof window !== 'undefined' ? window.lifeisTryListen : undefined);
let plugin = null;
function voice() {
  if (!inApp()) return null;
  const tryOut = standIn();
  if (tryOut) return tryOut;
  if (!Capacitor.isNativePlatform()) return null;
  if (!plugin) plugin = registerPlugin('LifeIsListen');
  return plugin;
}

/**
 * Whether this phone can turn speech into words by itself, in the app's language: 'yes', 'download' (once it has fetched
 * its voice file) or 'no'. Never asks for the microphone. A phone that does not answer in a few seconds is a 'no'.
 */
export async function listenCan() {
  const v = voice();
  if (!v) return 'no';
  const slow = new Promise((done) => { setTimeout(() => done(null), 4000); });
  let answer = null;
  try { answer = await Promise.race([v.hearAvailable({ language: dateLocale() }), slow]); } catch { /* it could not say: a no */ }
  let can = ['yes', 'download'].includes(answer?.available) ? answer.available : 'no';
  // `sure` is false where the phone only knows it has a recognizer, not for which languages.
  if (can === 'yes' && answer.sure === false && missing()) can = 'no';
  saveHeardHere(can === 'yes');
  return can;
}

/**
 * Listens once and gives back what was heard ('' when nothing was). `onWords` gets the words so far. It stops by itself
 * after a short silence. A refusal throws an Error in plain words; one with `cannot` set means this phone turned out not
 * to be able to for this language.
 */
export async function listenHere(onWords = () => {}) {
  const v = voice();
  if (!v) throw new Error(t("Voice isn't available on this device."));
  const handle = await v.addListener('words', (m) => { if (m?.words) onWords(m.words); });
  try {
    return String((await v.hear({ language: dateLocale() }))?.words ?? '').trim();
  } catch (err) {
    if (err?.code === 'denied') throw new Error(t("Life Is isn't allowed to use the microphone and speech. You can allow both for Life Is in your phone's settings."));
    if (err?.code === 'unavailable') { noteMissing(); saveHeardHere(false); throw Object.assign(new Error(t("Voice isn't available on this device.")), { cannot: true }); }
    throw new Error(t("Didn't catch that. Tap the mic to try again, or type instead."));
  } finally { handle?.remove?.(); }
}

/** Stops listening early; what was said so far still comes back from listenHere. */
export async function stopListeningHere() {
  try { await voice()?.hearStop(); } catch { /* already stopped */ }
}

/** Android only: asks the phone to fetch its own voice file for the app's language. Only on the person's tap. */
export async function getVoiceFile() {
  await voice().getVoiceFile({ language: dateLocale() });
}
