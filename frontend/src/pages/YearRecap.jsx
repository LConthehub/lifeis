import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';
import { HowThisWorks, cardClass, minutesText, quietButtonClass } from '../components/ui';
import { recapName } from '../recapName';
import { dateLocale, plural, t } from '../lang.js';

/**
 * The year in review (its name is in recapName.js). Every number is a count of what Life Is already holds for that year.
 * Nothing is looked up or sent anywhere, and nothing is guessed.
 */
/** What was watched, read or heard, by kind, in the collection's own words. */
const TYPE_WORDS = { film: 'Films', show: 'Shows', music: 'Music', book: 'Books', game: 'Games', other: 'Other' };
const monthName = (month) => new Date(2001, month - 1, 15).toLocaleDateString(dateLocale(), { month: 'long' });

function Count({ n, label }) {
  return (
    <li className="rounded-xl bg-life-50 px-3 py-2 dark:bg-life-700" data-recap-count>
      <span className="block text-2xl font-semibold text-life-800 dark:text-life-50">{n}</span>
      <span className="block break-words text-xs text-gray-600 dark:text-life-200">{label}</span>
    </li>
  );
}

function Names({ title, list, more = 0, times }) {
  if (list.length === 0) return null;
  return (
    <section className={cardClass} aria-label={title}>
      <h2 className="mb-2 font-semibold text-life-800 dark:text-life-50">{title}</h2>
      <ol className="space-y-1">
        {list.map((x, i) => (
          <li key={`${x.name}-${i}`} className="flex items-baseline gap-2 text-sm">
            {x.link ? <Link to={x.link} className="inline-flex min-h-[44px] min-w-0 flex-1 items-center break-words underline sm:min-h-0">{x.name}</Link> : <span className="min-w-0 flex-1 break-words">{x.name}</span>}
            {times && x.times != null && <span className="whitespace-nowrap text-xs text-gray-500 dark:text-life-300">{plural(x.times, '{n} time', '{n} times')}</span>}
          </li>
        ))}
      </ol>
      {more > 0 && <p className="mt-1 text-xs text-gray-500 dark:text-life-300">{t('and {n} more', { n: more })}</p>}
    </section>
  );
}

export default function YearRecap() {
  const year = Number(useParams().year);
  const [recap, setRecap] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stale = false;
    setRecap(null); setFailed(false);
    axios.get(`/api/look-back/year/${year}`).then(({ data }) => { if (!stale) setRecap(data); }).catch(() => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [year]);
  if (failed) return <p className="text-sm text-red-600" role="alert">{t("That year didn't load. Try again in a moment.")}</p>;
  if (!recap) return null;
  const r = recap;
  const typeWord = (type) => t(TYPE_WORDS[type] ?? 'Other');
  const older = r.years.filter((y) => y < year)[0];
  const newer = r.years.filter((y) => y > year).at(-1);
  const control = `${quietButtonClass} min-h-[44px]`;
  const counts = [
    r.meals.cooked > 0 && [r.meals.cooked, plural(r.meals.cooked, 'meal cooked', 'meals cooked')],
    r.meals.new_recipes > 0 && [r.meals.new_recipes, plural(r.meals.new_recipes, 'recipe saved', 'recipes saved')],
    r.projects.finished_count > 0 && [r.projects.finished_count, plural(r.projects.finished_count, 'project finished', 'projects finished')],
    r.projects.minutes > 0 && [minutesText(r.projects.minutes), plural(r.projects.sittings, 'on projects, over {n} sitting', 'on projects, over {n} sittings')],
    r.projects.steps > 0 && [r.projects.steps, plural(r.projects.steps, 'project step done', 'project steps done')],
    r.upkeep.done > 0 && [r.upkeep.done, plural(r.upkeep.done, 'upkeep job done', 'upkeep jobs done')],
    r.things.added > 0 && [r.things.added, plural(r.things.added, 'thing added', 'things added')],
    r.plans.count > 0 && [r.plans.count, plural(r.plans.count, 'plan held', 'plans held')],
    r.calendar.events > 0 && [r.calendar.events, plural(r.calendar.events, 'thing on the calendar', 'things on the calendar')],
    r.pictures > 0 && [r.pictures, plural(r.pictures, 'picture added', 'pictures added')],
    ...r.media.map((m) => [m.n, typeWord(m.type)]),
  ].filter(Boolean);
  return (
    <div className="space-y-4" data-recap={year}>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold text-life-800 dark:text-life-50" data-recap-name>{recapName(year)}</h1>
        <button type="button" onClick={() => window.print()} className={`${control} print:hidden`}>{t('Print')}</button>
      </div>
      <p className="text-sm text-gray-600 dark:text-life-100">{r.so_far ? t('Your year so far, from what is in Life Is.') : t('Your year, from what is in Life Is.')}</p>
      <div className="print:hidden">
        <HowThisWorks>
          <p>{t('Every number is a count of what Life Is already holds for the year.')}</p>
          <p>{t('Money, medicines, checkups and check-ins are left out. Meals, plans and the calendar are your household\'s. The rest is your own.')}</p>
        </HowThisWorks>
      </div>

      {r.empty ? (
        <div className={`${cardClass} text-sm text-gray-600 dark:text-life-100`} data-recap-empty>
          {r.so_far ? t('Nothing yet this year. Plan a meal or log some project time and it starts to fill in.') : t('Life Is holds nothing for {year}.', { year })}
        </div>
      ) : (
        <>
          <section className={cardClass} aria-label={t('The year in numbers')}>
            <h2 className="mb-2 font-semibold text-life-800 dark:text-life-50">{t('The year in numbers')}</h2>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {counts.map(([n, label], i) => <Count key={i} n={n} label={label} />)}
            </ul>
            {r.busiest_month && <p className="mt-3 text-sm text-gray-700 dark:text-life-100" data-recap-month>{t('Your busiest month was {month}.', { month: monthName(r.busiest_month) })}</p>}
          </section>
          <Names title={t('Cooked the most')} list={r.meals.top} times />
          <Names title={t('Projects finished')} list={r.projects.finished} more={r.projects.finished_count - r.projects.finished.length} />
          <Names title={t('Plans held')} list={r.plans.held} more={r.plans.count - r.plans.held.length} />
          <Names title={t('Upkeep done the most')} list={r.upkeep.top} times />
          {r.jottings.written > 0 && (
            <section className={cardClass} aria-label={t('Jottings')} data-recap-jottings>
              <h2 className="mb-1 font-semibold text-life-800 dark:text-life-50">{t('Jottings')}</h2>
              <p className="text-sm text-gray-700 dark:text-life-100">
                {plural(r.jottings.written, 'You wrote {n} jotting.', 'You wrote {n} jottings.')}
                {r.jottings.tied > 0 && ` ${plural(r.jottings.tied, '{n} is tied to something.', '{n} are tied to something.')}`}
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-life-300">{t('Only visible to you.')}</p>
            </section>
          )}
        </>
      )}

      <div className="flex flex-wrap gap-2 print:hidden">
        {older && <Link to={`/look-back/year/${older}`} className={control} data-recap-older>{recapName(older)}</Link>}
        {newer && <Link to={`/look-back/year/${newer}`} className={control} data-recap-newer>{recapName(newer)}</Link>}
        <Link to={`/look-back?day=${year}-01-01`} className={control}>{t('Look back at a day')}</Link>
      </div>
    </div>
  );
}
