/**
 * Upkeep: the jobs that come round again. The furnace filter every three months, the gutters every autumn,
 * the oil every 5,000 miles or six months, whichever comes first.
 *
 * A job can be for one of your things (the car, the furnace), needs some of your things as tools, and uses
 * some up as supplies. Doing it is kept: the day, who did it, a reading if it goes by one, the time and the
 * cost. Each tool's history says it was used for the job; each supply comes out of what you have, and one
 * that runs low goes on the shopping list; the cost can go into the month's spending.
 *
 * A reading (an odometer, an hour meter) is kept on the thing it's read from, so every job for the car knows
 * the car's miles, however they were last read.
 *
 * A job is its owner's. Given to someone else in the household (assigned_to), it shows in their upkeep too,
 * and they can do it; its tools and supplies are still the owner's things.
 */
import { allIn, atomic, type Db, type Queries, type Value } from './db.ts';
import { noteHistory, placePath } from './history.ts';
import { MONTHS } from './holidayDates.ts';
import { inventory } from './inventory.ts';
import { kitchen } from './kitchen.ts';
import { money } from './money.ts';
import { shown } from './displayName.ts';
import { mustBeInCharge } from './household.ts';
import { Problem } from './problem.ts';
import { attachTags, onlyTagged, setByNames, unlink, type TagRef } from './tags.ts';
import { addDays, clean, dayNumber, dayOrNull, labelKey, rounded, stamp, todayOf, type Clock } from './small.ts';
import { CAN_TAKE_TURNS, giveTurn, leaveTurns, turnAfter, turnHolder, turnKeys, turnNow, turnsHere } from './turnKeys.ts';
import * as units from './units.ts';

export const EVERY_UNITS = ['day', 'week', 'month', 'year'] as const;
export type EveryUnit = (typeof EVERY_UNITS)[number];
export type DueState = 'overdue' | 'due' | 'soon' | 'later' | 'unscheduled';

export const JOB_KINDS = ['job', 'bill', 'renewal', 'chore'] as const;
export type JobKind = (typeof JOB_KINDS)[number];
/** A bill or a renewal stays on its date: rent is due on the 1st however late last month's was paid. */
const anchored = (kind: JobKind) => kind === 'bill' || kind === 'renewal';

export type JobInput = {
  name: string;
  /** A job around the home (the default), a bill, a renewal, or a chore. Left out: unchanged. */
  kind?: string | null;
  /** What a bill or a renewal costs each time. */
  amount_cents?: number | null;
  /** What a chore is worth to whoever does it. */
  points?: number | null;
  /** A bill that pays itself: it's a reminder that money is about to leave, not something to do. */
  autopay?: boolean;
  /** The landlord's job to fix: it says "Ask the landlord" in place of Done (see renters.ts). Left out: unchanged. */
  landlord?: boolean;
  /** The pet this care is for. Left out: unchanged. */
  pet_id?: number | null;
  /** Someone in the household without a sign-in who usually does it. Left out: unchanged. */
  assigned_member?: number | null;
  /**
   * A chore that takes turns: the people it goes round, in order, as "m3" (a household member) or "u5" (a sign-in).
   * The turn moves to the next one only when it is done. Null or empty: no turns. Left out: unchanged. While it takes turns,
   * `assigned_to` and `assigned_member` do not move the turn (a page may be behind): `setTurn` does.
   */
  turns?: string[] | null;
  activity?: string | null;
  /** The thing the job is for: the car, the furnace. */
  item_id?: number | null;
  every_n?: number | null;
  every_unit?: string | null;
  every_reading?: number | null;
  reading_unit?: string | null;
  /** When it's first due, if it has never been done. */
  first_due?: string | null;
  assigned_to?: number | null;
  steps?: string | null;
  note?: string | null;
  /** The tools it needs: your things, by id. Left out: unchanged. */
  tools?: number[];
  /** What it uses up. Left out: unchanged. */
  supplies?: { item_id: number; quantity?: number | null; unit?: string | null }[];
  /** When it was last done before it was kept here, so the next time is known from the start. Only when making one. */
  last_done?: { day: string; reading?: number | null } | null;
};
export type DoneInput = {
  day?: string | null; reading?: number | null; minutes?: number | null; cost_cents?: number | null; note?: string | null;
  /** Done by someone in the household without a sign-in, rather than by the person marking it. */
  by_member?: number | null;
  /** Done by someone else with a sign-in (an adult or a helper), said by an adult. */
  by_user?: number | null;
  /** The person marking it said they did it themselves: it does not go to the household member the chore was given to. */
  by_me?: boolean;
  /** Put the cost into the month's spending, in this category (or none). */
  spend?: { category_id?: number | null } | null;
};

export type Due = {
  state: DueState;
  /** The day it's next due by time, or null. */
  next_day: string | null;
  /** Days until then: below 0 is late. */
  days_left: number | null;
  /** The reading it's next due at, the latest reading, and how far off that is. */
  next_reading: number | null;
  latest_reading: number | null;
  reading_left: number | null;
  /** A bill or renewal that has no date yet and was never paid: the person is to set the date. Not late. */
  needs_date?: true;
};
export type JobTool = { id: number; name: string; icon: string | null; place: string | null };
export type JobSupply = { id: number; item_id: number; name: string; quantity: number | null; unit: string | null; amount: string; have: string; low: boolean; place: string | null };
export type DoneRecord = { id: number; day: string; by: string | null; reading: number | null; minutes: number | null; cost_cents: number | null; points: number | null; money_entry_id: number | null; note: string | null };
export type Job = {
  id: number;
  name: string;
  kind: JobKind;
  amount_cents: number | null;
  points: number | null;
  autopay: boolean;
  /** The landlord's job. `asked_on` is when the landlord was asked, `fixed_on` when it was fixed, `asked_days` how long ago it was asked while it is not fixed yet. */
  landlord: boolean;
  asked_on: string | null;
  fixed_on: string | null;
  asked_days: number | null;
  pet: { id: number; name: string } | null;
  /** Someone without a sign-in who usually does it. */
  member: { id: number; name: string } | null;
  activity: string | null;
  /** Whether the person asking owns it (and so can change it). */
  mine: boolean;
  owner: string;
  item: { id: number; name: string; place: string | null } | null;
  every: { n: number; unit: EveryUnit } | null;
  every_reading: number | null;
  reading_unit: string | null;
  first_due: string | null;
  /** The day of the month (29 to 31) a bill or renewal really falls on, kept when a short month moved its date back; null when there is none. */
  due_day: number | null;
  assigned_to: { id: number; name: string } | null;
  /**
   * The people a chore takes turns between, in order (`key` is "m3" or "u5", `you` is the person asking), or null. Whose turn it is
   * now is `member` or `assigned_to`.
   */
  turns: { key: string; name: string; you: boolean }[] | null;
  steps: string | null;
  note: string | null;
  tools: JobTool[];
  supplies: JobSupply[];
  due: Due;
  last_done: { day: string; reading: number | null } | null;
  tag_list: TagRef[];
};
export type DoneResult = { job: Job; done: DoneRecord[]; to_buy: string[]; check_by_hand: string[]; /** False when it was already done that day, so nothing was added. */ added: boolean };

type JobRow = {
  id: number; owner_id: number; owner: string; name: string; activity: string | null; item_id: number | null;
  every_n: number | null; every_unit: EveryUnit | null; every_reading: number | null; reading_unit: string | null;
  first_due: string | null; due_day: number | null; assigned_to: number | null; assigned_name: string | null; steps: string | null; note: string | null;
  kind: JobKind; amount_cents: number | null; points: number | null; autopay: number; pet_id: number | null; pet_name: string | null;
  landlord: number; asked_on: string | null; fixed_on: string | null;
  assigned_member: number | null; member_name: string | null; turns: string | null; turn_from: string | null; made_on: string | null; created_at: string;
  /** For a license's renewal: the day the license runs out (read in the same question, so a page asks nothing more). */
  license_expires: string | null;
};

/** The most people a chore can take turns between. */
export const MAX_TURNS = 12;

const MAX_TOOLS = 40;
const MAX_SUPPLIES = 40;
/** "Nov 17", with the year only when it is not this one. */
export function shortDay(day: string, today: string): string {
  const [year, month, date] = day.split('-');
  return `${MONTHS[Number(month) - 1]!.slice(0, 3)} ${Number(date)}${year === today.slice(0, 4) ? '' : `, ${year}`}`;
}

/** An everyday job (not a bill or renewal) that was never done and has no date of its own: its "due" day is only the day it was added. */
export function neverDone(job: { kind: string; last_done?: unknown; first_due?: string | null; due: { next_reading: number | null } }): boolean {
  return job.kind !== 'bill' && job.kind !== 'renewal' && 'last_done' in job && !job.last_done && !job.first_due && job.due.next_reading === null;
}

/**
 * A late job in words, by the day it was due and never a count of days: "Was due Nov 17", "Past due since Nov 17" for a bill or a
 * renewal, or the reading it passed. The year is there only when it is not this one. Null when it is not late.
 */
export function lateWords(job: { kind: string; reading_unit: string | null; last_done?: unknown; first_due?: string | null; due: { state: DueState; days_left: number | null; next_day: string | null; next_reading: number | null } }, today: string): string | null {
  const d = job.due;
  if (d.state !== 'overdue') return null;
  // An everyday job never done (and with no date of its own) says so, not a day it was "due" (owner, Dec 26, 2026).
  if (neverDone(job)) return 'Not done yet';
  if (d.days_left !== null && d.days_left < 0 && d.next_day) {
    return `${job.kind === 'bill' || job.kind === 'renewal' ? 'Past due since' : 'Was due'} ${shortDay(d.next_day, today)}`;
  }
  return d.next_reading === null ? 'Past its reading' : `Past its ${d.next_reading.toLocaleString('en-US')}${job.reading_unit ? ` ${job.reading_unit}` : ''}`;
}

const ORDER: DueState[] = ['overdue', 'due', 'soon', 'later', 'unscheduled'];
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A day a number of days, weeks, months or years on. The 31st a month on is the month's last day.
 * `anchor` is the day of the month a bill really falls on (29 to 31), kept when it has been moved to a short month's last day:
 * Jan 31 goes to Feb 28 and then to Mar 31, not Mar 28.
 */
export function addInterval(day: string, n: number, unit: EveryUnit, anchor?: number | null): string {
  if (unit === 'day') return addDays(day, n);
  if (unit === 'week') return addDays(day, n * 7);
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const total = m - 1 + (unit === 'month' ? n : n * 12);
  const year = y + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${pad(month + 1)}-${pad(Math.min(Math.max(d, anchor ?? 0), last))}`;
}

/** The day of the month to remember for a due day: only the 29th to the 31st can be pushed back by a short month. */
const anchorOf = (day: string | null | undefined): number | null => { const d = Number(day?.slice(8, 10)); return d >= 29 && d <= 31 ? d : null; };

/** How many days ahead "soon" is: two weeks, or a quarter of the time between, whichever is shorter. */
function soonWindow(n: number, unit: EveryUnit): number {
  const days = n * { day: 1, week: 7, month: 30, year: 365 }[unit];
  return Math.max(1, Math.min(14, Math.round(days / 4)));
}

/**
 * When a job is next due, and how pressing that is: by time, by reading, or by whichever comes first.
 * `last` is the last time it was done; `latest` the latest reading of what it goes by.
 */
export function dueOf(job: Pick<JobRow, 'every_n' | 'every_unit' | 'every_reading' | 'first_due'> & { kind?: JobKind; autopay?: number | boolean; due_day?: number | null; since?: string | null; expires?: string | null }, last: { day: string; reading: number | null } | null, latest: number | null, today: string): Due {
  const out: Due = { state: 'unscheduled', next_day: null, days_left: null, next_reading: null, latest_reading: latest, reading_left: null };
  const states: DueState[] = [];
  // A bill or renewal with no date and never paid: its date is the person's to set. It is not late, and it is
  // not quietly due a year off either; it says so, until they give it a date.
  // A renewal with no round to it, once renewed, asks for its next date too: a renewal comes round again, so it is not "no schedule".
  if (anchored(job.kind ?? 'job') && !job.first_due && (!last || (job.kind === 'renewal' && !job.every_n))) { out.needs_date = true; return out; }
  if (job.every_n && job.every_unit) {
    // A bill or renewal is due on its own date; anything else, so long after it was last done.
    // A job with no dates at all is counted from the day it was added, so it ages ("Was due Dec 18") rather than staying "Due today".
    const isAnchored = anchored(job.kind ?? 'job');
    out.next_day = isAnchored && job.first_due ? job.first_due : last ? addInterval(last.day, job.every_n, job.every_unit) : (job.first_due ?? (job.since && job.since < today ? job.since : today));
    // A bill that pays itself is never late: once its day passes, it shows its next one (whole rounds on, so its dates do not change).
    if (isAnchored && job.first_due && job.autopay && out.next_day < today) {
      const anchor = job.due_day ?? anchorOf(job.first_due);
      for (let k = 1; k < 5000 && out.next_day < today; k += 1) out.next_day = addInterval(job.first_due, k * job.every_n, job.every_unit, anchor);
    }
    out.days_left = dayNumber(out.next_day) - dayNumber(today);
    states.push(out.days_left < 0 ? 'overdue' : out.days_left === 0 ? 'due' : out.days_left <= soonWindow(job.every_n, job.every_unit) ? 'soon' : 'later');
  }
  // A license renewal starts its reminder on its lead day, but it is only due or coming up until the license runs out.
  if (job.kind === 'renewal' && job.expires && job.first_due && job.first_due < today && job.first_due <= job.expires) {
    out.next_day = job.expires;
    out.days_left = dayNumber(job.expires) - dayNumber(today);
    states.length = 0;
    states.push(out.days_left < 0 ? 'overdue' : 'due');
  }
  if (job.every_reading) {
    // Without a reading from when it was last done, the next is counted from the earliest reading known.
    const from = last?.reading ?? null;
    if (from !== null) out.next_reading = rounded(from + job.every_reading, 2);
    if (out.next_reading !== null && latest !== null) {
      out.reading_left = rounded(out.next_reading - latest, 2);
      states.push(out.reading_left < 0 ? 'overdue' : out.reading_left === 0 ? 'due' : out.reading_left <= job.every_reading * 0.1 ? 'soon' : 'later');
    } else if (!job.every_n) {
      states.push('later');
    }
  }
  if (states.length) out.state = states.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0]!;
  else if (job.first_due) {
    out.next_day = job.first_due;
    out.days_left = dayNumber(job.first_due) - dayNumber(today);
    out.state = out.days_left < 0 ? 'overdue' : out.days_left === 0 ? 'due' : out.days_left <= 14 ? 'soon' : 'later';
  }
  return out;
}

/** Common upkeep around a home, to start from. Each is only a suggestion: every part can be changed. */
export const STARTER_JOBS: { name: string; activity: string; kind?: JobKind; points?: number; every_n?: number; every_unit?: EveryUnit; every_reading?: number; reading_unit?: string; steps?: string }[] = [
  { name: 'Rent or mortgage', activity: 'Home', kind: 'bill', every_n: 1, every_unit: 'month' },
  { name: 'Electricity', activity: 'Home', kind: 'bill', every_n: 1, every_unit: 'month' },
  { name: 'Internet', activity: 'Home', kind: 'bill', every_n: 1, every_unit: 'month' },
  { name: 'Phone', activity: 'Home', kind: 'bill', every_n: 1, every_unit: 'month' },
  { name: 'Car registration', activity: 'Car', kind: 'renewal', every_n: 1, every_unit: 'year' },
  { name: 'Car insurance', activity: 'Car', kind: 'renewal', every_n: 6, every_unit: 'month' },
  { name: 'Home or renters insurance', activity: 'Home', kind: 'renewal', every_n: 1, every_unit: 'year' },
  { name: 'Passport', activity: 'Papers', kind: 'renewal', every_n: 10, every_unit: 'year' },
  { name: "Driver's license", activity: 'Papers', kind: 'renewal', every_n: 4, every_unit: 'year' },
  { name: 'Take out the trash', activity: 'Chores', kind: 'chore', points: 2, every_n: 1, every_unit: 'week' },
  { name: 'Vacuum', activity: 'Chores', kind: 'chore', points: 3, every_n: 1, every_unit: 'week' },
  { name: 'Clean the bathroom', activity: 'Chores', kind: 'chore', points: 5, every_n: 1, every_unit: 'week' },
  { name: 'Do the dishes', activity: 'Chores', kind: 'chore', points: 1, every_n: 1, every_unit: 'day' },
  { name: 'Tidy your room', activity: 'Chores', kind: 'chore', points: 2, every_n: 1, every_unit: 'week' },
  { name: 'Change the furnace filter', activity: 'Home maintenance', every_n: 3, every_unit: 'month', steps: 'Turn the system off.\nNote the size printed on the old filter.\nArrow on the new one points toward the furnace.' },
  { name: 'Test the smoke and CO alarms', activity: 'Home maintenance', every_n: 1, every_unit: 'month' },
  { name: 'Replace smoke alarm batteries', activity: 'Home maintenance', every_n: 1, every_unit: 'year' },
  { name: 'Clean the gutters', activity: 'Home maintenance', every_n: 6, every_unit: 'month' },
  { name: 'Flush the water heater', activity: 'Home maintenance', every_n: 1, every_unit: 'year' },
  { name: 'Clean the dryer vent', activity: 'Home maintenance', every_n: 1, every_unit: 'year' },
  { name: 'Clean the fridge coils', activity: 'Home maintenance', every_n: 1, every_unit: 'year' },
  { name: 'Service the air conditioning', activity: 'Home maintenance', every_n: 1, every_unit: 'year' },
  { name: 'Change the oil', activity: 'Car', every_n: 6, every_unit: 'month', every_reading: 5000, reading_unit: 'miles' },
  { name: 'Rotate the tires', activity: 'Car', every_reading: 6000, reading_unit: 'miles' },
  { name: 'Check the tire pressure', activity: 'Car', every_n: 1, every_unit: 'month' },
  { name: 'Sharpen the mower blade', activity: 'Garden', every_n: 1, every_unit: 'year' },
];

/** One job in a ready-made set. `on` is the day or days of the year it falls on, as [month, day]; left out, the person sets the date. */
type SetJob = { name: string; activity: string; kind?: JobKind; every_n?: number; every_unit?: EveryUnit; every_reading?: number; reading_unit?: string; steps?: string; note?: string; on?: [number, number][] };
type SetDef = { slug: string; name: string; about: string; jobs: SetJob[] };

const YEAR = { every_n: 1, every_unit: 'year' } as const;
const SET_DEFS: SetDef[] = [
  { slug: 'house', name: 'Around the house', about: 'Alarms, filters, gutters, the furnace and the pipes before winter.', jobs: [
    { name: 'Test the smoke and CO alarms', activity: 'Home maintenance', every_n: 1, every_unit: 'month', note: 'Press the test button on each one.' },
    { name: 'Change smoke alarm batteries (spring)', activity: 'Home maintenance', ...YEAR, on: [[3, 8]], note: 'Clocks go forward the second Sunday in March. Alarms with sealed batteries have none to change: replace the whole alarm when it says to, about every 10 years.' },
    { name: 'Change smoke alarm batteries (fall)', activity: 'Home maintenance', ...YEAR, on: [[11, 1]], note: 'Clocks go back the first Sunday in November. Alarms with sealed batteries have none to change.' },
    { name: 'Change the furnace filter', activity: 'Home maintenance', every_n: 3, every_unit: 'month', steps: 'Turn the system off.\nNote the size printed on the old filter.\nArrow on the new one points toward the furnace.' },
    { name: 'Clean the gutters', activity: 'Home maintenance', every_n: 6, every_unit: 'month', on: [[4, 15], [10, 15]], note: 'Spring, and again in fall once the leaves are down.' },
    { name: 'Flush the water heater', activity: 'Home maintenance', ...YEAR, note: 'Drain a few gallons from the valve at the bottom to clear the sediment. Your heater\'s manual says how.' },
    { name: 'Clean the dryer vent', activity: 'Home maintenance', ...YEAR, note: 'Lint in the vent is a fire risk. Clear the whole duct, not only the trap.' },
    { name: 'Service the furnace', activity: 'Home maintenance', ...YEAR, on: [[10, 1]], note: 'Before the cold weather. A heating company can do it.' },
    { name: 'Service the air conditioning', activity: 'Home maintenance', ...YEAR, on: [[4, 1]], note: 'Before the hot weather. A cooling company can do it.' },
    { name: 'Check the weatherstripping and reverse the ceiling fans', activity: 'Home maintenance', ...YEAR, on: [[10, 8]], note: 'In fall, run the fans clockwise on low to push warm air down from the ceiling.' },
    { name: 'Winterize the outdoor faucets and sprinklers', activity: 'Home maintenance', ...YEAR, on: [[10, 25]], note: 'Shut off and drain them before the first hard freeze. Skip it where it never freezes.' },
    { name: 'Test the sump pump', activity: 'Home maintenance', ...YEAR, on: [[4, 8]], note: 'Pour a bucket of water into the pit: the pump should start and empty it. Remove this one if you have no sump pump.' },
    { name: 'Check the fire extinguishers', activity: 'Home maintenance', ...YEAR, note: 'The gauge should be in the green and the pin in place. Replace one that is not, or past the date on it.' },
    { name: 'Clean the fridge coils', activity: 'Home maintenance', ...YEAR, note: 'Unplug it, and vacuum the dust from the coils, at the back or under the front.' },
  ] },
  { slug: 'car', name: 'Car', about: 'Oil, tires, wipers, and the yearly papers a car needs.', jobs: [
    { name: 'Change the oil', activity: 'Car', every_n: 6, every_unit: 'month', every_reading: 5000, reading_unit: 'miles', note: 'Your owner\'s manual says how far apart: many newer cars go 7,500 miles or more.' },
    { name: 'Rotate the tires', activity: 'Car', every_reading: 6000, reading_unit: 'miles' },
    { name: 'Check the tire pressure', activity: 'Car', every_n: 1, every_unit: 'month', note: 'When the tires are cold, to the number on the sticker inside the driver\'s door.' },
    { name: 'Replace the wiper blades', activity: 'Car', ...YEAR },
    { name: 'State inspection', activity: 'Car', kind: 'renewal', ...YEAR, note: 'Your state sets whether you need one, and how often. Set the date from your sticker, or remove this if your state has none.' },
    { name: 'Car registration', activity: 'Car', kind: 'renewal', ...YEAR, note: 'Set the date to when yours runs out. Your state sets how often.' },
    { name: 'Emissions test', activity: 'Car', kind: 'renewal', every_n: 2, every_unit: 'year', note: 'Only some states and counties ask for one, and your state sets how often. Set the date and how often, or remove this.' },
    { name: 'Car insurance', activity: 'Car', kind: 'renewal', every_n: 6, every_unit: 'month', note: 'Set the date to when your policy renews.' },
  ] },
  { slug: 'papers', name: 'Papers and money', about: 'Taxes, insurance, and the papers that run out.', jobs: [
    { name: 'File federal and state taxes', activity: 'Papers', kind: 'renewal', ...YEAR, on: [[4, 15]], note: 'Federal returns are due April 15, or the next business day when it falls on a weekend or holiday. Check your state\'s date.' },
    { name: 'Property tax', activity: 'Papers', kind: 'renewal', ...YEAR, note: 'Your county sets when it is due, and some bill twice a year. Set the date from your bill, or remove this if you rent.' },
    { name: "Driver's license", activity: 'Papers', kind: 'renewal', every_n: 4, every_unit: 'year', note: 'Your state sets how often: from 4 to 8 years. Set the date and how often to your state\'s.' },
    { name: 'Passport', activity: 'Papers', kind: 'renewal', every_n: 10, every_unit: 'year', note: 'An adult passport lasts 10 years; one for a child under 16, 5. Set the date to when yours runs out.' },
    { name: 'Health insurance open enrollment', activity: 'Papers', kind: 'renewal', ...YEAR, on: [[11, 1]], note: 'Healthcare.gov enrollment opens November 1 and ends in mid-January. A plan from your job sets its own dates: check them.' },
    { name: 'Use up the FSA', activity: 'Papers', kind: 'renewal', ...YEAR, on: [[12, 31]], note: 'Money left in a flexible spending account can be lost at the end of the plan year. Plans differ: some give extra time or carry money over. Check yours, or remove this if you have none.' },
    { name: 'Review your credit report', activity: 'Papers', ...YEAR, note: 'You can get your reports free at annualcreditreport.com.' },
    { name: 'Home or renters insurance', activity: 'Papers', kind: 'renewal', ...YEAR, note: 'Set the date to when your policy renews.' },
  ] },
  { slug: 'health', name: 'Health and family', about: 'Checkups and shots for people. Pets have their own care.', jobs: [
    { name: 'Dentist checkup', activity: 'Health', every_n: 6, every_unit: 'month' },
    { name: 'Annual physical', activity: 'Health', ...YEAR },
    { name: 'Eye exam', activity: 'Health', ...YEAR, note: 'Some people go every two years: ask your eye doctor.' },
    { name: 'Flu shot', activity: 'Health', ...YEAR, on: [[10, 1]], note: 'Fall is the usual time to get it.' },
  ] },
  { slug: 'yard', name: 'Yard and seasons', about: 'A few seasonal jobs outside. Lawn care varies too much by place to list.', jobs: [
    { name: 'Service the lawn mower', activity: 'Garden', ...YEAR, on: [[3, 15]], note: 'Before the first mow: sharpen the blade, change the oil and the spark plug.' },
    { name: 'Clean the grill', activity: 'Garden', ...YEAR, on: [[4, 22]], note: 'A good scrub before the first cookout.' },
    { name: 'Store the hoses', activity: 'Garden', ...YEAR, on: [[10, 22]], note: 'Drain and coil them before freezing weather.' },
  ] },
];

/** The next time a day of the year comes round, today included. */
function nextOn(today: string, [month, day]: [number, number]): string {
  const year = Number(today.slice(0, 4));
  const this_year = `${year}-${pad(month)}-${pad(day)}`;
  return this_year >= today ? this_year : `${year + 1}-${pad(month)}-${pad(day)}`;
}

/**
 * How a ready-made job's first due day was found: `day`, a day of the year it falls on; `interval`, one round
 * from the day it is added (it has no day of its own, and would otherwise be late the moment it was added);
 * `yours`, a renewal whose date only the person knows; `reading`, a job that goes by a reading alone.
 */
export type FirstDue = 'day' | 'interval' | 'yours' | 'reading';
export type ReadyJob = { name: string; activity: string; kind: JobKind; every_n: number | null; every_unit: EveryUnit | null; every_reading: number | null; reading_unit: string | null; steps: string | null; note: string | null; first_due: string | null; first: FirstDue };
/** `rooms`: the cleaning set's rooms, picked before its jobs; each of its jobs then has its `room`, and its `base` name without the room. */
export type ReadySet = { slug: string; name: string; about: string; jobs: (ReadyJob & { room?: string; base?: string })[]; rooms?: CleaningRoom[] };

/** The ready-made sets, each job as the input to `create`, with a day it falls on as its first due date counted from `today`. */
export function readySets(today: string): ReadySet[] {
  const cleaning: ReadySet = { slug: 'cleaning', name: 'Cleaning', about: 'Weekly and monthly cleaning, room by room. Pick your rooms, then the jobs.', rooms: CLEANING_ROOMS,
    jobs: cleaningJobs(today).map(({ tag: _tag, points: _points, ...j }) => j) };
  const made = SET_DEFS.map((s) => ({
    slug: s.slug, name: s.name, about: s.about,
    jobs: s.jobs.map((j): ReadyJob => {
      const kind = j.kind ?? 'job';
      const timed = j.every_n !== undefined && j.every_unit !== undefined;
      // A fixed day keeps it. Without one, a job that goes by time is first due one round from today; a renewal
      // is left for the person to date (it is then flagged "set the date", not counted late); a reading-only job has no day.
      const first: FirstDue = j.on?.length ? 'day' : anchored(kind) ? 'yours' : timed ? 'interval' : 'reading';
      return {
        name: j.name, activity: j.activity, kind, every_n: j.every_n ?? null, every_unit: j.every_unit ?? null,
        every_reading: j.every_reading ?? null, reading_unit: j.reading_unit ?? null, steps: j.steps ?? null, note: j.note ?? null,
        first_due: first === 'day' ? j.on!.map((d) => nextOn(today, d)).sort()[0]! : first === 'interval' ? addInterval(today, j.every_n!, j.every_unit!) : null,
        first,
      };
    }),
  }));
  return [made[0]!, cleaning, ...made.slice(1)];
}

// ---------- cleaning, room by room ----------

/** A room the cleaning set knows. `many`: a home can have more than one (bathrooms, bedrooms), each with its own jobs. */
export type CleaningRoom = { key: string; name: string; many: boolean };
export const CLEANING_ROOMS: CleaningRoom[] = [
  { key: 'kitchen', name: 'Kitchen', many: false },
  { key: 'bathroom', name: 'Bathroom', many: true },
  { key: 'bedroom', name: 'Bedroom', many: true },
  { key: 'living', name: 'Living room', many: false },
  { key: 'entry', name: 'Entry', many: false },
  { key: 'house', name: 'Whole house', many: false },
];
/** The most of one room (bathrooms, bedrooms) the set makes jobs for. */
export const MAX_ROOM_COUNT = 8;
/** Cleaning chores are kept under this activity, so they can be found together, and so Home can show only today's. */
export const CLEANING = 'Cleaning';
export const isCleaning = (job: { kind: string; activity: string | null }) => job.kind === 'chore' && job.activity === CLEANING;

type CleaningDef = { room: string; name: string; every_n: number; every_unit: EveryUnit; note?: string };
const week = (n = 1) => ({ every_n: n, every_unit: 'week' as const });
const month = (n = 1) => ({ every_n: n, every_unit: 'month' as const });
/** The jobs that come round weekly or less often. The everyday tidy is a routine (Daily tidy), not chores. */
const CLEANING_DEFS: CleaningDef[] = [
  { room: 'kitchen', name: 'Clean the stovetop', ...week() },
  { room: 'kitchen', name: 'Clean the microwave', ...week() },
  { room: 'kitchen', name: 'Mop the floor', ...week() },
  { room: 'kitchen', name: 'Wipe down the fridge shelves', ...month() },
  { room: 'kitchen', name: 'Wipe the cabinet fronts', ...month() },
  { room: 'kitchen', name: 'Clean the dishwasher filter', ...month(), note: 'Your dishwasher manual says where the filter is.' },
  { room: 'kitchen', name: 'Clean the oven', ...month(3) },
  { room: 'bathroom', name: 'Clean the toilet', ...week() },
  { room: 'bathroom', name: 'Clean the sink and mirror', ...week() },
  { room: 'bathroom', name: 'Scrub the tub or shower', ...week() },
  { room: 'bathroom', name: 'Mop the floor', ...week() },
  { room: 'bathroom', name: 'Change the towels', ...week() },
  { room: 'bathroom', name: 'Wash the bath mat', ...month() },
  { room: 'bedroom', name: 'Change the sheets', ...week() },
  { room: 'bedroom', name: 'Vacuum the floor', ...week() },
  { room: 'bedroom', name: 'Dust', ...week(2) },
  { room: 'bedroom', name: 'Rotate the mattress', ...month(6) },
  { room: 'living', name: 'Vacuum the floor', ...week() },
  { room: 'living', name: 'Dust', ...week(2) },
  { room: 'living', name: 'Vacuum the couch', ...month() },
  { room: 'living', name: 'Wash the throw blankets', ...month() },
  { room: 'entry', name: 'Sweep the floor', ...week() },
  { room: 'entry', name: 'Shake out the doormat', ...week(2) },
  { room: 'house', name: 'Take out the trash and recycling', ...week() },
  { room: 'house', name: 'Wipe the light switches and door handles', ...month() },
  { room: 'house', name: 'Clean the trash cans', ...month(3) },
  { room: 'house', name: 'Dust the ceiling fans and vents', ...month(3) },
  { room: 'house', name: 'Wash the windows', ...month(6) },
];

/** What a cleaning job is worth on the chore chart: more for the ones that come round less often. */
const cleaningPoints = (d: { every_n: number; every_unit: EveryUnit }) => (d.every_unit === 'week' ? 2 : d.every_unit === 'month' && d.every_n === 1 ? 3 : 5);
const roundDays = (d: { every_n: number; every_unit: EveryUnit }) => Math.min(30, d.every_n * { day: 1, week: 7, month: 30, year: 365 }[d.every_unit]);

/** A room's name as each of its jobs and its tag say it: "Bathroom", or "Bathroom 2" when there is more than one. */
const roomLabel = (room: CleaningRoom, at: number, count: number) => (count > 1 ? `${room.name} ${at}` : room.name);
/** The other name the first room of a kind goes by: "Bathroom" once there are two is "Bathroom 1", and the other way around. */
const sameRoomName = (name: string, label: string) => (/ 1$/.test(label) ? label.slice(0, -2) : / \d+$/.test(label) ? null : `${label} 1`)?.concat(name.slice(label.length)) ?? null;

/**
 * The cleaning jobs for the rooms a home has (`rooms`: how many of each, by key; a room left out is one, 0 is none).
 * Each is named for its room ("Kitchen: mop the floor"), except the whole house's, and carries the room as its tag.
 * The first due days are spread out, so a new set doesn't put every weekly job on the same day.
 */
export function cleaningJobs(today: string, rooms?: Record<string, number> | null): (ReadyJob & { room: string; base: string; tag: string; points: number })[] {
  const out: (ReadyJob & { room: string; base: string; tag: string; points: number })[] = [];
  const spread = new Map<number, number>();
  for (const room of CLEANING_ROOMS) {
    const asked = rooms?.[room.key];
    const count = asked === undefined || asked === null ? 1 : Math.max(0, Math.min(room.many ? MAX_ROOM_COUNT : 1, Math.floor(Number(asked)) || 0));
    for (let at = 1; at <= count; at++) {
      const label = roomLabel(room, at, count);
      for (const d of CLEANING_DEFS.filter((x) => x.room === room.key)) {
        const days = roundDays(d);
        const n = spread.get(days) ?? 0;
        spread.set(days, n + 1);
        out.push({
          name: room.key === 'house' ? d.name : `${label}: ${d.name.charAt(0).toLowerCase()}${d.name.slice(1)}`,
          activity: CLEANING, kind: 'chore', every_n: d.every_n, every_unit: d.every_unit, every_reading: null, reading_unit: null,
          steps: null, note: d.note ?? null, first_due: addDays(today, 1 + (n % days)), first: 'interval',
          room: room.key, base: d.name, tag: label, points: cleaningPoints(d),
        });
      }
    }
  }
  return out;
}

export type SetAdded = { set: string; added: number; already: number; added_names: string[]; already_names: string[] };

export type StartOn = 'sunday' | 'monday';
/** The first day of the week a day is in: Sunday, as American calendars have it, or Monday. */
export const weekStartOf = (day: string, startOn: StartOn = 'sunday') => addDays(day, -((dayNumber(day) + (startOn === 'monday' ? 3 : 4)) % 7));

export const PERIODS = ['this_week', 'last_week', 'this_month', 'last_month', 'custom'] as const;
export type Period = (typeof PERIODS)[number];
const MAX_RANGE_DAYS = 800;

/** The first and last day of a period, counted from today. */
export function periodRange(period: Period, today: string, startOn: StartOn = 'sunday', from?: string | null, to?: string | null): { from: string; to: string } {
  if (period === 'this_week' || period === 'last_week') {
    const start = addDays(weekStartOf(today, startOn), period === 'last_week' ? -7 : 0);
    return { from: start, to: addDays(start, 6) };
  }
  if (period === 'this_month' || period === 'last_month') {
    const first = addInterval(`${today.slice(0, 7)}-01`, period === 'last_month' ? -1 : 0, 'month');
    return { from: first, to: addDays(addInterval(first, 1, 'month'), -1) };
  }
  const a = dayOrNull(from);
  const b = dayOrNull(to);
  if (!a || !b) throw new Problem(400, 'Pick the first and last day');
  if (a > b) throw new Problem(400, 'The last day comes after the first');
  if (dayNumber(b) - dayNumber(a) > MAX_RANGE_DAYS) throw new Problem(400, 'Pick a range of two years or less');
  return { from: a, to: b };
}

/**
 * The days within [start, end] a job falls due, if it keeps the rhythm of its next due day: a daily one on
 * every day, one every other day on every other, a weekly one on its weekday, a monthly one on its date.
 */
export function daysDueIn(next: string, n: number, unit: EveryUnit, start: string, end: string): string[] {
  const out: string[] = [];
  if (unit === 'day' || unit === 'week') {
    const step = unit === 'day' ? n : n * 7;
    const a = dayNumber(next);
    const s = dayNumber(start);
    const e = dayNumber(end);
    for (let d = a + Math.ceil((s - a) / step) * step; d <= e; d += step) out.push(addDays(start, d - s));
    return out;
  }
  const round = (unit === 'month' ? 30.4375 : 365.25) * n;
  const near = Math.round(((dayNumber(start) + dayNumber(end)) / 2 - dayNumber(next)) / round);
  for (let k = near - 2; k <= near + 2; k++) {
    const day = addInterval(next, k * n, unit);
    if (day >= start && day <= end) out.push(day);
  }
  return out;
}

export type ChartChore = { id: number; name: string; points: number | null; every: { n: number; unit: EveryUnit } | null; days: string[]; anytime: boolean };
export type ChartGroup = { who: string | null; member_id: number | null; chores: ChartChore[] };
/**
 * What any adult in the household may see of someone else's chore that takes turns, to put right whose turn it is: nothing but this.
 * `turn_only` tells it from a whole job.
 */
export type TurnOnly = { turn_only: true; id: number; name: string; owner: string; turns: NonNullable<Job['turns']>; member: Job['member']; assigned_to: Job['assigned_to'] };
export type Chart = { week_start: string; days: string[]; today: string; point_cents: number | null; groups: ChartGroup[] };

export type PaidPayment = { on: string; through: string; points: number; cents: number | null };
type PaidRecord = { through: string; payments: PaidPayment[] };
export type AllowancePerson = {
  id: number; name: string; done: number;
  /** Earned in the period, and what that is in cents (null while points have no value). */
  points: number; cents: number | null;
  /** The day they were last paid up to, if ever. */
  paid_through: string | null;
  /** What of the period is already paid, and what is still to pay. */
  paid_points: number; paid_cents: number | null; owing_points: number; owing_cents: number | null;
  /** The day to mark paid up to: the end of the period, or today if it is not over. */
  pay_through: string;
};
export type Allowance = {
  period: Period; from: string; to: string; today: string; point_cents: number | null; people: AllowancePerson[];
  history: { id: number; name: string; on: string; through: string; points: number; cents: number | null }[];
};
const KEPT_PAYMENTS = 20;

export function upkeep(db: Db, viewer: number, clock: Clock = () => new Date()) {
  const now = () => stamp(clock());
  const today = () => todayOf(clock);

  /**
   * What a kid or a helper sees besides their own: chores only (never repairs, bills or anything with a cost). A kid sees
   * the chores given to their own child; a helper sees the chores an adult shared with them (server/src/kinds.ts).
   */
  const me = Number(viewer);
  // A helper sees only the chores an adult gave them. A helper that had the chore list before (scoped = 0) sees them all until one is given (signins.ts).
  const others = `(j.kind = 'chore' AND (j.assigned_member = (SELECT member_id FROM users WHERE id = ${me} AND kind = 'kid')
    OR ((SELECT kind FROM users WHERE id = ${me}) = 'helper' AND (EXISTS (SELECT 1 FROM helper_shares s WHERE s.helper_id = ${me} AND s.part = 'things/upkeep' AND s.scoped = 0)
      OR j.id IN (SELECT chore_id FROM helper_gives WHERE helper_id = ${me} AND chore_id IS NOT NULL)))))`;

  /**
   * `passed`: also a chore that just went on to someone else's turn, which the person who did it may still read back and take back; or the
   * chores `turnsOnly` picked, which never go back whole.
   */
  async function rows(q: Queries, where = '', args: Value[] = [], passed: number | number[] | null = null): Promise<JobRow[]> {
    return q.all<JobRow>(
      `SELECT j.id, j.owner_id, ${shown('o')} AS owner, j.name, j.activity, j.item_id, j.every_n, j.every_unit, j.every_reading, j.reading_unit,
              j.first_due, j.due_day, j.assigned_to, ${shown('a')} AS assigned_name, j.steps, j.note, j.kind, j.amount_cents, j.points, j.autopay, j.landlord, j.asked_on, j.fixed_on, j.pet_id, p.name AS pet_name, j.assigned_member, hm.name AS member_name, j.turns, j.turn_from, j.made_on, j.created_at,
              CASE WHEN j.kind = 'renewal' THEN (SELECT l.expires_on FROM licenses l WHERE l.job_id = j.id ORDER BY l.id LIMIT 1) END AS license_expires
       FROM upkeep_jobs j JOIN users o ON o.id = j.owner_id LEFT JOIN users a ON a.id = j.assigned_to LEFT JOIN pets p ON p.id = j.pet_id
       LEFT JOIN household_members hm ON hm.id = j.assigned_member
       WHERE (j.owner_id = ? OR j.assigned_to = ? OR ${others}${passed !== null ? ` OR j.id IN (${[passed].flat().map(Number).join(',')})` : ''}) ${where} ORDER BY j.name COLLATE NOCASE, j.id`, [viewer, viewer, ...args]);
  }

  async function seen(q: Queries, id: number): Promise<JobRow> {
    const row = (await rows(q, 'AND j.id = ?', [id]))[0];
    if (!row) throw new Problem(404, "That job isn't here anymore. It may have been deleted.");
    return row;
  }
  async function mine(q: Queries, id: number): Promise<JobRow> {
    const row = await seen(q, id);
    if (row.owner_id !== viewer) throw new Problem(403, 'Only the person whose job this is can change it');
    return row;
  }

  const isAdult = async (q: Queries) => Boolean(await q.get("SELECT id FROM users WHERE id = ? AND kind = 'adult' AND turned_off_at IS NULL", [viewer]));

  /**
   * The chores that take turns an adult does not otherwise see (their numbers), for `turnsOnly` and `setTurn`.
   * Left out, as the name or the people would say something kept private: one with someone in Caring for who is not shared with this adult,
   * and one about a gun or ammunition.
   */
  async function turnChores(q: Queries, id: number | null = null): Promise<number[]> {
    if (!(await isAdult(q))) return [];
    const found = await q.all<{ id: number; turns: string }>(
      `SELECT j.id, j.turns FROM upkeep_jobs j WHERE j.kind = 'chore' AND j.turns IS NOT NULL AND j.owner_id != ? AND j.assigned_to IS NOT ?${id === null ? '' : ' AND j.id = ?'}
         AND NOT EXISTS (SELECT 1 FROM items i JOIN kinds k ON k.id = i.kind_id WHERE k.guard IS NOT NULL AND (i.id = j.item_id
           OR i.id IN (SELECT item_id FROM upkeep_tools WHERE job_id = j.id) OR i.id IN (SELECT item_id FROM upkeep_supplies WHERE job_id = j.id)))`,
      id === null ? [viewer, viewer] : [viewer, viewer, id]);
    if (found.length === 0) return [];
    const hidden = new Set((await q.all<{ id: number }>(
      `SELECT hm.id FROM household_members hm WHERE hm.shared = 0 AND hm.owner_id != ?
         AND NOT EXISTS (SELECT 1 FROM care_people c JOIN care_shares s ON s.care_id = c.id WHERE c.member_id = hm.id AND s.user_id = ?)`, [viewer, viewer])).map((m) => `m${m.id}`));
    return found.filter((j) => !turnKeys(j.turns).some((k) => hidden.has(k))).map((j) => j.id);
  }
  /** Those chores, each as its name, whose it is, the people in order and whose turn it is: nothing else of them goes back. */
  async function turnsOnly(id: number | null = null): Promise<TurnOnly[]> {
    const ids = await turnChores(db, id);
    if (ids.length === 0) return [];
    return (await wholeMany(db, await rows(db, `AND j.id IN (${ids.join(',')})`, [], ids)))
      .flatMap((j) => (j.turns ? [{ turn_only: true as const, id: j.id, name: j.name, owner: j.owner, turns: j.turns, member: j.member, assigned_to: j.assigned_to }] : []));
  }
  /** A job whole, for whoever may see it; or, for an adult who may not, its turn alone when it takes turns. */
  async function openJob(id: number): Promise<(Job & { done: DoneRecord[] }) | TurnOnly> {
    if ((await rows(db, 'AND j.id = ?', [id])).length === 0) {
      const turn = (await turnsOnly(id))[0];
      if (turn) return turn;
    }
    return getJob(id);
  }

  async function latestReading(q: Queries, row: { id: number; item_id: number | null }): Promise<number | null> {
    const found = row.item_id !== null
      ? await q.get<{ v: number | null }>('SELECT MAX(value) AS v FROM readings WHERE item_id = ?', [row.item_id])
      : await q.get<{ v: number | null }>('SELECT MAX(value) AS v FROM readings WHERE job_id = ?', [row.id]);
    return found?.v ?? null;
  }

  async function whole(q: Queries, row: JobRow): Promise<Job> {
    return (await wholeMany(q, [row]))[0]!;
  }

  /**
   * Jobs with everything on them. What a job needs (the things, the tools, the supplies, when it was last done, the
   * latest reading) is read for all of them together, one query for each, not again for every job: on a phone each
   * query crosses into native code, and a household with a hundred jobs used to cost a thousand of them.
   */
  async function wholeMany(q: Queries, list: JobRow[]): Promise<Job[]> {
    if (list.length === 0) return [];
    const ids = list.map((r) => r.id);
    const thingsOf = new Map<number, Map<number, Awaited<ReturnType<ReturnType<typeof inventory>['listItems']>>[number]>>();
    for (const owner of new Set(list.map((r) => r.owner_id))) {
      thingsOf.set(owner, new Map((await inventory(db, owner, clock).listItems()).map((t) => [t.id, t])));
    }
    const toolRows = new Map<number, number[]>();
    for (const t of await allIn<{ job_id: number; item_id: number }>(q, 'SELECT job_id, item_id FROM upkeep_tools WHERE job_id IN ({IN}) ORDER BY job_id, sort_order', ids)) {
      toolRows.set(t.job_id, [...(toolRows.get(t.job_id) ?? []), t.item_id]);
    }
    const supplyRows = new Map<number, { id: number; item_id: number; quantity: number | null; unit: string | null }[]>();
    for (const s of await allIn<{ job_id: number; id: number; item_id: number; quantity: number | null; unit: string | null }>(
      q, 'SELECT job_id, id, item_id, quantity, unit FROM upkeep_supplies WHERE job_id IN ({IN}) ORDER BY job_id, sort_order, id', ids)) {
      supplyRows.set(s.job_id, [...(supplyRows.get(s.job_id) ?? []), s]);
    }
    // The newest time each was done; where that time had no reading, the newest one that did.
    const lastOf = new Map((await allIn<{ job_id: number; day: string; reading: number | null }>(
      q, `SELECT d.job_id, d.day, d.reading FROM upkeep_done d WHERE d.job_id IN ({IN})
          AND d.id = (SELECT d2.id FROM upkeep_done d2 WHERE d2.job_id = d.job_id ORDER BY d2.day DESC, d2.id DESC LIMIT 1)`, ids)).map((d) => [d.job_id, d]));
    const noReading = ids.filter((id) => lastOf.has(id) && lastOf.get(id)!.reading === null);
    const readingBefore = new Map((await allIn<{ job_id: number; reading: number }>(
      q, `SELECT d.job_id, d.reading FROM upkeep_done d WHERE d.job_id IN ({IN})
          AND d.id = (SELECT d2.id FROM upkeep_done d2 WHERE d2.job_id = d.job_id AND d2.reading IS NOT NULL ORDER BY d2.day DESC, d2.id DESC LIMIT 1)`, noReading)).map((d) => [d.job_id, d.reading]));
    // The latest reading: of the thing a job is about, or of the job itself.
    const ofThing = new Map((await allIn<{ item_id: number; v: number | null }>(
      q, 'SELECT item_id, MAX(value) AS v FROM readings WHERE item_id IN ({IN}) GROUP BY item_id', [...new Set(list.flatMap((r) => (r.item_id !== null ? [r.item_id] : [])))])).map((r) => [r.item_id, r.v]));
    const ofJob = new Map((await allIn<{ job_id: number; v: number | null }>(
      q, 'SELECT job_id, MAX(value) AS v FROM readings WHERE job_id IN ({IN}) GROUP BY job_id', list.filter((r) => r.item_id === null).map((r) => r.id))).map((r) => [r.job_id, r.v]));
    // The names of the people chores take turns between, read once for all of them.
    const turnsOf = new Map(list.map((r) => [r.id, turnKeys(r.turns)]));
    const everyKey = [...new Set([...turnsOf.values()].flat())];
    const memberNames = new Map((await allIn<{ id: number; name: string }>(q, 'SELECT id, name FROM household_members WHERE id IN ({IN})',
      everyKey.filter((k) => k.startsWith('m')).map((k) => Number(k.slice(1))))).map((m) => [`m${m.id}`, m.name]));
    const userNames = new Map((await allIn<{ id: number; name: string }>(q, `SELECT u.id, ${shown('u')} AS name FROM users u WHERE ${CAN_TAKE_TURNS} AND u.id IN ({IN})`,
      everyKey.filter((k) => k.startsWith('u')).map((k) => Number(k.slice(1))), [today()])).map((u) => [`u${u.id}`, u.name]));
    const nameOfKey = (k: string) => memberNames.get(k) ?? userNames.get(k);

    return list.map((row): Job => {
      const owner = row.owner_id;
      const things = thingsOf.get(owner)!;
      const item = row.item_id !== null ? things.get(row.item_id) : undefined;
      const tools = (toolRows.get(row.id) ?? []).map((id) => things.get(id)).filter((t) => t !== undefined)
        .map((t) => ({ id: t.id, name: t.name, icon: t.icon, place: t.place }));
      const supplies = (supplyRows.get(row.id) ?? []).filter((s) => things.has(s.item_id))
        .map((s) => {
          const t = things.get(s.item_id)!;
          return { id: s.id, item_id: s.item_id, name: t.name, quantity: s.quantity, unit: s.unit, amount: s.quantity !== null ? units.amount(s.quantity, s.unit) : 'some', have: t.amount, low: t.low, place: t.place };
        });
      const done = lastOf.get(row.id);
      const last = done ? { day: done.day, reading: done.reading } : null;
      const lastReading = last && last.reading === null ? (readingBefore.get(row.id) ?? null) : (last?.reading ?? null);
      const latest = (row.item_id !== null ? ofThing.get(row.item_id) : ofJob.get(row.id)) ?? null;
      // Someone taken out of the household since drops out of the turns, and one person left is no turns.
      const inTurns = row.kind === 'chore' ? turnsOf.get(row.id)!.filter((k) => nameOfKey(k) !== undefined) : [];
      const turns = inTurns.length >= 2 ? inTurns.map((key) => ({ key, name: nameOfKey(key)!, you: key === `u${viewer}` })) : null;
      // When the last day of the sign-in whose turn it was has gone by, it is said to be the turn of whoever comes after them, as `done` has it.
      const now = turns ? turnHolder(turnsOf.get(row.id)!, turnNow(row), new Set(inTurns))! : null;
      const given = now === null ? null : { id: Number(now.slice(1)), name: nameOfKey(now)! };
      return {
        id: row.id, name: row.name, kind: row.kind, amount_cents: row.amount_cents, points: row.points, autopay: row.autopay === 1,
        landlord: row.landlord === 1, asked_on: row.asked_on, fixed_on: row.fixed_on,
        asked_days: row.landlord === 1 && row.asked_on && !row.fixed_on ? Math.max(0, dayNumber(today()) - dayNumber(row.asked_on)) : null,
        pet: row.pet_id !== null ? { id: row.pet_id, name: row.pet_name ?? '' } : null,
        member: given ? (now!.startsWith('m') ? given : null) : row.assigned_member !== null ? { id: row.assigned_member, name: row.member_name ?? '' } : null,
        activity: row.activity, mine: owner === viewer, owner: row.owner,
        item: item ? { id: item.id, name: item.name, place: item.place } : null,
        every: row.every_n && row.every_unit ? { n: row.every_n, unit: row.every_unit } : null,
        every_reading: row.every_reading, reading_unit: row.reading_unit, first_due: row.first_due,
        due_day: anchored(row.kind) ? row.due_day ?? anchorOf(row.first_due) : null,
        assigned_to: given ? (now!.startsWith('u') ? given : null) : row.assigned_to !== null ? { id: row.assigned_to, name: row.assigned_name ?? '' } : null,
        turns,
        steps: row.steps, note: row.note, tools, supplies,
        due: dueOf({ ...row, since: row.made_on ?? row.created_at.slice(0, 10), expires: row.license_expires }, last ? { day: last.day, reading: lastReading } : null, latest, today()),
        last_done: last,
        tag_list: [],
      };
    });
  }

  async function doneList(q: Queries, jobId: number): Promise<DoneRecord[]> {
    return q.all<DoneRecord>(
      `SELECT d.id, d.day, COALESCE(d.done_name, ${shown('u')}) AS by, d.reading, d.minutes, d.cost_cents, d.points, d.money_entry_id, d.note
       FROM upkeep_done d LEFT JOIN users u ON u.id = d.done_by WHERE d.job_id = ? ORDER BY d.day DESC, d.id DESC`, [jobId]);
  }

  /** A job's own columns, checked, in the order the SQL below names them. */
  async function checked(q: Queries, input: JobInput): Promise<Value[]> {
    const name = clean(input.name, 200);
    if (!name) throw new Problem(400, 'Give the job a name');
    const unit = input.every_unit ?? null;
    if (unit !== null && !EVERY_UNITS.includes(unit as EveryUnit)) throw new Problem(400, 'It comes round every so many days, weeks, months or years');
    const n = input.every_n ?? null;
    if ((n === null) !== (unit === null)) throw new Problem(400, 'Say how often: a number, and days, weeks, months or years');
    if (n !== null && !(Number.isInteger(n) && n > 0 && n <= 1000)) throw new Problem(400, 'How often is a whole number, 1 or more');
    const reading = input.every_reading ?? null;
    if (reading !== null && !(reading > 0 && reading < 1e9)) throw new Problem(400, 'The reading it comes round at is more than 0');
    if (input.first_due != null && !dayOrNull(input.first_due)) throw new Problem(400, 'Pick the day it is first due');
    if (input.item_id != null && !(await q.get('SELECT id FROM items WHERE id = ? AND owner_id = ?', [input.item_id, viewer]))) throw new Problem(404, "That thing isn't one of yours");
    if (input.assigned_to != null && !(await q.get('SELECT id FROM users WHERE id = ?', [input.assigned_to]))) throw new Problem(404, "That person isn't in this Life Is");
    return [name, clean(input.activity, 60), input.item_id ?? null, n, unit, reading, reading !== null ? clean(input.reading_unit, 20) : null,
      dayOrNull(input.first_due), input.assigned_to ?? null, clean(input.steps, 5000), clean(input.note, 2000)];
  }

  /** What kind it is, and what goes with that: an amount for a bill or renewal, points for a chore. */
  async function saveKind(q: Queries, jobId: number, input: JobInput, was: JobRow | null) {
    const making = was === null;
    if (input.kind != null && !JOB_KINDS.includes(input.kind as JobKind)) throw new Problem(400, "Pick one: a job, a bill, a renewal or a chore.");
    if (input.amount_cents != null && !(Number.isInteger(input.amount_cents) && input.amount_cents >= 0 && input.amount_cents < 1e11)) throw new Problem(400, 'What it costs is an amount, 0 or more');
    if (input.points != null && !(Number.isInteger(input.points) && input.points >= 0 && input.points <= 1000)) throw new Problem(400, 'Points are a whole number, up to 1000');
    const sets: string[] = [];
    const args: Value[] = [];
    if (input.kind != null) { sets.push('kind = ?'); args.push(input.kind); }
    if (input.amount_cents !== undefined || making) { sets.push('amount_cents = ?'); args.push(input.amount_cents ?? null); }
    if (input.points !== undefined || making) { sets.push('points = ?'); args.push(input.points ?? null); }
    if (input.autopay !== undefined) { sets.push('autopay = ?'); args.push(input.autopay ? 1 : 0); }
    if (input.landlord !== undefined) { sets.push('landlord = ?'); args.push(input.landlord ? 1 : 0); }
    if (input.pet_id !== undefined) {
      if (input.pet_id !== null && !(await q.get('SELECT id FROM pets WHERE id = ? AND (owner_id = ? OR shared = 1)', [input.pet_id, viewer]))) throw new Problem(404, "That pet isn't one of yours");
      sets.push('pet_id = ?'); args.push(input.pet_id);
    }
    if (input.assigned_member !== undefined) {
      if (input.assigned_member !== null && !(await q.get('SELECT id FROM household_members WHERE id = ? AND (owner_id = ? OR shared = 1)', [input.assigned_member, viewer]))) throw new Problem(404, "That person isn't in your household");
      sets.push('assigned_member = ?'); args.push(input.assigned_member);
    }
    if (sets.length) await q.run(`UPDATE upkeep_jobs SET ${sets.join(', ')} WHERE id = ?`, [...args, jobId]);
    await saveTurns(q, jobId, input.turns, was);
  }

  /**
   * The people a chore takes turns between (`given` left out: as they were). Changing them, or anything else about the chore,
   * keeps whose turn it is; if that person is no longer in the turns it passes to whoever came after them. A chore that
   * starts taking turns starts with whoever has it, if they are in the turns, or else the first. Fewer than two people is no
   * turns at all. `was` is the chore before this change, or null when it is new.
   */
  async function saveTurns(q: Queries, jobId: number, given: string[] | null | undefined, was: JobRow | null) {
    const before = was?.kind === 'chore' ? turnKeys(was.turns) : [];
    if (given === undefined && !was?.turns) return;
    const keys = given === undefined ? before : [...new Set((given ?? []).map((k) => String(k).trim()))];
    if (keys.length > MAX_TURNS) throw new Problem(400, `A chore can take turns between ${MAX_TURNS} people at most`);
    const here = await turnsHere(q, [...before, ...keys].filter((k) => /^[mu]\d+$/.test(k)), today());
    if (given !== undefined) {
      for (const key of keys) {
        const known = here.has(key) && (key.startsWith('u') || await q.get('SELECT id FROM household_members WHERE id = ? AND (owner_id = ? OR shared = 1)', [Number(key.slice(1)), viewer]));
        if (!known) throw new Problem(404, "One of those people isn't in your household");
      }
    }
    const job = (await q.get<{ kind: JobKind; assigned_member: number | null; assigned_to: number | null }>('SELECT kind, assigned_member, assigned_to FROM upkeep_jobs WHERE id = ?', [jobId]))!;
    if (given !== undefined && keys.length >= 2 && job.kind !== 'chore') throw new Problem(400, 'Only a chore can take turns');
    if (keys.length < 2 || job.kind !== 'chore') { await q.run('UPDATE upkeep_jobs SET turns = NULL, turn_from = NULL WHERE id = ?', [jobId]); return; }
    await q.run('UPDATE upkeep_jobs SET turns = ? WHERE id = ?', [JSON.stringify(keys), jobId]);
    if (before.length < 2) {
      const now = turnNow(job);
      await giveTurn(q, jobId, now !== null && keys.includes(now) ? now : keys[0]!);
      await startTurn(q, jobId);
      return;
    }
    const had = turnHolder(before, turnNow(was!), here);
    const still = new Set(keys.filter((k) => here.has(k)));
    const now = had !== null && still.has(had) ? had : turnAfter(before, had, still) ?? turnAfter(keys, null, still);
    if (!now) return;
    await giveTurn(q, jobId, now);
    if (now !== had) await q.run('UPDATE upkeep_jobs SET turn_from = ? WHERE id = ?', [today(), jobId]);
  }

  /** The turn starts here, by hand: a day logged from before today does not move it, and undoing an earlier time does not take it back. */
  async function startTurn(q: Queries, jobId: number) {
    await q.run('UPDATE upkeep_jobs SET turn_from = ? WHERE id = ?', [today(), jobId]);
    await q.run("UPDATE upkeep_done SET turn_of = '' WHERE job_id = ?", [jobId]);
  }

  /**
   * Whose turn doing it on this day finishes, and who is next; null when it finishes none. A turn is finished by the first time it is
   * done after the one before: someone already having done it that day or later (two people tapping Done, a day logged
   * afterwards) means that turn has passed on. So has one from before the turn was given to someone by hand.
   */
  async function turnFinished(q: Queries, row: JobRow, day: string): Promise<{ of: string; next: string } | null> {
    const keys = row.kind === 'chore' ? turnKeys(row.turns) : [];
    if (keys.length < 2 || (row.turn_from !== null && day < row.turn_from && day < today())) return null;
    if (await q.get('SELECT id FROM upkeep_done WHERE job_id = ? AND day >= ? LIMIT 1', [row.id, day])) return null;
    const here = await turnsHere(q, keys, today());
    const of = turnHolder(keys, turnNow(row), here);
    const next = turnAfter(keys, of, here);
    return of && next ? { of, next } : null;
  }

  /** A time that finished someone's turn was taken back (its row is gone already): the turn is theirs again. */
  async function takeBackTurn(q: Queries, row: JobRow, gone: { day: string; turn_of: string | null }) {
    const keys = row.kind === 'chore' ? turnKeys(row.turns) : [];
    if (!gone.turn_of || keys.length < 2) return;
    // Turns were taken after it: today's stays where it is.
    if (await q.get("SELECT id FROM upkeep_done WHERE job_id = ? AND day > ? AND turn_of != '' LIMIT 1", [row.id, gone.day])) return;
    // Someone did it that day too, or a day logged afterwards is the real one: that time finishes the turn in its place.
    const other = await q.get<{ id: number }>(
      `SELECT id FROM upkeep_done WHERE job_id = ? AND turn_of IS NULL AND day >= ? AND day > COALESCE((SELECT MAX(day) FROM upkeep_done WHERE job_id = ? AND turn_of IS NOT NULL), '')
       ORDER BY day, id LIMIT 1`, [row.id, row.turn_from ?? '', row.id]);
    if (other) { await q.run('UPDATE upkeep_done SET turn_of = ? WHERE id = ?', [gone.turn_of, other.id]); return; }
    // Whoever had it has left the turns: it stays with the one who came after them.
    if (!keys.includes(gone.turn_of) || !(await turnsHere(q, [gone.turn_of], today())).has(gone.turn_of)) return;
    await giveTurn(q, row.id, gone.turn_of);
    if (row.turn_from !== null && row.turn_from > gone.day) await q.run('UPDATE upkeep_jobs SET turn_from = ? WHERE id = ?', [gone.day, row.id]);
  }

  /** Puts things running low on the grocery list, those not already on it. Returns the ones it added. */
  async function listLow(owner: number, names: string[]): Promise<string[]> {
    const added: string[] = [];
    if (names.length === 0) return added;
    const shop = kitchen(db, owner, clock);
    const listed = new Set((await shop.listGrocery()).filter((g) => !g.done).map((g) => labelKey(g.label)));
    for (const name of names) {
      if (listed.has(labelKey(name))) continue;
      await shop.addGrocery({ label: name });
      listed.add(labelKey(name));
      added.push(name);
    }
    return added;
  }

  async function saveParts(q: Queries, jobId: number, input: JobInput) {
    const yours = async (id: number) => {
      if (!(await q.get('SELECT id FROM items WHERE id = ? AND owner_id = ?', [id, viewer]))) throw new Problem(404, "One of those things isn't yours");
    };
    if (input.tools !== undefined) {
      if (input.tools.length > MAX_TOOLS) throw new Problem(400, `A job can list ${MAX_TOOLS} tools at most`);
      await q.run('DELETE FROM upkeep_tools WHERE job_id = ?', [jobId]);
      let order = 0;
      for (const id of new Set(input.tools)) {
        await yours(id);
        await q.run('INSERT INTO upkeep_tools (job_id, item_id, sort_order) VALUES (?, ?, ?)', [jobId, id, order++]);
      }
    }
    if (input.supplies !== undefined) {
      if (input.supplies.length > MAX_SUPPLIES) throw new Problem(400, `A job can list ${MAX_SUPPLIES} supplies at most`);
      await q.run('DELETE FROM upkeep_supplies WHERE job_id = ?', [jobId]);
      let order = 0;
      for (const s of input.supplies) {
        await yours(s.item_id);
        if (s.quantity != null && !(s.quantity > 0 && s.quantity < 1e9)) throw new Problem(400, 'How much a job uses is more than 0');
        await q.run('INSERT INTO upkeep_supplies (job_id, item_id, quantity, unit, sort_order) VALUES (?, ?, ?, ?, ?)',
          [jobId, s.item_id, s.quantity ?? null, units.canonical(clean(s.unit, 20)), order++]);
      }
    }
  }

  async function noteReading(q: Queries, row: { id: number; owner_id: number; item_id: number | null }, value: number, day: string) {
    if (!(value >= 0 && value < 1e12)) throw new Problem(400, 'A reading is a number, 0 or more');
    await q.run('INSERT INTO readings (owner_id, item_id, job_id, value, day, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [row.owner_id, row.item_id, row.item_id === null ? row.id : null, value, day, now()]);
  }

  async function listJobs(find: { tag?: number | null } = {}): Promise<Job[]> {
    const every = await wholeMany(db, await rows(db));
    const all = await attachTags(db, viewer, 'job', await onlyTagged(db, viewer, 'job', every, find.tag));
    return all.sort((a, b) => ORDER.indexOf(a.due.state) - ORDER.indexOf(b.due.state)
      || (a.due.days_left ?? Infinity) - (b.due.days_left ?? Infinity) || a.name.localeCompare(b.name));
  }
  async function getJob(id: number, passed: number | null = null): Promise<Job & { done: DoneRecord[] }> {
    const row = passed === null ? await seen(db, id) : (await rows(db, 'AND j.id = ?', [id], passed))[0]!;
    const job = await whole(db, row);
    job.tag_list = (await attachTags(db, viewer, 'job', [job]))[0]!.tag_list;
    return { ...job, done: await doneList(db, id) };
  }

  /** What a point is worth in cents, or null while points have no value. */
  async function pointCents(): Promise<number | null> {
    const worth = await db.get<{ value: string | null }>("SELECT value FROM user_settings WHERE user_id = ? AND key = 'chore_point_cents'", [viewer]);
    return worth?.value ? Number(worth.value) : null;
  }

  /**
   * Who was paid up to which day, kept as a little JSON in the person's settings (no table of its own):
   * { "<household member id>": { through: day, payments: [{ on, through, points, cents }] } }.
   */
  async function paidRecords(): Promise<Record<string, PaidRecord>> {
    const row = await db.get<{ value: string | null }>("SELECT value FROM user_settings WHERE user_id = ? AND key = 'allowance_paid'", [viewer]);
    const out: Record<string, PaidRecord> = {};
    try {
      const parsed = JSON.parse(row?.value ?? '{}') as Record<string, PaidRecord>;
      for (const [id, r] of Object.entries(parsed)) {
        if (r && typeof r.through === 'string' && Array.isArray(r.payments)) out[id] = { through: r.through, payments: r.payments };
      }
    } catch { /* a value that is not JSON is as if nobody was paid */ }
    return out;
  }
  async function savePaid(paid: Record<string, PaidRecord>): Promise<void> {
    if (Object.keys(paid).length === 0) await db.run("DELETE FROM user_settings WHERE user_id = ? AND key = 'allowance_paid'", [viewer]);
    else await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'allowance_paid', ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value", [viewer, JSON.stringify(paid)]);
  }

  /** The chores the household's children did from one day to another, with their points. */
  async function memberPoints(from: string, to: string): Promise<{ member_id: number; day: string; points: number }[]> {
    // Chores done, and times of a routine made for them that they finished (a routine can be worth points too).
    return db.all<{ member_id: number; day: string; points: number }>(
      `SELECT d.done_member AS member_id, d.day, COALESCE(d.points, 0) AS points
       FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id JOIN household_members hm ON hm.id = d.done_member AND (hm.owner_id = ? OR hm.shared = 1)
       WHERE j.kind = 'chore' AND (j.owner_id = ? OR j.assigned_to = ?) AND d.day >= ? AND d.day <= ?
       UNION ALL
       SELECT r.for_member AS member_id, f.day, COALESCE(f.points, 0) AS points
       FROM routine_finished f JOIN routine_times t ON t.id = f.time_id JOIN routines r ON r.id = t.routine_id
       WHERE r.owner_id = ? AND r.for_member IS NOT NULL AND COALESCE(f.points, 0) > 0 AND f.day >= ? AND f.day <= ?`, [viewer, viewer, viewer, from, to, viewer, from, to]);
  }

  return {
    /** Everyone else in this Life Is a job can be given to. */
    /** `turns`: whether they are offered under Take turns. Not a family screen, not someone who has left, and not a kid, who is there as their own child. */
    async people(): Promise<{ id: number; name: string; turns: boolean }[]> {
      return (await db.all<{ id: number; name: string; turns: number }>(
        `SELECT u.id, ${shown('u')} AS name, (${CAN_TAKE_TURNS} AND u.kind != 'family' AND u.member_id IS NULL) AS turns FROM users u ORDER BY ${shown('u')} COLLATE NOCASE`, [today()]))
        .map((p) => ({ ...p, turns: p.turns === 1 }));
    },

    /** The ready-made sets, with the dates counted from today. */
    sets: (): ReadySet[] => readySets(today()),

    /**
     * Add a ready-made set (or only the jobs of it named in `only`). A job the person already has, by name, is
     * left alone, so pressing it again adds nothing.
     */
    async addSet(slug: string, only?: string[] | null, rooms?: Record<string, number> | null): Promise<SetAdded> {
      const set = readySets(today()).find((s) => s.slug === slug);
      if (!set) throw new Problem(404, "That ready-made set isn't one Life Is has.");
      const wanted = only ? new Set(only.map(labelKey)) : null;
      const have = new Set((await rows(db)).map((r) => labelKey(r.name)));
      const out: SetAdded = { set: set.name, added: 0, already: 0, added_names: [], already_names: [] };
      // Cleaning is made for the rooms the person has.
      const cleaning = slug === 'cleaning';
      const list = cleaning ? cleaningJobs(today(), rooms) : set.jobs.map((j) => ({ ...j, base: j.name, tag: null, points: null }));
      if (cleaning && list.length === 0) throw new Problem(400, 'Pick at least one room');
      for (const j of list) {
        // A cleaning job can be named without its room (every room picked), or as room/job ("kitchen/Mop the floor").
        if (wanted && !wanted.has(labelKey(j.base ?? j.name)) && !(cleaning && 'room' in j && wanted.has(labelKey(`${j.room}/${j.base}`)))) continue;
        const alias = cleaning && j.tag && j.name.startsWith(`${j.tag}:`) ? sameRoomName(j.name, j.tag) : null;
        if (have.has(labelKey(j.name)) || (alias && have.has(labelKey(alias)))) { out.already_names.push(j.name); continue; }
        const { base: _base, tag, ...input } = j;
        const made = await this.create({ ...input, points: j.points ?? null });
        if (tag) await setByNames(db, viewer, 'job', made.id, [tag], now());
        have.add(labelKey(j.name));
        out.added_names.push(j.name);
      }
      out.added = out.added_names.length;
      out.already = out.already_names.length;
      return out;
    },

    /** Every job this person owns or has been given, the most pressing first. */
    list: listJobs,
    get: (id: number) => getJob(id),
    open: openJob,
    /** Other people's chores that take turns, for putting right whose turn it is. */
    turnsOnly: () => turnsOnly(),

    create(input: JobInput): Promise<Job> {
      return atomic(db, async (tx): Promise<number> => {
        const made = await tx.run(
          `INSERT INTO upkeep_jobs (owner_id, name, activity, item_id, every_n, every_unit, every_reading, reading_unit, first_due, assigned_to, steps, note, created_at, updated_at, made_on)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [viewer, ...(await checked(tx, input)), now(), now(), today()]);
        await tx.run('UPDATE upkeep_jobs SET due_day = ? WHERE id = ?', [anchorOf(dayOrNull(input.first_due)), made.lastId]);
        await saveParts(tx, made.lastId, input);
        await saveKind(tx, made.lastId, input, null);
        if (input.last_done) {
          const day = dayOrNull(input.last_done.day);
          if (!day) throw new Problem(400, 'Pick the day it was last done');
          const reading = input.last_done.reading ?? null;
          await tx.run('INSERT INTO upkeep_done (job_id, day, done_by, reading, note, created_at) VALUES (?, ?, NULL, ?, ?, ?)',
            [made.lastId, day, reading, 'before it was kept here', now()]);
          if (reading !== null) await noteReading(tx, { id: made.lastId, owner_id: viewer, item_id: input.item_id ?? null }, reading, day);
        }
        return made.lastId;
      }).then(async (id) => whole(db, await seen(db, id)));
    },

    update(id: number, input: JobInput): Promise<Job> {
      return atomic(db, async (tx) => {
        const before = await mine(tx, id);
        const was = await tx.get<{ first_due: string | null; due_day: number | null }>('SELECT first_due, due_day FROM upkeep_jobs WHERE id = ?', [id]);
        await tx.run(
          `UPDATE upkeep_jobs SET name = ?, activity = ?, item_id = ?, every_n = ?, every_unit = ?, every_reading = ?, reading_unit = ?, first_due = ?,
             assigned_to = ?, steps = ?, note = ?, updated_at = ? WHERE id = ?`, [...(await checked(tx, input)), now(), id]);
        // A day left as it was keeps the day it falls on; a new day starts over from itself.
        if (dayOrNull(input.first_due) !== (was?.first_due ?? null)) await tx.run('UPDATE upkeep_jobs SET due_day = ? WHERE id = ?', [anchorOf(dayOrNull(input.first_due)), id]);
        await saveParts(tx, id, input);
        await saveKind(tx, id, input, before);
      }).then(async () => whole(db, await seen(db, id)));
    },

    async remove(id: number): Promise<void> {
      await mine(db, id);
      await db.run('DELETE FROM upkeep_jobs WHERE id = ?', [id]);
      await unlink(db, 'job', id);
    },

    /** A reading taken without doing the job: the car's miles today. */
    async reading(id: number, value: number, day?: string | null): Promise<Job> {
      return atomic(db, async (tx) => {
        const row = await seen(tx, id);
        if (row.every_reading === null && row.item_id === null) throw new Problem(400, "This job doesn't go by a reading");
        await noteReading(tx, row, value, dayOrNull(day) ?? today());
        return row;
      }).then((row) => whole(db, row));
    },

    /**
     * The job done. Kept with who did it; each tool's history says it was used for this; supplies come out of
     * what's kept, and those now running low go on the shopping list; the cost can go into spending. `taken` names the
     * things a project already counts (projects.ts, finishJob), so they are not taken out here as well.
     */
    async done(id: number, input: DoneInput, taken?: Set<number>): Promise<DoneResult> {
      if (input.day != null && !dayOrNull(input.day)) throw new Problem(400, 'Pick the day it was done');
      if (input.minutes != null && !(Number.isInteger(input.minutes) && input.minutes >= 0 && input.minutes < 100000)) throw new Problem(400, 'The time it took is whole minutes');
      // A kid or a helper checks a chore off: it counts for the kid's own child, and it never carries a cost or spending.
      const who = await db.get<{ kind: string; member_id: number | null }>('SELECT kind, member_id FROM users WHERE id = ?', [viewer]);
      if (who && who.kind !== 'adult') input = { ...input, cost_cents: null, spend: null, reading: null, by_member: who.kind === 'kid' ? who.member_id : null, by_user: null };
      if (input.cost_cents != null && !(Number.isInteger(input.cost_cents) && input.cost_cents >= 0 && input.cost_cents < 1e11)) throw new Problem(400, 'The cost is an amount, 0 or more');
      const day = dayOrNull(input.day) ?? today();
      const runningLow: string[] = [];
      const checkByHand: string[] = [];
      let doneId = 0;
      let cost: number | null = null;
      let row!: JobRow;
      let sameDay = false;
      await atomic(db, async (tx) => {
        const visible = (await rows(tx, 'AND j.id = ?', [id]))[0];
        // A second tap by someone who just did it, when the chore has gone on to a person whose chores they do not see: it is done.
        if (!visible && await tx.get("SELECT d.id FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id WHERE d.job_id = ? AND d.day = ? AND d.done_by = ? AND j.kind = 'chore' AND j.turns IS NOT NULL LIMIT 1", [id, day, viewer])) {
          sameDay = true;
          return;
        }
        row = visible ?? await seen(tx, id);
        // One tap on a chore that takes turns, with nobody named: if anyone did it that day, it is done. The turn has moved on by
        // then, so a second tap would give the next person a turn they didn't take.
        if (row.kind === 'chore' && who?.kind === 'adult' && input.by_member == null && input.by_user == null && !input.by_me && turnKeys(row.turns).length >= 2
          && await tx.get('SELECT id FROM upkeep_done WHERE job_id = ? AND day = ? LIMIT 1', [id, day])) { sameDay = true; return; }
        // A quick Done by an adult on a chore given to one household member counts for that member.
        if (input.by_member == null && input.by_user == null && !input.by_me && who?.kind === 'adult' && row.kind === 'chore' && row.assigned_member !== null) input = { ...input, by_member: row.assigned_member };
        // A bill's usual amount is what it cost, unless another is said.
        cost = input.cost_cents ?? (anchored(row.kind) ? row.amount_cents : null);
        // Done by someone without a sign-in: one of the household of whoever the job belongs to.
        let member: { id: number; name: string } | undefined;
        if (input.by_member != null) {
          member = await tx.get('SELECT id, name FROM household_members WHERE id = ? AND (owner_id = ? OR shared = 1)', [input.by_member, row.owner_id]);
          if (!member) throw new Problem(404, "That person isn't in this household");
        }
        // Done by someone else with a sign-in: their name goes on it, not the name of whoever is tapping. A kid is named as their own child, above.
        if (!member && input.by_user != null && !(await tx.get(`SELECT u.id FROM users u WHERE u.id = ? AND u.kind != 'family' AND u.member_id IS NULL AND ${CAN_TAKE_TURNS}`, [input.by_user, today()]))) throw new Problem(404, "That person isn't in this Life Is");
        const by = member ? viewer : input.by_user ?? viewer;
        // A chore counts once a day for whoever it is credited to: another tap the same day adds no row and no points.
        if (row.kind === 'chore') {
          const already = member
            ? await tx.get<{ id: number }>('SELECT id FROM upkeep_done WHERE job_id = ? AND day = ? AND done_member = ? LIMIT 1', [id, day, member.id])
            : await tx.get<{ id: number }>('SELECT id FROM upkeep_done WHERE job_id = ? AND day = ? AND done_member IS NULL AND done_by IS ? LIMIT 1', [id, day, by]);
          if (already) { sameDay = true; return; }
        }
        // A chore that takes turns goes to the next person, only now that it is done: one that was skipped stays with whoever had it.
        const turn = await turnFinished(tx, row, day);
        const made = await tx.run('INSERT INTO upkeep_done (job_id, day, done_by, done_member, done_name, reading, minutes, cost_cents, points, note, created_at, turn_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [id, day, by, member?.id ?? null, member?.name ?? null, input.reading ?? null, input.minutes ?? null, cost, row.kind === 'chore' ? row.points : null, clean(input.note, 1000), now(), turn?.of ?? null]);
        doneId = made.lastId;
        if (turn) await giveTurn(tx, id, turn.next);
        // Paid or renewed: its date moves on by one round (or, with no round, it's finished with).
        if (anchored(row.kind) && row.first_due) {
          // A bill made before the day was kept: the day it sits on now is its day when that is the 29th to the 31st.
          const anchor = row.due_day ?? anchorOf(row.first_due);
          if (row.due_day === null && anchor !== null) await tx.run('UPDATE upkeep_jobs SET due_day = ? WHERE id = ?', [anchor, id]);
          await tx.run('UPDATE upkeep_jobs SET first_due = ? WHERE id = ?', [row.every_n && row.every_unit ? addInterval(row.first_due, row.every_n, row.every_unit, anchor) : null, id]);
        }
        if (input.reading != null) await noteReading(tx, row, input.reading, day);
        const when = { day, at: now() };
        for (const tool of await tx.all<{ item_id: number }>('SELECT item_id FROM upkeep_tools WHERE job_id = ?', [id])) {
          await noteHistory(tx, row.owner_id, { item_id: tool.item_id }, { what: 'used', job_id: id, job: row.name, activity: row.activity, ...when });
        }
        for (const s of await tx.all<{ item_id: number; quantity: number | null; unit: string | null }>('SELECT item_id, quantity, unit FROM upkeep_supplies WHERE job_id = ?', [id])) {
          const item = await tx.get<{ name: string; quantity: number | null; unit: string | null; low_at: number | null }>(
            'SELECT name, quantity, unit, low_at FROM items WHERE id = ?', [s.item_id]);
          if (!item) continue;
          const amount = s.quantity !== null ? units.convert(s.quantity, s.unit, item.unit) : null;
          await noteHistory(tx, row.owner_id, { item_id: s.item_id }, { what: 'used', job_id: id, job: row.name, activity: row.activity, note: s.quantity !== null ? `used ${units.amount(s.quantity, s.unit)}` : null, ...when });
          if (item.quantity === null || s.quantity === null || taken?.has(s.item_id)) continue;
          if (amount === null) { checkByHand.push(item.name); continue; }
          const left = rounded(Math.max(0, item.quantity - amount), 4);
          await tx.run('UPDATE items SET quantity = ?, updated_at = ? WHERE id = ?', [left, now(), s.item_id]);
          if (item.low_at !== null && left <= item.low_at) runningLow.push(item.name);
        }
      });
      if (sameDay) return { job: await whole(db, (await rows(db, 'AND j.id = ?', [id], id))[0]!), done: await doneList(db, id), to_buy: [], check_by_hand: [], added: false };
      // Outside the job's own change, as each of these keeps its own: the shopping list, and spending.
      const toBuy = await listLow(row.owner_id, runningLow);
      if (input.spend && cost) {
        const entry = await money(db, viewer, clock).addEntry({ label: row.name, cents: cost, day, note: clean(input.note, 300), category_id: input.spend.category_id ?? null });
        await db.run('UPDATE upkeep_done SET money_entry_id = ? WHERE id = ?', [entry.id, doneId]);
      }
      return { job: await whole(db, (await rows(db, 'AND j.id = ?', [id], id))[0]!), done: await doneList(db, id), to_buy: toBuy, check_by_hand: checkByHand, added: true };
    },

    /** Of these things, the ones now running low go on the grocery list (what a project used, projects.ts). */
    async buyLow(ids: number[]): Promise<string[]> {
      const low: string[] = [];
      for (const id of ids) {
        const item = await db.get<{ name: string }>('SELECT name FROM items WHERE id = ? AND owner_id = ? AND quantity IS NOT NULL AND low_at IS NOT NULL AND quantity <= low_at', [id, viewer]);
        if (item) low.push(item.name);
      }
      return listLow(viewer, low);
    },

    /** Take back a time it was marked done (its spending entry stays: that is changed in spending). */
    async undo(doneId: number): Promise<Job & { done: DoneRecord[] }> {
      const jobId = await atomic(db, async (tx) => {
        const found = await tx.get<{ job_id: number; done_by: number | null; day: string; turn_of: string | null }>('SELECT job_id, done_by, day, turn_of FROM upkeep_done WHERE id = ?', [doneId]);
        if (!found) throw new Problem(404, "That entry isn't here anymore. It may have been deleted.");
        const newest = await tx.get<{ id: number }>('SELECT id FROM upkeep_done WHERE job_id = ? ORDER BY id DESC LIMIT 1', [found.job_id]);
        // Whoever did a chore last, when it went on to someone else's turn, can still take that time back.
        const row = found.done_by === viewer && newest?.id === doneId ? (await rows(tx, 'AND j.id = ?', [found.job_id], found.job_id))[0] : await seen(tx, found.job_id);
        if (!row) throw new Problem(404, "That job isn't here anymore. It may have been deleted.");
        await tx.run('DELETE FROM upkeep_done WHERE id = ?', [doneId]);
        await takeBackTurn(tx, row, found);
        // A bill or renewal goes back to the date it was on.
        if (anchored(row.kind) && row.first_due && row.every_n && row.every_unit) {
          const anchor = row.due_day ?? anchorOf(row.first_due);
          if (row.due_day === null && anchor !== null) await tx.run('UPDATE upkeep_jobs SET due_day = ? WHERE id = ?', [anchor, row.id]);
          await tx.run('UPDATE upkeep_jobs SET first_due = ? WHERE id = ?', [addInterval(row.first_due, -row.every_n, row.every_unit, anchor), row.id]);
        }
        return row.id;
      });
      return getJob(jobId, jobId); // also when the turn went back to someone whose chores they do not see
    },

    /**
     * Whose turn it is now, put right by any adult in the household (someone is away, or did it and nobody said). The order stays as
     * it is: the turn goes on from here. What comes back is what they may see of it now, which can be the turn alone.
     */
    async setTurn(id: number, key: string): Promise<(Job & { done: DoneRecord[] }) | TurnOnly> {
      await atomic(db, async (tx) => {
        if (!(await isAdult(tx))) throw new Problem(403, 'Only an adult can change whose turn it is');
        const row = (await turnChores(tx, id)).length ? (await rows(tx, 'AND j.id = ?', [id], id))[0]! : await seen(tx, id);
        const keys = row.kind === 'chore' ? turnKeys(row.turns) : [];
        if (keys.length < 2) throw new Problem(400, "This chore doesn't take turns");
        if (!keys.includes(key) || !(await turnsHere(tx, [key], today())).has(key)) throw new Problem(404, "That person isn't in this chore's turns");
        if (turnNow(row) === key) return;
        await giveTurn(tx, id, key);
        await startTurn(tx, id);
      });
      return openJob(id);
    },

    /** The jobs due on each day from `start`, for the calendar. Anything late shows on today. */
    async dueBetween(start: string, days: number): Promise<{ day: string; job: Job }[]> {
      const end = addDays(start, days - 1);
      const now = today();
      const out: { day: string; job: Job }[] = [];
      for (const job of await listJobs()) {
        const late = job.due.state === 'overdue' || job.due.state === 'due';
        const on = job.due.next_day !== null && job.due.next_day >= now ? job.due.next_day : late ? now : null;
        if (on && on >= start && on <= end) out.push({ day: on, job });
      }
      return out;
    },

    /**
     * Who has done what this week (Monday to Sunday) and last: the points of the chores each person did, among
     * the chores this person owns or was given.
     */
    async scores(): Promise<{ week_start: string; point_cents: number | null; people: { name: string; this_week: number; last_week: number; done: number }[] }> {
      const day = today();
      const start = addDays(day, -((dayNumber(day) + 3) % 7));
      const rows = await db.all<{ name: string | null; day: string; points: number | null }>(
        `SELECT COALESCE(d.done_name, ${shown('u')}) AS name, d.day, d.points FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id LEFT JOIN users u ON u.id = d.done_by
         WHERE j.kind = 'chore' AND (j.owner_id = ? OR j.assigned_to = ?) AND d.day >= ? AND d.done_by IS NOT NULL`, [viewer, viewer, addDays(start, -7)]);
      const people = new Map<string, { name: string; this_week: number; last_week: number; done: number }>();
      for (const r of rows) {
        const one = people.get(r.name ?? '?') ?? { name: r.name ?? '?', this_week: 0, last_week: 0, done: 0 };
        if (r.day >= start) { one.this_week += r.points ?? 0; one.done += 1; } else one.last_week += r.points ?? 0;
        people.set(one.name, one);
      }
      const worth = await db.get<{ value: string | null }>("SELECT value FROM user_settings WHERE user_id = ? AND key = 'chore_point_cents'", [viewer]);
      return { week_start: start, point_cents: worth?.value ? Number(worth.value) : null, people: [...people.values()].sort((a, b) => b.this_week - a.this_week || a.name.localeCompare(b.name)) };
    },

    /**
     * A week of chores for the fridge: for each person in the household, each chore given to them, and the days
     * of the week it falls due, found the way the list finds them (from when it was last done, or its first due
     * day). A chore never done, with no day of its own, that comes round every week or more has no particular
     * day: it gets one box for the week (`anytime`). One that goes by no time at all is a box for the week too.
     * `week` is this week, next week or last, from today.
     */
    async chart(week: string | null | undefined, startOn: string | null | undefined): Promise<Chart> {
      if (week != null && !['last', 'this', 'next'].includes(week)) throw new Problem(400, 'Pick last week, this week or next');
      if (startOn != null && startOn !== 'sunday' && startOn !== 'monday') throw new Problem(400, 'A week starts on Sunday or Monday');
      const day = today();
      const first = addDays(weekStartOf(day, (startOn as StartOn | null) ?? 'sunday'), week === 'next' ? 7 : week === 'last' ? -7 : 0);
      const days = Array.from({ length: 7 }, (_, i) => addDays(first, i));
      const last = days[6]!;
      const groups = new Map<string, ChartGroup>();
      for (const m of (await db.all<{ id: number; name: string }>('SELECT id, name FROM household_members WHERE (owner_id = ? OR shared = 1) AND id NOT IN (SELECT member_id FROM care_people) ORDER BY name COLLATE NOCASE, id', [viewer]))) {
        groups.set(`m${m.id}`, { who: m.name, member_id: m.id, chores: [] });
      }
      for (const job of (await listJobs()).filter((j) => j.kind === 'chore')) {
        const key = job.member ? `m${job.member.id}` : job.assigned_to ? `u${job.assigned_to.id}` : 'anyone';
        const group = groups.get(key) ?? { who: job.member?.name ?? job.assigned_to?.name ?? null, member_id: job.member?.id ?? null, chores: [] };
        groups.set(key, group);
        const next = job.due.next_day;
        let due: string[] = [];
        let anytime = false;
        if (!job.every || next === null) anytime = true;
        else {
          // Late is due now; and a chore with no day of its own keeps the rhythm from today.
          const from = next < day ? day : next;
          due = daysDueIn(from, job.every.n, job.every.unit, first, last);
          const floating = !job.last_done && !job.first_due && job.every.n * { day: 1, week: 7, month: 30, year: 365 }[job.every.unit] >= 7;
          if (floating) { anytime = due.length > 0; due = []; }
        }
        // A chore that takes turns goes round: the first time from now is the person's whose turn it is, the next the one's after them.
        // Days gone by are left off, as whose they were is in the chore's own history.
        if (job.turns && job.every && next !== null && !anytime) {
          const turns = job.turns;
          const at = Math.max(0, turns.findIndex((p) => p.key === key));
          const from = next < day ? day : next;
          const days = daysDueIn(from, job.every.n, job.every.unit, from, last).map((on, i) => ({ on, key: turns[(at + i) % turns.length]!.key })).filter((d) => d.on >= first);
          for (const p of turns) {
            const theirs = days.filter((d) => d.key === p.key).map((d) => d.on);
            if (theirs.length === 0) continue;
            const one = groups.get(p.key) ?? { who: p.name, member_id: p.key.startsWith('m') ? Number(p.key.slice(1)) : null, chores: [] };
            groups.set(p.key, one);
            one.chores.push({ id: job.id, name: job.name, points: job.points, every: job.every, days: theirs, anytime: false });
          }
          continue;
        }
        if (!anytime && due.length === 0) continue;
        group.chores.push({ id: job.id, name: job.name, points: job.points, every: job.every, days: due, anytime });
      }
      const order = (g: ChartGroup) => (g.member_id !== null ? 0 : g.who !== null ? 1 : 2);
      const out = [...groups.values()].filter((g) => g.member_id !== null || g.chores.length > 0)
        .sort((a, b) => order(a) - order(b) || (a.who ?? '').localeCompare(b.who ?? ''));
      for (const g of out) g.chores.sort((a, b) => a.name.localeCompare(b.name));
      const worth = await db.get<{ value: string | null }>("SELECT value FROM user_settings WHERE user_id = ? AND key = 'chore_point_cents'", [viewer]);
      return { week_start: first, days, today: day, point_cents: worth?.value ? Number(worth.value) : null, groups: out };
    },

    /**
     * What each child has earned in a period, in points and in cents, and what of it is still to pay: the days
     * up to the one they were last marked paid through are already paid. Cents are whole numbers throughout.
     */
    async allowance(opts: { period?: string | null; from?: string | null; to?: string | null; start_on?: string | null } = {}): Promise<Allowance> {
      const period = (opts.period ?? 'this_week') as Period;
      if (!PERIODS.includes(period)) throw new Problem(400, 'Pick this week, last week, this month, last month or a range');
      if (opts.start_on != null && opts.start_on !== 'sunday' && opts.start_on !== 'monday') throw new Problem(400, 'A week starts on Sunday or Monday');
      const day = today();
      const range = periodRange(period, day, (opts.start_on as StartOn | null) ?? 'sunday', opts.from, opts.to);
      const members = await db.all<{ id: number; name: string }>('SELECT id, name FROM household_members WHERE (owner_id = ? OR shared = 1) AND id NOT IN (SELECT member_id FROM care_people) ORDER BY name COLLATE NOCASE, id', [viewer]);
      const worth = await pointCents();
      const paid = await paidRecords();
      const earned = await memberPoints(range.from, range.to);
      const cents = (points: number) => (worth ? points * worth : null);
      const people = members.map((m): AllowancePerson => {
        const through = paid[String(m.id)]?.through ?? null;
        const mine = earned.filter((r) => r.member_id === m.id);
        const sum = (rs: typeof mine) => rs.reduce((n, r) => n + r.points, 0);
        const owing = sum(mine.filter((r) => through === null || r.day > through));
        const points = sum(mine);
        return {
          id: m.id, name: m.name, done: mine.length, points, cents: cents(points), paid_through: through,
          paid_points: points - owing, paid_cents: cents(points - owing), owing_points: owing, owing_cents: cents(owing),
          pay_through: range.to < day ? range.to : day,
        };
      });
      const history = members.flatMap((m) => (paid[String(m.id)]?.payments ?? []).map((p, i) => ({ id: m.id, name: m.name, ...p, i })))
        .sort((a, b) => (a.on < b.on ? 1 : a.on > b.on ? -1 : b.i - a.i)).slice(0, 10).map(({ i: _i, ...p }) => p);
      return { period, ...range, today: day, point_cents: worth, people, history };
    },

    /**
     * Mark a child as paid, up to a day (today if none): what they earned on the days after the last payment, up
     * to that day. The value of a point then is kept with the payment, so changing it later does not change it.
     */
    async markPaid(memberId: number, through?: string | null): Promise<Allowance['history']> {
      const member = await db.get<{ id: number; name: string }>('SELECT id, name FROM household_members WHERE id = ? AND (owner_id = ? OR shared = 1)', [memberId, viewer]);
      if (!member) throw new Problem(404, "That person isn't in your household");
      const day = today();
      const upTo = dayOrNull(through) ?? day;
      if (upTo > day) throw new Problem(400, 'Someone can only be paid up to today');
      const paid = await paidRecords();
      const before = paid[String(member.id)];
      if (before && upTo <= before.through) throw new Problem(409, `${member.name} is already paid through ${before.through}`);
      const rows = (await memberPoints(before ? addDays(before.through, 1) : '0001-01-01', upTo)).filter((r) => r.member_id === member.id);
      const points = rows.reduce((n, r) => n + r.points, 0);
      if (points === 0) throw new Problem(400, `${member.name} has nothing to be paid for through that day`);
      const worth = await pointCents();
      const record = before ?? { through: upTo, payments: [] };
      record.through = upTo;
      record.payments.push({ on: day, through: upTo, points, cents: worth ? points * worth : null });
      record.payments = record.payments.slice(-KEPT_PAYMENTS);
      paid[String(member.id)] = record;
      await savePaid(paid);
      return (await this.allowance({ period: 'this_week' })).history;
    },

    /** Take back the last payment marked for a child: they are paid through the one before it again. */
    async undoPaid(memberId: number): Promise<Allowance['history']> {
      const paid = await paidRecords();
      const record = paid[String(memberId)];
      if (!record || record.payments.length === 0) throw new Problem(404, "There's no payment to undo.");
      record.payments.pop();
      const previous = record.payments[record.payments.length - 1];
      if (previous) record.through = previous.through; else delete paid[String(memberId)];
      await savePaid(paid);
      return (await this.allowance({ period: 'this_week' })).history;
    },

    /** The people in this household who have no sign-in of their own. */
    async members(): Promise<{ id: number; name: string }[]> {
      return db.all<{ id: number; name: string }>('SELECT id, name FROM household_members WHERE (owner_id = ? OR shared = 1) AND id NOT IN (SELECT member_id FROM care_people) ORDER BY name COLLATE NOCASE, id', [viewer]);
    },

    async addMember(name: string): Promise<{ id: number; name: string }[]> {
      const said = clean(name, 60);
      if (!said) throw new Problem(400, 'Say their name');
      const all = await this.members();
      if (all.some((m) => labelKey(m.name) === labelKey(said))) throw new Problem(409, `${said} is already in your household`);
      if (all.length >= 30) throw new Problem(400, 'A household holds 30 people at most');
      await db.run('INSERT INTO household_members (owner_id, name, created_at, shared) VALUES (?, ?, ?, 1)', [viewer, said, now()]);
      return this.members();
    },

    /** Change a child's name. Any adult may. */
    async renameMember(id: number, name: string): Promise<{ id: number; name: string }[]> {
      const said = clean(name, 60);
      if (!said) throw new Problem(400, 'Say their name');
      const all = await this.members();
      if (!all.some((m) => m.id === id)) throw new Problem(404, "That person isn't in your household");
      if (all.some((m) => m.id !== id && labelKey(m.name) === labelKey(said))) throw new Problem(409, `${said} is already in your household`);
      await db.run('UPDATE household_members SET name = ? WHERE id = ? AND shared = 1', [said, id]);
      return this.members();
    },

    /** Take someone out of the household. What they did stays in each chore's history, under their name. */
    async removeMember(id: number): Promise<{ id: number; name: string }[]> {
      // Someone in Caring for is taken out there (care.ts), not from the household's chores.
      if (await db.get('SELECT 1 AS one FROM care_people WHERE member_id = ? AND owner_id = ?', [id, viewer])) return this.members();
      await mustBeInCharge(db, viewer);
      const kid = await db.get<{ name: string }>('SELECT m.name FROM household_members m JOIN users u ON u.member_id = m.id WHERE m.id = ?', [id]);
      if (kid) throw new Problem(409, `${kid.name} has a sign-in. A person can't be removed while their sign-in is in the household.`);
      await atomic(db, async (tx) => {
        if (await tx.get('SELECT id FROM household_members WHERE id = ? AND shared = 1', [id])) await leaveTurns(tx, `m${id}`, today());
        await tx.run('DELETE FROM household_members WHERE id = ? AND shared = 1', [id]);
      });
      const paid = await paidRecords();
      if (paid[String(id)]) { delete paid[String(id)]; await savePaid(paid); }
      return this.members();
    },

    /** What a point is worth, for pocket money: so many cents, or nothing. */
    async setPointValue(cents: number | null): Promise<void> {
      if (cents !== null && !(Number.isInteger(cents) && cents >= 0 && cents <= 100000)) throw new Problem(400, 'What a point is worth is an amount, 0 or more');
      if (!cents) await db.run("DELETE FROM user_settings WHERE user_id = ? AND key = 'chore_point_cents'", [viewer]);
      else await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'chore_point_cents', ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value", [viewer, String(cents)]);
    },

    /** What a thing's latest reading is, and the place it's kept, for a job's page. */
    async thingReading(itemId: number): Promise<{ latest: number | null; place: string | null }> {
      const item = await db.get<{ place_id: number | null }>('SELECT place_id FROM items WHERE id = ? AND owner_id = ?', [itemId, viewer]);
      if (!item) throw new Problem(404, "That thing isn't here anymore. It may have been deleted.");
      const v = await db.get<{ v: number | null }>('SELECT MAX(value) AS v FROM readings WHERE item_id = ?', [itemId]);
      return { latest: v?.v ?? null, place: await placePath(db, viewer, item.place_id) };
    },
  };
}

export type Upkeep = ReturnType<typeof upkeep>;
