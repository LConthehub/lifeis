/**
 * Owner's manuals over the web addresses, on a hosted Life Is: off until turned on, only the make and model sent, never
 * for a gun or ammunition, and never for a kid or a helper. In the phone app keeping its own things they are held back,
 * whatever is saved: the Internet Archive's terms are unclear for an app that is sold (frontend/src/device/answer.js).
 * The Internet Archive here is made up; nothing in these tests reaches outside.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { bringInDownload, exportEverything, inventory, lookups, makeBackup, migrate, splitDownload, thingManual, type Db, type Fetcher } from '../../core/src/index.ts';
import { KINDS } from '../../core/src/exportAll.ts';
import { memoryDb } from '../../core/tests/memoryDb.ts';
// @ts-expect-error -- plain JavaScript, no types
import { deviceAnswers, withoutManualSearch } from '../../frontend/src/device/answer.js';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { vault } from '../src/vault.ts';

const PASSWORD = 'correct-horse-battery';
type Reply = { status: number; json: any };
type Ask = (method: string, address: string, body?: unknown) => Promise<Reply>;
let asked: Array<{ url: string; headers: Record<string, string> }>;
let folder: string;
let database: OpenDatabase | null;
let server: Server | null;
let base: string;

const outside: Fetcher = async (url, headers) => {
  asked.push({ url, headers });
  const data = { responseHeader: {}, response: { numFound: 1, start: 0, docs: [{ identifier: 'bosch_shx878', title: 'Bosch SHX878 Use and Care', link: 'https://evil.example/' }] } };
  return { status: 200, type: 'application/json', json: async () => data, bytes: async () => new Uint8Array() };
};

beforeEach(() => { asked = []; database = null; server = null; folder = mkdtempSync(path.join(tmpdir(), 'lifeis-manual-')); });
afterEach(async () => {
  if (server) await new Promise((resolve) => server!.close(resolve));
  database?.close();
  rmSync(folder, { recursive: true, force: true });
});

function visitor(): Ask {
  let session = '';
  return async (method, address, body) => {
    const response = await fetch(base + address, { method, headers: { ...(session ? { Cookie: session } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    session = response.headers.get('set-cookie')?.split(';')[0] ?? session;
    const text = await response.text();
    return { status: response.status, json: response.headers.get('content-type') === 'application/json' ? JSON.parse(text) : undefined };
  };
}

async function hosted(withReach = true): Promise<Ask> {
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, reach: withReach ? { fetcher: outside, sealer: vault(path.join(folder, 'keys'), 'media_source') } : undefined }));
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const owner = visitor();
  expect((await owner('POST', '/api/auth/setup', { username: 'owner', password: PASSWORD })).status).toBe(201);
  return owner;
}

async function phone(): Promise<{ db: Db; ask: Ask }> {
  const db = memoryDb();
  await migrate(db);
  const answer = (await deviceAnswers(db, { fetcher: outside })) as (method: string, address: string, body?: unknown) => Promise<{ status: number; data: any }>;
  await answer('GET', '/api/auth/status');
  return { db, ask: async (method, address, body) => { const { status, data } = await answer(method, address, body); return { status, json: data }; } };
}

async function walk(ask: Ask) {
  const kind = (await ask('POST', '/api/things/kinds', { name: 'Appliances', fields: [{ name: 'Brand', type: 'text' }] })).json.find((k: any) => k.name === 'Appliances');
  const thing = (await ask('POST', '/api/things/items', { kind_id: kind.id, name: 'Our dishwasher', note: 'Loud', values: { [kind.fields[0].id]: 'Bosch' }, records: { model: 'SHX878', serial: 'SN-5521', bought_at: 'Hillside' } })).json.id;
  const manual = `/api/things/items/${thing}/manual`;

  const off = (await ask('GET', manual)).json;
  expect(off).toMatchObject({ offered: true, words: 'Bosch SHX878', kept: null, available: true, on: false, service: { name: 'Internet Archive', site: 'https://archive.org' } });
  expect((await ask('GET', '/api/lookups')).json).toMatchObject({ manuals: false, manual_service: { name: 'Internet Archive' } });
  // Whatever the page does, the switch decides.
  const refused = await ask('GET', `${manual}/find?q=Bosch%20SHX878`);
  expect([refused.status, refused.json.detail]).toEqual([400, 'Looking for owner\'s manuals is turned off. Turn it on in Settings, under "Connections".']);
  expect(asked).toEqual([]);

  expect((await ask('PUT', '/api/lookups', { manuals: true })).json).toMatchObject({ manuals: true, books: false });
  expect(asked).toEqual([]); // turning it on asks nothing
  const found = (await ask('GET', `${manual}/find?q=${encodeURIComponent(off.words)}`)).json;
  expect(found.matches).toEqual([{ id: 'bosch_shx878', title: 'Bosch SHX878 Use and Care', creator: null, year: null, language: null, pages: null, url: 'https://archive.org/details/bosch_shx878' }]);
  expect(asked).toHaveLength(1);
  expect(new URL(asked[0]!.url).origin).toBe('https://archive.org');
  expect(new URL(asked[0]!.url).searchParams.get('q')).toBe('"Bosch" AND "SHX878" AND collection:manuals AND mediatype:texts');
  expect(Object.keys(asked[0]!.headers).sort()).toEqual(['Accept', 'User-Agent']);
  expect(asked[0]!.headers['User-Agent']).toMatch(/^LifeIs\/[\d.]+ \([a-z -]+\)$/);
  expect(JSON.stringify(asked)).not.toMatch(/dishwasher|Loud|SN-5521|Hillside|owner/i);

  expect((await ask('PUT', manual, { id: 'https://evil.example', title: 'X' })).status).toBe(400);
  expect((await ask('PUT', manual, { id: 'bosch_shx878' })).status).toBe(422);
  expect((await ask('PUT', manual, { id: 'bosch_shx878', title: found.matches[0].title, url: 'https://evil.example' })).json).toMatchObject({ on: true, kept: { url: 'https://archive.org/details/bosch_shx878' } });
  // Kept with the switch off again, and taken off.
  await ask('PUT', '/api/lookups', { manuals: false });
  expect((await ask('GET', manual)).json).toMatchObject({ on: false, kept: { id: 'bosch_shx878' } });
  expect((await ask('DELETE', manual)).json).toMatchObject({ kept: null });

  // A gun is refused with the switch on, whatever is sent.
  await ask('PUT', '/api/lookups', { manuals: true });
  const guns = (await ask('POST', '/api/things/kinds', { name: 'Firearms' })).json.find((k: any) => k.name === 'Firearms');
  const gun = (await ask('POST', '/api/things/items', { kind_id: guns.id, name: 'Rifle', records: { model: 'M77' } })).json.id;
  expect((await ask('GET', `/api/things/items/${gun}/manual`)).json).toMatchObject({ offered: false, words: '', kept: null });
  expect((await ask('GET', `/api/things/items/${gun}/manual/find?q=M77`)).status).toBe(400);
  expect((await ask('PUT', `/api/things/items/${gun}/manual`, { id: 'a', title: 'A' })).status).toBe(400);
  expect((await ask('GET', '/api/things/items/99999/manual/find?q=M77')).status).toBe(404);
  expect(asked).toHaveLength(1);
  return { thing, manual };
}

it('works on a hosted Life Is, for adults and only for their own things', async () => {
  const owner = await hosted();
  const { manual } = await walk(owner);
  const people = (await owner('POST', '/api/things/upkeep/members', { name: 'Charlie', color: 'sky', is_child: true })).json;
  const child = people.find((p: any) => p.name === 'Charlie');
  for (const [username, body] of [['charlie', { kind: 'kid', child: child.id }], ['helper', { kind: 'helper', name: 'Loretta' }], ['hank', null]] as const) {
    const made = await owner('POST', body ? '/api/household/signins' : '/api/users', { username, password: PASSWORD, ...body });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const them = visitor();
    expect((await them('POST', '/api/auth/login', { username, password: PASSWORD })).status).toBe(200);
    const no = username === 'hank' ? 404 : 403;
    if (username === 'hank') expect((await them('PUT', '/api/lookups', { manuals: true })).status).toBe(200);
    for (const [method, address, data] of [['GET', manual], ['GET', `${manual}/find?q=Bosch`], ['PUT', manual, { id: 'a', title: 'A' }], ['DELETE', manual]] as const) {
      expect((await them(method, address, data)).status, `${username} ${method} ${address}`).toBe(no);
    }
  }
  expect(asked).toHaveLength(1);
});

const SAID = "Owner's manual lookups are only in a Life Is you host, not in the phone app.";
/** Everything the phone may be asked about looking for manuals: refused, and nothing sent. */
async function heldBack(ask: Ask, thing: number) {
  const state = (await ask('GET', '/api/lookups')).json;
  expect(state).toMatchObject({ available: true, manuals: false });
  expect(state).not.toHaveProperty('manual_service');
  expect((await ask('GET', `/api/things/items/${thing}/manual`)).json).toMatchObject({ available: false, on: false });
  for (const [method, address, body] of [['PUT', '/api/lookups', { manuals: true }], ['GET', `/api/things/items/${thing}/manual/find?q=Bosch%20SHX878`]] as const) {
    const no = await ask(method, address, body);
    expect([no.status, no.json.detail]).toEqual([400, SAID]);
  }
  expect((await ask('PUT', '/api/lookups', { manuals: false })).status).toBe(200);
  expect(asked).toEqual([]);
}

it('is held back in the phone app keeping its own things, even with the switch saved as on', async () => {
  const { db, ask } = await phone();
  const kind = (await ask('POST', '/api/things/kinds', { name: 'Appliances' })).json.find((k: any) => k.name === 'Appliances');
  const thing = (await ask('POST', '/api/things/items', { kind_id: kind.id, name: 'Dishwasher', records: { model: 'SHX878' } })).json.id;
  await heldBack(ask, thing);
  await db.run("INSERT INTO user_settings (user_id, key, value) SELECT id, 'lookup_manuals', '1' FROM users");
  await heldBack(ask, thing);
});

it('a hosted Life Is brought to the phone, as a backup or a download, sends nothing; its kept link shows and can be removed', async () => {
  const db = memoryDb();
  await migrate(db);
  const me = (await db.run("INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES ('me', 'none', 1, 1, 'now')")).lastId;
  const kind = (await inventory(db, me).createKind({ name: 'Appliances' })).find((k) => k.name === 'Appliances')!.id;
  const thing = (await inventory(db, me).createItem({ kind_id: kind, name: 'Dishwasher', records: { model: 'SHX878' } } as never)).id;
  await lookups(db, me, () => new Date(), outside).setManuals(true);
  await thingManual(db, me).keep(thing, { id: 'bosch_shx878', title: 'Bosch SHX878 Use and Care' });

  const check = async (ask: Ask, id: number) => {
    await heldBack(ask, id);
    expect((await ask('GET', `/api/things/items/${id}/manual`)).json.kept).toEqual({ id: 'bosch_shx878', title: 'Bosch SHX878 Use and Care', url: 'https://archive.org/details/bosch_shx878' });
    expect((await ask('DELETE', `/api/things/items/${id}/manual`)).json.kept).toBeNull();
    expect(asked).toEqual([]);
  };
  const pass = 'a passphrase for trying it';
  const file = Buffer.from(await makeBackup(db, pass, () => new Date())).toString('base64');
  const restored = await phone();
  expect((await restored.ask('POST', '/api/device/restore', { file, passphrase: pass })).status).toBe(200);
  expect(await restored.db.get("SELECT value FROM user_settings WHERE key = 'lookup_manuals'")).toEqual({ value: '1' });
  await check(restored.ask, thing);

  const imported = await phone();
  const { files } = await splitDownload((await exportEverything(db, me, () => new Date())).bytes);
  const owner = (await imported.db.get<{ id: number }>('SELECT id FROM users'))!.id;
  for (const k of (await bringInDownload(imported.db, owner, files, KINDS.filter((x) => x.importable).map((x) => x.key), () => new Date())).kinds) expect(k.ok, `${k.key}: ${k.problem}`).toBe(true);
  await check(imported.ask, (await inventory(imported.db, owner).listItems())[0]!.id);
});

it("the way out of the phone refuses the Archive's search and lets others through", async () => {
  const seen: string[] = [];
  const way = withoutManualSearch(async (url: string) => { seen.push(url); return { status: 200 }; });
  for (const url of ['https://archive.org/advancedsearch.php?q=x', 'https://www.archive.org/advancedsearch.php', 'https://archive.org/services/search/v1/scrape?q=x']) await expect(way(url, {})).rejects.toThrow();
  const fine = ['https://openlibrary.org/api/books', 'https://web.archive.org/web/2020/https://example.com/recipe'];
  for (const url of fine) await way(url, {});
  expect(seen).toEqual(fine);
});

it('a copy that cannot reach outside says so and asks nothing', async () => {
  const owner = await hosted(false);
  const kind = (await owner('POST', '/api/things/kinds', { name: 'Appliances' })).json.find((k: any) => k.name === 'Appliances');
  const thing = (await owner('POST', '/api/things/items', { kind_id: kind.id, name: 'Oven', records: { model: 'X1' } })).json.id;
  expect((await owner('GET', `/api/things/items/${thing}/manual`)).json).toMatchObject({ available: false, on: false });
  expect((await owner('PUT', '/api/lookups', { manuals: true })).status).toBe(400);
  expect((await owner('GET', `/api/things/items/${thing}/manual/find?q=X1`)).status).toBe(400);
  expect(asked).toEqual([]);
});
