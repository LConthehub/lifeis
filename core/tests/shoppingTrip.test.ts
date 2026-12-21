/**
 * Shopping for a real trip (Dec 18 trip): which meals need each line, lines left over on the list, the checkout check
 * before paying, money kept out of the budget, the plan for each pay period, and a receipt that rang up fewer.
 */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { migrate } from '../src/migrations.ts';
import { shopping, type ShoppingOf } from '../src/shopping.ts';
import { trips } from '../src/trips.ts';
import { tieCounts, tieToList } from '../src/receipt.ts';
// @ts-ignore: a plain .js file with no type declarations
import { receiptGaps } from '../../frontend/src/components/receiptGaps.js';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let me: number;
let k: Kitchen;
let shop: ShoppingOf;
let now = '2046-03-05';
const clock = Object.assign(() => new Date(`${now}T17:00:00Z`), { today: () => now });

beforeEach(async () => {
  now = '2046-03-05';
  db = memoryDb();
  await migrate(db);
  me = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('me', 'x', 'adult', 'now')")).lastId;
  k = kitchen(db, me, clock);
  shop = shopping(db, me, clock);
});

const idOf = async (label: string) => (await k.listGrocery()).find((g) => g.label.toLowerCase() === label)!.id;
const needOf = async (label: string) => { const id = await idOf(label); return (await k.groceryNeeds()).find((n) => n.id === id)!; };

it('each line says which planned meals need it, soonest first', async () => {
  const pie = await k.createRecipe({ title: 'Tamale pie', servings: 4, ingredients_text: '1 lb pork sausage\n2 cups masa' });
  const soup = await k.createRecipe({ title: 'Soup', servings: 2, ingredients_text: '1 onion\n1 lb pork sausage' });
  await k.addPlan({ day: '2046-03-10', recipe_id: soup.id });
  await k.addPlan({ day: '2046-03-08', recipe_id: pie.id });
  await k.groceryFromPlan(now, 14);
  await k.addGrocery({ label: 'paper towels' });
  expect((await needOf('pork sausage')).meals.map((m) => [m.title, m.day])).toEqual([['Tamale pie', '2046-03-08'], ['Soup', '2046-03-10']]);
  expect((await needOf('masa')).meals.map((m) => m.title)).toEqual(['Tamale pie']);
  expect(await needOf('paper towels')).toMatchObject({ meals: [], stale: null, since: '2046-03-05' });
});

it('a line whose meal was taken off is flagged, never taken off by itself, and can be kept', async () => {
  const pie = await k.createRecipe({ title: 'Tamale pie', servings: 4, ingredients_text: '1 lb pork sausage\n2 cups masa' });
  const soup = await k.createRecipe({ title: 'Soup', servings: 2, ingredients_text: '1 onion' });
  const pieMeal = await k.addPlan({ day: '2046-03-08', recipe_id: pie.id });
  const soupMeal = await k.addPlan({ day: '2046-03-09', recipe_id: soup.id });
  await k.groceryFromPlan(now, 7, { leave: [] });
  // Typed by hand while the soup needed onions: it is for that meal too.
  await k.deleteGrocery(await idOf('onion'));
  await k.addGrocery({ label: 'onion' });
  expect((await needOf('onion')).meals.map((m) => m.title)).toEqual(['Soup']);

  await k.deletePlan(pieMeal.id);
  await k.deletePlan(soupMeal.id);
  expect((await needOf('masa')).stale).toBe('meal_gone');
  expect((await needOf('onion')).stale).toBe('meal_gone');
  expect((await k.listGrocery()).map((g) => g.label).sort()).toEqual(['masa', 'onion', 'pork sausage']);

  await k.keepGrocery(await idOf('onion'));
  expect((await needOf('onion')).stale).toBeNull();
  // Kept lines are asked about again only after two weeks.
  now = '2046-03-20';
  expect((await needOf('onion')).stale).toBe('old');
});

it('a line put on by hand more than two weeks ago, that no meal needs, is flagged as old', async () => {
  await k.addGrocery({ label: 'flash drive' });
  now = '2046-03-18';
  expect((await needOf('flash drive')).stale).toBeNull();
  now = '2046-03-19';
  expect((await needOf('flash drive')).stale).toBe('old');
  await expect(k.keepGrocery(99999)).rejects.toMatchObject({ status: 404 });
});

it('the checkout check lists what is still to get at this store, then what has no store', async () => {
  await shop.setStore('Walmart');
  for (const label of ['milk', 'eggs', 'bread', 'soda']) await k.addGrocery({ label });
  await shop.moveLine(await idOf('milk'), 'Walmart');
  await shop.moveLine(await idOf('eggs'), 'Costco');
  await shop.moveLine(await idOf('soda'), 'Walmart');
  await k.tickGrocery(await idOf('soda'), { done: true, put_away: false });
  await shop.setPrice(await idOf('soda'), 500);
  const plan = await trips(db, me, clock).plan('Walmart');
  expect(plan.lines.map((l) => l.label)).toEqual(['soda']);
  expect(plan.left.map((l) => [l.label, l.store])).toEqual([['milk', 'Walmart'], ['bread', null]]);
});

it('a line kept out of the budget is paid for but not counted against the trip or the pay period', async () => {
  await shop.setStore('Walmart');
  await shop.setPeriod({ cents: 20000, days: 14, start: '2046-03-01' });
  await shop.setTripBudget({ budget_cents: 5000 });
  for (const label of ['cat food', 'milk']) {
    await k.addGrocery({ label });
    await k.tickGrocery(await idOf(label), { done: true, put_away: false });
  }
  await shop.setPrice(await idOf('cat food'), 1500);
  await shop.setPrice(await idOf('milk'), 400);
  let s = await shop.setMarks(await idOf('cat food'), { off_budget: true });
  expect(s.lines.find((l) => l.off_budget)!.id).toBe(await idOf('cat food'));
  expect(s.trip).toMatchObject({ total_cents: 1900, outside_cents: 1500, left_cents: 4600, over_budget: false });
  expect(s.period).toMatchObject({ from: '2046-03-01', to: '2046-03-14', trips: 0, spent_cents: 0, buggy_cents: 400, left_cents: 19600 });

  const plan = await trips(db, me, clock).plan('Walmart');
  expect(plan.outside_cents).toBe(1500);
  expect(plan.parts.map((p) => p.key)).toEqual(['groceries', 'outside']);
  const done = await trips(db, me, clock).finish({ store: 'Walmart', total_cents: 2000 });
  expect((await db.get<{ outside_cents: number }>('SELECT outside_cents FROM shopping_trips WHERE id = ?', [done.id]))!.outside_cents).toBe(1500);
  // The trip budget counts only what was not kept out: 50.00 less (20.00 less 15.00).
  expect((await trips(db, me, clock).card(done.id))!.left_cents).toBe(4500);
  s = await shop.summary();
  expect(s.period).toMatchObject({ trips: 1, spent_cents: 500, buggy_cents: 0, left_cents: 19500 });

  // The next period starts fresh.
  now = '2046-03-16';
  expect((await shop.summary()).period).toMatchObject({ from: '2046-03-15', to: '2046-03-28', trips: 0, spent_cents: 0 });
});

it('what is kept out of the budget is the amount given to that part, even when the line had no price', async () => {
  await shop.setStore('Walmart');
  await shop.setPeriod({ cents: 20000, days: 14, start: '2046-03-01' });
  await k.addGrocery({ label: 'cat food' });
  await k.tickGrocery(await idOf('cat food'), { done: true, put_away: false });
  await shop.setMarks(await idOf('cat food'), { off_budget: true });
  const done = await trips(db, me, clock).finish({ store: 'Walmart', total_cents: 5000, parts: [{ label: 'Kept out of the budget', cents: 4000, outside: true }, { label: 'Groceries', cents: 1000 }] });
  expect((await db.get<{ outside_cents: number }>('SELECT outside_cents FROM shopping_trips WHERE id = ?', [done.id]))!.outside_cents).toBe(4000);
  expect((await shop.summary()).period).toMatchObject({ trips: 1, spent_cents: 1000 });
});

it('the pay period plan is checked, and can be taken away', async () => {
  await expect(shop.setPeriod({ cents: 0 })).rejects.toMatchObject({ status: 400 });
  await expect(shop.setPeriod({ cents: 20000, days: 0 })).rejects.toMatchObject({ status: 400 });
  await expect(shop.setPeriod({ cents: 20000, start: 'soon' })).rejects.toMatchObject({ status: 400 });
  expect((await shop.setPeriod({ cents: 20000 })).period).toMatchObject({ cents: 20000, days: 14, start: '2046-03-05', from: '2046-03-05', to: '2046-03-18' });
  expect((await shop.setPeriod({ cents: null })).period).toBeNull();
});

it('a second receipt line for the same thing is tied to a list line that asks for more than one', () => {
  const lines = [{ id: 1, label: 'black beans', count: 2 }, { id: 2, label: 'soda', count: null }];
  const items = [{ text: 'BLACK BEANS' }, { text: 'BLACK BEANS' }, { text: 'SODA' }, { text: 'SODA' }];
  expect(tieCounts(items, lines, tieToList(items, lines)).map((t) => t.id)).toEqual([1, 1, 2, null]);
});

it('the receipt check names what did not ring up, and counts that came short', () => {
  const lines = [{ id: 1, label: 'black beans', count: 2 }, { id: 2, label: 'soda', count: 2 }, { id: 3, label: 'milk', count: null }];
  expect(receiptGaps([{ quantity: null }, { quantity: 2 }], ['1', '2'], lines)).toEqual({
    missing: [{ id: 3, label: 'milk' }],
    short: [{ id: 1, label: 'black beans', want: 2, got: 1 }],
  });
  expect(receiptGaps([], [], lines).missing.length).toBe(3);
});

it('the count of a line comes from the list, for a count only', async () => {
  await shop.setStore('Walmart');
  await k.addGrocery({ label: '2 cans black beans' });
  await k.addGrocery({ label: '2 lb chicken' });
  for (const g of await k.listGrocery()) await k.tickGrocery(g.id, { done: true, put_away: false });
  const lines = (await trips(db, me, clock).plan('')).lines;
  expect(lines.find((l) => l.label.includes('beans'))!.count).toBe(2);
  expect(lines.find((l) => l.label.includes('chicken'))!.count).toBeNull();
});
