/** Typed words that are never lost or doubled: a typed place, a thing already owned, and a thing's kind changed. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { inventory, type Inventory } from '../src/inventory.ts';
import { LATEST, migrate } from '../src/migrations.ts';
// @ts-expect-error a plain page file with no types: the pages use it, and this checks the same code
import { matchPlace } from '../../frontend/src/placeMatch.js';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let things: Inventory;
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  const owner = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('owner', 'x', 'now')")).lastId;
  things = inventory(db, owner, () => new Date(2046, 2, 5, 10, 0, 0));
});

it('typed words name one place by its whole name, its path or its last part, in any case', async () => {
  const house = (await things.createPlace({ name: 'House' })).find((p) => p.name === 'House')!;
  await things.createPlace({ name: 'Living room', parent_id: house.id });
  await things.createPlace({ name: 'Shed' });
  await things.createPlace({ name: 'Shelf', parent_id: house.id });
  const places = await things.listPlaces();
  const living = places.find((p) => p.name === 'Living room')!;
  expect(matchPlace(places, 'Living room').spot.id).toBe(living.id);
  expect(matchPlace(places, '  living   ROOM ').spot.id).toBe(living.id);
  expect(matchPlace(places, 'house > living room').spot.id).toBe(living.id);
  expect(matchPlace(places, 'House').spot.name).toBe('House');
  expect(matchPlace(places, 'Attic')).toEqual({ none: true });
  expect(matchPlace(places, '')).toEqual({ none: true });
  // Two places with the same name in different rooms: not one, so never chosen quietly.
  await things.createPlace({ name: 'Shelf', parent_id: living.id });
  const again = await things.listPlaces();
  expect(matchPlace(again, 'shelf').several).toHaveLength(2);
  expect(matchPlace(again, 'Living room › Shelf').spot.path).toBe('House › Living room › Shelf');
});

it('a name typed for something already owned finds it, in any case, and nothing else', async () => {
  const kind = (await things.createKind({ name: 'Kitchen things' }))[0]!.id;
  const oven = await things.createItem({ kind_id: kind, name: 'Dutch oven' });
  await things.createItem({ kind_id: kind, name: 'Dutch oven lid' });
  expect((await things.namedLike('dutch  OVEN')).map((i) => i.id)).toEqual([oven.id]);
  expect(await things.namedLike('Wok')).toEqual([]);
  expect(await things.namedLike('   ')).toEqual([]);
  await things.createItem({ kind_id: kind, name: 'Dutch Oven' });
  expect(await things.namedLike('Dutch oven')).toHaveLength(2);
  await things.letGo(oven.id, { how: 'sold' });
  expect(await things.namedLike('Dutch oven')).toHaveLength(1);
});

it('moving an owned thing here keeps the count of things the same', async () => {
  const kind = (await things.createKind({ name: 'Kitchen things' }))[0]!.id;
  const shelf = (await things.createPlace({ name: 'Shelf' })).find((p) => p.name === 'Shelf')!.id;
  const mixer = await things.createItem({ kind_id: kind, name: 'Stand mixer' });
  const [found] = await things.namedLike('stand mixer');
  await things.moveItem(found!.id, shelf, null);
  expect((await things.listItems()).length).toBe(1);
  expect((await things.getItem(mixer.id)).place_id).toBe(shelf);
});

it("a thing's kind can be changed: matching details carry over, the rest are kept as its own fields", async () => {
  const made = await things.createKind({ name: 'Machines', fields: [{ name: 'Brand', type: 'text' }, { name: 'Voltage', type: 'number' }] });
  const machines = made.find((k) => k.name === 'Machines')!;
  const toolsMade = await things.createKind({ name: 'Tools', fields: [{ name: 'brand', type: 'text' }, { name: 'Lent to', type: 'text' }] });
  const tools = toolsMade.find((k) => k.name === 'Tools')!;
  const brand = machines.fields.find((f) => f.name === 'Brand')!;
  const volts = machines.fields.find((f) => f.name === 'Voltage')!;
  const saw = await things.createItem({ kind_id: machines.id, name: 'Saw', activities: ['Sewing'], values: { [brand.id]: 'Acme', [volts.id]: 120 } });
  const changed = await things.updateItem(saw.id, { name: 'Saw', kind_id: tools.id });
  expect(changed.kind_id).toBe(tools.id);
  expect(changed.values[String(tools.fields.find((f) => f.name === 'brand')!.id)]).toBe('Acme');
  expect(changed.own_fields).toEqual([{ name: 'Voltage', value: '120' }]);
  expect(changed.activities).toEqual(['Sewing']);
  // The new kind's own field can be set in the same change.
  const lent = tools.fields.find((f) => f.name === 'Lent to')!;
  const again = await things.updateItem(saw.id, { name: 'Saw', values: { [lent.id]: 'Sam' } });
  expect(again.values[String(lent.id)]).toBe('Sam');
});

it('a kind that is not there cannot take a thing', async () => {
  const kind = (await things.createKind({ name: 'Kitchen things' }))[0]!.id;
  const one = await things.createItem({ kind_id: kind, name: 'Whisk' });
  await expect(things.updateItem(one.id, { name: 'Whisk', kind_id: 99999 })).rejects.toEqual(problem(404));
});

it('a form that carried the details over itself is taken at its word: nothing is added twice or brought back', async () => {
  const machines = (await things.createKind({ name: 'Bench machines', fields: [{ name: 'Electric', type: 'yesno' }] })).find((k) => k.name === 'Bench machines')!;
  const tools = (await things.createKind({ name: 'Bench tools' })).find((k) => k.name === 'Bench tools')!;
  const saw = await things.createItem({ kind_id: machines.id, name: 'Saw', values: { [machines.fields[0]!.id]: true } });
  const changed = await things.updateItem(saw.id, { name: 'Saw', kind_id: tools.id, values: {}, own_fields: [{ name: 'Electric', value: 'Sí' }] });
  expect(changed.own_fields).toEqual([{ name: 'Electric', value: 'Sí' }]);
});
