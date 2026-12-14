/**
 * Voice search in the Android app, through the phone's own voice typing (@capacitor-community/speech-recognition,
 * which uses Android's SpeechRecognizer).
 *
 * Android hands what is said to the phone's chosen speech service. On most phones that is Google's, which may send
 * the sound to Google to turn it into words; some phones do it on the phone. Life Is cannot tell which, so this is an
 * outside connection like the others: off until the person turns it on, with `PHONE_VOICE.sends` on screen before they
 * do. It is kept per phone (in this app's own storage, not the database), since the speech service belongs to the phone.
 * Life Is gets back only the words, and keeps nothing of them beyond the search box.
 *
 * A browser keeps its own mic in Search.jsx, shown only where the browser says the voice stays on the device.
 *
 * In a browser, where the app is only tried out, a test can hand in a stand-in for the plugin as
 * window.lifeisTryPhoneVoice (with the same available, checkPermissions, requestPermissions, start and stop).
 *
 * Not yet tried on a real phone: written from the plugin's source (version 8.0.0).
 */
import { Capacitor } from '@capacitor/core';
import { inApp } from '../where';

export const PHONE_VOICE = {
  name: 'Voice search',
  sends: "When you tap the mic and speak, your phone's own voice typing turns what you say into words. On most Android phones that is Google's speech service, which may send the sound to Google to do it. Some phones do it on the phone. Life Is can't tell which, and gets back only the words.",
};

const KEY = 'lifeis.phoneVoice';
const standIn = () => (typeof window !== 'undefined' ? window.lifeisTryPhoneVoice : undefined);
const onAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

/** Whether this is the Android app, where voice search can be offered at all. */
export const phoneVoiceOffered = () => inApp() && (onAndroid() || Boolean(standIn()));

/** Whether the person has turned voice search on, on this phone. */
export function phoneVoiceOn() {
  try { return phoneVoiceOffered() && localStorage.getItem(KEY) === 'on'; } catch { return false; }
}
export function setPhoneVoiceOn(on) {
  try { if (on) localStorage.setItem(KEY, 'on'); else localStorage.removeItem(KEY); } catch { /* storage closed: stays off */ }
}

async function plugin() {
  const tryOut = standIn();
  if (tryOut) return tryOut;
  const { SpeechRecognition } = await import('@capacitor-community/speech-recognition');
  return SpeechRecognition;
}

/** Whether this phone has voice typing to use (some phones have none). Never asks for the microphone. */
export async function phoneVoiceCan() {
  if (!phoneVoiceOffered()) return false;
  try { return Boolean((await (await plugin()).available())?.available); } catch { return false; }
}

const MIC = "Life Is needs the microphone for voice search. You can allow it for Life Is in your phone's settings.";
const MISSED = "Didn't catch that. Tap the mic to try again, or type instead.";

/**
 * Listens once, in the phone's own language, and gives back what was heard as words ('' when nothing was).
 * Only when voice search is on. Asks for the microphone the first time. A failure throws an Error in plain words.
 */
export async function phoneListen() {
  if (!phoneVoiceOn()) throw new Error('Voice search is off. You can turn it on from the mic in search.');
  const voice = await plugin();
  let allowed;
  try {
    allowed = await voice.checkPermissions();
    if (allowed?.speechRecognition !== 'granted') allowed = await voice.requestPermissions();
  } catch { allowed = null; }
  if (allowed?.speechRecognition !== 'granted') throw new Error(MIC);
  let heard;
  try { heard = await voice.start({ maxResults: 1, partialResults: false, popup: false }); } catch { throw new Error(MISSED); }
  return (heard?.matches?.[0] ?? '').trim();
}

/** Stops listening early; what was said so far still comes back from phoneListen. */
export async function phoneStopListening() {
  try { await (await plugin()).stop(); } catch { /* already stopped */ }
}
