/** Staple meals (go-to stars on recipes) and sections on and off (features.ts). */
import { beforeEach, expect, it } from 'vitest';
import { callTool, type Live } from '../src/connector.ts';
import type { Db } from '../src/db.ts';
import { features, featuresOff, mayChangeFeatures } from '../src/features.ts';
import { home } from '../src/home.ts';
import { kitchen } from '../src/kitchen.ts';
import { life } from '../src/life.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { search } from '../src/search.ts';
import { start } from '../src/start.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
let bob: number;
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

async function person(name: string, inCharge = false): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, in_charge, created_at) VALUES (?, 'x', ?, 'now')", [name, inCharge ? 1 : 0])).lastId;
}

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = await person('ana', true);
  bob = await person('bob');
});

it('a household star is shared; a personal star is seen only by the person who gave it', async () => {
  const a = kitchen(db, ana, clock);
  const b = kitchen(db, bob, clock);
  const soup = (await a.createRecipe({ title: 'Lentil soup' })).id;
  const tacos = (await a.createRecipe({ title: 'Fish tacos' })).id;
  await a.createRecipe({ title: 'Pad thai' });
  expect((await a.listRecipes()).map((r) => [r.title, r.go_to, r.starred])).toEqual([['Fish tacos', false, false], ['Lentil soup', false, false], ['Pad thai', false, false]]);

  await a.setStar(soup, 'household', true);
  await a.setStar(tacos, 'mine', true);
  // Bob sees the household go-to, not Ana's own star.
  expect((await b.listRecipes()).map((r) => [r.title, r.go_to, r.starred])).toEqual([['Fish tacos', false, false], ['Lentil soup', true, false], ['Pad thai', false, false]]);
  expect((await a.listRecipes()).map((r) => [r.title, r.go_to, r.starred])).toEqual([['Fish tacos', false, true], ['Lentil soup', true, false], ['Pad thai', false, false]]);
  expect((await b.getRecipe(tacos)).starred).toBe(false);
  expect((await a.getRecipe(tacos)).starred).toBe(true);

  // The filter keeps either kind of star; going-to only is what the connector reads.
  expect((await a.listRecipes({ starred: true })).map((r) => r.title)).toEqual(['Fish tacos', 'Lentil soup']);
  expect((await b.listRecipes({ starred: true })).map((r) => r.title)).toEqual(['Lentil soup']);
  expect((await a.listRecipes({ goTo: true })).map((r) => r.title)).toEqual(['Lentil soup']);

  // Editing a recipe keeps its stars; taking one off works.
  await a.updateRecipe(soup, { title: 'Lentil soup', ingredients_text: '1 cup lentils' });
  expect((await a.getRecipe(soup)).go_to).toBe(true);
  expect((await a.setStar(soup, 'household', false)).go_to).toBe(false);
  expect((await a.setStar(tacos, 'mine', false)).starred).toBe(false);
  await expect(a.setStar(99999, 'mine', true)).rejects.toEqual(problem(404));
});

it('suggestions put the household go-tos first, then your own stars, and only when asked', async () => {
  const a = kitchen(db, ana, clock);
  const ids: Record<string, number> = {};
  for (const title of ['Apple crumble', 'Burritos', 'Chili', 'Dal']) ids[title] = (await a.createRecipe({ title })).id;
  await a.setStar(ids['Dal']!, 'household', true);
  await a.setStar(ids['Chili']!, 'mine', true);
  const out = await a.suggestMeals(3);
  expect(out.map((r) => [r.title, r.star])).toEqual([['Dal', 'household'], ['Chili', 'mine'], ['Apple crumble', null]]);
  await expect(a.suggestMeals(0)).rejects.toEqual(problem(400));
});

it('the connector says which recipes are household go-tos, and never shows personal stars', async () => {
  const a = kitchen(db, ana, clock);
  const soup = (await a.createRecipe({ title: 'Lentil soup', ingredients_text: '1 cup lentils' })).id;
  const tacos = (await a.createRecipe({ title: 'Fish tacos' })).id;
  await a.setStar(soup, 'household', true);
  await a.setStar(tacos, 'mine', true);
  const made = await db.run("INSERT INTO ai_connections (owner_id, client_id, app_name, name, sections, may_add, access_hash, refresh_hash, created_at) VALUES (?, 'c', 'c', 'Claude', 'kitchen', 0, 'h', 'r', '2046-03-01T10:00:00+00:00')", [ana]);
  const live: Live = { id: made.lastId, owner: ana, name: 'Claude', sections: ['kitchen'], may_add: false, may_change_pantry: false, may_tidy_groceries: false, may_trash_pantry: true };
  const all = JSON.parse(await callTool(db, clock, live, 'find_recipes', {}));
  expect(all.recipes.map((r: { title: string; household_go_to?: boolean }) => [r.title, r.household_go_to ?? false])).toEqual([['Fish tacos', false], ['Lentil soup', true]]);
  const only = JSON.parse(await callTool(db, clock, live, 'find_recipes', { go_to_only: true }));
  expect(only.recipes.map((r: { title: string }) => r.title)).toEqual(['Lentil soup']);
  expect(JSON.stringify(all)).not.toContain('"mine"');
});

it('everything is on at first, and only a person in charge changes it', async () => {
  expect(await featuresOff(db)).toEqual([]);
  expect((await features(db, bob).list()).every((f) => f.on)).toBe(true);
  await expect(features(db, bob).save(['pantry'])).rejects.toEqual(problem(403));
  await expect(features(db, ana).save(['nonsense'])).rejects.toEqual(problem(400));
  const saved = await features(db, ana).save(['pantry', 'manual']);
  expect(saved.filter((f) => !f.on).map((f) => f.label)).toEqual(['Pantry', 'House Manual']);
  // Everyone in the household reads the same answer, and the profile says who may change it.
  expect((await life(db, bob).getProfile()).features.filter((f) => !f.on).map((f) => f.key)).toEqual(['pantry', 'manual']);
  expect([await mayChangeFeatures(db, ana), await mayChangeFeatures(db, bob)]).toEqual([true, false]);
  expect((await features(db, ana).save([])).every((f) => f.on)).toBe(true);
});

it('a part that is off is out of Home and search, and turning it on brings it back with its data', async () => {
  const a = kitchen(db, ana, clock);
  await a.createRecipe({ title: 'Lentil soup' });
  await a.savePantry({ name: 'lentils', quantity: 2, unit: 'lb' });
  const cards = async () => (await home(db, ana, clock).summary()).cards;
  const found = async (words: string) => (await search(db, ana, words)).map((r) => r.kind);
  expect(await cards()).toEqual(expect.arrayContaining(['kitchen', 'pantry', 'things', 'days']));
  expect(await found('lentil')).toEqual(expect.arrayContaining(['recipe', 'pantry']));

  await features(db, ana).save(['pantry', 'things', 'calendar']);
  const shown = await cards();
  expect(shown).not.toContain('pantry');
  expect(shown).not.toContain('things');
  expect(shown).not.toContain('days');
  expect(shown).toContain('kitchen');
  expect(await found('lentil')).toEqual(['recipe']);

  // Meals off hides the recipes from search and the Cooking card, with the pantry still on.
  await features(db, ana).save(['meals']);
  expect(await cards()).not.toContain('kitchen');
  expect(await found('lentil')).toEqual(['pantry']);

  // Nothing was deleted.
  await features(db, ana).save([]);
  expect(await cards()).toEqual(expect.arrayContaining(['kitchen', 'pantry', 'things', 'days']));
  expect(await found('lentil')).toEqual(expect.arrayContaining(['recipe', 'pantry']));
  expect((await a.listRecipes()).length).toBe(1);
  expect((await a.listPantry()).items.length).toBe(1);
});

it('meals, groceries and the week work with the pantry off and an empty pantry', async () => {
  await features(db, ana).save(['pantry']);
  const a = kitchen(db, ana, clock);
  const soup = (await a.createRecipe({ title: 'Lentil soup', servings: 4, ingredients_text: '1 cup lentils\n2 carrots' })).id;
  await a.addPlan({ day: '2046-03-06', meal: 'dinner', recipe_id: soup });
  expect((await a.listPlan('2046-03-06', 1)).map((m) => m.recipe_title)).toEqual(['Lentil soup']);
  await a.addGrocery({ label: '2 lb chicken thighs' });
  expect((await a.listGrocery()).length).toBeGreaterThan(0);
  const summary = await home(db, ana, clock).summary();
  expect(summary.cards).not.toContain('pantry');
  expect(summary.kitchen.use_up).toBeNull();
  expect(summary.kitchen.to_buy).toBeGreaterThan(0);
});

it('the start saves the parts ticked, and turns off the first steps for a part that is off', async () => {
  const s = start(db, ana, clock);
  const state = await s.interests({ wants: ['meals', 'things', 'calendar'], hobbies: [], features: ['meals', 'calendar'] });
  expect(state.answers.features).toEqual(['meals', 'calendar']);
  expect(state.answers.wants).toEqual(['meals', 'calendar']);
  expect(await featuresOff(db)).toEqual(['things', 'pantry', 'manual']);
  // Someone who is not in charge answering the start changes nothing for the household.
  await features(db, ana).save([]);
  await start(db, bob, clock).interests({ wants: ['meals'], hobbies: [], features: ['meals'] });
  expect(await featuresOff(db)).toEqual([]);
  await expect(s.interests({ wants: [], hobbies: [], features: ['nonsense'] })).rejects.toEqual(problem(400));
});
