/**
 * Pantry food is kept in a place, the same places things use. Kitchen > Fridge and Kitchen > Freezer are made the first
 * time the pantry is used; any other place is the person's own, at any depth.
 */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { inventory } from '../src/inventory.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { search } from '../src/search.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let k: Kitchen;

const user = async (name: string) => (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES (?, 'x', 'adult', 'now')", [name])).lastId;
const paths = async (who = owner) => (await inventory(db, who).listPlaces()).map((p) => p.path);
const one = async (name: string, who = k) => (await who.listPantry()).items.find((i) => i.name.toLowerCase() === name)!;

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = await user('charlie');
  k = kitchen(db, owner);
});

it('the first time the pantry is used, Kitchen > Fridge and Kitchen > Freezer are made, once', async () => {
  expect(await paths()).toEqual([]);
  await k.listPantry(true);
  await k.listPantry(true);
  await k.savePantry({ name: 'Milk', quantity: 1 });
  expect(await paths()).toEqual(['Kitchen', 'Kitchen › Freezer', 'Kitchen › Fridge']);
});

it('only opening the pantry, or having food in it, makes the places: other readers of an empty pantry make none', async () => {
  expect((await k.listPantry()).items).toEqual([]);
  expect(await paths()).toEqual([]);
  await k.listPantry(true);
  expect(await paths()).toHaveLength(3);
});

it('a Kitchen the person already has is reused, whatever its case', async () => {
  const things = inventory(db, owner);
  const room = (await things.createPlace({ name: 'kitchen', parent_id: null })).find((p) => p.name === 'kitchen')!;
  await things.createPlace({ name: 'FRIDGE', parent_id: room.id });
  await k.listPantry(true);
  expect(await paths()).toEqual(['kitchen', 'kitchen › Freezer', 'kitchen › FRIDGE']);
});

it('old fridge and freezer food moves into those places; the rest has none; the old spot stays saved', async () => {
  // Food kept the old way, before places.
  const ids: Record<string, number> = {};
  const old: [string, string][] = [['Milk', 'fridge'], ['Peas', 'freezer'], ['Flour', 'pantry'], ['Pepper', 'spices'], ['Tape', 'other']];
  for (const [name, location] of old) {
    const food = (await db.run('INSERT INTO ingredients (owner_id, name, key) VALUES (?, ?, ?)', [owner, name, name.toLowerCase()])).lastId;
    ids[name] = (await db.run('INSERT INTO pantry (owner_id, ingredient_id, location, updated_at) VALUES (?, ?, ?, ?)', [owner, food, location, 'now'])).lastId;
  }
  const items = (await k.listPantry()).items;
  const by = Object.fromEntries(items.map((i) => [i.name, i]));
  expect([by.Milk!.place, by.Peas!.place, by.Flour!.place, by.Pepper!.place, by.Tape!.place]).toEqual(['Kitchen › Fridge', 'Kitchen › Freezer', null, null, null]);
  expect([by.Milk!.location, by.Peas!.location, by.Flour!.location, by.Pepper!.location, by.Tape!.location]).toEqual(['fridge', 'freezer', 'pantry', 'spices', 'other']);
  // A second look moves nothing more, and a place the person took away stays away.
  const things = inventory(db, owner);
  const fridge = (await things.listPlaces()).find((p) => p.path === 'Kitchen › Fridge')!;
  await things.deletePlace(fridge.id);
  expect((await one('milk')).place).toBeNull();
  expect(await paths()).toEqual(['Kitchen', 'Kitchen › Freezer']);
});

it('food goes in any place, at any depth, and one place made inside another', async () => {
  const things = inventory(db, owner);
  await k.listPantry(true);
  const room = (await things.listPlaces()).find((p) => p.path === 'Kitchen')!;
  const cabinets = (await things.createPlace({ name: 'Cabinets', parent_id: room.id })).find((p) => p.path === 'Kitchen › Cabinets')!;
  const bottom = (await things.createPlace({ name: 'Bottom right', parent_id: cabinets.id })).find((p) => p.path === 'Kitchen › Cabinets › Bottom right')!;
  const flour = await k.savePantry({ name: 'Flour', quantity: 2, unit: 'lb', place_id: bottom.id });
  expect(flour).toMatchObject({ place_id: bottom.id, place: 'Kitchen › Cabinets › Bottom right', location: null });
  // Left out, the place stays; null takes it away.
  expect((await k.savePantry({ name: 'Flour', quantity: 3, unit: 'lb' })).place_id).toBe(bottom.id);
  expect((await k.savePantry({ name: 'Flour', quantity: 3, unit: 'lb', place_id: null })).place_id).toBeNull();
  await expect(k.savePantry({ name: 'Flour', place_id: 99999 })).rejects.toMatchObject({ name: 'Problem', status: 404 });
  // Someone else's place is not yours.
  const other = await user('hank');
  const theirs = (await inventory(db, other).createPlace({ name: 'Shed', parent_id: null }))[0]!;
  await expect(k.savePantry({ name: 'Flour', place_id: theirs.id })).rejects.toMatchObject({ status: 404 });
});

it('older callers that say fridge or freezer land in those places', async () => {
  await k.savePantry({ name: 'Milk', location: 'fridge' });
  await k.savePantry({ name: 'Peas', location: 'freezer' });
  await k.savePantry({ name: 'Rice', location: 'pantry' });
  expect([(await one('milk')).place, (await one('peas')).place, (await one('rice')).place]).toEqual(['Kitchen › Fridge', 'Kitchen › Freezer', null]);
  await expect(k.savePantry({ name: 'Rice', location: 'attic' })).rejects.toMatchObject({ status: 400 });
});

it('checking off the grocery list and scanning keep the food where it is, and a new one has no place', async () => {
  const fridge = (await (async () => { await k.listPantry(true); return inventory(db, owner).listPlaces(); })()).find((p) => p.path === 'Kitchen › Fridge')!;
  await k.savePantry({ name: 'Eggs', quantity: 6, place_id: fridge.id });
  const list = await k.addGrocery({ label: 'eggs', quantity: 6 });
  const added = list.find((g) => g.label === 'eggs')!;
  await k.checkOff(added.id, { done: true });
  const milk = await k.addGrocery({ label: 'cheese', quantity: 1 });
  await k.checkOff(milk.find((g) => g.label === 'cheese')!.id, { done: true });
  expect((await one('eggs')).place).toBe('Kitchen › Fridge');
  expect((await one('cheese')).place).toBeNull();
  // The AI connector's add keeps a place too.
  await k.addPantryAmount({ name: 'Eggs', quantity: 2 });
  expect((await one('eggs')).place).toBe('Kitchen › Fridge');
});

it('search names the place', async () => {
  await k.savePantry({ name: 'Butter', location: 'fridge' });
  const found = await search(db, owner, 'butter');
  expect(found.find((r) => r.kind === 'pantry')!.detail).toContain('Kitchen › Fridge');
  // The place can be searched for too.
  expect((await search(db, owner, 'fridge')).some((r) => r.kind === 'pantry' && r.title === 'Butter')).toBe(true);
});

it('a download carries each place as its path, and brings it back, found or made', async () => {
  const things = inventory(db, owner);
  await k.listPantry(true);
  const room = (await things.listPlaces()).find((p) => p.path === 'Kitchen')!;
  const cabinets = (await things.createPlace({ name: 'Cabinets', parent_id: room.id })).find((p) => p.name === 'Cabinets')!;
  const bottom = (await things.createPlace({ name: 'Bottom right', parent_id: cabinets.id })).find((p) => p.name === 'Bottom right')!;
  await k.savePantry({ name: 'Flour', quantity: 2, unit: 'lb', place_id: bottom.id });
  await k.savePantry({ name: 'Milk', location: 'fridge' });
  await k.savePantry({ name: 'Tape', location: 'other' });
  const { files } = await splitDownload((await exportEverything(db, owner)).bytes);
  expect(files['pantry.csv']).toContain('Kitchen › Cabinets › Bottom right');

  const hank = await user('hank');
  const done = await bringInDownload(db, hank, files, ['places', 'pantry']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const theirs = kitchen(db, hank);
  const by = Object.fromEntries((await theirs.listPantry()).items.map((i) => [i.name, i]));
  expect([by.Flour!.place, by.Milk!.place, by.Tape!.place]).toEqual(['Kitchen › Cabinets › Bottom right', 'Kitchen › Fridge', null]);
  expect([by.Milk!.location, by.Tape!.location]).toEqual(['fridge', 'other']);
  // Nothing was made twice by the first look at their pantry.
  expect((await paths(hank)).filter((p) => p === 'Kitchen › Fridge')).toHaveLength(1);
});

it('an older download with only the old spot still comes back: fridge and freezer into those places', async () => {
  await k.savePantry({ name: 'Flour', quantity: 1 });
  const { files } = await splitDownload((await exportEverything(db, owner)).bytes);
  files['pantry.csv'] = 'What,Amount,Unit,Where,Use by,Running low at\r\nMilk,1,,fridge,,\r\nPeas,2,,freezer,,\r\nRice,,,pantry,,\r\n';
  const hank = await user('hank');
  const done = await bringInDownload(db, hank, files, ['pantry']);
  expect(done.kinds.find((x) => x.key === 'pantry')).toMatchObject({ ok: true, fresh: 3 });
  const by = Object.fromEntries((await kitchen(db, hank).listPantry()).items.map((i) => [i.name, i]));
  expect([by.Milk!.place, by.Peas!.place, by.Rice!.place]).toEqual(['Kitchen › Fridge', 'Kitchen › Freezer', null]);
  expect([by.Milk!.location, by.Rice!.location]).toEqual(['fridge', 'pantry']);
});
