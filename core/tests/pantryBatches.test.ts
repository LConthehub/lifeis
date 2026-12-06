/** Pantry batches: Split, Move and Opened, the built-in opened list, using food up in order, the download, and the connector's use-by day. */
import { beforeEach, expect, it } from 'vitest';
import { callTool, type Live } from '../src/connector.ts';
import type { Db } from '../src/db.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { openedUseByDays } from '../src/opened.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let k: Kitchen;
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const one = async (name: string) => (await k.listPantry()).items.find((i) => i.name.toLowerCase() === name)!;
const spot = async (path: string) => { await k.listPantry(); return (await db.get<{ id: number }>("SELECT id FROM places WHERE name = ?", [path.split(" › ").pop()!]))!.id; };
const shape = (item: Awaited<ReturnType<typeof one>>) => item.batches.map((b): (string | null | undefined)[] => [b.amount, b.place?.split(' › ').pop(), b.opened_on, b.expires_on]);

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('charlie', 'x', 'adult', 'now')")).lastId;
  k = kitchen(db, owner, clock);
  await k.listPantry(true);
});

it('the built-in opened list has a number for common foods and none for the rest', () => {
  expect(['Mayo', 'mayonnaise', 'Milk', 'Salsa', 'pasta sauce', 'Deli turkey', 'canned beans', 'Flour', 'Rice'].map(openedUseByDays)).toEqual([60, 60, 7, 7, 7, 5, 4, null, null]);
});

it('a food is one batch until Split; Split makes a second batch with the same place and days', async () => {
  await k.savePantry({ name: 'Mayo', quantity: 3, unit: 'jar', location: 'fridge', expires_on: '2046-09-01' });
  const before = await one('mayo');
  expect([before.split, before.batches.length, before.batches[0]!.id]).toEqual([false, 1, 0]);
  const split = await k.splitBatch(before.id, { quantity: 1 });
  expect([split.split, split.quantity, split.amount, split.batches.length]).toEqual([true, 3, '3 jars', 2]);
  expect(shape(split)).toEqual([['2 jars', 'Fridge', null, '2046-09-01'], ['1 jar', 'Fridge', null, '2046-09-01']]);
  await expect(k.splitBatch(before.id, { batch_id: split.batches[0]!.id, quantity: 2 })).rejects.toEqual(problem(400));
  await expect(k.splitBatch(before.id, { quantity: 1 })).rejects.toEqual(problem(400)); // two batches: pick one
  await expect(k.splitBatch(99999, { quantity: 1 })).rejects.toEqual(problem(404));
});

it('Opened sets today, suggests the listed days (the earlier of that and the printed day wins), and can be given a day', async () => {
  await k.savePantry({ name: 'Mayo', quantity: 3, unit: 'jar', location: 'fridge', expires_on: '2046-09-01' });
  const opened = await k.openBatch((await one('mayo')).id, { quantity: 1 });
  expect(opened.open_days).toBe(60);
  expect(shape(opened)).toEqual([['1 jar', 'Fridge', '2046-03-05', '2046-05-04'], ['2 jars', 'Fridge', null, '2046-09-01']]);
  // Its own printed day is sooner than the suggestion: that one wins.
  await k.savePantry({ name: 'Milk', quantity: 1, unit: 'jug', location: 'fridge', expires_on: '2046-03-08' });
  expect((await k.openBatch((await one('milk')).id, {})).expires_on).toBe('2046-03-08');
  // A food that is not on the list gets no suggestion: nothing changes, or the person's day is used.
  await k.savePantry({ name: 'Flour', quantity: 1, unit: 'bag' });
  const flour = await k.openBatch((await one('flour')).id, {});
  expect([flour.open_days, flour.expires_on, flour.opened_on]).toEqual([null, null, '2046-03-05']);
  expect((await k.openBatch(flour.id, { expires_on: '2046-04-01' })).expires_on).toBe('2046-04-01');
  // Food with no amount can be opened too.
  await k.savePantry({ name: 'Salsa', location: 'fridge' });
  expect((await k.openBatch((await one('salsa')).id, {})).expires_on).toBe('2046-03-12');
});

it('Move asks how many: 1 of 3 goes to the fridge as its own batch; moving the rest joins it', async () => {
  await k.savePantry({ name: 'Bagels', quantity: 3, unit: 'bag', location: 'freezer', frozen_on: '2046-02-01' });
  const fridge = await spot('Fridge');
  const first = await one('bagels');
  const moved = await k.moveBatch(first.id, { batch_id: 0, quantity: 1, place_id: fridge });
  expect(shape(moved).sort()).toEqual([['1 bag', 'Fridge', null, null], ['2 bags', 'Freezer', null, null]]);
  expect(moved.batches.find((b) => !b.in_freezer)).toMatchObject({ thawed_on: '2046-03-05', frozen_on: '2046-02-01' });
  const back = await k.moveBatch(first.id, { batch_id: moved.batches.find((b) => b.in_freezer)!.id, quantity: 1, place_id: fridge });
  expect(back.batches.map((b) => b.amount).sort()).toEqual(['1 bag', '2 bags']);
  const all = await k.moveBatch(first.id, { batch_id: back.batches.find((b) => b.in_freezer)!.id, place_id: fridge });
  expect([all.split, all.in_freezer, all.amount, all.place]).toEqual([false, false, '3 bags', 'Kitchen › Fridge']);
  await expect(k.moveBatch(first.id, { place_id: fridge })).rejects.toEqual(problem(400)); // already there
  // Back into a freezer: frozen today, no longer thawing.
  const refrozen = await k.moveBatch(first.id, { place_id: await spot('Freezer') });
  expect([refrozen.frozen_on, refrozen.thawed_on, refrozen.in_freezer]).toEqual(['2046-03-05', null, true]);
});

it('using food up takes opened batches first, then the soonest use-by, and undo puts it back', async () => {
  await k.savePantry({ name: 'Eggs', quantity: 12, location: 'fridge', expires_on: '2046-03-20' });
  const eggs = await one('eggs');
  const parts = await k.splitBatch(eggs.id, { quantity: 4 });
  const small = parts.batches.find((b) => b.quantity === 4);
  await k.changeBatch(eggs.id, { batch_id: small!.id, expires_on: '2046-03-10' });
  expect(shape(await one('eggs'))).toEqual([['4', 'Fridge', null, '2046-03-10'], ['8', 'Fridge', null, '2046-03-20']]);
  const recipe = (await k.createRecipe({ title: 'Omelet', ingredients_text: '5 eggs' })).id;
  const done = await k.cook({ recipe_id: recipe });
  // Soonest first: all 4 of the sooner batch, then 1 of the other.
  const after = await one('eggs');
  expect([after.quantity, after.split, after.batches[0]!.quantity, after.batches[0]!.expires_on, after.expires_on]).toEqual([7, false, 7, '2046-03-20', '2046-03-20']);
  await k.undoCook({ taken: done.taken });
  expect((await one('eggs')).quantity).toBe(12);

  // An opened batch goes first even when another has an earlier day.
  const again = await one('eggs');
  const split = await k.splitBatch(again.id, { quantity: 6 });
  const other = split.batches.find((b) => b.quantity === 6)!;
  await k.changeBatch(again.id, { batch_id: other.id, expires_on: '2046-03-06' });
  const ids = (await one('eggs')).batches;
  const late = ids.find((b) => b.expires_on !== '2046-03-06')!;
  await k.openBatch(again.id, { batch_id: late.id });
  await k.cook({ recipe_id: recipe });
  const left = await one('eggs');
  expect(left.batches.map((b) => [b.quantity, b.opened_on ? 'opened' : 'closed'])).toEqual([[1, 'opened'], [6, 'closed']]);
});

it('setting or adding an amount follows the batches, and saving a split food keeps them', async () => {
  await k.savePantry({ name: 'Rice', quantity: 4, unit: 'bag', location: 'pantry' });
  await k.splitBatch((await one('rice')).id, { quantity: 2 });
  await k.setPantryAmount({ name: 'rice', quantity: 3 });
  expect((await one('rice')).batches.map((b) => b.quantity).sort()).toEqual([1, 2]);
  await k.addPantryAmount({ name: 'rice', quantity: 2, unit: 'bag' });
  expect([(await one('rice')).quantity, (await one('rice')).split]).toEqual([5, true]);
  await k.savePantry({ name: 'Rice', quantity: 5, unit: 'bag', low_at: 1, place_id: null });
  expect([(await one('rice')).split, (await one('rice')).low_at]).toEqual([true, 1]);
  // Using it all up leaves the food at none, in one piece.
  await k.setPantryAmount({ name: 'rice', quantity: 0 });
  expect([(await one('rice')).quantity, (await one('rice')).split]).toEqual([0, false]);
});

it('the download keeps each batch, and joining foods keeps both foods batches', async () => {
  await k.savePantry({ name: 'Mayo', quantity: 3, unit: 'jar', location: 'fridge', expires_on: '2046-09-01' });
  await k.openBatch((await one('mayo')).id, { quantity: 1 });
  const { files } = await splitDownload((await exportEverything(db, owner)).bytes);
  expect(files['pantry.csv']!.match(/Mayo/g)).toHaveLength(2);
  const hank = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('hank', 'x', 'adult', 'now')")).lastId;
  const done = await bringInDownload(db, hank, files, ['places', 'pantry']);
  for (const kind of done.kinds) expect(kind.ok).toBe(true);
  const back = (await kitchen(db, hank, clock).listPantry()).items.find((i) => i.name === 'Mayo')!;
  expect([back.quantity, back.split]).toEqual([3, true]);
  expect(shape(back).sort()).toEqual([['1 jar', 'Fridge', '2046-03-05', '2046-05-04'], ['2 jars', 'Fridge', null, '2046-09-01']]);

  await k.savePantry({ name: 'Aioli', quantity: 1, unit: 'jar', location: 'fridge' });
  const foods = await k.foods();
  await k.sayIsSame(foods.find((f) => f.name === 'Aioli')!.id, foods.find((f) => f.name === 'Mayo')!.id);
  const joined = await one('mayo');
  expect([joined.quantity, joined.batches.length]).toEqual([4, 3]);
});

it('add_to_pantry takes a use-by day: set on new food or food with none, and the earlier one kept; get_pantry lists the batches', async () => {
  const live: Live = { id: 1, owner, name: 'Claude', sections: ['kitchen'], may_add: true, may_change_pantry: false };
  await db.run("INSERT INTO ai_connections (id, owner_id, client_id, app_name, name, sections, may_add, may_change_pantry, access_hash, refresh_hash, created_at) VALUES (1, ?, 'c1', 'Claude', 'Claude', 'kitchen', 1, 0, 'a', 'r', 'now')", [owner]);
  const call = (tool: string, args: Record<string, unknown>) => callTool(db, clock, live, tool, args);
  expect(await call('add_to_pantry', { items: [{ name: 'Yogurt', amount: 2, date: '2046-03-20' }] })).toContain('use by 2046-03-20');
  expect((await one('yogurt')).expires_on).toBe('2046-03-20');
  expect(await call('add_to_pantry', { items: [{ name: 'Yogurt', amount: 1, date: '2046-04-10' }] })).toContain('keeps its use-by day 2046-03-20');
  expect((await one('yogurt')).expires_on).toBe('2046-03-20');
  await call('add_to_pantry', { items: [{ name: 'Yogurt', amount: 1, date: '2046-03-12' }] });
  expect((await one('yogurt')).expires_on).toBe('2046-03-12');
  await expect(call('add_to_pantry', { items: [{ name: 'Beans', date: 'soon' }] })).rejects.toThrow(/is a day/);
  await k.splitBatch((await one('yogurt')).id, { quantity: 1 });
  const said = await call('get_pantry', {});
  expect(said).toContain('"batches"');
  expect(said).toContain('"use_by":"2046-03-12"');
});
