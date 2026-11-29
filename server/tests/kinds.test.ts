/**
 * Kinds of sign-in: Adult, Kid and Helper. Asked the way the pages ask it, over HTTP, with a session cookie.
 * The big test walks the real route table: every address is allowed or refused for a kid and for a helper on purpose.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { CHECKS, HELPER_PARTS, RULES, refusal, ruleFor } from '../src/kinds.ts';

const PASSWORD = 'correct-horse-battery';
const ADULTS = 'This part is for adults.';
const HELPER_REFUSALS = [ADULTS, 'That has not been shared with you.', 'A helper can look but not change things.', 'A helper can look and check things off, but not add, change or remove.'];

let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
let time: Date | null;
let app: ReturnType<typeof createApp>;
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
    const bytes = Buffer.from(await response.arrayBuffer());
    const json = response.headers.get('content-type') === 'application/json' ? JSON.parse(bytes.toString('utf8')) : undefined;
    return { status: response.status, json };
  }
  return {
    get: (address: string) => ask('GET', address),
    post: (address: string, body?: unknown) => ask('POST', address, body ?? {}),
    put: (address: string, body?: unknown) => ask('PUT', address, body ?? {}),
    delete: (address: string) => ask('DELETE', address),
    ask,
  };
}
type Visitor = ReturnType<typeof visitor>;

async function start() {
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  app = createApp({ db: database.db, idleMinutes: 0, clock: () => time ?? new Date(), onError: (problem) => errors.push(problem) });
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-kinds-'));
  time = null;
  errors.length = 0;
  await start();
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

async function signedIn(username: string): Promise<Visitor> {
  const v = visitor();
  const answer = await v.post('/api/auth/login', { username, password: PASSWORD });
  expect([username, answer.status]).toEqual([username, 200]);
  return v;
}

/** The household: Owner (in charge), Hank (another adult), the child Charlie with a kid sign-in, and Loretta the helper. */
async function household() {
  const owner = visitor();
  expect((await owner.post('/api/auth/setup', { username: 'owner', password: PASSWORD })).status).toBe(201);
  expect((await owner.post('/api/users', { username: 'hank', password: PASSWORD })).status).toBe(201);
  const children = (await owner.post('/api/things/upkeep/members', { name: 'Charlie' })).json as { id: number; name: string }[];
  const charlie = children.find((c) => c.name === 'Charlie')!;
  const kid = await owner.post('/api/household/signins', { kind: 'kid', username: 'charlie', password: PASSWORD, child: charlie.id });
  expect(kid.status).toBe(201);
  const helper = await owner.post('/api/household/signins', { kind: 'helper', username: 'loretta', password: PASSWORD, name: 'Loretta' });
  expect(helper.status).toBe(201);
  return { owner, hank: await signedIn('hank'), charlie, kidId: kid.json.id as number, helperId: helper.json.id as number };
}

// ---------- the route table, walked ----------

/** A real address for a route's pattern: each capture is filled with something it accepts. */
const FILLS: Record<string, string> = {
  '[0-9]{1,15}': '1', '\\d{1,15}': '1', '\\d+': '1', '[a-z]{3,8}-\\d{1,15}': 'abc-1', '[a-z-]{1,40}': 'abc', 'chore|project|routine': 'chore',
  'pause|resume': 'pause', '[0-9]{4}-[0-9]{2}-[0-9]{2}': '2046-03-05',
};
function addressOf(pattern: RegExp): string {
  const text = pattern.source.replace(/^\^/, '').replace(/\$$/, '').split('\\/').join('/').split('\\.').join('.')
    .replace(/\((?:\?:)?([^()]*)\)/g, (_all, inner: string) => {
      const fill = FILLS[inner] ?? (/^[a-z|-]+$/.test(inner) ? inner.split('|')[0] : undefined);
      if (fill === undefined) throw new Error(`The test doesn't know how to fill ${inner} in ${pattern}. Add it to FILLS.`);
      return fill;
    })
    .replace(/\[0-9\]\{1,15\}/g, '1').replace(/\\d\{1,15\}/g, '1');
  if (!pattern.test(text)) throw new Error(`${text} is not matched by ${pattern}`);
  return text;
}

it('every address has a decision for kids and helpers: a new route without a row in kinds.ts fails here', () => {
  const missing: string[] = [];
  const used = new Set<string>();
  for (const [method, pattern] of app.routes) {
    const address = addressOf(pattern);
    const found = ruleFor(address);
    if (!found) missing.push(`${method} ${address}`);
    else used.add(found.part);
  }
  expect(missing).toEqual([]);
  // And no row is left over for an address that is gone.
  expect(Object.keys(RULES).filter((part) => !used.has(part))).toEqual([]);
  // A part is a word the address starts with, not a pattern: the first word of every address is plain.
  for (const [, pattern] of app.routes) expect(pattern.source).toMatch(/^\^\\\/api\\\/[a-z-]+(\\\/|\$|\(|\\\.)/);
});

it('what the owner said a kid may reach is reachable, and what a kid never reaches is not', () => {
  const kidMay = ['calendar', 'calendar/events', 'kitchen/grocery', 'kitchen/recipes', 'kitchen/plan', 'media/lists', 'things/upkeep', 'routines', 'routine-day', 'things/pets', 'manual', 'account', 'cooking/timers'];
  const kidNever = ['money', 'money/budget', 'money/safe', 'money/simplefin', 'pots', 'splits', 'shopping/prices', 'medicines', 'checkups', 'check-ins', 'care', 'incidents', 'jottings', 'measures', 'mail', 'assistant',
    'keys', 'security', 'household', 'reminders', 'lookups/product', 'weather', 'calendar/link', 'calendar/others', 'kitchen/recipes/from-web', 'connector', 'voice/today', 'users', 'export/everything.zip',
    'things/upkeep/members', 'things/upkeep/allowance', 'backup-copy', 'busy/link', 'manual/share'];
  for (const part of kidMay) expect(refusal('kid', 'GET', `/api/${part}`, []), part).toBeNull();
  for (const part of kidNever) expect(refusal('kid', 'GET', `/api/${part}`, []), part).toBe(ADULTS);
  // A part nobody listed is refused to a kid and to a helper.
  expect(refusal('kid', 'GET', '/api/some-new-page', [])).toBe(ADULTS);
  expect(refusal('helper', 'GET', '/api/some-new-page', ['kitchen/grocery'])).not.toBeNull();
  expect(refusal('adult', 'GET', '/api/some-new-page', [])).toBeNull();
});

it('a kid is walked through every route: each one is allowed or refused on purpose', async () => {
  const { kidId } = await household();
  expect(kidId).toBeGreaterThan(0);
  const charlie = await signedIn('charlie');
  let allowed = 0;
  let refused = 0;
  for (const [method, pattern] of app.routes) {
    if (/^\/api\/auth\/(logout|change-password)$/.test(addressOf(pattern))) continue; // would end this walk
    const address = addressOf(pattern);
    const answer = await charlie.ask(method, address, method === 'GET' || method === 'DELETE' ? undefined : {});
    const wanted = ruleFor(address)!.rule.kid;
    // A voice address answers to a personal key only (and a kid can't make one), so a plain refusal there counts.
    const said = (answer.status === 403 && answer.json?.detail === ADULTS) || (address.startsWith('/api/voice/') && answer.status === 401);
    expect(`${method} ${address} ${said ? 'refused' : 'allowed'}`).toBe(`${method} ${address} ${wanted ? 'allowed' : 'refused'}`);
    if (wanted) allowed += 1; else refused += 1;
  }
  expect(allowed).toBeGreaterThan(50);
  expect(refused).toBeGreaterThan(300);
}, 60_000);

it('a helper is walked through every route: nothing without a share, then only looking and checking off with one', async () => {
  const { owner, helperId } = await household();
  const loretta = await signedIn('loretta');
  const asked = async (method: string, address: string) => {
    const answer = await loretta.ask(method, address, method === 'GET' || method === 'DELETE' ? undefined : {});
    return (answer.status === 403 && HELPER_REFUSALS.includes(answer.json?.detail)) || (address.startsWith('/api/voice/') && answer.status === 401) ? 'refused' : 'allowed';
  };
  const notAuth = [...app.routes].filter(([, pattern]) => !/^\/api\/auth\/(logout|change-password)$/.test(addressOf(pattern)));
  // Nothing shared: only the plain things (the menu, her own sign-in) answer.
  for (const [method, pattern] of notAuth) {
    const address = addressOf(pattern);
    const rule = ruleFor(address)!.rule;
    const open = rule.helper === 'any' || (rule.helper === 'open' && method === 'GET');
    expect(`${method} ${address} ${await asked(method, address)}`).toBe(`${method} ${address} ${open ? 'allowed' : 'refused'}`);
  }
  // Everything that can be shared is shared by name.
  expect((await owner.put(`/api/household/signins/${helperId}`, { parts: HELPER_PARTS })).status).toBe(200);
  for (const [method, pattern] of notAuth) {
    const address = addressOf(pattern);
    const { part, rule } = ruleFor(address)!;
    const checking = CHECKS.find((c) => c.method === method && c.path.test(address.replace(/^\/api\//, '')));
    const reading = method === 'GET';
    const open = rule.helper === 'any' || (rule.helper === 'open' && reading) || (rule.helper === 'read' && reading && HELPER_PARTS.includes(part)) || (checking !== undefined && HELPER_PARTS.includes(checking.part));
    expect(`${method} ${address} ${await asked(method, address)}`).toBe(`${method} ${address} ${open ? 'allowed' : 'refused'}`);
  }
  // Nothing was added, changed or removed along the way except the check-offs, which found nothing to check.
  expect((await owner.get('/api/kitchen/grocery')).json).toEqual([]);
}, 60_000);

// ---------- the owner's words ----------

it('a kid cannot open money by typing the address, and what a kid adds stays their own', async () => {
  const { owner, hank, charlie: child } = await household();
  const charlie = await signedIn('charlie');
  expect((await charlie.get('/api/auth/status')).json.user).toMatchObject({ username: 'charlie', name: 'Charlie', kind: 'kid', is_admin: false });
  for (const address of ['/api/money', '/api/money/year', '/api/money/budget', '/api/pots', '/api/splits', '/api/medicines', '/api/incidents', '/api/mail', '/api/keys', '/api/household']) {
    const answer = await charlie.get(address);
    expect([address, answer.status, answer.json]).toEqual([address, 403, { detail: ADULTS }]);
  }
  expect((await charlie.post('/api/money/entries', { label: 'Candy', cents: 100, day: '2046-03-05' })).status).toBe(403);
  expect((await charlie.post('/api/household/signins', { kind: 'kid', username: 'sneaky', password: PASSWORD, child: child.id })).status).toBe(403);
  // What a kid may reach works. What they add is private to them, like an adult's.
  expect((await charlie.post('/api/kitchen/grocery', { label: 'Apples' })).status).toBe(201);
  expect((await charlie.get('/api/kitchen/grocery')).json.map((g: { label: string }) => g.label)).toEqual(['Apples']);
  expect((await owner.get('/api/kitchen/grocery')).json).toEqual([]);
  expect((await charlie.post('/api/things/pets', { name: 'George', species: 'dog' })).status).toBe(201);
  expect((await charlie.get('/api/things/pets')).json.map((p: { name: string }) => p.name)).toEqual(['George']);
  expect((await hank.get('/api/things/pets')).json).toEqual([]);
  // An adult's shared child is the kid's own sign-in, and the household lists them as a kid, not an adult.
  const seen = (await owner.get('/api/household')).json;
  expect(seen.adults.map((a: { name: string }) => a.name)).toEqual(['owner', 'hank']);
  expect(seen.signins.map((s: { name: string; kind: string; child: string | null }) => [s.name, s.kind, s.child])).toEqual([['Charlie', 'kid', 'Charlie'], ['Loretta', 'helper', null]]);
  expect(seen.children_free).toEqual([]);
  // The child cannot be taken out of the household while their sign-in is in it.
  expect((await owner.delete(`/api/things/upkeep/members/${child.id}`)).status).toBe(409);
});

it('any adult makes a kid sign-in, but only a person in charge makes a helper one, and only for a child in the household', async () => {
  const { owner, hank, charlie } = await household();
  const kidBy = await hank.post('/api/things/upkeep/members', { name: 'Hank Junior' });
  const junior = (kidBy.json as { id: number; name: string }[]).find((m) => m.name === 'Hank Junior')!;
  const made = await hank.post('/api/household/signins', { kind: 'kid', username: 'junior', password: PASSWORD, child: junior.id });
  expect(made.status).toBe(201);
  expect((await hank.post('/api/household/signins', { kind: 'helper', username: 'sitter', password: PASSWORD, name: 'Sitter' })).status).toBe(403);
  expect((await owner.post('/api/household/signins', { kind: 'helper', username: 'sitter', password: PASSWORD, name: 'Sitter' })).status).toBe(201);
  // One sign-in per child, no unknown child, and a helper is not tied to a child.
  expect((await owner.post('/api/household/signins', { kind: 'kid', username: 'again', password: PASSWORD, child: charlie.id })).status).toBe(409);
  expect((await owner.post('/api/household/signins', { kind: 'kid', username: 'nobody', password: PASSWORD, child: 99999 })).status).toBe(404);
  expect((await owner.post('/api/household/signins', { kind: 'kid', username: 'nobody', password: PASSWORD })).status).toBe(400);
  expect((await owner.post('/api/household/signins', { kind: 'helper', username: 'sitter2', password: PASSWORD, name: 'Sitter', child: charlie.id })).status).toBe(400);
  expect((await owner.post('/api/household/signins', { kind: 'adult', username: 'sneaky', password: PASSWORD })).status).toBe(400);
  expect((await owner.post('/api/household/signins', { kind: 'helper', username: 'short', password: 'nope', name: 'Short' })).status).toBe(400);
  expect((await owner.post('/api/household/signins', { kind: 'helper', username: 'hank', password: PASSWORD, name: 'Hank' })).status).toBe(409);
});

it('a helper past the end date is refused, at sign-in and while signed in, and an adult can move the date', async () => {
  time = new Date('2046-03-04T12:00:00Z');
  const { owner, hank, helperId } = await household();
  expect((await owner.put(`/api/household/signins/${helperId}`, { ends_on: '2046-03-05' })).status).toBe(200);
  const loretta = await signedIn('loretta');
  expect((await loretta.get('/api/auth/status')).json.user).toMatchObject({ kind: 'helper', name: 'Loretta' });
  // The last day still works. The day after, the open session is signed out and a new sign-in is refused.
  time = new Date('2046-03-05T23:00:00Z');
  expect((await loretta.get('/api/life')).status).toBe(200);
  time = new Date('2046-03-06T01:00:00Z');
  expect((await loretta.get('/api/life')).status).toBe(401);
  const late = await visitor().post('/api/auth/login', { username: 'loretta', password: PASSWORD });
  expect([late.status, late.json.detail]).toEqual([403, 'This sign-in has ended. Ask an adult in your household to turn it back on.']);
  // Another person in charge (or the same) moves the date, and she is back in. Another adult who is not in charge cannot.
  expect((await hank.put(`/api/household/signins/${helperId}`, { ends_on: '2046-04-01' })).status).toBe(403);
  expect((await owner.put(`/api/household/signins/${helperId}`, { ends_on: '2046-04-01' })).status).toBe(200);
  await signedIn('loretta');
  // A date in the past ends the sign-in at once and signs it out.
  const again = await signedIn('loretta');
  expect((await owner.put(`/api/household/signins/${helperId}`, { ends_on: '2046-03-01' })).status).toBe(200);
  expect((await again.get('/api/life')).status).toBe(401);
  expect((await owner.put(`/api/household/signins/${helperId}`, { ends_on: null })).json.signins.find((s: { id: number }) => s.id === helperId).ends_on).toBeNull();
  expect((await owner.put(`/api/household/signins/${helperId}`, { ends_on: 'next week' })).status).toBe(400);
});

it('nobody changes their own kind, or anyone else\'s', async () => {
  const { owner, hank, kidId, helperId } = await household();
  const charlie = await signedIn('charlie');
  const loretta = await signedIn('loretta');
  // A kid and a helper cannot reach the household at all, so they cannot touch a sign-in.
  expect((await charlie.put(`/api/household/signins/${kidId}`, { kind: 'adult' })).status).toBe(403);
  expect((await loretta.put(`/api/household/signins/${helperId}`, { kind: 'adult' })).status).toBe(403);
  expect((await charlie.put(`/api/household/signins/${kidId}`, { ends_on: null })).status).toBe(403);
  expect((await loretta.put(`/api/household/signins/${helperId}`, { ends_on: null })).status).toBe(403);
  // An adult cannot change a kind either: the address refuses the word "kind", and an adult has no end date to set.
  expect((await owner.put(`/api/household/signins/${kidId}`, { kind: 'adult' })).status).toBe(400);
  expect((await owner.put(`/api/household/signins/${kidId}`, { kind: 'helper' })).status).toBe(400);
  expect((await owner.put('/api/household/signins/1', { ends_on: '2046-01-01' })).status).toBe(404);
  expect((await hank.put('/api/household/signins/2', { ends_on: '2046-01-01' })).status).toBe(404);
  // Only helpers are shared things by name.
  expect((await owner.put(`/api/household/signins/${kidId}`, { parts: ['kitchen/grocery'] })).status).toBe(404);
  expect((await owner.put(`/api/household/signins/${helperId}`, { parts: ['money'] })).status).toBe(400);
  const seen = (await owner.get('/api/household')).json;
  expect(seen.signins.map((s: { kind: string }) => s.kind)).toEqual(['kid', 'helper']);
  expect(seen.adults.map((a: { name: string }) => a.name)).toEqual(['owner', 'hank']);
  expect(await database.db.all('SELECT username, kind FROM users ORDER BY id')).toEqual([
    { username: 'owner', kind: 'adult' }, { username: 'hank', kind: 'adult' }, { username: 'charlie', kind: 'kid' }, { username: 'loretta', kind: 'helper' }]);
});

it('a helper sees only what was shared by name, reads and checks off, and cannot add, change or remove', async () => {
  const { owner, helperId } = await household();
  const loretta = await signedIn('loretta');
  expect((await loretta.get('/api/kitchen/grocery')).json).toEqual({ detail: 'That has not been shared with you.' });
  expect((await owner.put(`/api/household/signins/${helperId}`, { parts: ['kitchen/grocery'] })).json.signins[1].parts).toEqual(['kitchen/grocery']);
  expect((await loretta.get('/api/kitchen/grocery')).status).toBe(200);
  expect((await loretta.get('/api/kitchen/recipes')).status).toBe(403);
  expect((await loretta.get('/api/money')).json).toEqual({ detail: ADULTS });
  // She cannot add, change or remove, but she can check an item off, and the check is hers.
  expect((await loretta.post('/api/kitchen/grocery', { label: 'Eggs' })).json.detail).toBe('A helper can look and check things off, but not add, change or remove.');
  expect((await loretta.delete('/api/kitchen/grocery/1')).status).toBe(403);
  expect((await loretta.post('/api/kitchen/grocery/1/tick', { done: true })).status).toBe(404); // allowed in; there is just no item 1 yet
  expect((await owner.post('/api/kitchen/grocery', { label: 'Eggs' })).status).toBe(201);
  const id = (await owner.get('/api/kitchen/grocery')).json[0].id;
  // Allowed in. (What she finds there to check is the sharing screens' job, in the next step: today the list she reads is her own.)
  expect((await loretta.post(`/api/kitchen/grocery/${id}/tick`, { done: true })).status).toBe(404);
  // Unsharing takes it away again.
  await owner.put(`/api/household/signins/${helperId}`, { parts: [] });
  expect((await loretta.get('/api/kitchen/grocery')).status).toBe(403);
  expect((await loretta.post(`/api/kitchen/grocery/${id}/tick`, { done: false })).status).toBe(403);
  // Her own sign-in: she can sign out.
  expect((await loretta.post('/api/auth/logout')).status).toBe(204);
});
