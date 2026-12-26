/** Meters: use between readings at uneven gaps, readings that don't follow on, the rule for a jump, and who has them. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { dontForget } from '../src/dontForget.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { features } from '../src/features.ts';
import { barsOf, inDialOrder, lookAtUse, meters, stretchesOf, type Reading } from '../src/meters.ts';
import { migrate } from '../src/migrations.ts';
import { addDays } from '../src/small.ts';
import { bringBack, copyBefore, file } from '../src/trash.ts';
import { countQueries } from './countQueries.ts';
import { memoryDb } from './memoryDb.ts';

let today = '2046-03-05';
const clock = Object.assign(() => new Date(`${today}T10:00:00`), { today: () => today });
let db: Db;
let ana: number;
let bob: number;
const mine = (who = ana) => meters(db, who, clock);

beforeEach(async () => {
  today = '2046-03-05';
  db = memoryDb();
  await migrate(db);
  ana = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
  bob = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('bob', 'x', 'now')")).lastId;
});

/** Readings from [day, number] pairs. */
const dial = (...list: [string, number, Partial<Reading>?][]): Reading[] => list.map(([day, value, more], i) => ({ id: i + 1, day, value, restart: null, top: null, ...more }));
/** Readings every `gap` days up to `last`, from the use per day of each gap, oldest first. */
function every(gap: number, last: string, uses: number[], start = 1000): Reading[] {
  let value = start;
  const first = addDays(last, -gap * uses.length);
  return [first, ...uses.map((_, i) => addDays(first, gap * (i + 1)))].map((day, i) => ({ id: i + 1, day, value: (value = i === 0 ? start : value + uses[i - 1]! * gap), restart: null, top: null }));
}
const water = async () => (await mine().create({ kind: 'water', name: 'Water', unit: 'gal' })).id;
const put = async (id: number, list: Reading[]) => { for (const r of list) expect((await mine().log(id, { day: r.day, value: r.value })).saved).toBe(true); };

describe('use between readings', () => {
  it('is the difference spread over the days between, however uneven they are', () => {
    expect(stretchesOf(dial(['2046-01-01', 100], ['2046-01-03', 120], ['2046-02-02', 420]))).toEqual([
      { from: '2046-01-01', to: '2046-01-03', days: 2, amount: 20 }, { from: '2046-01-03', to: '2046-02-02', days: 30, amount: 300 }]);
    expect(stretchesOf(dial(['2046-01-01', 100]))).toEqual([]);
    expect(stretchesOf([])).toEqual([]);
  });

  it('keeps decimals clean', () => {
    expect(stretchesOf(dial(['2046-01-01', 0.1], ['2046-01-02', 0.3], ['2046-01-03', 0.7])).map((s) => s.amount)).toEqual([0.2, 0.4]);
  });

  it('counts calendar days across a change of clocks, and across a leap day', () => {
    // Clocks go forward on Mar 11, 2046 and back on Nov 4 in the United States.
    expect(stretchesOf(dial(['2046-03-10', 0], ['2046-03-12', 20], ['2046-11-03', 30], ['2046-11-05', 40])).map((s) => s.days)).toEqual([2, 236, 2]);
    expect(stretchesOf(dial(['2048-02-28', 0], ['2048-03-01', 20]))[0]!.days).toBe(2);
  });

  it('puts two on one day in the order of the dial, and never divides by no days', () => {
    const list = dial(['2046-01-01', 100], ['2046-01-05', 160], ['2046-01-05', 140], ['2046-01-06', 170]);
    expect(inDialOrder(list).map((r) => r.value)).toEqual([100, 140, 160, 170]);
    expect(stretchesOf(list).map((s) => [s.days, s.amount])).toEqual([[4, 60], [1, 10]]);
  });

  it('is never below zero: a lower reading nobody explained has no use at all', () => {
    expect(stretchesOf(dial(['2046-01-01', 500], ['2046-01-05', 50], ['2046-01-10', 80])).map((s) => s.amount)).toEqual([null, 30]);
  });

  it('adds up a dial that rolled over, and starts again at a new meter', () => {
    expect(stretchesOf(dial(['2046-01-01', 99_950], ['2046-01-05', 50, { restart: 'rolled', top: 100_000 }]))[0]!.amount).toBe(100);
    expect(stretchesOf(dial(['2046-01-01', 5000], ['2046-01-05', 7, { restart: 'replaced' }], ['2046-01-10', 57])).map((s) => s.amount)).toEqual([null, 50]);
    // The old meter's last number and the new one's first, on the day it was changed: nothing is lost.
    expect(stretchesOf(dial(['2046-01-01', 5000], ['2046-01-05', 5040], ['2046-01-05', 0, { restart: 'replaced' }], ['2046-01-10', 50])).map((s) => s.amount)).toEqual([40, 50]);
  });

  it('draws at most a year, and few enough bars for a phone', () => {
    const daily = barsOf(stretchesOf(every(1, '2046-03-05', Array(800).fill(10))));
    expect(daily.length).toBeLessThanOrEqual(27);
    expect(daily.every((b) => Math.abs(b.per_day - 10) < 1e-9)).toBe(true);
    expect(barsOf(stretchesOf(every(1, '2046-03-05', Array(20).fill(10))))).toHaveLength(20);
    expect(barsOf(stretchesOf(every(30, '2046-03-05', Array(30).fill(10)))).length).toBeLessThanOrEqual(13);
  });
});

describe('a jump', () => {
  const jump = (list: Reading[], unit = 'gal', kind: 'water' | 'power' | 'gas' = 'water') => lookAtUse(kind, unit, list).jump;

  it('says how much a day now, how much is usual, and since when', () => {
    const weekly = every(7, '2046-03-05', [180, 175, 190, 182, 178, 185, 320, 330]);
    expect(jump(weekly)).toEqual({ since: '2046-02-19', per_day: 325, usual: 182, season: false });
  });

  it('is not said before there is enough history', () => {
    expect(jump(every(7, '2046-03-05', [180, 180, 400]))).toBeNull();
    expect(jump(every(7, '2046-03-05', [180, 180, 180, 400]))).toBeNull(); // three stretches, but only 21 days
    expect(jump(every(7, '2046-03-05', [180, 180, 180, 180, 400]))).not.toBeNull();
    expect(jump(every(30, '2046-03-05', [180, 180, 400]))).toBeNull();
    expect(jump(every(30, '2046-03-05', [180, 180, 180, 400]))).not.toBeNull();
    expect(jump(dial(['2046-01-01', 100]))).toBeNull();
  });

  it('compares use per day, never raw differences', () => {
    // Five weeks between readings after weekly ones: five times the difference, the same use.
    const list = every(7, '2046-01-29', Array(8).fill(180));
    list.push({ id: 99, day: '2046-03-05', value: list.at(-1)!.value + 180 * 35, restart: null, top: null });
    expect(jump(list)).toBeNull();
  });

  it('is not moved by one odd reading, before or among daily ones', () => {
    // One monthly reading typed too high makes one long and one short month: neither moves the usual.
    const monthly = every(30, '2046-03-05', [180, 180, 180, 180, 180]);
    monthly[3]!.value += 3000;
    expect(lookAtUse('water', 'gal', monthly)).toMatchObject({ usual: 180, jump: null });
    // One day of laundry in a daily log.
    expect(jump(every(1, '2046-03-05', [...Array(60).fill(180), 500]))).toBeNull();
    // An odd week long ago doesn't hide a real jump now.
    expect(jump(every(7, '2046-03-05', [180, 180, 900, 180, 180, 180, 400]))).toMatchObject({ usual: 180, since: '2046-02-26' });
  });

  it('finds the day it began in a daily log', () => {
    expect(jump(every(1, '2046-03-05', [...Array(60).fill(180), ...Array(10).fill(400)]))).toMatchObject({ since: '2046-02-23', per_day: 400, usual: 180 });
  });

  it('does not cry wolf on tiny amounts, or on the steps of a coarse dial', () => {
    expect(jump(every(7, '2046-03-05', [5, 5, 5, 5, 5, 15]))).toBeNull();
    expect(jump(every(7, '2046-03-05', [1, 1, 1, 1, 1, 3]), 'kwh', 'power')).toBeNull();
    expect(jump(every(30, '2046-03-05', [0.1, 0.1, 0.1, 0.1, 0.35]), 'therm', 'gas')).toBeNull();
    expect(jump(every(30, '2046-03-05', [0.4, 0.4, 0.4, 0.4, 0.8]), 'therm', 'gas')).not.toBeNull();
    // A dial that counts hundreds of cubic feet reads 0, 1, 0, 1, 0, 1 for someone using little.
    expect(jump(dial(['2046-01-01', 10], ['2046-01-08', 10], ['2046-01-15', 11], ['2046-01-22', 11], ['2046-01-29', 12], ['2046-02-05', 12], ['2046-02-12', 13]), 'ccf')).toBeNull();
  });

  it('uses the same time last year when it is there', () => {
    // Fourteen months of gas: low all summer, high in winter. This winter is like the last one.
    const months = [2.6, 2.8, 2.7, 1.5, 0.7, 0.4, 0.4, 0.4, 0.4, 0.5, 0.6, 0.7, 2.7];
    expect(lookAtUse('gas', 'therm', every(30, '2046-02-05', months, 10))).toMatchObject({ season: true, jump: null });
    // Without last year it does stand out, and a winter well past last year's still does.
    expect(jump(every(30, '2046-02-05', months.slice(5), 10), 'therm', 'gas')).toMatchObject({ season: false });
    expect(jump(every(30, '2046-02-05', [...months.slice(0, -1), 5], 10), 'therm', 'gas')).toMatchObject({ season: true });
  });

  it('is not said again because last year was lower, when the last months were like this', () => {
    expect(jump(every(30, '2046-02-05', [...Array(8).fill(10), ...Array(7).fill(20)]), 'kwh', 'power')).toBeNull();
  });

  it('goes when use settles, and when the new level has become the usual', () => {
    const before = [180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180, 180];
    expect(jump(every(7, '2046-03-05', [...before, 400, 400, 180]))).toBeNull();
    expect(jump(every(7, '2046-03-05', [...before, 400, 400, 400, 400, 400]))).toMatchObject({ usual: 180 });
    expect(jump(every(7, '2046-03-05', [...before, ...Array(9).fill(400)]))).toBeNull();
  });

  it('says nothing after a very long gap, or when the last reading is not explained', () => {
    const list = every(7, '2045-06-05', Array(8).fill(180));
    list.push({ id: 99, day: '2046-03-05', value: list.at(-1)!.value + 400 * 273, restart: null, top: null });
    expect(lookAtUse('water', 'gal', list)).toMatchObject({ latest: { days: 273, per_day: 400 }, jump: null });
    list.push({ id: 100, day: '2046-03-12', value: 5, restart: null, top: null });
    expect(lookAtUse('water', 'gal', list)).toEqual({ latest: null, usual: null, season: false, jump: null });
  });
});

describe('logging', () => {
  it('fits a late reading in where its day falls, and follows a correction and a removal', async () => {
    const id = await water();
    await put(id, dial(['2046-02-01', 1000], ['2046-02-21', 5000]));
    const late = (await mine().log(id, { day: '2046-02-11', value: 2000 })).meter;
    expect(late.readings.map((r) => [r.day, r.use, r.per_day])).toEqual([['2046-02-21', 3000, 300], ['2046-02-11', 1000, 100], ['2046-02-01', null, null]]);
    expect(late.last).toMatchObject({ day: '2046-02-21', value: 5000 });
    const fixed = (await mine().changeReading(late.readings[1]!.id, { day: '2046-02-06', value: 3000 })).meter;
    expect(fixed.readings.map((r) => [r.day, r.per_day])).toEqual([['2046-02-21', 2000 / 15], ['2046-02-06', 400], ['2046-02-01', null]]);
    const removed = await mine().removeReading(fixed.readings[1]!.id);
    expect(removed.readings.map((r) => r.per_day)).toEqual([200, null]);
    expect(await mine().removeReading(removed.readings[0]!.id)).toMatchObject({ last: { value: 1000 }, latest: null, usual: null, jump: null, bars: [] });
  });

  it('fills today in, and refuses what is not a reading', async () => {
    const id = await water();
    expect((await mine().log(id, { value: 12.5 })).meter.last).toMatchObject({ day: today, value: 12.5 });
    for (const bad of [{ value: -1 }, { value: Number.NaN }, { value: 5, day: '2046-03-06' }, { value: 5, day: '2046-02-30' }, { value: 5, happened: 'gremlins' }]) {
      await expect(mine().log(id, bad)).rejects.toMatchObject({ status: 400 });
    }
    // Save pressed twice keeps one.
    expect((await mine().log(id, { value: 12.5 })).meter.reading_count).toBe(1);
  });

  it('asks what happened when the number is lower, and saves nothing until it is said', async () => {
    const id = await water();
    await put(id, dial(['2046-02-01', 99_950]));
    const asked = await mine().log(id, { day: '2046-02-11', value: 50 });
    expect(asked).toMatchObject({ saved: false, question: { why: 'lower', day: '2046-02-01', value: 99_950, same_day: false, earlier: false, highest: 99_999 }, meter: { reading_count: 1 } });
    await expect(mine().log(id, { day: '2046-02-11', value: 50, happened: 'rolled', highest: 9999 })).rejects.toMatchObject({ status: 400 });
    // "Read earlier that day" is no answer when it is not the same day.
    expect((await mine().log(id, { day: '2046-02-11', value: 50, happened: 'earlier' })).saved).toBe(false);
    const rolled = await mine().log(id, { day: '2046-02-11', value: 50, happened: 'rolled' });
    expect(rolled.meter.readings[0]).toMatchObject({ use: 100, per_day: 10, restart: 'rolled', highest: 99_999, ask: null });
    // Correcting it keeps what was said; correcting it past the one before makes it an ordinary reading.
    const same = await mine().changeReading(rolled.meter.readings[0]!.id, { day: '2046-02-11', value: 150 });
    expect(same.meter.readings[0]).toMatchObject({ use: 200, restart: 'rolled' });
    expect((await mine().changeReading(rolled.meter.readings[0]!.id, { day: '2046-02-11', value: 99_990 })).meter.readings[0]).toMatchObject({ use: 40, restart: null });
  });

  it('starts over at a new meter, and takes that back', async () => {
    const id = await water();
    await put(id, dial(['2046-02-01', 5000]));
    const { meter } = await mine().log(id, { day: '2046-02-11', value: 30, happened: 'replaced' });
    expect(meter.readings[0]).toMatchObject({ use: null, per_day: null, restart: 'replaced', ask: null });
    const next = (await mine().log(id, { day: '2046-02-21', value: 130 })).meter;
    expect(next.readings[0]).toMatchObject({ use: 100, per_day: 10 });
    expect(next.bars).toEqual([{ from: '2046-02-11', to: '2046-02-21', days: 10, amount: 100, per_day: 10 }]);
    expect((await mine().changeReading(meter.readings[0]!.id, { day: '2046-02-11', value: 30, happened: 'none' })).question).toMatchObject({ why: 'lower' });
    // Removing the first reading of the new meter leaves the next one to say it, so the gap is never counted as use.
    const after = await mine().removeReading(meter.readings[0]!.id);
    expect(after.readings[0]).toMatchObject({ value: 130, restart: 'replaced', use: null });
  });

  it('asks about a late reading that is higher than the one after it', async () => {
    const id = await water();
    await put(id, dial(['2046-02-01', 1000], ['2046-02-21', 1400]));
    expect(await mine().log(id, { day: '2046-02-11', value: 9900 })).toMatchObject({ saved: false, question: { why: 'higher', day: '2046-02-21', value: 1400, highest: 9999 } });
    const { meter } = await mine().log(id, { day: '2046-02-11', value: 9900, happened: 'rolled' });
    expect(meter.readings.map((r) => [r.value, r.use, r.restart])).toEqual([[1400, 1500, 'rolled'], [9900, 8900, null], [1000, null, null]]);
  });

  it('moves the mark back when a late reading is the first from the new meter', async () => {
    const id = await water();
    await put(id, dial(['2046-02-01', 5000]));
    await mine().log(id, { day: '2046-02-21', value: 300, happened: 'replaced' });
    const { meter } = await mine().log(id, { day: '2046-02-11', value: 100, happened: 'replaced' });
    expect(meter.readings.map((r) => [r.value, r.use, r.restart])).toEqual([[300, 200, null], [100, null, 'replaced'], [5000, null, null]]);
  });

  it('keeps two on one day, and asks when the second is lower', async () => {
    const id = await water();
    await put(id, dial(['2046-02-01', 1000], ['2046-02-11', 1200], ['2046-02-11', 1250]));
    expect((await mine().get(id)).readings[0]).toMatchObject({ value: 1250, use: 50, days: 0, per_day: null });
    expect((await mine().get(id)).bars).toEqual([{ from: '2046-02-01', to: '2046-02-11', days: 10, amount: 250, per_day: 25 }]);
    const asked = await mine().log(id, { day: '2046-02-11', value: 1100 });
    expect(asked).toMatchObject({ saved: false, question: { why: 'lower', value: 1250, same_day: true, earlier: true } });
    const { meter } = await mine().log(id, { day: '2046-02-11', value: 1100, happened: 'earlier' });
    expect(meter.readings.map((r) => r.value)).toEqual([1250, 1200, 1100, 1000]);
    // Fixing the earlier one of the day asks nothing.
    expect((await mine().changeReading(meter.readings[2]!.id, { day: '2046-02-11', value: 1110 })).saved).toBe(true);
    // One lower than the day before too can't just have been read earlier.
    expect((await mine().log(id, { day: '2046-02-11', value: 900 })).question).toMatchObject({ same_day: true, earlier: false });
  });

  it('asks on the page when a removal leaves a lower reading unexplained, and takes the answer there', async () => {
    const id = await water();
    await put(id, dial(['2046-02-01', 1000], ['2046-02-11', 1200]));
    // As an older copy or a download could leave it.
    await db.run("INSERT INTO meter_readings (meter_id, day, value, created_at) VALUES (?, '2046-02-21', 40, 'now')", [id]);
    const page = await mine().get(id);
    expect(page).toMatchObject({ asks: 1, latest: null });
    expect(page.readings[0]).toMatchObject({ use: null, ask: { why: 'lower', value: 1200 } });
    const { meter } = await mine().changeReading(page.readings[0]!.id, { day: '2046-02-21', value: 40, happened: 'replaced' });
    expect(meter).toMatchObject({ asks: 0 });
  });
});

describe('the household', () => {
  it('shares its meters between adults, and says plainly what is wrong', async () => {
    const id = await water();
    await meters(db, bob, clock).log(id, { value: 100 });
    expect((await mine().list())[0]).toMatchObject({ name: 'Water', unit: 'gal', last: { value: 100 }, reading_count: 1 });
    expect(await meters(db, bob, clock).update(id, { kind: 'water', name: 'Garden', unit: 'ccf' })).toMatchObject({ name: 'Garden', unit: 'ccf', last: { value: 100 } });
    for (const bad of [{ kind: 'water', name: ' ', unit: 'gal' }, { kind: 'steam', name: 'x', unit: 'gal' }, { kind: 'power', name: 'x', unit: 'gal' }]) await expect(mine().create(bad)).rejects.toMatchObject({ status: 400 });
    await expect(mine().get(77)).rejects.toMatchObject({ status: 404 });
    // A sign-in no adult made has only its own.
    const stray = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('stray', 'x', 'kid', 'now')")).lastId;
    await expect(meters(db, stray, clock).get(id)).rejects.toMatchObject({ status: 404 });
    await meters(db, bob, clock).remove(id);
    expect(await mine().list()).toEqual([]);
  });

  it('puts one quiet line on the front page, which goes when it is seen, for that person only', async () => {
    const id = await water();
    await put(id, every(7, today, [180, 180, 180, 180, 180, 320]));
    const lines = () => dontForget(db, ana, clock).lines();
    expect(await lines()).toEqual([{ key: `meter-${id}`, name: 'Water', note: 'about 320 gallons a day since Feb 26, usually 180', text: 'Water: about 320 gallons a day since Feb 26, usually 180', to: `/manual/meters/${id}`, job_id: null }]);
    expect(await dontForget(db, ana, clock).push(`meter-${id}`, 'later')).toEqual([]);
    await db.run('DELETE FROM dont_forget_hidden');
    expect(await dontForget(db, ana, clock).push(`meter-${id}`, 'notnow')).toEqual([]);
    expect((await mine().get(id)).jump).toMatchObject({ since: '2046-02-26', seen: true });
    expect((await meters(db, bob, clock).get(id)).jump).toMatchObject({ seen: false });
    expect(await dontForget(db, bob, clock).lines()).toHaveLength(1);
    // Still high next week, and past the 30 days other lines come back after: the same jump, already seen.
    let value = (await mine().get(id)).last!.value;
    today = '2046-03-12'; await mine().log(id, { value: value += 7 * 320 });
    expect([(await mine().get(id)).jump?.seen, await lines()]).toEqual([true, []]);
    // It settles, then jumps again: that is news.
    today = '2046-03-19'; await mine().log(id, { value: value += 7 * 180 });
    expect((await mine().get(id)).jump).toBeNull();
    today = '2046-03-26'; await mine().log(id, { value: value += 7 * 500 });
    expect(await lines()).toEqual([expect.objectContaining({ note: 'about 500 gallons a day since Mar 19, usually 180' })]);
    // Months without a reading: no longer news.
    today = '2046-06-26';
    expect(await lines()).toEqual([]);
  });

  it('asks the database one thing for the front page however many meters there are, and nothing shows with the House Manual off', async () => {
    const counted = countQueries(db as never);
    const cost = async () => { counted.reset(); await dontForget(counted as unknown as Db, ana, clock).lines(); return counted.count(); };
    const none = await cost();
    for (let n = 0; n < 5; n++) await put(await water(), every(7, today, [180, 180, 180, 180, 180, 320]));
    expect(await cost()).toBe(none);
    expect(await dontForget(db, ana, clock).lines()).toHaveLength(3);
    await db.run('UPDATE users SET in_charge = 1 WHERE id = ?', [ana]);
    await features(db, ana).save(['manual']);
    expect(await dontForget(db, ana, clock).lines()).toEqual([]);
  });

  it('comes back whole from the trash', async () => {
    const id = await water();
    await put(id, dial(['2046-02-01', 1000], ['2046-02-11', 1200]));
    await mine().seen(id);
    const copy = await copyBefore(db, 'meters', [id]);
    await mine().remove(id);
    const entry = await file(db, ana, 'Meters', 'Water', copy, clock());
    await bringBack(db, ana, entry!);
    expect((await mine().get(id)).readings.map((r) => r.value)).toEqual([1200, 1000]);
  });

  it('is in Download everything, and comes back in once', async () => {
    const id = await water();
    await put(id, dial(['2046-01-01', 99_950.5]));
    await mine().log(id, { day: '2046-01-11', value: 50, happened: 'rolled' });
    await mine().log(id, { day: '2046-01-21', value: 5, happened: 'replaced' });
    await mine().create({ kind: 'gas', name: 'Gas', unit: 'therm' });
    const files = (await splitDownload((await exportEverything(db, bob, clock)).bytes)).files;
    expect(files['meters.csv']).toContain('Water,water,gal,2046-01-11,50,started over,99999');
    expect(files['meters.csv']).toContain('Water,water,gal,2046-01-21,5,new meter,');
    expect(files['README.txt']).toContain('meters.csv');
    const page = await mine().get(id);
    const again = await bringInDownload(db, bob, files, ['meters'], clock);
    expect(again.kinds[0]).toMatchObject({ found: 2, fresh: 0, already: 2 });
    expect((await mine().get(id)).readings).toHaveLength(3);
    const fresh = memoryDb();
    await migrate(fresh);
    const cat = (await fresh.run("INSERT INTO users (username, password_hash, created_at) VALUES ('cat', 'x', 'now')")).lastId;
    expect((await bringInDownload(fresh, cat, files, ['meters'], clock)).kinds[0]).toMatchObject({ found: 2, fresh: 2, already: 0 });
    const there = await meters(fresh, cat, clock).list();
    expect(there.map((m) => m.name)).toEqual(['Water', 'Gas']);
    expect((await meters(fresh, cat, clock).get(there[0]!.id)).readings.map((r) => [r.value, r.use, r.restart])).toEqual(page.readings.map((r) => [r.value, r.use, r.restart]));
  });
});
