/** The house wishlist: one list for the household, what a kid may do, and a bought thing becoming a Thing. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { exportEverything, KINDS, splitDownload } from '../src/exportAll.ts';
import { houseWishlist } from '../src/houseWishlist.ts';
import { inventory } from '../src/inventory.ts';
import { migrate } from '../src/migrations.ts';
import { wishlist } from '../src/wishlist.ts';
import { memoryDb } from './memoryDb.ts';

const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });
let db: Db;
let ana: number;
let bob: number;
let kid: number;
const list = (who: number) => houseWishlist(db, who, clock);

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  ana = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
  bob = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('bob', 'x', 'now')")).lastId;
  kid = (await db.run("INSERT INTO users (username, password_hash, kind, made_by, created_at) VALUES ('hank', 'x', 'kid', ?, 'now')", [ana])).lastId;
});

it('is one list for both adults, and either changes or removes what the other added', async () => {
  await list(ana).add({ label: ' Floor lamp ', cents: 4999, store: 'Mill Store', link: 'https://example.com/lamp', note: 'for the den' });
  const [lamp] = (await list(bob).view()).items;
  expect(lamp).toMatchObject({ label: 'Floor lamp', cents: 4999, store: 'Mill Store', note: 'for the den', bought_on: null, mine: false, can_change: true });
  const changed = (await list(bob).change(lamp!.id, { cents: 3999, note: null })).items[0]!;
  expect(changed).toMatchObject({ label: 'Floor lamp', cents: 3999, note: null, store: 'Mill Store' });
  expect((await list(bob).remove(lamp!.id)).items).toEqual([]);
});

it('lets a kid add, and change or remove only what they added, with no prices', async () => {
  await list(ana).add({ label: 'Rug', cents: 12000 });
  const seen = await list(kid).add({ label: 'Bunk bed light', cents: 1500 });
  expect(seen.can_buy).toBe(false);
  expect(seen.items.map((i) => [i.label, i.cents, i.can_change])).toEqual([['Rug', null, false], ['Bunk bed light', null, true]]);
  const [rug, light] = seen.items;
  await expect(list(kid).change(rug!.id, { label: 'No rug' })).rejects.toMatchObject({ status: 403 });
  await expect(list(kid).remove(rug!.id)).rejects.toMatchObject({ status: 403 });
  await expect(list(kid).change(light!.id, { bought: true })).rejects.toMatchObject({ status: 403 });
  await expect(list(kid).change(light!.id, { item_id: null })).rejects.toMatchObject({ status: 403 });
  expect((await list(kid).change(light!.id, { label: 'Night light' })).items[1]!.label).toBe('Night light');
  // Both adults see it, not only the one who made the sign-in, and a kid's change leaves an adult's price alone.
  await list(bob).change(light!.id, { cents: 900 });
  await list(kid).change(light!.id, { note: 'a warm one', cents: 5 });
  expect((await list(bob).view()).items[1]).toMatchObject({ label: 'Night light', cents: 900, note: 'a warm one' });
  // Once it is bought it is the adults'.
  await list(bob).change(light!.id, { bought: true });
  await expect(list(kid).remove(light!.id)).rejects.toMatchObject({ status: 403 });
  expect((await list(kid).view()).items[1]).toMatchObject({ bought_on: '2046-03-05', can_change: false });
});

it('marks one bought, keeps the thing it became, and forgets it when the thing goes or it is not bought after all', async () => {
  const [lamp] = (await list(ana).add({ label: 'Lamp' })).items;
  const kind = (await inventory(db, ana, clock).createKind({ name: 'Furniture' })).find((k) => k.name === 'Furniture')!;
  const thing = await inventory(db, ana, clock).createItem({ kind_id: kind.id, name: 'Brass lamp' });
  const linked = (await list(ana).change(lamp!.id, { item_id: thing.id })).items[0]!;
  expect(linked).toMatchObject({ bought_on: '2046-03-05', thing: { id: thing.id, name: 'Brass lamp' } });
  expect((await list(kid).view()).items[0]!.thing).toBeNull();
  await expect(list(ana).change(lamp!.id, { item_id: 9999 })).rejects.toMatchObject({ status: 404 });
  await inventory(db, ana, clock).deleteItem(thing.id);
  expect((await list(ana).view()).items[0]).toMatchObject({ bought_on: '2046-03-05', thing: null });
  expect((await list(ana).change(lamp!.id, { bought: false })).items[0]).toMatchObject({ bought_on: null, thing: null });
});

it('says what is wrong, and never mixes with gift wishes', async () => {
  await expect(list(ana).add({ label: '  ' })).rejects.toMatchObject({ status: 400 });
  await expect(list(ana).add({ label: 'Rug', link: 'javascript:alert(1)' })).rejects.toMatchObject({ status: 400 });
  await expect(list(ana).add({ label: 'Rug', cents: -1 })).rejects.toMatchObject({ status: 400 });
  await expect(list(ana).change(77, { label: 'x' })).rejects.toMatchObject({ status: 404 });
  await wishlist(db, ana, clock).add({ user_id: bob, label: 'Wool socks' });
  expect((await list(bob).view()).items).toEqual([]);
  await list(ana).add({ label: 'Rug', cents: 12000, store: 'Mill Store' });
  expect(JSON.stringify(await wishlist(db, bob, clock).view())).not.toContain('Rug');
});

it('is in Download everything', async () => {
  await list(kid).add({ label: 'Night light', note: 'a warm one' });
  await list(ana).add({ label: 'Rug', cents: 12000, store: 'Mill Store' });
  const files = (await splitDownload((await exportEverything(db, ana, clock)).bytes)).files;
  expect(files['house-wishlist.csv']).toContain('Rug,120.00,Mill Store,,,ana,');
  expect(files['house-wishlist.csv']).toContain('Night light,,,,a warm one,hank,');
  expect(files['README.txt']).toContain('house-wishlist.csv');
  expect(KINDS.find((k) => k.key === 'house-wishlist')).toMatchObject({ importable: false });
});

it("never tells one adult the name of another adult's thing, or links to it", async () => {
  const [lamp] = (await list(ana).add({ label: 'Lamp' })).items;
  const kind = (await inventory(db, ana, clock).createKind({ name: 'Furniture' })).find((k) => k.name === 'Furniture')!;
  const thing = await inventory(db, ana, clock).createItem({ kind_id: kind.id, name: 'Private name' });
  await expect(list(bob).change(lamp!.id, { item_id: thing.id })).rejects.toMatchObject({ status: 404 });
  await list(ana).change(lamp!.id, { item_id: thing.id });
  expect((await list(ana).view()).items[0]).toMatchObject({ thing: { id: thing.id }, in_their_things: false });
  const seen = await list(bob).view();
  expect(seen.items[0]).toMatchObject({ thing: null, in_their_things: true });
  expect(JSON.stringify(seen)).not.toContain('Private name');
  expect((await list(kid).view()).items[0]).toMatchObject({ thing: null, in_their_things: false });
});
