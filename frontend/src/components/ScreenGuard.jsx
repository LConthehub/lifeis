import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { buttonClass } from './ui';
import { lastUse, markUse } from '../screenGuard';

/**
 * Clearing the screen when nobody is using Life Is.
 *
 * What counts as use: a pointer, touch, key, scroll or wheel in any tab of this browser (a tab says so to the others
 * through this browser's storage, as a time). Requests the page makes by itself are not use. Time is read from the
 * clock, not only from timers, because a tablet or a laptop that goes to sleep stops its timers: the clock is looked at
 * every second, and again at once when the tab is shown, focused or restored.
 *
 * How the server counts (server/src/auth.ts): it signs a session out when its "last seen" is older than the person's
 * time. Requests the person makes move "last seen" up; the page's own background refreshes send X-Background and do
 * not. Someone reading or typing sends nothing, so while they are using the page it says so: at most once every
 * minute (or a quarter of the time, if that is shorter) it posts how many seconds ago they last used it. The server
 * moves "last seen" to that moment, never later than now. A page that is not used says nothing, so the server's own
 * limit still runs, and the page signs itself out at the same time it ends.
 */
const EVENTS = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'scroll', 'wheel'];

/**
 * Watches for idle time. `minutes` is the person's own limit (0 = never). `onExpire()` is called once the time is up.
 * Returns whether the "Still there?" notice is showing, and `stay()`, which counts as use.
 */
export function useIdleGuard({ enabled, minutes, onExpire }) {
  const [warning, setWarning] = useState(false);
  const warned = useRef(false);
  const dirty = useRef(false);
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;
  const limit = minutes * 60_000;
  // One minute before the end, or at half the time when the limit is under two minutes.
  const lead = minutes >= 2 ? 60_000 : limit / 2;

  const ping = useCallback(() => {
    if (!dirty.current) return;
    dirty.current = false;
    const idle = Math.max(0, Math.round((Date.now() - lastUse()) / 1000));
    axios.post('/api/auth/active', { idle_seconds: idle }, { headers: { 'X-Background': '1' } }).catch((err) => {
      if (err?.response?.status === 401) expireRef.current('idle');
      else dirty.current = true; // not delivered: tried again at the next beat
    });
  }, []);

  const stay = useCallback(() => {
    markUse(Date.now(), true);
    dirty.current = true;
    warned.current = false;
    setWarning(false);
    ping();
  }, [ping]);

  useEffect(() => {
    if (!enabled || !limit) { warned.current = false; setWarning(false); return undefined; }
    markUse(Date.now(), true); // opening Life Is, or signing in, is use
    dirty.current = true;
    let handled = 0;
    const use = () => {
      const now = Date.now();
      if (now - handled < 200) return;
      handled = now;
      markUse(now);
      dirty.current = true;
      // Any use at all dismisses the notice, and the server hears of it at once, not at the next beat.
      if (warned.current) { warned.current = false; setWarning(false); ping(); }
    };
    const check = () => {
      const now = Date.now();
      let last = lastUse();
      if (last > now) { markUse(now, true); last = now; } // the clock was set back: counted from now
      const idle = now - last;
      if (idle >= limit) { expireRef.current('idle'); return; }
      if (idle >= limit - lead) {
        if (!warned.current) { warned.current = true; setWarning(true); dirty.current = true; ping(); } // the server is told the true time first
      } else if (warned.current) { warned.current = false; setWarning(false); } // used in another tab
    };
    for (const name of EVENTS) window.addEventListener(name, use, { capture: true, passive: true });
    const seen = () => { if (document.visibilityState !== 'hidden') check(); };
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    window.addEventListener('online', check);
    const looking = setInterval(check, 1000);
    const beat = setInterval(ping, Math.min(60_000, Math.max(5_000, limit / 4)));
    return () => {
      for (const name of EVENTS) window.removeEventListener(name, use, { capture: true });
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
      window.removeEventListener('online', check);
      clearInterval(looking); clearInterval(beat);
    };
  }, [enabled, limit, lead, ping]);

  return { warning: warning && enabled && limit > 0, lead, stay };
}

/** "Still there?": over the page a minute before Life Is signs out. The button has focus and counts as use. */
export function IdleNotice({ lead, onStay }) {
  const button = useRef(null);
  useEffect(() => { button.current?.focus(); }, []);
  // A cooking timer runs on the server and keeps counting after sign-out, but only rings on the page while signed in:
  // say so, and whether a browser notice or ntfy will tell them. Asked quietly (not use). Nothing is said when none runs.
  const [timer, setTimer] = useState(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const quiet = { headers: { 'X-Background': '1' } };
        if (!(await axios.get('/api/cooking/timers', quiet)).data.length) return;
        const ways = (await axios.get('/api/reminders', quiet)).data.settings;
        if (live) setTimer({ told: Boolean(ways.push || ways.ntfy) });
      } catch { /* nothing to add */ }
    })();
    return () => { live = false; };
  }, []);
  const when = lead >= 60_000 ? '1 minute' : `${Math.max(1, Math.round(lead / 1000))} seconds`;
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4" data-idle-notice>
      <div role="alertdialog" aria-modal="true" aria-labelledby="idle-title" aria-describedby="idle-more"
        className="w-full max-w-sm space-y-3 rounded-2xl bg-card p-5 text-gray-900 shadow-xl ring-1 ring-life-200 dark:bg-life-900 dark:text-life-50 dark:ring-life-600">
        <h2 id="idle-title" className="text-lg font-semibold text-life-800 dark:text-life-50">Still there? Life Is signs out in {when}.</h2>
        <p id="idle-more" className="text-sm text-gray-700 dark:text-life-100">Anything you haven’t saved will be lost.</p>
        {timer && (
          <p className="text-sm text-gray-700 dark:text-life-100" data-idle-timer>
            A cooking timer is running. It keeps counting while you are signed out. {timer.told ? 'You will still get its notice.' : 'Nothing will tell you when it ends.'}
          </p>
        )}
        <button ref={button} type="button" onClick={onStay} className={`${buttonClass} min-h-[44px] w-full`}>Stay signed in</button>
      </div>
    </div>
  );
}

/**
 * What is on the screen after Hide now: nothing but the page's background and one button. No name, no logo, no words.
 * `device` is the phone app keeping its own data (no sign-in): the button only uncovers. `retry` signs out on the
 * server again when that did not go through; it answers true when it did.
 */
export function CoverScreen({ device, onOpen }) {
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true); setSaid('');
    const ok = await onOpen();
    if (!ok) setSaid('Couldn’t reach Life Is. Try again.');
    setBusy(false);
  };
  return (
    <main className="flex min-h-screen items-center justify-center bg-paper px-4 dark:bg-night" data-cover>
      <div className="text-center">
        <button type="button" disabled={busy} onClick={open} className={`${buttonClass} min-h-[44px] min-w-[44px]`} autoFocus>{device ? 'Show Life Is' : 'Sign in'}</button>
        {said && <p role="alert" className="mt-3 text-sm text-gray-700 dark:text-life-100">{said}</p>}
      </div>
    </main>
  );
}

/**
 * Esc pressed three times within 1.5 seconds hides Life Is, when the Hide button is turned on. It listens without
 * stopping anything: a dialog, the list picker or search still sees every Esc and closes on the first one, as before.
 * Holding the key down (a repeat) counts once.
 */
export function usePanicKey(enabled, onHide) {
  const presses = useRef([]);
  useEffect(() => {
    if (!enabled) { presses.current = []; return undefined; }
    const onKey = (event) => {
      if (event.key !== 'Escape' || event.repeat || event.isComposing) return;
      const now = Date.now();
      presses.current = [...presses.current.filter((t) => now - t < 1500), now];
      if (presses.current.length >= 3) { presses.current = []; onHide(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [enabled, onHide]);
}
