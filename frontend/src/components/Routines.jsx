import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { lastDoneText, todayHere } from '../ago';
import { buttonClass, cardClass, quietButtonClass, errorMessage, useDialogFocus } from './ui';
import { dateLocale, t } from '../lang.js';
import { saidWho } from '../saidThings.js';

/**
 * Routines as they are used: a checklist to tick (on the front page and the chore chart), and "Step by step",
 * one big step at a time with an optional wait timer. What each time holds, and which steps fall today, is worked
 * out on the server (core/src/routines.ts). Ticking is free for good, even after the trial of the paid parts.
 */

/** "2 of 5 done". */
export const doneText = (time) => t('{done} of {total} done', { done: time.done, total: time.total });
/** "5 of the last 7 days". */
export const lastText = (time) => t('{n} of the last 7 days', { n: time.last7 });
/** A wait in words: "1 min", "30 sec". */
export const waitText = (s) => (s % 60 === 0 ? t('{n} min', { n: s / 60 }) : s < 60 ? t('{n} sec', { n: s }) : t('{m} min {s} sec', { m: Math.floor(s / 60), s: s % 60 }));
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** "Done at 7:10 AM by Sam" for a ticked step: who and when, so nobody does it twice. Not shown for a person's own routine. */
export function doneLine(step, time) {
  if (!step.ticked || !step.by || time.who_kind === 'me') return null;
  const when = step.at ? new Date(step.at).toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' }) : null;
  return when ? t('Done at {when} by {who}', { when, who: step.by }) : t('Done by {who}', { who: step.by });
}

// Not the full-width input of other forms: these sit side by side.
const numberBox = 'rounded-xl border border-life-200 bg-card px-3 py-2 text-sm text-gray-800 focus:border-life-500 focus:outline-none focus:ring-2 focus:ring-life-200 dark:border-life-700 dark:bg-life-800 dark:text-life-50';

/** The numbers boxes of a workout step as text: what is typed, from the numbers it starts as. */
const NUMBER_KEYS = ['sets', 'reps', 'weight', 'minutes', 'distance'];
export const typed = (n) => ({
  sets: n.sets ?? '', reps: n.reps ?? '', weight: n.weight ?? '', weight_unit: n.weight_unit ?? 'lb',
  minutes: n.minutes ?? '', distance: n.distance ?? '', distance_unit: n.distance_unit ?? 'mi',
});
/** What is sent: numbers, or null for a box left blank. */
export const sentNumbers = (v) => ({
  ...Object.fromEntries(NUMBER_KEYS.map((k) => [k, v[k] === '' ? null : Number(v[k])])),
  weight_unit: v.weight === '' ? null : v.weight_unit, distance_unit: v.distance === '' ? null : v.distance_unit,
});

/** Ticks one step, or takes the tick back. Gives the time as it now is. A workout step sends the numbers that were typed. */
const tickStep = (step, done, nums) => axios.put(`/api/routine-day/steps/${step.id}`, nums ? { done, nums: sentNumbers(nums) } : { done }).then(({ data }) => data);
const finishTime = (time, done) => axios.put(`/api/routine-day/times/${time.id}`, { done }).then(({ data }) => data);

/** Marks the thing a step names as running low (on the grocery list), and says so. */
function RunningLow({ step }) {
  const [said, setSaid] = useState('');
  if (!step.item_id) return null;
  const mark = async () => {
    try {
      const { data } = await axios.post(`/api/routine-day/steps/${step.id}/low`);
      setSaid(data.added ? t('{name} is on the grocery list', { name: data.name }) : t('{name} is already on the list', { name: data.name }));
    } catch (err) { setSaid(errorMessage(err, t("Couldn't do that"))); }
  };
  return (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={mark} className="min-h-[44px] rounded-lg px-2 text-sm text-life-700 underline dark:text-life-100" data-low={step.item}>{t('{item} running low', { item: step.item })}</button>
      {said && <span role="status" className="text-xs text-gray-600 dark:text-life-200">{said}</span>}
    </span>
  );
}

/** "Last time: 3 x 10 at 25 lb, Mon", for a workout step that was done before. */
export function LastTime({ step, big }) {
  if (!step.last) return null;
  return <span data-last-time className={`block ${big ? 'text-base text-gray-700 dark:text-life-100' : 'text-xs text-gray-600 dark:text-life-200'}`}>{t('Last time: {text}', { text: step.last.text })}</span>;
}

/**
 * The boxes for what is done today on a workout step: only the ones the step carries (sets, reps, weight, minutes,
 * distance), starting as last time was. They can be changed with a tap before the step is checked off.
 */
export function StepNumbers({ step, value, onChange, big }) {
  const has = (k) => step.nums[k] !== null || step.prefill[k] !== null;
  const set = (patch) => onChange({ ...value, ...patch });
  const box = `${numberBox} ${big ? 'min-h-[52px] text-lg' : 'min-h-[44px]'} mt-0.5 block`;
  const label = 'block text-xs text-gray-600 dark:text-life-200';
  const field = (key, name, stepBy = 'any') => has(key) && (
    <label className={label} key={key}>{name}
      <input type="number" inputMode="decimal" min="0" step={stepBy} value={value[key]} onChange={(e) => set({ [key]: e.target.value })} aria-label={t('{name} for {words}', { name, words: step.words })} className={`${box} w-20 max-w-full`} />
    </label>
  );
  const unit = (key, choices, name) => (
    <label className={label}>{t('Unit')}
      <select value={value[key]} onChange={(e) => set({ [key]: e.target.value })} aria-label={t('{name} unit for {words}', { name, words: step.words })} className={box}>
        {choices.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
    </label>
  );
  return (
    <div className="flex flex-wrap items-end gap-2" data-numbers>
      {field('sets', t('Sets'), '1')}{field('reps', t('Reps'), '1')}
      {field('weight', t('Weight'))}{has('weight') && unit('weight_unit', ['lb', 'kg'], t('Weight'))}
      {field('minutes', t('Minutes'))}
      {field('distance', t('Distance'))}{has('distance') && unit('distance_unit', ['mi', 'km'], t('Distance'))}
    </div>
  );
}

/** One time of a routine, with the steps that fall today as boxes to tick. */
export function TimeChecklist({ time, onChange, onGo, onClose, className = '' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [nums, setNums] = useState({});
  const run = async (work) => {
    setBusy(true); setError('');
    try { onChange(await work()); } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); } finally { setBusy(false); }
  };
  const valueOf = (s) => nums[s.id] ?? typed(s.prefill);
  return (
    <section className={`${cardClass} ${className}`} data-routine-time={time.title} aria-label={time.title}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h2 className="mr-auto min-w-0 break-words font-semibold text-life-800 dark:text-life-50">{time.title}</h2>
        {time.at_words && <span className="text-xs text-gray-500 dark:text-life-300">{time.at_words}</span>}
      </div>
      <p className="text-sm text-gray-700 dark:text-life-100">
        <span data-done>{doneText(time)}</span>
        <span className="text-xs text-gray-500 dark:text-life-300"> · {lastText(time)}{time.night ? ` · ${t('night {n} of {total}', { n: time.night, total: time.cycle_length })}` : ''}{time.who_kind === 'member' || time.who_kind === 'person' ? ` · ${t('for {what}', { what: saidWho(time.who) })}` : ''}</span>
      </p>
      <p className="text-xs text-gray-500 dark:text-life-300" data-last-done>{lastDoneText(time.last_done, todayHere())}</p>
      <ul className="mt-1">
        {time.steps.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-2">
            <button type="button" role="checkbox" aria-checked={s.ticked} disabled={busy} onClick={() => run(() => tickStep(s, !s.ticked, !s.ticked && s.tracks ? valueOf(s) : null))}
              className="flex min-h-[44px] min-w-0 flex-1 basis-40 items-center gap-3 rounded-xl py-1 text-left hover:bg-life-50 dark:hover:bg-life-700">
              <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 text-sm font-bold ${s.ticked ? 'border-life-600 bg-life-600 text-white' : 'border-life-400 text-transparent dark:border-life-300'}`}><Icon of="done" size={16} /></span>
              <span className="min-w-0 flex-1">
                <span className={`block break-words text-sm text-gray-800 dark:text-life-50 ${s.ticked ? 'text-gray-500 line-through dark:text-life-300' : ''}`}>{s.words}</span>
                {doneLine(s, time) && <span data-done-by className="block text-xs text-gray-600 dark:text-life-200">{doneLine(s, time)}</span>}
                {s.tracks && s.ticked && s.kept_words && <span data-kept className="block text-xs text-gray-600 dark:text-life-200">{t('Done: {words}', { words: s.kept_words })}</span>}
                {s.tracks && !s.ticked && <LastTime step={s} />}
              </span>
              {s.wait_seconds && <span className="shrink-0 text-xs text-gray-500 dark:text-life-300">{t('wait {time}', { time: waitText(s.wait_seconds) })}</span>}
              {s.medicine_id && <span data-taken className={`shrink-0 text-sm ${s.ticked ? 'font-semibold text-life-700 dark:text-life-100' : 'text-life-600 dark:text-life-200'}`}>{s.ticked ? t('Taken') : t('Taken?')}</span>}
            </button>
            {s.tracks && !s.ticked && <div className="order-last basis-full pb-2 pl-10"><StepNumbers step={s} value={valueOf(s)} onChange={(v) => setNums((n) => ({ ...n, [s.id]: v }))} /></div>}
            <RunningLow step={s} />
          </li>
        ))}
      </ul>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={onGo} className={`${buttonClass} min-h-[44px]`}>{t('Step by step')}</button>
        {time.finished
          ? <button type="button" disabled={busy} onClick={() => run(() => finishTime(time, false))} className={`${quietButtonClass} min-h-[44px]`}>{t('Start over')}</button>
          : <button type="button" disabled={busy} onClick={() => run(() => finishTime(time, true))} className={`${quietButtonClass} min-h-[44px]`}>{t('All done')}</button>}
        {onClose && <button type="button" onClick={onClose} aria-label={t('Close {title} for today', { title: time.title })} className="ml-auto inline-flex min-h-[44px] items-center text-sm text-life-600 underline dark:text-life-200">{t('Close for today')}</button>}
      </div>
    </section>
  );
}

/**
 * One big step at a time. "Done" ticks the step and moves on; "Back" and "Skip" move without ticking. A step with
 * a wait has a timer that is only for looking at: it does not stop anything.
 */
export function GoThrough({ time: start, onChange, onClose }) {
  const box = useRef(null);
  useDialogFocus(box);
  const [time, setTime] = useState(start);
  const first = Math.max(0, start.steps.findIndex((s) => !s.ticked));
  const [at, setAt] = useState(start.steps.every((s) => s.ticked) ? start.steps.length : first);
  const [left, setLeft] = useState(null);       // seconds of a wait still to run, or null when none is running
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [nums, setNums] = useState({});
  const step = time.steps[at];
  const valueOf = (s) => nums[s.id] ?? typed(s.prefill);
  const over = at >= time.steps.length;

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(time); };
    document.addEventListener('keydown', onKey);
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = was; };
  }, [onClose, time]);

  // A new step starts with no timer running.
  useEffect(() => { setLeft(null); }, [at]);
  const ticking = useRef(null);
  useEffect(() => {
    if (left === null || left <= 0) return undefined;
    ticking.current = setTimeout(() => setLeft((n) => (n === null ? null : n - 1)), 1000);
    return () => clearTimeout(ticking.current);
  }, [left]);

  const done = async (tick) => {
    setBusy(true); setError('');
    try {
      let now = time;
      if (tick && step && !step.ticked) now = await tickStep(step, true, step.tracks ? valueOf(step) : null);
      setTime(now); onChange(now);
      setAt((n) => n + 1);
    } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); } finally { setBusy(false); }
  };
  const untick = async () => {
    setBusy(true); setError('');
    try { const now = await tickStep(step, false); setTime(now); onChange(now); } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); } finally { setBusy(false); }
  };
  const big = 'min-h-[56px] rounded-full px-6 text-lg font-semibold';

  // Drawn on the page itself (like Modal), so the frosted panel the page sits in does not hold it under the header.
  return createPortal(
    <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('Going through {title}', { title: time.title })} data-go-through
      className="safe-top safe-sides safe-bottom fixed inset-0 z-50 focus:outline-none overflow-y-auto overflow-x-hidden bg-card text-gray-900 dark:bg-life-800 dark:text-life-50">
      <div className="mx-auto flex min-h-full max-w-xl flex-col gap-5 px-4 pb-8 pt-4">
        <div className="flex items-start gap-3">
          <h1 className="mr-auto min-w-0 break-words text-xl font-semibold text-life-800 dark:text-life-50">{time.title}</h1>
          <button type="button" onClick={() => onClose(time)} className="min-h-[48px] shrink-0 rounded-full border-2 border-life-500 px-5 text-base font-semibold text-life-700 dark:text-life-100">{t('Close')}</button>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-life-100 dark:bg-life-700" aria-hidden="true">
          <div className="h-full bg-life-600" style={{ width: `${Math.round((Math.min(at, time.steps.length) / Math.max(1, time.steps.length)) * 100)}%` }} />
        </div>
        {!over && step && (
          <>
            <p className="text-sm text-gray-600 dark:text-life-200" data-step-count>{t('Step {n} of {total}', { n: at + 1, total: time.steps.length })}{time.night ? ` · ${t('night {n} of {total}', { n: time.night, total: time.cycle_length })}` : ''}</p>
            <div className="flex flex-1 flex-col justify-center gap-4" data-step>
              <p className={`break-words text-3xl font-semibold leading-snug ${step.ticked ? 'text-gray-500 line-through dark:text-life-300' : 'text-gray-900 dark:text-life-50'}`}>{step.words}</p>
              {doneLine(step, time) && <p className="text-base text-gray-700 dark:text-life-100" data-done-by>{doneLine(step, time)}</p>}
              {step.tracks && step.ticked && step.kept_words && <p className="text-base text-gray-700 dark:text-life-100" data-kept>{t('Done: {words}', { words: step.kept_words })}</p>}
              {step.tracks && !step.ticked && (
                <div className="space-y-2">
                  <LastTime step={step} big />
                  <StepNumbers step={step} value={valueOf(step)} onChange={(v) => setNums((n) => ({ ...n, [step.id]: v }))} big />
                </div>
              )}
              {step.wait_seconds && (
                <div className="space-y-2 rounded-2xl bg-life-50/70 p-3 dark:bg-life-700/60" data-wait>
                  <p className="text-base text-gray-800 dark:text-life-50">{t('Wait {time} after this step.', { time: waitText(step.wait_seconds) })}</p>
                  {left === null
                    ? <button type="button" onClick={() => setLeft(step.wait_seconds)} className="min-h-[56px] rounded-full border-2 border-life-500 px-6 text-lg font-semibold text-life-700 dark:text-life-100">{t('Start the timer')}</button>
                    : <p className="flex flex-wrap items-center gap-3 text-2xl font-semibold text-life-800 dark:text-life-50" role="timer" aria-live="off" data-timer>
                      {left > 0 ? clock(left) : <span>{t('Time is up')}</span>}
                      <button type="button" onClick={() => setLeft(null)} className="min-h-[44px] rounded-lg px-3 text-base font-normal text-life-700 underline dark:text-life-100">{left > 0 ? t('Skip the wait') : t('Clear')}</button>
                    </p>}
                </div>
              )}
              <RunningLow step={step} />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex flex-wrap gap-3">
              <button type="button" disabled={at === 0 || busy} onClick={() => setAt((n) => Math.max(0, n - 1))} className={`${big} border-2 border-life-300 text-life-700 disabled:opacity-40 dark:text-life-100`}>{t('Back')}</button>
              {step.ticked
                ? <button type="button" disabled={busy} onClick={untick} className={`${big} border-2 border-life-300 text-life-700 dark:text-life-100`}>{t('Not done')}</button>
                : <button type="button" disabled={busy} onClick={() => done(false)} className={`${big} border-2 border-life-300 text-life-700 dark:text-life-100`}>{t('Skip')}</button>}
              <button type="button" disabled={busy} onClick={() => done(true)} className={`${big} flex-1 bg-gradient-to-br from-life-500 to-life-700 text-white shadow-md`}>{step.ticked ? t('Next') : step.medicine_id ? t('Taken') : t('Done')}</button>
            </div>
          </>
        )}
        {over && (
          <div className="flex flex-1 flex-col justify-center gap-4" data-finished-screen>
            <p className="text-3xl font-semibold text-life-800 dark:text-life-50">{time.finished ? t('All done') : doneText(time)}</p>
            <p className="text-base text-gray-700 dark:text-life-100">{lastText(time)}</p>
            {!time.finished && <p className="text-sm text-gray-600 dark:text-life-200">{t('Some steps were skipped. You can go back to them, or close and check them off later.')}</p>}
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => setAt(Math.max(0, time.steps.findIndex((s) => !s.ticked)))} disabled={time.finished} className={`${big} border-2 border-life-300 text-life-700 disabled:opacity-40 dark:text-life-100`}>{t('Go back to the skipped')}</button>
              <button type="button" onClick={() => onClose(time)} className={`${big} flex-1 bg-gradient-to-br from-life-500 to-life-700 text-white shadow-md`}>{t('Close')}</button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * A list of times to tick, with "Step by step" for each. `times` is what /api/routine-day (or a chart's) gave.
 * `rows`: each time is one line until it is tapped (the front page, where four full checklists filled two screens).
 */
/** One routine as a line: its name and how far along it is. A tap opens the steps; Step by step starts it; All done ticks every step. */
function TimeRow({ time, onOpen, onGo, onChange, className = '' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const allDone = async () => {
    setBusy(true); setError('');
    try { onChange(await finishTime(time, true)); } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); } finally { setBusy(false); }
  };
  return (
    <section className={`${cardClass} ${className} flex flex-wrap items-center gap-x-2`} data-routine-row={time.title} aria-label={time.title}>
      <button type="button" aria-expanded="false" onClick={onOpen} className="flex min-h-11 min-w-0 flex-1 basis-28 flex-wrap items-baseline gap-x-2 text-left">
        <h2 className="min-w-0 break-words font-semibold text-life-800 dark:text-life-50">{time.title}</h2>
        <span className="text-sm text-gray-600 dark:text-life-200">{doneText(time)} <span aria-hidden="true">▾</span></span>
      </button>
      <button type="button" onClick={onGo} className={`${quietButtonClass} min-h-[44px] flex-none`}>{t('Step by step')}</button>
      <button type="button" disabled={busy} onClick={allDone} aria-label={t('All done: {title}', { title: time.title })} className={`${quietButtonClass} min-h-[44px] flex-none`}>{t('All done')}</button>
      {error && <p role="alert" className="basis-full text-sm text-red-700 dark:text-red-300">{error}</p>}
    </section>
  );
}

export function Checklists({ times, setTimes, onClose, hidden, className, rows = false }) {
  const [going, setGoing] = useState(null);
  const [opened, setOpened] = useState(() => new Set());
  const change = (next) => setTimes((before) => before.map((t) => (t.id === next.id ? next : t)));
  const open = times.find((t) => t.id === going);
  return (
    <>
      {times.filter((t) => !hidden?.has(t.id)).map((t) => rows && !opened.has(t.id)
        ? <TimeRow key={t.id} time={t} className={className} onOpen={() => setOpened((s) => new Set([...s, t.id]))} onGo={() => setGoing(t.id)} onChange={change} />
        : <TimeChecklist key={t.id} time={t} className={className} onChange={change} onGo={() => setGoing(t.id)} onClose={onClose && (() => onClose(t))} />)}
      {open && <GoThrough key={open.id} time={open} onChange={change} onClose={(last) => { change(last); setGoing(null); }} />}
    </>
  );
}

/**
 * The front page's card: today's routines for this person and for everyone. A time that is all done, or closed for
 * today, is not shown. One finished on this visit folds to a single line, with Show it, until the page is left.
 */
export function RoutinesCard({ className = '' }) {
  const [times, setTimes] = useState(null);
  const [gone, setGone] = useState(() => new Set());
  const [finishedHere, setFinishedHere] = useState(() => new Set());
  const [allDone, setAllDone] = useState(false); // every time today was already done when the page opened
  const load = useCallback(() => {
    axios.get('/api/routine-day').then(({ data }) => { setAllDone(data.length > 0 && data.every((t) => t.finished || t.closed)); setTimes(data.filter((t) => !t.finished && !t.closed)); }).catch(() => setTimes([]));
  }, []);
  useEffect(() => { load(); }, [load]);
  const track = (next) => setTimes((before) => {
    const list = typeof next === 'function' ? next(before) : next;
    // Only a time that just changed folds or unfolds, so one shown again stays shown while others are ticked.
    const changed = list.filter((t) => !before.includes(t));
    setFinishedHere((s) => { const n = new Set(s); changed.forEach((t) => (t.finished ? n.add(t.id) : n.delete(t.id))); return n; });
    return list;
  });
  if (times === null) return null;
  // Close for today is kept for the person, so it stays closed on their other devices too.
  const close = (t) => { setGone((g) => new Set([...g, t.id])); axios.post(`/api/routine-day/times/${t.id}/close`, { day: t.day }).catch(() => setGone((g) => { const n = new Set(g); n.delete(t.id); return n; })); };
  const open = times.filter((t) => !gone.has(t.id) && !finishedHere.has(t.id));
  const folded = times.filter((t) => !gone.has(t.id) && finishedHere.has(t.id));
  if (allDone || (times.length > 0 && open.length === 0 && folded.length === 0)) return null;
  if (times.length === 0) {
    return (
      <section className={`${cardClass} ${className}`} data-section="routines">
        <div className="flex items-baseline gap-2"><h2 className="flex-1 font-semibold text-life-800 dark:text-life-50">{t('Routines')}</h2><Link to="/routines" className="inline-flex min-h-11 items-center text-xs text-life-600 hover:underline dark:text-life-200">{t('Routines')} →</Link></div>
        <p className="text-sm text-gray-500 dark:text-life-300">{t('Nothing to check off today.')}</p>
      </section>
    );
  }
  return (
    <div className="contents" data-section="routines">
      {folded.map((tm) => (
        <section key={tm.id} className={`${cardClass} ${className} flex flex-wrap items-center gap-x-4`} data-routine-done={tm.title}>
          <p role="status" className="mr-auto text-sm text-gray-700 dark:text-life-100">{t('{title}: all done', { title: tm.title })}</p>
          <button type="button" onClick={() => setFinishedHere((s) => { const n = new Set(s); n.delete(tm.id); return n; })} aria-label={t('Show {title} again', { title: tm.title })} className="inline-flex min-h-[44px] items-center text-sm text-life-600 underline dark:text-life-200">{t('Show it')}</button>
        </section>
      ))}
      <Checklists rows className={className} times={times.filter((t) => !gone.has(t.id))} hidden={finishedHere} setTimes={track} onClose={close} />
    </div>
  );
}
