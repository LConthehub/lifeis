/** The next-trip list, and cold and frozen food last on the grocery list. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { migrate } from '../src/migrations.ts';
import { nextTrip, likelyNextTrip, bringNextTripBack } from '../src/nextTrip.ts';
import { coldOfAisle } from '../src/coldLast.ts';
import { shopping } from '../src/shopping.ts';
import { trips } from '../src/trips.ts';
import { bringInDownload, exportEverything, KINDS, splitDownload } from '../src/exportAll.ts';
import { memoryDb } from './memoryDb.ts';

const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });

let db: Db;
let me: number;
let k: Kitchen;

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  me = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('me', 'x', 'now')")).lastId;
  k = kitchen(db, me, clock);
});

const labels = async () => (await k.listGrocery()).map((g) => g.label);

it('moves a grocery line to the next-trip list and off today\'s list, and keeps the same food once', async () => {
  const nt = nextTrip(db, me, clock);
  await k.addGrocery({ label: '2 lb chicken thighs' });
  await k.addGrocery({ label: 'bread' });
  const chicken = (await k.listGrocery()).find((g) => g.label.includes('chicken'))!;
  const view = await nt.add({ grocery_id: chicken.id, sale_until: '2046-03-08' });
  expect(await labels()).toEqual(['bread']);
  expect(view.items).toHaveLength(1);
  expect(view.items[0]).toMatchObject({ label: chicken.label, amount: '2 lb', sale: { until: '2046-03-08', from: 'typed' } });
  // Typed straight in, with an amount, is read like a list line; the same food is not kept twice.
  const typed = await nt.add({ label: '3 lb chicken thighs' });
  expect(typed.items).toHaveLength(1);
  await expect(nt.add({ label: '   ' })).rejects.toMatchObject({ status: 400 });
  await expect(nt.add({ grocery_id: 99999 })).rejects.toMatchObject({ status: 404 });
  await expect(nt.add({ label: 'milk', sale_until: 'soon' })).rejects.toMatchObject({ status: 400 });
});

it('warns when a sale ends before the next trip is likely, and not when it ends after', async () => {
  const nt = nextTrip(db, me, clock);
  await nt.add({ label: 'rice', sale_until: '2046-03-08' });   // a week from today is the next trip, with no trips yet
  await nt.add({ label: 'beans', sale_until: '2046-03-20' });
  await nt.add({ label: 'tea', sale_until: '2046-03-01' });    // already over
  const view = await nt.view();
  expect(view.likely_day).toBe('2046-03-12');
  const by = (label: string) => view.items.find((i) => i.label === label)!.sale!;
  expect([by('rice').warn, by('beans').warn, by('tea').warn, by('tea').over, by('rice').over]).toEqual([true, false, true, true, false]);
  // The usual gap comes from the last trips, and is never before today.
  await db.run("INSERT INTO shopping_trips (owner_id, store, day, total_cents, saved_cents, created_at) VALUES (?, 'A', '2046-02-20', 1, 0, 'x'), (?, 'A', '2046-02-27', 1, 0, 'x')", [me, me]);
  expect(await likelyNextTrip(db, me, '2046-03-05')).toBe('2046-03-06');
  expect(await likelyNextTrip(db, me, '2046-03-10')).toBe('2046-03-10');
});

it('uses a savings-book deal\'s end day for an item with none typed', async () => {
  const nt = nextTrip(db, me, clock);
  const shop = shopping(db, me, clock);
  await shop.addBook({ store: 'Costco', text: 'Rice 1.50', starts_on: '2046-03-01', expires_on: '2046-03-09' });
  const added = await nt.add({ label: 'rice' });
  await nt.add({ label: 'kale', sale_until: '2046-03-30' });
  const summary = await shop.summary();
  expect(summary.next_deals[added.items[0]!.id]).toMatchObject({ until: '2046-03-09', from: 'deal', warn: true });
  expect(Object.keys(summary.next_deals)).toHaveLength(1);
  // A typed day wins over the deal.
  await nt.setSale(added.items[0]!.id, '2046-03-30');
  expect(Object.keys((await shop.summary()).next_deals)).toHaveLength(0);
  expect((await nt.setSale(added.items[0]!.id, null)).items[0]!.sale).toBeNull();
});

it('brings free-typed items back when the trip is done, even with a free-typed line already open', async () => {
  // Neither line is a known food (no ingredient). One must not hide the other.
  await db.run("INSERT INTO grocery (owner_id, ingredient_id, label, created_at) VALUES (?, NULL, 'paper towels', 'x')", [me]);
  await db.run("INSERT INTO next_trip_items (owner_id, ingredient_id, label, created_at) VALUES (?, NULL, 'dish soap', 'x'), (?, NULL, 'Paper towels', 'x')", [me, me]);
  expect(await bringNextTripBack(db, me, 'x')).toEqual(['dish soap']);
  expect((await labels()).sort()).toEqual(['dish soap', 'paper towels']);
  expect((await nextTrip(db, me, clock).view()).items).toHaveLength(0);
});

it('puts one item on the list now, or takes it off, without touching others', async () => {
  const nt = nextTrip(db, me, clock);
  await nt.add({ label: 'rice' });
  await nt.add({ label: 'beans' });
  const [rice, beans] = (await nt.view()).items;
  expect((await nt.bringNow(rice!.id)).items.map((i) => i.label)).toEqual(['beans']);
  expect(await labels()).toEqual(['rice']);
  expect((await nt.remove(beans!.id)).items).toEqual([]);
  expect(await labels()).toEqual(['rice']);
  await expect(nt.remove(beans!.id)).rejects.toMatchObject({ status: 404 });
});

it('brings the next-trip list onto the grocery list once the trip is done, and says so on the card', async () => {
  const nt = nextTrip(db, me, clock);
  const shop = shopping(db, me, clock);
  await k.addGrocery({ label: 'bread' });
  await k.addGrocery({ label: 'milk' });
  await nt.add({ label: 'rice' });
  await nt.add({ label: 'milk' });                 // already on today's list: not put on twice
  await nt.add({ label: 'beans' });
  const bread = (await k.listGrocery()).find((g) => g.label === 'bread')!.id;
  await k.tickGrocery(bread, { done: true, put_away: false });
  await shop.setStore('Costco');
  await shop.setPrice(bread, 300);
  const tr = trips(db, me, clock);
  await tr.finish({ store: 'Costco', total_cents: 300, day: '2046-03-05' });
  expect((await labels()).sort()).toEqual(['beans', 'milk', 'rice']);
  expect((await nt.view()).items).toEqual([]);
  expect((await tr.cardNow())!.next_trip.sort()).toEqual(['beans', 'rice']);
});

it('waits for the last store of the trip before bringing them back', async () => {
  const nt = nextTrip(db, me, clock);
  const shop = shopping(db, me, clock);
  await k.addGrocery({ label: 'bread' });
  await k.addGrocery({ label: 'soap' });
  await nt.add({ label: 'rice' });
  const [bread, soap] = (await k.listGrocery()).map((g) => g.id);
  await k.tickGrocery(bread!, { done: true, put_away: false });
  await k.tickGrocery(soap!, { done: true, put_away: false });
  await shop.setStore('Costco');
  await shop.setPrice(bread!, 300);
  await shop.setStore('Target');
  await shop.setPrice(soap!, 200);
  const tr = trips(db, me, clock);
  await tr.finish({ store: 'Costco', total_cents: 300 });
  expect((await nt.view()).items).toHaveLength(1);
  await tr.finish({ store: 'Target', total_cents: 200 });
  expect((await nt.view()).items).toHaveLength(0);
  expect(await labels()).toEqual(['rice']);
});

it('knows a food is cold from where the pantry keeps it, else from its aisle', async () => {
  await k.savePantry({ name: 'peas', quantity: 1, location: 'freezer' });
  await k.savePantry({ name: 'yogurt', quantity: 1, location: 'fridge' });
  await k.savePantry({ name: 'butter', quantity: 1, location: 'pantry' });   // the aisle says dairy, the pantry says a shelf
  for (const label of ['peas', 'yogurt', 'butter', 'ice cream', 'cheese', 'rice']) await k.addGrocery({ label });
  await db.run("UPDATE ingredients SET aisle = 'Dairy' WHERE key IN ('butter', 'cheese')");
  await db.run("UPDATE ingredients SET aisle = 'Frozen' WHERE key = 'ice cream'");
  const cold = Object.fromEntries((await k.listGrocery()).map((g) => [g.label, g.cold]));
  expect(cold).toEqual({ peas: 'freezer', yogurt: 'fridge', butter: null, 'ice cream': 'freezer', cheese: 'fridge', rice: null });
  expect([coldOfAisle('Frozen foods'), coldOfAisle('Dairy & eggs'), coldOfAisle('Produce'), coldOfAisle(null)]).toEqual(['freezer', 'fridge', null, null]);
});

it('keeps cold food last as a setting that is on until it is turned off', async () => {
  const nt = nextTrip(db, me, clock);
  expect((await nt.view()).cold_last).toBe(true);
  expect((await nt.setColdLast(false)).cold_last).toBe(false);
  expect((await nt.setColdLast(true)).cold_last).toBe(true);
  expect(await db.get("SELECT 1 AS x FROM user_settings WHERE user_id = ? AND key = 'cold_last'", [me])).toBeUndefined();
});

it('the download holds the next-trip list and the cold-last choice, and they come back in once', async () => {
  const nt = nextTrip(db, me, clock);
  await nt.add({ label: '2 lb chicken thighs', sale_until: '2046-03-09' });
  await nt.add({ label: 'rice' });
  await nt.setColdLast(false);
  const { files } = await splitDownload((await exportEverything(db, me, clock)).bytes);
  expect(files['next-trip.csv']).toContain('chicken thighs');
  expect(files['next-trip.csv']).toContain('2046-03-09');
  expect(files['settings.csv']).toContain('Cold and frozen food last');
  expect(files['README.txt']).toContain('next-trip.csv');
  // Another person brings it in, and bringing it in twice adds nothing more.
  const other = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('bob', 'x', 'kid', 'now')")).lastId;
  const keys = KINDS.filter((kind) => kind.importable).map((kind) => kind.key);
  for (let i = 0; i < 2; i += 1) {
    const done = await bringInDownload(db, other, files, keys, clock);
    for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  }
  const theirs = (await nextTrip(db, other, clock).view()).items;
  expect(theirs.map((i) => [i.label, i.amount, i.sale?.until ?? null])).toEqual([['chicken thighs', '2 lb', '2046-03-09'], ['rice', '', null]]);
});
