/** A charger linked to the thing it powers: found from both sides, kept private to its owner, removed with either thing, and kept through a download. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { bringInDownload, exportEverything, KINDS, splitDownload } from '../src/exportAll.ts';
import { inventory, type Inventory } from '../src/inventory.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { thingLinks } from '../src/thingLinks.ts';
import { memoryDb } from './memoryDb.ts';
import { SETS, ready } from './ready.ts';

let db: Db;
let owner: number;
let things: Inventory;
let charger: number;
let cable: number;
let phone: number;
let tablet: number;
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const links = (who = owner) => thingLinks(db, who, clock);

async function person(name: string): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES (?, 'x', 'now')", [name])).lastId;
}
const kindId = async (inv: Inventory, name: string) => (await inv.listKinds()).find((k) => k.name === name)!.id;

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = await person('owner');
  things = inventory(db, owner, clock);
  const kind = (await things.createKind({ name: 'Gadgets' }))[0]!.id;
  charger = (await things.createItem({ kind_id: kind, name: 'Wall charger' })).id;
  cable = (await things.createItem({ kind_id: kind, name: 'Blue cable' })).id;
  phone = (await things.createItem({ kind_id: kind, name: 'Phone' })).id;
  tablet = (await things.createItem({ kind_id: kind, name: 'Tablet' })).id;
});

const names = (list: { name: string }[]) => list.map((t) => t.name);

it('a charger powers a thing, and either is found from the other', async () => {
  const after = await links().add(charger, phone, 'powers');
  expect(names(after.powers)).toEqual(['Phone']);
  expect(after.charged_by).toEqual([]);
  expect(names((await links().list(phone)).charged_by)).toEqual(['Wall charger']);
  // Linking from the powered side makes the same kind of link.
  await links().add(phone, cable, 'charged_by');
  expect(names((await links().list(phone)).charged_by)).toEqual(['Blue cable', 'Wall charger']);
  expect(names((await links().list(cable)).powers)).toEqual(['Phone']);
  // Twice changes nothing; a thing is never linked to itself.
  await links().add(charger, phone, 'powers');
  expect((await links().list(charger)).powers).toHaveLength(1);
  await expect(links().add(phone, phone, 'powers')).rejects.toEqual(problem(400));
});

it('a link comes away without touching either thing', async () => {
  const one = (await links().add(charger, phone, 'powers')).powers[0]!;
  await links().add(charger, tablet, 'powers');
  expect(names((await links().remove(phone, one.link_id)).charged_by)).toEqual([]);
  expect(names((await links().list(charger)).powers)).toEqual(['Tablet']);
  expect(names(await things.listItems())).toEqual(expect.arrayContaining(['Wall charger', 'Phone']));
});

it("nobody links, sees or removes another person's things, and private things cannot be linked", async () => {
  const bob = await person('bob');
  const his = inventory(db, bob, clock);
  const theirs = (await his.createItem({ kind_id: (await his.createKind({ name: 'Tools' }))[0]!.id, name: 'Hammer' })).id;
  await expect(links().add(charger, theirs, 'powers')).rejects.toEqual(problem(404));
  await expect(links(bob).add(theirs, charger, 'charged_by')).rejects.toEqual(problem(404));
  await expect(links(bob).list(charger)).rejects.toEqual(problem(404));
  const made = (await links().add(charger, phone, 'powers')).powers[0]!;
  // Bob cannot take the link away, and sees nothing of it.
  await expect(links(bob).remove(theirs, made.link_id)).resolves.toMatchObject({ powers: [], charged_by: [] });
  expect(names((await links().list(charger)).powers)).toEqual(['Phone']);
  // A private thing (a gun) is never linked.
  await ready(things, ...SETS.hunting);
  const rifle = (await things.createItem({ kind_id: await kindId(things, 'Firearms'), name: 'Rifle' })).id;
  await expect(links().add(charger, rifle, 'powers')).rejects.toEqual(problem(404));
  await expect(links().add(rifle, charger, 'powers')).rejects.toEqual(problem(404));
});

it('taking a thing away takes its links with it', async () => {
  await links().add(charger, phone, 'powers');
  await links().add(cable, phone, 'powers');
  await things.deleteItem(charger);
  expect(names((await links().list(phone)).charged_by)).toEqual(['Blue cable']);
  await things.deleteItem(phone);
  expect(await db.all('SELECT id FROM thing_links')).toEqual([]);
});

it('links go out in the download and come back, only between things that match', async () => {
  await links().add(charger, phone, 'powers');
  await links().add(cable, tablet, 'powers');
  const { files } = await splitDownload((await exportEverything(db, owner, clock)).bytes);
  expect(Object.keys(files)).toContain('thing-links.csv');

  const bob = await person('bob');
  const all = KINDS.filter((k) => k.importable).map((k) => k.key);
  const done = await bringInDownload(db, bob, files, all, clock);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const theirs = await inventory(db, bob, clock).listItems();
  const idOf = (name: string) => theirs.find((t) => t.name === name)!.id;
  expect(names((await links(bob).list(idOf('Phone'))).charged_by)).toEqual(['Wall charger']);
  expect(names((await links(bob).list(idOf('Blue cable'))).powers)).toEqual(['Tablet']);
  // Bringing the same download in again adds nothing twice.
  await bringInDownload(db, bob, files, all, clock);
  expect((await links(bob).list(idOf('Phone'))).charged_by).toHaveLength(1);
  // The owner's own links are untouched, and an older download (no such file) still comes back.
  expect((await links().list(phone)).charged_by).toHaveLength(1);
  delete files['thing-links.csv'];
  const carol = await person('carol');
  const older = await bringInDownload(db, carol, files, all, clock);
  for (const kind of older.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const hers = (await inventory(db, carol, clock).listItems()).find((t) => t.name === 'Phone')!;
  expect((await links(carol).list(hers.id)).charged_by).toEqual([]);
});

it('two things with the same name and place: a link from a download goes to the older one (current behavior)', async () => {
  // A second "Phone" with the same (empty) place, made after the first. The owner links the charger to the newer one.
  const newer = (await things.createItem({ kind_id: await kindId(things, 'Gadgets'), name: 'Phone' })).id;
  await links().add(charger, newer, 'powers');
  expect(names((await links().list(newer)).charged_by)).toEqual(['Wall charger']);

  const { files } = await splitDownload((await exportEverything(db, owner, clock)).bytes);
  const bob = await person('bob');
  const all = KINDS.filter((k) => k.importable).map((k) => k.key);
  const done = await bringInDownload(db, bob, files, all, clock);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);

  // Bob gets both Phones. The link lands on the older one (the lower id), not the one the owner linked.
  const phones = (await inventory(db, bob, clock).listItems()).filter((t) => t.name === 'Phone').map((t) => t.id).sort((a, b) => a - b);
  expect(phones).toHaveLength(2);
  const [older, newest] = phones as [number, number];
  expect(names((await links(bob).list(older)).charged_by)).toEqual(['Wall charger']);
  expect((await links(bob).list(newest)).charged_by).toEqual([]);
});
