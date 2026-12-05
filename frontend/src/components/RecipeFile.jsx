import { useState } from 'react';
import axios from 'axios';
import { Field, buttonClass, errorMessage } from './ui';
import { bringRecipesIn, unpackRecipeFile } from './unpackRecipes';

const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** What the rest of a MealBoard export would bring (the look-over) or did bring (the answer after), as short plain lines. */
function boardLines(a, after) {
  const lines = [];
  if (a.days > 0) {
    lines.push(after
      ? `${plural(a.meals_added, 'meal', 'meals')} added across ${plural(a.days, 'day', 'days')}${a.meals_already > 0 ? `, ${a.meals_already} already there` : ''}. Of the meals read, ${a.linked} match a recipe and ${a.titled} are kept by name.`
      : a.meals_already > 0
        ? `${plural(a.days, 'day', 'days')} of meals in the file. ${plural(Math.max(0, a.meals - a.meals_already), 'meal', 'meals')} will be added, ${a.meals_already.toLocaleString('en-US')} already there.`
        : `${plural(a.days, 'day', 'days')} of meals (${plural(a.meals, 'meal', 'meals')}) will be added.`);
  }
  if (a.meal_names.added > 0 || a.meal_names.known > 0) lines.push(`${plural(a.meal_names.added, 'meal name', 'meal names')} ${after ? 'added' : 'will be added'}${a.meal_names.known > 0 ? `, ${a.meal_names.known} already yours` : ''}.`);
  if (a.weeks.added + a.weeks.already + a.weeks.not_added > 0) lines.push(`${plural(a.weeks.added, 'saved week', 'saved weeks')} ${after ? 'added' : 'will be added'} to Templates${a.weeks.already > 0 ? `, ${a.weeks.already} already there` : ''}${a.weeks.not_added > 0 ? `, ${a.weeks.not_added} with no meals left out` : ''}.`);
  if (a.aisles.count > 0) lines.push(a.aisles.saved ? `Your ${plural(a.aisles.count, 'aisle', 'aisles')} ${after ? 'are now' : 'will be'} the order of your grocery list.` : `${plural(a.aisles.count, 'aisle', 'aisles')} in the file. The order you already keep is not changed.`);
  if (a.suggestions.added > 0 || a.suggestions.known > 0) lines.push(`${plural(a.suggestions.added, 'name', 'names')} ${after ? 'added' : 'will be added'} to offer while you type${a.suggestions.known > 0 ? `, ${a.suggestions.known.toLocaleString('en-US')} already known` : ''}.`);
  if (a.skipped > 0) lines.push(`${plural(a.skipped, 'item', 'items')} couldn't be read and ${after ? 'were' : 'will be'} left out.`);
  return lines;
}
const boardNew = (a) => a.meals_added + a.meal_names.added + a.weeks.added + a.suggestions.added > 0 || a.aisles.saved;

/**
 * Bring many recipes in from another app's file: Paprika's export, recipe JSON, or a zip Life Is made. The file is
 * opened here in the page and looked over first, so what will happen is said before anything is kept.
 * Nothing is looked up or sent anywhere but to Life Is itself.
 */
export default function RecipeFile({ onDone }) {
  const [seen, setSeen] = useState(null);    // { body, photos, look, pictures, rest, restLook, restTooBig }
  const [progress, setProgress] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  const choose = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(''); setSeen(null); setDone(null); setName(file.name); setBusy(true);
    try {
      const { body, pictures, photos, rest, restTooBig } = await unpackRecipeFile(file);
      const look = (await axios.post('/api/kitchen/recipes/file/read', body)).data;
      // A MealBoard export's meals, menus and the rest are looked over too (nothing is kept), and brought in after its recipes.
      const restLook = rest ? (await axios.post('/api/kitchen/mealboard/read', rest)).data : null;
      setSeen({ body, photos, pictures, look, rest, restLook, restTooBig });
    } catch (err) {
      setError(err?.response ? errorMessage(err, "Couldn't read that file") : err?.message || "Couldn't read that file");
    }
    setBusy(false);
  };
  const bring = async () => {
    setError(''); setBusy(true); setProgress('');
    try {
      const total = await bringRecipesIn(seen.body, seen.photos, (n) => setProgress(`${n.toLocaleString('en-US')} of ${seen.body.sources.length.toLocaleString('en-US')} sent…`));
      // The meals match recipes by name, so they come in after the recipes.
      if (seen.rest) {
        try { total.board = (await axios.post('/api/kitchen/mealboard', seen.rest)).data; } catch (err) {
          throw new Error(`${errorMessage(err, "The meals and the rest couldn't be brought in.")} The recipes are in. Choose the file again to bring in the rest: nothing is added twice.`);
        }
      }
      setDone(total);
      setSeen(null);
    } catch (err) { setError(err?.message || "Couldn't import them"); }
    setBusy(false);
  };

  if (done) {
    return (
      <div className="space-y-3">
        <p role="status" className="rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-700 dark:text-life-50">
          Imported: {plural(done.added, 'recipe', 'recipes')} added, {done.already} already there, {done.failed.length} could not be read{done.pictures > 0 ? `, ${plural(done.pictures, 'picture', 'pictures')} kept` : ''}.
        </p>
        {done.board && boardLines(done.board, true).length > 0 && (
          <ul className="space-y-1 rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-700 dark:text-life-50" data-done="mealboard">
            {boardLines(done.board, true).map((line, i) => <li key={i}>{line}</li>)}
          </ul>
        )}
        <Failed list={done.failed} />
        <div className="text-right"><button type="button" onClick={() => onDone(done)} className={`${buttonClass} min-h-[44px]`}>Done</button></div>
      </div>
    );
  }
  const look = seen?.look;
  const restNew = seen?.restLook ? boardNew(seen.restLook) : false;
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-life-100">
        Choose the file Paprika exports (Paprika: Settings, Export, All recipes, which makes a <span className="font-medium">.paprikarecipes</span> file),
        a recipe <span className="font-medium">.json</span> file, or the zip you get from "Download all recipes" in another copy of Life Is.
        A MealBoard export zip is read too, the one the free export tool makes: its recipes, meals, saved weeks and more.
        The file is opened here and nothing is sent anywhere but to Life Is itself. Every recipe is kept word for word, and a recipe you already have is not added twice.
        A picture in the file is made smaller and kept as that recipe's picture.
      </p>
      <Field label="A file">
        <input type="file" accept=".paprikarecipes,.paprikarecipe,.zip,.json,.gz,application/zip,application/json" onChange={choose} disabled={busy}
          className="block min-h-[44px] w-full text-sm text-gray-700 dark:text-life-100" aria-label="Choose a file of recipes" />
      </Field>
      <p className="text-xs text-gray-500 dark:text-life-300">
        AnyList has no way to export, so there is nothing to import from it. A recipe pinned on Pinterest is a web page: open the pin's website
        and use "From a website".
      </p>
      {busy && !look && <p className="text-sm text-life-700 dark:text-life-200" role="status">Reading {name}…</p>}
      {busy && look && progress && <p className="text-sm text-life-700 dark:text-life-200" role="status">{progress}</p>}
      {look && (
        <div className="space-y-2 rounded-lg bg-life-50 p-3 text-sm dark:bg-life-700" data-look="recipes">
          <p className="font-medium text-life-800 dark:text-life-50">
            {plural(look.found, 'recipe', 'recipes')} found{look.already > 0 ? `, ${look.already} already in Life Is` : ''}{look.failed.length > 0 ? `, ${look.failed.length} that can't be read` : ''}.
          </p>
          <ul className="text-xs text-gray-600 dark:text-life-200">
            {look.first.map((title, i) => <li key={i} className="truncate">{title}</li>)}
            {look.found - look.failed.length > look.first.length && <li>and {look.found - look.failed.length - look.first.length} more</li>}
          </ul>
          {seen.pictures > 0 && (
            <p className="text-xs text-gray-600 dark:text-life-200" data-look="pictures">
              {look.pictures > 0 ? `${plural(look.pictures, 'picture', 'pictures')} will come in with them.` : 'No pictures will be added.'}
              {look.already > 0 && ' A recipe already in Life Is is not changed, so it is not given a picture.'}
            </p>
          )}
          <Failed list={look.failed} />
          {seen.restLook && boardLines(seen.restLook, false).length > 0 && (
            <ul className="space-y-1 border-t border-life-100 pt-2 text-xs text-gray-600 dark:border-life-600 dark:text-life-200" data-look="mealboard">
              {boardLines(seen.restLook, false).map((line, i) => <li key={i}>{line}</li>)}
            </ul>
          )}
          {seen.restTooBig && <p className="text-xs text-red-700 dark:text-red-300" data-look="mealboard-too-big">The meals, saved weeks and names in this file come to more than 7 MB, which is more than can be brought in at once. Only the recipes will come in.</p>}
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {look && (
        <div className="flex justify-end">
          <button type="button" onClick={bring} disabled={busy || (look.fresh === 0 && !restNew)} className={`${buttonClass} min-h-[44px]`}>
            {look.fresh === 0 && !restNew ? 'Nothing new to import' : busy ? 'Importing…' : look.fresh === 0 ? 'Import the rest' : `Import ${look.fresh}`}
          </button>
        </div>
      )}
    </div>
  );
}

function Failed({ list }) {
  if (list.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-xs text-red-700 dark:text-red-300" aria-label="Recipes that could not be read">
      {list.slice(0, 20).map((one, i) => <li key={i} className="break-words">{one.name}: {one.why}</li>)}
      {list.length > 20 && <li>and {list.length - 20} more</li>}
    </ul>
  );
}
