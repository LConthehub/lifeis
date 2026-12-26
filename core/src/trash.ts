/**
 * The trash: what is deleted waits here for 30 days and can be brought back whole.
 *
 * It works the same way for everything, from the database's own links between tables: before a delete, `keep` copies
 * the row being deleted and every row that belongs to it (a recipe and its lines, a thing and its photos), following
 * each FOREIGN KEY that points at it, all the way down. A row that only pointed at it with ON DELETE SET NULL (a pantry
 * food that was in a deleted place) is noted, so bringing the place back puts the food back in it.
 *
 * `bringBack` puts the rows back in the order they were copied, parents first. A row whose id was taken by something
 * added since gets a new id, and the rows under it follow. Nothing is half brought back: it all comes back or none of it.
 *
 * Each person sees only what they deleted. After 30 days an entry is removed for good (`tidy`).
 */
import { atomic, type Db, type Queries, type Row, type Value } from './db.ts';

export const TRASH_DAYS = 30;

/** Where a deleted thing came from, in words for the Trash page: "Recipes", "Things". */
export type TrashArea = string;

/** One row as it was kept. `r` is its rowid. */
type Kept = { t: string; r: number; row: Record<string, unknown> };
/** A row that pointed at a deleted one and was set to NULL by the delete. */
type Unset = { t: string; r: number; col: string; to: { t: string; r: number } };

/** How a table is linked: its own foreign keys, and the ones in other tables that point at it. */
type Link = { child: string; from: string; parent: string; to: string; onDelete: string; when?: { col: string; value: string } };
type Shape = { pk: string | null; cols: string[]; out: Link[]; in: Link[] };

const NEVER = new Set(['trash', 'sqlite_sequence']);

/**
 * Links with no FOREIGN KEY, that the code deletes by hand along with what they point at: a tag on a recipe
 * (tag_links names its kind and id), and the spending and savings a paid project cost made.
 */
const TAGGED: Record<string, string> = {
  thing: 'items', recipe: 'recipes', project: 'projects', plan: 'plans', spending: 'money_entries',
  title: 'media', pet: 'pets', job: 'upkeep_jobs', event: 'events', routine: 'routines',
};
const LOOSE: Omit<Link, 'to' | 'onDelete'>[] = [
  ...Object.entries(TAGGED).map(([kind, table]) => ({ child: 'tag_links', from: 'target_id', parent: table, when: { col: 'kind', value: kind } })),
  { child: 'money_entries', from: 'project_cost_id', parent: 'project_costs' },
  { child: 'money_goal_saved', from: 'cost_id', parent: 'project_costs' },
];
const shapes = new WeakMap<object, Promise<Map<string, Shape>>>();

/** Every table's columns and links, read once per database. */
function shapeOf(db: Db): Promise<Map<string, Shape>> {
  let known = shapes.get(db);
  if (!known) {
    known = (async () => {
      const tables = (await db.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)).map((t) => t.name);
      const map = new Map<string, Shape>();
      for (const t of tables) map.set(t, { pk: null, cols: [], out: [], in: [] });
      for (const t of tables) {
        const info = await db.all<{ name: string; type: string; pk: number }>(`PRAGMA table_info("${t}")`);
        const pks = info.filter((c) => c.pk > 0);
        const shape = map.get(t)!;
        shape.cols = info.map((c) => c.name);
        shape.pk = pks.length === 1 && /^INTEGER$/i.test(pks[0]!.type) ? pks[0]!.name : null;
        for (const fk of await db.all<{ table: string; from: string; to: string | null; on_delete: string }>(`PRAGMA foreign_key_list("${t}")`)) {
          const parent = map.get(fk.table);
          if (!parent) continue;
          const link: Link = { child: t, from: fk.from, parent: fk.table, to: fk.to ?? '', onDelete: fk.on_delete.toUpperCase() };
          shape.out.push(link);
          parent.in.push(link);
        }
      }
      // A link written without a column points at the parent's key.
      for (const s of map.values()) for (const l of s.out) if (!l.to) l.to = map.get(l.parent)!.pk ?? 'rowid';
      // Links the code keeps by hand, with no FOREIGN KEY: they are followed the same way.
      for (const loose of LOOSE) {
        const child = map.get(loose.child);
        const parent = map.get(loose.parent);
        if (!child || !parent || !child.cols.includes(loose.from)) continue;
        if (child.out.some((l) => l.from === loose.from && l.parent === loose.parent && !l.when)) continue;
        const link: Link = { ...loose, to: parent.pk ?? 'rowid', onDelete: 'CASCADE' };
        child.out.push(link);
        parent.in.push(link);
      }
      return map;
    })();
    shapes.set(db, known);
  }
  return known;
}

/** Bytes cannot go into JSON as they are; they are kept as base64 and turned back on the way in. */
function toJson(row: Row): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = v instanceof Uint8Array ? { $b: bytesToBase64(v) } : v;
  return out;
}
function fromJson(v: unknown): Value {
  if (v && typeof v === 'object' && '$b' in (v as object)) return base64ToBytes(String((v as { $b: string }).$b));
  return v as Value;
}
function bytesToBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
function base64ToBytes(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** A copy of rows about to be deleted, and of everything under them, made before the delete. */
export type Copy = { rows: Kept[]; unset: Unset[] };

/**
 * Copies the rows of `table` with these ids, and every row that belongs to them, before they are deleted.
 * Rows already gone are skipped. Call it, delete, then `file` the copy if the delete went through.
 */
export async function copyBefore(db: Db, table: string, ids: number[], first: { table: string; ids: number[] }[] = []): Promise<Copy> {
  const shapes = await shapeOf(db);
  const rows: Kept[] = [];
  const unset: Unset[] = [];
  const seen = new Set<string>();
  const walk = async (t: string, where: string, args: Value[]): Promise<void> => {
    const shape = shapes.get(t);
    if (!shape || NEVER.has(t)) return;
    const found = await db.all<Row>(`SELECT rowid AS "__r", * FROM "${t}" WHERE ${where}`, args);
    for (const row of found) {
      const r = Number(row.__r);
      const key = `${t}:${r}`;
      if (seen.has(key)) continue;
      seen.add(key);
      delete row.__r;
      rows.push({ t, r, row: toJson(row) });
      for (const link of shape.in) {
        const value = link.to === 'rowid' ? r : row[link.to];
        if (value === null || value === undefined) continue;
        if (link.onDelete === 'SET NULL') {
          for (const c of await db.all<{ r: number }>(`SELECT rowid AS r FROM "${link.child}" WHERE "${link.from}" = ?`, [value])) {
            unset.push({ t: link.child, r: c.r, col: link.from, to: { t, r } });
          }
        } else if (link.onDelete !== 'SET DEFAULT') {
          // CASCADE goes with it; NO ACTION and RESTRICT rows are deleted by the code before it, so they go too.
          if (link.when) await walk(link.child, `"${link.from}" = ? AND "${link.when.col}" = ?`, [value, link.when.value]);
          else await walk(link.child, `"${link.from}" = ?`, [value]);
        }
      }
    }
  };
  // Rows the same delete removes that the deleted row hangs on (the household member a care record is for) are copied
  // first, so they come back first.
  for (const f of first) for (const id of f.ids) await walk(f.table, 'rowid = ?', [id]);
  for (const id of ids) await walk(table, 'rowid = ?', [id]);
  return { rows, unset };
}

/**
 * Files a copy in the trash under the person who deleted it. Nothing is filed when nothing was copied.
 * `label` is what the Trash page shows ("Banana bread"); `area` where it was ("Recipes").
 */
export async function file(db: Queries, person: number, area: TrashArea, label: string, copy: Copy, now: Date): Promise<number | null> {
  if (copy.rows.length === 0) return null;
  const done = await db.run('INSERT INTO trash (user_id, area, label, root, rows, parts, unset, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [person, area.slice(0, 60), (label.trim() || 'Something deleted').slice(0, 200), copy.rows[0]!.t, JSON.stringify(copy.rows), copy.rows.length, JSON.stringify(copy.unset), now.toISOString()]);
  return done.lastId;
}

export type TrashEntry = { id: number; area: string; label: string; deleted_at: string; gone_on: string; parts: number };

const goneOn = (deletedAt: string) => new Date(new Date(deletedAt).getTime() + TRASH_DAYS * 86_400_000).toISOString().slice(0, 10);

/** What this person deleted in the last 30 days, newest first. */
export async function trashOf(db: Db, person: number, now: Date): Promise<TrashEntry[]> {
  await tidy(db, now);
  // The parts were counted when it was filed, so the copies themselves (photos and papers among them) are never read here.
  const rows = await db.all<{ id: number; area: string; label: string; deleted_at: string; parts: number }>(
    'SELECT id, area, label, deleted_at, parts FROM trash WHERE user_id = ? ORDER BY deleted_at DESC, id DESC', [person]);
  return rows.map((r) => ({ id: r.id, area: r.area, label: r.label, deleted_at: r.deleted_at, gone_on: goneOn(r.deleted_at), parts: r.parts }));
}

/** Removes for good what has been in the trash for 30 days. Returns how many entries went. */
export async function tidy(db: Queries, now: Date): Promise<number> {
  const before = new Date(now.getTime() - TRASH_DAYS * 86_400_000).toISOString();
  return (await db.run('DELETE FROM trash WHERE deleted_at < ?', [before])).changes;
}

/** Deletes one entry for good, now. Only the person who deleted it can. */
export async function forget(db: Db, person: number, id: number): Promise<boolean> {
  return (await db.run('DELETE FROM trash WHERE id = ? AND user_id = ?', [id, person])).changes > 0;
}

/** Why something could not be brought back, in words for the person. */
export class CannotBringBack extends Error {}

/** Puts a trash entry back as it was, then takes it out of the trash. All or nothing. */
export async function bringBack(db: Db, person: number, id: number): Promise<{ table: string; id: number }> {
  const entry = await db.get<{ rows: string; unset: string; label: string }>('SELECT rows, unset, label FROM trash WHERE id = ? AND user_id = ?', [id, person]);
  if (!entry) throw new CannotBringBack('That is no longer in the trash.');
  const shapes = await shapeOf(db);
  const rows = JSON.parse(entry.rows) as Kept[];
  const unset = JSON.parse(entry.unset) as Unset[];
  return atomic(db, async (tx) => {
    // Rows can come back in any order (a plant's chore may come back before its thing): links are checked at the end.
    await tx.run('PRAGMA defer_foreign_keys = ON');
    const moved = new Map<string, number>();
    const now = (t: string, r: number) => moved.get(`${t}:${r}`) ?? r;
    for (const kept of rows) {
      const shape = shapes.get(kept.t);
      if (!shape) throw new CannotBringBack(`"${entry.label}" can't come back: part of it is kept differently now.`);
      const values: Record<string, Value> = {};
      for (const col of shape.cols) if (col in kept.row) values[col] = fromJson(kept.row[col]);
      // A link to a row that was brought back under a new id follows it.
      for (const link of shape.out) {
        const v = values[link.from];
        if (typeof v !== 'number') continue;
        if (link.when && values[link.when.col] !== link.when.value) continue;
        const parentShape = shapes.get(link.parent)!;
        if (link.to === (parentShape.pk ?? 'rowid')) values[link.from] = now(link.parent, v);
      }
      const there = await tx.get<Row>(`SELECT rowid AS "__r", * FROM "${kept.t}" WHERE rowid = ?`, [kept.r]);
      if (there) {
        delete there.__r;
        // Still there, just as it was (it was never deleted): leave it.
        if (shape.cols.every((c) => sameValue(there[c] ?? null, values[c] ?? null))) continue;
        // Its id was taken by something new: it comes back under a new one.
        if (shape.pk) delete values[shape.pk];
        const cols = Object.keys(values);
        const done = await tx.run(`INSERT INTO "${kept.t}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, cols.map((c) => values[c]!));
        moved.set(`${kept.t}:${kept.r}`, done.lastId);
      } else {
        const cols = Object.keys(values);
        const withKey = shape.pk ? cols : ['rowid', ...cols];
        const args = shape.pk ? cols.map((c) => values[c]!) : [kept.r, ...cols.map((c) => values[c]!)];
        try {
          await tx.run(`INSERT INTO "${kept.t}" (${withKey.map((c) => `"${c}"`).join(', ')}) VALUES (${withKey.map(() => '?').join(', ')})`, args);
        } catch (problem) {
          throw new CannotBringBack(/FOREIGN KEY/i.test(String(problem))
            ? `"${entry.label}" can't come back yet: something it belongs to was deleted too. Bring that back first.`
            : /UNIQUE/i.test(String(problem))
              ? `"${entry.label}" can't come back: something with the same name was added since. Rename or delete that first.`
              : `"${entry.label}" couldn't be brought back. Nothing was changed.`);
        }
      }
    }
    for (const u of unset) {
      await tx.run(`UPDATE "${u.t}" SET "${u.col}" = ? WHERE rowid = ? AND "${u.col}" IS NULL`, [linkValue(rows, u, now, shapes), u.r]);
    }
    // A household member who comes back does not take back a chore's turn that has gone on to someone with a sign-in (turnKeys.ts).
    if (unset.some((u) => u.t === 'upkeep_jobs' && u.col === 'assigned_member')) {
      await tx.run('UPDATE upkeep_jobs SET assigned_member = NULL WHERE turns IS NOT NULL AND assigned_member IS NOT NULL AND assigned_to IS NOT NULL');
    }
    for (const t of new Set([...rows.map((k) => k.t), ...unset.map((u) => u.t)])) {
      if ((await tx.all(`PRAGMA foreign_key_check("${t}")`)).length > 0) {
        throw new CannotBringBack(`"${entry.label}" can't come back yet: something it belongs to was deleted too. Bring that back first.`);
      }
    }
    await tx.run('DELETE FROM trash WHERE id = ?', [id]);
    return { table: rows[0]!.t, id: now(rows[0]!.t, rows[0]!.r) };
  });
}

/** The value a SET NULL row pointed at: usually the parent's key, under its new id if it moved. */
function linkValue(rows: Kept[], u: Unset, now: (t: string, r: number) => number, shapes: Map<string, Shape>): Value {
  const link = shapes.get(u.t)?.out.find((l) => l.from === u.col && l.parent === u.to.t);
  const parentPk = shapes.get(u.to.t)?.pk ?? 'rowid';
  if (!link || link.to === parentPk || link.to === 'rowid') return now(u.to.t, u.to.r);
  const parent = rows.find((k) => k.t === u.to.t && k.r === u.to.r);
  return parent ? fromJson(parent.row[link.to]) : null;
}

function sameValue(a: Value, b: Value): boolean {
  if (a instanceof Uint8Array || b instanceof Uint8Array) {
    if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  // SQLite gives back 1.0 as 1; numbers compare as numbers.
  return a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-9);
}

/**
 * Wraps a delete: copies first, runs it, and files the copy only if the delete went through.
 * `ids` and `label` are read before the delete, while the row is still there.
 */
export async function deleting<T>(db: Db, how: { person: number; area: TrashArea; table: string; ids: number[]; label: string; now: Date; first?: { table: string; ids: number[] }[] }, work: () => Promise<T>): Promise<T> {
  const copy = await copyBefore(db, how.table, how.ids, how.first);
  const result = await work();
  // What the delete really removed: rows still there were not deleted, so they are not kept.
  const gone: Kept[] = [];
  for (const k of copy.rows) if (!(await db.get(`SELECT 1 AS x FROM "${k.t}" WHERE rowid = ?`, [k.r]))) gone.push(k);
  const left = new Set(gone.map((k) => `${k.t}:${k.r}`));
  if (gone.some((k) => k.t === how.table && how.ids.includes(k.r))) await file(db, how.person, how.area, how.label, { rows: gone, unset: copy.unset.filter((u) => left.has(`${u.to.t}:${u.to.r}`)) }, how.now);
  return result;
}
