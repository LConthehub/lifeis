// The voice rule (CLAUDE.md, "Voice"): an explanation on a page is one short line, 20 words at most, and anything longer sits behind
// "How this works". This reads the source of the pages named below and flags any piece of text over 20 words that is not inside a
// <HowThisWorks> block. Pages are checked one at a time as they are reworded: add a page here when it is done, never before.
//
// What it cannot see: words built from several pieces (a sentence joined from parts, or a list of options), words that come from the
// server (error reasons, sticker names), words in components other than these files, and the printouts. It counts a whole piece of
// text, not each sentence, so a short sentence next to another one is its own piece only when it sits in its own tag or string.
// It skips text that looks like a list of style classes. It does not judge whether the words are plain, warm or true: a person reads those.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const pages = path.resolve(import.meta.dirname, '..', '..', 'frontend', 'src', 'pages');
const MOST = 20;

/** The pages done so far. `from` starts the check at a marker, for a page that shares its file with other pages. */
const CHECKED: { file: string; from?: string }[] = [
  { file: 'Home.jsx' },
  { file: 'Pets.jsx' },
  { file: 'Checkups.jsx' },
  { file: 'Routines.jsx' },
  { file: 'DayCounts.jsx' },
  { file: 'Measures.jsx' },
  { file: 'CheckIn.jsx' },
  { file: 'IncidentLog.jsx' },
  { file: 'Care.jsx' },
  { file: 'Jottings.jsx' },
  { file: 'Pantry.jsx' },
  { file: 'Prices.jsx' },
  { file: 'Medicines.jsx' },
  { file: 'Upkeep.jsx' },
  { file: 'Places.jsx' },
  { file: 'Connect.jsx' },
  { file: 'Things.jsx', from: '// ==================== PLACES ====================' },
];

/** Long text that has to stay on the screen, word for word, each with the reason. Only facts that must stay in view: none are needed yet. */
const EXCEPTIONS: { text: string; why: string }[] = [];

const STYLE = /(?:^|\s)(?:[a-z]+:)?(?:text|bg|px|py|min|max|flex|ring|rounded|border|dark|space|grid|gap|items|mt|mb|ml|mr|mx|my|sm|md|font|shrink|break|divide|block|inline|underline|hover|focus|safe|accent|cursor|opacity|leading|tracking|whitespace|truncate|overflow|w|h|p|m)-[\w[\]/.:%-]+/;

/** Every piece of text in a page's source, outside "How this works": quoted strings, and the words between tags. */
export function pieces(source: string): string[] {
  const code = source
    .replace(/<HowThisWorks>[\s\S]*?<\/HowThisWorks>/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const found: string[] = [];
  for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) found.push(m[1] ?? m[2] ?? m[3] ?? '');
  for (const m of code.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)) found.push(m[1] ?? '');
  return found
    .map((t) => t.replace(/\$\{[^}]*\}/g, ' x ').replace(/\\'/g, "'").replace(/\s+/g, ' ').trim())
    .filter((t) => t && !STYLE.test(t));
}

const wordCount = (text: string) => text.split(' ').filter((w) => /[A-Za-z]/.test(w)).length;
const sourceOf = (page: { file: string; from?: string }) => {
  const all = readFileSync(path.join(pages, page.file), 'utf8');
  const at = page.from ? all.indexOf(page.from) : 0;
  expect(at, `${page.from} is not in ${page.file}`).toBeGreaterThanOrEqual(0);
  return all.slice(at);
};

it('the checker finds long text, and leaves out what is inside How this works and lists of style classes', () => {
  const long = Array.from({ length: 25 }, (_, i) => `word${i}`).join(' ');
  const found = pieces(`<p className="mt-1 text-xs text-gray-500 dark:text-life-300">${long}</p><HowThisWorks><p>${long}</p></HowThisWorks>`);
  expect(found.map(wordCount)).toEqual([25]);
  expect(pieces("setError(\"That didn't save. Try again.\")")).toEqual(["That didn't save. Try again."]);
});

it('each page checked here has a How this works and real text to check', () => {
  for (const page of CHECKED) {
    const source = sourceOf(page);
    expect(source, `${page.file} has no How this works`).toMatch(/<HowThisWorks>/);
    expect(pieces(source).length, `${page.file} gave no text to check`).toBeGreaterThan(20);
  }
});

it('no explanation on the sample pages runs past 20 words outside How this works', () => {
  const allowed = new Set(EXCEPTIONS.map((e) => e.text));
  const tooLong: string[] = [];
  for (const page of CHECKED) {
    for (const text of pieces(sourceOf(page))) if (wordCount(text) > MOST && !allowed.has(text)) tooLong.push(`${page.file} (${wordCount(text)} words): ${text}`);
  }
  expect(tooLong).toEqual([]);
});

it('every exception is still on its page, and says why', () => {
  const everything = CHECKED.flatMap((page) => pieces(sourceOf(page)));
  for (const e of EXCEPTIONS) {
    expect(e.why.length, `no reason given for: ${e.text}`).toBeGreaterThan(10);
    expect(everything, `an exception is no longer on any page: ${e.text}`).toContain(e.text);
  }
});
