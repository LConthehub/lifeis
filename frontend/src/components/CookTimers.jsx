import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { onDevice } from '../where';
import { errorMessage } from './ui';
import { heldUntil, holdUseUntil } from '../screenGuard';
import { t } from '../lang.js';
import { withoutNumber } from '../cookShape';
import { rich } from './Rich';

/**
 * Timers in the cooking view. They run on the server (so one still goes off, and reaches the phone and the Watch,
 * when this page is closed or the phone is locked) and are counted down here for the eyes. On the phone app that keeps
 * everything on the phone there is no server: the timers are kept here and the phone's own notification is
 * scheduled for the end, through phoneReminders.js.
 *
 * One bar serves every dish that is open. Each timer remembers its dish (`recipeId`) and the words of its step (`label`), so a tap
 * on an ended one can go back to that dish and step. After the idle sign-out the timers that were running stay on the screen and
 * are counted down here only (`signedOut`): nothing is asked of the server, and no new one can be started.
 */

const pad = (n) => String(n).padStart(2, '0');
export const clockOf = (seconds) => {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
};
/** 12 -> "12 min", 90 -> "1 hr 30 min". */
export const minutesWords = (m) => (m < 60 ? t('{n} min', { n: m }) : m % 60 ? t('{h} hr {n} min', { h: Math.floor(m / 60), n: m % 60 }) : t('{h} hr', { h: Math.floor(m / 60) }));
export const shortName = (words) => {
  const one = String(words || '').replace(/\s+/g, ' ').trim().replace(/[.!:;,\s]+$/, '');
  if (!one) return 'Timer';
  if (one.length <= 40) return one;
  const cut = one.slice(0, 40);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 20))}…`;
};

/** A short beep, three times, made with Web Audio (no sound files). Quiet where the browser will not allow it. */
function beep(ctx) {
  try {
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    for (let i = 0; i < 3; i += 1) {
      const start = ctx.currentTime + i * 0.35;
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      tone.type = 'sine';
      tone.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.4, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);
      tone.connect(gain).connect(ctx.destination);
      tone.start(start);
      tone.stop(start + 0.28);
    }
  } catch { /* no sound: the notice on the screen is still there */ }
}

let localCount = 0;
/** The timers of a phone that keeps its own data: there is no server to ask, so they are kept here while cooking mode is closed. */
let localTimers = [];

/**
 * What the cooking view needs to run timers. `initial` ({ timers, done }) is what a screen that stays up after the idle sign-out
 * carries over from the one before it.
 */
export function useCookTimers({ signedOut = false, initial = null } = {}) {
  const [timers, setTimers] = useState(() => initial?.timers ?? (onDevice() ? localTimers.filter((tm) => tm.endsAt > Date.now()) : []));   // { id, label, recipeId, endsAt (ms, on this page's clock) }
  const [done, setDone] = useState(() => initial?.done ?? []);         // { id, label, recipeId }: ended, with the notice still showing
  const [, tick] = useState(0);
  const [ways, setWays] = useState(null);            // { push, ntfy } when asked of the server; null while unknown
  const local = onDevice();
  const offServer = local || signedOut;              // nothing is asked of a server
  const audio = useRef(null);

  /** Made on a tap, because browsers only allow sound after one. */
  const unlock = () => {
    try {
      if (!audio.current) audio.current = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.current.state === 'suspended') audio.current.resume().catch(() => {});
    } catch { /* no sound on this browser */ }
  };

  const fromServer = useCallback((t) => ({ id: t.id, label: t.label, recipeId: t.recipe_id ?? null, endsAt: Date.now() + t.seconds_left * 1000 }), []);

  const load = useCallback((background = false) => {
    if (offServer) return;
    // A refresh because the tab was shown again is not the person using Life Is (X-Background): it must not keep them signed in.
    axios.get('/api/cooking/timers', background ? { headers: { 'X-Background': '1' } } : undefined).then(({ data }) => {
      setTimers(data.map(fromServer));
    }).catch(() => {});
  }, [offServer, fromServer]);

  useEffect(() => {
    load();
    if (!offServer) axios.get('/api/reminders').then(({ data }) => setWays({ push: Boolean(data.settings.push), ntfy: Boolean(data.settings.ntfy) })).catch(() => setWays(null));
    const back = () => { if (document.visibilityState === 'visible') load(true); };
    document.addEventListener('visibilitychange', back);
    // After a reload the page has had no tap yet, and browsers keep sound quiet until one: the first tap anywhere in the view allows it.
    document.addEventListener('pointerdown', unlock);
    return () => { document.removeEventListener('visibilitychange', back); document.removeEventListener('pointerdown', unlock); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, offServer]);

  // One beat a second: shows the time left, and notices a timer that has run out.
  const timersRef = useRef(timers);
  useEffect(() => { timersRef.current = timers; if (local) localTimers = timers; }, [timers, local]);

  // While a timer runs here, the idle sign-out waits until the last one ends, so "Timer done" shows to someone still signed
  // in. Its clock starts again from that end. A timer stopped by hand, or leaving this view, ends the wait at that moment.
  // (The phone app keeping its own data has no idle sign-out.)
  useEffect(() => {
    if (offServer) return undefined;
    const now = Date.now();
    if (timers.length) holdUseUntil(Math.max(...timers.map((t) => t.endsAt)));
    else if (heldUntil() > now) holdUseUntil(now);
    return undefined;
  }, [timers, offServer]);
  useEffect(() => () => { if (!offServer && heldUntil() > Date.now()) holdUseUntil(Date.now()); }, [offServer]);
  useEffect(() => {
    const beat = setInterval(() => {
      const now = Date.now();
      const over = timersRef.current.filter((t) => t.endsAt <= now);
      if (over.length) {
        timersRef.current = timersRef.current.filter((t) => t.endsAt > now);
        setTimers(timersRef.current);
        setDone((was) => [...was, ...over.map((t) => ({ id: t.id, label: t.label, recipeId: t.recipeId ?? null }))]);
        beep(audio.current);
        try { navigator.vibrate?.([300, 150, 300, 150, 300]); } catch { /* not everywhere */ }
      }
      tick((n) => n + 1);
    }, 1000);
    return () => clearInterval(beat);
  }, []);

  const noticeOnPhone = async (id, label, endsAt, recipeId) => {
    try {
      const { scheduleTimerNotice } = await import('../device/phoneReminders.js');
      await scheduleTimerNotice(id, label, new Date(endsAt), recipeId);
    } catch { /* the notice on the page still works */ }
  };

  const start = async (label, minutes, recipeId = null) => {
    unlock();
    if (signedOut) return t('Sign in to start a timer.');
    const name = shortName(label);
    if (local) {
      localCount += 1;
      const one = { id: 3000 + (localCount % 20), label: name, recipeId, endsAt: Date.now() + minutes * 60_000 };
      setTimers((before) => [...before.filter((t) => t.id !== one.id), one]);
      noticeOnPhone(one.id, name, one.endsAt, recipeId);
      return null;
    }
    try {
      const { data } = await axios.post('/api/cooking/timers', { label: name, minutes, recipe_id: recipeId ?? null });
      setTimers((before) => [...before, fromServer(data)]);
      return null;
    } catch (err) { return errorMessage(err, t("That timer couldn't be started.")); }
  };

  const stop = async (id) => {
    setTimers((before) => before.filter((t) => t.id !== id));
    if (offServer) { if (local) import('../device/phoneReminders.js').then((m) => m.cancelTimerNotice(id)).catch(() => {}); return; }
    axios.delete(`/api/cooking/timers/${id}`).catch(() => {});
  };

  const more = async (id) => {
    if (offServer) {
      const found = timers.find((t) => t.id === id);
      if (!found) return;
      const endsAt = found.endsAt + 60_000;
      setTimers((before) => before.map((t) => (t.id === id ? { ...t, endsAt } : t)));
      if (local) noticeOnPhone(id, found.label, endsAt, found.recipeId);
      return;
    }
    try {
      const { data } = await axios.post(`/api/cooking/timers/${id}/more`, { minutes: 1 });
      setTimers((before) => before.map((t) => (t.id === id ? fromServer(data) : t)));
    } catch { load(); }
  };

  const dismiss = (id) => setDone((was) => was.filter((d) => d.id !== id));

  return { timers, done, local, signedOut, ways, start, stop, more, dismiss, unlock };
}

const buttonClass = 'min-h-[44px] rounded-full border-2 border-life-500 px-4 text-base font-semibold text-life-700 dark:border-life-300 dark:text-life-100';

/** How a timer is kept, and what tells you it has ended. Under the timers on a tablet; behind More on a phone, where the step needs the room. */
export function TimerNote({ cook }) {
  const { local, signedOut, ways } = cook;
  const noWay = !local && !signedOut && ways && !ways.push && !ways.ntfy;
  return (
    <p className="text-xs text-gray-600 dark:text-life-200">
      {signedOut
        ? t('These timers are counted on this page only.')
        : local
          ? t('The phone shows a notice when a timer ends, even if the app is closed.')
          : t('Timers are kept in memory. If Life Is restarts, running timers are lost.')}
      {noWay && <> {rich(t('To get a notice on your phone and Watch, turn on browser notifications or ntfy in {settings}.'), { settings: <Link to="/settings/reminders#reminders" className="underline">{t('Settings')}</Link> })}</>}
    </p>
  );
}

/**
 * The running timers as one bar at the top of the cooking view, for every dish, each naming its dish; and the notice for one that
 * has ended. `titleOf(recipeId)` gives a dish's name. `onGo(timer)` takes the person to that timer's dish and step.
 */
export function TimerStrip({ cook, titleOf = () => '', onGo = null, shape = 'tablet' }) {
  const { timers, done } = cook;
  const phone = shape !== 'tablet';
  const wide = shape === 'wide';
  const now = Date.now();
  const sorted = [...timers].sort((a, b) => a.endsAt - b.endsAt);
  const many = sorted.length > 1;
  return (
    <>
      {done.length > 0 && (
        <div role="alert" className="fixed inset-x-0 top-0 z-[60] space-y-2 bg-honey-100 p-3 pl-[calc(0.75rem+env(safe-area-inset-left))] pr-[calc(0.75rem+env(safe-area-inset-right))] pt-[calc(0.75rem+env(safe-area-inset-top))] shadow-lg dark:bg-honey-700" data-timer-done>
          {done.map((d) => {
            const dish = titleOf(d.recipeId);
            return (
              <div key={d.id} className="mx-auto flex max-w-2xl items-center gap-3">
                {onGo && d.recipeId && dish
                  ? (
                    <button type="button" onClick={() => { onGo(d); cook.dismiss(d.id); }} aria-label={t('Go to {dish}', { dish })}
                      className="mr-auto min-h-[44px] min-w-0 break-words text-left text-xl font-semibold text-gray-900 underline dark:text-white">
                      {t('Timer done: {dish}: {label}', { dish, label: d.label })}
                    </button>
                  )
                  : <p className="mr-auto min-w-0 break-words text-xl font-semibold text-gray-900 dark:text-white">{dish ? t('Timer done: {dish}: {label}', { dish, label: d.label }) : t('Timer done: {label}', { label: d.label })}</p>}
                <button type="button" onClick={() => cook.dismiss(d.id)} className="min-h-[44px] shrink-0 rounded-full bg-life-700 px-5 text-base font-semibold text-white">{t('OK')}</button>
              </div>
            );
          })}
        </div>
      )}
      {timers.length > 0 && (
        <section aria-label={t('Timers')} data-timers className={`shrink-0 space-y-2 border-b border-life-200 bg-card px-4 shadow-sm dark:border-life-600 dark:bg-life-800 ${wide ? 'py-1' : `max-h-[34vh] overflow-y-auto ${phone ? 'py-1.5' : 'py-2'}`}`}>
          <ul className={wide ? 'flex gap-6 overflow-x-auto' : 'space-y-2'}>
            {sorted.map((tm, i) => {
              const dish = titleOf(tm.recipeId);
              return (
                <li key={tm.id} data-timer className={`flex items-center gap-2 ${wide ? 'min-w-[24rem] flex-1' : phone ? 'flex-wrap min-[360px]:flex-nowrap' : 'flex-wrap'}`}>
                  <span className={`min-w-0 text-base text-gray-900 dark:text-life-50 ${wide ? 'flex-1 truncate' : phone ? 'w-full truncate min-[360px]:w-auto min-[360px]:flex-1' : 'w-full break-words'}`}>
                    {dish && <span className={`text-sm font-semibold text-life-700 dark:text-life-200 ${shape === 'tall' ? 'block truncate' : 'mr-2'}`} data-timer-dish>{dish}</span>}
                    {shape === 'tall' ? <span className="block truncate text-sm">{withoutNumber(tm.label)}</span> : withoutNumber(tm.label)}
                  </span>
                  <span className="mr-auto font-mono text-2xl font-semibold tabular-nums text-life-700 dark:text-life-100" aria-label={t('{time} left', { time: clockOf(Math.ceil((tm.endsAt - now) / 1000)) })}>{clockOf(Math.ceil((tm.endsAt - now) / 1000))}</span>
                  <button type="button" onClick={() => cook.more(tm.id)} className={buttonClass} aria-label={many ? t('Add 1 minute to {label} (+1 min {n})', { label: tm.label, n: i + 1 }) : t('Add 1 minute to {label}', { label: tm.label })}>{many ? t('+1 min {n}', { n: i + 1 }) : t('+1 min')}</button>
                  <button type="button" onClick={() => cook.stop(tm.id)} className={buttonClass} aria-label={many ? t('Stop the timer for {label} (Stop {n})', { label: tm.label, n: i + 1 }) : t('Stop the timer for {label}', { label: tm.label })}>{many ? t('Stop {n}', { n: i + 1 }) : t('Stop')}</button>
                </li>
              );
            })}
          </ul>
          {!phone && <TimerNote cook={cook} />}
        </section>
      )}
    </>
  );
}

/**
 * Under a step: the one-tap button when the step names a time, and a small Timer button to type minutes. `recipeId` is the dish.
 * The one-tap button is put away while a timer for this step is running.
 * `bare` drops the left space that lines it up under a step in the list. `around(timer, start)` lets a phone put the two buttons in its
 * own rows (`slim` is their look); the minutes are then typed on a row above them. `signedOut` shows nothing (a new timer needs a sign-in).
 */
export function StepTimer({ step, name, cook, recipeId = null, bare = false, around = null, slim = '' }) {
  const [typing, setTyping] = useState(false);
  const [minutes, setMinutes] = useState('');
  const [problem, setProblem] = useState('');
  const go = async (m) => {
    setProblem('');
    const said = await cook.start(name, m, recipeId);
    if (said) setProblem(said); else { setTyping(false); setMinutes(''); }
  };
  const typed = Number(minutes);
  const running = cook.timers.some((tm) => tm.recipeId === recipeId && tm.label === shortName(name));
  const offered = running ? null : step.timer_minutes;
  const ok = Number.isFinite(typed) && typed >= 1 && typed <= 1440;
  const form = typing && (
    <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (ok) go(Math.round(typed)); }}>
      <input type="number" inputMode="numeric" min="1" max="1440" value={minutes} onChange={(e) => setMinutes(e.target.value)} autoFocus
        aria-label={t('Minutes')} placeholder={t('Minutes')} className="min-h-[44px] w-28 rounded-xl border-2 border-life-300 bg-card px-3 text-base text-gray-900 dark:border-life-500 dark:bg-life-900 dark:text-life-50" />
      <button type="submit" disabled={!ok} className="min-h-[44px] rounded-full bg-life-700 px-5 text-base font-semibold text-white disabled:opacity-50">{t('Start')}</button>
      <button type="button" onClick={() => setTyping(false)} className={buttonClass}>{t('Cancel')}</button>
    </form>
  );
  const said = problem && <span role="alert" className="text-sm text-red-700 dark:text-red-300">{problem}</span>;
  if (around) {
    if (cook.signedOut) return around(null, null);
    return (
      <>
        {(form || said) && <div className="mb-2 flex flex-wrap items-center gap-2">{form}{said}</div>}
        {around(
          typing ? null : <button type="button" onClick={() => setTyping(true)} className={slim} aria-label={t('Set a timer for step: {name}', { name })}>{t('Timer')}</button>,
          offered ? <button type="button" onClick={() => go(offered)} className={`${slim} bg-life-50 dark:bg-life-700`}>{t('Start {time} timer', { time: minutesWords(offered) })}</button> : null,
        )}
      </>
    );
  }
  if (cook.signedOut) return null;
  return (
    <div className={`flex flex-wrap items-center gap-2 ${bare ? '' : 'pb-2 pl-16 pr-3'}`}>
      {!typing && <button type="button" onClick={() => setTyping(true)} className={`${buttonClass} ${bare ? 'min-h-[48px] flex-1' : ''}`} aria-label={t('Set a timer for step: {name}', { name })}>{t('Timer')}</button>}
      {offered ? <button type="button" onClick={() => go(offered)} className={`${buttonClass} bg-life-50 dark:bg-life-700 ${bare ? 'min-h-[48px] flex-[2]' : ''}`}>{t('Start {time} timer', { time: minutesWords(offered) })}</button> : null}
      {form}
      {said}
    </div>
  );
}
