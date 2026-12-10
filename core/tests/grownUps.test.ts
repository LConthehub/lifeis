/** Titles for grown-ups only: who can mark them, what a kid never sees, and that a copy never goes to a kid. */
import { beforeEach, expect, it } from 'vitest';
import { callTool, type Live } from '../src/connector.ts';
import type { Db } from '../src/db.ts';
import { letterboxdFile } from '../src/letterboxd.ts';
import { GROWN_UPS_ONLY, media, type MediaCollection } from '../src/media.ts';
import { mediaLists } from '../src/mediaLists.ts';
import { migrate } from '../src/migrations.ts';
import { upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let adult: number;
let shelf: MediaCollection;
let sam: number;
let samKid: MediaCollection;
let time = new Date(2046, 2, 5, 10, 0, 0);
const clock = () => time;
const problem = (status: number, message?: string) => expect.objectContaining({ name: 'Problem', status, ...(message ? { message } : {}) });

beforeEach(async () => {
  time = new Date(2046, 2, 5, 10, 0, 0);
  db = memoryDb();
  await migrate(db);
  adult = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('owner', 'x', 'adult', 'now')")).lastId;
  shelf = media(db, adult, clock);
  sam = (await upkeep(db, adult, clock).addMember('Sam')).find((m) => m.name === 'Sam')!.id;
  await db.run("INSERT INTO users (username, password_hash, kind, member_id, made_by, created_at) VALUES ('sam', 'x', 'kid', ?, ?, 'now')", [sam, adult]);
  samKid = media(db, adult, clock, { kid: { member: sam } });
});

/** A family film and a grown-ups one, each with a copy and a barcode, the grown-ups one with a price. */
async function two() {
  const cars = await shelf.create({ type: 'film', title: 'Cars' }, { format: 'DVD', barcode: '111111111116', cost_cents: 999 });
  const grim = await shelf.create({ type: 'film', title: 'Grim Night', grown_ups: true }, { format: 'Blu-ray', barcode: '222222222222', cost_cents: 1999 });
  return { cars, grim };
}

it('is a switch on a title: new, changed in one title, or many at once, and left alone when not sent', async () => {
  const a = await shelf.create({ type: 'film', title: 'A' });
  expect(a.grown_ups).toBe(false);
  const b = await shelf.create({ type: 'film', title: 'B', grown_ups: true });
  expect(b.grown_ups).toBe(true);
  expect((await shelf.update(a.id, { type: 'film', title: 'A', grown_ups: true })).grown_ups).toBe(true);
  // Saving the title again without the switch leaves it as it was.
  expect((await shelf.update(a.id, { type: 'film', title: 'A, again' })).grown_ups).toBe(true);
  expect(await shelf.setGrownUps([a.id, b.id], false)).toEqual({ changed: 2 });
  expect((await shelf.list()).map((m) => m.grown_ups)).toEqual([false, false]);
  await shelf.setGrownUps([a.id, b.id], true);
  expect((await shelf.list()).map((m) => m.grown_ups)).toEqual([true, true]);
});

it('marks only the person\'s own titles, and at least one', async () => {
  const other = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('other', 'x', 'adult', 'now')")).lastId;
  const theirs = await media(db, other, clock).create({ type: 'film', title: 'Theirs' });
  const mine = await shelf.create({ type: 'film', title: 'Mine' });
  await expect(shelf.setGrownUps([mine.id, theirs.id], true)).rejects.toEqual(problem(404));
  expect((await shelf.get(mine.id)).grown_ups).toBe(false); // nothing was changed
  await expect(shelf.setGrownUps([], true)).rejects.toEqual(problem(400));
});

it('a kid sees the collection without the grown-ups titles: list, search words, counts, one title, barcode, checked out, wanted, cover', async () => {
  const { cars, grim } = await two();
  await shelf.create({ type: 'film', title: 'Grim Wish', wanted: true, grown_ups: true });
  await shelf.create({ type: 'film', title: 'Kind Wish', wanted: true });
  await shelf.checkOut(grim.copies[0]!.id, { to: 'Aunt Joan' });
  await shelf.checkOut(cars.copies[0]!.id, { to: 'Aunt Joan' });
  await db.run("INSERT INTO media_covers (media_id, type, bytes) VALUES (?, 'image/png', x'89504e47')", [grim.id]);
  await db.run("INSERT INTO media_covers (media_id, type, bytes) VALUES (?, 'image/png', x'89504e47')", [cars.id]);

  expect((await samKid.list()).map((m) => m.title)).toEqual(['Cars']);
  expect((await samKid.list({ q: 'Grim' })).map((m) => m.title)).toEqual([]);
  expect((await samKid.list({ lent: true })).map((m) => m.title)).toEqual(['Cars']);
  // The Wanted list is the adult's own: a kid asking for it gets the plain collection, and never a wished-for title, its notes or its stars.
  expect((await samKid.list({ wanted: true })).map((m) => m.title)).toEqual(['Cars']);
  expect(await samKid.wantedCount()).toBe(0);
  const wish = (await shelf.list({ wanted: true })).find((m) => m.title === 'Kind Wish')!;
  await shelf.update(wish.id, { type: 'film', title: 'Kind Wish', wanted: true, note: 'buy it for the aunt' });
  await expect(samKid.get(wish.id)).rejects.toEqual(problem(404));
  const listed = await shelf.create({ type: 'film', title: 'Only Listed' });
  await db.run('UPDATE media SET listed_only = 1 WHERE id = ?', [listed.id]);
  await expect(samKid.get(listed.id)).rejects.toEqual(problem(404));
  await expect(samKid.log(listed.id, { day: '2046-03-05' })).rejects.toMatchObject({ status: 403 });
  expect((await shelf.list()).length).toBe(2); // an adult sees both
  await expect(samKid.get(grim.id)).rejects.toEqual(problem(404));
  expect((await samKid.get(cars.id)).title).toBe('Cars');
  expect(await samKid.findBarcode('222222222222')).toEqual([]);
  expect(await samKid.findBarcode('111111111116')).toHaveLength(1);
  expect((await samKid.checkedOut()).flatMap((g) => g.items.map((i) => i.title))).toEqual(['Cars']);
  expect((await shelf.checkedOut()).flatMap((g) => g.items.map((i) => i.title)).sort()).toEqual(['Cars', 'Grim Night']);
  expect(await samKid.cover(grim.id)).toBeNull();
  expect(await samKid.cover(cars.id)).not.toBeNull();
  // The search an adult would make by words, and the barcode as a typed unknown code, answer the same for a kid as for nothing at all.
  expect(await samKid.findBarcode('999999999994')).toEqual(await samKid.findBarcode('222222222222'));
});

it('a kid sees no prices, purchase days or worth', async () => {
  const cars = await shelf.create({ type: 'film', title: 'Cars' }, { format: 'DVD', cost_cents: 999, bought_on: '2040-01-01', value_cents: 1500, valued_on: '2045-01-01' });
  const seen = await samKid.get(cars.id);
  expect(seen.copies[0]).toMatchObject({ cost_cents: null, bought_on: null, value_cents: null, valued_on: null });
  expect(seen).toMatchObject({ cost_cents: null, worth_cents: null, gain_cents: null, unvalued: 0 });
  const listed = (await samKid.list())[0]!;
  expect(listed).toMatchObject({ cost_cents: null, worth_cents: null, gain_cents: null, unvalued: 0 });
  expect((await shelf.get(cars.id)).copies[0]).toMatchObject({ cost_cents: 999, value_cents: 1500 });
});

it('a kid checks a copy out to themselves, whatever they ask for, and puts back only what is with them', async () => {
  const { cars } = await two();
  const copy = cars.copies[0]!;
  const out = await samKid.checkOut(copy.id, { to: 'Somebody Else', member_id: 12345, on: '2000-01-01' });
  expect(out.copies[0]).toMatchObject({ lent_to: 'Sam', lent_member: sam, lent_on: '2046-03-05', with_you: true });
  expect((await samKid.checkedOut())[0]).toMatchObject({ person: 'Sam', yours: true });
  expect((await samKid.findBarcode('111111111116'))[0]).toMatchObject({ lent_to: 'Sam', with_you: true });
  expect((await samKid.checkIn(copy.id)).copies[0]).toMatchObject({ lent_to: null, with_you: false });

  await shelf.checkOut(copy.id, { to: 'Aunt Joan' });
  await expect(samKid.checkIn(copy.id)).rejects.toEqual(problem(403, "That one isn't with you."));
  await expect(samKid.checkOut(copy.id, {})).rejects.toEqual(problem(409));
  expect((await shelf.get(cars.id)).copies[0]!.lent_to).toBe('Aunt Joan');
  // A kid sign-in not tied to a child checks nothing out.
  await shelf.checkIn(copy.id);
  await expect(media(db, adult, clock, { kid: { member: null } }).checkOut(copy.id, {})).rejects.toEqual(problem(403));
});

it('a kid cannot add, change, rate, remove, log or mark anything', async () => {
  const { cars } = await two();
  const copy = cars.copies[0]!.id;
  const attempts: Promise<unknown>[] = [
    samKid.create({ type: 'film', title: 'Mine' }), samKid.update(cars.id, { type: 'film', title: 'Changed' }), samKid.remove(cars.id), samKid.setGrownUps([cars.id], true),
    samKid.addCopy(cars.id, { format: 'VHS' }), samKid.updateCopy(copy, { format: 'DVD', cost_cents: 1 }), samKid.moveCopy(copy, null), samKid.removeCopy(copy),
    samKid.rate(cars.id, 5), samKid.log(cars.id, { day: '2046-03-05' }), samKid.copyHistory(copy), samKid.borrowers(), samKid.formats('film'),
  ];
  for (const attempt of attempts) await expect(attempt).rejects.toEqual(problem(403));
  expect((await shelf.get(cars.id)).title).toBe('Cars');
  expect((await shelf.get(cars.id)).copies).toHaveLength(1);
});

it('a copy of a grown-ups title is never checked out to a kid: a member, a typed name, a kid\'s sign-in name, or the copy form', async () => {
  const { grim } = await two();
  const copy = grim.copies[0]!.id;
  await expect(shelf.checkOut(copy, { member_id: sam })).rejects.toEqual(problem(409, GROWN_UPS_ONLY));
  await expect(shelf.checkOut(copy, { to: 'sam' })).rejects.toEqual(problem(409, 'That one is for grown-ups.'));
  await expect(shelf.updateCopy(copy, { format: 'Blu-ray', lent_to: 'Sam' })).rejects.toEqual(problem(409, GROWN_UPS_ONLY));
  await expect(shelf.updateCopy(copy, { format: 'Blu-ray', lent_member: sam })).rejects.toEqual(problem(409, GROWN_UPS_ONLY));
  await expect(shelf.addCopy(grim.id, { format: 'VHS', lent_to: 'Sam' })).rejects.toEqual(problem(409, GROWN_UPS_ONLY));
  await expect(shelf.create({ type: 'film', title: 'Another', grown_ups: true }, { format: 'DVD', lent_to: 'Sam' })).rejects.toEqual(problem(409, GROWN_UPS_ONLY));
  // A kid whose sign-in name is not any household member's (the sign-in's own shown name) is a kid too.
  await db.run("INSERT INTO users (username, password_hash, kind, made_by, created_at) VALUES ('rae', 'x', 'kid', ?, 'now')", [adult]);
  await expect(shelf.checkOut(copy, { to: 'Rae' })).rejects.toEqual(problem(409, GROWN_UPS_ONLY));
  // Nothing was lent.
  expect((await shelf.get(grim.id)).copies[0]!.lent_to).toBeNull();
  // Adults and people outside the house may have it, and a family title goes to a kid as always.
  expect((await shelf.checkOut(copy, { to: 'Aunt Joan' })).copies[0]!.lent_to).toBe('Aunt Joan');
  await shelf.checkIn(copy);
  const family = await shelf.create({ type: 'film', title: 'Family' }, { format: 'DVD' });
  expect((await shelf.checkOut(family.copies[0]!.id, { member_id: sam })).copies[0]!.lent_to).toBe('Sam');
});

it('a title cannot be made grown-ups only while a kid has a copy, so they are never stuck unable to check it in', async () => {
  const { cars } = await two();
  await samKid.checkOut(cars.copies[0]!.id, {});
  await expect(shelf.setGrownUps([cars.id], true)).rejects.toEqual(problem(409, 'Sam has a copy of this. Check it in first, then make it grown-ups only.'));
  await expect(shelf.update(cars.id, { type: 'film', title: 'Cars', grown_ups: true })).rejects.toEqual(problem(409));
  expect((await shelf.get(cars.id)).grown_ups).toBe(false);
  expect((await samKid.checkedOut())[0]!.items[0]).toMatchObject({ title: 'Cars' });
  await samKid.checkIn(cars.copies[0]!.id);
  await shelf.setGrownUps([cars.id], true);
  expect(await samKid.list()).toEqual([]);
  // A copy with an adult or a typed name does not stop it.
  const other = await shelf.create({ type: 'film', title: 'Other' }, { format: 'DVD' });
  await shelf.checkOut(other.copies[0]!.id, { to: 'Aunt Joan' });
  await shelf.setGrownUps([other.id], true);
  expect((await shelf.checkedOut())[0]!.items[0]).toMatchObject({ title: 'Other', grown_ups: true });
});

it('the borrower list shows each person once: a sign-in tied to a member, and an adult with a member\'s name, are the member', async () => {
  const hank = (await upkeep(db, adult, clock).addMember('Hank')).find((m) => m.name === 'Hank')!.id;
  await db.run("INSERT INTO users (username, password_hash, kind, member_id, created_at) VALUES ('hank', 'x', 'adult', ?, 'now')", [hank]);
  const lou = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('lou', 'x', 'adult', 'now')")).lastId;
  await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'display_name', 'Sam')", [lou]);
  const names = (await shelf.borrowers()).map((b) => `${b.name}:${b.kind}`);
  expect(names.filter((n) => n.startsWith('Hank'))).toEqual(['Hank:member']);
  expect(names.filter((n) => n.startsWith('Sam'))).toEqual(['Sam:member']);
  expect(names).toContain('owner:adult');
});

it('a list a kid sees leaves out grown-ups titles, in its entries, its count, its file for Letterboxd, and cannot take, move or mark one', async () => {
  const { cars, grim } = await two();
  const list = await mediaLists(db, adult, clock).create({ name: 'Movie night', shared: true });
  await mediaLists(db, adult, clock).add(list.id, { media_id: cars.id });
  await mediaLists(db, adult, clock).add(list.id, { media_id: grim.id });
  const kidLists = mediaLists(db, (await db.get<{ id: number }>("SELECT id FROM users WHERE username = 'sam'"))!.id, clock, true);
  const seen = await kidLists.get(list.id);
  expect(seen.entries.map((e) => e.title)).toEqual(['Cars']);
  expect(seen.count).toBe(1);
  expect((await kidLists.all()).find((l) => l.id === list.id)!.count).toBe(1);
  expect((await mediaLists(db, adult, clock).get(list.id)).count).toBe(2);
  await expect(kidLists.take(list.id, grim.id)).rejects.toEqual(problem(404));
  await expect(kidLists.move(list.id, grim.id, 'up')).rejects.toEqual(problem(404));
  await expect(kidLists.watched(list.id, grim.id, '2046-03-05')).rejects.toEqual(problem(404));
  expect((await mediaLists(db, adult, clock).get(list.id)).entries.map((e) => e.title)).toEqual(['Cars', 'Grim Night']);
  const kidId = (await db.get<{ id: number }>("SELECT id FROM users WHERE username = 'sam'"))!.id;
  const file = await letterboxdFile(db, kidId, list.id, clock, true);
  expect(file.csv).toContain('Cars');
  expect(file.csv).not.toContain('Grim Night');
  expect(file.left_out).toBe(0);
  expect((await letterboxdFile(db, adult, list.id, clock)).csv).toContain('Grim Night');
});

it('an AI app acting for a kid never reads a grown-ups title off a list', async () => {
  const { cars, grim } = await two();
  const list = await mediaLists(db, adult, clock).create({ name: 'Movie night', shared: true });
  await mediaLists(db, adult, clock).add(list.id, { media_id: cars.id });
  await mediaLists(db, adult, clock).add(list.id, { media_id: grim.id });
  const kidId = (await db.get<{ id: number }>("SELECT id FROM users WHERE username = 'sam'"))!.id;
  const made = async (owner: number): Promise<Live> => {
    const row = await db.run("INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, access_hash, refresh_hash, created_at) VALUES (?, 'c1', 'Claude', 'App', 'lists', 0, ?, 'b', '2046-03-01T10:00:00+00:00')", [owner, `a${owner}`]);
    return { id: row.lastId, owner, name: 'App', sections: ['lists'], may_add: false };
  };
  const forKid = JSON.stringify(await callTool(db, clock, await made(kidId), 'get_lists', {}));
  expect(forKid).toContain('Cars');
  expect(forKid).not.toContain('Grim Night');
  expect(JSON.stringify(await callTool(db, clock, await made(adult), 'get_lists', {}))).toContain('Grim Night');
});

it('a kid typing a title onto a shared list never lands on the adult grown-ups title of that name', async () => {
  const { grim } = await two();
  const list = await mediaLists(db, adult, clock).create({ name: 'Movie night', shared: true });
  const kidId = (await db.get<{ id: number }>("SELECT id FROM users WHERE username = 'sam'"))!.id;
  const kidLists = mediaLists(db, kidId, clock, true);
  const view = await kidLists.add(list.id, { type: 'film', title: 'Grim Night' });
  expect(view.entries.map((e) => e.title)).toEqual(['Grim Night']);
  const rows = await db.all<{ id: number; grown_ups: number }>("SELECT id, grown_ups FROM media WHERE title = 'Grim Night' ORDER BY id");
  expect(rows).toHaveLength(2);
  expect(view.entries[0]!.media_id).not.toBe(grim.id);
  // An adult typing the same still finds the adult's own title.
  const again = await mediaLists(db, adult, clock).add(list.id, { type: 'film', title: 'Grim Night' });
  expect(again.entries.some((e) => e.media_id === grim.id)).toBe(true);
});
