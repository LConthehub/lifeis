/**
 * Voice in cooking mode: say "Next step" or "Go back" and the open dish moves, so messy hands never touch the screen.
 * Only the iPhone and iPad app has it (LifeIsListen.swift), and only on a device that can turn speech into words by
 * itself: the sound never leaves the device, and nothing that is heard is kept. So this is not an outside
 * connection. It is still off until the person turns it on, on each device, and the cooking screen says it is
 * listening the whole time it is.
 *
 * The microphone is on only while cooking mode is open with Voice on. It stops when cooking mode closes or the app
 * goes to the background.
 *
 * In a browser, where the app is only tried out, a test can hand in a stand-in for the plugin as
 * window.lifeisTryCookVoice (with available, start, stop and addListener).
 *
 * Compiled in the cloud only; not yet tried on a real iPhone.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { dateLocale, language, t } from '../lang.js';

const KEY = 'lifeis.cookVoice';
const standIn = () => (typeof window !== 'undefined' ? window.lifeisTryCookVoice : undefined);
const onIphone = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
let plugin = null;
function voice() {
  const tryOut = standIn();
  if (tryOut) return tryOut;
  if (!onIphone()) return null;
  if (!plugin) plugin = registerPlugin('LifeIsListen');
  return plugin;
}

/** What to say, for each language the app is in. The first of each is the one the screen shows. */
const PHRASES = {
  en: { next: ['next step'], back: ['go back', 'previous step'] },
  es: { next: ['siguiente paso', 'paso siguiente'], back: ['paso anterior', 'regresar'] },
};
const phrases = () => PHRASES[language] ?? null;
// Speech follows the app's language (Spanish as spoken in the United States, where it is released), not the phone's.
const speechLanguage = () => (language === 'en' || language === 'es' ? dateLocale() : null);

/** Whether this device can hear the two commands by itself, in the app's language. Never asks for the microphone. */
export async function cookVoiceCan() {
  const v = voice();
  const lang = speechLanguage();
  if (!v || !lang || !phrases()) return false;
  try { return Boolean((await v.available({ language: lang }))?.available); } catch { return false; }
}

/** Whether the person turned Voice on, on this device. */
export function cookVoiceOn() {
  try { return Boolean(voice()) && localStorage.getItem(KEY) === 'on'; } catch { return false; }
}
export function setCookVoiceOn(on) {
  try { if (on) localStorage.setItem(KEY, 'on'); else localStorage.removeItem(KEY); } catch { /* storage closed: stays off */ }
}

/**
 * Starts listening. `onHeard('next' | 'back')` is called for each command. `onStopped()` is called if the device
 * stops listening by itself (a phone call or another app took the microphone and it could not be started again).
 * Asks for the microphone and speech the first time. Gives back how to stop. A refusal throws an Error in plain words.
 */
export async function startCookVoice(onHeard, onStopped = () => {}) {
  const v = voice();
  const say = phrases();
  if (!v || !say) throw new Error(t("Voice isn't available on this device."));
  const handle = await v.addListener('heard', (m) => { if (m?.what === 'next' || m?.what === 'back') onHeard(m.what); });
  const ended = await v.addListener('stopped', () => { handle?.remove?.(); ended?.remove?.(); onStopped(); });
  try {
    await v.start({ language: speechLanguage(), next: say.next, back: say.back });
  } catch (err) {
    handle?.remove?.(); ended?.remove?.();
    throw new Error(err?.code === 'denied'
      ? t("Life Is isn't allowed to use the microphone and speech. You can allow both for Life Is in your phone's settings.")
      : t("Voice couldn't be started on this device."));
  }
  return () => { handle?.remove?.(); ended?.remove?.(); Promise.resolve(v.stop()).catch(() => {}); };
}
