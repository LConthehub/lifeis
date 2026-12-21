/**
 * Allergy label check and swaps (core/src/allergens.ts does the matching; these screens only show it).
 *
 * Off until a person picks an allergen in Settings. Life Is looks for the words the household chose and says which it
 * found and the day it looked. It never says a food is safe or free of anything. A photo of a label is read on this
 * device (the same reader the recipe photos use), so nothing is sent anywhere.
 */
import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { HowThisWorks, inputClass, buttonClass, quietButtonClass, errorMessage } from './ui';
import { OnOffBox } from './OnOff';
import ServiceRow from './ServiceRow';
import { t, said } from '../lang.js';
import { saidCheck } from '../saidLines.js';
import { saidAllergen } from '../saidThings.js';

const API = '/api/kitchen/allergies';
const flagClass = 'rounded bg-honey-100 px-1.5 text-[11px] font-medium text-honey-700';

/** What is watched, the last check of each food, and the grocery lines that say "Check the label". */
export function useAllergyStatus(enabled = true) {
  const [status, setStatus] = useState({ on: false, foods: [], grocery_ids: [] });
  const load = useCallback(() => { if (enabled) axios.get(`${API}/status`).then(({ data }) => setStatus(data)).catch(() => {}); }, [enabled]);
  useEffect(() => { load(); }, [load]);
  return [status, load];
}

/** The flags on each ingredient line of one recipe, by the line's id. */
export function useRecipeFlags(id) {
  const [flags, setFlags] = useState({ on: false, flags: {}, people: [] });
  useEffect(() => {
    let live = true;
    axios.get(`${API}/recipes/${id}`).then(({ data }) => { if (live) setFlags(data); }).catch(() => {});
    return () => { live = false; };
  }, [id]);
  return flags;
}

/** The recipes that hold a watched word, for the list's mark and filter. */
export function useFlaggedRecipes() {
  const [flagged, setFlagged] = useState({ on: false, ids: [] });
  useEffect(() => { axios.get(`${API}/recipes`).then(({ data }) => setFlagged(data)).catch(() => {}); }, []);
  return flagged;
}

/** The flags on meals typed by name (no recipe), by the meal's id. Asked again when the meals change. */
export function useMealFlags(meals) {
  const [flags, setFlags] = useState({});
  const typed = (meals || []).filter((m) => !m.recipe_id && m.title);
  const key = JSON.stringify(typed.map((m) => [m.id, m.title]));
  useEffect(() => {
    const list = JSON.parse(key);
    if (list.length === 0) { setFlags({}); return undefined; }
    let live = true;
    axios.post(`${API}/meals`, { texts: list.map(([, title]) => title) }).then(({ data }) => {
      if (!live) return;
      const out = {};
      list.forEach(([id], i) => { if (data.flags[i]?.length) out[id] = data.flags[i]; });
      setFlags(out);
    }).catch(() => {});
    return () => { live = false; };
  }, [key]);
  return flags;
}

/** The app's own limit, once, where a list of food is shown and an allergen is watched. */
export function AllergyLine({ status }) {
  if (!status || !status.on || !status.line) return null;
  return <p className="text-xs text-gray-600 dark:text-life-200" data-allergy-line>{said(status.line)}</p>;
}

/** Under one ingredient line: each watched word found, and its swap. */
export function LineFlags({ flags }) {
  if (!flags || flags.length === 0) return null;
  return (
    <span className="mt-0.5 block text-xs" data-allergy-flags>
      {flags.map((f) => (
        <span key={`${f.allergen}-${f.word}`} className="mr-2 inline-block" data-allergy-flag={f.allergen}>
          <span className={flagClass}>{saidAllergen(f.label)}: {f.word}</span>
          {f.swap && <span className="ml-1 text-gray-600 dark:text-life-200" data-allergy-swap>{t('Swap: {swap}', { swap: said(f.swap) })}</span>}
        </span>
      ))}
    </span>
  );
}

/** A small mark on a recipe card. */
export function RecipeMark() {
  return <span className={flagClass} data-allergy-mark>{t('Has a watched word')}</span>;
}

/** On a meal planned from a recipe: what the recipe holds, by allergen ("Dairy: milk, butter"). Its page shows each line and swap. */
export function RecipeFound({ found }) {
  if (!found || found.length === 0) return <span className="ml-1"><RecipeMark /></span>;
  return (
    <span className="mt-0.5 block text-xs" data-allergy-recipe>
      {found.map((f) => (
        <span key={f.allergen} className={`${flagClass} mr-2 inline-block`} data-allergy-flag={f.allergen}>{saidAllergen(f.label)}: {f.words.join(', ')}</span>
      ))}
    </span>
  );
}

/** "Check the label" on a grocery line, always, while the line is flagged. */
export function CheckLabelNote({ onOpen }) {
  return (
    <button type="button" onClick={onOpen} className={`ml-2 inline-flex min-h-[44px] items-center rounded px-1 text-xs font-medium text-honey-700 underline dark:text-honey-100`} data-check-label>{t('Check the label')}</button>
  );
}

/** The last check of a food, in words that never promise anything. */
export function LastCheck({ check }) {
  if (!check || !check.line) return null;
  return (
    <p className="text-sm text-gray-800 dark:text-life-50" data-allergy-last>
      {saidCheck(check.line)}
      {check.text && <span className="mt-1 block text-xs text-gray-500 dark:text-life-300">{t('Text checked: {text}', { text: check.text })}</span>}
    </p>
  );
}

/**
 * Check a label: take or pick a photo of the ingredients (read on this device), or type or paste the words.
 * `ingredientId` keeps the day and what was found on the food. Adults only: the page shows the last check to a kid.
 */
export function LabelCheck({ ingredientId, status, onChecked }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(null);
  const last = ingredientId ? (status?.foods || []).find((f) => f.ingredient_id === ingredientId) : null;
  // Nothing at all until someone picks an allergen in Settings: people who don't need it never see it (owner, Dec 9, 2026).
  if (!status || !status.on) return null;
  const run = async (words) => {
    setError('');
    try {
      const { data } = await axios.post(`${API}/check`, { text: words, ingredient_id: ingredientId || null });
      setResult(data);
      onChecked?.();
    } catch (err) { setError(errorMessage(err, t("Couldn't check that. Try again."))); }
  };
  const choose = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setProgress(t('Getting the reader ready…'));
    try {
      const { readPhotos } = await import('./readPhoto');
      const words = await readPhotos([file], setProgress);
      if (!words.trim()) { setError(t("Couldn't read any words from that photo. Try again straight on and in good light, or type the ingredients.")); return; }
      setText(words);
      await run(words);
    } catch { setError(t("The photo couldn't be read on this device. You can type the ingredients instead.")); } finally { setProgress(null); }
  };
  const shown = result || (last ? { line: last.line, text: last.text, found: last.found.map((h) => ({ ...h, label: h.allergen })) } : null);
  return (
    <div className="space-y-2" data-label-check>
      <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Check a label')}</h3>
      <label className="block text-sm text-gray-800 dark:text-life-50">
        <span className="mb-1 block text-xs text-gray-600 dark:text-life-200">{t('Type or paste the ingredients')}</span>
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} className={inputClass} data-label-text />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => run(text)} disabled={!text.trim() || progress !== null} className={buttonClass} data-label-run>{t('Check')}</button>
        <label className={`${quietButtonClass} cursor-pointer`}>
          {t('Take or pick a photo')}
          <input type="file" accept="image/*" onChange={choose} disabled={progress !== null} className="sr-only" aria-label={t('Take or pick a photo of the ingredients')} data-label-file />
        </label>
      </div>
      <p className="text-xs text-gray-500 dark:text-life-300">{t('A photo is read on this device and is not kept.')}</p>
      {progress && <p className="text-sm text-gray-600 dark:text-life-200" role="status">{progress}</p>}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {shown && (
        <div className="rounded-lg bg-life-50 p-3 text-sm text-gray-800 dark:bg-life-700 dark:text-life-50" data-label-result>
          <p>{saidCheck(shown.line)}</p>
          {shown.found.length > 0 && (
            <p className="mt-1 flex flex-wrap gap-1">{shown.found.map((f) => <mark key={`${f.allergen}-${f.word}`} className="rounded bg-honey-100 px-1.5 text-honey-700">{f.word}</mark>)}</p>
          )}
          {shown.found.filter((f) => f.swap).map((f) => <p key={`s-${f.word}`} className="mt-1 text-xs">{t('{word}, swap: {swap}', { word: f.word, swap: said(f.swap) })}</p>)}
          {shown.text && <p className="mt-2 break-words text-xs text-gray-600 dark:text-life-200">{t('Text checked: {text}', { text: shown.text })}</p>}
        </div>
      )}
    </div>
  );
}

/** One word with its swap: edit it, remove it, or put the built-in one back. */
function SwapRow({ row, onSave, onReset }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(row.text);
  if (editing) {
    return (
      <li className="space-y-1 py-1" data-swap-row={row.word}>
        <label className="block text-xs text-gray-600 dark:text-life-200">{t('Swap for {word}', { word: row.word })}
          <input value={value} onChange={(e) => setValue(e.target.value)} className={inputClass} data-swap-input />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={async () => { await onSave(row.word, value); setEditing(false); }} className={buttonClass} data-swap-save>{t('Save')}</button>
          <button type="button" onClick={() => { setValue(row.text); setEditing(false); }} className={quietButtonClass}>{t('Cancel')}</button>
        </div>
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-center gap-x-2 py-1 text-sm" data-swap-row={row.word}>
      <span className="min-w-0 flex-1 text-gray-800 dark:text-life-50"><b>{row.word}</b>: {row.removed ? <span className="text-gray-500">{t('no swap')}</span> : said(row.text)}</span>
      <button type="button" onClick={() => { setValue(row.text); setEditing(true); }} className="inline-flex min-h-[44px] items-center text-xs underline" data-swap-edit>{t('Change')}</button>
      {!row.removed && <button type="button" onClick={() => onSave(row.word, '')} className="inline-flex min-h-[44px] items-center text-xs underline">{t('Remove')}</button>}
      {(row.changed || row.removed) && <button type="button" onClick={() => onReset(row.word)} className="inline-flex min-h-[44px] items-center text-xs underline">{t('Put back')}</button>}
    </li>
  );
}

function AllergenBox({ a, onChange, setError }) {
  const [person, setPerson] = useState(a.person || '');
  const [word, setWord] = useState('');
  const [swapWord, setSwapWord] = useState('');
  const [swapText, setSwapText] = useState('');
  const send = async (call) => { setError(''); try { onChange((await call()).data); } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); } };
  const own = a.words.filter((w) => w.id !== null);
  const built = a.words.filter((w) => w.id === null);
  return (
    <div className="border-t border-life-100 py-2 dark:border-life-700" data-allergen={a.key}>
      <OnOffBox name={`allergen-${a.key}`} label={saidAllergen(a.label)} checked={a.watching} onChange={(on) => send(() => axios.put(`${API}/watch`, { allergen: a.key, on, person: on ? person : null }))} />
      {a.watching && (
        <div className="space-y-3 pl-8">
          <label className="block text-xs text-gray-600 dark:text-life-200">{t('Who it is for (optional)')}
            <input value={person} onChange={(e) => setPerson(e.target.value)} onBlur={() => { if (person !== (a.person || '')) send(() => axios.put(`${API}/watch`, { allergen: a.key, on: true, person })); }} className={inputClass} data-allergen-person />
          </label>
          <details>
            <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-medium text-life-700 dark:text-life-100">{t('Words to look for ({n})', { n: a.words.length })}</summary>
            <p className="text-xs text-gray-600 dark:text-life-200" data-allergen-words>{built.map((w) => w.word).join(', ')}</p>
            {own.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-2">
                {own.map((w) => (
                  <li key={w.id} className="flex items-center gap-1 rounded-full bg-life-50 pl-3 text-sm dark:bg-life-700">{w.word}
                    <button type="button" onClick={() => send(() => axios.delete(`${API}/words/${w.id}`))} aria-label={t('Remove {word}', { word: w.word })} className="min-h-[44px] min-w-[44px]">×</button>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-2 flex gap-2">
              <input value={word} onChange={(e) => setWord(e.target.value)} placeholder={t('Add a word of your own')} aria-label={t('Add a word for {name}', { name: saidAllergen(a.label) })} className={inputClass} data-word-input />
              <button type="button" disabled={!word.trim()} onClick={async () => { await send(() => axios.post(`${API}/words`, { allergen: a.key, word })); setWord(''); }} className={quietButtonClass} data-word-add>{t('Add')}</button>
            </div>
          </details>
          <details>
            <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-medium text-life-700 dark:text-life-100">{t('Swaps ({n})', { n: a.swaps.filter((s) => !s.removed).length })}</summary>
            <ul className="divide-y divide-life-50 dark:divide-life-700">
              {a.swaps.map((s) => <SwapRow key={s.word} row={s}
                onSave={(w, swapped) => send(() => axios.put(`${API}/swaps`, { allergen: a.key, word: w, swap: swapped }))}
                onReset={(w) => send(() => axios.post(`${API}/swaps/reset`, { allergen: a.key, word: w }))} />)}
            </ul>
            <div className="mt-2 space-y-2">
              <input value={swapWord} onChange={(e) => setSwapWord(e.target.value)} placeholder={t('Word, like kefir')} aria-label={t('A word to add a swap for, under {name}', { name: saidAllergen(a.label) })} className={inputClass} />
              <input value={swapText} onChange={(e) => setSwapText(e.target.value)} placeholder={t('What to use instead')} aria-label={t('What to use instead')} className={inputClass} />
              <button type="button" disabled={!swapWord.trim() || !swapText.trim()} onClick={async () => { await send(() => axios.put(`${API}/swaps`, { allergen: a.key, word: swapWord, swap: swapText })); setSwapWord(''); setSwapText(''); }} className={quietButtonClass}>{t('Add a swap')}</button>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}

/** The setup screen in Settings. */
export function AllergySetup() {
  const [setup, setSetup] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { axios.get(API).then(({ data }) => setSetup(data)).catch(() => setError(t("Couldn't load this. Try again in a moment."))); }, []);
  // Folded into one row like the other Settings rows, so people who don't need it see a single line (owner, Dec 9, 2026).
  const watched = setup ? setup.allergens.filter((a) => a.watching).map((a) => saidAllergen(a.label)) : [];
  return (
    <ServiceRow title={t('Allergies')} line={t('Flags recipe ingredients and checks labels for the words you choose.')} on={watched.length > 0}
      status={watched.length === 0 ? t('Off') : watched.length <= 2 ? watched.join(', ') : t('On, {n}', { n: watched.length })} anchors={['allergies']}>
    <div data-allergy-setup>
      {setup && <p className="text-sm text-gray-800 dark:text-life-50" data-allergy-line>{said(setup.line)}</p>}
      {setup && setup.allergens.map((a) => <AllergenBox key={a.key} a={a} setError={setError} onChange={setSetup} />)}
      <HowThisWorks>
        <p>{t('Pick the allergens your household watches. Recipes show a flag on any ingredient line that holds one of the words, with a swap when there is one.')}</p>
        <p className="mt-2">{t('On a pantry food or a grocery line, "Check a label" looks at the ingredients you type, paste or photograph. A photo is read on this device.')}</p>
        <p className="mt-2">{t('You can add words of your own and change any swap. Your changes are kept for the household. The starting list stays as it was.')}</p>
      </HowThisWorks>
      {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
    </div>
    </ServiceRow>
  );
}
