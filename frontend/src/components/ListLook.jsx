import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { buttonClass, quietButtonClass, errorMessage } from './ui';
import TypedMealsAdd, { typedMeals } from './TypedMeals';
import { plural, t, tIn } from '../lang.js';
import { saidAmount } from '../saidThings.js';

/** Whether a line goes on the list when nothing is changed: what is missing, and what Life Is can't be sure of. */
const goesOn = (line) => line.group === 'buy' || (line.group === 'unsure' && line.why !== 'some');

/** One short line on where a food stands. */
function reason(line) {
  if (line.why === 'short') return t('You have {have}. The week needs {need}.', { have: saidAmount(line.have), need: saidAmount(line.need) });
  if (line.why === 'out') return t('None left.');
  if (line.why === 'some') return t('You have some. Check how much.');
  if (line.why === 'units') return t("You have {have}. That can't be compared with {need}.", { have: saidAmount(line.have), need: saidAmount(line.need) });
  if (line.why === 'enough') return t('You have {have}.', { have: saidAmount(line.have) });
  if (line.why === 'staple') return t('Always in the house.');
  if (line.why === 'never') return t('Never bought.');
  return '';
}

const GROUPS = [['buy', t('To buy')], ['unsure', tIn('list', 'Not sure')], ['have', t('You have')]];

/**
 * The look before the grocery list is made: every food the week's meals need, as to buy, not sure, or already in
 * the house. A box on each line says whether it goes on the list. Where the pantry has something that may be the
 * same food under another name, the question is asked here, once: "same" joins the two, "keep apart" is remembered.
 */
export default function ListLook({ start, onDone, days = 7, trip = 'all' }) {
  const [lines, setLines] = useState(null);
  const [on, setOn] = useState({});            // ingredient id: on the list or not, where the person changed it
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => axios.get('/api/kitchen/plan/needs', { params: { start, days, trip } })
    .then(({ data }) => setLines(data.lines)).catch((err) => { setLines([]); setError(errorMessage(err, t("Couldn't work out the list"))); }), [start, days]);
  useEffect(() => { load(); }, [load]);
  // Meals typed in by name have no ingredient list. They are named here, with a box to add what they need.
  const [typed, setTyped] = useState([]);
  useEffect(() => { axios.get('/api/kitchen/plan', { params: { start, days } }).then(({ data }) => setTyped(typedMeals(data))).catch(() => setTyped([])); }, [start, days]);
  if (lines === null) return <p className="text-sm text-gray-500 dark:text-life-300">{t('Working it out…')}</p>;

  const picked = (line) => on[line.ingredient_id] ?? goesOn(line);
  const count = new Set(lines.filter(picked).map((line) => line.ingredient_id)).size;
  const answer = async (line, same) => {
    setError(''); setBusy(true);
    try {
      if (same) await axios.post('/api/kitchen/foods/same', { from: line.ingredient_id, into: line.maybe.ingredient_id });
      else await axios.post('/api/kitchen/foods/apart', { a: line.ingredient_id, b: line.maybe.ingredient_id });
      await load();
    } catch (err) { setError(errorMessage(err, t("Couldn't save that"))); }
    setBusy(false);
  };
  const make = async () => {
    setError(''); setBusy(true);
    try {
      const leave = [...new Set(lines.filter((line) => goesOn(line) && !picked(line)).map((line) => line.ingredient_id))];
      const add = [...new Set(lines.filter((line) => !goesOn(line) && picked(line)).map((line) => line.ingredient_id))];
      onDone((await axios.post('/api/kitchen/grocery/from-plan', { start, days, leave, add, trip })).data);
    } catch (err) { setError(errorMessage(err, t("Couldn't make the list"))); setBusy(false); }
  };

  if (lines.length === 0 && !error && typed.length > 0) {
    return (
      <div className="space-y-4" data-list-look>
        <TypedMealsAdd titles={typed} />
        <div className="flex justify-end">
          <button type="button" onClick={() => onDone({ check: [], added: null })} className={`${buttonClass} min-h-[44px]`}>{t('Go to the grocery list')}</button>
        </div>
      </div>
    );
  }
  if (lines.length === 0 && !error) return <p className="text-sm text-gray-600 dark:text-life-100">{t('Nothing is planned for these days yet, so there is nothing to buy. Add a meal first.')}</p>;
  return (
    <div className="space-y-4" data-list-look>
      <p className="text-sm text-gray-600 dark:text-life-100">{trip === 'first' ? t('The first trip: everything for 2 weeks, but fresh food only for the first week. Check what goes on the list.') : t("What this week's meals need, set against your pantry. Check what goes on the list.")}</p>
      {GROUPS.map(([group, heading]) => {
        const rows = lines.filter((line) => line.group === group);
        if (rows.length === 0) return null;
        return (
          <section key={group} aria-label={heading} data-look-group={group}>
            <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">{heading} <span className="font-normal text-gray-500 dark:text-life-300">{rows.length}</span></h3>
            <ul className="mt-1 divide-y divide-life-50 rounded-lg bg-life-50/60 px-2 dark:divide-life-700 dark:bg-life-800">
              {rows.map((line, i) => (
                <li key={`${line.ingredient_id}-${i}`} className="py-1">
                  <label className="flex min-h-[44px] cursor-pointer items-start gap-1">
                    <span className="flex h-11 w-9 shrink-0 items-center justify-center">
                      <input type="checkbox" checked={picked(line)} onChange={(e) => setOn({ ...on, [line.ingredient_id]: e.target.checked })}
                        className="h-5 w-5 accent-life-600" aria-label={t('Put {name} on the list', { name: line.name })} />
                    </span>
                    <span className="min-w-0 flex-1 py-2.5">
                      <span className="flex items-baseline justify-between gap-2 text-sm text-gray-800 dark:text-life-50">
                        <span className="min-w-0 break-words">{line.name}{line.note && line.why !== 'units' && <span className="ml-1 text-xs text-gray-500 dark:text-life-300">({line.note})</span>}</span>
                        <span className="shrink-0 text-gray-600 dark:text-life-200">{saidAmount(line.group === 'buy' ? line.amount : line.need)}</span>
                      </span>
                      <span className="block break-words text-xs text-gray-500 dark:text-life-300">{[reason(line), line.recipes.length > 0 && t('For {recipes}.', { recipes: line.recipes.join(', ') })].filter(Boolean).join(' ')}</span>
                    </span>
                  </label>
                  {line.maybe && (
                    <div className="mb-2 ml-10 rounded-lg bg-white px-3 py-2 dark:bg-life-900" data-look-ask>
                      <p className="text-sm text-gray-800 dark:text-life-50">{t('Your pantry has {name}: {have}. Is that the same thing?', { name: line.maybe.name, have: saidAmount(line.maybe.have) })}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" disabled={busy} onClick={() => answer(line, true)} className={`${quietButtonClass} min-h-[44px]`}>{t('Same')}</button>
                        <button type="button" disabled={busy} onClick={() => answer(line, false)} className={`${quietButtonClass} min-h-[44px]`}>{t('Keep apart')}</button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {lines.some((line) => `${line.amount} ${line.need} ${line.have}`.includes('about')) &&<p className="text-xs text-gray-500 dark:text-life-300">{t('"About" means a kitchen estimate was used, like a cup of flour being about 120 g.')}</p>}
      <TypedMealsAdd titles={typed} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end">
        <button type="button" onClick={make} disabled={busy} className={`${buttonClass} min-h-[44px]`}>{busy ? t('Working…') : t('Make the list ({n})', { n: count })}</button>
      </div>
    </div>
  );
}
