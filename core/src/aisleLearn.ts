/**
 * Learning a store's aisle order from the trips made there.
 *
 * Each time a grocery line with an aisle is checked off while the person is shopping at a store on their list, one row is
 * kept (aisle_ticks): the store, the aisle and the moment. Checks made close together are one trip. The order the aisles
 * were first reached in, trip by trip, gives the order the store runs in. Newer trips count more, so a store that moves its
 * aisles is followed within a few trips. Cold food is left out here, because the list puts it last anyway (coldLast.ts).
 *
 * Who wins (shopping.ts): an order set by hand for the store, then the person's own order, then the learned one. With none
 * of them, the list keeps its usual food-type order with cold food last. Nothing here is sent anywhere.
 */
import type { Queries } from './db.ts';
import { within } from './household.ts';
import { coldFoods, coldOfAisle } from './coldLast.ts';

/** Where the store the person is shopping at is kept in their settings. */
export const STORE_SETTING = 'shopping_store';

/** Checks more than this many minutes apart are different trips. */
const TRIP_GAP_MINUTES = 150;
/** A trip needs at least this many different aisles to say anything about the order. */
const MIN_AISLES = 3;
/** How many of the newest trips are read. */
const MOST_TRIPS = 8;
/** Each older trip counts this much of the one after it. */
const FADE = 0.6;
/** The most rows kept for one store. */
const MOST_ROWS = 600;

type Tick = { aisle: string; checked_at: string; id?: number };

/** A line was checked off: keep its aisle for the store being shopped at. Lines with no aisle, cold lines and unknown stores are not kept. */
export async function noteCheckOff(q: Queries, owner: number, reach: number[], line: { id: number; ingredient_id: number | null }, at: string): Promise<void> {
  if (line.ingredient_id === null) return;
  const store = await q.get<{ id: number }>(
    `SELECT s.id FROM stores s WHERE ${within('s.owner_id', reach)} AND s.name = (SELECT value FROM user_settings WHERE user_id = ? AND key = ?) COLLATE NOCASE ORDER BY s.owner_id = ? DESC, s.id LIMIT 1`,
    [owner, STORE_SETTING, owner]);
  if (!store) return;
  const food = await q.get<{ aisle: string | null }>('SELECT aisle FROM ingredients WHERE id = ?', [line.ingredient_id]);
  const aisle = (food?.aisle ?? '').trim();
  if (!aisle) return;
  const kept = (await coldFoods(q, reach, [line.ingredient_id])).get(line.ingredient_id);
  if ((kept === undefined ? coldOfAisle(aisle) : kept) !== null) return;
  await q.run('DELETE FROM aisle_ticks WHERE grocery_id = ?', [line.id]);
  await q.run('INSERT INTO aisle_ticks (owner_id, store_id, grocery_id, aisle, checked_at) VALUES (?, ?, ?, ?, ?)', [owner, store.id, line.id, aisle.slice(0, 60), at]);
  await q.run(`DELETE FROM aisle_ticks WHERE owner_id = ? AND store_id = ? AND id NOT IN (SELECT id FROM aisle_ticks WHERE owner_id = ? AND store_id = ? ORDER BY id DESC LIMIT ${MOST_ROWS})`, [owner, store.id, owner, store.id]);
}

/** A line was unchecked: take its row back. */
export async function takeBackCheckOff(q: Queries, lineId: number): Promise<void> {
  await q.run('DELETE FROM aisle_ticks WHERE grocery_id = ?', [lineId]);
}

/** The trips in some checks, newest first, each as its aisles in the order they were first reached. */
export function tripsOf(ticks: Tick[]): string[][] {
  // Checks in the same second keep the order they were made in (their id).
  const sorted = [...ticks].sort((a, b) => Date.parse(a.checked_at) - Date.parse(b.checked_at) || (a.id ?? 0) - (b.id ?? 0));
  const trips: string[][] = [];
  let last = Number.NEGATIVE_INFINITY;
  for (const t of sorted) {
    const at = Date.parse(t.checked_at);
    if (!Number.isFinite(at)) continue;
    if (trips.length === 0 || at - last > TRIP_GAP_MINUTES * 60_000) trips.push([]);
    last = at;
    const trip = trips[trips.length - 1]!;
    if (!trip.some((a) => a.toLowerCase() === t.aisle.toLowerCase())) trip.push(t.aisle);
  }
  return trips.reverse();
}

/**
 * The order the aisles run in, from the checks of a store: each aisle's place in a trip (0 first, 1 last), averaged over the
 * trips it was in, a newer trip counting more. Null until a trip has reached at least three aisles.
 */
export function orderFrom(ticks: Tick[]): string[] | null {
  const trips = tripsOf(ticks).filter((t) => t.length >= MIN_AISLES).slice(0, MOST_TRIPS);
  if (trips.length === 0) return null;
  const sums = new Map<string, { name: string; weighted: number; weight: number }>();
  trips.forEach((trip, age) => {
    const weight = FADE ** age;
    trip.forEach((aisle, place) => {
      const key = aisle.toLowerCase();
      const one = sums.get(key) ?? { name: aisle, weighted: 0, weight: 0 };
      one.weighted += weight * (place / (trip.length - 1));
      one.weight += weight;
      sums.set(key, one);
    });
  });
  return [...sums.values()]
    .map((s) => ({ name: s.name, score: s.weighted / s.weight }))
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
    .map((s) => s.name);
}

/** The order learned for one store of this person, or null when there is not enough yet. */
export async function learnedAisleOrder(q: Queries, owner: number, storeId: number): Promise<string[] | null> {
  return orderFrom(await q.all<Tick>('SELECT id, aisle, checked_at FROM aisle_ticks WHERE owner_id = ? AND store_id = ? ORDER BY id DESC LIMIT ?', [owner, storeId, MOST_ROWS]));
}
