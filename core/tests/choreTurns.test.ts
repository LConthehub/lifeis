/**
 * Chores that take turns. The rule: a turn belongs to a person until the chore is done. Days passing never move it, and
 * doing it once passes it on once, to whoever comes after the person whose turn it was.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { calendar } from '../src/calendar.ts';
import { care } from '../src/care.ts';
import { familyScreen } from '../src/familyScreen.ts';
import { firstStep } from '../src/firstStep.ts';
import { garden } from '../src/garden.ts';
import { home } from '../src/home.ts';
import { household } from '../src/household.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { plans } from '../src/plans.ts';
import { projects } from '../src/projects.ts';
import { reminders } from '../src/reminders.ts';
import { signins } from '../src/signins.ts';
import { clockInZone } from '../src/small.ts';
import { makeBackup, restoreBackup } from '../src/backup.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { bringBack, deleting, trashOf } from '../src/trash.ts';
import { turnOffAdult, turnOnAdult } from '../src/turnOff.ts';
import { upkeep, type EveryUnit, type Job, type Upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let partner: number;
let jobs: Upkeep;
let sam: string;
let ava: string;
let cam: string;
let time: Date;
const clock = () => time;
/** Moves the clock to a day in March 2046, at an hour. */
const on = (day: number, hour = 10, minute = 0) => { time = new Date(2046, 2, day, hour, minute, 0); };
const id = (key: string) => Number(key.slice(1));
const who = (job: Pick<Job, 'member' | 'assigned_to'>) => job.member?.name ?? job.assigned_to?.name ?? null;
const turn = async (job: number) => who(await jobs.get(job));
const person = async (name: string, kind = 'adult', member: number | null = null) =>
  (await db.run("INSERT INTO users (username, password_hash, kind, member_id, created_at) VALUES (?, 'x', ?, ?, 'now')", [name, kind, member])).lastId;
const child = async (name: string) => `m${(await jobs.addMember(name)).find((m) => m.name === name)!.id}`;
const chore = (turns: string[], every: [number, EveryUnit] | null = [1, 'day'], more = {}) =>
  jobs.create({ name: 'Dishes', kind: 'chore', points: 1, ...(every ? { every_n: every[0], every_unit: every[1] } : {}), turns, ...more });
/** What changes a chore sends everything again, as the page does. */
const same = (job: Job) => ({ name: job.name, kind: job.kind, points: job.points, every_n: job.every?.n ?? null, every_unit: job.every?.unit ?? null,
  assigned_to: job.assigned_to?.id ?? null, assigned_member: job.member?.id ?? null });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  on(5);
  owner = await person('ana');
  await db.run('UPDATE users SET is_admin = 1, in_charge = 1 WHERE id = ?', [owner]);
  partner = await person('ben');
  jobs = upkeep(db, owner, clock);
  [sam, ava, cam] = [await child('Sam'), await child('Ava'), await child('Cam')];
});

describe('a missed day', () => {
  for (const [name, every, waits] of [
    ['daily', [1, 'day'], [6, 8, 26]], ['weekly', [1, 'week'], [13, 20, 60]], ['monthly', [1, 'month'], [36, 70, 200]],
  ] as [string, [number, EveryUnit], number[]][]) {
    it(`leaves a ${name} chore with the same person, late, and doing it once passes it on once`, async () => {
      const job = await chore([sam, ava, cam], every);
      expect(who((await jobs.done(job.id, {})).job)).toBe('Ava');
      for (const day of waits) {
        on(5 + day);
        const now = await jobs.get(job.id);
        expect([who(now), now.due.state]).toEqual(['Ava', 'overdue']);
      }
      expect(who((await jobs.done(job.id, {})).job)).toBe('Cam');
      expect((await jobs.get(job.id)).due.state).not.toBe('overdue');
    });
  }

  it("is told by the person's own midnight, also over a change to daylight saving time", async () => {
    const there = upkeep(db, owner, clockInZone(clock, 'America/Los_Angeles'));
    time = new Date('2046-03-11T07:30:00Z'); // 11:30 at night on March 10 in Los Angeles; the clocks go forward that night
    const job = await there.create({ name: 'Trash', kind: 'chore', every_n: 1, every_unit: 'day', turns: [sam, ava] });
    const first = await there.done(job.id, {});
    expect([first.done[0]!.day, who(first.job), first.job.due.next_day]).toEqual(['2046-03-10', 'Ava', '2046-03-11']);
    time = new Date('2046-03-11T07:50:00Z'); // still the 10th there, though already the 11th in UTC
    expect((await there.done(job.id, {})).added).toBe(false);
    time = new Date('2046-03-12T06:30:00Z'); // 11:30 at night on the 11th, a day of 23 hours
    const still = await there.get(job.id);
    expect([who(still), still.due.state]).toEqual(['Ava', 'due']);
    time = new Date('2046-03-12T07:30:00Z'); // half past midnight on the 12th
    const late = await there.get(job.id);
    expect([who(late), late.due.state, late.due.days_left]).toEqual(['Ava', 'overdue', -1]);
    const second = await there.done(job.id, {});
    expect([second.done[0]!.day, who(second.job)]).toEqual(['2046-03-12', 'Sam']);
  });
});

describe('who did it, and whose turn it was', () => {
  it('keeps who did it, and goes on from the person whose turn it was', async () => {
    const job = await chore([sam, ava, cam]);
    const done = await jobs.done(job.id, { by_member: id(cam) });
    expect([done.done[0]!.by, who(done.job)]).toEqual(['Cam', 'Ava']);
    on(6);
    const me = await jobs.done(job.id, { by_me: true });
    expect([me.done[0]!.by, who(me.job)]).toEqual(['ana', 'Cam']);
  });

  it('can name another adult, who may not be the one tapping', async () => {
    const job = await chore([`u${partner}`, `u${owner}`]);
    const done = await jobs.done(job.id, { by_user: partner });
    expect([done.done[0]!.by, who(done.job)]).toEqual(['ben', 'ana']);
    await expect(jobs.done(job.id, { by_user: 999 })).rejects.toThrow("isn't in this Life Is");
  });
});

describe('a day logged afterwards', () => {
  it('before the newest time it was done leaves the turn alone', async () => {
    const job = await chore([sam, ava, cam]);
    on(8);
    expect(who((await jobs.done(job.id, {})).job)).toBe('Ava');
    const late = await jobs.done(job.id, { day: '2046-03-06', by_member: id(cam) });
    expect([late.added, late.done.length, who(late.job)]).toEqual([true, 2, 'Ava']);
    // Taking it back changes nothing either: it never moved the turn.
    expect(who(await jobs.undo(late.done.find((d) => d.day === '2046-03-06')!.id))).toBe('Ava');
  });

  it('after the newest time finishes the turn that was waiting', async () => {
    const job = await chore([sam, ava, cam]);
    await jobs.done(job.id, {}); // Sam, on the 5th
    on(9); // Ava did it on the 6th and nobody said so
    const late = await jobs.done(job.id, { day: '2046-03-06', by_member: id(ava) });
    expect([who(late.job), late.job.due.state]).toEqual(['Cam', 'overdue']);
  });

  it('takes the place of a time put on the wrong day, and the turn moves once', async () => {
    const job = await chore([sam, ava, cam]);
    on(8);
    const wrong = await jobs.done(job.id, {});
    await jobs.done(job.id, { day: '2046-03-07', by_member: id(sam) });
    const fixed = await jobs.undo(wrong.done[0]!.id);
    expect([who(fixed), fixed.done.map((d) => d.day)]).toEqual(['Ava', ['2046-03-07']]);
    // And the one left gives the turn back in its turn.
    expect(who(await jobs.undo(fixed.done[0]!.id))).toBe('Sam');
  });

  it('from before the turn was set by hand leaves it alone, and one from that day on counts', async () => {
    const job = await chore([sam, ava, cam]);
    await jobs.done(job.id, {});
    on(8);
    expect(who(await jobs.setTurn(job.id, cam))).toBe('Cam');
    expect(who((await jobs.done(job.id, { day: '2046-03-06', by_member: id(ava) })).job)).toBe('Cam');
    expect(who((await jobs.done(job.id, {})).job)).toBe('Sam');
  });

  it('from before it took turns at all does not start anyone late', async () => {
    const job = await jobs.create({ name: 'Mop', kind: 'chore', every_n: 1, every_unit: 'week' });
    on(12);
    await jobs.update(job.id, { ...same(job), turns: [sam, ava] });
    expect(who((await jobs.done(job.id, { day: '2046-03-10', by_me: true })).job)).toBe('Sam');
  });
});

describe('undo', () => {
  it('gives it back to who had it after the order was changed', async () => {
    const job = await chore([sam, ava, cam]);
    const done = await jobs.done(job.id, {});
    await jobs.update(job.id, { ...same(done.job), turns: [ava, cam, sam] });
    expect(who(await jobs.undo(done.done[0]!.id))).toBe('Sam');
    const again = await jobs.done(job.id, {});
    expect(who(again.job)).toBe('Ava');
    await jobs.update(job.id, { ...same(again.job), turns: [ava, sam, cam] });
    expect(who(await jobs.undo(again.done[0]!.id))).toBe('Sam');
  });

  it('gives it back to who had it after someone was added or taken out', async () => {
    const job = await chore([sam, ava]);
    const done = await jobs.done(job.id, {});
    await jobs.update(job.id, { ...same(done.job), turns: [sam, cam, ava] });
    expect(who(await jobs.undo(done.done[0]!.id))).toBe('Sam');
    const again = await jobs.done(job.id, {});
    await jobs.update(job.id, { ...same(again.job), turns: [ava, sam] });
    expect(who(await jobs.undo(again.done[0]!.id))).toBe('Sam');
  });

  it('stays with whoever came after, when the one who had it is out of the turns', async () => {
    const job = await chore([sam, ava, cam]);
    const done = await jobs.done(job.id, {});
    await jobs.update(job.id, { ...same(done.job), turns: [ava, cam] });
    expect(who(await jobs.undo(done.done[0]!.id))).toBe('Ava');
  });

  it('of an older time leaves today alone; of the newest two, one after the other, goes back two', async () => {
    const job = await chore([sam, ava, cam]);
    const ids: number[] = [];
    for (const day of [5, 6, 7]) { on(day); ids.push((await jobs.done(job.id, {})).done[0]!.id); }
    expect(await turn(job.id)).toBe('Sam');
    expect(who(await jobs.undo(ids[0]!))).toBe('Sam');
    expect(who(await jobs.undo(ids[2]!))).toBe('Cam');
    expect(who(await jobs.undo(ids[1]!))).toBe('Ava');
  });

  it('of the time that moved the turn works when something older was logged after it', async () => {
    const job = await chore([sam, ava, cam]);
    on(8);
    const done = await jobs.done(job.id, {});
    const older = await jobs.done(job.id, { day: '2046-03-02', by_me: true }); // from before it took turns
    expect(older.done).toHaveLength(2);
    expect(who(await jobs.undo(done.done[0]!.id))).toBe('Sam');
  });

  it('a turn set by hand afterwards stays', async () => {
    const job = await chore([sam, ava, cam]);
    const done = await jobs.done(job.id, {});
    on(6);
    await jobs.setTurn(job.id, cam);
    expect(who(await jobs.undo(done.done[0]!.id))).toBe('Cam');
  });

  it('works for someone who did it on another turn and can no longer see the chore', async () => {
    const job = await chore([`u${partner}`, sam]);
    const his = upkeep(db, partner, clock);
    const done = await his.done(job.id, {});
    expect(who(done.job)).toBe('Sam');
    expect(who(await his.undo(done.done[0]!.id))).toBe('ben');
    // The owner did it on Ben's turn, and Ben did it once more the next day on Sam's: his own time is his to take back.
    await jobs.setTurn(job.id, sam);
    on(6);
    await jobs.update(job.id, { ...same(await jobs.get(job.id)), turns: [sam, `u${partner}`, `u${owner}`] });
    const mine = await jobs.done(job.id, { by_user: partner });
    expect(who(await his.undo(mine.done[0]!.id))).toBe('Sam');
  });
});

describe('someone who leaves', () => {
  it('passes the turn to whoever came after them, not back to the first', async () => {
    const job = await chore([sam, ava, cam]);
    await jobs.done(job.id, {});
    await jobs.removeMember(id(ava));
    const now = await jobs.get(job.id);
    expect([who(now), now.turns?.map((t) => t.name)]).toEqual(['Cam', ['Sam', 'Cam']]);
    on(6);
    expect(who((await jobs.done(job.id, {})).job)).toBe('Sam');
  });

  it('also when only the link was cleared, by the database itself', async () => {
    const job = await chore([sam, ava, cam, `u${partner}`]);
    await jobs.done(job.id, {});
    await db.run('DELETE FROM household_members WHERE id = ?', [id(ava)]);
    on(6); // the turn is Cam's now, so once it is done it is Ben's
    expect(who((await jobs.done(job.id, { by_me: true })).job)).toBe('ben');
  });

  it('when it is not their turn, changes nothing else', async () => {
    const job = await chore([sam, ava, cam]);
    await jobs.removeMember(id(cam));
    expect(await turn(job.id)).toBe('Sam');
    await jobs.done(job.id, {});
    on(6);
    expect(who((await jobs.done(job.id, {})).job)).toBe('Sam');
  });

  it('an adult who is turned off passes it on, is stepped over, and is back in the order when turned back on', async () => {
    const job = await chore([`u${partner}`, sam, ava]);
    await turnOffAdult(db, owner, partner, clock);
    const now = await jobs.get(job.id);
    expect([who(now), now.turns?.map((t) => t.name)]).toEqual(['Sam', ['Sam', 'Ava']]);
    await jobs.done(job.id, {});
    on(6);
    expect(who((await jobs.done(job.id, {})).job)).toBe('Sam');
    await turnOnAdult(db, owner, partner);
    expect((await jobs.get(job.id)).turns?.map((t) => t.name)).toEqual(['ben', 'Sam', 'Ava']);
  });

  it('a helper passes it on when their sign-in is ended, and is stepped over when its last day has gone by', async () => {
    const helper = await person('hal', 'helper');
    const people = signins(db, owner, clock);
    const ended = await chore([`u${helper}`, ava, sam]);
    await people.setEnd(helper, '2046-03-01');
    const passed = await jobs.get(ended.id);
    expect([who(passed), passed.turns!.map((t) => t.name)]).toEqual(['Ava', ['Ava', 'Sam']]);

    await people.setEnd(helper, '2046-03-08');
    const job = await chore([ava, `u${helper}`, sam]);
    await jobs.done(job.id, {});
    expect(await turn(job.id)).toBe('hal');
    on(10);
    expect(await turn(job.id)).toBe('Sam');
    expect(who((await jobs.done(job.id, { by_me: true })).job)).toBe('Ava');
  });

  it('someone taken out of Caring for passes it on', async () => {
    const people = care(db, owner, clock);
    const nana = (await people.create({ name: 'Nana' }));
    const member = (await db.get<{ id: number }>("SELECT id FROM household_members WHERE name = 'Nana'"))!.id;
    const job = await chore([sam, `m${member}`, ava]);
    await jobs.done(job.id, {});
    expect(await turn(job.id)).toBe('Nana');
    await people.remove(nana.id);
    expect(await turn(job.id)).toBe('Ava');
  });

  it('with one person left it is theirs, done and taken back, with no turns said', async () => {
    const job = await chore([sam, ava]);
    await jobs.done(job.id, {});
    await jobs.removeMember(id(ava));
    const left = await jobs.get(job.id);
    expect([who(left), left.turns]).toEqual(['Sam', null]);
    on(6);
    const done = await jobs.done(job.id, {});
    expect([done.added, who(done.job)]).toEqual([true, 'Sam']);
    expect(who(await jobs.undo(done.done[0]!.id))).toBe('Sam');
  });
});

describe('two taps', () => {
  it('at once move it one turn', async () => {
    const job = await chore([sam, ava, cam]);
    const both = await Promise.all([jobs.done(job.id, {}), jobs.done(job.id, {})]);
    expect(both.map((r) => r.added).sort()).toEqual([false, true]);
    expect(await turn(job.id)).toBe('Ava');
  });

  it('from two devices, each naming someone, move it one turn', async () => {
    const job = await chore([sam, `u${partner}`, cam]);
    await jobs.done(job.id, { by_member: id(sam) });
    const second = await jobs.done(job.id, { by_me: true }); // a page that still said Sam
    expect([second.added, second.done.length, who(second.job)]).toEqual([true, 2, 'ben']);
    await upkeep(db, partner, clock).done(job.id, { by_me: true });
    expect(await turn(job.id)).toBe('ben');
    on(6);
    expect(who((await jobs.done(job.id, {})).job)).toBe('Cam');
  });

  it('by a kid, whose chore has gone on, say it was already done', async () => {
    const kid = await person('sam', 'kid', id(sam));
    const job = await chore([sam, ava]);
    const hers = upkeep(db, kid, clock);
    const [one, two] = [await hers.done(job.id, {}), await hers.done(job.id, {})];
    expect([one.added, two.added, two.done.length, who(two.job)]).toEqual([true, false, 1, 'Ava']);
    expect((await jobs.done(job.id, {})).added).toBe(false); // and a parent's tap after hers
    expect(await turn(job.id)).toBe('Ava');
    on(6);
    await expect(hers.done(job.id, {})).rejects.toThrow("isn't here anymore"); // not hers today
  });

  it('by a helper and by an adult move it one turn', async () => {
    const helper = await person('hal', 'helper');
    await db.run("INSERT INTO helper_shares (helper_id, part, shared_by, created_at, scoped) VALUES (?, 'things/upkeep', ?, 'now', 0)", [helper, owner]);
    const job = await chore([sam, ava, cam]);
    const done = await upkeep(db, helper, clock).done(job.id, {});
    expect([done.done[0]!.by, who(done.job)]).toEqual(['hal', 'Ava']);
    await jobs.done(job.id, {});
    await upkeep(db, helper, clock).done(job.id, {});
    expect(await turn(job.id)).toBe('Ava');
  });
});

describe('every other way it is marked done', () => {
  it('a plan, a project, the first step and a plant move it one turn a day between them', async () => {
    const job = await chore([sam, ava, cam]);
    const p = await projects(db, owner, clock).createProject({ name: 'Deep clean', status: 'active' });
    await projects(db, owner, clock).setJob(p.id, job.id);
    await projects(db, owner, clock).finishJob(p.id, {});
    expect(await turn(job.id)).toBe('Ava');
    expect((await firstStep(db, owner, clock).find('chore', job.id)).done).toEqual({ how: 'chore', id: job.id });
    const plan = await plans(db, owner, clock).create({ name: 'Weekend', start_day: '2046-03-05' });
    const line = (await plans(db, owner, clock).addItem(plan.id, { kind: 'task', job_id: job.id })).items_list.find((i) => i.job_id === job.id)!;
    await plans(db, owner, clock).updateItem(line.id, { done: true });
    expect(await turn(job.id)).toBe('Ava');
    on(6);
    await plans(db, owner, clock).updateItem(line.id, { done: false });
    await plans(db, owner, clock).updateItem(line.id, { done: true });
    expect(await turn(job.id)).toBe('Cam');
  });

  it('watering passes on, and changing the plant keeps whose turn it is', async () => {
    const yard = garden(db, owner, clock);
    const plant = await yard.addPlant({ name: 'Basil', water_every: 2 });
    const water = (await jobs.list()).find((j) => j.name === 'Water Basil')!;
    await jobs.update(water.id, { ...same(water), turns: [sam, `u${partner}`, ava] });
    await yard.water(plant.id, {});
    expect(await turn(water.id)).toBe('ben');
    await yard.updatePlant(plant.id, { name: 'Basil', water_every: 3 });
    const now = await jobs.get(water.id);
    expect([who(now), now.every, now.turns?.length]).toEqual(['ben', { n: 3, unit: 'day' }, 3]);
  });
});

describe('changing the chore', () => {
  it('keeps the current person when the order, the people or how often changes, also from a page that is behind', async () => {
    const job = await chore([sam, ava, cam]);
    const before = await jobs.get(job.id); // a page opened on Sam's turn
    await jobs.done(job.id, {});
    for (const change of [{ turns: [cam, ava, sam] }, { turns: [sam, ava, cam, `u${partner}`] }, { every_n: 1, every_unit: 'week' }, { turns: [ava, sam] }]) {
      expect(who(await jobs.update(job.id, { ...same(before), ...change }))).toBe('Ava');
    }
  });

  it('taking out the person whose turn it is passes it to whoever came after them', async () => {
    const job = await chore([sam, ava, cam, `u${partner}`]);
    await jobs.done(job.id, {});
    expect(who(await jobs.update(job.id, { ...same(await jobs.get(job.id)), turns: [sam, `u${partner}`, cam] }))).toBe('Cam');
  });

  it('that no longer takes turns, or is no longer a chore, keeps no turns', async () => {
    const job = await chore([sam, ava]);
    const plain = await jobs.update(job.id, { ...same(job), turns: null, assigned_member: id(ava) });
    expect([who(plain), plain.turns]).toEqual(['Ava', null]);
    const back = await jobs.update(job.id, { ...same(plain), turns: [sam, ava] });
    expect(who(back)).toBe('Ava'); // whoever has it keeps it
    expect((await jobs.update(job.id, { ...same(back), kind: 'job' })).turns).toBeNull();
  });
});

describe('setting whose turn it is', () => {
  it('moves the turn and leaves the order', async () => {
    const job = await chore([sam, ava, cam]);
    const set = await jobs.setTurn(job.id, cam);
    expect([who(set), set.turns?.map((t) => t.name)]).toEqual(['Cam', ['Sam', 'Ava', 'Cam']]);
    expect(who((await jobs.done(job.id, {})).job)).toBe('Sam');
  });

  it('by an adult who is not in the turns: the order and the history stay, and they get the turn back, not an error', async () => {
    const job = await chore([sam, ava, cam], [1, 'day'], { note: 'The good sponge', steps: 'Rinse' });
    await jobs.done(job.id, {});
    const before = await jobs.get(job.id);
    const theirs = upkeep(db, partner, clock);
    const set = await theirs.setTurn(job.id, sam);
    const key = (name: string) => ({ Sam: sam, Ava: ava, Cam: cam })[name]!;
    // Exactly this, and nothing more, for an adult who does not see the chore otherwise.
    expect(set).toEqual({ turn_only: true, id: job.id, name: 'Dishes', owner: 'ana', member: { id: id(sam), name: 'Sam' }, assigned_to: null,
      turns: ['Sam', 'Ava', 'Cam'].map((name) => ({ key: key(name), name, you: false })) });
    expect(await theirs.open(job.id)).toEqual(set);
    expect(await theirs.turnsOnly()).toEqual([set]);
    const after = await jobs.get(job.id);
    expect(who(after)).toBe('Sam');
    expect([after.turns, after.done]).toEqual([before.turns, before.done]);
    expect(who((await jobs.done(job.id, { day: '2046-03-05', by_me: true })).job)).toBe('Sam'); // today's was done already
    on(6);
    expect(who((await jobs.done(job.id, {})).job)).toBe('Ava');
  });

  it('by an adult whose own turn it was: after it is moved they still get an answer', async () => {
    const job = await chore([`u${partner}`, sam]);
    const theirs = upkeep(db, partner, clock);
    expect(await theirs.open(job.id)).toMatchObject({ kind: 'chore', points: 1 }); // whole, while it is theirs
    expect(await theirs.turnsOnly()).toEqual([]);
    const set = await theirs.setTurn(job.id, sam);
    expect([who(set), 'turn_only' in set, 'points' in set]).toEqual(['Sam', true, false]);
    expect(await theirs.setTurn(job.id, `u${partner}`)).toMatchObject({ kind: 'chore', assigned_to: { name: 'ben' } });
  });

  it('shows another adult nothing else: not a chore without turns, a job or a bill, and nothing whole', async () => {
    const theirs = upkeep(db, partner, clock);
    const turned = await chore([sam, ava]);
    const plain = await jobs.create({ name: 'Mop', kind: 'chore', assigned_member: id(sam) });
    const bill = await jobs.create({ name: 'Electric', kind: 'bill', amount_cents: 9000 });
    const job = await jobs.create({ name: 'Furnace filter' });
    expect((await theirs.turnsOnly()).map((j) => j.name)).toEqual(['Dishes']);
    expect(await theirs.list()).toEqual([]);
    await expect(theirs.get(turned.id)).rejects.toThrow("isn't here");
    await expect(theirs.update(turned.id, { name: 'Mine now' })).rejects.toThrow("isn't here");
    await expect(theirs.done(turned.id, {})).rejects.toThrow("isn't here");
    for (const hidden of [plain, bill, job]) {
      await expect(theirs.open(hidden.id)).rejects.toThrow("isn't here");
      await expect(theirs.setTurn(hidden.id, sam)).rejects.toThrow("isn't here");
    }
  });

  it('keeps back a chore whose people or thing are private', async () => {
    const theirs = upkeep(db, partner, clock);
    const people = care(db, owner, clock);
    const nana = await people.create({ name: 'Nana' });
    const member = (await db.get<{ id: number }>("SELECT id FROM household_members WHERE name = 'Nana'"))!.id;
    const meds = await chore([sam, `m${member}`]);
    expect(await theirs.turnsOnly()).toEqual([]);
    await expect(theirs.setTurn(meds.id, sam)).rejects.toThrow("isn't here");
    await people.shareWith(nana.id, [partner]);
    expect((await theirs.turnsOnly()).length).toBe(1);

    const kind = (await db.run("INSERT INTO kinds (owner_id, name, key, guard, created_at) VALUES (?, 'Firearms', 'firearms', 'firearm', 'now')", [owner])).lastId;
    const gun = (await db.run("INSERT INTO items (owner_id, kind_id, name, created_at, updated_at) VALUES (?, ?, 'Rifle', 'now', 'now')", [owner, kind])).lastId;
    const clean = await chore([ava, cam], [1, 'month'], { name: 'Clean the rifle', item_id: gun });
    expect((await theirs.turnsOnly()).length).toBe(1);
    await expect(theirs.open(clean.id)).rejects.toThrow("isn't here");
    await expect(theirs.setTurn(clean.id, cam)).rejects.toThrow("isn't here");
  });

  it('never by a kid, a helper, a family screen or an adult who is turned off', async () => {
    const kid = await person('sammy', 'kid', id(sam));
    const helper = await person('hal', 'helper');
    await db.run("INSERT INTO helper_shares (helper_id, part, shared_by, created_at, scoped) VALUES (?, 'things/upkeep', ?, 'now', 0)", [helper, owner]);
    const screen = await person('kitchen', 'family');
    await turnOffAdult(db, owner, partner, clock);
    const job = await chore([sam, `u${helper}`]);
    for (const one of [kid, helper, screen, partner]) {
      const theirs = upkeep(db, one, clock);
      await expect(theirs.setTurn(job.id, `u${helper}`)).rejects.toMatchObject({ status: 403, message: 'Only an adult can change whose turn it is' });
      expect(await theirs.turnsOnly()).toEqual([]);
    }
    expect(await turn(job.id)).toBe('Sam');
  });

  it('only to someone in the turns, on a chore that takes turns', async () => {
    const job = await chore([`u${partner}`, sam]);
    await expect(jobs.setTurn(job.id, ava)).rejects.toThrow("isn't in this chore's turns");
    await expect(jobs.setTurn((await jobs.create({ name: 'Mop', kind: 'chore' })).id, ava)).rejects.toThrow("doesn't take turns");
  });
});

describe('the trash', () => {
  const remove = (table: string, area: string, row: number, run: () => Promise<unknown>) =>
    deleting(db, { person: owner, area, table, ids: [row], label: 'It', now: clock() }, run);
  const back = async () => bringBack(db, owner, (await trashOf(db, owner, clock()))[0]!.id);

  it('brings a chore back with its order, whose turn it is, and an Undo that still knows', async () => {
    const job = await chore([sam, ava, cam]);
    await jobs.done(job.id, {});
    await remove('upkeep_jobs', 'Chores', job.id, () => jobs.remove(job.id));
    await back();
    const now = await jobs.get(job.id);
    expect([who(now), now.turns?.map((t) => t.name)]).toEqual(['Ava', ['Sam', 'Ava', 'Cam']]);
    expect(who(await jobs.undo(now.done[0]!.id))).toBe('Sam');
  });

  it('brings a person back to their place in the order, with the turn where it is now', async () => {
    const job = await chore([sam, `u${partner}`, cam]);
    await remove('household_members', 'Chores', id(sam), () => jobs.removeMember(id(sam)));
    expect(await turn(job.id)).toBe('ben');
    await back();
    const now = await jobs.get(job.id);
    expect([now.member, now.assigned_to?.name, now.turns?.map((t) => t.name)]).toEqual([null, 'ben', ['Sam', 'ben', 'Cam']]);
  });
});

describe('a copy', () => {
  /** Ava's turn, set by hand after Sam did it out of order; Ben, with a sign-in, comes in between. */
  const made = async () => {
    const job = await chore([sam, `u${partner}`, ava]);
    await jobs.setTurn(job.id, ava);
    on(6);
    await jobs.done(job.id, {});
    on(7);
    await jobs.done(job.id, {});
    return job.id;
  };
  const names = (job: Job) => [who(job), job.turns?.map((t) => t.name)];

  it('a download brought in elsewhere keeps the order, whose turn it is, the day it was given, and what Undo gives back', async () => {
    const job = await made();
    const { files } = await splitDownload((await exportEverything(db, owner, clock)).bytes);
    expect(files['upkeep.csv']).toContain('Sam; ben (sign-in); Ava');
    const there = memoryDb();
    await migrate(there);
    const me = (await there.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
    await there.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ben', 'x', 'now')");
    await bringInDownload(there, me, files, ['upkeep'], clock);
    const copy = upkeep(there, me, clock);
    const now = await copy.get((await copy.list())[0]!.id);
    expect(names(now)).toEqual(names(await jobs.get(job)));
    expect(names(now)).toEqual(['ben', ['Sam', 'ben', 'Ava']]);
    expect(who((await copy.done(now.id, { day: '2046-03-02', by_me: true })).job)).toBe('ben'); // from before the turn was given
    expect(who(await copy.undo(now.done[0]!.id))).toBe('Sam');
  });

  it('brought in where the sign-in whose turn it was is missing, it is whoever came after them', async () => {
    await made();
    const { files } = await splitDownload((await exportEverything(db, owner, clock)).bytes);
    const there = memoryDb();
    await migrate(there);
    const me = (await there.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
    const report = await bringInDownload(there, me, files, ['upkeep'], clock);
    expect(names((await upkeep(there, me, clock).list())[0]!)).toEqual(['Ava', ['Sam', 'Ava']]);
    expect(report.kinds.find((k) => k.key === 'upkeep')!.unlinked).toBe(1);
  });

  it('a backup restored keeps all of it, and passes over someone turned off since', async () => {
    const job = await made();
    const file = await makeBackup(db, 'correct horse battery', clock);
    await turnOffAdult(db, owner, partner, clock);
    await jobs.setTurn(job, ava);
    await restoreBackup(db, file, 'correct horse battery', clock, { hosted: true, adminPasswordHash: 'scrypt$x' });
    const now = await jobs.get(job);
    expect(names(now)).toEqual(['Ava', ['Sam', 'Ava']]);
    expect(who(await jobs.undo(now.done[0]!.id))).toBe('Sam');
  });
});

it('joining two copies of a child keeps the order, the turn and what Undo gives back', async () => {
  const [mine, theirs] = [await chore([sam, ava, cam]), (await db.run("INSERT INTO household_members (owner_id, name, created_at, shared) VALUES (?, 'Sam', 'now', 1)", [partner])).lastId];
  await jobs.update(mine.id, { ...same(mine), turns: [`m${theirs}`, ava, cam] });
  await jobs.setTurn(mine.id, `m${theirs}`);
  const done = await jobs.done(mine.id, {});
  const offer = (await household(db, owner).joinOffers())[0]!;
  await household(db, owner).join('person', offer.keep, offer.drop);
  const now = await jobs.undo(done.done[0]!.id);
  expect([who(now), now.member?.id, now.turns?.map((t) => t.name)]).toEqual(['Sam', id(sam), ['Sam', 'Ava', 'Cam']]);
});

describe('everywhere that names who it is for', () => {
  it('says the current person: Home, the calendar, the family screen and the morning reminder', async () => {
    const job = await chore([sam, ava, `u${partner}`], [1, 'day'], { first_due: '2046-03-05' });
    await jobs.done(job.id, {});
    on(8);
    const places = async () => {
      const day = await calendar(db, owner, clock).between('2046-03-08', 1);
      const screen = await person(`screen${Math.random()}`, 'family');
      await db.run('UPDATE users SET made_by = ? WHERE id = ?', [owner, screen]);
      const line = (await reminders(db, owner, clock).digest()).lines.find((l) => l.link === `/things/upkeep/${job.id}`)!;
      return [day.find((e) => e.title === 'Dishes')!.detail, (await familyScreen(db, screen, clock).week(1)).lines.find((l) => l.title === 'Dishes')!.detail, line.detail];
    };
    expect(await places()).toEqual(['Was due Mar 6 · Ava', 'Was due Mar 6 · Ava', "was due Mar 6 · Ava's turn"]);
    await jobs.setTurn(job.id, `u${partner}`);
    expect(await places()).toEqual(['Was due Mar 6 · ben', 'Was due Mar 6 · ben', "was due Mar 6 · ben's turn"]);
    expect((await reminders(db, partner, clock).digest()).lines.find((l) => l.title === 'Dishes')!.detail).toBe('was due Mar 6 · your turn');
  });

  it('the Upkeep card on Home names a child too', async () => {
    const job = await chore([sam, ava], [1, 'week'], { first_due: '2046-03-06' });
    await home(db, owner, clock).hideCards(['days']);
    expect((await home(db, owner, clock).summary()).upkeep.find((j) => j.id === job.id)?.who).toBe('Sam');
  });

  it('the chore chart gives each day to whoever comes next, from the person whose turn it is', async () => {
    const job = await chore([sam, ava, `u${partner}`]);
    await jobs.done(job.id, {}); // Monday the 5th: Ava is next, on the 6th
    const chart = await jobs.chart('this', 'monday');
    const days = (name: string) => chart.groups.find((g) => g.who === name)?.chores.find((c) => c.id === job.id)?.days ?? [];
    expect([days('Ava'), days('ben'), days('Sam')]).toEqual([['2046-03-06', '2046-03-09'], ['2046-03-07', '2046-03-10'], ['2046-03-08', '2046-03-11']]);
    const next = await jobs.chart('next', 'monday');
    expect(next.groups.find((g) => g.who === 'Ava')!.chores[0]!.days[0]).toBe('2046-03-12');
    // Late: it is still Ava's, today.
    on(9);
    const late = await jobs.chart('this', 'monday');
    expect(late.groups.find((g) => g.who === 'Ava')!.chores[0]!.days).toEqual(['2046-03-09']);
  });
});
