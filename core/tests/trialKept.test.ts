/** The day the trial began is kept in the keystore and in the database, so clearing app data or restoring a backup cannot restart it. */
import { expect, it } from 'vitest';
import { makeBackup, restoreBackup } from '../src/backup.ts';
import { migrate } from '../src/migrations.ts';
import { TRIAL_KEY, earliestDay, trialKept } from '../src/trialKept.ts';
import { memoryDb } from './memoryDb.ts';

const clock = () => new Date(Date.UTC(2046, 2, 5, 10, 0, 0));
const PASS = 'correct horse battery';
const EARLY = '2046-03-01T09:00:00.000Z';
const LATE = '2046-03-04T09:00:00.000Z';

const fresh = async () => { const db = memoryDb(); await migrate(db); return db; };
/** A stand-in keystore: what the phone remembers, which clearing the app's data wipes. */
const keystore = (start: string | null = null) => {
  const box = { day: start };
  return { box, get: async () => box.day, set: async (d: string) => { box.day = d; } };
};
const rowOf = async (db: Awaited<ReturnType<typeof fresh>>) => (await db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [TRIAL_KEY]))?.value ?? null;

it('picks the earliest real day, and ignores nonsense', () => {
  expect(earliestDay(LATE, EARLY)).toBe(EARLY);
  expect(earliestDay(null, 'nonsense', LATE)).toBe(LATE);
  expect(earliestDay(null, undefined, 'x')).toBeNull();
});

it('writes the day to both places when the trial begins, and reads it back', async () => {
  const db = await fresh();
  const keys = keystore();
  const held = trialKept(db, keys);
  expect(await held.read()).toBeNull();
  await held.begin(EARLY);
  expect(keys.box.day).toBe(EARLY);
  expect(await rowOf(db)).toBe(EARLY);
  expect(await held.read()).toBe(EARLY);
});

it('after the app data is cleared, the database brings the day back to the keystore', async () => {
  const db = await fresh();
  await trialKept(db, keystore()).begin(EARLY);
  const wiped = keystore(null);
  expect(await trialKept(db, wiped).read()).toBe(EARLY);
  expect(wiped.box.day).toBe(EARLY);
});

it('a restored backup can make the trial earlier, never later or new', async () => {
  const old = await fresh();
  await trialKept(old, keystore()).begin(EARLY);
  const file = await makeBackup(old, PASS, clock);

  // Cleared app data, then the backup: the keystore is empty and the day comes back.
  const phone = await fresh();
  const wiped = keystore(null);
  await restoreBackup(phone, file, PASS);
  expect(await trialKept(phone, wiped).read()).toBe(EARLY);
  expect(wiped.box.day).toBe(EARLY);

  // A phone whose trial began later: the backup's earlier day wins, in both places.
  const other = await fresh();
  const keys = keystore(LATE);
  await trialKept(other, keys).begin(LATE);
  await restoreBackup(other, file, PASS);
  expect(await trialKept(other, keys).read()).toBe(EARLY);
  expect(keys.box.day).toBe(EARLY);

  // A backup that holds a LATER day does not push the trial later.
  const later = await fresh();
  await trialKept(later, keystore()).begin(LATE);
  const laterFile = await makeBackup(later, PASS, clock);
  const keepsEarly = keystore(EARLY);
  const target = await fresh();
  await restoreBackup(target, laterFile, PASS);
  expect(await trialKept(target, keepsEarly).read()).toBe(EARLY);
  expect(await rowOf(target)).toBe(EARLY);
});

it('a backup made before this existed (no row) changes nothing', async () => {
  const before = await fresh();
  const file = await makeBackup(before, PASS, clock);
  const phone = await fresh();
  const keys = keystore(EARLY);
  await trialKept(phone, keys).begin(EARLY);
  await restoreBackup(phone, file, PASS);
  expect(await rowOf(phone)).toBeNull();
  expect(await trialKept(phone, keys).read()).toBe(EARLY);
  expect(keys.box.day).toBe(EARLY);
  expect(await rowOf(phone)).toBe(EARLY);
});

it('keeps going when one of the two places cannot be written', async () => {
  const db = await fresh();
  const broken = { get: async () => null, set: async () => { throw new Error('keystore says no'); } };
  await trialKept(db, broken).begin(EARLY);
  expect(await rowOf(db)).toBe(EARLY);
});
