/**
 * Nutrition from ingredients: the shipped USDA table, the checked list, grams from kitchen amounts, and a
 * recipe's numbers with the person's own matches and left-out foods.
 */
import { beforeEach, expect, it } from 'vitest';
import table from '../src/foodTable.json' with { type: 'json' };
import type { Db } from '../src/db.ts';
import { exportEverything, splitDownload } from '../src/exportAll.ts';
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

// ---------- labels, recipes inside recipes, a single food ----------

const titled = (title: string, ingredients_text: string, servings: number | null = 4) =>
  kitchen(db, ana, clock).createRecipe({ title, ingredients_text, steps_text: 'Cook it.', servings });

it('numbers typed from a label count for a food the table lacks, by serving, by its own unit, by weight', async () => {
  const r = await recipe(ana, '2 tbsp sweet chili sauce\n1 protein bar\n100 g sweet chili sauce', 1);
  const food = (await nutrition(db, ana, clock).recipe(r.id)).lines[0]!.ingredient_id!;
  const bar = (await nutrition(db, ana, clock).recipe(r.id)).lines[1]!.ingredient_id!;
  const n = nutrition(db, ana, clock);
  // "Serving size 2 tbsp (40 g), 80 calories, 0 g protein".
  const m = await n.setMatch(food, { label: { name: 'Sweet chili sauce', serving_quantity: 2, serving_unit: 'tbsp', serving_grams: 40, values: { kcal: 80, protein: 0, sugar: 18 } } });
  expect(m.from).toBe('label');
  expect(m.label!.serving_grams).toBe(40);
  await n.setMatch(bar, { label: { serving_quantity: 1, serving_unit: 'bar', serving_grams: 60, values: { kcal: 200, protein: 20 } } });
  const after = await n.recipe(r.id);
  expect(after.lines.map((l) => [l.from, l.kcal])).toEqual([['label', 80], ['label', 200], ['label', 200]]);
  expect(after.lines[0]!.usda_name).toBe('Sweet chili sauce');
  expect(after.lines[1]!.usda_name).toBe('protein bar'); // no name typed: the food's own
  expect(after.per_serving.protein).toBe(20);
  // A label needs a weight for a serving and at least calories or protein.
  await expect(n.setMatch(food, { label: { serving_quantity: 1, serving_unit: 'bar', values: { kcal: 1 } } })).rejects.toThrow(/weighs/);
  await expect(n.setMatch(food, { label: { serving_quantity: 30, serving_unit: 'g', values: {} } })).rejects.toThrow(/calories or the protein/);
  await expect(n.setMatch(food, { label: { serving_quantity: 30, serving_unit: 'g', values: { kcal: -1 } } })).rejects.toThrow(/0 or more/);
});

it('reads a Nutrition Facts panel into the fields, including a photo reader\'s slips', () => {
  const read = nutrition(db, ana, clock).readLabel(`Nutrition Facts
8 servings per container
Serving size 2 tbsp (32g)
Amount per serving
Calories 190
Total Fat 16g 21%
Saturated Fat 3g 15%
Trans Fat Og
Cholesterol 0mg 0%
Sodium 140mg 6%
Total Carbohydrate 8g 3%
Dietary Fiber 2g 7%
Total Sugars 3g
Includes 2g Added Sugars 4%
Protein 7g
Vitamin D 0mcg 0%
Calcium 20mg 2%
Iron 0.6mg 4%
Potassium 200mg 4%`);
  expect(read).toMatchObject({ serving_quantity: 2, serving_unit: 'tbsp', serving_grams: 32 });
  expect(read.values).toEqual({ kcal: 190, fat: 16, sat_fat: 3, trans_fat: 0, cholesterol: 0, sodium: 140, carbs: 8, fiber: 2, sugar: 3, protein: 7, vit_d: 0, calcium: 20, iron: 0.6, potassium: 200 });
  expect(nutrition(db, ana, clock).readLabel('Serving Size 1 bar (40 g) Calories 210 Protein 12g').values).toEqual({ kcal: 210, protein: 12 });
  expect(nutrition(db, ana, clock).readLabel('Serving size 2/3 cup (55g)')).toMatchObject({ serving_quantity: 2 / 3, serving_unit: 'cup', serving_grams: 55 });
  expect(nutrition(db, ana, clock).readLabel('Serving size 30g')).toMatchObject({ serving_quantity: 30, serving_unit: 'g', serving_grams: 30 });
  expect(nutrition(db, ana, clock).readLabel('just some words').found).toBe(0);
});

it('a recipe inside a recipe: by its name, by batch, servings, weight, and cups once you say what it makes', async () => {
  const sauce = await titled('Pizza sauce', '2 cups crushed tomatoes\n2 tbsp olive oil', 4);
  const alone = await nutrition(db, ana, clock).recipe(sauce.id);
  const pizza = await titled('Pizza', '1 pizza sauce\n2 servings pizza sauce\n1 cup pizza sauce', 1);
  let n = await nutrition(db, ana, clock).recipe(pizza.id);
  // Found by its name, without picking anything.
  expect(n.lines.map((l) => [l.from, l.recipe_id])).toEqual([['recipe', sauce.id], ['recipe', sauce.id], ['recipe', sauce.id]]);
  expect(n.lines[0]!.kcal).toBe(Math.round(alone.total.kcal!));
  expect(n.lines[1]!.kcal).toBe(Math.round(alone.total.kcal! / 2));
  // A cup of it can't be told until the person says how much it makes.
  expect(n.lines[2]!.why).toBe('needs size');
  const food = n.lines[2]!.ingredient_id!;
  await nutrition(db, ana, clock).setMatch(food, { recipe_id: sauce.id, makes_quantity: 2, makes_unit: 'cups' });
  n = await nutrition(db, ana, clock).recipe(pizza.id);
  expect(n.lines[2]!.kcal).toBe(Math.round(alone.total.kcal! / 2));
  expect(n.lines[2]!.from).toBe('recipe');
  // A weight is a share of everything in it.
  const calzone = await titled('Calzone', `${Math.round(alone.grams / 4)} g pizza sauce`, 1);
  expect((await nutrition(db, ana, clock).recipe(calzone.id)).lines[0]!.kcal).toBeCloseTo(alone.total.kcal! / 4, -1);
  // The sauce's own page never counts itself.
  expect((await nutrition(db, ana, clock).recipe(sauce.id)).lines.every((l) => l.from !== 'recipe')).toBe(true);
});

it('a recipe that comes back to itself is not counted round and round', async () => {
  const a = await titled('Green sauce', '1 cup parsley\n1 batch red sauce', 1);
  const b = await titled('Red sauce', '1 cup tomato sauce\n1 batch green sauce', 1);
  const na = await nutrition(db, ana, clock).recipe(a.id);
  expect(na.lines[1]!.from).toBe('recipe');
  expect(na.lines[1]!.counted).toBe(true);
  const nb = await nutrition(db, ana, clock).recipe(b.id);
  expect(nb.counted).toBeGreaterThan(0);
  // Picking the other recipe by hand works the same, and a recipe gone takes the match with it.
  const food = na.lines[1]!.ingredient_id!;
  await nutrition(db, ana, clock).setMatch(food, { recipe_id: b.id });
  await kitchen(db, ana, clock).deleteRecipe(b.id);
  expect((await nutrition(db, ana, clock).match(food)).picked).toBe(false);
  await expect(nutrition(db, ana, clock).setMatch(food, { recipe_id: b.id })).rejects.toThrow(/isn't here/);
});

it('weighs a single food: grams, cups, one of it, a label serving, and a recipe by the serving', async () => {
  const r = await recipe(ana, '1 cup rice\n1 egg\n1 chili crisp\n1 pizza sauce');
  const lines = (await nutrition(db, ana, clock).recipe(r.id)).lines;
  const [rice, egg, crisp] = lines.map((l) => l.ingredient_id!);
  const n = nutrition(db, ana, clock);
  const g = await n.ingredient(rice!, 100, 'g');
  expect(g.grams).toBe(100);
  expect(g.numbers.kcal).toBeGreaterThan(300);
  expect(g.units).toEqual(expect.arrayContaining(['g', 'oz', 'cup']));
  expect((await n.ingredient(egg!, 2, null)).grams).toBe(100);
  expect((await n.ingredient(egg!, null, null)).units).toContain('');
  await n.setMatch(crisp!, { label: { serving_quantity: 1, serving_unit: 'tsp', serving_grams: 5, values: { kcal: 40, protein: 0 } } });
  const one = await n.ingredient(crisp!, 1, 'serving');
  expect(one).toMatchObject({ from: 'label', grams: 5, numbers: { kcal: 40, protein: 0 } });
  expect((await n.ingredient(crisp!, 1, 'tbsp')).numbers.kcal).toBe(120);
  expect((await n.ingredient(crisp!, 1, 'cup')).grams).toBe(240);
  expect(one.units).toEqual(expect.arrayContaining(['serving', 'tsp']));
  // No amount: just what it is counted as.
  expect((await n.ingredient(rice!, null, null)).numbers).toEqual({});
  // A food that is a recipe, by the serving.
  const sauce = await titled('Pizza sauce', '2 cups crushed tomatoes', 2);
  const sauceFood = lines[3]!.ingredient_id!;
  const s = await n.ingredient(sauceFood, 1, 'serving');
  expect(s.recipe_id).toBe(sauce.id);
  expect(s.numbers.kcal).toBe(Math.round((await n.recipe(sauce.id)).per_serving.kcal!));
});

it('joining two foods keeps the nutrition match and the recipes it was left out of', async () => {
  const r = await recipe(ana, '1 cup chili crisp\n1 cup rice');
  const lines = (await nutrition(db, ana, clock).recipe(r.id)).lines;
  const crisp = lines[0]!.ingredient_id!;
  const other = (await recipe(ana, '1 tbsp chilli oil crisp')).id;
  const otherFood = (await nutrition(db, ana, clock).recipe(other)).lines[0]!.ingredient_id!;
  await nutrition(db, ana, clock).setMatch(otherFood, { label: { serving_quantity: 1, serving_unit: 'tbsp', serving_grams: 15, values: { kcal: 100 } } });
  await nutrition(db, ana, clock).leaveOut(other, otherFood, true);
  await kitchen(db, ana, clock).sayIsSame(otherFood, crisp);
  expect((await nutrition(db, ana, clock).match(crisp)).from).toBe('label');
  expect((await nutrition(db, ana, clock).recipe(other)).lines[0]!.why).toBe('left out');
});

it('eight of a food named like a recipe is not eight batches of it', async () => {
  await titled('Flour tortillas', '3 cups all-purpose flour\n1/3 cup olive oil', 12);
  const dinner = await titled('Taco night', '8 flour tortillas\n1 flour tortillas\n1 batch flour tortillas', 4);
  const n = await nutrition(db, ana, clock).recipe(dinner.id);
  expect(n.lines.map((l) => l.why)).toEqual(['needs size', 'needs size', null]);
});

it('two recipes that use each other come out the same whichever is asked for first', async () => {
  const a = await titled('Green sauce', '1 cup olive oil\n1 batch red sauce', 1);
  const b = await titled('Red sauce', '1 cup tomato sauce\n1 batch green sauce', 1);
  const tool = nutrition(db, ana, clock);
  const together = await tool.recipes([a.id, b.id]), other = await tool.recipes([b.id, a.id]);
  expect(together).toEqual(other);
  expect(together[b.id]!.kcal).toBe((await tool.recipe(b.id)).per_serving.kcal);
});

it('a label with a thousands comma is read as thousands, and a decimal comma as a decimal', () => {
  const read = nutrition(db, ana, clock).readLabel('Serving size 1 cup (240 g)\nCalories 310\nSodium 1,200mg\nIron 0,6mg');
  expect(read.values).toMatchObject({ kcal: 310, sodium: 1200, iron: 0.6 });
});

it('is in Download everything: what was picked, a label, and what was left out', async () => {
  const soup = await titled('Soup', '2 cups broth\n1 tbsp olive oil', 2);
  const tool = nutrition(db, ana, clock);
  const [broth, oil] = (await tool.recipe(soup.id)).lines;
  await tool.setMatch(broth!.ingredient_id!, { label: { serving_quantity: 1, serving_unit: 'cup', serving_grams: 240, values: { kcal: 15, sodium: 900 } } });
  await tool.leaveOut(soup.id, oil!.ingredient_id!, true);
  const files = (await splitDownload((await exportEverything(db, ana, clock)).bytes)).files;
  expect(files['nutrition-foods.csv']).toContain('sodium 900');
  expect(files['nutrition-foods.csv']).toMatch(/olive oil,,,,Soup/i);
});
