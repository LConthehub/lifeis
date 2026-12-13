/** Wrong sign-ins from behind a proxy Life Is was not told to trust: one visitor can't lock the household out, guessing is still slowed per username, and the admin is warned. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp, parseProxies, sharedAddress, FORWARDED_SETTING } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';

const PASSWORD = 'correct-horse-battery';
const MONDAY = new Date(2046, 2, 5, 10, 0, 0);
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
let time: Date;
const errors: unknown[] = [];

/** One request, with the headers a reverse proxy would add. */
async function ask(method: string, address: string, body?: unknown, headers: Record<string, string> = {}, cookie = '') {
  const response = await fetch(base + address, {
    method,
    headers: { ...headers, ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]!, json: (response.headers.get('content-type') ?? '').startsWith('application/json') ? JSON.parse(text) : undefined };
}
const behind = (visitor: string) => ({ 'X-Forwarded-For': visitor });
const login = (username: string, password: string, headers: Record<string, string> = {}) => ask('POST', '/api/auth/login', { username, password }, headers);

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

it('behind a proxy it was not told to trust, wrong guesses at many usernames do not lock the household, but one username is still slowed and the admin is warned', async () => {
  const setup = await ask('POST', '/api/auth/setup', { username: 'Owner', password: PASSWORD });
  expect(setup.status).toBe(201);
  const admin = setup.cookie;
  expect((await ask('POST', '/api/users', { username: 'Second', password: PASSWORD }, {}, admin)).status).toBe(201);
  expect((await ask('GET', '/api/household', undefined, {}, admin)).json.proxy_warning).toBe(false);

  // A stranger behind the proxy tries 30 made-up usernames, a different one each time.
  for (let i = 0; i < 30; i += 1) expect((await login(`nobody${i}`, 'wrong-password-here', behind('203.0.113.9'))).status).toBe(401);
  // The household can still sign in, from the same (proxy) address.
  expect((await login('Second', PASSWORD, behind('198.51.100.4'))).status).toBe(200);
  expect((await login('Owner', PASSWORD, behind('198.51.100.5'))).status).toBe(200);

  // Guessing at one username is still slowed: after five wrong tries that username waits, whoever tries.
  for (let i = 0; i < 5; i += 1) expect((await login('Second', 'wrong-password-here', behind('203.0.113.9'))).status).toBe(401);
  const locked = await login('Second', PASSWORD, behind('198.51.100.4'));
  expect(locked.status).toBe(429);
  // Someone else is not affected by it.
  expect((await login('Owner', PASSWORD, behind('198.51.100.5'))).status).toBe(200);

  // The admin is told, in the household page.
  expect((await ask('GET', '/api/household', undefined, {}, admin)).json.proxy_warning).toBe(true);
});

it('straight to Life Is, with no proxy, one address that guesses at many usernames is still slowed as a whole', async () => {
  expect((await ask('POST', '/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  for (let i = 0; i < 20; i += 1) expect((await login(`nobody${i}`, 'wrong-password-here')).status).toBe(401);
  expect((await login('Owner', PASSWORD)).status).toBe(429);
});

it('a named proxy gets each visitor counted on their own', async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  database = await openDatabase(path.join(folder, 'data2'), path.join(folder, 'keys2'));
  server = createServer(createApp({ db: database.db, clock: () => time, onError: (problem) => errors.push(problem), trustedProxy: '127.0.0.1, ::1, ::ffff:127.0.0.1' }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  expect((await ask('POST', '/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  for (let i = 0; i < 20; i += 1) expect((await login(`nobody${i}`, 'wrong-password-here', behind('203.0.113.9'))).status).toBe(401);
  // That visitor is slowed, another one is not.
  expect((await login('Owner', PASSWORD, behind('203.0.113.9'))).status).toBe(429);
  expect((await login('Owner', PASSWORD, behind('198.51.100.5'))).status).toBe(200);
});

const fake = (from: string, headers: Record<string, string>) => ({ socket: { remoteAddress: from }, headers }) as never;

it('a sender on the public internet with a made-up forwarding header is still counted by its own address and raises no warning', async () => {
  const none = parseProxies('');
  expect(await sharedAddress(fake('203.0.113.7', { 'x-forwarded-for': '10.1.1.1' }), none, database.db, () => time)).toBe(false);
  expect(await sharedAddress(fake('203.0.113.7', { 'x-real-ip': '10.1.1.1' }), none, database.db, () => time)).toBe(false);
  expect((await database.db.get('SELECT value FROM settings WHERE key = ?', [FORWARDED_SETTING])) ?? null).toBe(null);
});

it('a nearby sender that carries a forwarding header, and is not a named proxy, is a shared address and is noted', async () => {
  const none = parseProxies('');
  expect(await sharedAddress(fake('172.18.0.2', { 'x-forwarded-for': '203.0.113.7' }), none, database.db, () => time)).toBe(true);
  expect(await sharedAddress(fake('::ffff:192.168.1.5', { 'x-forwarded-for': '203.0.113.7' }), none, database.db, () => time)).toBe(true);
  expect(await sharedAddress(fake('172.18.0.2', {}), none, database.db, () => time)).toBe(false);
  expect(await database.db.get('SELECT value FROM settings WHERE key = ?', [FORWARDED_SETTING])).toBeTruthy();
});

it('wrong keys from one visitor behind a proxy Life Is was not told to trust do not lock every key and connection, but guessing is still limited', async () => {
  const setup = await ask('POST', '/api/auth/setup', { username: 'Owner', password: PASSWORD });
  const admin = setup.cookie;
  const personal = (await ask('POST', '/api/keys', { name: 'Siri', can: ['groceries_read'], password: PASSWORD }, {}, admin)).json.key as string;
  const api = (await ask('POST', '/api/api-keys', { name: 'Script', grants: { groceries: 'change' }, password: PASSWORD }, {}, admin)).json.key as string;
  await database.db.run("INSERT INTO settings (key, value) VALUES ('ai_connector', '1')");
  const guess = (n: number) => 'lik_' + String(n).padStart(43, 'x');
  expect([(await fetch(base + '/api/voice/groceries', { headers: { Authorization: `Bearer ${guess(0)}` } })).status, (await fetch(base + '/api/kitchen/grocery', { headers: { Authorization: `Bearer lip_${'y'.repeat(43)}` } })).status, (await fetch(base + '/mcp', { method: 'POST', headers: { Authorization: `Bearer lia_${'z'.repeat(43)}`, 'Content-Type': 'application/json' }, body: '{}' })).status]).toEqual([401, 401, 401]);
  for (let i = 0; i < 30; i += 1) {
    expect((await fetch(base + '/api/voice/groceries', { headers: { Authorization: `Bearer ${guess(i)}`, 'X-Forwarded-For': '203.0.113.9' } })).status).toBe(401);
    expect((await fetch(base + '/api/kitchen/grocery', { headers: { Authorization: `Bearer lip_${'y'.repeat(43)}`, 'X-Forwarded-For': '203.0.113.9' } })).status).toBe(401);
    expect((await fetch(base + '/mcp', { method: 'POST', headers: { Authorization: `Bearer lia_${String(i).padStart(43, 'z')}`, 'X-Forwarded-For': '203.0.113.9', 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(401);
  }
  // The real ones still work for the household, from the same (proxy) address.
  expect((await fetch(base + '/api/voice/groceries', { headers: { Authorization: `Bearer ${personal}`, 'X-Forwarded-For': '198.51.100.4' } })).status).toBe(200);
  expect((await fetch(base + '/api/kitchen/grocery', { headers: { Authorization: `Bearer ${api}`, 'X-Forwarded-For': '198.51.100.4' } })).status).toBe(200);
  // But guessing is not free: a great many wrong ones do slow things down.
  let slowed = false;
  for (let i = 0; i < 400 && !slowed; i += 1) slowed = (await fetch(base + '/api/voice/groceries', { headers: { Authorization: `Bearer ${guess(1000 + i)}`, 'X-Forwarded-For': '203.0.113.9' } })).status === 429;
  expect(slowed).toBe(true);
});

it('straight to Life Is, with no proxy, wrong keys from one address are still limited as a whole', async () => {
  for (let i = 0; i < 20; i += 1) expect((await fetch(base + '/api/voice/groceries', { headers: { Authorization: `Bearer lik_${String(i).padStart(43, 'x')}` } })).status).toBe(401);
  expect((await fetch(base + '/api/voice/groceries', { headers: { Authorization: `Bearer lik_${'q'.repeat(43)}` } })).status).toBe(429);
});
