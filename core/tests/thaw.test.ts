/** Frozen food: "Move to thaw", thaw reminders from the meal plan, the download, and the AI connector reading and naming places. */
import { beforeEach, expect, it } from 'vitest';
import { callTool, type Live } from '../src/connector.ts';
import type { Db } from '../src/db.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { prep, prepDue } from '../src/prep.ts';
import { coldWaterWords, thawLead, thawUseByDays } from '../src/thaw.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let k: Kitchen;
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const one = async (name: string) => (await k.listPantry()).items.find((i) => i.name.toLowerCase() === name)!;
const fridgeId = async () => (await k.listPantry()).fridges[0]!.id;
/** Move food out of a freezer into the fridge, the way the app does. */
const thaw = async (name: string, quantity?: number, place?: number) => { const item = await one(name); return k.moveBatch(item.id, { batch_id: item.batches.find((b) => b.in_freezer)?.id ?? item.batches[0]!.id, quantity, place_id: place ?? await fridgeId() }); };

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('charlie', 'x', 'adult', 'now')")).lastId;
  k = kitchen(db, owner, clock);
  await k.listPantry(true);
});

it('the owner\'s numbers: tofu 3 days, ground meat and poultry 1, roasts and chops 3, anything else none', () => {
  expect(['Tofu', 'extra firm tofu', 'ground beef', 'Ground turkey', 'chicken thighs', 'pork roast', 'lamb chops', 'turkey', 'peas', 'bread'].map((name) => thawUseByDays(name)))
    .toEqual([3, 3, 1, 1, 1, 3, 3, 1, null, null]);
  // A big item thaws first (one day per 5 lb), and the owner's days count from then.
  expect([thawUseByDays('turkey', 14, 'lb'), thawUseByDays('turkey', 4, 'lb'), thawUseByDays('pork roast', 6, 'lb'), thawUseByDays('peas', 20, 'lb')]).toEqual([4, 1, 5, null]);
  expect(thawLead(2, 'lb')).toEqual({ days: 1, big: false });
  expect(thawLead(14, 'lb')).toEqual({ days: 4, big: true });
  expect(thawLead(5, 'lb')).toEqual({ days: 2, big: true });
  expect(thawLead(3, null)).toEqual({ days: 1, big: false });
  expect(coldWaterWords(14, 'lb')).toBe('Cold water way: about 30 minutes per pound (about 7 hours for 14 lb). Change the water every 30 minutes, and cook it right away.');
});

it('Moving one block to the fridge splits it off as its own batch, keeps the rest frozen, and sets the use-by from today', async () => {
  expect((await k.listPantry()).items.length).toBe(0);
  await k.savePantry({ name: 'Tofu', quantity: 3, unit: 'block', location: 'freezer', frozen_on: '2046-02-01' });
  const before = await one('tofu');
  expect([before.in_freezer, before.thaw_days, before.frozen_on, before.split, before.batches.length]).toEqual([true, 3, '2046-02-01', false, 1]);
  const moved = await thaw('tofu', 1);
  expect([moved.quantity, moved.split, moved.amount]).toEqual([3, true, '3 blocks']);
  const [frozen, thawing] = [...moved.batches].sort((a, b) => Number(b.in_freezer) - Number(a.in_freezer));
  expect([frozen!.amount, frozen!.place, frozen!.in_freezer, frozen!.frozen_on, frozen!.thawed_on]).toEqual(['2 blocks', 'Kitchen › Freezer', true, '2046-02-01', null]);
  expect([thawing!.amount, thawing!.place, thawing!.expires_on, thawing!.days_left, thawing!.thawed_on, thawing!.frozen_on]).toEqual(['1 block', 'Kitchen › Fridge', '2046-03-08', 3, '2046-03-05', '2046-02-01']);
  // The next block joins the thawing batch, which keeps its day.
  const again = await thaw('tofu', 1);
  expect(again.batches.map((b) => b.amount).sort()).toEqual(['1 block', '2 blocks']);
  expect(again.batches.find((b) => !b.in_freezer)!.amount).toBe('2 blocks');
  // Saving the food again keeps its batches and the frozen day.
  await k.savePantry({ name: 'Tofu', quantity: 3, unit: 'block', location: 'freezer' });
  expect((await one('tofu')).split).toBe(true);
  expect((await one('tofu')).frozen_on).toBe('2046-02-01');
});

it('with no count, or a weight, all of it moves; food that is not in a freezer is still movable; food with no number gets no use-by', async () => {
  await k.savePantry({ name: 'Turkey', quantity: 14, unit: 'lb', location: 'freezer' });
  await k.savePantry({ name: 'Peas', location: 'freezer', expires_on: '2046-09-01' });
  const turkey = await thaw('turkey');
  expect([turkey.place, turkey.expires_on, turkey.split, turkey.in_freezer, turkey.thawed_on]).toEqual(['Kitchen › Fridge', '2046-03-09', false, false, '2046-03-05']);
  const peas = await thaw('peas');
  expect([peas.place, peas.expires_on]).toEqual(['Kitchen › Fridge', '2046-09-01']);
  await expect(thaw('peas')).rejects.toEqual(problem(400));
  await expect(k.moveBatch(99999, { place_id: await fridgeId() })).rejects.toEqual(problem(404));
  await expect(k.moveBatch(turkey.id, { quantity: 20, place_id: (await k.listPantry()).fridges[0]!.id + 9999 })).rejects.toEqual(problem(404));
});

it('with more than one fridge place, the person picks', async () => {
  await k.savePantry({ name: 'Tofu', quantity: 2, unit: 'block', location: 'freezer' });
  const { inventory } = await import('../src/inventory.ts');
  const spare = (await inventory(db, owner).listPlaces()).find((p) => p.path === 'Kitchen')!.id;
  await inventory(db, owner).createPlace({ name: 'Garage fridge', parent_id: spare });
  const list = await k.listPantry();
  expect(list.fridges.map((f) => f.path)).toEqual(['Kitchen › Fridge', 'Kitchen › Garage fridge']);
  await expect(k.moveBatch((await one('tofu')).id, { place_id: 99999 })).rejects.toEqual(problem(404));
  const moved = await k.moveBatch((await one('tofu')).id, { quantity: 1, place_id: list.fridges[1]!.id });
  expect(moved.batches.find((b) => !b.in_freezer)?.place).toBe('Kitchen › Garage fridge');
});

it('a meal whose recipe uses food only in a freezer says when to move it, and the cold water way once the day has passed', async () => {
  await k.savePantry({ name: 'Turkey', quantity: 14, unit: 'lb', location: 'freezer' });
  await k.savePantry({ name: 'Tofu', quantity: 2, unit: 'block', location: 'freezer' });
  await k.savePantry({ name: 'Rice', quantity: 2, unit: 'lb', location: 'pantry' });
  const bird = (await k.createRecipe({ title: 'Roast turkey', ingredients_text: '14 lb turkey\n1 cup rice' })).id;
  const bowl = (await k.createRecipe({ title: 'Tofu bowl', ingredients_text: '1 block tofu\n1 cup rice' })).id;
  const big = (await k.addPlan({ day: '2046-03-10', meal: 'dinner', recipe_id: bird })).id;
  const small = (await k.addPlan({ day: '2046-03-07', meal: 'dinner', recipe_id: bowl })).id;
  const late = (await k.addPlan({ day: '2046-03-06', meal: 'dinner', recipe_id: bowl })).id;
  const week = await prep(db, owner, clock).forMeals('2046-03-05', '2046-03-11');
  const line = (id: number) => week.filter((c) => c.meal_id === id && c.source === 'thaw').map((c) => [c.words, c.due_day, c.due_time, c.thaw?.late, c.remind]);
  // 14 lb: three days for the weight and one spare is four days before the 10th.
  expect(line(big)).toEqual([['Turkey: Move to the fridge by tomorrow', '2046-03-06', '08:00', false, true]]);
  expect(line(small)).toEqual([['Tofu: Move to the fridge by tomorrow', '2046-03-06', '20:00', false, true]]);
  expect(line(late)).toEqual([['Tofu: Move to the fridge by today', '2046-03-05', '20:00', false, true]]);
  // Tonight's meal at 6 pm tomorrow: the night before is tonight, not yet late. Move the meal to today for a late one.
  const today = (await k.addPlan({ day: '2046-03-05', meal: 'dinner', recipe_id: bowl })).id;
  const now = await prep(db, owner, clock).forMeals('2046-03-05', '2046-03-05');
  const lateOne = now.find((c) => c.meal_id === today && c.source === 'thaw')!;
  expect([lateOne.words, lateOne.thaw?.late, lateOne.remind, lateOne.thaw?.cold_water]).toEqual(['Tofu is still in the freezer', true, false, 'Cold water way: about 30 minutes per pound. Change the water every 30 minutes, and cook it right away.']);
  // Late ones also show where Home looks (the day's prep) but are never sent.
  expect((await prep(db, owner, clock).due('2046-03-05', '2046-03-05')).some((c) => c.meal_id === today && c.thaw?.late)).toBe(true);
  expect(await prepDue(db, new Date(2046, 2, 5, 20, 0, 0), {})).toEqual([]);
  // Once the tofu is moved (or only part of it is thawing), the line goes away.
  await thaw('tofu');
  const after = await prep(db, owner, clock).forMeals('2046-03-05', '2046-03-11');
  expect(after.filter((c) => c.source === 'thaw').map((c) => c.meal_id)).toEqual([big]);
});

it('Frozen on and each batch go into the download and come back', async () => {
  await k.savePantry({ name: 'Tofu', quantity: 3, unit: 'block', location: 'freezer', frozen_on: '2046-02-01' });
  await thaw('tofu', 1);
  const { files } = await splitDownload((await exportEverything(db, owner)).bytes);
  expect(files['pantry.csv']).toContain('2046-02-01');
  const hank = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('hank', 'x', 'adult', 'now')")).lastId;
  const done = await bringInDownload(db, hank, files, ['places', 'pantry']);
  for (const kind of done.kinds) expect(kind.ok, ).toBe(true);
  const back = (await kitchen(db, hank, clock).listPantry()).items.find((i) => i.name === 'Tofu')!;
  expect([back.frozen_on, back.quantity, back.split]).toEqual(['2046-02-01', 3, true]);
  expect(back.batches.map((b) => [b.amount, b.place, b.expires_on, b.thawed_on]).sort()).toEqual([['1 block', 'Kitchen › Fridge', '2046-03-08', '2046-03-05'], ['2 blocks', 'Kitchen › Freezer', null, null]]);
});

it('the AI connector reads each place, and add_to_pantry names a place or refuses one that is not there', async () => {
  const live: Live = { id: 1, owner, name: 'Claude', sections: ['kitchen'], may_add: true, may_change_pantry: false };
  await db.run("INSERT INTO ai_connections (id, owner_id, client_id, app_name, name, sections, may_add, may_change_pantry, access_hash, refresh_hash, created_at) VALUES (1, ?, 'c1', 'Claude', 'Claude', 'kitchen', 1, 0, 'aaa', 'bbb', '2046-03-01T10:00:00+00:00')", [owner]);
  const call = (tool: string, args: Record<string, unknown>) => callTool(db, clock, live, tool, args);
  const said = await call('add_to_pantry', { items: [{ name: 'Tofu', amount: 2, unit: 'block', place: 'Kitchen › Freezer' }, { name: 'Milk', place: 'fridge' }] });
  expect(said).toContain('Tofu (now 2 blocks, new, in Kitchen › Freezer)');
  expect(await call('get_pantry', {})).toContain('"place":"Kitchen › Freezer"');
  expect(await call('get_pantry', {})).toContain('"place":"Kitchen › Fridge"');
  await expect(call('add_to_pantry', { items: [{ name: 'Beans' }, { name: 'Ice', place: 'Moon base' }] })).rejects.toThrow(/no place called "Moon base"/);
  expect(await one('beans')).toBeUndefined();
  // Moving stays in the app: there is no tool for it.
  await expect(call('move_to_thaw', {})).rejects.toBeDefined();
});

it('add_to_pantry names a place only for new food: food already kept somewhere stays there, and the answer says so', async () => {
  const live: Live = { id: 1, owner, name: 'Claude', sections: ['kitchen'], may_add: true, may_change_pantry: false };
  await db.run("INSERT INTO ai_connections (id, owner_id, client_id, app_name, name, sections, may_add, may_change_pantry, access_hash, refresh_hash, created_at) VALUES (1, ?, 'c1', 'Claude', 'Claude', 'kitchen', 1, 0, 'a', 'r', 'now')", [owner]);
  const call = (tool: string, args: Record<string, unknown>) => callTool(db, clock, live, tool, args);
  await k.savePantry({ name: 'Bagels', quantity: 3, unit: 'bag', location: 'fridge' });
  const said = await call('add_to_pantry', { items: [{ name: 'Bagels', amount: 1, unit: 'bag', place: 'Kitchen › Freezer' }] });
  expect(said).toContain('left where it already is');
  const bagels = await one('bagels');
  expect([bagels.quantity, bagels.in_freezer]).toEqual([4, false]);
  // Food with no place yet takes the named one.
  await k.savePantry({ name: 'Rice', quantity: 1, unit: 'bag' });
  expect(await call('add_to_pantry', { items: [{ name: 'Rice', amount: 1, unit: 'bag', place: 'Kitchen › Freezer' }] })).toContain('in Kitchen › Freezer');
});

it('an unknown place does not list the person\'s places, and only the household\'s places count', async () => {
  const live: Live = { id: 1, owner, name: 'Claude', sections: ['kitchen'], may_add: true, may_change_pantry: false };
  await db.run("INSERT INTO ai_connections (id, owner_id, client_id, app_name, name, sections, may_add, may_change_pantry, access_hash, refresh_hash, created_at) VALUES (1, ?, 'c1', 'Claude', 'Claude', 'kitchen', 1, 0, 'a', 'r', 'now')", [owner]);
  let said = '';
  try { await callTool(db, clock, live, 'add_to_pantry', { items: [{ name: 'Ice', place: 'Moon base' }] }); } catch (e) { said = (e as Error).message; }
  expect(said).toContain('no place called "Moon base"');
  expect(said).not.toContain('Freezer');
  expect(said).not.toContain('Places:');
  const kid = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('sam', 'x', 'adult', 'now')")).lastId;
  // The other adult sees the household's places too (the same ones the pantry uses), so a name is never "missing" for them.
  const other = await kitchen(db, kid, clock).findPlace('Kitchen › Freezer').then(() => '', (e: Error) => e.message);
  expect(other).not.toMatch(/no place called/);
});

it('joining two foods keeps the earlier frozen day and every batch', async () => {
  await k.savePantry({ name: 'Bean curd', quantity: 2, unit: 'block', location: 'freezer', frozen_on: '2046-01-10' });
  await k.savePantry({ name: 'Tofu', quantity: 3, unit: 'block', location: 'freezer', frozen_on: '2046-02-01' });
  await thaw('bean curd', 1);
  const foods = await k.foods();
  const from = foods.find((f) => f.name.toLowerCase() === 'bean curd')!;
  const into = foods.find((f) => f.name.toLowerCase() === 'tofu')!;
  await k.sayIsSame(from.id, into.id);
  const joined = await one('tofu');
  expect(joined.quantity).toBe(5);
  expect(joined.frozen_on).toBe('2046-01-10');
  expect(joined.batches.map((b) => [b.amount, b.place]).sort()).toEqual([['1 block', 'Kitchen › Freezer'], ['1 block', 'Kitchen › Fridge'], ['3 blocks', 'Kitchen › Freezer']]);
});

it('a very big roast still has its reminder when the meal is more than four days past the day asked about', async () => {
  await k.savePantry({ name: 'Turkey', quantity: 40, unit: 'lb', location: 'freezer' });
  const bird = (await k.createRecipe({ title: 'Giant turkey', ingredients_text: '40 lb turkey' })).id;
  const meal = (await k.addPlan({ day: '2046-03-15', meal: 'dinner', recipe_id: bird })).id;
  const due = await prep(db, owner, clock).due('2046-03-06', '2046-03-06');
  expect(due.filter((c) => c.meal_id === meal && c.source === 'thaw').map((c) => c.due_day)).toEqual(['2046-03-06']);
});
