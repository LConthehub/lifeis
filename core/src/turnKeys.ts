/**
 * Whose turn it is on a chore that takes turns. In a file of its own, as upkeep.ts, household.ts and turnOff.ts all read it:
 * household.ts must not load upkeep.ts, which loads household.ts.
 *
 * The rule: a turn belongs to a person until the chore is done. Days passing never move it.
 *
 * What is kept (migrations 146 and 150):
 *  - upkeep_jobs.turns: the people, in order. Someone who has left stays in it (they may be brought back) and is stepped over.
 *  - upkeep_jobs.assigned_member / assigned_to: whose turn it is now.
 *  - upkeep_jobs.turn_from: the day the turn was given to them by anything but a Done. A day logged from before it moves nothing.
 *  - upkeep_done.turn_of: whose turn that time finished, so Undo gives it back to exactly them. NULL: it moved no turn (someone
 *    had done it that day or later already). '': it was before the turns were set up, or set by hand, and is settled.
 */
import type { Queries } from './db.ts';

/** The people a chore takes turns between, from what is kept ("m3", "u5"); anything else in it is left out. */
export function turnKeys(kept: string | null | undefined): string[] {
  if (!kept) return [];
  try {
    const list: unknown = JSON.parse(kept);
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string' && /^[mu]\d+$/.test(k)) : [];
  } catch { return []; }
}

/** Whose turn it is now, as a key: the household member it is given to, or else the sign-in. */
export const turnNow = (row: { assigned_member: number | null; assigned_to: number | null }): string | null =>
  row.assigned_member !== null ? `m${row.assigned_member}` : row.assigned_to !== null ? `u${row.assigned_to}` : null;

/**
 * Who comes after someone in the turns, stepping over anyone not in `here`. When the turn is nobody's (the database clears it
 * when the person is deleted), it goes on from the first one who is gone. Null when nobody is left.
 */
export function turnAfter(keys: string[], now: string | null, here: ReadonlySet<string> = new Set(keys)): string | null {
  const at = now === null ? keys.findIndex((k) => !here.has(k)) : keys.indexOf(now);
  for (let step = 1; step <= keys.length; step += 1) {
    const key = keys[(at + step) % keys.length]!;
    if (here.has(key)) return key;
  }
  return null;
}

/** Whose turn it really is: the person kept, while they are here, or else whoever comes after them. */
export const turnHolder = (keys: string[], now: string | null, here: ReadonlySet<string>): string | null =>
  now !== null && keys.includes(now) && here.has(now) ? now : turnAfter(keys, now, here);

/** SQL: a sign-in (alias `u`) that can still take a turn on the day given to its one `?`: not turned off, and not past its last day. */
export const CAN_TAKE_TURNS = '(u.turned_off_at IS NULL AND (u.ends_on IS NULL OR u.ends_on >= ?))';

/** Those of these people who are still in the household. */
export async function turnsHere(q: Queries, keys: string[], today: string): Promise<Set<string>> {
  const out = new Set<string>();
  for (const key of new Set(keys)) {
    const id = Number(key.slice(1));
    const found = key.startsWith('m') ? await q.get('SELECT id FROM household_members WHERE id = ?', [id])
      : await q.get(`SELECT u.id FROM users u WHERE u.id = ? AND ${CAN_TAKE_TURNS}`, [id, today]);
    if (found) out.add(key);
  }
  return out;
}

/** Gives a chore to the person a key names: a household member ("m3") or a sign-in ("u5"). */
export async function giveTurn(q: Queries, jobId: number, key: string): Promise<void> {
  const id = Number(key.slice(1));
  await q.run('UPDATE upkeep_jobs SET assigned_member = ?, assigned_to = ? WHERE id = ?', key.startsWith('m') ? [id, null, jobId] : [null, id, jobId]);
}

/** Someone is leaving (deleted, or turned off): each chore that is their turn passes to whoever comes after them. Asked before they are gone. */
export async function leaveTurns(q: Queries, key: string, today: string): Promise<void> {
  const mine = key.startsWith('m') ? 'assigned_member = ?' : 'assigned_member IS NULL AND assigned_to = ?';
  for (const job of await q.all<{ id: number; turns: string }>(`SELECT id, turns FROM upkeep_jobs WHERE turns IS NOT NULL AND ${mine}`, [Number(key.slice(1))])) {
    const keys = turnKeys(job.turns);
    const here = await turnsHere(q, keys, today);
    here.delete(key);
    const next = keys.includes(key) ? turnAfter(keys, key, here) : null;
    if (!next) continue;
    await giveTurn(q, job.id, next);
    await q.run('UPDATE upkeep_jobs SET turn_from = ? WHERE id = ?', [today, job.id]);
  }
}
