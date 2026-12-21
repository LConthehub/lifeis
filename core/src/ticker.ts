/**
 * The ticker: a few short lines that scroll in the stripe under the top bar. It is off for everyone until a person
 * turns it on in their own Settings (Look). The lines come from the person's own data on this device (the next planned
 * meal, the next reminder, what the pantry is low on) and nothing is sent anywhere.
 *
 * The switch is kept with the person's other settings (user_settings), so there is nothing to migrate. `tip_done`
 * is kept too: older apps still show a one-time tip on the front page and mark it dealt with. What a kid or a helper may be shown is decided by the
 * server (kinds.ts): it hands this file only what that sign-in already reaches.
 */
import type { Db } from './db.ts';
import { weekdayOf, WEEKDAY_NAMES } from './holidayDates.ts';
import type { PlannedMeal } from './kitchenTypes.ts';
import type { Coming } from './prep.ts';
import { addDays } from './small.ts';

const ON = 'ticker_on';
const TIP = 'ticker_tip_done';
/** "Say what each thing is": on unless the person turned it off. Off, the lines say only when and how many. */
const SAY = 'ticker_say';
/** The most lines it ever carries, so the band stays short. */
export const TICKER_LINES = 3;
/** How many low foods a line names before it says "and 3 more". */
const NAMED = 3;

export type TickerState = { on: boolean; tip_done: boolean; say: boolean };

/** What the ticker may read for this person. A part left out is never looked at. */
export type TickerReach = { meals: boolean; reminders: boolean; pantry: boolean };

export type TickerFacts = {
  /** Today, and the time now, on the person's own clock. */
  today: string;
  time: string;
  meals: PlannedMeal[];
  prep: Coming[];
  low: string[];
  /** False: name nothing (no recipe, no step, no food), only when and how many. */
  say?: boolean;
};

const MEAL_ORDER: Record<string, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 };
/** After this time of day a meal that is still not marked cooked is taken to be over. Snacks are never over. */
const OVER_AFTER: Record<string, string> = { breakfast: '10:30', lunch: '14:00', dinner: '21:00' };

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Dinner tonight", "Lunch tomorrow", "Thursday, dinner". */
export function mealWhen(meal: PlannedMeal, today: string): string {
  const name = (meal.meal_name ?? meal.meal).toLowerCase();
  if (meal.day === today) return meal.any_time ? 'Today' : meal.meal === 'dinner' && !meal.meal_name ? 'Dinner tonight' : `${capital(name)} today`;
  if (meal.day === addDays(today, 1)) return meal.any_time ? 'Tomorrow' : `${capital(name)} tomorrow`;
  const weekday = WEEKDAY_NAMES[weekdayOf(meal.day)]!;
  return meal.any_time ? weekday : `${weekday}, ${name}`;
}

/** The next meal on the plan that is not cooked and not over, or null. */
export function nextMeal(meals: PlannedMeal[], today: string, time: string): PlannedMeal | null {
  const waiting = meals.filter((m) => !m.cooked_on && m.day >= today && !(m.day === today && !m.any_time && OVER_AFTER[m.meal] !== undefined && time >= OVER_AFTER[m.meal]!));
  waiting.sort((a, b) => a.day.localeCompare(b.day) || (a.any_time ? 9 : MEAL_ORDER[a.meal] ?? 9) - (b.any_time ? 9 : MEAL_ORDER[b.meal] ?? 9) || a.id - b.id);
  return waiting[0] ?? null;
}

/** "Running low: eggs, milk and flour", or "eggs, milk, flour and 2 more". */
export function lowLine(low: string[]): string | null {
  const names = [...new Set(low.map((n) => n.trim()).filter(Boolean))];
  if (names.length === 0) return null;
  const shown = names.slice(0, NAMED);
  const rest = names.length - shown.length;
  const list = rest > 0 ? `${shown.join(', ')} and ${rest} more` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0]!;
  return `Running low: ${list}`;
}

/** The lines, in order: next meal, next reminder, what is low. Nothing to say gives an empty list, so the page shows no band. */
export function tickerLines(facts: TickerFacts, reach: TickerReach): string[] {
  const lines: string[] = [];
  const say = facts.say !== false;
  if (!say) {
    // Private wording: which meal and when, and how many, but never what a thing is.
    const meal = reach.meals ? nextMeal(facts.meals, facts.today, facts.time) : null;
    if (meal) lines.push(`${mealWhen(meal, facts.today)}: on the plan`);
    const steps = reach.reminders ? facts.prep.filter((p) => p.remind).length : 0;
    if (steps > 0) lines.push(`${steps} ${steps === 1 ? 'thing' : 'things'} to get ready`);
    const low = reach.pantry ? new Set(facts.low.map((n) => n.trim()).filter(Boolean)).size : 0;
    if (low > 0) lines.push(`${low} running low`);
    return lines.slice(0, TICKER_LINES);
  }
  if (reach.meals) {
    const meal = nextMeal(facts.meals, facts.today, facts.time);
    if (meal) {
      const what = (meal.recipe_title ?? meal.title ?? meal.meal_name ?? meal.meal).trim();
      lines.push(`${mealWhen(meal, facts.today)}: ${what}`);
    }
  }
  if (reach.reminders) {
    // The same reading the front page makes of a step: a thaw says what to do; others say what and when.
    const next = facts.prep.filter((p) => p.remind).sort((a, b) => a.due_day.localeCompare(b.due_day) || a.due_time.localeCompare(b.due_time))[0];
    if (next) lines.push(next.thaw ? `${next.words}${next.thaw.cold_water ? `. ${next.thaw.cold_water}` : ''}` : `${next.words}: ${next.label}`);
  }
  if (reach.pantry) {
    const low = lowLine(facts.low);
    if (low) lines.push(low);
  }
  return lines.slice(0, TICKER_LINES);
}

/** A person's own ticker choices. */
export function ticker(db: Db, owner: number) {
  const read = async (key: string) => (await db.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [owner, key]))?.value === '1';
  const write = (key: string, on: boolean) => db.run(
    'INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value', [owner, key, on ? '1' : '0']);
  return {
    /** Off, and the tip not yet dealt with, until the person says otherwise. */
    async state(): Promise<TickerState> {
      return { on: await read(ON), tip_done: await read(TIP), say: (await db.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [owner, SAY]))?.value !== '0' };
    },
    /** Turning it on also ends the tip: it has done its job. */
    async set(change: { on?: boolean; tip_done?: boolean; say?: boolean }): Promise<TickerState> {
      if (change.on !== undefined) await write(ON, change.on);
      if (change.say !== undefined) await write(SAY, change.say);
      if (change.tip_done === true || change.on === true) await write(TIP, true);
      return this.state();
    },
  };
}
