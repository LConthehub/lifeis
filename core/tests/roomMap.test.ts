/** The room map: a grid on a room, its spots laid on it, what is kept in each, and finding things. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { inventory } from '../src/inventory.ts';
import { manual } from '../src/manual.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { fits, overlaps, roomMap, spotOf } from '../src/roomMap.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
const clock = () => new Date(2046, 2, 5, 10, 0, 0);
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

async function person(name: string): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
}

async function place(name: string, parent: number | null = null, who = owner): Promise<number> {
  return (await db.run('INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (?, ?, ?, ?)', [who, parent, name, 'now'])).lastId;
}

async function thing(name: string, placeId: number | null, who = owner): Promise<number> {
  const mine = inventory(db, who, clock);
  const kinds = (await mine.listKinds()).length ? await mine.listKinds() : await mine.createKind({ name: 'Tools' });
  return (await mine.createItem({ kind_id: kinds[0]!.id, name, place_id: placeId })).id;
}

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = await person('owner');
});

it('boxes fit inside a grid or not, and overlap only when they share a box', () => {
  expect(fits({ x: 0, y: 0, w: 4, h: 3 }, 4, 3)).toBe(true);
  expect(fits({ x: 3, y: 0, w: 2, h: 1 }, 4, 3)).toBe(false);
  expect(fits({ x: 0, y: 0, w: 0, h: 1 }, 4, 3)).toBe(false);
  expect(fits({ x: -1, y: 0, w: 1, h: 1 }, 4, 3)).toBe(false);
  expect(fits({ x: 0.5, y: 0, w: 1, h: 1 }, 4, 3)).toBe(false);
  expect(overlaps({ x: 0, y: 0, w: 2, h: 2 }, { x: 1, y: 1, w: 2, h: 2 })).toBe(true);
  expect(overlaps({ x: 0, y: 0, w: 2, h: 2 }, { x: 2, y: 0, w: 2, h: 2 })).toBe(false);
  expect(overlaps({ x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 1, w: 1, h: 1 })).toBe(false);
});

it('a place inside a spot belongs to the spot; one outside the room belongs to none', () => {
  const rows = [{ id: 1, parent_id: null }, { id: 2, parent_id: 1 }, { id: 3, parent_id: 2 }, { id: 4, parent_id: null }];
  expect(spotOf(rows, 1, 2)).toBe(2);
  expect(spotOf(rows, 1, 3)).toBe(2);
  expect(spotOf(rows, 1, 1)).toBeNull();
  expect(spotOf(rows, 1, 4)).toBeNull();
  expect(spotOf(rows, 1, null)).toBeNull();
});

it('a room starts with no map; a grid is made, resized and taken away', async () => {
  const room = await place('Garage');
  const map = roomMap(db, owner, clock);
  expect((await map.get(room)).grid).toBeNull();
  expect((await map.setGrid(room, 4, 3)).grid).toEqual({ cols: 4, rows: 3 });
  expect((await map.setGrid(room, 7, 12)).grid).toEqual({ cols: 7, rows: 12 });
  for (const [c, r] of [[0, 3], [8, 3], [12, 3], [3, 13], [2.5, 2]]) await expect(map.setGrid(room, c!, r!)).rejects.toEqual(problem(400));
  await expect(map.setGrid(9999, 4, 3)).rejects.toEqual(problem(404));
  expect((await map.removeGrid(room)).grid).toBeNull();
});

it('spots are placed on the grid, cannot overlap or leave it, and move or come off', async () => {
  const room = await place('Garage');
  const shelf = await place('Shelf', room);
  const bin = await place('Bin', room);
  const map = roomMap(db, owner, clock);
  await expect(map.placeSpot(room, shelf, { x: 0, y: 0, w: 1, h: 1 })).rejects.toEqual(problem(409));
  await map.setGrid(room, 4, 3);
  let m = await map.get(room);
  expect(m.spots.map((s) => [s.name, s.box])).toEqual([['Bin', null], ['Shelf', null]]);
  m = await map.placeSpot(room, shelf, { x: 0, y: 0, w: 2, h: 1 });
  expect(m.spots[0]).toMatchObject({ name: 'Shelf', box: { x: 0, y: 0, w: 2, h: 1 } });
  await expect(map.placeSpot(room, bin, { x: 1, y: 0, w: 1, h: 1 })).rejects.toEqual(problem(409));
  await expect(map.placeSpot(room, bin, { x: 3, y: 2, w: 2, h: 1 })).rejects.toEqual(problem(400));
  await expect(map.placeSpot(room, 9999, { x: 0, y: 2, w: 1, h: 1 })).rejects.toEqual(problem(404));
  m = await map.placeSpot(room, bin, { x: 3, y: 2, w: 1, h: 1 });
  expect(m.spots.map((s) => s.name)).toEqual(['Bin', 'Shelf']);
  // Moving a spot onto its own boxes is fine.
  m = await map.placeSpot(room, shelf, { x: 0, y: 0, w: 3, h: 2 });
  expect(m.spots.find((s) => s.name === 'Shelf')!.box).toEqual({ x: 0, y: 0, w: 3, h: 2 });
  // A smaller grid is refused while a spot would be cut off.
  await expect(map.setGrid(room, 3, 3)).rejects.toEqual(problem(409));
  expect((await map.setGrid(room, 4, 2).catch((e) => e)).name).toBe('Problem');
  m = await map.clearSpot(room, bin);
  expect(m.spots.find((s) => s.name === 'Bin')!.box).toBeNull();
  expect((await map.setGrid(room, 4, 2)).grid).toEqual({ cols: 4, rows: 2 });
  // Taking the map away leaves the places.
  m = await map.removeGrid(room);
  expect(m.spots.map((s) => [s.name, s.box])).toEqual([['Bin', null], ['Shelf', null]]);
});

it('a spot moved to another place, or whose room is removed, leaves the map', async () => {
  const mine = inventory(db, owner, clock);
  const room = await place('Garage');
  const other = await place('Shed');
  const shelf = await place('Shelf', room);
  const map = roomMap(db, owner, clock);
  await map.setGrid(room, 4, 3);
  await map.placeSpot(room, shelf, { x: 0, y: 0, w: 1, h: 1 });
  await mine.updatePlace(shelf, { name: 'Shelf', parent_id: other });
  await mine.updatePlace(shelf, { name: 'Shelf', parent_id: room });
  expect((await map.get(room)).spots[0]!.box).toBeNull();
  await map.placeSpot(room, shelf, { x: 0, y: 0, w: 1, h: 1 });
  await mine.deletePlace(room);
  const row = (await db.get<{ map_x: number | null; parent_id: number | null }>('SELECT map_x, parent_id FROM places WHERE id = ?', [shelf]))!;
  expect(row).toEqual({ map_x: null, parent_id: null });
});

it('a spot that no longer fits or lands on another is shown as not placed', async () => {
  const room = await place('Garage');
  const a = await place('A', room);
  const b = await place('B', room);
  const map = roomMap(db, owner, clock);
  await map.setGrid(room, 2, 2);
  await db.run('UPDATE places SET map_x = 0, map_y = 0, map_w = 2, map_h = 1 WHERE id = ?', [a]);
  await db.run('UPDATE places SET map_x = 1, map_y = 0, map_w = 1, map_h = 1 WHERE id = ?', [b]);
  expect((await map.get(room)).spots.map((s) => [s.name, s.box !== null])).toEqual([['A', true], ['B', false]]);
  await db.run('UPDATE places SET map_x = 5 WHERE id = ?', [a]);
  expect((await map.get(room)).spots.map((s) => [s.name, s.box !== null])).toEqual([['B', true], ['A', false]]);
});

it('tapping a spot shows what is kept in it and in places inside it, and the manual notes, private ones marked', async () => {
  const room = await place('Garage');
  const shelf = await place('Tool shelf', room);
  const bin = await place('Blue bin', shelf);
  const bench = await place('Workbench', room);
  await thing('Hammer', shelf);
  await thing('Screws', bin);
  await thing('Vise', bench);
  const book = manual(db, owner, clock);
  await book.addEntry({ section: 'house', title: 'Breaker key', body: 'In the blue bin', place_id: bin });
  await book.addEntry({ section: 'house', title: 'Safe code', body: 'Ask Hank', place_id: shelf, private: true });
  await book.addEntry({ section: 'house', title: 'Bench light', place_id: bench });
  const map = roomMap(db, owner, clock);
  await map.setGrid(room, 4, 3);
  await map.placeSpot(room, shelf, { x: 0, y: 0, w: 2, h: 1 });
  const seen = await map.get(room);
  expect(seen.spots.map((s) => [s.name, s.things, s.notes])).toEqual([['Tool shelf', 2, 2], ['Workbench', 1, 1]]);
  const there = await map.spotContents(room, shelf);
  expect(there.spot).toMatchObject({ name: 'Tool shelf', path: 'Garage › Tool shelf' });
  expect(there.things.map((t) => t.name).sort()).toEqual(['Hammer', 'Screws']);
  expect(there.notes.map((n) => [n.title, n.private, n.place])).toEqual([['Breaker key', false, 'Garage › Tool shelf › Blue bin'], ['Safe code', true, 'Garage › Tool shelf']]);
  await expect(map.spotContents(room, room)).rejects.toEqual(problem(404));
});

it('a search lights the spots that hold a match, including through places inside them', async () => {
  const room = await place('Garage');
  const shelf = await place('Tool shelf', room);
  const bin = await place('Blue bin', shelf);
  const bench = await place('Workbench', room);
  await thing('Hammer', shelf);
  await thing('Claw screwdriver', bin);
  await thing('Claw hammer', bench);
  await thing('Hammer drill', null);
  const map = roomMap(db, owner, clock);
  const found = await map.find(room, 'hammer');
  expect(found.spots.sort()).toEqual([shelf, bench].sort());
  expect(found.things.map((t) => t.name).sort()).toEqual(['Claw hammer', 'Hammer']);
  expect((await map.find(room, 'screwdriver')).spots).toEqual([shelf]);
  expect((await map.find(room, '   ')).spots).toEqual([]);
  expect((await map.find(room, 'nothing like this')).spots).toEqual([]);
});

it('a person sees only their own places; another person cannot reach a room', async () => {
  const room = await place('Garage');
  const other = await person('other');
  const theirs = roomMap(db, other, clock);
  await expect(theirs.get(room)).rejects.toEqual(problem(404));
  await expect(theirs.setGrid(room, 4, 3)).rejects.toEqual(problem(404));
  expect(await theirs.list()).toEqual([]);
  await roomMap(db, owner, clock).setGrid(room, 5, 4);
  expect(await roomMap(db, owner, clock).list()).toEqual([{ id: room, name: 'Garage', path: 'Garage', cols: 5, rows: 4 }]);
});
