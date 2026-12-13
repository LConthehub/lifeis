// Leftovers, on a phone (375px): saved after "Cooked it" on a recipe and after marking a planned meal cooked, added by hand
// on the Pantry page, "Eat soon" on Home, one put on a night of the week and eaten there, and one that counts as a food
// that a recipe sees and cooking uses up (it closes as used when it is gone). Delete asks first. With pictures.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('console', (m) => { if (m.type() === 'error') bad.push('console error: ' + m.text()); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const flat = (s) => s.replace(/\s+/g, ' ');
const dialog = page.getByRole('dialog');
const dayOf = (plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const open = async () => (await send('GET', '/api/kitchen/leftovers')).map((l) => l.label);
const tooSmall = async (locators) => {
  const small = [];
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label'))); } }
  return small;
};
const noSideways = async (what) => say(what + ' fits 375px with no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

const chili = await send('POST', '/api/kitchen/recipes', { title: 'Chicken chili', servings: 6, ingredients_text: '1 lb chicken\n2 cups beans', steps_text: 'Simmer.' });
const rice = await send('POST', '/api/kitchen/recipes', { title: 'Fried rice', servings: 4, ingredients_text: '2 cups cooked chicken\n1 cup rice', steps_text: 'Fry.' });

// ---------- After "Cooked it" on a recipe ----------
await page.goto(base + `/recipes/${chili.id}`); await wait(1200);
const cooked = page.locator('[data-section="cooked"]');
await cooked.getByRole('button', { name: 'Cooked it' }).click(); await wait(300);
await cooked.getByRole('button', { name: 'Save today' }).click(); await wait(900);
say('after Cooked it, it asks about leftovers', await cooked.getByRole('button', { name: 'Save leftovers' }).isVisible() && await cooked.getByRole('button', { name: 'No leftovers' }).isVisible());
await cooked.getByRole('button', { name: 'Save leftovers' }).click(); await wait(500);
say('the name starts as the recipe title', (await dialog.getByLabel('What it is *').inputValue()) === 'Chicken chili');
say('it keeps 3 days unless changed', (await dialog.getByLabel('Keeps (days)').inputValue()) === '3');
await dialog.getByLabel('Portions (optional)').fill('4');
await dialog.getByLabel('Counts as a food').check(); await wait(400);
await dialog.getByLabel('Food it counts as *').fill('cooked chicken');
await dialog.getByLabel('How much').fill('3');
await dialog.getByLabel('Unit').fill('cup');
say('the sheet fits and its controls are 44px tall: ' + JSON.stringify(await tooSmall([dialog.locator('button'), dialog.locator('input:not([type=checkbox])'), dialog.locator('label')])), (await tooSmall([dialog.locator('button'), dialog.locator('input:not([type=checkbox])'), dialog.locator('label')])).length === 0);
await page.screenshot({ path: shots + '/leftovers-1-save-375.png' });
await dialog.getByRole('button', { name: 'Save leftovers' }).click(); await wait(1200);
let list = await send('GET', '/api/kitchen/leftovers');
const saved = list.find((l) => l.label === 'Chicken chili');
say('it is saved with 3 days, counting as cooked chicken in the fridge: ' + JSON.stringify([saved?.eat_by, saved?.food_name, saved?.place]), saved && saved.eat_by === dayOf(3) && saved.as_food && saved.food_name === 'cooked chicken' && /Fridge$/.test(saved.place));
const food = (await send('GET', '/api/kitchen/pantry')).items.find((p) => p.name === 'cooked chicken');
say('and the pantry has it, used by the last day: ' + JSON.stringify([food?.amount, food?.expires_on]), food && food.amount === '3 cups' && food.expires_on === dayOf(3));
const can = await send('GET', `/api/kitchen/recipes/${rice.id}/can-make`);
say('a recipe with cooked chicken sees it on hand: ' + JSON.stringify(can.missing), !can.missing.includes('cooked chicken') && can.missing.includes('rice'));

// ---------- Added by hand, and the Pantry page ----------
await page.goto(base + '/pantry'); await wait(1500);
const section = page.locator('[data-section="leftovers"]');
await section.getByRole('button', { name: '+ Add a leftover' }).click(); await wait(400);
await dialog.getByLabel('What it is *').fill('Salmon');
await dialog.getByLabel('Keeps (days)').fill('1');
await dialog.getByRole('button', { name: 'Save leftovers' }).click(); await wait(1200);
const t = flat(await section.innerText());
say('it is listed with its last day: ' + t, /Chicken chili/.test(t) && /Salmon/.test(t) && /Eat by tomorrow/.test(t) && /Counts as cooked chicken/.test(t));
say('soonest last day comes first', t.indexOf('Salmon') < t.indexOf('Chicken chili'));
await section.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/leftovers-2-pantry-375.png' });
await noSideways('the Pantry page');
const small = await tooSmall([section.locator('button')]);
say('its buttons are at least 44px tall: ' + JSON.stringify(small), small.length === 0);

const row = section.locator('[data-leftover="Salmon"]');
await row.getByRole('button', { name: 'Delete' }).click(); await wait(300);
say('Delete asks first and says it goes to the trash for 30 days', /Delete Salmon\? It goes to the trash for 30 days\./.test(flat(await row.innerText())));
await page.screenshot({ path: shots + '/leftovers-3-delete-ask-375.png' });
await row.getByRole('button', { name: 'Keep it' }).click(); await wait(300);
say('Keep it leaves it as it was', (await open()).includes('Salmon'));

// ---------- Home ----------
await page.goto(base + '/'); await wait(1800);
const soon = page.locator('[data-eat-soon]');
say('Home says what to eat soon', (await soon.count()) === 1 && /Eat soon: Salmon \(tomorrow\)/.test(flat(await soon.innerText())));
if (await soon.count()) await soon.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/leftovers-4-home-375.png' });
await noSideways('Home');

// ---------- On a night of the week, eaten there ----------
await page.goto(base + '/week'); await wait(1500);
await page.getByRole('button', { name: '+ Add' }).first().click(); await wait(500);
await dialog.locator('[data-leftover-pick]').selectOption({ label: `Salmon (eat by ${new Date(`${dayOf(1)}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })})` });
await page.screenshot({ path: shots + '/leftovers-5-plan-375.png' });
await dialog.getByRole('button', { name: 'Add' }).click(); await wait(1200);
let main = flat(await page.locator('main').innerText());
say('the meal plan shows it as a leftover', /Salmon/.test(main) && /Leftovers/.test(main));
await page.getByRole('button', { name: 'Ate it' }).click(); await wait(1200);
main = flat(await page.locator('main').innerText());
say('Ate it closes it: the plan says eaten and the list no longer has it', /eaten ✓/.test(main) && !(await open()).includes('Salmon'));
await page.screenshot({ path: shots + '/leftovers-6-eaten-375.png' });

// ---------- After marking a planned meal cooked ----------
await send('POST', '/api/kitchen/plan', { day: dayOf(0), meal: 'dinner', recipe_id: rice.id });
await send('PUT', '/api/kitchen/pantry', { name: 'rice', quantity: 2, unit: 'cup' });
await page.goto(base + '/week'); await wait(1500);
await page.getByRole('button', { name: 'More for Fried rice' }).first().click(); await wait(200); // "Cook this meal" is the main button; Cooked is under More
await page.getByRole('button', { name: 'Cooked', exact: true }).click(); await wait(1200);
await dialog.getByRole('button', { name: 'Cooked', exact: true }).click(); await wait(1500);
main = flat(await page.locator('main').innerText());
say('marking it cooked offers Save leftovers', /Marked as cooked/.test(main) && await page.getByRole('button', { name: 'Save leftovers' }).isVisible());
say('and cooking took 2 of the 3 cups of cooked chicken: ' + JSON.stringify((await send('GET', '/api/kitchen/pantry')).items.find((p) => p.name === 'cooked chicken')?.amount),
  (await send('GET', '/api/kitchen/pantry')).items.find((p) => p.name === 'cooked chicken')?.amount === '1 cup');
await page.getByRole('button', { name: 'Save leftovers' }).click(); await wait(500);
say('the name starts as the recipe title', (await dialog.getByLabel('What it is *').inputValue()) === 'Fried rice');
await dialog.getByRole('button', { name: 'Save leftovers' }).click(); await wait(1200);
say('it is saved, and the offer goes away', (await open()).includes('Fried rice') && (await page.getByRole('button', { name: 'Save leftovers' }).count()) === 0);
await page.screenshot({ path: shots + '/leftovers-7-after-planned-375.png' });

// ---------- Using the one that counts as a food up ----------
await send('PUT', '/api/kitchen/pantry', { name: 'rice', quantity: 2, unit: 'cup' });
await page.goto(base + `/recipes/${rice.id}`); await wait(1500);
await page.getByRole('button', { name: 'Take what it used out of the pantry' }).click(); await wait(1200);
say('the look takes all of what is left: ' + flat((await dialog.innerText()).slice(0, 160)), /cooked chicken/.test(await dialog.innerText()) && /all of it is taken/.test(await dialog.innerText()));
await page.screenshot({ path: shots + '/leftovers-8-use-up-375.png' });
await dialog.getByRole('button', { name: 'Cooked', exact: true }).click(); await wait(1500);
const after = await send('GET', '/api/kitchen/leftovers');
say('used up, it closes as used and leaves the list: ' + JSON.stringify(after.map((l) => l.label)), !after.some((l) => l.label === 'Chicken chili'));
await page.goto(base + '/pantry'); await wait(1500);
say('the Pantry page does not list it any more', !/Chicken chili/.test(flat(await section.innerText())) && /Fried rice/.test(flat(await section.innerText())));
await page.screenshot({ path: shots + '/leftovers-9-pantry-after-375.png' });
await noSideways('the Pantry page');

say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();
