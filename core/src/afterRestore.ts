/**
 * What a restore on a Life Is the person hosts must not bring back from a backup file.
 *
 * A file holds the ways in that were live on the day it was made. Some of them have been ended since, on purpose, and
 * some may have leaked. So after a restore, a key, connection, webhook, shared link or passkey from the file works only
 * if the very same one (same secret hash, token or credential) was live here just before. Everything else is switched
 * off (or removed, for links and passkeys) and has to be made again. On a brand-new Life Is nothing was live, so all of
 * them are off. Records are never touched.
 *
 * `snapshotAccess` is taken before the restore replaces anything; `endStaleAccess` runs inside the same all-or-nothing step.
 */
import type { Queries } from './db.ts';

export type LiveAccess = { apiKeys: Set<string>; personalKeys: Set<string>; refresh: Set<string>; access: Set<string>; webhooks: Set<string>; feeds: Set<string>; manuals: Set<string>; busy: Set<string>; passkeys: Set<string> };

const column = async (tx: Queries, sql: string): Promise<Set<string>> => new Set((await tx.all<{ v: string | null }>(sql)).map((r) => r.v).filter((v): v is string => typeof v === 'string' && v !== ''));

export async function snapshotAccess(tx: Queries): Promise<LiveAccess> {
  return {
    apiKeys: await column(tx, 'SELECT key_hash AS v FROM api_keys WHERE is_on = 1'),
    personalKeys: await column(tx, 'SELECT key_hash AS v FROM personal_keys WHERE is_on = 1'),
    refresh: await column(tx, 'SELECT refresh_hash AS v FROM ai_connections WHERE ended_at IS NULL'),
    access: await column(tx, 'SELECT access_hash AS v FROM ai_connections WHERE ended_at IS NULL'),
    webhooks: await column(tx, 'SELECT secret AS v FROM webhooks WHERE is_on = 1'),
    feeds: await column(tx, 'SELECT token AS v FROM calendar_feeds'),
    manuals: await column(tx, 'SELECT token AS v FROM manual_shares'),
    busy: await column(tx, 'SELECT token AS v FROM busy_shares'),
    passkeys: await column(tx, 'SELECT credential_id AS v FROM passkeys'),
  };
}

/** Switches off or removes what came from the file and was not live here before. Answers how many were ended. */
export async function endStaleAccess(tx: Queries, live: LiveAccess, at: string): Promise<number> {
  let ended = 0;
  for (const k of await tx.all<{ id: number; key_hash: string }>('SELECT id, key_hash FROM api_keys WHERE is_on = 1')) {
    if (!live.apiKeys.has(k.key_hash)) { await tx.run('UPDATE api_keys SET is_on = 0 WHERE id = ?', [k.id]); ended += 1; }
  }
  for (const k of await tx.all<{ id: number; key_hash: string }>('SELECT id, key_hash FROM personal_keys WHERE is_on = 1')) {
    if (!live.personalKeys.has(k.key_hash)) { await tx.run('UPDATE personal_keys SET is_on = 0 WHERE id = ?', [k.id]); ended += 1; }
  }
  for (const c of await tx.all<{ id: number; refresh_hash: string | null; access_hash: string | null }>('SELECT id, refresh_hash, access_hash FROM ai_connections WHERE ended_at IS NULL')) {
    const same = (c.refresh_hash !== null && live.refresh.has(c.refresh_hash)) || (c.access_hash !== null && live.access.has(c.access_hash));
    if (same) continue;
    await tx.run(
      `UPDATE ai_connections SET ended_at = ?, code_hash = NULL, code_challenge = NULL, code_redirect = NULL, code_expires_at = NULL,
         access_hash = NULL, access_expires_at = NULL, refresh_hash = NULL, old_refresh_hash = NULL, old_refresh_until = NULL WHERE id = ?`, [at, c.id]);
    ended += 1;
  }
  for (const w of await tx.all<{ id: number; secret: string }>('SELECT id, secret FROM webhooks WHERE is_on = 1')) {
    if (!live.webhooks.has(w.secret)) { await tx.run('UPDATE webhooks SET is_on = 0 WHERE id = ?', [w.id]); ended += 1; }
  }
  for (const [table, held] of [['calendar_feeds', live.feeds], ['manual_shares', live.manuals], ['busy_shares', live.busy]] as const) {
    for (const r of await tx.all<{ owner_id: number; token: string }>(`SELECT owner_id, token FROM ${table}`)) {
      if (!held.has(r.token)) { await tx.run(`DELETE FROM ${table} WHERE owner_id = ?`, [r.owner_id]); ended += 1; }
    }
  }
  for (const p of await tx.all<{ id: number; credential_id: string }>('SELECT id, credential_id FROM passkeys')) {
    if (!live.passkeys.has(p.credential_id)) { await tx.run('DELETE FROM passkeys WHERE id = ?', [p.id]); ended += 1; }
  }
  return ended;
}
