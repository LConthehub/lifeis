/**
 * Events that come round: every week, every two weeks, or every month. One row is kept for the event (its first day, how
 * it repeats, and the last day it may fall on, if it ends). Each time it comes round is worked out when it is read, so
 * changing or deleting the event changes every time at once.
 *
 * A monthly event falls on the same day of the month as its first day. In a month too short to have that day (the 31st in
 * April), it falls on the month's last day.
 */
import { addDays, dayNumber } from './small.ts';

export const REPEATS = ['weekly', 'two_weeks', 'monthly'] as const;
export type Repeats = (typeof REPEATS)[number];
export const isRepeats = (value: unknown): value is Repeats => (REPEATS as readonly unknown[]).includes(value);
/** In words, as the calendar and an AI app say it. */
export const REPEAT_WORDS: Record<Repeats, string> = { weekly: 'Every week', two_weeks: 'Every two weeks', monthly: 'Every month' };

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const two = (n: number) => String(n).padStart(2, '0');

/**
 * Each day an event that began on `first` comes round from `start` to `end` (both included), in order. `until` is the last
 * day it may fall on, or null for no end.
 */
export function occurrences(first: string, repeats: Repeats, until: string | null, start: string, end: string): string[] {
  const last = until !== null && until < end ? until : end;
  const from = first > start ? first : start;
  if (from > last) return [];
  const out: string[] = [];
  if (repeats === 'monthly') {
    const wanted = Number(first.slice(8, 10));
    let year = Number(from.slice(0, 4));
    let month = Number(from.slice(5, 7));
    for (let n = 0; n < 2400; n += 1) {
      const day = `${year}-${two(month)}-${two(Math.min(wanted, daysIn(year, month)))}`;
      if (day > last) break;
      if (day >= from) out.push(day);
      month += 1;
      if (month > 12) { month = 1; year += 1; }
    }
    return out;
  }
  const step = repeats === 'weekly' ? 7 : 14;
  const behind = (dayNumber(from) - dayNumber(first)) % step;
  for (let day = behind === 0 ? from : addDays(from, step - behind); day <= last; day = addDays(day, step)) out.push(day);
  return out;
}

/** The part of a WHERE clause for the repeating events that could fall from `start` to `end`: give it [end, start]. */
export const REPEATING_WHERE = 'repeats IS NOT NULL AND day <= ? AND (repeat_until IS NULL OR repeat_until >= ?)';
