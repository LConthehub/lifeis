import axios from 'axios';
import { useState } from 'react';
import { errorMessage } from './ui';
import { t } from '../lang.js';

// Two kinds of star on a recipe, told apart by shape and by words, never by color alone:
// a filled star with "Household" is the go-to the whole household shares,
// an outline star with "Mine" is the person's own and is seen only by them.

const PATH = 'M12 2.5l2.9 5.9 6.5.95-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.05 1.1-6.5-4.7-4.6 6.5-.95z';

/** One star: filled for the household's, an outline for the person's own. */
export function StarMark({ filled, size = 16 }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} className="shrink-0"
      fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d={PATH} /></svg>
  );
}

const chip = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium';

/** What a recipe carries, as small labeled marks: nothing when it has no star. */
export function StarBadges({ recipe, className = '' }) {
  if (!recipe.go_to && !recipe.starred) return null;
  return (
    <span className={`flex flex-wrap gap-1 ${className}`} data-stars>
      {recipe.go_to && <span className={`${chip} bg-life-100 text-life-800 dark:bg-life-700 dark:text-life-50`} data-star="household"><StarMark filled /> {t('Household')}</span>}
      {recipe.starred && <span className={`${chip} border border-life-400 text-life-700 dark:border-life-300 dark:text-life-100`} data-star="mine"><StarMark filled={false} /> {t('Mine')}</span>}
    </span>
  );
}

const button = (on) => `inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${on ? 'border-life-600 bg-life-100 text-life-800 dark:border-life-300 dark:bg-life-700 dark:text-life-50' : 'border-life-200 text-life-700 hover:bg-life-50 dark:border-life-700 dark:text-life-100 dark:hover:bg-life-800'}`;

/** The two switches on a recipe page. `onChange` gets the recipe as it is now. */
export function StarButtons({ recipe, onChange }) {
  const [error, setError] = useState('');
  const flip = async (which, on) => {
    setError('');
    try { onChange((await axios.put(`/api/kitchen/recipes/${recipe.id}/star`, { which, on })).data); } catch (err) { setError(errorMessage(err, t("Couldn't change the star"))); }
  };
  return (
    <div className="space-y-1" data-star-buttons>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={recipe.go_to} onClick={() => flip('household', !recipe.go_to)} className={button(recipe.go_to)} data-star-button="household">
          <StarMark filled={recipe.go_to} size={18} /> {recipe.go_to ? t('Go-to for the household: on') : t('Go-to for the household: off')}
        </button>
        <button type="button" aria-pressed={recipe.starred} onClick={() => flip('mine', !recipe.starred)} className={button(recipe.starred)} data-star-button="mine">
          <StarMark filled={false} size={18} /> {recipe.starred ? t('Star for me: on') : t('Star for me: off')}
        </button>
      </div>
      <p className="text-xs text-gray-600 dark:text-life-200">{t('Go-to for the household is a go-to everyone here sees. Star for me is only visible to you.')}</p>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
