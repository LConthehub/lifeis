/**
 * How the assistant finds things in a person's records, in plain code: searches of several words, a time limit said
 * in words, and long lists handed over a page at a time with the total, so part of a list is never taken for all of it.
 */

const singular = (w: string) => (w.length > 3 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && /(ches|shes|oes|xes)$/.test(w) ? w.slice(0, -2) : w.length > 2 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
/** Text as plain words to compare: small letters, no accents or marks, one of each rather than many. */
export const words = (text: string) => text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9À-￿]+/g, ' ').trim().split(' ').filter(Boolean).map(singular);

/** Words in a search that say nothing about what to find. */
const FILLER = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'for', 'my', 'our', 'me', 'in', 'on', 'with', 'any', 'all', 'some']);
const TIME_LIMIT = /\b(?:under|less than|in under|within|up to)\s+(\d{1,4})\s*(minutes?|mins?|hours?|hrs?)\b/i;

export type Search = { words: string[]; maxMinutes: number | null };
/** "desserts under 30 min" is the word "dessert" and a limit of 30 minutes. */
export function readSearch(search: string): Search {
  const limit = TIME_LIMIT.exec(search);
  const maxMinutes = limit ? Number(limit[1]) * (/^h/i.test(limit[2]!) ? 60 : 1) : null;
  return { words: words(limit ? search.replace(limit[0], ' ') : search).filter((w) => !FILLER.has(w)), maxMinutes };
}

/** Whether `w` is somewhere in `h`, but not just after a "not" prefix: "watched" is not in "unwatched". */
const inside = (h: string, w: string) => { const at = h.indexOf(w); return at >= 0 && !['un', 'non', 'dis'].includes(h.slice(0, at)); };

/**
 * Every word has to be found in the item, in any order. A word starts a word ("watch" finds "watched"); one of 3 letters or
 * more is also found inside a word ("man" finds "Batman", "cake" finds "Cheesecake"). So "watched" does not find "unwatched".
 */
export function hasAll(wanted: string[], ...texts: (string | null | undefined)[]): boolean {
  const have = texts.flatMap((t) => words(t ?? ''));
  return wanted.every((w) => have.some((h) => h.startsWith(w) || (w.length >= 3 && inside(h, w))));
}

/** The most items one look-up hands over. */
export const PAGE_SIZE = 60;

export type Page<T> = { items: T[]; total: number; first: number; last: number; more?: string };
/** One page of a list, from `start` items in, no longer than `room` letters. `first` and `last` count from 1. */
export function pageOf<T>(all: T[], start: unknown, room: number, most = PAGE_SIZE): Page<T> {
  const from = typeof start === 'number' && Number.isFinite(start) ? Math.max(0, Math.min(all.length, Math.trunc(start))) : 0;
  const items = all.slice(from, from + most);
  for (let size = JSON.stringify(items).length; size > room && items.length > 1; size = JSON.stringify(items).length) items.length = Math.ceil(items.length * 0.8) - (items.length < 5 ? 1 : 0);
  const last = from + items.length;
  return {
    items, total: all.length, first: items.length ? from + 1 : 0, last,
    ...(last < all.length ? { more: `Cut short: ${all.length - last} more. Ask again with start ${last} to see them.` } : {}),
  };
}
