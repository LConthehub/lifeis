import { buttonClass, quietButtonClass } from './ui';
import { t } from '../lang.js';

/**
 * Shown before something with a vague name ("Green box") is saved: name it now, or keep it and come back.
 * Things saved for later are flagged "Needs a name" on the pantry and things lists.
 */
export default function NameNowChoice({ name, onNameNow, onLater, busy = false }) {
  return (
    <div className="space-y-2 rounded-xl border border-life-200 bg-life-50 p-3 dark:border-life-700 dark:bg-life-800" data-name-now role="group" aria-label={t('Name it now')}>
      <p className="text-sm text-gray-800 dark:text-life-50">{t('"{name}" says what it looks like, not what it is. A real name is easier to find.', { name })}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onNameNow} className={`${buttonClass} min-h-[44px]`}>{t('Name it now')}</button>
        <button type="button" onClick={onLater} disabled={busy} className={`${quietButtonClass} min-h-[44px]`}>{t('Save, rename later')}</button>
      </div>
    </div>
  );
}
