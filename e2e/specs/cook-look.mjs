// The look before a meal is marked cooked, on a phone: what comes out of the pantry and what that leaves, a food
// left alone by unchecking it, and Undo, which puts everything back and unmarks the meal.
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
const pantry = async () => Object.fromEntries((await send('GET', '/api/kitchen/pantry')).items.map((p) => [p.name, p.amount]));

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

for (const [name, quantity, unit] of [['flour', 5, 'lb'], ['eggs', 12, null], ['butter', 1, 'stick'], ['salt', null, null], ['milk', 1, 'cup']]) {
  await send('PUT', '/api/kitchen/pantry', { name, quantity, unit });
}
const cake = await send('POST', '/api/kitchen/recipes', { title: 'Pound cake', servings: 8, ingredients_text: '2 cups all-purpose flour\n3 large eggs\n1 egg, for the glaze\n1/2 cup butter, softened\n2 cups milk\nsalt to taste\n1 cup sugar', steps_text: 'Bake.' });
await send('POST', '/api/kitchen/plan', { day: today, meal: 'dinner', recipe_id: cake.id });

await page.goto(base + '/week'); await wait(1200);
await page.getByRole('button', { name: 'More for Pound cake' }).first().click(); await wait(200); // "Cook this meal" is the main button; Cooked is under More
await page.getByRole('button', { name: 'Cooked', exact: true }).click(); await wait(1200);
const look = flat(await dialog.innerText());
say('eggs on two lines are taken as one: 4, leaving 8', /eggs 4 You have 12\. That leaves 8\./.test(look));
say('cups of flour come out of pounds, as "about"', /flour about 1\/2 lb You have 5 lb\. That leaves about 4 1\/2 lb\./.test(look));
say('half a cup of butter is the whole stick', /butter.*1 stick/.test(look));
say('more milk than there is: all of it is taken, and it says so', /The recipe uses 2 cups\. You have 1 cup, so all of it is taken\./.test(look));
say('salt (no amount) and sugar (not kept) are left as they are', /Left as it is.*salt.*The recipe gives no amount\..*sugar.*Not in your pantry\./.test(look));
say('nothing scrolls sideways', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
const small = [];
for (const el of await dialog.locator('button, label').all()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText()).slice(0, 30)); }
say('every control is at least 44px tall' + (small.length ? ': ' + small.join(' | ') : ''), small.length === 0);
await page.screenshot({ path: shots + '/cook-look-1.png' });

await dialog.getByLabel('Take butter out of the pantry').uncheck();
await dialog.getByRole('button', { name: 'Cooked', exact: true }).click(); await wait(1300);
let has = await pantry();
let main = flat(await page.locator('main').innerText());
say('cooked: eggs 8, milk none, butter left alone: ' + JSON.stringify(has), has.eggs === '8' && has.milk === '0 cup' && has.butter === '1 stick' && /about 4 1\/2 lb/.test(has.flour));
say('the week says so and offers Undo', /Marked as cooked\. 3 things came out of the pantry\./.test(main) && /cooked ✓/.test(main) && await page.getByRole('button', { name: 'Undo' }).isVisible());
await page.getByRole('heading', { name: 'The week' }).scrollIntoViewIfNeeded(); await wait(300);
await page.screenshot({ path: shots + '/cook-look-2-done.png' });

await page.getByRole('button', { name: 'Undo' }).click(); await wait(1300);
has = await pantry();
main = flat(await page.locator('main').innerText());
say('Undo puts it all back, exactly: ' + JSON.stringify(has), has.eggs === '12' && has.milk === '1 cup' && has.flour === '5 lb');
say('and the meal is not marked as cooked', /Put back\. The meal is not marked as cooked\./.test(main) && !/cooked ✓/.test(main));

say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();
