/**
 * One shared place for two things every page needs, so no page has to do them itself:
 *
 *   1. When a tap can't reach Life Is (no network, or a web server in front of it answering 502, 503 or 504), the person
 *      is told once, in a bar at the top, with what to do. A page that already shows its own message for that failure
 *      does not get a second one: errorMessage() in components/ui.jsx tells this file it spoke (`markTold`), and the bar
 *      appears only for a failure nobody told the person about (a handler with no catch, or one that swallows it).
 *   2. A change is never sent twice by a double tap: while an identical change (same method, address and body) is on
 *      its way, a second caller is given the first one's answer and nothing more is sent. The same change made again
 *      after the first one has finished goes out as usual. On top of that, the one button or form that was pressed
 *      is dimmed and held after a moment (not the rest of the page), so a slow connection does not invite more taps.
 *      It lets go after 12 seconds whatever happens, so a stuck request can't freeze it.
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

/** When a page last said itself that Life Is can't be reached. */
let toldUnreachedAt = -Infinity;
/** A page showed this failure itself, so the shared bar stays quiet for it. */
export function markTold(err) {
  if (isUnreached(err)) toldUnreachedAt = Date.now();
  if (err && typeof err === 'object') { try { err.toldAlready = true; } catch { /* a frozen error: the bar may repeat it */ } }
}

/** Failures this close together (ms) are one lost connection. */
const SAME_MOMENT = 1000;
const reads = new Set(['get', 'head', 'options']);
const quiet = (config) => !config || config.quiet === true || config.headers?.['X-Background'] === '1' || /^\/api\/(auth\/active|auth\/logout)/.test(String(config.url ?? ''));
const ours = (config) => typeof config?.url === 'string' && config.url.startsWith('/api/') && !config.baseURL;

const controls = 'button,[role="button"],input,select,summary,a';
const copyError = (err, config) => {
  try { return Object.assign(Object.create(Object.getPrototypeOf(err)), err, { config }); } catch { return err; }
};

export function installReach({ axios, document, window, t = (x) => x, lockAfterMs = 150, lockMostMs = 12_000, barMs = 10_000, waitMs = 400 }) {
  toldUnreachedAt = -Infinity;
  let sending = 0;
  let pressed = null; // the button or form the person just used, until the change it starts is sent
  const holds = new Map(); // element -> how many changes it is waiting for
  const inflight = new Map(); // "method address body" -> the answer on its way
  const hold = (el) => { holds.set(el, (holds.get(el) ?? 0) + 1); el.dataset.sending = '1'; };
  const release = (el) => {
    const n = (holds.get(el) ?? 1) - 1;
    if (n <= 0) { holds.delete(el); delete el.dataset.sending; } else holds.set(el, n);
  };

  axios.interceptors.request.use((config) => {
    if (ours(config) && !reads.has(String(config.method ?? 'get').toLowerCase()) && !quiet(config)) {
      sending += 1;
      const mine = { done: false };
      config.lifeisSend = mine;
      const el = pressed && Date.now() - pressed.at < 400 ? pressed.el : null;
      let held = false;
      const end = () => {
        if (mine.done) return;
        mine.done = true; clearTimeout(on); clearTimeout(off); sending = Math.max(0, sending - 1);
        if (held && el) release(el);
      };
      const on = setTimeout(() => { if (!mine.done && el && el.dataset) { held = true; hold(el); } }, lockAfterMs);
      const off = setTimeout(end, lockMostMs);
      mine.end = end;
      // An identical change already on its way: give the second caller that answer instead of sending it again.
      // Asked here, in the adapter, because by now the body is the text that is really sent (it is still an object above).
      const inner = config.adapter;
      config.adapter = (cfg) => {
        const go = () => Promise.resolve(typeof inner === 'function' ? inner(cfg) : axios.getAdapter(inner ?? axios.defaults?.adapter)(cfg));
        const data = cfg.data;
        if (data !== undefined && data !== null && typeof data !== 'string') return go(); // a file being uploaded
        const key = [String(cfg.method).toLowerCase(), cfg.url, JSON.stringify(cfg.params ?? null), data ?? ''].join(' ');
        const running = inflight.get(key);
        if (running) {
          return running.then(
            (response) => ({ ...response, config: cfg }),
            (err) => { throw copyError(err, cfg); },
          );
        }
        const run = go();
        inflight.set(key, run);
        // Forgotten when it ends, or when the wait is over (a save that never answers must not swallow every retry after it).
        const forget = setTimeout(() => { if (inflight.get(key) === run) inflight.delete(key); }, lockMostMs);
        const clear = () => { clearTimeout(forget); if (inflight.get(key) === run) inflight.delete(key); };
        run.then(clear, clear);
        return run;
      };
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
    // The same lost connection can fail two requests at once (an add, and the suggestions under the box): one message is enough.
    // Only a read is left unsaid. A change that was not saved is always said, whatever else was told a moment ago.
    const failedAt = Date.now();
    setTimeout(() => {
      if (err.toldAlready) return;
      err.toldAlready = true;
      if (unreached && !change && toldUnreachedAt >= failedAt - SAME_MOMENT) return;
      say(unreached ? t(UNREACHED) : detail);
    }, waitMs);
    return Promise.reject(err);
  });

  // What the person just pressed, so only that button or form waits. A held one can't be used again.
  document.addEventListener('click', (event) => {
    const el = event.target?.closest?.(controls);
    if (!el) return;
    if (el.dataset?.sending) { event.preventDefault(); event.stopImmediatePropagation(); return; }
    pressed = { el, at: Date.now() };
  }, true);
  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (form?.dataset?.sending) { event.preventDefault(); event.stopImmediatePropagation(); return; }
    if (form?.dataset) pressed = { el: form, at: Date.now() };
  }, true);

  return { sending: () => sending, say };
}
