/**
 * Bringing in text pasted out of MealBoard's emails and messages: the mail around it taken off, several emails told
 * apart, recipes and grocery lists read the usual way, categories as tags. Every name and food here is made up.
 */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { kitchen, type Kitchen } from '../src/kitchen.ts';
import { readMealBoardPaste } from '../src/mealBoardPaste.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let k: Kitchen;
const clock = Object.assign(() => new Date(2046, 2, 5, 10, 0, 0), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  const owner = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('owner', 'x', 'adult', 'now')")).lastId;
  k = kitchen(db, owner, clock);
});

const CHILI_EMAIL = `From: Someone <someone@example.org>
Date: March 1, 2046 at 6:02 PM
Subject: Fwd: Recipe: Bean Chili
To: someone@example.org

Bean Chili
Serves 6
Category: Dinner, Slow cooker; dinner

Ingredients
1 onion, diced
2 cans beans
1 tsp cumin

Directions
Soften the onion.

Add the beans and cumin and simmer.

Sent from MealBoard. Get MealBoard on the App Store.

Sent from my iPhone`;

const LIST_TEXT = `MealBoard Shopping List

Produce:
- 2 apples
- carrots
Dairy:
[ ] milk, eggs, butter`;

it('takes the mail off a recipe and reads it the usual way, with its categories as tags', () => {
  const read = readMealBoardPaste(CHILI_EMAIL);
  expect(read.groceries).toEqual([]);
  expect(read.recipes).toHaveLength(1);
  const [chili] = read.recipes;
  expect(chili).toMatchObject({ title: 'Bean Chili', servings: 6, tags: ['Dinner', 'Slow cooker'] });
  expect(chili!.ingredients_text).toBe('1 onion, diced\n2 cans beans\n1 tsp cumin');
  expect(chili!.steps_text).toContain('Add the beans and cumin and simmer.');
  // Nothing from the mail or the app's lines is kept, in the recipe or its original.
  for (const word of ['From:', 'Subject', 'MealBoard', 'iPhone', 'Category']) expect(chili!.original_text).not.toContain(word);
});

it('reads a pasted grocery list, with its title and headings left out', () => {
  expect(readMealBoardPaste(LIST_TEXT)).toEqual({ recipes: [], groceries: ['2 apples', 'carrots', 'milk', 'eggs', 'butter'], skipped: 0 });
  // A list with no title is still a list: short lines, none of them a sentence.
  expect(readMealBoardPaste('apples\n2 lb chicken thighs\nrice').groceries).toEqual(['apples', '2 lb chicken thighs', 'rice']);
});

it('tells several pasted emails apart by their Subject lines, a forwarded one included', () => {
  const both = `${CHILI_EMAIL}\n\n> Subject: Shopping List\n> \n> - rice\n> - 1 lb lentils\n\n---------- Forwarded message ---------\nFrom: x@example.org\nSubject: Oat Bars\n\nIngredients\n2 cups oats\n1 cup honey\nMethod\nMix and bake for 20 minutes.`;
  const read = readMealBoardPaste(both);
  expect(read.recipes.map((r) => r.title)).toEqual(['Bean Chili', 'Oat Bars']); // the second starts at its headings, so its name is the subject
  expect(read.groceries).toEqual(['rice', '1 lb lentils']);
});

it('refuses nothing to read, too much, and text with no recipe or list in it', () => {
  expect(() => readMealBoardPaste('   ')).toThrow(problem(400));
  expect(() => readMealBoardPaste('x'.repeat(500_001))).toThrow(problem(400));
  expect(() => readMealBoardPaste('From: a@example.org\nSent from my iPhone')).toThrow(problem(400));
});

it('looks over first and keeps nothing, then brings in all but what was left out, and the same paste again adds nothing', async () => {
  const pasted = `${CHILI_EMAIL}\n\nSubject: Toast\n\nToast\nIngredients\n1 slice bread\nSteps\nToast it.\n\nSubject: Shopping List\n- bread\n- 2 apples`;
  const look = await k.lookOverMealBoardPaste(pasted);
  expect(look.recipes).toEqual([
    { title: 'Bean Chili', tags: ['Dinner', 'Slow cooker'], ingredients: 3, already: false, why: null },
    { title: 'Toast', tags: [], ingredients: 1, already: false, why: null },
  ]);
  expect(look.groceries.map((g) => [g.label, g.already])).toEqual([['bread', false], ['apples', false]]);
  expect(await k.listRecipes()).toEqual([]); // looking keeps nothing
  expect(await k.bringInMealBoardPaste(pasted, [1])).toEqual({ added: 1, already: 0, left_out: 1, failed: [] });
  const kept = await k.listRecipes();
  expect(kept.map((r) => [r.title, r.tags])).toEqual([['Bean Chili', ['dinner', 'slow cooker']]]); // tags are kept the way Life Is keeps every tag
  expect((await k.lookOverMealBoardPaste(pasted)).recipes.map((r) => r.already)).toEqual([true, false]);
  expect(await k.bringInMealBoardPaste(pasted)).toEqual({ added: 1, already: 1, left_out: 0, failed: [] });
  expect(await k.bringInMealBoardPaste(pasted)).toEqual({ added: 0, already: 2, left_out: 0, failed: [] });
});
