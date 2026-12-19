/**
 * Nutrition from ingredients over HTTP, the way the pages ask: a recipe's numbers, many at once for the week, the
 * food table's search, the person's own matches, leaving a food out, and what a kid or a helper may do.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { openDatabase, type OpenDatabase } from '../src/database.ts';

const PASSWORD = 'correct-horse-battery';
const ADULTS = 'This part is for adults.';

let folder: string;
let database: OpenDatabase;
let server: Server;
let base: string;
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
    return { status: response.status, json: response.headers.get('content-type') === 'application/json' ? JSON.parse(text) : undefined };
  }
  return {
    get: (a: string) => ask('GET', a), post: (a: string, b?: unknown) => ask('POST', a, b ?? {}), put: (a: string, b?: unknown) => ask('PUT', a, b ?? {}), delete: (a: string) => ask('DELETE', a),
  };
}
type Visitor = ReturnType<typeof visitor>;

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-nutrition-'));
  errors.length = 0;
  database = await openDatabase(path.join(folder, 'data'), path.join(folder, 'keys'));
  server = createServer(createApp({ db: database.db, idleMinutes: 0, clock: () => new Date('2046-03-05T12:00:00Z'), onError: (problem) => errors.push(problem) }));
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
  expect([username, (await v.post('/api/auth/login', { username, password: PASSWORD })).status]).toEqual([username, 200]);
  return v;
}

/** An owner, another adult, a child with a kid sign-in, and a helper sign-in. One recipe, made by the owner. */
async function household() {
  const owner = visitor();
  expect((await owner.post('/api/auth/setup', { username: 'owner', password: PASSWORD })).status).toBe(201);
  expect((await owner.post('/api/users', { username: 'hank', password: PASSWORD })).status).toBe(201);
  const children = (await owner.post('/api/things/upkeep/members', { name: 'Charlie' })).json as { id: number; name: string }[];
  expect((await owner.post('/api/household/signins', { kind: 'kid', username: 'charlie', password: PASSWORD, child: children.find((c) => c.name === 'Charlie')!.id })).status).toBe(201);
  expect((await owner.post('/api/household/signins', { kind: 'helper', username: 'loretta', password: PASSWORD, name: 'Loretta' })).status).toBe(201);
  const made = await owner.post('/api/kitchen/recipes', {
    title: 'Pasta', servings: 4, ingredients_text: '4 tbsp butter\n2 cloves garlic\n1 lb spaghetti\nSalt to taste', steps_text: 'Boil the spaghetti.',
  });
  expect(made.status).toBe(201);
  return { owner, hank: await signedIn('hank'), charlie: await signedIn('charlie'), loretta: await signedIn('loretta'), recipe: made.json.id as number };
}

type Line = { text: string; ingredient_id: number; counted: boolean; why: string | null; from: string; usda_name: string | null };

it('works out a recipe from its lines, with one serving and the lines it could not count', async () => {
  const { owner, recipe } = await household();
  const got = await owner.get(`/api/kitchen/nutrition/recipes/${recipe}`);
  expect(got.status).toBe(200);
  expect(got.json).toMatchObject({ recipe_id: recipe, servings: 4, counted: 3, lines_total: 4, no_amount: 1, guessed: 0 });
  expect(got.json.per_serving.kcal).toBeGreaterThan(500);
  expect(got.json.per_serving.protein).toBeGreaterThan(10);
  expect((got.json.lines as Line[]).map((l) => [l.text, l.counted, l.why])).toEqual([
    ['4 tbsp butter', true, null], ['2 cloves garlic', true, null], ['1 lb spaghetti', true, null], ['Salt to taste', false, 'no amount'],
  ]);
  expect((await owner.get(`/api/kitchen/nutrition/recipes/${recipe + 50}`)).status).toBe(404);
  const many = await owner.get(`/api/kitchen/nutrition/recipes?ids=${recipe},${recipe + 50}`);
  expect(Object.keys(many.json)).toEqual([String(recipe)]);
  expect(many.json[recipe].kcal).toBe(got.json.per_serving.kcal);
  expect((await owner.get('/api/kitchen/nutrition/recipes?ids=1,x')).status).toBe(422);
});

it('searches the food table and picks a match an adult can change, for every recipe', async () => {
  const { owner, hank, recipe } = await household();
  const found = await owner.get('/api/kitchen/nutrition/search?q=whole%20wheat%20spaghetti');
  expect(found.status).toBe(200);
  const pick = (found.json as { id: number; name: string }[]).find((f) => /^Spaghetti, whole-wheat, dry/.test(f.name)) ?? found.json[0];
  const food = await owner.get(`/api/kitchen/nutrition/foods/${pick.id}`);
  expect(food.json).toMatchObject({ id: pick.id, name: pick.name });
  expect(food.json.per_100g.kcal).toBeGreaterThan(300);
  const pasta = ((await owner.get(`/api/kitchen/nutrition/recipes/${recipe}`)).json.lines as Line[])[2]!;
  expect((await hank.put(`/api/kitchen/nutrition/matches/${pasta.ingredient_id}`, { usda_id: pick.id })).status).toBe(200);
  const after = ((await owner.get(`/api/kitchen/nutrition/recipes/${recipe}`)).json.lines as Line[])[2]!;
  expect([after.from, after.usda_name]).toEqual(['yours', pick.name]);
  expect((await owner.put(`/api/kitchen/nutrition/matches/${pasta.ingredient_id}`, { usda_id: 1 })).status).toBe(400);
  expect((await owner.put(`/api/kitchen/nutrition/matches/${pasta.ingredient_id}`, {})).status).toBe(422);
  expect((await owner.delete(`/api/kitchen/nutrition/matches/${pasta.ingredient_id}`)).status).toBe(200);
  expect(((await owner.get(`/api/kitchen/nutrition/recipes/${recipe}`)).json.lines as Line[])[2]!.from).toBe('checked');
});

it('leaves a food out of one recipe, and a kid reads the numbers but changes nothing', async () => {
  const { owner, charlie, loretta, recipe } = await household();
  const butter = ((await owner.get(`/api/kitchen/nutrition/recipes/${recipe}`)).json.lines as Line[])[0]!;
  const out = await owner.put(`/api/kitchen/nutrition/recipes/${recipe}/leave-out`, { ingredient_id: butter.ingredient_id, out: true });
  expect(out.status).toBe(200);
  expect(out.json.counted).toBe(2);
  expect((out.json.lines as Line[])[0]!.why).toBe('left out');
  expect((await charlie.get(`/api/kitchen/nutrition/recipes/${recipe}`)).json.counted).toBe(2);
  expect((await charlie.put(`/api/kitchen/nutrition/recipes/${recipe}/leave-out`, { ingredient_id: butter.ingredient_id, out: false })).status).toBe(403);
  expect((await charlie.put(`/api/kitchen/nutrition/matches/${butter.ingredient_id}`, { usda_id: null })).status).toBe(403);
  expect((await loretta.get(`/api/kitchen/nutrition/recipes/${recipe}`)).status).toBe(403);
});
