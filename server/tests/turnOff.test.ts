/** An admin turns an adult off: every way in ends, records stay, nobody turns off themselves or the last admin, and a key or sign-in made before stays ended when they are turned back on. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';

const PASSWORD = 'correct-horse-battery';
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

async function people() {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  expect((await admin.post('/api/users', { username: 'Second', password: PASSWORD })).status).toBe(201);
  const second = visitor();
  expect((await second.post('/api/auth/login', { username: 'Second', password: PASSWORD })).status).toBe(200);
  const adults = (await admin.get('/api/household')).json.adults as { id: number; name: string }[];
  return { admin, second, secondId: adults.find((a) => a.name === 'second')!.id, adminId: adults.find((a) => a.name === 'owner')!.id };
}
beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-test-'));
  errors.length = 0;
  time = MONDAY;
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, clock: () => time, onError: (problem) => errors.push(problem) }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

it('turning someone off ends their sign-ins, keys, webhooks and links, keeps what they added, and turning them back on revives none of it', async () => {
  const { admin, second, secondId } = await people();
  expect((await second.post('/api/api-keys', { name: 'Script', grants: { groceries: 'change' }, password: PASSWORD })).status).toBe(201);
  const made = await second.post('/api/api-keys', { name: 'Script', grants: { groceries: 'change' }, password: PASSWORD });
  const apiKey = made.json.key as string;
  const voice = (await second.post('/api/keys', { name: 'Siri', can: ['groceries_read'], password: PASSWORD })).json.key as string;
  expect((await second.post('/api/webhooks', { url: 'https://hooks.example.com/mine', areas: ['groceries'] })).status).toBe(201);
  await second.put('/api/calendar/link', {});
  const feedUrl = (await second.get('/api/calendar/link')).json.url as string | undefined;
  expect((await second.post('/api/kitchen/grocery', { label: 'Second adds eggs' })).status).toBe(201);
  expect((await script(apiKey).get('/api/kitchen/grocery')).status).toBe(200);
  expect((await second.get('/api/account')).status).toBe(200);
  // Pretend a connection from an AI app is open for them.
  await database.db.run("INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, access_hash, access_expires_at, created_at) VALUES ((SELECT id FROM users WHERE username = 'second'), 'c', 'App', 'App', '[]', 'h', '2099-01-01T00:00:00+00:00', '2046-03-01T00:00:00+00:00')");

  // Not an admin: refused. Not yourself: refused. Nobody else to turn off the last admin.
  expect((await second.put(`/api/household/turned-off/${secondId}`, { off: true })).status).toBe(403);
  const adults = (await admin.get('/api/household')).json.adults as { id: number; name: string }[];
  const ownerId = adults.find((a) => a.name === 'owner')!.id;
  const self = await admin.put(`/api/household/turned-off/${ownerId}`, { off: true });
  expect(self.status).toBe(400);
  expect((await admin.get('/api/account')).status).toBe(200);

  const done = await admin.put(`/api/household/turned-off/${secondId}`, { off: true });
  expect(done.status).toBe(200);
  expect(done.json.adults.find((a: { id: number }) => a.id === secondId).turned_off).toBe(true);

  // Every way in is refused.
  expect((await second.get('/api/account')).status).toBe(401);
  expect((await script(apiKey).get('/api/kitchen/grocery')).status).toBe(401);
  expect((await fetch(base + '/api/voice/groceries', { headers: { Authorization: `Bearer ${voice}` } })).status).toBe(401);
  if (feedUrl) expect((await fetch(new URL(feedUrl, base))).status).toBe(404);
  const again = visitor();
  expect((await again.post('/api/auth/login', { username: 'Second', password: PASSWORD })).status).toBe(401);
  expect(await database.db.get('SELECT 1 AS x FROM ai_connections WHERE owner_id = ? AND ended_at IS NULL', [secondId])).toBeUndefined();
  expect(await database.db.get('SELECT 1 AS x FROM webhooks WHERE owner_id = ? AND is_on = 1', [secondId])).toBeUndefined();
  expect(await database.db.get('SELECT 1 AS x FROM calendar_feeds WHERE owner_id = ?', [secondId])).toBeUndefined();

  // What they added stays, and the household still sees it.
  expect(JSON.stringify((await admin.get('/api/kitchen/grocery')).json)).toContain('Second adds eggs');
  expect(await database.db.get('SELECT 1 AS x FROM webhooks WHERE owner_id = ?', [secondId])).toBeDefined();

  // Turned back on: they sign in with the password, but nothing made before comes back.
  expect((await admin.put(`/api/household/turned-off/${secondId}`, { off: false })).status).toBe(200);
  expect((await second.get('/api/account')).status).toBe(401);
  expect((await script(apiKey).get('/api/kitchen/grocery')).status).toBe(401);
  expect((await fetch(base + '/api/voice/groceries', { headers: { Authorization: `Bearer ${voice}` } })).status).toBe(401);
  expect(await database.db.get('SELECT 1 AS x FROM ai_connections WHERE owner_id = ? AND ended_at IS NULL', [secondId])).toBeUndefined();
  const fresh = visitor();
  expect((await fresh.post('/api/auth/login', { username: 'Second', password: PASSWORD })).status).toBe(200);
});

it('the last admin cannot be turned off, and a second admin makes it possible', async () => {
  const { admin, secondId, adminId } = await people();
  // Only an admin can do it, and the only admin is the one asking: that is "yourself".
  expect((await admin.put(`/api/household/turned-off/${adminId}`, { off: true })).status).toBe(400);
  await database.db.run('UPDATE users SET is_admin = 1 WHERE id = ?', [secondId]);
  expect((await admin.put(`/api/household/turned-off/${secondId}`, { off: true })).status).toBe(200);
  await database.db.run('UPDATE users SET turned_off_at = NULL, is_admin = 1 WHERE id = ?', [secondId]);
  // Turning the other admin off, then the asker is the last admin standing: still refused to turn themselves off.
  expect((await admin.put(`/api/household/turned-off/${adminId}`, { off: true })).status).toBe(400);
});

it('a key a turned-off adult made for a kid stops, the kid sign-in is left but the admin is told to change its password', async () => {
  const { admin, second, secondId } = await people();
  const children = (await second.post('/api/things/upkeep/members', { name: 'Charlie' })).json as { id: number; name: string }[];
  const child = children.find((c) => c.name === 'Charlie')!;
  expect((await second.post('/api/household/signins', { kind: 'kid', username: 'charlie', password: PASSWORD, child: child.id })).status).toBe(201);
  const kidId = (await second.get('/api/api-keys')).json.kids[0].id as number;
  const made = await second.post('/api/api-keys', { name: 'Hall display', grants: { groceries: 'change' }, for_kid: kidId, password: PASSWORD });
  expect(made.status).toBe(201);
  const key = made.json.key as string;
  expect((await script(key).get('/api/kitchen/grocery')).status).toBe(200);
  const done = await admin.put(`/api/household/turned-off/${secondId}`, { off: true });
  expect(done.status).toBe(200);
  expect(done.json.change_passwords).toEqual(['Charlie']);
  expect((await script(key).get('/api/kitchen/grocery')).status).toBe(401);
  // Even if the key were somehow switched back on, a maker who is off keeps it refused.
  await database.db.run('UPDATE api_keys SET is_on = 1');
  expect((await script(key).get('/api/kitchen/grocery')).status).toBe(401);
  // The kid's own sign-in was not ended.
  expect((await visitor().post('/api/auth/login', { username: 'charlie', password: PASSWORD })).status).toBe(200);
});
