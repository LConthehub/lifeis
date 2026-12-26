/**
 * Turning an adult off, and back on (an admin does it, for someone else).
 *
 * When someone leaves the household, everything that lets them in must stop at once, without deleting what they
 * added. Turning an adult off ends: their sessions, API keys, voice keys, AI connections, webhooks, passkeys,
 * single sign-on link, and the links they shared (calendar feed, house manual, busy times). Their records (things,
 * lists, medicines, events and the rest) stay where they are, and the kitchen and calendar stay shared.
 *
 * Turning them back on only lets them sign in again with their password. Nothing that was ended comes back: the old
 * sign-ins, keys, connections, webhooks and links stay ended, and they make new ones.
 *
 * Every place that accepts a token or key also asks `turned_off_at` (see `stillOn`), so one that was missed here is
 * still refused there.
 *
 * Nobody turns off themselves, a person who is not an admin does nothing, and the last admin who is on cannot be turned off.
 */
import { atomic, type Db, type Queries } from './db.ts';
import { shown } from './displayName.ts';
import { Problem } from './problem.ts';
import { todayOf } from './small.ts';
import { leaveTurns } from './turnKeys.ts';

type Clock = () => Date;
const stamp = (at: Date) => at.toISOString().slice(0, 19) + '+00:00';

/** Part of a WHERE clause: the user (column) has not been turned off. */
export const stillOn = (column: string): string => `${column} IS NULL`;

/** Whether this user is turned off. */
export async function isTurnedOff(db: Db, userId: number): Promise<boolean> {
  const row = await db.get<{ turned_off_at: string | null }>('SELECT turned_off_at FROM users WHERE id = ?', [userId]);
  return Boolean(row?.turned_off_at);
}

/** `change_passwords`: the kid, helper and family screen sign-ins this adult made. They are not ended, so the admin should change those passwords. */
export async function turnOffAdult(db: Db, by: number, who: number, clock: Clock = () => new Date()): Promise<{ change_passwords: string[] }> {
  return atomic(db, async (tx) => {
    const admin = await tx.get<{ is_admin: number }>('SELECT is_admin FROM users WHERE id = ? AND turned_off_at IS NULL', [by]);
    if (!admin || admin.is_admin !== 1) throw new Problem(403, 'Only the admin can turn someone off.');
    if (by === who) throw new Problem(400, "You can't turn yourself off. Ask another admin, or leave things as they are.");
    const target = await tx.get<{ id: number; kind: string; is_admin: number; turned_off_at: string | null }>('SELECT id, kind, is_admin, turned_off_at FROM users WHERE id = ?', [who]);
    if (!target || target.kind !== 'adult') throw new Problem(404, 'That adult was not found.');
    if (target.turned_off_at) return { change_passwords: [] };
    if (target.is_admin === 1) {
      const others = await tx.get<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND turned_off_at IS NULL AND id != ?', [who]);
      if (!others || others.n < 1) throw new Problem(400, "That is the last admin. Make someone else an admin first, or leave things as they are.");
    }
    // A chore that is their turn passes to whoever comes after them. They keep their place in the order for if they come back.
    await leaveTurns(tx, `u${who}`, todayOf(clock));
    await endWaysIn(tx, who, stamp(clock()));
    const made = await tx.all<{ name: string }>(`SELECT ${shown('u')} AS name FROM users u WHERE u.made_by = ? AND u.kind IN ('kid', 'helper', 'family') ORDER BY u.id`, [who]);
    return { change_passwords: made.map((m) => m.name) };
  });
}

/** Marks someone turned off (keeping `at` as when) and ends every way in they had. Their records are not touched. */
export async function endWaysIn(tx: Queries, who: number, at: string): Promise<void> {
  await tx.run('UPDATE users SET turned_off_at = ? WHERE id = ?', [at, who]);
  await tx.run('DELETE FROM sessions WHERE user_id = ?', [who]);
  // A family screen shows its maker's things, so it goes dark with them (familyScreen.ts refuses it until they are back on).
  await tx.run("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE made_by = ? AND kind = 'family')", [who]);
  // Their own keys, and the keys they made for a kid (the kid's sign-in is not ended, but nothing they made keeps a way in).
  await tx.run('UPDATE api_keys SET is_on = 0 WHERE owner_id = ? OR made_by = ?', [who, who]);
  await tx.run('DELETE FROM push_subscriptions WHERE user_id = ?', [who]);
  await tx.run('UPDATE personal_keys SET is_on = 0 WHERE owner_id = ?', [who]);
  await tx.run(
    `UPDATE ai_connections SET ended_at = COALESCE(ended_at, ?), code_hash = NULL, code_challenge = NULL, code_redirect = NULL, code_expires_at = NULL,
       access_hash = NULL, access_expires_at = NULL, refresh_hash = NULL, old_refresh_hash = NULL, old_refresh_until = NULL WHERE owner_id = ?`, [at, who]);
  await tx.run('UPDATE webhooks SET is_on = 0 WHERE owner_id = ?', [who]);
  await tx.run('DELETE FROM passkeys WHERE user_id = ?', [who]);
  await tx.run('DELETE FROM calendar_feeds WHERE owner_id = ?', [who]);
  await tx.run('DELETE FROM manual_shares WHERE owner_id = ?', [who]);
  await tx.run('DELETE FROM busy_shares WHERE owner_id = ?', [who]);
}

/** Lets them sign in again with their password. Old sign-ins, keys, connections, webhooks and links stay ended. */
export async function turnOnAdult(db: Db, by: number, who: number): Promise<void> {
  const admin = await db.get<{ is_admin: number }>('SELECT is_admin FROM users WHERE id = ? AND turned_off_at IS NULL', [by]);
  if (!admin || admin.is_admin !== 1) throw new Problem(403, 'Only the admin can turn someone back on.');
  const done = await db.run("UPDATE users SET turned_off_at = NULL WHERE id = ? AND kind = 'adult'", [who]);
  if (done.changes === 0) throw new Problem(404, 'That adult was not found.');
  // The provider link was kept while they were off, so nobody new could take their place. Now it goes: they link again, with care.
  await db.run("DELETE FROM user_settings WHERE user_id = ? AND key = 'sso_link'", [who]);
}
