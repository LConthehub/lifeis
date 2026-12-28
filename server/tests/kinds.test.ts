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
import { CHECKS, HELPER_PARTS, KID_ADDS, KID_NEVER, KID_SERVICES, RULES, refusal, ruleFor } from '../src/kinds.ts';

const PASSWORD = 'correct-horse-battery';
const ADULTS = 'This part is for adults.';
const NOT_ON = 'An adult has not turned that on for you.';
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

/** Gives a helper every chore and list there is (a helper shared these parts sees only what is given). */
async function giveAll(owner: Visitor, helper: number) {
  const choices = (await owner.get('/api/household')).json.give_choices as { chores: { id: number }[]; lists: { id: number }[] };
  expect((await owner.put(`/api/household/signins/${helper}`, { gives: { chores: choices.chores.map((c) => c.id), lists: choices.lists.map((l) => l.id) } })).status).toBe(200);
}

// ---------- the route table, walked ----------

/** A real address for a route's pattern: each capture is filled with something it accepts. */
const pairs = (list: string[][]): [string, string][] => list.map(([a, b]) => [a ?? '', b ?? '']);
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
  const kidMay = ['calendar', 'calendar/events', 'plans', 'plans/all', 'plans/12', 'kitchen/grocery', 'kitchen/recipes', 'kitchen/plan', 'kitchen/pantry', 'media/lists', 'things/upkeep', 'things/upkeep/12', 'routines', 'routine-day', 'things/pets', 'manual', 'account', 'cooking/timers'];
  const kidNever = ['money', 'money/budget', 'money/safe', 'money/simplefin', 'pots', 'splits', 'shopping/prices', 'medicines', 'checkups', 'check-ins', 'care', 'incidents', 'jottings', 'measures', 'mail', 'assistant',
    'keys', 'security', 'household', 'reminders', 'lookups/films/pick', 'weather', 'calendar/link', 'calendar/others', 'kitchen/recipes/from-web', 'connector', 'voice/today', 'users', 'export/everything.zip',
    'things/upkeep/members', 'things/upkeep/allowance', 'things/upkeep/scores', 'things/upkeep/people', 'backup-copy', 'busy/link', 'manual/share', 'plans/holidays', 'plans/trips', 'plans/12/cost', 'lookups', 'lookups/films/search', 'photos', 'things/catalog', 'things/catalog/make'];
  for (const part of kidMay) expect(refusal('kid', 'GET', `/api/${part}`, []), part).toBeNull();
  for (const part of kidNever) expect(refusal('kid', 'GET', `/api/${part}`, []), part).toBe(ADULTS);
  // A kid looks at the family's parts and changes only their own things, plus a few deliberate adds and check-offs.
  for (const [method, part] of pairs([['POST', 'calendar/events'], ['PUT', 'calendar/events/1'], ['DELETE', 'calendar/events/1'], ['POST', 'plans'], ['POST', 'kitchen/recipes'], ['PUT', 'kitchen/pantry'], ['POST', 'kitchen/plan'],
    ['POST', 'kitchen/grocery/from-plan'], ['DELETE', 'kitchen/grocery/1'], ['POST', 'routines'], ['POST', 'things/upkeep'], ['PUT', 'things/upkeep/1'], ['POST', 'things/pets'], ['PUT', 'manual/entries/1']])) {
    expect(refusal('kid', method, `/api/${part}`, []), `${method} ${part}`).toBe(ADULTS);
  }
  for (const [method, part] of pairs([['POST', 'kitchen/grocery'], ['POST', 'kitchen/grocery/paste'], ['POST', 'kitchen/grocery/1/tick'], ['POST', 'things/upkeep/1/done'], ['PUT', 'routine-day/steps/1'], ['POST', 'media/list'], ['POST', 'cooking/timers'], ['PUT', 'account']])) {
    expect(refusal('kid', method, `/api/${part}`, []), `${method} ${part}`).toBeNull();
  }
  // An outside service: refused until an adult turns that one on for the kid.
  for (const [part, service] of pairs([['lookups/book', 'books'], ['lookups/product', 'groceries'], ['lookups/title', 'titles']])) {
    expect(refusal('kid', 'GET', `/api/${part}`, []), part).toBe(NOT_ON);
    expect(refusal('kid', 'GET', `/api/${part}`, ['books', 'groceries', 'titles'].filter((x) => x !== service)), part).toBe(NOT_ON);
    expect(refusal('kid', 'GET', `/api/${part}`, [service]), part).toBeNull();
  }
  expect(KID_SERVICES.map((x) => x.key)).toEqual(['books', 'groceries', 'titles']);
  for (const x of KID_SERVICES) expect(x.sends.length).toBeGreaterThan(20);
  // A helper shared only the grocery list does not learn the week's meals from it.
  expect(refusal('helper', 'GET', '/api/kitchen/grocery', ['kitchen/grocery'])).toBeNull();
  expect(refusal('helper', 'GET', '/api/kitchen/grocery/needs', ['kitchen/grocery'])).not.toBeNull();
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
    const here = address.replace(/^\/api\//, '');
    const rule = ruleFor(address)!.rule;
    const reading = method === 'GET';
    const wanted = rule.kid && !KID_NEVER.some((never) => never.test(here)) && !rule.service
      && (rule.kidPaths ? rule.kidPaths.some((k) => k.method === method && k.path.test(here)) : reading || rule.kidOwn === true || CHECKS.some((c) => c.method === method && c.path.test(here)) || KID_ADDS.some((a) => a.method === method && a.path.test(here)));
    // A voice address answers to a personal key only (and a kid can't make one), so a plain refusal there counts.
    const said = (answer.status === 403 && [ADULTS, NOT_ON].includes(answer.json?.detail)) || (address.startsWith('/api/voice/') && answer.status === 401);
    expect(`${method} ${address} ${said ? 'refused' : 'allowed'}`).toBe(`${method} ${address} ${wanted ? 'allowed' : 'refused'}`);
    if (wanted) allowed += 1; else refused += 1;
  }
  expect(allowed).toBeGreaterThan(40);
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

it("a kid cannot open money by typing the address, and what a kid adds to the grocery list is the family's", async () => {
  const { owner, hank, charlie: child } = await household();
  const charlie = await signedIn('charlie');
  expect((await charlie.get('/api/auth/status')).json.user).toMatchObject({ username: 'charlie', name: 'Charlie', kind: 'kid', is_admin: false });
  for (const address of ['/api/money', '/api/money/year', '/api/money/budget', '/api/pots', '/api/splits', '/api/medicines', '/api/incidents', '/api/mail', '/api/keys', '/api/household']) {
    const answer = await charlie.get(address);
    expect([address, answer.status, answer.json]).toEqual([address, 403, { detail: ADULTS }]);
  }
  expect((await charlie.post('/api/money/entries', { label: 'Candy', cents: 100, day: '2046-03-05' })).status).toBe(403);
  // The order of the Home cards is for adults too: a kid has their own home page and cannot save one.
  expect(await charlie.put('/api/home/cards', { hidden: [], order: ['week'] })).toMatchObject({ status: 403, json: { detail: ADULTS } });
  expect((await owner.get('/api/home')).json.custom_order).toBe(false);
  expect((await charlie.post('/api/household/signins', { kind: 'kid', username: 'sneaky', password: PASSWORD, child: child.id })).status).toBe(403);
  // The grocery list is the family's: what an adult adds, the kid sees; what the kid adds, every adult sees.
  expect((await owner.post('/api/kitchen/grocery', { label: 'Bread' })).status).toBe(201);
  expect((await charlie.post('/api/kitchen/grocery', { label: 'Apples' })).status).toBe(201);
  expect((await charlie.get('/api/kitchen/grocery')).json.map((g: { label: string }) => g.label).sort()).toEqual(['Apples', 'Bread']);
  expect((await hank.get('/api/kitchen/grocery')).json.map((g: { label: string }) => g.label).sort()).toEqual(['Apples', 'Bread']);
  // The kid does not change the rest of the kitchen, the pets or the calendar: they look.
  expect((await owner.post('/api/things/pets', { name: 'George', species: 'dog' })).status).toBe(201);
  expect((await charlie.get('/api/things/pets')).json.map((p: { name: string }) => p.name)).toEqual(['George']);
  expect((await charlie.post('/api/things/pets', { name: 'Rex', species: 'dog' })).status).toBe(403);
  expect((await charlie.post('/api/kitchen/recipes', { title: 'Toast' })).status).toBe(403);
  expect((await charlie.post('/api/calendar/events', { title: 'Party', day: '2046-03-05' })).status).toBe(403);
  expect((await charlie.post('/api/plans', { name: 'Trip', start_day: '2046-03-05', end_day: '2046-03-06' })).status).toBe(403);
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

it('the MealBoard routes: an adult looks over and brings in, a kid can read names and suggestions but not change, a helper gets nothing', async () => {
  const { owner, hank, helperId } = await household();
  const charlie = await signedIn('charlie');
  const loretta = await signedIn('loretta');
  const chili = { name: 'Hank Chili', ingredients: [{ name: 'onion', quantity: '1', section: 'Produce' }], rating: '4.5', preparation: 'Simmer.' };
  const rest = { mealplans: [{ dateStr: '2046-03-06T00:00:00', mealPlanItems: [{ name: 'Hank Chili', mealTypeName: 'Meal prep', sourceType: 'Recipe', isLeftover: true }, { name: 'Soup', mealTypeName: 'Dinner' }] }],
    mealtypes: [{ name: 'Meal prep', hour: 14, minute: 0 }], aisles: ['Produce'], names: ['Oat milk'], menus: [] };
  // Recipes come in through the recipe file route as before; the rest through the new ones.
  expect((await owner.post('/api/kitchen/recipes', { title: 'Hank Chili', ingredients_text: '1 onion', rating: 4.5, nutrition: '410 calories' })).json).toMatchObject({ rating: 4.5, nutrition: '410 calories' });
  void chili;
  const looked = await owner.post('/api/kitchen/mealboard/read', rest);
  expect([looked.status, looked.json.meals_added, looked.json.linked, looked.json.meal_names.added]).toEqual([200, 2, 1, 1]);
  expect((await owner.get('/api/kitchen/meal-names')).json.map((n: { name: string }) => n.name)).toEqual(['Breakfast', 'Lunch', 'Dinner', 'Snack']); // looking keeps nothing
  const brought = await owner.post('/api/kitchen/mealboard', rest);
  expect([brought.status, brought.json]).toEqual([201, looked.json]);
  expect((await hank.post('/api/kitchen/mealboard', rest)).json).toMatchObject({ meals_added: 0, meals_already: 2 }); // the kitchen is shared
  expect((await owner.post('/api/kitchen/mealboard/read', { mealplans: 'no' })).json).toMatchObject({ meals: 0, days: 0 }); // nothing to read is nothing to do
  expect((await owner.post('/api/kitchen/mealboard/read', { mealplans: Array.from({ length: 5001 }, () => ({ dateStr: '2046-03-04T00:00:00', mealPlanItems: [] })) })).status).toBe(400);
  expect((await owner.get('/api/kitchen/suggestions?q=oat')).json).toEqual([{ name: 'Oat milk', kind: 'suggestion' }]);
  expect((await owner.get('/api/kitchen/suggestions')).json).toEqual([]);
  const names = (await owner.post('/api/kitchen/meal-names', { name: 'Brunch', eat_time: '10:30' })).json;
  const brunch = names.find((n: { name: string }) => n.name === 'Brunch');
  expect((await owner.put(`/api/kitchen/meal-names/${brunch.id}`, { eat_time: '11:00' })).json.find((n: { name: string }) => n.name === 'Brunch').eat_time).toBe('11:00');
  const day = (await owner.get('/api/kitchen/plan?start=2046-03-06&days=1')).json;
  const first = day[0];
  expect((await owner.put(`/api/kitchen/plan/${first.id}`, { note: 'Pack it', meal_name_id: brunch.id })).json).toMatchObject({ note: 'Pack it', meal_name: 'Brunch' });
  expect((await owner.post('/api/kitchen/plan', { day: '2046-03-07', title: 'Toast', any_time: true, leftover: true, note: 'Quick' })).json).toMatchObject({ any_time: true, leftover: true, note: 'Quick' });
  expect((await owner.delete(`/api/kitchen/meal-names/${brunch.id}`)).json.map((n: { name: string }) => n.name)).not.toContain('Brunch');
  // A kid reads names and suggestions, and changes nothing.
  expect((await charlie.get('/api/kitchen/meal-names')).status).toBe(200);
  expect((await charlie.get('/api/kitchen/suggestions?q=oat')).status).toBe(200);
  for (const [method, address] of [['POST', '/api/kitchen/mealboard'], ['POST', '/api/kitchen/mealboard/read'], ['POST', '/api/kitchen/meal-names'], ['PUT', `/api/kitchen/plan/${first.id}`]] as const) {
    expect(`${method} ${address} ${(await charlie.ask(method, address, rest)).status}`).toBe(`${method} ${address} 403`);
  }
  // A helper gets none of it, even with the kitchen shared by name.
  await owner.put(`/api/household/signins/${helperId}`, { parts: ['kitchen/grocery'] });
  for (const [method, address] of [['GET', '/api/kitchen/meal-names'], ['GET', '/api/kitchen/suggestions?q=oat'], ['POST', '/api/kitchen/mealboard/read'], ['POST', '/api/kitchen/mealboard']] as const) {
    expect(`${method} ${address} ${(await loretta.ask(method, address, method === 'GET' ? undefined : rest)).status}`).toBe(`${method} ${address} 403`);
  }
});

it('pasted MealBoard text: an adult looks it over and brings recipes in, a kid and a helper cannot', async () => {
  const { owner, helperId } = await household();
  const charlie = await signedIn('charlie');
  const loretta = await signedIn('loretta');
  const text = 'Subject: Fwd: Oat Bars\n\nOat Bars\nCategory: Snacks\nIngredients\n2 cups oats\nMethod\nMix and bake.\n\nSent from my iPhone';
  const looked = await owner.post('/api/kitchen/mealboard/paste/read', { text });
  expect([looked.status, looked.json]).toEqual([200, { recipes: [{ title: 'Oat Bars', tags: ['Snacks'], ingredients: 1, already: false, why: null }], groceries: [], skipped: 0 }]);
  expect((await owner.get('/api/kitchen/recipes')).json).toEqual([]); // looking keeps nothing
  const brought = await owner.post('/api/kitchen/mealboard/paste', { text });
  expect([brought.status, brought.json]).toEqual([201, { added: 1, already: 0, left_out: 0, failed: [] }]);
  expect((await owner.post('/api/kitchen/mealboard/paste', { text, leave: [0] })).json).toEqual({ added: 0, already: 0, left_out: 1, failed: [] });
  expect((await owner.post('/api/kitchen/mealboard/paste/read', { text: '  ' })).status).toBe(400);
  expect((await owner.post('/api/kitchen/mealboard/paste', { text, leave: 'all' })).status).toBe(422); // not understood
  await owner.put(`/api/household/signins/${helperId}`, { parts: ['kitchen/grocery'] });
  for (const address of ['/api/kitchen/mealboard/paste/read', '/api/kitchen/mealboard/paste']) {
    expect(`${address} ${(await charlie.post(address, { text })).status}`).toBe(`${address} 403`);
    expect(`${address} ${(await loretta.post(address, { text })).status}`).toBe(`${address} 403`);
  }
});

it('a helper sees only what was shared by name, reads and checks off, and cannot add, change or remove', async () => {
  const { owner, helperId } = await household();
  const loretta = await signedIn('loretta');
  expect((await loretta.get('/api/kitchen/grocery')).json).toEqual({ detail: 'That has not been shared with you.' });
  expect((await owner.put(`/api/household/signins/${helperId}`, { parts: ['kitchen/grocery'] })).json.signins[1].parts).toEqual(['kitchen/grocery']);
  expect((await loretta.get('/api/kitchen/grocery')).status).toBe(200);
  expect((await loretta.get('/api/kitchen/recipes')).status).toBe(403);
  expect((await loretta.get('/api/calendar')).status).toBe(403);
  expect((await loretta.get('/api/money')).json).toEqual({ detail: ADULTS });
  // She cannot add, change or remove, but she can check an item off.
  expect((await loretta.post('/api/kitchen/grocery', { label: 'Eggs' })).json.detail).toBe('A helper can look and check things off, but not add, change or remove.');
  expect((await loretta.delete('/api/kitchen/grocery/1')).status).toBe(403);
  expect((await loretta.post('/api/kitchen/grocery/1/tick', { done: true })).status).toBe(404); // allowed in; there is just no item 1 yet
  expect((await owner.post('/api/kitchen/grocery', { label: 'Eggs' })).status).toBe(201);
  // She reads the adult's list (the family's), and checks the item off.
  expect((await loretta.get('/api/kitchen/grocery')).json.map((g: { label: string }) => g.label)).toEqual(['Eggs']);
  const id = (await owner.get('/api/kitchen/grocery')).json[0].id;
  expect((await loretta.post(`/api/kitchen/grocery/${id}/tick`, { done: true })).status).toBe(200);
  expect((await owner.get('/api/kitchen/grocery')).json[0].done).toBe(true);
  expect((await loretta.delete(`/api/kitchen/grocery/${id}`)).status).toBe(403);
  // Unsharing takes it away again.
  await owner.put(`/api/household/signins/${helperId}`, { parts: [] });
  expect((await loretta.get('/api/kitchen/grocery')).status).toBe(403);
  expect((await loretta.post(`/api/kitchen/grocery/${id}/tick`, { done: false })).status).toBe(403);
  // Her own sign-in: she can sign out.
  expect((await loretta.post('/api/auth/logout')).status).toBe(204);
});

// ---------- step 4: what a kid and a helper see ----------

it("a kid sees the household calendar and plans but never an adult's just-me ones, and money stays shut", async () => {
  const { owner } = await household();
  const charlie = await signedIn('charlie');
  expect((await owner.post('/api/calendar/events', { title: 'Soccer', day: '2046-03-05' })).status).toBe(201);
  expect((await owner.post('/api/calendar/events', { title: 'Surprise gift', day: '2046-03-05', just_me: true })).status).toBe(201);
  const plan = await owner.post('/api/plans', { name: 'Beach week', start_day: '2046-03-05', end_day: '2046-03-07' });
  expect((await owner.post('/api/plans', { name: 'Secret plan', start_day: '2046-03-05', end_day: '2046-03-06', just_me: true })).status).toBe(201);
  const titles = (await charlie.get('/api/calendar?start=2046-03-05&days=1')).json.map((e: { title: string }) => e.title);
  expect(titles).toContain('Soccer');
  expect(titles).not.toContain('Surprise gift');
  expect((await charlie.get('/api/plans')).json.map((p: { name: string }) => p.name)).toEqual(['Beach week']);
  expect((await charlie.get(`/api/plans/${plan.json.id}`)).status).toBe(200);
  expect((await charlie.get(`/api/plans/${plan.json.id}/cost`)).status).toBe(403);
  expect((await charlie.get('/api/plans/holidays')).status).toBe(403);
  expect((await charlie.get('/api/money')).status).toBe(403);
  // Meals and recipes are read from the family's kitchen.
  expect((await owner.post('/api/kitchen/recipes', { title: 'Pancakes', ingredients: [{ text: '2 cups flour' }], steps: [{ text: 'Mix.' }] })).status).toBe(201);
  expect((await charlie.get('/api/kitchen/recipes')).json.map((r: { title: string }) => r.title)).toEqual(['Pancakes']);
  expect((await charlie.get('/api/kitchen/plan?start=2046-03-05')).status).toBe(200);
});

it('a kid sees only the chores and routines for their own child, and checking a chore off counts for that child', async () => {
  const { owner, charlie: child } = await household();
  const other = ((await owner.post('/api/things/upkeep/members', { name: 'Hank Junior' })).json as { id: number; name: string }[]).find((m) => m.name === 'Hank Junior')!;
  expect((await owner.post('/api/things/upkeep', { name: 'Set the table', kind: 'chore', assigned_member: child.id, every_n: 1, every_unit: 'day', points: 2 })).status).toBe(201);
  expect((await owner.post('/api/things/upkeep', { name: 'Feed the fish', kind: 'chore', assigned_member: other.id, every_n: 1, every_unit: 'day' })).status).toBe(201);
  expect((await owner.post('/api/things/upkeep', { name: 'Change the furnace filter', every_n: 3, every_unit: 'month' })).status).toBe(201);
  const charlie = await signedIn('charlie');
  const jobs = (await charlie.get('/api/things/upkeep')).json as { id: number; name: string }[];
  expect(jobs.map((j) => j.name)).toEqual(['Set the table']);
  const done = await charlie.post(`/api/things/upkeep/${jobs[0]!.id}/done`, { cost_cents: 500, spend: { category_id: 1 } });
  expect(done.status).toBe(201);
  // The check is Charlie's, and it carries no cost.
  const seen = (await owner.get(`/api/things/upkeep/${jobs[0]!.id}`)).json.done;
  expect(seen.map((d: { by: string; cost_cents: number | null }) => [d.by, d.cost_cents])).toEqual([['Charlie', null]]);
  // Not the other child's chore, not a repair, and not to change one.
  const hidden = (await owner.get('/api/things/upkeep')).json.find((j: { name: string }) => j.name === 'Feed the fish');
  expect((await charlie.get(`/api/things/upkeep/${hidden.id}`)).status).toBe(404);
  expect((await charlie.post(`/api/things/upkeep/${hidden.id}/done`, {})).status).toBe(404);
  expect((await charlie.post('/api/things/upkeep', { name: 'Skip it' })).status).toBe(403);
  // Routines for their own child.
  const step = (words: string) => ({ words });
  expect((await owner.post('/api/routines', { name: 'Bedtime', for_member: child.id, times: [{ name: 'Evening', steps: [step('Brush teeth')] }] })).status).toBe(201);
  expect((await owner.post('/api/routines', { name: 'Fish time', for_member: other.id, times: [{ name: 'Morning', steps: [step('Feed')] }] })).status).toBe(201);
  expect((await owner.post('/api/routines', { name: 'My workout', times: [{ name: 'Now', steps: [step('Run')] }] })).status).toBe(201);
  expect((await charlie.get('/api/routines')).json.map((r: { name: string }) => r.name)).toEqual(['Bedtime']);
  const today = (await charlie.get('/api/routine-day')).json as { title: string; steps: { id: number; words: string }[] }[];
  expect(today.map((t) => t.title)).toEqual(['Bedtime: Evening']);
  expect((await charlie.put(`/api/routine-day/steps/${today[0]!.steps[0]!.id}`, { done: true })).status).toBe(200);
});

it('a kid is refused an outside service until an adult turns that one on for that kid, and may not turn it on', async () => {
  const { owner, hank, kidId } = await household();
  const charlie = await signedIn('charlie');
  const book = '/api/lookups/book?code=9780306406157';
  for (const address of [book, '/api/lookups/product?code=1', '/api/lookups/title?code=1', '/api/weather', '/api/lookups', '/api/lookups/films/search?q=a']) {
    const said = await charlie.get(address);
    expect([address, said.status]).toEqual([address, 403]);
  }
  expect((await charlie.get(book)).json.detail).toBe(NOT_ON);
  // Only a kid sign-in has these, only the services on the list, and only an adult sets them.
  expect((await charlie.put(`/api/household/signins/${kidId}`, { outside: ['books'] })).status).toBe(403);
  expect((await owner.put(`/api/household/signins/${kidId}`, { outside: ['weather'] })).status).toBe(400);
  const on = await hank.put(`/api/household/signins/${kidId}`, { outside: ['books'] });
  expect(on.status).toBe(200);
  expect(on.json.signins.find((s: { id: number }) => s.id === kidId).outside).toEqual(['books']);
  // Books are on: the answer is no longer a refusal (this test Life Is has no way out, so it says so in its own words).
  const now = await charlie.get(book);
  expect(now.status === 403 ? now.json.detail : 'not refused').toBe('not refused');
  expect((await charlie.get('/api/lookups/product?code=1')).json.detail).toBe(NOT_ON);
  // Off again: refused again.
  expect((await owner.put(`/api/household/signins/${kidId}`, { outside: [] })).status).toBe(200);
  expect((await charlie.get(book)).json.detail).toBe(NOT_ON);
  expect((await owner.get('/api/household')).json.kid_services.map((x: { key: string }) => x.key)).toEqual(['books', 'groceries', 'titles']);
});

it('a helper reads only what was shared, from the adults, checks off, and reads nothing after the last day', async () => {
  time = new Date('2046-03-04T12:00:00Z');
  const { owner, charlie: child, helperId } = await household();
  expect((await owner.post('/api/kitchen/grocery', { label: 'Milk' })).status).toBe(201);
  expect((await owner.post('/api/things/pets', { name: 'George', species: 'dog' })).status).toBe(201);
  const pets = (await owner.get('/api/things/pets')).json as { id: number }[];
  expect((await owner.post('/api/routines', { name: "George's day", for_pet: pets[0]!.id, times: [{ name: 'Morning', steps: [{ words: 'Feed George' }] }] })).status).toBe(201);
  expect((await owner.post('/api/routines', { name: 'My own run', times: [{ name: 'Now', steps: [{ words: 'Run' }] }] })).status).toBe(201);
  expect((await owner.post('/api/things/upkeep', { name: 'Take out the trash', kind: 'chore', assigned_member: child.id, every_n: 1, every_unit: 'day' })).status).toBe(201);
  expect((await owner.post('/api/things/upkeep', { name: 'Change the furnace filter', every_n: 3, every_unit: 'month' })).status).toBe(201);
  expect((await owner.post('/api/manual/entries', { section: 'routines', title: 'Trash day', body: 'Tuesday' })).status).toBe(201);
  expect((await owner.post('/api/manual/entries', { section: 'routines', title: 'Alarm code', body: '1234', private: true })).status).toBe(201);
  expect((await owner.put(`/api/household/signins/${helperId}`, { ends_on: '2046-03-05' })).status).toBe(200);
  const loretta = await signedIn('loretta');
  // The start page says what was shared, and by whom, once something is.
  expect((await loretta.get('/api/auth/status')).json.user.shares).toEqual([]);
  const shared = await owner.put(`/api/household/signins/${helperId}`, { parts: ['kitchen/grocery', 'things/upkeep', 'routines', 'routine-day', 'manual', 'things/pets'] });
  expect(shared.status).toBe(200);
  await giveAll(owner, helperId);
  expect((await loretta.get('/api/auth/status')).json.user.shares.map((s: { key: string; by: string }) => [s.key, s.by])).toEqual([['grocery', 'owner'], ['chores', 'owner'], ['routines', 'owner'], ['manual', 'owner'], ['pets', 'owner']]);
  expect((await loretta.get('/api/kitchen/grocery')).json.map((g: { label: string }) => g.label)).toEqual(['Milk']);
  expect((await loretta.get('/api/things/upkeep')).json.map((j: { name: string }) => j.name)).toEqual(['Take out the trash']);
  expect((await loretta.get('/api/routines')).json.map((r: { name: string }) => r.name)).toEqual(["George's day"]);
  const today = (await loretta.get('/api/routine-day?day=2046-03-04')).json as { steps: { id: number }[] }[];
  expect(today).toHaveLength(1);
  expect((await loretta.put(`/api/routine-day/steps/${today[0]!.steps[0]!.id}`, { done: true, day: '2046-03-04' })).status).toBe(200);
  const manual = (await loretta.get('/api/manual')).json;
  expect(manual.sections.flatMap((s: { entries: { title: string }[] }) => s.entries.map((e) => e.title))).toEqual(['Trash day']);
  expect(manual.share).toEqual({ on: false, token: null, expires_on: null, pets: true });
  expect((await loretta.get('/api/things/pets')).json.map((p: { name: string }) => p.name)).toEqual(['George']);
  // Nothing outside it.
  for (const address of ['/api/calendar', '/api/kitchen/recipes', '/api/plans', '/api/money', '/api/medicines', '/api/things/upkeep/members', '/api/media/lists']) expect([address, (await loretta.get(address)).status]).toEqual([address, 403]);
  expect((await loretta.post('/api/things/upkeep', { name: 'Nope' })).status).toBe(403);
  // The day after the last day, everything is refused, and she is signed out.
  time = new Date('2046-03-06T09:00:00Z');
  for (const address of ['/api/kitchen/grocery', '/api/manual', '/api/life']) expect([address, (await loretta.get(address)).status]).toEqual([address, 401]);
  expect((await visitor().post('/api/auth/login', { username: 'loretta', password: PASSWORD })).status).toBe(403);
});

it('a helper with the routines shared never sees or checks off those of someone in an adult\'s private Caring for', async () => {
  time = new Date('2046-03-04T12:00:00Z');
  const { owner, hank, charlie: child, helperId } = await household();
  const mom = await hank.post('/api/care', { name: 'Mom Quillfeather' });
  expect(mom.status).toBe(201);
  const routine = (name: string, member: number, words: string) => ({ name, for_member: member, times: [{ name: 'Morning', steps: [{ words }] }] });
  const hers = await hank.post('/api/routines', routine('Mom mornings', mom.json.member_id, 'Help with the walker'));
  expect(hers.status).toBe(201);
  expect((await owner.post('/api/routines', routine('Bedtime', child.id, 'Brush teeth'))).status).toBe(201);
  expect((await owner.post('/api/things/pets', { name: 'George', species: 'dog' })).status).toBe(201);
  const pets = (await owner.get('/api/things/pets')).json as { id: number }[];
  expect((await owner.post('/api/routines', { name: "George's day", for_pet: pets[0]!.id, times: [{ name: 'Morning', steps: [{ words: 'Feed George' }] }] })).status).toBe(201);
  expect((await owner.put(`/api/household/signins/${helperId}`, { parts: ['routines', 'routine-day'] })).status).toBe(200);
  await giveAll(owner, helperId);

  const loretta = await signedIn('loretta');
  // The child's and the pet's are there, as shared. The person cared for is not, anywhere.
  expect((await loretta.get('/api/routines')).json.map((r: { name: string }) => r.name).sort()).toEqual(['Bedtime', "George's day"]);
  const today = await loretta.get('/api/routine-day?day=2046-03-04');
  expect(today.json).toHaveLength(2);
  expect(JSON.stringify(today.json)).not.toMatch(/walker|Quillfeather|Mom mornings/);
  const step = hers.json.times[0].steps[0].id as number;
  expect((await loretta.get(`/api/routines/${hers.json.id}`)).status).toBe(404);
  expect((await loretta.put(`/api/routine-day/steps/${step}`, { done: true, day: '2046-03-04' })).status).toBe(404);
  // Nor does another adult see it, and the one who keeps her still does.
  expect((await owner.get('/api/routines')).json.map((r: { name: string }) => r.name)).not.toContain('Mom mornings');
  expect((await hank.get('/api/routines')).json.map((r: { name: string }) => r.name)).toContain('Mom mornings');
});

it('someone in Caring for can be shared with adults only, so their visits are never on a kid\'s calendar', async () => {
  time = new Date('2046-03-04T12:00:00Z');
  const { owner, hank, kidId, helperId } = await household();
  const ownerId = (await hank.get('/api/care')).status === 200 ? (await owner.get('/api/auth/status')).json.user.id as number : 0;
  const mom = await hank.post('/api/care', { name: 'Mom Quillfeather' });
  expect((await hank.post(`/api/care/${mom.json.id}/visits`, { kind: 'appointment', title: 'Heart clinic', day: '2046-03-05' })).status).toBe(201);
  expect(mom.json.people_list.map((p: { id: number }) => p.id)).toEqual([ownerId]);
  for (const id of [kidId, helperId]) expect([id, (await hank.put(`/api/care/${mom.json.id}/sharing`, { people: [id] })).status]).toEqual([id, 400]);
  // A share made before this rule shows nothing.
  for (const id of [kidId, helperId]) await database.db.run("INSERT OR IGNORE INTO care_shares (care_id, user_id, created_at) VALUES (?, ?, 'now')", [mom.json.id, id]);
  const charlie = await signedIn('charlie');
  const seen = await charlie.get('/api/calendar?start=2046-03-04&days=7');
  expect(seen.status).toBe(200);
  expect(JSON.stringify(seen.json)).not.toMatch(/Heart clinic|Quillfeather/);
  // It is not offered back as a checked name, so the next change of who sees her still saves. An adult still gets her visits.
  expect((await hank.get(`/api/care/${mom.json.id}`)).json.people).toEqual([]);
  expect((await hank.put(`/api/care/${mom.json.id}/sharing`, { people: [ownerId] })).status).toBe(200);
  expect(JSON.stringify((await owner.get('/api/calendar?start=2046-03-04&days=7')).json)).toMatch(/Heart clinic/);
});

it('the ticker is off for everyone; each sign-in turns on its own; a helper has none to show', async () => {
  const { owner, hank } = await household();
  const kid = await signedIn('charlie');
  const helper = await signedIn('loretta');
  await owner.post('/api/kitchen/plan', { day: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), meal: 'dinner', title: 'Turkey and mash' });
  await owner.put('/api/kitchen/pantry', { name: 'Eggs', quantity: 1, unit: 'dozen', low_at: 2 });
  for (const who of [owner, hank, kid]) expect((await who.get('/api/ticker')).json).toEqual({ available: true, on: false, tip_done: false, say: true, lines: [] });
  expect((await helper.get('/api/ticker')).json).toEqual({ available: false, on: false, tip_done: false, say: true, lines: [] });

  const turned = (await kid.put('/api/ticker', { on: true })).json;
  expect(turned.on).toBe(true);
  expect(turned.tip_done).toBe(true);
  expect(turned.lines.join(' ')).toMatch(/Turkey and mash/);
  expect((await owner.get('/api/ticker')).json.on).toBe(false);
  expect((await hank.get('/api/ticker')).json.tip_done).toBe(false);

  // A helper may flip the switch, but is given nothing to scroll.
  const flipped = (await helper.put('/api/ticker', { on: true })).json;
  expect(flipped).toMatchObject({ available: false, on: true, lines: [] });

  const mine = (await owner.put('/api/ticker', { on: true })).json;
  expect(mine.lines.join(' ')).toMatch(/Turkey and mash/);
  expect(mine.lines.join(' ')).toMatch(/Running low: Eggs/);
  expect((await owner.put('/api/ticker', { tip_done: 'yes' })).status).toBe(422);
  // "Say what each thing is" off: when and how many, never what.
  const quiet = (await owner.put('/api/ticker', { say: false })).json;
  expect(quiet.say).toBe(false);
  expect(quiet.lines.join(' ')).not.toMatch(/Turkey|Eggs/);
  expect(quiet.lines).toContain('1 running low');
  expect((await owner.put('/api/ticker', { say: 'no' })).status).toBe(422);
});

it('stars and sections: a kid sees stars but cannot change them, and only a person in charge turns a part off', async () => {
  const { owner, hank, charlie: child } = await household();
  const kid = await signedIn(child.name.toLowerCase());
  const made = (await owner.post('/api/kitchen/recipes', { title: 'Lentil soup' })).json as { id: number };
  expect((await owner.put(`/api/kitchen/recipes/${made.id}/star`, { which: 'household', on: true })).json.go_to).toBe(true);
  expect((await hank.put(`/api/kitchen/recipes/${made.id}/star`, { which: 'mine', on: true })).json).toMatchObject({ go_to: true, starred: true });
  expect((await owner.get('/api/kitchen/recipes')).json[0]).toMatchObject({ go_to: true, starred: false });
  // The kid sees the household's star, and the list can be filtered, but changing anything follows the recipe rules.
  expect((await kid.get('/api/kitchen/recipes?starred=1')).json.map((r: { title: string }) => r.title)).toEqual(['Lentil soup']);
  expect((await kid.put(`/api/kitchen/recipes/${made.id}/star`, { which: 'household', on: false })).status).toBe(403);
  expect((await kid.get('/api/kitchen/suggest-meals')).json[0]).toMatchObject({ title: 'Lentil soup', star: 'household' });
  expect((await owner.put(`/api/kitchen/recipes/${made.id}/star`, { which: 'nope', on: true })).status).toBe(422);

  // Sections: everyone reads them with their profile; a person in charge changes them; others are refused.
  expect((await kid.get('/api/life')).json.features.every((f: { on: boolean }) => f.on)).toBe(true);
  expect((await hank.put('/api/features', { off: ['pantry'] })).status).toBe(403);
  expect((await kid.put('/api/features', { off: ['pantry'] })).status).toBe(403);
  const saved = await owner.put('/api/features', { off: ['pantry'] });
  expect(saved.status).toBe(200);
  expect(saved.json.features.filter((f: { on: boolean }) => !f.on).map((f: { key: string }) => f.key)).toEqual(['pantry']);
  expect((await kid.get('/api/life')).json.features.filter((f: { on: boolean }) => !f.on).map((f: { key: string }) => f.key)).toEqual(['pantry']);
  expect((await owner.put('/api/features', { off: ['nonsense'] })).status).toBe(400);
});

it('a kid sees the allergy flags and status but not the setup, its words or its swaps; a helper none of it', () => {
  for (const part of ['kitchen/allergies', 'kitchen/allergies/words/3']) expect(refusal('kid', 'GET', `/api/${part}`, []), part).toBe(ADULTS);
  for (const part of ['kitchen/allergies/recipes', 'kitchen/allergies/recipes/4', 'kitchen/allergies/status']) {
    expect(refusal('kid', 'GET', `/api/${part}`, []), part).toBeNull();
    expect(refusal('helper', 'GET', `/api/${part}`, ['kitchen/grocery']), part).not.toBeNull();
  }
  expect(refusal('kid', 'PUT', '/api/kitchen/allergies/watch', [])).toBe(ADULTS);
  expect(refusal('kid', 'POST', '/api/kitchen/allergies/check', [])).toBe(ADULTS);
  expect(refusal('helper', 'GET', '/api/kitchen/allergies', ['kitchen/grocery'])).not.toBeNull();
  expect(refusal('adult', 'GET', '/api/kitchen/allergies', [])).toBeNull();
});

it('a kid sign-in sees the collection and checks a copy out to themselves, but not the borrower list, and a helper none of it', () => {
  expect(refusal('kid', 'GET', '/api/media/out', [])).toBeNull();
  expect(refusal('kid', 'GET', '/api/media/borrowers', [])).toBe(ADULTS);
  for (const path of ['/api/media/copies/3/check-out', '/api/media/copies/3/check-in']) {
    expect(refusal('kid', 'POST', path, [])).toBeNull();
    expect(refusal('helper', 'POST', path, ['kitchen/grocery'])).not.toBeNull();
    expect(refusal('adult', 'POST', path, [])).toBeNull();
  }
});

// ---------- helpers see only what is given to them ----------
it('a chore that takes turns: a kid and a helper each pass it on once, an adult takes it back, and any adult sets whose turn it is, but no kid, helper or family screen', async () => {
  const { owner, hank, charlie, helperId } = await household();
  const chore = (await owner.post('/api/things/upkeep', { name: 'Feed the cat', kind: 'chore', every_n: 1, every_unit: 'day', turns: [`m${charlie.id}`, `u${helperId}`] })).json.id as number;
  expect((await owner.put(`/api/household/signins/${helperId}`, { parts: ['things/upkeep'] })).status).toBe(200);
  await giveAll(owner, helperId);
  const kid = await signedIn('charlie');
  const loretta = await signedIn('loretta');
  const whose = async () => { const j = (await owner.get(`/api/things/upkeep/${chore}`)).json; return j.member?.name ?? j.assigned_to?.name; };
  expect(await whose()).toBe('Charlie');
  expect((await owner.post('/api/household/signins', { kind: 'family', username: 'kitchen', password: PASSWORD })).status).toBe(201);
  const screen = await signedIn('kitchen');
  for (const v of [kid, loretta, screen]) {
    expect((await v.put(`/api/things/upkeep/${chore}/turn`, { who: `u${helperId}` })).status).toBe(403);
    expect((await v.get('/api/things/upkeep/turns')).status).toBe(403);
  }
  expect(await whose()).toBe('Charlie');
  // Hank is an adult who is not in the turns and does not see the chore otherwise: the turn alone, and it can be moved.
  const only = ['assigned_to', 'id', 'member', 'name', 'owner', 'turn_only', 'turns'];
  const listed = (await hank.get('/api/things/upkeep/turns')).json;
  expect([listed.length, Object.keys(listed[0]).sort()]).toEqual([1, only]);
  expect((await hank.get('/api/things/upkeep')).json).toEqual([]);
  expect(Object.keys((await hank.get(`/api/things/upkeep/${chore}`)).json).sort()).toEqual(only);
  const moved = await hank.put(`/api/things/upkeep/${chore}/turn`, { who: `u${helperId}` });
  expect([moved.status, moved.json.assigned_to.name, Object.keys(moved.json).sort()]).toEqual([200, 'Loretta', only]);
  expect((await hank.put(`/api/things/upkeep/${chore}/turn`, { who: `m${charlie.id}` })).status).toBe(200);
  expect((await hank.put(`/api/things/upkeep/${chore}`, { name: 'Mine' })).status).toBe(404);
  expect(await whose()).toBe('Charlie');

  const first = await kid.post(`/api/things/upkeep/${chore}/done`, {});
  expect([first.status, await whose()]).toEqual([201, 'Loretta']);
  expect((await kid.post(`/api/things/upkeep/${chore}/done`, {})).status).toBeLessThan(300); // a second tap: already done
  expect(await whose()).toBe('Loretta');
  expect((await owner.delete(`/api/things/upkeep/done/${first.json.done[0].id}`)).status).toBe(200);
  expect(await whose()).toBe('Charlie');

  // The helper does it on Charlie's turn: the history says who did it, and it goes on from Charlie.
  expect((await loretta.post(`/api/things/upkeep/${chore}/done`, {})).status).toBe(201);
  expect(await whose()).toBe('Loretta');
  expect((await owner.get(`/api/things/upkeep/${chore}`)).json.done[0].by).toBe('Loretta');
  // Their sign-in is ended: the turn passes on, and one person is left.
  expect((await owner.put(`/api/household/signins/${helperId}`, { ends_on: '2020-01-01' })).status).toBe(200);
  expect(await whose()).toBe('Charlie');
});

it('a helper sees only the chores and lists an adult gave them, in every address, search and Home included', async () => {
  const { owner, helperId } = await household();
  const dishes = (await owner.post('/api/things/upkeep', { name: 'Wash the dishes', kind: 'chore' })).json.id as number;
  const trash = (await owner.post('/api/things/upkeep', { name: 'Take out the trash', kind: 'chore' })).json.id as number;
  const rex = (await owner.post('/api/things/pets', { name: 'Rex', species: 'Dog' })).json.id as number;
  const times = [{ name: 'Morning', steps: [{ words: 'Fill the bowl' }] }];
  const feed = (await owner.post('/api/routines', { name: 'Feed Rex', for_pet: rex, times })).json;
  const walk = (await owner.post('/api/routines', { name: 'Walk Rex', for_pet: rex, times })).json;
  const parts = ['things/upkeep', 'routines', 'routine-day'];
  expect((await owner.put(`/api/household/signins/${helperId}`, { parts })).status).toBe(200);
  const loretta = await signedIn('loretta');
  // Nothing given yet: empty answers, and nothing opens by number.
  expect((await loretta.get('/api/things/upkeep')).json).toEqual([]);
  expect((await loretta.get('/api/routines')).json).toEqual([]);
  expect((await loretta.get('/api/routine-day')).json).toEqual([]);
  expect((await loretta.get(`/api/things/upkeep/${dishes}`)).status).toBe(404);
  // An adult gives one chore and one list.
  const gave = await owner.put(`/api/household/signins/${helperId}`, { gives: { chores: [dishes], lists: [feed.id] } });
  expect(gave.status).toBe(200);
  expect(gave.json.signins.find((x: { id: number }) => x.id === helperId).gives).toMatchObject({ chores: [dishes], lists: [feed.id], sees_all_chores: false, sees_all_lists: false });
  expect((await loretta.get('/api/things/upkeep')).json.map((j: { name: string }) => j.name)).toEqual(['Wash the dishes']);
  expect((await loretta.get('/api/routines')).json.map((r: { name: string }) => r.name)).toEqual(['Feed Rex']);
  expect((await loretta.get('/api/routine-day')).json.map((t: { routine: string }) => t.routine)).toEqual(['Feed Rex']);
  // The rest is not found, to look at or to check off.
  for (const address of [`/api/things/upkeep/${trash}`, `/api/routines/${walk.id}`, `/api/routines/${walk.id}/history`]) expect([address, (await loretta.get(address)).status]).toEqual([address, 404]);
  expect((await loretta.post(`/api/things/upkeep/${trash}/done`, {})).status).toBe(404);
  const walkStep = walk.times[0].steps[0].id as number;
  const feedStep = feed.times[0].steps[0].id as number;
  expect((await loretta.put(`/api/routine-day/steps/${walkStep}`, { done: true })).status).toBe(404);
  expect((await loretta.get(`/api/routine-day/times/${walk.times[0].id}`)).status).toBe(404);
  // What was given still checks off, and nothing can be added, changed or removed.
  expect((await loretta.post(`/api/things/upkeep/${dishes}/done`, {})).status).toBe(201);
  expect((await loretta.put(`/api/routine-day/steps/${feedStep}`, { done: true })).status).toBe(200);
  expect((await loretta.delete(`/api/things/upkeep/${dishes}`)).status).toBe(403);
  expect((await loretta.post('/api/things/upkeep', { name: 'Mine', kind: 'chore' })).status).toBe(403);
  // Search, Home, the start page, the exports and the way to give things are for adults.
  for (const address of ['/api/search?q=trash', '/api/search?q=Rex', '/api/home', '/api/start', '/api/export', '/api/household', '/api/things/upkeep/chart', '/api/things/upkeep/scores', '/api/trash']) {
    expect([address, (await loretta.get(address)).status === 200 && address !== '/api/trash']).toEqual([address, false]);
  }
  expect((await loretta.put(`/api/household/signins/${helperId}`, { gives: { chores: [trash] } })).status).toBe(403);
  // Only a chore and a list a helper can have may be given; a chore not given stays untouched.
  expect((await owner.put(`/api/household/signins/${helperId}`, { gives: { chores: [99999] } })).status).toBe(404);
  const mine = (await owner.post('/api/routines', { name: 'My own morning', times })).json;
  expect((await owner.put(`/api/household/signins/${helperId}`, { gives: { lists: [mine.id] } })).status).toBe(404);
  expect((await owner.get('/api/things/upkeep')).json.length).toBe(2);
  // Kids are unchanged: Charlie still sees every chore.
  const charlie = await signedIn('charlie');
  expect((await charlie.get('/api/things/upkeep')).status).toBe(200);
  // A new address is listed for keys on purpose: none of this adds one (apiKeys.test.ts walks the table).
});

it('a kid sees the allergy flags on meals typed by name', () => {
  expect(refusal('kid', 'POST', '/api/kitchen/allergies/meals', [])).toBeNull();
  expect(refusal('helper', 'POST', '/api/kitchen/allergies/meals', ['kitchen/grocery'])).not.toBeNull();
});
