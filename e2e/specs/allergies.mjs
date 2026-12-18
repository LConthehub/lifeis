// Allergy label check and swaps at phone width (375px): nothing shows while no allergen is watched; dairy and eggs are turned on in
// Settings; a recipe with milk and eggs shows a flag and a swap on those lines (and not on eggplant); a swap is changed and kept;
// a label pasted on a pantry food finds whey; the grocery list says "Check the label"; the words never promise. Pictures in shots/allergy-*.png.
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
const dialog = page.getByRole('dialog');
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); try { return JSON.parse(t); } catch { return t; } }, [method, address, body]);
const bodyText = () => page.evaluate(() => document.body.innerText);
const noSideways = async (what) => say(what + ' fits 375px with no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

const recipe = await send('POST', '/api/kitchen/recipes', { title: 'Pancakes', ingredients_text: '1 cup milk\n2 eggs\n1 cup flour\n1 eggplant, sliced', steps_text: 'Mix it.\n\nCook it.' });
await send('PUT', '/api/kitchen/pantry', { name: 'Crackers', quantity: 1, unit: 'box' });
for (const label of ['Milk', 'Apples']) await send('POST', '/api/kitchen/grocery', { label });

// ---------- Off to begin with ----------
await page.goto(base + `/recipes/${recipe.id}`); await wait(1500);
say('with nothing watched, a recipe shows no flags', (await page.locator('[data-allergy-flags]').count()) === 0);
await page.goto(base + '/groceries'); await wait(1500);
say('with nothing watched, no line says to check the label', (await page.locator('[data-check-label]').count()) === 0);
await page.goto(base + '/pantry'); await wait(1200);
await page.locator('li', { hasText: 'Crackers' }).getByRole('button').first().click(); await wait(500);
say('with nothing watched, the pantry food shows nothing about allergies', (await dialog.locator('[data-label-check]').count()) === 0 && (await dialog.getByText(/allergen/i).count()) === 0);
await page.keyboard.press('Escape'); await wait(300);

// ---------- Turn on dairy and eggs in Settings ----------
await page.goto(base + '/settings/home'); await wait(1500);
const folded = page.locator('[data-service-row]', { hasText: 'Allergies' });
say('in Settings, Allergies is one folded row that says Off, with no checkboxes showing', (await folded.count()) === 1 && /Off/.test(await folded.innerText()) && (await page.locator('input[name="allergen-dairy"]').count()) === 0);
await folded.evaluate((el) => el.scrollIntoView({ block: 'center' })); await wait(300);
await page.screenshot({ path: shots + '/allergy-0-folded-375.png' });
await page.goto(base + '/settings/home#allergies'); await wait(1500);
const dairy = page.locator('input[name="allergen-dairy"]');
say('Settings has the allergens, none checked', (await dairy.count()) === 1 && !(await dairy.isChecked()));
say('one calm line says Life Is looks for the words you choose and can miss small print', /looks for the words you choose\. It can miss small print\. Always read the label\./.test(await page.locator('[data-allergy-line]').innerText()));
await dairy.evaluate((el) => el.scrollIntoView({ block: 'start' })); await wait(300);
await page.screenshot({ path: shots + '/allergy-1-setup-off-375.png' });
await dairy.click(); await wait(800);
await page.locator('input[name="allergen-eggs"]').click(); await wait(800);
const setup = await send('GET', '/api/kitchen/allergies');
say('dairy and eggs are kept as watched: ' + setup.allergens.filter((a) => a.watching).map((a) => a.key).join(', '), setup.allergens.filter((a) => a.watching).map((a) => a.key).join() === 'dairy,eggs');
await page.locator('[data-allergen="dairy"] [data-allergen-person]').fill('Hank');
await page.locator('[data-allergen="dairy"] [data-allergen-words]').evaluate((el) => el.closest('details').setAttribute('open', ''));
await wait(300);
say('the built-in dairy words include the hidden names', /whey/.test(await page.locator('[data-allergen="dairy"] [data-allergen-words]').innerText()) && /casein/.test(await page.locator('[data-allergen="dairy"] [data-allergen-words]').innerText()));
await page.locator('[data-allergen="dairy"] [data-allergen-person]').blur(); await wait(800);
await page.locator('input[name="allergen-dairy"]').evaluate((el) => el.scrollIntoView({ block: 'start' })); await wait(300);
await page.screenshot({ path: shots + '/allergy-2-setup-on-375.png' });
await noSideways('Settings with the allergy section');

// ---------- A recipe with milk and eggs ----------
await page.goto(base + `/recipes/${recipe.id}`); await wait(1500);
const flagged = page.locator('[data-allergy-flags]');
say('two ingredient lines are flagged (milk and eggs), not the eggplant or the flour: ' + (await flagged.count()), (await flagged.count()) === 2);
say('the milk line flags dairy with the swap', /Dairy: milk/.test(await flagged.nth(0).innerText()) && /Swap: oat milk or soy milk, same amount/.test(await flagged.nth(0).innerText()));
say('the eggs line flags eggs', /Eggs: egg/.test(await flagged.nth(1).innerText()));
await flagged.first().evaluate((el) => el.scrollIntoView({ block: 'center' })); await wait(300);
await page.screenshot({ path: shots + '/allergy-3-recipe-375.png' });
await noSideways('the recipe with flags');

// ---------- Edit a swap ----------
await page.goto(base + '/settings/home#allergies'); await wait(1500);
const swaps = page.locator('[data-allergen="dairy"] details').nth(1);
await swaps.evaluate((el) => el.setAttribute('open', '')); await wait(300);
await swaps.locator('[data-swap-row="milk"] [data-swap-edit]').click(); await wait(300);
await swaps.locator('[data-swap-input]').fill('rice milk, same amount');
await swaps.locator('[data-swap-save]').click(); await wait(900);
say('the changed swap shows in Settings with a way to put the built-in one back', /rice milk, same amount/.test(await swaps.locator('[data-swap-row="milk"]').innerText()) && /Put back/.test(await swaps.locator('[data-swap-row="milk"]').innerText()));
await swaps.locator('[data-swap-row="milk"]').evaluate((el) => el.scrollIntoView({ block: 'center' })); await wait(300);
await page.screenshot({ path: shots + '/allergy-4-swap-375.png' });
await page.goto(base + `/recipes/${recipe.id}`); await wait(1500);
say('the recipe uses the household swap', /Swap: rice milk, same amount/.test(await page.locator('[data-allergy-flags]').first().innerText()));

// ---------- The recipe list marks it ----------
await page.goto(base + '/recipes'); await wait(1500);
say('the recipe list marks the recipe with a watched word', (await page.locator('[data-allergy-mark]').count()) === 1);

// ---------- The recipe planned on the Week says what it holds ----------
const planned = new Date();
await send('POST', '/api/kitchen/plan', { day: `${planned.getFullYear()}-${String(planned.getMonth() + 1).padStart(2, '0')}-${String(planned.getDate()).padStart(2, '0')}`, meal: 'dinner', recipe_id: recipe.id });
await page.goto(base + '/week'); await wait(1800);
const onWeek = (await page.locator('[data-allergy-recipe]').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
say('a recipe planned on the Week names what it holds: ' + onWeek, /Dairy: milk/.test(onWeek) && /Eggs: egg/.test(onWeek) && !/eggplant/.test(onWeek));
await page.locator('[data-allergy-recipe]').first().evaluate((el) => el.scrollIntoView({ block: 'center' })).catch(() => {}); await wait(300);
await page.screenshot({ path: shots + '/allergy-4b-week-recipe-375.png' });
await noSideways('the week with a planned recipe');

// ---------- Check a label on a pantry food ----------
await page.goto(base + '/pantry'); await wait(1200);
await page.locator('li', { hasText: 'Crackers' }).getByRole('button').first().click(); await wait(500);
await dialog.locator('[data-label-text]').fill('Enriched wheat flour, sugar, salt, WHEY powder, soy lecithin');
await dialog.locator('[data-label-run]').click(); await wait(1000);
const result = await dialog.locator('[data-label-result]').innerText();
say('the result says what was found and the day: ' + result.split('\n')[0], /Checked on [A-Z][a-z]{2} \d+: found whey \(dairy\)/.test(result));
say('the words never promise anything', !/safe|free of|allergen-free|dairy.free|free from/i.test(result));
await dialog.locator('[data-label-result]').evaluate((el) => el.scrollIntoView({ block: 'center' })); await wait(300);
await page.screenshot({ path: shots + '/allergy-5-label-375.png' });
// Labels that were once missed: a comma between two foods, a Spanish label, and one in a language it can't read.
for (const [label, want, shot] of [
  ['CONTAINS: SOY, MILK.', /found milk \(dairy\)/, 'comma'],
  ['Contiene leche y nueces', /found leche \(dairy\)/, 'spanish'],
  ['Ingrédients: sucre, lait, sel', /could not read all of this label.*Read the rest yourself/s, 'partly'],
]) {
  await dialog.locator('[data-label-text]').fill(label);
  await dialog.locator('[data-label-run]').click(); await wait(1000);
  const said = await dialog.locator('[data-label-result]').innerText();
  say(`"${label}" says: ${said.split('\n')[0]}`, want.test(said));
  await dialog.locator('[data-label-result]').evaluate((el) => el.scrollIntoView({ block: 'center' })); await wait(300);
  await page.screenshot({ path: shots + `/allergy-7-${shot}-375.png` });
}
await dialog.locator('[data-label-text]').fill('Rice, salt');
await dialog.locator('[data-label-run]').click(); await wait(1000);
const clear = await dialog.locator('[data-label-result]').innerText();
say('a check with nothing found says so and says labels change', /none of your watched words found\. It knows English and Spanish words only\. Labels change, so check it each time\./.test(clear));
await dialog.locator('[data-label-text]').fill('Wheat flour, whey powder');
await dialog.locator('[data-label-run]').click(); await wait(1000);
await page.keyboard.press('Escape'); await wait(300);
await page.locator('li', { hasText: 'Crackers' }).getByRole('button').first().click(); await wait(500);
say('the pantry food keeps the last check and what was read', /Checked on [A-Z][a-z]{2} \d+: found whey \(dairy\)/.test(await dialog.locator('[data-label-result]').innerText()) && /Wheat flour, whey powder/.test(await dialog.innerText()));
await page.keyboard.press('Escape'); await wait(300);

// ---------- The grocery list ----------
await send('POST', '/api/kitchen/grocery', { label: 'Crackers' });
await page.goto(base + '/groceries'); await wait(1500);
const check = (label) => page.locator('li', { hasText: label }).locator('[data-check-label]');
say('Milk (a watched word) says Check the label', (await check('Milk').count()) === 1 && /Check the label/.test(await check('Milk').innerText()));
say('Crackers (flagged before) says Check the label', (await check('Crackers').count()) === 1);
say('Apples does not', (await check('Apples').count()) === 0);
await page.locator('[data-check-label]').first().evaluate((el) => el.scrollIntoView({ block: 'center' })); await wait(300);
await page.screenshot({ path: shots + '/allergy-6-grocery-375.png' });
await noSideways('the grocery list');
await check('Milk').click(); await wait(600);
say('tapping it opens Check a label for that line', (await dialog.locator('[data-label-check]').count()) === 1);
await page.keyboard.press('Escape'); await wait(300);

// ---------- Nut words, added on the page, a text meal on the Week, and a typed price ----------
await send('PUT', '/api/kitchen/allergies/watch', { allergen: 'peanuts', on: true, person: 'Sam' });
await send('PUT', '/api/kitchen/allergies/watch', { allergen: 'tree-nuts', on: true, person: 'Sam' });
await page.goto(base + '/groceries'); await wait(1500);
for (const word of ['Skippy', 'trail mix', 'pesto']) {
  await page.getByLabel('Add to the list').fill(word);
  await page.getByRole('button', { name: 'Add', exact: true }).click(); await wait(900);
  say(`${word} says Check the label as soon as it is added`, (await check(word).count()) === 1);
}
say('the limit line shows once on the list', (await page.locator('[data-allergy-line]').count()) === 1 && /It can miss small print/.test(await page.locator('[data-allergy-line]').innerText()));
await page.locator('[data-allergy-line]').evaluate((el) => el.scrollIntoView({ block: 'center' })); await wait(300);
await page.setViewportSize({ width: 390, height: 812 }); await wait(300);
await page.screenshot({ path: shots + '/allergy-8-grocery-nuts-390.png' });
await page.setViewportSize({ width: 375, height: 812 }); await wait(300);
const price = page.getByLabel('Price of Apples');
await price.fill('2.49'); await price.press('Enter'); await wait(900);
await page.goto(base + '/groceries'); await wait(1500);
say('a typed price stays after a reload, without checking the line', (await page.getByLabel('Price of Apples').inputValue()) === '2.49' && (await page.getByLabel('Got Apples').count()) === 1);
const today = new Date(); const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
await send('POST', '/api/kitchen/plan', { day, meal: 'lunch', title: 'Peanut butter and banana sandwich' });
await page.goto(base + '/week'); await wait(1800);
say('a meal typed as text on the Week shows the flag', (await page.locator('[data-allergy-flag="peanuts"]').count()) >= 1);
await noSideways('the week');

// ---------- Off again ----------
await send('PUT', '/api/kitchen/allergies/watch', { allergen: 'dairy', on: false });
await send('PUT', '/api/kitchen/allergies/watch', { allergen: 'eggs', on: false });
await send('PUT', '/api/kitchen/allergies/watch', { allergen: 'peanuts', on: false });
await send('PUT', '/api/kitchen/allergies/watch', { allergen: 'tree-nuts', on: false });
await page.goto(base + '/groceries'); await wait(1500);
say('with nothing watched again, the list is plain', (await page.locator('[data-check-label]').count()) === 0);

say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();
