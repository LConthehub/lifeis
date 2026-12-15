import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import SubChips, { ROUTINE_CHIPS } from '../components/SubChips';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, shortDay, HowThisWorks } from '../components/ui';
import { t } from '../lang.js';

/**
 * Measures: a person's own numbers over time, like a weight, a waist, a resting pulse or the minutes read. They make
 * their own (a name and a unit), add dated entries, and see the latest ones as a plain list. A target is shown only
 * if they added one. Life Is suggests nothing and judges nothing here: no "good" or "bad", no arrows, no colors for
 * up or down. Only this person ever sees them: there is no sharing switch, not even for the person in charge.
 */

const control = `${inputClass} min-h-[44px]`;
const today = () => new Date().toLocaleDateString('en-CA');
const withUnit = (value, unit) => (unit ? `${value} ${unit}` : String(value));

function MeasureForm({ measure, onDone, onGone }) {
  const [name, setName] = useState(measure?.name ?? '');
  const [unit, setUnit] = useState(measure?.unit ?? '');
  const [target, setTarget] = useState(measure?.target ?? '');
  const [error, setError] = useState('');
  const [sure, setSure] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setError('');
    const body = { name, unit: unit.trim() || null, target: target === '' ? null : Number(target) };
    try { onDone((measure ? await axios.put(`/api/measures/${measure.id}`, body) : await axios.post('/api/measures', body)).data); } catch (err) { setError(errorMessage(err, t("That didn't save. Try again."))); }
  };
  const remove = async () => {
    try { await axios.delete(`/api/measures/${measure.id}`); onGone(); } catch (err) { setError(errorMessage(err, t("Couldn't delete it. Try again."))); }
  };
  return (
    <form onSubmit={save} className="space-y-4">
      <Field label={t('Name')}><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('Weight')} aria-label={t('Name of the measure')} className={control} /></Field>
      <Field label={t('Unit (optional)')}><input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="lb" aria-label={t('Unit')} className={control} /></Field>
      <Field label={t('Target (optional)')}>
        <input type="number" inputMode="decimal" step="any" value={target} onChange={(e) => setTarget(e.target.value)} aria-label={t('Target')} className={control} />
      </Field>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {measure && !sure && <button type="button" onClick={() => setSure(true)} className="min-h-[44px] px-3 text-sm text-red-700 hover:underline dark:text-red-300">{t('Delete this measure')}</button>}
        {measure && sure && <button type="button" onClick={remove} className="min-h-[44px] rounded-xl bg-red-600 px-4 text-sm font-semibold text-white">{t('Yes, delete it and its entries')}</button>}
        <button type="submit" className={`${buttonClass} ml-auto min-h-[44px]`}>{t('Save')}</button>
      </div>
    </form>
  );
}

function Entries({ measure, onChanged }) {
  const [value, setValue] = useState('');
  const [day, setDay] = useState(today());
  const [error, setError] = useState('');
  const add = async (e) => {
    e.preventDefault();
    setError('');
    try {
      onChanged((await axios.post(`/api/measures/${measure.id}/entries`, { value: Number(value), day: day || null })).data);
      setValue('');
    } catch (err) { setError(errorMessage(err, t("That didn't save. Try again."))); }
  };
  const remove = async (entry) => {
    try { onChanged((await axios.delete(`/api/measures/entries/${entry.id}`)).data); } catch (err) { setError(errorMessage(err, t("Couldn't remove it. Try again."))); }
  };
  return (
    <>
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <label className="block text-xs text-gray-600 dark:text-life-200">{measure.unit ? t('Number ({unit})', { unit: measure.unit }) : t('Number')}
          <input type="number" inputMode="decimal" required step="any" value={value} onChange={(e) => setValue(e.target.value)} aria-label={t('New entry for {name}', { name: measure.name })} className={`${control} mt-0.5 block !w-28`} />
        </label>
        <label className="block text-xs text-gray-600 dark:text-life-200">{t('Day')}
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label={t('Day of the entry for {name}', { name: measure.name })} className={`${control} mt-0.5 block !w-auto`} />
        </label>
        <button type="submit" className={`${quietButtonClass} min-h-[44px]`} aria-label={t('Add the entry to {name}', { name: measure.name })}>{t('Add')}</button>
      </form>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {measure.entries.length > 0 && (
        <ul className="divide-y divide-life-50 text-sm dark:divide-life-700" aria-label={t('Recent entries for {name}', { name: measure.name })}>
          {measure.entries.slice(0, 10).map((e) => (
            <li key={e.id} className="flex items-center gap-2" data-entry>
              <span className="w-28 shrink-0 text-gray-600 dark:text-life-200">{shortDay(e.day)}</span>
              <span className="min-w-0 flex-1 break-words py-2 text-gray-800 dark:text-life-50">{withUnit(e.value, measure.unit)}</span>
              <button type="button" onClick={() => remove(e)} aria-label={t('Remove the entry on {day}', { day: e.day })} className="min-h-[44px] min-w-[44px] text-xs text-gray-500 hover:text-red-600 dark:text-life-300">{t('Remove')}</button>
            </li>
          ))}
        </ul>
      )}
      {measure.entry_count > 10 && <p className="text-xs text-gray-500 dark:text-life-300">{t('The latest 10 of {n}. The rest are in your full download.', { n: measure.entry_count })}</p>}
    </>
  );
}

export default function MeasuresPage() {
  const [list, setList] = useState(null);
  const [modal, setModal] = useState(null);
  const load = useCallback(() => { axios.get('/api/measures').then(({ data }) => setList(data)).catch(() => setList([])); }, []);
  useEffect(() => { load(); }, [load]);
  if (list === null) return null;
  const swap = (next) => setList((before) => before.map((m) => (m.id === next.id ? next : m)));
  const done = () => { setModal(null); load(); };
  return (
    <div className="space-y-4">
      <SubChips items={ROUTINE_CHIPS} label={t('Routines and measures')} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Measures')}</h1>
        <button type="button" onClick={() => setModal({ measure: null })} className={`${buttonClass} min-h-[44px]`}>{t('+ New measure')}</button>
      </div>
      <p className="text-sm text-gray-600 dark:text-life-100" data-measures-private>{t('Only visible to you.')}</p>
      {list.length === 0 && (
        <div className={`${cardClass} space-y-2 text-sm text-gray-600 dark:text-life-100`}>
          <p>{t('Add a measure to see your numbers over time.')}</p>
          <HowThisWorks>
            <p>{t('A measure is any number you want to keep, like a weight or the pages you read. Add a new number whenever you like.')}</p>
            <p>{t('You can set a target. Life Is never says if a number is good or bad.')}</p>
            <p>{t('Your measures are in your own full download. Bring that download back in to get them back.')}</p>
          </HowThisWorks>
        </div>
      )}
      <ul className="space-y-3">
        {list.map((m) => (
          <li key={m.id} className={`${cardClass} space-y-2`} data-measure={m.name}>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="break-words font-semibold text-life-800 dark:text-life-50">{m.name}</h2>
                {m.target !== null && <p className="text-xs text-gray-600 dark:text-life-200" data-target>{t('Target: {target}', { target: withUnit(m.target, m.unit) })}</p>}
              </div>
              <button type="button" onClick={() => setModal({ measure: m })} className={`${quietButtonClass} min-h-[44px]`} aria-label={t('Change {name}', { name: m.name })}>{t('Change')}</button>
            </div>
            <Entries measure={m} onChanged={swap} />
          </li>
        ))}
      </ul>
      {modal && (
        <Modal title={modal.measure ? t('Change {name}', { name: modal.measure.name }) : t('New measure')} onClose={() => setModal(null)}>
          <MeasureForm measure={modal.measure} onDone={done} onGone={done} />
        </Modal>
      )}
    </div>
  );
}
