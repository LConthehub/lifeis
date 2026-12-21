// Bringing a MealBoard export in: a zip of MealBoard's own files (made up here: its recipes, a picture, its planned meals,
// meal types, one saved menu, aisles and the names it offered while typing) is opened by the page, looked over, brought in,
// and brought in again. Then what came in is seen: a recipe's stars, nutrition, prep note and picture, The week with an
// own-named meal, Any time, Leftovers and a note, a past week, the saved menu in Templates, a name offered while typing,
// and a new meal name of your own. All at phone width (375px), with pictures of each part.
import { crc32, deflateRawSync, deflateSync } from 'node:zlib';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 500) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

// ---- the file, made the way MealBoard's export is laid out ----

function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const { path, bytes } of files) {
    const name = Buffer.from(path, 'utf8');
    const plain = Buffer.from(bytes);
    const packed = deflateRawSync(plain);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0); shared.writeUInt16LE(0x0800, 2); shared.writeUInt16LE(8, 4);
    shared.writeUInt32LE(crc32(plain), 10); shared.writeUInt32LE(packed.length, 14); shared.writeUInt32LE(plain.length, 18); shared.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), shared, name, packed]);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); shared.copy(entry, 6); entry.writeUInt32LE(offset, 42);
    directory.push(entry, name); parts.push(local); offset += local.length;
  }
  const dir = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

function png(width, height, [r, g, b]) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => [r, g, b]).flat())]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}

const dayText = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const monday = new Date(); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
const plus = (n) => { const d = new Date(monday); d.setDate(d.getDate() + n); return dayText(d); };

const ing = (name, quantity, section, prep = '') => ({ name, quantity, section, prep, isGroupHeader: false });
const RECIPES = [
  { name: "Charlie's Chili", desc: 'A big pot.', numServings: 6, rating: '4.5', createdDate: '09-06-2024 10:15:00', categories: ['Dinner'],
    ingredients: [{ name: 'For the pot', isGroupHeader: true }, ing('ground beef', '1 lb', 'Meat'), ing('kidney beans', '1 can', 'Pantry'), ing('onion', '1', 'Produce', 'diced')],
    preparation: 'Brown the beef.\n\nAdd everything else and simmer.' },
  { name: "Hank's Salad", numServings: 2, rating: '0.0', nutritionalInfo: 'Calories 210\nProtein 6 g', ingredients: [ing('lettuce', '1 head', 'Produce'), ing('feta', '4 oz', 'Dairy')], preparation: 'Toss it.' },
  { name: "Loretta's Roast", numServings: 8, ingredients: [ing('beef roast', '3 lb', 'Meat')], preparation: 'Roast it low and slow.',
    prepReminder: { enabled: true, day: 'TheDayBefore', hour: 21, minute: 0, message: 'Thaw the roast' } },
  { name: 'Quiet Oatmeal', numServings: 1, ingredients: [ing('rolled oats', '1 cup', 'Pantry')], preparation: 'Cook the oats.',
    prepReminder: { enabled: false, day: 'TheDayBefore', hour: 20, minute: 30, message: 'Soak the oats' } },
  { name: 'Pancakes with a Picture', numServings: 4, ingredients: [ing('flour', '2 cups', 'Pantry'), ing('milk', '1 cup', 'Dairy')], preparation: 'Mix and fry.', lifeisPhoto: 'photos/pancakes.png' },
];
const item = (name, mealTypeName, sourceType, extra = {}) => ({ name, mealTypeName, sourceType, servingsToPrepare: 4, notes: '', isLeftover: false, ...extra });
const MEALPLANS = [
  { dateStr: plus(-7), mealPlanItems: [item('Pancakes with a Picture', 'Breakfast', 'Recipe'), item("Charlie's Chili", 'Dinner', 'Recipe')] },
  { dateStr: plus(-6), mealPlanItems: [item('Pickled beets', 'Preserving Time', 'PantryItem')] },
  { dateStr: plus(0), mealPlanItems: [item("Charlie's Chili", 'Dinner', 'Recipe'), item("Hank's Salad", 'Meal Prep', 'Recipe')] },
  { dateStr: plus(1), mealPlanItems: [item("Charlie's Chili", 'Lunch', 'Recipe', { isLeftover: true, notes: 'Eat before Friday' })] },
  { dateStr: plus(2), mealPlanItems: [item('Takeout pizza', null, 'PantryItem')] },
  { dateStr: plus(3), mealPlanItems: [item('Lemon water', 'Drink', 'PantryItem')] },
];
const MEALTYPES = [['Breakfast', 7, 30], ['Lunch', 12, 0], ['Dinner', 18, 0], ['Snacks', 15, 0], ['Drink', 15, 0], ['Prep Ingredients', 16, 0], ['Meal Prep', 17, 0], ['Preserving Time', 19, 30]]
  .map(([name, hour, minute]) => ({ name, hour, minute }));
const MENUS = [{ name: 'School week', mealPlanDays: [
  { dayStr: '1', mealPlanItems: [item("Loretta's Roast", 'Dinner', 'Recipe')] },
  { dayStr: '2', mealPlanItems: [item("Hank's Salad", 'Lunch', 'Recipe'), item('Toast', 'Breakfast', 'PantryItem')] },
] }];
const AISLES = ['Produce', 'Dairy', 'Meat', 'Bakery', 'Frozen', 'Pantry'];
const BANK = ['Zucchini noodles', 'Apples', 'Bananas', 'Carrots', 'Celery', 'Cheddar', 'Chives', 'Cilantro', 'Cucumber', 'Eggplant', 'Garlic', 'Ginger', 'Grapes', 'Honey', 'Kale', 'Leeks', 'Limes',
  'Mushrooms', 'Nutmeg', 'Olive oil', 'Oregano', 'Parsley', 'Peaches', 'Pears', 'Radishes', 'Rice vinegar', 'Spinach', 'Thyme', 'Tofu', 'Walnuts'];
const file = zip([
  { path: 'recipes.json', bytes: JSON.stringify(RECIPES) },
  { path: 'mealplans.json', bytes: JSON.stringify(MEALPLANS) },
  { path: 'mealtypes.json', bytes: JSON.stringify(MEALTYPES) },
  { path: 'menus.json', bytes: JSON.stringify(MENUS) },
  { path: 'aisles.json', bytes: JSON.stringify(AISLES) },
  { path: 'ingredientsbank.json', bytes: JSON.stringify({ names: BANK }) },
  { path: 'categories.json', bytes: JSON.stringify(['Dinner', 'Breakfast']) },
  { path: 'photos/pancakes.png', bytes: png(120, 80, [200, 120, 40]) },
]);

// ---- the page, at phone width ----

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 700) => page.waitForTimeout(ms);
const dialog = page.getByRole('dialog');
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= 375 && document.body.scrollWidth <= 375);
const named = (name, buffer) => ({ name, mimeType: 'application/zip', buffer });
const shot = (name) => page.screenshot({ path: `${shots}/mealboard-${name}-375.png` });
const small = () => page.evaluate(() => [...document.querySelectorAll('[role=dialog] button:not([aria-label=Close]), [role=dialog] select, [role=dialog] textarea, [role=dialog] input[type=text], [role=dialog] input[type=time], [role=dialog] input[type=number], [role=dialog] input:not([type])')]
  .map((b) => [(b.getAttribute('aria-label') || b.textContent || b.type).trim().slice(0, 24), Math.round(b.getBoundingClientRect().height)]).filter(([, h]) => h > 0 && h < 43.5));
const planCount = async () => (await send('GET', `/api/kitchen/plan?start=${plus(-14)}&days=28`)).length;

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

const openImport = async () => {
  await page.goto(base + '/recipes'); await wait(900);
  await openMore(); await page.getByRole('button', { name: 'Import one' }).click(); await wait(400);
  await dialog.getByRole('button', { name: 'Many, from another app' }).click(); await wait(300);
};

// ---- look it over ----
await openImport();
check('the way says a MealBoard export is read too', /MealBoard export zip is read too/.test(await dialog.innerText()));
await dialog.getByLabel('Choose a file of recipes').setInputFiles(named('mealboard-export.zip', file)); await wait(2000);
const look = await dialog.innerText();
check('the look-over counts the five recipes and the picture', /5 recipes found/.test(look) && /1 picture will come in with them\./.test(look), look);
check('it says the days and meals, without a count of recipe matches', /6 days of meals \(8 meals\) will be added/.test(look) && !/match a recipe/.test(look), look);
check('it says the meal names, the saved week, the aisles and the names offered while typing',
  /4 meal names will be added/.test(look) && /1 saved week will be added to Templates/.test(look) && /6 aisles will be the order of your grocery list/.test(look) && /30 names will be added to offer while you type/.test(look), look);
check('looking keeps nothing', (await send('GET', '/api/kitchen/recipes')).length === 0 && (await planCount()) === 0 && (await send('GET', '/api/kitchen/meal-names')).length === 4);
check('the import modal does not scroll sideways', await noSideways());
await shot('import-look');
await dialog.getByRole('button', { name: 'Import 5' }).click(); await wait(2500);
const done = await dialog.innerText();
check('it says what came in: ' + done.match(/Imported:[^\n]*/)?.[0], /Imported: 5 recipes added, 0 already there, 0 could not be read, 1 picture kept\./.test(done), done);
check('and the meals, matched to the recipes now in', /8 meals added across 6 days/.test(done) && /5 match a recipe and 3 are kept by name/.test(done), done);
check('and the meal names, saved week, aisles and typing names', /4 meal names added/.test(done) && /1 saved week added to Templates/.test(done) && /Your 6 aisles are now the order of your grocery list/.test(done) && /30 names added to offer while you type/.test(done), done);
await shot('import-done');
const saved = (await send('GET', '/api/kitchen/plan/templates'))[0];
check('the saved week holds its three meals, the recipes linked by name', saved?.meals.length === 3 && saved.meals.filter((m) => m.recipe_id).length === 2, JSON.stringify(saved));
await dialog.getByRole('button', { name: 'Done' }).click(); await wait(900);

// ---- a second time adds nothing ----
const before = { recipes: (await send('GET', '/api/kitchen/recipes')).length, plan: await planCount(), names: (await send('GET', '/api/kitchen/meal-names')).length, templates: (await send('GET', '/api/kitchen/plan/templates')).length };
await openImport();
await dialog.getByLabel('Choose a file of recipes').setInputFiles(named('mealboard-export.zip', file)); await wait(2000);
const again = await dialog.innerText();
check('the same file again finds all five recipes here and nothing new to bring in', /5 recipes found, 5 already in Life Is\./.test(again) && await dialog.getByRole('button', { name: 'Nothing new to import' }).isDisabled(), again);
const after = { recipes: (await send('GET', '/api/kitchen/recipes')).length, plan: await planCount(), names: (await send('GET', '/api/kitchen/meal-names')).length, templates: (await send('GET', '/api/kitchen/plan/templates')).length };
check('and adds nothing: ' + JSON.stringify(after), JSON.stringify(before) === JSON.stringify(after) && before.recipes === 5 && before.plan === 8 && before.names === 8 && before.templates === 1, JSON.stringify(before));
await page.keyboard.press('Escape'); await wait(300);

// ---- the recipes ----
await page.goto(base + '/recipes'); await wait(900);
check('the recipe list does not scroll sideways', await noSideways());
const all = await send('GET', '/api/kitchen/recipes');
const idOf = (title) => all.find((r) => r.title === title)?.id;
await page.goto(`${base}/recipes/${idOf("Charlie's Chili")}`); await wait(1000);
check('a recipe shows its stars as words', /Rated 4\.5 of 5/.test(await page.locator('main').innerText()));
check('no sideways scroll on a recipe', await noSideways());
await shot('recipe');
await page.getByRole('button', { name: 'Edit', exact: true }).click(); await wait(500);
check('the form holds the rating', (await dialog.getByLabel('Your rating').inputValue()) === '4.5');
await dialog.getByLabel('Your rating').scrollIntoViewIfNeeded();
check('the rating is a plain list: none, then half steps', (await dialog.getByLabel('Your rating').locator('option').allInnerTexts()).join('|') === 'None|0.5 of 5|1 of 5|1.5 of 5|2 of 5|2.5 of 5|3 of 5|3.5 of 5|4 of 5|4.5 of 5|5 of 5');
await shot('recipe-form');
await dialog.getByLabel('Your rating').selectOption('3.5');
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1200);
check('a changed rating shows', /Rated 3\.5 of 5/.test(await page.locator('main').innerText()));
await page.goto(`${base}/recipes/${idOf("Hank's Salad")}`); await wait(1000);
const salad = await page.locator('[data-section=nutrition]').innerText().catch(() => '');
check('nutrition shows under the steps with its line break', /Nutrition/.test(salad) && /Calories 210/.test(salad) && /Protein 6 g/.test(salad) && !/Rated/.test(await page.locator('main').innerText()), salad);
await page.goto(`${base}/recipes/${idOf("Loretta's Roast")}`); await wait(1000);
const roast = await page.locator('[data-section=prep]').innerText();
check('a prep reminder that was on shows as a step', /Thaw the roast/.test(roast) && !/no reminder/.test(roast), roast);
await page.goto(`${base}/recipes/${idOf('Quiet Oatmeal')}`); await wait(1000);
const oats = await page.locator('[data-section=prep]').innerText();
check('one that was off reads as a note with "no reminder"', /Soak the oats/.test(oats) && /no reminder/.test(oats), oats);
await page.locator('[data-section=prep]').getByRole('button', { name: 'Change' }).click(); await wait(400);
check('and its "Send a reminder" box is not checked', !(await dialog.getByLabel('Send a reminder').first().isChecked()));
await dialog.getByLabel('Send a reminder').first().check();
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(800);
check('checking it makes it a reminder again', !/no reminder/.test(await page.locator('[data-section=prep]').innerText()));
await page.goto(`${base}/recipes/${idOf('Pancakes with a Picture')}`); await wait(1200);
const picture = await page.locator('main img[src*="/photo"]').evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false);
check('the picture from the zip is on its recipe', picture === true);

// ---- the week ----
await page.goto(base + '/week'); await wait(1500);
const week = await page.locator('main').innerText();
check('The week shows a meal under your own name', /Meal Prep/.test(week) && /Hank's Salad/.test(week), week);
check('Any time', /Any time/.test(week) && /Takeout pizza/.test(week), week);
check('Leftovers beside the meal, and its note under it', /Leftovers/.test(week) && /Eat before Friday/.test(week), week);
check('The week does not scroll sideways', await noSideways());
await shot('week');
await page.getByRole('button', { name: 'Week before' }).click(); await wait(1000);
const past = await page.locator('main').innerText();
check('a past week shows its meals, and the own name Preserving Time', /Pancakes with a Picture/.test(past) && /Charlie's Chili/.test(past) && /Pickled beets/.test(past) && /Preserving Time/.test(past), past);
await page.getByRole('button', { name: 'This week', exact: true }).click(); await wait(900);

await openMore(); await page.getByRole('button', { name: 'Templates' }).click(); await wait(600);
check('Templates lists the saved menu', /School week/.test(await dialog.innerText()));
await page.keyboard.press('Escape'); await wait(300);

// An own meal name: added, then used.
await openMore(); await page.getByRole('button', { name: 'Meal names' }).click(); await wait(600);
const names = await dialog.innerText();
check('Meal names lists the usual meals and the ones that came in', /Breakfast/.test(names) && /Dinner/.test(names) && /keeps its meals/.test(names) && (await dialog.locator('[data-meal-name]').evaluateAll((all) => all.map((n) => n.dataset.mealName))).join('|') === 'Drink|Prep Ingredients|Meal Prep|Preserving Time', names);
await dialog.getByLabel('A new meal name').fill('Second Breakfast');
await dialog.getByLabel('Usually at').fill('10:00');
await dialog.getByRole('button', { name: 'Add the name' }).click(); await wait(800);
check('a new meal name is added', (await send('GET', '/api/kitchen/meal-names')).some((n) => n.name === 'Second Breakfast' && n.eat_time === '10:00'));
check('Meal names does not scroll sideways, and its controls are 44px tall', (await noSideways()) && (await small()).length === 0, JSON.stringify(await small()));
await shot('meal-names');
await dialog.getByRole('button', { name: 'Delete Drink' }).click();
await dialog.getByRole('button', { name: 'Really delete Drink' }).click(); await wait(800);
check('deleting a name leaves its meals', !(await send('GET', '/api/kitchen/meal-names')).some((n) => n.name === 'Drink') && (await send('GET', `/api/kitchen/plan?start=${plus(0)}&days=7`)).some((m) => m.title === 'Lemon water' && m.meal_name_id === null));
await page.keyboard.press('Escape'); await wait(500);

await page.locator(`section[data-day="${plus(0)}"]`).getByRole('button', { name: '+ Add' }).click(); await wait(600);
const options = await dialog.locator('select').first().locator('option').allInnerTexts();
check('the add form lists the meals, your own names and Any time', ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Meal Prep', 'Second Breakfast', 'Any time'].every((o) => options.includes(o)), options.join('|'));
await dialog.locator('select').first().selectOption({ label: 'Second Breakfast' });
await dialog.getByLabel('Or just say what it is').fill('Yogurt and berries');
await dialog.getByLabel('Leftovers').check();
await dialog.getByLabel('Note (optional)').fill('Before the bus');
check('the add form fits and its controls are 44px tall', (await noSideways()) && (await small()).length === 0, JSON.stringify(await small()));
await shot('add-meal');
await dialog.getByRole('button', { name: 'Add', exact: true }).click(); await wait(1200);
const added = (await send('GET', `/api/kitchen/plan?start=${plus(0)}&days=1`)).find((m) => m.title === 'Yogurt and berries');
check('the meal is kept under the new name, as leftovers, with its note', added?.meal_name === 'Second Breakfast' && added.leftover === true && added.note === 'Before the bus', JSON.stringify(added));
check('and The week shows it that way', /Second Breakfast/.test(await page.locator('main').innerText()));

await page.getByRole('button', { name: 'More for Yogurt and berries' }).click(); await wait(200);
await page.getByRole('button', { name: 'Change Yogurt and berries' }).click(); await wait(600);
check('Change opens the same form, filled in', (await dialog.getByLabel('Note (optional)').inputValue()) === 'Before the bus' && (await dialog.getByLabel('Leftovers').isChecked()));
await dialog.locator('select').first().selectOption({ label: 'Any time' });
await dialog.getByLabel('Leftovers').uncheck();
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(1200);
const changed = (await send('GET', `/api/kitchen/plan?start=${plus(0)}&days=1`)).find((m) => m.title === 'Yogurt and berries');
check('a meal can be changed after', changed?.any_time === true && changed.leftover === false && changed.note === 'Before the bus', JSON.stringify(changed));

// ---- typing in the grocery box ----
await page.goto(base + '/groceries'); await wait(1200);
await page.getByLabel('Add to the list').fill('zuc'); await wait(900);
const offered = await page.locator('#food-names option').evaluateAll((all) => all.map((o) => o.value));
check('typing in the grocery box offers a name from the file: ' + offered.join(', '), offered.includes('Zucchini noodles'));
await page.getByLabel('Add to the list').fill('2 lb zuc'); await wait(900);
check('a line that starts with an amount is left alone', (await page.locator('#food-names option').count()) === 0);
await page.getByLabel('Add to the list').fill('zuc'); await wait(900);
check('the groceries page does not scroll sideways', await noSideways());
await shot('suggest');
await page.goto(base + '/pantry'); await wait(1000);
await page.getByRole('button', { name: '+ Add', exact: true }).click(); await wait(500);
await dialog.getByLabel('Name *').fill('spin'); await wait(900);
check('and the pantry offers it too', (await page.locator('#food-names option').evaluateAll((all) => all.map((o) => o.value))).includes('Spinach'));

console.log(bad.length ? 'PROBLEMS SEEN:\n' + bad.join('\n') : 'no failed requests, no page errors');
check('no request failed and the page had no errors', bad.length === 0, bad.join(' | '));
await browser.close();

/** The week and calendar keep their now-and-then tools behind More: open it (once) before using one. */
async function openMore() {
  const more = page.getByRole('button', { name: 'More', exact: true });
  if ((await more.count()) && (await more.getAttribute('aria-expanded')) === 'false') { await more.click(); await wait(200); }
}
