/**
 * What the quick buttons open: Shop, Cook, and the project that is open right now.
 *
 * The buttons are a row on Home and one gold button on every other page (components/QuickButtons.jsx). Nothing is kept
 * here. It only says which of the three make sense for this person, and what Cook and the third one lead to, so a tap
 * goes straight there. A part of Life Is that is turned off, or that the person does not use, gets no button.
 */
import { cookingMode } from './cookingMode.ts';
import type { Db } from './db.ts';
import { kitchen } from './kitchen.ts';
import type { Meal } from './kitchenTypes.ts';
import { life } from './life.ts';
import type { Clock } from './small.ts';
import { todayOf } from './small.ts';

/** A dish left open longer ago than this was most likely finished without saying so: today's meal is offered instead. */
const STILL_COOKING_MS = 12 * 60 * 60_000;

/** A dish cooking mode can open: the recipe, for how many, and the planned meal it is for. */
export type QuickDish = { recipe_id: number; title: string; servings: number | null; meal_plan_id: number | null };
export type Quick = {
  shop: boolean;
  cook: boolean;
  /** The dish being cooked now (the one touched last), or null. */
  cooking: QuickDish | null;
  /** Today's planned recipes that are not cooked yet, in the order of the day. The page picks the meal by the hour where the person is. */
  meals: (QuickDish & { meal: Meal; any_time: boolean })[];
  /** The project marked "Working on it" that was touched last, or null. */
  project: { id: number; name: string; activity: string | null } | null;
};

export async function quick(db: Db, owner: number, clock: Clock = () => new Date()): Promise<Quick> {
  const profile = await life(db, owner, clock).getProfile();
  const off = profile.features.filter((f) => !f.on).map((f) => f.key);
  const shop = profile.sections.includes('eating');
  const cook = shop && !off.includes('meals');
  const out: Quick = { shop, cook, cooking: null, meals: [], project: null };
  if (cook) {
    const open = (await cookingMode(db, owner, clock).listPlaces())[0];
    if (open && clock().getTime() - Date.parse(open.updated_at) < STILL_COOKING_MS) {
      out.cooking = { recipe_id: open.recipe_id, title: open.title, servings: open.servings, meal_plan_id: open.meal_plan_id };
    }
    out.meals = (await kitchen(db, owner, clock).listPlan(todayOf(clock), 1))
      .filter((m) => m.recipe_id !== null && m.cooked_on === null)
      .map((m) => ({ recipe_id: m.recipe_id!, title: m.recipe_title ?? m.title ?? '', servings: m.servings, meal_plan_id: m.id, meal: m.meal, any_time: m.any_time }));
  }
  if (profile.sections.includes('making')) {
    out.project = (await db.get<{ id: number; name: string; activity: string | null }>(
      "SELECT id, name, activity FROM projects WHERE owner_id = ? AND status = 'active' ORDER BY updated_at DESC, id DESC LIMIT 1", [owner])) ?? null;
  }
  return out;
}
