/** Download everything: the page says which language it shows (?lang=), and the README comes out in it. Nothing else in the zip changes. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { vault } from '../src/vault.ts';
import { splitDownload } from '../../core/src/index.ts';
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
    const bytes = new Uint8Array(await response.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    const type = response.headers.get('content-type') ?? '';
    return { status: response.status, json: type.startsWith('application/json') ? JSON.parse(text) : undefined, text, bytes };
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

it('passes the language to the README: es is Spanish, and anything else, or nothing, is English', async () => {
  const admin = await owner();
  expect((await admin.put('/api/kitchen/pantry', { name: 'Flour', quantity: 2, unit: 'kg' })).status).toBeLessThan(300);
  const readme = async (query: string) => {
    const got = await admin.get(`/api/export/everything.zip${query}`);
    expect(got.status).toBe(200);
    return (await splitDownload(got.bytes)).files;
  };
  const plain = await readme('');
  const spanish = await readme('?lang=es');
  expect(plain['README.txt']).toContain('WHAT IS IN IT');
  expect(plain['README.txt']).toContain('Made on 2046-03-05');
  expect(spanish['README.txt']).toContain('QUÉ HAY DENTRO');
  expect(spanish['README.txt']).toContain('Creado el 2046-03-05');
  expect(spanish['README.txt']).not.toContain('WHAT IS IN IT');
  for (const other of ['?lang=en', '?lang=ru', '?lang=tr', '?lang=', '?lang=xx', '?lang=ES']) expect((await readme(other))['README.txt'], other).toBe(plain['README.txt']);
  // The spreadsheets are the same in both: the language only changes what a person reads.
  expect(Object.keys(spanish)).toEqual(Object.keys(plain));
  for (const name of Object.keys(plain)) if (name !== 'README.txt') expect(spanish[name], name).toBe(plain[name]);
  expect(spanish['pantry.csv']).toContain('Flour');
});
