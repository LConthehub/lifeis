import { useState } from 'react';
import { buttonClass, quietButtonClass } from '../components/ui';
import { t } from '../lang.js';

/**
 * Shown when Life Is is kept on this phone and the database won't open (the phone lost the key, say). Without it
 * the person would be stuck on an error. Two ways out: try again, or start fresh on this phone.
 *
 * Starting fresh never deletes or overwrites the old database file (main.jsx, startFresh): it opens a new one under a
 * new name, and the old file stays on the phone. So the screen says, before the button, what that means.
 *
 * `onStartFresh()` makes the new database, then the first screen comes back (the person can bring a backup back,
 * start new, or use a Life Is they host). It throws if it cannot.
 */
export default function CouldNotOpen({ problem, stage, onStartFresh }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const detail = String(problem?.message ?? problem ?? '');
  // An update that failed part way leaves the data whole and the key fine: a fixed update reads it. Anything else may be the key.
  const upgrade = stage === 'upgrade';

  const fresh = async () => {
    setBusy(true); setError('');
    try { await onStartFresh(); } catch (more) {
      console.error(more);
      setError(t("Life Is couldn't start a new one either. Try again, or restart the phone and open Life Is again."));
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-8" data-could-not-open>
      <div className="w-full max-w-md space-y-4 rounded-2xl bg-card/95 p-6 shadow-xl ring-1 ring-white/40 backdrop-blur dark:bg-life-900/90 dark:ring-life-700">
        <h1 className="text-xl font-semibold text-life-800 dark:text-life-50">Life Is</h1>
        <div className="space-y-1">
          <p className="text-sm text-gray-800 dark:text-life-50">{t("Life Is couldn't open what's kept on this phone.")}</p>
          {upgrade && <p className="text-sm text-gray-600 dark:text-life-100" data-could-not-upgrade>{t("An update to what is kept here didn't finish. Nothing was lost and the key is fine. Try again, or update Life Is when a fix is out.")}</p>}
          {detail && <p className="break-words text-xs text-gray-500 dark:text-life-300" data-could-not-open-detail>{detail}</p>}
        </div>
        <button type="button" onClick={() => window.location.reload()} disabled={busy} className={`${buttonClass} min-h-[48px] w-full justify-center text-base`}>{t('Try again')}</button>
        <div className="space-y-2 border-t border-life-100 pt-4 dark:border-life-700">
          <p className="text-sm text-gray-600 dark:text-life-100">{upgrade ? t('Starting fresh opens a new, empty Life Is on this phone. What is kept now stays on the phone and is never deleted. Choose "Use my old data again" on the first screen to open it again, now or after an update.') : t('Starting fresh opens a new, empty Life Is on this phone. What is kept now stays on the phone and is never deleted. Choose "Use my old data again" on the first screen to try it again. If the phone has lost its key, this app may not be able to read it. A backup brings it back.')}</p>
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <button type="button" onClick={fresh} disabled={busy} className={`${quietButtonClass} min-h-[48px] w-full justify-center`}>{busy ? t('Starting fresh…') : t('Start fresh on this phone')}</button>
        </div>
      </div>
    </div>
  );
}
