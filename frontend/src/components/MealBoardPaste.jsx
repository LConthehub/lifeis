import { useState } from 'react';
import axios from 'axios';
import { Field, inputClass, buttonClass, errorMessage } from './ui';

const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const boxClass = 'h-5 w-5 shrink-0 rounded border-life-300 text-life-600';

/**
 * Recipes and a grocery list from what MealBoard shares by email or message, for anyone without its export file.
 * The paste is looked over first: each recipe and each thing to buy can be unchecked, and what Life Is already has
 * is left out. Nothing is kept until Bring in. The recipes go in as one change, then the list, as if typed.
 */
export default function MealBoardPaste({ onDone }) {
  const [text, setText] = useState('');
  const [look, setLook] = useState(null);       // { recipes, groceries, skipped }
  const [leftRecipes, setLeftRecipes] = useState(new Set());
  const [leftThings, setLeftThings] = useState(new Set());
  const [done, setDone] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const read = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      setLook((await axios.post('/api/kitchen/mealboard/paste/read', { text })).data);
      setLeftRecipes(new Set()); setLeftThings(new Set());
    } catch (err) { setError(errorMessage(err, "Couldn't read that")); }
    setBusy(false);
  };
  const flip = (set, setter, i) => { const next = new Set(set); if (next.has(i)) next.delete(i); else next.add(i); setter(next); };

  const recipes = look ? look.recipes.map((r, i) => ({ ...r, i })) : [];
  const newRecipes = recipes.filter((r) => !r.already && !r.why);
  const chosenRecipes = newRecipes.filter((r) => !leftRecipes.has(r.i));
  const things = look ? look.groceries.map((g, i) => ({ ...g, i })) : [];
  const newThings = things.filter((g) => !g.already);
  const chosenThings = newThings.filter((g) => !leftThings.has(g.i));

  const bringIn = async () => {
    setError(''); setBusy(true);
    const answer = { added: 0, already: 0, things: 0, failed: [] };
    try {
      if (chosenRecipes.length > 0) {
        // Every recipe not chosen is left out, so one already here or one that can't be kept is never brought twice.
        const leave = recipes.filter((r) => !chosenRecipes.includes(r)).map((r) => r.i);
        const { data } = await axios.post('/api/kitchen/mealboard/paste', { text, leave });
        answer.added = data.added; answer.already = data.already; answer.failed = data.failed;
      }
      if (chosenThings.length > 0) {
        try {
          const { data } = await axios.post('/api/kitchen/grocery/paste', { lines: chosenThings.map((g) => g.text) });
          answer.things = data.added;
        } catch (err) {
          throw new Error(`${errorMessage(err, "The grocery list couldn't be added.")}${answer.added > 0 ? ' The recipes are in. Paste it again to add the list: nothing is added twice.' : ''}`);
        }
      }
      setDone(answer); setLook(null);
    } catch (err) { setError(err?.response ? errorMessage(err, "Couldn't bring them in") : err?.message || "Couldn't bring them in"); }
    setBusy(false);
  };

  if (done) {
    return (
      <div className="space-y-3" data-done="mealboard-paste">
        <p className="text-sm text-life-800 dark:text-life-50">
          {done.added + done.things === 0 ? 'Nothing new was added.' : [
            done.added > 0 && `${plural(done.added, 'recipe', 'recipes')} added`,
            done.things > 0 && `${plural(done.things, 'thing', 'things')} added to the grocery list`,
          ].filter(Boolean).join(', ') + '.'}
          {done.already > 0 && ` ${plural(done.already, 'recipe was', 'recipes were')} already in Life Is.`}
        </p>
        {done.failed.length > 0 && <p className="text-xs text-red-700 dark:text-red-300">Not kept: {done.failed.map((f) => `${f.name} (${f.why})`).join('; ')}</p>}
        <div className="text-right"><button type="button" onClick={() => onDone(done)} className={`${buttonClass} min-h-[44px]`}>Done</button></div>
      </div>
    );
  }

  if (look) {
    const already = recipes.filter((r) => r.already);
    const refused = recipes.filter((r) => r.why);
    const thereThings = things.filter((g) => g.already);
    const count = chosenRecipes.length + chosenThings.length;
    return (
      <div className="space-y-3" data-look="mealboard-paste">
        <p className="text-sm font-medium text-life-800 dark:text-life-50">
          {newRecipes.length + newThings.length === 0 ? 'Nothing new to bring in.' : 'Uncheck anything you want to leave out.'}
        </p>
        {newRecipes.length > 0 && (
          <fieldset className="space-y-1">
            <legend className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-life-300">Recipes</legend>
            {newRecipes.map((r) => (
              <label key={r.i} className="flex min-h-[44px] items-center gap-3 text-sm text-gray-800 dark:text-life-50">
                <input type="checkbox" className={boxClass} checked={!leftRecipes.has(r.i)} onChange={() => flip(leftRecipes, setLeftRecipes, r.i)} />
                <span className="min-w-0 flex-1 break-words">{r.title}
                  <span className="block text-xs text-gray-500 dark:text-life-300">{plural(r.ingredients, 'ingredient', 'ingredients')}{r.tags.length > 0 && `, tags: ${r.tags.join(', ')}`}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {newThings.length > 0 && (
          <fieldset className="space-y-1">
            <legend className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-life-300">Grocery list</legend>
            {newThings.map((g) => (
              <label key={g.i} className="flex min-h-[44px] items-center gap-3 text-sm text-gray-800 dark:text-life-50">
                <input type="checkbox" className={boxClass} checked={!leftThings.has(g.i)} onChange={() => flip(leftThings, setLeftThings, g.i)} />
                <span className="min-w-0 flex-1 break-words">{g.label}{g.amount && <span className="ml-2 text-gray-500 dark:text-life-300">{g.amount}</span>}</span>
              </label>
            ))}
          </fieldset>
        )}
        {already.length > 0 && <p className="break-words text-xs text-gray-500 dark:text-life-300">Already in Life Is, so left out: {already.map((r) => r.title).join(', ')}.</p>}
        {thereThings.length > 0 && <p className="break-words text-xs text-gray-500 dark:text-life-300">Already on the list, so left out: {thereThings.map((g) => g.label).join(', ')}.</p>}
        {refused.length > 0 && <p className="break-words text-xs text-red-700 dark:text-red-300">Can't be kept: {refused.map((r) => `${r.title} (${r.why})`).join('; ')}</p>}
        {look.skipped > 0 && <p className="text-xs text-gray-500 dark:text-life-300">{plural(look.skipped, 'part', 'parts')} of the paste couldn't be read and will be left out.</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex items-center justify-between gap-2">
          <button type="button" onClick={() => setLook(null)} className="min-h-[44px] px-2 text-sm text-life-700 underline dark:text-life-200">Back</button>
          <button type="button" onClick={bringIn} disabled={busy || count === 0} className={`${buttonClass} min-h-[44px]`}>{busy ? 'Bringing in…' : `Bring in ${count}`}</button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={read} className="space-y-3">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-600 dark:text-life-100">
        <li>In MealBoard, open a recipe or your shopping list and share it to yourself by email or message.</li>
        <li>Copy the whole email or message and paste it here. You can paste several at once.</li>
      </ol>
      <p className="text-xs text-gray-500 dark:text-life-300">Have MealBoard's export zip? Use "Many, from another app" instead: it brings in more. What you paste is read by Life Is and sent nowhere else.</p>
      <Field label="What MealBoard sent">
        <textarea rows={9} autoFocus value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
      </Field>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end"><button type="submit" disabled={busy || !text.trim()} className={`${buttonClass} min-h-[44px]`}>{busy ? 'Reading…' : 'Look it over'}</button></div>
    </form>
  );
}
