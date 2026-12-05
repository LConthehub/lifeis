// Recipes that start small and grow, on a phone: a recipe saved with only a name (with prompts to add ingredients
// and steps), "Cooked it" notes that pile up newest first and can be removed, and a recipe with an "or" line:
// "Can I make this?" counts the line as had when any choice is in the pantry, and the grocery list from the week
// adds only the first choice, with the others shown as "or ...".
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
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const small = async (scope) => {
  const out = [];
  for (const el of await scope.locator('button, input, select, textarea').all()) {
    if (!(await el.isVisible())) continue;
    const box = await el.boundingBox();
    if (box && box.height < 43.5 && (await el.getAttribute('type')) !== 'checkbox') out.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label')) || 'input');
  }
  return out;
};

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// ---- 1. only a name ----
await page.goto(base + '/recipes'); await wait(1000);
await page.getByRole('button', { name: '+ New recipe' }).click(); await wait(500);
await dialog.getByLabel('Name *').fill("Loretta's Sunday plate");
say('the form says only the name is needed', /Only the name is needed/.test(await dialog.innerText()));
await dialog.getByRole('button', { name: 'Save', exact: true }).click(); await wait(1200);
const bare = flat(await page.locator('main').innerText());
say("the recipe is saved with its name alone", /Loretta's Sunday plate/.test(bare) && /\/recipes\/\d+/.test(page.url()));
say('the page offers Add ingredients and Add steps', await page.getByRole('button', { name: '+ Add ingredients' }).isVisible() && await page.getByRole('button', { name: '+ Add steps' }).isVisible());
say('and says it has not been cooked yet', /Not cooked yet/.test(bare));
// (The old "Delete recipe" link at the foot of every recipe page is not part of this change.)
const smallA = (await small(page.locator('main'))).filter((name) => name !== 'Delete recipe');
say('nothing scrolls sideways; controls are 44px' + (smallA.length ? ': ' + smallA.join(' | ') : ''), await sideways() && smallA.length === 0);
await page.screenshot({ path: shots + '/recipes-grow-name-only-375.png', fullPage: true });
await page.getByRole('button', { name: '+ Add ingredients' }).click(); await wait(500);
await dialog.getByLabel(/^Ingredients/).fill('2 lb mashed potatoes');
await dialog.getByRole('button', { name: 'Save', exact: true }).click(); await wait(1200);
say('after ingredients are added the ingredients prompt is gone, the steps prompt stays', (await page.getByRole('button', { name: '+ Add ingredients' }).count()) === 0 && await page.getByRole('button', { name: '+ Add steps' }).isVisible());

// ---- 2. Cooked it ----
const plate = await send('POST', '/api/kitchen/recipes', { title: 'Turkey, gravy and mashed potatoes', servings: 4,
  ingredients_text: '1 lb ground meat: ground turkey or ground beef or ground chicken\n1 cup gravy with onions\n2 lb mashed potatoes', steps_text: 'Brown the turkey.\n\nWarm the gravy.\n\nMash the potatoes.' });
await page.goto(`${base}/recipes/${plate.id}`); await wait(1000);
await page.getByRole('button', { name: 'Cooked it', exact: true }).click(); await wait(400);
await page.getByLabel(/Add a short line/).fill('less salt, Charlie said');
await page.getByRole('button', { name: 'Save today' }).click(); await wait(1000);
await page.getByRole('button', { name: 'Cooked it', exact: true }).click(); await wait(400);
await page.getByLabel(/Add a short line/).fill('Hank ate it all');
await page.getByRole('button', { name: 'Save today' }).click(); await wait(1000);
let list = flat(await page.locator('[data-cooked-list]').innerText());
say('the notes pile up, newest first', /Hank ate it all.*less salt, Charlie said/.test(list));
say('Not cooked yet is gone', !/Not cooked yet/.test(flat(await page.locator('main').innerText())));
await page.locator('[data-section="cooked"]').scrollIntoViewIfNeeded(); await wait(300);
const smallB = await small(page.locator('[data-section="cooked"]'));
say('nothing scrolls sideways; controls are 44px' + (smallB.length ? ': ' + smallB.join(' | ') : ''), await sideways() && smallB.length === 0);
await page.screenshot({ path: shots + '/recipes-grow-cooked-375.png', fullPage: true });
const saved = (await send('GET', `/api/kitchen/recipes/${plate.id}`)).cooked;
say('both are kept for today: ' + JSON.stringify(saved.map((c) => c.note)), saved.length === 2 && saved.every((c) => c.day === today));
await page.getByRole('button', { name: /^Remove / }).first().click(); await wait(1000);
list = flat(await page.locator('[data-cooked-list]').innerText());
say('one can be removed', !/Hank ate it all/.test(list) && /less salt/.test(list));

// ---- 3. "or" choices ----
await page.goto(`${base}/recipes/${plate.id}`); await wait(1000);
say('with nothing in the pantry the page says what is missing, the choices together', /Your pantry has 0 of 3\. Missing: ground turkey or ground beef or ground chicken; gravy with onions; mashed potatoes\./.test(flat(await page.locator('[data-can-make]').innerText())));
await send('POST', '/api/kitchen/plan', { day: today, meal: 'dinner', recipe_id: plate.id });
await page.goto(base + '/week'); await wait(1200);
await page.getByRole('button', { name: 'Make the grocery list' }).click(); await wait(1200);
await dialog.locator('button', { hasText: 'Make the list' }).scrollIntoViewIfNeeded();
await dialog.locator('button', { hasText: 'Make the list' }).click(); await wait(1500);
let groceries = flat(await page.locator('main').innerText());
say('the list has the first choice, with the others as "or ..."', /ground turkey/.test(groceries) && /or ground beef or ground chicken/.test(groceries));
say('and neither of the others is a line of its own', (await page.locator('main li', { hasText: 'ground beef' }).count()) === 1);
await page.screenshot({ path: shots + '/recipes-grow-list-375.png', fullPage: true });

// Any choice in the pantry covers the line: the list leaves all three off.
await send('PUT', '/api/kitchen/pantry', { name: 'ground chicken', quantity: 1, unit: 'lb' });
await page.goto(`${base}/recipes/${plate.id}`); await wait(1000);
say('the page now counts the line as had', /Your pantry has 1 of 3\. Missing: gravy with onions; mashed potatoes\./.test(flat(await page.locator('[data-can-make]').innerText())));
await page.screenshot({ path: shots + '/recipes-grow-or-375.png', fullPage: true });
await page.goto(base + '/week'); await wait(1200);
await page.getByRole('button', { name: 'Make the grocery list' }).click(); await wait(1200);
await dialog.locator('button', { hasText: 'Make the list' }).scrollIntoViewIfNeeded();
await dialog.locator('button', { hasText: 'Make the list' }).click(); await wait(1500);
groceries = flat(await page.locator('main').innerText());
say('the list then has neither turkey nor beef, only the rest', !/ground turkey|ground beef/.test(groceries) && /gravy with onions/.test(groceries) && /mashed potatoes/.test(groceries));
say('nothing scrolls sideways on the list', await sideways());

say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();
