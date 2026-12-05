/**
 * Linked ingredients: a recipe line, a pantry item and a grocery line that mean the same food are one ingredient,
 * however each was worded. Nothing is guessed: near names are asked about once and the answer is remembered.
 * Amounts in different kinds of unit compare where the food has a measure, and say "about" when they do.
 */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

const MONDAY = '2046-03-05';

let db: Db;
let k: Kitchen;

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  const owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('owner', 'x', 'adult', 'now')")).lastId;
  k = kitchen(db, owner);
});

const recipe = (title: string, ingredients_text: string, servings = 4) => k.createRecipe({ title, servings, ingredients_text, steps_text: 'Cook it.' });
const plan = (recipe_id: number, day = MONDAY) => k.addPlan({ day, recipe_id });
const idOf = async (name: string) => (await k.listIngredients()).find((i) => i.name.toLowerCase() === name)!.id;
const needOf = async (name: string) => (await k.planNeeds(MONDAY)).lines.find((line) => line.name.toLowerCase() === name)!;
const pantryOf = async (name: string) => (await k.listPantry()).items.find((item) => item.name.toLowerCase() === name)!;
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

// ---------- one food, however it is worded ----------

it('describing words do not make a new food', async () => {
  await k.savePantry({ name: 'Eggs', quantity: 12 });
  await plan((await recipe('Omelet', '2 large eggs, beaten\n1 tbsp melted butter')).id);
  await plan((await recipe('Cake', '3 eggs\n1/2 cup butter, softened')).id);
  const names = (await k.listIngredients()).map((i) => i.name.toLowerCase()).sort();
  expect(names).toEqual(['butter', 'eggs']);
  const eggs = await needOf('eggs');
  expect(eggs).toMatchObject({ need: '5', have: '12', group: 'have', why: 'enough', recipes: ['Omelet', 'Cake'] });
  // What the shopper needs to know about it rides along as a note.
  expect(eggs.note).toContain('large');
  expect((await needOf('butter')).note).toBeNull();
});

it('unsalted butter is a sort of butter: asked about, not joined', async () => {
  await k.savePantry({ name: 'butter', quantity: 1, unit: 'lb' });
  await plan((await recipe('Cookies', '1 cup unsalted butter')).id);
  expect(await needOf('unsalted butter')).toMatchObject({ group: 'unsure', why: 'maybe', maybe: { name: 'butter' } });
});

it('two names for one food are one ingredient', async () => {
  await k.savePantry({ name: 'green onions', quantity: 6 });
  await plan((await recipe('Soup', '2 scallions, sliced')).id);
  expect((await k.listIngredients()).map((i) => i.name)).toEqual(['green onions']);
  expect(await needOf('green onions')).toMatchObject({ group: 'have', have: '6' });
});

it('a sort of a food is asked about, never joined by guessing', async () => {
  await k.savePantry({ name: 'onions', quantity: 3 });
  await plan((await recipe('Salad', '1 red onion, sliced')).id);
  expect((await k.listIngredients()).map((i) => i.name).sort()).toEqual(['onions', 'red onion']);
  const before = await needOf('red onion');
  expect(before).toMatchObject({ group: 'unsure', why: 'maybe', maybe: { name: 'onions', have: '3' } });
  // Until the person says, it is bought: running out is worse than one onion too many.
  expect((await k.groceryFromPlan(MONDAY)).items.map((item) => item.label)).toEqual(['red onion']);

  const alikes = await k.lookAlikes();
  expect(alikes).toHaveLength(1);
  expect(alikes[0]).toMatchObject({ kind: 'maybe', from: { name: 'red onion' }, into: { name: 'onions' } });
});

it('"same" joins the two and remembers the name', async () => {
  await k.savePantry({ name: 'onions', quantity: 3 });
  await plan((await recipe('Salad', '1 red onion, sliced')).id);
  const [pair] = await k.lookAlikes();
  const joined = await k.sayIsSame(pair!.from.id, pair!.into.id);
  expect(joined.unadded).toBeNull();
  expect(joined.food).toMatchObject({ name: 'onions', recipes: 1, in_pantry: true });
  expect(joined.food.other_names.map((n) => n.name)).toEqual(['red onion']);
  expect((await k.listIngredients()).map((i) => i.name)).toEqual(['onions']);
  expect(await needOf('onions')).toMatchObject({ group: 'have', note: 'red onion' });
  expect(await k.lookAlikes()).toEqual([]);

  // Said once, it holds for the next recipe too.
  const next = await recipe('Tacos', '2 red onions');
  expect(next.ingredients[0]!.ingredient).toBe('onions');
});

it('"keep apart" is remembered and never asked again', async () => {
  await k.savePantry({ name: 'onions', quantity: 3 });
  await plan((await recipe('Salad', '1 red onion, sliced')).id);
  const [pair] = await k.lookAlikes();
  await k.sayIsApart(pair!.from.id, pair!.into.id);
  expect(await k.lookAlikes()).toEqual([]);
  expect(await needOf('red onion')).toMatchObject({ group: 'buy', why: 'not_kept', maybe: null });
});

it('a name can be taught, and taken away again', async () => {
  await plan((await recipe('Chili', '1 lb ground beef')).id);
  const beef = await idOf('ground beef');
  const food = await k.addName(beef, 'Mince');
  expect(food.other_names.map((n) => n.name)).toEqual(['Mince']);
  const pie = await recipe('Pie', '2 lb mince');
  expect(pie.ingredients[0]!.ingredient).toBe('ground beef');

  // A name that is already an ingredient of its own can't be taught: the two are joined instead.
  await recipe('Stew', '1 turnip');
  await expect(k.addName(beef, 'turnip')).rejects.toEqual(problem(409));

  const after = await k.forgetName(food.other_names[0]!.id);
  expect(after.other_names).toEqual([]);
  expect((await k.getRecipe(pie.id)).ingredients[0]!.ingredient).toBe('mince');
});

it('renaming an ingredient keeps the old name working', async () => {
  const soup = await recipe('Soup', '1 onion');
  const onion = await idOf('onion');
  await k.updateIngredient(onion, { name: 'yellow onion' });
  expect((await k.getRecipe(soup.id)).ingredients[0]!.ingredient).toBe('yellow onion');
  expect((await recipe('Stew', '2 onions')).ingredients[0]!.ingredient).toBe('yellow onion');
  expect((await k.listIngredients())).toHaveLength(1);
});

it('a pasted list sees the same food said two ways', async () => {
  const look = await k.lookOverGroceries('large eggs\n1 dozen eggs\nmilk');
  expect(look.lines.map((line) => line.already)).toEqual([false, true, false]);
  const added = await k.addGroceries(['large eggs', '1 dozen eggs', 'milk']);
  expect(added).toMatchObject({ added: 2, already: 1 });
  expect(added.items.map((item) => item.label).sort()).toEqual(['large eggs', 'milk']);
});

// ---------- cups against pounds ----------

it('cups of flour are set against pounds in the pantry, and say "about"', async () => {
  await k.savePantry({ name: 'flour', quantity: 5, unit: 'lb' });
  await plan((await recipe('Bread', '4 cups all-purpose flour')).id);
  expect(await needOf('flour')).toMatchObject({ need: '4 cups', have: '5 lb', group: 'have', why: 'enough', about: true });

  await k.savePantry({ name: 'flour', quantity: 0.5, unit: 'lb' });
  const short = await needOf('flour');
  // Half a pound is about 1.9 cups, so about 2.1 are missing: rounded up, never down.
  expect(short).toMatchObject({ group: 'buy', why: 'short', about: true, quantity: 2.25, unit: 'cup' });
  expect(short.amount).toBe('about 2 1/4 cups');
});

it("the person's own measure comes before the starter one, and a food with none stays unsure", async () => {
  await k.savePantry({ name: 'ricotta', quantity: 500, unit: 'g' });
  await plan((await recipe('Shells', '2 cups ricotta')).id);
  expect(await needOf('ricotta')).toMatchObject({ group: 'unsure', why: 'units' });

  const ricotta = await idOf('ricotta');
  const food = await k.saveMeasure(ricotta, { unit: 'cup', quantity: 250, equals_unit: 'g' });
  expect(food.measures).toEqual([expect.objectContaining({ text: '1 cup is about 250 g', yours: true })]);
  expect(await needOf('ricotta')).toMatchObject({ group: 'have', why: 'enough', about: true });
  await expect(k.saveMeasure(ricotta, { unit: 'cup', quantity: 16, equals_unit: 'tbsp' })).rejects.toEqual(problem(400));

  await k.deleteMeasure(food.measures[0]!.id!);
  expect(await needOf('ricotta')).toMatchObject({ group: 'unsure', why: 'units' });
});

// ---------- things that are never shopped for ----------

it('water is never bought, and a staple is left alone until it runs out', async () => {
  await plan((await recipe('Rice', '2 cups water\n1 tsp salt\n1 cup rice')).id);
  expect(await needOf('water')).toMatchObject({ group: 'have', why: 'never' });
  const salt = await idOf('salt');
  expect((await k.setBuying(salt, { staple: true })).staple).toBe(true);
  expect(await needOf('salt')).toMatchObject({ group: 'have', why: 'staple' });
  expect((await k.groceryFromPlan(MONDAY)).items.map((item) => item.label)).toEqual(['rice']);

  await k.savePantry({ name: 'salt', quantity: 0 });
  expect(await needOf('salt')).toMatchObject({ group: 'buy', why: 'out' });
});

it('the list takes what the person decided in the look', async () => {
  await k.savePantry({ name: 'eggs', quantity: 12 });
  await plan((await recipe('Cake', '3 eggs\n2 cups sugar\n1 cup milk')).id);
  const [eggs, sugar] = [await idOf('eggs'), await idOf('sugar')];
  const made = await k.groceryFromPlan(MONDAY, 7, { leave: [sugar], add: [eggs] });
  expect(made.items.map((item) => `${item.amount} ${item.label}`).sort()).toEqual(['1 cup milk', '3 eggs']);
});

// ---------- cooking ----------

it('cooking shows what comes out first, takes it, and can be undone', async () => {
  await k.savePantry({ name: 'flour', quantity: 5, unit: 'lb' });
  await k.savePantry({ name: 'eggs', quantity: 12 });
  await k.savePantry({ name: 'salt' });
  const cake = await recipe('Cake', '2 cups flour\n2 large eggs\n1 egg, for the glaze\nsalt to taste\n1 cup milk');

  // Any recipe can be cooked, planned or not.
  const look = await k.cookPreview({ recipe_id: cake.id });
  expect(look.lines.map((line) => [line.name, line.why])).toEqual([['flour', null], ['eggs', null], ['salt', 'no_amount'], ['milk', 'not_kept']]);
  expect(look.lines[1]).toMatchObject({ uses: '3', have: '12', take: 3, takes: '3', left: '9', about: false, short: false });
  expect(look.lines[0]).toMatchObject({ uses: '2 cups', have: '5 lb', about: true, unit: 'lb' });
  expect(look.lines[0]!.take).toBeCloseTo(0.529, 2);
  expect((await pantryOf('eggs')).quantity).toBe(12);

  const done = await k.cook({ recipe_id: cake.id });
  expect(done.check_by_hand).toEqual([]);
  expect(done.taken.map((t) => t.name)).toEqual(['flour', 'eggs']);
  expect(await pantryOf('eggs')).toMatchObject({ quantity: 9, about: false });
  expect(await pantryOf('flour')).toMatchObject({ about: true, amount: 'about 4 1/2 lb' });

  expect(await k.undoCook({ taken: done.taken })).toEqual({ undone: true, not_put_back: [] });
  expect(await pantryOf('eggs')).toMatchObject({ quantity: 12 });
  expect(await pantryOf('flour')).toMatchObject({ quantity: 5, about: false, amount: '5 lb' });
});

it('cooking a planned meal marks it, takes what the person changed, and undo unmarks it', async () => {
  await k.savePantry({ name: 'eggs', quantity: 12 });
  const meal = await plan((await recipe('Omelet', '2 eggs', 1)).id);
  const eggs = await idOf('eggs');
  // Double the servings, then say one more went in.
  expect((await k.cookPreview({ meal_id: meal.id, servings: 2 })).lines[0]).toMatchObject({ uses: '4', take: 4 });
  const done = await k.cook({ meal_id: meal.id, servings: 2, takes: [{ ingredient_id: eggs, quantity: 5 }] });
  expect((await pantryOf('eggs')).quantity).toBe(7);
  expect((await k.listPlan(MONDAY))[0]!.cooked_on).not.toBeNull();
  await expect(k.cook({ meal_id: meal.id })).rejects.toEqual(problem(409));

  await k.undoCook({ meal_id: meal.id, taken: done.taken });
  expect((await pantryOf('eggs')).quantity).toBe(12);
  expect((await k.listPlan(MONDAY))[0]!.cooked_on).toBeNull();
});

it('cooking more than there is empties the pantry and says so', async () => {
  await k.savePantry({ name: 'eggs', quantity: 2 });
  const cake = await recipe('Cake', '3 eggs');
  expect((await k.cookPreview({ recipe_id: cake.id })).lines[0]).toMatchObject({ take: 2, left: '0', short: true });
  await k.cook({ recipe_id: cake.id });
  expect((await pantryOf('eggs')).quantity).toBe(0);
});

// ---------- putting away what was bought ----------

it('ticking off puts away whole packages when the usual size is known', async () => {
  await plan((await recipe('Bread', '4 cups flour\n3 eggs')).id);
  await db.run("UPDATE ingredients SET usual_size_quantity = 5, usual_size_unit = 'lb' WHERE name = 'flour'");
  await db.run("UPDATE ingredients SET usual_size_quantity = 12 WHERE name = 'eggs'");
  const list = (await k.groceryFromPlan(MONDAY)).items;
  const flour = await k.checkOff(list.find((item) => item.label === 'flour')!.id, { done: true });
  expect(flour.put_away).toMatchObject({ name: 'flour', added: '5 lb', now: '5 lb' });
  const eggs = await k.checkOff(list.find((item) => item.label === 'eggs')!.id, { done: true });
  expect(eggs.put_away).toMatchObject({ added: '12', now: '12' });
});

it('what the person says was bought wins, and with no usual size it is what the line says', async () => {
  await plan((await recipe('Bread', '4 cups flour\n3 eggs')).id);
  const list = (await k.groceryFromPlan(MONDAY)).items;
  const flour = await k.checkOff(list.find((item) => item.label === 'flour')!.id, { done: true, bought: { quantity: 2, unit: 'lb' } });
  expect(flour.put_away).toMatchObject({ added: '2 lb', now: '2 lb' });
  const eggs = await k.checkOff(list.find((item) => item.label === 'eggs')!.id, { done: true });
  expect(eggs.put_away).toMatchObject({ added: '3', now: '3' });
  expect((await k.checkOff(list[0]!.id, { done: false })).put_away).toBeNull();
});
