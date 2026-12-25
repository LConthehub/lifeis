/**
 * The house wishlist: things the household would like for the house (a lamp, a rug, a better vacuum). One list for everyone.
 *
 * It is not the gift wishlist (wishlist.ts), where a wish is hidden from the person it is for. The two are kept in separate
 * tables, so a gift can never show up here and nothing here is ever hidden from an adult.
 *
 * Who does what (owner, Dec 23, 2026): adults see, add, change, remove and mark bought. A kid sees the list and adds to it,
 * and changes or removes only what they added; a kid never marks something bought, and never sees a price
 * (money is for adults). A helper does not reach it (server/src/kinds.ts). No API key, webhook or AI app reaches it.
 *
 * What a kid adds is kept as the adult's who made their sign-in, so every adult sees it, with the kid in `added_by`.
 * A bought thing can become a Thing: the page makes it the usual way, then its number is kept here (`item_id`).
 * Nothing here is sent anywhere.
 */
import { type Db, type Queries } from './db.ts';
import { shown } from './displayName.ts';
import { reachOf, within } from './household.ts';
import { Problem } from './problem.ts';
import { householdAdult } from './signins.ts';
import { clean, stamp, todayOf, type Clock } from './small.ts';

const MOST_ITEMS = 300;
const MOST_CENTS = 100_000_000;

export type HouseWish = {
  id: number; label: string; cents: number | null; store: string | null; link: string | null; note: string | null;
  /** The day it was bought, or null while it is still wanted. */
  bought_on: string | null;
  /** The thing it became, while that thing is still there. Only for the adult whose thing it is. */
  thing: { id: number; name: string } | null;
  /** It is in another adult's Things. Things are each person's own, so there is no name and no link. Adults only. */
  in_their_things: boolean;
  added_by: string | null; mine: boolean;
  /** Whether this person may change it or take it off. */
  can_change: boolean;
};
export type HouseWishlistView = { can_buy: boolean; items: HouseWish[] };
export type HouseWishInput = { label?: string | null; cents?: number | null; store?: string | null; link?: string | null; note?: string | null };
export type HouseWishChange = HouseWishInput & { bought?: boolean; item_id?: number | null };

type Row = { id: number; owner_id: number; added_by: number; label: string; cents: number | null; store: string | null; link: string | null; note: string | null; bought_on: string | null; item_id: number | null };

export function houseWishlist(db: Db, person: number, clock: Clock = () => new Date()) {
  const isAdult = async (q: Queries): Promise<boolean> => (await q.get<{ kind: string }>('SELECT kind FROM users WHERE id = ?', [person]))?.kind === 'adult';

  const money = (cents: number | null | undefined): number | null => {
    if (cents === null || cents === undefined) return null;
    if (!Number.isInteger(cents) || cents < 0 || cents > MOST_CENTS) throw new Problem(400, 'A price is a number of cents, zero or more');
    return cents;
  };
  const linkOf = (given: string | null | undefined): string | null => {
    const text = clean(given, 500);
    if (!text) return null;
    let ok = false;
    try { const u = new URL(text); ok = u.protocol === 'http:' || u.protocol === 'https:'; } catch { ok = false; }
    if (!ok) throw new Problem(400, 'A link starts with http:// or https://');
    return text;
  };

  async function view(q: Queries = db): Promise<HouseWishlistView> {
    const adult = await isAdult(q);
    const reach = await reachOf(q, person);
    const rows = await q.all<Row & { added: string | null; thing_id: number | null; thing_name: string | null; thing_owner: number | null }>(
      `SELECT w.*, ${shown('u')} AS added, i.id AS thing_id, i.name AS thing_name, i.owner_id AS thing_owner FROM house_wishes w
       LEFT JOIN users u ON u.id = w.added_by LEFT JOIN items i ON i.id = w.item_id AND ${within('i.owner_id', reach)}
       WHERE ${within('w.owner_id', reach)} ORDER BY w.id`);
    return {
      can_buy: adult,
      items: rows.map((r) => ({
        id: r.id, label: r.label, cents: adult ? r.cents : null, store: r.store, link: r.link, note: r.note, bought_on: r.bought_on,
        thing: adult && r.thing_id !== null && r.thing_owner === person ? { id: r.thing_id, name: r.thing_name! } : null,
        in_their_things: adult && r.thing_id !== null && r.thing_owner !== person,
        added_by: r.added, mine: r.added_by === person, can_change: adult || (r.added_by === person && r.bought_on === null),
      })),
    };
  }

  /** One wish this person may change. A kid is told plainly when it is someone else's, or already bought. */
  const mayChange = async (q: Queries, id: number): Promise<{ row: Row; adult: boolean }> => {
    const row = await q.get<Row>(`SELECT * FROM house_wishes WHERE id = ? AND ${within('owner_id', await reachOf(q, person))}`, [id]);
    if (!row) throw new Problem(404, "That isn't on the house wishlist anymore. It may have been taken off.");
    const adult = await isAdult(q);
    if (!adult && row.added_by !== person) throw new Problem(403, 'You can change only what you added. Ask an adult to change this one.');
    if (!adult && row.bought_on !== null) throw new Problem(403, 'This one is bought, so an adult takes it from here.');
    return { row, adult };
  };

  return {
    view: () => view(),

    async add(input: HouseWishInput): Promise<HouseWishlistView> {
      const label = clean(input.label, 200);
      if (!label) throw new Problem(400, 'Say what you want for the house');
      const adult = await isAdult(db);
      const values = [adult ? money(input.cents) : null, clean(input.store, 100), linkOf(input.link), clean(input.note, 500)];
      const count = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM house_wishes WHERE ${within('owner_id', await reachOf(db, person))}`))!.n;
      if (count >= MOST_ITEMS) throw new Problem(400, `The house wishlist holds up to ${MOST_ITEMS} things. Take some off first.`);
      await db.run('INSERT INTO house_wishes (owner_id, added_by, label, cents, store, link, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [adult ? person : await householdAdult(db, person), person, label, ...values, stamp(clock())]);
      return view();
    },

    /** Change a wish: only what is sent changes. `bought` and `item_id` (the thing it became) are for adults. */
    async change(id: number, input: HouseWishChange): Promise<HouseWishlistView> {
      const { row, adult } = await mayChange(db, id);
      if (!adult && (input.bought !== undefined || input.item_id !== undefined)) throw new Problem(403, 'An adult marks things bought.');
      const label = input.label === undefined ? row.label : clean(input.label, 200);
      if (!label) throw new Problem(400, 'Say what you want for the house');
      const cents = input.cents === undefined || !adult ? row.cents : money(input.cents);
      const store = input.store === undefined ? row.store : clean(input.store, 100);
      const link = input.link === undefined ? row.link : linkOf(input.link);
      const note = input.note === undefined ? row.note : clean(input.note, 500);
      let bought = input.bought === undefined ? row.bought_on : input.bought ? (row.bought_on ?? todayOf(clock)) : null;
      let item = input.bought === false ? null : row.item_id;
      if (input.item_id !== undefined) {
        if (input.item_id !== null && !(await db.get('SELECT 1 AS x FROM items WHERE id = ? AND owner_id = ?', [input.item_id, person]))) {
          throw new Problem(404, "That thing isn't here anymore");
        }
        item = input.item_id;
        if (item !== null) bought ??= todayOf(clock);
      }
      await db.run('UPDATE house_wishes SET label = ?, cents = ?, store = ?, link = ?, note = ?, bought_on = ?, item_id = ? WHERE id = ?',
        [label, cents, store, link, note, bought, item, id]);
      return view();
    },

    /** Take one off. It waits in the trash (server/src/trashRoutes.ts). The thing it became stays. */
    async remove(id: number): Promise<HouseWishlistView> {
      await mayChange(db, id);
      await db.run('DELETE FROM house_wishes WHERE id = ?', [id]);
      return view();
    },
  };
}
export type HouseWishlistTools = ReturnType<typeof houseWishlist>;
