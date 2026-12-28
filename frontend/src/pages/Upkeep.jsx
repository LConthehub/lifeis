import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Icon from '../components/Icon';
import CopyButton from '../components/Copy';
import axios from 'axios';
import { BulkBar, PickBox, SelectButton, TagChips, TagFilter, TagPicker, saveTags, useSelecting } from '../components/tags';
import { lastDoneText, todayHere } from '../ago';
import FirstStep from '../components/FirstStep';
import Modal, { Field, HowThisWorks, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, toDateInput, minutesText, shortDay, MoreTools } from '../components/ui';
import { searchNow } from '../browserDemo.js';
import { dateLocale, plural, t, said as sayIt } from '../lang.js';
import { saidAmount, saidStarter, saidUnit } from '../saidThings.js';
import { rich } from '../components/Rich';
import AskReminder, { askReminder } from '../components/AskReminder';
import NoteText from '../components/NoteText';

const UNITS = [['day', 'days'], ['week', 'weeks'], ['month', 'months'], ['year', 'years']];
export const KINDS = { job: [t('Jobs'), 'upkeep', t('Done')], bill: [t('Bills'), 'bill', t('Paid')], renewal: [t('Renewals'), 'renewal', t('Renewed')], chore: [t('Chores'), 'chore', t('Done')] };
const KIND_ONE = { job: t('A job around the home'), bill: t('A bill'), renewal: t('A renewal (insurance, registration, a passport)'), chore: t('A chore') };
const doneWord = (job) => (job.landlord ? t('Ask the landlord') : KINDS[job.kind][2]);
/** "Asked 12 days ago": said until the landlord has fixed it. */
export const askedText = (days) => (days === 0 ? t('Asked today') : plural(days, 'Asked {n} day ago', 'Asked {n} days ago'));
/** What all the bills and renewals come to in a month, each spread over its own round. */
const monthly = (jobs) => jobs.filter((j) => (j.kind === 'bill' || j.kind === 'renewal') && j.amount_cents && j.every)
  .reduce((n, j) => n + j.amount_cents / (j.every.n * { day: 1 / 30.44, week: 7 / 30.44, month: 1, year: 12 }[j.every.unit]), 0);
const number = (n) => Number(n).toLocaleString(dateLocale());
const dayText = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const money = (cents) => (cents / 100).toLocaleString(dateLocale(), { style: 'currency', currency: 'USD' });

/** One round in words: "every month", "every 3 months". */
const everyWords = (n, unit) => {
  if (unit === 'day') return n === 1 ? t('every day') : t('every {n} days', { n });
  if (unit === 'week') return n === 1 ? t('every week') : t('every {n} weeks', { n });
  if (unit === 'month') return n === 1 ? t('every month') : t('every {n} months', { n });
  return n === 1 ? t('every year') : t('every {n} years', { n });
};

/** How often, in words: "every 3 months, or every 5,000 miles". */
export function scheduleText(job) {
  const parts = [];
  if (job.every) parts.push(everyWords(job.every.n, job.every.unit));
  if (job.every_reading) parts.push(job.reading_unit ? t('every {n} {unit}', { n: number(job.every_reading), unit: saidUnit(job.reading_unit) }) : t('every {n}', { n: number(job.every_reading) }));
  if (parts.length > 1) return t('{first}, or {second}, whichever comes first', { first: parts[0], second: parts[1] });
  return parts.length ? parts[0] : t('when it needs it');
}

/**
 * When it's due, in words, and how to color it. With `voice` (the Upkeep pages), a late job says the day it was due ("Was due Nov 17"),
 * a late bill or renewal says "Past due since Nov 17", and one late by its reading says which reading it passed ("Past its 5,000 miles").
 * Without it (the other pages that show a badge) the words are as they were.
 */
export function dueText(job, voice = false) {
  const d = job.due;
  const cap = (s) => (voice ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  if (d.needs_date) return { text: cap(t('set the date')), tone: 'bg-honey-100 text-honey-700' };
  const unit = job.reading_unit ? ` ${saidUnit(job.reading_unit)}` : '';
  const hard = job.kind === 'bill' || job.kind === 'renewal';
  const neverDone = voice && !hard && 'last_done' in job && !job.last_done && !job.first_due && d.next_reading == null;
  const lateDays = neverDone ? t('Not done yet') : voice && d.next_day ? (hard ? t('Past due since {day}', { day: shortDay(d.next_day) }) : t('Was due {day}', { day: shortDay(d.next_day) })) : plural(-d.days_left, 'late by {n} day', 'late by {n} days');
  const byDays = d.days_left === null ? null
    : d.days_left < 0 ? lateDays
      : d.days_left === 0 ? t('due today') : d.days_left === 1 ? t('due tomorrow') : d.days_left <= 30 ? plural(d.days_left, 'due in {n} day', 'due in {n} days') : t('due {day}', { day: dayText(d.next_day) });
  const lateReading = voice && d.next_reading != null ? t('Past its {reading}', { reading: `${number(d.next_reading)}${unit}` }) : t('{reading} past', { reading: `${number(-d.reading_left)}${unit}` });
  const byReading = d.reading_left === null ? null
    : d.reading_left < 0 ? lateReading : d.reading_left === 0 ? t('due now') : t('in {reading}', { reading: `${number(d.reading_left)}${unit}` });
  // Whichever is more pressing comes first: the one with less of its gap left.
  const span = job.every ? job.every.n * { day: 1, week: 7, month: 30, year: 365 }[job.every.unit] : 1;
  const readingFirst = d.reading_left !== null && (d.days_left === null || d.reading_left / (job.every_reading || 1) < d.days_left / span);
  const text = (readingFirst ? [byReading, byDays] : [byDays, byReading]).filter(Boolean).join(' · ') || (d.state === 'unscheduled' ? t('no schedule') : t('no reading yet'));
  return { text: cap(text), tone: { overdue: 'bg-red-100 text-red-700', due: 'bg-honey-100 text-honey-700', soon: 'bg-honey-100 text-honey-700', later: 'bg-life-50 text-life-700', unscheduled: 'bg-gray-100 text-gray-600' }[d.state] };
}

export function DueBadge({ job, voice = false }) {
  const { text, tone } = dueText(job, voice);
  return <span className={`max-w-[9.5rem] shrink rounded px-1.5 py-0.5 ${voice ? 'text-left' : 'text-right'} text-[11px] leading-tight ${tone}`} data-state={job.due.state}>{text}</span>;
}

/** The form of a name used to tell whether two are the same: case and spacing don't count. */
const nameKey = (name) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

/** One round, in words: "a year", "3 months". */
const roundText = (n, unit) => {
  if (n === 1) return unit === 'day' ? t('a day') : unit === 'week' ? t('a week') : unit === 'month' ? t('a month') : t('a year');
  return unit === 'day' ? t('{n} days', { n }) : unit === 'week' ? plural(n, '{n} week', '{n} weeks') : unit === 'month' ? plural(n, '{n} month', '{n} months') : plural(n, '{n} year', '{n} years');
};

/**
 * What a job in a ready-made set says about when it is first due: on its day, one round from the day it is
 * added (it has no day of its own), left for the person to set, or by its reading.
 */
const firstText = (job) => {
  if (job.first === 'day') return t('first due {day}', { day: dayText(job.first_due) });
  if (job.first === 'interval') return t('first due in {round}, or sooner if you say when it was last done', { round: roundText(job.every_n, job.every_unit) });
  if (job.first === 'yours') return t('the date is yours to set');
  return job.first_due ? t('first due {day}', { day: dayText(job.first_due) }) : t('goes by its reading');
};

/**
 * The cleaning set: pick the rooms (how many bathrooms and bedrooms), then the jobs in each. The Daily tidy routine can
 * come with it, one checklist for the whole household. A job already kept (by name) is not added twice.
 */
function CleaningSet({ set, onAdded }) {
  const [counts, setCounts] = useState(() => Object.fromEntries(set.rooms.map((r) => [r.key, 1])));
  const [off, setOff] = useState([]);              // room/job keys unchecked
  const [tidy, setTidy] = useState(true);
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const keyOf = (j) => `${j.room}/${j.base}`;
  const jobsOf = (room) => set.jobs.filter((j) => j.room === room.key);
  const total = set.rooms.reduce((n, r) => n + counts[r.key] * jobsOf(r).filter((j) => !off.includes(keyOf(j))).length, 0);
  const setCount = (room, n) => setCounts({ ...counts, [room.key]: Math.max(0, Math.min(room.many ? 8 : 1, n)) });
  const add = async () => {
    setBusy(true);
    try {
      const only = set.jobs.filter((j) => counts[j.room] > 0 && !off.includes(keyOf(j))).map(keyOf);
      const { data } = await axios.post('/api/things/upkeep/sets', { slug: set.slug, only, rooms: counts, tidy });
      const jobsSaid = data.added === 0 ? plural(data.already, 'Nothing new was added: {n} job already there.', 'Nothing new was added: {n} jobs already there.') : `${plural(data.added, 'Added {n} job.', 'Added {n} jobs.')}${data.already ? ` ${data.already === 1 ? t('1 was already there.') : t('{n} were already there.', { n: data.already })}` : ''}`;
      setSaid(data.tidy ? `${jobsSaid} ${t('Daily tidy is in Routines, for everyone.')}` : jobsSaid);
      onAdded();
    } catch (err) { setSaid(errorMessage(err, t("Those weren't added. Try again."))); }
    setBusy(false);
  };
  return (
    <div className="space-y-3 border-t border-life-50 px-3 py-2 dark:border-life-700" data-cleaning>
      <fieldset>
        <legend className="text-sm font-medium text-life-800 dark:text-life-50">{t('Your rooms')}</legend>
        <ul className="divide-y divide-life-50 dark:divide-life-700">
          {set.rooms.map((room) => (
            <li key={room.key} className="flex min-h-[44px] items-center gap-2 py-1">
              {room.many ? (
                <>
                  <span className="min-w-0 flex-1 text-sm text-gray-800 dark:text-life-50">{room.key === 'bathroom' ? t('Bathrooms') : t('Bedrooms')}</span>
                  <button type="button" onClick={() => setCount(room, counts[room.key] - 1)} disabled={counts[room.key] === 0} aria-label={t('One fewer')} className={`${quietButtonClass} min-h-[44px] min-w-[44px]`}>−</button>
                  <span className="w-6 text-center text-sm tabular-nums" aria-live="polite" data-count={room.key}>{counts[room.key]}</span>
                  <button type="button" onClick={() => setCount(room, counts[room.key] + 1)} disabled={counts[room.key] === 8} aria-label={t('One more')} className={`${quietButtonClass} min-h-[44px] min-w-[44px]`}>+</button>
                </>
              ) : (
                <label className="flex min-h-[44px] flex-1 cursor-pointer items-center gap-3">
                  <input type="checkbox" checked={counts[room.key] > 0} onChange={(e) => setCount(room, e.target.checked ? 1 : 0)} className="h-5 w-5 shrink-0 accent-life-600" />
                  <span className="text-sm text-gray-800 dark:text-life-50">{sayIt(room.name)}</span>
                </label>
              )}
            </li>
          ))}
        </ul>
      </fieldset>
      {set.rooms.filter((room) => counts[room.key] > 0).map((room) => (
        <div key={room.key}>
          <h4 className="text-sm font-medium text-life-800 dark:text-life-50">{sayIt(room.name)}{counts[room.key] > 1 ? ` × ${counts[room.key]}` : ''}</h4>
          <ul className="divide-y divide-life-50 dark:divide-life-700" aria-label={t('Jobs in {name}', { name: sayIt(room.name) })}>
            {jobsOf(room).map((j) => (
              <li key={keyOf(j)}>
                <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2">
                  <input type="checkbox" checked={!off.includes(keyOf(j))} onChange={() => setOff(off.includes(keyOf(j)) ? off.filter((k) => k !== keyOf(j)) : [...off, keyOf(j)])} className="mt-0.5 h-5 w-5 shrink-0 accent-life-600" />
                  <span className="min-w-0 flex-1 break-words">
                    <span className="block text-sm text-gray-800 dark:text-life-50">{sayIt(j.base)}</span>
                    <span className="block text-xs text-gray-500 dark:text-life-300">{scheduleText({ every: { n: j.every_n, unit: j.every_unit }, every_reading: null, reading_unit: null })}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-1">
        <input type="checkbox" checked={tidy} onChange={(e) => setTidy(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-life-600" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-gray-800 dark:text-life-50">{t('Also add the Daily tidy routine')}</span>
          <span className="block text-xs text-gray-500 dark:text-life-300">{t('Dishes, counters and a quick pickup. One checklist for everyone.')}</span>
        </span>
      </label>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('First due days are spread over the week, so they are not all due at once.')}</p>
      <button type="button" onClick={add} disabled={busy || total === 0} className={`${buttonClass} min-h-[44px]`}>{plural(total, 'Add these {n} job', 'Add these {n} jobs')}</button>
      {said && <p className="text-sm text-life-700 dark:text-life-100" role="status">{said}</p>}
    </div>
  );
}

/** The ready-made sets: pick one, see its jobs, uncheck any, add. A job already kept (by name) is not added twice. */
function ReadySets({ sets, jobs, onAdded }) {
  const [open, setOpen] = useState('');            // the slug of the set being looked at
  const [picked, setPicked] = useState({});        // slug -> the names left checked
  const [said, setSaid] = useState({});            // slug -> what happened when it was added
  const [busy, setBusy] = useState(false);
  const have = new Set(jobs.map((j) => nameKey(j.name)));
  const checked = (set) => picked[set.slug] ?? set.jobs.map((j) => j.name);
  const toggle = (set, name) => { const now = checked(set); setPicked({ ...picked, [set.slug]: now.includes(name) ? now.filter((n) => n !== name) : [...now, name] }); };
  const add = async (set) => {
    setBusy(true);
    try {
      const { data } = await axios.post('/api/things/upkeep/sets', { slug: set.slug, only: checked(set) });
      setSaid({ ...said, [set.slug]: data.added === 0 ? plural(data.already, 'Nothing new was added: {n} job already there.', 'Nothing new was added: {n} jobs already there.') : `${plural(data.added, 'Added {n} job.', 'Added {n} jobs.')}${data.already ? ` ${data.already === 1 ? t('1 was already there.') : t('{n} were already there.', { n: data.already })}` : ''}` });
      onAdded();
    } catch (err) { setSaid({ ...said, [set.slug]: errorMessage(err, t("Those weren't added. Try again.")) }); }
    setBusy(false);
  };
  return (
    <ul className="space-y-2">
      {sets.map((set) => {
        const here = open === set.slug;
        const mine = checked(set);
        const kept = set.jobs.filter((j) => have.has(nameKey(j.name))).length;
        return (
          <li key={set.slug} className="rounded-lg border border-life-100 dark:border-life-700" data-set={set.slug}>
            <button type="button" onClick={() => setOpen(here ? '' : set.slug)} aria-expanded={here} className="flex min-h-[44px] w-full items-center gap-2 px-3 py-2 text-left">
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-life-800 dark:text-life-50">{sayIt(set.name)}</span>
                <span className="block text-xs text-gray-500 dark:text-life-300">{sayIt(set.about)}</span>
              </span>
              <span className="shrink-0 text-xs text-gray-500 dark:text-life-300">{plural(set.jobs.length, '{n} jobs', '{n} jobs')}{kept > 0 ? ` · ${t('{n} yours', { n: kept })}` : ''}</span>
              <span aria-hidden="true" className="shrink-0 text-life-600">{here ? '▾' : '▸'}</span>
            </button>
            {here && set.rooms && <CleaningSet set={set} onAdded={onAdded} />}
            {here && !set.rooms && (
              <div className="space-y-2 border-t border-life-50 px-3 py-2 dark:border-life-700">
                <ul className="divide-y divide-life-50 dark:divide-life-700" aria-label={t('Jobs in {name}', { name: sayIt(set.name) })}>
                  {set.jobs.map((j) => (
                    <li key={j.name}>
                      <label className="flex min-h-[44px] cursor-pointer items-start gap-3 py-2">
                        <input type="checkbox" checked={mine.includes(j.name)} onChange={() => toggle(set, j.name)} className="mt-0.5 h-5 w-5 shrink-0 accent-life-600" />
                        <span className="min-w-0 flex-1 break-words">
                          <span className="block text-sm text-gray-800 dark:text-life-50">{j.kind !== 'job' && <><Icon of={KINDS[j.kind][1]} /> </>}{sayIt(j.name)}{have.has(nameKey(j.name)) && <span className="ml-1 text-xs text-life-600 dark:text-life-200">{t('(you have this)')}</span>}</span>
                          <span className="block text-xs text-gray-500 dark:text-life-300">{scheduleText({ every: j.every_n ? { n: j.every_n, unit: j.every_unit } : null, every_reading: j.every_reading, reading_unit: j.reading_unit })} · {firstText(j)}</span>
                          {j.note && <span className="block text-xs text-gray-500 dark:text-life-300">{sayIt(j.note)}</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => add(set)} disabled={busy || mine.length === 0} className={`${buttonClass} min-h-[44px]`}>{plural(mine.length, 'Add these {n} job', 'Add these {n} jobs')}</button>
                  <button type="button" onClick={() => setPicked({ ...picked, [set.slug]: mine.length === set.jobs.length ? [] : set.jobs.map((j) => j.name) })} className={`${quietButtonClass} min-h-[44px]`}>{mine.length === set.jobs.length ? t('Uncheck all') : t('Check all')}</button>
                </div>
                {said[set.slug] && <p className="text-sm text-life-700 dark:text-life-100" role="status">{said[set.slug]}</p>}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// A bill or renewal with no date comes first, asking for one: it is not late, and it is not forgotten.
// "Due now" holds jobs, chores, bills and renewals that are due today or past due, so each row's own words say which (see dueText).
const GROUPS = [[t('Set the date'), 'date'], [t('Due now'), ['overdue', 'due']], [t('Coming up'), ['soon']], [t('Later'), ['later']], [t('When it needs it'), ['unscheduled']]];

/** Every upkeep job, the most pressing first, with the common ones to start from when there are none. */
export default function UpkeepPage() {
  const [jobs, setJobs] = useState(null);
  const [starters, setStarters] = useState([]);
  const [sets, setSets] = useState([]);
  const [setsOpen, setSetsOpen] = useState(null);  // null until the person opens or closes the sets: then open when there are no jobs yet
  const [modal, setModal] = useState(null);       // { job: {} } to make one, { done: job } to mark one done
  const [kind, setKind] = useState('');           // '' for everything, or one kind
  const [tag, setTag] = useState('');
  const sel = useSelecting();
  const [scores, setScores] = useState(null);
  const [members, setMembers] = useState([]);
  const [others, setOthers] = useState([]);         // other people's chores that take turns: only the turn
  const [didToday, setDidToday] = useState({});     // job id -> { rec: the record the tap just made, group: where the row sat, details: whether it was filled in }
  const [didError, setDidError] = useState('');
  const navigate = useNavigate();
  const load = useCallback(() => {
    axios.get('/api/things/upkeep', { params: { tag: tag || undefined } }).then(({ data }) => setJobs(data)).catch(() => setJobs([]));
    axios.get('/api/things/upkeep/scores').then(({ data }) => setScores(data)).catch(() => {});
    axios.get('/api/things/upkeep/members').then(({ data }) => setMembers(data)).catch(() => {});
    axios.get('/api/things/upkeep/turns').then(({ data }) => setOthers(data)).catch(() => {});
  }, [tag]);
  useEffect(() => { load(); axios.get('/api/things/upkeep/starters').then(({ data }) => setStarters(data)).catch(() => {}); axios.get('/api/things/upkeep/sets').then(({ data }) => setSets(data)).catch(() => {}); }, [load]);
  if (!jobs) return null;
  const have = new Set(jobs.map((j) => j.name.toLowerCase()));
  const addStarter = async (s) => { const { data } = await axios.post('/api/things/upkeep', s); if (s.kind === 'bill' || s.kind === 'renewal') navigate(`/things/upkeep/${data.id}?edit=1`); else load(); };
  const shown = jobs.filter((j) => !kind || j.kind === kind);
  // One tap: today, done by me, nothing else. Bills and renewals keep the longer way (Paid, Renewed).
  // A tapped row stays in the group it was in until the page is reloaded or left.
  const rescore = () => axios.get('/api/things/upkeep/scores').then(({ data }) => setScores(data)).catch(() => {});
  const swap = (job) => setJobs((all) => all.map((j) => (j.id === job.id ? { ...j, ...job, tag_list: j.tag_list } : j)));
  const groupOf = (j) => (j.due.needs_date ? GROUPS[0][0] : (GROUPS.find(([, st]) => st !== 'date' && st.includes(j.due.state)) ?? [])[0]);
  const quick = (j) => j.kind !== 'bill' && j.kind !== 'renewal' && !j.landlord;
  const didIt = async (j) => {
    setDidError('');
    try {
      const group = groupOf(j);
      const { data } = await axios.post(`/api/things/upkeep/${j.id}/done`, {});
      swap(data.job); rescore();
      if (!data.added) return; // already done today: nothing new to undo
      setDidToday((m) => ({ ...m, [j.id]: { rec: Math.max(...data.done.map((d) => d.id)), group, details: false } }));
    } catch (err) { setDidError(errorMessage(err, t("That didn't save. Try again."))); }
  };
  const undoDid = async (j) => {
    setDidError('');
    try {
      const { data } = await axios.delete(`/api/things/upkeep/done/${didToday[j.id].rec}`);
      swap(data); rescore();
      setDidToday((m) => ({ ...m, [j.id]: { ...m[j.id], rec: null } }));
    } catch (err) { setDidError(errorMessage(err, t("That wasn't undone. Try again."))); }
  };
  const offered = starters.filter((s) => !have.has(s.name.toLowerCase()) && (!kind || (s.kind ?? 'job') === kind));
  const perMonth = monthly(jobs);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Upkeep')}</h1>
        <button type="button" onClick={() => setModal({ job: { kind: kind || 'job' } })} className={buttonClass}>{t('+ New')}</button>
      </div>
      <AskReminder />
      <div className="flex flex-wrap items-center gap-2">
      <div className="contents" role="group" aria-label={t('What to show')}>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={t('Show')} className={`${inputClass} min-h-11 !w-auto max-w-full`}>
          <option value="">{t('Everything ({n})', { n: jobs.length })}</option>
          {Object.entries(KINDS).map(([k, [label]]) => <option key={k} value={k}>{t('{label} ({n})', { label, n: jobs.filter((j) => j.kind === k).length })}</option>)}
        </select>
      </div>
        <MoreTools startOpen={Boolean(tag) || sel.on}>
          <TagFilter kind="job" value={tag} onChange={setTag} />
          {(jobs.length > 0 || tag) && <SelectButton sel={sel} />}
        </MoreTools>
      </div>
      <BulkBar sel={sel} kind="job" list={shown.map((j) => j.id)} noun="jobs" onDone={load} />
      {(!kind || kind === 'bill' || kind === 'renewal') && perMonth > 0 && (
        <p className="text-sm text-gray-700 dark:text-life-100" data-monthly>{rich(t('Your bills and renewals come to about {amount} a month.'), { amount: <span className="font-semibold">{money(Math.round(perMonth))}</span> })}</p>
      )}
      {scores && (kind === 'chore' || (!kind && scores.people.length > 0)) && (
        <section className={cardClass} aria-label={t('Chores this week')}>
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Chores this week')}</h2>
          {scores.people.length === 0 && <p className="text-sm text-gray-500 dark:text-life-300">{t('No chores done yet this week.')}</p>}
          <ul className="space-y-1">
            {scores.people.map((p, i) => (
              <li key={p.name} className="flex items-baseline gap-2 text-sm">
                <span className="flex-1 text-gray-800 dark:text-life-50">{i === 0 && p.this_week > (scores.people[1]?.this_week ?? 0) ? <><Icon of="trophy" /> </> : ''}{p.name} <span className="text-xs text-gray-500 dark:text-life-300">{t('{n} done', { n: p.done })}{p.last_week ? ` · ${plural(p.last_week, '{n} point last week', '{n} points last week')}` : ''}</span></span>
                <span className="font-semibold text-life-700 dark:text-life-100">{plural(p.this_week, '{n} point', '{n} points')}{scores.point_cents ? <span className="font-normal text-gray-600 dark:text-life-200"> · {money(p.this_week * scores.point_cents)}</span> : null}</span>
              </li>
            ))}
          </ul>
          {kind === 'chore' && <Family members={members} setMembers={setMembers} pointCents={scores.point_cents} onPoints={setScores} />}
        </section>
      )}
      {scores && kind === 'chore' && members.length > 0 && <Allowance scores={scores} members={members} />}
      {jobs.length === 0 && tag && <p className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`}>{t('Nothing matches.')}</p>}
      {jobs.length === 0 && !tag && (
        <div className={`${cardClass} text-sm text-gray-600 dark:text-life-100`}>
          <p>{t("Add a job, chore, bill or renewal. Say how often to see when it's due.")}</p>
          <HowThisWorks>
            <p>{t('Every time you mark one done is kept, with the reading, the minutes and the cost if you add them.')}</p>
            <p>{t('A late job or chore says "Was due" with its day, or "Not done yet" if it was never done. A late bill or renewal says "Past due since" its day.')}</p>
            <p>{t("A bill or renewal with no date waits under Set the date, and isn't counted as past due.")}</p>
            <p>{t('A chore can earn points. Points can be worth money for the children you list.')}</p>
          </HowThisWorks>
        </div>
      )}
      {didError && <p role="alert" className="text-sm text-red-600">{didError}</p>}
      {GROUPS.map(([title, states]) => {
        const here = shown.filter((j) => (didToday[j.id] ? didToday[j.id].group === title : states === 'date' ? j.due.needs_date : !j.due.needs_date && states.includes(j.due.state)));
        if (!here.length) return null;
        return (
          <section key={title} className={cardClass} aria-label={title}>
            <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{title}</h2>
            {states === 'date' && <p className="mb-1 text-xs text-gray-500 dark:text-life-300">{t("Open one, choose Change and add a date. Until then it isn't counted as late.")}</p>}
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              {here.map((j) => (
                <li key={j.id} className="flex flex-wrap items-center gap-2 py-2">
                  <PickBox sel={sel} id={j.id} name={j.name} />
                  {/* On a phone the due date sits under the name, so neither squeezes the other. */}
                  <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-2">
                  <Link to={`/things/upkeep/${j.id}`} className="block min-h-11 min-w-0 sm:flex-1">
                    <span className="block text-sm text-gray-800 hover:underline dark:text-life-50">{j.kind !== 'job' && <><Icon of={KINDS[j.kind][1]} /> </>}{j.name}</span>
                    <span className="block text-xs text-gray-500 dark:text-life-300">
                      {[j.asked_days != null && askedText(j.asked_days), j.amount_cents != null && money(j.amount_cents), j.autopay && t('pays itself'), j.points != null && plural(j.points, '{n} point', '{n} points'), j.item?.name, saidStarter(j.activity), (j.member ?? j.assigned_to) && (j.turns ? t("{name}'s turn", { name: (j.member ?? j.assigned_to).name }) : t('{name} does it', { name: (j.member ?? j.assigned_to).name })), !j.mine && t("{owner}'s", { owner: j.owner })].filter(Boolean).join(' · ') || scheduleText(j)}
                    </span>
                    {quick(j) && !didToday[j.id]?.rec && <span className="block text-xs text-gray-500 dark:text-life-300" data-last-done>{lastDoneText(j.last_done?.day, todayHere())}</span>}
                  </Link>
                  <div className="mt-1 flex sm:mt-0"><DueBadge job={j} voice /></div>
                  </div>
                  {/* Hidden just after a tap, so a double tap is not two records; back once details are saved. */}
                  {quick(j) && didToday[j.id]?.rec && !didToday[j.id].details ? null : (
                    <button type="button" onClick={() => (j.landlord ? navigate(`/things/upkeep/${j.id}?ask=1`) : quick(j) ? didIt(j) : setModal({ done: j }))} aria-label={t('{name} {action}', { name: j.name, action: doneWord(j).toLowerCase() })} className="inline-flex min-h-11 items-center shrink-0 rounded-full border border-life-200 px-2.5 py-1 text-xs text-life-700 hover:bg-life-50 dark:border-life-700 dark:text-life-100"><Icon of="done" size={14} /> {doneWord(j)}</button>
                  )}
                  {quick(j) && didToday[j.id]?.rec && (
                    <div className="flex basis-full flex-wrap items-center gap-x-4 gap-y-0 text-sm" data-did>
                      <span role="status" className="text-gray-700 dark:text-life-100">{t('Did it today')}</span>
                      <button type="button" onClick={() => undoDid(j)} aria-label={t('Undo {name}', { name: j.name })} className="inline-flex min-h-[44px] items-center text-life-600 underline dark:text-life-200">{t('Undo')}</button>
                      {!didToday[j.id].details && <button type="button" onClick={() => setModal({ done: j, replace: didToday[j.id].rec })} aria-label={t('Add details to {name}', { name: j.name })} className="inline-flex min-h-[44px] items-center text-life-600 underline dark:text-life-200">{t('Add details')}</button>}
                    </div>
                  )}
                  <TagChips tags={j.tag_list} className="basis-full" />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {others.length > 0 && (!kind || kind === 'chore') && !tag && (
        <section className={cardClass} aria-label={t('Other chores that take turns')} data-other-turns>
          <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Other chores that take turns')}</h2>
          <p className="text-xs text-gray-500 dark:text-life-300">{t('Tap one to change whose turn it is.')}</p>
          <ul>
            {others.map((j) => (
              <li key={j.id}>
                <Link to={`/things/upkeep/${j.id}`} className="flex min-h-11 flex-col justify-center py-1">
                  <span className="break-words text-sm text-gray-800 underline dark:text-life-50">{j.name}</span>
                  <span className="text-xs text-gray-500 dark:text-life-300">{t("{name}'s turn", { name: (j.member ?? j.assigned_to)?.name ?? '' })} · {t("{owner}'s job", { owner: j.owner })}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {sets.length > 0 && !kind && !tag && (
        <details className={cardClass} role="region" aria-label={t('Ready-made sets')} open={setsOpen ?? jobs.length === 0} onToggle={(e) => setSetsOpen(e.currentTarget.open)}>
          <summary className="flex min-h-[44px] cursor-pointer items-center font-semibold text-life-800 dark:text-life-50">{t('Add a ready-made set')}</summary>
          <p className="mb-2 text-xs text-gray-500 dark:text-life-300">{t("Open a set, uncheck what you don't need, then add it. You can change or remove each one afterward.")}</p>
          <HowThisWorks>
            <p>{t('Each set is a group of jobs and renewals for an American household.')}</p>
            <p>{t("A job with no fixed day is first due one round from today, so adding a set doesn't make a dozen jobs late. Dates that vary by state or plan are left for you to set.")}</p>
          </HowThisWorks>
          <ReadySets sets={sets} jobs={jobs} onAdded={load} />
        </details>
      )}
      {offered.length > 0 && !tag && (
        <details className={cardClass} role="region" aria-label={t('Common jobs')} open={shown.length === 0 || Boolean(kind)} key={`${kind}-${shown.length === 0}`}>
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold text-life-800 dark:text-life-50">{t('Common ones to start from')} <span className="text-sm font-normal text-gray-500 dark:text-life-300">{offered.length}</span></summary>
          <p className="mb-2 mt-1 text-xs text-gray-500 dark:text-life-300">{t("Add one, then say when it's due and what it needs or costs.")}</p>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {offered.map((s) => (
              <li key={s.name} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 text-gray-800 dark:text-life-50"><Icon of={KINDS[s.kind ?? 'job'][1]} /> {sayIt(s.name)} <span className="text-xs text-gray-500 dark:text-life-300">{scheduleText({ every: s.every_n ? { n: s.every_n, unit: s.every_unit } : null, every_reading: s.every_reading, reading_unit: s.reading_unit })}</span></span>
                <button type="button" onClick={() => addStarter(s)} className="inline-flex min-h-11 items-center text-xs text-life-600 hover:underline dark:text-life-200">{t('Add')}</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {modal?.job && <Modal title={t('Something that comes round again')} wide onClose={() => setModal(null)}><JobForm job={modal.job} onDone={(j) => navigate(`/things/upkeep/${j.id}`)} /></Modal>}
      {modal?.done && <Modal title={t('{name}: {action}', { name: modal.done.name, action: doneWord(modal.done).toLowerCase() })} onClose={() => setModal(null)}><DoneForm job={modal.done} replace={modal.replace} onDone={(r) => { const m = modal; setModal(null); if (m.replace && r?.job) { swap(r.job); rescore(); setDidToday((cur) => ({ ...cur, [m.done.id]: { ...cur[m.done.id], rec: Math.max(...r.done.map((d) => d.id)), details: true } })); } else load(); }} /></Modal>}
    </div>
  );
}

const turnKey = (job) => (job.member ? `m${job.member.id}` : `u${job.assigned_to?.id}`);
/** "Sam's turn, then Ava". */
const turnText = (job) => t("{name}'s turn, then {next}", { name: (job.member ?? job.assigned_to)?.name ?? '', next: job.turns[(job.turns.findIndex((x) => x.key === turnKey(job)) + 1) % job.turns.length].name });

/** Whose turn it is now, for any adult to put right. */
function TurnNow({ job, onPick }) {
  return (
    <div data-turn-now>
      <label className="flex min-h-11 flex-wrap items-center gap-x-2 text-sm text-gray-700 dark:text-life-100">{t('Whose turn')}
        <select value={turnKey(job)} onChange={(e) => onPick(e.target.value)} className={`${inputClass} !w-auto max-w-full`}>
          {job.turns.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
        </select>
      </label>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('Someone away? Pick who has it now. The order stays the same.')}</p>
    </div>
  );
}

/** One job: what it needs and where those things are, its steps, and each time it was done. */
export function JobPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const [job, setJob] = useState(undefined);
  const [modal, setModal] = useState(() => (new URLSearchParams(searchNow()).get('edit') ? 'edit' : new URLSearchParams(searchNow()).get('ask') ? 'ask' : null));       // 'edit', 'done', 'reading' or 'ask'
  const [said, setSaid] = useState('');
  const load = useCallback(() => { axios.get(`/api/things/upkeep/${id}`).then(({ data }) => setJob(data)).catch(() => setJob(null)); }, [id]);
  useEffect(() => { load(); }, [load]);
  if (job === undefined) return null;
  if (job === null) return <p className="text-sm text-gray-600 dark:text-life-200">{t("That job isn't here anymore. It may have been deleted.")} <Link to="/things/upkeep" className="underline">{t('All jobs')}</Link></p>;
  const remove = async () => {
    if (!window.confirm(t('Remove "{name}" and every time it was done?', { name: job.name }))) return;
    await axios.delete(`/api/things/upkeep/${id}`);
    navigate('/things/upkeep');
  };
  const undo = async (d) => { if (window.confirm(t('Undo {day}?', { day: dayText(d.day) }))) setJob((await axios.delete(`/api/things/upkeep/done/${d.id}`)).data); };
  // Whose turn it is now, put right by hand (someone is away). The order stays.
  const giveTurn = async (key) => {
    setSaid('');
    try { setJob((await axios.put(`/api/things/upkeep/${id}/turn`, { who: key })).data); } catch (err) { setSaid(errorMessage(err, t("That didn't save. Try again."))); }
  };
  // Someone else's chore that takes turns: any adult can put right whose turn it is, and sees nothing more of it.
  if (job.turn_only) return (
    <div className="space-y-4">
      <Link to="/things/upkeep" className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">← {t('Upkeep')}</Link>
      <section className={`${cardClass} space-y-2`} data-turn-only>
        <h1 className="break-words text-xl font-semibold text-life-800 dark:text-life-50">{job.name}</h1>
        <p className="text-sm text-gray-600 dark:text-life-100">{turnText(job)} · {t("{owner}'s job", { owner: job.owner })}</p>
        <TurnNow job={job} onPick={giveTurn} />
        {said && <p className="text-sm text-life-700 dark:text-life-100" role="status">{said}</p>}
      </section>
    </div>
  );
  const fixed = async () => { const { data } = await axios.post(`/api/things/renting/jobs/${id}/fixed`, {}); setJob({ ...job, ...data }); load(); };
  const steps = (job.steps || '').split('\n').map((s) => s.trim()).filter(Boolean);

  return (
    <div className="space-y-4">
      <Link to="/things/upkeep" className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">← {t('Upkeep')}</Link>
      <section className={`${cardClass} space-y-2`}>
        <div className="flex flex-wrap items-start gap-2">
          <div className="mr-auto min-w-0">
            <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">{job.name}</h1>
            <p className="text-sm text-gray-600 dark:text-life-100">
              {job.item && <>{rich(t('For {item}'), { item: <Link to={`/things/${job.item.id}`} className="underline">{job.item.name}</Link> })} · </>}
              {scheduleText(job)}{job.amount_cents != null && <> · {t('{amount} each time', { amount: money(job.amount_cents) })}</>}{job.autopay && ` · ${t('pays itself')}`}{job.points != null && <> · {plural(job.points, '{n} point', '{n} points')}</>}
            </p>
            <p className="text-xs text-gray-500 dark:text-life-300">
              {[saidStarter(job.activity), job.turns ? turnText(job) : job.assigned_to ? t('{name} usually does it', { name: job.assigned_to.name }) : null, !job.mine && t("{owner}'s job", { owner: job.owner }),
                job.last_done && (job.last_done.reading !== null ? t('last done {day} at {reading}', { day: dayText(job.last_done.day), reading: `${number(job.last_done.reading)}${job.reading_unit ? ` ${saidUnit(job.reading_unit)}` : ''}` }) : t('last done {day}', { day: dayText(job.last_done.day) })),
                job.due.latest_reading !== null && t('now {reading}', { reading: `${number(job.due.latest_reading)}${job.reading_unit ? ` ${saidUnit(job.reading_unit)}` : ''}` })].filter(Boolean).join(' · ')}
            </p>
          </div>
          <DueBadge job={job} voice />
        </div>
        <div className="flex flex-wrap gap-2">
          {job.landlord ? (
            <>
              <button type="button" onClick={() => setModal('ask')} className={`${buttonClass} min-h-[44px]`}><Icon of="done" /> {job.asked_on && !job.fixed_on ? t('Ask again') : t('Ask the landlord')}</button>
              {job.asked_on && !job.fixed_on && <button type="button" onClick={fixed} className={`${quietButtonClass} min-h-[44px]`}>{t('It was fixed')}</button>}
            </>
          ) : <button type="button" onClick={() => setModal('done')} className={buttonClass}><Icon of="done" /> {doneWord(job)}</button>}
          {job.every_reading && <button type="button" onClick={() => setModal('reading')} className={quietButtonClass}>{t('Note the {what}', { what: saidUnit(job.reading_unit) || t('reading') })}</button>}
          {job.kind !== 'bill' && <FirstStep kind="chore" id={id} onChanged={load} />}
          {job.mine && <button type="button" onClick={() => setModal('edit')} className={quietButtonClass}>{t('Change')}</button>}
          {job.kind === 'bill' && <Link to={`/money/splits?bill=${job.id}`} className={`${quietButtonClass} inline-flex min-h-[44px] items-center`}>{t('Split')}</Link>}
        </div>
        {job.turns && <TurnNow job={job} onPick={giveTurn} />}
        {job.landlord && job.asked_days != null && <p className="text-sm font-semibold text-honey-700" role="status" data-asked>{askedText(job.asked_days)}</p>}
        {job.landlord && job.fixed_on && <p className="text-sm text-life-700 dark:text-life-100" role="status">{t('Fixed {day}', { day: dayText(job.fixed_on) })}</p>}
        {said && <p className="text-sm text-life-700 dark:text-life-100" role="status">{said}</p>}
      </section>
      {job.landlord && <LandlordNotes job={job} refresh={load} />}

      <div className="grid gap-4 md:grid-cols-2">
        {/* A bill with no tools or supplies listed has no use for this card. */}
        {!(job.kind === 'bill' && job.tools.length === 0 && job.supplies.length === 0) && <section className={cardClass} aria-label={t('What it needs')}>
          <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('What it needs')}</h2>
          {job.tools.length === 0 && job.supplies.length === 0 ? <p className="text-sm text-gray-500 dark:text-life-300">{t('Nothing listed.')} {job.mine && <button type="button" onClick={() => setModal('edit')} className="underline">{t('Add tools and supplies')}</button>}</p> : (
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              {job.tools.map((tool) => (
                <li key={`t${tool.id}`} className="py-1.5 text-sm">
                  <Link to={`/things/${tool.id}`} className="flex min-h-11 items-baseline gap-2 hover:underline">
                    <Icon of="upkeep" /><span className="flex-1 text-gray-800 dark:text-life-50">{tool.name}</span>
                    <span className="text-xs text-gray-500 dark:text-life-300">{tool.place ? <><Icon of="place" /> {tool.place}</> : t('no place')}</span>
                  </Link>
                </li>
              ))}
              {job.supplies.map((s) => (
                <li key={`s${s.id}`} className="py-1.5 text-sm">
                  <Link to={`/things/${s.item_id}`} className="flex min-h-11 items-baseline gap-2 hover:underline">
                    <Icon of="thing" />
                    <span className="flex-1 text-gray-800 dark:text-life-50">{s.name} <span className="text-xs text-gray-500 dark:text-life-300">{t('uses {amount}', { amount: saidAmount(s.amount) })}</span></span>
                    <span className={`text-xs ${s.low ? 'text-honey-700' : 'text-gray-500 dark:text-life-300'}`}>{s.low ? t('have {n}, low', { n: saidAmount(s.have) }) : t('have {n}', { n: saidAmount(s.have) })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>}
        {steps.length > 0 && (
          <section className={cardClass} aria-label={t('Steps')}>
            <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Steps')}</h2>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-800 dark:text-life-50">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          </section>
        )}
      </div>
      {job.note && <p className={`${cardClass} whitespace-pre-line text-sm text-gray-700 dark:text-life-100`}><NoteText of={job.note} /></p>}

      <section className={cardClass} aria-label={job.kind === 'bill' ? t('Each time it was paid') : t('Each time it was done')}>
        <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{job.kind === 'bill' ? t('Each time it was paid') : t('Each time it was done')}</h2>
        {job.done.length === 0 ? <p className="text-sm text-gray-500 dark:text-life-300">{t('Not yet.')}</p> : (
          <ul className="divide-y divide-life-50 dark:divide-life-700">
            {job.done.map((d) => (
              <li key={d.id} className="flex items-baseline gap-2 py-1.5 text-sm">
                <span className="w-28 shrink-0 text-gray-800 dark:text-life-50">{dayText(d.day)}</span>
                <span className="min-w-0 flex-1 text-xs text-gray-600 dark:text-life-200">
                  <NoteText of={[d.by, d.points != null && plural(d.points, '{n} point', '{n} points'), d.reading !== null && `${number(d.reading)}${job.reading_unit ? ` ${saidUnit(job.reading_unit)}` : ''}`, d.minutes !== null && minutesText(d.minutes), d.cost_cents !== null && money(d.cost_cents), d.note === 'before it was kept here' ? sayIt(d.note) : d.note].filter(Boolean).join(' · ')} />
                </span>
                <button type="button" onClick={() => undo(d)} aria-label={t('Undo {day}', { day: d.day })} className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-gray-400 hover:text-red-600">✕</button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {job.mine && <p className="text-right"><button type="button" onClick={remove} className="text-xs text-red-600 hover:underline">{t('Remove this')}</button></p>}

      {modal === 'edit' && <Modal title={job.name} wide onClose={() => setModal(null)}><JobForm job={job} onDone={(j) => { setModal(null); setJob({ ...job, ...j }); load(); }} /></Modal>}
      {modal === 'done' && (
        <Modal title={t('{name}: {action}', { name: job.name, action: doneWord(job).toLowerCase() })} onClose={() => setModal(null)}>
          <DoneForm job={job} onDone={(r) => {
            setModal(null);
            setJob({ ...r.job, done: r.done });
            setSaid([r.to_buy.length && t('Added to the grocery list: {names}.', { names: r.to_buy.join(', ') }), r.check_by_hand.length && t("Change how much is left of {names} by hand: it's kept in another measure.", { names: r.check_by_hand.join(', ') })].filter(Boolean).join(' '));
          }} />
        </Modal>
      )}
      {modal === 'ask' && (
        <Modal title={t('Ask the landlord')} onClose={() => setModal(null)}>
          <AskForm job={job} onDone={(r) => { setJob({ ...job, ...r.job }); load(); }} onClose={() => setModal(null)} />
        </Modal>
      )}
      {modal === 'reading' && <Modal title={t('The {what} now', { what: saidUnit(job.reading_unit) || t('reading') })} onClose={() => setModal(null)}><ReadingForm job={job} onDone={(j) => { setModal(null); setJob({ ...job, ...j }); }} /></Modal>}
    </div>
  );
}

/** A job: its name and what it's for, how often, who does it, and what it needs. */
function JobForm({ job, onDone }) {
  const making = !job.id;
  const [things, setThings] = useState([]);
  const [people, setPeople] = useState([]);
  const [members, setMembers] = useState([]);
  const [form, setForm] = useState({
    kind: job.kind || 'job', amount: job.amount_cents != null ? (job.amount_cents / 100).toFixed(2) : '', points: job.points ?? '', autopay: Boolean(job.autopay),
    first_due: job.first_due || '',
    name: job.name || '', activity: job.activity || '', item_id: job.item?.id ?? '',
    every_n: job.every?.n ?? '', every_unit: job.every?.unit ?? 'month', by_time: job.id ? Boolean(job.every) : true,
    every_reading: job.every_reading ?? '', reading_unit: job.reading_unit || '', by_reading: Boolean(job.every_reading),
    assigned_to: job.member ? `m:${job.member.id}` : (job.assigned_to?.id ?? ''), steps: job.steps || '', note: job.note || '',
    turns: (job.turns || []).map((x) => x.key),
    tools: (job.tools || []).map((t) => t.id), supplies: (job.supplies || []).map((s) => ({ item_id: s.item_id, quantity: s.quantity ?? '', unit: s.unit || '' })),
    last_day: '', last_reading: '',
  });
  const [tags, setTags] = useState(job.tag_list || []);
  const [error, setError] = useState('');
  const [landlord, setLandlord] = useState(Boolean(job.landlord));
  useEffect(() => {
    axios.get('/api/things/items').then(({ data }) => setThings(data)).catch(() => {});
    axios.get('/api/things/upkeep/people').then(({ data }) => setPeople(data)).catch(() => {});
    axios.get('/api/things/upkeep/members').then(({ data }) => setMembers(data)).catch(() => {});
  }, []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const named = (id) => things.find((t) => t.id === Number(id));
  // Who can take turns: the adults and helpers with a sign-in, and the household members. A kid with a sign-in is there once, as their own child.
  const takers = [...people.map((p) => ({ key: `u${p.id}`, name: p.name, turns: p.turns })), ...members.map((p) => ({ key: `m${p.id}`, name: p.name, turns: true }))]
    .filter((p) => p.turns || form.turns.includes(p.key));

  const submit = async (e) => {
    e.preventDefault();
    const dated = form.kind === 'bill' || form.kind === 'renewal';
    const body = {
      landlord: form.kind === 'job' && landlord,
      kind: form.kind, amount_cents: dated && form.amount.trim() !== '' ? Math.round(Number(form.amount.replace(/[^0-9.]/g, '')) * 100) : null,
      points: form.kind === 'chore' && form.points !== '' ? Number(form.points) : null, autopay: dated && form.autopay,
      ...(dated ? { first_due: form.first_due || null } : {}),
      name: form.name, activity: form.activity || null, item_id: form.item_id === '' ? null : Number(form.item_id),
      every_n: form.by_time && form.every_n !== '' ? Number(form.every_n) : null, every_unit: form.by_time && form.every_n !== '' ? form.every_unit : null,
      every_reading: form.by_reading && form.every_reading !== '' ? Number(form.every_reading) : null, reading_unit: form.by_reading ? form.reading_unit || null : null,
      assigned_to: form.assigned_to === '' || String(form.assigned_to).startsWith('m:') ? null : Number(form.assigned_to),
      assigned_member: String(form.assigned_to).startsWith('m:') ? Number(String(form.assigned_to).slice(2)) : null, steps: form.steps || null, note: form.note || null,
      ...(form.kind === 'chore' ? { turns: form.turns.length >= 2 ? form.turns : null } : job.turns ? { turns: null } : {}),
      tools: form.tools, supplies: form.supplies.map((s) => ({ item_id: s.item_id, quantity: s.quantity === '' ? null : Number(s.quantity), unit: s.unit || null })),
      ...(making && !dated && form.last_day ? { last_done: { day: form.last_day, reading: form.last_reading === '' ? null : Number(form.last_reading) } } : {}),
    };
    try { const { data } = job.id ? await axios.put(`/api/things/upkeep/${job.id}`, body) : await axios.post('/api/things/upkeep', body); data.tag_list = await saveTags('job', data.id, tags); onDone(data); if (!job.id) askReminder(); } catch (err) { setError(errorMessage(err, t("That didn't save. Try again."))); }
  };

  const dated = form.kind === 'bill' || form.kind === 'renewal';
  const example = { job: t('Change the furnace filter'), bill: t('Electricity'), renewal: t('Car registration'), chore: t('Take out the trash') }[form.kind];
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('What it is')}>
          <select value={form.kind} onChange={set('kind')} className={inputClass}>{Object.entries(KIND_ONE).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
        </Field>
        <Field label={t('Name *')}><input required autoFocus={making} value={form.name} onChange={set('name')} placeholder={example} className={inputClass} /></Field>
        {dated && <Field label={form.kind === 'bill' ? t('Next due on') : t('Runs out on')}><input type="date" value={form.first_due} onChange={set('first_due')} className={inputClass} /></Field>}
        {dated && <Field label={t('Cost each time')}><input inputMode="decimal" value={form.amount} onChange={set('amount')} placeholder="0.00" className={inputClass} /></Field>}
        {form.kind === 'chore' && <Field label={t('Points')}><input type="number" min="0" max="1000" step="1" value={form.points} onChange={set('points')} placeholder="2" className={inputClass} /></Field>}
        {form.kind === 'job' && (
          <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700 dark:text-life-100 sm:col-span-2">
            <input type="checkbox" checked={landlord} onChange={(e) => setLandlord(e.target.checked)} className="accent-life-600" /> {t('The landlord fixes this. The button says "Ask the landlord" in place of Done.')}
          </label>
        )}
        {form.kind !== 'bill' && <Field label={t('Activity')}><input value={form.activity} onChange={set('activity')} placeholder={t('Home maintenance, Car, Garden')} className={inputClass} /></Field>}
        <Field label={t('For')}>
          <select value={form.item_id} onChange={set('item_id')} className={inputClass}>
            <option value="">{t('Nothing in particular')}</option>
            {things.map((t) => <option key={t.id} value={t.id}>{t.name}{t.place ? ` (${t.place})` : ''}</option>)}
          </select>
        </Field>
        {/* While people take turns, the turn says who does it. A bill has no one who does it. */}
        {form.kind !== 'bill' && !(form.kind === 'chore' && form.turns.length >= 2) && (
          <Field label={t('Usually done by')}>
            <select value={form.assigned_to} onChange={set('assigned_to')} className={inputClass}>
              <option value="">{t('Anyone')}</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              {members.map((p) => <option key={`m${p.id}`} value={`m:${p.id}`}>{p.name}</option>)}
            </select>
          </Field>
        )}
      </div>
      {form.kind === 'chore' && takers.length >= 2 && (
        <fieldset className="space-y-1 rounded-lg bg-life-50 p-3 dark:bg-life-700" data-turns>
          <legend className="text-sm font-medium text-gray-700 dark:text-life-100">{t('Take turns')}</legend>
          <p className="text-xs text-gray-500 dark:text-life-300">{t("Check two or more, in order. It goes to the next person only when it's done.")}</p>
          <p className="text-xs text-gray-500 dark:text-life-300">{t('Other adults here can see its name and order, and change whose turn it is.')}</p>
          <div className="flex flex-wrap gap-x-4">
            {takers.map((p) => (
              <label key={p.key} className="min-h-11 flex items-center gap-2 text-sm text-gray-700 dark:text-life-100">
                <input type="checkbox" checked={form.turns.includes(p.key)} onChange={(e) => setForm({ ...form, turns: e.target.checked ? [...form.turns, p.key] : form.turns.filter((k) => k !== p.key) })} className="h-5 w-5 accent-life-600" /> {p.name}
              </label>
            ))}
          </div>
          {form.turns.length >= 2 && <p className="text-xs text-gray-600 dark:text-life-200" role="status">{t('Order: {names}.', { names: form.turns.map((k) => takers.find((p) => p.key === k)?.name).filter(Boolean).join(', ') })}</p>}
        </fieldset>
      )}

      <fieldset className="space-y-2 rounded-lg bg-life-50 p-3 dark:bg-life-700">
        <legend className="sr-only">{t('How often')}</legend>
        <label className="min-h-11 flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-life-100">
          <input type="checkbox" checked={form.by_time} onChange={(e) => setForm({ ...form, by_time: e.target.checked })} className="accent-life-600" /> {t('Every')}
          <input type="number" min="1" step="1" value={form.every_n} onChange={set('every_n')} disabled={!form.by_time} aria-label={t('How many')} className={`${inputClass} !w-20`} />
          <select value={form.every_unit} onChange={set('every_unit')} disabled={!form.by_time} aria-label={t('Days, weeks, months or years')} className={`${inputClass} !w-28`}>
            {UNITS.map(([u, many]) => <option key={u} value={u}>{t(many)}</option>)}
          </select>
        </label>
        <label className="min-h-11 flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-life-100">
          <input type="checkbox" checked={form.by_reading} onChange={(e) => setForm({ ...form, by_reading: e.target.checked })} className="accent-life-600" /> {form.by_time ? t('or every') : t('Every')}
          <input type="number" min="0" step="any" value={form.every_reading} onChange={set('every_reading')} disabled={!form.by_reading} aria-label={t('How far between')} className={`${inputClass} !w-28`} />
          <input value={form.reading_unit} onChange={set('reading_unit')} disabled={!form.by_reading} list="reading-units" aria-label={t('Measured in')} placeholder={t('miles')} className={`${inputClass} !w-28`} />
          <datalist id="reading-units">{['miles', 'km', 'hours', 'cycles'].map((u) => <option key={u} value={u} />)}</datalist>
        </label>
        {form.by_time && form.by_reading && <p className="text-xs text-gray-500 dark:text-life-300">{t('Whichever comes first.')}</p>}
        {dated && (
          <label className="min-h-11 flex items-center gap-2 text-sm text-gray-700 dark:text-life-100">
            <input type="checkbox" checked={form.autopay} onChange={(e) => setForm({ ...form, autopay: e.target.checked })} className="accent-life-600" /> {t('It pays itself. You get a reminder that money is about to leave.')}
          </label>
        )}
        {making && !dated && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-life-100">
            {t('Last done')}
            <input type="date" value={form.last_day} onChange={set('last_day')} aria-label={t('Last done')} className={`${inputClass} !w-40`} />
            {form.by_reading && <input type="number" min="0" step="any" value={form.last_reading} onChange={set('last_reading')} aria-label={t('The reading then')} placeholder={t('at ({what})', { what: form.reading_unit || t('reading') })} className={`${inputClass} !w-32`} />}
            <span className="text-xs text-gray-500 dark:text-life-300">{t("Left empty: it's due now.")}</span>
          </div>
        )}
      </fieldset>

      {!dated && (
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-gray-600 dark:text-life-200">{t('Tools it needs')}</span>
          <div className="flex flex-wrap gap-1.5">
            {form.tools.map((id) => (
              <span key={id} className="inline-flex items-center gap-1 rounded-full bg-life-50 px-2.5 py-0.5 text-sm text-life-700 dark:bg-life-700 dark:text-life-100">
                {named(id)?.name ?? '…'}
                <button type="button" onClick={() => setForm({ ...form, tools: form.tools.filter((t) => t !== id) })} aria-label={t('Take {name} off', { name: named(id)?.name ?? t('it') })} className="text-gray-400 hover:text-red-600">✕</button>
              </span>
            ))}
          </div>
          <select value="" onChange={(e) => e.target.value && setForm({ ...form, tools: [...form.tools, Number(e.target.value)] })} aria-label={t('Add a tool')} className={inputClass}>
            <option value="">{t('+ Add a tool')}</option>
            {things.filter((t) => !form.tools.includes(t.id)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-gray-600 dark:text-life-200">{t('Supplies it uses up')}</span>
          {form.supplies.map((s, i) => (
            <div key={`${s.item_id}-${i}`} className="flex items-center gap-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate text-gray-800 dark:text-life-50">{named(s.item_id)?.name ?? '…'}</span>
              <input type="number" min="0" step="any" value={s.quantity} aria-label={t('How much')} placeholder={t('how much')}
                onChange={(e) => setForm({ ...form, supplies: form.supplies.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)) })} className={`${inputClass} !w-20`} />
              <input value={s.unit} aria-label={t('Unit')} placeholder={named(s.item_id)?.unit || t('unit')}
                onChange={(e) => setForm({ ...form, supplies: form.supplies.map((x, j) => (j === i ? { ...x, unit: e.target.value } : x)) })} className={`${inputClass} !w-16`} />
              <button type="button" onClick={() => setForm({ ...form, supplies: form.supplies.filter((_, j) => j !== i) })} aria-label={t('Take it off')} className="text-gray-400 hover:text-red-600">✕</button>
            </div>
          ))}
          <select value="" onChange={(e) => e.target.value && setForm({ ...form, supplies: [...form.supplies, { item_id: Number(e.target.value), quantity: 1, unit: '' }] })} aria-label={t('Add a supply')} className={inputClass}>
            <option value="">{t('+ Add a supply')}</option>
            {things.filter((t) => !form.supplies.some((s) => s.item_id === t.id)).map((t) => <option key={t.id} value={t.id}>{t.name} ({saidAmount(t.amount)})</option>)}
          </select>
        </div>
      </div>
      )}
      {!dated && <Field label={t('Steps, one per line')}><textarea rows={3} value={form.steps} onChange={set('steps')} className={inputClass} /></Field>}
      <TagPicker value={tags} onChange={setTags} />
      <Field label={t('Notes')}><textarea rows={2} value={form.note} onChange={set('note')} placeholder={dated ? t('account number, who to call, where to pay') : t('filter size, part numbers, who to call')} className={inputClass} /></Field>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={buttonClass}>{t('Save')}</button></div>
    </form>
  );
}

/** The job done: when, the reading then, how long it took, what it cost, and whether that goes into spending. */
function DoneForm({ job, onDone, replace = null }) {
  const dated = job.kind === 'bill' || job.kind === 'renewal';
  const [form, setForm] = useState({ day: toDateInput(new Date()), reading: '', minutes: '', cost: dated && job.amount_cents != null ? (job.amount_cents / 100).toFixed(2) : '', spend: dated, category_id: '', note: '' });
  const [categories, setCategories] = useState([]);
  const [members, setMembers] = useState([]);
  const [who, setWho] = useState(job.member ? String(job.member.id) : '');
  // Someone else with a sign-in who takes turns may be the one who did it.
  const others = (job.turns || []).filter((p) => p.key.startsWith('u') && !p.you);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cleared = useRef(false);
  useEffect(() => {
    axios.get('/api/money').then(({ data }) => setCategories(data.categories || [])).catch(() => {});
    if (job.kind === 'chore' && job.mine) axios.get('/api/things/upkeep/members').then(({ data }) => setMembers(data)).catch(() => {});
  }, [job.kind, job.mine]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    const cents = form.cost.trim() === '' ? null : Math.round(Number(form.cost.replace(/[^0-9.]/g, '')) * 100);
    try {
      // Filling in a one-tap record replaces it: take the quick one back first, so there is one record for one doing.
      if (replace && !cleared.current) { await axios.delete(`/api/things/upkeep/done/${replace}`); cleared.current = true; }
      onDone((await axios.post(`/api/things/upkeep/${job.id}/done`, {
        day: form.day, reading: form.reading === '' ? null : Number(form.reading), minutes: form.minutes === '' ? null : Number(form.minutes),
        cost_cents: cents, note: form.note || null, by_member: who === '' || who.startsWith('u') ? null : Number(who), by_user: who.startsWith('u') ? Number(who.slice(1)) : null, by_me: who === '', spend: form.spend && cents ? { category_id: form.category_id === '' ? null : Number(form.category_id) } : null,
      })).data);
    } catch (err) { setError(errorMessage(err, t("That didn't save. Try again."))); setBusy(false); }
  };
  const gather = [...job.tools.map((t) => `${t.name}${t.place ? ` (${t.place})` : ''}`), ...job.supplies.map((s) => `${saidAmount(s.amount)} ${s.name}`)];
  return (
    <form onSubmit={submit} className="space-y-3">
      {members.length + others.length > 0 && (
        <Field label={t('Who did it')}>
          <select value={who} onChange={(e) => setWho(e.target.value)} className={inputClass}>
            <option value="">{t('Me')}</option>
            {others.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
            {members.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
      )}
      {gather.length > 0 && <p className="text-xs text-gray-600 dark:text-life-200">{t('Each tool notes this use. Supplies come out of what you have.')} {gather.join(' · ')}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('When')}><input type="date" required value={form.day} onChange={set('day')} className={inputClass} /></Field>
        {dated ? null : job.every_reading
          ? <Field label={t('{what} then', { what: job.reading_unit ? saidUnit(job.reading_unit)[0].toUpperCase() + saidUnit(job.reading_unit).slice(1) : t('Reading') })}><input type="number" min="0" step="any" value={form.reading} onChange={set('reading')} placeholder={job.due.latest_reading !== null ? t('last {n}', { n: number(job.due.latest_reading) }) : ''} className={inputClass} /></Field>
          : <Field label={t('Minutes it took')}><input type="number" min="0" step="1" value={form.minutes} onChange={set('minutes')} className={inputClass} /></Field>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={dated ? t('How much') : t('What it cost')}><input inputMode="decimal" value={form.cost} onChange={set('cost')} placeholder="0.00" className={inputClass} /></Field>
        {!dated && job.every_reading && <Field label={t('Minutes it took')}><input type="number" min="0" step="1" value={form.minutes} onChange={set('minutes')} className={inputClass} /></Field>}
      </div>
      {form.cost.trim() !== '' && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-life-100">
          <label className="min-h-11 flex items-center gap-2"><input type="checkbox" checked={form.spend} onChange={(e) => setForm({ ...form, spend: e.target.checked })} className="accent-life-600" /> {t("Put it in this month's spending")}</label>
          {form.spend && (
            <select value={form.category_id} onChange={set('category_id')} aria-label={t('Spending category')} className={`${inputClass} !w-auto`}>
              <option value="">{t('No category')}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
        </div>
      )}
      <Field label={t('A note')}><input value={form.note} onChange={set('note')} placeholder={t('what was found, the part used')} className={inputClass} /></Field>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end"><button type="submit" disabled={busy} className={buttonClass}>{busy ? t('Keeping it…') : doneWord(job)}</button></div>
    </form>
  );
}

/** A reading taken without doing the job: the car's miles today. */
function ReadingForm({ job, onDone }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { onDone((await axios.post(`/api/things/upkeep/${job.id}/reading`, { value: Number(value) })).data); } catch (err) { setError(errorMessage(err, t("That didn't save. Try again."))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={job.item ? t('{what} today, on {name}', { what: saidUnit(job.reading_unit) || t('Reading'), name: job.item.name }) : t('{what} today', { what: saidUnit(job.reading_unit) || t('Reading') })}>
        <input type="number" required min="0" step="any" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={job.due.latest_reading !== null ? t('last {n}', { n: number(job.due.latest_reading) }) : ''} className={inputClass} />
      </Field>
      {job.item && <p className="text-xs text-gray-500 dark:text-life-300">{t('Every job for {name} goes by this reading.', { name: job.item.name })}</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={buttonClass}>{t('Keep it')}</button></div>
    </form>
  );
}

/** Who does chores without a sign-in of their own (children, mostly), and what a point is worth. */
function Family({ members, setMembers, pointCents, onPoints }) {
  const [name, setName] = useState('');
  const [worth, setWorth] = useState(pointCents ? (pointCents / 100).toFixed(2) : '');
  const [error, setError] = useState('');
  const add = async (e) => {
    e.preventDefault();
    setError('');
    try { setMembers((await axios.post('/api/things/upkeep/members', { name })).data); setName(''); } catch (err) { setError(errorMessage(err, t("They weren't added. Try again."))); }
  };
  const remove = async (m) => {
    if (!window.confirm(t("Take {name} out of the household? What they did stays in each chore's history.", { name: m.name }))) return;
    setError('');
    try { setMembers((await axios.delete(`/api/things/upkeep/members/${m.id}`)).data); } catch (err) { setError(errorMessage(err, t("They weren't taken out. Try again."))); }
  };
  const saveWorth = async () => {
    const cents = worth.trim() === '' ? null : Math.round(Number(worth.replace(/[^0-9.]/g, '')) * 100);
    if (cents !== null && Number.isNaN(cents)) { setError(t('Use a number, like 0.50.')); return; }
    setError('');
    try { onPoints((await axios.put('/api/things/upkeep/points', { cents })).data); } catch (err) { setError(errorMessage(err, t("That didn't save. Try again."))); }
  };
  return (
    <div className="mt-3 space-y-2 border-t border-life-50 pt-3 dark:border-life-700" data-family>
      <h3 className="text-xs font-medium text-gray-600 dark:text-life-200">{t('Chores for people without a sign-in')}</h3>
      {members.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={t('In the household')}>
          {members.map((m) => (
            <li key={m.id} className="inline-flex items-center gap-1 rounded-full bg-life-50 px-2.5 py-0.5 text-sm text-life-700 dark:bg-life-700 dark:text-life-100">
              {m.name}<button type="button" onClick={() => remove(m)} aria-label={t('Take {name} out', { name: m.name })} className="text-gray-400 hover:text-red-600">✕</button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label={t('Their name')} placeholder={t("A child's name")} className={`${inputClass} !w-44`} />
        <button type="submit" disabled={!name.trim()} className={quietButtonClass}>{t('Add')}</button>
      </form>
      <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-life-100">
        <label className="flex items-center gap-2">{t('A point is worth')}
          <input inputMode="decimal" value={worth} onChange={(e) => setWorth(e.target.value)} onBlur={saveWorth} aria-label={t('What a point is worth')} placeholder="0.00" className={`${inputClass} !w-24`} />
        </label>
        <span className="text-xs text-gray-500 dark:text-life-300">{t('Left empty: points only.')}</span>
      </div>
      <Link to="/things/upkeep/chart" className="inline-flex min-h-[44px] items-center text-sm text-life-700 underline dark:text-life-100">{t('Print a chore chart')}</Link>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </div>
  );
}

/** Dollars and cents from whole cents, with no arithmetic on fractions. */
const centsText = (cents) => `$${Math.floor(cents / 100).toLocaleString(dateLocale())}.${String(cents % 100).padStart(2, '0')}`;
const pointsText = (n) => plural(n, '{n} point', '{n} points');
const PERIODS = [['this_week', t('This week')], ['last_week', t('Last week')], ['this_month', t('This month')], ['last_month', t('Last month')], ['custom', t('A range of days')]];
/** The day the week starts on, kept on this device by the chore chart. */
const weekStartsOn = () => { try { return localStorage.getItem('lifeis.weekStartsOn') === 'monday' ? 'monday' : 'sunday'; } catch { return 'sunday'; } };

/**
 * What each child has earned in a period, in points and dollars, and what is still to pay. "Mark as paid"
 * records the day they were paid up to, so the next tally starts after it.
 */
function Allowance({ scores, members }) {
  const [period, setPeriod] = useState('this_week');
  const [from, setFrom] = useState(() => toDateInput(new Date(Date.now() - 6 * 86400000)));
  const [to, setTo] = useState(() => toDateInput(new Date()));
  const [data, setData] = useState(null);
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const [stamp, setStamp] = useState(0);
  useEffect(() => {
    let live = true;
    const params = { period, start_on: weekStartsOn(), ...(period === 'custom' ? { from, to } : {}) };
    axios.get('/api/things/upkeep/allowance', { params }).then(({ data: d }) => { if (live) { setData(d); setError(''); } }).catch((err) => { if (live) setError(errorMessage(err, t("The totals didn't load. Try again."))); });
    return () => { live = false; };
  }, [period, from, to, scores, members.length, stamp]);
  const pay = async (p) => {
    const text = p.owing_cents !== null ? t('{name}: {points}, {amount}, through {day}', { name: p.name, points: pointsText(p.owing_points), amount: centsText(p.owing_cents), day: dayText(p.pay_through) }) : t('{name}: {points}, through {day}', { name: p.name, points: pointsText(p.owing_points), day: dayText(p.pay_through) });
    if (!window.confirm(t('Mark as paid? {text}', { text }))) return;
    setSaid(''); setError('');
    try { await axios.post('/api/things/upkeep/allowance/paid', { member_id: p.id, through: p.pay_through }); setSaid(t('{name} is marked as paid through {day}.', { name: p.name, day: dayText(p.pay_through) })); setStamp((n) => n + 1); } catch (err) { setError(errorMessage(err, t("That wasn't marked as paid. Try again."))); }
  };
  const undo = async (h) => {
    if (!window.confirm(t('Undo the payment to {name} through {day}?', { name: h.name, day: dayText(h.through) }))) return;
    setSaid(''); setError('');
    try { await axios.delete(`/api/things/upkeep/allowance/paid/${h.id}`); setSaid(t('That payment is undone.')); setStamp((n) => n + 1); } catch (err) { setError(errorMessage(err, t("That payment wasn't undone. Try again."))); }
  };
  const worth = data?.point_cents ?? null;
  const lastFor = new Set();
  return (
    <section className={`${cardClass} space-y-3`} aria-label={t('Allowance')} data-allowance>
      <div className="flex flex-wrap items-end gap-2">
        <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">{t('Allowance')}</h2>
        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-life-100">{t('Period')}
          <select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label={t('Period')} className={`${inputClass} !w-auto min-h-[44px]`}>
            {PERIODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      {period === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-life-100">
          <label className="flex items-center gap-2">{t('From')} <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label={t('From')} className={`${inputClass} !w-40 min-h-[44px]`} /></label>
          <label className="flex items-center gap-2">{t('to')} <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label={t('To')} className={`${inputClass} !w-40 min-h-[44px]`} /></label>
        </div>
      )}
      {data && (
        <>
          <p className="text-xs text-gray-500 dark:text-life-300" data-range>{t('{from} to {to}', { from: dayText(data.from), to: dayText(data.to) })}{worth ? ` · ${t('a point is worth {amount}', { amount: centsText(worth) })}` : ` · ${t('points have no dollar value yet: set what a point is worth above')}`}</p>
          <ul className="divide-y divide-life-50 dark:divide-life-700" aria-label={t('What each child earned')}>
            {data.people.map((p) => (
              <li key={p.id} className="space-y-1 py-2" data-child={p.name}>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="mr-auto font-medium text-gray-800 dark:text-life-50">{p.name}</span>
                  <span className="text-sm font-semibold text-life-700 dark:text-life-100" data-earned>{pointsText(p.points)}{p.cents !== null ? ` = ${centsText(p.cents)}` : ''}</span>
                </div>
                <p className="text-xs text-gray-500 dark:text-life-300">
                  {p.paid_through ? t('Paid through {day}', { day: dayText(p.paid_through) }) : t('Not paid yet')}{p.paid_points > 0 ? ` · ${p.paid_cents !== null ? t('{points} ({amount}) of this is paid', { points: pointsText(p.paid_points), amount: centsText(p.paid_cents) }) : t('{points} of this is paid', { points: pointsText(p.paid_points) })}` : ''}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-auto text-sm text-gray-800 dark:text-life-50" data-owing>{p.owing_points > 0 ? rich(t('Still to pay: {amount}'), { amount: <span className="font-semibold">{pointsText(p.owing_points)}{p.owing_cents !== null ? ` = ${centsText(p.owing_cents)}` : ''}</span> }) : t('Nothing to pay')}</span>
                  {p.owing_points > 0 && <button type="button" onClick={() => pay(p)} aria-label={t('Mark {name} as paid through {day}', { name: p.name, day: dayText(p.pay_through) })} className={`${buttonClass} min-h-[44px]`}>{t('Mark as paid')}</button>}
                </div>
              </li>
            ))}
          </ul>
          {data.history.length > 0 && (
            <div>
              <h3 className="text-xs font-medium text-gray-600 dark:text-life-200">{t('Paid')}</h3>
              <ul className="space-y-0.5" aria-label={t('Payments')}>
                {data.history.map((h, i) => {
                  const newest = !lastFor.has(h.id) && lastFor.add(h.id);
                  return (
                    <li key={`${h.id}-${h.through}-${i}`} className="flex flex-wrap items-center gap-x-2 text-sm text-gray-700 dark:text-life-100">
                      <span className="mr-auto min-w-0">{h.cents !== null ? t('{name} was paid {amount} for {points}, through {day} (on {on}).', { name: h.name, amount: centsText(h.cents), points: pointsText(h.points), day: dayText(h.through), on: dayText(h.on) }) : t('{name} was paid {points}, through {day} (on {on}).', { name: h.name, points: pointsText(h.points), day: dayText(h.through), on: dayText(h.on) })}</span>
                      {newest && <button type="button" onClick={() => undo(h)} aria-label={t('Undo the payment to {name} through {day}', { name: h.name, day: dayText(h.through) })} className="min-h-[44px] px-2 text-xs text-gray-500 underline hover:text-red-600">{t('Undo')}</button>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}
      {said && <p className="text-sm text-life-700 dark:text-life-100" role="status">{said}</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </section>
  );
}

/** The note to the landlord: what is wrong, since when, and the place. One tap copies it, or opens the phone's own share sheet. Life Is keeps a copy of the note and the day it was asked. Nothing is sent from here. */
function AskForm({ job, onDone, onClose }) {
  const [form, setForm] = useState({ what: job.note || job.name, since: '', place: job.item?.place || job.item?.name || '' });
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [kept, setKept] = useState(false);
  const [state, setState] = useState('');                       // '', 'copied' or 'manual'
  const box = useRef(null);
  const set = (k) => (e) => { setForm({ ...form, [k]: e.target.value }); setKept(false); };
  useEffect(() => {
    let live = true;
    const body = { what: form.what || null, since: form.since || null, place: form.place || null };
    axios.post(`/api/things/renting/jobs/${job.id}/preview`, body).then(({ data }) => { if (live) { setText(data.text); setError(''); } }).catch((err) => { if (live) setError(errorMessage(err, t("The note didn't load. Try again."))); });
    return () => { live = false; };
  }, [form, job.id]);
  /** Keeping the note is what marks the landlord as asked. It is kept once for each tap on Copy or Share. */
  const keep = async () => {
    const { data } = await axios.post(`/api/things/renting/jobs/${job.id}/ask`, { what: form.what || null, since: form.since || null, place: form.place || null });
    setKept(true);
    onDone(data);
    return data.note.body;
  };
  const copy = async () => {
    setError('');
    try {
      const body = kept ? text : await keep();
      try { await navigator.clipboard.writeText(body); setState('copied'); } catch { box.current?.select(); setState('manual'); }
    } catch (err) { setError(errorMessage(err, t("The note didn't save. Try again."))); }
  };
  const share = async () => {
    setError('');
    try {
      const body = kept ? text : await keep();
      await navigator.share({ title: job.name, text: body });
    } catch (err) { if (err?.name !== 'AbortError') setError(errorMessage(err, t("Sharing didn't open. Try again."))); }
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500 dark:text-life-300">{t('Life Is writes the note. You send it yourself. Nothing is sent from here.')}</p>
      <Field label={t('What is wrong')}><textarea rows={3} value={form.what} onChange={set('what')} className={inputClass} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Since when')}><input type="date" value={form.since} onChange={set('since')} className={inputClass} /></Field>
        <Field label={t('The place')}><input value={form.place} onChange={set('place')} placeholder={t('Kitchen sink')} className={inputClass} /></Field>
      </div>
      <Field label={t('The note')}><textarea ref={box} readOnly rows={7} value={text} aria-label={t('The note')} className={`${inputClass} font-mono text-xs`} /></Field>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <p role="status" className="text-sm text-life-700 dark:text-life-100">{state === 'copied' ? t('Copied. A copy is kept with today\'s date.') : state === 'manual' ? t('Press Ctrl+C to copy. A copy is kept with today\'s date.') : kept ? t('A copy is kept with today\'s date.') : ''}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onClose} className={`${quietButtonClass} min-h-[44px]`}>{t('Close')}</button>
        {typeof navigator !== 'undefined' && navigator.share && <button type="button" onClick={share} className={`${quietButtonClass} min-h-[44px]`}>{t('Share')}</button>}
        <button type="button" onClick={copy} className={`${buttonClass} min-h-[44px]`}>{t('Copy the note')}</button>
      </div>
    </div>
  );
}

/** The notes written for this job, newest first, each with its date and a Copy button. */
function LandlordNotes({ job }) {
  const [notes, setNotes] = useState(null);
  useEffect(() => { axios.get(`/api/things/renting/jobs/${job.id}/notes`).then(({ data }) => setNotes(data)).catch(() => setNotes([])); }, [job.id, job.asked_on, job.fixed_on]);
  if (!notes?.length) return null;
  return (
    <section className={cardClass} aria-label={t('Notes to the landlord')}>
      <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Notes to the landlord')}</h2>
      <ul className="divide-y divide-life-50 dark:divide-life-700">
        {notes.map((n) => (
          <li key={n.id} className="flex flex-wrap items-start gap-2 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-gray-600 dark:text-life-200">{dayText(n.day)}</p>
              <p className="whitespace-pre-line break-words text-sm text-gray-800 dark:text-life-50"><NoteText of={n.body} /></p>
            </div>
            <CopyButton text={n.body} what={t('the note of {day}', { day: n.day })} />
          </li>
        ))}
      </ul>
    </section>
  );
}
