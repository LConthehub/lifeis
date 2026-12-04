/**
 * Cooking mode: what each step uses (matched by plain words, only when clear), a person's fix for a step,
 * a person's place in a dish, and the note for next time.
 */
import { beforeEach, expect, it } from 'vitest';
import { cookingMode } from '../src/cookingMode.ts';
import type { Db } from '../src/db.ts';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let now = new Date('2046-03-05T12:00:00Z');
const clock = () => now;

async function person(name: string, kind: 'adult' | 'kid' = 'adult'): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES (?, 'x', ?, 'now')", [name, kind])).lastId;
}

let ana: number;
let ben: number;

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = await person('ana');
  ben = await person('ben');
  now = new Date('2046-03-05T12:00:00Z');
});

const recipe = (owner: number, body: { title: string; ingredients_text: string; steps_text: string; servings?: number }) =>
  kitchen(db, owner, clock).createRecipe({ servings: 4, ...body });

const usesOf = async (owner: number, id: number, servings?: number) =>
  (await cookingMode(db, owner, clock).stepAmounts(id, servings)).steps.map((s) => s.uses.map((u) => u.text));

it('shows the full recipe amount for an ingredient a step names clearly, worded for reading', async () => {
  const r = await recipe(ana, {
    title: 'Pasta',
    ingredients_text: '4 tbsp butter\n2 cloves garlic\n1 lb spaghetti\nSalt to taste',
    steps_text: 'Melt the butter in a pan.\n\nAdd the garlic and cook one minute.\n\nBoil the spaghetti, then salt the water.\n\nServe.',
  });
  expect(await usesOf(ana, r.id)).toEqual([
    ['Butter: 4 tbsp in the recipe'],
    ['Garlic: 2 cloves in the recipe'],
    ['Spaghetti: 1 lb in the recipe', 'Salt: to taste in the recipe'],
    [],
  ]);
});

it('scales the amount for the servings asked, and leaves the recipe as it is', async () => {
  const r = await recipe(ana, { title: 'Pasta', servings: 4, ingredients_text: '4 tbsp butter\n2 cloves garlic', steps_text: 'Melt the butter.\n\nAdd the garlic.' });
  expect(await usesOf(ana, r.id, 8)).toEqual([['Butter: 8 tbsp in the recipe'], ['Garlic: 4 cloves in the recipe']]);
  expect(await usesOf(ana, r.id, 2)).toEqual([['Butter: 2 tbsp in the recipe'], ['Garlic: 1 clove in the recipe']]);
  expect((await kitchen(db, ana, clock).getRecipe(r.id)).ingredients[0]!.text).toBe('4 tbsp butter');
  await expect(cookingMode(db, ana, clock).stepAmounts(r.id, 0)).rejects.toThrow(/above 0/);
});

it('matches plural and singular, and a two-word name, and the last word of a longer name when it is the only one', async () => {
  const r = await recipe(ana, {
    title: 'Sauce',
    ingredients_text: '3 tomatoes\n2 tbsp olive oil\n1 cup unsalted butter\n1 tsp black pepper',
    steps_text: 'Chop the tomato.\n\nHeat the olive oil.\n\nAdd the oil to the butter.\n\nSeason with pepper.',
  });
  expect(await usesOf(ana, r.id)).toEqual([
    ['Tomatoes: 3 in the recipe'],
    ['Olive oil: 2 tbsp in the recipe'],
    ['Olive oil: 2 tbsp in the recipe', 'Unsalted butter: 1 cup in the recipe'],
    ['Black pepper: 1 tsp in the recipe'],
  ]);
});

it('shows none when the match is not clear: an ingredient listed twice, or a short name that could be two', async () => {
  const r = await recipe(ana, {
    title: 'Cake',
    ingredients_text: '# Cake\n100 g butter\n# Icing\n50 g butter\n2 tbsp olive oil\n1 tbsp sesame oil\n2 eggs',
    steps_text: 'Cream the butter.\n\nWarm the oil.\n\nHeat the sesame oil.\n\nBeat the egg.',
  });
  expect(await usesOf(ana, r.id)).toEqual([
    [], // butter twice
    [], // "oil" could be olive oil or sesame oil
    ['Sesame oil: 1 tbsp in the recipe'], // the whole name is there, and olive oil is not taken for it
    ['Eggs: 2 in the recipe'],
  ]);
});

it('skips headings in the steps and in the ingredients', async () => {
  const r = await recipe(ana, {
    title: 'Two parts',
    ingredients_text: '# Butter sauce\n2 tbsp butter',
    steps_text: '# Melt the butter\nMelt the butter.',
  });
  const steps = (await cookingMode(db, ana, clock).stepAmounts(r.id)).steps;
  expect(steps.map((s) => [s.is_heading, s.uses.map((u) => u.name)])).toEqual([[true, []], [false, ['Butter']]]);
});

it('uses the recipe amount without a number as written, and says "some" when there is no word either', async () => {
  const r = await recipe(ana, { title: 'Soup', ingredients_text: 'Salt to taste\nParsley', steps_text: 'Add salt.\n\nAdd parsley.' });
  expect(await usesOf(ana, r.id)).toEqual([['Salt: to taste in the recipe'], ['Parsley: some in the recipe']]);
});

it('uses a fix in place of the matching, until it is cleared, and a fix stops applying when the step is reworded', async () => {
  const r = await recipe(ana, { title: 'Pasta', ingredients_text: '4 tbsp butter\n2 cloves garlic', steps_text: 'Melt the butter.\n\nAdd the garlic.' });
  const tool = cookingMode(db, ana, clock);
  const fixed = await tool.fixStep(r.id, 0, [{ name: 'Butter', amount: 'half of it' }, { name: 'Garlic' }]);
  expect(fixed).toMatchObject({ fixed: true, position: 0 });
  expect(fixed.uses.map((u) => [u.text, u.from, u.line])).toEqual([['Butter: half of it', 'fix', 0], ['Garlic', 'fix', 1]]);
  expect(await usesOf(ana, r.id, 8)).toEqual([['Butter: half of it', 'Garlic'], ['Garlic: 4 cloves in the recipe']]); // a fix is not scaled
  // A fix can say a step uses nothing.
  await tool.fixStep(r.id, 1, []);
  expect((await usesOf(ana, r.id))[1]).toEqual([]);
  // Cleared, the matching is back.
  expect((await tool.clearFix(r.id, 0)).uses.map((u) => u.text)).toEqual(['Butter: 4 tbsp in the recipe']);
  await tool.clearFix(r.id, 0); // clearing twice is fine
  // Fixed again. The same words with other capitals and spacing still find the fix; reworded, the fix no longer applies.
  await tool.fixStep(r.id, 0, [{ name: 'Garlic', amount: '1 clove' }]);
  const edit = (steps: string) => kitchen(db, ana, clock).updateRecipe(r.id, { title: 'Pasta', ingredients_text: '4 tbsp butter\n2 cloves garlic', steps_text: steps });
  await edit('melt the  BUTTER.\n\nAdd the garlic.');
  expect((await usesOf(ana, r.id))[0]).toEqual(['Garlic: 1 clove']);
  await edit('Melt the butter slowly.\n\nAdd the garlic.');
  expect((await usesOf(ana, r.id))[0]).toEqual(['Butter: 4 tbsp in the recipe']);
});


it('refuses a fix for a heading, a step that is not there, or too much', async () => {
  const r = await recipe(ana, { title: 'Pasta', ingredients_text: '1 egg', steps_text: '# Start\nCrack the egg.' });
  const tool = cookingMode(db, ana, clock);
  await expect(tool.fixStep(r.id, 0, [])).rejects.toThrow(/heading/);
  await expect(tool.fixStep(r.id, 9, [])).rejects.toThrow(/isn't in the recipe/);
  await expect(tool.fixStep(r.id, 1, [{ name: '  ' }])).rejects.toThrow(/which ingredient/);
  await expect(tool.fixStep(r.id, 1, Array.from({ length: 21 }, (_, i) => ({ name: `a${i}` })))).rejects.toThrow(/20 ingredients/);
});

it('keeps a place for one person only: save, read, list, change, and clear', async () => {
  const pasta = await recipe(ana, { title: 'Pasta', ingredients_text: '1 egg\n2 cups flour', steps_text: '# Dough\nMix.\n\nRest.\n\nRoll.' });
  const soup = await recipe(ana, { title: 'Soup', ingredients_text: '1 onion', steps_text: 'Chop.\n\nSimmer.' });
  const week = await kitchen(db, ana, clock).addPlan({ day: '2046-03-05', meal: 'dinner', recipe_id: pasta.id });
  const tool = cookingMode(db, ana, clock);
  expect(await tool.getPlace(pasta.id)).toBeNull();
  const first = await tool.savePlace(pasta.id, {
    step: 2, servings: 6, checked_ingredients: [1, 0, 1], checked_steps: [1], meal_plan_id: week.id, updated_at: '2046-03-05T12:00:00Z',
  });
  expect(first.saved).toBe(true);
  expect(first.place).toEqual({
    recipe_id: pasta.id, title: 'Pasta', step: 2, position: 2, total: 3, servings: 6, checked_ingredients: [0, 1], checked_steps: [1],
    meal_plan_id: week.id, updated_at: '2046-03-05T12:00:00.000Z',
  });
  await tool.savePlace(soup.id, { step: 0, updated_at: '2046-03-05T12:05:00Z' });
  const listed = await tool.listPlaces();
  expect(listed.map((p) => [p.title, `${p.position} of ${p.total}`])).toEqual([['Soup', '1 of 2'], ['Pasta', '2 of 3']]);
  // The whole place is replaced by each save, and the same save twice changes nothing more.
  const again = { step: 3, servings: null, checked_ingredients: [], checked_steps: [1, 2], updated_at: '2046-03-05T12:10:00Z' };
  await tool.savePlace(pasta.id, again);
  await tool.savePlace(pasta.id, again);
  expect(await tool.getPlace(pasta.id)).toMatchObject({ step: 3, position: 3, servings: null, checked_ingredients: [], checked_steps: [1, 2], meal_plan_id: null });
  expect((await tool.listPlaces()).length).toBe(2);
  // Done with one dish leaves the other.
  await tool.clearPlace(pasta.id);
  await tool.clearPlace(pasta.id);
  expect((await tool.listPlaces()).map((p) => p.title)).toEqual(['Soup']);
});

it('does not let an older save replace a newer one', async () => {
  const r = await recipe(ana, { title: 'Pasta', ingredients_text: '1 egg', steps_text: 'One.\n\nTwo.\n\nThree.' });
  const tool = cookingMode(db, ana, clock);
  await tool.savePlace(r.id, { step: 2, updated_at: '2046-03-05T12:00:30Z' });
  const late = await tool.savePlace(r.id, { step: 0, checked_steps: [0], updated_at: '2046-03-05T12:00:10Z' });
  expect(late.saved).toBe(false);
  expect(late.place).toMatchObject({ step: 2, checked_steps: [] });
  expect(await tool.getPlace(r.id)).toMatchObject({ step: 2 });
  // The same time is the same save sent again, and a later time wins.
  expect((await tool.savePlace(r.id, { step: 1, updated_at: '2046-03-05T12:00:30Z' })).saved).toBe(true);
  expect((await tool.savePlace(r.id, { step: 0, updated_at: '2046-03-05T12:01:00Z' })).saved).toBe(true);
  // A time far ahead of this clock (a phone with the wrong date) cannot block every save after it.
  await tool.savePlace(r.id, { step: 2, updated_at: '2099-01-01T00:00:00Z' });
  now = new Date('2046-03-05T12:10:00Z');
  expect((await tool.savePlace(r.id, { step: 1, updated_at: '2046-03-05T12:10:00Z' })).saved).toBe(true);
});

it('checks what a place is saved with', async () => {
  const r = await recipe(ana, { title: 'Pasta', ingredients_text: '1 egg', steps_text: 'One.' });
  const tool = cookingMode(db, ana, clock);
  await expect(tool.savePlace(r.id, { updated_at: 'tomorrow-ish' })).rejects.toThrow(/when this was saved/);
  await expect(tool.savePlace(r.id, { step: -1, updated_at: '2046-03-05T12:00:00Z' })).rejects.toThrow(/step/);
  await expect(tool.savePlace(r.id, { servings: 0, updated_at: '2046-03-05T12:00:00Z' })).rejects.toThrow(/above 0/);
  await expect(tool.savePlace(r.id, { checked_steps: [1.5], updated_at: '2046-03-05T12:00:00Z' })).rejects.toThrow(/list of places/);
  await expect(tool.savePlace(r.id + 99, { updated_at: '2046-03-05T12:00:00Z' })).rejects.toThrow(/isn't here/);
  // A meal that is not there is left off, not an error (a queued save may arrive after it was removed).
  expect((await tool.savePlace(r.id, { meal_plan_id: 9999, updated_at: '2046-03-05T12:00:00Z' })).place.meal_plan_id).toBeNull();
});

it('keeps each person\'s place their own, even in the same recipe', async () => {
  const r = await recipe(ana, { title: 'Pasta', ingredients_text: '1 egg', steps_text: 'One.\n\nTwo.' });
  const hers = cookingMode(db, ana, clock);
  const his = cookingMode(db, ben, clock);
  await hers.savePlace(r.id, { step: 1, checked_steps: [0], updated_at: '2046-03-05T12:00:00Z' });
  // Another adult sees the recipe (the household shares recipes) but not the place.
  expect(await his.getPlace(r.id)).toBeNull();
  expect(await his.listPlaces()).toEqual([]);
  await his.savePlace(r.id, { step: 0, updated_at: '2046-03-05T11:00:00Z' });
  expect(await hers.getPlace(r.id)).toMatchObject({ step: 1, checked_steps: [0] });
  expect(await his.getPlace(r.id)).toMatchObject({ step: 0 });
  // Clearing his place leaves hers.
  await his.clearPlace(r.id);
  expect((await hers.listPlaces()).length).toBe(1);
});

it('a person with no way to see a recipe cannot read it, keep a place in it or add a note', async () => {
  const r = await recipe(ana, { title: 'Secret', ingredients_text: '1 egg', steps_text: 'One.' });
  const kid = await person('kid', 'kid'); // a kid sign-in no adult made sees only its own
  const tool = cookingMode(db, kid, clock);
  await expect(tool.stepAmounts(r.id)).rejects.toThrow(/isn't here/);
  await expect(tool.savePlace(r.id, { updated_at: '2046-03-05T12:00:00Z' })).rejects.toThrow(/isn't here/);
  await expect(tool.fixStep(r.id, 0, [])).rejects.toThrow(/isn't here/);
  await expect(tool.addNote(r.id, 'More salt')).rejects.toThrow(/isn't here/);
  expect(await tool.getPlace(r.id)).toBeNull();
});

it('forgets a place when its recipe is deleted', async () => {
  const r = await recipe(ana, { title: 'Pasta', ingredients_text: '1 egg', steps_text: 'One.' });
  const tool = cookingMode(db, ana, clock);
  await tool.savePlace(r.id, { updated_at: '2046-03-05T12:00:00Z' });
  await kitchen(db, ana, clock).deleteRecipe(r.id);
  expect(await tool.listPlaces()).toEqual([]);
  expect(await db.all('SELECT * FROM cooking_places')).toEqual([]);
});

it('done cooking forgets that dish and can add a note for next time to the recipe notes', async () => {
  const r = await recipe(ana, { title: 'Pasta', ingredients_text: '1 egg', steps_text: 'One.' });
  const other = await recipe(ana, { title: 'Soup', ingredients_text: '1 egg', steps_text: 'One.' });
  const tool = cookingMode(db, ana, clock);
  await tool.savePlace(r.id, { updated_at: '2046-03-05T12:00:00Z' });
  await tool.savePlace(other.id, { updated_at: '2046-03-05T12:00:00Z' });
  expect(await tool.finish(r.id, '  Use less salt.  ')).toEqual({ done: true, note_added: true });
  expect((await kitchen(db, ana, clock).getRecipe(r.id)).notes).toBe('2046-03-05: Use less salt.');
  await tool.addNote(r.id, 'Double the garlic.');
  expect((await kitchen(db, ana, clock).getRecipe(r.id)).notes).toBe('2046-03-05: Use less salt.\n\n2046-03-05: Double the garlic.');
  expect((await tool.listPlaces()).map((p) => p.title)).toEqual(['Soup']);
  // Without a note, nothing is added; and finishing a dish with no place is fine.
  expect(await tool.finish(other.id)).toEqual({ done: true, note_added: false });
  expect(await tool.finish(other.id, '   ')).toEqual({ done: true, note_added: false });
  expect((await kitchen(db, ana, clock).getRecipe(other.id)).notes).toBeNull();
  await expect(tool.addNote(r.id, '')).rejects.toThrow(/Write the note/);
});

it('marking a meal cooked still works as before', async () => {
  const r = await recipe(ana, { title: 'Pasta', ingredients_text: '1 egg', steps_text: 'One.' });
  const k = kitchen(db, ana, clock);
  const meal = await k.addPlan({ day: '2046-03-05', meal: 'dinner', recipe_id: r.id });
  await cookingMode(db, ana, clock).savePlace(r.id, { meal_plan_id: meal.id, updated_at: '2046-03-05T12:00:00Z' });
  expect(await k.cooked(meal.id)).toEqual({ cooked: true, check_by_hand: [] });
  // Taking the meal off the week leaves the place, without the meal.
  await k.deletePlan(meal.id);
  expect(await cookingMode(db, ana, clock).getPlace(r.id)).toMatchObject({ meal_plan_id: null });
});
