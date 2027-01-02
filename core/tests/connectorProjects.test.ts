/** Setting up a whole project from an AI app: its steps, what it uses and what it costs, read back, changed and removed. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { callTool, connectionTools, connector, connectorInstructions, toolKind, type Live, type SectionId } from '../src/connector.ts';
import { inventory } from '../src/inventory.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { projects } from '../src/projects.ts';
import { bringBack, trashOf } from '../src/trash.ts';
import { memoryDb } from './memoryDb.ts';
import { SETS, ready } from './ready.ts';

let db: Db;
let ana: number;
let bob: number;
let socket: number;
let oil: number;
const now = Date.UTC(2046, 2, 5, 10, 0, 0);
const clock = Object.assign(() => new Date(now), { today: () => '2046-03-05' });
const problem = (status: number, words?: RegExp) => expect.objectContaining({ name: 'Problem', status, ...(words ? { message: expect.stringMatching(words) } : {}) });

async function person(name: string): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
}
type Ticks = { sections?: SectionId[]; add?: boolean; edit?: boolean; remove?: boolean };
async function connection(owner: number, { sections = ['things', 'projects'], add = false, edit = false, remove = false }: Ticks = {}): Promise<Live> {
  const made = await db.run(
    `INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, may_edit, may_remove, access_hash, refresh_hash, created_at) VALUES (?, 'c1', 'Claude', 'Claude', ?, ?, ?, ?, 'a', 'b', 'now')`,
    [owner, sections.join(','), add ? 1 : 0, edit ? 1 : 0, remove ? 1 : 0]);
  return { id: made.lastId, owner, name: 'Claude', sections, may_add: add, may_edit: edit, may_remove: remove };
}
const call = (live: Live, tool: string, args: Record<string, unknown> = {}) => callTool(db, clock, live, tool, args);
type Part = { id: number; [key: string]: unknown };
type Whole = { id: number; notes?: string; steps: Part[]; uses: Part[]; costs: Part[]; [key: string]: unknown };
const whole = async (live: Live, id: number) => (JSON.parse(await call(live, 'get_project', { id })) as { project: Whole }).project;
const idIn = (said: string) => Number(/Its id is (\d+)/.exec(said)![1]);

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = await person('ana');
  bob = await person('bob');
  await db.run("UPDATE users SET kind = 'adult'");
  const things = inventory(db, ana, clock);
  const tools = (await things.createKind({ name: 'Tools' })).find((k) => k.name === 'Tools')!;
  const garage = (await things.createPlace({ name: 'Garage' })).find((x) => x.name === 'Garage')!.id;
  socket = (await things.createItem({ kind_id: tools.id, name: 'Socket set', place_id: garage })).id;
  oil = (await things.createItem({ kind_id: tools.id, name: 'Engine oil', quantity: 4, unit: 'qt', place_id: garage })).id;
});

const TUNE_UP = () => ({
  name: 'Mower tune-up', activity: 'Home repair', status: 'planned', notes: 'Sizes are from the owner\'s manual.',
  steps: ['Take off the spark plug wire', 'Tip out the old oil', 'Put in the new air filter'],
  uses: [{ thing_id: socket }, { thing_id: oil, amount: 5, unit: 'qt' }, { name: 'Air filter', amount: 1, note: 'Fits the small engine' }],
  costs: [{ what: 'Air filter', planned_cents: 899 }, { what: 'More oil' }],
});

it('sets up a whole repair in one call, and reads it back with where each tool is kept and what is short', async () => {
  const live = await connection(ana, { add: true });
  const id = idIn(await call(live, 'add_project', TUNE_UP()));
  const p = await whole(live, id);
  expect(p).toMatchObject({ name: 'Mower tune-up', activity: 'Home repair', status: 'planned', notes: 'Sizes are from the owner\'s manual.\nAdded by Claude' });
  expect(p.steps.map((s) => s.text)).toEqual(['Take off the spark plug wire', 'Tip out the old oil', 'Put in the new air filter']);
  expect(p.uses).toMatchObject([
    { what: 'Socket set', thing_id: socket, where: 'Garage' },
    { what: 'Engine oil', thing_id: oil, amount: '5 quart', have: '4 quart', short_by: '1 quart', where: 'Garage' },
    { what: 'Air filter', to_get: true, note: 'Fits the small engine' },
  ]);
  expect(p.uses[0]).not.toHaveProperty('to_get');
  expect(p.costs).toMatchObject([{ what: 'Air filter', planned_cents: 899 }, { what: 'More oil' }]);
  expect(p.budget).toEqual({ planned_cents: 899, spent_cents: 0, left_cents: 0 });
  // Setting it up takes nothing out of what they keep.
  expect((await inventory(db, ana, clock).getItem(oil)).quantity).toBe(4);
  // The list says how far along it is, and what is next.
  const list = JSON.parse(await call(live, 'get_projects')) as { projects: Record<string, unknown>[] };
  expect(list.projects[0]).toMatchObject({ id, steps_done: '0 of 3', next_step: 'Take off the spark plug wire' });
  const log = (await connector(db, ana, clock).status()).log;
  expect(log.map((l) => [l.kind, l.what])).toEqual([['read', 'Read your projects'], ['read', 'Read a project: Mower tune-up'], ['add', 'Added a project: Mower tune-up (steps: 3, uses: 3, costs: 2)']]);
});

it('adds nothing at all when one part is wrong', async () => {
  const live = await connection(ana, { add: true });
  const bad: [Record<string, unknown>, number, RegExp][] = [
    [{ steps: ['Tip it', '  '] }, 400, /Step 2 has no words/],
    [{ steps: 'Tip it' }, 400, /"steps" is a list/],
    [{ steps: ['x'.repeat(301)] }, 400, /300 characters at most/],
    [{ steps: Array.from({ length: 61 }, () => 'x') }, 400, /at most 60/],
    [{ uses: [{ thing_id: 9999 }] }, 404, /No thing has the id 9999/],
    [{ uses: [{ thing_id: socket, name: 'Socket set' }] }, 400, /not both/],
    [{ uses: [{ note: 'the big one' }] }, 400, /not both/],
    [{ uses: [{ thing_id: socket }, { thing_id: socket }] }, 400, /twice/],
    [{ uses: [{ name: 'Rags', amount: 0 }] }, 400, /more than 0/],
    [{ uses: [{ name: ' socket SET ' }] }, 409, new RegExp(`already own.*thing_id ${socket}`)],
    [{ costs: [{ planned_cents: 100 }] }, 400, /"what" is needed/],
    [{ costs: [{ what: 'Air filter', planned_cents: 8.99 }] }, 400, /planned_cents/],
    [{ notes: 'x'.repeat(8001) }, 400, /8000 characters at most/],
  ];
  for (const [parts, status, words] of bad) await expect(call(live, 'add_project', { name: 'Mower tune-up', steps: ['Take off the spark plug wire'], ...parts })).rejects.toEqual(problem(status, words));
  expect(await projects(db, ana, clock).listProjects()).toEqual([]);

  const id = idIn(await call(live, 'add_project', { name: 'Mower tune-up', steps: ['Take off the spark plug wire'] }));
  await expect(call(live, 'add_to_project', { id, steps: ['Tip it'], uses: [{ thing_id: 9999 }] })).rejects.toEqual(problem(404));
  await expect(call(live, 'add_to_project', { id })).rejects.toEqual(problem(400));
  expect((await whole(live, id)).steps).toHaveLength(1);
  expect((await connector(db, ana, clock).status()).log.filter((l) => l.kind === 'add')).toHaveLength(1);
});

it('adds to a project that is there, says who added it, and does not put a thing on twice', async () => {
  const live = await connection(ana, { add: true });
  const id = idIn(await call(live, 'add_project', { name: 'Mower tune-up', steps: ['Take off the spark plug wire'], uses: [{ thing_id: socket }] }));
  await call(live, 'add_to_project', { id, steps: ['Check for leaks'], uses: [{ name: 'Rags', note: 'Old ones' }], costs: [{ what: 'Rags', planned_cents: 300 }] });
  const p = await whole(live, id);
  expect(p.steps.map((s) => s.text)).toEqual(['Take off the spark plug wire', 'Check for leaks']);
  expect(p.uses[1]).toMatchObject({ what: 'Rags', note: 'Old ones. Added by Claude' });
  expect(p.costs[0]).toMatchObject({ what: 'Rags', planned_cents: 300, note: 'Added by Claude' });
  await expect(call(live, 'add_to_project', { id, uses: [{ thing_id: socket }] })).rejects.toEqual(problem(409, /already on this project/));
});

it('keeps each new tool behind its own section and tick', async () => {
  const names = (ticks: Partial<Live>) => connectionTools({ sections: ['projects'], may_add: false, ...ticks }).map((t) => t.name);
  expect(names({})).toEqual(['get_projects', 'get_project', 'get_trash']);
  expect(names({ may_add: true })).toEqual(['get_projects', 'get_project', 'add_project', 'add_to_project', 'get_trash', 'bring_back']);
  expect(names({ may_edit: true })).toEqual(['get_projects', 'get_project', 'change_project', 'change_project_step', 'change_project_use', 'change_project_cost', 'get_trash']);
  expect(names({ may_remove: true })).toEqual(['get_projects', 'get_project', 'remove_from_project', 'remove_project', 'get_trash']);
  expect(names({ sections: ['things'], may_add: true, may_edit: true, may_remove: true }).filter((n) => /project/.test(n))).toEqual([]);
  expect(['get_project', 'add_to_project', 'change_project_step', 'change_project_use', 'change_project_cost', 'remove_from_project'].map(toolKind)).toEqual(['read', 'add', 'change', 'change', 'change', 'remove']);
  const removing = connectionTools({ sections: ['projects'], may_add: false, may_remove: true }).find((t) => t.name === 'remove_from_project')!;
  expect(removing.description).toMatch(/only when the person asked/i);
  expect(removing.annotations.destructiveHint).toBe(true);

  const id = idIn(await call(await connection(ana, { add: true }), 'add_project', TUNE_UP()));
  const reader = await connection(ana);
  const p = await whole(reader, id);
  for (const [tool, args] of [
    ['add_to_project', { id, steps: ['x'] }], ['change_project_step', { id: p.steps[0]!.id, done: true }], ['change_project_use', { id: p.uses[0]!.id, note: 'x' }],
    ['change_project_cost', { id: p.costs[0]!.id, what: 'x' }], ['remove_from_project', { step_ids: [p.steps[0]!.id] }],
  ] as const) await expect(call(reader, tool, args)).rejects.toEqual(problem(403));
});

it('says nothing from Things, and links nothing from it, when Things is not checked', async () => {
  const id = idIn(await call(await connection(ana, { add: true }), 'add_project', TUNE_UP()));
  const live = await connection(ana, { sections: ['projects'], add: true, edit: true });
  const p = await whole(live, id);
  expect(p.uses[1]).toMatchObject({ what: 'Engine oil', amount: '5 quart', short_by: '1 quart' });
  for (const use of p.uses) for (const key of ['thing_id', 'where', 'have']) expect(use).not.toHaveProperty(key);
  expect(JSON.stringify(p)).not.toContain('Garage');
  await expect(call(live, 'add_to_project', { id, uses: [{ thing_id: oil }] })).rejects.toEqual(problem(403, /not allowed to use Things/));
  await expect(call(live, 'change_project_use', { id: p.uses[2]!.id, thing_id: oil })).rejects.toEqual(problem(403));
  // Nor does a name say whether they own it.
  await call(live, 'add_to_project', { id, uses: [{ name: 'Socket set' }] });
  expect((await whole(live, id)).uses).toHaveLength(4);
});

it('checks off, rewords and moves a step', async () => {
  const live = await connection(ana, { add: true, edit: true });
  const id = idIn(await call(live, 'add_project', TUNE_UP()));
  const [warm, loosen, filter] = (await whole(live, id)).steps as [Part, Part, Part];
  expect(await call(live, 'change_project_step', { id: warm.id, done: true })).toBe('Checked off the step: Take off the spark plug wire.');
  await call(live, 'change_project_step', { id: filter.id, text: 'Oil the seal, then put in the new air filter', place: 2 });
  expect((await whole(live, id)).steps).toEqual([
    { id: warm.id, text: 'Take off the spark plug wire', done_on: '2046-03-05' }, { id: filter.id, text: 'Oil the seal, then put in the new air filter' }, { id: loosen.id, text: 'Tip out the old oil' },
  ]);
  await call(live, 'change_project_step', { id: warm.id, done: false, place: 200 });
  expect((await whole(live, id)).steps.map((s) => s.id)).toEqual([filter.id, loosen.id, warm.id]);
  expect((await whole(live, id)).steps[2]).not.toHaveProperty('done_on');
  for (const args of [{}, { done: 'yes' }, { text: '' }, { place: 0 }, { text: 'x'.repeat(301) }]) await expect(call(live, 'change_project_step', { id: warm.id, ...args })).rejects.toEqual(problem(400));
  await expect(call(live, 'change_project_step', { id: 9999, done: true })).rejects.toEqual(problem(404));
});

it('links a part once they have it, and changes an amount, but never what was already used', async () => {
  const live = await connection(ana, { add: true, edit: true });
  const id = idIn(await call(live, 'add_project', TUNE_UP()));
  const uses = (await whole(live, id)).uses;
  const filter = idIn(await call(live, 'add_thing', { name: 'Air filter, small', kind: 'Tools', amount: 2, place: 'Garage' }));
  await call(live, 'change_project_use', { id: uses[2]!.id, thing_id: filter });
  await call(live, 'change_project_use', { id: uses[1]!.id, amount: 4 });
  const after = (await whole(live, id)).uses;
  expect(after[2]).toMatchObject({ what: 'Air filter, small', thing_id: filter, amount: '1', where: 'Garage', note: 'Fits the small engine' });
  expect(after[2]).not.toHaveProperty('to_get');
  expect(after[1]).toMatchObject({ amount: '4 quart' });
  expect(after[1]).not.toHaveProperty('short_by');
  await call(live, 'change_project_use', { id: uses[2]!.id, amount: null, note: null });
  expect((await whole(live, id)).uses[2]).not.toHaveProperty('amount');
  await projects(db, ana, clock).useLine(uses[1]!.id);
  await expect(call(live, 'change_project_use', { id: uses[1]!.id, amount: 1 })).rejects.toEqual(problem(409));
  await expect(call(live, 'change_project_use', { id: uses[1]!.id, thing_id: socket })).rejects.toEqual(problem(409));
});

it('changes a planned cost, and leaves a paid one alone, because it is spending too', async () => {
  const live = await connection(ana, { add: true, edit: true, remove: true });
  const id = idIn(await call(live, 'add_project', TUNE_UP()));
  const [filter, quart] = (await whole(live, id)).costs as [Part, Part];
  await call(live, 'change_project_cost', { id: quart.id, planned_cents: 1200, what: 'Oil' });
  expect((await whole(live, id)).costs[1]).toMatchObject({ what: 'Oil', planned_cents: 1200 });
  await call(live, 'change_project_cost', { id: quart.id, planned_cents: null });
  expect((await whole(live, id)).costs[1]).not.toHaveProperty('planned_cents');
  await projects(db, ana, clock).payCost(filter.id, 950);
  expect((await whole(live, id)).costs[0]).toMatchObject({ planned_cents: 899, paid_cents: 950, paid_on: '2046-03-05' });
  await expect(call(live, 'change_project_cost', { id: filter.id, planned_cents: 1 })).rejects.toEqual(problem(409, /already paid/));
  await expect(call(live, 'remove_from_project', { cost_ids: [quart.id, filter.id] })).rejects.toEqual(problem(409));
  expect((await whole(live, id)).costs).toHaveLength(2);
  expect(await db.all('SELECT cents FROM money_entries')).toEqual([{ cents: 950 }]);
});

it('removes steps, uses and costs to the trash, notes it for the person in charge, and each can come back', async () => {
  const live = await connection(ana, { add: true, remove: true });
  const id = idIn(await call(live, 'add_project', TUNE_UP()));
  const p = await whole(live, id);
  await expect(call(live, 'remove_from_project', {})).rejects.toEqual(problem(400));
  await expect(call(live, 'remove_from_project', { step_ids: [p.steps[0]!.id, 9999] })).rejects.toEqual(problem(404));
  expect((await whole(live, id)).steps).toHaveLength(3);
  await call(live, 'remove_from_project', { step_ids: [p.steps[1]!.id], use_ids: [p.uses[0]!.id], cost_ids: [p.costs[0]!.id] });
  const after = await whole(live, id);
  expect([after.steps.length, after.uses.length, after.costs.length]).toEqual([2, 2, 1]);
  // The tool itself stays in their things.
  expect((await inventory(db, ana, clock).getItem(socket)).name).toBe('Socket set');
  const binned = await trashOf(db, ana, clock());
  expect(binned.map((t) => [t.area, t.label]).sort()).toEqual([['Projects', 'Air filter'], ['Projects', 'Socket set'], ['Projects', 'Tip out the old oil']]);
  expect(await db.all('SELECT owner_id, by_name, area, count FROM ai_removals')).toEqual([{ owner_id: ana, by_name: 'Claude', area: 'Projects', count: 3 }]);
  for (const one of binned) await bringBack(db, ana, one.id);
  expect((await whole(live, id)).steps.map((s) => s.text)).toEqual(TUNE_UP().steps);
  expect((await whole(live, id)).uses).toHaveLength(3);
});

it('never reads, links, changes or removes a gun on a project, and never says one is there', async () => {
  const things = inventory(db, ana, clock);
  await ready(things, ...SETS.hunting);
  const rifle = (await things.createItem({ kind_id: (await things.listKinds()).find((k) => k.name === 'Firearms')!.id, name: 'Quillrifle' })).id;
  const live = await connection(ana, { add: true, edit: true, remove: true });
  const id = idIn(await call(live, 'add_project', { name: 'Clean the shed' }));
  const line = (await projects(db, ana, clock).addLine(id, { item_id: rifle })).lines[0]!.id;
  expect(await call(live, 'get_project', { id })).not.toContain('Quillrifle');
  await expect(call(live, 'add_to_project', { id, uses: [{ thing_id: rifle }] })).rejects.toEqual(problem(404));
  // By its name, it is taken as something to get, like any other word: nothing says it is owned.
  expect(await call(live, 'add_to_project', { id, uses: [{ name: 'Quillrifle' }] })).not.toMatch(/own/);
  expect(await call(live, 'get_project', { id })).not.toContain('Quillrifle');
  await expect(call(live, 'change_project_use', { id: line, note: 'x' })).rejects.toEqual(problem(404));
  await expect(call(live, 'remove_from_project', { use_ids: [line] })).rejects.toEqual(problem(404));
});

it("never reaches another person's project, or links a thing that is gone", async () => {
  const hers = await connection(ana, { add: true });
  const id = idIn(await call(hers, 'add_project', TUNE_UP()));
  const p = await whole(hers, id);
  const his = await connection(bob, { add: true, edit: true, remove: true });
  await expect(call(his, 'get_project', { id })).rejects.toEqual(problem(404));
  await expect(call(his, 'add_to_project', { id, steps: ['x'] })).rejects.toEqual(problem(404));
  await expect(call(his, 'change_project_step', { id: p.steps[0]!.id, done: true })).rejects.toEqual(problem(404));
  await expect(call(his, 'change_project_use', { id: p.uses[0]!.id, note: 'x' })).rejects.toEqual(problem(404));
  await expect(call(his, 'change_project_cost', { id: p.costs[0]!.id, what: 'x' })).rejects.toEqual(problem(404));
  await expect(call(his, 'remove_from_project', { step_ids: [p.steps[0]!.id] })).rejects.toEqual(problem(404));
  await expect(call(his, 'add_project', { name: 'Mine', uses: [{ thing_id: socket }] })).rejects.toEqual(problem(404));
  await db.run("UPDATE items SET gone_on = '2046-03-01' WHERE id = ?", [socket]);
  await expect(call(hers, 'add_project', { name: 'Again', uses: [{ thing_id: socket }] })).rejects.toEqual(problem(404));
});

it('reads long notes in part, and will not write over the part that was not read', async () => {
  const live = await connection(ana, { edit: true });
  const p = await projects(db, ana, clock).createProject({ name: 'Rebuild', notes: 'n'.repeat(9000) });
  const read = await whole(live, p.id);
  expect([read.notes!.length, read.notes_cut_short]).toEqual([8000, true]);
  await expect(call(live, 'change_project', { id: p.id, notes: 'short' })).rejects.toEqual(problem(409));
  await call(live, 'change_project', { id: p.id, status: 'active' });
  expect((await projects(db, ana, clock).getProject(p.id)).notes).toHaveLength(9000);
});

it('tells an AI app how to set up a repair, naming only the tools this connection has', () => {
  const say = (ticks: Partial<Live>) => connectorInstructions({ sections: ['things', 'projects'], may_add: false, ...ticks });
  expect(say({})).not.toMatch(/repair/);
  expect(say({ sections: ['kitchen'], may_add: true })).not.toMatch(/repair/);
  const full = say({ may_add: true, may_edit: true });
  expect(full).toMatch(/^Life Is is a private home organizer/);
  for (const words of [/To set up a repair/, /find_things/, /add_project once/, /thing_id/, /Never guess a size/, /add_thing/, /change_project_step/]) expect(full).toMatch(words);
  expect(say({ may_add: true })).not.toMatch(/change_project_step/);
  expect(say({ sections: ['projects'], may_add: true })).not.toMatch(/find_things|add_thing|thing_id/);
  expect(full).not.toMatch(/—/);
  // Every tool it names is one this connection has.
  const has = connectionTools({ sections: ['things', 'projects'], may_add: true, may_edit: true }).map((t) => t.name);
  for (const named of full.match(/\b(get|add|change|remove|find)_[a-z_]+/g)!) expect(has).toContain(named);
});

it('a step can carry a spec, which is read back, changed and cleared', async () => {
  const live = await connection(ana, { add: true, edit: true });
  const id = idIn(await call(live, 'add_project', { name: 'Oil change', steps: [{ text: 'Tighten the drain plug', spec: '25 ft-lb' }, { text: 'Wipe up' }, 'Check for leaks'] }));
  const read = async () => (await projects(db, ana, clock).getProject(id)).steps.map((s) => [s.text, s.spec]);
  expect(await read()).toEqual([['Tighten the drain plug', '25 ft-lb'], ['Wipe up', null], ['Check for leaks', null]]);
  expect((await call(live, 'get_project', { id }))).toContain('25 ft-lb');
  const step = (await projects(db, ana, clock).getProject(id)).steps[0]!.id;
  await call(live, 'change_project_step', { id: step, spec: '18 ft-lb' });
  expect((await read())[0]).toEqual(['Tighten the drain plug', '18 ft-lb']);
  await call(live, 'change_project_step', { id: step, spec: null });
  expect((await read())[0]).toEqual(['Tighten the drain plug', null]);
  await expect(call(live, 'add_to_project', { id, steps: [{ text: 'x', spec: 'y'.repeat(121) }] })).rejects.toEqual(problem(400, /120 characters at most/));
});
