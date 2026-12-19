import { useState } from 'react';
import axios from 'axios';
import { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage } from './ui';
import { t } from '../lang.js';

const SIZES = ['AA', 'AAA', 'C', 'D', '9V', 'CR2032', 'CR2025', 'CR2016', 'LR44'];
const OTHER = 'other';

/** "Takes 4 AA", or "Takes AA" when no count was said. */
export const takesText = (b) => (b.count ? t('Takes {n} {size}', { n: b.count, size: b.size }) : t('Takes {size}', { size: b.size }));

/** Puts one line on the grocery list, unless that size is already on it. Says what happened. */
async function addToList(size, count, forNames) {
  const { data } = await axios.post('/api/kitchen/grocery/once', {
    label: t('{size} batteries', { size }), quantity: count || null, note: forNames.length ? t('For {name}', { name: forNames.join(', ') }) : null,
  });
  return data.added ? t('Added to the grocery list.') : t('Already on the list.');
}

/** The Batteries part of a thing: what it takes, a button to put them on the grocery list, and a way to say or change it. */
export default function Batteries({ item, onChanged }) {
  const b = item.batteries;
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const known = b && SIZES.includes(b.size);
  const [size, setSize] = useState(b ? (known ? b.size : OTHER) : 'AA');
  const [typed, setTyped] = useState(b && !known ? b.size : '');
  const [count, setCount] = useState(b?.count ? String(b.count) : '');

  const save = async (e) => {
    e.preventDefault();
    const chosen = size === OTHER ? typed.trim() : size;
    if (!chosen) { setError(t('Type the size of the batteries.')); return; }
    const n = count.trim() === '' ? null : Number(count);
    if (n !== null && !(Number.isInteger(n) && n >= 1)) { setError(t('How many is a whole number, 1 or more.')); return; }
    try {
      const { data } = await axios.put(`/api/things/items/${item.id}`, { name: item.name, quantity: item.quantity, unit: item.unit, place_id: item.place_id, low_at: item.low_at, note: item.note, values: item.values, batteries: { size: chosen, count: n } });
      setEditing(false); setError(''); setMessage(''); onChanged?.(data);
    } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  const remove = async () => {
    try {
      const { data } = await axios.put(`/api/things/items/${item.id}`, { name: item.name, quantity: item.quantity, unit: item.unit, place_id: item.place_id, low_at: item.low_at, note: item.note, values: item.values, batteries: null });
      setEditing(false); setError(''); setMessage(''); onChanged?.(data);
    } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  const add = async () => {
    try { setError(''); setMessage(await addToList(b.size, b.count, [item.name])); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };

  // One part of the Power card on a thing's page (with Powers and Charged by), so no card of its own.
  return (
    <div className="space-y-2" data-batteries>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-medium text-life-800 dark:text-life-50">{t('Batteries')}</h3>
        {!editing && !b && <button type="button" onClick={() => setEditing(true)} className={`${quietButtonClass} min-h-[44px]`} data-batteries-add>{t('+ Add batteries')}</button>}
        {!editing && b && <button type="button" onClick={() => setEditing(true)} className="inline-flex min-h-11 items-center text-sm text-life-600 hover:underline dark:text-life-200">{t('Change')}</button>}
      </div>
      {!b && !editing ? null : editing ? (
        <form onSubmit={save} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('Size')}>
              <select value={size} onChange={(e) => setSize(e.target.value)} className={`${inputClass} min-h-11`}>
                {SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
                <option value={OTHER}>{t('Other')}</option>
              </select>
            </Field>
            <Field label={t('How many')}><input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/[^0-9]/g, ''))} className={`${inputClass} min-h-11`} /></Field>
            {size === OTHER && <Field label={t('Other size')}><input value={typed} onChange={(e) => setTyped(e.target.value)} className={`${inputClass} min-h-11`} /></Field>}
          </div>
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {b && <button type="button" onClick={remove} className={quietButtonClass}>{t('Take off')}</button>}
            <button type="button" onClick={() => { setEditing(false); setError(''); }} className={quietButtonClass}>{t('Cancel')}</button>
            <button type="submit" className={buttonClass}>{t('Save')}</button>
          </div>
        </form>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-gray-800 dark:text-life-50" data-batteries-takes>{takesText(b)}</p>
          <button type="button" onClick={add} className={quietButtonClass} data-batteries-list>{t('Add to grocery list')}</button>
          {message && <p className="text-sm text-gray-700 dark:text-life-100" role="status">{message}</p>}
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}

/** Everything that takes batteries, by size, each size with a button for the grocery list. */
export function BatteriesView({ items }) {
  const [said, setSaid] = useState({});
  const [error, setError] = useState('');
  const by = new Map();
  for (const i of items) {
    if (!i.batteries || i.gone) continue;
    const g = by.get(i.batteries.size) ?? { size: i.batteries.size, names: [], count: 0, all: true };
    g.names.push(i.name);
    if (i.batteries.count) g.count += i.batteries.count; else g.all = false;
    by.set(i.batteries.size, g);
  }
  const groups = [...by.values()].sort((a, b) => (SIZES.indexOf(a.size) + 1 || 99) - (SIZES.indexOf(b.size) + 1 || 99) || a.size.localeCompare(b.size));
  if (groups.length === 0) return <div className={`${cardClass} text-center text-sm text-gray-500 dark:text-life-200`} data-batteries-empty>{t('No batteries yet. Add the batteries a thing takes on its page.')}</div>;
  const add = async (g) => {
    try { setError(''); setSaid({ ...said, [g.size]: await addToList(g.size, g.count > 0 && g.all ? g.count : null, g.names) }); } catch (err) { setError(errorMessage(err, t("Couldn't save"))); }
  };
  return (
    <section className={cardClass} aria-label={t('Batteries')} data-batteries-view>
      <ul className="divide-y divide-life-50 dark:divide-life-700">
        {groups.map((g) => (
          <li key={g.size} className="flex flex-wrap items-center gap-2 py-2" data-battery-size={g.size}>
            <span className="min-w-0 flex-1 text-sm text-gray-800 dark:text-life-50"><strong>{g.size}</strong>: {g.names.join(', ')}{said[g.size] && <span className="block text-xs text-gray-600 dark:text-life-200" role="status">{said[g.size]}</span>}</span>
            <button type="button" onClick={() => add(g)} className={quietButtonClass}>{t('Add to grocery list')}</button>
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
    </section>
  );
}
