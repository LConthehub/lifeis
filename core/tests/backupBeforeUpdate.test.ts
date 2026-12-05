/** Before an app update changes the phone's data, a copy is made, when weekly backups are on. (The phone's storage is stood in for here.) */
import { beforeEach, expect, it, vi } from 'vitest';

const store = new Map<string, unknown>();
const files = new Map<string, string>();
let refuseDocuments = false;
// The page-side file imports axios, which the core's own packages don't have. Nothing here sends anything.
vi.mock('axios', () => ({ default: {} }));
vi.mock('../../frontend/src/device/kept.js', () => ({
  kept: { get: async (name: string) => store.get(name) ?? null, set: async (name: string, value: unknown) => { store.set(name, value); }, remove: async (name: string) => { store.delete(name); } },
}));
const phone = {
  Directory: { Documents: 'DOCUMENTS', Data: 'DATA' },
  Filesystem: {
    writeFile: async ({ path, data, directory }: { path: string; data: string; directory: string }) => {
      if (refuseDocuments && directory === 'DOCUMENTS') throw new Error('not allowed here');
      files.set(`${directory}:${path}`, data);
    },
  },
};

// @ts-expect-error a page-side file, plain JavaScript with no types
import { backupBeforeUpdate } from '../../frontend/src/device/autoBackup.js';
import { makeBackup, restoreBackup } from '../src/backup.ts';
import { LATEST, MIGRATIONS, currentVersion, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

const PASS = 'weekly passphrase 123';
const PATH = 'Life Is/life-is-before-update.lifeis';

/** A database as the app before this update left it: every migration but the newest. */
async function older() {
  const db = memoryDb();
  for (const m of MIGRATIONS.filter((x) => x.number < LATEST)) {
    for (const statement of m.statements) await db.run(statement);
    await db.run(`PRAGMA user_version = ${m.number}`);
  }
  await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('me', 'none', 'now')");
  return db;
}
const unbase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

beforeEach(() => { store.clear(); files.clear(); refuseDocuments = false; });

it('makes a copy of the old shape before the update, when weekly backups are on, and the copy can be brought back', async () => {
  store.set('backup_passphrase', PASS);
  store.set('auto_backup', { on: true, last: null, where: 'documents', carry: false });
  const db = await older();
  const before = await currentVersion(db);
  await migrate(db, () => backupBeforeUpdate(db, makeBackup, phone).then(() => {}));
  expect(await currentVersion(db)).toBe(LATEST);
  const file = files.get(`DOCUMENTS:${PATH}`)!;
  expect(file).toBeTruthy();
  const fresh = memoryDb();
  await restoreBackup(fresh, unbase64(file), PASS);
  expect(await currentVersion(fresh)).toBe(LATEST);
  expect((await fresh.get<{ n: number }>('SELECT COUNT(*) AS n FROM users'))!.n).toBe(1);
  expect(before).toBeLessThan(LATEST);
});

it('makes nothing when weekly backups are off, and a new database is not copied', async () => {
  const db = await older();
  await migrate(db, () => backupBeforeUpdate(db, makeBackup, phone).then(() => {}));
  expect(files.size).toBe(0);
  const brand = memoryDb();
  let called = false;
  await migrate(brand, async () => { called = true; });
  expect(called).toBe(false);
});

it('falls back to the app\'s own storage, and replaces the one before', async () => {
  store.set('backup_passphrase', PASS);
  store.set('auto_backup', { on: true, last: null, where: 'app', carry: false });
  refuseDocuments = true;
  const db = await older();
  expect(await backupBeforeUpdate(db, makeBackup, phone)).toBe(true);
  expect(files.has(`DATA:${PATH}`)).toBe(true);
  const first = files.get(`DATA:${PATH}`);
  await backupBeforeUpdate(db, makeBackup, phone);
  expect(files.size).toBe(1);
  expect(files.get(`DATA:${PATH}`)).not.toBe(first);
});

it('never stops the app opening: a failure is recorded for Settings and the update goes ahead', async () => {
  store.set('backup_passphrase', 'short');
  store.set('auto_backup', { on: true, last: '2046-03-01T00:00:00.000Z', where: 'documents', carry: false });
  const db = await older();
  await migrate(db, () => backupBeforeUpdate(db, makeBackup, phone).then(() => {}));
  expect(await currentVersion(db)).toBe(LATEST);
  expect(files.size).toBe(0);
  const state = store.get('auto_backup') as { on: boolean; last: string; problem: string };
  expect(state.on).toBe(true);
  expect(state.last).toBe('2046-03-01T00:00:00.000Z');
  expect(state.problem).toMatch(/copy before the update wasn't made/);
});
