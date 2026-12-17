/**
 * Films, shows, music, books and games: what you own, on every format, and what you've watched, read or heard.
 *
 * A title is the work itself: Alien, Rumours, Dune. What you own of it is its copies, one for each: the VHS
 * on the shelf, the Blu-ray in the bin, the file on your media server. A copy has a format (any word you
 * like: VHS, Betamax, Vinyl, Paperback), a place (the same places your other things use), and who it's lent
 * to. A title with no copies can be marked as wanted.
 *
 * A copy is checked out to a person in the household (a child with no sign-in, kept in `household_members`) or to a
 * name typed for someone outside the house. Either way `lent_to` holds the name, so lists, reminders and search read
 * it as they always did; `lent_member` also names the household member, so a renamed child keeps their movies.
 *
 * A copy that is checked out has a due day (`due_on`; none for one that was out before there were due days), and
 * each time with someone is a turn (`media_turns`): who, from when, to when. Every way a copy goes out or comes back
 * writes it: the buttons, scanning a stack, and the copy's own form.
 *
 * A title can also be only on a list (mediaLists.ts) or wanted: not owned. Those are kept with `listed_only` set, and
 * `list` leaves them out, so nothing that counts what is owned (the Collection, its counts and formats, the printable
 * list, the home page) sees them. Adding a copy takes the mark off.
 *
 * Each time you watch, read, listen or play is a line in the title's log, with its day. A log line can
 * belong to a project session, which is how "watched Alien while sewing" is kept.
 *
 * `media(db, owner)` is one person's collection: everything it reads and writes is theirs.
 */
import { atomic, type Db, type Queries, type Value } from './db.ts';
import { shown } from './displayName.ts';
import { historyOf, noteHistory, noteMove, placePath, type HistoryEntry } from './history.ts';
import { placePaths } from './inventory.ts';
import { matchSpines, MOST_SPINES, type SpineIn, type SpineMatch } from './spines.ts';
import { Problem } from './problem.ts';
import { attachTags, onlyTagged, unlink, type TagRef } from './tags.ts';
import { addDays, clean, dayNumber, dayOrNull, inOrder, labelKey, stamp, todayOf, type Clock } from './small.ts';
import { anyColumn, readSearch, searchWhere } from './searchQuery.ts';

export const MEDIA_TYPES = ['film', 'show', 'music', 'book', 'game', 'other'] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

/** Formats offered for each type. Only suggestions: a format is whatever the person types. */
export const FORMATS: Record<MediaType, string[]> = {
  film: ['VHS', 'DVD', 'Blu-ray', '4K UHD', 'LaserDisc', 'Betamax', 'Digital'],
  show: ['VHS', 'DVD', 'Blu-ray', '4K UHD', 'Digital'],
  music: ['Vinyl', 'CD', 'Cassette', '8-track', 'MiniDisc', 'Digital'],
  book: ['Hardcover', 'Paperback', 'eBook', 'Audiobook', 'Book on CD', 'Book on tape'],
  game: ['Cartridge', 'Disc', 'Digital', 'Board game'],
  other: [],
};

export type MediaInput = {
  /** For grown-ups only: kid sign-ins never see it, and a copy of it is never checked out to a kid. Left out: unchanged (a new title is for everyone). */
  grown_ups?: boolean;
  type: string;
  title: string;
  /** The director, the artist, the author. */
  creator?: string | null;
  year?: number | null;
  summary?: string | null;
  genres?: string[];
  /** How long it runs, in minutes. */
  minutes?: number | null;
  /** The address of a picture of its cover. */
  cover?: string | null;
  /** You'd like to have it. */
  wanted?: boolean;
  note?: string | null;
  /** What other catalogs call it: { tmdb: "348", isbn: "9780441172719" }. */
  ids?: Record<string, string>;
};
export type CopyInput = {
  format: string;
  place_id?: number | null;
  barcode?: string | null;
  lent_to?: string | null;
  /** A household member it is lent to (household_members.id). Its name wins over lent_to. Left out: lent_to is matched to a member by name. */
  lent_member?: number | null;
  /** The day it was lent, as 2046-03-05. Left out with lent_to set: today. */
  lent_on?: string | null;
  note?: string | null;
  /** An address that opens it where it lives: Kindle, Apple Books, a server of your own. Left out: unchanged. */
  link?: string | null;
  /** How many discs or tapes it is (1 to 999), or null for not said. Left out: unchanged. */
  pieces?: number | null;
  /** What it cost, in cents, and the day it was bought. Typed by the person. Left out: unchanged. */
  cost_cents?: number | null;
  bought_on?: string | null;
  /** What it's worth now, in cents, and the day that was noted (left out with a value set: today). Left out: unchanged. */
  value_cents?: number | null;
  valued_on?: string | null;
};

/** The most a price may be, in cents ($10,000,000.00). */
export const MAX_CENTS = 1_000_000_000;

/** Dollars as typed ("12.99", "$1,200", "5") in cents, or null when it isn't an amount with at most two decimals. */
export function centsFromDollars(text: string | null | undefined): number | null {
  const t = (text ?? '').trim().replace(/^\$\s*/, '').replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [whole, part = ''] = t.split('.');
  const cents = Number(whole) * 100 + Number(part.padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents <= MAX_CENTS ? cents : null;
}

/** Cents as dollars with two decimals: 123456 is "$1,234.56". */
export function dollarsText(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}$${Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${String(abs % 100).padStart(2, '0')}`;
}

/** A title as it is put in order: without a leading "The", "A" or "An", so "The Thing" sits under T-h-i-n-g. Only for sorting. */
export function sortWords(title: string | null | undefined): string {
  const key = labelKey(title ?? '');
  return key.replace(/^(the|an|a)\s+(?=\S)/, '');
}

export const SORTS = ['title', 'creator', 'year', 'added', 'recent', 'value', 'rating'] as const;
export type SortHow = (typeof SORTS)[number];
type Sortable = Pick<MediaSummary, 'id' | 'title' | 'creator' | 'year' | 'last_on' | 'worth_cents'> & { added_at: string; stars?: number | null };

/** The titles in the order chosen. Ties fall back to title, then year, then id. Nothing is changed in the titles. */
export function sortTitles<T extends Sortable>(titles: T[], how: SortHow): T[] {
  const byTitle = (a: T, b: T) => inOrder(sortWords(a.title), sortWords(b.title)) || (a.year ?? 0) - (b.year ?? 0) || a.id - b.id;
  // Missing values always come last, whichever way the rest runs.
  const by = <V extends string | number>(value: (t: T) => V | null, down: boolean) => (a: T, b: T) => {
    const x = value(a);
    const y = value(b);
    if (x === null && y === null) return byTitle(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * (down ? -1 : 1) || byTitle(a, b);
  };
  const compare = {
    title: byTitle,
    creator: by((t) => (t.creator ? sortWords(t.creator) : null), false),
    year: by((t) => t.year, true),
    added: by((t) => t.added_at, true),
    recent: by((t) => t.last_on, true),
    value: by((t) => t.worth_cents, true),
    rating: by((t) => t.stars ?? null, true),
  }[how] ?? byTitle;
  return [...titles].sort(compare);
}

type Counted = Pick<MediaSummary, 'copy_count' | 'cost_cents' | 'worth_cents' | 'unvalued' | 'gain_cents'>;
export type Totals = { titles: number; copies: number; cost_cents: number; worth_cents: number; unvalued: number; difference_cents: number };

/**
 * What a set of titles cost and are worth, in cents. A copy is worth the value typed for it, or else what it
 * cost; `unvalued` counts the copies with neither. The difference is worth less cost, over the copies that
 * have a cost (a copy with a value but no cost says nothing about what was gained).
 */
export function collectionTotals(titles: Counted[]): Totals {
  const total: Totals = { titles: titles.length, copies: 0, cost_cents: 0, worth_cents: 0, unvalued: 0, difference_cents: 0 };
  for (const t of titles) {
    total.copies += t.copy_count;
    total.cost_cents += t.cost_cents ?? 0;
    total.worth_cents += t.worth_cents ?? 0;
    total.unvalued += t.unvalued;
    total.difference_cents += t.gain_cents ?? 0;
  }
  return total;
}

/** The titles of this type that have the typed name (compared the way names are everywhere: case and spacing don't matter). */
export function sameTitles<T extends { type: string; title: string }>(titles: T[], type: string, typed: string): T[] {
  const key = labelKey(typed);
  return key ? titles.filter((t) => t.type === type && labelKey(t.title) === key) : [];
}

/**
 * The word for the pieces a copy comes in, chosen by its format: discs for CD, DVD, Blu-ray, 4K, LaserDisc and a
 * game disc; tapes for tape, cassette, VHS, Betamax and 8-track; records for vinyl, LP and record; otherwise
 * "piece". `known` is false for that last one: the copy form only shows the number for those when asked.
 * (frontend/src/pages/Media.jsx has the same function, since pages cannot import from here: keep them alike.)
 */
export function piecesWord(format: string | null | undefined): { one: string; many: string; known: boolean } {
  const f = (format ?? '').toLowerCase();
  if (/\b(cds?|dvds?|blu.?ray|4k|uhd|laser.?disc|discs?|disks?)\b/.test(f)) return { one: 'disc', many: 'discs', known: true };
  if (/tape|cassette|\bvhs\b|beta.?max|8.?track/.test(f)) return { one: 'tape', many: 'tapes', known: true };
  if (/vinyl|\blps?\b|\brecords?\b/.test(f)) return { one: 'record', many: 'records', known: true };
  return { one: 'piece', many: 'pieces', known: false };
}

/** "12 discs", or null when there is nothing to say: no number, or just the one piece. */
export function piecesText(format: string | null | undefined, pieces: number | null | undefined): string | null {
  if (pieces == null || pieces < 2) return null;
  return `${pieces} ${piecesWord(format).many}`;
}

/**
 * A link as it's kept: a web address, or one of the few app addresses reading apps answer to. Anything else
 * (a script, a file) is refused.
 */
export function openLink(given: string | null | undefined): string | null {
  const text = given?.trim();
  if (!text) return null;
  if (text.length > 600 || !/^(https?|kindle|ibooks|applebooks|audible):/i.test(text) || /[\s<>"]/.test(text)) {
    throw new Problem(400, 'That link needs to start with https:// (or kindle:// or ibooks://).');
  }
  return text;
}
export type LogInput = { day: string; note?: string | null; session_id?: number | null };

export type Copy = {
  id: number;
  media_id: number;
  format: string;
  place_id: number | null;
  place: string | null;
  barcode: string | null;
  lent_to: string | null;
  /** The household member it is with, when it is with one (lent_to then holds their name). */
  lent_member: number | null;
  /** For a kid looking: it is with them. Always false for an adult. */
  with_you: boolean;
  lent_on: string | null;
  /** The day it is due back, when it is out and has one. */
  due_on: string | null;
  note: string | null;
  /** Where the copy was brought in from ("jellyfin"), or null for one typed in. */
  source: string | null;
  /** An address that opens it where it lives. */
  link: string | null;
  /** How many discs or tapes it is, or null when not said (and for every copy brought in). */
  pieces: number | null;
  /** What it cost and when it was bought; what it's worth now and the day that was noted. All typed by the person, in cents. */
  cost_cents: number | null;
  bought_on: string | null;
  value_cents: number | null;
  valued_on: string | null;
};
/** One copy as it sits on a shelf: where, in what order, and who has it. */
export type ShelfItem = {
  copy_id: number; media_id: number; title: string; type: MediaType; creator: string | null; year: number | null; format: string;
  /** Who has it, when it is lent out. */
  lent_to: string | null; grown_ups: boolean; shelf_order: number | null;
  place_id: number | null; place: string | null;
  /** For a spot on a room that has a map: the room and the spot, so the map can light it. */
  map: { room: number; spot: number } | null;
};
/** Every copy kept somewhere, and the copies with no place. `items` is A to Z; `spots` and `none` give the copy ids of each section, in shelf order. */
export type Shelves = { items: ShelfItem[]; spots: { place_id: number; path: string; map: { room: number; spot: number } | null; copies: number[] }[]; none: number[] };
export type LogEntry = { id: number; media_id: number; day: string; note: string | null; session_id: number | null; project_id: number | null; project: string | null };
export type MediaSummary = {
  id: number;
  /** For grown-ups only (see MediaInput). A kid never gets a title where this is true. */
  grown_ups: boolean;
  type: MediaType;
  title: string;
  creator: string | null;
  year: number | null;
  genres: string[];
  minutes: number | null;
  cover: string | null;
  wanted: boolean;
  /** The person's own rating, in half stars from 0.5 to 5, or null when not rated. */
  stars: number | null;
  /** Not owned: only on a list, or wanted, with no copy yet. Such a title is left out of `list`. */
  unowned: boolean;
  /** The formats you have it on, each once: ["VHS", "Blu-ray"]. */
  formats: string[];
  /** How many discs or tapes, for each format in `formats` that has a copy saying so (the most, if two do): { "Book on CD": 12 }. */
  pieces: Record<string, number>;
  /** Who has a copy on loan, if anyone. */
  lent_to: string[];
  /** How many times it's been watched, read, heard or played, and the last day. */
  times: number;
  last_on: string | null;
  /** The day it was added to the collection, as a timestamp. */
  added_at: string;
  /** How many copies, what they cost in all (null if no copy says), and what they are worth (each copy's value, else its cost). */
  copy_count: number;
  cost_cents: number | null;
  worth_cents: number | null;
  /** How many copies have neither a cost nor a value. */
  unvalued: number;
  /** Worth less cost, over the copies that have a cost (null if none does). */
  gain_cents: number | null;
  tag_list: TagRef[];
};
export type Media = MediaSummary & {
  summary: string | null;
  note: string | null;
  ids: Record<string, string>;
  copies: Copy[];
  log: LogEntry[];
  created_at: string;
  updated_at: string;
};

type MediaRow = Omit<Media, 'grown_ups' | 'stars' | 'genres' | 'wanted' | 'unowned' | 'formats' | 'pieces' | 'lent_to' | 'times' | 'last_on' | 'ids' | 'copies' | 'log' | 'added_at' | 'copy_count' | 'cost_cents' | 'worth_cents' | 'unvalued' | 'gain_cents' | 'tag_list'> & { genres: string | null; wanted: number; listed_only: number; grown_ups: number; stars: number | null; ids: string | null };

const list = (text: string | null) => (text ?? '').split(',').filter(Boolean);

function parsedIds(text: string | null): Record<string, string> {
  try {
    const ids: unknown = text ? JSON.parse(text) : {};
    return ids && typeof ids === 'object' && !Array.isArray(ids) ? (ids as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** A person a copy can be checked out to: a child in the household, an adult who signs in, or (id null) typed. */
export type Borrower = { id: number | null; name: string; kind: 'member' | 'adult' };
/** One copy that is out, with who has it and since when. */
export type CheckedOut = { copy_id: number; media_id: number; title: string; type: string; year: number | null; format: string; since: string | null; due_on: string | null; grown_ups: boolean };
/** What one person has checked out. `member_id` is set for someone in the household. */
export type CheckedOutGroup = { person: string; member_id: number | null; /** For a kid looking: these are theirs. */ yours: boolean; items: CheckedOut[] };

/** `id` is the title, `copy_id` the copy the barcode is on, and `lent_to` who has that copy (null: it is on the shelf). */
export type BarcodeMatch = { id: number; title: string; type: string; year: number | null; format: string; copy_id: number; lent_to: string | null; /** For a kid looking: it is with them. */ with_you: boolean };

/** One finished time with someone. `from_day` is null when the day it went out was never kept. */
export type Turn = { id: number; media_id: number; copy_id: number | null; title: string; type: string; format: string; person: string; member_id: number | null; from_day: string | null; to_day: string | null };

/**
 * What one scan did: checked out ('out'), put back ('back'), nothing here has that barcode ('unknown'), or several
 * copies have it and they are not alike, so the person picks one ('choose').
 */
export type Scanned =
  | { result: 'out' | 'back'; turn_id: number; copy_id: number; media_id: number; title: string; type: string; format: string; person: string; due_on: string | null }
  | { result: 'unknown'; code: string }
  | { result: 'choose'; code: string; matches: BarcodeMatch[] };

/** How many days a checked out copy is due in, until someone changes it. */
export const LOAN_DAYS = 14;
const LOAN_KEY = 'media_loan_days';

/**
 * A barcode as two are compared: without spaces or dashes, and with the American 12-digit form (UPC) made the
 * same as its 13-digit form (EAN), which is the same code with a 0 in front. Scanners report either.
 */
export function barcodeKey(code: string): string {
  const plain = code.replace(/[\s-]/g, '').toUpperCase();
  return /^\d{12}$/.test(plain) ? `0${plain}` : plain;
}

/** What a kid is told when a title is for grown-ups and they, or someone who would hand it to a kid, ask for a copy. */
export const GROWN_UPS_ONLY = 'That one is for grown-ups.';

/**
 * A kid looking at the household's collection (`owner` is then the adult whose collection it is). They see what is not
 * for grown-ups only, with no prices, purchase days or worth, and can check a copy out to themselves (`member`, the
 * child their sign-in is for) and back in. Nothing else: every other call is refused.
 */
export type KidView = { kid: { member: number | null } };

/** What a kid may call. */
const KID_MAY = ['list', 'get', 'findBarcode', 'checkedOut', 'checkOut', 'checkIn', 'scan', 'undoTurn', 'history', 'cover', 'wantedCount'];

export function media(db: Db, owner: number, clock: Clock = () => new Date(), view?: KidView) {
  const whole = mediaOf(db, owner, clock, view);
  if (!view?.kid) return whole;
  // A kid reaches only what is listed in KID_MAY; every other call is refused.
  const limited = Object.fromEntries(Object.entries(whole).map(([name, call]) => [name, KID_MAY.includes(name) ? call : async () => { throw new Problem(403, 'This part is for adults.'); }]));
  return limited as typeof whole;
}

function mediaOf(db: Db, owner: number, clock: Clock, view?: KidView) {
  const now = () => stamp(clock());
  const kid = view?.kid ?? null;
  /**
   * Part of a WHERE clause that leaves out, for a kid, what is for grown-ups and what is only on a list or wanted (the
   * adult's own Wanted list is not the kid's to read); the column is named with or without its table.
   */
  const open = (column = 'grown_ups') => {
    const t = column.includes('.') ? `${column.split('.')[0]}.` : '';
    return kid ? ` AND ${column} = 0 AND ${t}listed_only = 0 AND ${t}wanted = 0` : '';
  };

  async function owned(q: Queries, id: number): Promise<MediaRow> {
    const row = await q.get<MediaRow>(
      `SELECT id, type, title, creator, year, summary, genres, minutes, cover, wanted, listed_only, grown_ups, stars, ids, note, created_at, updated_at FROM media WHERE id = ? AND owner_id = ?${open()}`, [id, owner]);
    if (!row) throw new Problem(404, "That title isn't here anymore. It may have been deleted.");
    return row;
  }

  async function copiesOf(q: Queries, where: string, args: Value[]): Promise<Copy[]> {
    const paths = placePaths(await q.all('SELECT id, parent_id, name, note FROM places WHERE owner_id = ?', [owner]));
    const rows = await q.all<Omit<Copy, 'place' | 'with_you'>>(
      `SELECT c.id, c.media_id, c.format, c.place_id, c.barcode, COALESCE(hm.name, c.lent_to) AS lent_to, c.lent_member, c.lent_on, c.due_on, c.note, c.source, c.link, c.pieces,
         c.cost_cents, c.bought_on, c.value_cents, c.valued_on
       FROM media_copies c JOIN media m ON m.id = c.media_id LEFT JOIN household_members hm ON hm.id = c.lent_member
       WHERE m.owner_id = ?${open('m.grown_ups')} ${where} ORDER BY c.id`, [owner, ...args]);
    // A kid sees no prices, purchase days or worth.
    return rows.map((row) => ({ ...row, with_you: kid !== null && row.lent_member !== null && row.lent_member === kid.member, ...(kid ? { cost_cents: null, bought_on: null, value_cents: null, valued_on: null } : {}), place: row.place_id !== null ? (paths.get(row.place_id) ?? null) : null }));
  }

  const logOf = (q: Queries, where: string, args: Value[]) => q.all<LogEntry>(
    `SELECT l.id, l.media_id, l.day, l.note, l.session_id, p.id AS project_id, p.name AS project
     FROM media_log l JOIN media m ON m.id = l.media_id
     LEFT JOIN project_sessions s ON s.id = l.session_id LEFT JOIN projects p ON p.id = s.project_id
     WHERE m.owner_id = ?${open('m.grown_ups')} ${where} ORDER BY l.day DESC, l.id DESC`, [owner, ...args]);

  function summary(row: MediaRow, copies: Copy[], log: LogEntry[]): MediaSummary {
    const formats: string[] = [];
    for (const copy of copies) if (!formats.some((f) => labelKey(f) === labelKey(copy.format))) formats.push(copy.format);
    const pieces: Record<string, number> = {};
    for (const copy of copies) {
      const shown = formats.find((f) => labelKey(f) === labelKey(copy.format))!;
      if (copy.pieces !== null && copy.pieces > (pieces[shown] ?? 0)) pieces[shown] = copy.pieces;
    }
    return {
      id: row.id, grown_ups: row.grown_ups === 1, type: row.type, title: row.title, creator: row.creator, year: row.year, genres: list(row.genres), minutes: row.minutes,
      cover: row.cover, wanted: Boolean(row.wanted), stars: row.stars === null ? null : row.stars / 2, unowned: row.listed_only === 1, formats, pieces,
      lent_to: copies.filter((copy) => copy.lent_to).map((copy) => copy.lent_to!),
      times: log.length, last_on: log[0]?.day ?? null,
      added_at: row.created_at, copy_count: copies.length,
      cost_cents: copies.some((c) => c.cost_cents !== null) ? copies.reduce((sum, c) => sum + (c.cost_cents ?? 0), 0) : null,
      worth_cents: copies.some((c) => (c.value_cents ?? c.cost_cents) !== null) ? copies.reduce((sum, c) => sum + (c.value_cents ?? c.cost_cents ?? 0), 0) : null,
      unvalued: kid ? 0 : copies.filter((c) => c.value_cents === null && c.cost_cents === null).length,
      gain_cents: copies.some((c) => c.cost_cents !== null) ? copies.reduce((sum, c) => sum + (c.cost_cents !== null ? (c.value_cents ?? c.cost_cents) - c.cost_cents : 0), 0) : null,
      tag_list: [],
    };
  }

  async function one(q: Queries, id: number): Promise<Media> {
    const row = await owned(q, id);
    const copies = await copiesOf(q, 'AND c.media_id = ?', [id]);
    const log = await logOf(q, 'AND l.media_id = ?', [id]);
    const tag_list = (await attachTags(q, owner, 'title', [{ id }]))[0]!.tag_list;
    return { ...summary(row, copies, log), tag_list, summary: row.summary, note: row.note, ids: parsedIds(row.ids), copies, log, created_at: row.created_at, updated_at: row.updated_at };
  }

  /** A title's own columns, checked, in the order the SQL below names them. */
  function titleValues(input: MediaInput): Value[] {
    if (!MEDIA_TYPES.includes(input.type as MediaType)) throw new Problem(400, 'Pick one: a film, a show, music, a book, a game, or something else.');
    const title = clean(input.title, 300);
    if (!title) throw new Problem(400, 'Give it a title');
    if (input.year != null && !(Number.isInteger(input.year) && input.year >= 0 && input.year <= 9999)) throw new Problem(400, 'The year is a whole number');
    if (input.minutes != null && !(Number.isInteger(input.minutes) && input.minutes >= 0 && input.minutes <= 100_000)) throw new Problem(400, 'How long it runs is in minutes');
    const genres: string[] = [];
    for (const genre of input.genres ?? []) {
      const one = clean(genre.replaceAll(',', ' '), 40);
      if (one && !genres.some((g) => labelKey(g) === labelKey(one))) genres.push(one);
    }
    const ids: Record<string, string> = {};
    for (const [name, value] of Object.entries(input.ids ?? {})) {
      const id = clean(String(value ?? ''), 200);
      if (/^[a-z][a-z0-9_]{0,30}$/.test(name) && id) ids[name] = id;
    }
    return [
      input.type, title, clean(input.creator, 300), input.year ?? null, clean(input.summary, 5000), genres.slice(0, 20).join(',') || null,
      input.minutes ?? null, clean(input.cover, 1000), input.wanted ? 1 : 0, Object.keys(ids).length ? JSON.stringify(ids) : null, clean(input.note, 5000),
    ];
  }

  /** The people in the household with no sign-in who can be lent to (children, not people cared for), by name. */
  const MEMBERS = 'SELECT id, name FROM household_members WHERE (owner_id = ? OR shared = 1) AND id NOT IN (SELECT member_id FROM care_people) ORDER BY name COLLATE NOCASE, id';

  /**
   * Who a copy goes to: the household member picked (their name is kept), else the typed name, which is matched to a
   * member of the same name when exactly one has it. Nothing given: nobody (the copy is at home).
   */
  async function borrower(q: Queries, input: { lent_to?: string | null; lent_member?: number | null }): Promise<{ name: string; member: number | null } | null> {
    const members = await q.all<{ id: number; name: string }>(MEMBERS, [owner]);
    if (input.lent_member != null) {
      const picked = members.find((m) => m.id === input.lent_member);
      if (!picked) throw new Problem(404, "That person isn't in your household");
      return { name: clean(picked.name, 100)!, member: picked.id };
    }
    const typed = clean(input.lent_to, 100);
    if (!typed) return null;
    const same = members.filter((m) => labelKey(m.name) === labelKey(typed));
    return same.length === 1 ? { name: clean(same[0]!.name, 100)!, member: same[0]!.id } : { name: typed, member: null };
  }

  /**
   * Whether a borrower is a kid: a child in the household (`household_members`, which is who a kid sign-in is for), or a
   * typed name that is a kid's sign-in. Adults who sign in, and anyone else typed, are not.
   */
  async function isKid(q: Queries, who: { name: string; member: number | null }): Promise<boolean> {
    if (who.member !== null) return true;
    const kids = await q.all<{ name: string }>(`SELECT ${shown('u')} AS name FROM users u WHERE u.kind = 'kid'`);
    return kids.some((k) => labelKey(k.name) === labelKey(who.name));
  }

  /** A title can't be made grown-ups only while a kid has a copy: they could not check it in. */
  async function refuseWhileKidHas(q: Queries, mediaIds: number[]): Promise<void> {
    for (const id of mediaIds) {
      const out = await q.all<{ name: string; member: number | null }>(
        `SELECT COALESCE(hm.name, c.lent_to) AS name, c.lent_member AS member FROM media_copies c LEFT JOIN household_members hm ON hm.id = c.lent_member
         WHERE c.media_id = ? AND COALESCE(hm.name, c.lent_to) IS NOT NULL`, [id]);
      for (const who of out) {
        if (await isKid(q, who)) throw new Problem(409, `${who.name} has a copy of this. Check it in first, then make it grown-ups only.`);
      }
    }
  }

  /** A copy of a title for grown-ups only is never handed to a kid, by whatever road it comes. */
  async function refuseKid(q: Queries, mediaId: number, who: { name: string; member: number | null } | null): Promise<void> {
    if (!who) return;
    const row = await q.get<{ grown_ups: number }>('SELECT grown_ups FROM media WHERE id = ?', [mediaId]);
    if (row?.grown_ups === 1 && await isKid(q, who)) throw new Problem(409, GROWN_UPS_ONLY); // 409 so a key's caller (Home Assistant) gets the sentence, not "read only"
  }

  /** A copy's own columns, checked, in the order the SQL below names them, and the household member it is lent to. */
  async function copyValues(q: Queries, input: CopyInput, mediaId: number): Promise<{ values: Value[]; member: number | null }> {
    const format = clean(input.format, 40);
    if (!format) throw new Problem(400, 'Say what it is on: VHS, Blu-ray, vinyl, paperback…');
    if (input.place_id != null && !(await q.get('SELECT id FROM places WHERE id = ? AND owner_id = ?', [input.place_id, owner]))) {
      throw new Problem(404, "That place isn't there to put it in");
    }
    const who = await borrower(q, input);
    await refuseKid(q, mediaId, who);
    const lentOn = who ? (dayOrNull(input.lent_on) ?? todayOf(clock)) : null;
    return { values: [format, input.place_id ?? null, clean(input.barcode, 40), who?.name ?? null, lentOn, clean(input.note, 1000)], member: who?.member ?? null };
  }

  // ---------- going out and coming back ----------

  /** The household's number of days until a checked out copy is due. */
  async function loanDaysOf(q: Queries): Promise<number> {
    const n = Number((await q.get<{ value: string | null }>('SELECT value FROM settings WHERE key = ?', [LOAN_KEY]))?.value);
    return Number.isInteger(n) && n >= 1 && n <= 365 ? n : LOAN_DAYS;
  }

  type Out = { copy_id: number; media_id: number; format: string; person: string | null; member: number | null; lent_on: string | null; due_on: string | null };

  /** A copy as it stands: who has it (nobody: `person` is null), since when and until when. */
  async function standing(q: Queries, copyId: number): Promise<Out> {
    return (await q.get<Out>(
      `SELECT c.id AS copy_id, c.media_id, c.format, COALESCE(hm.name, c.lent_to) AS person, c.lent_member AS member, c.lent_on, c.due_on
       FROM media_copies c LEFT JOIN household_members hm ON hm.id = c.lent_member WHERE c.id = ?`, [copyId]))!;
  }

  /** Start a turn for a copy that has just gone out, with its due day; the turn's id. */
  async function startTurn(q: Queries, copyId: number): Promise<number> {
    const copy = await standing(q, copyId);
    const due = addDays(copy.lent_on ?? todayOf(clock), await loanDaysOf(q));
    await q.run('UPDATE media_copies SET due_on = ? WHERE id = ?', [due, copyId]);
    return (await q.run('INSERT INTO media_turns (media_id, copy_id, format, person, member_id, from_day, due_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [copy.media_id, copyId, copy.format, copy.person, copy.member, copy.lent_on, due, now()])).lastId;
  }

  /**
   * Close the turn of a copy that is coming back (`was`: how it stood while out). A copy that went out before turns
   * were kept has none open, so its row is written now.
   */
  async function endTurn(q: Queries, was: Out): Promise<number> {
    const open = await q.get<{ id: number }>('SELECT id FROM media_turns WHERE copy_id = ? AND to_day IS NULL ORDER BY id DESC LIMIT 1', [was.copy_id]);
    if (open) {
      await q.run('UPDATE media_turns SET to_day = ?, person = ?, member_id = ?, from_day = ?, due_on = ? WHERE id = ?', [todayOf(clock), was.person, was.member, was.lent_on, was.due_on, open.id]);
      return open.id;
    }
    return (await q.run('INSERT INTO media_turns (media_id, copy_id, format, person, member_id, from_day, to_day, due_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [was.media_id, was.copy_id, was.format, was.person, was.member, was.lent_on, todayOf(clock), was.due_on, now()])).lastId;
  }

  /** Hand a copy that is on the shelf to someone; the new turn's id. */
  async function handOver(q: Queries, copyId: number, who: { name: string; member: number | null }, day: string): Promise<number> {
    await q.run('UPDATE media_copies SET lent_to = ?, lent_on = ?, lent_member = ? WHERE id = ?', [who.name, day, who.member, copyId]);
    return startTurn(q, copyId);
  }

  /** Put a copy back on the shelf; the id of the turn that closed. */
  async function putBack(q: Queries, was: Out): Promise<number> {
    const turn = await endTurn(q, was);
    await q.run('UPDATE media_copies SET lent_to = NULL, lent_on = NULL, lent_member = NULL, due_on = NULL WHERE id = ?', [was.copy_id]);
    return turn;
  }

  const samePerson = (a: Out, b: Out) => (a.member !== null && a.member === b.member) || labelKey(a.person ?? '') === labelKey(b.person ?? '');

  /** The copy's own form changed it: `was` is how it stood before. Turns and the due day follow who has it now. */
  async function followForm(q: Queries, was: Out): Promise<void> {
    const is = await standing(q, was.copy_id);
    if (was.person && is.person && samePerson(was, is)) {
      // The same turn goes on, with the day, the name and the format as they are now.
      await q.run('UPDATE media_turns SET person = ?, member_id = ?, from_day = ?, format = ? WHERE copy_id = ? AND to_day IS NULL', [is.person, is.member, is.lent_on, is.format, is.copy_id]);
      return;
    }
    if (was.person) await endTurn(q, was);
    if (is.person) await startTurn(q, is.copy_id);
    else await q.run('UPDATE media_copies SET due_on = NULL WHERE id = ?', [is.copy_id]);
  }

  /** Who a copy goes to now, checked: a kid takes it for themselves; an adult says who. */
  async function taker(q: Queries, mediaId: number, input: { to?: string | null; member_id?: number | null }): Promise<{ name: string; member: number | null }> {
    if (kid && kid.member === null) throw new Problem(403, "This sign-in isn't tied to a child, so it can't check anything out.");
    const who = kid ? await borrower(q, { lent_member: kid.member }) : await borrower(q, { lent_to: input.to, lent_member: input.member_id });
    if (!who) throw new Problem(400, 'Say who has it.');
    await refuseKid(q, mediaId, who);
    return who;
  }

  /** How many pieces, checked: a whole number from 1 to 999, or nothing. */
  function checkedPieces(pieces: number | null): number | null {
    if (pieces == null) return null;
    if (!Number.isInteger(pieces) || pieces < 1 || pieces > 999) throw new Problem(400, 'How many discs or tapes is a whole number from 1 to 999');
    return pieces;
  }

  /** What a copy cost and is worth, checked. Only the parts sent are returned: left out means unchanged. */
  function checkedMoney(input: CopyInput): Record<string, number | string | null> {
    const out: Record<string, number | string | null> = {};
    for (const name of ['cost_cents', 'value_cents'] as const) {
      const cents = input[name];
      if (cents === undefined) continue;
      if (cents !== null && !(Number.isInteger(cents) && cents >= 0 && cents <= MAX_CENTS)) throw new Problem(400, 'A price is dollars and cents, like 12.99');
      out[name] = cents;
    }
    if (input.bought_on !== undefined) out.bought_on = dayOrNull(input.bought_on);
    if (input.valued_on !== undefined) out.valued_on = dayOrNull(input.valued_on);
    // A worth with no day says today; no worth has no day.
    if (out.value_cents === null) out.valued_on = null;
    else if (out.value_cents !== undefined && !out.valued_on) out.valued_on = todayOf(clock);
    return out;
  }

  async function saveMoney(q: Queries, copyId: number, input: CopyInput): Promise<void> {
    const money = checkedMoney(input);
    const names = Object.keys(money);
    if (names.length) await q.run(`UPDATE media_copies SET ${names.map((n) => `${n} = ?`).join(', ')} WHERE id = ?`, [...Object.values(money), copyId]);
  }

  /** The shelves view: see `shelves`. */
  async function shelvesOf(q: Queries, words: string | null): Promise<Shelves> {
    const places = await q.all<{ id: number; parent_id: number | null; name: string; note: string | null; mapped: number; on_map: number }>('SELECT id, parent_id, name, note, (map_cols IS NOT NULL) AS mapped, (map_x IS NOT NULL) AS on_map FROM places WHERE owner_id = ?', [owner]);
    const paths = placePaths(places);
    const parentOf = new Map(places.map((p) => [p.id, p.parent_id]));
    const mapped = new Set(places.filter((p) => p.mapped === 1).map((p) => p.id));
    // Only a spot that sits on its room's map can be shown there.
    const onIt = new Set(places.filter((p) => p.on_map === 1).map((p) => p.id));
    const onMap = (id: number): { room: number; spot: number } | null => {
      for (let at: number | null = id, below: number | null = null, steps = 0; at !== null && at !== undefined && steps < 20; below = at, at = parentOf.get(at) ?? null, steps += 1) {
        if (below !== null && mapped.has(at) && onIt.has(below)) return { room: at, spot: below };
      }
      return null;
    };
    const rows = await q.all<{ copy_id: number; media_id: number; format: string; place_id: number | null; shelf_order: number | null; lent_to: string | null; title: string; type: MediaType; creator: string | null; year: number | null; grown_ups: number; source: string | null }>(
      `SELECT c.id AS copy_id, c.media_id, c.format, c.place_id, c.shelf_order, COALESCE(hm.name, c.lent_to) AS lent_to, c.source, m.title, m.type, m.creator, m.year, m.grown_ups
       FROM media_copies c JOIN media m ON m.id = c.media_id LEFT JOIN household_members hm ON hm.id = c.lent_member
       WHERE m.owner_id = ? AND m.listed_only = 0${open('m.grown_ups')}`, [owner]);
    const asked = words ? labelKey(words) : '';
    const items: ShelfItem[] = [];
    for (const r of rows) {
      const place = r.place_id !== null ? (paths.get(r.place_id) ?? null) : null;
      // A copy from a server, or a digital one, with no place, is not on any shelf.
      if (place === null && (r.source !== null || ['digital', 'ebook', 'audiobook'].includes(labelKey(r.format)))) continue;
      if (asked && ![r.title, r.creator ?? '', r.format, place ?? ''].some((v) => labelKey(v).includes(asked))) continue;
      items.push({ copy_id: r.copy_id, media_id: r.media_id, title: r.title, type: r.type, creator: r.creator, year: r.year, format: r.format, lent_to: r.lent_to,
        grown_ups: r.grown_ups === 1, shelf_order: r.shelf_order, place_id: r.place_id, place, map: r.place_id !== null ? onMap(r.place_id) : null });
    }
    const byTitle = (a: ShelfItem, b: ShelfItem) => sortWords(a.title).localeCompare(sortWords(b.title)) || (a.year ?? 0) - (b.year ?? 0) || a.copy_id - b.copy_id;
    const onShelf = (a: ShelfItem, b: ShelfItem) => (a.shelf_order ?? Infinity) - (b.shelf_order ?? Infinity) || byTitle(a, b);
    items.sort(byTitle);
    const groups = new Map<number, ShelfItem[]>();
    for (const item of items) if (item.place_id !== null) groups.set(item.place_id, [...(groups.get(item.place_id) ?? []), item]);
    const spots = [...groups.entries()].map(([place_id, list]) => ({ place_id, path: paths.get(place_id) ?? '', map: onMap(place_id), copies: list.sort(onShelf).map((i) => i.copy_id) }))
      .sort((a, b) => a.path.localeCompare(b.path));
    return { items, spots, none: items.filter((i) => i.place_id === null).map((i) => i.copy_id) };
  }

  async function ownedCopy(q: Queries, id: number): Promise<{ id: number; media_id: number }> {
    const row = await q.get<{ id: number; media_id: number }>(
      `SELECT c.id, c.media_id FROM media_copies c JOIN media m ON m.id = c.media_id WHERE c.id = ? AND m.owner_id = ?${open('m.grown_ups')}`, [id, owner]);
    if (!row) throw new Problem(404, "That copy isn't here anymore. It may have been deleted.");
    return row;
  }

  /** The copies with this barcode, and who has each. */
  async function matching(q: Queries, code: string): Promise<(BarcodeMatch & { member: number | null })[]> {
    const wanted = barcodeKey(code);
    if (!wanted) throw new Problem(400, 'Scan or type a barcode');
    const rows = await q.all<Omit<BarcodeMatch, 'with_you'> & { barcode: string; member: number | null }>(
      `SELECT m.id, m.title, m.type, m.year, c.format, c.barcode, c.id AS copy_id, COALESCE(hm.name, c.lent_to) AS lent_to, c.lent_member AS member
       FROM media_copies c JOIN media m ON m.id = c.media_id LEFT JOIN household_members hm ON hm.id = c.lent_member
       WHERE m.owner_id = ? AND c.barcode IS NOT NULL${open('m.grown_ups')} ORDER BY m.title COLLATE NOCASE, c.id`, [owner]);
    return rows.filter((row) => barcodeKey(row.barcode) === wanted).map(({ id, title, type, year, format, copy_id, lent_to, member }) => ({ id, title, type, year, format, copy_id, lent_to, member, with_you: kid !== null && member !== null && member === kid.member }));
  }

  /** A new title (and its first copy) written inside a transaction; the id of the title. */
  async function createIn(tx: Queries, input: MediaInput, copy?: CopyInput | null, merging = false): Promise<number> {
    const values = titleValues(input);
    // The same title already kept on a list (not owned) is the one that gets the copy, not a second one.
    const key = labelKey(values[1] as string);
    const same = (await tx.all<{ id: number; title: string; wanted: number }>('SELECT id, title, wanted FROM media WHERE owner_id = ? AND type = ? AND listed_only = 1', [owner, input.type])).find((r) => labelKey(r.title) === key);
    let id: number;
    if (same) {
      id = same.id;
      values[8] = input.wanted ? 1 : same.wanted;
      // From a shelf photo (only a title, a type and maybe a maker): what the list entry already has stays unless something new was given.
      const sql = merging
        ? `UPDATE media SET type = ?, title = ?, creator = COALESCE(?, creator), year = COALESCE(?, year), summary = COALESCE(?, summary), genres = COALESCE(?, genres), minutes = COALESCE(?, minutes), cover = COALESCE(?, cover), wanted = ?, ids = COALESCE(?, ids), note = COALESCE(?, note), updated_at = ? WHERE id = ?`
        : `UPDATE media SET type = ?, title = ?, creator = ?, year = ?, summary = ?, genres = ?, minutes = ?, cover = ?, wanted = ?, ids = ?, note = ?, updated_at = ? WHERE id = ?`;
      await tx.run(sql, [...values, now(), id]);
    } else {
      id = (await tx.run(
        `INSERT INTO media (owner_id, type, title, creator, year, summary, genres, minutes, cover, wanted, ids, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [owner, ...values, now(), now()])).lastId;
      if (input.wanted && !copy) await tx.run('UPDATE media SET listed_only = 1 WHERE id = ?', [id]);
    }
    if (input.grown_ups !== undefined) await tx.run('UPDATE media SET grown_ups = ? WHERE id = ?', [input.grown_ups ? 1 : 0, id]);
    if (copy) await addCopyIn(tx, id, copy);
    return id;
  }

  async function addCopyIn(q: Queries, mediaId: number, input: CopyInput): Promise<void> {
    const pieces = checkedPieces(input.pieces ?? null);
    checkedMoney(input); // refused before anything is written
    const own = await copyValues(q, input, mediaId);
    const made = await q.run('INSERT INTO media_copies (media_id, format, place_id, barcode, lent_to, lent_on, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [mediaId, ...own.values, now()]);
    if (own.member !== null) await q.run('UPDATE media_copies SET lent_member = ? WHERE id = ?', [own.member, made.lastId]);
    if (pieces !== null) await q.run('UPDATE media_copies SET pieces = ? WHERE id = ?', [pieces, made.lastId]);
    if (input.link !== undefined) await q.run('UPDATE media_copies SET link = ? WHERE id = ?', [openLink(input.link), made.lastId]);
    await saveMoney(q, made.lastId, input);
    // Added already lent out: that starts a turn, as checking it out does.
    if ((await standing(q, made.lastId)).person) await startTurn(q, made.lastId);
    await noteHistory(q, owner, { copy_id: made.lastId }, { what: 'added', to_place: await placePath(q, owner, input.place_id), day: todayOf(clock), at: now() });
    // Having a copy answers the wanting.
    await q.run('UPDATE media SET wanted = 0, listed_only = 0, updated_at = ? WHERE id = ?', [now(), mediaId]);
  }

  return {
    /** The titles you have a copy of with this barcode, and which copy it is. */
    async findBarcode(code: string): Promise<BarcodeMatch[]> {
      return (await matching(db, code)).map(({ member: _member, ...match }) => match);
    },

    /**
     * The collection, by title. Narrowed by type, by words (in the title, who made it, or the genres), by
     * format, by place (and the places inside it), to what's wanted, or to what's out on loan.
     */
    async list(find: { type?: string | null; q?: string | null; format?: string | null; place_id?: number | null; wanted?: boolean; lent?: boolean; tag?: number | null } = {}): Promise<MediaSummary[]> {
      let where = '';
      const args: Value[] = [];
      if (find.type) {
        where += ' AND type = ?';
        args.push(find.type);
      }
      const asked = find.q?.trim() ? readSearch(find.q) : null;
      if (asked?.plain) {
        // The whole text as one piece, with accents and capitals not mattering.
        const w = anyColumn(['title', 'creator', 'genres'], find.q!.trim());
        where += ` AND ${w.sql}`;
        args.push(...w.args);
      } else if (asked) {
        // AND, OR, NOT, + and -, and "quotes" (searchQuery.ts).
        const w = searchWhere(asked, ['title', 'creator', 'genres']);
        where += ` AND ${w.sql}`;
        args.push(...w.args);
      }
      // A title that is only on a list, or wanted, is not owned: it stays out unless wanted is what was asked for.
      if (find.wanted && !kid) where += ' AND wanted = 1';
      else where += ' AND listed_only = 0';
      where += open();
      const rows = await db.all<MediaRow>(
        `SELECT id, type, title, creator, year, summary, genres, minutes, cover, wanted, listed_only, grown_ups, stars, ids, note, created_at, updated_at FROM media
         WHERE owner_id = ? ${where} ORDER BY title COLLATE NOCASE, year, id`, [owner, ...args]);
      const copies = await copiesOf(db, '', []);
      const log = await logOf(db, '', []);
      let inside: Set<number> | null = null;
      if (find.place_id != null) {
        const places = await db.all<{ id: number; parent_id: number | null }>('SELECT id, parent_id FROM places WHERE owner_id = ?', [owner]);
        inside = new Set([find.place_id]);
        for (let grew = true; grew;) {
          grew = false;
          for (const place of places) {
            if (place.parent_id !== null && inside.has(place.parent_id) && !inside.has(place.id)) {
              inside.add(place.id);
              grew = true;
            }
          }
        }
      }
      const out: MediaSummary[] = [];
      for (const row of rows) {
        const mine = copies.filter((copy) => copy.media_id === row.id);
        if (find.format && !mine.some((copy) => labelKey(copy.format) === labelKey(find.format!))) continue;
        if (inside && !mine.some((copy) => copy.place_id !== null && inside!.has(copy.place_id))) continue;
        if (find.lent && !mine.some((copy) => copy.lent_to)) continue;
        out.push(summary(row, mine, log.filter((entry) => entry.media_id === row.id)));
      }
      return attachTags(db, owner, 'title', await onlyTagged(db, owner, 'title', out, find.tag));
    },

    get: (id: number) => one(db, id),

    /** How many titles are marked wanted (the Wanted list). */
    async wantedCount(): Promise<number> {
      return (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM media WHERE owner_id = ? AND wanted = 1${open()}`, [owner]))!.n;
    },

    /** A new title, with its first copy if one is given. */
    async create(input: MediaInput, copy?: CopyInput | null): Promise<Media> {
      titleValues(input);
      return atomic(db, async (tx) => one(tx, await createIn(tx, input, copy)));
    },

    async update(id: number, input: MediaInput): Promise<Media> {
      const values = titleValues(input);
      return atomic(db, async (tx) => {
        const before = await owned(tx, id);
        if (input.ids === undefined) values[9] = before.ids; // not sent: what other catalogs call it stays
        if (input.wanted === undefined) values[8] = before.wanted; // not said: wanted stays as the Wanted list has it
        await tx.run(
          `UPDATE media SET type = ?, title = ?, creator = ?, year = ?, summary = ?, genres = ?, minutes = ?, cover = ?, wanted = ?, ids = ?, note = ?,
           updated_at = ? WHERE id = ?`, [...values, now(), id]);
        // Wanted with no copy is not owned.
        if (values[8] === 1 && !(await tx.get('SELECT id FROM media_copies WHERE media_id = ?', [id]))) await tx.run('UPDATE media SET listed_only = 1 WHERE id = ?', [id]);
        if (input.grown_ups) await refuseWhileKidHas(tx, [id]);
        if (input.grown_ups !== undefined) await tx.run('UPDATE media SET grown_ups = ? WHERE id = ?', [input.grown_ups ? 1 : 0, id]);
        return one(tx, id);
      });
    },

    /** Mark several titles for grown-ups only, or take the mark off them. Each has to be the person's own. */
    async setGrownUps(ids: number[], on: boolean): Promise<{ changed: number }> {
      const wanted = [...new Set(ids)];
      if (wanted.length === 0) throw new Problem(400, 'Choose at least one title.');
      return atomic(db, async (tx) => {
        for (const id of wanted) await owned(tx, id);
        if (on) await refuseWhileKidHas(tx, wanted);
        for (const id of wanted) await tx.run('UPDATE media SET grown_ups = ?, updated_at = ? WHERE id = ?', [on ? 1 : 0, now(), id]);
        return { changed: wanted.length };
      });
    },

    /** Remove a title, with its copies and its log. */
    async remove(id: number): Promise<void> {
      await db.run('DELETE FROM media WHERE id = ? AND owner_id = ?', [id, owner]);
      await unlink(db, 'title', id);
    },

    // ---------- copies ----------

    async addCopy(mediaId: number, input: CopyInput): Promise<Media> {
      return atomic(db, async (tx) => {
        await owned(tx, mediaId);
        await addCopyIn(tx, mediaId, input);
        return one(tx, mediaId);
      });
    },

    /** Change a copy: move it, lend it (lent_to), or take it back (lent_to empty). */
    async updateCopy(id: number, input: CopyInput): Promise<Media> {
      return atomic(db, async (tx) => {
        const copy = await ownedCopy(tx, id);
        const pieces = input.pieces === undefined ? undefined : checkedPieces(input.pieces);
        const was = (await tx.get<{ place_id: number | null }>('SELECT place_id FROM media_copies WHERE id = ?', [id]))!.place_id;
        if (pieces !== undefined) await tx.run('UPDATE media_copies SET pieces = ? WHERE id = ?', [pieces, id]);
        const own = await copyValues(tx, input, copy.media_id);
        const before = await standing(tx, id);
        await tx.run('UPDATE media_copies SET format = ?, place_id = ?, barcode = ?, lent_to = ?, lent_on = ?, note = ?, lent_member = ? WHERE id = ?', [...own.values, own.member, id]);
        if (was !== (input.place_id ?? null)) await tx.run('UPDATE media_copies SET shelf_order = NULL WHERE id = ?', [id]);
        if (input.link !== undefined) await tx.run('UPDATE media_copies SET link = ? WHERE id = ?', [openLink(input.link), id]);
        await saveMoney(tx, id, input);
        await followForm(tx, before);
        await noteMove(tx, owner, { copy_id: id }, was, input.place_id ?? null, { day: todayOf(clock), at: now() });
        return one(tx, copy.media_id);
      });
    },

    /**
     * Check a copy out: to a household member (`member_id`) or to a name (`to`; a name that is a member's is linked to
     * them). The day is today unless given, and it is due the household's number of days later. A copy already out to
     * someone else is not taken from them: it is checked in first.
     */
    async checkOut(id: number, input: { to?: string | null; member_id?: number | null; on?: string | null }): Promise<Media> {
      return atomic(db, async (tx) => {
        const copy = await ownedCopy(tx, id);
        // A kid checks a copy out to themselves, today, whatever else they send.
        const who = await taker(tx, copy.media_id, input);
        const row = await standing(tx, id);
        if (row.person && labelKey(row.person) !== labelKey(who.name)) {
          const title = (await tx.get<{ title: string }>('SELECT title FROM media WHERE id = ?', [copy.media_id]))!.title;
          throw new Problem(409, `${title} is with ${row.person}. Check it in first.`);
        }
        // Already with this person: nothing changes, and the day it went stays.
        if (!row.person) await handOver(tx, id, who, (kid ? null : dayOrNull(input.on)) ?? todayOf(clock));
        return one(tx, copy.media_id);
      });
    },

    /** Check a copy in: it is back on the shelf. A copy that was not out stays as it is. */
    async checkIn(id: number): Promise<Media> {
      return atomic(db, async (tx) => {
        const copy = await ownedCopy(tx, id);
        const row = await standing(tx, id);
        // A kid puts back what is with them, and nothing else.
        if (kid && (row.member === null || row.member !== kid.member)) throw new Problem(403, "That one isn't with you.");
        if (row.person) await putBack(tx, row);
        return one(tx, copy.media_id);
      });
    },

    /**
     * One barcode while checking out a stack. A copy on the shelf is checked out to the person picked; a copy that is
     * out, to anyone, comes back. A kid only takes for themselves and only brings back what is with them. When several
     * copies share the barcode and they are not alike, `copy_id` says which one.
     */
    async scan(code: string, input: { to?: string | null; member_id?: number | null; copy_id?: number | null } = {}): Promise<Scanned> {
      return atomic(db, async (tx): Promise<Scanned> => {
        const found = await matching(tx, code);
        if (found.length === 0) return { result: 'unknown', code };
        let match = found[0]!;
        if (input.copy_id != null) {
          const picked = found.find((m) => m.copy_id === input.copy_id);
          if (!picked) throw new Problem(404, "That copy isn't here anymore. It may have been deleted.");
          match = picked;
        } else if (found.some((m) => m.id !== match.id || (m.lent_to ?? '') !== (match.lent_to ?? ''))) {
          return { result: 'choose', code, matches: found.map(({ member: _member, ...m }) => m) };
        }
        const row = await standing(tx, match.copy_id);
        const about = { copy_id: match.copy_id, media_id: match.id, title: match.title, type: match.type, format: match.format };
        if (row.person) {
          if (kid && (row.member === null || row.member !== kid.member)) throw new Problem(409, `${match.title} is with ${row.person}.`);
          return { result: 'back', ...about, turn_id: await putBack(tx, row), person: row.person, due_on: null };
        }
        const who = await taker(tx, match.id, input);
        const turn = await handOver(tx, match.copy_id, who, todayOf(clock));
        return { result: 'out', ...about, turn_id: turn, person: who.name, due_on: (await standing(tx, match.copy_id)).due_on };
      });
    },

    /**
     * Take back the last thing done to a copy: `was` 'out' takes the check out away (no turn is kept), 'back' hands it
     * to the same person again, with the same days. Refused once something else has happened to that copy.
     */
    async undoTurn(id: number, was: string): Promise<{ copy_id: number }> {
      if (was !== 'out' && was !== 'back') throw new Problem(400, 'Say what to undo.');
      return atomic(db, async (tx) => {
        const turn = await tx.get<{ id: number; media_id: number; copy_id: number | null; person: string; member_id: number | null; from_day: string | null; to_day: string | null; due_on: string | null }>(
          `SELECT t.id, t.media_id, t.copy_id, COALESCE(hm.name, t.person) AS person, t.member_id, t.from_day, t.to_day, t.due_on
           FROM media_turns t JOIN media m ON m.id = t.media_id LEFT JOIN household_members hm ON hm.id = t.member_id
           WHERE t.id = ? AND m.owner_id = ?${open('m.grown_ups')}`, [id, owner]);
        const changed = new Problem(409, 'That one has changed since. Look in Checked out.');
        if (!turn) throw changed;
        if (kid && (turn.member_id === null || turn.member_id !== kid.member)) throw new Problem(403, "That one isn't with you.");
        const latest = await tx.get<{ id: number }>('SELECT MAX(id) AS id FROM media_turns WHERE copy_id = ?', [turn.copy_id]);
        if (turn.copy_id === null || latest?.id !== turn.id || (turn.to_day === null) !== (was === 'out')) throw changed;
        const copy = await standing(tx, turn.copy_id);
        if (was === 'out') {
          if (!copy.person || labelKey(copy.person) !== labelKey(turn.person)) throw changed;
          await tx.run('UPDATE media_copies SET lent_to = NULL, lent_on = NULL, lent_member = NULL, due_on = NULL WHERE id = ?', [turn.copy_id]);
          await tx.run('DELETE FROM media_turns WHERE id = ?', [turn.id]);
        } else {
          if (copy.person) throw changed;
          await refuseKid(tx, turn.media_id, { name: turn.person, member: turn.member_id });
          await tx.run('UPDATE media_copies SET lent_to = ?, lent_on = ?, lent_member = ?, due_on = ? WHERE id = ?', [turn.person, turn.from_day, turn.member_id, turn.due_on, turn.copy_id]);
          await tx.run('UPDATE media_turns SET to_day = NULL WHERE id = ?', [turn.id]);
        }
        return { copy_id: turn.copy_id };
      });
    },

    /** Change the day a checked out copy is due back (null: no date). Adults only. */
    async setDue(id: number, day: string | null): Promise<Media> {
      const due = dayOrNull(day);
      return atomic(db, async (tx) => {
        const copy = await ownedCopy(tx, id);
        if (!(await standing(tx, id)).person) throw new Problem(409, "It's on the shelf, so there is no due date to change.");
        await tx.run('UPDATE media_copies SET due_on = ? WHERE id = ?', [due, id]);
        await tx.run('UPDATE media_turns SET due_on = ? WHERE copy_id = ? AND to_day IS NULL', [due, id]);
        return one(tx, copy.media_id);
      });
    },

    /** How many days until a checked out copy is due, for the whole household. */
    async loanDays(): Promise<{ days: number }> {
      return { days: await loanDaysOf(db) };
    },

    /** Change it. It counts for what is checked out from now on; dates already given stay. Adults only. */
    async setLoanDays(days: number): Promise<{ days: number }> {
      if (!Number.isInteger(days) || days < 1 || days > 365) throw new Problem(400, 'Pick a number of days from 1 to 365.');
      await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [LOAN_KEY, String(days)]);
      return { days };
    },

    /**
     * Who had what, before now: the finished turns, newest first, for one title or all of them. A kid gets only their
     * own turns. (A turn whose copy was removed while it was out has no last day, and is listed too.)
     */
    async history(mediaId: number | null = null): Promise<{ turns: Turn[]; only_yours: boolean }> {
      if (mediaId !== null) await owned(db, mediaId);
      const args: Value[] = [owner];
      let where = '';
      if (mediaId !== null) {
        where += ' AND t.media_id = ?';
        args.push(mediaId);
      }
      if (kid) {
        where += ' AND t.member_id = ?';
        args.push(kid.member ?? -1);
      }
      const turns = await db.all<Turn>(
        `SELECT t.id, t.media_id, t.copy_id, m.title, m.type, t.format, COALESCE(hm.name, t.person) AS person, t.member_id, t.from_day, t.to_day
         FROM media_turns t JOIN media m ON m.id = t.media_id LEFT JOIN household_members hm ON hm.id = t.member_id
         WHERE m.owner_id = ?${open('m.grown_ups')} AND (t.to_day IS NOT NULL OR t.copy_id IS NULL)${where}
         ORDER BY COALESCE(t.to_day, t.from_day) DESC, t.id DESC LIMIT 1000`, args);
      return { turns, only_yours: kid !== null };
    },

    /** Everything that is checked out, grouped by person (household members and typed names alike), the people in order, each one's oldest first. */
    async checkedOut(): Promise<CheckedOutGroup[]> {
      const rows = await db.all<Omit<CheckedOut, 'grown_ups'> & { grown_ups: number; person: string; member_id: number | null }>(
        `SELECT c.id AS copy_id, m.id AS media_id, m.title, m.type, m.year, m.grown_ups, c.format, c.lent_on AS since, c.due_on, c.lent_member AS member_id, COALESCE(hm.name, c.lent_to) AS person
         FROM media_copies c JOIN media m ON m.id = c.media_id LEFT JOIN household_members hm ON hm.id = c.lent_member
         WHERE m.owner_id = ?${open('m.grown_ups')} AND COALESCE(hm.name, c.lent_to) IS NOT NULL`, [owner]);
      const groups = new Map<string, CheckedOutGroup>();
      for (const { person, member_id, grown_ups, ...item } of rows) {
        const key = labelKey(person);
        const group = groups.get(key) ?? { person, member_id, yours: kid !== null && member_id !== null && member_id === kid.member, items: [] };
        group.member_id ??= member_id;
        group.items.push({ ...item, grown_ups: grown_ups === 1 });
        groups.set(key, group);
      }
      for (const group of groups.values()) group.items.sort((a, b) => inOrder(a.since ?? '', b.since ?? '') || inOrder(sortWords(a.title), sortWords(b.title)) || a.copy_id - b.copy_id);
      return [...groups.values()].sort((a, b) => inOrder(labelKey(a.person), labelKey(b.person)));
    },

    /**
     * Who a copy can be checked out to: the children in the household, then the adults who sign in. Anyone else is typed.
     * A person is listed once: a sign-in tied to a household member (`users.member_id`) is that member, and so is an adult
     * with the same name as one (the member is the one kept).
     */
    async borrowers(): Promise<Borrower[]> {
      const members = await db.all<{ id: number; name: string }>(MEMBERS, [owner]);
      const kids = members.map((m): Borrower => ({ id: m.id, name: m.name, kind: 'member' }));
      const memberIds = new Set(members.map((m) => m.id));
      const names = new Set(members.map((m) => labelKey(m.name)));
      const adults = (await db.all<{ name: string; member_id: number | null }>(`SELECT ${shown('u')} AS name, u.member_id FROM users u WHERE u.kind = 'adult' ORDER BY u.id`))
        .filter((a) => !(a.member_id !== null && memberIds.has(a.member_id)) && !names.has(labelKey(a.name)))
        .map((a): Borrower => ({ id: null, name: a.name, kind: 'adult' }));
      return [...kids, ...adults];
    },

    /** Put a copy somewhere else, keeping where it was in its history. */
    async moveCopy(id: number, placeId: number | null): Promise<Media> {
      return atomic(db, async (tx) => {
        const copy = await ownedCopy(tx, id);
        if (placeId !== null && !(await tx.get('SELECT id FROM places WHERE id = ? AND owner_id = ?', [placeId, owner]))) {
          throw new Problem(404, "That place isn't there to put it in");
        }
        const was = (await tx.get<{ place_id: number | null }>('SELECT place_id FROM media_copies WHERE id = ?', [id]))!.place_id;
        if (await noteMove(tx, owner, { copy_id: id }, was, placeId, { day: todayOf(clock), at: now() })) {
          await tx.run('UPDATE media_copies SET place_id = ?, shelf_order = NULL WHERE id = ?', [placeId, id]);
        }
        return one(tx, copy.media_id);
      });
    },

    /**
     * Every copy that is kept somewhere, by place, and the copies with no place yet. Copies a media or book server
     * keeps in step are left out unless they were given a place; digital copies with no place are left out too.
     * `q` narrows to copies whose title, maker, format or place has the words. Adults only.
     */
    async shelves(find: { q?: string | null } = {}): Promise<Shelves> {
      return shelvesOf(db, find.q ?? null);
    },

    /** Move a copy up or down among the others in its place ("up" is nearer the start of the shelf). */
    async shelfMove(id: number, way: string): Promise<Shelves> {
      if (way !== 'up' && way !== 'down') throw new Problem(400, 'Say up or down.');
      return atomic(db, async (tx) => {
        await ownedCopy(tx, id);
        const at = (await tx.get<{ place_id: number | null }>('SELECT place_id FROM media_copies WHERE id = ?', [id]))!.place_id;
        if (at === null) throw new Problem(409, 'Put it in a place first, then it can be moved on the shelf.');
        const order = (await shelvesOf(tx, null)).spots.find((s) => s.place_id === at)?.copies ?? [];
        const from = order.indexOf(id);
        const to = way === 'up' ? from - 1 : from + 1;
        if (from >= 0 && to >= 0 && to < order.length) {
          [order[from], order[to]] = [order[to]!, order[from]!];
        }
        for (const [n, copy] of order.entries()) await tx.run('UPDATE media_copies SET shelf_order = ? WHERE id = ?', [n + 1, copy]);
        return shelvesOf(tx, null);
      });
    },

    /** Put several copies on one shelf (or in one bin or bag), after the ones already there. */
    async shelfAdd(placeId: number, copyIds: number[]): Promise<Shelves> {
      if (copyIds.length > MOST_SPINES) throw new Problem(400, `That is more than ${MOST_SPINES} at once. Move them in smaller parts.`);
      return atomic(db, async (tx) => {
        if (!(await tx.get('SELECT id FROM places WHERE id = ? AND owner_id = ?', [placeId, owner]))) throw new Problem(404, "That place isn't there to put them in");
        // The copies already here are put in numbered order first, so the new ones really come after them.
        const here = (await shelvesOf(tx, null)).spots.find((s) => s.place_id === placeId)?.copies ?? [];
        for (const [n, copy] of here.entries()) await tx.run('UPDATE media_copies SET shelf_order = ? WHERE id = ?', [n + 1, copy]);
        let last = here.length;
        for (const id of [...new Set(copyIds)]) {
          await ownedCopy(tx, id);
          const was = (await tx.get<{ place_id: number | null }>('SELECT place_id FROM media_copies WHERE id = ?', [id]))!.place_id;
          if (was === placeId) continue;
          await noteMove(tx, owner, { copy_id: id }, was, placeId, { day: todayOf(clock), at: now() });
          last += 1;
          await tx.run('UPDATE media_copies SET place_id = ?, shelf_order = ? WHERE id = ?', [placeId, last, id]);
        }
        return shelvesOf(tx, null);
      });
    },

    /**
     * Spines read from a photo of the shelf `placeId`, matched to copies already in the Collection (by title, nothing
     * is sent anywhere). Nothing is saved. Adults only.
     */
    async spineMatch(placeId: number, spines: SpineIn[]): Promise<{ spines: SpineMatch[]; copies: { copy_id: number; title: string; format: string; type: string; place: string | null }[] }> {
      if (!(await db.get('SELECT id FROM places WHERE id = ? AND owner_id = ?', [placeId, owner]))) throw new Problem(404, "That place isn't there");
      const view = await shelvesOf(db, null);
      // Copies with no place and none on a shelf (a file on a server) are not on any shelf, so they are not offered.
      const copies = view.items.map((i) => ({ copy_id: i.copy_id, media_id: i.media_id, title: i.title, creator: i.creator, format: i.format, type: i.type, place_id: i.place_id }));
      return { spines: matchSpines(spines.slice(0, MOST_SPINES), copies, placeId), copies: view.items.map((i) => ({ copy_id: i.copy_id, title: i.title, format: i.format, type: i.type, place: i.place })) };
    },

    /**
     * Put what a shelf photo showed on the shelf, in the order the photo was read (a row left to right; columns top to bottom, then the next column). Each entry is a copy already
     * kept, or a new title with a type and format. The copies already on the shelf that the photo did not show stay,
     * after these, in their old order.
     */
    async spineSave(placeId: number, entries: ({ copy_id: number } | { add: { title: string; type: string; format: string; creator?: string | null } })[]): Promise<Shelves> {
      if (entries.length === 0) throw new Problem(400, 'Nothing to put on the shelf.');
      if (entries.length > MOST_SPINES) throw new Problem(400, `That is more than ${MOST_SPINES} at once. Save them in smaller parts.`);
      return atomic(db, async (tx) => {
        if (!(await tx.get('SELECT id FROM places WHERE id = ? AND owner_id = ?', [placeId, owner]))) throw new Problem(404, "That place isn't there to put them in");
        const before = (await shelvesOf(tx, null)).spots.find((sp) => sp.place_id === placeId)?.copies ?? [];
        const order: number[] = [];
        const inOrderSet = new Set<number>();
        for (const entry of entries) {
          let id: number;
          if ('copy_id' in entry) {
            await ownedCopy(tx, entry.copy_id);
            id = entry.copy_id;
          } else {
            if (!clean(entry.add.title, 200)) throw new Problem(400, 'Add a title to each new one, or leave it out.');
            const format = clean(entry.add.format, 60);
            if (!format) throw new Problem(400, 'Say the format of each new title.');
            const mediaId = await createIn(tx, { type: entry.add.type, title: entry.add.title, creator: entry.add.creator ?? null }, { format, place_id: placeId }, true);
            id = (await tx.get<{ id: number }>('SELECT MAX(id) AS id FROM media_copies WHERE media_id = ?', [mediaId]))!.id;
          }
          if (!inOrderSet.has(id)) {
            inOrderSet.add(id);
            order.push(id);
          }
        }
        const rest = before.filter((c) => !inOrderSet.has(c));
        for (const id of order) {
          const was = (await tx.get<{ place_id: number | null }>('SELECT place_id FROM media_copies WHERE id = ?', [id]))!.place_id;
          if (was !== placeId) await noteMove(tx, owner, { copy_id: id }, was, placeId, { day: todayOf(clock), at: now() });
        }
        for (const [n, id] of [...order, ...rest].entries()) await tx.run('UPDATE media_copies SET place_id = ?, shelf_order = ? WHERE id = ?', [placeId, n + 1, id]);
        return shelvesOf(tx, null);
      });
    },

    /** Everything that happened to one copy, newest first. */
    async copyHistory(id: number): Promise<HistoryEntry[]> {
      await ownedCopy(db, id);
      return historyOf(db, owner, { copy_id: id });
    },

    async removeCopy(id: number): Promise<Media> {
      return atomic(db, async (tx) => {
        const copy = await ownedCopy(tx, id);
        await tx.run('DELETE FROM media_copies WHERE id = ?', [id]);
        return one(tx, copy.media_id);
      });
    },

    /** The formats to offer for a type: the usual ones, then any others the person has used. */
    async formats(type: string): Promise<string[]> {
      const offered = [...(FORMATS[type as MediaType] ?? [])];
      const used = await db.all<{ format: string }>(
        'SELECT DISTINCT c.format FROM media_copies c JOIN media m ON m.id = c.media_id WHERE m.owner_id = ? AND m.type = ?', [owner, type]);
      for (const { format } of used.sort((a, b) => inOrder(a.format.toLowerCase(), b.format.toLowerCase()))) {
        if (!offered.some((f) => labelKey(f) === labelKey(format))) offered.push(format);
      }
      return offered;
    },

    // ---------- watched, read, heard, played ----------

    /** Note a day it was watched, read, heard or played; with a project session, that it kept the session company. */
    async log(mediaId: number, input: LogInput): Promise<Media> {
      dayNumber(input.day);
      return atomic(db, async (tx) => {
        await owned(tx, mediaId);
        if (input.session_id != null && !(await tx.get(
          'SELECT s.id FROM project_sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ? AND p.owner_id = ?', [input.session_id, owner]))) {
          throw new Problem(404, "That project session isn't there");
        }
        await tx.run('INSERT INTO media_log (media_id, day, note, session_id, created_at) VALUES (?, ?, ?, ?, ?)',
          [mediaId, input.day, clean(input.note, 1000), input.session_id ?? null, now()]);
        // Watched, read or heard: it is no longer something to watch, read or hear.
        await tx.run("DELETE FROM media_list_items WHERE media_id = ? AND list_id IN (SELECT id FROM media_lists WHERE owner_id = ? AND builtin = 'to_watch')", [mediaId, owner]);
        return one(tx, mediaId);
      });
    },

    /** The title's cover, if Life Is keeps one: the picture's bytes and what kind of picture it is. */
    async cover(id: number): Promise<{ type: string; bytes: Uint8Array } | null> {
      const row = await db.get<{ type: string; bytes: Uint8Array }>(
        `SELECT c.type, c.bytes FROM media_covers c JOIN media m ON m.id = c.media_id WHERE c.media_id = ? AND m.owner_id = ?${open('m.grown_ups')}`, [id, owner]);
      return row ? { type: row.type, bytes: row.bytes } : null;
    },

    /** The person's own rating of a title, in half stars from 0.5 to 5 (null takes it away). */
    async rate(id: number, stars: number | null): Promise<Media> {
      const halves = stars === null ? null : Math.round(stars * 2);
      if (halves !== null && !(Number.isFinite(stars) && stars! * 2 === halves && halves >= 1 && halves <= 10)) throw new Problem(400, 'A rating is from half a star to five stars, in halves');
      return atomic(db, async (tx) => {
        await owned(tx, id);
        await tx.run('UPDATE media SET stars = ? WHERE id = ?', [halves, id]);
        return one(tx, id);
      });
    },

    async removeLog(id: number): Promise<void> {
      await db.run('DELETE FROM media_log WHERE id = ? AND media_id IN (SELECT id FROM media WHERE owner_id = ?)', [id, owner]);
    },
  };
}

export type MediaCollection = ReturnType<typeof media>;
