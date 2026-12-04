/**
 * Bringing a MealBoard export into Life Is: its recipes (with stars, nutrition, a day added, a prep reminder and
 * the aisle of each food), its own meal names, planned meals, saved menus, aisle order and typing suggestions.
 * Every name here is made up.
 */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { builtInMeal, isMealBoardRecipe, mealBoardDay, mealBoardDayFirst, mealBoardStars, readMealBoardRest, recipeFromMealBoard } from '../src/mealBoard.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { prep } from '../src/prep.ts';
import { readRecipeFile } from '../src/recipeFiles.ts';
import { shopping } from '../src/shopping.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let k: Kitchen;
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('owner', 'x', 'adult', 'now')")).lastId;
  k = kitchen(db, owner, clock);
});

const CHILI = {
  name: 'Hank Chili', desc: 'A pot for cold nights', source: 'Loretta', notes: 'Better the next day',
  preparation: 'Brown the beef.\n\nAdd the beans and simmer.', numServings: 6, prepTime: 15, cookingTime: 60,
  categories: ['Dinner', 'Slow', 'dinner'], rating: '4.5', nutritionalInfo: 'Calories: 410', createdDate: '09-06-2024 10:15:00',
  prepReminder: { enabled: true, message: 'Soak the beans', day: 'TheDayBefore', hour: 20, minute: 30 },
  photo: { filename: 'chili.jpg', url: 'https://example.org/chili.jpg' },
  ingredients: [
    { name: 'For the pot', isGroupHeader: true },
    { name: 'onion', quantity: '1', prep: 'diced', section: 'Produce' },
    { name: 'ground beef', quantity: '1 lb', prep: null, section: 'Meat' },
    { name: 'salt', quantity: null, prep: null, section: null },
    null,
    { name: '' },
  ],
};

const REST = () => ({
  mealtypes: [{ name: 'Breakfast', hour: 8, minute: 0 }, { name: 'Meal prep', hour: 14, minute: 0 }, { name: 'Late bite', hour: 21, minute: 30 }],
  aisles: ['Produce', 'Meat', 'Dairy', 'produce'],
  mealplans: [
    { dateStr: '2046-03-04T00:00:00', mealPlanItems: [
      { name: 'Hank Chili', mealTypeName: 'Dinner', servingsToPrepare: 4, notes: 'Double it', sourceType: 'Recipe', isLeftover: false, hasAdjustedPantry: false },
      { name: 'Cheese and crackers', mealTypeName: 'Snacks', servingsToPrepare: 0, notes: null, sourceType: 'PantryItem', isLeftover: false },
    ] },
    { dateStr: '2046-03-06T00:00:00', mealPlanItems: [
      { name: 'hank chili', mealTypeName: 'Meal prep', sourceType: 'Recipe', isLeftover: true },
      { name: 'Mystery casserole', mealTypeName: null, sourceType: 'Recipe' },
      { name: 'Loretta Pie', mealTypeName: 'Dessert', sourceType: 'PantryItem' },
      { name: '', mealTypeName: 'Dinner' },
      'not a meal',
    ] },
    { dateStr: 'nonsense', mealPlanItems: [] },
  ],
  menus: [{ name: 'Easy week', mealPlanDays: [
    { dayStr: '1', mealPlanItems: [{ name: 'Hank Chili', mealTypeName: 'Dinner', sourceType: 'Recipe', servingsToPrepare: 3 }] },
    { dayStr: '3', mealPlanItems: [{ name: 'Soup of the day', mealTypeName: 'Meal prep', sourceType: 'PantryItem', notes: 'Any soup' }] },
    { dayStr: '9', mealPlanItems: [{ name: 'Too far', mealTypeName: 'Dinner', sourceType: 'PantryItem' }] },
  ] }, { name: 'Empty one', mealPlanDays: [] }],
  names: ['Oat milk', 'onion', 'Pickled beets', 'oat milk', '', null],
});

async function bringInChili() {
  return k.bringInRecipeFile({ sources: [{ name: 'Hank Chili', data: CHILI }] });
}

it('knows a MealBoard recipe by its shape, and nothing else', () => {
  expect(isMealBoardRecipe(CHILI)).toBe(true);
  expect(isMealBoardRecipe({ name: 'Plain', preparation: 'Stir.' })).toBe(true);
  expect(isMealBoardRecipe({ name: 'Paprika one', ingredients: '1 cup flour', directions: 'Stir.' })).toBe(false);
  expect(isMealBoardRecipe({ '@type': 'Recipe', name: 'Web one', recipeIngredient: ['1 egg'] })).toBe(false);
  expect(isMealBoardRecipe(null)).toBe(false);
});

it('reads a recipe: its lines, header, stars, nutrition, day, prep reminder and the aisle of each food', () => {
  const read = readRecipeFile({ sources: [{ name: 'Hank Chili', data: CHILI }] });
  expect(read.failed).toEqual([]);
  const input = read.recipes[0]!.input;
  expect(input).toMatchObject({
    title: 'Hank Chili', description: 'A pot for cold nights', source_url: 'Loretta', notes: 'Better the next day', servings: 6, prep_minutes: 15, cook_minutes: 60,
    steps_text: 'Brown the beef.\n\nAdd the beans and simmer.', tags: ['dinner', 'Slow'], rating: 4.5, nutrition: 'Calories: 410', added_on: '2024-09-06',
    ingredients_text: '# For the pot\n1 onion, diced\n1 lb ground beef\nsalt',
    prep: [{ words: 'Soak the beans', rule: 'night_before', at: '20:30', remind: true }],
    aisles: [{ name: 'onion', aisle: 'Produce' }, { name: 'ground beef', aisle: 'Meat' }],
  });
  // The whole recipe is kept as its original.
  expect(JSON.parse(input.original_text!)).toEqual(CHILI);
});

it('reads stars, prep reminders and dates forgivingly', () => {
  expect([mealBoardStars('4.5'), mealBoardStars('4.3'), mealBoardStars('0.0'), mealBoardStars(null), mealBoardStars('6'), mealBoardStars(3), mealBoardStars('lots')]).toEqual([4.5, 4.5, null, null, 5, 3, null]);
  // A reminder that is off still comes in, as a step that is shown and never sent; "on the day" is the morning of.
  const off = recipeFromMealBoard({ name: 'A', prepReminder: { enabled: false, message: 'Marinate', day: 'OnTheDay', hour: 7, minute: 5 } });
  expect(off.prep).toEqual([{ words: 'Marinate', rule: 'morning_of', at: '07:05', remind: false }]);
  expect(recipeFromMealBoard({ name: 'B', prepReminder: { enabled: true, message: '', day: 'OnTheDay' } }).prep).toEqual([]);
  expect(recipeFromMealBoard({ name: 'C', prepReminder: null, ingredients: null, categories: null, numServings: 'many', rating: null }))
    .toMatchObject({ prep: [], tags: [], servings: null, rating: null, ingredients_text: '', aisles: [] });
  // Dates are month first, or day first when any recipe in the file has a first number above 12.
  expect(mealBoardDay('09-06-2024 10:15:00', false)).toBe('2024-09-06');
  expect(mealBoardDay('09-06-2024 10:15:00', true)).toBe('2024-06-09');
  expect(mealBoardDay('31-02-2024', true)).toBeNull();
  expect(mealBoardDay(null, false)).toBeNull();
  const a = { name: 'A', ingredients: [], createdDate: '09-06-2024 10:15:00' };
  const b = { name: 'B', ingredients: [], createdDate: '25-12-2023 08:00:00' };
  expect([mealBoardDayFirst([a]), mealBoardDayFirst([a, b])]).toEqual([false, true]);
  const both = readRecipeFile({ sources: [{ name: 'A', data: a }, { name: 'B', data: b }] });
  expect(both.recipes.map((r) => r.input.added_on)).toEqual(['2024-06-09', '2023-12-25']);
});

it('one bad recipe does not stop the others', () => {
  const read = readRecipeFile({ sources: [{ name: 'good', data: CHILI }, { name: 'nameless', data: { name: '', ingredients: [], preparation: 'x' } }, { name: 'odd', data: { name: 'Odd', ingredients: [null, 7, { name: null }], preparation: null, rating: {} } }] });
  expect(read.recipes.map((r) => r.name)).toEqual(['Hank Chili', 'Odd']);
  expect(read.failed.map((f) => f.name)).toEqual(['nameless']);
});

it('keeps a recipe with its stars, nutrition, day added and prep reminder, and gives a food its aisle only when it has none', async () => {
  const earlier = await k.createRecipe({ title: 'Onion toast', ingredients_text: '1 onion' });
  const onion = (await k.listIngredients()).find((i) => i.name === 'onion')!;
  await k.updateIngredient(onion.id, { aisle: 'Vegetables' });
  expect(await bringInChili()).toMatchObject({ added: 1, failed: [] });
  const chili = (await k.listRecipes()).find((r) => r.title === 'Hank Chili')!;
  expect(chili).toMatchObject({ rating: 4.5, nutrition: 'Calories: 410' });
  const whole = await k.getRecipe(chili.id);
  expect(whole.created_at).toBe('2024-09-06T12:00:00+00:00');
  expect(whole.ingredients_text).toBe('# For the pot\n1 onion, diced\n1 lb ground beef\nsalt');
  expect((await prep(db, owner, clock).recipeSteps(chili.id)).map((s) => [s.words, s.rule, s.at, s.remind])).toEqual([['Soak the beans', 'night_before', '20:30', true]]);
  const aisles = Object.fromEntries((await k.listIngredients()).map((i) => [i.name, i.aisle]));
  expect(aisles).toMatchObject({ onion: 'Vegetables', 'ground beef': 'Meat' }); // the onion had an aisle; the beef had none
  expect(aisles.salt ?? null).toBeNull(); // no section: no aisle
  expect(earlier.id).toBeGreaterThan(0);
  // Again: nothing is added twice.
  expect(await bringInChili()).toMatchObject({ added: 0, already: 1 });
});

it('stars and nutrition are set or cleared by saving a recipe, and stars are checked', async () => {
  const made = await k.createRecipe({ title: 'Toast', ingredients_text: '2 slices bread', rating: 3.5, nutrition: '120 calories' });
  expect([made.rating, made.nutrition]).toEqual([3.5, '120 calories']);
  // Left out: they stay. null: they clear.
  expect((await k.updateRecipe(made.id, { title: 'Toast', ingredients_text: '2 slices bread' }))).toMatchObject({ rating: 3.5, nutrition: '120 calories' });
  expect((await k.updateRecipe(made.id, { title: 'Toast', ingredients_text: '2 slices bread', rating: null, nutrition: null }))).toMatchObject({ rating: null, nutrition: null });
  expect((await k.updateRecipe(made.id, { title: 'Toast', ingredients_text: '2 slices bread', rating: 5 })).rating).toBe(5);
  for (const bad of [0.3, 5.5, -1, 4.25]) await expect(k.createRecipe({ title: 'No', rating: bad })).rejects.toEqual(problem(400));
  // The day added counts only when a recipe is made.
  const dated = await k.createRecipe({ title: 'Old', added_on: '2020-02-29' });
  expect(dated.created_at.slice(0, 10)).toBe('2020-02-29');
  expect((await k.updateRecipe(dated.id, { title: 'Old', added_on: '2030-01-01' })).created_at.slice(0, 10)).toBe('2020-02-29');
  expect((await k.createRecipe({ title: 'Garbled', added_on: 'sometime' })).created_at.slice(0, 4)).toBe('2046');
});

it('reads the rest of the export: bad items skipped, menus kept to a week, sizes limited in plain words', () => {
  const rest = readMealBoardRest(REST());
  expect(rest.days.map((d) => [d.day, d.meals.length])).toEqual([['2046-03-04', 2], ['2046-03-06', 3]]);
  expect(rest.mealTypes).toEqual([{ name: 'Breakfast', time: '08:00' }, { name: 'Meal prep', time: '14:00' }, { name: 'Late bite', time: '21:30' }]);
  expect(rest.aisles).toEqual(['Produce', 'Meat', 'Dairy']);
  expect(rest.names).toEqual(['Oat milk', 'onion', 'Pickled beets']);
  expect(rest.menus.map((m) => [m.name, m.days.map((d) => d.weekday), m.left_out_days])).toEqual([['Easy week', [0, 2], 1], ['Empty one', [], 0]]);
  expect(rest.skipped).toBeGreaterThanOrEqual(4); // the nameless meal, the string, the odd day, the empty and null names
  expect(readMealBoardRest(null)).toMatchObject({ days: [], menus: [], names: [], aisles: [], mealTypes: [] });
  // The ingredients bank may be sent whole.
  expect(readMealBoardRest({ names: { names: ['Rye'], quantities: [], preps: [], aisles: [] } }).names).toEqual(['Rye']);
  expect([builtInMeal('Snacks'), builtInMeal(' DINNER '), builtInMeal('Dessert')]).toEqual(['snack', 'dinner', null]);
  const day = { dateStr: '2046-03-04T00:00:00', mealPlanItems: [] };
  expect(() => readMealBoardRest({ mealplans: Array.from({ length: 5001 }, () => day) })).toThrow(problem(400));
  expect(() => readMealBoardRest({ names: Array.from({ length: 10_001 }, (_, i) => `n${i}`) })).toThrow(problem(400));
  const crowded = { dateStr: '2046-03-04T00:00:00', mealPlanItems: Array.from({ length: 1000 }, (_, i) => ({ name: `m${i}` })) };
  expect(() => readMealBoardRest({ mealplans: Array.from({ length: 21 }, () => crowded) })).toThrow(problem(400));
  expect(() => readMealBoardRest({ names: Array.from({ length: 10_001 }, () => 'x') })).toThrow(/10,000/);
});

it('looks over what bringing it in does, keeps nothing, and says the same as doing it', async () => {
  await bringInChili();
  const looked = await k.lookOverMealBoard(REST());
  expect(await db.get('SELECT 1 AS n FROM meal_plan')).toBeUndefined();
  expect(await db.get('SELECT 1 AS n FROM meal_names')).toBeUndefined();
  expect(await db.get('SELECT 1 AS n FROM food_suggestions')).toBeUndefined();
  expect(await k.listTemplates()).toEqual([]);
  expect(looked).toMatchObject({
    meal_names: { added: 3, known: 0 }, days: 2, meals: 5, meals_added: 5, meals_already: 0, linked: 3, titled: 4, unlinked: 1, cooked: 1,
    weeks: { added: 1, already: 0, left_out_days: 1, not_added: 1 }, aisles: { count: 3, saved: true }, suggestions: { added: 2, known: 1 },
  });
  expect(await k.bringInMealBoard(REST())).toEqual(looked);
});

it('puts planned meals on the week: a recipe by name, a titled meal otherwise, own meal names, any time and leftovers', async () => {
  await bringInChili();
  await k.bringInMealBoard(REST());
  const names = await k.mealNames();
  expect(names.map((n) => [n.name, n.eat_time, n.meal])).toEqual([
    ['Breakfast', '08:00', 'breakfast'], ['Lunch', '12:00', 'lunch'], ['Dinner', '18:00', 'dinner'], ['Snack', '15:00', 'snack'],
    ['Meal prep', '14:00', 'snack'], ['Late bite', '21:30', 'dinner'], ['Dessert', '12:00', 'lunch'],
  ]);
  const week = await k.listPlan('2046-03-04', 3);
  const show = (m: (typeof week)[number]) => [m.day, m.meal_name ?? m.meal, m.any_time ? 'any' : '', m.recipe_title ?? m.title, m.leftover, m.note, m.servings, m.cooked_on];
  expect(week.map(show)).toEqual([
    ['2046-03-04', 'snack', '', 'Cheese and crackers', false, null, null, null], // 3 pm
    ['2046-03-04', 'dinner', '', 'Hank Chili', false, 'Double it', 4, '2046-03-04'], // a past recipe meal is cooked, so no one is asked to buy for it
    ['2046-03-06', 'Dessert', '', 'Loretta Pie', false, null, null, null], // 12:00
    ['2046-03-06', 'Meal prep', '', 'Hank Chili', true, null, null, null], // 14:00; today and after are not cooked
    ['2046-03-06', 'dinner', 'any', 'Mystery casserole', false, null, null, null], // any time comes last
  ]);
  // A recipe that is not kept becomes a titled meal and is counted; a recipe that is has the recipe, not a title.
  const mystery = week.find((m) => m.title === 'Mystery casserole')!;
  expect([mystery.recipe_id, mystery.meal]).toEqual([null, 'dinner']);
  expect(week.filter((m) => m.recipe_id !== null).every((m) => m.title === null)).toBe(true);
  // The grocery list never asks for a past meal's food, and a meal still to come is asked for.
  const needs = await k.planNeeds('2046-03-04', 3);
  expect(needs.lines.map((l) => l.name).sort()).toEqual(['ground beef', 'onion', 'salt']);
  const pastOnly = await k.planNeeds('2046-03-04', 1);
  expect(pastOnly.lines).toEqual([]);
});

it('bringing it in twice adds nothing, and what is kept is not overwritten', async () => {
  await bringInChili();
  const first = await k.bringInMealBoard(REST());
  expect(first.meals_added).toBe(5);
  const rows = async () => ({
    meals: (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM meal_plan'))!.n, names: (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM meal_names'))!.n,
    suggestions: (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM food_suggestions'))!.n, weeks: (await k.listTemplates()).length,
  });
  const before = await rows();
  // A different aisle order the second time does not replace the first.
  const again = REST();
  again.aisles = ['Bakery'];
  expect(await k.bringInMealBoard(again)).toMatchObject({
    meal_names: { added: 0, known: 3 }, meals_added: 0, meals_already: 5, weeks: { added: 0, already: 1, left_out_days: 1, not_added: 1 }, aisles: { count: 1, saved: false }, suggestions: { added: 0, known: 3 },
  });
  expect(await rows()).toEqual(before);
  expect(before).toEqual({ meals: 5, names: 3, suggestions: 2, weeks: 1 });
  expect((await shopping(db, owner, clock).summary()).aisle_order).toEqual(['Produce', 'Meat', 'Dairy']);
});

it('keeps menus as week templates, with their meal names, and uses them again', async () => {
  await bringInChili();
  await k.bringInMealBoard(REST());
  const weeks = await k.listTemplates();
  expect(weeks.map((w) => w.name)).toEqual(['Easy week']);
  expect(weeks[0]!.meals.map((m) => [m.weekday, m.meal, m.meal_name ?? null, m.recipe_title ?? m.title, m.servings, m.note ?? null])).toEqual([
    [0, 'dinner', null, 'Hank Chili', 3, null],
    [2, 'snack', 'Meal prep', 'Soup of the day', null, 'Any soup'],
  ]);
  const used = await k.useTemplate(weeks[0]!.id, '2046-03-10');
  expect(used).toMatchObject({ added: 2, already: 0 });
  const placed = await k.listPlan('2046-03-10', 7);
  expect(placed.map((m) => [m.day, m.meal_name ?? m.meal, m.recipe_title ?? m.title, m.note])).toEqual([
    ['2046-03-10', 'dinner', 'Hank Chili', null], ['2046-03-12', 'Meal prep', 'Soup of the day', 'Any soup'],
  ]);
  expect((await k.useTemplate(weeks[0]!.id, '2046-03-10')).already).toBe(2);
});

it('the grocery list follows the aisle order you brought, unless the store has its own', async () => {
  await k.bringInMealBoard(REST());
  const shop = shopping(db, owner, clock);
  expect(await shop.summary()).toMatchObject({ aisle_order: ['Produce', 'Meat', 'Dairy'], aisle_order_from: 'yours' });
  const store = (await shop.addStore({ name: 'Corner Market' })).find((s) => s.name === 'Corner Market')!;
  await shop.setStore('Corner Market');
  expect(await shop.summary()).toMatchObject({ aisle_order: ['Produce', 'Meat', 'Dairy'], aisle_order_from: 'yours' });
  await shop.setAisles(store.id, ['Dairy', 'Produce']);
  expect(await shop.summary()).toMatchObject({ aisle_order: ['Dairy', 'Produce'], aisle_order_from: 'store' });
});

it('offers names while typing: your foods first, then what came in, at most 12, and a name that becomes a food stops being offered', async () => {
  await k.createRecipe({ title: 'Oat bars', ingredients_text: '1 cup oats\n1 cup rolled oats' });
  await k.bringInMealBoard({ names: ['Oatmeal', 'Boat shoes', 'Pickled beets', 'Oats', 'Wheat flour', ...Array.from({ length: 20 }, (_, i) => `Oaty thing ${i}`)] });
  const found = await k.suggestFoods('oat');
  expect(found).toHaveLength(12);
  const kindsInOrder = found.map((f) => f.kind);
  expect(kindsInOrder[0]).toBe('food'); // the foods of a recipe come first
  expect(kindsInOrder).toEqual([...kindsInOrder].sort((a, b) => (a === b ? 0 : a === 'food' ? -1 : 1)));
  // A name that only contains the words is found too.
  const kinds = (await k.suggestFoods('oatm')).map((f) => f.name);
  expect(kinds).toEqual(['Oatmeal']);
  expect((await k.suggestFoods('boat')).map((f) => f.name)).toEqual(['Boat shoes']);
  expect(await k.suggestFoods('')).toEqual([]);
  expect(await k.suggestFoods('zzz')).toEqual([]);
  const beets = await k.suggestFoods('beet');
  expect(beets).toEqual([{ name: 'Pickled beets', kind: 'suggestion' }]);
  // Using it in a recipe makes it a food, and the suggestion goes.
  await k.createRecipe({ title: 'Salad', ingredients_text: '1 jar pickled beets' });
  expect((await k.suggestFoods('beet')).map((f) => f.kind)).toEqual(['food']);
  expect(await db.get("SELECT 1 AS n FROM food_suggestions WHERE name = 'Pickled beets'")).toBeUndefined();
  // A name that a food has is not offered a second time as a suggestion.
  expect((await k.bringInMealBoard({ names: ['pickled beets'] })).suggestions).toEqual({ added: 0, known: 1 });
});

it('keeps your own meal names, moves a meal, and a meal keeps its place when its name goes', async () => {
  await expect(k.addMealName({ name: 'Lunch', eat_time: '12:00' })).rejects.toEqual(problem(409));
  await expect(k.addMealName({ name: '', eat_time: '12:00' })).rejects.toEqual(problem(400));
  await expect(k.addMealName({ name: 'Brunch', eat_time: '9am' })).rejects.toEqual(problem(400));
  const list = await k.addMealName({ name: 'Meal prep', eat_time: '15:30' });
  const prepName = list.find((n) => n.name === 'Meal prep')!;
  await expect(k.addMealName({ name: 'MEAL PREP', eat_time: '10:00' })).rejects.toEqual(problem(409));
  const meal = await k.addPlan({ day: '2046-03-06', title: 'Charlie lunches', meal_name_id: prepName.id, note: 'For the week' });
  expect([meal.meal, meal.meal_name, meal.any_time, meal.note]).toEqual(['snack', 'Meal prep', false, 'For the week']);
  // Moving the name's time moves the built-in meal it sits under.
  await k.updateMealName(prepName.id!, { eat_time: '19:00' });
  expect((await k.listPlan('2046-03-06', 1))[0]).toMatchObject({ meal: 'dinner', meal_name: 'Meal prep' });
  // Changing a meal: to any time, to a built-in meal, a note, leftovers, a day.
  expect(await k.updatePlan(meal.id, { any_time: true })).toMatchObject({ any_time: true, meal_name: null, meal: 'dinner' });
  expect(await k.updatePlan(meal.id, { meal: 'lunch' })).toMatchObject({ any_time: false, meal: 'lunch', meal_name: null });
  expect(await k.updatePlan(meal.id, { meal_name_id: prepName.id, leftover: true, note: null, day: '2046-03-07' })).toMatchObject({ meal_name: 'Meal prep', leftover: true, note: null, day: '2046-03-07' });
  expect(await k.updatePlan(meal.id, { title: 'Hank lunches', servings: 3 })).toMatchObject({ title: 'Hank lunches', servings: 3, day: '2046-03-07' });
  await expect(k.updatePlan(meal.id, { meal: 'brunch' })).rejects.toEqual(problem(400));
  await expect(k.updatePlan(meal.id, { meal_name_id: 9999 })).rejects.toEqual(problem(404));
  await expect(k.updatePlan(9999, { note: 'x' })).rejects.toEqual(problem(404));
  // Copies and saved weeks carry the name, any time, leftovers and the note.
  await k.updatePlan(meal.id, { day: '2046-03-06', note: 'Pack it' });
  const other = await k.addPlan({ day: '2046-03-06', title: 'Loretta snack', any_time: true });
  await k.copyWeek('2046-03-05', '2046-03-12');
  const copied = await k.listPlan('2046-03-12', 7);
  expect(copied.map((m) => [m.title, m.meal_name, m.any_time, m.leftover, m.note])).toEqual([['Hank lunches', 'Meal prep', false, true, 'Pack it'], ['Loretta snack', null, true, false, null]]);
  expect((await k.copyWeek('2046-03-05', '2046-03-12')).already).toBe(2); // not added twice
  await k.saveTemplate('2046-03-05', 'Our week');
  // Take the name away: its meals stay, as the built-in meal they sat under.
  const left = await k.deleteMealName(prepName.id!);
  expect(left.map((n) => n.name)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snack']);
  expect((await k.listPlan('2046-03-06', 1)).find((m) => m.id === meal.id)).toMatchObject({ meal: 'dinner', meal_name: null, meal_name_id: null, title: 'Hank lunches' });
  // A saved week finds a name again by its words; with the name gone the meal is the built-in one.
  const week = (await k.listTemplates())[0]!;
  await k.useTemplate(week.id, '2046-03-19');
  expect((await k.listPlan('2046-03-19', 7)).map((m) => [m.title, m.meal, m.meal_name, m.any_time])).toEqual([['Hank lunches', 'dinner', null, false], ['Loretta snack', 'dinner', null, true]]);
  expect(other.any_time).toBe(true);
});

it('a week saved before own meal names, any time and notes still works', async () => {
  const soup = await k.createRecipe({ title: 'Soup', ingredients_text: '1 onion' });
  await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'week_templates', ?)", [owner, JSON.stringify([
    { id: 1, name: 'Old week', meals: [{ weekday: 1, meal: 'lunch', recipe_id: soup.id, recipe_title: 'Soup', title: null, servings: null }, { weekday: 2, meal: 'dinner', recipe_id: null, recipe_title: null, title: 'Takeout', servings: 2 }] },
  ])]);
  expect((await k.useTemplate(1, '2046-03-05'))).toMatchObject({ added: 2 });
  expect((await k.listPlan('2046-03-05', 7)).map((m) => [m.day, m.meal, m.meal_name, m.any_time, m.leftover, m.note])).toEqual([
    ['2046-03-06', 'lunch', null, false, false, null], ['2046-03-07', 'dinner', null, false, false, null],
  ]);
});

it('one person\'s meal names are not another\'s, and a kid\'s sign-in cannot reach another adult\'s', async () => {
  await k.addMealName({ name: 'Meal prep', eat_time: '14:00' });
  const second = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('second', 'x', 'adult', 'now')")).lastId;
  // Adults share the kitchen: the other adult sees the name, and can use it on a meal.
  const theirs = kitchen(db, second, clock);
  const id = (await theirs.mealNames()).find((n) => n.name === 'Meal prep')!.id!;
  expect((await theirs.addPlan({ day: '2046-03-06', title: 'Soup', meal_name_id: id })).meal_name).toBe('Meal prep');
  // But only the one who made a name changes or removes it.
  await expect(theirs.updateMealName(id, { name: 'Mine now' })).rejects.toEqual(problem(404));
  expect((await theirs.deleteMealName(id)).some((n) => n.name === 'Meal prep')).toBe(true);
  const kid = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('kid', 'x', 'kid', 'now')")).lastId;
  expect((await kitchen(db, kid, clock).mealNames()).map((n) => n.name)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snack']);
  await expect(kitchen(db, kid, clock).addPlan({ day: '2046-03-06', title: 'Nope', meal_name_id: id })).rejects.toEqual(problem(404));
});
