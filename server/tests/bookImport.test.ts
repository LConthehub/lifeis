/**
 * Recipes from a book (an epub): the household switch, who may use it, where it exists, and that what comes in stays private.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { everydayRoutes } from '../src/everydayRoutes.ts';
import { resetDemo } from '../src/demo.ts';
import { zip } from '../src/zip.ts';
import { kitchen, twoWeeks } from '../../core/src/index.ts';
import { weeknightFiles } from '../../core/tests/bookFixture.ts';

const PASSWORD = 'correct-horse-battery';
const NOW = new Date(2046, 2, 5, 10, 0, 0);
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
let demo = false;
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
    return { status: response.status, text, json: (response.headers.get('content-type') ?? '').startsWith('application/json') ? JSON.parse(text) : undefined };
  }
  return { get: (a: string, h?: Record<string, string>) => ask('GET', a, undefined, h), post: (a: string, b?: unknown, h?: Record<string, string>) => ask('POST', a, b, h), put: (a: string, b?: unknown) => ask('PUT', a, b) };
}
type Someone = ReturnType<typeof visitor>;

const book = (extra: Record<string, string> = {}) => zip(Object.entries(weeknightFiles(extra)).map(([p, text]) => ({ path: p, text }))).toString('base64');
const URL_ = '/api/kitchen/book-import';

async function household() {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'Charlie', password: PASSWORD })).status).toBe(201);
  expect((await admin.post('/api/users', { username: 'Loretta', password: PASSWORD })).status).toBe(201);
  const loretta = visitor();
  expect((await loretta.post('/api/auth/login', { username: 'Loretta', password: PASSWORD })).status).toBe(200);
  const child = (await admin.post('/api/things/upkeep/members', { name: 'Hank' })).json.find((m: { name: string }) => m.name === 'Hank');
  expect((await admin.post('/api/household/signins', { kind: 'kid', username: 'hank', password: PASSWORD, child: child.id })).status).toBe(201);
  const hank = visitor();
  expect((await hank.post('/api/auth/login', { username: 'hank', password: PASSWORD })).status).toBe(200);
  expect((await admin.post('/api/household/signins', { kind: 'helper', username: 'hal', password: PASSWORD, name: 'Hal' })).status).toBe(201);
  const hal = visitor();
  expect((await hal.post('/api/auth/login', { username: 'hal', password: PASSWORD })).status).toBe(200);
  return { admin, loretta, hank, hal };
}

async function start() {
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  if (demo) await resetDemo(database.db, { username: 'demo', password: 'demo-password-for-tests' });
  server = createServer(createApp({ db: database.db, clock: () => NOW, onError: (problem) => errors.push(problem), ...(demo ? { demo: { username: 'demo', password: 'demo-password-for-tests' } } : {}) }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
beforeEach(async () => { folder = mkdtempSync(path.join(tmpdir(), 'lifeis-test-')); errors.length = 0; demo = false; await start(); });
afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

const turnOn = async (who: Someone) => expect((await who.put(URL_, { on: true })).json.on).toBe(true);

it('is off at first: reading and saving are refused until a person in charge turns it on', async () => {
  const { admin } = await household();
  expect((await admin.get(URL_)).json).toMatchObject({ available: true, on: false, can_change: true });
  const refused = await admin.post(`${URL_}/read`, { file: book() });
  expect(refused.status).toBe(403);
  expect(refused.json.detail).toMatch(/turned off/);
  expect((await admin.post(`${URL_}/save`, { book: 'x', recipes: [{ title: 'A' }] })).status).toBe(403);
  await turnOn(admin);
  expect((await admin.post(`${URL_}/read`, { file: book() })).status).toBe(200);
  expect((await admin.put(URL_, { on: false })).json.on).toBe(false);
  expect((await admin.post(`${URL_}/read`, { file: book() })).status).toBe(403);
});

it('is for adults only: a kid and a helper are refused everything, a second adult may use it but not turn it on', async () => {
  const { admin, loretta, hank, hal } = await household();
  for (const who of [hank, hal]) {
    expect((await who.get(URL_)).status).toBe(403);
    expect((await who.put(URL_, { on: true })).status).toBe(403);
    expect((await who.post(`${URL_}/read`, { file: book() })).status).toBe(403);
    expect((await who.post(`${URL_}/save`, { book: 'x', recipes: [{ title: 'A' }] })).status).toBe(403);
  }
  const second = (await loretta.get(URL_)).json;
  expect(second).toMatchObject({ on: false, can_change: false });
  expect((await loretta.put(URL_, { on: true })).status).toBe(403);
  await turnOn(admin);
  expect((await loretta.post(`${URL_}/read`, { file: book() })).status).toBe(200);
});

it('is never reached by an API key', async () => {
  const { admin } = await household();
  await turnOn(admin);
  const made = await admin.post('/api/api-keys', { name: 'Script', grants: { recipes: 'change', groceries: 'change' }, password: PASSWORD });
  expect(made.status).toBe(201);
  for (const [method, address, body] of [['GET', URL_, undefined], ['PUT', URL_, { on: false }], ['POST', `${URL_}/read`, { file: book() }], ['POST', `${URL_}/save`, { book: 'x', recipes: [{ title: 'A' }] }]] as const) {
    const response = await fetch(base + address, { method, headers: { Authorization: `Bearer ${made.json.key}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    expect(response.status, `${method} ${address}`).toBe(403);
  }
  expect((await admin.get(URL_)).json.on).toBe(true);
});

it('is not in the phone app that keeps data on the phone: its address table has no such route', () => {
  const phone = everydayRoutes({} as never, {});
  expect(phone.some(([, pattern]) => pattern.test(`${URL_}`) || pattern.test(`${URL_}/read`) || pattern.test(`${URL_}/save`))).toBe(false);
});

it('is not in the demo, even when switched on', async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  demo = true;
  await start();
  const guest = visitor();
  expect((await guest.post('/api/auth/login', { username: 'demo', password: 'demo-password-for-tests' })).status).toBe(200);
  expect((await guest.get(URL_)).json).toMatchObject({ available: false, on: false });
  expect((await guest.put(URL_, { on: true })).status).toBe(403);
  expect((await guest.post(`${URL_}/read`, { file: book() })).status).toBe(403);
});

it('looks over a book, saves the checked recipes as from the book, and adds nothing twice', async () => {
  const { admin, hank } = await household();
  await turnOn(admin);
  const looked = await admin.post(`${URL_}/read`, { file: book() });
  expect(looked.json.title).toBe('Weeknight Suppers');
  expect(looked.json.recipes.map((r: { title: string }) => r.title)).toEqual(['Bean rice', 'Chicken and rice']);
  expect((await admin.get('/api/kitchen/recipes')).json).toEqual([]); // looking keeps nothing

  const chosen = looked.json.recipes.filter((r: { title: string }) => r.title === 'Bean rice').map((r: { input: unknown }) => r.input);
  const saved = await admin.post(`${URL_}/save`, { book: looked.json.title, recipes: chosen });
  expect(saved.status).toBe(201);
  expect(saved.json).toMatchObject({ added: 1, already: 0, failed: [] });
  const list = (await admin.get('/api/kitchen/recipes')).json;
  expect(list.map((r: { title: string }) => r.title)).toEqual(['Bean rice']);
  const one = (await admin.get(`/api/kitchen/recipes/${list[0].id}`)).json;
  expect(one).toMatchObject({ source_url: 'Book: Weeknight Suppers', servings: 4, prep_minutes: 10, cook_minutes: 25, from_book: true });
  expect(one.ingredients).toHaveLength(4);
  // The household's kids read it like any recipe.
  expect((await hank.get(`/api/kitchen/recipes/${list[0].id}`)).status).toBe(200);
  // Saving it again adds nothing.
  expect((await admin.post(`${URL_}/save`, { book: looked.json.title, recipes: chosen })).json).toMatchObject({ added: 0, already: 1 });
  expect((await admin.post(`${URL_}/save`, { book: 'x', recipes: [] })).status).toBe(400);
});

it('refuses a locked book with the plain words, and a file that is not a book', async () => {
  const { admin } = await household();
  await turnOn(admin);
  const locked = await admin.post(`${URL_}/read`, { file: book({ 'META-INF/rights.xml': '<rights/>' }) });
  expect(locked.status).toBe(400);
  expect(locked.json.detail).toBe('This book is locked (DRM). Life Is only reads books without DRM.');
  const junk = await admin.post(`${URL_}/read`, { file: Buffer.from('not a zip at all, just words').toString('base64') });
  expect(junk.status).toBe(400);
  expect(junk.json.detail).toMatch(/can't be read as a book/);
  expect((await admin.post(`${URL_}/read`, { file: 'not base64 !!' })).status).toBe(422);
});

it('keeps recipes from a book out of anything that shares recipes outward', async () => {
  const { admin } = await household();
  await turnOn(admin);
  const looked = await admin.post(`${URL_}/read`, { file: book() });
  await admin.post(`${URL_}/save`, { book: looked.json.title, recipes: looked.json.recipes.map((r: { input: unknown }) => r.input) });
  await admin.post('/api/kitchen/recipes', { title: 'Plain toast', ingredients_text: '2 slices bread', steps_text: 'Toast it.' });
  expect((await admin.get('/api/kitchen/recipes')).json).toHaveLength(3);

  // The download made to move recipes to another copy leaves them out.
  const me = (await database.db.get<{ id: number }>('SELECT id FROM users ORDER BY id LIMIT 1'))!.id;
  const kept = kitchen(database.db, me, () => NOW);
  expect((await kept.exportRecipes()).map((f) => f.path).join(' ')).not.toMatch(/Bean|Chicken/);
  expect((await kept.exportRecipes()).map((f) => f.path).join(' ')).toMatch(/Plain toast/);
  // What an AI app or the assistant is shown leaves them out.
  expect((await kept.listRecipes({ outward: true })).map((r) => r.title)).toEqual(['Plain toast']);
  expect(await kept.listRecipes()).toHaveLength(3);
  const sent = JSON.stringify(await twoWeeks(database.db, me, () => NOW).forAssistant());
  expect(sent).not.toMatch(/Bean rice|Chicken and rice/);
});
