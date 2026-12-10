/** Canning and preserving, part 1: the log of batches, the jars in the pantry, the seal check, and use-by quick buttons from the household's own picks. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { migrate } from '../src/migrations.ts';
import { bringBack, deleting, trashOf } from '../src/trash.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let k: Kitchen;
let day = '2046-03-05';
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => day });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
let cellar: number;
let shelf: number;
let freezer: number;

beforeEach(async () => {
  day = '2046-03-05';
  db = memoryDb();
  await migrate(db);
  owner = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('charlie', 'x', 'now')")).lastId;
  k = kitchen(db, owner, clock);
  const place = async (name: string, parent: number | null) => (await db.run('INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (?, ?, ?, ?)', [owner, parent, name, 'now'])).lastId;
  const kitchenRoom = await place('Kitchen', null);
  freezer = await place('Freezer', kitchenRoom);
  cellar = await place('Cellar', null);
  shelf = await place('Shelf', cellar);
});

const food = async (name: string) => (await k.listPantry()).items.find((p) => p.name.toLowerCase() === name.toLowerCase());

it('a water bath batch is logged, its jars land in the pantry at the place picked, and it asks about the seal the next morning', async () => {
  const made = await k.putUp({ what: 'Peaches', method: 'Water bath canning', source: 'Ball book', count: 7, size: 'pint', place_id: shelf });
  expect(made).toMatchObject({ what: 'Peaches', method: 'Water bath canning', source: 'Ball book', count: 7, unit: 'jar', left: 7, seal_state: 'pending', use_by: null, place: 'Cellar › Shelf' });
  const peaches = (await food('Peaches'))!;
  expect(peaches).toMatchObject({ quantity: 7, unit: 'jar', place: 'Cellar › Shelf', expires_on: null });
  // Not asked the same day; asked from the next morning.
  expect((await k.preserving()).seals).toEqual([]);
  expect(await k.sealChecks()).toEqual([]);
  day = '2046-03-06';
  expect((await k.preserving()).seals.map((b) => b.id)).toEqual([made.id]);
  expect((await k.sealChecks()).map((b) => [b.what, b.count])).toEqual([['Peaches', 7]]);
  expect((await k.sealCheck(made.id, {})).seal_state).toBe('done');
  expect(await k.sealChecks()).toEqual([]);
  await expect(k.sealCheck(made.id, {})).rejects.toEqual(problem(400));
});

it('a source is kept only for canning, a freezing batch has no seal check, and a freezer place says when it was frozen', async () => {
  const frozen = await k.putUp({ what: 'Green beans', method: 'Freezing', source: 'Ball book', count: 4, unit: 'container', place_id: freezer, made_on: '2046-03-01' });
  expect(frozen).toMatchObject({ source: null, seal_state: null, unit: 'container' });
  expect(await food('Green beans')).toMatchObject({ in_freezer: true, frozen_on: '2046-03-01' });
  day = '2046-03-09';
  expect(await k.sealChecks()).toEqual([]);
  await expect(k.sealCheck(frozen.id, {})).rejects.toEqual(problem(400));
});

it('no use-by day unless the person sets it, and the quick buttons come only from their own earlier picks for that method', async () => {
  await k.putUp({ what: 'Strawberry jam', method: 'Water bath canning', count: 6, made_on: '2046-01-01' });
  expect((await k.preserving()).quick).toEqual({});
  await k.putUp({ what: 'Dill pickles', method: 'Fridge pickles', count: 2, made_on: '2046-01-10', use_by: '2046-01-30' });
  await k.putUp({ what: 'Salsa', method: 'Water bath canning', count: 3, made_on: '2046-02-01', use_by: '2046-02-11' });
  await k.putUp({ what: 'Peaches', method: 'Water bath canning', count: 3, made_on: '2046-02-02', use_by: '2046-02-12' });
  await k.putUp({ what: 'Plums', method: 'Water bath canning', count: 3, made_on: '2046-02-03', use_by: '2046-03-01' });
  expect((await k.preserving()).quick).toEqual({ 'Fridge pickles': [20], 'Water bath canning': [10, 26] });
});

it('a second batch of the same food is its own batch with its own place and day, and using jars counts it down and notes when it ran out', async () => {
  const first = await k.putUp({ what: 'Peaches', method: 'Water bath canning', count: 3, place_id: shelf, use_by: '2047-03-05' });
  const second = await k.putUp({ what: 'Peaches', method: 'Water bath canning', count: 2, place_id: freezer, use_by: '2047-06-01' });
  const peaches = (await food('Peaches'))!;
  expect(peaches).toMatchObject({ quantity: 5, split: true });
  expect(peaches.batches.map((b) => [b.quantity, b.place, b.expires_on]).sort()).toEqual([[2, 'Kitchen › Freezer', '2047-06-01'], [3, 'Cellar › Shelf', '2047-03-05']]);
  // Use one jar of the first batch in the pantry.
  const shelfPart = peaches.batches.find((b) => b.place === 'Cellar › Shelf')!;
  await k.changeBatch(peaches.id, { batch_id: shelfPart.id, quantity: 2 });
  let log = (await k.preserving()).batches;
  expect(log.find((b) => b.id === first.id)).toMatchObject({ left: 2, ended_on: null });
  expect(log.find((b) => b.id === second.id)).toMatchObject({ left: 2 });
  // Use them all up.
  day = '2046-03-20';
  const now = (await food('Peaches'))!;
  await k.changeBatch(now.id, { batch_id: now.batches.find((b) => b.place === 'Cellar › Shelf')!.id, quantity: 0 });
  log = (await k.preserving()).batches;
  expect(log.find((b) => b.id === first.id)).toMatchObject({ left: 0 });
  expect(log.find((b) => b.id === first.id)!.ended_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(log.find((b) => b.id === second.id)).toMatchObject({ left: 2, ended_on: null });
});

it('seal check with some not sealed: those become their own pantry line in the fridge and the rest stay where they were put', async () => {
  const made = await k.putUp({ what: 'Green beans', method: 'Pressure canning', source: 'My own or family recipe', count: 7, place_id: shelf });
  day = '2046-03-06';
  await expect(k.sealCheck(made.id, { unsealed: 8 })).rejects.toEqual(problem(400));
  const done = await k.sealCheck(made.id, { unsealed: 1 });
  expect(done).toMatchObject({ seal_state: 'done', unsealed: 1, left: 6 });
  expect(await food('Green beans')).toMatchObject({ quantity: 6, place: 'Cellar › Shelf' });
  const odd = (await food("Green beans (didn't seal)"))!;
  expect(odd).toMatchObject({ quantity: 1, unit: 'jar', place: 'Kitchen › Fridge', expires_on: null });
});

it('says what is wrong with a batch that cannot be logged', async () => {
  await expect(k.putUp({ what: '', method: 'Freezing', count: 1 })).rejects.toEqual(problem(400));
  await expect(k.putUp({ what: 'Peaches', method: 'Baking', count: 1 })).rejects.toEqual(problem(400));
  await expect(k.putUp({ what: 'Peaches', method: 'Freezing', count: 0 })).rejects.toEqual(problem(400));
  await expect(k.putUp({ what: 'Peaches', method: 'Freezing', count: 2.5 })).rejects.toEqual(problem(400));
  await expect(k.putUp({ what: 'Peaches', method: 'Freezing', count: 2, place_id: 99999 })).rejects.toEqual(problem(404));
  expect((await k.preserving()).batches).toEqual([]);
});

it('the next-year note is kept and cleared', async () => {
  const made = await k.putUp({ what: 'Salsa', method: 'Other', count: 2 });
  expect((await k.nextYearNote(made.id, 'Double the peppers')).next_year).toBe('Double the peppers');
  expect((await k.nextYearNote(made.id, '')).next_year).toBeNull();
});

it('fixing a batch keeps the count and the pantry line name, and the pantry line is untouched', async () => {
  const made = await k.putUp({ what: 'Peaches', method: 'Water bath canning', source: 'Ball book', count: 7, size: 'pint', place_id: shelf });
  const before = (await food('Peaches'))!;
  const fixed = await k.change(made.id, { what: 'Peaches and plums', source: 'My own or family recipe', made_on: '2046-03-01', size: 'quart', note: 'Less sugar' });
  expect(fixed).toMatchObject({ what: 'Peaches and plums', method: 'Water bath canning', source: 'My own or family recipe', made_on: '2046-03-01', size: 'quart', note: 'Less sugar', count: 7, left: 7, seal_state: 'pending' });
  expect(await food('Peaches and plums')).toBeUndefined();
  expect(await food('Peaches')).toEqual(before);
  await expect(k.change(made.id, { what: '  ' })).rejects.toEqual(problem(400));
  await expect(k.change(made.id, { method: 'Baking' })).rejects.toEqual(problem(400));
  await expect(k.change(made.id, { source: 'A friend' })).rejects.toEqual(problem(400));
  await expect(k.change(99999, { what: 'x' })).rejects.toEqual(problem(404));
});

it('changing the method away from canning clears the source and a seal check still waiting, but not one already answered', async () => {
  const waiting = await k.putUp({ what: 'Salsa', method: 'Pressure canning', source: 'Ball book', count: 3 });
  const moved = await k.change(waiting.id, { method: 'Freezing' });
  expect(moved).toMatchObject({ method: 'Freezing', source: null, seal_state: null });
  day = '2046-03-09';
  expect(await k.sealChecks()).toEqual([]);
  const answered = await k.putUp({ what: 'Jam', method: 'Water bath canning', source: 'USDA guide', count: 4, made_on: '2046-03-01' });
  await k.sealCheck(answered.id, { unsealed: 1 });
  expect(await k.change(answered.id, { method: 'Other' })).toMatchObject({ source: null, seal_state: 'done', unsealed: 1 });
});

it('deleting a batch sends it to the trash, restore brings it back whole, and the pantry food is never touched', async () => {
  const made = await k.putUp({ what: 'Peaches', method: 'Water bath canning', source: 'Ball book', count: 7, place_id: shelf, note: 'Good year' });
  day = '2046-03-06';
  await k.sealCheck(made.id, { unsealed: 1 });
  const pantry = async () => JSON.stringify((await k.listPantry()).items);
  const before = await pantry();
  const now = new Date(2046, 2, 6, 10, 0, 0);
  await deleting(db, { person: owner, area: 'Pantry', table: 'preserve_batches', ids: [made.id], label: 'Peaches', now }, () => k.deleteBatch(made.id));
  expect((await k.preserving()).batches).toEqual([]);
  expect(await pantry()).toBe(before);
  const listed = await trashOf(db, owner, now);
  expect(listed.map((t) => [t.area, t.label])).toEqual([['Pantry', 'Peaches']]);
  await bringBack(db, owner, listed[0]!.id);
  const back = (await k.preserving()).batches;
  expect(back).toHaveLength(1);
  expect(back[0]).toMatchObject({ id: made.id, what: 'Peaches', source: 'Ball book', note: 'Good year', count: 7, unsealed: 1, seal_state: 'done', left: 6 });
  expect(await pantry()).toBe(before);
  await expect(k.deleteBatch(99999)).rejects.toEqual(problem(404));
});

// ---------- part 2: jars, lids and rings as things ----------
const thingOf = async (name: string) => (await db.get<{ id: number; quantity: number | null; low_at: number | null; kind: string }>(
  'SELECT i.id, i.quantity, i.low_at, k.name AS kind FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.name = ?', [name]))!;

it('a jar size is set up from things, a batch takes jars, lids and rings from them, and eating a jar sends an empty jar and its ring back but never the lid', async () => {
  const before = await k.preserving();
  expect(before.supplies).toEqual([]);
  const set = await k.addSupply({ size: 'pint', jar: { make: 12 }, lid: { make: 10, low_at: 4 }, ring: { make: 12 } });
  expect(set[0]).toMatchObject({ size: 'pint', jar: { name: 'Pint jars (empty)', quantity: 12 }, lid: { name: 'Pint lids', quantity: 10, low: false }, ring: { name: 'Pint rings', quantity: 12 } });
  expect((await thingOf('Pint lids')).kind).toBe('Kitchen tools and utensils');
  await expect(k.addSupply({ size: 'Pint', jar: { make: 1 } })).rejects.toEqual(problem(409));
  const gear = (await db.run("INSERT INTO items (owner_id, kind_id, name, quantity, created_at, updated_at) VALUES (?, (SELECT id FROM kinds WHERE name = 'Kitchen tools and utensils'), 'Big canner', 1, 'now', 'now')", [owner])).lastId;
  const made = await k.putUp({ what: 'Peaches', method: 'Water bath canning', count: 7, place_id: shelf, used: { size: 'pint', jars: 7, lids: 7, rings: 7 }, gear_id: gear });
  expect(made).toMatchObject({ size: 'pint', supply_size: 'pint', jars_used: 7, lids_used: 7, rings_used: 7, jars_back: 0, gear: { id: gear, name: 'Big canner' } });
  expect([(await thingOf('Pint jars (empty)')).quantity, (await thingOf('Pint lids')).quantity, (await thingOf('Pint rings')).quantity]).toEqual([5, 3, 5]);
  // Lids are now below the thing's own low amount.
  expect((await k.supplies())[0]!.lid).toMatchObject({ quantity: 3, low_at: 4, low: true });
  // We opened one: a jar leaves the pantry line and an empty jar and ring come back.
  const opened = await k.openOne(made.id);
  expect(opened).toMatchObject({ left: 6, jars_back: 1, rings_back: 1 });
  expect([(await thingOf('Pint jars (empty)')).quantity, (await thingOf('Pint lids')).quantity, (await thingOf('Pint rings')).quantity]).toEqual([6, 3, 6]);
  // Using jars on the pantry line counts too, once, and the next look does not return them again.
  await k.setPantryAmount({ name: 'Peaches', quantity: 3 });
  expect((await k.preserving()).batches[0]).toMatchObject({ left: 3, jars_back: 4 });
  await k.listPantry();
  // Looking moves nothing; settling does, once.
  expect((await thingOf('Pint jars (empty)')).quantity).toBe(6);
  await k.returnJars();
  await k.returnJars();
  expect((await thingOf('Pint jars (empty)')).quantity).toBe(9);
  expect((await thingOf('Pint lids')).quantity).toBe(3);
  // Never more than were taken.
  await k.setPantryAmount({ name: 'Peaches', quantity: 0 });
  await k.returnJars();
  expect([(await thingOf('Pint jars (empty)')).quantity, (await thingOf('Pint rings')).quantity]).toEqual([12, 12]);
  await expect(k.openOne(made.id)).rejects.toEqual(problem(400));
});

it('two looks at once send eaten jars back only once', async () => {
  await k.addSupply({ size: 'quart', jar: { make: 10 }, ring: { make: 10 } });
  await k.putUp({ what: 'Dill pickles', method: 'Water bath canning', count: 6, place_id: shelf, used: { size: 'quart', jars: 6, rings: 6 } });
  expect((await thingOf('Quart jars (empty)')).quantity).toBe(4);
  await k.setPantryAmount({ name: 'Dill pickles', quantity: 2 });
  await Promise.all([k.preserving(), k.listPantry(), k.preserving(), k.listPantry()]);
  expect([(await thingOf('Quart jars (empty)')).quantity, (await thingOf('Quart rings')).quantity]).toEqual([4, 4]);
  await Promise.all([k.returnJars(), k.returnJars(), k.returnJars()]);
  expect([(await thingOf('Quart jars (empty)')).quantity, (await thingOf('Quart rings')).quantity]).toEqual([8, 8]);
});

it('a batch only ever uses its own part of the food', async () => {
  const a = await k.putUp({ what: 'Plum jam', method: 'Water bath canning', count: 3, place_id: shelf });
  const b = await k.putUp({ what: 'Plum jam', method: 'Water bath canning', count: 4, place_id: shelf });
  expect([(await k.batch(a.id)).left, (await k.batch(b.id)).left]).toEqual([3, 4]);
  // A's jars are all eaten: A reads 0 and B keeps its own 4.
  await k.openOne(a.id); await k.openOne(a.id); await k.openOne(a.id);
  expect([(await k.batch(a.id)).left, (await k.batch(b.id)).left]).toEqual([0, 4]);
  // A seal check on A never takes jars out of B.
  await k.sealCheck(b.id, { unsealed: 0 });
  expect((await k.batch(b.id)).left).toBe(4);
});

it('jars never come back beyond what was taken', async () => {
  await k.addSupply({ size: 'half pint', jar: { make: 2 } });
  const made = await k.putUp({ what: 'Fig jam', method: 'Fridge pickles', count: 5, place_id: shelf, used: { size: 'half pint', jars: 5 } });
  expect(made.jars_used).toBe(2);
  expect((await thingOf('Half pint jars (empty)')).quantity).toBe(0);
  await k.setPantryAmount({ name: 'Fig jam', quantity: 0 });
  await k.returnJars();
  expect((await thingOf('Half pint jars (empty)')).quantity).toBe(2);
});

it('looking at the log changes nothing', async () => {
  await k.addSupply({ size: 'pint', jar: { make: 5 } });
  await k.putUp({ what: 'Beets', method: 'Pressure canning', count: 3, place_id: shelf, used: { size: 'pint', jars: 3 } });
  await k.setPantryAmount({ name: 'Beets', quantity: 0 });
  const looked = await k.preserving({ things: false });
  expect(looked.supplies).toEqual([]);
  expect(looked.batches[0]!.gear).toBeNull();
  expect((await thingOf('Pint jars (empty)')).quantity).toBe(2);
});

it('a household with no jar sizes sees no change, and a size or thing that is not theirs is refused', async () => {
  const made = await k.putUp({ what: 'Salsa', method: 'Water bath canning', count: 3 });
  expect(made).toMatchObject({ supply_size: null, jars_used: 0, gear: null });
  expect((await k.preserving()).supplies).toEqual([]);
  await expect(k.putUp({ what: 'Salsa', method: 'Water bath canning', count: 3, used: { size: 'quart', jars: 3 } })).rejects.toEqual(problem(404));
  await expect(k.putUp({ what: 'Salsa', method: 'Water bath canning', count: 3, gear_id: 99999 })).rejects.toEqual(problem(404));
  await expect(k.addSupply({ size: 'quart' })).rejects.toEqual(problem(400));
  await expect(k.addSupply({ size: 'quart', jar: { make: 3 } }, { linked: true })).rejects.toEqual(problem(403)); // a key never makes a new thing
  await expect(k.addSupply({ size: 'quart', jar: { item_id: 99999 } })).rejects.toEqual(problem(404));
  const other = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('hank', 'x', 'now')")).lastId;
  const theirs = await kitchen(db, other, clock).addSupply({ size: 'pint', jar: { make: 5 } });
  await expect(k.addSupply({ size: 'quart', jar: { item_id: (await db.get<{ id: number }>('SELECT jar_item_id AS id FROM preserve_supplies WHERE id = ?', [theirs[0]!.id]))!.id } })).rejects.toEqual(problem(404));
});

it('a jar that is not found in the pantry sends nothing back', async () => {
  await k.addSupply({ size: 'pint', jar: { make: 6 } });
  const made = await k.putUp({ what: 'Pickles', method: 'Water bath canning', count: 2, used: { size: 'pint', jars: 2 } });
  expect((await thingOf('Pint jars (empty)')).quantity).toBe(4);
  // The pantry food is deleted: the batch no longer finds its jars, so none go back.
  await db.run('DELETE FROM pantry WHERE id = (SELECT pantry_id FROM preserve_batches WHERE id = ?)', [made.id]);
  await k.preserving();
  expect((await thingOf('Pint jars (empty)')).quantity).toBe(4);
});
