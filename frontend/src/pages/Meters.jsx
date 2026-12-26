import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import SubChips, { MANUAL_CHIPS } from '../components/SubChips';
import MeterChart, { roundUse } from '../components/MeterChart';
import Modal, { Field, HowThisWorks, buttonClass, cardClass, errorMessage, inputClass, quietButtonClass, shortDay, toDateInput } from '../components/ui';
import { dateLocale, t, tIn } from '../lang.js';

/**
 * The home's power, water and gas meters: log what the dial says, see use per day over time, and be told when it jumps. Every
 * adult at home has the same meters. What use, usual and a jump are is all in core/src/meters.ts; this page only shows it.
 */

// The same lists as METER_UNITS and UNIT_WORDS in core/src/meters.ts (a page never imports from core; a test compares them).
export const METER_UNITS = { power: ['kwh'], water: ['gal', 'ccf', 'ft3', 'm3', 'l'], gas: ['therm', 'ccf', 'ft3', 'm3'] };
export const UNIT_WORDS = { kwh: 'kWh', gal: 'gallons', ccf: 'CCF', ft3: 'cubic feet', m3: 'cubic meters', l: 'liters', therm: 'therms' };
const KIND_WORDS = { power: 'Power', water: 'Water', gas: 'Gas' };
const kindWord = (kind) => tIn('meter', KIND_WORDS[kind]);
const unitWord = (unit) => tIn('unit', UNIT_WORDS[unit]);

const dialText = (n) => n.toLocaleString(dateLocale(), { maximumFractionDigits: 4 });
const useText = (n, unit) => `${n.toLocaleString(dateLocale(), { maximumFractionDigits: 2 })} ${unitWord(unit)}`;
const perDay = (n, unit) => t('{n} {unit} a day', { n: roundUse(n), unit: unitWord(unit) });
const daysText = (n) => (n === 1 ? t('1 day') : t('{n} days', { n }));
const today = () => toDateInput(new Date());
const linkButton = 'min-h-11 px-1 text-sm text-life-700 underline dark:text-life-200';

/** What was typed as a number: 12345, 12,345 or 1234.5, and 1234,5 for those who write it so. Null when it isn't one. */
export function dialNumber(text) {
  const typed = text.replace(/\s/g, '');
  if (/^\d+(\.\d*)?$|^\.\d+$/.test(typed)) return Number(typed);
  if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(typed)) return Number(typed.replaceAll(',', ''));
  return /^\d+,\d{1,2}$/.test(typed) ? Number(typed.replace(',', '.')) : null;
}

/** Use has jumped: how much a day now, how much is usual, since when. Gone once this person has seen it, or use settles. */
function Jump({ meter, onChanged }) {
  const [error, setError] = useState('');
  const { jump } = meter;
  if (!jump || jump.seen) return null;
  const seen = async () => { try { onChanged((await axios.post(`/api/meters/${meter.id}/seen`)).data); } catch (err) { setError(errorMessage(err, t("That didn't save. Try again."))); } };
  const values = { now: roundUse(jump.per_day), unit: unitWord(meter.unit), day: shortDay(jump.since), usual: roundUse(jump.usual) };
  return (
    <div className="space-y-1 rounded-xl border border-life-300 bg-life-50 p-3 text-sm text-gray-800 dark:border-life-600 dark:bg-life-900 dark:text-life-50" data-meter-jump>
      <p className="font-semibold">{t('Use is up')}</p>
      <p>{t('About {now} {unit} a day since {day}.', values)} {jump.season ? t('This time last year it was about {usual}.', values) : t('Usual is about {usual}.', values)}</p>
      {meter.kind === 'water' && <p>{t('A steady jump can be a leak worth checking.')}</p>}
      <button type="button" onClick={seen} className={quietButtonClass} aria-label={t('Seen it: {name}', { name: meter.name })}>{t('Seen it')}</button>
      {error && <p className="text-red-600" role="alert">{error}</p>}
    </div>
  );
}

/**
 * Asked when a number doesn't follow on: lower than the reading before it, or higher than the one after. `answer` sends the reading
 * again with what happened, `retype` goes back to the number, and `fixOther` corrects the other reading first.
 */
function WhatHappened({ value, question: q, busy, answer, retype, fixOther }) {
  const [open, setOpen] = useState(null);   // 'rolled' or 'other', each with a number of its own to give
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const box = useRef(null);
  useEffect(() => { box.current?.focus(); }, []);
  const values = { value: dialText(value), other: dialText(q.value), day: shortDay(q.day) };
  const show = (which) => { setOpen(which); setText(which === 'rolled' ? String(q.highest) : ''); setError(''); };
  const submit = () => {
    const n = dialNumber(text);
    if (n === null) { setError(t('Type the number on the dial, like 12345.')); return; }
    if (open === 'rolled') answer({ happened: 'rolled', highest: n }); else fixOther(n);
  };
  // This can sit inside the reading's own form, so its number is sent by its own button, and by Enter.
  const field = (label, button) => (
    <div className="flex flex-wrap items-end gap-2 pb-1">
      <label className="block text-xs text-gray-600 dark:text-life-200">{label}
        <input autoFocus inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} className={`${inputClass} mt-0.5 block !w-40`} />
      </label>
      <button type="button" disabled={busy} onClick={submit} className={quietButtonClass}>{button}</button>
    </div>
  );
  const choice = `${quietButtonClass} w-full !justify-start text-left`;
  return (
    <div ref={box} tabIndex={-1} role="group" aria-label={t('What happened?')} className="space-y-2 rounded-xl border border-life-300 p-3 text-sm focus:outline-none dark:border-life-600" data-what-happened>
      <p className="text-gray-800 dark:text-life-50">
        {q.why === 'higher' ? t('{value} is higher than the next reading, {other} on {day}.', values) : t('{value} is lower than the reading before it, {other} on {day}.', values)} <span className="font-semibold">{t('What happened?')}</span>
      </p>
      <button type="button" disabled={busy} onClick={retype} className={choice}>{t('{value} is a typo', values)}</button>
      <button type="button" disabled={busy} aria-expanded={open === 'other'} onClick={() => show('other')} className={choice}>{t('{other} is a typo', values)}</button>
      {open === 'other' && field(t('The right number for {day}', values), t('Save both'))}
      {q.earlier && <button type="button" disabled={busy} onClick={() => answer({ happened: 'earlier' })} className={choice}>{t('It was read earlier that day')}</button>}
      <button type="button" disabled={busy} aria-expanded={open === 'rolled'} onClick={() => show('rolled')} className={choice}>{t('The dial passed its highest number and started over')}</button>
      {open === 'rolled' && field(t('Highest number on the dial'), t('Save'))}
      <button type="button" disabled={busy} onClick={() => answer({ happened: 'replaced' })} className={choice}>{t('The meter was replaced')}</button>
      {error && <p className="text-red-600" role="alert">{error}</p>}
    </div>
  );
}

/** Sends a reading, and asks what happened when it doesn't follow on. `send(body)` is the request that logs or corrects it. */
function useReading(send, onSaved) {
  const [asked, setAsked] = useState(null);  // { body, question }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (body) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await send(body);
      setAsked(data.question ? { body, question: data.question } : null);
      if (data.saved) onSaved(data.meter);
    } catch (err) { setError(errorMessage(err, t("That didn't save. Try again."))); } finally { setBusy(false); }
  };
  const fixOther = async (value) => {
    setBusy(true);
    setError('');
    const { body, question } = asked;
    try {
      const { data } = await axios.put(`/api/meters/readings/${question.id}`, { value, day: question.day });
      if (data.saved) { await save(body); return; }
      setError(t("That number doesn't fit the readings around it either."));
    } catch (err) { setError(errorMessage(err, t("That didn't save. Try again."))); }
    setBusy(false);
  };
  return { asked, setAsked, error, setError, busy, save, fixOther };
}

/** Log a reading: the number, today's day already in, and the last reading in view above it. */
function LogForm({ meter, onChanged }) {
  const [text, setText] = useState('');
  const [day, setDay] = useState(today());
  const [done, setDone] = useState('');
  const number = useRef(null);
  const r = useReading((body) => axios.post(`/api/meters/${meter.id}/readings`, body), (data) => { setText(''); setDay(today()); setDone(t('Saved.')); onChanged(data); });
  const submit = (e) => {
    e.preventDefault();
    setDone('');
    const value = dialNumber(text);
    if (value === null) { r.setError(t('Type the number on the dial, like 12345.')); return; }
    r.save({ value, day: day || null });
  };
  const edit = (set) => (e) => { set(e.target.value); r.setAsked(null); r.setError(''); setDone(''); };
  return (
    <div className="space-y-2">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <label className="block min-w-0 flex-1 basis-28 text-xs text-gray-600 dark:text-life-200">{t('Reading ({unit})', { unit: unitWord(meter.unit) })}
          <input ref={number} required inputMode="decimal" autoComplete="off" enterKeyHint="done" value={text} onChange={edit(setText)} aria-label={t('New reading for {name}', { name: meter.name })} className={`${inputClass} mt-0.5 block !text-base`} />
        </label>
        <label className="block text-xs text-gray-600 dark:text-life-200">{t('Day')}
          <input type="date" value={day} max={today()} onChange={edit(setDay)} aria-label={t('Day of the reading for {name}', { name: meter.name })} className={`${inputClass} mt-0.5 block !w-auto`} />
        </label>
        <button type="submit" disabled={r.busy} className={buttonClass} aria-label={t('Save the reading for {name}', { name: meter.name })}>{t('Save')}</button>
      </form>
      {r.asked && <WhatHappened key={r.asked.question.id} value={r.asked.body.value} question={r.asked.question} busy={r.busy} fixOther={r.fixOther}
        answer={(more) => r.save({ ...r.asked.body, ...more })} retype={() => { r.setAsked(null); number.current?.focus(); number.current?.select(); }} />}
      {r.error && <p className="text-sm text-red-600" role="alert">{r.error}</p>}
      <p role="status" className={done ? 'text-sm text-gray-600 dark:text-life-200' : 'sr-only'}>{done}</p>
    </div>
  );
}

/** Add a meter, or change what one is called, is for or counts in. */
function MeterForm({ meter, onDone, onGone }) {
  const [form, setForm] = useState(meter ? { kind: meter.kind, name: meter.name, unit: meter.unit } : { kind: 'power', name: kindWord('power'), unit: 'kwh' });
  const [error, setError] = useState('');
  // A new meter is called after its kind until another name is typed.
  const pick = (kind) => setForm({ kind, unit: METER_UNITS[kind].includes(form.unit) ? form.unit : METER_UNITS[kind][0], name: form.name === kindWord(form.kind) ? kindWord(kind) : form.name });
  const save = async (e) => {
    e.preventDefault();
    try { onDone((meter ? await axios.put(`/api/meters/${meter.id}`, form) : await axios.post('/api/meters', form)).data); } catch (err) { setError(errorMessage(err, t("That didn't save. Try again."))); }
  };
  const remove = async () => {
    if (!window.confirm(t('Delete {name} and its readings? They stay in the trash for 30 days.', { name: meter.name }))) return;
    try { await axios.delete(`/api/meters/${meter.id}`); onGone(); } catch (err) { setError(errorMessage(err, t("Couldn't delete it. Try again."))); }
  };
  return (
    <form onSubmit={save} className="space-y-4">
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-gray-600 dark:text-life-200">{t('Kind')}</legend>
        <div className="flex flex-wrap gap-2">
          {Object.keys(METER_UNITS).map((kind) => (
            <label key={kind} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-life-200 px-3 text-sm text-gray-800 dark:border-life-700 dark:text-life-50">
              <input type="radio" name="kind" checked={form.kind === kind} onChange={() => pick(kind)} className="h-5 w-5 accent-life-600" /> {kindWord(kind)}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label={t('Name')}><input required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} /></Field>
      <Field label={t('Unit')}>
        <select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className={inputClass}>
          {METER_UNITS[form.kind].map((unit) => <option key={unit} value={unit}>{unitWord(unit)}</option>)}
        </select>
      </Field>
      <p className="text-xs text-gray-600 dark:text-life-200">{meter ? t('A new unit changes only the word. Your numbers stay as you typed them.') : t('The unit is on the dial, or on your bill.')}</p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex items-center justify-between gap-2">
        {meter ? <button type="button" onClick={remove} className="min-h-11 text-sm text-red-600 hover:underline">{t('Delete')}</button> : <span />}
        <button type="submit" className={buttonClass}>{t('Save')}</button>
      </div>
    </form>
  );
}

/** Correct a reading, or take it away. */
function ReadingForm({ reading, unit, onDone }) {
  const [text, setText] = useState(String(reading.value));
  const [day, setDay] = useState(reading.day);
  const [replaced, setReplaced] = useState(reading.restart === 'replaced');
  const number = useRef(null);
  const r = useReading((body) => axios.put(`/api/meters/readings/${reading.id}`, body), onDone);
  const submit = (e) => {
    e.preventDefault();
    const value = dialNumber(text);
    if (value === null) { r.setError(t('Type the number on the dial, like 12345.')); return; }
    r.save({ value, day, ...(replaced === (reading.restart === 'replaced') ? {} : { happened: replaced ? 'replaced' : 'none' }) });
  };
  const remove = async () => {
    if (!window.confirm(t('Remove the reading on {day}? It stays in the trash for 30 days.', { day: shortDay(reading.day) }))) return;
    try { onDone((await axios.delete(`/api/meters/readings/${reading.id}`)).data); } catch (err) { r.setError(errorMessage(err, t("Couldn't remove it. Try again."))); }
  };
  const edit = (set) => (e) => { set(e.target.value); r.setAsked(null); r.setError(''); };
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label={t('Reading ({unit})', { unit: unitWord(unit) })}><input ref={number} required inputMode="decimal" autoComplete="off" value={text} onChange={edit(setText)} className={`${inputClass} !text-base`} /></Field>
      <Field label={t('Day')}><input required type="date" value={day} max={today()} onChange={edit(setDay)} className={inputClass} /></Field>
      <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800 dark:text-life-50">
        <input type="checkbox" checked={replaced} onChange={(e) => { setReplaced(e.target.checked); r.setAsked(null); }} className="h-5 w-5 accent-life-600" /> {t('First reading of a new meter')}
      </label>
      {r.asked && <WhatHappened key={r.asked.question.id} value={r.asked.body.value} question={r.asked.question} busy={r.busy} fixOther={r.fixOther}
        answer={(more) => r.save({ ...r.asked.body, ...more })} retype={() => { r.setAsked(null); number.current?.focus(); number.current?.select(); }} />}
      {r.error && <p className="text-sm text-red-600" role="alert">{r.error}</p>}
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={remove} className="min-h-11 text-sm text-red-600 hover:underline">{t('Remove')}</button>
        <button type="submit" disabled={r.busy} className={buttonClass}>{t('Save')}</button>
      </div>
    </form>
  );
}

const Last = ({ meter }) => (
  <p className="text-sm text-gray-700 dark:text-life-100" data-last-reading>
    {meter.last ? t('Last reading: {value} on {day}', { value: `${dialText(meter.last.value)} ${unitWord(meter.unit)}`, day: shortDay(meter.last.day) }) : t('No readings yet. Type what the dial says now.')}
  </p>
);

export default function MetersPage() {
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState('');
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => { axios.get('/api/meters').then(({ data }) => { setList(data); setFailed(''); }).catch((err) => setFailed(errorMessage(err, t("Couldn't open your meters. Try again.")))); }, []);
  useEffect(() => { load(); }, [load]);
  if (failed && !list) return <p className="text-sm text-red-600" role="alert">{failed}</p>;
  if (!list) return null;
  const swap = (next) => setList((before) => before.map((m) => (m.id === next.id ? next : m)));
  return (
    <div className="space-y-4" data-meters data-keep-controls>
      <SubChips items={MANUAL_CHIPS} label={t('House manual and Home lab')} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Meters')}</h1>
        <button type="button" onClick={() => setAdding(true)} className={buttonClass}>{t('+ Add a meter')}</button>
      </div>
      {list.length === 0 && (
        <section className={`${cardClass} text-sm text-gray-700 dark:text-life-100`}>
          <p>{t('Add your power, water or gas meter to see how much you use, and when it jumps.')}</p>
        </section>
      )}
      {list.map((m) => (
        <section key={m.id} className={`${cardClass} space-y-3`} aria-label={m.name} data-meter={m.name}>
          <div>
            <h2 className="font-semibold text-life-800 dark:text-life-50"><Link to={`/manual/meters/${m.id}`} className="inline-flex min-h-11 items-center break-words underline">{m.name}</Link></h2>
            <Last meter={m} />
            {m.latest && <p className="text-sm text-gray-700 dark:text-life-100">{t('Lately: {use}', { use: perDay(m.latest.per_day, m.unit) })}</p>}
            {m.asks > 0 && <Link to={`/manual/meters/${m.id}`} className="inline-flex min-h-11 items-center text-sm text-life-700 underline dark:text-life-200">{t('A reading needs a look')}</Link>}
          </div>
          <Jump meter={m} onChanged={swap} />
          <LogForm meter={m} onChanged={swap} />
        </section>
      ))}
      {adding && <Modal title={t('Add a meter')} onClose={() => setAdding(false)}><MeterForm onDone={() => { setAdding(false); load(); }} /></Modal>}
    </div>
  );
}

const FIRST = 12;

/** One meter: its use over time, its readings, and the jump if there is one. */
export function MeterPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [meter, setMeter] = useState(null);
  const [failed, setFailed] = useState('');
  const [editing, setEditing] = useState(null);   // 'meter', or the reading being corrected
  const [all, setAll] = useState(false);
  useEffect(() => { setMeter(null); setFailed(''); axios.get(`/api/meters/${id}`).then(({ data }) => setMeter(data)).catch((err) => setFailed(errorMessage(err, t("Couldn't open that meter. Try again.")))); }, [id]);
  const back = <Link to="/manual/meters" className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">← {t('Meters')}</Link>;
  if (failed && !meter) return <div>{back}<p className="text-sm text-red-600" role="alert">{failed}</p></div>;
  if (!meter) return null;
  const unit = unitWord(meter.unit);
  const shown = all ? meter.readings : meter.readings.slice(0, FIRST);
  const saved = (next) => { setMeter(next); setEditing(null); };
  const asks = meter.readings.filter((r) => r.ask);
  return (
    <div className="space-y-4" data-meter-page data-keep-controls>
      {back}
      <div className="!mt-0 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto min-w-0 break-words text-xl font-semibold text-life-800 dark:text-life-50">{meter.name}</h1>
        <button type="button" onClick={() => setEditing('meter')} className={quietButtonClass} aria-label={t('Change {name}', { name: meter.name })}>{t('Change')}</button>
      </div>
      <Jump meter={meter} onChanged={setMeter} />
      {asks.map((r) => <StoredAsk key={`${r.id}-${r.ask.id}`} reading={r} onSaved={setMeter} onRetype={() => setEditing(r)} />)}
      <section className={`${cardClass} space-y-3`} aria-label={t('Log a reading')}>
        <Last meter={meter} />
        <LogForm meter={meter} onChanged={setMeter} />
      </section>
      <section className={`${cardClass} space-y-2`} aria-label={t('Use a day')}>
        <h2 className="font-semibold text-life-800 dark:text-life-50">{t('{unit} a day', { unit: unit.charAt(0) === 'k' ? unit : unit.charAt(0).toUpperCase() + unit.slice(1) })}</h2>
        {meter.bars.length === 0
          ? <p className="text-sm text-gray-700 dark:text-life-100">{meter.reading_count === 0 ? t('Your use shows here once there are two readings.') : t('One more reading on a later day shows your use.')}</p>
          : (
            <>
              <p className="text-sm text-gray-700 dark:text-life-100" data-meter-lately>
                {meter.latest && t('Lately: {use}', { use: perDay(meter.latest.per_day, meter.unit) })}{meter.latest && '. '}
                {meter.usual !== null ? (meter.season ? t('This time last year: {use}.', { use: roundUse(meter.usual) }) : t('Usual: {use}.', { use: roundUse(meter.usual) })) : t('Usual shows after at least five weeks and five readings.')}
              </p>
              <MeterChart bars={meter.bars} usual={meter.usual} unit={unit} name={meter.name} />
              <details className="text-sm text-gray-700 dark:text-life-100">
                <summary className="flex min-h-11 w-fit cursor-pointer items-center text-life-700 underline dark:text-life-200">{t('The same numbers as a list')}</summary>
                <ul className="divide-y divide-life-100 dark:divide-life-700" data-meter-uses>
                  {[...meter.bars].reverse().map((b) => (
                    <li key={b.from} className="flex flex-wrap justify-between gap-x-3 py-2">
                      <span>{t('{from} to {to}', { from: shortDay(b.from), to: shortDay(b.to) })}</span>
                      <span className="font-medium">{perDay(b.per_day, meter.unit)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </>
          )}
        <HowThisWorks>
          <p>{t('Use is the difference between two readings, shared out over the days between them. Read the meter whenever you like.')}</p>
          <p>{t('Usual is the middle of your last three months. When last year has the same weeks, the higher of the two counts.')}</p>
          <p>{t('Life Is points out a jump when use is at least half again the usual, over a week or more.')}</p>
          <p>{t('After about six weeks at a new level, that is the usual.')}</p>
        </HowThisWorks>
      </section>
      {meter.readings.length > 0 && (
        <section className={cardClass} aria-label={t('Readings')}>
          <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Readings')}</h2>
          <ul className="divide-y divide-life-100 dark:divide-life-700">
            {shown.map((r) => (
              <li key={r.id} className="flex items-center gap-2 py-1.5" data-reading={r.day}>
                <div className="min-w-0 flex-1 text-sm">
                  <p className="break-words text-gray-800 dark:text-life-50"><span className="font-medium">{dialText(r.value)}</span> {unit} · {shortDay(r.day)}</p>
                  <p className="break-words text-xs text-gray-600 dark:text-life-200">
                    {r.restart === 'replaced' ? t('New meter') : r.ask ? t('Lower than the one before') : r.use === null ? t('First reading')
                      : r.days ? t('{use} in {days}, {per} a day', { use: useText(r.use, meter.unit), days: daysText(r.days), per: roundUse(r.per_day) }) : t('{use} more the same day', { use: useText(r.use, meter.unit) })}
                    {r.restart === 'rolled' && ` · ${t('The dial started over')}`}
                  </p>
                </div>
                <button type="button" onClick={() => setEditing(r)} aria-label={t('Change the reading on {day}', { day: shortDay(r.day) })} className={linkButton}>{t('Change')}</button>
              </li>
            ))}
          </ul>
          {!all && meter.readings.length > FIRST && <button type="button" onClick={() => setAll(true)} className={linkButton}>{t('Show all {n}', { n: meter.readings.length })}</button>}
          {all && meter.reading_count > meter.readings.length && <p className="text-xs text-gray-600 dark:text-life-200">{t('The latest {shown} of {n}. The rest are in your full download.', { shown: meter.readings.length, n: meter.reading_count })}</p>}
        </section>
      )}
      {editing && (
        <Modal title={editing === 'meter' ? t('Change {name}', { name: meter.name }) : t('Change a reading')} onClose={() => setEditing(null)}>
          {editing === 'meter' ? <MeterForm meter={meter} onDone={saved} onGone={() => navigate('/manual/meters')} /> : <ReadingForm reading={editing} unit={meter.unit} onDone={saved} />}
        </Modal>
      )}
    </div>
  );
}

/** A kept reading that is lower than the one before it (one between them was removed, say): asked on the page. */
function StoredAsk({ reading, onSaved, onRetype }) {
  const body = { value: reading.value, day: reading.day };
  const r = useReading((sent) => axios.put(`/api/meters/readings/${reading.id}`, sent), onSaved);
  const { setAsked } = r;
  useEffect(() => { setAsked({ body: { value: reading.value, day: reading.day }, question: reading.ask }); }, [reading, setAsked]);
  return (
    <section className={cardClass} aria-label={t('A reading needs a look')}>
      <WhatHappened value={reading.value} question={reading.ask} busy={r.busy} answer={(more) => r.save({ ...body, ...more })} retype={onRetype} fixOther={r.fixOther} />
      {r.error && <p className="text-sm text-red-600" role="alert">{r.error}</p>}
    </section>
  );
}
