/** How a search box reads what was typed: plain words as always, and AND, OR, NOT, + and -, and "quotes". */
import { expect, it } from 'vitest';
import { foldSql, foldText, matchesSearch, readSearch, searchWhere } from '../src/searchQuery.ts';

const read = (text: string) => { const q = readSearch(text); return { plain: q.plain, clauses: q.clauses, never: q.never }; };

it('a plain search is read exactly the old way: lower case, every word, the first six', () => {
  expect(read('  Blue   Linen ')).toEqual({ plain: true, clauses: [{ must: ['blue', 'linen'], not: [] }], never: [] });
  // "and", "or" and "not" in small letters are ordinary words, so "salt and pepper" still looks for all three.
  expect(read('salt and pepper').clauses).toEqual([{ must: ['salt', 'and', 'pepper'], not: [] }]);
  expect(read('a b c d e f g h').clauses[0]!.must).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  // A sign or quote inside a word is part of the word.
  expect(read('t-shirt 5" bolt C++').clauses).toEqual([{ must: ['t-shirt', '5"', 'bolt', 'c++'], not: [] }]);
  expect(read('-').plain).toBe(true);
  expect(read('   ').clauses).toEqual([]);
});

it('words: AND, OR and NOT in capitals', () => {
  expect(read('pasta AND tomato')).toEqual({ plain: false, clauses: [{ must: ['pasta', 'tomato'], not: [] }], never: [] });
  expect(read('rice NOT brown')).toEqual({ plain: false, clauses: [{ must: ['rice'], not: ['brown'] }], never: ['brown'] });
  expect(read('soup OR stew').clauses).toEqual([{ must: ['soup'], not: [] }, { must: ['stew'], not: [] }]);
  // OR joins two whole searches; a word left out of both is never wanted.
  expect(read('pasta NOT tomato OR soup')).toMatchObject({ clauses: [{ must: ['pasta'], not: ['tomato'] }, { must: ['soup'], not: [] }], never: [] });
  expect(read('pasta NOT tomato OR soup NOT tomato').never).toEqual(['tomato']);
  // Extra or misplaced words are skipped, not errors.
  expect(read('OR OR pasta AND OR').clauses).toEqual([{ must: ['pasta'], not: [] }]);
});

it('symbols: + must be there, - must not, "quotes" keep words together', () => {
  expect(read('pasta +tomato -brown').clauses).toEqual([{ must: ['pasta', 'tomato'], not: ['brown'] }]);
  expect(read('"olive oil" -"canola oil"').clauses).toEqual([{ must: ['olive oil'], not: ['canola oil'] }]);
  // Curly quotes, as a phone or tablet types them, and a quote never closed.
  expect(read('\u201cOlive   Oil\u201d').clauses).toEqual([{ must: ['olive oil'], not: [] }]);
  expect(read('"olive oil').clauses).toEqual([{ must: ['olive oil'], not: [] }]);
  // A sign makes an operator an ordinary word.
  expect(read('+NOT -OR').clauses).toEqual([{ must: ['not'], not: ['or'] }]);
  // Words and symbols mix.
  expect(read('rice -brown OR "fried rice"').clauses).toEqual([{ must: ['rice'], not: ['brown'] }, { must: ['fried rice'], not: [] }]);
});

it('a search that only leaves things out finds nothing', () => {
  expect(read('-brown').clauses).toEqual([]);
  expect(read('NOT brown OR -white').clauses).toEqual([]);
  expect(searchWhere(readSearch('-brown'), ['name'])).toEqual({ sql: '0', args: [] });
});

it('matches each text on its own, and in any of them', () => {
  const q = readSearch('linen -wool');
  expect(matchesSearch(q, 'Blue linen')).toBe(true);
  expect(matchesSearch(q, 'Linen', 'wool blend')).toBe(false);
  expect(matchesSearch(readSearch('"blue linen"'), 'blue', 'linen')).toBe(false); // a phrase never runs from one text into the next
  expect(matchesSearch(readSearch('"blue linen"'), 'Dark BLUE LINEN dress')).toBe(true);
  expect(matchesSearch(readSearch('soup OR stew'), null, 'Beef stew')).toBe(true);
  expect(matchesSearch(readSearch('blue linen'), 'Linen, blue')).toBe(true); // plain: any order
});

it('a WHERE clause with one ? for each word and column, and % and _ looked for as themselves', () => {
  const a = foldSql("COALESCE(a, '')");
  const b = foldSql("COALESCE(b, '')");
  const n = foldSql("COALESCE(n, '')");
  expect(searchWhere(readSearch('blue linen'), ['a', 'b'])).toEqual({
    sql: `((${a} LIKE ? ESCAPE '\\' OR ${b} LIKE ? ESCAPE '\\') AND (${a} LIKE ? ESCAPE '\\' OR ${b} LIKE ? ESCAPE '\\'))`,
    args: ['%blue%', '%blue%', '%linen%', '%linen%'],
  });
  const w = searchWhere(readSearch('100% -a_b OR x'), ['n']);
  expect(w.sql).toBe(`(((${n} LIKE ? ESCAPE '\\') AND NOT (${n} LIKE ? ESCAPE '\\')) OR ((${n} LIKE ? ESCAPE '\\')))`);
  expect(w.args).toEqual(['%100\\%%', '%a\\_b%', '%x%']);
});

it('accents and capitals do not matter, in code and in SQL', () => {
  expect(foldText('Sándwich JAMÓN Niño Çà ÑU')).toBe('sandwich jamon nino ca nu');
  // A letter outside the table is only lower-cased, so a search for it still finds itself.
  expect(foldText('Łukasz')).toBe('łukasz');
  expect(matchesSearch(readSearch('jamon'), 'Jamón serrano')).toBe(true);
  expect(matchesSearch(readSearch('jamón'), 'jamon')).toBe(true);
  expect(matchesSearch(readSearch('sandwich'), 'Sándwich')).toBe(true);
  expect(matchesSearch(readSearch('nino'), 'El Niño')).toBe(true);
  expect(matchesSearch(readSearch('"cafe con leche" -azucar'), 'Café con leche, azúcar')).toBe(false);
  expect(searchWhere(readSearch('JAMÓN'), ['n']).args).toEqual(['%jamon%']);
});
