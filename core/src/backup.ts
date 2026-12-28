/**
 * A backup: everything Life Is holds, in one file that only a passphrase opens.
 *
 * The file is made to be put anywhere, a cloud drive included, without that place learning anything: it is
 * encrypted before it leaves (AES-256-GCM), with a key worked out from a passphrase the person chooses
 * (PBKDF2, 600,000 rounds). Life Is does not keep the passphrase. Lose it and the file cannot be opened, by
 * anyone; that is the point, and the pages say so.
 *
 * Bringing one back replaces everything held, all or nothing. A backup from a newer Life Is is refused.
 * One from an older Life Is is brought up to date on the way in, by the same upgrades an update runs.
 * Who is signed in where is not part of a backup.
 */
import { atomic, type Db, type Queries, type Value } from './db.ts';
import { LATEST, MIGRATIONS, currentVersion } from './migrations.ts';
import { Problem } from './problem.ts';
import { stamp, todayOf } from './small.ts';
import { leaveTurns } from './turnKeys.ts';
import { endWaysIn } from './turnOff.ts';
import { snapshotAccess, endStaleAccess } from './afterRestore.ts';

export const PASSPHRASE_MIN = 8;
const MAGIC = new TextEncoder().encode('LIFEIS-BACKUP-1\n');
const ROUNDS = 600_000;
/** Kept out of a backup: sign-ins belong to the place they were made. */
const LEFT_OUT = new Set(['sessions', 'login_throttle']);

type Kept = string | number | null | { bytes: string };
type Held = { made_at: string; version: number; trial_started?: string | null; tables: Record<string, { columns: string[]; rows: Kept[][] }> };

const named = (name: string) => `"${name.replace(/"/g, '""')}"`;

function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function through(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer());
}

async function keyFrom(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const typed = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: ROUNDS }, typed, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

function checked(passphrase: unknown): string {
  if (typeof passphrase !== 'string' || passphrase.length < PASSPHRASE_MIN) throw new Problem(422, `The passphrase needs at least ${PASSPHRASE_MIN} characters`);
  return passphrase;
}

async function tablesOf(db: Queries): Promise<string[]> {
  const found = await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid");
  return found.map((t) => t.name).filter((name) => !LEFT_OUT.has(name));
}
const columnsOf = async (db: Queries, table: string) => (await db.all<{ name: string }>(`PRAGMA table_info(${named(table)})`)).map((c) => c.name);

/**
 * `trial` is when the phone's free trial began, if it has. It lives outside the database, so it is carried in the
 * file's own notes, and a restore can keep it (see earlierTrial in access.ts).
 */
export async function makeBackup(db: Db, passphrase: unknown, clock: () => Date, trial?: string | null): Promise<Uint8Array> {
  const secret = checked(passphrase);
  // One transaction, so the file is everything as it was at one moment.
  const held = await atomic(db, async (tx): Promise<Held> => {
    const tables: Held['tables'] = {};
    for (const table of await tablesOf(tx)) {
      const columns = await columnsOf(tx, table);
      const rows = await tx.all(`SELECT ${columns.map(named).join(', ')} FROM ${named(table)} ORDER BY rowid`);
      tables[table] = { columns, rows: rows.map((row) => columns.map((c): Kept => { const v = row[c]!; return v instanceof Uint8Array ? { bytes: toBase64(v) } : v; })) };
    }
    const day = trial && !Number.isNaN(Date.parse(trial)) ? new Date(trial).toISOString() : null;
    return { made_at: clock().toISOString(), version: await currentVersion(tx as unknown as Db), ...(day ? { trial_started: day } : {}), tables };
  });
  const plain = await through(new TextEncoder().encode(JSON.stringify(held)), new CompressionStream('gzip'));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: MAGIC }, await keyFrom(secret, salt), plain as BufferSource));
  const file = new Uint8Array(MAGIC.length + salt.length + iv.length + locked.length);
  file.set(MAGIC, 0); file.set(salt, MAGIC.length); file.set(iv, MAGIC.length + 16); file.set(locked, MAGIC.length + 28);
  return file;
}

async function open(file: Uint8Array, passphrase: unknown): Promise<Held> {
  if (typeof passphrase !== 'string' || !passphrase) throw new Problem(422, 'Type the passphrase this backup was made with');
  if (file.length < MAGIC.length + 28 + 16 || MAGIC.some((byte, at) => file[at] !== byte)) throw new Problem(400, "That file isn't a Life Is backup");
  const salt = file.subarray(MAGIC.length, MAGIC.length + 16);
  const iv = file.subarray(MAGIC.length + 16, MAGIC.length + 28);
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: MAGIC }, await keyFrom(passphrase, salt), file.subarray(MAGIC.length + 28) as BufferSource);
  } catch {
    throw new Problem(400, "That passphrase doesn't open this backup, or the file has been damaged");
  }
  const held = JSON.parse(new TextDecoder().decode(await through(new Uint8Array(plain), new DecompressionStream('gzip')))) as Held;
  if (!held || typeof held.version !== 'number' || typeof held.tables !== 'object') throw new Problem(400, "That file isn't a Life Is backup");
  return held;
}

/**
 * Opens a backup only to check it: the passphrase is right, the file is whole, and this Life Is is new enough to take it.
 * Changes nothing. Used before anything is set aside or replaced.
 */
export async function checkBackup(file: Uint8Array, passphrase: unknown): Promise<{ made_at: string; version: number }> {
  const held = await open(file, passphrase);
  if (held.version > LATEST) throw new Problem(400, 'That backup was made by a newer Life Is than this one. Update Life Is, then bring it back.');
  return { made_at: held.made_at, version: held.version };
}

/**
 * Replaces everything held with what a backup holds. All of it or none of it: if anything goes wrong, what
 * was there before is still there.
 */
export async function restoreBackup(db: Db, file: Uint8Array, passphrase: unknown, clock: () => Date = () => new Date(), options: { hosted?: boolean; adminPasswordHash?: string } = {}): Promise<{ made_at: string; rows: number; trial_started: string | null; signin_as: string | null; ended_access: number }> {
  const held = await open(file, passphrase);
  if (held.version > LATEST) throw new Problem(400, 'That backup was made by a newer Life Is than this one. Update Life Is, then bring it back.');
  let count = 0;
  let signinAs: string | null = null;
  let endedAccess = 0;
  const whole = atomic(db, async (tx) => {
    // On a Life Is the person hosts: whoever is turned off here is still turned off afterward, whatever the file says (matched by username).
    const turnedOff = options.hosted ? await tx.all<{ username: string; turned_off_at: string }>('SELECT username, turned_off_at FROM users WHERE turned_off_at IS NOT NULL') : [];
    // Their provider links are kept while they are off, even when the file has none for them (a link is what stops a provider sign-in making a new account).
    const links = options.hosted ? await tx.all<{ username: string; value: string }>("SELECT u.username, s.value FROM user_settings s JOIN users u ON u.id = s.user_id WHERE s.key = 'sso_link' AND u.turned_off_at IS NOT NULL") : [];
    const live = options.hosted ? await snapshotAccess(tx) : null;
    // Rows point at each other; the pointing is checked once everything is back, not row by row.
    try { await tx.run('PRAGMA defer_foreign_keys = ON'); } catch { /* the order below is then what keeps it right */ }
    // A backup from an older Life Is goes back into the shape it was made in, and then every upgrade since runs
    // over it, fix-ups included. So it ends the same as if that Life Is had simply been updated.
    const older = held.version < LATEST;
    if (older) {
      const shapes = await tx.all<{ name: string; type: string }>("SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY rowid");
      for (const shape of shapes.filter((s) => s.type === 'view')) await tx.run(`DROP VIEW ${named(shape.name)}`);
      // A table goes only once nothing still standing points at it, newest first.
      const left = new Map<string, Set<string>>();
      for (const shape of shapes.filter((s) => s.type === 'table').reverse()) {
        const pointsAt = await tx.all<{ table: string }>(`PRAGMA foreign_key_list(${named(shape.name)})`);
        left.set(shape.name, new Set(pointsAt.map((p) => p.table).filter((name) => name !== shape.name)));
      }
      while (left.size > 0) {
        const free = [...left.keys()].find((name) => ![...left.values()].some((others) => others.has(name)));
        if (!free) throw new Error('The tables point at each other in a ring, so they cannot be taken down in order.');
        await tx.run(`DROP TABLE ${named(free)}`);
        left.delete(free);
      }
      for (const migration of MIGRATIONS) if (migration.number <= held.version) for (const statement of migration.statements) await tx.run(statement);
    }
    const here = await tablesOf(tx);
    if (!older) for (const table of [...here].reverse()) await tx.run(`DELETE FROM ${named(table)}`);
    for (const table of here) {
      const from = held.tables[table];
      if (!from) continue;
      // Only what this Life Is has a place for: an older backup simply has less.
      const known = new Set(await columnsOf(tx, table));
      const use = from.columns.map((name, at) => ({ name, at })).filter((c) => known.has(c.name));
      if (use.length === 0) continue;
      const sql = `INSERT INTO ${named(table)} (${use.map((c) => named(c.name)).join(', ')}) VALUES (${use.map(() => '?').join(', ')})`;
      for (const row of from.rows) {
        await tx.run(sql, use.map((c): Value => { const v = row[c.at] ?? null; return v !== null && typeof v === 'object' ? fromBase64(v.bytes) : v; }));
        count += 1;
      }
    }
    if (older) {
      for (const migration of MIGRATIONS) if (migration.number > held.version) for (const statement of migration.statements) await tx.run(statement);
      await tx.run(`PRAGMA user_version = ${LATEST}`);
    }
    if (options.hosted) {
      // Ways in that were ended here since the file was made stay ended; only what was live here just before keeps working.
      endedAccess = await endStaleAccess(tx, live!, stamp(clock()));
      for (const was of turnedOff) {
        const them = await tx.get<{ id: number }>('SELECT id FROM users WHERE lower(username) = lower(?)', [was.username]);
        if (!them) continue;
        await leaveTurns(tx, `u${them.id}`, todayOf(clock));
        await endWaysIn(tx, them.id, was.turned_off_at);
        const link = links.find((l) => l.username === was.username);
        if (link) await tx.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'sso_link', ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value", [them.id, link.value]);
      }
      // Somebody must be able to sign in as admin afterward. A backup from the phone app holds one person with no real password
      // ('me'): the first admin then gets the password the admin just typed (and confirmed) to do this.
      const admins = await tx.all<{ username: string; password_hash: string }>("SELECT username, password_hash FROM users WHERE is_admin = 1 AND turned_off_at IS NULL AND kind = 'adult' ORDER BY id");
      if (admins.length === 0) {
        throw new Problem(400, 'That backup has no admin who is turned on, so nobody could sign in as admin. Nothing was changed.');
      }
      if (!admins.some((a) => a.password_hash.startsWith('scrypt$'))) {
        if (!options.adminPasswordHash) throw new Problem(400, 'That backup has no admin with a password. Nothing was changed.');
        await tx.run('UPDATE users SET password_hash = ? WHERE username = ?', [options.adminPasswordHash, admins[0]!.username]);
        signinAs = admins[0]!.username;
      }
      // What was signed in here, or in the file, is not trusted: everyone signs in again.
      await tx.run('DELETE FROM sessions');
    }
  });
  // Whatever went wrong, all of it was undone. The person is told so, in place of a bare error.
  await whole.catch((problem) => {
    if (problem instanceof Problem) throw problem;
    console.error(problem);
    throw new Problem(400, "That backup couldn't be brought back, so nothing was changed. Everything here is as it was.");
  });
  // The trial day is normalized, and never later than today, so a backup can't push a trial into the future.
  const at = typeof held.trial_started === 'string' ? Date.parse(held.trial_started) : NaN;
  const day = Number.isNaN(at) ? null : new Date(Math.min(at, clock().getTime())).toISOString();
  return { made_at: held.made_at, rows: count, trial_started: day, signin_as: signinAs, ended_access: endedAccess };
}
