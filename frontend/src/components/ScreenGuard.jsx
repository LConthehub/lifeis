import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { buttonClass } from './ui';
import { linkedServer } from '../where';
import LeaveServer from './LeaveServer';
import { heldUntil, lastUse, markUse } from '../screenGuard';
import { cookingOpen } from '../cookingKeep';
import { plural, t } from '../lang.js';

/**
 * Clearing the screen when nobody is using Life Is.
 *
 * What counts as use: a real (trusted) press, touch, key, wheel or click, and a mouse that has really moved to another
 * place on the screen, in any tab of this browser (a tab says so to the others through this browser's storage, as a time).
 * What does not: `scroll` (a page can scroll itself), anything a script made up, a pointer event that did not change the
 * pointer's place, and requests the page makes by itself. Dragging a scroll bar counts only when it starts, and a screen
 * reader or switch device counts only as far as it makes real key, touch or click events.
 *
 * The time is read from the clock, not only from timers, because a tablet or a laptop that goes to sleep stops its
 * timers: the clock is looked at every second, and at once when the tab is shown, focused or restored, and before any
 * touch or key is counted. A touch that lands after the time is up does not count as use: it signs out.
 *
 * How the server counts (server/src/auth.ts): it signs a session out when its "last seen" is older than the person's
 * time. Requests the person makes move "last seen" up; the page's own background refreshes send X-Background and do
 * not. Someone reading or typing sends nothing, so while they are using the page it says so: at most once every
 * minute (or a quarter of the time, if that is shorter) it posts how many seconds ago they last used it. The server
 * moves "last seen" to that moment, never later than now. A page that is not used says nothing, so the server's own
 * limit still runs, and the page signs itself out at the same time it ends. An older server that has no such address
 * (404) is asked no more for this page load, and its own limit works as it always has.
 */
const EVENTS = ['pointerdown', 'pointermove', 'touchstart', 'touchmove', 'wheel', 'keydown', 'click'];
let pingsOff = false;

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

  /**
   * How long nobody has used Life Is, by the clock. A clock set back counts from now. While a cooking timer runs (see
   * holdUseUntil in screenGuard.js) it is 0; once the last one has ended, it counts from that end.
   */
  const idleFor = useCallback(() => {
    const now = Date.now();
    const used = lastUse();
    if (used > now) { markUse(now, true); return 0; }
    return now - Math.max(used, Math.min(now, heldUntil()));
  }, []);

  const ping = useCallback(() => {
    if (!dirty.current || pingsOff) return;
    dirty.current = false;
    const idle = Math.max(0, Math.round(idleFor() / 1000));
    axios.post('/api/auth/active', { idle_seconds: idle }, { headers: { 'X-Background': '1' } }).catch((err) => {
      const status = err?.response?.status;
      if (status === 401) expireRef.current('idle');
      else if (status === 404 || status === 405) pingsOff = true; // an older Life Is: no more asking
      else dirty.current = true; // not delivered: tried again at the next beat
    });
  }, [idleFor]);

  const stay = useCallback(() => {
    if (limit && idleFor() >= limit) { expireRef.current('idle'); return; } // too late: not counted as use
    markUse(Date.now(), true);
    dirty.current = true;
    warned.current = false;
    setWarning(false);
    ping();
  }, [ping, idleFor, limit]);

  useEffect(() => {
    if (!enabled) { warned.current = false; setWarning(false); return undefined; }
    // Use is followed even with no limit, or before the limit is known. Otherwise, choosing a limit later would count from
    // an old time and sign the person out at once.
    if (!limit) {
      warned.current = false; setWarning(false);
      let place = null;
      const note = (event) => {
        if (event.isTrusted === false) return;
        if (event.type === 'pointermove') {
          if (place && place.x === event.screenX && place.y === event.screenY) return;
          place = { x: event.screenX, y: event.screenY };
        }
        markUse();
      };
      for (const name of EVENTS) window.addEventListener(name, note, { capture: true, passive: true });
      return () => { for (const name of EVENTS) window.removeEventListener(name, note, { capture: true }); };
    }
    // Someone already signed in who comes back to a page whose time is up is signed out, not counted as using it. A real
    // new sign-in has already started the time afresh (App.jsx calls resetUse).
    if (idleFor() >= limit) { queueMicrotask(() => expireRef.current('idle')); return undefined; }
    markUse(Date.now(), true); // opening Life Is is use
    dirty.current = true;
    let handled = 0;
    let at = null;
    const use = (event) => {
      if (event && event.isTrusted === false) return; // something the page did to itself
      if (event?.type === 'pointermove') {
        // Only a pointer that is really somewhere else.
        if (at && at.x === event.screenX && at.y === event.screenY) return;
        at = { x: event.screenX, y: event.screenY };
      }
      const now = Date.now();
      if (now - handled < 200) return;
      handled = now;
      // The time first: a touch that lands after a sleep, before the next look at the clock, does not start it again.
      if (idleFor() >= limit) { expireRef.current('idle'); return; }
      markUse(now);
      dirty.current = true;
      // Any use at all dismisses the notice, and the server hears of it at once, not at the next beat.
      if (warned.current) { warned.current = false; setWarning(false); ping(); }
    };
    let wasHeld = false;
    const check = () => {
      // A cooking timer is running: the server hears at each beat that Life Is is in use, so it does not sign out on its
      // own. The moment the wait ends it is told at once, so its clock and this page's start again together.
      const held = heldUntil() > Date.now();
      if (held || wasHeld) { dirty.current = true; if (wasHeld && !held) ping(); }
      wasHeld = held;
      const idle = idleFor();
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
  }, [enabled, limit, lead, ping, idleFor]);

  return { warning: warning && enabled && limit > 0, lead, stay };
}

/** "Still there?": over the page a minute before Life Is signs out. The button has focus and counts as use. */
export function IdleNotice({ lead, onStay }) {
  const button = useRef(null);
  const box = useRef(null);
  useEffect(() => {
    // Where focus was, so it can go back there when the notice closes (if that is still on the page).
    const was = document.activeElement;
    button.current?.focus();
    // Focus cannot go behind the notice while it is open.
    const keep = (event) => { if (box.current && !box.current.contains(event.target)) button.current?.focus(); };
    document.addEventListener('focusin', keep);
    return () => {
      document.removeEventListener('focusin', keep);
      // Focus goes back to where it was, when the notice closes by any way (the button, or any other use). It waits a moment so
      // the key that closed it is not also pressed on the element that gets focus, and it is never taken from someone or something
      // that has taken it meanwhile (a field they are typing in): it is only put back when nothing has focus.
      setTimeout(() => {
        const now = document.activeElement;
        if ((!now || now === document.body) && was && was !== document.body && was.isConnected && typeof was.focus === 'function') was.focus();
      }, 0);
    };
  }, []);
  // A cooking timer runs on the server and keeps counting after sign-out. Said only when it is true: a timer is running, and
  // a way that reaches the person without this page is certain (an ntfy topic, or a browser that said yes). Asked quietly (not use).
  const [timer, setTimer] = useState(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const quiet = { headers: { 'X-Background': '1' } };
        if (!(await axios.get('/api/cooking/timers', quiet)).data.length) return;
        const { settings, browsers, can } = (await axios.get('/api/reminders', quiet)).data;
        if (live) setTimer({ told: Boolean(settings.ntfy && can.ntfy) || Boolean(settings.push && can.push && browsers.length > 0) });
      } catch { /* nothing to add */ }
    })();
    return () => { live = false; };
  }, []);
  const seconds = Math.max(1, Math.round(lead / 1000));
  const title = lead >= 60_000 ? t('Still there? Life Is signs out in 1 minute.') : plural(seconds, 'Still there? Life Is signs out in {n} second.', 'Still there? Life Is signs out in {n} seconds.');
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4" data-idle-notice>
      <div ref={box} role="alertdialog" aria-modal="true" aria-labelledby="idle-title" aria-describedby="idle-more"
        className="w-full max-w-sm space-y-3 rounded-2xl bg-card p-5 text-gray-900 shadow-xl ring-1 ring-life-200 dark:bg-life-900 dark:text-life-50 dark:ring-life-600">
        <h2 id="idle-title" className="text-lg font-semibold text-life-800 dark:text-life-50">{title}</h2>
        <p id="idle-more" className="text-sm text-gray-700 dark:text-life-100">{t('Anything you haven’t saved will be lost.')}</p>
        {cookingOpen() && <p className="text-sm text-gray-700 dark:text-life-100" data-idle-cooking>{t('Your open dishes stay on the screen. Private notes are hidden.')}</p>}
        {timer && (
          <p className="text-sm text-gray-700 dark:text-life-100" data-idle-timer>
            {timer.told ? t('A cooking timer is running. It keeps counting while you are signed out. You will still get its notice.') : t('A cooking timer is running. It keeps counting while you are signed out.')}
          </p>
        )}
        <button ref={button} type="button" onClick={onStay} className={`${buttonClass} min-h-[44px] w-full`}>{t('Stay signed in')}</button>
      </div>
    </div>
  );
}

/**
 * In the phone app, the way out when the Life Is it was signed in to can't be reached. It forgets the pass to that Life Is
 * before it asks where to go, so nobody gets back in with it.
 */
const UseAnother = () => (linkedServer()
  ? <LeaveServer className="min-h-[44px] px-2 text-sm text-life-700 underline dark:text-life-100" data-use-another>{t('Use a different one')}</LeaveServer>
  : null);

/**
 * Shown while a sign-out has not been confirmed by Life Is (it could not be reached, or answered with an error). It says
 * nothing about being signed out, because that is not known.
 */
export function SignOutPending({ onTry }) {
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await onTry(); } finally { setBusy(false); } };
  return (
    <main className="flex min-h-screen items-center justify-center bg-paper px-4 dark:bg-night" data-signout-pending>
      <div className="max-w-sm space-y-3 text-center">
        <p role="alert" className="text-sm text-gray-800 dark:text-life-50">{t('Life Is couldn’t be reached, so you may still be signed in here. Keep this page closed to others and try again.')}</p>
        <button type="button" disabled={busy} onClick={go} className={`${buttonClass} min-h-[44px] min-w-[44px]`} autoFocus>{t('Try again')}</button>
        <div><UseAnother /></div>
      </div>
    </main>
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
    if (!ok) setSaid(t('Couldn’t reach Life Is. Try again.'));
    setBusy(false);
  };
  return (
    <main className="flex min-h-screen items-center justify-center bg-paper px-4 dark:bg-night" data-cover>
      <div className="text-center">
        <button type="button" disabled={busy} onClick={open} className={`${buttonClass} min-h-[44px] min-w-[44px]`} autoFocus>{device ? t('Show Life Is') : t('Sign in')}</button>
        {said && <p role="alert" className="mt-3 text-sm text-gray-700 dark:text-life-100">{said}</p>}
        {said && !device && <UseAnother />}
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
      presses.current = [...presses.current.filter((stamp) => now - stamp < 1500), now];
      if (presses.current.length >= 3) { presses.current = []; onHide(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [enabled, onHide]);
}
