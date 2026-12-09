/**
 * Cold and frozen food last. On the grocery list, fridge foods go at the end of the trip and freezer foods go very last,
 * so they stay cold on the way home. Everything else keeps the store's own aisle order (shopping.ts), and so does the cold
 * food within its own group. The person can turn it off; it is on until they do.
 *
 * A food is known to be cold from where the pantry keeps it: a place whose path says freezer or fridge (thaw.ts), or, for
 * food kept the older way, its location. A food the pantry does not know is told from its aisle's name (Frozen, Dairy,
 * Meat, Seafood, Deli). A food the pantry keeps somewhere that is not cold (a shelf, a cabinet) is not cold, whatever
 * the aisle says.
 */
import { within } from './household.ts';
import { placePaths } from './inventory.ts';
import type { Queries } from './db.ts';
import { isFreezerPath, isFridgePath } from './thaw.ts';

export type Cold = 'fridge' | 'freezer';

/** The person's choice, kept in their settings. Only "0" (off) is ever kept; no value means on. */
export const COLD_LAST = 'cold_last';

/** The words an aisle is called when it is cold, from the aisle names the list already uses. */
const FROZEN_AISLE = /frozen|freezer|ice cream/i;
const FRIDGE_AISLE = /dairy|egg|milk|cheese|yogurt|yoghurt|butter|meat|poultry|seafood|fish|deli|butcher|refrigerat|chilled|cold/i;

/** What an aisle's name says about being cold, or null when it says nothing. */
export function coldOfAisle(aisle: string | null | undefined): Cold | null {
  if (!aisle) return null;
  if (FROZEN_AISLE.test(aisle)) return 'freezer';
  return FRIDGE_AISLE.test(aisle) ? 'fridge' : null;
}

/**
 * Which of these foods are kept cold, by what the pantry says. A food in the map with null is kept somewhere that is not
 * cold; a food not in the map is not in the pantry (or has no place), so the aisle decides.
 */
export async function coldFoods(q: Queries, reach: number[], ingredientIds: number[]): Promise<Map<number, Cold | null>> {
  const out = new Map<number, Cold | null>();
  if (ingredientIds.length === 0) return out;
  const rows = await q.all<{ ingredient_id: number; place_id: number | null; location: string | null }>(
    `SELECT ingredient_id, place_id, location FROM pantry WHERE ${within('owner_id', reach)} AND ingredient_id IN (${ingredientIds.map(() => '?').join(',')}) ORDER BY id`, ingredientIds);
  const paths = rows.some((r) => r.place_id !== null)
    ? placePaths(await q.all(`SELECT id, parent_id, name, note FROM places WHERE ${within('owner_id', reach)}`))
    : new Map<number, string>();
  for (const row of rows) {
    const path = row.place_id !== null ? paths.get(row.place_id) ?? null : null;
    let kind: Cold | null | undefined;
    if (path !== null) kind = isFreezerPath(path) ? 'freezer' : isFridgePath(path) ? 'fridge' : null;
    else if (row.location === 'freezer') kind = 'freezer';
    else if (row.location === 'fridge') kind = 'fridge';
    else if (row.location) kind = null;
    if (kind === undefined) continue;
    // The coldest place wins when a food is kept in more than one row.
    const before = out.get(row.ingredient_id);
    if (before === 'freezer' || (before === 'fridge' && kind !== 'freezer')) continue;
    out.set(row.ingredient_id, kind);
  }
  return out;
}

/** Whether the list puts cold food last for this person: on unless they turned it off. */
export async function coldLastOn(q: Queries, owner: number): Promise<boolean> {
  return (await q.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [owner, COLD_LAST]))?.value !== '0';
}
