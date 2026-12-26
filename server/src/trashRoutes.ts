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
  /** Rows the same delete also removes that this row hangs on, copied first so they come back first. */
  first?: (db: Db, id: number) => Promise<{ table: string; ids: number[] }[]>;
};
const ids = async (db: Db, sql: string, id: number) => (await db.all<{ id: number | null }>(sql, [id])).map((r) => r.id).filter((n): n is number => typeof n === 'number');

/** The address with :id where the number goes, without /api/: 'kitchen/recipes/:id'. */
export const routeKey = (pattern: RegExp) => pattern.source
  .replace(/^\^\\?\/api\\?\//, '').replace(/\$$/, '')
  .replaceAll('(\\d{1,15})', ':id').replaceAll('([0-9]{1,15})', ':id').replaceAll('[0-9]{1,15}', ':n').replaceAll('\\/', '/');

/** A label read with one query that gives back `l` for the row's id: for a row that has no name of its own. */
const named = (sql: string) => async (db: Db, id: number) => String((await db.get<{ l: string | null }>(sql, [id]))?.l ?? '');

/** Every DELETE address that removes something kept. */
export const TRASHED: Record<string, Trashed> = {
  'kitchen/recipes/:id': { area: 'Recipes', table: 'recipes', label: 'title' },
  'kitchen/pantry/:id': { area: 'Pantry', table: 'pantry', label: async (db, id) => (await db.get<{ name: string }>('SELECT i.name FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id WHERE p.id = ?', [id]))?.name ?? '' },
  'kitchen/pantry/preserving/:id': { area: 'Pantry', table: 'preserve_batches', label: 'what' },
  'kitchen/leftovers/:id': { area: 'Pantry', table: 'leftovers', label: 'label' },
  'things/places/:id': { area: 'Places', table: 'places', label: 'name' },
  'things/items/:id': { area: 'Things', table: 'items', label: 'name' },
  'house-wishlist/:id': { area: 'Things', table: 'house_wishes', label: 'label' },

  // Kitchen
  'kitchen/foods/names/:id': { area: 'Kitchen', table: 'ingredient_names', label: 'name' },
  'kitchen/foods/measures/:id': { area: 'Kitchen', table: 'ingredient_measures', label: named('SELECT i.name AS l FROM ingredient_measures m JOIN ingredients i ON i.id = m.ingredient_id WHERE m.id = ?') },
  'kitchen/cooked/:id': { area: 'Recipes', table: 'recipe_cooked', label: named("SELECT r.title || ' cooked ' || c.day AS l FROM recipe_cooked c JOIN recipes r ON r.id = c.recipe_id WHERE c.id = ?") },
  'kitchen/plan/:id': { area: 'Meal plan', table: 'meal_plan', label: named("SELECT COALESCE(m.title, r.title, 'A meal') || ' on ' || m.day AS l FROM meal_plan m LEFT JOIN recipes r ON r.id = m.recipe_id WHERE m.id = ?") },
  'kitchen/meal-names/:id': { area: 'Meal plan', table: 'meal_names', label: 'name' },
  'kitchen/grocery/:id': { area: 'Groceries', table: 'grocery', label: 'label' },

  // Things
  'things/kinds/:id': { area: 'Things', table: 'kinds', label: 'name' },
  'things/fields/:id': { area: 'Things', table: 'kind_fields', label: 'name' },
  'things/documents/:id': { area: 'Things', table: 'item_documents', label: 'name' },
  'things/pieces/:id': { area: 'Things', table: 'item_pieces', label: 'name' },
  'things/items/:id/links/:n': { area: 'Things', table: 'thing_links', id: 'last', label: named("SELECT a.name || ' and ' || b.name AS l FROM thing_links k JOIN items a ON a.id = k.from_thing_id JOIN items b ON b.id = k.to_thing_id WHERE k.id = ?") },
  'things/licenses/:id': { area: 'Licenses', table: 'licenses', label: 'name' },
  'things/renting/rooms/:id': { area: 'Renting', table: 'rental_rooms', label: 'name' },

  // Chores and household
  'things/upkeep/members/:id': { area: 'Chores', table: 'household_members', label: 'name' },
  'things/upkeep/:id': { area: 'Chores', table: 'upkeep_jobs', label: 'name' },
  'things/pets/:id': { area: 'Pets', table: 'pets', label: 'name' },
  'things/pets/weights/:id': { area: 'Pets', table: 'pet_weights', label: named("SELECT p.name || ' weight on ' || w.day AS l FROM pet_weights w JOIN pets p ON p.id = w.pet_id WHERE w.id = ?") },
  'home-services/:id': { area: 'Home', table: 'home_services', label: 'name' },
  'meters/:id': { area: 'Meters', table: 'meters', label: 'name' },
  'meters/readings/:id': { area: 'Meters', table: 'meter_readings', label: named("SELECT m.name || ' on ' || r.day AS l FROM meter_readings r JOIN meters m ON m.id = r.meter_id WHERE r.id = ?") },
  'manual/entries/:id': { area: 'Manual', table: 'manual_entries', label: 'title' },
  'routines/:id': { area: 'Routines', table: 'routines', label: 'name' },

  // Projects
  'projects/:id': { area: 'Projects', table: 'projects', label: 'name' },
  'projects/lines/:id': { area: 'Projects', table: 'project_items', label: 'label' },
  'projects/steps/:id': { area: 'Projects', table: 'project_steps', label: 'text' },
  'projects/templates/:id': { area: 'Projects', table: 'project_templates', label: 'name' },
  'projects/costs/:id': { area: 'Projects', table: 'project_costs', label: 'label' },
  'projects/sessions/:id': { area: 'Projects', table: 'project_sessions', label: named("SELECT p.name || ' on ' || s.day AS l FROM project_sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ?") },

  // Money
  'money/income/:id': { area: 'Money', table: 'money_income', label: 'name' },
  'money/goals/lines/:id': { area: 'Money', table: 'money_goal_lines', label: 'label' },
  'money/goals/saved/:id': { area: 'Money', table: 'money_goal_saved', label: named("SELECT g.name || ' saved on ' || s.day AS l FROM money_goal_saved s JOIN money_goals g ON g.id = s.goal_id WHERE s.id = ?") },
  'money/goals/:id': { area: 'Money', table: 'money_goals', label: 'name' },
  'money/categories/:id': { area: 'Money', table: 'money_categories', label: 'name' },
  'money/entries/:id': { area: 'Money', table: 'money_entries', label: 'label' },
  'splits/:id': { area: 'Money', table: 'splits', label: 'what' },
  'pots/lines/:id': { area: 'Money', table: 'money_pot_lines', label: named("SELECT p.name || ' on ' || l.day AS l FROM money_pot_lines l JOIN money_pots p ON p.id = l.pot_id WHERE l.id = ?") },
  'pots/:id': { area: 'Money', table: 'money_pots', label: 'name' },
  'shopping/stores/:id': { area: 'Shopping', table: 'stores', label: 'name' },
  'shopping/coupons/:id': { area: 'Shopping', table: 'coupons', label: 'label' },

  // Calendar and media
  'calendar/events/:id': { area: 'Calendar', table: 'events', label: 'title' },
  'media/lists/:id': { area: 'Media', table: 'media_lists', label: 'name' },
  'media/:id': { area: 'Media', table: 'media', label: 'title' },
  'media/copies/:id': { area: 'Media', table: 'media_copies', label: named("SELECT m.title || ' (' || c.format || ')' AS l FROM media_copies c JOIN media m ON m.id = c.media_id WHERE c.id = ?") },
  'media/log/:id': { area: 'Media', table: 'media_log', label: named("SELECT m.title || ' on ' || g.day AS l FROM media_log g JOIN media m ON m.id = g.media_id WHERE g.id = ?") },

  // Plans
  'plans/holidays/:id': { area: 'Holidays', table: 'holidays', label: 'name' },
  'plans/holidays/steps/:id': { area: 'Holidays', table: 'holiday_steps', label: 'words' },
  'plans/holidays/people/:id': { area: 'Holidays', table: 'holiday_people', label: 'name' },
  'plans/holidays/gifts/:id': { area: 'Holidays', table: 'holiday_gifts', label: 'idea' },
  'plans/holidays/decor/:id': { area: 'Holidays', table: 'holiday_decor', label: 'label' },
  'plans/trips/:id': { area: 'Trips', table: 'outdoor_trips', label: 'name' },
  'plans/trips/gear/:id': { area: 'Trips', table: 'outdoor_gear', label: 'label' },
  'plans/trips/seasons/:id': { area: 'Trips', table: 'outdoor_seasons', label: 'label' },
  'plans/trips/catches/:id': { area: 'Trips', table: 'outdoor_catch', label: 'fish' },
  'plans/trips/harvest/:id': { area: 'Trips', table: 'outdoor_harvest', label: 'animal' },
  // A plan takes its meals still to be cooked off the week: they come back with it.
  'plans/:id': { area: 'Plans', table: 'plans', label: 'name', first: async (db, id) => [{ table: 'meal_plan', ids: await ids(db, 'SELECT meal_plan_id AS id FROM plan_items WHERE plan_id = ?', id) }] },
  'plans/food-lines/:id': { area: 'Plans', table: 'plan_food', label: 'label' },
  'plans/traditions/:id': { area: 'Plans', table: 'plan_traditions', label: 'words' },
  'plans/items/:id': { area: 'Plans', table: 'plan_items', label: 'label', first: async (db, id) => [{ table: 'meal_plan', ids: await ids(db, 'SELECT meal_plan_id AS id FROM plan_items WHERE id = ?', id) }] },
  'plans/trips/meals/:id': { area: 'Trips', table: 'plan_items', label: 'label', first: async (db, id) => [{ table: 'meal_plan', ids: await ids(db, 'SELECT meal_plan_id AS id FROM plan_items WHERE id = ?', id) }] },
  // A care record takes the household member it is for (and their medicines) with it: they come back with it.
  'care/:id': { area: 'Care', table: 'care_people', label: named('SELECT hm.name AS l FROM care_people c JOIN household_members hm ON hm.id = c.member_id WHERE c.id = ?'),
    first: async (db, id) => [{ table: 'household_members', ids: await ids(db, 'SELECT member_id AS id FROM care_people WHERE id = ?', id) }] },
  // A plant is a thing with a watering chore: both come back with it.
  'garden/plants/:id': { area: 'Garden', table: 'plants', label: named('SELECT i.name AS l FROM plants p JOIN items i ON i.id = p.item_id WHERE p.id = ?'),
    first: async (db, id) => [
      { table: 'upkeep_jobs', ids: await ids(db, 'SELECT water_job_id AS id FROM plants WHERE id = ?', id) },
      { table: 'items', ids: await ids(db, 'SELECT item_id AS id FROM plants WHERE id = ?', id) },
    ] },

  // Garden
  'garden/harvests/:id': { area: 'Garden', table: 'plant_harvests', label: named("SELECT i.name || ' harvest on ' || h.day AS l FROM plant_harvests h JOIN plants p ON p.id = h.plant_id JOIN items i ON i.id = p.item_id WHERE h.id = ?") },

  // Health and records
  'tags/:id': { area: 'Tags', table: 'tags', label: 'name' },
  'medicines/:id': { area: 'Medicines', table: 'medicines', label: 'name' },
  'care/:id/visits/:n': { area: 'Caring for', table: 'care_visits', id: 'last', label: 'title' },
  'care/:id/contacts/:n': { area: 'Caring for', table: 'care_contacts', id: 'last', label: 'name' },
  'care/:id/papers/:n': { area: 'Caring for', table: 'care_papers', id: 'last', label: 'name' },
  'care/:id/notes/:n': { area: 'Caring for', table: 'care_log', id: 'last', label: 'words' },
  'measures/:id': { area: 'Measures', table: 'measures', label: 'name' },
  'measures/entries/:id': { area: 'Measures', table: 'measure_entries', label: named("SELECT m.name || ' on ' || e.day AS l FROM measure_entries e JOIN measures m ON m.id = e.measure_id WHERE e.id = ?") },
  'day-counters/:id': { area: 'Day counts', table: 'day_counters', label: 'name' },
  'jottings/:id': { area: 'Jottings', table: 'jottings', label: 'text' },
  'checkups/:id': { area: 'Checkups', table: 'checkups', label: 'name' },
  'incidents/:id': { area: 'Incidents', table: 'incidents', label: 'what' },
};

/** DELETE addresses that remove nothing kept, and why. */
export const NOT_TRASHED: Record<string, string> = {
  'trash/:id': 'deleting from the trash is for good, on purpose',
  'kitchen/pantry/preserving/supplies/:id': 'a jar size set up for canning; its jars, lids and rings stay in Things, and the size can be set up again',
  'kitchen/allergies/words/:id': 'a word added to an allergen; taking it off keeps nothing, and it can be typed again',
  'webhooks/:id': 'a connection turned off for good, like a key',
  'wishlist/:id': 'a gift wish; taking it off keeps nothing, so a hidden gift is never in a trash a person can see',
  'kitchen/next-trip/:id': 'a note to buy something next trip; taking it off keeps nothing, and it can be typed again',
  'kitchen/nutrition/matches/:id': 'unmatches a food from its nutrition numbers; the food stays, and it can be matched again',

  // Settings and connections turned off
  'weather': 'turns the weather off; nothing kept',
  'assistant': 'turns the assistant off and forgets its setting',
  'calendar/link': 'turns the calendar link off',
  'busy/link': 'stops sharing busy times',
  'home-services/:id/pin': 'unpins a link from your Home page; the link stays',
  'manual/share':'stops sharing the manual',
  'reminders/browsers': 'turns reminders off on a browser',
  'photos': 'disconnects the photo library',
  'shopping/scan': 'forgets a barcode the app learned, not something you wrote',
  'money/simplefin': 'disconnects the bank connection, which holds a secret key',
  'mail/accounts/:id': 'holds a mail password, so it is never kept',
  'calendar/others/:id': 'holds the private link of a calendar you follow, so it is not kept; add it again to follow it',

  // Undos and take-backs
  'things/items/:id/gone': 'undo: puts a thing back as still here',
  'things/items/:id/donate': 'takes the donate mark off a thing, which stays; mark it again to undo',
  'things/items/:id/dropped-off': 'undo: puts a dropped-off thing back in Things',
  'things/donate/places/:id': 'a place you typed, with nothing marked or dropped there; type it again',
  'things/uses/:id': 'undo: takes back a recorded use',
  'things/upkeep/done/:id': 'undo: takes back a chore marked done',
  'day-counters/:id/again': 'undo: puts back the day it had before "Again today"',
  'things/upkeep/allowance/paid/:id': 'undo: takes back a payment mark, a setting not a row',
  'things/packing/boxes/:id': 'only stops a place being a box; the place stays',

  // A photo taken off something that stays
  'kitchen/recipes/:id/photo': 'a photo taken off a recipe that stays',
  'things/items/:id/manual': 'a link to a manual taken off a thing that stays; it can be found and picked again',
  'things/items/:id/photo': 'a photo taken off a thing that stays',
  'things/pets/:id/photo': 'a photo taken off a pet that stays',
  'medicines/:id/photo': 'a photo taken off a medicine that stays',
  'projects/pictures/:id': 'a photo taken off a project that stays',
  'plans/photos/:id': 'a photo taken off a plan that stays',
  'garden/photos/:id': 'a photo taken off a plant that stays',
  'things/renting/photos/:id': 'a photo taken off a rental that stays',

  // Cannot be copied this way
  'kitchen/plan/templates/:id': 'a saved week is kept in your settings, not in a row of its own',
  'cooking/recipes/:id/steps/:id/fix': 'clears a note on a step, found by recipe and step, not by one row',
  'cooking/places/:id': 'forgets where you were in a recipe, found by recipe, not by one row',
  'things/renting/lease': 'clears the lease, found by owner, not by one row',
  'check-ins/([0-9]{4}-[0-9]{2}-[0-9]{2})': 'found by its day, not by an id',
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
      const first = how.first ? await how.first(db, id) : undefined;
      return deleting(db, { person: c.user.id, area: how.area, table: how.table, ids: [id], label, now: c.clock(), first }, () => handler(c));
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
