import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import Modal, { cardClass, errorMessage, inputClass, quietButtonClass } from './ui';
import { PaidInline, useFeatureGate } from './PaidGate';
import { plural, t } from '../lang.js';

/**
 * A recipe's numbers, worked out from its ingredient lines with the USDA food table that ships inside Life Is
 * (core/ nutrition.ts, GET /api/kitchen/nutrition/recipes/:id). Nothing is looked up anywhere.
 *
 * Protein and calories first, then fat, carbs and fiber; the rest behind "More numbers" (owner, Dec 19, 2026).
 * "Your portion" works out a plate by servings or by weight. "Check the matches" shows which food each line was
 * counted as, and lets an adult pick another, say none fits, or leave a food out of this recipe.
 * Part of the unlock: once a trial has ended, the box says so instead.
 */

/** The label and unit of each number, in the order they are listed. */
const LABELS = () => ({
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
const UP_FRONT = ['fat', 'carbs', 'fiber'];

/** A number as a label shows it: whole calories and milligrams, grams to one place under 10. */
function shown(value, unit) {
  if (value == null) return '';
  const n = unit === 'g' && value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
  return `${n.toLocaleString()}${unit ? ` ${unit}` : ''}`;
}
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
          <div className="mb-2 flex gap-2">
            <div className="flex-1 rounded-xl bg-life-50 px-3 py-2 dark:bg-life-700" data-big="protein"><b className="block text-2xl leading-tight text-gray-900 dark:text-life-50">{shown(per.protein, 'g')}</b><span className="text-xs text-gray-600 dark:text-life-200">{t('protein')}</span></div>
            <div className="flex-1 rounded-xl bg-life-50 px-3 py-2 dark:bg-life-700" data-big="kcal"><b className="block text-2xl leading-tight text-gray-900 dark:text-life-50">{shown(per.kcal, '')}</b><span className="text-xs text-gray-600 dark:text-life-200">{t('calories')}</span></div>
          </div>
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

function Rows({ keys, numbers, labels }) {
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
});

/** Which food each line was counted as. An adult picks another, says none fits, or leaves a food out of this recipe. */
function Matches({ n, adult, onChanged, onClose }) {
  const [finding, setFinding] = useState(null);
  const [error, setError] = useState('');
  const why = WHY();
  const act = async (go) => {
    setError('');
    try { await go(); const { data } = await axios.get(`/api/kitchen/nutrition/recipes/${n.recipe_id}`); onChanged(data); setFinding(null); } catch (err) { setError(errorMessage(err, t("That couldn't be saved. Try again."))); }
  };
  const match = (line, usda) => act(() => axios.put(`/api/kitchen/nutrition/matches/${line.ingredient_id}`, { usda_id: usda }));
  return (
    <Modal title={t('Check the matches')} onClose={onClose}>
      <p className="mb-2 text-sm text-gray-600 dark:text-life-200">{t('A food you change is changed in every recipe that uses it.')}</p>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      <ul className="space-y-0">
        {n.lines.map((l) => (
          <li key={l.id} className="border-t border-life-100 py-2.5 first:border-t-0 dark:border-life-700" data-match={l.from}>
            <p className="text-sm text-gray-900 dark:text-life-50">{l.text}</p>
            <p className="mt-0.5 text-xs text-gray-600 dark:text-life-200">
              {l.usda_name && l.why !== 'left out' && <>{t('Counted as {food}', { food: l.usda_name })}{l.grams != null && `, ${t('about {g} g', { g: l.grams })}`}</>}
              {l.from === 'guess' && <span className="ml-1 rounded bg-honey-100 px-1.5 font-semibold text-honey-700">{t('a guess')}</span>}
              {l.why && <span className="block">{why[l.why]}</span>}
            </p>
            {adult && l.ingredient_id !== null && (
              <div className="mt-1.5 flex flex-wrap gap-2">
                <button type="button" className={quietButtonClass} onClick={() => setFinding(finding === l.id ? null : l.id)}>{l.usda_name ? t('Change') : t('Pick a food')}</button>
                {l.from === 'guess' && <button type="button" className={quietButtonClass} onClick={() => match(l, l.usda_id)}>{t('It fits')}</button>}
                {l.from === 'yours' && <button type="button" className={quietButtonClass} onClick={() => act(() => axios.delete(`/api/kitchen/nutrition/matches/${l.ingredient_id}`))}>{t('Use the usual match')}</button>}
                <button type="button" className={quietButtonClass} onClick={() => act(() => axios.put(`/api/kitchen/nutrition/recipes/${n.recipe_id}/leave-out`, { ingredient_id: l.ingredient_id, out: l.why !== 'left out' }))}>
                  {l.why === 'left out' ? t('Count it') : t('Leave it out')}
                </button>
              </div>
            )}
            {finding === l.id && <FindFood start={l.ingredient ?? ''} onPick={(usda) => match(l, usda)} />}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-gray-500 dark:text-life-300">{t('Numbers from {source}. Public domain, kept inside Life Is: nothing is looked up online.', { source: n.source })}</p>
    </Modal>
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
    <div className="mt-2 space-y-1 rounded-xl bg-life-50 p-2 dark:bg-life-700">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Find a food')} placeholder={t('Find a food')} className={inputClass} />
      {found && found.length === 0 && <p className="px-1 text-xs text-gray-600 dark:text-life-200">{t('No foods match those words.')}</p>}
      <ul className="max-h-60 overflow-auto">
        {(found ?? []).slice(0, 12).map((f) => (
          <li key={f.id}><button type="button" onClick={() => onPick(f.id)} className="min-h-11 w-full rounded-lg px-2 py-1.5 text-left text-sm text-gray-800 hover:bg-white dark:text-life-50 dark:hover:bg-life-800">{f.name}</button></li>
        ))}
      </ul>
      <button type="button" onClick={() => onPick(null)} className="min-h-11 px-2 text-sm text-life-700 underline dark:text-life-100">{t('None of these: leave it uncounted')}</button>
    </div>
  );
}
