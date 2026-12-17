/** Plan 2 weeks over the web addresses: adults only, the no-AI list is free after a trial, the AI draft is locked after one. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { decide, isPaidPath, type Access } from '../../core/src/index.ts';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { refusal } from '../src/kinds.ts';
import { vault } from '../src/vault.ts';

const PASSWORD = 'correct-horse-battery';
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
const errors: unknown[] = [];
const asked: { url: string; body: string }[] = [];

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
  return { get: (a: string) => ask('GET', a), post: (a: string, b?: unknown) => ask('POST', a, b ?? {}), put: (a: string, b?: unknown) => ask('PUT', a, b ?? {}) };
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-two-weeks-'));
  errors.length = 0; asked.length = 0;
  // A stand-in AI: it keeps what it is sent and answers with a plan. No real service is called.
  const fetcher = async (url: string, _headers: Record<string, string>, send?: { body: string }) => {
    asked.push({ url, body: send?.body ?? '' });
    const body = { choices: [{ message: { content: '{"dinners":[{"day":"2046-03-06","dinner":"Chicken and rice"},{"day":"2046-03-07","dinner":"Pasta night"}]}' } }] };
    return { status: 200, type: 'application/json', json: async () => body, bytes: async () => new Uint8Array() };
  };
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, clock: () => new Date(2046, 2, 5, 12, 0, 0), assistant: { fetcher: fetcher as never, sealer: vault(path.join(folder, 'keys'), 'assistant') }, onError: (p) => errors.push(p) }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

it('an adult picks, sees gaps and puts dinners on the Week; a kid and a helper are refused everywhere', async () => {
  const owner = visitor();
  expect((await owner.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  const children = (await owner.post('/api/things/upkeep/members', { name: 'Charlie' })).json as { id: number; name: string }[];
  expect((await owner.post('/api/household/signins', { kind: 'kid', username: 'charlie', password: PASSWORD, child: children.find((c) => c.name === 'Charlie')!.id })).status).toBe(201);
  expect((await owner.post('/api/household/signins', { kind: 'helper', username: 'loretta', password: PASSWORD, name: 'Loretta' })).status).toBe(201);

  await owner.put('/api/kitchen/pantry', { name: 'chicken thighs', quantity: 2, unit: 'lb' });
  await owner.put('/api/kitchen/pantry', { name: 'rice', quantity: 2, unit: 'lb' });
  const recipe = (await owner.post('/api/kitchen/recipes', { title: 'Chicken and rice', ingredients_text: '1 lb chicken thighs\n1 cup rice\n1 lemon', steps_text: 'Cook.' })).json as { id: number };
  const picker = await owner.get('/api/kitchen/two-weeks');
  expect(picker.status).toBe(200);
  expect(picker.json.start).toBe('2046-03-06');
  expect(picker.json.recipes.map((r: { title: string; missing: string[] }) => [r.title, r.missing])).toEqual([['Chicken and rice', ['lemon']]]);
  expect((await owner.post('/api/kitchen/two-weeks/gaps', { recipe_ids: [recipe.id, recipe.id] })).json).toEqual({ dinners: 2, from_recipes: 2, no_protein: 0, short: [{ name: 'lemon', recipes: 1 }] });
  expect((await owner.post('/api/kitchen/two-weeks/put', { dinners: [{ day: '2046-03-06', recipe_id: recipe.id }, { day: '2046-03-07', title: 'Tacos' }] })).json).toEqual({ added: 2, skipped: [] });
  expect((await owner.post('/api/kitchen/two-weeks/put', { dinners: [{ day: '2046-03-06', recipe_id: recipe.id }] })).json).toEqual({ added: 0, skipped: ['2046-03-06'] });
  // Nothing went on the grocery list.
  expect((await owner.get('/api/kitchen/grocery')).json).toEqual([]);

  for (const who of ['charlie', 'loretta']) {
    const other = visitor();
    expect((await other.post('/api/auth/login', { username: who, password: PASSWORD })).status).toBe(200);
    for (const [method, address] of [['GET', '/api/kitchen/two-weeks'], ['POST', '/api/kitchen/two-weeks/gaps'], ['POST', '/api/kitchen/two-weeks/put'], ['POST', '/api/assistant/two-weeks']] as const) {
      const got = method === 'GET' ? await other.get(address) : await other.post(address, {});
      expect([who, address, got.status]).toEqual([who, address, 403]);
    }
    // A kid still sees the Week as before.
    if (who === 'charlie') expect((await other.get('/api/kitchen/plan?start=2046-03-06&days=7')).status).toBe(200);
  }
  expect(refusal('kid', 'GET', '/api/kitchen/two-weeks', [])).toBe('This part is for adults.');
});

it('the AI draft needs the assistant turned on, shows a draft only, and sends no recipe steps or notes', async () => {
  const owner = visitor();
  await owner.post('/api/auth/setup', { username: 'Owner', password: PASSWORD });
  await owner.put('/api/kitchen/pantry', { name: 'rice', quantity: 2, unit: 'lb' });
  await owner.post('/api/kitchen/recipes', { title: 'Chicken and rice', ingredients_text: '1 cup rice', steps_text: 'STEP WORDS', notes: 'NOTE WORDS' });
  expect((await owner.post('/api/assistant/two-weeks', {})).status).toBe(409);
  expect((await owner.put('/api/assistant', { enabled: true, url: 'http://localhost:1234/v1', model: 'stand-in' })).status).toBe(200);
  const got = await owner.post('/api/assistant/two-weeks', {});
  expect(got.status).toBe(200);
  expect(got.json.draft).toEqual([{ day: '2046-03-06', title: 'Chicken and rice', recipe_id: expect.any(Number) }, { day: '2046-03-07', title: 'Pasta night', recipe_id: null }]);
  expect(asked[0]!.url).toBe('http://localhost:1234/v1/chat/completions');
  expect(asked[0]!.body).not.toMatch(/STEP WORDS|NOTE WORDS/);
  expect((await owner.get('/api/kitchen/plan?start=2046-03-06&days=14')).json).toEqual([]);
});

it('after the trial ends, the AI draft is locked like other AI features, and so is filling in two weeks; looking at them is not', () => {
  const ended: Access = { state: 'ended', days_left: 0, trial_days: 14, price: '$14.99' };
  const trial: Access = { ...ended, state: 'trial', days_left: 3 };
  expect(isPaidPath('/api/assistant/two-weeks')).toBe(true);
  expect(decide(ended, 'POST', '/api/assistant/two-weeks')).toBe('read_only');
  expect(decide(trial, 'POST', '/api/assistant/two-weeks')).toBe('go');
  // Planning two weeks is part of the unlock (owner, Dec 12, 2026): it can still be looked at, and nothing planned goes away.
  expect(decide(ended, 'GET', '/api/kitchen/two-weeks')).toBe('go');
  for (const paid of ['/api/kitchen/two-weeks/gaps', '/api/kitchen/two-weeks/put']) {
    expect(decide(ended, 'POST', paid)).toBe('read_only');
    expect(decide(trial, 'POST', paid)).toBe('go');
  }
});

it('plans 1 week or 2, and the first trip list of a 2 week plan is offered', async () => {
  const owner = visitor();
  await owner.post('/api/auth/setup', { username: 'Owner', password: PASSWORD });
  expect((await owner.get('/api/kitchen/two-weeks?days=7')).json.days).toHaveLength(7);
  expect((await owner.get('/api/kitchen/two-weeks')).json.days).toHaveLength(14);
  expect((await owner.get('/api/kitchen/two-weeks?days=10')).status).toBe(400);
  expect((await owner.get('/api/kitchen/plan/needs?start=2046-03-06&days=14&trip=first')).status).toBe(200);
  expect((await owner.get('/api/kitchen/plan/needs?start=2046-03-06&days=14&trip=later')).status).toBe(400);
  expect((await owner.post('/api/kitchen/grocery/from-plan', { start: '2046-03-06', days: 14, trip: 'first' })).status).toBe(200);
  expect(errors).toEqual([]);
});
