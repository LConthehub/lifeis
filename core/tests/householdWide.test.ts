/**
 * The kitchen and the calendar are the household's: every adult sees and changes the same grocery list, pantry, meals,
 * recipes, stores, prices, coupons, calendar events, yearly dates, plans and holidays. An event or plan marked "just me"
 * is seen only by the sign-in that made it. A kid and a helper reach only their own, as before.
 */
import { beforeEach, expect, it } from 'vitest';
import { assistant } from '../src/assistant.ts';
import { busyBlocks } from '../src/busy.ts';
import { calendar } from '../src/calendar.ts';
import type { Db } from '../src/db.ts';
import { exportEverything, bringInDownload, splitDownload } from '../src/exportAll.ts';
import { calendarFeed, feedFor } from '../src/feed.ts';
import { holidays } from '../src/holidays.ts';
import { kitchen } from '../src/kitchen.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { planList } from '../src/planList.ts';
import { plans } from '../src/plans.ts';
import { reminders } from '../src/reminders.ts';
import { search } from '../src/search.ts';
import { shopping } from '../src/shopping.ts';
import { voice } from '../src/voice.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
let bob: number;
let kid: number;
let helper: number;
const time = new Date(2046, 2, 5, 9, 0, 0);
const clock = Object.assign(() => time, { today: () => '2046-03-05' });
const DAY = '2046-03-06';
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

async function person(name: string, kind: 'adult' | 'kid' | 'helper' = 'adult'): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES (?, 'x', ?, 'now')", [name, kind])).lastId;
}

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = await person('ana');
  bob = await person('bob');
  kid = await person('charlie', 'kid');
  helper = await person('loretta', 'helper');
});

it('two adults share one grocery list, one pantry, one set of recipes, meals and stores', async () => {
  const a = kitchen(db, ana, clock);
  const b = kitchen(db, bob, clock);
  await a.addGrocery({ label: '2 lb chicken thighs' });
  await a.savePantry({ name: 'Rice', quantity: 2, unit: 'lb' });
  const stew = await a.createRecipe({ title: 'Stew', ingredients_text: '1 lb beef\n2 carrots' });
  await a.addPlan({ day: DAY, recipe_id: stew.id });
  await shopping(db, ana, clock).addStore({ name: 'Aldi' });

  expect((await b.listGrocery()).map((g) => g.label)).toEqual(['chicken thighs']);
  expect((await b.listPantry()).items.map((p) => p.name)).toEqual(['Rice']);
  expect((await b.listRecipes()).map((r) => r.title)).toEqual(['Stew']);
  expect((await b.listPlan(DAY, 1)).map((m) => m.recipe_title)).toEqual(['Stew']);
  expect((await shopping(db, bob, clock).stores()).map((s) => s.name)).toEqual(['Aldi']);

  // The second adult changes what the first added.
  const line = (await b.listGrocery())[0]!;
  await b.tickGrocery(line.id, { done: true });
  expect((await a.listGrocery())[0]!.done).toBe(true);
  expect((await b.savePantry({ name: 'rice', quantity: 5, unit: 'lb' })).quantity).toBe(5);
  const rice = (await a.listPantry()).items.filter((p) => p.name === 'Rice');
  expect(rice.map((p) => p.quantity)).toEqual([5]); // one row, not two (and the chicken that was put away is the other)
  await b.updateRecipe(stew.id, { title: 'Beef stew', ingredients_text: '1 lb beef' });
  expect((await a.getRecipe(stew.id)).title).toBe('Beef stew');
  await b.clearDone();
  expect(await a.listGrocery()).toEqual([]);
  // A store is not made twice.
  await shopping(db, bob, clock).setStore('aldi');
  expect(await shopping(db, ana, clock).stores()).toHaveLength(1);
  // A meal planned by the first adult is on the list the second one makes.
  const made = await b.groceryFromPlan(DAY, 1);
  expect(made.items.map((g) => g.label)).toEqual(['beef']);
  await a.deletePlan((await b.listPlan(DAY, 1))[0]!.id);
  expect(await b.listPlan(DAY, 1)).toEqual([]);
});

it('a kid and a helper reach only their own kitchen and calendar, as before', async () => {
  await kitchen(db, ana, clock).addGrocery({ label: 'milk' });
  await calendar(db, ana, clock).createEvent({ title: 'Dentist', day: DAY });
  for (const who of [kid, helper]) {
    expect(await kitchen(db, who, clock).listGrocery()).toEqual([]);
    expect(await calendar(db, who, clock).between(DAY, 1)).toEqual([]);
    expect(await search(db, who, 'dentist')).toEqual([]);
  }
  // What a kid adds is theirs: the adults do not see it, and it is not the household's.
  await kitchen(db, kid, clock).addGrocery({ label: 'cookies' });
  await calendar(db, kid, clock).createEvent({ title: 'Soccer', day: DAY });
  expect((await kitchen(db, ana, clock).listGrocery()).map((g) => g.label)).toEqual(['milk']);
  expect((await calendar(db, ana, clock).between(DAY, 1)).map((e) => e.title)).toEqual(['Dentist']);
  await expect(calendar(db, kid, clock).getEvent((await calendar(db, ana, clock).between(DAY, 1))[0]!.id!)).rejects.toEqual(problem(404));
});

it('adults share the calendar: events, yearly dates and plans, and change each other\'s', async () => {
  const a = calendar(db, ana, clock);
  const b = calendar(db, bob, clock);
  const dentist = await a.createEvent({ title: 'Dentist', day: DAY, time: '15:00' });
  await a.createEvent({ title: "Dad's birthday", day: '1960-03-14', yearly: true });
  await plans(db, ana, clock).create({ name: 'Picnic', start_day: DAY });
  expect((await b.between(DAY, 1)).map((e) => e.title).sort()).toEqual(['Dentist', 'Picnic']);
  expect((await b.yearly('2046-03-10', 10)).map((y) => y.title)).toEqual(["Dad's birthday"]);
  expect((await plans(db, bob, clock).list()).map((p) => p.name)).toEqual(['Picnic']);
  expect((await search(db, bob, 'dentist')).map((r) => r.title)).toEqual(['Dentist']);
  expect((await b.updateEvent(dentist.id, { title: 'Dentist at 3', day: DAY, time: '15:00' })).title).toBe('Dentist at 3');
  expect((await a.getEvent(dentist.id)).title).toBe('Dentist at 3');
  await b.deleteEvent(dentist.id);
  await expect(a.getEvent(dentist.id)).rejects.toEqual(problem(404));
});

it('a just-me event is seen only by the one who made it, in every way a calendar is read', async () => {
  const a = calendar(db, ana, clock);
  const secret = await a.createEvent({ title: 'Surprise party planning', day: DAY, time: '10:00', travel_minutes: 20, just_me: true });
  const yearly = await a.createEvent({ title: 'Secret anniversary', day: '2020-03-06', yearly: true, just_me: true });
  const shared = await a.createEvent({ title: 'Dentist', day: DAY });
  expect([secret.just_me, secret.mine, shared.just_me]).toEqual([true, true, false]);
  const b = calendar(db, bob, clock);

  expect((await b.between(DAY, 1)).map((e) => e.title)).toEqual(['Dentist']);
  expect((await b.yearly(DAY, 1)).map((e) => e.title)).toEqual([]);
  expect((await a.yearly(DAY, 1)).map((e) => e.title)).toEqual(['Secret anniversary']);
  await expect(b.getEvent(secret.id)).rejects.toEqual(problem(404));
  await expect(b.updateEvent(secret.id, { title: 'Mine now', day: DAY })).rejects.toEqual(problem(404));
  await b.deleteEvent(secret.id); // does nothing
  await b.deleteEvent(yearly.id);
  expect((await a.between(DAY, 1)).map((e) => e.title).sort()).toEqual(['Dentist', 'Secret anniversary', 'Surprise party planning']);

  // search
  expect(await search(db, bob, 'surprise')).toEqual([]);
  expect((await search(db, ana, 'surprise')).map((r) => r.title)).toEqual(['Surprise party planning']);
  // the calendar link
  const link = calendarFeed(db, bob, clock);
  const theirs = (await feedFor(db, (await link.turnOn(['event', 'plan'])).token!, clock))!;
  expect(theirs).toContain('Dentist');
  expect(theirs).not.toContain('Surprise party');
  expect(theirs).not.toContain('Secret anniversary');
  const mine = (await feedFor(db, (await calendarFeed(db, ana, clock).turnOn(['event', 'plan'])).token!, clock))!;
  expect(mine).toContain('Surprise party planning');
  // the busy-times link
  const busyDay = async (who: number) => (await busyBlocks(db, who, DAY))[0]!.busy;
  expect(await busyDay(bob)).toEqual([[0, 1440]]); // the dentist, with no time, is all day
  const lonely = await person('carol');
  await calendar(db, lonely, clock).createEvent({ title: 'Nothing', day: '2046-04-30' });
  // the morning round
  const lines = async (who: number) => (await reminders(db, who, Object.assign(() => new Date(2046, 2, 6, 7, 0, 0), { today: () => DAY })).digest()).lines.map((l) => `${l.title} ${l.detail ?? ''}`).join('|');
  expect(await lines(bob)).not.toMatch(/Surprise|Secret/);
  expect(await lines(ana)).toMatch(/Surprise party planning at 10:00 am\. Leave by/);
  // the voice and Siri answers
  expect(await voice(db, bob, Object.assign(() => new Date(2046, 2, 6, 7, 0, 0), { today: () => DAY })).today()).not.toMatch(/Surprise|Secret/);
  expect(await voice(db, ana, Object.assign(() => new Date(2046, 2, 6, 7, 0, 0), { today: () => DAY })).today()).toMatch(/Surprise party planning/);
  // the assistant's facts, when it is turned on, are the same
  for (const who of [ana, bob]) await assistant(db, who, clock).save({ enabled: true, url: 'http://localhost:11434/v1', model: 'small', areas: ['calendar', 'kitchen'] });
  expect(JSON.stringify(await assistant(db, bob, clock).facts())).not.toMatch(/Surprise|Secret/);
  expect(JSON.stringify(await assistant(db, ana, clock).facts())).toMatch(/Surprise party planning/);
  // Only the one who made it changes the box.
  expect((await a.updateEvent(secret.id, { title: 'Surprise party planning', day: DAY, just_me: false })).just_me).toBe(false);
  expect((await b.between(DAY, 1)).map((e) => e.title)).toContain('Surprise party planning');
  expect((await b.updateEvent(secret.id, { title: 'Surprise party planning', day: DAY, just_me: true })).just_me).toBe(false);
  // Left out on a change, it stays as it was.
  const kept = await a.createEvent({ title: 'Mine', day: DAY, just_me: true });
  expect((await a.updateEvent(kept.id, { title: 'Still mine', day: DAY })).just_me).toBe(true);
});

it('a just-me plan is seen only by the one who made it, and so is the holiday made from it', async () => {
  const a = plans(db, ana, clock);
  const secret = await a.create({ name: 'Anniversary trip', start_day: DAY, just_me: true });
  const shared = await a.create({ name: 'Picnic', start_day: DAY });
  const b = plans(db, bob, clock);
  expect((await b.list()).map((p) => p.name)).toEqual(['Picnic']);
  await expect(b.get(secret.id)).rejects.toEqual(problem(404));
  await expect(b.update(secret.id, { name: 'x', start_day: DAY })).rejects.toEqual(problem(404));
  await expect(b.addItem(secret.id, { kind: 'task', label: 'x' })).rejects.toEqual(problem(404));
  await b.remove(secret.id); // does nothing
  expect((await a.get(secret.id)).just_me).toBe(true);
  expect((await b.get(shared.id)).mine).toBe(false);
  expect((await calendar(db, bob, clock).between(DAY, 1)).map((e) => e.title)).toEqual(['Picnic']);
  expect((await search(db, bob, 'anniversary')).map((r) => r.title)).toEqual([]);
  expect((await planList(db, bob, clock).list()).map((l) => l.name)).toEqual(['Picnic']);
  expect((await planList(db, ana, clock).list()).map((l) => l.name).sort()).toEqual(['Anniversary trip', 'Picnic']);
  const link = (await feedFor(db, (await calendarFeed(db, bob, clock).turnOn(['plan'])).token!, clock))!;
  expect(link).toContain('Picnic');
  expect(link).not.toContain('Anniversary');
  // A copy of a just-me plan is just for its maker, too.
  expect((await a.copy(secret.id, { start_day: '2047-03-06' })).just_me).toBe(true);
  // A holiday is the household's.
  const made = await holidays(db, ana, clock).create({ name: 'Winter gathering', rule: { kind: 'fixed', month: 12, day: 20 } });
  expect((await holidays(db, bob, clock).list()).map((h) => h.name)).toEqual([made.name]);
  expect((await holidays(db, kid, clock).list())).toEqual([]);
});

it('the download holds what a person can see, with the just-me box, and brings it back', async () => {
  const a = calendar(db, ana, clock);
  await a.createEvent({ title: 'Dentist', day: DAY });
  await a.createEvent({ title: 'Secret', day: DAY, just_me: true });
  await calendar(db, bob, clock).createEvent({ title: 'Bob private', day: DAY, just_me: true });
  await calendar(db, bob, clock).createEvent({ title: 'Bob shared', day: DAY });
  await plans(db, ana, clock).create({ name: 'Hidden plan', start_day: DAY, just_me: true });
  await kitchen(db, bob, clock).addGrocery({ label: 'eggs' });
  const zip = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const events = zip.files['events.csv']!;
  expect(events).toContain('Just me');
  expect(events).toContain('Dentist');
  expect(events).toContain('Bob shared');
  expect(events).toContain('Secret');
  expect(events).not.toContain('Bob private');
  expect(zip.files['grocery-list.csv']).toContain('eggs');
  // Into a fresh Life Is, the box comes back.
  const fresh = memoryDb();
  await migrate(fresh);
  const dee = (await fresh.run("INSERT INTO users (username, password_hash, created_at) VALUES ('dee', 'x', 'now')")).lastId;
  const eli = (await fresh.run("INSERT INTO users (username, password_hash, created_at) VALUES ('eli', 'x', 'now')")).lastId;
  const done = await bringInDownload(fresh, dee, zip.files, ['events', 'plans', 'grocery'], clock);
  for (const kind of done.kinds) expect(kind.ok).toBe(true);
  expect((await fresh.all<{ title: string; just_me: number }>('SELECT title, just_me FROM events ORDER BY title')).map((e) => [e.title, e.just_me])).toEqual([['Bob shared', 0], ['Dentist', 0], ['Secret', 1]]);
  expect((await fresh.all<{ name: string; just_me: number }>('SELECT name, just_me FROM plans')).map((p) => [p.name, p.just_me])).toEqual([['Hidden plan', 1]]);
  // The second adult of that house sees the shared ones, not dee's just-me ones; and bringing it in again adds nothing.
  expect((await calendar(fresh, eli, clock).between(DAY, 1)).map((e) => e.title).sort()).toEqual(['Bob shared', 'Dentist']);
  const again = await bringInDownload(fresh, dee, zip.files, ['events', 'plans', 'grocery'], clock);
  expect(again.kinds.map((k) => [k.key, k.fresh])).toEqual([['grocery', 0], ['events', 0], ['plans', 0]]);
  const other = await bringInDownload(fresh, eli, zip.files, ['events', 'grocery'], clock);
  expect(other.kinds.find((k) => k.key === 'grocery')!.fresh).toBe(0); // the household's list already has it
});

it('an older copy upgrades with nothing lost: two adults who each kept their own now see both, with repeats shown twice', async () => {
  // Two adults, each with a grocery line, a pantry shelf and a calendar event of their own, made the way an older copy kept them.
  const rows: [number, string][] = [[ana, 'Milk'], [bob, 'Milk']];
  for (const [who, label] of rows) {
    const ingredient = (await db.run('INSERT INTO ingredients (owner_id, name, key) VALUES (?, ?, ?)', [who, label, label.toLowerCase()])).lastId;
    await db.run('INSERT INTO grocery (owner_id, ingredient_id, label, created_at) VALUES (?, ?, ?, ?)', [who, ingredient, label, 'now']);
    await db.run('INSERT INTO pantry (owner_id, ingredient_id, quantity, unit, updated_at) VALUES (?, ?, 1, NULL, ?)', [who, ingredient, 'now']);
    await db.run('INSERT INTO events (owner_id, title, day, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [who, `Event of ${who}`, DAY, 'now', 'now']);
    await db.run('INSERT INTO plans (owner_id, name, start_day, end_day, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [who, `Plan of ${who}`, DAY, DAY, 'now', 'now']);
  }
  for (const sql of ['DROP TABLE jotting_ties', 'ALTER TABLE events DROP COLUMN repeats', 'ALTER TABLE events DROP COLUMN repeat_until', 'DROP TABLE item_manuals', 'DROP TABLE meter_seen', 'DROP TABLE meter_readings', 'DROP TABLE meters', 'DROP TABLE day_counters', 'DROP TABLE house_wishes', 'DROP TABLE project_templates', 'ALTER TABLE projects DROP COLUMN job_id', 'ALTER TABLE project_steps DROP COLUMN spec', 'ALTER TABLE upkeep_done DROP COLUMN turn_of', 'ALTER TABLE upkeep_jobs DROP COLUMN turn_from', 'ALTER TABLE upkeep_jobs DROP COLUMN turns', 'DROP TABLE recipe_nutrition_skips', 'DROP TABLE food_nutrition', 'ALTER TABLE items DROP COLUMN battery_count', 'ALTER TABLE items DROP COLUMN battery_size', 'ALTER TABLE shopping_trips DROP COLUMN outside_cents', 'ALTER TABLE ingredients DROP COLUMN off_budget', 'ALTER TABLE grocery DROP COLUMN off_budget', 'ALTER TABLE grocery DROP COLUMN kept_on', 'ALTER TABLE grocery DROP COLUMN for_meals', 'DROP TABLE project_steps', 'DROP TABLE media_turns', 'ALTER TABLE media_copies DROP COLUMN due_on', 'DROP TABLE ai_removals', 'ALTER TABLE ai_connections DROP COLUMN may_remove', 'ALTER TABLE ai_connections DROP COLUMN may_edit', 'ALTER TABLE media_copies DROP COLUMN shelf_order', 'ALTER TABLE money_entries DROP COLUMN refund', 'ALTER TABLE upkeep_jobs DROP COLUMN due_day', 'ALTER TABLE users DROP COLUMN turned_off_at', 'DROP TABLE helper_gives', 'ALTER TABLE helper_shares DROP COLUMN scoped', 'DROP TABLE allergen_swaps', 'DROP TABLE allergen_words', 'DROP TABLE allergen_watch', 'ALTER TABLE ingredients DROP COLUMN allergen_checked_on', 'ALTER TABLE ingredients DROP COLUMN allergen_found', 'ALTER TABLE ingredients DROP COLUMN allergen_text', 'ALTER TABLE places DROP COLUMN map_cols', 'ALTER TABLE places DROP COLUMN map_rows', 'ALTER TABLE places DROP COLUMN map_x', 'ALTER TABLE places DROP COLUMN map_y', 'ALTER TABLE places DROP COLUMN map_w', 'ALTER TABLE places DROP COLUMN map_h', 'DROP TABLE preserve_supplies', 'DROP TABLE preserve_batches', 'ALTER TABLE ingredients DROP COLUMN snap', 'ALTER TABLE media DROP COLUMN grown_ups', 'ALTER TABLE media_copies DROP COLUMN lent_member', 'DROP TABLE item_donations', 'ALTER TABLE ai_connections DROP COLUMN may_change_wishlist', 'DROP TABLE donate_places', 'DROP TABLE recipe_stars', 'ALTER TABLE recipes DROP COLUMN go_to', 'ALTER TABLE items DROP COLUMN needs_name', 'ALTER TABLE ingredients DROP COLUMN needs_name', 'DROP TABLE aisle_ticks', 'DROP TABLE wishlist_items', 'ALTER TABLE prices DROP COLUMN per_lb_cents', 'ALTER TABLE grocery DROP COLUMN home_ok', 'DROP TABLE trip_items', 'ALTER TABLE ai_connections DROP COLUMN may_trash_pantry', 'DROP TABLE next_trip_items', 'ALTER TABLE grocery DROP COLUMN put_away', 'ALTER TABLE shopping_trips DROP COLUMN card_off', 'ALTER TABLE shopping_trips DROP COLUMN card_day', 'ALTER TABLE shopping_trips DROP COLUMN card', 'ALTER TABLE grocery DROP COLUMN treat', 'ALTER TABLE grocery DROP COLUMN taxable', 'ALTER TABLE ingredients DROP COLUMN treat', 'ALTER TABLE ingredients DROP COLUMN taxable', 'ALTER TABLE meal_plan DROP COLUMN leftover_id', 'DROP TABLE leftovers', 'DROP TABLE webhook_reminders', 'DROP TABLE api_keys', 'DROP TABLE webhook_deliveries', 'DROP TABLE webhooks', 'DROP TABLE trash', 'DROP TABLE recipe_cooked', 'DROP TABLE thing_links', 'DROP TABLE cooking_step_fixes', 'DROP TABLE cooking_places', 'ALTER TABLE pantry DROP COLUMN frozen_on', 'DROP TABLE pantry_batches', 'ALTER TABLE pantry DROP COLUMN opened_on', 'ALTER TABLE pantry DROP COLUMN thawed_on', 'ALTER TABLE ai_connections DROP COLUMN may_tidy_groceries', 'ALTER TABLE ai_connections DROP COLUMN may_change_pantry', 'DROP TABLE ingredient_measures', 'DROP TABLE ingredient_names', 'ALTER TABLE ingredients DROP COLUMN never_buy', 'ALTER TABLE ingredients DROP COLUMN staple', 'ALTER TABLE meal_plan DROP COLUMN meal_name_id', 'ALTER TABLE meal_plan DROP COLUMN any_time', 'ALTER TABLE meal_plan DROP COLUMN leftover', 'ALTER TABLE meal_plan DROP COLUMN note', 'ALTER TABLE recipes DROP COLUMN rating', 'ALTER TABLE recipes DROP COLUMN nutrition', 'DROP TABLE meal_names', 'DROP TABLE food_suggestions', 'ALTER TABLE prep_steps DROP COLUMN remind', 'ALTER TABLE pantry DROP COLUMN place_id', 'ALTER TABLE pantry DROP COLUMN about', 'DROP TABLE item_safe_for', 'ALTER TABLE kinds DROP COLUMN ready', 'ALTER TABLE kinds DROP COLUMN safe_for', 'ALTER TABLE kind_fields DROP COLUMN shown_for', 'ALTER TABLE upkeep_jobs DROP COLUMN made_on', 'ALTER TABLE money_goals DROP COLUMN made_on', 'DROP TABLE kid_services', 'ALTER TABLE events DROP COLUMN just_me', 'ALTER TABLE plans DROP COLUMN just_me', 'PRAGMA user_version = 88']) await db.run(sql);
  expect(await migrate(db)).toBe(LATEST);
  // Every row is still there, under the one who added it.
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM grocery'))!.n).toBe(2);
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM events WHERE just_me = 0'))!.n).toBe(2);
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM plans WHERE just_me = 0'))!.n).toBe(2);
  for (const who of [ana, bob]) {
    const k = kitchen(db, who, clock);
    expect((await k.listGrocery()).map((g) => g.label)).toEqual(['Milk', 'Milk']);
    expect((await k.listPantry()).items.map((p) => p.name)).toEqual(['Milk', 'Milk']);
    expect((await calendar(db, who, clock).between(DAY, 1)).map((e) => e.title).sort()).toEqual([`Event of ${ana}`, `Event of ${bob}`, `Plan of ${ana}`, `Plan of ${bob}`]);
  }
  // And a kid still sees none of it.
  expect(await kitchen(db, kid, clock).listGrocery()).toEqual([]);
});
