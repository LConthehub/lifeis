/** Reading a shelf photo's spines over the web addresses, with a stand-in model: only the photo goes, nothing is saved until Save, a kid is refused. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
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
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-spines-'));
  errors.length = 0; asked.length = 0;
  // A stand-in AI: it keeps what it is sent and answers with two spines. No real service is called.
  const fetcher = async (url: string, _headers: Record<string, string>, send?: { body: string }) => {
    asked.push({ url, body: send?.body ?? '' });
    const body = { choices: [{ message: { content: '[{"title":"Maps of Nowhere","format":"Paperback","column":1},{"title":"Quiet Harbor Songs","format":"CD","type":"music","column":1},{"creator":"The Example Band","format":"Cassette","type":"music","column":2}]' } }] };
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

it('reads spines from a photo, matches them, saves in order, and refuses a kid', async () => {
  const owner = visitor();
  expect((await owner.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  const children = (await owner.post('/api/things/upkeep/members', { name: 'Charlie' })).json as { id: number; name: string }[];
  expect((await owner.post('/api/household/signins', { kind: 'kid', username: 'charlie', password: PASSWORD, child: children.find((c) => c.name === 'Charlie')!.id })).status).toBe(201);
  const den = ((await owner.post('/api/things/places', { name: 'Den' })).json as { id: number; name: string }[]).find((p) => p.name === 'Den')!.id;
  const tall = ((await owner.post('/api/things/places', { name: 'Tall shelf', parent_id: den })).json as { id: number; name: string }[]).find((p) => p.name === 'Tall shelf')!.id;
  await owner.post('/api/media', { type: 'book', title: 'Secret family stew', copy: { format: 'Paperback' } });
  await owner.post('/api/media', { type: 'book', title: 'Maps of Nowhere', copy: { format: 'Paperback', place_id: tall } });
  const photo = { type: 'image/jpeg', base64: '/9j/4AAQSkZJRg==' };

  expect((await owner.post('/api/assistant/read-spines', photo)).status).toBe(409);
  expect((await owner.put('/api/assistant', { enabled: true, url: 'http://localhost:1234/v1', model: 'stand-in' })).status).toBe(200);
  const read = await owner.post('/api/assistant/read-spines', photo);
  expect(read.status).toBe(200);
  expect(read.json.spines.map((s: { title: string }) => s.title)).toEqual(['Maps of Nowhere', 'Quiet Harbor Songs', '']);
  expect(read.json.spines[2]).toMatchObject({ creator: 'The Example Band', type: 'music', column: 2 });
  expect(read.json.note).toBeNull();
  expect(asked.at(-1)!.body).not.toContain('Secret family stew');

  const matched = await owner.post(`/api/media/shelves/${tall}/spines/match`, { spines: read.json.spines });
  expect(matched.status).toBe(200);
  expect(matched.json.spines[0].copy_id).not.toBeNull();
  expect(matched.json.spines[0]).toMatchObject({ status: 'match', column: 1 });
  expect(matched.json.spines[1]).toMatchObject({ copy_id: null, type: 'music', guess_format: 'CD', status: 'new' });
  expect(matched.json.spines[2]).toMatchObject({ copy_id: null, title: '', type: 'music', guess_format: 'Cassette', status: 'check', column: 2 });
  expect((await owner.get('/api/media/shelves')).json.items).toHaveLength(2);

  const saved = await owner.post(`/api/media/shelves/${tall}/spines`, { entries: [{ title: 'Quiet Harbor Songs', type: 'music', format: 'CD' }, { copy_id: matched.json.spines[0].copy_id }] });
  expect(saved.status).toBe(200);
  const titles = new Map<number, string>(saved.json.items.map((i: { copy_id: number; title: string }) => [i.copy_id, i.title]));
  expect(saved.json.spots.find((s: { place_id: number }) => s.place_id === tall).copies.map((c: number) => titles.get(c))).toEqual(['Quiet Harbor Songs', 'Maps of Nowhere']);

  // A new one with no title is refused until it has one.
  expect((await owner.post(`/api/media/shelves/${tall}/spines`, { entries: [{ title: '', creator: 'The Example Band', type: 'music', format: 'Cassette' }] })).status).toBe(400);
  const typed = await owner.post(`/api/media/shelves/${tall}/spines`, { entries: [{ title: 'Typed Title', creator: 'The Example Band', type: 'music', format: 'Cassette' }] });
  expect(typed.status).toBe(200);
  expect(typed.json.items.find((i: { title: string }) => i.title === 'Typed Title')).toMatchObject({ type: 'music', format: 'Cassette' });

  const kid = visitor();
  expect((await kid.post('/api/auth/login', { username: 'charlie', password: PASSWORD })).status).toBe(200);
  expect((await kid.post(`/api/media/shelves/${tall}/spines/match`, { spines: [] })).status).toBe(403);
  expect((await kid.post(`/api/media/shelves/${tall}/spines`, { entries: [{ copy_id: 1 }] })).status).toBe(403);
});
