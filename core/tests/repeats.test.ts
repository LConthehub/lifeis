/** Events that come round every week, every two weeks or every month: one event, on each day it falls. */
import { beforeEach, expect, it } from 'vitest';
import { busyBlocks } from '../src/busy.ts';
import { calendar } from '../src/calendar.ts';
import { callTool, type Live, type SectionId } from '../src/connector.ts';
import type { Db } from '../src/db.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { occurrences } from '../src/repeats.ts';
import { search } from '../src/search.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
// 2046-03-05 is a Monday.
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 10, 0, 0)), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

async function connection(owner: number, ticks: { edit?: boolean; remove?: boolean; add?: boolean } = {}): Promise<Live> {
  const sections: SectionId[] = ['calendar'];
  const made = await db.run(
    `INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, may_edit, may_remove, access_hash, refresh_hash, created_at) VALUES (?, 'c1', 'Claude', 'Claude', 'calendar', ?, ?, ?, 'a', 'b', 'now')`,
    [owner, ticks.add ? 1 : 0, ticks.edit ? 1 : 0, ticks.remove ? 1 : 0]);
  return { id: made.lastId, owner, name: 'Claude', sections, may_add: ticks.add === true, may_edit: ticks.edit === true, may_remove: ticks.remove === true };
}

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
});

it('works out each day one comes round', () => {
  expect(occurrences('2046-03-06', 'weekly', null, '2046-03-01', '2046-03-31')).toEqual(['2046-03-06', '2046-03-13', '2046-03-20', '2046-03-27']);
  // A stretch that starts long after the first day picks up on the right weekday.
  expect(occurrences('2046-03-06', 'weekly', null, '2047-01-01', '2047-01-14')).toEqual(['2047-01-01', '2047-01-08']);
  expect(occurrences('2046-03-06', 'two_weeks', null, '2046-03-07', '2046-04-10')).toEqual(['2046-03-20', '2046-04-03']);
  expect(occurrences('2046-03-06', 'weekly', '2046-03-20', '2046-03-01', '2046-04-30')).toEqual(['2046-03-06', '2046-03-13', '2046-03-20']);
  // Monthly keeps its day of the month. The 31st falls on the last day of a shorter month.
  expect(occurrences('2046-01-31', 'monthly', null, '2046-01-01', '2046-05-31')).toEqual(['2046-01-31', '2046-02-28', '2046-03-31', '2046-04-30', '2046-05-31']);
  expect(occurrences('2048-01-31', 'monthly', null, '2048-02-01', '2048-02-29')).toEqual(['2048-02-29']);
  expect(occurrences('2046-03-15', 'monthly', null, '2046-12-01', '2047-02-28')).toEqual(['2046-12-15', '2047-01-15', '2047-02-15']);
  // Nothing before it starts, and nothing after it ends.
  expect(occurrences('2046-03-06', 'weekly', null, '2046-02-01', '2046-03-05')).toEqual([]);
  expect(occurrences('2046-03-06', 'monthly', '2046-04-01', '2046-04-02', '2046-12-31')).toEqual([]);
});

it('shows a weekly event on each day it falls, as one event', async () => {
  const cal = calendar(db, ana, clock);
  const piano = await cal.createEvent({ title: 'Piano lesson', day: '2046-03-06', time: '16:00', note: 'Bring the blue book', repeats: 'weekly' });
  expect(piano).toMatchObject({ repeats: 'weekly', repeat_until: null });
  const month = (await cal.between('2046-03-01', 31)).filter((e) => e.kind === 'event');
  expect(month.map((e) => [e.day, e.time, e.title, e.id, e.repeats, e.detail])).toEqual(
    ['2046-03-06', '2046-03-13', '2046-03-20', '2046-03-27'].map((day) => [day, '16:00', 'Piano lesson', piano.id, 'weekly', 'Bring the blue book']));
  expect((await cal.events('2046-03-10', 14)).map((e) => [e.day, e.repeats])).toEqual([['2046-03-13', 'weekly'], ['2046-03-20', 'weekly']]);
  // It is busy each time, and search says how it comes round.
  expect((await busyBlocks(db, ana, '2046-03-12')).find((d) => d.day === '2046-03-13')!.busy.length).toBe(1);
  expect((await search(db, ana, 'piano')).find((r) => r.kind === 'event')).toMatchObject({ detail: 'Every week, from 2046-03-06' });

  // A change that does not say how it repeats leaves that as it was. Saying null makes it once.
  const renamed = await cal.updateEvent(piano.id, { title: 'Piano', day: '2046-03-06', time: '16:30' });
  expect(renamed).toMatchObject({ title: 'Piano', repeats: 'weekly' });
  const ending = await cal.updateEvent(piano.id, { title: 'Piano', day: '2046-03-06', repeats: 'two_weeks', repeat_until: '2046-04-03' });
  expect((await cal.between('2046-03-01', 62)).filter((e) => e.kind === 'event').map((e) => e.day)).toEqual(['2046-03-06', '2046-03-20', '2046-04-03']);
  expect(ending.repeat_until).toBe('2046-04-03');
  // Moving one time moves every time, and the day it stops with it.
  const moved = await cal.moveEvent(piano.id, '2046-03-20', '2046-03-21');
  expect([moved.day, moved.repeat_until]).toEqual(['2046-03-07', '2046-04-04']);
  const once = await cal.updateEvent(piano.id, { title: 'Piano', day: '2046-03-07', repeats: null });
  expect([once.repeats, once.repeat_until]).toEqual([null, null]);
  expect((await cal.between('2046-03-01', 31)).filter((e) => e.kind === 'event').map((e) => e.day)).toEqual(['2046-03-07']);
});

it('says no to a repeat that makes no sense', async () => {
  const cal = calendar(db, ana, clock);
  await expect(cal.createEvent({ title: 'Trash day', day: '2046-03-06', repeats: 'daily' })).rejects.toEqual(problem(400));
  await expect(cal.createEvent({ title: 'Trash day', day: '2046-03-06', repeats: 'weekly', yearly: true })).rejects.toEqual(problem(400));
  await expect(cal.createEvent({ title: 'Trash day', day: '2046-03-06', end_day: '2046-03-07', repeats: 'weekly' })).rejects.toEqual(problem(400));
  await expect(cal.createEvent({ title: 'Trash day', day: '2046-03-06', repeats: 'weekly', repeat_until: '2046-03-01' })).rejects.toEqual(problem(400));
  // The day it stops means nothing for one that is on once.
  expect(await cal.createEvent({ title: 'Dentist', day: '2046-03-06', repeat_until: '2046-04-01' })).toMatchObject({ repeats: null, repeat_until: null });
});

it('goes out in the full download and comes back repeating', async () => {
  const cal = calendar(db, ana, clock);
  await cal.createEvent({ title: 'Rent is due', day: '2046-01-31', repeats: 'monthly', repeat_until: '2046-12-31' });
  const { files } = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  expect(String(files['events.csv'])).toContain('Every month');
  await db.run('DELETE FROM events');
  await bringInDownload(db, ana, files, ['events'], clock);
  expect((await cal.events('2046-02-01', 60)).map((e) => [e.title, e.day, e.repeats])).toEqual([['Rent is due', '2046-02-28', 'monthly'], ['Rent is due', '2046-03-31', 'monthly']]);
  expect((await cal.events('2047-01-01', 60))).toEqual([]);
});

it('lets an AI app add one that repeats, tells it which events repeat, and brings a removed one back whole', async () => {
  const live = await connection(ana, { add: true, edit: true, remove: true });
  const call = (tool: string, args: Record<string, unknown> = {}) => callTool(db, clock, live, tool, args);
  expect(await call('add_event', { title: 'Trash day', day: '2046-03-06', repeats: 'weekly', repeat_until: '2046-03-20', note: 'Bins to the curb' }))
    .toMatch(/^Added to the calendar: Trash day, 2046-03-06, every week until 2046-03-20\./);
  await expect(call('add_event', { title: 'Yoga', day: '2046-03-07', repeats: 'daily' })).rejects.toEqual(problem(400));
  const read = JSON.parse(await call('get_calendar', { days: 31 })) as { calendar: { id: number; day: string; title: string; repeats?: string }[] };
  const trash = read.calendar.filter((e) => e.title === 'Trash day');
  expect(trash.map((e) => [e.day, e.repeats])).toEqual([['2046-03-06', 'Every week'], ['2046-03-13', 'Every week'], ['2046-03-20', 'Every week']]);
  expect(new Set(trash.map((e) => e.id)).size).toBe(1);
  // The note is the person's to read, never an AI app's.
  expect(JSON.stringify(read)).not.toContain('curb');

  // Changing its title keeps it repeating. Removing it takes every time, and bringing it back restores every time.
  await call('change_event', { id: trash[0]!.id, title: 'Trash and recycling' });
  expect((await calendar(db, ana, clock).events('2046-03-06', 15)).map((e) => [e.title, e.repeats])).toEqual(Array(3).fill(['Trash and recycling', 'weekly']));
  await call('remove_events', { ids: [trash[0]!.id] });
  expect(await calendar(db, ana, clock).events('2046-03-06', 15)).toEqual([]);
  const gone = JSON.parse(await call('get_trash')) as { trash: { id: number }[] };
  await call('bring_back', { ids: gone.trash.map((t) => t.id) });
  expect((await calendar(db, ana, clock).events('2046-03-06', 15)).map((e) => [e.day, e.repeats, e.note?.includes('curb')])).toEqual(
    [['2046-03-06', 'weekly', true], ['2046-03-13', 'weekly', true], ['2046-03-20', 'weekly', true]]);
});
