/** Day counts over the web addresses: the person's own day, sharing, what a kid and a helper may do, again today, and the trash. */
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
  async function ask(method: string, address: string, body?: unknown, day?: string) {
    const response = await fetch(base + address, {
      method, headers: { ...(session ? { Cookie: session } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(day ? { 'X-Local-Day': day } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) session = set.split(';')[0]!;
    const text = await response.text();
    return { status: response.status, json: response.headers.get('content-type') === 'application/json' ? JSON.parse(text) : undefined, text };
  }
  return {
    get: (address: string, day?: string) => ask('GET', address, undefined, day), post: (address: string, body?: unknown) => ask('POST', address, body),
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

it('adds, changes and removes one, and it comes back from the trash as it was', async () => {
  const admin = await owner();
  expect((await admin.get('/api/day-counters')).json).toEqual({ can_change: true, counters: [] });
  const made = await admin.post('/api/day-counters', { name: 'Haircut', day: '2026-08-20' });
  expect([made.status, made.json]).toMatchObject([201, { name: 'Haircut', when: 'since', n: 6, unit: 'week', just_me: true }]);
  expect((await admin.post('/api/day-counters', { name: 'Haircut' })).status).toBe(422);
  expect((await admin.post('/api/day-counters', { name: 'Haircut', day: 'soon' })).status).toBe(400);
  expect((await admin.put(`/api/day-counters/${made.json.id}`, { name: 'Trim', day: '2026-10-13' })).json).toMatchObject({ name: 'Trim', when: 'until', n: 12, unit: 'day', just_me: true });
  expect((await admin.delete(`/api/day-counters/${made.json.id}`)).status).toBe(204);
  expect((await admin.delete(`/api/day-counters/${made.json.id}`)).status).toBe(404);
  const [gone] = (await admin.get('/api/trash')).json as { id: number; label: string; area: string }[];
  expect(gone).toMatchObject({ label: 'Trim', area: 'Day counts' });
  expect((await admin.post(`/api/trash/${gone!.id}/back`)).status).toBe(200);
  expect((await admin.get('/api/day-counters')).json.counters).toMatchObject([{ id: made.json.id, name: 'Trim', day: '2026-10-13' }]);
  expect(errors).toEqual([]);
});

it('happened again today, and the undo is not in the trash', async () => {
  const admin = await owner();
  const { id } = (await admin.post('/api/day-counters', { name: 'Haircut', day: '2026-08-20' })).json;
  expect((await admin.post(`/api/day-counters/${id}/again`)).json).toMatchObject({ day: '2026-10-01', when: 'today', can_undo: true });
  expect((await admin.delete(`/api/day-counters/${id}/again`)).json).toMatchObject({ day: '2026-08-20', when: 'since', can_undo: false });
  expect((await admin.get('/api/trash')).json).toEqual([]);
});

it("goes by the day on the person's own screen, not the server's", async () => {
  const admin = await owner();
  await admin.post('/api/day-counters', { name: 'Trip', day: '2026-10-01' });
  const says = async (day: string) => { const [c] = (await admin.get('/api/day-counters', day)).json.counters; return [c.when, c.n]; };
  expect([await says('2026-09-30'), await says('2026-10-01'), await says('2026-10-02')]).toEqual([['until', 1], ['today', 0], ['since', 1]]);
  expect((await admin.get('/api/home', '2026-09-30')).json.counters).toMatchObject([{ name: 'Trip', when: 'until', n: 1 }]);
});

it('a kid looks at the shared ones only, and a helper reaches none', async () => {
  const admin = await owner();
  const kid = await signIn(admin, 'kid', 'hank');
  const helper = await signIn(admin, 'helper', 'hal');
  await admin.post('/api/day-counters', { name: 'Private', day: '2026-08-20' });
  const { id } = (await admin.post('/api/day-counters', { name: 'Beach trip', day: '2026-10-13', just_me: false })).json;
  const seen = (await kid.get('/api/day-counters')).json;
  expect([seen.can_change, seen.counters.map((c: { name: string }) => c.name)]).toEqual([false, ['Beach trip']]);
  for (const refused of [
    kid.post('/api/day-counters', { name: 'Mine', day: '2026-10-13' }), kid.put(`/api/day-counters/${id}`, { name: 'Mine', day: '2026-10-13' }),
    kid.delete(`/api/day-counters/${id}`), kid.post(`/api/day-counters/${id}/again`), kid.delete(`/api/day-counters/${id}/again`),
    helper.get('/api/day-counters'), helper.post('/api/day-counters', { name: 'Mine', day: '2026-10-13' }), visitor().get('/api/day-counters'),
  ]) expect((await refused).status).toBeGreaterThanOrEqual(401);
  expect((await admin.get('/api/day-counters')).json.counters).toHaveLength(2);
});
