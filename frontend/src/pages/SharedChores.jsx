import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { cardClass, errorMessage, quietButtonClass } from '../components/ui';

const whenWords = (due) => {
  if (due.days_left === null) return '';
  if (due.days_left < 0) return due.days_left === -1 ? 'Was due yesterday' : `Was due ${-due.days_left} days ago`;
  if (due.days_left === 0) return 'Due today';
  return due.days_left === 1 ? 'Due tomorrow' : `Due in ${due.days_left} days`;
};

/**
 * The chores as a kid or a helper sees them: a kid's own child's, a helper's the ones an adult shared. Plain, with a Done button.
 * No costs, no repairs, no way to add or change a chore (the server holds that line, see server/src/kinds.ts).
 */
export default function SharedChores({ user }) {
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { axios.get('/api/things/upkeep').then(({ data }) => setJobs(data.filter((j) => j.kind === 'chore'))).catch((err) => { setJobs([]); setError(errorMessage(err, "Couldn't open the chores")); }); }, []);
  useEffect(() => { load(); }, [load]);
  if (!jobs) return null;
  const done = async (job) => {
    setError('');
    try { await axios.post(`/api/things/upkeep/${job.id}/done`, {}); load(); } catch (err) { setError(errorMessage(err, "Couldn't check that off")); }
  };
  return (
    <section className="space-y-4" data-shared-chores data-keep-controls>
      <h1 className="font-display text-xl font-bold text-life-800 dark:text-life-50">Chores</h1>
      <p className="text-sm text-gray-700 dark:text-life-100">{user.kind === 'kid' ? 'Your chores. Check one off when it is done.' : 'The chores an adult gave you. Check one off when it is done.'}</p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {jobs.length === 0 && <p className={`${cardClass} text-sm text-gray-600 dark:text-life-200`} data-empty-given>{user.kind === 'helper' ? 'No chores given to you yet.' : 'No chores right now.'}</p>}
      <ul className="space-y-2" aria-label="Chores">
        {jobs.map((job) => (
          <li key={job.id} className={`${cardClass} flex items-center gap-3`}>
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-medium text-gray-800 dark:text-life-50">{job.name}</p>
              <p className="text-xs text-gray-600 dark:text-life-200">
                {[job.member ? `For ${job.member.name}` : null, whenWords(job.due), job.last_done ? `Last done ${job.last_done.day}` : null].filter(Boolean).join('. ')}
              </p>
            </div>
            <button type="button" onClick={() => done(job)} aria-label={`Done: ${job.name}`} className={`${quietButtonClass} min-h-[44px] flex-none px-4`}>Done</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
