/** The job planner: a project done for an upkeep job, steps with specs, finishing it there, and templates. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { inventory } from '../src/inventory.ts';
import { migrate } from '../src/migrations.ts';
import { Problem } from '../src/problem.ts';
import { projects } from '../src/projects.ts';
import { upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let other: number;
const clock = () => new Date(2046, 2, 5, 10, 0, 0);
const problem = (status: number) => expect.objectContaining({ status }) as unknown as Problem;

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  owner = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('owner', 'x', 'now')", [])).lastId;
  other = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('other', 'x', 'now')", [])).lastId;
});

async function oilChange() {
  const things = inventory(db, owner, clock);
  const kind = (await things.createKind({ name: 'Vehicles', icon: '🚗' }))[0]!.id;
  const car = await things.createItem({ kind_id: kind, name: 'Crosstrek' });
  return upkeep(db, owner, clock).create({
    name: 'Change the oil', item_id: car.id, every_n: 6, every_unit: 'month', every_reading: 6000, reading_unit: 'miles',
    last_done: { day: '2045-09-05', reading: 40000 },
  });
}

it('a step keeps a spec beside its words, which can be changed or taken off', async () => {
  const api = projects(db, owner, clock);
  const p = await api.createProject({ name: 'Oil change', status: 'planned' });
  const one = await api.addStep(p.id, 'Tighten the drain plug', '25 ft-lb');
  expect(one.steps.map((s) => [s.text, s.spec])).toEqual([['Tighten the drain plug', '25 ft-lb']]);
  const plain = await api.addStep(p.id, 'Wipe the dipstick');
  expect(plain.steps[1]!.spec).toBeNull();
  const id = one.steps[0]!.id;
  expect((await api.renameStep(id, 'Tighten the drain plug')).steps[0]!.spec).toBe('25 ft-lb'); // no spec sent: kept
  expect((await api.renameStep(id, 'Tighten the drain plug', '18 ft-lb')).steps[0]!.spec).toBe('18 ft-lb');
  expect((await api.renameStep(id, 'Tighten the drain plug', '')).steps[0]!.spec).toBeNull();
});

it('a project is tied to one of the person\'s own upkeep jobs, never someone else\'s', async () => {
  const job = await oilChange();
  const api = projects(db, owner, clock);
  const p = await api.createProject({ name: 'Oil change', status: 'planned' });
  const tied = await api.setJob(p.id, job.id);
  expect(tied.job).toEqual({ id: job.id, name: 'Change the oil', thing: 'Crosstrek', reading_unit: 'miles' });
  expect((await api.listProjects())[0]!.job?.name).toBe('Change the oil');
  const theirs = await upkeep(db, other, clock).create({ name: 'Their job' });
  await expect(api.setJob(p.id, theirs.id)).rejects.toEqual(problem(404));
  expect((await api.setJob(p.id, null)).job).toBeNull();
  // A job that is gone reads as none.
  await api.setJob(p.id, job.id);
  await upkeep(db, owner, clock).remove(job.id);
  expect((await api.getProject(p.id)).job).toBeNull();
});

it('finishing the job logs it on the upkeep job with the reading, which sets when it is next due, and finishes the project', async () => {
  const job = await oilChange();
  const api = projects(db, owner, clock);
  const p = await api.createProject({ name: 'Oil change', status: 'planned' });
  await expect(api.finishJob(p.id, {})).rejects.toEqual(problem(400)); // no job picked yet
  await api.setJob(p.id, job.id);
  const done = await api.finishJob(p.id, { day: '2046-03-04', reading: 45210 });
  expect([done.status, done.finished_on]).toEqual(['done', '2046-03-04']);
  const after = await upkeep(db, owner, clock).get(job.id);
  expect(after.last_done).toMatchObject({ day: '2046-03-04', reading: 45210 });
  expect(after.due).toMatchObject({ next_day: '2046-09-04', next_reading: 51210 });
  await expect(api.finishJob(p.id, {})).rejects.toEqual(problem(400)); // already finished
});

it('a bad reading leaves the project open and logs nothing', async () => {
  const job = await oilChange();
  const api = projects(db, owner, clock);
  const p = await api.createProject({ name: 'Oil change', status: 'planned' });
  await api.setJob(p.id, job.id);
  await expect(api.finishJob(p.id, { reading: -5 })).rejects.toEqual(problem(400));
  expect((await api.getProject(p.id)).status).toBe('planned');
  expect((await upkeep(db, owner, clock).get(job.id)).last_done).toMatchObject({ day: '2045-09-05' });
});

it('a project saved as a template starts a new job with the same steps, specs and lines, nothing checked', async () => {
  const job = await oilChange();
  const api = projects(db, owner, clock);
  const p = await api.createProject({ name: 'Oil change', activity: 'Car', status: 'active' });
  await expect(api.saveTemplate(p.id)).rejects.toEqual(problem(400)); // nothing in it yet
  const s1 = (await api.addStep(p.id, 'Drain the oil')).steps[0]!.id;
  await api.addStep(p.id, 'Tighten the drain plug', '25 ft-lb');
  await api.checkStep(s1, true);
  await api.addLine(p.id, { label: 'Motor oil 0W-20', quantity: 5, unit: 'qt' });
  const kept = await api.saveTemplate(p.id, 'Crosstrek oil change');
  expect(kept.map((t) => [t.name, t.activity, t.steps, t.uses.map((u) => [u.label, u.quantity, u.unit])])).toEqual([
    ['Crosstrek oil change', 'Car', [{ text: 'Drain the oil', spec: null }, { text: 'Tighten the drain plug', spec: '25 ft-lb' }], [['Motor oil 0W-20', 5, 'quart']]],
  ]);
  const again = await api.useTemplate(kept[0]!.id, { job_id: job.id });
  expect([again.name, again.status, again.activity, again.job?.id]).toEqual(['Crosstrek oil change', 'planned', 'Car', job.id]);
  expect(again.steps.map((s) => [s.text, s.spec, s.done_on])).toEqual([['Drain the oil', null, null], ['Tighten the drain plug', '25 ft-lb', null]]);
  expect(again.lines.map((l) => [l.label, l.quantity, l.unit, l.item_id])).toEqual([['Motor oil 0W-20', 5, 'quart', null]]);
  // Someone else never sees or uses it.
  expect(await projects(db, other, clock).templates()).toEqual([]);
  await expect(projects(db, other, clock).useTemplate(kept[0]!.id)).rejects.toEqual(problem(404));
  expect(await api.removeTemplate(kept[0]!.id)).toEqual([]);
  expect((await api.getProject(again.id)).steps.length).toBe(2); // the project made from it stays
});

it('a supply on both the project and its upkeep job is taken out once, and one running low goes on the grocery list', async () => {
  const things = inventory(db, owner, clock);
  const kind = (await things.createKind({ name: 'Parts' }))[0]!.id;
  const both = await things.createItem({ kind_id: kind, name: 'Oil filter', quantity: 2, unit: 'pieces', low_at: 1 });
  const jobOnly = await things.createItem({ kind_id: kind, name: 'Rags', quantity: 5, unit: 'pieces' });
  const job = await upkeep(db, owner, clock).create({ name: 'Change the oil', supplies: [{ item_id: both.id, quantity: 1, unit: 'pieces' }, { item_id: jobOnly.id, quantity: 2, unit: 'pieces' }] });
  const api = projects(db, owner, clock);
  const p = await api.createProject({ name: 'Oil change', status: 'planned' });
  await db.run("INSERT INTO project_items (project_id, item_id, label, quantity, unit, sort_order) VALUES (?, ?, 'Oil filter', 1, 'pieces', 0)", [p.id, both.id]);
  await api.setJob(p.id, job.id);
  const done = await api.finishJob(p.id, {});
  expect(done.to_buy).toEqual(['Oil filter']);
  const left = await db.all<{ name: string; quantity: number }>('SELECT name, quantity FROM items ORDER BY id');
  expect(left.map((x) => [x.name, x.quantity])).toEqual([['Oil filter', 1], ['Rags', 3]]);
});
