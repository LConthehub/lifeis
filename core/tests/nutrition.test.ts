/**
 * Nutrition from ingredients: the shipped USDA table, the checked list, grams from kitchen amounts, and a
 * recipe's numbers with the person's own matches and left-out foods.
 */
import { beforeEach, expect, it } from 'vitest';
import table from '../src/foodTable.json' with { type: 'json' };
import type { Db } from '../src/db.ts';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { checkedFood, foodById, gramsOf, guessFood, nutrition, searchFoods } from '../src/nutrition.ts';
import { CHECKED } from '../src/nutritionNames.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
const clock = () => new Date('2046-03-05T12:00:00Z');
async function person(name: string, kind: 'adult' | 'kid' = 'adult'): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES (?, 'x', ?, 'now')", [name, kind])).lastId;
}
let ana: number;
let ben: number;
beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = await person('ana');
  ben = await person('ben');
});
const recipe = (owner: number, ingredients_text: string, servings: number | null = 4) =>
  kitchen(db, owner, clock).createRecipe({ title: 'Test dish', ingredients_text, steps_text: 'Cook it.', servings });
const nameOf = (id: number | null) => (id === null ? null : foodById(id)!.name);

it('every name on the checked list points at a food in the shipped table', () => {
  const names = new Set((table.foods as [number, string][]).flatMap((f) => [f[1], f[1].replace(/\s*\(Includes [^)]*\)/, '')]));
  const missing = CHECKED.filter(([, usda]) => !names.has(usda)).map(([n]) => n[0]);
  expect(missing).toEqual([]);
});

it('the table keeps plain foods and drops brand items, baby food and restaurant food', () => {
  const names = (table.foods as [number, string, number][]);
  expect(names.length).toBeGreaterThan(6000);
  expect(names.some((f) => /KELLOGG|Pillsbury/.test(f[1]))).toBe(false);
  expect(names.some((f) => f[2] === 3 || f[2] === 25 || f[2] === 26)).toBe(false);
});

it('the checked list knows everyday names however a recipe says them', () => {
  expect(nameOf(checkedFood('large eggs'))).toBe('Egg, whole, raw, fresh');
  expect(nameOf(checkedFood('chicken thighs'))).toBe('Chicken, broilers or fryers, dark meat, thigh, meat only, raw');
  expect(nameOf(checkedFood('tomato paste'))).toMatch(/^Tomato products, canned, paste/);
  expect(nameOf(checkedFood('water'))).toBe('Beverages, water, tap, drinking');
  expect(nameOf(checkedFood('Kosher salt'))).toBe('Salt, table');
  expect(nameOf(checkedFood('jalapeño'))).toBe('Peppers, jalapeno, raw');
  expect(checkedFood('dragon fruit glaze')).toBeNull();
});

it('a guess needs every word of the name, and the search ranks by shared words', () => {
  expect(nameOf(guessFood('parsnips'))).toMatch(/^Parsnips, raw/);
  expect(guessFood('grandmas secret sauce')).toBeNull();
  expect(searchFoods('cheddar cheese')[0]!.name).toMatch(/^Cheese, cheddar/);
  expect(searchFoods('   ')).toEqual([]);
});

it('turns kitchen amounts into grams: weights, cups and spoons, and counts', () => {
  const flour = foodById(checkedFood('flour')!)!;
  expect(gramsOf(1, 'lb', flour, [], [])!.grams).toBeCloseTo(453.6, 0);
  expect(gramsOf(2, 'cup', flour, [], [])).toEqual({ grams: 250, how: 'usda measure' });
  // The person's own measure wins over the USDA's.
  expect(gramsOf(1, 'cup', flour, [{ unit: 'cup', quantity: 120, equals_unit: 'g' }], [])).toMatchObject({ grams: expect.closeTo(120, 5), how: 'own measure' });
  const egg = foodById(checkedFood('egg')!)!;
  expect(gramsOf(2, null, egg, [], [])!.grams).toBe(100);
  const garlic = foodById(checkedFood('garlic')!)!;
  expect(gramsOf(3, 'clove', garlic, [], [])!.grams).toBeCloseTo(9, 0);
  const butter = foodById(checkedFood('butter')!)!;
  expect(gramsOf(1, 'stick', butter, [], [])!.grams).toBe(113);
  expect(gramsOf(0, 'cup', flour, [], [])).toBeNull();
});

it('works out a recipe: totals, one serving, and which lines were counted and why not', async () => {
  const r = await recipe(ana, '2 cups all-purpose flour\n2 large eggs\n1 stick unsalted butter\nSalt to taste\n1 cup water\n1 tbsp unicorn dust');
  const n = await nutrition(db, ana, clock).recipe(r.id);
  expect(n.servings).toBe(4);
  expect(n.lines_total).toBe(6);
  expect(n.counted).toBe(4);
  const why = Object.fromEntries(n.lines.map((l) => [l.text, l.why]));
  expect(why['Salt to taste']).toBe('no amount');
  expect(why['1 tbsp unicorn dust']).toBe('no match');
  // 250 g flour (910 kcal) + 100 g egg (143) + 113 g butter (810) + water (0).
  expect(n.total.kcal).toBeGreaterThan(1800);
  expect(n.total.kcal).toBeLessThan(1900);
  expect(n.per_serving.kcal).toBe(Math.round(n.total.kcal! / 4));
  expect(n.per_serving.protein).toBeCloseTo((n.total.protein ?? 0) / 4, 0);
  expect(n.lines.find((l) => l.text.startsWith('2 large eggs'))!.from).toBe('checked');
});

it('a recipe with no servings counts the whole recipe as one', async () => {
  const r = await recipe(ana, '100 g butter', null);
  const n = await nutrition(db, ana, clock).recipe(r.id);
  expect(n.servings).toBeNull();
  expect(n.per_serving.kcal).toBe(n.total.kcal);
});

it('the person picks a match for a food once, and every recipe with it uses that match', async () => {
  const one = await recipe(ana, '1 cup cheese');
  const two = await recipe(ana, '2 cups cheese');
  const line = (await nutrition(db, ana, clock).recipe(one.id)).lines[0]!;
  expect(line.from).toBe('checked');
  const mozzarella = searchFoods('mozzarella whole milk')[0]!;
  await nutrition(db, ana, clock).setMatch(line.ingredient_id!, { usda_id: mozzarella.id });
  for (const id of [one.id, two.id]) {
    const l = (await nutrition(db, ana, clock).recipe(id)).lines[0]!;
    expect([l.from, l.usda_name]).toEqual(['yours', mozzarella.name]);
  }
  // "None of these": the food is not counted.
  await nutrition(db, ana, clock).setMatch(line.ingredient_id!, { usda_id: null });
  expect((await nutrition(db, ana, clock).recipe(one.id)).lines[0]!.why).toBe('no match');
  // Forgetting it goes back to the checked list.
  await nutrition(db, ana, clock).clearMatch(line.ingredient_id!);
  expect((await nutrition(db, ana, clock).recipe(one.id)).lines[0]!.from).toBe('checked');
  await expect(nutrition(db, ana, clock).setMatch(line.ingredient_id!, { usda_id: 1 })).rejects.toThrow(/food table/);
});

it('a food left out of one recipe stays counted in others', async () => {
  const fried = await recipe(ana, '1 lb chicken thighs\n4 cups vegetable oil');
  const dressing = await recipe(ana, '1/4 cup vegetable oil');
  const oil = (await nutrition(db, ana, clock).recipe(fried.id)).lines[1]!;
  const after = await nutrition(db, ana, clock).leaveOut(fried.id, oil.ingredient_id!, true);
  expect(after.lines[1]!.why).toBe('left out');
  expect(after.counted).toBe(1);
  expect((await nutrition(db, ana, clock).recipe(dressing.id)).lines[0]!.counted).toBe(true);
  const back = await nutrition(db, ana, clock).leaveOut(fried.id, oil.ingredient_id!, false);
  expect(back.counted).toBe(2);
});

it('keeps to who may see what: another kitchen is not here', async () => {
  const kid = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('kid', 'x', 'kid', 'now')")).lastId;
  const r = await recipe(ana, '1 cup rice');
  await expect(nutrition(db, kid, clock).recipe(r.id)).rejects.toThrow(/isn't here/);
  const food = (await nutrition(db, ana, clock).recipe(r.id)).lines[0]!.ingredient_id!;
  await expect(nutrition(db, kid, clock).setMatch(food, { usda_id: null })).rejects.toThrow(/isn't here/);
  // Another adult in the household sees it, as the kitchen does.
  expect((await nutrition(db, ben, clock).recipe(r.id)).counted).toBe(1);
});

it('gives calories and protein a serving for many recipes at once, for the week', async () => {
  const a = await recipe(ana, '1 cup rice');
  const b = await recipe(ana, 'Salt to taste');
  const many = await nutrition(db, ana, clock).recipes([a.id, b.id, 999999]);
  expect(many[a.id]!.kcal).toBeGreaterThan(150);
  expect(many[b.id]!.kcal).toBeNull();
  expect(many[999999]).toBeUndefined();
});
