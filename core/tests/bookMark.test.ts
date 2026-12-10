/** A recipe from a book stays marked as one when it is edited, so it is never shared out. */
import { expect, it } from 'vitest';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { fromBook } from '../src/bookImport.ts';
import { memoryDb } from './memoryDb.ts';

it('editing "Where it\'s from" keeps the book mark, and other recipes are left as typed', async () => {
  const db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  const charlie = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('charlie', 'x', 'adult', 'now')")).lastId;
  const k = kitchen(db, charlie, () => new Date('2046-03-05T12:00:00Z'));
  const book = await k.createRecipe({ title: 'Bean rice', source_url: 'Book: Weeknight Suppers', ingredients_text: '1 cup rice' });

  const cleared = await k.updateRecipe(book.id, { title: 'Bean rice', source_url: '' });
  expect(cleared.source_url).toBe('Book: Weeknight Suppers');
  const retyped = await k.updateRecipe(book.id, { title: 'Bean rice', source_url: 'my old copy' });
  expect(retyped.source_url).toBe('Book: my old copy');
  expect(fromBook(retyped.source_url)).toBe(true);

  const plain = await k.createRecipe({ title: 'Chicken and rice', source_url: 'from Hank' });
  expect((await k.updateRecipe(plain.id, { title: 'Chicken and rice', source_url: 'from Loretta' })).source_url).toBe('from Loretta');
});
