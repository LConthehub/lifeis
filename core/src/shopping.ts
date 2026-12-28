/**
 * Shopping: what things cost, the total as the cart fills, and coupons.
 *
 * This sits beside the grocery list (kitchen.ts) and changes nothing in it. As you shop, a line on the list can
 * be given the price you paid. That does two jobs: it counts towards today's total, and it is kept as a
 * price for that ingredient, with the store and the day, so next time the list can say what it cost last
 * time and guess the trip before you start.
 *
 * A price is what you paid, in whole cents, so adding up never drifts. With it goes the size you bought: the
 * amount on the list ("2 lb chicken thighs"), or, when the list only says "coffee", the size on the packet
 * ("30 oz"). Sizes are what let two stores, or a small bag and a big tin, be compared for one ounce.
 *
 * Stores are a list of your own to choose from, so a store is spelled one way and prices can be set side by side.
 * Each thing can have a usual store and a usual size ("coffee: Costco, 3 lb"). The usual store lets the list be
 * read store by store; the usual size shows on a line that gives no amount, and is the size a price is taken
 * to be for unless another is typed. A line ticked off without a price takes last time's as a stand-in, marked as
 * assumed: it counts in the total, but isn't remembered as a price anyone actually saw.
 *
 * Each line goes to a store: the one it was moved to (a tap on "$1.20 less at Aldi"; nothing is ever moved by itself),
 * else its usual store, else where it was bought last. Each store's part of the list has an estimate from the last
 * prices seen there, and the whole list is set against what is left of the month's grocery budget. Done at a store,
 * the part becomes one spending entry (trips.ts).
 *
 * A coupon is money or a percentage off, for one thing on the list or for the whole shop, perhaps only at one
 * store and until a day. Saying you're using it takes it off today's total, and it isn't offered again.
 */
import type { Db, Queries } from './db.ts';
import { barcodeKey } from './media.ts';
import { Problem } from './problem.ts';
import { sharing, within } from './household.ts';
import { readBook, sameThing, savingsSentence } from './receipt.ts';
import { addDays, clean, dayNumber, dayOrNull, stamp, todayOf, type Clock } from './small.ts';
import { likelyNextTrip, saleOf, type NextSale } from './nextTrip.ts';
import * as units from './units.ts';
import { learnedAisleOrder, STORE_SETTING } from './aisleLearn.ts';
import { snapOf, snapOn, setSnapFix, type Snap } from './snap.ts';

export type LastPrice = { /** The price per pound, when it was sold by the pound. */ per_lb_cents?: number | null; /** The full price: what was paid and what was saved on it. */ cents: number; /** What was saved on it, when something was; shown beside the full price. */ saved_cents: number; /** "2 lb", as it was bought. */ amount: string; store: string | null; day: string };
export type ShoppingLine = {
  /** The grocery line's id. */
  id: number;
  price_cents: number | null;
  /** What was saved on that price (the full price is the two together); 0 when nothing was. */
  saved_cents: number;
  /** A saving from a store's savings book that is on now for this thing, when there is one. Nothing is used by itself. */
  deal: Deal | null;
  /** The size that price was for ("30 oz"); empty when none is known. */
  size: string;
  /** True when the price is last time's, standing in until the real one is typed. */
  assumed: boolean;
  last: LastPrice | null;
  /** Sold by the pound: the shelf price per pound, in cents, kept with this line's price. Null when it was not. */
  per_lb_cents: number | null;
  /** Coupons that could be used on this line. */
  coupons: number[];
  /** The store this is usually bought at, when one has been said. */
  usual_store: string | null;
  /** The size it's usually bought in ("30 oz"); empty when none has been said. */
  usual_size: string;
  /** Where it will most likely be bought: where it was moved to, else the usual store, else where it was bought last. */
  likely_store: string | null;
  /** Where it was moved to for this trip, when it was; kept on the line, not on the thing. */
  moved_to: string | null;
  /** The store its part of the list is under: where it was paid for when it is in the buggy, else `likely_store`. */
  store: string | null;
  /** What it comes to at its store: what was paid when it is in the buggy, else the last price seen there (or anywhere). Null when never priced. */
  estimate_cents: number | null;
  /** Another store where it cost less last time, and by how much, for the same amount. Only offered; nothing moves until it is tapped. */
  cheaper: { store: string; saves_cents: number } | null;
  /** Marked as taxable (the tax rate is added to its price). Kept for the food, so it holds next time. */
  taxable: boolean;
  /** Marked as a treat: it counts against the trip's treat money. Kept for the food. */
  treat: boolean;
  /** Kept out of the grocery budget (pet food, a gift): paid for, but not counted against the trip budget or the pay period. Kept for the food. */
  off_budget: boolean;
  /** Whether the food usually counts for SNAP (a hand fix, else the general rules); null when not sure, and always null while SNAP tags are off. */
  snap: Snap | null;
  /** The hand fix on its food, when there is one; null for the usual rule. */
  snap_fix: Snap | null;
  /** Whether the line has a food a fix can be kept on. */
  snap_food: boolean;
};
/** This trip's money: the budget, treat money, tax, and what is left, all from what is in the buggy. Money is whole cents. */
export type TripMoney = {
  /** The budget for this trip, treat money included; null when none is set. */
  budget_cents: number | null;
  /** Treat money, which is part of the budget and not on top of it; null when none is set. */
  treat_cents: number | null;
  /** The tax rate in hundredths of a percent (825 is 8.25%); 0 when none is set. */
  tax_bp: number;
  /** What the taxable lines in the buggy come to before tax, and the tax on them. */
  taxable_cents: number;
  tax_cents: number;
  /** Prices in the buggy plus tax. */
  total_cents: number;
  /** What of that total is kept out of the grocery budget (lines marked so, with their tax). The budget counts the rest. */
  outside_cents: number;
  /** The budget less the total (less what is kept out of it); below zero when over. Null with no budget. */
  left_cents: number | null;
  /** What the treat lines in the buggy come to with their tax, and what is left of treat money. */
  treat_spent_cents: number;
  treat_left_cents: number | null;
  /** The budget less treat money, and what the rest of the buggy has come to against it. Null with no budget. */
  food_budget_cents: number | null;
  food_spent_cents: number;
  over_budget: boolean;
  over_treat: boolean;
  /** With SNAP tags on: what is in the buggy that counts, and the rest (not sure, tax and all). Null while they are off. */
  snap: { snap_cents: number; other_cents: number } | null;
};
/** A line from a store's monthly savings book (a coupon marked as from the book), typed in by the person. */
export type BookItem = {
  id: number; item: string; cents_off: number | null; percent_off: number | null; store: string | null;
  starts_on: string | null; expires_on: string | null;
  /** On now, still to come, or over (shown for a few weeks). */
  state: 'now' | 'soon' | 'over';
};
export type Deal = { id: number; cents_off: number | null; percent_off: number | null; store: string | null; until: string | null };
/** Something bought at a store that has a price adjustment window: how much to ask back, because the same thing was cheaper later in the window. */
export type Drop = {
  /** The price (the purchase) it is about. */
  id: number; item: string; store: string; bought_on: string; paid_cents: number; now_cents: number; ask_cents: number;
  /** The day the cheaper price was seen (or, for the savings book, today). */
  seen_on: string; because: 'receipt' | 'book';
  /** The last day the store will take it back, and the days left to then (0 is today). */
  claim_by: string; days_left: number;
};
/** What was saved, by store, in a month and in that month's year. */
export type Savings = {
  currency: string; month: string; year: string; month_cents: number; year_cents: number;
  stores: { store: string; month_cents: number; year_cents: number }[];
};
/** One store's part of the list. `store` is null for lines that have no store yet. */
export type Stop = {
  store: string | null;
  lines: number;
  open: number;
  done: number;
  /** What the part comes to: prices paid for what is in the buggy, and estimates for the rest. */
  estimate_cents: number;
  /** How many of its lines have no price to go by. */
  unknown: number;
};
/** The month's grocery category set against the whole list. Null when there is no category with "grocer" in its name. */
/**
 * A grocery plan for each pay period ("$200 every two weeks"): what the trips done in this period came to, less what was
 * kept out of the budget, and what is in the buggy now, set against the plan. Null when no plan is set.
 */
export type PayPeriod = {
  /** The plan for one period. */
  cents: number;
  /** How long a period is, in days, and a day one period started on; the periods run on from it. */
  days: number; start: string;
  /** This period, first and last day. */
  from: string; to: string;
  /** Trips written down in this period, and what they came to less what was kept out of the budget. */
  trips: number; spent_cents: number;
  /** What is in the buggy now and counts against the budget. */
  buggy_cents: number;
  /** The plan less both; below zero when over. */
  left_cents: number;
};
export type GroceryBudget = {
  category_id: number; name: string; planned_cents: number; spent_cents: number; left_cents: number;
  /** What the whole list is estimated to come to, and what would be left of the month after it. */
  estimate_cents: number; after_cents: number;
};
export type CouponInput = {
  label: string;
  /** The line on the list it's for. Left out: it's for the whole shop. */
  grocery_id?: number | null;
  /** Money off, in cents, or a percentage: one or the other. */
  cents_off?: number | null;
  percent_off?: number | null;
  store?: string | null;
  code?: string | null;
  expires_on?: string | null;
  note?: string | null;
};
export type Coupon = {
  id: number; label: string; ingredient_id: number | null; /** What it's for, by name; null for the whole shop. */ ingredient: string | null;
  cents_off: number | null; percent_off: number | null; store: string | null; code: string | null; expires_on: string | null; note: string | null;
  used_on: string | null;
  /** Days until it runs out; 0 is today, below 0 it has. Null when it doesn't. */
  days_left: number | null;
  /** What it takes off today's shop, in cents, as the cart stands. */
  worth_cents: number;
};
export type Shopping = {
  currency: string;
  /** Whether the household turned SNAP tags on (snap.ts). */
  snap_on: boolean;
  /** Where today's shop is, kept with each price. */
  store: string | null;
  /** Your stores, to choose from, by name. */
  stores: string[];
  /** The id of the store today's shop is, when it is one on your list. */
  store_id: number | null;
  /** The order the aisles run in at today's shop; null when none has been set, and the list keeps its usual order. */
  aisle_order: string[] | null;
  /** Whose order `aisle_order` is: today's store's, or the one you keep for every store; null when there is none. */
  aisle_order_from: 'store' | 'yours' | 'learned' | null;
  /** The end day of a savings-book deal that is on now for each item on the next-trip list (nextTrip.ts) that has no sale day typed, by that item's id. */
  next_deals: Record<number, NextSale>;
  lines: ShoppingLine[];
  /** The list split by store, each part with its estimate. */
  stops: Stop[];
  grocery_budget: GroceryBudget | null;
  /** The grocery plan for each pay period; null when none is set. */
  period: PayPeriod | null;
  coupons: Coupon[];
  trip: TripMoney;
  /** The savings book: lines typed in from a store's monthly book. Not coupons to use; they show on a list line they match. */
  book: BookItem[];
  totals: {
    /** What's ticked off and priced. */
    trolley_cents: number;
    /** Ticked off with no price at all. */
    trolley_unpriced: number;
    /** A guess at what's still to get, from last time's prices. */
    left_cents: number;
    /** Still to get, and never priced. */
    left_unknown: number;
    coupons_cents: number;
    to_pay_cents: number;
  };
};

/** A price with what it comes to for one of whatever it was bought by ("349 per lb"), when an amount is known. */
export type PricePoint = LastPrice & { per_cents: number | null; per: string | null };
/** How one ingredient's price has gone. */
export type Trend = {
  name: string;
  times: number;
  /** What the figures compare: the price for one unit (`per` says which), or the price of the line as bought. */
  basis: 'per' | 'line';
  per: string | null;
  /** Oldest first. */
  points: PricePoint[];
  /** The latest price at each store, cheapest first. */
  shops: PricePoint[];
  latest: PricePoint;
  lowest: PricePoint;
  highest: PricePoint;
  /** The latest less the one before, on the basis above; null with only one price. */
  change_cents: number | null;
  /** When it was on savings: how often, and in words ("$4 off in March, July and November"). Empty when never. */
  savings: { times: number; text: string; last_on: string | null };
};
export type Store = { id: number; name: string; note: string | null; /** The days after buying that the store gives a price adjustment, when it does. */ adjust_days: number | null; /** How many prices were seen there, and when last. */ prices: number; last_on: string | null };
/** A rough cost for a plan's food, going by the last price seen for each ingredient its recipes call for. */
export type PlanCost = {
  currency: string;
  /** How many different ingredients the plan's recipes name. */
  ingredients: number;
  /** How many of those have a price to go by, and what they come to. */
  priced: number;
  cents: number;
  /** The ones with no price yet, by name. */
  unpriced: string[];
};
export type MonthSpend = { /** 2046-03 */ month: string; cents: number; lines: number };
/** What a scanned grocery barcode turned out to be. */
export type Scanned = {
  barcode: string;
  /** The ingredient this product has been taught as; null the first time it's seen. */
  ingredient: { id: number; name: string; product: string | null; /** The size on the packet, when taught: "30 oz". */ size: string } | null;
  /** The line of the list it is, if it's on it. */
  line: { id: number; label: string; amount: string; done: boolean } | null;
  last: LastPrice | null;
};

const CURRENCY = 'shopping_currency';
const STORE = STORE_SETTING;
/** This trip's budget and treat money, and the tax rate (in hundredths of a percent), kept in the person's settings. */
export const TRIP_BUDGET = 'shopping_trip_budget';
export const TRIP_TREAT = 'shopping_trip_treat';
/** The grocery plan for each pay period, as { cents, days, start }. */
const PERIOD = 'shopping_period';
const MAX_PERIOD_DAYS = 62;
const TAX_RATE = 'shopping_tax_bp';
const MAX_TAX_BP = 3000;
/** Each store's aisle order is kept in the person's settings under this key plus the store's id (no table of its own). */
const AISLES = (storeId: number) => `shopping_aisles_${storeId}`;
/** The person's own aisle order (brought in from another app, say). The list follows it when today's store has no order of its own. */
export const OWN_AISLE_ORDER = 'own_aisle_order';
const MAX_AISLES = 100;
const MAX_CENTS = 100_000_000;
/** The least that is worth saying another store is cheaper by, in cents. */
const MIN_SAVING = 10;

type CouponRow = Omit<Coupon, 'days_left' | 'worth_cents' | 'ingredient'> & { ingredient: string | null };
type Line = { id: number; ingredient_id: number | null; label: string; quantity: number | null; unit: string | null; done: number; store?: string | null };
type Habit = { id: number; usual_store: string | null; usual_size_quantity: number | null; usual_size_unit: string | null };
const valueOf = (p: { cents: number; per_cents: number | null }, basis: 'per' | 'line') => (basis === 'per' ? p.per_cents! : p.cents);

/** A size as it's typed ("30 oz", "2 lb", "6"): how much, and of what. Null when nothing was typed. */
export function sizeOf(text: string | null | undefined): { quantity: number; unit: string | null } | null {
  const tidy = clean(text, 40);
  if (!tidy) return null;
  const read = units.parseLine(tidy);
  if (read.quantity === null || !(read.quantity > 0)) throw new Problem(400, 'A size is written like 30 oz, 2 lb or 6');
  return { quantity: read.quantity, unit: read.unit };
}
/** What kind of measure a size is, so only like is compared with like: weight, volume, or a count. */
const family = (unit: string | null) => (unit === null ? 'count' : units.kindOf(unit));
/** What one "per" is for a unit: a pound, an ounce, each; but 100 g and 100 ml, since one gram costs next to nothing. */
const perOf = (unit: string | null): { label: string; of: number } => (unit === null ? { label: 'each', of: 1 } : ['g', 'ml'].includes(unit) ? { label: `100 ${unit}`, of: 100 } : { label: unit, of: 1 });
type PriceRow = { grocery_id: number | null; ingredient_id: number | null; label: string; cents: number; quantity: number | null; unit: string | null; store: string | null; day: string; assumed: number; saved_cents: number; per_lb_cents: number | null };

const keyOf = (line: { ingredient_id: number | null; label: string }) => (line.ingredient_id !== null ? `#${line.ingredient_id}` : `~${line.label.trim().toLowerCase()}`);

export function shopping(db: Db, owner: number, clock: Clock = () => new Date()) {
  const today = () => todayOf(clock);
  // Whose rows this sign-in sees: every adult's, for an adult (household.ts). Set before each call.
  let reach: number[] = [owner];
  const mine = (column = 'owner_id') => within(column, reach);
  /** A store of the household by name (the person's own first), however it is spelled. */
  const storeNamed = (q: Queries, name: string) =>
    q.get<{ id: number; name: string }>(`SELECT id, name FROM stores WHERE ${mine()} AND name = ? COLLATE NOCASE ORDER BY owner_id = ? DESC, id LIMIT 1`, [name, owner]);
  /** A store not seen before joins the household's list. */
  const joinStores = async (name: string) => {
    if (!(await storeNamed(db, name))) await db.run('INSERT OR IGNORE INTO stores (owner_id, name, created_at) VALUES (?, ?, ?)', [owner, name, stamp(clock())]);
  };
  const setting = async (key: string) => (await db.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [owner, key]))?.value ?? null;
  const keep = (key: string, value: string | null) => (value === null
    ? db.run('DELETE FROM user_settings WHERE user_id = ? AND key = ?', [owner, key])
    : db.run(`INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value`, [owner, key, value]));

  /** The aisles of a store in the order its person walks them; null when none has been set. */
  const aisleOrder = async (storeId: number): Promise<string[] | null> => {
    try {
      const list = JSON.parse((await setting(AISLES(storeId))) ?? 'null') as unknown;
      return Array.isArray(list) && list.length > 0 ? list.filter((a): a is string => typeof a === 'string') : null;
    } catch {
      return null;
    }
  };
  /** The aisles in the person's own order, or null when none was kept. */
  const ownAisleOrder = async (): Promise<string[] | null> => {
    try {
      const list = JSON.parse((await setting(OWN_AISLE_ORDER)) ?? 'null') as unknown;
      return Array.isArray(list) && list.length > 0 ? list.filter((a): a is string => typeof a === 'string') : null;
    } catch {
      return null;
    }
  };
  const storeRow = async (id: number) => {
    const row = await db.get<{ id: number; name: string }>(`SELECT id, name FROM stores WHERE id = ? AND ${mine()}`, [id]);
    if (!row) throw new Problem(404, "That store isn't here anymore. It may have been deleted.");
    return row;
  };

  const line = async (q: Queries, id: number): Promise<Line> => {
    const found = await q.get<Line>(`SELECT id, ingredient_id, label, quantity, unit, done FROM grocery WHERE id = ? AND ${mine()}`, [id]);
    if (!found) throw new Problem(404, "That isn't on the list");
    return found;
  };
  const cents = (value: number | null | undefined, what: string): number => {
    if (!(typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_CENTS)) throw new Problem(400, `${what} is an amount of money, like 3.49`);
    return value;
  };

  function couponValues(input: CouponInput) {
    const label = clean(input.label, 200);
    if (!label) throw new Problem(400, "Say what the coupon is for");
    const money = input.cents_off ?? null;
    const percent = input.percent_off ?? null;
    if ((money === null) === (percent === null)) throw new Problem(400, 'A coupon is either money off or a percentage off');
    if (money !== null && cents(money, 'Money off') === 0) throw new Problem(400, 'Money off is more than nothing');
    if (percent !== null && !(percent > 0 && percent <= 100)) throw new Problem(400, 'A percentage off is between 1 and 100');
    return { label, money, percent, store: clean(input.store, 100), code: clean(input.code, 100), expires: dayOrNull(input.expires_on), note: clean(input.note, 500) };
  }

  /** The plan for each pay period as kept, or null. */
  const periodPlan = async (): Promise<{ cents: number; days: number; start: string } | null> => {
    try {
      const p = JSON.parse((await setting(PERIOD)) ?? 'null') as { cents?: unknown; days?: unknown; start?: unknown } | null;
      if (!p || !Number.isInteger(p.cents) || !Number.isInteger(p.days) || typeof p.start !== 'string' || dayOrNull(p.start) === null) return null;
      return { cents: p.cents as number, days: p.days as number, start: p.start };
    } catch {
      return null;
    }
  };
  /** This pay period: the trips written down in it (less what they kept out of the budget) and the buggy now, against the plan. */
  async function periodNow(buggy: number): Promise<PayPeriod | null> {
    const plan = await periodPlan();
    if (!plan) return null;
    const day = today();
    const k = Math.floor((dayNumber(day) - dayNumber(plan.start)) / plan.days);
    const from = addDays(plan.start, k * plan.days);
    const to = addDays(from, plan.days - 1);
    const row = await db.get<{ n: number; c: number | null }>(
      `SELECT COUNT(*) AS n, SUM(total_cents - outside_cents) AS c FROM shopping_trips WHERE ${mine()} AND day BETWEEN ? AND ?`, [from, to]);
    const spent = row?.c ?? 0;
    return { cents: plan.cents, days: plan.days, start: plan.start, from, to, trips: row?.n ?? 0, spent_cents: spent, buggy_cents: buggy, left_cents: plan.cents - spent - buggy };
  }

  async function summary(): Promise<Shopping> {
    const day = today();
    const lines = await db.all<Line>(`SELECT id, ingredient_id, label, quantity, unit, done, store FROM grocery WHERE ${mine()} ORDER BY id`);
    const prices = await db.all<PriceRow>(
      `SELECT grocery_id, ingredient_id, label, cents, quantity, unit, store, day, assumed, saved_cents, per_lb_cents FROM prices WHERE ${mine()} ORDER BY day DESC, id DESC`);
    const onLine = new Map(prices.filter((p) => p.grocery_id !== null).map((p) => [p.grocery_id!, p]));
    // Last time's price: the newest one somebody actually saw, for the same ingredient, on some other line.
    const lastFor = (l: Line): LastPrice | null => {
      const found = prices.find((p) => p.assumed === 0 && p.grocery_id !== l.id && keyOf(p) === keyOf(l));
      return found ? { cents: found.cents + found.saved_cents, saved_cents: found.saved_cents, amount: units.amount(found.quantity, found.unit), store: found.store, day: found.day, ...(found.per_lb_cents !== null ? { per_lb_cents: found.per_lb_cents } : {}) } : null;
    };

    // The newest price somebody saw at each store, for each thing: what the same thing cost in other places.
    const latestAt = new Map<string, Map<string, PriceRow>>();
    for (const p of prices) {
      if (p.assumed !== 0 || !p.store) continue;
      const at = latestAt.get(keyOf(p)) ?? latestAt.set(keyOf(p), new Map()).get(keyOf(p))!;
      // The full price: a sale price is not what the thing usually costs there.
      if (!at.has(p.store.toLowerCase())) at.set(p.store.toLowerCase(), { ...p, cents: p.cents + p.saved_cents });
    }

    const rows = await db.all<CouponRow>(
      `SELECT c.id, c.label, c.ingredient_id, i.name AS ingredient, c.cents_off, c.percent_off, c.store, c.code, c.expires_on, c.note, c.used_on
       FROM coupons c LEFT JOIN ingredients i ON i.id = c.ingredient_id
       WHERE ${mine('c.owner_id')} AND c.book = 0 AND (c.used_on IS NULL OR c.used_on = ?) ORDER BY COALESCE(c.expires_on, '9999'), c.id`, [day]);
    const habits = new Map((await db.all<Habit>(
      `SELECT id, usual_store, usual_size_quantity, usual_size_unit FROM ingredients WHERE ${mine()} AND (usual_store IS NOT NULL OR usual_size_quantity IS NOT NULL)`)).map((h) => [h.id, h]));
    const habitOf = (l: Line) => (l.ingredient_id !== null ? habits.get(l.ingredient_id) : undefined);
    const storeNames = (await db.all<{ name: string }>(`SELECT MIN(name) AS name FROM stores WHERE ${mine()} GROUP BY name COLLATE NOCASE ORDER BY name COLLATE NOCASE`)).map((r) => r.name);
    const done = lines.filter((l) => l.done === 1);
    const trolley = done.reduce((sum, l) => sum + (onLine.get(l.id)?.cents ?? 0), 0);
    // Taxable and treat: kept on the food when the line has one, else on the line.
    const marks = new Map((await db.all<{ id: number; taxable: number; treat: number; off_budget: number }>(
      `SELECT g.id, CASE WHEN g.ingredient_id IS NULL THEN g.taxable ELSE COALESCE(i.taxable, 0) END AS taxable, CASE WHEN g.ingredient_id IS NULL THEN g.treat ELSE COALESCE(i.treat, 0) END AS treat,
         CASE WHEN g.ingredient_id IS NULL THEN g.off_budget ELSE COALESCE(i.off_budget, 0) END AS off_budget
       FROM grocery g LEFT JOIN ingredients i ON i.id = g.ingredient_id WHERE ${mine('g.owner_id')}`)).map((m) => [m.id, m]));
    const wholeSetting = async (key: string) => { const v = await setting(key); return v !== null && /^\d+$/.test(v) ? Number(v) : null; };
    const taxBp = (await wholeSetting(TAX_RATE)) ?? 0;
    const budget = await wholeSetting(TRIP_BUDGET);
    const treatMoney = await wholeSetting(TRIP_TREAT);
    // SNAP tags, only while the household has them on: the hand fix on the food, else the general rules.
    const snapIsOn = await snapOn(db);
    const snapFood = new Map((snapIsOn ? await db.all<{ id: number; fix: string | null; aisle: string | null; ing: number | null }>(
      `SELECT g.id, i.snap AS fix, i.aisle, g.ingredient_id AS ing FROM grocery g LEFT JOIN ingredients i ON i.id = g.ingredient_id WHERE ${mine('g.owner_id')}`) : []).map((r) => [r.id, r]));
    const snapLine = (l: Line): Snap | null => { const r = snapFood.get(l.id); return snapIsOn ? snapOf(r?.fix, l.label, r?.aisle) : null; };
    let taxableCents = 0; let treatCents = 0; let treatTaxable = 0; let snapCents = 0; let offCents = 0; let offTaxable = 0;
    for (const l of done) {
      const c = onLine.get(l.id)?.cents ?? 0;
      const m = marks.get(l.id);
      if (snapLine(l) === 'yes') snapCents += c;
      if (m?.taxable) taxableCents += c;
      // Kept out of the budget wins over a treat: it is not counted against the trip at all.
      if (m?.off_budget) { offCents += c; if (m.taxable) offTaxable += c; } else if (m?.treat) { treatCents += c; if (m.taxable) treatTaxable += c; }
    }
    const taxCents = Math.round(taxableCents * taxBp / 10000);
    const totalCents = trolley + taxCents;
    const treatSpent = treatCents + Math.round(treatTaxable * taxBp / 10000);
    const outside = offCents + Math.round(offTaxable * taxBp / 10000);
    const counted = totalCents - outside;
    const trip: TripMoney = {
      budget_cents: budget, treat_cents: treatMoney, tax_bp: taxBp, taxable_cents: taxableCents, tax_cents: taxCents, total_cents: totalCents, outside_cents: outside,
      left_cents: budget === null ? null : budget - counted,
      treat_spent_cents: treatSpent, treat_left_cents: treatMoney === null ? null : treatMoney - treatSpent,
      food_budget_cents: budget === null ? null : budget - (treatMoney ?? 0), food_spent_cents: counted - treatSpent,
      over_budget: budget !== null && counted > budget, over_treat: treatMoney !== null && treatSpent > treatMoney,
      snap: snapIsOn ? { snap_cents: snapCents, other_cents: totalCents - snapCents } : null,
    };
    const worth = (c: CouponRow): number => {
      const target = c.ingredient_id !== null ? done.find((l) => l.ingredient_id === c.ingredient_id) : undefined;
      const base = c.ingredient_id !== null ? (target ? onLine.get(target.id)?.cents ?? 0 : 0) : trolley;
      if (c.percent_off !== null) return Math.round(base * c.percent_off / 100);
      // Money off one thing can't be more than the thing cost; before it's in the cart, the coupon's own figure stands.
      return c.ingredient_id !== null && target && onLine.has(target.id) ? Math.min(c.cents_off!, base) : c.cents_off!;
    };
    const coupons = rows
      .map((c): Coupon => ({ ...c, days_left: c.expires_on ? dayNumber(c.expires_on) - dayNumber(day) : null, worth_cents: worth(c) }))
      // One that ran out more than two weeks ago, unused, is no longer worth showing.
      .filter((c) => c.used_on !== null || c.days_left === null || c.days_left >= -14);
    const couponsCents = Math.min(trolley, coupons.filter((c) => c.used_on === day).reduce((sum, c) => sum + c.worth_cents, 0));

    const bookRows = await db.all<{ id: number; item: string; cents_off: number | null; percent_off: number | null; store: string | null; starts_on: string | null; expires_on: string | null }>(
      `SELECT id, COALESCE(item, label) AS item, cents_off, percent_off, store, starts_on, expires_on FROM coupons
       WHERE ${mine()} AND book = 1 AND (expires_on IS NULL OR expires_on >= ?) ORDER BY COALESCE(starts_on, '0000'), id`, [addDays(day, -30)]);
    const book = bookRows.map((b): BookItem => ({ ...b, state: b.expires_on !== null && b.expires_on < day ? 'over' : b.starts_on !== null && b.starts_on > day ? 'soon' : 'now' }));
    // A saving from the book that is on now for a thing still to get, at the store it is going to (or any, when the book names none).
    const dealFor = (l: Line, store: string | null): Deal | null => {
      let best: BookItem | null = null;
      for (const b of book) {
        if (b.state !== 'now' || !sameThing(l.label, b.item)) continue;
        if (b.store && store && b.store.toLowerCase() !== store.toLowerCase()) continue;
        if (!best || (b.cents_off ?? 0) > (best.cents_off ?? 0)) best = b;
      }
      return best ? { id: best.id, cents_off: best.cents_off, percent_off: best.percent_off, store: best.store, until: best.expires_on } : null;
    };
    const proper = (name: string) => storeNames.find((n) => n.toLowerCase() === name.toLowerCase()) ?? name;
    // Where a line goes: where it was moved to, else its usual store, else where it was bought last. In the buggy, where it was paid for.
    const storeOf = (l: Line): string | null => {
      const paidAt = l.done === 1 ? onLine.get(l.id)?.store ?? null : null;
      const name = paidAt ?? l.store ?? habitOf(l)?.usual_store ?? lastFor(l)?.store ?? null;
      return name ? proper(name) : null;
    };
    const estimateOf = (l: Line, store: string | null): number | null => {
      if (l.done === 1) return onLine.get(l.id)?.cents ?? null;
      return (store ? latestAt.get(keyOf(l))?.get(store.toLowerCase())?.cents : undefined) ?? lastFor(l)?.cents ?? null;
    };
    // Another store where the same amount cost less: the price there, taken to the amount here when both have a size.
    const cheaperFor = (l: Line, store: string | null): ShoppingLine['cheaper'] => {
      if (l.done === 1 || !store) return null;
      const seen = latestAt.get(keyOf(l));
      const mine = seen?.get(store.toLowerCase());
      if (!seen || !mine) return null;
      let best: { store: string; saves_cents: number } | null = null;
      for (const [other, p] of seen) {
        if (other === store.toLowerCase()) continue;
        let theirs: number | null = null;
        if (mine.quantity !== null && p.quantity !== null && mine.quantity > 0 && p.quantity > 0) {
          const same = p.unit === mine.unit ? p.quantity : p.unit === null || mine.unit === null || family(p.unit) !== family(mine.unit) ? null : units.convert(p.quantity, p.unit, mine.unit);
          if (same !== null && same > 0) theirs = Math.round(p.cents * mine.quantity / same);
        } else if (mine.quantity === null && p.quantity === null) theirs = p.cents;
        if (theirs === null) continue;
        const saves = mine.cents - theirs;
        if (saves >= MIN_SAVING && (!best || saves > best.saves_cents)) best = { store: proper(p.store!), saves_cents: saves };
      }
      return best;
    };
    const stopMap = new Map<string, Stop>();
    const placed = lines.map((l) => {
      const store = storeOf(l);
      const estimate = estimateOf(l, store);
      const stop = stopMap.get((store ?? '').toLowerCase()) ?? stopMap.set((store ?? '').toLowerCase(), { store, lines: 0, open: 0, done: 0, estimate_cents: 0, unknown: 0 }).get((store ?? '').toLowerCase())!;
      stop.lines += 1;
      if (l.done === 1) stop.done += 1; else stop.open += 1;
      stop.estimate_cents += estimate ?? 0;
      if (estimate === null) stop.unknown += 1;
      return { l, store, estimate };
    });
    const stops = [...stopMap.values()].sort((a, b) => (a.store === null ? 1 : 0) - (b.store === null ? 1 : 0) || (a.store ?? '').localeCompare(b.store ?? '', undefined, { sensitivity: 'base' }));
    const month = day.slice(0, 7);
    const category = await db.get<{ id: number; name: string; monthly_cents: number }>(
      `SELECT c.id, c.name, c.monthly_cents FROM money_categories c
       WHERE (c.owner_id = ? OR EXISTS (SELECT 1 FROM money_shares s WHERE s.category_id = c.id AND s.user_id = ?)) AND LOWER(c.name) LIKE '%grocer%'
       ORDER BY c.owner_id = ? DESC, c.sort_order, c.id LIMIT 1`, [owner, owner, owner]);
    const spentOn = category ? (await db.get<{ n: number | null }>('SELECT SUM(CASE WHEN refund = 1 THEN -cents ELSE cents END) AS n FROM money_entries WHERE category_id = ? AND day BETWEEN ? AND ?', [category.id, `${month}-01`, `${month}-31`]))?.n ?? 0 : 0;
    const wholeList = stops.reduce((sum, s) => sum + s.estimate_cents, 0);
    const nextLikely = await likelyNextTrip(db, owner, day);
    const nextDeals: Record<number, NextSale> = {};
    for (const n of await db.all<{ id: number; label: string }>(`SELECT id, label FROM next_trip_items WHERE ${mine()} AND sale_until IS NULL ORDER BY id`)) {
      const deal = dealFor({ id: 0, ingredient_id: null, label: n.label, quantity: null, unit: null, done: 0 }, null);
      if (deal?.until) nextDeals[n.id] = saleOf(deal.until, 'deal', nextLikely, day);
    }
    const here = await setting(STORE);
    const hereRow = here ? await storeNamed(db, here) : undefined;
    // By hand wins: the store's own order, then yours for every store, then the one learned from trips there.
    const handOrder = hereRow ? await aisleOrder(hereRow.id) : null;
    const ownOrder = handOrder ? null : await ownAisleOrder();
    const learned = handOrder || ownOrder || !hereRow ? null : await learnedAisleOrder(db, owner, hereRow.id);
    const order: { list: string[] | null; from: Shopping['aisle_order_from'] } = handOrder ? { list: handOrder, from: 'store' } : ownOrder ? { list: ownOrder, from: 'yours' } : learned ? { list: learned, from: 'learned' } : { list: null, from: null };
    return {
      currency: (await setting(CURRENCY)) ?? '$',
      snap_on: snapIsOn,
      store: here,
      stores: storeNames,
      store_id: hereRow?.id ?? null,
      aisle_order: order.list,
      aisle_order_from: order.from,
      next_deals: nextDeals,
      lines: lines.map((l) => ({
        id: l.id, price_cents: onLine.get(l.id)?.cents ?? null, saved_cents: onLine.get(l.id)?.saved_cents ?? 0, deal: l.done === 1 ? null : dealFor(l, storeOf(l)), size: onLine.has(l.id) ? units.amount(onLine.get(l.id)!.quantity, onLine.get(l.id)!.unit) : '',
        assumed: onLine.get(l.id)?.assumed === 1, last: lastFor(l), per_lb_cents: onLine.get(l.id)?.per_lb_cents ?? null,
        coupons: coupons.filter((c) => c.used_on === null && (c.days_left === null || c.days_left >= 0) && c.ingredient_id !== null && c.ingredient_id === l.ingredient_id).map((c) => c.id),
        usual_store: habitOf(l)?.usual_store ?? null, usual_size: units.amount(habitOf(l)?.usual_size_quantity, habitOf(l)?.usual_size_unit),
        likely_store: l.store ? proper(l.store) : habitOf(l)?.usual_store ?? lastFor(l)?.store ?? null, moved_to: l.store ? proper(l.store) : null, store: storeOf(l),
        estimate_cents: placed.find((p) => p.l.id === l.id)!.estimate, cheaper: cheaperFor(l, placed.find((p) => p.l.id === l.id)!.store),
        taxable: Boolean(marks.get(l.id)?.taxable), treat: Boolean(marks.get(l.id)?.treat), off_budget: Boolean(marks.get(l.id)?.off_budget),
        snap: snapLine(l), snap_fix: snapIsOn && (snapFood.get(l.id)?.fix === 'yes' || snapFood.get(l.id)?.fix === 'no') ? snapFood.get(l.id)!.fix as Snap : null, snap_food: snapIsOn && snapFood.get(l.id)?.ing != null,
      })),
      stops,
      grocery_budget: category ? {
        category_id: category.id, name: category.name, planned_cents: category.monthly_cents, spent_cents: spentOn, left_cents: category.monthly_cents - spentOn,
        estimate_cents: wholeList, after_cents: category.monthly_cents - spentOn - wholeList,
      } : null,
      period: await periodNow(counted),
      coupons,
      trip,
      book,
      totals: {
        trolley_cents: trolley, trolley_unpriced: done.filter((l) => !onLine.has(l.id)).length,
        // The same estimate as the store card (each line's price at the store it is going to), for what is not yet in the buggy.
        left_cents: placed.reduce((sum, p) => sum + (p.l.done === 1 ? 0 : p.estimate ?? 0), 0),
        left_unknown: placed.filter((p) => p.l.done !== 1 && p.estimate === null).length,
        coupons_cents: couponsCents, to_pay_cents: trolley - couponsCents,
      },
    };
  }

  /** A price adjustment window, in days: whole, 1 to 365; none when left empty. */
  const windowOf = (days: number | null | undefined): number | null => {
    if (days === null || days === undefined) return null;
    if (!Number.isInteger(days) || days < 0 || days > 365) throw new Problem(400, 'A price adjustment window is a number of days, up to 365');
    return days === 0 ? null : days;
  };

  const coupon = async (id: number) => {
    if (!(await db.get(`SELECT id FROM coupons WHERE id = ? AND ${mine()}`, [id]))) throw new Problem(404, "That coupon isn't here anymore. It may have been deleted.");
  };

  const part = {
    summary,

    /** The tax rate, in hundredths of a percent (825 is 8.25%), kept once. Empty (null) or 0 means no tax. */
    async setTax(bp: number | null): Promise<Shopping> {
      if (bp !== null && !(Number.isInteger(bp) && bp >= 0 && bp <= MAX_TAX_BP)) throw new Problem(400, 'A tax rate is a percent between 0 and 30, like 8.25');
      await keep(TAX_RATE, bp ? String(bp) : null);
      return summary();
    },

    /** This trip's budget and treat money, in cents. Only what is sent changes; null takes one away. Treat money is part of the budget, so it can't be more. */
    async setTripBudget(input: { budget_cents?: number | null; treat_cents?: number | null }): Promise<Shopping> {
      const pick = async (sent: number | null | undefined, key: string) => (sent === undefined ? Number((await setting(key)) ?? 'NaN') : sent);
      const budget = await pick(input.budget_cents, TRIP_BUDGET);
      const treat = await pick(input.treat_cents, TRIP_TREAT);
      const have = (n: number | null) => (n !== null && !Number.isNaN(n) ? n : null);
      const b = have(budget);
      const t = have(treat);
      if (input.budget_cents != null) cents(input.budget_cents, 'A budget');
      if (input.treat_cents != null) cents(input.treat_cents, 'Treat money');
      if (b !== null && t !== null && t > b) throw new Problem(400, 'Treat money comes out of the trip budget, so it can not be more than the budget.');
      if (input.budget_cents !== undefined) await keep(TRIP_BUDGET, b === null ? null : String(b));
      if (input.treat_cents !== undefined) await keep(TRIP_TREAT, t === null ? null : String(t));
      return summary();
    },

    /**
     * The grocery plan for each pay period: an amount, how many days a period runs (14 for every two weeks), and a day
     * one period started (today when left out). Null cents takes the plan away.
     */
    async setPeriod(input: { cents: number | null; days?: number | null; start?: string | null }): Promise<Shopping> {
      if (input.cents === null) { await keep(PERIOD, null); return summary(); }
      cents(input.cents, 'The plan');
      if (input.cents === 0) throw new Problem(400, 'The plan is an amount of money, more than 0');
      const days = input.days ?? 14;
      if (!Number.isInteger(days) || days < 1 || days > MAX_PERIOD_DAYS) throw new Problem(400, `A pay period is a number of days, from 1 to ${MAX_PERIOD_DAYS}`);
      if (input.start != null && dayOrNull(input.start) === null) throw new Problem(400, 'The first day should be a date, like 2026-12-12');
      const start = dayOrNull(input.start) ?? today();
      await keep(PERIOD, JSON.stringify({ cents: input.cents, days, start }));
      return summary();
    },

    /** Mark a line taxable, a treat, and/or kept out of the budget. Kept for the food when the line has one, so it holds every time; else on the line. */
    async setMarks(groceryId: number, input: { taxable?: boolean; treat?: boolean; off_budget?: boolean }): Promise<Shopping> {
      const l = await line(db, groceryId);
      for (const [column, value] of [['taxable', input.taxable], ['treat', input.treat], ['off_budget', input.off_budget]] as const) {
        if (value === undefined) continue;
        if (l.ingredient_id !== null) await db.run(`UPDATE ingredients SET ${column} = ? WHERE id = ? AND ${mine()}`, [value ? 1 : 0, l.ingredient_id]);
        else await db.run(`UPDATE grocery SET ${column} = ? WHERE id = ? AND ${mine()}`, [value ? 1 : 0, groceryId]);
      }
      return summary();
    },

    /** Fix a line's SNAP tag by hand: 'yes' counts, 'no' doesn't, null goes back to the usual rule. Kept on its food. */
    async setSnap(groceryId: number, fix: Snap | null): Promise<Shopping> {
      const l = await line(db, groceryId);
      if (l.ingredient_id === null) throw new Problem(400, "That line isn't a food Life Is knows, so a fix can't be kept for it");
      await setSnapFix(db, reach, l.ingredient_id, fix);
      return summary();
    },

    /** Fix a pantry food's SNAP tag by hand (null goes back to the usual rule). Not a grocery line: the food itself. */
    async setFoodSnap(ingredientId: number, fix: Snap | null): Promise<void> {
      await setSnapFix(db, reach, ingredientId, fix);
    },

    /** Where today's shop is. Kept with each price from now on. A store not seen before joins your list. */
    async setStore(name: string | null): Promise<Shopping> {
      const tidy = clean(name, 100);
      if (tidy) await joinStores(tidy);
      // Kept as the list spells it, however it was typed this time.
      const listed = tidy ? await storeNamed(db, tidy) : undefined;
      await keep(STORE, listed?.name ?? tidy);
      return summary();
    },

    /**
     * Say where the thing on a line is usually bought, and in what size. Either can be left empty to forget
     * it. It's kept for the ingredient, so it holds every time that thing is on the list.
     */
    async setUsual(groceryId: number, input: { store?: string | null; size?: string | null }): Promise<Shopping> {
      const l = await line(db, groceryId);
      if (l.ingredient_id === null) throw new Problem(400, "That line isn't an ingredient Life Is knows, so nothing can be remembered about it");
      const store = clean(input.store, 100);
      if (store) await joinStores(store);
      const listed = store ? await storeNamed(db, store) : undefined;
      const size = sizeOf(input.size);
      await db.run(`UPDATE ingredients SET usual_store = ?, usual_size_quantity = ?, usual_size_unit = ? WHERE id = ? AND ${mine()}`,
        [listed?.name ?? store, size?.quantity ?? null, size?.unit ?? null, l.ingredient_id]);
      return summary();
    },

    /**
     * Move a line to another store for this trip (null puts it back where it usually goes). It is kept on the line, so
     * the thing's usual store is not changed. Only ever done when the person says so.
     */
    async moveLine(groceryId: number, store: string | null): Promise<Shopping> {
      await line(db, groceryId);
      const name = clean(store, 100);
      if (name) await joinStores(name);
      const listed = name ? await storeNamed(db, name) : undefined;
      await db.run(`UPDATE grocery SET store = ? WHERE id = ? AND ${mine()}`, [listed?.name ?? name, groceryId]);
      return summary();
    },

    /** Move several lines to one store for this trip, in one go. The store joins your list when it is new. */
    async moveLines(groceryIds: number[], store: string): Promise<void> {
      const name = clean(store, 100);
      if (!name) throw new Problem(400, 'Give the store a name');
      await joinStores(name);
      const listed = await storeNamed(db, name);
      for (const id of groceryIds) await db.run(`UPDATE grocery SET store = ? WHERE id = ? AND ${mine()}`, [listed?.name ?? name, id]);
    },

    // ---------- stores ----------

    /** Your stores, with how many prices were seen at each. */
    stores(): Promise<Store[]> {
      return db.all<Store>(
        `SELECT s.id, s.name, s.note, s.adjust_days,
           (SELECT COUNT(*) FROM prices p WHERE ${mine('p.owner_id')} AND p.store = s.name COLLATE NOCASE AND p.assumed = 0) AS prices,
           (SELECT MAX(p.day) FROM prices p WHERE ${mine('p.owner_id')} AND p.store = s.name COLLATE NOCASE) AS last_on
         FROM stores s WHERE ${mine('s.owner_id')} ORDER BY s.name COLLATE NOCASE, s.id`);
    },

    async addStore(input: { name: string; note?: string | null; adjust_days?: number | null }): Promise<Store[]> {
      const name = clean(input.name, 100);
      if (!name) throw new Problem(400, 'Give the store a name');
      if (await storeNamed(db, name)) throw new Problem(409, "That store is already on your list");
      await db.run('INSERT INTO stores (owner_id, name, note, adjust_days, created_at) VALUES (?, ?, ?, ?, ?)', [owner, name, clean(input.note, 300), windowOf(input.adjust_days), stamp(clock())]);
      return this.stores();
    },

    /** Rename a store, or change its note. Its prices and coupons follow the new name. */
    async updateStore(id: number, input: { name: string; note?: string | null; adjust_days?: number | null }): Promise<Store[]> {
      const name = clean(input.name, 100);
      if (!name) throw new Problem(400, 'Give the store a name');
      const old = await db.get<{ name: string }>(`SELECT name FROM stores WHERE id = ? AND ${mine()}`, [id]);
      if (!old) throw new Problem(404, "That store isn't here anymore. It may have been deleted.");
      if (await db.get(`SELECT id FROM stores WHERE ${mine()} AND name = ? COLLATE NOCASE AND id != ?`, [name, id])) throw new Problem(409, "Another store already has that name");
      await db.run('UPDATE stores SET name = ?, note = ?, adjust_days = ? WHERE id = ?', [name, clean(input.note, 300), windowOf(input.adjust_days), id]);
      await db.run(`UPDATE prices SET store = ? WHERE ${mine()} AND store = ? COLLATE NOCASE`, [name, old.name]);
      await db.run(`UPDATE coupons SET store = ? WHERE ${mine()} AND store = ? COLLATE NOCASE`, [name, old.name]);
      await db.run(`UPDATE ingredients SET usual_store = ? WHERE ${mine()} AND usual_store = ? COLLATE NOCASE`, [name, old.name]);
      if (((await setting(STORE)) ?? '').toLowerCase() === old.name.toLowerCase()) await keep(STORE, name);
      return this.stores();
    },

    /** Take a store off your list. What you paid there stays in the prices, under its name. */
    async removeStore(id: number): Promise<Store[]> {
      await db.run(`DELETE FROM stores WHERE id = ? AND ${mine()}`, [id]);
      await db.run('DELETE FROM aisle_ticks WHERE store_id = ? AND owner_id = ?', [id, owner]);
      await keep(AISLES(id), null);
      return this.stores();
    },

    /** The order a store's aisles run in, or null when none has been set. */
    async aisles(storeId: number): Promise<string[] | null> {
      await storeRow(storeId);
      return aisleOrder(storeId);
    },

    /**
     * Say the order the aisles run in at a store, first to last. The list grouped by aisle then follows it when you
     * shop there. Aisles left out of the order come after those named, in the usual order. An empty order forgets it.
     */
    async setAisles(storeId: number, aisles: string[]): Promise<Shopping> {
      await storeRow(storeId);
      const seen = new Set<string>();
      const tidy: string[] = [];
      for (const a of aisles) {
        const name = clean(a, 60);
        if (name && !seen.has(name.toLowerCase())) { seen.add(name.toLowerCase()); tidy.push(name); }
      }
      if (tidy.length > MAX_AISLES) throw new Problem(400, `Up to ${MAX_AISLES} aisles`);
      await keep(AISLES(storeId), tidy.length ? JSON.stringify(tidy) : null);
      return summary();
    },

    /** The sign prices are shown with: $, £, €, kr. Nothing is converted. */
    async setCurrency(sign: string): Promise<Shopping> {
      const tidy = clean(sign, 4);
      if (!tidy) throw new Problem(400, 'Give the sign prices are shown with, like $');
      await keep(CURRENCY, tidy);
      return summary();
    },

    /**
     * What a line on the list cost, in cents; null takes the price away again. `assumed` marks last time's
     * price standing in. The line's price is replaced, never added to.
     */
    async setPrice(groceryId: number, price: number | null, assumed = false, barcode?: string | null, size?: string | null, saved = 0, perLb: number | null = null): Promise<Shopping> {
      const l = await line(db, groceryId);
      // The size bought: what was typed; else the amount on the list; else the packet's own; else the usual size; else what it was last time.
      const habit = l.ingredient_id !== null ? await db.get<Habit>(`SELECT id, usual_store, usual_size_quantity, usual_size_unit FROM ingredients WHERE id = ? AND ${mine()}`, [l.ingredient_id]) : undefined;
      const typed = sizeOf(size);
      const packet = barcode ? await db.get<{ size_quantity: number | null; size_unit: string | null }>(
        `SELECT size_quantity, size_unit FROM ingredient_barcodes WHERE ${mine()} AND barcode = ? ORDER BY owner_id = ? DESC LIMIT 1`, [barcodeKey(barcode), owner]) : undefined;
      const before = await db.get<{ quantity: number | null; unit: string | null }>(
        `SELECT quantity, unit FROM prices WHERE ${mine()} AND assumed = 0 AND quantity IS NOT NULL AND (grocery_id IS NULL OR grocery_id != ?)
         AND ${l.ingredient_id !== null ? 'ingredient_id = ?' : 'ingredient_id IS NULL AND LOWER(TRIM(label)) = ?'} ORDER BY day DESC, id DESC LIMIT 1`,
        [groceryId, l.ingredient_id ?? l.label.trim().toLowerCase()]);
      const bought = typed ?? (l.quantity !== null ? { quantity: l.quantity, unit: l.unit }
        : packet?.size_quantity != null ? { quantity: packet.size_quantity, unit: packet.size_unit }
        : habit?.usual_size_quantity != null ? { quantity: habit.usual_size_quantity, unit: habit.usual_size_unit }
        : before?.quantity != null ? { quantity: before.quantity, unit: before.unit } : { quantity: null, unit: null });
      l.quantity = bought.quantity;
      l.unit = bought.unit;
      await db.run(`DELETE FROM prices WHERE ${mine()} AND grocery_id = ?`, [groceryId]);
      if (price !== null) {
        await db.run(
          'INSERT INTO prices (owner_id, ingredient_id, grocery_id, label, cents, saved_cents, quantity, unit, store, day, assumed, barcode, per_lb_cents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [owner, l.ingredient_id, groceryId, l.label, cents(price, 'A price'), assumed ? 0 : cents(saved, 'A saving'), l.quantity, l.unit, await setting(STORE), today(), assumed ? 1 : 0, barcode ? barcodeKey(barcode) : null, perLb === null ? null : cents(perLb, 'A price per pound'), stamp(clock())]);
      }
      return summary();
    },

    // ---------- barcodes ----------

    /** What a scanned barcode is: the ingredient it was taught as, the line of the list it is, and its last price. */
    async scan(code: string): Promise<Scanned> {
      const barcode = barcodeKey(code);
      if (!/^[0-9A-Z]{4,40}$/.test(barcode)) throw new Problem(400, "That isn't a barcode");
      const found = await db.get<{ id: number; name: string; product: string | null; size_quantity: number | null; size_unit: string | null }>(
        `SELECT i.id, i.name, b.label AS product, b.size_quantity, b.size_unit FROM ingredient_barcodes b JOIN ingredients i ON i.id = b.ingredient_id
         WHERE ${mine('b.owner_id')} AND b.barcode = ? ORDER BY b.owner_id = ? DESC LIMIT 1`, [barcode, owner]);
      if (!found) return { barcode, ingredient: null, line: null, last: null };
      const known = { id: found.id, name: found.name, product: found.product, size: units.amount(found.size_quantity, found.size_unit) };
      // On the list: the line still to get if there is one, else the one already in the cart.
      const onList = await db.get<Line>(`SELECT id, ingredient_id, label, quantity, unit, done FROM grocery WHERE ${mine()} AND ingredient_id = ? ORDER BY done, id LIMIT 1`, [known.id]);
      const before = await db.get<PriceRow>(
        `SELECT grocery_id, ingredient_id, label, cents, quantity, unit, store, day, assumed, saved_cents FROM prices
         WHERE ${mine()} AND ingredient_id = ? AND assumed = 0 AND (grocery_id IS NULL OR grocery_id != ?) ORDER BY day DESC, id DESC LIMIT 1`, [known.id, onList?.id ?? 0]);
      return {
        barcode, ingredient: known,
        line: onList ? { id: onList.id, label: onList.label, amount: units.amount(onList.quantity, onList.unit), done: onList.done === 1 } : null,
        last: before ? { cents: before.cents + before.saved_cents, saved_cents: before.saved_cents, amount: units.amount(before.quantity, before.unit), store: before.store, day: before.day } : null,
      };
    },

    /** Teach a barcode: this product is the thing on that line of the list, and comes in this size. Taught again, it's simply changed. */
    async learn(code: string, groceryId: number, product?: string | null, size?: string | null): Promise<Scanned> {
      const barcode = barcodeKey(code);
      if (!/^[0-9A-Z]{4,40}$/.test(barcode)) throw new Problem(400, "That isn't a barcode");
      const l = await line(db, groceryId);
      if (l.ingredient_id === null) {
        // A line typed with nothing behind it becomes a known grocery the first time it's scanned.
        const key = units.nameKey(l.label);
        if (!key) throw new Problem(400, "That line has no name Life Is can use, so a barcode can't be tied to it");
        const have = await db.get<{ id: number }>(`SELECT id FROM ingredients WHERE ${mine()} AND key = ? ORDER BY owner_id = ? DESC, id LIMIT 1`, [key, owner]);
        l.ingredient_id = have ? have.id : (await db.run('INSERT INTO ingredients (owner_id, name, key) VALUES (?, ?, ?)', [owner, clean(l.label, 120), key])).lastId;
        if (!have) await db.run('DELETE FROM food_suggestions WHERE owner_id = ? AND key = ?', [owner, key]); // a name only offered while typing is a food now
        await db.run(`UPDATE grocery SET ingredient_id = ? WHERE id = ? AND ${mine()}`, [l.ingredient_id, groceryId]);
      }
      const packet = sizeOf(size);
      await db.run(
        `INSERT INTO ingredient_barcodes (owner_id, barcode, ingredient_id, label, size_quantity, size_unit, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_id, barcode) DO UPDATE SET ingredient_id = excluded.ingredient_id, label = COALESCE(excluded.label, label),
           size_quantity = COALESCE(excluded.size_quantity, size_quantity), size_unit = CASE WHEN excluded.size_quantity IS NULL THEN size_unit ELSE excluded.size_unit END`,
        [owner, barcode, l.ingredient_id, clean(product, 200), packet?.quantity ?? null, packet?.unit ?? null, stamp(clock())]);
      return this.scan(barcode);
    },

    /** Forget what a barcode is. */
    async forget(code: string): Promise<void> {
      await db.run(`DELETE FROM ingredient_barcodes WHERE ${mine()} AND barcode = ?`, [barcodeKey(code)]);
    },

    // ---------- over time ----------

    /**
     * How each thing's price has gone, by name. Only prices somebody saw. Where every price of a thing has an
     * amount in the same unit, they are compared for one of that unit, so 2 lb and 5 lb can be set side by
     * side; otherwise by the price of the line as it was bought.
     */
    async trends(): Promise<Trend[]> {
      const rows = await db.all<PriceRow & { name: string | null }>(
        `SELECT p.grocery_id, p.ingredient_id, p.label, p.cents, p.quantity, p.unit, p.store, p.day, p.assumed, p.saved_cents, i.name
         FROM prices p LEFT JOIN ingredients i ON i.id = p.ingredient_id WHERE ${mine('p.owner_id')} AND p.assumed = 0 ORDER BY p.day, p.id`);
      const sign = (await setting(CURRENCY)) ?? '$';
      const groups = new Map<string, { name: string; rows: typeof rows }>();
      for (const p of rows) (groups.get(keyOf(p)) ?? groups.set(keyOf(p), { name: p.name ?? p.label, rows: [] }).get(keyOf(p))!).rows.push(p);
      return [...groups.values()].map(({ name, rows: bought }): Trend => {
        // Like with like: every price has a size, and the sizes are all weights, or all volumes, or all counts.
        const newest = bought[bought.length - 1]!;
        const sized = bought.every((p) => p.quantity !== null && p.quantity > 0);
        const basis = sized && bought.every((p) => family(p.unit) === family(newest.unit)) && family(newest.unit) !== 'other' ? 'per' : 'line';
        // Each price is worked out for one of the newest price's measure: a 12 oz bag and a 2 lb tin, both per lb.
        const per = perOf(newest.unit);
        const points = bought.map((p): PricePoint => {
          const inNewest = basis !== 'per' ? null : p.unit === newest.unit ? p.quantity : p.unit === null || newest.unit === null ? null : units.convert(p.quantity!, p.unit, newest.unit);
          // The full price, with what was saved beside it: a sale never stands as what the thing usually costs.
          return { cents: p.cents + p.saved_cents, saved_cents: p.saved_cents, amount: units.amount(p.quantity, p.unit), store: p.store, day: p.day,
            per_cents: inNewest ? Math.round((p.cents + p.saved_cents) / inNewest * per.of) : null, per: inNewest ? per.label : null };
        });
        const usable = basis === 'per' && points.every((p) => p.per_cents !== null) ? 'per' : 'line';
        const by = (pick: (a: number, b: number) => boolean) => points.reduce((best, p) => (pick(valueOf(p, usable), valueOf(best, usable)) ? p : best));
        const latest = points[points.length - 1]!;
        const atShop = new Map<string, PricePoint>();
        for (const p of points) if (p.store) atShop.set(p.store.toLowerCase(), p); // oldest first, so the last one kept is the latest there
        return {
          name, times: points.length, basis: usable, per: usable === 'per' ? per.label : null, points, latest, lowest: by((a, b) => a < b), highest: by((a, b) => a > b),
          shops: [...atShop.values()].sort((a, b) => valueOf(a, usable) - valueOf(b, usable)),
          change_cents: points.length > 1 ? valueOf(latest, usable) - valueOf(points[points.length - 2]!, usable) : null,
          savings: (() => {
            const times = bought.filter((p) => p.saved_cents > 0).map((p) => ({ day: p.day, cents: p.saved_cents }));
            return { times: times.length, text: savingsSentence(sign, times), last_on: times.length > 0 ? times[times.length - 1]!.day : null };
          })(),
        };
      }).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    },

    /**
     * Roughly what a plan's food will cost: one of each ingredient its recipes call for, at the last price
     * somebody saw. It doesn't know how much of a packet a recipe uses, or what's already in the pantry.
     */
    async planCost(planId: number): Promise<PlanCost> {
      if (!(await db.get(`SELECT id FROM plans WHERE id = ? AND (owner_id = ? OR (just_me = 0 AND ${mine()}))`, [planId, owner]))) throw new Problem(404, "That plan isn't here anymore. It may have been deleted.");
      const needed = await db.all<{ id: number; name: string }>(
        `SELECT DISTINCT i.id, i.name FROM plan_items p JOIN recipe_lines l ON l.recipe_id = p.ref_id AND l.part = 'ingredients'
         JOIN ingredients i ON i.id = l.ingredient_id
         WHERE p.plan_id = ? AND p.kind = 'recipe' AND ${mine('i.owner_id')} ORDER BY i.name COLLATE NOCASE`, [planId]);
      const last = new Map<number, number>();
      for (const p of await db.all<{ ingredient_id: number; cents: number }>(
        `SELECT ingredient_id, cents + saved_cents AS cents FROM prices WHERE ${mine()} AND assumed = 0 AND ingredient_id IS NOT NULL ORDER BY day DESC, id DESC`)) {
        if (!last.has(p.ingredient_id)) last.set(p.ingredient_id, p.cents);
      }
      const known = needed.filter((i) => last.has(i.id));
      return {
        currency: (await setting(CURRENCY)) ?? '$', ingredients: needed.length, priced: known.length,
        cents: known.reduce((sum, i) => sum + last.get(i.id)!, 0), unpriced: needed.filter((i) => !last.has(i.id)).map((i) => i.name),
      };
    },

    /** What was spent, month by month, newest first: everything priced, stand-ins included (the money was still spent). */
    async spending(months = 12): Promise<MonthSpend[]> {
      if (!(Number.isInteger(months) && months >= 1 && months <= 120)) throw new Problem(400, '1 to 120 months');
      return db.all<MonthSpend>(
        `SELECT SUBSTR(day, 1, 7) AS month, SUM(cents) AS cents, COUNT(*) AS lines FROM prices WHERE ${mine()} GROUP BY month ORDER BY month DESC LIMIT ?`, [months]);
    },

    /** What the thing on this line has cost before, newest first: only prices somebody saw. */
    async history(groceryId: number): Promise<LastPrice[]> {
      const l = await line(db, groceryId);
      const rows = await db.all<PriceRow>(
        `SELECT grocery_id, ingredient_id, label, cents, quantity, unit, store, day, assumed, saved_cents FROM prices
         WHERE ${mine()} AND assumed = 0 AND ${l.ingredient_id !== null ? 'ingredient_id = ?' : 'ingredient_id IS NULL AND LOWER(TRIM(label)) = ?'}
         ORDER BY day DESC, id DESC LIMIT 50`, [l.ingredient_id ?? l.label.trim().toLowerCase()]);
      return rows.map((p) => ({ cents: p.cents + p.saved_cents, saved_cents: p.saved_cents, amount: units.amount(p.quantity, p.unit), store: p.store, day: p.day }));
    },

    // ---------- savings ----------

    /** What was saved (on what was paid, by receipt or by hand), by store, in a month and in that month's year. */
    async savings(month?: string | null): Promise<Savings> {
      const m = month && /^\d{4}-\d{2}$/.test(month) ? month : today().slice(0, 7);
      const rows = await db.all<{ store: string | null; month: string; cents: number }>(
        `SELECT store, SUBSTR(day, 1, 7) AS month, SUM(saved_cents) AS cents FROM prices
         WHERE ${mine()} AND assumed = 0 AND saved_cents > 0 AND SUBSTR(day, 1, 4) = ? GROUP BY store COLLATE NOCASE, SUBSTR(day, 1, 7)`, [m.slice(0, 4)]);
      const by = new Map<string, { store: string; month_cents: number; year_cents: number }>();
      for (const r of rows) {
        const key = (r.store ?? '').toLowerCase();
        const one = by.get(key) ?? by.set(key, { store: r.store ?? 'No store named', month_cents: 0, year_cents: 0 }).get(key)!;
        one.year_cents += r.cents;
        if (r.month === m) one.month_cents += r.cents;
      }
      const stores = [...by.values()].sort((a, b) => b.year_cents - a.year_cents);
      return { currency: (await setting(CURRENCY)) ?? '$', month: m, year: m.slice(0, 4), month_cents: stores.reduce((n, s) => n + s.month_cents, 0), year_cents: stores.reduce((n, s) => n + s.year_cents, 0), stores };
    },

    /**
     * Money to ask a store for: something bought where there is a price adjustment window, still inside it, and then seen cheaper
     * at the same store (on a later receipt or typed in) or on savings in the store's savings book now. Only what the person has
     * written down is looked at; nothing is looked up. Each is about one purchase, until it is marked as asked.
     */
    async drops(): Promise<Drop[]> {
      const day = today();
      const windows = new Map((await db.all<{ name: string; adjust_days: number }>(`SELECT name, adjust_days FROM stores WHERE ${mine()} AND adjust_days > 0`)).map((s) => [s.name.toLowerCase(), s.adjust_days]));
      if (windows.size === 0) return [];
      const rows = await db.all<PriceRow & { id: number; trip_id: number | null; claimed_on: string | null }>(
        `SELECT id, grocery_id, ingredient_id, label, cents, saved_cents, quantity, unit, store, day, assumed, trip_id, claimed_on FROM prices
         WHERE ${mine()} AND assumed = 0 AND store IS NOT NULL ORDER BY day, id`);
      const book = (await summary()).book.filter((b) => b.state === 'now' && b.store);
      const sameSize = (a: PriceRow, b: PriceRow) => a.quantity === null || b.quantity === null || (a.unit === b.unit && Math.abs(a.quantity - b.quantity) < 1e-9);
      const found: Drop[] = [];
      for (const p of rows) {
        const days = windows.get(p.store!.toLowerCase());
        if (!days || p.claimed_on) continue;
        const claimBy = addDays(p.day, days);
        if (claimBy < day) continue;
        let best: Drop | null = null;
        const consider = (ask: number, now: number, seen: string, because: Drop['because']) => {
          if (ask > 0 && (!best || ask > best.ask_cents)) {
            best = { id: p.id, item: p.label, store: p.store!, bought_on: p.day, paid_cents: p.cents, now_cents: now, ask_cents: ask, seen_on: seen, because, claim_by: claimBy, days_left: dayNumber(claimBy) - dayNumber(day) };
          }
        };
        for (const q of rows) {
          if (q.id <= p.id || q.day < p.day || q.day > claimBy || (q.trip_id !== null && q.trip_id === p.trip_id)) continue;
          if (q.store!.toLowerCase() !== p.store!.toLowerCase() || keyOf(q) !== keyOf(p) || !sameSize(p, q)) continue;
          consider(p.cents - q.cents, q.cents, q.day, 'receipt');
        }
        for (const b of book) {
          if (b.store!.toLowerCase() !== p.store!.toLowerCase() || !sameThing(p.label, b.item)) continue;
          const off = b.cents_off ?? Math.round(p.cents * (b.percent_off ?? 0) / 100);
          consider(off - p.saved_cents, p.cents - (off - p.saved_cents), day, 'book');
        }
        if (best) found.push(best);
      }
      return found.sort((a, b) => a.days_left - b.days_left || b.ask_cents - a.ask_cents);
    },

    /** Say a price was asked back (or is not going to be), so it is not offered again. */
    async claimDrop(id: number): Promise<Drop[]> {
      if (!(await db.get(`SELECT 1 AS x FROM prices WHERE id = ? AND ${mine()}`, [id]))) throw new Problem(404, "That price isn't here anymore. It may have been deleted.");
      await db.run(`UPDATE prices SET claimed_on = ? WHERE id = ? AND ${mine()}`, [today(), id]);
      return this.drops();
    },

    // ---------- the savings book ----------

    /**
     * Type in a store's monthly savings book: one thing to a line ("Coffee 4.00", "Eggs 1.00", "Cereal 20%"), with the days it runs.
     * They are kept as coupons marked as from the book. A thing typed again for the same store and start day is changed, not doubled.
     */
    async addBook(input: { store?: string | null; text?: string | null; starts_on?: string | null; expires_on?: string | null }): Promise<{ added: number; skipped: string[]; summary: Shopping }> {
      const read = readBook(input.text ?? '');
      if (read.lines.length === 0) throw new Problem(400, 'Nothing could be read. Type one thing to a line, with what comes off: Coffee 4.00, or Cereal 20%.');
      const store = clean(input.store, 100);
      const starts = dayOrNull(input.starts_on);
      const expires = dayOrNull(input.expires_on);
      if (starts && expires && expires < starts) throw new Problem(400, 'The book should end after it starts');
      if (store) await joinStores(store);
      const listed = store ? (await storeNamed(db, store))?.name ?? store : null;
      for (const b of read.lines) {
        const same = await db.get<{ id: number }>(
          `SELECT id FROM coupons WHERE ${mine()} AND book = 1 AND LOWER(COALESCE(item, label)) = ? AND COALESCE(store, '') = COALESCE(?, '') AND COALESCE(starts_on, '') = COALESCE(?, '')`,
          [b.item.toLowerCase(), listed, starts]);
        if (same) await db.run('UPDATE coupons SET cents_off = ?, percent_off = ?, expires_on = ? WHERE id = ?', [b.cents_off, b.percent_off, expires, same.id]);
        else {
          await db.run('INSERT INTO coupons (owner_id, label, cents_off, percent_off, store, expires_on, created_at, book, item, starts_on) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
            [owner, b.item, b.cents_off, b.percent_off, listed, expires, stamp(clock()), b.item, starts]);
        }
      }
      return { added: read.lines.length, skipped: read.skipped, summary: await summary() };
    },

    // ---------- coupons ----------

    async addCoupon(input: CouponInput): Promise<Shopping> {
      const v = couponValues(input);
      const target = input.grocery_id != null ? await line(db, input.grocery_id) : null;
      if (target && target.ingredient_id === null) throw new Problem(400, "That line isn't an ingredient Life Is knows, so a coupon can't be tied to it. Leave it for the whole trip and say what it's for.");
      await db.run(
        'INSERT INTO coupons (owner_id, label, ingredient_id, cents_off, percent_off, store, code, expires_on, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [owner, v.label, target?.ingredient_id ?? null, v.money, v.percent, v.store, v.code, v.expires, v.note, stamp(clock())]);
      return summary();
    },

    /** Change a coupon's details. What it's tied to stays. */
    async updateCoupon(id: number, input: CouponInput): Promise<Shopping> {
      const v = couponValues(input);
      await coupon(id);
      await db.run('UPDATE coupons SET label = ?, cents_off = ?, percent_off = ?, store = ?, code = ?, expires_on = ?, note = ? WHERE id = ?',
        [v.label, v.money, v.percent, v.store, v.code, v.expires, v.note, id]);
      return summary();
    },

    async removeCoupon(id: number): Promise<Shopping> {
      await db.run(`DELETE FROM coupons WHERE id = ? AND ${mine()}`, [id]);
      return summary();
    },

    /** Say you're using a coupon on today's shop (it comes off the total), or that you aren't after all. */
    async useCoupon(id: number, using: boolean): Promise<Shopping> {
      await coupon(id);
      await db.run('UPDATE coupons SET used_on = ? WHERE id = ?', [using ? today() : null, id]);
      return summary();
    },
  };
  return sharing(db, owner, (ids) => { reach = ids; }, part);
}

export type ShoppingOf = ReturnType<typeof shopping>;
