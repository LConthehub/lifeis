import { describe, expect, it } from 'vitest';
import golden from './units.golden.json';
import { amount, canonical, convert, kindOf, nameKey, nice, parseLine } from '../src/units.ts';

describe('reading an ingredient line', () => {
  it.each([
    ['1 1/2 cups flour, sifted', 1.5, 'cup', 'flour', 'sifted'],
    ['½ tsp salt', 0.5, 'tsp', 'salt', null],
    ['1½ tbsp butter', 1.5, 'tbsp', 'butter', null],
    ['2-3 cloves garlic', 3, 'clove', 'garlic', null],
    ['1 (28 oz) can crushed tomatoes', 1, 'can', 'crushed tomatoes', null],
    ['200 g dark chocolate', 200, 'g', 'dark chocolate', null],
    ['3 eggs', 3, null, 'eggs', null],
    ['2 fl oz cream', 2, 'fl oz', 'cream', null],
    ['Salt to taste', null, null, 'Salt', 'to taste'],
    ['2 tomatoes', 2, null, 'tomatoes', null],
    ['1 large onion', 1, null, 'large onion', null],
  ])('%s', (line, quantity, unit, name, note) => {
    expect(parseLine(line)).toEqual({ quantity, unit, name, note });
  });
});

describe('a comma inside brackets', () => {
  it.each([
    ['Bragg nutritional yeast 4.5 oz (next trip, $5.29 on Dec 23)', null, null, 'Bragg nutritional yeast 4.5 oz', 'next trip, $5.29 on Dec 23'],
    ['1 can (14 oz, full fat) coconut milk', 1, 'can', 'coconut milk', '14 oz, full fat'],
    ['1 (14.5 oz, drained) can tomatoes', 1, 'can', 'tomatoes', '14.5 oz, drained'],
    ['1 onion (large, diced), rinsed', 1, null, 'onion', 'rinsed, large, diced'],
    ['1 cup nuts (walnuts (raw), pecans)', 1, 'cup', 'nuts', 'walnuts (raw), pecans'],
    ['1 can beans (black), rinsed', 1, 'can', 'beans', 'rinsed'],
    // A bracket that is never closed does not hide the comma.
    ['milk (whole, 1 gal', null, null, 'milk (whole', '1 gal'],
  ])('%s', (line, quantity, unit, name, note) => {
    expect(parseLine(line)).toEqual({ quantity, unit, name, note });
  });
});

describe('tablespoons, mixed numbers and thousands', () => {
  it.each([
    ['1 T butter', 1, 'tbsp', 'butter'],
    ['2 T. butter', 2, 'tbsp', 'butter'],
    ['1 t vanilla', 1, 'tsp', 'vanilla'],
    ['1 Tbsp butter', 1, 'tbsp', 'butter'],
    ['1 TBSP butter', 1, 'tbsp', 'butter'],
    ['2 tsp salt', 2, 'tsp', 'salt'],
    ['1 Tomato', 1, null, 'Tomato'],
    ['1 T-bone steak', 1, null, 'T-bone steak'],
    ['1-1/2 cups flour', 1.5, 'cup', 'flour'],
    ['1 1/2 cups flour', 1.5, 'cup', 'flour'],
    ['2-1/4 tsp salt', 2.25, 'tsp', 'salt'],
    ['1-2 cups water', 2, 'cup', 'water'],
    ['2-3 cloves garlic', 3, 'clove', 'garlic'],
    ['1,000 g flour', 1000, 'g', 'flour'],
    ['12,500 g rice', 12500, 'g', 'rice'],
    ['1,000.5 g flour', 1000.5, 'g', 'flour'],
    ['2,5 kg potatoes', 2.5, 'kg', 'potatoes'],
    ['1,5 cups milk', 1.5, 'cup', 'milk'],
  ])('%s', (line, quantity, unit, name) => {
    expect(parseLine(line)).toMatchObject({ quantity, unit, name });
  });

  it('a capital T unit is a tablespoon and a small t is a teaspoon', () => {
    expect(canonical('T')).toBe('tbsp');
    expect(canonical('t')).toBe('tsp');
    expect(canonical('Tbsp')).toBe('tbsp');
  });
});

// Not in the golden file: backend/units.py (the Python twin) has no "dozen" yet, so these are checked here alone.
describe('a dozen', () => {
  it.each([
    ['1 dozen eggs', 1, 'dozen', 'eggs', null],
    ['2 dozen tortillas', 2, 'dozen', 'tortillas', null],
    ['2 dozens eggs', 2, 'dozen', 'eggs', null],
    ['1/2 doz. eggs', 0.5, 'dozen', 'eggs', null],
    ['1 doz eggs, large', 1, 'dozen', 'eggs', 'large'],
    ['1 Dozen Eggs', 1, 'dozen', 'Eggs', null],
    ['3 dozeneggs', 3, null, 'dozeneggs', null],
    ['a dozen eggs', null, null, 'a dozen eggs', null], // "a" is not read as one anywhere, so neither here
  ])('%s', (line, quantity, unit, name, note) => {
    expect(parseLine(line)).toEqual({ quantity, unit, name, note });
  });

  it('adds up only with dozens, and reads back as "2 dozen"', () => {
    expect(canonical('dozens')).toBe('dozen');
    expect(kindOf('doz')).toBe('own:dozen');
    expect(convert(2, 'dozen', 'doz')).toBe(2);
    expect(convert(2, 'dozen', 'can')).toBeNull();
    expect(amount(2, 'dozen')).toBe('2 dozen');
    expect(amount(1, 'dozen')).toBe('1 dozen');
  });

  it('says containers, pouches and tubes when there is more than one, as put-up batches use them', () => {
    expect(amount(4, 'container')).toBe('4 containers');
    expect(amount(1, 'container')).toBe('1 container');
    expect(amount(3, 'pouch')).toBe('3 pouches');
    expect(amount(2, 'tube')).toBe('2 tubes');
  });
});

it('units convert only within their kind', () => {
  expect(convert(1, 'lb', 'g')).toBeCloseTo(453.592);
  expect(convert(3, 'tsp', 'tbsp')).toBeCloseTo(1, 3);
  expect(convert(1, 'cup', 'g')).toBeNull(); // volume and weight never mix
  expect(convert(2, 'clove', 'clove')).toBe(2);
  expect(convert(2, 'clove', 'can')).toBeNull();
  expect(nameKey('Tomatoes')).toBe(nameKey('tomato'));
  expect(nameKey('Berries')).toBe('berry');
  expect(nameKey('glass')).toBe('glass');
  expect(nameKey('Hummus')).toBe('hummus');
  expect([1.5, 1 / 3, 2.0, 0.25, 2.999, 1.37].map(nice)).toEqual(['1 1/2', '1/3', '2', '1/4', '3', '1.37']);
});

// The answers the first, Python version gave (written once into units.golden.json; that version is in git history).
describe('the same answers as backend/units.py', () => {
  it('ingredient lines', () => {
    for (const [line, expected] of golden.lines as [string, unknown][]) {
      expect(parseLine(line), line).toEqual(expected);
    }
  });
  it('ingredient names', () => {
    for (const [name, key] of golden.names as [string, string][]) expect(nameKey(name), name).toBe(key);
  });
  it('friendly numbers and amounts', () => {
    for (const [n, text] of golden.nice as [number, string][]) expect(nice(n), String(n)).toBe(text);
    for (const [n, unit, text] of golden.amounts as [number, string | null, string][]) {
      expect(amount(n, unit), `${n} ${unit}`).toBe(text);
    }
  });
  it('units and conversions', () => {
    for (const [unit, name, kind] of golden.units as [string | null, string | null, string][]) {
      expect(canonical(unit), String(unit)).toBe(name);
      expect(kindOf(unit), String(unit)).toBe(kind);
    }
    for (const [from, to, expected] of golden.convert as [string | null, string | null, number | null][]) {
      const got = convert(2.5, from, to);
      if (expected === null) expect(got, `${from} -> ${to}`).toBeNull();
      else expect(got, `${from} -> ${to}`).toBeCloseTo(expected, 9);
    }
  });
});

it('a count after the food is read, and a size such as 2 x 4 is left in the name', () => {
  for (const [line, quantity, name] of [['milk x2', 2, 'milk'], ['Pizza x 2', 2, 'Pizza'], ['puré x3', 3, 'puré'], ['milk 2% x 2', 2, 'milk 2%'], ['lumber 2 x 4', null, 'lumber 2 x 4']] as const) {
    expect([line, parseLine(line).quantity, parseLine(line).name]).toEqual([line, quantity, name]);
  }
});
