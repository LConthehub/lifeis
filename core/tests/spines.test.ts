/** Reading the spines of a shelf photo: matching to the Collection, and saving in the photo's order. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { media, type MediaCollection } from '../src/media.ts';
import { migrate } from '../src/migrations.ts';
import { guessKind, spineKey } from '../src/spines.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let shelf: MediaCollection;
let tall: number;
let low: number;
const clock = () => new Date(2046, 2, 5, 10, 0, 0);
const place = async (name: string, parent: number | null) => (await db.run('INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (?, ?, ?, ?)', [owner, parent, name, 'now'])).lastId;

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('owner', 'x', 'adult', 'now')")).lastId;
  shelf = media(db, owner, clock);
  const den = await place('Den', null);
  tall = await place('Tall shelf', den);
  low = await place('Low shelf', den);
});

const order = async (id: number) => {
  const view = await shelf.shelves();
  const byCopy = new Map(view.items.map((i) => [i.copy_id, i.title]));
  return (view.spots.find((s) => s.place_id === id)?.copies ?? []).map((c) => byCopy.get(c));
};

it('drops a leading article and punctuation when comparing titles', () => {
  expect(spineKey('The Maps of Nowhere!')).toBe(spineKey('maps of nowhere'));
  expect(guessKind('dvd')).toEqual({ type: 'film', format: 'DVD' });
  expect(guessKind(null)).toEqual({ type: 'book', format: 'Paperback' });
});

it('matches exact, small typos and a missing "The", and offers the rest as new', async () => {
  await shelf.create({ type: 'book', title: 'Maps of Nowhere' }, { format: 'Paperback', place_id: tall });
  await shelf.create({ type: 'book', title: 'The Long Winter Road' }, { format: 'Hardcover', place_id: tall });
  await shelf.create({ type: 'film', title: 'Apple Hill' }, { format: 'DVD', place_id: low });
  const got = await shelf.spineMatch(tall, [{ title: 'Maps of Nowhere' }, { title: 'Long Winter Rod' }, { title: 'Apple Hil' }, { title: 'Quiet Harbor Songs', format: 'CD' }]);
  const titles = (await shelf.shelves()).items;
  const name = (id: number | null) => titles.find((i) => i.copy_id === id)?.title ?? null;
  expect(got.spines.map((s) => name(s.copy_id))).toEqual(['Maps of Nowhere', 'The Long Winter Road', 'Apple Hill', null]);
  expect(got.spines[3]).toMatchObject({ copy_id: null, type: 'music', guess_format: 'CD' });
  expect(got.spines[0]!.score).toBe(1);
});

it('two copies of one title match two spines, the one on this shelf first; a third spine is new', async () => {
  await shelf.create({ type: 'book', title: 'Twin Rivers' }, { format: 'Paperback', place_id: low });
  await shelf.create({ type: 'book', title: 'Twin Rivers' }, { format: 'Paperback' });
  const copies = (await shelf.shelves()).items;
  const onLow = copies.find((i) => i.place_id === low)!.copy_id;
  const loose = copies.find((i) => i.place_id === null)!.copy_id;
  const got = await shelf.spineMatch(low, [{ title: 'Twin Rivers' }, { title: 'Twin Rivers' }, { title: 'Twin Rivers' }]);
  expect(got.spines.map((s) => s.copy_id)).toEqual([onLow, loose, null]);
});

it('matches nothing when nothing is close', async () => {
  await shelf.create({ type: 'book', title: 'Maps of Nowhere' }, { format: 'Paperback', place_id: tall });
  expect((await shelf.spineMatch(tall, [{ title: 'Completely Different' }])).spines[0]!.copy_id).toBeNull();
  await expect(shelf.spineMatch(99999, [])).rejects.toMatchObject({ status: 404 });
});

it('saves in the photo order, adds new titles, brings copies from elsewhere, and leaves the others after', async () => {
  const a = await shelf.create({ type: 'book', title: 'Alpha' }, { format: 'Paperback', place_id: tall });
  await shelf.create({ type: 'book', title: 'Bravo' }, { format: 'Paperback', place_id: tall });
  await shelf.create({ type: 'book', title: 'Charlie' }, { format: 'Paperback', place_id: tall });
  const d = await shelf.create({ type: 'book', title: 'Delta' }, { format: 'Paperback', place_id: low });
  const view = await shelf.spineSave(tall, [
    { copy_id: d.copies[0]!.id },
    { add: { title: 'Echo Valley', type: 'book', format: 'Hardcover', creator: 'A. Writer' } },
    { copy_id: a.copies[0]!.id },
  ]);
  expect(view.spots.find((s) => s.place_id === tall)!.copies).toHaveLength(5);
  expect(await order(tall)).toEqual(['Delta', 'Echo Valley', 'Alpha', 'Bravo', 'Charlie']);
  expect(await order(low)).toEqual([]);
  expect((await shelf.shelves()).items.find((i) => i.title === 'Echo Valley')).toMatchObject({ format: 'Hardcover', creator: 'A. Writer', type: 'book' });
  await expect(shelf.spineSave(tall, [])).rejects.toMatchObject({ status: 400 });
  await expect(shelf.spineSave(tall, [{ add: { title: 'No Format', type: 'book', format: ' ' } }])).rejects.toMatchObject({ status: 400 });
});

it('a kid cannot use the spine calls', async () => {
  const kid = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('kid', 'x', 'kid', 'now')")).lastId;
  const view = media(db, kid, clock, { kid: { member: null } });
  await expect(view.spineMatch(tall, [])).rejects.toMatchObject({ status: 403 });
  await expect(view.spineSave(tall, [{ copy_id: 1 }])).rejects.toMatchObject({ status: 403 });
});
