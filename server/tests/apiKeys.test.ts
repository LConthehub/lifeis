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
import { OPEN, keyMayUse, reachKey, scrubbed, SHUT } from '../src/apiReach.ts';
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

it('a pantry-only key reaches only the jars, lids and gear the household already linked', async () => {
  const { admin } = await people();
  const kind = (await admin.post('/api/things/kinds', { name: 'Kitchen tools' })).json.find((k: { name: string }) => k.name === 'Kitchen tools').id as number;
  const thing = async (name: string) => (await admin.post('/api/things/items', { kind_id: kind, name, quantity: 5 })).json.id as number;
  const jars = await thing('Pint jars');
  const secret = await thing('Spare cash box');
  expect((await admin.post("/api/kitchen/pantry/preserving/supplies", { size: "pint", jar: { item_id: jars } })).status).toBe(201);
  const { key } = await makeKey(admin, { pantry: 'change' });
  const s = script(key);
  // A key looks at the linked jars, but cannot link any other thing, as a jar size or as the canner.
  expect((await s.get('/api/kitchen/pantry/preserving')).json.supplies[0].jar.name).toBe('Pint jars');
  const refused = await s.post('/api/kitchen/pantry/preserving/supplies', { size: 'quart', jar: { item_id: secret } });
  expect(refused.status).toBe(403);
  expect(refused.text).not.toContain('Spare cash box');
  expect((await s.post('/api/kitchen/pantry/preserving', { what: 'Peaches', method: 'Freezing', count: 2, gear_id: secret })).status).toBe(403);
  // One already linked is fine.
  expect((await s.post('/api/kitchen/pantry/preserving', { what: 'Peaches', method: 'Freezing', count: 2, gear_id: jars })).status).toBe(201);
  // An adult still links any of their things on the page.
  expect((await admin.post('/api/kitchen/pantry/preserving/supplies', { size: 'quart', jar: { item_id: secret } })).status).toBe(201);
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
  // The book-import addresses are in no part a key can be given (webhooks.ts), so a key never reaches them.
  for (const [m, p, path] of app.routes.filter(([, pattern]) => /book-import/.test(pattern.source)).map(([m, p]) => [m, p, '/api/kitchen/book-import'] as const)) expect(keyMayUse(m, p, path), `${m} ${p}`).toBe(false);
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
    ['GET', `/api/things/items/${gun.id}/photo`], ['GET', `/api/things/items/${gun.id}/history`], ['GET', `/api/things/items/${gun.id}/projects`], ['POST', `/api/things/items/${gun.id}/gone`, {}],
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

it('a key with Calendar reads the events and reminders in a stretch of days, each once, and nothing borrowed from other parts', async () => {
  const { admin, second } = await people();
  // MONDAY is 2046-03-05.
  expect((await admin.post('/api/calendar/events', { title: 'Dentist', day: '2046-03-06', time: '14:30', note: 'Bring the card' })).status).toBe(201);
  expect((await admin.post('/api/calendar/events', { title: 'Take the trash out', day: '2046-03-06', time: '07:15' })).status).toBe(201);
  expect((await admin.post('/api/calendar/events', { title: 'Beach week', day: '2046-03-04', end_day: '2046-03-09' })).status).toBe(201);
  expect((await admin.post('/api/calendar/events', { title: 'Grandma turns', day: '1950-03-10', yearly: true })).status).toBe(201);
  expect((await admin.post('/api/calendar/events', { title: 'My own fitting', day: '2046-03-07', just_me: true })).status).toBe(201);
  expect((await second.post('/api/calendar/events', { title: 'Their surprise', day: '2046-03-07', just_me: true })).status).toBe(201);
  expect((await admin.post('/api/calendar/events', { title: 'Too late', day: '2046-03-30' })).status).toBe(201);
  // A meal on the week is on the calendar page, but it is not an event: it stays out.
  expect((await admin.post('/api/kitchen/plan', { day: '2046-03-06', meal: 'dinner', title: 'Tacos' })).status).toBeLessThan(300);

  const { key } = await makeKey(admin, { calendar: 'read' }, 'Home Assistant');
  const s = script(key);
  const got = await s.get('/api/calendar/events?start=2046-03-05&days=14');
  expect(got.status).toBe(200);
  expect(got.json.map((e: { title: string; day: string }) => `${e.day} ${e.title}`)).toEqual([
    '2046-03-04 Beach week', '2046-03-06 Take the trash out', '2046-03-06 Dentist', '2046-03-07 My own fitting', '2046-03-10 Grandma turns',
  ]);
  expect(got.json[0]).toMatchObject({ end_day: '2046-03-09', time: null, yearly: false, just_me: false });
  expect(got.json[2]).toMatchObject({ time: '14:30', note: 'Bring the card' });
  expect(got.json[3]).toMatchObject({ just_me: true });
  expect(got.json[4]).toMatchObject({ yearly: true, end_day: null });

  // The stretch must be a real day and 1 to 62 days.
  expect((await s.get('/api/calendar/events')).status).toBe(422);
  expect((await s.get('/api/calendar/events?start=2046-3-5')).status).toBe(400);
  expect((await s.get('/api/calendar/events?start=2046-03-05&days=63')).status).toBe(400);
  // Read only: it can't add one.
  expect((await s.post('/api/calendar/events', { title: 'x', day: '2046-03-06' })).status).toBe(403);
  // A key without Calendar can't read them.
  const other = script((await makeKey(admin, { groceries: 'read' }, 'Kitchen')).key);
  expect((await other.get('/api/calendar/events?start=2046-03-05')).json.detail).toBe("This key can't reach calendar.");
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
  // A due date is part of checking out; scanning, who had what and the household's number of days are the pages' own.
  expect((await script(key).put(`/api/media/copies/${copy}/due`, { due_on: '2046-04-01' })).status).toBe(200);
  expect((await script(reader).put(`/api/media/copies/${copy}/due`, { due_on: '2046-04-02' })).status).toBe(403);
  expect((await script(reader).get('/api/media/loan-days')).json).toEqual({ days: 14 });
  expect((await script(key).put('/api/media/loan-days', { days: 3 })).status).toBe(403);
  expect((await script(key).post('/api/media/scan', { code: '1' })).status).toBe(403);
  expect((await script(key).get('/api/media/history')).status).toBe(403);
  expect((await script(key).post(`/api/media/copies/${copy}/check-in`)).status).toBe(200);
  expect((await script(key).get('/api/media/out')).json).toEqual([]);
  // A key without media at all reaches none of it.
  const { key: groceries } = await makeKey(admin, { groceries: 'change' }, 'Groceries');
  expect((await script(groceries).get('/api/media/out')).status).toBe(403);
});

// ---------- kid keys: a key an adult makes to act as a kid ----------

/** Owner and a second adult, the child Charlie with a kid sign-in, and a family film and a grown-ups-only one. */
async function houseWithKid() {
  const { admin, second } = await people();
  const children = (await admin.post('/api/things/upkeep/members', { name: 'Charlie' })).json as { id: number; name: string }[];
  const child = children.find((c) => c.name === 'Charlie')!;
  expect((await admin.post('/api/household/signins', { kind: 'kid', username: 'charlie', password: PASSWORD, child: child.id })).status).toBe(201);
  const kid = visitor();
  expect((await kid.post('/api/auth/login', { username: 'charlie', password: PASSWORD })).status).toBe(200);
  const kidId = (await admin.get('/api/api-keys')).json.kids[0].id as number;
  await admin.post('/api/media', { type: 'film', title: 'Cars', copy: { format: 'DVD', cost_cents: 999 } });
  await admin.post('/api/media', { type: 'film', title: 'Grim Night', grown_ups: true, copy: { format: 'Blu-ray', cost_cents: 1999 } });
  return { admin, second, kid, kidId };
}
async function makeKidKey(who: Someone, kidId: number, grants: Record<string, string>, name = 'Hall display') {
  const made = await who.post('/api/api-keys', { name, grants, for_kid: kidId, password: PASSWORD });
  expect(made.status).toBe(201);
  return { key: made.json.key as string, id: made.json.made.id as number, made: made.json.made };
}

it('an adult makes a key for a kid, and it is listed for the adult as "for" the kid', async () => {
  const { admin, second, kidId } = await houseWithKid();
  const listed = (await admin.get('/api/api-keys')).json;
  expect(listed.kids.map((k: { name: string }) => k.name)).toEqual(['Charlie']);
  expect(listed.kid_areas).toEqual(expect.arrayContaining(['groceries', 'media', 'chores']));
  for (const area of ['things', 'jottings', 'projects', 'garden']) expect(listed.kid_areas).not.toContain(area);
  const { made } = await makeKidKey(admin, kidId, { media: 'read', groceries: 'read' });
  expect(made.for_kid).toEqual({ id: kidId, name: 'Charlie' });
  const own = await makeKey(admin, { jottings: 'read' }, 'Mine');
  const after = (await admin.get('/api/api-keys')).json.keys;
  expect(after.map((k: { for_kid: unknown }) => k.for_kid)).toEqual([{ id: kidId, name: 'Charlie' }, null]);
  expect(own.id).not.toBe(made.id);
  // Another adult does not see it, and cannot change or delete it (adults do not manage each other's keys).
  expect((await second.get('/api/api-keys')).json.keys).toEqual([]);
  expect((await second.put(`/api/api-keys/${made.id}`, { on: false })).status).toBe(404);
  expect((await second.delete(`/api/api-keys/${made.id}`)).status).toBe(404);
  // The row records the adult.
  expect((await database.db.get<{ owner_id: number; made_by: number }>('SELECT owner_id, made_by FROM api_keys WHERE id = ?', [made.id]))).toMatchObject({ owner_id: kidId });
  expect((await database.db.get<{ made_by: number | null }>('SELECT made_by FROM api_keys WHERE id = ?', [own.id]))!.made_by).toBeNull();
});

it('a kid key sees only what the kid sees: no grown-ups titles, no amounts, no money, no gifts, nothing for adults', async () => {
  const { admin, kidId } = await houseWithKid();
  const { key } = await makeKidKey(admin, kidId, { media: 'read', groceries: 'read', plans: 'read', chores: 'read' });
  const s = script(key);
  const media = await s.get('/api/media');
  expect(media.status).toBe(200);
  expect(media.text).toContain('Cars');
  expect(media.text).not.toContain('Grim Night');
  expect(media.text).not.toMatch(/999|1999|cents/);
  const all = (await admin.get('/api/media')).json as { id: number; title: string }[];
  expect((await s.get(`/api/media/${all.find((m) => m.title === 'Grim Night')!.id}`)).status).toBe(404);
  // Money, gifts, the family's private parts and keys are refused whatever the key holds.
  for (const address of ['/api/money/budget', '/api/shopping', '/api/things/upkeep/allowance', '/api/wishlist', '/api/plans/holidays/given-to-me', '/api/medicines', '/api/jottings', '/api/api-keys', '/api/keys', '/api/webhooks', '/api/household', '/api/auth/me']) {
    expect([403, 404], address).toContain((await s.get(address)).status);
  }
  expect((await s.get('/api/things/items')).status).toBe(403);
  // A kid's key changes no more than the kid does: media is look-only, and a part held to read cannot change.
  expect((await s.post('/api/media', { type: 'film', title: 'Sneaky', copy: { format: 'DVD' } })).status).toBe(403);
  expect((await s.post('/api/kitchen/grocery', { label: 'Eggs' })).status).toBe(403);
});

it('a kid key is limited by the kid rules even with Change, and the same words come back as for the kid\'s sign-in', async () => {
  const { admin, kid, kidId } = await houseWithKid();
  const { key } = await makeKidKey(admin, kidId, { groceries: 'change', plans: 'change' });
  const s = script(key);
  // A kid may add to the grocery list, so the key may.
  expect((await s.post('/api/kitchen/grocery', { label: 'Eggs' })).status).toBe(201);
  // A kid may not change a plan's money or add a plan, so the key may not either.
  const own = await kid.post('/api/plans', { name: 'Picnic' });
  const through = await s.post('/api/plans', { name: 'Picnic' });
  expect(through.status).toBe(own.status);
  expect(through.status).toBe(403);
  expect((await s.get('/api/plans/1/cost')).status).toBe(403);
});

it('a kid key can be given only parts a kid may reach, and the server refuses the rest', async () => {
  const { admin, kidId } = await houseWithKid();
  for (const grants of [{ things: 'read' }, { jottings: 'change' }, { projects: 'read' }, { garden: 'read' }, { media: 'read', things: 'read' }, { money: 'read' }]) {
    const refused = await admin.post('/api/api-keys', { name: 'x', grants, for_kid: kidId, password: PASSWORD });
    expect(refused.status, JSON.stringify(grants)).toBe(400);
  }
  const { id } = await makeKidKey(admin, kidId, { media: 'read' });
  const narrowed = await admin.put(`/api/api-keys/${id}`, { grants: { things: 'read' } });
  expect(narrowed.status).toBe(400);
  expect((await admin.get('/api/api-keys')).json.keys[0].grants).toEqual({ media: 'read' });
  // The adult may still hold things for themself.
  await makeKey(admin, { things: 'read' }, 'Mine');
});

it('only an adult makes a key for a kid, and only for a kid of the household', async () => {
  const { admin, second, kid, kidId } = await houseWithKid();
  // A kid sign-in cannot make, list, change or delete keys.
  const mine = await makeKidKey(admin, kidId, { media: 'read' });
  expect((await kid.post('/api/api-keys', { name: 'x', grants: { media: 'read' }, password: PASSWORD })).status).toBe(403);
  expect((await kid.post('/api/api-keys', { name: 'x', grants: { media: 'read' }, for_kid: kidId, password: PASSWORD })).status).toBe(403);
  expect((await kid.get('/api/api-keys')).status).toBe(403);
  expect((await kid.put(`/api/api-keys/${mine.id}`, { on: false })).status).toBe(403);
  expect((await kid.delete(`/api/api-keys/${mine.id}`)).status).toBe(403);
  expect((await kid.get('/api/keys')).status).toBe(403);
  // The kid key itself cannot make another key either.
  expect((await script(mine.key).post('/api/api-keys', { name: 'x', grants: { media: 'read' }, password: PASSWORD })).status).toBe(403);
  // Not for an adult, not for a number that is nobody, and not for a kid no adult of the household made.
  const adultId = (await database.db.get<{ id: number }>("SELECT id FROM users WHERE kind = 'adult' ORDER BY id LIMIT 1"))!.id;
  for (const target of [adultId, 99999]) {
    expect((await admin.post('/api/api-keys', { name: 'x', grants: { media: 'read' }, for_kid: target, password: PASSWORD })).status, String(target)).toBe(404);
  }
  await database.db.run('UPDATE users SET made_by = NULL WHERE id = ?', [kidId]);
  expect((await admin.get('/api/api-keys')).json.kids).toEqual([]);
  expect((await admin.post('/api/api-keys', { name: 'x', grants: { media: 'read' }, for_kid: kidId, password: PASSWORD })).status).toBe(404);
  // And the password is still needed.
  await database.db.run('UPDATE users SET made_by = ? WHERE id = ?', [adultId, kidId]);
  expect((await admin.post('/api/api-keys', { name: 'x', grants: { media: 'read' }, for_kid: kidId, password: 'wrong-password-here' })).status).toBe(400);
  // Any adult of the household may make one for the kid, and then it is theirs to manage.
  const theirs = await makeKidKey(second, kidId, { media: 'read' }, 'Second adult key');
  expect((await second.get('/api/api-keys')).json.keys.map((k: { id: number }) => k.id)).toEqual([theirs.id]);
});

it('a kid key is refused when turned off, and the adult narrows, turns it on again, and deletes it', async () => {
  const { admin, kidId } = await houseWithKid();
  const { key, id } = await makeKidKey(admin, kidId, { media: 'read', groceries: 'read' });
  const s = script(key);
  expect((await s.get('/api/kitchen/grocery')).status).toBe(200);
  expect((await admin.put(`/api/api-keys/${id}`, { on: false })).json.keys[0].on).toBe(false);
  expect((await s.get('/api/kitchen/grocery')).status).toBe(401);
  expect((await admin.put(`/api/api-keys/${id}`, { on: true })).json.keys[0].on).toBe(true);
  expect((await s.get('/api/kitchen/grocery')).status).toBe(200);
  expect((await admin.put(`/api/api-keys/${id}`, { grants: { media: 'read' } })).json.keys[0].grants).toEqual({ media: 'read' });
  expect((await s.get('/api/kitchen/grocery')).status).toBe(403);
  expect((await s.get('/api/media')).status).toBe(200);
  expect((await admin.delete(`/api/api-keys/${id}`)).json.keys).toEqual([]);
  expect((await s.get('/api/media')).status).toBe(401);
});

it('a kid key stops when the kid sign-in ends or the adult who made it is no longer an adult, and the limit counts per kid', async () => {
  const { admin, kidId } = await houseWithKid();
  const { key } = await makeKidKey(admin, kidId, { media: 'read' });
  expect((await script(key).get('/api/media')).status).toBe(200);
  await database.db.run("UPDATE users SET ends_on = '2000-01-01' WHERE id = ?", [kidId]);
  expect((await script(key).get('/api/media')).status).toBe(401);
  await database.db.run('UPDATE users SET ends_on = NULL WHERE id = ?', [kidId]);
  expect((await script(key).get('/api/media')).status).toBe(200);
  await database.db.run('UPDATE api_keys SET made_by = NULL');
  expect((await script(key).get('/api/media')).status).toBe(401);
  await database.db.run('DELETE FROM api_keys');
  for (let n = 0; n < 10; n += 1) await makeKidKey(admin, kidId, { media: 'read' }, `Key ${n}`);
  const eleventh = await admin.post('/api/api-keys', { name: 'One more', grants: { media: 'read' }, for_kid: kidId, password: PASSWORD });
  expect(eleventh.status).toBe(400);
  expect(eleventh.json.detail).toMatch(/10 keys/);
  // The adult's own keys are counted apart.
  await makeKey(admin, { media: 'read' }, 'Mine');
});

it('a key with only the Things part gets no Collection titles from the room map search', async () => {
  const { admin } = await people();
  const room = (await admin.post('/api/things/places', { name: 'Den' })).json.find((p: { name: string }) => p.name === 'Den').id;
  const shelf = (await admin.post('/api/things/places', { name: 'Tall shelf', parent_id: room })).json.find((p: { name: string }) => p.name === 'Tall shelf').id;
  expect((await admin.put(`/api/things/places/${room}/map`, { cols: 4, rows: 3 })).status).toBe(200);
  expect((await admin.put(`/api/things/places/${room}/map/spot`, { spot_id: shelf, x: 0, y: 0, w: 2, h: 1 })).status).toBe(200);
  expect((await admin.post('/api/media', { type: 'film', title: 'Zebra Night', copy: { format: 'DVD', place_id: shelf } })).status).toBe(201);
  expect((await admin.get(`/api/things/places/${room}/map/find?q=zebra`)).json.things.map((t: { name: string }) => t.name)).toEqual(['Zebra Night']);
  const s = script((await makeKey(admin, { things: 'read' })).key);
  const found = await s.get(`/api/things/places/${room}/map/find?q=zebra`);
  expect(found.status).toBe(200);
  expect(found.json).toEqual({ spots: [], things: [] });
});

it('a gun on a plan is never named to a key, and a key cannot put one on a plan', async () => {
  const { admin } = await people();
  await admin.post('/api/things/catalog/make', { key: 'hunting.firearms' });
  const kinds = (await admin.get('/api/things/kinds')).json as { id: number; name: string }[];
  const gun = (await admin.post('/api/things/items', { kind_id: kinds.find((k) => k.name === 'Firearms')!.id, name: 'Deer rifle' })).json;
  const plan = (await admin.post('/api/plans', { name: 'Deer camp', start_day: '2046-11-05', end_day: '2046-11-08' })).json;
  const line = await admin.post(`/api/plans/${plan.id}/items`, { kind: 'thing', ref_id: gun.id });
  expect(line.status).toBe(201);
  const lineId = (line.json.items_list as { id: number }[])[0]!.id;
  const s = script((await makeKey(admin, { plans: 'change' })).key);
  // The plan comes back without the gun on it, and its line cannot be read or changed by number.
  const got = await s.get(`/api/plans/${plan.id}`);
  expect(got.text).not.toMatch(/Deer rifle/);
  expect((await s.put(`/api/plans/items/${lineId}`, { note: 'x' })).status).toBe(404);
  expect((await s.delete(`/api/plans/items/${lineId}`)).status).toBe(404);
  // A line that points at the gun by ref_id is refused, but one for a recipe with the same number is not mistaken for it.
  expect((await s.post(`/api/plans/${plan.id}/items`, { kind: 'thing', ref_id: gun.id })).status).toBe(404);
  expect((await s.post(`/api/plans/${plan.id}/items`, { kind: 'task', label: 'Buy ice' })).status).toBe(201);
});
