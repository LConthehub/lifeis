// Pantry food is kept in a place, the same places things use, and a big household can still get through them quickly:
// about 60 places three levels deep and 200 foods. A spot is picked by typing, from the ones used lately, or by looking
// through them one room at a time; a new one is made from the same box. The Pantry is found, narrowed by room and folded
// by spot; a place's page has crumbs, a find box and tabs. At phone width (375px) and on an iPad (1194x834), light and
// dark, with pictures.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 500) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 700) => page.waitForTimeout(ms);
const dialog = page.getByRole('dialog');
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const noSideways = (width = 375) => page.evaluate((w) => document.documentElement.scrollWidth <= w && document.body.scrollWidth <= w, width);
const shot = (name) => page.screenshot({ path: `${shots}/pantry-places-${name}.png` });
const back = () => dialog.locator('[data-browse] button', { hasText: /^Back$/ });
const where = () => dialog.getByRole('combobox', { name: 'Where' });
const paths = async () => (await send('GET', '/api/things/places')).map((p) => p.path);
const idOf = async (path) => (await send('GET', '/api/things/places')).find((p) => p.path === path)?.id;
// The picker's own controls, in whatever state it is in: at least 44px tall.
const small = () => page.evaluate(() => [...document.querySelectorAll('[role=dialog] [role=combobox], [role=dialog] [role=option], [role=dialog] [data-browse] button, [role=dialog] input[aria-label="The new spot"]')]
  .map((b) => [(b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 24), Math.round(b.getBoundingClientRect().height)]).filter(([, h]) => h > 0 && h < 43.5));

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// ---- the first look makes Fridge and Freezer ----
await page.goto(base + '/pantry'); await wait(1000);
let all = await paths();
check('Kitchen > Fridge and Kitchen > Freezer are made on first use', all.includes('Kitchen') && all.includes('Kitchen › Fridge') && all.includes('Kitchen › Freezer'), all.join(' | '));

// ---- a big household: about 60 places, three levels deep, and 200 foods ----
const made = await page.evaluate(async () => {
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  let list = await fetch('/api/things/places').then((r) => r.json());
  const kitchen = list.find((p) => p.path === 'Kitchen').id;
  list = await post('/api/things/places', { name: 'Cabinets', parent_id: kitchen });
  const cabinets = list.find((p) => p.path === 'Kitchen › Cabinets').id;
  for (const n of ['Bottom right', 'Top left', 'Spice drawer']) list = await post('/api/things/places', { name: n, parent_id: cabinets });
  for (const room of ['Garage', 'Basement', 'Laundry', 'Attic']) {
    list = await post('/api/things/places', { name: room });
    const top = list.find((p) => p.path === room).id;
    for (const spot of ['Shelf A', 'Chest freezer', 'Storage cabinet']) {
      list = await post('/api/things/places', { name: spot, parent_id: top });
      const mid = list.find((p) => p.path === `${room} › ${spot}`).id;
      for (const part of ['Top shelf', 'Middle', 'Bottom drawer']) list = await post('/api/things/places', { name: part, parent_id: mid });
    }
  }
  return list.length;
});
check('about 60 places are there', made >= 58 && made <= 70, String(made));
const spots = {
  fridge: await idOf('Kitchen › Fridge'), freezer: await idOf('Kitchen › Freezer'), bottomRight: await idOf('Kitchen › Cabinets › Bottom right'),
  chestTop: await idOf('Garage › Chest freezer › Top shelf'), chestBottom: await idOf('Garage › Chest freezer › Bottom drawer'),
  basement: await idOf('Basement › Shelf A › Top shelf'), laundry: await idOf('Laundry › Storage cabinet › Middle'),
  atticTop: await idOf('Attic › Shelf A › Top shelf'), garageShelf: await idOf('Garage › Shelf A › Top shelf'),
};
const tomorrow = new Date(Date.now() + 86_400_000); const dayText = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
await page.evaluate(async ([spots, soon]) => {
  const put = (b) => fetch('/api/kitchen/pantry', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  const plan = [['fridge', 18], ['freezer', 30], ['bottomRight', 34], ['chestTop', 36], ['chestBottom', 12], ['basement', 15], ['laundry', 12], ['atticTop', 20], ['garageShelf', 17], [null, 6]];
  let n = 0;
  for (const [key, count] of plan) for (let i = 0; i < count; i += 1) { n += 1; await put({ name: `Food ${String(n).padStart(3, '0')}`, quantity: 1 + (i % 4), unit: 'can', place_id: key ? spots[key] : null }); }
  // One food in the Laundry cabinet is due tomorrow, so that spot opens by itself.
  await put({ name: 'Cream', quantity: 1, unit: 'cup', place_id: spots.laundry, expires_on: soon });
}, [spots, dayText]);
const total = (await send('GET', '/api/kitchen/pantry')).items.length;
check('about 200 foods are there', total >= 190 && total <= 210, String(total));

// ---- the Pantry: find, rooms, folds, show more ----
await page.goto(base + '/pantry'); await wait(1200);
const spotButtons = page.locator('[data-spot] h2 button');
check('the Pantry is grouped by spot: many groups, most folded', (await spotButtons.count()) >= 7 && (await page.locator('[data-spot] h2 button[aria-expanded=false]').count()) >= 5);
check('a spot with food due within 3 days is open by itself', (await page.locator('[data-spot="Middle"] h2 button[aria-expanded=true]').count()) === 1);
check('the room chips show All 200 and each room with its count', /All \d+/.test(await page.getByRole('group', { name: 'Rooms' }).innerText()) && /Kitchen \d+/.test(await page.getByRole('group', { name: 'Rooms' }).innerText()) && /Garage 65/.test(await page.getByRole('group', { name: 'Rooms' }).innerText()), await page.getByRole('group', { name: 'Rooms' }).innerText());
check('"No spot yet" is the last group', (await spotButtons.last().innerText()).includes('No spot yet'));
check('the Pantry does not scroll sideways', await noSideways());
await shot('pantry-375');
await page.locator('[data-spot="Freezer"] h2 button').click(); await wait(200);
check('opening a spot shows 5 foods and "Show N more"', (await page.locator('[data-spot="Freezer"] ul > li button').count()) === 6 && await page.getByRole('button', { name: 'Show 25 more' }).isVisible());
await page.getByRole('button', { name: 'Show 25 more' }).click(); await wait(200);
check('Show more shows them all', (await page.locator('[data-spot="Freezer"] ul > li button').count()) === 30);
await page.getByRole('group', { name: 'Rooms' }).getByRole('button', { name: /^Garage/ }).click(); await wait(300);
const garageGroups = await spotButtons.allInnerTexts();
check('a room chip keeps only that room', garageGroups.length === 3 && garageGroups.every((t) => /Top shelf|Bottom drawer/.test(t)), garageGroups.join(' | '));
await page.getByRole('group', { name: 'Rooms' }).getByRole('button', { name: /^All/ }).click();
await page.getByLabel('Find in the pantry').fill('chest freezer'); await wait(400);
check('Find food matches a spot\'s path, and the matching spots are open', (await spotButtons.count()) === 2 && (await page.locator('[data-spot] h2 button[aria-expanded=false]').count()) === 0, (await spotButtons.allInnerTexts()).join(' | '));
await page.getByLabel('Find in the pantry').fill('food 005'); await wait(400);
check('Find food matches a name', (await spotButtons.count()) === 1 && /Food 005/.test(await page.locator('main').innerText()));
await page.getByLabel('Find in the pantry').fill('');

// ---- Where: Used lately, typing, browse, add a new spot ----
await page.getByRole('button', { name: '+ Add', exact: true }).click(); await wait(500);
await dialog.getByLabel('Name *').fill('Peas');
await where().click(); await wait(300);
let list = await dialog.getByRole('listbox').innerText();
check('focused and empty, it offers Fridge and Freezer to start', /used lately/i.test(await dialog.innerText()) && /Fridge/.test(list) && /Freezer/.test(list), list);
await shot('pick-375');
check('its rows and box are tall enough, and the form fits', (await small()).length === 0 && (await noSideways()), JSON.stringify(await small()));
await where().fill('freez'); await wait(300);
const options = await dialog.getByRole('option').allInnerTexts();
check('typing finds spots by name first, then by path, up to 8, then Add a new spot', options.length >= 5 && options.length <= 9 && /^Freezer/.test(options[0]) && /Add a new spot called "freez"/.test(options[options.length - 1]), options.join(' | '));
check('the typed letters are bold', (await dialog.locator('[role=option] b').count()) >= 3);
await shot('typing-375');
await where().press('ArrowDown'); await where().press('ArrowUp'); await where().press('Enter'); await wait(300);
check('arrow keys and Enter choose a spot', (await where().inputValue()) === 'Garage › Chest freezer' || (await where().inputValue()) === 'Kitchen › Freezer', await where().inputValue());
await where().click(); await where().fill('top shelf'); await wait(200);
await where().press('Escape'); await wait(200);
check('Escape closes the list and keeps the spot', (await dialog.getByRole('listbox').count()) === 0 && (await where().inputValue()) !== '');
// Look through them one room at a time.
await where().click(); await dialog.getByRole('button', { name: /look through all \d+ spots/ }).click(); await wait(300);
check('browse starts at the rooms', /Garage/.test(await dialog.locator('[data-browse]').innerText()) && /Kitchen/.test(await dialog.locator('[data-browse]').innerText()));
await dialog.locator('[data-browse]').getByRole('button', { name: /^Garage/ }).click(); await wait(200);
await dialog.locator('[data-browse]').getByRole('button', { name: /^Chest freezer/ }).click(); await wait(200);
check('each tap goes in one level, with a way back', /Garage › Chest freezer/.test(await dialog.locator('[data-browse]').innerText()) && await back().isVisible(), await dialog.locator('[data-browse]').innerText());
await shot('browse-375');
check('browse rows are tall enough', (await small()).length === 0, JSON.stringify(await small()));
await back().click(); await wait(200);
check('Back goes up a level', /Garage/.test(await dialog.locator('[data-browse]').innerText()) && !/Chest freezer\s*$/.test(await dialog.locator('[data-browse]').locator('p').first().innerText()));
await dialog.locator('[data-browse]').getByRole('button', { name: /^Chest freezer/ }).click(); await wait(200);
await dialog.locator('[data-browse]').getByRole('button', { name: /^Top shelf/ }).click(); await wait(200);
await dialog.locator('[data-browse] button', { hasText: 'Use this spot' }).click(); await wait(300);
check('Use this spot chooses it', (await where().inputValue()) === 'Garage › Chest freezer › Top shelf', await where().inputValue());
// A new spot, from the same box (a level at a time or several at once).
await where().click(); await where().fill('Garage › Tool wall'); await wait(300);
await dialog.getByRole('option', { name: /Add a new spot called/ }).click(); await wait(800);
check('Add a new spot makes it, inside the room that was typed, and chooses it', (await where().inputValue()) === 'Garage › Tool wall' && (await paths()).includes('Garage › Tool wall'), await where().inputValue());
// Add a spot inside the chosen one.
await dialog.getByRole('button', { name: 'Add a spot inside' }).click(); await wait(300);
await dialog.getByLabel('The new spot').fill('Hooks');
await shot('add-inside-375');
check('the add-inside box is tall enough', (await small()).length === 0, JSON.stringify(await small()));
await dialog.getByRole('button', { name: 'Add', exact: true }).click(); await wait(800);
check('Add a spot inside makes it three deep and chooses it', (await where().inputValue()) === 'Garage › Tool wall › Hooks', await where().inputValue());
await dialog.getByRole('button', { name: 'No spot' }).click(); await wait(200);
check('No spot clears the choice', (await where().inputValue()) === '');
await where().click(); await wait(300);
check('the last spots chosen are offered next time', /Top shelf/.test(await dialog.getByRole('listbox').innerText()) && /Hooks|Tool wall/.test(await dialog.getByRole('listbox').innerText()), await dialog.getByRole('listbox').innerText());
await where().fill('Garage › Chest freezer › Top shelf'); await wait(300);
await dialog.getByRole('option').first().click(); await wait(300);
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(900);
check('the food is kept in the spot picked', (await send('GET', '/api/kitchen/pantry')).items.find((i) => i.name === 'Peas')?.place === 'Garage › Chest freezer › Top shelf');

// ---- a place's page: crumbs, find, tabs, counts ----
const chest = await idOf('Garage › Chest freezer');
await page.goto(base + `/things/places/${chest}`); await wait(1200);
const crumbs = page.getByRole('navigation', { name: 'Where this is' });
check('crumbs on top, each a link', (await crumbs.getByRole('link').allInnerTexts()).join('|') === 'All places|Garage' && /Chest freezer/.test(await crumbs.innerText()), await crumbs.innerText());
check('a find box says where it looks', await page.getByPlaceholder('Find in the chest freezer').isVisible());
const tabs = await page.getByRole('tab').allInnerTexts();
check('tabs show only what is there, with counts', tabs.some((t) => /^Spots inside 3$/.test(t)) && tabs.some((t) => /^Food \d+$/.test(t)) && !tabs.some((t) => /^Things|^Collection/.test(t)), tabs.join(' | '));
const rowsText = await page.getByRole('tabpanel').innerText();
check('spots inside are rows with counts of everything inside them', /Top shelf[\s\S]*37 food/.test(rowsText) && /Bottom drawer[\s\S]*12 food/.test(rowsText), rowsText);
await shot('place-page-375');
await page.getByRole('tab', { name: /^Food/ }).click(); await wait(300);
check('a long list shows 10, then Show all', (await page.getByRole('tabpanel').getByRole('listitem').count()) === 11 && await page.getByRole('button', { name: /Show all 49/ }).isVisible(), String(await page.getByRole('tabpanel').getByRole('listitem').count()));
await page.getByRole('button', { name: /Show all 49/ }).click(); await wait(200);
check('Show all shows them all', (await page.getByRole('tabpanel').getByRole('listitem').count()) === 49);
await page.getByPlaceholder('Find in the chest freezer').fill('peas'); await wait(300);
check('the find box narrows what is under it', (await page.getByRole('tabpanel').getByRole('listitem').count()) === 1);
await page.getByPlaceholder('Find in the chest freezer').fill('');
await page.getByRole('tab', { name: /^Spots inside/ }).click(); await wait(200);
await page.getByRole('button', { name: '+ Add a spot inside' }).click(); await wait(200);
await page.getByLabel('The new spot').fill('Door bins');
await page.getByRole('button', { name: 'Add', exact: true }).click(); await wait(900);
check('+ Add a spot inside makes one', (await paths()).includes('Garage › Chest freezer › Door bins') && /Door bins/.test(await page.getByRole('tabpanel').innerText()));
check('the place page does not scroll sideways', await noSideways());
await page.getByRole('navigation', { name: 'Where this is' }).getByRole('link', { name: 'Garage' }).click(); await wait(800);
check('a crumb goes up to the room', /Garage/.test(await page.locator('h1').innerText()) && /Shelf A[\s\S]*food/.test(await page.getByRole('tabpanel').innerText()));

// ---- the list of places: rows with counts, and a find box ----
await page.goto(base + '/things/places'); await wait(1000);
const roomRows = await page.locator('main li').allInnerTexts();
check('the top-level list is rooms with counts', roomRows.length >= 5 && roomRows.some((t) => /Kitchen[\s\S]*food/.test(t)) && !roomRows.some((t) => /Top shelf/.test(t)), roomRows.join(' | ').slice(0, 300));
await page.getByLabel('Find a place').fill('chest freezer'); await wait(300);
check('Find a place finds spots at any depth, with their path', (await page.locator('main li').count()) >= 4 && /Garage/.test(await page.locator('main').innerText()));
await page.getByLabel('Find a place').fill('');
check('the list does not scroll sideways', await noSideways());
await shot('places-list-375');

// ---- the Things form uses the same box ----
await page.goto(base + '/things'); await wait(1000);
await page.getByRole('button', { name: '+ Add' }).first().click(); await wait(600);
check('the Things form has the same Where box', await dialog.first().getByRole('combobox', { name: 'Where' }).isVisible());
await dialog.first().getByRole('combobox', { name: 'Where' }).fill('hooks'); await wait(300);
check('and finds the spot just made', /Hooks/.test(await dialog.first().getByRole('listbox').innerText()));
await shot('thing-form-375');
await page.keyboard.press('Escape'); await wait(200);
await page.keyboard.press('Escape'); await wait(300);

// ---- dark, and an iPad ----
await page.emulateMedia({ colorScheme: 'dark' });
await page.goto(base + '/pantry'); await wait(1200);
check('dark: the Pantry does not scroll sideways', await noSideways());
await shot('pantry-dark-375');
await page.goto(base + `/things/places/${chest}`); await wait(1000);
await shot('place-page-dark-375');
await page.emulateMedia({ colorScheme: 'light' });
await page.setViewportSize({ width: 1194, height: 834 });
await page.goto(base + '/pantry'); await wait(1200);
check('iPad: the Pantry does not scroll sideways', await noSideways(1194));
await shot('pantry-ipad');
await page.emulateMedia({ colorScheme: 'dark' });
await page.reload(); await wait(800);
check('iPad dark: the Pantry does not scroll sideways', await noSideways(1194));
await page.emulateMedia({ colorScheme: 'light' });

console.log(bad.length ? 'PROBLEMS SEEN:\n' + bad.join('\n') : 'no failed requests, no page errors');
check('no request failed and the page had no errors', bad.length === 0, bad.join(' | '));
await browser.close();
