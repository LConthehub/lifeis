/** Checkout: Done at the store puts what is in the buggy and not yet in the pantry into the pantry, once, and ends the trip. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { migrate } from '../src/migrations.ts';
import { shopping, type ShoppingOf } from '../src/shopping.ts';
import { trips } from '../src/trips.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let me: number;
let k: Kitchen;
let shop: ShoppingOf;
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 17, 0, 0)), { today: () => '2046-03-05' });

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  me = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('me', 'x', 'adult', 'now')")).lastId;
  k = kitchen(db, me, clock);
  shop = shopping(db, me, clock);
  await shop.setStore('Costco');
});

const idOf = async (label: string) => (await k.listGrocery()).find((g) => g.label.toLowerCase() === label)!.id;
async function inBuggy(label: string, putAway: boolean) {
  await k.addGrocery({ label });
  const id = await idOf(label);
  await k.tickGrocery(id, { done: true, put_away: putAway });
  await shop.setPrice(id, 300, false, null, null, 0);
  return id;
}
const inPantry = async () => (await k.listPantry()).items.map((p) => p.name.toLowerCase()).sort();

it('the plan says what checkout does with each line', async () => {
  await inBuggy('milk', true);
  await inBuggy('eggs', false);
  const lines = (await trips(db, me, clock).plan('Costco')).lines;
  expect(lines.map((l) => [l.label, l.pantry])).toEqual([['milk', 'in'], ['eggs', 'will']]);
});

it('checkout puts away only what is not in yet, once, and the trip ends', async () => {
  await inBuggy('milk', true);
  const eggs = await inBuggy('eggs', false);
  const before = (await k.listPantry()).items.find((p) => p.name.toLowerCase() === 'milk')!.quantity;
  const done = await trips(db, me, clock).finish({ store: 'Costco', total_cents: 600, away: true, amounts: [{ id: eggs, amount: '12' }] });
  expect(done.moved).toBe(1);
  expect(await inPantry()).toEqual(['eggs', 'milk']);
  expect((await k.listPantry()).items.find((p) => p.name.toLowerCase() === 'milk')!.quantity).toBe(before);
  expect((await k.listPantry()).items.find((p) => p.name.toLowerCase() === 'eggs')!.quantity).toBe(12);
  expect((await k.listGrocery()).length).toBe(0);
  const card = (await trips(db, me, clock).card(done.id))!;
  expect(card.put_away).toEqual(['milk', 'eggs']);
  expect(card.moved).toBe(1);
});

it('without checkout, nothing more goes in the pantry', async () => {
  await inBuggy('eggs', false);
  const done = await trips(db, me, clock).finish({ store: 'Costco', total_cents: 300 });
  expect(done.moved).toBe(0);
  expect(await inPantry()).toEqual([]);
});

it('a line with no pantry food, or a never-buy food, is skipped and listed', async () => {
  await k.addGrocery({ label: 'water' });
  const water = await idOf('water');
  await db.run('UPDATE ingredients SET never_buy = 1 WHERE id = (SELECT ingredient_id FROM grocery WHERE id = ?)', [water]);
  await k.tickGrocery(water, { done: true, put_away: false });
  await db.run('INSERT INTO grocery (owner_id, ingredient_id, label, done, created_at) VALUES (?, NULL, ?, 1, ?)', [me, 'light bulbs', 'now']);
  await inBuggy('rice', false);
  const tr = trips(db, me, clock);
  const lines = (await tr.plan(null)).lines.concat((await tr.plan('Costco')).lines);
  expect(lines.filter((l) => l.pantry !== 'will' && l.pantry !== 'in').map((l) => l.pantry).sort()).toEqual(['never_buy', 'not_food']);
  const done = await tr.finish({ store: 'Costco', from: null, total_cents: 0, away: true });
  expect(done.skipped.map((s) => s.why).sort()).toEqual(['never_buy', 'not_food']);
  expect(await inPantry()).toEqual([]);
});
