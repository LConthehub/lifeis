/**
 * Projects: a dress, a jumper, a bookshelf, the spring planting. Anything made or done over more than a day.
 *
 * A project has the same shape whatever it is:
 * - a list of what it uses, drawn from the things you keep (inventory.ts). A line with an amount ("3 yd of the
 *   blue linen") sets that much aside, so another project can't count on the same cloth. A line without an
 *   amount only refers to the thing (the pattern, the tool). A line can also name something you don't have yet.
 * - what it is short of: what a line needs, less what's free for it.
 * - sessions: the days it was worked on, for how long, and what was watched or listened to meanwhile (media.ts).
 *
 * Amounts are set aside while a project is planned, active or paused. Using a line, or finishing the project,
 * takes its amount out of what you keep, the way cooking a meal takes from the pantry.
 *
 * Money: a cost line is planned, then paid. Paying it also writes a spending entry tagged with the project (money.ts),
 * so what was spent is counted once, in the budget and here. A savings goal (budget.ts) can be for a project; paying a
 * cost can draw from it, which takes that much out of the goal.
 *
 * Jobs (the job planner): a project can be done for one of the person's upkeep jobs (an oil change on the car). Its steps
 * can carry a spec ("25 ft-lb"), and finishing the job logs it on the upkeep job, with the day and a reading such as
 * the mileage, which sets when it is next due. A project can be saved as a template (its steps and what it uses, by
 * name) and started again from it.
 *
 * `projects(db, owner)` is one person's projects: everything it reads and writes is theirs.
 */
import { allIn, atomic, type Db, type Queries, type Value } from './db.ts';
import { placePaths, setAsideByItem } from './inventory.ts';
import { MAX_PHOTO_BYTES } from './plans.ts';
import { Problem } from './problem.ts';
import { attachTags, onlyTagged, unlink, type TagRef } from './tags.ts';
import { clean, dayNumber, dayOrNull, pictureType, rounded, stamp, todayOf, type Clock } from './small.ts';
import * as units from './units.ts';
import { upkeep } from './upkeep.ts';

/** A template's saved list, read back; anything that is not a list reads as an empty one. */
function listOf<T>(kept: string): T[] {
  try { const v: unknown = JSON.parse(kept); return Array.isArray(v) ? (v as T[]) : []; } catch { return []; }
}

export const STATUSES = ['idea', 'planned', 'active', 'paused', 'done', 'dropped'] as const;
export type Status = (typeof STATUSES)[number];

export type ProjectInput = { name: string; activity?: string | null; status?: string | null; notes?: string | null; due_on?: string | null };
export type LineInput = {
  /** One of the things you keep. Left out: something you don't have yet, named by `label`. */
  item_id?: number | null;
  label?: string | null;
  /** Left out: the thing is only referred to, and nothing is set aside. */
  quantity?: number | null;
  unit?: string | null;
  note?: string | null;
};
export type SessionInput = {
  day: string;
  minutes?: number | null;
  note?: string | null;
  /** Titles from the collection that kept the session company: watched, or listened to, while working. */
  media_ids?: number[];
};

export type Line = {
  id: number;
  project_id: number;
  item_id: number | null;
  /** The thing's name, kept even if the thing is later removed. */
  label: string;
  quantity: number | null;
  unit: string | null;
  /** "3 yd", or "" for a line with no amount. */
  amount: string;
  used_on: string | null;
  note: string | null;
  sort_order: number;
  /** What you have of it now ("5 yd", "some"), or null when it isn't one of your things. */
  have: string | null;
  place: string | null;
  /**
   * How much more is needed than is free for this line, in the line's unit. 0 when there's enough; null when
   * it can't be worked out (no amount known, or units that don't compare) or the line is already used.
   */
  short: number | null;
  /** "1 yd", or "" when nothing is short or it can't be worked out. */
  short_text: string;
};
export type Session = {
  id: number;
  project_id: number;
  day: string;
  minutes: number | null;
  note: string | null;
  created_at: string;
  /** What was watched or listened to while working. */
  media: { id: number; title: string; type: string }[];
};
export type ProjectSummary = {
  id: number;
  name: string;
  activity: string | null;
  status: Status;
  notes: string | null;
  due_on: string | null;
  started_on: string | null;
  finished_on: string | null;
  created_at: string;
  updated_at: string;
  /** All the time logged, in minutes. */
  minutes: number;
  sessions_count: number;
  /** How many of its lines are short of something. */
  short_count: number;
  tag_list: TagRef[];
  /** Its money, so a list of projects can say which are over their plan. */
  budget: Budget;
  /** How many pictures it keeps. */
  pictures_count: number;
  /** A finished project's first "mine" picture (its id), or null. */
  cover_picture: number | null;
  /** How many steps it has, and how many of them are checked. */
  steps_total: number;
  steps_done: number;
  /** The first step not yet checked, or null when it has none or all are checked. */
  next_step: { id: number; text: string } | null;
  /** The upkeep job this project does, or null. `reading_unit` is set when the job goes by a reading (miles, hours). */
  job: { id: number; name: string; thing: string | null; reading_unit: string | null } | null;
};
/** One step of a project, in the order the person put them. */
export type Step = { id: number; project_id: number; position: number; text: string; spec: string | null; done_on: string | null; created_at: string };
/** A job saved to do again: its steps and what it uses, by name. */
export type Template = { id: number; name: string; activity: string | null; steps: { text: string; spec: string | null }[]; uses: { label: string; quantity: number | null; unit: string | null; note: string | null }[]; created_at: string };
export const MAX_TEMPLATES = 200;
/** A picture on a project: an idea to aim for, or the person's own work. The picture itself is fetched by its id. */
export type ProjectPicture = { id: number; source: 'kept' | 'immich'; kind: 'idea' | 'mine'; caption: string | null };
export const PICTURE_KINDS = ['idea', 'mine'] as const;
export const MAX_PROJECT_PICTURES = 80;
export const MAX_STEPS = 200;
const PICTURE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** One thing a project costs: what was planned, and once paid, what it came to. */
export type Cost = {
  id: number;
  project_id: number;
  label: string;
  planned_cents: number | null;
  actual_cents: number | null;
  paid_on: string | null;
  note: string | null;
  /** How much of what it came to was taken from the project's savings. */
  drawn_cents: number;
};
export type CostInput = { label?: string | null; planned_cents?: number | null; actual_cents?: number | null; note?: string | null };
/** Several parts put on a project together, each list in order: its steps, what it uses, and what it should cost. */
/** A step to add: its words, and its spec ("25 ft-lb") if it has one. */
export type StepInput = { text: string; spec?: string | null };
export type PartsInput = { steps?: StepInput[]; lines?: LineInput[]; costs?: CostInput[] };
/**
 * A project's money, in whole cents. `planned` is every line's plan. `spent` is what paid lines came to.
 * `expected` is the best guess at the final cost: what was paid, plus the plan for what isn't paid yet.
 * `left` is the plan less what is expected, so it goes below zero when the project is running over.
 */
export type Budget = {
  currency: string; planned: number; spent: number; expected: number; left: number; unpaid: number;
  /** How far over its plan the project is going to be (what is expected, less what was planned); 0 when it is not over, or nothing was planned. */
  over: number;
  /** What has been saved up for it, in the goals made for it; null when there are none. */
  saved: { cents: number; target: number; goals: { id: number; name: string; saved: number; target: number }[] } | null;
};
export type Project = ProjectSummary & { lines: Line[]; sessions: Session[]; costs: Cost[]; budget: Budget; pictures: ProjectPicture[]; steps: Step[] };

type ProjectRow = Omit<ProjectSummary, 'minutes' | 'sessions_count' | 'short_count' | 'tag_list' | 'budget' | 'pictures_count' | 'cover_picture' | 'steps_total' | 'steps_done' | 'next_step' | 'job'> & { job_id: number | null };
type LineRow = Omit<Line, 'amount' | 'have' | 'place' | 'short' | 'short_text'> & {
  item_quantity: number | null; item_unit: string | null; item_place: number | null; item_there: number | null;
};

/** What was taken out of a project's savings to pay a cost: the negative amounts put in a goal against it. */
const DRAWN = 'COALESCE((SELECT -SUM(s.cents) FROM money_goal_saved s WHERE s.cost_id = c.id), 0)';
const PROJECT_COLUMNS = 'id, name, activity, status, notes, due_on, started_on, finished_on, created_at, updated_at, job_id';

export function projects(db: Db, owner: number, clock: Clock = () => new Date()) {
  const now = () => stamp(clock());
  const today = () => todayOf(clock);

  async function projectRow(q: Queries, id: number): Promise<ProjectRow> {
    const row = await q.get<ProjectRow>(`SELECT ${PROJECT_COLUMNS} FROM projects WHERE id = ? AND owner_id = ?`, [id, owner]);
    if (!row) throw new Problem(404, "That project isn't here anymore. It may have been deleted.");
    return row;
  }

  /** What is read for several projects at once, so each part is one query and not one for each project. */
  type Loaded = {
    lines: Map<number, LineRow[]>; sessions: Map<number, Omit<Session, 'media'>[]>; kept: { session_id: number; id: number; title: string; type: string }[];
    costs: Map<number, Cost[]>; steps: Map<number, Step[]>; jobs: Map<number, { id: number; name: string; thing: string | null; reading_unit: string | null }>; goals: Map<number, { id: number; name: string; saved: number; target: number }[]>; pictures: Map<number, (ProjectPicture & { project_id: number })[]>;
  };
  const byProject = <T extends { project_id: number }>(rows: T[]): Map<number, T[]> => {
    const out = new Map<number, T[]>();
    for (const r of rows) out.set(r.project_id, [...(out.get(r.project_id) ?? []), r]);
    return out;
  };
  async function load(q: Queries, ids: number[], jobIds: number[] = []): Promise<Loaded> {
    return {
      // Only the person's own jobs: a job that is gone, or someone else's, reads as none.
      jobs: new Map((await allIn<{ id: number; name: string; thing: string | null; reading_unit: string | null }>(q,
        `SELECT j.id, j.name, i.name AS thing, CASE WHEN j.every_reading IS NOT NULL OR j.reading_unit IS NOT NULL THEN j.reading_unit END AS reading_unit
         FROM upkeep_jobs j LEFT JOIN items i ON i.id = j.item_id WHERE j.owner_id = ? AND j.id IN ({IN})`, jobIds, [owner])).map((j) => [j.id, j])),
      lines: byProject(await allIn<LineRow>(q,
        `SELECT l.id, l.project_id, l.item_id, l.label, l.quantity, l.unit, l.used_on, l.note, l.sort_order,
                i.quantity AS item_quantity, i.unit AS item_unit, i.place_id AS item_place, i.id AS item_there
         FROM project_items l LEFT JOIN items i ON i.id = l.item_id WHERE l.project_id IN ({IN}) ORDER BY l.project_id, l.sort_order, l.id`, ids)),
      sessions: byProject(await allIn<Omit<Session, 'media'>>(q,
        'SELECT id, project_id, day, minutes, note, created_at FROM project_sessions WHERE project_id IN ({IN}) ORDER BY project_id, day DESC, id DESC', ids)),
      kept: await allIn<{ session_id: number; id: number; title: string; type: string }>(q,
        `SELECT l.session_id, m.id, m.title, m.type FROM media_log l JOIN media m ON m.id = l.media_id JOIN project_sessions s ON s.id = l.session_id
         WHERE s.project_id IN ({IN}) ORDER BY l.id`, ids),
      steps: byProject(await allIn<Step>(q,
        'SELECT id, project_id, position, text, spec, done_on, created_at FROM project_steps WHERE project_id IN ({IN}) ORDER BY project_id, position, id', ids)),
      costs: byProject(await allIn<Cost>(q,
        `SELECT c.id, c.project_id, c.label, c.planned_cents, c.actual_cents, c.paid_on, c.note, ${DRAWN} AS drawn_cents FROM project_costs c
         WHERE c.project_id IN ({IN}) ORDER BY c.project_id, c.sort_order, c.id`, ids)),
      goals: byProject(await allIn<{ id: number; project_id: number; name: string; saved: number; target: number }>(q,
        `SELECT g.id, g.project_id, g.name, g.target_cents AS target, COALESCE((SELECT SUM(s.cents) FROM money_goal_saved s WHERE s.goal_id = g.id), 0) AS saved
         FROM money_goals g WHERE g.owner_id = ? AND g.project_id IN ({IN}) ORDER BY g.project_id, g.id`, ids, [owner])),
      pictures: byProject(await allIn<ProjectPicture & { project_id: number }>(q,
        'SELECT id, project_id, source, kind, caption FROM project_pictures WHERE project_id IN ({IN}) ORDER BY project_id, sort_order, id', ids)),
    };
  }

  /** A project's lines, each with what you have of it and what it's short of. */
  async function linesOf(q: Queries, project: ProjectRow, rows: LineRow[]): Promise<Line[]> {
    const paths = placePaths(await q.all('SELECT id, parent_id, name, note FROM places WHERE owner_id = ?', [owner]));
    const open = project.status !== 'done' && project.status !== 'dropped';
    const lines: Line[] = [];
    for (const { item_quantity, item_unit, item_place, item_there, ...row } of rows) {
      let short: number | null = null;
      if (open && row.used_on === null && row.quantity !== null) {
        if (item_there === null) {
          short = row.quantity; // not one of your things: all of it is still to get
        } else if (item_quantity !== null) {
          const need = units.convert(row.quantity, row.unit, item_unit);
          if (need !== null) {
            const others = (await setAsideByItem(q, owner, row.id)).get(item_there) ?? 0;
            const missing = need - Math.max(0, item_quantity - others);
            short = missing > 1e-9 ? rounded(units.convert(missing, item_unit, row.unit) ?? missing, 3) : 0;
          }
        }
      }
      lines.push({
        ...row,
        amount: units.amount(row.quantity, row.unit),
        have: item_there === null ? null : item_quantity !== null ? units.amount(item_quantity, item_unit) : 'some',
        place: item_place !== null ? (paths.get(item_place) ?? null) : null,
        short,
        short_text: short ? units.amount(short, row.unit) : '',
      });
    }
    return lines;
  }

  /** Projects with everything on them: what each part needs is read for all of them together. */
  async function projectsFrom(q: Queries, rows: ProjectRow[]): Promise<Project[]> {
    if (rows.length === 0) return [];
    const loaded = await load(q, rows.map((r) => r.id), [...new Set(rows.flatMap((r) => (r.job_id === null ? [] : [r.job_id])))]);
    const sign = await q.get<{ value: string | null }>("SELECT value FROM user_settings WHERE user_id = ? AND key = 'shopping_currency'", [owner]);
    const tagged = await attachTags(q, owner, 'project', rows.map((r) => ({ id: r.id })));
    const out: Project[] = [];
    for (const row of rows) {
      const id = row.id;
      const lines = await linesOf(q, row, loaded.lines.get(id) ?? []);
      const sessions: Session[] = (loaded.sessions.get(id) ?? []).map((one) => ({ ...one, media: loaded.kept.filter((k) => k.session_id === one.id).map(({ id: mid, title, type }) => ({ id: mid, title, type })) }));
      const costs = loaded.costs.get(id) ?? [];
      const goals = (loaded.goals.get(id) ?? []).map(({ id: gid, name, saved, target }) => ({ id: gid, name, saved, target }));
      const planned = costs.reduce((sum, c) => sum + (c.planned_cents ?? 0), 0);
      const spent = costs.reduce((sum, c) => sum + (c.paid_on ? c.actual_cents ?? 0 : 0), 0);
      const expected = costs.reduce((sum, c) => sum + (c.paid_on ? c.actual_cents ?? 0 : c.planned_cents ?? 0), 0);
      const pictures = (loaded.pictures.get(id) ?? []).map(({ project_id: _of, ...picture }) => picture as ProjectPicture);
      const steps = loaded.steps.get(id) ?? [];
      const nextStep = steps.find((x) => !x.done_on);
      const { job_id: jobId, ...plain } = row;
      out.push({
        ...plain, lines, sessions, costs, pictures, steps,
        job: jobId === null ? null : (loaded.jobs.get(jobId) ?? null),
        steps_total: steps.length,
        steps_done: steps.filter((x) => x.done_on).length,
        next_step: nextStep ? { id: nextStep.id, text: nextStep.text } : null,
        pictures_count: pictures.length,
        cover_picture: row.status === 'done' ? (pictures.find((x) => x.kind === 'mine')?.id ?? null) : null,
        budget: {
          currency: sign?.value ?? '$', planned, spent, expected, left: planned - expected, unpaid: costs.filter((c) => !c.paid_on).length,
          over: planned > 0 ? Math.max(0, expected - planned) : 0,
          saved: goals.length ? { cents: goals.reduce((n, g) => n + g.saved, 0), target: goals.reduce((n, g) => n + g.target, 0), goals } : null,
        },
        minutes: sessions.reduce((sum, s) => sum + (s.minutes ?? 0), 0),
        sessions_count: sessions.length,
        short_count: lines.filter((line) => line.short).length,
        tag_list: tagged.find((t) => t.id === id)!.tag_list,
      });
    }
    return out;
  }

  async function project(q: Queries, id: number): Promise<Project> {
    return (await projectsFrom(q, [await projectRow(q, id)]))[0]!;
  }

  function checkedProject(input: ProjectInput) {
    const name = clean(input.name, 200);
    if (!name) throw new Problem(400, 'Give the project a name');
    const status = (input.status ?? 'idea') as Status;
    if (!STATUSES.includes(status)) throw new Problem(400, 'A project is an idea, planned, active, paused, done or dropped');
    return { name, activity: clean(input.activity, 60), status, notes: clean(input.notes, 20_000), due: dayOrNull(input.due_on) };
  }

  const pictureOf = async (q: Queries, id: number) => {
    const found = await q.get<{ project_id: number }>('SELECT x.project_id FROM project_pictures x JOIN projects p ON p.id = x.project_id WHERE x.id = ? AND p.owner_id = ?', [id, owner]);
    if (!found) throw new Problem(404, "That picture isn't here anymore. It may have been removed.");
    return found.project_id;
  };
  const kindChecked = (kind: string | null | undefined): 'idea' | 'mine' => {
    if (kind !== 'idea' && kind !== 'mine') throw new Problem(400, 'A picture is an idea or your own work');
    return kind;
  };
  async function roomForPicture(q: Queries, projectId: number): Promise<number> {
    await projectRow(q, projectId);
    const count = (await q.get<{ n: number; last: number | null }>('SELECT COUNT(*) AS n, MAX(sort_order) AS last FROM project_pictures WHERE project_id = ?', [projectId]))!;
    if (count.n >= MAX_PROJECT_PICTURES) throw new Problem(400, `A project holds ${MAX_PROJECT_PICTURES} pictures at most`);
    return (count.last ?? 0) + 1;
  }

  /** The activity as the person first spelled it, so "sewing" and "Sewing" stay one activity. */
  async function activityAs(q: Queries, activity: string | null, self = 0): Promise<string | null> {
    if (!activity) return null;
    const known = await q.get<{ activity: string }>(
      'SELECT activity FROM projects WHERE owner_id = ? AND id != ? AND activity = ? COLLATE NOCASE ORDER BY id LIMIT 1', [owner, self, activity]);
    return known?.activity ?? activity;
  }

  /** A line's own columns, checked. */
  async function checkedLine(q: Queries, input: LineInput, before?: { item_id: number | null; label: string }) {
    if (input.quantity != null && !(input.quantity > 0 && input.quantity < 1e9)) throw new Problem(400, 'The amount is more than 0');
    const itemId = before ? before.item_id : (input.item_id ?? null);
    let label = before?.label ?? clean(input.label, 200);
    let unit = units.canonical(clean(input.unit, 20));
    if (itemId !== null) {
      const item = await q.get<{ name: string; unit: string | null }>('SELECT name, unit FROM items WHERE id = ? AND owner_id = ?', [itemId, owner]);
      if (!item && !before) throw new Problem(404, "That isn't one of your things");
      if (item) {
        label = item.name;
        unit ??= item.unit;
      }
    }
    if (!label) throw new Problem(400, 'Choose one of your things, or say what it is');
    const quantity = input.quantity ?? null;
    return { itemId, label, quantity, unit: quantity !== null ? unit : null, note: clean(input.note, 1000) };
  }

  async function lineRow(q: Queries, id: number) {
    const row = await q.get<{ id: number; project_id: number; item_id: number | null; label: string; quantity: number | null; unit: string | null; used_on: string | null }>(
      `SELECT l.id, l.project_id, l.item_id, l.label, l.quantity, l.unit, l.used_on FROM project_items l JOIN projects p ON p.id = l.project_id
       WHERE l.id = ? AND p.owner_id = ?`, [id, owner]);
    if (!row) throw new Problem(404, "That line isn't here anymore. It may have been deleted.");
    return row;
  }

  async function stepRow(q: Queries, id: number) {
    const row = await q.get<{ id: number; project_id: number; done_on: string | null }>(
      'SELECT s.id, s.project_id, s.done_on FROM project_steps s JOIN projects p ON p.id = s.project_id WHERE s.id = ? AND p.owner_id = ?', [id, owner]);
    if (!row) throw new Problem(404, "That step isn't here anymore. It may have been deleted.");
    return row;
  }

  const MOST = 100_000_000_00; // a hundred million, in cents: more than any household project
  function cents(value: number | null | undefined, what: string): number | null {
    if (value === null || value === undefined) return null;
    if (!Number.isFinite(value) || value < 0 || value > MOST) throw new Problem(422, `${what} should be an amount of money, not below zero`);
    return Math.round(value);
  }
  async function costRow(q: Queries, id: number): Promise<Cost> {
    const row = await q.get<Cost>(
      `SELECT c.id, c.project_id, c.label, c.planned_cents, c.actual_cents, c.paid_on, c.note, ${DRAWN} AS drawn_cents FROM project_costs c JOIN projects p ON p.id = c.project_id
       WHERE c.id = ? AND p.owner_id = ?`, [id, owner]);
    if (!row) throw new Problem(404, "That cost isn't here anymore. It may have been deleted.");
    return row;
  }

  // One step, one line of what it uses, or one cost, put at the end of its list. The project is known to be the person's own.
  async function putStep(q: Queries, projectId: number, text: string | null | undefined, spec?: string | null): Promise<void> {
    const words = clean(text, 300);
    if (!words) throw new Problem(400, 'Say what the step is');
    const have = (await q.get<{ n: number; last: number | null }>('SELECT COUNT(*) AS n, MAX(position) AS last FROM project_steps WHERE project_id = ?', [projectId]))!;
    if (have.n >= MAX_STEPS) throw new Problem(400, `A project holds ${MAX_STEPS} steps at most`);
    await q.run('INSERT INTO project_steps (project_id, position, text, spec, done_on, created_at) VALUES (?, ?, ?, ?, NULL, ?)', [projectId, (have.last ?? -1) + 1, words, clean(spec, 120), now()]);
    await q.run('UPDATE projects SET updated_at = ? WHERE id = ?', [now(), projectId]);
  }
  async function putLine(q: Queries, projectId: number, input: LineInput): Promise<void> {
    const line = await checkedLine(q, input);
    const next = (await q.get<{ n: number }>('SELECT COALESCE(MAX(sort_order) + 1, 0) AS n FROM project_items WHERE project_id = ?', [projectId]))!.n;
    await q.run('INSERT INTO project_items (project_id, item_id, label, quantity, unit, note, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [projectId, line.itemId, line.label, line.quantity, line.unit, line.note, next]);
  }
  async function putCost(q: Queries, projectId: number, input: CostInput): Promise<void> {
    const label = clean(input.label, 200);
    if (!label) throw new Problem(400, 'Say what the money is for');
    const next = (await q.get<{ n: number }>('SELECT COALESCE(MAX(sort_order) + 1, 0) AS n FROM project_costs WHERE project_id = ?', [projectId]))!.n;
    await q.run('INSERT INTO project_costs (project_id, label, planned_cents, note, sort_order) VALUES (?, ?, ?, ?, ?)',
      [projectId, label, cents(input.planned_cents, 'The planned cost'), clean(input.note, 1000), next]);
  }
  async function putParts(q: Queries, projectId: number, parts: PartsInput): Promise<void> {
    for (const step of parts.steps ?? []) await putStep(q, projectId, step.text, step.spec);
    for (const line of parts.lines ?? []) await putLine(q, projectId, line);
    for (const cost of parts.costs ?? []) await putCost(q, projectId, cost);
  }

  /** The spending entry for a paid cost: made, or changed to what the cost says now. An unpaid cost has none. */
  async function syncEntry(q: Queries, costId: number, tripId: number | null = null): Promise<void> {
    const c = await q.get<{ id: number; project_id: number; label: string; actual_cents: number | null; paid_on: string | null }>(
      'SELECT id, project_id, label, actual_cents, paid_on FROM project_costs WHERE id = ?', [costId]);
    if (!c || !c.paid_on || c.actual_cents === null) { await q.run('DELETE FROM money_entries WHERE project_cost_id = ?', [costId]); return; }
    const have = await q.get<{ id: number }>('SELECT id FROM money_entries WHERE project_cost_id = ?', [costId]);
    if (have) await q.run('UPDATE money_entries SET label = ?, cents = ?, day = ?, project_id = ? WHERE id = ?', [c.label, c.actual_cents, c.paid_on, c.project_id, have.id]);
    else await q.run('INSERT INTO money_entries (owner_id, category_id, label, cents, day, note, created_at, project_id, project_cost_id, trip_id) VALUES (?, NULL, ?, ?, ?, NULL, ?, ?, ?, ?)',
      [owner, c.label, c.actual_cents, c.paid_on, now(), c.project_id, costId, tripId]);
  }
  /** Take a cost's spending entry and the money it drew from savings away: the cost is no longer paid, or is gone. */
  async function forgetPaid(q: Queries, costId: number): Promise<void> {
    await q.run('DELETE FROM money_entries WHERE project_cost_id = ?', [costId]);
    await q.run('DELETE FROM money_goal_saved WHERE cost_id = ?', [costId]);
  }
  /** Draw up to `cents` from the goals made for a project, the first goal first, against a cost. Gives how much was drawn. */
  async function drawFromSavings(q: Queries, projectId: number, costId: number, cents: number): Promise<number> {
    let left = cents;
    for (const g of await q.all<{ id: number; saved: number }>(
      `SELECT g.id, COALESCE((SELECT SUM(s.cents) FROM money_goal_saved s WHERE s.goal_id = g.id), 0) AS saved FROM money_goals g WHERE g.owner_id = ? AND g.project_id = ? ORDER BY g.id`, [owner, projectId])) {
      const take = Math.min(left, g.saved);
      if (take <= 0) continue;
      await q.run('INSERT INTO money_goal_saved (goal_id, day, cents, cost_id, created_at) VALUES (?, ?, ?, ?, ?)', [g.id, today(), -take, costId, now()]);
      left -= take;
    }
    return cents - left;
  }

  /**
   * Mark a line as used, and take its amount out of what you keep. Says whether the amount could be taken
   * (it can't when the thing has no amount known, or the units don't compare).
   */
  async function useLineIn(q: Queries, line: { id: number; item_id: number | null; quantity: number | null; unit: string | null }): Promise<boolean> {
    await q.run('UPDATE project_items SET used_on = ? WHERE id = ?', [today(), line.id]);
    if (line.item_id === null || line.quantity === null) return true; // nothing of yours to take
    const item = await q.get<{ quantity: number | null; unit: string | null }>('SELECT quantity, unit FROM items WHERE id = ?', [line.item_id]);
    if (!item) return true; // the thing is gone: there is nothing left to take from
    const same = item.quantity === null ? null : units.convert(line.quantity, line.unit, item.unit);
    if (same === null) return false;
    await q.run('UPDATE items SET quantity = ?, updated_at = ? WHERE id = ?', [Math.max(0, rounded(item.quantity! - same, 4)), now(), line.item_id]);
    return true;
  }

  /** Everything not yet used is used, and the project is done. Gives the names of what couldn't be taken away. */
  async function finishIn(q: Queries, id: number): Promise<string[]> {
    const byHand = new Set<string>();
    for (const line of await q.all<{ id: number; item_id: number | null; label: string; quantity: number | null; unit: string | null }>(
      'SELECT id, item_id, label, quantity, unit FROM project_items WHERE project_id = ? AND used_on IS NULL', [id])) {
      if (!(await useLineIn(q, line))) byHand.add(line.label);
    }
    await q.run("UPDATE projects SET status = 'done', finished_on = ?, updated_at = ? WHERE id = ?", [today(), now(), id]);
    return [...byHand].sort();
  }

  const mine = {
    /** The person's projects, the ones being worked on first. */
    async listProjects(find: { status?: string | null; activity?: string | null; tag?: number | null } = {}): Promise<ProjectSummary[]> {
      let sql = `SELECT ${PROJECT_COLUMNS} FROM projects WHERE owner_id = ?`;
      const args: Value[] = [owner];
      if (find.status) {
        sql += ' AND status = ?';
        args.push(find.status);
      }
      if (find.activity) {
        sql += ' AND activity = ? COLLATE NOCASE';
        args.push(find.activity.trim());
      }
      sql += ` ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'planned' THEN 2 WHEN 'idea' THEN 3 WHEN 'done' THEN 4 ELSE 5 END,
               COALESCE(due_on, '9999'), name COLLATE NOCASE`;
      const found = await projectsFrom(db, await onlyTagged(db, owner, 'project', await db.all<ProjectRow>(sql, args), find.tag));
      return found.map(({ lines: _lines, sessions: _sessions, pictures: _pictures, steps: _steps, ...summary }) => summary);
    },

    /** The activities the person has used ("Sewing", "Garden"), to offer when starting a new project. */
    async listActivities(): Promise<string[]> {
      return (await db.all<{ activity: string }>(
        'SELECT activity FROM projects WHERE owner_id = ? AND activity IS NOT NULL GROUP BY activity COLLATE NOCASE ORDER BY activity COLLATE NOCASE', [owner]))
        .map((row) => row.activity);
    },

    getProject: (id: number) => project(db, id),
    /** The project a step belongs to. */
    getProjectOfStep: async (stepId: number) => project(db, (await stepRow(db, stepId)).project_id),

    /** Start a project, with any parts it comes with. All of it is made, or none of it. */
    async createProject(input: ProjectInput, parts: PartsInput = {}): Promise<Project> {
      const p = checkedProject(input);
      return atomic(db, async (tx) => {
        const made = await tx.run(
          'INSERT INTO projects (owner_id, name, activity, status, notes, due_on, started_on, finished_on, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [owner, p.name, await activityAs(tx, p.activity), p.status, p.notes, p.due, p.status === 'active' ? today() : null, p.status === 'done' ? today() : null, now(), now()]);
        await putParts(tx, made.lastId, parts);
        return project(tx, made.lastId);
      });
    },

    /** Put several steps, things it uses and costs on a project at once: all of them, or none. */
    async addParts(projectId: number, parts: PartsInput): Promise<Project> {
      return atomic(db, async (tx) => {
        await projectRow(tx, projectId);
        await putParts(tx, projectId, parts);
        return project(tx, projectId);
      });
    },

    /**
     * Change a project. Making it active notes the day it started. Making it done finishes it: what it hadn't
     * used yet is taken out of what you keep, and `check_by_hand` names anything that couldn't be.
     */
    async updateProject(id: number, input: ProjectInput): Promise<Project & { check_by_hand: string[] }> {
      const p = checkedProject(input);
      return atomic(db, async (tx) => {
        const before = await projectRow(tx, id);
        const started = before.started_on ?? (p.status === 'active' ? today() : null);
        await tx.run('UPDATE projects SET name = ?, activity = ?, status = ?, notes = ?, due_on = ?, started_on = ?, finished_on = ?, updated_at = ? WHERE id = ?',
          [p.name, await activityAs(tx, p.activity, id), p.status, p.notes, p.due, started, p.status === 'done' ? (before.finished_on ?? today()) : null, now(), id]);
        const byHand = p.status === 'done' && before.status !== 'done' ? await finishIn(tx, id) : [];
        return { ...(await project(tx, id)), check_by_hand: byHand };
      });
    },

    /** Remove a project. What it had set aside is free again; what it had already used stays used. */
    async deleteProject(id: number): Promise<void> {
      await atomic(db, async (tx) => {
        if (!(await tx.get('SELECT 1 AS x FROM projects WHERE id = ? AND owner_id = ?', [id, owner]))) return;
        for (const c of await tx.all<{ id: number }>('SELECT id FROM project_costs WHERE project_id = ?', [id])) await forgetPaid(tx, c.id);
        await tx.run('DELETE FROM money_entries WHERE project_id = ? AND owner_id = ?', [id, owner]);
        await tx.run('UPDATE money_goals SET project_id = NULL WHERE project_id = ? AND owner_id = ?', [id, owner]);
        await tx.run('DELETE FROM projects WHERE id = ? AND owner_id = ?', [id, owner]);
        await unlink(tx, 'project', id);
      });
    },

    // ---------- pictures ----------

    /** Keep a picture with the project: one picked from a phone or computer. */
    async keepPicture(projectId: number, bytes: Uint8Array, kind: string | null | undefined, caption?: string | null): Promise<Project> {
      const type = pictureType(bytes);
      if (!type || !PICTURE_TYPES.includes(type)) throw new Problem(400, "That isn't a picture Life Is can keep (JPEG, PNG or WebP)");
      if (bytes.length > MAX_PHOTO_BYTES) throw new Problem(400, 'That picture is too large to keep');
      const k = kindChecked(kind);
      const order = await roomForPicture(db, projectId);
      await db.run('INSERT INTO project_pictures (project_id, source, kind, type, bytes, caption, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [projectId, 'kept', k, type, bytes, clean(caption, 300), order, now()]);
      return project(db, projectId);
    },

    /** Link a picture that lives in a photo library. Only which one is kept; the picture stays there. */
    async linkPicture(projectId: number, assetId: string, kind: string | null | undefined, caption?: string | null): Promise<Project> {
      if (!/^[0-9a-fA-F-]{8,64}$/.test(assetId)) throw new Problem(400, "That isn't a photo from the library");
      const k = kindChecked(kind);
      const order = await roomForPicture(db, projectId);
      if (await db.get("SELECT id FROM project_pictures WHERE project_id = ? AND source = 'immich' AND asset_id = ?", [projectId, assetId])) return project(db, projectId);
      await db.run("INSERT INTO project_pictures (project_id, source, kind, asset_id, caption, sort_order, created_at) VALUES (?, 'immich', ?, ?, ?, ?, ?)", [projectId, k, assetId, clean(caption, 300), order, now()]);
      return project(db, projectId);
    },

    /** A picture, for showing: its bytes when it's kept here, or which library photo it is when it's linked. */
    async picture(id: number): Promise<{ source: 'kept'; type: string; bytes: Uint8Array } | { source: 'immich'; asset_id: string }> {
      await pictureOf(db, id);
      const found = (await db.get<{ source: 'kept' | 'immich'; type: string | null; bytes: Uint8Array | null; asset_id: string | null }>(
        'SELECT source, type, bytes, asset_id FROM project_pictures WHERE id = ?', [id]))!;
      return found.source === 'kept' ? { source: 'kept', type: found.type!, bytes: found.bytes! } : { source: 'immich', asset_id: found.asset_id! };
    },

    /** Change a picture's caption, and whether it is an idea or the person's own work. A field left out stays as it is. */
    async updatePicture(id: number, input: { caption?: string | null; kind?: string | null }): Promise<Project> {
      const projectId = await pictureOf(db, id);
      if (input.kind !== undefined) await db.run('UPDATE project_pictures SET kind = ? WHERE id = ?', [kindChecked(input.kind), id]);
      if (input.caption !== undefined) await db.run('UPDATE project_pictures SET caption = ? WHERE id = ?', [clean(input.caption, 300), id]);
      return project(db, projectId);
    },

    /** Take a picture off the project. A kept one is deleted; a linked one stays in its library. */
    async removePicture(id: number): Promise<Project> {
      const projectId = await pictureOf(db, id);
      await db.run('DELETE FROM project_pictures WHERE id = ?', [id]);
      return project(db, projectId);
    },

    // ---------- what it uses ----------

    async addLine(projectId: number, input: LineInput): Promise<Project> {
      return atomic(db, async (tx) => {
        await projectRow(tx, projectId);
        await putLine(tx, projectId, input);
        return project(tx, projectId);
      });
    },

    /** Change a line's amount or note. A line that has been used can't change: the cloth is already cut. */
    async updateLine(id: number, input: Pick<LineInput, 'quantity' | 'unit' | 'note'>): Promise<Project> {
      return atomic(db, async (tx) => {
        const before = await lineRow(tx, id);
        if (before.used_on) throw new Problem(409, "That's already been used");
        const line = await checkedLine(tx, input, before);
        await tx.run('UPDATE project_items SET label = ?, quantity = ?, unit = ?, note = ? WHERE id = ?', [line.label, line.quantity, line.unit, line.note, id]);
        return project(tx, before.project_id);
      });
    },

    /** Say which of the person's things a line is: a part that was still to get, and is now theirs. The amount and note are the ones given. */
    async linkLine(id: number, input: LineInput & { item_id: number }): Promise<Project> {
      return atomic(db, async (tx) => {
        const before = await lineRow(tx, id);
        if (before.used_on) throw new Problem(409, "That's already been used");
        const line = await checkedLine(tx, input);
        await tx.run('UPDATE project_items SET item_id = ?, label = ?, quantity = ?, unit = ?, note = ? WHERE id = ?', [line.itemId, line.label, line.quantity, line.unit, line.note, id]);
        return project(tx, before.project_id);
      });
    },

    /** Take a line off a project. If it had been used, what it used is not put back. */
    async removeLine(id: number): Promise<Project> {
      return atomic(db, async (tx) => {
        const before = await lineRow(tx, id);
        await tx.run('DELETE FROM project_items WHERE id = ?', [id]);
        return project(tx, before.project_id);
      });
    },

    // ---------- steps ----------
    // Adding, renaming, checking or moving a step counts as touching the project (Home's "Don't forget" reads projects.updated_at).

    /** Add a step at the end of the list, with its spec ("25 ft-lb") if it has one. */
    async addStep(projectId: number, text: string | null | undefined, spec?: string | null): Promise<Project> {
      return atomic(db, async (tx) => {
        await projectRow(tx, projectId);
        await putStep(tx, projectId, text, spec);
        return project(tx, projectId);
      });
    },

    /** Change a step's words, and its spec when one is sent (an empty spec takes it off). */
    async renameStep(id: number, text: string | null | undefined, spec?: string | null): Promise<Project> {
      return atomic(db, async (tx) => {
        const before = await stepRow(tx, id);
        const words = clean(text, 300);
        if (!words) throw new Problem(400, 'Say what the step is');
        await tx.run('UPDATE project_steps SET text = ? WHERE id = ?', [words, id]);
        if (spec !== undefined) await tx.run('UPDATE project_steps SET spec = ? WHERE id = ?', [clean(spec, 120), id]);
        await tx.run('UPDATE projects SET updated_at = ? WHERE id = ?', [now(), before.project_id]);
        return project(tx, before.project_id);
      });
    },

    /** Check a step off (the day it was done), or uncheck it. */
    async checkStep(id: number, done: boolean): Promise<Project> {
      return atomic(db, async (tx) => {
        const before = await stepRow(tx, id);
        await tx.run('UPDATE project_steps SET done_on = ? WHERE id = ?', [done ? (before.done_on ?? today()) : null, id]);
        await tx.run('UPDATE projects SET updated_at = ? WHERE id = ?', [now(), before.project_id]);
        return project(tx, before.project_id);
      });
    },

    /** Move a step one place up or down. At the top or the bottom it stays where it is. */
    async moveStep(id: number, direction: 'up' | 'down'): Promise<Project> {
      if (direction !== 'up' && direction !== 'down') throw new Problem(400, 'A step moves up or down');
      return atomic(db, async (tx) => {
        const before = await stepRow(tx, id);
        const all = await tx.all<{ id: number }>('SELECT id FROM project_steps WHERE project_id = ? ORDER BY position, id', [before.project_id]);
        const at = all.findIndex((x) => x.id === id);
        const to = direction === 'up' ? at - 1 : at + 1;
        if (to >= 0 && to < all.length) {
          const order = all.map((x) => x.id);
          [order[at], order[to]] = [order[to]!, order[at]!];
          for (const [position, stepId] of order.entries()) await tx.run('UPDATE project_steps SET position = ? WHERE id = ?', [position, stepId]);
        }
        await tx.run('UPDATE projects SET updated_at = ? WHERE id = ?', [now(), before.project_id]);
        return project(tx, before.project_id);
      });
    },

    /** Put a step at a place in the list, counted from 1. Past the end, it goes last. */
    async placeStep(id: number, place: number): Promise<Project> {
      if (!Number.isInteger(place) || place < 1) throw new Problem(400, 'A place in the steps is a whole number, 1 or more');
      return atomic(db, async (tx) => {
        const before = await stepRow(tx, id);
        const order = (await tx.all<{ id: number }>('SELECT id FROM project_steps WHERE project_id = ? ORDER BY position, id', [before.project_id])).map((x) => x.id).filter((x) => x !== id);
        order.splice(place - 1, 0, id);
        for (const [position, stepId] of order.entries()) await tx.run('UPDATE project_steps SET position = ? WHERE id = ?', [position, stepId]);
        await tx.run('UPDATE projects SET updated_at = ? WHERE id = ?', [now(), before.project_id]);
        return project(tx, before.project_id);
      });
    },

    /** Take a step off the list. */
    async removeStep(id: number): Promise<Project> {
      return atomic(db, async (tx) => {
        const before = await stepRow(tx, id);
        await tx.run('DELETE FROM project_steps WHERE id = ?', [id]);
        // No touch here: the step can come back from the trash, which can't put the old date back.
        return project(tx, before.project_id);
      });
    },

    // ---------- jobs (the job planner) ----------

    /** Say which of the person's upkeep jobs this project does, or none (null). */
    async setJob(projectId: number, jobId: number | null): Promise<Project> {
      return atomic(db, async (tx) => {
        await projectRow(tx, projectId);
        if (jobId !== null && !(await tx.get('SELECT id FROM upkeep_jobs WHERE id = ? AND owner_id = ?', [jobId, owner]))) {
          throw new Problem(404, "That upkeep job isn't here anymore. It may have been deleted.");
        }
        await tx.run('UPDATE projects SET job_id = ?, updated_at = ? WHERE id = ?', [jobId, now(), projectId]);
        return project(tx, projectId);
      });
    },

    /**
     * Finish the job: it is logged on its upkeep job (the day, and a reading such as the mileage when the job goes by
     * one), which sets when it is next due, and the project is done.
     */
    async finishJob(projectId: number, input: { day?: string | null; reading?: number | null; minutes?: number | null } = {}): Promise<Project & { check_by_hand: string[]; to_buy: string[] }> {
      const before = await project(db, projectId);
      if (!before.job) throw new Problem(400, 'Pick the upkeep job this project is for first');
      if (before.status === 'done') throw new Problem(400, 'This job is already finished');
      if (input.day != null && !dayOrNull(input.day)) throw new Problem(400, 'Pick the day it was done');
      const day = dayOrNull(input.day) ?? today();
      if (input.reading != null && !(Number.isFinite(input.reading) && input.reading >= 0 && input.reading < 1e9)) throw new Problem(400, 'The reading is a number, 0 or more');
      // Logged on the upkeep job first: if that is refused, the project stays open.
      // Something on both lists, with an amount on the project, is taken out once: by the project.
      const counted = new Set((await db.all<{ item_id: number }>('SELECT DISTINCT item_id FROM project_items WHERE project_id = ? AND item_id IS NOT NULL AND quantity IS NOT NULL', [projectId])).map((r) => r.item_id));
      const jobs = upkeep(db, owner, clock);
      const logged = await jobs.done(before.job.id, { day, reading: input.reading ?? null, minutes: input.minutes ?? null, note: clean(before.name, 300) }, counted);
      const finished = await atomic(db, async (tx) => {
        const byHand = await finishIn(tx, projectId);
        await tx.run('UPDATE projects SET finished_on = ?, started_on = COALESCE(started_on, ?) WHERE id = ?', [day, day, projectId]);
        return { ...(await project(tx, projectId)), check_by_hand: [...new Set([...byHand, ...logged.check_by_hand])].sort() };
      });
      return { ...finished, to_buy: [...logged.to_buy, ...(await jobs.buyLow([...counted]))] };
    },

    // ---------- templates ----------

    /** The person's saved jobs, to start a project from. */
    async templates(): Promise<Template[]> {
      const rows = await db.all<{ id: number; name: string; activity: string | null; steps: string; uses: string; created_at: string }>(
        'SELECT id, name, activity, steps, uses, created_at FROM project_templates WHERE owner_id = ? ORDER BY name COLLATE NOCASE, id', [owner]);
      return rows.map((r) => ({ ...r, steps: listOf<Template['steps'][number]>(r.steps), uses: listOf<Template['uses'][number]>(r.uses) }));
    },

    /** Save a project as a template: its steps (with their specs) and what it uses, by name. Its days, costs and checks stay behind. */
    async saveTemplate(projectId: number, name?: string | null): Promise<Template[]> {
      const from = await project(db, projectId);
      const called = clean(name, 200) ?? from.name;
      if (from.steps.length === 0 && from.lines.length === 0) throw new Problem(400, 'Add a step or something it uses before saving it as a template');
      const have = (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM project_templates WHERE owner_id = ?', [owner]))!.n;
      if (have >= MAX_TEMPLATES) throw new Problem(400, `You can keep ${MAX_TEMPLATES} templates at most`);
      await db.run('INSERT INTO project_templates (owner_id, name, activity, steps, uses, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
        owner, called, from.activity,
        JSON.stringify(from.steps.map((x) => ({ text: x.text, spec: x.spec }))),
        JSON.stringify(from.lines.map((l) => ({ label: l.label, quantity: l.quantity, unit: l.unit, note: l.note }))),
        now(),
      ]);
      return mine.templates();
    },

    /** Start a new project from a template: its name (or the template's), its steps and what it uses, nothing checked yet. */
    async useTemplate(templateId: number, input: { name?: string | null; due_on?: string | null; job_id?: number | null } = {}): Promise<Project> {
      const t = (await mine.templates()).find((x) => x.id === templateId);
      if (!t) throw new Problem(404, "That template isn't here anymore. It may have been deleted.");
      if (input.job_id != null && !(await db.get('SELECT id FROM upkeep_jobs WHERE id = ? AND owner_id = ?', [input.job_id, owner]))) {
        throw new Problem(404, "That upkeep job isn't here anymore. It may have been deleted.");
      }
      const p = checkedProject({ name: clean(input.name, 200) ?? t.name, activity: t.activity, status: 'planned', due_on: input.due_on ?? null });
      return atomic(db, async (tx) => {
        const made = await tx.run(
          'INSERT INTO projects (owner_id, name, activity, status, notes, due_on, started_on, finished_on, created_at, updated_at, job_id) VALUES (?, ?, ?, ?, NULL, ?, NULL, NULL, ?, ?, ?)',
          [owner, p.name, await activityAs(tx, p.activity), p.status, p.due, now(), now(), input.job_id ?? null]);
        let position = 0;
        for (const x of t.steps.slice(0, MAX_STEPS)) {
          const words = clean(x?.text, 300);
          if (words) await tx.run('INSERT INTO project_steps (project_id, position, text, spec, done_on, created_at) VALUES (?, ?, ?, ?, NULL, ?)', [made.lastId, position++, words, clean(x.spec, 120), now()]);
        }
        let order = 0;
        for (const u of t.uses) {
          const label = clean(u?.label, 200);
          if (!label) continue;
          const quantity = typeof u.quantity === 'number' && Number.isFinite(u.quantity) && u.quantity > 0 ? u.quantity : null;
          await tx.run('INSERT INTO project_items (project_id, item_id, label, quantity, unit, note, sort_order) VALUES (?, NULL, ?, ?, ?, ?, ?)',
            [made.lastId, label, quantity, quantity === null ? null : clean(u.unit, 30), clean(u.note, 300), order++]);
        }
        return project(tx, made.lastId);
      });
    },

    /** Delete a saved template. Projects started from it stay as they are. */
    async removeTemplate(templateId: number): Promise<Template[]> {
      await db.run('DELETE FROM project_templates WHERE id = ? AND owner_id = ?', [templateId, owner]);
      return mine.templates();
    },

    // ---------- what it costs ----------

    async addCost(projectId: number, input: CostInput): Promise<Project> {
      return atomic(db, async (tx) => {
        await projectRow(tx, projectId);
        await putCost(tx, projectId, input);
        return project(tx, projectId);
      });
    },

    /** Change a cost line. Changing what a paid line came to keeps it paid. */
    async updateCost(id: number, input: CostInput): Promise<Project> {
      return atomic(db, async (tx) => {
        const before = await costRow(tx, id);
        const label = clean(input.label, 200) ?? before.label;
        const planned = input.planned_cents === undefined ? before.planned_cents : cents(input.planned_cents, 'The planned cost');
        const actual = input.actual_cents === undefined ? before.actual_cents : cents(input.actual_cents, 'What it came to');
        await tx.run('UPDATE project_costs SET label = ?, planned_cents = ?, actual_cents = ?, note = ? WHERE id = ?',
          [label, planned, before.paid_on ? actual ?? 0 : null, input.note === undefined ? before.note : clean(input.note, 1000), id]);
        await syncEntry(tx, id);
        return project(tx, before.project_id);
      });
    },

    async removeCost(id: number): Promise<Project> {
      return atomic(db, async (tx) => {
        const before = await costRow(tx, id);
        await forgetPaid(tx, id);
        await tx.run('DELETE FROM project_costs WHERE id = ?', [id]);
        return project(tx, before.project_id);
      });
    },

    /**
     * It has been paid for. What it came to is what was planned, unless a different amount is given. It is written
     * down as spending, tagged with the project. `fromSavings` takes what it can from the goals made for the project.
     */
    async payCost(id: number, actualCents?: number | null, fromSavings = false): Promise<Project> {
      return atomic(db, async (tx) => {
        const before = await costRow(tx, id);
        const actual = cents(actualCents, 'What it came to') ?? before.planned_cents ?? 0;
        await forgetPaid(tx, id);
        await tx.run('UPDATE project_costs SET actual_cents = ?, paid_on = ? WHERE id = ?', [actual, today(), id]);
        await syncEntry(tx, id);
        if (fromSavings && actual > 0) await drawFromSavings(tx, before.project_id, id, actual);
        return project(tx, before.project_id);
      });
    },

    /**
     * Something bought for a project that was not planned as a cost (a part of a receipt): a cost line that is
     * already paid, with its entry. `trip` ties the entry to the trip to a store it came from. `within` is the
     * change it is part of, when it is part of one.
     */
    async spend(projectId: number, input: { label: string; cents: number; day?: string | null; trip?: number | null }, within?: Queries): Promise<void> {
      const work = async (tx: Queries) => {
        await projectRow(tx, projectId);
        const label = clean(input.label, 200);
        if (!label) throw new Problem(400, 'Say what the money is for');
        const next = (await tx.get<{ n: number }>('SELECT COALESCE(MAX(sort_order) + 1, 0) AS n FROM project_costs WHERE project_id = ?', [projectId]))!.n;
        const made = await tx.run('INSERT INTO project_costs (project_id, label, planned_cents, actual_cents, paid_on, sort_order) VALUES (?, ?, NULL, ?, ?, ?)',
          [projectId, label, cents(input.cents, 'The amount'), dayOrNull(input.day) ?? today(), next]);
        await syncEntry(tx, made.lastId, input.trip ?? null);
      };
      // Inside a change already under way (a receipt split), it joins that one.
      if (within) await work(within); else await atomic(db, work);
    },

    /** Not paid after all: back to only a plan. */
    async unpayCost(id: number): Promise<Project> {
      return atomic(db, async (tx) => {
        const before = await costRow(tx, id);
        await tx.run('UPDATE project_costs SET actual_cents = NULL, paid_on = NULL WHERE id = ?', [id]);
        await forgetPaid(tx, id);
        return project(tx, before.project_id);
      });
    },

    /** The line's amount has been used (the cloth is cut): it comes out of what you keep. */
    async useLine(id: number): Promise<Project & { taken: boolean }> {
      return atomic(db, async (tx) => {
        const line = await lineRow(tx, id);
        if (line.used_on) throw new Problem(409, "That's already been used");
        const taken = await useLineIn(tx, line);
        return { ...(await project(tx, line.project_id)), taken };
      });
    },

    /** Save up for this project in a goal that is already made (budget.ts), or stop (a null goal takes every one off). */
    async linkGoal(projectId: number, goalId: number | null): Promise<Project> {
      return atomic(db, async (tx) => {
        await projectRow(tx, projectId);
        if (goalId === null) await tx.run('UPDATE money_goals SET project_id = NULL WHERE project_id = ? AND owner_id = ?', [projectId, owner]);
        else {
          if (!(await tx.get('SELECT 1 AS x FROM money_goals WHERE id = ? AND owner_id = ?', [goalId, owner]))) throw new Problem(404, "That savings goal isn't here anymore. It may have been deleted.");
          await tx.run('UPDATE money_goals SET project_id = ? WHERE id = ?', [projectId, goalId]);
        }
        return project(tx, projectId);
      });
    },

    // ---------- when it was worked on ----------

    async addSession(projectId: number, input: SessionInput): Promise<Project> {
      dayNumber(input.day);
      if (input.minutes != null && !(Number.isInteger(input.minutes) && input.minutes >= 0 && input.minutes <= 1440)) {
        throw new Problem(400, 'Time is in minutes, up to a whole day');
      }
      return atomic(db, async (tx) => {
        await projectRow(tx, projectId);
        const made = await tx.run('INSERT INTO project_sessions (project_id, day, minutes, note, created_at) VALUES (?, ?, ?, ?, ?)',
          [projectId, input.day, input.minutes ?? null, clean(input.note, 1000), now()]);
        for (const mediaId of new Set(input.media_ids ?? [])) {
          if (!(await tx.get('SELECT id FROM media WHERE id = ? AND owner_id = ?', [mediaId, owner]))) throw new Problem(404, "That isn't in your collection");
          await tx.run('INSERT INTO media_log (media_id, day, session_id, created_at) VALUES (?, ?, ?, ?)', [mediaId, input.day, made.lastId, now()]);
        }
        return project(tx, projectId);
      });
    },

    async deleteSession(id: number): Promise<void> {
      await db.run('DELETE FROM project_sessions WHERE id = ? AND project_id IN (SELECT id FROM projects WHERE owner_id = ?)', [id, owner]);
    },

    /** Every session between two days, with its project's name: what the calendar shows. */
    async sessionsBetween(start: string, end: string): Promise<(Omit<Session, 'media'> & { project: string; activity: string | null })[]> {
      dayNumber(start);
      dayNumber(end);
      return db.all(
        `SELECT s.id, s.project_id, s.day, s.minutes, s.note, s.created_at, p.name AS project, p.activity
         FROM project_sessions s JOIN projects p ON p.id = s.project_id WHERE p.owner_id = ? AND s.day >= ? AND s.day <= ? ORDER BY s.day, s.id`,
        [owner, start, end]);
    },
  };
  return mine;
}

export type Projects = ReturnType<typeof projects>;
