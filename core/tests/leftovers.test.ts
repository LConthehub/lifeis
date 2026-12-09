/** Leftovers: 3 days by default, closing, the plan, and counting as a pantry food that recipes see and cooking uses up. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { reminders } from '../src/reminders.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let k: Kitchen;
let day = new Date(2046, 2, 5, 10, 0, 0);
const clock = Object.assign(() => day, { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('charlie', 'x', 'adult', 'now')")).lastId;
  day = new Date(2046, 2, 5, 10, 0, 0);
  k = kitchen(db, owner, clock);
});

it('a leftover keeps 3 days unless it is told otherwise, and can be changed', async () => {
  const chili = await k.addLeftover({ label: 'Chili', portions: 4 });
  expect([chili.made_on, chili.eat_by, chili.days_left, chili.as_food, chili.pantry_id]).toEqual(['2046-03-05', '2046-03-08', 3, false, null]);
  const fish = await k.addLeftover({ label: 'Salmon', keep_days: 2 });
  expect(fish.eat_by).toBe('2046-03-07');
  const soup = await k.addLeftover({ label: 'Frozen soup', eat_by: '2046-06-01' });
  expect(soup.days_left).toBe(88);
  expect((await k.listLeftovers()).map((l) => l.label)).toEqual(['Salmon', 'Chili', 'Frozen soup']); // soonest last day first
  const longer = await k.changeLeftover(chili.id, { keep_days: 4, label: 'Beef chili' });
  expect([longer.label, longer.eat_by]).toEqual(['Beef chili', '2046-03-09']);
  await expect(k.addLeftover({ label: '', recipe_id: null })).rejects.toEqual(problem(400));
  await expect(k.addLeftover({ label: 'x', keep_days: -1 })).rejects.toEqual(problem(400));
  await expect(k.changeLeftover(99999, { label: 'x' })).rejects.toEqual(problem(404));
});

it('after cooking, the label is the recipe title; closing it takes it off the list; delete removes it', async () => {
  const recipe = await k.createRecipe({ title: 'Lentil soup', ingredients_text: '1 cup lentils' });
  const saved = await k.addLeftover({ recipe_id: recipe.id });
  expect([saved.label, saved.recipe_title]).toEqual(['Lentil soup', 'Lentil soup']);
  const tossed = await k.closeLeftover(saved.id, 'tossed');
  expect([tossed.outcome, tossed.closed_on]).toEqual(['tossed', '2046-03-05']);
  expect(await k.listLeftovers()).toEqual([]);
  await expect(k.closeLeftover(saved.id, 'burned')).rejects.toEqual(problem(400));
  const other = await k.addLeftover({ label: 'Rice' });
  await k.deleteLeftover(other.id);
  expect(await k.listLeftovers()).toEqual([]);
  expect(await db.get('SELECT 1 AS x FROM leftovers WHERE id = ?', [other.id])).toBeUndefined();
});

it('eat soon: the last day and the day before, and a line in the morning on the last day only', async () => {
  await k.addLeftover({ label: 'Chili' });
  await k.addLeftover({ label: 'Salmon', keep_days: 1 });
  expect(await k.eatSoon(1)).toEqual([{ id: expect.any(Number), label: 'Salmon', days_left: 1 }]);
  day = new Date(2046, 2, 6, 7, 0, 0);
  const later = Object.assign(() => day, { today: () => '2046-03-06' });
  const kLater = kitchen(db, owner, later);
  expect((await kLater.eatSoon(1)).map((l) => [l.label, l.days_left])).toEqual([['Salmon', 0]]);
  const lines = (await reminders(db, owner, later).digest()).lines.map((l) => l.title);
  expect(lines).toContain('Eat the salmon today');
  expect(lines.filter((t) => t.startsWith('Eat the'))).toHaveLength(1); // the chili has 2 days left: not yet
});

it('a leftover on the plan: eating that planned meal closes it as eaten, and undoing opens it again', async () => {
  const chili = await k.addLeftover({ label: 'Chili' });
  const meal = await k.addPlan({ day: '2046-03-06', meal: 'dinner', leftover_id: chili.id });
  expect([meal.title, meal.leftover, meal.leftover_id]).toEqual(['Chili', true, chili.id]);
  expect((await k.listLeftovers())[0]!.planned_on).toBe('2046-03-06');
  await expect(k.addPlan({ day: '2046-03-06', leftover_id: 99999 })).rejects.toEqual(problem(404));
  await k.cooked(meal.id);
  expect(await k.listLeftovers()).toEqual([]);
  expect((await db.get<{ outcome: string }>('SELECT outcome FROM leftovers WHERE id = ?', [chili.id]))!.outcome).toBe('eaten');
  await k.undoCook({ meal_id: meal.id, taken: [] });
  expect((await k.listLeftovers()).map((l) => l.label)).toEqual(['Chili']);
  // A closed leftover cannot be put on a night.
  await k.closeLeftover(chili.id, 'tossed');
  await expect(k.addPlan({ day: '2046-03-07', leftover_id: chili.id })).rejects.toEqual(problem(409));
});

it('a leftover that counts as a food is a pantry row in the fridge, seen by a recipe, and closes as used when used up', async () => {
  const stirFry = await k.createRecipe({ title: 'Chicken fried rice', ingredients_text: '2 cups cooked chicken\n1 cup rice' });
  expect((await k.canMake(stirFry.id)).missing).toEqual(['cooked chicken', 'rice']);
  const saved = await k.addLeftover({ label: 'Roast chicken', as_food: true, food_name: 'cooked chicken', food_quantity: 3, food_unit: 'cup' });
  expect([saved.as_food, saved.food_name, saved.place?.endsWith('Fridge'), saved.eat_by]).toEqual([true, 'cooked chicken', true, '2046-03-08']);
  const row = (await k.listPantry()).items.find((i) => i.name === 'cooked chicken')!;
  expect([row.id, row.quantity, row.expires_on, row.place?.endsWith('Fridge')]).toEqual([saved.pantry_id, 3, '2046-03-08', true]);
  expect((await k.canMake(stirFry.id)).missing).toEqual(['rice']);
  // Cooking the recipe uses 2 of the 3 cups: it stays, with 1 left.
  await k.cook({ recipe_id: stirFry.id });
  expect((await k.listLeftovers()).map((l) => l.label)).toEqual(['Roast chicken']);
  expect((await k.listPantry()).items.find((i) => i.name === 'cooked chicken')!.quantity).toBe(1);
  // Used up by hand (the amount set to 0): the leftover closes as used.
  await k.savePantry({ name: 'cooked chicken', quantity: 0, unit: 'cup' });
  expect(await k.listLeftovers()).toEqual([]);
  expect((await db.get<{ outcome: string }>('SELECT outcome FROM leftovers WHERE id = ?', [saved.id]))!.outcome).toBe('used');
});

it('deleting the pantry row closes the leftover as used; eating or tossing one takes its food out', async () => {
  const a = await k.addLeftover({ label: 'Pulled pork', as_food: true, food_name: 'cooked pork', food_quantity: 2, food_unit: 'lb' });
  await k.deletePantry(a.pantry_id!);
  expect(await k.listLeftovers()).toEqual([]);
  expect((await db.get<{ outcome: string; pantry_id: number | null }>('SELECT outcome, pantry_id FROM leftovers WHERE id = ?', [a.id]))).toEqual({ outcome: 'used', pantry_id: null });

  const b = await k.addLeftover({ label: 'Rice', as_food: true, food_name: 'cooked rice', food_quantity: 4, food_unit: 'cup' });
  await k.closeLeftover(b.id, 'eaten');
  expect((await k.listPantry()).items.find((i) => i.name === 'cooked rice')!.quantity).toBe(0);
  await expect(k.addLeftover({ label: 'x', as_food: true, food_name: ' ' })).rejects.toEqual(problem(400));
});

it('a leftover saved again as the same food after it was used up starts fresh, not held to the old day', async () => {
  const a = await k.addLeftover({ label: 'Chicken', as_food: true, food_name: 'cooked chicken', food_quantity: 1, food_unit: 'cup', keep_days: 0 });
  await k.closeLeftover(a.id, 'eaten');
  day = new Date(2046, 2, 10, 10, 0, 0);
  const later = Object.assign(() => day, { today: () => '2046-03-10' });
  const kLater = kitchen(db, owner, later);
  const b = await kLater.addLeftover({ label: 'Chicken', as_food: true, food_name: 'cooked chicken', food_quantity: 2, food_unit: 'cup' });
  const row = (await kLater.listPantry()).items.find((i) => i.name === 'cooked chicken')!;
  expect([row.quantity, row.expires_on, b.eat_by]).toEqual([2, '2046-03-13', '2046-03-13']);
});
