/** Putting a .lifeis backup file back on a hosted Life Is: admin only, their password again, a safety copy first, all or nothing. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { makeBackup, restoreBackup } from '../../core/src/index.ts';

const PASSWORD = 'correct-horse-battery';
const PASS = 'a backup passphrase';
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
const labels = async () => (await database.db.all<{ label: string }>('SELECT label FROM grocery ORDER BY id')).map((r) => r.label);
beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-test-'));
  errors.length = 0;
  time = MONDAY;
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, restore: { safetyDir: path.join(folder, 'before-restore') }, clock: () => time, onError: (problem) => errors.push(problem) }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

it('puts a backup file back for the admin only, with their password, a safety copy first, and nothing changed when it cannot', async () => {
  const { admin, second } = await people();
  expect((await admin.post('/api/kitchen/grocery', { label: 'Eggs' })).status).toBe(201);
  const file = await makeBackup(database.db, PASS, () => time);
  expect((await admin.post('/api/kitchen/grocery', { label: 'Added after the backup' })).status).toBe(201);
  const send = (who: Someone, body: Record<string, unknown>) => who.post('/api/backup/restore', { file: Buffer.from(file).toString('base64'), passphrase: PASS, password: PASSWORD, ...body });

  expect((await admin.get('/api/backup/restore')).json).toEqual({ available: true, admin: true });
  expect((await second.get('/api/backup/restore')).json).toEqual({ available: true, admin: false });
  expect((await send(second, {})).status).toBe(403);
  expect((await send(admin, { password: 'not-the-password-here' })).status).toBe(400);
  expect((await send(admin, { passphrase: 'the wrong passphrase' })).status).toBe(400);
  expect((await send(admin, { file: 'bm90IGEgYmFja3Vw' })).status).toBe(400);
  // Refused ones changed nothing and set nothing aside.
  expect(existsSync(path.join(folder, 'before-restore'))).toBe(false);
  expect(await labels()).toContain('Added after the backup');

  const done = await send(admin, {});
  expect(done.status).toBe(200);
  expect(done.json.safety_copy).toMatch(/^lifeis-before-restore-.*\.lifeis$/);
  const labelsNow = (await database.db.all<{ label: string }>('SELECT label FROM grocery ORDER BY id')).map((r) => r.label);
  expect(labelsNow).toContain('Eggs');
  expect(labelsNow).not.toContain('Added after the backup');
  // The safety copy holds what was here before, and the same passphrase opens it.
  const safety = readdirSync(path.join(folder, 'before-restore'));
  expect(safety).toEqual([done.json.safety_copy]);
  const kept = new Uint8Array(readFileSync(path.join(folder, 'before-restore', safety[0]!)));
  await restoreBackup(database.db, kept, PASS, () => time);
  expect((await database.db.all<{ label: string }>('SELECT label FROM grocery')).map((r) => r.label)).toContain('Added after the backup');
});
