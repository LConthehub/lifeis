/** Use Life Is from your AI app: what a connection may read and add, what is never reachable, the log, and who may touch what. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { calendar } from '../src/calendar.ts';
import {
  CONNECTOR_SERVICE, RESULT_LIMIT, UNUSED_DAYS, callTool, checkConnection, connectionTools, connector, householdOn, stillLive,
  type Live, type SectionId,
} from '../src/connector.ts';
import { goals } from '../src/goals.ts';
import { holidays } from '../src/holidays.ts';
import { inventory } from '../src/inventory.ts';
import { kitchen } from '../src/kitchen.ts';
import { shopping } from '../src/shopping.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { measures } from '../src/measures.ts';
import { mediaLists } from '../src/mediaLists.ts';
import { money } from '../src/money.ts';
import { plans } from '../src/plans.ts';
import { projects } from '../src/projects.ts';
import { wishlist } from '../src/wishlist.ts';
import { bringBack, trashOf } from '../src/trash.ts';
import { memoryDb } from './memoryDb.ts';
import { SETS, ready } from './ready.ts';

let db: Db;
let boss: number;
let ana: number;
let bob: number;
let now = Date.UTC(2046, 2, 5, 10, 0, 0);
const clock = Object.assign(() => new Date(now), { today: () => new Date(now).toISOString().slice(0, 10) });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const ALL: SectionId[] = ['kitchen', 'calendar', 'things', 'projects', 'lists', 'money'];

// Words that appear nowhere they are allowed to, so finding one in an answer is a leak.
const NEVER = ['Quillrifle', 'Quillrounds', 'Quillfeather', 'Zebrafeather', 'Zorbtron', 'alarm4455', 'SECRETNOTE', 'Dentistsecret'];

async function person(name: string, admin = false): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, is_admin, created_at) VALUES (?, 'x', ?, 'now')", [name, admin ? 1 : 0])).lastId;
}
/** A made connection, as the server would have written it. */
async function connection(owner: number, sections: SectionId[], mayAdd = false, name = 'Claude on my iPad', extra: { last?: string | null; made?: string; pantry?: boolean; tidy?: boolean; trash?: boolean } = {}): Promise<Live> {
  // "It may move pantry items to the trash" is checked unless the person unchecks it, as the database starts it.
  const made = await db.run(
    `INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, may_change_pantry, may_tidy_groceries, ${extra.trash === false ? 'may_trash_pantry, ' : ''}access_hash, refresh_hash, created_at, last_used_on) VALUES (?, 'c1', 'Claude', ?, ?, ?, ?, ?, ${extra.trash === false ? '0, ' : ''}'aaa', 'bbb', ?, ?)`,
    [owner, name, sections.join(','), mayAdd ? 1 : 0, extra.pantry ? 1 : 0, extra.tidy ? 1 : 0, extra.made ?? '2046-03-01T10:00:00+00:00', extra.last ?? null]);
  const row = await db.get<{ may_trash_pantry: number }>('SELECT may_trash_pantry FROM ai_connections WHERE id = ?', [made.lastId]);
  return { id: made.lastId, owner, name, sections, may_add: mayAdd, may_change_pantry: extra.pantry === true, may_tidy_groceries: extra.tidy === true, may_trash_pantry: row!.may_trash_pantry === 1 };
}
const call = (live: Live, tool: string, args: Record<string, unknown> = {}) => callTool(db, clock, live, tool, args);
const info = (who: number) => connector(db, who, clock);

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  now = Date.UTC(2046, 2, 5, 10, 0, 0);
  boss = await person('boss', true);
  ana = await person('ana');
  bob = await person('bob');
});

/** Ana's household, with a recognizable word in everything that must never come out. */
async function fill() {
  const k = kitchen(db, ana, clock);
  await k.createRecipe({ title: 'Plum cake', ingredients_text: '3 plums\n1 cup flour' });
  await k.addGrocery({ label: 'oat milk' });
  await k.addPlan({ day: '2046-03-06', meal: 'dinner', title: 'Soup night' });
  await calendar(db, ana, clock).createEvent({ title: 'Piano lesson', day: '2046-03-07', time: '16:00', note: 'SECRETNOTE' });
  const cal = (await db.run("INSERT INTO followed_calendars (owner_id, name, url, show, zone, created_at) VALUES (?, 'Work', 'https://x.example/c.ics', 'titles', 'UTC', 'now')", [ana])).lastId;
  await db.run("INSERT INTO followed_events (calendar_id, day, time, title) VALUES (?, '2046-03-08', '09:00', 'Dentistsecret')", [cal]);
  const things = inventory(db, ana, clock);
  await ready(things, ...SETS.hunting);
  const kinds = await things.listKinds();
  const rifle = (await things.createItem({ kind_id: kinds.find((x) => x.name === 'Firearms')!.id, name: 'Quillrifle' })).id;
  await things.createItem({ kind_id: kinds.find((x) => x.name === 'Ammunition')!.id, name: 'Quillrounds' });
  const tools = (await things.createKind({ name: 'Tools' })).find((x) => x.name === 'Tools')!;
  await things.createItem({ kind_id: tools.id, name: 'Cordless drill' });
  const making = projects(db, ana, clock);
  const shed = await making.createProject({ name: 'Garden shed' });
  await making.addLine(shed.id, { label: 'Plywood' });
  await making.addLine(shed.id, { item_id: rifle });
  await measures(db, ana, clock).create({ name: 'Quillfeather', unit: 'zorbs' });
  await db.run("INSERT INTO manual_entries (owner_id, section, title, body, private, sort_order, created_at, updated_at) VALUES (?, 'wifi', 'Wi-Fi Zorbtron', 'alarm4455', 0, 0, 'now', 'now')", [ana]);
  const food = (await money(db, ana, clock).addCategory({ name: 'Food', monthly_cents: 50_000 })).id;
  await money(db, ana, clock).addEntry({ label: 'Milk run', cents: 450, category_id: food, day: '2046-03-02' });
  const holiday = await holidays(db, ana, clock).create({ name: 'Thanksgiving', rule: { kind: 'weekday', month: 11, weekday: 4, nth: 4 } });
  const plan = holiday.years[0]!.plan_id;
  await holidays(db, ana, clock).addGift(plan, { who: 'Maya', idea: 'Zebrafeather' });
  const gift = (await holidays(db, ana, clock).year(plan)).gifts[0]!.id;
  await holidays(db, ana, clock).updateGift(gift, { status: 'bought', cents: 1234 });
  await mediaLists(db, ana, clock).create({ name: 'Weekend films' });
}

const READS = ['get_grocery_list', 'get_meals', 'get_pantry', 'find_recipes', 'get_calendar', 'find_things', 'get_projects', 'get_lists', 'get_spending'];

it('says plainly what is sent, and to whom', () => {
  expect(CONNECTOR_SERVICE.name).toBe('Use Life Is from your AI app');
  expect(CONNECTOR_SERVICE.sends).toMatch(/Only when the AI app asks/);
  expect(CONNECTOR_SERVICE.sends).toMatch(/company that makes that AI app, through that company's servers/);
  expect(CONNECTOR_SERVICE.sends).toMatch(/Nothing is sent at any other time/);
  expect(CONNECTOR_SERVICE.sends).not.toMatch(/—/);
});

it('lists tools by the sections ticked, and adds only with the tick too', () => {
  const names = (sections: SectionId[], may_add: boolean) => connectionTools({ sections, may_add, may_trash_pantry: false }).map((t) => t.name);
  expect(names([], true)).toEqual([]);
  expect(names(['kitchen'], false)).toEqual(['get_grocery_list', 'get_meals', 'get_pantry', 'find_recipes', 'get_trash']);
  expect(names(['kitchen'], true)).toEqual(['get_grocery_list', 'get_meals', 'get_pantry', 'find_recipes', 'add_groceries', 'add_to_pantry', 'add_meals', 'add_recipe', 'get_trash', 'bring_back']);
  expect(names(['calendar', 'lists'], true)).toEqual(['get_calendar', 'get_lists', 'add_event', 'add_reminder', 'add_to_list', 'get_trash', 'bring_back']);
  expect(names(['money'], true)).toEqual(['get_spending', 'add_spending', 'get_trash', 'bring_back']);
  expect(names(['things', 'projects'], true)).toEqual(['find_things', 'get_projects', 'get_project', 'add_place', 'add_thing', 'make_stickers', 'add_project', 'add_to_project', 'get_trash', 'bring_back']);
  expect(names(ALL, true)).toHaveLength(25);
  expect(connectionTools({ sections: ['kitchen'], may_add: true, may_trash_pantry: true }).map((t) => t.name)).toEqual(['get_grocery_list', 'get_meals', 'get_pantry', 'find_recipes', 'add_groceries', 'add_to_pantry', 'add_meals', 'add_recipe', 'remove_from_pantry', 'get_trash', 'bring_back']);
  for (const t of connectionTools({ sections: ALL, may_add: true, may_change_pantry: true })) {
    expect(t.annotations).toMatchObject({ destructiveHint: false, openWorldHint: false, readOnlyHint: t.name.startsWith('add_') || t.name.startsWith('change_') || t.name.startsWith('make_') || t.name === 'bring_back' ? false : true });
    expect(t.description + t.title).not.toMatch(/—/);
  }
});

it('refuses a read outside the ticked sections, an add without the tick, and a tool that is not there', async () => {
  const live = await connection(ana, ['kitchen']);
  await expect(call(live, 'get_calendar')).rejects.toEqual(problem(403));
  await expect(call(live, 'get_spending')).rejects.toEqual(problem(403));
  await expect(call(live, 'add_groceries', { items: ['milk'] })).rejects.toEqual(problem(403)); // section ticked, "may add" not
  const adder = await connection(ana, ['calendar'], true);
  await expect(call(adder, 'add_groceries', { items: ['milk'] })).rejects.toEqual(problem(403)); // "may add", but not the kitchen
  await expect(call(adder, 'delete_everything')).rejects.toEqual(problem(404));
  await expect(call(adder, 'add_event', { title: '', day: '2046-03-09' })).rejects.toEqual(problem(400));
  await expect(call(adder, 'add_event', { title: 'x', day: 'tomorrow' })).rejects.toEqual(problem(400));
  expect((await info(ana).status()).log).toEqual([]); // a refusal is not a line in the log
});

it('never shows guns, ammunition, measures, gifts, the house manual or calendar notes, with everything ticked', async () => {
  await fill();
  const live = await connection(ana, ALL, true);
  let all = '';
  for (const tool of READS) all += await call(live, tool, tool === 'find_recipes' ? {} : {});
  all += await call(live, 'find_things', { query: 'quill' });
  all += await call(live, 'get_calendar', { days: 31 });
  const squeezed = all.replace(/[\s-]+/g, '');
  for (const word of NEVER) expect([word, squeezed.includes(word.replace(/-/g, ''))]).toEqual([word, false]);
  // What is allowed is there.
  for (const word of ['oat milk', 'Plum cake', 'Soup night', 'Piano lesson', 'Cordless drill', 'Garden shed', 'Plywood', 'Milk run', 'Weekend films', 'busy']) expect([word, all.includes(word)]).toEqual([word, true]);
});

it("tells the AI app a project's picture captions and whether each is Idea or Mine, and never the pictures", async () => {
  await fill();
  const shed = (await projects(db, ana, clock).listProjects()).find((p) => p.name === 'Garden shed')!;
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  await projects(db, ana, clock).keepPicture(shed.id, png, 'idea', 'Roof with a slope');
  await projects(db, ana, clock).keepPicture(shed.id, png, 'mine', 'Walls up');
  await projects(db, ana, clock).linkPicture(shed.id, '8a5c3e5e-1c2d-4c7e-9b1a-2f3d4e5f6a7b', 'mine');
  const text = await call(await connection(ana, ['projects']), 'get_projects');
  const garden = JSON.parse(text).projects.find((p: { name: string }) => p.name === 'Garden shed');
  expect(garden.pictures).toEqual([{ kind: 'Idea', caption: 'Roof with a slope' }, { kind: 'Mine', caption: 'Walls up' }, { kind: 'Mine' }]);
  expect(text).not.toMatch(/8a5c3e5e|image\/png|base64/);
});

it('shows other calendars as busy and nothing more, and no note on an event', async () => {
  await fill();
  const out = JSON.parse(await call(await connection(ana, ['calendar']), 'get_calendar', { days: 14 }));
  expect(out.calendar).toContainEqual({ day: '2046-03-08', time: '09:00', what: 'busy' });
  expect(out.calendar).toContainEqual({ id: expect.any(Number), day: '2046-03-07', time: '16:00', kind: 'event', title: 'Piano lesson' });
});

it('keeps meals off the calendar unless the kitchen is ticked too', async () => {
  await fill();
  const alone = await call(await connection(ana, ['calendar']), 'get_calendar', { days: 14 });
  expect(alone).not.toContain('Soup night');
  const both = await call(await connection(ana, ['calendar', 'kitchen']), 'get_calendar', { days: 14 });
  expect(both).toContain('Soup night');
});

it('leaves the gift out of spending and out of its totals', async () => {
  await fill();
  const out = JSON.parse(await call(await connection(ana, ['money']), 'get_spending'));
  expect(out.spent_on.map((e: { what: string }) => e.what)).toEqual(['Milk run']);
  expect(out.in_no_category).toBe(0);
  expect(out.total_spent).toBe(450);
  expect(out.categories).toEqual([{ name: 'Food', planned: 50_000, spent: 450, left: 49_550 }]);
  await expect(call(await connection(ana, ['money']), 'get_spending', { month: 'March' })).rejects.toEqual(problem(400));
});

it('leaves a gift out of spending and its totals on a plain plan and on a holiday year, with and without a goal', async () => {
  await fill();
  const mine = holidays(db, ana, clock);
  const plain = await plans(db, ana, clock).create({ name: 'Maya birthday', start_day: '2046-03-20' });
  await mine.addGift(plain.id, { who: 'Maya', idea: 'Quillkite' });
  const gift = (await db.get<{ id: number }>('SELECT id FROM holiday_gifts WHERE plan_id = ?', [plain.id]))!.id;
  await mine.updateGift(gift, { status: 'bought', cents: 1800 });
  const year = (await db.get<{ plan_id: number }>('SELECT plan_id FROM holiday_years LIMIT 1'))!.plan_id;
  const check = async () => {
    const out = JSON.parse(await call(await connection(ana, ['money']), 'get_spending'));
    expect(JSON.stringify(out)).not.toMatch(/Quillkite|gift/i);
    expect(out.spent_on.map((e: { what: string }) => e.what)).toEqual(['Milk run']);
    expect(out.in_no_category).toBe(0);
    expect(out.total_spent).toBe(450);
    expect(out.categories).toEqual([{ name: 'Food', planned: 50_000, spent: 450, left: 49_550 }]);
  };
  await check(); // no goal on either plan
  await goals(db, ana, clock).start({ plan_id: plain.id, target_cents: 5000 });
  await goals(db, ana, clock).start({ plan_id: year, target_cents: 5000 });
  await check(); // a goal on each
});

it('keeps an answer within the limit by shortening the longest list, and says so', async () => {
  const rows = Array.from({ length: 3000 }, (_, i) => `(${ana}, 'Item number ${i} with a long enough name to take up room', 0, 'now')`).join(',');
  await db.run(`INSERT INTO grocery (owner_id, label, done, created_at) VALUES ${rows}`);
  const out = await call(await connection(ana, ['kitchen']), 'get_grocery_list');
  expect(out.length).toBeLessThanOrEqual(RESULT_LIMIT);
  const parsed = JSON.parse(out);
  expect(parsed.note).toMatch(/shortened/);
  expect(parsed.grocery_list.length).toBeLessThan(3000);
});

it('adds groceries for a store: sets new lines, fills an empty store on old ones, keeps another, refuses an unknown store', async () => {
  const k = kitchen(db, ana, clock);
  await k.addGrocery({ label: 'oat milk' });
  await k.addGrocery({ label: 'eggs' });
  const live = await connection(ana, ['kitchen'], true, 'Claude on my iPad');
  const storeOf = async (label: string) => (await db.get<{ store: string | null }>('SELECT store FROM grocery WHERE owner_id = ? AND label = ?', [ana, label]))!.store;
  // A store the person has not used: nothing is added until the helper says it is new.
  await expect(call(live, 'add_groceries', { items: ['adapter'], store: 'Ace' })).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/no store called "Ace".*new_store/) });
  expect(await db.all('SELECT id FROM grocery WHERE owner_id = ? AND label = ?', [ana, 'adapter'])).toHaveLength(0);
  const said = await call(live, 'add_groceries', { items: ['adapter', 'plumber tape', 'oat milk'], store: 'Ace', new_store: true });
  expect(said).toMatch(/^Added to the grocery list for Ace: .*adapter.*plumber tape/);
  expect(said).toMatch(/oat milk on the list is now set to Ace too/);
  expect([await storeOf('adapter'), await storeOf('plumber tape'), await storeOf('oat milk'), await storeOf('eggs')]).toEqual(['Ace', 'Ace', 'Ace', null]);
  // Ace is on the list of stores now, so any spelling finds it. A line set to Ace is not moved to another store.
  await call(live, 'add_groceries', { items: ['milk'], store: 'Costco', new_store: true });
  const again = await call(live, 'add_groceries', { items: ['adapter', 'eggs'], store: 'costco' });
  expect(again).toMatch(/adapter was already set to Ace, so it was left there/);
  expect([await storeOf('adapter'), await storeOf('eggs')]).toEqual(['Ace', 'Costco']);
  expect(await call(live, 'get_grocery_list')).toMatch(/"store": ?"Ace"/);
  // What the Shop page reads: a non-food line shows under the store, as if moved there by hand.
  await call(live, 'add_groceries', { items: ['brass hose adapter'], store: 'Ace' });
  const adapterId = (await db.get<{ id: number }>('SELECT id FROM grocery WHERE owner_id = ? AND label = ?', [ana, 'brass hose adapter']))!.id;
  const line = (await shopping(db, ana, clock).summary()).lines.find((l) => l.id === adapterId)!;
  expect([line.store, line.moved_to]).toEqual(['Ace', 'Ace']);
  // Without a store, nothing about stores changes.
  await call(live, 'add_groceries', { items: ['bread'] });
  expect(await storeOf('bread')).toBeNull();
});

it('adds groceries, marks them with the connection, adds nothing twice, and undoes exactly those rows', async () => {
  await kitchen(db, ana, clock).addGrocery({ label: 'oat milk' });
  const live = await connection(ana, ['kitchen'], true, 'Claude on my iPad');
  const said = await call(live, 'add_groceries', { items: ['oat milk', '2 lb chicken thighs', 'eggs'] });
  expect(said).toMatch(/^Added to the grocery list: .*chicken thighs.*eggs/);
  expect(said).toMatch(/One was already there/);
  const rows = await db.all<{ id: number; label: string; note: string | null }>('SELECT id, label, note FROM grocery WHERE owner_id = ? ORDER BY id', [ana]);
  expect(rows.map((r) => [r.label, r.note])).toEqual([['oat milk', null], ['chicken thighs', 'Added by Claude on my iPad'], ['eggs', 'Added by Claude on my iPad']]);
  expect(await call(live, 'add_groceries', { items: ['eggs'] })).toMatch(/already on the grocery list. Nothing was added/);
  expect(await db.all('SELECT id FROM grocery WHERE owner_id = ?', [ana])).toHaveLength(3);

  const lines = (await info(ana).status()).log;
  expect(lines.map((l) => [l.kind, l.can_undo])).toEqual([['add', false], ['add', true]]);
  expect(lines[1]!.what).toMatch(/^Added to the grocery list: .*chicken thighs/);
  // One of the two rows is gone already; undo takes away only what is still there, and never the older line.
  await db.run('DELETE FROM grocery WHERE id = ?', [rows[2]!.id]);
  await info(ana).undo(lines[1]!.id);
  expect((await db.all<{ label: string }>('SELECT label FROM grocery WHERE owner_id = ?', [ana])).map((r) => r.label)).toEqual(['oat milk']);
  expect((await info(ana).status()).log[1]).toMatchObject({ can_undo: false, undone: true });
  await expect(info(ana).undo(lines[1]!.id)).rejects.toEqual(problem(409));
  await expect(info(ana).undo(lines[0]!.id)).rejects.toEqual(problem(409)); // it added nothing
});

it('adds an event and a reminder to the calendar, once each, and undoes them', async () => {
  const live = await connection(ana, ['calendar'], true, 'Claude at work');
  expect(await call(live, 'add_event', { title: 'Dentist', day: '2046-03-09', time: '14:30' })).toBe('Added to the calendar: Dentist, 2046-03-09 at 14:30.');
  expect(await call(live, 'add_reminder', { text: 'Call Mom', when: 'tomorrow at 3pm' })).toBe('Added a reminder: Call Mom, 2046-03-06 at 15:00.');
  expect(await call(live, 'add_reminder', { text: 'Pay rent' })).toBe('Added a reminder: Pay rent, 2046-03-05.');
  expect(await call(live, 'add_event', { title: 'dentist', day: '2046-03-09', time: '14:30' })).toMatch(/already on the calendar/);
  await expect(call(live, 'add_reminder', { text: 'x', when: 'whenever' })).rejects.toEqual(problem(400));
  const events = await db.all<{ id: number; title: string; note: string | null }>('SELECT id, title, note FROM events WHERE owner_id = ? ORDER BY id', [ana]);
  expect(events.map((e) => [e.title, e.note])).toEqual([['Dentist', 'Added by Claude at work'], ['Call Mom', 'Added by Claude at work'], ['Pay rent', 'Added by Claude at work']]);
  const log = (await info(ana).status()).log;
  expect(log.filter((l) => l.can_undo)).toHaveLength(3);
  await info(ana).undo(log.find((l) => l.what.includes('Call Mom'))!.id);
  expect((await db.all<{ title: string }>('SELECT title FROM events WHERE owner_id = ? ORDER BY id', [ana])).map((e) => e.title)).toEqual(['Dentist', 'Pay rent']);
});

it('adds a title to one of the person\'s own lists, and undoes it; not to a list that is not theirs', async () => {
  const mine = await mediaLists(db, ana, clock).create({ name: 'Weekend films', shared: true });
  await mediaLists(db, bob, clock).create({ name: 'Bob only' });
  const live = await connection(ana, ['lists'], true, 'Claude');
  expect(await call(live, 'add_to_list', { list: 'weekend FILMS', title: 'Arrival', type: 'film' })).toBe('Added to the list Weekend films: Arrival.');
  expect(await call(live, 'add_to_list', { list: 'Weekend films', title: 'arrival', type: 'film' })).toMatch(/already on Weekend films/);
  await expect(call(live, 'add_to_list', { list: 'Bob only', title: 'Heat', type: 'film' })).rejects.toEqual(problem(400));
  await expect(call(live, 'add_to_list', { list: 'Weekend films', title: 'Heat', type: 'poem' })).rejects.toEqual(problem(400));
  const there = (await mediaLists(db, ana, clock).get(mine.id)).entries;
  expect(there.map((e) => [e.title, e.note])).toEqual([['Arrival', 'Added by Claude']]);
  await call(live, 'add_to_list', { list: 'Wanted', title: 'Dune', type: 'book' });
  expect((await mediaLists(db, ana, clock).all()).find((l) => l.builtin === 'wanted')!.count).toBe(1);
  const log = (await info(ana).status()).log.filter((l) => l.can_undo);
  expect(log).toHaveLength(2);
  for (const l of log) await info(ana).undo(l.id);
  expect((await mediaLists(db, ana, clock).get(mine.id)).entries).toEqual([]);
  expect((await mediaLists(db, ana, clock).all()).find((l) => l.builtin === 'wanted')!.count).toBe(0);
});

it('writes a plain line for every call, shows the newest 100 with the connection\'s name, and drops lines older than 90 days', async () => {
  await fill();
  const live = await connection(ana, ['kitchen', 'money']);
  await call(live, 'get_grocery_list');
  await call(live, 'find_recipes', { query: 'plum' });
  await call(live, 'get_spending');
  expect((await info(ana).status()).log.map((l) => [l.connection, l.kind, l.what]).reverse()).toEqual([
    ['Claude on my iPad', 'read', 'Read the grocery list'],
    ['Claude on my iPad', 'read', 'Looked up recipes for "plum"'],
    ['Claude on my iPad', 'read', 'Read your spending for 2046-03'],
  ]);
  for (let i = 0; i < 110; i += 1) await call(live, 'get_pantry');
  const shown = (await info(ana).status()).log;
  expect(shown).toHaveLength(100);
  expect(shown[0]!.what).toBe('Read the pantry');
  expect(shown[0]!.id).toBeGreaterThan(shown[99]!.id);
  // 91 days on, the next call clears the old lines.
  now += 91 * 86_400_000;
  await call(live, 'get_grocery_list');
  const later = (await info(ana).status()).log;
  expect(later.map((l) => l.what)).toEqual(['Read the grocery list']);
  expect(await db.get('SELECT COUNT(*) AS n FROM ai_log WHERE at < ?', ['2046-03-06'])).toEqual({ n: 0 });
  // Using a connection counts as using it today.
  expect(await db.get('SELECT last_used_on FROM ai_connections WHERE id = ?', [live.id])).toEqual({ last_used_on: new Date(now).toISOString().slice(0, 10) });
});

it('is live until it has gone 90 days unused, or has been ended', () => {
  const fresh = { ended_at: null, created_at: '2046-03-01T10:00:00+00:00', last_used_on: null };
  expect(UNUSED_DAYS).toBe(90);
  expect(stillLive(fresh, '2046-03-01')).toBe(true);
  expect(stillLive(fresh, '2046-05-29')).toBe(true); // day 89
  expect(stillLive(fresh, '2046-05-30')).toBe(false); // day 90: it ended
  expect(stillLive({ ...fresh, last_used_on: '2046-05-20' }, '2046-07-01')).toBe(true);
  expect(stillLive({ ...fresh, last_used_on: '2046-05-20' }, '2046-08-18')).toBe(false);
  expect(stillLive({ ...fresh, ended_at: '2046-03-02T00:00:00+00:00' }, '2046-03-02')).toBe(false);
});

it('shows each person only their own connections and log, the person in charge too, and lets nobody change another\'s', async () => {
  const mineA = await connection(ana, ['kitchen'], true, 'Ana app');
  const mineB = await connection(bob, ['kitchen'], true, 'Bob app');
  await call(mineA, 'add_groceries', { items: ['pears'] });
  await call(mineB, 'add_groceries', { items: ['plums'] });
  for (const who of [boss, ana, bob]) {
    const status = await info(who).status();
    expect(status.connections.map((c) => c.name)).toEqual(who === ana ? ['Ana app'] : who === bob ? ['Bob app'] : []);
    expect(status.log.map((l) => l.connection)).toEqual(who === ana ? ['Ana app'] : who === bob ? ['Bob app'] : []);
  }
  const bobsLine = (await info(bob).status()).log[0]!.id;
  await expect(info(boss).undo(bobsLine)).rejects.toEqual(problem(404));
  await expect(info(ana).undo(bobsLine)).rejects.toEqual(problem(404));
  await expect(info(ana).update(mineB.id, { name: 'Mine now' })).rejects.toEqual(problem(404));
  await expect(info(boss).update(mineB.id, { may_add: false })).rejects.toEqual(problem(404));
  await expect(info(ana).cutOff(mineB.id)).rejects.toEqual(problem(404));
  await expect(info(boss).cutOff(mineB.id)).rejects.toEqual(problem(404));
  expect(await db.get('SELECT ended_at, access_hash FROM ai_connections WHERE id = ?', [mineB.id])).toEqual({ ended_at: null, access_hash: 'aaa' });
  // Undo reaches only rows that are the person's own, even if a log line named another's.
  await db.run("UPDATE ai_log SET added_ids = ? WHERE owner_id = ?", [(await db.get<{ id: number }>('SELECT id FROM grocery WHERE label = ?', ['plums']))!.id, ana]);
  await info(ana).undo((await info(ana).status()).log[0]!.id);
  expect(await db.all('SELECT label FROM grocery WHERE owner_id = ?', [bob])).toEqual([{ label: 'plums' }]);
});

it('changes a connection\'s name, sections and add tick, and cuts one off while the log still names it', async () => {
  const live = await connection(ana, ['kitchen'], false, 'Old name');
  await call(live, 'get_pantry');
  const changed = await info(ana).update(live.id, { name: '  Claude in the kitchen ', sections: ['calendar', 'kitchen', 'calendar'], may_add: true });
  expect(changed).toMatchObject({ id: live.id, name: 'Claude in the kitchen', app_name: 'Claude', sections: ['kitchen', 'calendar'], may_add: true, last_used_on: '2046-03-05', ends_on: '2046-06-03' });
  expect((await info(ana).update(live.id, { may_add: false })).sections).toEqual(['kitchen', 'calendar']); // what was not sent stays
  await expect(info(ana).update(live.id, { sections: ['passwords'] })).rejects.toEqual(problem(400));
  await expect(info(ana).update(live.id, { name: '   ' })).rejects.toEqual(problem(400));
  await info(ana).cutOff(live.id);
  await info(ana).cutOff(live.id); // again is fine
  expect(await db.get('SELECT ended_at IS NOT NULL AS ended, access_hash, refresh_hash, old_refresh_hash, code_hash FROM ai_connections WHERE id = ?', [live.id]))
    .toEqual({ ended: 1, access_hash: null, refresh_hash: null, old_refresh_hash: null, code_hash: null });
  const status = await info(ana).status();
  expect(status.connections).toEqual([]);
  expect(status.log.map((l) => l.connection)).toEqual(['Claude in the kitchen']);
  await expect(info(ana).update(live.id, { name: 'Back' })).rejects.toEqual(problem(409));
});

it('ends a connection that nobody used for 90 days', async () => {
  const live = await connection(ana, ['kitchen'], false, 'Forgotten', { made: '2045-11-01T10:00:00+00:00' });
  expect((await info(ana).status()).connections.map((c) => c.id)).toEqual([]);
  expect(await db.get('SELECT ended_at IS NOT NULL AS ended, access_hash FROM ai_connections WHERE id = ?', [live.id])).toEqual({ ended: 1, access_hash: null });
});

it('is off for the household until the person in charge turns it on, and turning it off ends every connection and clears every token', async () => {
  expect(await householdOn(db)).toBe(false);
  expect((await info(ana).status()).household_on).toBe(false);
  await expect(info(ana).setHousehold(true, false)).rejects.toEqual(problem(403));
  expect(await householdOn(db)).toBe(false);
  await info(boss).setHousehold(true, true);
  expect(await householdOn(db)).toBe(true);
  expect((await info(ana).status()).household_on).toBe(true);
  const a = await connection(ana, ['kitchen']);
  const b = await connection(bob, ['calendar']);
  await db.run("UPDATE ai_connections SET code_hash = 'c', old_refresh_hash = 'o', access_expires_at = 'x' WHERE id = ?", [b.id]);
  await expect(info(bob).setHousehold(false, false)).rejects.toEqual(problem(403));
  expect((await info(bob).status()).connections).toHaveLength(1);
  await info(boss).setHousehold(false, true);
  expect(await householdOn(db)).toBe(false);
  for (const who of [a, b]) {
    expect(await db.get('SELECT ended_at IS NOT NULL AS ended, access_hash, refresh_hash, old_refresh_hash, code_hash, access_expires_at FROM ai_connections WHERE id = ?', [who.id]))
      .toEqual({ ended: 1, access_hash: null, refresh_hash: null, old_refresh_hash: null, code_hash: null, access_expires_at: null });
    expect((await info(who.owner).status()).connections).toEqual([]);
  }
});

it('tidies what the approval page sent', () => {
  expect(checkConnection({ name: '  Claude   ', sections: ['money', 'kitchen', 'kitchen'], may_add: true })).toEqual({ name: 'Claude', sections: ['kitchen', 'money'], may_add: true, may_change_pantry: false, may_tidy_groceries: false, may_trash_pantry: true, may_change_wishlist: false, may_edit: false, may_remove: false });
  expect(checkConnection({ name: 'x' })).toEqual({ name: 'x', sections: [], may_add: false, may_change_pantry: false, may_tidy_groceries: false, may_trash_pantry: true, may_change_wishlist: false, may_edit: false, may_remove: false });
  expect(checkConnection({ name: 'x', may_edit: true, may_remove: 'yes' as never })).toMatchObject({ may_edit: true, may_remove: false });
  expect(checkConnection({ name: 'x', may_tidy_groceries: true }).may_tidy_groceries).toBe(true);
  expect(checkConnection({ name: 'x', may_change_pantry: true }).may_change_pantry).toBe(true);
  expect(() => checkConnection({ name: '' })).toThrow(/name/);
  expect(() => checkConnection({ name: 'x', sections: ['mail'] })).toThrow();
});

// ---------- pantry tools ----------

const pantryRow = (name: string) => db.get<{ quantity: number | null; unit: string | null; location: string | null; expires_on: string | null }>(
  'SELECT p.quantity, p.unit, p.location, p.expires_on FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id WHERE i.name = ? AND p.owner_id = ?', [name, ana]);

it('add_to_pantry makes a new item, tops one up, and sets no day and no place', async () => {
  await kitchen(db, ana, clock).savePantry({ name: 'Flour', quantity: 2, unit: 'cup', location: 'pantry', expires_on: '2046-09-01' });
  const live = await connection(ana, ['kitchen'], true);
  const said = await call(live, 'add_to_pantry', { items: [{ name: 'flour', amount: 1, unit: 'cup' }, { name: 'Rice' }] });
  expect(said).toMatch(/^Added to the pantry: Flour \(now 3 cups?\), Rice \(now some, new\)\./);
  expect(await pantryRow('Flour')).toEqual({ quantity: 3, unit: 'cup', location: 'pantry', expires_on: '2046-09-01' }); // topped up, the rest left alone
  expect(await pantryRow('Rice')).toEqual({ quantity: null, unit: null, location: null, expires_on: null });
  expect((await db.all('SELECT id FROM pantry WHERE owner_id = ?', [ana]))).toHaveLength(2);
  expect((await info(ana).status()).log[0]).toMatchObject({ kind: 'add', can_undo: false });
  expect((await info(ana).status()).log[0]!.what).toMatch(/^Added to the pantry: Flour/);
  await expect(call(live, 'add_to_pantry', { items: [{ name: 'Oats', amount: -1 }] })).rejects.toEqual(problem(400));
  await expect(call(live, 'add_to_pantry', { items: [] })).rejects.toEqual(problem(400));
  await expect(call(live, 'add_to_pantry', { items: ['Oats'] })).rejects.toEqual(problem(400));
});

it('change_pantry sets an amount, and "used up" keeps the row at 0; it needs its own tick', async () => {
  await kitchen(db, ana, clock).savePantry({ name: 'Flour', quantity: 2, unit: 'cup', location: 'pantry', expires_on: '2046-09-01' });
  const live = await connection(ana, ['kitchen'], true, 'Claude on my iPad', { pantry: true });
  expect(await call(live, 'change_pantry', { name: 'flour', amount: 5 })).toMatch(/^Changed Flour in the pantry: now 5 cups\./);
  expect(await pantryRow('Flour')).toEqual({ quantity: 5, unit: 'cup', location: 'pantry', expires_on: '2046-09-01' });
  expect(await call(live, 'change_pantry', { name: 'Flour', used_up: true })).toMatch(/used up/);
  expect(await pantryRow('Flour')).toEqual({ quantity: 0, unit: 'cup', location: 'pantry', expires_on: '2046-09-01' }); // the row is kept
  expect(await call(live, 'change_pantry', { name: 'Flour', amount: 0 })).toMatch(/used up/);
  expect(await db.all('SELECT id FROM pantry WHERE owner_id = ?', [ana])).toHaveLength(1);
  await expect(call(live, 'change_pantry', { name: 'Sugar', amount: 1 })).rejects.toEqual(problem(400)); // not there, and not made
  expect(await db.all("SELECT id FROM ingredients WHERE name = 'Sugar'")).toHaveLength(0);
  await expect(call(live, 'change_pantry', { name: 'Flour' })).rejects.toEqual(problem(400));
  await expect(call(live, 'change_pantry', { name: 'Flour', amount: -2 })).rejects.toEqual(problem(400));
  const lines = (await info(ana).status()).log;
  expect(lines.filter((l) => l.kind === 'change')).toHaveLength(3);
  expect(lines[0]).toMatchObject({ kind: 'change', can_undo: false });
  expect(lines.find((l) => l.kind === 'change' && /5 cups/.test(l.what))).toBeTruthy();
});

it('refuses a pantry change without its own tick, even with "may add" and the kitchen; and an add without "may add"', async () => {
  await kitchen(db, ana, clock).savePantry({ name: 'Flour', quantity: 2, unit: 'cup' });
  const adder = await connection(ana, ['kitchen'], true);
  await expect(call(adder, 'change_pantry', { name: 'Flour', amount: 9 })).rejects.toMatchObject({ status: 403, message: expect.stringMatching(/may change pantry amounts.*Settings, under AI/) });
  expect((await pantryRow('Flour'))!.quantity).toBe(2);
  const reader = await connection(ana, ['kitchen'], false);
  await expect(call(reader, 'add_to_pantry', { items: [{ name: 'Oats' }] })).rejects.toEqual(problem(403));
  const changer = await connection(ana, ['kitchen'], false, 'Only changes', { pantry: true });
  await expect(call(changer, 'add_to_pantry', { items: [{ name: 'Oats' }] })).rejects.toEqual(problem(403)); // the ticks do not imply each other
  await call(changer, 'change_pantry', { name: 'Flour', amount: 4 });
  expect((await pantryRow('Flour'))!.quantity).toBe(4);
  const noKitchen = await connection(ana, ['calendar'], true, 'No kitchen', { pantry: true });
  await expect(call(noKitchen, 'add_to_pantry', { items: [{ name: 'Oats' }] })).rejects.toEqual(problem(403));
  await expect(call(noKitchen, 'change_pantry', { name: 'Flour', amount: 1 })).rejects.toEqual(problem(403));
  expect((await pantryRow('Flour'))!.quantity).toBe(4);
});

it('lists the pantry tools only to the connections allowed them, and has no tool that removes except remove_groceries and remove_from_pantry', () => {
  const names = (live: Parameters<typeof connectionTools>[0]) => connectionTools(live).map((t) => t.name);
  expect(names({ sections: ['kitchen'], may_add: true })).not.toContain('change_pantry');
  expect(names({ sections: ['kitchen'], may_add: true, may_change_pantry: false })).not.toContain('change_pantry');
  expect(names({ sections: ['kitchen'], may_add: false, may_change_pantry: true })).toEqual(['get_grocery_list', 'get_meals', 'get_pantry', 'find_recipes', 'change_pantry', 'get_trash']);
  expect(names({ sections: ['calendar'], may_add: true, may_change_pantry: true })).not.toContain('change_pantry');
  const everything = connectionTools({ sections: [...ALL, 'jottings'], may_add: true, may_change_pantry: true });
  expect(everything.map((t) => t.name).filter((n) => /delet|remov|clear|erase|drop|discard|forget|undo/i.test(n))).toEqual([]);
  for (const t of everything) expect(t.description).not.toMatch(/\b(delete|remove) (a|an|the|any|it)\b(?! (never|cannot))/i);
  const withTidy = connectionTools({ sections: ['kitchen'], may_add: false, may_change_pantry: false, may_tidy_groceries: true });
  expect(withTidy.map((t) => t.name)).toEqual(['get_grocery_list', 'get_meals', 'get_pantry', 'find_recipes', 'check_off_groceries', 'uncheck_groceries', 'remove_groceries', 'get_trash']);
  expect(names({ sections: ['kitchen'], may_add: true, may_change_pantry: true })).not.toContain('remove_groceries');
  expect(names({ sections: ['calendar'], may_add: true, may_tidy_groceries: true } as never)).not.toContain('remove_groceries');
  // Only the remove tools are flagged destructive, so the AI app asks the person before they run; both say the trash.
  expect(withTidy.filter((t) => t.annotations.destructiveHint).map((t) => t.name)).toEqual(['remove_groceries']);
  expect(withTidy.find((t) => t.name === 'remove_groceries')!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
  expect(withTidy.find((t) => t.name === 'remove_groceries')!.description).toMatch(/trash/);
  const withTrash = connectionTools({ sections: [...ALL, 'jottings'], may_add: true, may_change_pantry: true, may_tidy_groceries: true, may_trash_pantry: true });
  expect(withTrash.filter((t) => t.annotations.destructiveHint).map((t) => t.name)).toEqual(['remove_groceries', 'remove_from_pantry']);
  for (const t of withTrash.filter((x) => x.annotations.destructiveHint)) expect(t.description).toMatch(/trash, where the person can bring (it|them) back for 30 days/);
  expect(withTrash.map((t) => t.description).join(' ')).not.toMatch(/for good/);
  // The trash tick needs "may add" too: a connection that only reads never removes.
  expect(names({ sections: ['kitchen'], may_add: false, may_trash_pantry: true })).not.toContain('remove_from_pantry');
  expect(names({ sections: ['calendar'], may_add: true, may_trash_pantry: true })).not.toContain('remove_from_pantry');
  expect(withTidy.find((t) => t.name === 'check_off_groceries')!.annotations.destructiveHint).toBe(false);
});

// ---------- checking off and removing grocery lines ----------

async function groceryIds(who: number, ...labels: string[]): Promise<[number, number, number]> {
  const k = kitchen(db, who, clock);
  for (const label of labels) await k.addGrocery({ label });
  const all = await k.listGrocery();
  return labels.map((l) => all.find((g) => g.label === l)!.id) as [number, number, number];
}
const grocery = (who: number) => kitchen(db, who, clock).listGrocery();

it('gives each grocery line a stable id and its checked state', async () => {
  const [milk, eggs] = await groceryIds(ana, 'milk', 'eggs');
  const live = await connection(ana, ['kitchen'], false);
  const first = JSON.parse(await call(live, 'get_grocery_list'));
  expect(first.grocery_list).toEqual(expect.arrayContaining([expect.objectContaining({ id: milk, item: 'milk', checked: false }), expect.objectContaining({ id: eggs, item: 'eggs', checked: false })]));
  expect(first.grocery_list).toHaveLength(2);
  await kitchen(db, ana, clock).checkOff(milk, { done: true, put_away: false });
  expect(JSON.parse(await call(live, 'get_grocery_list')).grocery_list.map((g: { id: number }) => g.id)).toEqual([eggs]);
  const all = JSON.parse(await call(live, 'get_grocery_list', { include_checked: true })).grocery_list;
  expect(all).toHaveLength(2);
  expect(all.find((g: { id: number }) => g.id === milk).checked).toBe(true);
  expect(all.find((g: { id: number }) => g.id === eggs).checked).toBe(false);
});

it('checks lines off by id and by name, and puts them back', async () => {
  const [milk, eggs, bread] = await groceryIds(ana, 'milk', 'eggs', 'bread');
  const live = await connection(ana, ['kitchen'], false, 'Tidier', { tidy: true });
  expect(await call(live, 'check_off_groceries', { items: [milk] })).toMatch(/Checked off: milk/);
  expect(await call(live, 'check_off_groceries', { items: ['Eggs'] })).toMatch(/Checked off: eggs/);
  expect((await grocery(ana)).filter((g) => g.done).map((g) => g.id).sort()).toEqual([milk, eggs].sort());
  expect(await call(live, 'check_off_groceries', { items: [milk] })).toMatch(/Nothing was changed\. One was already checked off/);
  expect(await call(live, 'check_off_groceries', { items: ['unicorn', bread] })).toMatch(/Checked off: bread\. Not found: "unicorn"/);
  expect(await call(live, 'uncheck_groceries', { items: ['milk', eggs] })).toMatch(/Unchecked: milk, eggs/);
  expect((await grocery(ana)).filter((g) => g.done).map((g) => g.id)).toEqual([bread]);
  // Checking off is not a pantry change: the pantry is left alone.
  expect(await db.all('SELECT * FROM pantry WHERE owner_id = ?', [ana])).toEqual([]);
  expect(await db.get("SELECT kind FROM ai_log WHERE what LIKE 'Checked off%' ORDER BY id DESC")).toEqual({ kind: 'change' });
});

it('asks which one when a name fits more than one line, and changes nothing', async () => {
  const [oat, soy, bread] = await groceryIds(ana, 'oat milk', 'soy milk', 'bread');
  const live = await connection(ana, ['kitchen'], false, 'Tidier', { tidy: true });
  const said = await call(live, 'check_off_groceries', { items: ['milk', 'bread'] });
  expect(said).toMatch(/^Which one\? Nothing was changed\./);
  expect(said).toContain(`${oat} oat milk`);
  expect(said).toContain(`${soy} soy milk`);
  expect((await grocery(ana)).filter((g) => g.done)).toEqual([]);
  // An exact name wins over a partial one, and an id is never ambiguous.
  await kitchen(db, ana, clock).addGrocery({ label: 'milk' });
  expect(await call(live, 'check_off_groceries', { items: ['milk'] })).toMatch(/Checked off: milk\./);
  expect(await call(live, 'check_off_groceries', { items: [oat] })).toMatch(/Checked off: oat milk/);
  expect((await grocery(ana)).find((g) => g.id === bread)!.done).toBe(false);
});

it('a partial name never checks a line off: it names the lines that fit and asks which one, like the pantry', async () => {
  const [choc, plant, steak, tea] = (await groceryIds(ana, 'Milk chocolate', 'Eggplant', 'Steak', 'Green tea')) as number[];
  const live = await connection(ana, ['kitchen'], false, 'Tidier', { tidy: true });
  for (const name of ['milk', 'egg', 'tea']) {
    const said = await call(live, 'check_off_groceries', { items: [name] });
    expect(said).toMatch(/^Which one\? Nothing was changed\./);
    expect(said).toContain(`"${name}" is not the exact name of any line`);
  }
  expect(await call(live, 'check_off_groceries', { items: ['milk'] })).toContain(`${choc} Milk chocolate`);
  expect((await grocery(ana)).filter((g) => g.done)).toEqual([]);
  // Steak is never a match for tea, and a partial name next to an exact one still changes nothing.
  expect(await call(live, 'check_off_groceries', { items: ['tea', steak] })).toMatch(/^Which one\? Nothing was changed\./);
  expect((await grocery(ana)).find((g) => g.id === steak)!.done).toBe(false);
  // The exact name, or the id, checks it off.
  expect(await call(live, 'check_off_groceries', { items: ['Green Tea', plant] })).toMatch(/Checked off: Green tea, Eggplant/);
  expect((await grocery(ana)).filter((g) => g.done).map((g) => g.id).sort()).toEqual([plant, tea].sort());
  // Putting back works the same way.
  expect(await call(live, 'uncheck_groceries', { items: ['green'] })).toMatch(/^Which one\? Nothing was changed\./);
  expect(await call(live, 'uncheck_groceries', { items: ['green tea'] })).toMatch(/Unchecked: Green tea/);
});

it('a name matches only a line that contains it: "ice cream" does not act on "ice", "chicken breast" not on "chicken"', async () => {
  const [ice, chicken] = await groceryIds(ana, 'ice', 'chicken');
  const live = await connection(ana, ['kitchen'], false, 'Tidier', { tidy: true });
  expect(await call(live, 'check_off_groceries', { items: ['ice cream'] })).toMatch(/Not found: "ice cream"/);
  expect(await call(live, 'check_off_groceries', { items: ['chicken breast'] })).toMatch(/Not found: "chicken breast"/);
  expect((await grocery(ana)).filter((g) => g.done)).toEqual([]);
  // A shorter name still finds the longer line, and the exact name still wins.
  expect(await call(live, 'check_off_groceries', { items: ['ice'] })).toMatch(/Checked off: ice/);
  expect((await grocery(ana)).find((g) => g.id === chicken)!.done).toBe(false);
  expect((await grocery(ana)).find((g) => g.id === ice)!.done).toBe(true);
});

it('removes lines by id only, to the trash, where they can be brought back', async () => {
  const [milk, eggs] = await groceryIds(ana, 'milk', 'eggs');
  const live = await connection(ana, ['kitchen'], true, 'Tidier', { tidy: true });
  await expect(call(live, 'remove_groceries', { ids: ['milk'] })).rejects.toEqual(problem(400));
  await expect(call(live, 'remove_groceries', { ids: [] })).rejects.toEqual(problem(400));
  await expect(call(live, 'remove_groceries', { ids: [1.5] })).rejects.toEqual(problem(400));
  expect((await grocery(ana)).length).toBe(2);
  expect(await call(live, 'remove_groceries', { ids: [milk] })).toMatch(/^Removed from the grocery list: milk\. It is in the trash for 30 days/);
  expect((await grocery(ana)).map((g) => g.id)).toEqual([eggs]);
  expect(await call(live, 'remove_groceries', { ids: [milk] })).toMatch(/Nothing was removed/);
  const line = (await connector(db, ana, clock).status()).log.find((l) => l.what.startsWith('Removed'))!;
  expect(line).toMatchObject({ kind: 'change', can_undo: false });
  const [kept] = await trashOf(db, ana, clock());
  expect(kept).toMatchObject({ area: 'Groceries', label: 'milk' });
  await bringBack(db, ana, kept!.id);
  expect((await grocery(ana)).map((g) => g.label).sort()).toEqual(['eggs', 'milk']);
});

it('refuses a connection without the grocery tick, and another household id', async () => {
  const [milk] = await groceryIds(ana, 'milk');
  // Someone outside the household: a helper sign-in no adult made sees only its own lines.
  const outsider = (await db.run("INSERT INTO users (username, password_hash, is_admin, kind, created_at) VALUES ('outsider', 'x', 0, 'helper', 'now')")).lastId;
  const [bobs] = await groceryIds(outsider, 'outside line');
  for (const [name, args] of [['check_off_groceries', { items: [milk] }], ['uncheck_groceries', { items: [milk] }], ['remove_groceries', { ids: [milk] }]] as const) {
    for (const live of [await connection(ana, ['kitchen'], true, 'Adds', { pantry: true }), await connection(ana, ['kitchen'], false)]) {
      await expect(call(live, name, args)).rejects.toEqual(expect.objectContaining({ status: 403, message: expect.stringMatching(/check off or remove grocery lines.*Settings/) }));
    }
  }
  const noKitchen = await connection(ana, ['calendar'], true, 'No kitchen', { tidy: true });
  await expect(call(noKitchen, 'remove_groceries', { ids: [milk] })).rejects.toEqual(problem(403));
  expect((await grocery(ana)).map((g) => g.id)).toEqual([milk]);
  const live = await connection(ana, ['kitchen'], false, 'Tidier', { tidy: true });
  expect(await call(live, 'remove_groceries', { ids: [bobs] })).toMatch(/Nothing was removed/);
  expect(await call(live, 'check_off_groceries', { items: [bobs] })).toMatch(/Not found: id/);
  expect((await grocery(outsider)).map((g) => [g.id, g.done])).toEqual([[bobs, false]]);
});

it('keeps the grocery tick in settings, apart from the other two', async () => {
  const live = await connection(ana, ['kitchen'], true);
  const mine = connector(db, ana, clock);
  expect((await mine.status()).connections[0]).toMatchObject({ may_add: true, may_tidy_groceries: false });
  await mine.update(live.id, { may_tidy_groceries: true });
  expect((await mine.status()).connections[0]).toMatchObject({ may_add: true, may_change_pantry: false, may_tidy_groceries: true });
  await mine.update(live.id, { may_add: false });
  expect((await mine.status()).connections[0]!.may_tidy_groceries).toBe(true);
});

// ---------- removing pantry items to the trash ----------

const pantryIds = async (who: number) => Object.fromEntries((await kitchen(db, who, clock).listPantry()).items.map((p) => [p.name, p.id]));

it('remove_from_pantry moves an item to the trash, by id or name, and it comes back whole', async () => {
  const k = kitchen(db, ana, clock);
  await k.savePantry({ name: 'Rotisserie chicken', quantity: 1, unit: 'each', expires_on: '2046-03-08' });
  await k.savePantry({ name: 'Flour', quantity: 2, unit: 'cup' });
  const live = await connection(ana, ['kitchen'], true);
  expect(live.may_trash_pantry).toBe(true); // checked to begin with
  const ids = await pantryIds(ana);
  const read = JSON.parse(await call(live, 'get_pantry')).pantry;
  expect(read.find((p: { name: string }) => p.name === 'Flour').id).toBe(ids.Flour);
  expect(await call(live, 'remove_from_pantry', { items: ['rotisserie chicken'] })).toBe('Removed from the pantry: Rotisserie chicken. It is in the trash for 30 days: the person can bring it back from Settings, under Trash.');
  expect(Object.keys(await pantryIds(ana))).toEqual(['Flour']);
  expect(await call(live, 'remove_from_pantry', { items: [ids.Flour] })).toMatch(/^Removed from the pantry: Flour\./);
  expect(await pantryIds(ana)).toEqual({});
  const trash = await trashOf(db, ana, clock());
  expect(trash.map((t) => [t.area, t.label])).toEqual([['Pantry', 'Flour'], ['Pantry', 'Rotisserie chicken']]);
  expect(trash[0]!.gone_on).toBe('2046-04-04'); // 30 days
  const line = (await info(ana).status()).log[0]!;
  expect(line).toMatchObject({ kind: 'change', can_undo: false });
  expect(line.what).toBe('Removed from the pantry (to the trash): Flour');
  await bringBack(db, ana, trash.find((t) => t.label === 'Rotisserie chicken')!.id);
  expect(await pantryRow('Rotisserie chicken')).toEqual({ quantity: 1, unit: 'each', location: null, expires_on: '2046-03-08' });
});

it('remove_from_pantry asks which one when a name fits more than one item, and removes nothing if one is not found', async () => {
  const k = kitchen(db, ana, clock);
  await k.savePantry({ name: 'Oat milk' });
  await k.savePantry({ name: 'Soy milk' });
  await k.savePantry({ name: 'Rice' });
  const live = await connection(ana, ['kitchen'], true);
  const ids = await pantryIds(ana);
  const said = await call(live, 'remove_from_pantry', { items: ['milk', 'rice'] });
  expect(said).toMatch(/^Which one\? Nothing was removed\./);
  expect(said).toContain(`${ids['Oat milk']} Oat milk`);
  expect(await call(live, 'remove_from_pantry', { items: ['rice', 'unicorn'] })).toMatch(/^Not in the pantry: "unicorn"\. Nothing was removed\./);
  expect(await call(live, 'remove_from_pantry', { items: [99999] })).toMatch(/Not in the pantry: id 99999/);
  expect(Object.keys(await pantryIds(ana)).sort()).toEqual(['Oat milk', 'Rice', 'Soy milk']);
  expect(await trashOf(db, ana, clock())).toEqual([]);
  await expect(call(live, 'remove_from_pantry', { items: [] })).rejects.toEqual(problem(400));
  await expect(call(live, 'remove_from_pantry', { items: [{ name: 'Rice' }] })).rejects.toEqual(problem(400));
  await expect(call(live, 'remove_from_pantry', { items: [1.5] })).rejects.toEqual(problem(400));
});

it('remove_from_pantry removes only by exact name or id: "milk" never takes "Milk chocolate"', async () => {
  const k = kitchen(db, ana, clock);
  await k.savePantry({ name: 'Milk chocolate' });
  const live = await connection(ana, ['kitchen'], true);
  const ids = await pantryIds(ana);
  const said = await call(live, 'remove_from_pantry', { items: ['milk'] });
  expect(said).toMatch(/^Which one\? Nothing was removed\. "milk" is not the exact name of any item\./);
  expect(said).toContain(`${ids['Milk chocolate']} Milk chocolate`);
  expect(Object.keys(await pantryIds(ana))).toEqual(['Milk chocolate']);
  expect(await trashOf(db, ana, clock())).toEqual([]);
  // Its exact name, in any case, or its id, still removes it.
  expect(await call(live, 'remove_from_pantry', { items: ['milk CHOCOLATE'] })).toMatch(/^Removed from the pantry: Milk chocolate\./);
});

it('remove_from_pantry needs the kitchen, "may add" and its own tick, and never reaches outside the household', async () => {
  await kitchen(db, ana, clock).savePantry({ name: 'Flour', quantity: 2, unit: 'cup' });
  const outsider = (await db.run("INSERT INTO users (username, password_hash, is_admin, kind, created_at) VALUES ('outsider', 'x', 0, 'helper', 'now')")).lastId;
  await kitchen(db, outsider, clock).savePantry({ name: 'Outside flour' });
  const reader = await connection(ana, ['kitchen'], false);
  await expect(call(reader, 'remove_from_pantry', { items: ['Flour'] })).rejects.toEqual(problem(403));
  const unticked = await connection(ana, ['kitchen'], true, 'No trash', { trash: false });
  await expect(call(unticked, 'remove_from_pantry', { items: ['Flour'] })).rejects.toMatchObject({ status: 403, message: expect.stringMatching(/may move pantry items to the trash.*Settings, under AI/) });
  const noKitchen = await connection(ana, ['calendar'], true);
  await expect(call(noKitchen, 'remove_from_pantry', { items: ['Flour'] })).rejects.toEqual(problem(403));
  const live = await connection(ana, ['kitchen'], true);
  const theirs = (await pantryIds(outsider))['Outside flour'];
  expect(await call(live, 'remove_from_pantry', { items: [theirs] })).toMatch(/Nothing was removed/);
  expect(await call(live, 'remove_from_pantry', { items: ['Outside flour'] })).toMatch(/Nothing was removed/);
  expect(Object.keys(await pantryIds(outsider))).toEqual(['Outside flour']);
  expect(Object.keys(await pantryIds(ana))).toEqual(['Flour']);
});

it('keeps the trash tick in settings, checked to begin with, and lets the person uncheck it', async () => {
  const live = await connection(ana, ['kitchen'], true);
  const mine = connector(db, ana, clock);
  expect((await mine.status()).connections[0]).toMatchObject({ may_add: true, may_trash_pantry: true });
  await mine.update(live.id, { may_trash_pantry: false });
  expect((await mine.status()).connections[0]).toMatchObject({ may_add: true, may_trash_pantry: false, may_tidy_groceries: false, may_change_pantry: false });
  await mine.update(live.id, { may_add: false });
  expect((await mine.status()).connections[0]!.may_trash_pantry).toBe(false);
  expect(checkConnection({ name: 'x' }).may_trash_pantry).toBe(true);
  expect(checkConnection({ name: 'x', may_trash_pantry: false }).may_trash_pantry).toBe(false);
});

// ---------- the meal plan and recipes ----------

const planRows = (who: number) => db.all<{ id: number; day: string; meal: string; meal_name_id: number | null; any_time: number; recipe_id: number | null; title: string | null; servings: number | null; note: string | null }>(
  'SELECT id, day, meal, meal_name_id, any_time, recipe_id, title, servings, note FROM meal_plan WHERE owner_id = ? ORDER BY id', [who]);

it('adds meals by a saved recipe or plain words, on any meal, marked with the connection, and reads them back', async () => {
  const k = kitchen(db, ana, clock);
  const soup = (await k.createRecipe({ title: 'Lentil soup', servings: 4, ingredients_text: '1 cup lentils' })).id;
  const prep = (await k.addMealName({ name: 'Meal prep', eat_time: '15:00' })).find((n) => n.name === 'Meal prep')!.id!;
  const live = await connection(ana, ['kitchen'], true, 'Claude on my iPad');
  const said = await call(live, 'add_meals', { meals: [
    { day: '2046-03-06', meal: 'dinner', recipe: 'lentil SOUP', servings: 2 },
    { day: '2046-03-07', title: 'Tacos', note: 'Thaw the beef' },
    { day: '2046-03-07', meal: 'meal prep', title: 'Rice for the week' },
    { day: '2046-03-08', meal: 'Any time', title: 'Fruit' },
    { day: '2046-03-09', meal: 'Breakfast', recipe: 'lentil' },
  ] });
  expect(said).toBe('Added to the meal plan: 2046-03-06 dinner: Lentil soup (recipe); 2046-03-07 dinner: Tacos; 2046-03-07 Meal prep: Rice for the week; 2046-03-08 any time: Fruit; 2046-03-09 breakfast: Lentil soup (recipe).');
  expect((await planRows(ana)).map((m) => [m.day, m.meal, m.meal_name_id, m.any_time, m.recipe_id, m.title, m.servings, m.note])).toEqual([
    ['2046-03-06', 'dinner', null, 0, soup, null, 2, 'Added by Claude on my iPad'],
    ['2046-03-07', 'dinner', null, 0, null, 'Tacos', null, 'Thaw the beef · Added by Claude on my iPad'],
    ['2046-03-07', 'snack', prep, 0, null, 'Rice for the week', null, 'Added by Claude on my iPad'],
    ['2046-03-08', 'dinner', null, 1, null, 'Fruit', null, 'Added by Claude on my iPad'],
    ['2046-03-09', 'breakfast', null, 0, soup, null, null, 'Added by Claude on my iPad'],
  ]);
  const read = JSON.parse(await call(live, 'get_meals', { days: 3, from: '2046-03-06' }));
  expect(read.from).toBe('2046-03-06');
  expect(read.meals).toEqual([
    { id: expect.any(Number), day: '2046-03-06', meal: 'dinner', what: 'Lentil soup', recipe: true, servings: 2 },
    { id: expect.any(Number), day: '2046-03-07', meal: 'snack', meal_name: 'Meal prep', what: 'Rice for the week' },
    { id: expect.any(Number), day: '2046-03-07', meal: 'dinner', what: 'Tacos' },
    { id: expect.any(Number), day: '2046-03-08', meal: 'any time', what: 'Fruit' },
  ]);
  // Today's plan is still the default, with no "from".
  expect(JSON.parse(await call(live, 'get_meals')).from).toBeUndefined();
  await expect(call(live, 'get_meals', { from: 'next week' })).rejects.toEqual(problem(400));
});

it('adds no meal twice, and a bad meal adds nothing at all', async () => {
  const k = kitchen(db, ana, clock);
  await k.createRecipe({ title: 'Fish tacos' });
  await k.createRecipe({ title: 'Beef tacos' });
  await k.addPlan({ day: '2046-03-06', meal: 'dinner', title: 'Pizza' });
  const live = await connection(ana, ['kitchen'], true, 'Claude');
  const said = await call(live, 'add_meals', { meals: [{ day: '2046-03-06', title: 'pizza' }, { day: '2046-03-06', meal: 'lunch', title: 'Pizza' }, { day: '2046-03-06', meal: 'lunch', title: 'Pizza' }] });
  expect(said).toBe('Added to the meal plan: 2046-03-06 lunch: Pizza. Already planned, left alone: 2046-03-06 dinner: pizza; 2046-03-06 lunch: Pizza.');
  expect(await call(live, 'add_meals', { meals: [{ day: '2046-03-06', title: 'Pizza' }] })).toMatch(/^Those were already on the meal plan\. Nothing was added\./);
  const before = (await planRows(ana)).length;
  for (const bad of [
    [{ day: '2046-03-07', title: 'Soup' }, { day: 'friday', title: 'Stew' }],
    [{ day: '2046-03-07', title: 'Soup' }, { day: '2046-03-08', meal: 'brunch', title: 'Eggs' }],
    [{ day: '2046-03-07', title: 'Soup' }, { day: '2046-03-08', recipe: 'Paella' }],
    [{ day: '2046-03-07', title: 'Soup' }, { day: '2046-03-08' }],
    [{ day: '2046-03-07', title: 'Soup', recipe: 'Fish tacos' }],
    [{ day: '2046-03-07', title: 'Soup', servings: 0 }],
  ]) await expect(call(live, 'add_meals', { meals: bad })).rejects.toEqual(problem(400));
  // A recipe name that fits two asks which one, and adds nothing.
  const asked = await call(live, 'add_meals', { meals: [{ day: '2046-03-07', title: 'Soup' }, { day: '2046-03-08', recipe: 'tacos' }] });
  expect(asked).toMatch(/^Which recipe\? Nothing was added\. "tacos" fits 2 recipes: "(Fish|Beef) tacos", "(Fish|Beef) tacos"/);
  expect(await planRows(ana)).toHaveLength(before);
  await expect(call(live, 'add_meals', { meals: [] })).rejects.toEqual(problem(400));
});

it('needs the kitchen and "may add" to add meals or recipes', async () => {
  const reader = await connection(ana, ['kitchen'], false);
  await expect(call(reader, 'add_meals', { meals: [{ day: '2046-03-06', title: 'Soup' }] })).rejects.toEqual(problem(403));
  await expect(call(reader, 'add_recipe', { title: 'Soup' })).rejects.toEqual(problem(403));
  const elsewhere = await connection(ana, ['calendar'], true);
  await expect(call(elsewhere, 'add_meals', { meals: [{ day: '2046-03-06', title: 'Soup' }] })).rejects.toEqual(problem(403));
  await expect(call(elsewhere, 'add_recipe', { title: 'Soup' })).rejects.toEqual(problem(403));
  expect(await planRows(ana)).toEqual([]);
  expect(await db.all('SELECT id FROM recipes WHERE owner_id = ?', [ana])).toEqual([]);
});

it('undoes the meals it added, but keeps one already cooked and one the person planned', async () => {
  await kitchen(db, ana, clock).addPlan({ day: '2046-03-06', meal: 'lunch', title: 'My own sandwich' });
  const live = await connection(ana, ['kitchen'], true, 'Claude');
  await call(live, 'add_meals', { meals: [{ day: '2046-03-06', title: 'Stew' }, { day: '2046-03-07', title: 'Curry' }] });
  const stew = (await planRows(ana)).find((m) => m.title === 'Stew')!;
  await db.run("UPDATE meal_plan SET cooked_on = '2046-03-06' WHERE id = ?", [stew.id]);
  const line = (await info(ana).status()).log.find((l) => l.can_undo)!;
  expect(line.what).toBe('Added to the meal plan: 2046-03-06 dinner: Stew; 2046-03-07 dinner: Curry');
  await info(ana).undo(line.id);
  expect((await planRows(ana)).map((m) => m.title)).toEqual(['My own sandwich', 'Stew']);
});

it('adds a recipe with its ingredients, steps and tags, marked with the connection, and finds it again', async () => {
  const live = await connection(ana, ['kitchen'], true, 'Claude on my iPad');
  const said = await call(live, 'add_recipe', {
    title: 'Sheet pan chicken', servings: 4, prep_minutes: 10, cook_minutes: 35, description: 'Weeknight dinner on one pan.',
    ingredients: ['2 lb chicken thighs', '# For the vegetables', '3 carrots'], steps: ['Heat the oven to 425 F.', 'Roast everything\nfor 35 minutes.'],
    tags: ['Dinner', 'one pan'], source_url: 'https://example.com/sheet-pan',
  });
  expect(said).toBe('Added the recipe Sheet pan chicken (3 ingredients, 2 steps).');
  const row = (await db.get<{ id: number; servings: number; prep_minutes: number; cook_minutes: number; notes: string; source_url: string; description: string }>(
    'SELECT id, servings, prep_minutes, cook_minutes, notes, source_url, description FROM recipes WHERE owner_id = ?', [ana]))!;
  expect(row).toMatchObject({ servings: 4, prep_minutes: 10, cook_minutes: 35, notes: 'Added by Claude on my iPad', source_url: 'https://example.com/sheet-pan', description: 'Weeknight dinner on one pan.' });
  const recipe = await kitchen(db, ana, clock).getRecipe(row.id);
  expect(recipe.tags.map((t) => (typeof t === 'string' ? t : (t as { name: string }).name))).toEqual(['dinner', 'one pan']);
  const lines = await db.all<{ part: string; text: string; is_heading: number }>('SELECT part, text, is_heading FROM recipe_lines WHERE recipe_id = ? ORDER BY part, sort_order', [row.id]);
  expect(lines.filter((l) => l.part === 'steps').map((l) => l.text)).toEqual(['Heat the oven to 425 F.', 'Roast everything for 35 minutes.']);
  expect(lines.filter((l) => l.part === 'ingredients').map((l) => [l.text, l.is_heading])).toEqual([['2 lb chicken thighs', 0], ['For the vegetables', 1], ['3 carrots', 0]]);
  // A title that is already saved adds nothing.
  expect(await call(live, 'add_recipe', { title: 'sheet pan CHICKEN' })).toBe('A recipe called "Sheet pan chicken" is already saved. Nothing was added. find_recipes reads it.');
  // Only a title is needed to start.
  expect(await call(live, 'add_recipe', { title: 'Grandma stew' })).toBe('Added the recipe Grandma stew.');
  // Its steps come back when the title is asked for exactly, even among many matches.
  for (const t of ['Chicken one', 'Chicken two', 'Chicken three']) await kitchen(db, ana, clock).createRecipe({ title: t, ingredients_text: 'chicken' });
  const found = JSON.parse(await call(live, 'find_recipes', { query: 'sheet pan chicken' }));
  expect(found.recipes[0]).toMatchObject({ title: 'Sheet pan chicken', servings: 4, steps: ['Heat the oven to 425 F.', 'Roast everything for 35 minutes.'] });
  const many = JSON.parse(await call(live, 'find_recipes', { query: 'chicken' }));
  expect(many.recipes.length).toBeGreaterThan(3);
  expect(many.recipes.every((r: { steps?: unknown }) => r.steps === undefined)).toBe(true);
});

it('refuses a recipe with bad parts, and adds nothing', async () => {
  const live = await connection(ana, ['kitchen'], true);
  for (const bad of [
    { title: '' }, { title: 'x', ingredients: 'flour' }, { title: 'x', steps: [1, 2] }, { title: 'x', servings: -1 }, { title: 'x', prep_minutes: 2.5 },
    { title: 'x', source_url: 'javascript:alert(1)' }, { title: 'x', source_url: 'not a link' }, { title: 'x', tags: Array.from({ length: 11 }, (_, i) => `t${i}`) },
  ]) await expect(call(live, 'add_recipe', bad)).rejects.toEqual(problem(400));
  expect(await db.all('SELECT id FROM recipes WHERE owner_id = ?', [ana])).toEqual([]);
});

it('undoes a recipe it added, unless a meal uses it', async () => {
  const live = await connection(ana, ['kitchen'], true, 'Claude');
  await call(live, 'add_recipe', { title: 'Chili' });
  await call(live, 'add_meals', { meals: [{ day: '2046-03-06', recipe: 'Chili' }] });
  const undoable = (await info(ana).status()).log.filter((l) => l.can_undo);
  const recipeLine = undoable.find((l) => l.what === 'Added a recipe: Chili')!;
  const mealLine = undoable.find((l) => l.what.startsWith('Added to the meal plan'))!;
  await expect(info(ana).undo(recipeLine.id)).rejects.toEqual(problem(409));
  expect((await info(ana).status()).log.find((l) => l.id === recipeLine.id)).toMatchObject({ can_undo: true, undone: false });
  await info(ana).undo(mealLine.id);
  await info(ana).undo(recipeLine.id);
  expect(await db.all('SELECT id FROM recipes WHERE owner_id = ?', [ana])).toEqual([]);
  expect(await planRows(ana)).toEqual([]);
});

// ---------- the wishlist ----------

/** A connection with the Wishlist section, and the wishlist tick as given (off to begin with). */
async function wisher(owner: number, tick: boolean, mayAdd = false): Promise<Live> {
  const live = await connection(owner, ['wishlist'], mayAdd);
  if (tick) await db.run('UPDATE ai_connections SET may_change_wishlist = 1 WHERE id = ?', [live.id]);
  return { ...live, may_change_wishlist: tick };
}
async function household() {
  const kid = (await db.run("INSERT INTO household_members (owner_id, name, shared, created_at) VALUES (?, 'Hank', 1, 'now')", [ana])).lastId;
  return { kid };
}

it('the wishlist tick is off to begin with, and the tools follow it', async () => {
  const start = await db.run("INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, created_at) VALUES (?, 'c1', 'Claude', 'X', 'wishlist', 1, 'now')", [ana]);
  expect((await db.get<{ may_change_wishlist: number }>('SELECT may_change_wishlist FROM ai_connections WHERE id = ?', [start.lastId]))!.may_change_wishlist).toBe(0);
  expect(checkConnection({ name: 'X', sections: ['wishlist'] }).may_change_wishlist).toBe(false);
  expect(connectionTools({ sections: ['wishlist'], may_add: true }).map((t) => t.name)).toEqual(['get_wishlist']);
  expect(connectionTools({ sections: ['wishlist'], may_add: false, may_change_wishlist: true }).map((t) => t.name)).toEqual(['get_wishlist', 'add_wish', 'change_wish', 'mark_wish_got']);
  expect(connectionTools({ sections: ['kitchen'], may_add: true, may_change_wishlist: true }).map((t) => t.name)).not.toContain('add_wish');
  // No tool takes a wish off.
  expect(connectionTools({ sections: ['wishlist'], may_add: true, may_change_wishlist: true, may_trash_pantry: true }).map((t) => t.name).filter((n) => /remove|delete/.test(n))).toEqual([]);
  const live = await wisher(ana, false, true);
  await expect(call(live, 'add_wish', { name: 'Hat', for: 'bob' })).rejects.toEqual(problem(403));
  await expect(call(live, 'change_wish', { id: 1, name: 'Hat' })).rejects.toEqual(problem(403));
  await expect(call(live, 'mark_wish_got', { id: 1 })).rejects.toEqual(problem(403));
  // The wishlist section is needed too.
  const noSection = { ...(await connection(ana, ['kitchen'], true)), may_change_wishlist: true };
  await expect(call(noSection, 'add_wish', { name: 'Hat', for: 'bob' })).rejects.toEqual(problem(403));
});

it('adds a wish, changes it, marks it got and not got, and puts it back without ever removing it', async () => {
  const { kid } = await household();
  const live = await wisher(ana, true);
  expect(await call(live, 'add_wish', { name: 'Chess clock', for: 'hank', price_cents: 2500, link: 'https://shop.example/clock', note: 'The blue one' })).toMatch(/Put on the wishlist for Hank: Chess clock/);
  const shown = JSON.parse(await call(live, 'get_wishlist'));
  const clockWish = shown.wishlists.find((p: { for: string }) => p.for === 'Hank').wishes[0];
  expect(clockWish).toMatchObject({ name: 'Chess clock', price_cents: 2500, link: 'https://shop.example/clock', got: false });
  expect(clockWish.note).toBe('The blue one. Added by Claude on my iPad');
  expect(shown.wishlists.map((p: { for: string }) => p.for)).toEqual(['boss', 'bob', 'Hank']);
  await call(live, 'change_wish', { id: clockWish.id, name: 'Chess clock, wooden', price_cents: 3000, for: 'bob', link: null });
  let bobs = JSON.parse(await call(live, 'get_wishlist')).wishlists.find((p: { for: string }) => p.for === 'bob').wishes[0];
  expect(bobs).toMatchObject({ id: clockWish.id, name: 'Chess clock, wooden', price_cents: 3000, got: false });
  expect(bobs.link).toBeUndefined();
  expect(await call(live, 'mark_wish_got', { id: clockWish.id })).toBe('Chess clock, wooden is marked got.');
  expect(JSON.parse(await call(live, 'get_wishlist')).wishlists.flatMap((p: { wishes: unknown[] }) => p.wishes)).toEqual([]); // got ones are left out unless asked
  bobs = JSON.parse(await call(live, 'get_wishlist', { include_got: true })).wishlists.find((p: { for: string }) => p.for === 'bob').wishes[0];
  expect(bobs.got).toBe(true);
  expect((await db.get<{ got_on: string }>('SELECT got_on FROM wishlist_items WHERE id = ?', [clockWish.id]))!.got_on).toBe('2046-03-05');
  await call(live, 'mark_wish_got', { id: clockWish.id, got: false });
  expect((await db.get<{ got_on: string | null }>('SELECT got_on FROM wishlist_items WHERE id = ?', [clockWish.id]))!.got_on).toBeNull();
  // Bad words are refused with nothing changed; the row is still there.
  await expect(call(live, 'change_wish', { id: clockWish.id, link: 'javascript:alert(1)' })).rejects.toEqual(problem(400));
  await expect(call(live, 'change_wish', { id: clockWish.id })).rejects.toEqual(problem(400));
  await expect(call(live, 'add_wish', { name: 'Hat', for: 'nobody' })).rejects.toEqual(problem(400));
  await expect(call(live, 'add_wish', { name: 'Hat', for: 'bob', price_cents: -1 })).rejects.toEqual(problem(400));
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM wishlist_items'))!.n).toBe(1);
  expect(kid).toBeGreaterThan(0);
  // The log: the add can be undone, the changes are changes.
  const log = (await info(ana).status()).log;
  expect(log.filter((l) => l.kind === 'add').map((l) => l.can_undo)).toEqual([true]);
  expect(log.filter((l) => l.kind === 'change').length).toBeGreaterThanOrEqual(3);
});

it('never reads or changes a wish meant as a gift for the person the connection works for', async () => {
  const { kid } = await household();
  // Bob's gift for ana, and a wish for bob and one for Hank put on by ana.
  const bobAdds = wishlist(db, bob, clock);
  const secret = (await bobAdds.put({ user_id: ana, label: 'SECRETGIFT', cents: 9900, link: 'https://shop.example/secret', note: 'SECRETNOTE' })).id;
  const forHank = (await bobAdds.put({ member_id: kid, label: 'Visible toy' })).id;
  const live = await wisher(ana, true);
  const out = await call(live, 'get_wishlist', { include_got: true });
  expect(out).not.toMatch(/SECRETGIFT|SECRETNOTE|secret|9900/);
  expect(out).toContain('Visible toy');
  expect(JSON.parse(out).wishlists.map((p: { for: string }) => p.for)).not.toContain('ana');
  // Not by id, in any tool, and the answer is the same as for an id that never existed.
  const unknown = await call(live, 'mark_wish_got', { id: 99999 }).catch((e) => e);
  for (const attempt of [call(live, 'change_wish', { id: secret, name: 'Mine now' }), call(live, 'mark_wish_got', { id: secret }), call(live, 'mark_wish_got', { id: secret, got: false })]) {
    await expect(attempt).rejects.toEqual(problem(404));
    await expect(attempt).rejects.toMatchObject({ message: unknown.message });
  }
  // Not by moving a wish onto the person's own list, and not by naming them.
  await expect(call(live, 'change_wish', { id: forHank, for: 'ana' })).rejects.toEqual(problem(400));
  await expect(call(live, 'add_wish', { name: 'Boots', for: 'ana' })).rejects.toEqual(problem(400));
  await expect(call(live, 'add_wish', { name: 'Boots', for: 'ANA' })).rejects.toEqual(problem(400));
  const row = await db.get<{ label: string; got_on: string | null; for_user: number }>('SELECT label, got_on, for_user FROM wishlist_items WHERE id = ?', [secret]);
  expect(row).toEqual({ label: 'SECRETGIFT', got_on: null, for_user: ana });
  expect((await db.get<{ for_user: number | null; for_member: number | null }>('SELECT for_user, for_member FROM wishlist_items WHERE id = ?', [forHank]))).toEqual({ for_user: null, for_member: kid });
  // The person who the wish is for cannot undo it away either: an undo takes back only a wish the connection put on.
  expect(JSON.stringify((await info(ana).status()).log)).not.toMatch(/SECRETGIFT/);
  // And with Bob's connection the same wish is his to see (it is for ana, not him).
  expect(await call(await wisher(bob, true), 'get_wishlist')).toContain('SECRETGIFT');
});

it('undoes a wish it added, once, and only that wish', async () => {
  await household();
  const live = await wisher(ana, true);
  await call(live, 'add_wish', { name: 'Kettle', for: 'bob' });
  await call(live, 'add_wish', { name: 'Scarf', for: 'bob' });
  const log = (await info(ana).status()).log.filter((l) => l.can_undo);
  expect(log).toHaveLength(2);
  await info(ana).undo(log.find((l) => l.what.includes('Kettle'))!.id);
  expect((await db.all<{ label: string }>('SELECT label FROM wishlist_items')).map((w) => w.label)).toEqual(['Scarf']);
  await expect(info(ana).undo(log.find((l) => l.what.includes('Kettle'))!.id)).rejects.toEqual(problem(409));
  // Another person's undo of ana's line finds nothing.
  await expect(info(bob).undo(log[0]!.id)).rejects.toEqual(problem(404));
});

it('leaves a wish that is got out of the sale reminders', async () => {
  await household();
  const mine = wishlist(db, ana, clock);
  const id = (await mine.put({ user_id: bob, label: 'Wool socks', sale_until: '2046-03-06' })).id;
  expect(await mine.saleEnding('2046-03-05', 2)).toHaveLength(1);
  await mine.change(id, { got: true });
  expect(await mine.saleEnding('2046-03-05', 2)).toHaveLength(0);
});
