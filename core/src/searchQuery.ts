/**
 * How a search box reads what was typed. Every search in Life Is reads it the same way: the search on every
 * page, the boxes that narrow one list (recipes, the collection, things), the family screen, the AI apps that
 * connect to Life Is and the assistant.
 *
 * A plain search is read exactly as it always was: every word has to be found somewhere, in any order.
 * Searches can also say more, with words or with symbols, and the two can be mixed:
 *
 *   pasta AND tomato    pasta +tomato      both (AND is the same as leaving it out)
 *   rice NOT brown      rice -brown        rice, but nothing that says brown
 *   soup OR stew                           either one
 *   "olive oil"                            those words together, in that order
 *
 * AND, OR and NOT count only in capitals, so a plain "salt and pepper" still looks for all three words. OR joins
 * two whole searches: "pasta -tomato OR soup" is pasta without tomato, or soup. Curly quotes (the kind a phone
 * or tablet types) work the same as straight ones.
 *
 * Accents and capitals do not matter: "jamon" finds "Jamón", "sandwich" finds "Sándwich", "jamón" finds "jamon", and "n"
 * finds "ñ". `foldText()` does this in code and `globOf()` does the same inside SQL with GLOB's letter sets (no custom
 * SQL function: the server's SQLite and the phone's both run it as it is). Both read one table, so they always agree.
 */
import type { Value } from './db.ts';

/** One way to match: every `must` is found, and no `not` is. */
export type SearchClause = { must: string[]; not: string[] };
export type SearchQuery = {
  /** Nothing but words: read the old way, so a page that matched the whole text as one piece can keep doing that. */
  plain: boolean;
  /** Any one of these matching is enough. Empty means nothing can be found. */
  clauses: SearchClause[];
  /** Every word or phrase asked for (not the ones left out), in the order typed: for ordering answers. */
  words: string[];
  /** Left out by every way of matching: safe to leave out even where something else (a tag) brought an answer in. */
  never: string[];
};

/** Accented letters and the plain letter each one is searched as. Capitals too. Anything not here is left as typed. */
const FOLD: [string, string][] = [];
for (const [base, accented] of [['a', 'áàâäã'], ['e', 'éèêë'], ['i', 'íìîï'], ['o', 'óòôöõ'], ['u', 'úùûü'], ['n', 'ñ'], ['c', 'ç']] as const) {
  for (const letter of accented) FOLD.push([letter, base], [letter.toUpperCase(), base]);
}
const FOLDED = new Map(FOLD);

/** Lower case, with the accents in the table taken off: what a search compares. */
export function foldText(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFC')) out += FOLDED.get(ch) ?? ch.toLowerCase();
  return out;
}

/**
 * Little words: the ones a question is made of ("where is the drill?"). A search drops them when other words remain,
 * so "where is the turkey roaster?" looks for "turkey roaster". If every word is a little word, they are all kept.
 * Compared with the accents and capitals taken off, so "dónde" and "donde" are the same word.
 */
const LITTLE = new Set([
  // English
  'where', 'is', 'are', 'was', 'the', 'a', 'an', 'my', 'our', 'what', 'which', 'who', 'how', 'do', 'does', 'did', 'i', 'we',
  'put', 'keep', 'kept', 'find', 'of', 'in', 'on', 'at', 'to', 'for', 'it',
  // Contractions of the same words with "is": "where's" and the curly-apostrophe form
  "where's", 'where\u2019s', "what's", 'what\u2019s', "who's", 'who\u2019s', "how's", 'how\u2019s', "it's", 'it\u2019s',
  "that's", 'that\u2019s', "there's", 'there\u2019s', "here's", 'here\u2019s',
  // Spanish
  'dónde', 'donde', 'está', 'esta', 'están', 'el', 'la', 'los', 'las', 'un', 'una', 'mi', 'mis', 'qué', 'que', 'de', 'del', 'en',
].map(foldText));

/** Question marks and the punctuation a question or sentence ends with are not part of a word. */
function tidy(text: string): string {
  return text
    .replace(/[?¿¡!]/g, ' ')
    .replace(/[,;:](?=\s|$)/g, ' ')
    .replace(/\.+(?=\s|$)/g, ' ');
}

/** For each plain letter, every way it may be written: small, capital and accented ("n" is n, N, ñ and Ñ). */
const WRITTEN = new Map<string, string>();
for (const [from, to] of FOLD) WRITTEN.set(to, (WRITTEN.get(to) ?? '') + from);

/**
 * The same folding for SQL: a GLOB pattern that finds this text anywhere, each letter standing for every way it may be
 * written. The text being searched is read once, as it is, so this costs no more than a LIKE (taking the accents off each
 * column with REPLACE made a search of a few thousand things take seconds). *, ? and [ typed by a person mean themselves.
 */
export function globOf(word: string): string {
  let out = '*';
  for (const ch of foldText(word)) {
    if (ch === '*' || ch === '?' || ch === '[') { out += `[${ch}]`; continue; }
    const capital = ch.toUpperCase();
    const ways = ch + (capital !== ch && [...capital].length === 1 ? capital : '') + (WRITTEN.get(ch) ?? '');
    out += [...ways].length > 1 ? `[${ways}]` : ch;
  }
  return `${out}*`;
}

/** A column that has the text in it: pair its ? with `globOf(word)`. */
export const foundIn = (column: string) => `COALESCE(${column}, '') GLOB ?`;

/** The most words in one search, as before, and the most ORs. */
const MOST_TERMS = 6;
const MOST_CLAUSES = 4;

const OPEN_QUOTES = '"\u201c\u201d\u201e\u201f\u00ab\u00bb';
const CLOSE_QUOTES = '"\u201c\u201d\u201f\u00ab\u00bb';

type Token = { op: 'AND' | 'OR' | 'NOT' } | { term: string; sign: '' | '+' | '-'; quoted: boolean };

function tokens(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    if (/\s/.test(text[i]!)) { i += 1; continue; }
    // A sign right before a word or a quote: + must be there, - must not.
    let sign: '' | '+' | '-' = '';
    if ((text[i] === '+' || text[i] === '-') && i + 1 < text.length && !/\s/.test(text[i + 1]!)) { sign = text[i] as '+' | '-'; i += 1; }
    if (OPEN_QUOTES.includes(text[i]!)) {
      let end = i + 1;
      while (end < text.length && !CLOSE_QUOTES.includes(text[end]!)) end += 1;
      // A quote never closed runs to the end.
      const phrase = text.slice(i + 1, end).trim().replace(/\s+/g, ' ');
      if (phrase) out.push({ term: phrase, sign, quoted: true });
      i = end + 1;
      continue;
    }
    let end = i;
    while (end < text.length && !/\s/.test(text[end]!)) end += 1;
    const word = text.slice(i, end);
    i = end;
    if (!sign && (word === 'AND' || word === 'OR' || word === 'NOT')) out.push({ op: word });
    else out.push({ term: word, sign, quoted: false });
  }
  return out;
}

/** Drop the little words (not signed, not in quotes) when some other word remains. */
function dropLittle(all: Token[]): Token[] {
  const little = (t: Token) => 'term' in t && !t.sign && !t.quoted && LITTLE.has(foldText(t.term));
  const someOther = all.some((t) => 'term' in t && !little(t));
  return someOther ? all.filter((t) => !little(t)) : all;
}

/** Read what was typed into a search box. */
export function readSearch(text: string): SearchQuery {
  const all = dropLittle(tokens(tidy(text)));
  const plain = all.every((t) => 'term' in t && !t.sign && !t.quoted);
  if (plain) {
    // The old reading: lower case, split on spaces, the first six words. Little words are gone unless they are all there is.
    const words = all.map((t) => (t as { term: string }).term.toLowerCase()).slice(0, MOST_TERMS);
    return { plain: true, clauses: words.length ? [{ must: words, not: [] }] : [], words, never: [] };
  }
  const clauses: SearchClause[] = [];
  let now: SearchClause = { must: [], not: [] };
  let leaveOut = false;
  const close = () => {
    if (now.must.length) clauses.push(now);
    now = { must: [], not: [] };
    leaveOut = false;
  };
  for (const t of all) {
    if ('op' in t) {
      if (t.op === 'OR') close();
      else if (t.op === 'NOT') leaveOut = true;
      continue;
    }
    const term = t.term.toLowerCase();
    if (now.must.length + now.not.length < MOST_TERMS) {
      const out = t.sign === '-' || (leaveOut && t.sign !== '+') ? now.not : now.must;
      if (!out.includes(term)) out.push(term);
    }
    leaveOut = false;
  }
  close();
  const kept = clauses.slice(0, MOST_CLAUSES);
  const words = [...new Set(kept.flatMap((c) => c.must))];
  const never = kept.length ? kept[0]!.not.filter((w) => kept.every((c) => c.not.includes(w))) : [];
  return { plain: false, clauses: kept, words, never };
}

/** Does this text (or any of these texts) answer the search? Each text is looked in on its own, so a phrase never runs from one into the next. */
export function matchesSearch(query: SearchQuery, ...texts: (string | null | undefined)[]): boolean {
  const hay = texts.map((t) => foldText(t ?? ''));
  const has = (term: string) => { const folded = foldText(term); return hay.some((h) => h.includes(folded)); };
  return query.clauses.some((c) => c.must.every(has) && !c.not.some(has));
}

/** One word or phrase found in any of the columns. */
export function anyColumn(columns: string[], term: string): { sql: string; args: Value[] } {
  const pattern = globOf(term);
  return { sql: `(${columns.map(foundIn).join(' OR ')})`, args: columns.map(() => pattern) };
}

/**
 * A WHERE clause for the search over these columns: every word asked for is in at least one of them, and no
 * word left out is in any. With OR, any one way matching is enough. Nothing to look for matches nothing.
 */
export function searchWhere(query: SearchQuery, columns: string[]): { sql: string; args: Value[] } {
  if (!query.clauses.length) return { sql: '0', args: [] };
  const args: Value[] = [];
  const ways = query.clauses.map((c) => {
    const parts = [
      ...c.must.map((w) => { const a = anyColumn(columns, w); args.push(...a.args); return a.sql; }),
      ...c.not.map((w) => { const a = anyColumn(columns, w); args.push(...a.args); return `NOT ${a.sql}`; }),
    ];
    return parts.join(' AND ');
  });
  return { sql: ways.length === 1 ? `(${ways[0]})` : `(${ways.map((w) => `(${w})`).join(' OR ')})`, args };
}

/** For a WHERE clause: what is never wanted (`never`) is not in any of the columns. Empty when nothing was left out. */
export function neverWhere(query: SearchQuery, columns: string[]): { sql: string; args: Value[] } {
  const args: Value[] = [];
  const sql = query.never.map((w) => { const a = anyColumn(columns, w); args.push(...a.args); return ` AND NOT ${a.sql}`; }).join('');
  return { sql, args };
}
