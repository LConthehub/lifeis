/** Download everything, and bring it back in part by part: open files, only the person's own, nothing secret, never overwriting. */
import { beforeEach, expect, it } from 'vitest';
import type { Db } from '../src/db.ts';
import { bringInDownload, bringInPictures, csvField, csvText, exportEverything, KINDS, lookAtDownload, makeZip, readmeSentences, readZip, splitDownload, type PictureIn } from '../src/exportAll.ts';
import { SPANISH } from '../src/exportAllEs.ts';
import { allergies } from '../src/allergens.ts';
import { cookingMode } from '../src/cookingMode.ts';
import { inventory } from '../src/inventory.ts';
import { roomMap } from '../src/roomMap.ts';
import { kitchen } from '../src/kitchen.ts';
import { calendar } from '../src/calendar.ts';
import { licenses } from '../src/licenses.ts';
import { manual } from '../src/manual.ts';
import { media } from '../src/media.ts';
import { LATEST, migrate } from '../src/migrations.ts';
import { budget } from '../src/budget.ts';
import { goals } from '../src/goals.ts';
import { money } from '../src/money.ts';
import { pets } from '../src/pets.ts';
import { prep } from '../src/prep.ts';
import { holidays } from '../src/holidays.ts';
import { outdoorTrips } from '../src/outdoorTrips.ts';
import { plans } from '../src/plans.ts';
import { pots } from '../src/pots.ts';
import { splits } from '../src/splits.ts';
import { projects } from '../src/projects.ts';
import { tags as tagsOf } from '../src/tags.ts';
import { upkeep } from '../src/upkeep.ts';
import { signins } from '../src/signins.ts';
import { shopping } from '../src/shopping.ts';
import { memoryDb } from './memoryDb.ts';
import { SETS, ready } from './ready.ts';

let db: Db;
let time = new Date(2046, 2, 5, 10, 0, 0);
const clock = Object.assign(() => time, { today: () => '2046-03-05' });
const problem = (status: number) => expect.objectContaining({ name: 'Problem', status });
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 9, 9, 9]);

/** A kid's own sign-in keeps its own records apart (adults share the kitchen and calendar), so the tests that need "another person" use one. */
async function person(name: string, kind: 'adult' | 'kid' = 'adult'): Promise<number> {
  return (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES (?, 'x', ?, 'now')", [name, kind])).lastId;
}

/** Some of every kind of record, made with the real functions. */
async function fill(owner: number, tag = '') {
  const cook = kitchen(db, owner, clock);
  const stuff = inventory(db, owner, clock);
  const jobs = upkeep(db, owner, clock);
  const soup = await cook.createRecipe({ title: `Leek soup${tag}`, description: 'Warm', servings: 4, prep_minutes: 10, cook_minutes: 30, tags: ['winter', 'soup'], source_url: 'https://example.org/soup',
    ingredients_text: `# Base\n3 leeks\n1 lb potatoes${tag}`, steps_text: 'Chop it all.\n\nSimmer for half an hour, then, if you like, blend.', notes: 'Better the next day', equipment: [{ label: 'Big pot', quantity: 1 }] });
  await cook.addPlan({ day: '2046-03-06', meal: 'dinner', recipe_id: soup.id, servings: 4 });
  await cook.addPlan({ day: '2046-03-07', meal: 'lunch', title: 'Leftovers' });
  await cook.addGrocery({ label: `Milk${tag}`, quantity: 2, unit: 'l' });
  await cook.savePantry({ name: `Flour${tag}`, quantity: 2, unit: 'kg', location: 'pantry', expires_on: '2047-01-01' });

  await stuff.createPlace({ name: `Sewing room${tag}` });
  const room = (await stuff.createPlace({ name: `Hall${tag}` })).find((p) => p.name === `Sewing room${tag}`)!;
  const shelf = (await stuff.createPlace({ name: 'Shelf 2', parent_id: room.id })).find((p) => p.name === 'Shelf 2')!;
  const kinds = await stuff.createKind({ name: `Fabric${tag}`, icon: '🧵', unit: 'yd', activity: 'Sewing', fields: [{ name: 'Width', type: 'number', unit: 'in' }, { name: 'Color', type: 'choice', choices: ['Red', 'Blue'] }, { name: 'Washed', type: 'yesno' }] });
  const fabric = kinds.find((k) => k.name === `Fabric${tag}`)!;
  const thing = await stuff.createItem({ kind_id: fabric.id, name: `Blue linen${tag}`, quantity: 3, unit: 'yd', place_id: shelf.id, note: 'For the curtains, "lined"', activities: ['Sewing', 'Home'],
    values: { [String(fabric.fields[0]!.id)]: 54, [String(fabric.fields[1]!.id)]: 'Blue', [String(fabric.fields[2]!.id)]: true },
    records: { bought_on: '2045-12-24', bought_at: 'Fabric Barn', price_cents: 4599, value_cents: 5000, model: 'L-54', serial: 'SN-1', warranty_until: '2047-12-24' }, barcode: '012345678905' });
  await stuff.setPhoto(thing.id, PNG);
  await stuff.addDocument(thing.id, { kind: 'receipt', name: 'Receipt', bytes: PDF });
  const wrench = await stuff.createItem({ kind_id: fabric.id, name: `Wrench${tag}`, quantity: 1 });

  const dog = await pets(db, owner, clock).create({ name: `Rex${tag}`, species: 'Dog', breed: 'Lab', born_on: '2040-05-01', microchip: '9851', vet_name: 'Dr. Ames', vet_phone: '555-0100', food: 'Kibble' });
  await pets(db, owner, clock).addWeight(dog.id, { value: 60, unit: 'lb', day: '2046-01-01' });
  await pets(db, owner, clock).addCare(dog.id, { name: `Heartworm pill${tag}`, every_n: 1, every_unit: 'month', last_done: '2046-02-01' });
  await db.run('UPDATE pets SET photo_type = ?, photo = ? WHERE id = ?', ['image/png', PNG, dog.id]);

  await jobs.addMember(`Dana${tag}`);
  const members = await db.all<{ id: number }>('SELECT id FROM household_members WHERE owner_id = ?', [owner]);
  const job = await jobs.create({ name: `Oil the machine${tag}`, activity: 'Sewing', item_id: thing.id, every_n: 3, every_unit: 'month', steps: 'Open the cover', tools: [wrench.id], supplies: [{ item_id: wrench.id, quantity: 2, unit: 'oz' }], last_done: { day: '2045-12-01' } });
  await jobs.done(job.id, { day: '2046-02-01', minutes: 15, note: 'Smooth' });
  await jobs.create({ name: `Take out the trash${tag}`, kind: 'chore', points: 3, every_n: 1, every_unit: 'week', assigned_member: members[0]!.id });
  await jobs.create({ name: `Electric bill${tag}`, kind: 'bill', amount_cents: 12050, every_n: 1, every_unit: 'month', first_due: '2046-03-20' });

  await manual(db, owner, clock).addEntry({ section: 'emergency', title: `Water shut-off${tag}`, body: 'Under the sink', place_id: room.id, private: true });
  await licenses(db, owner, clock).create({ name: `Driver's license${tag}`, category: 'Driving', holder: 'Dana', number: `D123-4567-${tag || '0'}`, issuer: 'DMV', issued_on: '2042-04-04', expires_on: '2050-04-04' });

  const film = await media(db, owner, clock).create({ type: 'film', title: `Alien${tag}`, creator: 'Ridley Scott', year: 1979, genres: ['Horror', 'Sci-Fi'], minutes: 117, note: 'Watch in the dark' },
    { format: 'Blu-ray', place_id: shelf.id, pieces: 2, lent_to: 'Sam', lent_on: '2046-02-02', link: 'https://example.org/alien' });
  await media(db, owner, clock).log(film.id, { day: '2046-01-10', note: 'With Sam' });
  await db.run("INSERT INTO media_covers (media_id, type, bytes) VALUES (?, 'image/png', ?)", [film.id, PNG]);

  await calendar(db, owner, clock).createEvent({ title: `Dentist${tag}`, day: '2046-03-09', time: '09:30', note: 'Bring the card' });
  await calendar(db, owner, clock).createEvent({ title: `Mom's birthday${tag}`, day: '2046-04-01', yearly: true } as never);

  const spend = money(db, owner, clock);
  const groceries = await spend.addCategory({ name: `Groceries${tag}`, monthly_cents: 40000 });
  await spend.addEntry({ label: `Corner shop${tag}`, cents: 1234, day: '2046-03-02', category_id: groceries.id, note: 'Milk & eggs' });
  await spend.addEntry({ label: `Mystery${tag}`, cents: 500, day: '2046-03-03' });
  await budget(db, owner, clock).addIncome({ name: `Paycheck${tag}`, cents: 150000, every: 'biweekly', start_day: '2046-03-02' });
  const rainy = await budget(db, owner, clock).addGoal({ name: `Rainy day${tag}`, target_cents: 100000, by_day: '2046-12-31' });
  await budget(db, owner, clock).putAside(rainy.id, { day: '2046-03-04', cents: 20000 });
  await budget(db, owner, clock).putAside(rainy.id, { day: '2046-03-05', cents: -2550 });

  // The parts that are only written out: projects, plans, prices and coupons.
  const project = await projects(db, owner, clock).createProject({ name: `Curtains${tag}`, activity: 'Sewing', status: 'active' });
  await projects(db, owner, clock).addLine(project.id, { item_id: thing.id, quantity: 2 });
  await projects(db, owner, clock).addSession(project.id, { day: '2046-03-01', minutes: 90, note: 'Cut' });
  await projects(db, owner, clock).addCost(project.id, { label: 'Thread', planned_cents: 500, actual_cents: 450 });
  await projects(db, owner, clock).addStep(project.id, 'Cut the cloth');
  const hemmed = (await projects(db, owner, clock).addStep(project.id, 'Hem the edges')).steps[1]!;
  await projects(db, owner, clock).checkStep(hemmed.id, true);
  await projects(db, owner, clock).keepPicture(project.id, PNG, 'mine', 'The hem');
  await projects(db, owner, clock).linkPicture(project.id, '8a5c3e5e-1c2d-4c7e-9b1a-2f3d4e5f6a7b', 'idea', 'Pleats');
  const plan = await plans(db, owner, clock).create({ name: `Beach week${tag}`, start_day: '2046-07-01', end_day: '2046-07-07', note: 'Pack sunscreen' });
  await plans(db, owner, clock).addItem(plan.id, { kind: 'task', label: 'Book the car' });
  await db.run("INSERT INTO plan_photos (plan_id, source, type, bytes, caption, sort_order, created_at) VALUES (?, 'kept', 'image/png', ?, 'Us', 0, 'now')", [plan.id, PNG]);
  await db.run("INSERT INTO prices (owner_id, label, cents, store, day, created_at) VALUES (?, ?, 349, 'Corner shop', '2046-03-02', 'now')", [owner, `Eggs${tag}`]);
  const flour = (await db.get<{ id: number }>("SELECT id FROM ingredients WHERE owner_id = ? AND name LIKE 'Flour%'", [owner]))!;
  await db.run("INSERT INTO prices (owner_id, ingredient_id, label, cents, quantity, unit, store, day, assumed, barcode, created_at) VALUES (?, ?, ?, 479, 5, 'lb', 'Bakery', '2046-03-03', 1, '0123456789012', 'now')", [owner, flour.id, `Flour${tag}`]);
  await db.run("INSERT INTO coupons (owner_id, label, cents_off, store, code, created_at) VALUES (?, ?, 100, 'Corner shop', 'SAVE1', 'now')", [owner, `One dollar off${tag}`]);
  await db.run("INSERT INTO coupons (owner_id, label, ingredient_id, percent_off, expires_on, note, created_at) VALUES (?, ?, ?, 20, '2046-12-01', 'Members only', 'now')", [owner, `Flour sale${tag}`, flour.id]);
  await db.run("INSERT INTO stores (owner_id, name, note, created_at) VALUES (?, 'Corner shop', 'Open late', 'now')", [owner]);
  await db.run("INSERT INTO stores (owner_id, name, created_at) VALUES (?, 'Bakery', 'now')", [owner]);
  await db.run("INSERT INTO ingredient_barcodes (owner_id, barcode, ingredient_id, label, size_quantity, size_unit, created_at) VALUES (?, '0123456789012', ?, 'Mill flour', 5, 'lb', 'now')", [owner, flour.id]);
  await db.run("UPDATE project_costs SET actual_cents = 450, paid_on = '2046-03-02' WHERE project_id = ?", [project.id]);
  // A paid cost is also a spending entry tagged with its project, as payCost makes it.
  await db.run("INSERT INTO money_entries (owner_id, label, cents, day, created_at, project_id, project_cost_id) SELECT ?, label, 450, '2046-03-02', 'now', project_id, id FROM project_costs WHERE project_id = ?", [owner, project.id]);
  await db.run("UPDATE project_items SET used_on = '2046-03-01' WHERE project_id = ?", [project.id]);
  await plans(db, owner, clock).addItem(plan.id, { kind: 'thing', ref_id: thing.id, quantity: 2 });
  await plans(db, owner, clock).addItem(plan.id, { kind: 'recipe', ref_id: soup.id });
  const tagged = await tagsOf(db, owner, clock).create('Kitchen > Appliances');
  await tagsOf(db, owner, clock).set('thing', thing.id, [tagged.id]);
  await tagsOf(db, owner, clock).set('project', project.id, [tagged.id]);
  await tagsOf(db, owner, clock).set('plan', plan.id, [tagged.id]);
  await tagsOf(db, owner, clock).create('Unused');
  await db.run("INSERT INTO media_sources (owner_id, kind, name, url, secret, every_hours, created_at) VALUES (?, 'jellyfin', 'Basement server', 'http://user:hunter2@10.0.0.5:8096/?api_key=KEYINURL', 'SEALED-SERVER-KEY-777', 6, 'now')", [owner]);
  await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'shopping_currency', '$')", [owner]);
  await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'home_card_order', ?)", [owner, JSON.stringify(['week', 'things'])]);
  return { soup, thing, dog, shelf, room };
}

const names = (zip: Awaited<ReturnType<typeof splitDownload>>) => [...Object.keys(zip.files), ...zip.pictures.keys()];
const allText = (zip: Awaited<ReturnType<typeof splitDownload>>) => Object.values(zip.files).join('\n');
const rowsOf = (zip: Awaited<ReturnType<typeof splitDownload>>, file: string) => zip.files[file]!.split(/\r?\n/).filter(Boolean);

let ana: number;
let bob: number;
beforeEach(async () => {
  db = memoryDb();
  expect(await migrate(db)).toBe(LATEST);
  time = new Date(2046, 2, 5, 10, 0, 0);
  ana = await person('ana');
  bob = await person('bob', 'kid');
});

it('spreadsheets are quoted, begin with a byte-order mark, end lines with CRLF, and defuse formulas the way the home inventory does', async () => {
  expect(csvField('plain')).toBe('plain');
  expect(csvField('a, b')).toBe('"a, b"');
  expect(csvField('say "hi"')).toBe('"say ""hi"""');
  expect(csvField('two\nlines')).toBe('"two\nlines"');
  expect(csvField('=1+1')).toBe("'=1+1");
  expect(csvField('+cmd')).toBe("'+cmd");
  expect(csvField('@sum')).toBe("'@sum");
  expect(csvField('-cmd')).toBe("'-cmd");
  expect(csvField('-5')).toBe('-5');
  const text = csvText(['A', 'B'], [['x', '=2'], ['1,5', null]]);
  expect(text.startsWith('﻿A,B\r\n')).toBe(true);
  expect(text).toBe("﻿A,B\r\nx,'=2\r\n\"1,5\",\r\n");

  // The same answers as the home inventory's own guard, on the same words.
  const stuff = inventory(db, ana, clock);
  const kind = (await stuff.createKind({ name: 'Odd' })).find((k) => k.name === 'Odd')!;
  const words = ['=SUM(A1)', '+1', '@x', '-minus', '-5', 'a "q", b', 'plain'];
  for (const word of words) await stuff.createItem({ kind_id: kind.id, name: word });
  const csv = (await stuff.homeReportCsv()).text;
  for (const word of words) expect(csv).toContain(csvField(word));
});

it('holds every kind of record for a person with some of each, in plain headings, dates, dollars', async () => {
  await fill(ana);
  const made = await exportEverything(db, ana, clock);
  expect(made.filename).toBe('lifeis-everything-2046-03-05.zip');
  const zip = await splitDownload(made.bytes);
  const present = names(zip);
  for (const file of ['README.txt', 'recipes.csv', 'meal-plan.csv', 'grocery-list.csv', 'pantry.csv', 'prices.csv', 'coupons.csv', 'places.csv', 'kinds.csv', 'things.csv', 'thing-papers.csv', 'thing-history.csv',
    'upkeep.csv', 'upkeep-history.csv', 'household.csv', 'pets.csv', 'pet-weights.csv', 'house-manual.csv', 'licenses.csv', 'collection.csv', 'copies.csv', 'collection-log.csv', 'events.csv',
    'projects.csv', 'project-lines.csv', 'project-steps.csv', 'project-time.csv', 'project-costs.csv', 'plans.csv', 'plan-items.csv', 'plan-photos.csv', 'money-categories.csv', 'money-entries.csv', 'money-income.csv', 'money-goals.csv', 'money-goal-saved.csv', 'money-goal-lines.csv', 'connections.csv', 'settings.csv', 'stores.csv', 'barcodes.csv', 'tags.csv']) {
    expect(present, file).toContain(file);
  }
  // Every spreadsheet has a row for what was made.
  for (const file of ['recipes.csv', 'meal-plan.csv', 'grocery-list.csv', 'pantry.csv', 'prices.csv', 'coupons.csv', 'places.csv', 'kinds.csv', 'things.csv', 'thing-papers.csv', 'thing-history.csv', 'upkeep.csv', 'upkeep-history.csv',
    'household.csv', 'pets.csv', 'pet-weights.csv', 'house-manual.csv', 'licenses.csv', 'collection.csv', 'copies.csv', 'collection-log.csv', 'events.csv', 'projects.csv', 'project-lines.csv', 'project-time.csv',
    'project-costs.csv', 'plans.csv', 'plan-items.csv', 'plan-photos.csv', 'money-categories.csv', 'money-entries.csv', 'money-income.csv', 'money-goals.csv', 'money-goal-saved.csv', 'connections.csv', 'settings.csv', 'stores.csv', 'barcodes.csv', 'tags.csv']) {
    expect(rowsOf(zip, file).length, file).toBeGreaterThan(1);
  }
  expect(made.counts['things.csv']).toBe(2);
  // Pictures and papers, in folders named for what they belong to, and the recipes in the open format.
  expect(present.some((p) => /^pictures\/things\/Blue-linen-\d+\.png$/.test(p))).toBe(true);
  expect(present.some((p) => /^papers\/Blue-linen-\d+\/Receipt\.pdf$/.test(p))).toBe(true);
  expect(present.some((p) => /^pictures\/pets\/Rex-\d+\.png$/.test(p))).toBe(true);
  expect(present.some((p) => /^pictures\/covers\/Alien-\d+\.png$/.test(p))).toBe(true);
  expect(present.some((p) => /^pictures\/plans\/Beach-week-\d+\/photo-\d+\.png$/.test(p))).toBe(true);
  expect(present).toContain('recipes-open-format/Recipes/Leek soup/recipe.json');
  expect(made.pictures).toBe(6);
  expect(present.some((p) => /^pictures\/projects\/Curtains-\d+\/picture-\d+\.png$/.test(p))).toBe(true);
  const paper = [...zip.pictures.entries()].find(([p]) => p.endsWith('Receipt.pdf'))!;
  expect([...paper[1]]).toEqual([...PDF]);

  const recipes = zip.files['recipes.csv']!;
  expect(recipes).toContain('Title,Description,Servings,Prep minutes,Cook minutes,Tags,Ingredients,Steps,Source address,Notes,Cooked in');
  expect(recipes).toContain('Leek soup,Warm,4,10,30,"soup, winter"');
  expect(recipes).toContain('"# Base\n3 leeks\n1 lb potatoes"');
  expect(recipes).toContain('Big pot');
  expect(zip.files['things.csv']).toContain('Fabric: Width,Fabric: Color,Fabric: Washed');
  expect(zip.files['things.csv']).toContain('Sewing room › Shelf 2');
  expect(zip.files['things.csv']).toContain(',45.99,50.00,2047-12-24,');
  expect(zip.files['things.csv']).toContain(',54,Blue,yes');
  expect(zip.files['upkeep.csv']).toContain('120.50');
  expect(zip.files['upkeep.csv']).toContain('2046-03-20');
  expect(zip.files['upkeep.csv']).toContain('Oil the machine,job,Sewing,Blue linen,Sewing room › Shelf 2,,3,month,,,,2046-02-01,2046-05-01');
  expect(zip.files['upkeep.csv']).toContain('Rex');
  expect(zip.files['house-manual.csv']).toContain('In an emergency,Water shut-off,Under the sink,,Sewing room,yes');
  expect(zip.files['licenses.csv']).toContain('D123-4567-0');
  expect(zip.files['money-entries.csv']).toContain('Corner shop,12.34,2046-03-02,Groceries');
  expect(zip.files['money-income.csv']).toContain('Paycheck,1500.00,biweekly,2046-03-02');
  expect(zip.files['money-goals.csv']).toContain('Rainy day,1000.00,2046-12-31,174.50');
  expect(zip.files['money-goal-saved.csv']).toContain('Rainy day,2046-03-05,-25.50');
  expect(zip.files['copies.csv']).toContain('Blu-ray,Sewing room › Shelf 2,2,');
  expect(zip.files['connections.csv']).toContain('Jellyfin server,Basement server,http://10.0.0.5:8096');
  expect(zip.files['settings.csv']).toContain('Money sign,$');
  // The order of the cards on the front page is a plain preference, next to the hidden ones.
  expect(zip.files['settings.csv']).toContain('The order of cards on the front page,"[""week"",""things""]"');
  const readme = zip.files['README.txt']!;
  expect(readme).toContain('Made on 2046-03-05');
  expect(readme).toContain('sent nowhere');
  expect(readme).toContain('license numbers'.slice(0, 0) + 'The numbers are included');
  expect(readme).toContain('Nothing is ever overwritten or deleted');
});

it("never holds another person's data, and shared spending only as your own entries", async () => {
  await fill(ana);
  await fill(bob, ' (Bob)');
  await keepPrivate();
  const theirs = await money(db, bob, clock).addCategory({ name: 'Bob and Ana trip', monthly_cents: 9999, shared_with: [ana] });
  await money(db, bob, clock).addEntry({ label: 'Bob paid the hotel', cents: 77700, day: '2046-03-04', category_id: theirs.id });
  await money(db, ana, clock).addEntry({ label: 'Ana paid for gas', cents: 4000, day: '2046-03-04', category_id: theirs.id });
  const zip = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const text = allText(zip) + [...zip.pictures.keys()].join('\n');
  expect(text).not.toContain('(Bob)');
  expect(text).not.toContain('Bob paid the hotel');
  expect(text).not.toContain('777.00');
  expect(text).not.toContain('99.99');
  // What Ana wrote herself is hers, with the name of the category and who shared it.
  expect(zip.files['money-entries.csv']).toContain('Ana paid for gas,40.00,2046-03-04,Bob and Ana trip,bob');
  expect(zip.files['money-categories.csv']).not.toContain('Bob and Ana trip');
  expect(zip.files['things.csv']!.split('\n').filter((l) => l.startsWith('Blue linen')).length).toBe(1);
  // Nor in the open recipe folders.
  for (const [path, file] of Object.entries(zip.files)) if (path.startsWith('recipes-open-format/')) expect(file).not.toContain('Bob');
});

it('holds no secret: no two-step key, passkey, recovery code, session, or sealed server key, by value or by column name', async () => {
  await fill(ana);
  await db.run("INSERT INTO user_security (user_id, totp_secret, webauthn_handle, notice, updated_at) VALUES (?, 'TOTP-SEED-KEY-1234', 'HANDLE-5678', 'NOTICE-TEXT', 'now')", [ana]);
  await db.run("INSERT INTO recovery_codes (user_id, code_hash, created_at) VALUES (?, 'RECOVERY-HASH-ABCD', 'now')", [ana]);
  await db.run("INSERT INTO passkeys (user_id, credential_id, public_key, rp_id, name, created_at) VALUES (?, 'CREDENTIAL-ID-EFGH', 'PUBLIC-KEY-IJKL', 'life.example', 'My phone', 'now')", [ana]);
  await db.run("INSERT INTO sessions (token_hash, user_id, created_at, expires_at, ip, user_agent) VALUES ('SESSION-TOKEN-MNOP', ?, 'now', 'later', '203.0.113.7', 'Agent/9')", [ana]);
  await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'assistant', ?)", [ana, JSON.stringify({ url: 'http://x', key: 'SEALED-ASSISTANT-KEY-QRST' })]);
  await db.run("INSERT INTO user_settings (user_id, key, value) VALUES (?, 'reminders', ?)", [ana, JSON.stringify({ topic: 'TOPIC-UVWX', email: 'ana@home.example' })]);
  await db.run("INSERT INTO mail_accounts (owner_id, address, name, username, password, imap_host, imap_port, smtp_host, smtp_port, created_at) VALUES (?, 'ana@home.example', 'Ana', 'ana-login', 'SEALED-MAIL-PASSWORD-YZ', 'imap.example', 993, 'smtp.example', 587, 'now')", [ana]);
  await db.run("INSERT INTO followed_calendars (owner_id, name, url, created_at) VALUES (?, 'Work', 'https://cal.example/KEY-IN-CALENDAR-LINK.ics', 'now')", [ana]);
  await db.run("INSERT INTO calendar_feeds (owner_id, token, kinds, created_at) VALUES (?, 'FEED-TOKEN-1111', 'a', 'now')", [ana]);
  await db.run("INSERT INTO manual_shares (owner_id, token, created_at) VALUES (?, 'MANUAL-TOKEN-2222', 'now')", [ana]);
  await db.run("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at) VALUES (?, 'https://push.example/ENDPOINT-3333', 'P256-4444', 'AUTH-5555', 'now')", [ana]);
  await db.run("INSERT INTO simplefin_connections (owner_id, access, host, connected_at) VALUES (?, 'https://SFUSER:SIMPLEFIN-ACCESS-SECRET@bridge.example/simplefin', 'bridge.example', 'now')", [ana]);
  const zip = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const text = allText(zip) + [...zip.pictures.keys()].join('\n');
  for (const secret of ['SIMPLEFIN-ACCESS-SECRET', 'SFUSER', 'TOTP-SEED-KEY-1234', 'HANDLE-5678', 'RECOVERY-HASH-ABCD', 'CREDENTIAL-ID-EFGH', 'PUBLIC-KEY-IJKL', 'SESSION-TOKEN-MNOP', '203.0.113.7', 'SEALED-SERVER-KEY-777', 'hunter2', 'KEYINURL',
    'SEALED-ASSISTANT-KEY-QRST', 'TOPIC-UVWX', 'SEALED-MAIL-PASSWORD-YZ', 'ana-login', 'KEY-IN-CALENDAR-LINK', 'FEED-TOKEN-1111', 'MANUAL-TOKEN-2222', 'ENDPOINT-3333', 'P256-4444', 'AUTH-5555', 'NOTICE-TEXT']) {
    expect(text, secret).not.toContain(secret);
  }
  for (const column of ['password_hash', 'totp_secret', 'totp_last_step', 'webauthn_handle', 'code_hash', 'credential_id', 'public_key', 'token_hash', 'device_hash', 'p256dh']) expect(text, column).not.toContain(column);
  expect(zip.files['settings.csv']).not.toMatch(/assistant|reminders/i);
  // What is left out is said, in words, in the README.
  const readme = zip.files['README.txt']!;
  expect(readme).toContain('WHAT IS LEFT OUT, AND WHY');
  expect(readme).toContain('Your password');
  expect(readme).toContain('Two-step sign-in, passkeys and recovery codes');
  expect(readme).toContain('the assistant’s settings and key');
  expect(readme).toContain('where your reminders are sent');
});

it('is refused in plain words when the pictures are more than one download can hold', async () => {
  await fill(ana);
  await expect(exportEverything(db, ana, clock, 8)).rejects.toEqual(expect.objectContaining({ name: 'Problem', status: 422, message: expect.stringMatching(/more than one download can hold/) }));
});

it('makes a zip that holds any bytes, and reads it back', async () => {
  const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256);
  const zip = await makeZip([{ path: 'a/ünï.csv', bytes: new TextEncoder().encode('x,y\r\n'.repeat(500)) }, { path: 'pictures/p.png', bytes }, { path: 'empty.txt', bytes: new Uint8Array() }], new Date(2046, 2, 5, 10, 0, 0));
  const back = await readZip(zip);
  expect(back.map((f) => f.path)).toEqual(['a/ünï.csv', 'pictures/p.png', 'empty.txt']);
  expect([...back[1]!.bytes]).toEqual([...bytes]);
  expect(new TextDecoder().decode(back[0]!.bytes)).toBe('x,y\r\n'.repeat(500));
  expect(zip.length).toBeLessThan(5000 + 2500);
  await expect(readZip(new Uint8Array(40))).rejects.toEqual(problem(400));
});

// The fields that matter, for comparing what went out with what came in.
async function shape(owner: number) {
  const s = async (sql: string) => (await db.all(sql, [owner])).map((r) => JSON.stringify(Object.values(r))).sort();
  return {
    places: await s('SELECT name FROM places WHERE owner_id = ? ORDER BY name'),
    things: await s('SELECT i.name, k.name AS kind, i.quantity, i.unit, i.note, i.barcode, i.bought_on, i.bought_at, i.price_cents, i.value_cents, i.model, i.serial, i.warranty_until FROM items i JOIN kinds k ON k.id = i.kind_id WHERE i.owner_id = ?'),
    values: await s('SELECT i.name, f.name AS field, v.value FROM item_values v JOIN items i ON i.id = v.item_id JOIN kind_fields f ON f.id = v.field_id WHERE i.owner_id = ?'),
    activities: await s('SELECT i.name, a.activity FROM item_activities a JOIN items i ON i.id = a.item_id WHERE i.owner_id = ?'),
    photos: await s('SELECT i.name, p.type, LENGTH(p.bytes) FROM item_photos p JOIN items i ON i.id = p.item_id WHERE i.owner_id = ?'),
    papers: await s('SELECT i.name, d.kind, d.name, d.type, LENGTH(d.bytes) FROM item_documents d JOIN items i ON i.id = d.item_id WHERE i.owner_id = ?'),
    recipes: await s('SELECT title, description, servings, prep_minutes, cook_minutes, source_url, notes, tags FROM recipes WHERE owner_id = ?'),
    lines: await s('SELECT r.title, l.part, l.is_heading, l.text, l.sort_order FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id WHERE r.owner_id = ?'),
    gear: await s('SELECT r.title, e.label, e.quantity FROM recipe_equipment e JOIN recipes r ON r.id = e.recipe_id WHERE r.owner_id = ?'),
    meals: await s('SELECT m.day, m.meal, r.title, m.title, m.servings FROM meal_plan m LEFT JOIN recipes r ON r.id = m.recipe_id WHERE m.owner_id = ?'),
    grocery: await s('SELECT label, quantity, unit, done FROM grocery WHERE owner_id = ?'),
    pantry: await s('SELECT i.name, p.quantity, p.unit, p.location, p.expires_on FROM pantry p JOIN ingredients i ON i.id = p.ingredient_id WHERE p.owner_id = ?'),
    household: await s('SELECT name FROM household_members WHERE owner_id = ?'),
    pets: await s('SELECT name, species, breed, born_on, microchip, vet_name, vet_phone, food, photo_type, LENGTH(photo) FROM pets WHERE owner_id = ?'),
    weights: await s('SELECT p.name, w.day, w.value, w.unit FROM pet_weights w JOIN pets p ON p.id = w.pet_id WHERE p.owner_id = ?'),
    jobs: await s('SELECT j.name, j.kind, j.activity, it.name, j.every_n, j.every_unit, j.first_due, j.amount_cents, j.points, p.name, m.name, j.steps FROM upkeep_jobs j LEFT JOIN items it ON it.id = j.item_id LEFT JOIN pets p ON p.id = j.pet_id LEFT JOIN household_members m ON m.id = j.assigned_member WHERE j.owner_id = ?'),
    done: await s('SELECT j.name, d.day, d.minutes, d.note FROM upkeep_done d JOIN upkeep_jobs j ON j.id = d.job_id WHERE j.owner_id = ?'),
    tools: await s('SELECT j.name, i.name FROM upkeep_tools t JOIN upkeep_jobs j ON j.id = t.job_id JOIN items i ON i.id = t.item_id WHERE j.owner_id = ?'),
    manual: await s('SELECT section, title, body, private FROM manual_entries WHERE owner_id = ?'),
    licenses: await s('SELECT name, category, holder, number, issuer, issued_on, expires_on FROM licenses WHERE owner_id = ?'),
    media: await s('SELECT type, title, creator, year, genres, minutes, note FROM media WHERE owner_id = ?'),
    copies: await s('SELECT m.title, c.format, c.pieces, c.lent_to, c.lent_on, c.link FROM media_copies c JOIN media m ON m.id = c.media_id WHERE m.owner_id = ?'),
    log: await s('SELECT m.title, l.day, l.note FROM media_log l JOIN media m ON m.id = l.media_id WHERE m.owner_id = ?'),
    covers: await s('SELECT m.title, c.type, LENGTH(c.bytes) FROM media_covers c JOIN media m ON m.id = c.media_id WHERE m.owner_id = ?'),
    events: await s('SELECT title, day, end_day, time, note, yearly FROM events WHERE owner_id = ?'),
    categories: await s('SELECT name, monthly_cents FROM money_categories WHERE owner_id = ?'),
    entries: await s('SELECT e.label, e.cents, e.day, e.note, c.name FROM money_entries e LEFT JOIN money_categories c ON c.id = e.category_id WHERE e.owner_id = ?'),
    stores: await s('SELECT name, note FROM stores WHERE owner_id = ?'),
    barcodes: await s('SELECT b.barcode, i.name, b.label, b.size_quantity, b.size_unit FROM ingredient_barcodes b JOIN ingredients i ON i.id = b.ingredient_id WHERE b.owner_id = ?'),
    prices: await s('SELECT p.label, p.cents, p.quantity, p.unit, p.store, p.day, p.assumed, p.barcode FROM prices p WHERE p.owner_id = ?'),
    coupons: await s('SELECT c.label, i.name, c.cents_off, c.percent_off, c.store, c.code, c.expires_on, c.used_on, c.note FROM coupons c LEFT JOIN ingredients i ON i.id = c.ingredient_id WHERE c.owner_id = ?'),
    projects: await s('SELECT name, activity, status, due_on, notes FROM projects WHERE owner_id = ?'),
    projectLines: await s('SELECT p.name, l.label, l.quantity, l.unit, l.used_on, l.sort_order, i.name FROM project_items l JOIN projects p ON p.id = l.project_id LEFT JOIN items i ON i.id = l.item_id WHERE p.owner_id = ?'),
    projectSteps: await s('SELECT p.name, t.position, t.text, t.done_on FROM project_steps t JOIN projects p ON p.id = t.project_id WHERE p.owner_id = ? ORDER BY t.position'),
    projectTime: await s('SELECT p.name, t.day, t.minutes, t.note FROM project_sessions t JOIN projects p ON p.id = t.project_id WHERE p.owner_id = ?'),
    projectCosts: await s('SELECT p.name, c.label, c.planned_cents, c.actual_cents, c.paid_on FROM project_costs c JOIN projects p ON p.id = c.project_id WHERE p.owner_id = ?'),
    plans: await s('SELECT name, start_day, end_day, note, story FROM plans WHERE owner_id = ?'),
    planItems: await s('SELECT p.name, i.kind, i.label, i.quantity, i.done, i.sort_order, i.ref_id IS NOT NULL FROM plan_items i JOIN plans p ON p.id = i.plan_id WHERE p.owner_id = ?'),
    projectPictures: await s('SELECT p.name, f.source, f.kind, f.asset_id, f.type, LENGTH(f.bytes), f.caption FROM project_pictures f JOIN projects p ON p.id = f.project_id WHERE p.owner_id = ? ORDER BY f.kind, f.id'),
    planPhotos: await s('SELECT p.name, f.source, f.type, LENGTH(f.bytes), f.caption FROM plan_photos f JOIN plans p ON p.id = f.plan_id WHERE p.owner_id = ?'),
    income: await s('SELECT name, cents, every, start_day, end_day FROM money_income WHERE owner_id = ?'),
    goals: await s('SELECT name, target_cents, by_day FROM money_goals WHERE owner_id = ?'),
    goalSaved: await s('SELECT g.name, s.day, s.cents FROM money_goal_saved s JOIN money_goals g ON g.id = s.goal_id WHERE g.owner_id = ?'),
    tags: await s('SELECT t.name, pt.name AS parent FROM tags t LEFT JOIN tags pt ON pt.id = t.parent_id WHERE t.owner_id = ?'),
    tagLinks: await s(`SELECT t.name, l.kind, COALESCE(i.name, r.title, pr.name, pl.name) FROM tag_links l JOIN tags t ON t.id = l.tag_id
      LEFT JOIN items i ON l.kind = 'thing' AND i.id = l.target_id LEFT JOIN recipes r ON l.kind = 'recipe' AND r.id = l.target_id
      LEFT JOIN projects pr ON l.kind = 'project' AND pr.id = l.target_id LEFT JOIN plans pl ON l.kind = 'plan' AND pl.id = l.target_id WHERE t.owner_id = ?`),
  };
}

/** Children and pets are the whole household's. These walk-throughs move one person's records into a stranger's, so they make them private first (a private one is brought in as the other person's own). */
const keepPrivate = async () => { await db.run('UPDATE pets SET shared = 0'); await db.run('UPDATE household_members SET shared = 0'); };

/** What the page does: reads the zip, sends the spreadsheets, then the pictures a few at a time. */
async function bringIn(owner: number, zipBytes: Uint8Array, chosen: string[]) {
  const { files, pictures } = await splitDownload(zipBytes);
  const done = await bringInDownload(db, owner, files, chosen, clock);
  const sent: PictureIn[] = done.pending.filter((p) => pictures.has(p.file)).map((p) => ({ as: p.as, id: p.id, kind: p.kind, name: p.name, spot: p.spot, bytes: pictures.get(p.file)! }));
  const kept = await bringInPictures(db, owner, sent, clock);
  return { ...done, kept };
}

it('brings what went out into a fresh person, kind by kind, and a second time adds nothing', async () => {
  await fill(ana);
  await keepPrivate();
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const importable = KINDS.filter((k) => k.importable).map((k) => k.key);
  const first = await bringIn(bob, zip, importable);
  for (const kind of first.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const byKey = Object.fromEntries(first.kinds.map((k) => [k.key, k]));
  expect(byKey.recipes).toMatchObject({ found: 1, fresh: 1, already: 0 });
  expect(byKey.things).toMatchObject({ found: 2, fresh: 2, already: 0, pictures: 2 });
  expect(byKey.upkeep).toMatchObject({ found: 4, fresh: 4 });
  expect(byKey.meals).toMatchObject({ found: 2, fresh: 2, unlinked: 0 });
  expect(first.kept).toEqual({ kept: 6, left: 0 });
  expect(byKey).toMatchObject({
    budget: { found: 2, fresh: 2 }, stores: { found: 2, fresh: 2 }, barcodes: { found: 1, fresh: 1 }, prices: { found: 2, fresh: 2 }, coupons: { found: 2, fresh: 2 },
    projects: { found: 1, fresh: 1, pictures: 1 }, plans: { found: 1, fresh: 1, unlinked: 0, pictures: 1 },
  });
  expect(byKey.tags!.found).toBeGreaterThan(3);

  const out = await shape(ana);
  const into = await shape(bob);
  // Bob's Life Is now holds what Ana's did, field by field. (A thing's kind and fields were made for him too.)
  for (const key of Object.keys(out) as (keyof typeof out)[]) expect(into[key], key).toEqual(out[key]);
  // Links were rebuilt by name: the tool, the care for the pet, the meal's recipe, the manual entry's place.
  expect(into.tools).toEqual(out.tools);
  expect((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM meal_plan WHERE owner_id = ? AND recipe_id IS NOT NULL", [bob]))!.n).toBe(1);
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM manual_entries WHERE owner_id = ? AND place_id IS NOT NULL', [bob]))!.n).toBe(1);
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM upkeep_jobs WHERE owner_id = ? AND pet_id IS NOT NULL', [bob]))!.n).toBe(1);
  // The place's path was rebuilt for the thing.
  expect((await inventory(db, bob, clock).listItems()).find((i) => i.name === 'Blue linen')!.place).toBe('Sewing room › Shelf 2');
  // The newer parts' links: a price's ingredient, a project's gear from things, a plan's recipe and thing, a tag on a thing.
  expect((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM prices WHERE owner_id = ? AND ingredient_id IS NOT NULL", [bob]))!.n).toBe(2);
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM project_items l JOIN projects p ON p.id = l.project_id WHERE p.owner_id = ? AND l.item_id IS NOT NULL', [bob]))!.n).toBe(1);
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM plan_items i JOIN plans p ON p.id = i.plan_id WHERE p.owner_id = ? AND i.ref_id IS NOT NULL', [bob]))!.n).toBe(2);
  expect(into.tagLinks).toEqual(expect.arrayContaining([JSON.stringify(['Appliances', 'thing', 'Blue linen']), JSON.stringify(['Appliances', 'project', 'Curtains']), JSON.stringify(['Appliances', 'plan', 'Beach week'])]));
  expect(into.tags).toEqual(expect.arrayContaining([JSON.stringify(['Appliances', 'Kitchen']), JSON.stringify(['Unused', null])]));
  // The renewal of a license is not recreated; nobody else's data moved.
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM upkeep_jobs WHERE owner_id = ? AND kind = ?', [bob, 'renewal']))!.n).toBe(0);
  expect(await shape(ana)).toEqual(out);

  // The same file again: nothing new, everything already there, and no pictures to send.
  const second = await bringIn(bob, zip, importable);
  for (const kind of second.kinds.filter((k) => k.found > 0)) expect(kind, kind.key).toMatchObject({ ok: true, fresh: 0, already: kind.found });
  expect(second.pending).toEqual([]);
  expect(await shape(bob)).toEqual(into);
});

it('shows what a download holds before anything is brought in, and keeps nothing doing so', async () => {
  await fill(ana);
  const { files } = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const before = await shape(bob);
  const looked = await lookAtDownload(db, bob, files, clock);
  expect(looked.made_on).toBe('2046-03-05');
  const kinds = Object.fromEntries(looked.kinds.map((k) => [k.key, k]));
  expect(kinds.recipes).toMatchObject({ found: 1, fresh: 1, already: 0, importable: true });
  expect(kinds.things).toMatchObject({ found: 2, fresh: 2 });
  expect(kinds.projects).toMatchObject({ found: 1, importable: true, fresh: 1 });
  expect(kinds.connections).toMatchObject({ importable: false });
  expect(await shape(bob)).toEqual(before);
  expect(await db.get('SELECT 1 AS n FROM recipes WHERE owner_id = ?', [bob])).toBeUndefined();
  // Once Bob has the recipes, a look says so.
  await bringInDownload(db, bob, files, ['recipes'], clock);
  const again = await lookAtDownload(db, bob, files, clock);
  expect(again.kinds.find((k) => k.key === 'recipes')).toMatchObject({ found: 1, fresh: 0, already: 1 });
  await expect(lookAtDownload(db, bob, { 'notes.txt': 'hello' }, clock)).rejects.toEqual(problem(400));
});

it('only the chosen kinds come in, and nothing already kept is changed or removed', async () => {
  await fill(ana);
  const zip = (await exportEverything(db, ana, clock)).bytes;
  // Bob already has a recipe with the same name and first ingredient, written differently, and a thing in the same place.
  await kitchen(db, bob, clock).createRecipe({ title: 'leek  SOUP', ingredients_text: '3 leeks', steps_text: 'Bob’s own way', tags: [] });
  const room = (await inventory(db, bob, clock).createPlace({ name: 'sewing room' })).find((p) => p.name === 'sewing room')!;
  const shelf = (await inventory(db, bob, clock).createPlace({ name: 'shelf 2', parent_id: room.id })).find((p) => p.name === 'shelf 2')!;
  const kind = (await inventory(db, bob, clock).createKind({ name: 'Cloth' })).find((k) => k.name === 'Cloth')!;
  await inventory(db, bob, clock).createItem({ kind_id: kind.id, name: 'BLUE LINEN', quantity: 99, place_id: shelf.id });
  const brought = await bringIn(bob, zip, ['recipes', 'things']);
  expect(brought.kinds.map((k) => k.key)).toEqual(['things', 'recipes']);
  expect(brought.kinds.find((k) => k.key === 'recipes')).toMatchObject({ found: 1, fresh: 0, already: 1 });
  expect(brought.kinds.find((k) => k.key === 'things')).toMatchObject({ found: 2, fresh: 1, already: 1 });
  // What was there is as it was.
  expect((await db.get<{ steps: string }>("SELECT l.text AS steps FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id WHERE r.owner_id = ? AND l.part = 'steps'", [bob]))!.steps).toBe('Bob’s own way');
  expect((await db.get<{ quantity: number }>("SELECT quantity FROM items WHERE owner_id = ? AND name = 'BLUE LINEN'", [bob]))!.quantity).toBe(99);
  // Nothing of the other kinds came.
  expect(await db.get('SELECT 1 AS n FROM pets WHERE owner_id = ?', [bob])).toBeUndefined();
  expect(await db.get('SELECT 1 AS n FROM meal_plan WHERE owner_id = ?', [bob])).toBeUndefined();
  // The photo of the one that was already there was not put on it.
  expect(await db.get("SELECT 1 AS n FROM item_photos p JOIN items i ON i.id = p.item_id WHERE i.owner_id = ? AND i.name = 'BLUE LINEN'", [bob])).toBeUndefined();
});

it('a kind that fails is undone alone and said so, the others stand; a link that cannot be rebuilt comes in without it', async () => {
  await fill(ana);
  await keepPrivate();
  const { files } = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  // Meals pointing at a recipe that is not here come in as plain meals; a pet that is not here leaves its care out.
  const lonely = { 'meal-plan.csv': files['meal-plan.csv']!, 'upkeep.csv': files['upkeep.csv']!, 'README.txt': files['README.txt']! };
  const done = await bringInDownload(db, bob, lonely, ['meals', 'upkeep'], clock);
  const meals = done.kinds.find((k) => k.key === 'meals')!;
  expect(meals).toMatchObject({ ok: true, found: 2, fresh: 2, unlinked: 1 });
  expect((await db.get<{ title: string }>("SELECT title FROM meal_plan WHERE owner_id = ? AND day = '2046-03-06'", [bob]))!.title).toBe('Leek soup');
  const upkeepReport = done.kinds.find((k) => k.key === 'upkeep')!;
  expect(upkeepReport.found).toBe(3);
  expect(upkeepReport.skipped.join(' ')).toContain('Rex');
  expect(upkeepReport.unlinked).toBeGreaterThan(0); // the machine's thing and tools are not here

  // A kind that cannot be kept at all: the database refuses it, and only that kind is undone.
  await db.run('CREATE TRIGGER refuse_events BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT, \'no events today\'); END');
  const both = await bringInDownload(db, bob, files, ['licenses', 'events'], clock);
  expect(both.kinds.find((k) => k.key === 'licenses')).toMatchObject({ ok: true, fresh: 1 });
  expect(both.kinds.find((k) => k.key === 'events')).toMatchObject({ ok: false, problem: expect.stringMatching(/Nothing from calendar events was kept/) });
  expect(await db.get('SELECT 1 AS n FROM events WHERE owner_id = ?', [bob])).toBeUndefined();
  expect(await db.get('SELECT 1 AS n FROM licenses WHERE owner_id = ?', [bob])).toBeDefined();
});

it('pictures only go to a record of the person that has none, and never replace one', async () => {
  const { thing } = await fill(ana);
  const mine = await bringInPictures(db, ana, [{ as: 'thing-photo', id: thing.id, bytes: PNG }], clock);
  expect(mine).toEqual({ kept: 0, left: 1 }); // it has one
  const stranger = await bringInPictures(db, bob, [{ as: 'thing-photo', id: thing.id, bytes: PNG }, { as: 'pet-photo', id: 1, bytes: PNG }, { as: 'thing-photo', id: thing.id, bytes: Uint8Array.from([1, 2, 3, 4, 5]) }], clock);
  expect(stranger).toEqual({ kept: 0, left: 3 });
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM item_photos'))!.n).toBe(1);
});

it('an older download without the newer files still comes in, those parts simply skipped', async () => {
  await fill(ana);
  const { files } = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  for (const name of ['stores.csv', 'barcodes.csv', 'tags.csv', 'plan-photos.csv', 'plan-items.csv', 'project-lines.csv', 'project-steps.csv', 'money-goal-saved.csv']) delete files[name];
  const done = await bringInDownload(db, bob, files, KINDS.filter((k) => k.importable).map((k) => k.key), clock);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const byKey = Object.fromEntries(done.kinds.map((k) => [k.key, k]));
  expect(byKey.stores).toMatchObject({ found: 0, fresh: 0 });
  expect(byKey.tags).toMatchObject({ found: 0, fresh: 0 });
  expect(byKey.projects).toMatchObject({ found: 1, fresh: 1 });
  expect(byKey.plans).toMatchObject({ found: 1, fresh: 1, pictures: 0 });
  // The shops named on the prices still make the start of the stores list.
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM stores WHERE owner_id = ?', [bob]))!.n).toBe(2);
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM project_items l JOIN projects p ON p.id = l.project_id WHERE p.owner_id = ?', [bob]))!.n).toBe(0);
});

it('the kid and helper sign-ins are in the download with no password, and a download from before them still comes in', async () => {
  await fill(ana);
  const child = (await upkeep(db, ana, clock).addMember('Charlie')).find((m) => m.name === 'Charlie')!;
  const made = signins(db, ana, clock);
  const kidId = await made.add({ kind: 'kid', username: 'charlie', hash: 'SECRET-HASH-1', child: child.id });
  await made.setOutside(kidId, ['books']);
  const helper = await made.add({ kind: 'helper', username: 'loretta', hash: 'SECRET-HASH-2', name: 'Loretta', ends_on: '2046-04-01' });
  await made.shareParts(helper, ['kitchen/grocery']);
  const { files } = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const ben = await person('ben'); // a grown-up joining this house: the kid sign-in of the test is not in the way
  const text = files['sign-ins.csv']!;
  expect(text).toContain('charlie,Kid,Charlie,,,books,ana'); // the outside look-up an adult turned on for the kid goes out too
  expect(text).toContain('loretta,Helper,,2046-04-01,kitchen/grocery,,ana');
  expect(Object.values(files).join('\n')).not.toContain('SECRET-HASH');
  expect(files['README.txt']).toContain('sign-ins.csv');
  expect((await lookAtDownload(db, ben, files, clock)).kinds.find((k) => k.key === 'signins')).toMatchObject({ importable: false, found: 3 }); // charlie, loretta, and bob's own kid sign-in
  // A download made before kinds of sign-in has no such file, and still comes in whole.
  delete files['sign-ins.csv'];
  const done = await bringInDownload(db, ben, files, KINDS.filter((k) => k.importable).map((k) => k.key), clock);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  expect(await db.get("SELECT 1 AS n FROM users WHERE id = ? AND kind != 'adult'", [ben])).toBeUndefined();
});

it('twins that cannot be told apart are tagged one for one, and a tag on something that is not here comes in as the tag alone', async () => {
  const spend = money(db, ana, clock);
  const one = await spend.addEntry({ label: 'Coffee', cents: 300, day: '2046-03-01' });
  await spend.addEntry({ label: 'Coffee', cents: 300, day: '2046-03-02' });
  const tag = await tagsOf(db, ana, clock).create('Treats');
  await tagsOf(db, ana, clock).set('spending', (one as { id: number }).id, [tag.id]);
  const { files } = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const done = await bringInDownload(db, bob, files, ['money', 'tags'], clock);
  expect(done.kinds.find((k) => k.key === 'tags')).toMatchObject({ ok: true, found: 1, fresh: 1, unlinked: 0 });
  expect((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM tag_links l JOIN tags t ON t.id = l.tag_id WHERE t.owner_id = ? AND l.kind = 'spending'", [bob]))!.n).toBe(1);
  // Without the spending, the tag still comes in, and the link is counted as one that could not be rebuilt.
  const carol = await person('carol', 'kid');
  const alone = await bringInDownload(db, carol, files, ['tags'], clock);
  expect(alone.kinds.find((k) => k.key === 'tags')).toMatchObject({ ok: true, found: 1, fresh: 1, unlinked: 1 });
  expect(await db.get('SELECT 1 AS n FROM tags WHERE owner_id = ? AND name = ?', [carol, 'Treats'])).toBeDefined();
});

it('a plan keeps its parts through the download and back in', async () => {
  const plan = await plans(db, ana, clock).create({ name: 'Memorial lunch', start_day: '2046-08-01', parts: ['food', 'tasks'] });
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const done = await bringIn(bob, zip, ['plans']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const theirs = (await plans(db, bob, clock).list()).find((p) => p.name === plan.name)!;
  expect(theirs.parts).toEqual(['food', 'tasks']);
});

it('a plan photo goes only to a plan of the person, once, and never twice the same picture', async () => {
  const plan = await plans(db, ana, clock).create({ name: 'Trip', start_day: '2046-08-01', end_day: '2046-08-02' });
  const other = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9, 9]);
  const sent: PictureIn[] = [{ as: 'plan-photo', id: plan.id, name: 'Day one', bytes: PNG }, { as: 'plan-photo', id: plan.id, name: 'Day one again', bytes: PNG }, { as: 'plan-photo', id: plan.id, name: 'Day two', bytes: other }];
  expect(await bringInPictures(db, bob, sent, clock)).toEqual({ kept: 0, left: 3 });
  expect(await bringInPictures(db, ana, sent, clock)).toEqual({ kept: 2, left: 1 });
  expect((await db.all<{ caption: string; sort_order: number }>('SELECT caption, sort_order FROM plan_photos WHERE plan_id = ? ORDER BY sort_order', [plan.id])).map((p) => `${p.caption}:${p.sort_order}`)).toEqual(['Day one:1', 'Day two:2']);
});

it('after the trial, everything can still be downloaded and looked over, but not brought in', async () => {
  const { decide, isPaidPath } = await import('../src/access.ts');
  expect([isPaidPath('/api/export/everything.zip'), isPaidPath('/api/export/look'), isPaidPath('/api/export/bring-in'), isPaidPath('/api/export/pictures')]).toEqual([false, false, true, true]);
  const ended = { state: 'ended' } as Parameters<typeof decide>[0];
  expect([decide(ended, 'GET', '/api/export/everything.zip'), decide(ended, 'POST', '/api/export/look'), decide(ended, 'POST', '/api/export/bring-in')]).toEqual(['go', 'go', 'read_only']);
});

it('takes prep reminders and a time to eat along with the recipe and the meal', async () => {
  const k = kitchen(db, ana, clock);
  const recipe = (await k.createRecipe({ title: 'Roast chicken', ingredients_text: '1 chicken' })).id;
  await prep(db, ana, clock).setRecipeSteps(recipe, [{ words: 'Thaw the chicken', rule: 'night_before', at: '20:00' }, { words: 'Salt it', rule: 'hours_before', hours: 3 }]);
  const meal = (await k.addPlan({ day: '2046-03-06', meal: 'dinner', recipe_id: recipe })).id;
  await prep(db, ana, clock).setMeal(meal, { eat_time: '19:30', steps: [{ words: 'Make the stock', rule: 'morning_of', at: '09:00' }] });
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const done = await bringIn(bob, zip, ['recipes', 'meals']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const [r] = await k.listRecipes();
  const theirs = (await kitchen(db, bob, clock).listRecipes()).find((x) => x.title === 'Roast chicken')!;
  expect((await prep(db, bob, clock).recipeSteps(theirs.id)).map((s) => s.when)).toEqual((await prep(db, ana, clock).recipeSteps(r!.id)).map((s) => s.when));
  const bobMeal = (await kitchen(db, bob, clock).listPlan('2046-03-06', 1))[0]!;
  const bobPrep = await prep(db, bob, clock).meal(bobMeal.id);
  expect([bobPrep.eat_time, bobPrep.steps.map((s) => s.words), bobPrep.recipe_steps.length]).toEqual(['19:30', ['Make the stock'], 2]);
});

/** Everything a MealBoard bring-in adds, made with the real functions. */
async function fillMealBoard(owner: number) {
  const k = kitchen(db, owner, clock);
  const chili = await k.createRecipe({ title: 'Hank Chili', ingredients_text: '1 onion\n1 lb ground beef', rating: 4.5, nutrition: 'Calories: 410', added_on: '2024-09-06',
    prep: [{ words: 'Soak the beans', rule: 'night_before', at: '20:30', remind: false }], aisles: [{ name: 'onion', aisle: 'Produce' }] });
  const name = (await k.addMealName({ name: 'Meal prep', eat_time: '14:00' })).find((n) => n.name === 'Meal prep')!;
  await k.addPlan({ day: '2046-03-06', recipe_id: chili.id, meal_name_id: name.id, leftover: true, note: 'Pack it' });
  await k.addPlan({ day: '2046-03-06', title: 'Loretta soup', any_time: true });
  await k.bringInMealBoard({ aisles: ['Produce', 'Meat'], names: ['Oat milk'], menus: [{ name: 'Easy week', mealPlanDays: [{ dayStr: '1', mealPlanItems: [{ name: 'Charlie pie', mealTypeName: 'Meal prep', sourceType: 'PantryItem', notes: 'Any pie' }] }] }] });
  return chili.id;
}

it('what a MealBoard bring-in adds goes out and comes back: stars, nutrition, reminders, own meal names, any time, leftovers, weeks, aisle order, suggestions', async () => {
  await fillMealBoard(ana);
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const { files } = await splitDownload(zip);
  for (const name of ['meal-names.csv', 'week-templates.csv', 'aisle-order.csv', 'food-suggestions.csv']) expect(Object.keys(files), name).toContain(name);
  const done = await bringIn(bob, zip, ['recipes', 'meals', 'grocery']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const theirs = kitchen(db, bob, clock);
  const recipe = (await theirs.listRecipes()).find((r) => r.title === 'Hank Chili')!;
  expect(recipe).toMatchObject({ rating: 4.5, nutrition: 'Calories: 410' });
  expect((await theirs.getRecipe(recipe.id)).created_at.slice(0, 10)).toBe('2024-09-06');
  expect((await prep(db, bob, clock).recipeSteps(recipe.id)).map((s) => [s.words, s.remind])).toEqual([['Soak the beans', false]]);
  expect((await theirs.mealNames()).find((n) => n.name === 'Meal prep')).toMatchObject({ eat_time: '14:00', meal: 'snack' });
  const week = await theirs.listPlan('2046-03-06', 1);
  expect(week.map((m) => [m.meal_name, m.any_time, m.leftover, m.note, m.recipe_title ?? m.title])).toEqual([
    ['Meal prep', false, true, 'Pack it', 'Hank Chili'], [null, true, false, null, 'Loretta soup'],
  ]);
  expect((await theirs.listTemplates()).map((t) => [t.name, t.meals.map((m) => [m.meal_name ?? null, m.note ?? null])])).toEqual([['Easy week', [['Meal prep', 'Any pie']]]]);
  expect((await shopping(db, bob, clock).summary()).aisle_order).toEqual(['Produce', 'Meat']);
  expect((await theirs.suggestFoods('oat')).map((f) => f.name)).toEqual(['Oat milk']);
  // A second time adds nothing.
  const again = await bringIn(bob, zip, ['recipes', 'meals', 'grocery']);
  for (const kind of again.kinds) expect(kind.fresh, kind.key).toBe(0);
  expect((await theirs.listPlan('2046-03-06', 1)).length).toBe(2);
  expect((await theirs.listTemplates()).length).toBe(1);
});

it('leftovers go out and come back: the recipe, place and food by name, the meal planned for one relinked, and a second time adds nothing', async () => {
  const mine = kitchen(db, ana, clock);
  const soup = await mine.createRecipe({ title: 'Leek soup', servings: 4, ingredients_text: '3 leeks', steps_text: 'Simmer.' });
  const saved = await mine.addLeftover({ label: 'Soup', recipe_id: soup.id, portions: 3, made_on: '2046-03-04', keep_days: 4, as_food: true, food_name: 'cooked soup', food_quantity: 2, food_unit: 'cup' });
  const plain = await mine.addLeftover({ label: 'Rice', made_on: '2046-03-03', eat_by: '2046-03-06' });
  await mine.addPlan({ day: '2046-03-07', meal: 'lunch', leftover_id: saved.id });
  await mine.addPlan({ day: '2046-03-08', meal: 'lunch', leftover_id: plain.id });
  await db.run("UPDATE leftovers SET closed_on = '2046-03-05', outcome = 'tossed' WHERE id = ?", [plain.id]);
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const split = await splitDownload(zip);
  const rows = rowsOf(split, 'leftovers.csv');
  expect(rows[0]).toContain('Eat by');
  expect(rows.join('\n')).toContain('cooked soup');
  expect(rows.join('\n')).toContain('tossed');
  expect(rowsOf(split, 'meal-plan.csv').join('\n')).toContain('Soup,2046-03-04');
  const done = await bringIn(bob, zip, ['recipes', 'meals', 'pantry', 'leftovers']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  expect(done.kinds.find((k) => k.key === 'leftovers')).toMatchObject({ found: 2, fresh: 2 });
  const theirs = await db.all<{ label: string; recipe: string | null; portions: number | null; made_on: string; eat_by: string; as_food: number; pantry_id: number | null; food_quantity: number | null; food_unit: string | null; closed_on: string | null; outcome: string | null; food: string | null; day: string | null }>(
    `SELECT l.label, r.title AS recipe, l.portions, l.made_on, l.eat_by, l.as_food, l.pantry_id, l.food_quantity, l.food_unit, l.closed_on, l.outcome, i.name AS food,
      (SELECT m.day FROM meal_plan m WHERE m.leftover_id = l.id) AS day
      FROM leftovers l LEFT JOIN recipes r ON r.id = l.recipe_id LEFT JOIN pantry p ON p.id = l.pantry_id LEFT JOIN ingredients i ON i.id = p.ingredient_id WHERE l.owner_id = ? ORDER BY l.made_on`, [bob]);
  expect(theirs.map((l) => [l.label, l.recipe, l.made_on, l.eat_by, l.as_food, l.closed_on, l.outcome, l.day])).toEqual([
    ['Rice', null, '2046-03-03', '2046-03-06', 0, '2046-03-05', 'tossed', '2046-03-08'],
    ['Soup', 'Leek soup', '2046-03-04', '2046-03-08', 1, null, null, '2046-03-07'],
  ]);
  expect(theirs[1]).toMatchObject({ portions: 3, food: 'cooked soup', food_quantity: 2, food_unit: 'cup' });
  expect(await db.get('SELECT 1 AS x FROM leftovers WHERE owner_id = ? AND pantry_id IS NOT NULL AND as_food = 0', [bob])).toBeUndefined();
  const again = await bringIn(bob, zip, ['recipes', 'meals', 'pantry', 'leftovers']);
  for (const kind of again.kinds) expect(kind.fresh, kind.key).toBe(0);
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM leftovers WHERE owner_id = ?', [bob]))!.n).toBe(2);
});

it('a leftover whose food is not in the pantry comes in as a plain leftover, and an older download without leftovers still comes in', async () => {
  const mine = kitchen(db, ana, clock);
  const saved = await mine.addLeftover({ label: 'Stew', made_on: '2046-03-04', as_food: true, food_name: 'cooked stew', food_quantity: 1, food_unit: 'qt' });
  await mine.addPlan({ day: '2046-03-07', meal: 'dinner', leftover_id: saved.id });
  const { files } = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  // Without the pantry, nothing is there to link to; no pantry rows are made by the leftovers.
  const done = await bringInDownload(db, bob, files, ['meals', 'leftovers'], clock);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  expect(await db.get('SELECT 1 AS x FROM pantry WHERE owner_id = ?', [bob])).toBeUndefined();
  expect(await db.get("SELECT label, as_food, pantry_id, food_quantity, food_unit FROM leftovers WHERE owner_id = ? AND label = 'Stew'", [bob])).toMatchObject({ as_food: 0, pantry_id: null, food_quantity: null, food_unit: null });
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM meal_plan WHERE owner_id = ? AND leftover_id IS NOT NULL', [bob]))!.n).toBe(1);
  // A download from before leftovers.
  delete files['leftovers.csv'];
  const old = await bringInDownload(db, ana, files, KINDS.filter((k) => k.importable).map((k) => k.key), clock);
  for (const kind of old.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
});

it('canning batches go out and come back: the method, recipe source, place, seal check and note, linked to the pantry food; a second time adds nothing; an older download still comes in', async () => {
  const mine = kitchen(db, ana, clock);
  const room = (await db.run('INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (?, NULL, ?, ?)', [ana, 'Cellar', 'now'])).lastId;
  const made = await mine.putUp({ what: 'Peaches', method: 'Water bath canning', source: 'USDA guide', count: 7, size: 'pint', place_id: room, use_by: '2047-03-05', note: 'Loretta helped' });
  await mine.putUp({ what: 'Green beans', method: 'Freezing', count: 4, unit: 'container', made_on: '2046-03-01' });
  await mine.nextYearNote(made.id, 'Make double');
  const split = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const rows = rowsOf(split, 'preserving.csv');
  expect(rows[0]).toContain('Recipe from');
  expect(rows.join('|')).toContain('USDA guide');
  expect(rows.join('|')).toContain('Make double');
  const done = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, ['places', 'pantry', 'preserving']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  expect(done.kinds.find((k) => k.key === 'preserving')).toMatchObject({ found: 2, fresh: 2 });
  const theirs = await kitchen(db, bob, clock).preserving();
  expect(theirs.batches.map((b) => [b.what, b.method, b.source, b.count, b.unit, b.size, b.use_by, b.place, b.seal_state, b.next_year, b.left]).sort()).toEqual([
    ['Green beans', 'Freezing', null, 4, 'container', null, null, null, null, null, 4],
    ['Peaches', 'Water bath canning', 'USDA guide', 7, 'jar', 'pint', '2047-03-05', 'Cellar', 'pending', 'Make double', 7],
  ]);
  const again = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, ['places', 'pantry', 'preserving']);
  for (const kind of again.kinds) expect(kind.fresh, kind.key).toBe(0);
  expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM preserve_batches WHERE owner_id = ?', [bob]))!.n).toBe(2);
  // A download from before canning batches.
  const { files } = split;
  delete files['preserving.csv'];
  const old = await bringInDownload(db, ana, files, KINDS.filter((k) => k.importable).map((k) => k.key), clock);
  for (const kind of old.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
});

it('a copy keeps its place and its order on the shelf through the download, once, and an older download without the order still comes in', async () => {
  const mine = media(db, ana, clock);
  const room = (await db.run('INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (?, NULL, ?, ?)', [ana, 'Den', 'now'])).lastId;
  const tall = (await db.run('INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (?, ?, ?, ?)', [ana, room, 'Tall shelf', 'now'])).lastId;
  await mine.create({ type: 'film', title: 'Alpha' }, { format: 'DVD', place_id: tall });
  const zed = (await mine.create({ type: 'film', title: 'Zulu' }, { format: 'Blu-ray', place_id: tall })).copies[0]!;
  await mine.create({ type: 'book', title: 'Loose Book' }, { format: 'Paperback' });
  await mine.shelfMove(zed.id, 'up');
  const split = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const rows = rowsOf(split, 'copies.csv');
  expect(rows[0]).toContain('Order on the shelf');
  expect(rows.join('|')).toContain('Den › Tall shelf');
  const done = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, ['places', 'collection']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const theirs = await media(db, bob, clock).shelves();
  expect(theirs.spots.map((s) => [s.path, s.copies.map((c) => theirs.items.find((i) => i.copy_id === c)!.title)])).toEqual([['Den › Tall shelf', ['Zulu', 'Alpha']]]);
  expect(theirs.none).toHaveLength(1);
  const again = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, ['places', 'collection']);
  for (const kind of again.kinds) expect(kind.fresh, kind.key).toBe(0);
  // A download from before the order was kept: the same copies come in, in title order.
  const bare = { ...split.files };
  bare['copies.csv'] = bare['copies.csv']!.split('\r\n').map((line, n) => (n === 0 ? line.replace(',Order on the shelf', '') : line.replace(/,\d*$/, ''))).join('\r\n');
  expect(bare['copies.csv']).not.toContain('Order on the shelf');
  const other = await person('cy');
  const back = await bringInDownload(db, other, bare, ['places', 'collection'], clock);
  for (const kind of back.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const cy = await media(db, other, clock).shelves();
  expect(cy.spots[0]!.copies.map((c) => cy.items.find((i) => i.copy_id === c)!.title)).toEqual(['Alpha', 'Zulu']);
});

it('jar sizes, the jars and rings a batch took, and the canner it was made in go out and come back by name; an older download still comes in', async () => {
  const mine = kitchen(db, ana, clock);
  await mine.addSupply({ size: 'pint', jar: { make: 12 }, lid: { make: 10, low_at: 4 }, ring: { make: 12 } });
  const canner = (await db.run("INSERT INTO items (owner_id, kind_id, name, quantity, created_at, updated_at) VALUES (?, (SELECT id FROM kinds WHERE name = 'Kitchen tools and utensils'), 'Big canner', 1, 'now', 'now')", [ana])).lastId;
  await mine.putUp({ what: 'Peaches', method: 'Water bath canning', count: 7, used: { size: 'pint', jars: 7, lids: 7, rings: 7 }, gear_id: canner });
  await mine.openOne((await mine.preserving()).batches[0]!.id);
  const split = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  expect(rowsOf(split, 'preserving-supplies.csv').join('|')).toContain('Pint lids');
  expect(rowsOf(split, 'preserving.csv').join('|')).toContain('Big canner');
  const done = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, ['places', 'things', 'pantry', 'preserving', 'preservingsupplies']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  expect(done.kinds.find((k) => k.key === 'preservingsupplies')).toMatchObject({ found: 1, fresh: 1 });
  const theirs = await kitchen(db, bob, clock).preserving();
  expect(theirs.supplies).toHaveLength(1);
  expect(theirs.supplies[0]).toMatchObject({ size: 'pint', jar: { name: 'Pint jars (empty)' }, lid: { name: 'Pint lids', low_at: 4 }, ring: { name: 'Pint rings' } });
  expect(theirs.batches[0]).toMatchObject({ supply_size: 'pint', jars_used: 7, lids_used: 7, rings_used: 7, jars_back: 1, rings_back: 1, gear: { name: 'Big canner' } });
  // The things the batch points at are bob's own, not ana's.
  expect(theirs.supplies[0]!.jar!.id).not.toBe((await mine.supplies())[0]!.jar!.id);
  const again = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, ['places', 'things', 'pantry', 'preserving', 'preservingsupplies']);
  expect(again.kinds.find((k) => k.key === 'preservingsupplies')!.fresh).toBe(0);
  // A download from before jars and lids: no supplies file and no new columns.
  const { files } = split;
  delete files['preserving-supplies.csv'];
  // The new columns are not in an older file: name them something else, so they are not read.
  files['preserving.csv'] = files['preserving.csv']!.replace(/Jar size used|Jars used|Lids used|Rings used|Jars back|Rings back|Jar thing|Ring thing|Made in/g, 'Other column');
  const old = await bringInDownload(db, ana, files, KINDS.filter((k) => k.importable).map((k) => k.key), clock);
  for (const kind of old.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
});

it('a download from before the MealBoard parts still comes in, with the new parts simply left out', async () => {
  await fillMealBoard(ana);
  const { files } = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  for (const name of ['meal-names.csv', 'week-templates.csv', 'aisle-order.csv', 'food-suggestions.csv']) delete files[name];
  // Take the new columns off the files that carry them, the way an older download had them.
  const strip = (name: string, drop: string[]) => {
    const text = files[name]!.replace(/^﻿/, '');
    const rows = text.split('\r\n').filter((l) => l !== '').map((l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((c) => c.replace(/,$/, '')));
    const keep = rows[0]!.map((h, i) => (drop.includes(h.replace(/"/g, '')) ? -1 : i)).filter((i) => i >= 0);
    files[name] = '﻿' + rows.map((r) => keep.map((i) => r[i] ?? '').join(',')).join('\r\n') + '\r\n';
  };
  strip('recipes.csv', ['Rating', 'Nutrition', 'Added on']);
  strip('meal-plan.csv', ['Meal name', 'Any time', 'Leftover', 'Note']);
  const done = await bringInDownload(db, bob, files, KINDS.filter((k) => k.importable).map((k) => k.key), clock);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const theirs = kitchen(db, bob, clock);
  expect((await theirs.listRecipes()).find((r) => r.title === 'Hank Chili')).toMatchObject({ rating: null, nutrition: null });
  expect((await theirs.listPlan('2046-03-06', 1)).map((m) => [m.meal_name, m.any_time, m.leftover, m.note])).toEqual([[null, false, false, null], [null, false, false, null]]);
  expect(await theirs.listTemplates()).toEqual([]);
});

it('the newer ways a yearly plan finds its day, and coming back every few years, go out and come back', async () => {
  const mine = holidays(db, ana, clock);
  await mine.create({ name: 'Lantern night at the lake', rule: { kind: 'after', month: 11, day: 2, weekday: 2 } });
  // A date kept on the Chinese calendar, which Life Is no longer offers for new ones, still goes out and comes back.
  const party = await mine.create({ name: 'Block party', rule: { kind: 'fixed', month: 3, day: 21, every: 3 } });
  await db.run("UPDATE holidays SET rule = 'manual', month = NULL, day_of_month = NULL, rule_kind = 'calendar', calendar = 'chinese', cal_month = '2', cal_day = 14 WHERE id = ?", [party.id]);
  await mine.create({ name: 'Family reunion', rule: { kind: 'fixed', month: 7, day: 4, every: 5 }, day: '2046-07-04' });
  const kept = await mine.list();
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const done = await bringIn(bob, zip, ['plans', 'holidays']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const theirs = await holidays(db, bob, clock).list();
  const same = (h: { name: string; rule: unknown; rule_words: string; years: { day: string }[] }) => [h.name, h.rule, h.rule_words, h.years.map((y) => y.day)];
  expect(theirs.map(same)).toEqual(kept.map(same));
  expect(theirs.map((h) => h.rule_words).sort()).toEqual(['Day 14 of Second Month on the Chinese calendar, every 3 years', 'July 4, every 5 years', 'The first Tuesday on or after November 2']);
  expect(await db.get("SELECT rule, rule_kind, calendar, cal_month, cal_day, every_years FROM holidays WHERE owner_id = ? AND name = 'Block party'", [bob])).toEqual({ rule: 'manual', rule_kind: 'calendar', calendar: 'chinese', cal_month: '2', cal_day: 14, every_years: 3 });
  // A download made before these columns still comes back: its rules are the first three, every year.
  const { files } = await splitDownload(zip);
  const key = Object.keys(files).find((k) => k.toLowerCase().endsWith('holidays.csv'))!;
  const older = { ...files, [key]: 'Holiday,How it finds its day,Month,Day of the month,Weekday (0 is Sunday),"Which one (1 to 4, or -1 for the last)",Start planning (weeks ahead),First year of the date\nSeed swap,weekday,5,,6,2,6,\nChili cook-off,fixed,6,12,,,6,\n' };
  const dana = (await db.run("INSERT INTO users (username, password_hash, kind, created_at) VALUES ('dana', 'x', 'kid', 'now')")).lastId;
  const old = await bringInDownload(db, dana, older, ['holidays'], clock);
  expect(old.kinds.find((k) => k.key === 'holidays')).toMatchObject({ ok: true, found: 2, fresh: 2 });
  expect((await holidays(db, dana, clock).list()).map((h) => [h.name, h.rule_words])).toEqual([['Chili cook-off', 'June 12'], ['Seed swap', 'Second Saturday of May']]);
});

it('holidays go out and come back: how each finds its day, each year, its lists and its spot photos, once', async () => {
  const mine = holidays(db, ana, clock);
  const made = await mine.create({ name: 'Thanksgiving', rule: { kind: 'weekday', month: 11, weekday: 4, nth: 4 } });
  const year = made.years[0]!.plan_id;
  await mine.setYear(year, { put_up_on: '2046-11-15', budget_cents: 20000 });
  await plans(db, ana, clock).setFood(year, { served_at: '17:00', food_kind: 'refreshments' });
  await plans(db, ana, clock).addFood(year, { label: 'Turkey', thaw_pounds: 16 });
  await plans(db, ana, clock).addFood(year, { label: 'Rolls', brought_by: 'Sam' });
  await plans(db, ana, clock).updateFood((await plans(db, ana, clock).get(year)).food_lines[1]!.id, { done: true });
  await plans(db, ana, clock).setWhenWhere(year, { start_time: '16:00', end_time: '20:00', place: "Grandma's house" });
  await plans(db, ana, clock).addTradition(year, 'Grandpa carves');
  await plans(db, ana, clock).addTradition(year, 'Kids pick the movie');
  await plans(db, ana, clock).updateTradition((await plans(db, ana, clock).get(year)).traditions[1]!.id, { done: true });
  await mine.addPerson(year, 'guest', { name: 'Aunt June' });
  await mine.addPerson(year, 'card', { name: 'Grandma' });
  await mine.addStep(year, { words: 'Chill the wine', rule: 'morning_of', at: '09:00' });
  await mine.addDecor(year, { spot: 'Mantel', label: 'Garland' });
  await mine.addGift(year, { who: 'Maya', idea: 'A scarf' });
  await mine.updateGift((await mine.year(year)).gifts[0]!.id, { status: 'bought', cents: 2500 });
  await mine.keepSpotPhoto(year, 'Mantel', PNG);
  await mine.finish(year, 'More pie');
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const done = await bringIn(bob, zip, ['plans', 'holidays']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const rows = (id: number) => holidays(db, id, clock);
  const theirs = (await rows(bob).list())[0]!;
  expect([theirs.name, theirs.rule_words, theirs.years.map((y) => y.day)]).toEqual(['Thanksgiving', 'Fourth Thursday of November', ['2047-11-28', '2046-11-22']]);
  const there = await rows(bob).year(theirs.years[1]!.plan_id);
  const here = await rows(ana).year(year);
  expect([there.put_up_on, there.budget_cents, there.notes_next, there.notes_done]).toEqual([here.put_up_on, here.budget_cents, here.notes_next, here.notes_done]);
  // When the food is served, what it is, and the food that is bought or brought (and what thaws) come back with the plan.
  const foodOf = (p: { served_at: string | null; food_kind: string; food_lines: { label: string; brought_by: string | null; thaw_pounds: number | null; done: boolean }[] }) =>
    [p.served_at, p.food_kind, p.food_lines.map((f) => [f.label, f.brought_by, f.thaw_pounds, f.done])];
  expect(foodOf(there.plan)).toEqual(foodOf(here.plan));
  expect(foodOf(there.plan)).toEqual(['17:00', 'refreshments', [['Turkey', null, 16, false], ['Rolls', 'Sam', null, true]]]);
  expect(there.countdown.thaw.map((t) => t.pounds)).toEqual([16]);
  expect([there.plan.start_time, there.plan.end_time, there.plan.place]).toEqual(['16:00', '20:00', "Grandma's house"]);
  // What is always done comes back in its order, with what was checked.
  expect(there.plan.traditions.map((r) => [r.words, r.done])).toEqual([['Grandpa carves', false], ['Kids pick the movie', true]]);
  expect([there.guests.map((g) => g.name), there.cards.map((g) => g.name), there.countdown.steps.map((s) => s.words)]).toEqual([['Aunt June'], ['Grandma'], expect.arrayContaining(['Chill the wine'])]);
  expect(there.gifts.map((g) => [g.who, g.idea, g.status, g.cents])).toEqual([['Maya', 'A scarf', 'bought', 2500]]);
  expect(there.spots.map((s) => [s.name, s.items.map((i) => i.label), s.photos.length])).toEqual([['Mantel', ['Garland'], 1]]); // the photo kept its spot
  expect(done.kept.kept).toBe(1);
  // The same file again adds nothing.
  const again = await bringIn(bob, zip, ['plans', 'holidays']);
  expect(again.kinds.find((k) => k.key === 'holidays')).toMatchObject({ found: 1, fresh: 0, already: 1 });
  expect((await rows(bob).list())).toHaveLength(1);
  expect((await rows(bob).year(theirs.years[1]!.plan_id)).guests).toHaveLength(1);
  // Nothing of Ana's moved.
  expect((await rows(ana).list())[0]!.years).toHaveLength(2);
});

it('a plain plan keeps its guest, card, gift and decoration through a download, the gift still joined to its spending, once', async () => {
  const plan = await plans(db, ana, clock).create({ name: 'Maya birthday', start_day: '2046-09-10' });
  const mine = holidays(db, ana, clock);
  await mine.addPerson(plan.id, 'guest', { name: 'Aunt June' });
  await mine.addPerson(plan.id, 'card', { name: 'Grandma' });
  await mine.addDecor(plan.id, { spot: 'Table', label: 'Banner' });
  await mine.addGift(plan.id, { who: 'Maya', idea: 'A kite' });
  const gift = await db.get<{ id: number }>('SELECT g.id FROM holiday_gifts g WHERE g.plan_id = ?', [plan.id]);
  await mine.updateGift(gift!.id, { status: 'bought', cents: 1800 });
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const done = await bringIn(bob, zip, ['money', 'plans', 'holidays']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const kept = async () => {
    const there = (await db.get<{ id: number }>('SELECT id FROM plans WHERE owner_id = ? AND name = ?', [bob, 'Maya birthday']))!.id;
    return {
      people: (await db.all<{ role: string; name: string }>('SELECT role, name FROM holiday_people WHERE plan_id = ? ORDER BY role', [there])).map((p) => [p.role, p.name]),
      decor: (await db.all<{ spot: string; label: string }>('SELECT spot, label FROM holiday_decor WHERE plan_id = ?', [there])).map((d) => [d.spot, d.label]),
      gifts: (await db.all<{ who: string; idea: string; status: string; cents: number; label: string | null }>(
        'SELECT g.who, g.idea, g.status, g.cents, e.label FROM holiday_gifts g LEFT JOIN money_entries e ON e.id = g.entry_id AND e.owner_id = ? WHERE g.plan_id = ?', [bob, there])).map((g) => [g.who, g.idea, g.status, g.cents, g.label]),
      entries: (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM money_entries WHERE owner_id = ?', [bob]))!.n,
    };
  };
  const first = await kept();
  expect(first.people).toEqual([['card', 'Grandma'], ['guest', 'Aunt June']]);
  expect(first.decor).toEqual([['Table', 'Banner']]);
  expect(first.gifts).toEqual([['Maya', 'A kite', 'bought', 1800, 'Maya birthday gift: A kite']]); // joined to its spending again
  expect(first.entries).toBe(1);
  // The same file again adds nothing.
  await bringIn(bob, zip, ['money', 'plans', 'holidays']);
  expect(await kept()).toEqual(first);
});

it('a plain plan keeps its seasons, harvest and after-the-trip lines through a download, once', async () => {
  const stuff = inventory(db, ana, clock);
  const kind = (await stuff.createKind({ name: 'Camping gear', icon: null, fields: [] })).find((k) => k.name === 'Camping gear')!;
  const tent = await stuff.createItem({ kind_id: kind.id, name: 'Family tent' });
  const plan = await plans(db, ana, clock).create({ name: 'Camping weekend', start_day: '2046-09-12', end_day: '2046-09-14', parts: ['bring', 'seasons', 'harvest', 'after_trip'] });
  const trips = outdoorTrips(db, ana, clock);
  await trips.addSeason(plan.id, { part: 'hunting', label: 'Deer season', opens_on: '2046-11-01', closes_on: '2046-11-30', remind_days: 9 });
  await trips.addHarvest(plan.id, { animal: 'Deer', day: '2046-09-13', place: 'North ridge', tag_number: 'T-9', weight_lb: 130 });
  await trips.freezeHarvest((await db.get<{ id: number }>('SELECT id FROM outdoor_harvest WHERE plan_id = ?', [plan.id]))!.id);
  const item = (await plans(db, ana, clock).addItem(plan.id, { kind: 'thing', ref_id: tent.id })).items_list[0]!;
  await trips.updateBring(item.id, { returned: true, after_trip: 'clean' });
  await trips.updateBring(item.id, { after_done: true });
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const done = await bringIn(bob, zip, ['things', 'plans', 'trips']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const kept = async () => {
    const there = (await db.get<{ id: number }>('SELECT id FROM plans WHERE owner_id = ? AND name = ?', [bob, 'Camping weekend']))!.id;
    return {
      seasons: (await db.all<{ part: string; label: string; opens_on: string; closes_on: string | null; remind_days: number }>('SELECT part, label, opens_on, closes_on, remind_days FROM outdoor_seasons WHERE plan_id = ?', [there])).map((x) => [x.part, x.label, x.opens_on, x.closes_on, x.remind_days]),
      harvest: (await db.all<{ animal: string; day: string; place: string; tag_number: string; weight_lb: number; frozen: number }>('SELECT animal, day, place, tag_number, weight_lb, frozen FROM outdoor_harvest WHERE plan_id = ?', [there])).map((x) => [x.animal, x.day, x.place, x.tag_number, x.weight_lb, x.frozen]),
      things: (await db.all<{ label: string; ref_id: number | null; returned: number; after_trip: string | null; after_done: number }>("SELECT label, ref_id, returned, after_trip, after_done FROM plan_items WHERE plan_id = ? AND kind = 'thing'", [there]))
        .map((x) => [x.label, x.ref_id !== null, x.returned, x.after_trip, x.after_done]),
    };
  };
  const first = await kept();
  expect(first.seasons).toEqual([['hunting', 'Deer season', '2046-11-01', '2046-11-30', 9]]);
  expect(first.harvest).toEqual([['Deer', '2046-09-13', 'North ridge', 'T-9', 130, 1]]);
  expect(first.things).toEqual([['Family tent', true, 1, 'clean', 1]]);
  // The same file again adds nothing.
  await bringIn(bob, zip, ['things', 'plans', 'trips']);
  expect(await kept()).toEqual(first);
  // A trip's year is not read as a plain plan: its seasons come back through the trips only, once.
  const trip = await trips.create({ name: 'Lake weekend', parts: ['fishing'], day: '2046-06-13', end_day: '2046-06-15' });
  await trips.addSeason(trip.years[0]!.plan_id, { part: 'fishing', label: 'Walleye opener', opens_on: '2046-05-15' });
  // A trip's year can have guests too: they still come back with the plan.
  await holidays(db, ana, clock).addPerson(trip.years[0]!.plan_id, 'guest', { name: 'The neighbors' });
  const zip2 = (await exportEverything(db, ana, clock)).bytes;
  const carol = await person('carol', 'kid');
  await bringIn(carol, zip2, ['things', 'plans', 'trips']);
  expect(await db.get("SELECT COUNT(*) AS n FROM holiday_people h JOIN plans p ON p.id = h.plan_id WHERE p.owner_id = ? AND h.name = 'The neighbors'", [carol])).toEqual({ n: 1 });
  expect(await db.get("SELECT COUNT(*) AS n FROM outdoor_seasons s JOIN plans p ON p.id = s.plan_id WHERE p.owner_id = ? AND s.label = 'Walleye opener'", [carol])).toEqual({ n: 1 });
});

it('what is new about things goes out and comes back in: asset numbers, insured, gone, and fields of your own', async () => {
  const stuff = inventory(db, ana, clock);
  const kind = (await stuff.createKind({ name: 'Household' }))[0]!.id;
  const room = (await stuff.createPlace({ name: 'Den' }))[0]!.id;
  const tv = await stuff.createItem({ kind_id: kind, name: 'Television', place_id: room, insured: true, own_fields: [{ name: 'Remote', value: 'In the drawer' }, { name: 'Wall mount', value: 'Yes; "VESA"' }] });
  await stuff.createItem({ kind_id: kind, name: 'Lamp' });
  const rug = await stuff.createItem({ kind_id: kind, name: 'Rug', place_id: room });
  await stuff.letGo(rug.id, { how: 'sold', day: '2046-02-01', to: 'Mrs. Park, next door', price_cents: 4550 });
  await stuff.letGo(tv.id, { how: 'given', day: '2046-03-01' });
  await stuff.takeBack(tv.id);
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const files = await splitDownload(zip);
  expect(names(files)).toContain('thing-own-fields.csv');
  expect(rowsOf(files, 'thing-own-fields.csv')).toHaveLength(3);

  const first = await bringIn(bob, zip, ['places', 'things']);
  for (const kind of first.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  expect(first.kinds.find((k) => k.key === 'things')).toMatchObject({ found: 3, fresh: 3 });
  const mine = inventory(db, bob, clock);
  const all = [...(await mine.listItems()), ...(await mine.listItems({ gone: true }))];
  const look = (list: typeof all) => list.map((t) => [t.name, t.asset_no, t.insured, t.gone, t.own_fields]).sort();
  const before = [...(await stuff.listItems()), ...(await stuff.listItems({ gone: true }))];
  expect(look(all)).toEqual(look(before));
  expect(look(all)).toEqual(expect.arrayContaining([
    ['Rug', '000-003', false, { on: '2046-02-01', how: 'sold', to: 'Mrs. Park, next door', cents: 4550 }, []],
    ['Television', '000-001', true, null, [{ name: 'Remote', value: 'In the drawer' }, { name: 'Wall mount', value: 'Yes; "VESA"' }]],
  ]));
  expect((await mine.listItems()).map((t) => t.name)).toEqual(['Lamp', 'Television']);
  // The same file again adds nothing, and nothing of Ana's moved.
  const again = await bringIn(bob, zip, ['things']);
  expect(again.kinds.find((k) => k.key === 'things')).toMatchObject({ found: 3, fresh: 0, already: 3 });
  expect(look([...(await mine.listItems()), ...(await mine.listItems({ gone: true }))])).toEqual(look(all));
});

it('a goal keeps its plan, its settled day and its own cost lines (with who they are hidden from) through a download and bringing it in, and reading twice adds nothing', async () => {
  const plan = await plans(db, ana, clock).create({ name: 'Beach week', start_day: '2046-06-10', end_day: '2046-06-12' });
  const tool = goals(db, ana, clock);
  const made = await tool.start({ plan_id: plan.id, target_cents: 80000 });
  await tool.addLine(made.id, { label: 'Cabin', cents: 50000 });
  await tool.addLine(made.id, { label: 'Ferry', cents: null });
  await tool.addLine(made.id, { label: 'Surprise', cents: 1500, hidden_from: bob });
  await db.run("UPDATE money_goals SET settled_on = '2046-06-20' WHERE id = ?", [made.id]);
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const files = (await splitDownload(zip)).files;
  expect(files['money-goals.csv']).toContain('Beach week,800.00,2046-06-10,0.00,,Beach week,2046-06-10,2046-06-20');
  expect(files['money-goal-lines.csv']).toContain('Beach week,Surprise,15.00,bob');
  const importable = KINDS.filter((k) => k.importable).map((k) => k.key);
  const first = await bringIn(bob, zip, importable);
  for (const kind of first.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const there = async () => ({
    goal: await db.all('SELECT g.name, g.target_cents, g.settled_on, p.name AS plan, p.start_day FROM money_goals g JOIN plans p ON p.id = g.plan_id WHERE g.owner_id = ?', [bob]),
    lines: await db.all('SELECT l.label, l.cents, u.username AS hidden FROM money_goal_lines l JOIN money_goals g ON g.id = l.goal_id LEFT JOIN users u ON u.id = l.hidden_from WHERE g.owner_id = ? ORDER BY l.id', [bob]),
  });
  const kept = await there();
  expect(kept.goal).toEqual([{ name: 'Beach week', target_cents: 80000, settled_on: '2046-06-20', plan: 'Beach week', start_day: '2046-06-10' }]);
  expect(kept.lines).toEqual([{ label: 'Cabin', cents: 50000, hidden: null }, { label: 'Ferry', cents: null, hidden: null }, { label: 'Surprise', cents: 1500, hidden: 'bob' }]);
  // The hidden line is hidden from the person it was hidden from.
  const bobsPlan = (await db.get<{ id: number }>('SELECT id FROM plans WHERE owner_id = ?', [bob]))!.id;
  expect((await goals(db, bob, clock).forPlan(bobsPlan, bob)).cost.lines.map((l) => l.label)).toEqual(['Cabin', 'Ferry']);
  await bringIn(bob, zip, importable);
  expect(await there()).toEqual(kept);
});

it('a holiday year keeps its checked-off thawing, cooking and recipe steps through a download, and an older download still comes in', async () => {
  const k = kitchen(db, ana, clock);
  const roast = (await k.createRecipe({ title: 'Roast', ingredients_text: '1 roast', cook_minutes: 240 })).id;
  await prep(db, ana, clock).setRecipeSteps(roast, [{ words: 'Salt the roast', rule: 'night_before', at: '20:00' }]);
  const mine = holidays(db, ana, clock);
  const year = (await mine.create({ name: 'Midwinter', rule: { kind: 'fixed', month: 12, day: 20 } })).years[0]!.plan_id;
  await plans(db, ana, clock).setFood(year, { served_at: '17:00', food_kind: 'meal' });
  await plans(db, ana, clock).addFood(year, { label: 'Ham', thaw_pounds: 8 });
  await plans(db, ana, clock).addItem(year, { kind: 'recipe', ref_id: roast });
  const steps = (await mine.year(year)).countdown.steps;
  const wanted = steps.filter((s) => s.source === 'thaw' || s.source === 'cook' || s.source === 'recipe');
  expect(wanted.map((s) => s.source).sort()).toEqual(['cook', 'recipe', 'thaw']);
  for (const s of wanted) await mine.tick(year, s.key, true);
  const here = (await mine.year(year)).countdown.steps;
  expect(here.filter((s) => s.done)).toHaveLength(3);
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const { files } = await splitDownload(zip);
  expect(files['plan-checks.csv']).toContain('thaw food,Ham');
  await bringIn(bob, zip, ['recipes', 'plans', 'holidays']);
  const theirs = (await holidays(db, bob, clock).list())[0]!.years[0]!.plan_id;
  const there = (await holidays(db, bob, clock).year(theirs)).countdown.steps;
  expect(there.map((s) => [s.source, s.words, s.done]).sort()).toEqual(here.map((s) => [s.source, s.words, s.done]).sort());
  expect(there.filter((s) => s.done)).toHaveLength(3);
  // A download from before the check marks were kept still comes in, with nothing checked.
  const cy = await person('cy', 'kid');
  delete files['plan-checks.csv'];
  const old = await bringInDownload(db, cy, files, ['recipes', 'plans', 'holidays'], clock);
  for (const kind of old.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const bare = (await holidays(db, cy, clock).year((await holidays(db, cy, clock).list())[0]!.years[0]!.plan_id)).countdown.steps;
  expect(bare.filter((s) => s.done)).toHaveLength(0);
});

it('who may see a private thing and a spending category comes back, for the people who are here', async () => {
  const things = inventory(db, ana, clock);
  await ready(things, ...SETS.hunting);
  const kinds = await things.listKinds();
  const rifle = (await things.createItem({ kind_id: kinds.find((x) => x.name === 'Firearms')!.id, name: 'Old rifle' })).id;
  await things.shareWith(rifle, [bob]);
  await things.createItem({ kind_id: kinds.find((x) => x.name === 'Firearms')!.id, name: 'Other rifle' });
  const spend = money(db, ana, clock);
  await spend.addCategory({ name: 'Food', monthly_cents: 50_000, shared_with: [bob] });
  await spend.addCategory({ name: 'Mine alone', monthly_cents: 1000 });
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const { files } = await splitDownload(zip);
  expect(files['things.csv']).toContain('Shared with');
  const cy = await person('cy', 'kid');
  const done = await bringIn(cy, zip, ['things', 'money']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const sharedItems = await db.all<{ name: string; who: string }>('SELECT i.name, u.username AS who FROM item_shares s JOIN items i ON i.id = s.item_id JOIN users u ON u.id = s.user_id WHERE i.owner_id = ?', [cy]);
  expect(sharedItems).toEqual([{ name: 'Old rifle', who: 'bob' }]);
  const sharedCategories = await db.all<{ name: string; who: string }>('SELECT c.name, u.username AS who FROM money_shares s JOIN money_categories c ON c.id = s.category_id JOIN users u ON u.id = s.user_id WHERE c.owner_id = ?', [cy]);
  expect(sharedCategories).toEqual([{ name: 'Food', who: 'bob' }]);
  // A name this Life Is does not know is left out, never turned into everyone.
  const lone = await person('dee', 'kid');
  const away = await bringInDownload(db, lone, { ...files, 'things.csv': files['things.csv']!.replace(/bob/g, 'zed'), 'money-categories.csv': files['money-categories.csv']!.replace(/bob/g, 'zed') }, ['things', 'money'], clock);
  for (const kind of away.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  expect(await db.all('SELECT 1 FROM item_shares s JOIN items i ON i.id = s.item_id WHERE i.owner_id = ?', [lone])).toEqual([]);
  expect(await db.all('SELECT 1 FROM money_shares s JOIN money_categories c ON c.id = s.category_id WHERE c.owner_id = ?', [lone])).toEqual([]);
});

it('splits and savings pots go out and come back: people by sign-in name, typed names as typed, what was settled, and pots with their lines', async () => {
  const mine = splits(db, ana, clock);
  const made = await mine.create({ what: 'Pizza night', total_cents: 6001, day: '2046-03-04', note: 'Friday', people: [{ user_id: ana, paid: true }, { user_id: bob }, { name: 'Hank' }] });
  const hank = (await mine.list()).splits.find((x) => x.id === made.id)!.shares.find((x) => x.typed)!;
  await mine.settle(hank.id, true);
  await mine.create({ what: 'Cabin', total_cents: 30000, day: '2046-03-01', people: [{ user_id: bob, paid: true, mode: 'percent', percent: 50 }, { user_id: ana }, { name: 'Loretta', mode: 'amount', cents: 5000 }] });
  const car = await pots(db, ana, clock).create({ name: 'The car', shared_with: [bob] });
  await pots(db, ana, clock).addLine(car.id, { cents: 20000, note: 'Refund', day: '2046-03-01' });
  await pots(db, ana, clock).addLine(car.id, { cents: -4550, note: 'Tires', day: '2046-03-03' });
  const done = await pots(db, ana, clock).create({ name: 'Old gifts' });
  await pots(db, ana, clock).update(done.id, { closed: true });
  await pots(db, bob, clock).create({ name: 'Bob only' });
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const { files } = await splitDownload(zip);
  expect(Object.keys(files).some((k) => k.endsWith('splits.csv'))).toBe(true);
  expect(files[Object.keys(files).find((k) => k.endsWith('money-pots.csv'))!]).not.toContain('Bob only');

  const out = (await mine.list()).splits;
  const dana = await person('dana');
  const first = await bringInDownload(db, dana, files, ['splits', 'pots'], clock);
  for (const kind of first.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  expect(first.kinds.find((k) => k.key === 'splits')).toMatchObject({ found: 2, fresh: 2, already: 0 });
  expect(first.kinds.find((k) => k.key === 'pots')).toMatchObject({ found: 2, fresh: 2, already: 0 });
  const back = (await splits(db, dana, clock).list()).splits;
  const plain = (x: { what: string; total_cents: number; day: string; note: string | null; paid_by: string; shares: { who: string; cents: number; paid: boolean; typed: boolean; settled_on: string | null }[] }) =>
    [x.what, x.total_cents, x.day, x.note, x.paid_by, x.shares.map((h) => [h.who, h.cents, h.paid, h.typed, h.settled_on])];
  expect(back.map(plain)).toEqual(out.map(plain));
  expect(back.find((x) => x.what === 'Pizza night')!.shares.find((h) => h.who === 'Hank')).toMatchObject({ typed: true, settled_on: '2046-03-05' });
  const potsBack = (await pots(db, dana, clock).list()).pots;
  expect(potsBack.map((x) => [x.name, x.balance, x.closed_on, x.shared_with.map((h) => h.name), x.lines.map((l) => [l.day, l.cents, l.note])]))
    .toEqual([['The car', 15450, null, ['bob'], [['2046-03-03', -4550, 'Tires'], ['2046-03-01', 20000, 'Refund']]], ['Old gifts', 0, '2046-03-05', [], []]]);
  // A second time adds nothing.
  const again = await bringInDownload(db, dana, files, ['splits', 'pots'], clock);
  expect(again.kinds.find((k) => k.key === 'splits')).toMatchObject({ found: 2, fresh: 0, already: 2 });
  expect(again.kinds.find((k) => k.key === 'pots')).toMatchObject({ found: 2, fresh: 0, already: 2 });
  // A download made before splits and pots existed still comes back, with nothing for them.
  const older = Object.fromEntries(Object.entries(files).filter(([k]) => !/splits\.csv$|money-pots\.csv$/.test(k)));
  const eve = await person('eve', 'kid');
  const old = await bringInDownload(db, eve, older, ['splits', 'pots', 'money'], clock);
  for (const kind of old.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  expect((await splits(db, eve, clock).list()).splits).toEqual([]);
});

it('cooking mode: a step fix goes out with the recipe, a place only in its own person\'s download, and both come back in once', async () => {
  const k = kitchen(db, ana, clock);
  const pasta = await k.createRecipe({ title: 'Pasta', servings: 4, ingredients_text: '4 tbsp butter\n2 cloves garlic', steps_text: '# Sauce\nMelt the butter.\n\nAdd the garlic.' });
  const meal = await k.addPlan({ day: '2046-03-05', meal: 'dinner', recipe_id: pasta.id });
  const hers = cookingMode(db, ana, clock);
  await hers.fixStep(pasta.id, 1, [{ name: 'Butter', amount: 'half of it' }, { name: 'Garlic' }]);
  await hers.fixStep(pasta.id, 2, []);
  await hers.savePlace(pasta.id, { step: 2, servings: 6, checked_ingredients: [0], checked_steps: [1], meal_plan_id: meal.id, updated_at: '2046-03-05T10:00:00Z' });

  const zip = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  expect(rowsOf(zip, 'cooking-step-fixes.csv')).toEqual([
    'Recipe,Step,Ingredient,Amount', 'Pasta,add the garlic.,,', 'Pasta,melt the butter.,Butter,half of it', 'Pasta,melt the butter.,Garlic,',
  ]);
  expect(rowsOf(zip, 'cooking-places.csv')[1]).toBe('Pasta,2,6,0,1,2046-03-05,dinner,2046-03-05T10:00:00.000Z');
  expect(zip.files['README.txt']).toContain('cooking-places.csv');
  expect(zip.files['README.txt']).toContain('cooking-step-fixes.csv');

  // Another adult in the household has the fix (the recipe is the household's) and not the place.
  const cy = await person('cy');
  const theirs = await splitDownload((await exportEverything(db, cy, clock)).bytes);
  expect(rowsOf(theirs, 'cooking-step-fixes.csv')).toHaveLength(4);
  expect(rowsOf(theirs, 'cooking-places.csv')).toHaveLength(1);

  // Brought into someone else's Life Is: the recipe first, then the fix and the place.
  const importable = KINDS.filter((k2) => k2.importable).map((k2) => k2.key);
  const first = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, importable);
  for (const kind of first.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const byKey = Object.fromEntries(first.kinds.map((x) => [x.key, x]));
  expect(byKey.stepfixes).toMatchObject({ found: 2, fresh: 2, already: 0 });
  expect(byKey.cookingplaces).toMatchObject({ found: 1, fresh: 1, already: 0 });
  const mine = cookingMode(db, bob, clock);
  const bobsPasta = (await kitchen(db, bob, clock).listRecipes()).find((r) => r.title === 'Pasta')!;
  const steps = (await mine.stepAmounts(bobsPasta.id)).steps;
  expect(steps.map((s) => s.uses.map((u) => u.text))).toEqual([[], ['Butter: half of it', 'Garlic'], []]);
  expect(await mine.getPlace(bobsPasta.id)).toMatchObject({ step: 2, servings: 6, checked_ingredients: [0], checked_steps: [1], updated_at: '2046-03-05T10:00:00.000Z' });
  // Twice adds nothing.
  const again = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, importable);
  const twice = Object.fromEntries(again.kinds.map((x) => [x.key, x]));
  expect(twice.stepfixes).toMatchObject({ fresh: 0, already: 2 });
  expect(twice.cookingplaces).toMatchObject({ fresh: 0, already: 1 });
  // Ana's own place did not change.
  expect(await hers.getPlace(pasta.id)).toMatchObject({ step: 2 });
});

it('Cooked it notes and "or" lines go out with the recipe, come back in once, and an older download still comes back', async () => {
  const k = kitchen(db, ana, clock);
  const r = await k.createRecipe({ title: 'Turkey and gravy', ingredients_text: '1 lb ground meat: ground turkey or ground beef\n1 cup gravy with onions' });
  await k.cookedIt(r.id, 'less salt');
  await k.cookedIt(r.id, null);
  const zip = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  expect(rowsOf(zip, 'recipe-cooked.csv').sort()).toEqual(['Recipe,Day,Note', 'Turkey and gravy,2046-03-05,', 'Turkey and gravy,2046-03-05,less salt'].sort());
  expect(zip.files['README.txt']).toContain('recipe-cooked.csv');

  const importable = KINDS.filter((k2) => k2.importable).map((k2) => k2.key);
  const first = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, importable);
  for (const kind of first.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  expect(first.kinds.find((x) => x.key === 'cooked')).toMatchObject({ found: 2, fresh: 2, already: 0 });
  const theirs = kitchen(db, bob, clock);
  const back = await theirs.getRecipe((await theirs.listRecipes()).find((x) => x.title === 'Turkey and gravy')!.id);
  expect(back.cooked.map((c) => c.note).sort()).toEqual(['less salt', null]);
  // The line with choices comes back with its amount and its first choice, and can be made from either.
  expect([back.ingredients[0]!.quantity, back.ingredients[0]!.unit, back.ingredients[0]!.ingredient]).toEqual([1, 'lb', 'ground turkey']);
  await theirs.savePantry({ name: 'ground beef', quantity: 1, unit: 'lb' });
  expect((await theirs.canMake(back.id)).have).toBe(1);
  // A second time adds nothing.
  const again = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, importable);
  expect(again.kinds.find((x) => x.key === 'cooked')).toMatchObject({ fresh: 0, already: 2 });
  // A download made before Cooked it existed still comes back, with no days on the recipe.
  const older = Object.fromEntries(Object.entries((await splitDownload((await exportEverything(db, ana, clock)).bytes)).files).filter(([name]) => name !== 'recipe-cooked.csv'));
  const eve = await person('eve', 'kid');
  const old = await bringInDownload(db, eve, older, importable, clock);
  for (const kind of old.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const eves = kitchen(db, eve, clock);
  expect((await eves.getRecipe((await eves.listRecipes())[0]!.id)).cooked).toEqual([]);
});

it('the tax rate, trip budget, and foods marked taxable or a treat go out, and the marks come back in', async () => {
  const cook = kitchen(db, ana, clock);
  const mine = shopping(db, ana, clock);
  await cook.addGrocery({ label: 'Cookies' });
  const cookies = (await cook.listGrocery()).find((g) => g.label === 'Cookies')!;
  await mine.setMarks(cookies.id, { taxable: true, treat: true });
  await mine.setTax(825);
  await mine.setTripBudget({ budget_cents: 5000, treat_cents: 500 });
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const { files } = await splitDownload(zip);
  expect(files['food-marks.csv']).toContain('Cookies,yes,yes');
  expect(files['settings.csv']).toContain('825');
  const done = await bringIn(bob, zip, ['grocery']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  await kitchen(db, bob, clock).addGrocery({ label: 'Cookies' });
  const line = (await kitchen(db, bob, clock).listGrocery()).find((g) => g.label === 'Cookies')!;
  expect((await shopping(db, bob, clock).summary()).lines.find((l) => l.id === line.id)).toMatchObject({ taxable: true, treat: true });
});

it('off budget marks go out and come back, for a food and for a line that is not food; an older file without the column still comes in', async () => {
  const cook = kitchen(db, ana, clock);
  const mine = shopping(db, ana, clock);
  await cook.addGrocery({ label: 'Birthday candles' });
  const food = (await cook.listGrocery()).find((g) => g.label === 'Birthday candles')!;
  await mine.setMarks(food.id, { off_budget: true });
  await cook.addGroceryOnce({ label: 'AAA batteries' });
  const batteries = (await cook.listGrocery()).find((g) => g.label === 'AAA batteries')!;
  await mine.setMarks(batteries.id, { off_budget: true });
  const zip = (await exportEverything(db, ana, clock)).bytes;
  const { files } = await splitDownload(zip);
  expect(files['food-marks.csv']).toContain('Off budget');
  expect(files['food-marks.csv']).toMatch(/Birthday candles,no,no,yes/);
  expect(files['grocery-list.csv']).toMatch(/AAA batteries.*yes/);
  const done = await bringIn(bob, zip, ['grocery']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const offFor = async (label: string) => (await db.get<{ off: number }>('SELECT CASE WHEN g.ingredient_id IS NULL THEN g.off_budget ELSE i.off_budget END AS off FROM grocery g LEFT JOIN ingredients i ON i.id = g.ingredient_id WHERE g.owner_id = ? AND g.label = ?', [bob, label]))!.off;
  expect(await offFor('AAA batteries')).toBe(1);
  expect(await offFor('Birthday candles')).toBe(1);
  // Without the column (a file from before) the lines still come in, not marked.
  const old = await bringInDownload(db, bob, { 'grocery-list.csv': 'What,Amount,Unit,Notes,From the week’s meals,Got it\r\nOld soap,,,,,\r\n' }, ['grocery'], clock);
  for (const kind of old.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  expect(await offFor('Old soap')).toBe(0);
});

it('a room map goes out and comes back: the grid, and the boxes each spot takes; a second time adds nothing; an older download still comes in', async () => {
  const mine = inventory(db, ana, clock);
  const room = (await db.run('INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (?, NULL, ?, ?)', [ana, 'Garage', 'now'])).lastId;
  const shelf = (await db.run('INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (?, ?, ?, ?)', [ana, room, 'Tool shelf', 'now'])).lastId;
  const loose = (await db.run('INSERT INTO places (owner_id, parent_id, name, created_at) VALUES (?, ?, ?, ?)', [ana, room, 'Loose bin', 'now'])).lastId;
  expect((await mine.listPlaces()).length).toBe(3);
  const map = roomMap(db, ana, clock);
  await map.setGrid(room, 4, 3);
  await map.placeSpot(room, shelf, { x: 1, y: 0, w: 2, h: 2 });
  const split = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const rows = rowsOf(split, 'places.csv');
  expect(rows[0]).toContain('Map boxes across');
  expect(rows.join('|')).toContain('Garage,');
  const done = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, ['places']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const theirRoom = (await inventory(db, bob, clock).listPlaces()).find((p) => p.name === 'Garage')!;
  const theirs = await roomMap(db, bob, clock).get(theirRoom.id);
  expect(theirs.grid).toEqual({ cols: 4, rows: 3 });
  expect(theirs.spots.map((s) => [s.name, s.box])).toEqual([['Tool shelf', { x: 1, y: 0, w: 2, h: 2 }], ['Loose bin', null]]);
  expect(loose).toBeGreaterThan(0);
  const again = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, ['places']);
  for (const kind of again.kinds) expect(kind.fresh, kind.key).toBe(0);
  // A download from before room maps has no map columns: the places still come in, with no map.
  const old = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const lines = old.files['places.csv']!.split(/\r?\n/);
  const keep = lines[0]!.split(',').indexOf('Things in it') + 1;
  old.files['places.csv'] = lines.map((l) => l.split(',').slice(0, keep).join(',')).join('\r\n');
  const carl = (await db.run("INSERT INTO users (username, password_hash, created_at) VALUES ('carl', 'x', 'now')")).lastId;
  const older = await bringInDownload(db, carl, old.files, ['places'], clock);
  for (const kind of older.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  const carlRoom = (await inventory(db, carl, clock).listPlaces()).find((p) => p.name === 'Garage')!;
  expect((await roomMap(db, carl, clock).get(carlRoom.id)).grid).toBeNull();
  expect((await inventory(db, carl, clock).listPlaces()).map((p) => p.name).sort()).toEqual(['Garage', 'Loose bin', 'Tool shelf']);
});

it('the allergy watch goes out and comes back: allergens and who for, own words, changed swaps, and the last label check of a food; a second time adds nothing; an older download still comes in', async () => {
  const a = allergies(db, ana, clock);
  await kitchen(db, ana, clock).savePantry({ name: 'Crackers', quantity: 1, unit: 'box' });
  const food = (await db.get<{ id: number }>("SELECT id FROM ingredients WHERE name = 'Crackers'"))!.id;
  await a.watch('dairy', true, 'Hank');
  await a.watch('eggs', true);
  await a.addWord('dairy', 'labneh');
  await a.setSwap('dairy', 'milk', 'rice milk, same amount');
  await a.setSwap('eggs', 'egg', '');
  await a.check('Flour, whey powder', food);
  const split = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const text = rowsOf(split, 'allergies.csv').join('|');
  expect(text).toContain('Watching,dairy,,Hank');
  expect(text).toContain('Word,dairy,labneh');
  expect(text).toContain('Swap,dairy,milk,"rice milk');
  expect(text).toContain('Checked,,Crackers');
  const done = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, ['pantry', 'allergies']);
  for (const kind of done.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
  expect(done.kinds.find((k) => k.key === 'allergies')).toMatchObject({ found: 6, fresh: 6 });
  const theirs = (await allergies(db, bob, clock).setup()).allergens;
  expect(theirs.filter((x) => x.watching).map((x) => [x.key, x.person])).toEqual([['dairy', 'Hank'], ['eggs', null]]);
  expect(theirs.find((x) => x.key === 'dairy')!.words.some((w) => w.word === 'labneh')).toBe(true);
  expect(theirs.find((x) => x.key === 'dairy')!.swaps.find((x) => x.word === 'milk')!.text).toBe('rice milk, same amount');
  expect(theirs.find((x) => x.key === 'eggs')!.swaps.find((x) => x.word === 'egg')).toMatchObject({ text: '', removed: true });
  const checked = (await allergies(db, bob, clock).status()).foods;
  expect(checked.map((f) => [f.name, f.checked_on, f.found.map((h) => h.word)])).toEqual([['Crackers', '2046-03-05', ['whey']]]);
  const again = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, ['pantry', 'allergies']);
  for (const kind of again.kinds) expect(kind.fresh, kind.key).toBe(0);
  // A download from before the allergy watch.
  const { files } = split;
  delete files['allergies.csv'];
  const old = await bringInDownload(db, ana, files, KINDS.filter((k) => k.importable).map((k) => k.key), clock);
  for (const kind of old.kinds) expect(kind.ok, `${kind.key}: ${kind.problem}`).toBe(true);
});

it('a grown-ups-only title stays grown-ups only through the download, and a copy lent to a household member comes back linked to them; an older download without the column comes back as before', async () => {
  const mine = media(db, ana, clock);
  const sam = (await upkeep(db, ana, clock).addMember('Sam')).find((m) => m.name === 'Sam')!.id;
  await mine.create({ type: 'film', title: 'Late Show', grown_ups: true }, { format: 'DVD' });
  const kind = await mine.create({ type: 'film', title: 'Kitten Day' }, { format: 'DVD' });
  await mine.checkOut(kind.copies[0]!.id, { member_id: sam });
  await db.run('UPDATE household_members SET name = ? WHERE id = ?', ['Samuel', sam]);
  const split = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  expect(rowsOf(split, 'collection.csv')[0]).toContain('Grown-ups only');
  expect(rowsOf(split, 'copies.csv').join('|')).toContain('Samuel'); // the renamed child, not the name typed once
  const done = await bringIn(bob, (await exportEverything(db, ana, clock)).bytes, ['household', 'collection']);
  for (const k of done.kinds) expect(k.ok, `${k.key}: ${k.problem}`).toBe(true);
  const theirs = await media(db, bob, clock).list();
  expect(theirs.map((m) => [m.title, m.grown_ups])).toEqual([['Kitten Day', false], ['Late Show', true]]);
  const out = await db.get<{ lent_to: string; lent_member: number | null }>('SELECT c.lent_to, c.lent_member FROM media_copies c JOIN media m ON m.id = c.media_id WHERE m.owner_id = ? AND m.title = ?', [bob, 'Kitten Day']);
  expect(out!.lent_to).toBe('Samuel');
  expect(out!.lent_member).not.toBeNull();
  // A download from before the column: nothing is marked.
  const bare = { ...split.files };
  bare['collection.csv'] = bare['collection.csv']!.split('\r\n').map((line, n) => (n === 0 ? line.replace(',Grown-ups only', '') : line.replace(/,(yes|no|)$/i, ''))).join('\r\n');
  expect(bare['collection.csv']).not.toContain('Grown-ups only');
  const other = await person('cy');
  const back = await bringInDownload(db, other, bare, ['collection'], clock);
  for (const k of back.kinds) expect(k.ok, `${k.key}: ${k.problem}`).toBe(true);
  expect((await media(db, other, clock).list()).map((m) => m.grown_ups)).toEqual([false, false]);
});

// ==================== the download in Spanish ====================

/** A file name or folder on its own needs no words (the spreadsheets keep their English names in every language). */
const JUST_A_NAME = /^[\w-]+\.(csv|json)$|^[\w-]+\/$/;

it('has a Spanish line for every English sentence the README can say, and none left over', () => {
  const needed = readmeSentences().filter((english) => !JUST_A_NAME.test(english));
  expect(needed.length).toBeGreaterThan(200);
  expect(needed.filter((english) => !SPANISH[english]), 'English with no Spanish (add it to core/src/exportAllEs.ts)').toEqual([]);
  expect(Object.keys(SPANISH).filter((english) => !needed.includes(english)), 'Spanish for an English line that is gone').toEqual([]);
  // The holes ({today}, {names}) are the same in both, so nothing is lost when it is filled in.
  for (const english of needed) expect((SPANISH[english]!.match(/\{\w+\}/g) ?? []).sort(), english).toEqual((english.match(/\{\w+\}/g) ?? []).sort());
});

it('writes the README in Spanish for es, changes nothing else, and any other language is English', async () => {
  await fill(ana);
  const english = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const spanish = await splitDownload((await exportEverything(db, ana, clock, undefined, 'es')).bytes);
  for (const other of ['ru', 'tr', '', 'fr', 'ES', 'en']) {
    const same = await splitDownload((await exportEverything(db, ana, clock, undefined, other)).bytes);
    expect(same.files['README.txt'], other).toBe(english.files['README.txt']);
  }

  // The same files, with the same names, columns and rows. Only the README is different.
  expect(Object.keys(spanish.files)).toEqual(Object.keys(english.files));
  expect([...spanish.pictures.keys()]).toEqual([...english.pictures.keys()]);
  for (const name of Object.keys(english.files)) if (name !== 'README.txt') expect(spanish.files[name], name).toBe(english.files[name]);

  const was = english.files['README.txt']!.split(/\r?\n/);
  const now = spanish.files['README.txt']!.split(/\r?\n/);
  expect(now.length).toBe(was.length);
  // A line the same in both is blank, a rule, a file name or a count: never a sentence.
  const noWords = /^$|^=+$|^\s*[\w./-]+(: \d+)?$/;
  const same = was.filter((line, i) => line === now[i] && !noWords.test(line));
  expect(same).toEqual([]);
  const text = spanish.files['README.txt']!;
  expect(text.startsWith('Todo lo que guardas en Life Is\r\n')).toBe(true);
  expect(text).toContain('Creado el 2046-03-05 a las 10:00');
  expect(text).toContain('QUÉ SE DEJÓ FUERA Y POR QUÉ');
  expect(text).toContain('Tu contraseña');
  expect(text).toContain('Life Is');
  expect(text).not.toContain('WHAT IS IN IT');
  expect(text).not.toContain('Nothing is ever overwritten');
  // Words with a number in them are filled in.
  expect(text).toMatch(/ recetas en el formato abierto de recetas, \d+ fotos y documentos\./);
  expect(text).not.toMatch(/\{\w+\}/);
});

it('brings a Spanish download back in exactly like an English one', async () => {
  await fill(ana);
  const first = await person('kid one', 'kid');
  const second = await person('kid two', 'kid');
  const english = (await exportEverything(db, ana, clock)).bytes;
  const spanish = (await exportEverything(db, ana, clock, undefined, 'es')).bytes;
  const chosen = KINDS.filter((k) => k.importable).map((k) => k.key);

  // What it says it holds, and the day it was made, are read from the Spanish README too.
  const looked = await lookAtDownload(db, first, (await splitDownload(english)).files, clock);
  const lookedEs = await lookAtDownload(db, second, (await splitDownload(spanish)).files, clock);
  expect(looked.made_on).toBe('2046-03-05');
  expect(lookedEs).toEqual(looked);

  const into = await bringIn(first, english, chosen);
  const intoEs = await bringIn(second, spanish, chosen);
  expect(into.kinds.filter((k) => k.ok).length).toBeGreaterThan(10);
  expect(intoEs.kinds).toEqual(into.kinds);
  expect(intoEs.kept).toEqual(into.kept);
  expect(intoEs.pending.map(({ id, ...rest }) => rest)).toEqual(into.pending.map(({ id, ...rest }) => rest));
  // And it adds nothing the second time, as with English.
  const again = await bringIn(second, spanish, chosen);
  for (const kind of again.kinds.filter((k) => k.found > 0)) expect(kind, kind.key).toMatchObject({ ok: true, fresh: 0, already: kind.found });
});

it('puts every spreadsheet in everything.json too, row for row', async () => {
  await fill(ana);
  const zip = await splitDownload((await exportEverything(db, ana, clock)).bytes);
  const all = JSON.parse(zip.files['everything.json']!);
  expect(all.format).toBe('lifeis-everything');
  const csvs = Object.keys(zip.files).filter((p) => p.endsWith('.csv') && !p.includes('/'));
  expect(Object.keys(all.tables).length).toBe(csvs.length);
  for (const path of csvs) expect(all.tables[path.replace(/\.csv$/, '')]).toBeDefined();
  expect(all.tables.recipes.some((r: Record<string, unknown>) => String(r.Title).startsWith('Leek soup'))).toBe(true);
});
