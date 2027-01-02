/** Household people: children and pets shared by every adult, people in charge, and joining two copies of the same child or pet. */
import { beforeEach, expect, it } from 'vitest';
import { care } from '../src/care.ts';
import type { Db } from '../src/db.ts';
import { bringInDownload, exportEverything, splitDownload } from '../src/exportAll.ts';
import { household } from '../src/household.ts';
import { medicines } from '../src/medicines.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { pets } from '../src/pets.ts';
import { upkeep } from '../src/upkeep.ts';
import { memoryDb } from './memoryDb.ts';

let db: Db;
let ana: number;
let bob: number;
const clock = Object.assign(() => new Date(Date.UTC(2046, 2, 5, 10, 0, 0)), { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });

async function adult(name: string, inCharge: boolean): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, is_admin, in_charge, created_at) VALUES (?, 'x', ?, ?, 'now')", [name, inCharge ? 1 : 0, inCharge ? 1 : 0])).lastId;
}
/** What the page does when it adds a child: the chore routes, as that adult. */
const kids = (who: number) => upkeep(db, who, clock);

beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  ana = await adult('ana', true); // the one that set up Life Is
  bob = await adult('bob', false);
});

it('two adults see the same child and pet, and any adult adds or renames one', async () => {
  await kids(ana).addMember('Hank');
  const rex = await pets(db, ana, clock).create({ name: 'Rex', species: 'dog' });
  expect((await kids(bob).members()).map((m) => m.name)).toEqual(['Hank']);
  expect((await pets(db, bob, clock).list()).map((p) => p.name)).toEqual(['Rex']);
  expect((await pets(db, bob, clock).get(rex.id)).name).toBe('Rex');
  // The second adult adds one, and the first sees it. The same name is refused, whoever added it.
  await kids(bob).addMember('Loretta');
  expect((await kids(ana).members()).map((m) => m.name)).toEqual(['Hank', 'Loretta']);
  await expect(kids(bob).addMember('hank')).rejects.toEqual(problem(409));
  // Renaming works from either sign-in, and keeps the name unique.
  const hank = (await kids(ana).members()).find((m) => m.name === 'Hank')!;
  expect((await kids(bob).renameMember(hank.id, 'Henry')).map((m) => m.name)).toEqual(['Henry', 'Loretta']);
  await expect(kids(ana).renameMember(hank.id, 'loretta')).rejects.toEqual(problem(409));
  await expect(kids(ana).renameMember(9999, 'Nobody')).rejects.toEqual(problem(404));
  expect((await pets(db, bob, clock).update(rex.id, { name: 'Rexy', species: 'dog' })).name).toBe('Rexy');
  expect((await pets(db, ana, clock).list()).map((p) => p.name)).toEqual(['Rexy']);
  // A chore for the child is made by either adult.
  const chore = await kids(bob).create({ name: 'Tidy up', kind: 'chore', points: 2, assigned_member: hank.id });
  expect(chore.member).toMatchObject({ id: hank.id });
});

it('only a person in charge removes a child or pet', async () => {
  await kids(ana).addMember('Hank');
  const rex = await pets(db, ana, clock).create({ name: 'Rex', species: 'dog' });
  const hank = (await kids(bob).members())[0]!;
  await expect(kids(bob).removeMember(hank.id)).rejects.toEqual(problem(403));
  await expect(pets(db, bob, clock).remove(rex.id)).rejects.toEqual(problem(403));
  expect((await kids(ana).members()).map((m) => m.name)).toEqual(['Hank']);
  expect((await pets(db, ana, clock).list()).length).toBe(1);
  // Once Bob is a person in charge too, he can.
  await household(db, ana).setInCharge(bob, true);
  expect(await kids(bob).removeMember(hank.id)).toEqual([]);
  await pets(db, bob, clock).remove(rex.id);
  expect(await pets(db, ana, clock).list()).toEqual([]);
});

it('there can be several people in charge and never none: the last one cannot step down', async () => {
  const list = await household(db, ana).adults();
  expect(list.map((a) => [a.name, a.in_charge, a.you])).toEqual([['ana', true, true], ['bob', false, false]]);
  // The only person in charge is refused, in words, and stays in charge.
  await expect(household(db, ana).setInCharge(ana, false)).rejects.toMatchObject({ status: 409, message: expect.stringContaining('only person in charge') });
  expect((await household(db, ana).adults())[0]!.in_charge).toBe(true);
  // Someone who is not in charge cannot make themselves, or anyone, a person in charge.
  await expect(household(db, bob).setInCharge(bob, true)).rejects.toEqual(problem(403));
  // A person in charge makes another; now either may step down, but not both.
  await household(db, ana).setInCharge(bob, true);
  expect((await household(db, ana).adults()).map((a) => a.in_charge)).toEqual([true, true]);
  expect((await household(db, ana).setInCharge(ana, false)).map((a) => a.in_charge)).toEqual([false, true]);
  await expect(household(db, bob).setInCharge(bob, false)).rejects.toEqual(problem(409));
  // Nobody can take the last one's place away from them, either.
  await expect(household(db, bob).setInCharge(ana, true)).resolves.toBeTruthy();
  await household(db, bob).setInCharge(ana, false);
  await expect(household(db, bob).setInCharge(bob, false)).rejects.toEqual(problem(409));
  await expect(household(db, bob).setInCharge(9999, true)).rejects.toEqual(problem(404));
});

it('a person cared for stays private to whoever added them', async () => {
  const mom = await care(db, ana, clock).create({ name: 'Mom' });
  expect(mom.name).toBe('Mom');
  expect((await kids(bob).members()).map((m) => m.name)).toEqual([]);
  expect((await household(db, bob).people()).map((p) => p.name)).toEqual([]);
  expect(await care(db, bob, clock).list()).toEqual({ mine: [], shared: [] });
  // A child of the same name is another person, not the one cared for.
  await kids(ana).addMember('Mom');
  expect((await household(db, ana).people()).map((p) => p.name)).toEqual(['Mom']);
});

it('offers to join two copies of the same child or pet, and joins them only when asked', async () => {
  // Each adult already had their own Hank and their own Rex (as when two sign-ins were kept apart).
  const member = async (who: number, name: string) => (await db.run('INSERT INTO household_members (owner_id, name, created_at, shared) VALUES (?, ?, ?, 1)', [who, name, 'now'])).lastId;
  const pet = async (who: number, name: string, species: string | null, breed: string | null) => (await db.run('INSERT INTO pets (owner_id, name, species, breed, created_at, updated_at, shared) VALUES (?, ?, ?, ?, ?, ?, 1)', [who, name, species, breed, 'now', 'now'])).lastId;
  const hankA = await member(ana, 'Hank');
  const hankB = await member(bob, 'hank');
  await member(bob, 'Only Bob');
  const rexA = await pet(ana, 'Rex', 'dog', null);
  const rexB = await pet(bob, 'Rex', 'dog', 'Lab');
  await pet(bob, 'Goldie', 'fish', null);
  await pet(ana, 'Goldie', 'cat', null); // the same name, but not the same kind of animal
  const offers = await household(db, ana).joinOffers();
  expect(offers.map((o) => [o.kind, o.keep, o.drop, o.sentence])).toEqual([
    ['person', hankA, hankB, 'You and bob both have Hank. Join them into one?'],
    ['pet', rexA, rexB, 'You and bob both have Rex. Join them into one?'],
  ]);
  expect((await household(db, bob).joinOffers()).map((o) => o.sentence)).toEqual(['You and ana both have Hank. Join them into one?', 'You and ana both have Rex. Join them into one?']);
  // Nothing is joined by itself, and a pair that is not offered cannot be joined.
  expect((await household(db, ana).people()).length).toBe(7);
  await expect(household(db, ana).join('person', hankA, hankA)).rejects.toEqual(problem(404));
  await expect(household(db, ana).join('person', 9998, 9999)).rejects.toEqual(problem(404));

  // Things that point at the copies, from both adults.
  const chore = await kids(ana).create({ name: 'Tidy up', kind: 'chore', points: 2, assigned_member: hankA });
  const bobChore = await kids(bob).create({ name: 'Dishes', kind: 'chore', points: 1, assigned_member: hankB });
  await kids(bob).done(bobChore.id, { by_member: hankB });
  const syrup = await medicines(db, bob, clock).create({ name: 'Cough syrup', for_member: hankB });
  const pill = await medicines(db, bob, clock).create({ name: 'Heart pill', for_pet: rexB });
  await pets(db, bob, clock).addWeight(rexB, { value: 60, unit: 'lb' });
  await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'allowance_paid', ?)", [bob, JSON.stringify({ [String(hankB)]: { through: '2046-03-01', payments: [] } })]);

  // Keep apart: the offer goes away for this adult only, and the other one still sees it.
  await household(db, ana).keepApart('pet', rexA, rexB);
  expect((await household(db, ana).joinOffers()).map((o) => o.kind)).toEqual(['person']);
  expect((await household(db, bob).joinOffers()).map((o) => o.kind)).toEqual(['person', 'pet']);
  expect((await household(db, ana).people()).length).toBe(7);

  // A movie Hank has, and that it went out to him.
  const movie = (await db.run("INSERT INTO media (owner_id, type, title, created_at, updated_at) VALUES (?, 'film', 'Up', '2046-03-01', '2046-03-01')", [bob])).lastId;
  const copy = (await db.run("INSERT INTO media_copies (media_id, format, lent_to, lent_on, lent_member, created_at) VALUES (?, 'DVD', 'hank', '2046-03-01', ?, '2046-03-01')", [movie, hankB])).lastId;
  await db.run("INSERT INTO media_turns (media_id, copy_id, format, person, member_id, from_day, created_at) VALUES (?, ?, 'DVD', 'hank', ?, '2046-03-01', '2046-03-01')", [movie, copy, hankB]);
  // Join: the older copy is kept and everything moves over to it.
  await household(db, bob).join('person', hankA, hankB);
  await household(db, bob).join('pet', rexA, rexB);
  expect(await db.get('SELECT lent_member FROM media_copies WHERE id = ?', [copy])).toEqual({ lent_member: hankA });
  expect(await db.get('SELECT member_id FROM media_turns WHERE copy_id = ?', [copy])).toEqual({ member_id: hankA });
  expect((await kids(ana).members()).map((m) => m.name)).toEqual(['Hank', 'Only Bob']);
  expect((await pets(db, ana, clock).list()).map((p) => [p.name, p.species, p.breed ?? null]).sort()).toEqual([['Goldie', 'cat', null], ['Goldie', 'fish', null], ['Rex', 'dog', 'Lab']]);
  expect((await kids(ana).get(chore.id)).member).toMatchObject({ id: hankA });
  expect((await kids(bob).get(bobChore.id)).member).toMatchObject({ id: hankA });
  expect((await db.get<{ done_member: number }>('SELECT done_member FROM upkeep_done WHERE job_id = ?', [bobChore.id]))!.done_member).toBe(hankA);
  expect((await db.get<{ for_member: number }>('SELECT for_member FROM medicines WHERE id = ?', [syrup.id]))!.for_member).toBe(hankA);
  expect((await db.get<{ for_pet: number }>('SELECT for_pet FROM medicines WHERE id = ?', [pill.id]))!.for_pet).toBe(rexA);
  expect((await pets(db, ana, clock).get(rexA)).weights.map((w) => w.value)).toEqual([60]);
  const paid = JSON.parse((await db.get<{ value: string }>("SELECT value FROM user_settings WHERE user_id = ? AND key = 'allowance_paid'", [bob]))!.value);
  expect(Object.keys(paid)).toEqual([String(hankA)]);
  expect(await household(db, ana).joinOffers()).toEqual([]);
});

it('the download carries who is shared, and an older download still comes back as the household\'s', async () => {
  await kids(ana).addMember('Hank');
  await pets(db, ana, clock).create({ name: 'Rex', species: 'dog' });
  const zip = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  expect(zip.files['household.csv']).toContain('Shared by the whole household');
  expect(zip.files['household.csv']).toContain('Hank,0,0,Yes');
  expect(zip.files['pets.csv']).toContain('Shared by the whole household');
  expect(zip.files['pets.csv']).toMatch(/Rex,dog,.*,Yes/);
  expect(zip.files['settings.csv']).toContain('A person in charge of the household,Yes');
  // Bob sees the household's child and pet in his own download too, and is not a person in charge.
  const his = await splitDownload((await exportEverything(db, bob, clock)).bytes);
  expect(his.files['household.csv']).toContain('Hank,0,0,Yes');
  expect(his.files['settings.csv']).toContain('A person in charge of the household,No');

  // A download from before has no such column: what comes back is the household's, and nobody becomes a person in charge from it.
  const old = {
    'household.csv': 'Name,Chores done,Points earned\r\nLeo,0,0\r\n',
    'pets.csv': 'Name,Kind of animal,Breed,Born on,Microchip number,Vet,Vet phone,Food,Notes,Photo file\r\nMitt,cat,,,,,,,,\r\n',
    'README.txt': 'Everything you keep in Life Is',
  };
  const carol = await adult('carol', false);
  const done = await bringInDownload(db, carol, old, ['household', 'pets'], clock);
  for (const k of done.kinds) expect(k.ok, `${k.key}: ${k.problem}`).toBe(true);
  expect((await kids(ana).members()).map((m) => m.name)).toEqual(['Hank', 'Leo']);
  expect((await pets(db, ana, clock).list()).map((p) => p.name)).toEqual(['Mitt', 'Rex']);
  expect((await household(db, carol).adults()).find((a) => a.you)!.in_charge).toBe(false);
  // The same file again adds nothing, even to another adult.
  const again = await bringInDownload(db, bob, old, ['household', 'pets'], clock);
  expect(again.kinds.map((k) => [k.key, k.fresh, k.already])).toEqual([['household', 0, 1], ['pets', 0, 1]]);
});

it('an older copy of Life Is upgrades: children and pets become the household\'s, a person cared for does not, the first sign-in is in charge', async () => {
  const mom = await care(db, ana, clock).create({ name: 'Mom' });
  await kids(ana).addMember('Hank');
  await pets(db, bob, clock).create({ name: 'Rex' });
  for (const sql of ['DROP TABLE jotting_ties', 'ALTER TABLE events DROP COLUMN repeats', 'ALTER TABLE events DROP COLUMN repeat_until', 'DROP TABLE item_manuals', 'DROP TABLE meter_seen', 'DROP TABLE meter_readings', 'DROP TABLE meters', 'DROP TABLE day_counters', 'DROP TABLE house_wishes', 'DROP TABLE project_templates', 'ALTER TABLE projects DROP COLUMN job_id', 'ALTER TABLE project_steps DROP COLUMN spec', 'ALTER TABLE upkeep_done DROP COLUMN turn_of', 'ALTER TABLE upkeep_jobs DROP COLUMN turn_from', 'ALTER TABLE upkeep_jobs DROP COLUMN turns', 'DROP TABLE recipe_nutrition_skips', 'DROP TABLE food_nutrition', 'ALTER TABLE items DROP COLUMN battery_count', 'ALTER TABLE items DROP COLUMN battery_size', 'ALTER TABLE shopping_trips DROP COLUMN outside_cents', 'ALTER TABLE ingredients DROP COLUMN off_budget', 'ALTER TABLE grocery DROP COLUMN off_budget', 'ALTER TABLE grocery DROP COLUMN kept_on', 'ALTER TABLE grocery DROP COLUMN for_meals', 'DROP TABLE project_steps', 'DROP TABLE media_turns', 'ALTER TABLE media_copies DROP COLUMN due_on', 'DROP TABLE ai_removals', 'ALTER TABLE ai_connections DROP COLUMN may_remove', 'ALTER TABLE ai_connections DROP COLUMN may_edit', 'ALTER TABLE media_copies DROP COLUMN shelf_order', 'ALTER TABLE money_entries DROP COLUMN refund', 'ALTER TABLE upkeep_jobs DROP COLUMN due_day', 'ALTER TABLE users DROP COLUMN turned_off_at', 'DROP TABLE allergen_swaps', 'DROP TABLE allergen_words', 'DROP TABLE allergen_watch', 'ALTER TABLE ingredients DROP COLUMN allergen_checked_on', 'ALTER TABLE ingredients DROP COLUMN allergen_found', 'ALTER TABLE ingredients DROP COLUMN allergen_text', 'ALTER TABLE places DROP COLUMN map_cols', 'ALTER TABLE places DROP COLUMN map_rows', 'ALTER TABLE places DROP COLUMN map_x', 'ALTER TABLE places DROP COLUMN map_y', 'ALTER TABLE places DROP COLUMN map_w', 'ALTER TABLE places DROP COLUMN map_h', 'DROP TABLE preserve_supplies', 'DROP TABLE preserve_batches', 'ALTER TABLE ingredients DROP COLUMN snap', 'ALTER TABLE media DROP COLUMN grown_ups', 'ALTER TABLE media_copies DROP COLUMN lent_member', 'DROP TABLE item_donations', 'ALTER TABLE ai_connections DROP COLUMN may_change_wishlist', 'DROP TABLE donate_places', 'DROP TABLE recipe_stars', 'ALTER TABLE recipes DROP COLUMN go_to', 'ALTER TABLE items DROP COLUMN needs_name', 'ALTER TABLE ingredients DROP COLUMN needs_name', 'DROP TABLE aisle_ticks', 'DROP TABLE wishlist_items', 'ALTER TABLE prices DROP COLUMN per_lb_cents', 'ALTER TABLE grocery DROP COLUMN home_ok', 'DROP TABLE trip_items', 'ALTER TABLE ai_connections DROP COLUMN may_trash_pantry', 'DROP TABLE next_trip_items', 'ALTER TABLE grocery DROP COLUMN put_away', 'ALTER TABLE shopping_trips DROP COLUMN card_off', 'ALTER TABLE shopping_trips DROP COLUMN card_day', 'ALTER TABLE shopping_trips DROP COLUMN card', 'ALTER TABLE grocery DROP COLUMN treat', 'ALTER TABLE grocery DROP COLUMN taxable', 'ALTER TABLE ingredients DROP COLUMN treat', 'ALTER TABLE ingredients DROP COLUMN taxable', 'ALTER TABLE meal_plan DROP COLUMN leftover_id', 'DROP TABLE leftovers', 'DROP TABLE webhook_reminders', 'DROP TABLE api_keys', 'DROP TABLE webhook_deliveries', 'DROP TABLE webhooks', 'DROP TABLE trash', 'DROP TABLE recipe_cooked', 'DROP TABLE thing_links', 'DROP TABLE cooking_step_fixes', 'DROP TABLE cooking_places', 'ALTER TABLE pantry DROP COLUMN frozen_on', 'DROP TABLE pantry_batches', 'ALTER TABLE pantry DROP COLUMN opened_on', 'ALTER TABLE pantry DROP COLUMN thawed_on', 'ALTER TABLE ai_connections DROP COLUMN may_tidy_groceries', 'ALTER TABLE ai_connections DROP COLUMN may_change_pantry', 'DROP TABLE ingredient_measures', 'DROP TABLE ingredient_names', 'ALTER TABLE ingredients DROP COLUMN never_buy', 'ALTER TABLE ingredients DROP COLUMN staple', 'ALTER TABLE meal_plan DROP COLUMN meal_name_id', 'ALTER TABLE meal_plan DROP COLUMN any_time', 'ALTER TABLE meal_plan DROP COLUMN leftover', 'ALTER TABLE meal_plan DROP COLUMN note', 'ALTER TABLE recipes DROP COLUMN rating', 'ALTER TABLE recipes DROP COLUMN nutrition', 'DROP TABLE meal_names', 'DROP TABLE food_suggestions', 'ALTER TABLE prep_steps DROP COLUMN remind', 'ALTER TABLE pantry DROP COLUMN place_id', 'ALTER TABLE pantry DROP COLUMN about', 'DROP TABLE item_safe_for', 'ALTER TABLE kinds DROP COLUMN ready', 'ALTER TABLE kinds DROP COLUMN safe_for', 'ALTER TABLE kind_fields DROP COLUMN shown_for', 'ALTER TABLE upkeep_jobs DROP COLUMN made_on', 'ALTER TABLE money_goals DROP COLUMN made_on', 'DROP TABLE kid_services', 'DROP TABLE helper_gives', 'DROP TABLE helper_shares', 'ALTER TABLE users DROP COLUMN kind', 'ALTER TABLE users DROP COLUMN member_id', 'ALTER TABLE users DROP COLUMN ends_on', 'ALTER TABLE users DROP COLUMN made_by', 'ALTER TABLE household_members DROP COLUMN shared', 'ALTER TABLE pets DROP COLUMN shared', 'ALTER TABLE users DROP COLUMN in_charge', 'ALTER TABLE events DROP COLUMN just_me', 'ALTER TABLE plans DROP COLUMN just_me', 'PRAGMA user_version = 86']) await db.run(sql);
  expect(mom.name).toBe('Mom');
  expect(await migrate(db)).toBe(LATEST);
  expect((await db.all<{ name: string; shared: number }>('SELECT name, shared FROM household_members ORDER BY name')).map((m) => [m.name, m.shared])).toEqual([['Hank', 1], ['Mom', 0]]);
  expect((await db.all<{ shared: number }>('SELECT shared FROM pets')).map((p) => p.shared)).toEqual([1]);
  expect((await db.all<{ in_charge: number }>('SELECT in_charge FROM users ORDER BY id')).map((u) => u.in_charge)).toEqual([1, 0]);
});

it('joining two copies of a child keeps them in the turns of a chore, once', async () => {
  const add = async (who: number, name: string) => (await db.run('INSERT INTO household_members (owner_id, name, shared, created_at) VALUES (?, ?, 1, ?)', [who, name, 'now'])).lastId;
  const a = await add(ana, 'Hank'), b = await add(bob, 'hank'), l = await add(ana, 'Loretta');
  const chore = await kids(ana).create({ name: 'Dust', kind: 'chore', turns: [`m${b}`, `m${l}`] });
  await household(db, ana).join('person', a, b);
  const after = await kids(ana).get(chore.id);
  expect(after.turns?.map((t) => t.key)).toEqual([`m${a}`, `m${l}`]);
  expect((await kids(ana).done(chore.id, {})).job.member?.id).toBe(l);
});
