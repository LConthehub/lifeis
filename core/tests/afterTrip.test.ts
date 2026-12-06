/** The after-trip card: done at a store opens it with what was got and what was left, use-by days go to the pantry, and it stays until put away. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { afterTrip, keepsFor } from '../src/afterTrip.ts';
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
async function onList(label: string) { await k.addGrocery({ label }); return idOf(label); }
async function got(label: string, cents: number | null) {
  const id = await onList(label);
  await k.tickGrocery(id, { done: true });
  if (cents !== null) await shop.setPrice(id, cents, false, null, null, 0);
  return id;
}
const pantryDay = async (name: string) => (await k.listPantry()).items.find((p) => p.name.toLowerCase() === name)?.expires_on ?? null;

it('no card shows until a trip is done, and a trip that got nothing opens none', async () => {
  const card = afterTrip(db, me, clock);
  expect(await card.cards()).toEqual([]);
  await onList('milk');
  await trips(db, me, clock).finish({ store: 'Costco', total_cents: 500 });
  expect(await card.cards()).toEqual([]);
});

it('done at a store opens a card with what was got, what was left on the list, and the trip against the prices', async () => {
  await got('bananas', 199);
  await got('ground beef', 2499);
  await onList('yogurt');
  const done = await trips(db, me, clock).finish({ store: 'Costco', total_cents: 2900 });
  const [card, ...more] = await afterTrip(db, me, clock).cards();
  expect(more).toEqual([]);
  expect(card!.id).toBe(done.id);
  expect([card!.store, card!.day, card!.total_cents, card!.estimate_cents]).toEqual(['Costco', day, 2900, 2698]);
  expect(card!.items.map((i) => i.label)).toEqual(['bananas', 'ground beef']);
  expect(card!.left).toEqual(['yogurt']);
  // Ticking off put both in the pantry, so a saved day goes there too.
  expect(card!.items.every((i) => i.in_pantry)).toBe(true);
  // Bananas rarely have a printed day, so one is suggested; ground beef does, so the person types it.
  expect(card!.items.map((i) => i.suggested_on)).toEqual(['2046-03-10', null]);
  // The list kept what was not got.
  expect((await k.listGrocery()).map((g) => g.label)).toEqual(['yogurt']);
});

it('a saved use-by day goes on the card and the pantry, and older stock with a sooner day keeps its day', async () => {
  await k.savePantry({ name: 'milk', quantity: 1, expires_on: '2046-03-07' });
  await got('milk', 399);
  await got('bread', 299);
  const trip = await trips(db, me, clock).finish({ store: 'Costco', total_cents: 698 });
  const card = afterTrip(db, me, clock);
  const [first] = await card.cards();
  const milk = first!.items.find((i) => i.label === 'milk')!;
  const bread = first!.items.find((i) => i.label === 'bread')!;

  const [after] = await card.saveDates(trip.id, [{ id: milk.id, use_by: '2046-03-15' }, { id: bread.id, use_by: bread.suggested_on }]);
  expect(after!.items.map((i) => [i.label, i.use_by, i.suggested_on])).toEqual([['milk', '2046-03-15', null], ['bread', '2046-03-10', null]]);
  expect(await pantryDay('milk')).toBe('2046-03-07'); // the older milk goes first
  expect(await pantryDay('bread')).toBe('2046-03-10');

  // A day this card put in the pantry is replaced when it is changed here, and cleared when cleared.
  await card.saveDates(trip.id, [{ id: bread.id, use_by: '2046-03-12' }]);
  expect(await pantryDay('bread')).toBe('2046-03-12');
  await card.saveDates(trip.id, [{ id: bread.id, use_by: null }]);
  expect(await pantryDay('bread')).toBe(null);

  await expect(card.saveDates(trip.id, [{ id: milk.id, use_by: 'next week' }])).rejects.toMatchObject({ status: 400 });
});

it('for food kept in batches, the day goes on the batch the new food went to, and the other batches keep theirs', async () => {
  await k.savePantry({ name: 'milk', quantity: 2, unit: 'jug', location: 'fridge', expires_on: '2046-03-07' });
  const milk = async () => (await k.listPantry()).items.find((p) => p.name === 'milk')!;
  const opened = await k.openBatch((await milk()).id, { quantity: 1 });
  const plain = opened.batches.find((b) => !b.opened_on)!;
  await k.changeBatch(opened.id, { batch_id: plain.id, expires_on: null });
  await got('milk', 399);
  const trip = await trips(db, me, clock).finish({ store: 'Costco', total_cents: 399 });
  const card = afterTrip(db, me, clock);
  const line = (await card.cards())[0]!.items[0]!;
  await card.saveDates(trip.id, [{ id: line.id, use_by: '2046-03-15' }]);
  const after = await milk();
  expect(after.batches.map((b) => [b.opened_on !== null, b.expires_on])).toEqual([[true, opened.batches.find((b) => b.opened_on)!.expires_on], [false, '2046-03-15']]);
  expect(after.expires_on).toBe(opened.batches.find((b) => b.opened_on)!.expires_on);
});

it('the card stays until it is put away, and then is gone', async () => {
  await got('apples', 599);
  const trip = await trips(db, me, clock).finish({ store: 'Costco', total_cents: 599 });
  const card = afterTrip(db, me, clock);
  expect(await card.cards()).toHaveLength(1);
  expect(await card.cards()).toHaveLength(1);
  expect(await card.close(trip.id)).toEqual([]);
  await expect(card.close(trip.id)).rejects.toMatchObject({ status: 404 });
  await expect(card.saveDates(trip.id, [])).rejects.toMatchObject({ status: 404 });
});

it("another person's card is not shown or changed", async () => {
  await got('apples', 599);
  const trip = await trips(db, me, clock).finish({ store: 'Costco', total_cents: 599 });
  const other = afterTrip(db, await person('other'), clock);
  expect(await other.cards()).toEqual([]);
  await expect(other.close(trip.id)).rejects.toMatchObject({ status: 404 });
});

it('deleting the spending for a trip takes its card with it', async () => {
  await got('apples', 599);
  await trips(db, me, clock).finish({ store: 'Costco', total_cents: 599 });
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
