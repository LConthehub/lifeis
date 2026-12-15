/** Webhooks over the web addresses: what is sent, to whom, signed, and never anything private. */
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { remindHooks, type Fetcher } from '../../core/src/index.ts';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';

const PASSWORD = 'correct-horse-battery';
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
const errors: unknown[] = [];
type Sent = { url: string; headers: Record<string, string>; body: string };
let sent: Sent[] = [];
let answer = 200;
const fetcher: Fetcher = async (url, headers, send) => {
  sent.push({ url, headers, body: send?.body ?? '' });
  return { status: answer, type: 'text/plain', json: async () => ({}), bytes: async () => new Uint8Array() };
};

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
const settle = () => new Promise((r) => setTimeout(r, 300));

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-test-'));
  errors.length = 0;
  sent = [];
  answer = 200;
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, onError: (problem) => errors.push(problem), reach: { fetcher, sealer: { seal: (s) => s, unseal: (s) => s } } }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await settle();
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

async function people() {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  expect((await admin.post('/api/users', { username: 'Second', password: PASSWORD })).status).toBe(201);
  const second = visitor();
  expect((await second.post('/api/auth/login', { username: 'Second', password: PASSWORD })).status).toBe(200);
  return { admin, second };
}

it('a webhook hears a grocery line added, signed with its secret, with no name in it', async () => {
  const { admin } = await people();
  const made = await admin.post('/api/webhooks', { name: 'Kitchen display', url: 'http://192.168.1.20:8123/api/webhook/abc', areas: ['groceries'] });
  expect(made.status).toBe(201);
  expect(made.json.secret).toMatch(/^whsec_[0-9a-f]{48}$/);
  expect(made.json.sends).toMatch(/^Sends to 192\.168\.1\.20:8123: which part of Life Is changed/);

  const line = await admin.post('/api/kitchen/grocery', { label: 'Oat milk' });
  expect(line.status).toBe(201);
  const lineId = ((await admin.get('/api/kitchen/grocery')).json as { id: number }[])[0]!.id;
  await settle();
  expect(sent).toHaveLength(1);
  const [one] = sent;
  expect(one!.url).toBe('http://192.168.1.20:8123/api/webhook/abc');
  const body = JSON.parse(one!.body);
  // Adding a line answers with the whole list, so there is no one number to give.
  expect(body).toMatchObject({ event: 'groceries.added', area: 'groceries', action: 'added', record_id: null });
  expect(Object.keys(body).sort()).toEqual(['action', 'area', 'at', 'delivery', 'event', 'record_id']);
  expect(one!.body).not.toMatch(/Oat milk/i);
  expect(one!.headers['X-LifeIs-Event']).toBe('groceries.added');
  expect(one!.headers['X-LifeIs-Signature']).toBe('sha256=' + createHmac('sha256', made.json.secret).update(one!.body).digest('hex'));

  // Deleting it is heard too; a part it didn't pick is not.
  expect(typeof lineId).toBe('number');
  expect((await admin.delete(`/api/kitchen/grocery/${lineId}`)).status).toBeLessThan(300);
  await admin.post('/api/kitchen/recipes', { title: 'Toast', ingredients_text: '2 slices bread' });
  await settle();
  expect(sent.map((s) => JSON.parse(s.body).event)).toEqual(['groceries.added', 'groceries.deleted']);
  const listed = (await admin.get('/api/webhooks')).json;
  expect(listed.hooks[0].deliveries.map((d: { event: string; ok: boolean }) => [d.event, d.ok])).toEqual([['groceries.deleted', true], ['groceries.added', true]]);
});

it("the kitchen is shared, so another adult's grocery line is heard; their own things are not, unless the hook is for the whole house", async () => {
  const { admin, second } = await people();
  await admin.post('/api/webhooks', { url: 'https://hooks.example.com/mine', areas: ['groceries', 'things'] });
  await second.post('/api/kitchen/grocery', { label: 'Eggs' });
  expect((await second.post('/api/things/places', { name: 'Garage' })).status).toBe(201);
  await settle();
  expect(sent.map((s) => JSON.parse(s.body).event)).toEqual(['groceries.added']);

  sent = [];
  const house = await admin.post('/api/webhooks', { url: 'https://hooks.example.com/house', areas: ['things'], whole_house: true });
  expect(house.status).toBe(201);
  expect((await second.post('/api/things/places', { name: 'Shed' })).status).toBe(201);
  await settle();
  expect(sent.map((s) => [s.url, JSON.parse(s.body).event])).toEqual([['https://hooks.example.com/house', 'things.added']]);

  // Only the person in charge may hear the whole house.
  expect((await second.post('/api/webhooks', { url: 'https://hooks.example.com/x', areas: ['things'], whole_house: true })).status).toBe(403);
});

it('money, measures, medicines and gifts are never a part a webhook can pick, and send nothing', async () => {
  const { admin } = await people();
  for (const area of ['money', 'measures', 'medicines', 'mail', 'gifts', 'guns']) {
    expect((await admin.post('/api/webhooks', { url: 'https://hooks.example.com/a', areas: [area] })).status).toBe(400);
  }
  await admin.post('/api/webhooks', { url: 'https://hooks.example.com/all', areas: ['groceries', 'pantry', 'meals', 'recipes', 'chores', 'things', 'pets', 'garden', 'media', 'projects', 'calendar', 'plans', 'routines', 'jottings'] });
  await admin.post('/api/measures', { name: 'Weight', unit: 'lb' });
  await admin.post('/api/money/entries', { label: 'Coffee', cents: 450, day: '2046-03-05' });
  await settle();
  expect(sent).toEqual([]);
});

it('each person sees and changes only their own webhooks; a test is sent on asking; failing ones say so and stop after 20 tries', async () => {
  const { admin, second } = await people();
  const made = await admin.post('/api/webhooks', { url: 'https://hooks.example.com/t', areas: ['groceries'] });
  expect((await second.get('/api/webhooks')).json.hooks).toEqual([]);
  expect((await second.put(`/api/webhooks/${made.json.id}`, { on: false })).status).toBe(404);
  expect((await second.delete(`/api/webhooks/${made.json.id}`)).status).toBe(404);

  const tried = await admin.post(`/api/webhooks/${made.json.id}/test`);
  expect(tried.json.last_status).toBe('Delivered');
  expect(JSON.parse(sent.at(-1)!.body).event).toBe('test');

  answer = 500;
  for (let i = 0; i < 20; i += 1) await admin.post(`/api/webhooks/${made.json.id}/test`);
  const now = (await admin.get('/api/webhooks')).json.hooks[0];
  expect(now.on).toBe(false);
  expect(now.last_status).toMatch(/^Turned off after 20 failed tries in a row\. It answered 500\.$/);
  expect(now.deliveries).toHaveLength(20);

  const renewed = await admin.post(`/api/webhooks/${made.json.id}/secret`);
  expect(renewed.json.secret).not.toBe(made.json.secret);
  expect((await admin.delete(`/api/webhooks/${made.json.id}`)).status).toBe(200);
  expect((await admin.get('/api/webhooks')).json.hooks).toEqual([]);
});

it('a web address must be whole, http or https, with no password in it', async () => {
  const { admin } = await people();
  for (const url of ['not an address', 'ftp://example.com/x', 'https://user:pass@example.com/x', 'javascript:alert(1)']) {
    expect((await admin.post('/api/webhooks', { url, areas: ['groceries'] })).status, url).toBe(400);
  }
});

it('a gun or ammunition is never announced, not even to a whole-house webhook', async () => {
  const { admin } = await people();
  for (const key of ['hunting.firearms', 'hunting.ammunition', 'hunting.hunting-gear']) await admin.post('/api/things/catalog/make', { key });
  const kinds = (await admin.get('/api/things/kinds')).json as { id: number; name: string }[];
  await admin.post('/api/webhooks', { url: 'https://hooks.example.com/house', areas: ['things'], whole_house: true });
  await settle();
  sent = [];
  const gun = (await admin.post('/api/things/items', { kind_id: kinds.find((k) => k.name === 'Firearms')!.id, name: 'Deer rifle' })).json;
  await admin.put(`/api/things/items/${gun.id}`, { name: 'Old rifle' });
  await admin.delete(`/api/things/items/${gun.id}`);
  await settle();
  expect(sent).toEqual([]);
  await admin.post('/api/things/items', { name: 'Ladder', kind_id: kinds.find((k) => k.name === 'Hunting gear')!.id });
  await settle();
  expect(sent.map((s) => JSON.parse(s.body).event)).toEqual(['things.added']);
});

it("a chore is due today where the person is, by the time zone they saved with their reminders, not the day on this computer", async () => {
  const { admin } = await people();
  await admin.post('/api/webhooks', { url: 'https://hooks.example.com/zone', areas: ['chores'] });
  // A zone whose day is not this computer's day right now (the two extremes are 26 hours apart, so one always differs).
  const dayIn = (zone: string) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
  const machine = new Date().toLocaleDateString('en-CA');
  const zone = dayIn('Pacific/Kiritimati') !== machine ? 'Pacific/Kiritimati' : 'Etc/GMT+12';
  const there = dayIn(zone);
  expect(there).not.toBe(machine);
  const owner = (await database.db.get<{ id: number }>("SELECT id FROM users WHERE username = 'owner'"))!.id;
  await database.db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'reminders', ?)", [owner, JSON.stringify({ zone })]);
  const chore = (await admin.post('/api/things/upkeep', { name: 'Water the ferns', first_due: there, every_n: 1, every_unit: 'week' })).json;
  await settle();
  sent = [];
  await remindHooks(database.db, fetcher, new Date());
  expect(sent.map((s) => { const b = JSON.parse(s.body); return [b.event, b.record_id]; })).toEqual([['chores.due', chore.id]]);
});

it('a chore come due and pantry food run low are each told once, and low again only after it was restocked', async () => {
  const { admin } = await people();
  await admin.post('/api/webhooks', { url: 'https://hooks.example.com/r', areas: ['chores', 'pantry'] });
  const today = new Date().toLocaleDateString('en-CA');
  const chore = (await admin.post('/api/things/upkeep', { name: 'Water the ferns', first_due: today, every_n: 1, every_unit: 'week' })).json;
  const milk = (await admin.put('/api/kitchen/pantry', { name: 'milk', quantity: 1, unit: 'cup', low_at: 2 })).json;
  await settle();
  sent = [];
  await remindHooks(database.db, fetcher, new Date());
  const told = () => sent.map((s) => { const b = JSON.parse(s.body); return [b.event, b.record_id]; });
  expect(told().sort()).toEqual([['chores.due', chore.id], ['pantry.low', milk.id]].sort());
  // A reminder names the thing and says when it is due or how much is left, and never has money.
  const bodies = sent.map((s) => JSON.parse(s.body));
  expect(bodies.find((b) => b.event === 'chores.due')).toMatchObject({ area: 'chores', record_id: chore.id, name: 'Water the ferns', due_on: today });
  expect(bodies.find((b) => b.event === 'pantry.low')).toMatchObject({ area: 'pantry', record_id: milk.id, name: 'milk', amount: 1, unit: 'cup', low_at: 2 });
  expect(sent.every((s) => !/cents|price|cost|money|amount_cents/i.test(s.body))).toBe(true);

  // Looked at again: nothing new.
  sent = [];
  await remindHooks(database.db, fetcher, new Date());
  expect(sent).toEqual([]);

  // Restocked, then low again: told again.
  await admin.put('/api/kitchen/pantry', { name: 'milk', quantity: 4, unit: 'cup', low_at: 2 });
  await remindHooks(database.db, fetcher, new Date());
  await admin.put('/api/kitchen/pantry', { name: 'milk', quantity: 1, unit: 'cup', low_at: 2 });
  await settle();
  sent = [];
  await remindHooks(database.db, fetcher, new Date());
  expect(told()).toEqual([['pantry.low', milk.id]]);

  // One that did not get there is tried again on the next run, and only until it does.
  await admin.put('/api/kitchen/pantry', { name: 'milk', quantity: 4, unit: 'cup', low_at: 2 });
  await remindHooks(database.db, fetcher, new Date());
  await admin.put('/api/kitchen/pantry', { name: 'milk', quantity: 1, unit: 'cup', low_at: 2 });
  await settle();
  answer = 500;
  sent = [];
  await remindHooks(database.db, fetcher, new Date());
  expect(told()).toEqual([['pantry.low', milk.id]]);
  answer = 200;
  sent = [];
  await remindHooks(database.db, fetcher, new Date());
  expect(told()).toEqual([['pantry.low', milk.id]]);
  sent = [];
  await remindHooks(database.db, fetcher, new Date());
  expect(sent).toEqual([]);
});

it('a chore past its day is told once as chores.late and a bill is never told', async () => {
  const { admin } = await people();
  await admin.post('/api/webhooks', { url: 'https://hooks.example.com/late', areas: ['chores'] });
  const day = (back: number) => new Date(Date.now() - back * 86_400_000).toLocaleDateString('en-CA');
  const old = (await admin.post('/api/things/upkeep', { name: 'Clean the gutters', first_due: day(3), every_n: 1, every_unit: 'year' })).json;
  await admin.post('/api/things/upkeep', { name: 'Rent', kind: 'bill', amount_cents: 120000, first_due: day(0), every_n: 1, every_unit: 'month' });
  await settle();
  sent = [];
  await remindHooks(database.db, fetcher, new Date());
  const bodies = () => sent.map((s) => JSON.parse(s.body));
  expect(bodies().map((b) => [b.event, b.record_id])).toEqual([['chores.late', old.id]]);
  expect(bodies()[0]).toMatchObject({ name: 'Clean the gutters', due_on: day(3) });
  expect(sent.every((s) => !/Rent|120000|cents/.test(s.body))).toBe(true);
  // Looked at again the same day: nothing.
  sent = [];
  await remindHooks(database.db, fetcher, new Date());
  expect(sent).toEqual([]);
});
