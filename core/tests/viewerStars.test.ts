/** A kid or helper reads the household's kitchen as the adult, but never sees that adult's own stars. */
import { expect, it } from 'vitest';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

it('"mine" stars are the signed-in person\'s own', async () => {
  const db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  const charlie = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('charlie', 'x', 'adult', 'now')")).lastId;
  const hank = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('hank', 'x', 'kid', 'now')")).lastId;
  const adult = kitchen(db, charlie);
  const recipe = await adult.createRecipe({ title: 'Bean rice', ingredients_text: '1 cup rice' });
  await adult.setStar(recipe.id, 'mine', true);
  expect((await adult.getRecipe(recipe.id)).starred).toBe(true);
  expect((await adult.suggestMeals())[0]!.star).toBe('mine');

  const kid = kitchen(db, charlie, () => new Date(), hank);
  expect((await kid.getRecipe(recipe.id)).starred).toBe(false);
  expect((await kid.listRecipes())[0]!.starred).toBe(false);
  expect((await kid.listRecipes({ starred: true }))).toHaveLength(0);
  expect((await kid.suggestMeals())[0]!.star).toBeNull();
});
