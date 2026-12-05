/**
 * Cooking mode over HTTP, the way the pages ask: what each step uses, a step's fix, a person's own place, the note
 * for next time, and what a kid or a helper may do.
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
  folder = mkdtempSync(path.join(tmpdir(), 'lifeis-cooking-'));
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
    title: 'Pasta', servings: 4, ingredients_text: '4 tbsp butter\n2 cloves garlic\n1 lb spaghetti', steps_text: '# Sauce\nMelt the butter.\n\nAdd the garlic.\n\nBoil the spaghetti.',
  });
  expect(made.status).toBe(201);
  return { owner, hank: await signedIn('hank'), charlie: await signedIn('charlie'), loretta: await signedIn('loretta'), recipe: made.json.id as number };
}

const at = (time: string) => `2046-03-05T${time}Z`;

it('says what each step uses, scaled for the servings asked', async () => {
  const { owner, recipe } = await household();
  const plain = await owner.get(`/api/cooking/recipes/${recipe}/steps`);
  expect(plain.status).toBe(200);
  expect(plain.json).toMatchObject({ recipe_id: recipe, title: 'Pasta', recipe_servings: 4, servings: 4 });
  expect(plain.json.steps.map((s: { position: number; is_heading: boolean; uses: { text: string }[] }) => [s.position, s.is_heading, s.uses.map((u) => u.text)])).toEqual([
    [0, true, []], [1, false, ['Butter: 4 tbsp in the recipe']], [2, false, ['Garlic: 2 cloves in the recipe']], [3, false, ['Spaghetti: 1 lb in the recipe']],
  ]);
  const double = await owner.get(`/api/cooking/recipes/${recipe}/steps?servings=8`);
  expect(double.json.steps[1].uses[0]).toMatchObject({ text: 'Butter: 8 tbsp in the recipe', amount: '8 tbsp', from: 'recipe', line: 0 });
  expect((await owner.get(`/api/cooking/recipes/${recipe}/steps?servings=0`)).status).toBe(400);
  expect((await owner.get(`/api/cooking/recipes/${recipe}/steps?servings=lots`)).status).toBe(422);
  expect((await owner.get(`/api/cooking/recipes/${recipe + 50}/steps`)).status).toBe(404);
});

it('an adult fixes a step and clears the fix, and every adult and kid then sees it', async () => {
  const { owner, hank, charlie, recipe } = await household();
  const fixed = await owner.put(`/api/cooking/recipes/${recipe}/steps/1/fix`, { uses: [{ name: 'Butter', amount: 'half of it' }, { name: 'Garlic' }] });
  expect(fixed.status).toBe(200);
  expect(fixed.json).toMatchObject({ position: 1, fixed: true });
  expect(fixed.json.uses.map((u: { text: string; from: string }) => [u.text, u.from])).toEqual([['Butter: half of it', 'fix'], ['Garlic', 'fix']]);
  for (const who of [hank, charlie]) {
    expect((await who.get(`/api/cooking/recipes/${recipe}/steps`)).json.steps[1].uses.map((u: { text: string }) => u.text)).toEqual(['Butter: half of it', 'Garlic']);
  }
  expect((await owner.put(`/api/cooking/recipes/${recipe}/steps/0/fix`, { uses: [] })).status).toBe(400); // a heading
  expect((await owner.put(`/api/cooking/recipes/${recipe}/steps/9/fix`, { uses: [] })).status).toBe(404);
  expect((await owner.put(`/api/cooking/recipes/${recipe}/steps/1/fix`, { uses: [{ amount: '1' }] })).status).toBe(422);
  const cleared = await hank.delete(`/api/cooking/recipes/${recipe}/steps/1/fix`);
  expect(cleared.json).toMatchObject({ fixed: false });
  expect(cleared.json.uses.map((u: { text: string }) => u.text)).toEqual(['Butter: 4 tbsp in the recipe']);
});

it('a kid reads the amounts but cannot fix a step or add a note, and a helper reaches none of it', async () => {
  const { owner, charlie, loretta, recipe } = await household();
  expect((await charlie.get(`/api/cooking/recipes/${recipe}/steps`)).status).toBe(200);
  const refused = { status: 403, json: { detail: ADULTS } };
  expect(await charlie.put(`/api/cooking/recipes/${recipe}/steps/1/fix`, { uses: [] })).toMatchObject(refused);
  expect(await charlie.delete(`/api/cooking/recipes/${recipe}/steps/1/fix`)).toMatchObject(refused);
  expect(await charlie.post(`/api/cooking/recipes/${recipe}/note`, { note: 'Less salt' })).toMatchObject(refused);
  // Nothing was changed by the tries.
  expect((await owner.get(`/api/cooking/recipes/${recipe}/steps`)).json.steps[1].fixed).toBe(false);
  expect((await owner.get(`/api/kitchen/recipes/${recipe}`)).json.notes).toBeNull();
  for (const [method, address] of [['GET', `/api/cooking/recipes/${recipe}/steps`], ['GET', '/api/cooking/places'], ['PUT', `/api/cooking/places/${recipe}`]] as const) {
    const answer = method === 'GET' ? await loretta.get(address) : await loretta.put(address, { updated_at: at('12:00:00') });
    expect([address, answer.status]).toEqual([address, 403]);
  }
});

it('keeps each person\'s place their own: save, read, list, an older save ignored, and done for one dish', async () => {
  const { owner, hank, recipe } = await household();
  const soup = (await owner.post('/api/kitchen/recipes', { title: 'Soup', ingredients_text: '1 onion', steps_text: 'Chop.\n\nSimmer.' })).json.id as number;
  const week = await owner.post('/api/kitchen/plan', { day: '2046-03-05', meal: 'dinner', recipe_id: recipe });
  expect(week.status).toBe(201);
  expect((await owner.get(`/api/cooking/places/${recipe}`)).json).toEqual({ place: null });
  const saved = await owner.put(`/api/cooking/places/${recipe}`, {
    step: 3, servings: 8, checked_ingredients: [0, 1], checked_steps: [1, 2], meal_plan_id: week.json.id, updated_at: at('12:00:30'),
  });
  expect(saved.status).toBe(200);
  expect(saved.json).toEqual({
    saved: true,
    place: { recipe_id: recipe, title: 'Pasta', step: 3, position: 3, total: 3, servings: 8, checked_ingredients: [0, 1], checked_steps: [1, 2], meal_plan_id: week.json.id, updated_at: '2046-03-05T12:00:30.000Z' },
  });
  // A second dish at the same time, and the list of everything open.
  expect((await owner.put(`/api/cooking/places/${soup}`, { step: 0, updated_at: at('12:05:00') })).json.saved).toBe(true);
  expect((await owner.get('/api/cooking/places')).json.map((p: { title: string; position: number; total: number }) => [p.title, p.position, p.total])).toEqual([['Soup', 1, 2], ['Pasta', 3, 3]]);
  // The same save sent again changes nothing; an older one does not replace the newer one.
  expect((await owner.put(`/api/cooking/places/${recipe}`, { step: 3, servings: 8, checked_ingredients: [0, 1], checked_steps: [1, 2], meal_plan_id: week.json.id, updated_at: at('12:00:30') })).json.saved).toBe(true);
  const late = await owner.put(`/api/cooking/places/${recipe}`, { step: 1, updated_at: at('12:00:10') });
  expect(late.status).toBe(200);
  expect(late.json).toMatchObject({ saved: false, place: { step: 3, servings: 8 } });
  // Another adult sees the recipe but none of this person's places.
  expect((await hank.get('/api/cooking/places')).json).toEqual([]);
  expect((await hank.get(`/api/cooking/places/${recipe}`)).json).toEqual({ place: null });
  expect((await hank.put(`/api/cooking/places/${recipe}`, { step: 1, updated_at: at('11:00:00') })).json.saved).toBe(true);
  expect((await owner.get(`/api/cooking/places/${recipe}`)).json.place.step).toBe(3);
  // Done with one dish forgets that dish only.
  expect((await owner.delete(`/api/cooking/places/${recipe}`)).status).toBe(204);
  expect((await owner.delete(`/api/cooking/places/${recipe}`)).status).toBe(204);
  expect((await owner.get('/api/cooking/places')).json.map((p: { title: string }) => p.title)).toEqual(['Soup']);
  expect((await hank.get('/api/cooking/places')).json.map((p: { title: string }) => p.title)).toEqual(['Pasta']);
});

it('asks for what it needs when a place is saved', async () => {
  const { owner, recipe } = await household();
  expect((await owner.put(`/api/cooking/places/${recipe}`, { step: 1 })).status).toBe(422); // no updated_at
  expect((await owner.put(`/api/cooking/places/${recipe}`, { step: 1, updated_at: 'sometime' })).status).toBe(400);
  expect((await owner.put(`/api/cooking/places/${recipe}`, { step: -2, updated_at: at('12:00:00') })).status).toBe(400);
  expect((await owner.put(`/api/cooking/places/${recipe}`, { checked_steps: 'all', updated_at: at('12:00:00') })).status).toBe(422);
  expect((await owner.put(`/api/cooking/places/${recipe + 50}`, { updated_at: at('12:00:00') })).status).toBe(404);
  expect((await owner.get('/api/cooking/places')).json).toEqual([]);
});

it('a kid keeps their own place, and the adults never see it', async () => {
  const { owner, charlie, recipe } = await household();
  expect((await charlie.put(`/api/cooking/places/${recipe}`, { step: 2, checked_steps: [1], updated_at: at('12:00:00') })).json.saved).toBe(true);
  expect((await charlie.get('/api/cooking/places')).json.map((p: { title: string; step: number }) => [p.title, p.step])).toEqual([['Pasta', 2]]);
  expect((await owner.get('/api/cooking/places')).json).toEqual([]);
  expect((await charlie.delete(`/api/cooking/places/${recipe}`)).status).toBe(204);
  expect((await charlie.get('/api/cooking/places')).json).toEqual([]);
});

it('done cooking can add a note for next time to the recipe, for an adult, and forgets only that dish', async () => {
  const { owner, hank, charlie, recipe } = await household();
  const soup = (await owner.post('/api/kitchen/recipes', { title: 'Soup', ingredients_text: '1 onion', steps_text: 'Chop.' })).json.id as number;
  for (const id of [recipe, soup]) await owner.put(`/api/cooking/places/${id}`, { updated_at: at('12:00:00') });
  // A kid may finish a dish, but a note changes the recipe, so with a note it is refused and nothing is forgotten.
  expect(await charlie.post(`/api/cooking/places/${recipe}/done`, { note: 'More garlic' })).toMatchObject({ status: 403, json: { detail: ADULTS } });
  expect((await owner.get(`/api/cooking/places/${recipe}`)).json.place).not.toBeNull();
  const done = await owner.post(`/api/cooking/places/${recipe}/done`, { note: 'Use half the butter.' });
  expect(done).toMatchObject({ status: 200, json: { done: true, note_added: true } });
  expect((await owner.get(`/api/kitchen/recipes/${recipe}`)).json.notes).toMatch(/^\d{4}-\d{2}-\d{2}: Use half the butter\.$/);
  expect((await owner.get('/api/cooking/places')).json.map((p: { title: string }) => p.title)).toEqual(['Soup']);
  // A note on its own, from another adult, is added below the first.
  const added = await hank.post(`/api/cooking/recipes/${recipe}/note`, { note: 'Add pepper.' });
  expect(added.status).toBe(201);
  expect(added.json.notes.split('\n\n')).toHaveLength(2);
  expect((await hank.post(`/api/cooking/recipes/${recipe}/note`, { note: '   ' })).status).toBe(400);
  // Done with no note forgets the dish and adds nothing.
  expect((await owner.post(`/api/cooking/places/${soup}/done`, {})).json).toEqual({ done: true, note_added: false });
  expect((await owner.get('/api/cooking/places')).json).toEqual([]);
  expect((await owner.get(`/api/kitchen/recipes/${soup}`)).json.notes).toBeNull();
});
