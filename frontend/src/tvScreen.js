/**
 * The TV screen, the page's side: lock a copy of the week and the grocery list with the TV's code and send it to the TV
 * the person paired, on the home network. The TV (tv/ in this repo) keeps the last copy and shows how old it is.
 *
 * Off to begin with. What is sent, and to whom, is the sentence in TvScreenService (Settings). Nothing goes to the
 * internet: the address is on the person's own network. The pairing code never leaves the phone: it only locks a hello to the TV, and the TV answers with a long key,
 * locked with the code. Copies are locked with that long key (AES-GCM).
 *
 * On a phone the request is made by the phone itself (CapacitorHttp), so it reaches http://192.168... In a browser it
 * works only from a page that is allowed to use Web Crypto (https, or http://localhost) and to call the TV.
 */
import axios from 'axios';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { t } from './lang.js';
import { lock, unlock, pairBody, readPairAnswer } from './tvLock.js';
import { THEME_LIST } from './themeList.js';

const KEY = 'lifeis.tv.screen';
const PORT = 8765;
/** No 0, O, 1, I or L: nothing that is read wrongly off a TV. */
export const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export { lock, unlock, parseTvQr } from './tvLock.js';
export const HOME_ROWS = ['192.168.0', '192.168.1', '192.168.2', '10.0.0', '10.0.1', '192.168.86', '192.168.50', '192.168.4', '192.168.8', '10.1.1', '172.16.0'];
export const SENDS_EVERY_MS = 5 * 60_000;

export const TV_SENDS = "This week's events, plans, meals, chores and grocery list (titles and times only, nothing marked just for you), the colors of your look and, only if you choose it, smaller copies of pictures from the Immich albums you pick, locked with a key only this phone and the TV have, to the TV you paired on your home Wi-Fi. Nothing goes to the internet.";

export const SCREENS = ['week', 'meals', 'photos', 'both'];
const PHOTO_EVERY_MS = 6 * 3600_000;
const blank = { address: '', key: '', name: '', on: false, sentAt: 0, error: '', screen: 'week', photosAt: 0, photoError: '' };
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

async function ask(address, method, path, body, wait = 6000) {
  if (Capacitor.isNativePlatform()) {
    const got = await CapacitorHttp.request({ url: address + path, method, headers: { 'Content-Type': 'text/plain' }, data: body, responseType: 'text', connectTimeout: wait, readTimeout: wait + 4000 });
    return { status: got.status, text: typeof got.data === 'string' ? got.data : JSON.stringify(got.data) };
  }
  const got = await fetch(address + path, { method, headers: { 'Content-Type': 'text/plain' }, body, signal: AbortSignal.timeout(wait + 4000) });
  return { status: got.status, text: await got.text() };
}

/** Asks an address if a Life Is TV is there. Returns { address, name, pairing } or null. Sends nothing of the person's. */
async function hello(address, wait) {
  try {
    const got = await ask(address, 'GET', '/hello', undefined, wait);
    const said = JSON.parse(got.text);
    if (got.status === 200 && said?.app === 'lifeis-tv') return { address, name: String(said.name || 'TV'), pairing: Boolean(said.pairing) };
  } catch { /* nothing there */ }
  return null;
}

/** Does a Life Is TV answer at this address? Throws in words. */
export async function findTv(typedAddress) {
  const address = cleanAddress(typedAddress);
  const got = await hello(address, 6000);
  if (!got) throw new Error(t('No Life Is TV answered at {address}. Is the Life Is TV app open, and is this phone on the same Wi-Fi?', { address }));
  return got;
}

/**
 * Looks for Life Is TVs on the home Wi-Fi with no camera and no typing: asks each address in the usual home ranges, one
 * by one, "are you a Life Is TV?" (GET /hello). Nothing of the person's is sent. The range this phone paired in comes first,
 * and it stops after the first range that has a TV. `onStep(text)` says where it is; `stop.now = true` ends it.
 */
export async function scanForTvs(onStep, stop = { now: false }) {
  const saved = (tvConfig().address || '').replace('http://', '').split(':')[0].split('.').slice(0, 3).join('.');
  const rows = [...new Set([saved, ...HOME_ROWS].filter(Boolean))];
  const found = [];
  for (const row of rows) {
    if (stop.now) break;
    onStep?.(t('Looking at {row}.x', { row }));
    const hosts = Array.from({ length: 254 }, (_, i) => `http://${row}.${i + 1}:${PORT}`);
    let next = 0;
    const worker = async () => {
      while (!stop.now && next < hosts.length) {
        const one = await hello(hosts[next++], 700);
        if (one) found.push(one);
      }
    };
    await Promise.all(Array.from({ length: 48 }, worker));
    if (found.length) break;
  }
  return found;
}

/** Pairs with the TV at this address using the code on its screen. Keeps the long key. Throws in words. */
export async function pairWithTv(address, typedCode) {
  const code = cleanCode(typedCode);
  let got;
  try { got = await ask(address, 'POST', '/pair', JSON.stringify(await pairBody(code))); } catch { throw new Error(t('Could not reach the TV. Is the Life Is TV app open, and is this phone on the same Wi-Fi?')); }
  if (got.status === 403) throw new Error(t('That code did not work. The code on the TV lasts 10 minutes and gets 5 tries. Check the code on the TV, or press OK on the remote for a new one.'));
  if (got.status !== 200) throw new Error(t('The TV did not take the code. Try again.'));
  const key = await readPairAnswer(code, JSON.parse(got.text));
  const one = await hello(address, 4000);
  return setTvConfig({ address, key, name: one?.name ?? 'TV', on: true, error: '' });
}

/** "216 235 232" (how themes.css keeps a color) as #d8ebe8, or '' if there is none. */
const hexOf = (triplet) => {
  const p = String(triplet).trim().split(/\s+/).map(Number);
  return p.length === 3 && p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? `#${p.map((n) => n.toString(16).padStart(2, '0')).join('')}` : '';
};
/** The colors and fonts of the look this phone uses (classic or a theme, light or dark), so the TV can wear the same one. */
export function currentLook() {
  const root = document.documentElement;
  const dark = root.classList.contains('dark');
  const theme = THEME_LIST.find((x) => x.id === root.getAttribute('data-theme'));
  const css = getComputedStyle(root);
  const colors = { a1: hexOf(css.getPropertyValue('--c-honey-700')), a2: hexOf(css.getPropertyValue('--c-honey-500')), good: hexOf(css.getPropertyValue('--c-avocado-600')) };
  if (!theme) return dark ? { page: '#2a190d', box: '#3a2413', bar: '#1f1209', barText: '#fbf4e4', title: '#fbf4e4', text: '#f3e6c9', ...colors } : null;
  const { page, box, bar, barText, title, text } = theme[dark ? 'dark' : 'light'];
  const face = (words) => String(words).replace('Fraunces Variable', 'Fraunces TV').replace('Nunito Variable', 'Nunito TV');
  return { page, box, bar, barText, title, text, ...colors, fd: face(theme.display), fs: face(theme.sans) };
}

let pushing = null;
/**
 * Cooking mode, mirrored on the TV: the dish, the step, what it uses and the timers. Sent when the step or a timer changes (a small
 * copy, a moment after), not on the 5 minute schedule. The phone keeps the timers and the alarm; the TV only shows and counts down.
 * `cooking` is null when cooking ends.
 */
export function pushCooking(cooking) {
  clearTimeout(pushing);
  pushing = setTimeout(async () => {
    const config = tvConfig();
    if (!config.on || !config.key || !config.address) return;
    try {
      const body = JSON.stringify(await lock(config.key, { cooking: cooking && { ...cooking, phoneNow: Date.now() } }));
      await ask(cleanAddress(config.address), 'POST', '/update', body);
    } catch { /* the 5 minute copy and the next change try again */ }
  }, cooking ? 400 : 0);
}

/**
 * While a dish is open: asks the TV about once a second which remote buttons were pressed ("next", "back", "ok") and hands each to
 * `onButton`. The TV can't call the phone, so the phone asks. Returns a function that stops it.
 */
export function listenToTvButtons(onButton) {
  let alive = true;
  let busy = false;
  const timer = setInterval(async () => {
    const config = tvConfig();
    if (!alive || busy || !config.on || !config.key || !config.address) return;
    busy = true;
    try {
      const got = await ask(cleanAddress(config.address), 'POST', '/buttons', JSON.stringify(await lock(config.key, { poll: 1 })), 1500);
      if (got.status === 200) for (const b of await unlock(config.key, JSON.parse(got.text))) if (alive) onButton(b);
    } catch { /* the TV is not there just now: ask again */ } finally { busy = false; }
  }, 1000);
  return () => { alive = false; clearInterval(timer); };
}

/** A picture from the library, made smaller (1280 wide at most, JPEG) so a few fit in one copy for the TV. */
async function small(id) {
  const { data } = await axios.get(`/api/photos/preview?id=${id}`, { responseType: 'arraybuffer', headers: { 'X-Background': '1' } });
  const bitmap = await createImageBitmap(new Blob([data]));
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.72);
}
/** Photos from the albums the person marked for the TV, small. Only now and then, and only when the screen shows photos. */
async function photosForTv(config) {
  if (config.screen !== 'photos' && config.screen !== 'both') return undefined;
  if (config.photosAt && Date.now() - config.photosAt < PHOTO_EVERY_MS) return undefined;
  try {
    const { data } = await axios.get('/api/tv-screen/photos', { headers: { 'X-Background': '1' } });
    const out = [];
    for (const id of data.ids) { try { out.push(await small(id)); } catch { /* skip one that will not load */ } }
    setTvConfig({ photosAt: Date.now(), photoError: '' });
    return out;
  } catch (err) {
    setTvConfig({ photoError: err?.response?.data?.error ?? err?.message ?? String(err) });
    return undefined;
  }
}

const SHOWN = ['event', 'meal', 'use_by'];
const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/**
 * For a Life Is server that has no TV screen yet (it answers 404): the same copy, made here from what every server already
 * offers. Events marked just for one person are left out, and so is any event that can't be read to check; plans and chores are
 * left out too, since an older server can't say which are private or who they are for.
 */
export async function snapshotFromOlderServer(get = axios.get) {
  const quiet = (params) => ({ params, headers: { 'X-Background': '1' } });
  const today = localDay(new Date());
  const entries = (await get('/api/calendar', quiet({ start: today, days: 7 }))).data;
  const lines = [];
  const events = entries.filter((e) => e.kind === 'event' && e.id !== null).slice(0, 40);
  const shared = new Set();
  await Promise.all([...new Set(events.map((e) => e.id))].map(async (id) => {
    try { if ((await get(`/api/calendar/events/${id}`, quiet())).data?.just_me === false) shared.add(id); } catch { /* left out */ }
  }));
  for (const e of entries) {
    if (!SHOWN.includes(e.kind)) continue;
    if (e.kind === 'event' && !shared.has(e.id)) continue;
    lines.push({ kind: e.kind, day: e.day, time: e.time ?? null, title: e.title, detail: e.kind === 'meal' ? (e.detail ?? null) : null });
  }
  const list = (await get('/api/kitchen/grocery', quiet())).data;
  const groceries = list.filter((g) => !g.done).slice(0, 80).map((g) => ({ id: g.id, label: g.label, amount: g.amount, done: false }));
  return { today, sent_at: new Date().toISOString(), lines: lines.slice(0, 120), groceries };
}

/** Waits for a step, but not forever: a step that stalls says which one it was. */
const within = (ms, label, work) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(t('Stopped while {step}. Try Send now again.', { step: label }))), ms);
  Promise.resolve(work).then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
});

let sending = null;
/** Makes the copy, locks it and sends it. Records when, or what went wrong. Resolves true when the TV took it. */
export function sendToTv() {
  if (sending) return sending;
  sending = (async () => {
    const config = tvConfig();
    try {
      const address = cleanAddress(config.address);
      if (!config.key) throw new Error(t('Pair with the TV first.'));
      const data = await within(30_000, 'reading your week', axios.get('/api/tv-screen/snapshot', { headers: { 'X-Background': '1' } }).then((r) => r.data, (err) => {
        if (err?.response?.status === 404) return snapshotFromOlderServer();   // a server without the TV screen: make the copy here
        throw err;
      }));
      const { sends, ...copy } = data;
      const photos = await within(90_000, 'getting photos', photosForTv(config));
      const body = JSON.stringify(await within(10_000, 'locking the copy', lock(config.key, { ...copy, look: currentLook(), screen: config.screen, ...(photos ? { photos } : {}) })));
      let got;
      try { got = await within(20_000, 'sending to the TV', ask(address, 'POST', '/update', body)); } catch (err) { throw new Error(err?.message?.startsWith('Stopped') ? err.message : t('Could not reach the TV. Is the Life Is TV app open, and is this phone on the same Wi-Fi?')); }
      if (got.status === 403) throw new Error(t('The TV no longer knows this phone. Pair again.'));
      if (got.status !== 200) throw new Error(t('The TV did not take the copy. Try again.'));
      setTvConfig({ sentAt: Date.now(), error: '' });
      return true;
    } catch (err) {
      const status = err?.response?.status;
      setTvConfig({ error: status === 404 ? t('Your Life Is server did not answer the way Life Is expects. Update the server, then tap Send now.') : status === 401 || status === 403 ? t('Sign in to Life Is again, then tap Send now.') : (err?.message ?? String(err)) });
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
