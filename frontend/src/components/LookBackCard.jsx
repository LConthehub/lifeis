import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { backLine } from './BackLines';
import { cardClass, quietButtonClass } from './ui';
import { recapName, recapYearFor } from '../recapName';
import { plural, t } from '../lang.js';

/**
 * Home's "Look back" card: what Life Is holds for today's date in earlier years, newest first, and in December and
 * January a way to the year in review. A day with nothing to look back on leaves no box.
 */
export default function LookBackCard({ day, className = '' }) {
  const [same, setSame] = useState(null);
  useEffect(() => { axios.get('/api/look-back/today', { params: { short: 1 } }).then(({ data }) => setSame(data)).catch(() => setSame(null)); }, [day]);
  const recapYear = recapYearFor(day);
  const years = same?.years ?? [];
  if (years.length === 0 && recapYear === null) return null;
  const lastYear = years[0]?.years_ago === 1;
  return (
    <section className={`${cardClass} ${className}`} aria-label={t('Look back')} data-card="lookback">
      <div className="mb-2 flex flex-wrap items-center gap-x-2">
        <h2 className="mr-auto font-semibold text-life-800 dark:text-life-50">{lastYear ? t('This time last year') : t('Look back')}</h2>
        <Link to="/look-back" className="inline-flex min-h-11 items-center text-xs text-life-600 hover:underline dark:text-life-200">{`${t('Look back')} →`}</Link>
      </div>
      {years.length > 0 && (
        <ul className="space-y-2">
          {years.slice(0, 3).map((y) => (
            <li key={y.year}>
              <Link to={`/look-back?day=${y.day}`} className="block min-h-[44px] rounded-xl px-2 py-1 hover:bg-life-50 dark:hover:bg-life-700" data-back-year={y.year}>
                <span className="text-xs text-gray-500 dark:text-life-300">{`${y.year} · ${plural(y.years_ago, '{n} year ago', '{n} years ago')}`}</span>
                <span className="block break-words text-sm text-gray-800 dark:text-life-50">{y.lines.slice(0, 3).map((l) => backLine(l)).join(' · ')}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {recapYear !== null && <Link to={`/look-back/year/${recapYear}`} className={`${quietButtonClass} mt-2 min-h-[44px]`} data-recap-link>{recapName(recapYear)}</Link>}
    </section>
  );
}
