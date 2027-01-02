/** Notes that connect themselves: a jotting is offered a tie to what it names, and the person says Yes or No. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { inventory } from '../src/inventory.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { jottings } from '../src/jottings.ts';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { projects } from '../src/projects.ts';
import { indexTargets, notesTiedTo, suggestTies, tieWords, type TieRef } from '../src/ties.ts';
import { bringBack, deleting, trashOf } from '../src/trash.ts';
import { memoryDb } from './memoryDb.ts';
import { SETS, ready } from './ready.ts';

let db: Db;
let ana: number;
let ben: number;
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 10, 0, 0)), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const person = async (name: string, kind = 'adult') => (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES (?, 'x', ?, 'now')", [name, kind])).lastId;
const ref = (kind: TieRef['kind'], id: number, title: string): TieRef => ({ kind, id, title, link: '' });
const names = (list: TieRef[]) => list.map((t) => `${t.kind}: ${t.title}`);

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = await person('ana');
  ben = await person('ben');
});

it('reads words without capitals, accents or a plural s', () => {
  expect(tieWords("Grandma's Jamón lights, 2 boxes!")).toEqual(['grandma', 's', 'jamon', 'light', '2', 'boxe']);
});

it('offers the thing a jotting names: the whole name first, then every telling word, then one rare long word', () => {
  const index = indexTargets([
    ref('project', 1, 'Crosstrek oil change'), ref('thing', 2, 'Subaru Crosstrek'), ref('thing', 3, 'Drill'), ref('recipe', 4, 'Grandma Ruth stuffing'),
    ref('project', 5, 'Paint the hall'), ref('thing', 6, 'Furnace'), ref('pet', 7, 'Hank'),
  ]);
  const offer = (text: string) => names(suggestTies(text, index));
  // One rare word of five letters or more is enough, for each name that holds it.
  expect(offer('Crosstrek needs 0W-20, filter 15208AA15A')).toEqual(['project: Crosstrek oil change', 'thing: Subaru Crosstrek']);
  // A whole name beats a shared word.
  expect(offer('subaru crosstrek tires rotated at 41k')).toEqual(['thing: Subaru Crosstrek', 'project: Crosstrek oil change']);
  // Every telling word, in any order.
  expect(offer('the stuffing Ruth made, like grandma did')).toEqual(['recipe: Grandma Ruth stuffing']);
  expect(offer('Call the vet about Hank')).toEqual(['pet: Hank']);
  // Everyday words tie nothing: "change" is not the oil change, and "paint" is not the hall.
  expect(offer('change the furnace filter')).toEqual(['thing: Furnace']);
  expect(offer('buy paint')).toEqual([]);
  expect(offer('the hall light flickers')).toEqual(['project: Paint the hall']);
  expect(offer('buy a stamp')).toEqual([]);
  expect(offer('')).toEqual([]);
  // A plural still finds it.
  expect(offer('both drills are in the van')).toEqual(['thing: Drill']);
  // Never more than two questions.
  const many = indexTargets([1, 2, 3, 4].map((id) => ref('thing', id, `Cedar chest ${id}`)));
  expect(suggestTies('cedar chest', many)).toHaveLength(2);
  // A word that many names hold is not telling by itself.
  expect(suggestTies('cedar smells nice', many)).toEqual([]);
});

it('asks under a new jotting, ties on Yes, stops asking on No, and unties', async () => {
  const making = projects(db, ana, clock);
  const car = await making.createProject({ name: 'Crosstrek oil change' });
  const mine = jottings(db, ana, clock);
  const made = await mine.add('Crosstrek needs 0W-20');
  expect(made.asks).toEqual([{ kind: 'project', id: car.id, title: 'Crosstrek oil change', link: `/projects/${car.id}` }]);
  expect(made.ties).toEqual([]);

  const yes = await mine.tie(made.id, 'project', car.id, true);
  expect(names(yes.ties)).toEqual(['project: Crosstrek oil change']);
  expect(yes.asks).toEqual([]);
  expect((await mine.list())[0]).toMatchObject({ id: made.id, ties: [{ kind: 'project', id: car.id }], asks: [] });
  expect(await notesTiedTo(db, ana, 'project', car.id)).toEqual([{ id: made.id, text: 'Crosstrek needs 0W-20', day: '2046-03-05', done: false }]);

  // Untie: the question comes back. Then No: it is not asked again, and nothing is tied.
  expect((await mine.tie(made.id, 'project', car.id, null)).asks).toHaveLength(1);
  const no = await mine.tie(made.id, 'project', car.id, false);
  expect([no.ties, no.asks]).toEqual([[], []]);
  expect(await notesTiedTo(db, ana, 'project', car.id)).toEqual([]);
  // A checked-off jotting is not asked about.
  const other = await mine.add('Crosstrek wipers');
  expect((await mine.update(other.id, { done: true })).asks).toEqual([]);

  await expect(mine.tie(made.id, 'spaceship', car.id, true)).rejects.toEqual(problem(400));
  await expect(mine.tie(made.id, 'project', 999, true)).rejects.toEqual(problem(404));
  await expect(mine.tie(999, 'project', car.id, true)).rejects.toEqual(problem(404));
});

it("keeps a tie to its writer: another person can't tie your jotting, tie to your project, or read your tied notes", async () => {
  const car = await projects(db, ana, clock).createProject({ name: 'Crosstrek oil change' });
  const mine = jottings(db, ana, clock);
  const made = await mine.add('Crosstrek needs 0W-20');
  await mine.tie(made.id, 'project', car.id, true);
  const theirs = jottings(db, ben, clock);
  await expect(theirs.tie(made.id, 'project', car.id, true)).rejects.toEqual(problem(404));
  // Projects are each person's own: Ben is offered nothing for Ana's, and cannot tie to it.
  const his = await theirs.add('Crosstrek is loud');
  expect(his.asks).toEqual([]);
  await expect(theirs.tie(his.id, 'project', car.id, true)).rejects.toEqual(problem(404));
  expect(await notesTiedTo(db, ben, 'project', car.id)).toEqual([]);
  // A recipe is the household's: both adults can tie their own jotting to it, and each sees only their own note there.
  await db.run("UPDATE users SET kind = 'adult'");
  const soup = await kitchen(db, ana, clock).createRecipe({ title: 'Lentil soup' });
  const hers = await mine.add('Lentil soup: double the cumin');
  const hisNote = await theirs.add('lentil soup needs salt');
  expect(names(hers.asks)).toEqual(['recipe: Lentil soup']);
  expect(names(hisNote.asks)).toEqual(['recipe: Lentil soup']);
  await mine.tie(hers.id, 'recipe', soup.id, true);
  await theirs.tie(hisNote.id, 'recipe', soup.id, true);
  expect((await notesTiedTo(db, ana, 'recipe', soup.id)).map((n) => n.text)).toEqual(['Lentil soup: double the cumin']);
  expect((await notesTiedTo(db, ben, 'recipe', soup.id)).map((n) => n.text)).toEqual(['lentil soup needs salt']);
});

it('never offers a gun, and a tie to something deleted hides until that thing is brought back', async () => {
  const stuff = inventory(db, ana, clock);
  await ready(stuff, ...SETS.hunting);
  const kinds = await stuff.listKinds();
  const rifle = await stuff.createItem({ kind_id: kinds.find((k) => k.name === 'Firearms')!.id, name: 'Quillrifle' });
  const drill = await stuff.createItem({ kind_id: kinds.find((k) => k.name !== 'Firearms' && k.name !== 'Ammunition')!.id, name: 'Cordless drill' });
  const mine = jottings(db, ana, clock);
  expect((await mine.add('clean the Quillrifle')).asks).toEqual([]);
  const made = await mine.add('cordless drill battery is weak');
  await expect(mine.tie(made.id, 'thing', rifle.id, true)).rejects.toEqual(problem(404));
  await mine.tie(made.id, 'thing', drill.id, true);

  await deleting(db, { person: ana, area: 'Things', table: 'items', ids: [drill.id], label: 'Cordless drill', now: clock() }, () => stuff.deleteItem(drill.id));
  expect((await mine.list()).find((j) => j.id === made.id)!.ties).toEqual([]);
  const entry = (await trashOf(db, ana, clock())).find((t) => t.label === 'Cordless drill')!;
  await bringBack(db, ana, entry.id);
  expect(names((await mine.list()).find((j) => j.id === made.id)!.ties)).toEqual(['thing: Cordless drill']);

  // A deleted jotting takes its tie along, and brings it back.
  await deleting(db, { person: ana, area: 'Jottings', table: 'jottings', ids: [made.id], label: made.text, now: clock() }, () => mine.remove(made.id));
  expect(await notesTiedTo(db, ana, 'thing', drill.id)).toEqual([]);
  expect(await db.get('SELECT 1 AS x FROM jotting_ties')).toBeUndefined();
  await bringBack(db, ana, (await trashOf(db, ana, clock()))[0]!.id);
  expect((await notesTiedTo(db, ana, 'thing', drill.id)).map((n) => n.text)).toEqual(['cordless drill battery is weak']);
});

it('keeps a tie in the full download and ties it again when brought back in', async () => {
  const made = await projects(db, ana, clock).createProject({ name: 'Crosstrek brakes' });
  const mine = jottings(db, ana, clock);
  const note = await mine.add('bleed the Crosstrek brakes on Saturday');
  await mine.tie(note.id, 'project', made.id, true);
  const { files } = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  expect(String(files['jottings.csv'])).toContain('Project: Crosstrek brakes');
  // Taken out and brought back: the jotting is tied to the project again, by its name.
  await db.run('DELETE FROM jottings WHERE owner_id = ?', [ana]);
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM jotting_ties'))?.n).toBe(0);
  await bringInDownload(db, ana, files, ['jottings'], clock);
  const [back] = await mine.list();
  expect(names(back!.ties)).toEqual(['project: Crosstrek brakes']);
  // Ben brings Ana's file in: he has no such project, so his copy is tied to nothing.
  await bringInDownload(db, ben, files, ['jottings'], clock);
  expect((await jottings(db, ben, clock).list())[0]!.ties).toEqual([]);
});
