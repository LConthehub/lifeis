/** A question typed into a search box finds what its other words name: the little words are dropped. */
import { expect, it } from 'vitest';
import { matchesSearch, readSearch } from '../src/searchQuery.ts';

const mustOf = (text: string) => readSearch(text).clauses.map((c) => c.must);

it('"where is the turkey roaster?" reads the same as "turkey roaster"', () => {
  expect(mustOf('where is the turkey roaster?')).toEqual([['turkey', 'roaster']]);
  expect(readSearch('where is the turkey roaster?')).toEqual(readSearch('turkey roaster'));
  expect(readSearch('where is the turkey roaster?').plain).toBe(true);
  expect(matchesSearch(readSearch('where is the turkey roaster?'), 'Turkey roaster, big', 'basement')).toBe(true);
  expect(matchesSearch(readSearch('where is the turkey roaster?'), 'Roaster oven')).toBe(false);
});

it('"Where\'s my drill?" looks for the drill', () => {
  expect(mustOf("Where's my drill?")).toEqual([['drill']]);
  expect(mustOf('Where\u2019s my drill?')).toEqual([['drill']]);
  expect(matchesSearch(readSearch("Where's my drill?"), 'Cordless drill')).toBe(true);
});

it('a Spanish question finds its noun: "¿dónde está la olla?" looks for "olla"', () => {
  expect(mustOf('¿dónde está la olla?')).toEqual([['olla']]);
  expect(mustOf('¿Dónde está la olla?')).toEqual([['olla']]);
  expect(mustOf('donde esta la olla')).toEqual([['olla']]);
  expect(matchesSearch(readSearch('¿dónde está la olla?'), 'Olla de presión')).toBe(true);
});

it('keeps the words as typed when every word is a little word', () => {
  expect(mustOf('where is')).toEqual([['where', 'is']]);
  expect(mustOf('the')).toEqual([['the']]);
  expect(mustOf('¿qué dónde?')).toEqual([['qué', 'dónde']]);
});

it('a little word inside a quoted phrase, or signed, is kept', () => {
  expect(mustOf('"where is the drill"')).toEqual([['where is the drill']]);
  expect(mustOf('drill +the')).toEqual([['drill', 'the']]);
});

it('question marks and end punctuation are not part of a word', () => {
  expect(mustOf('turkey roaster?')).toEqual([['turkey', 'roaster']]);
  expect(mustOf('turkey, roaster.')).toEqual([['turkey', 'roaster']]);
  expect(mustOf('!turkey!')).toEqual([['turkey']]);
  expect(mustOf('c++ 5"')).toEqual([['c++', '5"']]);
});

it('AND, OR and NOT still work with a question', () => {
  expect(readSearch('where is the pasta OR soup?').clauses).toEqual([{ must: ['pasta'], not: [] }, { must: ['soup'], not: [] }]);
  expect(readSearch('where is the rice NOT brown?').clauses).toEqual([{ must: ['rice'], not: ['brown'] }]);
});
