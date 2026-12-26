/** Upkeep: jobs that come round again, by the calendar or by a reading, and what doing one does. */
import { beforeEach, describe, expect, it } from 'vitest';
import { calendar } from '../src/calendar.ts';
import type { Db } from '../src/db.ts';
import { inventory, type Inventory } from '../src/inventory.ts';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { money } from '../src/money.ts';
import { addInterval, dueOf, upkeep, type Upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let things: Inventory;
let jobs: Upkeep;
let kind: number;
let time = new Date(2046, 2, 5, 10, 0, 0);
const clock = () => time;
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

async function person(name: string): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
}

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = await person('owner');
  time = new Date(2046, 2, 5, 10, 0, 0);
  things = inventory(db, owner, clock);
  jobs = upkeep(db, owner, clock);
  kind = (await things.createKind({ name: 'Household', icon: '🏠' }))[0]!.id;
});

describe('when a job is next due', () => {
  it('a month on from the 31st is the end of the next month', () => {
    expect([addInterval('2046-01-31', 1, 'month'), addInterval('2046-11-30', 3, 'month'), addInterval('2048-02-29', 1, 'year'), addInterval('2046-03-05', 2, 'week')])
      .toEqual(['2046-02-28', '2047-02-28', '2049-02-28', '2046-03-19']);
  });
  it('by time: late, due, soon or later, with soon shorter for jobs that come round often', () => {
    const every3m = { every_n: 3, every_unit: 'month' as const, every_reading: null, first_due: null };
    expect(dueOf(every3m, { day: '2045-12-01', reading: null }, null, '2046-03-05')).toMatchObject({ state: 'overdue', next_day: '2046-03-01', days_left: -4 });
    expect(dueOf(every3m, { day: '2045-12-15', reading: null }, null, '2046-03-05')).toMatchObject({ state: 'soon', days_left: 10 });
    expect(dueOf(every3m, { day: '2046-02-01', reading: null }, null, '2046-03-05')).toMatchObject({ state: 'later' });
    const weekly = { every_n: 1, every_unit: 'week' as const, every_reading: null, first_due: null };
    expect(dueOf(weekly, { day: '2046-03-01', reading: null }, null, '2046-03-05').state).toBe('later'); // 3 days off, but a week's "soon" is 2
    expect(dueOf(every3m, null, null, '2046-03-05')).toMatchObject({ state: 'due', next_day: '2046-03-05' }); // never done: due now
  });
  it('by reading, or whichever comes first', () => {
    const oil = { every_n: 6, every_unit: 'month' as const, every_reading: 5000, first_due: null };
    // 4,700 miles on and only two months: due soon by the miles.
    expect(dueOf(oil, { day: '2046-01-05', reading: 40000 }, 44700, '2046-03-05')).toMatchObject({ state: 'soon', next_reading: 45000, reading_left: 300 });
    expect(dueOf(oil, { day: '2046-01-05', reading: 40000 }, 45200, '2046-03-05')).toMatchObject({ state: 'overdue', reading_left: -200 });
    // Hardly driven, but six months gone: due by time.
    expect(dueOf(oil, { day: '2045-09-01', reading: 40000 }, 40500, '2046-03-05').state).toBe('overdue');
  });
});

it('a job is kept with its tools, supplies and the thing it is for, and starts from when it was last done', async () => {
  const car = await things.createItem({ kind_id: kind, name: 'Car' });
  const wrench = await things.createItem({ kind_id: kind, name: 'Filter wrench', activities: ['Car'] });
  const oil = await things.createItem({ kind_id: kind, name: 'Motor oil', quantity: 10, unit: 'qt', low_at: 6 });
  const job = await jobs.create({
    name: 'Change the oil', activity: 'Car', item_id: car.id, every_n: 6, every_unit: 'month', every_reading: 5000, reading_unit: 'miles',
    tools: [wrench.id, wrench.id], supplies: [{ item_id: oil.id, quantity: 5, unit: 'qt' }], last_done: { day: '2046-01-05', reading: 40000 },
  });
  expect([job.item?.name, job.tools.map((t) => t.name), job.supplies.map((s) => [s.name, s.amount, s.have])]).toEqual(['Car', ['Filter wrench'], [['Motor oil', '5 quart', '10 quart']]]);
  expect(job.due).toMatchObject({ next_day: '2046-07-05', next_reading: 45000, latest_reading: 40000 });

  // The car's miles, read without doing the job, move it closer.
  expect((await jobs.reading(job.id, 44600)).due).toMatchObject({ state: 'soon', reading_left: 400 });
  await expect(jobs.create({ name: 'Bad', every_n: 3 })).rejects.toEqual(problem(400));
  await expect(jobs.create({ name: 'Bad', every_n: 1, every_unit: 'fortnight' })).rejects.toEqual(problem(400));
  await expect(jobs.create({ name: 'Bad', tools: [9999] })).rejects.toEqual(problem(404));
});

it('doing a job: tools note the use, supplies come out of stock, low ones go to the list, the cost to spending', async () => {
  const filter = await things.createItem({ kind_id: kind, name: 'Furnace filter 16x25', quantity: 2, low_at: 1 });
  const ladder = await things.createItem({ kind_id: kind, name: 'Step ladder', activities: ['Painting'] });
  const job = await jobs.create({ name: 'Change the furnace filter', activity: 'Home maintenance', every_n: 3, every_unit: 'month', tools: [ladder.id], supplies: [{ item_id: filter.id, quantity: 1 }] });
  const bills = await money(db, owner, clock).addCategory({ name: 'House', monthly_cents: 20000 });

  const result = await jobs.done(job.id, { minutes: 10, cost_cents: 1899, note: 'MERV 11', spend: { category_id: bills.id } });
  expect(result.job.due).toMatchObject({ state: 'later', next_day: '2046-06-05' });
  expect(result.done.map((d) => [d.day, d.by, d.minutes, d.cost_cents, d.money_entry_id !== null])).toEqual([['2046-03-05', 'owner', 10, 1899, true]]);
  expect(result.to_buy).toEqual(['Furnace filter 16x25']);
  expect((await things.getItem(filter.id)).quantity).toBe(1);
  expect((await kitchen(db, owner, clock).listGrocery()).map((g) => g.label)).toEqual(['Furnace filter 16x25']);
  expect((await things.itemHistory(ladder.id))[0]).toMatchObject({ what: 'used', job: 'Change the furnace filter', job_id: job.id, activity: 'Home maintenance' });
  expect((await money(db, owner, clock).month('2046-03')).entries.map((e: { label: string; cents: number }) => [e.label, e.cents])).toEqual([['Change the furnace filter', 1899]]);

  // Done again: the last filter goes, and it isn't put on the list twice.
  time = new Date(2046, 5, 6, 10, 0, 0);
  const again = await jobs.done(job.id, {});
  expect([again.to_buy, (await things.getItem(filter.id)).quantity]).toEqual([[], 0]);
  // Taken back, the time before counts again.
  expect((await jobs.undo(again.done[0]!.id)).due.next_day).toBe('2046-06-05');
});

it('a supply measured another way than it is kept is left to change by hand', async () => {
  const salt = await things.createItem({ kind_id: kind, name: 'Softener salt', quantity: 3, unit: 'bag' });
  const job = await jobs.create({ name: 'Top up the softener', every_n: 1, every_unit: 'month', supplies: [{ item_id: salt.id, quantity: 20, unit: 'lb' }] });
  expect((await jobs.done(job.id, {})).check_by_hand).toEqual(['Softener salt']);
  expect((await things.getItem(salt.id)).quantity).toBe(3);
});

it('a job given to someone else is theirs to see and do, but only its owner changes it', async () => {
  const partner = await person('partner');
  const theirs = upkeep(db, partner, clock);
  const job = await jobs.create({ name: 'Clean the gutters', every_n: 6, every_unit: 'month', assigned_to: partner });
  expect((await theirs.list()).map((j) => [j.name, j.mine, j.owner, j.assigned_to?.name])).toEqual([['Clean the gutters', false, 'owner', 'partner']]);
  expect((await theirs.done(job.id, {})).done[0]!.by).toBe('partner');
  await expect(theirs.update(job.id, { name: 'Mine now' })).rejects.toEqual(problem(403));
  await expect(theirs.remove(job.id)).rejects.toEqual(problem(403));

  const stranger = upkeep(db, await person('stranger'), clock);
  expect(await stranger.list()).toEqual([]);
  await expect(stranger.get(job.id)).rejects.toEqual(problem(404));
  await expect(stranger.done(job.id, {})).rejects.toEqual(problem(404));
});

it('late words give the day it was due, never a count of days', async () => {
  const { lateWords } = await import('../src/upkeep.ts');
  const words = (kind: string, due: object) => lateWords({ kind, reading_unit: 'miles', due: { state: 'overdue', days_left: null, next_day: null, next_reading: null, ...due } }, '2046-03-05');
  expect(words('chore', { days_left: -1, next_day: '2046-03-04' })).toBe('Was due Mar 4');
  expect(words('bill', { days_left: -8, next_day: '2046-02-25' })).toBe('Past due since Feb 25');
  expect(words('renewal', { days_left: -90, next_day: '2045-12-05' })).toBe('Past due since Dec 5, 2045');
  expect(words('job', { next_reading: 45000 })).toBe('Past its 45,000 miles');
  expect(words('job', { days_left: 60, next_day: '2046-05-04', next_reading: 45000 })).toBe('Past its 45,000 miles');
  expect(words('job', { state: 'due', days_left: 0, next_day: '2046-03-05' })).toBeNull();
});

it('an everyday job never done says "Not done yet"; one done before, or a bill, keeps its day', async () => {
  const { lateWords } = await import('../src/upkeep.ts');
  const due = { state: 'overdue' as const, days_left: -3, next_day: '2046-03-02', next_reading: null };
  const words = (kind: string, more: object) => lateWords({ kind, reading_unit: null, last_done: null, first_due: null, due, ...more }, '2046-03-05');
  expect(words('job', {})).toBe('Not done yet');
  expect(words('chore', {})).toBe('Not done yet');
  expect(words('job', { last_done: { day: '2046-01-01' } })).toBe('Was due Mar 2');
  expect(words('job', { first_due: '2046-03-02' })).toBe('Was due Mar 2');
  expect(words('bill', {})).toBe('Past due since Mar 2');
});

it('the calendar shows a job on the day it comes round, and anything late on today', async () => {
  await jobs.create({ name: 'Test the alarms', every_n: 1, every_unit: 'month', last_done: { day: '2046-02-08' } });
  await jobs.create({ name: 'Flush the water heater', every_n: 1, every_unit: 'year', last_done: { day: '2045-01-10' } });
  const days = (await calendar(db, owner, clock).between('2046-03-05', 7)).filter((e) => e.kind === 'upkeep');
  expect(days.map((e) => [e.day, e.title, e.detail])).toEqual([
    ['2046-03-05', 'Flush the water heater', 'Was due Jan 10'],
    ['2046-03-08', 'Test the alarms', null],
  ]);
});

it('a bill stays on its date however late it is paid, costs its usual amount, and can be taken back', async () => {
  const rent = await jobs.create({ name: 'Rent', kind: 'bill', amount_cents: 120000, every_n: 1, every_unit: 'month', first_due: '2046-03-01' });
  expect([rent.kind, rent.amount_cents, rent.due.next_day, rent.due.state, rent.due.days_left]).toEqual(['bill', 120000, '2046-03-01', 'overdue', -4]);
  // Paid four days late: the next is still due on the 1st.
  const paid = await jobs.done(rent.id, { spend: { category_id: null } });
  expect([paid.job.due.next_day, paid.done[0]!.cost_cents, paid.done[0]!.money_entry_id !== null]).toEqual(['2046-04-01', 120000, true]);
  expect((await money(db, owner, clock).month('2046-03')).entries.map((e: { label: string; cents: number }) => [e.label, e.cents])).toEqual([['Rent', 120000]]);
  // Another amount this time.
  expect((await jobs.done(rent.id, { cost_cents: 125000 })).done[0]!.cost_cents).toBe(125000);
  const back = await jobs.undo((await jobs.get(rent.id)).done[0]!.id);
  expect(back.due.next_day).toBe('2046-04-01');

  // A renewal with a date but no "How often", once renewed, asks for its next date (it does not say "no schedule").
  const visa = await jobs.create({ name: 'Visa', kind: 'renewal', first_due: '2046-03-20' });
  expect(visa.due).toMatchObject({ state: 'later', next_day: '2046-03-20' });
  const renewed = (await jobs.done(visa.id, {})).job;
  expect(renewed.due).toMatchObject({ needs_date: true });
  // Giving it the next date puts it back on the calendar.
  expect((await jobs.update(visa.id, { name: 'Visa', kind: 'renewal', first_due: '2047-03-20' })).due).toMatchObject({ state: 'later', next_day: '2047-03-20' });
  // A bill with no round, once paid, is finished with.
  const fee = await jobs.create({ name: 'One fee', kind: 'bill', first_due: '2046-03-20' });
  expect((await jobs.done(fee.id, {})).job.due.state).toBe('unscheduled');
  await expect(jobs.create({ name: 'Bad', kind: 'tax' })).rejects.toEqual(problem(400));
  await expect(jobs.create({ name: 'Bad', kind: 'chore', points: 5000 })).rejects.toEqual(problem(400));
});

it('a month back from the end of March is the end of February', () => {
  expect([addInterval('2046-03-31', -1, 'month'), addInterval('2046-01-15', -2, 'month'), addInterval('2046-01-15', -1, 'year')]).toEqual(['2046-02-28', '2045-11-15', '2045-01-15']);
});

it('chores give their points to whoever does them, counted by the week', async () => {
  const partner = await person('partner');
  const theirs = upkeep(db, partner, clock);
  const bins = await jobs.create({ name: 'Take out the trash', kind: 'chore', points: 2, every_n: 1, every_unit: 'week', assigned_to: partner });
  const dishes = await jobs.create({ name: 'Do the dishes', kind: 'chore', points: 1, every_n: 1, every_unit: 'day', assigned_to: partner });
  await jobs.create({ name: 'Change the furnace filter', every_n: 3, every_unit: 'month' }); // not a chore: no points
  time = new Date(2046, 1, 27, 10, 0, 0); // the Tuesday before
  await theirs.done(dishes.id, {});
  time = new Date(2046, 2, 5, 10, 0, 0); // Monday
  await theirs.done(bins.id, {});
  await theirs.done(dishes.id, {});
  await jobs.done(dishes.id, {});
  expect(await jobs.scores()).toEqual({ week_start: '2046-03-05', point_cents: null, people: [
    { name: 'partner', this_week: 3, last_week: 1, done: 2 },
    { name: 'owner', this_week: 1, last_week: 0, done: 1 },
  ] });
  expect((await theirs.scores()).people.map((p) => p.name)).toEqual(['partner', 'owner']); // the one given the chores sees the same board
});

it('someone without a sign-in can be given chores and collect the points, and a point can be worth money', async () => {
  let family = await jobs.addMember(' Leo ');
  family = await jobs.addMember('Mia');
  expect(family.map((m) => m.name)).toEqual(['Leo', 'Mia']);
  await expect(jobs.addMember('leo')).rejects.toEqual(problem(409));
  await expect(jobs.addMember(' ')).rejects.toEqual(problem(400));
  const leo = family[0]!.id;

  const room = await jobs.create({ name: 'Tidy your room', kind: 'chore', points: 2, every_n: 1, every_unit: 'week', assigned_member: leo });
  expect(room.member).toEqual({ id: leo, name: 'Leo' });
  const dishes = await jobs.create({ name: 'Do the dishes', kind: 'chore', points: 1, every_n: 1, every_unit: 'day' });
  expect((await jobs.done(room.id, { by_member: leo })).done[0]!.by).toBe('Leo');
  await jobs.done(dishes.id, { by_member: family[1]!.id });
  await jobs.done(dishes.id, {});
  await jobs.setPointValue(50);
  expect(await jobs.scores()).toEqual({ week_start: '2046-03-05', point_cents: 50, people: [
    { name: 'Leo', this_week: 2, last_week: 0, done: 1 }, { name: 'Mia', this_week: 1, last_week: 0, done: 1 }, { name: 'owner', this_week: 1, last_week: 0, done: 1 },
  ] });

  // Children belong to the whole household, so another sign-in sees them too (household.test.ts); a made-up one is nobody's. Removing a person keeps what they did.
  const other = upkeep(db, await person('other'), clock);
  expect((await other.members()).map((m) => m.name)).toEqual(['Leo', 'Mia']);
  await expect(other.create({ name: 'x', kind: 'chore', assigned_member: 9999 })).rejects.toEqual(problem(404));
  await expect(jobs.done(room.id, { by_member: 9999 })).rejects.toEqual(problem(404));
  expect((await jobs.removeMember(leo)).map((m) => m.name)).toEqual(['Mia']);
  expect((await jobs.get(room.id)).member).toBeNull();
  expect((await jobs.get(room.id)).done[0]!.by).toBe('Leo');
  expect((await jobs.scores()).people[0]).toMatchObject({ name: 'Leo', this_week: 2 });
  await jobs.setPointValue(null);
  expect((await jobs.scores()).point_cents).toBeNull();
});

it('a bill due on the 31st goes to the end of a short month and back to the 31st, and Undo goes back the same way', async () => {
  const rent = await jobs.create({ name: 'Rent', kind: 'bill', amount_cents: 120000, every_n: 1, every_unit: 'month', first_due: '2046-01-31' });
  const next = async () => (await jobs.get(rent.id)).due.next_day;
  expect((await jobs.done(rent.id, {})).job.due.next_day).toBe('2046-02-28');
  expect((await jobs.done(rent.id, {})).job.due.next_day).toBe('2046-03-31');
  expect((await jobs.done(rent.id, {})).job.due.next_day).toBe('2046-04-30');
  expect((await jobs.done(rent.id, {})).job.due.next_day).toBe('2046-05-31');
  // Undo goes back the way it came: May 31, April 30, March 31, Feb 28, Jan 31.
  const undoLast = async () => jobs.undo((await jobs.get(rent.id)).done[0]!.id);
  expect((await undoLast()).due.next_day).toBe('2046-04-30');
  expect((await undoLast()).due.next_day).toBe('2046-03-31');
  expect((await undoLast()).due.next_day).toBe('2046-02-28');
  expect((await undoLast()).due.next_day).toBe('2046-01-31');
  expect(await next()).toBe('2046-01-31');
});

it('a bill on the 29th or 30th keeps its day, and a day typed by hand starts it over', async () => {
  const insurance = await jobs.create({ name: 'Insurance', kind: 'bill', every_n: 1, every_unit: 'month', first_due: '2046-01-30' });
  expect((await jobs.done(insurance.id, {})).job.due.next_day).toBe('2046-02-28');
  expect((await jobs.done(insurance.id, {})).job.due.next_day).toBe('2046-03-30');
  // Changing something else about it does not lose the day.
  await jobs.update(insurance.id, { name: 'Car insurance', kind: 'bill', every_n: 1, every_unit: 'month', first_due: '2046-03-30' });
  expect((await jobs.done(insurance.id, {})).job.due.next_day).toBe('2046-04-30');
  // The person moves it to the 15th: that is its day now.
  await jobs.update(insurance.id, { name: 'Car insurance', kind: 'bill', every_n: 1, every_unit: 'month', first_due: '2046-05-15' });
  expect((await jobs.done(insurance.id, {})).job.due.next_day).toBe('2046-06-15');
});

it('a renewal due on Feb 29 goes to Feb 28 in other years and back to Feb 29 in the next leap year', async () => {
  const tag = await jobs.create({ name: 'Registration', kind: 'renewal', every_n: 1, every_unit: 'year', first_due: '2048-02-29' });
  const days = [];
  for (let i = 0; i < 4; i += 1) days.push((await jobs.done(tag.id, {})).job.due.next_day);
  expect(days).toEqual(['2049-02-28', '2050-02-28', '2051-02-28', '2052-02-29']);
  expect((await jobs.undo((await jobs.get(tag.id)).done[0]!.id)).due.next_day).toBe('2051-02-28');
});

it('a bill that was already moved to the 28th before this fix stays where it is', async () => {
  const old = await jobs.create({ name: 'Water', kind: 'bill', every_n: 1, every_unit: 'month', first_due: '2046-02-28' });
  expect((await jobs.done(old.id, {})).job.due.next_day).toBe('2046-03-28');
});

it('addInterval takes the day it should fall on, and never goes past the end of the month', () => {
  expect([addInterval('2046-02-28', 1, 'month', 31), addInterval('2046-02-28', -1, 'month', 31), addInterval('2046-03-31', 1, 'month', 31), addInterval('2046-01-31', 1, 'month')]).toEqual(['2046-03-31', '2046-01-31', '2046-04-30', '2046-02-28']);
});

it('a bill made before due_day existed, sitting on the 31st, keeps its day when it is next paid, and Undo is right', async () => {
  const rent = await jobs.create({ name: 'Old rent', kind: 'bill', every_n: 1, every_unit: 'month', first_due: '2046-01-31' });
  await db.run('UPDATE upkeep_jobs SET due_day = NULL WHERE id = ?', [rent.id]);
  expect((await jobs.done(rent.id, {})).job.due.next_day).toBe('2046-02-28');
  expect((await jobs.done(rent.id, {})).job.due.next_day).toBe('2046-03-31');
  expect((await db.get<{ due_day: number }>('SELECT due_day FROM upkeep_jobs WHERE id = ?', [rent.id]))!.due_day).toBe(31);
  expect((await jobs.undo((await jobs.get(rent.id)).done[0]!.id)).due.next_day).toBe('2046-02-28');
  expect((await jobs.undo((await jobs.get(rent.id)).done[0]!.id)).due.next_day).toBe('2046-01-31');
  // One already on the 28th is not moved.
  const water = await jobs.create({ name: 'Old water', kind: 'bill', every_n: 1, every_unit: 'month', first_due: '2046-02-28' });
  await db.run('UPDATE upkeep_jobs SET due_day = NULL WHERE id = ?', [water.id]);
  expect((await jobs.done(water.id, {})).job.due.next_day).toBe('2046-03-28');
  expect((await db.get<{ due_day: number | null }>('SELECT due_day FROM upkeep_jobs WHERE id = ?', [water.id]))!.due_day).toBeNull();
});

it('the Home and pet summaries flag a job never done', async () => {
  const { neverDone } = await import('../src/upkeep.ts');
  const never = await jobs.create({ name: 'Wash the windows', every_n: 3, every_unit: 'month' });
  expect(neverDone(never)).toBe(true);
  const done = await jobs.create({ name: 'Mop', every_n: 3, every_unit: 'month', last_done: { day: '2046-01-01' } });
  expect(neverDone(done)).toBe(false);
  expect(neverDone(await jobs.create({ name: 'Rent', kind: 'bill', every_n: 1, every_unit: 'month' }))).toBe(false);
});
