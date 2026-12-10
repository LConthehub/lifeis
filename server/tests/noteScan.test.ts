/** Scan a note over the web addresses: who may read and add, the grocery add, jottings, and the AI reading with a stand-in. */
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
type Asked = { url: string; body: { messages?: { content: unknown }[] } };
const asked: Asked[] = [];
let said = 'milk\n2 lb chicken thighs\neggs';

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
    return { status: response.status, json: response.headers.get('content-type')?.startsWith('application/json') ? JSON.parse(text) : undefined, text };
  }
  return { get: (a: string) => ask('GET', a), post: (a: string, b?: unknown) => ask('POST', a, b), put: (a: string, b?: unknown) => ask('PUT', a, b) };
}
type Someone = ReturnType<typeof visitor>;
const signIn = async (username: string) => { const v = visitor(); expect((await v.post('/api/auth/login', { username, password: PASSWORD })).status).toBe(200); return v; };

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-test-'));
  errors.length = 0; asked.length = 0;
  // A stand-in for the person's model: it keeps what it is sent and answers with the note's words. No real service is called.
  const fetcher = async (url: string, _headers: Record<string, string>, send?: { body: string }) => {
    asked.push({ url, body: JSON.parse(send?.body ?? '{}') });
    const body = { choices: [{ message: { content: said } }] };
    return { status: 200, type: 'application/json', json: async () => body, bytes: async () => new Uint8Array() };
  };
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, clock: () => new Date(2046, 2, 5, 12, 0, 0), assistant: { fetcher: fetcher as never, sealer: vault(path.join(folder, 'keys'), 'assistant') }, onError: (problem) => errors.push(problem) }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

async function household(): Promise<{ owner: Someone; hank: Someone; kid: Someone; helper: Someone }> {
  const owner = visitor();
  expect((await owner.post('/api/auth/setup', { username: 'owner', password: PASSWORD })).status).toBe(201);
  expect((await owner.post('/api/users', { username: 'hank', password: PASSWORD })).status).toBe(201);
  const children = (await owner.post('/api/things/upkeep/members', { name: 'Charlie' })).json as { id: number; name: string }[];
  expect((await owner.post('/api/household/signins', { kind: 'kid', username: 'charlie', password: PASSWORD, child: children.find((c) => c.name === 'Charlie')!.id })).status).toBe(201);
  expect((await owner.post('/api/household/signins', { kind: 'helper', username: 'loretta', password: PASSWORD, name: 'Loretta' })).status).toBe(201);
  return { owner, hank: await signIn('hank'), kid: await signIn('charlie'), helper: await signIn('loretta') };
}

it('reads a typed or read note into lines and a guess, adding nothing', async () => {
  const { owner } = await household();
  const food = await owner.post('/api/kitchen/grocery/note/read', { text: 'milk, 2 lb chicken thighs, eggs, black beans' });
  expect(food.status).toBe(200);
  expect(food.json).toEqual({ kind: 'groceries', lines: ['milk', '2 lb chicken thighs', 'eggs', 'black beans'] });
  const chores = await owner.post('/api/kitchen/grocery/note/read', { text: '- call the vet\n- fix the porch light\n- return library books' });
  expect(chores.json).toEqual({ kind: 'todo', lines: ['call the vet', 'fix the porch light', 'return library books'] });
  expect((await owner.get('/api/kitchen/grocery')).json).toEqual([]);
  expect((await owner.get('/api/jottings')).json).toEqual([]);
});

it('groceries go through the normal add, and to-dos go on the person\'s own jottings', async () => {
  const { owner, hank } = await household();
  const added = await owner.post('/api/kitchen/grocery/paste', { lines: ['milk', '2 lb chicken thighs', 'eggs'] });
  expect(added.status).toBe(201);
  expect(added.json).toMatchObject({ added: 3, already: 0 });
  const list = (await owner.get('/api/kitchen/grocery')).json as { label: string; quantity: number | null; unit: string | null }[];
  expect(list.find((g) => /chicken/.test(g.label))).toMatchObject({ quantity: 2, unit: 'lb' });
  // A line already on the list is not doubled.
  expect((await owner.post('/api/kitchen/grocery/paste', { lines: ['milk'] })).json).toMatchObject({ added: 0, already: 1 });
  expect((await owner.post('/api/jottings', { text: 'call the vet' })).status).toBe(201);
  expect(((await owner.get('/api/jottings')).json as { text: string }[]).map((j) => j.text)).toEqual(['call the vet']);
  // Another adult reads and adds on their own, and sees none of the owner's jottings.
  expect((await hank.post('/api/kitchen/grocery/note/read', { text: 'bread' })).status).toBe(200);
  expect((await hank.get('/api/jottings')).json).toEqual([]);
});

it('only adults scan a note: a kid and a helper are refused, and nothing is added', async () => {
  const { kid, helper, owner } = await household();
  for (const who of [kid, helper]) {
    expect((await who.post('/api/kitchen/grocery/note/read', { text: 'milk' })).status).toBe(403);
    expect((await who.post('/api/assistant/read-note', { type: 'image/jpeg', base64: 'AAAA' })).status).toBe(403);
    expect((await who.post('/api/jottings', { text: 'milk' })).status).toBe(403);
  }
  expect((await helper.post('/api/kitchen/grocery/paste', { lines: ['milk'] })).status).toBe(403);
  expect((await owner.get('/api/kitchen/grocery')).json).toEqual([]);
});

it('the AI reads a photo only when the person turned it on, sends the photo alone, and keeps nothing', async () => {
  const { owner } = await household();
  const photo = { type: 'image/jpeg', base64: '/9j/4AAQSkZJRg==' };
  expect((await owner.post('/api/assistant/read-note', photo)).status).toBe(409);
  expect(asked).toHaveLength(0);
  await owner.post('/api/kitchen/grocery', { label: 'Secret pickles' });
  expect((await owner.put('/api/assistant', { enabled: true, url: 'http://host.docker.internal:1234/v1', model: 'a-model-that-sees' })).status).toBe(200);
  const got = await owner.post('/api/assistant/read-note', photo);
  expect(got.status).toBe(200);
  expect(got.json).toEqual({ text: 'milk\n2 lb chicken thighs\neggs' });
  expect(asked).toHaveLength(1);
  expect(asked[0]!.url).toBe('http://host.docker.internal:1234/v1/chat/completions');
  const content = asked[0]!.body.messages![0]!.content as { type: string; image_url?: { url: string } }[];
  expect(content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' } });
  expect(JSON.stringify(asked[0]!.body)).not.toContain('Secret pickles');
  // The read words then go through the same look as typed ones, and nothing was added by reading.
  expect((await owner.post('/api/kitchen/grocery/note/read', { text: (got.json as { text: string }).text })).json).toMatchObject({ kind: 'groceries' });
  expect(((await owner.get('/api/kitchen/grocery')).json as { label: string }[]).map((g) => g.label)).toEqual(['Secret pickles']);
  // Nothing readable, or not a photo: said plainly.
  said = 'NOTHING';
  expect((await owner.post('/api/assistant/read-note', photo)).json.detail).toMatch(/couldn't read a note/);
  expect((await owner.post('/api/assistant/read-note', { type: 'application/pdf', base64: 'AAAA' })).status).toBe(400);
});
