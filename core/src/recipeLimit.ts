/**
 * How many recipes Life Is keeps before the one-time unlock, in the app that keeps everything on the phone.
 *
 * The app sets it (answer.js) and takes it off once Life Is is unlocked. A Life Is someone hosts never sets it, so there
 * is no limit there. It is asked at the one place every new recipe goes through (createIn in kitchen.ts): typed,
 * pasted, from a website, from a file or from the assistant. Recipes already there are never touched: all of them can
 * be opened, changed, cooked, planned and downloaded, and deleting one makes room for another (owner, Dec 12, 2026).
 */
import { Problem } from './problem.ts';
import { PRICE } from './access.ts';
import type { Queries } from './db.ts';

export const FREE_RECIPES = 25;
/** From this many on, the pages say how many free ones are left. */
export const WARN_FROM = 20;

let limit: number | null = null;
/** The most recipes there may be, or null for no limit. */
export function setRecipeLimit(most: number | null): void { limit = most; }

export async function recipesKept(q: Queries): Promise<number> {
  return (await q.get<{ n: number }>('SELECT COUNT(*) AS n FROM recipes'))!.n;
}

/** Refuses one more recipe when there is no room. Called before each is saved, inside the same change, so a file too big adds nothing. */
export async function roomForOne(q: Queries): Promise<void> {
  if (limit === null || await recipesKept(q) < limit) return;
  throw new Problem(402, `Life Is keeps ${limit} recipes free, and this would be more. Nothing was added. Your recipes are all still here to open, change and cook. Unlocking Life Is (${PRICE}, once) takes the limit off, or delete one to make room.`);
}
