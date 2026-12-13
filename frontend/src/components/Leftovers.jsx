import { useEffect, useState } from 'react';
import axios from 'axios';
import PlacePicker from './PlacePicker';
import { FoodDatalist, useFoodSuggestions } from './FoodSuggestions';
import Modal, { Field, inputClass, buttonClass, quietButtonClass, cardClass, errorMessage } from './ui';
import { dateLocale, plural, t } from '../lang.js';

const KEEP_DAYS = 3;
const dayWords = (day) => new Date(`${day}T00:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short', month: 'short', day: 'numeric' });

/** When the last safe day is, in words: the day and how long that is. */
export const eatByWords = (l) => (l.days_left < 0 ? t('Past its last day ({day})', { day: dayWords(l.eat_by) })
  : l.days_left === 0 ? t('Last day. Eat it today.')
    : l.days_left === 1 ? t('Eat by tomorrow ({day})', { day: dayWords(l.eat_by) })
      : t('Eat by {day} ({n} days)', { day: dayWords(l.eat_by), n: l.days_left }));

/**
 * Save or change a leftover. After cooking, `recipe` is what was cooked, and the name starts as its title.
 * It keeps 3 days unless changed. "Counts as a food" also puts it in the pantry, so recipes can use it.
 */
export function LeftoverForm({ recipe, leftover, onDone }) {
  const [form, setForm] = useState(() => ({
    label: leftover ? leftover.label : recipe?.title || '',
    portions: leftover?.portions ?? '',
    keep_days: String(KEEP_DAYS),
    eat_by: leftover?.eat_by || '',
    as_food: false, food_name: '', food_quantity: '', food_unit: '', place_id: '',
  }));
  const [places, setPlaces] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const suggested = useFoodSuggestions(form.as_food ? form.food_name : '');
  useEffect(() => { if (form.as_food) axios.get('/api/things/places').then(({ data }) => setPlaces(data)).catch(() => {}); }, [form.as_food]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const portions = form.portions === '' ? null : Number(form.portions);
      if (leftover) {
        await axios.put(`/api/kitchen/leftovers/${leftover.id}`, { label: form.label, portions, ...(form.eat_by ? { eat_by: form.eat_by } : {}) });
      } else {
        await axios.post('/api/kitchen/leftovers', {
          label: form.label, recipe_id: recipe?.id ?? null, portions, keep_days: form.keep_days === '' ? null : Number(form.keep_days),
          as_food: form.as_food,
          ...(form.as_food ? { food_name: form.food_name, food_quantity: form.food_quantity === '' ? null : Number(form.food_quantity), food_unit: form.food_unit || null, place_id: form.place_id === '' ? null : form.place_id } : {}),
        });
      }
      onDone();
    } catch (err) {
      setError(errorMessage(err, t("Couldn't save it. Try again.")));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-3" data-leftover-form>
      <Field label={t('What it is *')}><input required autoFocus value={form.label} maxLength={120} onChange={set('label')} placeholder={t('e.g. Chili')} className={inputClass} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Portions (optional)')}><input type="number" inputMode="decimal" min="0" step="any" value={form.portions} onChange={set('portions')} className={inputClass} /></Field>
        {leftover
          ? <Field label={t('Eat by')}><input type="date" value={form.eat_by} onChange={set('eat_by')} className={inputClass} /></Field>
          : <Field label={t('Keeps (days)')}><input type="number" inputMode="numeric" min="0" step="1" value={form.keep_days} onChange={set('keep_days')} className={inputClass} /></Field>}
      </div>
      {!leftover && <p className="text-xs text-gray-600 dark:text-life-200">{t('Most keep 3 days. Fish keeps 2. Frozen keeps months.')}</p>}
      {!leftover && (
        <>
          <label className="flex min-h-[44px] items-center gap-2 text-sm text-gray-700 dark:text-life-100">
            <input type="checkbox" checked={form.as_food} onChange={(e) => setForm({ ...form, as_food: e.target.checked })} className="h-5 w-5" /> {t('Counts as a food')}
          </label>
          {form.as_food && (
            <div className="space-y-3 rounded-lg bg-life-50 p-3 dark:bg-life-700" data-as-food>
              <p className="text-sm text-gray-700 dark:text-life-100">{t('Recipes see it as food you have, and cooking with it uses it up.')}</p>
              <Field label={t('Food it counts as *')}><input value={form.food_name} onChange={set('food_name')} list="leftover-foods" placeholder={t('e.g. cooked chicken')} className={inputClass} /></Field>
              <FoodDatalist id="leftover-foods" names={suggested} />
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('How much')}><input type="number" inputMode="decimal" min="0" step="any" value={form.food_quantity} onChange={set('food_quantity')} className={inputClass} /></Field>
                <Field label={t('Unit')}><input list="leftover-units" value={form.food_unit} onChange={set('food_unit')} placeholder="cup, lb, g" className={inputClass} /></Field>
              </div>
              <datalist id="leftover-units">{['g', 'kg', 'oz', 'lb', 'ml', 'l', 'cup', 'tbsp', 'tsp'].map((u) => <option key={u} value={u} />)}</datalist>
              <Field label={t('Where (the fridge if you leave it)')}>
                <PlacePicker value={form.place_id} places={places} onPlaces={setPlaces} onChange={(id) => setForm((f) => ({ ...f, place_id: id }))} />
              </Field>
            </div>
          )}
        </>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <div className="flex justify-end"><button type="submit" disabled={busy || (form.as_food && !form.food_name.trim())} className={`${buttonClass} min-h-[44px]`}>{leftover ? t('Save') : t('Save leftovers')}</button></div>
    </form>
  );
}

/** The sheet that opens after cooking: "Save leftovers" for a recipe. */
export function SaveLeftoversSheet({ recipe, onDone, onClose }) {
  return (
    <Modal title={t('Save leftovers: {title}', { title: recipe.title })} onClose={onClose}>
      <LeftoverForm recipe={recipe} onDone={onDone} />
    </Modal>
  );
}

/** The question after cooking: anything left over? Opens the sheet to save it. */
export function LeftoverAsk({ recipe, onSaved }) {
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <>
      <span className="inline-flex flex-wrap items-center gap-2" data-leftover-ask>
        <button type="button" onClick={() => setOpen(true)} className={`${quietButtonClass} min-h-[44px]`}>{t('Save leftovers')}</button>
        <button type="button" onClick={() => setGone(true)} className="min-h-[44px] px-2 text-sm text-gray-600 hover:underline dark:text-life-200">{t('No leftovers')}</button>
      </span>
      {open && <SaveLeftoversSheet recipe={recipe} onClose={() => setOpen(false)} onDone={() => { setOpen(false); setGone(true); if (onSaved) onSaved(); }} />}
    </>
  );
}

const small = `${quietButtonClass} min-h-[44px]`;

/** Leftovers on the Pantry page: what to eat first, with Ate it, Used it, Tossed, Change and Delete. */
export function LeftoversSection({ adult, onChanged }) {
  const [list, setList] = useState(null);
  const [form, setForm] = useState(null);       // 'new' or the leftover being changed
  const [asking, setAsking] = useState(null);   // the id waiting for "Delete it?" to be answered
  const [error, setError] = useState('');
  const load = () => axios.get('/api/kitchen/leftovers').then(({ data }) => setList(data)).catch(() => setList([]));
  useEffect(() => { load(); }, []);
  const run = async (call, fallback) => {
    setError('');
    try { await call(); await load(); if (onChanged) onChanged(); } catch (err) { setError(errorMessage(err, fallback)); }
    setAsking(null);
  };
  if (list === null) return null;
  // Nothing saved: no card. An adult keeps one quiet row, because this is the only place on the Pantry page to add a leftover by hand.
  if (list.length === 0) {
    if (!adult && !form) return null;
    return (
      <div data-section="leftovers">
        {adult && <button type="button" onClick={() => setForm('new')} className={`${small} w-full justify-start`}>{t('+ Add a leftover')}</button>}
        {form && (
          <Modal title={t('Add a leftover')} onClose={() => setForm(null)}>
            <LeftoverForm leftover={null} onDone={() => { setForm(null); load(); if (onChanged) onChanged(); }} />
          </Modal>
        )}
      </div>
    );
  }
  return (
    <section className={`${cardClass} space-y-2`} data-section="leftovers">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">{t('Leftovers')}</h2>
        {adult && <button type="button" onClick={() => setForm('new')} className={small}>{t('+ Add a leftover')}</button>}
      </div>
      {(
        <ul className="divide-y divide-life-100 dark:divide-life-700">
          {list.map((l) => (
            <li key={l.id} data-leftover={l.label} className="space-y-1 py-2">
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium text-gray-800 dark:text-life-50">{l.label}</span>
                {l.portions != null && <span className="text-xs text-gray-500 dark:text-life-300">{plural(l.portions, '{n} portion', '{n} portions')}</span>}
              </p>
              <p className={`text-sm ${l.days_left <= 1 ? 'font-medium text-honey-700' : 'text-gray-600 dark:text-life-200'}`}>{eatByWords(l)}</p>
              {(l.as_food || l.planned_on || l.place) && (
                <p className="text-xs text-gray-500 dark:text-life-300">
                  {l.as_food && l.food_name ? `${t('Counts as {name}.', { name: l.food_name })} ` : ''}{l.place ? `${t('In {place}.', { place: l.place })} ` : ''}{l.planned_on ? t('On the plan {day}.', { day: dayWords(l.planned_on) }) : ''}
                </p>
              )}
              {adult && (asking === l.id ? (
                <div className="space-y-2 rounded-lg bg-red-50 p-3 dark:bg-life-700" data-delete-ask>
                  <p className="text-sm text-gray-800 dark:text-life-50">{t('Delete {name}? It goes to the trash for 30 days.', { name: l.label })}</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => run(() => axios.delete(`/api/kitchen/leftovers/${l.id}`), t("Couldn't delete it. Try again."))} className="min-h-[44px] rounded-lg border border-red-300 px-3 text-sm text-red-700 dark:text-red-300">{t('Delete')}</button>
                    <button type="button" onClick={() => setAsking(null)} className={small}>{t('Keep it')}</button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button type="button" onClick={() => run(() => axios.post(`/api/kitchen/leftovers/${l.id}/close`, { outcome: 'eaten' }), t("Couldn't save that. Try again."))} className={small}>{t('Ate it')}</button>
                  <button type="button" onClick={() => run(() => axios.post(`/api/kitchen/leftovers/${l.id}/close`, { outcome: 'used' }), t("Couldn't save that. Try again."))} className={small}>{t('Used it')}</button>
                  <button type="button" onClick={() => run(() => axios.post(`/api/kitchen/leftovers/${l.id}/close`, { outcome: 'tossed' }), t("Couldn't save that. Try again."))} className={small}>{t('Tossed')}</button>
                  <button type="button" onClick={() => setForm(l)} className={small}>{t('Change')}</button>
                  <button type="button" onClick={() => setAsking(l.id)} className="min-h-[44px] px-2 text-sm text-red-700 hover:underline dark:text-red-300">{t('Delete')}</button>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {form && (
        <Modal title={form === 'new' ? t('Add a leftover') : t('Change {title}', { title: form.label })} onClose={() => setForm(null)}>
          <LeftoverForm leftover={form === 'new' ? null : form} onDone={() => { setForm(null); load(); if (onChanged) onChanged(); }} />
        </Modal>
      )}
    </section>
  );
}
