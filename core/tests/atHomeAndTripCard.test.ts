/** "You have this" on the grocery list, and the card kept after Done at the store. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { migrate } from '../src/migrations.ts';
import { shopping } from '../src/shopping.ts';
import { trips } from '../src/trips.ts';
import { memoryDb } from './memoryDb.ts';

const day = (offset: number) => new Date(Date.UTC(2046, 2, 5 + offset)).toISOString().slice(0, 10);
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);

let db: Db;
let me: number;
let k: Kitchen;

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  me = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('me', 'x', 'now')")).lastId;
  k = kitchen(db, me, clock);
});

const noteOf = async (label: string) => {
  const g = (await k.listGrocery()).find((x) => x.label.toLowerCase().includes(label))!;
  return (await k.atHome()).find((h) => h.id === g.id)?.note ?? null;
};

it('says what the pantry has of a food on the list, and says nothing when it should not', async () => {
  await k.savePantry({ name: 'rice', quantity: 2, unit: 'cup' });
  await k.savePantry({ name: 'salt' });                                        // some, no amount
  await k.savePantry({ name: 'milk', quantity: 1, unit: 'l', expires_on: day(-1) });   // past its day
  await k.savePantry({ name: 'oats', quantity: 0 });                           // used up
  await k.savePantry({ name: 'tea', quantity: 1, unit: 'box', low_at: 2 });    // low: wanted
  for (const label of ['rice', 'salt', 'milk', 'oats', 'tea', 'pepper']) await k.addGrocery({ label });
  expect(await noteOf('rice')).toBe('You have 2 cups at home');
  expect(await noteOf('salt')).toBe('You have some at home');
  expect(await noteOf('milk')).toBeNull();
  expect(await noteOf('oats')).toBeNull();
  expect(await noteOf('tea')).toBeNull();
  expect(await noteOf('pepper')).toBeNull();
});

it('leaves out lines from the week, which already took the pantry off, and lines already bought', async () => {
  await k.savePantry({ name: 'rice', quantity: 2, unit: 'cup' });
  await k.addGrocery({ label: 'rice' });
  const id = (await k.listGrocery())[0]!.id;
  expect(await k.atHome()).toHaveLength(1);
  await db.run('UPDATE grocery SET from_plan = 1 WHERE id = ?', [id]);
  expect(await k.atHome()).toHaveLength(0);
  await db.run('UPDATE grocery SET from_plan = 0, done = 1 WHERE id = ?', [id]);
  expect(await k.atHome()).toHaveLength(0);
});

it('after Done at the store, a card keeps the money, what went into the pantry and what was not found, until the next day or dismissed', async () => {
  const shop = shopping(db, me, clock);
  for (const label of ['bread', 'eggs', 'soap']) await k.addGrocery({ label });
  const [bread, eggs, soap] = (await k.listGrocery()).map((g) => g.id);
  await k.tickGrocery(bread!, { done: true, put_away: true });
  await k.tickGrocery(eggs!, { done: true, put_away: false });
  await shop.setStore('Costco');
  await shop.setPrice(bread!, 300, false, null, null, 50);
  await shop.setPrice(eggs!, 500, false, null, null, 0);
  await shop.setTripBudget({ budget_cents: 1000 });
  const tr = trips(db, me, clock);
  const done = await tr.finish({ store: 'Costco', total_cents: 880, day: '2046-03-05' });
  const card = (await tr.cardNow())!;
  expect(card.id).toBe(done.id);
  expect([card.total_cents, card.saved_cents, card.budget_cents, card.left_cents]).toEqual([880, 50, 1000, 120]);
  expect(card.put_away).toEqual(['bread']);
  expect(card.not_found.map((g) => g.label)).toEqual(['soap']);
  expect(card.receipt).toBe(false);

  const kept = await tr.keepNotFound(done.id);
  expect(kept.kept).toBe(true);
  expect((await k.listGrocery()).find((g) => g.id === soap)!.note).toBe('Not found at Costco, Mar 5');
  await tr.keepNotFound(done.id);
  expect((await k.listGrocery()).find((g) => g.id === soap)!.note).toBe('Not found at Costco, Mar 5');

  expect((await tr.addReceipt(done.id, JPEG)).receipt).toBe(true);
  await expect(tr.addReceipt(done.id, JPEG)).rejects.toMatchObject({ status: 400 });
  await expect(tr.addReceipt(done.id, new Uint8Array([1, 2]))).rejects.toMatchObject({ status: 400 });

  // Bought since: it is no longer "not found".
  await k.tickGrocery(soap!, { done: true });
  expect((await tr.cardNow())!.not_found).toEqual([]);

  await tr.dismissCard(done.id);
  expect(await tr.cardNow()).toBeNull();
  expect(await tr.card(done.id)).not.toBeNull();
  const next = Object.assign(() => new Date(2046, 2, 6, 10, 0, 0), { today: () => '2046-03-06' });
  await db.run('UPDATE shopping_trips SET card_off = 0');
  expect(await trips(db, me, next).cardNow()).toBeNull();
});

it('another person cannot see or change a trip card', async () => {
  const other = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('kid', 'x', 'kid', 'now')")).lastId;
  await k.addGrocery({ label: 'bread' });
  const id = (await k.listGrocery())[0]!.id;
  await k.tickGrocery(id, { done: true });
  await shopping(db, me, clock).setStore('Costco');
  const done = await trips(db, me, clock).finish({ store: 'Costco', total_cents: 100 });
  expect(await trips(db, other, clock).card(done.id)).toBeNull();
  await expect(trips(db, other, clock).dismissCard(done.id)).rejects.toMatchObject({ status: 404 });
});

it('matches the same food only: "milk" is not "Milk chocolate", and an amount is shown as the pantry keeps it', async () => {
  await k.savePantry({ name: 'Milk chocolate', quantity: 1, unit: 'bar' });
  await k.savePantry({ name: 'flour', quantity: 2, unit: 'bag' });
  for (const label of ['milk', 'flour', 'chocolate']) await k.addGrocery({ label });
  expect(await noteOf('milk')).toBeNull();
  expect(await noteOf('chocolate')).toBeNull();
  expect(await noteOf('flour')).toBe('You have 2 bags at home');
  expect(await k.haveAtHome('milk')).toBeNull();
  expect(await k.haveAtHome('Milk Chocolate')).toEqual({ amount: '1 bar', note: 'You have 1 bar at home' });
  expect(await k.haveAtHome('flour')).toEqual({ amount: '2 bags', note: 'You have 2 bags at home' });
  expect(await k.haveAtHome('')).toBeNull();
  expect(await k.haveAtHome('socks')).toBeNull();
});

it('a dismissed note stays gone for that line only, and the line stays on the list', async () => {
  await k.savePantry({ name: 'rice', quantity: 2, unit: 'cup' });
  await k.addGrocery({ label: 'rice' });
  const id = (await k.listGrocery())[0]!.id;
  expect(await k.haveAtHome('rice')).not.toBeNull();
  await k.dismissAtHome(id);
  expect(await k.atHome()).toHaveLength(0);
  expect(await k.haveAtHome('rice')).toBeNull();
  expect(await k.listGrocery()).toHaveLength(1);
  // Taken off the list and added again, the note comes back.
  await k.deleteGrocery(id);
  await k.addGrocery({ label: 'rice' });
  expect(await k.atHome()).toHaveLength(1);
});
