/** SNAP tags over the web addresses: off to begin with, switched on by a person in charge, and the hand fix on a food. */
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
    const type = response.headers.get('content-type') ?? '';
    return { status: response.status, json: type.startsWith('application/json') ? JSON.parse(text) : undefined };
  }
  return {
    get: (address: string) => ask('GET', address),
    post: (address: string, body?: unknown) => ask('POST', address, body),
    put: (address: string, body?: unknown) => ask('PUT', address, body),
    delete: (address: string) => ask('DELETE', address),
  };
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

it('SNAP tags are off to begin with, a person in charge turns them on, and a hand fix is kept on the food', async () => {
  const me = visitor();
  expect((await me.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  expect((await me.get('/api/shopping/snap')).json).toMatchObject({ on: false, can_change: true });
  await me.post('/api/kitchen/grocery', { label: 'bananas' });
  await me.post('/api/kitchen/grocery', { label: 'paper towels' });
  const off = (await me.get('/api/shopping')).json;
  expect(off.snap_on).toBe(false);
  expect(off.lines.map((l: { snap: unknown }) => l.snap)).toEqual([null, null]);
  expect((await me.put('/api/shopping/snap', { on: true })).json).toMatchObject({ on: true });
  const on = (await me.get('/api/shopping')).json;
  expect(on.lines.map((l: { snap: unknown }) => l.snap).sort()).toEqual(['no', 'yes']);
  const banana = on.lines.find((l: { snap: string }) => l.snap === 'yes');
  const fixed = (await me.put(`/api/shopping/snap-fix/${banana.id}`, { fix: 'no' })).json;
  expect(fixed.lines.find((l: { id: number }) => l.id === banana.id)).toMatchObject({ snap: 'no', snap_fix: 'no' });
  expect((await me.put(`/api/shopping/snap-fix/${banana.id}`, { fix: 'sometimes' })).status).toBe(422);
  const back = (await me.put(`/api/shopping/snap-fix/${banana.id}`, { fix: null })).json;
  expect(back.lines.find((l: { id: number }) => l.id === banana.id)).toMatchObject({ snap: 'yes', snap_fix: null });
  expect((await me.get('/api/kitchen/pantry')).json.snap_on).toBe(true);
});
