/**
 * The addresses for bringing recipes in from a book (/api/kitchen/book-import): a Life Is the person hosts only.
 *
 * Where it is offered is decided by where these routes exist. They are added in app.ts (the server) and nowhere
 * else: the phone app that keeps data on the phone builds its address table from everydayRoutes.ts and never has
 * them, so a request there is "not found" however the pages are changed. They are also refused in the demo, while
 * the household switch is off (it starts off), to kids and helpers (kinds.ts), and to API keys (apiReach.ts).
 *
 * The book arrives as base64 text in one request, is read in memory (zipRead.ts, core/'s bookRecipes.ts) and is
 * never written to disk or kept. What is kept is only the recipes the person chose, and only on "save".
 */
import { BOOK_IMPORT_SERVICE, bookImportOn, findBookRecipes, mayChangeFeatures, setBookImport, MAX_BOOK_RECIPES, Problem, type BookFiles, type Db, type RecipeInput } from '../../core/src/index.ts';
import { notUnderstood, read, Refusal, type Context, type Route } from './http.ts';
import { BOOK_LIMITS, openZip } from './zipRead.ts';

/** A book of 50 MB as base64, with room for the rest of the request. */
export const MAX_BOOK_BODY_BYTES = Math.ceil(BOOK_LIMITS.maxBytes * 4 / 3) + 64 * 1024;
export const BOOK_PATH = /^\/api\/kitchen\/book-import\/read$/;

const text = (value: unknown, most: number) => (typeof value === 'string' ? value.slice(0, most) : null);
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export function bookImportRoutes(db: Db, options: { demo?: boolean } = {}): Route[] {
  const must = async () => {
    if (options.demo) throw new Refusal(403, "Books can't be brought in to the demo. In your own Life Is they can.");
    if (!(await bookImportOn(db))) throw new Refusal(403, 'Recipes from your books are turned off. A person in charge can turn them on in Settings, under "Your data".');
  };
  return [
    ['GET', /^\/api\/kitchen\/book-import$/, async (c: Context) => ({
      json: { available: !options.demo, on: !options.demo && await bookImportOn(db), can_change: !options.demo && await mayChangeFeatures(db, c.user.id), service: BOOK_IMPORT_SERVICE, most_mb: Math.floor(BOOK_LIMITS.maxBytes / 1024 / 1024) },
    })],
    ['PUT', /^\/api\/kitchen\/book-import$/, async (c: Context) => {
      if (options.demo) throw new Refusal(403, "Books can't be brought in to the demo. In your own Life Is they can.");
      const on = await setBookImport(db, c.user.id, read.yesNo(c.body, 'on'));
      return { json: { available: true, on, can_change: true, service: BOOK_IMPORT_SERVICE, most_mb: Math.floor(BOOK_LIMITS.maxBytes / 1024 / 1024) } };
    }],
    // Look over a book: its chapters and the recipes found in it. Nothing is kept, and the file is not kept either.
    ['POST', BOOK_PATH, async (c: Context) => {
      await must();
      const sent = read.text(c.body, 'file');
      if (!/^[A-Za-z0-9+/=\s]*$/.test(sent)) throw notUnderstood('file');
      const zip = openZip(new Uint8Array(Buffer.from(sent, 'base64')));
      const files: BookFiles = { names: zip.names, encrypted: zip.encrypted, text: (name) => zip.read(name)?.toString('utf8') ?? null };
      const book = findBookRecipes(files);
      return { json: book };
    }],
    // Keep the recipes the person chose, as they were shown. Each is marked as from the book and stays private to the household.
    ['POST', /^\/api\/kitchen\/book-import\/save$/, async (c: Context) => {
      await must();
      const title = read.text(c.body, 'book');
      const list = read.records(c.body, 'recipes');
      if (list.length === 0) throw new Problem(400, 'Check at least one recipe to save.');
      if (list.length > MAX_BOOK_RECIPES) throw new Problem(400, `Keep it to ${MAX_BOOK_RECIPES} recipes at a time.`);
      const recipes: RecipeInput[] = list.map((one) => ({
        title: text(one.title, 300) ?? '', description: text(one.description, 6000), servings: num(one.servings), prep_minutes: num(one.prep_minutes), cook_minutes: num(one.cook_minutes),
        ingredients_text: text(one.ingredients_text, 100_000), steps_text: text(one.steps_text, 100_000), notes: text(one.notes, 20_000),
      }));
      return { status: 201, json: await c.kitchen.bringInBookRecipes(title.slice(0, 200), recipes) };
    }],
  ];
}
