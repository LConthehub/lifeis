import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import BackLines from '../components/BackLines';
import { HowThisWorks, cardClass, inputClass, quietButtonClass, fromDateInput, toDateInput } from '../components/ui';
import { recapName } from '../recapName';
import { dateLocale, plural, t } from '../lang.js';

/**
 * Look back: any past day, as Life Is holds it, and the same date in earlier years. It is read from what is already here
 * (plans, the calendar, meals, projects, upkeep, what was enjoyed, things added, pictures and your own jottings).
 * Nothing is looked up or sent anywhere.
 */
const longDay = (day) => fromDateInput(day).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shift = (day, { days = 0, years = 0 }) => {
  const d = fromDateInput(day);
  if (years) d.setFullYear(d.getFullYear() + years);
  d.setDate(d.getDate() + days);
  return toDateInput(d);
};

export default function LookBack() {
  const today = toDateInput(new Date());
  const [params, setParams] = useSearchParams();
  const asked = params.get('day');
  // With no day asked for, it opens on this date a year ago.
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : shift(today, { years: -1 });
  const [back, setBack] = useState(null);
  const [same, setSame] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stale = false;
    setFailed(false);
    axios.get('/api/look-back', { params: { day } }).then(({ data }) => { if (!stale) setBack(data); }).catch(() => { if (!stale) { setBack(null); setFailed(true); } });
    return () => { stale = true; };
  }, [day]);
  useEffect(() => { axios.get('/api/look-back/today').then(({ data }) => setSame(data)).catch(() => setSame(null)); }, []);
  const go = (next) => setParams(next > today ? { day: today } : { day: next });
  const year = Number(day.slice(0, 4));
  const control = `${quietButtonClass} min-h-[44px]`;
  return (
    <div className="space-y-4" data-look-back>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-xl font-semibold text-life-800 dark:text-life-50">{t('Look back')}</h1>
        <Link to={`/look-back/year/${year}`} className={control} data-recap-link>{recapName(year)}</Link>
        <Link to="/pass-it-on" className={control} data-pass-link>{t('Pass it on')}</Link>
      </div>
      <p className="text-sm text-gray-600 dark:text-life-100">{t('Any past day, as Life Is holds it.')}</p>
      <HowThisWorks>
        <p>{t('A day is gathered from what is already in Life Is: plans, the calendar, meals, project work, upkeep done, what you watched, read or heard, things added, recipes saved, pictures and your own jottings.')}</p>
        <p>{t('Money, medicines, checkups and check-ins are left out. Your jottings show only to you.')}</p>
      </HowThisWorks>

      <section className={cardClass} aria-label={t('One day')}>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 text-sm text-gray-700 dark:text-life-100">
            <span className="mb-1 block">{t('Day')}</span>
            <input type="date" value={day} max={today} onChange={(e) => e.target.value && go(e.target.value)} className={`${inputClass} min-h-[44px]`} data-back-day />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={() => go(shift(day, { years: -1 }))} className={control}>{t('A year before')}</button>
          <button type="button" onClick={() => go(shift(day, { days: -1 }))} className={control}>{t('The day before')}</button>
          <button type="button" onClick={() => go(shift(day, { days: 1 }))} disabled={day >= today} className={control}>{t('The day after')}</button>
          <button type="button" onClick={() => go(shift(day, { years: 1 }))} disabled={shift(day, { years: 1 }) > today} className={control}>{t('A year after')}</button>
        </div>
        <h2 className="mb-2 mt-4 font-semibold text-life-800 dark:text-life-50" data-back-title>{longDay(day)}</h2>
        {failed && <p className="text-sm text-red-600" role="alert">{t("That day didn't load. Try again in a moment.")}</p>}
        {back && back.lines.length === 0 && <p className="text-sm text-gray-500 dark:text-life-300" data-back-empty>{t('Life Is holds nothing for this day.')}</p>}
        {back && back.lines.length > 0 && <BackLines lines={back.lines} />}
      </section>

      {same && same.years.length > 0 && (
        <section className={cardClass} aria-label={t('This day in earlier years')} data-same-day>
          <h2 className="mb-2 font-semibold text-life-800 dark:text-life-50">{t('This day in earlier years')}</h2>
          <ul className="space-y-2">
            {same.years.map((y) => (
              <li key={y.year}>
                <button type="button" onClick={() => go(y.day)} className="flex min-h-[44px] w-full flex-wrap items-baseline gap-x-2 rounded-xl px-2 text-left hover:bg-life-50 dark:hover:bg-life-700">
                  <span className="font-medium text-life-800 dark:text-life-50">{y.year}</span>
                  <span className="text-xs text-gray-500 dark:text-life-300">{plural(y.years_ago, '{n} year ago', '{n} years ago')}</span>
                  <span className="min-w-0 flex-1 break-words text-sm text-gray-700 dark:text-life-100">{y.lines.slice(0, 3).map((l) => l.title).join(' · ')}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
