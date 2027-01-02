/** A story for everything: one list of what happened to a thing, recipe, project, plan or pet, newest first. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { jottings } from '../src/jottings.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { projects } from '../src/projects.ts';
import { storyOf } from '../src/story.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
let ben: number;
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 10, 0, 0)), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const person = async (name: string) => (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
const lines = (story: { entries: { what: string; day: string; text?: string | null }[] }) => story.entries.map((e) => `${e.day} ${e.what}${e.text ? ` ${e.text}` : ''}`);

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = await person('ana');
  ben = await person('ben');
});

it('tells a project from its steps, work, costs and the jottings tied to it, newest first', async () => {
  const making = projects(db, ana, clock);
  const car = await making.createProject({ name: 'Crosstrek brakes' });
  await db.run("UPDATE projects SET created_at = '2046-02-01T09:00:00+00:00', started_on = '2046-02-03', finished_on = '2046-03-04' WHERE id = ?", [car.id]);
  await db.run("INSERT INTO project_steps (project_id, position, text, done_on, created_at) VALUES (?, 1, 'Pull the wheels', '2046-02-03', 'now'), (?, 2, 'Bleed the lines', NULL, 'now')", [car.id, car.id]);
  await db.run("INSERT INTO project_sessions (project_id, day, minutes, note, created_at) VALUES (?, '2046-02-10', 90, 'Rear pads were worn thin', 'now')", [car.id]);
  await db.run("INSERT INTO project_costs (project_id, label, planned_cents, actual_cents, paid_on, sort_order) VALUES (?, 'Pads', 6000, 5499, '2046-02-08', 1), (?, 'Rotors', 12000, NULL, NULL, 2)", [car.id, car.id]);
  const mine = jottings(db, ana, clock);
  const note = await mine.add('Crosstrek brakes squeal when cold');
  await mine.tie(note.id, 'project', car.id, true);

  const story = await storyOf(db, ana, 'project', car.id, clock);
  expect(story).toMatchObject({ kind: 'project', id: car.id, title: 'Crosstrek brakes', link: `/projects/${car.id}` });
  expect(lines(story)).toEqual([
    '2046-03-05 jotting Crosstrek brakes squeal when cold',
    '2046-03-04 finished',
    '2046-02-10 worked',
    '2046-02-08 paid Pads',
    '2046-02-03 step Pull the wheels',
    '2046-02-03 started',
    '2046-02-01 saved',
  ]);
  expect(story.entries[0]).toMatchObject({ own: true, link: `/jottings?at=${note.id}` });
  expect(story.entries[2]).toMatchObject({ minutes: 90, note: 'Rear pads were worn thin' });
  expect(story.entries[3]).toMatchObject({ cents: 5499 });

  // It is Ana's project: Ben has no story for it.
  await expect(storyOf(db, ben, 'project', car.id, clock)).rejects.toEqual(problem(404));
  await expect(storyOf(db, ana, 'spaceship', car.id, clock)).rejects.toEqual(problem(400));
  await expect(storyOf(db, ana, 'project', 999, clock)).rejects.toEqual(problem(404));
});

it('tells a thing from the day it was bought, its moves, its uses and its upkeep', async () => {
  const kind = (await db.run("INSERT INTO kinds (owner_id, name, key, created_at) VALUES (?, 'Tools', 'tools', 'now')", [ana])).lastId;
  const drill = (await db.run("INSERT INTO items (owner_id, kind_id, name, bought_on, bought_at, price_cents, created_at, updated_at) VALUES (?, ?, 'Drill', '2045-06-01', 'Hardware store', 8900, 'now', 'now')", [ana, kind])).lastId;
  await db.run("INSERT INTO item_history (owner_id, item_id, what, to_place, day, created_at) VALUES (?, ?, 'added', 'Garage', '2045-06-02', 'now')", [ana, drill]);
  await db.run("INSERT INTO item_history (owner_id, item_id, what, from_place, to_place, day, created_at) VALUES (?, ?, 'moved', 'Garage', 'Shed › Shelf', '2045-09-01', 'now')", [ana, drill]);
  await db.run("INSERT INTO item_history (owner_id, item_id, what, project, day, note, created_at) VALUES (?, ?, 'used', 'Hang the shelves', '2046-01-15', 'Battery died halfway', 'now')", [ana, drill]);
  const job = (await db.run("INSERT INTO upkeep_jobs (owner_id, name, item_id, every_n, every_unit, created_at, updated_at) VALUES (?, 'Oil the chuck', ?, 6, 'month', 'now', 'now')", [ana, drill])).lastId;
  await db.run("INSERT INTO upkeep_done (job_id, day, note, created_at) VALUES (?, '2046-02-01', 'Used light oil', 'now')", [job]);
  // A day still to come is not part of the story.
  await db.run("INSERT INTO upkeep_done (job_id, day, created_at) VALUES (?, '2046-04-01', 'now')", [job]);

  const story = await storyOf(db, ana, 'thing', drill, clock);
  expect(lines(story)).toEqual([
    '2046-02-01 upkeep Oil the chuck',
    '2046-01-15 used Hang the shelves',
    '2045-09-01 moved',
    '2045-06-02 added',
    '2045-06-01 bought Hardware store',
  ]);
  expect(story.entries[0]).toMatchObject({ note: 'Used light oil', link: `/things/upkeep/${job}` });
  expect(story.entries[2]).toMatchObject({ from: 'Garage', to: 'Shed › Shelf' });
  await expect(storyOf(db, ben, 'thing', drill, clock)).rejects.toEqual(problem(404));
});

it('tells a recipe from the days it was cooked, and keeps a jotting to its writer', async () => {
  const soup = (await db.run("INSERT INTO recipes (owner_id, title, created_at, updated_at) VALUES (?, 'Lentil soup', '2045-11-02T08:00:00+00:00', 'now')", [ana])).lastId;
  await db.run("INSERT INTO recipe_cooked (owner_id, recipe_id, day, note, created_at) VALUES (?, ?, '2045-12-24', 'Doubled it for the family', 'now'), (?, ?, '2046-01-20', NULL, 'now')", [ana, soup, ana, soup]);
  const mine = jottings(db, ana, clock);
  const note = await mine.add('Lentil soup wants more lemon');
  await mine.tie(note.id, 'recipe', soup, true);
  expect(lines(await storyOf(db, ana, 'recipe', soup, clock))).toEqual([
    '2046-03-05 jotting Lentil soup wants more lemon',
    '2046-01-20 cooked',
    '2045-12-24 cooked',
    '2045-11-02 saved',
  ]);
  // The other adult shares the kitchen: they see the recipe's story, never Ana's jotting.
  expect(lines(await storyOf(db, ben, 'recipe', soup, clock))).toEqual(['2046-01-20 cooked', '2045-12-24 cooked', '2045-11-02 saved']);
});

it('tells a plan and a pet', async () => {
  const trip = (await db.run("INSERT INTO plans (owner_id, name, start_day, end_day, story, created_at, updated_at) VALUES (?, 'Lake weekend', '2045-07-04', '2045-07-06', 'Rained the first night. Worth it.', '2045-06-01T08:00:00+00:00', 'now')", [ana])).lastId;
  await db.run("INSERT INTO plan_photos (plan_id, source, type, bytes, caption, sort_order, created_at) VALUES (?, 'kept', 'image/jpeg', x'00', 'The dock', 1, '2045-07-07T08:00:00+00:00')", [trip]);
  const story = await storyOf(db, ana, 'plan', trip, clock);
  expect(lines(story)).toEqual(['2045-07-07 picture The dock', '2045-07-06 told Rained the first night. Worth it.', '2045-07-04 happened', '2045-06-01 saved']);
  expect(story.entries[0]!.picture).toMatch(/^\/api\/plans\/photos\/\d+$/);
  expect(story.entries[2]).toMatchObject({ to: '2045-07-06' });

  const dog = (await db.run("INSERT INTO pets (owner_id, name, species, born_on, created_at, updated_at) VALUES (?, 'Biscuit', 'dog', '2040-05-01', '2044-01-01T08:00:00+00:00', 'now')", [ana])).lastId;
  await db.run("INSERT INTO pet_weights (pet_id, day, value, unit) VALUES (?, '2046-01-10', 41.5, 'lb')", [dog]);
  expect(lines(await storyOf(db, ana, 'pet', dog, clock))).toEqual(['2046-01-10 weighed 41.5 lb', '2044-01-01 saved', '2040-05-01 born']);
  await expect(storyOf(db, ben, 'pet', dog, clock)).rejects.toEqual(problem(404));
});
