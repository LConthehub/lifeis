/** "Save, rename later": a thing or a pantry food saved with a vague scan name carries a flag until it is named. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { inventory, type Inventory } from '../src/inventory.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { search } from '../src/search.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let things: Inventory;
let k: Kitchen;
let kind: number;
const clock = () => new Date(2046, 2, 5, 10, 0, 0);

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  const owner = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('owner', 'x', 'now')", [])).lastId;
  things = inventory(db, owner, clock);
  k = kitchen(db, owner, clock);
  kind = (await things.createKind({ name: 'Household' }))[0]!.id;
});

it('flags a thing saved for later, finds it in the list, and clears the flag when it is named', async () => {
  const vague = await things.createItem({ kind_id: kind, name: 'Green box', needs_name: true });
  const plain = await things.createItem({ kind_id: kind, name: 'Hammer' });
  expect(vague.needs_name).toBe(true);
  expect(plain.needs_name).toBe(false);
  expect((await things.listItems({ needs_name: true })).map((i) => i.name)).toEqual(['Green box']);
  // Changing something else keeps the flag.
  const same = await things.updateItem(vague.id, { name: 'Green box', note: 'In the garage' });
  expect(same.needs_name).toBe(true);
  // A new name clears it.
  const named = await things.updateItem(vague.id, { name: 'Tax papers box' });
  expect(named.needs_name).toBe(false);
  expect(await things.listItems({ needs_name: true })).toEqual([]);
});

it('flags a pantry food made by a scan, and a new name clears it', async () => {
  const scanned = await k.addScanned({ code: '5012345678901', name: 'Unlabeled cans', needs_name: true });
  expect(scanned.item.needs_name).toBe(true);
  const again = await k.addScanned({ code: '5012345678901' });
  expect(again.item.needs_name).toBe(true);
  const renamed = await k.updateIngredient(scanned.item.ingredient_id, { name: 'Chickpeas' });
  expect(renamed.name).toBe('Chickpeas');
  expect((await k.addScanned({ code: '5012345678901' })).item.needs_name).toBe(false);
});

it('does not flag a food you already had', async () => {
  await k.savePantry({ name: 'beans', quantity: 2, unit: 'can' });
  const scanned = await k.addScanned({ code: '5012345678902', name: 'beans', needs_name: true });
  expect(scanned.item.needs_name).toBe(false);
});

it('search gives the full place path of a thing, for the big answer card', async () => {
  const kitchenRoom = (await things.createPlace({ name: 'Kitchen' })).find((p) => p.name === 'Kitchen')!;
  const drawer = (await things.createPlace({ name: 'Junk drawer', parent_id: kitchenRoom.id })).find((p) => p.name === 'Junk drawer')!;
  await things.createItem({ kind_id: kind, name: 'Duct tape', place_id: drawer.id });
  const found = await search(db, 1, 'duct');
  expect(found).toHaveLength(1);
  expect(found[0]!.place).toBe('Kitchen › Junk drawer');
});
