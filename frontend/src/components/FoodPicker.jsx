import { useEffect, useState } from 'react';
import axios from 'axios';
import { buttonClass, errorMessage, inputClass, quietButtonClass } from './ui';
import { t } from '../lang.js';

/**
 * What one of your foods is counted as, for its numbers in every recipe and in the pantry (core/ nutrition.ts):
 * a food from the USDA table that ships inside Life Is, one of your own recipes ("pizza sauce"), or the numbers
 * from its label, for a food the table doesn't have. Used by "Check the matches" and by a pantry food's numbers.
 */

/** The label and unit of each number, in the order they are listed. */
export const LABELS = () => ({
  kcal: [t('Calories'), ''], protein: [t('Protein'), 'g'], fat: [t('Fat'), 'g'], carbs: [t('Carbs'), 'g'], fiber: [t('Fiber'), 'g'],
  sugar: [t('Sugar'), 'g'], sodium: [t('Sodium'), 'mg'], sat_fat: [t('Saturated fat'), 'g'], trans_fat: [t('Trans fat'), 'g'],
  mono_fat: [t('Monounsaturated fat'), 'g'], poly_fat: [t('Polyunsaturated fat'), 'g'], cholesterol: [t('Cholesterol'), 'mg'],
  calcium: [t('Calcium'), 'mg'], iron: [t('Iron'), 'mg'], potassium: [t('Potassium'), 'mg'], magnesium: [t('Magnesium'), 'mg'],
  phosphorus: [t('Phosphorus'), 'mg'], zinc: [t('Zinc'), 'mg'], copper: [t('Copper'), 'mg'], selenium: [t('Selenium'), 'µg'],
  vit_a: [t('Vitamin A'), 'µg'], vit_c: [t('Vitamin C'), 'mg'], vit_d: [t('Vitamin D'), 'µg'], vit_e: [t('Vitamin E'), 'mg'],
  vit_k: [t('Vitamin K'), 'µg'], thiamin: [t('Thiamin (B1)'), 'mg'], riboflavin: [t('Riboflavin (B2)'), 'mg'], niacin: [t('Niacin (B3)'), 'mg'],
  vit_b6: [t('Vitamin B6'), 'mg'], folate: [t('Folate'), 'µg'], vit_b12: [t('Vitamin B12'), 'µg'], choline: [t('Choline'), 'mg'],
  caffeine: [t('Caffeine'), 'mg'], alcohol: [t('Alcohol'), 'g'],
});
export const UP_FRONT = ['fat', 'carbs', 'fiber'];

/** A number as a label shows it: whole calories and milligrams, grams to one place under 10. */
export function shown(value, unit) {
  if (value == null) return '';
  const n = unit === 'g' && value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
  return `${n.toLocaleString()}${unit ? ` ${unit}` : ''}`;
}

export function Rows({ keys, numbers, labels }) {
  return (
    <dl className="text-sm">
      {keys.filter((k) => numbers[k] != null).map((k) => (
        <div key={k} className="flex justify-between gap-3 border-t border-life-100 py-1.5 first:border-t-0 dark:border-life-700">
          <dt className="text-gray-700 dark:text-life-100">{labels[k][0]}</dt><dd className="text-gray-900 dark:text-life-50">{shown(numbers[k], labels[k][1])}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Big protein and calories, the way the recipe's box shows them. */
export function BigTwo({ numbers }) {
  return (
    <div className="flex gap-2">
      <div className="flex-1 rounded-xl bg-life-50 px-3 py-2 dark:bg-life-700" data-big="protein"><b className="block text-2xl leading-tight text-gray-900 dark:text-life-50">{shown(numbers.protein ?? 0, 'g')}</b><span className="text-xs text-gray-600 dark:text-life-200">{t('protein')}</span></div>
      <div className="flex-1 rounded-xl bg-life-50 px-3 py-2 dark:bg-life-700" data-big="kcal"><b className="block text-2xl leading-tight text-gray-900 dark:text-life-50">{shown(numbers.kcal ?? 0, '')}</b><span className="text-xs text-gray-600 dark:text-life-200">{t('calories')}</span></div>
    </div>
  );
}

/** How a unit is said in a list to pick from. */
export const unitWord = (u) => ({
  '': t('each'), serving: t('servings'), batch: t('batches'), g: t('grams'), oz: t('ounces'), cup: t('cups'), tbsp: t('tablespoons'), tsp: t('teaspoons'),
  slice: t('slices'), clove: t('cloves'), stick: t('sticks'),
}[u] ?? u);

/** The words under a match: what it was counted as, and how. */
export function countedAs(match) {
  if (!match?.counted_as) return t('Not counted yet.');
  if (match.from === 'label') return t('Counted as {food}, from your label.', { food: match.counted_as });
  if (match.from === 'recipe') return t('Counted as your recipe {food}.', { food: match.counted_as });
  return t('Counted as {food}', { food: match.counted_as });
}

const tabClass = (on) => `${quietButtonClass} flex-1 !px-2 ${on ? '!border-life-600 !bg-life-600 !text-white' : ''}`;

/**
 * Pick what a food is: a food in the table, one of your recipes, or its label. `recipeId` is the recipe being
 * looked at, so it isn't offered as its own ingredient. `start` opens a tab ('food', 'recipe', 'label').
 */
export default function FoodPicker({ ingredientId, name, recipeId = null, start = null, onSaved }) {
  const [current, setCurrent] = useState(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState(start);
  const [error, setError] = useState('');
  useEffect(() => {
    axios.get(`/api/kitchen/nutrition/matches/${ingredientId}`).then(({ data }) => {
      setCurrent(data);
      setTab((now) => now ?? (data.from === 'label' ? 'label' : data.from === 'recipe' ? 'recipe' : 'food'));
    }).catch(() => setTab((now) => now ?? 'food')).finally(() => setReady(true));
  }, [ingredientId]);
  const save = async (body) => {
    setError('');
    try { const { data } = await axios.put(`/api/kitchen/nutrition/matches/${ingredientId}`, body); onSaved(data); return true; } catch (err) { setError(errorMessage(err, t("That couldn't be saved. Try again."))); return false; }
  };
  // What it is now is read first, so the tabs open filled in (a label to fix, a recipe and what it makes).
  if (!tab || !ready) return null;
  return (
    <div className="mt-2 space-y-2 rounded-xl bg-life-50 p-2 dark:bg-life-700" data-food-picker>
      <div className="flex gap-1" role="group" aria-label={t('Count it as')}>
        <button type="button" className={tabClass(tab === 'food')} aria-pressed={tab === 'food'} onClick={() => setTab('food')}>{t('A food')}</button>
        <button type="button" className={tabClass(tab === 'recipe')} aria-pressed={tab === 'recipe'} onClick={() => setTab('recipe')}>{t('Your recipe')}</button>
        <button type="button" className={tabClass(tab === 'label')} aria-pressed={tab === 'label'} onClick={() => setTab('label')} data-tab="label">{t('Its label')}</button>
      </div>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {tab === 'food' && <FindFood start={name} onPick={(usda) => save({ usda_id: usda })} />}
      {tab === 'recipe' && <FindRecipe start={name} skip={recipeId} current={current?.from === 'recipe' ? current : null} onPick={save} />}
      {tab === 'label' && <LabelForm name={name} current={current?.label ?? null} onSave={(label) => save({ label })} />}
    </div>
  );
}

function FindFood({ start, onPick }) {
  const [q, setQ] = useState(start);
  const [found, setFound] = useState(null);
  useEffect(() => {
    const words = q.trim();
    if (!words) { setFound([]); return undefined; }
    const wait = setTimeout(() => { axios.get('/api/kitchen/nutrition/search', { params: { q: words } }).then(({ data }) => setFound(data)).catch(() => setFound([])); }, 250);
    return () => clearTimeout(wait);
  }, [q]);
  return (
    <div className="space-y-1">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Find a food')} placeholder={t('Find a food')} className={inputClass} />
      {found && found.length === 0 && <p className="px-1 text-xs text-gray-600 dark:text-life-200">{t('No foods match those words. If it has a label, type the label instead.')}</p>}
      <ul className="max-h-60 overflow-auto">
        {(found ?? []).slice(0, 12).map((f) => (
          <li key={f.id}><button type="button" onClick={() => onPick(f.id)} className="min-h-11 w-full rounded-lg px-2 py-1.5 text-left text-sm text-gray-800 hover:bg-white dark:text-life-50 dark:hover:bg-life-800">{f.name}</button></li>
        ))}
      </ul>
      <button type="button" onClick={() => onPick(null)} className="min-h-11 px-2 text-sm text-life-700 underline dark:text-life-100">{t('None of these: leave it uncounted')}</button>
    </div>
  );
}

/** One of your recipes, and how much the whole recipe makes, for lines that use cups or pieces of it. */
function FindRecipe({ start, skip, current, onPick }) {
  const [q, setQ] = useState(current ? '' : start);
  const [found, setFound] = useState(null);
  const [chosen, setChosen] = useState(current ? { id: current.recipe_id, title: current.counted_as } : null);
  const [makes, setMakes] = useState(current?.makes_quantity != null ? String(current.makes_quantity) : '');
  const [unit, setUnit] = useState(current?.makes_unit ?? 'cup');
  useEffect(() => {
    if (chosen) return undefined;
    const wait = setTimeout(() => {
      axios.get('/api/kitchen/recipes', { params: q.trim() ? { q: q.trim() } : {} })
        .then(({ data }) => setFound((Array.isArray(data) ? data : data.recipes ?? []).filter((r) => r.id !== skip)))
        .catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(wait);
  }, [q, chosen, skip]);
  if (chosen) {
    return (
      <div className="space-y-2" data-recipe-chosen>
        <p className="text-sm font-semibold text-gray-900 dark:text-life-50">{chosen.title}</p>
        <p className="text-xs text-gray-600 dark:text-life-200">{t('Lines that say a batch, servings or a weight need nothing more. For cups or pieces, say how much the whole recipe makes.')}</p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col text-sm text-gray-700 dark:text-life-100">{t('The whole recipe makes')}
            <input type="number" inputMode="decimal" min="0" step="any" value={makes} onChange={(e) => setMakes(e.target.value)} className={`${inputClass} mt-1 !w-24`} data-makes />
          </label>
          <label className="text-sm text-gray-700 dark:text-life-100"><span className="sr-only">{t('Unit')}</span>
            <input list="makes-units" value={unit} onChange={(e) => setUnit(e.target.value)} className={`${inputClass} !w-32`} aria-label={t('Unit')} />
            <datalist id="makes-units">{['cup', 'tbsp', 'g', 'oz', 'lb', 'quart', 'pieces', 'cookies', 'balls'].map((u) => <option key={u} value={u} />)}</datalist>
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} onClick={() => onPick({ recipe_id: chosen.id, makes_quantity: Number(makes) > 0 ? Number(makes) : null, makes_unit: Number(makes) > 0 ? unit.trim() || null : null })} data-recipe-save>{t('Use this recipe')}</button>
          <button type="button" className={quietButtonClass} onClick={() => setChosen(null)}>{t('Pick another')}</button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Find a recipe')} placeholder={t('Find a recipe')} className={inputClass} />
      {found && found.length === 0 && <p className="px-1 text-xs text-gray-600 dark:text-life-200">{t('No recipes match those words.')}</p>}
      <ul className="max-h-60 overflow-auto">
        {(found ?? []).slice(0, 12).map((r) => (
          <li key={r.id}><button type="button" onClick={() => setChosen({ id: r.id, title: r.title })} className="min-h-11 w-full rounded-lg px-2 py-1.5 text-left text-sm text-gray-800 hover:bg-white dark:text-life-50 dark:hover:bg-life-800">{r.title}</button></li>
        ))}
      </ul>
    </div>
  );
}

const MAIN = ['kcal', 'protein', 'fat', 'carbs', 'fiber', 'sugar', 'sodium'];
const MORE = ['sat_fat', 'trans_fat', 'cholesterol', 'vit_d', 'calcium', 'iron', 'potassium'];
const asText = (v) => (v == null ? '' : String(v));

/**
 * The numbers from a food's label, for one serving as the label says it. They can be read from the label's words
 * or a photo of it, on this device; the person checks them before saving.
 */
export function LabelForm({ name, current, onSave }) {
  const labels = LABELS();
  const [label, setLabel] = useState(() => ({
    name: current?.name ?? '', serving_quantity: asText(current?.serving_quantity ?? 1), serving_unit: current?.serving_unit ?? '', serving_grams: asText(current?.serving_grams),
    values: Object.fromEntries([...MAIN, ...MORE].map((k) => [k, asText(current?.values?.[k])])),
  }));
  const [more, setMore] = useState(MORE.some((k) => current?.values?.[k] != null));
  const [words, setWords] = useState(null);
  const [progress, setProgress] = useState(null);
  const [note, setNote] = useState('');
  const set = (part) => setLabel((now) => ({ ...now, ...part }));
  const setValue = (k, v) => setLabel((now) => ({ ...now, values: { ...now.values, [k]: v } }));
  const weightUnit = /^(g|grams?|oz|ounces?|lbs?|pounds?|kg)$/i.test(label.serving_unit.trim());
  const fill = (read) => {
    setLabel((now) => ({
      ...now,
      serving_quantity: read.serving_quantity != null ? String(Math.round(read.serving_quantity * 100) / 100) : now.serving_quantity,
      serving_unit: read.serving_unit ?? now.serving_unit,
      serving_grams: read.serving_grams != null ? String(read.serving_grams) : now.serving_grams,
      values: { ...now.values, ...Object.fromEntries(Object.entries(read.values ?? {}).map(([k, v]) => [k, String(v)])) },
    }));
    if (Object.keys(read.values ?? {}).some((k) => MORE.includes(k))) setMore(true);
    setNote(read.found > 0 ? t('Check each number against the label before saving.') : t('No numbers were found. Type them from the label.'));
  };
  const readWords = async (text) => {
    setNote('');
    try { const { data } = await axios.post('/api/kitchen/nutrition/read-label', { text }); fill(data); setWords(null); } catch (err) { setNote(errorMessage(err, t("Couldn't read that. Type the numbers instead."))); }
  };
  const choose = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNote('');
    setProgress(t('Getting the reader ready…'));
    try {
      const { readPhotos } = await import('./readPhoto');
      const text = await readPhotos([file], setProgress);
      if (!text.trim()) { setNote(t("Couldn't read any words from that photo. Try again straight on and in good light, or type the numbers.")); return; }
      await readWords(text);
    } catch { setNote(t("The photo couldn't be read on this device. You can type the numbers instead.")); } finally { setProgress(null); }
  };
  const send = () => onSave({
    name: label.name.trim() || null, serving_quantity: Number(label.serving_quantity) || null, serving_unit: label.serving_unit.trim() || null,
    serving_grams: weightUnit || label.serving_grams.trim() === '' ? null : Number(label.serving_grams),
    values: Object.fromEntries(Object.entries(label.values).filter(([, v]) => v.trim() !== '' && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)])),
  });
  const box = (k) => (
    <label key={k} className="block text-sm text-gray-700 dark:text-life-100">{labels[k][0]}{labels[k][1] ? ` (${labels[k][1]})` : ''}
      <input type="number" inputMode="decimal" min="0" step="any" value={label.values[k]} onChange={(e) => setValue(k, e.target.value)} className={`${inputClass} mt-1`} data-label-value={k} />
    </label>
  );
  return (
    <div className="space-y-3" data-label-form>
      <div className="flex flex-wrap gap-2">
        <label className={`${quietButtonClass} cursor-pointer`}>
          {t('Photo of the label')}
          <input type="file" accept="image/*" onChange={choose} disabled={progress !== null} className="sr-only" aria-label={t('Take or pick a photo of the Nutrition Facts')} />
        </label>
        <button type="button" className={quietButtonClass} onClick={() => setWords(words === null ? '' : null)} aria-expanded={words !== null}>{t('Paste the words')}</button>
      </div>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('A photo is read on this device and is not kept.')}</p>
      {words !== null && (
        <div className="space-y-2">
          <textarea rows={4} value={words} onChange={(e) => setWords(e.target.value)} className={inputClass} aria-label={t('The words on the label')} data-label-words />
          <button type="button" className={quietButtonClass} disabled={!words.trim()} onClick={() => readWords(words)} data-label-read>{t('Fill in from these words')}</button>
        </div>
      )}
      {progress && <p className="text-sm text-gray-600 dark:text-life-200" role="status">{progress}</p>}
      {note && <p className="text-sm text-gray-700 dark:text-life-100" role="status">{note}</p>}
      <label className="block text-sm text-gray-700 dark:text-life-100">{t('Name (optional)')}
        <input value={label.name} onChange={(e) => set({ name: e.target.value })} placeholder={name} className={`${inputClass} mt-1`} maxLength={80} />
      </label>
      <fieldset>
        <legend className="mb-1 text-sm text-gray-700 dark:text-life-100">{t('Serving size, as the label says it')}</legend>
        <div className="flex flex-wrap items-center gap-2">
          <input type="number" inputMode="decimal" min="0" step="any" value={label.serving_quantity} onChange={(e) => set({ serving_quantity: e.target.value })} className={`${inputClass} !w-20`} aria-label={t('How many')} data-serving-quantity />
          <input list="label-units" value={label.serving_unit} onChange={(e) => set({ serving_unit: e.target.value })} placeholder={t('tbsp, bar, g')} className={`${inputClass} !w-28`} aria-label={t('Unit')} data-serving-unit />
          <datalist id="label-units">{['g', 'tbsp', 'tsp', 'cup', 'oz', 'piece', 'bar', 'slice', 'ml'].map((u) => <option key={u} value={u} />)}</datalist>
          {!weightUnit && (
            <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-life-100">
              <input type="number" inputMode="decimal" min="0" step="any" value={label.serving_grams} onChange={(e) => set({ serving_grams: e.target.value })} className={`${inputClass} !w-20`} aria-label={t('Grams in one serving')} data-serving-grams />
              {t('g')}
            </label>
          )}
        </div>
        {!weightUnit && <p className="mt-1 text-xs text-gray-500 dark:text-life-300">{t('The grams are in brackets after the serving, like 2 tbsp (32 g).')}</p>}
      </fieldset>
      <div className="grid grid-cols-2 gap-2">{MAIN.map(box)}</div>
      <button type="button" className={quietButtonClass} onClick={() => setMore(!more)} aria-expanded={more}>{more ? t('Fewer numbers') : t('More from the label')}</button>
      {more && <div className="grid grid-cols-2 gap-2">{MORE.map(box)}</div>}
      <button type="button" className={buttonClass} onClick={send} data-label-save>{t('Save the label')}</button>
    </div>
  );
}
