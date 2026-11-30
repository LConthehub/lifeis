/**
 * The shorter hobby list: the order and grouping core sends, what each choice adds, and everything people (and older
 * phone apps) already have saved, which must read and save back without losing or adding anything they did not pick.
 */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { importHomebox, readHomebox } from '../src/homebox.ts';
import { inventory } from '../src/inventory.ts';
import { AREAS, LINES, life } from '../src/life.ts';
import { migrate } from '../src/migrations.ts';
import { groupOfKind } from '../src/starters.ts';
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
const GUNS = ['Firearms', 'Ammunition', 'Hunting gear'];

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  owner = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('owner', 'x', 'now')")).lastId;
});

it('setup step 2 lists the parts in the chosen order, and meals, things and house start checked', () => {
  expect(WANTS.map((w) => w.key)).toEqual(['meals', 'projects', 'things', 'media', 'house', 'money', 'calendar']);
  expect(WANTS.filter((w) => w.first).map((w) => w.key)).toEqual(['meals', 'things', 'house']);
});

it('core sends the hobby lines in order, with what Crafts and Outdoors open to, and the house and tech lines after', async () => {
  const state = await mine().state();
  const lines = state.options.hobby_lines;
  expect(lines.map((l) => l.label)).toEqual(['Crafts', 'Gardening', 'Outdoors', 'Woodworking', 'Playing music', 'Writing & study']);
  expect(lines[0]!.choices!.map((c) => c.label)).toEqual(['Sewing', 'Yarn crafts', 'Art & crafts']);
  expect(lines[2]!.choices!.map((c) => c.label)).toEqual(['Camping', 'Fishing', 'Hunting and shooting', 'Sports and bikes']);
  expect(lines[1]!.area).toBe('gardening'); // the plain lines are one check box
  expect(lines[0]!.area).toBeUndefined(); // an opening line is not an interest of its own
  expect(state.options.hobbies.map((h) => h.key)).not.toEqual(expect.arrayContaining(['home', 'car', 'electronics']));

  const profile = await life(db, owner).getProfile();
  expect(profile.lines.filter((l) => l.group === 'doing').map((l) => l.label)).toEqual(lines.map((l) => l.label));
  expect(profile.lines.filter((l) => l.group === 'tech').map((l) => l.label)).toEqual(['Around the house', 'Car & garage', 'Electronics & computers']);
  // Every choice and plain line is a real interest, and each interest is in exactly one line.
  const inLines = LINES.flatMap((l) => (l.choices ? l.choices.map((c) => c.key) : [l.area!]));
  expect(new Set(inLines).size).toBe(inLines.length);
  for (const key of inLines) expect(AREAS.map((a) => a.key)).toContain(key);
  expect(AREAS.filter((a) => a.group !== 'home').map((a) => a.key).sort()).toEqual([...inLines].sort());
});

it('music is called Playing music everywhere it is chosen, and keeps its key, its four kinds and the Music project kind', async () => {
  expect(AREAS.find((a) => a.key === 'music')!.label).toBe('Playing music');
  const set = (await things().listStarters()).find((s) => s.slug === 'music')!;
  expect(set.name).toBe('Playing music');
  expect(set.kinds.map((k) => k.name)).toEqual(['Instruments', 'Strings, reeds and supplies', 'Sheet music and books', 'Audio gear']);
  const added = await things().addStarter('music');
  expect([...new Set(added.map((k) => k.activity))]).toEqual(['Music']);
});

it('each Outdoors choice adds only its own kinds, and hunting is unchanged', async () => {
  const one = async (key: string) => {
    const before = new Set(await kindNames());
    const saved = await life(db, owner).saveProfile([key]);
    return [...(await kindNames())].filter((n) => !before.has(n)).sort().concat(['|']).concat(saved.added.sort());
  };
  expect(await one('camping')).toEqual(['Camping gear', '|', 'Camping gear']);
  expect(await one('fishing')).toEqual(['Fishing tackle', '|', 'Fishing tackle']);
  expect(await one('sports')).toEqual(['Bikes', 'Sports gear', '|', 'Bikes', 'Sports gear']);
  expect(await one('hunting')).toEqual([...GUNS].sort().concat(['|']).concat(GUNS.slice().sort()));
  const kinds = await things().listKinds();
  expect(kinds.find((k) => k.name === 'Firearms')!.guard).toBe('firearm');
  expect(kinds.find((k) => k.name === 'Ammunition')!.guard).toBe('ammo');
  for (const name of ['Camping gear', 'Fishing tackle', 'Sports gear', 'Bikes']) expect(kinds.find((k) => k.name === name)!.activity).toBe('Outdoors');
  expect((await things().listStarters()).filter((s) => ['camping', 'fishing', 'sports'].includes(s.slug)).map((s) => s.group)).toEqual(['Outdoors', 'Outdoors', 'Outdoors']);
});

it('an older save of outdoors in the life setting reads as camping, fishing and sports, never hunting, and saves back the same', async () => {
  await setting('life_areas', ['eating', 'outdoors', 'sewing']);
  const profile = await life(db, owner).getProfile();
  expect(profile.areas).toEqual(['eating', 'camping', 'fishing', 'sports', 'sewing']);
  expect(profile.areas).not.toContain('hunting');
  // A save with nothing changed.
  const saved = await life(db, owner).saveProfile(profile.areas!);
  expect(saved.areas).toEqual(['eating', 'sewing', 'camping', 'fishing', 'sports']);
  expect(new Set(saved.areas).size).toBe(saved.areas!.length);
  expect(saved.added).not.toEqual(expect.arrayContaining(GUNS));
  expect(await kindNames()).not.toEqual(expect.arrayContaining(['Firearms']));
  expect(await stored('life_areas')).not.toContain('outdoors');
  // Saved again from what was read: still the same.
  expect((await life(db, owner).saveProfile((await life(db, owner).getProfile()).areas!)).areas).toEqual(saved.areas);
});

it('an older save of outdoors with hunting keeps hunting, and one without it never gets the gun kinds', async () => {
  await setting('life_areas', ['outdoors', 'hunting']);
  const profile = await life(db, owner).getProfile();
  expect(profile.areas).toEqual(expect.arrayContaining(['camping', 'fishing', 'sports', 'hunting']));
  expect(new Set(profile.areas).size).toBe(profile.areas!.length);
  await life(db, owner).saveProfile(profile.areas!);
  expect(await kindNames()).toEqual(expect.arrayContaining(GUNS));
});

it('an older save of outdoors in the setup answers reads as three, and saving the setup screen unchanged adds no guns', async () => {
  await setting('life_areas', ['making', 'outdoors', 'sewing']);
  await setting('start_setup', { status: 'closed', step: 2, wants: ['projects'], hobbies: ['sewing', 'outdoors'], began: '2026-11-22' });
  const state = await mine().state();
  expect(state.answers.hobbies).toEqual(['sewing', 'camping', 'fishing', 'sports']);
  const after = await mine().interests({ wants: state.answers.wants, hobbies: state.answers.hobbies });
  expect(after.answers.hobbies).toEqual(['sewing', 'camping', 'fishing', 'sports']);
  expect((await life(db, owner).getProfile()).areas).toEqual(['making', 'sewing', 'camping', 'fishing', 'sports']);
  expect(await kindNames()).not.toEqual(expect.arrayContaining(['Firearms']));
  expect((await stored('start_setup')).hobbies).toEqual(['sewing', 'camping', 'fishing', 'sports']);
});

it('an older phone app may still send outdoors, home, car and electronics, and they are accepted as before', async () => {
  const saved = await life(db, owner).saveProfile(['outdoors']);
  expect(saved.areas).toEqual(['camping', 'fishing', 'sports']);
  expect(saved.added.sort()).toEqual(['Bikes', 'Camping gear', 'Fishing tackle', 'Sports gear']);
  // POST /api/things/starters with the old slug.
  const other = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('old', 'x', 'now')")).lastId;
  const added = await inventory(db, other, clock).addStarter('outdoors');
  expect(added.map((k) => k.name).sort()).toEqual(['Bikes', 'Camping gear', 'Fishing tackle', 'Sports gear']);
  await expect(inventory(db, other, clock).addStarter('moon')).rejects.toMatchObject({ status: 404 });
  await expect(life(db, other, clock).saveProfile(['moon'])).rejects.toMatchObject({ status: 400 });
  // A word every JavaScript object knows is refused like any other.
  await expect(inventory(db, other, clock).addStarter('constructor')).rejects.toMatchObject({ status: 404 });
  await expect(life(db, other, clock).saveProfile(['constructor'])).rejects.toMatchObject({ status: 400 });

  const old2 = start(db, (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('old2', 'x', 'now')")).lastId, clock);
  await expect(old2.interests({ wants: ['projects'], hobbies: ['eating'] })).rejects.toMatchObject({ status: 400 }); // not a hobby
  const state = await old2.interests({ wants: ['projects'], hobbies: ['outdoors', 'home', 'car', 'electronics'] });
  expect(state.answers.hobbies).toEqual(expect.arrayContaining(['camping', 'fishing', 'sports', 'home', 'car', 'electronics']));
  expect(state.answers.hobbies).not.toContain('hunting');
});

it('redoing the setup keeps home, car and electronics that were saved, and a saved setup holding them still loads and saves', async () => {
  await setting('life_areas', ['making', 'gardening', 'home', 'car', 'electronics']);
  await setting('start_setup', { status: 'closed', step: 2, wants: ['projects'], hobbies: ['gardening', 'home', 'car', 'electronics'], began: '2026-11-22' });
  const state = await mine().state();
  expect(state.status).toBe('closed');
  expect(state.answers.hobbies).toEqual(['gardening', 'home', 'car', 'electronics']);
  // What the new screen sends: only the lines it shows.
  await mine().interests({ wants: ['projects'], hobbies: ['gardening'] });
  expect((await life(db, owner).getProfile()).areas).toEqual(expect.arrayContaining(['making', 'gardening', 'home', 'car', 'electronics']));
  // Unchecking Gardening there does drop it, as it always did; the house and tech lines stay.
  await mine().interests({ wants: ['projects'], hobbies: [] });
  const areas = (await life(db, owner).getProfile()).areas!;
  expect(areas).toEqual(expect.arrayContaining(['home', 'car', 'electronics']));
  expect(areas).not.toContain('gardening');
  // The same through the options the screen reads: nothing it shows is outside its lines.
  const shown = (await mine().state()).options.hobby_lines.flatMap((l) => (l.choices ? l.choices.map((c) => c.key) : [l.area!]));
  expect(shown).not.toEqual(expect.arrayContaining(['home']));
});

it('a person with Books and journals keeps it untouched and is never given a second notebook kind', async () => {
  const fresh = await things().addStarter('writing');
  const notebook = fresh.find((k) => k.name === 'Notebooks and journals')!;
  expect(notebook.fields.find((f) => f.name === 'Kind')!.choices).toEqual(['Notebook', 'Journal']);
  expect(fresh.some((k) => k.name === 'Books and journals')).toBe(false);
  expect((await things().listStarters()).find((s) => s.slug === 'writing')!.about).toContain('Notebooks and journals');

  const other = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('old', 'x', 'now')")).lastId;
  const older = inventory(db, other, clock);
  await older.createKind({ name: 'Books and journals', icon: '📚', fields: [{ name: 'My own field', type: 'text' }] });
  const before = JSON.stringify((await older.listKinds()).find((k) => k.name === 'Books and journals'));
  const added = await older.addStarter('writing');
  expect(added.map((k) => k.name).sort()).toEqual(['Books and journals', 'Study materials', 'Writing supplies']);
  expect(JSON.stringify(added.find((k) => k.name === 'Books and journals'))).toBe(before);
  // Saved again from Settings: nothing new, and the set says Added.
  const saved = await life(db, other, clock).saveProfile(['writing']);
  expect(saved.added).toEqual([]);
  expect((await older.listKinds()).map((k) => k.name).sort()).toEqual(['Books and journals', 'Study materials', 'Writing supplies']);
  const set = (await older.listStarters()).find((s) => s.slug === 'writing')!;
  expect(set.kinds.find((k) => k.name === 'Notebooks and journals')!.have).toBe(true);
  expect(set.kinds.every((k) => k.have)).toBe(true);
  // Both names sort under the same heading.
  expect(groupOfKind('Books and journals')).toBe('Writing and study');
  expect(groupOfKind('Notebooks and journals')).toBe('Writing and study');
});

it('bringing books in from a Homebox file still makes Books and journals, with the choices it always had', async () => {
  await importHomebox(db, owner, clock, readHomebox('hb.name,hb.labels\nDune,Books\nDiary,Journal\n'));
  const kind = (await things().listKinds()).find((k) => k.name === 'Books and journals')!;
  expect(kind).toBeTruthy();
  expect(kind.activity).toBe('Writing & study');
  expect(kind.fields.find((f) => f.name === 'Kind')!.choices).toEqual(['Notebook', 'Journal', 'Reference', 'Textbook']);
  expect((await things().listKinds()).some((k) => k.name === 'Notebooks and journals')).toBe(false);
});

it('choosing "What we own and where it is" in setup adds Devices, Cables and Batteries, not Components, and leaves a kind they have alone', async () => {
  await things().createKind({ name: 'devices', icon: '📱', fields: [{ name: 'Mine', type: 'text' }] });
  await mine().interests({ wants: ['things'] });
  expect(await kindNames()).toEqual(['Batteries and chargers', 'Cables and adapters', 'devices']);
  expect((await things().listKinds()).find((k) => k.name === 'devices')!.fields.map((f) => f.name)).toEqual(['Mine']);
  await mine().interests({ wants: ['things'] });
  expect(await kindNames()).toEqual(['Batteries and chargers', 'Cables and adapters', 'devices']);
  // Not choosing it adds none; and Settings with "keeping" checked does not add them.
  const other = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('other', 'x', 'now')")).lastId;
  await start(db, other, clock).interests({ wants: ['meals'] });
  const third = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('third', 'x', 'now')")).lastId;
  await life(db, third, clock).saveProfile(['keeping']);
  for (const who of [other, third]) expect(await inventory(db, who, clock).listKinds()).toEqual([]);
});

it('the Around the house upkeep set also adds Tools, Paint and Spares, and not choosing it adds none', async () => {
  await mine().interests({ wants: ['house'] });
  await mine().upkeep({ sets: ['yard'], has_car: false });
  expect(await kindNames()).toEqual([]);
  await mine().upkeep({ sets: ['house'], has_car: false });
  expect(await kindNames()).toEqual(['Paint', 'Spares', 'Tools']);
  await mine().upkeep({ sets: ['house'], has_car: true });
  expect(await kindNames()).toEqual(expect.arrayContaining(['Paint', 'Spares', 'Tools', 'Vehicles']));
});
