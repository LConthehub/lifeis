/**
 * The owner's manual of a thing: finding one from its make and model, and keeping the link to the one picked.
 *
 * Finding it asks an outside service, off until the person turns it on (lookups.ts says what is sent, and sends it).
 * Nothing is asked by itself: only the words the person sees in the box, when they tap Search. What comes back is a
 * list to choose from. The one picked is kept as the Internet Archive's name for it and its title; no file is fetched.
 *
 * Guns and ammunition are never looked for, whatever the page asks. This is not the House Manual (manual.ts), and a
 * manual the person added as a photo or PDF is one of the thing's papers (inventory.ts), which nothing here touches.
 */
import type { Fetcher } from './connections.ts';
import type { Db } from './db.ts';
import { lookups, manualId, manualLink, type FilmTools, type ManualMatches } from './lookups.ts';
import { Problem } from './problem.ts';
import { clean, labelKey, stamp, type Clock } from './small.ts';

export type KeptManual = { id: string; title: string; url: string };
export type ThingManual = {
  /** Whether to offer finding one: it has a model, and is not a gun or ammunition. */
  offered: boolean;
  /** The make and model, as the box starts out. Empty when no model is written down. */
  words: string;
  kept: KeptManual | null;
};

const MAKE = ['make', 'maker', 'brand', 'manufacturer'];
const MODEL = ['model', 'model number'];
const NEVER = 'Life Is never looks up guns or ammunition.';

export function thingManual(db: Db, owner: number, clock: Clock = () => new Date(), fetcher?: Fetcher, tools: FilmTools = {}) {
  const row = async (itemId: number) => {
    const found = await db.get<{ model: string | null; guard: string | null }>(
      'SELECT i.model, k.guard FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.id = ? AND i.owner_id = ?', [itemId, owner]);
    if (!found) throw new Problem(404, "That thing isn't here anymore. It may have been deleted.");
    return found;
  };
  /** The same, for looking or keeping: refused for a gun or ammunition. */
  const allowed = async (itemId: number) => { if ((await row(itemId)).guard) throw new Problem(400, NEVER); };

  /** The make and model written down: in its records, in its kind's own details (Maker, Brand, Model) or in the person's own fields. */
  async function makeAndModel(itemId: number, recorded: string | null): Promise<string> {
    const said = await db.all<{ name: string; value: string }>(
      `SELECT f.name, v.value FROM item_values v JOIN kind_fields f ON f.id = v.field_id WHERE v.item_id = ? AND f.type = 'text'
       UNION ALL SELECT name, value FROM item_fields WHERE item_id = ?`, [itemId, itemId]);
    const of = (names: string[]) => clean(said.find((f) => names.includes(labelKey(f.name)) && f.value.trim())?.value.replace(/\s+/g, ' '), 120);
    const model = clean(recorded?.replace(/\s+/g, ' '), 120) ?? of(MODEL);
    if (!model) return '';
    const make = of(MAKE);
    // "Whirlpool WTW5000DW" typed as the model already says who made it.
    return clean(make && !labelKey(model).includes(labelKey(make)) ? `${make} ${model}` : model, 120) ?? '';
  }

  async function get(itemId: number): Promise<ThingManual> {
    const item = await row(itemId);
    if (item.guard) return { offered: false, words: '', kept: null };
    const words = await makeAndModel(itemId, item.model);
    const kept = await db.get<{ archive_id: string; title: string }>('SELECT archive_id, title FROM item_manuals WHERE item_id = ?', [itemId]);
    const id = manualId(kept?.archive_id);
    return { offered: words !== '', words, kept: kept && id ? { id, title: kept.title, url: manualLink(id) } : null };
  }

  return {
    get,

    /** Look for manuals with these words. Refused while the switch is off, and for a gun or ammunition. */
    async find(itemId: number, words: string): Promise<ManualMatches> {
      await allowed(itemId);
      return lookups(db, owner, clock, fetcher, tools).findManuals(words);
    },

    /** Keep the one picked, in place of the one kept before. Nothing is asked of the outside. */
    async keep(itemId: number, input: { id: string; title: string }): Promise<ThingManual> {
      await allowed(itemId);
      const id = manualId(input.id);
      const title = clean(input.title, 300);
      if (!id || !title) throw new Problem(400, "That isn't a manual from the list. Search again and pick one.");
      await db.run('INSERT INTO item_manuals (item_id, archive_id, title, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(item_id) DO UPDATE SET archive_id = excluded.archive_id, title = excluded.title, created_at = excluded.created_at',
        [itemId, id, title, stamp(clock())]);
      return get(itemId);
    },

    /** Take the link off. The thing and its papers stay. */
    async remove(itemId: number): Promise<ThingManual> {
      await row(itemId);
      await db.run('DELETE FROM item_manuals WHERE item_id = ?', [itemId]);
      return get(itemId);
    },
  };
}
