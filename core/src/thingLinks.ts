/**
 * Links between things: a charger or cable to the thing it powers, so either one is found from the other.
 *
 * A link goes from one thing to another with a kind. The only kind so far is "powers" (the first thing powers the second), shown as
 * "Powers" on the charger and "Charged by" on the thing it charges. Both things must be the person's own and not private ones (guns,
 * ammunition): a link is never made to, or shown from, something the person cannot see. Deleting either thing removes the link.
 */
import type { Db, Queries } from './db.ts';
import { Problem } from './problem.ts';
import { stamp, type Clock } from './small.ts';

export const LINK_KINDS = ['powers'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/** A thing at the other end of a link. */
export type LinkedThing = { link_id: number; id: number; name: string; kind: string; icon: string | null; gone: boolean };
export type ThingLinks = {
  item_id: number;
  /** The things this one powers. */
  powers: LinkedThing[];
  /** The things that power this one. */
  charged_by: LinkedThing[];
};

export function thingLinks(db: Db, owner: number, clock: Clock = () => new Date()) {
  async function mine(q: Queries, id: number): Promise<void> {
    const row = await q.get<{ guard: string | null }>('SELECT k.guard FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.id = ? AND i.owner_id = ?', [id, owner]);
    if (!row || row.guard) throw new Problem(404, "That thing isn't here anymore. It may have been deleted.");
  }

  async function view(q: Queries, id: number): Promise<ThingLinks> {
    await mine(q, id);
    type Row = { link_id: number; id: number; name: string; kind: string; icon: string | null; gone: number | null };
    const select = (other: string, own: string) => q.all<Row>(
      `SELECT l.id AS link_id, t.id, t.name, k.name AS kind, k.icon, t.gone_on AS gone
       FROM thing_links l JOIN items t ON t.id = l.${other} JOIN kinds k ON k.id = t.kind_id
       WHERE l.${own} = ? AND l.owner_id = ? AND t.owner_id = ? AND k.guard IS NULL AND l.kind = 'powers'
       ORDER BY t.name COLLATE NOCASE, t.id`, [id, owner, owner]);
    const shape = (r: Row): LinkedThing => ({ link_id: r.link_id, id: r.id, name: r.name, kind: r.kind, icon: r.icon, gone: Boolean(r.gone) });
    return { item_id: id, powers: (await select('to_thing_id', 'from_thing_id')).map(shape), charged_by: (await select('from_thing_id', 'to_thing_id')).map(shape) };
  }

  return {
    /** What a thing powers and what charges it. */
    async list(id: number): Promise<ThingLinks> { return view(db, id); },

    /** `id` powers `other` (role "powers"), or `other` powers `id` (role "charged_by"). Linking twice changes nothing. */
    async add(id: number, other: number, role: 'powers' | 'charged_by'): Promise<ThingLinks> {
      if (role !== 'powers' && role !== 'charged_by') throw new Problem(400, 'Say whether it powers the thing or is charged by it');
      if (id === other) throw new Problem(400, 'A thing cannot be linked to itself');
      await mine(db, id);
      await mine(db, other);
      const [from, to] = role === 'powers' ? [id, other] : [other, id];
      await db.run('INSERT OR IGNORE INTO thing_links (owner_id, from_thing_id, to_thing_id, kind, created_at) VALUES (?, ?, ?, ?, ?)', [owner, from, to, 'powers', stamp(clock())]);
      return view(db, id);
    },

    /** Take one link away. Neither thing is touched. */
    async remove(id: number, linkId: number): Promise<ThingLinks> {
      await mine(db, id);
      await db.run('DELETE FROM thing_links WHERE id = ? AND owner_id = ? AND (from_thing_id = ? OR to_thing_id = ?)', [linkId, owner, id, id]);
      return view(db, id);
    },
  };
}

export type ThingLinksOf = ReturnType<typeof thingLinks>;
