/** AI tools for a home that remembers: a note on an event, looking back on the calendar, adding to a project's notes, and the trash. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { calendar } from '../src/calendar.ts';
import { callTool, connectionTools, toolKind, type Live, type SectionId } from '../src/connector.ts';
import { inventory } from '../src/inventory.ts';
import { jottings } from '../src/jottings.ts';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { projects } from '../src/projects.ts';
import { deleting, trashOf } from '../src/trash.ts';
import { fromBook as isFromBook } from '../src/bookImport.ts';
import { BOOK_FLAG as BOOK_MARK } from '../src/bookRecipes.ts';
import { holidays } from '../src/holidays.ts';
import { plans } from '../src/plans.ts';
import { memoryDb } from './memoryDb.ts';
import { SETS, ready } from './ready.ts';

let db: Db;
let ana: number;
const now = Date.UTC(2046, 2, 5, 10, 0, 0);
const clock = Object.assign(() => new Date(now), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const ALL: SectionId[] = ['kitchen', 'calendar', 'things', 'projects', 'lists', 'money', 'jottings'];

async function connection(owner: number, ticks: { edit?: boolean; remove?: boolean; add?: boolean; sections?: SectionId[] } = {}): Promise<Live> {
  const sections = ticks.sections ?? ALL;
  const made = await db.run(
    `INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, may_edit, may_remove, access_hash, refresh_hash, created_at) VALUES (?, 'c1', 'Claude', 'Claude', ?, ?, ?, ?, ?, ?, 'now')`,
    [owner, sections.join(','), ticks.add ? 1 : 0, ticks.edit ? 1 : 0, ticks.remove ? 1 : 0, `a${Math.random()}`, `b${Math.random()}`]);
  return { id: made.lastId, owner, name: 'Claude', sections, may_add: ticks.add === true, may_edit: ticks.edit === true, may_remove: ticks.remove === true };
}
const call = (live: Live, tool: string, args: Record<string, unknown> = {}) => callTool(db, clock, live, tool, args);
const read = async (live: Live, tool: string, args: Record<string, unknown> = {}) => JSON.parse(await call(live, tool, args)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
  await db.run("UPDATE users SET kind = 'adult'");
});

it('keeps a note with a new event, adds words under a note, and never reads a note back', async () => {
  const adder = await connection(ana, { add: true, edit: true });
  expect(await call(adder, 'add_event', { title: 'Tree up', day: '2046-03-01', note: 'Lights are in the blue bin.' })).toMatch(/^Added to the calendar: Tree up, 2046-03-01\./);
  const cal = calendar(db, ana, clock);
  const made = (await cal.events('2046-03-01', 1))[0]!;
  expect(made.note).toBe('Lights are in the blue bin.\nAdded by Claude');

  expect(await call(adder, 'change_event', { id: made.id, add_note: 'The star is in the attic.' })).toMatch(/The words were added to its note\.$/);
  expect((await cal.getEvent(made.id)).note).toBe('Lights are in the blue bin.\nAdded by Claude\nThe star is in the attic.');
  // The title and day are as they were: only the note grew.
  expect(await cal.getEvent(made.id)).toMatchObject({ title: 'Tree up', day: '2046-03-01', time: null });

  // Looking back shows the event, with no note in it anywhere.
  const back = await call(adder, 'get_calendar', { from: '2046-03-01', days: 2 });
  expect(JSON.parse(back).calendar).toEqual([{ id: made.id, day: '2046-03-01', kind: 'event', title: 'Tree up' }]);
  expect(back).not.toMatch(/blue bin|attic/);

  // A note with no room left is refused, and nothing is cut.
  await db.run('UPDATE events SET note = ? WHERE id = ?', ['x'.repeat(1995), made.id]);
  await expect(call(adder, 'change_event', { id: made.id, add_note: 'One more line.' })).rejects.toEqual(problem(409));
  expect((await cal.getEvent(made.id)).note).toBe('x'.repeat(1995));
  await expect(call(adder, 'add_event', { title: 'Long', day: '2046-03-02', note: 'y'.repeat(1900) })).rejects.toEqual(problem(400));
});

it('adds words to a note only with "It may change things"', async () => {
  const made = await calendar(db, ana, clock).createEvent({ title: 'Dentist', day: '2046-03-07' });
  const adder = await connection(ana, { add: true });
  await expect(call(adder, 'change_event', { id: made.id, add_note: 'Bring the form.' })).rejects.toEqual(problem(403));
});

it('reads the calendar from a past day, and from today when no day is given', async () => {
  const cal = calendar(db, ana, clock);
  await cal.createEvent({ title: 'Last spring', day: '2045-03-05' });
  await cal.createEvent({ title: 'This week', day: '2046-03-06' });
  const reader = await connection(ana);
  const then = await read(reader, 'get_calendar', { from: '2045-03-01', days: 7 });
  expect(then).toMatchObject({ today: '2046-03-05', from: '2045-03-01', days: 7 });
  expect((then.calendar as { title: string }[]).map((e) => e.title)).toEqual(['Last spring']);
  const coming = await read(reader, 'get_calendar', { days: 7 });
  expect(coming.from).toBe('2046-03-05');
  expect((coming.calendar as { title: string }[]).map((e) => e.title)).toEqual(['This week']);
  await expect(call(reader, 'get_calendar', { from: 'last year' })).rejects.toEqual(problem(400));
});

it("puts words under a project's notes and replaces nothing", async () => {
  const making = projects(db, ana, clock);
  const car = await making.createProject({ name: 'Oil change', notes: '2019 wagon, 0W-20.' });
  const adder = await connection(ana, { add: true });
  expect(await call(adder, 'add_to_project', { id: car.id, note: 'Filter was 15208-AA15A.' })).toBe('Added to the project Oil change (a note). get_project shows it all, with the ids.');
  expect((await making.getProject(car.id)).notes).toBe('2019 wagon, 0W-20.\n\n2046-03-05: Filter was 15208-AA15A. (Added by Claude)');
  // A step and a note in one call.
  expect(await call(adder, 'add_to_project', { id: car.id, steps: [{ text: 'Reset the light' }], note: 'Done in the driveway.' })).toMatch(/\(steps: 1, uses: 0, costs: 0, a note\)/);
  const after = await making.getProject(car.id);
  expect(after.steps.map((s) => s.text)).toEqual(['Reset the light']);
  expect(after.notes).toMatch(/Filter was 15208-AA15A\. \(Added by Claude\)\n\n2046-03-05: Done in the driveway\. \(Added by Claude\)$/);
  // Still nothing to add is refused, and so are notes with no room left.
  await expect(call(adder, 'add_to_project', { id: car.id })).rejects.toEqual(problem(400));
  await db.run('UPDATE projects SET notes = ? WHERE id = ?', ['n'.repeat(19_990), car.id]);
  await expect(call(adder, 'add_to_project', { id: car.id, note: 'No room for this one.' })).rejects.toEqual(problem(409));
  // A reader cannot add a note.
  await expect(call(await connection(ana), 'add_to_project', { id: car.id, note: 'x' })).rejects.toEqual(problem(403));
});

it('reads the trash for the checked sections, and brings something back only with "It may add things"', async () => {
  const cal = calendar(db, ana, clock);
  const party = await cal.createEvent({ title: 'Party', day: '2046-03-09', note: 'Bring ice' });
  const jot = await jottings(db, ana, clock).add('Call the plumber');
  const remover = await connection(ana, { remove: true });
  await call(remover, 'remove_events', { ids: [party.id] });
  await call(remover, 'remove_jottings', { ids: [jot.id] });

  const reader = await connection(ana);
  const seen = (await read(reader, 'get_trash')).trash as { id: number; what: string; from: string; removed_on: string; kept_until: string }[];
  expect(seen.map((t) => [t.what, t.from])).toEqual([['Call the plumber', 'Jottings'], ['Party', 'Calendar']]);
  expect(seen[0]).toMatchObject({ removed_on: '2046-03-05', kept_until: '2046-04-04' });
  // The note that was on the event is not in the answer.
  expect(await call(reader, 'get_trash')).not.toMatch(/ice/);

  // Only the checked sections: a connection with the calendar alone never sees the jotting.
  const calendarOnly = await connection(ana, { sections: ['calendar'], add: true });
  expect(((await read(calendarOnly, 'get_trash')).trash as { what: string }[]).map((t) => t.what)).toEqual(['Party']);
  await expect(call(calendarOnly, 'bring_back', { ids: [seen[0]!.id] })).rejects.toEqual(problem(404));

  // Reading is a read; bringing back is an add.
  expect([toolKind('get_trash'), toolKind('bring_back')]).toEqual(['read', 'add']);
  expect(connectionTools({ sections: ALL, may_add: false }).map((t) => t.name)).toContain('get_trash');
  expect(connectionTools({ sections: ALL, may_add: false }).map((t) => t.name)).not.toContain('bring_back');
  expect(connectionTools({ sections: [], may_add: true }).map((t) => t.name)).toEqual([]);
  expect(connectionTools({ sections: ['wishlist'], may_add: true }).map((t) => t.name)).toEqual(['get_wishlist']);
  await expect(call(reader, 'bring_back', { ids: [seen[1]!.id] })).rejects.toEqual(problem(403));

  expect(await call(calendarOnly, 'bring_back', { ids: [seen[1]!.id] })).toBe('Brought back: Party.');
  expect(await cal.getEvent(party.id)).toMatchObject({ title: 'Party', day: '2046-03-09', note: 'Bring ice' });
  expect((await trashOf(db, ana, clock())).map((t) => t.label)).toEqual(['Call the plumber']);
  const log = await db.all<{ kind: string; what: string }>('SELECT kind, what FROM ai_log WHERE connection_id = ? ORDER BY id', [calendarOnly.id]);
  expect(log.at(-1)).toEqual({ kind: 'add', what: 'Brought back from the trash: Party' });
});

it('never shows a gun, a recipe from a book, a gift, or what another person deleted', async () => {
  const stuff = inventory(db, ana, clock);
  await ready(stuff, ...SETS.hunting);
  const kinds = await stuff.listKinds();
  const open = kinds.find((k) => k.name !== 'Firearms' && k.name !== 'Ammunition')!;
  const drill = await stuff.createItem({ name: 'Drill', kind_id: open.id });
  const rifle = await stuff.createItem({ name: 'Old rifle', kind_id: kinds.find((k) => k.name === 'Firearms')!.id });
  const kept = kitchen(db, ana, clock);
  const soup = await kept.createRecipe({ title: 'Soup' });
  const fromBook = await kept.createRecipe({ title: 'Secret stew' });
  await db.run('UPDATE recipes SET tags = ? WHERE id = ?', [BOOK_MARK, fromBook.id]);
  expect(isFromBook(BOOK_MARK)).toBe(true);
  const trashIt = (table: string, id: number, area: string, label: string, person = ana) =>
    deleting(db, { person, area, table, ids: [id], label, now: clock() }, () => db.run(`DELETE FROM "${table}" WHERE id = ?`, [id]));
  await trashIt('items', drill.id, 'Things', 'Drill');
  await trashIt('items', rifle.id, 'Things', 'Old rifle');
  await trashIt('recipes', soup.id, 'Recipes', 'Soup');
  await trashIt('recipes', fromBook.id, 'Recipes', 'Secret stew');
  // Spending made for a gift.
  const party = await plans(db, ana, clock).create({ name: 'Maya birthday', start_day: '2046-03-20' });
  const gifts = holidays(db, ana, clock);
  await gifts.addGift(party.id, { who: 'Maya', idea: 'Scarf' });
  const gift = (await db.get<{ id: number }>('SELECT id FROM holiday_gifts WHERE plan_id = ?', [party.id]))!.id;
  await gifts.updateGift(gift, { status: 'bought', cents: 2500 });
  const spent = (await db.get<{ entry_id: number }>('SELECT entry_id FROM holiday_gifts WHERE id = ?', [gift]))!.entry_id;
  expect(spent).toBeGreaterThan(0);
  const spentLabel = (await db.get<{ label: string }>('SELECT label FROM money_entries WHERE id = ?', [spent]))!.label;
  await trashIt('money_entries', spent, 'Money', spentLabel);
  // Someone else's trash.
  const ben = (await db.run("INSERT INTO users (username, password_hash, created_at, kind) VALUES ('ben', 'x', 'now', 'adult')")).lastId;
  const his = await jottings(db, ben, clock).add('Ben only');
  await trashIt('jottings', his.id, 'Jottings', 'Ben only', ben);

  const reader = await connection(ana, { add: true });
  const answer = await call(reader, 'get_trash');
  expect((JSON.parse(answer).trash as { what: string }[]).map((t) => t.what).sort()).toEqual(['Drill', 'Soup']);
  expect(answer).not.toMatch(/rifle|Secret stew|Ben only|Scarf/);
  // What is not shown cannot be brought back either.
  const hidden = (await db.all<{ id: number }>("SELECT id FROM trash WHERE label NOT IN ('Drill', 'Soup')")).map((r) => r.id);
  expect(hidden).toHaveLength(4);
  for (const id of hidden) await expect(call(reader, 'bring_back', { ids: [id] })).rejects.toEqual(problem(404));
});
