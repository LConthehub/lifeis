/**
 * Matching the spines read from a photo of a shelf to the copies already in the Collection.
 *
 * Pure words, no database and nothing sent anywhere: the model only ever sees the photo. A spine is matched to a copy
 * by its title (a leading "The", "A" or "An" does not count, and small typos are forgiven), a copy is used for one
 * spine only (two copies of the same title match two spines of that title), and a copy already on this shelf wins a
 * tie, then one with no spot, then one kept elsewhere.
 */
import { labelKey } from './small.ts';

export type SpineIn = { title: string; creator?: string | null; format?: string | null };
export type SpineCopy = { copy_id: number; media_id: number; title: string; creator: string | null; format: string; type: string; place_id: number | null };
export type SpineMatch = {
  title: string; creator: string | null; format: string | null;
  /** The copy it was matched to, or null: offered as a new title. */
  copy_id: number | null;
  /** 1 for the same words, less for close ones; 0 when nothing matched. */
  score: number;
  /** For a new title: the guess at what it is and its format, for the person to change. */
  type: string;
  guess_format: string;
};

/** Spine words with no leading article, in the form a title is compared in. */
export const spineKey = (title: string): string => labelKey(title).replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().replace(/^(the|a|an)\s+/, '').replace(/\s+/g, ' ').trim();

/** How many single-letter changes turn one word into the other (at most `limit`, then it gives up). */
function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let before = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) row.push(Math.min(before[j]! + 1, row[j - 1]! + 1, before[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    before = row;
  }
  return before[b.length]!;
}

/** How alike two titles are, from 0 to 1. */
export function likeness(spine: string, title: string): number {
  const a = spineKey(spine);
  const b = spineKey(title);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const longest = Math.max(a.length, b.length);
  const far = distance(a, b, Math.ceil(longest * 0.25));
  const score = 1 - far / longest;
  return score >= 0.75 ? score : 0;
}

const TYPE_OF_FORMAT: [RegExp, string, string][] = [
  [/^(dvd|blu-?ray|vhs|4k|laserdisc|betamax)/, 'film', ''], [/^(vinyl|lp|cd|cassette|tape|8-track|minidisc)$/, 'music', ''],
  [/^(paperback|hardcover|hardback|book)/, 'book', ''], [/^(cartridge|disc|board game)/, 'game', ''],
];
const FORMAT_WORD: Record<string, string> = { paperback: 'Paperback', hardcover: 'Hardcover', hardback: 'Hardcover', dvd: 'DVD', 'blu-ray': 'Blu-ray', bluray: 'Blu-ray', vhs: 'VHS', cd: 'CD', vinyl: 'Vinyl', lp: 'Vinyl', cassette: 'Cassette' };

/** The type and format to offer for a spine that matched nothing: from the format word if the model saw one, else a book. */
export function guessKind(format: string | null | undefined): { type: string; format: string } {
  const key = labelKey(format ?? '');
  const word = FORMAT_WORD[key] ?? (format ? format.trim() : '');
  const type = TYPE_OF_FORMAT.find(([re]) => re.test(key))?.[1] ?? 'book';
  return { type, format: word || (type === 'book' ? 'Paperback' : '') };
}

/** Each spine, in order, matched to the best copy not yet used, or to none. */
export function matchSpines(spines: SpineIn[], copies: SpineCopy[], shelf: number): SpineMatch[] {
  const used = new Set<number>();
  const rank = (c: SpineCopy) => (c.place_id === shelf ? 2 : c.place_id === null ? 1 : 0);
  return spines.map((s) => {
    let best: SpineCopy | null = null;
    let top = 0;
    for (const c of copies) {
      if (used.has(c.copy_id)) continue;
      let score = likeness(s.title, c.title);
      if (score === 0) continue;
      // The same maker is a little more sure; a different one a little less.
      if (s.creator && c.creator) score += labelKey(s.creator) === labelKey(c.creator) ? 0.02 : -0.02;
      if (!best || score > top + 1e-9 || (Math.abs(score - top) <= 1e-9 && (rank(c) > rank(best) || (rank(c) === rank(best) && c.copy_id < best.copy_id)))) { best = c; top = score; }
    }
    const guess = guessKind(s.format);
    if (best) used.add(best.copy_id);
    return { title: s.title, creator: s.creator ?? null, format: s.format ?? null, copy_id: best ? best.copy_id : null, score: best ? Math.min(1, Math.round(top * 100) / 100) : 0, type: guess.type, guess_format: guess.format };
  });
}
