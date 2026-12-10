/** Wishlists for gifts: one for each person, a wish hidden from the person it is for, and a reminder when a sale is about to end. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { migrate } from '../src/migrations.ts';
import { wishlist } from '../src/wishlist.ts';
import { reminders } from '../src/reminders.ts';
import { memoryDb } from './memoryDb.ts';

const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });

let db: Db;
let ana: number;
let bob: number;
let kid: number;

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  ana = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
  bob = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('bob', 'x', 'now')")).lastId;
  kid = (await db.run("INSERT INTO household_members (owner_id, name, shared, created_at) VALUES (?, 'Hank', 1, 'now')", [ana])).lastId;
});

const names = (v: { people: { name: string; items: { label: string }[] }[] }) => v.people.map((p) => [p.name, p.items.map((i) => i.label)]);

it('keeps one list for each person and never shows a wish to the person it is for', async () => {
  const a = wishlist(db, ana, clock);
  const b = wishlist(db, bob, clock);
  await a.add({ user_id: bob, label: 'Wool socks', cents: 1299, store: 'Mill Store', sale_until: '2046-03-07' });
  const view = await a.add({ member_id: kid, label: 'Chess clock' });
  expect(names(view)).toEqual([['bob', ['Wool socks']], ['Hank', ['Chess clock']]]);
  expect(view.people[0]!.items[0]).toMatchObject({ cents: 1299, store: 'Mill Store', sale: { until: '2046-03-07', over: false, soon: true } });
  // Bob does not see his own list, and cannot find, change or remove the wish.
  const seen = await b.view();
  expect(seen.people.map((p) => p.name)).toEqual(['ana', 'Hank']);
  expect(seen.people.flatMap((p) => p.items.map((i) => i.label))).toEqual(['Chess clock']);
  const id = view.people[0]!.items[0]!.id;
  await expect(b.remove(id)).rejects.toMatchObject({ status: 404 });
  await expect(b.change(id, { cents: 1 })).rejects.toMatchObject({ status: 404 });
  // A gift for yourself cannot be added.
  await expect(b.add({ user_id: bob, label: 'Boots' })).rejects.toMatchObject({ status: 400 });
  expect((await a.change(id, { cents: 999, sale_until: null })).people[0]!.items[0]).toMatchObject({ cents: 999, sale: null });
  expect(names(await a.remove(id))).toEqual([['bob', []], ['Hank', ['Chess clock']]]);
});

it('checks what is sent', async () => {
  const a = wishlist(db, ana, clock);
  await expect(a.add({ member_id: kid, label: ' ' })).rejects.toMatchObject({ status: 400 });
  await expect(a.add({ label: 'Hat' })).rejects.toMatchObject({ status: 400 });
  await expect(a.add({ member_id: kid, user_id: bob, label: 'Hat' })).rejects.toMatchObject({ status: 400 });
  await expect(a.add({ member_id: kid, label: 'Hat', cents: -5 })).rejects.toMatchObject({ status: 400 });
  await expect(a.add({ member_id: kid, label: 'Hat', sale_until: 'soon' })).rejects.toMatchObject({ status: 400 });
  await expect(a.add({ member_id: 9999, label: 'Hat' })).rejects.toMatchObject({ status: 404 });
});

it('reminds about a sale that ends soon, and never to the person the gift is for', async () => {
  await wishlist(db, ana, clock).add({ user_id: bob, label: 'Wool socks', store: 'Mill Store', sale_until: '2046-03-06' });
  await db.run("INSERT INTO next_trip_items (owner_id, label, sale_until, created_at) VALUES (?, 'Olive oil', '2046-03-05', 'x')", [ana]);
  const lines = async (user: number) => (await reminders(db, user, clock).digest()).lines.filter((l) => l.title.startsWith('Sale ends')).map((l) => `${l.title} | ${l.detail}`);
  expect(await lines(ana)).toEqual(['Sale ends: Olive oil | next trip · last day today', 'Sale ends: Wool socks | for bob · Mill Store · 1 day left']);
  expect(await lines(bob)).toEqual(['Sale ends: Olive oil | next trip · last day today']);
});
