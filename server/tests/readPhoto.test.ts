/** "What is this a photo of?" over the web addresses: who may ask, the stand-in model's answers, and the trial. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { accessNow, decide, isPaidPath } from '../../core/src/access.ts';
import { vault } from '../src/vault.ts';

const PASSWORD = 'correct-horse-battery';
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
const errors: unknown[] = [];
type Asked = { url: string; body: { messages?: { content: unknown }[] } };
const asked: Asked[] = [];
let said = JSON.stringify({ kind: 'receipt', text: 'CORNER MARKET\nMILK 3.49\nTOTAL 3.49' });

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

it('only adults ask: a kid and a helper are refused, and nothing is sent', async () => {
  const { kid, helper } = await household();
  for (const who of [kid, helper]) expect((await who.post('/api/assistant/read-photo', { type: 'image/jpeg', base64: 'AAAA' })).status).toBe(403);
  expect(asked).toHaveLength(0);
});

it('the model is asked only when the person turned it on, with the photo alone, and nothing is kept or added', async () => {
  const { owner } = await household();
  const photo = { type: 'image/jpeg', base64: '/9j/4AAQSkZJRg==' };
  expect((await owner.post('/api/assistant/read-photo', photo)).status).toBe(409);
  expect(asked).toHaveLength(0);
  await owner.post('/api/kitchen/grocery', { label: 'Secret pickles' });
  expect((await owner.put('/api/assistant', { enabled: true, url: 'http://host.docker.internal:1234/v1', model: 'a-model-that-sees' })).status).toBe(200);
  const got = await owner.post('/api/assistant/read-photo', photo);
  expect(got.status).toBe(200);
  expect(got.json).toMatchObject({ kind: 'receipt', text: 'CORNER MARKET\nMILK 3.49\nTOTAL 3.49' });
  expect(got.json.given.photo).toBe('one photo (image/jpeg), and nothing else');
  expect(asked).toHaveLength(1);
  const content = asked[0]!.body.messages![0]!.content as { type: string; image_url?: { url: string } }[];
  expect(content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' } });
  expect(JSON.stringify(asked[0]!.body)).not.toContain('Secret pickles');
  expect(((await owner.get('/api/kitchen/grocery')).json as { label: string }[]).map((g) => g.label)).toEqual(['Secret pickles']);
  // A broken answer, an unknown kind or NOTHING is "unsure", not an error. Not a photo, or too large, is refused.
  for (const bad of ['{"kind": "invoice", "text": "x"}', 'garbled {', 'NOTHING']) {
    said = bad;
    expect((await owner.post('/api/assistant/read-photo', photo)).json).toMatchObject({ kind: 'unsure' });
  }
  expect((await owner.post('/api/assistant/read-photo', { type: 'application/pdf', base64: 'AAAA' })).status).toBe(400);
  expect((await owner.post('/api/assistant/read-photo', { type: 'image/jpeg', base64: 'A'.repeat(6_000_000) })).status).toBe(400);
});

it('is part of the trial like the other photo readers', () => {
  const ended = accessNow({ trial_started: '2046-01-01T00:00:00Z', unlocked: false }, new Date('2046-03-05T00:00:00Z'));
  const trial = accessNow({ trial_started: '2046-03-01T00:00:00Z', unlocked: false }, new Date('2046-03-05T00:00:00Z'));
  expect(isPaidPath('/api/assistant/read-photo')).toBe(true);
  expect(decide(ended, 'POST', '/api/assistant/read-photo')).toBe('read_only');
  expect(decide(trial, 'POST', '/api/assistant/read-photo')).toBe('go');
});
