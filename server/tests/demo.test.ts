/** Demo mode: a made-up household anyone can sign in to, that can't be locked, grown or used to publish. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { addDays, dayNumber } from '../../core/src/small.ts';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';
import { demoFromEnv, resetDemo } from '../src/demo.ts';

const DEMO = { username: 'demo', password: 'demo-password-for-tests' };
let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;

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
    return { status: response.status, json: response.headers.get('content-type') === 'application/json' ? JSON.parse(text) : undefined };
  }
  return { get: (a: string) => ask('GET', a), post: (a: string, b?: unknown) => ask('POST', a, b), put: (a: string, b?: unknown) => ask('PUT', a, b) };
}

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-demo-'));
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  await resetDemo(database.db, DEMO);
  server = createServer(createApp({ db: database.db, demo: DEMO }));
  server.keepAliveTimeout = 120_000; // a reset takes longer than the usual 5 seconds a quiet connection is kept
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  database.close();
  rmSync(folder, { recursive: true, force: true });
});

it('a demo needs a password of its own, and is off unless asked for', () => {
  expect(demoFromEnv({})).toBeNull();
  expect(demoFromEnv({ DEMO_MODE: '1', DEMO_PASSWORD: 'long-enough-password' })).toEqual({ username: 'demo', password: 'long-enough-password' });
  expect(() => demoFromEnv({ DEMO_MODE: '1', DEMO_PASSWORD: 'short' })).toThrow(/DEMO_PASSWORD/);
});

it('the sign-in page is handed the demo sign-in, which opens a household with something on every page', async () => {
  const guest = visitor();
  expect((await guest.get('/api/auth/status')).json).toMatchObject({ setup_required: false, user: null, demo: DEMO });
  expect((await guest.post('/api/auth/login', DEMO)).status).toBe(200);
  const counts = await Promise.all(['/api/kitchen/recipes', '/api/things/items', '/api/things/places', '/api/media', '/api/projects', '/api/things/upkeep', '/api/things/pets']
    .map(async (address) => (await guest.get(address)).json.length));
  expect(counts.every((n) => n >= 2)).toBe(true);
  const jobs = (await guest.get('/api/things/upkeep')).json;
  expect(new Set(jobs.map((j: { kind: string }) => j.kind))).toEqual(new Set(['job', 'bill', 'renewal', 'chore']));
  expect(jobs.some((j: { due: { state: string } }) => j.due.state === 'overdue')).toBe(true); // something is due, so reminders and the calendar have something to say
  expect((await guest.get('/api/manual')).json.sections.every((s: { entries: unknown[] }) => s.entries.length >= 1)).toBe(true);
  expect((await guest.get('/api/things/packing')).json.boxes).toHaveLength(3);
  expect((await guest.get('/api/things/upkeep/scores')).json.people.map((p: { name: string }) => p.name)).toEqual(expect.arrayContaining(['Hank', 'Loretta']));
  // The visitor is Charlie, the kids are Hank and Loretta, the dog is George.
  expect((await guest.get('/api/account/name')).json.name).toBe('Charlie');
  const everything = JSON.stringify([(await guest.get('/api/things/pets')).json, (await guest.get('/api/things/places')).json, jobs]);
  expect(everything).toMatch(/George/);
  expect(everything).toMatch(/Hank's room/);
  expect(everything).not.toMatch(/Biscuit|Leo|Mia|[Ww]alleye/);
  // The records, the grocery list, the pantry, the upkeep and the trip each have their touch of home.
  const records = JSON.stringify((await guest.get('/api/media')).json);
  expect(records).toMatch(/"John Prine"[^}]*1971|1971[^}]*"John Prine"/);
  expect(records).toMatch(/Dust Bowl Ballads/);
  expect(JSON.stringify((await guest.get('/api/kitchen/grocery')).json)).toMatch(/Cheerwine/);
  expect(JSON.stringify((await guest.get('/api/kitchen/pantry')).json)).toMatch(/Duke's mayonnaise[\s\S]*Texas Pete/);
  expect(jobs.map((j: { name: string }) => j.name)).toContain('Hurricane kit');
  const trips = (await guest.get('/api/plans/trips')).json;
  // All three trips are kept, each with a year behind it; the one that fits the season also has a year coming.
  expect(trips.map((t: { name: string }) => t.name).sort()).toEqual(['Deer hunting trip', 'Outer Banks beach week', 'Spot fishing']);
  expect(trips.every((t: { years: unknown[] }) => t.years.length >= 1)).toBe(true);
  expect(trips.filter((t: { latest: { when: string } }) => t.latest.when === 'ahead')).toHaveLength(1);
  expect((await guest.get('/api/auth/status')).json.user).toMatchObject({ username: 'demo', is_admin: false });
});

it("the demo's kitchen has most of the week's food, each in its spot, and the website's search example is in a box", async () => {
  const guest = visitor();
  await guest.post('/api/auth/login', DEMO);
  const pantry = (await guest.get('/api/kitchen/pantry')).json as { items: { name: string; place: string | null }[]; low: string[] };
  expect(pantry.items.length).toBeGreaterThanOrEqual(30);
  // Every food is in the fridge, the freezer or on the shelf, and all three are inside the one Kitchen.
  expect(pantry.items.filter((p) => !/^Kitchen › (Fridge|Freezer|Pantry shelf)$/.test(p.place ?? ''))).toEqual([]);
  expect((await guest.get('/api/things/places')).json.filter((p: { name: string }) => p.name === 'Kitchen')).toHaveLength(1);
  expect(pantry.low).toEqual(expect.arrayContaining(["Duke's mayonnaise"]));
  // Tonight's dinner is mostly in the house. What is missing is on the grocery list.
  const recipes = (await guest.get('/api/kitchen/recipes')).json as { id: number; title: string }[];
  const tacos = recipes.find((r) => r.title === 'Sheet-pan chicken tacos')!;
  expect((await guest.get(`/api/kitchen/recipes/${tacos.id}/can-make`)).json).toMatchObject({ total: 6, have: 4, missing: ['tortillas', 'lime'] });
  expect((await guest.get('/api/kitchen/grocery')).json.map((g: { label: string }) => g.label)).toEqual(expect.arrayContaining(['Limes', 'Tortillas']));
  // The website's front page tells people what to type in the search. The demo has to find it, in a box.
  const said = /^intro: Type "([^"]+)"/m.exec(readFileSync(new URL('../../docs/home.md', import.meta.url), 'utf8'))![1]!;
  const found = (await guest.get(`/api/search?q=${encodeURIComponent(said)}`)).json as { kind: string; place?: string }[];
  expect(found[0]).toMatchObject({ kind: 'thing', place: expect.stringMatching(/Box/) });
});

it("the demo family's plans: a yearly dinner with a frozen turkey, Hank's birthday with a hidden gift, and a one-time memorial lunch", async () => {
  const guest = visitor();
  await guest.post('/api/auth/login', DEMO);
  const lines = (await guest.get('/api/plans/all')).json as { name: string; link: string; yearly: boolean; kind: string }[];
  const dinner = lines.find((l) => /^Thanksgiving/.test(l.name))!;
  expect(dinner.yearly).toBe(true);
  const plan = (await guest.get(`/api/plans${dinner.link.slice('/plans'.length)}`)).json;
  expect(plan.yearly).toMatchObject({ name: 'Thanksgiving' });
  expect(plan.parts).toEqual(expect.arrayContaining(['food', 'guests', 'tasks', 'traditions']));
  expect(plan.items_list.filter((i: { kind: string }) => i.kind === 'recipe')).toMatchObject([{ label: 'Roast turkey', thaw_pounds: 16 }]);
  expect(plan.food_lines).toMatchObject([{ label: 'Apple pie', brought_by: 'Aunt Dot' }]);
  expect(plan.items_list.filter((i: { kind: string }) => i.kind === 'task')).toHaveLength(2);
  expect(plan.traditions.map((t: { words: string }) => t.words)).toEqual(['Hank carves', 'The kids pick the movie']);
  const gathering = (await guest.get(`/api/plans/holidays/gathering/${plan.id}`)).json;
  expect(gathering.guests.map((g: { name: string }) => g.name)).toEqual(['Aunt Dot', 'Uncle Ray', 'Cousin June']);
  expect(gathering.countdown.steps.some((s: { words: string }) => /refrigerator|thaw/i.test(s.words))).toBe(true);

  const birthday = lines.find((l) => /Hank's birthday/.test(l.name))!;
  const bPlan = (await guest.get(`/api/plans${birthday.link.slice('/plans'.length)}`)).json;
  expect(bPlan.parts).toEqual(expect.arrayContaining(['gifts']));
  const gifts = (await guest.get(`/api/plans/holidays/gathering/${bPlan.id}`)).json.gifts as { who: string; for_user: number | null }[];
  expect(gifts).toHaveLength(2);
  expect(gifts.filter((g) => g.for_user !== null)).toHaveLength(1); // the one for Hank's own sign-in stays hidden from him

  const lunch = lines.find((l) => /memorial lunch/.test(l.name))!;
  expect(lunch.yearly).toBe(false);
  const lPlan = (await guest.get(`/api/plans${lunch.link.slice('/plans'.length)}`)).json;
  expect(lPlan).toMatchObject({ place: 'Oak Hill Community Center', start_time: '12:00', food_kind: 'refreshments' });
  expect(lPlan.yearly).toBeNull();
});

it('a visitor can change things, but not lock others out, add people, publish a page or reach outside', async () => {
  const guest = visitor();
  await guest.post('/api/auth/login', DEMO);
  expect((await guest.post('/api/kitchen/grocery', { label: 'Oat milk' })).status).toBeLessThan(300);
  expect((await guest.post('/api/auth/change-password', { current_password: DEMO.password, new_password: 'another-long-password' })).status).toBe(403);
  expect((await guest.post('/api/users', { username: 'friend', password: 'another-long-password' })).status).toBe(403);
  expect((await guest.put('/api/manual/share', { days: 7 })).status).toBe(403);
  // Nothing that reaches outside can be turned on.
  expect((await guest.get('/api/lookups')).json).toMatchObject({ available: false });
  expect((await guest.put('/api/lookups', { books: true })).status).toBe(400);
  expect((await guest.get('/api/reminders')).json.can).toEqual({ email: false, mail_available: false, ntfy: false, push: false });
  expect((await guest.get('/api/mail')).json.available).toBe(false);

  // A reset puts everything back, and signs everyone out.
  await resetDemo(database.db, DEMO);
  expect((await guest.get('/api/kitchen/grocery')).status).toBe(401);
  const again = visitor();
  await again.post('/api/auth/login', DEMO);
  expect((await again.get('/api/kitchen/grocery')).json.map((g: { label: string }) => g.label)).not.toContain('Oat milk');
});

/** Everything the demo holds, as text, with each date given as how many days it is from "today". */
async function snapshot(today: string): Promise<Record<string, string[]>> {
  const dir = mkdtempSync(path.join(tmpdir(), 'lifeis-demo-year-'));
  const opened = await openDatabase(path.join(dir, 'data'), path.join(dir, 'keys'));
  try {
    await resetDemo(opened.db, DEMO, { today });
    const here = dayNumber(today);
    const tables = (await opened.db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).map((t) => t.name);
    const out: Record<string, string[]> = {};
    for (const table of tables) {
      if (table === 'users') continue; // sign-in hashes are salted, so they differ every time
      const rows = await opened.db.all(`SELECT * FROM "${table}"`).catch(() => []);
      out[table] = rows.map((row) => JSON.stringify(row)
        .replace(/(?<![0-9])(20\d\d-\d\d-\d\d)(?![0-9])/g, (_m, d: string) => `D${dayNumber(d) - here}`)
        // A yearly date keeps its first year (a birthday in 1958): it is told by where it falls in today's year.
        .replace(/(?<![0-9])(19\d\d)-(\d\d-\d\d)(?![0-9])/g, (_m, _y: string, md: string) => `Y${(((dayNumber(`${today.slice(0, 4)}-${md}`) - here) % 365) + 365) % 365}`)
        // A year on its own (a trip's year, "Thanksgiving 2026") is told by how far it is from this year.
        .replace(/(?<=[ "])(20\d\d)(?![0-9-])/g, (_m, y: string) => (Math.abs(Number(y) - Number(today.slice(0, 4))) <= 1 ? `R${Number(y) - Number(today.slice(0, 4))}` : y))
        // The calendar year a plan is kept under can fall either side of New Year's Day when a day moves by 364 days, so it is left out.
        .replace(/"year":\d+,?/g, '')
        // A birthday keeps its month and day, which move by a day when its date does.
        .replace(/"rule":"fixed","month":\d+,"day_of_month":\d+/g, '"rule":"fixed"')
        // A bill that comes round by the month moves by calendar months, which are not all 28 days, so the day it falls due can differ by one.
        .replace(/"first_due":"D-?\d+"/g, '"first_due":"D~"')
        // For the same reason it may land on the 29th to 31st in one year and not the other, which is when that day is kept.
        .replace(/"due_day":(?:null|\d+)/g, '"due_day":"~"')).sort();
    }
    return out;
  } finally {
    opened.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

it('the same day builds the same year, and a day 52 weeks on builds the same year shifted', async () => {
  const first = await snapshot('2026-09-15');
  const again = await snapshot('2026-09-15');
  expect(again).toEqual(first);
  // 52 weeks later keeps the weekdays and the turn of the year, so everything lands the same number of days from "today".
  const later = await snapshot('2027-09-14');
  for (const table of Object.keys(first)) expect(later[table], table).toEqual(first[table]);
}, 180_000);

it('the year is a believable size, and reads as real life with gaps', async () => {
  const guest = visitor();
  await guest.post('/api/auth/login', DEMO);
  const count = async (address: string) => ((await guest.get(address)).json as unknown[]).length;
  const titles = await count('/api/media');
  expect(titles).toBeGreaterThanOrEqual(130);
  expect(titles).toBeLessThanOrEqual(170);
  expect(await count('/api/kitchen/recipes')).toBeGreaterThanOrEqual(55);
  expect(await count('/api/kitchen/recipes')).toBeLessThanOrEqual(70);
  const rows = async (sql: string, args: (string | number)[] = []) => (await database.db.all<Record<string, number>>(sql, args));
  // A year of spending.
  const spent = (await rows('SELECT COUNT(*) AS n, MIN(day) AS first, MAX(day) AS last FROM money_entries'))[0]!;
  expect(spent.n).toBeGreaterThan(200);
  expect(dayNumber(String(spent.last)) - dayNumber(String(spent.first))).toBeGreaterThan(330);
  // The three trips were each taken in the past year.
  const trips = (await guest.get('/api/plans/trips')).json as { name: string; years: { day: string }[] }[];
  const now = new Date();
  const todayIs = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  for (const trip of trips) expect(trip.years.some((y) => y.day < todayIs && dayNumber(todayIs) - dayNumber(y.day) <= 365), trip.name).toBe(true);
  // Weeks differ: some are busy, some are slow.
  const perWeek = (await rows('SELECT COUNT(*) AS n FROM money_entries WHERE day >= ? AND day < ? GROUP BY CAST((julianday(?) - julianday(day)) / 7 AS INTEGER)', [addDays(todayIs, -364), todayIs, todayIs])).map((r) => r.n!);
  expect(Math.max(...perWeek)).toBeGreaterThan(Math.min(...perWeek) * 2);
  // Nothing in the sample plans names a holiday of a faith.
  const everything = JSON.stringify(await rows('SELECT title, note FROM events')) + JSON.stringify((await guest.get('/api/plans/all')).json);
  expect(everything).not.toMatch(/church|chapel|christmas|easter|prayer|sermon|hanukkah|ramadan|diwali/i);
}, 120_000);
