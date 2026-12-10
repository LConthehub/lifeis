/** Use-by days on the trip card: what went into the pantry gets a day, a suggested one for food that rarely has one printed, and a saved day goes on the pantry too. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { keepsFor } from '../src/keepTimes.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { migrate } from '../src/migrations.ts';
import { shopping, type ShoppingOf } from '../src/shopping.ts';
import { trips } from '../src/trips.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let me: number;
let k: Kitchen;
let shop: ShoppingOf;
const day = '2046-03-05';
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 17, 0, 0)), { today: () => day });
const person = async (name: string) => (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES (?, 'x', 'adult', 'now')", [name])).lastId;

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  me = await person('me');
  k = kitchen(db, me, clock);
  shop = shopping(db, me, clock);
  await shop.setStore('Costco');
});

const idOf = async (label: string) => (await k.listGrocery()).find((g) => g.label.toLowerCase() === label)!.id;
async function got(label: string, cents: number, putAway = true) {
  await k.addGrocery({ label });
  const id = await idOf(label);
  await k.tickGrocery(id, { done: true, put_away: putAway });
  await shop.setPrice(id, cents, false, null, null, 0);
  return id;
}
const pantryDay = async (name: string) => (await k.listPantry()).items.find((p) => p.name.toLowerCase() === name)?.expires_on ?? null;

it('the card lists what went into the pantry, with a suggested day only where one is rarely printed', async () => {
  await got('milk', 399);
  await got('bananas', 129);
  await got('soap', 299, false);
  const trip = await trips(db, me, clock).finish({ store: 'Costco', total_cents: 827 });
  const card = (await trips(db, me, clock).card(trip.id))!;
  expect(card.put_away).toEqual(['milk', 'bananas']);
  expect(card.items.map((i) => [i.label, i.use_by, i.suggested_on])).toEqual([['milk', null, null], ['bananas', null, '2046-03-10']]);
});

it('a saved use-by day goes on the card and the pantry, and older stock with a sooner day keeps its day', async () => {
  await k.savePantry({ name: 'milk', quantity: 1, expires_on: '2046-03-07' });
  await k.savePantry({ name: 'bread', quantity: 1 });
  await got('milk', 399);
  await got('bread', 299);
  const tr = trips(db, me, clock);
  const trip = await tr.finish({ store: 'Costco', total_cents: 698 });
  const first = (await tr.card(trip.id))!;
  const milk = first.items.find((i) => i.label === 'milk')!;
  const bread = first.items.find((i) => i.label === 'bread')!;
  expect(milk.in_pantry && bread.in_pantry).toBe(true);

  const after = await tr.saveUseBy(trip.id, [{ id: milk.id, use_by: '2046-03-15' }, { id: bread.id, use_by: bread.suggested_on }]);
  expect(after.items.map((i) => [i.label, i.use_by, i.suggested_on])).toEqual([['milk', '2046-03-15', null], ['bread', '2046-03-10', null]]);
  expect(await pantryDay('milk')).toBe('2046-03-07'); // the older milk goes first
  expect(await pantryDay('bread')).toBe('2046-03-10');

  // A day this card put in the pantry is replaced when it is changed here, and cleared when cleared.
  await tr.saveUseBy(trip.id, [{ id: bread.id, use_by: '2046-03-12' }]);
  expect(await pantryDay('bread')).toBe('2046-03-12');
  await tr.saveUseBy(trip.id, [{ id: bread.id, use_by: null }]);
  expect(await pantryDay('bread')).toBe(null);

  await expect(tr.saveUseBy(trip.id, [{ id: milk.id, use_by: 'next week' }])).rejects.toMatchObject({ status: 400 });
  await expect(tr.saveUseBy(trip.id, [{ id: 999, use_by: null }])).rejects.toMatchObject({ status: 404 });
});

it('for food kept in batches, the day goes on the batch the new food went to, and the other batches keep theirs', async () => {
  await k.savePantry({ name: 'milk', quantity: 2, unit: 'jug', location: 'fridge', expires_on: '2046-03-07' });
  const milk = async () => (await k.listPantry()).items.find((p) => p.name === 'milk')!;
  const opened = await k.openBatch((await milk()).id, { quantity: 1 });
  const plain = opened.batches.find((b) => !b.opened_on)!;
  await k.changeBatch(opened.id, { batch_id: plain.id, expires_on: null });
  await got('milk', 399);
  const tr = trips(db, me, clock);
  const trip = await tr.finish({ store: 'Costco', total_cents: 399 });
  const line = (await tr.card(trip.id))!.items[0]!;
  await tr.saveUseBy(trip.id, [{ id: line.id, use_by: '2046-03-15' }]);
  const after = await milk();
  expect(after.batches.map((b) => [b.opened_on !== null, b.expires_on])).toEqual([[true, opened.batches.find((b) => b.opened_on)!.expires_on], [false, '2046-03-15']]);
  expect(after.expires_on).toBe(opened.batches.find((b) => b.opened_on)!.expires_on);
});

it("another person cannot see or change a card's use-by days, and deleting the trip takes them with it", async () => {
  await got('apples', 599);
  const trip = await trips(db, me, clock).finish({ store: 'Costco', total_cents: 599 });
  const line = (await trips(db, me, clock).card(trip.id))!.items[0]!;
  const other = await person('someone');
  await expect(trips(db, other, clock).saveUseBy(trip.id, [{ id: line.id, use_by: '2046-03-09' }])).rejects.toMatchObject({ status: 404 });
  await db.run('DELETE FROM shopping_trips');
  expect(await db.all('SELECT id FROM trip_items')).toEqual([]);
});

it('suggests a day only for foods that rarely have one printed', () => {
  expect(keepsFor('Bananas')).toBe(5);
  expect(keepsFor('Romaine lettuce')).toBe(5);
  expect(keepsFor('Sourdough bread')).toBe(5);
  expect(keepsFor('yellow onions')).toBe(30);
  expect(keepsFor('tomato sauce')).toBe(null);
  expect(keepsFor('potato chips')).toBe(null);
  expect(keepsFor('apple juice')).toBe(null);
  expect(keepsFor('breadcrumbs')).toBe(null);
  expect(keepsFor('ground beef')).toBe(null);
  expect(keepsFor('64 GB flash drive')).toBe(null);
});
