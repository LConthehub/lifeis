/**
 * "Plan 2 weeks": dinners for 7 or 14 days, built from what is already in the pantry. Recipes with food that spoils
 * within a week are marked (`fresh`) so the page can put them early in each shopping week.
 *
 * Nothing here is saved by itself. `picker` lists saved recipes that can be made with what is on hand, best first.
 * `gaps` counts what the chosen dinners are short of. `put` writes the dinners the person chose onto the Week, and
 * leaves any day that already has a dinner alone. The AI draft (assistant.ts, `planTwoWeeks`) uses `forAssistant`.
 *
 * A recipe is makeable when each of its ingredient lines is had: the food is in the pantry (any amount above 0, or
 * "some"), or it is marked as a staple, or, on a line with choices, one of the choices is. Amounts are not compared.
 * Prices and stock are never looked at.
 */
import type { Db } from './db.ts';
import { kitchen } from './kitchen.ts';
import { Problem } from './problem.ts';
import { keepsFor } from './keepTimes.ts';
import { addDays, clean, dayNumber, inOrder, todayOf, type Clock } from './small.ts';

export const PLAN_DAYS = 14;
/** A plan is one week or two. */
export const PLAN_LENGTHS = [7, 14] as const;
/** Food that keeps this many days or fewer from the day it is bought counts as fresh (keepTimes.ts). */
export const FRESH_DAYS = 7;
/** True when a food spoils within a week of buying it (lettuce, berries, bread), so a two week plan uses it early. */
export const isFresh = (name: string) => { const d = keepsFor(name); return d !== null && d <= FRESH_DAYS; };
/** The plan length asked for: 7 or 14, and 14 when nothing is said. */
export function planLength(days: number | null | undefined): number {
  if (days == null) return PLAN_DAYS;
  if (!(PLAN_LENGTHS as readonly number[]).includes(days)) throw new Problem(400, 'Plan 1 week or 2');
  return days;
}
/** A recipe is listed when it is short of at most this many foods. */
export const MOST_MISSING = 3;
/** The longest list of recipes the picker gives. */
export const MOST_LISTED = 40;
/** Food counts as needing use when its use-by day is this many days away or fewer. */
export const SOON_DAYS = 5;

export type Star = 'household' | 'mine' | null;
export type Group = { ids: number[]; names: string[] };
export type Candidate = {
  recipe_id: number; title: string; star: Star;
  /** Ingredient lines the pantry covers, and all the lines. */
  have: number; total: number;
  /** What is short, one entry for each line ("rice" or "rice or pasta"). */
  missing: string[];
  /** Foods that need using soon, which this recipe uses. */
  uses: string[];
  /** Foods in it that spoil within a week of buying (isFresh), so it belongs early in a shopping week. */
  fresh: string[];
  /** An ingredient is meat, fish, eggs, beans, lentils or tofu. A plain word match, not advice. */
  protein: boolean;
  ready: boolean;
};
export type Facts = {
  recipes: { id: number; title: string; star: Star; groups: Group[] }[];
  /** Food ids with some in the pantry. */
  on_hand: Set<number>;
  staples: Set<number>;
  /** Food id to its name, for food that needs using soon. */
  soon: Map<number, string>;
};
export type PickerDay = { day: string; taken: { id: number; title: string } | null };
export type Picker = {
  start: string;
  /** 7 or 14. */
  length: number;
  days: PickerDay[];
  recipes: Candidate[];
  soon: { name: string; days_left: number }[];
  pantry_count: number;
  recipe_count: number;
};
export type Gaps = {
  /** Dinners chosen, and how many of them are a saved recipe (only those can be counted). */
  dinners: number;
  from_recipes: number;
  no_protein: number;
  short: { name: string; recipes: number }[];
};

const PROTEIN = /\b(chicken|turkey|beef|pork|ham|bacon|sausages?|lamb|steaks?|fish|salmon|tuna|cod|shrimp|eggs?|tofu|tempeh|beans?|lentils?|chickpeas?)\b/i;
const NOT_PROTEIN = /\b(green|string|jelly|vanilla|coffee)\s+beans?\b/i;
export const hasProtein = (text: string) => PROTEIN.test(text) && !NOT_PROTEIN.test(text);

const starRank = (s: Star) => (s === 'household' ? 0 : s === 'mine' ? 1 : 2);

/** Every recipe against the pantry. Lines nobody could read as a food are not in `groups`, so they are not counted. */
export function candidates(facts: Facts): Candidate[] {
  return facts.recipes.filter((r) => r.groups.length > 0).map((r) => {
    const missing: string[] = [];
    const uses = new Set<string>();
    const fresh = new Set<string>();
    let have = 0;
    for (const g of r.groups) {
      const quick = g.names.find(isFresh);
      if (quick) fresh.add(quick);
      const there = g.ids.find((id) => facts.on_hand.has(id) || facts.staples.has(id));
      if (there !== undefined) {
        have += 1;
        const name = facts.soon.get(there);
        if (name && facts.on_hand.has(there)) uses.add(name);
      } else missing.push(g.names.join(' or '));
    }
    return {
      recipe_id: r.id, title: r.title, star: r.star, have, total: r.groups.length, missing, uses: [...uses], fresh: [...fresh],
      protein: r.groups.some((g) => g.names.some(hasProtein)), ready: missing.length === 0,
    };
  });
}

/**
 * The ones that can be made with what is on hand, best first: ready ones before the rest, then more food that needs
 * using soon, then fewer things missing, then more of the pantry used, then starred (household, then yours), then title.
 */
export function ranked(all: Candidate[]): Candidate[] {
  return all.filter((c) => c.have >= 1 && c.missing.length <= MOST_MISSING)
    .sort((a, b) => Number(b.ready) - Number(a.ready) || b.uses.length - a.uses.length || a.missing.length - b.missing.length || b.have - a.have
      || starRank(a.star) - starRank(b.star) || inOrder(a.title.toLowerCase(), b.title.toLowerCase()))
    .slice(0, MOST_LISTED);
}

/** What the chosen dinners (a recipe may appear on several days) are short of. Nothing is added anywhere. */
export function gapsOf(chosen: (Candidate | null)[]): Gaps {
  const found = chosen.filter((c): c is Candidate => c !== null);
  const need = new Map<string, { name: string; recipes: Set<number> }>();
  for (const c of found) for (const m of c.missing) {
    const key = m.toLowerCase();
    const one = need.get(key) ?? { name: m, recipes: new Set<number>() };
    one.recipes.add(c.recipe_id);
    need.set(key, one);
  }
  return {
    dinners: chosen.length, from_recipes: found.length, no_protein: found.filter((c) => !c.protein).length,
    short: [...need.values()].map((n) => ({ name: n.name, recipes: n.recipes.size })).sort((a, b) => b.recipes - a.recipes || inOrder(a.name.toLowerCase(), b.name.toLowerCase())),
  };
}

export function twoWeeks(db: Db, owner: number, clock: Clock = () => new Date()) {
  const kept = kitchen(db, owner, clock);
  const first = (start: string | null | undefined) => {
    const day = start ? clean(start, 10)! : addDays(todayOf(clock), 1);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Problem(400, 'Pick the first day');
    dayNumber(day);
    return day;
  };
  /** The day's dinner, when there is one: a Week meal that is a dinner. */
  async function dinners(start: string, length = PLAN_DAYS) {
    const meals = await kept.listPlan(start, length);
    const out = new Map<string, { id: number; title: string }>();
    for (const m of meals) if (m.meal === 'dinner' && !m.any_time && !out.has(m.day)) out.set(m.day, { id: m.id, title: m.recipe_title || m.title || 'Dinner' });
    return out;
  }
  async function facts(): Promise<{ facts: Facts; pantry: Awaited<ReturnType<typeof kept.listPantry>>['items'] }> {
    const [foods, stars, pantry] = await Promise.all([kept.recipeFoods(), kept.listRecipes(), kept.listPantry()]);
    const starOf = new Map(stars.map((r) => [r.id, (r.go_to ? 'household' : r.starred ? 'mine' : null) as Star]));
    const here = pantry.items.filter((p) => p.quantity !== 0);
    const soon = new Map(here.filter((p) => p.days_left !== null && p.days_left >= 0 && p.days_left <= SOON_DAYS).map((p) => [p.ingredient_id, p.name]));
    return {
      pantry: here,
      facts: {
        recipes: foods.recipes.map((r) => ({ id: r.id, title: r.title, star: starOf.get(r.id) ?? null, groups: r.groups })),
        on_hand: new Set(here.map((p) => p.ingredient_id)), staples: new Set(foods.staples), soon,
      },
    };
  }

  return {
    /** The 14 days (taken ones marked) and the recipes that can be made with what is on hand, best first. */
    async picker(given?: string | null, days?: number | null): Promise<Picker> {
      const start = first(given);
      const length = planLength(days);
      const [{ facts: f, pantry }, taken] = await Promise.all([facts(), dinners(start, length)]);
      const soonList = pantry.filter((p) => p.days_left !== null && p.days_left >= 0 && p.days_left <= SOON_DAYS)
        .sort((a, b) => a.days_left! - b.days_left! || inOrder(a.name.toLowerCase(), b.name.toLowerCase())).map((p) => ({ name: p.name, days_left: p.days_left! }));
      return {
        start, length, days: [...Array(length)].map((_, i) => { const day = addDays(start, i); return { day, taken: taken.get(day) ?? null }; }),
        recipes: ranked(candidates(f)), soon: soonList, pantry_count: pantry.length, recipe_count: f.recipes.length,
      };
    },

    /** What these recipes (one id for each chosen dinner, 0 for a dinner that is not a saved recipe) are short of. */
    async gaps(recipeIds: number[]): Promise<Gaps> {
      if (recipeIds.length > PLAN_DAYS * 2) throw new Problem(400, 'That is more dinners than two weeks hold');
      const all = new Map(candidates((await facts()).facts).map((c) => [c.recipe_id, c]));
      return gapsOf(recipeIds.map((id) => all.get(id) ?? null));
    },

    /**
     * Puts dinners on the Week, one for each day. A day that already has a dinner is left alone and named in `skipped`.
     * A recipe is by id; a dinner that is only words has a title.
     */
    async put(items: { day: string; recipe_id?: number | null; title?: string | null }[]): Promise<{ added: number; skipped: string[] }> {
      if (items.length === 0) throw new Problem(400, 'Choose at least one dinner');
      if (items.length > PLAN_DAYS * 2) throw new Problem(400, 'That is more dinners than two weeks hold');
      const days = items.map((i) => { dayNumber(i.day); return i.day; });
      const lo = days.reduce((a, b) => (a < b ? a : b));
      // Every day must be inside the two weeks that start on the first day chosen.
      if (days.some((d) => dayNumber(d) - dayNumber(lo) >= PLAN_DAYS)) throw new Problem(400, `Those days are more than ${PLAN_DAYS} days apart. Pick dinners within two weeks of each other.`);
      const taken = new Map<string, number>();
      for (const m of await kept.listPlan(lo, PLAN_DAYS)) if (m.meal === 'dinner' && !m.any_time && !taken.has(m.day)) taken.set(m.day, m.id);
      const skipped: string[] = [];
      const used = new Set<string>();
      const toAdd: Parameters<typeof kept.addPlans>[0] = [];
      for (const item of items) {
        if (taken.has(item.day) || used.has(item.day)) { skipped.push(item.day); continue; }
        const title = clean(item.title, 200);
        if (item.recipe_id == null && !title) continue;
        toAdd.push({ day: item.day, meal: 'dinner', ...(item.recipe_id != null ? { recipe_id: item.recipe_id } : { title }) });
        used.add(item.day);
      }
      // All of them are added, or none: a dinner that can't be added leaves the Week as it was.
      if (toAdd.length > 0) await kept.addPlans(toAdd);
      return { added: toAdd.length, skipped };
    },

    /** What the AI draft is built from, and the days it may fill. Names and amounts only. */
    async forAssistant(given?: string | null, length?: number | null) {
      const start = first(given);
      const n = planLength(length);
      const [{ facts: f, pantry }, taken, open] = await Promise.all([facts(), dinners(start, n), kept.listRecipes({ outward: true })]);
      const sendable = new Set(open.map((r) => r.id)); // recipes from a book stay home
      const days = [...Array(n)].map((_, i) => addDays(start, i));
      const quick = new Set(candidates(f).filter((c) => c.fresh.length > 0).map((c) => c.recipe_id));
      return {
        start,
        open_days: days.filter((d) => !taken.has(d)),
        taken: days.filter((d) => taken.has(d)).map((d) => ({ day: d, title: taken.get(d)!.title })),
        pantry: pantry.map((p) => ({ name: p.name, ...(p.amount ? { amount: p.amount } : {}) })),
        use_soon: [...new Set(f.soon.values())],
        recipes: f.recipes.filter((r) => sendable.has(r.id)).map((r) => ({ id: r.id, title: r.title })),
        /** Saved recipes (sendable ones only) that use food spoiling within a week, by title. */
        fresh_recipes: f.recipes.filter((r) => sendable.has(r.id) && quick.has(r.id)).map((r) => r.title),
      };
    },
  };
}
