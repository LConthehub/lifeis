/** Batteries on a thing, and putting them on the grocery list once. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { inventory, type Inventory } from '../src/inventory.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let things: Inventory;
let k: Kitchen;
let kind: number;
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  const owner = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('owner', 'x', 'now')")).lastId;
  things = inventory(db, owner);
  k = kitchen(db, owner);
  kind = (await things.createKind({ name: 'Household' }))[0]!.id;
});

it('keeps the size and count, changes them, and takes them away', async () => {
  const remote = await things.createItem({ kind_id: kind, name: 'TV remote' });
  expect(remote.batteries).toBeNull();
  const saved = await things.updateItem(remote.id, { name: 'TV remote', batteries: { size: 'AAA', count: 2 } });
  expect(saved.batteries).toEqual({ size: 'AAA', count: 2 });
  // A change to something else leaves them alone.
  expect((await things.updateItem(remote.id, { name: 'TV remote', note: 'Shelf' })).batteries).toEqual({ size: 'AAA', count: 2 });
  expect((await things.updateItem(remote.id, { name: 'TV remote', batteries: { size: 'CR2032', count: null } })).batteries).toEqual({ size: 'CR2032', count: null });
  expect((await things.listItems())[0]!.batteries).toEqual({ size: 'CR2032', count: null });
  expect((await things.updateItem(remote.id, { name: 'TV remote', batteries: null })).batteries).toBeNull();
  const made = await things.createItem({ kind_id: kind, name: 'Fire truck', batteries: { size: 'AA', count: 3 } });
  expect(made.batteries).toEqual({ size: 'AA', count: 3 });
});

it('refuses a count below 1', async () => {
  const toy = await things.createItem({ kind_id: kind, name: 'Fire truck' });
  await expect(things.updateItem(toy.id, { name: 'Fire truck', batteries: { size: 'AA', count: 0 } })).rejects.toEqual(problem(400));
  await expect(things.updateItem(toy.id, { name: 'Fire truck', batteries: { size: 'AA', count: 1.5 } })).rejects.toEqual(problem(400));
});

it('adds one grocery line, with the count and what it is for, and not a second', async () => {
  const first = await k.addGroceryOnce({ label: 'AA batteries', quantity: 4, note: 'For TV remote' });
  expect(first.added).toBe(true);
  const line = first.items.filter((i) => i.label === 'AA batteries');
  expect(line).toHaveLength(1);
  expect(line[0]!.quantity).toBe(4);
  expect(line[0]!.note).toBe('For TV remote');
  const again = await k.addGroceryOnce({ label: 'AA batteries', quantity: 2 });
  expect(again.added).toBe(false);
  expect(again.items.filter((i) => i.label === 'AA batteries')).toHaveLength(1);
  // Another size is its own line.
  expect((await k.addGroceryOnce({ label: '9V batteries' })).added).toBe(true);
  expect((await k.addGroceryOnce({ label: 'CR2032 batteries', quantity: null })).items.filter((i) => /batteries/.test(i.label))).toHaveLength(3);
});

it('adds the line again once the first was checked off', async () => {
  const first = await k.addGroceryOnce({ label: 'AAA batteries', quantity: 2 });
  const id = first.items.find((i) => i.label === 'AAA batteries')!.id;
  await db.run('UPDATE grocery SET done = 1 WHERE id = ?', [id]);
  const again = await k.addGroceryOnce({ label: 'AAA batteries', quantity: 2 });
  expect(again.added).toBe(true);
  expect(again.items.filter((i) => i.label === 'AAA batteries')).toHaveLength(2);
});

it('a battery line is household, not food, in English and Spanish', async () => {
  const { snapRule } = await import('../src/snap.ts');
  for (const label of ['AA batteries', '9V batteries', 'CR2032 batteries', 'Pilas AA', 'Pilas CR2032']) expect(snapRule(label)).toBe('no');
});

it('checking off a battery line puts nothing in the pantry and makes no food', async () => {
  const foods = async () => (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM ingredients'))!.n;
  const before = await foods();
  const added = await k.addGroceryOnce({ label: 'AAA batteries', quantity: 2 });
  const line = added.items.find((i) => i.label === 'AAA batteries')!;
  expect((await db.get<{ ingredient_id: number | null }>('SELECT ingredient_id FROM grocery WHERE id = ?', [line.id]))!.ingredient_id).toBeNull();
  const ticked = await k.checkOff(line.id, { done: true, put_away: true });
  expect(ticked.put_away).toBeNull();
  expect((await k.listPantry()).items).toHaveLength(0);
  expect(await foods()).toBe(before);
});
