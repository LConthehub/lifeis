import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import SubChips, { ROUTINE_CHIPS } from '../components/SubChips';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage, shortDay, HowThisWorks } from '../components/ui';
import { dollarsField, dollarsText } from '../components/collectionTools';
import { t } from '../lang.js';
import NoteText from '../components/NoteText';

/**
 * Checkups: a person's own list (the dentist, the eyes, bloodwork, the vet for a pet). A name, how often, and the day of
 * the last one. Life Is works out the next one and says what was due or is coming up, by its day and never a count of days late. It gives no advice about when
 * anyone should go. Only this person ever sees them: there is no sharing switch, not even for the person in charge.
 */

const control = `${inputClass} min-h-[44px]`;
const today = () => new Date().toLocaleDateString('en-CA');
const every = (c) => {
  const n = c.every_n;
  if (c.every_unit === 'week') return n === 1 ? t('Every week') : t('Every {n} weeks', { n });
  if (c.every_unit === 'month') return n === 1 ? t('Every month') : t('Every {n} months', { n });
  return n === 1 ? t('Every year') : t('Every {n} years', { n });
};
const when = (c) => {
  if (c.days_left === null) return t("Add the last date to see when it's due");
  const next = shortDay(c.next_on);
  if (c.days_left < 0) return t('Was due {day}', { day: next });
  if (c.days_left === 0) return t('Due today');
  if (c.days_left === 1) return t('Due tomorrow');
  return c.days_left <= 30 ? t('Due {day}, in {n} days', { day: next, n: c.days_left }) : t('Due {day}', { day: next });
};
const GROUPS = [
  ['overdue', t('Ready when you are'), ['overdue']],
  ['soon', t('Due soon'), ['due', 'soon']],
  ['later', t('Later'), ['later']],
  ['unknown', t('No date yet'), ['unknown']],
];

function CheckupForm({ checkup, onDone, onGone }) {
  const [name, setName] = useState(checkup?.name ?? '');
  const [n, setN] = useState(checkup?.every_n ?? 6);
  const [unit, setUnit] = useState(checkup?.every_unit ?? 'month');
  const [last, setLast] = useState(checkup?.last_on ?? '');
  const [note, setNote] = useState(checkup?.note ?? '');
  const [cost, setCost] = useState(dollarsField(checkup?.cost_cents));
  const [error, setError] = useState('');
  const [sure, setSure] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setError('');
    const cents = cost.trim() === '' ? null : Math.round(Number(cost.replace(/[$,\s]/g, '')) * 100);
    if (cents !== null && (!Number.isFinite(cents) || cents < 0)) { setError(t('Type the cost in dollars, like 150 or 89.50')); return; }
    const body = { name, every_n: Number(n), every_unit: unit, last_on: last || null, note: note.trim() || null, cost_cents: cents };
    try { onDone(checkup ? (await axios.put(`/api/checkups/${checkup.id}`, body)).data : (await axios.post('/api/checkups', body)).data); } catch (err) { setError(errorMessage(err, t("That didn't save. Try again."))); }
  };
  const remove = async () => {
    try { await axios.delete(`/api/checkups/${checkup.id}`); onGone(); } catch (err) { setError(errorMessage(err, t("Couldn't delete it. Try again."))); }
  };
  return (
    <form onSubmit={save} className="space-y-4">
      <Field label={t('Name')}><input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('Dentist')} aria-label={t('Name of the checkup')} className={control} /></Field>
      <div className="flex items-end gap-2">
        <Field label={t('How often: every')}><input type="number" inputMode="numeric" min="1" max="999" value={n} onChange={(e) => setN(e.target.value)} aria-label={t('How many')} className={`${control} !w-24`} /></Field>
        <Field label={t('Unit')}>
          <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-label={t('Weeks, months or years')} className={`${control} !w-auto`}>
            <option value="week">{t('weeks')}</option><option value="month">{t('months')}</option><option value="year">{t('years')}</option>
          </select>
        </Field>
      </div>
      <Field label={t('Last one (if there was one)')}><input type="date" max={today()} value={last} onChange={(e) => setLast(e.target.value)} aria-label={t('Day of the last one')} className={control} /></Field>
      <Field label={t('Note (optional)')}><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} aria-label={t('Note')} className={`${inputClass} min-h-[44px]`} /></Field>
      <Field label={t('Cost in dollars (optional)')}><input type="text" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="150.00" aria-label={t('Cost')} className={control} /></Field>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {checkup && !sure && <button type="button" onClick={() => setSure(true)} className="min-h-[44px] px-3 text-sm text-red-700 hover:underline dark:text-red-300">{t('Delete this checkup')}</button>}
        {checkup && sure && <button type="button" onClick={remove} className="min-h-[44px] rounded-xl bg-red-600 px-4 text-sm font-semibold text-white">{t('Yes, delete it')}</button>}
        <button type="submit" className={`${buttonClass} ml-auto min-h-[44px]`}>{t('Save')}</button>
      </div>
    </form>
  );
}

export default function CheckupsPage() {
  const [list, setList] = useState(null);
  const [modal, setModal] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { axios.get('/api/checkups').then(({ data }) => setList(data)).catch(() => setList([])); }, []);
  useEffect(() => { load(); }, [load]);
  if (list === null) return null;
  const done = () => { setModal(null); load(); };
  const markDone = async (c) => {
    setError('');
    try { await axios.post(`/api/checkups/${c.id}/done`, { day: today() }); load(); } catch (err) { setError(errorMessage(err, t("Couldn't mark it done. Try again."))); }
  };
  return (
    <div className="space-y-4">
      <SubChips items={ROUTINE_CHIPS} label={t('Routines, measures and your private records')} />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Checkups')}</h1>
        <button type="button" onClick={() => setModal({ checkup: null })} className={`${buttonClass} min-h-[44px]`}>{t('+ New checkup')}</button>
      </div>
      <div className="space-y-1 text-sm text-gray-600 dark:text-life-100" data-private>
        <p>{t("Only visible to you. Life Is doesn't give medical advice.")}</p>
        <p>{t('If your morning reminder is on, it names checkups that are coming up or were due.')}</p>
        <HowThisWorks>
          <p>{t("Say how often and when the last one was, and you'll see when the next one is due. Choose Done today when you go.")}</p>
          <p>{t('Your checkups are in your own full download. Bring that download back in to get them back.')}</p>
        </HowThisWorks>
      </div>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {list.length === 0 && <p className={`${cardClass} text-sm text-gray-600 dark:text-life-100`}>{t('Add your last checkup to see when the next one is due.')}</p>}
      {GROUPS.map(([id, title, states]) => {
        const rows = list.filter((c) => states.includes(c.state));
        if (rows.length === 0) return null;
        return (
          <section key={id} className="space-y-2" aria-label={title} data-group={id}>
            <h2 className="text-sm font-semibold text-life-700 dark:text-life-100">{title}</h2>
            <ul className="space-y-3">
              {rows.map((c) => (
                <li key={c.id} className={`${cardClass} space-y-2`} data-checkup={c.name} data-state={c.state}>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <h3 className="break-words font-semibold text-life-800 dark:text-life-50">{c.name}</h3>
                      <p className="text-xs text-gray-600 dark:text-life-200">{every(c)}{c.last_on ? ` · ${t('last: {day}', { day: shortDay(c.last_on) })}` : ''}</p>
                      <p className="text-sm text-gray-800 dark:text-life-50" data-next>{when(c)}</p>
                      {c.cost_cents !== null && <p className="text-xs text-gray-600 dark:text-life-200" data-cost>{t('Cost: {cost}', { cost: dollarsText(c.cost_cents) })}</p>}
                      {c.note && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-gray-600 dark:text-life-200" data-note><NoteText of={c.note} /></p>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => markDone(c)} className={`${buttonClass} min-h-[44px]`} aria-label={t('Mark {name} done today', { name: c.name })}>{t('Done today')}</button>
                    <button type="button" onClick={() => setModal({ checkup: c })} className={`${quietButtonClass} min-h-[44px]`} aria-label={t('Change {name}', { name: c.name })}>{t('Change')}</button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {modal && (
        <Modal title={modal.checkup ? t('Change {name}', { name: modal.checkup.name }) : t('New checkup')} onClose={() => setModal(null)}>
          <CheckupForm checkup={modal.checkup} onDone={done} onGone={done} />
        </Modal>
      )}
    </div>
  );
}
