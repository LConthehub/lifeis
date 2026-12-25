/** "What's new" after an update, over the web addresses: a new adult has no mark, closing it is kept, and a kid or helper has none of it. */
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

it('is kept for an adult, and is not for a kid or a helper', async () => {
  const admin = await owner();
  expect((await admin.get('/api/whats-new')).json).toEqual({ last: null });
  expect((await admin.put('/api/whats-new', { last: '2027-01' })).json).toEqual({ last: '2027-01' });
  expect((await admin.get('/api/whats-new')).json).toEqual({ last: '2027-01' });
  expect((await admin.put('/api/whats-new', {})).status).toBe(422);
  expect((await visitor().get('/api/whats-new')).status).toBe(401);
  for (const kind of ['kid', 'helper'] as const) {
    const other = await signIn(admin, kind, kind === 'kid' ? 'hank' : 'hal');
    expect((await other.get('/api/whats-new')).status, kind).toBe(403);
    expect((await other.put('/api/whats-new', { last: '2027-01' })).status, kind).toBe(403);
  }
});
