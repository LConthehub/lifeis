/**
 * Nutrition from ingredients: a recipe's calories, protein and the rest, worked out from its ingredient lines.
 *
 * The numbers come from the USDA food table that ships inside Life Is (foodTable.json, built by
 * scripts/food-table.mjs from FoodData Central "SR Legacy", public domain). Nothing is looked up anywhere: it
 * works the same on a phone that keeps its data on the phone.
 *
 * How a line becomes numbers:
 *   1. Its food (the person's ingredient) is matched to one USDA food, once per food, not per line. A match the
 *      person picked wins; then the checked list of everyday names (nutritionNames.ts); then a guess from the
 *      words, marked "not checked".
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

export type MatchFrom = 'yours' | 'checked' | 'guess' | 'none';
export type NutritionLine = {
  /** The line's id, and the line as written. */
  id: number;
  text: string;
  ingredient_id: number | null;
  ingredient: string | null;
  /** The USDA food it was matched to, and how: picked by the person, on the checked list, a guess, or none. */
  usda_id: number | null;
  usda_name: string | null;
  from: MatchFrom;
  grams: number | null;
  /** Whether it is in the numbers, and when not, why: no amount, no weight for its measure, no match, or left out. */
  counted: boolean;
  why: 'no amount' | 'no weight' | 'no match' | 'left out' | null;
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
export type FoodMatchInput = { usda_id: number | null };

export function nutrition(db: Db, user: number, clock: Clock = () => new Date()) {
  const now = () => stamp(clock());

  async function recipeOf(q: Queries, id: number) {
    const reach = await reachOf(q, user);
    const recipe = await q.get<{ id: number; servings: number | null }>(`SELECT id, servings FROM recipes WHERE id = ? AND ${within('owner_id', reach)}`, [id]);
    if (!recipe) throw new Problem(404, "That recipe isn't here anymore. It may have been deleted.");
    return { recipe, reach };
  }

  async function work(q: Queries, id: number): Promise<RecipeNutrition> {
    const { recipe, reach } = await recipeOf(q, id);
    const rows = await q.all<{ id: number; text: string; quantity: number | null; unit: string | null; ingredient_id: number | null; name: string | null }>(
      `SELECT l.id, l.text, l.quantity, l.unit, l.ingredient_id, i.name FROM recipe_lines l LEFT JOIN ingredients i ON i.id = l.ingredient_id
       WHERE l.recipe_id = ? AND l.part = 'ingredients' AND l.is_heading = 0 ORDER BY l.sort_order, l.id`, [id]);
    const ids = [...new Set(rows.map((r) => r.ingredient_id).filter((x): x is number => x !== null))];
    const picked = new Map<number, number | null>();
    const own = new Map<number, Measure[]>();
    if (ids.length) {
      const marks = ids.map(() => '?').join(', ');
      for (const m of await q.all<{ ingredient_id: number; usda_id: number | null }>(
        `SELECT ingredient_id, usda_id FROM food_nutrition WHERE ingredient_id IN (${marks}) AND ${within('owner_id', reach)}`, ids)) picked.set(m.ingredient_id, m.usda_id);
      for (const m of await q.all<{ ingredient_id: number; unit: string; quantity: number; equals_unit: string }>(
        `SELECT ingredient_id, unit, quantity, equals_unit FROM ingredient_measures WHERE ingredient_id IN (${marks}) AND ${within('owner_id', reach)} ORDER BY owner_id = ? DESC, id`, [...ids, user])) {
        own.set(m.ingredient_id, [...(own.get(m.ingredient_id) ?? []), { unit: m.unit || null, quantity: m.quantity, equals_unit: m.equals_unit || null }]);
      }
    }
    const skipped = new Set((await q.all<{ ingredient_id: number }>('SELECT ingredient_id FROM recipe_nutrition_skips WHERE recipe_id = ?', [id])).map((r) => r.ingredient_id));

    const total: Numbers = {};
    let grams = 0; let counted = 0; let guessed = 0;
    const lines: NutritionLine[] = rows.map((row) => {
      const read = row.quantity === null && row.ingredient_id === null ? readLine(row.text) : null;
      const quantity = read ? read.quantity : row.quantity;
      const unit = read ? read.unit : row.unit;
      const name = row.name ?? read?.name ?? null;
      let usda: number | null = null; let from: MatchFrom = 'none';
      if (row.ingredient_id !== null && picked.has(row.ingredient_id)) { usda = picked.get(row.ingredient_id)!; from = usda === null ? 'none' : 'yours'; }
      else if (name) {
        usda = checkedFood(name); from = usda !== null ? 'checked' : 'none';
        if (usda === null) { usda = guessFood(name); from = usda !== null ? 'guess' : 'none'; }
      }
      const food = usda !== null ? foodById(usda) : null;
      const base = { id: row.id, text: row.text, ingredient_id: row.ingredient_id, ingredient: name, usda_id: food?.id ?? null, usda_name: food?.name ?? null, from: food ? from : 'none' as MatchFrom };
      const none = (why: NutritionLine['why'], g: number | null = null): NutritionLine => ({ ...base, grams: g, counted: false, why, kcal: null, protein: null });
      if (row.ingredient_id !== null && skipped.has(row.ingredient_id)) return none('left out');
      if (!food) return none('no match');
      if (quantity === null || !(quantity > 0)) return none('no amount');
      const g = gramsOf(quantity, unit, food, row.ingredient_id !== null ? own.get(row.ingredient_id) ?? [] : [], withStarters(name ?? '', []), name ?? '');
      if (!g) return none('no weight');
      const numbers = numbersFor(food, g.grams);
      add(total, numbers);
      grams += g.grams; counted += 1;
      if (from === 'guess') guessed += 1;
      return { ...base, grams: Math.round(g.grams), counted: true, why: null, kcal: Math.round(numbers.kcal ?? 0), protein: Math.round((numbers.protein ?? 0) * 10) / 10 };
    });
    const servings = recipe.servings && recipe.servings > 0 ? recipe.servings : null;
    return {
      recipe_id: id, servings, total: tidy(total), per_serving: tidy(scale(total, 1 / (servings ?? 1))), grams: Math.round(grams),
      counted, lines_total: rows.length, no_amount: lines.filter((l) => l.why === 'no amount').length, guessed, lines, source: SOURCE,
    };
  }

  async function ingredientOf(q: Queries, id: number) {
    const reach = await reachOf(q, user);
    const food = await q.get<{ id: number; owner_id: number; name: string }>(`SELECT id, owner_id, name FROM ingredients WHERE id = ? AND ${within('owner_id', reach)}`, [id]);
    if (!food) throw new Problem(404, "That food isn't here anymore.");
    return food;
  }

  return {
    /** A recipe's numbers, with each line and how it was counted. */
    recipe: (id: number) => work(db, id),

    /** Calories and protein for one serving of each recipe, for the week's meals. Recipes this person cannot see are left out. */
    async recipes(ids: number[]): Promise<Record<number, { kcal: number | null; protein: number | null; counted: number; lines_total: number }>> {
      const out: Record<number, { kcal: number | null; protein: number | null; counted: number; lines_total: number }> = {};
      for (const id of [...new Set(ids)].slice(0, 100)) {
        try {
          const n = await work(db, id);
          out[id] = { kcal: n.counted ? n.per_serving.kcal ?? 0 : null, protein: n.counted ? n.per_serving.protein ?? 0 : null, counted: n.counted, lines_total: n.lines_total };
        } catch (e) { if (!(e instanceof Problem)) throw e; }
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

    /**
     * The person's match for one of their foods, for every recipe that uses it: a USDA food, or null for "none of
     * these" (the food is then not counted). Checked by the person, so it is never shown as a guess again.
     */
    async setMatch(ingredientId: number, input: FoodMatchInput) {
      if (input.usda_id !== null && !foodById(input.usda_id)) throw new Problem(400, "That food isn't in the food table.");
      return atomic(db, async (tx) => {
        const food = await ingredientOf(tx, ingredientId);
        await tx.run('DELETE FROM food_nutrition WHERE ingredient_id = ?', [food.id]);
        await tx.run('INSERT INTO food_nutrition (owner_id, ingredient_id, usda_id, updated_at) VALUES (?, ?, ?, ?)', [food.owner_id, food.id, input.usda_id, now()]);
        return { ingredient_id: food.id, usda_id: input.usda_id };
      });
    },

    /** Forgets the person's match: the food goes back to the checked list or a guess. */
    async clearMatch(ingredientId: number) {
      return atomic(db, async (tx) => {
        const food = await ingredientOf(tx, ingredientId);
        await tx.run('DELETE FROM food_nutrition WHERE ingredient_id = ?', [food.id]);
        return { ingredient_id: food.id };
      });
    },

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
