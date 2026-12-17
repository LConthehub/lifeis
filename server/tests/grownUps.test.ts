/**
 * Grown-ups only: a title marked so is invisible to a kid sign-in on every address a kid can reach, is never checked out
 * to a kid (in the app, by an API key, or by the copy form), and an adult marks several at once. Asked over HTTP.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { refusal } from '../src/kinds.ts';

const PASSWORD = 'correct-horse-battery';
const ADULTS = 'This part is for adults.';
const FOR_GROWN_UPS = 'That one is for grown-ups.';
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
const errors: unknown[] = [];

function as(auth: { cookie?: string; key?: string } = {}) {
  let session = auth.cookie ?? '';
  async function ask(method: string, address: string, body?: unknown) {
    const response = await fetch(base + address, {
      method,
      headers: { ...(session ? { Cookie: session } : {}), ...(auth.key ? { Authorization: `Bearer ${auth.key}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) session = set.split(';')[0]!;
    const text = await response.text();
    return { status: response.status, json: (response.headers.get('content-type') ?? '').startsWith('application/json') ? JSON.parse(text) : undefined, text };
  }
  return {
    get: (address: string) => ask('GET', address),
    post: (address: string, body?: unknown) => ask('POST', address, body ?? {}),
    put: (address: string, body?: unknown) => ask('PUT', address, body ?? {}),
    delete: (address: string) => ask('DELETE', address),
  };
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-grownups-'));
  errors.length = 0;
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, idleMinutes: 0, clock: () => new Date(2046, 2, 5, 10, 0, 0), onError: (problem) => errors.push(problem) }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

/** Owner, the child Charlie with a kid sign-in, and a collection of a family film and a grown-ups one. */
async function house() {
  const owner = as();
  expect((await owner.post('/api/auth/setup', { username: 'owner', password: PASSWORD })).status).toBe(201);
  const children = (await owner.post('/api/things/upkeep/members', { name: 'Charlie' })).json as { id: number; name: string }[];
  const charlie = children.find((c) => c.name === 'Charlie')!;
  expect((await owner.post('/api/household/signins', { kind: 'kid', username: 'charlie', password: PASSWORD, child: charlie.id })).status).toBe(201);
  const kid = as();
  expect((await kid.post('/api/auth/login', { username: 'charlie', password: PASSWORD })).status).toBe(200);
  const cars = (await owner.post('/api/media', { type: 'film', title: 'Cars', copy: { format: 'DVD', barcode: '111111111116', cost_cents: 999, bought_on: '2040-01-01' } })).json;
  const grim = (await owner.post('/api/media', { type: 'film', title: 'Grim Night', grown_ups: true, copy: { format: 'Blu-ray', barcode: '222222222222', cost_cents: 1999 } })).json;
  return { owner, kid, charlie, cars, grim };
}

it('an adult marks a title, and several at once; a kid cannot', async () => {
  const { owner, kid, cars, grim } = await house();
  expect(grim.grown_ups).toBe(true);
  expect(cars.grown_ups).toBe(false);
  expect((await owner.post('/api/media/grown-ups', { ids: [cars.id, grim.id], on: true })).json).toEqual({ changed: 2 });
  expect((await owner.get('/api/media')).json.map((m: { grown_ups: boolean }) => m.grown_ups)).toEqual([true, true]);
  expect((await owner.post('/api/media/grown-ups', { ids: [cars.id], on: false })).json).toEqual({ changed: 1 });
  expect((await owner.get(`/api/media/${cars.id}`)).json.grown_ups).toBe(false);
  // One title through its own form.
  expect((await owner.put(`/api/media/${cars.id}`, { type: 'film', title: 'Cars', grown_ups: true })).json.grown_ups).toBe(true);
  expect((await owner.put(`/api/media/${cars.id}`, { type: 'film', title: 'Cars' })).json.grown_ups).toBe(true); // left out: unchanged
  expect((await owner.post('/api/media/grown-ups', { ids: [], on: true })).status).toBe(400);
  expect((await owner.post('/api/media/grown-ups', { ids: ['x'], on: true })).status).toBe(422);
  const refused = await kid.post('/api/media/grown-ups', { ids: [cars.id], on: false });
  expect([refused.status, refused.json.detail]).toEqual([403, ADULTS]);
  expect((await kid.put(`/api/media/${cars.id}`, { type: 'film', title: 'Cars', grown_ups: false })).status).toBe(403);
});

it('a kid sees the collection without grown-ups titles, with no prices, and a scan of one finds nothing', async () => {
  const { owner, kid, cars, grim } = await house();
  const seen = (await kid.get('/api/media')).json;
  expect(seen.map((m: { title: string }) => m.title)).toEqual(['Cars']);
  expect(seen[0]).toMatchObject({ cost_cents: null, worth_cents: null, gain_cents: null, unvalued: 0 });
  const one = (await kid.get(`/api/media/${cars.id}`)).json;
  expect(one.copies[0]).toMatchObject({ cost_cents: null, bought_on: null, value_cents: null });
  expect((await kid.get(`/api/media/${grim.id}`)).status).toBe(404);
  expect((await kid.get(`/api/media/${grim.id}/cover`)).status).toBe(404);
  // The same answer as a code nobody has.
  const grimScan = await kid.get('/api/media/barcode?code=222222222222');
  const unknownScan = await kid.get('/api/media/barcode?code=999999999994');
  expect([grimScan.status, grimScan.json]).toEqual([unknownScan.status, unknownScan.json]);
  expect(grimScan.json).toEqual([]);
  expect((await kid.get('/api/media/barcode?code=111111111116')).json).toHaveLength(1);
  // The grown-up's own view is unchanged.
  expect((await owner.get('/api/media')).json).toHaveLength(2);
  expect((await owner.get('/api/media/barcode?code=222222222222')).json).toHaveLength(1);
  // A kid asking by words on the page reads the same list; nothing else answers.
  expect(JSON.stringify((await kid.get('/api/media?q=Grim')).json)).not.toContain('Grim');
});

it('a kid checks a copy out to themselves and back, and sees the Checked out list without grown-ups titles', async () => {
  const { owner, kid, cars, grim, charlie } = await house();
  const copy = cars.copies[0].id as number;
  const out = await kid.post(`/api/media/copies/${copy}/check-out`, { to: 'Somebody', member_id: 999 });
  expect(out.status).toBe(200);
  expect(out.json.copies[0]).toMatchObject({ lent_to: 'Charlie', lent_member: charlie.id, with_you: true });
  await owner.post(`/api/media/copies/${grim.copies[0].id}/check-out`, { to: 'Aunt Joan' });
  const list = (await kid.get('/api/media/out')).json;
  expect(list.map((g: { person: string }) => g.person)).toEqual(['Charlie']);
  expect(JSON.stringify(list)).not.toContain('Grim');
  expect(list[0]).toMatchObject({ yours: true });
  expect((await owner.get('/api/media/out')).json.map((g: { person: string }) => g.person)).toEqual(['Aunt Joan', 'Charlie']);
  expect((await kid.post(`/api/media/copies/${copy}/check-in`)).status).toBe(200);
  // What is not with the kid, or not shown to the kid, is not theirs to put back or take out.
  expect((await kid.post(`/api/media/copies/${grim.copies[0].id}/check-in`)).status).toBe(404);
  expect((await kid.post(`/api/media/copies/${grim.copies[0].id}/check-out`)).status).toBe(404);
  await owner.post(`/api/media/copies/${copy}/check-out`, { to: 'Aunt Joan' });
  expect((await kid.post(`/api/media/copies/${copy}/check-in`)).status).toBe(403);
});

it('a kid cannot add, change, rate, remove or log, and sees no borrower list or formats', async () => {
  const { kid, cars } = await house();
  const copy = cars.copies[0].id as number;
  const tries: [string, string, unknown?][] = [
    ['POST', '/api/media', { type: 'film', title: 'X' }], ['PUT', `/api/media/${cars.id}`, { type: 'film', title: 'X' }], ['DELETE', `/api/media/${cars.id}`],
    ['POST', `/api/media/${cars.id}/copies`, { format: 'VHS' }], ['PUT', `/api/media/copies/${copy}`, { format: 'DVD' }], ['DELETE', `/api/media/copies/${copy}`],
    ['POST', `/api/media/copies/${copy}/move`, {}], ['GET', `/api/media/copies/${copy}/history`], ['PUT', `/api/media/${cars.id}/stars`, { stars: 5 }],
    ['POST', `/api/media/${cars.id}/log`, { day: '2046-03-05' }], ['DELETE', '/api/media/log/1'], ['GET', '/api/media/borrowers'], ['GET', '/api/media/formats?type=film'],
    ['POST', '/api/media/letterboxd', { files: {} }], ['POST', '/api/media/letterboxd/read', { files: {} }],
  ];
  for (const [method, address, body] of tries) {
    const answer = await (method === 'GET' ? kid.get(address) : method === 'DELETE' ? kid.delete(address) : method === 'PUT' ? kid.put(address, body) : kid.post(address, body));
    expect(`${method} ${address} ${answer.status} ${answer.json?.detail}`).toBe(`${method} ${address} 403 ${ADULTS}`);
  }
});

it('a kid cannot reach search, the home page, reminders, the connector, or an export, and the ticker names no collection title', async () => {
  const { owner, kid } = await house();
  for (const address of ['/api/search?q=Grim', '/api/home', '/api/reminders', '/api/reminders/digest', '/api/connector/connections', '/api/export/everything.zip', '/api/your-data/copy', '/api/tags', '/api/things/catalog']) {
    const answer = await kid.get(address);
    expect(`${address} ${answer.status} ${answer.json?.detail}`).toBe(`${address} 403 ${ADULTS}`);
  }
  await owner.post('/api/media/grown-ups', { ids: [], on: true });
  expect((await kid.put('/api/ticker', { on: true })).json.lines.join(' ')).not.toMatch(/Grim|Cars/);
  // The adult's own search finds it, so the refusals above are about the kid and not about the word.
  expect(JSON.stringify((await owner.get('/api/search?q=Grim')).json)).toContain('Grim Night');
});

it('a list shared with the house shows a kid only what is not for grown-ups, its file too, and a kid cannot take one off', async () => {
  const { owner, kid, cars, grim } = await house();
  const list = (await owner.post('/api/media/lists', { name: 'Movie night', shared: true })).json;
  await owner.post(`/api/media/lists/${list.id}/titles`, { media_id: cars.id });
  await owner.post(`/api/media/lists/${list.id}/titles`, { media_id: grim.id });
  const seen = (await kid.get(`/api/media/lists/${list.id}`)).json;
  expect(seen.entries.map((e: { title: string }) => e.title)).toEqual(['Cars']);
  expect(seen.count).toBe(1);
  expect((await kid.get('/api/media/lists')).json.find((l: { id: number }) => l.id === list.id).count).toBe(1);
  const file = (await kid.get(`/api/media/lists/${list.id}/letterboxd`)).json;
  expect(file.csv).toContain('Cars');
  expect(file.csv).not.toContain('Grim');
  expect((await kid.post(`/api/media/lists/${list.id}/take`, { media_id: grim.id })).status).toBe(404);
  expect((await owner.get(`/api/media/lists/${list.id}`)).json.count).toBe(2);
});

it('a copy of a grown-ups title is refused to a kid by an adult, in the app, by an API key and in the copy form', async () => {
  const { owner, grim, charlie } = await house();
  const copy = grim.copies[0].id as number;
  const refused = (a: { status: number; json: { detail: string } }) => [a.status, a.json.detail];
  expect(refused(await owner.post(`/api/media/copies/${copy}/check-out`, { member_id: charlie.id }))).toEqual([409, FOR_GROWN_UPS]);
  expect(refused(await owner.post(`/api/media/copies/${copy}/check-out`, { to: 'charlie' }))).toEqual([409, FOR_GROWN_UPS]);
  expect(refused(await owner.put(`/api/media/copies/${copy}`, { format: 'Blu-ray', lent_to: 'Charlie' }))).toEqual([409, FOR_GROWN_UPS]);
  const made = await owner.post('/api/api-keys', { name: 'Voice', grants: { media: 'change' }, password: PASSWORD });
  expect(made.status).toBe(201);
  const key = as({ key: made.json.key });
  expect(refused(await key.post(`/api/media/copies/${copy}/check-out`, { to: 'Charlie' }))).toEqual([409, FOR_GROWN_UPS]);
  expect((await owner.get(`/api/media/${grim.id}`)).json.copies[0].lent_to).toBeNull();
  // An adult may have it, and the key sees the flag so a dashboard can leave the name out.
  expect((await key.post(`/api/media/copies/${copy}/check-out`, { to: 'Aunt Joan' })).status).toBe(200);
  expect((await key.get('/api/media/out')).json[0].items[0]).toMatchObject({ title: 'Grim Night', grown_ups: true });
});

it('the borrower list shows each person once', async () => {
  const { owner } = await house();
  expect((await owner.post('/api/users', { username: 'Pat', password: PASSWORD })).status).toBe(201);
  const names = (await owner.get('/api/media/borrowers')).json.map((b: { name: string; kind: string }) => `${b.name}:${b.kind}`);
  expect(names.filter((n: string) => n.startsWith('Charlie'))).toEqual(['Charlie:member']);
  expect(names).toContain('pat:adult');
});

it('the kid rule lists exactly the collection addresses a kid may call', () => {
  const may: [string, string][] = [['GET', '/api/media'], ['GET', '/api/media/4'], ['GET', '/api/media/4/cover'], ['GET', '/api/media/barcode'], ['GET', '/api/media/out'],
    ['POST', '/api/media/copies/4/check-out'], ['POST', '/api/media/copies/4/check-in'], ['POST', '/api/media/scan'], ['POST', '/api/media/turns/4/undo'],
    ['GET', '/api/media/history'], ['GET', '/api/media/4/history']];
  for (const [method, address] of may) expect(refusal('kid', method, address, []), `${method} ${address}`).toBeNull();
  const may_not: [string, string][] = [['POST', '/api/media'], ['PUT', '/api/media/4'], ['DELETE', '/api/media/4'], ['POST', '/api/media/grown-ups'], ['GET', '/api/media/borrowers'], ['GET', '/api/media/formats'],
    ['POST', '/api/media/4/log'], ['PUT', '/api/media/4/stars'], ['POST', '/api/media/4/copies'], ['PUT', '/api/media/copies/4'], ['DELETE', '/api/media/copies/4'], ['GET', '/api/media/copies/4/history'],
    ['PUT', '/api/media/copies/4/due'], ['GET', '/api/media/loan-days'], ['PUT', '/api/media/loan-days']];
  for (const [method, address] of may_not) expect(refusal('kid', method, address, []), `${method} ${address}`).toBe(ADULTS);
  for (const [method, address] of [...may, ...may_not]) expect(refusal('helper', method, address, ['kitchen/grocery']), `${method} ${address}`).not.toBeNull();
});

it('the shelves view and its calls are for adults: a kid is refused, an adult sees every copy by place and can move one up and put others on a shelf', async () => {
  const { owner, kid, cars, grim } = await house();
  const den = (await owner.post('/api/things/places', { name: 'Den' })).json as { id: number; name: string }[];
  const denId = den.find((p) => p.name === 'Den')!.id;
  const tall = ((await owner.post('/api/things/places', { name: 'Tall shelf', parent_id: denId })).json as { id: number; name: string }[]).find((p) => p.name === 'Tall shelf')!.id;
  const carsCopy = cars.copies[0].id as number;
  const grimCopy = grim.copies[0].id as number;
  const added = await owner.post(`/api/media/shelves/${tall}/add`, { copy_ids: [carsCopy, grimCopy] });
  expect(added.status).toBe(200);
  expect(added.json.spots).toMatchObject([{ path: 'Den › Tall shelf', copies: [carsCopy, grimCopy] }]);
  const moved = await owner.post(`/api/media/copies/${grimCopy}/shelf-move`, { way: 'up' });
  expect(moved.json.spots[0].copies).toEqual([grimCopy, carsCopy]);
  const seen = await owner.get('/api/media/shelves?q=blu-ray');
  expect(seen.json.items.map((i: { title: string }) => i.title)).toEqual(['Grim Night']);
  for (const [method, address, body] of [['get', '/api/media/shelves'], ['post', `/api/media/shelves/${tall}/add`, { copy_ids: [carsCopy] }], ['post', `/api/media/copies/${carsCopy}/shelf-move`, { way: 'up' }]] as const) {
    const refused = await (kid as Record<string, (a: string, b?: unknown) => Promise<{ status: number }>>)[method]!(address, body);
    expect(refused.status, address).toBe(403);
  }
});

it('a kid never reads the adult Wanted list or a title only kept on a list, whatever address they ask', async () => {
  const { owner, kid } = await house();
  const wish = (await owner.post('/api/media', { type: 'film', title: 'Kind Wish', wanted: true, note: 'a private note' })).json;
  expect((await owner.get('/api/media?wanted=1')).json.map((m: { title: string }) => m.title)).toEqual(['Kind Wish']);
  expect(JSON.stringify((await kid.get('/api/media?wanted=1')).json)).not.toContain('Kind Wish');
  const direct = await kid.get(`/api/media/${wish.id}`);
  expect(direct.status).toBe(404);
  expect(direct.text).not.toContain('a private note');
});

it('over HTTP a kid scans for themself, sees only their own turns, and an adult sets the due days and a date', async () => {
  const { owner, kid, cars, grim } = await house();
  const copy = cars.copies[0].id as number;
  expect((await owner.put('/api/media/loan-days', { days: 7 })).json).toEqual({ days: 7 });
  const out = (await kid.post('/api/media/scan', { code: '111111111116', to: 'Aunt Joan' })).json;
  expect(out).toMatchObject({ result: 'out', person: 'Charlie', due_on: '2046-03-12' });
  expect((await kid.post(`/api/media/turns/${out.turn_id}/undo`, { was: 'out' })).json).toEqual({ copy_id: copy });
  // A grown-ups title is not there for them to scan.
  expect((await kid.post('/api/media/scan', { code: '222222222222' })).json.result).toBe('unknown');
  await owner.post('/api/media/scan', { code: '222222222222', to: 'Aunt Joan' });
  await owner.post('/api/media/scan', { code: '222222222222', to: 'Aunt Joan' });
  await kid.post('/api/media/scan', { code: '111111111116' });
  await kid.post('/api/media/scan', { code: '111111111116' });
  expect((await kid.get('/api/media/history')).json.turns.map((t: { person: string }) => t.person)).toEqual(['Charlie']);
  expect((await kid.get(`/api/media/${cars.id}/history`)).json.only_yours).toBe(true);
  expect((await kid.get(`/api/media/${grim.id}/history`)).status).toBe(404);
  expect((await owner.get('/api/media/history')).json.turns.map((t: { person: string }) => t.person).sort()).toEqual(['Aunt Joan', 'Charlie']);
  await owner.post('/api/media/scan', { code: '111111111116', to: 'Hank' });
  expect((await owner.put(`/api/media/copies/${copy}/due`, { due_on: '2046-04-01' })).json.copies[0].due_on).toBe('2046-04-01');
  expect((await owner.get('/api/media/out')).json[0].items[0].due_on).toBe('2046-04-01');
  expect((await owner.post('/api/media/scan', { code: 7 })).status).toBe(422);
});
