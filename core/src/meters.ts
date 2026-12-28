/**
 * Meters: what the power, water and gas meters at home say, the use between readings, and when that use jumps.
 *
 * A meter is the household's: every adult sees it, logs to it, changes it and removes it (like the house wishlist). A kid or a
 * helper does not reach it (server/src/kinds.ts), and no API key, webhook or AI app does. No cost is kept. Nothing is sent anywhere.
 *
 * These tables are not Upkeep's `readings`, which hang on a car or a job and only ever look at the highest number, nor
 * Measures, which are one person's own. Neither can say that a dial started over.
 *
 * Use is the difference between two readings, spread over the days between them. People read meters at uneven gaps, so only use
 * per day is ever compared. Nothing worked out is kept: it all comes from the readings each time, so a reading added late,
 * corrected or removed is right everywhere at once.
 */
import { atomic, type Db, type Queries } from './db.ts';
import { reachOf, within } from './household.ts';
import { Problem } from './problem.ts';
import { addDays, clean, dayNumber, dayOrNull, inOrder, stamp, todayOf, type Clock } from './small.ts';

export type MeterKind = 'power' | 'water' | 'gas';
/** The units each kind of meter comes in, the usual one first. */
export const METER_UNITS: Record<MeterKind, readonly string[]> = {
  power: ['kwh'],
  water: ['gal', 'ccf', 'ft3', 'm3', 'l'],
  gas: ['therm', 'ccf', 'ft3', 'm3'],
};
/** How a unit is written after a number. The pages have their own copy (frontend/src/pages/Meters.jsx). */
export const UNIT_WORDS: Record<string, string> = { kwh: 'kWh', gal: 'gallons', ccf: 'CCF', ft3: 'cubic feet', m3: 'cubic meters', l: 'liters', therm: 'therms' };

export const MAX_METERS = 20;
/** How many of a meter's latest readings are looked at and shown. Every one is in the full download. */
export const RECENT_READINGS = 1000;
const MOST = 1_000_000_000;

// ==================== from readings to use ====================

/** Why a dial says less than before: it went past its highest number and started over, or the meter was replaced. */
export type Restart = 'rolled' | 'replaced';
export type Reading = {
  id: number; day: string; value: number; restart: Restart | null;
  /** For a dial that rolled over: one past its highest number (100000 for a five-digit dial). */
  top: number | null;
};
/** The use from one day to a later one. `amount` is null when it can't be known: the meter was replaced, or a lower reading has not been explained. */
export type Stretch = { from: string; to: string; days: number; amount: number | null };
export type Use = { from: string; to: string; days: number; amount: number; per_day: number };

/** Takes off the dust computers leave on decimals (0.1 + 0.2). */
const tidy = (n: number) => Number(n.toFixed(4));

/**
 * The readings as the dial went: by day, and on one day from the lowest up, because the order they were typed in says
 * nothing about the hour. A reading that started the dial over begins its day again, so an old meter's last number and
 * the new one's first can both be on the day it was replaced.
 */
export function inDialOrder<T extends Reading>(readings: T[]): T[] {
  const typed = [...readings].sort((a, b) => inOrder(a.day, b.day) || a.id - b.id);
  let part = 0;
  const parts = typed.map((r, i) => { if (i > 0 && (typed[i - 1]!.day !== r.day || r.restart)) part += 1; return { r, part }; });
  return parts.sort((a, b) => a.part - b.part || Number(Boolean(b.r.restart)) - Number(Boolean(a.r.restart)) || a.r.value - b.r.value || a.r.id - b.r.id).map((p) => p.r);
}

/** What was used between two readings next to each other. Null: it can't be known. Never below zero. */
export function useBetween(before: Reading, after: Reading): number | null {
  // Replaced: what the old meter counted after its last reading is lost. On the same day that is next to nothing.
  if (after.restart === 'replaced') return before.day === after.day ? 0 : null;
  if (after.value >= before.value) return tidy(after.value - before.value);
  if (after.restart === 'rolled' && after.top !== null && after.top > before.value && after.top > after.value) return tidy(after.top - before.value + after.value);
  return null;
}

/** A reading lower than the one before it, with nobody having said why. */
const unexplained = (before: Reading, after: Reading) => after.restart !== 'replaced' && useBetween(before, after) === null;

/** The use from each day with a reading to the next such day, oldest first. Days are counted on the calendar, so a change of clocks never adds or drops one. */
export function stretchesOf(readings: Reading[]): Stretch[] {
  const list = inDialOrder(readings);
  const out: Stretch[] = [];
  let from: string | null = null;
  let amount: number | null = 0;
  list.forEach((r, i) => {
    if (i > 0) { const use = useBetween(list[i - 1]!, r); amount = use === null || amount === null ? null : amount + use; }
    if (list[i + 1]?.day === r.day) return; // the day's last reading closes it
    if (from !== null) out.push({ from, to: r.day, days: dayNumber(r.day) - dayNumber(from), amount: amount === null ? null : tidy(amount) });
    from = r.day;
    amount = 0;
  });
  return out;
}

/** Stretches put together, from the newest back, until each covers `least` days; oldest first. One that can't be known is never joined over. */
export function joined(stretches: Stretch[], least: number): Use[] {
  const out: Use[] = [];
  let open: Use | null = null;
  const close = () => { if (open) out.push({ ...open, amount: tidy(open.amount), per_day: open.amount / open.days }); open = null; };
  for (const s of [...stretches].reverse()) {
    if (s.amount === null) { close(); continue; }
    open = open ? { ...(open as Use), from: s.from, days: (open as Use).days + s.days, amount: (open as Use).amount + s.amount } : { from: s.from, to: s.to, days: s.days, amount: s.amount, per_day: 0 };
    if (open.days >= least) close();
  }
  close();
  return out.reverse();
}

// ==================== when use jumps: the whole rule ====================
//
// Use has jumped when the latest use per day is at least HALF AGAIN what is usual for that meter, and by more than a tiny amount.
//
//   Latest   the newest readings that cover at least a week, so one laundry day is not a jump. A stretch over 100 days
//            says nothing about now, so then nothing is said.
//   Usual    the middle use per day (the median, each day counting once) over the stretches before that: the last 90 days
//            and at least three stretches, looking back no more than a year. A median is not moved by one odd reading.
//            With under three stretches or 28 days there is no usual, and nothing is said.
//   Season   when the same weeks last year are known (two weeks either side, 28 days of them), their middle use is worked out
//            the same way, and the HIGHER of the two is the usual. So the first cold month is not a jump if last year's was
//            like it, and a household that has used more for months is not told so again because last year was lower.
//   Tiny     the extra has to pass a floor for the unit (about 20 gallons, 3 kWh or 0.3 therms a day), and be more than two of
//            the smallest steps the readings show, because a dial that counts hundreds of cubic feet moves in big steps.
//
// It ends by itself: when use comes back down, or after about six weeks at the new level, which is then the usual.
const RATIO = 1.5;
const FLOOR: Record<string, number> = { kwh: 3, gal: 20, ccf: 0.027, ft3: 2.7, m3: 0.076, l: 76 };
const GAS_FLOOR: Record<string, number> = { therm: 0.3, ccf: 0.3, ft3: 30, m3: 0.85 };
const LATEST_DAYS = 7;
const TOO_LONG = 100;
const USUAL_DAYS = 90;
const USUAL_STRETCHES = 3;
const ENOUGH_DAYS = 28;
const YEAR = 365;
const SEASON_EITHER_SIDE = 14;
/** The front page says nothing about readings older than this: they are not news. */
const FRONT_PAGE_DAYS = 60;
/** How far back the front page has to read for the rule above: the latest stretch, a year before it, and the stretch that reaches past that. */
const FRONT_PAGE_READS = FRONT_PAGE_DAYS + TOO_LONG + YEAR + SEASON_EITHER_SIDE + TOO_LONG;

export type Jump = {
  /** The day of the reading after which use went up. */
  since: string;
  /** Use per day since then, and what is usual. */
  per_day: number; usual: number;
  /** The usual is the same weeks last year, not the last few months. */
  season: boolean;
};

/** The middle use per day, each day counting once. */
function middle(uses: { per_day: number; days: number }[]): number {
  const sorted = [...uses].sort((a, b) => a.per_day - b.per_day);
  const half = sorted.reduce((n, u) => n + u.days, 0) / 2;
  let seen = 0;
  for (const [i, u] of sorted.entries()) {
    seen += u.days;
    if (seen > half) return u.per_day;
    if (seen === half) return (u.per_day + (sorted[i + 1] ?? u).per_day) / 2;
  }
  return 0;
}

/** The latest use, what is usual, and the jump if there is one: the rule above. */
export function lookAtUse(kind: MeterKind, unit: string, readings: Reading[]): { latest: Use | null; usual: number | null; season: boolean; jump: Jump | null } {
  const stretches = stretchesOf(readings);
  const nothing = { latest: null, usual: null, season: false, jump: null };
  if (stretches.length === 0 || stretches.at(-1)!.amount === null) return nothing;
  const weeks = joined(stretches, LATEST_DAYS);
  const latest = weeks.at(-1)!;
  const begins = dayNumber(latest.from);

  const recent: Use[] = [];
  let covered = 0;
  for (const u of weeks.slice(0, -1).reverse()) {
    if (dayNumber(u.to) <= begins - YEAR || (recent.length >= USUAL_STRETCHES && covered >= USUAL_DAYS)) break;
    if (u.days > TOO_LONG) continue;
    recent.push(u);
    covered += u.days;
  }
  const lately = recent.length >= USUAL_STRETCHES && covered >= ENOUGH_DAYS ? middle(recent) : null;

  const open = begins - YEAR - SEASON_EITHER_SIDE;
  const shut = dayNumber(latest.to) - YEAR + SEASON_EITHER_SIDE;
  const then = weeks.filter((u) => u.days <= TOO_LONG && dayNumber(u.to) <= begins)
    .map((u) => ({ per_day: u.per_day, days: Math.min(shut, dayNumber(u.to)) - Math.max(open, dayNumber(u.from)) })).filter((u) => u.days > 0);
  const lastYear = then.length >= 2 && then.reduce((n, u) => n + u.days, 0) >= ENOUGH_DAYS ? middle(then) : null;

  if (lately === null && lastYear === null) return { ...nothing, latest };
  const season = lastYear !== null && (lately === null || lastYear > lately);
  const usual = Math.max(lately ?? 0, lastYear ?? 0);

  const floor = (kind === 'gas' ? GAS_FLOOR : FLOOR)[unit] ?? 0;
  const step = 10 ** -Math.max(...readings.map((r) => (String(r.value).split('.')[1] ?? '').length));
  const high = (u: { per_day: number }) => u.per_day >= usual * RATIO && u.per_day - usual >= floor;
  if (latest.days < LATEST_DAYS || latest.days > TOO_LONG || !high(latest) || (latest.per_day - usual) * latest.days <= 2 * step) return { latest, usual, season, jump: null };

  // Since when: back through the stretches that are high too, then past any calm days at the start of the oldest of them.
  let first = weeks.length - 1;
  while (first > 0 && weeks[first - 1]!.to === weeks[first]!.from && weeks[first - 1]!.days <= TOO_LONG && high(weeks[first - 1]!)) first -= 1;
  const parts = stretches.filter((s) => s.from >= weeks[first]!.from) as (Stretch & { amount: number })[];
  while (parts.length > 1 && !high({ per_day: parts[0]!.amount / parts[0]!.days })) parts.shift();
  const days = parts.reduce((n, s) => n + s.days, 0);
  return { latest, usual, season, jump: { since: parts[0]!.from, per_day: parts.reduce((n, s) => n + s.amount, 0) / days, usual, season } };
}

/** The bars of the chart: the last twelve months, put together by the week or two when there are more than fit a phone. */
export function barsOf(stretches: Stretch[]): Use[] {
  if (stretches.length === 0) return [];
  const from = dayNumber(stretches.at(-1)!.to) - YEAR;
  const year = stretches.filter((s) => dayNumber(s.to) > from);
  const span = dayNumber(year.at(-1)!.to) - dayNumber(year[0]!.from);
  return joined(year, span <= 31 ? 1 : span <= 31 * LATEST_DAYS ? LATEST_DAYS : 14);
}

/** A use per day said short: 184, 12.4, 0.37. The pages have their own copy (frontend/src/pages/Meters.jsx). */
export function roundUse(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 0 : n >= 1 ? 1 : n >= 0.1 ? 2 : 3 });
}

// ==================== the household's meters ====================

export type MeterInput = { kind: string; name: string; unit: string };
export type ReadingInput = {
  value: number; day?: string | null;
  /**
   * What happened when the number is lower than it should be: the dial rolled over, the meter was replaced, or (two on one day) it was
   * read earlier that day. `none` takes back what was said before.
   */
  happened?: string | null;
  /** For a dial that rolled over: the highest number it can show. */
  highest?: number | null;
};
/** Asked, and nothing saved, when the numbers don't follow on: the other reading, and whether the new one is lower than it or higher. */
export type Question = { why: 'lower' | 'higher'; id: number; day: string; value: number; same_day: boolean; /** It may simply have been read earlier that day. */ earlier: boolean; /** The highest number a dial like this one would show. */ highest: number };
export type ReadingView = {
  id: number; day: string; value: number; restart: Restart | null; highest: number | null;
  /** Use since the reading before, and the days it is spread over. Null: the first one, or it can't be known. */
  use: number | null; days: number | null; per_day: number | null;
  /** The reading before, when this one is lower and nobody has said why. */
  ask: Question | null;
};
export type Meter = {
  id: number; kind: MeterKind; name: string; unit: string;
  last: { id: number; day: string; value: number } | null;
  latest: Use | null; usual: number | null; season: boolean;
  /** `seen`: this person has said they've seen it. */
  jump: (Jump & { seen: boolean }) | null;
  /** How many readings are lower than the one before with nobody having said why. */
  asks: number;
  reading_count: number;
};
export type MeterPage = Meter & { bars: Use[]; readings: ReadingView[] };
export type Logged = { saved: boolean; question: Question | null; meter: MeterPage };

type Row = { id: number; kind: MeterKind; name: string; unit: string };
type Placed = Reading & { meter_id: number };
const NOT_HERE = "That meter isn't here anymore. It may have been deleted.";
const READING_COLUMNS = 'id, meter_id, day, value, restart, top';

/** Nines, as many as the number has digits: the highest a dial that shows it can say. */
const highestLike = (value: number) => 10 ** String(Math.floor(value)).length - 1;

/** The front page's lines, in one question however many meters there are: the ones whose use has jumped, less those this adult has seen. */
export async function meterJumps(q: Queries, viewer: number, today: string): Promise<{ id: number; name: string; unit: string; jump: Jump }[]> {
  // Every adult's meters are the household's (household.ts). A House Manual that is turned off takes its Meters with it (features.ts).
  const rows = await q.all<Placed & { name: string; kind: MeterKind; unit: string; seen_to: string | null }>(
    `SELECT r.id, r.meter_id, r.day, r.value, r.restart, r.top, m.name, m.kind, m.unit, s.seen_to
     FROM meter_readings r JOIN meters m ON m.id = r.meter_id LEFT JOIN meter_seen s ON s.meter_id = m.id AND s.user_id = ?
     WHERE r.day >= ? AND m.owner_id IN (SELECT id FROM users WHERE id = ? OR kind = 'adult')
       AND EXISTS (SELECT 1 FROM meter_readings n WHERE n.meter_id = m.id AND n.day >= ?)
       AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'features_off' AND value LIKE '%"manual"%')
     ORDER BY r.meter_id`, [viewer, addDays(today, -FRONT_PAGE_READS), viewer, addDays(today, -FRONT_PAGE_DAYS)]);
  const by = new Map<number, typeof rows>();
  for (const r of rows) { const list = by.get(r.meter_id); if (list) list.push(r); else by.set(r.meter_id, [r]); }
  return [...by.values()].flatMap((list) => {
    const { meter_id, name, kind, unit, seen_to } = list[0]!;
    const { jump } = lookAtUse(kind, unit, list);
    return jump && !wasSeen(jump, seen_to) ? [{ id: meter_id, name, unit, jump }] : [];
  });
}

/** Seen once is seen for as long as it lasts: a jump that had begun by the newest reading when the person said so. A later one is new. */
const wasSeen = (jump: Jump, seenTo: string | null | undefined) => Boolean(seenTo && jump.since <= seenTo);

export function meters(db: Db, viewer: number, clock: Clock = () => new Date()) {
  const readingsOf = (q: Queries, id: number) =>
    q.all<Placed>(`SELECT ${READING_COLUMNS} FROM meter_readings WHERE meter_id = ? ORDER BY day DESC, id DESC LIMIT ?`, [id, RECENT_READINGS]);
  const mine = async (q: Queries, id: number): Promise<Row> => {
    const row = await q.get<Row>(`SELECT id, kind, name, unit FROM meters WHERE id = ? AND ${within('owner_id', await reachOf(q, viewer))}`, [id]);
    if (!row) throw new Problem(404, NOT_HERE);
    return row;
  };
  const myReading = async (q: Queries, id: number): Promise<Placed> => {
    const row = await q.get<Placed>(`SELECT r.id, r.meter_id, r.day, r.value, r.restart, r.top FROM meter_readings r JOIN meters m ON m.id = r.meter_id
      WHERE r.id = ? AND ${within('m.owner_id', await reachOf(q, viewer))}`, [id]);
    if (!row) throw new Problem(404, "That reading isn't here anymore. It may have been deleted.");
    return row;
  };
  const asked = (why: 'lower' | 'higher', other: Reading, lower: number, day: string, earlier = false): Question =>
    ({ why, id: other.id, day: other.day, value: other.value, same_day: other.day === day, earlier, highest: highestLike(Math.max(other.value, lower)) });

  function summary(row: Row, readings: Placed[], count: number, seenTo: string | null): Meter {
    const list = inDialOrder(readings);
    const last = list.at(-1);
    const { jump, ...use } = lookAtUse(row.kind, row.unit, readings);
    return {
      ...row, last: last ? { id: last.id, day: last.day, value: last.value } : null, ...use, jump: jump && { ...jump, seen: wasSeen(jump, seenTo) },
      asks: list.filter((r, i) => i > 0 && unexplained(list[i - 1]!, r)).length, reading_count: count,
    };
  }
  async function seenTo(id: number): Promise<string | null> {
    return (await db.get<{ seen_to: string }>('SELECT seen_to FROM meter_seen WHERE meter_id = ? AND user_id = ?', [id, viewer]))?.seen_to ?? null;
  }
  async function countOf(id: number): Promise<number> {
    return (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM meter_readings WHERE meter_id = ?', [id]))!.n;
  }

  async function page(row: Row): Promise<MeterPage> {
    const readings = await readingsOf(db, row.id);
    const list = inDialOrder(readings);
    const views = list.map((r, i): ReadingView => {
      const before = list[i - 1];
      const use = before ? useBetween(before, r) : null;
      const days = before ? dayNumber(r.day) - dayNumber(before.day) : null;
      return {
        id: r.id, day: r.day, value: r.value,
        // A dial said to have rolled over that no longer reads lower (the one before was corrected) just follows on.
        restart: before && (r.restart === 'replaced' || r.value < before.value) ? r.restart : null, highest: r.top === null ? null : r.top - 1,
        use, days, per_day: use !== null && days ? use / days : null,
        ask: before && unexplained(before, r) ? asked('lower', before, r.value, r.day) : null,
      };
    });
    return { ...summary(row, readings, await countOf(row.id), await seenTo(row.id)), bars: barsOf(stretchesOf(readings)), readings: views.reverse() };
  }

  function checked(input: MeterInput) {
    const name = clean(input.name, 60);
    if (!name) throw new Problem(400, 'Give the meter a name');
    if (!Object.hasOwn(METER_UNITS, input.kind)) throw new Problem(400, 'A meter is for power, water or gas');
    const kind = input.kind as MeterKind;
    if (!METER_UNITS[kind].includes(input.unit)) throw new Problem(400, 'Choose a unit this kind of meter uses');
    return { name, kind, unit: input.unit };
  }

  /** When a reading goes (or moves), what it said about the dial starting over passes to the next one, if that is still where it shows. */
  async function passOn(q: Queries, readings: Placed[], going: Placed): Promise<void> {
    if (!going.restart) return;
    const list = inDialOrder(readings);
    const at = list.findIndex((r) => r.id === going.id);
    const before = list[at - 1];
    const next = list[at + 1];
    if (!before || !next || next.restart || (going.restart === 'rolled' && next.value >= before.value)) return;
    await q.run('UPDATE meter_readings SET restart = ?, top = ? WHERE id = ?', [going.restart, going.top, next.id]);
  }

  /**
   * Fits a reading in among the others, wherever its day falls. When it doesn't follow on (lower than the one before, or higher than
   * the one after), nothing is saved until the person says what happened; `restart` then goes on whichever of the two came later.
   */
  function fit(others: Placed[], input: { value: number; day: string; happened: string | null; highest: number | null }, was: Placed | null, wasBefore: number | null):
    { question: Question } | { own: { restart: Restart | null; top: number | null }; next: { id: number; restart: Restart | null; top: number | null } | null } {
    const { value, day, happened } = input;
    const list = inDialOrder(others);
    const before = list.filter((r) => r.day < day).at(-1);
    const sameDay = list.filter((r) => r.day === day).at(-1);
    const after = list.find((r) => r.day > day);
    const rolledPast = (over: number): { restart: Restart; top: number } => {
      const highest = input.highest ?? highestLike(over);
      if (!Number.isFinite(highest) || highest > MOST * 10 || Math.floor(highest) + 1 <= over) throw new Problem(400, 'The highest number on the dial is at least as high as the reading before it');
      return { restart: 'rolled', top: Math.floor(highest) + 1 };
    };
    // What this reading said before still holds while it follows the same one. So does being the earlier of two on one day.
    const kept = was?.restart && happened === null && wasBefore === ((sameDay ?? before)?.id ?? null) ? was : null;
    const lower = sameDay && value < sameDay.value ? sameDay : before && value < before.value ? before : null;
    const higher = !lower && after && !after.restart && value > after.value ? after : null;
    const mayBeEarlier = Boolean(lower && lower === sameDay && value >= (before?.value ?? 0));
    const wasEarlier = Boolean(was && !was.restart && was.day === day && sameDay && was.value <= sameDay.value);

    let own: { restart: Restart | null; top: number | null } = { restart: null, top: null };
    let next: { id: number; restart: Restart | null; top: number | null } | null = null;
    if (higher) {
      if (happened === 'rolled') next = { id: higher.id, ...rolledPast(value) };
      else if (happened === 'replaced') next = { id: higher.id, restart: 'replaced', top: null };
      else return { question: asked('higher', higher, value, day) };
    } else if (happened === 'replaced') own = { restart: 'replaced', top: null };
    else if (lower) {
      if (happened === 'rolled') own = rolledPast(lower.value);
      else if (mayBeEarlier && (happened === 'earlier' || wasEarlier)) { /* both stay, in the order of the dial */ }
      else if (kept) own = kept.restart === 'rolled' ? { restart: 'rolled', top: Math.max(kept.top ?? 0, highestLike(lower.value) + 1) } : { restart: 'replaced', top: null };
      else return { question: asked('lower', lower, value, day, mayBeEarlier) };
    } else if (kept?.restart === 'replaced') own = { restart: 'replaced', top: null };
    // Found to have started over before the reading that said so: that one now just follows on.
    if (happened !== null && own.restart && after?.restart && after.value >= value) next = { id: after.id, restart: null, top: null };
    return { own, next };
  }

  function typed(input: ReadingInput) {
    const { value } = input;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MOST) throw new Problem(400, 'A reading is the number on the dial, zero or more');
    const day = dayOrNull(input.day) ?? todayOf(clock);
    if (day > todayOf(clock)) throw new Problem(400, "That day hasn't come yet. Pick today or an earlier day.");
    const happened = input.happened || null;
    if (happened !== null && !['rolled', 'replaced', 'earlier', 'none'].includes(happened)) throw new Problem(400, 'Say what happened: the dial started over, or the meter was replaced');
    return { value: tidy(value), day, happened, highest: input.highest ?? null };
  }

  return {
    /** The household's meters, in the order they were added, each with its last reading and its use. */
    async list(): Promise<Meter[]> {
      const rows = await db.all<Row>(`SELECT id, kind, name, unit FROM meters WHERE ${within('owner_id', await reachOf(db, viewer))} ORDER BY id`);
      const out: Meter[] = [];
      for (const row of rows) out.push(summary(row, await readingsOf(db, row.id), await countOf(row.id), await seenTo(row.id)));
      return out;
    },

    async get(id: number): Promise<MeterPage> { return page(await mine(db, id)); },

    async create(input: MeterInput): Promise<MeterPage> {
      const m = checked(input);
      const count = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM meters WHERE ${within('owner_id', await reachOf(db, viewer))}`))!.n;
      if (count >= MAX_METERS) throw new Problem(400, `Life Is keeps ${MAX_METERS} meters at most`);
      const made = await db.run('INSERT INTO meters (owner_id, kind, name, unit, created_at) VALUES (?, ?, ?, ?, ?)', [viewer, m.kind, m.name, m.unit, stamp(clock())]);
      return page({ id: made.lastId, ...m });
    },

    /** Changing the unit changes only what the numbers are called: they stay as they were read. */
    async update(id: number, input: MeterInput): Promise<MeterPage> {
      await mine(db, id);
      const m = checked(input);
      await db.run('UPDATE meters SET kind = ?, name = ?, unit = ? WHERE id = ?', [m.kind, m.name, m.unit, id]);
      return page({ id, ...m });
    },

    /** Takes a meter away with its readings. Both wait in the trash (server/src/trashRoutes.ts). */
    async remove(id: number): Promise<void> {
      await mine(db, id);
      await db.run('DELETE FROM meters WHERE id = ?', [id]);
    },

    /** Logs what the dial says on a day, today or an earlier one. The same number twice on one day is kept once. */
    async log(id: number, input: ReadingInput): Promise<Logged> {
      const row = await mine(db, id);
      const r = typed(input);
      const question = await atomic(db, async (tx) => {
        const others = await readingsOf(tx, id);
        if (r.happened === null && others.some((o) => o.day === r.day && o.value === r.value)) return null;
        const place = fit(others, r, null, null);
        if ('question' in place) return place.question;
        await tx.run('INSERT INTO meter_readings (meter_id, day, value, restart, top, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, r.day, r.value, place.own.restart, place.own.top, stamp(clock())]);
        if (place.next) await tx.run('UPDATE meter_readings SET restart = ?, top = ? WHERE id = ?', [place.next.restart, place.next.top, place.next.id]);
        return null;
      });
      return { saved: question === null, question, meter: await page(row) };
    },

    /** Corrects a reading, or says what happened at one that is lower than the one before (the same number, with `happened`). */
    async changeReading(readingId: number, input: ReadingInput): Promise<Logged> {
      const was = await myReading(db, readingId);
      const row = await mine(db, was.meter_id);
      const r = typed(input);
      const question = await atomic(db, async (tx) => {
        const all = await readingsOf(tx, row.id);
        const list = inDialOrder(all);
        const at = list.findIndex((o) => o.id === was.id);
        const wasBefore = list[at - 1]?.id ?? null;
        const place = fit(all.filter((o) => o.id !== was.id), r, was, wasBefore);
        if ('question' in place) return place.question;
        // Moved to another spot: the reading that now follows on from the old one says it instead.
        const now = inDialOrder([...all.filter((o) => o.id !== was.id), { ...was, day: r.day, value: r.value, ...place.own }]);
        if ((now[now.findIndex((o) => o.id === was.id) - 1]?.id ?? null) !== wasBefore) await passOn(tx, all, was);
        await tx.run('UPDATE meter_readings SET day = ?, value = ?, restart = ?, top = ? WHERE id = ?', [r.day, r.value, place.own.restart, place.own.top, was.id]);
        if (place.next) await tx.run('UPDATE meter_readings SET restart = ?, top = ? WHERE id = ?', [place.next.restart, place.next.top, place.next.id]);
        return null;
      });
      return { saved: question === null, question, meter: await page(row) };
    },

    async removeReading(readingId: number): Promise<MeterPage> {
      const was = await myReading(db, readingId);
      const row = await mine(db, was.meter_id);
      await atomic(db, async (tx) => {
        await passOn(tx, await readingsOf(tx, row.id), was);
        await tx.run('DELETE FROM meter_readings WHERE id = ?', [readingId]);
      });
      return page(row);
    },

    /** This person has seen the jump: it leaves their front page and the top of the meter's page until use settles and jumps again. */
    async seen(id: number): Promise<MeterPage> {
      const row = await mine(db, id);
      const newest = (await db.get<{ day: string | null }>('SELECT MAX(day) AS day FROM meter_readings WHERE meter_id = ?', [id]))?.day;
      if (newest) {
        await db.run(`INSERT INTO meter_seen (meter_id, user_id, seen_to) VALUES (?, ?, ?)
          ON CONFLICT(meter_id, user_id) DO UPDATE SET seen_to = excluded.seen_to`, [id, viewer, newest]);
      }
      return page(row);
    },
  };
}
export type Meters = ReturnType<typeof meters>;
