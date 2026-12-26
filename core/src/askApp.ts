/**
 * Ask my AI app: help from an AI app the person already has, on a phone with no server for that app to reach.
 *
 * Life Is writes a request, the person sends it to their AI app themselves (share or copy), and pastes the answer back.
 * Life Is never talks to the AI app. The words of the request are written by the page (frontend/src/askAppText.js), so
 * the person reads all of it before it goes anywhere. This file has the rest:
 *   - `facts`: what a dinner request may hold. The page puts in only the parts the person checked.
 *   - `readAppAnswer`: the pasted answer, line by line. It comes from outside, so only the few labels asked for count, each
 *     line is plain words, and every line that is not one of them is handed back as not used. There is no label that
 *     changes or removes anything.
 *   - `look`: what each line would become, and what is there already. Nothing is saved.
 *   - `add`: only what the person left checked. It only adds.
 *   - `undo`: takes back what one `add` made, and nothing that did not come from here.
 *
 * The answer is asked for as plain lines ending in END. A small AI may put END after every dinner, so reading goes on past
 * one, and only an END after the last line counts. With no END, the answer may have been cut off part way, and half
 * a line can look like a whole one, so the page says to check the last line.
 */
import type { Db } from './db.ts';
import { inventory } from './inventory.ts';
import { kitchen } from './kitchen.ts';
import { Problem } from './problem.ts';
import { addDays, clean, dayNumber, labelKey, todayOf, type Clock } from './small.ts';
import { twoWeeks } from './twoWeeks.ts';

/** What can be asked for: dinners from what is on hand, or the things on a shelf in a photo. */
export const ASK_KINDS = ['dinners', 'shelf'] as const;
export type AskKind = (typeof ASK_KINDS)[number];
/** The note on everything added this way, so it can be told apart later and taken back. */
export const APP_MARK = 'Added from your AI app';
export const MAX_ANSWER = 20_000;
/** The most of one kind read from an answer. */
export const MAX_THINGS = 100;
export const MAX_GROCERIES = 60;
/** The most foods, and the most recipe names, handed to the page for a request. */
export const MOST_FACTS = 200;
/** How far ahead a dinner may be. */
const DAYS_AHEAD = 60;

export type AppAnswer = {
  dinners: { day: string; title: string }[];
  groceries: string[];
  things: string[];
  /** Lines that were not used, as they came: talk around the answer, and anything not asked for. */
  unread: string[];
  /** Whether END came after the last line that was used. */
  ended: boolean;
};

const LABELS: Record<AskKind, readonly string[]> = { dinners: ['dinner', 'grocery'], shelf: ['thing'] };
const LINE = /^(dinner|grocery|thing)\s*[:：]\s*(\S.*)$/i;
const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const two = (n: number | string) => String(n).padStart(2, '0');

/** "2046-03-05", "March 5, 2046" or "Monday, Mar 5, 2046" as 2046-03-05. Null when it is not a real day. */
function dayIn(words: string): string | null {
  const said = words.trim();
  const named = /^(?:[a-z]+,?\s+)?([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(said);
  const month = named ? MONTHS.indexOf(named[1]!.slice(0, 3).toLowerCase()) + 1 : 0;
  const day = month > 0 ? `${named![3]}-${two(month)}-${two(named![2]!)}` : said;
  try { dayNumber(day); return day; } catch { return null; }
}

/** One line with the list mark, bold stars, code marks and odd spaces a chat app puts around it taken off. */
const plainLine = (raw: string) => raw.replace(/[\u00a0\u2000-\u200b\u202f\ufeff]/g, ' ').replace(/\*\*|__|`/g, '')
  .replace(/^\s*(?:[-*+•▪◦–]|\d{1,3}[.)]|\[[ xX]?\]|☐)\s+/, '').replace(/\s+/g, ' ').trim();

/** Reads a pasted answer. `today` keeps out dinners for days gone by. Nothing is looked up or saved. */
export function readAppAnswer(text: unknown, kind: AskKind, today: string): AppAnswer {
  if (typeof text !== 'string' || !text.trim()) throw new Problem(400, 'Paste the answer first');
  if (text.length > MAX_ANSWER) throw new Problem(400, "That's too much to read at once. Paste only the answer.");
  const out: AppAnswer = { dinners: [], groceries: [], things: [], unread: [], ended: false };
  const seen = new Set<string>();
  const fresh = (key: string) => (seen.has(key) ? false : Boolean(seen.add(key)));
  const last = addDays(today, DAYS_AHEAD);
  for (const raw of text.split(/\r\n?|\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) continue;
    const line = plainLine(raw);
    if (!line) continue;
    if (/^end\.?$/i.test(line)) { out.ended = true; continue; }
    const found = LINE.exec(line);
    const label = found?.[1]!.toLowerCase() ?? '';
    const words = clean(found?.[2], 200);
    let used = false;
    // A web address is never part of a food, a dinner or a thing.
    if (words && LABELS[kind].includes(label) && /[\p{L}\p{N}]/u.test(words) && !/:\/\//.test(words)) {
      if (label === 'dinner') {
        const cut = words.indexOf('|');
        const day = cut > 0 ? dayIn(words.slice(0, cut)) : null;
        const title = cut > 0 ? clean(words.slice(cut + 1), 200) : null;
        if (day && title && day >= today && day <= last) { used = true; if (fresh(`dinner ${day}`)) out.dinners.push({ day, title }); else used = false; }
      } else if (label === 'grocery') {
        if (out.groceries.length < MAX_GROCERIES) { used = true; if (fresh(`grocery ${labelKey(words)}`)) out.groceries.push(words); }
      } else if (out.things.length < MAX_THINGS) { used = true; if (fresh(`thing ${labelKey(words)}`)) out.things.push(words); }
    }
    if (used) out.ended = false;
    else out.unread.push(line.slice(0, 300));
  }
  out.dinners.sort((a, b) => (a.day < b.day ? -1 : 1));
  return out;
}

export type AnswerOver = {
  kind: AskKind;
  /** Groceries: `already`: on the list now. `have`: the food is in the pantry, and how much (or '' when no amount is kept). */
  /** `recipe_id`: a saved recipe by that exact name. `taken`: the dinner that day already has. */
  dinners: { day: string; title: string; recipe_id: number | null; taken: string | null }[];
  groceries: { text: string; label: string; amount: string | null; already: boolean; have: string | null }[];
  /** `already`: something kept has this name. `place`: where that one is. */
  things: { name: string; already: boolean; place: string | null }[];
  unread: string[];
  ended: boolean;
};
export type ToAdd = {
  dinners?: { day: string; title?: string | null; recipe_id?: number | null }[];
  groceries?: string[];
  things?: string[];
  kind_id?: number | null;
  place_id?: number | null;
};
/** The ids of what was made, for `undo`. */
export type Made = { meals: number[]; groceries: number[]; things: number[] };

const isKind = (given: unknown): given is AskKind => typeof given === 'string' && (ASK_KINDS as readonly string[]).includes(given);

export function askApp(db: Db, owner: number, clock: Clock = () => new Date()) {
  const kept = kitchen(db, owner, clock);
  const stuff = inventory(db, owner, clock);

  /** The dinner each of these days already has. */
  async function dinnersOn(days: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (days.length === 0) return out;
    const lo = days.reduce((a, b) => (a < b ? a : b));
    const hi = days.reduce((a, b) => (a > b ? a : b));
    for (const m of await kept.listPlan(lo, dayNumber(hi) - dayNumber(lo) + 1)) {
      if (m.meal === 'dinner' && !m.any_time && !out.has(m.day)) out.set(m.day, m.recipe_title || m.title || 'Dinner');
    }
    return out;
  }

  /** Takes back what one `add` made. Only what still carries its note, and never a dinner that was cooked since. */
  async function undo(made: Partial<Made>): Promise<{ removed: number }> {
    const ids = (list: unknown) => (Array.isArray(list) ? list : []).filter((n): n is number => Number.isInteger(n)).slice(0, 200);
    const mark = `%${APP_MARK}%`;
    let removed = 0;
    for (const id of ids(made.meals)) if (await db.get('SELECT id FROM meal_plan WHERE id = ? AND owner_id = ? AND cooked_on IS NULL AND note LIKE ?', [id, owner, mark])) { await kept.deletePlan(id); removed += 1; }
    for (const id of ids(made.groceries)) if (await db.get('SELECT id FROM grocery WHERE id = ? AND owner_id = ? AND done = 0 AND note LIKE ?', [id, owner, mark])) { await kept.deleteGrocery(id); removed += 1; }
    for (const id of ids(made.things)) if (await db.get('SELECT id FROM items WHERE id = ? AND owner_id = ? AND note LIKE ?', [id, owner, mark])) { await stuff.deleteItem(id); removed += 1; }
    return { removed };
  }

  return {
    /** What a dinner request may hold: the days with no dinner, food on hand, food to use soon, and recipe names. */
    async facts(start?: string | null, days?: number | null) {
      const what = await twoWeeks(db, owner, clock).forAssistant(start, days);
      return {
        start: what.start, open_days: what.open_days, taken: what.taken.length,
        pantry: what.pantry.slice(0, MOST_FACTS), pantry_total: what.pantry.length,
        use_soon: what.use_soon.slice(0, 30),
        recipes: what.recipes.map((r) => r.title).slice(0, MOST_FACTS), recipes_total: what.recipes.length,
      };
    },

    /** The pasted answer, looked over: what each line would become. Nothing is saved. */
    async look(kind: unknown, text: unknown): Promise<AnswerOver> {
      if (!isKind(kind)) throw new Problem(400, 'Pick what the answer is for');
      const got = readAppAnswer(text, kind, todayOf(clock));
      if (got.dinners.length + got.groceries.length + got.things.length === 0) {
        throw new Problem(400, "Life Is couldn't find any lines it knows in that. In your AI app, ask for the answer again in the format you asked for. Then copy the whole answer.");
      }
      const taken = await dinnersOn(got.dinners.map((d) => d.day));
      const byName = got.dinners.length ? new Map((await kept.listRecipes()).map((r) => [labelKey(r.title), r])) : new Map<string, { id: number; title: string }>();
      const dinners = got.dinners.map((d) => {
        const saved = byName.get(labelKey(d.title));
        return { day: d.day, title: saved?.title ?? d.title, recipe_id: saved?.id ?? null, taken: taken.get(d.day) ?? null };
      });
      const onHand = new Map(got.groceries.length ? (await kept.listPantry()).items.filter((p) => p.quantity !== 0).map((p) => [p.ingredient_id, p.amount ?? '']) : []);
      // One line of the answer can hold a comma ("milk, eggs"), which the grocery list reads as two things, as it does when typed.
      const groceries = got.groceries.length ? (await kept.lookOverGroceries(got.groceries.join('\n'))).lines.map(({ food_id, text: t, label, amount, already }) => ({ text: t, label, amount, already, have: food_id === null ? null : onHand.get(food_id) ?? null })) : [];
      const have = got.things.length ? new Map((await stuff.listItems()).map((i) => [labelKey(i.name), i])) : new Map<string, { place: string | null }>();
      const things = got.things.map((name) => { const one = have.get(labelKey(name)); return { name, already: one !== undefined, place: one?.place ?? null }; });
      return { kind, dinners, groceries, things, unread: got.unread, ended: got.ended };
    },

    /** Adds what the person left checked. A day that already has a dinner, and a grocery already on the list, are left alone. */
    async add(input: ToAdd): Promise<{ made: Made; skipped_days: string[]; already: number }> {
      const names = (input.things ?? []).map((x) => clean(x, 200)).filter((x): x is string => x !== null);
      const foods = (input.groceries ?? []).map((x) => clean(x, 200)).filter((x): x is string => x !== null);
      const dinners = (input.dinners ?? []).map((d) => ({ day: d.day, recipe_id: d.recipe_id ?? null, title: clean(d.title, 200) })).filter((d) => d.recipe_id !== null || d.title);
      if (names.length + foods.length + dinners.length === 0) throw new Problem(400, 'Check at least one line to add');
      if (names.length > MAX_THINGS || foods.length > MAX_GROCERIES || dinners.length > DAYS_AHEAD) throw new Problem(400, "That's too much to add at once. Add it in two parts.");
      for (const d of dinners) dayNumber(d.day);
      // The kind and the place are checked before anything is added.
      if (names.length > 0) {
        const kind = (await stuff.listKinds()).find((k) => k.id === input.kind_id);
        if (!kind || kind.guard !== null) throw new Problem(400, 'Pick what kind of things these are');
        if (input.place_id != null && !(await stuff.listPlaces()).some((p) => p.id === input.place_id)) throw new Problem(400, "That place isn't here anymore. Pick another.");
      }

      const taken = await dinnersOn(dinners.map((d) => d.day));
      const skipped: string[] = [];
      const put = dinners.filter((d) => {
        if (taken.has(d.day)) { skipped.push(d.day); return false; }
        taken.set(d.day, '');
        return true;
      });
      const made: Made = { meals: [], groceries: [], things: [] };
      let already = 0;
      try {
        if (put.length > 0) {
          made.meals = (await kept.addPlans(put.map((d) => ({ day: d.day, meal: 'dinner', note: APP_MARK, ...(d.recipe_id !== null ? { recipe_id: d.recipe_id } : { title: d.title }) })))).map((m) => m.id);
        }
        if (foods.length > 0) {
          const before = new Set((await kept.listGrocery()).map((g) => g.id));
          const done = await kept.addGroceries(foods);
          already = done.already;
          for (const g of done.items.filter((one) => !before.has(one.id))) {
            await db.run('UPDATE grocery SET note = ? WHERE id = ? AND owner_id = ?', [g.note ? `${g.note} · ${APP_MARK}` : APP_MARK, g.id, owner]);
            made.groceries.push(g.id);
          }
        }
        for (const name of names) made.things.push((await stuff.createItem({ kind_id: input.kind_id!, name, place_id: input.place_id ?? null, note: APP_MARK })).id);
      } catch (problem) {
        // All or nothing: what was added before the trouble is taken back, so trying again does not add it twice.
        await undo(made).catch(() => {});
        throw problem;
      }
      return { made, skipped_days: skipped, already };
    },

    undo,
  };
}
