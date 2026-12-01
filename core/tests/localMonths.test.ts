/** A bill or a goal counts from the month of the day the person made it, wherever they were and whatever UTC said. */
import { beforeEach, expect, it } from 'vitest';
import { budget } from '../src/budget.ts';
import type { Db } from '../src/db.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { clockInZone, type Clock } from '../src/small.ts';
import { upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
let bob: number;
const person = async (name: string) => (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
/** A clock at a moment, with the day the person has then. */
const at = (moment: string, today: string): Clock => Object.assign(() => new Date(moment), { today: () => today });
const RENT = { name: 'Rent', kind: 'bill' as const, amount_cents: 90000, every_n: 1, every_unit: 'month' as const };

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = await person('ana'); bob = await person('bob');
});

/** What the budget says for a month, read at some other time (and, when given, from another zone). */
async function read(who: number, month: string, reader: Clock) {
  const m = await budget(db, who, reader).month(month);
  return { bills: m.bills.total, left: m.left_over, safe: m.safe.safe };
}

it('counts a rent added at 5 pm Pacific on Nov 30 (Dec 1 in UTC) in November, in Left over, Safe to spend and the year', async () => {
  const adding = at('2026-12-01T01:00:00Z', '2026-11-30');
  await upkeep(db, ana, adding).create({ ...RENT, first_due: '2026-11-01' });
  expect((await db.get<{ made_on: string }>('SELECT made_on FROM upkeep_jobs'))!.made_on).toBe('2026-11-30');
  // Read the same evening, a week on, and from another place two months on: the answer does not move.
  for (const reader of [adding, at('2026-12-08T18:00:00Z', '2026-12-08'), clockInZone(() => new Date('2027-01-20T12:00:00Z'), 'Asia/Tokyo'), at('2027-01-20T12:00:00Z', '2027-01-20')]) {
    expect(await read(ana, '2026-11', reader)).toEqual({ bills: 90000, left: -90000, safe: -90000 });
  }
  const year = await budget(db, ana, at('2027-01-20T12:00:00Z', '2027-01-20')).year('2026');
  expect([year.months[10]!.bills, year.months[11]!.bills]).toEqual([90000, 90000]);
});

it('does the same on New Year\'s Eve, when the year changes in UTC', async () => {
  await upkeep(db, ana, at('2027-01-01T01:30:00Z', '2026-12-31')).create({ ...RENT, first_due: '2026-12-01' });
  const later = at('2027-02-10T12:00:00Z', '2027-02-10');
  expect((await read(ana, '2026-12', later)).bills).toBe(90000);
  expect((await budget(db, ana, later).year('2026')).months[11]!.bills).toBe(90000);
});

it('does not count a rent added at 5 am on Dec 1 in Tokyo (still Nov 30 in UTC) in November', async () => {
  await upkeep(db, ana, at('2026-11-30T20:00:00Z', '2026-12-01')).create({ ...RENT, first_due: '2026-11-01' });
  const later = at('2026-12-20T12:00:00Z', '2026-12-20');
  expect((await read(ana, '2026-11', later)).bills).toBe(0);
  expect((await read(ana, '2026-12', later)).bills).toBe(90000);
});

it('does what it did before for a bill with no made_on, or one that is not a day', async () => {
  await upkeep(db, ana, at('2026-12-01T01:00:00Z', '2026-11-30')).create({ ...RENT, first_due: '2026-11-01' });
  const later = at('2026-12-20T12:00:00Z', '2026-12-20');
  for (const value of [null, 'garbage', '2026-13-45', '']) {
    await db.run('UPDATE upkeep_jobs SET made_on = ?', [value]);
    expect((await read(ana, '2026-11', later)).bills, String(value)).toBe(0); // created_at says December in UTC
  }
});

it('keeps made_on when a bill is edited', async () => {
  const jobs = upkeep(db, ana, at('2026-12-01T01:00:00Z', '2026-11-30'));
  const made = await jobs.create({ ...RENT, first_due: '2026-11-01' });
  await upkeep(db, ana, at('2026-12-09T12:00:00Z', '2026-12-09')).update(made.id, { ...RENT, name: 'Rent, new lease', amount_cents: 95000, first_due: '2026-11-01' });
  expect((await db.get<{ made_on: string }>('SELECT made_on FROM upkeep_jobs'))!.made_on).toBe('2026-11-30');
});

it('paces a goal from the month it was made by the person\'s own day', async () => {
  // Made 5 pm Pacific on Nov 30, due the end of March: November to March is five months, not four.
  const goal = await budget(db, ana, at('2026-12-01T01:00:00Z', '2026-11-30')).addGoal({ name: 'Trip', target_cents: 100000, by_day: '2027-03-31' });
  const seen = async (reader: Clock) => (await budget(db, ana, reader).goals()).find((g) => g.id === goal.id)!.even;
  expect(await seen(at('2026-12-05T12:00:00Z', '2026-12-05'))).toBe(20000);
  expect(await seen(clockInZone(() => new Date('2027-01-05T12:00:00Z'), 'Asia/Tokyo'))).toBe(20000);
  await db.run('UPDATE money_goals SET made_on = NULL');
  expect(await seen(at('2026-12-05T12:00:00Z', '2026-12-05'))).toBe(25000); // as before: December in UTC
  // Tokyo on the morning of Dec 1: it counts from December.
  const early = await budget(db, ana, at('2026-11-30T20:00:00Z', '2026-12-01')).addGoal({ name: 'Cushion', target_cents: 100000, by_day: '2027-03-31' });
  expect((await budget(db, ana, at('2026-12-05T12:00:00Z', '2026-12-05')).goals()).find((g) => g.id === early.id)!.even).toBe(25000);
});

it('keeps made_on through a download and restore, gives an older download the day of the restore, and goes on past a broken value', async () => {
  const making = at('2026-11-15T20:00:00Z', '2026-11-15');
  await upkeep(db, ana, making).create({ ...RENT, first_due: '2026-11-01' });
  await budget(db, ana, making).addGoal({ name: 'Trip', target_cents: 100000, by_day: '2027-03-31' });
  const { files } = await splitDownload((await exportEverything(db, ana, making)).bytes);
  expect(files['upkeep.csv']).toContain('Made on');
  expect(files['money-goals.csv']).toContain('2026-11-15');
  // The restore happens later, at 5 pm Pacific on the last day of a month (Dec 1 in UTC).
  const restoring = at('2026-12-01T01:00:00Z', '2026-11-30');
  const restored = async (who: number, changed: Record<string, string>) => {
    await bringInDownload(db, who, { ...files, ...changed }, ['upkeep', 'budget'], restoring);
    return {
      job: (await db.get<{ made_on: string | null }>('SELECT made_on FROM upkeep_jobs WHERE owner_id = ?', [who]))!.made_on,
      goal: (await db.get<{ made_on: string | null }>('SELECT made_on FROM money_goals WHERE owner_id = ?', [who]))!.made_on,
    };
  };
  expect(await restored(bob, {})).toEqual({ job: '2026-11-15', goal: '2026-11-15' }); // kept exactly, not the restore day
  const cat = await person('cat');
  const older = { 'upkeep.csv': files['upkeep.csv']!.replace('Made on', 'Another'), 'money-goals.csv': files['money-goals.csv']!.replace('Made on', 'Another') };
  expect(await restored(cat, older)).toEqual({ job: '2026-11-30', goal: '2026-11-30' }); // the day of the restore, not UTC's
  const dan = await person('dan');
  const broken = { 'upkeep.csv': files['upkeep.csv']!.replace('2026-11-15', 'garbage'), 'money-goals.csv': files['money-goals.csv']!.replace('2026-11-15', 'garbage') };
  expect(await restored(dan, broken)).toEqual({ job: '2026-11-30', goal: '2026-11-30' }); // a broken one does not stop the restore
});
