/**
 * Wishlists: one for each person in the household, for gifts spotted in a store.
 *
 * An item has a name and, when known, a price, the store and the day its sale ends. A person is an adult who signs in or a
 * child without a sign-in. The shopping page's price tag sheet is the way in (a shelf tag read or typed), and a sale day
 * gets a reminder in the morning digest (reminders.ts) with the coupons.
 *
 * Who sees what: a wish for an adult who signs in is a gift idea, so it is never shown to that adult, in the list, the
 * reminders or anywhere else, and they cannot find or change it. That is the same rule as a gift on a holiday
 * (holidays.ts). An adult cannot put a wish on their own list for that reason. Wishes for a child are seen by every adult.
 * Kid and helper sign-ins do not reach wishlists (server/src/kinds.ts). An API key and the AI connector never include
 * them (apiReach.ts). The AI connector reaches them only when the person ticks "Wishlist" for that connection, and then it goes
 * through this file, so the same rule holds (connector.ts). A wish can also carry a link, a note, and the day it was got.
 * Nothing here is sent anywhere.
 */
import { atomic, type Db, type Queries } from './db.ts';
import { shown } from './displayName.ts';
import { reachOf, within } from './household.ts';
import { Problem } from './problem.ts';
import { addDays, clean, dayNumber, dayOrNull, stamp, todayOf, type Clock } from './small.ts';

const MOST_ITEMS = 300;
const MOST_CENTS = 100_000_000;

/** A sale's end day, and whether it has ended or ends within two days (the days the morning reminder covers). */
export type WishSale = { until: string; over: boolean; soon: boolean };
export type WishItem = { id: number; label: string; cents: number | null; store: string | null; sale: WishSale | null; link: string | null; note: string | null; got_on: string | null };
export type WishPerson = { key: string; user_id: number | null; member_id: number | null; name: string; items: WishItem[] };
export type WishlistView = { people: WishPerson[] };
export type WishInput = { user_id?: number | null; member_id?: number | null; label?: string | null; cents?: number | null; store?: string | null; sale_until?: string | null; link?: string | null; note?: string | null };
/** What can change on a wish. `got` marks it got today (true) or not got (false); a person is changed with user_id or member_id. */
export type WishChange = { label?: string | null; cents?: number | null; store?: string | null; sale_until?: string | null; link?: string | null; note?: string | null; got?: boolean; user_id?: number | null; member_id?: number | null };

type Row = { id: number; owner_id: number; for_user: number | null; for_member: number | null; label: string; cents: number | null; store: string | null; sale_until: string | null; link: string | null; note: string | null; got_on: string | null };

export function wishlist(db: Db, owner: number, clock: Clock = () => new Date()) {
  const today = () => todayOf(clock);

  const money = (cents: number | null | undefined): number | null => {
    if (cents === null || cents === undefined) return null;
    if (!Number.isInteger(cents) || cents < 0 || cents > MOST_CENTS) throw new Problem(400, 'A price is a number of cents, zero or more');
    return cents;
  };
  /** A web address that starts with http:// or https://, or nothing. */
  const linkOf = (given: string | null | undefined): string | null => {
    const text = clean(given, 500);
    if (!text) return null;
    let ok = false;
    try { const u = new URL(text); ok = u.protocol === 'http:' || u.protocol === 'https:'; } catch { ok = false; }
    if (!ok) throw new Problem(400, 'A link starts with http:// or https://');
    return text;
  };
  const saleOf = (until: string | null): WishSale | null => {
    if (!until) return null;
    const day = today();
    return { until, over: until < day, soon: until >= day && dayNumber(until) - dayNumber(day) <= 2 };
  };

  async function view(q: Queries = db): Promise<WishlistView> {
    const reach = await reachOf(q, owner);
    const adults = await q.all<{ id: number; name: string }>(`SELECT u.id, ${shown('u')} AS name FROM users u WHERE u.kind = 'adult' AND u.id != ? ORDER BY u.id`, [owner]);
    const kids = await q.all<{ id: number; name: string }>(`SELECT id, name FROM household_members WHERE (${within('owner_id', reach)} OR shared = 1) AND id NOT IN (SELECT member_id FROM care_people) ORDER BY name COLLATE NOCASE, id`);
    // Never the viewer's own: a wish for them is a gift they are not to see.
    const rows = await q.all<Row>(`SELECT * FROM wishlist_items WHERE ${within('owner_id', reach)} AND (for_user IS NULL OR for_user != ?) ORDER BY id`, [owner]);
    const item = (r: Row): WishItem => ({ id: r.id, label: r.label, cents: r.cents, store: r.store, sale: saleOf(r.sale_until), link: r.link, note: r.note, got_on: r.got_on });
    return {
      people: [
        ...adults.map((a) => ({ key: `u${a.id}`, user_id: a.id, member_id: null, name: a.name, items: rows.filter((r) => r.for_user === a.id).map(item) })),
        ...kids.map((k) => ({ key: `m${k.id}`, user_id: null, member_id: k.id, name: k.name, items: rows.filter((r) => r.for_member === k.id).map(item) })),
      ],
    };
  }

  /** One wish, as long as it is in reach and not one for the viewer. Anything else is "not found", so a hidden gift is not even confirmed. */
  const mineRow = async (q: Queries, id: number): Promise<Row> => {
    const row = await q.get<Row>(`SELECT * FROM wishlist_items WHERE id = ? AND ${within('owner_id', await reachOf(q, owner))} AND (for_user IS NULL OR for_user != ?)`, [id, owner]);
    if (!row) throw new Problem(404, "That isn't on the wishlist anymore. It may have been taken off.");
    return row;
  };

  /** Who a wish is for: an adult who signs in (never the viewer) or a child without a sign-in. Throws when there is no such person. */
  const whoFor = async (tx: Queries, input: { user_id?: number | null; member_id?: number | null }): Promise<{ forUser: number | null; forMember: number | null }> => {
    if ((input.user_id ?? null) !== null && (input.member_id ?? null) !== null) throw new Problem(400, 'Choose one person');
    if ((input.user_id ?? null) === null && (input.member_id ?? null) === null) throw new Problem(400, 'Choose who it is for');
    if (input.user_id != null) {
      if (input.user_id === owner) throw new Problem(400, "A gift for you stays hidden from you, so it can't go on your own list. Ask someone else to add it.");
      if (!(await tx.get("SELECT 1 AS x FROM users WHERE id = ? AND kind = 'adult'", [input.user_id]))) throw new Problem(404, "That person isn't in your household");
      return { forUser: input.user_id, forMember: null };
    }
    const reach = await reachOf(tx, owner);
    if (!(await tx.get(`SELECT 1 AS x FROM household_members WHERE id = ? AND (${within('owner_id', reach)} OR shared = 1) AND id NOT IN (SELECT member_id FROM care_people)`, [input.member_id!]))) throw new Problem(404, "That person isn't in your household");
    return { forUser: null, forMember: input.member_id! };
  };

  /** Put something on one person's wishlist, and say which wish it made. */
  const put = async (input: WishInput): Promise<{ id: number; view: WishlistView }> => {
    const label = clean(input.label, 200);
    if (!label) throw new Problem(400, 'Say what the gift is');
    if ((input.user_id ?? null) !== null && (input.member_id ?? null) !== null) throw new Problem(400, 'Choose one person');
    if ((input.user_id ?? null) === null && (input.member_id ?? null) === null) throw new Problem(400, 'Choose who it is for');
    const cents = money(input.cents);
    const link = linkOf(input.link);
    const note = clean(input.note, 500);
    const sale = dayOrNull(clean(input.sale_until, 10));
    const store = clean(input.store, 100);
    return atomic(db, async (tx) => {
      const reach = await reachOf(tx, owner);
      const { forUser, forMember } = await whoFor(tx, input);
      const count = (await tx.get<{ n: number }>(`SELECT COUNT(*) AS n FROM wishlist_items WHERE ${within('owner_id', reach)}`))!.n;
      if (count >= MOST_ITEMS) throw new Problem(400, `The wishlists hold up to ${MOST_ITEMS} things. Take some off first.`);
      const made = await tx.run('INSERT INTO wishlist_items (owner_id, for_user, for_member, label, cents, store, sale_until, link, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [owner, forUser, forMember, label, cents, store, sale, link, note, stamp(clock())]);
      return { id: made.lastId, view: await view(tx) };
    });
  };

  return {
    view: () => view(),

    /** Put something on one person's wishlist. */
    add: async (input: WishInput): Promise<WishlistView> => (await put(input)).view,
    put,

    /** Change what is known about a wish: only what is sent changes. A price, store, sale day, link or note can be cleared with null. */
    async change(id: number, input: WishChange): Promise<WishlistView> {
      const old = await mineRow(db, id);
      const label = input.label === undefined ? old.label : clean(input.label, 200);
      if (!label) throw new Problem(400, 'Say what the gift is');
      const cents = input.cents === undefined ? old.cents : money(input.cents);
      const store = input.store === undefined ? old.store : clean(input.store, 100);
      const sale = input.sale_until === undefined ? old.sale_until : dayOrNull(clean(input.sale_until, 10));
      const link = input.link === undefined ? old.link : linkOf(input.link);
      const note = input.note === undefined ? old.note : clean(input.note, 500);
      const gotOn = input.got === undefined ? old.got_on : input.got ? (old.got_on ?? today()) : null;
      let forUser = old.for_user;
      let forMember = old.for_member;
      if (input.user_id !== undefined || input.member_id !== undefined) ({ forUser, forMember } = await whoFor(db, input));
      await db.run('UPDATE wishlist_items SET label = ?, cents = ?, store = ?, sale_until = ?, link = ?, note = ?, got_on = ?, for_user = ?, for_member = ? WHERE id = ?',
        [label, cents, store, sale, link, note, gotOn, forUser, forMember, id]);
      return view();
    },

    /** Take one off the wishlist. */
    async remove(id: number): Promise<WishlistView> {
      await mineRow(db, id);
      await db.run('DELETE FROM wishlist_items WHERE id = ?', [id]);
      return view();
    },

    /** The wishes whose sale ends today or within `days` days, for the morning reminder. Never one for the viewer. */
    async saleEnding(day: string, days: number): Promise<{ id: number; label: string; store: string | null; until: string; who: string }[]> {
      const reach = await reachOf(db, owner);
      const rows = await db.all<{ id: number; label: string; store: string | null; sale_until: string; who: string }>(
        `SELECT w.id, w.label, w.store, w.sale_until, COALESCE(m.name, ${shown('u')}) AS who FROM wishlist_items w
         LEFT JOIN household_members m ON m.id = w.for_member LEFT JOIN users u ON u.id = w.for_user
         WHERE ${within('w.owner_id', reach)} AND (w.for_user IS NULL OR w.for_user != ?) AND w.got_on IS NULL AND w.sale_until IS NOT NULL AND w.sale_until >= ? AND w.sale_until <= ? ORDER BY w.sale_until, w.id`,
        [owner, day, addDays(day, days)]);
      return rows.map((r) => ({ id: r.id, label: r.label, store: r.store, until: r.sale_until, who: r.who }));
    },
  };
}
export type WishlistTools = ReturnType<typeof wishlist>;
