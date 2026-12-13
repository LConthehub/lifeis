/**
 * One shared place for two things every page needs, so no page has to do them itself:
 *
 *   1. When a tap can't reach Life Is (no network, or a web server in front of it answering 502, 503 or 504), the person
 *      is told once, in a bar at the top, with what to do. A page that already shows its own message for that failure
 *      does not get a second one: errorMessage() in components/ui.jsx tells this file it spoke (`markTold`), and the bar
 *      appears only for a failure nobody told the person about (a handler with no catch, or one that swallows it).
 *   2. While a change is on its way to Life Is (a request that is not a plain read), buttons are dimmed and cannot be
 *      pressed, and a form cannot be sent a second time (Enter included), so a slow connection does not make the same
 *      thing twice. The lock starts after a moment, so quick changes never flicker, and lets go after 12 seconds
 *      whatever happens, so a stuck request can't freeze the page.
 *
 * Plain functions, no React: it is given axios, the document and the window, which lets a test hand in stand-ins.
 */

export const UNREACHED = "Life Is can't be reached right now. Check your connection. What you just did may not have been saved, so look before you do it again.";

const isUnreached = (err) => {
  if (!err || err.code === 'ERR_CANCELED') return false;
  if (!err.response) return Boolean(err.isAxiosError || err.request);
  return [502, 503, 504].includes(err.response.status);
};
export { isUnreached };

/** A page showed this failure itself, so the shared bar stays quiet for it. */
export function markTold(err) {
  if (err && typeof err === 'object') { try { err.toldAlready = true; } catch { /* a frozen error: the bar may repeat it */ } }
}

const reads = new Set(['get', 'head', 'options']);
const quiet = (config) => !config || config.quiet === true || config.headers?.['X-Background'] === '1' || /^\/api\/(auth\/active|auth\/logout)/.test(String(config.url ?? ''));
const ours = (config) => typeof config?.url === 'string' && config.url.startsWith('/api/') && !config.baseURL;

export function installReach({ axios, document, window, t = (x) => x, lockAfterMs = 150, lockMostMs = 12_000, barMs = 10_000, waitMs = 400 }) {
  const root = document.documentElement;
  let sending = 0;
  let locked = false;
  const settle = () => { sending = Math.max(0, sending - 1); if (sending === 0 && locked) { locked = false; delete root.dataset.sending; } };

  axios.interceptors.request.use((config) => {
    if (ours(config) && !reads.has(String(config.method ?? 'get').toLowerCase()) && !quiet(config)) {
      sending += 1;
      const mine = { done: false };
      config.lifeisSend = mine;
      const end = () => { if (!mine.done) { mine.done = true; clearTimeout(on); clearTimeout(off); settle(); } };
      const on = setTimeout(() => { if (!mine.done) { locked = true; root.dataset.sending = '1'; } }, lockAfterMs);
      const off = setTimeout(end, lockMostMs);
      mine.end = end;
    }
    return config;
  });

  let bar = null;
  let barTimer = null;
  const say = (words) => {
    if (!bar) {
      bar = document.createElement('div');
      bar.setAttribute('role', 'alert');
      bar.setAttribute('data-unreached', '');
      bar.className = 'fixed inset-x-0 top-0 z-[100] flex items-start gap-2 bg-honey-100 px-4 py-2 text-sm text-honey-700 shadow print:hidden';
      const text = document.createElement('span');
      text.className = 'min-w-0 flex-1 py-2';
      const close = document.createElement('button');
      close.type = 'button';
      close.setAttribute('data-allow-while-sending', '');
      close.className = 'min-h-[44px] shrink-0 rounded-lg px-3 font-semibold underline';
      close.textContent = t('Close');
      close.addEventListener('click', () => { bar.remove(); clearTimeout(barTimer); });
      bar.append(text, close);
      bar.text = text;
    }
    bar.text.textContent = words;
    if (!bar.isConnected) document.body.appendChild(bar);
    clearTimeout(barTimer);
    barTimer = setTimeout(() => bar?.remove(), barMs);
  };

  axios.interceptors.response.use((response) => { response.config?.lifeisSend?.end(); return response; }, (err) => {
    err?.config?.lifeisSend?.end();
    const config = err?.config;
    if (!ours(config) || quiet(config) || err?.toldAlready) return Promise.reject(err);
    const unreached = isUnreached(err);
    const detail = err?.response?.data?.detail;
    const change = !reads.has(String(config.method ?? 'get').toLowerCase());
    if (!unreached && !(change && typeof detail === 'string')) return Promise.reject(err);
    // After a moment, so a page that shows its own message (and says so) is the only one that speaks.
    setTimeout(() => { if (!err.toldAlready) { err.toldAlready = true; say(unreached ? t(UNREACHED) : detail); } }, waitMs);
    return Promise.reject(err);
  });

  // A form can't be sent again while a change is on its way, Enter included.
  document.addEventListener('submit', (event) => {
    if (sending > 0 && locked) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);

  return { sending: () => sending, say };
}
