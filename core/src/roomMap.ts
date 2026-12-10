/**
 * A simple map of a room: a small grid, and the room's spots (shelves, bins, cupboards: its child places) laid on it as
 * rectangles of boxes. Tapping a spot shows what is kept there and the House Manual notes about it; a search lights up the
 * spots that hold what was searched for.
 *
 * The map is kept on the places themselves: a room has `map_cols` and `map_rows`; a spot has `map_x`, `map_y` (the top
 * left box, counted from 0) and `map_w`, `map_h`. Nothing is kept for a spot that is not on the map. Everything here is
 * one person's own: the same rules as Places.
 */
import type { Db } from './db.ts';
import { inventory, placePaths, type Item } from './inventory.ts';
import { Problem } from './problem.ts';
import { type Clock } from './small.ts';

/** At most 7 boxes across, so each box stays big enough to tap on a phone (owner, Dec 9, 2026); up to 12 down. */
export const MAX_ACROSS = 7;
export const MAX_DOWN = 12;

export type Box = { x: number; y: number; w: number; h: number };
export type MapSpot = { id: number; name: string; path: string; box: Box | null; things: number; notes: number };
export type RoomMap = {
  room: { id: number; name: string; path: string };
  /** Null when the room has no map yet. */
  grid: { cols: number; rows: number } | null;
  /** The spots on the map, then the ones that are not on it yet. */
  spots: MapSpot[];
};
export type SpotThing = { id: number; name: string; kind: string; icon: string | null; amount: string; place: string | null };
export type SpotNote = { id: number; title: string; body: string | null; phone: string | null; private: boolean; place: string | null };
export type SpotContents = { spot: { id: number; name: string; path: string }; things: SpotThing[]; notes: SpotNote[] };

type Row = { id: number; parent_id: number | null; name: string; note: string | null; map_cols: number | null; map_rows: number | null; map_x: number | null; map_y: number | null; map_w: number | null; map_h: number | null };

const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

/** Whether the box sits inside a grid of this size. */
export function fits(box: Box, cols: number, rows: number): boolean {
  return whole(box.x) && whole(box.y) && whole(box.w) && whole(box.h) && box.x >= 0 && box.y >= 0 && box.w >= 1 && box.h >= 1 && box.x + box.w <= cols && box.y + box.h <= rows;
}

/** Whether two boxes share any grid box. */
export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** The spot (a direct child of the room) that a place is, or is inside. Null when it is not in the room's spots. */
export function spotOf(rows: { id: number; parent_id: number | null }[], room: number, place: number | null): number | null {
  const byId = new Map(rows.map((r) => [r.id, r]));
  let at = place;
  for (let steps = 0; at !== null && steps < 20; steps += 1) {
    const row = byId.get(at);
    if (!row) return null;
    if (row.parent_id === room) return row.id;
    at = row.parent_id;
  }
  return null;
}

/** Every place inside this one, and the place itself. */
function withInside(rows: { id: number; parent_id: number | null }[], id: number): Set<number> {
  const inside = new Set<number>([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const row of rows) if (row.parent_id !== null && inside.has(row.parent_id) && !inside.has(row.id)) { inside.add(row.id); grew = true; }
  }
  return inside;
}

export function roomMap(db: Db, owner: number, clock: Clock = () => new Date()) {
  const rowsOf = () => db.all<Row>('SELECT id, parent_id, name, note, map_cols, map_rows, map_x, map_y, map_w, map_h FROM places WHERE owner_id = ?', [owner]);

  async function roomRow(id: number): Promise<Row> {
    const row = (await rowsOf()).find((r) => r.id === id);
    if (!row) throw new Problem(404, "That place isn't here anymore. It may have been deleted.");
    return row;
  }

  /** The boxes of the spots that are really on the room's map: inside the grid and not on top of an earlier one. */
  function placed(room: Row, spots: Row[]): Map<number, Box> {
    const out = new Map<number, Box>();
    if (room.map_cols === null || room.map_rows === null) return out;
    for (const s of [...spots].sort((a, b) => a.id - b.id)) {
      if (s.map_x === null || s.map_y === null || s.map_w === null || s.map_h === null) continue;
      const box = { x: s.map_x, y: s.map_y, w: s.map_w, h: s.map_h };
      if (!fits(box, room.map_cols, room.map_rows)) continue;
      if ([...out.values()].some((other) => overlaps(box, other))) continue;
      out.set(s.id, box);
    }
    return out;
  }

  async function view(id: number): Promise<RoomMap> {
    const rows = await rowsOf();
    const room = rows.find((r) => r.id === id);
    if (!room) throw new Problem(404, "That place isn't here anymore. It may have been deleted.");
    const paths = placePaths(rows);
    const spots = rows.filter((r) => r.parent_id === id);
    const boxes = placed(room, spots);
    const things = new Map<number, number>();
    for (const r of await db.all<{ place_id: number; n: number }>(
      `SELECT i.place_id, COUNT(*) AS n FROM items i JOIN kinds k ON k.id = i.kind_id
       WHERE i.owner_id = ? AND i.place_id IS NOT NULL AND i.gone_on IS NULL AND k.guard IS NULL GROUP BY i.place_id`, [owner])) {
      const spot = spotOf(rows, id, r.place_id);
      if (spot !== null) things.set(spot, (things.get(spot) ?? 0) + r.n);
    }
    const notes = new Map<number, number>();
    for (const r of await db.all<{ place_id: number; n: number }>('SELECT place_id, COUNT(*) AS n FROM manual_entries WHERE owner_id = ? AND place_id IS NOT NULL GROUP BY place_id', [owner])) {
      const spot = spotOf(rows, id, r.place_id);
      if (spot !== null) notes.set(spot, (notes.get(spot) ?? 0) + r.n);
    }
    const mapped = (s: Row): MapSpot => ({ id: s.id, name: s.name, path: paths.get(s.id)!, box: boxes.get(s.id) ?? null, things: things.get(s.id) ?? 0, notes: notes.get(s.id) ?? 0 });
    const byName = (a: Row, b: Row) => a.name.localeCompare(b.name) || a.id - b.id;
    return {
      room: { id, name: room.name, path: paths.get(id)! },
      grid: room.map_cols !== null && room.map_rows !== null ? { cols: room.map_cols, rows: room.map_rows } : null,
      spots: [...spots.filter((s) => boxes.has(s.id)).sort(byName), ...spots.filter((s) => !boxes.has(s.id)).sort(byName)].map(mapped),
    };
  }

  return {
    get: view,

    /** Make the map, or change its size. A smaller grid is refused while a spot would fall off it. */
    async setGrid(id: number, cols: number, rows: number): Promise<RoomMap> {
      if (!(whole(cols) && whole(rows) && cols >= 1 && rows >= 1 && cols <= MAX_ACROSS && rows <= MAX_DOWN)) {
        throw new Problem(400, `A map is 1 to ${MAX_ACROSS} boxes across and 1 to ${MAX_DOWN} down`);
      }
      const all = await rowsOf();
      const room = all.find((r) => r.id === id);
      if (!room) throw new Problem(404, "That place isn't here anymore. It may have been deleted.");
      for (const s of placed(room, all.filter((r) => r.parent_id === id))) {
        const [spotId, box] = s;
        if (!fits(box, cols, rows)) throw new Problem(409, `${all.find((r) => r.id === spotId)!.name} would be cut off. Move it first, or make the map bigger.`);
      }
      await db.run('UPDATE places SET map_cols = ?, map_rows = ? WHERE id = ?', [cols, rows, id]);
      return view(id);
    },

    /** Take the map away. The spots stay as places; they are just not on a map. */
    async removeGrid(id: number): Promise<RoomMap> {
      await roomRow(id);
      await db.run('UPDATE places SET map_cols = NULL, map_rows = NULL WHERE id = ?', [id]);
      await db.run('UPDATE places SET map_x = NULL, map_y = NULL, map_w = NULL, map_h = NULL WHERE parent_id = ? AND owner_id = ?', [id, owner]);
      return view(id);
    },

    /** Put a spot on the map, or move or resize it. */
    async placeSpot(id: number, spot: number, box: Box): Promise<RoomMap> {
      const all = await rowsOf();
      const room = all.find((r) => r.id === id);
      if (!room) throw new Problem(404, "That place isn't here anymore. It may have been deleted.");
      if (room.map_cols === null || room.map_rows === null) throw new Problem(409, 'Make the map first');
      const row = all.find((r) => r.id === spot && r.parent_id === id);
      if (!row) throw new Problem(404, "That spot isn't in this room");
      if (!fits(box, room.map_cols, room.map_rows)) throw new Problem(400, 'That does not fit on the map');
      for (const [otherId, other] of placed(room, all.filter((r) => r.parent_id === id))) {
        if (otherId !== spot && overlaps(box, other)) throw new Problem(409, `${all.find((r) => r.id === otherId)!.name} is already there`);
      }
      await db.run('UPDATE places SET map_x = ?, map_y = ?, map_w = ?, map_h = ? WHERE id = ?', [box.x, box.y, box.w, box.h, spot]);
      return view(id);
    },

    /** Take a spot off the map. It stays a place. */
    async clearSpot(id: number, spot: number): Promise<RoomMap> {
      const all = await rowsOf();
      if (!all.some((r) => r.id === spot && r.parent_id === id)) throw new Problem(404, "That spot isn't in this room");
      await db.run('UPDATE places SET map_x = NULL, map_y = NULL, map_w = NULL, map_h = NULL WHERE id = ?', [spot]);
      return view(id);
    },

    /** What is kept in a spot and the places inside it, and the House Manual notes about any of them. */
    async spotContents(id: number, spot: number): Promise<SpotContents> {
      const rows = await rowsOf();
      if (!rows.some((r) => r.id === spot && r.parent_id === id)) throw new Problem(404, "That spot isn't in this room");
      const paths = placePaths(rows);
      const inside = withInside(rows, spot);
      const things = (await inventory(db, owner, clock).listItems({ place_id: spot })).map((i: Item) => ({ id: i.id, name: i.name, kind: i.kind, icon: i.icon, amount: i.amount, place: i.place }));
      const notes = (await db.all<{ id: number; title: string; body: string | null; phone: string | null; place_id: number; private: number }>(
        'SELECT id, title, body, phone, place_id, private FROM manual_entries WHERE owner_id = ? AND place_id IS NOT NULL ORDER BY sort_order, id', [owner]))
        .filter((e) => inside.has(e.place_id))
        .map((e) => ({ id: e.id, title: e.title, body: e.body, phone: e.phone, private: e.private === 1, place: paths.get(e.place_id) ?? null }));
      const row = rows.find((r) => r.id === spot)!;
      return { spot: { id: spot, name: row.name, path: paths.get(spot)! }, things, notes };
    },

    /** The spots of this room that hold something matching these words (by name, note or fields, as the Things search does). */
    async find(id: number, words: string, withTitles = true): Promise<{ spots: number[]; things: { id: number; name: string; spot: number }[] }> {
      const rows = await rowsOf();
      if (!rows.some((r) => r.id === id)) throw new Problem(404, "That place isn't here anymore. It may have been deleted.");
      if (!words.trim()) return { spots: [], things: [] };
      const found: { id: number; name: string; spot: number }[] = [];
      for (const item of await inventory(db, owner, clock).listItems({ q: words })) {
        const spot = spotOf(rows, id, item.place_id);
        if (spot !== null) found.push({ id: item.id, name: item.name, spot });
      }
      // Titles in the Collection with a copy kept in a spot of this room light it too (this part is for adults only).
      if (withTitles) for (const copy of await db.all<{ id: number; title: string; place_id: number }>(
        `SELECT c.id, m.title, c.place_id FROM media_copies c JOIN media m ON m.id = c.media_id
         WHERE m.owner_id = ? AND m.listed_only = 0 AND c.place_id IS NOT NULL
           AND instr(lower(m.title || ' ' || COALESCE(m.creator, '') || ' ' || c.format), ?) > 0 ORDER BY m.title COLLATE NOCASE, c.id`, [owner, words.trim().toLowerCase()])) {
        const spot = spotOf(rows, id, copy.place_id);
        if (spot !== null) found.push({ id: -copy.id, name: copy.title, spot });
      }
      return { spots: [...new Set(found.map((f) => f.spot))], things: found };
    },

    /** Every room that has a map, for the links in the House Manual. */
    async list(): Promise<{ id: number; name: string; path: string; cols: number; rows: number }[]> {
      const rows = await rowsOf();
      const paths = placePaths(rows);
      return rows.filter((r) => r.map_cols !== null && r.map_rows !== null)
        .map((r) => ({ id: r.id, name: r.name, path: paths.get(r.id)!, cols: r.map_cols!, rows: r.map_rows! }))
        .sort((a, b) => a.path.localeCompare(b.path));
    },
  };
}

export type RoomMapStore = ReturnType<typeof roomMap>;
