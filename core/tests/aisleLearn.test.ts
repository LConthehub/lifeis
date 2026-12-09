/** A store's aisle order, learned from the order things are checked off on trips there. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { orderFrom } from '../src/aisleLearn.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { migrate } from '../src/migrations.ts';
import { shopping, type ShoppingOf } from '../src/shopping.ts';
import { memoryDb } from './memoryDb.ts';

let now = new Date(2046, 2, 5, 10, 0, 0);
const clock = () => now;

let db: Db;
let me: number;
let k: Kitchen;
let shop: ShoppingOf;

const AISLES: Record<string, string> = { Apples: 'Produce', Bread: 'Bakery', Beans: 'Canned', Soap: 'Household', Milk: 'Dairy', Peas: 'Frozen' };

beforeEach(async () => {
  now = new Date(2046, 2, 5, 10, 0, 0);
  db = memoryDb();
  await migrate(db);
  me = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('me', 'x', 'now')")).lastId;
  k = kitchen(db, me, clock);
  shop = shopping(db, me, clock);
});

/** One trip: put the things on the list, then check them off in this order, a minute apart. */
async function trip(day: number, order: string[]) {
  now = new Date(2046, 2, day, 10, 0, 0);
  for (const label of order) await k.addGrocery({ label });
  for (const label of order) {
    const line = (await k.listGrocery()).find((g) => g.label === label && !g.done)!;
    if (line.ingredient_id !== null && !line.aisle) await k.updateIngredient(line.ingredient_id, { aisle: AISLES[label]! });
    now = new Date(now.getTime() + 60_000);
    await k.tickGrocery(line.id, { done: true, put_away: false });
  }
  await k.clearDone();
}

it('sorts by what is known until a trip has been made, then follows the order things were checked off, with cold food last', async () => {
  const aldi = (await shop.addStore({ name: 'Aldi' }))[0]!;
  await shop.setStore('Aldi');
  expect(await shop.summary()).toMatchObject({ aisle_order: null, aisle_order_from: null });

  await trip(5, ['Soap', 'Beans', 'Milk', 'Apples', 'Peas', 'Bread']);
  const first = await shop.summary();
  // Milk and Peas are cold, so they are left out of what is learned (the list puts them last by itself).
  expect(first).toMatchObject({ store_id: aldi.id, aisle_order: ['Household', 'Canned', 'Produce', 'Bakery'], aisle_order_from: 'learned' });
  // Other stores learn nothing from it.
  await shop.addStore({ name: 'Costco' });
  expect((await shop.setStore('Costco')).aisle_order).toBeNull();
});

it('lets an order set by hand win, and lets newer trips count more when a store moves its aisles', async () => {
  const aldi = (await shop.addStore({ name: 'Aldi' }))[0]!;
  await shop.setStore('Aldi');
  await trip(5, ['Apples', 'Bread', 'Beans', 'Soap']);
  await trip(6, ['Apples', 'Bread', 'Beans', 'Soap']);
  expect((await shop.summary()).aisle_order).toEqual(['Produce', 'Bakery', 'Canned', 'Household']);
  // The store moves things around: after two trips the new order leads.
  await trip(7, ['Soap', 'Beans', 'Bread', 'Apples']);
  await trip(8, ['Soap', 'Beans', 'Bread', 'Apples']);
  expect((await shop.summary()).aisle_order).toEqual(['Household', 'Canned', 'Bakery', 'Produce']);

  expect(await shop.setAisles(aldi.id, ['Bakery', 'Produce'])).toMatchObject({ aisle_order: ['Bakery', 'Produce'], aisle_order_from: 'store' });
  await shop.setAisles(aldi.id, []);
  expect(await shop.summary()).toMatchObject({ aisle_order_from: 'learned' });
});

it('takes back a check that was undone, ignores trips with fewer than three aisles, and forgets a store that was removed', async () => {
  const aldi = (await shop.addStore({ name: 'Aldi' }))[0]!;
  await shop.setStore('Aldi');
  await trip(5, ['Apples', 'Bread']);
  expect((await shop.summary()).aisle_order).toBeNull();
  await k.addGrocery({ label: 'Beans' });
  const line = (await k.listGrocery()).find((g) => g.label === 'Beans')!;
  await k.updateIngredient(line.ingredient_id!, { aisle: 'Canned' });
  await k.tickGrocery(line.id, { done: true, put_away: false });
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM aisle_ticks'))!.n).toBe(3);
  await k.tickGrocery(line.id, { done: false });
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM aisle_ticks'))!.n).toBe(2);
  await shop.removeStore(aldi.id);
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM aisle_ticks'))!.n).toBe(0);
});

it('reads trips apart when the checks are hours apart', () => {
  const at = (h: number, m: number) => new Date(Date.UTC(2046, 2, 5, h, m)).toISOString();
  const ticks = [['A', 9, 0], ['B', 9, 5], ['C', 9, 9], ['C', 18, 0], ['B', 18, 5], ['A', 18, 9]].map(([aisle, h, m]) => ({ aisle: aisle as string, checked_at: at(h as number, m as number) }));
  // The evening trip is newer, so it counts more: C, B, A leads over A, B, C.
  expect(orderFrom(ticks)).toEqual(['C', 'B', 'A']);
});
