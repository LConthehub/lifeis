/** The quick buttons: which of Shop, Cook and the open project a person gets, and what each opens. */
import { beforeEach, expect, it } from 'vitest';
import { cookingMode } from '../src/cookingMode.ts';
import type { Db } from '../src/db.ts';
import { features } from '../src/features.ts';
import { kitchen } from '../src/kitchen.ts';
import { life } from '../src/life.ts';
import { migrate } from '../src/migrations.ts';
import { nextTrip } from '../src/nextTrip.ts';
import { projects } from '../src/projects.ts';
import { quick } from '../src/quick.ts';
import { search } from '../src/search.ts';
import { memoryDb } from './memoryDb.ts';

type Ways = { dishesToCook: (q: unknown, hour: number) => { recipeId: number; servings: number | null; mealPlanId: number | null }[] };
type Finder = { findOnList: <T>(lines: T[], typed: string) => T[] };
let db: Db;
let owner: number;
let now = new Date(2046, 2, 5, 17, 0, 0);
const clock = () => now;
const TODAY = '2046-03-05';

const person = async (name: string, kind = 'adult') => (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES (?, 'x', ?, 'now')", [name, kind])).lastId;
const recipe = async (title: string) => (await kitchen(db, owner, clock).createRecipe({ title, servings: 2, ingredients_text: '1 cup rice', steps_text: 'Cook it.' })).id;

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  now = new Date(2046, 2, 5, 17, 0, 0);
  owner = await person('owner');
});

it('an empty home has Shop and Cook, and nothing open', async () => {
  expect(await quick(db, owner, clock)).toEqual({ shop: true, cook: true, cooking: null, meals: [], project: null });
});

it('the open project is the one being worked on that was touched last; a planned, paused or finished one is not open', async () => {
  const api = projects(db, owner, clock);
  await api.createProject({ name: 'A quilt', status: 'planned' });
  await api.createProject({ name: 'Shelves', status: 'paused' });
  expect((await quick(db, owner, clock)).project).toBeNull();
  const fan = await api.createProject({ name: 'Fix the fan', activity: 'Home repair', status: 'active' });
  now = new Date(2046, 2, 5, 18, 0, 0);
  const sink = await api.createProject({ name: 'Sink', status: 'active' });
  expect((await quick(db, owner, clock)).project).toEqual({ id: sink.id, name: 'Sink', activity: null });
  now = new Date(2046, 2, 5, 19, 0, 0);
  await api.addStep(fan.id, 'Order the belt');
  expect((await quick(db, owner, clock)).project).toEqual({ id: fan.id, name: 'Fix the fan', activity: 'Home repair' });
  await api.updateProject(fan.id, { name: 'Fix the fan', status: 'done' });
  expect((await quick(db, owner, clock)).project?.name).toBe('Sink');
  // Somebody else's project is never offered.
  expect((await quick(db, await person('other'), clock)).project).toBeNull();
});

it("Cook has today's planned recipes that are not cooked, and the dish being cooked for 12 hours", async () => {
  const k = kitchen(db, owner, clock);
  const soup = await recipe('Soup'); const pie = await recipe('Pie');
  await k.addPlan({ day: TODAY, meal: 'lunch', recipe_id: soup });
  await k.addPlan({ day: TODAY, meal: 'dinner', recipe_id: pie, servings: 6 });
  await k.addPlan({ day: TODAY, meal: 'dinner', title: 'Takeout' });
  await k.addPlan({ day: '2046-03-06', meal: 'dinner', recipe_id: soup });
  let q = await quick(db, owner, clock);
  expect(q.meals.map((m) => [m.meal, m.title, m.servings])).toEqual([['lunch', 'Soup', null], ['dinner', 'Pie', 6]]);
  expect(q.cooking).toBeNull();
  await cookingMode(db, owner, clock).savePlace(soup, { step: 0, servings: 4, updated_at: now.toISOString() });
  expect((await quick(db, owner, clock)).cooking).toMatchObject({ recipe_id: soup, title: 'Soup', servings: 4 });
  now = new Date(2046, 2, 6, 6, 0, 0); // the next morning: left open, most likely finished
  q = await quick(db, owner, clock);
  expect(q.cooking).toBeNull();
});

it('a part that is off, or not looked after, gets no button', async () => {
  await projects(db, owner, clock).createProject({ name: 'Sink', status: 'active' });
  await db.run('UPDATE users SET in_charge = 1 WHERE id = ?', [owner]);
  await features(db, owner).save(['meals']);
  expect(await quick(db, owner, clock)).toMatchObject({ shop: true, cook: false, project: { name: 'Sink' } });
  await life(db, owner, clock).saveProfile(['spending']);
  expect(await quick(db, owner, clock)).toEqual({ shop: false, cook: false, cooking: null, meals: [], project: null });
});

it('the page opens the dish on the stove, else the meal of the hour, else nothing', async () => {
  const { dishesToCook } = (await import('../../frontend/src/quickCook.js' as string)) as Ways;
  const meal = (id: number, name: string, any_time = false) => ({ recipe_id: id, title: 'x', servings: null, meal_plan_id: id * 10, meal: name, any_time });
  const meals = [meal(1, 'breakfast'), meal(2, 'lunch'), meal(3, 'dinner'), meal(4, 'dinner'), meal(5, 'snack')];
  const ids = (q: unknown, hour: number) => dishesToCook(q, hour).map((d) => d.recipeId);
  expect(ids({ cooking: null, meals }, 8)).toEqual([1]);
  expect(ids({ cooking: null, meals }, 12)).toEqual([2]);
  expect(ids({ cooking: null, meals }, 18)).toEqual([3, 4]);
  expect(ids({ cooking: null, meals: [meals[1]] }, 18)).toEqual([]); // lunch has passed
  expect(ids({ cooking: null, meals: [meals[1], meals[4]] }, 18)).toEqual([5]);
  expect(ids({ cooking: null, meals: [meal(6, 'dinner', true)] }, 18)).toEqual([6]);
  expect(dishesToCook({ cooking: { recipe_id: 9, servings: 4, meal_plan_id: null }, meals }, 18)).toEqual([{ recipeId: 9, servings: 4, mealPlanId: null }]);
  expect(ids({ shop: true, cook: true }, 18)).toEqual([]);
});

it('the find box looks through names, amounts and notes, any order, no accents needed', async () => {
  const { findOnList } = (await import('../../frontend/src/findOnList.js' as string)) as Finder;
  const lines = [{ label: 'Frozen chicken', amount: '', note: null }, { label: 'Chicken thighs', amount: '2 lb', note: null }, { label: 'jalapeño', amount: '', note: 'next to the limes' }];
  const names = (typed: string) => findOnList(lines, typed).map((g) => g.label);
  expect(names('thighs chick')).toEqual(['Chicken thighs']);
  expect(names('chicken')).toEqual(['Chicken thighs', 'Frozen chicken']);
  expect(names('JALAPENO')).toEqual(['jalapeño']);
  expect(names('limes')).toEqual(['jalapeño']);
  expect(names('  ')).toEqual([]);
  expect(names('soap')).toEqual([]);
});

it('the top search finds the grocery list and the next trip, and opens the list at that line', async () => {
  const k = kitchen(db, owner, clock);
  await k.addGrocery({ label: '2 lb chicken thighs' });
  const list = await k.addGrocery({ label: 'chicken stock' });
  await k.tickGrocery(list.find((g) => g.label === 'chicken stock')!.id, { done: true, put_away: false });
  await nextTrip(db, owner, clock).add({ label: 'chicken wings' });
  const found = (await search(db, owner, 'chicken', 'grocery')).map((r) => [r.kind, r.title, r.detail, r.link]);
  expect(found).toEqual([
    ['grocery', 'chicken thighs', 'Grocery list · 2 lb', '/groceries?find=chicken%20thighs'],
    ['grocery', 'chicken stock', 'Grocery list · in the buggy', '/groceries?find=chicken%20stock'],
    ['grocery', 'chicken wings', 'Next trip', '/groceries?find=chicken%20wings'],
  ]);
  expect((await search(db, owner, 'chicken')).filter((r) => r.kind === 'grocery')).toHaveLength(3);
  // The kitchen is the household's: another adult finds it, a kid's own sign-in does not.
  expect(await search(db, await person('bob'), 'thighs', 'grocery')).toHaveLength(1);
  expect(await search(db, await person('kit', 'kid'), 'thighs', 'grocery')).toEqual([]);
});
