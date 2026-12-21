/**
 * Done shopping at a store: the part of the grocery list that was got there becomes spending.
 *
 * A trip is one visit to one store. Its lines are the things on the list that are in the buggy and go to that store
 * (shopping.ts decides where each goes). The person says what the receipt came to; the estimate from the prices on
 * the lines is filled in for them. That total becomes one spending entry (in the month's grocery category, when
 * there is one), or several when the receipt is split: the split is suggested from what each line belongs to (the
 * week's menu, a project's supplies, the household) and the person changes the amounts. A part that belongs to a
 * project is a paid cost on that project (projects.ts), so it is counted there and in the budget's Projects line.
 *
 * The receipt can be a photo, read on the device (receipt.ts finds the lines; the person checks them). What a line saved is kept apart
 * from what was paid (prices.saved_cents), the receipt's photo, made small on the device, stays with the trip (trip_receipts) and so with
 * the spending entry, and the lines are tied to the trip so a later, cheaper price can say what to ask the store for (shopping.ts drops).
 *
 * The trip is kept (shopping_trips) so that a charge the bank brings in later for the same store and amount, on a
 * close day, is recognized as it and not counted again (money.ts). The lines that were got are then taken off the
 * list; their prices stay, with the store, as price history.
 *
 * Money is whole cents.
 */
import { atomic, type Db } from './db.ts';
import { kitchen } from './kitchen.ts';
import { keepsFor } from './keepTimes.ts';
import { reachOf, within } from './household.ts';
import { Problem } from './problem.ts';
import { projects } from './projects.ts';
import { shopping, sizeOf, TRIP_BUDGET, TRIP_TREAT } from './shopping.ts';
import { bringNextTripBack } from './nextTrip.ts';
import { MAX_THING_PHOTO } from './inventory.ts';
import { readReceipt, tieCounts, tieToList, type Receipt, type Tie } from './receipt.ts';
import { addDays, clean, dayOrNull, labelKey, pictureType, stamp, todayOf, type Clock } from './small.ts';
import * as units from './units.ts';

export type Belongs = 'menu' | 'project' | 'household' | 'groceries' | 'outside';
export type TripLine = { id: number; label: string; cents: number | null; /** What was saved on it; the full price is the two together. */ saved_cents: number; assumed: boolean;
  /** At checkout: already in the pantry, going in (`adds` says how much), or skipped: no pantry food for it, or a food that is never bought. */
  pantry: 'in' | 'will' | 'not_food' | 'never_buy'; adds: string; /** The SNAP tag, while SNAP tags are on; null when not sure or off. */ snap: 'yes' | 'no' | null; belongs: Belongs; project_id: number | null; project: string | null;
  /** How many the list asks for, when it asks for a count ("2 cans"): for checking the receipt. Null for a weight, a volume or no amount. */
  count: number | null;
  /** Kept out of the grocery budget (shopping.ts). */
  off_budget: boolean };
export type TripPart = { key: string; label: string; cents: number; lines: number; category_id: number | null; project_id: number | null };
export type TripPlan = {
  currency: string;
  /** The store, as the list spells it; null for lines with no store. */
  store: string | null;
  day: string;
  lines: TripLine[];
  /** What the lines come to (prices paid, and last prices standing in). */
  estimate_cents: number;
  /** What the lines saved, in all. */
  saved_cents: number;
  /** With SNAP tags on: what the lines tagged SNAP come to, and the rest. Null while they are off. */
  snap: { snap_cents: number; other_cents: number } | null;
  /** Lines in the buggy with no price at all. */
  unpriced: number;
  /** What the lines kept out of the grocery budget come to, with their tax. */
  outside_cents: number;
  /**
   * The checkout check: lines still on the list, not in the buggy, that go to this store, then those with no store yet
   * (they could be got anywhere). Shown before the trip is written down, so nothing is left behind by mistake.
   */
  left: { id: number; label: string; amount: string; store: string | null }[];
  /** The suggested split of the receipt. One part when everything belongs together. */
  parts: TripPart[];
  /** What a part can go in. */
  categories: { id: number; name: string }[];
  projects: { id: number; name: string }[];
};
export type TripInput = {
  store?: string | null;
  /** The store the lines are listed under, when that is not `store`: lines with no store yet (null or empty), done at the store named. */
  from?: string | null;
  total_cents?: number | null;
  /** What the receipt saved in all (the lines' savings and any not tied to a line). Left out: what the lines saved. */
  saved_cents?: number | null;
  /** The receipt's photo, already made small, to keep with the spending. */
  photo?: Uint8Array | null;
  day?: string | null;
  /** Left out: the whole receipt is one entry. Otherwise the amounts must add up to the total. */
  parts?: { label?: string | null; cents?: number | null; category_id?: number | null; project_id?: number | null; /** This part is what was kept out of the budget. */ outside?: boolean }[];
  /** Checkout: put what is in the buggy and not in the pantry yet into the pantry, as the trip ends. */
  away?: boolean;
  /** What really came home for a line, as typed ("2 lb"), when it is not what the list says. */
  amounts?: { id: number; amount?: string | null }[];
};
/**
 * The card shown after Done at the store, kept with the trip: what was spent against the trip budget, what was saved,
 * what went into the pantry, and what was not found. It shows until dismissed or until the next day.
 */
export type TripCard = {
  id: number; store: string; day: string; currency: string;
  total_cents: number; saved_cents: number;
  /** The trip budget as it was when the trip ended, and what was left of it (negative when over); null when none was set. */
  budget_cents: number | null; left_cents: number | null;
  /** With SNAP tags on when the trip ended: the lines tagged SNAP, and the rest of the receipt. */
  snap?: { snap_cents: number; other_cents: number } | null;
  treat_cents: number | null; treat_spent_cents: number | null;
  put_away: string[];
  /** How many of those checkout put in (the rest were ticked off with "put away" earlier), and what it skipped. */
  moved: number;
  skipped: { label: string; why: 'not_food' | 'never_buy' }[];
  /**
   * What went into the pantry, each with a use-by day. A saved day also goes on the pantry (kitchen.ts datePutAway).
   * `suggested_on` is a rough day for food that rarely has one printed (keepTimes.ts), only while none is saved.
   */
  items: TripItem[];
  /** Lines on the list for this store (or any) that were not ticked off, and are still on it. */
  not_found: { id: number; label: string }[];
  /** Whether the not-found lines were marked to look for next time. */
  kept: boolean;
  /** What came onto the list from the next-trip list when the trip was done (nextTrip.ts). */
  next_trip: string[];
  receipt: boolean;
};
export type TripItem = { id: number; label: string; use_by: string | null; suggested_on: string | null; in_pantry: boolean };
type KeptCard = Omit<TripCard, 'id' | 'store' | 'day' | 'total_cents' | 'saved_cents' | 'receipt' | 'not_found' | 'items' | 'moved' | 'skipped'> & { moved?: number; skipped?: { label: string; why: 'not_food' | 'never_buy' }[] } & { not_found: { id: number; label: string }[] };
export type TripDone = { id: number; store: string; day: string; total_cents: number; estimate_cents: number | null; saved_cents: number; entries: number; got: number; receipt: boolean; card: boolean; moved: number; skipped: { label: string; why: 'not_food' | 'never_buy' }[] };

const MOST = 100_000_000_00;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HOUSEHOLD_AISLE = /household|cleaning|paper|laundry|pet|health|beauty|toiletr|personal|baby|pharmacy/i;

type CardRow = { id: number; store: string; day: string; total_cents: number; saved_cents: number; card: string; receipt: number };
const CARD_SQL = `SELECT t.id, t.store, t.day, t.total_cents, t.saved_cents, t.card, EXISTS (SELECT 1 FROM trip_receipts r WHERE r.trip_id = t.id) AS receipt FROM shopping_trips t`;

export function trips(db: Db, owner: number, clock: Clock = () => new Date()) {
  const today = () => todayOf(clock);
  const SEEN = `SELECT c.id, c.name FROM money_categories c WHERE c.owner_id = ? OR EXISTS (SELECT 1 FROM money_shares s WHERE s.category_id = c.id AND s.user_id = ?)`;

  /** The card as kept, less any not-found line that is gone from the list since (bought or taken off). */
  async function cardFrom(row: CardRow | undefined): Promise<TripCard | null> {
    if (!row) return null;
    const kept = JSON.parse(row.card) as KeptCard;
    let left = kept.not_found;
    if (left.length > 0) {
      const still = new Set((await db.all<{ id: number }>(`SELECT id FROM grocery WHERE ${within('owner_id', await reachOf(db, owner))} AND done = 0`)).map((g) => g.id));
      left = left.filter((g) => still.has(g.id));
    }
    const reach = await reachOf(db, owner);
    const items = (await db.all<{ id: number; label: string; use_by: string | null; in_pantry: number }>(
      `SELECT i.id, i.label, i.use_by,
         CASE WHEN i.ingredient_id IS NOT NULL AND EXISTS (SELECT 1 FROM pantry p WHERE ${within('p.owner_id', reach)} AND p.ingredient_id = i.ingredient_id) THEN 1 ELSE 0 END AS in_pantry
       FROM trip_items i WHERE i.trip_id = ? AND i.owner_id = ? ORDER BY i.id`, [row.id, owner])).map((r) => {
      const keeps = r.use_by ? null : keepsFor(r.label);
      return { id: r.id, label: r.label, use_by: r.use_by, suggested_on: keeps === null ? null : addDays(row.day, keeps), in_pantry: r.in_pantry === 1 };
    });
    return { id: row.id, store: row.store, day: row.day, total_cents: row.total_cents, saved_cents: row.saved_cents, receipt: Boolean(row.receipt), moved: 0, skipped: [], ...kept, next_trip: kept.next_trip ?? [], not_found: left, items };
  }

  /** What the lines tagged SNAP come to, and what is left of the total. */
  const splitOf = (lines: TripLine[], total: number) => {
    const snap = Math.min(total, lines.reduce((n, l) => n + (l.snap === 'yes' ? l.cents ?? 0 : 0), 0));
    return { snap_cents: snap, other_cents: total - snap };
  };

  async function plan(store: string | null): Promise<TripPlan> {
    const shop = await shopping(db, owner, clock).summary();
    const want = (clean(store, 100) ?? '').toLowerCase();
    const reach = await reachOf(db, owner);
    const rows = await db.all<{ id: number; label: string; from_plan: number; aisle: string | null; quantity: number | null; unit: string | null }>(
      `SELECT g.id, g.label, g.from_plan, i.aisle, g.quantity, g.unit FROM grocery g LEFT JOIN ingredients i ON i.id = g.ingredient_id WHERE ${within('g.owner_id', reach)} AND g.done = 1 ORDER BY g.id`);
    const supplies = await db.all<{ label: string; project_id: number; project: string }>(
      `SELECT l.label, p.id AS project_id, p.name AS project FROM project_items l JOIN projects p ON p.id = l.project_id
       WHERE p.owner_id = ? AND l.used_on IS NULL AND p.status IN ('idea', 'planned', 'active', 'paused') ORDER BY p.id, l.id`, [owner]);
    const lines: TripLine[] = [];
    const checkout = await kitchen(db, owner, clock).checkoutLines(db, rows.map((r) => r.id));
    for (const r of rows) {
      const l = shop.lines.find((x) => x.id === r.id);
      if (!l || (l.store ?? '').toLowerCase() !== want) continue;
      const a = labelKey(r.label);
      const supply = r.from_plan ? undefined : supplies.find((s) => { const b = labelKey(s.label); return b.length >= 3 && (a === b || a.includes(b) || b.includes(a)); });
      const belongs: Belongs = l.off_budget ? 'outside' : r.from_plan ? 'menu' : supply ? 'project' : r.aisle && HOUSEHOLD_AISLE.test(r.aisle) ? 'household' : 'groceries';
      // A count is a plain number ("2 onions") or a package of its own ("2 cans"), not a weight or a volume.
      const kindIs = units.kindOf(r.unit);
      const count = r.quantity !== null && Number.isInteger(r.quantity) && r.quantity >= 1 && (kindIs === 'count' || kindIs.startsWith('own:')) ? r.quantity : null;
      lines.push({ id: r.id, label: r.label, cents: l.price_cents, saved_cents: l.saved_cents, assumed: l.assumed, pantry: checkout.get(r.id)?.pantry ?? 'not_food', adds: checkout.get(r.id)?.adds ?? '', snap: l.snap, belongs, project_id: supply?.project_id ?? null, project: supply?.project ?? null, count, off_budget: l.off_budget });
    }
    // What is kept out of the budget, with the tax on the taxable part, as the buggy's total counts it.
    const outside = lines.filter((l) => l.off_budget).reduce((n, l) => n + (l.cents ?? 0) + (shop.lines.find((x) => x.id === l.id)?.taxable ? Math.round((l.cents ?? 0) * shop.trip.tax_bp / 10000) : 0), 0);
    // The checkout check: still to get here, then with no store yet.
    const open = await db.all<{ id: number; label: string; quantity: number | null; unit: string | null }>(`SELECT id, label, quantity, unit FROM grocery WHERE ${within('owner_id', reach)} AND done = 0 ORDER BY id`);
    const left: TripPlan['left'] = [];
    for (const g of open) {
      const at = shop.lines.find((x) => x.id === g.id)?.store ?? null;
      if ((at ?? '').toLowerCase() === want) left.push({ id: g.id, label: g.label, amount: units.amount(g.quantity, g.unit), store: at });
    }
    if (want !== '') for (const g of open) if (!(shop.lines.find((x) => x.id === g.id)?.store)) left.push({ id: g.id, label: g.label, amount: units.amount(g.quantity, g.unit), store: null });
    const categories = await db.all<{ id: number; name: string }>(`${SEEN} ORDER BY c.owner_id = ? DESC, c.sort_order, c.id`, [owner, owner, owner]);
    const groceries = shop.grocery_budget?.category_id ?? null;
    const household = categories.find((c) => /household|house|home/i.test(c.name))?.id ?? null;

    const groups = new Map<string, TripPart>();
    const add = (key: string, label: string, category_id: number | null, project_id: number | null, cents: number) => {
      const part = groups.get(key) ?? groups.set(key, { key, label, cents: 0, lines: 0, category_id, project_id }).get(key)!;
      part.cents += cents;
      part.lines += 1;
    };
    for (const l of lines) {
      if (l.belongs === 'outside') add('outside', 'Kept out of the budget', household, null, l.cents ?? 0);
      else if (l.belongs === 'project') add(`project:${l.project_id}`, `${l.project} supplies`, null, l.project_id, l.cents ?? 0);
      else if (l.belongs === 'household') add('household', 'Household', household, null, l.cents ?? 0);
      else if (l.belongs === 'menu') add('menu', "The week's meals", groceries, null, l.cents ?? 0);
      else add('groceries', 'Groceries', groceries, null, l.cents ?? 0);
    }
    const order = (p: TripPart) => (p.key === 'menu' ? 0 : p.key === 'groceries' ? 1 : p.key === 'household' ? 2 : p.key === 'outside' ? 4 : 3);
    const parts = [...groups.values()].sort((a, b) => order(a) - order(b));
    return {
      currency: shop.currency, store: store ? clean(store, 100) : null, day: today(), lines,
      estimate_cents: lines.reduce((n, l) => n + (l.cents ?? 0), 0), saved_cents: lines.reduce((n, l) => n + l.saved_cents, 0),
      snap: shop.snap_on ? splitOf(lines, lines.reduce((n, l) => n + (l.cents ?? 0), 0)) : null, unpriced: lines.filter((l) => l.cents === null).length,
      outside_cents: outside, left,
      parts, categories, projects: await db.all<{ id: number; name: string }>(
        `SELECT id, name FROM projects WHERE owner_id = ? AND status IN ('idea', 'planned', 'active', 'paused') ORDER BY name COLLATE NOCASE`, [owner]),
    };
  }

  return {
    /** What done shopping at this store would do: its lines, their estimate, and how the receipt might be split. */
    plan,

    /** The photo of a trip's receipt, or null when it has none. */
    async receipt(tripId: number): Promise<{ type: string; bytes: Uint8Array } | null> {
      if (!(await db.get('SELECT 1 AS x FROM shopping_trips WHERE id = ? AND owner_id = ?', [tripId, owner]))) throw new Problem(404, "That shopping trip isn't here anymore. It may have been deleted.");
      return (await db.get<{ type: string; bytes: Uint8Array }>('SELECT type, bytes FROM trip_receipts WHERE trip_id = ? AND owner_id = ?', [tripId, owner])) ?? null;
    },

    /** One trip's card, or null (when the trip is not yours, or has none). */
    async card(tripId: number): Promise<TripCard | null> {
      return cardFrom(await db.get<CardRow>(`${CARD_SQL} WHERE t.id = ? AND t.owner_id = ? AND t.card IS NOT NULL`, [tripId, owner]));
    },

    /** The card to show on Home and Groceries: the newest trip's, from today, not dismissed. One question when there is none. */
    async cardNow(): Promise<TripCard | null> {
      return cardFrom(await db.get<CardRow>(`${CARD_SQL} WHERE t.owner_id = ? AND t.card IS NOT NULL AND t.card_off = 0 AND t.card_day = ? ORDER BY t.id DESC LIMIT 1`, [owner, today()]));
    },

    async dismissCard(tripId: number): Promise<void> {
      if (!(await db.get('SELECT 1 AS x FROM shopping_trips WHERE id = ? AND owner_id = ?', [tripId, owner]))) throw new Problem(404, "That shopping trip isn't here anymore. It may have been deleted.");
      await db.run('UPDATE shopping_trips SET card_off = 1 WHERE id = ? AND owner_id = ?', [tripId, owner]);
    },

    /** Keep what was not found for next time: each line still on the list gets a note saying where it was not found. The lines stay on the list. */
    async keepNotFound(tripId: number): Promise<TripCard> {
      const card = await this.card(tripId);
      if (!card) throw new Problem(404, "That shopping trip isn't here anymore. It may have been deleted.");
      const [, m, d] = card.day.split('-');
      const note = `Not found at ${card.store}, ${MONTHS[Number(m) - 1]} ${Number(d)}`;
      await atomic(db, async (tx) => {
        const reach = await reachOf(tx, owner);
        for (const g of card.not_found) {
          await tx.run(`UPDATE grocery SET note = CASE WHEN note IS NULL OR note = '' THEN ? WHEN note LIKE 'Not found at %' THEN ? ELSE note || '. ' || ? END WHERE id = ? AND ${within('owner_id', reach)} AND done = 0`, [note, note, note, g.id]);
        }
        const row = await tx.get<{ card: string }>('SELECT card FROM shopping_trips WHERE id = ? AND owner_id = ?', [tripId, owner]);
        await tx.run('UPDATE shopping_trips SET card = ? WHERE id = ? AND owner_id = ?', [JSON.stringify({ ...JSON.parse(row!.card), kept: true }), tripId, owner]);
      });
      return (await this.card(tripId))!;
    },

    /** Saves use-by days on what a trip put in the pantry (null clears one). Each day goes on the pantry's row for that food too. */
    async saveUseBy(tripId: number, dates: { id: number; use_by: string | null }[]): Promise<TripCard> {
      if (!Array.isArray(dates)) throw new Problem(400, 'Say which use-by days to save');
      const asked = dates.map((d) => {
        if (!d || !Number.isInteger(d.id)) throw new Problem(400, 'Say which line');
        if (d.use_by !== null && dayOrNull(d.use_by) === null) throw new Problem(400, 'A use-by day should be a date, like 2026-12-09');
        return { id: d.id, use_by: d.use_by === null ? null : dayOrNull(d.use_by) };
      });
      const food = kitchen(db, owner, clock);
      await atomic(db, async (tx) => {
        if (!(await tx.get('SELECT 1 AS x FROM shopping_trips WHERE id = ? AND owner_id = ? AND card IS NOT NULL', [tripId, owner]))) throw new Problem(404, "That shopping trip isn't here anymore. It may have been deleted.");
        for (const d of asked) {
          const item = await tx.get<{ id: number; ingredient_id: number | null; use_by: string | null }>('SELECT id, ingredient_id, use_by FROM trip_items WHERE id = ? AND trip_id = ? AND owner_id = ?', [d.id, tripId, owner]);
          if (!item) throw new Problem(404, "That line isn't on this card anymore.");
          if (item.use_by === d.use_by) continue;
          await tx.run('UPDATE trip_items SET use_by = ? WHERE id = ?', [d.use_by, item.id]);
          if (item.ingredient_id !== null) await food.datePutAway(tx, item.ingredient_id, d.use_by, item.use_by);
        }
      });
      return (await this.card(tripId))!;
    },

    /** Add the receipt photo to a trip that has none (already made small on the device). */
    async addReceipt(tripId: number, photo: Uint8Array | null): Promise<TripCard> {
      if (!(await db.get('SELECT 1 AS x FROM shopping_trips WHERE id = ? AND owner_id = ?', [tripId, owner]))) throw new Problem(404, "That shopping trip isn't here anymore. It may have been deleted.");
      if (!photo || photo.length > MAX_THING_PHOTO || pictureType(photo) === null) throw new Problem(400, "That isn't a picture Life Is can keep (JPEG, PNG or WebP), or it is too large");
      if (await db.get('SELECT 1 AS x FROM trip_receipts WHERE trip_id = ?', [tripId])) throw new Problem(400, 'This trip has a receipt photo already.');
      await db.run('INSERT INTO trip_receipts (trip_id, owner_id, type, bytes, created_at) VALUES (?, ?, ?, ?, ?)', [tripId, owner, pictureType(photo)!, photo, stamp(clock())]);
      return (await this.card(tripId))!;
    },

    /** A receipt read from a photo's words: what it says, and which line in the buggy for this store each thing on it is. Nothing is changed. */
    async readReceipt(text: string, from: string | null): Promise<{ receipt: Receipt; ties: Tie[]; lines: TripLine[] }> {
      const receipt = readReceipt(text);
      const mine = await plan(from);
      return { receipt, ties: tieCounts(receipt.items, mine.lines, tieToList(receipt.items, mine.lines)), lines: mine.lines };
    },

    /**
     * Done at a store. Writes the receipt as spending (one entry, or one for each part), keeps the trip so a later bank
     * charge for it is not counted again, puts the store on the prices paid, and takes the lines that were got off the list.
     */
    async finish(input: TripInput): Promise<TripDone> {
      const store = clean(input.store, 100);
      if (!store) throw new Problem(400, 'Say which store it was');
      const total = input.total_cents;
      if (typeof total !== 'number' || !Number.isInteger(total) || total < 0 || total > MOST) throw new Problem(422, 'The receipt total should be an amount of money, not below zero');
      const day = dayOrNull(input.day) ?? today();
      const mine = await plan(input.from !== undefined ? input.from : store);
      const given = input.parts && input.parts.length > 0 ? input.parts : null;
      const parts = (given ?? [{ label: null, cents: total, category_id: mine.categories.find((c) => /grocer/i.test(c.name))?.id ?? null, project_id: null }]).map((p) => {
        const cents = p.cents;
        if (typeof cents !== 'number' || !Number.isInteger(cents) || cents < 0 || cents > MOST) throw new Problem(422, 'Each part should be an amount of money, not below zero');
        return { label: clean(p.label, 100), cents, category_id: p.category_id ?? null, project_id: p.project_id ?? null };
      });
      const saved = input.saved_cents ?? mine.lines.reduce((n, l) => n + l.saved_cents, 0);
      if (!Number.isInteger(saved) || saved < 0 || saved > MOST) throw new Problem(422, 'What the receipt saved should be an amount of money, not below zero');
      if (input.photo && (input.photo.length > MAX_THING_PHOTO || pictureType(input.photo) === null)) throw new Problem(400, "That isn't a picture Life Is can keep (JPEG, PNG or WebP), or it is too large");
      const added = parts.reduce((n, p) => n + p.cents, 0);
      const shop = await shopping(db, owner, clock).summary();
      if (added !== total) throw new Problem(400, `The parts add up to ${(added / 100).toFixed(2)}, and the receipt total is ${(total / 100).toFixed(2)}. They should match.`);
      return atomic(db, async (tx) => {
        // The stores are the household's: a store any adult has is the one used.
        const reach = await reachOf(tx, owner);
        const known = await tx.get<{ name: string }>(`SELECT name FROM stores WHERE ${within('owner_id', reach)} AND name = ? COLLATE NOCASE ORDER BY owner_id = ? DESC, id LIMIT 1`, [store, owner]);
        if (!known) await tx.run('INSERT OR IGNORE INTO stores (owner_id, name, created_at) VALUES (?, ?, ?)', [owner, store, stamp(clock())]);
        const name = known?.name ?? store;
        // What was kept out of the grocery budget, never more than the receipt: the pay period counts the rest.
        // Split up, it is the amount the person gave that part (a line may have had no price); otherwise the lines' prices.
        const outside = given ? given.reduce((n, p) => n + (p.outside === true ? p.cents ?? 0 : 0), 0) : Math.min(total, mine.outside_cents);
        const made = await tx.run('INSERT INTO shopping_trips (owner_id, store, day, estimate_cents, total_cents, saved_cents, created_at, outside_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [owner, name, day, mine.lines.length > 0 ? mine.estimate_cents : null, total, saved, stamp(clock()), outside]);
        const tripId = made.lastId;
        if (input.photo) await tx.run('INSERT INTO trip_receipts (trip_id, owner_id, type, bytes, created_at) VALUES (?, ?, ?, ?, ?)', [tripId, owner, pictureType(input.photo)!, input.photo, stamp(clock())]);
        const kept = parts.length > 1 ? parts.filter((p) => p.cents > 0) : parts;
        let entries = 0;
        for (const p of kept) {
          if (p.project_id !== null) {
            const project = await tx.get<{ name: string }>('SELECT name FROM projects WHERE id = ? AND owner_id = ?', [p.project_id, owner]);
            if (!project) throw new Problem(404, "That project isn't here anymore. It may have been deleted.");
            await projects(db, owner, clock).spend(p.project_id, { label: `${name}: ${p.label ?? `${project.name} supplies`}`, cents: p.cents, day, trip: tripId }, tx);
          } else {
            if (p.category_id !== null && !(await tx.get(`SELECT 1 AS x FROM (${SEEN}) WHERE id = ?`, [owner, owner, p.category_id]))) throw new Problem(404, "That category isn't here anymore. It may have been deleted.");
            await tx.run('INSERT INTO money_entries (owner_id, category_id, label, cents, day, note, created_at, trip_id) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)',
              [owner, p.category_id, kept.length > 1 ? `${name}: ${p.label ?? 'Other'}` : `Groceries at ${name}`, p.cents, day, stamp(clock()), tripId]);
          }
          entries += 1;
        }
        const ids = mine.lines.map((l) => l.id);
        // Checkout: what is in the buggy and not in the pantry yet goes in now, by the same rule as ticking a line off.
        let moved = 0;
        let skipped: { label: string; why: 'not_food' | 'never_buy' }[] = [];
        if (input.away) {
          const said = new Map((input.amounts ?? []).map((a) => [a.id, sizeOf(a.amount)]));
          const done = await kitchen(db, owner, clock).putAwayLines(tx, mine.lines.filter((l) => l.pantry !== 'in').map((l) => ({ id: l.id, bought: said.get(l.id) ?? null })));
          moved = done.moved.length;
          skipped = done.skipped.map((x) => ({ label: x.label, why: x.why }));
        }
        // The card: what went into the pantry (marked on the line when it was ticked off), and what was left unticked for this store or any.
        const wentIn = ids.length > 0
          ? await tx.all<{ label: string; ingredient_id: number | null }>(`SELECT label, ingredient_id FROM grocery WHERE ${within('owner_id', reach)} AND put_away = 1 AND id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ids) : [];
        const putAway = wentIn.map((r) => r.label);
        // Kept one by one, since the lines leave the list below, so the card can take a use-by day for each.
        for (const r of wentIn) await tx.run('INSERT INTO trip_items (trip_id, owner_id, ingredient_id, label, use_by, created_at) VALUES (?, ?, ?, ?, NULL, ?)', [tripId, owner, r.ingredient_id, r.label, stamp(clock())]);
        const want = name.toLowerCase();
        const open = await tx.all<{ id: number; label: string }>(`SELECT id, label FROM grocery WHERE ${within('owner_id', reach)} AND done = 0 ORDER BY id`);
        const notFound = open.filter((g) => { const at = (shop.lines.find((l) => l.id === g.id)?.store ?? '').toLowerCase(); return at === '' || at === want; });
        const t = shop.trip;
        const card: KeptCard = {
          currency: shop.currency, snap: shop.snap_on ? splitOf(mine.lines, total) : null, budget_cents: t.budget_cents, left_cents: t.budget_cents === null ? null : t.budget_cents - (total - outside),
          treat_cents: t.treat_cents, treat_spent_cents: t.treat_cents === null ? null : t.treat_spent_cents, put_away: putAway, moved, skipped, not_found: notFound, kept: false, next_trip: [],
        };
        await tx.run('UPDATE shopping_trips SET card = ?, card_day = ?, card_off = 0 WHERE id = ?', [JSON.stringify(card), today(), tripId]);
        if (ids.length > 0) {
          const marks = ids.map(() => '?').join(',');
          await tx.run(`UPDATE prices SET store = ?, trip_id = ?, day = ? WHERE ${within('owner_id', reach)} AND grocery_id IN (${marks})`, [name, tripId, day, ...ids]);
          await tx.run(`DELETE FROM grocery WHERE ${within('owner_id', reach)} AND id IN (${marks})`, ids);
        }
        // The budget was for this trip: once nothing is left in the buggy, it goes (a trip to a second store keeps it until the last).
        if (!(await tx.get(`SELECT 1 AS x FROM grocery WHERE ${within('owner_id', reach)} AND done = 1`))) {
          await tx.run('DELETE FROM user_settings WHERE user_id = ? AND key IN (?, ?)', [owner, TRIP_BUDGET, TRIP_TREAT]);
          // And what was kept for the next trip joins the list: this trip is done.
          const joined = await bringNextTripBack(tx, owner, stamp(clock()));
          if (joined.length > 0) await tx.run('UPDATE shopping_trips SET card = ? WHERE id = ?', [JSON.stringify({ ...card, next_trip: joined }), tripId]);
        }
        return { id: tripId, store: name, day, total_cents: total, estimate_cents: mine.lines.length > 0 ? mine.estimate_cents : null, saved_cents: saved, entries, got: ids.length, receipt: Boolean(input.photo), card: true, moved, skipped };
      });
    },
  };
}
export type TripTools = ReturnType<typeof trips>;
