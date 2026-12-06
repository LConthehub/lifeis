/**
 * What an API key may reach, address by address (apiKeys.ts says how a key is checked).
 *
 * Three layers, so one mistake is not enough to let something out:
 *
 * 1. Every address in a part a key can be given is listed here, as OPEN or as SHUT with the reason. An address in
 *    neither list is refused, and a test fails until it is put in one, so a new address is never let in by accident.
 * 2. Guns and ammunition: an address that names a thing (or one of its pieces, uses or papers) is refused when that
 *    thing is a gun or ammunition, and so is making or changing a thing to a gun or ammunition kind.
 * 3. What goes back is looked over: every amount of money (anything in cents, any price), every gift, and anything
 *    marked as a gun or ammunition is taken out before it leaves.
 */
import { areaOf, type Db } from '../../core/src/index.ts';
import type { Body } from './http.ts';
import { routeKey } from './trashRoutes.ts';

const MONEY = 'money: amounts are never reached by a key';
const OUTSIDE = 'reaches another website for the person; a key never makes Life Is reach out';
const IMPORT = 'brings in a file or a whole list, on its page, with a look first';
const GUNS = 'guns and ammunition can be among them';
const SHARING = 'who can see what is chosen only on the page';
const HOUSEHOLD = 'who is in the household is changed only in Settings';
const PAGE = 'a step of a page (a camera scan or a cooking screen), not a record';

/** Each address a key may use, as "METHOD path" (routeKey's shape: :id for a number). */
export const OPEN = new Set<string>([
  // recipes
  'GET kitchen/ingredients', 'PUT kitchen/ingredients/:id',
  'GET kitchen/foods', 'GET kitchen/foods/look-alikes', 'GET kitchen/foods/:id', 'POST kitchen/foods/same', 'POST kitchen/foods/apart',
  'POST kitchen/foods/:id/names', 'DELETE kitchen/foods/names/:id', 'PUT kitchen/foods/:id/buying', 'POST kitchen/foods/:id/measures', 'DELETE kitchen/foods/measures/:id',
  'GET kitchen/recipes', 'POST kitchen/recipes', 'GET kitchen/recipes/:id', 'PUT kitchen/recipes/:id', 'DELETE kitchen/recipes/:id',
  'GET kitchen/recipes/:id/can-make', 'POST kitchen/recipes/:id/cooked', 'DELETE kitchen/cooked/:id',
  'GET kitchen/recipes/:id/photo', 'PUT kitchen/recipes/:id/photo', 'DELETE kitchen/recipes/:id/photo',
  'GET cooking/recipes/:id/steps', 'POST cooking/recipes/:id/note',
  // meals
  'GET prep/recipes/:id', 'PUT prep/recipes/:id', 'GET prep/meals/:id', 'PUT prep/meals/:id', 'GET prep/coming',
  'GET kitchen/plan', 'POST kitchen/plan', 'PUT kitchen/plan/:id', 'DELETE kitchen/plan/:id', 'POST kitchen/plan/:id/cooked', 'GET kitchen/plan/needs',
  'POST kitchen/plan/copy', 'GET kitchen/plan/templates', 'POST kitchen/plan/templates', 'PUT kitchen/plan/templates/:id', 'DELETE kitchen/plan/templates/:id', 'POST kitchen/plan/templates/:id/use',
  'GET kitchen/meal-names', 'POST kitchen/meal-names', 'PUT kitchen/meal-names/:id', 'DELETE kitchen/meal-names/:id',
  // pantry
  'GET kitchen/pantry', 'PUT kitchen/pantry', 'POST kitchen/pantry/:id/split', 'POST kitchen/pantry/:id/move', 'POST kitchen/pantry/:id/opened',
  'POST kitchen/pantry/:id/batch', 'DELETE kitchen/pantry/:id',
  // groceries
  'GET kitchen/grocery', 'POST kitchen/grocery', 'POST kitchen/grocery/from-plan', 'POST kitchen/grocery/:id/check-off', 'POST kitchen/grocery/clear-done',
  'POST kitchen/grocery/from-pantry-low', 'POST kitchen/grocery/:id/tick', 'DELETE kitchen/grocery/:id', 'POST kitchen/grocery/paste',
  'GET shopping/stores', 'POST shopping/stores', 'PUT shopping/stores/:id', 'DELETE shopping/stores/:id', 'GET shopping/stores/:id/aisles', 'PUT shopping/stores/:id/aisles',
  'PUT shopping/move/:id',
  // things (guns and ammunition kept out by guardedThing and by what goes back)
  'GET things/kinds',
  'GET things/places', 'POST things/places', 'PUT things/places/:id', 'DELETE things/places/:id',
  'GET things/items', 'POST things/items', 'GET things/items/:id', 'PUT things/items/:id', 'DELETE things/items/:id',
  'POST things/items/:id/move', 'POST things/items/:id/gone', 'DELETE things/items/:id/gone', 'GET things/items/:id/history',
  'POST things/items/:id/uses', 'DELETE things/uses/:id',
  'GET things/items/:id/documents', 'POST things/items/:id/documents', 'GET things/documents/:id', 'DELETE things/documents/:id',
  'GET things/items/:id/photo', 'PUT things/items/:id/photo', 'DELETE things/items/:id/photo',
  'GET things/items/:id/pieces', 'POST things/items/:id/pieces', 'POST things/items/:id/pieces/check', 'PUT things/pieces/:id', 'DELETE things/pieces/:id', 'POST things/pieces/:id/shop',
  // chores
  'GET things/upkeep', 'GET things/upkeep/people', 'GET things/upkeep/members', 'GET things/upkeep/scores', 'GET things/upkeep/chart',
  'GET things/upkeep/starters', 'GET things/upkeep/sets', 'POST things/upkeep/sets',
  'POST things/upkeep', 'GET things/upkeep/:id', 'PUT things/upkeep/:id', 'DELETE things/upkeep/:id', 'POST things/upkeep/:id/done',
  'POST things/upkeep/:id/reading', 'DELETE things/upkeep/done/:id',
  // pets
  'GET things/pets', 'POST things/pets', 'GET things/pets/:id', 'PUT things/pets/:id', 'DELETE things/pets/:id',
  'GET things/pets/:id/care', 'POST things/pets/:id/care', 'POST things/pets/:id/weights', 'DELETE things/pets/weights/:id',
  'GET things/pets/:id/photo', 'PUT things/pets/:id/photo', 'DELETE things/pets/:id/photo',
  // projects
  'GET projects', 'POST projects', 'GET projects/activities', 'GET projects/sessions', 'GET projects/:id', 'PUT projects/:id', 'DELETE projects/:id',
  'POST projects/:id/pictures', 'GET projects/pictures/:id', 'PUT projects/pictures/:id', 'DELETE projects/pictures/:id',
  'POST projects/:id/lines', 'PUT projects/lines/:id', 'DELETE projects/lines/:id', 'POST projects/lines/:id/use',
  'POST projects/:id/sessions', 'DELETE projects/sessions/:id',
  // calendar
  'POST calendar/events', 'GET calendar/events/:id', 'PUT calendar/events/:id', 'DELETE calendar/events/:id',
  // media
  'GET media', 'GET media/lists', 'POST media/lists', 'GET media/lists/:id', 'PUT media/lists/:id', 'DELETE media/lists/:id',
  'POST media/lists/:id/titles', 'POST media/lists/:id/take', 'POST media/lists/:id/watched', 'POST media/lists/:id/move',
  'POST media', 'GET media/formats', 'GET media/:id', 'PUT media/:id', 'DELETE media/:id',
  'POST media/:id/copies', 'PUT media/copies/:id', 'POST media/copies/:id/move', 'GET media/copies/:id/history', 'DELETE media/copies/:id',
  'PUT media/:id/stars', 'POST media/:id/log', 'DELETE media/log/:id',
  // plans (gifts are taken out of what goes back; addresses for gifts themselves are in no part)
  'GET plans', 'GET plans/all', 'GET plans/starts', 'POST plans', 'GET plans/:id', 'PUT plans/:id', 'DELETE plans/:id', 'PUT plans/:id/parts',
  'POST plans/:id/copy', 'POST plans/:id/items', 'PUT plans/items/:id', 'DELETE plans/items/:id', 'PUT plans/:id/when-where',
  'PUT plans/:id/food', 'POST plans/:id/food-lines', 'PUT plans/food-lines/:id', 'DELETE plans/food-lines/:id',
  'POST plans/:id/traditions', 'PUT plans/traditions/:id', 'POST plans/traditions/:id/move', 'DELETE plans/traditions/:id',
  'POST plans/:id/photos', 'GET plans/photos/:id', 'PUT plans/photos/:id', 'DELETE plans/photos/:id',
  'GET plans/holidays', 'POST plans/holidays', 'GET plans/holidays/options', 'GET plans/holidays/:id', 'PUT plans/holidays/:id', 'DELETE plans/holidays/:id',
  'POST plans/holidays/:id/years', 'GET plans/holidays/years/:id', 'PUT plans/holidays/years/:id', 'POST plans/holidays/years/:id/finish',
  'POST plans/holidays/years/:id/take-down-done', 'PUT plans/holidays/years/:id/ticks', 'POST plans/holidays/years/:id/steps', 'DELETE plans/holidays/steps/:id',
  'POST plans/holidays/years/:id/decor', 'PUT plans/holidays/decor/:id', 'DELETE plans/holidays/decor/:id',
  'GET plans/trips', 'POST plans/trips', 'GET plans/trips/options', 'GET plans/trips/:id', 'PUT plans/trips/:id', 'DELETE plans/trips/:id',
  'POST plans/trips/:id/years', 'GET plans/trips/years/:id', 'PUT plans/trips/years/:id', 'POST plans/trips/years/:id/finish',
  'POST plans/trips/years/:id/gear', 'POST plans/trips/years/:id/fill-gear', 'PUT plans/trips/gear/:id', 'DELETE plans/trips/gear/:id',
  'POST plans/trips/years/:id/meals', 'DELETE plans/trips/meals/:id', 'POST plans/trips/years/:id/groceries',
  'POST plans/trips/years/:id/catches', 'PUT plans/trips/catches/:id', 'DELETE plans/trips/catches/:id',
  'POST plans/trips/years/:id/harvest', 'DELETE plans/trips/harvest/:id',
  // garden
  'GET garden', 'GET garden/card', 'PUT garden/frost', 'POST garden/seeds', 'GET garden/harvests', 'DELETE garden/harvests/:id',
  'POST garden/plants', 'GET garden/plants/:id', 'PUT garden/plants/:id', 'DELETE garden/plants/:id', 'POST garden/plants/:id/water',
  'POST garden/plants/:id/planted', 'PUT garden/plants/:id/how-it-did', 'POST garden/plants/:id/harvests',
  'POST garden/plants/:id/photos', 'GET garden/photos/:id', 'PUT garden/photos/:id', 'DELETE garden/photos/:id',
  // routines
  'GET routines', 'POST routines', 'GET routines/starters', 'POST routines/starters', 'GET routines/people', 'GET routines/members', 'GET routines/coming',
  'GET routines/:id/history', 'GET routines/:id', 'PUT routines/:id', 'DELETE routines/:id',
  'GET routine-day', 'GET routine-day/times/:id', 'PUT routine-day/steps/:id', 'POST routine-day/times/:id/close', 'PUT routine-day/times/:id', 'POST routine-day/steps/:id/low',
  // jottings
  'GET jottings', 'POST jottings', 'PUT jottings/:id', 'DELETE jottings/:id',
]);

/** Each address in a part that a key may not use, and why. */
export const SHUT: Record<string, string> = {
  'GET cooking/timers': PAGE, 'POST cooking/timers': PAGE, 'POST cooking/timers/:id/more': PAGE, 'DELETE cooking/timers/:id': PAGE,
  'PUT cooking/recipes/:id/steps/:id/fix': PAGE, 'DELETE cooking/recipes/:id/steps/:id/fix': PAGE,
  'GET cooking/places': PAGE, 'GET cooking/places/:id': PAGE, 'PUT cooking/places/:id': PAGE, 'DELETE cooking/places/:id': PAGE, 'POST cooking/places/:id/done': PAGE,
  'POST kitchen/recipes/read': IMPORT, 'POST kitchen/recipes/file/read': IMPORT, 'POST kitchen/recipes/file': IMPORT, 'POST kitchen/recipes/import': IMPORT,
  'POST kitchen/recipes/from-web': OUTSIDE, 'GET kitchen/recipes/from-web': OUTSIDE,
  'POST kitchen/cook/look': PAGE, 'POST kitchen/cook': PAGE, 'POST kitchen/cook/undo': PAGE,
  'POST kitchen/mealboard/read': IMPORT, 'POST kitchen/mealboard': IMPORT,
  'GET kitchen/pantry/scan': PAGE, 'POST kitchen/pantry/scan': PAGE, 'POST kitchen/pantry/scan/undo': PAGE,
  'POST kitchen/grocery/paste/read': PAGE,
  'GET shopping': 'the shopping page, with prices and savings',
  'PUT shopping/settings': 'a setting, changed only in Settings',
  'PUT shopping/prices/:id': MONEY, 'POST shopping/receipt': MONEY, 'GET shopping/trips/:id/receipt': MONEY, 'GET shopping/savings': MONEY,
  'GET shopping/trends': MONEY, 'GET shopping/prices/:id/history': MONEY, 'GET shopping/drops': MONEY, 'POST shopping/drops/:id/claim': MONEY,
  'POST shopping/coupons': MONEY, 'PUT shopping/coupons/:id': MONEY, 'DELETE shopping/coupons/:id': MONEY, 'POST shopping/coupons/:id/use': MONEY,
  'POST shopping/book': MONEY, 'PUT shopping/usual/:id': MONEY,
  'GET shopping/trip': 'a trip in the store, with its total', 'POST shopping/trip': 'a trip in the store, with its total',
  'GET shopping/scan': PAGE, 'PUT shopping/scan': PAGE, 'DELETE shopping/scan': PAGE,
  'POST things/kinds': 'a kind named for guns becomes a gun kind', 'PUT things/kinds/:id': GUNS, 'DELETE things/kinds/:id': GUNS,
  'POST things/kinds/:id/activity': GUNS, 'POST things/kinds/:id/fields': GUNS, 'PUT things/fields/:id': GUNS, 'DELETE things/fields/:id': GUNS,
  'GET things/catalog': GUNS, 'POST things/catalog/make': GUNS,
  'POST things/homebox/read': IMPORT, 'POST things/homebox': IMPORT,
  'GET things/places/stickers': PAGE, 'GET things/places/sticker': PAGE,
  'GET things/items/:id/sharing': SHARING, 'PUT things/items/:id/sharing': SHARING,
  'GET things/items/:id/links': 'a link can lead to any part, guns among them', 'POST things/items/:id/links': 'a link can lead to any part, guns among them',
  'DELETE things/items/:id/links/:n': 'a link can lead to any part, guns among them',
  'GET things/packing': GUNS, 'POST things/packing/boxes': GUNS, 'PUT things/packing/boxes/:id': GUNS, 'DELETE things/packing/boxes/:id': GUNS,
  'POST things/packing/boxes/:id/unpack': GUNS,
  'POST things/upkeep/members': HOUSEHOLD, 'PUT things/upkeep/members/:id': HOUSEHOLD, 'DELETE things/upkeep/members/:id': HOUSEHOLD,
  'PUT things/upkeep/points': MONEY, 'GET things/upkeep/allowance': MONEY, 'POST things/upkeep/allowance/paid': MONEY, 'DELETE things/upkeep/allowance/paid/:id': MONEY,
  'POST projects/:id/costs': MONEY, 'PUT projects/costs/:id': MONEY, 'DELETE projects/costs/:id': MONEY, 'POST projects/costs/:id/pay': MONEY,
  'POST projects/costs/:id/unpay': MONEY, 'PUT projects/:id/goal': MONEY,
  'GET projects/:id/library': 'picks from the whole photo library', 'POST projects/:id/pictures/linked': 'picks from the whole photo library',
  'GET plans/:id/library': 'picks from the whole photo library', 'POST plans/:id/photos/linked': 'picks from the whole photo library',
  'GET garden/plants/:id/library': 'picks from the whole photo library', 'POST garden/plants/:id/photos/linked': 'picks from the whole photo library',
  'POST media/letterboxd/read': IMPORT, 'POST media/letterboxd': IMPORT, 'GET media/lists/:id/letterboxd': IMPORT,
  'POST media/list/read': IMPORT, 'POST media/list': IMPORT,
  'GET media/barcode': OUTSIDE,
  'GET plans/:id/cost': MONEY,
  'GET plans/holidays/given-to-me': 'gifts', 'GET plans/holidays/gathering/:id': 'a gathering lists gifts for others to see',
  'GET plans/holidays/cards': 'addresses for cards', 'GET plans/holidays/calendars': 'reaches calendars outside Life Is',
  'POST plans/holidays/from-event': PAGE, 'GET plans/holidays/from-date/:id': PAGE, 'POST plans/holidays/from-date/:id': PAGE, 'POST plans/holidays/from-plan': PAGE,
  'POST plans/holidays/years/:id/people': 'guests and who gives what', 'PUT plans/holidays/people/:id': 'guests and who gives what',
  'DELETE plans/holidays/people/:id': 'guests and who gives what',
  'POST plans/holidays/years/:id/spot-photos': PAGE,
  'GET plans/trips/shared': SHARING, 'GET plans/trips/outdoor/:id': 'weather, from another website', 'PUT plans/trips/plan-things/:id': GUNS,
  'POST plans/trips/years/:id/tackle-to-list': PAGE, 'POST plans/trips/years/:id/seasons': 'hunting seasons and tags', 'DELETE plans/trips/seasons/:id': 'hunting seasons and tags',
  'POST plans/trips/catches/:id/freezer': PAGE, 'POST plans/trips/harvest/:id/freezer': PAGE,
  'POST garden/frost/work-out': OUTSIDE,
  'GET routines/for-thing/:id': GUNS,
};

/** "METHOD path" for a route, in the shape OPEN and SHUT use. */
export const reachKey = (method: string, pattern: RegExp) => `${method} ${routeKey(pattern)}`;

/** True for an address a key may use (layer 1). */
export const keyMayUse = (method: string, pattern: RegExp, path: string) => Boolean(areaOf(path)) && OPEN.has(reachKey(method, pattern));

/** The thing an address is about, by its number: a thing itself, or one of its pieces, uses or papers. */
const THING_OF: [RegExp, string][] = [
  [/^\/api\/things\/items\/(\d{1,15})(\/|$)/, 'SELECT ? AS item'],
  [/^\/api\/things\/pieces\/(\d{1,15})(\/|$)/, 'SELECT item_id AS item FROM item_pieces WHERE id = ?'],
  [/^\/api\/things\/uses\/(\d{1,15})$/, 'SELECT item_id AS item FROM item_history WHERE id = ?'],
  [/^\/api\/things\/documents\/(\d{1,15})$/, 'SELECT item_id AS item FROM item_documents WHERE id = ?'],
];

/**
 * Layer 2: true when an address is about a gun or ammunition, or makes or changes a thing into one. Webhooks use it
 * too, so a gun is never announced. Asked before the change, so a deleted gun is still known.
 */
export async function aboutGuns(db: Db, method: string, path: string, query: URLSearchParams, body: Body): Promise<boolean> {
  if (query.get('guarded') === '1') return true;
  for (const [pattern, sql] of THING_OF) {
    const m = pattern.exec(path);
    if (!m) continue;
    const item = (await db.get<{ item: number | null }>(sql, [Number(m[1])]))?.item;
    if (item == null) break;
    if ((await db.get<{ guard: string | null }>('SELECT k.guard FROM items i LEFT JOIN kinds k ON k.id = i.kind_id WHERE i.id = ?', [item]))?.guard) return true;
  }
  if ((method === 'POST' && path === '/api/things/items') || (method === 'PUT' && /^\/api\/things\/items\/\d{1,15}$/.test(path))) {
    const kind = (body as Record<string, unknown>).kind_id;
    if (typeof kind === 'number' && (await db.get<{ guard: string | null }>('SELECT guard FROM kinds WHERE id = ?', [kind]))?.guard) return true;
  }
  return false;
}

/** Layer 3: what goes back, with every amount, every gift, and anything marked as a gun or ammunition taken out. */
export function scrubbed(value: unknown): unknown {
  if (Array.isArray(value)) return value.filter((v) => !(v && typeof v === 'object' && !Array.isArray(v) && (v as Record<string, unknown>).guard)).map(scrubbed);
  if (!value || typeof value !== 'object' || value instanceof Uint8Array || Buffer.isBuffer(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (/cents|price|gift|budget|serial/i.test(k)) continue;
    out[k] = scrubbed(v);
  }
  return out;
}
