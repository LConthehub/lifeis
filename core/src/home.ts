/**
 * The front page: what today holds, and what wants attention, gathered from every section.
 *
 * Nothing is kept here. Each card is read from where it lives (the calendar, the kitchen, your things, your
 * projects, your collection) and links back there. A person can put any card out of sight; that choice is
 * the only thing this saves.
 */
import { isCleaning, neverDone, upkeep, type DueState, type Job } from './upkeep.ts';
import { calendar, type Entry } from './calendar.ts';
import { planList, PLAN_SOON_DAYS, type PlanLine } from './planList.ts';
import type { Fetcher } from './connections.ts';
import { counterSeen, dayCounters, type DayCounter } from './dayCounters.ts';
import { atomic, remembered, type Db, type Queries } from './db.ts';
import { homeServices, type ServiceView } from './homeServices.ts';
import type { FeatureKey } from './features.ts';
import { holidays, type HolidayCard } from './holidays.ts';
import { reachOf, within } from './household.ts';
import { inventory } from './inventory.ts';
import { kitchen } from './kitchen.ts';
import type { EquipmentShortage, PlannedMeal } from './kitchenTypes.ts';
import { life, type Section } from './life.ts';
import { media } from './media.ts';
import { lookBack } from './lookBack.ts';
import { isPaused } from './paused.ts';
import { Problem } from './problem.ts';
import { projects, type ProjectSummary } from './projects.ts';
import { problemCard } from './start.ts';
import { addDays, dayNumber, dayOfStamp, todayOf, type Clock } from './small.ts';
import { weather, type Forecast, type WeatherPlace } from './weather.ts';

/**
 * The cards, in the order they show, and the section each belongs to. A card with no section is for everyone.
 * The weather and email are only offered once they have been turned on (in Settings, under "Connections"),
 * and plans, coupons, routines and day counts only once there is one (look back once there is an earlier year to look back on), so a card never sits there about something a person doesn't use.
 * The email card's messages aren't in the summary: the page asks for those apart (they come from the provider).
 */
export const CARDS = [
  { key: 'jot', label: 'Jot it down', about: 'One line for a stray thought.', section: null },
  { key: 'routines', label: 'Routines', about: 'Today’s checklists to check off.', section: null },
  { key: 'days', label: 'The next three days', about: 'Today and the two days after.', section: 'planning' },
  { key: 'garden', label: 'Garden', about: 'What to do this week, and watering due.', section: null },
  { key: 'weather', label: 'Weather', about: 'Now and the days ahead.', section: null },
  { key: 'mail', label: 'Email', about: 'What’s unread.', section: null },
  { key: 'coming', label: 'Coming up', about: 'Plans, holidays, trips and birthdays.', section: 'planning' },
  { key: 'counters', label: 'Day counts', about: 'How long since a day, or until one.', section: null },
  { key: 'kitchen', label: 'Cooking', about: 'Today’s meals, the grocery list and pans you’re short of.', section: 'eating' },
  { key: 'pantry', label: 'Pantry', about: 'Running low and dates to check.', section: 'eating' },
  { key: 'coupons', label: 'Coupons', about: 'The ones about to run out.', section: 'eating' },
  { key: 'projects', label: 'Projects', about: 'What you have underway.', section: 'making' },
  { key: 'upkeep', label: 'Upkeep', about: 'Jobs due around the home.', section: 'keeping' },
  { key: 'things', label: 'Things', about: 'What is running low.', section: 'keeping' },
  { key: 'services', label: 'Home lab', about: 'The links you pinned.', section: 'keeping' },
  { key: 'collection', label: 'Collection', about: 'What is new, lent out, and lately watched, read or heard.', section: 'enjoying' },
  { key: 'week', label: 'This week in numbers', about: 'Events, meals, project time and what you enjoyed.', section: null },
  { key: 'lookback', label: 'Look back', about: 'This day in earlier years.', section: null },
] as const satisfies readonly { key: string; label: string; about: string; section: Section | null }[];
export type CardKey = (typeof CARDS)[number]['key'];
/** The household switch (features.ts) that tucks a card away: a section turned off hides its cards, and turning it back on shows them. */
const CARD_FEATURE: Partial<Record<CardKey, FeatureKey>> = { days: 'calendar', kitchen: 'meals', pantry: 'pantry', things: 'things', services: 'manual' };

export type HomeSummary = {
  /** Today where the person is, as 2046-03-05. */
  day: string;
  /** The cards to show, in order: those of the sections the person uses, less the ones they put out of sight. */
  cards: CardKey[];
  /**
   * The card to open on, for what bugs them most at home (their answer when they began), when it is showing.
   * Only while they have no order of their own: once they save one, their order wins and this is null.
   */
  first: CardKey | null;
  /** Every card they could show, for choosing, in their order, hidden ones in their places. */
  choices: { key: CardKey; label: string; about: string; shown: boolean }[];
  /** True once they have saved an order of their own. */
  custom_order: boolean;
  /** The boxes that take a whole row on a wide screen; the rest take half. `forget` is "Don't forget", which isn't one of the cards. */
  wide: SizeKey[];
  /** The cards they could show, in the usual order (for "Back to the usual"). */
  usual: CardKey[];
  days: { day: string; entries: Entry[] }[];
  /** `use_up` is null when nothing in the pantry is going off; else what is, and the best recipe for it. */
  kitchen: { meals: PlannedMeal[]; to_buy: number; short: EquipmentShortage[]; use_up: { soon: string[]; suggestion: { recipe_id: number; title: string; uses: string[] } | null } | null;
    /** Leftovers on their last safe day or the day before (or past it), the soonest first. */
    eat_soon: { id: number; label: string; days_left: number }[] };
  pantry: { low: string[]; expiring: { name: string; days_left: number }[];
    /** Canned batches put up before today whose jars have not been checked for a seal yet. */
    seals: { id: number; what: string; count: number }[] };
  projects: ProjectSummary[];
  /** The home service links the person pinned, and may still see. */
  services: ServiceView[];
  things: { low: { id: number; name: string; amount: string; kind: string }[]; total: number };
  /** Ammunition running low: only on the person's own Home page, and only when they keep ammunition. Never in anything shared. */
  ammo: { id: number; name: string; amount: string; caliber: string | null }[];
  /** Upkeep late, due or coming up soon, most pressing first. */
  upkeep: { id: number; name: string; kind: string; state: DueState; days_left: number | null; next_day: string | null; reading_left: number | null; next_reading: number | null; reading_unit: string | null; never_done?: boolean; who: string | null }[];
  collection: {
    total: number;
    wanted: number;
    lent: { id: number; title: string; to: string }[];
    lately: { id: number; title: string; type: string; day: string }[];
    /** Added in the last two weeks (by hand, a scan or a server sync), newest first: the first eight, and how many in all. */
    added: { id: number; title: string; type: string; cover: string | null }[];
    added_count: number;
  };
  /**
   * Plans, holiday and trip years, and birthdays under way or in the next sixty days, soonest first, each once;
   * and the holidays with something to say today (start planning, take-down, notes for next year), which the card
   * shows in place of that holiday's line. `upkeep` is the big things coming due in the same two months: a renewal,
   * or a job done once a year or less often (clean the gutters). Weekly chores and monthly bills stay on Upkeep.
   */
  coming: { lines: PlanLine[]; holidays: HolidayCard[]; upkeep: ComingUpkeep[] };
  /** The day counts they see: today, then the days ahead, then the past (dayCounters.ts). */
  counters: DayCounter[];
  /** Unused coupons with a week or less left, soonest first. */
  coupons: { currency: string; soon: { id: number; label: string; store: string | null; cents_off: number | null; percent_off: number | null; days_left: number }[] };
  weather: { place: WeatherPlace; forecast: Forecast | null } | null;
  /** Monday to Sunday of this week. A number is null when its section isn't one the person uses. */
  week: {
    start: string; end: string;
    events: number | null; meals_planned: number | null; meals_cooked: number | null;
    sessions: number | null; minutes: number | null; enjoyed: number | null;
  };
};

export type ComingUpkeep = { id: number; name: string; kind: 'renewal' | 'job'; day: string; /** Below 0 is late. */ days_until: number };

/** A renewal, or a job done once a year or less often. */
const bigUpkeep = (j: { kind: string; every: { n: number; unit: string } | null }) =>
  j.kind === 'renewal' || (j.kind === 'job' && j.every !== null && (j.every.unit === 'year' || (j.every.unit === 'month' && j.every.n >= 12)));

/** What can be Wide or Normal: every card, and "Don't forget". */
export type SizeKey = CardKey | 'forget';
const WIDE_BY_DEFAULT: SizeKey[] = ['forget', 'days'];

const SETTING = 'home_hidden_cards';
const ORDER = 'home_card_order';
/** Only the sizes the person chose, as {"jot": true}: true is Wide. The rest keep their usual size. */
const SIZES = 'home_card_wide';
const USUAL: CardKey[] = CARDS.map((card) => card.key);
const SIZED: SizeKey[] = ['forget', ...USUAL];

/** The boxes that are wide, from the sizes the person chose. */
const wideBoxes = (chosen: Partial<Record<SizeKey, boolean>>): SizeKey[] => SIZED.filter((key) => chosen[key] ?? WIDE_BY_DEFAULT.includes(key));

/** Which of these keys are cards, each once, in the order given. Anything else (a broken setting, a card that no longer exists) is skipped. */
const known = (list: unknown): CardKey[] => (Array.isArray(list) ? [...new Set(list)].filter((key): key is CardKey => USUAL.includes(key as CardKey)) : []);

/**
 * The saved order, as every card there is: the saved ones in their places, then any the saved list does not have
 * (new in a later version) at the end in their usual order.
 */
const fullOrder = (saved: CardKey[]): CardKey[] => [...saved, ...USUAL.filter((key) => !saved.includes(key))];

/** The usual order as this person sees it: the card for what bugs them most comes first, after the jot line. */
const leading = (keys: CardKey[], lead: CardKey | null): CardKey[] =>
  (lead === null || lead === 'jot' || !keys.includes(lead) ? keys : [...keys.filter((key) => key === 'jot'), lead, ...keys.filter((key) => key !== 'jot' && key !== lead)]);

/**
 * Where the cards go when the person arranges the ones they can see. `before` is every card in its place now,
 * `movable` the cards the person arranged (the ones they can see, hidden ones too), `wanted` that arrangement.
 * A card they cannot see right now (weather turned off, a section they do not use) is not in the arrangement. It keeps
 * following the movable card it followed before, wherever that goes; one that led the list (no movable card before it) stays
 * at the front. So turning it back on puts it next to the same neighbor it had.
 */
export function arranged(before: CardKey[], movable: Set<CardKey>, wanted: CardKey[]): CardKey[] {
  const front: CardKey[] = [];
  const behind = new Map<CardKey, CardKey[]>();
  let lead: CardKey | null = null;
  for (const key of before) {
    if (movable.has(key)) { lead = key; behind.set(key, []); } else if (lead === null) front.push(key); else behind.get(lead)!.push(key);
  }
  // A visible card the arrangement forgot to mention goes after the ones it names, in the order it had.
  const placed = [...new Set(wanted.filter((key) => movable.has(key))), ...before.filter((key) => movable.has(key) && !wanted.includes(key))];
  return [...front, ...placed.flatMap((key) => [key, ...(behind.get(key) ?? [])])];
}

export function home(db: Db, owner: number, clock: Clock = () => new Date(), fetcher?: Fetcher, noWeather = false) {
  /**
   * The hidden cards, and the saved order (null when they have none of their own). Each is asked for in these exact words:
   * `remembered` (db.ts) knows them, and answers from the settings it already has.
   */
  async function settings(q: Queries): Promise<{ hidden: CardKey[]; order: CardKey[] | null; sizes: Partial<Record<SizeKey, boolean>> }> {
    const raw = async (key: string): Promise<unknown> => {
      const text = (await q.get<{ value: string | null }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [owner, key]))?.value;
      try { return text ? JSON.parse(text) : null; } catch { return null; } // a broken setting is no setting
    };
    const list = await raw(SETTING);
    let hidden: CardKey[] = [];
    if (Array.isArray(list)) {
      // Coming up took the place of three cards; it stays hidden for someone who had hidden all three.
      if (['dates', 'plans', 'holidays'].every((old) => list.includes(old))) list.push('coming');
      hidden = USUAL.filter((key) => list.includes(key));
    }
    const saved = known(await raw(ORDER));
    const kept = await raw(SIZES);
    const sizes: Partial<Record<SizeKey, boolean>> = {};
    if (kept && typeof kept === 'object') for (const key of SIZED) { const wide = (kept as Record<string, unknown>)[key]; if (typeof wide === 'boolean') sizes[key] = wide; }
    return { hidden, order: saved.length > 0 ? saved : null, sizes };
  }

  /** Every card this person could show right now (before the hidden ones are taken out), in the usual order. */
  async function available(q: Db, profile: Awaited<ReturnType<ReturnType<typeof life>['getProfile']>>) {
    const sections = profile.sections;
    const off = profile.features.filter((f) => !f.on).map((f) => f.key);
    const skies = weather(q, owner, clock, fetcher, noWeather);
    const place = await skies.place();
    const hasServices = (await homeServices(q, owner, clock).pinned()).length > 0;
    // The kitchen and the calendar are the household's (household.ts).
    const reach = await reachOf(q, owner);
    // What there has to be one of for its card to be offered, asked in one question so the front page stays quick on a phone.
    // Routines: this person's or everyone's; a household member's show on the chore chart instead.
    const has = (await q.get<{ mail: number; coupons: number; routines: number; counters: number }>(`SELECT
      EXISTS (SELECT 1 FROM mail_accounts WHERE owner_id = ?) AS mail,
      EXISTS (SELECT 1 FROM coupons WHERE (owner_id = ? OR ${within('owner_id', reach)}) AND used_on IS NULL) AS coupons,
      EXISTS (SELECT 1 FROM routines WHERE for_member IS NULL AND (for_user = ? OR for_user IS NULL) AND (owner_id = ? OR for_user = ? OR for_user IS NULL)) AS routines,
      EXISTS (SELECT 1 FROM day_counters c WHERE ${counterSeen(owner, reach)}) AS counters`, [owner, owner, owner, owner, owner]))!;
    const hasMail = has.mail === 1 && !await isPaused(q, owner, 'mail');
    // Look back is offered once Life Is holds something from an earlier year: before that there is nothing to look back on.
    const hasPast = await lookBack(q, owner, clock).hasPast();
    const offered = CARDS.filter((card) => (card.key === 'weather' ? place !== null : card.key === 'mail' ? hasMail : card.key === 'routines' ? has.routines === 1 : card.key === 'counters' ? has.counters === 1 : card.key === 'lookback' ? hasPast : card.key === 'garden' ? Boolean(profile.areas?.includes('gardening'))
      : (card.section === null || sections.includes(card.section)) && !off.includes(CARD_FEATURE[card.key] as FeatureKey) && (card.key !== 'coupons' || has.coupons === 1) && (card.key !== 'services' || hasServices)));
    return { offered, place, skies };
  }

  return {
    async summary(): Promise<HomeSummary> {
      // Everything is read through one memory for this page: the same question asked twice (who is in reach, a setting, the things) is asked once.
      const q = remembered(db);
      const day = todayOf(clock);
      dayNumber(day);
      const profile = await life(q, owner, clock).getProfile();
      const sections = profile.sections;
      const off = profile.features.filter((f) => !f.on).map((f) => f.key);
      const { hidden: out, order: saved, sizes } = await settings(q);
      const { offered, place, skies } = await available(q, profile);
      // Their order when they have one (cards they cannot see are not in it), else the usual.
      // The usual has their first card in front here too, so Customize starts from what Home shows and moving one card moves no other.
      const asked = await problemCard(q, owner);
      const offeredKeys = offered.map((card) => card.key);
      const lead = offeredKeys.find((key) => key === asked) ?? null;
      const order = saved ? fullOrder(saved) : leading(offeredKeys, lead !== null && out.includes(lead) ? null : lead);
      const inOrder = order.flatMap((key) => offered.filter((card) => card.key === key));
      const cards = inOrder.map((card) => card.key).filter((key) => !out.includes(key));
      const shows = (key: CardKey) => cards.includes(key);

      const summary: HomeSummary = {
        // Their own order wins over "what bugs them most", which only picks the first card while they have none.
        day, cards, first: saved ? null : cards.find((key) => key === asked) ?? null,
        choices: inOrder.map((card) => ({ key: card.key, label: card.label, about: card.about, shown: !out.includes(card.key) })),
        custom_order: saved !== null, usual: leading(offeredKeys, lead), wide: wideBoxes(sizes),
        days: [], kitchen: { meals: [], to_buy: 0, short: [], use_up: null, eat_soon: [] }, pantry: { low: [], expiring: [], seals: [] }, projects: [],
        services: [], things: { low: [], total: 0 }, ammo: [], upkeep: [], collection: { total: 0, wanted: 0, lent: [], lately: [], added: [], added_count: 0 },
        coming: { lines: [], holidays: [], upkeep: [] }, counters: [], coupons: { currency: '$', soon: [] }, weather: null,
        week: { start: day, end: day, events: null, meals_planned: null, meals_cooked: null, sessions: null, minutes: null, enjoyed: null },
      };
      // Only what will be shown is read, so a section put out of sight costs nothing.
      if (shows('days')) {
        const entries = await calendar(q, owner, clock).between(day, 3);
        summary.days = [0, 1, 2].map((n) => addDays(day, n)).map((d) => ({ day: d, entries: entries.filter((e) => e.day === d) }));
      }
      // Each job shows once on the front page (owner, Dec 13, 2026). A job in the three days is left out of the Upkeep card below,
      // and watering due today is left to the Garden card, which has the Done buttons.
      const jobOf = (e: Entry): number | null => (e.kind === 'upkeep' && e.link ? Number(/\/things\/upkeep\/(\d+)$/.exec(e.link)?.[1] ?? 0) || null : null);
      // Cleaning shows only on the day it is due (late ones on today), and only when it is this person's or anyone's (owner, Dec 19, 2026).
      const cleaning = shows('days') || shows('upkeep') ? new Map((await upkeep(q, owner, clock).list()).filter(isCleaning).map((j) => [j.id, j])) : new Map<number, Job>();
      const forMe = (j: Job) => j.member === null && (j.assigned_to === null || j.assigned_to.id === owner);
      if (cleaning.size > 0) {
        summary.days = summary.days.map((d, n) => ({ ...d, entries: d.entries.filter((e) => { const j = cleaning.get(jobOf(e) ?? 0); return !j || (n === 0 && forMe(j)); }) }));
      }
      const inDays = new Set(summary.days.flatMap((d) => d.entries.map(jobOf)).filter((id): id is number => id !== null));
      if (shows('garden') && summary.days[0]) {
        const todays = summary.days[0].entries.map(jobOf).filter((id): id is number => id !== null);
        if (todays.length > 0) {
          const watering = new Set((await q.all<{ id: number }>(`SELECT water_job_id AS id FROM plants WHERE water_job_id IN (${todays.map(() => '?').join(', ')})`, todays)).map((r) => r.id));
          summary.days[0].entries = summary.days[0].entries.filter((e) => { const id = jobOf(e); return id === null || !watering.has(id); });
        }
      }
      if (shows('kitchen') || shows('pantry')) {
        const k = kitchen(q, owner, clock);
        if (shows('kitchen')) {
          summary.kitchen = {
            meals: await k.listPlan(day, 1),
            to_buy: await k.toBuyCount(),
            short: off.includes('things') ? [] : await k.equipmentCheck(day, 7),
            use_up: null,
            eat_soon: await k.eatSoon(1),
          };
          // The same question the pantry page asks, with one answer: the best recipe for what is going off.
          const useUp = off.includes('pantry') ? { soon: [], suggestions: [] } : await k.useItUp(5, 1);
          if (useUp.soon.length > 0) {
            const best = useUp.suggestions[0];
            summary.kitchen.use_up = { soon: useUp.soon.map((item) => item.name), suggestion: best ? { recipe_id: best.recipe_id, title: best.title, uses: best.uses } : null };
          }
        }
        if (shows('pantry')) {
          const pantry = await k.listPantry();
          summary.pantry = {
            low: pantry.low,
            expiring: pantry.items.filter((item) => item.days_left !== null && item.days_left <= 3).map((item) => ({ name: item.name, days_left: item.days_left! })),
            seals: (await k.sealChecks()).map((b) => ({ id: b.id, what: b.what, count: b.count })),
          };
        }
      }
      if (shows('projects')) {
        summary.projects = (await projects(q, owner, clock).listProjects()).filter((p) => ['active', 'paused', 'planned'].includes(p.status)).slice(0, 8);
      }
      if (shows('things')) {
        const all = await inventory(q, owner, clock).listItems();
        summary.things = { total: all.length, low: all.filter((item) => item.low).map(({ id, name, amount, kind }) => ({ id, name, amount, kind })).slice(0, 12) };
      }
      if (shows('things')) summary.ammo = await inventory(q, owner, clock).ammoLow();
      if (shows('services')) summary.services = await homeServices(q, owner, clock).pinned();
      if (shows('upkeep')) {
        summary.upkeep = (await upkeep(q, owner, clock).list()).filter((j) => ['overdue', 'due', 'soon'].includes(j.due.state) && !inDays.has(j.id)
          && (!cleaning.has(j.id) || (j.due.state !== 'soon' && forMe(j)))).slice(0, 8)
          .map((j) => ({ id: j.id, name: j.name, kind: j.kind, state: j.due.state, days_left: j.due.days_left, next_day: j.due.next_day,
            reading_left: j.due.reading_left, next_reading: j.due.next_reading, reading_unit: j.reading_unit, never_done: neverDone(j),
            who: j.member?.name ?? (j.assigned_to && j.assigned_to.id !== owner ? j.assigned_to.name : null) }));
      }
      if (shows('collection')) {
        const titles = await media(q, owner, clock).list();
        summary.collection = {
          total: titles.length,
          wanted: await media(q, owner, clock).wantedCount(),
          lent: titles.flatMap((t) => t.lent_to.map((to) => ({ id: t.id, title: t.title, to }))).slice(0, 12),
          lately: titles.filter((t) => t.last_on).sort((a, b) => (a.last_on! < b.last_on! ? 1 : -1)).slice(0, 5)
            .map((t) => ({ id: t.id, title: t.title, type: t.type, day: t.last_on! })),
          added: [], added_count: 0,
        };
        // New in the collection: owned titles added in the last 14 days (a wanted title is not new to the shelf).
        const since = addDays(day, -14);
        const fresh = titles.filter((t) => !t.wanted && !t.unowned && dayOfStamp(clock, t.added_at) >= since).sort((a, b) => (a.added_at < b.added_at ? 1 : a.added_at > b.added_at ? -1 : b.id - a.id));
        summary.collection.added = fresh.slice(0, 8).map((t) => ({ id: t.id, title: t.title, type: t.type, cover: t.cover ?? null }));
        summary.collection.added_count = fresh.length;
      }
      if (shows('coming')) {
        const lines = (await planList(q, owner, clock).list()).filter((l) => l.band === 'soon').slice(0, 8);
        const soon = addDays(day, PLAN_SOON_DAYS);
        const big = (await upkeep(q, owner, clock).list())
          .filter((j) => bigUpkeep(j) && j.due.next_day !== null && j.due.next_day <= soon)
          .map((j) => ({ id: j.id, name: j.name, kind: j.kind === 'renewal' ? 'renewal' as const : 'job' as const, day: j.due.next_day!, days_until: j.due.days_left ?? 0 }))
          .sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name)).slice(0, 4);
        summary.coming = { lines, holidays: await holidays(q, owner, clock).cards(), upkeep: big };
      }
      if (shows('counters')) summary.counters = await dayCounters(q, owner, clock).list();
      if (shows('coupons')) {
        const sign = await q.get<{ value: string | null }>("SELECT value FROM user_settings WHERE user_id = ? AND key = 'shopping_currency'", [owner]);
        summary.coupons = {
          currency: sign?.value ?? '$',
          soon: (await q.all<{ id: number; label: string; store: string | null; cents_off: number | null; percent_off: number | null; expires_on: string }>(
            `SELECT id, label, store, cents_off, percent_off, expires_on FROM coupons
             WHERE ${within('owner_id', await reachOf(q, owner))} AND used_on IS NULL AND expires_on >= ? AND expires_on <= ? ORDER BY expires_on, id LIMIT 8`, [day, addDays(day, 7)]))
            .map(({ expires_on, ...c }) => ({ ...c, days_left: dayNumber(expires_on) - dayNumber(day) })),
        };
      }
      if (shows('weather') && place) summary.weather = { place, forecast: (await skies.status()).forecast };
      if (shows('week')) {
        // 1970-01-01 was a Thursday, so this counts back to Monday.
        const start = addDays(day, -((dayNumber(day) + 3) % 7));
        const end = addDays(start, 6);
        const count = async (sql: string) => (await q.get<{ n: number; total: number | null }>(sql, [owner, start, end]))!;
        const week: HomeSummary['week'] = { ...summary.week, start, end };
        if (sections.includes('planning') && !off.includes('calendar')) {
          const reach = await reachOf(q, owner);
          week.events = (await count(`SELECT COUNT(*) AS n, 0 AS total FROM events WHERE (owner_id = ? OR (just_me = 0 AND ${within('owner_id', reach)})) AND yearly = 0 AND repeats IS NULL AND COALESCE(end_day, day) >= ? AND day <= ?`)).n
            + (await calendar(q, owner, clock).yearly(start, 7)).length
            + (await calendar(q, owner, clock).events(start, 7)).filter((e) => e.repeats).length;
        }
        if (sections.includes('eating') && !off.includes('meals')) {
          const meals = await count(`SELECT COUNT(*) AS n, COUNT(cooked_on) AS total FROM meal_plan WHERE (owner_id = ? OR ${within('owner_id', await reachOf(q, owner))}) AND day >= ? AND day <= ?`);
          [week.meals_planned, week.meals_cooked] = [meals.n, meals.total ?? 0];
        }
        if (sections.includes('making')) {
          const worked = await count(`SELECT COUNT(*) AS n, SUM(s.minutes) AS total FROM project_sessions s JOIN projects p ON p.id = s.project_id
            WHERE p.owner_id = ? AND s.day >= ? AND s.day <= ?`);
          [week.sessions, week.minutes] = [worked.n, worked.total ?? 0];
        }
        if (sections.includes('enjoying')) {
          week.enjoyed = (await count('SELECT COUNT(DISTINCT l.media_id) AS n, 0 AS total FROM media_log l JOIN media m ON m.id = l.media_id WHERE m.owner_id = ? AND l.day >= ? AND l.day <= ?')).n;
        }
        summary.week = week;
      }
      return summary;
    },

    /** Choose which cards are out of sight. Cards not named are shown. */
    async hideCards(keys: string[]): Promise<HomeSummary> {
      return this.saveCards(keys);
    },

    /**
     * Save what the person chose in Customize Home: the cards out of sight, and (when sent) the order and the sizes.
     * `order` left out keeps the saved order as it is; `null` or an empty list goes back to the usual order.
     * `wide` names the boxes to be wide among those they can see (and "Don't forget"); left out keeps the saved sizes,
     * `null` goes back to the usual sizes.
     * A card the person cannot see right now (weather turned off, a section off) keeps its hidden state and its
     * place when it is not named: only the cards they can see are theirs to change here.
     * The settings are written together, or not at all.
     */
    async saveCards(keys: string[], order?: string[] | null, wide?: string[] | null): Promise<HomeSummary> {
      const bad = (key: string) => !CARDS.some((card) => card.key === key);
      if (keys.some(bad) || (order ?? []).some(bad) || (wide ?? []).some((key) => key !== 'forget' && bad(key))) throw new Problem(400, "One of those isn't a card on the front page");
      const q = remembered(db);
      const { offered } = await available(q, await life(q, owner, clock).getProfile());
      const now = await settings(q);
      const movable = new Set<CardKey>([...offered.map((card) => card.key), ...known(order ?? [])]);
      const named = new Set(keys);
      const hide = USUAL.filter((key) => named.has(key) || (!movable.has(key) && now.hidden.includes(key)));
      await atomic(db, async (tx) => {
        const put = (key: string, value: string) => tx.run(
          `INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
           ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value`, [owner, key, value]);
        await put(SETTING, JSON.stringify(hide));
        if (order === null || (order !== undefined && order.length === 0)) await tx.run('DELETE FROM user_settings WHERE user_id = ? AND key = ?', [owner, ORDER]);
        else if (order !== undefined) await put(ORDER, JSON.stringify(arranged(fullOrder(now.order ?? []), movable, known(order))));
        if (wide === null) await tx.run('DELETE FROM user_settings WHERE user_id = ? AND key = ?', [owner, SIZES]);
        else if (wide !== undefined) {
          const chosen = { ...now.sizes };
          // Only a size that differs from the usual one is kept, so a later change to the usual sizes still reaches the rest.
          for (const key of ['forget', ...movable] as SizeKey[]) {
            const is = wide.includes(key);
            if (is === WIDE_BY_DEFAULT.includes(key)) delete chosen[key]; else chosen[key] = is;
          }
          await put(SIZES, JSON.stringify(chosen));
        }
      });
      return this.summary();
    },
  };
}

export type Home = ReturnType<typeof home>;
