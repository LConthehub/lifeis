/** A recipe from a book stays marked as one when it is edited, so it is never shared out. */
import { expect, it } from 'vitest';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { fromBook } from '../src/bookImport.ts';
import { calendar } from '../src/calendar.ts';
import { memoryDb } from './memoryDb.ts';

it('editing "Where it\'s from" keeps the book mark, and other recipes are left as typed', async () => {
  const db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  const charlie = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('charlie', 'x', 'adult', 'now')")).lastId;
  const k = kitchen(db, charlie, () => new Date('2046-03-05T12:00:00Z'));
  const { ids } = await k.bringInBookRecipes('Weeknight Suppers', [{ title: 'Bean rice', ingredients_text: '1 cup rice' }]);
  const book = await k.getRecipe(ids[0]!);
  const flag = async (id: number) => (await db.get<{ tags: string | null }>('SELECT tags FROM recipes WHERE id = ?', [id]))?.tags;

  const cleared = await k.updateRecipe(book.id, { title: 'Bean rice', source_url: '' });
  expect(cleared.source_url).toBe('Book: Weeknight Suppers');
  const retyped = await k.updateRecipe(book.id, { title: 'Bean rice', source_url: 'my old copy' });
  expect(retyped.source_url).toBe('Book: my old copy');
  expect(fromBook(await flag(book.id))).toBe(true);

  const plain = await k.createRecipe({ title: 'Chicken and rice', source_url: 'from Hank' });
  expect((await k.updateRecipe(plain.id, { title: 'Chicken and rice', source_url: 'from Loretta' })).source_url).toBe('from Loretta');

  // Typing "Book: ..." by hand is only text: that recipe still goes out with the rest.
  const typed = await k.createRecipe({ title: 'Grandma stew', source_url: 'Book: Grandma', ingredients_text: '1 cup beans' });
  expect(fromBook(await flag(typed.id))).toBe(false);
  expect((await k.listRecipes({ outward: true })).map((r) => r.title)).toEqual(['Chicken and rice', 'Grandma stew']);
  expect((await k.listRecipes()).map((r) => r.title).sort()).toEqual(['Bean rice', 'Chicken and rice', 'Grandma stew']);

  // A meal planned from a book recipe shows its title inside Life Is, but not in what goes outside (the feed, an AI app).
  await db.run("INSERT INTO meal_plan (owner_id, day, meal, recipe_id, created_at) VALUES (?, '2046-03-06', 'dinner', ?, 'now')", [charlie, book.id]);
  const cal = calendar(db, charlie, () => new Date('2046-03-05T12:00:00Z'));
  expect((await cal.between('2046-03-06', 1)).find((e) => e.kind === 'meal')?.title).toBe('Bean rice');
  const out = (await cal.between('2046-03-06', 1, null, true)).find((e) => e.kind === 'meal')!;
  expect(out.title).toBe('A meal');
  expect(out.link).toBe('/week');
});
