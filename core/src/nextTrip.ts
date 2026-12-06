/**
 * The next-trip list: things for the trip after this one, kept off today's grocery list.
 *
 * From any grocery line, "Next trip" moves it here. The rule, said on the screen: they join the list once this trip is
 * done. That is when the last store of the trip is finished (trips.ts), the same moment the trip's budget goes. One can
 * also be put on the list at once, or taken off here.
 *
 * An item can carry the day its sale ends. The person types it, or, for a food with a savings-book deal that is on
 * now, shopping.ts gives the deal's own end day. A sale that ends before the next trip is likely gets a warning
 * ("Sale ends Dec 12"). The next trip is likely about as far after the last one as the person's last few trips were
 * apart (a week when there are not enough to tell), and never before today. Nothing here is sent anywhere.
 */
import { atomic, type Db, type Queries } from './db.ts';
import { kitchen } from './kitchen.ts';
import { COLD_LAST, coldLastOn } from './coldLast.ts';
import { reachOf, within } from './household.ts';
import { Problem } from './problem.ts';
import { addDays, clean, dayNumber, dayOrNull, labelKey, stamp, todayOf, type Clock } from './small.ts';
import * as units from './units.ts';

const MOST_ITEMS = 200;
const FALLBACK_GAP = 7;
const LEAST_GAP = 3;
const MOST_GAP = 14;

/** A sale's end day: where it came from, and whether it ends before the next trip is likely (or has ended). */
export type NextSale = { until: string; from: 'typed' | 'deal'; warn: boolean; over: boolean };
export type NextTripItem = {
  id: number; label: string; amount: string; quantity: number | null; unit: string | null; note: string | null;
  ingredient_id: number | null;
  /** The day a sale ends, as the person typed it. A deal from the savings book is added by shopping.ts (it is read there). */
  sale: NextSale | null;
};
export type NextTripView = {
  items: NextTripItem[];
  /** The day the next trip is likely to be. */
  likely_day: string;
  /** Whether fridge and freezer food goes last on the grocery list (coldLast.ts). */
  cold_last: boolean;
};

/** Whether a sale ending on `until` ends before the next trip (or has already ended). */
export function saleOf(until: string, from: NextSale['from'], likelyDay: string, today: string): NextSale {
  return { until, from, warn: until < likelyDay, over: until < today };
}

/** The day the next trip is likely to be: the usual gap after the last trip, and not before today. */
export async function likelyNextTrip(q: Queries, owner: number, today: string): Promise<string> {
  const days = (await q.all<{ day: string }>(`SELECT day FROM shopping_trips WHERE ${within('owner_id', await reachOf(q, owner))} ORDER BY day DESC, id DESC LIMIT 6`)).map((r) => r.day);
  const gaps = days.slice(0, -1).map((d, i) => dayNumber(d) - dayNumber(days[i + 1]!)).filter((g) => g > 0);
  const gap = gaps.length === 0 ? FALLBACK_GAP : Math.min(MOST_GAP, Math.max(LEAST_GAP, Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length)));
  const next = addDays(days[0] ?? today, gap);
  return next < today ? today : next;
}

type Row = { id: number; owner_id: number; ingredient_id: number | null; label: string; quantity: number | null; unit: string | null; note: string | null; sale_until: string | null };

/**
 * Put everything on the next-trip list onto the grocery list, and empty the next-trip list. A food already open on the
 * list is not put on twice. Gives back what was put on, by name.
 */
export async function bringNextTripBack(tx: Queries, owner: number, at: string): Promise<string[]> {
  const reach = await reachOf(tx, owner);
  const rows = await tx.all<Row>(`SELECT * FROM next_trip_items WHERE ${within('owner_id', reach)} ORDER BY id`);
  if (rows.length === 0) return [];
  const open = new Set((await tx.all<{ ingredient_id: number | null; label: string }>(`SELECT ingredient_id, label FROM grocery WHERE ${within('owner_id', reach)} AND done = 0`))
    .flatMap((g) => g.ingredient_id === null ? [`l${labelKey(g.label)}`] : [`i${g.ingredient_id}`, `l${labelKey(g.label)}`]));
  const joined: string[] = [];
  for (const r of rows) {
    const sameFood = r.ingredient_id !== null && open.has(`i${r.ingredient_id}`);
    if (!sameFood && !open.has(`l${labelKey(r.label)}`)) {
      await tx.run('INSERT INTO grocery (owner_id, ingredient_id, label, quantity, unit, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [owner, r.ingredient_id, r.label, r.quantity, r.unit, r.note, at]);
      joined.push(r.label);
    }
  }
  await tx.run(`DELETE FROM next_trip_items WHERE ${within('owner_id', reach)}`);
  return joined;
}

export function nextTrip(db: Db, owner: number, clock: Clock = () => new Date()) {
  const today = () => todayOf(clock);

  async function view(q: Queries = db): Promise<NextTripView> {
    const reach = await reachOf(q, owner);
    const likely = await likelyNextTrip(q, owner, today());
    const rows = await q.all<Row>(`SELECT * FROM next_trip_items WHERE ${within('owner_id', reach)} ORDER BY id`);
    return {
      likely_day: likely, cold_last: await coldLastOn(q, owner),
      items: rows.map((r) => ({
        id: r.id, label: r.label, amount: units.amount(r.quantity, r.unit), quantity: r.quantity, unit: r.unit, note: r.note, ingredient_id: r.ingredient_id,
        sale: r.sale_until ? saleOf(r.sale_until, 'typed', likely, today()) : null,
      })),
    };
  }
  const mineRow = async (q: Queries, id: number) => {
    const row = await q.get<Row>(`SELECT * FROM next_trip_items WHERE id = ? AND ${within('owner_id', await reachOf(q, owner))}`, [id]);
    if (!row) throw new Problem(404, "That isn't on the next-trip list anymore. It may have been taken off.");
    return row;
  };

  return {
    view: () => view(),

    /**
     * Put something on the list for the next trip: a line of today's list (it leaves today's list), or something typed.
     * The same food twice is kept once. `sale_until` is the day its sale ends, when known.
     */
    async add(input: { grocery_id?: number | null; label?: string | null; sale_until?: string | null }): Promise<NextTripView> {
      const sale = dayOrNull(clean(input.sale_until, 10));
      const typed = input.grocery_id == null ? clean(input.label, 200) : null;
      if (input.grocery_id == null && !typed) throw new Problem(400, 'Say what to buy next trip');
      const read = typed ? await kitchen(db, owner, clock).readForList(typed) : null;
      return atomic(db, async (tx) => {
        const reach = await reachOf(tx, owner);
        let from: Omit<Row, 'id' | 'owner_id' | 'sale_until'>;
        if (read) from = read;
        else {
          const line = await tx.get<{ ingredient_id: number | null; label: string; quantity: number | null; unit: string | null; note: string | null }>(
            `SELECT ingredient_id, label, quantity, unit, note FROM grocery WHERE id = ? AND done = 0 AND ${within('owner_id', reach)}`, [input.grocery_id!]);
          if (!line) throw new Problem(404, "That grocery item isn't on the list anymore. It may have been checked off or taken off.");
          from = line;
          await tx.run(`DELETE FROM grocery WHERE id = ? AND ${within('owner_id', reach)}`, [input.grocery_id!]);
        }
        const same = (await tx.all<Row>(`SELECT * FROM next_trip_items WHERE ${within('owner_id', reach)}`))
          .find((r) => (from.ingredient_id !== null && r.ingredient_id === from.ingredient_id) || labelKey(r.label) === labelKey(from.label));
        if (same) {
          if (sale) await tx.run('UPDATE next_trip_items SET sale_until = ? WHERE id = ?', [sale, same.id]);
        } else {
          const count = (await tx.get<{ n: number }>(`SELECT COUNT(*) AS n FROM next_trip_items WHERE ${within('owner_id', reach)}`))!.n;
          if (count >= MOST_ITEMS) throw new Problem(400, `The next-trip list holds up to ${MOST_ITEMS} things. Put some on the list or take some off first.`);
          await tx.run('INSERT INTO next_trip_items (owner_id, ingredient_id, label, quantity, unit, note, sale_until, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [owner, from.ingredient_id, from.label, from.quantity, from.unit, from.note, sale, stamp(clock())]);
        }
        return view(tx);
      });
    },

    /** Say the day an item's sale ends, or clear it (null). */
    async setSale(id: number, until: string | null): Promise<NextTripView> {
      const day = dayOrNull(clean(until, 10));
      await mineRow(db, id);
      await db.run('UPDATE next_trip_items SET sale_until = ? WHERE id = ?', [day, id]);
      return view();
    },

    /** Put one item on today's list now (a sale about to end, say). */
    async bringNow(id: number): Promise<NextTripView> {
      return atomic(db, async (tx) => {
        const r = await mineRow(tx, id);
        const reach = await reachOf(tx, owner);
        const there = await tx.get(`SELECT 1 AS x FROM grocery WHERE ${within('owner_id', reach)} AND done = 0 AND ((? IS NOT NULL AND ingredient_id = ?) OR LOWER(label) = ?)`, [r.ingredient_id, r.ingredient_id, labelKey(r.label)]);
        if (!there) {
          await tx.run('INSERT INTO grocery (owner_id, ingredient_id, label, quantity, unit, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [owner, r.ingredient_id, r.label, r.quantity, r.unit, r.note, stamp(clock())]);
        }
        await tx.run('DELETE FROM next_trip_items WHERE id = ?', [id]);
        return view(tx);
      });
    },

    /** Take one off the next-trip list without buying it. */
    async remove(id: number): Promise<NextTripView> {
      await mineRow(db, id);
      await db.run('DELETE FROM next_trip_items WHERE id = ?', [id]);
      return view();
    },

    /** Cold and frozen food last on the grocery list: on, or off. Only off is kept; on is the way it starts. */
    async setColdLast(on: boolean): Promise<NextTripView> {
      if (on) await db.run('DELETE FROM user_settings WHERE user_id = ? AND key = ?', [owner, COLD_LAST]);
      else await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, '0') ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value", [owner, COLD_LAST]);
      return view();
    },
  };
}
export type NextTripTools = ReturnType<typeof nextTrip>;
