import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import SubChips, { ROUTINE_CHIPS } from '../components/SubChips';
import { Dots } from '../components/Icon';
import Modal, { Field, HowThisWorks, buttonClass, cardClass, errorMessage, inputClass, quietButtonClass, toDateInput } from '../components/ui';
import { useSignInKind } from '../components/signInKind';
import { countDay, countWords } from '../dayCounts.js';
import { t } from '../lang.js';

/**
 * Day counts: how long since a day, or until one (core/src/dayCounters.ts). A past one can be set to today in one tap, with Undo in
 * the same place. Only the person who made one sees it until they uncheck Just me. A kid looks at the shared ones.
 */
export default function DayCountsPage() {
  const kid = useSignInKind() === 'kid';
  const [view, setView] = useState(null);
  const [failed, setFailed] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [editing, setEditing] = useState(null);   // {} for a new one, or the one being changed
  const load = useCallback(() => {
    axios.get('/api/day-counters').then(({ data }) => { setView(data); setFailed(''); }).catch((err) => setFailed(errorMessage(err, t("Couldn't open the day counts. Try again."))));
  }, []);
  useEffect(() => { load(); }, [load]);
  if (failed && !view) return <p className="text-sm text-red-600" role="alert">{failed}</p>;
  if (!view) return null;
  // The changed one stays where it is on the page, so Undo is under the same finger. The next visit puts it in its order.
  const step = async (c, undo) => {
    setError('');
    setBusy(c.id);
    try {
      const { data } = await (undo ? axios.delete(`/api/day-counters/${c.id}/again`) : axios.post(`/api/day-counters/${c.id}/again`));
      setView((now) => ({ ...now, counters: now.counters.map((one) => (one.id === data.id ? data : one)) }));
    } catch (err) { setError(errorMessage(err, t("Couldn't change it. Try again."))); } finally { setBusy(null); }
  };
  const row = (c) => {
    const again = view.can_change && (c.when === 'since' || c.can_undo);
    return (
      <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3" data-day-count={c.name}>
        <div className="min-w-0 flex-1 basis-44">
          <p className="break-words font-medium text-gray-800 dark:text-life-50" aria-live="polite">{countWords(c)}</p>
          <p className="text-xs text-gray-600 dark:text-life-200">
            <Dots parts={[countDay(c.day), c.added_by ? t('Added by {name}', { name: c.added_by }) : !c.just_me && t('Shared with the household')]} />
          </p>
        </div>
        {view.can_change && (
          <div className="flex items-center gap-1">
            {again && (
              <button type="button" disabled={busy === c.id} onClick={() => step(c, c.can_undo)} className={quietButtonClass}
                aria-label={c.can_undo ? t('Undo: {name}', { name: c.name }) : t('Again today: {name}', { name: c.name })}>{c.can_undo ? t('Undo') : t('Again today')}</button>
            )}
            <button type="button" onClick={() => setEditing(c)} aria-label={t('Change {name}', { name: c.name })} className="min-h-11 px-2 text-sm text-life-700 underline dark:text-life-200">{t('Change')}</button>
          </div>
        )}
      </li>
    );
  };
  return (
    <div className="space-y-4" data-day-counts data-keep-controls>
      {!kid && <SubChips items={ROUTINE_CHIPS} label="Routines and measures" />}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Day counts')}</h1>
        {view.can_change && <button type="button" onClick={() => setEditing({})} className={buttonClass}>{t('+ Add')}</button>}
      </div>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <section className={`${cardClass} space-y-2`} aria-label={t('Day counts')}>
        {view.counters.length > 0 ? <ul className="-my-3 divide-y divide-life-100 dark:divide-life-700">{view.counters.map(row)}</ul>
          : <p className="text-sm text-gray-700 dark:text-life-100">{view.can_change ? t('Add a day, like your last haircut or your next trip, to see how far away it is.') : t('Nothing is shared with you yet.')}</p>}
      </section>
      {view.can_change && (
        <HowThisWorks>
          <p>{t('A past day shows how long ago it was. A day ahead shows how long is left.')}</p>
          <p>{t('When a day ahead passes, it starts counting how long ago. It stays until you remove it.')}</p>
          <p>{t('For something that comes due again, like a filter, use Upkeep.')}</p>
        </HowThisWorks>
      )}
      {editing && (
        <Modal title={editing.id ? editing.name : t('Add a day count')} onClose={() => setEditing(null)}>
          <CountForm counter={editing} onDone={() => { setEditing(null); load(); }} />
        </Modal>
      )}
    </div>
  );
}

function CountForm({ counter, onDone }) {
  const [form, setForm] = useState({ name: counter.name || '', day: counter.day || toDateInput(new Date()), justMe: counter.just_me !== false });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const mine = !counter.id || counter.mine;
  const run = async (work, fallback) => {
    setError('');
    setBusy(true);
    try { await work(); onDone(); } catch (err) { setError(errorMessage(err, fallback)); setBusy(false); }
  };
  const submit = (e) => {
    e.preventDefault();
    const body = { name: form.name, day: form.day, ...(mine ? { just_me: form.justMe } : {}) };
    run(() => (counter.id ? axios.put(`/api/day-counters/${counter.id}`, body) : axios.post('/api/day-counters', body)), t("That didn't save. Try again."));
  };
  const remove = () => {
    if (!window.confirm(t('Remove {name}? It stays in the trash for 30 days.', { name: counter.name }))) return;
    run(() => axios.delete(`/api/day-counters/${counter.id}`), t("Couldn't remove it. Try again."));
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label={t('Name *')}><input required autoFocus={!counter.id} maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('e.g. Haircut')} className={inputClass} /></Field>
      <Field label={t('Day, past or ahead *')}><input type="date" required min="1900-01-01" max="2199-12-31" value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} className={inputClass} /></Field>
      {mine && (
        <label className="flex min-h-[44px] cursor-pointer items-start gap-2 text-sm text-gray-800 dark:text-life-50">
          <input type="checkbox" checked={form.justMe} onChange={(e) => setForm({ ...form, justMe: e.target.checked })} className="mt-0.5 h-5 w-5 flex-none accent-life-600" />
          <span>{t('Just me')} <span className="block text-xs text-gray-500 dark:text-life-300">{form.justMe ? t("Others in the household won't see this.") : t('Everyone in the household sees it, and any adult can change it.')}</span></span>
        </label>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex items-center justify-between">
        {counter.id ? <button type="button" disabled={busy} onClick={remove} className="min-h-11 text-sm text-red-600 hover:underline dark:text-red-300">{t('Remove')}</button> : <span />}
        <button type="submit" disabled={busy} className={buttonClass}>{t('Save')}</button>
      </div>
    </form>
  );
}
