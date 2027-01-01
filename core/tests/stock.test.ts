/** Putting things that are not food in a place (soap, batteries) and counting them down. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { inventory } from '../src/inventory.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let things: ReturnType<typeof inventory>;
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  const owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('charlie', 'x', 'adult', 'now')")).lastId;
  things = inventory(db, owner, clock);
});

it('makes a household supplies thing, adds to it at the same place, and keeps another place apart', async () => {
  await things.createPlace({ name: 'Bathroom closet' });
  await things.createPlace({ name: 'Garage' });
  const [closet, garage] = (await things.listPlaces()).sort((a, b) => a.name.localeCompare(b.name)).map((p) => p.id) as [number, number];
  const first = await things.stock({ name: 'Dish soap', quantity: 2, place_id: closet });
  expect([first.was_new, first.item.kind, first.item.quantity, first.item.place]).toEqual([true, 'Household supplies', 2, 'Bathroom closet']);
  const more = await things.stock({ name: 'dish soap', quantity: 1, place_id: closet });
  expect([more.was_new, more.item.id === first.item.id, more.item.quantity]).toEqual([false, true, 3]);
  const other = await things.stock({ name: 'Dish soap', quantity: 1, place_id: garage });
  expect([other.was_new, other.item.id === first.item.id]).toEqual([true, false]);
  const used = await things.setAmount(first.item.id, 0);
  expect(used.quantity).toBe(0);
  await expect(things.setAmount(first.item.id, -1)).rejects.toEqual(expect.objectContaining({ status: 400 }));
});
