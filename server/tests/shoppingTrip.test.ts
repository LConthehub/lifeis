/** Shopping for a real trip over the web addresses: which meals need each line, keeping a flagged line, the pay period plan and money kept out of the budget. */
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

it('a line says which meal needs it, a flagged line can be kept, and the pay period counts what is not kept out', async () => {
  const me = visitor();
  expect((await me.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  const pie = (await me.post('/api/kitchen/recipes', { title: 'Tamale pie', servings: 4, ingredients_text: '2 cups masa' })).json;
  const meal = (await me.post('/api/kitchen/plan', { day: '2046-03-07', recipe_id: pie.id })).json;
  const list = (await me.post('/api/kitchen/grocery', { label: 'masa' })).json;
  const masa = list.find((g: { label: string }) => g.label === 'masa');
  const needs = (await me.get('/api/kitchen/grocery/needs')).json;
  expect(needs).toEqual([{ id: masa.id, meals: [{ id: meal.id, title: 'Tamale pie', day: '2046-03-07', meal: 'dinner' }], stale: null, since: '2046-03-05' }]);
  expect((await me.delete(`/api/kitchen/plan/${meal.id}`)).status).toBe(204);
  expect((await me.get('/api/kitchen/grocery/needs')).json[0].stale).toBe('meal_gone');
  expect((await me.post(`/api/kitchen/grocery/${masa.id}/keep`)).json[0].stale).toBeNull();
  expect((await me.post('/api/kitchen/grocery/99999/keep')).status).toBe(404);

  expect((await me.put('/api/shopping/period', { cents: 20000, days: 14, start: '2046-03-01' })).json.period).toMatchObject({ from: '2046-03-01', to: '2046-03-14', left_cents: 20000 });
  expect((await me.put('/api/shopping/period', { days: 14 })).status).toBe(422);
  await me.post(`/api/kitchen/grocery/${masa.id}/tick`, { done: true, put_away: false });
  await me.put(`/api/shopping/prices/${masa.id}`, { cents: 300 });
  const marked = (await me.put(`/api/shopping/marks/${masa.id}`, { off_budget: true })).json;
  expect(marked.trip.outside_cents).toBe(300);
  expect(marked.period.left_cents).toBe(20000);
  expect((await me.put('/api/shopping/period', { cents: null })).json.period).toBeNull();
});
