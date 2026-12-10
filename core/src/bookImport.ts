/**
 * Bringing recipes in from a book (an epub), on a Life Is the person hosts only.
 *
 * The switch is one household-wide setting (the `settings` table, so nothing to migrate), OFF until a person in charge
 * turns it on. Where it is not offered at all (the phone app keeping data on the phone, the demo) the server never
 * has the addresses, so no setting can open them. See server/src/bookImportRoutes.ts.
 *
 * Recipes that came from a book carry "Book: <title>" as where they are from, and a hidden mark (BOOK_FLAG) that only
 * the import sets, so a recipe typed with "Book: ..." is not taken for one. Everything that sends
 * recipes outward (an AI app, the assistant, the Nextcloud download) leaves those out: `notFromBook`.
 */
import type { Queries } from './db.ts';
import { mayChangeFeatures } from './features.ts';
import { BOOK_FLAG } from './bookRecipes.ts';
import { Problem } from './problem.ts';

const SETTING = 'book_import_on';

export const BOOK_SERVICE = {
  name: 'Recipes from your books',
  sends: 'Nothing is sent anywhere. The book is read here, and the file is not kept.',
};

export async function bookImportOn(q: Queries): Promise<boolean> {
  return (await q.get<{ value: string | null }>('SELECT value FROM settings WHERE key = ?', [SETTING]))?.value === '1';
}

export async function setBookImport(q: Queries, viewer: number, on: boolean): Promise<boolean> {
  if (!(await mayChangeFeatures(q, viewer))) throw new Problem(403, 'Only a person in charge can turn this on or off. Ask one of them.');
  await q.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [SETTING, on ? '1' : '0']);
  return on;
}

/** A piece of SQL for a recipes table (give its alias): true for a recipe that did not come from a book. */
export const notFromBook = (alias = 'recipes') => `COALESCE(${alias}.tags, '') <> '${BOOK_FLAG}'`;
/** Whether a recipe's mark (its `tags` column) says it came from a book. */
export const fromBook = (mark: string | null | undefined) => mark === BOOK_FLAG;
