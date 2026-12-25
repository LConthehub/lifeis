/**
 * What "Cook this meal" opens for one planned meal of The week. Plain, so it can be tested alone.
 *
 * The meal that was tapped comes first. With it come the other recipes planned for the same meal of that day (a dinner of
 * two dishes opens as two tabs). A meal for any time stands alone: it only shares the "dinner" it is stored under. A meal
 * with no recipe opens too, by its name and note.
 *
 * Answers what cooking mode starts with: { recipeId, servings, mealPlanId } for a recipe, { title, note, servings,
 * mealPlanId } for a meal with none.
 */
const sameMeal = (a, b) => !a.any_time && !b.any_time && a.meal === b.meal && (a.meal_name_id ?? null) === (b.meal_name_id ?? null);
const start = (m) => ({ ...(m.recipe_id ? { recipeId: m.recipe_id } : { title: m.title ?? '', note: m.note ?? '' }), servings: m.servings ?? null, mealPlanId: m.id });

export function mealToCook(day, meal) {
  const others = day.filter((x) => x.id !== meal.id && x.recipe_id && x.recipe_id !== meal.recipe_id && !x.cooked_on && sameMeal(x, meal));
  return [meal, ...others].map(start);
}
