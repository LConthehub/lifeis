/** A bill never shows before its first due day, a goal paid into this month is on track, and the year agrees with the month. */
import { beforeEach, expect, it } from 'vitest';
import { budget } from '../src/budget.ts';
import type { Db } from '../src/db.ts';
import { migrate } from '../src/migrations.ts';
import { money } from '../src/money.ts';
import { upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
let day = '2026-12-18';
const clock = Object.assign(() => new Date(`${day}T10:00:00`), { today: () => day });
const b = () => budget(db, ana, clock);
const rentLines = async (month: string) => (await b().month(month)).bills.lines.map((l) => l.day);

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  ana = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
  day = '2026-12-18';
});

it('a bill with a first due day in February has no line in December or January, and no hit on safe to spend', async () => {
  await b().addIncome({ name: 'Pay', cents: 300000, every: 'monthly', start_day: '2026-01-01' });
  const rent = await upkeep(db, ana, clock).create({ name: 'Rent', kind: 'bill', amount_cents: 115000, every_n: 1, every_unit: 'month', first_due: '2027-02-01' });
  expect(await rentLines('2026-12')).toEqual([]);
  expect(await rentLines('2027-01')).toEqual([]);
  expect(await rentLines('2027-02')).toEqual(['2027-02-01']);
  expect(await rentLines('2027-03')).toEqual(['2027-03-01']);
  expect((await b().month('2026-12')).safe.safe).toBe(300000);
  expect((await b().month('2027-01')).safe.safe).toBe(300000);
  // The Year page follows the same rule.
  const year26 = await b().year('2026');
  expect(year26.months[11]!.bills).toBe(0);
  const year27 = await b().year('2027');
  expect(year27.months.slice(0, 3).map((m) => m.bills)).toEqual([0, 115000, 115000]);
  // After paying February (on Feb 1), it still has none before February, and has one in March.
  day = '2027-02-01';
  await upkeep(db, ana, clock).done(rent.id, {});
  expect(await rentLines('2026-12')).toEqual([]);
  expect(await rentLines('2027-01')).toEqual([]);
  expect(await rentLines('2027-02')).toEqual(['2027-02-01']);
  expect(await rentLines('2027-03')).toEqual(['2027-03-01']);
  // Undo goes back the same way.
  const done = (await upkeep(db, ana, clock).get(rent.id)).done[0]!;
  await upkeep(db, ana, clock).undo(done.id);
  expect(await rentLines('2027-01')).toEqual([]);
  expect(await rentLines('2027-02')).toEqual(['2027-02-01']);
});

it('a bill added Dec 18 with first due Jan 1 has none in December', async () => {
  await upkeep(db, ana, clock).create({ name: 'Rent', kind: 'bill', amount_cents: 115000, every_n: 1, every_unit: 'month', first_due: '2027-01-01' });
  expect(await rentLines('2026-12')).toEqual([]);
  expect(await rentLines('2027-01')).toEqual(['2027-01-01']);
});

it('a bill added Dec 18 with first due Dec 1 (past, not paid) shows in December', async () => {
  await upkeep(db, ana, clock).create({ name: 'Rent', kind: 'bill', amount_cents: 115000, every_n: 1, every_unit: 'month', first_due: '2026-12-01' });
  expect(await rentLines('2026-12')).toEqual(['2026-12-01']);
  expect(await rentLines('2026-11')).toEqual([]);
});

it('a goal paid into this month is on track, and every line agrees', async () => {
  const id = (await b().addGoal({ name: 'Car', target_cents: 950000, by_day: '2027-10-01' })).id;
  day = '2027-01-02';
  let goal = await b().goal(id);
  expect(goal.progress.state).toBe('behind');
  await b().putAside(id, { cents: 95000, day });
  goal = await b().goal(id);
  expect(goal).toMatchObject({ behind: 0, raised: false, ask: 95000, set_aside: 95000, checked: true });
  expect(goal.progress.state).toBe('on_track');
  expect(goal.progress.words).toBe('$950 of $9,500, on track');
});

it('paying a bill with the default spending leaves the month alone (rent, mortgage)', async () => {
  const jobs = upkeep(db, ana, clock);
  day = '2027-01-02';
  const rent = await jobs.create({ name: 'Rent', kind: 'bill', amount_cents: 117500, every_n: 1, every_unit: 'month', first_due: '2027-01-01' });
  await jobs.done(rent.id, { spend: {} });
  const m = await b().month('2027-01');
  expect(m.spent).toBe(0);
  expect(m.spending).toBe(0);
  expect(m.bills.total).toBe(117500);
  const y = await b().year('2027');
  expect(y.months[0]!.spent).toBe(0);
  expect(m.left_over).toBe(-117500);
  // The spending page agrees: a paid bill does not push spending over a plan.
  const spend = money(db, ana, clock);
  const housing = await spend.addCategory({ name: 'Housing', monthly_cents: 90000 });
  const mortgage = await jobs.create({ name: 'Mortgage', kind: 'bill', amount_cents: 118500, every_n: 1, every_unit: 'month', first_due: '2027-01-01' });
  await jobs.done(mortgage.id, { spend: { category_id: housing.id } });
  const page = await spend.month('2027-01');
  expect(page.total).toEqual({ planned: 90000, spent: 0, left: 90000 });
  expect(page.uncategorised).toBe(0);
  expect(page.entries.length).toBe(2);
});

it('a bill that pays itself keeps its months gone by after its shown day rolls on', async () => {
  const jobs = upkeep(db, ana, clock);
  const car = await jobs.create({ name: 'Car insurance', kind: 'bill', amount_cents: 10000, every_n: 1, every_unit: 'month', first_due: '2026-12-20', autopay: true });
  day = '2027-02-05';
  // Upkeep shows the next one, not a late one, and nothing was recorded as paid.
  expect((await jobs.get(car.id)).due.next_day).toBe('2027-02-20');
  expect(await rentLines('2026-12')).toEqual(['2026-12-20']);
  expect(await rentLines('2027-01')).toEqual(['2027-01-20']);
  expect(await rentLines('2027-02')).toEqual(['2027-02-20']);
  expect((await b().year('2026')).months[11]!.bills).toBe(10000);
});

it('a paid bill with no usual amount, or due one time, is counted in Spent; a repeating bill with an amount is counted once, as the bill', async () => {
  const power = (await money(db, ana, clock).addCategory({ name: 'Power', monthly_cents: 20000 })).id;
  const jobs = upkeep(db, ana, clock);
  const electric = await jobs.create({ name: 'Electric', kind: 'bill', every_n: 1, every_unit: 'month', first_due: '2026-12-18' });
  const once = await jobs.create({ name: 'Tree work', kind: 'bill', amount_cents: 5000, first_due: '2026-12-18' });
  const rent = await jobs.create({ name: 'Rent', kind: 'bill', amount_cents: 115000, every_n: 1, every_unit: 'month', first_due: '2026-12-18' });
  await jobs.done(electric.id, { cost_cents: 18000, spend: { category_id: power } });
  await jobs.done(once.id, { cost_cents: 5000, spend: { category_id: null } });
  await jobs.done(rent.id, { cost_cents: 115000, spend: { category_id: null } });

  const spending = await money(db, ana, clock).month('2026-12');
  expect(spending.categories.find((c) => c.id === power)!.spent).toBe(18000);
  expect(spending.uncategorised).toBe(5000);
  expect(spending.total.spent).toBe(23000);
  expect(spending.entries.filter((e) => e.bill).map((e) => e.label)).toEqual(['Rent']);

  const plan = await b().month('2026-12');
  expect(plan.spent).toBe(23000);
  expect(plan.bills.lines.map((l) => [l.name, l.cents])).toEqual([['Rent', 115000]]);
});
