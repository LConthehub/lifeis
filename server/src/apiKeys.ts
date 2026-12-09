/**
 * API keys: a key a person makes for their own scripts and tools (a hosted Life Is only, not the phone app).
 *
 * - Handled like a personal key (personalKeys.ts): random, shown once, never kept. Only its SHA-256 hash is, and its
 *   last four letters so keys can be told apart. Wrong keys are counted per address and slowed down like wrong passwords.
 * - A key reaches only the parts its owner checked, each to read or to change, and acts as that person: it sees and
 *   changes only what they could. An address in no part (money, mail, health, measures, guns, gifts, settings,
 *   sign-in, keys, the trash) is refused, whatever the key.
 * - Deleting through a key goes to the owner's trash, as any delete does.
 * - A turned-off, deleted or unused-for-a-year key gets the same answer as a wrong one. 60 requests a minute per key.
 */
import { createHash, randomBytes } from 'node:crypto';
import { areaOf, AREA_STARTS, HOOK_AREAS, type Db, type HookArea } from '../../core/src/index.ts';
import { addDays, dayNumber, todayOf } from '../../core/src/small.ts';
import type { Clock } from './auth.ts';
import { Refusal } from './http.ts';
import { keyThrottle } from './personalKeys.ts';

export const API_KEY_PREFIX = 'lip_';
const FORMAT = /^lip_[A-Za-z0-9_-]{43}$/;
export const MOST_API_KEYS = 10;
const MAX_NAME = 60;
const PER_MINUTE = 60;
const UNUSED_DAYS = 365;
export const API_REFUSED = "That key isn't working.";

export type Grant = 'read' | 'change';
export type Grants = Partial<Record<HookArea, Grant>>;
export type ApiKeyInfo = { id: number; name: string; hint: string; grants: Grants; on: boolean; created_at: string; last_used_on: string | null; stops_on: string };
type Row = { id: number; name: string; hint: string; grants: string; is_on: number; created_at: string; last_used_on: string | null };

const hashOf = (key: string) => createHash('sha256').update(key, 'utf8').digest('hex');
const stopsOn = (row: { created_at: string; last_used_on: string | null }) => addDays(row.last_used_on ?? row.created_at.slice(0, 10), UNUSED_DAYS);
const AREA_IDS = new Set<string>(HOOK_AREAS.map((a) => a.id));

/** Only known parts, each 'read' or 'change', in the order Settings shows them. A bad one is a 400, never quietly dropped. */
function grantsFrom(input: unknown): Grants {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Refusal(400, 'Choose what the key may reach');
  const out: Grants = {};
  for (const [area, grant] of Object.entries(input as Record<string, unknown>)) {
    if (!AREA_IDS.has(area)) throw new Refusal(400, "A key can't reach that part");
    if (grant !== 'read' && grant !== 'change') throw new Refusal(400, 'Each part is to read or to change');
    out[area as HookArea] = grant;
  }
  if (Object.keys(out).length === 0) throw new Refusal(400, 'Choose what the key may reach');
  return Object.fromEntries(HOOK_AREAS.filter((a) => out[a.id]).map((a) => [a.id, out[a.id]])) as Grants;
}
const parsed = (text: string): Grants => { try { return grantsFrom(JSON.parse(text)); } catch { return {}; } };

const describe = (row: Row): ApiKeyInfo => ({ id: row.id, name: row.name, hint: row.hint, grants: parsed(row.grants), on: row.is_on === 1, created_at: row.created_at, last_used_on: row.last_used_on, stops_on: stopsOn(row) });
const COLUMNS = 'id, name, hint, grants, is_on, created_at, last_used_on';

/** What Settings needs: this person's keys, the parts, and where each part's addresses start. */
export async function listApiKeys(db: Db, owner: number) {
  const keys = (await db.all<Row>(`SELECT ${COLUMNS} FROM api_keys WHERE owner_id = ? ORDER BY id`, [owner])).map(describe);
  return { keys, areas: HOOK_AREAS.map((a) => ({ ...a, starts: AREA_STARTS.find((s) => s.id === a.id)!.starts })) };
}

/** Makes a key. The key itself is in the answer once and nowhere else. */
export async function makeApiKey(db: Db, owner: number, input: { name: string; grants: unknown }, clock: Clock): Promise<{ key: string; info: ApiKeyInfo }> {
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (!name) throw new Refusal(400, 'Give the key a name, like "Kitchen script"');
  if (name.length > MAX_NAME) throw new Refusal(400, `A key's name is at most ${MAX_NAME} letters`);
  const grants = grantsFrom(input.grants);
  if ((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM api_keys WHERE owner_id = ?', [owner]))!.n >= MOST_API_KEYS) {
    throw new Refusal(400, `That's ${MOST_API_KEYS} keys. Delete one you don't use first.`);
  }
  const key = API_KEY_PREFIX + randomBytes(32).toString('base64url');
  const made = await db.run('INSERT INTO api_keys (owner_id, name, key_hash, hint, grants, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [owner, name, hashOf(key), key.slice(-4), JSON.stringify(grants), clock().toISOString().slice(0, 19) + '+00:00']);
  return { key, info: describe((await db.get<Row>(`SELECT ${COLUMNS} FROM api_keys WHERE id = ?`, [made.lastId]))!) };
}

/** Turns a key on or off, or changes what it reaches. */
export async function changeApiKey(db: Db, owner: number, id: number, input: { on?: boolean; grants?: unknown }): Promise<ApiKeyInfo> {
  const there = await db.get<Row>(`SELECT ${COLUMNS} FROM api_keys WHERE id = ? AND owner_id = ?`, [id, owner]);
  if (!there) throw new Refusal(404, "That key isn't here anymore. It may have been deleted.");
  const grants = input.grants === undefined ? there.grants : JSON.stringify(grantsFrom(input.grants));
  const on = input.on === undefined ? there.is_on : input.on ? 1 : 0;
  await db.run('UPDATE api_keys SET grants = ?, is_on = ? WHERE id = ?', [grants, on, id]);
  return describe((await db.get<Row>(`SELECT ${COLUMNS} FROM api_keys WHERE id = ?`, [id]))!);
}

export async function deleteApiKey(db: Db, owner: number, id: number): Promise<void> {
  const done = await db.run('DELETE FROM api_keys WHERE id = ? AND owner_id = ?', [id, owner]);
  if (!done.changes) throw new Refusal(404, "That key isn't here anymore. It may have been deleted.");
}

// ---------- using one ----------

const recent = new Map<string, number[]>();
const SAFE = new Set(['GET', 'HEAD']);

/** True when the request carries an API key (as opposed to a voice key or an AI app's token). */
export const isApiKey = (key: string | undefined) => Boolean(key?.startsWith(API_KEY_PREFIX));

/**
 * Who an API key is, if it is good, on, and allowed this address. A key that isn't working is the same answer
 * whatever the reason, and a wrong one is counted against the address. An address outside the key's parts is a 403
 * (the key is good, so saying so gives nothing away).
 */
export async function useApiKey(db: Db, key: string | undefined, method: string, path: string, ip: string, clock: Clock): Promise<{ id: number; owner: number }> {
  const wait = await keyThrottle.secondsLocked(db, ip, clock);
  if (wait) throw new Refusal(429, `Too many wrong keys. Try again in ${wait} seconds.`);
  const hash = key && FORMAT.test(key) ? hashOf(key) : '';
  const row = hash
    ? await db.get<{ id: number; owner_id: number; grants: string; is_on: number; created_at: string; last_used_on: string | null }>(
      'SELECT id, owner_id, grants, is_on, created_at, last_used_on FROM api_keys WHERE key_hash = ?', [hash])
    : undefined;
  if (!row || row.is_on !== 1) {
    await keyThrottle.failure(db, ip, clock);
    throw new Refusal(401, API_REFUSED);
  }
  if (dayNumber(todayOf(clock)) >= dayNumber(stopsOn(row))) throw new Refusal(401, API_REFUSED);
  const now = clock().getTime();
  const times = (recent.get(hash) ?? []).filter((t) => now - t < 60_000);
  if (times.length >= PER_MINUTE) throw new Refusal(429, 'That key is being used too fast. Wait a minute.');
  times.push(now);
  recent.set(hash, times);

  const area = areaOf(path);
  const grant = area ? parsed(row.grants)[area] : undefined;
  if (!area) throw new Refusal(403, "API keys can't reach that part of Life Is.");
  if (!grant) throw new Refusal(403, `This key can't reach ${HOOK_AREAS.find((a) => a.id === area)!.label.toLowerCase()}.`);
  if (!SAFE.has(method) && grant !== 'change') throw new Refusal(403, `This key can only read ${HOOK_AREAS.find((a) => a.id === area)!.label.toLowerCase()}.`);

  const day = todayOf(clock);
  if (row.last_used_on !== day) await db.run('UPDATE api_keys SET last_used_on = ? WHERE id = ?', [day, row.id]);
  return { id: row.id, owner: row.owner_id };
}
