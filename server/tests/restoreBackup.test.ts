/** Putting a .lifeis backup file back on a hosted Life Is: admin only, their password again, a safety copy first, all or nothing. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { makeBackup, restoreBackup } from '../../core/src/index.ts';
import { checkCode } from '../src/secondStep.ts';
import { vault } from '../src/vault.ts';

const PASSWORD = 'correct-horse-battery';
const PASS = 'a backup passphrase';
const MONDAY = new Date(2046, 2, 5, 10, 0, 0);
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
let time: Date;
const errors: unknown[] = [];

function visitor() {
  let session = '';
  async function ask(method: string, address: string, body?: unknown) {
    const response = await fetch(base + address, {
      method,
      headers: { ...(session ? { Cookie: session } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) session = set.split(';')[0]!;
    const text = await response.text();
    return { status: response.status, json: (response.headers.get('content-type') ?? '').startsWith('application/json') ? JSON.parse(text) : undefined };
  }
  return {
    get: (address: string) => ask('GET', address),
    post: (address: string, body?: unknown) => ask('POST', address, body),
    put: (address: string, body?: unknown) => ask('PUT', address, body),
    delete: (address: string) => ask('DELETE', address),
  };
}
type Someone = ReturnType<typeof visitor>;

/** A script using a key: no cookie, only the key. */
function script(key: string) {
  async function ask(method: string, address: string, body?: unknown) {
    const response = await fetch(base + address, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, json: (response.headers.get('content-type') ?? '').startsWith('application/json') ? JSON.parse(text) : undefined, text };
  }
  return {
    get: (address: string) => ask('GET', address),
    post: (address: string, body?: unknown) => ask('POST', address, body),
    put: (address: string, body?: unknown) => ask('PUT', address, body),
    delete: (address: string) => ask('DELETE', address),
  };
}

async function cookieOf(who: Someone): Promise<string> {
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'Second', password: PASSWORD }) });
  return (login.headers.get('set-cookie') ?? '').split(';')[0]!;
}

async function people() {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  expect((await admin.post('/api/users', { username: 'Second', password: PASSWORD })).status).toBe(201);
  const second = visitor();
  expect((await second.post('/api/auth/login', { username: 'Second', password: PASSWORD })).status).toBe(200);
  return { admin, second };
}
const labels = async () => (await database.db.all<{ label: string }>('SELECT label FROM grocery ORDER BY id')).map((r) => r.label);
beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-test-'));
  errors.length = 0;
  time = MONDAY;
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, restore: { safetyDir: path.join(folder, 'before-restore') }, clock: () => time, onError: (problem) => errors.push(problem) }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

it('puts a backup file back for the admin only, with their password, a safety copy first, and nothing changed when it cannot', async () => {
  const { admin, second } = await people();
  expect((await admin.post('/api/kitchen/grocery', { label: 'Eggs' })).status).toBe(201);
  const file = await makeBackup(database.db, PASS, () => time);
  expect((await admin.post('/api/kitchen/grocery', { label: 'Added after the backup' })).status).toBe(201);
  const send = (who: Someone, body: Record<string, unknown>) => who.post('/api/backup/restore', { file: Buffer.from(file).toString('base64'), passphrase: PASS, password: PASSWORD, ...body });

  expect((await admin.get('/api/backup/restore')).json).toEqual({ available: true, admin: true });
  expect((await second.get('/api/backup/restore')).json).toEqual({ available: true, admin: false });
  expect((await send(second, {})).status).toBe(403);
  expect((await send(admin, { password: 'not-the-password-here' })).status).toBe(400);
  expect((await send(admin, { passphrase: 'the wrong passphrase' })).status).toBe(400);
  expect((await send(admin, { file: 'bm90IGEgYmFja3Vw' })).status).toBe(400);
  // Refused ones changed nothing and set nothing aside.
  expect(existsSync(path.join(folder, 'before-restore'))).toBe(false);
  expect(await labels()).toContain('Added after the backup');

  const done = await send(admin, {});
  expect(done.status).toBe(200);
  expect(done.json.safety_copy).toMatch(/^lifeis-before-restore-.*\.lifeis$/);
  const labelsNow = (await database.db.all<{ label: string }>('SELECT label FROM grocery ORDER BY id')).map((r) => r.label);
  expect(labelsNow).toContain('Eggs');
  expect(labelsNow).not.toContain('Added after the backup');
  // The safety copy holds what was here before, and the same passphrase opens it.
  const safety = readdirSync(path.join(folder, 'before-restore'));
  expect(safety).toEqual([done.json.safety_copy]);
  const kept = new Uint8Array(readFileSync(path.join(folder, 'before-restore', safety[0]!)));
  await restoreBackup(database.db, kept, PASS, () => time);
  expect((await database.db.all<{ label: string }>('SELECT label FROM grocery')).map((r) => r.label)).toContain('Added after the backup');
});

const fileOf = (file: Uint8Array, extra: Record<string, unknown> = {}) => ({ file: Buffer.from(file).toString('base64'), passphrase: PASS, password: PASSWORD, ...extra });

it('someone turned off here stays turned off after an older backup comes back, with every way in ended, and everyone signs in again', async () => {
  const { admin, second } = await people();
  const secondId = (await database.db.get<{ id: number }>("SELECT id FROM users WHERE username = 'second'"))!.id;
  const apiKey = (await second.post('/api/api-keys', { name: 'Script', grants: { groceries: 'change' }, password: PASSWORD })).json.key as string;
  await database.db.run("INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, access_hash, access_expires_at, created_at) VALUES (?, 'c', 'App', 'App', '[]', 'h', '2099-01-01T00:00:00+00:00', '2046-03-01T00:00:00+00:00')", [secondId]);
  const old = await makeBackup(database.db, PASS, () => time); // made while Second was on, with a key, a connection and a password
  expect((await admin.put(`/api/household/turned-off/${secondId}`, { off: true })).status).toBe(200);
  expect((await script(apiKey).get('/api/kitchen/grocery')).status).toBe(401);

  expect((await admin.post('/api/backup/restore', fileOf(old))).status).toBe(200);

  // Second is still off, and what the old file held for them is ended too.
  expect((await database.db.get<{ turned_off_at: string | null }>('SELECT turned_off_at FROM users WHERE id = ?', [secondId]))!.turned_off_at).toBeTruthy();
  expect((await script(apiKey).get('/api/kitchen/grocery')).status).toBe(401);
  expect(await database.db.get('SELECT 1 AS x FROM ai_connections WHERE owner_id = ? AND ended_at IS NULL', [secondId])).toBeUndefined();
  expect((await visitor().post('/api/auth/login', { username: 'Second', password: PASSWORD })).status).toBe(401);
  // Everyone who was signed in is signed out, the admin who did it included, and signing in again works.
  expect((await admin.get('/api/account')).status).toBe(401);
  expect(await database.db.get('SELECT 1 AS x FROM sessions')).toBeUndefined();
  expect((await visitor().post('/api/auth/login', { username: 'Owner', password: PASSWORD })).status).toBe(200);
});

it('a backup that would leave nobody on as admin is refused, and nothing is changed', async () => {
  const { admin } = await people();
  const secondId = (await database.db.get<{ id: number }>("SELECT id FROM users WHERE username = 'second'"))!.id;
  await database.db.run('UPDATE users SET is_admin = 1 WHERE id = ?', [secondId]);
  await database.db.run("UPDATE users SET is_admin = 0 WHERE username = 'owner'");
  const odd = await makeBackup(database.db, PASS, () => time); // only Second is an admin
  await database.db.run("UPDATE users SET is_admin = 1 WHERE username = 'owner'");
  expect((await admin.put(`/api/household/turned-off/${secondId}`, { off: true })).status).toBe(200);
  const refused = await admin.post('/api/backup/restore', fileOf(odd));
  expect(refused.status).toBe(400);
  expect((await database.db.get<{ is_admin: number }>("SELECT is_admin FROM users WHERE username = 'owner'"))!.is_admin).toBe(1);
  expect((await admin.get('/api/account')).status).toBe(200); // not signed out: nothing happened
});

it('someone who is not an admin is turned away before the file is read', async () => {
  const { second } = await people();
  // A body that could not be read gives 422 if it is read first; the answer must be the refusal.
  const response = await fetch(base + '/api/backup/restore', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: await cookieOf(second) }, body: '{this is not json' });
  expect(response.status).toBe(403);
});

it('values locked with another computer\'s key file do not crash anything: they count as not saved', async () => {
  const { admin } = await people();
  const elsewhere = vault(path.join(folder, 'other-keys'), 'second_step');
  const ownerId = (await database.db.get<{ id: number }>("SELECT id FROM users WHERE username = 'owner'"))!.id;
  await database.db.run('INSERT INTO user_security (user_id, totp_secret, totp_last_step, updated_at) VALUES (?, ?, 0, ?) ON CONFLICT(user_id) DO UPDATE SET totp_secret = excluded.totp_secret', [ownerId, elsewhere.seal('JBSWY3DPEHPK3PXP'), '2046-03-05T10:00:00+00:00']);
  await database.db.run("INSERT INTO settings (key, value) VALUES ('single_sign_on', ?)", [JSON.stringify({ on: true, issuer: 'https://id.example.org', client_id: 'x', secret: vault(path.join(folder, 'other-keys'), 'single_sign_on').seal('s'), address: '', newcomers: false, label: 'Id' })]);
  const file = await makeBackup(database.db, PASS, () => time);
  expect((await admin.post('/api/backup/restore', fileOf(file))).status).toBe(200);
  // The app code from the old computer's lock can't be checked here (null, not a crash); the settings page still opens.
  expect(await checkCode(database.db, vault(path.join(folder, 'keys'), 'second_step'), ownerId, '123456', () => time)).toBeNull();
  const again = visitor();
  expect((await again.post('/api/auth/login', { username: 'Owner', password: PASSWORD })).status).toBeLessThan(500);
});

it('a backup from the phone app (one person, "me", no real password) does not lock everyone out: the first admin gets the password just typed', async () => {
  const { admin } = await people();
  const phone = await openDatabase(path.join(folder, 'phone-data'), path.join(folder, 'phone-keys'));
  await phone.db.run("INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES ('me', 'none', 1, 1, '2046-01-01T00:00:00+00:00')");
  await phone.db.run("INSERT INTO grocery (label, created_at) VALUES ('Phone eggs', '2046-01-01T00:00:00+00:00')").catch(() => {});
  const file = await makeBackup(phone.db, PASS, () => time);
  phone.close();
  const done = await admin.post('/api/backup/restore', fileOf(file));
  expect(done.status).toBe(200);
  expect(done.json.signin_as).toBe('me');
  // The owner is gone (the phone file had only "me"), and "me" really signs in with the password the admin just typed.
  expect((await visitor().post('/api/auth/login', { username: 'Owner', password: PASSWORD })).status).toBe(401);
  const me = visitor();
  expect((await me.post('/api/auth/login', { username: 'me', password: PASSWORD })).status).toBe(200);
  expect((await me.get('/api/account')).status).toBe(200);
});

it('an admin who already has a usable password keeps it, and nothing is said about a new one', async () => {
  const { admin } = await people();
  const file = await makeBackup(database.db, PASS, () => time);
  const done = await admin.post('/api/backup/restore', fileOf(file));
  expect(done.status).toBe(200);
  expect(done.json.signin_as).toBeNull();
  expect((await visitor().post('/api/auth/login', { username: 'Owner', password: PASSWORD })).status).toBe(200);
});

it('a backup with no admin at all is refused and nothing is changed', async () => {
  const { admin } = await people();
  await database.db.run('UPDATE users SET is_admin = 0');
  const file = await makeBackup(database.db, PASS, () => time);
  await database.db.run("UPDATE users SET is_admin = 1 WHERE username = 'owner'");
  const refused = await admin.post('/api/backup/restore', fileOf(file));
  expect(refused.status).toBe(400);
  expect(refused.json.detail).toMatch(/admin/);
  expect((await admin.get('/api/account')).status).toBe(200);
});

it('keys, connections, webhooks, links and passkeys ended since the backup stay ended; what was live here just before keeps working; the rest is off', async () => {
  const { admin, second } = await people();
  const secondId = (await database.db.get<{ id: number }>("SELECT id FROM users WHERE username = 'second'"))!.id;
  const kept = (await second.post('/api/api-keys', { name: 'Kept', grants: { groceries: 'change' }, password: PASSWORD })).json.key as string;
  const ended = (await second.post('/api/api-keys', { name: 'Ended', grants: { groceries: 'change' }, password: PASSWORD })).json;
  const voice = (await second.post('/api/keys', { name: 'Siri', can: ['groceries_read'], password: PASSWORD })).json;
  await database.db.run("INSERT INTO passkeys (user_id, credential_id, public_key, rp_id, name, created_at) VALUES (?, 'cred-gone', 'k', 'x', 'Old', 'now')", [secondId]);
  await database.db.run("INSERT INTO webhooks (owner_id, name, url, secret, areas, created_at) VALUES (?, 'Hook', 'https://h.example/x', 'whsec-old', 'groceries', 'now')", [secondId]);
  await database.db.run("INSERT INTO calendar_feeds (owner_id, token, kinds, created_at) VALUES (?, 'feed-old-token', '[]', 'now')", [secondId]);
  await database.db.run("INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, refresh_hash, access_hash, access_expires_at, created_at) VALUES (?, 'c', 'App', 'App', '[]', 'r-old', 'a-old', '2099-01-01T00:00:00+00:00', 'now')", [secondId]);
  const file = await makeBackup(database.db, PASS, () => time);
  // Afterward, here: one key and everything else ended, and a key made new.
  await database.db.run("UPDATE api_keys SET is_on = 0 WHERE name = 'Ended'");
  await database.db.run("UPDATE personal_keys SET is_on = 0");
  await database.db.run("UPDATE webhooks SET is_on = 0");
  await database.db.run("UPDATE ai_connections SET ended_at = '2046-03-01T00:00:00+00:00'");
  await database.db.run("DELETE FROM passkeys");
  await database.db.run("DELETE FROM calendar_feeds");
  void ended; void voice;

  const done = await admin.post('/api/backup/restore', fileOf(file));
  expect(done.status).toBe(200);
  expect(done.json.ended_access).toBeGreaterThan(0);
  // The one that was on before and is in the file is on; what had been ended here stays ended.
  expect((await script(kept).get('/api/kitchen/grocery')).status).toBe(200);
  expect((await database.db.get<{ is_on: number }>("SELECT is_on FROM api_keys WHERE name = 'Ended'"))!.is_on).toBe(0);
  expect((await database.db.get<{ is_on: number }>("SELECT is_on FROM personal_keys WHERE name = 'Siri'"))!.is_on).toBe(0);
  expect((await database.db.get<{ is_on: number }>("SELECT is_on FROM webhooks WHERE name = 'Hook'"))!.is_on).toBe(0);
  expect(await database.db.get('SELECT 1 AS x FROM ai_connections WHERE ended_at IS NULL')).toBeUndefined();
  expect(await database.db.get('SELECT 1 AS x FROM passkeys')).toBeUndefined();
  expect(await database.db.get('SELECT 1 AS x FROM calendar_feeds')).toBeUndefined();
});

it('on a brand-new Life Is, every key, connection, webhook, link and passkey from the file is off', async () => {
  const { admin } = await people();
  const donor = await openDatabase(path.join(folder, 'donor-data'), path.join(folder, 'donor-keys'));
  await donor.db.run("INSERT INTO users (username, password_hash, is_admin, created_at) VALUES ('boss', 'scrypt$1$1$1$00$00', 1, 'now')");
  await donor.db.run("INSERT INTO api_keys (owner_id, name, key_hash, hint, grants, created_at) VALUES (1, 'K', 'fresh-hash', 'abcd', '{}', 'now')");
  await donor.db.run("INSERT INTO manual_shares (owner_id, token, created_at) VALUES (1, 'manual-token', 'now')");
  const file = await makeBackup(donor.db, PASS, () => time);
  donor.close();
  expect((await admin.post('/api/backup/restore', fileOf(file))).status).toBe(200);
  expect((await database.db.get<{ is_on: number }>("SELECT is_on FROM api_keys WHERE name = 'K'"))!.is_on).toBe(0);
  expect(await database.db.get('SELECT 1 AS x FROM manual_shares')).toBeUndefined();
});

it('a provider link kept for someone turned off here survives a restore, even when the file has none for them', async () => {
  const { admin } = await people();
  const secondId = (await database.db.get<{ id: number }>("SELECT id FROM users WHERE username = 'second'"))!.id;
  const file = await makeBackup(database.db, PASS, () => time); // no link in the file
  expect((await admin.put(`/api/household/turned-off/${secondId}`, { off: true })).status).toBe(200);
  await database.db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'sso_link', 'https://id.example.org|u-second')", [secondId]);
  expect((await admin.post('/api/backup/restore', fileOf(file))).status).toBe(200);
  expect((await database.db.get<{ value: string }>("SELECT s.value FROM user_settings s JOIN users u ON u.id = s.user_id WHERE u.username = 'second' AND s.key = 'sso_link'"))!.value).toBe('https://id.example.org|u-second');
});
