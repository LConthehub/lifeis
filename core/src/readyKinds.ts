/**
 * Making a person's kind from a ready-made one (catalog.ts), the first time they use it. Used by Things (inventory.ts),
 * HomeBox (homebox.ts) and nothing else: a kind is never made ahead of time.
 */
import type { Queries } from './db.ts';
import type { ReadyKind } from './catalog.ts';
import { clean, labelKey } from './small.ts';
import * as units from './units.ts';

/**
 * The person's kind for a ready-made kind: the one that has its key, or else the one with its name (left exactly as it is,
 * and only given the key if it had none), or else a new one with the ready-made fields. Safe to call again.
 */
export async function makeReadyKind(q: Queries, owner: number, ready: ReadyKind, at: string): Promise<{ id: number; made: boolean }> {
  const found = await q.get<{ id: number; ready: string | null }>(
    'SELECT id, ready FROM kinds WHERE owner_id = ? AND (ready = ? OR key = ?) ORDER BY (ready = ?) DESC, id LIMIT 1', [owner, ready.key, labelKey(ready.name), ready.key]);
  if (found) {
    if (found.ready === null) await q.run('UPDATE kinds SET ready = ? WHERE id = ?', [ready.key, found.id]);
    return { id: found.id, made: false };
  }
  const made = await q.run('INSERT INTO kinds (owner_id, name, key, icon, unit, activity, guard, ready, safe_for, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [owner, ready.name, labelKey(ready.name), ready.icon, units.canonical(clean(ready.unit, 20)), ready.activity, ready.guard, ready.key, ready.safe_for ? 1 : 0, at]);
  for (const [order, f] of ready.fields.entries()) {
    await q.run('INSERT INTO kind_fields (kind_id, name, key, type, unit, choices, sort_order, shown_for) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [made.lastId, f.name, labelKey(f.name), f.type, f.type === 'number' ? clean(f.unit, 20) : null,
        f.type === 'choice' && f.choices?.length ? JSON.stringify(f.choices) : null, order, f.shown_for ? JSON.stringify(f.shown_for) : null]);
  }
  return { id: made.lastId, made: true };
}
