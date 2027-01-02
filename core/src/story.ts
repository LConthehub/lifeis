/**
 * A story for everything: what happened to one thing, recipe, project, plan or pet, in one list, newest first.
 *
 * Nothing new is kept for a story. It is read from what Life Is already holds: a thing's history and its upkeep, the days
 * a recipe was cooked, a project's steps, work, costs and pictures, a plan's days, story and photos, a pet's weights and
 * care, and the person's own jottings tied to it (ties.ts). The page writes each line in words, so the lines here are plain
 * facts: what kind of moment it was, the day, and what it needs to be said.
 *
 * Who sees what is the same as on each page: your own things and projects, recipes you can reach, plans shown to you,
 * pets that are yours or shared. A jotting is private to its writer, so a story holds only the reader's own, marked `own`.
 * Days still to come are left out: a story is what has happened.
 */
import type { Queries } from './db.ts';
import { reachOf, seenWhere, within } from './household.ts';
import { Problem } from './problem.ts';
import { todayOf, type Clock } from './small.ts';
import { isTieKind, notesTiedTo, tieLink, type TieKind } from './ties.ts';

export type StoryWhat =
  | 'saved' | 'bought' | 'added' | 'moved' | 'used' | 'upkeep' | 'gone'
  | 'cooked' | 'started' | 'step' | 'worked' | 'paid' | 'picture' | 'finished'
  | 'happened' | 'told' | 'born' | 'weighed' | 'jotting';

export type StoryEntry = {
  what: StoryWhat;
  day: string;
  /** The name that goes in the line: a step, a job, a cost, a caption, the words of a jotting. */
  text?: string | null;
  note?: string | null;
  from?: string | null;
  to?: string | null;
  minutes?: number | null;
  cents?: number | null;
  /** Where a tap on the line goes, when there is somewhere. */
  link?: string | null;
  /** The address of a picture to show with the line. */
  picture?: string | null;
  /** On a thing's use: the activity it was for ("Reading"), when it was logged with one. */
  activity?: string | null;
  /** True for the reader's own jotting: only they see it. */
  own?: boolean;
};

export type Story = { kind: TieKind; id: number; title: string; link: string; entries: StoryEntry[] };

/** The most lines one story gives. The newest are kept. */
export const STORY_MOST = 300;

const day = (value: string | null | undefined) => (value ? String(value).slice(0, 10) : null);

/** What the story is about, if this person can see it: its name. */
async function titleOf(q: Queries, owner: number, kind: TieKind, id: number): Promise<string | null> {
  const reach = await reachOf(q, owner);
  const one = async (sql: string, args: number[]) => (await q.get<{ title: string }>(sql, args))?.title ?? null;
  if (kind === 'project') return one('SELECT name AS title FROM projects WHERE id = ? AND owner_id = ?', [id, owner]);
  if (kind === 'thing') return one('SELECT name AS title FROM items WHERE id = ? AND owner_id = ?', [id, owner]);
  if (kind === 'recipe') return one(`SELECT title FROM recipes WHERE id = ? AND ${within('owner_id', reach)}`, [id]);
  if (kind === 'plan') return one(`SELECT name AS title FROM plans WHERE id = ? AND ${seenWhere('owner_id', 'just_me', owner, reach)}`, [id]);
  return one('SELECT name AS title FROM pets WHERE id = ? AND (owner_id = ? OR shared = 1)', [id, owner]);
}

type Row = Record<string, string | number | null>;

async function thing(q: Queries, owner: number, id: number): Promise<StoryEntry[]> {
  const out: StoryEntry[] = [];
  const item = (await q.get<Row>('SELECT bought_on, bought_at, price_cents, gone_on, gone_how, gone_to FROM items WHERE id = ?', [id]))!;
  if (item.bought_on) out.push({ what: 'bought', day: day(item.bought_on as string)!, text: item.bought_at as string | null, cents: item.price_cents as number | null });
  for (const h of await q.all<Row>('SELECT what, from_place, to_place, project_id, project, job_id, job, activity, day, note FROM item_history WHERE owner_id = ? AND item_id = ? ORDER BY id', [owner, id])) {
    out.push({
      what: h.what as StoryWhat, day: day(h.day as string)!, from: h.from_place as string | null, to: h.to_place as string | null, note: h.note as string | null,
      text: (h.project ?? h.job) as string | null, activity: h.activity as string | null,
      link: h.project_id ? `/projects/${h.project_id}` : h.job_id ? `/things/upkeep/${h.job_id}` : null,
    });
  }
  for (const d of await q.all<Row>(
    `SELECT d.day, d.note, j.id AS job_id, j.name FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id
     WHERE j.owner_id = ? AND j.item_id = ? ORDER BY d.id`, [owner, id])) {
    out.push({ what: 'upkeep', day: day(d.day as string)!, text: d.name as string, note: d.note as string | null, link: `/things/upkeep/${d.job_id}` });
  }
  if (item.gone_on) out.push({ what: 'gone', day: day(item.gone_on as string)!, text: item.gone_how as string | null, to: item.gone_to as string | null });
  return out;
}

async function recipe(q: Queries, id: number): Promise<StoryEntry[]> {
  const out: StoryEntry[] = [];
  const row = (await q.get<Row>('SELECT created_at FROM recipes WHERE id = ?', [id]))!;
  out.push({ what: 'saved', day: day(row.created_at as string)! });
  const photo = await q.get<Row>('SELECT added_at FROM recipe_photos WHERE recipe_id = ?', [id]);
  if (photo?.added_at) out.push({ what: 'picture', day: day(photo.added_at as string)!, picture: `/api/kitchen/recipes/${id}/photo` });
  for (const c of await q.all<Row>('SELECT day, note FROM recipe_cooked WHERE recipe_id = ? ORDER BY id', [id])) {
    out.push({ what: 'cooked', day: day(c.day as string)!, note: c.note as string | null });
  }
  return out;
}

async function project(q: Queries, id: number): Promise<StoryEntry[]> {
  const out: StoryEntry[] = [];
  const row = (await q.get<Row>('SELECT started_on, finished_on, created_at FROM projects WHERE id = ?', [id]))!;
  out.push({ what: 'saved', day: day(row.created_at as string)! });
  if (row.started_on) out.push({ what: 'started', day: day(row.started_on as string)! });
  for (const s of await q.all<Row>('SELECT text, done_on FROM project_steps WHERE project_id = ? AND done_on IS NOT NULL ORDER BY position, id', [id])) {
    out.push({ what: 'step', day: day(s.done_on as string)!, text: s.text as string });
  }
  for (const s of await q.all<Row>('SELECT day, minutes, note FROM project_sessions WHERE project_id = ? ORDER BY id', [id])) {
    out.push({ what: 'worked', day: day(s.day as string)!, minutes: s.minutes as number | null, note: s.note as string | null });
  }
  for (const c of await q.all<Row>('SELECT label, actual_cents, paid_on, note FROM project_costs WHERE project_id = ? AND paid_on IS NOT NULL ORDER BY sort_order, id', [id])) {
    out.push({ what: 'paid', day: day(c.paid_on as string)!, text: c.label as string, cents: c.actual_cents as number | null, note: c.note as string | null });
  }
  for (const u of await q.all<Row>('SELECT label, item_id, used_on, note FROM project_items WHERE project_id = ? AND used_on IS NOT NULL ORDER BY sort_order, id', [id])) {
    out.push({ what: 'used', day: day(u.used_on as string)!, text: u.label as string, note: u.note as string | null, link: u.item_id ? `/things/${u.item_id}` : null });
  }
  for (const p of await q.all<Row>("SELECT id, caption, created_at FROM project_pictures WHERE project_id = ? AND kind = 'mine' ORDER BY sort_order, id", [id])) {
    out.push({ what: 'picture', day: day(p.created_at as string)!, text: p.caption as string | null, picture: `/api/projects/pictures/${p.id}` });
  }
  if (row.finished_on) out.push({ what: 'finished', day: day(row.finished_on as string)! });
  return out;
}

async function plan(q: Queries, id: number): Promise<StoryEntry[]> {
  const out: StoryEntry[] = [];
  const row = (await q.get<Row>('SELECT start_day, end_day, story, created_at FROM plans WHERE id = ?', [id]))!;
  out.push({ what: 'saved', day: day(row.created_at as string)! });
  const last = day((row.end_day ?? row.start_day) as string | null);
  if (row.start_day) out.push({ what: 'happened', day: day(row.start_day as string)!, to: last !== day(row.start_day as string) ? last : null });
  if (row.story && last) out.push({ what: 'told', day: last, text: row.story as string });
  for (const p of await q.all<Row>('SELECT id, caption, created_at FROM plan_photos WHERE plan_id = ? ORDER BY sort_order, id', [id])) {
    out.push({ what: 'picture', day: day(p.created_at as string)!, text: p.caption as string | null, picture: `/api/plans/photos/${p.id}` });
  }
  return out;
}

async function pet(q: Queries, owner: number, id: number): Promise<StoryEntry[]> {
  const out: StoryEntry[] = [];
  const row = (await q.get<Row>('SELECT born_on, created_at FROM pets WHERE id = ?', [id]))!;
  if (row.born_on) out.push({ what: 'born', day: day(row.born_on as string)! });
  out.push({ what: 'saved', day: day(row.created_at as string)! });
  for (const w of await q.all<Row>('SELECT day, value, unit FROM pet_weights WHERE pet_id = ? ORDER BY id', [id])) {
    out.push({ what: 'weighed', day: day(w.day as string)!, text: `${w.value} ${w.unit}` });
  }
  for (const d of await q.all<Row>(
    `SELECT d.day, d.note, j.id AS job_id, j.name FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id
     WHERE j.owner_id = ? AND j.pet_id = ? ORDER BY d.id`, [owner, id])) {
    out.push({ what: 'upkeep', day: day(d.day as string)!, text: d.name as string, note: d.note as string | null, link: `/things/upkeep/${d.job_id}` });
  }
  return out;
}

/**
 * The story of one thing, recipe, project, plan or pet: everything that has happened, newest first. A 404 when it is not
 * there or not this person's to see.
 */
export async function storyOf(q: Queries, owner: number, kind: unknown, id: number, clock: Clock = () => new Date()): Promise<Story> {
  if (!isTieKind(kind)) throw new Problem(400, "There is no story for that");
  const title = await titleOf(q, owner, kind, id);
  if (title === null) throw new Problem(404, "That isn't here anymore. It may have been deleted.");
  const entries = kind === 'thing' ? await thing(q, owner, id) : kind === 'recipe' ? await recipe(q, id) : kind === 'project' ? await project(q, id)
    : kind === 'plan' ? await plan(q, id) : await pet(q, owner, id);
  for (const j of await notesTiedTo(q, owner, kind, id)) entries.push({ what: 'jotting', day: j.day, text: j.text, link: `/jottings?at=${j.id}`, own: true });
  const today = todayOf(clock);
  // Newest first. On one day the order things were read in is kept, so "started" stays before the first step.
  const placed = entries.filter((e) => e.day && e.day <= today).map((e, at) => ({ e, at }));
  placed.sort((a, b) => (a.e.day < b.e.day ? 1 : a.e.day > b.e.day ? -1 : b.at - a.at));
  return { kind, id, title, link: tieLink(kind, id), entries: placed.slice(0, STORY_MOST).map((p) => p.e) };
}
