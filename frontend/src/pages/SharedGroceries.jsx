import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { buttonClass, cardClass, errorMessage, inputClass } from '../components/ui';
import { useAllergyStatus } from '../components/Allergies';
import { t } from '../lang.js';

/**
 * The family's grocery list as a kid or a helper sees it: plain, with no prices (those are money, and are for adults).
 * Anyone here can check an item off. A kid can add to it; a helper can't (the server holds that line, see server/src/kinds.ts).
 */
export default function SharedGroceries({ user }) {
  const [items, setItems] = useState(null);
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');
  const kid = user.kind === 'kid';
  const [allergy] = useAllergyStatus(kid); // a helper has no access to it
  const load = useCallback(() => { axios.get('/api/kitchen/grocery').then(({ data }) => setItems(data)).catch((err) => { setItems([]); setError(errorMessage(err, t("Couldn't open the list"))); }); }, []);
  useEffect(() => { load(); }, [load]);
  if (!items) return null;
  const tick = async (item) => {
    setError('');
    try { await axios.post(`/api/kitchen/grocery/${item.id}/tick`, { done: !item.done, put_away: false }); load(); } catch (err) { setError(errorMessage(err, t("Couldn't check that off"))); }
  };
  const add = async (e) => {
    e.preventDefault();
    if (!label.trim()) return;
    setError('');
    try { await axios.post('/api/kitchen/grocery', { label: label.trim() }); setLabel(''); load(); } catch (err) { setError(errorMessage(err, t("Couldn't add that"))); }
  };
  const open = items.filter((i) => !i.done);
  const done = items.filter((i) => i.done);
  const row = (item) => (
    <li key={item.id}>
      <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl px-2 text-sm text-gray-800 dark:text-life-50">
        <input type="checkbox" checked={item.done} onChange={() => tick(item)} className="h-5 w-5 flex-none accent-life-600" />
        <span className={`min-w-0 break-words ${item.done ? 'text-gray-500 line-through dark:text-life-300' : ''}`}>{[item.quantity, item.unit, item.label].filter((x) => x !== null && x !== '').join(' ')}{!item.done && allergy.grocery_ids.includes(item.id) && <span className="ml-2 rounded bg-honey-100 px-1.5 text-[11px] font-medium text-honey-700" data-check-label>{t('Check the label')}</span>}</span>
      </label>
    </li>
  );
  return (
    <section className="space-y-4" data-shared-groceries data-keep-controls>
      <h1 className="font-display text-xl font-bold text-life-800 dark:text-life-50">{t('Groceries')}</h1>
      <p className="text-sm text-gray-700 dark:text-life-100">{t("The family's list.")} {kid ? t('Add what is needed, and check things off as they go in the buggy.') : t('Check things off as they go in the buggy.')}</p>
      {kid && (
        <form onSubmit={add} className="flex gap-2" aria-label={t('Add to the list')}>
          <input value={label} onChange={(e) => setLabel(e.target.value)} aria-label={t('What to add')} placeholder={t('What is needed')} className={`${inputClass} min-h-[44px]`} />
          <button type="submit" className={`${buttonClass} min-h-[44px] flex-none`}>{t('Add')}</button>
        </form>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className={cardClass}>
        {open.length === 0 && <p className="text-sm text-gray-600 dark:text-life-200">{t('Nothing is needed right now.')}</p>}
        <ul className="space-y-1" aria-label={t('To get')}>{open.map(row)}</ul>
        {done.length > 0 && (
          <>
            <h2 className="mt-3 text-xs font-medium text-gray-600 dark:text-life-200">{t('Checked off')}</h2>
            <ul className="space-y-1" aria-label={t('Checked off')}>{done.map(row)}</ul>
          </>
        )}
      </div>
    </section>
  );
}
