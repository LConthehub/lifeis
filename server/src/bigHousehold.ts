/**
 * A big made-up household that visitors never see: about 1,500 titles, 400 recipes and five years of records. Walk-throughs
 * run against it (e2e/specs/big-household.mjs) to catch pages that are slow or break when a household has kept a lot.
 *
 * Started only with DEMO_MODE=1 and DEMO_BIG=1 (see demo.ts); a plain demo never builds it. Like the demo it is worked out
 * from today and a fixed seed, so the same day always gives the same household. Every name is made up; money is whole cents.
 */
import {
  budget, calendar, checkups, displayName, garden, inventory, jottings, kitchen, life, media, mediaLists, money, pets, plans, projects, routines, upkeep, type Db,
} from '../../core/src/index.ts';
import { AREAS } from '../../core/src/life.ts';
import { addDays } from '../../core/src/small.ts';
import { seeded } from './demoYear.ts';
import { insertMany } from './demoYearHome.ts';

const ADJECTIVES = ['Quiet', 'Golden', 'Last', 'Hidden', 'Paper', 'Silver', 'Long', 'Open', 'Little', 'Broken', 'Second', 'Distant', 'Narrow', 'Bright', 'Slow', 'Early', 'Green', 'Salt', 'Iron', 'Hollow', 'Wild', 'Crooked', 'Plain', 'Borrowed', 'Final', 'Faded', 'Northern', 'Empty', 'Gentle', 'Sudden', 'Old', 'Round', 'Dry', 'Tall', 'Narrow', 'Painted', 'Secret', 'Common', 'Blue', 'Winding'];
const NOUNS = ['River', 'Garden', 'Lantern', 'Harbor', 'Orchard', 'Letters', 'Mountain', 'Road', 'Window', 'Bridge', 'Season', 'Ferry', 'Kitchen', 'Meadow', 'Station', 'Clock', 'Ladder', 'Island', 'Valley', 'Market', 'Compass', 'Fence', 'Porch', 'Engine', 'Canal', 'Summit', 'Chapter', 'Atlas', 'Cabin', 'Marsh', 'Tower', 'Field', 'Anthem', 'Voyage', 'Almanac', 'Parade', 'Workshop', 'Harvest', 'Echo', 'Trail'];
const FIRST = ['Ines', 'Marcus', 'Dana', 'Teodor', 'Wren', 'Abel', 'Noor', 'Corin', 'Maya', 'Lucas', 'Odette', 'Rhys', 'Imani', 'Pavel', 'Greta', 'Silas', 'Leona', 'Anders', 'Zadie', 'Hollis', 'Mara', 'Kofi', 'Elin', 'Dario'];
const LAST = ['Calloway', 'Whitlock', 'Brandt', 'Okonkwo', 'Fairbairn', 'Lindqvist', 'Marsh', 'Delacroix', 'Penhallow', 'Archer', 'Vance', 'Kowalski', 'Thorne', 'Abernathy', 'Quill', 'Navarro', 'Hale', 'Sorensen', 'Ibarra', 'Greaves', 'Tanaka', 'Ellery', 'Mbeki', 'Rask'];
const FOODS = ['chicken', 'rice', 'beans', 'potatoes', 'carrots', 'onions', 'tomatoes', 'pasta', 'cheese', 'eggs', 'flour', 'butter', 'milk', 'celery', 'peppers', 'garlic', 'spinach', 'oats', 'apples', 'lentils', 'corn', 'beef', 'pork', 'squash', 'mushrooms', 'cabbage', 'broth', 'cream'];
const DISHES = ['Skillet', 'Casserole', 'Soup', 'Stew', 'Bake', 'Salad', 'Pie', 'Hash', 'Stir fry', 'Chowder', 'Gratin', 'Curry', 'Fritters', 'Roast', 'Pilaf', 'Bread'];
const THINGS = ['Lamp', 'Basket', 'Wrench', 'Blanket', 'Pot', 'Shelf', 'Box of cables', 'Flashlight', 'Drill bit set', 'Picture frame', 'Vase', 'Toolbox', 'Cooler', 'Lawn chair', 'Backpack', 'Board game', 'Kettle', 'Mixer', 'Clock', 'Fan', 'Rug', 'Ladder', 'Hose', 'Bucket', 'Candle holder', 'Tape measure', 'Sewing kit', 'Cutting board', 'Skillet', 'Umbrella'];
const ROOMS = ['Kitchen', 'Living room', 'Garage', 'Basement', 'Attic', 'Hall closet', 'Pantry', 'Sewing room', "Hank's room", "Loretta's room", 'Back porch', 'Shed', 'Office', 'Laundry room', 'Bathroom', 'Guest room'];

/** Fills the big household. `me` is the account the visitor signs in as. */
export async function fillBig(db: Db, me: number, today: string): Promise<void> {
  const clock = () => { const [y, m, d] = today.split('-').map(Number) as [number, number, number]; return new Date(y, m - 1, d, 12, 0, 0); };
  const startedAt = Date.now();
  const rng = seeded(1500400);
  const ago = (n: number) => addDays(today, -n);
  await life(db, me, clock).saveProfile(AREAS.map((a) => a.key));
  await displayName(db, me).set('Charlie');

  if (process.env.DEMO_TIMING) console.log('  big: before', "places and things: 16 rooms with a few shelves in each, 600 things", Date.now() - startedAt, 'ms');
  // ---- places and things: 16 rooms with a few shelves in each, 600 things ----
  const things = inventory(db, me, clock);
  for (const key of ['tools.tools', 'tools.paint', 'tools.spares', 'sewing.fabric', 'sewing.thread', 'sewing.patterns']) await things.makeReady(key);
  const kinds = await things.listKinds();
  const placeIds: number[] = [];
  for (const room of ROOMS) {
    const id = (await things.createPlace({ name: room, parent_id: null })).filter((p) => p.name === room && p.parent_id === null).at(-1)!.id;
    placeIds.push(id);
    for (const shelf of ['Top shelf', 'Middle shelf', 'Bottom shelf']) placeIds.push((await things.createPlace({ name: shelf, parent_id: id })).filter((p) => p.name === shelf && p.parent_id === id).at(-1)!.id);
  }
  for (let n = 0; n < 600; n += 1) {
    await things.createItem({
      kind_id: rng.pick(kinds).id, name: `${rng.pick(ADJECTIVES)} ${rng.pick(THINGS)} ${n + 1}`, place_id: rng.pick(placeIds),
      ...(rng.chance(0.3) ? { quantity: rng.between(1, 12) } : {}),
      ...(rng.chance(0.2) ? { records: { bought_on: ago(rng.between(30, 1800)), price_cents: rng.between(500, 40_000), serial: `SN-${rng.between(10000, 99999)}` } } : {}),
    });
  }

  if (process.env.DEMO_TIMING) console.log('  big: before', "400 recipes, and about 1,000 dinners written in the plan over five years", Date.now() - startedAt, 'ms');
  // ---- 400 recipes, and about 1,000 dinners written in the plan over five years ----
  const k = kitchen(db, me, clock);
  const recipes: number[] = [];
  for (let n = 0; n < 400; n += 1) {
    const picks = Array.from({ length: rng.between(4, 8) }, () => `${rng.between(1, 4)} ${rng.pick(['cups', 'lb', 'tbsp', 'cans', 'pieces'])} ${rng.pick(FOODS)}`);
    const made = await k.createRecipe({
      title: `${rng.pick(ADJECTIVES)} ${rng.pick(FOODS)} ${rng.pick(DISHES)} ${n + 1}`, servings: rng.between(2, 10), ingredients_text: picks.join('\n'),
      steps_text: 'Prepare everything.\nCook until done.\nServe warm.', tags: [rng.pick(['weeknight', 'winter', 'summer', 'baking', 'sunday', 'quick'])],
    });
    recipes.push(made.id);
  }
  await insertMany(db, 'INSERT INTO meal_plan (owner_id, day, meal, recipe_id, created_at)', 5,
    Array.from({ length: 1000 }, (_, n) => [me, ago(rng.between(-30, 1800)), rng.pick(['dinner', 'dinner', 'dinner', 'breakfast', 'lunch']), recipes[n % recipes.length]!, `${today}T12:00:00+00:00`]));
  for (let n = 0; n < 60; n += 1) await k.addGrocery({ label: `${rng.pick(ADJECTIVES)} ${rng.pick(FOODS)} ${n + 1}` });
  for (let n = 0; n < 80; n += 1) await k.savePantry({ name: `${rng.pick(FOODS)} ${n + 1}`, quantity: rng.between(1, 9), unit: 'pieces', ...(rng.chance(0.3) ? { low_at: 2 } : {}) });

  if (process.env.DEMO_TIMING) console.log('  big: before', "1,500 titles, the first 1,000 logged as watched, read or heard across five years", Date.now() - startedAt, 'ms');
  // ---- 1,500 titles, the first 1,000 logged as watched, read or heard across five years ----
  const shelf = media(db, me, clock);
  const types = ['book', 'book', 'book', 'film', 'film', 'music', 'music', 'game', 'show'];
  const formats: Record<string, string[]> = { book: ['Paperback', 'Hardcover', 'eBook'], film: ['DVD', 'Blu-ray', 'Digital'], music: ['Vinyl', 'CD', 'Digital'], game: ['Board game', 'Disc'], show: ['DVD', 'Digital'] };
  const titles: number[] = [];
  const seen = new Set<string>();
  for (let n = 0; n < 1500; n += 1) {
    const type = rng.pick(types);
    let title = `The ${rng.pick(ADJECTIVES)} ${rng.pick(NOUNS)}`;
    if (seen.has(`${type}:${title}`)) title = `${title} ${n + 1}`;
    seen.add(`${type}:${title}`);
    const made = await shelf.create({ type, title, creator: `${rng.pick(FIRST)} ${rng.pick(LAST)}`, year: rng.between(1950, 2025) }, { format: rng.pick(formats[type]!), place_id: rng.pick(placeIds) });
    titles.push(made.id);
  }
  await insertMany(db, 'INSERT INTO media_log (media_id, day, note, created_at)', 4,
    Array.from({ length: 1800 }, (_, n) => [titles[n % titles.length]!, ago(rng.between(1, 1800)), null, `${today}T12:00:00+00:00`]));
  const lists = mediaLists(db, me, clock);
  const toWatch = (await lists.all()).find((l) => l.builtin === 'to_watch')!;
  for (let n = 0; n < 60; n += 1) await lists.add(toWatch.id, { type: 'film', title: `Someday ${n + 1}: The ${rng.pick(ADJECTIVES)} ${rng.pick(NOUNS)}` });

  if (process.env.DEMO_TIMING) console.log('  big: before', "five years of spending: about 6,000 entries in eight categories", Date.now() - startedAt, 'ms');
  // ---- five years of spending: about 6,000 entries in eight categories ----
  const spend = money(db, me, clock);
  const cats: number[] = [];
  for (const name of ['Groceries', 'House', 'Fun', 'Car', 'Kids', 'Health', 'Gifts', 'Pets']) cats.push((await spend.addCategory({ name, monthly_cents: rng.between(5000, 60_000) })).id);
  await insertMany(db, 'INSERT INTO money_entries (owner_id, category_id, label, cents, day, created_at)', 6,
    Array.from({ length: 6000 }, (_, n) => [me, cats[n % cats.length]!, `${rng.pick(['Food Lion', 'Harris Teeter', 'Costco', 'Hardware store', 'Gas', 'Pharmacy', 'Movie night', 'Pet store', 'School supplies'])} ${n + 1}`, rng.between(300, 25_000), ago(rng.between(0, 1825)), `${today}T12:00:00+00:00`]));
  const plan = budget(db, me, clock);
  await plan.addIncome({ name: 'Paycheck', cents: 210_000, every: 'twice_monthly' });
  for (let n = 0; n < 12; n += 1) await plan.addBill({ name: `Bill ${n + 1}`, cents: rng.between(2000, 140_000), every_n: 1, every_unit: 'month', first_due: addDays(today, rng.between(1, 28)) });

  if (process.env.DEMO_TIMING) console.log('  big: before', "upkeep: 40 jobs and about 3,000 times they were done over five years", Date.now() - startedAt, 'ms');
  // ---- upkeep: 40 jobs and about 3,000 times they were done over five years ----
  const jobs = upkeep(db, me, clock);
  const jobIds: number[] = [];
  for (let n = 0; n < 40; n += 1) jobIds.push((await jobs.create({ name: `${rng.pick(['Clean', 'Check', 'Replace', 'Test', 'Wash', 'Oil', 'Sort'])} the ${rng.pick(THINGS).toLowerCase()} ${n + 1}`, activity: 'Home maintenance', every_n: rng.between(1, 12), every_unit: 'month', last_done: { day: ago(rng.between(1, 200)) } })).id);
  await insertMany(db, 'INSERT INTO upkeep_done (job_id, day, done_by, created_at)', 4,
    Array.from({ length: 3000 }, (_, n) => [jobIds[n % jobIds.length]!, ago(rng.between(201, 1825)), me, `${today}T12:00:00+00:00`]));

  if (process.env.DEMO_TIMING) console.log('  big: before', "projects, calendar, plans, garden, pets, health", Date.now() - startedAt, 'ms');
  // ---- projects, calendar, plans, garden, pets, health ----
  const making = projects(db, me, clock);
  const projectIds: number[] = [];
  for (let n = 0; n < 40; n += 1) projectIds.push((await making.createProject({ name: `${rng.pick(['Build', 'Sew', 'Paint', 'Fix', 'Plant', 'Knit'])} the ${rng.pick(NOUNS).toLowerCase()} ${n + 1}`, activity: rng.pick(['Woodworking', 'Sewing', 'Painting']), status: rng.pick(['active', 'done', 'done', 'paused', 'planned']) })).id);
  await insertMany(db, 'INSERT INTO project_sessions (project_id, day, minutes, note, created_at)', 5,
    Array.from({ length: 800 }, (_, n) => [projectIds[n % projectIds.length]!, ago(rng.between(1, 1800)), rng.between(20, 240), 'Worked on it', `${today}T12:00:00+00:00`]));
  if (process.env.DEMO_TIMING) console.log('  big: after projects', Date.now() - startedAt, 'ms');
  const cal = calendar(db, me, clock);
  for (let n = 0; n < 500; n += 1) await cal.createEvent({ title: `${rng.pick(['Dentist', 'Concert', 'Meeting', 'Dinner', 'Pickup', 'Recital', 'Game'])} ${n + 1}`, day: ago(rng.between(-120, 1800)), ...(rng.chance(0.6) ? { time: `${String(rng.between(8, 20)).padStart(2, '0')}:00` } : {}) });
  if (process.env.DEMO_TIMING) console.log('  big: after calendar', Date.now() - startedAt, 'ms');
  const planning = plans(db, me, clock);
  for (let n = 0; n < 24; n += 1) await planning.create({ name: `Plan ${n + 1}: ${rng.pick(['cookout', 'cleanup', 'dinner', 'weekend', 'party'])}`, start_day: ago(rng.between(-90, 1700)), parts: ['food', 'guests', 'tasks'] });
  if (process.env.DEMO_TIMING) console.log('  big: after plans', Date.now() - startedAt, 'ms');
  const yard = garden(db, me, clock);
  for (let n = 0; n < 40; n += 1) {
    const plant = await yard.addPlant({ name: `${rng.pick(FOODS)} patch ${n + 1}`, place_id: rng.pick(placeIds), planted_on: ago(rng.between(1, 1500)), water_every: rng.between(2, 9) });
    for (let h = 0; h < 4; h += 1) await yard.harvest(plant.id, { day: ago(rng.between(1, 1500)), amount: rng.between(1, 9), unit: 'lb' });
  }
  if (process.env.DEMO_TIMING) console.log('  big: after garden', Date.now() - startedAt, 'ms');
  const animals = pets(db, me, clock);
  for (const name of ['George', 'Pepper']) {
    const pet = await animals.create({ name, species: name === 'Pepper' ? 'cat' : 'dog' });
    // Weights go in directly: one at a time, each one re-reads the whole pet and every job it has.
    await insertMany(db, 'INSERT INTO pet_weights (pet_id, day, value, unit)', 4, Array.from({ length: 40 }, (_, w) => [pet.id, ago(w * 45), name === 'Pepper' ? rng.between(8, 12) : rng.between(24, 30), 'lb']));
  }
  if (process.env.DEMO_TIMING) console.log('  big: after pets', Date.now() - startedAt, 'ms');
  const visits = checkups(db, me, clock);
  for (let n = 0; n < 20; n += 1) await visits.create({ name: `Checkup ${n + 1}`, every_n: rng.between(1, 3), every_unit: 'year', last_on: ago(rng.between(1, 900)) });
  if (process.env.DEMO_TIMING) console.log('  big: after checkups', Date.now() - startedAt, 'ms');
  const notes = jottings(db, me, clock);
  for (let n = 0; n < 200; n += 1) await notes.add(`Remember to ${rng.pick(['call', 'buy', 'fix', 'ask about', 'look up', 'return'])} the ${rng.pick(THINGS).toLowerCase()} ${n + 1}`);
  if (process.env.DEMO_TIMING) console.log('  big: after jottings', Date.now() - startedAt, 'ms');
  const morning = await routines(db, me, clock).create({ name: 'Morning', times: [{ name: 'Morning', steps: [{ words: 'Make the beds' }, { words: 'Water the plants' }, { words: 'Take out the trash' }] }] });
  const steps = morning.times[0]!.steps;
  await insertMany(db, 'INSERT OR IGNORE INTO routine_ticks (step_id, day, by_user, ticked_at)', 4,
    Array.from({ length: 1800 * 2 }, (_, n) => [steps[n % steps.length]!.id, ago(Math.floor(n / 2) + 1), me, `${today}T13:00:00+00:00`]));
}
