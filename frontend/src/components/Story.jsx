import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import Picture from './Picture';
import NoteText from './NoteText';
import { cardClass, minutesText, quietButtonClass } from './ui';
import { money } from './Records';
import { dateLocale, t } from '../lang.js';
import { saidStarter } from '../saidThings.js';

/**
 * The story of one thing, recipe, project, plan or pet: everything Life Is already knows happened to it, in one list,
 * newest first, under the year it happened in. Nothing is typed here. It fills in as the thing is used, cooked, worked on
 * and written about. A jotting tied to it shows here too, only for the person who wrote it.
 */

const FIRST = 8;
const dayOf = (day) => new Date(`${day}T12:00:00`);
const monthDay = (day) => dayOf(day).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
const fullDay = (day) => dayOf(day).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
const HOW_GONE = { sold: 'Sold', given: 'Given away', thrown: 'Thrown out', stolen: 'Stolen' };

/** A use of a thing, in the words its history always had: "Used for Fix the fence (Woodwork)", "Used (Reading)". */
function usedLine(e) {
  const what = [e.text && t('for {project}', { project: e.text }), e.activity && !e.text?.includes(e.activity) && `(${saidStarter(e.activity)})`].filter(Boolean).join(' ');
  return what ? t('Used {what}', { what }) : t('Used');
}

/** One line of a story in words. The same words print in the book of stories. */
export function storyLine(e, kind) {
  switch (e.what) {
    case 'saved': return t('Added to Life Is');
    case 'bought': return [e.text ? t('Bought at {store}', { store: e.text }) : t('Bought'), e.cents != null && money(e.cents)].filter(Boolean).join(' · ');
    case 'added': return e.to ? t('Added, in {place}', { place: e.to }) : t('Added');
    case 'moved':
      if (!e.to) return t('Taken out of {place}', { place: e.from });
      return e.from ? t('Moved from {from} to {to}', { from: e.from, to: e.to }) : t('Put in {place}', { place: e.to });
    case 'used':
      if (kind === 'project') return t('Used: {what}', { what: e.text });
      return usedLine(e);
    case 'upkeep': return t('Done: {what}', { what: e.text });
    case 'gone': return [t(HOW_GONE[e.text] ?? e.text ?? 'Gone'), e.to && t('to {who}', { who: e.to })].filter(Boolean).join(' · ');
    case 'cooked': return t('Cooked');
    case 'started': return t('Started');
    case 'step': return t('Done: {what}', { what: e.text });
    case 'worked': return e.minutes ? t('Worked on it for {time}', { time: minutesText(e.minutes) }) : t('Worked on it');
    case 'paid': return [t('Paid for {what}', { what: e.text }), e.cents != null && money(e.cents)].filter(Boolean).join(' · ');
    case 'picture': return e.text || t('A picture was added');
    case 'finished': return t('Finished');
    case 'happened': return e.to ? t('It ran through {day}', { day: fullDay(e.to) }) : t('The day it happened');
    case 'told': return t('How it went');
    case 'born': return t('Born');
    case 'weighed': return t('Weighed {amount}', { amount: e.text });
    case 'jotting': return e.text;
    default: return e.text ?? '';
  }
}

/** The lines of a story under the year each happened in, newest year first. */
export function byYear(entries) {
  const years = [];
  for (const e of entries) {
    const year = e.day.slice(0, 4);
    if (years.at(-1)?.year !== year) years.push({ year, entries: [] });
    years.at(-1).entries.push(e);
  }
  return years;
}

export function StoryLines({ entries, kind }) {
  return (
    <div className="space-y-3">
      {byYear(entries).map((y) => (
        <section key={y.year} aria-label={y.year}>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-life-600 dark:text-life-200" data-story-year>{y.year}</h3>
          <ol className="space-y-2">
            {y.entries.map((e, i) => (
              <li key={`${e.day}-${e.what}-${i}`} className="flex gap-3 text-sm" data-story={e.what}>
                <span className="w-14 shrink-0 whitespace-nowrap pt-0.5 text-xs text-gray-500 dark:text-life-300">{monthDay(e.day)}</span>
                <span className="min-w-0 flex-1 break-words text-gray-800 dark:text-life-50">
                  {e.what === 'jotting' && <span className="mr-1 rounded bg-life-50 px-1.5 py-0.5 text-xs text-life-700 dark:bg-life-700 dark:text-life-100">{t('Jotting')}</span>}
                  {e.link && e.what !== 'picture'
                    ? <Link to={e.link} className="inline-flex min-h-[44px] items-center underline sm:min-h-0">{storyLine(e, kind)}</Link>
                    : storyLine(e, kind)}
                  {e.what === 'told' && <span className="mt-1 block whitespace-pre-line rounded-xl bg-life-50 px-3 py-2 text-sm dark:bg-life-700"><NoteText of={e.text} /></span>}
                  {e.note && <span className="block text-xs text-gray-500 dark:text-life-300"><NoteText of={e.note} /></span>}
                  {e.picture && <Picture src={e.picture} alt={e.text || t('A picture')} loading="lazy" className="mt-1 block max-h-40 max-w-full rounded-xl object-contain" />}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/** The story card on a page. `fresh` is anything that changes when the page's own data does, so the story is read again. */
export default function Story({ kind, id, fresh, only }) {
  const [story, setStory] = useState(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let stale = false;
    axios.get(`/api/story/${kind}/${id}`).then(({ data }) => { if (!stale) setStory(data); }).catch(() => { if (!stale) setStory(null); });
    return () => { stale = true; };
  }, [kind, id, fresh]);
  if (!story) return null;
  // A page that already tells the rest itself (a plan) asks for the jottings alone, and shows no card when there are none.
  const whole = only ? story.entries.filter((e) => e.what === only) : story.entries;
  if (only && whole.length === 0) return null;
  const entries = all ? whole : whole.slice(0, FIRST);
  const own = whole.some((e) => e.own);
  return (
    <section className={cardClass} data-story-card={kind}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-life-800 dark:text-life-50">{only === 'jotting' ? t('Your jottings about it') : t('Its story')}</h2>
        {!only && whole.length > 0 && <Link to={`/pass-it-on?with=${kind}:${id}`} className={`${quietButtonClass} min-h-[44px]`} data-story-pass>{t('Pass it on')}</Link>}
      </div>
      {whole.length === 0
        ? <p className="text-sm text-gray-500 dark:text-life-300">{t('Nothing yet.')}</p>
        : <StoryLines entries={entries} kind={kind} />}
      {own && <p className="mt-3 text-xs text-gray-500 dark:text-life-300" data-story-own>{only === 'jotting' ? t('Only visible to you.') : t('Your jottings show here. Only visible to you.')}</p>}
      {whole.length > FIRST && (
        <button type="button" onClick={() => setAll(!all)} className={`${quietButtonClass} mt-3 min-h-[44px]`} aria-expanded={all} data-story-more>
          {all ? t('Show less') : t('Show all {n}', { n: whole.length })}
        </button>
      )}
    </section>
  );
}
