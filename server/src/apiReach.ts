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
const PHOTO = 'a shelf photo, read on its page with a look before anything is saved';
const PAGE = 'a step of a page (a camera scan or a cooking screen), not a record';
const TURNS = 'who had what over time is read only on its page';

/** Each address a key may use, as "METHOD path" (routeKey's shape: :id for a number). */
export const OPEN = new Set<string>([
  // recipes
  'GET kitchen/ingredients', 'PUT kitchen/ingredients/:id',
  'GET kitchen/foods', 'GET kitchen/foods/look-alikes', 'GET kitchen/foods/:id', 'POST kitchen/foods/same', 'POST kitchen/foods/apart',
  'POST kitchen/foods/:id/names', 'DELETE kitchen/foods/names/:id', 'PUT kitchen/foods/:id/buying', 'POST kitchen/foods/:id/measures', 'DELETE kitchen/foods/measures/:id',
  'GET kitchen/recipes', 'POST kitchen/recipes', 'GET kitchen/recipes/:id', 'PUT kitchen/recipes/:id', 'DELETE kitchen/recipes/:id',
  'GET kitchen/recipes/:id/can-make', 'PUT kitchen/recipes/:id/star', 'POST kitchen/recipes/:id/cooked', 'DELETE kitchen/cooked/:id',
  'GET kitchen/recipes/:id/photo', 'PUT kitchen/recipes/:id/photo', 'DELETE kitchen/recipes/:id/photo',
  'GET cooking/recipes/:id/steps', 'POST cooking/recipes/:id/note',
  'GET kitchen/nutrition/recipes/:id', 'GET kitchen/nutrition/recipes', 'GET kitchen/nutrition/search', 'GET kitchen/nutrition/foods/:id', 'GET kitchen/nutrition/ingredients/:id',
  'GET kitchen/nutrition/matches/:id', 'PUT kitchen/nutrition/matches/:id', 'DELETE kitchen/nutrition/matches/:id', 'PUT kitchen/nutrition/recipes/:id/leave-out', 'POST kitchen/nutrition/read-label',
  // meals
  'GET prep/recipes/:id', 'PUT prep/recipes/:id', 'GET prep/meals/:id', 'PUT prep/meals/:id', 'GET prep/coming',
  'GET kitchen/plan', 'POST kitchen/plan', 'PUT kitchen/plan/:id', 'DELETE kitchen/plan/:id', 'POST kitchen/plan/:id/cooked', 'GET kitchen/plan/needs',
  'POST kitchen/plan/copy', 'GET kitchen/plan/templates', 'POST kitchen/plan/templates', 'PUT kitchen/plan/templates/:id', 'DELETE kitchen/plan/templates/:id', 'POST kitchen/plan/templates/:id/use',
  'GET kitchen/meal-names', 'POST kitchen/meal-names', 'PUT kitchen/meal-names/:id', 'DELETE kitchen/meal-names/:id',
  // pantry
  'GET kitchen/pantry', 'PUT kitchen/pantry', 'POST kitchen/pantry/:id/split', 'POST kitchen/pantry/:id/move', 'POST kitchen/pantry/:id/opened',
  'POST kitchen/pantry/:id/batch', 'DELETE kitchen/pantry/:id',
  'GET kitchen/pantry/preserving', 'POST kitchen/pantry/preserving', 'POST kitchen/pantry/preserving/:id/seal', 'POST kitchen/pantry/preserving/:id/next-year',
  'GET kitchen/pantry/preserving/:id', 'PUT kitchen/pantry/preserving/:id', 'DELETE kitchen/pantry/preserving/:id', 'POST kitchen/pantry/preserving/:id/open-one', 'POST kitchen/pantry/preserving/supplies', 'DELETE kitchen/pantry/preserving/supplies/:id',
  // leftovers
  'GET kitchen/leftovers', 'POST kitchen/leftovers', 'PUT kitchen/leftovers/:id', 'POST kitchen/leftovers/:id/close', 'DELETE kitchen/leftovers/:id',
  // groceries
  'GET kitchen/grocery', 'GET kitchen/grocery/at-home', 'GET kitchen/grocery/have', 'POST kitchen/grocery/:id/have-ok', 'GET kitchen/grocery/needs', 'POST kitchen/grocery/:id/keep', 'POST kitchen/grocery', 'POST kitchen/grocery/from-plan', 'POST kitchen/grocery/:id/check-off', 'POST kitchen/grocery/clear-done',
  'POST kitchen/grocery/from-pantry-low', 'POST kitchen/grocery/:id/tick', 'DELETE kitchen/grocery/:id', 'POST kitchen/grocery/paste',
  'GET kitchen/next-trip', 'POST kitchen/next-trip', 'PUT kitchen/next-trip/:id', 'POST kitchen/next-trip/:id/now', 'DELETE kitchen/next-trip/:id',
  'GET shopping/stores', 'POST shopping/stores', 'PUT shopping/stores/:id', 'DELETE shopping/stores/:id', 'GET shopping/stores/:id/aisles', 'PUT shopping/stores/:id/aisles',
  'PUT shopping/move/:id',
  // things (guns and ammunition kept out by guardedThing and by what goes back)
  'GET things/kinds',
  'GET things/places', 'POST things/places', 'PUT things/places/:id', 'DELETE things/places/:id',
  'GET things/places/:id/map', 'PUT things/places/:id/map', 'PUT things/places/:id/map/spot', 'GET things/places/:id/map/find',
  'GET things/items', 'POST things/items', 'GET things/items/:id', 'PUT things/items/:id', 'DELETE things/items/:id',
  'POST things/items/:id/move', 'POST things/items/:id/gone', 'DELETE things/items/:id/gone', 'GET things/items/:id/history', 'GET things/items/:id/projects',
  'GET things/donate', 'GET things/donated', 'GET things/donate/places', 'PUT things/donate/places/:id', 'DELETE things/donate/places/:id',
  'PUT things/items/:id/donate', 'DELETE things/items/:id/donate', 'POST things/items/:id/dropped-off', 'DELETE things/items/:id/dropped-off',
  'POST things/items/:id/uses', 'DELETE things/uses/:id',
  'GET things/items/:id/documents', 'POST things/items/:id/documents', 'GET things/documents/:id', 'DELETE things/documents/:id',
  'GET things/items/:id/photo', 'PUT things/items/:id/photo', 'DELETE things/items/:id/photo',
  'GET things/items/:id/pieces', 'POST things/items/:id/pieces', 'POST things/items/:id/pieces/check', 'PUT things/pieces/:id', 'DELETE things/pieces/:id', 'POST things/pieces/:id/shop',
  // chores
  'GET things/upkeep', 'GET things/upkeep/people', 'GET things/upkeep/members', 'GET things/upkeep/scores', 'GET things/upkeep/chart',
  'GET things/upkeep/starters', 'GET things/upkeep/sets', 'POST things/upkeep/sets',
  'POST things/upkeep', 'GET things/upkeep/:id', 'PUT things/upkeep/:id', 'DELETE things/upkeep/:id', 'POST things/upkeep/:id/done',
  'PUT things/upkeep/:id/turn', 'POST things/upkeep/:id/reading', 'DELETE things/upkeep/done/:id',
  // pets
  'GET things/pets', 'POST things/pets', 'GET things/pets/:id', 'PUT things/pets/:id', 'DELETE things/pets/:id',
  'GET things/pets/:id/care', 'POST things/pets/:id/care', 'POST things/pets/:id/weights', 'DELETE things/pets/weights/:id',
  'GET things/pets/:id/photo', 'PUT things/pets/:id/photo', 'DELETE things/pets/:id/photo',
  // projects
  'GET projects', 'POST projects', 'GET projects/activities', 'GET projects/sessions', 'GET projects/:id', 'PUT projects/:id', 'DELETE projects/:id',
  'POST projects/:id/pictures', 'GET projects/pictures/:id', 'PUT projects/pictures/:id', 'DELETE projects/pictures/:id',
  'POST projects/:id/lines', 'PUT projects/lines/:id', 'DELETE projects/lines/:id', 'POST projects/lines/:id/use',
  'POST projects/:id/sessions', 'DELETE projects/sessions/:id',
  'POST projects/:id/steps', 'PUT projects/steps/:id', 'POST projects/steps/:id/move', 'DELETE projects/steps/:id',
  'PUT projects/:id/job', 'POST projects/:id/finish-job', 'POST projects/:id/template', 'GET projects/templates', 'POST projects/templates/:id/use', 'DELETE projects/templates/:id',
  // calendar
  'GET calendar/events', 'POST calendar/events', 'GET calendar/events/:id', 'PUT calendar/events/:id', 'POST calendar/events/:id/move', 'DELETE calendar/events/:id',
  // media
  'GET media', 'GET media/lists', 'POST media/lists', 'POST media/wanted', 'GET media/lists/:id', 'PUT media/lists/:id', 'DELETE media/lists/:id',
  'POST media/lists/:id/titles', 'POST media/lists/:id/take', 'POST media/lists/:id/watched', 'POST media/lists/:id/move',
  'POST media', 'GET media/formats', 'GET media/:id', 'PUT media/:id', 'DELETE media/:id',
  'GET media/out', 'GET media/borrowers', 'POST media/copies/:id/check-out', 'POST media/copies/:id/check-in',
  'PUT media/copies/:id/due', 'GET media/loan-days',
  'POST media/:id/copies', 'PUT media/copies/:id', 'POST media/copies/:id/move', 'GET media/copies/:id/history', 'DELETE media/copies/:id',
  'GET media/shelves', 'POST media/shelves/:id/add', 'POST media/copies/:id/shelf-move',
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
  'GET jottings', 'POST jottings', 'PUT jottings/:id', 'PUT jottings/:id/ties', 'DELETE jottings/:id',
]);

/** Each address in a part that a key may not use, and why. */
export const SHUT: Record<string, string> = {
  'POST media/scan': PAGE, 'POST media/turns/:id/undo': PAGE,
  'GET media/history': TURNS, 'GET media/:id/history': TURNS,
  'PUT media/loan-days': 'a setting, changed only on the Checked out page',
  // The allergy watch (/api/kitchen/allergies...) is in no part a key can be given, so no key ever reaches it; it is not listed here.
  'GET cooking/timers': PAGE, 'POST cooking/timers': PAGE, 'POST cooking/timers/:id/more': PAGE, 'DELETE cooking/timers/:id': PAGE,
  'PUT cooking/recipes/:id/steps/:id/fix': PAGE, 'DELETE cooking/recipes/:id/steps/:id/fix': PAGE,
  'GET cooking/places': PAGE, 'GET cooking/places/:id': PAGE, 'PUT cooking/places/:id': PAGE, 'DELETE cooking/places/:id': PAGE, 'POST cooking/places/:id/done': PAGE,
  'POST kitchen/recipes/read': IMPORT, 'POST kitchen/recipes/file/read': IMPORT, 'POST kitchen/recipes/file': IMPORT, 'POST kitchen/recipes/import': IMPORT,
  'POST kitchen/recipes/from-web': OUTSIDE, 'GET kitchen/recipes/from-web': OUTSIDE,
  'POST kitchen/cook/look': PAGE, 'POST kitchen/cook': PAGE, 'POST kitchen/cook/undo': PAGE,
  'POST kitchen/mealboard/read': IMPORT, 'POST kitchen/mealboard': IMPORT, 'POST kitchen/mealboard/paste/read': IMPORT, 'POST kitchen/mealboard/paste': IMPORT,
  'GET kitchen/pantry/scan': PAGE, 'POST kitchen/pantry/scan': PAGE, 'POST kitchen/pantry/scan/undo': PAGE, 'POST kitchen/pantry/put-in': PAGE, 'POST kitchen/pantry/receipt-look': PAGE,
  'POST kitchen/grocery/paste/read': PAGE, 'POST kitchen/grocery/once': PAGE, 'POST kitchen/grocery/note/read': PAGE,
  'GET shopping': 'the shopping page, with prices and savings',
  'PUT shopping/settings': 'a setting, changed only in Settings',
  'PUT shopping/budget': MONEY, 'PUT shopping/period': MONEY, 'PUT shopping/marks/:id': MONEY,
  'PUT shopping/prices/:id': MONEY, 'POST shopping/receipt': MONEY, 'GET shopping/trips/:id/receipt': MONEY, 'GET shopping/savings': MONEY,
  'GET shopping/trends': MONEY, 'GET shopping/prices/:id/history': MONEY, 'GET shopping/drops': MONEY, 'POST shopping/drops/:id/claim': MONEY,
  'POST shopping/coupons': MONEY, 'PUT shopping/coupons/:id': MONEY, 'DELETE shopping/coupons/:id': MONEY, 'POST shopping/coupons/:id/use': MONEY,
  'POST shopping/book': MONEY, 'PUT shopping/usual/:id': MONEY,
  'GET shopping/trips/card': MONEY, 'GET shopping/trips/:id/card': MONEY, 'POST shopping/trips/:id/dismiss': MONEY, 'POST shopping/trips/:id/keep': MONEY, 'PUT shopping/trips/:id/use-by': MONEY, 'POST shopping/trips/:id/photo': MONEY,
  'GET shopping/trip': 'a trip in the store, with its total', 'POST shopping/trip': 'a trip in the store, with its total',
  'GET shopping/snap': 'a setting, changed only in Settings', 'PUT shopping/snap': 'a setting, changed only in Settings',
  'PUT shopping/snap-fix/:id': MONEY, 'PUT shopping/snap-food/:id': MONEY,
  'GET shopping/scan': PAGE, 'PUT shopping/scan': PAGE, 'DELETE shopping/scan': PAGE,
  'POST things/kinds': 'a kind named for guns becomes a gun kind', 'PUT things/kinds/:id': GUNS, 'DELETE things/kinds/:id': GUNS,
  'POST things/kinds/:id/activity': GUNS, 'POST things/kinds/:id/fields': GUNS, 'PUT things/fields/:id': GUNS, 'DELETE things/fields/:id': GUNS,
  'GET things/catalog': GUNS, 'POST things/catalog/make': GUNS,
  'POST things/homebox/read': IMPORT, 'POST things/homebox': IMPORT,
  'POST things/items/stock': PAGE, 'POST things/items/:id/amount': PAGE,
  'GET things/places/stickers': PAGE, 'GET things/places/sticker': PAGE,
  'GET things/places/:id/map/spot': 'a spot on the map shows House Manual notes, which a key never reaches',
  'GET things/items/:id/sharing': SHARING, 'PUT things/items/:id/sharing': SHARING,
  'GET things/items/:id/links': 'a link can lead to any part, guns among them', 'POST things/items/:id/links': 'a link can lead to any part, guns among them',
  'DELETE things/items/:id/links/:n': 'a link can lead to any part, guns among them',
  'GET things/items/:id/manual': OUTSIDE, 'GET things/items/:id/manual/find': OUTSIDE, 'PUT things/items/:id/manual': OUTSIDE, 'DELETE things/items/:id/manual': OUTSIDE,
  'GET things/packing': GUNS, 'POST things/packing/boxes': GUNS, 'PUT things/packing/boxes/:id': GUNS, 'DELETE things/packing/boxes/:id': GUNS,
  'POST things/packing/boxes/:id/unpack': GUNS,
  'GET things/upkeep/turns': "a list of other people's chores, for the Upkeep page",
  'POST things/upkeep/members': HOUSEHOLD, 'PUT things/upkeep/members/:id': HOUSEHOLD, 'DELETE things/upkeep/members/:id': HOUSEHOLD,
  'PUT things/upkeep/points': MONEY, 'GET things/upkeep/allowance': MONEY, 'POST things/upkeep/allowance/paid': MONEY, 'DELETE things/upkeep/allowance/paid/:id': MONEY,
  'POST projects/:id/costs': MONEY, 'PUT projects/costs/:id': MONEY, 'DELETE projects/costs/:id': MONEY, 'POST projects/costs/:id/pay': MONEY,
  'POST projects/costs/:id/unpay': MONEY, 'PUT projects/:id/goal': MONEY,
  'GET projects/:id/library': 'picks from the whole photo library', 'POST projects/:id/pictures/linked': 'picks from the whole photo library',
  'GET plans/:id/library': 'picks from the whole photo library', 'POST plans/:id/photos/linked': 'picks from the whole photo library',
  'GET garden/plants/:id/library': 'picks from the whole photo library', 'POST garden/plants/:id/photos/linked': 'picks from the whole photo library',
  'POST media/letterboxd/read': IMPORT, 'POST media/letterboxd': IMPORT, 'GET media/lists/:id/letterboxd': IMPORT,
  'POST media/list/read': IMPORT, 'POST media/list': IMPORT,
  'POST media/shelves/:id/spines/match': PHOTO, 'POST media/shelves/:id/spines': PHOTO,
  'GET media/barcode': OUTSIDE,
  'POST media/grown-ups': SHARING,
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

/**
 * The things an address is about, by its number: a thing itself; a piece, use or paper of one; a chore (its thing,
 * tools and supplies) or a time it was done; a project line; a routine, a time of one, or a step.
 */
const THINGS_OF: [RegExp, string][] = [
  [/^\/api\/things\/items\/(\d{1,15})(\/|$)/, 'SELECT ? AS item'],
  [/^\/api\/things\/pieces\/(\d{1,15})(\/|$)/, 'SELECT item_id AS item FROM item_pieces WHERE id = ?'],
  [/^\/api\/things\/uses\/(\d{1,15})$/, 'SELECT item_id AS item FROM item_history WHERE id = ?'],
  [/^\/api\/things\/documents\/(\d{1,15})$/, 'SELECT item_id AS item FROM item_documents WHERE id = ?'],
  [/^\/api\/things\/upkeep\/(\d{1,15})(\/|$)/, `SELECT item_id AS item FROM upkeep_jobs WHERE id = ?
     UNION ALL SELECT item_id FROM upkeep_tools WHERE job_id = ? UNION ALL SELECT item_id FROM upkeep_supplies WHERE job_id = ?`],
  [/^\/api\/things\/upkeep\/done\/(\d{1,15})$/, `SELECT j.item_id AS item FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id WHERE d.id = ?
     UNION ALL SELECT t.item_id FROM upkeep_done d JOIN upkeep_tools t ON t.job_id = d.job_id WHERE d.id = ?
     UNION ALL SELECT s.item_id FROM upkeep_done d JOIN upkeep_supplies s ON s.job_id = d.job_id WHERE d.id = ?`],
  [/^\/api\/projects\/lines\/(\d{1,15})(\/|$)/, 'SELECT item_id AS item FROM project_items WHERE id = ?'],
  // A thing on a plan's bring list points at its thing by ref_id.
  [/^\/api\/plans\/items\/(\d{1,15})(\/|$)/, "SELECT ref_id AS item FROM plan_items WHERE id = ? AND kind = 'thing'"],
  [/^\/api\/plans\/trips\/gear\/(\d{1,15})(\/|$)/, "SELECT ref_id AS item FROM plan_items WHERE id = ? AND kind = 'thing'"],
  [/^\/api\/routines\/(\d{1,15})(\/|$)/, 'SELECT s.item_id AS item FROM routine_steps s JOIN routine_times t ON t.id = s.time_id WHERE t.routine_id = ?'],
  [/^\/api\/routine-day\/times\/(\d{1,15})(\/|$)/, 'SELECT item_id AS item FROM routine_steps WHERE time_id = ?'],
  [/^\/api\/routine-day\/steps\/(\d{1,15})(\/|$)/, 'SELECT item_id AS item FROM routine_steps WHERE id = ?'],
];

/** The numbers of every gun and every box of ammunition. */
export async function gunNumbers(db: Db): Promise<Set<number>> {
  return new Set((await db.all<{ id: number }>('SELECT i.id FROM items i JOIN kinds k ON k.id = i.kind_id WHERE k.guard IS NOT NULL')).map((r) => r.id));
}

/** Every thing named in what was sent: any item_id, at any depth, and the numbers in a tools list. */
function namedIn(body: unknown, into: number[] = [], key = ''): number[] {
  if (Array.isArray(body)) for (const v of body) { if (key === 'tools' && typeof v === 'number') into.push(v); else namedIn(v, into); }
  else if (body && typeof body === 'object') {
    // A plan line of kind "thing" names its thing as ref_id (for a recipe, film or project the same word means something else).
    const line = body as Record<string, unknown>;
    if (line.kind === 'thing' && typeof line.ref_id === 'number') into.push(line.ref_id);
    for (const [k, v] of Object.entries(body)) { if (k === 'item_id' && typeof v === 'number') into.push(v); else namedIn(v, into, k); }
  }
  return into;
}

/**
 * Layer 2: true when an address is about a gun or ammunition (or a chore, project line or routine linked to one), or
 * names one in what it sends, or makes or changes a thing into one. Webhooks use it too, so none of it is announced.
 * Asked before the change, so a deleted gun is still known.
 */
export async function aboutGuns(db: Db, method: string, path: string, query: URLSearchParams, body: Body): Promise<boolean> {
  if (query.get('guarded') === '1') return true;
  if ((method === 'POST' && path === '/api/things/items') || (method === 'PUT' && /^\/api\/things\/items\/\d{1,15}$/.test(path))) {
    const kind = (body as Record<string, unknown>).kind_id;
    if (typeof kind === 'number' && (await db.get<{ guard: string | null }>('SELECT guard FROM kinds WHERE id = ?', [kind]))?.guard) return true;
  }
  const guns = await gunNumbers(db);
  if (guns.size === 0) return false;
  for (const [pattern, sql] of THINGS_OF) {
    const m = pattern.exec(path);
    if (!m) continue;
    const items = await db.all<{ item: number | null }>(sql, Array(sql.split('?').length - 1).fill(Number(m[1])));
    if (items.some((r) => r.item !== null && guns.has(r.item))) return true;
  }
  if (namedIn(body).some((id) => guns.has(id))) return true;
  return false;
}

/** A routine step that is a medicine: health, which no key reaches. */
export async function aboutMedicine(db: Db, path: string): Promise<boolean> {
  const m = /^\/api\/routine-day\/steps\/(\d{1,15})(\/|$)/.exec(path);
  return Boolean(m && (await db.get<{ medicine_id: number | null }>('SELECT medicine_id FROM routine_steps WHERE id = ?', [Number(m[1])]))?.medicine_id);
}

/** Money, gifts and serial numbers, by the name they go back under. Money is kept in cents, so "cents" catches every amount. */
const PRIVATE_KEY = /cents|price|gift|budget|serial|cost|spent|saved|worth|paid|balance/i;

/** Anything about a gun or ammunition (or linked to one through its thing, tools or supplies), or a medicine. */
function linked(v: unknown, guns: Set<number>): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  if (o.guard || (o.medicine_id !== undefined && o.medicine_id !== null)) return true;
  if (typeof o.item_id === 'number' && guns.has(o.item_id)) return true;
  // A thing on a plan points at its thing by ref_id.
  if (o.kind === 'thing' && typeof o.ref_id === 'number' && guns.has(o.ref_id)) return true;
  // A chore names its thing as item: { id, name }. Read wider than needed, this only ever hides more.
  if (o.item && typeof o.item === 'object' && guns.has((o.item as { id: number }).id)) return true;
  if (Array.isArray(o.tools) && o.tools.some((t) => (typeof t === 'number' && guns.has(t)) || (t && typeof t === 'object' && guns.has((t as { id: number }).id)))) return true;
  if (Array.isArray(o.supplies) && o.supplies.some((s) => linked(s, guns))) return true;
  return false;
}

/** Layer 3: true when the whole answer is about a gun, ammunition or a medicine; it then goes back as "Not found". */
export const linkedAnswer = (value: unknown, guns: Set<number>) => linked(value, guns);

/** Layer 3: what goes back, with every amount, every gift, and anything about a gun, ammunition or a medicine taken out. */
export function scrubbed(value: unknown, guns: Set<number> = new Set()): unknown {
  if (Array.isArray(value)) return value.filter((v) => !linked(v, guns)).map((v) => scrubbed(v, guns));
  if (!value || typeof value !== 'object' || value instanceof Uint8Array || Buffer.isBuffer(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (PRIVATE_KEY.test(k) || linked(v, guns)) continue;
    out[k] = scrubbed(v, guns);
  }
  return out;
}
