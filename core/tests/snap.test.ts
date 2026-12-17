/**
 * SNAP tags: off until a person in charge turns them on; tagged by the general rules; a hand fix wins; the buggy and the trip
 * split into SNAP and the rest. Nothing is looked up anywhere.
 */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { shopping } from '../src/shopping.ts';
import { mayChangeSnap, setSnapOn, snapOn, snapRule } from '../src/snap.ts';
import { trips } from '../src/trips.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
let bob: number;
const clock = Object.assign(() => new Date(2046, 2, 5, 9, 0, 0), { today: () => '2046-03-05' });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = (await db.run("INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES ('ana', 'x', 1, 1, 'now')")).lastId;
  bob = (await db.run("INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES ('bob', 'x', 0, 0, 'now')")).lastId;
});

it('the general rules: food for home counts; hot food, alcohol, tobacco, supplements and non-food do not; unknown is not guessed', () => {
  for (const food of ['Bananas', 'whole milk', 'Black beans', 'Ground beef', 'Orange juice', 'Red wine vinegar', 'Ginger beer', 'Frozen pizza']) expect(snapRule(food), food).toBe('yes');
  for (const other of ['Beer', 'Red wine', 'Cigarettes', 'Multivitamin', 'Fish oil', 'Paper towels', 'Laundry detergent', 'Dog food', 'Shampoo', 'Hot food bar']) expect(snapRule(other), other).toBe('no');
  expect(snapRule('Thingamajig')).toBeNull();
  expect(snapRule('')).toBeNull();
  // The aisle speaks when the name does not; a name that says what it is wins over the aisle.
  expect(snapRule('Thingamajig', 'Produce')).toBe('yes');
  expect(snapRule('Thingamajig', 'Household')).toBe('no');
  expect(snapRule('Thingamajig', 'Pet')).toBe('no');
  expect(snapRule('Thingamajig', 'Hot bar')).toBe('no');
  expect(snapRule('Thingamajig', 'Prepared foods')).toBeNull();
  expect(snapRule('Cat food', 'Pantry')).toBe('no');
  expect(snapRule('Appetizers', null)).toBeNull();
});

it('it is off until a person in charge turns it on, and only they can change it', async () => {
  expect(await snapOn(db)).toBe(false);
  expect(await mayChangeSnap(db, ana)).toBe(true);
  expect(await mayChangeSnap(db, bob)).toBe(false);
  await expect(setSnapOn(db, bob, true)).rejects.toMatchObject({ status: 403 });
  expect(await snapOn(db)).toBe(false);
  await setSnapOn(db, ana, true);
  expect(await snapOn(db)).toBe(true);
  await setSnapOn(db, ana, false);
  expect(await snapOn(db)).toBe(false);
});

it('while it is off nothing is tagged; on, lines carry a tag and a hand fix wins and goes back', async () => {
  const k = kitchen(db, ana, clock);
  const shop = shopping(db, ana, clock);
  await k.addGroceries(['bananas', 'paper towels', 'thingamajig']);
  const off = await shop.summary();
  expect(off.snap_on).toBe(false);
  expect(off.trip.snap).toBeNull();
  expect(off.lines.map((l) => [l.snap, l.snap_fix, l.snap_food])).toEqual([[null, null, false], [null, null, false], [null, null, false]]);
  expect((await k.listPantry()).items.every((p) => p.snap === null)).toBe(true);

  await setSnapOn(db, ana, true);
  const on = await shop.summary();
  const byLabel = (s: typeof on, label: string) => s.lines.find((l, i) => (['bananas', 'paper towels', 'thingamajig'])[i] === label)!;
  expect(byLabel(on, 'bananas').snap).toBe('yes');
  expect(byLabel(on, 'paper towels').snap).toBe('no');
  expect(byLabel(on, 'thingamajig').snap).toBeNull();

  const unsure = byLabel(on, 'thingamajig');
  expect(unsure.snap_food).toBe(true);
  {
    const fixed = await shop.setSnap(unsure.id, 'yes');
    expect(fixed.lines.find((l) => l.id === unsure.id)).toMatchObject({ snap: 'yes', snap_fix: 'yes' });
    expect((await shop.setSnap(unsure.id, 'no')).lines.find((l) => l.id === unsure.id)).toMatchObject({ snap: 'no', snap_fix: 'no' });
    expect((await shop.setSnap(unsure.id, null)).lines.find((l) => l.id === unsure.id)).toMatchObject({ snap: null, snap_fix: null });
  }
  await expect(shop.setSnap(unsure.id, 'maybe' as never)).rejects.toMatchObject({ status: 400 });
});

it('the buggy and the trip split into SNAP and the rest, tax and not-sure lines in the rest', async () => {
  const k = kitchen(db, ana, clock);
  const shop = shopping(db, ana, clock);
  await setSnapOn(db, ana, true);
  await k.addGroceries(['bananas', 'paper towels']);
  let s = await shop.summary();
  const [banana, towels] = s.lines.map((l) => l.id);
  for (const [id, cents] of [[banana!, 300], [towels!, 500]] as const) {
    await k.tickGrocery(id, { done: true });
    await shop.setPrice(id, cents, false, null, null, 0, null);
  }
  s = await shop.summary();
  expect(s.trip.snap).toEqual({ snap_cents: 300, other_cents: 500 });
  expect(s.trip.total_cents).toBe(800);
  const plan = await trips(db, ana, clock).plan(null);
  expect(plan.snap).toEqual({ snap_cents: 300, other_cents: 500 });
  expect(plan.lines.map((l) => l.snap)).toEqual(['yes', 'no']);
  await trips(db, ana, clock).finish({ store: 'Corner Market', from: null, total_cents: 800 });
  const card = await trips(db, ana, clock).cardNow();
  expect(card?.snap).toEqual({ snap_cents: 300, other_cents: 500 });
});

it('the pantry shows the tag and takes a hand fix on the food', async () => {
  const k = kitchen(db, ana, clock);
  const shop = shopping(db, ana, clock);
  await setSnapOn(db, ana, true);
  const added = (await k.addPantryAmount({ name: 'bananas', quantity: 3 })).item;
  expect(added.snap).toBe('yes');
  await shop.setFoodSnap(added.ingredient_id, 'no');
  expect((await k.listPantry()).items[0]).toMatchObject({ snap: 'no', snap_fix: 'no' });
  await shop.setFoodSnap(added.ingredient_id, null);
  expect((await k.listPantry()).items[0]).toMatchObject({ snap: 'yes', snap_fix: null });
  await expect(shop.setFoodSnap(999, 'yes')).rejects.toMatchObject({ status: 404 });
});

it('Spanish words are read whole: a name or a place is not a drink or a food', () => {
  for (const no of ['vino tinto de España', 'cerveza Campana', 'licor de chocolate', 'ron', 'ron añejo', 'Ron Bacardi', 'botella de ron']) expect([no, snapRule(no)]).toEqual([no, 'no']);
  for (const yes of ['helado de ron', 'vinagre de vino', 'extracto de ron', 'cerveza sin alcohol', 'cerveza de jengibre', 'pan de cerveza', 'mezcla para pastel con cerveza', 'vinagres de vino']) expect([yes, snapRule(yes)]).toEqual([yes, 'yes']);
  for (const name of ["Uncle Ron's BBQ sauce", "Ron's eggs"]) expect([name, snapRule(name)]).not.toEqual([name, 'no']);
});
