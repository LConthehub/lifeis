import { plural, t } from './lang.js';

/**
 * What is kept in each place, counting everything inside it: pantry food and things. `places` is the list the server
 * gives (each with its parent and the number of things in it), `food` the pantry's items.
 */
export function placeCounts(places, food) {
  const byId = new Map(places.map((p) => [p.id, p]));
  const counts = new Map(places.map((p) => [p.id, { food: 0, things: 0 }]));
  const add = (id, key, n) => {
    for (let at = byId.get(id), steps = 0; at && steps < 20; steps += 1, at = at.parent_id === null ? undefined : byId.get(at.parent_id)) counts.get(at.id)[key] += n;
  };
  for (const p of places) if (p.items > 0) add(p.id, 'things', p.items);
  for (const f of food) if (f.place_id !== null && byId.has(f.place_id)) add(f.place_id, 'food', 1);
  return counts;
}

/** "23 food, 2 things": only what is there, or an empty string. */
export function countWords({ food, things }) {
  return [food > 0 ? t('{n} food', { n: food }) : '', things > 0 ? plural(things, '{n} thing', '{n} things') : ''].filter(Boolean).join(', ');
}

/** Every place inside this one, and the place itself. */
export function withInside(places, id) {
  const under = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of places) if (p.parent_id !== null && under.has(p.parent_id) && !under.has(p.id)) { under.add(p.id); grew = true; }
  }
  return under;
}
