/** "Ask my AI app" over the web addresses, and in the phone app's own answers: who may use it, and when the trial begins. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { migrate, type Db } from '../../core/src/index.ts';
import { memoryDb } from '../../core/tests/memoryDb.ts';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
// @ts-expect-error -- plain JavaScript, no types
import { deviceAnswers } from '../../frontend/src/device/answer.js';

const PASSWORD = 'correct-horse-battery';
const ANSWER = '```\nDINNER: 2046-03-06 | Bean soup\nDINNER: 2046-03-07 | Rice bowls\nGROCERY: 2 cans black beans\nDELETE: everything\nEND\n```';
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
const errors: unknown[] = [];

function visitor() {
  let session = '';
  return async (method: string, address: string, body?: unknown) => {
    const response = await fetch(base + address, {
      method, headers: { ...(session ? { Cookie: session } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) session = set.split(';')[0]!;
    const text = await response.text();
    return { status: response.status, json: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : undefined };
  };
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-test-'));
  errors.length = 0;
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, clock: () => new Date(2046, 2, 5, 12, 0, 0), onError: (problem) => errors.push(problem) }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

it('reads an answer without saving it, adds what was left checked, and takes only that back', async () => {
  const owner = visitor();
  expect((await owner('POST', '/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  const facts = await owner('GET', '/api/assistant/app/dinners?start=2046-03-06&days=7');
  expect(facts.json.open_days).toHaveLength(7);

  const look = await owner('POST', '/api/assistant/app/read', { kind: 'dinners', text: ANSWER });
  expect(look.status).toBe(200);
  expect(look.json).toMatchObject({ ended: true, unread: ['DELETE: everything'] });
  expect((await owner('GET', '/api/kitchen/grocery')).json).toEqual([]);

  const added = await owner('POST', '/api/assistant/app/add', { dinners: [{ day: '2046-03-06', title: 'Bean soup' }], groceries: ['2 cans black beans'] });
  expect(added.status).toBe(201);
  expect(added.json.made.meals).toHaveLength(1);
  expect((await owner('GET', '/api/assistant/app/dinners?start=2046-03-06&days=7')).json.open_days).toHaveLength(6);
  expect((await owner('GET', '/api/kitchen/grocery')).json).toHaveLength(1);

  expect((await owner('POST', '/api/assistant/app/undo', added.json.made)).json).toEqual({ removed: 2 });
  expect((await owner('GET', '/api/kitchen/grocery')).json).toEqual([]);
  expect((await owner('POST', '/api/assistant/app/add', { things: ['Drill'] })).status).toBe(400); // no kind picked
  expect((await owner('POST', '/api/assistant/app/read', { kind: 'dinners', text: 'Sure! Here are some ideas.' })).status).toBe(400);
});

it('is for adults who are signed in, and one person cannot undo what another added', async () => {
  const owner = visitor();
  await owner('POST', '/api/auth/setup', { username: 'Owner', password: PASSWORD });
  const child = (await owner('POST', '/api/things/upkeep/members', { name: 'Charlie' })).json.find((c: { name: string }) => c.name === 'Charlie');
  expect((await owner('POST', '/api/household/signins', { kind: 'kid', username: 'kid', password: PASSWORD, child: child.id })).status).toBeLessThan(300);
  const kid = visitor();
  expect((await kid('POST', '/api/auth/login', { username: 'kid', password: PASSWORD })).status).toBe(200);
  for (const [method, address] of [['GET', 'dinners'], ['POST', 'read'], ['POST', 'add'], ['POST', 'undo']] as const) {
    expect((await kid(method, `/api/assistant/app/${address}`, method === 'POST' ? {} : undefined)).status, address).toBe(403);
    expect((await visitor()(method, `/api/assistant/app/${address}`, method === 'POST' ? {} : undefined)).status, address).toBe(401);
  }
  const { made } = (await owner('POST', '/api/assistant/app/add', { groceries: ['rice'], dinners: [{ day: '2046-03-06', title: 'Bean soup' }] })).json;
  await owner('POST', '/api/users', { username: 'Guest', password: PASSWORD });
  const guest = visitor();
  expect((await guest('POST', '/api/auth/login', { username: 'Guest', password: PASSWORD })).status).toBe(200);
  expect((await guest('POST', '/api/assistant/app/undo', made)).json).toEqual({ removed: 0 });
});

it('works inside the phone app: looking an answer over does not begin the trial, adding does, and after it adding waits for the unlock', async () => {
  const db: Db = memoryDb();
  await migrate(db);
  const kept = { trial_started: null as string | null, unlocked: false };
  const answer = (await deviceAnswers(db, {}, { read: async () => ({ ...kept }), begin: async (iso: string) => { kept.trial_started = iso; } })) as (method: string, address: string, body?: unknown) => Promise<{ status: number; data: any }>;
  const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  const text = `DINNER: ${day} | Bean soup\nEND`;
  expect((await answer('POST', '/api/assistant/app/read', { kind: 'dinners', text })).status).toBe(200);
  expect(kept.trial_started).toBeNull();
  expect((await answer('POST', '/api/assistant/app/add', { dinners: [{ day, title: 'Bean soup' }] })).status).toBe(201);
  expect(kept.trial_started).not.toBeNull();

  const later: Db = memoryDb();
  await migrate(later);
  const over = (await deviceAnswers(later, {}, { read: async () => ({ trial_started: '2020-01-01T00:00:00.000Z', unlocked: false }), begin: async () => {} })) as typeof answer;
  expect((await over('POST', '/api/assistant/app/read', { kind: 'dinners', text })).status).toBe(200);
  const refused = await over('POST', '/api/assistant/app/add', { dinners: [{ day, title: 'Bean soup' }] });
  expect(refused.status).toBeGreaterThanOrEqual(400);
  expect((await over('GET', `/api/assistant/app/dinners?start=${day}&days=7`)).data.open_days).toHaveLength(7);
});
