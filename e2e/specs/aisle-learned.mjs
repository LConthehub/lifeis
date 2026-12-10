// A store's aisle order learned from the order things are checked off there, at phone width (375px).
// After one trip at a store the list follows that order with cold food last and says so in one short line; an order set by hand wins.
// Pictures in shots/aisle-learned-*.png.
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
const tooSmall = async (locators) => {
  const small = [];
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label'))); } }
  return small;
};
const noSideways = async (what) => say(what + ' fits 375px with no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
const heads = async () => (await page.locator('main h2').allInnerTexts()).map((h) => h.toLowerCase().replace(/\s+where you are$/, '')).filter((h) => ['household', 'canned', 'produce', 'fridge', 'freezer'].includes(h));
const AISLES = [['soap', 'Household'], ['beans', 'Canned'], ['apples', 'Produce'], ['milk', 'Dairy'], ['frozen peas', 'Frozen']];
const putOnList = async () => {
  for (const [label, aisle] of AISLES) {
    await send('POST', '/api/kitchen/grocery', { label });
    const list = await send('GET', '/api/kitchen/ingredients');
    await send('PUT', `/api/kitchen/ingredients/${list.find((i) => i.name === label).id}`, { aisle });
  }
};

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

await send('POST', '/api/shopping/stores', { name: 'Aldi' });
await send('PUT', '/api/shopping/settings', { store: 'Aldi' });
await putOnList();
await page.goto(base + '/groceries'); await wait(1500);
say('a first trip at a new store has no learned line', (await page.locator('[data-learned-note]').count()) === 0);
say('and the list is by food type with cold last: ' + (await heads()).join(', '), (await heads()).join() === 'canned,household,produce,fridge,freezer');

// The trip: check things off in the order the store runs.
for (const label of ['soap', 'beans', 'apples', 'milk', 'frozen peas']) { await page.getByLabel(`Got ${label}`).click(); await wait(500); }
await send('POST', '/api/kitchen/grocery/clear-done');
await putOnList();
await page.reload(); await wait(1500);
say('the next trip follows the order learned, cold last: ' + (await heads()).join(', '), (await heads()).join() === 'household,canned,produce,fridge,freezer');
const note = page.locator('[data-learned-note]');
say('one short line says so, with a way to set it by hand', /learned from your past trips to Aldi/.test(await note.innerText()) && (await note.getByRole('button', { name: 'Set it by hand' }).count()) === 1);
await page.screenshot({ path: shots + '/aisle-learned-1-list-375.png' });
const small = await tooSmall([note.locator('button')]);
say('its button is 44px tall: ' + JSON.stringify(small), small.length === 0);
await noSideways('the list');

// Setting it by hand wins, and the line goes.
await note.getByRole('button', { name: 'Set it by hand' }).click(); await wait(800);
say('the arranger starts from the learned order', /1\s*Household\s*2\s*Canned\s*3\s*Produce/.test((await dialog.locator('[data-aisle-order]').innerText()).replace(/[↑↓]/g, '').replace(/\s+/g, ' ').replace(/(\d) /g, '$1')) || /Household/.test(await dialog.locator('[data-aisle-order] li').first().innerText()));
await dialog.getByRole('button', { name: 'Move Produce up' }).click();
await dialog.getByRole('button', { name: 'Move Produce up' }).click();
await dialog.getByRole('button', { name: 'Save the order' }).click(); await wait(900);
say('an order set by hand wins: ' + (await heads()).join(', '), (await heads()).join() === 'produce,household,canned,fridge,freezer');
say('and the learned line is gone', (await page.locator('[data-learned-note]').count()) === 0);
const api = await send('GET', '/api/shopping');
say('the server says the order is the store\'s own', api.aisle_order_from === 'store');

say('no failed requests or console errors: ' + JSON.stringify(bad), bad.length === 0);
await browser.close();
