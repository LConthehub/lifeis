/**
 * The after-trip card: once a trip is done, a card at the top of Home lists what was got, to put away, each with a use-by
 * day, and shows how the trip went against the list. It stays until the person puts it away.
 *
 * Today the card opens when the person taps "Done at" a store on the grocery list (trips.ts `finish`). `openCard` is the
 * one way in, so a receipt scan can open the same card later without anything else changing.
 *
 * A use-by day typed on the card is kept on the trip's line, and goes on the pantry's row for that food when the food is
 * in the pantry. The pantry keeps one day per food, so it keeps the soonest: a day already there from older stock wins
 * when it is sooner and not past. A day this card put there is replaced when it is changed here.
 *
 * Foods that rarely come with a printed date (bananas, bread, lettuce) get a suggested day, from a short built-in list of
 * rough keeping times. It is only filled in on the card; nothing is kept until the person saves it.
 *
 * Money is whole cents.
 */
import { atomic, type Db, type Queries } from './db.ts';
import { reachOf, within } from './household.ts';
import { Problem } from './problem.ts';
import { shopping } from './shopping.ts';
import { addDays, dayOrNull, labelKey, stamp, todayOf, type Clock } from './small.ts';

export type AfterTripItem = {
  id: number; label: string;
  /** What it cost, when a price was on the line. */
  cents: number | null;
  /** The use-by day the person saved, or null. */
  use_by: string | null;
  /** A rough use-by day for food that rarely has one printed, when no day is saved. Only a suggestion. */
  suggested_on: string | null;
  /** True when the food has a row in the pantry, so a saved day goes there too. */
  in_pantry: boolean;
};
export type AfterTrip = {
  /** The trip's id. */
  id: number; store: string; day: string; currency: string;
  items: AfterTripItem[];
  /** The list lines for this store that were not got. */
  left: string[];
  /** What the receipt came to, what the prices on the list came to (null when none were priced), and what was saved. */
  total_cents: number; estimate_cents: number | null; saved_cents: number;
  /** The month's grocery budget as it stands now, when there is one and the trip is in this month. */
  budget: { name: string; planned_cents: number; left_cents: number } | null;
};

/** Rough days a food keeps from the day it was bought, for foods that rarely have a date printed. Words are matched whole. */
const KEEPS: [RegExp, number][] = [
  [/\b(bananas?)\b/, 5],
  [/\b(strawberr(y|ies)|blueberr(y|ies)|raspberr(y|ies)|blackberr(y|ies)|berries)\b/, 4],
  [/\b(avocados?)\b/, 4],
  [/\b(grapes?)\b/, 7],
  [/\b(apples?)\b/, 21],
  [/\b(oranges?|clementines?|mandarins?|lemons?|limes?)\b/, 14],
  [/\b(tomato(es)?)\b/, 5],
  [/\b(lettuce|salad|spinach|kale|arugula|greens)\b/, 5],
  [/\b(cilantro|parsley|basil|herbs)\b/, 5],
  [/\b(broccoli|cauliflower|zucchini|mushrooms?)\b/, 5],
  [/\b(cucumbers?|peppers?)\b/, 7],
  [/\b(celery)\b/, 14],
  [/\b(carrots?)\b/, 21],
  [/\b(potato(es)?|yams?)\b/, 21],
  [/\b(onions?)\b/, 30],
  [/\b(bread|buns|rolls|bagels?)\b/, 5],
  [/\brotisserie\b/, 3],
];
/** Words that mean the food was made into something with its own printed date, so no day is suggested. */
const MADE = /\b(sauce|juice|chips|powder|soup|canned|can|cans|frozen|paste|dried|dry|mix|jam|jelly|pie|cake|crumbs|seasoning|salsa|ketchup|crackers|bar|bars|cereal|flakes|oil|vinegar)\b/;

/** The rough number of days a food keeps, or null when it isn't one of the foods on the list. */
export function keepsFor(label: string): number | null {
  const key = labelKey(label);
  if (MADE.test(key)) return null;
  for (const [words, days] of KEEPS) if (words.test(key)) return days;
  return null;
}

/**
 * Opens the card for a trip: keeps the lines that were got and the ones left on the list. Called inside the trip's own
 * write, so both happen or neither does. A trip that got nothing opens no card.
 */
export async function openCard(tx: Queries, owner: number, tripId: number, got: { label: string; ingredient_id: number | null; cents: number | null }[], left: string[], clock: Clock): Promise<void> {
  if (got.length === 0) return;
  await tx.run('UPDATE shopping_trips SET card_open = 1, left_on_list = ? WHERE id = ? AND owner_id = ?', [JSON.stringify(left), tripId, owner]);
  for (const line of got) {
    await tx.run('INSERT INTO trip_items (trip_id, owner_id, ingredient_id, label, cents, use_by, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)',
      [tripId, owner, line.ingredient_id, line.label, line.cents, stamp(clock())]);
  }
}

const MOST_CARDS = 5;

export function afterTrip(db: Db, owner: number, clock: Clock = () => new Date()) {
  const today = () => todayOf(clock);

  async function cards(): Promise<AfterTrip[]> {
    const trips = await db.all<{ id: number; store: string; day: string; total_cents: number; estimate_cents: number | null; saved_cents: number; left_on_list: string | null }>(
      'SELECT id, store, day, total_cents, estimate_cents, saved_cents, left_on_list FROM shopping_trips WHERE owner_id = ? AND card_open = 1 ORDER BY id DESC LIMIT ?', [owner, MOST_CARDS]);
    if (trips.length === 0) return [];
    const reach = await reachOf(db, owner);
    const shop = await shopping(db, owner, clock).summary();
    const budget = shop.grocery_budget;
    const out: AfterTrip[] = [];
    for (const t of trips) {
      const rows = await db.all<{ id: number; label: string; cents: number | null; use_by: string | null; in_pantry: number }>(
        `SELECT i.id, i.label, i.cents, i.use_by,
           CASE WHEN i.ingredient_id IS NOT NULL AND EXISTS (SELECT 1 FROM pantry p WHERE ${within('p.owner_id', reach)} AND p.ingredient_id = i.ingredient_id) THEN 1 ELSE 0 END AS in_pantry
         FROM trip_items i WHERE i.trip_id = ? AND i.owner_id = ? ORDER BY i.id`, [t.id, owner]);
      let left: string[] = [];
      try { const read = JSON.parse(t.left_on_list ?? '[]'); if (Array.isArray(read)) left = read.filter((x): x is string => typeof x === 'string'); } catch { /* an unreadable list shows as none */ }
      out.push({
        id: t.id, store: t.store, day: t.day, currency: shop.currency,
        items: rows.map((r) => {
          const keeps = r.use_by ? null : keepsFor(r.label);
          return { id: r.id, label: r.label, cents: r.cents, use_by: r.use_by, suggested_on: keeps === null ? null : addDays(t.day, keeps), in_pantry: r.in_pantry === 1 };
        }),
        left, total_cents: t.total_cents, estimate_cents: t.estimate_cents, saved_cents: t.saved_cents,
        budget: budget && t.day.slice(0, 7) === today().slice(0, 7) ? { name: budget.name, planned_cents: budget.planned_cents, left_cents: budget.left_cents } : null,
      });
    }
    return out;
  }

  async function openTrip(q: Queries, tripId: number) {
    const trip = await q.get<{ id: number }>('SELECT id FROM shopping_trips WHERE id = ? AND owner_id = ? AND card_open = 1', [tripId, owner]);
    if (!trip) throw new Problem(404, "That card isn't here anymore. It may have been put away.");
  }

  return {
    /** The open after-trip cards, newest first. */
    cards,

    /** Saves use-by days on a card's lines (null clears one). Each saved day goes on the pantry's row for that food too. */
    async saveDates(tripId: number, dates: { id: number; use_by: string | null }[]): Promise<AfterTrip[]> {
      const asked = dates.map((d) => {
        if (!Number.isInteger(d.id)) throw new Problem(400, 'Say which line');
        if (d.use_by !== null && dayOrNull(d.use_by) === null) throw new Problem(400, 'A use-by day should be a date, like 2026-12-09');
        return { id: d.id, use_by: d.use_by === null ? null : dayOrNull(d.use_by) };
      });
      const reach = await reachOf(db, owner);
      await atomic(db, async (tx) => {
        await openTrip(tx, tripId);
        for (const d of asked) {
          const item = await tx.get<{ id: number; ingredient_id: number | null; use_by: string | null }>('SELECT id, ingredient_id, use_by FROM trip_items WHERE id = ? AND trip_id = ? AND owner_id = ?', [d.id, tripId, owner]);
          if (!item) throw new Problem(404, "That line isn't on this card anymore.");
          if (item.use_by === d.use_by) continue;
          await tx.run('UPDATE trip_items SET use_by = ? WHERE id = ?', [d.use_by, item.id]);
          if (item.ingredient_id === null) continue;
          const pantry = await tx.get<{ id: number; expires_on: string | null }>(
            `SELECT id, expires_on FROM pantry WHERE ${within('owner_id', reach)} AND ingredient_id = ? ORDER BY owner_id = ? DESC, id LIMIT 1`, [item.ingredient_id, owner]);
          if (!pantry) continue;
          // The pantry's day is ours to change when there is none, it is past, or this card put it there. Otherwise older stock
          // has a day of its own that is still to come, and the sooner of the two is kept.
          const ours = pantry.expires_on === null || pantry.expires_on < today() || pantry.expires_on === item.use_by;
          const next = ours ? d.use_by : d.use_by !== null && d.use_by < pantry.expires_on! ? d.use_by : pantry.expires_on;
          if (next !== pantry.expires_on) await tx.run('UPDATE pantry SET expires_on = ?, updated_at = ? WHERE id = ?', [next, stamp(clock()), pantry.id]);
        }
      });
      return cards();
    },

    /** Puts a card away. Its lines and days stay with the trip. */
    async close(tripId: number): Promise<AfterTrip[]> {
      await openTrip(db, tripId);
      await db.run('UPDATE shopping_trips SET card_open = 0 WHERE id = ? AND owner_id = ?', [tripId, owner]);
      return cards();
    },
  };
}
export type AfterTripTools = ReturnType<typeof afterTrip>;
