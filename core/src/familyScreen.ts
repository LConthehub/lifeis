/**
 * The family screen: one sign-in for a shared screen (a photo frame or a computer in the family room), made by a
 * person in charge. It shows the week, what is coming up, the grocery list and where the family's things are, and
 * nothing else.
 *
 * What it can see and do is decided twice, so one mistake is not enough to let something out:
 *   1. server/src/kinds.ts lets a family screen reach only its own addresses (/api/family-screen/...), its own sign-in
 *      status and signing out. Every other address is refused before it is looked at.
 *   2. This file picks what goes back: events and plans with their title and time only (never an event's note, never a
 *      just-me one), meals, chores and home jobs by name (never a bill, a renewal or an amount), food to use up, the
 *      grocery list, and where a thing or a title is kept (never a gun or ammunition, never a place the adult hid).
 *
 * It is never an adult, never in charge and never an admin: it is made with all three off, and nothing can turn them
 * on for it (household.ts only puts adults in charge, and only the first account is an admin).
 *
 * Its settings are kept on the family screen's own sign-in, under FAMILY_SCREEN_SETTING, and only an adult changes them.
 */
import { calendar, type EntryKind } from './calendar.ts';
import type { Db, Queries } from './db.ts';
import { placePaths } from './inventory.ts';
import { kitchen } from './kitchen.ts';
import { Problem } from './problem.ts';
import { householdAdult, kindOf } from './signins.ts';
import { addDays, todayOf, type Clock } from './small.ts';
import { lateWords, upkeep } from './upkeep.ts';
import type { Fetcher } from './connections.ts';
import { weather } from './weather.ts';
import { familySettings } from './familySettings.ts';
import { isTurnedOff } from './turnOff.ts';

export { FAMILY_SCREEN_SETTING, FAMILY_WEATHER_SENDS, familySettings, type FamilyScreenSettings } from './familySettings.ts';

export type FamilyLine = {
  kind: 'event' | 'plan' | 'meal' | 'chore' | 'job' | 'use_by';
  day: string;
  time: string | null;
  title: string;
  /** A few words: "dinner", "Sam", "Was due Nov 17". Never an event's note or an amount. */
  detail: string | null;
};

export type FamilyGrocery = { id: number; label: string; amount: string; done: boolean };

export type FamilyFound = { kind: 'thing' | 'title'; title: string; where: string | null };

export type FamilyWeather = { place: string; now: { temperature: number; words: string; icon: string }; days: { day: string; high: number; low: number; words: string; icon: string }[] } | null;

const SHOWN_KINDS: EntryKind[] = ['event', 'plan', 'meal', 'use_by'];
const MAX_FOUND = 12;

const like = (word: string) => `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** The places the adult hid, and every place inside them. */
function hiddenWithin(places: { id: number; parent_id: number | null }[], hidden: number[]): Set<number> {
  const out = new Set<number>();
  const byParent = new Map<number, number[]>();
  for (const p of places) if (p.parent_id !== null) byParent.set(p.parent_id, [...(byParent.get(p.parent_id) ?? []), p.id]);
  const walk = (id: number, depth: number) => {
    if (out.has(id) || depth > 50) return;
    out.add(id);
    for (const child of byParent.get(id) ?? []) walk(child, depth + 1);
  };
  for (const id of hidden) walk(id, 0);
  return out;
}

export function familyScreen(db: Db, screen: number, clock: Clock = () => new Date(), fetcher?: Fetcher) {
  async function mustBeScreen(): Promise<number> {
    const me = await kindOf(db, screen);
    if (!me || me.kind !== 'family') throw new Problem(403, 'This is only for a family screen.');
    const maker = await householdAdult(db, screen);
    if (await isTurnedOff(db, maker)) throw new Problem(403, 'The person who made this family screen is turned off. Someone in charge can make a new one.');
    return maker;
  }

  return {
    /** The screen's name, today, and the next `days` days. */
    async week(days = 7): Promise<{ today: string; lines: FamilyLine[] }> {
      const maker = await mustBeScreen();
      const today = todayOf(clock);
      // Read as the screen itself: it sees the household's events and plans, never an adult's just-me ones.
      const entries = await calendar(db, screen, clock).between(today, days);
      const lines: FamilyLine[] = [];
      for (const e of entries) {
        if (!SHOWN_KINDS.includes(e.kind)) continue;
        const detail = e.kind === 'meal' ? e.detail : null;
        lines.push({ kind: e.kind as FamilyLine['kind'], day: e.day, time: e.time, title: e.title, detail });
      }
      // Chores and home jobs from the adult who made the screen: by name, with who does it. Never a bill or a renewal.
      for (const { day, job } of await upkeep(db, maker, clock).dueBetween(today, days)) {
        if (job.kind !== 'chore' && job.kind !== 'job') continue;
        const who = job.member?.name ?? job.assigned_to?.name ?? null;
        lines.push({ kind: job.kind, day, time: null, title: job.name, detail: [lateWords(job, today), who].filter(Boolean).join(' · ') || null });
      }
      const order: FamilyLine['kind'][] = ['event', 'plan', 'meal', 'chore', 'job', 'use_by'];
      lines.sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? '99').localeCompare(b.time ?? '99') || order.indexOf(a.kind) - order.indexOf(b.kind) || a.title.localeCompare(b.title));
      return { today, lines: lines.filter((l) => l.day <= addDays(today, days - 1)) };
    },

    /** The household's grocery list: what to buy and how much. No prices. */
    async groceries(): Promise<FamilyGrocery[]> {
      const maker = await mustBeScreen();
      return (await kitchen(db, maker, clock).listGrocery()).map((g) => ({ id: g.id, label: g.label, amount: g.amount, done: g.done }));
    },
    async addGrocery(label: string): Promise<FamilyGrocery[]> {
      const maker = await mustBeScreen();
      await kitchen(db, maker, clock).addGrocery({ label });
      return this.groceries();
    },
    async tickGrocery(id: number, done: boolean): Promise<FamilyGrocery[]> {
      const maker = await mustBeScreen();
      await kitchen(db, maker, clock).tickGrocery(id, { done });
      return this.groceries();
    },

    /** Where a thing or a title is kept: its name and its place. Never a gun or ammunition, never a hidden place. */
    async find(query: string): Promise<FamilyFound[]> {
      const maker = await mustBeScreen();
      if (query.length > 100) throw new Problem(400, 'Search for something shorter');
      const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
      if (!words.length) return [];
      const { hidden_places } = await familySettings(db, screen);
      const places = await db.all<{ id: number; parent_id: number | null; name: string; note: string | null }>('SELECT id, parent_id, name, note FROM places WHERE owner_id = ?', [maker]);
      const paths = placePaths(places);
      const hidden = hiddenWithin(places, hidden_places);
      const every = (columns: string[]) => ({
        sql: words.map(() => `(${columns.map((c) => `LOWER(COALESCE(${c}, '')) LIKE ? ESCAPE '\\'`).join(' OR ')})`).join(' AND '),
        args: words.flatMap((w) => columns.map(() => like(w))),
      });
      const out: FamilyFound[] = [];
      const things = every(['i.name', 'k.name']);
      for (const t of await db.all<{ name: string; place_id: number | null }>(
        `SELECT i.name, i.place_id FROM items i JOIN kinds k ON k.id = i.kind_id
         WHERE i.owner_id = ? AND i.gone_on IS NULL AND k.guard IS NULL AND (${things.sql}) ORDER BY i.name COLLATE NOCASE LIMIT 40`, [maker, ...things.args])) {
        if (t.place_id !== null && hidden.has(t.place_id)) continue;
        out.push({ kind: 'thing', title: t.name, where: t.place_id !== null ? (paths.get(t.place_id) ?? null) : null });
      }
      const titles = every(['m.title', 'm.creator']);
      for (const m of await db.all<{ title: string; place_id: number | null }>(
        `SELECT m.title, (SELECT c.place_id FROM media_copies c WHERE c.media_id = m.id AND c.place_id IS NOT NULL ORDER BY c.id LIMIT 1) AS place_id
         FROM media m WHERE m.owner_id = ? AND m.listed_only = 0 AND (${titles.sql}) ORDER BY m.title COLLATE NOCASE LIMIT 40`, [maker, ...titles.args])) {
        if (m.place_id !== null && hidden.has(m.place_id)) continue;
        out.push({ kind: 'title', title: m.title, where: m.place_id !== null ? (paths.get(m.place_id) ?? null) : null });
      }
      return out.slice(0, MAX_FOUND);
    },

    /** The forecast, only when the screen's switch is on and the adult who made it has weather on. */
    async weather(held = false): Promise<FamilyWeather> {
      const maker = await mustBeScreen();
      if (!(await familySettings(db, screen)).weather || held) return null;
      const sky = await weather(db, maker, clock, fetcher, held).status();
      if (!sky.place || !sky.forecast) return null;
      return {
        place: sky.place.name,
        now: sky.forecast.now,
        days: sky.forecast.days.map((d) => ({ day: d.day, high: d.high, low: d.low, words: d.words, icon: d.icon })),
      };
    },
  };
}
