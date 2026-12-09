/** Checking a copy out to a person in the household, or to a name, and back in. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { media, type MediaCollection } from '../src/media.ts';
import { migrate } from '../src/migrations.ts';
import { reminders } from '../src/reminders.ts';
import { search } from '../src/search.ts';
import { upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let shelf: MediaCollection;
let time = new Date(2046, 2, 5, 10, 0, 0);
const clock = () => time;
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

beforeEach(async () => {
  time = new Date(2046, 2, 5, 10, 0, 0);
  db = memoryDb();
  await migrate(db);
  owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('owner', 'x', 'adult', 'now')")).lastId;
  shelf = media(db, owner, clock);
});

const kid = async (name: string) => (await upkeep(db, owner, clock).addMember(name)).find((m) => m.name === name)!.id;

it('checks a copy out to a household member, and the name is kept with it', async () => {
  const sam = await kid('Sam');
  const moana = await shelf.create({ type: 'film', title: 'Moana', year: 2016 }, { format: 'DVD', barcode: '786936840115' });
  const copy = moana.copies[0]!;
  const out = await shelf.checkOut(copy.id, { member_id: sam });
  expect(out.copies[0]).toMatchObject({ lent_to: 'Sam', lent_member: sam, lent_on: '2046-03-05' });
  expect(out.lent_to).toEqual(['Sam']);
  expect((await shelf.list({ lent: true })).map((m) => m.title)).toEqual(['Moana']);

  const back = await shelf.checkIn(copy.id);
  expect(back.copies[0]).toMatchObject({ lent_to: null, lent_member: null, lent_on: null });
  expect(await shelf.list({ lent: true })).toEqual([]);
});

it('a typed name that is a member\'s name is linked to them, and any other name stays a name', async () => {
  const sam = await kid('Sam');
  const a = await shelf.create({ type: 'film', title: 'Moana' }, { format: 'DVD' });
  const b = await shelf.create({ type: 'film', title: 'Up' }, { format: 'DVD' });
  expect((await shelf.checkOut(a.copies[0]!.id, { to: '  sam ' })).copies[0]).toMatchObject({ lent_to: 'Sam', lent_member: sam });
  expect((await shelf.checkOut(b.copies[0]!.id, { to: 'Aunt Joan' })).copies[0]).toMatchObject({ lent_to: 'Aunt Joan', lent_member: null });
  // The old way, a copy form with a name typed in, links the same way.
  const c = await shelf.create({ type: 'film', title: 'Cars' }, { format: 'DVD', lent_to: 'SAM', lent_on: '2046-02-01' });
  expect(c.copies[0]).toMatchObject({ lent_to: 'Sam', lent_member: sam, lent_on: '2046-02-01' });
});

it('refuses someone who is not in the household, a copy with nobody named, and a copy already out to another person', async () => {
  const sam = await kid('Sam');
  const moana = await shelf.create({ type: 'film', title: 'Moana' }, { format: 'DVD' });
  const id = moana.copies[0]!.id;
  await expect(shelf.checkOut(id, { member_id: 9999 })).rejects.toEqual(problem(404));
  await expect(shelf.checkOut(id, {})).rejects.toEqual(problem(400));
  await shelf.checkOut(id, { member_id: sam });
  await expect(shelf.checkOut(id, { to: 'Aunt Joan' })).rejects.toEqual(expect.objectContaining({ status: 409, message: 'Moana is with Sam. Check it in first.' }));
  // The same person again changes nothing, and the day it went stays.
  time = new Date(2046, 2, 9, 10, 0, 0);
  expect((await shelf.checkOut(id, { to: 'sam' })).copies[0]!.lent_on).toBe('2046-03-05');
  // Someone else's copy is not there to check out.
  const other = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('other', 'x', 'adult', 'now')")).lastId;
  await expect(media(db, other, clock).checkOut(id, { to: 'Sam' })).rejects.toEqual(problem(404));
  await expect(media(db, other, clock).checkIn(id)).rejects.toEqual(problem(404));
});

it('a person who is cared for is not offered, and the people offered are children, then adults', async () => {
  await kid('Sam');
  const care = await db.run("INSERT INTO household_members (owner_id, name, created_at, shared) VALUES (?, 'Grandma', 'now', 0)", [owner]);
  await db.run("INSERT INTO care_people (owner_id, member_id, created_at) VALUES (?, ?, 'now')", [owner, care.lastId]);
  const names = (await shelf.borrowers()).map((b) => [b.kind, b.name]);
  expect(names).toEqual([['member', 'Sam'], ['adult', 'owner']]);
  const grandma = await shelf.create({ type: 'film', title: 'Up' }, { format: 'DVD' });
  await expect(shelf.checkOut(grandma.copies[0]!.id, { member_id: care.lastId })).rejects.toEqual(problem(404));
});

it('lists what is checked out by person, the oldest first, and a renamed child keeps their movies', async () => {
  const sam = await kid('Sam');
  const mia = await kid('Mia');
  const make = async (title: string) => (await shelf.create({ type: 'film', title }, { format: 'DVD' })).copies[0]!.id;
  const moana = await make('Moana');
  const up = await make('Up');
  const cars = await make('The Cars');
  const joan = await make('Dune');
  await shelf.checkOut(up, { member_id: sam, on: '2046-02-20' });
  await shelf.checkOut(moana, { member_id: sam, on: '2046-02-01' });
  await shelf.checkOut(cars, { member_id: mia });
  await shelf.checkOut(joan, { to: 'Aunt Joan' });
  const got = await shelf.checkedOut();
  expect(got.map((g) => [g.person, g.member_id, g.items.map((i) => i.title)])).toEqual([
    ['Aunt Joan', null, ['Dune']],
    ['Mia', mia, ['The Cars']],
    ['Sam', sam, ['Moana', 'Up']],
  ]);
  expect(got[2]!.items[0]).toMatchObject({ format: 'DVD', since: '2046-02-01', type: 'film' });

  await upkeep(db, owner, clock).renameMember(sam, 'Samuel');
  expect((await shelf.checkedOut()).map((g) => g.person)).toEqual(['Aunt Joan', 'Mia', 'Samuel']);
  expect((await shelf.get((await shelf.list()).find((m) => m.title === 'Up')!.id)).copies[0]!.lent_to).toBe('Samuel');
  // A child taken out of the household leaves the name behind, so nothing is lost.
  await upkeep(db, owner, clock).removeMember(mia);
  expect((await shelf.checkedOut()).map((g) => [g.person, g.member_id])).toEqual([['Aunt Joan', null], ['Mia', null], ['Samuel', sam]]);
});

it('a long loan says where the movie is, calmly, for someone in the house', async () => {
  const sam = await kid('Sam');
  const moana = await shelf.create({ type: 'film', title: 'Moana' }, { format: 'DVD' });
  const dune = await shelf.create({ type: 'film', title: 'Dune' }, { format: 'DVD' });
  await shelf.checkOut(moana.copies[0]!.id, { member_id: sam, on: '2046-01-20' });
  await shelf.checkOut(dune.copies[0]!.id, { to: 'Aunt Joan', on: '2046-01-20' });
  const digest = await reminders(db, owner, clock, {}).digest();
  expect(digest.lines.map((l) => [l.title, l.detail]).sort()).toEqual([
    ['Dune', 'with Aunt Joan for 44 days'],
    ['Moana is with Sam', 'since Jan 20'],
  ]);
  // A recent one is left out.
  const up = await shelf.create({ type: 'film', title: 'Up' }, { format: 'DVD' });
  await shelf.checkOut(up.copies[0]!.id, { member_id: sam, on: '2046-03-01' });
  expect((await reminders(db, owner, clock, {}).digest()).lines).toHaveLength(2);
});

it('search finds a movie by who has it', async () => {
  const sam = await kid('Sam');
  const moana = await shelf.create({ type: 'film', title: 'Moana' }, { format: 'DVD' });
  await shelf.checkOut(moana.copies[0]!.id, { member_id: sam });
  const found = await search(db, owner, 'Sam');
  expect(JSON.stringify(found)).toContain('with Sam');
});
