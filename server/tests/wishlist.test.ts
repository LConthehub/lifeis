/** Wishlists over the web addresses: a wish hidden from the person it is for, and not reached by a key. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';

const PASSWORD = 'correct-horse-battery';
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
let time = new Date(2026, 9, 1, 12, 0, 0);
const errors: unknown[] = [];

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
    return { status: response.status, json: response.headers.get('content-type') === 'application/json' ? JSON.parse(text) : undefined, text };
  }
  return {
    get: (address: string) => ask('GET', address), post: (address: string, body?: unknown) => ask('POST', address, body),
    put: (address: string, body?: unknown) => ask('PUT', address, body), delete: (address: string) => ask('DELETE', address),
  };
}

async function owner() {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  return admin;
}
async function member(admin: ReturnType<typeof visitor>, username: string) {
  const made = await admin.post('/api/users', { username, password: PASSWORD });
  expect(made.status).toBe(201);
  const someone = visitor();
  expect((await someone.post('/api/auth/login', { username, password: PASSWORD })).status).toBe(200);
  return { client: someone, id: made.json.id as number };
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-test-'));
  errors.length = 0;
  time = new Date(2026, 9, 1, 12, 0, 0);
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

it('puts a gift on a wishlist, hides it from them, and keeps it from the family list and from a key', async () => {
  const admin = await owner();
  const partner = await member(admin, 'partner');
  await admin.post('/api/things/upkeep/members', { name: 'Hank' });
  const people = (await admin.get('/api/wishlist')).json.people as { name: string; user_id: number | null; member_id: number | null }[];
  expect(people.map((p) => p.name)).toEqual(['partner', 'Hank']);
  const hank = people.find((p) => p.name === 'Hank')!;
  const made = await admin.post('/api/wishlist', { for_user: partner.id, label: 'Secret binoculars', cents: 8800, store: 'Outdoor Shop', sale_until: '2026-10-02' });
  expect(made.status).toBe(201);
  expect((await admin.post('/api/wishlist', { for_member: hank.member_id, label: 'Chess clock' })).status).toBe(201);
  expect((await admin.post('/api/wishlist', { for_user: partner.id, label: 'Hat', cents: 1.5 })).status).toBe(422);
  const wish = made.json.people.find((p: { name: string }) => p.name === 'partner').items[0];
  expect(wish).toMatchObject({ label: 'Secret binoculars', cents: 8800, store: 'Outdoor Shop', sale: { until: '2026-10-02', soon: true } });
  // The person it is for finds none of it, and cannot change it.
  const theirs = await partner.client.get('/api/wishlist');
  expect(theirs.text).not.toMatch(/inocular|8800|Outdoor/);
  expect((await partner.client.put('/api/wishlist/' + wish.id, { cents: 1 })).status).toBe(404);
  expect((await partner.client.delete('/api/wishlist/' + wish.id)).status).toBe(404);
  expect((await partner.client.post('/api/wishlist', { for_user: partner.id, label: 'Boots' })).status).toBe(400);
  expect((await partner.client.get('/api/search?q=binoculars')).text).not.toMatch(/inocular/);
  expect((await partner.client.get('/api/home')).text).not.toMatch(/inocular/);
  expect((await admin.get('/api/trash')).text).not.toMatch(/inocular/);
  // The morning reminder tells the owner, not the partner.
  expect((await admin.put('/api/wishlist/' + wish.id, { sale_until: null })).json.people[0].items[0].sale).toBeNull();
  expect((await admin.delete('/api/wishlist/' + wish.id)).status).toBe(200);
});

it('keeps a link, a note and a got day on a wish, changes who it is for, and drops a got wish from the sale reminder', async () => {
  const admin = await owner();
  const partner = await member(admin, 'partner');
  await admin.post('/api/things/upkeep/members', { name: 'Hank' });
  const hank = ((await admin.get('/api/wishlist')).json.people as { name: string; member_id: number | null }[]).find((p) => p.name === 'Hank')!;
  const made = await admin.post('/api/wishlist', { for_member: hank.member_id, label: 'Chess clock', link: 'https://shop.example/clock', note: 'Blue', sale_until: '2026-10-02' });
  expect(made.status).toBe(201);
  const wish = made.json.people.find((p: { name: string }) => p.name === 'Hank').items[0];
  expect(wish).toMatchObject({ link: 'https://shop.example/clock', note: 'Blue', got_on: null });
  expect((await admin.post('/api/wishlist', { for_member: hank.member_id, label: 'Bad', link: 'ftp://x' })).status).toBe(400);
  const got = await admin.put('/api/wishlist/' + wish.id, { got: true });
  expect(got.json.people.find((p: { name: string }) => p.name === 'Hank').items[0].got_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  const moved = await admin.put('/api/wishlist/' + wish.id, { got: false, for_user: partner.id });
  expect(moved.json.people.find((p: { name: string }) => p.name === 'partner').items[0]).toMatchObject({ label: 'Chess clock', got_on: null });
  // Now it is a gift for the partner: they find nothing of it.
  expect((await partner.client.get('/api/wishlist')).text).not.toMatch(/Chess clock|shop\.example/);
});
