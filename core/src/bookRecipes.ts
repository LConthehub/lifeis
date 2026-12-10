/**
 * Finding the recipes in a book (an epub), by plain rules. No AI, and nothing is sent anywhere.
 *
 * An epub is a zip of small web pages. The zip is opened by the server (server/src/zipRead.ts); this file only sees
 * the result as `BookFiles` (names, and the text of a file), so it needs no Node module and is easy to test.
 *
 * Rules:
 *   - A book with a rights.xml, an encrypted file, or an encryption.xml that names anything other than font
 *     hiding is locked (DRM). It is refused, and nothing else is read. There is no way around it here, on purpose.
 *   - The pages are read in the book's own order. A page's text is cut into sections at its headings, except the
 *     headings that name a part of a recipe (Ingredients, Directions, Method, Notes).
 *   - A section is a recipe when it has ingredients and steps: an "Ingredients" part and a "Directions"-like part with
 *     lines in each, or, with no such headings, two or more lines that start with an amount followed by numbered steps.
 *   - The parts are then read by the same parser that reads pasted text (recipeText.readPasted).
 *   - Pictures in the book are ignored. Text is read by simple matching, never by an XML reader, so nothing in the
 *     book can ask for a file or grow into something bigger (no entity is ever expanded beyond a plain character).
 */
import { Problem } from './problem.ts';
import type { RecipeInput } from './kitchenTypes.ts';
import { cut, readPasted, splitLines } from './recipeText.ts';
import { minutesFrom } from './recipeFiles.ts';
import { parseLine } from './units.ts';

export const DRM_MESSAGE = 'This book is locked (DRM). Life Is only reads books without DRM.';
/** What a recipe from a book carries in its "Where it's from" line, before the book's title. Recipes with it stay private to the household. */
export const BOOK_MARK = 'Book: ';
/** What marks a recipe as from a book: kept in the old, unused `tags` column, set only by the book import. Typing "Book: ..." by hand marks nothing. */
export const BOOK_FLAG = 'book';
export const MAX_BOOK_RECIPES = 500;
const MAX_PAGES = 2000;

/** The files of a book, however they were opened. `text` is the UTF-8 text of one file, or null when it is not there. */
export type BookFiles = { names: string[]; encrypted: boolean; text(name: string): string | null };

export type BookRecipe = {
  id: string;
  /** The position of its chapter in `chapters`. */
  chapter: number;
  title: string;
  ingredients: number;
  steps: number;
  input: RecipeInput;
};
export type BookChapter = { title: string; recipes: string[] };
export type Book = { title: string; chapters: BookChapter[]; recipes: BookRecipe[]; /** How many pages were longer than PAGE_CAP and read only in part. */ pages_cut: number };

// ---------- locked books ----------

/** Fonts hidden in many books that have no DRM. These two ways of hiding a font are not locks. */
const FONT_HIDING = ['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'];

/** Throws the plain DRM message when the book is locked. */
export function refuseLocked(files: BookFiles): void {
  if (files.encrypted) throw new Problem(400, DRM_MESSAGE);
  if (files.names.some((n) => n.toLowerCase() === 'meta-inf/rights.xml')) throw new Problem(400, DRM_MESSAGE);
  if (files.names.some((n) => n.toLowerCase() === 'meta-inf/encryption.xml')) {
    const text = files.text(files.names.find((n) => n.toLowerCase() === 'meta-inf/encryption.xml')!) ?? '';
    const methods = [...text.matchAll(/<(?:\w+:)?EncryptionMethod\b[^>]*\bAlgorithm\s*=\s*["']([^"']*)["']/gi)].map((m) => m[1]!);
    const encryptedData = /<(?:\w+:)?EncryptedData\b/i.test(text);
    if (methods.some((m) => !FONT_HIDING.includes(m)) || (encryptedData && methods.length === 0)) throw new Problem(400, DRM_MESSAGE);
  }
}

// ---------- the book's pages, in order ----------

const attr = (tag: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find((v) => v !== undefined) ?? null;

/** Plain characters only: the few named ones and numbered ones. Any other &name; is left as it is. */
export function decodeText(text: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', hellip: '...', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', frac12: '1/2', frac14: '1/4', frac34: '3/4', deg: '°' };
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,8});/gi, (all, body: string) => {
    if (body[0] === '#') {
      const code = body[1]!.toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : Number(body.slice(1));
      if (!Number.isFinite(code) || code < 32 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return ' ';
      return code === 0xa0 ? ' ' : String.fromCodePoint(code);
    }
    return named[body.toLowerCase()] ?? all;
  });
}

const resolve = (from: string, href: string): string | null => {
  const clean = href.split('#')[0]!.split('?')[0]!;
  let decoded = clean;
  try { decoded = decodeURIComponent(clean); } catch { /* keep as written */ }
  const parts = (decoded.startsWith('/') ? decoded.slice(1) : `${from}${decoded}`).split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') { if (out.length === 0) return null; out.pop(); } else out.push(part);
  }
  return out.join('/');
};

/** The book's title and its pages (file names) in reading order. */
export function readSpine(files: BookFiles): { title: string; pages: string[] } {
  const container = files.text('META-INF/container.xml');
  const rootTag = container ? /<rootfile\b[^>]*>/i.exec(container)?.[0] : null;
  const opfName = rootTag ? attr(rootTag, 'full-path') : null;
  const opfPath = opfName ? resolve('', opfName) : null;
  const opf = opfPath ? files.text(opfPath) : null;
  if (!opf || !opfPath) throw new Problem(400, "That file can't be read as a book. Life Is reads epub files.");
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const title = decodeText(/<dc:title\b[^>]*>([\s\S]*?)<\/dc:title>/i.exec(opf)?.[1]?.replace(/<[^>]*>/g, '') ?? '').replace(/\s+/g, ' ').trim();
  const manifest = new Map<string, { href: string; type: string }>();
  for (const tag of opf.match(/<item\b[^>]*>/gi) ?? []) {
    const id = attr(tag, 'id');
    const href = attr(tag, 'href');
    if (id && href) manifest.set(id, { href, type: attr(tag, 'media-type') ?? '' });
  }
  const pages: string[] = [];
  for (const tag of opf.match(/<itemref\b[^>]*>/gi) ?? []) {
    const item = manifest.get(attr(tag, 'idref') ?? '');
    if (!item || !/xhtml|html/i.test(item.type + item.href)) continue;
    const path = resolve(base, item.href);
    if (path && files.names.includes(path) && !pages.includes(path)) pages.push(path);
    if (pages.length >= MAX_PAGES) break;
  }
  return { title: cut(title, 200) || 'Untitled book', pages };
}

// ---------- a page as lines ----------

type Kind = 'h' | 'li' | 'oli' | 'p';
type Block = { kind: Kind; text: string };

const BLOCKS = new Set(['p', 'div', 'li', 'ul', 'ol', 'br', 'tr', 'section', 'article', 'blockquote', 'table', 'dd', 'dt', 'figure', 'figcaption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body', 'header', 'footer', 'nav', 'aside', 'pre']);

/** The most of one page that is read. A page longer than this is cut here, and the book's result says so. */
export const PAGE_CAP = 2_000_000;
const RAW = new Set(['script', 'style', 'head', 'svg', 'math']);
const INLINE_BREAKS = new Set(['td', 'th']);
const isNameChar = (c: string) => /[a-zA-Z0-9]/.test(c);

/**
 * A page's text as blocks: headings, list lines (plain or numbered) and paragraphs. The page is walked once with
 * indexOf, with no pattern that can run to the end of the page and start again, so a hostile page costs time in
 * proportion to its size. Table cells are kept apart by a space, and rows are lines. `note.cut` is set when the page
 * was longer than PAGE_CAP and only the first part was read.
 */
export function pageBlocks(html: string, note?: { cut: boolean }): Block[] {
  const s = html.length > PAGE_CAP ? html.slice(0, PAGE_CAP) : html;
  if (note && s.length < html.length) note.cut = true;
  const n = s.length;
  const out: Block[] = [];
  const lists: ('ul' | 'ol')[] = [];
  const noCloser = new Set<string>();
  let kind: Kind = 'p';
  let buffer = '';
  const flush = () => {
    const text = decodeText(buffer).replace(/\s+/g, ' ').trim();
    buffer = '';
    if (text) out.push({ kind, text });
  };
  const space = () => { if (buffer !== '' && !buffer.endsWith(' ')) buffer += ' '; };
  /** The position just past the closer of a raw element (script, style...), or -1 when there is none. */
  const pastCloser = (name: string, from: number): number => {
    let at = s.indexOf('</', from);
    while (at !== -1) {
      if (s.slice(at + 2, at + 2 + name.length).toLowerCase() === name && !isNameChar(s[at + 2 + name.length] ?? ' ')) {
        const close = s.indexOf('>', at);
        return close === -1 ? n : close + 1;
      }
      at = s.indexOf('</', at + 2);
    }
    return -1;
  };
  let i = 0;
  while (i < n) {
    const lt = s.indexOf('<', i);
    if (lt === -1) { buffer += s.slice(i); break; }
    if (lt > i) buffer += s.slice(i, lt);
    i = lt;
    const next = s[i + 1] ?? '';
    if (s.startsWith('<!--', i)) {
      const end = s.indexOf('-->', i + 4);
      if (end === -1) break;
      buffer += ' ';
      i = end + 3;
    } else if (next === '!' || next === '?') {
      // A doctype (with its own list of definitions in [ ]) or a processing line: skipped, never read.
      let from = i + 2;
      if (next === '!') {
        const close = s.indexOf('>', i);
        const bracket = s.indexOf('[', i + 2);
        if (bracket !== -1 && (close === -1 || bracket < close)) { const ends = s.indexOf(']', bracket); if (ends === -1) break; from = ends; }
      }
      const end = s.indexOf(next === '?' ? '?>' : '>', from);
      if (end === -1) break;
      buffer += ' ';
      i = end + (next === '?' ? 2 : 1);
    } else if (/[a-zA-Z]/.test(next) || (next === '/' && /[a-zA-Z]/.test(s[i + 2] ?? ''))) {
      const closing = next === '/';
      let k = i + (closing ? 2 : 1);
      while (k < n && isNameChar(s[k]!)) k += 1;
      const name = s.slice(i + (closing ? 2 : 1), k).toLowerCase();
      const end = s.indexOf('>', k);
      if (end === -1) break; // no tag ends after this, so nothing after is a tag
      if (!closing && RAW.has(name) && !noCloser.has(name) && s[end - 1] !== '/') {
        const past = pastCloser(name, end + 1);
        if (past === -1) noCloser.add(name);
        else { buffer += ' '; i = past; continue; }
      }
      i = end + 1;
      if (INLINE_BREAKS.has(name)) { space(); continue; }
      if (name === 'span') {
        // Neighboring spans are separate words ("1</span><span>cup"), so they get a space between.
        if (closing && s.startsWith('<span', i)) space();
        continue;
      }
      if (!BLOCKS.has(name)) continue;
      flush();
      if (name === 'ul' || name === 'ol') {
        if (closing) lists.pop(); else lists.push(name);
        kind = 'p';
      } else if (closing || name === 'br') {
        if (name !== 'br') kind = 'p';
      } else if (/^h[1-6]$/.test(name)) kind = 'h';
      else if (name === 'li') kind = lists[lists.length - 1] === 'ol' ? 'oli' : 'li';
      else kind = 'p';
    } else {
      buffer += '<';
      i += 1;
    }
  }
  flush();
  return out;
}

// ---------- sections and recipes ----------

type Part = 'ing' | 'step' | 'note';
const PART_HEAD = [
  { part: 'ing' as Part, rule: /^ingredients?(?:\s+list)?\s*:?$/i },
  { part: 'step' as Part, rule: /^(instructions?|directions?|method|steps?|preparation|procedure|how to make it)\s*:?$/i },
  { part: 'note' as Part, rule: /^(notes?|tips?|cook'?s notes?)\s*:?$/i },
];
const partOf = (b: Block): Part | null => (b.kind === 'li' || b.kind === 'oli' || b.text.length > 40 ? null : PART_HEAD.find((p) => p.rule.test(b.text))?.part ?? null);

type Section = { title: string; blocks: Block[] };
const NUMBERED = /^\d{1,2}[.)]\s+/;
const startsWithAmount = (text: string) => parseLine(text).quantity !== null;
const SERVES = /\b(?:serves|servings?|makes|yields?)\s*:?\s*(\d+)/i;
const PREP = /\bprep(?:aration)?(?:\s*time)?\s*[:\-]?\s*(\d[^|;,\n]*?(?:min|hr|hour|h\b|m\b)[a-z]*(?:\s*\d+\s*(?:min|m)[a-z]*)?)/i;
const COOK = /\bcook(?:ing)?(?:\s*time)?\s*[:\-]?\s*(\d[^|;,\n]*?(?:min|hr|hour|h\b|m\b)[a-z]*(?:\s*\d+\s*(?:min|m)[a-z]*)?)/i;

function sectionsOf(blocks: Block[], fallback: string): Section[] {
  const out: Section[] = [];
  let current: Section = { title: fallback, blocks: [] };
  for (const block of blocks) {
    if (block.kind === 'h' && partOf(block) === null) {
      if (current.blocks.length > 0) out.push(current);
      current = { title: block.text, blocks: [] };
    } else current.blocks.push(block);
  }
  if (current.blocks.length > 0) out.push(current);
  return out;
}

/** The recipe in a section, or null when it is not one. */
export function recipeIn(section: Section): RecipeInput | null {
  const intro: string[] = [];
  const ing: string[] = [];
  const steps: string[] = [];
  const notes: string[] = [];
  const marked = section.blocks.some((b) => partOf(b) === 'ing') && section.blocks.some((b) => partOf(b) === 'step');
  if (marked) {
    let at: 'intro' | Part = 'intro';
    for (const b of section.blocks) {
      const part = partOf(b);
      if (part) { at = part; continue; }
      if (at === 'intro') intro.push(b.text);
      else if (at === 'ing') ing.push(b.text);
      else if (at === 'step') steps.push(b.text.replace(NUMBERED, ''));
      else notes.push(b.text);
    }
  } else {
    const list = section.blocks.filter((b) => b.kind !== 'h');
    const first = list.findIndex((b) => b.kind !== 'oli' && b.text.length < 160 && startsWithAmount(b.text));
    if (first === -1) return null;
    let end = first;
    while (end < list.length && list[end]!.kind !== 'oli' && list[end]!.text.length < 160 && startsWithAmount(list[end]!.text)) end += 1;
    const rest = list.slice(end);
    if (end - first < 2 || !rest.some((b) => b.kind === 'oli' || NUMBERED.test(b.text))) return null;
    intro.push(...list.slice(0, first).map((b) => b.text));
    ing.push(...list.slice(first, end).map((b) => b.text));
    for (const b of rest) steps.push(b.text.replace(NUMBERED, ''));
  }
  if (ing.length === 0 || steps.length === 0) return null;
  const title = cut(section.title.trim(), 200);
  if (!title) return null;
  const all = intro.join(' | ');
  const servings = SERVES.exec(all)?.[1];
  const prep = PREP.exec(all)?.[1];
  const cook = COOK.exec(all)?.[1];
  const describing = intro.filter((line) => !SERVES.test(line) && !PREP.test(line) && !COOK.test(line));
  const text = [title, ...describing, '', 'Ingredients', ...ing, '', 'Method', ...steps.flatMap((s) => [s, '']), ...(notes.length ? ['Notes', ...notes] : [])].join('\n');
  const read = readPasted(text);
  return {
    ...read,
    title,
    servings: servings ? Number(servings) : null,
    prep_minutes: prep ? minutesFrom(prep) : null,
    cook_minutes: cook ? minutesFrom(cook) : null,
    original_text: null,
  };
}

/** The recipes of a locked-checked book, page by page. Throws the DRM message first when the book is locked. */
export function findBookRecipes(files: BookFiles): Book {
  refuseLocked(files);
  const { title, pages } = readSpine(files);
  const chapters: BookChapter[] = [];
  const recipes: BookRecipe[] = [];
  let pagesCut = 0;
  for (const [index, page] of pages.entries()) {
    const html = files.text(page);
    if (html === null) continue;
    const note = { cut: false };
    const blocks = pageBlocks(html, note);
    if (note.cut) pagesCut += 1;
    if (blocks.length === 0) continue;
    const name = decodeText(page.split('/').pop()!.replace(/\.[a-z0-9]+$/i, '')).replace(/[-_]+/g, ' ').trim();
    const heading = blocks.find((b) => b.kind === 'h')?.text ?? (name || `Part ${index + 1}`);
    const chapter: BookChapter = { title: cut(heading, 200), recipes: [] };
    for (const section of sectionsOf(blocks, chapter.title)) {
      if (recipes.length >= MAX_BOOK_RECIPES) break;
      const input = recipeIn(section);
      if (!input) continue;
      const id = `r${recipes.length + 1}`;
      recipes.push({
        id, chapter: chapters.length, title: input.title,
        ingredients: splitLines(input.ingredients_text, 'ingredients').filter((l) => !l.is_heading).length,
        steps: splitLines(input.steps_text, 'steps').filter((l) => !l.is_heading).length,
        input,
      });
      chapter.recipes.push(id);
    }
    chapters.push(chapter);
  }
  return { title, chapters, recipes, pages_cut: pagesCut };
}
