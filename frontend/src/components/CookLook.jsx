import { useEffect, useState } from 'react';
import axios from 'axios';
import { buttonClass, errorMessage } from './ui';
import { t } from '../lang.js';
import { saidAmount } from '../saidThings.js';

/** Why nothing, or not all, comes out of the pantry for a food. */
function reason(line) {
  if (line.why === 'not_kept') return t('Not in your pantry.');
  if (line.why === 'no_amount') return t('The recipe gives no amount.');
  if (line.why === 'some') return t('You have some, with no amount. Nothing is taken.');
  if (line.why === 'units') return t("You have {have}. That can't be compared with {uses}.", { have: saidAmount(line.have), uses: saidAmount(line.uses) });
  return '';
}

/**
 * The look before a meal is marked cooked: for each food the recipe uses, what comes out of the pantry and what
 * that leaves. A box on each line says whether it is taken. `target` is { meal_id } or { recipe_id, servings }.
 * When it is done, `onDone` gets what came out, so the page can offer to put it back.
 */
export default function CookLook({ target, onDone }) {
  const [look, setLook] = useState(null);
  const [skip, setSkip] = useState({});         // ingredient id: left alone
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    axios.post('/api/kitchen/cook/look', target).then(({ data }) => setLook(data)).catch((err) => { setLook({ lines: [] }); setError(errorMessage(err, t("Couldn't work it out"))); });
  }, [target]);
  if (look === null) return <p className="text-sm text-gray-500 dark:text-life-300">{t('Working it out…')}</p>;
  const taking = look.lines.filter((line) => line.take !== null);
  const rest = look.lines.filter((line) => line.take === null);
  const cook = async () => {
    setError(''); setBusy(true);
    try {
      const takes = taking.filter((line) => skip[line.ingredient_id]).map((line) => ({ ingredient_id: line.ingredient_id, quantity: 0 }));
      onDone((await axios.post('/api/kitchen/cook', { ...target, takes })).data);
    } catch (err) { setError(errorMessage(err, t("Couldn't save"))); setBusy(false); }
  };
  return (
    <div className="space-y-4" data-cook-look>
      {taking.length > 0 && (
        <section aria-label={t('Comes out of the pantry')}>
          <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Comes out of the pantry')}</h3>
          <ul className="mt-1 divide-y divide-life-50 rounded-lg bg-life-50/60 px-2 dark:divide-life-700 dark:bg-life-800">
            {taking.map((line) => (
              <li key={line.ingredient_id}>
                <label className="flex min-h-[44px] cursor-pointer items-start gap-1">
                  <span className="flex h-11 w-9 shrink-0 items-center justify-center">
                    <input type="checkbox" checked={!skip[line.ingredient_id]} onChange={(e) => setSkip({ ...skip, [line.ingredient_id]: !e.target.checked })}
                      className="h-5 w-5 accent-life-600" aria-label={t('Take {name} out of the pantry', { name: line.name })} />
                  </span>
                  <span className="min-w-0 flex-1 py-2.5">
                    <span className="flex items-baseline justify-between gap-2 text-sm text-gray-800 dark:text-life-50">
                      <span className="min-w-0 break-words">{line.name}</span>
                      <span className="shrink-0 text-gray-600 dark:text-life-200">{line.takes}</span>
                    </span>
                    <span className="block break-words text-xs text-gray-500 dark:text-life-300">
                      {line.short ? t('The recipe uses {uses}. You have {have}, so all of it is taken.', { uses: saidAmount(line.uses), have: saidAmount(line.have) }) : t('You have {have}. That leaves {left}.', { have: saidAmount(line.have), left: saidAmount(line.left) })}
                      {line.why === 'units' ? ` ${t('Part of it could not be compared.')}` : ''}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}
      {rest.length > 0 && (
        <section aria-label={t('Left as it is')}>
          <h3 className="text-sm font-semibold text-life-800 dark:text-life-50">{t('Left as it is')}</h3>
          <ul className="mt-1 divide-y divide-life-50 rounded-lg bg-life-50/60 px-3 dark:divide-life-700 dark:bg-life-800">
            {rest.map((line) => (
              <li key={line.ingredient_id} className="py-2 text-sm">
                <span className="flex items-baseline justify-between gap-2 text-gray-800 dark:text-life-50">
                  <span className="min-w-0 break-words">{line.name}</span>
                  <span className="shrink-0 text-gray-600 dark:text-life-200">{saidAmount(line.uses)}</span>
                </span>
                <span className="block break-words text-xs text-gray-500 dark:text-life-300">{reason(line)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {look.lines.length === 0 && !error && <p className="text-sm text-gray-600 dark:text-life-100">{t('This recipe has no ingredients Life Is could read, so nothing comes out of the pantry.')}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end">
        <button type="button" onClick={cook} disabled={busy} className={`${buttonClass} min-h-[44px]`}>{busy ? t('Saving…') : t('Cooked')}</button>
      </div>
    </div>
  );
}
