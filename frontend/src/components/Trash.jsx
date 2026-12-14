import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { quietButtonClass, cardClass, errorMessage } from './ui';
import { dateLocale, t } from '../lang.js';

// The trash, in Settings: what you deleted in the last 30 days. Bring something back, or delete it for good.
// Each person sees only what they deleted themselves (server/src/trashRoutes.ts).
const quiet = `${quietButtonClass} min-h-[44px]`;
const danger = `${quiet} !border-red-300 !text-red-700 dark:!text-red-300`;

const dayWords = (iso) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
};
const deletedWords = (iso) => new Date(iso).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
// A name made from a day ("Walk on 2026-12-05") reads "Walk on Dec 5".
const named = (label) => label.replace(/\d{4}-\d{2}-\d{2}/g, dayWords);

export default function Trash() {
  const [entries, setEntries] = useState(null);
  const [message, setMessage] = useState(null);
  const [forgetting, setForgetting] = useState(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try { setEntries((await axios.get('/api/trash')).data); } catch (err) { setMessage({ error: errorMessage(err, t("The trash couldn't be loaded. Try again in a moment.")) }); }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const run = async (work) => {
    setMessage(null);
    setBusy(true);
    try { await work(); } catch (err) { setMessage({ error: errorMessage(err, t("That didn't work. Nothing was changed. Try again in a moment.")) }); } finally { setBusy(false); }
  };
  const back = (e) => run(async () => {
    await axios.post(`/api/trash/${e.id}/back`);
    setMessage({ ok: t('"{label}" is back in {area}.', { label: named(e.label), area: e.area }) });
    await reload();
  });
  const forget = (e) => run(async () => {
    await axios.delete(`/api/trash/${e.id}`);
    setForgetting(null);
    setMessage({ ok: t('"{label}" is deleted for good.', { label: named(e.label) }) });
    await reload();
  });

  return (
    <section className={`${cardClass} space-y-3`} data-trash>
      <h2 className="font-semibold text-life-800 dark:text-life-50">{t('Trash')}</h2>
      <p className="text-sm text-gray-600 dark:text-life-100">{t('What you delete waits here for 30 days, then is deleted for good.')} {t('Only visible to you.')}</p>

      {message?.ok && <p role="status" className="text-sm text-green-800 dark:text-green-200">{message.ok}</p>}
      {message?.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{message.error}</p>}

      {entries && entries.length === 0 && <p className="text-sm text-gray-700 dark:text-life-100">{t('Nothing in the trash.')}</p>}

      {entries && entries.length > 0 && (
        <ul className="divide-y divide-life-100 dark:divide-life-700" aria-label={t('In the trash')}>
          {entries.map((e) => (
            <li key={e.id} className="space-y-2 py-3" data-trash-entry={e.id}>
              <div className="min-w-0">
                <span className="block font-medium text-gray-900 [overflow-wrap:anywhere] dark:text-life-50">{named(e.label)}</span>
                <span className="block text-xs text-gray-600 dark:text-life-200">{e.area} · {t('Deleted {deleted} · Gone for good {gone}', { deleted: deletedWords(e.deleted_at), gone: dayWords(e.gone_on) })}</span>
              </div>
              {forgetting === e.id ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-gray-800 dark:text-life-50">{t('Delete "{label}" for good? It can\'t be brought back.', { label: named(e.label) })}</span>
                  <button type="button" disabled={busy} onClick={() => forget(e)} className={danger}>{t('Yes, delete it')}</button>
                  <button type="button" onClick={() => setForgetting(null)} className={quiet}>{t('Keep it')}</button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => back(e)} className={quiet} aria-label={t('Bring back {label}', { label: named(e.label) })}>{t('Bring back')}</button>
                  <button type="button" onClick={() => setForgetting(e.id)} className={danger} aria-label={t('Delete {label} for good', { label: named(e.label) })}>{t('Delete for good')}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
