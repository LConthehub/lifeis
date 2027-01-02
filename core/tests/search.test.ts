/** One search across everything a person keeps. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { inventory } from '../src/inventory.ts';
import { kitchen } from '../src/kitchen.ts';
import { media } from '../src/media.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { projects } from '../src/projects.ts';
import { search } from '../src/search.ts';
import { upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
const clock = () => new Date(2046, 2, 5, 10, 0, 0);

/** A kid's own sign-in keeps its own records apart (adults share the kitchen and calendar), so the tests that need "another person" use one. */
async function person(name: string, kind: 'adult' | 'kid' = 'adult'): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES (?, 'x', ?, 'now')", [name, kind])).lastId;
}

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = await person('owner');
  const things = inventory(db, owner, clock);
  const kind = (await things.createKind({ name: 'Fabric', icon: '🧶' }))[0]!.id;
  const room = (await things.createPlace({ name: 'Sewing room' }))[0]!.id;
  const shelf = (await things.createPlace({ name: 'Shelf', parent_id: room })).find((p) => p.name === 'Shelf')!.id;
  await things.createItem({ kind_id: kind, name: 'Linen, blue', place_id: shelf, activities: ['Sewing'] });
  await things.createItem({ kind_id: kind, name: '100% wool', note: 'for the blue coat' });
  await kitchen(db, owner, clock).createRecipe({ title: 'Blueberry muffins', ingredients_text: '1 cup blueberries', tags: ['breakfast'] });
  await media(db, owner, clock).create({ type: 'book', title: 'The Blue Sword', creator: 'Robin McKinley' }, { format: 'Paperback', place_id: shelf, lent_to: 'Sam' });
  await projects(db, owner, clock).createProject({ name: 'Blue linen dress', activity: 'Sewing' });
  await upkeep(db, owner, clock).create({ name: 'Oil the sewing machine', activity: 'Sewing', every_n: 6, every_unit: 'month' });
});

it('finds every kind of thing, each leading to its own page', async () => {
  const found = await search(db, owner, 'blue');
  expect(found.map((r) => [r.kind, r.title, r.detail, r.link])).toEqual([
    ['recipe', 'Blueberry muffins', 'Recipe · breakfast', '/recipes/1'],
    ['project', 'Blue linen dress', 'Project · Sewing · idea', '/projects/1'],
    ['thing', 'Linen, blue', 'Fabric · 📍 Sewing room › Shelf', '/things/1'],
    ['title', 'The Blue Sword', 'Robin McKinley · with Sam', '/media/1'],
    ['thing', '100% wool', 'Fabric', '/things/2'], // found by its note
  ]);
});

it('every word has to be there, in any order, and a place is found by its whole path', async () => {
  expect((await search(db, owner, 'blue linen')).map((r) => r.title)).toEqual(['Blue linen dress', 'Linen, blue']);
  expect((await search(db, owner, 'shelf sewing')).map((r) => [r.kind, r.title, r.detail])).toEqual([['place', 'Shelf', 'Place · Sewing room › Shelf']]);
  expect((await search(db, owner, 'sewing')).map((r) => r.kind).sort()).toEqual(['job', 'place', 'place', 'project', 'thing']); // the fabric, by what it's for
  expect((await search(db, owner, 'sam')).map((r) => r.title)).toEqual(['The Blue Sword']); // who has it
  expect((await search(db, owner, 'blue', 'title')).map((r) => r.title)).toEqual(['The Blue Sword']);
  expect(await search(db, owner, '   ')).toEqual([]);
});

it('a % or _ typed is looked for as itself, and nobody finds anyone else’s', async () => {
  expect((await search(db, owner, '100%')).map((r) => r.title)).toEqual(['100% wool']);
  expect(await search(db, owner, '_')).toEqual([]);
  expect(await search(db, await person('other', 'kid'), 'blue')).toEqual([]);
  await expect(search(db, owner, 'x'.repeat(101))).rejects.toMatchObject({ name: 'Problem', status: 400 });
  await expect(search(db, owner, 'blue', 'secrets' as never)).rejects.toMatchObject({ name: 'Problem', status: 400 });
});

it('a title lent to a household member shows the member\'s name now, after a rename', async () => {
  const sam = (await upkeep(db, owner, clock).addMember('Sam')).find((m) => m.name === 'Sam')!.id;
  const made = await media(db, owner, clock).create({ type: 'film', title: 'Kitten Day' }, { format: 'DVD' });
  await media(db, owner, clock).checkOut(made.copies[0]!.id, { member_id: sam });
  await db.run('UPDATE household_members SET name = ? WHERE id = ?', ['Samuel', sam]);
  expect((await search(db, owner, 'kitten')).map((r) => r.detail)).toEqual(['with Samuel']);
  expect((await search(db, owner, 'samuel')).map((r) => r.title)).toEqual(['Kitten Day']);
  expect(await search(db, owner, 'kitten sam ')).toBeDefined();
});

it('AND, OR, NOT, + and - and "quotes" narrow a search; a plain one finds what it always did', async () => {
  const titles = async (q: string) => (await search(db, owner, q)).map((r) => r.title);
  expect(await titles('blue linen')).toEqual(['Blue linen dress', 'Linen, blue']);
  expect(await titles('blue AND linen')).toEqual(['Blue linen dress', 'Linen, blue']);
  expect(await titles('+blue +linen')).toEqual(['Blue linen dress', 'Linen, blue']);
  expect(await titles('blue -linen')).toEqual(['Blueberry muffins', 'The Blue Sword', '100% wool']);
  expect(await titles('blue NOT linen')).toEqual(['Blueberry muffins', 'The Blue Sword', '100% wool']);
  expect(await titles('muffins OR sword')).toEqual(['Blueberry muffins', 'The Blue Sword']);
  expect(await titles('"blue linen"')).toEqual(['Blue linen dress']); // "Linen, blue" has the words, not the phrase
  expect(await titles('\u201cblue linen\u201d')).toEqual(['Blue linen dress']); // curly quotes from a phone
  expect(await titles('sewing -"sewing room"')).toEqual(['Oil the sewing machine', 'Linen, blue', 'Blue linen dress']); // not the room or the shelf in it
  expect(await titles('-blue')).toEqual([]); // only leaving things out finds nothing
});

it('a word left out keeps out what a tag brought in, and what carries a tag with that word', async () => {
  const found = async (q: string) => (await search(db, owner, q)).map((r) => [r.kind, r.title]);
  expect(await found('breakfast')).toEqual([['tag', 'breakfast'], ['recipe', 'Blueberry muffins']]);
  expect(await found('breakfast -muffins')).toEqual([['tag', 'breakfast']]); // the tag still matches; the muffins say "muffins"
  expect(await found('blue -breakfast')).not.toContainEqual(['recipe', 'Blueberry muffins']);
  expect(await found('breakfast OR sword')).toEqual([['tag', 'breakfast'], ['recipe', 'Blueberry muffins'], ['title', 'The Blue Sword']]);
});

it('the boxes that narrow one list read AND, OR, NOT and quotes too, and plain words as before', async () => {
  const cook = kitchen(db, owner, clock);
  await cook.createRecipe({ title: 'Toast', ingredients_text: '2 slices bread\nbutter' });
  const recipes = async (q: string) => (await cook.listRecipes({ q })).map((r) => r.title);
  expect(await recipes('blue')).toEqual(['Blueberry muffins']);
  expect(await recipes('blueberries OR butter')).toEqual(['Blueberry muffins', 'Toast']); // by an ingredient
  expect(await recipes('bread -butter')).toEqual([]);
  expect(await recipes('"slices bread"')).toEqual(['Toast']);
  const shelf = media(db, owner, clock);
  expect((await shelf.list({ q: 'blue -mckinley' })).map((m) => m.title)).toEqual([]);
  expect((await shelf.list({ q: 'sword OR nothing' })).map((m) => m.title)).toEqual(['The Blue Sword']);
  const things = inventory(db, owner, clock);
  expect((await things.listItems({ q: 'Linen, blue' })).map((t) => t.name)).toEqual(['Linen, blue']); // plain: as written
  expect((await things.listItems({ q: 'blue -linen' })).map((t) => t.name)).toEqual(['100% wool']); // found by its note
  expect((await things.listItems({ q: 'wool OR linen' })).map((t) => t.name).sort()).toEqual(['100% wool', 'Linen, blue']);
});

it('finds your own jottings and never another person\'s, open ones first', async () => {
  const { jottings } = await import('../src/jottings.ts');
  const mine = jottings(db, owner, clock);
  const old = await mine.add('Ask about the violet paint');
  await mine.update(old.id, { done: true });
  const open = await mine.add('Violet paint is Behr N100');
  const other = await person('other');
  await jottings(db, other, clock).add('Violet is my favorite');
  const found = await search(db, owner, 'violet');
  expect(found.map((r) => [r.kind, r.title, r.detail, r.link])).toEqual([
    ['jotting', 'Violet paint is Behr N100', 'Jotting · 2046-03-05', `/jottings?at=${open.id}`],
    ['jotting', 'Ask about the violet paint', 'Jotting · 2046-03-05 · checked off', `/jottings?at=${old.id}`],
  ]);
  expect((await search(db, other, 'violet')).map((r) => r.title)).toEqual(['Violet is my favorite']);
  expect((await search(db, owner, 'violet', 'jotting')).length).toBe(2);
  expect(await search(db, owner, 'violet', 'thing')).toEqual([]);
});

it('finds a house manual entry by what it says, unless the House Manual is turned off', async () => {
  const { manual } = await import('../src/manual.ts');
  await manual(db, owner, clock).addEntry({ section: 'emergency', title: 'Water shut-off', body: 'Crawl space, by the red valve' });
  expect((await search(db, owner, 'where is the red valve?')).map((r) => [r.kind, r.title, r.detail, r.link])).toEqual([['manual', 'Water shut-off', 'House manual · In an emergency', '/manual']]);
  expect((await search(db, await person('guest'), 'red valve'))).toEqual([]);
  await db.run(`INSERT INTO settings (key, value) VALUES ('features_off', '["manual"]') ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
  expect(await search(db, owner, 'red valve')).toEqual([]);
});

it('finds a project by one of its steps or by a note on time spent', async () => {
  const making = projects(db, owner, clock);
  const deck = await making.createProject({ name: 'Back deck' }, { steps: [{ text: 'Two coats of cedar stain' }], lines: [], costs: [] });
  await making.addSession(deck.id, { day: '2046-03-01', minutes: 90, note: 'Replaced the cracked joist' });
  expect((await search(db, owner, 'cedar stain')).map((r) => [r.kind, r.title])).toEqual([['project', 'Back deck']]);
  expect((await search(db, owner, 'joist')).map((r) => [r.kind, r.title])).toEqual([['project', 'Back deck']]);
});
