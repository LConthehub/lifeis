/**
 * What the kitchen takes in and gives back. The names are the ones the pages already use (ingredients_text,
 * prep_minutes), so a page can't tell whether the answer came from the server or from the app itself.
 */

import type { PrepStepInput } from './prep.ts';
import type { TagRef } from './tags.ts';

export type Part = 'ingredients' | 'steps';
export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type Ingredient = { id: number; name: string; aisle: string | null };

/** A recipe as it's typed in or brought in. */
export type RecipeInput = {
  title: string;
  description?: string | null;
  servings?: number | null;
  prep_minutes?: number | null;
  cook_minutes?: number | null;
  source_url?: string | null;
  /** One ingredient a line; "# For the sauce" starts a section. */
  ingredients_text?: string | null;
  /** One step a paragraph. */
  steps_text?: string | null;
  notes?: string | null;
  tags?: string[];
  /** What was pasted or imported, kept as it was. */
  original_text?: string | null;
  /** What it's cooked in. Left out when changing a recipe: what it had stays. */
  equipment?: EquipmentInput[];
  /** Stars, 0.5 to 5 in half steps; null is none. Left out when changing a recipe: it stays as it was; null clears it. */
  rating?: number | null;
  /** Nutrition facts, as written. */
  nutrition?: string | null;
  /** When it was first kept, as a day (2024-09-06) or a stamp. Used only when the recipe is made; ignored when it is changed. */
  added_on?: string | null;
  /** Prep steps, saved with the recipe when it is made (changing them later is the prep reminders' own address). */
  prep?: PrepStepInput[];
  /** The aisle each named food is in. A food the recipe's lines found gets it only when it has no aisle yet. Used only when the recipe is made. */
  aisles?: { name: string; aisle: string; /** The ingredient line it sat on, as written, when the file says. */ line?: string | null }[];
};

/** A pan, dish or tool a recipe needs. */
export type EquipmentInput = {
  /** One of the things you keep. Left out: something named by `label` that isn't catalogued. */
  item_id?: number | null;
  label?: string | null;
  /** How many are needed at once. Left out: one. */
  quantity?: number | null;
  note?: string | null;
};

export type RecipeEquipment = {
  id: number;
  item_id: number | null;
  /** The thing's name, kept even if the thing is later removed. */
  label: string;
  quantity: number;
  note: string | null;
  /** How many of it you have, or null when it isn't one of your things. Owning it with no count is one. */
  have: number | null;
  /** Where it's kept, when it's one of your things with a place. */
  place: string | null;
};

/** For one meal of one day: something the planned recipes need more of than you have. */
export type EquipmentShortage = {
  day: string;
  meal: Meal;
  item_id: number | null;
  label: string;
  /** How many the recipes planned for that meal need at once. */
  need: number;
  have: number | null;
  short: number;
  /** The recipes that need it. */
  recipes: string[];
};

export type RecipeLine = {
  id: number;
  recipe_id: number;
  part: Part;
  is_heading: boolean;
  /** The line, exactly as written. */
  text: string;
  quantity: number | null;
  unit: string | null;
  ingredient_id: number | null;
  sort_order: number;
  /** The ingredient's name, for an ingredient line that was understood. */
  ingredient: string | null;
  /** The amount for the servings asked for, when that isn't the recipe's own. The line itself never changes. */
  scaled: string | null;
  /** For a method step that names a time ("simmer 12 minutes"): the minutes, the longer of a range. Otherwise null. */
  timer_minutes: number | null;
};

export type RecipeSummary = {
  id: number;
  title: string;
  description: string | null;
  servings: number | null;
  prep_minutes: number | null;
  cook_minutes: number | null;
  /** The names of its tags. */
  tags: string[];
  /** Its tags in full: where each sits. */
  tag_list: TagRef[];
  updated_at: string;
  /** Stars, 0.5 to 5 in half steps, or null. */
  rating: number | null;
  nutrition: string | null;
  /** A household go-to: the whole household's star. */
  go_to: boolean;
  /** The person's own star, seen only by them. */
  starred: boolean;
  /** Whether it has a picture (asked for at /api/kitchen/recipes/:id/photo). */
  has_photo: boolean;
  /** When the picture was added: a page uses it to ask for the new picture after a change. */
  photo_added_at: string | null;
};

/** One time a recipe was cooked: the day, and the short line the person added ("less salt"), if any. */
export type RecipeCooked = { id: number; day: string; note: string | null };

export type Recipe =Omit<RecipeSummary, 'tags' | 'tag_list'> & {
  owner_id: number;
  source_url: string | null;
  original_text: string | null;
  notes: string | null;
  tags: string[];
  tag_list: TagRef[];
  created_at: string;
  ingredients: RecipeLine[];
  steps: RecipeLine[];
  equipment: RecipeEquipment[];
  /** The days it was cooked, newest first. */
  cooked: RecipeCooked[];
  ingredients_text: string;
  steps_text: string;
  /** It came out of a book (epub), so it is never shared or sent out. */
  from_book: boolean;
  showing_servings: number | null;
};

export type PantryInput = {
  name: string;
  /** Left out: "I have some". */
  quantity?: number | null;
  unit?: string | null;
  /** The old fixed spots (fridge, freezer, pantry, spices, other). Still accepted: fridge and freezer mean those places. */
  location?: string | null;
  /** One of the person's places. Left out: unchanged. null: no place. */
  place_id?: number | null;
  /** A day, as 2046-03-05. */
  expires_on?: string | null;
  low_at?: number | null;
  /** The day it was frozen, as 2046-03-05. Left out: unchanged. null: none. */
  frozen_on?: string | null;
};

/** One part of a food: how much, where, and its own days. A food with no split rows is one batch (id 0). */
export type PantryBatch = {
  /** 0 for the one batch of a food that was never split. */
  id: number;
  quantity: number | null;
  /** "2 jars", or "some". */
  amount: string;
  place_id: number | null;
  place: string | null;
  in_freezer: boolean;
  opened_on: string | null;
  expires_on: string | null;
  days_left: number | null;
  frozen_on: string | null;
  /** The day it left the freezer. */
  thawed_on: string | null;
};

export type PantryItem = {
  id: number;
  /** The SNAP tag, when the household has SNAP tags on (snap.ts): a hand fix, else the general rules; null when not sure or off. */
  snap: 'yes' | 'no' | null;
  /** The hand fix on this food, when there is one. */
  snap_fix: 'yes' | 'no' | null;
  /** Saved with a vague scan name, to be named later. */
  needs_name: boolean;
  owner_id: number;
  ingredient_id: number;
  quantity: number | null;
  unit: string | null;
  location: string | null;
  /** Where it is kept: one of the person's places (the ones things use). */
  place_id: number | null;
  /** That place's full path, "Kitchen › Fridge". */
  place: string | null;
  expires_on: string | null;
  low_at: number | null;
  updated_at: string;
  name: string;
  aisle: string | null;
  low: boolean;
  days_left: number | null;
  /** "500 g", "about 4 1/2 lb", or "some" when no amount is known. */
  amount: string;
  /** The amount leans on a kitchen estimate (a cup of flour is about 120 g), so it is shown as "about". */
  about: boolean;
  /** The day it was frozen, for quality. */
  frozen_on: string | null;
  /** Kept in a freezer place. */
  in_freezer: boolean;
  /** Days to use it after moving it to a fridge place (tofu 3, ground meat and poultry 1, roasts and chops 3), or null when no number is known. */
  thaw_days: number | null;
  /** Days to use it after opening, from the built-in list, or null when the list has no number for it. */
  open_days: number | null;
  opened_on: string | null;
  thawed_on: string | null;
  /** Each part of the food and where it is. Always at least one. */
  batches: PantryBatch[];
  /** True when the food was split into more than one batch. */
  split: boolean;
};

export type PlanInput = {
  /** A day, as 2046-03-05. */
  day: string;
  meal?: string;
  recipe_id?: number | null;
  /** A meal without a recipe ("leftovers", "out"). */
  title?: string | null;
  servings?: number | null;
  /** One of the person's own meal names (see MealName). The built-in `meal` kept with it is the one nearest its time. */
  meal_name_id?: number | null;
  /** A meal with no time of day. Sorted last. */
  any_time?: boolean;
  leftover?: boolean;
  /** One of the saved leftovers to put on this night. Its name is the title unless one is given. */
  leftover_id?: number | null;
  note?: string | null;
};

/** A meal name: the four built-in meals (id null), then the person's own. `eat_time` is "HH:MM". */
export type MealName = { id: number | null; name: string; builtin: boolean; meal: Meal; eat_time: string; sort_order: number };

export type PlannedMeal = {
  id: number;
  owner_id: number;
  day: string;
  meal: Meal;
  /** The person's own meal name, when the meal has one; `meal` is then the built-in meal nearest its time. */
  meal_name_id: number | null;
  meal_name: string | null;
  any_time: boolean;
  leftover: boolean;
  /** The saved leftover this meal is, when it is one (see leftovers.ts). */
  leftover_id: number | null;
  note: string | null;
  recipe_id: number | null;
  title: string | null;
  servings: number | null;
  cooked_on: string | null;
  created_at: string;
  recipe_title: string | null;
  recipe_servings: number | null;
};

export type GroceryItem = {
  id: number;
  owner_id: number;
  ingredient_id: number | null;
  label: string;
  quantity: number | null;
  unit: string | null;
  note: string | null;
  /** The store it was moved to for this trip, or null (shopping.ts). */
  store?: string | null;
  from_plan: boolean;
  done: boolean;
  created_at: string;
  aisle: string | null;
  amount: string;
  /** Kept cold: in the fridge or the freezer (from the pantry's place, else the aisle's name), or null. coldLast.ts says how it is known. */
  cold: 'fridge' | 'freezer' | null;
};

/** One file of an export: where it goes in the folder, and what's in it. */
export type ExportFile = { path: string; text: string };
