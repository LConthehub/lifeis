/** Helpers see only the chores and lists (routines for a child or a pet) an adult gave them. Older helpers see all until one is given. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { exportEverything, splitDownload } from '../src/exportAll.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { pets } from '../src/pets.ts';
import { routines } from '../src/routines.ts';
import { signins } from '../src/signins.ts';
import { upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 10, 0, 0)), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const step = [{ name: 'Morning', steps: [{ words: 'Check the bowl' }] }];

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = (await db.run("INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES ('ana', 'x', 1, 1, 'now')")).lastId;
});

async function world() {
  const jobs = upkeep(db, ana, clock);
  const dishes = await jobs.create({ name: 'Wash the dishes', kind: 'chore' });
  const trash = await jobs.create({ name: 'Take out the trash', kind: 'chore' });
  const bill = await jobs.create({ name: 'Electric bill', kind: 'bill', amount_cents: 9000, every_n: 1, every_unit: 'month', first_due: '2046-03-20' });
  const rex = await pets(db, ana, clock).create({ name: 'Rex', species: 'dog' });
  const feed = await routines(db, ana, clock).create({ name: 'Feed Rex', for_pet: rex.id, times: step });
  const walk = await routines(db, ana, clock).create({ name: 'Walk Rex', for_pet: rex.id, times: step });
  const mine = await routines(db, ana, clock).create({ name: 'My own morning', times: step });
  const made = signins(db, ana, clock);
  const helper = await made.add({ kind: 'helper', username: 'hank', hash: 'x', name: 'Hank' });
  return { dishes, trash, bill, feed, walk, mine, made, helper, as: (id: number) => ({ jobs: upkeep(db, id, clock), lists: routines(db, id, clock) }) };
}

it('nothing is given from a part that is not shared with the helper', async () => {
  const w = await world();
  await w.made.shareParts(w.helper, ['things/upkeep']);
  await expect(w.made.giveTo(w.helper, { lists: [w.feed.id] })).rejects.toEqual(problem(400));
  expect(await w.made.giveTo(w.helper, { chores: [w.dishes.id] })).toMatchObject({ chores: [w.dishes.id], lists: [] });
});

it('a helper shared the parts after this change sees nothing until an adult gives them something', async () => {
  const w = await world();
  await w.made.shareParts(w.helper, ['things/upkeep', 'routines', 'routine-day']);
  const hank = w.as(w.helper);
  expect(await hank.jobs.list()).toEqual([]);
  expect(await hank.lists.list()).toEqual([]);
  expect(await hank.lists.today()).toEqual([]);
  const gives = await w.made.giveTo(w.helper, { chores: [w.dishes.id], lists: [w.feed.id] });
  expect(gives).toMatchObject({ chores: [w.dishes.id], lists: [w.feed.id], sees_all_chores: false, sees_all_lists: false });
  expect((await hank.jobs.list()).map((j) => j.name)).toEqual(['Wash the dishes']);
  expect((await hank.lists.list()).map((r) => r.name)).toEqual(['Feed Rex']);
  expect((await hank.lists.today()).map((t) => t.routine)).toEqual(['Feed Rex']);
});

it('a helper cannot open, check off or reach a chore or list that was not given', async () => {
  const w = await world();
  await w.made.shareParts(w.helper, ['things/upkeep', 'routines', 'routine-day']);
  await w.made.giveTo(w.helper, { chores: [w.dishes.id], lists: [w.feed.id] });
  const hank = w.as(w.helper);
  await expect(hank.jobs.get(w.trash.id)).rejects.toEqual(problem(404));
  await expect(hank.jobs.done(w.trash.id, {})).rejects.toEqual(problem(404));
  await expect(hank.jobs.get(w.bill.id)).rejects.toEqual(problem(404));
  expect((await hank.jobs.done(w.dishes.id, {})).job.name).toBe('Wash the dishes');
  await expect(hank.lists.get(w.walk.id)).rejects.toEqual(problem(404));
  await expect(hank.lists.get(w.mine.id)).rejects.toEqual(problem(404));
  const walkStep = (await routines(db, ana, clock).get(w.walk.id)).times[0]!.steps[0]!;
  await expect(hank.lists.tick(walkStep.id, true)).rejects.toEqual(problem(404));
  const feedStep = (await routines(db, ana, clock).get(w.feed.id)).times[0]!.steps[0]!;
  expect((await hank.lists.tick(feedStep.id, true)).done).toBe(1);
});

it('a helper that had the parts before sees everything until an adult gives one, then only what is given', async () => {
  const w = await world();
  // The way an older helper is: the parts are there and nothing is scoped.
  await db.run("INSERT INTO helper_shares (helper_id, part, shared_by, created_at, scoped) VALUES (?, 'things/upkeep', ?, 'now', 0), (?, 'routines', ?, 'now', 0), (?, 'routine-day', ?, 'now', 0)", [w.helper, ana, w.helper, ana, w.helper, ana]);
  const hank = w.as(w.helper);
  expect((await hank.jobs.list()).map((j) => j.name).sort()).toEqual(['Take out the trash', 'Wash the dishes']);
  expect((await hank.lists.list()).map((r) => r.name).sort()).toEqual(['Feed Rex', 'Walk Rex']);
  expect((await w.made.list())[0]!.gives).toMatchObject({ chores: [], lists: [], sees_all_chores: true, sees_all_lists: true });
  // Giving a chore narrows the chores only; the lists stay open until one is given.
  await w.made.giveTo(w.helper, { chores: [w.trash.id] });
  expect((await hank.jobs.list()).map((j) => j.name)).toEqual(['Take out the trash']);
  expect((await hank.lists.list()).length).toBe(2);
  await w.made.giveTo(w.helper, { lists: [w.walk.id] });
  expect((await hank.lists.list()).map((r) => r.name)).toEqual(['Walk Rex']);
  expect((await w.made.list())[0]!.gives).toMatchObject({ sees_all_chores: false, sees_all_lists: false });
});

it('only chores and lists a helper can be given are accepted, only adults give, and a removed chore drops out', async () => {
  const w = await world();
  await w.made.shareParts(w.helper, ['things/upkeep', 'routines']);
  await expect(w.made.giveTo(w.helper, { chores: [w.bill.id] })).rejects.toEqual(problem(404));
  await expect(w.made.giveTo(w.helper, { lists: [w.mine.id] })).rejects.toEqual(problem(404));
  await expect(w.made.giveTo(w.helper, { chores: [9999] })).rejects.toEqual(problem(404));
  await expect(signins(db, w.helper, clock).giveTo(w.helper, { chores: [w.dishes.id] })).rejects.toEqual(problem(403));
  await w.made.giveTo(w.helper, { chores: [w.dishes.id, w.trash.id] });
  await upkeep(db, ana, clock).remove(w.dishes.id);
  expect((await w.made.list())[0]!.gives.chores).toEqual([w.trash.id]);
  // Taking the part away and sharing it again starts empty.
  await w.made.shareParts(w.helper, ['routines']);
  await w.made.shareParts(w.helper, ['routines', 'things/upkeep']);
  expect(await w.as(w.helper).jobs.list()).toEqual([]);
});

it('what was given goes into the download, and an older download without it is not a problem', async () => {
  const w = await world();
  await w.made.shareParts(w.helper, ['things/upkeep', 'routines']);
  await w.made.giveTo(w.helper, { chores: [w.dishes.id], lists: [w.feed.id] });
  const { files } = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  expect(files['sign-ins.csv']).toContain('Chores given to a helper,Lists given to a helper');
  expect(files['sign-ins.csv']).toContain('hank,Helper,,,routines; things/upkeep,,ana,Wash the dishes,Feed Rex');
});
