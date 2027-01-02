/** A home that remembers, by address: ties, stories, looking back and the year in review. Who may reach what, and who sees what. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';

const PASSWORD = 'correct-horse-battery';
// 2046-03-05 is a Monday.
const MONDAY = new Date(2046, 2, 5, 10, 0, 0);
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
let time: Date;
const errors: unknown[] = [];

function visitor() {
  let session = '';
  async function ask(method: string, address: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(base + address, {
      method,
      headers: { ...(session ? { Cookie: session } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) session = set.split(';')[0]!;
    const text = await response.text();
    const type = response.headers.get('content-type') ?? '';
    return { status: response.status, json: type.startsWith('application/json') ? JSON.parse(text) : undefined, text, type };
  }
  return {
    get: (address: string, headers?: Record<string, string>) => ask('GET', address, undefined, headers),
    post: (address: string, body?: unknown, headers?: Record<string, string>) => ask('POST', address, body, headers),
    put: (address: string, body?: unknown) => ask('PUT', address, body),
    delete: (address: string) => ask('DELETE', address),
  };
}
type Someone = ReturnType<typeof visitor>;

async function owner() {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  return admin;
}
async function member(admin: Someone, username: string) {
  expect((await admin.post('/api/users', { username, password: PASSWORD })).status).toBe(201);
  const someone = visitor();
  expect((await someone.post('/api/auth/login', { username, password: PASSWORD })).status).toBe(200);
  return someone;
}
async function makeKey(who: Someone, can: string[], name = 'Siri on my iPhone') {
  const made = await who.post('/api/keys', { name, can, password: PASSWORD });
  expect(made.status).toBe(201);
  return made.json.key as string;
}
const asKey = (key: string) => ({ Authorization: `Bearer ${key}` });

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

async function kidMember(admin: Someone, username: string) {
  const name = `Child ${username}`;
  const child = (await admin.post('/api/things/upkeep/members', { name })).json.find((m: { name: string }) => m.name === name);
  expect((await admin.post('/api/household/signins', { kind: 'kid', username, password: PASSWORD, child: child.id })).status).toBe(201);
  const someone = visitor();
  expect((await someone.post('/api/auth/login', { username, password: PASSWORD })).status).toBe(200);
  return someone;
}

it('a jotting is tied on a Yes, shows on the story of what it is tied to, and only for its writer', async () => {
  const admin = await owner();
  const bob = await member(admin, 'bob');
  const car = (await admin.post('/api/projects', { name: 'Crosstrek brakes' })).json;
  const note = (await admin.post('/api/jottings', { text: 'Crosstrek brakes squeal when cold' })).json;
  expect(note.asks).toEqual([{ kind: 'project', id: car.id, title: 'Crosstrek brakes', link: `/projects/${car.id}` }]);

  expect((await admin.put(`/api/jottings/${note.id}/ties`, { kind: 'project', target_id: car.id })).status).toBe(422);
  expect((await admin.put(`/api/jottings/${note.id}/ties`, { kind: 'spaceship', target_id: car.id, tied: true })).status).toBe(400);
  const tied = await admin.put(`/api/jottings/${note.id}/ties`, { kind: 'project', target_id: car.id, tied: true });
  expect([tied.status, tied.json.ties.map((t: { title: string }) => t.title), tied.json.asks]).toEqual([200, ['Crosstrek brakes'], []]);

  const story = await admin.get(`/api/story/project/${car.id}`);
  expect(story.status).toBe(200);
  expect(story.json).toMatchObject({ kind: 'project', title: 'Crosstrek brakes' });
  expect(story.json.entries.map((e: { what: string }) => e.what)).toEqual(['jotting', 'saved']);
  expect(story.json.entries[0]).toMatchObject({ text: 'Crosstrek brakes squeal when cold', own: true });

  // Bob can't tie Ana's jotting, and her project has no story for him.
  expect((await bob.put(`/api/jottings/${note.id}/ties`, { kind: 'project', target_id: car.id, tied: true })).status).toBe(404);
  expect((await bob.get(`/api/story/project/${car.id}`)).status).toBe(404);
  expect((await admin.get('/api/story/spaceship/1')).status).toBe(404);
  expect((await visitor().get(`/api/story/project/${car.id}`)).status).toBe(401);

  // Untie: the story goes back to what the project itself holds.
  expect((await admin.put(`/api/jottings/${note.id}/ties`, { kind: 'project', target_id: car.id, tied: null })).json.ties).toEqual([]);
  expect((await admin.get(`/api/story/project/${car.id}`)).json.entries.map((e: { what: string }) => e.what)).toEqual(['saved']);
});

it('looks back at a day, at this date in earlier years, and at a year', async () => {
  const admin = await owner();
  const bob = await member(admin, 'bob');
  // A year ago today: a plan, and a jotting.
  time = new Date(2045, 2, 5, 10, 0, 0);
  expect((await admin.post('/api/plans', { name: 'Lake weekend', start_day: '2045-03-05', end_day: '2045-03-06' })).status).toBe(201);
  expect((await admin.post('/api/jottings', { text: 'the lake house code is on the fridge' })).status).toBe(201);
  time = MONDAY;

  const day = await admin.get('/api/look-back?day=2045-03-05');
  expect(day.status).toBe(200);
  expect(day.json.lines.map((l: { kind: string; title: string }) => `${l.kind}: ${l.title}`)).toEqual(['plan: Lake weekend', 'jotting: the lake house code is on the fridge']);
  expect((await admin.get('/api/look-back?day=soon')).status).toBe(400);
  expect((await admin.get('/api/look-back?day=2046-03-06')).json.lines).toEqual([]);

  const same = await admin.get('/api/look-back/today?short=1');
  expect(same.json.years.map((y: { year: number; years_ago: number }) => [y.year, y.years_ago])).toEqual([[2045, 1]]);
  // Home offers the card now that there is a year to look back on.
  expect((await admin.get('/api/home')).json.cards).toContain('lookback');

  const year = await admin.get('/api/look-back/year/2045');
  expect(year.json).toMatchObject({ year: 2045, so_far: false, empty: false, plans: { count: 1, held: [{ name: 'Lake weekend' }] }, jottings: { written: 1, tied: 0 }, years: [2046, 2045] });
  // The other adult shares the plan, never the jotting.
  expect((await bob.get('/api/look-back?day=2045-03-05')).json.lines.map((l: { kind: string }) => l.kind)).toEqual(['plan']);
  expect((await bob.get('/api/look-back/year/2045')).json.jottings).toEqual({ written: 0, tied: 0 });
});

it('a kid, a key and a signed-out visitor reach none of it', async () => {
  const admin = await owner();
  const car = (await admin.post('/api/projects', { name: 'Crosstrek brakes' })).json;
  const kid = await kidMember(admin, 'charlie');
  const made = await admin.post('/api/api-keys', { name: 'A script', grants: { jottings: 'change', calendar: 'read' }, password: PASSWORD });
  expect(made.status).toBe(201);
  for (const address of [`/api/story/project/${car.id}`, '/api/look-back?day=2045-03-05', '/api/look-back/today', '/api/look-back/year/2045']) {
    expect((await kid.get(address)).status, address).toBe(403);
    expect([403, 404], address).toContain((await visitor().get(address, asKey(made.json.key))).status);
    expect((await visitor().get(address)).status, address).toBe(401);
  }
});

it('a date that repeats is saved from the page, shows each time it falls, and keeps repeating when a change does not say', async () => {
  const admin = await owner();
  const made = await admin.post('/api/calendar/events', { title: 'Piano lesson', day: '2046-03-06', time: '16:00', repeats: 'weekly', repeat_until: '2046-03-20' });
  expect([made.status, made.json.repeats, made.json.repeat_until]).toEqual([201, 'weekly', '2046-03-20']);
  expect((await admin.post('/api/calendar/events', { title: 'Yoga', day: '2046-03-06', repeats: 'daily' })).status).toBe(400);
  const month = (await admin.get('/api/calendar?start=2046-03-01&days=31')).json.filter((e: { title: string }) => e.title === 'Piano lesson');
  expect(month.map((e: { day: string; repeats: string }) => [e.day, e.repeats])).toEqual([['2046-03-06', 'weekly'], ['2046-03-13', 'weekly'], ['2046-03-20', 'weekly']]);
  // An older app sends no "repeats": it stays as it was.
  const renamed = await admin.put(`/api/calendar/events/${made.json.id}`, { title: 'Piano', day: '2046-03-06', time: '16:00' });
  expect([renamed.json.title, renamed.json.repeats, renamed.json.repeat_until]).toEqual(['Piano', 'weekly', '2046-03-20']);
  const once = await admin.put(`/api/calendar/events/${made.json.id}`, { title: 'Piano', day: '2046-03-06', repeats: null });
  expect([once.json.repeats, once.json.repeat_until]).toEqual([null, null]);
  expect((await admin.get('/api/calendar?start=2046-03-01&days=31')).json.filter((e: { title: string }) => e.title === 'Piano').map((e: { day: string }) => e.day)).toEqual(['2046-03-06']);
});
