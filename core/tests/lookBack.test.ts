/** Look back: one past day, this date in earlier years, and a year in review. All read from what is already kept. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { jottings } from '../src/jottings.ts';
import { lookBack } from '../src/lookBack.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
let ben: number;
const TODAY = '2046-03-05';
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 10, 0, 0)), { today: () => TODAY });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const person = async (name: string) => (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
const said = (lines: { kind: string; title: string }[]) => lines.map((l) => `${l.kind}: ${l.title}`);

/** A household with a year behind it: a meal, a plan, project work, upkeep, a new thing and a jotting on 2045-03-05. */
async function aYearAgo() {
  const soup = (await db.run("INSERT INTO recipes (owner_id, title, created_at, updated_at) VALUES (?, 'Lentil soup', '2045-01-02T08:00:00+00:00', 'now')", [ana])).lastId;
  const meal = (await db.run("INSERT INTO meal_plan (owner_id, day, meal, recipe_id, cooked_on, created_at) VALUES (?, '2045-03-05', 'dinner', ?, '2045-03-05', 'now')", [ana, soup])).lastId;
  await db.run("INSERT INTO recipe_cooked (owner_id, recipe_id, day, meal_plan_id, auto, created_at) VALUES (?, ?, '2045-03-05', ?, 1, 'now')", [ana, soup, meal]);
  await db.run("INSERT INTO recipe_cooked (owner_id, recipe_id, day, created_at) VALUES (?, ?, '2045-06-10', 'now'), (?, ?, '2045-09-01', 'now')", [ana, soup, ana, soup]);
  await db.run("INSERT INTO plans (owner_id, name, start_day, end_day, created_at, updated_at) VALUES (?, 'Lake weekend', '2045-03-04', '2045-03-06', 'now', 'now')", [ana]);
  await db.run("INSERT INTO events (owner_id, title, day, time, note, created_at, updated_at) VALUES (?, 'Dentist', '2045-03-05', '09:30', 'Ask about the crown', 'now', 'now')", [ana]);
  await db.run("INSERT INTO events (owner_id, title, day, yearly, created_at, updated_at) VALUES (?, 'A birthday', '2040-03-05', 1, 'now', 'now')", [ana]);
  const car = (await db.run("INSERT INTO projects (owner_id, name, status, finished_on, created_at, updated_at) VALUES (?, 'Crosstrek brakes', 'done', '2045-04-01', 'now', 'now')", [ana])).lastId;
  await db.run("INSERT INTO project_sessions (project_id, day, minutes, note, created_at) VALUES (?, '2045-03-05', 90, 'Pulled the wheels', 'now')", [car]);
  await db.run("INSERT INTO project_steps (project_id, position, text, done_on, created_at) VALUES (?, 1, 'Pull the wheels', '2045-03-05', 'now')", [car]);
  const job = (await db.run("INSERT INTO upkeep_jobs (owner_id, name, every_n, every_unit, created_at, updated_at) VALUES (?, 'Change the furnace filter', 3, 'month', 'now', 'now')", [ana])).lastId;
  await db.run("INSERT INTO upkeep_done (job_id, day, created_at) VALUES (?, '2045-03-05', 'now'), (?, '2045-06-05', 'now')", [job, job]);
  const kind = (await db.run("INSERT INTO kinds (owner_id, name, key, created_at) VALUES (?, 'Tools', 'tools', 'now')", [ana])).lastId;
  const drill = (await db.run("INSERT INTO items (owner_id, kind_id, name, created_at, updated_at) VALUES (?, ?, 'Drill', 'now', 'now')", [ana, kind])).lastId;
  await db.run("INSERT INTO item_history (owner_id, item_id, what, day, created_at) VALUES (?, ?, 'added', '2045-03-05', 'now')", [ana, drill]);
  // A gun is never part of looking back.
  const guns = (await db.run("INSERT INTO kinds (owner_id, name, key, guard, created_at) VALUES (?, 'Guns', 'guns', 'gun', 'now')", [ana])).lastId;
  const rifle = (await db.run("INSERT INTO items (owner_id, kind_id, name, created_at, updated_at) VALUES (?, ?, 'Rifle', 'now', 'now')", [ana, guns])).lastId;
  await db.run("INSERT INTO item_history (owner_id, item_id, what, day, created_at) VALUES (?, ?, 'added', '2045-03-05', 'now')", [ana, rifle]);
  await db.run("INSERT INTO jottings (owner_id, text, created_at) VALUES (?, 'the lake house code is on the fridge', '2045-03-05T18:00:00+00:00')", [ana]);
  return { soup, car, job, drill };
}

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = await person('ana');
  ben = await person('ben');
});

it('gathers one past day from what is already kept, and nothing for a day still to come', async () => {
  const made = await aYearAgo();
  const back = await lookBack(db, ana, clock).day('2045-03-05');
  expect(said(back.lines)).toEqual([
    'plan: Lake weekend', 'event: Dentist', 'meal: Lentil soup', 'session: Crosstrek brakes', 'step: Pull the wheels',
    'upkeep: Change the furnace filter', 'thing: Drill', 'jotting: the lake house code is on the fridge',
  ]);
  expect(back.lines.find((l) => l.kind === 'session')).toMatchObject({ minutes: 90, detail: 'Pulled the wheels', link: `/projects/${made.car}` });
  expect(back.lines.find((l) => l.kind === 'jotting')).toMatchObject({ own: true });
  // An event's note is not part of it: only its title and time.
  expect(JSON.stringify(back)).not.toContain('crown');
  expect(JSON.stringify(back)).not.toContain('Rifle');
  expect((await lookBack(db, ana, clock).day('2046-03-06')).lines).toEqual([]);
  expect((await lookBack(db, ana, clock).day('2044-03-05')).lines).toEqual([]);
  await expect(lookBack(db, ana, clock).day('last tuesday')).rejects.toEqual(problem(400));
});

it("shows the other adult the household's day, never your jotting, project or things", async () => {
  await aYearAgo();
  expect(said((await lookBack(db, ben, clock).day('2045-03-05')).lines)).toEqual(['plan: Lake weekend', 'event: Dentist', 'meal: Lentil soup']);
  // A plan or event marked just for you stays with you.
  await db.run("UPDATE plans SET just_me = 1 WHERE owner_id = ?", [ana]);
  await db.run("UPDATE events SET just_me = 1 WHERE owner_id = ?", [ana]);
  expect(said((await lookBack(db, ben, clock).day('2045-03-05')).lines)).toEqual(['meal: Lentil soup']);
});

it("finds today's date in earlier years, newest first, and only the years that hold something", async () => {
  expect(await lookBack(db, ana, clock).hasPast()).toBe(false);
  expect((await lookBack(db, ana, clock).sameDay()).years).toEqual([]);
  await aYearAgo();
  await db.run("INSERT INTO plans (owner_id, name, start_day, end_day, created_at, updated_at) VALUES (?, 'Moved in', '2043-03-05', '2043-03-05', 'now', 'now')", [ana]);
  expect(await lookBack(db, ana, clock).hasPast()).toBe(true);
  const same = await lookBack(db, ana, clock).sameDay();
  expect(same.day).toBe(TODAY);
  expect(same.years.map((y) => [y.year, y.years_ago, y.day, y.lines.length])).toEqual([[2045, 1, '2045-03-05', 8], [2043, 3, '2043-03-05', 1]]);
  // For Home: a few lines of each.
  expect((await lookBack(db, ana, clock).sameDay(true)).years[0]!.lines).toHaveLength(5);
});

it('adds up a year, and says when there is nothing', async () => {
  const made = await aYearAgo();
  const mine = jottings(db, ana, () => new Date(Date.UTC(2045, 4, 1, 10, 0, 0)));
  await db.run("UPDATE jottings SET created_at = '2045-05-01T10:00:00+00:00' WHERE id = ?", [(await mine.add('Crosstrek brakes squeal')).id]);
  const note = (await mine.list()).find((j) => j.text === 'Crosstrek brakes squeal')!;
  await mine.tie(note.id, 'project', made.car, true);

  const year = await lookBack(db, ana, clock).year(2045);
  expect(year).toMatchObject({
    year: 2045, so_far: false, empty: false,
    meals: { cooked: 3, top: [{ name: 'Lentil soup', times: 3, link: `/recipes/${made.soup}` }], new_recipes: 1 },
    projects: { finished: [{ name: 'Crosstrek brakes' }], finished_count: 1, minutes: 90, sittings: 1, steps: 1 },
    upkeep: { done: 2, top: [{ name: 'Change the furnace filter', times: 2 }] },
    things: { added: 1 },
    plans: { held: [{ name: 'Lake weekend' }], count: 1 },
    calendar: { events: 1 },
    jottings: { written: 2, tied: 1 },
    busiest_month: 3,
    years: [2046, 2045],
  });
  // Ben's year holds the household's kitchen and calendar, and none of Ana's own.
  expect(await lookBack(db, ben, clock).year(2045)).toMatchObject({
    meals: { cooked: 3 }, projects: { finished_count: 0, minutes: 0 }, upkeep: { done: 0 }, things: { added: 0 }, jottings: { written: 0, tied: 0 },
  });
  expect(await lookBack(db, ana, clock).year(2046)).toMatchObject({ so_far: true, empty: true });
  expect(await lookBack(db, ana, clock).year(2050)).toMatchObject({ empty: true });
  await expect(lookBack(db, ana, clock).year('soon')).rejects.toEqual(problem(400));
});
