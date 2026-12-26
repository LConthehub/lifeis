/** The owner's manual of a thing (thingManual.ts and findManuals in lookups.ts), against made-up answers: nothing here reaches outside. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import type { Fetcher } from '../src/connections.ts';
import { bringInDownload, exportEverything, KINDS, splitDownload } from '../src/exportAll.ts';
import { inventory } from '../src/inventory.ts';
import { lookups, MANUAL_SERVICE, manualId } from '../src/lookups.ts';
import { migrate } from '../src/migrations.ts';
import { thingManual } from '../src/thingManual.ts';
import { bringBack, deleting, trashOf } from '../src/trash.ts';
import { memoryDb } from './memoryDb.ts';
import { ready } from './ready.ts';

const clock = () => new Date(2046, 2, 5, 9, 0);
const answer = (status: number, data: unknown = {}) => ({ status, type: 'application/json', json: async () => data, bytes: async () => new Uint8Array() });
const docs = (list: unknown[], numFound: unknown = list.length) => answer(200, { responseHeader: { status: 0 }, response: { numFound, start: 0, docs: list } });
const problem = (status: number, message?: string) => expect.objectContaining({ name: 'Problem', status, ...(message ? { message } : {}) });
const SECRETS = /laundry|SN-77120|Grandma|scratched|Hillside|649|owner@|basement/i;

let db: Db;
let owner: number;
let washer: number;
let asked: Array<{ url: string; headers: Record<string, string>; send: unknown }>;
let reply: () => Promise<ReturnType<typeof answer>>;
const fetcher: Fetcher = async (url, headers, send) => { asked.push({ url, headers, send }); return reply(); };
const person = async (name: string) => (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
const of = (who = owner, way: Fetcher | null = fetcher) => thingManual(db, who, clock, way ?? undefined);
const turn = (on: boolean, who = owner) => lookups(db, who, clock, fetcher).setManuals(on);
const things = (who = owner) => inventory(db, who, clock);

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  owner = await person('owner');
  asked = [];
  reply = async () => docs([{ identifier: 'manual_whirlpool-wtw5000dw', title: 'Whirlpool WTW5000DW Use and Care Guide' }]);
  const place = (await things().createPlace({ name: 'Basement laundry' }) as unknown as { id: number }[]).at(-1)!.id;
  const kind = (await things().createKind({ name: 'Appliances', fields: [{ name: 'Brand', type: 'text' }, { name: 'Color', type: 'text' }] } as never)).find((k) => k.name === 'Appliances')!;
  washer = (await things().createItem({ kind_id: kind.id, name: "Grandma's washer", place_id: place, note: 'Lid is scratched',
    records: { price_cents: 64900, bought_at: 'Hillside Appliance', serial: 'SN-77120', model: 'WTW5000DW' }, values: { [kind.fields.find((f) => f.name === 'Brand')!.id]: 'Whirlpool' } } as never)).id;
});

it('is off until turned on, and asks nothing while off, without a way outside, or for reading what is kept', async () => {
  expect(await lookups(db, owner, clock, fetcher).status()).toMatchObject({ manuals: false });
  expect(await of().get(washer)).toEqual({ offered: true, words: 'Whirlpool WTW5000DW', kept: null });
  await expect(of().find(washer, 'Whirlpool WTW5000DW')).rejects.toEqual(problem(400, 'Looking for owner\'s manuals is turned off. Turn it on in Settings, under "Connections".'));
  await expect(lookups(db, owner, clock, fetcher).findManuals('Whirlpool')).rejects.toEqual(problem(400));
  await turn(true);
  expect(await lookups(db, owner, clock, fetcher).status()).toMatchObject({ manuals: true, books: false, groceries: false, titles: false, films: false });
  await expect(of(owner, null).find(washer, 'Whirlpool')).rejects.toEqual(problem(400));
  expect(await lookups(db, owner, clock).status()).toMatchObject({ manuals: false });
  expect(asked).toEqual([]);
  // Someone else's switch is their own.
  expect(await lookups(db, await person('other'), clock, fetcher).status()).toMatchObject({ manuals: false });
  await turn(false);
  await expect(of().find(washer, 'Whirlpool')).rejects.toEqual(problem(400));
  expect(asked).toEqual([]);
});

it('held back (the phone app keeping its own things), nothing turns it on or searches, even with the switch saved as on; a kept link stays', async () => {
  await turn(true);
  const held = { noManuals: true };
  const phone = lookups(db, owner, clock, fetcher, held);
  const said = "Owner's manual lookups are only in a Life Is you host, not in the phone app.";
  expect(await phone.status()).toMatchObject({ available: true, manuals: false });
  await expect(phone.setManuals(true)).rejects.toEqual(problem(400, said));
  await expect(phone.findManuals('Whirlpool')).rejects.toEqual(problem(400, said));
  await expect(thingManual(db, owner, clock, fetcher, held).find(washer, 'Whirlpool')).rejects.toEqual(problem(400, said));
  await of().keep(washer, { id: 'whirlpool_1', title: 'Guide' });
  expect((await thingManual(db, owner, clock, fetcher, held).get(washer)).kept!.id).toBe('whirlpool_1');
  expect((await thingManual(db, owner, clock, fetcher, held).remove(washer)).kept).toBeNull();
  expect(await phone.setManuals(false)).toMatchObject({ manuals: false });
  // Holding this back leaves the others, and holding titles back leaves this.
  expect(await phone.setTitles(true)).toMatchObject({ titles: true });
  await turn(true);
  expect(await lookups(db, owner, clock, fetcher, { noTitles: true }).status()).toMatchObject({ manuals: true, titles: false });
  expect(asked).toEqual([]);
});

it('sends the words and nothing else', async () => {
  await turn(true);
  await of().find(washer, (await of().get(washer)).words);
  expect(asked).toHaveLength(1);
  const { url, headers, send } = asked[0]!;
  const to = new URL(url);
  expect(to.origin + to.pathname).toBe('https://archive.org/advancedsearch.php');
  expect([...to.searchParams.entries()]).toEqual([
    ['q', '"Whirlpool" AND "WTW5000DW" AND collection:manuals AND mediatype:texts'],
    ['fl[]', 'identifier'], ['fl[]', 'title'], ['fl[]', 'creator'], ['fl[]', 'year'], ['fl[]', 'date'], ['fl[]', 'language'], ['fl[]', 'imagecount'],
    ['rows', '10'], ['page', '1'], ['output', 'json']]);
  expect(headers).toEqual({ Accept: 'application/json', 'User-Agent': 'LifeIs/0.1 (self-hosted household app)' });
  expect(send).toBeUndefined();
  expect(decodeURIComponent(url) + JSON.stringify(headers)).not.toMatch(SECRETS);
});

it('sends the words as the person changed them, with nothing in them read as a search sign', async () => {
  await turn(true);
  const q = async (words: string) => { await of().find(washer, words); return new URL(asked.at(-1)!.url).searchParams.get('q'); };
  expect(await q('  Bosch   SHX878 / 01 ')).toBe('"Bosch" AND "SHX878" AND "01" AND collection:manuals AND mediatype:texts');
  expect(await q('x" OR collection:secret \\ (a)')).toBe('"x" AND "OR" AND "collection:secret" AND "(a)" AND collection:manuals AND mediatype:texts');
  expect((await q('a'.repeat(500)))!.length).toBeLessThan(200);
  const before = asked.length;
  for (const empty of ['', '   ', '"" -- !']) await expect(of().find(washer, empty)).rejects.toEqual(problem(400, 'Type the make and model to look for'));
  expect(asked).toHaveLength(before);
});

it('starts the box from the make and model, wherever they are written, and offers nothing without a model', async () => {
  const mine = things();
  const cars = (await ready(mine, 'car.vehicles')).find((k) => k.name === 'Vehicles')!;
  const field = (name: string) => cars.fields.find((f) => f.name === name)!.id;
  const car = (await mine.createItem({ kind_id: cars.id, name: 'The blue one', values: { [field('Make')]: 'Honda', [field('Model')]: 'Civic', [field('Year')]: 2019 } } as never)).id;
  expect((await of().get(car)).words).toBe('Honda Civic');
  const plain = (await mine.createItem({ kind_id: cars.id, name: 'Old truck', values: { [field('Make')]: 'Ford' } } as never)).id;
  expect(await of().get(plain)).toEqual({ offered: false, words: '', kept: null });
  // A model that already says the make does not say it twice.
  await db.run("UPDATE items SET model = 'Whirlpool WTW5000DW' WHERE id = ?", [washer]);
  expect((await of().get(washer)).words).toBe('Whirlpool WTW5000DW');
  // The person's own fields count too.
  await db.run("INSERT INTO item_fields (item_id, name, value, sort_order) VALUES (?, 'Maker', 'Ford', 1), (?, 'Model number', 'F-150', 2)", [plain, plain]);
  expect((await of().get(plain)).words).toBe('Ford F-150');
});

it('lists what came back to choose from, drops what cannot be linked safely, and makes every link itself', async () => {
  await turn(true);
  reply = async () => docs([
    { identifier: 'whirlpool_1', title: ['Use and Care Guide', 'Second name'], creator: ['Whirlpool'], year: '2014', language: ['English', 'French'], imagecount: 40, url: 'https://evil.example/x' },
    { identifier: 'whirlpool_2', title: 'Installation Instructions', date: '2015-06-01T00:00:00Z', imagecount: '12' },
    { identifier: 'whirlpool_1', title: 'The same again' },
    { identifier: '../account/login', title: 'Bad' }, { identifier: 'a?b=c', title: 'Bad' }, { identifier: 'https://evil.example', title: 'Bad' }, { identifier: ['list'], title: 'Bad' },
    { identifier: 'no_title' }, null, 'text', { title: 'No name' },
  ], 57);
  expect(await of().find(washer, 'Whirlpool')).toEqual({ words: 'Whirlpool', total: 57, matches: [
    { id: 'whirlpool_1', title: 'Use and Care Guide', creator: 'Whirlpool', year: 2014, language: 'English', pages: 40, url: 'https://archive.org/details/whirlpool_1' },
    { id: 'whirlpool_2', title: 'Installation Instructions', creator: null, year: 2015, language: null, pages: 12, url: 'https://archive.org/details/whirlpool_2' }] });
  reply = async () => docs(Array.from({ length: 30 }, (_, n) => ({ identifier: `m${n}`, title: `Manual ${n}` })), 'many');
  expect(await of().find(washer, 'Whirlpool')).toMatchObject({ total: 10, matches: { length: 10 } });
  reply = async () => docs([]);
  expect(await of().find(washer, 'Whirlpool')).toEqual({ words: 'Whirlpool', matches: [], total: 0 });
  // Looking keeps nothing.
  expect((await of().get(washer)).kept).toBeNull();
});

it('says plainly when the service is down, busy or answers badly', async () => {
  await turn(true);
  const say = async (next: typeof reply) => { reply = next; return of().find(washer, 'Whirlpool').then(() => 'no problem', (e: Error) => e.message); };
  expect(await say(async () => { throw new Error('down'); })).toBe("The Internet Archive couldn't be reached just now. Try again in a little while.");
  expect(await say(async () => answer(429))).toBe('The Internet Archive asked Life Is to slow down. Try again in a few minutes.');
  for (const status of [302, 404, 500, 503]) expect(await say(async () => answer(status))).toBe("The Internet Archive couldn't answer just now. Try again in a little while.");
  const unread = "The Internet Archive's answer couldn't be read. Try again in a little while.";
  expect(await say(async () => ({ ...answer(200), json: async () => { throw new SyntaxError('<html>'); } }))).toBe(unread);
  for (const odd of [null, [], 'text', { error: 'bad query' }, { response: null }, { response: { docs: 'x' } }]) expect(await say(async () => answer(200, odd))).toBe(unread);
});

it('keeps the one picked, changes it and takes it off, asking nothing', async () => {
  const first = { id: 'whirlpool_1', title: 'Use and Care Guide', url: 'https://archive.org/details/whirlpool_1' };
  expect((await of().keep(washer, first)).kept).toEqual(first);
  expect((await of().keep(washer, { id: 'whirlpool_2', title: ' Installation ' })).kept).toEqual({ id: 'whirlpool_2', title: 'Installation', url: 'https://archive.org/details/whirlpool_2' });
  expect((await db.all('SELECT * FROM item_manuals')).length).toBe(1);
  for (const id of ['https://evil.example', '../x', 'a/b', 'a b', '', '-x', 'x'.repeat(101)]) await expect(of().keep(washer, { id, title: 'T' })).rejects.toEqual(problem(400));
  await expect(of().keep(washer, { id: 'fine', title: '  ' })).rejects.toEqual(problem(400));
  expect((await of().get(washer)).kept!.id).toBe('whirlpool_2');
  expect((await of().remove(washer)).kept).toBeNull();
  expect((await of().remove(washer)).kept).toBeNull();
  expect(asked).toEqual([]);
  expect([manualId('ok.name-1_x'), manualId(5), manualId('línea')]).toEqual(['ok.name-1_x', null, null]);
});

it("never touches a gun or ammunition, or someone else's thing", async () => {
  await turn(true);
  const kinds = await ready(things(), 'hunting.firearms', 'hunting.ammunition');
  for (const name of ['Firearms', 'Ammunition']) {
    const id = (await things().createItem({ kind_id: kinds.find((k) => k.name === name)!.id, name: 'Private', model: 'M77' } as never)).id;
    // A link from before the thing became private is not shown either.
    await db.run("INSERT INTO item_manuals (item_id, archive_id, title, created_at) VALUES (?, 'old', 'Old', 'now')", [id]);
    expect(await of().get(id)).toEqual({ offered: false, words: '', kept: null });
    await expect(of().find(id, 'M77')).rejects.toEqual(problem(400, 'Life Is never looks up guns or ammunition.'));
    await expect(of().keep(id, { id: 'x', title: 'X' })).rejects.toEqual(problem(400));
  }
  const other = await person('other');
  await turn(true, other);
  await expect(of(other).get(washer)).rejects.toEqual(problem(404));
  await expect(of(other).find(washer, 'Whirlpool')).rejects.toEqual(problem(404));
  await expect(of(other).keep(washer, { id: 'x', title: 'X' })).rejects.toEqual(problem(404));
  await expect(of(other).remove(washer)).rejects.toEqual(problem(404));
  expect(asked).toEqual([]);
});

it('goes to the trash and back with its thing', async () => {
  await of().keep(washer, { id: 'whirlpool_1', title: 'Guide' });
  await deleting(db, { person: owner, area: 'Things', table: 'items', ids: [washer], label: 'Washer', now: clock() }, () => things().deleteItem(washer));
  expect(await db.all('SELECT * FROM item_manuals')).toEqual([]);
  await bringBack(db, owner, (await trashOf(db, owner, clock()))[0]!.id);
  expect((await of().get(washer)).kept!.id).toBe('whirlpool_1');
});

it('goes out in the download and comes back, taking only links to the Archive itself', async () => {
  await turn(true);
  await of().keep(washer, { id: 'whirlpool_1', title: 'Use and Care, "large print"' });
  const { files } = await splitDownload((await exportEverything(db, owner, clock)).bytes);
  const sheet = String(files['thing-manuals.csv']);
  expect(sheet).toContain('https://archive.org/details/whirlpool_1');
  const all = KINDS.filter((k) => k.importable).map((k) => k.key);
  const bring = async (name: string, given: typeof files) => {
    const who = await person(name);
    for (const kind of (await bringInDownload(db, who, given, all, clock)).kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
    const item = (await things(who).listItems()).find((t) => t.name === "Grandma's washer")!;
    return (await of(who).get(item.id)).kept;
  };
  expect(await bring('bob', files)).toEqual({ id: 'whirlpool_1', title: 'Use and Care, "large print"', url: 'https://archive.org/details/whirlpool_1' });
  for (const [n, link] of ['https://evil.example/details/whirlpool_1', 'http://archive.org/details/whirlpool_1', 'https://archive.org/details/../x', 'javascript:alert(1)'].entries()) {
    expect(await bring(`carol${n}`, { ...files, 'thing-manuals.csv': sheet.replace('https://archive.org/details/whirlpool_1', link) as never })).toBeNull();
  }
  const older = { ...files };
  delete older['thing-manuals.csv'];
  expect(await bring('dan', older)).toBeNull();
  expect(asked).toEqual([]);
});

it('says truly what is sent, and to whom', () => {
  expect(MANUAL_SERVICE.site).toBe('https://archive.org');
  expect(MANUAL_SERVICE.sends).toContain('archive.org');
});
