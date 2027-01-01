/** The AI apps' make_stickers: another person's thing is not there, a thing keeps its code, and the in-app assistant is not offered it. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { assistantTools, callToolFull, type Live } from '../src/connector.ts';
import { inventory } from '../src/inventory.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
let bob: number;
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 10, 0, 0)), { today: () => '2046-03-05' });
async function live(owner: number, id?: number): Promise<Live> {
  const made = id ?? (await db.run(
    "INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, may_edit, may_remove, access_hash, refresh_hash, created_at) VALUES (?, 'c1', 'Claude', 'Claude on my iPad', 'things', 1, 0, 0, 'a', 'b', 'now')", [owner])).lastId;
  return { id: made, owner, name: 'Claude on my iPad', sections: ['things'], may_add: true, may_edit: false, may_remove: false };
}
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('ana', 'x', 'adult', 'now')")).lastId;
  bob = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('bob', 'x', 'adult', 'now')")).lastId;
});

it('hands back what to print, keeps each thing\'s code, and refuses what is not theirs', async () => {
  const things = inventory(db, ana, clock);
  const kind = (await things.createKind({ name: 'Devices' })).find((k) => k.name === 'Devices')!;
  const printer = await things.createItem({ kind_id: kind.id, name: 'Sublimation' });
  const first = await callToolFull(db, clock, await live(ana), 'make_stickers', { ids: [printer.id] });
  expect(first.stickers).toMatchObject({ size: 'large', theme: 'classic', orientation: 'wide', items: [{ name: 'Sublimation' }] });
  expect(first.stickers!.items[0]!.code).toMatch(/^[2-9A-HJ-NP-Z]{10}$/);
  const again = await callToolFull(db, clock, await live(ana), 'make_stickers', { ids: [printer.id], size: 'small' });
  expect(again.stickers!.items[0]!.code).toBe(first.stickers!.items[0]!.code);
  expect(again.stickers!.size).toBe('small');
  await expect(callToolFull(db, clock, await live(bob), 'make_stickers', { ids: [printer.id] })).rejects.toEqual(problem(404));
  await expect(callToolFull(db, clock, await live(ana), 'make_stickers', { ids: [printer.id], size: 'huge' })).rejects.toEqual(problem(400));
  await expect(callToolFull(db, clock, await live(ana), 'make_stickers', { ids: [printer.id], theme: 'nope' })).rejects.toEqual(problem(400));
  const themed = await callToolFull(db, clock, await live(ana), 'make_stickers', { ids: [printer.id], size: 'tiny', orientation: 'tall', theme: 'frog', show: { place: false } });
  expect(themed.stickers).toMatchObject({ size: 'tiny', orientation: 'tall', theme: 'frog', show: { name: true, place: false, asset: true } });
});

it('is never offered to, or run for, the in-app assistant', async () => {
  expect(assistantTools(['things']).map((t) => t.name)).not.toContain('make_stickers');
  const things = inventory(db, ana, clock);
  const kind = (await things.createKind({ name: 'Devices' })).find((k) => k.name === 'Devices')!;
  const printer = await things.createItem({ kind_id: kind.id, name: 'Regular' });
  await expect(callToolFull(db, clock, await live(ana, 0), 'make_stickers', { ids: [printer.id] })).rejects.toEqual(problem(404));
});
