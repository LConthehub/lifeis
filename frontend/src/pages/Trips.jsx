import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import SubChips, { PLAN_CHIPS } from '../components/SubChips';
import Icon from '../components/Icon';
import { money } from '../components/Budget';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, fromDateInput, toDateInput } from '../components/ui';
import { Heading, Hint, Remove, Tick } from './Holidays';
import { dateLocale, plural, t, tIn, said as sayIt } from '../lang.js';
import { saidTripWords } from '../saidLines.js';
import { saidAmount } from '../saidThings.js';
import { rich } from '../components/Rich';

const API = '/api/plans/trips';
const field = `${inputClass} min-h-[44px]`;
const button = `${buttonClass} min-h-[44px]`;
const quiet = `${quietButtonClass} min-h-[44px]`;
const PARTS = [['camping', t('Camping')], ['fishing', t('Fishing')], ['hunting', t('Hunting')]];
const FISHING_KINDS = ['Rods and reels', 'Lures and hooks', 'Fishing line', 'Other fishing gear'];
const AFTER = [['', t('Nothing')], ['dry', t('Dry it')], ['clean', t('Clean it')], ['repair', t('Repair it (to Upkeep)')], ['replace', t('Replace it (to the grocery list)')]];
const dayText = (day, long = false) => fromDateInput(day).toLocaleDateString(dateLocale(), long ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short', year: 'numeric' });
const dollars = (cents) => (cents === null || cents === undefined ? '' : (cents / 100).toFixed(2));
const cents = (text) => (String(text).trim() === '' ? null : Math.round(Number(text) * 100));
const numberOrNull = (text) => (String(text).trim() === '' ? null : Number(text));
const partWord = (parts) => parts.map((p) => PARTS.find(([k]) => k === p)[1]).join(', ');

// ==================== the list of trips ====================

/** Outdoor trips: one trip that comes back each year. Only the ones you add. */
export default function TripsPage() {
  const [list, setList] = useState(null);
  const [shared, setShared] = useState([]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const navigate = useNavigate();
  const load = useCallback(() => {
    axios.get(API).then(({ data }) => setList(data)).catch(() => setList([]));
    axios.get(`${API}/shared`).then(({ data }) => setShared(data)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!list) return null;
  const removeTrip = async (trip) => {
    if (!window.confirm(t('Stop keeping {name}? Each of its years stays as a plan, to look back on.', { name: trip.name }))) return;
    await axios.delete(`${API}/${trip.id}`).catch(() => {});
    setEditing(null);
    load();
  };
  const open = (trip) => navigate(trip.years[0] ? `/plans/${trip.years[0].plan_id}` : '/plans');
  return (
    <div className="space-y-5">
      <SubChips items={PLAN_CHIPS} label="Plans, holidays and trips" />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Outdoor trips')}</h1>
        <button type="button" onClick={() => setAdding(true)} className={button}>{t('+ Add a trip')}</button>
      </div>
      {list.length === 0 && (
        <div className={`${cardClass} text-sm text-gray-600 dark:text-life-100`}>
          {t("An outdoor trip is a plan that comes back each year, and each year opens as a plan. Turn on the parts you need: camping, fishing, hunting. Each year starts from last year's: the bring list, the menu, the seasons and your notes. Places are only words. Nothing is looked up on a map or sent anywhere.")}
        </div>
      )}
      <ul className="grid gap-3 sm:grid-cols-2">
        {list.map((trip) => (
          <li key={trip.id} className={`${cardClass} flex h-full flex-col gap-1`}>
            <button type="button" onClick={() => open(trip)} className="flex min-h-[44px] w-full flex-col gap-1 text-left" aria-label={t('Open {name}', { name: trip.name })}>
              <span className="flex items-center gap-2 font-medium text-life-800 dark:text-life-50"><Icon of="trip" /> {trip.name}</span>
              <span className="text-xs text-gray-500 dark:text-life-300">
                {[trip.parts.length ? partWord(trip.parts) : t('A plain trip'), trip.latest ? dayText(trip.latest.day) : null, trip.years.length > 1 ? t('{n} years kept', { n: trip.years.length }) : null, trip.private ? t('private') : null].filter(Boolean).join(' · ')}
              </span>
              {trip.next && <span className="text-sm text-gray-700 dark:text-life-100">{sayIt(trip.next)}</span>}
            </button>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setEditing(trip)} className={quiet} aria-label={t('Change {name}', { name: trip.name })}>{t('Change')}</button>
              {trip.parts.includes('fishing') && trip.years[0] && <Link to={`/plans/trips/${trip.id}/catches/${trip.years[0].plan_id}`} className={`${quiet} inline-flex items-center`}>{t('Catch log')}</Link>}
            </div>
          </li>
        ))}
      </ul>
      {shared.length > 0 && (
        <section className={`${cardClass} space-y-2`} aria-label={t('Shared with you')}>
          <Heading icon="guests">{t('Shared with you')}</Heading>
          <Hint>{t('Trips other people in the house have left shared: the name, the days and what was caught.')}</Hint>
          <ul className="divide-y divide-life-100 dark:divide-life-700">
            {shared.map((s) => (
              <li key={s.trip_id} className="py-2 text-sm text-gray-800 dark:text-life-50">
                <span className="font-medium">{s.name}</span> <span className="text-xs text-gray-500 dark:text-life-300">· {s.who} · {s.last_day !== s.first_day ? t('{from} to {to}', { from: dayText(s.first_day), to: dayText(s.last_day) }) : dayText(s.first_day)}</span>
                {s.catches.length > 0 && <span className="block text-xs text-gray-600 dark:text-life-200">{t('Caught: {list}', { list: s.catches.map((c) => (c.length_inches ? t('{fish} {n} in', { fish: c.fish, n: c.length_inches }) : c.fish)).join(', ') })}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {adding && (
        <Modal title={t('Add a trip')} onClose={() => setAdding(false)}>
          <TripForm onDone={(trip) => { setAdding(false); open(trip); }} />
        </Modal>
      )}
      {editing && (
        <Modal title={t('Change {name}', { name: editing.name })} onClose={() => setEditing(null)}>
          <TripForm trip={editing} onDone={() => { setEditing(null); load(); }} />
          <p className="pt-3 text-sm text-gray-600 dark:text-life-100">{t("What the trip's plan shows follows the parts you turn on. Turning one off leaves what is in it.")}</p>
          <p className="pt-2"><button type="button" onClick={() => removeTrip(editing)} className="min-h-[44px] text-sm text-red-700 hover:underline dark:text-red-300">{t('Stop keeping this trip')}</button></p>
        </Modal>
      )}
    </div>
  );
}

/** A trip's name, the parts turned on and whether it is private. A new trip also asks for its days. */
function TripForm({ trip, onDone }) {
  const [form, setForm] = useState({ name: trip?.name ?? '', parts: trip?.parts ?? ['camping'], private: trip?.private ?? false, day: toDateInput(new Date()), end_day: '' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const toggle = (p) => setForm({ ...form, parts: form.parts.includes(p) ? form.parts.filter((x) => x !== p) : [...form.parts, p] });
  const submit = async (e) => {
    e.preventDefault();
    try {
      const body = { name: form.name, parts: form.parts, private: form.private };
      if (!trip) { body.day = form.day; if (form.end_day) body.end_day = form.end_day; }
      const { data } = trip ? await axios.put(`${API}/${trip.id}`, body) : await axios.post(API, body);
      onDone(data);
    } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('Name *')}><input required autoFocus value={form.name} onChange={set('name')} placeholder={t('e.g. Lake weekend')} className={field} /></Field>
      <fieldset className="space-y-1">
        <legend className="text-xs font-medium text-gray-600 dark:text-life-200">{t('Parts to turn on')}</legend>
        {PARTS.map(([key, word]) => <Tick key={key} checked={form.parts.includes(key)} onChange={() => toggle(key)} label={word}>{word}</Tick>)}
        <Hint>{t('Another kind of trip, a hike or a boat day, can leave them all off and use the plain trip for now.')}</Hint>
      </fieldset>
      {!trip && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('First day')}><input type="date" required value={form.day} onChange={set('day')} className={field} /></Field>
          <Field label={t('Last day')}><input type="date" value={form.end_day} min={form.day} onChange={set('end_day')} className={field} /></Field>
        </div>
      )}
      <div>
        <Tick checked={form.private} onChange={(v) => setForm({ ...form, private: v })} label={t('Keep this trip private')}>{t('Keep this trip private')}</Tick>
        <Hint>{t('Left shared, the people in your house see its name, its days and what was caught. Hunting is never shown to anyone.')}</Hint>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end"><button type="submit" className={button}>{trip ? t('Save') : t('Add it')}</button></div>
    </form>
  );
}

// ==================== one trip's year, now a plan ====================

/** A trip's address, old or new, leads to its year's plan page. */
export function TripPage() {
  const { id, planId } = useParams();
  if (planId) return <Navigate to={`/plans/${planId}`} replace />;
  return <TripStart key={id} id={id} />;
}

function TripStart({ id }) {
  const [trip, setTrip] = useState(undefined);
  useEffect(() => { axios.get(`${API}/${id}`).then(({ data }) => setTrip(data)).catch(() => setTrip(null)); }, [id]);
  if (trip === undefined) return null;
  if (trip === null) return <p className="text-sm text-gray-500 dark:text-life-300">{t("That trip isn't here anymore. It may have been deleted.")} <Link to="/plans/trips" className="underline">{t('All trips')}</Link></p>;
  const wanted = trip.years.find((y) => y.day >= toDateInput(new Date()))?.plan_id ?? trip.latest?.plan_id;
  if (wanted) return <Navigate to={`/plans/${wanted}`} replace />;
  return <p className="text-sm text-gray-600 dark:text-life-100">{t('This trip has no year yet.')} <Link to="/plans/trips" className="underline">{t('All trips')}</Link></p>;
}

/** The catch log of a fishing trip: it stays here, with a link to it from the trip's plan page. */
export function CatchLogPage() {
  const { id, planId } = useParams();
  const [year, setYear] = useState(undefined);
  const [options, setOptions] = useState({ things: [] });
  const [error, setError] = useState('');
  const load = useCallback(() => { axios.get(`${API}/years/${planId}`).then(({ data }) => setYear(data)).catch(() => setYear(null)); }, [planId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { axios.get(`${API}/options`).then(({ data }) => setOptions(data)).catch(() => {}); }, [planId]);
  if (year === undefined) return null;
  if (year === null || String(year.trip.id) !== String(id)) return <p className="text-sm text-gray-500 dark:text-life-300">{t("That trip isn't here anymore. It may have been deleted.")} <Link to="/plans/trips" className="underline">{t('All trips')}</Link></p>;
  const act = async (work) => {
    setError('');
    try { const done = await work(); if (done?.data?.plan_id) { setYear(done.data); return done.data; } await load(); } catch (err) { setError(errorMessage(err, t("Couldn't do that"))); }
    return null;
  };
  const put = (path, body) => act(() => axios.put(`${API}/${path}`, body));
  const post = (path, body) => act(() => axios.post(`${API}/${path}`, body));
  const del = (path) => act(() => axios.delete(`${API}/${path}`));
  return (
    <div className="space-y-4">
      <Link to={`/plans/${planId}`} className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">← {year.trip.name} {year.year}</Link>
      <h1 className="text-2xl font-semibold text-life-800 dark:text-life-50">{t('Catch log')}</h1>
      <nav aria-label={t('Years')} className="flex flex-wrap gap-1.5">
        {year.trip.years.map((y) => (
          <Link key={y.plan_id} to={`/plans/trips/${id}/catches/${y.plan_id}`} aria-current={y.plan_id === year.plan_id ? 'page' : undefined}
            className={`flex min-h-[44px] items-center rounded-full px-3 text-sm ${y.plan_id === year.plan_id ? 'bg-life-600 text-white' : 'bg-life-50 text-life-700 hover:bg-life-100 dark:bg-life-700 dark:text-life-50'}`}>{y.year}</Link>
        ))}
      </nav>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {year.trip.parts.includes('fishing') ? (
        <>
          <Catches year={year} options={options} post={post} put={put} del={del} />
          {year.worked.length > 0 && <Worked year={year} />}
        </>
      ) : <p className="text-sm text-gray-600 dark:text-life-100">{rich(t('Turn on fishing for this trip to keep a catch log. {trips}'), { trips: <Link to="/plans/trips" className="underline">{t('Trips')}</Link> })}</p>}
    </div>
  );
}

/** When the last year is over: start the next from it, on the same days a year on unless the person changes them. */
export function TripNextYear({ year, start }) {
  const [day, setDay] = useState(`${Number(year.day.slice(0, 4)) + 1}${year.day.slice(4)}`);
  const [end, setEnd] = useState('');
  return (
    <section className={`${cardClass} space-y-2`} aria-label={t('Plan next year')}>
      <Heading icon="plan">{t("Plan next year's trip")}</Heading>
      <Hint>{t("Starts from this year's: the same bring list with nothing packed, the menu on new days, the seasons a year on, and your notes.")}</Hint>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('First day')}><input type="date" value={day} onChange={(e) => setDay(e.target.value)} className={field} /></Field>
        <Field label={t('Last day (blank: as long as this year)')}><input type="date" value={end} min={day} onChange={(e) => setEnd(e.target.value)} className={field} /></Field>
      </div>
      <button type="button" onClick={() => start({ day, ...(end ? { end_day: end } : {}) })} className={button}>{t("Start next year's trip")}</button>
    </section>
  );
}

/** The water, in words, and a budget for the trip. */
export function TripBasics({ year, put }) {
  const save = (patch) => put(`years/${year.plan_id}`, patch);
  return (
    <section className={`${cardClass} space-y-3`} aria-label={t('The trip')}>
      <Heading icon="plan">{t('The trip')}</Heading>
      <div className="grid grid-cols-2 gap-3">
        {year.trip.parts.includes('fishing') && (
          <Field label={t('The water, in words')}><input key={year.water ?? 'none'} defaultValue={year.water ?? ''} placeholder={t('Lake name, river, pond')} onBlur={(e) => (e.target.value || null) !== year.water && save({ water: e.target.value || null })} className={field} /></Field>
        )}
        <Field label={t('Budget')}><input type="number" min="0" step="0.01" key={year.budget_cents ?? 'none'} defaultValue={dollars(year.budget_cents)} placeholder={t('none')} onBlur={(e) => cents(e.target.value) !== year.budget_cents && save({ budget_cents: cents(e.target.value) })} className={field} /></Field>
      </div>
      <Hint>{t('The trip shows on your calendar by its name and days. Places are only words here: nothing is looked up or sent.')}</Hint>
    </section>
  );
}

/** What each license says about the trip's days. Also shown on a plan that is not a trip's year. */
export function Licenses({ year }) {
  return (
    <section className={`${cardClass} space-y-1`} aria-label={t('License check')}>
      <Heading icon="warranty">{t('License check')}</Heading>
      <ul className="space-y-1">
        {year.checks.licenses.map((l) => (
          <li key={l.part} className={`text-sm ${l.ok ? 'text-gray-800 dark:text-life-50' : 'text-red-700 dark:text-red-300'}`}>{l.ok ? '✓ ' : '! '}{saidTripWords(l.words)}</li>
        ))}
      </ul>
      <Link to="/things/licenses" className="inline-flex min-h-[44px] items-center text-xs text-life-600 hover:underline dark:text-life-200">{t('Licenses →')}</Link>
    </section>
  );
}

/** The site booking, typed in. It shows on the calendar. */
export function Booking({ year, put }) {
  const b = year.booking;
  const save = (patch) => put(`years/${year.plan_id}`, patch);
  const text = (name, label, placeholder) => (
    <Field label={label}><input key={b[name] ?? 'none'} defaultValue={b[name] ?? ''} placeholder={placeholder} onBlur={(e) => (e.target.value || null) !== b[name] && save({ [name]: e.target.value || null })} className={field} /></Field>
  );
  const date = (name, label) => (
    <Field label={label}><input type="date" key={b[name] ?? 'none'} defaultValue={b[name] ?? ''} onBlur={(e) => (e.target.value || null) !== b[name] && save({ [name]: e.target.value || null })} className={field} /></Field>
  );
  return (
    <section className={`${cardClass} space-y-3`} aria-label={t('Campsite booking')}>
      <Heading icon="place">{t('Campsite booking')}</Heading>
      <div className="grid grid-cols-2 gap-3">
        {text('campground', t('Campground'), t('Name'))}
        {text('site', t('Site'), t('e.g. 14'))}
        {text('confirmation', t('Confirmation number'), '')}
        <span />
        {date('check_in', t('Check-in'))}
        {date('check_out', t('Check-out'))}
      </div>
      <Hint>{t('Typed in by you. Check-in and check-out show on the calendar. Next year remembers the campground and site, not the confirmation number.')}</Hint>
    </section>
  );
}

/** The bring list: pack it, then see what came back and what each piece needs. */
export function BringList({ year, options, post, put, del }) {
  const parts = year.trip.parts;
  const [part, setPart] = useState(parts[0] ?? 'camping');
  const [pick, setPick] = useState('');
  const [label, setLabel] = useState('');
  const [quantity, setQuantity] = useState('');
  const [caliber, setCaliber] = useState('');
  const [said, setSaid] = useState('');
  if (parts.length === 0) return null;
  const onList = new Set(year.gear.filter((g) => g.part === part).map((g) => g.thing_id));
  const packed = year.gear.filter((g) => g.packed).length;
  const add = async (e) => {
    e.preventDefault();
    if (!pick && !label.trim()) return;
    await post(`years/${year.plan_id}/gear`, { part, ...(pick ? { thing_id: Number(pick) } : {}), ...(label.trim() ? { label } : {}), ...(quantity ? { quantity: Number(quantity) } : {}), ...(part === 'hunting' && caliber ? { caliber } : {}) });
    setPick(''); setLabel(''); setQuantity(''); setCaliber('');
  };
  const fill = async (p) => {
    const done = await post(`years/${year.plan_id}/fill-gear`, { part: p });
    setSaid(done ? (done.added === 0 ? t('Nothing new to add: all your gear of that kind is on the list.') : t('Added {n}.', { n: done.added })) : '');
  };
  return (
    <section className={`${cardClass} space-y-2`} aria-label={t('Bring list')}>
      <Heading icon="bring" aside={year.gear.length > 0 ? <span className="text-xs text-gray-500 dark:text-life-300">{t('{done} of {total} packed', { done: packed, total: year.gear.length })}</span> : null}>{t('Bring list')}</Heading>
      {year.gear.length === 0 && <Hint>{t('Start from your gear, or add things one at a time. Next year starts from this list with nothing packed.')}</Hint>}
      {parts.map((p) => {
        const rows = year.gear.filter((g) => g.part === p);
        return (
          <div key={p} className="space-y-1">
            {parts.length > 1 && <h3 className="text-xs font-semibold text-life-700 first-letter:uppercase dark:text-life-200">{PARTS.find(([k]) => k === p)[1]}</h3>}
            <ul className="divide-y divide-life-100 dark:divide-life-700">
              {rows.map((g) => (
                <li key={g.id} className="flex items-center gap-1">
                  <Tick checked={g.packed} label={t('{label} is packed', { label: g.label })} onChange={(v) => put(`gear/${g.id}`, { packed: v })}>
                    <span className={g.packed ? 'text-gray-400 line-through' : ''}>
                      {g.label}{g.quantity ? ` × ${g.quantity}` : ''}{g.caliber ? ` (${g.caliber})` : ''}
                      {g.low && <span className="ml-2 rounded bg-honey-100 px-1.5 text-[11px] text-honey-700">{t('running low')}</span>}
                      {(g.have || g.place) && <span className="block text-xs text-gray-500 dark:text-life-300">{[g.have ? t('You have {have}', { have: saidAmount(g.have) }) : null, g.place ? t('kept in {place}', { place: g.place }) : null].filter(Boolean).join(' · ')}</span>}
                    </span>
                  </Tick>
                  <Remove label={t('Take {label} off the list', { label: g.label })} onClick={() => del(`gear/${g.id}`)} />
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => fill(p)} className={quiet}>{p === 'camping' ? t('Add my camping gear') : p === 'fishing' ? t('Add my fishing gear') : t('Add my hunting gear')}</button>
          </div>
        );
      })}
      {said && <p className="text-xs text-gray-600 dark:text-life-200" role="status">{said}</p>}
      <form onSubmit={add} className="space-y-2 border-t border-life-100 pt-3 dark:border-life-700">
        {parts.length > 1 && (
          <Field label={t('For which part')}><select value={part} onChange={(e) => { setPart(e.target.value); setPick(''); }} className={field}>{parts.map((p) => <option key={p} value={p}>{PARTS.find(([k]) => k === p)[1]}</option>)}</select></Field>
        )}
        <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label={t('One of your things')} className={field}>
          <option value="">{t('One of your things…')}</option>
          {options.things.filter((thing) => !onList.has(thing.id)).map((thing) => <option key={thing.id} value={thing.id}>{thing.name} ({thing.kind})</option>)}
        </select>
        <div className="grid grid-cols-3 gap-2">
          <input value={label} onChange={(e) => setLabel(e.target.value)} aria-label={t('Something else to bring')} placeholder={t('Or something else')} className={`${field} col-span-2`} />
          <input type="number" min="0" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} aria-label={t('How many')} placeholder={t('How many')} className={field} />
        </div>
        {part === 'hunting' && <input value={caliber} onChange={(e) => setCaliber(e.target.value)} aria-label={t('Caliber, for ammunition')} placeholder={t('Caliber, if this is ammunition (.308, 12 gauge)')} className={field} />}
        <button type="submit" className={quiet}>{t('Add to the list')}</button>
      </form>
    </section>
  );
}

/** A camping trip's Food: the menu onto the grocery list, and the cooler and stove checked against what is owned. */
export function CampChecks({ year, act }) {
  const [said, setSaid] = useState('');
  const toList = async () => {
    const done = await act(() => axios.post(`${API}/years/${year.plan_id}/groceries`));
    if (done) setSaid(done.added === 0 ? t('Nothing to add: the pantry has it all, or the menu is empty.') : plural(done.added, 'Put {n} thing on the grocery list, less what the pantry has.', 'Put {n} things on the grocery list, less what the pantry has.'));
  };
  const check = year.checks.kitchen;
  return (
    <section className={`${cardClass} space-y-2`} aria-label={t('Camp menu checks')}>
      <Heading icon="meal">{t('Camp menu')}</Heading>
      <div className="space-y-2">
        <button type="button" onClick={toList} className={button}>{t('Put the menu on the grocery list')}</button>
        {said && <p className="text-sm text-gray-700 dark:text-life-100" role="status">{said}</p>}
        <Hint>{rich(t('Fills the grocery list from the meals on these days, less what the pantry has. {list}'), { list: <Link to="/groceries" className="underline">{t('Grocery list')}</Link> })}</Hint>
      </div>
      {check && (
        <ul className="space-y-1 text-sm" aria-label={t('Cooler and stove')}>
          <li className={check.cooler ? 'text-gray-800 dark:text-life-50' : 'text-red-700 dark:text-red-300'}>{check.cooler ? t('Cooler: you have {have}.', { have: check.cooler }) : t('Cooler: none among your things. Add one under Things.')}</li>
          <li className={check.stove ? 'text-gray-800 dark:text-life-50' : 'text-red-700 dark:text-red-300'}>{check.stove ? t('Stove: you have {have}.', { have: check.stove }) : t('Stove: none among your things. Add one under Things.')}</li>
          {check.equipment.map((e) => <li key={`${e.day}${e.meal}${e.label}`} className="text-red-700 dark:text-red-300">{t('{label}: {recipes} needs {need} and you have {have} ({day}, {meal}).', { label: e.label, recipes: e.recipes.join(', '), need: saidAmount(e.need), have: saidAmount(e.have) ?? 0, day: dayText(e.day), meal: t(e.meal) })}</li>)}
        </ul>
      )}
    </section>
  );
}

/** Dates you type, with a reminder before opening day. On a plan that is not a trip's year there are no trip parts, so it offers fishing or hunting. */
export function Seasons({ year, post, del }) {
  const parts = year.trip ? year.trip.parts.filter((p) => p !== 'camping') : ['fishing', 'hunting'];
  const [form, setForm] = useState({ part: parts[0], label: '', opens_on: '', closes_on: '', remind_days: 7 });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const add = async (e) => {
    e.preventDefault();
    await post(`years/${year.plan_id}/seasons`, { part: form.part, label: form.label, opens_on: form.opens_on, ...(form.closes_on ? { closes_on: form.closes_on } : {}), remind_days: Number(form.remind_days) });
    setForm({ ...form, label: '', opens_on: '', closes_on: '' });
  };
  return (
    <section className={`${cardClass} space-y-2`} aria-label={t('Seasons')}>
      <Heading icon="date">{t('Seasons')}</Heading>
      {year.seasons.length === 0 && <Hint>{t("Type the dates from the rules you read: when a season opens and closes. Life Is reminds you before opening day. Next year's dates start a year on, so check them.")}</Hint>}
      <ul className="divide-y divide-life-100 dark:divide-life-700">
        {year.seasons.map((s) => (
          <li key={s.id} className="flex items-center gap-1">
            <span className="min-w-0 flex-1 py-2 text-sm text-gray-800 dark:text-life-50">
              {s.label} <span className="text-xs text-gray-500 dark:text-life-300">· {[parts.length > 1 ? tIn('season', s.part) : null, s.closes_on ? t('opens {day}, closes {close}', { day: dayText(s.opens_on), close: dayText(s.closes_on) }) : t('opens {day}', { day: dayText(s.opens_on) }), s.days_to_open > 0 ? (s.days_to_open === 1 ? t('in 1 day') : plural(s.days_to_open, 'in {n} day', 'in {n} days')) : null, t('reminder {n} days before', { n: s.remind_days })].filter(Boolean).join(' · ')}</span>
            </span>
            <Remove label={t('Remove the season {label}', { label: s.label })} onClick={() => del(`seasons/${s.id}`)} />
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <input required value={form.label} onChange={set('label')} aria-label={t('Season name')} placeholder={t('Name, e.g. Deer season')} className={`${field} col-span-2`} />
          {parts.length > 1 && <select value={form.part} onChange={set('part')} aria-label={t('Season for')} className={`${field} col-span-2`}>{parts.map((p) => <option key={p} value={p}>{p === 'fishing' ? t('Fishing') : t('Hunting')}</option>)}</select>}
          <Field label={t('Opens')}><input type="date" required value={form.opens_on} onChange={set('opens_on')} className={field} /></Field>
          <Field label={t('Closes')}><input type="date" value={form.closes_on} min={form.opens_on} onChange={set('closes_on')} className={field} /></Field>
          <Field label={t('Remind me, days before')}><input type="number" min="0" max="120" value={form.remind_days} onChange={set('remind_days')} className={field} /></Field>
        </div>
        <button type="submit" className={quiet}>{t('Add the season')}</button>
      </form>
    </section>
  );
}

/** Line, hooks, weights and lures with a "running low" count reached. */
export function Tackle({ year, post }) {
  const low = year.checks.tackle_low;
  const [said, setSaid] = useState('');
  if (low.length === 0) return null;
  const send = async () => { const done = await post(`years/${year.plan_id}/tackle-to-list`, {}); if (done) setSaid(done.added === 0 ? t('Already on the grocery list.') : t('Put {n} on the grocery list.', { n: done.added })); };
  return (
    <section className={`${cardClass} space-y-1`} aria-label={t('Tackle running low')}>
      <Heading icon="warning">{t('Tackle running low')}</Heading>
      <ul className="text-sm text-gray-800 dark:text-life-50">{low.map((item) => <li key={item.id} className="py-1">{item.name} <span className="text-xs text-gray-500 dark:text-life-300">· {t('you have {n}', { n: saidAmount(item.amount) })}</span></li>)}</ul>
      <button type="button" onClick={send} className={quiet}>{t('Put it on the grocery list')}</button>
      {said && <p className="text-xs text-gray-600 dark:text-life-200" role="status">{said}</p>}
    </section>
  );
}

/** The catch log: fish and water in words, the lure from your tackle, kept or released. */
function Catches({ year, options, post, put, del }) {
  const empty = { fish: '', day: year.day, water: year.water ?? '', length: '', weight: '', kept: false, lure_thing: '', lure: '' };
  const [form, setForm] = useState(empty);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  // Everything in the Fishing part of the shared list of kinds (core/src/catalog.ts).
  const tackle = options.things.filter((t) => FISHING_KINDS.includes(t.kind));
  const add = async (e) => {
    e.preventDefault();
    await post(`years/${year.plan_id}/catches`, {
      fish: form.fish, day: form.day, water: form.water || null, length_inches: numberOrNull(form.length), weight_lb: numberOrNull(form.weight), kept: form.kept,
      ...(form.lure_thing ? { lure_thing_id: Number(form.lure_thing) } : {}), ...(form.lure ? { lure: form.lure } : {}),
    });
    setForm({ ...empty, day: form.day, water: form.water });
  };
  return (
    <section className={`${cardClass} space-y-2`} aria-label={t('Catch log')}>
      <Heading icon="fish" aside={year.catches.length > 0 ? <span className="text-xs text-gray-500 dark:text-life-300">{t('{n} this year', { n: year.catches.length })}</span> : null}>{t('Catch log')}</Heading>
      {year.catches.length === 0 && <Hint>{t('Write down each fish: what it was, where, how big, and what you caught it on. Past years stay here.')}</Hint>}
      <ul className="divide-y divide-life-100 dark:divide-life-700">
        {year.catches.map((c) => (
          <li key={c.id} className="flex items-center gap-1" data-catch>
            <span className="min-w-0 flex-1 py-2 text-sm text-gray-800 dark:text-life-50">
              <strong>{c.fish}</strong> <span className="text-xs text-gray-500 dark:text-life-300">· {dayText(c.day)}{c.water ? ` · ${c.water}` : ''}</span>
              <span className="block text-xs text-gray-600 dark:text-life-200">
                {[c.length_inches ? t('{n} in', { n: c.length_inches }) : null, c.weight_lb ? t('{n} lb', { n: c.weight_lb }) : null, c.kept ? t('kept') : t('released'), c.lure ? t('on {lure}', { lure: c.lure }) : null, c.frozen ? t('in the freezer') : null].filter(Boolean).join(' · ')}
              </span>
            </span>
            {c.kept && !c.frozen && <button type="button" onClick={() => post(`catches/${c.id}/freezer`, {})} aria-label={t('Put the {fish} in the freezer', { fish: c.fish })} className={quiet}>{t('To the freezer')}</button>}
            <Remove label={t('Remove the {fish} from the log', { fish: c.fish })} onClick={() => del(`catches/${c.id}`)} />
          </li>
        ))}
      </ul>
      {year.catch_years.length > 0 && (
        <details className="text-sm">
          <summary className="flex min-h-[44px] cursor-pointer items-center text-life-700 dark:text-life-100">{t('By year')}</summary>
          <ul className="space-y-1 pb-2 text-gray-700 dark:text-life-100">{year.catch_years.map((y) => <li key={y.year}>{y.biggest_inches ? t('{year}: {count} fish, {kept} kept, {released} released, longest {n} in', { year: y.year, count: y.count, kept: y.kept, released: y.released, n: y.biggest_inches }) : t('{year}: {count} fish, {kept} kept, {released} released', { year: y.year, count: y.count, kept: y.kept, released: y.released })}</li>)}</ul>
        </details>
      )}
      <form onSubmit={add} className="space-y-2 border-t border-life-100 pt-3 dark:border-life-700">
        <div className="grid grid-cols-2 gap-2">
          <input required value={form.fish} onChange={set('fish')} aria-label={t('Fish')} placeholder={t('Fish, e.g. spot')} className={`${field} col-span-2`} />
          <Field label={t('Day')}><input type="date" value={form.day} onChange={set('day')} aria-label={t('Day caught')} className={field} /></Field>
          <Field label={t('Water')}><input value={form.water} onChange={set('water')} aria-label={t('Water')} placeholder={t('In words')} className={field} /></Field>
          <input type="number" min="0" step="any" value={form.length} onChange={set('length')} aria-label={t('Length (inches)')} placeholder={t('Length, inches')} className={field} />
          <input type="number" min="0" step="any" value={form.weight} onChange={set('weight')} aria-label={t('Weight (pounds)')} placeholder={t('Weight, pounds')} className={field} />
        </div>
        <select value={form.lure_thing} onChange={set('lure_thing')} aria-label={t('Lure from your tackle')} className={field}>
          <option value="">{t('Lure or bait from your tackle…')}</option>
          {tackle.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <input value={form.lure} onChange={set('lure')} aria-label={t('Or the lure in words')} placeholder={t('Or the lure or bait in words')} className={field} />
        <Tick checked={form.kept} onChange={(v) => setForm({ ...form, kept: v })} label={t('Kept')}>{t('Kept (not released)')}</Tick>
        <button type="submit" className={button}>{t('Log the catch')}</button>
      </form>
    </section>
  );
}

/** What worked, from your own log: for each water and season, the lures that caught fish. */
function Worked({ year }) {
  return (
    <section className={`${cardClass} space-y-1`} aria-label={t('What worked')}>
      <Heading icon="trophy">{t('What worked')}</Heading>
      <Hint>{year.water ? t('From your own log, on {water}: the lures that caught fish, by water and season.', { water: year.water }) : t('From your own log: the lures that caught fish, by water and season.')}</Hint>
      <ul className="space-y-2">
        {year.worked.map((w) => (
          <li key={`${w.water}${w.season}`} className="text-sm text-gray-800 dark:text-life-50">
            {rich(t('{water} in {season}: {lures}'), { water: <strong>{w.water}</strong>, season: w.season, lures: w.lures.map((l) => `${l.lure} (${l.count})`).join(', ') })}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The ammunition on hand for each caliber on the bring list. */
export function Ammo({ year }) {
  if (year.checks.ammo.length === 0) return null;
  return (
    <section className={`${cardClass} space-y-1`} aria-label={t('Ammunition check')}>
      <Heading icon="warning">{t('Ammunition check')}</Heading>
      <ul className="space-y-1 text-sm">{year.checks.ammo.map((a) => <li key={a.caliber} className={a.short ? 'text-red-700 dark:text-red-300' : 'text-gray-800 dark:text-life-50'}><strong>{a.caliber}</strong>: {saidTripWords(a.words)}</li>)}</ul>
    </section>
  );
}

/** The harvest log: the animal in words, the tag number, and meat to the freezer. Private to its person. */
export function Harvest({ year, post, del }) {
  const empty = { animal: '', day: year.day, place: '', tag_number: '', weight: '' };
  const [form, setForm] = useState(empty);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const add = async (e) => {
    e.preventDefault();
    await post(`years/${year.plan_id}/harvest`, { animal: form.animal, day: form.day, place: form.place || null, tag_number: form.tag_number || null, weight_lb: numberOrNull(form.weight) });
    setForm({ ...empty, day: form.day });
  };
  return (
    <section className={`${cardClass} space-y-2`} aria-label={t('Harvest log')}>
      <Heading icon="lock">{t('Harvest log')}</Heading>
      <Hint>{year.trip ? t("Private to you. Other people in the house see only the trip's name and days.") : t('Private to you.')}</Hint>
      <ul className="divide-y divide-life-100 dark:divide-life-700">
        {year.harvest.map((h) => (
          <li key={h.id} className="flex items-center gap-1">
            <span className="min-w-0 flex-1 py-2 text-sm text-gray-800 dark:text-life-50">
              <strong>{h.animal}</strong> <span className="text-xs text-gray-500 dark:text-life-300">· {dayText(h.day)}{h.place ? ` · ${h.place}` : ''}</span>
              <span className="block text-xs text-gray-600 dark:text-life-200">{[h.tag_number ? t('Tag {n}', { n: h.tag_number }) : null, h.weight_lb ? t('{n} lb', { n: h.weight_lb }) : null, h.frozen ? t('in the freezer') : null].filter(Boolean).join(' · ')}</span>
            </span>
            {!h.frozen && <button type="button" onClick={() => post(`harvest/${h.id}/freezer`, {})} aria-label={t('Put the {animal} meat in the freezer', { animal: h.animal })} className={quiet}>{t('To the freezer')}</button>}
            <Remove label={t('Remove the {animal} from the log', { animal: h.animal })} onClick={() => del(`harvest/${h.id}`)} />
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="space-y-2 border-t border-life-100 pt-3 dark:border-life-700">
        <div className="grid grid-cols-2 gap-2">
          <input required value={form.animal} onChange={set('animal')} aria-label={t('Animal')} placeholder={t('Animal, in your words')} className={`${field} col-span-2`} />
          <input type="date" value={form.day} onChange={set('day')} aria-label={t('Day of the harvest')} className={field} />
          <input value={form.place} onChange={set('place')} aria-label={t('Place, in words')} placeholder={t('Place, in words')} className={field} />
          <input value={form.tag_number} onChange={set('tag_number')} aria-label={t('Tag number')} placeholder={t('Tag number')} className={field} />
          <input type="number" min="0" step="any" value={form.weight} onChange={set('weight')} aria-label={t('Weight of the animal (pounds)')} placeholder={t('Weight, pounds')} className={field} />
        </div>
        <button type="submit" className={button}>{t('Log the harvest')}</button>
      </form>
    </section>
  );
}

/** After the trip: what came back, and what each piece needs: dry, clean, repair (to Upkeep) or replace (to the shopping list). */
export function After({ year, put }) {
  // A trip's year keeps its own bring list (gear); any other plan's is the things on its Bring list.
  const at = year.trip ? 'gear' : 'plan-things';
  return (
    <section className={`${cardClass} space-y-2`} aria-label={t('After the trip')}>
      <Heading icon="packed">{t('After the trip')}</Heading>
      {year.gear.length === 0
        ? <Hint>{t('Add things to the Bring list first. Then you can check off what came back here.')}</Hint>
        : <Hint>{t('Check off what came back, and say what each piece needs. A repair goes to Upkeep. A replacement goes on the grocery list.')}</Hint>}
      <ul className="divide-y divide-life-100 dark:divide-life-700">
        {year.gear.map((g) => (
          <li key={g.id} className="space-y-1 py-1">
            <Tick checked={g.returned} label={t('{label} is back', { label: g.label })} onChange={(v) => put(`${at}/${g.id}`, { returned: v })}>{g.label}</Tick>
            <div className="flex flex-wrap items-center gap-2 pl-8">
              <select value={g.after_trip ?? ''} onChange={(e) => put(`${at}/${g.id}`, { after_trip: e.target.value || null })} aria-label={t('What {label} needs after the trip', { label: g.label })} className={`${field} w-auto max-w-full`}>
                {AFTER.map(([k, w]) => <option key={k} value={k}>{w}</option>)}
              </select>
              {(g.after_trip === 'dry' || g.after_trip === 'clean') && <Tick checked={g.after_done} label={g.after_trip === 'dry' ? t('{label} is dry', { label: g.label }) : t('{label} is clean', { label: g.label })} onChange={(v) => put(`${at}/${g.id}`, { after_done: v })}>{g.after_trip === 'dry' ? t('Dry') : t('Clean')}</Tick>}
              {g.after_trip === 'repair' && g.job_id && <Link to="/things/upkeep" className="inline-flex min-h-[44px] items-center text-xs text-life-600 underline dark:text-life-200">{t('In Upkeep')}</Link>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the trip came to, from spending tagged to it. */
export function Cost({ year }) {
  const { budget } = year;
  const over = budget.target_cents !== null && budget.spent_cents > budget.target_cents;
  return (
    <section className={`${cardClass} space-y-1`} aria-label={t('Trip cost')}>
      <Heading icon="receipt">{t('What it cost')}</Heading>
      <p className="text-sm text-gray-800 dark:text-life-50">
        {rich(budget.target_cents !== null ? t('{amount} spent of {target}') : t('{amount} spent'), { amount: <strong className={over ? 'text-red-700 dark:text-red-300' : ''}>{money(budget.spent_cents)}</strong>, target: budget.target_cents !== null ? money(budget.target_cents) : '' })}
        {budget.count > 0 ? ` · ${plural(budget.count, '{n} entry', '{n} entries')}` : ''}
      </p>
      <Hint>{budget.tag ? t('Adds up spending you tag "{tag}", around the days of the trip.', { tag: budget.tag }) : t("Adds up spending you tag with the trip's name, around the days of the trip.")}</Hint>
    </section>
  );
}

/** What next year should remember, and finishing the year. How it went is the plan's own story. */
export function TripEnding({ year, post }) {
  const [notes, setNotes] = useState(year.notes_next ?? '');
  return (
    <section className={`${cardClass} space-y-3`} aria-label={t('Next year')}>
      <Heading icon="plan">{t('What next year should remember')}</Heading>
      <Field label={t('A note for next year')}><textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('Bring a second tarp. The south sites flood.')} className={inputClass} /></Field>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => post(`years/${year.plan_id}/finish`, { notes: notes || null })} className={year.when === 'past' && !year.notes_done ? button : quiet}>{year.notes_done ? t('Save the note') : t('Finish this year')}</button>
      </div>
      <Hint>{t("Your note comes up at the top of next year's trip. Nothing is deleted.")}</Hint>
    </section>
  );
}
