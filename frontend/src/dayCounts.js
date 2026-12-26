import { dateLocale, plural, t } from './lang.js';
import { fromDateInput } from './components/ui';

/**
 * A day count as a person would say it: "Haircut, 6 weeks ago", "12 days until Beach trip", "Trash day, today". The number and its
 * unit come worked out from the server (core/src/dayCounters.ts); only the words are here, whole sentences so each language can order them.
 */
const SINCE = {
  day: (n, name) => plural(n, '{name}, {n} day ago', '{name}, {n} days ago', { name }),
  week: (n, name) => plural(n, '{name}, {n} week ago', '{name}, {n} weeks ago', { name }),
  month: (n, name) => plural(n, '{name}, {n} month ago', '{name}, {n} months ago', { name }),
  year: (n, name) => plural(n, '{name}, {n} year ago', '{name}, {n} years ago', { name }),
};
// No weeks here: a day less than two months away is always counted in days.
const UNTIL = {
  day: (n, name) => plural(n, '{n} day until {name}', '{n} days until {name}', { name }),
  month: (n, name) => plural(n, '{n} month until {name}', '{n} months until {name}', { name }),
  year: (n, name) => plural(n, '{n} year until {name}', '{n} years until {name}', { name }),
};
export function countWords({ name, when, n, unit }) {
  if (when === 'today') return t('{name}, today', { name });
  if (unit === 'day' && n === 1) return when === 'since' ? t('{name}, yesterday', { name }) : t('{name}, tomorrow', { name });
  return (when === 'since' ? SINCE : UNTIL)[unit](n, name);
}

/** The day itself, always with its year: "Nov 14, 2026". */
export const countDay = (day) => fromDateInput(day).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' });
