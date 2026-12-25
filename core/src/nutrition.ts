/**
 * Nutrition from ingredients: a recipe's calories, protein and the rest, worked out from its ingredient lines.
 *
 * The numbers come from the USDA food table that ships inside Life Is (foodTable.json, built by
 * scripts/food-table.mjs from FoodData Central "SR Legacy", public domain). Nothing is looked up anywhere: it
 * works the same on a phone that keeps its data on the phone.
 *
 * How a line becomes numbers:
 *   1. Its food (the person's ingredient) is matched once per food, not per line. A match the person made wins:
 *      a USDA food, numbers typed from the food's label (nutritionLabel.ts), or one of their own recipes. Then a
 *      recipe with the food's name ("pizza dough"); then the checked list of everyday names (nutritionNames.ts);
 *      then a guess from the words, marked "a guess". A recipe inside a recipe is worked out first, and the
 *      line counts its share: a batch, servings, a weight, or cups and pieces once the person says what it makes.
 *   2. Its amount becomes grams: a weight as it is; a cup or a spoon through the person's own measure for the
 *      food, then the USDA's weight for that measure, then the kitchen starter figures; a count ("2 eggs",
 *      "3 cloves") through the USDA's weight for one.
 *   3. Grams times the USDA's numbers for 100 g.
 * A line with no amount ("salt to taste"), or with an amount that cannot be weighed, is not counted, and the
 * page says how many lines were.
 *
 * The recipe's numbers are worked out each time they are asked for, from the lines as they are, so nothing goes
 * stale when a recipe changes. These are estimates: raw weights, and the pages say so.
 */
import table from './foodTable.json' with { type: 'json' };
import { atomic, type Db, type Queries } from './db.ts';
import { readLine, foodKey, sameFoodKeys } from './foodWords.ts';
import { sameAmount, withStarters, type Measure } from './foodMeasures.ts';
import { reachOf, within } from './household.ts';
import { checkLabel, readLabel, type Label, type LabelInput } from './nutritionLabel.ts';
import { CHECKED } from './nutritionNames.ts';
import { Problem } from './problem.ts';
import { stamp, type Clock } from './small.ts';
import * as units from './units.ts';

/** The numbers the table keeps, in its order. Grams, except kcal; milligrams and micrograms as the USDA gives them. */
export const NUTRIENTS = table.nutrients as NutrientKey[];
export type NutrientKey =
  | 'kcal' | 'protein' | 'fat' | 'carbs' | 'fiber' | 'sugar' | 'sodium' | 'sat_fat' | 'trans_fat' | 'mono_fat' | 'poly_fat'
  | 'cholesterol' | 'calcium' | 'iron' | 'potassium' | 'magnesium' | 'phosphorus' | 'zinc' | 'copper' | 'selenium' | 'vit_a'
  | 'vit_c' | 'vit_d' | 'vit_e' | 'vit_k' | 'thiamin' | 'riboflavin' | 'niacin' | 'vit_b6' | 'folate' | 'vit_b12' | 'choline'
  | 'caffeine' | 'alcohol';
/** The unit each number is in, for the pages. */
export const NUTRIENT_UNITS: Record<NutrientKey, 'kcal' | 'g' | 'mg' | 'µg'> = {
  kcal: 'kcal', protein: 'g', fat: 'g', carbs: 'g', fiber: 'g', sugar: 'g', sodium: 'mg', sat_fat: 'g', trans_fat: 'g', mono_fat: 'g',
  poly_fat: 'g', cholesterol: 'mg', calcium: 'mg', iron: 'mg', potassium: 'mg', magnesium: 'mg', phosphorus: 'mg', zinc: 'mg',
  copper: 'mg', selenium: 'µg', vit_a: 'µg', vit_c: 'mg', vit_d: 'µg', vit_e: 'mg', vit_k: 'µg', thiamin: 'mg', riboflavin: 'mg',
  niacin: 'mg', vit_b6: 'mg', folate: 'µg', vit_b12: 'µg', choline: 'mg', caffeine: 'mg', alcohol: 'g',
};
export const SOURCE = 'USDA FoodData Central, SR Legacy';

export type Numbers = Partial<Record<NutrientKey, number>>;
type Food = { id: number; name: string; values: (number | null)[]; measures: [string, number][] };
type Row = [number, string, number, (number | null)[], [string, number][]];

// ---------- the food table ----------

let byId: Map<number, Food> | null = null;
const groupOf = new Map<number, number>();
let byName: Map<string, Food> | null = null;
let words: { food: Food; words: string[]; head: string[] }[] | null = null;
/** The table is read the first time it is needed, so starting Life Is costs nothing for it. */
function load() {
  if (byId) return;
  byId = new Map(); byName = new Map(); words = [];
  for (const [id, name, group, values, measures] of table.foods as Row[]) {
    // The USDA's own notes in brackets ("Includes foods for ...") say nothing about the food, so they are not shown.
    const plain = name.replace(/\s*\(Includes [^)]*\)/, '');
    const food = { id, name: plain, values, measures };
    groupOf.set(id, group);
    byId.set(id, food);
    byName.set(name, food);
    if (plain !== name) byName.set(plain, food);
    // The head is what the USDA names before the first comma: the food itself ("Doughnuts" in "Doughnuts, with jelly filling").
    words.push({ food, words: wordsOf(plain), head: wordsOf(plain.split(',')[0]!) });
  }
}

/** One of a word: "tomatoes" and "tomato", "berries" and "berry", "radishes" and "radish". */
function one(w: string): string {
  if (w.length <= 3 || !w.endsWith('s') || /(ss|us|is)$/.test(w)) return w;
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (/(sh|ch|x|o)es$/.test(w)) return w.slice(0, -2);
  return w.slice(0, -1);
}
const wordsOf = (text: string): string[] => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .split(/[^a-z0-9%]+/).filter(Boolean).map(one);

export function foodById(id: number): Food | null {
  load();
  return byId!.get(id) ?? null;
}

let checked: Map<string, number> | null = null;
/** The checked list, by food key: each everyday name's USDA food. */
function checkedList(): Map<string, number> {
  if (checked) return checked;
  load();
  checked = new Map();
  for (const [names, usda] of CHECKED) {
    const food = byName!.get(usda);
    if (!food) continue; // a test makes sure this never happens
    for (const name of names) for (const key of sameFoodKeys(foodKey(name))) if (!checked.has(key)) checked.set(key, food.id);
  }
  return checked;
}

/** The checked list's USDA food for a name, or null when the name is not on it. */
export function checkedFood(name: string): number | null {
  const list = checkedList();
  // "thick-cut bacon" is "thick cut bacon"; "medium-size onion" is an onion.
  const plain = name.replace(/-/g, ' ').replace(/^\s*(medium|large|small)\s+size(d)?\s+/i, '');
  for (const key of [units.nameKey(name), units.nameKey(plain), ...sameFoodKeys(foodKey(plain))]) {
    const found = list.get(key);
    if (found !== undefined) return found;
  }
  return null;
}

/** Words that say nothing about which food: a match on them alone is no match. */
const QUIET = new Set(['fresh', 'raw', 'whole', 'plain', 'regular', 'all', 'type', 'and', 'or', 'with', 'without', 'of', 'in', 'the', 'a']);
/** Food groups a home recipe rarely means when it names a food: soups and dishes, snacks, sweets. */
const UNLIKELY_GROUPS = new Set([6, 22, 23, 19]);

/** Words for food that was cooked or made into something: a recipe starting from raw rarely means it unless it says so. */
const MADE = new Set(['cooked', 'boiled', 'drained', 'prepared', 'fried', 'roasted', 'baked', 'braised', 'stewed', 'broiled', 'grilled', 'microwaved', 'heated', 'mix', 'frozen', 'dehydrated']);

/** Foods whose names share the most words with these, best first: for a guess and for the person's search. */
function ranked(text: string, limit: number): { food: Food; score: number; hit: number; want: number; head: boolean }[] {
  load();
  const want = [...new Set(wordsOf(text))].filter((w) => !QUIET.has(w));
  if (want.length === 0) return [];
  const out: { food: Food; score: number; hit: number; want: number; head: boolean }[] = [];
  for (const row of words!) {
    const hit = want.filter((w) => row.words.includes(w)).length;
    if (hit === 0) continue;
    let score = (2 * hit) / want.length + hit / row.words.length;
    // The food the name ends on ("cream" in "light cream") must be the food the USDA names first, with few other words there.
    const head = row.head.includes(want[want.length - 1]!);
    if (head) score += 0.6;
    score -= 0.3 * row.head.filter((w) => !want.includes(w)).length;
    if (row.words.includes('raw')) score += 0.2;
    score -= 0.15 * row.words.filter((w) => MADE.has(w) && !want.includes(w)).length;
    if (UNLIKELY_GROUPS.has(groupOf.get(row.food.id) ?? 0)) score -= 0.5;
    out.push({ food: row.food, score, hit, want: want.length, head });
  }
  return out.sort((a, b) => b.score - a.score || a.food.name.length - b.food.name.length).slice(0, limit);
}

/**
 * A guess from the words: a USDA food whose name has every word of the name and is that food (not a dish that
 * has it in it), or null. Never shown as checked. A name of two foods ("salt and pepper") is never guessed.
 */
export function guessFood(name: string): number | null {
  if (/\b(and|or)\b|\/|\brecipe\b/i.test(name)) return null;
  const best = ranked(name, 1)[0];
  if (!best || best.hit / best.want < 0.99 || !best.head) return null;
  return best.food.id;
}

/** The person's search of the food table, for picking a match by hand. */
export function searchFoods(text: string, limit = 25): { id: number; name: string }[] {
  const q = text.trim().slice(0, 100);
  if (!q) return [];
  return ranked(q, limit).map(({ food }) => ({ id: food.id, name: food.name }));
}

// ---------- grams ----------

/** The USDA measures that are one of a food, for a count with no unit ("2 eggs", "1 onion"). */
const ONE_OF = ['medium', 'large', 'whole', 'fruit', 'piece', 'item', 'small', 'each'];
/** One of a food the USDA gives no weight of one for: the usual kitchen figure, in grams. */
const ONE_WEIGHS: Record<string, number> = {
  'Shallots, raw': 40, 'Spices, bay leaf': 0.2, 'Basil, fresh': 0.5, 'Bread, white, commercially prepared (includes soft bread crumbs)': 28,
  'Thyme, fresh': 0.3, 'Rosemary, fresh': 1, 'Cucumber, with peel, raw': 300, 'Ginger root, raw': 15,
};
/** Food groups that pour or spoon like water: dairy and eggs, soups and sauces, drinks. */
const POURED = new Set([1, 6, 14]);
const VOLUME_WORDS: [string, string][] = [['cup', 'cup'], ['tbsp', 'tbsp'], ['tablespoon', 'tbsp'], ['tsp', 'tsp'], ['teaspoon', 'tsp'], ['fl oz', 'fl oz']];

export type Grams = { grams: number; how: 'weight' | 'own measure' | 'usda measure' | 'kitchen figure' };

/**
 * An amount of a food in grams, or null when nothing says what it weighs. `own` is the person's own measures for
 * the food (they win over the USDA's), `starters` the kitchen figures (foodMeasures.ts), tried last.
 */
export function gramsOf(quantity: number, unit: string | null, food: Food, own: Measure[], starters: Measure[], said = ''): Grams | null {
  if (!(quantity > 0)) return null;
  const weight = units.convert(quantity, unit, 'g');
  if (weight !== null) return { grams: weight, how: 'weight' };
  const mine = own.length ? sameAmount(quantity, unit, 'g', own) : null;
  if (mine) return { grams: mine.quantity, how: 'own measure' };
  const kind = units.kindOf(unit);
  if (kind === 'volume') {
    const ml = units.toBase(quantity, unit);
    // A cup as a recipe measures it: whipped cream or a measure that "yields" something is not a cup of the food.
    const usable = food.measures.filter(([name]) => !/\b(whipped|yields?|pieces?)\b/.test(name));
    for (const [word, as] of VOLUME_WORDS) {
      const m = usable.find(([name]) => name === word) ?? usable.find(([name]) => name.startsWith(`${word} `));
      if (m) return { grams: (ml / units.toBase(1, as)) * m[1], how: 'usda measure' };
    }
    // Milk, yogurt, sauces and drinks with no cup weight: about as heavy as water.
    if (POURED.has(groupOf.get(food.id) ?? 0)) return { grams: ml * 1.03, how: 'kitchen figure' };
  } else if (unit) {
    // "3 cloves", "2 slices", "1 stick": the USDA's weight of one, said the same way.
    const one = units.canonical(unit) ?? unit.toLowerCase();
    const m = food.measures.find(([name]) => name === one || name === `${one}s` || name.startsWith(`${one} `));
    if (m) return { grams: quantity * m[1], how: 'usda measure' };
  } else {
    // The first of the USDA's own measures that is one of it, in the USDA's order: a large egg, a medium potato,
    // or one said by the food's own name ("avocado", "tortilla", "pepper").
    const named = new Set([...wordsOf(food.name.split(',')[0]!), ...wordsOf(said)]);
    const m = food.measures.find(([name]) => name.split(' ').some((word) => ONE_OF.includes(word)))
      ?? food.measures.find(([name]) => named.has(one(name.split(' ')[0]!)));
    if (m) return { grams: quantity * m[1], how: 'usda measure' };
    const usual = ONE_WEIGHS[food.name];
    if (usual) return { grams: quantity * usual, how: 'kitchen figure' };
  }
  const kitchen = starters.length ? sameAmount(quantity, unit, 'g', starters) : null;
  if (kitchen) return { grams: kitchen.quantity, how: 'kitchen figure' };
  return null;
}

/** A food's numbers for so many grams. A number the USDA does not give is left out, never taken as 0. */
export function numbersFor(food: Food, grams: number): Numbers {
  const out: Numbers = {};
  NUTRIENTS.forEach((key, i) => { const v = food.values[i]; if (v != null) out[key] = (v * grams) / 100; });
  return out;
}

function add(into: Numbers, more: Numbers) {
  for (const [key, v] of Object.entries(more) as [NutrientKey, number][]) into[key] = (into[key] ?? 0) + v;
}
function scale(numbers: Numbers, by: number): Numbers {
  const out: Numbers = {};
  for (const [key, v] of Object.entries(numbers) as [NutrientKey, number][]) out[key] = v * by;
  return out;
}
/** Rounded the way a label rounds: whole calories and milligrams, grams to one place. */
function tidy(numbers: Numbers): Numbers {
  const out: Numbers = {};
  for (const [key, v] of Object.entries(numbers) as [NutrientKey, number][]) out[key] = NUTRIENT_UNITS[key] === 'g' ? Math.round(v * 10) / 10 : Math.round(v);
  return out;
}

// ---------- in a person's kitchen ----------

/**
 * How a food was matched: picked by the person from the USDA table ('yours'), typed from its label, one of the
 * household's own recipes (picked, or because the food has the recipe's name), the checked list, a guess, or none.
 */
export type MatchFrom = 'yours' | 'label' | 'recipe' | 'checked' | 'guess' | 'none';
/** Why a line is not counted: no amount, no weight for its measure, no match, left out, or a recipe with no size. */
export type Why = 'no amount' | 'no weight' | 'no match' | 'left out' | 'needs size' | null;
export type NutritionLine = {
  /** The line's id, and the line as written. */
  id: number;
  text: string;
  ingredient_id: number | null;
  ingredient: string | null;
  /** The USDA food it was matched to, when it was. */
  usda_id: number | null;
  /** What it was counted as: the USDA food's name, the name on the label, or the recipe's title. */
  usda_name: string | null;
  /** The recipe it was counted as, when it is one of the household's own. */
  recipe_id: number | null;
  from: MatchFrom;
  /** True when the person picked the match themself ("Use the usual match" undoes it). */
  picked: boolean;
  grams: number | null;
  /** Whether it is in the numbers, and when not, why. */
  counted: boolean;
  why: Why;
  kcal: number | null;
  protein: number | null;
};
export type RecipeNutrition = {
  recipe_id: number;
  /** The recipe's own servings, or null when it does not say. Per serving is then the whole recipe. */
  servings: number | null;
  /** For the whole recipe, and for one serving. */
  total: Numbers;
  per_serving: Numbers;
  /** The weight of everything counted, raw, in grams: for "Your portion" by weight before the pot is weighed. */
  grams: number;
  counted: number;
  lines_total: number;
  /** Lines with no amount ("salt to taste"): never counted, and said apart so they don't look like a miss. */
  no_amount: number;
  /** How many counted lines rest on a guess the person has not checked. */
  guessed: number;
  lines: NutritionLine[];
  source: string;
};
/**
 * The person's match for one of their foods. One of: a USDA food (`usda_id`, or null for "none of these"), one of
 * their recipes (`recipe_id`, with how much the whole recipe makes when lines use cups or pieces of it), or
 * numbers from its label.
 */
export type FoodMatchInput = {
  usda_id?: number | null;
  recipe_id?: number | null;
  makes_quantity?: number | null;
  makes_unit?: string | null;
  label?: LabelInput | null;
};
export type FoodMatch = {
  ingredient_id: number;
  name: string;
  from: MatchFrom;
  /** True when the person picked it; false when it comes from the checked list, a guess or the recipe's name. */
  picked: boolean;
  usda_id: number | null;
  counted_as: string | null;
  recipe_id: number | null;
  makes_quantity: number | null;
  makes_unit: string | null;
  label: Label | null;
};
/** One of a person's foods, so much of it: what it was counted as, its weight and its numbers. */
export type FoodNumbers = FoodMatch & {
  quantity: number | null;
  unit: string | null;
  grams: number | null;
  numbers: Numbers;
  why: Why;
  /** The units this food can be weighed in here ('' is one of it, "1 egg"). */
  units: string[];
  source: string;
};

type Stored = { ingredient_id: number; usda_id: number | null; recipe_id: number | null; label: string | null; makes_quantity: number | null; makes_unit: string | null };
type Source = { from: MatchFrom; food: Food | null; name: string | null; recipe: { id: number; title: string } | null; makes: { quantity: number; unit: string | null } | null; measures: Measure[]; label: Label | null; picked: boolean };
const SHARE_WORDS = /^(batch(?:es)?|servings?|portions?|recipes?)\s+(?:of\s+)?(.+)$/i;
const NONE: Source = { from: 'none', food: null, name: null, recipe: null, makes: null, measures: [], label: null, picked: false };

/** A label's numbers as a food: per 100 g, with one serving (and one of its unit) as measures. */
function labelSource(label: Label, fallback: string): Source {
  const values = NUTRIENTS.map((key) => (label.values[key] != null ? (label.values[key]! * 100) / label.serving_grams : null));
  const name = label.name ?? fallback;
  const measures: Measure[] = [{ unit: 'serving', quantity: label.serving_grams, equals_unit: 'g' }];
  const kind = units.kindOf(label.serving_unit);
  if (kind !== 'mass') {
    const one = label.serving_grams / label.serving_quantity;
    if (label.serving_unit) measures.push({ unit: label.serving_unit, quantity: one, equals_unit: 'g' });
    // "1 bar (40 g)": a line saying "2 protein bars" with no unit is two of them.
    if (kind !== 'volume') measures.push({ unit: null, quantity: one, equals_unit: 'g' });
  }
  return { ...NONE, from: 'label', food: { id: 0, name, values, measures: [] }, name, measures, label, picked: true };
}

/**
 * How much of a recipe a line is, as a share of the whole recipe: "1 batch", "2 servings", "200 g" of it, or
 * "1 cup" of it when the person said how much the whole recipe makes. Null when that can't be told.
 */
function shareOf(quantity: number, unit: string | null, sub: RecipeNutrition, makes: Source['makes']): number | null {
  if (makes) {
    const same = sameAmount(quantity, unit, makes.unit, []);
    if (same) return same.quantity / makes.quantity;
  }
  const said = (unit ?? '').trim().toLowerCase();
  if (!said || /^(batch(es)?|recipes?)$/.test(said)) return quantity;
  if (/^(servings?|portions?)$/.test(said)) return quantity / (sub.servings ?? 1);
  // A weight of it, out of the weight of everything in it.
  const grams = units.convert(quantity, unit, 'g');
  if (grams !== null && sub.grams > 0) return grams / sub.grams;
  return null;
}

/** The units a food can be weighed in, given what is known of it: grams and ounces always. */
function unitsFor(source: Source, own: Measure[]): string[] {
  if (source.recipe) return ['serving', 'batch', 'g', 'oz', ...(source.makes?.unit && !['serving', 'batch', 'g', 'oz'].includes(source.makes.unit) ? [source.makes.unit] : [])];
  if (!source.food) return [];
  const out = ['g', 'oz'];
  for (const u of ['serving', ...(source.label?.serving_unit ? [source.label.serving_unit] : []), 'cup', 'tbsp', 'tsp', 'slice', 'clove', 'stick', '']) {
    if (out.includes(u)) continue;
    if (gramsOf(1, u || null, source.food, own, withStarters(source.name ?? '', []), source.name ?? '')) out.push(u);
  }
  return out;
}

export function nutrition(db: Db, user: number, clock: Clock = () => new Date()) {
  const now = () => stamp(clock());

  /** What one call needs to know of the household's kitchen, read once: recipes, matches and measures. */
  type Kitchen = {
    reach: Awaited<ReturnType<typeof reachOf>>;
    recipes: Map<number, { id: number; title: string; servings: number | null }>;
    titles: Map<string, { id: number; title: string }>;
    picked: Map<number, Stored>;
    own: Map<number, Measure[]>;
    loaded: Set<number>;
    done: Map<number, Worked>;
    /** Set when a recipe was left out because it comes back to one being worked out, so a short answer is not kept. */
    cut: boolean;
  };
  type Worked = { n: RecipeNutrition; raw: Numbers };

  async function kitchenOf(q: Queries): Promise<Kitchen> {
    const reach = await reachOf(q, user);
    const recipes = new Map<number, { id: number; title: string; servings: number | null }>();
    const titles = new Map<string, { id: number; title: string }>();
    for (const r of await q.all<{ id: number; title: string; servings: number | null }>(`SELECT id, title, servings FROM recipes WHERE ${within('owner_id', reach)} ORDER BY id`)) {
      recipes.set(r.id, r);
      const key = foodKey(r.title);
      if (key && !titles.has(key)) titles.set(key, { id: r.id, title: r.title });
    }
    return { reach, recipes, titles, picked: new Map(), own: new Map(), loaded: new Set(), done: new Map(), cut: false };
  }

  /** Reads the person's matches and measures for these foods, once each. */
  async function know(q: Queries, k: Kitchen, ids: number[]) {
    const fresh = [...new Set(ids)].filter((id) => !k.loaded.has(id));
    if (!fresh.length) return;
    fresh.forEach((id) => k.loaded.add(id));
    const marks = fresh.map(() => '?').join(', ');
    for (const m of await q.all<Stored>(
      `SELECT ingredient_id, usda_id, recipe_id, label, makes_quantity, makes_unit FROM food_nutrition WHERE ingredient_id IN (${marks}) AND ${within('owner_id', k.reach)}`, fresh)) k.picked.set(m.ingredient_id, m);
    for (const m of await q.all<{ ingredient_id: number; unit: string; quantity: number; equals_unit: string }>(
      `SELECT ingredient_id, unit, quantity, equals_unit FROM ingredient_measures WHERE ingredient_id IN (${marks}) AND ${within('owner_id', k.reach)} ORDER BY owner_id = ? DESC, id`, [...fresh, user])) {
      k.own.set(m.ingredient_id, [...(k.own.get(m.ingredient_id) ?? []), { unit: m.unit || null, quantity: m.quantity, equals_unit: m.equals_unit || null }]);
    }
  }

  /** Which food a line or a pantry food is counted as. */
  function sourceOf(k: Kitchen, ingredientId: number | null, name: string | null, inRecipe: number | null): Source {
    const stored = ingredientId !== null ? k.picked.get(ingredientId) : undefined;
    if (stored) {
      if (stored.label) {
        try { return labelSource(JSON.parse(stored.label) as Label, name ?? ''); } catch { return NONE; }
      }
      if (stored.recipe_id !== null) {
        const r = k.recipes.get(stored.recipe_id);
        if (!r) return { ...NONE, picked: true };
        return { ...NONE, from: 'recipe', name: r.title, recipe: r, makes: stored.makes_quantity ? { quantity: stored.makes_quantity, unit: stored.makes_unit || null } : null, picked: true };
      }
      const food = stored.usda_id !== null ? foodById(stored.usda_id) : null;
      return food ? { ...NONE, from: 'yours', food, name: food.name, picked: true } : { ...NONE, picked: true };
    }
    if (!name) return NONE;
    // A food with the name of one of the household's recipes ("pizza dough", "taco seasoning") is that recipe.
    const own = k.titles.get(foodKey(name));
    if (own && own.id !== inRecipe) return { ...NONE, from: 'recipe', name: own.title, recipe: own };
    let usda = checkedFood(name);
    let from: MatchFrom = 'checked';
    if (usda === null) { usda = guessFood(name); from = 'guess'; }
    const food = usda !== null ? foodById(usda) : null;
    return food ? { ...NONE, from, food, name: food.name } : NONE;
  }

  /** So much of a food, in grams and numbers, or why it can't be counted. */
  async function amountOf(q: Queries, k: Kitchen, source: Source, quantity: number | null, unit: string | null, own: Measure[], said: string, seen: Set<number>):
    Promise<{ grams: number; numbers: Numbers; guessed: boolean } | { why: Exclude<Why, null> }> {
    if (!source.food && !source.recipe) return { why: 'no match' };
    if (quantity === null || !(quantity > 0)) return { why: 'no amount' };
    if (source.recipe) {
      // A recipe inside a recipe: its own numbers first, then the share of it this line uses. A recipe that comes
      // back to itself is not counted twice over.
      if (seen.has(source.recipe.id)) { k.cut = true; return { why: 'no match' }; }
      const sub = await workIn(q, k, source.recipe.id, seen);
      if (sub.n.counted === 0) return { why: 'no match' };
      // "8 flour tortillas" is eight tortillas, not eight batches of the recipe with that name. "1 pizza dough" is one batch.
      if (!source.picked && !(unit ?? '').trim() && (quantity > 1 || /[^s]s$/i.test(source.recipe.title.trim()))) return { why: 'needs size' };
      const share = shareOf(quantity, unit, sub.n, source.makes);
      if (share === null) return { why: 'needs size' };
      return { grams: units.convert(quantity, unit, 'g') ?? sub.n.grams * share, numbers: scale(sub.raw, share), guessed: sub.n.guessed > 0 };
    }
    const g = gramsOf(quantity, unit, source.food!, [...source.measures, ...own], withStarters(said, []), said);
    if (!g) return { why: 'no weight' };
    return { grams: g.grams, numbers: numbersFor(source.food!, g.grams), guessed: source.from === 'guess' };
  }

  async function recipeOf(q: Queries, id: number) {
    const reach = await reachOf(q, user);
    const recipe = await q.get<{ id: number }>(`SELECT id FROM recipes WHERE id = ? AND ${within('owner_id', reach)}`, [id]);
    if (!recipe) throw new Problem(404, "That recipe isn't here anymore. It may have been deleted.");
    return recipe;
  }

  async function workIn(q: Queries, k: Kitchen, id: number, seen: Set<number>): Promise<Worked> {
    const done = k.done.get(id);
    if (done) return done;
    const recipe = k.recipes.get(id);
    if (!recipe) throw new Problem(404, "That recipe isn't here anymore. It may have been deleted.");
    const inner = new Set([...seen, id]);
    const rows = await q.all<{ id: number; text: string; quantity: number | null; unit: string | null; ingredient_id: number | null; name: string | null }>(
      `SELECT l.id, l.text, l.quantity, l.unit, l.ingredient_id, i.name FROM recipe_lines l LEFT JOIN ingredients i ON i.id = l.ingredient_id
       WHERE l.recipe_id = ? AND l.part = 'ingredients' AND l.is_heading = 0 ORDER BY l.sort_order, l.id`, [id]);
    await know(q, k, rows.map((r) => r.ingredient_id).filter((x): x is number => x !== null));
    const skipped = new Set((await q.all<{ ingredient_id: number }>('SELECT ingredient_id FROM recipe_nutrition_skips WHERE recipe_id = ?', [id])).map((r) => r.ingredient_id));

    const total: Numbers = {};
    let grams = 0; let counted = 0; let guessed = 0;
    const lines: NutritionLine[] = [];
    for (const row of rows) {
      const read = row.quantity === null && row.ingredient_id === null ? readLine(row.text) : null;
      const quantity = read ? read.quantity : row.quantity;
      let unit = read ? read.unit : row.unit;
      let name = row.name ?? read?.name ?? null;
      // "2 servings chili", "1 batch of pizza dough": the line reader keeps those words in the name.
      const share = !unit && name ? name.match(SHARE_WORDS) : null;
      if (share) { unit = share[1]!.toLowerCase(); name = share[2]!; }
      const source = sourceOf(k, row.ingredient_id, name, id);
      const base = { id: row.id, text: row.text, ingredient_id: row.ingredient_id, ingredient: name, usda_id: source.food && source.from !== 'label' ? source.food.id : null, usda_name: source.name, recipe_id: source.recipe?.id ?? null, from: source.from, picked: source.picked };
      const none = (why: Why): NutritionLine => ({ ...base, grams: null, counted: false, why, kcal: null, protein: null });
      if (row.ingredient_id !== null && skipped.has(row.ingredient_id)) { lines.push(none('left out')); continue; }
      const got = await amountOf(q, k, source, quantity, unit, row.ingredient_id !== null ? k.own.get(row.ingredient_id) ?? [] : [], name ?? '', inner);
      if ('why' in got) { lines.push(none(got.why)); continue; }
      add(total, got.numbers);
      grams += got.grams; counted += 1;
      if (got.guessed) guessed += 1;
      lines.push({ ...base, grams: Math.round(got.grams), counted: true, why: null, kcal: Math.round(got.numbers.kcal ?? 0), protein: Math.round((got.numbers.protein ?? 0) * 10) / 10 });
    }
    const servings = recipe.servings && recipe.servings > 0 ? recipe.servings : null;
    const worked: Worked = {
      raw: total,
      n: {
        recipe_id: id, servings, total: tidy(total), per_serving: tidy(scale(total, 1 / (servings ?? 1))), grams: Math.round(grams),
        counted, lines_total: rows.length, no_amount: lines.filter((l) => l.why === 'no amount').length, guessed, lines, source: SOURCE,
      },
    };
    // A recipe in a loop comes out different depending on where the loop was entered, so its answer is not kept for the others.
    if (!k.cut) k.done.set(id, worked);
    if (seen.size === 0) k.cut = false;
    return worked;
  }

  async function work(q: Queries, id: number, k?: Kitchen): Promise<RecipeNutrition> {
    await recipeOf(q, id);
    return (await workIn(q, k ?? await kitchenOf(q), id, new Set())).n;
  }

  async function ingredientOf(q: Queries, id: number) {
    const reach = await reachOf(q, user);
    const food = await q.get<{ id: number; owner_id: number; name: string }>(`SELECT id, owner_id, name FROM ingredients WHERE id = ? AND ${within('owner_id', reach)}`, [id]);
    if (!food) throw new Problem(404, "That food isn't here anymore.");
    return food;
  }

  async function matchOf(q: Queries, k: Kitchen, food: { id: number; name: string }): Promise<{ match: FoodMatch; source: Source }> {
    await know(q, k, [food.id]);
    const source = sourceOf(k, food.id, food.name, null);
    const stored = k.picked.get(food.id);
    return {
      source,
      match: {
        ingredient_id: food.id, name: food.name, from: source.from, picked: source.picked, usda_id: source.food && source.from !== 'label' ? source.food.id : null,
        counted_as: source.name, recipe_id: source.recipe?.id ?? null, makes_quantity: stored?.makes_quantity ?? null, makes_unit: stored?.makes_unit ?? null, label: source.label,
      },
    };
  }

  return {
    /** A recipe's numbers, with each line and how it was counted. */
    recipe: (id: number) => work(db, id),

    /** Calories and protein for one serving of each recipe, for the week's meals and other apps. Recipes this person cannot see are left out. */
    async recipes(ids: number[]): Promise<Record<number, { kcal: number | null; protein: number | null; counted: number; lines_total: number; servings: number | null }>> {
      const out: Record<number, { kcal: number | null; protein: number | null; counted: number; lines_total: number; servings: number | null }> = {};
      const k = await kitchenOf(db);
      for (const id of [...new Set(ids)].slice(0, 100)) {
        if (!k.recipes.has(id)) continue;
        const n = (await workIn(db, k, id, new Set())).n;
        out[id] = { kcal: n.counted ? n.per_serving.kcal ?? 0 : null, protein: n.counted ? n.per_serving.protein ?? 0 : null, counted: n.counted, lines_total: n.lines_total, servings: n.servings };
      }
      return out;
    },

    /** Search the food table, to pick a match by hand. */
    search: (text: string) => searchFoods(text),

    /** One USDA food: its name, its numbers for 100 g and its measures. */
    food(id: number) {
      const food = foodById(id);
      if (!food) throw new Problem(404, "That food isn't in the food table.");
      return { id: food.id, name: food.name, per_100g: tidy(numbersFor(food, 100)), measures: food.measures.map(([name, g]) => ({ name, grams: g })) };
    },

    /** What one of the person's foods is counted as, everywhere. */
    async match(ingredientId: number): Promise<FoodMatch> {
      const food = await ingredientOf(db, ingredientId);
      return (await matchOf(db, await kitchenOf(db), food)).match;
    },

    /**
     * So much of one of the person's foods ("weigh a single food"): its weight and numbers. With no amount, just
     * what it is counted as and the units it can be weighed in.
     */
    async ingredient(ingredientId: number, quantity: number | null, unit: string | null): Promise<FoodNumbers> {
      const food = await ingredientOf(db, ingredientId);
      const k = await kitchenOf(db);
      const { match, source } = await matchOf(db, k, food);
      const own = k.own.get(food.id) ?? [];
      const got = quantity === null ? null : await amountOf(db, k, source, quantity, unit || null, own, food.name, new Set());
      const ok = got && !('why' in got) ? got : null;
      return {
        ...match, quantity, unit: unit || null, grams: ok ? Math.round(ok.grams * 10) / 10 : null, numbers: ok ? tidy(ok.numbers) : {},
        why: got && 'why' in got ? got.why : null, units: unitsFor(source, [...source.measures, ...own]), source: SOURCE,
      };
    },

    /**
     * The person's match for one of their foods, for every recipe and the pantry: a USDA food (or null for "none of
     * these": the food is then not counted), one of their recipes, or numbers from its label. Checked by the
     * person, so it is never shown as a guess again.
     */
    async setMatch(ingredientId: number, input: FoodMatchInput): Promise<FoodMatch> {
      let label: Label | null = null;
      let recipeId: number | null = null;
      let usda: number | null = null;
      let makesQuantity: number | null = null;
      let makesUnit: string | null = null;
      if (input.label) label = checkLabel(input.label);
      else if (input.recipe_id != null) {
        recipeId = Number(input.recipe_id);
        if (input.makes_quantity != null && String(input.makes_quantity).trim() !== '') {
          makesQuantity = Number(input.makes_quantity);
          if (!(makesQuantity > 0) || makesQuantity > 100000) throw new Problem(400, 'Type how much the whole recipe makes, like 4 cups or 12 cookies.');
          makesUnit = input.makes_unit?.trim() ? input.makes_unit.trim().slice(0, 30) : null;
        }
      } else if (input.usda_id !== undefined) {
        usda = input.usda_id === null ? null : Number(input.usda_id);
        if (usda !== null && !foodById(usda)) throw new Problem(400, "That food isn't in the food table.");
      } else throw new Problem(400, 'Pick a food, one of your recipes, or type the label.');
      return atomic(db, async (tx) => {
        const food = await ingredientOf(tx, ingredientId);
        const k = await kitchenOf(tx);
        if (recipeId !== null && !k.recipes.has(recipeId)) throw new Problem(400, "That recipe isn't here anymore. It may have been deleted.");
        await tx.run('DELETE FROM food_nutrition WHERE ingredient_id = ?', [food.id]);
        await tx.run('INSERT INTO food_nutrition (owner_id, ingredient_id, usda_id, recipe_id, label, makes_quantity, makes_unit, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [food.owner_id, food.id, usda, recipeId, label ? JSON.stringify(label) : null, makesQuantity, makesUnit, now()]);
        return (await matchOf(tx, k, food)).match;
      });
    },

    /** Forgets the person's match: the food goes back to the checked list, a recipe of the same name, or a guess. */
    async clearMatch(ingredientId: number) {
      return atomic(db, async (tx) => {
        const food = await ingredientOf(tx, ingredientId);
        await tx.run('DELETE FROM food_nutrition WHERE ingredient_id = ?', [food.id]);
        return { ingredient_id: food.id };
      });
    },

    /** Reads a label's words into the fields to check: nothing is saved. */
    readLabel: (text: string) => readLabel(String(text ?? '').slice(0, 5000)),

    /** Leaves a food out of one recipe's numbers (frying oil, a brine), or counts it again. */
    async leaveOut(recipeId: number, ingredientId: number, out: boolean) {
      return atomic(db, async (tx) => {
        await recipeOf(tx, recipeId);
        const food = await ingredientOf(tx, ingredientId);
        const used = await tx.get('SELECT 1 FROM recipe_lines WHERE recipe_id = ? AND ingredient_id = ?', [recipeId, food.id]);
        if (!used) throw new Problem(400, "That food isn't in this recipe.");
        await tx.run('DELETE FROM recipe_nutrition_skips WHERE recipe_id = ? AND ingredient_id = ?', [recipeId, food.id]);
        if (out) await tx.run('INSERT INTO recipe_nutrition_skips (recipe_id, ingredient_id, created_at) VALUES (?, ?, ?)', [recipeId, food.id, now()]);
        return work(tx, recipeId);
      });
    },
  };
}
export type Nutrition = ReturnType<typeof nutrition>;
