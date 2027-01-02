/** The AI apps' add_place: a room, or a spot inside one, behind "It may add things", and never the same place twice. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { callTool, connectionTools, connector, type Live, type SectionId } from '../src/connector.ts';
import { inventory } from '../src/inventory.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
let bob: number;
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 10, 0, 0)), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

async function connection(owner: number, ticks: { add?: boolean; edit?: boolean } = {}, sections: SectionId[] = ['things']): Promise<Live> {
  const made = await db.run(
    `INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, may_edit, may_remove, access_hash, refresh_hash, created_at) VALUES (?, 'c1', 'Claude', 'Claude on my iPad', ?, ?, ?, 0, 'a', 'b', 'now')`,
    [owner, sections.join(','), ticks.add ? 1 : 0, ticks.edit ? 1 : 0]);
  return { id: made.lastId, owner, name: 'Claude on my iPad', sections, may_add: ticks.add === true, may_edit: ticks.edit === true, may_remove: false };
}
const call = (live: Live, tool: string, args: Record<string, unknown> = {}) => callTool(db, clock, live, tool, args);
const read = async (live: Live, tool: string, args: Record<string, unknown> = {}) => JSON.parse(await call(live, tool, args)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const paths = async (who = ana) => (await inventory(db, who, clock).listPlaces()).map((p) => p.path);

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('ana', 'x', 'adult', 'now')")).lastId;
  bob = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('bob', 'x', 'adult', 'now')")).lastId;
  const things = inventory(db, ana, clock);
  await things.createKind({ name: 'Tools' });
  const room = (await things.createPlace({ name: 'Dining Room' })).find((p) => p.name === 'Dining Room')!.id;
  await things.createPlace({ name: 'Clamshell 1', parent_id: room });
  await things.createPlace({ name: 'Kitchen' });
});

it('is offered with Things and "It may add things", and with nothing less', async () => {
  const names = (sections: SectionId[], ticks: Partial<Live>) => connectionTools({ sections, may_add: false, ...ticks }).map((t) => t.name);
  expect(names(['things'], { may_add: true })).toEqual(['find_things', 'add_place', 'add_thing', 'make_stickers', 'get_trash', 'bring_back']);
  expect(names(['things'], { may_edit: true, may_remove: true })).not.toContain('add_place');
  expect(names(['kitchen', 'projects'], { may_add: true })).not.toContain('add_place');
  const tool = connectionTools({ sections: ['things'], may_add: true }).find((t) => t.name === 'add_place')!;
  expect(tool.annotations).toEqual({ readOnlyHint: false, destructiveHint: false, openWorldHint: false });
  expect(tool.title + tool.description).not.toMatch(/—/);

  await expect(call(await connection(ana), 'add_place', { place: 'Bedroom' })).rejects.toEqual(problem(403));
  await expect(call(await connection(ana, { add: true }, ['kitchen']), 'add_place', { place: 'Bedroom' })).rejects.toEqual(problem(403));
  expect(await paths()).toEqual(['Dining Room', 'Dining Room › Clamshell 1', 'Kitchen']);
});

it('adds a room, a spot inside a room, and a room with its spot in one go', async () => {
  const live = await connection(ana, { add: true });
  expect(await call(live, 'add_place', { place: 'Bedroom' })).toBe('Added the place Bedroom.');
  expect(await call(live, 'add_place', { place: 'Bedroom › Desk' })).toBe('Added the place Bedroom › Desk.');
  expect(await call(live, 'add_place', { place: ' Garage >  Shelf 2 > Bin A ' })).toBe('Added the places Garage, Garage › Shelf 2, Garage › Shelf 2 › Bin A.');
  expect(await paths()).toEqual(['Bedroom', 'Bedroom › Desk', 'Dining Room', 'Dining Room › Clamshell 1', 'Garage', 'Garage › Shelf 2', 'Garage › Shelf 2 › Bin A', 'Kitchen']);
  // The note says who added it, as on a thing. A place that was already there keeps its own.
  const notes = await db.all<{ name: string; note: string | null }>('SELECT name, note FROM places WHERE owner_id = ? ORDER BY id', [ana]);
  expect(notes.find((p) => p.name === 'Desk')!.note).toBe('Added by Claude on my iPad');
  expect(notes.find((p) => p.name === 'Kitchen')!.note).toBeNull();
  // find_things lists every place, with or without something in it, and add_thing can use the new one at once.
  expect((await read(live, 'find_things')).places).toEqual(await paths());
  expect(await call(live, 'add_thing', { name: 'Label maker', kind: 'Tools', place: 'bedroom > desk' })).toMatch(/kept in Bedroom › Desk/);
  const log = (await connector(db, ana, clock).status()).log;
  expect(log.filter((l) => l.kind === 'add').map((l) => l.what)).toEqual(expect.arrayContaining(['Added a place: Bedroom', 'Added a place: Bedroom › Desk', 'Added a place: Garage › Shelf 2 › Bin A']));
});

it('uses a place that is already there, in any capitals, and never makes it twice', async () => {
  const live = await connection(ana, { add: true });
  expect(await call(live, 'add_place', { place: 'dining room' })).toBe('Dining Room is already one of the places. Nothing was added.');
  expect(await call(live, 'add_place', { place: 'DINING ROOM › clamshell 1' })).toBe('Dining Room › Clamshell 1 is already one of the places. Nothing was added.');
  expect(await call(live, 'add_place', { place: 'Dining room › Craft table' })).toBe('Added the place Dining Room › Craft table.');
  // A name alone that is a spot inside a room is that spot, as it is for add_thing.
  expect(await call(live, 'add_place', { place: 'craft table' })).toBe('Dining Room › Craft table is already one of the places. Nothing was added. To add one more with that name somewhere else, give the whole place.');
  expect(await call(live, 'add_place', { place: 'Clamshell 1 › Top drawer' })).toBe('Added the place Dining Room › Clamshell 1 › Top drawer.');
  expect(await paths()).toEqual(['Dining Room', 'Dining Room › Clamshell 1', 'Dining Room › Clamshell 1 › Top drawer', 'Dining Room › Craft table', 'Kitchen']);
  const log = (await connector(db, ana, clock).status()).log;
  expect(log.map((l) => l.what)).toContain('Tried to add a place: Dining Room (already there)');
});

it('asks for the whole place when a name fits more than one, and adds nothing', async () => {
  const live = await connection(ana, { add: true });
  await call(live, 'add_place', { place: 'Kitchen › Shelf' });
  await call(live, 'add_place', { place: 'Dining Room › Shelf' });
  await expect(call(live, 'add_place', { place: 'Shelf' })).rejects.toThrow(/More than one place fits "Shelf": Dining Room › Shelf, Kitchen › Shelf\. Give the whole place\. Nothing was added\./);
  await expect(call(live, 'add_place', { place: 'shelf › Bin' })).rejects.toEqual(problem(400));
  expect(await paths()).not.toContain('Shelf');

  // Two places with the very same name in one room (the app allows it): that place is "already there", but nothing goes inside "it".
  const things = inventory(db, ana, clock);
  const room = (await things.listPlaces()).find((p) => p.path === 'Dining Room')!.id;
  await things.createPlace({ name: 'Deep Freezer', parent_id: room });
  await things.createPlace({ name: 'Deep Freezer', parent_id: room });
  expect(await call(live, 'add_place', { place: 'Dining Room › Deep Freezer' })).toBe('Dining Room › Deep Freezer is already one of the places. Nothing was added.');
  await expect(call(live, 'add_place', { place: 'Dining Room › Deep Freezer › Top basket' })).rejects.toThrow(/Two places are called "Dining Room › Deep Freezer"/);
  expect((await paths()).filter((p) => p.includes('Deep Freezer'))).toEqual(['Dining Room › Deep Freezer', 'Dining Room › Deep Freezer']);
});

it('refuses a place with an empty part, a name that is too long or too many levels, and makes none of it', async () => {
  const live = await connection(ana, { add: true });
  const before = await paths();
  for (const place of ['', '   ', 'Bedroom › ', '› Desk', 'Bedroom › › Desk', `Bedroom › ${'x'.repeat(81)}`]) await expect(call(live, 'add_place', { place }), place).rejects.toEqual(problem(400));
  await expect(call(live, 'add_place', { place: 7 })).rejects.toEqual(problem(400));
  await expect(call(live, 'add_place', {})).rejects.toEqual(problem(400));
  // Eleven deep is one too many: the ten that would fit are not left behind.
  await expect(call(live, 'add_place', { place: Array.from({ length: 11 }, (_, at) => `Level ${at + 1}`).join(' › ') })).rejects.toEqual(problem(400));
  expect(await paths()).toEqual(before);
  expect(await call(live, 'add_place', { place: Array.from({ length: 10 }, (_, at) => `Level ${at + 1}`).join(' › ') })).toMatch(/^Added the places Level 1, /);
});

it('reaches only the places of the person the connection is for', async () => {
  const his = await connection(bob, { add: true });
  expect(await call(his, 'add_place', { place: 'Dining Room › Hutch' })).toBe('Added the places Dining Room, Dining Room › Hutch.');
  expect(await paths(bob)).toEqual(['Dining Room', 'Dining Room › Hutch']);
  expect(await paths()).toEqual(['Dining Room', 'Dining Room › Clamshell 1', 'Kitchen']);
  expect((await read(his, 'find_things')).places).toEqual(['Dining Room', 'Dining Room › Hutch']);
});

it('add_thing and change_thing never make a place: the refusal names add_place only when this connection has it', async () => {
  const adds = await connection(ana, { add: true });
  await expect(call(adds, 'add_thing', { name: 'Printer', kind: 'Tools', place: 'Bedroom › Desk' })).rejects.toThrow(/^There is no place called "Bedroom › Desk"\. Places: .*Dining Room › Clamshell 1.*\. To make it, use add_place first, then try again\.$/);
  expect(await db.all('SELECT id FROM items WHERE owner_id = ?', [ana])).toEqual([]);
  expect(await paths()).toEqual(['Dining Room', 'Dining Room › Clamshell 1', 'Kitchen']);

  const hammer = (await inventory(db, ana, clock).createItem({ kind_id: (await inventory(db, ana, clock).listKinds()).find((k) => k.name === 'Tools')!.id, name: 'Hammer' })).id;
  const edits = await connection(ana, { edit: true });
  const refusal = await call(edits, 'change_thing', { id: hammer, place: 'Shed' }).then(() => '', (e: Error) => e.message);
  expect(refusal).toMatch(/There is no place called "Shed"/);
  expect(refusal).not.toMatch(/add_place/);
});
