/**
 * Leftovers: food that was cooked and is not eaten yet, with the last day it is safe to eat.
 *
 * A leftover keeps 3 days unless the person says otherwise (2 for fish, months in the freezer). It is saved right
 * after cooking, or added by hand. It can go on a night of the meal plan (meal_plan.leftover_id); marking that meal
 * cooked closes it as eaten (kitchen.ts).
 *
 * A leftover can also count as a food ("cooked chicken", 2 cups) for the next recipe. That is a row in the pantry,
 * kept in the fridge (or the place picked) with the leftover's last day as its use-by day, made by the pantry's own
 * code (`ctx.putFood`). Recipes see it as on hand, and cooking with it uses it up. When that pantry row is used up or
 * deleted the leftover closes as "used". Nothing else is taken out of the pantry here.
 *
 * This file holds the leftover's own rules. The pantry and the meal plan stay in kitchen.ts, which hands in what is needed.
 */
import { atomic, type Db, type Queries } from './db.ts';
import { Problem } from './problem.ts';
import { addDays, clean, dayNumber } from './small.ts';

/** How many days a leftover keeps when nothing else is said. */
export const KEEP_DAYS = 3;
/** The longest a leftover can be kept: a freezer's months. */
export const MAX_KEEP_DAYS = 730;

export const OUTCOMES = ['eaten', 'used', 'tossed'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export type Leftover = {
  id: number;
  owner_id: number;
  label: string;
  recipe_id: number | null;
  recipe_title: string | null;
  portions: number | null;
  made_on: string;
  /** The last day it is safe to eat. */
  eat_by: string;
  /** Days from today to `eat_by`: 0 is the last day, below 0 is past it. */
  days_left: number;
  place_id: number | null;
  /** Where it is kept, "Kitchen › Fridge". */
  place: string | null;
  /** The pantry row it counts as a food, while there is one. */
  pantry_id: number | null;
  as_food: boolean;
  /** The food it counts as ("cooked chicken"), and the amount it was saved with. */
  food_name: string | null;
  food_quantity: number | null;
  food_unit: string | null;
  /** The day of the meal plan it is on, when it is planned and not eaten yet. */
  planned_on: string | null;
  closed_on: string | null;
  outcome: Outcome | null;
  created_at: string;
};

export type LeftoverInput = {
  /** What it is. Left out: the recipe's title. */
  label?: string | null;
  recipe_id?: number | null;
  portions?: number | null;
  /** The day it was made. Left out: today. */
  made_on?: string | null;
  /** Days it keeps from the day it was made. Left out: 3. */
  keep_days?: number | null;
  /** The last safe day, said outright (wins over `keep_days`). */
  eat_by?: string | null;
  place_id?: number | null;
  /** Counts as a food in the pantry, by the name `food_name` and the amount `food_quantity`. */
  as_food?: boolean;
  food_name?: string | null;
  food_quantity?: number | null;
  food_unit?: string | null;
};

export type LeftoverChange = {
  label?: string | null; portions?: number | null; eat_by?: string | null; keep_days?: number | null; place_id?: number | null;
};

/** What the leftovers part needs from the kitchen: the pantry and the recipes are its. */
export type LeftoverContext = {
  db: Db;
  owner: number;
  now: () => string;
  today: () => string;
  /** The household's reach on a column, like kitchen's `mine`. */
  mine: (column?: string) => string;
  /** The recipe's title, or a 404 in words. */
  recipeTitle: (q: Queries, id: number) => Promise<string>;
  /** One of the person's places, or a 404 in words. Gives its full path. */
  placePath: (q: Queries, id: number | null, check?: boolean) => Promise<string | null>;
  /** Kitchen › Fridge, made if it is not there yet. */
  fridge: (q: Queries) => Promise<number | null>;
  /** Puts some of a food in the pantry with a place and a last day. Gives the pantry row's id. */
  putFood: (q: Queries, body: { name: string; quantity: number | null; unit: string | null; place_id: number | null; expires_on: string }) => Promise<number>;
  /** Takes an amount off the pantry row, in its own unit. Does nothing when the units don't compare. */
  takeFood: (q: Queries, pantryId: number, quantity: number, unit: string | null) => Promise<void>;
  /** Moves the use-by day of a pantry row that was never split. */
  setFoodDay: (q: Queries, pantryId: number, day: string) => Promise<void>;
  /** The pantry row's food and amount: null when the row is gone. */
  foodOf: (q: Queries, pantryId: number) => Promise<{ name: string; quantity: number | null } | null>;
};

type Row = Omit<Leftover, 'as_food' | 'days_left' | 'place' | 'planned_on' | 'recipe_title' | 'food_name'> & { as_food: number };

function daysChecked(given: number | null | undefined): number | null {
  if (given == null) return null;
  if (!Number.isInteger(given) || given < 0 || given > MAX_KEEP_DAYS) throw new Problem(400, `Days is a whole number from 0 to ${MAX_KEEP_DAYS}`);
  return given;
}

export function leftoversPart(ctx: LeftoverContext) {
  const { db, owner, now, today, mine } = ctx;

  /** Leftovers whose food is gone from the pantry (used up or deleted) are closed as used. */
  async function settle(q: Queries): Promise<void> {
    const rows = await q.all<{ id: number; pantry_id: number | null }>(`SELECT id, pantry_id FROM leftovers WHERE ${mine()} AND closed_on IS NULL AND as_food = 1`);
    for (const row of rows) {
      const food = row.pantry_id === null ? null : await ctx.foodOf(q, row.pantry_id);
      if (food === null || food.quantity === 0) {
        await q.run("UPDATE leftovers SET closed_on = ?, outcome = 'used' WHERE id = ? AND closed_on IS NULL", [today(), row.id]);
      }
    }
  }

  async function show(q: Queries, row: Row): Promise<Leftover> {
    const recipe = row.recipe_id === null ? null : await q.get<{ title: string }>('SELECT title FROM recipes WHERE id = ?', [row.recipe_id]);
    const food = row.as_food && row.pantry_id !== null ? await ctx.foodOf(q, row.pantry_id) : null;
    const planned = await q.get<{ day: string | null }>('SELECT MIN(day) AS day FROM meal_plan WHERE leftover_id = ? AND cooked_on IS NULL', [row.id]);
    return {
      ...row, as_food: Boolean(row.as_food), recipe_title: recipe?.title ?? null,
      days_left: dayNumber(row.eat_by) - dayNumber(today()),
      place: await ctx.placePath(q, row.place_id).catch(() => null),
      food_name: food?.name ?? null, planned_on: planned?.day ?? null,
    };
  }

  async function one(q: Queries, id: number): Promise<Row> {
    const row = await q.get<Row>(`SELECT * FROM leftovers WHERE id = ? AND ${mine()}`, [id]);
    if (!row) throw new Problem(404, "That leftover isn't here anymore. It may have been deleted.");
    return row;
  }

  /** Close it. Eaten and tossed also take its food out of the pantry; used is that already having happened. */
  async function closeIn(q: Queries, id: number, outcome: Outcome): Promise<Row> {
    if (!OUTCOMES.includes(outcome)) throw new Problem(400, 'Pick one: ate it, used it or tossed it.');
    const row = await one(q, id);
    if (row.closed_on) return row;
    if (outcome !== 'used' && row.as_food && row.pantry_id !== null && row.food_quantity !== null && row.food_quantity > 0) {
      await ctx.takeFood(q, row.pantry_id, row.food_quantity, row.food_unit);
    }
    await q.run('UPDATE leftovers SET closed_on = ?, outcome = ? WHERE id = ?', [today(), outcome, id]);
    return (await q.get<Row>('SELECT * FROM leftovers WHERE id = ?', [id]))!;
  }

  function lastDay(made: string, keep: number | null, said: string | null | undefined): string {
    if (said) { dayNumber(said); return said; }
    return addDays(made, keep ?? KEEP_DAYS);
  }

  /** What has not been eaten yet, the soonest last day first. */
  async function listLeftovers(): Promise<Leftover[]> {
    // The usual answer is none: one question, and nothing else is asked.
    if (!await db.get(`SELECT 1 AS x FROM leftovers WHERE ${mine()} AND closed_on IS NULL LIMIT 1`)) return [];
    return atomic(db, async (tx) => {
      await settle(tx);
      const rows = await tx.all<Row>(`SELECT * FROM leftovers WHERE ${mine()} AND closed_on IS NULL ORDER BY eat_by, id`);
      const out: Leftover[] = [];
      for (const row of rows) out.push(await show(tx, row));
      return out;
    });
  }

  const open = {
    /** Used by the planned meal: the leftover was eaten. */
    closeEaten: (q: Queries, id: number) => closeIn(q, id, 'eaten'),
    /** Used by the meal plan: the leftover is there to put on a night. */
    async openOne(q: Queries, id: number): Promise<{ id: number; label: string }> {
      const row = await one(q, id);
      if (row.closed_on) throw new Problem(409, 'That leftover is closed already.');
      return { id: row.id, label: row.label };
    },
  };

  const part = {
    listLeftovers,

    /** Save a leftover. Without a day it was made today and keeps 3 days. */
    addLeftover(body: LeftoverInput): Promise<Leftover> {
      if (body.portions != null && !(body.portions > 0 && body.portions <= 1000)) throw new Problem(400, 'Portions is a number above 0');
      if (body.food_quantity != null && !(body.food_quantity > 0 && body.food_quantity < 1e7)) throw new Problem(400, 'The amount is more than 0');
      const keep = daysChecked(body.keep_days);
      if (body.made_on) dayNumber(body.made_on);
      return atomic(db, async (tx) => {
        const recipeTitle = body.recipe_id != null ? await ctx.recipeTitle(tx, body.recipe_id) : null;
        const label = clean(body.label, 120) ?? recipeTitle;
        if (!label) throw new Problem(400, 'Say what it is');
        const made = body.made_on || today();
        const eat = lastDay(made, keep, body.eat_by);
        if (dayNumber(eat) < dayNumber(made)) throw new Problem(400, 'The last day to eat it comes after the day it was made');
        const food = body.as_food ? clean(body.food_name, 120) : null;
        if (body.as_food && !food) throw new Problem(400, 'Say what food it counts as, like "cooked chicken"');
        let place = body.place_id ?? null;
        if (place !== null) await ctx.placePath(tx, place, true);
        let pantry: number | null = null;
        if (food) {
          if (place === null) place = await ctx.fridge(tx);
          pantry = await ctx.putFood(tx, { name: food, quantity: body.food_quantity ?? null, unit: body.food_quantity != null ? body.food_unit ?? null : null, place_id: place, expires_on: eat });
        }
        const made_row = await tx.run(
          `INSERT INTO leftovers (owner_id, label, recipe_id, portions, made_on, eat_by, place_id, pantry_id, as_food, food_quantity, food_unit, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [owner, label, body.recipe_id ?? null, body.portions ?? null, made, eat, place, pantry, food ? 1 : 0,
            food ? body.food_quantity ?? null : null, food && body.food_quantity != null ? body.food_unit ?? null : null, now()]);
        return show(tx, await one(tx, made_row.lastId));
      });
    },

    /** Change the name, the portions, the last day (or the days it keeps from the day it was made) or the place. */
    changeLeftover(id: number, body: LeftoverChange): Promise<Leftover> {
      if (body.portions != null && !(body.portions > 0 && body.portions <= 1000)) throw new Problem(400, 'Portions is a number above 0');
      const keep = daysChecked(body.keep_days);
      return atomic(db, async (tx) => {
        const row = await one(tx, id);
        if (row.closed_on) throw new Problem(409, 'That leftover is closed already.');
        const label = body.label !== undefined ? clean(body.label, 120) : row.label;
        if (!label) throw new Problem(400, 'Say what it is');
        const eat = body.eat_by ? lastDay(row.made_on, null, body.eat_by) : keep !== null ? lastDay(row.made_on, keep, null) : row.eat_by;
        if (dayNumber(eat) < dayNumber(row.made_on)) throw new Problem(400, 'The last day to eat it comes after the day it was made');
        let place = row.place_id;
        if (body.place_id !== undefined) {
          place = body.place_id;
          if (place !== null) await ctx.placePath(tx, place, true);
        }
        await tx.run('UPDATE leftovers SET label = ?, portions = ?, eat_by = ?, place_id = ? WHERE id = ?',
          [label, body.portions !== undefined ? body.portions : row.portions, eat, place, id]);
        if (eat !== row.eat_by && row.as_food && row.pantry_id !== null) await ctx.setFoodDay(tx, row.pantry_id, eat);
        return show(tx, await one(tx, id));
      });
    },

    /** Ate it, used it (in something else) or tossed it. A leftover that counts as a food has that food taken out as well. */
    closeLeftover(id: number, outcome: string): Promise<Leftover> {
      return atomic(db, async (tx) => show(tx, await closeIn(tx, id, outcome as Outcome)));
    },

    /** Delete it. The trash keeps it for 30 days (the server does that). */
    async deleteLeftover(id: number): Promise<void> {
      await db.run(`DELETE FROM leftovers WHERE id = ? AND ${mine()}`, [id]);
    },

    /** Open leftovers on or before their last day, soonest first: what to eat soon (the day after tomorrow is not soon). */
    async eatSoon(within = 1): Promise<{ id: number; label: string; days_left: number }[]> {
      // One question when nothing is close; the pantry is only looked at for what counts as a food.
      const rows = await db.all<{ id: number; label: string; eat_by: string; as_food: number; pantry_id: number | null }>(
        `SELECT id, label, eat_by, as_food, pantry_id FROM leftovers WHERE ${mine()} AND closed_on IS NULL AND eat_by <= ? ORDER BY eat_by, id`, [addDays(today(), within)]);
      const out: { id: number; label: string; days_left: number }[] = [];
      for (const row of rows) {
        if (row.as_food) {
          const food = row.pantry_id === null ? null : await ctx.foodOf(db, row.pantry_id);
          if (food === null || food.quantity === 0) continue; // used up: closed the next time the list is read
        }
        out.push({ id: row.id, label: row.label, days_left: dayNumber(row.eat_by) - dayNumber(today()) });
      }
      return out;
    },
  };
  return { part, open };
}
