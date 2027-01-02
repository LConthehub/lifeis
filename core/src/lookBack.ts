/**
 * Look back: what Life Is holds for one past day, what it holds for today's date in earlier years ("this time last year"),
 * and a year in review.
 *
 * Nothing new is kept for any of it. Every line is read from what is already there: plans, the calendar, meals, project
 * work, upkeep, what was watched, read or heard, things added, recipes saved, pictures, a pet's weight, and the person's own
 * jottings. Nothing is looked up anywhere else, and nothing leaves the device.
 *
 * Who sees what is the same as on the pages themselves: the kitchen and the calendar are the household's, the rest is the
 * person's own. A jotting is private to its writer, so only the reader's own are here, marked `own`. Left out on purpose:
 * money, medicines, checkups and check-ins, the people someone looks after, calendars followed from elsewhere, and guns and
 * ammunition. Dates that come every year (a birthday) are left out too: they would be on every year's page.
 */
import type { Db, Queries } from './db.ts';
import { reachOf, seenWhere, within } from './household.ts';
import { Problem } from './problem.ts';
import { dayNumber, todayOf, type Clock } from './small.ts';

export type BackKind = 'plan' | 'event' | 'meal' | 'session' | 'step' | 'finished' | 'upkeep' | 'media' | 'thing' | 'recipe' | 'picture' | 'weighed' | 'jotting';
/** One line of a past day. `title` is the person's own words (a name, a step, a caption); the page says the rest. */
export type BackLine = {
  kind: BackKind;
  title: string;
  /** A few more words: "dinner", the project a step belongs to, "41.5 lb". */
  detail: string | null;
  minutes?: number | null;
  link: string | null;
  picture?: string | null;
  /** True for the reader's own jotting: only they see it. */
  own?: boolean;
};
export type BackDay = { day: string; lines: BackLine[] };
export type SameDay = { day: string; years: { year: number; years_ago: number; day: string; lines: BackLine[] }[] };

export type Named = { name: string; link: string | null; times?: number };
/** A year in review. Every number is a count of what Life Is holds; nothing is guessed. */
export type Recap = {
  year: number;
  /** True for the year that is still going: the numbers are so far. */
  so_far: boolean;
  /** True when Life Is holds nothing for that year. */
  empty: boolean;
  meals: { cooked: number; top: Named[]; new_recipes: number };
  projects: { finished: Named[]; finished_count: number; minutes: number; sittings: number; steps: number };
  upkeep: { done: number; top: Named[] };
  things: { added: number };
  plans: { held: Named[]; count: number };
  calendar: { events: number };
  media: { type: string; n: number }[];
  pictures: number;
  /** The reader's own jottings: how many they wrote and how many they tied to something. */
  jottings: { written: number; tied: number };
  /** The month (1 to 12) the most was cooked, worked on and done in, or null when nothing was. */
  busiest_month: number | null;
  /** The years there is something for, newest first, for stepping from one to the next. */
  years: number[];
};

/** How many years back "this time last year" looks. */
export const YEARS_BACK = 10;
const SHORT = 5;
const leap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
/** The same date in another year. The 29th of February is the 28th in a year without one. */
const inYear = (day: string, year: number) => (day.slice(5) === '02-29' && !leap(year) ? `${year}-02-28` : `${year}${day.slice(4)}`);
const isDay = (day: unknown): day is string => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(dayNumber(day));

export function lookBack(db: Db, owner: number, clock: Clock = () => new Date()) {
  const today = () => todayOf(clock);

  async function linesOn(q: Queries, day: string, reach: number[]): Promise<BackLine[]> {
    const lines: BackLine[] = [];
    const seen = (column: string, justMe: string) => seenWhere(column, justMe, owner, reach);
    type Row = Record<string, string | number | null>;
    const rows = (sql: string, args: (string | number)[] = []) => q.all<Row>(sql, args);
    const text = (value: string | number | null | undefined) => (value == null ? null : String(value));

    for (const p of await rows(`SELECT id, name FROM plans WHERE ${seen('owner_id', 'just_me')} AND start_day <= ? AND end_day >= ? ORDER BY start_day, id`, [day, day])) {
      lines.push({ kind: 'plan', title: String(p.name), detail: null, link: `/plans/${p.id}` });
    }
    for (const e of await rows(
      `SELECT title, time FROM events WHERE ${seen('owner_id', 'just_me')} AND yearly = 0 AND repeats IS NULL AND day <= ? AND COALESCE(end_day, day) >= ? ORDER BY time IS NULL DESC, time, id`, [day, day])) {
      lines.push({ kind: 'event', title: String(e.title), detail: text(e.time), link: null });
    }
    for (const m of await rows(
      `SELECT m.meal, m.title, m.recipe_id, r.title AS recipe FROM meal_plan m LEFT JOIN recipes r ON r.id = m.recipe_id
       WHERE ${within('m.owner_id', reach)} AND m.day = ? ORDER BY m.id`, [day])) {
      lines.push({ kind: 'meal', title: String(m.recipe ?? m.title ?? 'A meal'), detail: text(m.meal), link: m.recipe_id && m.recipe !== null ? `/recipes/${m.recipe_id}` : null });
    }
    // Cooked without being on the week: it still happened.
    for (const c of await rows(
      `SELECT r.id, r.title FROM recipe_cooked c JOIN recipes r ON r.id = c.recipe_id
       WHERE ${within('r.owner_id', reach)} AND c.day = ? AND c.meal_plan_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM meal_plan m WHERE m.recipe_id = r.id AND m.day = c.day) ORDER BY c.id`, [day])) {
      lines.push({ kind: 'meal', title: String(c.title), detail: null, link: `/recipes/${c.id}` });
    }
    for (const s of await rows(
      `SELECT s.minutes, s.note, p.id, p.name FROM project_sessions s JOIN projects p ON p.id = s.project_id WHERE p.owner_id = ? AND s.day = ? ORDER BY s.id`, [owner, day])) {
      lines.push({ kind: 'session', title: String(s.name), detail: text(s.note), minutes: s.minutes as number | null, link: `/projects/${s.id}` });
    }
    for (const s of await rows(
      `SELECT t.text, p.id, p.name FROM project_steps t JOIN projects p ON p.id = t.project_id WHERE p.owner_id = ? AND t.done_on = ? ORDER BY t.position, t.id`, [owner, day])) {
      lines.push({ kind: 'step', title: String(s.text), detail: String(s.name), link: `/projects/${s.id}` });
    }
    for (const p of await rows('SELECT id, name FROM projects WHERE owner_id = ? AND finished_on = ? ORDER BY id', [owner, day])) {
      lines.push({ kind: 'finished', title: String(p.name), detail: null, link: `/projects/${p.id}` });
    }
    for (const d of await rows(
      `SELECT j.id, j.name FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id WHERE j.owner_id = ? AND d.day = ? ORDER BY d.id`, [owner, day])) {
      lines.push({ kind: 'upkeep', title: String(d.name), detail: null, link: `/things/upkeep/${d.id}` });
    }
    for (const l of await rows(
      `SELECT m.id, m.title, m.type FROM media_log l JOIN media m ON m.id = l.media_id WHERE m.owner_id = ? AND l.day = ? ORDER BY l.id`, [owner, day])) {
      lines.push({ kind: 'media', title: String(l.title), detail: text(l.type), link: `/media/${l.id}` });
    }
    for (const h of await rows(
      `SELECT i.id, i.name FROM item_history h JOIN items i ON i.id = h.item_id JOIN kinds k ON k.id = i.kind_id
       WHERE h.owner_id = ? AND i.owner_id = ? AND h.what = 'added' AND h.day = ? AND k.guard IS NULL ORDER BY h.id`, [owner, owner, day])) {
      lines.push({ kind: 'thing', title: String(h.name), detail: null, link: `/things/${h.id}` });
    }
    for (const r of await rows(`SELECT id, title FROM recipes WHERE ${within('owner_id', reach)} AND substr(created_at, 1, 10) = ? ORDER BY id`, [day])) {
      lines.push({ kind: 'recipe', title: String(r.title), detail: null, link: `/recipes/${r.id}` });
    }
    for (const p of await rows(
      `SELECT x.id, x.caption, p.id AS plan_id, p.name FROM plan_photos x JOIN plans p ON p.id = x.plan_id
       WHERE ${seen('p.owner_id', 'p.just_me')} AND substr(x.created_at, 1, 10) = ? ORDER BY x.id`, [day])) {
      lines.push({ kind: 'picture', title: String(p.caption ?? p.name), detail: p.caption ? String(p.name) : null, link: `/plans/${p.plan_id}`, picture: `/api/plans/photos/${p.id}` });
    }
    for (const p of await rows(
      `SELECT x.id, x.caption, p.id AS project_id, p.name FROM project_pictures x JOIN projects p ON p.id = x.project_id
       WHERE p.owner_id = ? AND x.kind = 'mine' AND substr(x.created_at, 1, 10) = ? ORDER BY x.id`, [owner, day])) {
      lines.push({ kind: 'picture', title: String(p.caption ?? p.name), detail: p.caption ? String(p.name) : null, link: `/projects/${p.project_id}`, picture: `/api/projects/pictures/${p.id}` });
    }
    for (const w of await rows(
      `SELECT p.id, p.name, w.value, w.unit FROM pet_weights w JOIN pets p ON p.id = w.pet_id WHERE (p.owner_id = ? OR p.shared = 1) AND w.day = ? ORDER BY w.id`, [owner, day])) {
      lines.push({ kind: 'weighed', title: String(w.name), detail: `${w.value} ${w.unit}`, link: `/things/pets/${w.id}` });
    }
    for (const j of await rows('SELECT id, text FROM jottings WHERE owner_id = ? AND substr(created_at, 1, 10) = ? ORDER BY id', [owner, day])) {
      lines.push({ kind: 'jotting', title: String(j.text), detail: null, link: `/jottings?at=${j.id}`, own: true });
    }
    return lines;
  }

  /** The first year Life Is holds anything for, or this year when it holds nothing. */
  async function firstYear(q: Queries, reach: number[]): Promise<number> {
    const firsts = await q.all<{ day: string | null }>(
      `SELECT MIN(day) AS day FROM meal_plan WHERE ${within('owner_id', reach)}
       UNION ALL SELECT MIN(start_day) FROM plans WHERE ${seenWhere('owner_id', 'just_me', owner, reach)}
       UNION ALL SELECT MIN(day) FROM events WHERE ${seenWhere('owner_id', 'just_me', owner, reach)} AND yearly = 0
       UNION ALL SELECT MIN(c.day) FROM recipe_cooked c JOIN recipes r ON r.id = c.recipe_id WHERE ${within('r.owner_id', reach)}
       UNION ALL SELECT MIN(s.day) FROM project_sessions s JOIN projects p ON p.id = s.project_id WHERE p.owner_id = ?
       UNION ALL SELECT MIN(d.day) FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id WHERE j.owner_id = ?
       UNION ALL SELECT MIN(day) FROM item_history WHERE owner_id = ?
       UNION ALL SELECT MIN(substr(created_at, 1, 10)) FROM jottings WHERE owner_id = ?`, [owner, owner, owner, owner]);
    const now = Number(today().slice(0, 4));
    const years = firsts.map((f) => Number(String(f.day ?? '').slice(0, 4))).filter((y) => y >= 1900 && y <= now);
    return years.length ? Math.min(...years) : now;
  }

  const count = async (q: Queries, sql: string, args: (string | number)[]) => (await q.get<{ n: number }>(sql, args))?.n ?? 0;

  return {
    /** One day: everything Life Is holds for it. A day still to come has nothing to look back on. */
    async day(day: unknown): Promise<BackDay> {
      if (!isDay(day)) throw new Problem(400, 'day is a date, as 2046-03-05');
      if (day > today()) return { day, lines: [] };
      return { day, lines: await linesOn(db, day, await reachOf(db, owner)) };
    },

    /** Today's date in earlier years, newest first: only the years that hold something. `short` keeps a few lines of each, for Home. */
    async sameDay(short = false): Promise<SameDay> {
      const now = today();
      const reach = await reachOf(db, owner);
      const first = await firstYear(db, reach);
      const thisYear = Number(now.slice(0, 4));
      const years: SameDay['years'] = [];
      for (let year = thisYear - 1; year >= first && year >= thisYear - YEARS_BACK; year -= 1) {
        const day = inYear(now, year);
        const lines = await linesOn(db, day, reach);
        if (lines.length) years.push({ year, years_ago: thisYear - year, day, lines: short ? lines.slice(0, SHORT) : lines });
      }
      return { day: now, years };
    },

    /** True once Life Is holds something from a year ago or more: only then is there anything to look back on. */
    async hasPast(reach?: number[]): Promise<boolean> {
      return (await firstYear(db, reach ?? await reachOf(db, owner))) < Number(today().slice(0, 4));
    },

    /** The year in review. A year still to come, or one before anything was kept, is empty. */
    async year(year: unknown): Promise<Recap> {
      const now = today();
      const thisYear = Number(now.slice(0, 4));
      if (!(typeof year === 'number' && Number.isInteger(year) && year >= 1900 && year <= 9999)) throw new Problem(400, 'year is a year, as 2046');
      const reach = await reachOf(db, owner);
      const from = `${year}-01-01`;
      const to = year === thisYear ? now : year > thisYear ? '0000-00-00' : `${year}-12-31`;
      const house = within('r.owner_id', reach);
      const seen = seenWhere('owner_id', 'just_me', owner, reach);
      const named = (list: { id: number; name: string; times?: number }[], link: (id: number) => string): Named[] =>
        list.map((x) => ({ name: x.name, link: link(x.id), ...(x.times !== undefined ? { times: x.times } : {}) }));

      const cooked = await count(db, `SELECT COUNT(*) AS n FROM meal_plan WHERE ${within('owner_id', reach)} AND cooked_on >= ? AND cooked_on <= ?`, [from, to])
        + await count(db, `SELECT COUNT(*) AS n FROM recipe_cooked c JOIN recipes r ON r.id = c.recipe_id WHERE ${house} AND c.meal_plan_id IS NULL AND c.day >= ? AND c.day <= ?`, [from, to]);
      const top = await db.all<{ id: number; name: string; times: number }>(
        `SELECT r.id, r.title AS name, COUNT(*) AS times FROM recipe_cooked c JOIN recipes r ON r.id = c.recipe_id
         WHERE ${house} AND c.day >= ? AND c.day <= ? GROUP BY r.id ORDER BY times DESC, r.title COLLATE NOCASE LIMIT 5`, [from, to]);
      const newRecipes = await count(db, `SELECT COUNT(*) AS n FROM recipes r WHERE ${house} AND substr(r.created_at, 1, 10) >= ? AND substr(r.created_at, 1, 10) <= ?`, [from, to]);

      const finished = await db.all<{ id: number; name: string }>('SELECT id, name FROM projects WHERE owner_id = ? AND finished_on >= ? AND finished_on <= ? ORDER BY finished_on, id', [owner, from, to]);
      const work = (await db.get<{ n: number; minutes: number | null }>(
        'SELECT COUNT(*) AS n, SUM(s.minutes) AS minutes FROM project_sessions s JOIN projects p ON p.id = s.project_id WHERE p.owner_id = ? AND s.day >= ? AND s.day <= ?', [owner, from, to]))!;
      const steps = await count(db, 'SELECT COUNT(*) AS n FROM project_steps t JOIN projects p ON p.id = t.project_id WHERE p.owner_id = ? AND t.done_on >= ? AND t.done_on <= ?', [owner, from, to]);

      const upkeepDone = await count(db, 'SELECT COUNT(*) AS n FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id WHERE j.owner_id = ? AND d.day >= ? AND d.day <= ?', [owner, from, to]);
      const upkeepTop = await db.all<{ id: number; name: string; times: number }>(
        `SELECT j.id, j.name, COUNT(*) AS times FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id
         WHERE j.owner_id = ? AND d.day >= ? AND d.day <= ? GROUP BY j.id ORDER BY times DESC, j.name COLLATE NOCASE LIMIT 3`, [owner, from, to]);

      const added = await count(db,
        `SELECT COUNT(*) AS n FROM item_history h JOIN items i ON i.id = h.item_id JOIN kinds k ON k.id = i.kind_id
         WHERE h.owner_id = ? AND i.owner_id = ? AND h.what = 'added' AND k.guard IS NULL AND h.day >= ? AND h.day <= ?`, [owner, owner, from, to]);

      const held = await db.all<{ id: number; name: string }>(`SELECT id, name FROM plans WHERE ${seen} AND start_day >= ? AND start_day <= ? ORDER BY start_day, id`, [from, to]);
      const events = await count(db, `SELECT COUNT(*) AS n FROM events WHERE ${seen} AND yearly = 0 AND repeats IS NULL AND day >= ? AND day <= ?`, [from, to]);

      const media = await db.all<{ type: string; n: number }>(
        `SELECT m.type, COUNT(DISTINCT m.id) AS n FROM media_log l JOIN media m ON m.id = l.media_id WHERE m.owner_id = ? AND l.day >= ? AND l.day <= ? GROUP BY m.type ORDER BY n DESC, m.type`, [owner, from, to]);

      const pictures = await count(db,
        `SELECT COUNT(*) AS n FROM plan_photos x JOIN plans p ON p.id = x.plan_id WHERE ${seenWhere('p.owner_id', 'p.just_me', owner, reach)} AND substr(x.created_at, 1, 10) >= ? AND substr(x.created_at, 1, 10) <= ?`, [from, to])
        + await count(db, "SELECT COUNT(*) AS n FROM project_pictures x JOIN projects p ON p.id = x.project_id WHERE p.owner_id = ? AND x.kind = 'mine' AND substr(x.created_at, 1, 10) >= ? AND substr(x.created_at, 1, 10) <= ?", [owner, from, to]);

      const written = await count(db, 'SELECT COUNT(*) AS n FROM jottings WHERE owner_id = ? AND substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?', [owner, from, to]);
      const tied = await count(db,
        `SELECT COUNT(DISTINCT j.id) AS n FROM jottings j JOIN jotting_ties t ON t.jotting_id = j.id AND t.tied = 1
         WHERE j.owner_id = ? AND substr(j.created_at, 1, 10) >= ? AND substr(j.created_at, 1, 10) <= ?`, [owner, from, to]);

      // The month the most was cooked, worked on and done in.
      const months = await db.all<{ month: string; n: number }>(
        `SELECT month, SUM(n) AS n FROM (
           SELECT substr(c.day, 6, 2) AS month, COUNT(*) AS n FROM recipe_cooked c JOIN recipes r ON r.id = c.recipe_id WHERE ${house} AND c.day >= ? AND c.day <= ? GROUP BY 1
           UNION ALL SELECT substr(s.day, 6, 2), COUNT(*) FROM project_sessions s JOIN projects p ON p.id = s.project_id WHERE p.owner_id = ? AND s.day >= ? AND s.day <= ? GROUP BY 1
           UNION ALL SELECT substr(t.done_on, 6, 2), COUNT(*) FROM project_steps t JOIN projects p ON p.id = t.project_id WHERE p.owner_id = ? AND t.done_on >= ? AND t.done_on <= ? GROUP BY 1
           UNION ALL SELECT substr(d.day, 6, 2), COUNT(*) FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id WHERE j.owner_id = ? AND d.day >= ? AND d.day <= ? GROUP BY 1
         ) GROUP BY month ORDER BY n DESC, month LIMIT 1`, [from, to, owner, from, to, owner, from, to, owner, from, to]);

      const first = await firstYear(db, reach);
      const years: number[] = [];
      for (let y = thisYear; y >= first && years.length < 50; y -= 1) years.push(y);
      const recap: Recap = {
        year, so_far: year === thisYear, empty: false,
        meals: { cooked, top: named(top, (id) => `/recipes/${id}`), new_recipes: newRecipes },
        projects: { finished: named(finished.slice(0, 12), (id) => `/projects/${id}`), finished_count: finished.length, minutes: work.minutes ?? 0, sittings: work.n, steps },
        upkeep: { done: upkeepDone, top: named(upkeepTop, (id) => `/things/upkeep/${id}`) },
        things: { added },
        plans: { held: named(held.slice(0, 12), (id) => `/plans/${id}`), count: held.length },
        calendar: { events },
        media, pictures,
        jottings: { written, tied },
        busiest_month: months[0] && months[0].n > 0 ? Number(months[0].month) : null,
        years,
      };
      recap.empty = [cooked, newRecipes, finished.length, work.n, steps, upkeepDone, added, held.length, events, media.length, pictures, written].every((n) => n === 0);
      return recap;
    },
  };
}
