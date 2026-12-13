/**
 * SNAP tags (core/src/snap.ts). Shown only while the household has SNAP tags on; the pages check that first.
 * A tag says a food usually counts. A hand fix says "Counts", "Doesn't count" or goes back to the usual rule.
 */
import { t } from '../lang.js';

export const SNAP_NOTE = t('Rules can differ by state and store, so check at the register.');

const tagClass = 'ml-2 rounded bg-life-50 px-1.5 text-[11px] text-life-700 dark:bg-life-700 dark:text-life-100';

/** The small tag. Nothing for a food that does not count or one the rules can't place. */
export function SnapTag({ snap }) {
  return snap === 'yes' ? <span className={tagClass} data-snap-tag>SNAP</span> : null;
}

const CHOICES = [['yes', t('Counts')], ['no', t("Doesn't count")], ['', t('Use the usual rule')]];

/** The hand fix: value is 'yes', 'no' or '' (the usual rule). `now` is what the tag says right now. */
export function SnapChoice({ value, onChange, now, name = 'snap-fix' }) {
  return (
    <fieldset className="space-y-1" data-snap-choice>
      <legend className="text-sm font-medium text-gray-800 dark:text-life-50">{now === 'yes' ? t('SNAP tag: counts') : now === 'no' ? t("SNAP tag: doesn't count") : t('SNAP tag: not sure')}</legend>
      {CHOICES.map(([key, label]) => (
        <label key={key || 'usual'} className="flex min-h-[44px] items-center gap-2 text-sm text-gray-800 dark:text-life-50">
          <input type="radio" name={name} checked={value === key} onChange={() => onChange(key)} className="h-5 w-5 accent-life-600" data-snap-fix={key || 'usual'} /> {label}
        </label>
      ))}
      <p className="text-xs text-gray-500 dark:text-life-300">{SNAP_NOTE}</p>
    </fieldset>
  );
}
