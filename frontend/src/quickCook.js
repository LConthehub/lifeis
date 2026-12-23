/**
 * What the Cook button opens, from GET /api/home/quick and the hour where the person is. Plain, so it can be tested alone.
 *
 * The dish being cooked now comes first. Else the next meal planned today that is not cooked yet: breakfast until 11,
 * lunch until 4 in the afternoon, then dinner. A meal whose time has passed is not opened by surprise. Then a snack or a
 * meal for any time. An empty list means there is nothing to open, and the page shows the recipes.
 *
 * Answers what cooking mode starts with: [{ recipeId, servings, mealPlanId }], every dish of that meal.
 */
const ORDER = ['breakfast', 'lunch', 'dinner'];

export function dishesToCook(quick, hour) {
  const start = (d) => ({ recipeId: d.recipe_id, servings: d.servings ?? null, mealPlanId: d.meal_plan_id ?? null });
  if (quick.cooking) return [start(quick.cooking)];
  const meals = quick.meals ?? [];
  const from = hour < 11 ? 0 : hour < 16 ? 1 : 2;
  for (const meal of ORDER.slice(from)) {
    const dishes = meals.filter((m) => m.meal === meal && !m.any_time);
    if (dishes.length > 0) return dishes.map(start);
  }
  const loose = meals.find((m) => m.any_time || m.meal === 'snack');
  return loose ? [start(loose)] : [];
}
