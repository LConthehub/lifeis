/** A saved moment (UTC) turned into the person's own day, in any time zone; and what must NOT be turned. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { home } from '../src/home.ts';
import { jottings } from '../src/jottings.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { media } from '../src/media.ts';
import { zoneNow as zoneNowFromReminders } from '../src/reminders.ts';
import { clockInZone, dayOfStamp, localDay, monthOfStamp, zoneKnown, zoneNow, zonesKept, type Clock } from '../src/small.ts';
import { memoryDb } from './memoryDb.ts';

/** A clock that is at `at` and knows the zone. */
const inZone = (at: string, zone: string): Clock => clockInZone(() => new Date(at), zone);
const day = (zone: string, saved: string) => dayOfStamp(inZone('2026-12-15T12:00:00Z', zone), saved);

it('works out the same day and time as reminders always did, from one shared function', () => {
  expect(zoneNowFromReminders).toBe(zoneNow);
  expect(zoneNow(new Date('2026-12-01T01:00:00Z'), 'America/Los_Angeles')).toEqual({ day: '2026-11-30', time: '17:00' });
});

it('gives 5 pm Pacific on Nov 30 as Nov 30 even though UTC says Dec 1, and 5 am in Tokyo on Dec 1 as Dec 1', () => {
  expect(day('America/Los_Angeles', '2026-12-01T01:00:00+00:00')).toBe('2026-11-30');
  expect(monthOfStamp(inZone('2027-01-20T00:00:00Z', 'America/Los_Angeles'), '2026-12-01T01:00:00+00:00')).toBe('2026-11');
  expect(day('Asia/Tokyo', '2026-11-30T20:00:00+00:00')).toBe('2026-12-01');
  expect(monthOfStamp(inZone('2027-01-20T00:00:00Z', 'Asia/Tokyo'), '2026-11-30T20:00:00+00:00')).toBe('2026-12');
});

it('gets New Year, a leap day, and the other side of the year right', () => {
  expect(day('America/Los_Angeles', '2026-12-31T23:30:00+00:00')).toBe('2026-12-31');
  expect(day('Asia/Tokyo', '2026-12-31T23:30:00+00:00')).toBe('2027-01-01');
  expect(day('America/Los_Angeles', '2028-03-01T03:00:00+00:00')).toBe('2028-02-29');
  expect(day('Europe/London', '2028-02-29T23:59:00+00:00')).toBe('2028-02-29');
  expect(day('Europe/Berlin', '2028-02-29T23:30:00+00:00')).toBe('2028-03-01');
});

it('uses daylight saving time as it was for the moment, not as it is now', () => {
  // Read in December (standard time) both times.
  expect(day('America/Los_Angeles', '2026-07-01T07:30:00+00:00')).toBe('2026-07-01'); // 00:30 PDT
  // The clocks go back on Nov 1, 2026, at 09:00 UTC. The same UTC time is after midnight the day before, and before it the day after.
  expect(day('America/Los_Angeles', '2026-11-01T07:30:00+00:00')).toBe('2026-11-01'); // 00:30 PDT
  expect(day('America/Los_Angeles', '2026-11-02T07:30:00+00:00')).toBe('2026-11-01'); // 23:30 PST
  // The same wall time in July and in November lands on different sides of midnight.
  expect(day('America/Los_Angeles', '2026-07-01T07:00:00+00:00')).toBe('2026-07-01');
  expect(day('America/Los_Angeles', '2026-12-01T07:00:00+00:00')).toBe('2026-11-30');
});

it('handles half-hour zones and the farthest zones', () => {
  expect(day('Asia/Kolkata', '2026-11-30T18:29:00+00:00')).toBe('2026-11-30');
  expect(day('Asia/Kolkata', '2026-11-30T18:30:00+00:00')).toBe('2026-12-01');
  expect(day('Pacific/Kiritimati', '2026-11-30T09:59:00+00:00')).toBe('2026-11-30');
  expect(day('Pacific/Kiritimati', '2026-11-30T10:00:00+00:00')).toBe('2026-12-01');
  expect(day('Etc/GMT+12', '2026-12-01T11:59:00+00:00')).toBe('2026-11-30');
  expect(day('Etc/GMT+12', '2026-12-01T12:00:00+00:00')).toBe('2026-12-01');
});

it('with no zone, uses the day on this computer, and copes with a missing or broken stamp', () => {
  const none: Clock = () => new Date();
  const at = new Date('2026-12-01T01:00:00Z');
  expect(dayOfStamp(none, '2026-12-01T01:00:00+00:00')).toBe(localDay(at));
  expect(dayOfStamp(none, '2026-12-01 01:00:00')).toBe(localDay(at)); // no zone written: UTC, as the database's own clock gives
  expect(dayOfStamp(none, '2026-12-01')).toBe('2026-12-01');
  for (const bad of [null, undefined, '', 'now', 'garbage', '2026-13-45T99:99:99+00:00']) expect(() => dayOfStamp(none, bad)).not.toThrow();
  expect(dayOfStamp(none, 'now')).toBe('now');
  expect(dayOfStamp(none, null)).toBe('');
});

it('knows real zones, refuses made-up, long, empty and odd ones, and keeps only so many', () => {
  expect(zoneKnown('America/Chicago')).toBe(true);
  for (const bad of ['', 'Mars/Olympus', 'x'.repeat(65), 'America/Chicago, Asia/Tokyo', ['America/Chicago'], null, undefined, 42, '../etc', 'UTC\n']) expect(zoneKnown(bad)).toBe(false);
  const all = (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone');
  for (const z of all.slice(0, 200)) zoneKnown(z);
  for (let i = 0; i < 500; i += 1) zoneKnown(`Made/Up_${i}`);
  expect(zonesKept()).toBeLessThanOrEqual(64);
});

let db: Db;
let ana: number;
let bob: number;
const person = async (name: string) => (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = await person('ana'); bob = await person('bob');
});

it('keeps a jotting written at 5 pm Pacific on Nov 30 on Nov 30 for anyone, with any zone, and after a download and restore', async () => {
  // 5 pm Pacific on Nov 30 is 01:00 UTC on Dec 1. The jotting's day is the person's own day; only its time is UTC.
  const writing = Object.assign(() => new Date('2026-12-01T01:00:00Z'), { today: () => '2026-11-30' });
  await jottings(db, ana, writing).add('Order the tiles');
  const readers: Clock[] = [() => new Date('2026-12-05T12:00:00Z'), inZone('2026-12-05T12:00:00Z', 'Asia/Tokyo'), inZone('2026-12-05T12:00:00Z', 'America/Los_Angeles'), inZone('2026-12-05T12:00:00Z', 'Pacific/Kiritimati')];
  for (const reader of readers) expect((await jottings(db, ana, reader).list()).map((j) => j.day)).toEqual(['2026-11-30']);
  const made = await exportEverything(db, ana, writing);
  const { files } = await splitDownload(made.bytes);
  await bringInDownload(db, bob, files, ['jottings'], inZone('2026-12-05T12:00:00Z', 'Asia/Tokyo'));
  for (const reader of readers) expect((await jottings(db, bob, reader).list()).map((j) => j.day)).toEqual(['2026-11-30']);
});

it("shows Home's new titles by the person's own day", async () => {
  // Added at 01:00 UTC on Dec 1: Nov 30 for someone in Los Angeles. Fourteen days before Dec 14 (Los Angeles) is Nov 30.
  const adding = Object.assign(() => new Date('2026-12-01T01:00:00Z'), { today: () => '2026-11-30' });
  await media(db, ana, adding).create({ type: 'film', title: 'Alien' }, { format: 'VHS' });
  const seen = async (zone: string, today: string) => {
    const reader = Object.assign(inZone('2026-12-14T12:00:00Z', zone), { today: () => today });
    return (await home(db, ana, reader).summary()).collection.added.map((t) => t.title);
  };
  expect(await seen('America/Los_Angeles', '2026-12-14')).toEqual(['Alien']); // Nov 30 is within 14 days of Dec 14
  expect(await seen('America/Los_Angeles', '2026-12-15')).toEqual([]); // Nov 30 is 15 days before Dec 15
  expect(await seen('Asia/Tokyo', '2026-12-15')).toEqual(['Alien']); // it was Dec 1 in Tokyo
});
