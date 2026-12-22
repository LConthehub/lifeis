import { useState } from 'react';
import axios from 'axios';
import { Field, buttonClass, errorMessage } from './ui';
import { bringRecipesIn, unpackRecipeFile } from './unpackRecipes';
import { dateLocale, plural, t } from '../lang.js';
import { rich } from './Rich';
import { TooMany, useRecipeRoom } from './PaidGate';

/** A count the way it was always written here: with thousands marked. */
const count = (n) => n.toLocaleString(dateLocale());

/** What the rest of a MealBoard export would bring (the look-over) or did bring (the answer after), as short plain lines. */
function boardLines(a, after) {
  const lines = [];
  if (a.days > 0) {
    const days = count(a.days);
    const left = Math.max(0, a.meals - a.meals_already);
    const meals = (n) => plural(n, '{n} meal', '{n} meals', { n: count(n) });
    lines.push(after
      ? (a.meals_already > 0
        ? plural(a.days, '{meals} added across {n} day, {already} already there. Of the meals read, {linked} match a recipe and {titled} are kept by name.', '{meals} added across {n} days, {already} already there. Of the meals read, {linked} match a recipe and {titled} are kept by name.', { n: days, meals: meals(a.meals_added), already: a.meals_already, linked: a.linked, titled: a.titled })
        : plural(a.days, '{meals} added across {n} day. Of the meals read, {linked} match a recipe and {titled} are kept by name.', '{meals} added across {n} days. Of the meals read, {linked} match a recipe and {titled} are kept by name.', { n: days, meals: meals(a.meals_added), linked: a.linked, titled: a.titled }))
      : a.meals_already > 0
        ? plural(a.days, '{n} day of meals in the file. {meals} will be added, {already} already there.', '{n} days of meals in the file. {meals} will be added, {already} already there.', { n: days, meals: meals(left), already: count(a.meals_already) })
        : plural(a.days, '{n} day of meals ({meals}) will be added.', '{n} days of meals ({meals}) will be added.', { n: days, meals: meals(a.meals) }));
  }
  if (a.meal_names.added > 0 || a.meal_names.known > 0) {
    const names = plural(a.meal_names.added, '{n} meal name', '{n} meal names', { n: count(a.meal_names.added) });
    lines.push(`${[after ? t('{names} added', { names }) : t('{names} will be added', { names }), a.meal_names.known > 0 && t('{n} already yours', { n: a.meal_names.known })].filter(Boolean).join(', ')}.`);
  }
  if (a.weeks.added + a.weeks.already + a.weeks.not_added > 0) {
    const weeks = plural(a.weeks.added, '{n} saved week', '{n} saved weeks', { n: count(a.weeks.added) });
    lines.push(`${[after ? t('{weeks} added to Templates', { weeks }) : t('{weeks} will be added to Templates', { weeks }), a.weeks.already > 0 && t('{n} already there', { n: a.weeks.already }), a.weeks.not_added > 0 && t('{n} with no meals left out', { n: a.weeks.not_added })].filter(Boolean).join(', ')}.`);
  }
  if (a.aisles.count > 0) {
    const n = count(a.aisles.count);
    lines.push(a.aisles.saved
      ? (after ? plural(a.aisles.count, 'Your {n} aisle are now the order of your grocery list.', 'Your {n} aisles are now the order of your grocery list.', { n }) : plural(a.aisles.count, 'Your {n} aisle will be the order of your grocery list.', 'Your {n} aisles will be the order of your grocery list.', { n }))
      : plural(a.aisles.count, '{n} aisle in the file. The order you already keep is not changed.', '{n} aisles in the file. The order you already keep is not changed.', { n }));
  }
  if (a.suggestions.added > 0 || a.suggestions.known > 0) {
    const names = plural(a.suggestions.added, '{n} name', '{n} names', { n: count(a.suggestions.added) });
    lines.push(`${[after ? t('{names} added to offer while you type', { names }) : t('{names} will be added to offer while you type', { names }), a.suggestions.known > 0 && t('{n} already known', { n: count(a.suggestions.known) })].filter(Boolean).join(', ')}.`);
  }
  if (a.skipped > 0) {
    const n = count(a.skipped);
    lines.push(after
      ? plural(a.skipped, "{n} item couldn't be read and was left out.", "{n} items couldn't be read and were left out.", { n })
      : plural(a.skipped, "{n} item couldn't be read and will be left out.", "{n} items couldn't be read and will be left out.", { n }));
  }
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
  const room = useRecipeRoom();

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
      setError(err?.response ? errorMessage(err, t("Couldn't read that file")) : err?.message || t("Couldn't read that file"));
    }
    setBusy(false);
  };
  const bring = async () => {
    setError(''); setBusy(true); setProgress('');
    try {
      const total = await bringRecipesIn(seen.body, seen.photos, (n) => setProgress(t('{n} of {total} sent…', { n: count(n), total: count(seen.body.sources.length) })));
      // The meals match recipes by name, so they come in after the recipes.
      if (seen.rest) {
        try { total.board = (await axios.post('/api/kitchen/mealboard', seen.rest)).data; } catch (err) {
          throw new Error(`${errorMessage(err, t("The meals and the rest couldn't be brought in."))} ${t('The recipes are in. Choose the file again to bring in the rest: nothing is added twice.')}`);
        }
      }
      setDone(total);
      setSeen(null);
    } catch (err) { setError(err?.message || t("Couldn't import them")); }
    setBusy(false);
  };

  if (done) {
    return (
      <div className="space-y-3">
        <p role="status" className="rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-700 dark:text-life-50">
          {done.pictures > 0
            ? t('Imported: {recipes} added, {already} already there, {failed} could not be read, {pictures} kept.', { recipes: plural(done.added, '{n} recipe', '{n} recipes', { n: count(done.added) }), already: done.already, failed: done.failed.length, pictures: plural(done.pictures, '{n} picture', '{n} pictures', { n: count(done.pictures) }) })
            : t('Imported: {recipes} added, {already} already there, {failed} could not be read.', { recipes: plural(done.added, '{n} recipe', '{n} recipes', { n: count(done.added) }), already: done.already, failed: done.failed.length })}
        </p>
        {done.board && boardLines(done.board, true).length > 0 && (
          <ul className="space-y-1 rounded-lg bg-life-50 px-3 py-2 text-sm text-life-800 dark:bg-life-700 dark:text-life-50" data-done="mealboard">
            {boardLines(done.board, true).map((line, i) => <li key={i}>{line}</li>)}
          </ul>
        )}
        <Failed list={done.failed} />
        <div className="text-right"><button type="button" onClick={() => onDone(done)} className={`${buttonClass} min-h-[44px]`}>{t('Done')}</button></div>
      </div>
    );
  }
  const look = seen?.look;
  const restNew = seen?.restLook ? boardNew(seen.restLook) : false;
  // Before the unlock the phone keeps 25 recipes. A file that would go over says so now, not after the person has started.
  const over = Boolean(look) && room.limited && room.kept + look.fresh > room.free;
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-life-100">
        {rich(t('Choose the file Paprika exports (Paprika: Settings, Export, All recipes, which makes a {paprika} file), a recipe {json} file, or the zip you get from "Download all recipes" in another copy of Life Is. A MealBoard export zip is read too, the one the free export tool makes: its recipes, meals, saved weeks and more. The file is opened here and nothing is sent anywhere but to Life Is itself. Every recipe is kept word for word, and a recipe you already have is not added twice. A picture in the file is made smaller and kept as that recipe\'s picture.'), { paprika: <span className="font-medium">.paprikarecipes</span>, json: <span className="font-medium">.json</span> })}
      </p>
      <Field label={t('A file')}>
        <input type="file" accept=".paprikarecipes,.paprikarecipe,.zip,.json,.gz,application/zip,application/json" onChange={choose} disabled={busy}
          className="block min-h-[44px] w-full text-sm text-gray-700 dark:text-life-100" aria-label={t('Choose a file of recipes')} />
      </Field>
      <p className="text-xs text-gray-500 dark:text-life-300">
        {t('AnyList has no way to export, so there is nothing to import from it. A recipe pinned on Pinterest is a web page: open the pin\'s website and use "From a website".')}
      </p>
      {busy && !look && <p className="text-sm text-life-700 dark:text-life-200" role="status">{t('Reading {name}…', { name })}</p>}
      {busy && look && progress && <p className="text-sm text-life-700 dark:text-life-200" role="status">{progress}</p>}
      {look && (
        <div className="space-y-2 rounded-lg bg-life-50 p-3 text-sm dark:bg-life-700" data-look="recipes">
          <p className="font-medium text-life-800 dark:text-life-50">
            {[t('{recipes} found', { recipes: plural(look.found, '{n} recipe', '{n} recipes', { n: count(look.found) }) }), look.already > 0 && t('{n} already in Life Is', { n: look.already }), look.failed.length > 0 && t("{n} that can't be read", { n: look.failed.length })].filter(Boolean).join(', ')}.
          </p>
          <ul className="text-xs text-gray-600 dark:text-life-200">
            {look.first.map((title, i) => <li key={i} className="truncate">{title}</li>)}
            {look.found - look.failed.length > look.first.length && <li>{t('and {n} more', { n: look.found - look.failed.length - look.first.length })}</li>}
          </ul>
          {seen.pictures > 0 && (
            <p className="text-xs text-gray-600 dark:text-life-200" data-look="pictures">
              {look.pictures > 0 ? plural(look.pictures, '{n} picture will come in with them.', '{n} pictures will come in with them.', { n: count(look.pictures) }) : t('No pictures will be added.')}
              {look.already > 0 && ` ${t('A recipe already in Life Is is not changed, so it is not given a picture.')}`}
            </p>
          )}
          <Failed list={look.failed} />
          {seen.restLook && boardLines(seen.restLook, false).length > 0 && (
            <ul className="space-y-1 border-t border-life-100 pt-2 text-xs text-gray-600 dark:border-life-600 dark:text-life-200" data-look="mealboard">
              {boardLines(seen.restLook, false).map((line, i) => <li key={i}>{line}</li>)}
            </ul>
          )}
          {seen.restTooBig && <p className="text-xs text-red-700 dark:text-red-300" data-look="mealboard-too-big">{t('The meals, saved weeks and names in this file come to more than 7 MB, which is more than can be brought in at once. Only the recipes will come in.')}</p>}
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {over && <TooMany n={look.fresh} free={room.free} price={room.price} />}
      {look && !over && (
        <div className="flex justify-end">
          <button type="button" onClick={bring} disabled={busy || (look.fresh === 0 && !restNew)} className={`${buttonClass} min-h-[44px]`}>
            {look.fresh === 0 && !restNew ? t('Nothing new to import') : busy ? t('Importing…') : look.fresh === 0 ? t('Import the rest') : t('Import {n}', { n: look.fresh })}
          </button>
        </div>
      )}
    </div>
  );
}

function Failed({ list }) {
  if (list.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-xs text-red-700 dark:text-red-300" aria-label={t('Recipes that could not be read')}>
      {list.slice(0, 20).map((one, i) => <li key={i} className="break-words">{one.name}: {one.why}</li>)}
      {list.length > 20 && <li>{t('and {n} more', { n: list.length - 20 })}</li>}
    </ul>
  );
}
