// Checkout at the end of a trip, at phone width (375px): Done at the store shows what is in the buggy (what is already in the
// pantry, what goes in, what is left out), lets an amount be fixed or a line taken out, then one button puts it all in the
// pantry (once) and ends the trip; the card after says how many foods moved. Pictures in shots/checkout-*.png.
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
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const idOf = async (label) => (await send('GET', '/api/kitchen/grocery')).find((g) => g.label.toLowerCase() === label)?.id;
const pantry = async () => (await send('GET', '/api/kitchen/pantry')).items;
const tooSmall = async (locators) => {
  const small = [];
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label')) || 'a control'); } }
  return small;
};

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

await send('PUT', '/api/shopping/settings', { store: 'Costco' });
await send('PUT', '/api/shopping/budget', { budget_cents: 4000 });
for (const label of ['milk', 'eggs', 'rice', 'water', 'bread']) await send('POST', '/api/kitchen/grocery', { label });
const water = await idOf('water');
const food = (await send('GET', '/api/kitchen/grocery')).find((g) => g.id === water).ingredient_id;
await send('PUT', `/api/kitchen/foods/${food}/buying`, { never_buy: true });
for (const [label, cents, putAway] of [['milk', 400, true], ['eggs', 500, false], ['rice', 700, false], ['water', 200, false], ['bread', 300, false]]) {
  const id = await idOf(label);
  await send('POST', `/api/kitchen/grocery/${id}/tick`, { done: true, put_away: putAway });
  await send('PUT', `/api/shopping/prices/${id}`, { cents, assumed: false });
}
const before = (await pantry()).map((p) => p.name.toLowerCase());
say('only milk is in the pantry before checkout', before.includes('milk') && !before.includes('eggs') && !before.includes('rice'));

await page.goto(base + '/groceries'); await wait(1500);
await page.locator('[data-buggy-bar]').scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/checkout-1-buggy-375.png' });
await page.locator('[data-done-at="Costco"]').click(); await wait(700);
const box = dialog.locator('[data-checkout]');
say('the checkout list shows', (await box.count()) === 1 && (await box.locator('[data-checkout-line]').count()) === 5);
say('milk is already in the pantry', /Already in the pantry/.test(await box.locator('[data-checkout-line="milk"]').innerText()));
say('water, a never-bought food, is left out', /never buy/.test(await box.locator('[data-checkout-line="water"]').innerText()));
say('the list says how many go in', /3 foods go in the pantry/.test(flat(await box.locator('[data-checkout-count]').innerText())));

// Fix an amount, and take bread out (it did not come home).
await box.locator('[data-checkout-line="rice"] [data-checkout-amount]').fill('2 lb');
await box.locator('[data-checkout-line="bread"] [data-checkout-out]').click(); await wait(900);
say('taking bread out leaves it on the list, not in the buggy', (await box.locator('[data-checkout-line="bread"]').count()) === 0 && (await send('GET', '/api/kitchen/grocery')).some((g) => g.label === 'bread' && !g.done));
say('the count follows', /2 foods go in the pantry/.test(flat(await box.locator('[data-checkout-count]').innerText())));
await box.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/checkout-2-list-375.png' });
const small = await tooSmall([box.locator('button'), box.locator('input')]);
say('checkout controls are 44px: ' + JSON.stringify(small), small.length === 0);
say('checkout fits 375px', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await dialog.locator('[data-trip-total]').fill('16.00');
await dialog.locator('[data-trip-save]').click(); await wait(1800);

const after = await pantry();
const rice = after.find((p) => /rice/i.test(p.name));
const eggs = after.find((p) => /eggs/i.test(p.name));
say('rice went in with the amount typed, eggs went in, bread and water did not', rice && /2/.test(String(rice.quantity)) && eggs && !after.some((p) => /bread|water/i.test(p.name)));
say('milk was not added twice', after.filter((p) => /milk/i.test(p.name)).length === 1);
const card = page.locator('[data-trip-after]');
const text = flat(await card.innerText());
say('the card says 2 foods moved', /Moved 2 foods to the pantry/.test(text));
say('the card lists what stayed out', /Not put in the pantry: water/.test(text));
say('the trip ended: the buggy is empty and the budget is gone', (await send('GET', '/api/kitchen/grocery')).every((g) => !g.done) && (await send('GET', '/api/shopping')).trip.budget_cents === null);
await card.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/checkout-3-result-375.png' });
say('the card fits 375px', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();
