import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import Modal, { cardClass, errorMessage, inputClass, quietButtonClass } from './ui';
import FoodPicker, { BigTwo, LABELS, Rows, shown, UP_FRONT } from './FoodPicker';
import { PaidInline, useFeatureGate } from './PaidGate';
import { plural, t } from '../lang.js';

/**
 * A recipe's numbers, worked out from its ingredient lines with the USDA food table that ships inside Life Is
 * (core/ nutrition.ts, GET /api/kitchen/nutrition/recipes/:id). Nothing is looked up anywhere.
 *
 * Protein and calories first, then fat, carbs and fiber; the rest behind "More numbers" (owner, Dec 19, 2026).
 * "Your portion" works out a plate by servings or by weight. "Check the matches" shows which food each line was
 * counted as, and lets an adult pick another food, one of their recipes or the food's label, say none fits, or
 * leave a food out of this recipe. A recipe used inside this one is counted from its own lines.
 * Part of the unlock: once a trial has ended, the box says so instead.
 */

const times = (numbers, by) => Object.fromEntries(Object.entries(numbers).map(([k, v]) => [k, v * by]));

export default function NutritionBox({ recipe, adult }) {
  const [n, setN] = useState(null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [sheet, setSheet] = useState(null);
  const gate = useFeatureGate();
  const load = useCallback(() => {
    axios.get(`/api/kitchen/nutrition/recipes/${recipe.id}`).then(({ data }) => { setN(data); setFailed(false); }).catch(() => setFailed(true));
  }, [recipe.id]);
  useEffect(() => { load(); }, [load, recipe.updated_at]);
  if (!recipe.ingredients.some((l) => !l.is_heading)) return null;
  if (gate.ended) return <section className={cardClass} data-section="nutrition-worked"><h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Nutrition')}</h2><PaidInline feature={t('Nutrition from ingredients')} price={gate.price} /></section>;
  if (failed) return <section className={cardClass} data-section="nutrition-worked"><h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Nutrition')}</h2><p className="text-sm text-gray-600 dark:text-life-200">{t("The numbers couldn't be worked out. Try again in a moment.")}</p></section>;
  if (!n) return null;
  const labels = LABELS();
  const per = n.per_serving;
  const rest = Object.keys(labels).filter((k) => k !== 'kcal' && k !== 'protein' && !UP_FRONT.includes(k) && per[k] != null);
  const missed = n.lines_total - n.counted - n.no_amount;
  return (
    <section className={cardClass} data-section="nutrition-worked">
      <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Nutrition')}</h2>
      <p className="mb-2 text-xs text-gray-500 dark:text-life-300">{n.servings ? t('For 1 of {n} servings', { n: n.servings }) : t('For the whole recipe')}</p>
      {n.counted === 0 ? (
        <p className="text-sm text-gray-700 dark:text-life-100">{t('No ingredients could be counted yet. Check the matches to pick a food for each line.')}</p>
      ) : (
        <>
          <div className="mb-2"><BigTwo numbers={per} /></div>
          <Rows keys={more ? [...UP_FRONT, ...rest] : UP_FRONT} numbers={per} labels={labels} />
        </>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {n.counted > 0 && rest.length > 0 && <button type="button" onClick={() => setMore(!more)} className={quietButtonClass} aria-expanded={more}>{more ? t('Fewer numbers') : t('More numbers')}</button>}
        {n.counted > 0 && <button type="button" onClick={() => setSheet('portion')} className={quietButtonClass}>{t('Your portion')}</button>}
        <button type="button" onClick={() => setSheet('matches')} className={quietButtonClass}>{t('Check the matches')}</button>
      </div>
      <p className="mt-2 text-xs text-gray-500 dark:text-life-300" data-counted>
        {[
          t('{counted} of {total} ingredients counted.', { counted: n.counted, total: n.lines_total }),
          n.no_amount > 0 && plural(n.no_amount, '{n} has no amount, like salt to taste.', '{n} have no amount, like salt to taste.'),
          missed > 0 && plural(missed, '{n} could not be counted.', '{n} could not be counted.'),
          n.guessed > 0 && plural(n.guessed, '{n} match is a guess.', '{n} matches are guesses.'),
          t('An estimate from USDA food data, with raw weights.'),
        ].filter(Boolean).join(' ')}
      </p>
      {sheet === 'portion' && <Portion n={n} labels={labels} onClose={() => setSheet(null)} />}
      {sheet === 'matches' && <Matches n={n} adult={adult} onChanged={setN} onClose={() => { setSheet(null); load(); }} />}
    </section>
  );
}

/** Your portion: so many servings, or a weighed plate out of a weighed pot. */
function Portion({ n, labels, onClose }) {
  const [way, setWay] = useState('servings');
  const [servings, setServings] = useState('1');
  const [pot, setPot] = useState('');
  const [plate, setPlate] = useState('');
  const by = way === 'servings'
    ? (Number(servings) > 0 ? Number(servings) / (n.servings || 1) : null)
    : (Number(pot) > 0 && Number(plate) > 0 ? Number(plate) / Number(pot) : null);
  const mine = by === null ? null : times(n.total, by);
  const pick = (w) => `${quietButtonClass} flex-1 ${way === w ? '!border-life-600 !bg-life-600 !text-white' : ''}`;
  return (
    <Modal title={t('Your portion')} onClose={onClose}>
      <div className="space-y-3">
        <div className="flex gap-2" role="group" aria-label={t('Work it out by')}>
          <button type="button" className={pick('servings')} aria-pressed={way === 'servings'} onClick={() => setWay('servings')}>{t('By servings')}</button>
          <button type="button" className={pick('weight')} aria-pressed={way === 'weight'} onClick={() => setWay('weight')}>{t('By weight')}</button>
        </div>
        {way === 'servings' ? (
          <label className="block text-sm text-gray-700 dark:text-life-100">{n.servings ? t('Servings you ate (the recipe makes {n})', { n: n.servings }) : t('How much of the recipe you ate (1 is all of it)')}
            <input type="number" inputMode="decimal" min="0.25" step="0.25" value={servings} onChange={(e) => setServings(e.target.value)} className={`${inputClass} mt-1 !w-32`} />
          </label>
        ) : (
          <>
            <p className="text-sm text-gray-600 dark:text-life-200">{t('Weigh the finished food once, without the pot. Then weigh your plate.')}</p>
            <label className="block text-sm text-gray-700 dark:text-life-100">{t('All the finished food, in grams')}
              <input type="number" inputMode="decimal" min="1" value={pot} onChange={(e) => setPot(e.target.value)} placeholder={String(n.grams)} className={`${inputClass} mt-1 !w-32`} />
            </label>
            <label className="block text-sm text-gray-700 dark:text-life-100">{t('Your plate, in grams')}
              <input type="number" inputMode="decimal" min="1" value={plate} onChange={(e) => setPlate(e.target.value)} className={`${inputClass} mt-1 !w-32`} />
            </label>
          </>
        )}
        {mine ? (
          <div className="rounded-xl bg-life-50 px-3 py-2 dark:bg-life-700" data-portion>
            <p className="font-semibold text-gray-900 dark:text-life-50">{t('{protein} protein, {kcal} calories', { protein: shown(mine.protein, 'g'), kcal: shown(mine.kcal, '') })}</p>
            <Rows keys={UP_FRONT} numbers={mine} labels={labels} />
          </div>
        ) : <p className="text-sm text-gray-500 dark:text-life-300">{t('Type the numbers to see your portion.')}</p>}
      </div>
    </Modal>
  );
}

const WHY = () => ({
  'no amount': t('No amount, so not counted.'), 'no weight': t("Its measure couldn't be weighed, so not counted."),
  'no match': t('No food picked, so not counted.'), 'left out': t('Left out of this recipe.'),
  'needs size': t('Say how much the recipe makes to count cups or pieces of it.'),
});

/** Which food each line was counted as. An adult picks another, says none fits, or leaves a food out of this recipe. */
function Matches({ n, adult, onChanged, onClose }) {
  const [finding, setFinding] = useState(null);   // { line, start }
  const [error, setError] = useState('');
  const why = WHY();
  const reload = async () => { const { data } = await axios.get(`/api/kitchen/nutrition/recipes/${n.recipe_id}`); onChanged(data); setFinding(null); };
  const act = async (go) => {
    setError('');
    try { await go(); await reload(); } catch (err) { setError(errorMessage(err, t("That couldn't be saved. Try again."))); }
  };
  const said = (l) => {
    if (!l.usda_name || l.why === 'left out') return null;
    if (l.from === 'label') return t('Counted as {food}, from your label', { food: l.usda_name });
    if (l.from === 'recipe') return t('Counted as your recipe {food}', { food: l.usda_name });
    return t('Counted as {food}', { food: l.usda_name });
  };
  return (
    <Modal title={t('Check the matches')} onClose={onClose}>
      <p className="mb-2 text-sm text-gray-600 dark:text-life-200">{t('A food you change is changed in every recipe that uses it.')}</p>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      <ul className="space-y-0">
        {n.lines.map((l) => (
          <li key={l.id} className="border-t border-life-100 py-2.5 first:border-t-0 dark:border-life-700" data-match={l.from}>
            <p className="text-sm text-gray-900 dark:text-life-50">{l.text}</p>
            <p className="mt-0.5 text-xs text-gray-600 dark:text-life-200">
              {said(l)}{said(l) && l.grams != null && `, ${t('about {g} g', { g: l.grams })}`}
              {l.from === 'guess' && <span className="ml-1 rounded bg-honey-100 px-1.5 font-semibold text-honey-700">{t('a guess')}</span>}
              {l.why && <span className="block">{why[l.why]}</span>}
            </p>
            {adult && l.ingredient_id !== null && (
              <div className="mt-1.5 flex flex-wrap gap-2">
                {l.why === 'needs size'
                  ? <button type="button" className={quietButtonClass} onClick={() => setFinding({ id: l.id, start: 'recipe' })} data-needs-size>{t('Say what it makes')}</button>
                  : <button type="button" className={quietButtonClass} onClick={() => setFinding(finding?.id === l.id ? null : { id: l.id, start: null })}>{l.usda_name ? t('Change') : t('Pick a food')}</button>}
                {l.from === 'guess' && <button type="button" className={quietButtonClass} onClick={() => act(() => axios.put(`/api/kitchen/nutrition/matches/${l.ingredient_id}`, { usda_id: l.usda_id }))}>{t('It fits')}</button>}
                {l.picked && <button type="button" className={quietButtonClass} onClick={() => act(() => axios.delete(`/api/kitchen/nutrition/matches/${l.ingredient_id}`))}>{t('Use the usual match')}</button>}
                <button type="button" className={quietButtonClass} onClick={() => act(() => axios.put(`/api/kitchen/nutrition/recipes/${n.recipe_id}/leave-out`, { ingredient_id: l.ingredient_id, out: l.why !== 'left out' }))}>
                  {l.why === 'left out' ? t('Count it') : t('Leave it out')}
                </button>
              </div>
            )}
            {finding?.id === l.id && <FoodPicker ingredientId={l.ingredient_id} name={l.ingredient ?? ''} recipeId={n.recipe_id} start={finding.start} onSaved={() => act(async () => {})} />}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-gray-500 dark:text-life-300">{t('Numbers from {source}. Public domain, kept inside Life Is: nothing is looked up online.', { source: n.source })}</p>
    </Modal>
  );
}
