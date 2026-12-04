/**
 * Reading what MealBoard's export holds: its recipes, and the rest of what a person kept there (meal names, aisles,
 * planned meals, saved menus and the names it offered while typing).
 *
 * MealBoard is a meal planning app. A person leaving it brings their whole export into Life Is. Every field of
 * every shape here may be null or missing, and one bad item never stops the others: it is counted and left out.
 *
 * Nothing here touches the database or the network, and nothing is reworded: a recipe's words are kept as they
 * were written, and the whole recipe object is kept as its original (the way Paprika's is).
 */
import type { RecipeInput } from './kitchenTypes.ts';
import type { PrepStepInput } from './prep.ts';
import { Problem } from './problem.ts';
import { cut } from './recipeText.ts';
import { clean, labelKey } from './small.ts';

export const MAX_BOARD_DAYS = 5000;
export const MAX_BOARD_MEALS = 20_000;
export const MAX_BOARD_NAMES = 10_000;
/** A saved menu is a week: day "1" is the first weekday, and a menu is kept up to this many days. */
export const MENU_DAYS = 7;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '');
/** A number from a number or a number written as text; null when it is neither. */
const numberFrom = (value: unknown): number | null => {
  const given = typeof value === 'string' ? value.trim() : value;
  if (given === '' || given === null || given === undefined) return null;
  const n = Number(given);
  return Number.isFinite(n) ? n : null;
};
const tidyTime = (hour: unknown, minute: unknown): string | null => {
  const h = numberFrom(hour);
  const m = numberFrom(minute) ?? 0;
  if (h === null || !Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

// ==================== a recipe ====================

/** Whether a thing found in a file is a MealBoard recipe: its ingredients are a list of objects, or it has a `preparation`. */
export function isMealBoardRecipe(data: unknown): boolean {
  if (!isObject(data)) return false;
  return (Array.isArray(data.ingredients) && data.ingredients.every(isObject)) || 'preparation' in data;
}

const DATE = /^(\d{1,2})-(\d{1,2})-(\d{4})(?:[ T].*)?$/;

/** Whether the dates in these recipes are written day first: true when any "createdDate" starts with a number above 12. */
export function mealBoardDayFirst(list: unknown[]): boolean {
  for (const data of list) {
    if (!isMealBoardRecipe(data)) continue;
    const found = DATE.exec(text((data as Json).createdDate));
    if (found && Number(found[1]) > 12) return true;
  }
  return false;
}

/** "09-06-2024 10:15:00" as the day 2024-09-06 (or 2024-06-09 when written day first). Null when it isn't a day. */
export function mealBoardDay(given: unknown, dayFirst: boolean): string | null {
  const found = DATE.exec(text(given));
  if (!found) return null;
  const [month, day] = dayFirst ? [Number(found[2]), Number(found[1])] : [Number(found[1]), Number(found[2])];
  const year = Number(found[3]);
  const real = new Date(Date.UTC(year, month - 1, day));
  if (real.getUTCFullYear() !== year || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day || year < 1900) return null;
  return real.toISOString().slice(0, 10);
}

/** Stars as MealBoard writes them ("4.5"): half steps from 0.5 to 5. "0.0" and null are none. */
export function mealBoardStars(value: unknown): number | null {
  const n = numberFrom(value);
  if (n === null || !(n > 0)) return null;
  return Math.min(5, Math.max(0.5, Math.round(n * 2) / 2));
}

const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();

/** One ingredient as a line ("1 cup onion, diced"), a group header as "# heading", or null for one with no name. */
function ingredientLine(one: unknown): string | null {
  if (!isObject(one)) return null;
  const name = oneLine(text(one.name));
  if (!name) return null;
  if (one.isGroupHeader === true) return `# ${name}`;
  const amount = oneLine(text(one.quantity));
  const prep = oneLine(text(one.prep));
  return `${[amount, name].filter(Boolean).join(' ')}${prep ? `, ${prep}` : ''}`;
}

function minutesFrom(value: unknown): number | null {
  const n = numberFrom(value);
  return n !== null && n >= 0 && n <= 100_000 ? Math.round(n) : null;
}

/** The one prep step a MealBoard reminder makes: "the day before" is the night before, "on the day" is the morning of. Null with no message. */
function prepStepFrom(one: unknown): PrepStepInput | null {
  if (!isObject(one)) return null;
  const words = clean(text(one.message), 300);
  if (!words) return null;
  const at = tidyTime(one.hour, one.minute);
  return {
    words, rule: text(one.day) === 'TheDayBefore' ? 'night_before' : 'morning_of', ...(at ? { at } : {}),
    remind: one.enabled === true || one.enabled === 'true',
  };
}

/**
 * A recipe from MealBoard's own JSON. `dayFirst` says how the file writes its dates (see `mealBoardDayFirst`).
 * The aisle each ingredient sits in comes along as `aisles`, to be given to a food only when it has none.
 */
export function recipeFromMealBoard(data: Json, dayFirst = false): RecipeInput {
  const title = text(data.name);
  if (!title) throw new Problem(400, 'It has no name');
  const list = Array.isArray(data.ingredients) ? data.ingredients : [];
  const aisles: { name: string; aisle: string; line: string | null }[] = [];
  const seen = new Set<string>();
  for (const one of list) {
    if (!isObject(one) || one.isGroupHeader === true) continue;
    const name = oneLine(text(one.name));
    const aisle = clean(text(one.section), 60);
    if (!name || !aisle || seen.has(labelKey(name))) continue;
    seen.add(labelKey(name));
    aisles.push({ name, aisle, line: ingredientLine(one) });
  }
  const categories = (Array.isArray(data.categories) ? data.categories : []).map(text).filter(Boolean);
  const step = prepStepFrom(data.prepReminder);
  const servings = numberFrom(data.numServings);
  return {
    title,
    description: text(data.desc) || null,
    servings: servings !== null && servings > 0 && servings <= 1000 ? servings : null,
    prep_minutes: minutesFrom(data.prepTime),
    cook_minutes: minutesFrom(data.cookingTime),
    source_url: text(data.source) || null,
    ingredients_text: list.map(ingredientLine).filter((line): line is string => line !== null).join('\n'),
    steps_text: typeof data.preparation === 'string' ? data.preparation : '',
    notes: text(data.notes) || null,
    tags: [...new Map(categories.map((tag) => [tag.toLowerCase(), tag])).values()].slice(0, 20),
    rating: mealBoardStars(data.rating),
    nutrition: text(data.nutritionalInfo) || null,
    added_on: mealBoardDay(data.createdDate, dayFirst),
    prep: step ? [step] : [],
    aisles,
    // Everything it said, as it said it: the whole recipe is kept as its original.
    original_text: JSON.stringify(data, null, 2),
  };
}

// ==================== the rest of the export ====================

/** One meal in MealBoard's planner, read. `mealType` is null for a meal with no time of day. */
export type BoardMeal = { name: string; mealType: string | null; servings: number | null; note: string | null; recipe: boolean; leftover: boolean };
export type BoardMealType = { name: string; time: string | null };
export type BoardMenu = { name: string; days: { weekday: number; meals: BoardMeal[] }[]; left_out_days: number };
export type BoardRest = {
  mealTypes: BoardMealType[];
  /** The person's aisles, in their order. */
  aisles: string[];
  days: { day: string; meals: BoardMeal[] }[];
  menus: BoardMenu[];
  names: string[];
  /** Planned meals and names that couldn't be read, and were left out. */
  skipped: number;
};

function mealFrom(one: unknown): BoardMeal | null {
  if (!isObject(one)) return null;
  const name = clean(text(one.name), 200);
  if (!name) return null;
  const servings = numberFrom(one.servingsToPrepare);
  return {
    name,
    mealType: clean(text(one.mealTypeName), 60),
    servings: servings !== null && servings > 0 && servings <= 1000 ? servings : null,
    note: clean(text(one.notes), 500),
    recipe: text(one.sourceType) === 'Recipe',
    leftover: one.isLeftover === true,
  };
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The four built-in meals by the names MealBoard uses ("Snacks" too), or null for any other name. */
export function builtInMeal(name: string): 'breakfast' | 'lunch' | 'dinner' | 'snack' | null {
  const key = labelKey(name);
  if (key === 'breakfast' || key === 'lunch' || key === 'dinner') return key;
  return key === 'snack' || key === 'snacks' ? 'snack' : null;
}

/**
 * Everything but the recipes, read from what the page sends in MealBoard's own shapes:
 * `{ mealtypes, aisles, mealplans, menus, names }`. Too much at once is refused, in plain words.
 */
export function readMealBoardRest(raw: unknown): BoardRest {
  const given = isObject(raw) ? raw : {};
  const plans = listOf(given.mealplans);
  const menus = listOf(given.menus);
  // The bank is {names: [...]}; the names alone are what the page sends on.
  const namesGiven = isObject(given.names) ? listOf(given.names.names) : listOf(given.names);
  if (plans.length > MAX_BOARD_DAYS) throw new Problem(400, `That has more than ${MAX_BOARD_DAYS.toLocaleString('en-US')} days of meals. Bring it in as two parts.`);
  if (namesGiven.length > MAX_BOARD_NAMES) throw new Problem(400, `That has more than ${MAX_BOARD_NAMES.toLocaleString('en-US')} names. Bring it in as two parts.`);
  let skipped = 0;
  let total = 0;

  const mealTypes: BoardMealType[] = [];
  for (const one of listOf(given.mealtypes)) {
    const name = isObject(one) ? clean(text(one.name), 40) : null;
    if (!name) { skipped += 1; continue; }
    if (!mealTypes.some((t) => labelKey(t.name) === labelKey(name))) mealTypes.push({ name, time: tidyTime((one as Json).hour, (one as Json).minute) });
  }
  const aisles: string[] = [];
  for (const one of listOf(given.aisles)) {
    const name = clean(text(one), 60);
    if (name && !aisles.some((a) => labelKey(a) === labelKey(name))) aisles.push(name);
  }
  const days: BoardRest['days'] = [];
  for (const one of plans) {
    const day = isObject(one) ? /^(\d{4}-\d{2}-\d{2})/.exec(text(one.dateStr))?.[1] : undefined;
    const real = day ? new Date(`${day}T00:00:00Z`) : null;
    if (!day || !real || Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== day) { skipped += 1; continue; }
    const meals: BoardMeal[] = [];
    for (const item of listOf((one as Json).mealPlanItems)) {
      const meal = mealFrom(item);
      if (meal) meals.push(meal); else skipped += 1;
    }
    total += meals.length;
    if (total > MAX_BOARD_MEALS) throw new Problem(400, `That has more than ${MAX_BOARD_MEALS.toLocaleString('en-US')} meals. Bring it in as two parts.`);
    if (meals.length) days.push({ day, meals });
  }
  const saved: BoardMenu[] = [];
  for (const [at, one] of menus.entries()) {
    if (!isObject(one)) { skipped += 1; continue; }
    const out: BoardMenu = { name: clean(text(one.name), 60) ?? `Menu ${at + 1}`, days: [], left_out_days: 0 };
    for (const [place, day] of listOf(one.mealPlanDays).entries()) {
      if (!isObject(day)) { skipped += 1; continue; }
      const number = numberFrom(day.dayStr) ?? place + 1;
      const meals: BoardMeal[] = [];
      for (const item of listOf(day.mealPlanItems)) {
        const meal = mealFrom(item);
        if (meal) meals.push(meal); else skipped += 1;
      }
      total += meals.length;
      if (total > MAX_BOARD_MEALS) throw new Problem(400, `That has more than ${MAX_BOARD_MEALS.toLocaleString('en-US')} meals. Bring it in as two parts.`);
      if (!Number.isInteger(number) || number < 1 || number > MENU_DAYS) { if (meals.length) out.left_out_days += 1; continue; }
      if (meals.length) out.days.push({ weekday: number - 1, meals });
    }
    saved.push(out);
  }
  const names: string[] = [];
  const seenNames = new Set<string>();
  for (const one of namesGiven) {
    const name = clean(text(one), 120);
    if (!name) { skipped += 1; continue; }
    if (!seenNames.has(labelKey(name))) { seenNames.add(labelKey(name)); names.push(cut(name, 120)); }
  }
  return { mealTypes, aisles, days, menus: saved, names, skipped };
}
