/** Life Is read in Spanish: units in groceries and recipes, SNAP tags, and searches that ignore accents. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { inventory } from '../src/inventory.ts';
import { kitchen } from '../src/kitchen.ts';
import { media } from '../src/media.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { search } from '../src/search.ts';
import { snapRule } from '../src/snap.ts';
import { convert, parseLine } from '../src/units.ts';
import { memoryDb } from './memoryDb.ts';

const read = (line: string) => { const p = parseLine(line); return [p.quantity, p.unit, p.name, p.note]; };

it('Spanish unit words become the same units English uses, and "de" is dropped after them', () => {
  expect(read('2 tazas de arroz')).toEqual([2, 'cup', 'arroz', null]);
  expect(read('1 y 1/2 tazas de harina')).toEqual([1.5, 'cup', 'harina', null]);
  expect(read('1 1/2 tazas de harina')).toEqual([1.5, 'cup', 'harina', null]);
  expect(read('media taza de azúcar')).toEqual([0.5, 'cup', 'azúcar', null]);
  expect(read('2 y media tazas de leche')).toEqual([2.5, 'cup', 'leche', null]);
  expect(read('1 cucharada sopera de aceite')).toEqual([1, 'tbsp', 'aceite', null]);
  expect(read('2 cdas. de aceite')).toEqual([2, 'tbsp', 'aceite', null]);
  expect(read('3 cdtas de sal')).toEqual([3, 'tsp', 'sal', null]);
  expect(read('2 libras de pollo')).toEqual([2, 'lb', 'pollo', null]);
  expect(read('8 onzas del queso')).toEqual([8, 'oz', 'queso', null]);
  expect(read('1 galón de leche')).toEqual([1, 'gallon', 'leche', null]);
  expect(read('2 litros de agua')).toEqual([2, 'l', 'agua', null]);
  expect(read('500 gramos de carne molida')).toEqual([500, 'g', 'carne molida', null]);
  expect(read('1,5 kilos de papas')).toEqual([1.5, 'kg', 'papas', null]);
  expect(read('una lata de atún, escurrido')).toEqual([1, 'can', 'atún', 'escurrido']);
  expect(read('dos dientes de ajo')).toEqual([2, 'clove', 'ajo', null]);
  expect(read('1 pizca de sal')).toEqual([1, 'pinch', 'sal', null]);
  expect(read('3 bolsas de arroz')).toEqual([3, 'bag', 'arroz', null]);
  expect(read('media docena de huevos')).toEqual([0.5, 'dozen', 'huevos', null]);
  expect(read('2 rebanadas de pan')).toEqual([2, 'slice', 'pan', null]);
  expect(read('1 manojo de cilantro')).toEqual([1, 'bunch', 'cilantro', null]);
  expect(read('2 tazas arroz')).toEqual([2, 'cup', 'arroz', null]);
});

it('Spanish and English amounts add up', () => {
  expect(convert(2, parseLine('2 tazas de arroz').unit, 'cup')).toBe(2);
  expect(convert(1, parseLine('1 libra de pollo').unit, 'oz')).toBeCloseTo(16, 0);
  expect(parseLine('1 lata de frijoles').unit).toBe(parseLine('1 can black beans').unit);
});

it('words that are also food or English are left alone', () => {
  expect(read('1 diente de león')).toEqual([1, null, 'diente de león', null]);
  expect(read('un pollo')).toEqual([null, null, 'un pollo', null]);
  expect(read('2 limones')).toEqual([2, null, 'limones', null]);
  // Without a number there is no unit, as in English.
  expect(read('taza de arroz')).toEqual([null, null, 'taza de arroz', null]);
  // English reads as before.
  expect(read('2 cups of rice')).toEqual([2, 'cup', 'rice', null]);
  expect(read('2x eggs')).toEqual([2, null, 'x eggs', null]);
  expect(read('2x4 boards')[2]).toBe('x4 boards');
});

it('"milk x2" is two of milk; prices are left alone', () => {
  expect(read('milk x2')).toEqual([2, null, 'milk', null]);
  expect(read('leche x 3')).toEqual([3, null, 'leche', null]);
  expect(read('Cheerios ×2')).toEqual([2, null, 'Cheerios', null]);
  expect(read('chicken $5.99')).toEqual([null, null, 'chicken $5.99', null]);
  expect(read('3 eggs x2')[0]).toBe(3);
});

it('SNAP tags for Spanish groceries', () => {
  for (const food of ['leche', 'Huevos', 'arroz', 'Frijoles negros', 'pechuga de pollo', 'carne molida', 'queso fresco', 'tortillas de maíz', 'Jamón', 'plátanos', 'aguacates', 'frutas y verduras', 'pan integral', 'pan de caja', 'vinagre de vino', 'aceite de oliva']) {
    expect(snapRule(food), food).toBe('yes');
  }
  for (const other of ['papel higiénico', 'Jabón', 'detergente', 'pañales', 'Cerveza', 'vino tinto', 'cigarros', 'vitaminas', 'comida para perros', 'aceite de motor', 'toallas de papel', 'bolsas de basura', 'pasta de dientes']) {
    expect(snapRule(other), other).toBe('no');
  }
  // What differs between the two languages is not guessed from the bare word.
  for (const word of ['pan', 'sal', 'vela', 'once', 'te']) expect(snapRule(word), word).toBeNull();
  expect(snapRule('pan', 'Panadería')).toBe('yes');
  expect(snapRule('Cosa', 'Limpieza')).toBe('no');
  expect(snapRule('Cosa', 'Lácteos')).toBe('yes');
  expect(snapRule('frying pan')).toBeNull();
  // Accents are the same as no accents.
  expect(snapRule('jalapeño')).toBe(snapRule('jalapeno'));
});

let db: Db;
let owner: number;
const clock = () => new Date(2046, 2, 5, 10, 0, 0);

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('owner', 'x', 'adult', 'now')")).lastId;
});

it('a search finds words with or without their accents, on every page that searches', async () => {
  const cook = kitchen(db, owner, clock);
  await cook.createRecipe({ title: 'Sándwich de jamón', ingredients_text: '2 rebanadas de pan\n1 lonja de jamón' });
  await cook.createRecipe({ title: 'Arroz con leche', ingredients_text: '1 taza de arroz' });
  const recipes = async (q: string) => (await cook.listRecipes({ q })).map((r) => r.title);
  for (const q of ['jamon', 'jamón', 'JAMON', 'sandwich', 'Sándwich']) expect(await recipes(q), q).toEqual(['Sándwich de jamón']);
  expect(await recipes('"de jamon"')).toEqual(['Sándwich de jamón']);
  expect(await recipes('sandwich -jamon')).toEqual([]);

  const things = inventory(db, owner, clock);
  const kind = (await things.createKind({ name: 'Ropa', icon: '👕' }))[0]!.id;
  await things.createItem({ kind_id: kind, name: 'Camisa de niño', note: 'Sándwich Club' });
  await things.createItem({ kind_id: kind, name: 'Camisa de mamá' });
  const names = async (q: string) => (await things.listItems({ q })).map((i) => i.name);
  expect(await names('nino')).toEqual(['Camisa de niño']);
  expect(await names('niño')).toEqual(['Camisa de niño']);
  expect(await names('sandwich')).toEqual(['Camisa de niño']);
  expect(await names('mama +camisa')).toEqual(['Camisa de mamá']);

  await media(db, owner, clock).create({ type: 'film', title: 'Amélie', creator: 'Jean-Pierre Jeunet' });
  const shelf = media(db, owner, clock);
  expect((await shelf.list({ q: 'amelie' })).map((m) => m.title)).toEqual(['Amélie']);
  expect((await shelf.list({ q: 'AMÉLIE -jean' })).map((m) => m.title)).toEqual([]);

  const all = async (q: string) => (await search(db, owner, q)).map((r) => [r.kind, r.title]);
  expect(await all('jamon')).toEqual([['recipe', 'Sándwich de jamón']]);
  expect(await all('nino')).toEqual([['thing', 'Camisa de niño']]);
  expect(await all('amelie')).toEqual([['title', 'Amélie']]);
  // % and _ are still looked for as themselves.
  expect(await all('100%')).toEqual([]);
});
