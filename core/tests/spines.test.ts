/** Reading the spines of a shelf photo: matching to the Collection, and saving in the photo's order. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { media, type MediaCollection } from '../src/media.ts';
import { migrate } from '../src/migrations.ts';
import { spinesRead } from '../src/assistant.ts';
import { guessKind, matchSpines, spineKey, type SpineCopy } from '../src/spines.ts';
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

const copy = (id: number, title: string, creator: string | null, place: number | null = null): SpineCopy => ({ copy_id: id, media_id: id, title, creator, format: 'Cassette', type: 'music', place_id: place });

it('guesses cassette and the type the model gave', () => {
  expect(guessKind('cassette')).toEqual({ type: 'music', format: 'Cassette' });
  expect(guessKind('8-track')).toEqual({ type: 'music', format: '8-track' });
  expect(guessKind(null, 'music')).toEqual({ type: 'music', format: '' });
  expect(guessKind('Cassette', 'tv')).toEqual({ type: 'show', format: 'Cassette' });
  expect(guessKind(null, 'nonsense')).toEqual({ type: 'book', format: 'Paperback' });
});

it('keeps the order read and the column of each spine, and reads the column from the answer', () => {
  const got = spinesRead('[{"title":"Alpha Song","column":1},{"title":"Bravo Song","column":1},{"title":"Charlie Song","column":2},{"title":"Delta Song","column":"two"}]');
  expect(got.spines.map((s) => [s.title, s.column])).toEqual([['Alpha Song', 1], ['Bravo Song', 1], ['Charlie Song', 2], ['Delta Song', null]]);
  const m = matchSpines(got.spines, [], 1);
  expect(m.map((x) => x.title)).toEqual(['Alpha Song', 'Bravo Song', 'Charlie Song', 'Delta Song']);
  expect(m.map((x) => x.column)).toEqual([1, 1, 2, null]);
});

it('a spine with only a creator matches the one unused copy of that maker; two copies means check', () => {
  const one = matchSpines([{ title: '', creator: 'The Example Band', format: 'Cassette', type: 'music' }], [copy(1, 'First Record', 'The Example Band'), copy(2, 'Other Record', 'Someone Else')], 9);
  expect(one[0]).toMatchObject({ copy_id: 1, status: 'match' });
  const two = matchSpines([{ title: '', creator: 'The Example Band' }], [copy(1, 'First Record', 'The Example Band'), copy(2, 'Second Record', 'the example band')], 9);
  expect(two[0]).toMatchObject({ copy_id: null, status: 'check' });
  // A copy used by an earlier spine is not counted: the second artist-only spine finds exactly one left.
  const used = matchSpines([{ title: 'First Record' }, { title: '', creator: 'The Example Band' }], [copy(1, 'First Record', 'The Example Band'), copy(2, 'Second Record', 'The Example Band')], 9);
  expect(used.map((x) => x.copy_id)).toEqual([1, 2]);
  const none = matchSpines([{ title: '', creator: 'Nobody Here' }], [copy(1, 'First Record', 'The Example Band')], 9);
  expect(none[0]).toMatchObject({ copy_id: null, status: 'check', type: 'book' });
});

it('sorts spines into match, check and new', () => {
  const copies = [copy(1, 'Maps of Nowhere', null), copy(2, 'Garden Atlas', null)];
  const got = matchSpines([{ title: 'Maps of Nowhere' }, { title: 'Garden Atlsa' }, { title: 'Totally Other Thing', format: 'Cassette' }], copies, 9);
  expect(got.map((x) => x.status)).toEqual(['match', 'check', 'new']);
  expect(got[1]!.copy_id).toBe(2);
  expect(got[2]).toMatchObject({ type: 'music', guess_format: 'Cassette' });
});

it('a cut-off answer gives every whole item read, and says it was cut', () => {
  const whole = spinesRead('[{"title":"Alpha Song","creator":"Band One"},{"title":"Bravo Song"}]');
  expect(whole).toMatchObject({ cut: false });
  const cut = spinesRead('```json\n[{"title":"Alpha Song","creator":"Band One"},{"title":"Bravo \\"Song\\""},{"title":"Charlie So');
  expect(cut.cut).toBe(true);
  expect(cut.spines.map((s) => s.title)).toEqual(['Alpha Song', 'Bravo "Song"']);
  expect(spinesRead('[{"titl').spines).toEqual([]);
});

it('reads what lies across the top or flat in front as lying, and keeps it on the spine', () => {
  const got = spinesRead('[{"title":"Row One"},{"title":"Flat Case","lying":true},{"title":"Row Two"},{"creator":"Band Name","lying":"yes"}]');
  expect(got.spines.map((s) => s.lying)).toEqual([false, true, false, false]);
  expect(matchSpines(got.spines, [], 1).map((x) => x.lying)).toEqual([false, true, false, false]);
});

it('keeps at most 200 spines', () => {
  const many = JSON.stringify(Array.from({ length: 210 }, (_, n) => ({ title: `Song ${n}` })));
  const got = spinesRead(many);
  expect(got.spines).toHaveLength(200);
  expect(got.cut).toBe(true);
});

it('will not save a new title with no title', async () => {
  await expect(shelf.spineSave(tall, [{ add: { title: ' ', type: 'music', format: 'Cassette', creator: 'The Example Band' } }])).rejects.toMatchObject({ status: 400 });
});
