import { inputClass } from './ui';
import { money } from './Budget';
import { dateLocale, t } from '../lang.js';

export const dayName = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
const touch = 'min-h-[44px]';

/**
 * One line of spending on its way in, looked over before anything is saved: a check box, what it was, when, how much,
 * and the category it would go in. Shared by the statement import and the bank reading, so both look the same.
 * `marker` is the data attribute a walk-through finds the line by.
 */
export default function LookOverRow({ marker, label, cents, day, hint, checked, onCheck, category, onCategory, categories, currency }) {
  return (
    <li className="py-1" {...{ [marker]: true }}>
      <label className={`flex cursor-pointer items-start gap-2 ${touch}`}>
        <span className="flex h-11 w-9 shrink-0 items-center justify-center"><input type="checkbox" checked={checked} onChange={(e) => onCheck(e.target.checked)} className="h-5 w-5 accent-life-600" aria-label={t('Import {label}', { label })} /></span>
        <span className="min-w-0 flex-1 py-2.5">
          <span className="flex items-baseline justify-between gap-2 text-sm text-gray-800 dark:text-life-50">
            <span className="min-w-0 break-words">{label}</span>
            <span className="shrink-0 tabular-nums">{money(cents, currency)}</span>
          </span>
          <span className="block text-xs text-gray-500 dark:text-life-300">{dayName(day)}{hint ? ` · ${hint}` : ''}</span>
        </span>
      </label>
      <div className="mb-1 ml-11">
        <select value={category} onChange={(e) => onCategory(e.target.value)} aria-label={t('Category for {label}', { label })} className={`${inputClass} ${touch}`}>
          <option value="">{t('No category (only you see it)')}</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.mine ? (c.shared_with.length ? ` ${t('(shared)')}` : '') : ` ${t('(shared by {owner})', { owner: c.owner })}`}</option>)}
        </select>
      </div>
    </li>
  );
}
