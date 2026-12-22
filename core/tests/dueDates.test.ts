/** Due dates and the words for them: autopay bills, jobs with no dates, license renewals, renewal names. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { licenses, renewalName } from '../src/licenses.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { reminders } from '../src/reminders.ts';
import { lateWords, shortDay, upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let day = '2026-12-18';
const clock = Object.assign(() => new Date(`${day}T10:00:00`), { today: () => day });
const at = (d: string) => { day = d; };
const jobs = () => upkeep(db, owner, clock);

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('owner', 'x', 'now')")).lastId;
  at('2026-12-18');
});

it('a bill that pays itself shows its next date and is never late', async () => {
  const made = await jobs().create({ name: 'Water', kind: 'bill', amount_cents: 10000, autopay: true, every_n: 1, every_unit: 'month', first_due: '2026-12-20' });
  at('2027-01-05');
  const job = await jobs().get(made.id);
  expect(job.due).toMatchObject({ next_day: '2027-01-20', state: 'later' });
  expect(lateWords(job, day)).toBeNull();
  // One that does not pay itself still goes late.
  const plain = await jobs().create({ name: 'Gas', kind: 'bill', amount_cents: 5000, every_n: 1, every_unit: 'month', first_due: '2026-12-20' });
  expect(lateWords(await jobs().get(plain.id), day)).toBe('Past due since Dec 20, 2026');
});

it('a bill that pays itself keeps its day of the month after a short month', async () => {
  const made = await jobs().create({ name: 'Rent', kind: 'bill', amount_cents: 1, autopay: true, every_n: 1, every_unit: 'month', first_due: '2026-12-31' });
  at('2027-02-10');
  expect((await jobs().get(made.id)).due.next_day).toBe('2027-02-28');
  at('2027-03-01');
  expect((await jobs().get(made.id)).due.next_day).toBe('2027-03-31');
});

it('a job with no dates is counted from the day it was added', async () => {
  const made = await jobs().create({ name: 'Change the AC filter', every_n: 3, every_unit: 'month' });
  expect((await jobs().get(made.id)).due.state).toBe('due');
  at('2027-01-16');
  const job = await jobs().get(made.id);
  expect(job.due.next_day).toBe('2026-12-18');
  expect(lateWords(job, day)).toBe('Was due Dec 18, 2026');
  at('2027-01-17');
});

it('a license renewal is not past due before the license runs out', async () => {
  const lic = await licenses(db, owner, clock).create({ name: 'Registration', category: 'Driving', expires_on: '2027-02-28' });
  const made = await licenses(db, owner, clock).remind(lic.id, { lead_n: 30, lead_unit: 'day' });
  const jobId = made.reminder!.job_id;
  at('2027-02-15');
  const job = await jobs().get(jobId);
  expect(job.first_due).toBe('2027-01-29');
  expect(job.due).toMatchObject({ next_day: '2027-02-28', state: 'due', days_left: 13 });
  expect(lateWords(job, day)).toBeNull();
  const lines = (await reminders(db, owner, clock).digest()).lines.filter((l) => l.title.startsWith('Renew'));
  expect(lines[0]?.detail).toBe('due in 13 days');
  at('2027-03-01');
  expect(lateWords(await jobs().get(jobId), day)).toBe('Past due since Feb 28');
});

it('a renewal name has the holder once and keeps a name as it is written', () => {
  expect(renewalName("Emma's passport", 'Emma')).toBe("Renew Emma's passport");
  expect(renewalName('Emma’s passport', 'Emma')).toBe('Renew Emma’s passport');
  expect(renewalName("James' passport", 'James')).toBe("Renew James' passport");
  expect(renewalName('Pasaporte de Emma', 'Emma')).toBe('Renew Pasaporte de Emma');
  expect(renewalName('Passport', 'Emma')).toBe("Renew Emma's passport");
  expect(renewalName("Driver's license", 'Dana')).toBe("Renew Dana's driver's license");
});

it('says a day with its year when it is not this one', () => {
  expect(shortDay('2028-12-18', '2026-12-18')).toBe('Dec 18, 2028');
  expect(shortDay('2026-12-18', '2026-12-18')).toBe('Dec 18');
});
