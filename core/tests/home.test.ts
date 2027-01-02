/** The front page gathers what today holds from every section, and each person chooses what it shows. */
import { beforeEach, expect, it } from 'vitest';
import { calendar } from '../src/calendar.ts';
import type { Db } from '../src/db.ts';
import { home, type Home } from '../src/home.ts';
import { inventory } from '../src/inventory.ts';
import { kitchen } from '../src/kitchen.ts';
import { life } from '../src/life.ts';
import { media } from '../src/media.ts';
import { migrate } from '../src/migrations.ts';
import { projects } from '../src/projects.ts';
import { memoryDb } from './memoryDb.ts';
import { SETS, ready } from './ready.ts';

let db: Db;
let owner: number;
let front: Home;
const clock = () => new Date(2046, 2, 5, 10, 0, 0);
const TODAY = '2046-03-05';

/** A kid's own sign-in keeps its own records apart (adults share the kitchen and calendar), so the tests that need "another person" use one. */
async function person(name: string, kind: 'adult' | 'kid' = 'adult'): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES (?, 'x', ?, 'now')", [name, kind])).lastId;
}

beforeEach(async () => {
  db = memoryDb();
  await migrate(db);
  owner = await person('owner');
  front = home(db, owner, clock);
});

it('an empty home shows every card, with nothing on them', async () => {
  const s = await front.summary();
  expect([s.day, s.cards]).toEqual([TODAY, ['jot', 'days', 'coming', 'kitchen', 'pantry', 'projects', 'upkeep', 'things', 'collection', 'week']]);
  expect(s.days.map((d) => [d.day, d.entries])).toEqual([[TODAY, []], ['2046-03-06', []], ['2046-03-07', []]]);
  expect([s.kitchen, s.pantry, s.projects, s.things, s.collection]).toEqual([
    { meals: [], to_buy: 0, short: [], use_up: null, eat_soon: [] }, { low: [], expiring: [], seals: [] }, [], { low: [], total: 0 }, { total: 0, wanted: 0, lent: [], lately: [], added: [], added_count: 0 }]);
});

it('the kitchen card names what is going off, and the best recipe for it, when something is', async () => {
  const k = kitchen(db, owner, clock);
  await k.savePantry({ name: 'cream', quantity: 1, unit: 'cup', expires_on: '2046-03-07' });   // 2 days
  await k.savePantry({ name: 'spinach', quantity: 1, unit: 'bag', expires_on: '2046-03-09' });  // 4 days
  await k.savePantry({ name: 'milk', quantity: 1, unit: 'l', expires_on: '2046-03-20' });       // not soon
  await k.createRecipe({ title: 'Cream pasta', servings: 2, ingredients_text: '1 cup cream\n1 bag spinach\n200 g pasta', steps_text: 'Cook it.' });
  await k.createRecipe({ title: 'Milk pudding', servings: 2, ingredients_text: '1 l milk', steps_text: 'Cook it.' });

  const s = await front.summary();
  expect(s.kitchen.use_up).toEqual({ soon: ['cream', 'spinach'], suggestion: { recipe_id: expect.any(Number), title: 'Cream pasta', uses: ['cream', 'spinach'] } });
  expect(s.kitchen.use_up!.suggestion!.recipe_id).toBeGreaterThan(0);
  await front.hideCards(['kitchen']);
  expect((await front.summary()).kitchen.use_up).toBeNull(); // out of sight: not read
});

it('the kitchen card has no use-up line when nothing is going off, and no recipe when none uses it', async () => {
  const k = kitchen(db, owner, clock);
  await k.savePantry({ name: 'milk', quantity: 1, unit: 'l', expires_on: '2046-03-20' });
  await k.createRecipe({ title: 'Milk pudding', servings: 2, ingredients_text: '1 l milk', steps_text: 'Cook it.' });
  expect((await front.summary()).kitchen.use_up).toBeNull();

  await k.savePantry({ name: 'cream', quantity: 1, unit: 'cup', expires_on: '2046-03-06' });  // tomorrow, and no recipe uses it
  expect((await front.summary()).kitchen.use_up).toEqual({ soon: ['cream'], suggestion: null });
});

it('it gathers today from every section', async () => {
  const k = kitchen(db, owner, clock);
  const things = inventory(db, owner, clock);
  const dishes = (await ready(things, ...SETS.cookware)).find((kind) => kind.name === 'Bakeware')!;
  const dish = await things.createItem({ kind_id: dishes.id, name: '8x8 baking dish', quantity: 1, low_at: 1 });
  const brownies = await k.createRecipe({ title: 'Brownies', ingredients_text: '200 g chocolate', equipment: [{ item_id: dish.id, quantity: 2 }] });
  await k.addPlan({ day: TODAY, meal: 'dinner', recipe_id: brownies.id });
  await k.addPlan({ day: '2046-03-06', meal: 'dinner', title: 'Leftovers' });
  await k.groceryFromPlan(TODAY, 1);
  await k.savePantry({ name: 'Cream', quantity: 1, low_at: 1, expires_on: '2046-03-06' });
  await calendar(db, owner, clock).createEvent({ title: 'Dentist', day: TODAY, time: '14:30' });
  const making = projects(db, owner, clock);
  const dress = await making.createProject({ name: 'Shirt dress', status: 'active', due_on: '2046-03-07' });
  await making.addLine(dress.id, { label: 'Zip', quantity: 1 });
  await making.createProject({ name: 'Someday', status: 'idea' });
  const shelf = media(db, owner, clock);
  const alien = await shelf.create({ type: 'film', title: 'Alien' }, { format: 'VHS', lent_to: 'Sam' });
  await shelf.log(alien.id, { day: TODAY });
  await shelf.create({ type: 'music', title: 'Blue', wanted: true });

  const s = await front.summary();
  expect(s.days[0]!.entries.map((e) => `${e.kind}: ${e.title}`)).toEqual(['event: Dentist', 'meal: Brownies', 'media: Alien']);
  expect(s.days[2]!.entries.map((e) => `${e.kind}: ${e.title}`)).toEqual(['due: Shirt dress']);
  expect(s.kitchen.meals.map((m) => m.recipe_title)).toEqual(['Brownies']);
  expect([s.kitchen.to_buy, s.kitchen.short.map((x) => [x.label, x.need, x.have])]).toEqual([1, [['8x8 baking dish', 2, 1]]]);
  expect(s.pantry).toEqual({ low: ['Cream'], expiring: [{ name: 'Cream', days_left: 1 }], seals: [] });
  expect(s.projects.map((p) => [p.name, p.status, p.short_count])).toEqual([['Shirt dress', 'active', 1]]); // ideas aren't "in hand"
  expect(s.things).toEqual({ total: 1, low: [{ id: dish.id, name: '8x8 baking dish', amount: '1', kind: 'Bakeware' }] });
  expect(s.collection).toEqual({ total: 1, wanted: 1, lent: [{ id: alien.id, title: 'Alien', to: 'Sam' }], lately: [{ id: alien.id, title: 'Alien', type: 'film', day: TODAY }],
    added: [{ id: alien.id, title: 'Alien', type: 'film', cover: null }], added_count: 1 }); // a wanted title is not new to the shelf
  // Added more than two weeks ago, it is no longer new.
  await db.run('UPDATE media SET created_at = ? WHERE id = ?', ['2046-02-15T09:00:00Z', alien.id]);
  expect([(await front.summary()).collection.added, (await front.summary()).collection.added_count]).toEqual([[], 0]);
});

it('a person chooses what shows, and a section they do not use brings no cards', async () => {
  let s = await front.hideCards(['pantry', 'collection']);
  expect(s.cards).toEqual(['jot', 'days', 'coming', 'kitchen', 'projects', 'upkeep', 'things', 'week']);
  expect(s.choices.filter((c) => !c.shown).map((c) => c.key)).toEqual(['pantry', 'collection']);
  expect((await front.summary()).cards).toEqual(['jot', 'days', 'coming', 'kitchen', 'projects', 'upkeep', 'things', 'week']); // remembered
  s = await front.hideCards([]);
  expect(s.cards).toHaveLength(10);
  // The jot line is a card too: on by default, and a person can put it out of sight.
  expect((await front.hideCards(['jot'])).cards).not.toContain('jot');
  expect((await front.hideCards([])).cards).toContain('jot');
  await expect(front.hideCards(['horoscope'])).rejects.toMatchObject({ name: 'Problem', status: 400 });

  await life(db, owner, clock).saveProfile(['eating']); // only the kitchen
  s = await front.summary();
  expect([s.cards, s.choices.map((c) => c.key)]).toEqual([['jot', 'kitchen', 'pantry', 'week'], ['jot', 'kitchen', 'pantry', 'week']]);

  // Someone else's front page is their own.
  await kitchen(db, owner, clock).savePantry({ name: 'Cream', quantity: 1, low_at: 1 });
  const theirs = await home(db, await person('other', 'kid'), clock).summary();
  expect([theirs.cards.length, theirs.pantry.low]).toEqual([10, []]);
});

it('plans come up on the Coming up card, and coupons about to run out get a card once there is one', async () => {
  const { plans } = await import('../src/plans.ts');
  const { shopping } = await import('../src/shopping.ts');
  const { addDays } = await import('../src/small.ts');
  expect((await front.summary()).choices.map((c) => c.key)).not.toContain('coupons');

  const mine = plans(db, owner, clock);
  const spring = await mine.create({ name: 'Spring break', start_day: addDays(TODAY, 12), end_day: addDays(TODAY, 14), note: null, story: null });
  await mine.create({ name: 'House guests', start_day: addDays(TODAY, -1), end_day: addDays(TODAY, 1), note: null, story: null });
  await mine.create({ name: 'Last summer', start_day: addDays(TODAY, -200), end_day: addDays(TODAY, -190), note: null, story: null });
  await mine.create({ name: 'Next year', start_day: addDays(TODAY, 300), end_day: addDays(TODAY, 300), note: null, story: null });
  const shop = shopping(db, owner, clock);
  await shop.addCoupon({ label: 'Coffee', cents_off: 150, store: 'Aldi', expires_on: addDays(TODAY, 2) });
  await shop.addCoupon({ label: 'Whole shop', percent_off: 10, expires_on: TODAY });
  await shop.addCoupon({ label: 'Next month', cents_off: 100, expires_on: addDays(TODAY, 30) });
  await shop.addCoupon({ label: 'Ran out', cents_off: 100, expires_on: addDays(TODAY, -1) });

  const s = await front.summary();
  expect([s.cards.includes('coming'), s.cards.includes('coupons')]).toEqual([true, true]);
  expect(s.coming.lines.map((p) => [p.name, p.days_until])).toEqual([['House guests', 0], ['Spring break', 12]]);
  expect(s.coming.lines[1]!.link).toBe(`/plans/${spring.id}`);
  expect(s.coupons.soon.map((c) => [c.label, c.days_left, c.store])).toEqual([['Whole shop', 0, null], ['Coffee', 2, 'Aldi']]);
  expect(s.coupons.currency).toBe('$');
});

it('Coming up stays hidden for someone who had hidden all three cards it replaced, and shows for someone who hid one', async () => {
  await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'home_hidden_cards', ?)", [owner, JSON.stringify(['dates', 'plans', 'holidays'])]);
  expect((await front.summary()).cards).not.toContain('coming');
  await db.run("UPDATE user_settings SET value = ? WHERE user_id = ? AND key = 'home_hidden_cards'", [JSON.stringify(['dates']), owner]);
  expect((await front.summary()).cards).toContain('coming');
});

it('a job shows once: one in the three days is left out of Upkeep, and watering due today is left to the Garden card', async () => {
  const { upkeep } = await import('../src/upkeep.ts');
  const { garden } = await import('../src/garden.ts');
  const jobs = upkeep(db, owner, clock);
  await jobs.create({ name: 'Wipe the counters', kind: 'chore', every_n: 1, every_unit: 'week', first_due: TODAY });
  await jobs.create({ name: 'Furnace filter', every_n: 3, every_unit: 'month', first_due: '2046-03-10' }); // five days off: not in the three days
  await garden(db, owner, clock).addPlant({ name: 'Tomatoes', planted_on: '2046-02-20', water_every: 3 });   // late, so due today
  // No Garden card yet: the watering is a line of today, and Upkeep holds only what the three days don't.
  let s = await front.summary();
  expect(s.cards).not.toContain('garden');
  expect(s.days[0]!.entries.filter((e) => e.kind === 'upkeep').map((e) => e.title)).toEqual(['Water Tomatoes', 'Wipe the counters']);
  expect(s.upkeep.map((j) => j.name)).toEqual(['Furnace filter']);
  // With the Garden card, the watering is its to show. It still stays out of Upkeep.
  await life(db, owner, clock).saveProfile(['planning', 'keeping', 'gardening']);
  s = await front.summary();
  expect(s.cards).toContain('garden');
  expect(s.days[0]!.entries.filter((e) => e.kind === 'upkeep').map((e) => e.title)).toEqual(['Wipe the counters']);
  expect(s.upkeep.map((j) => j.name)).toEqual(['Furnace filter']);
  // With the three days hidden, Upkeep holds them all again.
  s = await front.saveCards(['days']);
  expect(s.upkeep.map((j) => j.name).sort()).toEqual(['Furnace filter', 'Water Tomatoes', 'Wipe the counters']);
});

it('Coming up holds a renewal or a yearly job coming due in two months, not chores, bills or jobs far off', async () => {
  const { upkeep } = await import('../src/upkeep.ts');
  const jobs = upkeep(db, owner, clock);
  await jobs.create({ name: 'Car tabs', kind: 'renewal', every_n: 1, every_unit: 'year', first_due: '2046-04-10' });
  await jobs.create({ name: 'Clean the gutters', every_n: 1, every_unit: 'year', first_due: '2046-03-20' });
  await jobs.create({ name: 'Passport', kind: 'renewal', every_n: 10, every_unit: 'year', first_due: '2047-01-01' });
  await jobs.create({ name: 'Rent', kind: 'bill', every_n: 1, every_unit: 'month', first_due: '2046-03-10' });
  await jobs.create({ name: 'Vacuum', kind: 'chore', every_n: 1, every_unit: 'week' });
  await jobs.create({ name: 'Furnace filter', every_n: 3, every_unit: 'month', first_due: '2046-03-15' });
  expect((await front.summary()).coming.upkeep.map((j) => [j.name, j.kind, j.day, j.days_until])).toEqual([
    ['Clean the gutters', 'job', '2046-03-20', 15],
    ['Car tabs', 'renewal', '2046-04-10', 36],
  ]);
});

// ---------- the order of the cards ----------
const USUAL_TEN = ['jot', 'days', 'coming', 'kitchen', 'pantry', 'projects', 'upkeep', 'things', 'collection', 'week'];
const setting = (user: number, key: string, value: unknown) => db.run(
  'INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value', [user, key, typeof value === 'string' ? value : JSON.stringify(value)]);
const stored = async (user: number, key: string) => (await db.get<{ value: string }>('SELECT value FROM user_settings WHERE user_id = ? AND key = ?', [user, key]))?.value ?? null;
const WEATHER = { name: 'Springfield', latitude: 1, longitude: 2, units: 'f' };

it('with no saved order the cards come in the usual order, and the choices say there is none', async () => {
  const s = await front.summary();
  expect([s.cards, s.choices.map((c) => c.key), s.custom_order, s.usual]).toEqual([USUAL_TEN, USUAL_TEN, false, USUAL_TEN]);
  expect(s.choices[0]).toEqual({ key: 'jot', label: 'Jot it down', about: 'One line for a stray thought.', shown: true });
  // Short labels, with the rest of the words in `about`.
  for (const c of s.choices) expect([c.label.length < 26, c.label.includes(':'), c.about.endsWith('.')]).toEqual([true, false, true]);
});

it('a saved order shows the cards in that order, hidden ones keep their place, and the order comes back as saved', async () => {
  let s = await front.saveCards(['pantry'], ['week', 'things', 'pantry', 'jot']);
  // The cards named come first, in that order; the rest follow in the usual order.
  expect(s.choices.map((c) => c.key)).toEqual(['week', 'things', 'pantry', 'jot', 'days', 'coming', 'kitchen', 'projects', 'upkeep', 'collection']);
  expect(s.cards).toEqual(['week', 'things', 'jot', 'days', 'coming', 'kitchen', 'projects', 'upkeep', 'collection']);
  expect([s.custom_order, s.usual]).toEqual([true, USUAL_TEN]);
  // Showing the hidden card again puts it back where it was.
  s = await front.saveCards([]);
  expect(s.cards).toEqual(['week', 'things', 'pantry', 'jot', 'days', 'coming', 'kitchen', 'projects', 'upkeep', 'collection']);
  // Left out, the order stays as it is (the hidden choice alone does not touch it).
  s = await front.saveCards(['things']);
  expect(s.cards.slice(0, 3)).toEqual(['week', 'pantry', 'jot']);
});

it('an order of [] or null goes back to the usual order, and a repeated key counts once', async () => {
  await front.saveCards([], ['week', 'week', 'jot', 'week']);
  expect((await front.summary()).cards.slice(0, 3)).toEqual(['week', 'jot', 'days']);
  expect(JSON.parse((await stored(owner, 'home_card_order'))!)).toEqual(['week', 'lookback', 'jot', 'routines', 'days', 'garden', 'weather', 'mail', 'coming', 'counters', 'kitchen', 'pantry', 'coupons', 'projects', 'upkeep', 'things', 'services', 'collection']);
  let s = await front.saveCards([], []);
  expect([s.cards, s.custom_order, await stored(owner, 'home_card_order')]).toEqual([USUAL_TEN, false, null]);
  await front.saveCards([], ['week']);
  s = await front.saveCards([], null);
  expect([s.cards, s.custom_order]).toEqual([USUAL_TEN, false]);
});

it('an unknown key in either list is refused with the same 400, and nothing is saved', async () => {
  await expect(front.saveCards([], ['jot', 'horoscope'])).rejects.toMatchObject({ name: 'Problem', status: 400 });
  await expect(front.saveCards(['horoscope'], ['jot'])).rejects.toMatchObject({ name: 'Problem', status: 400 });
  expect([await stored(owner, 'home_card_order'), await stored(owner, 'home_hidden_cards')]).toEqual([null, null]);
});

it('the card for what bugs them most comes first only until they have an order of their own', async () => {
  await setting(owner, 'start_setup', { problem: 'clutter' });
  let s = await front.summary();
  expect([s.first, s.custom_order]).toEqual(['things', false]);
  s = await front.saveCards([], ['week', 'things']);
  expect([s.first, s.cards.slice(0, 2)]).toEqual([null, ['week', 'things']]);
  s = await front.saveCards([], []);
  expect(s.first).toBe('things');
});

it('Customize starts from what Home shows, with the first card in front, so moving one card moves no other', async () => {
  await setting(owner, 'start_setup', { problem: 'clutter' });
  const started = await front.summary();
  const keys = started.choices.map((c) => c.key);
  expect(keys.slice(0, 2)).toEqual(['jot', 'things']);
  expect([started.cards, started.usual]).toEqual([keys, keys]);
  expect([...keys].sort()).toEqual([...USUAL_TEN].sort());
  // The last two change places; every other card stays where it was.
  const moved = [...keys.slice(0, -2), keys.at(-1)!, keys.at(-2)!];
  expect((await front.saveCards([], moved)).cards).toEqual(moved);
  // With an order of their own, the usual still has the first card in front, and going back to it gives the same list.
  expect((await front.summary()).usual).toEqual(keys);
  expect((await front.saveCards([], [])).cards).toEqual(keys);
  // While their first card is hidden, the others keep the usual order.
  const hidden = await front.saveCards(['things']);
  expect([hidden.first, hidden.cards]).toEqual([null, USUAL_TEN.filter((key) => key !== 'things')]);
});

it('cards new in a later version go at the end in their usual order, and saved keys that are gone are skipped', async () => {
  await setting(owner, 'home_card_order', ['week', 'horoscope', 'things', 'week']);
  const s = await front.summary();
  expect(s.cards).toEqual(['week', 'things', 'jot', 'days', 'coming', 'kitchen', 'pantry', 'projects', 'upkeep', 'collection']);
  expect(s.custom_order).toBe(true);
});

it('a broken saved order or hidden list is no setting at all', async () => {
  for (const bad of ['not json', '{"a":1}', '"jot"', '[]', '[1,2]', '["horoscope"]']) {
    await setting(owner, 'home_card_order', bad);
    await setting(owner, 'home_hidden_cards', bad);
    const s = await front.summary();
    expect([bad, s.cards, s.custom_order]).toEqual([bad, USUAL_TEN, false]);
  }
});

it('a card they cannot use right now keeps its place and stays hidden when they save', async () => {
  await setting(owner, 'weather_place', WEATHER);
  let s = await front.summary();
  expect(s.cards).toEqual(['jot', 'days', 'weather', 'coming', 'kitchen', 'pantry', 'projects', 'upkeep', 'things', 'collection', 'week']);
  // Move Weather down, behind Coming up, and hide it.
  await front.saveCards(['weather'], ['jot', 'days', 'coming', 'weather', 'kitchen', 'pantry', 'projects', 'upkeep', 'things', 'collection', 'week']);
  expect((await front.summary()).cards).not.toContain('weather');
  // Turn it off. It is not offered, so it is not in the choices.
  await db.run("DELETE FROM user_settings WHERE user_id = ? AND key = 'weather_place'", [owner]);
  s = await front.summary();
  expect(s.choices.map((c) => c.key)).not.toContain('weather');
  // They save Customize with a card moved: the page sends only the cards it listed. Weather follows Coming up, wherever that goes.
  s = await front.saveCards(['pantry'], ['week', 'coming', 'jot', 'days', 'kitchen', 'pantry', 'projects', 'upkeep', 'things', 'collection']);
  expect(JSON.parse((await stored(owner, 'home_card_order'))!)).toEqual(['week', 'lookback', 'coming', 'counters', 'weather', 'mail', 'jot', 'routines', 'days', 'garden', 'kitchen', 'pantry', 'coupons', 'projects', 'upkeep', 'things', 'services', 'collection']);
  // (Day counts, Mail, Routines, Garden, Coupons, Home lab and Look back are not offered either: each stays behind the card it followed.)
  expect(JSON.parse((await stored(owner, 'home_hidden_cards'))!)).toEqual(['weather', 'pantry']);
  // Turn weather back on: still hidden, and in its place. Showing it puts it right behind Coming up.
  await setting(owner, 'weather_place', WEATHER);
  s = await front.summary();
  expect(s.choices.filter((c) => c.key === 'weather' || c.key === 'coming').map((c) => [c.key, c.shown])).toEqual([['coming', true], ['weather', false]]);
  expect(s.choices.map((c) => c.key).slice(0, 4)).toEqual(['week', 'coming', 'weather', 'jot']);
  s = await front.saveCards([]);
  expect(s.cards.slice(0, 4)).toEqual(['week', 'coming', 'weather', 'jot']);
});

it('hiding a card that is not there to see keeps what was hidden, with no saved order made up', async () => {
  await setting(owner, 'weather_place', WEATHER);
  await front.saveCards(['weather', 'pantry']);
  await db.run("DELETE FROM user_settings WHERE user_id = ? AND key = 'weather_place'", [owner]);
  // The page cannot list weather now, so it does not send it: the hidden choice for it is kept, and no order is saved.
  const s = await front.saveCards(['pantry']);
  expect(JSON.parse((await stored(owner, 'home_hidden_cards'))!)).toEqual(['weather', 'pantry']);
  expect([s.custom_order, await stored(owner, 'home_card_order')]).toEqual([false, null]);
  // Turned on again, weather is still hidden; once the page lists it and sends it as shown, it comes back.
  await setting(owner, 'weather_place', WEATHER);
  expect((await front.summary()).cards).not.toContain('weather');
  expect((await front.saveCards([])).cards).toContain('weather');
});

it('arranged() keeps cards that are not in the arrangement behind the card they followed, and at the front when nothing came before', async () => {
  const { arranged } = await import('../src/home.ts');
  const all = ['jot', 'days', 'routines', 'garden', 'weather', 'mail', 'coming'] as const;
  // routines, garden, weather and mail are not seen: they follow days, wherever days goes.
  expect(arranged([...all], new Set(['jot', 'days', 'coming'] as const), ['coming', 'days', 'jot'])).toEqual(['coming', 'days', 'routines', 'garden', 'weather', 'mail', 'jot']);
  // One that came before every seen card stays at the front.
  expect(arranged(['mail', 'jot', 'days'], new Set(['jot', 'days'] as const), ['days', 'jot'])).toEqual(['mail', 'days', 'jot']);
  // A seen card the arrangement forgot goes after the ones named.
  expect(arranged(['jot', 'days', 'coming'], new Set(['jot', 'days', 'coming'] as const), ['coming'])).toEqual(['coming', 'jot', 'days']);
});

it("each person has an order of their own, and nobody sees or changes anyone else's", async () => {
  const other = await person('other');
  const theirs = home(db, other, clock);
  await front.saveCards(['kitchen'], ['week', 'things']);
  expect((await theirs.summary()).cards).toEqual(USUAL_TEN);
  await theirs.saveCards([], ['collection', 'jot']);
  expect((await front.summary()).cards.slice(0, 3)).toEqual(['week', 'things', 'jot']);
  expect((await front.summary()).cards).not.toContain('kitchen');
  expect((await theirs.summary()).cards.slice(0, 3)).toEqual(['collection', 'jot', 'days']);
  expect((await theirs.summary()).cards).toContain('kitchen');
});

it('both settings are written together: when the second write fails, the first is undone', async () => {
  await front.saveCards(['pantry'], ['week']);
  const was = [await stored(owner, 'home_hidden_cards'), await stored(owner, 'home_card_order')];
  const real = db.begin.bind(db);
  // A database that refuses the second write of a transaction.
  (db as { begin: Db['begin'] }).begin = async () => {
    const tx = await real();
    let writes = 0;
    return { get: (sql, params) => tx.get(sql, params), all: (sql, params) => tx.all(sql, params), commit: () => tx.commit(), rollback: () => tx.rollback(),
      run: async (sql, params) => { if (++writes === 2) throw new Error('disk full'); return tx.run(sql, params); } };
  };
  await expect(front.saveCards(['things'], ['jot'])).rejects.toThrow('disk full');
  (db as { begin: Db['begin'] }).begin = real;
  expect([await stored(owner, 'home_hidden_cards'), await stored(owner, 'home_card_order')]).toEqual(was);
});

it('Don\'t forget and The next three days are wide unless the person says otherwise, and an older app leaves sizes alone', async () => {
  expect((await front.summary()).wide).toEqual(['forget', 'days']);
  let s = await front.saveCards([], undefined, ['jot']);
  expect(s.wide).toEqual(['jot']);
  expect(JSON.parse((await stored(owner, 'home_card_wide'))!)).toEqual({ forget: false, days: false, jot: true });
  expect((await front.saveCards(['things'])).wide).toEqual(['jot']); // not sent: kept
  s = await front.saveCards([], [], ['forget', 'days']);
  expect(s.wide).toEqual(['forget', 'days']);
  expect(JSON.parse((await stored(owner, 'home_card_wide'))!)).toEqual({});
  await front.saveCards([], undefined, ['jot']);
  expect((await front.saveCards([], [], null)).wide).toEqual(['forget', 'days']);
  expect(await stored(owner, 'home_card_wide')).toBeNull();
  await expect(front.saveCards([], undefined, ['horoscope'])).rejects.toMatchObject({ name: 'Problem', status: 400 });
});

it('a card they cannot see keeps its size', async () => {
  await db.run('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)', [owner, 'home_card_wide', JSON.stringify({ weather: true, mail: 'yes', horoscope: true })]);
  expect((await front.summary()).wide).toEqual(['forget', 'days', 'weather']); // a broken value is skipped
  expect((await front.saveCards([], undefined, ['forget', 'days'])).wide).toEqual(['forget', 'days', 'weather']);
});


it('offers Look back only once there is an earlier year to look back on', async () => {
  expect((await front.summary()).choices.map((c) => c.key)).not.toContain('lookback');
  await db.run("INSERT INTO plans (owner_id, name, start_day, end_day, created_at, updated_at) VALUES (?, 'Moved in', '2040-06-01', '2040-06-01', 'now', 'now')", [owner]);
  const s = await front.summary();
  expect(s.cards.at(-1)).toBe('lookback');
  expect(s.choices.at(-1)).toMatchObject({ key: 'lookback', label: 'Look back', shown: true });
});
