/**
 * The trash (/api/trash), and the hook that puts every delete in it.
 *
 * `withTrash` goes over the whole address list once: each DELETE address named in TRASHED copies what it is about to
 * delete (core/src/trash.ts), runs the delete as before, and files the copy under the person who deleted it. A DELETE
 * address that removes nothing kept (an undo, a sign-in, a key) is named in NOT_TRASHED with the reason, and a test
 * fails if a DELETE address is in neither list.
 *
 * The same list serves the server and the phone app, because both answer from everydayRoutes.
 */
import { bringBack, CannotBringBack, deleting, forgetTrash, trashOf, type Db } from '../../core/src/index.ts';
import { Refusal, type Context, type Route } from './http.ts';

/** What a DELETE address removes: the table its id is from, where it was in words, and the column to call it by. */
export type Trashed = {
  area: string; table: string; label: string | ((db: Db, id: number) => Promise<string>);
  /** Which number in the address is the row's id: the first (the default), or the last ('care/:id/visits/:n'). */
  id?: 'last';
};

/** The address with :id where the number goes, without /api/: 'kitchen/recipes/:id'. */
export const routeKey = (pattern: RegExp) => pattern.source
  .replace(/^\^\\?\/api\\?\//, '').replace(/\$$/, '')
  .replaceAll('(\\d{1,15})', ':id').replaceAll('([0-9]{1,15})', ':id').replaceAll('[0-9]{1,15}', ':n').replaceAll('\\/', '/');

/** Every DELETE address that removes something kept. */
export const TRASHED: Record<string, Trashed> = {
  'kitchen/recipes/:id': { area: 'Recipes', table: 'recipes', label: 'title' },
  'kitchen/pantry/:id': { area: 'Pantry', table: 'pantry', label: async (db, id) => (await db.get<{ name: string }>('SELECT i.name FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id WHERE p.id = ?', [id]))?.name ?? '' },
  'things/places/:id': { area: 'Places', table: 'places', label: 'name' },
  'things/items/:id': { area: 'Things', table: 'items', label: 'name' },
};

/** DELETE addresses that remove nothing kept, and why. */
export const NOT_TRASHED: Record<string, string> = {
  'trash/:id': 'deleting from the trash is for good, on purpose',
};

/** Puts each named DELETE address through the trash. Everything else is left as it is. */
export function withTrash(db: Db, routes: Route[]): Route[] {
  return routes.map((route) => {
    const [method, pattern, handler] = route;
    const how = method === 'DELETE' ? TRASHED[routeKey(pattern)] : undefined;
    if (!how) return route;
    return [method, pattern, async (c: Context) => {
      // Only a number from the address is trusted; nothing is kept for an id that is not there.
      const id = how.id === 'last' ? Number(/\/([0-9]{1,15})$/.exec(c.path)?.[1] ?? 0) : c.id;
      const label = typeof how.label === 'string'
        ? String((await db.get<Record<string, string>>(`SELECT "${how.label}" AS l FROM "${how.table}" WHERE id = ?`, [id]))?.l ?? '')
        : await how.label(db, id);
      return deleting(db, { person: c.user.id, area: how.area, table: how.table, ids: [id], label, now: c.clock() }, () => handler(c));
    }] as Route;
  });
}

const ID = '(\\d{1,15})';
const at = (path: string) => new RegExp(`^/api/${path.replaceAll(':id', ID)}$`);

/** The Trash page: what you deleted in the last 30 days, bring one back, or delete one for good. */
export function trashRoutes(db: Db): Route[] {
  return [
    ['GET', at('trash'), async (c) => ({ json: await trashOf(db, c.user.id, c.clock()) })],
    ['POST', at('trash/:id/back'), async (c) => {
      try {
        return { json: await bringBack(db, c.user.id, c.id) };
      } catch (problem) {
        if (problem instanceof CannotBringBack) throw new Refusal(409, problem.message);
        throw problem;
      }
    }],
    ['DELETE', at('trash/:id'), async (c) => {
      if (!(await forgetTrash(db, c.user.id, c.id))) throw new Refusal(404, 'That is no longer in the trash.');
      return { json: { ok: true } };
    }],
  ];
}
