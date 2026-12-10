/**
 * Matching the spines read from a photo of a shelf to the copies already in the Collection.
 *
 * Pure words, no database and nothing sent anywhere: the model only ever sees the photo. A spine is matched to a copy
 * by its title (a leading "The", "A" or "An" does not count, and small typos are forgiven), a copy is used for one
 * spine only (two copies of the same title match two spines of that title), and a copy already on this shelf wins a
 * tie, then one with no spot, then one kept elsewhere. A spine with only a name (an artist) matches the one unused copy
 * of that maker; none or several goes to the person to say. Weak matches go to the person too.
 */
import { FORMATS } from './media.ts';
import { labelKey } from './small.ts';

/** The most spines read from one photo. */
export const MOST_SPINES = 200;
/** Below this, a match is shown under "Check these" for the person to confirm. */
export const SURE_MATCH = 0.85;
const KINDS = ['film', 'show', 'music', 'book', 'game', 'other'];
/** A type word from a model ("tv", "movie", "album"), as the Collection names it; null when it is not a clear one. */
export function spineType(word: string | null | undefined): string | null {
  const key = labelKey(word ?? '');
  if (KINDS.includes(key)) return key;
  const other: Record<string, string> = { tv: 'show', series: 'show', 'tv show': 'show', movie: 'film', album: 'music', record: 'music', 'video game': 'game' };
  return other[key] ?? null;
}

export type SpineIn = { title: string; creator?: string | null; format?: string | null; type?: string | null; column?: number | null; lying?: boolean };
export type SpineCopy = { copy_id: number; media_id: number; title: string; creator: string | null; format: string; type: string; place_id: number | null };
export type SpineMatch = {
  title: string; creator: string | null; format: string | null;
  /** The column of the rack it was read in (1, 2, ...), when the model gave one. */
  column: number | null;
  /** Lying across the top or flat in front: not part of the row, so it goes after it. */
  lying: boolean;
  /**
   * Where it goes in the review: "match" (a sure match), "check" (a weak match, several possible copies, or no title),
   * or "new" (a title with nothing like it in the Collection).
   */
  status: 'match' | 'check' | 'new';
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

const TYPE_OF_FORMAT: [RegExp, string][] = [
  [/^(dvd|blu-?ray|vhs|4k|laserdisc|betamax)/, 'film'], [/^(vinyl|lp|cd|cassette|tape|8-?track|minidisc)$/, 'music'],
  [/^(paperback|hardcover|hardback|book|ebook|audiobook)/, 'book'], [/^(cartridge|disc|board game)/, 'game'],
];
const FORMAT_ALIAS: Record<string, string> = { hardback: 'Hardcover', bluray: 'Blu-ray', lp: 'Vinyl', record: 'Vinyl', tape: 'Cassette', '4k': '4K UHD', '8 track': '8-track', mini: 'MiniDisc' };

/** A format word the way the Collection writes it ("cassette" is "Cassette"); any other word is kept as typed. */
export function formatWord(format: string | null | undefined): string {
  const key = labelKey(format ?? '');
  if (!key) return '';
  if (FORMAT_ALIAS[key]) return FORMAT_ALIAS[key]!;
  for (const list of Object.values(FORMATS)) { const found = list.find((f) => labelKey(f) === key); if (found) return found; }
  return (format ?? '').trim();
}

/** The type and format to offer for a spine that matched nothing: what the model said, else from the format word, else a book. */
export function guessKind(format: string | null | undefined, type?: string | null): { type: string; format: string } {
  const word = formatWord(format);
  const key = labelKey(word);
  const said = spineType(type);
  const kind = said ?? TYPE_OF_FORMAT.find(([re]) => re.test(key))?.[1] ?? 'book';
  return { type: kind, format: word || (kind === 'book' ? 'Paperback' : '') };
}

/** Each spine, in order, matched to the best copy not yet used, or to none. */
export function matchSpines(spines: SpineIn[], copies: SpineCopy[], shelf: number): SpineMatch[] {
  const used = new Set<number>();
  const rank = (c: SpineCopy) => (c.place_id === shelf ? 2 : c.place_id === null ? 1 : 0);
  return spines.map((s) => {
    const guess = guessKind(s.format, s.type);
    const out = (copy: SpineCopy | null, score: number, status: SpineMatch['status']): SpineMatch => {
      if (copy) used.add(copy.copy_id);
      return { title: s.title, creator: s.creator ?? null, format: s.format ?? null, column: s.column ?? null, lying: s.lying === true, status, copy_id: copy ? copy.copy_id : null, score, type: guess.type, guess_format: guess.format };
    };
    if (!s.title.trim()) {
      // Only a name (an artist on the spine): one copy of that maker not yet used is a match; none or several is for the person to say.
      const maker = labelKey(s.creator ?? '');
      const same = maker ? copies.filter((c) => !used.has(c.copy_id) && labelKey(c.creator ?? '') === maker) : [];
      return same.length === 1 ? out(same[0]!, 0.9, 'match') : out(null, 0, 'check');
    }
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
    if (!best) return out(null, 0, 'new');
    const score = Math.min(1, Math.round(top * 100) / 100);
    return out(best, score, score >= SURE_MATCH ? 'match' : 'check');
  });
}
