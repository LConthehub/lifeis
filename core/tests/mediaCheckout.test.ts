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
  // Out since before there were due days: no date, so the one-month note is kept.
  await db.run('UPDATE media_copies SET due_on = NULL');
  const digest = await reminders(db, owner, clock, {}).digest();
  expect(digest.lines.map((l) => [l.title, l.detail]).sort()).toEqual([
    ['Dune', 'with Aunt Joan for 44 days'],
    ['Moana is with Sam', 'since Jan 20'],
  ]);
  // A recent one is left out.
  const up = await shelf.create({ type: 'film', title: 'Up' }, { format: 'DVD' });
  await shelf.checkOut(up.copies[0]!.id, { member_id: sam, on: '2046-03-01' });
  await db.run('UPDATE media_copies SET due_on = NULL WHERE id = ?', [up.copies[0]!.id]);
  expect((await reminders(db, owner, clock, {}).digest()).lines).toHaveLength(2);
});

it('search finds a movie by who has it', async () => {
  const sam = await kid('Sam');
  const moana = await shelf.create({ type: 'film', title: 'Moana' }, { format: 'DVD' });
  await shelf.checkOut(moana.copies[0]!.id, { member_id: sam });
  const found = await search(db, owner, 'Sam');
  expect(JSON.stringify(found)).toContain('with Sam');
});

// ---------- due days ----------

const make = async (title: string, barcode?: string, format = 'DVD') => (await shelf.create({ type: 'film', title }, { format, barcode })).copies[0]!;
const at = (month: number, day: number) => { time = new Date(2046, month - 1, day, 10, 0, 0); };
const turns = async () => (await shelf.history()).turns.map((t) => [t.title, t.person, t.from_day, t.to_day]);

it('a check out is due in 14 days, or the household\'s number, and one date can be changed', async () => {
  const sam = await kid('Sam');
  const moana = await make('Moana');
  const up = await make('Up');
  expect((await shelf.loanDays()).days).toBe(14);
  expect((await shelf.checkOut(moana.id, { member_id: sam })).copies[0]!.due_on).toBe('2046-03-19');
  await shelf.setLoanDays(7);
  expect((await shelf.checkOut(up.id, { member_id: sam })).copies[0]!.due_on).toBe('2046-03-12');
  // Dates already given stay.
  expect((await shelf.checkedOut())[0]!.items.map((i) => [i.title, i.due_on])).toEqual([['Moana', '2046-03-19'], ['Up', '2046-03-12']]);
  expect((await shelf.setDue(up.id, '2046-04-01')).copies[0]!.due_on).toBe('2046-04-01');
  expect((await shelf.setDue(up.id, null)).copies[0]!.due_on).toBeNull();
  await expect(shelf.setDue(up.id, 'soon')).rejects.toEqual(problem(400));
  await shelf.checkIn(up.id);
  await expect(shelf.setDue(up.id, '2046-04-01')).rejects.toEqual(problem(409));
  for (const bad of [0, 366, 1.5, Number.NaN]) await expect(shelf.setLoanDays(bad)).rejects.toEqual(problem(400));
});

it('an item with a due date is said only once that day has passed', async () => {
  const sam = await kid('Sam');
  const moana = await make('Moana');
  await shelf.checkOut(moana.id, { member_id: sam });
  const said = async () => (await reminders(db, owner, clock, {}).digest()).lines.map((l) => [l.title, l.detail]);
  at(3, 19);
  expect(await said()).toEqual([]);
  at(3, 20);
  expect(await said()).toEqual([['Moana is with Sam', 'was due Mar 19']]);
  // A later date quiets it, even a month after it went.
  await shelf.setDue(moana.id, '2046-06-01');
  at(5, 1);
  expect(await said()).toEqual([]);
});

// ---------- who had it ----------

it('keeps a turn for each time out, from and to, and keeps them when the copy is removed', async () => {
  const sam = await kid('Sam');
  const moana = await make('Moana');
  await shelf.checkOut(moana.id, { member_id: sam });
  expect(await turns()).toEqual([]);   // still out: not "before" yet
  at(3, 9);
  await shelf.checkIn(moana.id);
  await shelf.checkIn(moana.id);       // not out: nothing is written
  await shelf.checkOut(moana.id, { to: 'Aunt Joan' });
  at(3, 12);
  await shelf.checkIn(moana.id);
  expect(await turns()).toEqual([['Moana', 'Aunt Joan', '2046-03-09', '2046-03-12'], ['Moana', 'Sam', '2046-03-05', '2046-03-09']]);
  expect((await shelf.history(moana.media_id)).turns).toHaveLength(2);
  await upkeep(db, owner, clock).renameMember(sam, 'Samuel');
  expect((await turns())[1]![1]).toBe('Samuel');

  // Removed while out: the title still says who had it.
  await shelf.checkOut(moana.id, { to: 'Hank' });
  await shelf.removeCopy(moana.id);
  expect((await turns())[0]).toEqual(['Moana', 'Hank', '2046-03-12', null]);
  await shelf.remove(moana.media_id);
  expect(await db.all('SELECT id FROM media_turns')).toEqual([]);
  await expect(shelf.history(moana.media_id)).rejects.toEqual(problem(404));
});

it('a copy already out gets its row when it comes back', async () => {
  const moana = await make('Moana');
  await db.run("UPDATE media_copies SET lent_to = 'Hank', lent_on = '2046-01-02' WHERE id = ?", [moana.id]);
  expect(await db.all('SELECT id FROM media_turns')).toEqual([]);
  await shelf.checkIn(moana.id);
  expect(await turns()).toEqual([['Moana', 'Hank', '2046-01-02', '2046-03-05']]);
});

it('the copy form writes turns too: lent, handed on, corrected and put back', async () => {
  const moana = await shelf.create({ type: 'film', title: 'Moana' }, { format: 'DVD', lent_to: 'Hank', lent_on: '2046-03-01' });
  const id = moana.copies[0]!.id;
  expect(moana.copies[0]!.due_on).toBe('2046-03-15');
  // The same person, an earlier day: the same turn, and the due date stays.
  expect((await shelf.updateCopy(id, { format: 'DVD', lent_to: 'Hank', lent_on: '2046-02-27' })).copies[0]!.due_on).toBe('2046-03-15');
  expect((await shelf.updateCopy(id, { format: 'DVD', lent_to: 'Aunt Joan', lent_on: '2046-03-04' })).copies[0]!.due_on).toBe('2046-03-18');
  expect(await turns()).toEqual([['Moana', 'Hank', '2046-02-27', '2046-03-05']]);
  expect((await shelf.updateCopy(id, { format: 'DVD' })).copies[0]).toMatchObject({ lent_to: null, due_on: null });
  expect(await turns()).toEqual([['Moana', 'Aunt Joan', '2046-03-04', '2046-03-05'], ['Moana', 'Hank', '2046-02-27', '2046-03-05']]);
});

// ---------- scanning a stack ----------

it('a scan checks out what is on the shelf and brings back what is out, to anyone', async () => {
  const sam = await kid('Sam');
  const moana = await make('Moana', '786936840115');
  await expect(shelf.scan('786936840115')).rejects.toEqual(problem(400));
  expect(await shelf.scan('999', { member_id: sam })).toEqual({ result: 'unknown', code: '999' });
  expect(await shelf.scan('0786936840115', { member_id: sam })).toMatchObject({ result: 'out', title: 'Moana', person: 'Sam', due_on: '2046-03-19', copy_id: moana.id });
  expect(await shelf.scan('786936840115', { to: 'Aunt Joan' })).toMatchObject({ result: 'back', person: 'Sam' });
  expect(await turns()).toEqual([['Moana', 'Sam', '2046-03-05', '2046-03-05']]);
});

it('copies that share a barcode and are not alike are picked by hand', async () => {
  const sam = await kid('Sam');
  const first = await make('Moana', '111');
  const second = (await shelf.addCopy(first.media_id, { format: 'Blu-ray', barcode: '111' })).copies[1]!;
  // Both on the shelf: either will do.
  expect(await shelf.scan('111', { member_id: sam })).toMatchObject({ result: 'out', copy_id: first.id });
  expect(await shelf.scan('111', { member_id: sam })).toMatchObject({ result: 'choose', matches: [{ copy_id: first.id, lent_to: 'Sam' }, { copy_id: second.id, lent_to: null }] });
  expect(await shelf.scan('111', { member_id: sam, copy_id: second.id })).toMatchObject({ result: 'out', copy_id: second.id });
  await expect(shelf.scan('111', { copy_id: 9999 })).rejects.toEqual(problem(404));
});

it('undo takes a check out away, and hands a return back with the same days', async () => {
  const sam = await kid('Sam');
  const moana = await make('Moana', '111');
  const out = await shelf.scan('111', { member_id: sam });
  if (out.result !== 'out') throw new Error('not out');
  await expect(shelf.undoTurn(out.turn_id, 'back')).rejects.toEqual(problem(409));
  await shelf.undoTurn(out.turn_id, 'out');
  expect((await shelf.get(moana.media_id)).copies[0]).toMatchObject({ lent_to: null, due_on: null });
  expect(await db.all('SELECT id FROM media_turns')).toEqual([]);

  await shelf.checkOut(moana.id, { member_id: sam, on: '2046-02-01' });
  await shelf.setDue(moana.id, '2046-02-20');
  const back = await shelf.scan('111', { to: 'Hank' });
  if (back.result !== 'back') throw new Error('not back');
  await shelf.undoTurn(back.turn_id, 'back');
  expect((await shelf.get(moana.media_id)).copies[0]).toMatchObject({ lent_to: 'Sam', lent_member: sam, lent_on: '2046-02-01', due_on: '2046-02-20' });
  expect(await turns()).toEqual([]);

  // Something else happened since: refused, and nothing changes.
  await shelf.checkIn(moana.id);
  await shelf.checkOut(moana.id, { to: 'Hank' });
  await expect(shelf.undoTurn(back.turn_id, 'back')).rejects.toEqual(problem(409));
  await expect(shelf.undoTurn(9999, 'out')).rejects.toEqual(problem(409));
});

it('a kid takes and returns only their own, sees only their own turns, and can change no dates', async () => {
  const sam = await kid('Sam');
  const mia = await kid('Mia');
  const moana = await make('Moana', '111');
  const up = await make('Up', '222');
  const secret = (await shelf.create({ type: 'film', title: 'Dark Harbor', grown_ups: true }, { format: 'DVD', barcode: '333' })).copies[0]!;
  await shelf.checkOut(secret.id, { to: 'Aunt Joan' });
  await shelf.checkIn(secret.id);
  await shelf.checkOut(up.id, { member_id: mia });
  await shelf.checkIn(up.id);
  await shelf.checkOut(up.id, { member_id: mia });
  const sams = media(db, owner, clock, { kid: { member: sam } });

  // Whatever name is sent, it goes to them.
  const out = await sams.scan('111', { member_id: mia, to: 'Aunt Joan' });
  expect(out).toMatchObject({ result: 'out', person: 'Sam' });
  await expect(sams.scan('222')).rejects.toEqual(expect.objectContaining({ status: 409, message: 'Up is with Mia.' }));
  expect(await sams.scan('333')).toEqual({ result: 'unknown', code: '333' });
  expect(await sams.scan('111')).toMatchObject({ result: 'back' });
  expect((await sams.history()).turns.map((t) => [t.title, t.person])).toEqual([['Moana', 'Sam']]);
  expect((await sams.history()).only_yours).toBe(true);
  expect((await sams.history(up.media_id)).turns).toEqual([]);
  await expect(sams.history(secret.media_id)).rejects.toEqual(problem(404));
  expect((await shelf.history()).turns.map((t) => t.person)).toEqual(['Sam', 'Mia', 'Aunt Joan']);

  // Another child's turn is not theirs to take back.
  const theirs = await shelf.scan('222');
  if (theirs.result !== 'back') throw new Error('not back');
  await expect(sams.undoTurn(theirs.turn_id, 'back')).rejects.toEqual(problem(403));
  await expect(sams.setDue(up.id, '2046-04-01')).rejects.toEqual(problem(403));
  await expect(sams.setLoanDays(30)).rejects.toEqual(problem(403));
  // A sign-in tied to no child has no turns.
  expect((await media(db, owner, clock, { kid: { member: null } }).history()).turns).toEqual([]);
});
