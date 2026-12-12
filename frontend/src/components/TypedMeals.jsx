import { useState } from 'react';
import axios from 'axios';
import { inputClass, buttonClass, errorMessage } from './ui';
import { dateLocale, plural, t } from '../lang.js';

/**
 * The planned meals that were typed in by name: no recipe behind them, and not leftovers. Each name once.
 * They have no ingredient list, so the grocery list can't be worked out for them.
 */
export const typedMeals = (meals) => [...new Set((meals ?? [])
  .filter((m) => !m.recipe_id && !m.leftover && !m.leftover_id && (m.title ?? '').trim())
  .map((m) => m.title.trim()))];

/** "Tacos", "Tacos and Pizza night", "Tacos, Pizza night, Soup, and 2 more". */
export function mealNames(titles) {
  const shown = titles.slice(0, 3);
  if (titles.length > 3) shown.push(plural(titles.length - 3, '{n} more', '{n} more'));
  try { return new Intl.ListFormat(dateLocale(), { type: 'conjunction' }).format(shown); } catch { return shown.join(', '); }
}

/**
 * Said where a list is made from the week and some meals were only typed in: which ones, why nothing is listed
 * for them, and a box that puts what they need straight on the grocery list.
 */
export default function TypedMealsAdd({ titles }) {
  const [text, setText] = useState('');
  const [added, setAdded] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (titles.length === 0) return null;
  const add = async (e) => {
    e.preventDefault();
    const label = text.trim();
    if (!label) return;
    setError(''); setBusy(true);
    try { await axios.post('/api/kitchen/grocery', { label }); setAdded((all) => [...all, label]); setText(''); } catch (err) { setError(errorMessage(err, t("Couldn't add it"))); }
    setBusy(false);
  };
  return (
    <section className="space-y-2 rounded-lg bg-life-50/60 px-3 py-3 dark:bg-life-800" data-typed-meals>
      <p className="text-sm text-gray-800 dark:text-life-50">
        {plural(titles.length, "{names} has no recipe, so Life Is can't tell what it needs.", "{names} have no recipe, so Life Is can't tell what they need.", { names: mealNames(titles) })}
      </p>
      <form onSubmit={add} className="flex w-full min-w-0 gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Add something: 2 lb chicken thighs')} aria-label={t('Add to the list')} className={`${inputClass} min-h-[44px]`} />
        <button type="submit" disabled={busy || !text.trim()} className={`${buttonClass} min-h-[44px]`}>{t('Add')}</button>
      </form>
      {added.length > 0 && <p className="text-sm text-gray-600 dark:text-life-100" role="status" data-typed-added>{t('On the list: {items}.', { items: added.join(', ') })}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </section>
  );
}
