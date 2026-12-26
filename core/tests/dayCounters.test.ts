/** Day counts: the counting itself (months, leap years, time zones), "again today" and its undo, who sees one, and the download. */
import { beforeEach, expect, it } from 'vitest';
import { decide, accessNow } from '../src/access.ts';
import type { Db } from '../src/db.ts';
import { dayCounters, howFar, MAX_DAY_COUNTERS, wholeMonths } from '../src/dayCounters.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { home } from '../src/home.ts';
import { migrate } from '../src/migrations.ts';
import { addDays, clockInZone, type Clock } from '../src/small.ts';
import { memoryDb } from './memoryDb.ts';

const TODAY = '2046-03-05';
const clockOn = (day: string) => Object.assign(() => new Date(`${day}T10:00:00Z`), { today: () => day });
const clock = clockOn(TODAY);
let db: Db;
let ana: number;
let bob: number;
let kid: number;
const mine = (who: number, on: Clock = clock) => dayCounters(db, who, on);
const says = (day: string, today: string) => { const f = howFar(day, today); return f.when === 'today' ? 'today' : `${f.n} ${f.unit} ${f.when}`; };

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  ana = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
  bob = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('bob', 'x', 'now')")).lastId;
  kid = (await db.run("INSERT INTO users (username, password_hash, kind, made_by, created_at) VALUES ('hank', 'x', 'kid', ?, 'now')", [ana])).lastId;
});

it('counts a past day in days, then weeks, then months, then years', () => {
  const ago = (days: number) => says(addDays(TODAY, -days), TODAY);
  expect([0, 1, 2, 13, 14, 20, 21, 42, 48, 49].map(ago)).toEqual(['today', '1 day since', '2 day since', '13 day since', '2 week since', '2 week since', '3 week since', '6 week since', '6 week since', '7 week since']);
  expect(says('2046-01-06', TODAY)).toBe('8 week since');
  expect(says('2046-01-05', TODAY)).toBe('2 month since');
  expect(says('2045-04-05', TODAY)).toBe('11 month since');
  expect(says('2045-03-06', TODAY)).toBe('11 month since');
  expect(says('2045-03-05', TODAY)).toBe('1 year since');
  expect(says('2045-02-05', TODAY)).toBe('13 month since'); // not "1 year", which could be off by nearly another
  expect(says('2044-03-06', TODAY)).toBe('23 month since');
  expect(says('2044-03-05', TODAY)).toBe('2 year since');
  expect(says('2036-03-06', TODAY)).toBe('9 year since');
});

it('counts a day ahead in exact days until it is two months away', () => {
  const ahead = (days: number) => says(addDays(TODAY, days), TODAY);
  expect([1, 12, 14, 30, 45, 60].map(ahead)).toEqual(['1 day until', '12 day until', '14 day until', '30 day until', '45 day until', '60 day until']);
  expect(says('2046-05-04', TODAY)).toBe('60 day until');
  expect(says('2046-05-05', TODAY)).toBe('2 month until');
  expect(says('2047-03-04', TODAY)).toBe('11 month until');
  expect(says('2047-03-05', TODAY)).toBe('1 year until');
  expect(says('2047-08-05', TODAY)).toBe('17 month until');
  expect(says('2049-03-04', TODAY)).toBe('2 year until');
});

it('counts whole months across month ends and leap years', () => {
  expect([wholeMonths('2045-01-31', '2045-02-27'), wholeMonths('2045-01-31', '2045-02-28'), wholeMonths('2045-01-31', '2045-03-30'), wholeMonths('2045-01-31', '2045-03-31')]).toEqual([0, 1, 1, 2]);
  expect([wholeMonths('2044-02-29', '2045-02-27'), wholeMonths('2044-02-29', '2045-02-28'), wholeMonths('2044-02-29', '2048-02-28'), wholeMonths('2044-02-29', '2048-02-29')]).toEqual([11, 12, 47, 48]);
  expect(says('2044-02-29', '2044-03-01')).toBe('1 day since');
  expect(says('2045-02-28', '2045-03-01')).toBe('1 day since');
  expect(says('2045-12-31', '2046-01-01')).toBe('1 day since');
});

it('never goes backward as the days pass, and never says more time than there has been', () => {
  const size = { day: 1, week: 7, month: 28, year: 365 };
  for (const start of ['2043-12-31', '2044-02-29', '2045-01-30', '2045-08-31']) {
    let last = '';
    const said = new Set<string>();
    for (let n = 1; n < 1200; n += 1) {
      const past = howFar(start, addDays(start, n));
      expect(past.n * size[past.unit], `${start} +${n}`).toBeLessThanOrEqual(n);
      const words = `${past.n} ${past.unit}`;
      if (words !== last) { expect(said.has(words), `${start} +${n} says ${words} again`).toBe(false); said.add(words); last = words; }
      const ahead = howFar(addDays(start, n), start);
      expect(ahead.n * size[ahead.unit]).toBeLessThanOrEqual(n);
      if (n < 59) expect([ahead.n, ahead.unit]).toEqual([n, 'day']);
    }
  }
});

it("goes by the person's own day, also over daylight saving", async () => {
  // 03:30 UTC on March 12, 2045 is still the evening of March 11 in Chicago, and clocks there go forward on March 12.
  const evening = clockInZone(() => new Date('2045-03-12T03:30:00Z'), 'America/Chicago');
  await mine(ana, evening).add({ name: 'Trip', day: '2045-03-12' });
  expect((await mine(ana, evening).list())[0]).toMatchObject({ when: 'until', n: 1, unit: 'day' });
  const tokyo = clockInZone(() => new Date('2045-03-12T03:30:00Z'), 'Asia/Tokyo');
  expect((await mine(ana, tokyo).list())[0]).toMatchObject({ when: 'today' });
  // 23 hours later by the clock is still one day later on the calendar.
  const after = clockInZone(() => new Date('2045-03-13T05:30:00Z'), 'America/Chicago');
  expect((await mine(ana, after).list())[0]).toMatchObject({ when: 'since', n: 1, unit: 'day' });
});

it('a day ahead that passes reads as time since, and stays', async () => {
  const { id } = await mine(ana).add({ name: '  Lake trip ', day: '2046-03-17' });
  expect(await mine(ana).list()).toMatchObject([{ id, name: 'Lake trip', when: 'until', n: 12, unit: 'day', just_me: true, mine: true, added_by: null, can_undo: false }]);
  expect(await mine(ana, clockOn('2046-03-17')).list()).toMatchObject([{ when: 'today', n: 0 }]);
  expect(await mine(ana, clockOn('2046-03-20')).list()).toMatchObject([{ when: 'since', n: 3, unit: 'day' }]);
});

it('lists today first, then ahead soonest first, then the past latest first', async () => {
  for (const [name, day] of [['old', '2040-01-01'], ['far', '2047-01-01'], ['now', TODAY], ['new', '2046-03-01'], ['near', '2046-03-09']] as const) await mine(ana).add({ name, day });
  expect((await mine(ana).list()).map((c) => c.name)).toEqual(['now', 'near', 'far', 'new', 'old']);
});

it('happened again today in one step, and undo gives the earlier day back', async () => {
  const { id } = await mine(ana).add({ name: 'Haircut', day: '2046-01-20' });
  expect(await mine(ana).again(id)).toMatchObject({ day: TODAY, when: 'today', can_undo: true });
  expect(await mine(ana).again(id)).toMatchObject({ day: TODAY, can_undo: true }); // a second tap loses nothing
  // Renaming it keeps the undo; the next day the undo is no longer offered.
  expect(await mine(ana).change(id, { name: 'Hair', day: TODAY })).toMatchObject({ name: 'Hair', can_undo: true });
  expect((await mine(ana, clockOn('2046-03-06')).list())[0]).toMatchObject({ n: 1, unit: 'day', can_undo: false });
  expect(await mine(ana).undoAgain(id)).toMatchObject({ day: '2046-01-20', when: 'since', n: 6, unit: 'week', can_undo: false });
  expect(await mine(ana).undoAgain(id)).toMatchObject({ day: '2046-01-20' }); // nothing left to undo
  // A day set by hand replaces it: there is nothing to undo.
  await mine(ana).again(id);
  expect(await mine(ana).change(id, { name: 'Hair', day: '2046-03-04' })).toMatchObject({ day: '2046-03-04', can_undo: false });
  expect(await mine(ana).undoAgain(id)).toMatchObject({ day: '2046-03-04' });
  const trip = await mine(ana).add({ name: 'Trip', day: '2046-04-01' });
  await expect(mine(ana).again(trip.id)).rejects.toMatchObject({ status: 400 });
});

it('refuses a missing name, a day that is not one, and more than it keeps', async () => {
  await expect(mine(ana).add({ name: '  ', day: TODAY })).rejects.toMatchObject({ status: 400 });
  for (const day of ['', '2045-02-29', '5 March', '0202-01-01', '2300-01-01']) await expect(mine(ana).add({ name: 'x', day }), day).rejects.toMatchObject({ status: 400 });
  for (let n = 0; n < MAX_DAY_COUNTERS; n += 1) await db.run("INSERT INTO day_counters (owner_id, name, day, created_at) VALUES (?, 'x', '2046-01-01', 'now')", [ana]);
  await expect(mine(ana).add({ name: 'one more', day: TODAY })).rejects.toMatchObject({ status: 400 });
  await mine(bob).add({ name: 'his own', day: TODAY });
});

it('is just for the person who made it until they share it; then every adult changes it and a kid looks', async () => {
  const { id } = await mine(ana).add({ name: 'Haircut', day: '2046-02-01' });
  expect([await mine(bob).list(), await mine(kid).list()]).toEqual([[], []]);
  for (const act of [() => mine(bob).again(id), () => mine(bob).undoAgain(id), () => mine(bob).remove(id), () => mine(bob).change(id, { name: 'Mine now', day: TODAY })]) await expect(act()).rejects.toMatchObject({ status: 404 });
  await mine(ana).change(id, { name: 'Haircut', day: '2046-02-01', just_me: false });
  expect((await mine(bob).view())).toMatchObject({ can_change: true, counters: [{ name: 'Haircut', mine: false, added_by: 'ana', just_me: false }] });
  expect((await mine(kid).view())).toMatchObject({ can_change: false, counters: [{ name: 'Haircut' }] });
  // Another adult changes it, but only its maker says who sees it.
  expect(await mine(bob).change(id, { name: 'Trim', day: '2046-02-02', just_me: true })).toMatchObject({ name: 'Trim', just_me: false });
  expect(await mine(bob).again(id)).toMatchObject({ when: 'today' });
  expect((await mine(ana).list())[0]).toMatchObject({ name: 'Trim', when: 'today', can_undo: true });
  await mine(bob).remove(id);
  expect(await mine(ana).list()).toEqual([]);
});

it('has a card on Home only once there is one to show', async () => {
  const front = home(db, bob, clock);
  let s = await front.summary();
  expect([s.cards.includes('counters'), s.choices.some((c) => c.key === 'counters'), s.counters]).toEqual([false, false, []]);
  await mine(ana).add({ name: 'Hers alone', day: TODAY });
  expect((await front.summary()).cards).not.toContain('counters');
  await mine(ana).add({ name: 'Beach trip', day: '2046-03-17', just_me: false });
  s = await front.summary();
  expect(s.cards).toContain('counters');
  expect(s.counters).toMatchObject([{ name: 'Beach trip', when: 'until', n: 12, unit: 'day' }]);
  s = await front.hideCards(['counters']);
  expect([s.cards.includes('counters'), s.choices.find((c) => c.key === 'counters')!.shown, s.counters]).toEqual([false, false, []]);
});

it('comes along in the download without what another adult kept to themselves, and back in once', async () => {
  await mine(ana).add({ name: 'Haircut', day: '2046-01-20' });
  await mine(ana).add({ name: 'Beach trip', day: '2046-06-01', just_me: false });
  await mine(bob).add({ name: 'A surprise', day: '2046-04-01' });
  const { files } = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  expect(files['day-counts.csv']).toContain('Haircut,2046-01-20,yes');
  expect(files['day-counts.csv']).toContain('Beach trip,2046-06-01,no');
  expect(files['day-counts.csv']).not.toContain('surprise');
  const other = memoryDb();
  await migrate(other);
  const cat = (await other.run("INSERT INTO users (username, password_hash, created_at) VALUES ('cat', 'x', 'now')")).lastId;
  for (const [fresh, already] of [[2, 0], [0, 2]]) {
    const report = await bringInDownload(other, cat, files, ['daycounts'], clock);
    expect(report.kinds.find((k) => k.key === 'daycounts')).toMatchObject({ fresh, already });
  }
  expect((await dayCounters(other, cat, clock).list()).map((c) => [c.name, c.day, c.just_me])).toEqual([['Beach trip', '2046-06-01', false], ['Haircut', '2046-01-20', true]]);
});

it('is part of the unlock; after the trial "again today" and its undo still work', () => {
  const ended = accessNow({ trial_started: '2046-01-01T00:00:00Z', unlocked: false }, new Date('2046-03-05T00:00:00Z'));
  expect([decide(ended, 'GET', '/api/day-counters'), decide(ended, 'POST', '/api/day-counters', {}), decide(ended, 'PUT', '/api/day-counters/3', {})]).toEqual(['go', 'read_only', 'read_only']);
  expect([decide(ended, 'POST', '/api/day-counters/3/again', {}), decide(ended, 'DELETE', '/api/day-counters/3/again')]).toEqual(['go', 'go']);
});
