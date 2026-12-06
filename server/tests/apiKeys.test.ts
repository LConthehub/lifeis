/** API keys over the web addresses: only the parts checked, to read or to change, as the person who made the key. */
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
  return { admin, second };
}
async function makeKey(who: Someone, grants: Record<string, string>, name = 'Kitchen script') {
  const made = await who.post('/api/api-keys', { name, grants, password: PASSWORD });
  expect(made.status).toBe(201);
  return { key: made.json.key as string, id: made.json.made.id as number };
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

it('a key is made with the password, shown once, and kept only as a hint', async () => {
  const { admin } = await people();
  expect((await admin.post('/api/api-keys', { name: 'x', grants: { groceries: 'read' }, password: 'wrong-password-here' })).status).toBe(400);
  const made = await admin.post('/api/api-keys', { name: 'Kitchen script', grants: { groceries: 'read', pantry: 'change' }, password: PASSWORD });
  expect(made.status).toBe(201);
  expect(made.json.key).toMatch(/^lip_[A-Za-z0-9_-]{43}$/);
  const listed = await admin.get('/api/api-keys');
  expect(JSON.stringify(listed.json)).not.toContain(made.json.key);
  expect(listed.json.keys[0]).toMatchObject({ name: 'Kitchen script', hint: made.json.key.slice(-4), grants: { groceries: 'read', pantry: 'change' }, on: true });
  expect(listed.json.areas.find((a: { id: string }) => a.id === 'pantry').starts).toEqual(['/api/kitchen/pantry']);

  // Only the parts there are, each to read or to change.
  for (const grants of [{ money: 'read' }, { measures: 'read' }, { gifts: 'read' }, { groceries: 'write' }, {}, ['groceries']]) {
    expect((await admin.post('/api/api-keys', { name: 'x', grants, password: PASSWORD })).status, JSON.stringify(grants)).toBe(400);
  }
});

it('a key reads what it may read, changes only what it may change, and reaches nothing else', async () => {
  const { admin } = await people();
  const { key } = await makeKey(admin, { groceries: 'read', jottings: 'change' });
  const s = script(key);
  expect((await s.get('/api/kitchen/grocery')).status).toBe(200);
  const refused = await s.post('/api/kitchen/grocery', { label: 'Eggs' });
  expect(refused.status).toBe(403);
  expect(refused.json.detail).toBe('This key can only read grocery list and shopping.');
  expect((await s.get('/api/things/places')).json.detail).toBe("This key can't reach things and places.");

  // Parts no key can reach, whatever it was given.
  for (const address of ['/api/money/budget', '/api/measures', '/api/api-keys', '/api/keys', '/api/webhooks', '/api/trash', '/api/auth/me', '/api/account', '/api/users']) {
    const r = await s.get(address);
    expect([403, 404], address).toContain(r.status);
    if (r.status === 403) expect(r.json.detail, address).toBe("API keys can't reach that part of Life Is.");
  }

  const added = await s.post('/api/jottings', { text: 'Call the plumber' });
  expect(added.status).toBe(201);
  expect((await admin.get('/api/jottings')).json.map((j: { text: string }) => j.text)).toContain('Call the plumber');
  // A delete through a key goes to the owner's trash, as any delete does.
  expect((await s.delete(`/api/jottings/${added.json.id}`)).status).toBeLessThan(300);
  expect((await admin.get('/api/trash')).json.map((e: { area: string }) => e.area)).toHaveLength(1);
});

it('a gift idea is never reached, even with plans to change', async () => {
  const { admin } = await people();
  const s = script((await makeKey(admin, { plans: 'change' })).key);
  const r = await s.delete('/api/plans/holidays/gifts/1');
  expect(r.status).toBe(403);
  expect(r.json.detail).toBe("API keys can't reach that part of Life Is.");
});

it("a key acts as the person who made it: another adult's key does not see their own jottings", async () => {
  const { admin, second } = await people();
  await admin.post('/api/jottings', { text: 'Owner only' });
  const theirs = script((await makeKey(second, { jottings: 'read' })).key);
  const seen = await theirs.get('/api/jottings');
  expect(seen.status).toBe(200);
  expect(JSON.stringify(seen.json)).not.toContain('Owner only');
  // And each person sees and changes only their own keys.
  const mine = await makeKey(admin, { jottings: 'read' });
  expect((await second.get('/api/api-keys')).json.keys).toHaveLength(1);
  expect((await second.put(`/api/api-keys/${mine.id}`, { on: false })).status).toBe(404);
  expect((await second.delete(`/api/api-keys/${mine.id}`)).status).toBe(404);
});

it('a wrong, turned-off, deleted or long-unused key all get the same answer', async () => {
  const { admin } = await people();
  const { key, id } = await makeKey(admin, { groceries: 'read' });
  const s = script(key);
  const wrong = await script('lip_' + 'a'.repeat(43)).get('/api/kitchen/grocery');
  expect(wrong.status).toBe(401);
  expect(wrong.json.detail).toBe("That key isn't working.");

  expect((await admin.put(`/api/api-keys/${id}`, { on: false })).status).toBe(200);
  expect((await s.get('/api/kitchen/grocery')).json.detail).toBe("That key isn't working.");
  expect((await admin.put(`/api/api-keys/${id}`, { on: true, grants: { groceries: 'change' } })).json.keys[0].grants).toEqual({ groceries: 'change' });
  expect((await s.post('/api/kitchen/grocery', { label: 'Eggs' })).status).toBe(201);

  time = new Date(MONDAY.getTime() + 366 * 86_400_000);
  expect((await s.get('/api/kitchen/grocery')).status).toBe(401);
  time = MONDAY;
  expect((await admin.delete(`/api/api-keys/${id}`)).status).toBe(200);
  expect((await s.get('/api/kitchen/grocery')).status).toBe(401);
});
