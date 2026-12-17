/** 25 recipes are free in the phone app: the 26th is refused in words, a file too big adds nothing, and what is there stays usable. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { migrate } from '../src/migrations.ts';
import { FREE_RECIPES, recipesKept, setRecipeLimit } from '../src/recipeLimit.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let k: Kitchen;
const clock = Object.assign(() => new Date(2046, 2, 5, 9, 0, 0), { today: () => '2046-03-05' });
const soup = (n: number) => ({ title: `Soup ${n}`, ingredients_text: '2 cups beans', steps_text: 'Cook it.' });

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  const ana = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('ana', 'x', 'now')")).lastId;
  k = kitchen(db, ana, clock);
});
afterEach(() => setRecipeLimit(null));

it('has no limit unless the app sets one (a Life Is someone hosts, or once unlocked)', async () => {
  for (let n = 0; n <= FREE_RECIPES; n += 1) await k.createRecipe(soup(n));
  expect(await recipesKept(db)).toBe(FREE_RECIPES + 1);
});

it('keeps 25, refuses the 26th, and deleting one makes room', async () => {
  setRecipeLimit(FREE_RECIPES);
  let last = 0;
  for (let n = 0; n < FREE_RECIPES; n += 1) last = (await k.createRecipe(soup(n))).id;
  await expect(k.createRecipe(soup(99))).rejects.toMatchObject({ status: 402, message: expect.stringMatching(/keeps 25 recipes free.*Nothing was added/) });
  // What is there can still be changed and cooked.
  expect((await k.updateRecipe(last, { ...soup(1), title: 'Better soup' })).title).toBe('Better soup');
  await k.cookedIt(last, 'Good');
  await k.deleteRecipe(last);
  await k.createRecipe(soup(100));
  setRecipeLimit(null);
  await k.createRecipe(soup(101));
  expect(await recipesKept(db)).toBe(FREE_RECIPES + 1);
});

it('someone already past 25 keeps them all, and a paste that would go past adds none of it', async () => {
  for (let n = 0; n < 23; n += 1) await k.createRecipe(soup(n));
  setRecipeLimit(FREE_RECIPES);
  const three = JSON.stringify([1, 2, 3].map((n) => ({ '@type': 'Recipe', name: `Pie ${n}`, recipeIngredient: ['1 cup flour'], recipeInstructions: 'Bake.' })));
  await expect(k.importRecipes(three)).rejects.toMatchObject({ status: 402 });
  expect(await recipesKept(db)).toBe(23);
  setRecipeLimit(null);
  for (let n = 30; n < 40; n += 1) await k.createRecipe(soup(n));
  setRecipeLimit(FREE_RECIPES);
  expect((await k.listRecipes({})).length).toBe(33);
  await expect(k.createRecipe(soup(50))).rejects.toMatchObject({ status: 402 });
});
