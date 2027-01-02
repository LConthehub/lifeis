/**
 * The shared list of ready-made kinds (catalog.ts): its shape, its search words, what shows for whom, and making a kind the first
 * time it is used. Choosing a hobby or a section makes no kinds.
 */
import { beforeEach, expect, it } from 'vitest';
import { GROUPS, KIND_GROUPS, PROJECT_KINDS, READY_KINDS, groupOfKind, guardOfKindName, readyByKey, searchReady } from '../src/catalog.ts';
import { picker } from '../src/catalogView.ts';
import type { Db } from '../src/db.ts';
import { hiddenFieldsOf, inventory } from '../src/inventory.ts';
import { AREAS, LINES, life } from '../src/life.ts';
import { migrate } from '../src/migrations.ts';
import { labelKey } from '../src/small.ts';
import { start } from '../src/start.ts';
import { memoryDb } from './memoryDb.ts';
import { ready } from './ready.ts';

let db: Db;
let owner: number;
const clock = Object.assign(() => new Date('2046-03-05T12:00:00Z'), { today: () => '2046-03-05' });
const things = () => inventory(db, owner, clock);
const names = async () => (await things().listKinds()).map((k) => k.name).sort();
async function person(name: string): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
}
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  owner = await person('owner');
});

// ---------- the list ----------

it('is the list the owner asked for, group by group and section by section', () => {
  const tree = GROUPS.map((g) => [g.name, g.kinds.map((k) => k.label), ...g.sections.map((s) => [s.name, s.kinds.map((k) => k.label)])]);
  expect(tree).toEqual([
    ['Arts and crafts', [],
      ['Sewing', ['Fabric', 'Patterns', 'Thread', 'Zippers', 'Buttons', 'Elastic', 'Interfacing', 'Bias tape', 'Needles', 'Machines and tools', 'Other supplies']],
      ['Yarn', ['Yarn and cord', 'Needles and hooks', 'Patterns', 'Other supplies']],
      ['Art', ['Paints and inks', 'Paper and canvas', 'Brushes and tools', 'Beads', 'Clay', 'Resin', 'Wax', 'Leather', 'Other supplies']],
      ['Woodworking', ['Wood', 'Hardware', 'Finishes and glue', 'Plans', 'Other supplies']]],
    ['Kitchen', ['Cookware', 'Bakeware', 'Tools and utensils', 'Small appliances']],
    ['Home', [],
      ['Tools and repairs', ['Tools', 'Paint', 'Spares', 'Other supplies']],
      ['Clothes and linens', ['Clothes', 'Shoes', 'Bedding', 'Towels and table linens']],
      ['Electronics', ['Devices', 'Cables and adapters', 'Components', 'Batteries', 'Chargers']],
      ['Furniture and appliances', ['Furniture', 'Large appliances', 'Lamps and lighting', 'Decor']]],
    ['Car', ['Vehicles', 'Fluids', 'Filters', 'Parts and spares', 'Car tools']],
    ['Garden', ['Seeds', 'Plants', 'Soil and feed', 'Pots and planters', 'Garden tools']],
    ['Outdoors', [],
      ['Camping', ['Tents', 'Sleeping gear', 'Camp kitchen', 'Packs', 'Other gear']],
      ['Fishing', ['Rods and reels', 'Lures and hooks', 'Line', 'Other gear']],
      ['Hunting and shooting', ['Firearms', 'Ammunition', 'Hunting gear']],
      ['Sports and bikes', ['Bikes', 'Sports gear']]],
    ['Music', ['Instruments', 'Strings, reeds and supplies', 'Sheet music', 'Audio gear']],
    ['Writing and study', ['Notebooks and journals', 'Study materials', 'Writing supplies', 'Paper']],
  ]);
  expect(KIND_GROUPS).toHaveLength(8);
  // At most three levels: a group holds sections or kinds, never both.
  for (const g of GROUPS) expect(g.sections.length > 0 && g.kinds.length > 0, g.name).toBe(false);
});

it('has unique keys and unique stored names, and every field is valid and short', () => {
  expect(new Set(READY_KINDS.map((k) => k.key)).size).toBe(READY_KINDS.length);
  expect(new Set(READY_KINDS.map((k) => labelKey(k.name))).size).toBe(READY_KINDS.length);
  expect(new Set([...GROUPS.map((g) => g.key), ...GROUPS.flatMap((g) => g.sections.map((s) => s.key))]).size).toBe(GROUPS.length + GROUPS.flatMap((g) => g.sections).length);
  for (const k of READY_KINDS) {
    expect(k.fields.length, k.name).toBeGreaterThanOrEqual(1);
    expect(k.fields.length, k.name).toBeLessThanOrEqual(9);
    expect(new Set(k.fields.map((f) => labelKey(f.name))).size, `${k.name} repeats a field`).toBe(k.fields.length);
    for (const f of k.fields) {
      if (f.type === 'choice') expect(f.choices?.length, `${k.name}: ${f.name}`).toBeGreaterThan(0);
      if (f.shown_for) {
        const other = k.fields.find((o) => labelKey(o.name) === labelKey(f.shown_for!.field))!;
        expect(other.type, `${k.name}: ${f.name} depends on a choice`).toBe('choice');
        for (const v of f.shown_for.is) expect(other.choices, `${k.name}: ${f.name}`).toContain(v);
      }
    }
    expect(k.icon === null || typeof k.icon === 'string').toBe(true);
    expect(/fertiliser|colour|grey/i.test(JSON.stringify(k)), `${k.name} uses US spelling`).toBe(false);
  }
});

it('keeps the guns private, and gives each kind its section or group as the activity', () => {
  expect(guardOfKindName('Firearms')).toBe('firearm');
  expect(guardOfKindName('  ammunition ')).toBe('ammo');
  expect(guardOfKindName('Hunting gear')).toBeNull();
  expect(READY_KINDS.filter((k) => k.guard).map((k) => [k.name, k.activity])).toEqual([['Firearms', null], ['Ammunition', null]]);
  const activity = (name: string) => READY_KINDS.find((k) => k.name === name)!.activity;
  expect([activity('Fabric'), activity('Yarn and cord'), activity('Cookware'), activity('Tools'), activity('Devices'), activity('Vehicles'), activity('Seeds'), activity('Tents'), activity('Fishing line'), activity('Hunting gear'), activity('Bikes'), activity('Instruments'), activity('Writing paper')])
    .toEqual(['Sewing', 'Yarn', 'Kitchen', 'Tools and repairs', 'Electronics', 'Car', 'Garden', 'Camping', 'Fishing', 'Hunting and shooting', 'Sports and bikes', 'Music', 'Writing and study']);
  expect([activity('Clothes'), activity('Bedding'), activity('Furniture'), activity('Large appliances')]).toEqual([null, null, null, null]);
  expect(PROJECT_KINDS).toEqual(['Sewing', 'Yarn', 'Art', 'Woodworking', 'Kitchen', 'Tools and repairs', 'Electronics', 'Car', 'Garden', 'Camping', 'Fishing', 'Hunting and shooting', 'Sports and bikes',
    'Music', 'Writing and study', 'Cooking and baking', 'Home repair']);
});

it('asks "safe for" on the four Kitchen kinds and Camp kitchen only', () => {
  expect(READY_KINDS.filter((k) => k.safe_for).map((k) => k.name)).toEqual(['Cookware', 'Bakeware', 'Kitchen tools and utensils', 'Small appliances', 'Camp kitchen']);
});

it('finds kinds by the words people use, in any capitals, across the whole list', () => {
  const found = (q: string) => searchReady(q).map((k) => k.label);
  expect(found('notions')).toEqual(expect.arrayContaining(['Thread', 'Zippers', 'Buttons', 'Elastic', 'Interfacing', 'Bias tape', 'Needles', 'Other supplies']));
  expect(found('NOTIONS').length).toBe(found('notions').length);
  expect(found('cast iron')).toContain('Cookware');
  expect(found('skillet')).toContain('Cookware');
  expect(found('dutch oven')).toEqual(['Cookware']);
  expect(found('tent')).toContain('Tents');
  expect(found('lure')).toContain('Lures and hooks');
  expect(found('couch')).toContain('Furniture');
  expect(found('fridge')).toContain('Large appliances');
  expect(found('washer')).toContain('Large appliances');
  expect(found('doormat')).toEqual(expect.arrayContaining(['Furniture', 'Decor']));
  expect(found('')).toEqual([]);
  expect(found('zzzz')).toEqual([]);
  expect(groupOfKind('Cast iron')).toBeNull(); // no longer a kind of its own
  expect(groupOfKind('  cookware ')).toBe('Kitchen');
  expect(groupOfKind('Tents')).toBe('Outdoors');
  expect(groupOfKind('My own kind')).toBeNull();
});

it('the interests line up with the list: each one shows exactly one group or section, and Kitchen and Home need none', () => {
  const used = [...GROUPS.map((g) => g.area), ...GROUPS.flatMap((g) => g.sections.map((s) => s.area))].filter((a): a is string => a !== null);
  expect(new Set(used).size).toBe(used.length);
  for (const area of used) expect(AREAS.map((a) => a.key)).toContain(area);
  expect(AREAS.filter((a) => a.group !== 'home').map((a) => a.key).sort()).toEqual([...used].sort());
  for (const gone of ['cookware', 'clothing', 'home', 'electronics', 'outdoors']) expect(AREAS.map((a) => a.key)).not.toContain(gone);
  expect(AREAS.find((a) => a.key === 'knitting')!.label).toBe('Yarn');
  expect(AREAS.find((a) => a.key === 'gardening')!.label).toBe('Garden');
  expect(AREAS.find((a) => a.key === 'music')!.label).toBe('Music');
  expect(AREAS.find((a) => a.key === 'writing')!.label).toBe('Writing and study');
  expect(LINES.map((l) => [l.key, l.label, l.group, l.area ?? l.choices!.map((c) => c.label)])).toEqual([
    ['arts', 'Arts and crafts', 'doing', ['Sewing', 'Yarn', 'Art', 'Woodworking']],
    ['car', 'Car', 'car', 'car'],
    ['garden', 'Garden', 'doing', 'gardening'],
    ['outdoors', 'Outdoors', 'doing', ['Camping', 'Fishing', 'Hunting and shooting', 'Sports and bikes']],
    ['music', 'Music', 'doing', 'music'],
    ['writing', 'Writing and study', 'doing', 'writing'],
  ]);
});

// ---------- making a kind when it is first used ----------

it('choosing hobbies, sections, upkeep sets and a car makes no kinds', async () => {
  const setup = start(db, owner, clock);
  await setup.interests({ wants: ['things', 'projects', 'house'], hobbies: ['sewing', 'art', 'fishing'] });
  await setup.upkeep({ sets: ['house'], has_car: true });
  await life(db, owner, clock).saveProfile(['keeping', 'sewing', 'knitting', 'gardening', 'car', 'camping', 'hunting', 'music']);
  expect((await life(db, owner, clock).saveProfile(['sewing'])).added).toEqual([]);
  expect(await names()).toEqual([]);
  // Nothing was made for someone who skipped, either.
  const other = await person('other');
  await life(db, other, clock).saveProfile([]);
  expect(await inventory(db, other, clock).listKinds()).toEqual([]);
});

it('the first use makes the kind with its fields, and the second makes nothing', async () => {
  const first = await things().makeReady('sewing.fabric');
  expect(first.made).toBe(true);
  expect(first.kind).toMatchObject({ name: 'Fabric', ready: 'sewing.fabric', safe_for: false, unit: 'yd', icon: '🧵', activity: 'Sewing', group: 'Arts and crafts', section: 'Sewing', guard: null });
  expect(first.kind.fields.map((f) => f.name)).toEqual(['Type', 'Fiber', 'Width', 'Color', 'Print', 'Prewashed', 'Care']);
  const again = await things().makeReady('sewing.fabric');
  expect([again.made, again.kind.id]).toEqual([false, first.kind.id]);
  expect(await names()).toEqual(['Fabric']);
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM kind_fields'))!.n).toBe(first.kind.fields.length);
  await expect(things().makeReady('sewing.nothing')).rejects.toEqual(problem(404));
  await expect(things().makeReady('constructor')).rejects.toEqual(problem(404));
  await expect(things().makeReady('')).rejects.toEqual(problem(404));
  // It is theirs after that: changed, it stays changed.
  await things().updateKind(first.kind.id, { name: 'Cloth' });
  const renamed = await things().makeReady('sewing.fabric');
  expect([renamed.made, renamed.kind.name]).toEqual([false, 'Cloth']);
  expect(await names()).toEqual(['Cloth']);
});

it("a kind of the person's own with the same name is found and left alone, and only given the key", async () => {
  await things().createKind({ name: 'fabric', icon: 'x', activity: 'Quilting', fields: [{ name: 'My own field', type: 'text' }] });
  const before = (await things().listKinds())[0]!;
  expect(before.ready).toBeNull();
  const got = await things().makeReady('sewing.fabric');
  expect(got.made).toBe(false);
  expect({ ...got.kind, ready: null, group: before.group, section: before.section }).toEqual(before);
  expect(got.kind.ready).toBe('sewing.fabric');
  expect(got.kind.fields.map((f) => f.name)).toEqual(['My own field']);
  expect(got.kind.activity).toBe('Quilting');
  expect(await names()).toEqual(['fabric']);
});

it('a private kind is private however it is made', async () => {
  const gun = (await things().makeReady('hunting.firearms')).kind;
  const ammo = (await things().makeReady('hunting.ammunition')).kind;
  const gear = (await things().makeReady('hunting.hunting-gear')).kind;
  expect([gun.guard, ammo.guard, gear.guard]).toEqual(['firearm', 'ammo', null]);
  expect([gun.activity, ammo.activity, gear.activity]).toEqual([null, null, 'Hunting and shooting']);
  // The person already had a kind named Firearms made by hand: still private, and now ready-made by key.
  const other = await person('other');
  const theirs = inventory(db, other, clock);
  await theirs.createKind({ name: 'Firearms' });
  const found = await theirs.makeReady('hunting.firearms');
  expect([found.made, found.kind.guard, found.kind.ready]).toEqual([false, 'firearm', 'hunting.firearms']);
  const rifle = await theirs.createItem({ kind_id: found.kind.id, name: 'Old rifle' });
  expect(await theirs.listItems()).toEqual([]); // private things are not in an ordinary list
  expect((await theirs.listItems({ guarded: true })).map((t) => t.id)).toEqual([rifle.id]);
});

it('the kinds of the same name belong to each person alone', async () => {
  const other = await person('other');
  const mine = await things().makeReady('kitchen.cookware');
  const theirs = await inventory(db, other, clock).makeReady('kitchen.cookware');
  expect([mine.made, theirs.made, mine.kind.id === theirs.kind.id]).toEqual([true, true, false]);
  expect((await inventory(db, other, clock).listKinds()).map((k) => k.id)).toEqual([theirs.kind.id]);
});

// ---------- what shows ----------

const shown = async (who = owner) => {
  const view = await picker(db, who, clock);
  return view.groups.flatMap((g) => [g.shown ? g.name : null, ...g.sections.map((s) => (g.shown && s.shown ? `${g.name} > ${s.name}` : null))]).filter((x): x is string => x !== null);
};
const EVERYTHING = ['Arts and crafts', 'Arts and crafts > Sewing', 'Arts and crafts > Yarn', 'Arts and crafts > Art', 'Arts and crafts > Woodworking', 'Kitchen', 'Home', 'Home > Tools and repairs',
  'Home > Clothes and linens', 'Home > Electronics', 'Home > Furniture and appliances', 'Car', 'Garden', 'Outdoors', 'Outdoors > Camping', 'Outdoors > Fishing', 'Outdoors > Hunting and shooting',
  'Outdoors > Sports and bikes', 'Music', 'Writing and study'];

it('Kitchen and Home always show, and so does everything but hunting for someone not asked or who skipped', async () => {
  const withoutHunting = EVERYTHING.filter((x) => x !== 'Outdoors > Hunting and shooting');
  expect(await shown()).toEqual(withoutHunting); // never asked
  await life(db, owner, clock).saveProfile([]);
  expect(await shown()).toEqual(withoutHunting); // skipped
  // Search still finds hunting kinds, marked as not shown.
  const view = await picker(db, owner, clock, 'rifle');
  expect(view.matches).toEqual([expect.objectContaining({ key: 'hunting.firearms', name: 'Firearms', group: 'Outdoors', section: 'Hunting and shooting', shown: false, kind_id: null })]);
});

it('each choice shows its own group or section, and nothing else but Kitchen and Home', async () => {
  const only = async (...keys: string[]) => { await life(db, owner, clock).saveProfile(keys); return shown(); };
  const base = ['Kitchen', 'Home', 'Home > Tools and repairs', 'Home > Clothes and linens', 'Home > Electronics', 'Home > Furniture and appliances'];
  expect(await only('eating')).toEqual(base);
  expect(await only('sewing')).toEqual(['Arts and crafts', 'Arts and crafts > Sewing', ...base]);
  expect(await only('knitting', 'woodworking')).toEqual(['Arts and crafts', 'Arts and crafts > Yarn', 'Arts and crafts > Woodworking', ...base]);
  expect(await only('gardening')).toEqual([...base, 'Garden']);
  expect(await only('car')).toEqual([...base, 'Car']);
  expect(await only('camping', 'sports')).toEqual([...base, 'Outdoors', 'Outdoors > Camping', 'Outdoors > Sports and bikes']);
  expect(await only('hunting')).toEqual([...base, 'Outdoors', 'Outdoors > Hunting and shooting']);
  expect(await only('music', 'writing')).toEqual([...base, 'Music', 'Writing and study']);
});

it('the car shows when setup said there is one, or when they already have a vehicle', async () => {
  await start(db, owner, clock).interests({ wants: ['meals'] });
  expect(await shown()).not.toContain('Car');
  await start(db, owner, clock).upkeep({ sets: [], has_car: false });
  expect(await shown()).not.toContain('Car');
  await start(db, owner, clock).upkeep({ sets: [], has_car: true });
  expect(await shown()).toContain('Car');
  const other = await person('other');
  await life(db, other, clock).saveProfile(['eating']);
  expect(await shown(other)).not.toContain('Car');
  await inventory(db, other, clock).makeReady('car.vehicles');
  expect(await shown(other)).toContain('Car');
});

it('what they already have keeps its group or section showing, including hunting', async () => {
  await life(db, owner, clock).saveProfile(['eating']);
  await things().makeReady('sewing.thread');
  await things().makeReady('hunting.hunting-gear');
  expect(await shown()).toEqual(expect.arrayContaining(['Arts and crafts', 'Arts and crafts > Sewing', 'Outdoors', 'Outdoors > Hunting and shooting']));
  expect(await shown()).not.toContain('Arts and crafts > Yarn');
  // A kind of their own with a ready-made name counts, and the picker says which kind is theirs.
  await things().createKind({ name: 'seeds' });
  const view = await picker(db, owner, clock);
  expect(view.groups.find((g) => g.key === 'garden')).toMatchObject({ shown: true });
  expect(view.groups.find((g) => g.key === 'garden')!.kinds.find((k) => k.key === 'garden.seeds')!.kind_id).toBe((await things().listKinds()).find((k) => k.name === 'seeds')!.id);
  expect(view.mine.map((k) => [k.name, k.ready]).sort()).toEqual([['Hunting gear', 'hunting.hunting-gear'], ['Thread', 'sewing.thread'], ['seeds', null]]);
});

it('gives the picker everything in one answer: names, search words, project kinds and the uses', async () => {
  const view = await picker(db, owner, clock);
  const fabric = view.groups[0]!.sections[0]!.kinds[0]!;
  expect(fabric).toMatchObject({ key: 'sewing.fabric', label: 'Fabric', name: 'Fabric', safe_for: false, private: false, kind_id: null });
  expect(fabric.search).toContain('cotton');
  expect(view.groups.find((g) => g.key === 'kitchen')!.kinds.map((k) => [k.name, k.safe_for])).toEqual([['Cookware', true], ['Bakeware', true], ['Kitchen tools and utensils', true], ['Small appliances', true]]);
  expect(view.project_kinds).toEqual(PROJECT_KINDS);
  expect(view.safe_uses).toEqual(['oven', 'microwave', 'stovetop', 'dishwasher', 'freezer', 'broiler']);
  expect((await picker(db, owner, clock, 'notions')).matches!.length).toBeGreaterThanOrEqual(8);
  expect((await picker(db, owner, clock)).matches).toBeUndefined();
});

// ---------- details that show only when they fit ----------

it('Cookware and Bakeware have a Material choice with Cast iron, and cast-iron details that show only for it', async () => {
  for (const key of ['kitchen.cookware', 'kitchen.bakeware']) {
    const kind = (await things().makeReady(key)).kind;
    const by = (n: string) => kind.fields.find((f) => f.name === n)!;
    expect(by('Material').type).toBe('choice');
    expect(by('Material').choices).toContain('Cast iron');
    expect(by('Made').shown_for).toEqual({ field: 'Material', is: ['Cast iron'] });
    expect(by('Condition').shown_for).toEqual({ field: 'Material', is: ['Cast iron'] });
    expect(by('Last seasoned').shown_for).toEqual({ field: 'Material', is: ['Cast iron'] });
    expect(by('Maker').shown_for).toBeNull();
    expect(by('Size').shown_for).toBeNull();
    expect(kind.safe_for).toBe(true);
  }
  expect((await things().makeReady('sewing.fabric')).kind.fields.every((f) => f.shown_for === null)).toBe(true);
});

it('a thing says which of its details do not apply, keeps their values, and a broken condition hides nothing', async () => {
  const kind = (await things().makeReady('kitchen.cookware')).kind;
  const id = (n: string) => String(kind.fields.find((f) => f.name === n)!.id);
  const pan = await things().createItem({ kind_id: kind.id, name: 'Pan', values: { [id('Material')]: 'Stainless steel', [id('Made')]: '1950s', [id('Maker')]: 'Revere' } });
  const hidden = [id('Made'), id('Condition'), id('Last seasoned')].map(Number).sort();
  expect([...pan.hidden_fields].sort()).toEqual(hidden);
  expect(pan.values[id('Made')]).toBe('1950s'); // kept, only not shown
  const iron = await things().createItem({ kind_id: kind.id, name: 'Skillet', values: { [id('Material')]: 'cast iron', [id('Made')]: '1920' } });
  expect(iron.hidden_fields).toEqual([]);
  expect((await things().createItem({ kind_id: kind.id, name: 'Unknown pot' })).hidden_fields.length).toBe(3); // no material said
  // Renaming the Material field, or taking Cast iron out of its choices, must not break the kind: the details show.
  await things().updateField(kind.fields.find((f) => f.name === 'Material')!.id, { name: 'Made of' });
  expect((await things().getItem(pan.id)).hidden_fields).toEqual([]);
  expect((await things().getItem(pan.id)).values[id('Made')]).toBe('1950s');
  await things().updateField(kind.fields.find((f) => f.name === 'Material')!.id, { name: 'Material', choices: ['Cast iron', 'Glass'] });
  expect((await things().getItem(pan.id)).hidden_fields).toHaveLength(3); // named Material again: stainless steel is not cast iron
  await things().updateField(kind.fields.find((f) => f.name === 'Material')!.id, { choices: ['Glass', 'Steel'] });
  expect((await things().getItem(pan.id)).hidden_fields).toEqual([]); // cast iron is not a choice anymore: nothing can be worked out, so the details show
  await things().deleteField(kind.fields.find((f) => f.name === 'Material')!.id);
  expect((await things().getItem(pan.id)).hidden_fields).toEqual([]);
  expect((await things().listKinds())[0]!.fields.find((f) => f.name === 'Made')!.shown_for).toEqual({ field: 'Material', is: ['Cast iron'] });
});

it('hiddenFieldsOf works the condition out on its own', () => {
  const field = (id: number, name: string, extra: object = {}) => ({ id, kind_id: 1, name, type: 'text' as const, unit: null, choices: [] as string[], sort_order: id, shown_for: null, ...extra });
  const material = field(1, 'Material', { type: 'choice', choices: ['Cast iron', 'Glass'] });
  const made = field(2, 'Made', { shown_for: { field: 'material', is: ['CAST IRON'] } });
  expect(hiddenFieldsOf([material, made], {})).toEqual([2]);
  expect(hiddenFieldsOf([material, made], { 1: 'Glass' })).toEqual([2]);
  expect(hiddenFieldsOf([material, made], { 1: 'Cast iron' })).toEqual([]);
  expect(hiddenFieldsOf([made], {})).toEqual([]); // the field it names is gone
  expect(hiddenFieldsOf([field(1, 'Material'), made], { 1: 'x' })).toEqual([]); // not a choice anymore
  expect(readyByKey('kitchen.cookware')!.fields.length).toBeLessThanOrEqual(9);
});

it('the ready-made kinds of a section can all be made, with every field kept', async () => {
  await ready(things(), ...READY_KINDS.map((k) => k.key));
  const kinds = await things().listKinds();
  expect(kinds).toHaveLength(READY_KINDS.length);
  for (const kind of kinds) expect(kind.fields.map((f) => f.name), kind.name).toEqual(readyByKey(kind.ready!)!.fields.map((f) => f.name));
});

it('the upgrade on an existing database keeps its kinds, fields and things, and deletes nothing', async () => {
  // A database as version 90 left it: kinds, fields and things already there, and none of the new columns or the new table.
  const old = await things().createKind({ name: 'Cast iron', icon: '🍳', fields: [{ name: 'Maker', type: 'text' }, { name: 'Condition', type: 'choice', choices: ['Good', 'Needs restoring'] }] });
  const kind = old.find((k) => k.name === 'Cast iron')!;
  const skillet = await things().createItem({ kind_id: kind.id, name: 'Griswold skillet', values: { [kind.fields[0]!.id]: 'Griswold' } });
  await db.run('ALTER TABLE places DROP COLUMN map_cols');
  await db.run('ALTER TABLE places DROP COLUMN map_rows');
  await db.run('ALTER TABLE places DROP COLUMN map_x');
  await db.run('ALTER TABLE places DROP COLUMN map_y');
  await db.run('ALTER TABLE places DROP COLUMN map_w');
  await db.run('ALTER TABLE places DROP COLUMN map_h');
  await db.run('DROP TABLE preserve_supplies');
  await db.run('DROP TABLE preserve_batches');
  await db.run('DROP TABLE item_donations');
  await db.run('DROP TABLE donate_places');
  await db.run('DROP TABLE recipe_stars');
  await db.run('DROP TABLE project_steps');

  await db.run('DROP TABLE jotting_ties');
  for (const column of ['repeats', 'repeat_until']) await db.run(`ALTER TABLE events DROP COLUMN ${column}`);
  await db.run('DROP TABLE item_manuals');
  for (const table of ['meter_seen', 'meter_readings', 'meters']) await db.run(`DROP TABLE ${table}`);
  await db.run('DROP TABLE day_counters');
  await db.run('DROP TABLE house_wishes');
  await db.run('DROP TABLE project_templates');
  await db.run('ALTER TABLE projects DROP COLUMN job_id');
  await db.run('ALTER TABLE upkeep_done DROP COLUMN turn_of');
  await db.run('ALTER TABLE upkeep_jobs DROP COLUMN turn_from');
  await db.run('ALTER TABLE upkeep_jobs DROP COLUMN turns');
  await db.run('ALTER TABLE items DROP COLUMN battery_count');

  await db.run('ALTER TABLE items DROP COLUMN battery_size');
  await db.run('DROP TABLE recipe_nutrition_skips');

  await db.run('DROP TABLE food_nutrition');

  await db.run('DROP TABLE ai_removals');
  for (const column of ['may_remove', 'may_edit']) await db.run(`ALTER TABLE ai_connections DROP COLUMN ${column}`);
  await db.run('ALTER TABLE shopping_trips DROP COLUMN outside_cents');
  await db.run('ALTER TABLE ingredients DROP COLUMN off_budget');
  await db.run('ALTER TABLE grocery DROP COLUMN off_budget');
  await db.run('ALTER TABLE grocery DROP COLUMN kept_on');
  await db.run('ALTER TABLE grocery DROP COLUMN for_meals');
  await db.run('DROP TABLE media_turns');
  await db.run('ALTER TABLE media_copies DROP COLUMN due_on');
  await db.run('ALTER TABLE media_copies DROP COLUMN shelf_order');
  await db.run('ALTER TABLE money_entries DROP COLUMN refund');
  await db.run('ALTER TABLE upkeep_jobs DROP COLUMN due_day');
  await db.run('ALTER TABLE users DROP COLUMN turned_off_at');
  await db.run('DROP TABLE helper_gives');
  await db.run('ALTER TABLE helper_shares DROP COLUMN scoped');
  await db.run('DROP TABLE allergen_swaps');
  await db.run('DROP TABLE allergen_words');
  await db.run('DROP TABLE allergen_watch');
  await db.run('ALTER TABLE ingredients DROP COLUMN allergen_checked_on');
  await db.run('ALTER TABLE ingredients DROP COLUMN allergen_found');
  await db.run('ALTER TABLE ingredients DROP COLUMN allergen_text');
  await db.run('ALTER TABLE ingredients DROP COLUMN snap');
  await db.run('ALTER TABLE media DROP COLUMN grown_ups');
  await db.run('ALTER TABLE media_copies DROP COLUMN lent_member');
  await db.run('ALTER TABLE ai_connections DROP COLUMN may_change_wishlist');
  await db.run('ALTER TABLE recipes DROP COLUMN go_to');
  await db.run('ALTER TABLE items DROP COLUMN needs_name');
  await db.run('ALTER TABLE ingredients DROP COLUMN needs_name');
  await db.run('DROP TABLE aisle_ticks');
  await db.run('DROP TABLE wishlist_items');
  await db.run('DROP TABLE trip_items');
  await db.run('ALTER TABLE ai_connections DROP COLUMN may_trash_pantry');
  await db.run('DROP TABLE next_trip_items');
  await db.run('ALTER TABLE meal_plan DROP COLUMN leftover_id');
  await db.run('DROP TABLE leftovers');
  await db.run('DROP TABLE webhook_reminders');
  await db.run('DROP TABLE api_keys');
  await db.run('DROP TABLE webhook_deliveries');
  await db.run('DROP TABLE webhooks');
  await db.run('DROP TABLE trash');
  await db.run('DROP TABLE recipe_cooked');
  await db.run('DROP TABLE thing_links');
  await db.run('DROP TABLE cooking_step_fixes');
  await db.run('DROP TABLE cooking_places');
  await db.run('ALTER TABLE pantry DROP COLUMN frozen_on');
  await db.run('DROP TABLE pantry_batches');
  await db.run('ALTER TABLE pantry DROP COLUMN opened_on');
  await db.run('ALTER TABLE pantry DROP COLUMN thawed_on');
  await db.run('DROP TABLE ingredient_measures');
  await db.run('DROP TABLE ingredient_names');
  await db.run('ALTER TABLE grocery DROP COLUMN put_away');
  await db.run('ALTER TABLE shopping_trips DROP COLUMN card_off');
  await db.run('ALTER TABLE shopping_trips DROP COLUMN card_day');
  await db.run('ALTER TABLE shopping_trips DROP COLUMN card');
  await db.run('ALTER TABLE prices DROP COLUMN per_lb_cents');
  await db.run('ALTER TABLE grocery DROP COLUMN treat');
  await db.run('ALTER TABLE grocery DROP COLUMN taxable');
  await db.run('ALTER TABLE grocery DROP COLUMN home_ok');
  await db.run('ALTER TABLE ingredients DROP COLUMN treat');
  await db.run('ALTER TABLE ingredients DROP COLUMN taxable');
  await db.run('ALTER TABLE ingredients DROP COLUMN never_buy');
  await db.run('ALTER TABLE ingredients DROP COLUMN staple');
  for (const sql of ['ALTER TABLE meal_plan DROP COLUMN meal_name_id', 'ALTER TABLE meal_plan DROP COLUMN any_time', 'ALTER TABLE meal_plan DROP COLUMN leftover', 'ALTER TABLE meal_plan DROP COLUMN note', 'ALTER TABLE recipes DROP COLUMN rating', 'ALTER TABLE recipes DROP COLUMN nutrition', 'DROP TABLE meal_names', 'DROP TABLE food_suggestions', 'ALTER TABLE prep_steps DROP COLUMN remind']) await db.run(sql);
  await db.run('ALTER TABLE pantry DROP COLUMN place_id');
  await db.run('ALTER TABLE pantry DROP COLUMN about');
  await db.run('DROP TABLE item_safe_for');
  await db.run('ALTER TABLE kinds DROP COLUMN ready');
  await db.run('ALTER TABLE kinds DROP COLUMN safe_for');
  await db.run('ALTER TABLE kind_fields DROP COLUMN shown_for');
  for (const table of ['upkeep_jobs', 'money_goals']) await db.run(`ALTER TABLE ${table} DROP COLUMN made_on`);
  await db.run('ALTER TABLE ai_connections DROP COLUMN may_tidy_groceries');
  await db.run('ALTER TABLE ai_connections DROP COLUMN may_change_pantry');
  await db.run('PRAGMA user_version = 90');
  expect(await migrate(db)).toBeGreaterThanOrEqual(91);
  const kinds = await things().listKinds();
  expect(kinds.map((k) => [k.name, k.icon, k.ready, k.safe_for, k.items])).toEqual([['Cast iron', '🍳', null, false, 1]]);
  expect(kinds[0]!.fields.map((f) => [f.name, f.type, f.shown_for])).toEqual([['Maker', 'text', null], ['Condition', 'choice', null]]);
  const kept = await things().getItem(skillet.id);
  expect([kept.name, kept.values[String(kind.fields[0]!.id)], kept.safe_for_on, kept.safe_for, kept.hidden_fields]).toEqual(['Griswold skillet', 'Griswold', false, null, []]);
  // And the new table works.
  await things().updateKind(kind.id, { safe_for: true });
  expect(Object.values((await things().getItem(skillet.id)).safe_for!.map((a) => a.answer))).toEqual(Array(6).fill('unsure'));
});
