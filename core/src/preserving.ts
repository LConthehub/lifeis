/**
 * Canning and preserving, part 1: a log of the batches put up (jam, pickles, green beans, frozen peaches).
 *
 * The jars are pantry food. Putting up a batch adds them to the pantry as their own batch at a place the person picks
 * (the pantry's own code, handed in as `ctx.putJars`), and how many are left is read back from the pantry, so using a jar
 * anywhere in the pantry counts it down here too.
 *
 * Life Is never supplies, suggests or changes a processing time, and never says how long food lasts. A use-by day is empty
 * unless the person sets it. The quick buttons for one come only from days this household picked before for the same method.
 * For the two canning methods the form asks where the recipe is from, and the next morning asks if the jars sealed.
 *
 * Left for a later part (not built): jars, lids and rings as linked things, labels and scan codes, the garden's "Put some up",
 * and a canner or dehydrator linked to a batch. The log row has room for them: add columns, nothing here needs to move.
 */
import { atomic, type Db, type Queries } from './db.ts';
import { Problem } from './problem.ts';
import { clean, dayNumber } from './small.ts';
import { isFreezerPath } from './thaw.ts';

export const METHODS = ['Water bath canning', 'Pressure canning', 'Freezing', 'Dehydrating', 'Freeze-drying', 'Fermenting', 'Fridge pickles', 'Other'] as const;
/** The two methods that ask where the recipe is from, and the next morning whether the jars sealed. */
export const CANNING: string[] = ['Water bath canning', 'Pressure canning'];
export const SOURCES = ['National Center for Home Food Preservation', 'USDA guide', 'Ball book', 'Extension office', 'Another tested source', 'My own or family recipe'] as const;
export const UNITS = ['jar', 'container', 'bag'] as const;
const MAX_COUNT = 500;

export type PreserveBatch = {
  id: number;
  what: string;
  method: string;
  source: string | null;
  made_on: string;
  year: number;
  count: number;
  unit: string;
  size: string | null;
  note: string | null;
  use_by: string | null;
  place: string | null;
  place_id: number | null;
  /** How many are still in the pantry. */
  left: number;
  /** The day the last one was used, once none are left. */
  ended_on: string | null;
  next_year: string | null;
  /** The two canning methods only: 'pending' until the next morning's question is answered. */
  seal_state: 'pending' | 'done' | null;
  unsealed: number;
};

export type PreserveInput = {
  what: string;
  method: string;
  source?: string | null;
  made_on?: string | null;
  count: number;
  unit?: string | null;
  size?: string | null;
  note?: string | null;
  use_by?: string | null;
  place_id?: number | null;
};

type Row = {
  id: number; owner_id: number; what: string; method: string; source: string | null; made_on: string; count: number; unit: string; size: string | null; note: string | null;
  use_by: string | null; place_id: number | null; pantry_id: number | null; pantry_batch_id: number | null; seal_state: string | null; unsealed: number;
  ended_on: string | null; next_year: string | null; created_at: string;
};

/** Where a log row's jars are in the pantry. */
export type JarRef = { id: number; pantry_id: number; batch_id: number | null; place_id: number | null; use_by: string | null; count: number };

export type PreserveContext = {
  db: Db;
  owner: number;
  now: () => string;
  today: () => string;
  mine: (column?: string) => string;
  /** The household's fridge place (Kitchen > Fridge, or the fridge it has). */
  fridge(q: Queries): Promise<number | null>;
  placePath(q: Queries, id: number | null, check?: boolean): Promise<string | null>;
  /** Add jars to the pantry as their own batch. */
  putJars(q: Queries, body: { name: string; count: number; unit: string; place_id: number | null; expires_on: string | null; frozen_on: string | null }): Promise<{ pantry_id: number; batch_id: number | null }>;
  /** How many of this batch are in the pantry, and the day it last changed (for when it ran out). */
  jarsLeft(q: Queries, ref: JarRef): Promise<{ left: number; changed_on: string | null }>;
  /** Take some of this batch out of the pantry. */
  takeJars(q: Queries, ref: JarRef, count: number): Promise<void>;
};

const isCanning = (method: string) => CANNING.includes(method);

export function preservingPart(ctx: PreserveContext) {
  const { db, owner, now, today, mine } = ctx;

  const refOf = (row: Row): JarRef | null => (row.pantry_id === null ? null : { id: row.id, pantry_id: row.pantry_id, batch_id: row.pantry_batch_id, place_id: row.place_id, use_by: row.use_by, count: row.count });

  async function show(q: Queries, row: Row): Promise<PreserveBatch> {
    const ref = refOf(row);
    const there = ref ? await ctx.jarsLeft(q, ref) : { left: 0, changed_on: null };
    const left = Math.max(0, Math.min(row.count - row.unsealed, there.left));
    let ended = row.ended_on;
    if (left === 0 && ended === null) {
      ended = there.changed_on && there.changed_on >= row.made_on && there.changed_on <= today() ? there.changed_on : today();
      await q.run('UPDATE preserve_batches SET ended_on = ? WHERE id = ?', [ended, row.id]);
    } else if (left > 0 && ended !== null) {
      ended = null;
      await q.run('UPDATE preserve_batches SET ended_on = NULL WHERE id = ?', [row.id]);
    }
    return {
      id: row.id, what: row.what, method: row.method, source: row.source, made_on: row.made_on, year: Number(row.made_on.slice(0, 4)), count: row.count, unit: row.unit,
      size: row.size, note: row.note, use_by: row.use_by, place: await ctx.placePath(q, row.place_id).catch(() => null), place_id: row.place_id, left, ended_on: ended, next_year: row.next_year,
      seal_state: row.seal_state === 'pending' || row.seal_state === 'done' ? row.seal_state : null, unsealed: row.unsealed,
    };
  }

  async function one(q: Queries, id: number): Promise<Row> {
    const row = await q.get<Row>(`SELECT * FROM preserve_batches WHERE id = ? AND ${mine()}`, [id]);
    if (!row) throw new Problem(404, "That batch isn't here anymore.");
    return row;
  }

  /** Days from the put-up day to the use-by day this household picked before, for each method: the most used first. */
  function quickDays(rows: Row[]): Record<string, number[]> {
    const tally = new Map<string, Map<number, number>>();
    for (const r of rows) {
      if (!r.use_by) continue;
      const days = dayNumber(r.use_by) - dayNumber(r.made_on);
      if (days < 1) continue;
      const m = tally.get(r.method) ?? new Map<number, number>();
      m.set(days, (m.get(days) ?? 0) + 1);
      tally.set(r.method, m);
    }
    const out: Record<string, number[]> = {};
    for (const [method, m] of tally) out[method] = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4).map(([days]) => days);
    return out;
  }

  const part = {
    /** The batches (newest first), the seal checks that are due, and the use-by quick buttons. */
    async preserving(): Promise<{ methods: readonly string[]; canning: string[]; sources: readonly string[]; units: readonly string[]; batches: PreserveBatch[]; seals: PreserveBatch[]; quick: Record<string, number[]> }> {
      const rows = await db.all<Row>(`SELECT * FROM preserve_batches WHERE ${mine()} ORDER BY made_on DESC, id DESC`);
      const batches: PreserveBatch[] = [];
      for (const row of rows) batches.push(await show(db, row));
      return {
        methods: METHODS, canning: CANNING, sources: SOURCES, units: UNITS, batches,
        // From the morning after it was put up, until it is answered.
        seals: batches.filter((b) => b.seal_state === 'pending' && b.made_on < today()).reverse(),
        quick: quickDays(rows),
      };
    },

    /** Only the seal checks that are due (for the front page). */
    async sealChecks(): Promise<PreserveBatch[]> {
      const rows = await db.all<Row>(`SELECT * FROM preserve_batches WHERE ${mine()} AND seal_state = 'pending' AND made_on < ? ORDER BY made_on, id`, [today()]);
      const out: PreserveBatch[] = [];
      for (const row of rows) out.push(await show(db, row));
      return out;
    },

    /** Put up a batch: it is logged, and its jars go in the pantry at the place picked. */
    async putUp(body: PreserveInput): Promise<PreserveBatch> {
      const what = clean(body.what, 120);
      if (!what) throw new Problem(400, 'Say what you put up.');
      if (!(METHODS as readonly string[]).includes(body.method)) throw new Problem(400, 'Pick a method.');
      const made = body.made_on || today();
      dayNumber(made);
      const count = body.count;
      if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) throw new Problem(400, `Say how many, from 1 to ${MAX_COUNT}.`);
      const unit = body.unit || 'jar';
      if (!(UNITS as readonly string[]).includes(unit)) throw new Problem(400, 'Pick jars, containers or bags.');
      const canning = isCanning(body.method);
      const source = canning && body.source ? body.source : null;
      if (source !== null && !(SOURCES as readonly string[]).includes(source)) throw new Problem(400, 'Pick where the recipe is from.');
      const useBy = body.use_by || null;
      if (useBy) dayNumber(useBy);
      return atomic(db, async (tx) => {
        const path = await ctx.placePath(tx, body.place_id ?? null, true);
        const frozen = body.method === 'Freezing' && isFreezerPath(path) ? made : null;
        const put = await ctx.putJars(tx, { name: what, count, unit, place_id: body.place_id ?? null, expires_on: useBy, frozen_on: frozen });
        const added = await tx.run(
          `INSERT INTO preserve_batches (owner_id, what, method, source, made_on, count, unit, size, note, use_by, place_id, pantry_id, pantry_batch_id, seal_state, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [owner, what, body.method, source, made, count, unit, clean(body.size, 40), clean(body.note, 500), useBy, body.place_id ?? null, put.pantry_id, put.batch_id, canning ? 'pending' : null, now()]);
        return show(tx, await one(tx, added.lastId));
      });
    },

    /** The morning question. Nothing unsealed: done. Otherwise that many go to the fridge as their own pantry line. */
    async sealCheck(id: number, body: { unsealed?: number | null }): Promise<PreserveBatch> {
      return atomic(db, async (tx) => {
        const row = await one(tx, id);
        if (row.seal_state !== 'pending') throw new Problem(400, 'That batch has no seal check to answer.');
        const n = body.unsealed ?? 0;
        if (!Number.isInteger(n) || n < 0 || n > row.count) throw new Problem(400, `Say how many didn't seal, from 1 to ${row.count}.`);
        if (n > 0) {
          const ref = refOf(row);
          if (ref) await ctx.takeJars(tx, ref, n);
          const fridge = await ctx.fridge(tx);
          await ctx.putJars(tx, { name: `${row.what} (didn't seal)`, count: n, unit: row.unit, place_id: fridge, expires_on: null, frozen_on: null });
        }
        await tx.run("UPDATE preserve_batches SET seal_state = 'done', unsealed = ? WHERE id = ?", [n, id]);
        return show(tx, await one(tx, id));
      });
    },

    /**
     * Fix a logged batch. The count is not here: the jars are pantry food, and their number is changed in the pantry.
     * The pantry line keeps the name it was given. A method that is not canning clears the source and any pending seal check.
     */
    async change(id: number, body: { what?: string; method?: string; source?: string | null; made_on?: string | null; size?: string | null; note?: string | null }): Promise<PreserveBatch> {
      return atomic(db, async (tx) => {
        const row = await one(tx, id);
        const what = body.what === undefined ? row.what : clean(body.what, 120);
        if (!what) throw new Problem(400, 'Say what you put up.');
        const method = body.method === undefined ? row.method : body.method;
        if (!(METHODS as readonly string[]).includes(method)) throw new Problem(400, 'Pick a method.');
        const made = body.made_on === undefined ? row.made_on : body.made_on || row.made_on;
        dayNumber(made);
        const canning = isCanning(method);
        const source = !canning ? null : body.source === undefined ? row.source : body.source || null;
        if (source !== null && !(SOURCES as readonly string[]).includes(source)) throw new Problem(400, 'Pick where the recipe is from.');
        // Leaving canning ends a seal check that was waiting. One that was answered stays as the record it is.
        const seal = canning ? row.seal_state : row.seal_state === 'pending' ? null : row.seal_state;
        await tx.run('UPDATE preserve_batches SET what = ?, method = ?, source = ?, made_on = ?, size = ?, note = ?, seal_state = ? WHERE id = ?', [
          what, method, source, made, body.size === undefined ? row.size : clean(body.size, 40), body.note === undefined ? row.note : clean(body.note, 500), seal, id]);
        return show(tx, await one(tx, id));
      });
    },

    /** Take a batch out of the log. The jars are pantry food and stay in the pantry. (The trash copy is made by the server before this runs.) */
    async deleteBatch(id: number): Promise<void> {
      await one(db, id);
      await db.run('DELETE FROM preserve_batches WHERE id = ?', [id]);
    },

    /** The "Put up more next year" note on a batch. Empty clears it. */
    async nextYearNote(id: number, text: string | null): Promise<PreserveBatch> {
      await one(db, id);
      await db.run('UPDATE preserve_batches SET next_year = ? WHERE id = ?', [clean(text, 500), id]);
      return show(db, await one(db, id));
    },
  };
  return { part };
}
