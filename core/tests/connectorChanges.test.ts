/** AI tools that change and remove: each behind its own tick, everything removed goes to the trash, and the person in charge sees it. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { calendar } from '../src/calendar.ts';
import { callTool, connectionTools, toolKind, type Live, type SectionId } from '../src/connector.ts';
import { dontForget } from '../src/dontForget.ts';
import { inventory } from '../src/inventory.ts';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { money } from '../src/money.ts';
import { projects } from '../src/projects.ts';
import { bringBack, trashOf } from '../src/trash.ts';
import { memoryDb } from './memoryDb.ts';
import { SETS, ready } from './ready.ts';

let db: Db;
let boss: number;
let ana: number;
const now = Date.UTC(2046, 2, 5, 10, 0, 0);
const clock = Object.assign(() => new Date(now), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const ALL: SectionId[] = ['kitchen', 'calendar', 'things', 'projects', 'lists', 'money', 'jottings'];

async function person(name: string): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
}
async function connection(owner: number, ticks: { edit?: boolean; remove?: boolean; add?: boolean } = {}): Promise<Live> {
  const made = await db.run(
    `INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, may_edit, may_remove, access_hash, refresh_hash, created_at) VALUES (?, 'c1', 'Claude', 'Claude', ?, ?, ?, ?, 'a', 'b', 'now')`,
    [owner, ALL.join(','), ticks.add ? 1 : 0, ticks.edit ? 1 : 0, ticks.remove ? 1 : 0]);
  return { id: made.lastId, owner, name: 'Claude', sections: ALL, may_add: ticks.add === true, may_edit: ticks.edit === true, may_remove: ticks.remove === true };
}
const call = (live: Live, tool: string, args: Record<string, unknown> = {}) => callTool(db, clock, live, tool, args);
const read = async (live: Live, tool: string, args: Record<string, unknown> = {}) => JSON.parse(await call(live, tool, args)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  boss = await person('boss');
  ana = await person('ana');
  await db.run("UPDATE users SET kind = 'adult'");
  await db.run('UPDATE users SET in_charge = 1 WHERE id = ?', [boss]);
});

it('offers change and remove tools only with their own ticks, never implied by "may add"', () => {
  const names = (ticks: Partial<Live>) => connectionTools({ sections: ALL, may_add: false, ...ticks }).map((t) => t.name);
  const added = names({ may_add: true });
  expect(added.filter((n) => toolKind(n) === 'change' || toolKind(n) === 'remove')).toEqual([]);
  const edits = names({ may_edit: true });
  expect(edits).toEqual(expect.arrayContaining(['change_event', 'change_meal', 'change_recipe', 'change_thing', 'change_project', 'change_jotting', 'change_spending', 'mark_list_title_done', 'change_pantry', 'check_off_groceries']));
  expect(edits.filter((n) => toolKind(n) === 'remove')).toEqual([]);
  const removes = names({ may_remove: true });
  expect(removes).toEqual(expect.arrayContaining(['remove_events', 'remove_meals', 'remove_recipe', 'remove_things', 'remove_project', 'remove_from_list', 'remove_jottings', 'remove_spending', 'remove_groceries', 'remove_from_pantry']));
  expect(removes.filter((n) => toolKind(n) === 'change')).toEqual([]);
  // Every removal says it is only for when the person asked, and carries the destructive hint so the AI app asks first.
  for (const t of connectionTools({ sections: ALL, may_add: false, may_remove: true }).filter((one) => /^remove_(events|meals|recipe|things|project|from_list|jottings|spending)$/.test(one.name))) {
    expect(t.description).toMatch(/only when the person asked/i);
    expect(t.annotations.destructiveHint).toBe(true);
  }
});

it('changes and removes an event, and the removal waits in the trash, with one line for the person in charge', async () => {
  const dentist = await calendar(db, ana, clock).createEvent({ title: 'Dentist', day: '2046-03-07', time: '09:00' });
  const reader = await connection(ana);
  const cal = await read(reader, 'get_calendar', { days: 7 });
  const id = (cal.calendar as { id?: number; title: string }[]).find((e) => e.title === 'Dentist')!.id;
  expect(id).toBe(dentist.id);
  await expect(call(reader, 'change_event', { id, time: '15:00' })).rejects.toEqual(problem(403));
  await expect(call(reader, 'remove_events', { ids: [id] })).rejects.toEqual(problem(403));

  const editor = await connection(ana, { edit: true });
  await call(editor, 'change_event', { id, time: '15:00', title: 'Dentist checkup' });
  expect(await calendar(db, ana, clock).getEvent(id!)).toMatchObject({ title: 'Dentist checkup', time: '15:00' });
  await expect(call(editor, 'remove_events', { ids: [id] })).rejects.toEqual(problem(403));

  const remover = await connection(ana, { remove: true });
  await call(remover, 'remove_events', { ids: [id] });
  expect((await read(reader, 'get_calendar', { days: 7 })).calendar).toEqual([]);
  const binned = await trashOf(db, ana, clock());
  expect(binned.map((t) => t.area)).toEqual(['Calendar']);
  // Who, which AI, where and how many: never what it was.
  expect(await db.all('SELECT owner_id, by_name, area, count FROM ai_removals')).toEqual([{ owner_id: ana, by_name: 'Claude', area: 'Calendar', count: 1 }]);
  const lines = await dontForget(db, boss, clock).lines();
  expect(lines[0]).toMatchObject({ key: 'aitrash-1', name: 'AI removals', to: '/settings/ai#ai-apps' });
  expect(lines[0]!.note).toBe('Claude moved 1 from Calendar to the trash for ana');
  expect(JSON.stringify(lines)).not.toContain('Dentist');
  // Only the person in charge sees it, and "Not now" hides it until the next removal.
  expect(await dontForget(db, ana, clock).lines()).toEqual([]);
  expect(await dontForget(db, boss, clock).push('aitrash-1', 'notnow')).toEqual([]);
  await kitchen(db, ana, clock).addGrocery({ label: 'milk' });
  const milk = (await kitchen(db, ana, clock).listGrocery())[0]!.id;
  await call(remover, 'remove_groceries', { ids: [milk] });
  expect((await dontForget(db, boss, clock).lines())[0]!.note).toBe('Claude moved 1 from Groceries to the trash for ana, and 1 more time this week');
  // It can be brought back.
  await bringBack(db, ana, binned[0]!.id);
  expect((await read(reader, 'get_calendar', { days: 7 })).calendar).toHaveLength(1);
  // The log says what kind of call each was.
  expect((await db.all<{ kind: string }>('SELECT kind FROM ai_log ORDER BY id')).map((l) => l.kind)).toEqual(expect.arrayContaining(['change']));
});

it('changes and removes meals, recipes, jottings and spending, each by the id its read gives', async () => {
  const k = kitchen(db, ana, clock);
  await k.createRecipe({ title: 'Lentil soup', ingredients_text: '1 cup lentils' });
  await k.addPlan({ day: '2046-03-06', meal: 'dinner', title: 'Soup night' });
  const live = await connection(ana, { add: true, edit: true, remove: true });

  const meal = (await read(live, 'get_meals', { days: 3 })).meals as { id: number; what: string }[];
  await call(live, 'change_meal', { id: meal[0]!.id, day: '2046-03-07', title: 'Tacos' });
  expect((await read(live, 'get_meals', { days: 3 })).meals).toMatchObject([{ day: '2046-03-07', what: 'Tacos' }]);
  await call(live, 'remove_meals', { ids: [meal[0]!.id] });
  expect((await read(live, 'get_meals', { days: 3 })).meals).toEqual([]);

  const recipe = ((await read(live, 'find_recipes', {})).recipes as { id: number }[])[0]!;
  await call(live, 'change_recipe', { id: recipe.id, title: 'Red lentil soup' });
  expect(((await read(live, 'find_recipes', {})).recipes as { title: string }[])[0]!.title).toBe('Red lentil soup');
  await call(live, 'remove_recipe', { id: recipe.id });
  expect((await read(live, 'find_recipes', {})).recipes).toEqual([]);

  await call(live, 'add_jotting', { text: 'Call the vet' });
  const jot = ((await read(live, 'get_jottings')).jottings as { id: number }[])[0]!;
  await call(live, 'change_jotting', { id: jot.id, done: true });
  expect((await read(live, 'get_jottings')).jottings).toMatchObject([{ id: jot.id, checked_off: true }]);
  await call(live, 'remove_jottings', { ids: [jot.id] });
  expect((await read(live, 'get_jottings')).jottings).toEqual([]);

  await money(db, ana, clock).addCategory({ name: 'Food', monthly_cents: 50_000 });
  await call(live, 'add_spending', { what: 'Milk run', cents: 450, category: 'Food' });
  const spent = ((await read(live, 'get_spending')).spent_on as { id: number }[])[0]!;
  await call(live, 'change_spending', { id: spent.id, cents: 500 });
  expect((await read(live, 'get_spending')).total_spent).toBe(500);
  await call(live, 'remove_spending', { ids: [spent.id] });
  expect((await read(live, 'get_spending')).spent_on).toEqual([]);

  expect((await trashOf(db, ana, clock())).map((t) => t.area).sort()).toEqual(['Jottings', 'Meal plan', 'Money', 'Recipes']);
  expect(await db.all<{ area: string }>('SELECT area FROM ai_removals ORDER BY id')).toHaveLength(4);
});

it('changes and removes things and projects, but never a guarded thing or another person\'s', async () => {
  const things = inventory(db, ana, clock);
  await ready(things, ...SETS.hunting);
  const kinds = await things.listKinds();
  const rifle = (await things.createItem({ kind_id: kinds.find((x) => x.name === 'Firearms')!.id, name: 'Quillrifle' })).id;
  const live = await connection(ana, { add: true, edit: true, remove: true });
  const kind = ((await read(live, 'find_things')).kinds as string[]).find((n) => n !== 'Firearms' && n !== 'Ammunition')!;
  await call(live, 'add_thing', { name: 'Cordless drill', kind, amount: 1 });
  const drill = ((await read(live, 'find_things', { query: 'drill' })).things as { id: number }[])[0]!;
  await call(live, 'change_thing', { id: drill.id, name: 'Cordless drill (blue)' });
  expect((await read(live, 'find_things', { query: 'drill' })).things).toMatchObject([{ name: 'Cordless drill (blue)' }]);
  await expect(call(live, 'change_thing', { id: rifle, name: 'x' })).rejects.toEqual(problem(404));
  await expect(call(live, 'remove_things', { ids: [rifle] })).rejects.toEqual(problem(404));
  await call(live, 'remove_things', { ids: [drill.id] });
  expect((await read(live, 'find_things', { query: 'drill' })).things).toEqual([]);

  await call(live, 'add_project', { name: 'Quilt', status: 'active' });
  const quilt = ((await read(live, 'get_projects')).projects as { id: number }[])[0]!;
  await call(live, 'change_project', { id: quilt.id, status: 'done' });
  expect((await projects(db, ana, clock).getProject(quilt.id))!.status).toBe('done');
  const other = await person('cal');
  const theirs = await connection(other, { edit: true, remove: true });
  await expect(call(theirs, 'remove_project', { id: quilt.id })).rejects.toEqual(problem(404));
  await call(live, 'remove_project', { id: quilt.id });
  expect((await trashOf(db, ana, clock())).map((t) => t.area).sort()).toEqual(['Projects', 'Things']);
});
