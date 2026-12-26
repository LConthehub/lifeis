/**
 * The TV screen, the page's side: lock a copy of the week and the grocery list with the TV's code and send it to the TV
 * the person paired, on the home network. The TV (tv/ in this repo) keeps the last copy and shows how old it is.
 *
 * Off to begin with. What is sent, and to whom, is the sentence in TvScreenService (Settings). Nothing goes to the
 * internet: the address is on the person's own network. The code never leaves the phone: only text locked with a key made
 * from it does (AES-GCM; the key is made with PBKDF2 from the code, so the same code makes the same key on the TV).
 *
 * On a phone the request is made by the phone itself (CapacitorHttp), so it reaches http://192.168... In a browser it
 * works only from a page that is allowed to use Web Crypto (https, or http://localhost) and to call the TV.
 */
import axios from 'axios';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { t } from './lang.js';
import { lock } from './tvLock.js';

const KEY = 'lifeis.tv.screen';
const PORT = 8765;
/** No 0, O, 1, I or L: nothing that is read wrongly off a TV. */
export const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export { lock, unlock } from './tvLock.js';
export const SENDS_EVERY_MS = 5 * 60_000;

export const TV_SENDS = "This week's events, plans, meals, chores and grocery list (titles and times only, nothing marked just for you), locked with the TV's code, to the TV you paired on your home Wi-Fi. Nothing goes to the internet.";

const blank = { address: '', code: '', on: false, sentAt: 0, error: '' };
export function tvConfig() {
  try { return { ...blank, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...blank }; }
}
function save(next) {
  localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new Event('lifeis:tv'));
  return next;
}
export function setTvConfig(patch) { return save({ ...tvConfig(), ...patch }); }
export function forgetTv() { localStorage.removeItem(KEY); window.dispatchEvent(new Event('lifeis:tv')); }

/** What was typed for the code, as the TV shows it without the dash. Throws in words if it can't be one. */
export function cleanCode(typed) {
  const code = String(typed ?? '').toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== 8 || [...code].some((c) => !CODE_LETTERS.includes(c))) throw new Error(t('The code on the TV is 8 letters and numbers, like ABCD-2345.'));
  return code;
}

/** What was typed for the address, as http://host:8765. Only a number address on a home network is taken. */
export function cleanAddress(typed) {
  let text = String(typed ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (!text) throw new Error(t('Type the address the TV shows, like 192.168.0.20.'));
  if (!text.includes(':')) text += `:${PORT}`;
  const [host, port] = text.split(':');
  const parts = host.split('.').map(Number);
  const home = parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
    && (parts[0] === 10 || (parts[0] === 192 && parts[1] === 168) || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31));
  if (!home) throw new Error(t('That does not look like an address on your home network. It starts with 192.168, 10 or 172.'));
  if (!/^\d{2,5}$/.test(port)) throw new Error(t('The address has a wrong port.'));
  return `http://${host}:${port}`;
}

async function ask(address, method, path, body) {
  if (Capacitor.isNativePlatform()) {
    const got = await CapacitorHttp.request({ url: address + path, method, headers: { 'Content-Type': 'text/plain' }, data: body, responseType: 'text', connectTimeout: 6000, readTimeout: 10000 });
    return { status: got.status, text: typeof got.data === 'string' ? got.data : JSON.stringify(got.data) };
  }
  const got = await fetch(address + path, { method, headers: { 'Content-Type': 'text/plain' }, body, signal: AbortSignal.timeout(10000) });
  return { status: got.status, text: await got.text() };
}

/** Does a Life Is TV answer at this address? Sends nothing of yours. Throws in words. */
export async function findTv(typedAddress) {
  const address = cleanAddress(typedAddress);
  let got;
  try { got = await ask(address, 'GET', '/hello'); } catch { throw new Error(t('Nothing answered at {address}. Is the Life Is TV app open, and is this phone on the same Wi-Fi?', { address })); }
  let said = null; try { said = JSON.parse(got.text); } catch { /* not ours */ }
  if (got.status !== 200 || said?.app !== 'lifeis-tv') throw new Error(t('Something answered at {address}, but it is not the Life Is TV app.', { address }));
  return address;
}

let sending = null;
/** Makes the copy, locks it and sends it. Records when, or what went wrong. Resolves true when the TV took it. */
export function sendToTv() {
  if (sending) return sending;
  sending = (async () => {
    const config = tvConfig();
    try {
      const address = cleanAddress(config.address);
      const code = cleanCode(config.code);
      const { data } = await axios.get('/api/tv-screen/snapshot', { headers: { 'X-Background': '1' } });
      const { sends, ...copy } = data;
      const body = JSON.stringify(await lock(code, copy));
      let got;
      try { got = await ask(address, 'POST', '/update', body); } catch { throw new Error(t('Could not reach the TV. Is the Life Is TV app open, and is this phone on the same Wi-Fi?')); }
      if (got.status === 403) throw new Error(t('The TV did not accept the code. Check the code on the TV and pair again.'));
      if (got.status !== 200) throw new Error(t('The TV did not take the copy. Try again.'));
      setTvConfig({ sentAt: Date.now(), error: '' });
      return true;
    } catch (err) {
      setTvConfig({ error: err?.message ?? String(err) });
      return false;
    } finally { sending = null; }
  })();
  return sending;
}

/** While Life Is is open and signed in: send now, then every 5 minutes, and when the app comes back to the front. */
export function startTvSender() {
  const go = () => { if (tvConfig().on && document.visibilityState !== 'hidden') sendToTv(); };
  const timer = setInterval(go, SENDS_EVERY_MS);
  document.addEventListener('visibilitychange', go);
  window.addEventListener('online', go);
  go();
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', go); window.removeEventListener('online', go); };
}
