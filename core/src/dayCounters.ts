/**
 * Day counts: a name and a day. A past day reads as the time since ("Haircut, 6 weeks ago"), a day ahead as the time until
 * ("12 days until the trip"), and today as today. It is one kind of thing: when a day ahead passes, it simply starts
 * reading as time since, and it stays until someone removes it. Nothing here is ever due, late or reminded about; a thing
 * that comes due belongs in Upkeep.
 *
 * A counter is seen only by the person who made it until they share it (`just_me`, the same as a calendar event). A shared one is
 * seen and changed by every adult, and looked at by a kid (server/src/kinds.ts); only its maker says whether it is shared.
 * No API key, webhook or AI app reaches it, and it sends no reminders.
 *
 * What the pages are given is the count and its unit (`howFar`); the words around them are the pages', in the chosen language.
 */
import type { Db } from './db.ts';
import { shown } from './displayName.ts';
import { reachOf, seenWhere } from './household.ts';
import { Problem } from './problem.ts';
import { clean, dayNumber, inOrder, stamp, todayOf, type Clock } from './small.ts';

export const MAX_DAY_COUNTERS = 100;
const MAX_NAME = 100;
const FIRST_DAY = '1900-01-01';
const LAST_DAY = '2199-12-31';

export type HowFar = {
  when: 'since' | 'today' | 'until';
  /** How many of `unit`; 0 only today. */
  n: number;
  unit: 'day' | 'week' | 'month' | 'year';
};
export type DayCounter = HowFar & {
  id: number; name: string; day: string; just_me: boolean; mine: boolean;
  /** Who added it, when that is someone else. */
  added_by: string | null;
  /** It was set to today with "Again today", and can be put back to the day it had. */
  can_undo: boolean;
};
export type DayCountersView = { can_change: boolean; counters: DayCounter[] };
export type DayCounterInput = { name: string; day: string; just_me?: boolean };

type Row = { id: number; owner_id: number; name: string; day: string; day_before: string | null; just_me: number; added: string | null };

/**
 * Whole calendar months from one day to a later one, the way a person counts them: March 5 to April 5 is one. From the 31st, a
 * shorter month's last day completes it, so January 31 to February 28 is one, and February 29 to February 28 a year later is twelve.
 */
export function wholeMonths(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = to.split('-').map(Number) as [number, number, number];
  const lastOfMonth = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return (ty - fy) * 12 + (tm - fm) - (td < fd && td !== lastOfMonth ? 1 : 0);
}

/**
 * How far a day is from today, as a person would say it. Both are calendar days, so clocks changing never matters.
 *
 * Only whole ones are counted, so it never says more time than there is:
 * - since: days to 13, weeks until two months have passed, then months, then years.
 * - until: the exact days until it is two months away (a day that is close is never rounded), then months, then years.
 * - from one year up to two, months ("14 months"), because "1 year" could be off by nearly another.
 */
export function howFar(day: string, today: string): HowFar {
  const days = dayNumber(today) - dayNumber(day);
  if (days === 0) return { when: 'today', n: 0, unit: 'day' };
  const when = days > 0 ? 'since' : 'until';
  const apart = Math.abs(days);
  const months = days > 0 ? wholeMonths(day, today) : wholeMonths(today, day);
  if (months < 2) return when === 'since' && apart >= 14 ? { when, n: Math.floor(apart / 7), unit: 'week' } : { when, n: apart, unit: 'day' };
  if (months < 24 && months !== 12) return { when, n: months, unit: 'month' };
  return { when, n: Math.floor(months / 12), unit: 'year' };
}

/** The SQL for "this person sees this counter": one place, so Home asks the same question. */
export const counterSeen = (person: number, reach: number[]): string => seenWhere('c.owner_id', 'c.just_me', person, reach);

export function dayCounters(db: Db, person: number, clock: Clock = () => new Date()) {
  const seen = async (): Promise<string> => counterSeen(person, await reachOf(db, person));
  const asCounter = (row: Row, today: string): DayCounter => ({
    id: row.id, name: row.name, day: row.day, ...howFar(row.day, today), just_me: row.just_me === 1, mine: row.owner_id === person,
    added_by: row.owner_id === person ? null : row.added, can_undo: row.day_before !== null && row.day === today,
  });
  const COLUMNS = `c.id, c.owner_id, c.name, c.day, c.day_before, c.just_me, ${shown('u')} AS added FROM day_counters c JOIN users u ON u.id = c.owner_id`;

  async function one(id: number): Promise<Row> {
    const row = await db.get<Row>(`SELECT ${COLUMNS} WHERE c.id = ? AND ${await seen()}`, [id]);
    if (!row) throw new Problem(404, "That day count isn't here anymore. It may have been removed.");
    return row;
  }
  function checked(input: DayCounterInput): { name: string; day: string } {
    const name = clean(input.name, MAX_NAME);
    if (!name) throw new Problem(400, 'Give it a name, like Haircut');
    dayNumber(input.day);
    if (input.day < FIRST_DAY || input.day > LAST_DAY) throw new Problem(400, 'Pick a day between 1900 and 2199');
    return { name, day: input.day };
  }

  /** Today first, then the days ahead, soonest first, then the past, latest first. */
  async function list(): Promise<DayCounter[]> {
    const today = todayOf(clock);
    const rows = await db.all<Row>(`SELECT ${COLUMNS} WHERE ${await seen()}`);
    const place = { today: 0, until: 1, since: 2 };
    return rows.map((row) => asCounter(row, today)).sort((a, b) => place[a.when] - place[b.when]
      || (a.when === 'since' ? inOrder(b.day, a.day) : inOrder(a.day, b.day)) || a.id - b.id);
  }

  return {
    list,

    async view(): Promise<DayCountersView> {
      const me = await db.get<{ kind: string }>('SELECT kind FROM users WHERE id = ?', [person]);
      return { can_change: me?.kind === 'adult', counters: await list() };
    },

    /** Only the person who makes it sees it, unless they say otherwise. */
    async add(input: DayCounterInput): Promise<DayCounter> {
      const { name, day } = checked(input);
      const count = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM day_counters WHERE owner_id = ?', [person]))!.n;
      if (count >= MAX_DAY_COUNTERS) throw new Problem(400, `You can keep ${MAX_DAY_COUNTERS} day counts at most. Remove some you're done with.`);
      const made = await db.run('INSERT INTO day_counters (owner_id, name, day, just_me, created_at) VALUES (?, ?, ?, ?, ?)',
        [person, name, day, input.just_me === false ? 0 : 1, stamp(clock())]);
      return asCounter(await one(made.lastId), todayOf(clock));
    },

    async change(id: number, input: DayCounterInput): Promise<DayCounter> {
      const before = await one(id);
      const { name, day } = checked(input);
      // Only the one who made it says whether it is just for them. Left out, it stays as it was.
      const justMe = before.owner_id === person && input.just_me !== undefined ? (input.just_me ? 1 : 0) : before.just_me;
      // A day picked by hand is the new day: there is no "again today" left to undo.
      await db.run('UPDATE day_counters SET name = ?, day = ?, just_me = ?, day_before = CASE WHEN day = ? THEN day_before ELSE NULL END WHERE id = ?',
        [name, day, justMe, day, id]);
      return asCounter(await one(id), todayOf(clock));
    },

    /** It happened again today. The day it had is kept, so this can be undone. A second tap changes nothing. */
    async again(id: number): Promise<DayCounter> {
      const before = await one(id);
      const today = todayOf(clock);
      if (before.day > today) throw new Problem(400, "That day hasn't come yet. Choose Change to set another day.");
      await db.run('UPDATE day_counters SET day_before = day, day = ? WHERE id = ? AND day < ?', [today, id, today]);
      return asCounter(await one(id), today);
    },

    /** Takes "again today" back: the counter has its earlier day again. Nothing to take back changes nothing. */
    async undoAgain(id: number): Promise<DayCounter> {
      await one(id);
      await db.run('UPDATE day_counters SET day = day_before, day_before = NULL WHERE id = ? AND day_before IS NOT NULL', [id]);
      return asCounter(await one(id), todayOf(clock));
    },

    /** Take one away. It waits in the trash (server/src/trashRoutes.ts). */
    async remove(id: number): Promise<void> {
      await one(id);
      await db.run('DELETE FROM day_counters WHERE id = ?', [id]);
    },
  };
}
export type DayCounters = ReturnType<typeof dayCounters>;
