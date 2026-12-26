/** Meters over the web addresses: the question a reading that doesn't follow on gets, who may see them, the trash, and the page's own copies of the units. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { METER_UNITS, UNIT_WORDS } from '../../core/src/meters.ts';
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

it('logs, asks what happened, and sends both kinds of delete to the trash', async () => {
  const admin = await owner();
  const made = await admin.post('/api/meters', { kind: 'power', name: 'Power', unit: 'kwh' });
  expect(made.status).toBe(201);
  const at = `/api/meters/${made.json.id}`;
  expect((await admin.post(`${at}/readings`, { value: 99900, day: '2026-09-01' })).status).toBe(201);
  const asked = await admin.post(`${at}/readings`, { value: 100.5, day: '2026-09-11' });
  expect([asked.status, asked.json]).toMatchObject([200, { saved: false, question: { why: 'lower', value: 99900 }, meter: { reading_count: 1 } }]);
  const done = await admin.post(`${at}/readings`, { value: 100.5, day: '2026-09-11', happened: 'rolled', highest: 99999 });
  expect([done.status, done.json.meter.readings[0]]).toMatchObject([201, { use: 200.5, per_day: 20.05 }]);
  // Today is filled in, a day that has not come is refused, and so is no number at all.
  expect((await admin.post(`${at}/readings`, { value: 300 })).json.meter.last).toMatchObject({ day: '2026-10-01', value: 300 });
  expect((await admin.post(`${at}/readings`, { value: 400, day: '2026-10-02' })).status).toBe(400);
  expect((await admin.post(`${at}/readings`, { day: '2026-10-01' })).status).toBe(422);
  const reading = done.json.meter.readings[0].id;
  expect((await admin.put(`/api/meters/readings/${reading}`, { value: 101, day: '2026-09-12' })).json.meter.readings[1]).toMatchObject({ value: 101, day: '2026-09-12', restart: 'rolled' });
  expect((await admin.put(at, { kind: 'power', name: 'House power', unit: 'kwh' })).json).toMatchObject({ name: 'House power', reading_count: 3 });
  expect((await admin.post(`${at}/seen`)).status).toBe(200);
  expect((await admin.delete(`/api/meters/readings/${reading}`)).status).toBe(200);
  expect((await admin.get(at)).json.reading_count).toBe(2);
  expect((await admin.delete(at)).status).toBe(204);
  expect((await admin.get(at)).status).toBe(404);
  const trash = (await admin.get('/api/trash')).json;
  const list = trash.items ?? trash;
  expect(list.map((t: { label: string }) => t.label)).toEqual(['House power', 'House power on 2026-09-12']);
  for (const t of list) expect((await admin.post(`/api/trash/${t.id}/back`)).status).toBe(200);
  expect((await admin.get(at)).json).toMatchObject({ reading_count: 3 });
});

it('is for every adult, and not for a kid, a helper or a visitor', async () => {
  const admin = await owner();
  const { id } = (await admin.post('/api/meters', { kind: 'water', name: 'Water', unit: 'gal' })).json;
  for (const who of [await signIn(admin, 'kid', 'hank'), await signIn(admin, 'helper', 'hal')]) {
    expect((await who.get('/api/meters')).status).toBe(403);
    expect((await who.get(`/api/meters/${id}`)).status).toBe(403);
    expect((await who.post(`/api/meters/${id}/readings`, { value: 5 })).status).toBe(403);
    expect((await who.delete(`/api/meters/${id}`)).status).toBe(403);
  }
  expect((await visitor().get('/api/meters')).status).toBe(401);
});

it('has the same units on the page as in core', () => {
  // A page never imports from core, so Meters.jsx has its own copy.
  const page = readFileSync(new URL('../../frontend/src/pages/Meters.jsx', import.meta.url), 'utf8');
  const copy = (name: string) => new Function(`return ${new RegExp(`export const ${name} = (\\{.*\\});`).exec(page)![1]}`)();
  expect(copy('METER_UNITS')).toEqual(METER_UNITS);
  expect(copy('UNIT_WORDS')).toEqual(UNIT_WORDS);
});
