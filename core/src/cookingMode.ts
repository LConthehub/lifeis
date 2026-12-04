/**
 * Cooking mode: what each step of a recipe uses, and a person's place in a dish they are cooking.
 *
 * Amounts with each step. A step's words are matched to the recipe's ingredient names with plain word matching,
 * with no AI. A match shows the recipe's FULL amount of that ingredient, for the servings asked ("Butter: 4 tbsp in
 * the recipe"), never a part of it. When a match is not clear it shows nothing for that ingredient: the same
 * ingredient listed twice, or a short name ("oil") that could be two of them ("olive oil", "sesame oil"). A person
 * can fix a step by saying which ingredients it uses and how much, in their own words. The fix is kept with the
 * recipe step and is used instead of the matching, until they clear it.
 *
 * Your place. A person's place in a recipe (the open step, what is checked, the servings, and the meal of The week
 * it was opened from) is kept for them alone, one place for each recipe. A save carries the time the page made it,
 * so a save that arrives late (sent from a queue after being offline) never replaces a newer one.
 *
 * "A note for next time" is written onto the recipe's own notes, the way the recipe form's Notes box is.
 */
import { atomic, type Db, type Queries } from './db.ts';
import { reachOf, within } from './household.ts';
import { Problem } from './problem.ts';
import { cut, TEXT_LIMIT } from './recipeText.ts';
import { clean, stamp, todayOf, type Clock } from './small.ts';
import * as units from './units.ts';

/** The most a page may be ahead of this clock before the time it sent is treated as now (a phone with a wrong clock must not block every later save). */
const MOST_AHEAD_MS = 5 * 60_000;
const MOST_STEP = 10_000;
const MOST_CHECKED = 1000;
const MOST_FIX = 20;

export type StepUse = {
  /** Where the ingredient is in the recipe's ingredient lines (headings count), or null for a fix naming something the recipe does not list. */
  line: number | null;
  name: string;
  /** How much, in words: "4 tbsp" from the recipe (scaled), or what the person wrote for a fix. */
  amount: string | null;
  /** What to show: "Butter: 4 tbsp in the recipe", or the person's own "Butter: half of it". */
  text: string;
  from: 'recipe' | 'fix';
};

export type StepAmounts = {
  /** Where the step is in the recipe's steps (headings count): the number the page sends back to fix it. */
  position: number;
  text: string;
  is_heading: boolean;
  uses: StepUse[];
  /** True when the person's fix is used for this step instead of the matching. */
  fixed: boolean;
};

export type RecipeAmounts = { recipe_id: number; title: string; recipe_servings: number | null; servings: number | null; steps: StepAmounts[] };

export type FixInput = { name: string; amount?: string | null };

export type PlaceInput = {
  step?: number | null;
  servings?: number | null;
  checked_ingredients?: number[] | null;
  checked_steps?: number[] | null;
  meal_plan_id?: number | null;
  /** The time the page made this save (a date and time). */
  updated_at: string;
};

export type Place = {
  recipe_id: number;
  title: string;
  /** The open step, counted from 0 over all the recipe's step lines. */
  step: number;
  /** "3 of 8": the open step's number among the steps that are not headings, and how many there are. */
  position: number;
  total: number;
  servings: number | null;
  checked_ingredients: number[];
  checked_steps: number[];
  meal_plan_id: number | null;
  updated_at: string;
};

type PlaceRow = {
  recipe_id: number; step: number; servings: number | null; checked_ingredients: string; checked_steps: string;
  meal_plan_id: number | null; client_at: number; title: string;
};

type Line = { is_heading: number; text: string; quantity: number | null; unit: string | null };

// ---------- matching a step's words to the ingredients ----------

/** The words of some text, each one in the form used for matching ("tomatoes" and "tomato" are one). */
function wordsOf(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean).map((w) => units.nameKey(w) || w);
}

/** A step's words in one form, so a fix still finds its step after a change of spacing or capitals. */
export const stepKey = (text: string): string => cut(text.toLowerCase().replace(/\s+/g, ' ').trim(), 5000);

const capital = (name: string) => (name ? name.charAt(0).toUpperCase() + name.slice(1) : name);

export type Ingredient = { line: number; name: string; words: string[]; head: string; quantity: number | null; unit: string | null; note: string | null; key: string };

function ingredientsOf(lines: Line[]): Ingredient[] {
  const out: Ingredient[] = [];
  lines.forEach((line, at) => {
    if (line.is_heading) return;
    const parsed = units.parseLine(line.text);
    const words = wordsOf(parsed.name);
    if (words.length === 0) return;
    out.push({ line: at, name: capital(parsed.name.trim()), words, head: words[words.length - 1]!, quantity: line.quantity, unit: line.unit, note: parsed.note, key: words.join(' ') });
  });
  return out;
}

/**
 * Which ingredients a step uses, only where it is clear. A whole name found in the step ("olive oil") is a match
 * unless the recipe lists that name twice. Failing that, the last word of a longer name ("butter" for "unsalted
 * butter") is a match only when no other ingredient ends in the same word.
 */
export function ingredientsInStep(stepText: string, ingredients: Ingredient[]): Ingredient[] {
  const tokens = wordsOf(stepText);
  const used = tokens.map(() => false);
  const found = new Set<Ingredient>();
  const group = (key: string) => ingredients.filter((i) => i.key === key);
  const at = (words: string[]): number => {
    for (let s = 0; s + words.length <= tokens.length; s += 1) {
      if (words.every((w, k) => tokens[s + k] === w && !used[s + k])) return s;
    }
    return -1;
  };
  // Whole names first, the longest first, so "olive oil" is not also taken for "oil".
  const byLength = [...new Map(ingredients.map((i) => [i.key, i.words])).entries()].sort((a, b) => b[1].length - a[1].length);
  const whole = new Set<string>();
  for (const [key, words] of byLength) {
    const s = at(words);
    if (s < 0) continue;
    for (let k = 0; k < words.length; k += 1) used[s + k] = true;
    whole.add(key);
    const same = group(key);
    if (same.length === 1) found.add(same[0]!); // listed twice: not clear, so none
  }
  // The last word of a longer name, when it is the only ingredient ending in that word.
  const heads = new Map<string, Ingredient[]>();
  for (const i of ingredients) heads.set(i.head, [...(heads.get(i.head) ?? []), i]);
  for (const [head, list] of heads) {
    if (list.length !== 1) continue;
    const only = list[0]!;
    if (whole.has(only.key) || only.words.length < 2) continue;
    const s = tokens.findIndex((t, k) => t === head && !used[k]);
    if (s >= 0) { used[s] = true; found.add(only); }
  }
  return ingredients.filter((i) => found.has(i));
}

function fromRecipe(i: Ingredient, factor: number): StepUse {
  const amount = i.quantity !== null ? units.amount(i.quantity * factor, i.unit) : (i.note ?? 'some');
  return { line: i.line, name: i.name, amount, text: `${i.name}: ${amount} in the recipe`, from: 'recipe' };
}

type Fix = { name: string; amount: string | null };

function fromFix(f: Fix, ingredients: Ingredient[]): StepUse {
  const key = wordsOf(f.name).join(' ');
  const same = ingredients.filter((i) => i.key === key);
  return { line: same.length === 1 ? same[0]!.line : null, name: f.name, amount: f.amount, text: f.amount ? `${f.name}: ${f.amount}` : f.name, from: 'fix' };
}

function readFix(text: string): Fix[] {
  try {
    const list = JSON.parse(text) as unknown;
    return Array.isArray(list) ? list.filter((f): f is Fix => Boolean(f) && typeof f.name === 'string').map((f) => ({ name: f.name, amount: typeof f.amount === 'string' ? f.amount : null })) : [];
  } catch {
    return [];
  }
}

const listOf = (text: string): number[] => {
  try {
    const list = JSON.parse(text) as unknown;
    return Array.isArray(list) ? list.filter((n): n is number => Number.isInteger(n)) : [];
  } catch {
    return [];
  }
};

/** A list of positions a page sent: whole numbers from 0 up, each once, in order. */
function positions(value: number[] | null | undefined, what: string): number[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value) || value.length > MOST_CHECKED || !value.every((n) => Number.isInteger(n) && n >= 0 && n <= MOST_STEP)) throw new Problem(400, `${what} is not a list of places in the recipe`);
  return [...new Set(value)].sort((a, b) => a - b);
}

export function cookingMode(db: Db, user: number, clock: Clock = () => new Date()) {
  /** The recipe, when this person may see it (their own, or an adult's in the household), with its lines. */
  async function recipeOf(q: Queries, id: number) {
    const reach = await reachOf(q, user);
    const recipe = await q.get<{ id: number; title: string; servings: number | null; notes: string | null }>(
      `SELECT id, title, servings, notes FROM recipes WHERE id = ? AND ${within('owner_id', reach)}`, [id]);
    if (!recipe) throw new Problem(404, "That recipe isn't here anymore. It may have been deleted.");
    const lines = await q.all<Line & { part: string }>(
      'SELECT part, is_heading, text, quantity, unit FROM recipe_lines WHERE recipe_id = ? ORDER BY part, sort_order', [id]);
    return { ...recipe, ingredients: lines.filter((l) => l.part === 'ingredients'), steps: lines.filter((l) => l.part === 'steps') };
  }

  /** The open step as "3 of 8": its number among the steps that are not headings. Headings are not steps. */
  async function progress(q: Queries, recipe: number, step: number): Promise<{ position: number; total: number }> {
    const row = await q.get<{ total: number; before: number }>(
      `SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN sort_order <= ? THEN 1 ELSE 0 END), 0) AS before FROM recipe_lines
       WHERE recipe_id = ? AND part = 'steps' AND is_heading = 0`, [step, recipe]);
    const total = row?.total ?? 0;
    return { total, position: total === 0 ? 0 : Math.max(1, Math.min(total, row?.before ?? 0)) };
  }

  async function placeOf(q: Queries, row: PlaceRow): Promise<Place> {
    return {
      recipe_id: row.recipe_id, title: row.title, step: row.step, ...(await progress(q, row.recipe_id, row.step)), servings: row.servings,
      checked_ingredients: listOf(row.checked_ingredients), checked_steps: listOf(row.checked_steps), meal_plan_id: row.meal_plan_id,
      updated_at: new Date(row.client_at).toISOString(),
    };
  }

  const placeRow = (q: Queries, recipe: number) => q.get<PlaceRow>(
    `SELECT p.recipe_id, p.step, p.servings, p.checked_ingredients, p.checked_steps, p.meal_plan_id, p.client_at, r.title
     FROM cooking_places p JOIN recipes r ON r.id = p.recipe_id WHERE p.owner_id = ? AND p.recipe_id = ?`, [user, recipe]);

  async function stepAt(q: Queries, recipeId: number, position: number) {
    const recipe = await recipeOf(q, recipeId);
    const step = Number.isInteger(position) ? recipe.steps[position] : undefined;
    if (!step) throw new Problem(404, "That step isn't in the recipe anymore.");
    return { recipe, step };
  }

  return {
    // ---------- amounts with each step ----------

    /** Each step with the ingredients it uses and how much, for these servings (the recipe's own when none is given). */
    async stepAmounts(recipeId: number, servings?: number | null): Promise<RecipeAmounts> {
      if (servings != null && !(servings > 0 && servings <= 1000)) throw new Problem(400, 'Servings is a number above 0');
      const recipe = await recipeOf(db, recipeId);
      const factor = servings && recipe.servings ? servings / recipe.servings : 1;
      const ingredients = ingredientsOf(recipe.ingredients);
      const fixes = new Map((await db.all<{ step_key: string; uses: string }>('SELECT step_key, uses FROM cooking_step_fixes WHERE recipe_id = ?', [recipeId])).map((f) => [f.step_key, readFix(f.uses)]));
      return {
        recipe_id: recipe.id, title: recipe.title, recipe_servings: recipe.servings, servings: servings ?? recipe.servings,
        steps: recipe.steps.map((step, position): StepAmounts => {
          if (step.is_heading) return { position, text: step.text, is_heading: true, uses: [], fixed: false };
          const fix = fixes.get(stepKey(step.text));
          return {
            position, text: step.text, is_heading: false, fixed: fix !== undefined,
            uses: fix ? fix.map((f) => fromFix(f, ingredients)) : ingredientsInStep(step.text, ingredients).map((i) => fromRecipe(i, factor)),
          };
        }),
      };
    },

    /** Say which ingredients a step uses and how much (in the person's words). It is used instead of the matching. An empty list says the step uses none. */
    async fixStep(recipeId: number, position: number, uses: FixInput[]): Promise<StepAmounts> {
      if (!Array.isArray(uses) || uses.length > MOST_FIX) throw new Problem(400, `A step can name ${MOST_FIX} ingredients at most`);
      const kept: Fix[] = [];
      for (const use of uses) {
        const name = clean(use?.name, 80);
        if (!name) throw new Problem(400, 'Say which ingredient it is');
        if (!kept.some((k) => k.name.toLowerCase() === name.toLowerCase())) kept.push({ name, amount: clean(use.amount, 80) });
      }
      const { step } = await atomic(db, async (tx) => {
        const found = await stepAt(tx, recipeId, position);
        if (found.step.is_heading) throw new Problem(400, 'That is a heading, not a step.');
        await tx.run(
          `INSERT INTO cooking_step_fixes (recipe_id, step_key, uses, made_by, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(recipe_id, step_key) DO UPDATE SET uses = excluded.uses, made_by = excluded.made_by, updated_at = excluded.updated_at`,
          [recipeId, stepKey(found.step.text), JSON.stringify(kept), user, stamp(clock())]);
        return found;
      });
      const recipe = await this.stepAmounts(recipeId);
      return recipe.steps[position] ?? { position, text: step.text, is_heading: false, uses: [], fixed: true };
    },

    /** Go back to the matching for this step. A step with no fix is left as it is. */
    async clearFix(recipeId: number, position: number): Promise<StepAmounts> {
      await atomic(db, async (tx) => {
        const { step } = await stepAt(tx, recipeId, position);
        await tx.run('DELETE FROM cooking_step_fixes WHERE recipe_id = ? AND step_key = ?', [recipeId, stepKey(step.text)]);
      });
      return (await this.stepAmounts(recipeId)).steps[position]!;
    },

    // ---------- your place ----------

    /** The person's place in this recipe, or null when none is kept. */
    async getPlace(recipeId: number): Promise<Place | null> {
      const row = await placeRow(db, recipeId);
      if (!row) return null;
      try {
        await recipeOf(db, recipeId);
      } catch {
        return null; // a recipe that is no longer shared with them
      }
      return placeOf(db, row);
    },

    /** Every dish the person has open, the one they saved last first. */
    async listPlaces(): Promise<Place[]> {
      const reach = await reachOf(db, user);
      const rows = await db.all<PlaceRow>(
        `SELECT p.recipe_id, p.step, p.servings, p.checked_ingredients, p.checked_steps, p.meal_plan_id, p.client_at, r.title
         FROM cooking_places p JOIN recipes r ON r.id = p.recipe_id WHERE p.owner_id = ? AND ${within('r.owner_id', reach)}
         ORDER BY p.client_at DESC, p.recipe_id DESC`, [user]);
      const out: Place[] = [];
      for (const row of rows) out.push(await placeOf(db, row));
      return out;
    },

    /**
     * Keep the person's place in a recipe: the whole place, in place of what was kept. Saving the same thing twice
     * changes nothing more. A save made earlier than the one kept is not used (`saved` is false, and the place
     * that is kept comes back), so a queue sent late cannot undo what was done since.
     */
    async savePlace(recipeId: number, input: PlaceInput): Promise<{ saved: boolean; place: Place }> {
      const sent = Date.parse(String(input.updated_at ?? ''));
      if (!Number.isFinite(sent)) throw new Problem(400, 'Say when this was saved');
      const step = input.step ?? 0;
      if (!Number.isInteger(step) || step < 0 || step > MOST_STEP) throw new Problem(400, 'That step is not in the recipe');
      if (input.servings != null && !(input.servings > 0 && input.servings <= 1000)) throw new Problem(400, 'Servings is a number above 0');
      const ingredients = positions(input.checked_ingredients, 'What you checked off in the ingredients');
      const steps = positions(input.checked_steps, 'What you checked off in the steps');
      return atomic(db, async (tx) => {
        await recipeOf(tx, recipeId);
        const at = Math.min(sent, clock().getTime() + MOST_AHEAD_MS);
        const kept = await placeRow(tx, recipeId);
        if (kept && kept.client_at > at) return { saved: false, place: await placeOf(tx, kept) };
        let meal: number | null = input.meal_plan_id ?? null;
        if (meal !== null) {
          const reach = await reachOf(tx, user);
          // A meal that is gone, or not theirs to see, is left off rather than failing a save that was queued.
          if (!Number.isInteger(meal) || !(await tx.get(`SELECT id FROM meal_plan WHERE id = ? AND ${within('owner_id', reach)}`, [meal]))) meal = null;
        }
        await tx.run(
          `INSERT INTO cooking_places (owner_id, recipe_id, step, servings, checked_ingredients, checked_steps, meal_plan_id, client_at, saved_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(owner_id, recipe_id) DO UPDATE SET step = excluded.step, servings = excluded.servings, checked_ingredients = excluded.checked_ingredients,
             checked_steps = excluded.checked_steps, meal_plan_id = excluded.meal_plan_id, client_at = excluded.client_at, saved_at = excluded.saved_at`,
          [user, recipeId, step, input.servings ?? null, JSON.stringify(ingredients), JSON.stringify(steps), meal, at, stamp(clock())]);
        return { saved: true, place: await placeOf(tx, (await placeRow(tx, recipeId))!) };
      });
    },

    /** Leave a dish without finishing it: its place is forgotten. No place kept is not a problem. */
    async clearPlace(recipeId: number): Promise<void> {
      await db.run('DELETE FROM cooking_places WHERE owner_id = ? AND recipe_id = ?', [user, recipeId]);
    },

    // ---------- done cooking ----------

    /** Add a line to the recipe's notes, with today's day: what to do differently next time. */
    async addNote(recipeId: number, words: string): Promise<{ notes: string }> {
      const text = clean(words, 1000);
      if (!text) throw new Problem(400, 'Write the note first');
      return atomic(db, async (tx) => {
        const recipe = await recipeOf(tx, recipeId);
        const line = `${todayOf(clock)}: ${text}`;
        const notes = recipe.notes?.trim() ? `${recipe.notes.trim()}\n\n${line}` : line;
        if (notes.length > TEXT_LIMIT) throw new Problem(400, "This recipe's notes are full. Make some room in the recipe first.");
        await tx.run('UPDATE recipes SET notes = ?, updated_at = ? WHERE id = ?', [notes, stamp(clock()), recipeId]);
        return { notes };
      });
    },

    /** Done cooking this dish: its place is forgotten (only this dish's). A note, when given, is added to the recipe. */
    async finish(recipeId: number, note?: string | null): Promise<{ done: true; note_added: boolean }> {
      const words = clean(note, 1000);
      if (words) await this.addNote(recipeId, words); // checks the recipe, and the note, before anything is forgotten
      await this.clearPlace(recipeId);
      return { done: true, note_added: words !== null };
    },
  };
}

export type CookingMode = ReturnType<typeof cookingMode>;
