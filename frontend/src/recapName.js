import { t } from './lang.js';

/**
 * The name of the year in review, in one place: "Life in 2026", and the year changes each time.
 * To rename it, change the words here (and their Spanish in lang/es/remembers.js). Every page and card reads it from here.
 */
export const recapName = (year) => t('Life in {year}', { year });

/**
 * The year Home points to: last year through January, this year in December, and nothing the rest of the time.
 * `day` is today as 2046-03-05.
 */
export function recapYearFor(day) {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  return month === 1 ? year - 1 : month === 12 ? year : null;
}
