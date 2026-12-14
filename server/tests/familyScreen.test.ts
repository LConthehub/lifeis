/**
 * The family screen: a sign-in for a shared screen in the house. Asked the way the page asks it, over HTTP, with a
 * session cookie. It reaches its own page and nothing else, sees the household's week without anything private, and
 * finds where things are without naming a gun or a hidden place.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { FAMILY_REACHES, refusal } from '../src/kinds.ts';
import { vault } from '../src/vault.ts';

const PASSWORD = 'correct-horse-battery';
const ONLY_ITS_PAGE = 'A family screen shows only its own page.';
const DAY = '2046-03-05';

let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
let time: Date;
let app: ReturnType<typeof createApp>;
const errors: unknown[] = [];
const asked: string[] = [];
const fetcher = async (url: string) => {
  asked.push(url);
  const data = { current: { temperature_2m: 61, weather_code: 0 }, daily: { time: [DAY, '2046-03-06', '2046-03-07'], weather_code: [0, 3, 61], temperature_2m_max: [64, 60, 55], temperature_2m_min: [45, 44, 41], precipitation_probability_max: [0, 10, 80] } };
  return { status: 200, type: 'application/json', json: async () => data, bytes: async () => new Uint8Array() };
};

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
    ask,
  };
}
type Visitor = ReturnType<typeof visitor>;

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-family-'));
  time = new Date(`${DAY}T18:00:00Z`);
  errors.length = 0;
  asked.length = 0;
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  app = createApp({ db: database.db, idleMinutes: 15, clock: () => time, reach: { fetcher, sealer: vault(path.join(folder, 'keys'), 'media_source') }, onError: (problem) => errors.push(problem) });
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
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

/** The owner (in charge), Hank (another adult), and the family screen the owner made. */
async function household() {
  const owner = visitor();
  expect((await owner.post('/api/auth/setup', { username: 'owner', password: PASSWORD })).status).toBe(201);
  expect((await owner.post('/api/users', { username: 'hank', password: PASSWORD })).status).toBe(201);
  const made = await owner.post('/api/household/signins', { kind: 'family', username: 'familyroom', password: PASSWORD, name: 'Family room' });
  expect(made.status).toBe(201);
  return { owner, hank: await signedIn('hank'), screenId: made.json.id as number, screen: await signedIn('familyroom') };
}

it('a family screen reaches its own page and nothing else, not even its own password or Settings', async () => {
  const { screen } = await household();
  expect((await screen.get('/api/family-screen')).status).toBe(200);
  expect((await screen.get('/api/auth/status')).json.user).toMatchObject({ username: 'familyroom', name: 'Family room', kind: 'family', is_admin: false });
  for (const [method, address] of [
    ['GET', '/api/money'], ['GET', '/api/money/budget'], ['GET', '/api/medicines'], ['GET', '/api/checkups'], ['GET', '/api/care'], ['GET', '/api/jottings'],
    ['GET', '/api/search?q=linen'], ['GET', '/api/users'], ['GET', '/api/household'], ['GET', '/api/household/signins'], ['GET', '/api/kitchen/grocery'],
    ['GET', '/api/calendar'], ['GET', '/api/things/items'], ['GET', '/api/weather'], ['GET', '/api/mail'], ['GET', '/api/export/everything.zip'],
    ['POST', '/api/auth/change-password'], ['PUT', '/api/account'], ['PUT', '/api/account/name'], ['POST', '/api/users'], ['POST', '/api/household/signins'],
    ['PUT', '/api/household/in-charge/1'], ['POST', '/api/keys'],
  ] as const) {
    const answer = await screen.ask(method, address, method === 'GET' ? undefined : {});
    expect(`${method} ${address} ${answer.status} ${answer.json?.detail}`).toBe(`${method} ${address} 403 ${ONLY_ITS_PAGE}`);
  }
  // An address nobody has thought of yet is refused too: the screen's list is what it may reach, not what it may not.
  expect(refusal('family', 'GET', '/api/some-new-page', [])).toBe(ONLY_ITS_PAGE);
  expect(FAMILY_REACHES.length).toBe(8);
});

it('nobody can make a family screen an adult, put it in charge or make it an admin, and only a person in charge makes one', async () => {
  const { owner, hank, screenId } = await household();
  expect((await owner.put(`/api/household/in-charge/${screenId}`, { in_charge: true })).status).not.toBe(200);
  expect((await owner.put(`/api/household/signins/${screenId}`, { kind: 'adult' })).status).toBe(400);
  const row = await database.db.get<{ is_admin: number; in_charge: number; kind: string }>('SELECT is_admin, in_charge, kind FROM users WHERE id = ?', [screenId]);
  expect(row).toEqual({ is_admin: 0, in_charge: 0, kind: 'family' });
  // Hank is an adult but not in charge.
  expect((await hank.post('/api/household/signins', { kind: 'family', username: 'kitchenframe', password: PASSWORD })).status).toBe(403);
  expect((await hank.put(`/api/household/signins/${screenId}`, { screen: { weather: true } })).status).toBe(403);
});

it("the week shows the household's events, meals and chores, never a just-me event, an event's note or a bill", async () => {
  const { owner, hank, screen } = await household();
  expect((await owner.post('/api/calendar/events', { title: 'Soccer', day: DAY, time: '17:30', note: 'Bring the orange slices and the gate code 4417' })).status).toBe(201);
  expect((await hank.post('/api/calendar/events', { title: 'Surprise gift shopping', day: DAY, just_me: true })).status).toBe(201);
  expect((await owner.post('/api/things/upkeep', { name: 'Take out the trash', kind: 'chore', every_n: 1, every_unit: 'day', first_due: DAY })).status).toBe(201);
  expect((await owner.post('/api/things/upkeep', { name: 'Electric bill', kind: 'bill', amount_cents: 12000, every_n: 1, every_unit: 'month', first_due: DAY })).status).toBe(201);
  const shown = (await screen.get('/api/family-screen')).json;
  expect(shown.name).toBe('Family room');
  expect(shown.today).toBe(DAY);
  const titles = shown.lines.map((l: { title: string }) => l.title);
  expect(titles).toContain('Soccer');
  expect(titles).toContain('Take out the trash');
  expect(titles).not.toContain('Surprise gift shopping');
  expect(titles).not.toContain('Electric bill');
  // The screen's page is for a family screen only: an adult has their own.
  expect((await owner.get('/api/family-screen')).status).toBe(403);
  const text = JSON.stringify(shown);
  expect(text).not.toContain('4417');
  expect(text).not.toContain('12000');
  expect(text).not.toContain('cents');
  expect(shown.weather).toBeNull();
});

it('the grocery list is the household\'s: the screen adds and checks off, and the adults see it', async () => {
  const { owner, screen } = await household();
  expect((await owner.post('/api/kitchen/grocery', { label: 'Milk' })).status).toBe(201);
  const added = await screen.post('/api/family-screen/grocery', { label: 'Bananas' });
  expect(added.status).toBe(201);
  const bananas = added.json.find((g: { label: string }) => g.label === 'Bananas');
  expect(added.json.map((g: { label: string }) => g.label).sort()).toEqual(['Bananas', 'Milk']);
  expect(Object.keys(bananas).sort()).toEqual(['amount', 'done', 'id', 'label']);
  const ticked = await screen.post(`/api/family-screen/grocery/${bananas.id}/tick`, { done: true });
  expect(ticked.json.find((g: { label: string }) => g.label === 'Bananas').done).toBe(true);
  const theirs = (await owner.get('/api/kitchen/grocery')).json as { label: string; done: boolean }[];
  expect(theirs.find((g) => g.label === 'Bananas')?.done).toBe(true);
  expect((await screen.post('/api/family-screen/grocery', { label: '   ' })).status).toBe(400);
});

it('"Where is it?" finds things and titles with their place, never a gun, a thing that is gone, a place the adult hid or another adult\'s own things', async () => {
  const { owner, hank, screenId, screen } = await household();
  const kind = (await owner.post('/api/things/kinds', { name: 'Household' })).json[0];
  const guns = (await owner.post('/api/things/kinds', { name: 'Firearms' })).json.find((k: { name: string }) => k.name === 'Firearms');
  const hall = (await owner.post('/api/things/places', { name: 'Hall closet' })).json[0];
  const bedroom = (await owner.post('/api/things/places', { name: 'Bedroom' })).json.find((p: { name: string }) => p.name === 'Bedroom');
  const drawer = (await owner.post('/api/things/places', { name: 'Nightstand', parent_id: bedroom.id })).json.find((p: { name: string }) => p.name === 'Nightstand');
  expect((await owner.post('/api/things/items', { kind_id: kind.id, name: 'Extension cord', place_id: hall.id })).status).toBe(201);
  expect((await owner.post('/api/things/items', { kind_id: kind.id, name: 'Spare cord', place_id: drawer.id })).status).toBe(201);
  expect((await owner.post('/api/things/items', { kind_id: guns.id, name: 'Rifle cord sling', place_id: hall.id })).status).toBe(201);
  expect((await owner.post('/api/media', { type: 'film', title: 'The Cord Movie' })).status).toBe(201);
  const gone = (await owner.post('/api/things/items', { kind_id: kind.id, name: 'Old cord', place_id: hall.id })).json;
  await database.db.run('UPDATE items SET gone_on = ? WHERE id = ?', [DAY, gone.id]);
  // Another adult's own things and titles are theirs, not shared with the screen.
  const hankKind = (await hank.post('/api/things/kinds', { name: 'Tools' })).json.find((k: { name: string }) => k.name === 'Tools');
  expect((await hank.post('/api/things/items', { kind_id: hankKind.id, name: 'Hank cord reel' })).status).toBe(201);
  expect((await hank.post('/api/media', { type: 'film', title: 'Cord Cutters' })).status).toBe(201);

  const before = (await screen.get('/api/family-screen/find?q=cord')).json as { title: string; where: string | null }[];
  expect(before.map((f) => f.title).sort()).toEqual(['Extension cord', 'Spare cord', 'The Cord Movie']);
  expect(before.find((f) => f.title === 'Extension cord')?.where).toBe('Hall closet');
  expect(before.find((f) => f.title === 'Spare cord')?.where).toBe('Bedroom › Nightstand');

  // The owner hides the bedroom: the nightstand inside it goes too.
  expect((await owner.put(`/api/household/signins/${screenId}`, { screen: { hidden_places: [bedroom.id] } })).status).toBe(200);
  const after = (await screen.get('/api/family-screen/find?q=cord')).json as { title: string }[];
  expect(after.map((f) => f.title).sort()).toEqual(['Extension cord', 'The Cord Movie']);
  // The settings show in the list of sign-ins for the adult.
  const row = (await owner.get('/api/household')).json.signins.find((s: { id: number }) => s.id === screenId);
  expect(row.screen).toEqual({ hidden_places: [bedroom.id], weather: false });
  // A place that isn't the owner's can't be hidden (or named) through this.
  expect((await owner.put(`/api/household/signins/${screenId}`, { screen: { hidden_places: [999] } })).status).toBe(400);
});

it('a family screen is never signed out for sitting unused, and its 30 days start again while it is on', async () => {
  const { screen, screenId } = await household();
  expect((await screen.get('/api/account')).json.idle_minutes).toBe(0);
  // Two weeks later, the screen asks in the background (as it does every minute): still signed in, and its end moves on.
  time = new Date(time.getTime() + 14 * 86_400_000);
  expect((await screen.ask('GET', '/api/family-screen')).status).toBe(200);
  const session = await database.db.get<{ expires_at: string }>('SELECT expires_at FROM sessions WHERE user_id = ?', [screenId]);
  expect(new Date(session!.expires_at).getTime()).toBeGreaterThan(time.getTime() + 29 * 86_400_000);
});

it('the weather shows only when the owner has it on and turned it on for the screen, and the screen asks nothing new of its own', async () => {
  const { owner, screenId, screen } = await household();
  // Off to begin with: nothing is asked of Open-Meteo for the screen.
  expect((await screen.get('/api/family-screen')).json.weather).toBeNull();
  expect(asked).toEqual([]);
  // The screen's switch alone does nothing while the owner has no weather.
  expect((await owner.put(`/api/household/signins/${screenId}`, { screen: { weather: true } })).status).toBe(200);
  expect((await screen.get('/api/family-screen')).json.weather).toBeNull();
  expect(asked).toEqual([]);
  // The owner turns weather on for their own place: the screen shows the same forecast, fetched at most every 30 minutes.
  expect((await owner.put('/api/weather', { name: 'Springfield', latitude: 37.2153, longitude: -93.2982, units: 'f' })).status).toBe(200);
  const before = asked.length;
  const shown = (await screen.get('/api/family-screen')).json.weather;
  expect(shown).toMatchObject({ place: 'Springfield', now: { temperature: 61 } });
  expect(shown.days).toHaveLength(3);
  await screen.get('/api/family-screen');
  expect(asked.length - before).toBeLessThanOrEqual(1);
  // Turned off for the screen again: none.
  expect((await owner.put(`/api/household/signins/${screenId}`, { screen: { weather: false } })).status).toBe(200);
  expect((await screen.get('/api/family-screen')).json.weather).toBeNull();
});
