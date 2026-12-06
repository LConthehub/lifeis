/**
 * Every address that puts a delete in the trash, tried on the demo's full year: delete one row, bring it back, and the
 * whole database is as it was (every table but the trash itself).
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { resetDemo } from '../src/demo.ts';
import { TRASHED } from '../src/trashRoutes.ts';

const DEMO = { username: 'demo', password: 'demo-password-for-tests' };
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
let session = '';

async function ask(method: string, address: string, body?: unknown) {
  const response = await fetch(base + address, {
    method, headers: { ...(session ? { Cookie: session } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = response.headers.get('set-cookie');
  if (set) session = set.split(';')[0]!;
  const text = await response.text();
  return { status: response.status, json: (response.headers.get('content-type') ?? '').startsWith('application/json') ? JSON.parse(text) : undefined };
}

/** Each table's rows, as a fingerprint. */
async function fingerprint(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const tables = await database.db.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('trash', 'sessions') ORDER BY name`);
  for (const { name } of tables) {
    const rows = await database.db.all(`SELECT * FROM "${name}" ORDER BY rowid`);
    out[name] = createHash('sha256').update(JSON.stringify(rows, (_k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString('base64') : v))).digest('hex');
  }
  return out;
}

beforeAll(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-trash-'));
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  await resetDemo(database.db, DEMO);
  // Not a demo here: the demo refuses deletes, and these are real deletes.
  server = createServer(createApp({ db: database.db }));
  server.keepAliveTimeout = 120_000;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  expect((await ask('POST', '/api/auth/login', DEMO)).status).toBe(200);
}, 300_000);
afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
});

it('each delete that goes to the trash comes back whole, on a full year of records', async () => {
  const tried: string[] = [];
  const notWhole: string[] = [];
  const skipped: string[] = [];
  for (const [key, how] of Object.entries(TRASHED)) {
    if (how.id === 'last' || !/^[a-z/-]+:id$/.test(key)) { skipped.push(`${key} (address with two numbers)`); continue; }
    const ids = (await database.db.all<{ id: number }>(`SELECT rowid AS id FROM "${how.table}" ORDER BY rowid DESC LIMIT 5`)).map((r) => r.id);
    let done = false;
    for (const id of ids) {
      const before = await fingerprint();
      const gone = await ask('DELETE', '/api/' + key.replace(':id', String(id)));
      if (gone.status >= 400) continue;
      const trash = (await ask('GET', '/api/trash')).json as { id: number; label: string }[];
      if (trash.length === 0) { notWhole.push(`${key} ${id}: nothing went to the trash`); done = true; break; }
      const back = await ask('POST', `/api/trash/${trash[0]!.id}/back`);
      if (back.status !== 200) { notWhole.push(`${key} ${id}: could not come back (${back.status} ${JSON.stringify(back.json)})`); done = true; break; }
      const after = await fingerprint();
      const changed = Object.keys(before).filter((t) => before[t] !== after[t]);
      if (changed.length) notWhole.push(`${key} ${id}: these tables differ after bringing it back: ${changed.join(', ')}`);
      tried.push(key);
      done = true;
      break;
    }
    if (!done) skipped.push(`${key} (no row the demo person can delete)`);
  }
  console.log(`tried ${tried.length}; skipped ${skipped.length}:\n  ${skipped.join('\n  ')}`);
  expect(notWhole).toEqual([]);
  expect(tried.length).toBeGreaterThan(30);
}, 600_000);
