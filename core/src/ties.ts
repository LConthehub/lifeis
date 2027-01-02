/**
 * Notes that connect themselves: a jotting can be tied to a project, a thing, a recipe, a plan or a pet, and Life Is offers
 * the tie when a jotting names one ("Crosstrek needs 0W-20" offers the Crosstrek project). The person answers Yes or No.
 * Nothing is tied without a Yes, and a No is remembered, so the same question is not asked twice.
 *
 * There are no double brackets to type and no graph to tend. A tie is one row: which jotting, what kind of thing, and its id.
 * The kinds live in different tables, so there is no foreign key to the thing. Every read joins the thing, so a tie to something
 * deleted never shows, and shows again if that thing is brought back from the trash. A tie goes with its jotting when the
 * jotting is deleted, and comes back with it.
 *
 * Jottings are private to the person who wrote them (jottings.ts), and so is a tie. A tied jotting shows on the story of the
 * thing it is tied to only for its writer (story.ts). Guns and ammunition are never offered or tied.
 */
import type { Db, Queries } from './db.ts';
import { reachOf, seenWhere, within } from './household.ts';
import { Problem } from './problem.ts';
import { foldText } from './searchQuery.ts';
import { stamp, type Clock } from './small.ts';

export const TIE_KINDS = ['project', 'thing', 'recipe', 'plan', 'pet'] as const;
export type TieKind = (typeof TIE_KINDS)[number];
/** Something a jotting is tied to, or could be: its kind, id and name, and the page it lives on. */
export type TieRef = { kind: TieKind; id: number; title: string; link: string };
/** The most questions shown under one jotting. */
export const MOST_ASKS = 2;

const LINK: Record<TieKind, (id: number) => string> = {
  project: (id) => `/projects/${id}`, thing: (id) => `/things/${id}`, recipe: (id) => `/recipes/${id}`, plan: (id) => `/plans/${id}`, pet: (id) => `/things/pets/${id}`,
};
export const tieLink = (kind: TieKind, id: number) => LINK[kind](id);
export const isTieKind = (kind: unknown): kind is TieKind => (TIE_KINDS as readonly unknown[]).includes(kind);

/** Everything this person could tie a jotting to: what they can see of each kind, and nothing with a guard. */
export async function tieTargets(q: Queries, owner: number): Promise<TieRef[]> {
  const reach = await reachOf(q, owner);
  const rows = async (kind: TieKind, sql: string, args: number[]) =>
    (await q.all<{ id: number; title: string }>(sql, args)).map((r) => ({ kind, id: r.id, title: r.title, link: LINK[kind](r.id) }));
  return [
    ...await rows('project', 'SELECT id, name AS title FROM projects WHERE owner_id = ? ORDER BY id DESC', [owner]),
    ...await rows('thing', 'SELECT i.id, i.name AS title FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.owner_id = ? AND i.gone_on IS NULL AND k.guard IS NULL ORDER BY i.id DESC', [owner]),
    ...await rows('recipe', `SELECT id, title FROM recipes WHERE ${within('owner_id', reach)} ORDER BY id DESC`, []),
    ...await rows('plan', `SELECT id, name AS title FROM plans WHERE ${seenWhere('owner_id', 'just_me', owner, reach)} ORDER BY id DESC`, []),
    ...await rows('pet', 'SELECT id, name AS title FROM pets WHERE (owner_id = ? OR shared = 1) ORDER BY id DESC', [owner]),
  ];
}

/**
 * Words that say nothing about which thing is meant: the little words of a sentence, and the everyday verbs and nouns that
 * turn up in many names ("Fix the faucet", "Paint the hall"). A name is never matched by these alone.
 */
const COMMON = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'was', 'were', 'has', 'have', 'had', 'not', 'but', 'you', 'your', 'our', 'his', 'her', 'its', 'their',
  'about', 'into', 'over', 'under', 'after', 'before', 'when', 'where', 'what', 'which', 'who', 'how', 'why', 'will', 'can', 'all', 'any', 'some', 'more', 'most', 'out', 'off',
  'new', 'old', 'big', 'small', 'little', 'good', 'best', 'first', 'last', 'next', 'one', 'two', 'three', 'set', 'kit', 'box', 'bag', 'pack', 'piece',
  'fix', 'repair', 'replace', 'change', 'clean', 'make', 'build', 'paint', 'check', 'call', 'buy', 'get', 'need', 'find', 'move', 'put', 'take', 'keep', 'start', 'finish',
  'plan', 'project', 'thing', 'list', 'note', 'idea', 'day', 'week', 'month', 'year', 'time', 'today', 'tomorrow', 'home', 'house', 'room',
  'easy', 'quick', 'simple', 'homemade', 'recipe', 'dinner', 'lunch', 'breakfast', 'trip', 'party',
  // Spanish
  'para', 'con', 'los', 'las', 'del', 'una', 'uno', 'que', 'por', 'sin', 'mas', 'muy', 'casa', 'cosa', 'nuevo', 'nueva', 'viejo', 'vieja', 'arreglar', 'cambiar', 'limpiar', 'hacer', 'comprar',
]);

/** A text as the words it is compared by: folded, in order, with a plural's last "s" taken off. */
export function tieWords(text: string): string[] {
  return (foldText(text).match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
}
const telling = (word: string) => word.length >= 3 && !COMMON.has(word) && !/^\d+$/.test(word);

/** The targets read once, ready to be matched against many jottings. */
export type TieIndex = { targets: { ref: TieRef; all: string[]; key: string[] }[]; holds: Map<string, number> };
export function indexTargets(targets: TieRef[]): TieIndex {
  const holds = new Map<string, number>();
  const read = targets.map((ref) => {
    const all = tieWords(ref.title);
    const key = [...new Set(all.filter(telling))];
    for (const w of key) holds.set(w, (holds.get(w) ?? 0) + 1);
    return { ref, all, key };
  });
  return { targets: read.filter((t) => t.key.length > 0), holds };
}

/**
 * What a jotting might be about, best first, at most MOST_ASKS:
 * the ones whose whole name is in it, then the ones whose every telling word is, then the ones that share one word of five
 * letters or more that few of the person's names hold ("Crosstrek").
 */
export function suggestTies(text: string, index: TieIndex, skip: (ref: TieRef) => boolean = () => false): TieRef[] {
  const said = tieWords(text);
  if (said.length === 0) return [];
  const have = new Set(said);
  const line = ` ${said.join(' ')} `;
  const found: { ref: TieRef; rank: number; hits: number; at: number }[] = [];
  for (const [at, t] of index.targets.entries()) {
    if (skip(t.ref)) continue;
    const hits = t.key.filter((w) => have.has(w)).length;
    if (hits === 0) continue;
    const rank = line.includes(` ${t.all.join(' ')} `) ? 3 : hits === t.key.length ? 2 : t.key.some((w) => w.length >= 5 && have.has(w) && (index.holds.get(w) ?? 0) <= 3) ? 1 : 0;
    if (rank > 0) found.push({ ref: t.ref, rank, hits, at });
  }
  return found.sort((a, b) => b.rank - a.rank || b.hits - a.hits || a.at - b.at).slice(0, MOST_ASKS).map((f) => f.ref);
}

type TieRow = { jotting_id: number; kind: TieKind; target_id: number; tied: number };

/** Every answer this person gave: the ties (Yes), and the ones not to ask about again (No). */
async function answers(q: Queries, owner: number, jottingId?: number): Promise<TieRow[]> {
  return q.all<TieRow>(
    `SELECT t.jotting_id, t.kind, t.target_id, t.tied FROM jotting_ties t JOIN jottings j ON j.id = t.jotting_id WHERE j.owner_id = ?${jottingId === undefined ? '' : ' AND j.id = ?'} ORDER BY t.id`,
    jottingId === undefined ? [owner] : [owner, jottingId]);
}

/**
 * For each of the person's jottings: what it is tied to, and (for the open ones in `ask`) what Life Is would offer. Only
 * things that are still there and that the person can see are ever named.
 */
export async function tiesFor(q: Queries, owner: number, ask: { id: number; text: string }[] = []): Promise<{ ties: Map<number, TieRef[]>; asks: Map<number, TieRef[]> }> {
  const all = await answers(q, owner);
  const ties = new Map<number, TieRef[]>();
  const asks = new Map<number, TieRef[]>();
  if (all.length === 0 && ask.length === 0) return { ties, asks };
  const targets = await tieTargets(q, owner);
  const byKey = new Map(targets.map((t) => [`${t.kind}:${t.id}`, t]));
  const answered = new Map<number, Set<string>>();
  for (const row of all) {
    const key = `${row.kind}:${row.target_id}`;
    answered.set(row.jotting_id, (answered.get(row.jotting_id) ?? new Set()).add(key));
    const ref = byKey.get(key);
    if (row.tied === 1 && ref) ties.set(row.jotting_id, [...(ties.get(row.jotting_id) ?? []), ref]);
  }
  if (ask.length) {
    const index = indexTargets(targets);
    for (const j of ask) {
      const done = answered.get(j.id);
      const offers = suggestTies(j.text, index, (ref) => done?.has(`${ref.kind}:${ref.id}`) === true);
      if (offers.length) asks.set(j.id, offers);
    }
  }
  return { ties, asks };
}

/**
 * Answer for one jotting and one thing: `true` ties them, `false` says not to ask again, `null` forgets the answer (unties).
 * The jotting must be the person's own, and the thing one they can see.
 */
export async function setTie(db: Db, owner: number, jottingId: number, kind: unknown, targetId: number, tied: boolean | null, clock: Clock = () => new Date()): Promise<void> {
  if (!isTieKind(kind)) throw new Problem(400, "A jotting can't be tied to that");
  if (!(await db.get('SELECT 1 AS x FROM jottings WHERE id = ? AND owner_id = ?', [jottingId, owner]))) throw new Problem(404, "That jotting isn't here anymore. It may have been deleted.");
  if (tied === null) {
    await db.run('DELETE FROM jotting_ties WHERE jotting_id = ? AND kind = ? AND target_id = ?', [jottingId, kind, targetId]);
    return;
  }
  if (!(await tieTargets(db, owner)).some((t) => t.kind === kind && t.id === targetId)) throw new Problem(404, "That isn't here anymore. It may have been deleted.");
  await db.run(
    `INSERT INTO jotting_ties (jotting_id, kind, target_id, tied, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(jotting_id, kind, target_id) DO UPDATE SET tied = excluded.tied`,
    [jottingId, kind, targetId, tied ? 1 : 0, stamp(clock())]);
}

/** The person's own jottings tied to one thing, newest first: for its story. Never anyone else's. */
export async function notesTiedTo(q: Queries, owner: number, kind: TieKind, targetId: number): Promise<{ id: number; text: string; day: string; done: boolean }[]> {
  const rows = await q.all<{ id: number; text: string; done: number; created_at: string }>(
    `SELECT j.id, j.text, j.done, j.created_at FROM jotting_ties t JOIN jottings j ON j.id = t.jotting_id
     WHERE j.owner_id = ? AND t.kind = ? AND t.target_id = ? AND t.tied = 1 ORDER BY j.id DESC`, [owner, kind, targetId]);
  return rows.map((r) => ({ id: r.id, text: r.text, day: r.created_at.slice(0, 10), done: r.done === 1 }));
}
