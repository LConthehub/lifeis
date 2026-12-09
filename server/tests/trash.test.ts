/** The trash over the web addresses: a delete lands there, comes back whole, and each person sees only their own. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { everydayRoutes } from '../src/everydayRoutes.ts';
import { NOT_TRASHED, routeKey, TRASHED } from '../src/trashRoutes.ts';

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

it('every DELETE address either goes through the trash or says why not', () => {
  const keys = everydayRoutes(database.db).filter(([m]) => m === 'DELETE').map(([, p]) => routeKey(p));
  const missing = keys.filter((k) => !(k in TRASHED) && !(k in NOT_TRASHED));
  expect(missing).toEqual([]);
  // Nothing named in the lists that is not a real address any more.
  for (const k of [...Object.keys(TRASHED), ...Object.keys(NOT_TRASHED)]) expect(keys, k).toContain(k);
});

it('a deleted recipe is in the trash, comes back whole, and only for the person who deleted it', async () => {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  expect((await admin.post('/api/users', { username: 'Second', password: PASSWORD })).status).toBe(201);
  const second = visitor();
  expect((await second.post('/api/auth/login', { username: 'Second', password: PASSWORD })).status).toBe(200);

  const made = await admin.post('/api/kitchen/recipes', { title: 'Banana bread', ingredients_text: '3 bananas\n2 cups flour' });
  expect(made.status).toBe(201);
  const before = await admin.get(`/api/kitchen/recipes/${made.json.id}`);
  expect((await admin.delete(`/api/kitchen/recipes/${made.json.id}`)).status).toBeLessThan(300);
  expect((await admin.get(`/api/kitchen/recipes/${made.json.id}`)).status).toBe(404);

  const trash = (await admin.get('/api/trash')).json as { id: number; area: string; label: string; gone_on: string }[];
  expect(trash).toHaveLength(1);
  expect(trash[0]).toMatchObject({ area: 'Recipes', label: 'Banana bread' });
  expect((await second.get('/api/trash')).json).toEqual([]);
  expect((await second.post(`/api/trash/${trash[0]!.id}/back`)).status).toBe(409);
  expect((await second.delete(`/api/trash/${trash[0]!.id}`)).status).toBe(404);

  expect((await admin.post(`/api/trash/${trash[0]!.id}/back`)).status).toBe(200);
  expect((await admin.get(`/api/kitchen/recipes/${made.json.id}`)).json).toEqual(before.json);
  expect((await admin.get('/api/trash')).json).toEqual([]);
});

it('deleting from the trash is for good', async () => {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  const made = await admin.post('/api/kitchen/recipes', { title: 'Toast', ingredients_text: '2 slices bread' });
  await admin.delete(`/api/kitchen/recipes/${made.json.id}`);
  const [entry] = (await admin.get('/api/trash')).json as { id: number }[];
  expect((await admin.delete(`/api/trash/${entry!.id}`)).status).toBe(200);
  expect((await admin.get('/api/trash')).json).toEqual([]);
  expect((await admin.post(`/api/trash/${entry!.id}/back`)).status).toBe(409);
});
