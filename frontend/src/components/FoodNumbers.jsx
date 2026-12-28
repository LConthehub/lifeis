import { useEffect, useState } from 'react';
import axios from 'axios';
import { inputClass, quietButtonClass } from './ui';
import FoodPicker, { BigTwo, countedAs, LABELS, Rows, UP_FRONT, unitWord } from './FoodPicker';
import { PaidInline, useFeatureGate } from './PaidGate';
import { t } from '../lang.js';

/**
 * Weigh or measure one food and see its numbers: 150 g of chicken, 2 tbsp of peanut butter, 1 egg, a serving of
 * a sauce from its label, or a serving of one of your recipes (GET /api/kitchen/nutrition/ingredients/:id). The
 * same match as in every recipe; an adult can change it here. Part of the unlock, like the recipe's box. Shown in
 * place of a pantry food's batches, with Back (Pantry.jsx), not as a second pop-up.
 */
export default function FoodNumbers({ ingredientId, name, adult }) {
  const gate = useFeatureGate();
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState(null);
  const [n, setN] = useState(null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState(false);
  const [changing, setChanging] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (gate.ended) return undefined;
    const amount = Number(quantity) > 0 ? Number(quantity) : null;
    const wait = setTimeout(() => {
      axios.get(`/api/kitchen/nutrition/ingredients/${ingredientId}`, { params: amount !== null && unit !== null ? { quantity: amount, unit } : {} })
        .then(({ data }) => {
          setN(data); setFailed(false);
          // The first time: one serving when there is one (a label, a recipe), else 100 grams.
          if (unit === null && data.units.length) {
            const first = data.units.includes('serving') ? 'serving' : 'g';
            setUnit(first); setQuantity(first === 'serving' ? '1' : '100');
          } else if (unit !== null && data.units.length && !data.units.includes(unit)) setUnit(data.units[0]);
        })
        .catch(() => setFailed(true));
    }, 200);
    return () => clearTimeout(wait);
  }, [ingredientId, quantity, unit, round, gate.ended]);
  const labels = LABELS();
  const rest = n ? Object.keys(labels).filter((k) => k !== 'kcal' && k !== 'protein' && !UP_FRONT.includes(k) && n.numbers[k] != null) : [];
  const counted = n && n.grams != null;
  return (
    <div data-food-numbers-sheet>
      {gate.ended ? <PaidInline feature={t('Nutrition from ingredients')} price={gate.price} /> : failed ? (
        <p className="text-sm text-gray-600 dark:text-life-200">{t("The numbers couldn't be worked out. Try again in a moment.")}</p>
      ) : !n ? null : (
        <div className="space-y-3" data-food-numbers>
          <div>
            <p className="text-sm text-gray-700 dark:text-life-100" data-counted-as>{countedAs(n)}
              {n.from === 'guess' && <span className="ml-1 rounded bg-honey-100 px-1.5 text-xs font-semibold text-honey-700">{t('a guess')}</span>}
            </p>
            {adult && <button type="button" className={`${quietButtonClass} mt-1.5`} onClick={() => setChanging(!changing)} aria-expanded={changing}>{n.counted_as ? t('Change') : t('Pick a food')}</button>}
            {changing && <FoodPicker ingredientId={ingredientId} name={name} onSaved={() => { setChanging(false); setUnit(null); setRound((r) => r + 1); }} />}
          </div>
          {n.units.length > 0 && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col text-sm text-gray-700 dark:text-life-100">{t('How much')}
                <input type="number" inputMode="decimal" min="0" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={`${inputClass} mt-1 !w-24`} data-weigh-quantity />
              </label>
              <label className="text-sm text-gray-700 dark:text-life-100"><span className="sr-only">{t('Unit')}</span>
                <select value={unit ?? ''} onChange={(e) => setUnit(e.target.value)} className={`${inputClass} !w-40`} aria-label={t('Unit')} data-weigh-unit>
                  {n.units.map((u) => <option key={u} value={u}>{unitWord(u)}</option>)}
                </select>
              </label>
            </div>
          )}
          {counted ? (
            <>
              <BigTwo numbers={n.numbers} />
              <Rows keys={more ? [...UP_FRONT, ...rest] : UP_FRONT} numbers={n.numbers} labels={labels} />
              <p className="text-xs text-gray-500 dark:text-life-300" data-weighed>
                {unit !== 'g' && t('About {g} g.', { g: Math.round(n.grams) })} {n.from === 'label' ? t('From your label.') : n.from === 'recipe' ? t('From the recipe, with raw weights.') : t('An estimate from USDA food data.')}
              </p>
              {rest.length > 0 && <button type="button" onClick={() => setMore(!more)} className={quietButtonClass} aria-expanded={more}>{more ? t('Fewer numbers') : t('More numbers')}</button>}
            </>
          ) : n.why === 'needs size' ? (
            <p className="text-sm text-gray-600 dark:text-life-200">{t('Say how much the recipe makes to count cups or pieces of it.')}</p>
          ) : n.counted_as && Number(quantity) > 0 ? (
            <p className="text-sm text-gray-600 dark:text-life-200">{t("That amount couldn't be weighed. Try grams.")}</p>
          ) : !n.counted_as ? (
            <p className="text-sm text-gray-600 dark:text-life-200">{adult ? t('Pick a food, one of your recipes, or type its label to see its numbers.') : t('No food picked yet, so there are no numbers.')}</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
