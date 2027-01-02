import { Link } from 'react-router-dom';
import Picture from './Picture';
import { minutesText } from './ui';
import { clockWords } from '../clock';
import { said, t } from '../lang.js';

/**
 * The lines of one past day, under a heading for each kind, in the order a day goes: plans and the calendar, meals, what
 * was worked on and done, what was enjoyed, what was added, pictures, and the person's own jottings last.
 */
const GROUPS = [
  ['plan', 'Plans'], ['event', 'Calendar'], ['meal', 'Meals'], ['session', 'Projects'], ['step', 'Projects'], ['finished', 'Projects'],
  ['upkeep', 'Upkeep'], ['media', 'Watched, read or heard'], ['thing', 'Things added'], ['recipe', 'Recipes saved'],
  ['picture', 'Pictures'], ['weighed', 'Pets'], ['jotting', 'Jottings'],
];
const HEADING = Object.fromEntries(GROUPS);
const ORDER = [...new Set(GROUPS.map(([, heading]) => heading))];

/** One line in words. */
export function backLine(l) {
  if (l.kind === 'step') return t('Done: {what}', { what: l.title });
  if (l.kind === 'finished') return t('Finished: {what}', { what: l.title });
  if (l.kind === 'upkeep') return t('Done: {what}', { what: l.title });
  if (l.kind === 'meal' && l.title === 'A meal') return said(l.title);
  return l.title;
}
/** The few more words after a line. */
export function backDetail(l) {
  if (l.kind === 'event') return l.detail ? clockWords(l.detail) || l.detail : null;
  if (l.kind === 'meal') return l.detail ? said(l.detail) : null;
  if (l.kind === 'session') return [l.minutes ? minutesText(l.minutes) : null, l.detail].filter(Boolean).join(' · ') || null;
  if (l.kind === 'media') return null;
  return l.detail;
}

export function grouped(lines) {
  const groups = new Map(ORDER.map((heading) => [heading, []]));
  for (const l of lines) groups.get(HEADING[l.kind] ?? 'Calendar').push(l);
  return [...groups].filter(([, list]) => list.length > 0);
}

export default function BackLines({ lines }) {
  return (
    <div className="space-y-3" data-back-lines>
      {grouped(lines).map(([heading, list]) => (
        <section key={heading} aria-label={t(heading)} data-back-kind={heading}>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-life-600 dark:text-life-200">{t(heading)}</h3>
          <ul className="space-y-1">
            {list.map((l, i) => (
              <li key={`${l.kind}-${i}`} className="break-words text-sm text-gray-800 dark:text-life-50">
                {l.link
                  ? <Link to={l.link} className="inline-flex min-h-[44px] items-center underline sm:min-h-0">{backLine(l)}</Link>
                  : backLine(l)}
                {backDetail(l) && <span className="ml-2 text-xs text-gray-500 dark:text-life-300">{backDetail(l)}</span>}
                {l.picture && <Picture src={l.picture} alt={l.title} loading="lazy" className="mt-1 block max-h-40 max-w-full rounded-xl object-contain" />}
              </li>
            ))}
          </ul>
          {heading === 'Jottings' && <p className="mt-1 text-xs text-gray-500 dark:text-life-300">{t('Only visible to you.')}</p>}
        </section>
      ))}
    </div>
  );
}
