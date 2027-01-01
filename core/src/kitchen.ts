/**
 * The kitchen: recipes, the week's meals, the pantry and the grocery list, all linked by one list of ingredients.
 *
 * How the pieces connect:
 * - "Flour" in a recipe, in the pantry and on the grocery list is one ingredient.
 * - The grocery list from the week's meals is what the recipes need, scaled to the servings you plan, minus
 *   what the pantry already has. Amounts in units of the same kind are added and taken away (grams and pounds,
 *   cups and spoons); amounts that can't be compared are listed in full, marked so.
 * - Ticking something off with "put away" adds it to the pantry. Marking a meal as cooked takes what it used
 *   out of the pantry.
 * - A recipe knows what it's cooked in: pans and dishes from the things you keep (inventory.ts). The week can
 *   then say when one meal needs more of something than you own.
 *
 * `kitchen(db, owner)` is one person's kitchen: everything it reads and writes is theirs. It does what
 * backend/kitchen.py does, and gives the same answers. Anything that changes several things changes all of
 * them or none (a transaction).
 */
import { atomic, type Db, type Queries, type Value } from './db.ts';
import { MAX_THING_PHOTO, inventory, placePaths } from './inventory.ts';
import type {
  EquipmentInput, EquipmentShortage, ExportFile, GroceryItem, Ingredient, Meal, MealName, PantryBatch, PantryInput, PantryItem, Part, PlanInput, PlannedMeal, Recipe,
  RecipeCooked, RecipeEquipment, RecipeInput, RecipeLine, RecipeSummary,
} from './kitchenTypes.ts';
import { EAT_DEFAULTS, nearestMeal, tidyStep } from './prep.ts';
import { builtInMeal, readMealBoardRest, type BoardMeal, type BoardRest } from './mealBoard.ts';
import { readMealBoardPaste } from './mealBoardPaste.ts';
import { minutesInStep } from './cookTimer.ts';
import { Problem } from './problem.ts';
import { reachOf, sharing, within } from './household.ts';
import { attachTags, onlyTagged, setByNames, tagsOnto, unlink, type TagRef } from './tags.ts';
import { addDays, clean, dayNumber, inOrder, labelKey, pictureType, rounded, stamp, todayOf, type Clock } from './small.ts';
import { cut, folderName, linesAsText, readImport, splitLines, TEXT_LIMIT, toSchemaOrg, type TextLine } from './recipeText.ts';
import { MAX_PASTED_GROCERIES, readGroceryList, readRecipeFile, recipeKey, type RecipeFile, type Unread } from './recipeFiles.ts';
import { BOOK_FLAG, BOOK_MARK, MAX_BOOK_RECIPES } from './bookRecipes.ts';
import { notFromBook } from './bookImport.ts';
import { barcodeKey } from './media.ts';
import { OWN_AISLE_ORDER, sizeOf } from './shopping.ts';
import { alike, foodKey, forShopper, neverBought, plainName, readChoices, readLine, sameFoodKeys } from './foodWords.ts';
import { kind, measureText, pairOf, sameAmount, starterMeasures, withStarters, type Measure } from './foodMeasures.ts';
import * as units from './units.ts';
import { isFreezerPath, isFridgePath, thawUseByDays } from './thaw.ts';
import { openedUseByDays } from './opened.ts';
import { leftoversPart } from './leftovers.ts';
import { preservingPart, type JarRef } from './preserving.ts';
import { readyByName } from './catalog.ts';
import { makeReadyKind } from './readyKinds.ts';
import { coldFoods, coldOfAisle } from './coldLast.ts';
import { noteCheckOff, takeBackCheckOff } from './aisleLearn.ts';
import { snapOf, snapOn, snapRule } from './snap.ts';
import { likeness, tieToList } from './receipt.ts';
import { guessCold } from './coldGuess.ts';
import type { Cold } from './coldLast.ts';
import { anyColumn, readSearch, searchWhere } from './searchQuery.ts';
import { keepsFor } from './keepTimes.ts';
import { roomForOne } from './recipeLimit.ts';

export const MEALS: readonly string[] = ['breakfast', 'lunch', 'dinner', 'snack'];
export const LOCATIONS: readonly string[] = ['fridge', 'freezer', 'pantry', 'spices', 'other'];

/** A meal as copied from one week to another: where it goes, and what it is. Never "cooked". */
type MealCopy = { day: string; meal: Meal; recipe_id: number | null; title: string | null; servings: number | null;
  meal_name_id?: number | null; any_time?: boolean; leftover?: boolean; note?: string | null; cooked_on?: string | null };
/**
 * A week's meals kept under a name, by weekday (0 is the first day of the week). The recipe is kept by id and by title, so a deleted one can be named.
 * An own meal name is kept as its words (`meal_name`), so it is found again if it was deleted and made anew. A template kept before these were
 * added has none of them: the meal is then an ordinary one.
 */
type TemplateMeal = { weekday: number; meal: Meal; recipe_id: number | null; recipe_title: string | null; title: string | null; servings: number | null;
  meal_name?: string | null; any_time?: boolean; leftover?: boolean; note?: string | null };
type StoredTemplate = { id: number; name: string; meals: TemplateMeal[] };
export type WeekTemplate = { id: number; name: string; meals: (TemplateMeal & { missing: boolean })[]; /** Titles of recipes that are gone. */ missing: string[] };
/** What bringing a MealBoard export's meals, saved menus, aisles and names in does, or would do (the look beforehand gives the same words). */
export type MealBoardAnswer = {
  /** Own meal names ("Meal prep"): made new, and already there. */
  meal_names: { added: number; known: number };
  /** The planned days and meals the file holds. */
  days: number;
  meals: number;
  /** Of those meals: how many were put on the week, and how many were there already (the same day, meal and recipe or title). */
  meals_added: number;
  meals_already: number;
  /** Of the meals in the file: matched to a recipe by name, kept as a titled meal, and (part of the titled ones) named a recipe that isn't kept. */
  linked: number;
  titled: number;
  unlinked: number;
  /** Past meals of a recipe, marked cooked so the grocery list never asks to buy for them. */
  cooked: number;
  /** Saved menus, made into week templates. `left_out_days`: days after the seventh. `not_added`: a menu with nothing in it, or past the 50 templates. */
  weeks: { added: number; already: number; left_out_days: number; not_added: number };
  /** The aisles, in the person's order. `saved` is false when an order was already kept (it stays). */
  aisles: { count: number; saved: boolean };
  /** Names offered while typing: made new, and left out because a food or a suggestion has it. */
  suggestions: { added: number; known: number };
  /** Things in the file that couldn't be read and were left out. */
  skipped: number;
};
export type Suggestion = { name: string; kind: 'food' | 'suggestion' };
const MAX_MEAL_NAMES = 50;
export type CopyResult = { added: number; /** Meals that were already there, the same, so not added twice. */ already: number; /** Days that got meals and already had something. */ days_with_meals: number; missing: string[] };
export type UseItUp = {
  /** What is within the window (or past), soonest first. */
  soon: { name: string; days_left: number }[];
  suggestions: { recipe_id: number; title: string; servings: number | null; uses: string[]; have_others: number; other_total: number }[];
};
/** What one scan put in the pantry, kept by the page so the scan can be taken back. */
export type PantryAdded = { ingredient_id: number; quantity: number | null; unit: string | null; was_new: boolean };
export type PantryScan ={ barcode: string; ingredient: { id: number; name: string; product: string | null; size: string } | null; in_pantry: PantryItem | null };
const WEEK_TEMPLATES = 'week_templates';
const MAX_TEMPLATES = 50;


type RecipeRow = Omit<Recipe, 'tags' | 'tag_list' | 'ingredients' | 'steps' | 'equipment' | 'cooked' | 'ingredients_text' | 'steps_text' | 'showing_servings' | 'has_photo' | 'go_to' | 'starred' | 'from_book'> & { tags: string | null; photo_added_at: string | null; go_to: number };
type LineRow = Omit<RecipeLine, 'is_heading' | 'scaled'> & { is_heading: number };
type PantryRow = Omit<PantryItem, 'snap' | 'snap_fix' | 'needs_name' | 'low' | 'days_left' | 'amount' | 'about' | 'place' | 'in_freezer' | 'thaw_days' | 'open_days' | 'batches' | 'split'> & { about: number; needs_name: number; snap_fix: string | null };
/** One part of a food as kept. `id` 0 is the one batch of a food that was never split (its days live on the pantry row). */
type Draft = { id: number; quantity: number; place_id: number | null; opened_on: string | null; expires_on: string | null; frozen_on: string | null; thawed_on: string | null };
/** The order food is used up in: opened first, then the soonest use-by day (none last). */
const useOrder = (a: Draft, b: Draft) => (a.opened_on ? 0 : 1) - (b.opened_on ? 0 : 1) || (a.expires_on ?? '9999').localeCompare(b.expires_on ?? '9999') || b.quantity - a.quantity || a.id - b.id;
const sameDays = (a: Draft, b: Draft) => a.place_id === b.place_id && a.opened_on === b.opened_on && a.expires_on === b.expires_on && a.frozen_on === b.frozen_on && a.thawed_on === b.thawed_on;
const earliest = (days: (string | null)[]) => days.filter((d): d is string => Boolean(d)).sort()[0] ?? null;

/** A name for a food: as it was said, and without the words that only describe it (foodWords.ts). */
type Named = { said: string; name: string };
const named = (text: string): Named => ({ said: text.trim(), name: plainName(text).name });

/** A receipt's shouted, abbreviated line as a name: sizes and counts taken off, and the first letter up ("MILK 2% GAL" is "Milk"). */
const SIZE_WORD = /^(\d+([.,]\d+)?(%|oz|lb|lbs|gal|ct|pk|pkg|ml|kg|l|g|ea|fl)?|\d+[o0]z|oz|lb|lbs|gal|ct|pk|pkg|ml|kg|ea|fl|each|f|t|x|@)$/i;
const SHORT_CAPS = new Set(['aaa', 'aaaa', 'led', 'usb', 'bbq', 'dvd', 'cd', 'tv', 'oj', 'pb']);
const LITTLE_WORDS = new Set(['of', 'to', 'in', 'on', 'at', 'by', 'or', 'an', 'no', 'up', 'us', 'as', 'it', 'is', 'if', 'so', 'my', 'me', 'we', 'he', 'be', 'do', 'go']);
export function tidyReceiptName(text: string): string {
  const kept = text.replace(/[*#]+/g, ' ').split(/\s+/).filter((w) => w && !SIZE_WORD.test(w));
  // Short words printed in capitals stay that way (AA, AAA, LED, USB); everything else is lower case with the first letter up.
  const words = kept.map((w) => { const low = w.toLowerCase(); const caps = w === w.toUpperCase() && /^[A-Za-z]+$/.test(w); return caps && ((w.length === 2 && !LITTLE_WORDS.has(low)) || SHORT_CAPS.has(low)) ? w.toUpperCase() : low; });
  const out = words.join(' ').trim();
  return out ? out.charAt(0).toUpperCase() + out.slice(1) : '';
}

/**
 * What an ingredient line asks for. An ordinary line is one food. A line with choices ("1 lb ground meat: turkey or
 * beef") is its first choice, with the others in `or`: any one of them will do.
 */
function readIngredient(text: string): { quantity: number | null; unit: string | null; food: Named; or: Named[]; describing: string[] } {
  const choices = readChoices(text);
  if (!choices) {
    const read = readLine(text);
    return { quantity: read.quantity, unit: read.unit, food: { said: read.said, name: read.name }, or: [], describing: read.describing };
  }
  const amount = readLine(choices.head);
  const foods = choices.choices.map(named);
  return { quantity: amount.quantity, unit: amount.unit, food: foods[0]!, or: foods.slice(1), describing: [] };
}

/** An amount worked out with a kitchen estimate, rounded the way a person would say it. */
function roundAbout(quantity: number): number {
  if (quantity >= 200) return Math.round(quantity / 10) * 10;
  if (quantity >= 20) return Math.round(quantity);
  if (quantity >= 3) return Math.round(quantity * 2) / 2;
  if (quantity >= 1) return Math.round(quantity * 4) / 4;
  return quantity > 0 ? Math.max(0.125, Math.round(quantity * 8) / 8) : 0;
}
/** An estimated amount to buy, rounded up to a friendly step, so the list never asks for too little. */
function roundUpAbout(quantity: number): number {
  if (quantity >= 200) return Math.ceil(quantity / 10 - 1e-9) * 10;
  if (quantity >= 20) return Math.ceil(quantity - 1e-9);
  return Math.ceil(quantity * 4 - 1e-9) / 4;
}
/** "5 lb", or "about 4 1/2 lb" for an amount that leans on an estimate. */
const shown = (quantity: number, unit: string | null, about: boolean) => (about ? `about ${units.amount(roundAbout(quantity), unit)}` : units.amount(quantity, unit));

/** One line of the look before the grocery list is made: what the week needs of a food, and what the pantry has. */
/** Which shopping trip a list is for: 'all' the days' meals, or the 'first' trip of a plan longer than a week. */
export type Trip = 'all' | 'first';
/** The days the first trip of a longer plan buys fresh food for. */
export const FIRST_TRIP_DAYS = 7;
/** Food that keeps a week or less from the day it is bought (keepTimes.ts). */
export const spoilsFast = (name: string) => { const d = keepsFor(name); return d !== null && d <= FIRST_TRIP_DAYS; };
export type PlanNeed = {
  ingredient_id: number;
  name: string;
  aisle: string | null;
  /** What the recipes ask for, added up: "3 cups", or "some" when no line gives an amount. */
  need: string;
  /** What the pantry has: "5 lb", "some", or null when it isn't kept there. */
  have: string | null;
  /** What goes on the list for it: for something to buy, what is missing; otherwise all of what is needed. */
  quantity: number | null;
  unit: string | null;
  amount: string;
  note: string | null;
  /** The amounts were compared with a kitchen estimate (a cup of flour is about 120 g). */
  about: boolean;
  /** buy: goes on the list. have: the pantry covers it. unsure: Life Is can't tell, and says why. */
  group: 'buy' | 'have' | 'unsure';
  why: 'not_kept' | 'short' | 'out' | 'enough' | 'some' | 'units' | 'maybe' | 'staple' | 'never';
  recipes: string[];
  /** Something in the pantry that may be the same food under another name, to ask about. */
  maybe: { ingredient_id: number; name: string; have: string } | null;
};
/** A planned meal that needs a food on the grocery list. `meal` is the meal's own name, or breakfast, lunch, dinner or snack. */
export type MealNeed = { id: number; title: string; day: string; meal: string };
/** What a line still to get is for, and whether it looks left over (kitchen.groceryNeeds). */
export type GroceryNeed = { id: number; meals: MealNeed[]; stale: 'meal_gone' | 'old' | null; /** The day it was put on the list. */ since: string };
/** How far back and ahead planned meals count as needing what is on the list, and how long a line put on by hand waits before it is asked about. */
const NEEDS_BACK_DAYS = 2;
const NEEDS_AHEAD_DAYS = 35;
export const STALE_DAYS = 14;
type Buy = { ingredient_id: number; label: string; aisle: string | null; quantity: number | null; unit: string | null; note: string | null };

/** One line of the look before a meal is marked cooked: what the recipe uses of a food, and what that leaves. */
export type CookLine = {
  ingredient_id: number;
  name: string;
  /** What the recipe uses, for the servings cooked: "2 cups". */
  uses: string;
  have: string | null;
  /** What comes out of the pantry, in the pantry's own unit. Null when nothing can be taken. */
  take: number | null;
  unit: string | null;
  takes: string | null;
  left: string | null;
  about: boolean;
  /** The recipe uses more than the pantry has: all of it comes out. */
  short: boolean;
  /** Why nothing is taken: not in the pantry, "some" with no amount, the recipe gives no amount, or units that don't compare. */
  why: 'not_kept' | 'some' | 'no_amount' | 'units' | null;
};
/** What one cooking took out of the pantry, kept by the page so it can be put back. */
export type Taken = { ingredient_id: number; name: string; quantity: number; unit: string | null; was: number; was_about: boolean };
export type CookInput = { meal_id?: number | null; recipe_id?: number | null; servings?: number | null; takes?: { ingredient_id: number; quantity: number }[] };

/** An ingredient with everything the person has said about it. */
export type Food = {
  id: number;
  name: string;
  aisle: string | null;
  never_buy: boolean;
  staple: boolean;
  /** "5 lb", or null when no usual size is known. */
  usual_size: string | null;
  other_names: { id: number; name: string }[];
  measures: { id: number | null; unit: string | null; quantity: number; equals_unit: string | null; text: string; yours: boolean }[];
  /** How many recipes name it. */
  recipes: number;
  in_pantry: boolean;
};
/** Two of the person's ingredients that look like one food. `into` is the plainer name: the one that would be kept. */
export type LookAlike = { kind: 'same' | 'maybe'; from: { id: number; name: string; recipes: number; in_pantry: boolean }; into: { id: number; name: string; recipes: number; in_pantry: boolean } };
type GroceryRow = Omit<GroceryItem, 'done' | 'from_plan' | 'amount' | 'cold'> & { done: number; from_plan: number; put_away?: number };

/** `viewer`: who is signed in, when that is not `owner` (a kid or helper reads as the adult who made their sign-in). Stars are the viewer's own. */
export function kitchen(db: Db, owner: number, clock: Clock = () => new Date(), viewer: number = owner) {
  const now = () => stamp(clock());
  const today = () => todayOf(clock);
  // Whose rows this sign-in sees: every adult's, for an adult (household.ts). Set before each call.
  let reach: number[] = [owner];
  const mine = (column = 'owner_id') => within(column, reach);

  // ==================== INGREDIENTS ====================

  /**
   * The person's ingredient that a name means, or null when none does. Nothing is made here and nothing is
   * guessed. In order: the same name; a name the person said is this food; the same food said another way
   * (describing words and accents aside, or one of the true other names in foodWords.ts). Two foods that only
   * might be the same ("red onion" and "onion") are never joined here: the person is asked (lookAlikes, planNeeds).
   */
  async function findFood(q: Queries, food: Named): Promise<number | null> {
    const plainKey = foodKey(food.name);
    const keys = [...new Set([units.nameKey(food.said), units.nameKey(food.name), plainKey])].filter(Boolean);
    if (keys.length === 0) return null;
    for (const key of keys) {
      const exact = await q.get<{ id: number }>(`SELECT id FROM ingredients WHERE ${mine()} AND key = ? ORDER BY owner_id = ? DESC, id LIMIT 1`, [key, owner]);
      if (exact) return exact.id;
      const taught = await q.get<{ ingredient_id: number }>(`SELECT ingredient_id FROM ingredient_names WHERE ${mine()} AND key = ? AND same = 1 ORDER BY owner_id = ? DESC, id LIMIT 1`, [key, owner]);
      if (taught) return taught.ingredient_id;
    }
    // Foods the person said this name is NOT are passed over from here on.
    const apart = new Set((await q.all<{ ingredient_id: number }>(
      `SELECT ingredient_id FROM ingredient_names WHERE ${mine()} AND same = 0 AND key IN (${keys.map(() => '?').join(', ')})`, keys)).map((row) => row.ingredient_id));
    const wanted = new Set(sameFoodKeys(plainKey));
    for (const key of wanted) {
      if (keys.includes(key)) continue;
      const taught = await q.get<{ ingredient_id: number }>(`SELECT ingredient_id FROM ingredient_names WHERE ${mine()} AND key = ? AND same = 1 ORDER BY owner_id = ? DESC, id LIMIT 1`, [key, owner]);
      if (taught && !apart.has(taught.ingredient_id)) return taught.ingredient_id;
    }
    const all = await q.all<{ id: number; name: string; key: string }>(`SELECT id, name, key FROM ingredients WHERE ${mine()} ORDER BY owner_id = ? DESC, id`, [owner]);
    return all.find((one) => !apart.has(one.id) && (wanted.has(one.key) || wanted.has(foodKey(one.name))))?.id ?? null;
  }

  /**
   * The ingredient a name means, made the first time it's seen. Null for an empty name. A new one is named the way
   * `as` says: as it was said (what a person typed into the pantry stays their words), or as the plain food (a
   * recipe's "2 large eggs" makes "eggs").
   */
  async function ingredientId(q: Queries, text: string | Named, as: 'said' | 'plain' = 'plain'): Promise<number | null> {
    const food = typeof text === 'string' ? named(text) : text;
    const found = await findFood(q, food);
    if (found !== null) return found;
    const name = cut((as === 'said' ? food.said : food.name).trim(), 120);
    const key = units.nameKey(name);
    if (!key) return null;
    const there = await q.get<{ id: number }>('SELECT id FROM ingredients WHERE owner_id = ? AND key = ?', [owner, key]);
    if (there) return there.id;
    const made = await q.run('INSERT INTO ingredients (owner_id, name, key, never_buy) VALUES (?, ?, ?, ?)', [owner, name, key, neverBought(foodKey(name)) ? 1 : 0]);
    // A name that was only offered while typing is a food now.
    await q.run('DELETE FROM food_suggestions WHERE owner_id = ? AND key = ?', [owner, key]);
    return made.lastId;
  }

  /** What says how amounts of an ingredient compare across kinds of unit: the person's own measures, then the starter ones. */
  async function measuresOf(q: Queries, ingredient: number): Promise<Measure[]> {
    const food = await q.get<{ name: string }>('SELECT name FROM ingredients WHERE id = ?', [ingredient]);
    const own = await q.all<{ unit: string; quantity: number; equals_unit: string }>(
      `SELECT unit, quantity, equals_unit FROM ingredient_measures WHERE ingredient_id = ? AND ${mine()} ORDER BY owner_id = ? DESC, id`, [ingredient, owner]);
    return withStarters(food?.name ?? '', own.map((m) => ({ unit: m.unit || null, quantity: m.quantity, equals_unit: m.equals_unit || null })));
  }

  /** Link every recipe line and open grocery line again, for the lines a change of names touches. `touches` is asked of each line's food. */
  async function linkAgain(q: Queries, touches: (food: Named) => boolean) {
    const lines = await q.all<{ id: number; text: string; ingredient_id: number | null }>(
      `SELECT l.id, l.text, l.ingredient_id FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id
       WHERE ${mine('r.owner_id')} AND l.part = 'ingredients' AND l.is_heading = 0`);
    for (const line of lines) {
      const read = readIngredient(line.text);
      const food = read.food;
      if (!touches(food) && !read.or.some(touches)) continue;
      const linked = await ingredientId(q, food);
      if (linked !== line.ingredient_id) await q.run('UPDATE recipe_lines SET ingredient_id = ? WHERE id = ?', [linked, line.id]);
    }
    const open = await q.all<{ id: number; label: string; ingredient_id: number | null }>(`SELECT id, label, ingredient_id FROM grocery WHERE ${mine()} AND done = 0`);
    for (const item of open) {
      const food = named(item.label);
      if (!touches(food)) continue;
      const linked = await ingredientId(q, food);
      if (linked !== item.ingredient_id) await q.run('UPDATE grocery SET ingredient_id = ? WHERE id = ?', [linked, item.id]);
    }
  }

  /**
   * Join one ingredient into another: everything that pointed at the first points at the second, the first one's
   * name becomes another name for the second, and the first is gone. What is in the pantry is added together.
   * Gives the name of the food when the two pantry amounts could not be added (the kept one stays as it was).
   */
  async function joinInto(tx: Queries, fromId: number, intoId: number): Promise<string | null> {
    const from = await tx.get<{ id: number; name: string; key: string; aisle: string | null; usual_store: string | null; usual_size_quantity: number | null; usual_size_unit: string | null }>(
      `SELECT id, name, key, aisle, usual_store, usual_size_quantity, usual_size_unit FROM ingredients WHERE id = ? AND ${mine()}`, [fromId]);
    const into = await tx.get<{ id: number; name: string; key: string; aisle: string | null; usual_store: string | null; usual_size_quantity: number | null }>(
      `SELECT id, name, key, aisle, usual_store, usual_size_quantity FROM ingredients WHERE id = ? AND ${mine()}`, [intoId]);
    if (!from || !into) throw new Problem(404, "That ingredient isn't here anymore. It may have been deleted.");
    if (from.id === into.id) throw new Problem(400, 'Choose two different ingredients');
    let unadded: string | null = null;
    // The pantry first, while both can still be told apart.
    const rows = await tx.all<PantryRow>(`SELECT * FROM pantry WHERE ${mine()} AND ingredient_id = ? ORDER BY owner_id = ? DESC, id`, [from.id, owner]);
    for (const row of rows) {
      const kept = await tx.get<PantryRow>(`SELECT * FROM pantry WHERE ${mine()} AND ingredient_id = ? ORDER BY owner_id = ? DESC, id LIMIT 1`, [into.id, owner]);
      if (!kept) {
        await tx.run('UPDATE pantry SET ingredient_id = ?, updated_at = ? WHERE id = ?', [into.id, now(), row.id]);
        continue;
      }
      // Each part of both foods stays a part of the joined food, with its own place and days.
      const keptParts = await draftsOf(tx, kept);
      const rowParts = await draftsOf(tx, row);
      let next: [number | null, string | null, number] = [kept.quantity, kept.unit, kept.about];
      let parts: Draft[] | null = null; // null: the kept food's own parts stay as they are
      let total: number | undefined;
      if (kept.quantity === null) {
        // The kept food had no amount: the other's parts are the food now, in the other's place and with its days.
        if (row.quantity !== null) { next = [row.quantity, row.unit, row.about]; parts = rowParts.map((d) => ({ ...d, id: 0 })); }
      } else if (row.quantity !== null) {
        const measures = [...await measuresOf(tx, into.id), ...await measuresOf(tx, from.id)];
        const same = sameAmount(row.quantity, row.unit, kept.unit, measures);
        if (same) {
          next = [rounded(kept.quantity + same.quantity, 4), kept.unit, kept.about || row.about || same.about ? 1 : 0];
          const scale = row.quantity > 0 ? same.quantity / row.quantity : 1;
          parts = [...keptParts, ...rowParts.map((d) => ({ ...d, id: 0, quantity: rounded(d.quantity * scale, 4) }))];
          total = next[0]!;
        } else if (row.quantity > 0) unadded = into.name;
      }
      await tx.run('UPDATE pantry SET unit = ?, about = ?, location = ?, low_at = ?, updated_at = ? WHERE id = ?',
        [next[1], next[2], parts !== null && kept.quantity === null ? row.location : kept.location ?? row.location, kept.low_at ?? row.low_at, now(), kept.id]);
      if (kept.quantity === null && parts === null) {
        // Neither has an amount: the place and days come together on the one row.
        await tx.run('UPDATE pantry SET place_id = ?, expires_on = ?, frozen_on = ?, opened_on = ?, thawed_on = ? WHERE id = ?',
          [kept.place_id ?? row.place_id, earliest([kept.expires_on, row.expires_on]), earliest([kept.frozen_on, row.frozen_on]), kept.opened_on, kept.thawed_on ?? row.thawed_on, kept.id]);
      } else if (parts !== null) {
        await tx.run('UPDATE pantry SET quantity = ?, unit = ? WHERE id = ?', [next[0], next[1], kept.id]);
        await writeBatches(tx, kept, parts, total);
      }
      await tx.run('DELETE FROM pantry_batches WHERE pantry_id = ?', [row.id]);
      await tx.run('DELETE FROM pantry WHERE id = ?', [row.id]);
    }
    for (const table of ['recipe_lines', 'grocery', 'prices', 'coupons', 'ingredient_barcodes', 'trip_items']) {
      await tx.run(`UPDATE ${table} SET ingredient_id = ? WHERE ingredient_id = ?`, [into.id, from.id]);
    }
    // Its other names and measures come along, unless the kept one already has the same.
    await tx.run('DELETE FROM ingredient_names WHERE ingredient_id = ? AND key IN (SELECT key FROM ingredient_names WHERE ingredient_id = ?)', [from.id, into.id]);
    await tx.run('UPDATE ingredient_names SET ingredient_id = ? WHERE ingredient_id = ?', [into.id, from.id]);
    await tx.run('DELETE FROM ingredient_names WHERE ingredient_id = ? AND key IN (?, ?)', [into.id, from.key, into.key]);
    await tx.run('INSERT INTO ingredient_names (owner_id, ingredient_id, name, key, same, created_at) VALUES (?, ?, ?, ?, 1, ?)', [owner, into.id, from.name, from.key, now()]);
    const pairs = new Set((await tx.all<{ unit: string; equals_unit: string }>('SELECT unit, equals_unit FROM ingredient_measures WHERE ingredient_id = ?', [into.id])).map(pairOf));
    for (const m of await tx.all<{ id: number; unit: string; equals_unit: string }>('SELECT id, unit, equals_unit FROM ingredient_measures WHERE ingredient_id = ?', [from.id])) {
      if (pairs.has(pairOf(m))) continue;
      await tx.run('UPDATE ingredient_measures SET ingredient_id = ? WHERE id = ?', [into.id, m.id]);
      pairs.add(pairOf(m));
    }
    // What the kept one doesn't know yet, it learns from the one joined in.
    await tx.run('UPDATE ingredients SET aisle = ?, usual_store = ?, usual_size_quantity = ?, usual_size_unit = CASE WHEN usual_size_quantity IS NULL THEN ? ELSE usual_size_unit END WHERE id = ?',
      [into.aisle ?? from.aisle, into.usual_store ?? from.usual_store, into.usual_size_quantity ?? from.usual_size_quantity, from.usual_size_unit, into.id]);
    // Its tags come along too: a tag both had stays once.
    await tx.run("UPDATE OR IGNORE tag_links SET target_id = ? WHERE kind = 'food' AND target_id = ?", [into.id, from.id]);
    await tx.run("DELETE FROM tag_links WHERE kind = 'food' AND target_id = ?", [from.id]);
    // Its nutrition match (a USDA food, a label, a recipe) comes along unless the kept one has its own, and so do
    // the recipes it was left out of.
    await tx.run('UPDATE OR IGNORE food_nutrition SET ingredient_id = ? WHERE ingredient_id = ?', [into.id, from.id]);
    await tx.run('UPDATE OR IGNORE recipe_nutrition_skips SET ingredient_id = ? WHERE ingredient_id = ?', [into.id, from.id]);
    await tx.run('DELETE FROM ingredients WHERE id = ?', [from.id]);
    return unadded;
  }

  /** Whether the person said these two are not the same food, either way round. */
  async function apartPairs(q: Queries): Promise<(a: { id: number; key: string }, b: { id: number; key: string }) => boolean> {
    const rows = await q.all<{ key: string; ingredient_id: number }>(`SELECT key, ingredient_id FROM ingredient_names WHERE ${mine()} AND same = 0`);
    const said = new Set(rows.map((row) => `${row.key}|${row.ingredient_id}`));
    return (a, b) => said.has(`${a.key}|${b.id}`) || said.has(`${b.key}|${a.id}`);
  }

  // ==================== RECIPES ====================

  async function saveLines(q: Queries, recipeId: number, ingredients: TextLine[], steps: TextLine[]) {
    await q.run('DELETE FROM recipe_lines WHERE recipe_id = ?', [recipeId]);
    const parts: [Part, TextLine[]][] = [['ingredients', ingredients], ['steps', steps]];
    for (const [part, rows] of parts) {
      for (const [i, row] of rows.entries()) {
        let quantity: number | null = null;
        let unit: string | null = null;
        let ingredient: number | null = null;
        if (part === 'ingredients' && !row.is_heading) {
          const read = readIngredient(row.text);
          quantity = read.quantity;
          unit = read.unit;
          ingredient = await ingredientId(q, read.food);
        }
        await q.run(
          'INSERT INTO recipe_lines (recipe_id, part, is_heading, text, quantity, unit, ingredient_id, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [recipeId, part, row.is_heading ? 1 : 0, cut(row.text, 5000), quantity, unit, ingredient, i],
        );
      }
    }
  }

  /**
   * What a recipe is cooked in. A piece of equipment is one of the person's things, or only a name. Unlike an
   * ingredient it isn't used up, and it doesn't grow with the servings: a doubled stew may still fit one pot.
   */
  async function saveEquipment(q: Queries, recipeId: number, list: EquipmentInput[]) {
    if (list.length > 40) throw new Problem(400, 'A recipe can list up to 40 pieces of equipment');
    await q.run('DELETE FROM recipe_equipment WHERE recipe_id = ?', [recipeId]);
    for (const [i, one] of list.entries()) {
      const quantity = one.quantity ?? 1;
      if (!(quantity > 0 && quantity <= 1000)) throw new Problem(400, 'How many is a number above 0');
      let label = clean(one.label, 200);
      if (one.item_id != null) {
        const item = await q.get<{ name: string }>('SELECT name FROM items WHERE id = ? AND owner_id = ?', [one.item_id, owner]);
        if (!item) throw new Problem(404, "That isn't one of your things");
        label = item.name;
      }
      if (!label) throw new Problem(400, 'Choose one of your things, or say what it is');
      await q.run('INSERT INTO recipe_equipment (recipe_id, item_id, label, quantity, note, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
        [recipeId, one.item_id ?? null, label, quantity, clean(one.note, 500), i]);
    }
  }

  async function equipmentOf(q: Queries, recipeId: number): Promise<RecipeEquipment[]> {
    const rows = await q.all<{ id: number; item_id: number | null; label: string; quantity: number; note: string | null;
      item_name: string | null; item_quantity: number | null; item_place: number | null; item_there: number | null }>(
      `SELECT e.id, e.item_id, e.label, e.quantity, e.note, i.name AS item_name, i.quantity AS item_quantity, i.place_id AS item_place, i.id AS item_there
       FROM recipe_equipment e LEFT JOIN items i ON i.id = e.item_id AND i.owner_id = ? WHERE e.recipe_id = ? ORDER BY e.sort_order, e.id`, [owner, recipeId]);
    const paths = rows.some((r) => r.item_place !== null) ? placePaths(await q.all('SELECT id, parent_id, name, note FROM places WHERE owner_id = ?', [owner])) : new Map<number, string>();
    return rows.map((r) => ({
      id: r.id, item_id: r.item_there, label: r.item_name ?? r.label, quantity: r.quantity, note: r.note,
      have: r.item_there === null ? null : (r.item_quantity ?? 1),
      place: r.item_place !== null ? (paths.get(r.item_place) ?? null) : null,
    }));
  }

  /** The days a recipe was cooked, newest first, each with its short note. */
  async function cookedOf(q: Queries, recipeId: number): Promise<RecipeCooked[]> {
    return q.all<RecipeCooked>('SELECT id, day, note FROM recipe_cooked WHERE recipe_id = ? ORDER BY day DESC, id DESC', [recipeId]);
  }

  /**
   * Lines saved before ".5 cup milk" could be read (Dec 2026) have no amount and point at a food named ".5 cup milk". They are
   * read again and pointed at the right food, also when a bullet or a word comes first ("- .5 cup milk"). The line's words are never changed. Costs one look when there are none.
   */
  async function mendPointAmounts(q: Queries) {
    const lines = await q.all<{ id: number; text: string }>(
      `SELECT l.id, l.text FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id
       WHERE ${mine('r.owner_id')} AND l.part = 'ingredients' AND l.is_heading = 0 AND l.quantity IS NULL AND l.text GLOB '*.[0-9]*'`);
    for (const line of lines) {
      const read = readIngredient(line.text);
      if (read.quantity === null) continue;
      await q.run('UPDATE recipe_lines SET quantity = ?, unit = ?, ingredient_id = ? WHERE id = ?', [read.quantity, read.unit, await ingredientId(q, read.food), line.id]);
    }
  }

  async function readRecipe(q: Queries, id: number, servings?: number | null): Promise<Recipe> {
    const row = await q.get<RecipeRow>('SELECT r.*, (SELECT p.added_at FROM recipe_photos p WHERE p.recipe_id = r.id) AS photo_added_at FROM recipes r WHERE r.id = ? AND ' + mine('r.owner_id'), [id]);
    if (!row) throw new Problem(404, "That recipe isn't here anymore. It may have been deleted.");
    const rows = await q.all<LineRow>(
      `SELECT l.*, i.name AS ingredient FROM recipe_lines l LEFT JOIN ingredients i ON i.id = l.ingredient_id
       WHERE l.recipe_id = ? ORDER BY l.part, l.sort_order`, [id]);
    const tagged: TagRef[] = (await attachTags(q, owner, 'recipe', [{ id }]))[0]!.tag_list;
    const factor = servings && row.servings ? servings / row.servings : 1;
    const lines: RecipeLine[] = rows.map((line) => ({
      ...line,
      is_heading: Boolean(line.is_heading),
      // Scaling shows a new amount next to the line; the line itself never changes.
      scaled: factor !== 1 && line.quantity !== null ? units.amount(line.quantity * factor, line.unit) : null,
      // A step that names a time ('simmer 12 minutes') offers a timer for it in the cooking view.
      timer_minutes: line.part === 'steps' && !line.is_heading ? minutesInStep(line.text) : null,
    }));
    const star = await q.get<{ recipe_id: number }>('SELECT recipe_id FROM recipe_stars WHERE recipe_id = ? AND user_id = ?', [id, viewer]);
    return {
      ...row,
      go_to: row.go_to === 1,
      starred: star !== undefined,
      has_photo: row.photo_added_at !== null,
      ingredients: lines.filter((line) => line.part === 'ingredients'),
      steps: lines.filter((line) => line.part === 'steps'),
      equipment: await equipmentOf(q, id),
      cooked: await cookedOf(q, id),
      ingredients_text: linesAsText(lines, 'ingredients'),
      steps_text: linesAsText(lines, 'steps'),
      showing_servings: servings || row.servings,
      tags: tagged.map((t) => t.name),
      tag_list: tagged,
      from_book: row.tags === BOOK_FLAG,
    };
  }

  /** The recipe's own columns, checked, in the order the SQL below names them. */
  function recipeValues(body: RecipeInput): (string | number | null)[] {
    const title = clean(body.title, 200);
    if (!title) throw new Problem(400, 'Give the recipe a name');
    if (body.servings != null && !(body.servings > 0 && body.servings <= 1000)) throw new Problem(400, 'Servings is a number above 0');
    for (const time of [body.prep_minutes, body.cook_minutes]) {
      if (time != null && !(time >= 0 && time <= 100_000)) throw new Problem(400, 'Times are in minutes');
    }
    for (const text of [body.ingredients_text, body.steps_text, body.original_text, body.notes]) {
      if (text && text.length > TEXT_LIMIT) throw new Problem(400, 'That recipe is too long');
    }
    return [
      title, clean(body.description, 5000), body.servings ?? null, body.prep_minutes ?? null, body.cook_minutes ?? null,
      clean(body.source_url, 1000), body.original_text || null, body.notes?.trim() || null,
      null, // the old comma list of tags: recipe tags live in tag_links now
    ];
  }

  /** Stars and nutrition as a person sent them, checked. Left out (undefined) stays as it was; null clears. */
  function starsAndNutrition(body: RecipeInput): { rating: number | null | undefined; nutrition: string | null | undefined } {
    let rating: number | null | undefined = body.rating;
    if (rating !== undefined && rating !== null) {
      if (typeof rating !== 'number' || !Number.isFinite(rating) || rating < 0 || rating > 5 || rating * 2 !== Math.round(rating * 2)) {
        throw new Problem(400, 'Stars are from half a star to 5, in half steps');
      }
      if (rating === 0) rating = null;
    }
    const nutrition = body.nutrition === undefined ? undefined : clean(body.nutrition, 5000);
    return { rating, nutrition };
  }

  /** When a recipe was first kept, from a day or a stamp the person brought with it; null when it says none that is real. */
  function keptAt(given: string | null | undefined): string | null {
    const text = (given ?? '').trim();
    const found = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}:\d{2}))?/.exec(text);
    if (!found) return null;
    try { dayNumber(found[1]!); } catch { return null; }
    return `${found[1]}T${found[2] ?? '12:00:00'}+00:00`;
  }

  /** The foods a recipe's lines found, given the aisle a recipe file said, where a food has none yet. */
  async function aislesFrom(q: Queries, recipeId: number, list: { name: string; aisle: string; line?: string | null }[]) {
    if (list.length === 0) return;
    const rows = await q.all<{ ingredient_id: number; text: string }>(
      "SELECT ingredient_id, text FROM recipe_lines WHERE recipe_id = ? AND part = 'ingredients' AND ingredient_id IS NOT NULL", [recipeId]);
    const there = new Set(rows.map((row) => row.ingredient_id));
    // The line itself says which food is meant, however the amount in front of it was read; the name alone is the fallback.
    const plain = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();
    const byLine = new Map(rows.map((row) => [plain(row.text), row.ingredient_id]));
    for (const one of list) {
      const aisle = clean(one.aisle, 60);
      if (!aisle || !clean(one.name)) continue;
      const food = (one.line ? byLine.get(plain(one.line)) : undefined) ?? await findFood(q, named(one.name));
      if (food === null || !there.has(food)) continue;
      await q.run("UPDATE ingredients SET aisle = ? WHERE id = ? AND (aisle IS NULL OR TRIM(aisle) = '')", [aisle, food]);
    }
  }

  /** A recipe's tags, given as words: each is found by name, or made. Left out, they stay as they are. */
  async function tagsFrom(q: Queries, id: number, names: string[] | undefined) {
    if (names === undefined) return;
    await setByNames(q, owner, 'recipe', id, [...new Set(names.map((t) => cut(t.trim().toLowerCase(), 40)).filter(Boolean))].sort(), now());
  }

  async function createIn(q: Queries, body: RecipeInput, fromBookImport = false): Promise<number> {
    const values = recipeValues(body);
    if (fromBookImport) values[8] = BOOK_FLAG;
    const extra = starsAndNutrition(body);
    const prepSteps = (body.prep ?? []).map(tidyStep); // checked before anything is saved
    if (prepSteps.length > 20) throw new Problem(400, 'Keep it to 20 prep steps');
    await roomForOne(q);
    const made = await q.run(
      `INSERT INTO recipes (title, description, servings, prep_minutes, cook_minutes, source_url, original_text, notes, tags,
       owner_id, created_at, updated_at, rating, nutrition) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...values, owner, keptAt(body.added_on) ?? now(), now(), extra.rating ?? null, extra.nutrition ?? null]);
    await saveLines(q, made.lastId, splitLines(body.ingredients_text, 'ingredients'), splitLines(body.steps_text, 'steps'));
    await saveEquipment(q, made.lastId, body.equipment ?? []);
    await tagsFrom(q, made.lastId, body.tags);
    for (const [i, s] of prepSteps.entries()) {
      await q.run('INSERT INTO prep_steps (owner_id, recipe_id, words, rule, at_time, hours, remind, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [owner, made.lastId, s.words, s.rule, s.at ?? null, s.hours ?? null, s.remind === false ? 0 : 1, i]);
    }
    await aislesFrom(q, made.lastId, body.aisles ?? []);
    return made.lastId;
  }

  /** A picture Life Is can keep: a real JPEG, PNG or WebP (by its bytes, not its name), no larger than a thing's photo. */
  const picturable = (bytes: Uint8Array) => bytes.length <= MAX_THING_PHOTO && pictureType(bytes) !== null;

  async function keepPhoto(q: Queries, recipeId: number, bytes: Uint8Array) {
    await q.run(
      'INSERT INTO recipe_photos (recipe_id, type, bytes, added_at) VALUES (?, ?, ?, ?) ON CONFLICT(recipe_id) DO UPDATE SET type = excluded.type, bytes = excluded.bytes, added_at = excluded.added_at',
      [recipeId, pictureType(bytes)!, bytes, now()]);
  }

  // ==================== PANTRY ====================

  const PANTRY_PLACES = 'pantry_places_made';

  /** The person's place with this name inside `parent` (the same name in any case), made when `make` says so. */
  async function placeNamed(q: Queries, parent: number | null, name: string, make: boolean): Promise<number | null> {
    const there = (await q.all<{ id: number; name: string }>('SELECT id, name FROM places WHERE owner_id = ? AND parent_id IS ? ORDER BY id', [owner, parent]))
      .find((p) => p.name.trim().toLowerCase() === name.toLowerCase());
    if (there) return there.id;
    if (!make) return null;
    return (await q.run('INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (?, ?, ?, ?)', [owner, parent, name, now()])).lastId;
  }

  /** Kitchen > Fridge or Kitchen > Freezer: the id when it is there, or null (and made only when `make`). */
  async function kitchenSpot(q: Queries, which: 'Fridge' | 'Freezer', make: boolean): Promise<number | null> {
    const room = await placeNamed(q, null, 'Kitchen', make);
    return room === null ? null : placeNamed(q, room, which, make);
  }

  /**
   * The first time the pantry is used: Kitchen > Fridge and Kitchen > Freezer are made (an existing Kitchen is reused),
   * and food kept under the old "fridge" or "freezer" moves into them. The old location stays saved, and the other old
   * spots (cabinet, spices, elsewhere) get no place. It is noted once, so a place the person later removes stays removed.
   */
  async function firstPantryUse(q: Queries): Promise<void> {
    if (await q.get('SELECT 1 AS x FROM user_settings WHERE user_id = ? AND key = ?', [owner, PANTRY_PLACES])) return;
    const fridge = await kitchenSpot(q, 'Fridge', true);
    const freezer = await kitchenSpot(q, 'Freezer', true);
    await q.run("UPDATE pantry SET place_id = ? WHERE owner_id = ? AND location = 'fridge' AND place_id IS NULL", [fridge, owner]);
    await q.run("UPDATE pantry SET place_id = ? WHERE owner_id = ? AND location = 'freezer' AND place_id IS NULL", [freezer, owner]);
    await q.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO NOTHING', [owner, PANTRY_PLACES, '1']);
  }

  /** The parts of a food: its batch rows, or (never split) the one batch kept on the pantry row. A food with no amount has none. */
  async function draftsOf(q: Queries, row: PantryRow): Promise<Draft[]> {
    const parts = await q.all<Draft>('SELECT id, quantity, place_id, opened_on, expires_on, frozen_on, thawed_on FROM pantry_batches WHERE pantry_id = ? ORDER BY id', [row.id]);
    if (parts.length > 0 || row.quantity === null) return parts;
    return [{ id: 0, quantity: row.quantity, place_id: row.place_id, opened_on: row.opened_on, expires_on: row.expires_on, frozen_on: row.frozen_on, thawed_on: row.thawed_on }];
  }

  /**
   * Keep these as the parts of a food. Empty parts are dropped. With one part left, the food is one batch again:
   * its place and days go back on the pantry row. With two or more, the pantry row holds the total and the summary
   * (the biggest part's place, the soonest use-by day, the earliest frozen day). A part that already has a row here keeps that row
   * (its id and its day of creation), so another open page's batch id stays good; only the difference is added and removed.
   * The parts add up to exactly the total: `total` when given, else their sum, and any rounding left over goes on the last part.
   */
  async function writeBatches(tx: Queries, row: PantryRow, parts: Draft[], wanted?: number): Promise<void> {
    const kept = parts.filter((d) => d.quantity > 1e-9);
    for (const d of kept) d.quantity = rounded(d.quantity, 4);
    const before = await tx.all<{ id: number }>('SELECT id FROM pantry_batches WHERE pantry_id = ?', [row.id]);
    const existing = new Set(before.map((b) => b.id));
    const whole = kept.find((d) => d.id === 0);
    if (kept.length === 0) {
      await tx.run('UPDATE preserve_batches SET pantry_batch_id = -1 WHERE pantry_id = ? AND pantry_batch_id > 0', [row.id]);
      await tx.run('DELETE FROM pantry_batches WHERE pantry_id = ?', [row.id]);
      await tx.run('UPDATE pantry SET quantity = 0, updated_at = ? WHERE id = ?', [now(), row.id]);
      return;
    }
    const total = rounded(wanted !== undefined ? wanted : kept.reduce((sum, d) => sum + d.quantity, 0), 4);
    const rest = rounded(total - kept.reduce((sum, d) => sum + d.quantity, 0), 4);
    if (rest !== 0) {
      const last = [...kept].sort(useOrder)[kept.length - 1]!;
      const fixed = rounded(last.quantity + rest, 4);
      if (fixed > 1e-9) last.quantity = fixed;
      else { const big = [...kept].sort((a, b) => b.quantity - a.quantity)[0]!; big.quantity = rounded(big.quantity + rest, 4); }
    }
    const main = [...kept].sort((a, b) => b.quantity - a.quantity || a.id - b.id)[0]!;
    const opened = kept.every((d) => d.opened_on) ? earliest(kept.map((d) => d.opened_on)) : null;
    const staying = new Set<number>();
    if (kept.length > 1) {
      for (const d of [...kept].sort(useOrder)) {
        if (existing.has(d.id) && !staying.has(d.id)) {
          staying.add(d.id);
          await tx.run('UPDATE pantry_batches SET quantity = ?, place_id = ?, opened_on = ?, expires_on = ?, frozen_on = ?, thawed_on = ? WHERE id = ?',
            [d.quantity, d.place_id, d.opened_on, d.expires_on, d.frozen_on, d.thawed_on, d.id]);
        } else {
          const made = await tx.run('INSERT INTO pantry_batches (pantry_id, quantity, place_id, opened_on, expires_on, frozen_on, thawed_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [row.id, d.quantity, d.place_id, d.opened_on, d.expires_on, d.frozen_on, d.thawed_on, now()]);
          d.id = made.lastId;
          staying.add(d.id);
        }
      }
    }
    for (const id of existing) if (!staying.has(id)) await tx.run('DELETE FROM pantry_batches WHERE id = ?', [id]);
    // The jars logged under Canning and preserving keep pointing at their own part. A food that was whole is now split: its batch gets the part it was.
    if (whole && whole.id > 0) await tx.run('UPDATE preserve_batches SET pantry_batch_id = ? WHERE pantry_id = ? AND pantry_batch_id IS NULL', [whole.id, row.id]);
    // A part that went away has no jars left: its batch has no part (-1). The one part left of a food that is whole again is the whole food (no part id).
    for (const gone of before.filter((b) => !staying.has(b.id))) {
      await tx.run(`UPDATE preserve_batches SET pantry_batch_id = ${kept.length === 1 && kept[0]!.id === gone.id ? 'NULL' : '-1'} WHERE pantry_id = ? AND pantry_batch_id = ?`, [row.id, gone.id]);
    }
    await tx.run('UPDATE pantry SET quantity = ?, place_id = ?, expires_on = ?, frozen_on = ?, opened_on = ?, thawed_on = ?, updated_at = ? WHERE id = ?',
      [total, main.place_id, earliest(kept.map((d) => d.expires_on)), earliest(kept.map((d) => d.frozen_on)), kept.length > 1 ? opened : kept[0]!.opened_on,
        earliest(kept.map((d) => d.thawed_on)), now(), row.id]);
  }

  /** The part new groceries go to: one that is not frozen and not opened if there is one, else the part used last. */
  async function addTarget(q: Queries, row: PantryRow, parts: Draft[]): Promise<Draft> {
    const sorted = [...parts].sort(useOrder);
    const paths = placePaths(await q.all(`SELECT id, parent_id, name, note FROM places WHERE ${mine('owner_id')}`));
    const frozen = (d: Draft) => (d.place_id !== null ? isFreezerPath(paths.get(d.place_id)) : row.location === 'freezer');
    const plain = sorted.filter((d) => !d.opened_on && !frozen(d));
    return plain.length > 0 ? plain[plain.length - 1]! : sorted[sorted.length - 1]!;
  }

  /**
   * The amount of a food changed to `total` (it was used, bought or set). When it is split, the parts follow: less comes off the
   * opened ones first, then the soonest use-by; more goes on the part new groceries go to (`first`: the part used first, to put back
   * what was taken). A food that was never split needs nothing here. Gives the id of the part that got more, or null.
   */
  async function reshape(tx: Queries, id: number, total: number, adding: 'last' | 'first' = 'last'): Promise<number | null> {
    const row = await tx.get<PantryRow>('SELECT * FROM pantry WHERE id = ?', [id]);
    if (!row) return null;
    const parts = (await draftsOf(tx, row)).sort(useOrder);
    if (parts.length < 2 || parts[0]!.id === 0) return null;
    let diff = rounded(total - parts.reduce((sum, d) => sum + d.quantity, 0), 4);
    let got: number | null = null;
    if (diff > 0) {
      const at = adding === 'first' ? parts[0]! : await addTarget(tx, row, parts);
      at.quantity = rounded(at.quantity + diff, 4);
      got = at.id;
    } else {
      for (const d of parts) {
        const take = Math.min(d.quantity, -diff);
        d.quantity = rounded(d.quantity - take, 4);
        diff = rounded(diff + take, 4);
        if (diff >= 0) break;
      }
    }
    await writeBatches(tx, row, parts, total);
    return got;
  }

  async function pantryRows(q: Queries): Promise<PantryItem[]> {
    const day = dayNumber(today());
    const snapIsOn = await snapOn(q);
    const rows = await q.all<PantryRow>(
      `SELECT p.*, i.name, i.aisle, i.needs_name, i.snap AS snap_fix FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id
       WHERE ${mine('p.owner_id')} ORDER BY i.name COLLATE NOCASE`);
    const parts = new Map<number, Draft[]>();
    for (const d of await q.all<Draft & { pantry_id: number }>(
      `SELECT b.* FROM pantry_batches b JOIN pantry p ON p.id = b.pantry_id WHERE ${mine('p.owner_id')} ORDER BY b.id`)) {
      parts.set(d.pantry_id, [...(parts.get(d.pantry_id) ?? []), d]);
    }
    const paths = rows.some((r) => r.place_id !== null) || parts.size > 0
      ? placePaths(await q.all(`SELECT id, parent_id, name, note FROM places WHERE ${mine('owner_id')}`))
      : new Map<number, string>();
    return rows.map((row) => {
      const place = row.place_id !== null ? paths.get(row.place_id) ?? null : null;
      const here = (placeId: number | null) => (placeId !== null ? isFreezerPath(paths.get(placeId)) : row.location === 'freezer');
      const own = parts.get(row.id)?.sort(useOrder);
      const list: Draft[] = own ?? [{ id: 0, quantity: row.quantity ?? 0, place_id: row.place_id, opened_on: row.opened_on, expires_on: row.expires_on, frozen_on: row.frozen_on, thawed_on: row.thawed_on }];
      const batches: PantryBatch[] = list.map((d) => ({
        id: d.id, quantity: own || row.quantity !== null ? d.quantity : null,
        amount: own || row.quantity !== null ? shown(d.quantity, row.unit, Boolean(row.about)) : 'some',
        place_id: d.place_id, place: d.place_id !== null ? paths.get(d.place_id) ?? null : null, in_freezer: here(d.place_id),
        opened_on: d.opened_on, expires_on: d.expires_on, days_left: d.expires_on ? dayNumber(d.expires_on) - day : null,
        frozen_on: d.frozen_on, thawed_on: d.thawed_on,
      }));
      return {
        ...row,
        needs_name: Boolean(row.needs_name),
        snap: snapIsOn ? snapOf(row.snap_fix, row.name, row.aisle) : null,
        snap_fix: snapIsOn && (row.snap_fix === 'yes' || row.snap_fix === 'no') ? row.snap_fix : null,
        place,
        about: Boolean(row.about),
        low: row.low_at !== null && row.quantity !== null && row.quantity <= row.low_at,
        days_left: row.expires_on ? dayNumber(row.expires_on) - day : null,
        amount: row.quantity !== null ? shown(row.quantity, row.unit, Boolean(row.about)) : 'some',
        in_freezer: batches.some((b) => b.in_freezer && (b.quantity ?? 1) > 0),
        thaw_days: thawUseByDays(row.name, row.quantity, row.unit),
        open_days: openedUseByDays(row.name),
        batches,
        split: own !== undefined,
      };
    });
  }

  /** One food and the batch an action is about (`batch_id` left out: the food's only batch, or its first). */
  async function oneBatch(tx: Queries, id: number, batchId?: number | null): Promise<{ row: PantryRow; parts: Draft[]; at: Draft; name: string; unknown: boolean }> {
    const row = await tx.get<PantryRow & { name: string }>(`SELECT p.*, i.name FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id WHERE p.id = ? AND ${mine('p.owner_id')}`, [id]);
    if (!row) throw new Problem(404, "That isn't in your pantry anymore.");
    // Food with no amount ("some") is one batch of an unknown size: it can be moved and opened, not split.
    const unknown = row.quantity === null;
    const parts = unknown ? [{ id: 0, quantity: 1, place_id: row.place_id, opened_on: row.opened_on, expires_on: row.expires_on, frozen_on: row.frozen_on, thawed_on: row.thawed_on }] : await draftsOf(tx, row);
    if (parts.length > 1 && (batchId == null || batchId === 0)) throw new Problem(400, 'Pick which batch.');
    const at = batchId != null && batchId !== 0 ? parts.find((d) => d.id === batchId) : parts[0];
    if (!at) throw new Problem(404, "That batch isn't there anymore.");
    return { row, parts, at, name: row.name, unknown };
  }

  /** Write the parts back. Food with no amount has one batch, whose place and days are kept on the pantry row. */
  async function finish(tx: Queries, row: PantryRow, parts: Draft[], unknown: boolean): Promise<void> {
    if (!unknown) return writeBatches(tx, row, parts);
    const d = parts[0]!;
    await tx.run('UPDATE pantry SET place_id = ?, expires_on = ?, frozen_on = ?, opened_on = ?, thawed_on = ?, updated_at = ? WHERE id = ?', [d.place_id, d.expires_on, d.frozen_on, d.opened_on, d.thawed_on, now(), row.id]);
  }

  /** A new part cut off a batch. With `keep`, it stays in the list of parts to be added; otherwise it only comes out of the batch's amount for the caller to place. */
  function pieceOff(at: Draft, quantity: number, keep: boolean): Draft {
    if (!(quantity > 0 && quantity < at.quantity - 1e-9)) throw new Problem(400, 'Pick an amount smaller than what is in that batch.');
    if (keep) at.quantity = rounded(at.quantity - quantity, 4);
    return { ...at, id: -1, quantity: rounded(quantity, 4) };
  }

  /** The household's places that are a fridge (any part of the path says so), for moving food out of a freezer. */
  async function fridgePlaces(q: Queries): Promise<{ id: number; path: string }[]> {
    const paths = placePaths(await q.all(`SELECT id, parent_id, name, note FROM places WHERE ${mine('owner_id')}`));
    return [...paths.entries()].filter(([, path]) => isFridgePath(path)).map(([id, path]) => ({ id, path })).sort((a, b) => a.path.localeCompare(b.path));
  }

  /** The one pantry row for an ingredient: the person's own first, else another adult's in the household. */
  function pantryRow(q: Queries, ingredient: number): Promise<PantryRow | undefined> {
    return q.get<PantryRow>(`SELECT * FROM pantry WHERE ${mine()} AND ingredient_id = ? ORDER BY owner_id = ? DESC, id LIMIT 1`, [ingredient, owner]);
  }

  /**
   * Put something away: add it to what's there, in the pantry's own unit when the two compare. A cup can be added to
   * pounds when the food has a measure for it (foodMeasures.ts); the amount is then marked "about".
   */
  async function addToPantry(q: Queries, ingredient: number, quantity: number | null, unitName: string | null): Promise<number | null> {
    const row = await pantryRow(q, ingredient);
    const unit = units.canonical(unitName);
    if (!row) {
      await q.run('INSERT INTO pantry (owner_id, ingredient_id, quantity, unit, updated_at) VALUES (?, ?, ?, ?, ?)',
        [owner, ingredient, quantity, unit, now()]);
      return null;
    }
    let next: [number | null, string | null, number];
    if (quantity === null) {
      next = [row.quantity, row.unit, row.about]; // bought "some": what's known stays
    } else if (row.quantity === null) {
      next = [quantity, unit, 0]; // had "some", now at least this much
    } else {
      const same = sameAmount(quantity, unit, row.unit, await measuresOf(q, ingredient));
      next = same !== null ? [row.quantity + same.quantity, row.unit, row.about || same.about ? 1 : 0] : [quantity, unit, 0];
    }
    await q.run('UPDATE pantry SET quantity = ?, unit = ?, about = ?, updated_at = ? WHERE id = ?', [...next, now(), row.id]);
    if (next[0] !== null && next[1] === row.unit) return reshape(q, row.id, next[0]);
    await q.run('DELETE FROM pantry_batches WHERE pantry_id = ?', [row.id]);
    return null;
  }

  /**
   * Use something up. Says what came out, in the pantry's own unit, or null when the pantry didn't know enough to
   * take it away (no amount, or a unit nothing compares with this one).
   */
  async function takeFromPantry(q: Queries, ingredient: number, quantity: number | null, unit: string | null, exactOnly = false): Promise<{ quantity: number; unit: string | null; was: number; was_about: boolean } | null> {
    const row = await pantryRow(q, ingredient);
    if (!row || quantity === null || row.quantity === null) return null;
    const same = sameAmount(quantity, unit, row.unit, exactOnly ? [] : await measuresOf(q, ingredient));
    if (same === null) return null;
    const left = Math.max(0, rounded(row.quantity - same.quantity, 4));
    // Nothing left is exact, however it was worked out.
    await q.run('UPDATE pantry SET quantity = ?, about = ?, updated_at = ? WHERE id = ?', [left, left > 0 && (row.about || same.about) ? 1 : 0, now(), row.id]);
    await reshape(q, row.id, left);
    return { quantity: Math.min(same.quantity, row.quantity), unit: row.unit, was: row.quantity, was_about: Boolean(row.about) };
  }

  /**
   * Put more of a food in the pantry, with its place and use-by day. A food kept at 0 (used up, the row stays) is new again,
   * so a day left from before does not hold the new food to it when `renew` says so.
   */
  async function putAmount(tx: Queries, body: { name: string; quantity?: number | null; unit?: string | null; place_id?: number | null; expires_on?: string | null }, renew = false): Promise<{ item: PantryItem; was_new: boolean; placed: boolean; dated: 'set' | 'kept' | null }> {
    const ingredient = await ingredientId(tx, body.name, 'said');
    if (!ingredient) throw new Problem(400, 'Say what it is');
    const before = (await pantryRows(tx)).find((p) => p.ingredient_id === ingredient);
    const was_new = !before || (renew && before.quantity === 0);
    if (before && renew && before.quantity === 0) {
      await tx.run('UPDATE preserve_batches SET pantry_batch_id = -1 WHERE pantry_id = ? AND (pantry_batch_id IS NULL OR pantry_batch_id > 0)', [before.id]);
      await tx.run('DELETE FROM pantry_batches WHERE pantry_id = ?', [before.id]);
      await tx.run('UPDATE pantry SET expires_on = NULL, place_id = NULL, frozen_on = NULL, opened_on = NULL, thawed_on = NULL WHERE id = ?', [before.id]);
    }
    const got = await addToPantry(tx, ingredient, body.quantity ?? null, body.quantity != null ? body.unit ?? null : null);
    // One part takes the new food: for a split food the part new groceries go to (reshape chose it), else the only batch.
    // The place and the use-by day both go on that part.
    const row = (await pantryRow(tx, ingredient))!;
    const split = (await draftsOf(tx, row)).filter((d) => d.id > 0);
    const target: Draft | undefined = got !== null ? split.find((d) => d.id === got) : split.length > 1 ? await addTarget(tx, row, split) : undefined;
    const at = target ?? { id: 0, quantity: row.quantity ?? 0, place_id: row.place_id, opened_on: row.opened_on, expires_on: row.expires_on, frozen_on: row.frozen_on, thawed_on: row.thawed_on };
    // The place is for food that is new, or whose part had none. Food already kept somewhere stays where it is.
    const placed = body.place_id != null && (was_new || (at.place_id === null && !row.location));
    if (placed) at.place_id = body.place_id!;
    // The use-by day is set on new food or a part with none. A part that already has one keeps the earlier of the two (more food is not a new batch).
    let dated: 'set' | 'kept' | null = null;
    if (body.expires_on) {
      if (was_new || !at.expires_on) { at.expires_on = body.expires_on; dated = 'set'; }
      else { if (body.expires_on < at.expires_on) at.expires_on = body.expires_on; dated = 'kept'; }
    }
    if (placed || dated) {
      if (target) await writeBatches(tx, row, split);
      else await tx.run('UPDATE pantry SET place_id = ?, expires_on = ?, updated_at = ? WHERE id = ?', [at.place_id, at.expires_on, now(), row.id]);
    }
    return { item: (await pantryRows(tx)).find((p) => p.ingredient_id === ingredient)!, was_new, placed, dated };
  }

  /** Moving some or all of one batch to another place, inside the caller's transaction (see `moveBatch`). */
  async function moveBatchTx(tx: Queries, id: number, body: { batch_id?: number | null; quantity?: number | null; place_id: number }): Promise<PantryItem> {
      const { row, parts, at, name, unknown } = await oneBatch(tx, id, body.batch_id);
      const places = placePaths(await tx.all(`SELECT id, parent_id, name, note FROM places WHERE ${mine('owner_id')}`));
      const dest = places.get(body.place_id);
      if (dest === undefined) throw new Problem(404, "That place isn't one of yours.");
      const fromFreezer = at.place_id !== null ? isFreezerPath(places.get(at.place_id)) : row.location === 'freezer';
      if (body.place_id === at.place_id && fromFreezer === isFreezerPath(dest)) throw new Problem(400, 'It is already there.');
      const whole = unknown || body.quantity == null || body.quantity >= at.quantity - 1e-9;
      const moving = whole ? at : pieceOff(at, body.quantity!, false);
      if (!whole) at.quantity = rounded(at.quantity - moving.quantity, 4);
      else parts.splice(parts.indexOf(at), 1);
      const toFreezer = isFreezerPath(dest);
      const was = { thawed_on: moving.thawed_on };
      moving.place_id = body.place_id;
      if (toFreezer && !fromFreezer) { moving.frozen_on = today(); moving.thawed_on = null; }
      else if (fromFreezer && !toFreezer) {
        moving.thawed_on = today();
        const days = isFridgePath(dest) ? thawUseByDays(name, moving.quantity, row.unit) : null;
        if (days !== null) moving.expires_on = addDays(today(), days);
      }
      // Back into a freezer: a use-by day that came from the thaw no longer holds.
      if (toFreezer && !fromFreezer && was.thawed_on && thawUseByDays(name, moving.quantity, row.unit) !== null) moving.expires_on = null;
      const same = parts.find((d) => d !== moving && sameDays(d, moving));
      if (same) same.quantity = rounded(same.quantity + moving.quantity, 4); else parts.push(moving);
      // The older spot only goes when no part is left that it still describes.
      if ((row.location === 'fridge' || row.location === 'freezer') && parts.every((d) => d.place_id !== null)) await tx.run('UPDATE pantry SET location = NULL WHERE id = ?', [id]);
      await finish(tx, row, parts, unknown);
      return (await pantryRows(tx)).find((p) => p.id === id)!;
  }

  /**
   * After more of a food went in, put what went in at this place: a new food wholly, else only the amount that was added, as its own
   * batch there (or onto the batch already there). `before` is the food's parts and total from before the add.
   */
  async function placeAdded(tx: Queries, ingredient: number, before: { parts: Draft[]; total: number | null; wasNew: boolean }, placeId: number): Promise<void> {
    const row = await pantryRow(tx, ingredient);
    if (!row) return;
    if (before.wasNew || row.quantity === null) {
      // New food goes wholly here. Food with no amount ("some") has no part to split off, so it is all moved here.
      await moveBatchTx(tx, row.id, { place_id: placeId }).catch((err) => { if (!(err instanceof Problem && err.status === 400)) throw err; });
      return;
    }
    const added = rounded(row.quantity - (before.total ?? 0), 4);
    if (!(added > 1e-9)) return;
    const after = await draftsOf(tx, row);
    const was = new Map(before.parts.map((d) => [d.id, d.quantity]));
    const grown = after.find((d) => d.quantity > (was.get(d.id) ?? 0) + 1e-9) ?? after[0];
    if (!grown || grown.place_id === placeId) return;
    const whole = grown.quantity - added <= 1e-9;
    await moveBatchTx(tx, row.id, { batch_id: grown.id || null, quantity: whole ? null : added, place_id: placeId }).catch((err) => { if (!(err instanceof Problem && err.status === 400)) throw err; });
  }

  // ==================== THE WEEK'S MEALS ====================

  /** The time of day a planned meal sorts by when it has no name of its own: the built-in meal's usual time. */
  const USUAL_TIME_SQL = `CASE m.meal WHEN 'breakfast' THEN '${EAT_DEFAULTS.breakfast}' WHEN 'lunch' THEN '${EAT_DEFAULTS.lunch}' WHEN 'snack' THEN '${EAT_DEFAULTS.snack}' ELSE '${EAT_DEFAULTS.dinner}' END`;

  /** The week's meals from one day to another: by day, then by time of day (a meal name's own time, else the built-in meal's), "any time" last. */
  async function planRows(q: Queries, start: string, end: string): Promise<PlannedMeal[]> {
    const rows = await q.all<Omit<PlannedMeal, 'any_time' | 'leftover'> & { any_time: number; leftover: number }>(
      `SELECT m.*, r.title AS recipe_title, r.servings AS recipe_servings, n.name AS meal_name FROM meal_plan m
       LEFT JOIN recipes r ON r.id = m.recipe_id LEFT JOIN meal_names n ON n.id = m.meal_name_id
       WHERE ${mine('m.owner_id')} AND m.day >= ? AND m.day <= ?
       ORDER BY m.day, m.any_time, COALESCE(n.eat_time, ${USUAL_TIME_SQL}), m.id`,
      [start, end]);
    return rows.map((row) => ({ ...row, any_time: Boolean(row.any_time), leftover: Boolean(row.leftover), meal_name: row.meal_name ?? null }));
  }

  // ---------- meal names ----------

  /** The four built-in meals with their usual times, then the person's own names in the order they keep them. */
  async function mealNamesOf(q: Queries): Promise<MealName[]> {
    const built: MealName[] = MEALS.map((meal, i) => ({ id: null, name: meal.charAt(0).toUpperCase() + meal.slice(1), builtin: true, meal: meal as Meal, eat_time: EAT_DEFAULTS[meal as Meal], sort_order: i }));
    const own = await q.all<{ id: number; name: string; eat_time: string | null }>(
      `SELECT id, name, eat_time FROM meal_names WHERE ${mine()} ORDER BY owner_id = ? DESC, sort_order, id`, [owner]);
    return [...built, ...own.map((row, i) => ({ id: row.id, name: row.name, builtin: false, meal: nearestMeal(row.eat_time), eat_time: row.eat_time ?? EAT_DEFAULTS.dinner, sort_order: built.length + i }))];
  }

  const timeChecked = (given: string | null | undefined): string => {
    const time = (given ?? '').trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Problem(400, 'Pick a time of day, like 14:00');
    return time;
  };

  /** A meal name as typed, checked: a name of its own that is not one of the four built-in meals. */
  function mealNameChecked(given: string | null | undefined): { name: string; key: string } {
    const name = clean(given, 40);
    if (!name) throw new Problem(400, 'Give the meal a name');
    if (builtInMeal(name)) throw new Problem(409, 'That is already one of your meals');
    return { name, key: labelKey(name) };
  }

  /** Where a meal sits: one of the four built-in meals, one of the person's own names (and the built-in meal nearest its time), or no time at all. */
  async function whereOf(q: Queries, given: { meal?: string | null; meal_name_id?: number | null; any_time?: boolean | null }): Promise<{ meal: Meal; meal_name_id: number | null; any_time: boolean }> {
    if (given.any_time) return { meal: 'dinner', meal_name_id: null, any_time: true };
    if (given.meal_name_id != null) {
      const row = await q.get<{ id: number; eat_time: string | null }>(`SELECT id, eat_time FROM meal_names WHERE id = ? AND ${mine()}`, [given.meal_name_id]);
      if (!row) throw new Problem(404, "That meal name isn't here anymore. It may have been deleted.");
      return { meal: nearestMeal(row.eat_time), meal_name_id: row.id, any_time: false };
    }
    const meal = given.meal ?? 'dinner';
    if (!MEALS.includes(meal)) throw new Problem(400, 'Pick one: breakfast, lunch, dinner or a snack.');
    return { meal: meal as Meal, meal_name_id: null, any_time: false };
  }

  async function insertMeal(q: Queries, item: MealCopy) {
    await q.run(
      `INSERT INTO meal_plan (owner_id, day, meal, recipe_id, title, servings, cooked_on, meal_name_id, any_time, leftover, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [owner, item.day, item.meal, item.recipe_id, item.recipe_id === null ? clean(item.title, 200) : null, item.servings, item.cooked_on ?? null,
        item.any_time ? null : item.meal_name_id ?? null, item.any_time ? 1 : 0, item.leftover ? 1 : 0, clean(item.note, 500), now()]);
  }

  const factorOf = (meal: { servings: number | null; recipe_servings: number | null }) =>
    meal.servings && meal.recipe_servings ? meal.servings / meal.recipe_servings : 1;

  /** What a recipe uses, for the servings planned: each understood ingredient line, in the recipe's order. */
  async function neededLines(q: Queries, recipeId: number, factor: number, cooking = false) {
    const rows = await q.all<{ ingredient_id: number; quantity: number | null; unit: string | null; text: string }>(
      `SELECT ingredient_id, quantity, unit, text FROM recipe_lines WHERE recipe_id = ? AND part = 'ingredients'
       AND is_heading = 0 AND ingredient_id IS NOT NULL ORDER BY sort_order, id`, [recipeId]);
    const out = [];
    for (const line of rows) {
      let id = line.ingredient_id;
      // Cooking a line with choices uses the one that is in the pantry (the first one that is, else the first choice).
      if (cooking && readChoices(line.text)) {
        for (const one of await choicesOf(q, line)) {
          if (one.id !== null && await onHand(q, one.id)) { id = one.id; break; }
        }
      }
      out.push({ ...line, ingredient_id: id, quantity: line.quantity !== null ? line.quantity * factor : null });
    }
    return out;
  }

  /** Whether the pantry has some of a food: an amount above 0, or "some". */
  async function onHand(q: Queries, ingredient: number): Promise<boolean> {
    const row = await pantryRow(q, ingredient);
    return Boolean(row) && (row!.quantity === null || row!.quantity > 0);
  }

  /** Every food a line will do with, in the order written: the first choice, then the others (null for one that is not a known food yet). */
  async function choicesOf(q: Queries, line: { ingredient_id: number | null; text: string }): Promise<{ id: number | null; said: string }[]> {
    const read = readIngredient(line.text);
    const out: { id: number | null; said: string }[] = [{ id: line.ingredient_id, said: read.food.said }];
    for (const one of read.or) out.push({ id: await findFood(q, one), said: one.said });
    return out;
  }

  type Slot = { unit: string | null; total: number; about: boolean };
  /**
   * Amounts of one food added up. Each kind of unit is kept apart (weight, volume, a unit of its own, a count)
   * unless the food's measures say how they compare. `some` is true when a line gave no amount ("to taste").
   */
  function addUp(amounts: { quantity: number | null; unit: string | null }[], measures: Measure[]): { slots: Slot[]; some: boolean } {
    const slots: Slot[] = [];
    let some = false;
    for (const one of amounts) {
      if (one.quantity === null) { some = true; continue; }
      const unit = units.canonical(one.unit);
      let placed = false;
      for (const slot of slots) {
        const same = sameAmount(one.quantity, unit, slot.unit, measures);
        if (!same) continue;
        slot.total += same.quantity;
        slot.about ||= same.about;
        placed = true;
        break;
      }
      if (!placed) slots.push({ unit, total: one.quantity, about: false });
    }
    return { slots, some };
  }

  // ==================== THE GROCERY LIST ====================

  /** Whether a line of the look goes on the list when the person changes nothing. */
  const goesOnList = (line: PlanNeed) => line.group === 'buy' || (line.group === 'unsure' && line.why !== 'some');

  /**
   * What the meals planned between start and end need, set against the pantry.
   *
   * For each ingredient the amounts are added up by kind (weight, volume, a unit of its own, or a count), and
   * across kinds where the food has a measure (a cup of flour is about 120 g). The pantry's amount is taken off
   * where it compares. Every food the week needs gets a line that says where it stands:
   * - buy: not in the pantry, none left, or not enough (then only what is missing).
   * - have: the pantry covers it; or it is something always in the house; or it is never bought (water).
   * - unsure: the pantry has "some" with no amount; or its amount is in units nothing compares; or the pantry
   *   has something that may be the same food under another name.
   * `buy` and `check` are the same answer the short way: what goes on the list when the person changes nothing,
   * and the foods the pantry has "some" of, which are left off the list but named, so the cupboard gets a look.
   */
  async function shoppingNeeds(q: Queries, start: string, end: string, only?: number): Promise<{ lines: PlanNeed[]; buy: Buy[]; check: string[] }> {
    type Asked = { quantity: number | null; unit: string | null; recipe: string; said: string; shopper: string[]; or: string[] };
    const asked = new Map<number, Asked[]>();
    const pantry = (await pantryRows(q)).sort((a, b) => Number(b.owner_id === owner) - Number(a.owner_id === owner) || a.id - b.id);
    const kept = (id: number | null) => id !== null && pantry.some((p) => p.ingredient_id === id && (p.quantity === null || p.quantity > 0));
    // Lines with choices where one of the choices is already in the pantry: the pantry covers them, whatever the amount.
    const covered = new Map<number, Asked[]>();
    for (const meal of await planRows(q, start, end)) {
      if (!meal.recipe_id || meal.cooked_on || (only !== undefined && meal.id !== only)) continue;
      for (const line of await neededLines(q, meal.recipe_id, factorOf(meal))) {
        const read = readIngredient(line.text);
        const entry: Asked = { quantity: line.quantity, unit: line.unit, recipe: meal.recipe_title ?? '', said: read.food.said, shopper: forShopper(read.describing), or: [] };
        if (read.or.length > 0) {
          const choices = await choicesOf(q, line);
          const have = choices.find((one) => kept(one.id));
          if (have) {
            const list = covered.get(have.id!) ?? [];
            list.push(entry);
            covered.set(have.id!, list);
            continue;
          }
          entry.or = choices.slice(1).map((one) => one.said);
        }
        const list = asked.get(line.ingredient_id) ?? [];
        list.push(entry);
        asked.set(line.ingredient_id, list);
      }
    }
    const foods = new Map((await q.all<{ id: number; name: string; key: string; aisle: string | null; never_buy: number; staple: number }>(
      `SELECT id, name, key, aisle, never_buy, staple FROM ingredients WHERE ${mine()}`)).map((food) => [food.id, food]));
    const apart = await apartPairs(q);
    const lines: PlanNeed[] = [];
    for (const [id, list] of asked) {
      const food = foods.get(id);
      if (!food) continue;
      const have = pantry.find((p) => p.ingredient_id === id) ?? null;
      const measures = await measuresOf(q, id);
      const { slots } = addUp(list, measures);
      const recipes = [...new Set(list.map((one) => one.recipe).filter(Boolean))];
      // What the lines call it, when that says more than the food's own name: "red onion" for onion, "large" for eggs.
      const ownKeys = sameFoodKeys(foodKey(food.name));
      const words: string[] = [];
      for (const one of list) {
        for (const word of ownKeys.includes(foodKey(one.said)) ? one.shopper : [one.said.toLowerCase()]) if (!words.includes(word)) words.push(word);
      }
      const wording = words.slice(0, 4).join(', ') || null;
      const orWords = [...new Set(list.flatMap((one) => one.or))];
      const orText = orWords.length > 0 ? `or ${orWords.join(' or ')}` : null;
      const make = (slot: Slot | null, group: PlanNeed['group'], why: PlanNeed['why'], quantity: number | null, about: boolean, extra: string | null = null): PlanNeed => {
        const unit = quantity !== null && slot ? slot.unit : null;
        return {
          ingredient_id: id, name: food.name, aisle: food.aisle,
          need: slot ? shown(rounded(slot.total, 3), slot.unit, slot.about) : 'some',
          have: have ? have.amount : null,
          quantity, unit, amount: quantity !== null ? shown(quantity, unit, about) : '',
          note: [wording, orText, extra].filter(Boolean).join('; ') || null,
          about, group, why, recipes, maybe: null,
        };
      };
      for (const slot of slots.length > 0 ? slots : [null]) {
        const all = slot ? rounded(slot.total, 3) : null;
        const loose = slot?.about ?? false;
        let line: PlanNeed;
        if (food.never_buy) line = make(slot, 'have', 'never', all, loose);
        else if (!have) line = make(slot, food.staple ? 'have' : 'buy', food.staple ? 'staple' : 'not_kept', all, loose);
        else if (have.quantity === null) line = make(slot, food.staple ? 'have' : 'unsure', food.staple ? 'staple' : 'some', all, loose);
        else if (food.staple && have.quantity > 0) line = make(slot, 'have', 'staple', all, loose);
        else if (!slot) line = have.quantity > 0 ? make(null, 'have', 'enough', null, false) : make(null, 'buy', 'out', null, false);
        else {
          const got = sameAmount(have.quantity, have.unit, slot.unit, measures);
          if (got) {
            const about = slot.about || got.about || have.about;
            const missing = slot.total - got.quantity;
            if (missing <= 1e-9) line = make(slot, 'have', 'enough', all, about);
            else line = make(slot, 'buy', have.quantity > 0 ? 'short' : 'out', about ? roundUpAbout(missing) : rounded(missing, 3), about);
          } else if (have.quantity > 0) {
            line = make(slot, 'unsure', 'units', all, loose, `you have ${units.nice(have.quantity)}${have.unit ? ' ' + have.unit : ''}, in other units`);
          } else {
            line = make(slot, 'buy', 'out', all, loose);
          }
        }
        // Not in the pantry under this name: is something there that may be the same food? Then ask, and buy unless told.
        if (line.group === 'buy' && line.why !== 'short') {
          const near = pantry.find((p) => p.ingredient_id !== id && (p.quantity === null || p.quantity > 0) && alike(food.name, p.name) !== null
            && !apart(food, { id: p.ingredient_id, key: foods.get(p.ingredient_id)?.key ?? '' }));
          if (near) line = { ...line, group: 'unsure', why: 'maybe', maybe: { ingredient_id: near.ingredient_id, name: near.name, have: near.amount } };
        }
        lines.push(line);
      }
    }
    // A line with choices that the pantry covers is shown as had, under the choice that is in the pantry (unless that food has a line already).
    for (const [id, list] of covered) {
      const food = foods.get(id);
      const have = pantry.find((p) => p.ingredient_id === id);
      if (!food || !have || asked.has(id)) continue;
      const { slots } = addUp(list, await measuresOf(q, id));
      lines.push({
        ingredient_id: id, name: food.name, aisle: food.aisle, need: slots.length > 0 ? slots.map((slot) => shown(rounded(slot.total, 3), slot.unit, slot.about)).join(' and ') : 'some',
        have: have.amount, quantity: null, unit: null, amount: '', note: 'one of the choices on a line', about: false, group: 'have', why: 'enough',
        recipes: [...new Set(list.map((one) => one.recipe).filter(Boolean))], maybe: null,
      });
    }
    lines.sort((a, b) => inOrder((a.aisle || '~').toLowerCase(), (b.aisle || '~').toLowerCase()) || inOrder(a.name.toLowerCase(), b.name.toLowerCase()));
    const buy: Buy[] = lines.filter(goesOnList).map((line) => ({ ingredient_id: line.ingredient_id, label: line.name, aisle: line.aisle, quantity: line.quantity, unit: line.unit, note: line.note }));
    const check = [...new Set(lines.filter((line) => line.why === 'some').map((line) => line.name))].sort((a, b) => inOrder(a.toLowerCase(), b.toLowerCase()));
    return { lines, buy, check };
  }

  /** What the pantry has of a food, as it keeps it ("2 cups", "some"), or null when it has none worth saying (used up, past its day, or low, which means more is wanted). */
  function haveAmount(pantry: PantryItem[], ingredient: number): string | null {
    const item = pantry.filter((p) => p.ingredient_id === ingredient).sort((a, b) => Number(b.owner_id === owner) - Number(a.owner_id === owner))[0];
    if (!item || item.low) return null;
    if (item.split) {
      const fresh = item.batches.filter((b) => (b.days_left === null || b.days_left >= 0) && (b.quantity ?? 0) > 0);
      if (fresh.length === 0 || item.quantity === null) return null;
      return shown(rounded(fresh.reduce((n, b) => n + (b.quantity ?? 0), 0), 3), item.unit, item.about);
    }
    if (item.days_left !== null && item.days_left < 0) return null;
    if (item.quantity !== null && !(item.quantity > 0)) return null;
    return item.quantity === null ? 'some' : item.amount;
  }

  async function groceryRows(q: Queries): Promise<GroceryItem[]> {
    const rows = await q.all<GroceryRow>(
      `SELECT g.*, i.aisle FROM grocery g LEFT JOIN ingredients i ON i.id = g.ingredient_id
       WHERE ${mine('g.owner_id')} ORDER BY g.done, COALESCE(i.aisle, '~') COLLATE NOCASE, g.label COLLATE NOCASE, g.id`);
    const kept = await coldFoods(q, reach, [...new Set(rows.map((row) => row.ingredient_id).filter((id): id is number => id !== null))]);
    const coldOf = (row: GroceryRow): GroceryItem['cold'] => (row.ingredient_id !== null && kept.has(row.ingredient_id) ? kept.get(row.ingredient_id)! : coldOfAisle(row.aisle));
    return rows.map((row) => ({ ...row, done: Boolean(row.done), from_plan: Boolean(row.from_plan), amount: units.amount(row.quantity, row.unit), cold: coldOf(row) }));
  }

  /** One typed grocery line, read: "2 lb chicken thighs" is an amount, a unit and a name, as in a recipe. */
  function groceryLine(body: { label: string; quantity?: number | null; unit?: string | null }) {
    const text = clean(body.label, 200);
    if (!text) throw new Problem(400, 'Say what to buy');
    // The label is the food as it was typed ("large eggs"); what it is linked to is the food itself (eggs).
    const read = readLine(text);
    const name = read.said || text;
    return {
      name, note: read.other, food: { said: name, name: read.name || name } as Named,
      quantity: body.quantity ?? read.quantity,
      unit: body.unit ? units.canonical(body.unit) : read.unit,
    };
  }

  /** Put one read line on the list: the one place a grocery line is made. */
  async function putOnList(q: Queries, line: ReturnType<typeof groceryLine>, ingredient: number | null): Promise<number> {
    return (await q.run('INSERT INTO grocery (owner_id, ingredient_id, label, quantity, unit, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [owner, ingredient, cut(line.name, 200), line.quantity, line.unit, line.note, now()])).lastId;
  }

  /**
   * The planned meals that need each food: meals with a recipe, not cooked yet, from a couple of days ago to five weeks
   * ahead, by food. Each food's meals come soonest first. Only the same food counts, as the week's list counts it.
   */
  async function mealFoods(q: Queries): Promise<Map<number, MealNeed[]>> {
    const out = new Map<number, MealNeed[]>();
    const from = addDays(today(), -NEEDS_BACK_DAYS);
    for (const meal of await planRows(q, from, addDays(today(), NEEDS_AHEAD_DAYS))) {
      if (!meal.recipe_id || meal.cooked_on) continue;
      const title = meal.title ?? meal.recipe_title ?? '';
      for (const line of await neededLines(q, meal.recipe_id, 1)) {
        const list = out.get(line.ingredient_id) ?? out.set(line.ingredient_id, []).get(line.ingredient_id)!;
        if (!list.some((m) => m.id === meal.id)) list.push({ id: meal.id, title, day: meal.day, meal: meal.meal_name ?? meal.meal });
      }
    }
    return out;
  }

  /** Lines just put on by hand (or by an AI) whose food a planned meal needs are marked as being for meals. */
  async function markForMeals(q: Queries, ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    const foods = await mealFoods(q);
    if (foods.size === 0) return;
    const rows = await q.all<{ id: number; ingredient_id: number | null }>(`SELECT id, ingredient_id FROM grocery WHERE ${mine()} AND id IN (${ids.map(() => '?').join(',')})`, ids);
    for (const r of rows) if (r.ingredient_id !== null && foods.has(r.ingredient_id)) await q.run('UPDATE grocery SET for_meals = 1 WHERE id = ?', [r.id]);
  }

  /** The ingredients on the list not yet bought, as the list tells "already there". */
  async function openOnList(q: Queries): Promise<Set<number>> {
    const rows = await q.all<{ id: number }>(
      `SELECT g.ingredient_id AS id FROM grocery g WHERE ${mine('g.owner_id')} AND g.done = 0 AND g.ingredient_id IS NOT NULL`);
    return new Set(rows.map((row) => row.id));
  }

  /** Recipes already kept, by name and first ingredient (recipeFiles.ts says why those two). */
  async function keptRecipeKeys(q: Queries): Promise<Set<string>> {
    const rows = await q.all<{ title: string; first: string | null }>(
      `SELECT r.title, (SELECT l.text FROM recipe_lines l WHERE l.recipe_id = r.id AND l.part = 'ingredients' AND l.is_heading = 0
        ORDER BY l.sort_order LIMIT 1) AS first FROM recipes r WHERE ${mine('r.owner_id')}`);
    return new Set(rows.map((row) => recipeKey(row.title, row.first)));
  }

  /** Each recipe read from a file that Life Is can keep, and each that it can't, with why. */
  function recipesFromFile(file: RecipeFile) {
    const read = readRecipeFile(file);
    const failed: Unread[] = [...read.failed];
    const recipes: { name: string; input: RecipeInput; key: string; photo: Uint8Array | null; pictured: boolean }[] = [];
    for (const one of read.recipes) {
      try {
        recipeValues(one.input); // the checks saving makes, so a recipe that would be refused is named now
        recipes.push({ ...one, key: recipeKey(one.input.title, one.input.ingredients_text) });
      } catch (problem) {
        failed.push({ name: one.name, why: problem instanceof Problem ? problem.message : "It couldn't be read" });
      }
    }
    return { recipes, failed };
  }

  // ---------- week copies and templates ----------

  /** What makes two meals the same: the day, where it sits (a built-in meal, one of the person's own names, or any time), and the recipe or the words. */
  const mealKey = (m: { day: string; meal: string; meal_name_id?: number | null; any_time?: boolean | number | null; recipe_id: number | null; title: string | null }) =>
    `${m.day}|${m.any_time ? 'any' : m.meal_name_id != null ? `n${m.meal_name_id}` : m.meal}|${m.recipe_id ?? `t:${(m.title ?? '').trim().toLowerCase()}`}`;

  /** Add meals beside what's there. A meal already there the same (day, meal, recipe or title) isn't added twice. */
  async function putMeals(tx: Queries, items: MealCopy[], missing: string[]): Promise<CopyResult> {
    if (items.length === 0) return { added: 0, already: 0, days_with_meals: 0, missing };
    const days = [...new Set(items.map((i) => i.day))].sort();
    const there = await planRows(tx, days[0]!, days[days.length - 1]!);
    const keys = new Set(there.map(mealKey));
    const busy = new Set(there.map((m) => m.day).filter((d) => days.includes(d)));
    let added = 0;
    let already = 0;
    for (const item of items) {
      if (keys.has(mealKey(item))) { already += 1; continue; }
      await insertMeal(tx, item);
      keys.add(mealKey(item));
      added += 1;
    }
    return { added, already, days_with_meals: busy.size, missing };
  }

  async function readTemplates(q: Queries): Promise<StoredTemplate[]> {
    const row = await q.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [owner, WEEK_TEMPLATES]);
    try {
      const list = JSON.parse(row?.value ?? '[]') as unknown;
      return Array.isArray(list) ? list.filter((t): t is StoredTemplate => Boolean(t) && typeof t.id === 'number' && typeof t.name === 'string' && Array.isArray(t.meals)) : [];
    } catch {
      return [];
    }
  }

  async function writeTemplates(q: Queries, list: StoredTemplate[]) {
    if (list.length === 0) await q.run('DELETE FROM user_settings WHERE user_id = ? AND key = ?', [owner, WEEK_TEMPLATES]);
    else {
      await q.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value',
        [owner, WEEK_TEMPLATES, JSON.stringify(list)]);
    }
  }

  /** A template, with each recipe in it checked to still be there. */
  async function describeTemplate(q: Queries, t: StoredTemplate): Promise<WeekTemplate> {
    const ids = [...new Set(t.meals.map((m) => m.recipe_id).filter((id): id is number => id !== null))];
    const alive = new Set<number>();
    for (const id of ids) if (await q.get(`SELECT id FROM recipes WHERE id = ? AND ${mine()}`, [id])) alive.add(id);
    const meals = t.meals.map((m) => ({ ...m, missing: m.recipe_id !== null && !alive.has(m.recipe_id) }));
    return { id: t.id, name: t.name, meals, missing: [...new Set(meals.filter((m) => m.missing).map((m) => m.recipe_title ?? 'a recipe'))] };
  }

  async function templatesIn(q: Queries): Promise<WeekTemplate[]> {
    const out: WeekTemplate[] = [];
    for (const t of await readTemplates(q)) out.push(await describeTemplate(q, t));
    return out.sort((a, b) => inOrder(a.name.toLowerCase(), b.name.toLowerCase()));
  }

  function planWindow(start: string, days: number): [string, string] {
    if (!(Number.isInteger(days) && days >= 1 && days <= 62)) throw new Problem(400, '1 to 62 days');
    return [start, addDays(start, days - 1)];
  }

  /**
   * What a shopping trip needs. 'all' is every food the days' meals need. 'first' is the first trip of a plan longer
   * than a week: everything, except that food spoiling within a week (keepTimes.ts) is bought only for the first 7
   * days. The rest of it is bought on the next trip, with the second week's list, when the pantry already holds the
   * rest. Nothing is changed.
   */
  async function tripNeeds(q: Queries, start: string, days: number, trip: Trip) {
    await mendPointAmounts(q);
    const [from, to] = planWindow(start, days);
    const all = await shoppingNeeds(q, from, to);
    if (trip === 'all' || days <= FIRST_TRIP_DAYS) return all;
    const early = await shoppingNeeds(q, from, addDays(start, FIRST_TRIP_DAYS - 1));
    const earlyOf = new Map(early.lines.map((line) => [line.ingredient_id, line]));
    const lines: PlanNeed[] = [];
    for (const line of all.lines) {
      if (!spoilsFast(line.name)) { lines.push(line); continue; }
      const first = earlyOf.get(line.ingredient_id);
      if (first) lines.push(first);
    }
    return { ...all, lines };
  }

  // ==================== PUTTING AWAY WHAT WAS BOUGHT ====================

  /**
   * What ticking a line off puts in the pantry. What the person says was bought wins. With no usual size known,
   * it is the line's own amount. With one, things come in whole packages: a line with no amount is one package;
   * a line from the week's meals ("2 cups flour") or a count ("2 onions") is as many packages as cover it; a
   * weight or volume typed by hand ("2 lb") is taken as what was bought.
   */
  async function boughtAmount(q: Queries, item: GroceryRow, said?: { quantity: number | null; unit?: string | null } | null): Promise<{ quantity: number | null; unit: string | null }> {
    if (said) {
      if (said.quantity !== null && !(said.quantity > 0 && said.quantity < 1e7)) throw new Problem(400, 'The amount is more than 0');
      return { quantity: said.quantity, unit: said.quantity === null ? null : units.canonical(said.unit) };
    }
    const line = { quantity: item.quantity, unit: item.unit };
    const food = await q.get<{ usual_size_quantity: number | null; usual_size_unit: string | null }>(
      'SELECT usual_size_quantity, usual_size_unit FROM ingredients WHERE id = ?', [item.ingredient_id]);
    const usual = food?.usual_size_quantity ?? null;
    if (usual === null || !(usual > 0)) return line;
    const unit = food?.usual_size_unit ?? null;
    if (item.quantity === null) return { quantity: usual, unit };
    const k = kind(item.unit);
    const measured = k === 'weight' || k === 'volume';
    if (measured && !item.from_plan) return line;
    const same = sameAmount(item.quantity, item.unit, unit, await measuresOf(q, item.ingredient_id!));
    const packages = same ? Math.ceil(same.quantity / usual - 1e-9) : measured ? 1 : Math.ceil(item.quantity - 1e-9);
    return { quantity: rounded(Math.max(1, packages) * usual, 3), unit };
  }

  function tick(id: number, body: { done: boolean; put_away?: boolean; bought?: { quantity: number | null; unit?: string | null } | null }):
    Promise<{ items: GroceryItem[]; put_away: { ingredient_id: number; name: string; added: string; now: string } | null }> {
    return atomic(db, async (tx) => {
      const item = await tx.get<GroceryRow>(`SELECT g.*, NULL AS aisle FROM grocery g WHERE id = ? AND ${mine('g.owner_id')}`, [id]);
      if (!item) throw new Problem(404, "That grocery item isn't here anymore. It may have been deleted.");
      let put_away = null;
      if (body.done && !item.done && (body.put_away ?? true) && item.ingredient_id) {
        const bought = await boughtAmount(tx, item, body.bought);
        await addToPantry(tx, item.ingredient_id, bought.quantity, bought.unit);
        const there = (await pantryRows(tx)).find((p) => p.ingredient_id === item.ingredient_id);
        if (there) put_away = { ingredient_id: there.ingredient_id, name: there.name, added: bought.quantity !== null ? units.amount(bought.quantity, bought.unit) : 'some', now: there.amount };
      }
      await tx.run('UPDATE grocery SET done = ?, put_away = ? WHERE id = ?', [body.done ? 1 : 0, body.done ? (put_away ? 1 : item.done ? item.put_away ?? 0 : 0) : 0, id]);
      // The order things are checked off at a store is how its aisle order is learned (aisleLearn.ts).
      if (body.done && !item.done) await noteCheckOff(tx, owner, reach, item, stamp(clock()));
      else if (!body.done && item.done) await takeBackCheckOff(tx, id);
      return { items: await groceryRows(tx), put_away };
    });
  }

  // ==================== COOKING ====================

  /** What is being cooked: a planned meal, or a recipe cooked without planning it. */
  async function cookTarget(q: Queries, input: CookInput) {
    if (input.servings != null && !(input.servings > 0 && input.servings <= 1000)) throw new Problem(400, 'Servings is a number above 0');
    if (input.meal_id != null) {
      const meal = await q.get<Omit<PlannedMeal, 'any_time' | 'leftover' | 'meal_name'>>(
        `SELECT m.*, r.title AS recipe_title, r.servings AS recipe_servings FROM meal_plan m LEFT JOIN recipes r ON r.id = m.recipe_id
         WHERE m.id = ? AND ${mine('m.owner_id')}`, [input.meal_id]);
      if (!meal) throw new Problem(404, "That meal isn't here anymore. It may have been deleted.");
      const factor = input.servings && meal.recipe_servings ? input.servings / meal.recipe_servings : factorOf(meal);
      return { meal, recipe_id: meal.recipe_id, title: meal.recipe_title ?? meal.title ?? '', servings: input.servings ?? meal.servings ?? meal.recipe_servings, factor };
    }
    if (input.recipe_id == null) throw new Problem(400, 'Choose a recipe');
    const recipe = await q.get<{ id: number; title: string; servings: number | null }>(`SELECT id, title, servings FROM recipes WHERE id = ? AND ${mine()}`, [input.recipe_id]);
    if (!recipe) throw new Problem(404, "That recipe isn't here anymore. It may have been deleted.");
    const factor = input.servings && recipe.servings ? input.servings / recipe.servings : 1;
    return { meal: null, recipe_id: recipe.id, title: recipe.title, servings: input.servings ?? recipe.servings, factor };
  }

  /** For each food a recipe uses: what it uses, what the pantry has, and what would come out. Nothing is changed. */
  async function cookLines(q: Queries, recipeId: number, factor: number): Promise<CookLine[]> {
    const byFood = new Map<number, { quantity: number | null; unit: string | null }[]>();
    for (const line of await neededLines(q, recipeId, factor, true)) {
      const list = byFood.get(line.ingredient_id) ?? [];
      list.push({ quantity: line.quantity, unit: line.unit });
      byFood.set(line.ingredient_id, list);
    }
    const out: CookLine[] = [];
    for (const [id, list] of byFood) {
      const food = await q.get<{ name: string }>('SELECT name FROM ingredients WHERE id = ?', [id]);
      if (!food) continue;
      const measures = await measuresOf(q, id);
      const { slots } = addUp(list, measures);
      const row = await pantryRow(q, id);
      const base = {
        ingredient_id: id, name: food.name,
        uses: slots.length > 0 ? slots.map((slot) => shown(rounded(slot.total, 3), slot.unit, slot.about)).join(' and ') : 'some',
        have: row ? (row.quantity !== null ? shown(row.quantity, row.unit, Boolean(row.about)) : 'some') : null,
        take: null, unit: row?.unit ?? null, takes: null, left: null, about: false, short: false,
      };
      if (!row) { out.push({ ...base, why: 'not_kept' }); continue; }
      if (slots.length === 0) { out.push({ ...base, why: 'no_amount' }); continue; }
      if (row.quantity === null) { out.push({ ...base, why: 'some' }); continue; }
      let total = 0;
      let about = Boolean(row.about);
      let compared = false;
      let missed = false;
      for (const slot of slots) {
        const same = sameAmount(slot.total, slot.unit, row.unit, measures);
        if (!same) { missed = true; continue; }
        total += same.quantity;
        about ||= slot.about || same.about;
        compared = true;
      }
      if (!compared) { out.push({ ...base, why: 'units' }); continue; }
      const take = Math.min(row.quantity, rounded(total, 4));
      const left = rounded(row.quantity - take, 4);
      out.push({
        ...base, take, takes: shown(take, row.unit, about), left: shown(left, row.unit, about && left > 0), about,
        short: total > row.quantity + 1e-9, why: missed ? 'units' : null,
      });
    }
    return out;
  }

  /**
   * The meal was made: what it used comes out of the pantry. `takes` is what the person changed in the look
   * (an amount in the pantry's own unit; 0 leaves that food alone). Gives back what came out, so it can be undone,
   * and the foods the pantry couldn't work out, so they can be fixed by hand.
   */
  async function cookNow(tx: Queries, input: CookInput): Promise<{ cooked: true; taken: Taken[]; check_by_hand: string[] }> {
    const target = await cookTarget(tx, input);
    if (target.meal?.cooked_on) throw new Problem(409, 'That meal is already marked as cooked');
    const said = new Map<number, number>();
    for (const one of input.takes ?? []) {
      if (!(one.quantity >= 0 && one.quantity < 1e7)) throw new Problem(400, 'The amount is 0 or more');
      said.set(one.ingredient_id, one.quantity);
    }
    const taken: Taken[] = [];
    const check = new Set<string>();
    if (target.recipe_id) {
      for (const line of await cookLines(tx, target.recipe_id, target.factor)) {
        const changed = said.get(line.ingredient_id);
        if (changed === undefined && (line.why === 'some' || line.why === 'units')) check.add(line.name);
        const take = changed ?? line.take;
        if (take === null || !(take > 0)) continue;
        const row = await pantryRow(tx, line.ingredient_id);
        if (!row || row.quantity === null) continue;
        const out = Math.min(take, row.quantity);
        const left = rounded(row.quantity - out, 4);
        // Nothing left is exact, however it was worked out.
        await tx.run('UPDATE pantry SET quantity = ?, about = ?, updated_at = ? WHERE id = ?', [left, left > 0 && (row.about || line.about) ? 1 : 0, now(), row.id]);
        await reshape(tx, row.id, left);
        taken.push({ ingredient_id: line.ingredient_id, name: line.name, quantity: out, unit: row.unit, was: row.quantity, was_about: Boolean(row.about) });
      }
    }
    if (target.meal) {
      await tx.run('UPDATE meal_plan SET cooked_on = ? WHERE id = ?', [today(), target.meal.id]);
      // A planned leftover that is eaten is done with.
      if (target.meal.leftover_id != null) await leftovers.open.closeEaten(tx, target.meal.leftover_id);
      // The recipe remembers it was cooked today, unless the person already said so.
      if (target.recipe_id && !await tx.get('SELECT 1 AS x FROM recipe_cooked WHERE recipe_id = ? AND owner_id = ? AND day = ?', [target.recipe_id, owner, today()])) {
        await tx.run('INSERT INTO recipe_cooked (owner_id, recipe_id, day, note, meal_plan_id, auto, created_at) VALUES (?, ?, ?, NULL, ?, 1, ?)', [owner, target.recipe_id, today(), target.meal.id, now()]);
      }
    }
    return { cooked: true as const, taken, check_by_hand: [...check].sort() };
  }

  // ==================== WHAT THE PERSON SAYS ABOUT A FOOD ====================

  type FoodRow = { id: number; name: string; key: string; aisle: string | null; never_buy: number; staple: number; usual_size_quantity: number | null; usual_size_unit: string | null };

  async function foodOf(q: Queries, id: number): Promise<Food> {
    const row = await q.get<FoodRow>(
      `SELECT id, name, key, aisle, never_buy, staple, usual_size_quantity, usual_size_unit FROM ingredients WHERE id = ? AND ${mine()}`, [id]);
    if (!row) throw new Problem(404, "That ingredient isn't here anymore. It may have been deleted.");
    const other_names = await q.all<{ id: number; name: string }>(
      `SELECT id, name FROM ingredient_names WHERE ingredient_id = ? AND same = 1 AND ${mine()} ORDER BY name COLLATE NOCASE, id`, [id]);
    const own = (await q.all<{ id: number; unit: string; quantity: number; equals_unit: string }>(
      `SELECT id, unit, quantity, equals_unit FROM ingredient_measures WHERE ingredient_id = ? AND ${mine()} ORDER BY id`, [id]))
      .map((m) => ({ id: m.id, unit: m.unit || null, quantity: m.quantity, equals_unit: m.equals_unit || null }));
    const yours = new Set(own.map(pairOf));
    const used = await q.get<{ n: number }>('SELECT COUNT(DISTINCT recipe_id) AS n FROM recipe_lines WHERE ingredient_id = ?', [id]);
    return {
      id: row.id, name: row.name, aisle: row.aisle, never_buy: Boolean(row.never_buy), staple: Boolean(row.staple),
      usual_size: row.usual_size_quantity !== null ? units.amount(row.usual_size_quantity, row.usual_size_unit) : null,
      other_names,
      measures: [
        ...own.map((m) => ({ ...m, text: measureText(m), yours: true })),
        ...starterMeasures(row.name).filter((m) => !yours.has(pairOf(m))).map((m) => ({ id: null, unit: m.unit, quantity: m.quantity, equals_unit: m.equals_unit, text: measureText(m), yours: false })),
      ],
      recipes: used?.n ?? 0,
      in_pantry: Boolean(await pantryRow(q, id)),
    };
  }

  /** Every ingredient, with how much it is used: the short form, for a list. */
  async function foodList(q: Queries) {
    const rows = await q.all<FoodRow & { recipes: number; in_pantry: number; names: string | null }>(
      `SELECT i.id, i.name, i.key, i.aisle, i.never_buy, i.staple, i.usual_size_quantity, i.usual_size_unit,
         (SELECT COUNT(DISTINCT l.recipe_id) FROM recipe_lines l WHERE l.ingredient_id = i.id) AS recipes,
         EXISTS (SELECT 1 FROM pantry p WHERE p.ingredient_id = i.id) AS in_pantry,
         (SELECT GROUP_CONCAT(n.name, CHAR(10)) FROM ingredient_names n WHERE n.ingredient_id = i.id AND n.same = 1) AS names
       FROM ingredients i WHERE ${mine('i.owner_id')} ORDER BY i.name COLLATE NOCASE, i.id`);
    return rows.map((row) => ({
      id: row.id, name: row.name, key: row.key, aisle: row.aisle, never_buy: Boolean(row.never_buy), staple: Boolean(row.staple),
      other_names: row.names ? row.names.split('\n') : [], recipes: row.recipes, in_pantry: Boolean(row.in_pantry),
    }));
  }

  /** Whether a line's food goes by this name. */
  // ==================== A MEALBOARD EXPORT: THE MEALS, MENUS, AISLES AND NAMES ====================

  /**
   * Put the rest of a MealBoard export in: its own meal names, the planned meals (a recipe by name, else a titled meal), its saved
   * menus as week templates, its aisles as the person's aisle order, and the names it offered while typing. Nothing is added a second
   * time. The same steps run for the look beforehand, in a change that is undone, so what it says is what bringing it in does.
   */
  async function boardRun(q: Queries, rest: BoardRest): Promise<MealBoardAnswer> {
    const answer: MealBoardAnswer = {
      meal_names: { added: 0, known: 0 }, days: rest.days.length, meals: 0, meals_added: 0, meals_already: 0, linked: 0, titled: 0, unlinked: 0, cooked: 0,
      weeks: { added: 0, already: 0, left_out_days: 0, not_added: 0 }, aisles: { count: rest.aisles.length, saved: false }, suggestions: { added: 0, known: 0 }, skipped: rest.skipped,
    };
    // Own meal names. A type that isn't one of the four built-in meals becomes one, with its time (12:00 when the file gave none).
    const own = new Map((await q.all<{ id: number; name: string; key: string; eat_time: string | null }>(`SELECT id, name, key, eat_time FROM meal_names WHERE ${mine()} ORDER BY owner_id = ? ASC, id`, [owner])).map((row) => [row.key, row]));
    let order = ((await q.get<{ n: number | null }>('SELECT MAX(sort_order) AS n FROM meal_names WHERE owner_id = ?', [owner]))?.n ?? 3);
    const before = new Set(own.keys());
    const counted = new Set<string>();
    const ownName = async (type: string) => {
      const key = labelKey(type);
      const found = own.get(key);
      if (found) {
        if (!counted.has(key) && before.has(key)) answer.meal_names.known += 1;
        counted.add(key);
        return found;
      }
      if (own.size >= MAX_MEAL_NAMES) throw new Problem(400, `You can keep up to ${MAX_MEAL_NAMES} meal names of your own. Remove some, then bring this in again.`);
      const name = clean(type, 40)!;
      const time = rest.mealTypes.find((t) => labelKey(t.name) === key)?.time ?? '12:00';
      order += 1;
      const made = await q.run('INSERT INTO meal_names (owner_id, name, key, eat_time, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)', [owner, name, key, time, order, now()]);
      const row = { id: made.lastId, name, key, eat_time: time };
      own.set(key, row);
      counted.add(key);
      answer.meal_names.added += 1;
      return row;
    };
    for (const type of rest.mealTypes) if (!builtInMeal(type.name)) await ownName(type.name);

    type Where = { meal: Meal; meal_name_id: number | null; any_time: boolean; meal_name: string | null };
    const whereOfType = async (type: string | null): Promise<Where> => {
      if (!type) return { meal: 'dinner', meal_name_id: null, any_time: true, meal_name: null };
      const built = builtInMeal(type);
      if (built) return { meal: built, meal_name_id: null, any_time: false, meal_name: null };
      const row = await ownName(type);
      return { meal: nearestMeal(row.eat_time), meal_name_id: row.id, any_time: false, meal_name: row.name };
    };
    // Recipes by name, the way a download's meals find theirs: the person's own, the oldest first.
    const recipes = new Map<string, { id: number; title: string }>();
    for (const r of await q.all<{ id: number; title: string }>(`SELECT id, title FROM recipes WHERE ${mine()} ORDER BY owner_id = ? ASC, id DESC`, [owner])) recipes.set(labelKey(r.title), r);
    // `planned` is false for a saved menu's meals: linked, titled and unlinked count the planned meals only.
    const read = (meal: BoardMeal, planned = true) => {
      const match = meal.recipe ? recipes.get(labelKey(meal.name)) : undefined;
      if (!planned) return match;
      if (match) answer.linked += 1; else { answer.titled += 1; if (meal.recipe) answer.unlinked += 1; }
      return match;
    };

    // The planned meals.
    if (rest.days.length > 0) {
      const days = rest.days.map((d) => d.day).sort();
      const keys = new Set((await planRows(q, days[0]!, days[days.length - 1]!)).map(mealKey));
      const before = today();
      for (const { day, meals } of rest.days) {
        for (const meal of meals) {
          answer.meals += 1;
          const where = await whereOfType(meal.mealType);
          const match = read(meal);
          // A past meal of a recipe is marked cooked on its day, so the grocery list never asks to buy for a week gone by.
          const item: MealCopy = { day, meal: where.meal, meal_name_id: where.meal_name_id, any_time: where.any_time, leftover: meal.leftover, note: meal.note,
            recipe_id: match?.id ?? null, title: match ? null : meal.name, servings: meal.servings, cooked_on: match && day < before ? day : null };
          if (keys.has(mealKey(item))) { answer.meals_already += 1; continue; }
          keys.add(mealKey(item));
          await insertMeal(q, item);
          answer.meals_added += 1;
          if (item.cooked_on) answer.cooked += 1;
        }
      }
    }

    // The saved menus, as week templates under the menu's name.
    if (rest.menus.length > 0) {
      const list = await readTemplates(q);
      let changed = false;
      for (const menu of rest.menus) {
        answer.weeks.left_out_days += menu.left_out_days;
        if (list.some((t) => t.name.toLowerCase() === menu.name.toLowerCase())) { answer.weeks.already += 1; continue; }
        const meals: TemplateMeal[] = [];
        for (const day of menu.days) {
          for (const meal of day.meals) {
            const where = await whereOfType(meal.mealType);
            const match = read(meal, false);
            meals.push({ weekday: day.weekday, meal: where.meal, recipe_id: match?.id ?? null, recipe_title: match?.title ?? null, title: match ? null : meal.name, servings: meal.servings,
              meal_name: where.meal_name, any_time: where.any_time, leftover: meal.leftover, note: meal.note });
          }
        }
        if (meals.length === 0 || list.length >= MAX_TEMPLATES) { answer.weeks.not_added += 1; continue; }
        list.push({ id: Math.max(0, ...list.map((t) => t.id)) + 1, name: menu.name, meals });
        answer.weeks.added += 1;
        changed = true;
      }
      if (changed) await writeTemplates(q, list);
    }

    // The aisles, as the person's own order, unless one is kept already.
    if (rest.aisles.length > 0) {
      const had = await q.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [owner, OWN_AISLE_ORDER]);
      let kept = false;
      try { const list: unknown = JSON.parse(had?.value ?? 'null'); kept = Array.isArray(list) && list.length > 0; } catch { kept = false; }
      if (!kept) {
        await q.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value', [owner, OWN_AISLE_ORDER, JSON.stringify(rest.aisles.slice(0, 100))]);
        answer.aisles.saved = true;
      }
    }

    // Names offered while typing: left out when a food, another name for a food, or a suggestion has it already.
    if (rest.names.length > 0) {
      const taken = new Set([
        ...(await q.all<{ key: string }>(`SELECT key FROM ingredients WHERE ${mine()}`)).map((row) => row.key),
        ...(await q.all<{ key: string }>(`SELECT key FROM ingredient_names WHERE ${mine()} AND same = 1`)).map((row) => row.key),
        ...(await q.all<{ key: string }>('SELECT key FROM food_suggestions WHERE owner_id = ?', [owner])).map((row) => row.key),
      ]);
      for (const name of rest.names) {
        const key = units.nameKey(name);
        if (!key) { answer.skipped += 1; continue; }
        if (taken.has(key)) { answer.suggestions.known += 1; continue; }
        taken.add(key);
        await q.run('INSERT INTO food_suggestions (owner_id, name, key, created_at) VALUES (?, ?, ?, ?)', [owner, cut(name, 120), key, now()]);
        answer.suggestions.added += 1;
      }
    }
    return answer;
  }

  const goesBy = (key: string) => (food: Named) => [units.nameKey(food.said), units.nameKey(food.name), foodKey(food.name)].includes(key);

  // ==================== LEFTOVERS ====================

  const leftovers = leftoversPart({
    db, owner, now, today, mine,
    async recipeTitle(q, id) {
      const row = await q.get<{ title: string }>(`SELECT title FROM recipes WHERE id = ? AND ${mine()}`, [id]);
      if (!row) throw new Problem(404, "That recipe isn't here anymore. It may have been deleted.");
      return row.title;
    },
    async placePath(q, id, check = false) {
      if (id === null) return null;
      const paths = placePaths(await q.all(`SELECT id, parent_id, name, note FROM places WHERE ${mine('owner_id')}`));
      const path = paths.get(id) ?? null;
      if (check && path === null) throw new Problem(404, "That place isn't one of yours");
      return path;
    },
    async fridge(q) {
      await firstPantryUse(q);
      return kitchenSpot(q, 'Fridge', true);
    },
    async putFood(q, body) {
      const done = await putAmount(q, body, true);
      return done.item.id;
    },
    async takeFood(q, pantryId, quantity, unit) {
      const row = await q.get<{ ingredient_id: number }>(`SELECT ingredient_id FROM pantry WHERE id = ? AND ${mine()}`, [pantryId]);
      if (row) await takeFromPantry(q, row.ingredient_id, quantity, unit, true);
    },
    async setFoodDay(q, pantryId, day) {
      // A food kept in more than one batch keeps each batch's own day: only a food kept whole is moved here.
      if (await q.get('SELECT 1 AS x FROM pantry_batches WHERE pantry_id = ? LIMIT 1', [pantryId])) return;
      await q.run(`UPDATE pantry SET expires_on = ?, updated_at = ? WHERE id = ? AND ${mine()}`, [day, now(), pantryId]);
    },
    async foodOf(q, pantryId) {
      const row = await q.get<{ name: string; quantity: number | null }>(
        `SELECT i.name, p.quantity FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id WHERE p.id = ? AND ${mine('p.owner_id')}`, [pantryId]);
      return row ?? null;
    },
  });

  // ==================== CANNING AND PRESERVING ====================

  /**
   * The part of a food that is this batch of jars, and only this batch's own. A batch with a part id (set when the food was split,
   * and kept up to date as parts move or join) uses that part and nothing else: if the part is gone, it has none (id -1 means gone).
   * A batch with no part id is the whole food while the food is not split. Only a batch from an older version, or one that came back from
   * a download, may still be found by its place and use-by day, and only when exactly one part is free to match and nothing else could claim it.
   */
  async function jarsPart(q: Queries, row: PantryRow, ref: JarRef): Promise<{ parts: Draft[]; at: Draft | undefined }> {
    const parts = await draftsOf(q, row);
    if (ref.batch_id !== null) return { parts, at: parts.find((d) => d.id === ref.batch_id) };
    if (parts.length === 1 && parts[0]!.id === 0) {
      // The whole food. If a newer batch of the same food also has no part id, that one is the food now.
      const newer = await q.get('SELECT 1 AS x FROM preserve_batches WHERE pantry_id = ? AND pantry_batch_id IS NULL AND id > ? LIMIT 1', [ref.pantry_id, ref.id]);
      return { parts, at: newer ? undefined : parts[0] };
    }
    const claimed = new Set((await q.all<{ b: number }>('SELECT pantry_batch_id AS b FROM preserve_batches WHERE pantry_id = ? AND id != ? AND pantry_batch_id IS NOT NULL', [ref.pantry_id, ref.id])).map((r) => r.b));
    const same = parts.filter((d) => !claimed.has(d.id) && d.place_id === ref.place_id && d.expires_on === ref.use_by);
    const rivals = await q.get('SELECT 1 AS x FROM preserve_batches WHERE pantry_id = ? AND id != ? AND pantry_batch_id IS NULL AND place_id IS ? AND use_by IS ? LIMIT 1', [ref.pantry_id, ref.id, ref.place_id, ref.use_by]);
    return { parts, at: same.length === 1 && !rivals ? same[0] : undefined };
  }

  const preserving = preservingPart({
    db, owner, now, today, mine,
    async fridge(q) {
      await firstPantryUse(q);
      const fridges = await fridgePlaces(q);
      return (fridges.find((f) => f.path === 'Kitchen › Fridge') ?? fridges[0])?.id ?? kitchenSpot(q, 'Fridge', true);
    },
    async placePath(q, id, check = false) {
      if (id === null) return null;
      const paths = placePaths(await q.all(`SELECT id, parent_id, name, note FROM places WHERE ${mine('owner_id')}`));
      const path = paths.get(id) ?? null;
      if (check && path === null) throw new Problem(404, "That place isn't one of yours");
      return path;
    },
    async putJars(q, body) {
      await firstPantryUse(q);
      const ingredient = await ingredientId(q, body.name, 'said');
      if (!ingredient) throw new Problem(400, 'Say what it is');
      const unit = units.canonical(body.unit);
      const row = await pantryRow(q, ingredient);
      if (!row) {
        const made = await q.run('INSERT INTO pantry (owner_id, ingredient_id, quantity, unit, place_id, expires_on, frozen_on, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [owner, ingredient, body.count, unit, body.place_id, body.expires_on, body.frozen_on, now()]);
        return { pantry_id: made.lastId, batch_id: null };
      }
      if (row.quantity === null || row.quantity === 0) {
        // Used up, or only "some": the new jars are the food now. Older batches of this food no longer have a part of it.
        await q.run('UPDATE preserve_batches SET pantry_batch_id = -1 WHERE pantry_id = ? AND (pantry_batch_id IS NULL OR pantry_batch_id > 0)', [row.id]);
        await q.run('DELETE FROM pantry_batches WHERE pantry_id = ?', [row.id]);
        await q.run('UPDATE pantry SET quantity = ?, unit = ?, about = 0, place_id = ?, expires_on = ?, frozen_on = ?, opened_on = NULL, thawed_on = NULL, updated_at = ? WHERE id = ?',
          [body.count, unit, body.place_id, body.expires_on, body.frozen_on, now(), row.id]);
        return { pantry_id: row.id, batch_id: null };
      }
      const more = units.convert(body.count, unit, row.unit);
      if (more === null) throw new Problem(400, 'The pantry keeps this food in a different unit. Change its unit in the pantry, or give this batch another name.');
      const parts = await draftsOf(q, row);
      const piece: Draft = { id: -1, quantity: more, place_id: body.place_id, opened_on: null, expires_on: body.expires_on, frozen_on: body.frozen_on, thawed_on: null };
      await writeBatches(q, row, [...parts, piece], rounded(row.quantity + more, 4));
      return { pantry_id: row.id, batch_id: piece.id > 0 ? piece.id : null };
    },
    async jarsLeft(q, ref) {
      const row = await q.get<PantryRow & { updated_at: string }>(`SELECT * FROM pantry WHERE id = ? AND ${mine()}`, [ref.pantry_id]);
      if (!row) return { left: 0, changed_on: null, found: false };
      if (row.quantity === null) return { left: ref.count, changed_on: null, found: false };
      const { at } = await jarsPart(q, row, ref);
      return { left: at ? at.quantity : 0, changed_on: row.updated_at ? row.updated_at.slice(0, 10) : null, found: Boolean(at) };
    },
    async makeThing(name, quantity, unit, lowAt) {
      const ready = readyByName('Kitchen tools and utensils');
      if (!ready) throw new Problem(404, "Couldn't make that thing.");
      const kind = await makeReadyKind(db, owner, ready, now());
      return (await inventory(db, owner, clock).createItem({ kind_id: kind.id, name, quantity, unit, low_at: lowAt })).id;
    },
    async takeJars(q, ref, count) {
      const row = await q.get<PantryRow>(`SELECT * FROM pantry WHERE id = ? AND ${mine()}`, [ref.pantry_id]);
      if (!row || row.quantity === null) return;
      const { parts, at } = await jarsPart(q, row, ref);
      if (!at) return;
      at.quantity = Math.max(0, rounded(at.quantity - count, 4));
      await writeBatches(q, row, parts);
    },
  });

  function checkPlan(body: PlanInput): void {
    if (body.meal != null && !MEALS.includes(body.meal)) throw new Problem(400, 'Pick one: breakfast, lunch, dinner or a snack.');
    if (body.servings != null && !(body.servings > 0 && body.servings <= 1000)) throw new Problem(400, 'Servings is a number above 0');
    dayNumber(body.day);
  }
  async function planIn(tx: Queries, body: PlanInput): Promise<PlannedMeal> {
    const where = await whereOf(tx, body);
    // A saved leftover on a night: the meal is named for it, and eating it closes it.
    const saved = body.leftover_id != null ? await leftovers.open.openOne(tx, body.leftover_id) : null;
    if (body.recipe_id != null) await readRecipe(tx, body.recipe_id);
    else if (!clean(body.title) && !saved) throw new Problem(400, 'Choose a recipe, or say what the meal is');
    const made = await tx.run(
      `INSERT INTO meal_plan (owner_id, day, meal, recipe_id, title, servings, meal_name_id, any_time, leftover, leftover_id, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [owner, body.day, where.meal, body.recipe_id ?? null, clean(body.title, 200) ?? (saved ? clean(saved.label, 200) : null), body.servings ?? null, where.meal_name_id, where.any_time ? 1 : 0,
        body.leftover || saved ? 1 : 0, saved?.id ?? null, clean(body.note, 500), now()]);
    return (await planRows(tx, body.day, body.day)).find((row) => row.id === made.lastId)!;
  }

  const part = {
    // ---------- canning and preserving ----------

    ...preserving.part,

    // ---------- leftovers ----------

    ...leftovers.part,

    // ---------- ingredients ----------

    listIngredients(): Promise<Ingredient[]> {
      return db.all<Ingredient>(`SELECT id, name, aisle FROM ingredients WHERE ${mine()} ORDER BY name COLLATE NOCASE, id`);
    },

    /** Rename an ingredient, or say which aisle it's in (the grocery list is sorted by aisle). */
    updateIngredient(id: number, body: { name?: string | null; aisle?: string | null }): Promise<Ingredient> {
      return atomic(db, async (tx) => {
        const row = await tx.get<Ingredient>(`SELECT id, name, aisle FROM ingredients WHERE id = ? AND ${mine()}`, [id]);
        if (!row) throw new Problem(404, "That ingredient isn't here anymore. It may have been deleted.");
        const name = clean(body.name, 120) || row.name;
        const key = units.nameKey(name);
        if (await tx.get(`SELECT id FROM ingredients WHERE ${mine()} AND key = ? AND id != ?`, [key, id])) {
          throw new Problem(409, 'You already have an ingredient by that name');
        }
        const aisle = body.aisle != null ? clean(body.aisle, 60) : row.aisle;
        await tx.run('UPDATE ingredients SET name = ?, key = ?, aisle = ?, needs_name = CASE WHEN name = ? THEN needs_name ELSE 0 END WHERE id = ?', [name, key, aisle, name, id]);
        // The old name still means this food, so recipes that say it keep finding it.
        const oldKey = units.nameKey(row.name);
        if (oldKey && oldKey !== key) {
          await tx.run('DELETE FROM ingredient_names WHERE ingredient_id = ? AND key IN (?, ?)', [id, key, oldKey]);
          await tx.run('INSERT INTO ingredient_names (owner_id, ingredient_id, name, key, same, created_at) VALUES (?, ?, ?, ?, 1, ?)', [owner, id, row.name, oldKey, now()]);
        }
        return { id, name, aisle };
      });
    },

    /** Every ingredient, with its other names and how much it is used. */
    async foods() {
      return (await foodList(db)).map(({ key: _key, ...food }) => food);
    },

    /** One ingredient with everything said about it: other names, what a cup of it weighs, whether it is ever bought. */
    food(id: number): Promise<Food> {
      return foodOf(db, id);
    },

    /**
     * Ingredients that look like one food under two names, to ask about once. "same" is a different way of saying
     * one food; "maybe" is a sort of it ("red onion" and "onion"). Pairs the person said to keep apart are left out,
     * and so are names nothing uses.
     */
    async lookAlikes(): Promise<LookAlike[]> {
      const all = (await foodList(db)).filter((food) => food.recipes > 0 || food.in_pantry).map((food) => ({ ...food, words: foodKey(food.name).split(' ').length }));
      const apart = await apartPairs(db);
      const out: LookAlike[] = [];
      for (const [at, a] of all.entries()) {
        for (const b of all.slice(at + 1)) {
          const how = alike(a.name, b.name);
          if (!how || apart(a, b)) continue;
          // The plainer name is the one kept: fewer words, then the one more recipes use, then the older.
          const aKept = a.words !== b.words ? a.words < b.words : a.recipes !== b.recipes ? a.recipes > b.recipes : a.id < b.id;
          const [into, from] = aKept ? [a, b] : [b, a];
          const short = (food: typeof a) => ({ id: food.id, name: food.name, recipes: food.recipes, in_pantry: food.in_pantry });
          out.push({ kind: how, from: short(from), into: short(into) });
        }
      }
      return out;
    },

    /**
     * These two are the same food: the first is joined into the second, and its name is remembered as another name
     * for it. `unadded` names the food when the two pantry amounts could not be added together.
     */
    sayIsSame(fromId: number, intoId: number): Promise<{ food: Food; unadded: string | null }> {
      return atomic(db, async (tx) => {
        const unadded = await joinInto(tx, fromId, intoId);
        return { food: await foodOf(tx, intoId), unadded };
      });
    },

    /** These two are different foods: remembered, so it is never asked again. */
    async sayIsApart(aId: number, bId: number): Promise<void> {
      await atomic(db, async (tx) => {
        const a = await tx.get<{ name: string; key: string }>(`SELECT name, key FROM ingredients WHERE id = ? AND ${mine()}`, [aId]);
        const b = await tx.get<{ id: number }>(`SELECT id FROM ingredients WHERE id = ? AND ${mine()}`, [bId]);
        if (!a || !b) throw new Problem(404, "That ingredient isn't here anymore. It may have been deleted.");
        if (aId === bId) throw new Problem(400, 'Choose two different ingredients');
        await tx.run('DELETE FROM ingredient_names WHERE ingredient_id = ? AND key = ?', [bId, a.key]);
        await tx.run('INSERT INTO ingredient_names (owner_id, ingredient_id, name, key, same, created_at) VALUES (?, ?, ?, ?, 0, ?)', [owner, bId, a.name, a.key, now()]);
      });
    },

    /** Another name for an ingredient ("scallions" for green onions). Recipes and list lines that say it are linked to it. */
    addName(id: number, name: string): Promise<Food> {
      return atomic(db, async (tx) => {
        const row = await tx.get<{ key: string }>(`SELECT key FROM ingredients WHERE id = ? AND ${mine()}`, [id]);
        if (!row) throw new Problem(404, "That ingredient isn't here anymore. It may have been deleted.");
        const tidy = clean(name, 120);
        const key = units.nameKey(tidy ?? '');
        if (!tidy || !key) throw new Problem(400, 'Type the other name');
        if (key === row.key) throw new Problem(400, 'That is already its name');
        const other = await tx.get<{ name: string }>(`SELECT name FROM ingredients WHERE ${mine()} AND key = ? AND id != ?`, [key, id]);
        if (other) throw new Problem(409, `You already have an ingredient called ${other.name}. Join the two instead.`);
        // A name means one food: taught for this one, it stops meaning any other.
        await tx.run(`DELETE FROM ingredient_names WHERE ${mine()} AND key = ? AND (ingredient_id = ? OR same = 1)`, [key, id]);
        await tx.run('INSERT INTO ingredient_names (owner_id, ingredient_id, name, key, same, created_at) VALUES (?, ?, ?, ?, 1, ?)', [owner, id, tidy, key, now()]);
        await linkAgain(tx, goesBy(key));
        return foodOf(tx, id);
      });
    },

    /** Take another name away again. Lines that said it are linked afresh. */
    forgetName(nameId: number): Promise<Food> {
      return atomic(db, async (tx) => {
        const row = await tx.get<{ ingredient_id: number; key: string }>(`SELECT ingredient_id, key FROM ingredient_names WHERE id = ? AND ${mine()}`, [nameId]);
        if (!row) throw new Problem(404, "That name isn't here anymore.");
        await tx.run('DELETE FROM ingredient_names WHERE id = ?', [nameId]);
        await linkAgain(tx, goesBy(row.key));
        return foodOf(tx, row.ingredient_id);
      });
    },

    /** Say a food is never bought (water), or is always in the house (salt), so the list leaves it alone. */
    setBuying(id: number, body: { never_buy?: boolean; staple?: boolean }): Promise<Food> {
      return atomic(db, async (tx) => {
        const food = await foodOf(tx, id);
        await tx.run('UPDATE ingredients SET never_buy = ?, staple = ? WHERE id = ?',
          [(body.never_buy ?? food.never_buy) ? 1 : 0, (body.staple ?? food.staple) ? 1 : 0, id]);
        return foodOf(tx, id);
      });
    },

    /**
     * How two kinds of amount compare for one food: "1 cup is 120 g", "1 can is 15 oz". Said again for the same
     * two kinds, it replaces what was said before, and it comes before the starter number.
     */
    saveMeasure(id: number, body: { unit?: string | null; quantity: number; equals_unit?: string | null }): Promise<Food> {
      return atomic(db, async (tx) => {
        await foodOf(tx, id);
        if (!(body.quantity > 0 && body.quantity < 1e7)) throw new Problem(400, 'The amount is more than 0');
        const measure = { unit: units.canonical(clean(body.unit, 20)), quantity: body.quantity, equals_unit: units.canonical(clean(body.equals_unit, 20)) };
        if (kind(measure.unit) === kind(measure.equals_unit)) throw new Problem(400, 'Pick two different kinds of amount, like a cup and grams.');
        for (const m of await tx.all<{ id: number; unit: string; equals_unit: string }>(`SELECT id, unit, equals_unit FROM ingredient_measures WHERE ingredient_id = ? AND ${mine()}`, [id])) {
          if (pairOf(m) === pairOf(measure)) await tx.run('DELETE FROM ingredient_measures WHERE id = ?', [m.id]);
        }
        await tx.run('INSERT INTO ingredient_measures (owner_id, ingredient_id, unit, quantity, equals_unit, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [owner, id, measure.unit ?? '', measure.quantity, measure.equals_unit ?? '', now()]);
        return foodOf(tx, id);
      });
    },

    deleteMeasure(measureId: number): Promise<Food> {
      return atomic(db, async (tx) => {
        const row = await tx.get<{ ingredient_id: number }>(`SELECT ingredient_id FROM ingredient_measures WHERE id = ? AND ${mine()}`, [measureId]);
        if (!row) throw new Problem(404, "That isn't here anymore.");
        await tx.run('DELETE FROM ingredient_measures WHERE id = ?', [measureId]);
        return foodOf(tx, row.ingredient_id);
      });
    },

    // ---------- recipes ----------

    /**
     * The recipes. `starred` keeps the ones with a star: the household's go-to or the person's own. `goTo` keeps
     * only the household's go-tos (what the connector reads).
     */
    /** `outward`: the list is going to somewhere outside Life Is (an AI app, the assistant), so recipes from a book are left out. */
    async listRecipes(find: { q?: string | null; tag?: number | string | null; starred?: boolean; goTo?: boolean; outward?: boolean } = {}): Promise<RecipeSummary[]> {
      let sql = `SELECT id, title, description, servings, prep_minutes, cook_minutes, updated_at, rating, nutrition, go_to, EXISTS(SELECT 1 FROM recipe_stars s WHERE s.recipe_id = recipes.id AND s.user_id = ?) AS starred, (SELECT p.added_at FROM recipe_photos p WHERE p.recipe_id = recipes.id) AS photo_added_at FROM recipes WHERE ${mine()}`;
      const args: Value[] = [viewer];
      if (find.goTo) sql += ' AND go_to = 1';
      if (find.outward) sql += ` AND ${notFromBook()}`;
      if (find.starred) {
        sql += ' AND (go_to = 1 OR EXISTS(SELECT 1 FROM recipe_stars s WHERE s.recipe_id = recipes.id AND s.user_id = ?))';
        args.push(viewer);
      }
      const asked = find.q ? readSearch(find.q) : null;
      if (find.q && asked?.plain) {
        // The whole text as one piece, with accents and capitals not mattering ("jamon" finds "Jamón").
        const inTitle = anyColumn(['title'], find.q.trim());
        const inLine = anyColumn(['text'], find.q.trim());
        sql += ` AND (${inTitle.sql} OR id IN (SELECT recipe_id FROM recipe_lines WHERE part = 'ingredients' AND ${inLine.sql}))`;
        args.push(...inTitle.args, ...inLine.args);
      } else if (asked) {
        // AND, OR, NOT, + and -, and "quotes" (searchQuery.ts): each word in the title or in any one ingredient line.
        const w = searchWhere(asked, ['title', "(SELECT GROUP_CONCAT(text, char(10)) FROM recipe_lines WHERE recipe_id = recipes.id AND part = 'ingredients')"]);
        sql += ` AND ${w.sql}`;
        args.push(...w.args);
      }
      const rows = await db.all<Omit<RecipeSummary, 'tags' | 'tag_list' | 'has_photo' | 'go_to' | 'starred'> & { go_to: number; starred: number }>(sql + ' ORDER BY title COLLATE NOCASE', args);
      let tag: number | null = null;
      if (typeof find.tag === 'string' && !/^\d+$/.test(find.tag.trim())) {
        // A tag asked for by its name: the top-level one of that name, else any.
        const named = await db.get<{ id: number }>('SELECT id FROM tags WHERE owner_id = ? AND key = ? ORDER BY parent_id IS NOT NULL, id LIMIT 1', [owner, labelKey(find.tag)]);
        if (!named) return [];
        tag = named.id;
      } else if (find.tag != null && find.tag !== '') tag = Number(find.tag);
      const shown = await attachTags(db, owner, 'recipe', await onlyTagged(db, owner, 'recipe', rows, tag));
      return shown.map((row) => ({ ...row, go_to: row.go_to === 1, starred: row.starred === 1, tags: row.tag_list.map((t) => t.name), has_photo: row.photo_added_at !== null }));
    },

    /**
     * Put a star on a recipe, or take it off. "household" is the go-to everyone shares (any adult may set it, the
     * recipes being the household's); "mine" is the person's own and is seen only by them.
     */
    async setStar(id: number, which: 'household' | 'mine', on: boolean): Promise<Recipe> {
      return atomic(db, async (tx) => {
        await readRecipe(tx, id); // 404 unless it is in reach
        if (which === 'household') await tx.run('UPDATE recipes SET go_to = ? WHERE id = ?', [on ? 1 : 0, id]);
        else if (on) await tx.run('INSERT INTO recipe_stars (recipe_id, user_id, starred_at) VALUES (?, ?, ?) ON CONFLICT(recipe_id, user_id) DO NOTHING', [id, viewer, now()]);
        else await tx.run('DELETE FROM recipe_stars WHERE recipe_id = ? AND user_id = ?', [id, viewer]);
        return readRecipe(tx, id);
      });
    },

    /**
     * Meals to suggest, asked for by the person: the household's go-tos first, then their own stars, then the rest,
     * each group in title order. Nothing is suggested unless this is called.
     */
    async suggestMeals(limit = 8): Promise<(RecipeSummary & { star: 'household' | 'mine' | null })[]> {
      if (!(Number.isInteger(limit) && limit >= 1 && limit <= 50)) throw new Problem(400, '1 to 50 recipes');
      const all = await this.listRecipes();
      const rank = (r: RecipeSummary) => (r.go_to ? 0 : r.starred ? 1 : 2);
      return all.map((r) => ({ ...r, star: r.go_to ? 'household' as const : r.starred ? 'mine' as const : null }))
        .sort((a, b) => rank(a) - rank(b) || inOrder(a.title.toLowerCase(), b.title.toLowerCase())).slice(0, limit);
    },

    /** A recipe, with amounts for other servings shown beside the lines when asked. */
    async getRecipe(id: number, servings?: number | null): Promise<Recipe> {
      if (servings != null && !(servings > 0 && servings <= 1000)) throw new Problem(400, 'Servings is a number above 0');
      await mendPointAmounts(db);
      return readRecipe(db, id, servings);
    },

    /**
     * Can this recipe be made from what is in the pantry? A line is had when its food is there, or, on a line with
     * choices, when any one of the choices is. Lines Life Is could not read as a food are left out of the count.
     */
    async canMake(id: number): Promise<{ total: number; have: number; missing: string[] }> {
      await mendPointAmounts(db);
      await readRecipe(db, id);
      const lines = await db.all<{ ingredient_id: number; text: string }>(
        "SELECT ingredient_id, text FROM recipe_lines WHERE recipe_id = ? AND part = 'ingredients' AND is_heading = 0 AND ingredient_id IS NOT NULL ORDER BY sort_order, id", [id]);
      const missing: string[] = [];
      let have = 0;
      for (const line of lines) {
        const choices = readChoices(line.text) ? await choicesOf(db, line) : [{ id: line.ingredient_id as number | null, said: readIngredient(line.text).food.name }];
        let there = false;
        for (const one of choices) if (one.id !== null && await onHand(db, one.id)) { there = true; break; }
        if (there) have += 1;
        else missing.push(choices.map((one) => one.said).join(' or '));
      }
      return { total: lines.length, have, missing };
    },

    /**
     * Every saved recipe's ingredient lines as groups of foods (any one of a group will do), and the foods marked as
     * staples. Read-only; twoWeeks.ts uses it to rank recipes against the pantry.
     */
    async recipeFoods(): Promise<{ recipes: { id: number; title: string; groups: { ids: number[]; names: string[] }[] }[]; staples: number[] }> {
      const rows = await db.all<{ recipe_id: number; ingredient_id: number; text: string; title: string }>(
        `SELECT l.recipe_id, l.ingredient_id, l.text, r.title FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id
         WHERE ${mine('r.owner_id')} AND l.part = 'ingredients' AND l.is_heading = 0 AND l.ingredient_id IS NOT NULL ORDER BY l.recipe_id, l.sort_order, l.id`);
      const byRecipe = new Map<number, { id: number; title: string; groups: { ids: number[]; names: string[] }[] }>();
      for (const line of rows) {
        const one = byRecipe.get(line.recipe_id) ?? { id: line.recipe_id, title: line.title, groups: [] };
        const choices = readChoices(line.text) ? await choicesOf(db, line) : [{ id: line.ingredient_id as number | null, said: readIngredient(line.text).food.said }];
        one.groups.push({ ids: choices.flatMap((c) => (c.id === null ? [] : [c.id])), names: choices.map((c) => c.said) });
        byRecipe.set(line.recipe_id, one);
      }
      const staples = await db.all<{ id: number }>(`SELECT id FROM ingredients WHERE ${mine()} AND staple = 1`);
      return { recipes: [...byRecipe.values()], staples: staples.map((s) => s.id) };
    },

    /**
     * "Cooked it": the recipe was cooked today, with a short line if the person adds one. If marking a planned meal as
     * cooked already put today on the recipe, that entry takes the note instead of a second one being made.
     */
    async cookedIt(id: number, note?: string | null): Promise<RecipeCooked[]> {
      const line = clean(note, 300);
      return atomic(db, async (tx) => {
        await readRecipe(tx, id);
        const auto = await tx.get<{ id: number }>('SELECT id FROM recipe_cooked WHERE recipe_id = ? AND owner_id = ? AND day = ? AND auto = 1 AND note IS NULL ORDER BY id LIMIT 1', [id, owner, today()]);
        if (auto) await tx.run('UPDATE recipe_cooked SET note = ?, auto = 0 WHERE id = ?', [line, auto.id]);
        else await tx.run('INSERT INTO recipe_cooked (owner_id, recipe_id, day, note, auto, created_at) VALUES (?, ?, ?, ?, 0, ?)', [owner, id, today(), line, now()]);
        return cookedOf(tx, id);
      });
    },

    /** Take one cooked day off a recipe. */
    async removeCooked(cookedId: number): Promise<RecipeCooked[]> {
      const row = await db.get<{ recipe_id: number }>(`SELECT recipe_id FROM recipe_cooked WHERE id = ? AND recipe_id IN (SELECT id FROM recipes WHERE ${mine()})`, [cookedId]);
      if (!row) throw new Problem(404, "That isn't here anymore. It may have been removed.");
      await db.run('DELETE FROM recipe_cooked WHERE id = ?', [cookedId]);
      return cookedOf(db, row.recipe_id);
    },

    createRecipe(body: RecipeInput): Promise<Recipe> {
      return atomic(db, async (tx) => readRecipe(tx, await createIn(tx, body)));
    },

    updateRecipe(id: number, body: RecipeInput): Promise<Recipe> {
      return atomic(db, async (tx) => {
        const before = await readRecipe(tx, id);
        const values = recipeValues(body);
        const extra = starsAndNutrition(body);
        if (values[6] === null) values[6] = before.original_text; // editing never throws away the original
        // A recipe from a book stays marked as one: editing "Where it's from" must not make it shareable.
        if ((await tx.get<{ tags: string | null }>('SELECT tags FROM recipes WHERE id = ?', [id]))?.tags === BOOK_FLAG) {
          values[8] = BOOK_FLAG;
          if (!(typeof values[5] === 'string' && values[5].startsWith(BOOK_MARK))) {
            const rest = typeof values[5] === 'string' && values[5].trim() ? values[5].trim() : (before.source_url ?? '').replace(BOOK_MARK, '');
            values[5] = BOOK_MARK + rest;
          }
        }
        await tx.run(
          `UPDATE recipes SET title = ?, description = ?, servings = ?, prep_minutes = ?, cook_minutes = ?, source_url = ?,
           original_text = ?, notes = ?, tags = ?, updated_at = ?, rating = ?, nutrition = ? WHERE id = ?`,
          [...values, now(), extra.rating !== undefined ? extra.rating : before.rating, extra.nutrition !== undefined ? extra.nutrition : before.nutrition, id]);
        await saveLines(tx, id, splitLines(body.ingredients_text, 'ingredients'), splitLines(body.steps_text, 'steps'));
        if (body.equipment !== undefined) await saveEquipment(tx, id, body.equipment);
        await tagsFrom(tx, id, body.tags);
        return readRecipe(tx, id);
      });
    },

    async deleteRecipe(id: number): Promise<void> {
      await db.run(`DELETE FROM recipes WHERE id = ? AND ${mine()}`, [id]); // its picture goes with it
      await unlink(db, 'recipe', id);
    },

    /** Keep a picture of the recipe (JPEG, PNG or WebP), in place of any before. */
    async setPhoto(id: number, bytes: Uint8Array): Promise<Recipe> {
      if (!picturable(bytes)) throw new Problem(400, bytes.length > MAX_THING_PHOTO ? 'That picture is too large to keep' : "That isn't a picture Life Is can keep (JPEG, PNG or WebP)");
      return atomic(db, async (tx) => {
        await readRecipe(tx, id); // 404 unless it is yours
        await keepPhoto(tx, id, bytes);
        return readRecipe(tx, id);
      });
    },

    /** The recipe's picture, or null when it has none. */
    async photo(id: number): Promise<{ type: string; bytes: Uint8Array } | null> {
      const row = await db.get<{ type: string; bytes: Uint8Array }>(
        `SELECT p.type, p.bytes FROM recipe_photos p JOIN recipes r ON r.id = p.recipe_id WHERE p.recipe_id = ? AND ${mine('r.owner_id')}`, [id]);
      if (!row && !(await db.get(`SELECT 1 AS there FROM recipes WHERE id = ? AND ${mine()}`, [id]))) throw new Problem(404, "That recipe isn't here anymore. It may have been deleted.");
      return row ?? null;
    },

    async removePhoto(id: number): Promise<Recipe> {
      return atomic(db, async (tx) => {
        await readRecipe(tx, id);
        await tx.run('DELETE FROM recipe_photos WHERE recipe_id = ?', [id]);
        return readRecipe(tx, id);
      });
    },

    /** Pasted text, or schema.org recipe JSON (one recipe or a list). Each is saved with its original beside it. */
    async importRecipes(text: string): Promise<{ imported: number; recipes: Recipe[] }> {
      const found = readImport(text);
      return atomic(db, async (tx) => {
        const recipes: Recipe[] = [];
        for (const recipe of found) recipes.push(await readRecipe(tx, await createIn(tx, recipe)));
        return { imported: recipes.length, recipes };
      });
    },

    /**
     * What a file from another app holds, and nothing kept: how many recipes, the first few by name, how many
     * are in Life Is already (the same name and first ingredient), and any that couldn't be read.
     */
    async lookOverRecipeFile(file: RecipeFile): Promise<{ found: number; first: string[]; already: number; fresh: number; pictures: number; failed: Unread[] }> {
      const { recipes, failed } = recipesFromFile(file);
      const kept = await keptRecipeKeys(db);
      let already = 0;
      let pictures = 0; // pictures that will be kept: only a new recipe is given one
      for (const one of recipes) {
        if (kept.has(one.key)) already += 1;
        else { kept.add(one.key); if (one.pictured) pictures += 1; } // the same recipe twice in one file is one new recipe
      }
      return { found: recipes.length + failed.length, first: recipes.slice(0, 8).map((one) => one.name), already, fresh: recipes.length - already, pictures, failed };
    },

    /** Keep the new recipes of a file from another app, all in one change. Bringing the same file in again adds nothing. */
    async bringInRecipeFile(file: RecipeFile): Promise<{ found: number; added: number; already: number; pictures: number; failed: Unread[] }> {
      const { recipes, failed } = recipesFromFile(file);
      return atomic(db, async (tx) => {
        const kept = await keptRecipeKeys(tx);
        let added = 0;
        let already = 0;
        let pictures = 0;
        for (const one of recipes) {
          if (kept.has(one.key)) { already += 1; continue; } // a recipe already here is left as it is, with no picture added
          const id = await createIn(tx, one.input);
          // A picture that can't be kept (not a real picture, or too large) leaves the recipe without one; the recipe still comes in.
          if (one.photo && picturable(one.photo)) { await keepPhoto(tx, id, one.photo); pictures += 1; }
          kept.add(one.key);
          added += 1;
        }
        return { found: recipes.length + failed.length, added, already, pictures, failed };
      });
    },

    /**
     * What text pasted out of MealBoard's emails or messages holds, and nothing kept: each recipe (with whether
     * it is in Life Is already, by the same name and first ingredient) and each thing to buy (with whether it is
     * on the list already). A recipe that saving would refuse is named with why.
     */
    async lookOverMealBoardPaste(text: string): Promise<{
      recipes: { title: string; tags: string[]; ingredients: number; already: boolean; why: string | null }[];
      groceries: { text: string; label: string; amount: string | null; note: string | null; already: boolean }[];
      skipped: number;
    }> {
      const read = readMealBoardPaste(text);
      const kept = await keptRecipeKeys(db);
      const recipes = read.recipes.map((input) => {
        let why: string | null = null;
        try { recipeValues(input); } catch (problem) { why = problem instanceof Problem ? problem.message : "It couldn't be read"; }
        const key = recipeKey(input.title, input.ingredients_text);
        const already = why === null && kept.has(key);
        if (why === null) kept.add(key); // the same recipe twice in one paste is one new recipe
        return { title: input.title, tags: input.tags ?? [], ingredients: splitLines(input.ingredients_text, 'ingredients').filter((l) => !l.is_heading).length, already, why };
      });
      const groceries = read.groceries.length ? (await part.lookOverGroceries(read.groceries.join('\n'))).lines : [];
      return { recipes, groceries, skipped: read.skipped };
    },

    /**
     * Keep the recipes found in text pasted out of MealBoard, all in one change, except those whose places in
     * the look-over are in `leave`. A recipe already here is left as it is. Pasting the same text again adds
     * nothing. Its grocery list is added through the pasted-list address, as the look-over showed it.
     */
    async bringInMealBoardPaste(text: string, leave: number[] = []): Promise<{ added: number; already: number; left_out: number; failed: Unread[] }> {
      const read = readMealBoardPaste(text);
      const skip = new Set(leave);
      return atomic(db, async (tx) => {
        const kept = await keptRecipeKeys(tx);
        let added = 0;
        let already = 0;
        let leftOut = 0;
        const failed: Unread[] = [];
        for (const [place, input] of read.recipes.entries()) {
          if (skip.has(place)) { leftOut += 1; continue; }
          try { recipeValues(input); } catch (problem) { failed.push({ name: input.title, why: problem instanceof Problem ? problem.message : "It couldn't be read" }); continue; }
          const key = recipeKey(input.title, input.ingredients_text);
          if (kept.has(key)) { already += 1; continue; }
          await createIn(tx, input);
          kept.add(key);
          added += 1;
        }
        return { added, already, left_out: leftOut, failed };
      });
    },

    /**
     * Recipes found in a book, kept all in one change. Each is marked as from the book ("Book: <title>"), which keeps
     * it private to the household (bookImport.ts). A recipe already here (same name and first ingredient) is left alone.
     */
    async bringInBookRecipes(bookTitle: string, found: RecipeInput[]): Promise<{ added: number; already: number; ids: number[]; failed: Unread[] }> {
      if (found.length > MAX_BOOK_RECIPES) throw new Problem(400, `Keep it to ${MAX_BOOK_RECIPES} recipes at a time`);
      const source = cut(`${BOOK_MARK}${bookTitle.trim() || 'a book'}`, 1000);
      return atomic(db, async (tx) => {
        const kept = await keptRecipeKeys(tx);
        const ids: number[] = [];
        const failed: Unread[] = [];
        let already = 0;
        for (const one of found) {
          const input: RecipeInput = { title: one.title, description: one.description ?? null, servings: one.servings ?? null, prep_minutes: one.prep_minutes ?? null,
            cook_minutes: one.cook_minutes ?? null, ingredients_text: one.ingredients_text ?? null, steps_text: one.steps_text ?? null, notes: one.notes ?? null, source_url: source };
          try { recipeValues(input); } catch (problem) { failed.push({ name: String(one.title ?? '').slice(0, 100), why: problem instanceof Problem ? problem.message : "It couldn't be read" }); continue; }
          const key = recipeKey(input.title, input.ingredients_text);
          if (kept.has(key)) { already += 1; continue; }
          ids.push(await createIn(tx, input, true));
          kept.add(key);
        }
        return { added: ids.length, already, ids, failed };
      });
    },

    /**
     * Every recipe as a Nextcloud Cookbook folder (recipe.json in a folder named after it). Put them in the
     * Recipes folder in your Nextcloud and the Cookbook app shows them. The place Life Is runs turns these
     * into a zip or writes them to a folder.
     */
    async exportRecipes(): Promise<ExportFile[]> {
      const files: ExportFile[] = [];
      const used = new Set<string>();
      // Recipes from a book stay private to the household, so they are never put in a download made to share.
      for (const { id } of await db.all<{ id: number }>(`SELECT id FROM recipes WHERE ${mine()} AND ${notFromBook()} ORDER BY id`)) {
        const recipe = await readRecipe(db, id);
        const name = folderName(recipe.title, used);
        files.push({ path: `Recipes/${name}/recipe.json`, text: JSON.stringify(toSchemaOrg(recipe), null, 2) });
        if (recipe.original_text) files.push({ path: `Recipes/${name}/original.txt`, text: recipe.original_text });
      }
      return files;
    },

    // ---------- pantry ----------

    /**
     * `opening`: the person opened the pantry page, so Kitchen > Fridge and > Freezer are made now if they are not yet.
     * Other readers (the front page, search, "Don't forget") only make them once there is food in the pantry.
     */
    async listPantry(opening = false): Promise<{ items: (PantryItem & { tag_list?: TagRef[] })[]; low: string[]; expiring: string[]; fridges: { id: number; path: string }[]; snap_on: boolean }> {
      if (opening || await db.get('SELECT 1 AS x FROM pantry WHERE owner_id = ? LIMIT 1', [owner])) await firstPantryUse(db);
      const rows = await pantryRows(db);
      // Each food's tags, the ones this person can see, on its pantry line.
      const onFood = await tagsOnto(db, owner, 'food', [...new Set(rows.map((row) => row.ingredient_id))]);
      const items = rows.map((row) => ({ ...row, tag_list: onFood.get(row.ingredient_id) ?? [] }));
      return {
        items,
        low: items.filter((item) => item.low).map((item) => item.name),
        fridges: await fridgePlaces(db),
        snap_on: await snapOn(db),
        // A food used up to 0 has nothing left to go off.
        expiring: items.filter((item) => item.days_left !== null && item.days_left <= 3 && item.quantity !== 0).map((item) => item.name),
      };
    },

    /** Set what you have of an ingredient (adding it to the pantry if it's new). */
    async savePantry(body: PantryInput): Promise<PantryItem> {
      if (body.quantity != null && !(body.quantity >= 0 && body.quantity < 1e7)) throw new Problem(400, 'The amount is 0 or more');
      if (body.location != null && !LOCATIONS.includes(body.location)) throw new Problem(400, "That isn't a place Life Is knows.");
      if (body.expires_on) dayNumber(body.expires_on);
      if (body.frozen_on) dayNumber(body.frozen_on);
      await firstPantryUse(db);
      return atomic(db, async (tx) => {
        const ingredient = await ingredientId(tx, body.name, 'said');
        if (!ingredient) throw new Problem(400, 'Say what it is');
        // The place: one of the person's own places, or (from older callers) the old fridge and freezer. Left out: unchanged.
        let place: number | null | undefined;
        if (body.place_id !== undefined) {
          place = body.place_id;
          if (place !== null && !(await tx.get('SELECT id FROM places WHERE id = ? AND owner_id = ?', [place, owner]))) throw new Problem(404, "That place isn't one of yours");
        } else if (body.location !== undefined) {
          place = body.location === 'fridge' ? await kitchenSpot(tx, 'Fridge', false) : body.location === 'freezer' ? await kitchenSpot(tx, 'Freezer', false) : null;
        }
        // One row per ingredient for the whole household: if another adult already keeps it, that row is the one changed.
        const there = await tx.get<{ id: number; place_id: number | null; location: string | null; unit: string | null; quantity: number | null }>(`SELECT id, place_id, location, unit, quantity FROM pantry WHERE ${mine()} AND ingredient_id = ? ORDER BY owner_id = ? DESC, id LIMIT 1`, [ingredient, owner]);
        const splitNow = there ? Boolean(await tx.get('SELECT 1 AS x FROM pantry_batches WHERE pantry_id = ? LIMIT 1', [there.id])) : false;
        if (there && splitNow) {
          // A split food keeps its parts. Only the amount, its unit and the low amount are set here; each part's place and days are set on the part.
          const unit = units.canonical(body.unit);
          if (unit !== there.unit || body.quantity == null) throw new Problem(400, 'This food is kept in batches, so its unit cannot change here and its amount cannot be cleared. Change each batch instead.');
          await tx.run('UPDATE pantry SET low_at = ?, about = 0, updated_at = ? WHERE id = ?', [body.low_at ?? null, now(), there.id]);
          if (body.quantity !== there.quantity) {
            await tx.run('UPDATE pantry SET quantity = ? WHERE id = ?', [body.quantity, there.id]);
            await reshape(tx, there.id, body.quantity);
          }
        } else if (there) {
          // An amount the person typed is exact, whatever it was before.
          await tx.run(
            'UPDATE pantry SET quantity = ?, unit = ?, about = 0, location = ?, place_id = ?, expires_on = ?, low_at = ?, frozen_on = CASE WHEN ? = 1 THEN ? ELSE frozen_on END, updated_at = ? WHERE id = ?',
            [body.quantity ?? null, units.canonical(body.unit), body.location !== undefined ? body.location : there.location, place !== undefined ? place : there.place_id,
              body.expires_on || null, body.low_at ?? null, body.frozen_on !== undefined ? 1 : 0, body.frozen_on || null, now(), there.id]);
        } else {
          await tx.run(
            'INSERT INTO pantry (owner_id, ingredient_id, quantity, unit, location, place_id, expires_on, low_at, frozen_on, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [owner, ingredient, body.quantity ?? null, units.canonical(body.unit), body.location ?? null, place ?? null, body.expires_on || null,
              body.low_at ?? null, body.frozen_on || null, now()]);
        }
        return (await pantryRows(tx)).find((item) => item.ingredient_id === ingredient)!;
      });
    },

    /**
     * Recipes for what is about to run out: the pantry items whose use-by day is today or within `days`. Food past its
     * date is never suggested or counted as something you have: the pantry marks it, and the person decides.
     * With them come the recipes that use them, most first, then the ones whose other ingredients the pantry already has.
     * Ingredients are matched the way the grocery list does: by the ingredient a recipe line was read as.
     */
    async useItUp(days = 5, limit = 12): Promise<UseItUp> {
      if (!(Number.isInteger(days) && days >= 0 && days <= 60)) throw new Problem(400, '0 to 60 days');
      const pantry = (await pantryRows(db)).filter((p) => p.days_left === null || p.days_left >= 0);
      const soonItems = pantry.filter((p) => p.days_left !== null && p.days_left <= days && p.quantity !== 0).sort((a, b) => a.days_left! - b.days_left! || inOrder(a.name.toLowerCase(), b.name.toLowerCase()));
      const soon = new Map(soonItems.map((p) => [p.ingredient_id, p]));
      const have = new Set(pantry.filter((p) => p.quantity !== 0).map((p) => p.ingredient_id));
      if (soon.size === 0) return { soon: [], suggestions: [] };
      const lines = await db.all<{ recipe_id: number; ingredient_id: number; text: string; title: string; servings: number | null }>(
        `SELECT DISTINCT l.recipe_id, l.ingredient_id, l.text, r.title, r.servings FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id
         WHERE ${mine('r.owner_id')} AND l.part = 'ingredients' AND l.is_heading = 0 AND l.ingredient_id IS NOT NULL`);
      // Each line is a group of foods, any one of which will do (one food for an ordinary line).
      const byRecipe = new Map<number, { title: string; servings: number | null; groups: Map<string, number[]> }>();
      for (const line of lines) {
        const one = byRecipe.get(line.recipe_id) ?? { title: line.title, servings: line.servings, groups: new Map<string, number[]>() };
        const group = readChoices(line.text) ? (await choicesOf(db, line)).flatMap((c) => (c.id === null ? [] : [c.id])) : [line.ingredient_id];
        one.groups.set([...group].sort((a, b) => a - b).join(','), group);
        byRecipe.set(line.recipe_id, one);
      }
      const suggestions = [...byRecipe.entries()].flatMap(([recipe_id, r]) => {
        const groups = [...r.groups.values()];
        const soonOf = (group: number[]) => group.find((id) => soon.has(id));
        const uses = [...new Set(groups.flatMap((g) => { const id = soonOf(g); return id === undefined ? [] : [id]; }))].map((id) => soon.get(id)!).sort((a, b) => a.days_left! - b.days_left!);
        if (uses.length === 0) return [];
        const others = groups.filter((g) => soonOf(g) === undefined);
        return [{ recipe_id, title: r.title, servings: r.servings, uses: uses.map((p) => p.name), have_others: others.filter((g) => g.some((id) => have.has(id))).length, other_total: others.length }];
      }).sort((a, b) => b.uses.length - a.uses.length || b.have_others - a.have_others || a.other_total - b.other_total || inOrder(a.title.toLowerCase(), b.title.toLowerCase()));
      return { soon: soonItems.map((p) => ({ name: p.name, days_left: p.days_left! })), suggestions: suggestions.slice(0, limit) };
    },

    /** What a scanned barcode is, as the grocery list knows it, and whether that is in the pantry. Asks nobody outside. */
    async scanForPantry(code: string): Promise<PantryScan> {
      const barcode = barcodeKey(code);
      if (!/^[0-9A-Z]{4,40}$/.test(barcode)) throw new Problem(400, "That isn't a barcode");
      const found = await db.get<{ id: number; name: string; product: string | null; size_quantity: number | null; size_unit: string | null; usual_quantity: number | null; usual_unit: string | null }>(
        `SELECT i.id, i.name, b.label AS product, b.size_quantity, b.size_unit, i.usual_size_quantity AS usual_quantity, i.usual_size_unit AS usual_unit
         FROM ingredient_barcodes b JOIN ingredients i ON i.id = b.ingredient_id WHERE ${mine('b.owner_id')} AND b.barcode = ? ORDER BY b.owner_id = ? DESC LIMIT 1`, [barcode, owner]);
      if (!found) return { barcode, ingredient: null, in_pantry: null };
      const size = found.size_quantity !== null ? units.amount(found.size_quantity, found.size_unit) : units.amount(found.usual_quantity, found.usual_unit);
      return {
        barcode, ingredient: { id: found.id, name: found.name, product: found.product, size },
        in_pantry: (await pantryRows(db)).find((p) => p.ingredient_id === found.id) ?? null,
      };
    },

    /**
     * Put what was scanned in the pantry: more of it when it's there. A barcode not seen before needs the
     * ingredient it is (one of yours by `ingredient_id`, or a `name`), and is remembered from then on. The amount
     * left out is the usual size of that product; null is "some".
     */
    async addScanned(body: { code: string; quantity?: number | null; unit?: string | null; ingredient_id?: number | null; name?: string | null; product?: string | null; size?: string | null; needs_name?: boolean; place_id?: number | null }):
      Promise<{ item: PantryItem; learned: boolean; added: PantryAdded }> {
      const barcode = barcodeKey(body.code);
      if (!/^[0-9A-Z]{4,40}$/.test(barcode)) throw new Problem(400, "That isn't a barcode");
      if (body.quantity != null && !(body.quantity > 0 && body.quantity < 1e7)) throw new Problem(400, 'The amount is more than 0');
      const packet = sizeOf(body.size);
      return atomic(db, async (tx) => {
        const known = await tx.get<{ ingredient_id: number; size_quantity: number | null; size_unit: string | null; usual_quantity: number | null; usual_unit: string | null }>(
          `SELECT b.ingredient_id, b.size_quantity, b.size_unit, i.usual_size_quantity AS usual_quantity, i.usual_size_unit AS usual_unit
           FROM ingredient_barcodes b JOIN ingredients i ON i.id = b.ingredient_id WHERE ${mine('b.owner_id')} AND b.barcode = ? ORDER BY b.owner_id = ? DESC LIMIT 1`, [barcode, owner]);
        let ingredient = known?.ingredient_id ?? null;
        if (ingredient === null) {
          if (body.ingredient_id != null) {
            if (!(await tx.get(`SELECT id FROM ingredients WHERE id = ? AND ${mine()}`, [body.ingredient_id]))) throw new Problem(404, "That isn't one of your ingredients");
            ingredient = body.ingredient_id;
          } else {
            const before = await tx.get<{ id: number }>('SELECT id FROM ingredients WHERE owner_id = ? AND key = ?', [owner, units.nameKey(body.name ?? '')]);
            ingredient = await ingredientId(tx, body.name ?? '', 'said');
            // Only a food made by this scan is flagged: one you already had keeps the name you gave it.
            if (ingredient !== null && !before && body.needs_name) await tx.run('UPDATE ingredients SET needs_name = 1 WHERE id = ?', [ingredient]);
          }
          if (ingredient === null) throw new Problem(400, 'Say what it is');
          await tx.run(
            'INSERT INTO ingredient_barcodes (owner_id, barcode, ingredient_id, label, size_quantity, size_unit, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [owner, barcode, ingredient, clean(body.product, 200), packet?.quantity ?? null, packet?.unit ?? null, now()]);
        }
        // The amount: what was said; else the size of this product; else the usual size; else "some".
        const usual = known?.size_quantity != null ? { quantity: known.size_quantity, unit: known.size_unit }
          : known?.usual_quantity != null ? { quantity: known.usual_quantity, unit: known.usual_unit } : packet;
        const quantity = body.quantity !== undefined ? body.quantity : (usual?.quantity ?? null);
        const unit = body.quantity != null ? (body.unit ?? null) : body.quantity === null ? null : (usual?.unit ?? null);
        const was = await pantryRow(tx, ingredient);
        const wasThere = Boolean(was);
        const before = { parts: was ? await draftsOf(tx, was) : [], total: was?.quantity ?? null, wasNew: !was || was.quantity === 0 };
        await addToPantry(tx, ingredient, quantity, unit);
        // Scanned into a place: what came in is kept there.
        if (body.place_id != null) {
          if (!(await tx.get('SELECT id FROM places WHERE id = ? AND owner_id = ?', [body.place_id, owner]))) throw new Problem(404, "That place isn't one of yours");
          await placeAdded(tx, ingredient, before, body.place_id);
        }
        const item = (await pantryRows(tx)).find((p) => p.ingredient_id === ingredient)!;
        return { item, learned: !known, added: { ingredient_id: ingredient, quantity, unit: units.canonical(unit), was_new: !wasThere } };
      });
    },

    /**
     * Take back what one scan put in: the same amount comes off, so scans made since stay. The pantry item is kept.
     * With no amount to take (a scan that added "some") the item goes to none left only if that scan made it.
     * `undone` is false when the pantry can't tell how to take that amount off (its unit changed since).
     */
    async takeBackScanned(body: PantryAdded): Promise<{ item: PantryItem | null; undone: boolean }> {
      if (body.quantity != null && !(body.quantity > 0 && body.quantity < 1e7)) throw new Problem(400, 'The amount is more than 0');
      return atomic(db, async (tx) => {
        const row = await tx.get<PantryRow>(`SELECT * FROM pantry WHERE ${mine()} AND ingredient_id = ? ORDER BY owner_id = ? DESC, id LIMIT 1`, [body.ingredient_id, owner]);
        if (!row) return { item: null, undone: false };
        let undone: boolean;
        if (body.quantity == null) {
          undone = body.was_new && row.quantity === null;
          if (undone) await tx.run('UPDATE pantry SET quantity = 0, updated_at = ? WHERE id = ?', [now(), row.id]);
        } else {
          // Taking a scan back is exact or not at all: an estimate would spoil an amount set by hand since.
          undone = (await takeFromPantry(tx, body.ingredient_id, body.quantity, body.unit, true)) !== null;
        }
        return { item: (await pantryRows(tx)).find((p) => p.ingredient_id === body.ingredient_id) ?? null, undone };
      });
    },

    /**
     * Put something in a place (a shelf, a drawer, the fridge): more of it goes in the pantry, and what went in is kept at that
     * place. Food already kept elsewhere stays there; only the added amount is at this place. Going into a freezer counts it as frozen today.
     */
    async putIn(body: { name: string; quantity?: number | null; unit?: string | null; place_id?: number | null; said?: string | null }): Promise<{ item: PantryItem; was_new: boolean; added: PantryAdded }> {
      if (body.quantity != null && !(body.quantity > 0 && body.quantity < 1e7)) throw new Problem(400, 'The amount is more than 0');
      await firstPantryUse(db);
      return atomic(db, async (tx) => {
        if (body.place_id != null && !(await tx.get('SELECT id FROM places WHERE id = ? AND owner_id = ?', [body.place_id, owner]))) throw new Problem(404, "That place isn't one of yours");
        const ingredient = await ingredientId(tx, body.name, 'said');
        if (!ingredient) throw new Problem(400, 'Say what it is');
        const was = await pantryRow(tx, ingredient);
        // Food used up (0 left) and bought again starts over, as new food.
        const before = { parts: was ? await draftsOf(tx, was) : [], total: was?.quantity ?? null, wasNew: !was || was.quantity === 0 };
        // What the receipt printed ("MLK 2% GAL") is remembered as this food, so the next receipt knows it.
        const printed = body.said ? units.nameKey(body.said) : '';
        if (printed && printed !== units.nameKey(body.name)) {
          await tx.run('INSERT OR IGNORE INTO ingredient_names (owner_id, ingredient_id, name, key, same, created_at) VALUES (?, ?, ?, ?, 1, ?)', [owner, ingredient, cut(body.said!, 120), printed, now()]);
        }
        await putAmount(tx, { name: body.name, quantity: body.quantity ?? null, unit: body.unit ?? null }, true);
        // Bought again with no amount: "some", not still none.
        if (was && was.quantity === 0 && body.quantity == null) await tx.run('UPDATE pantry SET quantity = NULL, unit = NULL WHERE id = ?', [was.id]);
        if (body.place_id != null) await placeAdded(tx, ingredient, before, body.place_id);
        return {
          item: (await pantryRows(tx)).find((p) => p.ingredient_id === ingredient)!, was_new: before.wasNew,
          added: { ingredient_id: ingredient, quantity: body.quantity ?? null, unit: body.quantity != null ? units.canonical(body.unit ?? null) : null, was_new: before.wasNew },
        };
      });
    },

    /**
     * For a store receipt's lines: what each is called (matched to a food or thing already kept, else tidied: "MILK 2% GAL" is "Milk"),
     * whether it is food, whether it was already put away (from the grocery list, or a trip in the last week), where that food or thing
     * was kept last time, and whether it is usually kept cold. Nothing is changed and nothing is made.
     * A line that is not food (soap, paper towels, batteries) is offered as a supply: it is kept as a thing, never in the pantry.
     */
    async receiptLook(lines: { text: string; quantity?: number | null }[]): Promise<{ lines: { index: number; said: string; name: string; quantity: number | null; kind: 'food' | 'not_food' | 'unreadable'; already: boolean; place_id: number | null; place: string | null; cold: Cold | null; matched: boolean }[] }> {
      if (lines.length > 200) throw new Problem(400, 'That receipt has too many lines');
      const put = await db.all<{ id: number; label: string }>(`SELECT id, label FROM grocery WHERE ${mine()} AND done = 1 AND put_away = 1`);
      const trips = await db.all<{ id: number; label: string }>(
        `SELECT 1000000000 + i.id AS id, i.label FROM trip_items i JOIN shopping_trips t ON t.id = i.trip_id WHERE ${mine('t.owner_id')} AND t.day >= ?`, [addDays(today(), -7)]);
      const ties = tieToList(lines.map((l) => ({ text: l.text })), [...put, ...trips]);
      const paths = placePaths(await db.all(`SELECT id, parent_id, name, note FROM places WHERE ${mine('owner_id')}`));
      const foods = await db.all<{ id: number; name: string; aisle: string | null }>(`SELECT id, name, aisle FROM ingredients WHERE ${mine()} ORDER BY owner_id = ? DESC, id`, [owner]);
      const things = await db.all<{ name: string; place_id: number | null }>(
        'SELECT i.name, i.place_id FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.owner_id = ? AND k.guard IS NULL ORDER BY i.place_id IS NULL, i.id DESC', [owner]);
      const best = <T extends { name: string }>(text: string, list: T[]): T | undefined => {
        let top: T | undefined; let score = 0.85;
        for (const one of list) { const fit = likeness(text, one.name); if (fit > score || (fit === score && top && one.name.length < top.name.length)) { top = one; score = fit; } }
        return top;
      };
      const out = [];
      for (let index = 0; index < lines.length; index += 1) {
        const said = clean(lines[index]!.text, 200) ?? '';
        const tidy = tidyReceiptName(said);
        const letters = (said.match(/[A-Za-z]/g) ?? []).length;
        let kind: 'food' | 'not_food' | 'unreadable' = snapRule(said) === 'no' ? 'not_food' : tidy.replace(/[^A-Za-z]/g, '').length < 3 || letters < said.replace(/\s/g, '').length / 2 ? 'unreadable' : 'food';
        let name = tidy || said;
        let matched = false;
        let placeId: number | null = null;
        let aisle: string | null = null;
        if (kind !== 'unreadable') {
          const known = await findFood(db, named(said)) ?? best(tidy, foods)?.id ?? null;
          const food = known !== null ? foods.find((f) => f.id === known) : undefined;
          const thing = best(tidy, things);
          if (kind === 'food' && food) { name = food.name; matched = true; aisle = food.aisle; placeId = (await pantryRow(db, food.id))?.place_id ?? null; }
          else if (kind === 'food' && thing) { kind = 'not_food'; name = thing.name; matched = true; placeId = thing.place_id; }
          else if (kind === 'not_food' && thing) { name = thing.name; matched = true; placeId = thing.place_id; }
        }
        const q = lines[index]!.quantity;
        out.push({
          index, said, name, quantity: q != null && q > 1 && Number.isInteger(q) ? q : null, kind, already: ties[index]!.id !== null,
          place_id: placeId, place: placeId !== null ? paths.get(placeId) ?? null : null, cold: kind === 'food' ? guessCold(`${said} ${name}`, aisle) : null, matched,
        });
      }
      return { lines: out };
    },

    /** For the AI connector: put more of something in the pantry (a new one is made). Sets no day and no place. */
    async addPantryAmount(body: { name: string; quantity?: number | null; unit?: string | null; place_id?: number | null; expires_on?: string | null }): Promise<{ item: PantryItem; was_new: boolean; placed: boolean; dated: 'set' | 'kept' | null }> {
      if (body.quantity != null && !(body.quantity > 0 && body.quantity < 1e7)) throw new Problem(400, 'The amount is more than 0');
      if (body.expires_on) dayNumber(body.expires_on);
      return atomic(db, (tx) => putAmount(tx, body));
    },

    /**
     * For the AI connector: set how much of something already in the pantry there is. Only the amount changes (and
     * its unit when one is given); 0 is "used up" and the item stays. Null when it is not in the pantry. Never deletes.
     */
    async setPantryAmount(body: { name: string; quantity: number; unit?: string | null }): Promise<PantryItem | null> {
      if (!(body.quantity >= 0 && body.quantity < 1e7)) throw new Problem(400, 'The amount is 0 or more');
      return atomic(db, async (tx) => {
        const found = await findFood(tx, named(body.name));
        const row = found !== null ? await pantryRow(tx, found) : undefined;
        if (found === null || !row) return null;
        const unit = body.quantity === 0 || body.unit == null ? row.unit : units.canonical(body.unit);
        await tx.run('UPDATE pantry SET quantity = ?, unit = ?, about = 0, updated_at = ? WHERE id = ?', [body.quantity, unit, now(), row.id]);
        if (unit === row.unit) await reshape(tx, row.id, body.quantity);
        else await tx.run('DELETE FROM pantry_batches WHERE pantry_id = ?', [row.id]);
        return (await pantryRows(tx)).find((p) => p.ingredient_id === found)!;
      });
    },

    /**
     * One of the person's places, by the name they say: its full path ("Kitchen › Freezer") or a name only one place has.
     * Says in words when there is no such place or the name fits more than one. Used by the AI connector.
     */
    async findPlace(name: string): Promise<number> {
      await firstPantryUse(db);
      const said = name.trim().toLowerCase().replace(/\s*(>|›|\/)\s*/g, ' › ');
      const paths = [...placePaths(await db.all(`SELECT id, parent_id, name, note FROM places WHERE ${mine('owner_id')}`)).entries()];
      const whole = paths.filter(([, path]) => path.toLowerCase() === said);
      const last = paths.filter(([, path]) => path.split(' › ').pop()!.toLowerCase() === said);
      const hit = whole.length === 1 ? whole : whole.length === 0 ? last : [];
      if (hit.length === 1) return hit[0]![0];
      if (whole.length + last.length > 1) throw new Problem(400, `More than one place is called "${name.trim()}". Use the full name, like "Kitchen › Freezer". Nothing was added.`);
      throw new Problem(400, `There is no place called "${name.trim()}". Nothing was added.`);
    },

    /**
     * Split one batch of a food in two: `quantity` of it becomes its own batch, with the same place and days. Nothing moves yet.
     * A food is only ever split when the person asks (Split, or Move, Opened).
     */
    async splitBatch(id: number, body: { batch_id?: number | null; quantity: number }): Promise<PantryItem> {
      return atomic(db, async (tx) => {
        const { row, parts, at, unknown } = await oneBatch(tx, id, body.batch_id);
        if (unknown) throw new Problem(400, 'This food has no amount yet, so it cannot be split. Set an amount first.');
        const piece = pieceOff(at, body.quantity, true);
        await writeBatches(tx, row, [...parts, piece]);
        return (await pantryRows(tx)).find((p) => p.id === id)!;
      });
    },

    /**
     * Move some of a batch (or all of it) to another place. The moved amount is its own batch there. Out of a freezer into a
     * fridge place it is thawing: it gets a use-by day counted from today by the kind of food (see thaw.ts). Into a freezer it is frozen today.
     */
    async moveBatch(id: number, body: { batch_id?: number | null; quantity?: number | null; place_id: number }): Promise<PantryItem> {
      await firstPantryUse(db);
      return atomic(db, (tx) => moveBatchTx(tx, id, body));
    },

    /**
     * A batch was opened today. With a day, that is its use-by day (the person's, which may be the suggestion or their own).
     * With none, the day comes from the built-in list of foods (and the earlier of that and a printed day wins); a food that is not on
     * the list keeps what it had. With `quantity` less than the batch, that much is opened and split off (1 of 3 jars).
     */
    async openBatch(id: number, body: { batch_id?: number | null; quantity?: number | null; expires_on?: string | null }): Promise<PantryItem> {
      if (body.expires_on) dayNumber(body.expires_on);
      return atomic(db, async (tx) => {
        const { row, parts, at, name, unknown } = await oneBatch(tx, id, body.batch_id);
        const opening = !unknown && body.quantity != null && body.quantity < at.quantity - 1e-9 ? pieceOff(at, body.quantity, false) : at;
        if (opening !== at) { at.quantity = rounded(at.quantity - opening.quantity, 4); parts.push(opening); }
        opening.opened_on = today();
        // A day given is the day. A day given as none leaves what it had. No word at all: the built-in list suggests one.
        if (body.expires_on) opening.expires_on = body.expires_on;
        else if (body.expires_on === undefined) {
          const days = openedUseByDays(name);
          if (days !== null) opening.expires_on = earliest([opening.expires_on, addDays(today(), days)]);
        }
        const same = parts.find((d) => d !== opening && sameDays(d, opening));
        if (same) { same.quantity = rounded(same.quantity + opening.quantity, 4); parts.splice(parts.indexOf(opening), 1); }
        await finish(tx, row, parts, unknown);
        return (await pantryRows(tx)).find((p) => p.id === id)!;
      });
    },

    /** Change one batch: its amount (0 takes it off) or its use-by day (null clears it). */
    async changeBatch(id: number, body: { batch_id?: number | null; quantity?: number | null; expires_on?: string | null }): Promise<PantryItem> {
      if (body.expires_on) dayNumber(body.expires_on);
      if (body.quantity != null && !(body.quantity >= 0 && body.quantity < 1e7)) throw new Problem(400, 'The amount is 0 or more');
      return atomic(db, async (tx) => {
        const { row, parts, at } = await oneBatch(tx, id, body.batch_id);
        if (body.quantity != null) at.quantity = body.quantity;
        if (body.expires_on !== undefined) at.expires_on = body.expires_on || null;
        if (parts.length === 1 && at.id === 0) {
          await tx.run('UPDATE pantry SET quantity = ?, about = CASE WHEN ? THEN 0 ELSE about END, expires_on = ?, updated_at = ? WHERE id = ?', [body.quantity ?? row.quantity, body.quantity != null ? 1 : 0, at.expires_on, now(), id]);
        } else await writeBatches(tx, row, parts);
        return (await pantryRows(tx)).find((p) => p.id === id)!;
      });
    },

    /**
     * A use-by day from the trip card, for food just put away, inside the caller's transaction. It goes on the part
     * new groceries go to: the only batch, or for a split food the part chosen as when adding. That part's day is the card's
     * to change when there is none, it is past, or the card put it there (`previous`). Otherwise older food there has a day
     * still to come, and the sooner of the two is kept. Returns false when the food isn't in the pantry.
     */
    async datePutAway(tx: Queries, ingredient: number, useBy: string | null, previous: string | null): Promise<boolean> {
      reach = await reachOf(tx, owner);
      const row = await pantryRow(tx, ingredient);
      if (!row) return false;
      const split = (await draftsOf(tx, row)).filter((d) => d.id > 0);
      const at = split.length > 1 ? await addTarget(tx, row, split) : null;
      const was = at ? at.expires_on : row.expires_on;
      const ours = was === null || was < today() || was === previous;
      const next = ours ? useBy : useBy !== null && useBy < was! ? useBy : was;
      if (next === was) return true;
      if (at) {
        at.expires_on = next;
        await writeBatches(tx, row, split);
      } else await tx.run('UPDATE pantry SET expires_on = ?, updated_at = ? WHERE id = ?', [next, now(), row.id]);
      return true;
    },

    /**
     * What checkout would do with each of these lines in the buggy, inside the caller's transaction or not: already in
     * the pantry (ticked off with "put away"), going in (with how much), or skipped because there is no pantry food
     * to put it in (not food) or the food is one that is never bought. Nothing is changed.
     */
    async checkoutLines(q: Queries, ids: number[]): Promise<Map<number, { pantry: 'in' | 'will' | 'not_food' | 'never_buy'; adds: string }>> {
      reach = await reachOf(q, owner);
      const out = new Map<number, { pantry: 'in' | 'will' | 'not_food' | 'never_buy'; adds: string }>();
      for (const id of ids) {
        const item = await q.get<GroceryRow>(`SELECT g.*, NULL AS aisle FROM grocery g WHERE id = ? AND ${mine('g.owner_id')}`, [id]);
        if (!item) continue;
        if (item.put_away) { out.set(id, { pantry: 'in', adds: '' }); continue; }
        const food = item.ingredient_id ? await q.get<{ never_buy: number }>('SELECT never_buy FROM ingredients WHERE id = ?', [item.ingredient_id]) : undefined;
        if (!food) { out.set(id, { pantry: 'not_food', adds: '' }); continue; }
        if (food.never_buy) { out.set(id, { pantry: 'never_buy', adds: '' }); continue; }
        const bought = await boughtAmount(q, item);
        out.set(id, { pantry: 'will', adds: bought.quantity !== null ? units.amount(bought.quantity, bought.unit) : 'some' });
      }
      return out;
    },

    /**
     * Checkout: put these lines of the buggy in the pantry, inside the caller's transaction, the same way ticking a line
     * off does. A line already put away is left alone, so nothing goes in twice. A line with no pantry food, or a food
     * that is never bought, is skipped and said so. `bought` is what really came home, when the person fixed it.
     */
    async putAwayLines(tx: Queries, lines: { id: number; bought?: { quantity: number | null; unit?: string | null } | null }[]):
      Promise<{ moved: { id: number; ingredient_id: number; name: string; added: string; now: string }[]; skipped: { id: number; label: string; why: 'not_food' | 'never_buy' }[] }> {
      reach = await reachOf(tx, owner);
      const moved: { id: number; ingredient_id: number; name: string; added: string; now: string }[] = [];
      const skipped: { id: number; label: string; why: 'not_food' | 'never_buy' }[] = [];
      for (const line of lines) {
        const item = await tx.get<GroceryRow>(`SELECT g.*, NULL AS aisle FROM grocery g WHERE id = ? AND ${mine('g.owner_id')}`, [line.id]);
        if (!item || !item.done || item.put_away) continue;
        const food = item.ingredient_id ? await tx.get<{ never_buy: number }>('SELECT never_buy FROM ingredients WHERE id = ?', [item.ingredient_id]) : undefined;
        if (!food || food.never_buy) { skipped.push({ id: item.id, label: item.label, why: food ? 'never_buy' : 'not_food' }); continue; }
        const bought = await boughtAmount(tx, item, line.bought);
        await addToPantry(tx, item.ingredient_id!, bought.quantity, bought.unit);
        const there = (await pantryRows(tx)).find((p) => p.ingredient_id === item.ingredient_id);
        await tx.run('UPDATE grocery SET put_away = 1 WHERE id = ?', [item.id]);
        moved.push({ id: item.id, ingredient_id: item.ingredient_id!, name: there?.name ?? item.label, added: bought.quantity !== null ? units.amount(bought.quantity, bought.unit) : 'some', now: there?.amount ?? '' });
      }
      return { moved, skipped };
    },

    async deletePantry(id: number): Promise<void> {
      await db.run(`DELETE FROM pantry WHERE id = ? AND ${mine()}`, [id]);
    },

    // ---------- the week's meals ----------

    async listPlan(start: string, days = 7): Promise<PlannedMeal[]> {
      return planRows(db, ...planWindow(start, days));
    },

    /** Several meals on the Week, all added or none. */
    async addPlans(bodies: PlanInput[]): Promise<PlannedMeal[]> {
      for (const body of bodies) checkPlan(body);
      return atomic(db, async (tx) => {
        const out: PlannedMeal[] = [];
        for (const body of bodies) out.push(await planIn(tx, body));
        return out;
      });
    },

    async addPlan(body: PlanInput): Promise<PlannedMeal> {
      checkPlan(body);
      return atomic(db, (tx) => planIn(tx, body));
    },

    /**
     * Change one planned meal: the day, which meal it is (a built-in meal, one of your own names, or any time), whether it is leftovers, its
     * note, its servings, and for a meal with no recipe, what it says. Only what is given changes; null clears a name, a note or servings.
     */
    async updatePlan(id: number, body: { day?: string; meal?: string; meal_name_id?: number | null; any_time?: boolean; leftover?: boolean; note?: string | null; servings?: number | null; title?: string | null }): Promise<PlannedMeal> {
      if (body.servings != null && !(body.servings > 0 && body.servings <= 1000)) throw new Problem(400, 'Servings is a number above 0');
      if (body.day !== undefined) dayNumber(body.day);
      return atomic(db, async (tx) => {
        const row = await tx.get<{ day: string; meal: Meal; recipe_id: number | null; title: string | null; meal_name_id: number | null; any_time: number }>(
          `SELECT day, meal, recipe_id, title, meal_name_id, any_time FROM meal_plan WHERE id = ? AND ${mine()}`, [id]);
        if (!row) throw new Problem(404, "That meal isn't here anymore. It may have been deleted.");
        let where = { meal: row.meal, meal_name_id: row.meal_name_id, any_time: row.any_time === 1 };
        if (body.meal !== undefined || body.meal_name_id !== undefined || body.any_time !== undefined) {
          const anyTime = body.any_time !== undefined ? body.any_time : body.meal !== undefined || body.meal_name_id != null ? false : row.any_time === 1;
          const nameId = anyTime ? null : body.meal_name_id !== undefined ? body.meal_name_id : body.meal !== undefined ? null : row.meal_name_id;
          where = await whereOf(tx, { meal: body.meal ?? row.meal, meal_name_id: nameId, any_time: anyTime });
        }
        let title = row.title;
        if (body.title !== undefined && row.recipe_id === null) {
          title = clean(body.title, 200);
          if (!title) throw new Problem(400, 'Say what the meal is');
        }
        const sets: [string, Value][] = [['day', body.day ?? row.day], ['meal', where.meal], ['meal_name_id', where.meal_name_id], ['any_time', where.any_time ? 1 : 0], ['title', title]];
        if (body.leftover !== undefined) sets.push(['leftover', body.leftover ? 1 : 0]);
        if (body.note !== undefined) sets.push(['note', clean(body.note, 500)]);
        if (body.servings !== undefined) sets.push(['servings', body.servings]);
        await tx.run(`UPDATE meal_plan SET ${sets.map(([column]) => `${column} = ?`).join(', ')} WHERE id = ?`, [...sets.map(([, value]) => value), id]);
        const day = body.day ?? row.day;
        return (await planRows(tx, day, day)).find((one) => one.id === id)!;
      });
    },

    // ---------- meal names ----------

    /** The four built-in meals with their usual times, then your own meal names. Each has a time of day. */
    mealNames(): Promise<MealName[]> {
      return mealNamesOf(db);
    },

    /** A meal name of your own ("Meal prep"), with a time of day. Gives all the meal names back. */
    async addMealName(body: { name: string; eat_time: string }): Promise<MealName[]> {
      const tidy = mealNameChecked(body.name);
      const eat_time = timeChecked(body.eat_time);
      return atomic(db, async (tx) => {
        const mineNow = await tx.all<{ key: string }>('SELECT key FROM meal_names WHERE owner_id = ?', [owner]);
        if (mineNow.some((row) => row.key === tidy.key)) throw new Problem(409, 'You already have a meal by that name');
        if (mineNow.length >= MAX_MEAL_NAMES) throw new Problem(400, `You can keep up to ${MAX_MEAL_NAMES} meal names of your own`);
        const last = await tx.get<{ n: number | null }>('SELECT MAX(sort_order) AS n FROM meal_names WHERE owner_id = ?', [owner]);
        await tx.run('INSERT INTO meal_names (owner_id, name, key, eat_time, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)', [owner, tidy.name, tidy.key, eat_time, (last?.n ?? 3) + 1, now()]);
        return mealNamesOf(tx);
      });
    },

    /** Change a meal name's words or its time. Meals planned under it follow its time. Gives all the meal names back. */
    async updateMealName(id: number, body: { name?: string | null; eat_time?: string | null }): Promise<MealName[]> {
      return atomic(db, async (tx) => {
        const row = await tx.get<{ name: string; key: string; eat_time: string | null }>('SELECT name, key, eat_time FROM meal_names WHERE id = ? AND owner_id = ?', [id, owner]);
        if (!row) throw new Problem(404, "That meal name isn't here anymore. It may have been deleted.");
        const tidy = body.name != null ? mealNameChecked(body.name) : { name: row.name, key: row.key };
        const eat_time = body.eat_time != null ? timeChecked(body.eat_time) : row.eat_time;
        if (await tx.get('SELECT id FROM meal_names WHERE owner_id = ? AND key = ? AND id != ?', [owner, tidy.key, id])) throw new Problem(409, 'You already have a meal by that name');
        await tx.run('UPDATE meal_names SET name = ?, key = ?, eat_time = ? WHERE id = ?', [tidy.name, tidy.key, eat_time, id]);
        await tx.run('UPDATE meal_plan SET meal = ? WHERE meal_name_id = ?', [nearestMeal(eat_time), id]);
        return mealNamesOf(tx);
      });
    },

    /** Take a meal name away. Meals planned under it stay, as the built-in meal they sat under. Gives all the meal names back. */
    async deleteMealName(id: number): Promise<MealName[]> {
      return atomic(db, async (tx) => {
        if (await tx.get('SELECT id FROM meal_names WHERE id = ? AND owner_id = ?', [id, owner])) {
          await tx.run('UPDATE meal_plan SET meal_name_id = NULL WHERE meal_name_id = ?', [id]);
          await tx.run('DELETE FROM meal_names WHERE id = ?', [id]);
        }
        return mealNamesOf(tx);
      });
    },

    /**
     * For each meal planned between the days given, what its recipes need more of than you have. Everything
     * cooked for one meal is assumed to need its pans and dishes at the same time, so their numbers add up;
     * breakfast and dinner on the same day can share a pan. A meal already cooked isn't counted.
     */
    async equipmentCheck(start: string, days = 7): Promise<EquipmentShortage[]> {
      const [from, to] = planWindow(start, days);
      const rows = await db.all<{ day: string; meal: Meal; title: string; item_id: number | null; label: string; quantity: number;
        item_name: string | null; item_quantity: number | null; item_there: number | null }>(
        `SELECT m.day, m.meal, r.title, e.item_id, e.label, e.quantity, i.name AS item_name, i.quantity AS item_quantity, i.id AS item_there
         FROM meal_plan m JOIN recipes r ON r.id = m.recipe_id JOIN recipe_equipment e ON e.recipe_id = r.id
         LEFT JOIN items i ON i.id = e.item_id AND i.owner_id = m.owner_id
         WHERE ${mine('m.owner_id')} AND m.day >= ? AND m.day <= ? AND m.cooked_on IS NULL ORDER BY m.day, m.id, e.sort_order`, [from, to]);
      const needs = new Map<string, EquipmentShortage>();
      for (const row of rows) {
        const label = row.item_name ?? row.label;
        const key = `${row.day}|${row.meal}|${row.item_there !== null ? `#${row.item_there}` : labelKey(label)}`;
        let need = needs.get(key);
        if (!need) {
          need = { day: row.day, meal: row.meal, item_id: row.item_there, label, need: 0, have: row.item_there === null ? null : (row.item_quantity ?? 1), short: 0, recipes: [] };
          needs.set(key, need);
        }
        need.need += row.quantity;
        if (!need.recipes.includes(row.title)) need.recipes.push(row.title);
      }
      const mealOrder = ['breakfast', 'lunch', 'dinner', 'snack'];
      return [...needs.values()]
        .map((need) => ({ ...need, need: rounded(need.need, 3), short: rounded(Math.max(0, need.need - (need.have ?? 0)), 3) }))
        .filter((need) => need.short > 0)
        .sort((a, b) => inOrder(a.day, b.day) || mealOrder.indexOf(a.meal) - mealOrder.indexOf(b.meal) || inOrder(a.label.toLowerCase(), b.label.toLowerCase()));
    },

    /**
     * Copy the meals of the week starting `from` onto the week starting `to`, each onto the same day of the week.
     * Meals already on those days stay; copies are added beside them. A copy is never "cooked", and keeps its servings.
     */
    async copyWeek(from: string, to: string, days = 7): Promise<CopyResult> {
      const [first, last] = planWindow(from, days);
      const offset = dayNumber(to) - dayNumber(from);
      if (offset === 0) throw new Problem(400, 'Choose a different week to copy to');
      return atomic(db, async (tx) => {
        const items: MealCopy[] = (await planRows(tx, first, last))
          .filter((m) => m.recipe_id !== null || m.title)
          .map((m) => ({ day: addDays(m.day, offset), meal: m.meal, recipe_id: m.recipe_id, title: m.title, servings: m.servings,
            meal_name_id: m.meal_name_id, any_time: m.any_time, leftover: m.leftover, note: m.note }));
        return putMeals(tx, items, []);
      });
    },

    // ---------- bringing in what else a MealBoard export holds ----------

    /** What bringing it in would do, in the same words as doing it. Nothing is kept. `raw` is `{ mealtypes, aisles, mealplans, menus, names }` as MealBoard wrote them. */
    async lookOverMealBoard(raw: unknown): Promise<MealBoardAnswer> {
      const rest = readMealBoardRest(raw);
      const tx = await db.begin();
      try {
        return await boardRun(tx, rest);
      } finally {
        await tx.rollback();
      }
    },

    /** Bring in the meal names, planned meals, menus, aisles and names. One change, and bringing the same export in again adds nothing. */
    async bringInMealBoard(raw: unknown): Promise<MealBoardAnswer> {
      const rest = readMealBoardRest(raw);
      return atomic(db, (tx) => boardRun(tx, rest));
    },

    /** Names to offer while typing a food: your foods first, then names brought in from another app. Names that start with it come before names that only contain it. At most 12. */
    async suggestFoods(q: string): Promise<Suggestion[]> {
      const typed = (q ?? '').trim().toLowerCase().slice(0, 100);
      if (!typed) return [];
      const out: Suggestion[] = [];
      const seen = new Set<string>();
      const sources: [Suggestion['kind'], string, Value[]][] = [
        ['food', `SELECT name, key FROM ingredients WHERE ${mine()} AND instr(lower(name), ?) > 0 ORDER BY instr(lower(name), ?) = 1 DESC, name COLLATE NOCASE LIMIT 12`, [typed, typed]],
        ['suggestion', 'SELECT name, key FROM food_suggestions WHERE owner_id = ? AND instr(lower(name), ?) > 0 ORDER BY instr(lower(name), ?) = 1 DESC, name COLLATE NOCASE LIMIT 12', [owner, typed, typed]],
      ];
      for (const [kind, sql, args] of sources) {
        for (const row of await db.all<{ name: string; key: string }>(sql, args)) {
          if (out.length >= 12) return out;
          if (seen.has(row.key)) continue;
          seen.add(row.key);
          out.push({ name: row.name, kind });
        }
      }
      return out;
    },

    // ---------- week templates (kept with the person's settings, no table) ----------

    listTemplates(): Promise<WeekTemplate[]> {
      return templatesIn(db);
    },

    /** Keep the week starting `start` as a template under a name. */
    async saveTemplate(start: string, name: string): Promise<WeekTemplate[]> {
      const tidy = clean(name, 60);
      if (!tidy) throw new Problem(400, 'Give the template a name');
      const [first, last] = planWindow(start, 7);
      return atomic(db, async (tx) => {
        const list = await readTemplates(tx);
        if (list.some((t) => t.name.toLowerCase() === tidy.toLowerCase())) throw new Problem(409, 'You already have a template by that name');
        if (list.length >= MAX_TEMPLATES) throw new Problem(400, `You can keep up to ${MAX_TEMPLATES} templates`);
        const meals: TemplateMeal[] = (await planRows(tx, first, last)).filter((m) => m.recipe_id !== null || m.title).map((m) => ({
          weekday: dayNumber(m.day) - dayNumber(first), meal: m.meal, recipe_id: m.recipe_id,
          recipe_title: m.recipe_id !== null ? m.recipe_title : null, title: m.recipe_id === null ? m.title : null, servings: m.servings,
          meal_name: m.meal_name, any_time: m.any_time, leftover: m.leftover, note: m.note,
        }));
        if (meals.length === 0) throw new Problem(400, 'That week has nothing planned, so there is nothing to keep');
        await writeTemplates(tx, [...list, { id: Math.max(0, ...list.map((t) => t.id)) + 1, name: tidy, meals }]);
        return templatesIn(tx);
      });
    },

    async renameTemplate(id: number, name: string): Promise<WeekTemplate[]> {
      const tidy = clean(name, 60);
      if (!tidy) throw new Problem(400, 'Give the template a name');
      return atomic(db, async (tx) => {
        const list = await readTemplates(tx);
        const one = list.find((t) => t.id === id);
        if (!one) throw new Problem(404, "That template isn't here anymore. It may have been deleted.");
        if (list.some((t) => t.id !== id && t.name.toLowerCase() === tidy.toLowerCase())) throw new Problem(409, 'You already have a template by that name');
        one.name = tidy;
        await writeTemplates(tx, list);
        return templatesIn(tx);
      });
    },

    async deleteTemplate(id: number): Promise<WeekTemplate[]> {
      return atomic(db, async (tx) => {
        await writeTemplates(tx, (await readTemplates(tx)).filter((t) => t.id !== id));
        return templatesIn(tx);
      });
    },

    /** Put a template on the week starting `start`. A recipe that has been deleted is named and left out; the rest still goes on. */
    async useTemplate(id: number, start: string): Promise<CopyResult> {
      dayNumber(start);
      return atomic(db, async (tx) => {
        const one = (await readTemplates(tx)).find((t) => t.id === id);
        if (!one) throw new Problem(404, "That template isn't here anymore. It may have been deleted.");
        const described = await describeTemplate(tx, one);
        // An own meal name is found again by its words; one that is gone leaves the meal under the built-in meal it was kept with.
        const names = await tx.all<{ id: number; key: string }>(`SELECT id, key FROM meal_names WHERE ${mine()} ORDER BY owner_id = ? DESC, id`, [owner]);
        const items: MealCopy[] = described.meals.filter((m) => !m.missing).map((m) => ({
          day: addDays(start, m.weekday), meal: m.meal, recipe_id: m.recipe_id, title: m.title, servings: m.servings,
          meal_name_id: !m.any_time && m.meal_name ? names.find((n) => n.key === labelKey(m.meal_name!))?.id ?? null : null,
          any_time: Boolean(m.any_time), leftover: Boolean(m.leftover), note: m.note ?? null,
        }));
        return putMeals(tx, items, described.missing);
      });
    },

    /** What one planned meal still needs that the pantry doesn't cover, by name. Nothing is changed. */
    async needsForMeal(id: number): Promise<string[]> {
      const meal = await db.get<{ day: string }>(`SELECT day FROM meal_plan WHERE id = ? AND ${mine()}`, [id]);
      if (!meal) throw new Problem(404, "That meal isn't here anymore. It may have been deleted.");
      return (await shoppingNeeds(db, meal.day, meal.day, id)).buy.map((b) => b.label);
    },

    async deletePlan(id: number): Promise<void> {
      await db.run(`DELETE FROM meal_plan WHERE id = ? AND ${mine()}`, [id]);
    },

    /**
     * The meal was made: what it used comes out of the pantry. Says what couldn't be taken away (no amount
     * known, or units that don't compare), so the pantry can be fixed by hand.
     */
    cooked(id: number): Promise<{ cooked: true; check_by_hand: string[] }> {
      return atomic(db, async (tx) => {
        const done = await cookNow(tx, { meal_id: id });
        return { cooked: true as const, check_by_hand: done.check_by_hand };
      });
    },

    /**
     * The look before cooking: for each food the recipe uses, what comes out of the pantry and what that leaves.
     * For a planned meal, or for any recipe cooked without planning it. Nothing is changed.
     */
    async cookPreview(input: CookInput): Promise<{ title: string; servings: number | null; already_cooked: boolean; lines: CookLine[] }> {
      const target = await cookTarget(db, input);
      return {
        title: target.title, servings: target.servings, already_cooked: Boolean(target.meal?.cooked_on),
        lines: target.recipe_id ? await cookLines(db, target.recipe_id, target.factor) : [],
      };
    },

    /** Cook it: the pantry goes down by what the look showed, or by what the person changed there. */
    cook(input: CookInput): Promise<{ cooked: true; taken: Taken[]; check_by_hand: string[] }> {
      return atomic(db, (tx) => cookNow(tx, input));
    },

    /**
     * Put back what one cooking took out, and mark the planned meal as not cooked. Anything put in or used since
     * stays counted. `not_put_back` names foods the pantry no longer keeps in a way that amount can be added to.
     */
    undoCook(body: { meal_id?: number | null; taken: Taken[] }): Promise<{ undone: true; not_put_back: string[] }> {
      return atomic(db, async (tx) => {
        const missed: string[] = [];
        for (const one of body.taken) {
          if (!(one.quantity > 0 && one.quantity < 1e7)) throw new Problem(400, 'The amount is more than 0');
          const food = await tx.get<{ name: string }>(`SELECT name FROM ingredients WHERE id = ? AND ${mine()}`, [one.ingredient_id]);
          if (!food) continue;
          const row = await pantryRow(tx, one.ingredient_id);
          const same = row && row.quantity !== null ? sameAmount(one.quantity, one.unit, row.unit, await measuresOf(tx, one.ingredient_id)) : null;
          if (!row || row.quantity === null || !same) { missed.push(food.name); continue; }
          const back = rounded(row.quantity + same.quantity, 4);
          // Back to exactly what it was: then it is as sure as it was.
          const about = Math.abs(back - one.was) < 1e-6 ? one.was_about : Boolean(row.about) || same.about || one.was_about;
          await tx.run('UPDATE pantry SET quantity = ?, about = ?, updated_at = ? WHERE id = ?', [back, about ? 1 : 0, now(), row.id]);
          await reshape(tx, row.id, back, 'first');
        }
        if (body.meal_id != null) {
          await tx.run(`UPDATE meal_plan SET cooked_on = NULL WHERE id = ? AND ${mine()}`, [body.meal_id]);
          // A leftover eaten by that meal is open again (one that counted as a food had its food taken out, so it stays closed).
          await tx.run(`UPDATE leftovers SET closed_on = NULL, outcome = NULL WHERE as_food = 0 AND outcome = 'eaten' AND ${mine()} AND id IN (SELECT leftover_id FROM meal_plan WHERE id = ?)`, [body.meal_id]);
          // The day marking it cooked put on the recipe goes too, unless a note was added to it.
          await tx.run('DELETE FROM recipe_cooked WHERE meal_plan_id = ? AND auto = 1 AND owner_id = ?', [body.meal_id, owner]);
        }
        return { undone: true as const, not_put_back: missed };
      });
    },

    // ---------- the grocery list ----------

    listGrocery(): Promise<GroceryItem[]> {
      return groceryRows(db);
    },

    /** How many things are still to buy (the front page only counts them). */
    async toBuyCount(): Promise<number> {
      return (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM grocery WHERE ${mine()} AND done = 0`))!.n;
    },

    /** A typed line read the way the grocery list reads it, with its food made when it is new, so a line put away for later still has its aisle. */
    async readForList(text: string): Promise<{ label: string; quantity: number | null; unit: string | null; note: string | null; ingredient_id: number | null }> {
      const line = groceryLine({ label: text });
      return { label: cut(line.name, 200), quantity: line.quantity, unit: line.unit, note: line.note, ingredient_id: await ingredientId(db, line.food) };
    },

    /** Something to buy, typed in. "2 lb chicken thighs" is read like a recipe line. */
    async addGrocery(body: { label: string; quantity?: number | null; unit?: string | null }): Promise<GroceryItem[]> {
      const line = groceryLine(body);
      return atomic(db, async (tx) => {
        await markForMeals(tx, [await putOnList(tx, line, await ingredientId(tx, line.food))]);
        return groceryRows(tx);
      });
    },

    /**
     * One line put on the list for something that is not food (batteries), unless a line with the same words is already on it
     * and not checked off. `for_what` is the note ("For TV remote"). Says whether a line was added.
     */
    async addGroceryOnce(body: { label: string; quantity?: number | null; note?: string | null }): Promise<{ items: GroceryItem[]; added: boolean }> {
      const label = clean(body.label, 200);
      if (!label) throw new Problem(400, 'Say what to buy');
      const quantity = body.quantity ?? null;
      if (quantity !== null && !(Number.isInteger(quantity) && quantity >= 1 && quantity <= 999)) throw new Problem(400, 'How many is a whole number, 1 or more');
      return atomic(db, async (tx) => {
        const there = await tx.get(`SELECT 1 AS x FROM grocery WHERE ${mine()} AND done = 0 AND label = ? COLLATE NOCASE`, [label]);
        if (there) return { items: await groceryRows(tx), added: false };
        // Not food: no ingredient is made or linked, so checking it off puts nothing in the pantry.
        const food = { said: label, name: label } as Named;
        await putOnList(tx, { name: label, note: clean(body.note ?? '', 200) || null, food, quantity, unit: null }, null);
        return { items: await groceryRows(tx), added: true };
      });
    },

    /**
     * A list pasted in (from Notes, a message, an email), read and checked against the list, and nothing
     * added. Each line says what it would become and whether it's already on the list (or earlier in the paste).
     */
    async lookOverGroceries(pasted: string): Promise<{ lines: { food_id: number | null; text: string; label: string; amount: string | null; note: string | null; already: boolean }[] }> {
      const onList = await openOnList(db);
      // Foods not known yet are told apart by name, so the same thing twice in one paste is caught too.
      const fresh = new Set<string>();
      const lines = [];
      for (const text of readGroceryList(pasted)) {
        const line = groceryLine({ label: text });
        const id = await findFood(db, line.food);
        const key = foodKey(line.food.name);
        const already = id !== null ? onList.has(id) : key !== '' && fresh.has(key);
        if (id !== null) onList.add(id);
        else if (key) fresh.add(key);
        lines.push({ food_id: id, text, label: cut(line.name, 200), amount: line.quantity !== null ? units.amount(line.quantity, line.unit) : null, note: line.note, already });
      }
      return { lines };
    },

    /** Put each line on the list as if typed, skipping what's on it already. All of them, or none. */
    async addGroceries(texts: string[]): Promise<{ items: GroceryItem[]; added: number; already: number; already_ids: number[] }> {
      if (texts.length > MAX_PASTED_GROCERIES) throw new Problem(400, `That's more than ${MAX_PASTED_GROCERIES} things. Add it in two parts.`);
      const lines = texts.filter((text) => text.trim()).map((text) => groceryLine({ label: text }));
      return atomic(db, async (tx) => {
        const onList = await openOnList(tx);
        // The line each food is on now, so a caller can tell which lines were already there.
        const lineOf = new Map((await tx.all<{ id: number; ingredient_id: number }>(
          `SELECT id, ingredient_id FROM grocery WHERE ${mine()} AND done = 0 AND ingredient_id IS NOT NULL ORDER BY id DESC`)).map((r) => [r.ingredient_id, r.id]));
        let added = 0;
        let already = 0;
        const made: number[] = [];
        const alreadyIds: number[] = [];
        for (const line of lines) {
          const ingredient = await ingredientId(tx, line.food);
          if (ingredient !== null && onList.has(ingredient)) {
            already += 1;
            const there = lineOf.get(ingredient);
            if (there !== undefined) alreadyIds.push(there);
            continue;
          }
          const id = await putOnList(tx, line, ingredient);
          made.push(id);
          if (ingredient !== null) { onList.add(ingredient); lineOf.set(ingredient, id); }
          added += 1;
        }
        await markForMeals(tx, made);
        return { items: await groceryRows(tx), added, already, already_ids: alreadyIds };
      });
    },

    /**
     * Fill the list from the week's meals, minus the pantry. Items added by hand stay; earlier items from the
     * plan that aren't ticked off are replaced, so running it again after changing the week gives the right list.
     */
    async groceryFromPlan(start: string, days = 7, choice: { leave?: number[]; add?: number[]; trip?: Trip } = {}): Promise<{ items: GroceryItem[]; added: number; check: string[] }> {
      const leave = new Set(choice.leave ?? []);
      const add = new Set(choice.add ?? []);
      return atomic(db, async (tx) => {
        const needs = await tripNeeds(tx, start, days, choice.trip ?? 'all');
        // What goes on when nothing is changed, less what the person said to leave off, plus what they said to buy anyway.
        const buy = needs.lines.filter((line) => (goesOnList(line) && !leave.has(line.ingredient_id)) || add.has(line.ingredient_id));
        await tx.run(`DELETE FROM grocery WHERE ${mine()} AND from_plan = 1 AND done = 0`);
        for (const b of buy) {
          await tx.run(
            'INSERT INTO grocery (owner_id, ingredient_id, label, quantity, unit, note, from_plan, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)',
            [owner, b.ingredient_id, b.name, b.quantity, b.unit, b.note, now()]);
        }
        return { items: await groceryRows(tx), added: buy.length, check: needs.check };
      });
    },

    /**
     * The look before the list is made: every food the week's meals need, and where it stands (to buy, already in
     * the house, or not sure and why). Nothing is changed. groceryFromPlan takes what the person decided.
     */
    async planNeeds(start: string, days = 7, trip: Trip = 'all'): Promise<{ lines: PlanNeed[]; check: string[] }> {
      const needs = await tripNeeds(db, start, days, trip);
      return { lines: needs.lines, check: needs.check };
    },

    /** Tick something off (or untick it). Ticked off with "put away", it goes into the pantry. */
    async tickGrocery(id: number, body: { done: boolean; put_away?: boolean }): Promise<GroceryItem[]> {
      return (await tick(id, body)).items;
    },

    /**
     * Tick something off, and say what went into the pantry. `bought` is what was really bought ("5 lb"), when the
     * person says; otherwise it is worked out from the food's usual size, in whole packages, or is the line's amount.
     */
    checkOff(id: number, body: { done: boolean; put_away?: boolean; bought?: { quantity: number | null; unit?: string | null } | null }) {
      return tick(id, body);
    },

    async clearDone(): Promise<GroceryItem[]> {
      await db.run(`DELETE FROM grocery WHERE ${mine()} AND done = 1`);
      return groceryRows(db);
    },

    /**
     * For each line still to get: the planned meals that need its food (soonest first), so produce can wait until
     * nearer the day, and whether the line looks left over. `meal_gone`: it was put on for meals, and no planned meal
     * needs it now (the meal was taken off, changed or cooked). `old`: put on by hand more than two weeks ago, and no
     * meal needs it. Nothing is changed or taken off: the person decides (keepGrocery, or Take off to the trash).
     */
    async groceryNeeds(): Promise<GroceryNeed[]> {
      const foods = await mealFoods(db);
      const rows = await db.all<{ id: number; ingredient_id: number | null; from_plan: number; for_meals: number; kept_on: string | null; created_at: string }>(
        `SELECT id, ingredient_id, from_plan, for_meals, kept_on, created_at FROM grocery WHERE ${mine()} AND done = 0 ORDER BY id`);
      const day = today();
      return rows.map((r) => {
        const meals = r.ingredient_id !== null ? foods.get(r.ingredient_id) ?? [] : [];
        const since = r.created_at.slice(0, 10);
        const counted = r.kept_on && r.kept_on > since ? r.kept_on : since;
        const stale: GroceryNeed['stale'] = meals.length > 0 ? null
          : r.from_plan || r.for_meals ? 'meal_gone'
          : dayNumber(day) - dayNumber(counted) >= STALE_DAYS ? 'old' : null;
        return { id: r.id, meals, stale, since };
      });
    },

    /** Keep a flagged line: it stays on the list as a line of its own, and is not flagged again for two weeks. */
    async keepGrocery(id: number): Promise<GroceryNeed[]> {
      const done = await db.run(`UPDATE grocery SET kept_on = ?, for_meals = 0, from_plan = 0 WHERE id = ? AND ${mine()} AND done = 0`, [today(), id]);
      if (done.changes === 0) throw new Problem(404, "That grocery item isn't here anymore. It may have been deleted.");
      return this.groceryNeeds();
    },

    async deleteGrocery(id: number): Promise<void> {
      await db.run(`DELETE FROM grocery WHERE id = ? AND ${mine()}`, [id]);
    },

    /**
     * What the pantry already has of the foods still to buy, so the list can say "You have 2 cups at home". Only a
     * food kept in the pantry with some in date counts: not at 0, not past its day (a part of it that is in date still
     * counts), and not when it is marked low (low means more is wanted). Lines made from the week's meals are left
     * out: that list already took the pantry off (shoppingNeeds), so what is on it is what is missing. A line whose
     * note the person dismissed is left out too. The food must be the same food, not one that shares a word
     * ("milk" is not "Milk chocolate"). Amounts are shown as the pantry keeps them. Nothing is changed.
     */
    async atHome(): Promise<{ id: number; ingredient_id: number; amount: string; note: string }[]> {
      const open = await db.all<{ id: number; ingredient_id: number }>(
        `SELECT g.id, g.ingredient_id FROM grocery g WHERE ${mine('g.owner_id')} AND g.done = 0 AND g.from_plan = 0 AND g.home_ok = 0 AND g.ingredient_id IS NOT NULL ORDER BY g.id`);
      if (open.length === 0) return [];
      const pantry = await pantryRows(db);
      const out: { id: number; ingredient_id: number; amount: string; note: string }[] = [];
      for (const line of open) {
        const amount = haveAmount(pantry, line.ingredient_id);
        if (amount !== null) out.push({ id: line.id, ingredient_id: line.ingredient_id, amount, note: amount === 'some' ? 'You have some at home' : `You have ${amount} at home` });
      }
      return out;
    },

    /**
     * The same check for a name that is not on the list yet (something being put in the buggy off the list): what the
     * pantry has of that food, or null. Nothing is made or changed. Null as well when that food is on the list and its note was dismissed, or the line came from the week's meals (which already took the pantry off).
     */
    async haveAtHome(name: string): Promise<{ amount: string; note: string } | null> {
      const text = clean(name, 200);
      if (!text) return null;
      const id = await findFood(db, groceryLine({ label: text }).food);
      if (id === null) return null;
      if (await db.get('SELECT 1 AS x FROM grocery WHERE ' + mine('owner_id') + ' AND ingredient_id = ? AND done = 0 AND (home_ok = 1 OR from_plan = 1)', [id])) return null;
      const amount = haveAmount(await pantryRows(db), id);
      return amount === null ? null : { amount, note: amount === 'some' ? 'You have some at home' : `You have ${amount} at home` };
    },

    /** The person has seen the "You have this" note on a line and wants it gone. The line stays on the list. */
    async dismissAtHome(id: number): Promise<void> {
      await db.run(`UPDATE grocery SET home_ok = 1 WHERE id = ? AND ${mine('owner_id')}`, [id]);
    },

    /** Add everything running low in the pantry that isn't on the list already. */
    groceryFromLow(): Promise<{ items: GroceryItem[]; added: number }> {
      return atomic(db, async (tx) => {
        const onList = new Set((await tx.all<{ ingredient_id: number | null }>(
          `SELECT ingredient_id FROM grocery WHERE ${mine()} AND done = 0`)).map((row) => row.ingredient_id));
        let added = 0;
        for (const item of await pantryRows(tx)) {
          if (item.low && !onList.has(item.ingredient_id)) {
            await tx.run('INSERT INTO grocery (owner_id, ingredient_id, label, created_at) VALUES (?, ?, ?, ?)',
              [owner, item.ingredient_id, item.name, now()]);
            added += 1;
          }
        }
        return { items: await groceryRows(tx), added };
      });
    },
  };
  // datePutAway runs inside a caller's transaction, so it reads whose rows it sees there, not before it.
  return sharing(db, owner, (ids) => { reach = ids; }, part, ['datePutAway', 'checkoutLines', 'putAwayLines']);
}

export type Kitchen = ReturnType<typeof kitchen>;
export type { Clock };
