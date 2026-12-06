/** Pantry batches: no path loses or doubles an amount. Refused actions change nothing, ids stay put, and the total always equals the batches. */
import { beforeEach, expect, it } from 'vitest';
import { callTool, type Live } from '../src/connector.ts';
import type { Db } from '../src/db.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { prep } from '../src/prep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let k: Kitchen;
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const one = async (name: string) => (await k.listPantry()).items.find((i) => i.name.toLowerCase() === name)!;
const fridgeId = async () => (await k.listPantry()).fridges[0]!.id;
const freezerId = async () => (await db.get<{ id: number }>("SELECT id FROM places WHERE name = 'Freezer'"))!.id;
const live: Live = { id: 1, owner: 0, name: 'Claude', sections: ['kitchen'], may_add: true, may_change_pantry: true };
const call = (tool: string, args: Record<string, unknown>) => callTool(db, clock, { ...live, owner }, tool, args);

/** The food's total is its batches added up, exactly, for every food. */
const sound = async () => {
  for (const item of (await k.listPantry()).items) {
    if (!item.split || item.quantity === null) continue;
    const sum = item.batches.reduce((s, b) => s + (b.quantity ?? 0), 0);
    expect(Math.abs(sum - item.quantity), `${item.name}: ${item.quantity} against ${sum}`).toBeLessThan(1e-9);
  }
};

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('charlie', 'x', 'adult', 'now')")).lastId;
  await db.run("INSERT INTO ai_connections (id, owner_id, client_id, app_name, name, sections, may_add, may_change_pantry, access_hash, refresh_hash, created_at) VALUES (1, ?, 'c1', 'Claude', 'Claude', 'kitchen', 1, 1, 'a', 'r', 'now')", [owner]);
  k = kitchen(db, owner, clock);
  await k.listPantry(true);
});

it('a food with no amount cannot be split, and nothing changes', async () => {
  await k.savePantry({ name: 'Salsa', location: 'fridge' });
  const salsa = await one('salsa');
  await expect(k.splitBatch(salsa.id, { quantity: 1 })).rejects.toEqual(problem(400));
  expect([(await one('salsa')).split, (await one('salsa')).quantity]).toEqual([false, null]);
});

it('add_to_pantry with a bad item anywhere adds nothing, so a retry cannot double the others', async () => {
  await k.savePantry({ name: 'Flour', quantity: 1, unit: 'bag' });
  await expect(call('add_to_pantry', { items: [{ name: 'Flour', amount: 2, unit: 'bag' }, { name: 'Eggs', amount: 12 }, { name: 'Beans', date: '2046-02-31' }] })).rejects.toThrow(/Item 3/);
  await expect(call('add_to_pantry', { items: [{ name: 'Flour', amount: 2, unit: 'bag' }, { name: 'Beans', amount: -1 }] })).rejects.toThrow(/Nothing was added/);
  await expect(call('add_to_pantry', { items: [{ name: 'Flour', amount: 2, unit: 'bag' }, { name: 'Beans', place: 'Moon base' }] })).rejects.toThrow(/Nothing was added/);
  expect((await one('flour')).quantity).toBe(1);
  expect(await one('eggs')).toBeUndefined();
});

it('moving a thawed batch back into a freezer clears the use-by day the thaw gave it', async () => {
  await k.savePantry({ name: 'Ground beef', quantity: 2, unit: 'lb', location: 'freezer', frozen_on: '2046-02-01' });
  const beef = await one('ground beef');
  const thawed = await k.moveBatch(beef.id, { place_id: await fridgeId() });
  expect([thawed.expires_on, thawed.thawed_on]).toEqual(['2046-03-06', '2046-03-05']);
  const again = await k.moveBatch(beef.id, { place_id: await freezerId() });
  expect([again.expires_on, again.thawed_on, again.frozen_on, again.in_freezer]).toEqual([null, null, '2046-03-05', true]);
});

it('new groceries go to the part that is not frozen and not opened, else the part used last; place and day go on that part', async () => {
  await k.savePantry({ name: 'Peas', quantity: 6, unit: 'bag', location: 'freezer' });
  const id = (await one('peas')).id;
  await k.moveBatch(id, { quantity: 2, place_id: await fridgeId() });
  await k.openBatch(id, { batch_id: (await one('peas')).batches.find((b) => !b.in_freezer)!.id, quantity: 1, expires_on: '2046-03-09' });
  await call('add_to_pantry', { items: [{ name: 'Peas', amount: 3, unit: 'bag', date: '2046-04-01' }] });
  const peas = await one('peas');
  expect(peas.quantity).toBe(9);
  // The closed fridge batch (1 bag) took the three; the frozen and the opened ones did not change.
  expect(peas.batches.map((b) => [b.amount, b.in_freezer, Boolean(b.opened_on), b.expires_on]).sort()).toEqual([
    ['1 bag', false, true, '2046-03-09'], ['4 bags', false, false, '2046-04-01'], ['4 bags', true, false, null]]);
  await sound();
  // Two plain parts: the one used last takes it, and a place named lands on that part, not the other.
  await k.savePantry({ name: 'Corn', quantity: 4, unit: 'bag' });
  await k.splitBatch((await one('corn')).id, { quantity: 1 });
  await call('add_to_pantry', { items: [{ name: 'Corn', amount: 1, unit: 'bag', place: 'Kitchen › Freezer' }] });
  const corn = await one('corn');
  expect(corn.batches.map((b) => [b.amount, b.place ?? null]).sort()).toEqual([['2 bags', 'Kitchen › Freezer'], ['3 bags', null]]);
  await sound();
});

it('a split food cannot have its unit changed or its amount cleared from the food form, but an amount edit works', async () => {
  await k.savePantry({ name: 'Rice', quantity: 4, unit: 'bag' });
  await k.splitBatch((await one('rice')).id, { quantity: 1 });
  await expect(k.savePantry({ name: 'Rice', quantity: 4, unit: 'lb' })).rejects.toEqual(problem(400));
  await expect(k.savePantry({ name: 'Rice', quantity: null, unit: 'bag' })).rejects.toEqual(problem(400));
  expect((await one('rice')).batches.length).toBe(2);
  await k.savePantry({ name: 'Rice', quantity: 2, unit: 'bag' });
  expect([(await one('rice')).quantity, (await one('rice')).split]).toEqual([2, true]);
  await sound();
});

it('joining a food with no amount into a 5 lb freezer food keeps it frozen and keeps its amount', async () => {
  await k.savePantry({ name: 'Roast', quantity: 5, unit: 'lb', location: 'freezer', frozen_on: '2046-02-01' });
  await k.savePantry({ name: 'Joint', location: 'fridge' });
  const foods = await k.foods();
  await k.sayIsSame(foods.find((f) => f.name === 'Roast')!.id, foods.find((f) => f.name === 'Joint')!.id);
  const joined = await one('joint');
  expect([joined.quantity, joined.unit, joined.in_freezer, joined.frozen_on, joined.place]).toEqual([5, 'lb', true, '2046-02-01', 'Kitchen › Freezer']);
  await sound();
});

it('batch ids and creation stay put when another batch changes, and parts add up to the total exactly', async () => {
  await k.savePantry({ name: 'Oil', quantity: 1, unit: 'l' });
  const id = (await one('oil')).id;
  await k.splitBatch(id, { quantity: 0.3333 });
  const first = (await one('oil')).batches;
  const was = await db.all<{ id: number; created_at: string }>('SELECT id, created_at FROM pantry_batches WHERE pantry_id = ? ORDER BY id', [id]);
  await k.changeBatch(id, { batch_id: first[0]!.id, expires_on: '2046-05-01' });
  await k.splitBatch(id, { batch_id: first.find((b) => b.id !== first[0]!.id)!.id, quantity: 0.1111 });
  const now = await db.all<{ id: number; created_at: string }>('SELECT id, created_at FROM pantry_batches WHERE pantry_id = ? ORDER BY id', [id]);
  expect(now.slice(0, 2)).toEqual(was);
  const sum = (await one('oil')).batches.reduce((s, b) => s + b.quantity!, 0);
  expect(sum).toBeCloseTo((await one('oil')).quantity!, 9);
  await sound();
});

it('the total equals the batches after every kind of action', async () => {
  await k.savePantry({ name: 'Eggs', quantity: 12, unit: 'egg', location: 'fridge', expires_on: '2046-03-20' });
  const id = (await one('eggs')).id;
  await sound();
  await k.splitBatch(id, { quantity: 4 }); await sound();
  await k.moveBatch(id, { batch_id: (await one('eggs')).batches[0]!.id, quantity: 1, place_id: await freezerId() }); await sound();
  await k.openBatch(id, { batch_id: (await one('eggs')).batches.find((b) => !b.in_freezer)!.id, quantity: 2 }); await sound();
  await k.changeBatch(id, { batch_id: (await one('eggs')).batches[0]!.id, quantity: 2.5 }); await sound();
  const recipe = (await k.createRecipe({ title: 'Omelet', ingredients_text: '5 egg eggs' })).id;
  const done = await k.cook({ recipe_id: recipe }); await sound();
  await k.undoCook({ taken: done.taken }); await sound();
  await k.addPantryAmount({ name: 'eggs', quantity: 3, unit: 'egg' }); await sound();
  await k.setPantryAmount({ name: 'eggs', quantity: 7 }); await sound();
  await k.savePantry({ name: 'Eggs', quantity: 9, unit: 'egg' }); await sound();
  await call('add_to_pantry', { items: [{ name: 'Eggs', amount: 1, unit: 'egg' }] }); await sound();
  await k.savePantry({ name: 'Eggnog', quantity: 2, unit: 'egg' });
  const foods = await k.foods();
  await k.sayIsSame(foods.find((f) => f.name === 'Eggnog')!.id, foods.find((f) => f.name === 'Eggs')!.id); await sound();
  expect((await one('eggs')).quantity).toBe(12);
});

it('the download brings back a split food with its places and days, and a first row of 0 does not drop the rows after it', async () => {
  await k.savePantry({ name: 'Stew', quantity: 3, unit: 'tub', location: 'freezer', frozen_on: '2046-02-01' });
  await k.moveBatch((await one('stew')).id, { quantity: 1, place_id: await fridgeId() });
  const { files } = await splitDownload((await exportEverything(db, owner)).bytes);
  const hank = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('hank', 'x', 'adult', 'now')")).lastId;
  expect((await bringInDownload(db, hank, files, ['places', 'pantry'])).kinds.every((x) => x.ok)).toBe(true);
  const back = (await kitchen(db, hank, clock).listPantry()).items.find((i) => i.name === 'Stew')!;
  expect(back.quantity).toBe(3);
  expect(back.batches.map((b) => [b.amount, b.place, b.frozen_on, b.thawed_on]).sort()).toEqual([
    ['1 tub', 'Kitchen › Fridge', '2046-02-01', '2046-03-05'], ['2 tubs', 'Kitchen › Freezer', '2046-02-01', null]]);
  // A download whose first row for a food has no amount.
  const odd = { 'pantry.csv': 'What,Amount,Unit,Where,Use by\r\nBeans,,can,Fridge,\r\nBeans,2,can,Fridge,2046-04-01\r\nBeans,1,can,Freezer,\r\n' };
  const sam = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('sam', 'x', 'adult', 'now')")).lastId;
  await bringInDownload(db, sam, odd, ['pantry']);
  const beans = (await kitchen(db, sam, clock).listPantry()).items.find((i) => i.name === 'Beans')!;
  expect(beans.quantity).toBe(3);
  await bringInDownload(db, sam, odd, ['pantry']);
});

it('thaw reminders: a split food with a frozen batch is reminded for the frozen amount, and one already thawing is not', async () => {
  await k.savePantry({ name: 'Turkey', quantity: 10, unit: 'lb', location: 'freezer' });
  const bird = (await k.createRecipe({ title: 'Roast bird', ingredients_text: '8 lb turkey' })).id;
  const meal = (await k.addPlan({ day: '2046-03-12', meal: 'dinner', recipe_id: bird })).id;
  const id = (await one('turkey')).id;
  await k.splitBatch(id, { quantity: 4 });
  const ask = () => prep(db, owner, clock).due('2046-03-05', '2046-03-12').then((all) => all.filter((c) => c.meal_id === meal && c.source === 'thaw'));
  expect((await ask()).length).toBe(1);
  await k.moveBatch(id, { batch_id: (await one('turkey')).batches.find((b) => b.quantity === 4)!.id, place_id: await fridgeId() });
  expect((await ask()).length).toBe(0);
  // A plain row in the freezer with a stale thawed day still gets its reminder.
  await k.savePantry({ name: 'Duck', quantity: 2, unit: 'lb', location: 'freezer' });
  await db.run("UPDATE pantry SET thawed_on = '2046-01-01' WHERE ingredient_id = (SELECT id FROM ingredients WHERE name = 'Duck')");
  const duck = (await k.createRecipe({ title: 'Duck dinner', ingredients_text: '2 lb duck' })).id;
  const dm = (await k.addPlan({ day: '2046-03-08', meal: 'dinner', recipe_id: duck })).id;
  expect((await prep(db, owner, clock).due('2046-03-05', '2046-03-08')).some((c) => c.meal_id === dm && c.source === 'thaw')).toBe(true);
});
