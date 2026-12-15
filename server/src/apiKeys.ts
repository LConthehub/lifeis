/**
 * API keys: a key a person makes for their own scripts and tools (a hosted Life Is only, not the phone app).
 *
 * - Handled like a personal key (personalKeys.ts): random, shown once, never kept. Only its SHA-256 hash is, and its
 *   last four letters so keys can be told apart. Wrong keys are counted per address and slowed down like wrong passwords.
 * - A key reaches only the parts its owner checked, each to read or to change, and acts as that person: it sees and
 *   changes only what they could. An address in no part (money, mail, health, measures, guns, gifts, settings,
 *   sign-in, keys, the trash) is refused, whatever the key.
 * - A kid key (owner_id is the kid, made_by the adult who made it): acts exactly as the kid. It goes through the same kid limits
 *   as the kid's own sign-in (kinds.ts, checked in app.ts), can be given only the parts a kid may reach, and its adult
 *   (and nobody else) sees it, narrows it, turns it off or on, and deletes it. A kid never makes, sees or changes any key.
 * - Deleting through a key goes to the owner's trash, as any delete does.
 * - A turned-off, deleted or unused-for-a-year key gets the same answer as a wrong one. 60 requests a minute per key.
 */
import { createHash, randomBytes } from 'node:crypto';
import { areaOf, AREA_STARTS, HOOK_AREAS, hasEnded, isTurnedOff, shownName, signInDay, type Db, type HookArea } from '../../core/src/index.ts';
import { addDays, dayNumber, todayOf } from '../../core/src/small.ts';
import type { Clock } from './auth.ts';
import { Refusal } from './http.ts';
import { refusal } from './kinds.ts';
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
/** `for_kid` is set on a kid key: the kid it acts as. */
export type ApiKeyInfo = { id: number; name: string; hint: string; grants: Grants; on: boolean; created_at: string; last_used_on: string | null; stops_on: string; for_kid: { id: number; name: string } | null };
type Row = { id: number; owner_id: number; made_by: number | null; kid_name: string | null; name: string; hint: string; grants: string; is_on: number; created_at: string; last_used_on: string | null };

const hashOf = (key: string) => createHash('sha256').update(key, 'utf8').digest('hex');
const stopsOn = (row: { created_at: string; last_used_on: string | null }) => addDays(row.last_used_on ?? row.created_at.slice(0, 10), UNUSED_DAYS);
const AREA_IDS = new Set<string>(HOOK_AREAS.map((a) => a.id));

/** The parts a kid may reach at all: those with an address a kid's own sign-in may read (kinds.ts decides). */
export const KID_AREAS: Set<HookArea> = new Set(AREA_STARTS.filter((a) => a.starts.some((s) => refusal('kid', 'GET', s, []) === null)).map((a) => a.id));

/** Only known parts, each 'read' or 'change', in the order Settings shows them. A bad one is a 400, never quietly dropped. */
function grantsFrom(input: unknown, forKid = false): Grants {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Refusal(400, 'Choose what the key may reach');
  const out: Grants = {};
  for (const [area, grant] of Object.entries(input as Record<string, unknown>)) {
    if (!AREA_IDS.has(area)) throw new Refusal(400, "A key can't reach that part");
    if (forKid && !KID_AREAS.has(area as HookArea)) throw new Refusal(400, `A key for a kid can't reach ${HOOK_AREAS.find((a) => a.id === area)!.label.toLowerCase()}.`);
    if (grant !== 'read' && grant !== 'change') throw new Refusal(400, 'Each part is to read or to change');
    out[area as HookArea] = grant;
  }
  if (Object.keys(out).length === 0) throw new Refusal(400, 'Choose what the key may reach');
  return Object.fromEntries(HOOK_AREAS.filter((a) => out[a.id]).map((a) => [a.id, out[a.id]])) as Grants;
}
const parsed = (text: string): Grants => { try { return grantsFrom(JSON.parse(text)); } catch { return {}; } };
/** What a kid key may really use: its grants, less any part a kid may not reach. */
const kidParts = (grants: Grants): Grants => Object.fromEntries(Object.entries(grants).filter(([area]) => KID_AREAS.has(area as HookArea))) as Grants;

const describe = (row: Row): ApiKeyInfo => ({
  id: row.id, name: row.name, hint: row.hint, grants: parsed(row.grants), on: row.is_on === 1, created_at: row.created_at, last_used_on: row.last_used_on, stops_on: stopsOn(row),
  for_kid: row.made_by === null ? null : { id: row.owner_id, name: row.kid_name ?? '' },
});
const SELECT = `SELECT k.id, k.owner_id, k.made_by, ${shownName('u')} AS kid_name, k.name, k.hint, k.grants, k.is_on, k.created_at, k.last_used_on FROM api_keys k JOIN users u ON u.id = k.owner_id`;
/** A key this person owns, or one they made for a kid. Nobody else's. */
const MINE = '(k.owner_id = ? OR k.made_by = ?)';

/** The kids an adult may make a key for: the kid sign-ins an adult of the household made. */
async function kidsFor(db: Db, viewer: number): Promise<{ id: number; name: string }[]> {
  if ((await db.get<{ kind: string }>('SELECT kind FROM users WHERE id = ?', [viewer]))?.kind !== 'adult') return [];
  return db.all<{ id: number; name: string }>(
    `SELECT u.id, ${shownName('u')} AS name FROM users u JOIN users a ON a.id = u.made_by AND a.kind = 'adult' WHERE u.kind = 'kid' ORDER BY u.id`);
}

/** What Settings needs: this person's keys (and the kid keys they made), the parts, and where each part's addresses start. */
export async function listApiKeys(db: Db, viewer: number) {
  const keys = (await db.all<Row>(`${SELECT} WHERE ${MINE} ORDER BY k.id`, [viewer, viewer])).map(describe);
  return {
    keys, kids: await kidsFor(db, viewer), kid_areas: HOOK_AREAS.filter((a) => KID_AREAS.has(a.id)).map((a) => a.id),
    areas: HOOK_AREAS.map((a) => ({ ...a, starts: AREA_STARTS.find((s) => s.id === a.id)!.starts })),
  };
}

/** Makes a key. The key itself is in the answer once and nowhere else. */
export async function makeApiKey(db: Db, maker: number, input: { name: string; grants: unknown; kid?: number | null }, clock: Clock): Promise<{ key: string; info: ApiKeyInfo }> {
  // Only an adult makes a key, for themself or for a kid of the household. A kid never does.
  if ((await db.get<{ kind: string }>('SELECT kind FROM users WHERE id = ?', [maker]))?.kind !== 'adult') throw new Refusal(403, 'Only an adult can make a key.');
  const kid = input.kid ?? null;
  if (kid !== null && !(await kidsFor(db, maker)).some((k) => k.id === kid)) throw new Refusal(404, "That isn't a kid in your household.");
  const owner = kid ?? maker;
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (!name) throw new Refusal(400, 'Give the key a name, like "Kitchen script"');
  if (name.length > MAX_NAME) throw new Refusal(400, `A key's name is at most ${MAX_NAME} letters`);
  const grants = grantsFrom(input.grants, kid !== null);
  // The same limit per owner for every key: a kid's keys count against the kid, an adult's own against the adult.
  if ((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM api_keys WHERE owner_id = ?', [owner]))!.n >= MOST_API_KEYS) {
    throw new Refusal(400, `That's ${MOST_API_KEYS} keys. Delete one you don't use first.`);
  }
  const key = API_KEY_PREFIX + randomBytes(32).toString('base64url');
  const made = await db.run('INSERT INTO api_keys (owner_id, made_by, name, key_hash, hint, grants, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [owner, kid === null ? null : maker, name, hashOf(key), key.slice(-4), JSON.stringify(grants), clock().toISOString().slice(0, 19) + '+00:00']);
  return { key, info: describe((await db.get<Row>(`${SELECT} WHERE k.id = ?`, [made.lastId]))!) };
}

/** Turns a key on or off, or changes what it reaches. */
export async function changeApiKey(db: Db, viewer: number, id: number, input: { on?: boolean; grants?: unknown }): Promise<ApiKeyInfo> {
  const there = await db.get<Row>(`${SELECT} WHERE k.id = ? AND ${MINE}`, [id, viewer, viewer]);
  if (!there) throw new Refusal(404, "That key isn't here anymore. It may have been deleted.");
  const grants = input.grants === undefined ? there.grants : JSON.stringify(grantsFrom(input.grants, there.made_by !== null));
  const on = input.on === undefined ? there.is_on : input.on ? 1 : 0;
  await db.run('UPDATE api_keys SET grants = ?, is_on = ? WHERE id = ?', [grants, on, id]);
  return describe((await db.get<Row>(`${SELECT} WHERE k.id = ?`, [id]))!);
}

export async function deleteApiKey(db: Db, viewer: number, id: number): Promise<void> {
  const done = await db.run('DELETE FROM api_keys WHERE id = ? AND (owner_id = ? OR made_by = ?)', [id, viewer, viewer]);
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
export async function useApiKey(db: Db, key: string | undefined, method: string, path: string, ip: string, clock: Clock): Promise<{ id: number; owner: number; kid: boolean }> {
  const wait = await keyThrottle.secondsLocked(db, ip, clock);
  if (wait) throw new Refusal(429, `Too many wrong keys. Try again in ${wait} seconds.`);
  const hash = key && FORMAT.test(key) ? hashOf(key) : '';
  const row = hash
    ? await db.get<{ id: number; owner_id: number; made_by: number | null; grants: string; is_on: number; created_at: string; last_used_on: string | null }>(
      'SELECT id, owner_id, made_by, grants, is_on, created_at, last_used_on FROM api_keys WHERE key_hash = ?', [hash])
    : undefined;
  if (!row || row.is_on !== 1) {
    await keyThrottle.failure(db, ip, clock);
    throw new Refusal(401, API_REFUSED);
  }
  // The owner has been turned off by an admin: the key is refused, even if it was somehow left on.
  if (await isTurnedOff(db, row.owner_id)) throw new Refusal(401, API_REFUSED);
  // A key an adult made for a kid stops when that adult is turned off (the kid's own sign-in is left alone).
  if (row.made_by !== null && await isTurnedOff(db, row.made_by)) throw new Refusal(401, API_REFUSED);
  if (dayNumber(todayOf(clock)) >= dayNumber(stopsOn(row))) throw new Refusal(401, API_REFUSED);
  // A kid key works only while the kid is a kid sign-in that is still on, made by an adult, and the adult who made the key is still an adult.
  if (row.made_by !== null) {
    const kid = await db.get<{ kind: string; made_by: number | null; ends_on: string | null; maker: number | null }>(
      "SELECT u.kind, u.made_by, u.ends_on, a.id AS maker FROM users u LEFT JOIN users a ON a.id = ? AND a.kind = 'adult' WHERE u.id = ?", [row.made_by, row.owner_id]);
    if (!kid || kid.kind !== 'kid' || kid.made_by === null || kid.maker === null || hasEnded(kid.ends_on, await signInDay(db, row.owner_id, kid.ends_on, clock()))) throw new Refusal(401, API_REFUSED);
  }
  const now = clock().getTime();
  const times = (recent.get(hash) ?? []).filter((t) => now - t < 60_000);
  if (times.length >= PER_MINUTE) throw new Refusal(429, 'That key is being used too fast. Wait a minute.');
  times.push(now);
  recent.set(hash, times);

  const area = areaOf(path);
  const grant = area ? (row.made_by !== null ? kidParts(parsed(row.grants)) : parsed(row.grants))[area] : undefined;
  if (!area) throw new Refusal(403, "API keys can't reach that part of Life Is.");
  if (!grant) throw new Refusal(403, `This key can't reach ${HOOK_AREAS.find((a) => a.id === area)!.label.toLowerCase()}.`);
  if (!SAFE.has(method) && grant !== 'change') throw new Refusal(403, `This key can only read ${HOOK_AREAS.find((a) => a.id === area)!.label.toLowerCase()}.`);

  const day = todayOf(clock);
  if (row.last_used_on !== day) await db.run('UPDATE api_keys SET last_used_on = ? WHERE id = ?', [day, row.id]);
  return { id: row.id, owner: row.owner_id, kid: row.made_by !== null };
}
