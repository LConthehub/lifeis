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
 * Part 2: a batch can say which jars, lids and rings it used, by size. Those are Things (empty jars, lids, rings), counted
 * down when the batch is put up. When a jar is eaten (anywhere in the pantry, or "We opened one") one empty jar and its ring go
 * back to Things; the lid is used up and never comes back. A batch can also be linked to the canner or dehydrator it was made in.
 * A household with no jar sizes set up sees none of this. Labels with scan codes and the garden's "Put some up" are on the pages.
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
  /** The jar size set up under "Jars and lids" that this batch took from, with how many of each. */
  supply_size: string | null;
  jars_used: number;
  lids_used: number;
  rings_used: number;
  /** How many of the empty jars (and rings) have gone back to Things as the jars were eaten. */
  jars_back: number;
  rings_back: number;
  /** The canner, dehydrator or other thing it was made in. */
  gear: { id: number; name: string } | null;
};

/** A thing that counts jars, lids or rings. */
export type ThingBit = { id: number; name: string; quantity: number | null; low_at: number | null; low: boolean };
export type Supply = { id: number; size: string; jar: ThingBit | null; lid: ThingBit | null; ring: ThingBit | null };
/** One of the person's things, or a new one made with this many. */
export type ThingChoice = { item_id?: number | null; make?: number | null; low_at?: number | null } | null;
export type SupplyInput = { size: string; jar?: ThingChoice; lid?: ThingChoice; ring?: ThingChoice };
export type Used = { size: string; jars?: number | null; lids?: number | null; rings?: number | null };

/**
 * Who is asking. `things: false` (a kid) leaves out the Things behind a batch (the jar sizes' jars, lids and rings, and the canner).
 * `linked: true` (an API key) lets a batch or jar size use only a Thing the household already linked here, never any other.
 */
export type Reach = { things?: boolean; linked?: boolean };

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
  /** Which jars, lids and rings it took, by a size from "Jars and lids". */
  used?: Used | null;
  /** The canner or dehydrator (one of the person's things). */
  gear_id?: number | null;
};

type Row = {
  id: number; owner_id: number; what: string; method: string; source: string | null; made_on: string; count: number; unit: string; size: string | null; note: string | null;
  use_by: string | null; place_id: number | null; pantry_id: number | null; pantry_batch_id: number | null; seal_state: string | null; unsealed: number;
  ended_on: string | null; next_year: string | null; created_at: string;
  supply_size: string | null; jar_item_id: number | null; ring_item_id: number | null; jars_taken: number; lids_taken: number; rings_taken: number; jars_back: number; rings_back: number;
  gear_item_id: number | null;
};
type SupplyRow = { id: number; size: string; jar_item_id: number | null; lid_item_id: number | null; ring_item_id: number | null };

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
  jarsLeft(q: Queries, ref: JarRef): Promise<{ left: number; changed_on: string | null; found: boolean }>;
  /** Make a thing (a kitchen tool) that counts jars, lids or rings. Returns its id. */
  makeThing(name: string, quantity: number, unit: string, lowAt: number | null): Promise<number>;
  /** Take some of this batch out of the pantry. */
  takeJars(q: Queries, ref: JarRef, count: number): Promise<void>;
};

const isCanning = (method: string) => CANNING.includes(method);

export function preservingPart(ctx: PreserveContext) {
  const { db, owner, now, today, mine } = ctx;

  const MAX_USED = 1000;
  const first = (text: string) => (text ? text[0]!.toUpperCase() + text.slice(1) : text);
  const bit = (r: { id: number; name: string; quantity: number | null; low_at: number | null }): ThingBit => ({
    id: r.id, name: r.name, quantity: r.quantity, low_at: r.low_at, low: r.low_at !== null && r.quantity !== null && r.quantity <= r.low_at,
  });
  /** One of the person's own things, not a private one and not one already gone. */
  const thingRow = (q: Queries, id: number | null) => (id === null ? Promise.resolve(undefined)
    : q.get<{ id: number; name: string; quantity: number | null; low_at: number | null }>(
      `SELECT i.id, i.name, i.quantity, i.low_at FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.id = ? AND i.owner_id = ? AND k.guard IS NULL AND i.gone_on IS NULL`, [id, owner]));
  const thingBit = async (q: Queries, id: number | null): Promise<ThingBit | null> => { const r = await thingRow(q, id); return r ? bit(r) : null; };
  /** A thing with a number goes down (never below 0) or up. A thing kept as "some" is left alone. */
  const moveThing = (q: Queries, id: number, by: number) => q.run(
    'UPDATE items SET quantity = MAX(0, quantity + ?), updated_at = ? WHERE id = ? AND owner_id = ? AND quantity IS NOT NULL', [by, now(), id, owner]);

  /** The Things this household already linked here: any jar size's jar, lid or ring, or the gear of a batch. */
  async function linkedThings(q: Queries): Promise<Set<number>> {
    const ids = new Set<number>();
    for (const r of await q.all<SupplyRow>('SELECT id, size, jar_item_id, lid_item_id, ring_item_id FROM preserve_supplies WHERE owner_id = ?', [owner])) {
      for (const v of [r.jar_item_id, r.lid_item_id, r.ring_item_id]) if (v !== null) ids.add(v);
    }
    for (const r of await q.all<{ id: number }>('SELECT gear_item_id AS id FROM preserve_batches WHERE owner_id = ? AND gear_item_id IS NOT NULL', [owner])) ids.add(r.id);
    return ids;
  }
  /** A pick of a Thing: one of the person's own, and for a key only one already linked. */
  async function pickable(q: Queries, id: number, reach: Reach | undefined): Promise<void> {
    if (reach?.linked && !(await linkedThings(q)).has(id)) throw new Problem(403, 'A key can only use a thing that was linked here on the page. Link it there first.');
    if (!(await thingRow(q, id))) throw new Problem(404, "That thing isn't here anymore.");
  }

  async function supplyRows(q: Queries): Promise<Supply[]> {
    const rows = await q.all<SupplyRow>('SELECT id, size, jar_item_id, lid_item_id, ring_item_id FROM preserve_supplies WHERE owner_id = ? ORDER BY size COLLATE NOCASE, id', [owner]);
    const out: Supply[] = [];
    for (const r of rows) out.push({ id: r.id, size: r.size, jar: await thingBit(q, r.jar_item_id), lid: await thingBit(q, r.lid_item_id), ring: await thingBit(q, r.ring_item_id) });
    return out;
  }

  const refOf = (row: Row): JarRef | null => (row.pantry_id === null ? null : { id: row.id, pantry_id: row.pantry_id, batch_id: row.pantry_batch_id, place_id: row.place_id, use_by: row.use_by, count: row.count });

  /** One batch for the page. Only `write` (an adult's change, or settling the jars) saves anything; looking never does. */
  async function show(q: Queries, row: Row, write = false, reach?: Reach): Promise<PreserveBatch> {
    const ref = refOf(row);
    const there = ref ? await ctx.jarsLeft(q, ref) : { left: 0, changed_on: null, found: false };
    const left = Math.max(0, Math.min(row.count - row.unsealed, there.left));
    // A jar eaten (used anywhere in the pantry) sends one empty jar and its ring back to Things. Only when the jars are really found in the pantry.
    if (there.found && (row.jar_item_id !== null || row.ring_item_id !== null)) {
      const eaten = Math.max(0, row.count - row.unsealed - left);
      const back = async (item: number | null, taken: number, had: number, column: 'jars_back' | 'rings_back') => {
        const should = Math.min(eaten, taken);
        if (item === null || should <= had) return had;
        if (!write) return should;
        if (!(await thingRow(q, item))) return had;
        // Claim the jars first, and only if no other load already did: two loads at once must not send them back twice.
        const claimed = await q.run(`UPDATE preserve_batches SET ${column} = ? WHERE id = ? AND ${column} = ?`, [should, row.id, had]);
        if (!claimed.changes) return had;
        await moveThing(q, item, should - had);
        return should;
      };
      row.jars_back = await back(row.jar_item_id, row.jars_taken, row.jars_back, 'jars_back');
      row.rings_back = await back(row.ring_item_id, row.rings_taken, row.rings_back, 'rings_back');
    }
    let ended = row.ended_on;
    if (left === 0 && ended === null) {
      ended = there.changed_on && there.changed_on >= row.made_on && there.changed_on <= today() ? there.changed_on : today();
      if (write) await q.run('UPDATE preserve_batches SET ended_on = ? WHERE id = ?', [ended, row.id]);
    } else if (left > 0 && ended !== null) {
      ended = null;
      if (write) await q.run('UPDATE preserve_batches SET ended_on = NULL WHERE id = ?', [row.id]);
    }
    return {
      id: row.id, what: row.what, method: row.method, source: row.source, made_on: row.made_on, year: Number(row.made_on.slice(0, 4)), count: row.count, unit: row.unit,
      size: row.size, note: row.note, use_by: row.use_by, place: await ctx.placePath(q, row.place_id).catch(() => null), place_id: row.place_id, left, ended_on: ended, next_year: row.next_year,
      seal_state: row.seal_state === 'pending' || row.seal_state === 'done' ? row.seal_state : null, unsealed: row.unsealed,
      supply_size: row.supply_size, jars_used: row.jars_taken, lids_used: row.lids_taken, rings_used: row.rings_taken, jars_back: row.jars_back, rings_back: row.rings_back,
      gear: reach?.things === false ? null : await gearOf(q, row.gear_item_id),
    };
  }

  async function gearOf(q: Queries, id: number | null): Promise<{ id: number; name: string } | null> {
    const r = await thingRow(q, id);
    return r ? { id: r.id, name: r.name } : null;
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
    async preserving(reach?: Reach): Promise<{ methods: readonly string[]; canning: string[]; sources: readonly string[]; units: readonly string[]; batches: PreserveBatch[]; seals: PreserveBatch[]; quick: Record<string, number[]>; supplies: Supply[] }> {
      const rows = await db.all<Row>(`SELECT * FROM preserve_batches WHERE ${mine()} ORDER BY made_on DESC, id DESC`);
      const batches: PreserveBatch[] = [];
      for (const row of rows) batches.push(await show(db, row, false, reach));
      return {
        methods: METHODS, canning: CANNING, sources: SOURCES, units: UNITS, batches,
        // From the morning after it was put up, until it is answered.
        seals: batches.filter((b) => b.seal_state === 'pending' && b.made_on < today()).reverse(),
        quick: quickDays(rows),
        supplies: reach?.things === false ? [] : await supplyRows(db),
      };
    },

    /** Jars (and rings) that came back to Things as jars were eaten, for every batch that took some. Cheap when none did. */
    async returnJars(): Promise<void> {
      const rows = await db.all<Row>(`SELECT * FROM preserve_batches WHERE ${mine()} AND ((jar_item_id IS NOT NULL AND jars_back < jars_taken AND EXISTS (SELECT 1 FROM items i WHERE i.id = jar_item_id AND i.gone_on IS NULL))
      OR (ring_item_id IS NOT NULL AND rings_back < rings_taken AND EXISTS (SELECT 1 FROM items i WHERE i.id = ring_item_id AND i.gone_on IS NULL)))`);
      for (const row of rows) await show(db, row, true);
    },

    /** The jar sizes set up, each with its things (empty jars, lids, rings) and how many are in each. */
    supplies(reach?: Reach): Promise<Supply[]> { return reach?.things === false ? Promise.resolve([]) : supplyRows(db); },

    /** Set up a jar size. Each of jars, lids and rings is one of the person's things, a new one made with this many, or not counted. */
    async addSupply(body: SupplyInput, reach?: Reach): Promise<Supply[]> {
      const size = clean(body.size, 40);
      if (!size) throw new Problem(400, 'Say the size, like pint.');
      if (await db.get('SELECT 1 AS x FROM preserve_supplies WHERE owner_id = ? AND size = ? COLLATE NOCASE', [owner, size])) throw new Problem(409, `${first(size)} is already set up.`);
      const roles = [['jar', body.jar, `${first(size)} jars (empty)`], ['lid', body.lid, `${first(size)} lids`], ['ring', body.ring, `${first(size)} rings`]] as const;
      // Look at every pick before anything is made.
      for (const [, choice] of roles) {
        if (!choice) continue;
        if (choice.item_id != null) await pickable(db, choice.item_id, reach);
        if (choice.item_id == null && choice.make != null && !(Number.isInteger(choice.make) && choice.make >= 0 && choice.make <= 100000)) throw new Problem(400, 'Say how many you have, 0 or more.');
        if (choice.low_at != null && !(choice.low_at >= 0 && choice.low_at < 1e6)) throw new Problem(400, '"Running low" is an amount, 0 or more.');
      }
      // A key may use only a thing the household already linked here: it never makes a new one.
      if (reach?.linked && roles.some(([, choice]) => choice && choice.item_id == null && choice.make != null)) throw new Problem(403, "An API key can't make new things. Pick things that are already in Things.");
      const ids: (number | null)[] = [];
      for (const [role, choice, name] of roles) {
        if (!choice) ids.push(null);
        else if (choice.item_id != null) ids.push(choice.item_id);
        else if (choice.make != null) ids.push(await ctx.makeThing(name, choice.make, role, role === 'lid' ? choice.low_at ?? null : null));
        else ids.push(null);
      }
      if (ids.every((id) => id === null)) throw new Problem(400, 'Pick or make at least one of jars, lids and rings.');
      await db.run('INSERT INTO preserve_supplies (owner_id, size, jar_item_id, lid_item_id, ring_item_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', [owner, size, ids[0] ?? null, ids[1] ?? null, ids[2] ?? null, now()]);
      return supplyRows(db);
    },

    /** Stop counting a jar size. The things stay in Things. */
    async removeSupply(id: number): Promise<Supply[]> {
      await db.run('DELETE FROM preserve_supplies WHERE id = ? AND owner_id = ?', [id, owner]);
      return supplyRows(db);
    },

    /** "We opened one": one jar is used from the batch's pantry line, the same as using it in the pantry. */
    async openOne(id: number): Promise<PreserveBatch> {
      return atomic(db, async (tx) => {
        const row = await one(tx, id);
        const ref = refOf(row);
        const there = ref ? await ctx.jarsLeft(tx, ref) : null;
        if (!ref || !there?.found || there.left < 1) throw new Problem(400, "There isn't one left in the pantry to open. Change the amount in the pantry if you have more.");
        await ctx.takeJars(tx, ref, 1);
        return show(tx, await one(tx, id), true);
      });
    },

    /** One batch, for the page its label opens. */
    async batch(id: number, reach?: Reach): Promise<PreserveBatch> { return show(db, await one(db, id), false, reach); },

    /** Only the seal checks that are due (for the front page). */
    async sealChecks(): Promise<PreserveBatch[]> {
      const rows = await db.all<Row>(`SELECT * FROM preserve_batches WHERE ${mine()} AND seal_state = 'pending' AND made_on < ? ORDER BY made_on, id`, [today()]);
      const out: PreserveBatch[] = [];
      for (const row of rows) out.push(await show(db, row, false, { things: false }));
      return out;
    },

    /** Put up a batch: it is logged, and its jars go in the pantry at the place picked. */
    async putUp(body: PreserveInput, reach?: Reach): Promise<PreserveBatch> {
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
        // Which jars, lids and rings it took, by a size set up under "Jars and lids". Nothing set up, nothing taken.
        let took: { size: string; jars: number; lids: number; rings: number; row: SupplyRow } | null = null;
        if (body.used?.size) {
          const sup = await tx.get<SupplyRow>('SELECT id, size, jar_item_id, lid_item_id, ring_item_id FROM preserve_supplies WHERE owner_id = ? AND size = ? COLLATE NOCASE', [owner, body.used.size]);
          if (!sup) throw new Problem(404, "That jar size isn't set up.");
          const n = (v: number | null | undefined) => { const x = v ?? 0; if (!Number.isInteger(x) || x < 0 || x > MAX_USED) throw new Problem(400, `Say how many, from 0 to ${MAX_USED}.`); return x; };
          took = { size: sup.size, jars: sup.jar_item_id === null ? 0 : n(body.used.jars), lids: sup.lid_item_id === null ? 0 : n(body.used.lids), rings: sup.ring_item_id === null ? 0 : n(body.used.rings), row: sup };
          // Only what the Things really have is taken (and later sent back): a count never goes below 0, so the rest is not "taken".
          const most = async (item: number | null, want: number) => {
            if (item === null || want === 0) return want;
            const have = (await thingRow(tx, item))?.quantity;
            return have === null || have === undefined ? want : Math.max(0, Math.min(want, Math.floor(have)));
          };
          took.jars = await most(sup.jar_item_id, took.jars);
          took.lids = await most(sup.lid_item_id, took.lids);
          took.rings = await most(sup.ring_item_id, took.rings);
        }
        if (body.gear_id != null) await pickable(tx, body.gear_id, reach);
        const path = await ctx.placePath(tx, body.place_id ?? null, true);
        const frozen = body.method === 'Freezing' && isFreezerPath(path) ? made : null;
        const put = await ctx.putJars(tx, { name: what, count, unit, place_id: body.place_id ?? null, expires_on: useBy, frozen_on: frozen });
        const added = await tx.run(
          `INSERT INTO preserve_batches (owner_id, what, method, source, made_on, count, unit, size, note, use_by, place_id, pantry_id, pantry_batch_id, seal_state, created_at,
             supply_size, jar_item_id, ring_item_id, jars_taken, lids_taken, rings_taken, gear_item_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [owner, what, body.method, source, made, count, unit, clean(body.size, 40) ?? (took ? took.size : null), clean(body.note, 500), useBy, body.place_id ?? null, put.pantry_id, put.batch_id, canning ? 'pending' : null, now(),
            took ? took.size : null, took && took.jars > 0 ? took.row.jar_item_id : null, took && took.rings > 0 ? took.row.ring_item_id : null,
            took?.jars ?? 0, took?.lids ?? 0, took?.rings ?? 0, body.gear_id ?? null]);
        if (took) {
          if (took.jars > 0 && took.row.jar_item_id !== null) await moveThing(tx, took.row.jar_item_id, -took.jars);
          if (took.lids > 0 && took.row.lid_item_id !== null) await moveThing(tx, took.row.lid_item_id, -took.lids);
          if (took.rings > 0 && took.row.ring_item_id !== null) await moveThing(tx, took.row.ring_item_id, -took.rings);
        }
        return show(tx, await one(tx, added.lastId), true);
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
        return show(tx, await one(tx, id), true);
      });
    },

    /**
     * Fix a logged batch. The count is not here: the jars are pantry food, and their number is changed in the pantry.
     * The pantry line keeps the name it was given. A method that is not canning clears the source and any pending seal check.
     */
    async change(id: number, body: { what?: string; method?: string; source?: string | null; made_on?: string | null; size?: string | null; note?: string | null; gear_id?: number | null }, reach?: Reach): Promise<PreserveBatch> {
      return atomic(db, async (tx) => {
        const row = await one(tx, id);
        const what = body.what === undefined ? row.what : clean(body.what, 120);
        if (!what) throw new Problem(400, 'Say what you put up.');
        const method = body.method === undefined ? row.method : body.method;
        if (!(METHODS as readonly string[]).includes(method)) throw new Problem(400, 'Pick a method.');
        const made = body.made_on === undefined ? row.made_on : body.made_on || row.made_on;
        dayNumber(made);
        const canning = isCanning(method);
        if (body.gear_id != null) await pickable(tx, body.gear_id, reach);
        if (body.gear_id !== undefined) await tx.run('UPDATE preserve_batches SET gear_item_id = ? WHERE id = ?', [body.gear_id, id]);
        const source = !canning ? null : body.source === undefined ? row.source : body.source || null;
        if (source !== null && !(SOURCES as readonly string[]).includes(source)) throw new Problem(400, 'Pick where the recipe is from.');
        // Leaving canning ends a seal check that was waiting. One that was answered stays as the record it is.
        const seal = canning ? row.seal_state : row.seal_state === 'pending' ? null : row.seal_state;
        await tx.run('UPDATE preserve_batches SET what = ?, method = ?, source = ?, made_on = ?, size = ?, note = ?, seal_state = ? WHERE id = ?', [
          what, method, source, made, body.size === undefined ? row.size : clean(body.size, 40), body.note === undefined ? row.note : clean(body.note, 500), seal, id]);
        return show(tx, await one(tx, id), true);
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
      return show(db, await one(db, id), true);
    },
  };
  return { part };
}
