/** Places where food is put in and taken out: a fridge, freezer, cupboard or shelf, or any place with food already in it. */
const FOOD_PLACE = /fridge|freezer|pantry|cupboard|cabinet|larder|kitchen/i;
/** Places that hold supplies (soap, paper towels, batteries) rather than food. */
const SUPPLY_PLACE = /closet|garage|laundry|bath|supply|supplies|storage|cleaning|linen|utility/i;

/** Should this place offer Putting in and Taking out? `under` is the place and everything inside it. */
export function offersInOut(place, food, under) {
  if (!place) return false;
  if (FOOD_PLACE.test(place.path || place.name || '') || SUPPLY_PLACE.test(place.path || place.name || '')) return true;
  return food.some((f) => (f.batches || []).some((b) => b.place_id !== null && under.has(b.place_id)));
}

/** A name for a spot inside the place: its path without the place's own path in front. */
export function spotName(place, spot) {
  return spot.id === place.id ? place.name : spot.path.startsWith(`${place.path} › `) ? spot.path.slice(place.path.length + 3) : spot.path;
}

/** What is left of a food after taking `taken` from a batch of it: the food's whole amount, or null when that isn't known. */
export function leftOver(item, taken) {
  return item.quantity === null ? null : Math.max(0, Math.round((item.quantity - taken) * 10000) / 10000);
}
