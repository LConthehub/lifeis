/**
 * The hobby list: the order and grouping core sends, what each choice shows (it makes no kinds), and what happens to
 * answers saved before the list changed: interests Life Is no longer has are dropped, and nothing is added.
 */
import { beforeEach, expect, it } from 'vitest';
import { picker } from '../src/catalogView.ts';
import type { Db } from '../src/db.ts';
import { importHomebox, readHomebox } from '../src/homebox.ts';
import { inventory } from '../src/inventory.ts';
import { AREAS, LINES, life } from '../src/life.ts';
import { migrate } from '../src/migrations.ts';
import { WANTS, start } from '../src/start.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
const clock = Object.assign(() => new Date('2026-11-22T12:00:00Z'), { today: () => '2026-11-22' });
const mine = () => start(db, owner, clock);
const things = () => inventory(db, owner, clock);
const kindNames = async () => (await things().listKinds()).map((k) => k.name).sort();
const setting = (key: string, value: unknown) =>
  db.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value', [owner, key, JSON.stringify(value)]);
const stored = async (key: string) => JSON.parse((await db.get<{ value: string }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [owner, key]))!.value);

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  owner = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('owner', 'x', 'now')")).lastId;
});

it('setup step 2 lists the parts in the chosen order, and meals, things and house start checked', () => {
  expect(WANTS.map((w) => w.key)).toEqual(['meals', 'projects', 'things', 'media', 'house', 'money', 'calendar']);
  expect(WANTS.filter((w) => w.first).map((w) => w.key)).toEqual(['meals', 'things', 'house']);
});

it('core sends the hobby lines in order, with what Arts and crafts and Outdoors open to, and the car after', async () => {
  const state = await mine().state();
  const lines = state.options.hobby_lines;
  expect(lines.map((l) => l.label)).toEqual(['Arts and crafts', 'Garden', 'Outdoors', 'Music', 'Writing and study']);
  expect(lines[0]!.choices!.map((c) => c.label)).toEqual(['Sewing', 'Yarn', 'Art', 'Woodworking']);
  expect(lines[2]!.choices!.map((c) => c.label)).toEqual(['Camping', 'Fishing', 'Hunting and shooting', 'Sports and bikes']);
  expect(lines[1]!.area).toBe('gardening'); // the plain lines are one check box
  expect(lines[0]!.area).toBeUndefined(); // an opening line is not an interest of its own
  expect(state.options.hobbies.map((h) => h.key)).not.toContain('car');

  const profile = await life(db, owner).getProfile();
  expect(profile.lines.filter((l) => l.group === 'doing').map((l) => l.label)).toEqual(lines.map((l) => l.label));
  expect(profile.lines.filter((l) => l.group === 'car').map((l) => [l.label, l.area])).toEqual([['Car', 'car']]);
  expect(profile.lines.some((l) => (l.group as string) === 'tech')).toBe(false);
  // Every choice and plain line is a real interest, and each interest is in exactly one line.
  const inLines = LINES.flatMap((l) => (l.choices ? l.choices.map((c) => c.key) : [l.area!]));
  expect(new Set(inLines).size).toBe(inLines.length);
  for (const key of inLines) expect(AREAS.map((a) => a.key)).toContain(key);
  expect(AREAS.filter((a) => a.group !== 'home').map((a) => a.key).sort()).toEqual([...inLines].sort());
});

it('choosing an interest makes no kinds, and each Outdoors choice shows only its own section', async () => {
  const groups = async () => {
    const view = await picker(db, owner, clock);
    return view.groups.find((g) => g.key === 'outdoors')!.sections.filter((s) => s.shown).map((s) => s.name);
  };
  for (const [key, section] of [['camping', 'Camping'], ['fishing', 'Fishing'], ['sports', 'Sports and bikes'], ['hunting', 'Hunting and shooting']] as const) {
    const saved = await life(db, owner, clock).saveProfile([key]);
    expect(saved.added).toEqual([]);
    expect(await groups()).toEqual([section]);
  }
  expect(await kindNames()).toEqual([]);
  // The kinds and their activity are there when they are used.
  const kinds = [(await things().makeReady('camping.tents')).kind, (await things().makeReady('fishing.line')).kind, (await things().makeReady('sports.bikes')).kind, (await things().makeReady('hunting.hunting-gear')).kind];
  expect(kinds.map((k) => [k.name, k.activity, k.section])).toEqual([['Tents', 'Camping', 'Camping'], ['Fishing line', 'Fishing', 'Fishing'], ['Bikes', 'Sports and bikes', 'Sports and bikes'], ['Hunting gear', 'Hunting and shooting', 'Hunting and shooting']]);
  const guns = [(await things().makeReady('hunting.firearms')).kind, (await things().makeReady('hunting.ammunition')).kind];
  expect(guns.map((k) => [k.guard, k.activity])).toEqual([['firearm', null], ['ammo', null]]);
});

it('interests Life Is no longer has (outdoors, cookware, clothing, home, electronics) are refused when sent and dropped when saved', async () => {
  for (const gone of ['outdoors', 'cookware', 'clothing', 'home', 'electronics']) {
    await expect(life(db, owner, clock).saveProfile([gone])).rejects.toMatchObject({ status: 400 });
  }
  await setting('life_areas', ['eating', 'outdoors', 'cookware', 'sewing', 'home', 'electronics', 'clothing']);
  const profile = await life(db, owner).getProfile();
  expect(profile.areas).toEqual(['eating', 'sewing']);
  const saved = await life(db, owner).saveProfile(profile.areas!);
  expect(saved.areas).toEqual(['eating', 'sewing']);
  expect(saved.added).toEqual([]);
  expect(await stored('life_areas')).toEqual(['eating', 'sewing']);
  expect(await kindNames()).toEqual([]);
  await expect(life(db, owner, clock).saveProfile(['constructor'])).rejects.toMatchObject({ status: 400 });

  const old = start(db, (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('old', 'x', 'now')")).lastId, clock);
  await expect(old.interests({ wants: ['projects'], hobbies: ['eating'] })).rejects.toMatchObject({ status: 400 }); // not a hobby
  await expect(old.interests({ wants: ['projects'], hobbies: ['outdoors'] })).rejects.toMatchObject({ status: 400 });
  await expect(old.interests({ wants: ['projects'], hobbies: ['home', 'electronics'] })).rejects.toMatchObject({ status: 400 });
  const state = await old.interests({ wants: ['projects'], hobbies: ['camping', 'car'] });
  expect(state.answers.hobbies).toEqual(['car', 'camping']);
});

it('a saved setup that names interests that are gone still loads, and saves back without them', async () => {
  await setting('life_areas', ['making', 'outdoors', 'sewing', 'home']);
  await setting('start_setup', { status: 'closed', step: 2, wants: ['projects'], hobbies: ['sewing', 'outdoors', 'home', 'car', 'electronics'], began: '2026-11-22' });
  const state = await mine().state();
  expect(state.answers.hobbies).toEqual(['sewing', 'car']);
  const after = await mine().interests({ wants: state.answers.wants, hobbies: state.answers.hobbies });
  expect(after.answers.hobbies).toEqual(['sewing', 'car']);
  expect((await life(db, owner).getProfile()).areas).toEqual(['making', 'sewing', 'car']);
  expect(await kindNames()).toEqual([]);
  expect((await stored('start_setup')).hobbies).toEqual(['sewing', 'car']);
  // What the screen shows: nothing outside its lines.
  const shown = (await mine().state()).options.hobby_lines.flatMap((l) => (l.choices ? l.choices.map((c) => c.key) : [l.area!]));
  expect(shown).not.toContain('car');
});

it('bringing books in from a Homebox file makes Notebooks and journals, the ready-made kind, with its fields', async () => {
  await importHomebox(db, owner, clock, readHomebox('hb.name,hb.labels\nDune,Books\nDiary,Journal\n'));
  const kind = (await things().listKinds()).find((k) => k.name === 'Notebooks and journals')!;
  expect(kind).toBeTruthy();
  expect([kind.activity, kind.ready]).toEqual(['Writing and study', 'writing.notebooks-and-journals']);
  expect(kind.fields.find((f) => f.name === 'Kind')!.choices).toEqual(['Notebook', 'Journal']);
  expect((await things().listKinds()).some((k) => k.name === 'Books and journals')).toBe(false);
});
