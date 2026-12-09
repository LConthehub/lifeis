/** API keys over the web addresses: only the parts checked, to read or to change, as the person who made the key. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { areaOf } from '../../core/src/index.ts';
import { OPEN, reachKey, scrubbed, SHUT } from '../src/apiReach.ts';
import { routeKey } from '../src/trashRoutes.ts';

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
    return { status: response.status, json: (response.headers.get('content-type') ?? '').startsWith('application/json') ? JSON.parse(text) : undefined };
  }
  return {
    get: (address: string) => ask('GET', address),
    post: (address: string, body?: unknown) => ask('POST', address, body),
    put: (address: string, body?: unknown) => ask('PUT', address, body),
    delete: (address: string) => ask('DELETE', address),
  };
}
type Someone = ReturnType<typeof visitor>;

/** A script using a key: no cookie, only the key. */
function script(key: string) {
  async function ask(method: string, address: string, body?: unknown) {
    const response = await fetch(base + address, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, json: (response.headers.get('content-type') ?? '').startsWith('application/json') ? JSON.parse(text) : undefined, text };
  }
  return {
    get: (address: string) => ask('GET', address),
    post: (address: string, body?: unknown) => ask('POST', address, body),
    put: (address: string, body?: unknown) => ask('PUT', address, body),
    delete: (address: string) => ask('DELETE', address),
  };
}

async function people() {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  expect((await admin.post('/api/users', { username: 'Second', password: PASSWORD })).status).toBe(201);
  const second = visitor();
  expect((await second.post('/api/auth/login', { username: 'Second', password: PASSWORD })).status).toBe(200);
  return { admin, second };
}
async function makeKey(who: Someone, grants: Record<string, string>, name = 'Kitchen script') {
  const made = await who.post('/api/api-keys', { name, grants, password: PASSWORD });
  expect(made.status).toBe(201);
  return { key: made.json.key as string, id: made.json.made.id as number };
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

it('a key is made with the password, shown once, and kept only as a hint', async () => {
  const { admin } = await people();
  expect((await admin.post('/api/api-keys', { name: 'x', grants: { groceries: 'read' }, password: 'wrong-password-here' })).status).toBe(400);
  const made = await admin.post('/api/api-keys', { name: 'Kitchen script', grants: { groceries: 'read', pantry: 'change' }, password: PASSWORD });
  expect(made.status).toBe(201);
  expect(made.json.key).toMatch(/^lip_[A-Za-z0-9_-]{43}$/);
  const listed = await admin.get('/api/api-keys');
  expect(JSON.stringify(listed.json)).not.toContain(made.json.key);
  expect(listed.json.keys[0]).toMatchObject({ name: 'Kitchen script', hint: made.json.key.slice(-4), grants: { groceries: 'read', pantry: 'change' }, on: true });
  expect(listed.json.areas.find((a: { id: string }) => a.id === 'pantry').starts).toEqual(['/api/kitchen/pantry', '/api/kitchen/leftovers']);

  // Only the parts there are, each to read or to change.
  for (const grants of [{ money: 'read' }, { measures: 'read' }, { gifts: 'read' }, { groceries: 'write' }, {}, ['groceries']]) {
    expect((await admin.post('/api/api-keys', { name: 'x', grants, password: PASSWORD })).status, JSON.stringify(grants)).toBe(400);
  }
});

it('a key reads what it may read, changes only what it may change, and reaches nothing else', async () => {
  const { admin } = await people();
  const { key } = await makeKey(admin, { groceries: 'read', jottings: 'change' });
  const s = script(key);
  expect((await s.get('/api/kitchen/grocery')).status).toBe(200);
  const refused = await s.post('/api/kitchen/grocery', { label: 'Eggs' });
  expect(refused.status).toBe(403);
  expect(refused.json.detail).toBe('This key can only read grocery list and shopping.');
  expect((await s.get('/api/things/places')).json.detail).toBe("This key can't reach things and places.");

  // Parts no key can reach, whatever it was given.
  for (const address of ['/api/money/budget', '/api/measures', '/api/api-keys', '/api/keys', '/api/webhooks', '/api/trash', '/api/auth/me', '/api/account', '/api/users']) {
    const r = await s.get(address);
    expect([403, 404], address).toContain(r.status);
    if (r.status === 403) expect(r.json.detail, address).toBe("API keys can't reach that part of Life Is.");
  }

  const added = await s.post('/api/jottings', { text: 'Call the plumber' });
  expect(added.status).toBe(201);
  expect((await admin.get('/api/jottings')).json.map((j: { text: string }) => j.text)).toContain('Call the plumber');
  // A delete through a key goes to the owner's trash, as any delete does.
  expect((await s.delete(`/api/jottings/${added.json.id}`)).status).toBeLessThan(300);
  expect((await admin.get('/api/trash')).json.map((e: { area: string }) => e.area)).toHaveLength(1);
});

it('a gift idea is never reached, even with plans to change', async () => {
  const { admin } = await people();
  const s = script((await makeKey(admin, { plans: 'change' })).key);
  const r = await s.delete('/api/plans/holidays/gifts/1');
  expect(r.status).toBe(403);
  expect(r.json.detail).toBe("API keys can't reach that part of Life Is.");
});

it('a wishlist is never reached, even with groceries and plans to change', async () => {
  const { admin } = await people();
  const s = script((await makeKey(admin, { groceries: 'change', plans: 'change' })).key);
  for (const r of [await s.get('/api/wishlist'), await s.post('/api/wishlist', { label: 'Hat' }), await s.delete('/api/wishlist/1')]) {
    expect(r.status).toBe(403);
    expect(r.json.detail).toBe("API keys can't reach that part of Life Is.");
  }
});

it("a key acts as the person who made it: another adult's key does not see their own jottings", async () => {
  const { admin, second } = await people();
  await admin.post('/api/jottings', { text: 'Owner only' });
  const theirs = script((await makeKey(second, { jottings: 'read' })).key);
  const seen = await theirs.get('/api/jottings');
  expect(seen.status).toBe(200);
  expect(JSON.stringify(seen.json)).not.toContain('Owner only');
  // And each person sees and changes only their own keys.
  const mine = await makeKey(admin, { jottings: 'read' });
  expect((await second.get('/api/api-keys')).json.keys).toHaveLength(1);
  expect((await second.put(`/api/api-keys/${mine.id}`, { on: false })).status).toBe(404);
  expect((await second.delete(`/api/api-keys/${mine.id}`)).status).toBe(404);
});

it('a wrong, turned-off, deleted or long-unused key all get the same answer', async () => {
  const { admin } = await people();
  const { key, id } = await makeKey(admin, { groceries: 'read' });
  const s = script(key);
  const wrong = await script('lip_' + 'a'.repeat(43)).get('/api/kitchen/grocery');
  expect(wrong.status).toBe(401);
  expect(wrong.json.detail).toBe("That key isn't working.");

  expect((await admin.put(`/api/api-keys/${id}`, { on: false })).status).toBe(200);
  expect((await s.get('/api/kitchen/grocery')).json.detail).toBe("That key isn't working.");
  expect((await admin.put(`/api/api-keys/${id}`, { on: true, grants: { groceries: 'change' } })).json.keys[0].grants).toEqual({ groceries: 'change' });
  expect((await s.post('/api/kitchen/grocery', { label: 'Eggs' })).status).toBe(201);

  time = new Date(MONDAY.getTime() + 366 * 86_400_000);
  expect((await s.get('/api/kitchen/grocery')).status).toBe(401);
  time = MONDAY;
  expect((await admin.delete(`/api/api-keys/${id}`)).status).toBe(200);
  expect((await s.get('/api/kitchen/grocery')).status).toBe(401);
});

it('every address in a part a key can be given is either open to keys or shut with a reason, never both', async () => {
  const app = createApp({ db: database.db });
  const inParts = app.routes.filter(([, pattern]) => areaOf('/api/' + routeKey(pattern).replaceAll(':id', '1').replaceAll(':n', '1')));
  const keys = inParts.map(([m, p]) => reachKey(m, p));
  expect(keys.filter((k) => !OPEN.has(k) && !SHUT[k]), 'put each in OPEN or SHUT in apiReach.ts').toEqual([]);
  expect([...OPEN].filter((k) => SHUT[k])).toEqual([]);
  // And nothing listed that isn't a real address (a typo would let nothing in, but should not hide).
  expect([...OPEN, ...Object.keys(SHUT)].filter((k) => !keys.includes(k))).toEqual([]);
});

it('guns and ammunition are never reached by a key, even one that may change things', async () => {
  const { admin } = await people();
  for (const key of ['hunting.firearms', 'hunting.ammunition', 'hunting.hunting-gear']) await admin.post('/api/things/catalog/make', { key });
  const kinds = (await admin.get('/api/things/kinds')).json as { id: number; name: string; guard: string | null }[];
  const gunKind = kinds.find((k) => k.name === 'Firearms')!.id;
  const gun = (await admin.post('/api/things/items', { kind_id: gunKind, name: 'Deer rifle', records: { serial: 'ZX-90417-Q' } })).json;
  const ladder = (await admin.post('/api/things/items', { name: 'Ladder', kind_id: kinds.find((k) => k.name === 'Hunting gear')!.id })).json;
  const rifleChore = (await admin.post('/api/things/upkeep', { name: 'Clean the rifle', item_id: gun.id })).json;
  const toolChore = (await admin.post('/api/things/upkeep', { name: 'Range day', tools: [gun.id] })).json;
  const plainChore = (await admin.post('/api/things/upkeep', { name: 'Sweep the porch' })).json;
  expect([rifleChore.id, toolChore.id, plainChore.id].every((id) => typeof id === 'number')).toBe(true);
  const s = script((await makeKey(admin, { things: 'change', chores: 'change' })).key);

  // A chore linked to a gun, by its thing or its tools, is never opened or changed by a key; other chores are.
  const chores = await s.get('/api/things/upkeep');
  expect(chores.status).toBe(200);
  expect(chores.text).toContain('Sweep the porch');
  // A chore's own name is the person's words; the gun itself (its name, serial, amount, place) never comes back.
  expect(chores.text).not.toMatch(/Deer rifle|ZX-90417/);
  expect((await s.get(`/api/things/upkeep/${rifleChore.id}`)).status).toBe(404);
  expect((await s.get(`/api/things/upkeep/${toolChore.id}`)).status).toBe(404);
  expect((await s.post(`/api/things/upkeep/${toolChore.id}/done`, {})).status).toBe(404);
  expect((await s.post('/api/things/upkeep', { name: 'New', tools: [gun.id] })).status).toBe(404);
  expect((await s.put(`/api/things/upkeep/${plainChore.id}`, { name: 'Sweep the porch', item_id: gun.id })).status).toBe(404);
  expect((await s.get(`/api/things/upkeep/${plainChore.id}`)).status).toBe(200);

  const listed = await s.get('/api/things/items');
  expect(listed.status).toBe(200);
  expect(listed.text).not.toMatch(/Deer rifle|ZX-90417/);
  expect(listed.text).toContain('Ladder');
  expect((await s.get(`/api/things/items/${ladder.id}`)).status).toBe(200);
  expect((await s.get('/api/things/items?guarded=1')).status).toBe(404);
  const seenKinds = await s.get('/api/things/kinds');
  expect(seenKinds.text).not.toMatch(/Firearms|Ammunition/);
  for (const [method, address, body] of [
    ['GET', `/api/things/items/${gun.id}`], ['PUT', `/api/things/items/${gun.id}`, { name: 'x' }], ['DELETE', `/api/things/items/${gun.id}`],
    ['GET', `/api/things/items/${gun.id}/photo`], ['GET', `/api/things/items/${gun.id}/history`], ['POST', `/api/things/items/${gun.id}/gone`, {}],
    ['POST', '/api/things/items', { kind_id: gunKind, name: 'Another' }], ['PUT', `/api/things/items/${ladder.id}`, { kind_id: gunKind, name: 'Ladder' }],
  ] as [string, string, unknown?][]) {
    const r = method === 'GET' ? await s.get(address) : method === 'DELETE' ? await s.delete(address) : method === 'PUT' ? await s.put(address, body) : await s.post(address, body);
    expect(r.status, `${method} ${address}`).toBe(404);
  }
  for (const address of ['/api/things/guns', '/api/things/collection', '/api/things/shared', '/api/things/catalog', '/api/things/packing']) {
    expect((await s.get(address)).status, address).toBe(403);
  }
  // The gun is still there, untouched.
  expect((await admin.get(`/api/things/items/${gun.id}`)).json.name).toBe('Deer rifle');
});

it('a key never sees an amount or a gift in what comes back', async () => {
  const { admin } = await people();
  const project = (await admin.post('/api/projects', { name: 'Deck' })).json;
  expect((await admin.post(`/api/projects/${project.id}/costs`, { label: 'Lumber', planned_cents: 45000 })).status).toBeLessThan(300);
  const s = script((await makeKey(admin, { projects: 'change', chores: 'read', groceries: 'read' })).key);
  const seen = await s.get(`/api/projects/${project.id}`);
  expect(seen.status).toBe(200);
  expect(seen.text).toContain('Deck');
  expect(seen.text).not.toMatch(/cents|45000|price|budget/i);
  expect((await s.post(`/api/projects/${project.id}/costs`, { label: 'Nails', planned_cents: 900 })).status).toBe(403);
  for (const address of ['/api/shopping', '/api/shopping/savings', '/api/shopping/trends', '/api/things/upkeep/allowance', `/api/plans/${project.id}/cost`]) {
    expect((await s.get(address)).status, address).toBe(403);
  }
  expect(scrubbed({ year: { gifts: [{ idea: 'Scarf' }], gift_note: 'x', people: [{ name: 'Sam', spent_cents: 2000 }] }, items: [{ name: 'Rifle', guard: 'firearm' }, { name: 'Ladder', guard: null }] }))
    .toEqual({ year: { people: [{ name: 'Sam' }] }, items: [{ name: 'Ladder', guard: null }] });
  // A routine step that is a medicine is health: taken out.
  expect(scrubbed({ steps: [{ words: 'Stretch', medicine_id: null }, { words: 'Pill', medicine_id: 4 }] })).toEqual({ steps: [{ words: 'Stretch', medicine_id: null }] });
});

it('a key with Change on media checks a movie out to a household member and back in, and a key that only reads cannot', async () => {
  const { admin } = await people();
  const kid = await admin.post('/api/things/upkeep/members', { name: 'Sam' });
  expect(kid.status).toBe(201);
  const made = await admin.post('/api/media', { type: 'film', title: 'Moana', copy: { format: 'DVD' } });
  expect(made.status).toBe(201);
  const copy = made.json.copies[0].id as number;
  const { key } = await makeKey(admin, { media: 'change' }, 'Movie night');
  const { key: reader } = await makeKey(admin, { media: 'read' }, 'Just looking');

  const out = await script(key).post(`/api/media/copies/${copy}/check-out`, { to: 'Sam' });
  expect(out.status).toBe(200);
  expect(out.json.copies[0]).toMatchObject({ lent_to: 'Sam' });
  const list = await script(reader).get('/api/media/out');
  expect(list.status).toBe(200);
  expect(list.json.map((g: { person: string }) => g.person)).toEqual(['Sam']);
  expect((await script(reader).post(`/api/media/copies/${copy}/check-in`)).status).toBe(403);
  expect((await script(key).post(`/api/media/copies/${copy}/check-out`, { to: 'Aunt Joan' })).status).toBe(409);
  expect((await script(key).post(`/api/media/copies/${copy}/check-in`)).status).toBe(200);
  expect((await script(key).get('/api/media/out')).json).toEqual([]);
  // A key without media at all reaches none of it.
  const { key: groceries } = await makeKey(admin, { groceries: 'change' }, 'Groceries');
  expect((await script(groceries).get('/api/media/out')).status).toBe(403);
});
