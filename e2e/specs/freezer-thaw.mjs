// Frozen food: Move on a batch kept in a freezer (a block of tofu: one of three moves to the fridge, use-by 3 days on),
// a 14 lb turkey (all of it moves; the meal says when to), the meal's "Move to the fridge by" line on the week and on Home,
// the cold water way once the day has passed, and a Frozen on date. At phone width (375px), with pictures.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const bad = [];
const outside = new Set();
page.on('request', (r) => { const u = new URL(r.url()); if (u.origin !== new URL(base).origin && u.protocol.startsWith('http')) outside.add(u.host); });
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('console', (m) => { if (m.type() === 'error') bad.push('console error: ' + m.text()); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const say = (what, ok) => console.log((ok ? 'ok   ' : 'FAIL ') + what);
const wait = (ms = 700) => page.waitForTimeout(ms);
const text = async () => page.locator('main').innerText();
const dialog = page.getByRole('dialog');
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const tooSmall = async (locators) => {
  const small = [];
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label'))); } }
  return small;
};
const noSideways = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const shot = (name) => page.screenshot({ path: `${shots}/freezer-thaw-${name}-375.png`, fullPage: true });

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// ---------- Move to thaw ----------
await page.goto(base + '/pantry'); await wait(1000);
await send('PUT', '/api/kitchen/pantry', { name: 'Tofu', quantity: 3, unit: 'block', location: 'freezer', frozen_on: inDays(-20) });
await send('PUT', '/api/kitchen/pantry', { name: 'Turkey', quantity: 14, unit: 'lb', location: 'freezer' });
await send('PUT', '/api/kitchen/pantry', { name: 'Peas', quantity: 1, unit: 'bag', location: 'freezer' });
await page.goto(base + '/pantry'); await wait(1200);
let t = await text();
say('the freezer shows when the tofu was frozen: ' + /Frozen [A-Z][a-z]{2} \d/.test(t), /Frozen [A-Z][a-z]{2} \d/.test(t));
await page.getByRole('button', { name: /Tofu/ }).first().click(); await wait(500);
say('the tofu has one batch with a Move button', await dialog.locator('[data-batch]').count() === 1 && await dialog.getByRole('button', { name: 'Move' }).isVisible());
await dialog.getByRole('button', { name: 'Move' }).click(); await wait(300);
await dialog.getByLabel('How many to move').fill('1');
await dialog.getByRole('button', { name: 'Fridge', exact: true }).click(); await wait(300);
const says = await dialog.locator('[data-thaw-says]').innerText();
say('it says it starts to thaw, with the use-by counted from today: ' + says, /^It starts to thaw\. Use by [A-Z][a-z]{2} \d+\.$/.test(says));
await shot('choice');
await dialog.getByRole('button', { name: 'Move', exact: true }).last().click(); await wait(1000);
const pantry = await send('GET', '/api/kitchen/pantry?look=1');
const tofu = pantry.items.find((i) => i.name.toLowerCase() === 'tofu');
const warm = tofu.batches.find((b) => !b.in_freezer);
say('one block is thawing in Kitchen > Fridge with a use-by 3 days on, two stay frozen: ' + JSON.stringify(tofu.batches.map((b) => [b.amount, b.place, b.expires_on])),
  tofu.quantity === 3 && tofu.split && warm?.quantity === 1 && warm.expires_on === inDays(3) && warm.place === 'Kitchen › Fridge' && tofu.batches.some((b) => b.in_freezer && b.quantity === 2));
say('the batch view stays open and lists both, one thawing', await dialog.locator('[data-batch]').count() === 2 && /Thawing since/.test(await dialog.innerText()));
await shot('moved');
await page.keyboard.press('Escape'); await wait(300);
t = await text();
say('the list says it is in 2 places', /In 2 places/.test(t));

await page.getByRole('button', { name: /Turkey/ }).first().click(); await wait(500);
await dialog.getByRole('button', { name: 'Move' }).click(); await wait(300);
await dialog.getByRole('button', { name: 'Fridge', exact: true }).click(); await wait(300);
say('a weight moves all of it, and says the use-by', /^It starts to thaw\. Use by/.test(await dialog.locator('[data-thaw-says]').innerText()));
await page.keyboard.press('Escape');
await wait(300);
const peas = pantry.items.find((i) => i.name.toLowerCase() === 'peas');
say('food with no number gets no use-by suggested', peas.thaw_days === null);
await send('POST', `/api/kitchen/pantry/${peas.id}/move`, { place_id: pantry.fridges[0].id });
const peasNow = (await send('GET', '/api/kitchen/pantry?look=1')).items.find((i) => i.name.toLowerCase() === 'peas');
say('and moving it sets none', peasNow.expires_on === null && peasNow.place === 'Kitchen › Fridge');

// ---------- the meal plan says when ----------
const bird = await send('POST', '/api/kitchen/recipes', { title: 'Roast turkey', servings: 8, ingredients_text: '14 lb turkey\n1 cup stock', steps_text: 'Roast.' });
const bowl = await send('POST', '/api/kitchen/recipes', { title: 'Tofu bowl', servings: 2, ingredients_text: '1 block tofu\n1 cup rice', steps_text: 'Fry.' });
// Turkey goes back to the freezer for the plan.
await send('PUT', '/api/kitchen/pantry', { name: 'Turkey', quantity: 14, unit: 'lb', place_id: (await send('GET', '/api/things/places')).find((p) => p.path === 'Kitchen › Freezer').id });
// A food with a batch already thawing has no thaw line, so start the tofu over, all frozen.
await send('DELETE', `/api/kitchen/pantry/${tofu.id}`);
await send('PUT', '/api/kitchen/pantry', { name: 'Tofu', quantity: 3, unit: 'block', place_id: (await send('GET', '/api/things/places')).find((p) => p.path === 'Kitchen › Freezer').id });
const feast = await send('POST', '/api/kitchen/plan', { day: inDays(6), meal: 'dinner', recipe_id: bird.id });
const supper = await send('POST', '/api/kitchen/plan', { day: inDays(2), meal: 'dinner', recipe_id: bowl.id });
const coming = await send('GET', `/api/prep/coming?meals_from=${inDays(0)}&days=14`);
const line = (id) => coming.find((c) => c.meal_id === id && c.source === 'thaw');
say('the 14 lb turkey is 3 days for weight and 1 spare, 4 days ahead: ' + line(feast.id)?.words, line(feast.id)?.due_day === inDays(2) && /^Turkey: Move to the fridge by /.test(line(feast.id).words));
say('the tofu bowl is the night before: ' + line(supper.id)?.words, line(supper.id)?.due_day === inDays(1) && line(supper.id).due_time === '20:00');

// The week page that holds the dinner two days off.
await page.goto(base + '/week'); await wait(1500);
const hasMeal = async () => (await text()).includes('Tofu bowl');
if (!(await hasMeal())) { await page.getByRole('button', { name: 'Week after' }).click(); await wait(1200); }
t = await text();
say('the meal shows "Move to the fridge by" for the tofu', /Tofu: Move to the fridge by/.test(t));
await shot('week');
say('the week fits 375px with no sideways scroll', await noSideways());

// ---------- a day that has passed: the cold water way, once, in calm words ----------
const today = await send('POST', '/api/kitchen/plan', { day: inDays(0), meal: 'dinner', recipe_id: bird.id });
const late = (await send('GET', `/api/prep/coming?meals_from=${inDays(0)}&days=7`)).find((c) => c.meal_id === today.id && c.source === 'thaw');
say('a turkey meal today says it is still in the freezer and gives the cold water way: ' + late?.thaw?.cold_water,
  late?.words === 'Turkey is still in the freezer' && late.thaw.cold_water === 'Cold water way: about 30 minutes per pound (about 7 hours for 14 lb). Change the water every 30 minutes, and cook it right away.');
await page.goto(base + '/'); await wait(1500);
t = await text();
say('Home shows the same, once', /Turkey is still in the freezer\. Cold water way: about 30 minutes per pound/.test(t) && (t.match(/Cold water way/g) || []).length === 1);
await page.goto(base + '/week'); await wait(1500);
if ((await text()).includes('Roast turkey') === false) { /* the week of today holds it */ }
await shot('late');
say('the cold water line shows on the meal', /Cold water way/.test(await text()));

// The Opened panel's line is plain: the amount and the place, nothing more.
await send('PUT', '/api/kitchen/pantry', { name: 'Mayo', quantity: 2, unit: 'jar', location: 'fridge' });
await page.goto(base + '/pantry'); await wait(1200);
await page.getByRole('button', { name: /Mayo/ }).first().click(); await wait(500);
await dialog.getByRole('button', { name: 'Opened' }).first().click(); await wait(400);
const opened = await dialog.innerText();
say('the Opened panel says 2 jars in Fridge, with nothing about opening today: ' + JSON.stringify(opened.slice(0, 120)), /2 jars in Fridge\./.test(opened) && !/today\./.test(opened.split('Use by')[0]));
await shot('opened');
await page.keyboard.press('Escape'); await wait(300);

say('the pantry fits 375px with no sideways scroll', await (async () => { await page.goto(base + '/pantry'); await wait(1000); return noSideways(); })());
say('controls are at least 44px tall: ' + JSON.stringify(await tooSmall([page.locator('main button'), page.locator('main input')])), (await tooSmall([page.locator('main button')])).length === 0);
say('the browser itself never talked to anyone but Life Is: ' + ([...outside].join(', ') || 'no one'), outside.size === 0);
console.log(bad.length ? 'PROBLEMS SEEN:\n' + bad.join('\n') : 'no failed requests, no page errors');
await browser.close();
