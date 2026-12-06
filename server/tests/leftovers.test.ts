/** Leftovers over the web addresses: saved, listed, changed, planned, closed, and deleted into the trash. */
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

it('a leftover is saved, listed soonest first, changed, put on the plan, and closed', async () => {
  const me = visitor();
  expect((await me.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  expect((await me.get('/api/kitchen/leftovers')).json).toEqual([]);
  const recipe = await me.post('/api/kitchen/recipes', { title: 'Chili', ingredients_text: '2 cups beans' });
  const chili = await me.post('/api/kitchen/leftovers', { recipe_id: recipe.json.id, portions: 4 });
  expect(chili.status).toBe(201);
  expect(chili.json).toMatchObject({ label: 'Chili', made_on: '2046-03-05', eat_by: '2046-03-08', days_left: 3, as_food: false });
  const fish = await me.post('/api/kitchen/leftovers', { label: 'Salmon', keep_days: 2 });
  expect(fish.json.eat_by).toBe('2046-03-07');
  expect(((await me.get('/api/kitchen/leftovers')).json as { label: string }[]).map((l) => l.label)).toEqual(['Salmon', 'Chili']);
  expect((await me.post('/api/kitchen/leftovers', { label: '' })).status).toBe(400);
  expect((await me.post('/api/kitchen/leftovers', { label: 'Pie', keep_days: 'two' })).status).toBe(422);

  expect((await me.put(`/api/kitchen/leftovers/${chili.json.id}`, { keep_days: 5 })).json.eat_by).toBe('2046-03-10');
  const meal = await me.post('/api/kitchen/plan', { day: '2046-03-06', meal: 'dinner', leftover_id: chili.json.id });
  expect(meal.status).toBe(201);
  expect(meal.json).toMatchObject({ title: 'Chili', leftover: true, leftover_id: chili.json.id });
  expect((await me.post('/api/kitchen/plan', { day: '2046-03-06', leftover_id: 99999 })).status).toBe(404);
  expect((await me.post(`/api/kitchen/plan/${meal.json.id}/cooked`)).status).toBe(200);
  expect(((await me.get('/api/kitchen/leftovers')).json as { label: string }[]).map((l) => l.label)).toEqual(['Salmon']);

  expect((await me.post(`/api/kitchen/leftovers/${fish.json.id}/close`, { outcome: 'burned' })).status).toBe(400);
  expect((await me.post(`/api/kitchen/leftovers/${fish.json.id}/close`, { outcome: 'tossed' })).json).toMatchObject({ outcome: 'tossed', closed_on: '2046-03-05' });
  expect((await me.get('/api/kitchen/leftovers')).json).toEqual([]);
});

it('a leftover that counts as a food shows in the pantry, and deleting the pantry row closes it as used', async () => {
  const me = visitor();
  expect((await me.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  const made = await me.post('/api/kitchen/leftovers', { label: 'Roast chicken', as_food: true, food_name: 'cooked chicken', food_quantity: 3, food_unit: 'cup' });
  expect(made.status).toBe(201);
  expect(made.json).toMatchObject({ as_food: true, food_name: 'cooked chicken', eat_by: '2046-03-08' });
  const pantry = (await me.get('/api/kitchen/pantry')).json.items as { id: number; name: string; quantity: number; expires_on: string }[];
  expect(pantry.find((p) => p.name === 'cooked chicken')).toMatchObject({ id: made.json.pantry_id, quantity: 3, expires_on: '2046-03-08' });
  expect((await me.delete(`/api/kitchen/pantry/${made.json.pantry_id}`)).status).toBe(204);
  expect((await me.get('/api/kitchen/leftovers')).json).toEqual([]);
});

it('a deleted leftover is in the trash for 30 days and comes back whole', async () => {
  const me = visitor();
  expect((await me.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  const made = await me.post('/api/kitchen/leftovers', { label: 'Lasagna', portions: 6 });
  expect((await me.delete(`/api/kitchen/leftovers/${made.json.id}`)).status).toBe(204);
  expect((await me.get('/api/kitchen/leftovers')).json).toEqual([]);
  const trash = (await me.get('/api/trash')).json as { id: number; area: string; label: string }[];
  expect(trash).toHaveLength(1);
  expect(trash[0]).toMatchObject({ area: 'Pantry', label: 'Lasagna' });
  expect((await me.post(`/api/trash/${trash[0]!.id}/back`)).status).toBe(200);
  expect(((await me.get('/api/kitchen/leftovers')).json as { label: string; portions: number }[]).map((l) => [l.label, l.portions])).toEqual([['Lasagna', 6]]);
});
