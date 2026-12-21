/** Typed words kept, over HTTP: the same-name lookup that "Fill this place" and packing use, and a saved thing's kind changed. */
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
    return { status: response.status, json: response.headers.get('content-type') === 'application/json' ? JSON.parse(text) : undefined };
  }
  return {
    get: (a: string) => ask('GET', a), post: (a: string, b?: unknown) => ask('POST', a, b ?? {}), put: (a: string, b?: unknown) => ask('PUT', a, b ?? {}), delete: (a: string) => ask('DELETE', a),
  };
}
type Visitor = ReturnType<typeof visitor>;

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-typed-'));
  errors.length = 0;
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, idleMinutes: 0, clock: () => new Date('2046-03-05T12:00:00Z'), onError: (problem) => errors.push(problem) }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

async function signedIn(username: string): Promise<Visitor> {
  const v = visitor();
  expect([username, (await v.post('/api/auth/login', { username, password: PASSWORD })).status]).toEqual([username, 200]);
  return v;
}


it('finds what is already owned under a typed name, then moves it instead of adding a copy', async () => {
  const me = visitor();
  expect((await me.post('/api/auth/setup', { username: 'owner', password: PASSWORD })).status).toBe(201);
  const kinds = (await me.post('/api/things/kinds', { name: 'Kitchen things' })).json as { id: number }[];
  const kind = kinds[0]!.id;
  const places = (await me.post('/api/things/places', { name: 'Pantry' })).json as { id: number; name: string }[];
  const pantry = places.find((p) => p.name === 'Pantry')!.id;
  const oven = (await me.post('/api/things/items', { kind_id: kind, name: 'Dutch oven' })).json;
  expect((await me.get('/api/things/same-name?name=dutch%20OVEN')).json.map((i: { id: number }) => i.id)).toEqual([oven.id]);
  expect((await me.get('/api/things/same-name?name=Wok')).json).toEqual([]);
  expect((await me.get('/api/things/same-name?name=%20')).status).toBe(422);
  expect((await me.post(`/api/things/items/${oven.id}/move`, { place_id: pantry })).status).toBe(200);
  expect((await me.get('/api/things/items')).json).toHaveLength(1);
});

it('changes a saved thing\'s kind and keeps what the new kind does not have', async () => {
  const me = visitor();
  expect((await me.post('/api/auth/setup', { username: 'owner', password: PASSWORD })).status).toBe(201);
  const machines = ((await me.post('/api/things/kinds', { name: 'Machines', fields: [{ name: 'Voltage', type: 'number' }] })).json as { id: number; name: string; fields: { id: number }[] }[]).find((k) => k.name === 'Machines')!;
  const tools = ((await me.post('/api/things/kinds', { name: 'Tools', fields: [{ name: 'Lent to', type: 'text' }] })).json as { id: number; name: string; fields: { id: number }[] }[]).find((k) => k.name === 'Tools')!;
  const saw = (await me.post('/api/things/items', { kind_id: machines.id, name: 'Saw', values: { [machines.fields[0]!.id]: 120 } })).json;
  const moved = await me.put(`/api/things/items/${saw.id}`, { name: 'Saw', kind_id: tools.id, values: { [tools.fields[0]!.id]: 'Sam' } });
  expect(moved.status).toBe(200);
  expect(moved.json).toMatchObject({ kind_id: tools.id, own_fields: [{ name: 'Voltage', value: '120' }], values: { [tools.fields[0]!.id]: 'Sam' } });
  expect((await me.put(`/api/things/items/${saw.id}`, { name: 'Saw', kind_id: 999999 })).status).toBe(404);
});
