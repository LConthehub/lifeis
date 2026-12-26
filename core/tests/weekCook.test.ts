/** "Cook this meal" on The week: every meal opens cooking mode, with a recipe or without. */
import { expect, it } from 'vitest';

type Start = { recipeId?: number; title?: string; note?: string; servings: number | null; mealPlanId: number };
type Way = { mealToCook: (day: unknown[], meal: unknown) => Start[] };
// A plain page file with no types of its own.
const PAGE = '../../frontend/src/weekCook.js';
const load = async () => (await import(PAGE)) as Way;

const meal = (id: number, more: object) => ({ id, meal: 'dinner', meal_name_id: null, any_time: false, recipe_id: null, title: null, note: null, servings: null, cooked_on: null, ...more });

it('a meal with no recipe opens by its name and note', async () => {
  const { mealToCook } = await load();
  const wraps = meal(1, { meal: 'lunch', title: 'Wraps and chips', note: 'Use the open bag' });
  expect(mealToCook([wraps], wraps)).toEqual([{ title: 'Wraps and chips', note: 'Use the open bag', servings: null, mealPlanId: 1 }]);
});

it('the meal that was tapped comes first, then the other recipes of the same meal still to cook', async () => {
  const { mealToCook } = await load();
  const stew = meal(1, { recipe_id: 11, servings: 4 });
  const soup = meal(2, { recipe_id: 12 });
  const bread = meal(3, { title: 'Bread' });
  const cooked = meal(4, { recipe_id: 13, cooked_on: '2046-03-05' });
  const lunch = meal(5, { meal: 'lunch', recipe_id: 14 });
  const day = [stew, soup, bread, cooked, lunch];
  expect(mealToCook(day, soup)).toEqual([{ recipeId: 12, servings: null, mealPlanId: 2 }, { recipeId: 11, servings: 4, mealPlanId: 1 }]);
  expect(mealToCook(day, bread).map((s) => s.mealPlanId)).toEqual([3, 1, 2]);
});

it('a dinner does not open a cake planned for any time, which is stored as a dinner', async () => {
  const { mealToCook } = await load();
  const tacos = meal(1, { title: 'Tacos' });
  const cake = meal(2, { recipe_id: 11, any_time: true });
  const cookies = meal(3, { recipe_id: 12, any_time: true });
  expect(mealToCook([tacos, cake, cookies], tacos).map((s) => s.mealPlanId)).toEqual([1]);
  expect(mealToCook([tacos, cake, cookies], cake).map((s) => s.mealPlanId)).toEqual([2]);
});

it('a meal under a name of your own keeps to that name, and one recipe planned twice opens once', async () => {
  const { mealToCook } = await load();
  const dinner = meal(1, { recipe_id: 11 });
  const again = meal(2, { recipe_id: 11 });
  const prep = meal(3, { recipe_id: 12, meal_name_id: 7 });
  expect(mealToCook([dinner, again, prep], dinner).map((s) => s.mealPlanId)).toEqual([1]);
  expect(mealToCook([dinner, again, prep], prep).map((s) => s.mealPlanId)).toEqual([3]);
});
