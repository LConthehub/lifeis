/**
 * Tags on foods: a food (the same one in the pantry, on the grocery list and in recipes) can carry tags, the pantry
 * list shows them, a tag's page lists the food, and joining two foods keeps the tags. Every name here is made up.
 */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { tags } from '../src/tags.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let owner: number;
let k: Kitchen;
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('owner', 'x', 'adult', 'now')")).lastId;
  k = kitchen(db, owner, clock);
});

it('a food carries tags, the pantry list shows them, and the tag page lists the food', async () => {
  const beans = await k.savePantry({ name: 'Black beans', quantity: 3, unit: 'can' });
  await k.savePantry({ name: 'Rice', quantity: 2, unit: 'lb' });
  const t = tags(db, owner, clock);
  const canned = await t.create('Food bank > Canned');
  expect((await t.set('food', beans.ingredient_id, [canned.id])).map((tag) => tag.path)).toEqual(['Food bank > Canned']);
  const { items } = await k.listPantry();
  expect(items.map((p) => [p.name, (p.tag_list ?? []).map((tag) => tag.path)])).toEqual([['Black beans', ['Food bank > Canned']], ['Rice', []]]);
  const page = await t.page(canned.id);
  expect(page.groups).toEqual([{ kind: 'food', label: 'Food', items: [expect.objectContaining({ kind: 'food', id: beans.ingredient_id, title: 'Black beans', link: '/pantry' })] }]);
  // Asking for the folder asks for the tags inside it too.
  expect((await t.page((await t.list()).find((tag) => tag.path === 'Food bank')!.id)).total).toBe(1);
  // A food that isn't this person's can't be tagged.
  await expect(t.set('food', 9999, [canned.id])).rejects.toThrow(problem(404));
});

it('joining two foods keeps the tags of both, once each', async () => {
  const a = await k.savePantry({ name: 'Soda crackers', quantity: 1, unit: 'can' });
  const b = await k.savePantry({ name: 'Saltines', quantity: 2, unit: 'can' });
  const t = tags(db, owner, clock);
  const canned = await t.create('Canned');
  const bank = await t.create('Food bank');
  await t.set('food', a.ingredient_id, [canned.id, bank.id]);
  await t.set('food', b.ingredient_id, [canned.id]);
  await k.sayIsSame(a.ingredient_id, b.ingredient_id);
  expect((await t.of('food', b.ingredient_id)).map((tag) => tag.name).sort()).toEqual(['Canned', 'Food bank']);
  expect(await db.all("SELECT target_id FROM tag_links WHERE kind = 'food' AND target_id = ?", [a.ingredient_id])).toEqual([]);
});
