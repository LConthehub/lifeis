import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { cardClass, errorMessage, quietButtonClass, shortDay } from '../components/ui';
import { todayHere } from '../ago';
import { t } from '../lang.js';

const whenWords = (due, never = false) => {
  if (due.days_left === null) return '';
  // A late chore says the day it was due, with no count of days, as Home and Upkeep do.
  if (due.days_left < 0 && never) return t('Not done yet');
  if (due.days_left < 0) return t('Was due {day}', { day: shortDay(due.next_day) });
  if (due.days_left === 0) return t('Due today');
  return due.days_left === 1 ? t('Due tomorrow') : t('Due in {n} days', { n: due.days_left });
};

/**
 * The chores as a kid or a helper sees them: a kid's own child's, a helper's the ones an adult shared. Plain, with a Done button.
 * No costs, no repairs, no way to add or change a chore (the server holds that line, see server/src/kinds.ts).
 */
export default function SharedChores({ user }) {
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { axios.get('/api/things/upkeep').then(({ data }) => setJobs(data.filter((j) => j.kind === 'chore'))).catch((err) => { setJobs([]); setError(errorMessage(err, t("Couldn't open the chores"))); }); }, []);
  useEffect(() => { load(); }, [load]);
  if (!jobs) return null;
  const done = async (job) => {
    setError('');
    try { await axios.post(`/api/things/upkeep/${job.id}/done`, {}); load(); } catch (err) { setError(errorMessage(err, t("Couldn't check that off"))); }
  };
  return (
    <section className="space-y-4" data-shared-chores data-keep-controls>
      <h1 className="font-display text-xl font-bold text-life-800 dark:text-life-50">{t('Chores')}</h1>
      <p className="text-sm text-gray-700 dark:text-life-100">{user.kind === 'kid' ? t('Your chores. Check one off when it is done.') : t('The chores an adult gave you. Check one off when it is done.')}</p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {jobs.length === 0 && <p className={`${cardClass} text-sm text-gray-600 dark:text-life-200`} data-empty-given>{user.kind === 'helper' ? t('No chores given to you yet.') : t('No chores right now.')}</p>}
      <ul className="space-y-2" aria-label={t('Chores')}>
        {jobs.map((job) => (
          <li key={job.id} className={`${cardClass} flex items-center gap-3`}>
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-medium text-gray-800 dark:text-life-50">{job.name}</p>
              <p className="text-xs text-gray-600 dark:text-life-200">
                {[job.member ?? (job.turns && job.assigned_to) ? t('For {name}', { name: (job.member ?? job.assigned_to).name }) : null, whenWords(job.due, !job.last_done && !job.first_due && job.due.next_reading == null), job.last_done ? t('Last done {when}', { when: shortDay(job.last_done.day) }) : null].filter(Boolean).join('. ')}
              </p>
            </div>
            {job.last_done?.day === todayHere()
              ? <span role="status" className="flex-none text-sm text-gray-700 dark:text-life-100" data-done-today>{t('Done today')}</span>
              : <button type="button" onClick={() => done(job)} aria-label={t('Done: {name}', { name: job.name })} className={`${quietButtonClass} min-h-[44px] flex-none px-4`}>{t('Done')}</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
