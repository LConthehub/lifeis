/**
 * "Safe for": what a kitchen thing can go in. A blank is "not sure" and is never read as yes, in the thing, in lists,
 * in copies, in search, and in a download that comes back.
 */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { inventory, type Inventory, type Item } from '../src/inventory.ts';
import { migrate } from '../src/migrations.ts';
import { search } from '../src/search.ts';
import { SAFE_USES, readSafeQuestion } from '../src/safeFor.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let stuff: Inventory;
let cookware: number;
let fabric: number;
const clock = Object.assign(() => new Date('2046-03-05T12:00:00Z'), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
async function person(name: string): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
}
const answers = (item: Item) => Object.fromEntries(item.safe_for!.map((a) => [a.use, a.answer]));
const rows = async () => db.all<{ item_id: number; use: string; answer: string }>('SELECT item_id, use, answer FROM item_safe_for ORDER BY item_id, use');

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  owner = await person('owner');
  stuff = inventory(db, owner, clock);
  cookware = (await stuff.makeReady('kitchen.cookware')).kind.id;
  fabric = (await stuff.makeReady('sewing.fabric')).kind.id;
});

it('a new thing answers nothing: all six uses, in order, are not sure, and no row is kept', async () => {
  const pan = await stuff.createItem({ kind_id: cookware, name: 'Pan' });
  expect(pan.safe_for_on).toBe(true);
  expect(pan.safe_for!.map((a) => a.use)).toEqual(['oven', 'microwave', 'stovetop', 'dishwasher', 'freezer', 'broiler']);
  expect(pan.safe_for).toEqual(SAFE_USES.map((use) => ({ use, answer: 'unsure', max_temp_f: null, stoves: [], note: null })));
  expect(await rows()).toEqual([]);
  // Nothing is worked out from the material, however clear it looks.
  const material = String((await stuff.listKinds()).find((k) => k.id === cookware)!.fields.find((f) => f.name === 'Material')!.id);
  const glass = await stuff.createItem({ kind_id: cookware, name: 'Glass dish', values: { [material]: 'Glass' } });
  const iron = await stuff.createItem({ kind_id: cookware, name: 'Cast iron skillet', values: { [material]: 'Cast iron' }, note: 'Oven safe, of course' });
  for (const one of [glass, iron]) expect(Object.values(answers(one))).toEqual(Array(6).fill('unsure'));
  expect(await rows()).toEqual([]);
  // A kind that does not ask has none to show.
  const cloth = await stuff.createItem({ kind_id: fabric, name: 'Blue linen' });
  expect([cloth.safe_for_on, cloth.safe_for]).toEqual([false, null]);
  // Lists carry it the same way.
  expect((await stuff.listItems()).find((t) => t.id === pan.id)!.safe_for).toEqual(pan.safe_for);
});

it('says yes and no with what goes with them, as part of making or changing the thing', async () => {
  const made = await stuff.createItem({
    kind_id: cookware, name: 'Dutch oven',
    safe_for: [{ use: 'oven', answer: 'yes', max_temp_f: 500, note: 'Not with the lid knob' }, { use: 'stovetop', answer: 'yes', stoves: ['induction', 'gas'] }, { use: 'dishwasher', answer: 'no', note: 'Hand wash' }],
  });
  expect(made.safe_for!.find((a) => a.use === 'oven')).toEqual({ use: 'oven', answer: 'yes', max_temp_f: 500, stoves: [], note: 'Not with the lid knob' });
  expect(made.safe_for!.find((a) => a.use === 'stovetop')).toEqual({ use: 'stovetop', answer: 'yes', max_temp_f: null, stoves: ['gas', 'induction'], note: null });
  expect(made.safe_for!.find((a) => a.use === 'dishwasher')).toEqual({ use: 'dishwasher', answer: 'no', max_temp_f: null, stoves: [], note: 'Hand wash' });
  expect(answers(made)).toEqual({ oven: 'yes', microwave: 'unsure', stovetop: 'yes', dishwasher: 'no', freezer: 'unsure', broiler: 'unsure' });
  // A change names only the uses it changes. Leaving safe_for out changes nothing.
  const same = await stuff.updateItem(made.id, { name: 'Dutch oven (red)' });
  expect(same.safe_for).toEqual(made.safe_for);
  const changed = await stuff.updateItem(made.id, { name: 'Dutch oven (red)', safe_for: [{ use: 'oven', answer: 'yes', max_temp_f: 450 }, { use: 'microwave', answer: 'no' }] });
  expect(answers(changed)).toEqual({ oven: 'yes', microwave: 'no', stovetop: 'yes', dishwasher: 'no', freezer: 'unsure', broiler: 'unsure' });
  expect(changed.safe_for![0]).toMatchObject({ max_temp_f: 450, note: null }); // the note went with the change: a change says it all for that use
  // Not sure takes an answer back, with its note, temperature and stoves.
  const back = await stuff.updateItem(made.id, { name: 'Dutch oven (red)', safe_for: [{ use: 'oven', answer: 'unsure' }, { use: 'stovetop', answer: 'unsure' }] });
  expect(answers(back)).toEqual({ oven: 'unsure', microwave: 'no', stovetop: 'unsure', dishwasher: 'no', freezer: 'unsure', broiler: 'unsure' });
  expect(back.safe_for![0]).toEqual({ use: 'oven', answer: 'unsure', max_temp_f: null, stoves: [], note: null });
  expect(await rows()).toEqual([{ item_id: made.id, use: 'dishwasher', answer: 'no' }, { item_id: made.id, use: 'microwave', answer: 'no' }]);
});

it('refuses combinations that make no sense, in plain words, and keeps nothing when it does', async () => {
  const refused = (safe_for: object[], text?: RegExp) =>
    expect(stuff.createItem({ kind_id: cookware, name: 'Nope', safe_for: safe_for as never })).rejects.toMatchObject({ status: 400, message: text ? expect.stringMatching(text) : expect.any(String) });
  await refused([{ use: 'microwave', answer: 'yes', max_temp_f: 300 }], /oven or the broiler/);
  await refused([{ use: 'oven', answer: 'no', max_temp_f: 300 }], /yes/);
  await refused([{ use: 'oven', answer: 'unsure', max_temp_f: 300 }]);
  await refused([{ use: 'oven', answer: 'yes', max_temp_f: 99 }], /100 to 1000/);
  await refused([{ use: 'broiler', answer: 'yes', max_temp_f: 1001 }], /100 to 1000/);
  await refused([{ use: 'oven', answer: 'yes', max_temp_f: 450.5 }], /whole number/);
  await refused([{ use: 'oven', answer: 'yes', stoves: ['gas'] }], /stovetop/);
  await refused([{ use: 'stovetop', answer: 'no', stoves: ['gas'] }], /yes for the stovetop/);
  await refused([{ use: 'stovetop', answer: 'yes', stoves: ['wood'] }], /gas, electric, induction/);
  await refused([{ use: 'oven', answer: 'yes', note: 'x'.repeat(201) }], /200/);
  await refused([{ use: 'oven', answer: 'unsure', note: 'hm' }], /yes or a no/);
  await refused([{ use: 'toaster', answer: 'yes' }], /Pick the use/);
  await refused([{ use: 'oven', answer: 'maybe' }], /yes, no or not sure/);
  await refused([{ use: 'oven', answer: 'yes' }, { use: 'oven', answer: 'no' }], /twice/);
  await refused([{ use: 'oven', answer: true }]);
  await expect(stuff.createItem({ kind_id: cookware, name: 'Nope', safe_for: 'yes' as never })).rejects.toEqual(problem(400));
  // All of it was one step: a good answer next to a bad one kept nothing, and made no thing.
  await refused([{ use: 'freezer', answer: 'yes' }, { use: 'oven', answer: 'yes', max_temp_f: 5 }]);
  expect(await stuff.listItems()).toEqual([]);
  expect(await rows()).toEqual([]);
  const pan = await stuff.createItem({ kind_id: cookware, name: 'Pan', safe_for: [{ use: 'oven', answer: 'yes', max_temp_f: 400 }] });
  await expect(stuff.updateItem(pan.id, { name: 'Pan 2', safe_for: [{ use: 'freezer', answer: 'yes' }, { use: 'oven', answer: 'yes', max_temp_f: 5 }] })).rejects.toEqual(problem(400));
  const same = await stuff.getItem(pan.id);
  expect([same.name, answers(same).freezer, answers(same).oven]).toEqual(['Pan', 'unsure', 'yes']);
  // A stove or temperature alone with no answer is refused too, and an empty list is fine.
  expect((await stuff.updateItem(pan.id, { name: 'Pan', safe_for: [] })).safe_for![0]!.max_temp_f).toBe(400);
  expect((await stuff.updateItem(pan.id, { name: 'Pan', safe_for: [{ use: 'stovetop', answer: 'yes', stoves: [] }] })).safe_for!.find((a) => a.use === 'stovetop')!.stoves).toEqual([]);
});

it('keeps a kind that does not ask from taking answers, and hides (but keeps) answers when a kind stops asking', async () => {
  await expect(stuff.createItem({ kind_id: fabric, name: 'Linen', safe_for: [{ use: 'oven', answer: 'yes' }] })).rejects.toEqual(problem(400));
  // A person's own kind can turn it on, when it is made or later.
  const own = (await stuff.createKind({ name: 'Mugs', safe_for: true })).find((k) => k.name === 'Mugs')!;
  expect(own.safe_for).toBe(true);
  const mug = await stuff.createItem({ kind_id: own.id, name: 'Blue mug', safe_for: [{ use: 'microwave', answer: 'yes' }, { use: 'dishwasher', answer: 'yes' }] });
  expect(answers(mug).microwave).toBe('yes');
  const off = (await stuff.updateKind(own.id, { safe_for: false })).find((k) => k.id === own.id)!;
  expect(off.safe_for).toBe(false);
  const hidden = await stuff.getItem(mug.id);
  expect([hidden.safe_for_on, hidden.safe_for]).toEqual([false, null]);
  expect((await rows()).length).toBe(2); // kept
  expect((await stuff.listItems({ q: 'microwave safe' })).length).toBe(0); // and not searched while hidden
  await expect(stuff.updateItem(mug.id, { name: 'Blue mug', safe_for: [{ use: 'oven', answer: 'no' }] })).rejects.toEqual(problem(400));
  await stuff.updateKind(own.id, { safe_for: true });
  expect(answers(await stuff.getItem(mug.id)).microwave).toBe('yes'); // back as it was
  const plain = (await stuff.createKind({ name: 'Plates' })).find((k) => k.name === 'Plates')!;
  expect(plain.safe_for).toBe(false);
  expect((await stuff.updateKind(plain.id, { name: 'Dinner plates' })).find((k) => k.id === plain.id)!.safe_for).toBe(false);
});

it('finds only the things answered yes for "microwave safe" in any capitals, and for all six uses', async () => {
  const make = (name: string, safe_for: object[]) => stuff.createItem({ kind_id: cookware, name, safe_for: safe_for as never });
  const bowl = await make('Glass bowl', [{ use: 'microwave', answer: 'yes', note: 'Vent the lid' }, { use: 'oven', answer: 'yes', max_temp_f: 425 }, { use: 'stovetop', answer: 'no' }]);
  const tin = await make('Tin plate', [{ use: 'microwave', answer: 'no' }]);
  await make('Mystery mug', []); // nobody answered
  const skillet = await make('Skillet', [{ use: 'stovetop', answer: 'yes', stoves: ['gas', 'electric', 'induction'] }, { use: 'broiler', answer: 'yes', max_temp_f: 600 }, { use: 'oven', answer: 'yes', max_temp_f: 500 }]);
  const ids = async (q: string) => (await stuff.listItems({ q })).map((t) => t.name);
  for (const q of ['microwave safe', 'microwave-safe', 'Microwave Safe', 'MICROWAVE-SAFE', '  microwave   safe ']) expect(await ids(q), q).toEqual(['Glass bowl']);
  expect(await ids('oven safe')).toEqual(['Glass bowl', 'Skillet']);
  expect(await ids('OVEN-SAFE')).toEqual(['Glass bowl', 'Skillet']);
  expect(await ids('stovetop safe')).toEqual(['Skillet']);
  expect(await ids('broiler safe')).toEqual(['Skillet']);
  expect(await ids('dishwasher safe')).toEqual([]);
  expect(await ids('freezer safe')).toEqual([]);
  // "Not microwave safe" is answered no, never the yes list, and never what nobody answered.
  expect(await ids('not microwave safe')).toEqual(['Tin plate']);
  expect(await ids('Not oven-safe')).toEqual([]);
  expect(readSafeQuestion('not microwave safe')).toEqual({ use: 'microwave', answer: 'no' });
  expect(readSafeQuestion('microwave safe bowls')).toBeNull(); // other words: an ordinary search
  expect(await ids('microwave safe bowls')).toEqual([]);
  // The result carries the answer, with its note, temperature and stoves.
  const found = (await stuff.listItems({ q: 'oven safe' })).find((t) => t.name === 'Glass bowl')!;
  expect(found.safe_for!.find((a) => a.use === 'oven')).toMatchObject({ answer: 'yes', max_temp_f: 425 });
  expect(found.safe_for!.find((a) => a.use === 'microwave')).toMatchObject({ answer: 'yes', note: 'Vent the lid' });
  // Gone things are left out.
  await stuff.letGo(bowl.id, { how: 'given' });
  expect(await ids('microwave safe')).toEqual([]);
  expect(await ids('oven safe')).toEqual(['Skillet']);
  // The app-wide search says the same, with the details.
  const all = await search(db, owner, 'Oven safe');
  expect(all.filter((r) => r.kind === 'thing').map((r) => r.title)).toEqual(['Skillet']);
  const hit = all.find((r) => r.kind === 'thing')!;
  expect(hit.safe_for).toEqual({ use: 'oven', answer: 'yes', max_temp_f: 500, stoves: [], note: null });
  expect(hit.detail).toContain('Oven safe up to 500°F');
  const stove = (await search(db, owner, 'stovetop-safe')).find((r) => r.kind === 'thing')!;
  expect(stove.safe_for!.stoves).toEqual(['gas', 'electric', 'induction']);
  expect(stove.detail).toContain('on gas, electric, induction');
  expect((await search(db, owner, 'not microwave safe')).filter((r) => r.kind === 'thing').map((r) => r.title)).toEqual(['Tin plate']);
  expect((await search(db, owner, 'microwave safe')).filter((r) => r.kind === 'thing')).toEqual([]); // the bowl is gone, the tin is a no
  expect(tin.id).toBeGreaterThan(0);
  expect(skillet.id).toBeGreaterThan(0);
});

it('another adult cannot read or change the answers, and does not find them', async () => {
  const pan = await stuff.createItem({ kind_id: cookware, name: 'Pan', safe_for: [{ use: 'oven', answer: 'yes' }] });
  const other = await person('other');
  const theirs = inventory(db, other, clock);
  await expect(theirs.getItem(pan.id)).rejects.toEqual(problem(404));
  await expect(theirs.updateItem(pan.id, { name: 'Pan', safe_for: [{ use: 'oven', answer: 'no' }] })).rejects.toEqual(problem(404));
  expect(await theirs.listItems({ q: 'oven safe' })).toEqual([]);
  expect((await search(db, other, 'oven safe')).filter((r) => r.kind === 'thing')).toEqual([]);
  expect(answers(await stuff.getItem(pan.id)).oven).toBe('yes');
  // Their own kind and thing of the same name answer for themselves.
  const mine = (await theirs.makeReady('kitchen.cookware')).kind.id;
  const second = await theirs.createItem({ kind_id: mine, name: 'Pan' });
  expect(Object.values(answers(second))).toEqual(Array(6).fill('unsure'));
});

it('goes out in the download and comes back, and an older or doubtful download comes back as not sure, never yes', async () => {
  const bowl = await stuff.createItem({ kind_id: cookware, name: 'Glass bowl', safe_for: [{ use: 'microwave', answer: 'yes', note: 'Vent the lid' }, { use: 'oven', answer: 'yes', max_temp_f: 425 }, { use: 'dishwasher', answer: 'no' },
    { use: 'stovetop', answer: 'yes', stoves: ['gas', 'induction'] }] });
  await stuff.createItem({ kind_id: cookware, name: 'Blank pan' });
  await stuff.updateKind(cookware, { name: 'Cookware' });
  const mugs = (await stuff.createKind({ name: 'Mugs', safe_for: true })).find((k) => k.name === 'Mugs')!;
  await stuff.createItem({ kind_id: mugs.id, name: 'Blue mug', safe_for: [{ use: 'freezer', answer: 'no' }] });
  const zip = (await exportEverything(db, owner, clock)).bytes;
  const { files } = await splitDownload(zip);
  expect(Object.keys(files)).toContain('thing-safe-for.csv');
  expect(files['thing-safe-for.csv']).toContain('Vent the lid');
  expect(files['kinds.csv']).toContain('kitchen.cookware');
  expect(files['kinds.csv']).toContain('Cast iron');
  expect(files['kinds.csv']).toContain('"{""field"":""Material""'); // a detail that shows only for cast iron
  expect(bowl.id).toBeGreaterThan(0);

  const cy = await person('cy');
  const done = await bringInDownload(db, cy, files, ['things'], clock);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const back = inventory(db, cy, clock);
  const kinds = await back.listKinds();
  const pans = kinds.find((k) => k.name === 'Cookware')!;
  expect([pans.ready, pans.safe_for, pans.fields.find((f) => f.name === 'Made')!.shown_for]).toEqual(['kitchen.cookware', true, { field: 'Material', is: ['Cast iron'] }]);
  expect(kinds.find((k) => k.name === 'Mugs')).toMatchObject({ ready: null, safe_for: true });
  const things = await back.listItems();
  const got = things.find((t) => t.name === 'Glass bowl')!;
  expect(got.safe_for).toEqual((await stuff.getItem(bowl.id)).safe_for);
  expect(Object.values(answers(things.find((t) => t.name === 'Blank pan')!))).toEqual(Array(6).fill('unsure'));
  expect(answers(things.find((t) => t.name === 'Blue mug')!).freezer).toBe('no');
  // Coming back again adds nothing and changes nothing.
  await bringInDownload(db, cy, files, ['things'], clock);
  expect((await db.all('SELECT 1 FROM item_safe_for s JOIN items i ON i.id = s.item_id WHERE i.owner_id = ?', [cy])).length).toBe(5);

  // An older download has none of this: kinds ask nothing and things are not sure.
  const old = await person('old');
  const older = { 'kinds.csv': 'Kind,Icon,Usual unit,For activity,Field,Field is,Field unit,Choices\nCookware,,,,Material,choice,,Cast iron; Glass\n', 'things.csv': 'Name,Kind\nPan,Cookware\n' };
  const first = await bringInDownload(db, old, older, ['things'], clock);
  for (const kind of first.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const oldKind = (await inventory(db, old, clock).listKinds())[0]!;
  expect([oldKind.ready, oldKind.safe_for, oldKind.fields[0]!.shown_for]).toEqual([null, false, null]);
  expect((await inventory(db, old, clock).listItems())[0]!.safe_for).toBeNull();
  await inventory(db, old, clock).updateKind(oldKind.id, { safe_for: true });
  expect(Object.values(answers((await inventory(db, old, clock).listItems())[0]!))).toEqual(Array(6).fill('unsure'));

  // Answers that are missing, unknown, or do not fit are left out. They are never turned into yes.
  const odd = await person('odd');
  const doubtful = {
    ...files,
    'thing-safe-for.csv': [
      'Thing,Place,Use,Answer,Highest temperature (F),Stoves,Note',
      'Glass bowl,,oven,maybe,,,',
      'Glass bowl,,toaster,yes,,,',
      'Glass bowl,,microwave,,,,',
      'Glass bowl,,dishwasher,YES,,,fine',
      'Glass bowl,,freezer,no,300,gas,"cold"',
      'Glass bowl,,broiler,yes,5000,,',
      'Glass bowl,,stovetop,yes,,steam; gas,',
      'Blank pan,,oven,yes,450,,',
      'Nobody,,oven,yes,,,',
    ].join('\n'),
  };
  const odds = await bringInDownload(db, odd, doubtful, ['things'], clock);
  for (const kind of odds.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const bowls = (await inventory(db, odd, clock).listItems()).find((t) => t.name === 'Glass bowl')!;
  expect(answers(bowls)).toEqual({ oven: 'unsure', microwave: 'unsure', stovetop: 'yes', dishwasher: 'yes', freezer: 'no', broiler: 'yes' });
  expect(bowls.safe_for!.find((a) => a.use === 'freezer')).toMatchObject({ max_temp_f: null, stoves: [], note: 'cold' }); // a temperature and a stove do not go with a no
  expect(bowls.safe_for!.find((a) => a.use === 'broiler')!.max_temp_f).toBeNull(); // 5000 is out of range: dropped
  expect(bowls.safe_for!.find((a) => a.use === 'stovetop')!.stoves).toEqual(['gas']); // steam is not a stove
});
