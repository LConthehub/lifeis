/** Putting food in a place (a shelf in the fridge, the freezer): new food goes wholly there; more of food kept elsewhere adds only the new amount there. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let k: Kitchen;
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });
const spot = async (name: string) => { await k.listPantry(); return (await db.get<{ id: number }>('SELECT id FROM places WHERE name = ?', [name]))!.id; };
const shape = (item: { batches: { amount: string; place: string | null }[] }) => item.batches.map((b) => [b.amount, b.place?.split(' › ').pop()]);

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  const owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('charlie', 'x', 'adult', 'now')")).lastId;
  k = kitchen(db, owner, clock);
  await k.listPantry(true);
});

it('new food goes wholly in the place', async () => {
  const shelf = await db.run("INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (1, ?, 'Top shelf', 'now')", [await spot('Fridge')]);
  const put = await k.putIn({ name: 'Milk', quantity: 2, unit: 'gal', place_id: shelf.lastId });
  expect(put.was_new).toBe(true);
  expect(shape(put.item)).toEqual([['2 gallon', 'Top shelf']]);
});

it('more of food kept elsewhere adds only the new amount to the place', async () => {
  await k.savePantry({ name: 'Eggs', quantity: 6, unit: 'jar', location: 'fridge' });
  const door = await db.run("INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (1, ?, 'Door', 'now')", [await spot('Fridge')]);
  const put = await k.putIn({ name: 'Eggs', quantity: 12, unit: 'jar', place_id: door.lastId });
  expect(put.was_new).toBe(false);
  expect(put.item.quantity).toBe(18);
  expect(shape(put.item).sort()).toEqual([['12 jars', 'Door'], ['6 jars', 'Fridge']]);
  // the same again onto the same place joins that batch
  const again = await k.putIn({ name: 'Eggs', quantity: 6, unit: 'jar', place_id: door.lastId });
  expect(shape(again.item).sort()).toEqual([['18 jars', 'Door'], ['6 jars', 'Fridge']]);
});

it('into a freezer counts as frozen today, and a place that is not yours is refused', async () => {
  const put = await k.putIn({ name: 'Peas', quantity: 1, unit: 'bag', place_id: await spot('Freezer') });
  expect(put.item.batches[0]!.in_freezer).toBe(true);
  expect(put.item.batches[0]!.frozen_on).toBe('2046-03-05');
  await expect(k.putIn({ name: 'Peas', place_id: 99999 })).rejects.toEqual(expect.objectContaining({ status: 404 }));
});
