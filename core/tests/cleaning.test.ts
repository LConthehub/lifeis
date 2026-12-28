/** Cleaning: the room-by-room set, chores that take turns, and Home showing only today's cleaning. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { home } from '../src/home.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { routines } from '../src/routines.ts';
import { turnAfter } from '../src/turnKeys.ts';
import { cleaningJobs, isCleaning, upkeep, type Upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let jobs: Upkeep;
let time = new Date(2046, 2, 5, 10, 0, 0);
const clock = () => time;

async function person(name: string, kind = 'adult'): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES (?, 'x', ?, 'now')", [name, kind])).lastId;
}

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = await person('owner');
  time = new Date(2046, 2, 5, 10, 0, 0);
  jobs = upkeep(db, owner, clock);
});

describe('the cleaning set', () => {
  it('makes jobs for each room, named and tagged for it, with more than one bathroom numbered', () => {
    const list = cleaningJobs('2046-03-05', { bathroom: 2, bedroom: 0, entry: 0 });
    expect(list.some((j) => j.name === 'Bathroom 1: clean the toilet' && j.tag === 'Bathroom 1')).toBe(true);
    expect(list.some((j) => j.name === 'Bathroom 2: clean the toilet')).toBe(true);
    expect(list.some((j) => j.room === 'bedroom' || j.room === 'entry')).toBe(false);
    expect(list.find((j) => j.base === 'Take out the trash and recycling')!.name).toBe('Take out the trash and recycling');
    expect(new Set(list.map((j) => j.name)).size).toBe(list.length);
    for (const j of list) expect([j.kind, j.activity, j.first_due! > '2046-03-05']).toEqual(['chore', 'Cleaning', true]);
  });

  it('spreads the weekly jobs over the week, so they are not all due one day', () => {
    const weekly = cleaningJobs('2046-03-05').filter((j) => j.every_unit === 'week' && j.every_n === 1);
    expect(new Set(weekly.map((j) => j.first_due)).size).toBe(7);
  });

  it('adds the rooms picked, only the jobs ticked, with points and the room as a tag', async () => {
    const result = await jobs.addSet('cleaning', ['Mop the floor', 'Clean the toilet'], { kitchen: 1, bathroom: 2, bedroom: 0, living: 0, entry: 0, house: 0 });
    expect(result.added_names.sort()).toEqual(['Bathroom 1: clean the toilet', 'Bathroom 1: mop the floor', 'Bathroom 2: clean the toilet', 'Bathroom 2: mop the floor', 'Kitchen: mop the floor']);
    const kitchen = (await jobs.list()).find((j) => j.name === 'Kitchen: mop the floor')!;
    expect([kitchen.points, isCleaning(kitchen)]).toEqual([2, true]);
    expect((await jobs.get(kitchen.id)).tag_list.map((t) => t.name)).toEqual(['Kitchen']);
    expect((await jobs.addSet('cleaning', ['Mop the floor'], { kitchen: 1, bathroom: 0, bedroom: 0, living: 0, entry: 0, house: 0 })).already).toBe(1);
  });

  it('needs at least one room', async () => {
    await expect(jobs.addSet('cleaning', null, { kitchen: 0, bathroom: 0, bedroom: 0, living: 0, entry: 0, house: 0 })).rejects.toThrow('Pick at least one room');
  });

  it('has a Daily tidy routine to start from', async () => {
    expect((await routines(db, owner, clock).starters()).find((s) => s.slug === 'daily-tidy')).toMatchObject({ name: 'Daily tidy', have: false });
  });
});

describe('chores that take turns', () => {
  it('steps along the list, and starts at the first when nobody has it', () => {
    expect([turnAfter(['m1', 'u2', 'm3'], 'm1'), turnAfter(['m1', 'u2', 'm3'], 'm3'), turnAfter(['m1', 'u2'], null), turnAfter(['m1', 'u2', 'm3'], 'm1', new Set(['m1', 'm3']))]).toEqual(['u2', 'm1', 'm1', 'm3']);
  });

  it('go to the next person only when done, and back again when that is taken back', async () => {
    const sam = (await jobs.addMember('Sam')).find((m) => m.name === 'Sam')!.id;
    const ava = (await jobs.addMember('Ava')).find((m) => m.name === 'Ava')!.id;
    const partner = await person('partner');
    const job = await jobs.create({ name: 'Bathroom: clean the toilet', kind: 'chore', every_n: 1, every_unit: 'week', turns: [`m${sam}`, `m${ava}`, `u${partner}`] });
    expect([job.member?.name, job.turns?.map((t) => t.name)]).toEqual(['Sam', ['Sam', 'Ava', 'partner']]);
    // A week goes by and nobody does it: it is still Sam's.
    time = new Date(2046, 2, 20, 10, 0, 0);
    expect((await jobs.get(job.id)).member?.name).toBe('Sam');
    const first = await jobs.done(job.id, { by_member: sam });
    expect(first.job.member?.name).toBe('Ava');
    time = new Date(2046, 2, 27, 10, 0, 0); // another week: a second tap the same day adds nothing
    const second = await jobs.done(job.id, {});
    expect([second.job.member, second.job.assigned_to?.id]).toEqual([null, partner]);
    const back = await jobs.undo(second.done[0]!.id);
    expect(back.member?.name).toBe('Ava');
  });

  it('only a chore takes turns, and fewer than two people is no turns', async () => {
    const sam = (await jobs.addMember('Sam')).find((m) => m.name === 'Sam')!.id;
    const ava = (await jobs.addMember('Ava')).find((m) => m.name === 'Ava')!.id;
    await expect(jobs.create({ name: 'Gutters', every_n: 1, every_unit: 'year', turns: [`m${sam}`, `m${ava}`] })).rejects.toThrow('Only a chore can take turns');
    const one = await jobs.create({ name: 'Dust', kind: 'chore', every_n: 1, every_unit: 'week', turns: [`m${sam}`] });
    expect(one.turns).toBeNull();
    await expect(jobs.create({ name: 'Mop', kind: 'chore', turns: ['m999', `m${sam}`] })).rejects.toThrow("isn't in your household");
  });
});

describe('cleaning on Home', () => {
  it('shows only what is due today, and only when it is yours or anyone\'s', async () => {
    const sam = (await jobs.addMember('Sam')).find((m) => m.name === 'Sam')!.id;
    await jobs.create({ name: 'Kitchen: mop the floor', activity: 'Cleaning', kind: 'chore', every_n: 1, every_unit: 'week', first_due: '2046-03-05' });
    await jobs.create({ name: 'Kitchen: clean the oven', activity: 'Cleaning', kind: 'chore', every_n: 1, every_unit: 'week', first_due: '2046-03-06' });
    await jobs.create({ name: 'Bathroom: clean the toilet', activity: 'Cleaning', kind: 'chore', every_n: 1, every_unit: 'week', first_due: '2046-03-05', assigned_member: sam });
    await jobs.create({ name: 'Change the furnace filter', every_n: 3, every_unit: 'month', first_due: '2046-03-06' });
    const summary = await home(db, owner, clock).summary();
    const names = [...summary.days.flatMap((d) => d.entries.map((e) => e.title)), ...summary.upkeep.map((u) => u.name)].join(' | ');
    expect(names).toContain('Kitchen: mop the floor');
    expect(names).not.toContain('clean the oven');
    expect(names).not.toContain('clean the toilet');
    expect(names).toContain('furnace filter');
  });
});

describe('after the second review (Dec 25)', () => {
  const two = async () => {
    const all = async (name: string) => (await jobs.addMember(name)).find((m) => m.name === name)!.id;
    return { sam: await all('Sam'), ava: await all('Ava') };
  };

  it('a chore still gets done, and taken back, when someone in its turns is no longer in the household', async () => {
    const { sam, ava } = await two();
    const job = await jobs.create({ name: 'Dust', kind: 'chore', every_n: 1, every_unit: 'week', turns: [`m${sam}`, `m${ava}`] });
    await db.run('DELETE FROM household_members WHERE id = ?', [ava]);
    const done = await jobs.done(job.id, {});
    expect([done.added, done.job.member?.name]).toEqual([true, 'Sam']);
    expect((await jobs.undo(done.done[0]!.id)).member?.name).toBe('Sam');
  });

  it('a second tap the same day adds nothing for the next person, but naming them still counts', async () => {
    const { sam, ava } = await two();
    const job = await jobs.create({ name: 'Dust', kind: 'chore', every_n: 1, every_unit: 'day', points: 2, turns: [`m${sam}`, `m${ava}`] });
    expect((await jobs.done(job.id, {})).job.member?.name).toBe('Ava');
    const again = await jobs.done(job.id, {});
    expect([again.added, again.job.member?.name, again.done.length]).toEqual([false, 'Ava', 1]);
    expect((await jobs.done(job.id, { by_member: ava })).added).toBe(true);
  });

  it('a second bathroom adds only the new one, and going back to one adds nothing', async () => {
    const only = ['Clean the toilet'];
    const rooms = (bathroom: number) => ({ kitchen: 0, bathroom, bedroom: 0, living: 0, entry: 0, house: 0 });
    await jobs.addSet('cleaning', only, rooms(1));
    expect((await jobs.addSet('cleaning', only, rooms(2))).added_names).toEqual(['Bathroom 2: clean the toilet']);
    expect((await jobs.addSet('cleaning', only, rooms(1))).added).toBe(0);
    await db.run('DELETE FROM upkeep_jobs');
    await jobs.addSet('cleaning', only, rooms(2));
    expect((await jobs.addSet('cleaning', only, rooms(1))).added).toBe(0);
  });
});
