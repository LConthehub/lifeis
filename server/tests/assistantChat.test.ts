/** The chat with Claude over the web addresses: the visit's messages pass through, and another person's records never go. */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { vault } from '../src/vault.ts';

const PASSWORD = 'correct-horse-battery';
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
const errors: unknown[] = [];
type Asked = { url: string; headers: Record<string, string>; body: { messages: { role: string; content: unknown }[]; tools: { name: string }[] } };
const asked: Asked[] = [];
let replies: unknown[] = [];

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
  return { get: (a: string) => ask('GET', a), post: (a: string, b?: unknown) => ask('POST', a, b), put: (a: string, b?: unknown) => ask('PUT', a, b) };
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-test-'));
  errors.length = 0; asked.length = 0; replies = [];
  // A stand-in for Claude's address: it keeps what it is sent and answers in turn. The real one is never called.
  const fetcher = async (url: string, headers: Record<string, string>, send?: { body: string }) => {
    asked.push({ url, headers, body: JSON.parse(send?.body ?? '{}') });
    const body = replies.shift() ?? { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] };
    return { status: 200, type: 'application/json', json: async () => body, bytes: async () => new Uint8Array() };
  };
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, clock: () => new Date(2046, 2, 5, 12, 0, 0), assistant: { fetcher: fetcher as never, sealer: vault(path.join(folder, 'keys'), 'assistant') }, onError: (problem) => errors.push(problem) }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

it("passes the visit's messages through, keeps the photo model, and never hands Claude another person's media", async () => {
  const admin = visitor();
  expect((await admin.post('/api/auth/setup', { username: 'Owner', password: PASSWORD })).status).toBe(201);
  expect((await admin.post('/api/users', { username: 'Guest', password: PASSWORD })).status).toBe(201);
  const guest = visitor();
  expect((await guest.post('/api/auth/login', { username: 'Guest', password: PASSWORD })).status).toBe(200);
  expect((await guest.post('/api/media', { type: 'film', title: 'Guest Only Film' })).status).toBe(201);
  expect((await admin.post('/api/media', { type: 'show', title: 'Owner Show' })).status).toBe(201);

  const on = await admin.put('/api/assistant', { enabled: true, url: 'https://api.anthropic.com/v1', cloud_ok: true, key: 'sk-ant-test', model: 'claude-haiku-5-5', photo_model: 'claude-sonnet-5-5', areas: ['media'] });
  expect(on.json).toMatchObject({ chat: true, photo_model: 'claude-sonnet-5-5', areas: ['media'] });
  expect(on.text).not.toContain('sk-ant-test');
  expect((await admin.put('/api/assistant', { photo_model: '' })).json.photo_model).toBe('');

  replies = [{ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'm', name: 'get_media', input: {} }] }, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'You have **Owner Show**.' }] }];
  const got = await admin.post('/api/assistant/ask', { question: 'What can I watch?', history: [{ role: 'user', text: 'Hello' }, { role: 'assistant', text: 'Hi.' }] });
  expect(got.status).toBe(200);
  expect(got.json).toMatchObject({ answer: 'You have **Owner Show**.', suggestions: [], given: { earlier_messages_sent: 2 } });
  expect(asked[0]!.url).toBe('https://api.anthropic.com/v1/messages');
  expect(asked[0]!.body.messages.map((m) => m.content)).toEqual(['Hello', 'Hi.', 'What can I watch?']);
  // The connector's own tools for the checked part (media is the connector's lists), then the assistant's two.
  const offered = asked[0]!.body.tools.map((t) => t.name);
  expect(offered).toEqual(expect.arrayContaining(['get_lists', 'add_to_list', 'mark_list_title_done', 'remove_from_list', 'get_media', 'suggest_wanted']));
  expect(offered.filter((n) => /grocer|pantry|meal|recipe|event|spending/.test(n))).toEqual([]);
  // Yes runs a suggested change through /api/assistant/do; a look-up or an unchecked part is refused.
  expect((await admin.post('/api/assistant/do', { tool: 'get_lists', args: {} })).status).toBe(400);
  expect((await admin.post('/api/assistant/do', { tool: 'add_groceries', args: { items: ['milk'] } })).status).toBe(403);
  expect((await admin.post('/api/assistant/do', { tool: 'no_such_tool', args: {} })).status).toBe(400);
  const everything = JSON.stringify(asked) + got.text;
  expect(everything).toContain('Owner Show');
  expect(everything).not.toContain('Guest Only Film');
  // Nothing of the chat is kept.
  expect(JSON.stringify((await admin.get('/api/assistant')).json)).not.toMatch(/What can I watch|Hello/);
});
