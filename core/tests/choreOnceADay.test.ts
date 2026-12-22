/** Kids' chores: a quick Done credits the child it was given to, and a chore counts once a day. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let time = new Date(2046, 2, 5, 10, 0, 0);
const clock = () => time;

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('owner', 'x', 'now')")).lastId;
  time = new Date(2046, 2, 5, 10, 0, 0);
});

const points = async (name: string) => (await upkeep(db, owner, clock).allowance({ period: 'this_week' })).people.find((p) => p.name === name)!.points;

it('a quick Done on a chore given to Maya credits Maya, and Undo takes it back', async () => {
  const jobs = upkeep(db, owner, clock);
  const maya = (await jobs.addMember('Maya')).find((m) => m.name === 'Maya')!.id;
  const room = await jobs.create({ name: 'Clean your room', kind: 'chore', points: 5, every_n: 1, every_unit: 'week', assigned_member: maya });
  const result = await jobs.done(room.id, {});
  expect(result.done.map((d) => d.by)).toEqual(['Maya']);
  expect(await points('Maya')).toBe(5);
  expect((await jobs.scores()).people).toEqual([{ name: 'Maya', this_week: 5, last_week: 0, done: 1 }]);
  await jobs.undo(result.done[0]!.id);
  expect(await points('Maya')).toBe(0);
});

it('three Dones in one day give the points once, whoever taps; another day counts again', async () => {
  const jobs = upkeep(db, owner, clock);
  const maya = (await jobs.addMember('Maya')).find((m) => m.name === 'Maya')!.id;
  const kid = (await db.run("INSERT INTO users (username, password_hash, created_at, kind, member_id) VALUES ('maya', 'x', 'now', 'kid', ?)", [maya])).lastId;
  const dishes = await jobs.create({ name: 'Empty the dishwasher', kind: 'chore', points: 2, every_n: 1, every_unit: 'day', assigned_member: maya });
  const hers = upkeep(db, kid, clock);
  expect((await hers.done(dishes.id, {})).added).toBe(true);
  expect((await hers.done(dishes.id, {})).added).toBe(false);
  await hers.done(dishes.id, {});
  await jobs.done(dishes.id, {}); // a parent's quick Done credits Maya too: still once
  expect((await jobs.get(dishes.id)).done).toHaveLength(1);
  expect(await points('Maya')).toBe(2);
  time = new Date(2046, 2, 6, 10, 0, 0);
  await hers.done(dishes.id, {});
  await hers.done(dishes.id, {});
  expect((await jobs.get(dishes.id)).done).toHaveLength(2);
  expect(await points('Maya')).toBe(4);
  // After an Undo, the day can be done again.
  const last = (await jobs.get(dishes.id)).done[0]!.id;
  await jobs.undo(last);
  await jobs.done(dishes.id, {});
  expect(await points('Maya')).toBe(4);
});

it('"Me" on the Done form is the grown-up, not the child the chore was given to', async () => {
  const jobs = upkeep(db, owner, clock);
  const maya = (await jobs.addMember('Maya')).find((m) => m.name === 'Maya')!.id;
  const room = await jobs.create({ name: 'Clean your room', kind: 'chore', points: 5, every_n: 1, every_unit: 'week', assigned_member: maya });
  const result = await jobs.done(room.id, { by_me: true });
  expect(result.done.map((d) => d.by)).not.toContain('Maya');
  expect((await jobs.allowance({ period: 'this_week' })).people.find((p) => p.name === 'Maya')?.points ?? 0).toBe(0);
});
