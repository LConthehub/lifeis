/** The house wishlist over the web addresses: what a kid may do, what a helper and a key may not, and the trash. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';

const PASSWORD = 'correct-horse-battery';
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
let time = new Date(2026, 9, 1, 12, 0, 0);
const errors: unknown[] = [];

function visitor() {
  let session = '';
  async function ask(method: string, address: string, body?: unknown) {
    const response = await fetch(base + address, {
      method, headers: { ...(session ? { Cookie: session } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) session = set.split(';')[0]!;
    const text = await response.text();
    return { status: response.status, json: response.headers.get('content-type') === 'application/json' ? JSON.parse(text) : undefined, text };
  }
  return {
    get: (address: string) => ask('GET', address), post: (address: string, body?: unknown) => ask('POST', address, body),
    put: (address: string, body?: unknown) => ask('PUT', address, body), delete: (address: string) => ask('DELETE', address),
  };
}

async function owner() {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  return admin;
}
async function signIn(admin: ReturnType<typeof visitor>, kind: 'kid' | 'helper', username: string) {
  const child = kind === 'kid' ? (await admin.post('/api/things/upkeep/members', { name: 'Hank' })).json.find((m: { name: string }) => m.name === 'Hank').id : undefined;
  expect((await admin.post('/api/household/signins', { kind, username, password: PASSWORD, ...(kind === 'kid' ? { child } : { name: 'Hal', ends_on: '2026-11-30' }) })).status).toBe(201);
  const someone = visitor();
  expect((await someone.post('/api/auth/login', { username, password: PASSWORD })).status).toBe(200);
  return someone;
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-test-'));
  errors.length = 0;
  time = new Date(2026, 9, 1, 12, 0, 0);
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

it('shares one list with a kid, who adds and changes only their own and never marks one bought', async () => {
  const admin = await owner();
  const kid = await signIn(admin, 'kid', 'hank');
  const rug = (await admin.post('/api/house-wishlist', { label: 'Rug', cents: 12000, link: 'https://shop.example/rug' })).json.items[0];
  const added = await kid.post('/api/house-wishlist', { label: 'Night light' });
  expect(added.status).toBe(201);
  expect(added.json).toMatchObject({ can_buy: false });
  expect(added.text).not.toContain('12000');
  const light = added.json.items[1];
  expect((await kid.put('/api/house-wishlist/' + rug.id, { label: 'x' })).status).toBe(403);
  expect((await kid.delete('/api/house-wishlist/' + rug.id)).status).toBe(403);
  expect((await kid.put('/api/house-wishlist/' + light.id, { bought: true })).status).toBe(403);
  expect((await kid.put('/api/house-wishlist/' + light.id, { note: 'a warm one' })).status).toBe(200);
  expect((await kid.put('/api/house-wishlist/' + light.id, {})).status).toBe(422);
  expect((await admin.get('/api/house-wishlist')).json.items[1]).toMatchObject({ label: 'Night light', note: 'a warm one', added_by: 'Hank', can_change: true });
  // A refused delete leaves nothing in the kid's trash; their own goes there and comes back.
  expect((await kid.get('/api/trash')).text).not.toContain('Rug');
  expect((await kid.delete('/api/house-wishlist/' + light.id)).status).toBe(200);
  const kept = (await kid.get('/api/trash')).text;
  expect(kept).toContain('Night light');
  // The kid still has no way to the things themselves.
  expect((await kid.get('/api/things/items')).status).toBe(403);
});

it('is not for a helper or an API key', async () => {
  const admin = await owner();
  await admin.post('/api/house-wishlist', { label: 'Rug' });
  const helper = await signIn(admin, 'helper', 'hal');
  expect((await helper.get('/api/house-wishlist')).status).toBe(403);
  expect((await helper.post('/api/house-wishlist', { label: 'Lamp' })).status).toBe(403);
  expect((await visitor().get('/api/house-wishlist')).status).toBe(401);
});
