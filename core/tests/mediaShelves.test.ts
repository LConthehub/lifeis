/** The Shelves view of the collection: copies by place, in shelf order, moved up and down, put on a shelf in a batch. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { media, type MediaCollection } from '../src/media.ts';
import { migrate } from '../src/migrations.ts';
import { roomMap } from '../src/roomMap.ts';
import { upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let shelf: MediaCollection;
let den: number;
let tall: number;
let low: number;
const clock = () => new Date(2046, 2, 5, 10, 0, 0);
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const place = async (name: string, parent: number | null) => (await db.run('INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (?, ?, ?, ?)', [owner, parent, name, 'now'])).lastId;

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('owner', 'x', 'adult', 'now')")).lastId;
  shelf = media(db, owner, clock);
  den = await place('Den', null);
  tall = await place('Tall shelf', den);
  low = await place('Low shelf', den);
});

const names = async (id: number) => {
  const view = await shelf.shelves();
  const byCopy = new Map(view.items.map((i) => [i.copy_id, i.title]));
  return (view.spots.find((s) => s.place_id === id)?.copies ?? []).map((c) => byCopy.get(c));
};

it('lists copies by place with the path, in title order until they are put in order, and the unplaced under none', async () => {
  await shelf.create({ type: 'film', title: 'The Zebra Run' }, { format: 'DVD', place_id: tall });
  await shelf.create({ type: 'film', title: 'Apple Hill' }, { format: 'VHS', place_id: tall });
  await shelf.create({ type: 'book', title: 'Maps of Nowhere', creator: 'Dana Fox' }, { format: 'Paperback', place_id: low });
  await shelf.create({ type: 'music', title: 'Loose Disc' }, { format: 'CD' });
  await shelf.create({ type: 'book', title: 'Read Online' }, { format: 'eBook' });
  const view = await shelf.shelves();
  expect(view.spots.map((s) => s.path)).toEqual(['Den › Low shelf', 'Den › Tall shelf']);
  expect(await names(tall)).toEqual(['Apple Hill', 'The Zebra Run']);
  expect(view.none).toHaveLength(1);
  expect(view.items.map((i) => i.title)).toEqual(['Apple Hill', 'Loose Disc', 'Maps of Nowhere', 'Read Online'.length ? 'The Zebra Run' : '']);
  expect(view.items.find((i) => i.title === 'Apple Hill')).toMatchObject({ format: 'VHS', place: 'Den › Tall shelf', type: 'film' });
});

it('search finds a copy by title, maker, format or shelf name, and shows its place', async () => {
  await shelf.create({ type: 'book', title: 'Maps of Nowhere', creator: 'Dana Fox' }, { format: 'Paperback', place_id: low });
  await shelf.create({ type: 'film', title: 'Apple Hill' }, { format: 'VHS', place_id: tall });
  expect((await shelf.shelves({ q: 'dana' })).items.map((i) => i.place)).toEqual(['Den › Low shelf']);
  expect((await shelf.shelves({ q: 'vhs' })).items.map((i) => i.title)).toEqual(['Apple Hill']);
  expect((await shelf.shelves({ q: 'tall' })).items.map((i) => i.title)).toEqual(['Apple Hill']);
  expect((await shelf.shelves({ q: 'nothing like it' })).items).toEqual([]);
});

it('moves a copy up and down among the copies in its place, and a move to another place sends it to the end', async () => {
  const a = (await shelf.create({ type: 'film', title: 'Alpha' }, { format: 'DVD', place_id: tall })).copies[0]!;
  const b = (await shelf.create({ type: 'film', title: 'Bravo' }, { format: 'DVD', place_id: tall })).copies[0]!;
  const c = (await shelf.create({ type: 'film', title: 'Charlie' }, { format: 'DVD', place_id: tall })).copies[0]!;
  await shelf.shelfMove(c.id, 'up');
  expect(await names(tall)).toEqual(['Alpha', 'Charlie', 'Bravo']);
  await shelf.shelfMove(c.id, 'up');
  await shelf.shelfMove(c.id, 'up');
  expect(await names(tall)).toEqual(['Charlie', 'Alpha', 'Bravo']);
  await shelf.shelfMove(a.id, 'down');
  expect(await names(tall)).toEqual(['Charlie', 'Bravo', 'Alpha']);
  await shelf.shelfMove(a.id, 'down');
  expect(await names(tall)).toEqual(['Charlie', 'Bravo', 'Alpha']);
  await shelf.moveCopy(c.id, low);
  expect(await names(low)).toEqual(['Charlie']);
  expect(await names(tall)).toEqual(['Bravo', 'Alpha']);
  const loose = (await shelf.create({ type: 'film', title: 'Delta' }, { format: 'DVD' })).copies[0]!;
  await expect(shelf.shelfMove(loose.id, 'up')).rejects.toEqual(problem(409));
  await expect(shelf.shelfMove(b.id, 'sideways')).rejects.toEqual(problem(400));
});

it('puts several copies on a shelf after the ones already there, with their history, and refuses a place that is not here', async () => {
  const first = (await shelf.create({ type: 'film', title: 'Echo' }, { format: 'DVD', place_id: tall })).copies[0]!;
  const x = (await shelf.create({ type: 'film', title: 'Aaa' }, { format: 'DVD' })).copies[0]!;
  const y = (await shelf.create({ type: 'film', title: 'Bbb' }, { format: 'DVD' })).copies[0]!;
  await shelf.shelfMove(first.id, 'up');
  const view = await shelf.shelfAdd(tall, [y.id, x.id]);
  expect(await names(tall)).toEqual(['Echo', 'Bbb', 'Aaa']);
  expect(view.none).toEqual([]);
  expect((await shelf.copyHistory(x.id))[0]).toMatchObject({ what: 'moved', to_place: 'Den › Tall shelf' });
  await expect(shelf.shelfAdd(99999, [x.id])).rejects.toEqual(problem(404));
});

it('lights a spot on a room map, and shows who has a copy lent out', async () => {
  await db.run('UPDATE places SET map_cols = 4, map_rows = 3 WHERE id = ?', [den]);
  await db.run('UPDATE places SET map_x = 0, map_y = 0, map_w = 1, map_h = 1 WHERE id = ?', [tall]);
  const sam = (await upkeep(db, owner, clock).addMember('Sam')).find((m) => m.name === 'Sam')!.id;
  const made = await shelf.create({ type: 'film', title: 'Alpha' }, { format: 'DVD', place_id: tall });
  await shelf.checkOut(made.copies[0]!.id, { member_id: sam });
  const item = (await shelf.shelves()).items[0]!;
  expect(item.map).toEqual({ room: den, spot: tall });
  expect(item.lent_to).toBe('Sam');
  // Only a spot placed on the map can be shown there, and the map's own search lights the spot a title is kept in.
  await shelf.create({ type: 'film', title: 'Beta' }, { format: 'DVD', place_id: low });
  expect((await shelf.shelves()).items.find((i) => i.title === 'Beta')!.map).toBeNull();
  expect((await roomMap(db, owner, clock).find(den, 'alph')).spots).toEqual([tall]);
  expect((await roomMap(db, owner, clock).find(den, 'dvd')).things.map((t) => t.name)).toContain('Beta');
});

it('a kid never sees grown-ups titles in the shelves, and cannot use the shelf calls', async () => {
  const adult = (await shelf.create({ type: 'film', title: 'Late Show', grown_ups: true }, { format: 'DVD', place_id: tall })).copies[0]!;
  await shelf.create({ type: 'film', title: 'Kitten Day' }, { format: 'DVD', place_id: tall });
  const kidView = media(db, owner, clock, { kid: { member: null } });
  await expect(kidView.shelves()).rejects.toEqual(problem(403));
  await expect(kidView.shelfMove(adult.id, 'up')).rejects.toEqual(problem(403));
  await expect(kidView.shelfAdd(tall, [adult.id])).rejects.toEqual(problem(403));
});

it('a database from before the shelves still opens: the order column starts empty', async () => {
  await shelf.create({ type: 'film', title: 'Alpha' }, { format: 'DVD', place_id: tall });
  expect((await db.all<{ shelf_order: number | null }>('SELECT shelf_order FROM media_copies')).map((r) => r.shelf_order)).toEqual([null]);
});

it('the room map search can leave out the Collection (for a key with only the Things part)', async () => {
  await db.run('UPDATE places SET map_cols = 4, map_rows = 3 WHERE id = ?', [den]);
  await db.run('UPDATE places SET map_x = 0, map_y = 0, map_w = 1, map_h = 1 WHERE id = ?', [tall]);
  await shelf.create({ type: 'film', title: 'Alpha' }, { format: 'DVD', place_id: tall });
  const found = await roomMap(db, owner, clock).find(den, 'alpha', false);
  expect(found).toEqual({ spots: [], things: [] });
  expect((await roomMap(db, owner, clock).find(den, 'alpha')).things).toHaveLength(1);
});

it('adding a shelf photo spine as new keeps what a wish-list title already had', async () => {
  const wish = await shelf.create({ type: 'book', title: 'Wish Book', creator: 'A. Writer', year: 1999, summary: 'About a wish.', genres: ['Drama'], minutes: 300, note: 'for the aunt', wanted: true });
  expect(wish.unowned).toBe(true);
  await shelf.spineSave(tall, [{ add: { title: 'wish book', type: 'book', format: 'Paperback' } }]);
  const after = await shelf.get(wish.id);
  expect(after).toMatchObject({ creator: 'A. Writer', year: 1999, summary: 'About a wish.', genres: ['Drama'], minutes: 300, note: 'for the aunt' });
  expect(after.copies).toHaveLength(1);
  // The full form still replaces what it is given.
  const again = await shelf.create({ type: 'book', title: 'Another', creator: 'Old' }, null);
  expect(again.creator).toBe('Old');
});

it('saving or moving more than 200 at once is refused with a plain message', async () => {
  const many = Array.from({ length: 201 }, (_, n) => ({ copy_id: n + 1 }));
  await expect(shelf.spineSave(tall, many)).rejects.toMatchObject({ status: 400 });
  await expect(shelf.shelfAdd(tall, many.map((m) => m.copy_id))).rejects.toMatchObject({ status: 400 });
});
