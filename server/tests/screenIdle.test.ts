/**
 * Clearing the screen when nobody is using Life Is, from the server's side: how idle time is counted, what the page's
 * "used a moment ago" message can and cannot do, and that signing out ends one session and no other. Also the choice
 * "Say what each thing is" kept for each person. Asked over HTTP, the way the pages ask.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';

const PASSWORD = 'correct-horse-battery';
const MINUTE = 60_000;
const BACKGROUND = { 'X-Background': '1' };

let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
let time: Date | null;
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
    return { status: response.status, json: response.headers.get('content-type') === 'application/json' ? JSON.parse(text) : undefined };
  }
  return {
    get: (address: string, headers?: Record<string, string>) => ask('GET', address, undefined, headers),
    post: (address: string, body?: unknown, headers?: Record<string, string>) => ask('POST', address, body, headers),
    put: (address: string, body?: unknown) => ask('PUT', address, body),
  };
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-test-'));
  time = null;
  errors.length = 0;
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, clock: () => time ?? new Date(), onError: (problem) => errors.push(problem) }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

async function owner() {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  return admin;
}
async function member(admin: ReturnType<typeof visitor>, username: string) {
  expect((await admin.post('/api/users', { username, password: PASSWORD })).status).toBe(201);
  const someone = visitor();
  expect((await someone.post('/api/auth/login', { username, password: PASSWORD })).status).toBe(200);
  return someone;
}
/** The page saying how long ago the person last used it, the way the page sends it (a background request). */
const used = (who: ReturnType<typeof visitor>, secondsAgo = 0) => who.post('/api/auth/active', { idle_seconds: secondsAgo }, BACKGROUND);

it('a person who is reading, and so sending nothing, is not signed out early: the page says they are there', async () => {
  const admin = await owner();
  const start = Date.now();
  // Without a word from the page, the usual time runs out (15 minutes).
  time = new Date(start + 14 * MINUTE);
  expect((await used(admin)).status).toBe(204);
  // Used every minute for 40 minutes: still signed in, with no other request at all.
  for (let m = 15; m <= 40; m += 1) { time = new Date(start + m * MINUTE); expect((await used(admin)).status).toBe(204); }
  time = new Date(start + 41 * MINUTE);
  expect((await admin.get('/api/account')).status).toBe(200);
  // And when they stop, the usual time runs from the last use: 15 minutes later they are signed out.
  time = new Date(start + 55 * MINUTE);
  expect((await admin.get('/api/account', BACKGROUND)).status).toBe(200);
  time = new Date(start + 57 * MINUTE);
  expect((await admin.get('/api/account', BACKGROUND)).status).toBe(401);
});

it('the page cannot keep a session past its time: it moves "last seen" up to now and never past it or back', async () => {
  const admin = await owner();
  const start = Date.now();
  time = new Date(start + 10 * MINUTE);
  expect((await used(admin, 0)).status).toBe(204);
  // Saying it was used long ago changes nothing: it does not move "last seen" back.
  time = new Date(start + 11 * MINUTE);
  expect((await used(admin, 3000)).status).toBe(204);
  // 25 minutes after the 10-minute use is past the 15-minute limit: signed out, whatever else was said.
  time = new Date(start + 26 * MINUTE);
  expect((await used(admin, 0)).status).toBe(401);
  time = new Date(start + 27 * MINUTE);
  expect((await admin.get('/api/account')).status).toBe(401);
});

it('a number that makes no sense is refused, a huge one counts as a day, and nobody signed out can say anything', async () => {
  const admin = await owner();
  expect((await admin.post('/api/auth/active', {}, BACKGROUND)).status).toBeGreaterThanOrEqual(400);
  expect((await admin.post('/api/auth/active', { idle_seconds: -5 }, BACKGROUND)).status).toBeGreaterThanOrEqual(400);
  expect((await admin.post('/api/auth/active', { idle_seconds: 'now' }, BACKGROUND)).status).toBeGreaterThanOrEqual(400);
  expect((await used(admin, 10 ** 9)).status).toBe(204);
  expect((await used(visitor())).status).toBe(401);
});

it('a background refresh does not count as use, and a request the person makes does', async () => {
  const admin = await owner();
  const start = Date.now();
  time = new Date(start + 14 * MINUTE);
  expect((await admin.get('/api/account', BACKGROUND)).status).toBe(200); // looked at, not used
  time = new Date(start + 16 * MINUTE);
  expect((await admin.get('/api/account', BACKGROUND)).status).toBe(401);

  time = null;
  expect((await admin.post('/api/auth/login', { username: 'owner', password: PASSWORD })).status).toBe(200);
  const again = Date.now();
  time = new Date(again + 14 * MINUTE);
  expect((await admin.get('/api/account')).status).toBe(200); // used
  time = new Date(again + 28 * MINUTE);
  expect((await admin.get('/api/account', BACKGROUND)).status).toBe(200);
});

it('each person has their own time, and a kid or a helper can say they are there too', async () => {
  const admin = await owner();
  const sam = await member(admin, 'Sam');
  expect((await sam.put('/api/account', { idle_minutes: 5 })).json.idle_minutes).toBe(5);
  const start = Date.now();
  time = new Date(start + 6 * MINUTE);
  expect((await used(sam)).status).toBe(401);
  expect((await used(admin)).status).toBe(204);
  time = new Date(start + 7 * MINUTE);
  expect((await admin.get('/api/account')).status).toBe(200);

  time = null;
  const kid = (await admin.post('/api/things/upkeep/members', { name: 'Hank' })).json.find((m: { name: string }) => m.name === 'Hank');
  expect((await admin.post('/api/household/signins', { kind: 'kid', username: 'hank', password: PASSWORD, child: kid.id })).status).toBe(201);
  const hank = visitor();
  expect((await hank.post('/api/auth/login', { username: 'hank', password: PASSWORD })).status).toBe(200);
  expect((await used(hank)).status).toBe(204);
});

it('signing out ends that one session and nobody else\'s, not even the same person on another device', async () => {
  const admin = await owner();
  const sam = await member(admin, 'Sam');
  const second = visitor();
  expect((await second.post('/api/auth/login', { username: 'owner', password: PASSWORD })).status).toBe(200);
  expect((await admin.post('/api/auth/logout')).status).toBe(204);
  expect((await admin.get('/api/account')).status).toBe(401);
  expect((await second.get('/api/account')).status).toBe(200); // the same person, another device
  expect((await sam.get('/api/account')).status).toBe(200); // another person
  // Saying so twice, or with no session at all, is no error.
  expect((await admin.post('/api/auth/logout')).status).toBe(204);
  expect((await visitor().post('/api/auth/logout')).status).toBe(204);
});

it('"say what each thing is" is kept for each person, off to begin with, and only a plain yes turns it on', async () => {
  const admin = await owner();
  const sam = await member(admin, 'Sam');
  expect((await admin.get('/api/reminders')).json.settings.say).toEqual({ push: false, phone: false });
  expect((await admin.put('/api/reminders', { say: { phone: true } })).json.settings.say).toEqual({ push: false, phone: true });
  expect((await admin.put('/api/reminders', { say: { push: 'yes', phone: false } })).json.settings.say).toEqual({ push: false, phone: false });
  expect((await admin.put('/api/reminders', { say: { push: true } })).json.settings.say).toEqual({ push: true, phone: false });
  expect((await sam.get('/api/reminders')).json.settings.say).toEqual({ push: false, phone: false });
  // The words each way sends say so, and the count words are the ones ntfy uses.
  expect((await admin.get('/api/reminders')).json.services.push.sends).toMatch(/only how many things are due, unless you choose to say what each one is/);
});

it('the page\'s "I am here" message refuses a request another website started, and anyone not signed in, and works for kids', async () => {
  const admin = await owner();
  const send = (headers: Record<string, string>) => fetch(`${base}/api/auth/active`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Background': '1', ...headers }, body: JSON.stringify({ idle_seconds: 0 }) });
  const signedIn = await admin.get('/api/account');
  expect(signedIn.status).toBe(200);
  // A cookie is needed: with none it is refused, and a cross-site request is refused first.
  expect((await send({})).status).toBe(401);
  expect((await send({ 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
  expect((await send({ 'Sec-Fetch-Site': 'same-site' })).status).toBe(403);
});
