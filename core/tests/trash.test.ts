/**
 * The trash: a delete keeps a copy of everything it removed, and bringing it back puts it all back as it was.
 */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { inventory } from '../src/inventory.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { bringBack, CannotBringBack, deleting, forget, tidy, trashOf } from '../src/trash.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let k: Kitchen;
let me: number;
const NOW = new Date('2046-03-05T12:00:00Z');

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  me = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('owner', 'x', 'adult', 'now')")).lastId;
  k = kitchen(db, me);
});

const count = async (sql: string, args: (string | number)[] = []) => Number((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${sql}`, args))!.n);
const dump = async (table: string) => db.all(`SELECT * FROM ${table} ORDER BY rowid`);

it('a deleted recipe and its lines come back whole, with the same id', async () => {
  const soup = await k.createRecipe({ title: 'Soup', servings: 2, ingredients_text: '1 onion\n500 ml stock\n1 tsp salt' });
  const before = { recipes: await dump('recipes'), lines: await dump('recipe_lines') };
  await deleting(db, { person: me, area: 'Recipes', table: 'recipes', ids: [soup.id], label: 'Soup', now: NOW }, () => k.deleteRecipe(soup.id));
  expect(await count('recipes')).toBe(0);
  expect(await count('recipe_lines')).toBe(0);

  const listed = await trashOf(db, me, NOW);
  expect(listed).toHaveLength(1);
  expect(listed[0]).toMatchObject({ area: 'Recipes', label: 'Soup', gone_on: '2046-04-04' });

  const back = await bringBack(db, me, listed[0]!.id);
  expect(back).toEqual({ table: 'recipes', id: soup.id });
  expect(await dump('recipes')).toEqual(before.recipes);
  expect(await dump('recipe_lines')).toEqual(before.lines);
  expect(await trashOf(db, me, NOW)).toHaveLength(0);
});

it('a recipe whose id was taken by a new one comes back under a new id, with its lines', async () => {
  const soup = await k.createRecipe({ title: 'Soup', servings: 2, ingredients_text: '1 onion\n2 carrots' });
  await deleting(db, { person: me, area: 'Recipes', table: 'recipes', ids: [soup.id], label: 'Soup', now: NOW }, () => k.deleteRecipe(soup.id));
  // recipes may reuse an id: something new takes it, or it doesn't. Either way both end up there.
  await k.createRecipe({ title: 'Stew', servings: 4, ingredients_text: '1 potato' });
  const [entry] = await trashOf(db, me, NOW);
  const back = await bringBack(db, me, entry!.id);
  const titles = (await db.all<{ title: string }>('SELECT title FROM recipes ORDER BY title')).map((r) => r.title);
  expect(titles).toEqual(['Soup', 'Stew']);
  expect(await count('recipe_lines WHERE recipe_id = ?', [back.id])).toBe(2);
});

it('a deleted place comes back, and the food that was in it goes back in it', async () => {
  const things = inventory(db, me);
  const [shelf] = await things.createPlace({ name: 'Shelf' });
  await k.savePantry({ name: 'Rice', quantity: 1, place_id: shelf!.id } as Parameters<Kitchen['savePantry']>[0]);
  const rice = (await db.get<{ id: number; place_id: number | null }>("SELECT p.id, p.place_id FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id WHERE i.name = 'Rice' COLLATE NOCASE"))!;
  expect(rice.place_id).toBe(shelf!.id);

  await deleting(db, { person: me, area: 'Places', table: 'places', ids: [shelf!.id], label: 'Shelf', now: NOW }, () => things.deletePlace(shelf!.id));
  expect((await db.get<{ place_id: number | null }>('SELECT place_id FROM pantry WHERE id = ?', [rice.id]))!.place_id).toBe(null);

  const [entry] = await trashOf(db, me, NOW);
  await bringBack(db, me, entry!.id);
  expect((await db.get<{ place_id: number | null }>('SELECT place_id FROM pantry WHERE id = ?', [rice.id]))!.place_id).toBe(shelf!.id);
});

it('a delete that fails puts nothing in the trash', async () => {
  const soup = await k.createRecipe({ title: 'Soup', servings: 2, ingredients_text: '1 onion' });
  await expect(deleting(db, { person: me, area: 'Recipes', table: 'recipes', ids: [soup.id], label: 'Soup', now: NOW }, async () => { throw new Error('no'); })).rejects.toThrow('no');
  expect(await trashOf(db, me, NOW)).toHaveLength(0);
  expect(await count('recipes')).toBe(1);
});

it('each person sees only what they deleted, and only they can bring it back or delete it for good', async () => {
  const other = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('other', 'x', 'adult', 'now')")).lastId;
  const soup = await k.createRecipe({ title: 'Soup', servings: 2, ingredients_text: '1 onion' });
  await deleting(db, { person: me, area: 'Recipes', table: 'recipes', ids: [soup.id], label: 'Soup', now: NOW }, () => k.deleteRecipe(soup.id));
  const [entry] = await trashOf(db, me, NOW);
  expect(await trashOf(db, other, NOW)).toHaveLength(0);
  await expect(bringBack(db, other, entry!.id)).rejects.toBeInstanceOf(CannotBringBack);
  expect(await forget(db, other, entry!.id)).toBe(false);
  expect(await forget(db, me, entry!.id)).toBe(true);
  expect(await trashOf(db, me, NOW)).toHaveLength(0);
});

it('after 30 days an entry is gone for good', async () => {
  const soup = await k.createRecipe({ title: 'Soup', servings: 2, ingredients_text: '1 onion' });
  await deleting(db, { person: me, area: 'Recipes', table: 'recipes', ids: [soup.id], label: 'Soup', now: NOW }, () => k.deleteRecipe(soup.id));
  expect(await tidy(db, new Date('2046-04-04T11:00:00Z'))).toBe(0);
  expect(await trashOf(db, me, new Date('2046-04-04T13:00:00Z'))).toHaveLength(0);
  expect(await count('trash')).toBe(0);
});

it('something that belongs to a thing deleted since cannot come back until that thing does', async () => {
  const things = inventory(db, me);
  const [shelf] = await things.createPlace({ name: 'Shelf' });
  const [, box] = await things.createPlace({ name: 'Box', parent_id: shelf!.id });
  // The box goes first, then the shelf it was in.
  await deleting(db, { person: me, area: 'Places', table: 'places', ids: [box!.id], label: 'Box', now: NOW }, () => things.deletePlace(box!.id));
  await deleting(db, { person: me, area: 'Places', table: 'places', ids: [shelf!.id], label: 'Shelf', now: new Date(NOW.getTime() + 1000) }, () => things.deletePlace(shelf!.id));
  const [shelfEntry, boxEntry] = await trashOf(db, me, NOW);
  expect(shelfEntry!.label).toBe('Shelf');
  await expect(bringBack(db, me, boxEntry!.id)).rejects.toThrow(/Bring that back first/);
  await bringBack(db, me, shelfEntry!.id);
  await bringBack(db, me, boxEntry!.id);
  expect((await db.all<{ name: string }>('SELECT name FROM places ORDER BY name')).map((p) => p.name)).toEqual(['Box', 'Shelf']);
});
