/** The TV screen's copy: what a shared screen may show, and nothing marked just for one person. */
import { beforeEach, expect, it } from 'vitest';
import { calendar } from '../src/calendar.ts';
import type { Db } from '../src/db.ts';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { tvSnapshot } from '../src/tvScreen.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 10, 0, 0)), { today: () => '2046-03-05' });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = (await db.run("INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES ('ana', 'x', 1, 1, 'now')")).lastId;
});

it('has the week and the open groceries, with times and no notes', async () => {
  await calendar(db, ana, clock).createEvent({ title: 'Dentist', day: '2046-03-06', time: '09:30', note: 'Bring the insurance card' });
  await kitchen(db, ana, clock).addGrocery({ label: 'Milk' });
  const s = await tvSnapshot(db, ana, clock);
  expect(s.today).toBe('2046-03-05');
  expect(s.lines).toEqual([expect.objectContaining({ title: 'Dentist', day: '2046-03-06', time: '09:30', detail: null })]);
  expect(s.groceries.map((g) => g.label)).toEqual(['Milk']);
  expect(JSON.stringify(s)).not.toContain('insurance');
});

it('leaves out an event marked just for the person, even for the person', async () => {
  await calendar(db, ana, clock).createEvent({ title: 'Surprise party', day: '2046-03-07', just_me: true });
  await calendar(db, ana, clock).createEvent({ title: 'Soccer', day: '2046-03-07' });
  const s = await tvSnapshot(db, ana, clock);
  expect(s.lines.map((l) => l.title)).toEqual(['Soccer']);
});

it('leaves out checked-off groceries and anything past the week', async () => {
  const k = kitchen(db, ana, clock);
  await k.addGrocery({ label: 'Eggs' });
  const [eggs] = await k.listGrocery();
  await k.tickGrocery(eggs!.id, { done: true });
  await calendar(db, ana, clock).createEvent({ title: 'Later', day: '2046-03-20' });
  const s = await tvSnapshot(db, ana, clock);
  expect(s.groceries).toEqual([]);
  expect(s.lines).toEqual([]);
});
