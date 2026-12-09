/** The donate pile: mark a thing to donate, keep it in Things and search, list by place, drop it off, undo. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { inventory, type Inventory } from '../src/inventory.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { callTool, type Live } from '../src/connector.ts';
import { search } from '../src/search.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let me: Inventory;
let other: Inventory;
let kind: number;
const time = new Date(2046, 2, 5, 10, 0, 0);
const clock = () => time;
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const person = async (name: string) => (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  me = inventory(db, await person('me'), clock);
  other = inventory(db, await person('other'), clock);
  kind = (await me.createKind({ name: 'Household' }))[0]!.id;
});

it('a marked thing stays in its place, in Things and in search, with where it is going', async () => {
  const room = (await me.createPlace({ name: 'Attic' }))[0]!.id;
  const lamp = await me.createItem({ kind_id: kind, name: 'Brass lamp', place_id: room });
  const marked = await me.markDonate(lamp.id, { place: 'Classy Seconds', note: 'Back door, closed Sundays' });
  expect(marked.donate).toEqual({ place_id: expect.any(Number), place: 'Classy Seconds', note: 'Back door, closed Sundays', marked_on: '2046-03-05', dropped_on: null });
  expect(marked.place).toBe('Attic');
  expect((await me.listItems()).map((t) => [t.name, t.donate?.place])).toEqual([['Brass lamp', 'Classy Seconds']]);
  expect((await me.listPlaces())[0]!.items).toBe(1);
  expect((await search(db, 1, 'brass')).map((r) => r.title)).toEqual(['Brass lamp']);
  // The connector says so too, read only, and drops it once it is dropped off.
  const made = await db.run("INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, access_hash, refresh_hash, created_at) VALUES (1, 'c', 'c', 'Claude', 'things', 0, 'h', 'r', '2046-03-01T10:00:00Z')");
  const live: Live = { id: made.lastId, owner: 1, name: 'Claude', sections: ['things'], may_add: false, may_change_pantry: false, may_tidy_groceries: false, may_trash_pantry: false };
  const found = JSON.parse(await callTool(db, clock, live, 'find_things', {}));
  expect(found.things).toEqual([expect.objectContaining({ name: 'Brass lamp', where: 'Attic', to_donate: 'Classy Seconds' })]);
  await me.dropOff(lamp.id);
  expect(JSON.parse(await callTool(db, clock, live, 'find_things', {})).things).toEqual([]);
});

it('places typed before are offered again, are not repeated by case, and can be renamed, noted and removed when unused', async () => {
  const a = await me.createItem({ kind_id: kind, name: 'Coat' });
  const b = await me.createItem({ kind_id: kind, name: 'Boots' });
  await me.markDonate(a.id, { place: 'School swap' });
  await me.markDonate(b.id, { place: 'school SWAP', note: 'Saturdays' });
  const places = await me.listDonatePlaces();
  expect(places.map((p) => [p.name, p.note, p.waiting])).toEqual([['School swap', 'Saturdays', 2]]);
  const id = places[0]!.id;
  expect((await me.updateDonatePlace(id, { name: 'St. Mark sale', note: null }))[0]).toMatchObject({ name: 'St. Mark sale', note: null });
  await expect(me.deleteDonatePlace(id)).rejects.toEqual(problem(409));
  await me.clearDonate(a.id);
  await me.clearDonate(b.id);
  expect((await me.getItem(a.id)).donate).toBeNull();
  expect(await me.deleteDonatePlace(id)).toEqual([]);
  // Another person never sees or uses these.
  const c = await other.createItem({ kind_id: (await other.createKind({ name: 'Stuff' }))[0]!.id, name: 'Vase' });
  await expect(other.markDonate(c.id, { place_id: id })).rejects.toEqual(problem(404));
});

it('the pile is grouped by place, the place can be changed, and dropping off moves it to the Donated list with undo', async () => {
  const a = await me.createItem({ kind_id: kind, name: 'Coat' });
  const b = await me.createItem({ kind_id: kind, name: 'Boots' });
  const c = await me.createItem({ kind_id: kind, name: 'Toaster' });
  await me.markDonate(a.id, { place: 'Classy Seconds' });
  await me.markDonate(b.id, { place: 'Classy Seconds' });
  await me.markDonate(c.id, { place: 'Library sale', note: 'Ask at the desk' });
  const pile = await me.donatePile();
  expect(pile.groups.map((g) => [g.place.name, g.items.map((i) => i.name)])).toEqual([['Classy Seconds', ['Boots', 'Coat']], ['Library sale', ['Toaster']]]);
  expect(pile.groups[1]!.place.note).toBe('Ask at the desk');
  // Change where one is going.
  await me.markDonate(b.id, { place_id: pile.groups[1]!.place.id });
  expect((await me.donatePile()).groups.map((g) => g.items.map((i) => i.name))).toEqual([['Coat'], ['Boots', 'Toaster']]);

  const dropped = await me.dropOff(a.id, '2046-03-04');
  expect(dropped.gone).toMatchObject({ on: '2046-03-04', how: 'given', to: 'Classy Seconds' });
  expect((await me.listItems()).map((t) => t.name)).toEqual(['Boots', 'Toaster']);
  expect((await me.listItems({ gone: true })).map((t) => t.name)).toEqual(['Coat']);
  expect((await me.donated()).map((d) => [d.name, d.place, d.on])).toEqual([['Coat', 'Classy Seconds', '2046-03-04']]);
  expect((await me.donatePile()).groups.map((g) => g.items.map((i) => i.name))).toEqual([['Boots', 'Toaster']]);
  // The row is kept, a rename does not change the receipt, and the mark cannot be removed from what has gone.
  await me.updateDonatePlace(pile.places.find((p) => p.name === 'Classy Seconds')!.id, { name: 'Classy Seconds Main St' });
  expect((await me.donated())[0]!.place).toBe('Classy Seconds');
  await expect(me.clearDonate(a.id)).rejects.toEqual(problem(409));
  await expect(me.markDonate(a.id, { place: 'Classy Seconds' })).rejects.toEqual(problem(409));
  await expect(me.dropOff(a.id)).rejects.toEqual(problem(409));

  const back = await me.undoDropOff(a.id);
  expect([back.gone, back.donate?.dropped_on]).toEqual([null, null]);
  expect(await me.donated()).toEqual([]);
  expect((await me.donatePile()).groups.flatMap((g) => g.items.map((i) => i.name)).sort()).toEqual(['Boots', 'Coat', 'Toaster']);
  // Taking it back from the "no longer have" list does the same.
  await me.dropOff(a.id);
  const again = await me.takeBack(a.id);
  expect([again.gone, again.donate?.dropped_on]).toEqual([null, null]);
  await expect(me.undoDropOff(a.id)).rejects.toEqual(problem(409));
});

it('needs a place, and nothing that is not here or is private can be marked', async () => {
  const a = await me.createItem({ kind_id: kind, name: 'Coat' });
  await expect(me.markDonate(a.id, {})).rejects.toEqual(problem(400));
  await expect(me.markDonate(a.id, { place: '  ' })).rejects.toEqual(problem(400));
  await expect(me.dropOff(a.id)).rejects.toEqual(problem(400));
  await me.letGo(a.id, { how: 'sold' });
  await expect(me.markDonate(a.id, { place: 'Classy Seconds' })).rejects.toEqual(problem(409));
  const gun = (await me.createKind({ name: 'Rifles' })).find((k) => k.name === 'Rifles')!;
  if (gun.guard) {
    const g = await me.createItem({ kind_id: gun.id, name: 'Old rifle' });
    await expect(me.markDonate(g.id, { place: 'Classy Seconds' })).rejects.toEqual(problem(400));
  }
});
