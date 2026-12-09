// "At home" shopping tools, at phone width (375px): the grocery list says what the pantry already has ("You have 2 cups
// at home") with a tap to take the line off, and says it right away after adding by hand (nothing is blocked; nothing is said
// for a food that is low, used up or past its day); and after Done at the store a card shows what was spent against the
// trip budget, what was saved, what went into the pantry and what was not found, with one tap to keep those for next time and
// a way to add the receipt photo; the card also shows on Home until dismissed. Pictures in shots/shopping-home-*.png.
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
const tooSmall = async (locators) => {
  const small = [];
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label'))); } }
  return small;
};
const noSideways = async (what) => say(what + ' fits 375px with no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
const dark = async (on) => page.evaluate((v) => document.documentElement.classList.toggle('dark', v), on);
const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const idOf = async (label) => (await send('GET', '/api/kitchen/grocery')).find((g) => g.label.toLowerCase() === label)?.id;
// A one-pixel picture, only so there is a photo to add.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// ---------- "You have this" ----------
await send('PUT', '/api/kitchen/pantry', { name: 'Rice', quantity: 2, unit: 'cup' });
await send('PUT', '/api/kitchen/pantry', { name: 'Salt' });
await send('PUT', '/api/kitchen/pantry', { name: 'Tea', quantity: 1, unit: 'box', low_at: 2 });
await send('PUT', '/api/kitchen/pantry', { name: 'Milk', quantity: 1, unit: 'l', expires_on: day(-2) });
await send('PUT', '/api/kitchen/pantry', { name: 'Oats', quantity: 0 });
await page.goto(base + '/groceries'); await wait(1500);
const add = async (label) => { await page.getByLabel('Add to the list').fill(label); await page.getByRole('button', { name: 'Add', exact: true }).click(); await wait(900); };
await add('rice');
const said = flat(await page.locator('main p[class*="bg-life-50"]').first().innerText().catch(() => ''));
say('adding by hand says it right away: ' + said, /rice: You have 2 cups at home\./i.test(said));
const row = page.locator('[data-at-home]');
say('the line says what is at home: ' + flat(await row.first().innerText()), /You have 2 cups at home/.test(await row.first().innerText()));
for (const label of ['salt', 'tea', 'milk', 'oats', 'pepper']) await add(label);
const notes = await row.allInnerTexts();
say('"some" when there is no amount, and nothing for low, used up, past its day or not in the pantry: ' + JSON.stringify(notes.map(flat)),
  notes.length === 2 && /some at home/.test(notes[1]) && /2 cups/.test(notes[0]));
say('nothing was blocked: all six are on the list', (await send('GET', '/api/kitchen/grocery')).length === 6);
await row.first().scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/shopping-home-1-at-home-375.png' });
const small0 = await tooSmall([row.locator('button'), page.locator('main li button'), page.locator('main li input:not([type=checkbox])')]);
say('the list has 44px controls: ' + JSON.stringify(small0), small0.length === 0);
await noSideways('the Groceries page with the notes');
await dark(true);
await row.first().scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/shopping-home-2-at-home-dark-375.png' });
await dark(false);
await row.first().getByRole('button', { name: /Take .* off the list/ }).click(); await wait(900);
say('one tap takes it off the list', !(await idOf('rice')) && (await row.count()) === 1);

// ---------- After the trip ----------
for (const label of ['bread', 'eggs', 'soap']) await send('POST', '/api/kitchen/grocery', { label });
await send('PUT', '/api/shopping/settings', { store: 'Costco' });
await send('PUT', '/api/shopping/budget', { budget_cents: 1000 });
for (const [label, cents] of [['bread', 300], ['eggs', 500]]) {
  const id = await idOf(label);
  await send('POST', `/api/kitchen/grocery/${id}/tick`, { done: true, put_away: label === 'bread' });
  await send('PUT', `/api/shopping/prices/${id}`, { cents, assumed: false });
}
await page.goto(base + '/groceries'); await wait(1500);
await page.locator('[data-done-at="Costco"]').click(); await wait(600);
await dialog.locator('[data-trip-total]').fill('8.80');
await dialog.locator('[data-trip-save]').click(); await wait(1500);
const after = page.locator('[data-trip-after]');
const text = flat(await after.innerText());
say('the card shows what was spent against the budget: ' + text, /Spent \$8\.80/.test(text) && /Trip budget \$10\.00/.test(text) && /Under by \$1\.20/.test(text));
say('the card says what went into the pantry', /Went into the pantry/.test(text) && (await after.locator('[data-item="bread"]').count()) === 1 && (await after.locator('[data-item="eggs"]').count()) === 1);   // eggs were ticked without put away; checkout puts them in
say('bread gets a suggested use-by day', (await after.locator('[data-item="bread"] [data-use-by]').inputValue()) === (await send('GET', '/api/shopping/trips/card')).card.items[0].suggested_on);
await after.locator('[data-item="bread"] [data-use-by]').fill('2030-01-09');
await after.locator('[data-save-dates]').click(); await wait(900);
say('a saved use-by day goes on the pantry too', (await send('GET', '/api/shopping/trips/card')).card.items[0].use_by === '2030-01-09'
  && (await send('GET', '/api/kitchen/pantry')).items.some((p) => /bread/i.test(p.name) && p.expires_on === '2030-01-09'));
say('the card says what was not found', /Not found: .*soap/.test(text) && /\bpepper\b/.test(text) === /pepper/.test(text));
say('the card offers the receipt photo', (await after.locator('[data-after-photo]').count()) === 1);
await after.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/shopping-home-3-after-trip-375.png' });
const small1 = await tooSmall([after.locator('button'), after.locator('label')]);
say('the card has 44px controls: ' + JSON.stringify(small1), small1.length === 0);
await noSideways('the Groceries page with the card');
await dark(true);
await page.screenshot({ path: shots + '/shopping-home-4-after-trip-dark-375.png' });
await dark(false);
await after.locator('[data-after-keep]').click(); await wait(900);
say('one tap keeps what was not found for next time', /Marked to look for next time/.test(await after.innerText()) && (await send('GET', '/api/kitchen/grocery')).some((g) => /Not found at Costco/.test(g.note || '')));
await after.locator('[data-after-photo]').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PIXEL }); await wait(1500);
say('the receipt photo can be added afterwards', (await after.locator('[data-after-photo]').count()) === 0 && (await send('GET', '/api/shopping/trips/card')).card.receipt === true);

// ---------- On Home ----------
await page.goto(base + '/'); await wait(2000);
const home = page.locator('[data-home-ask] [data-trip-after]');
say('the card shows on Home', (await home.count()) === 1);
await home.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/shopping-home-5-home-375.png' });
await noSideways('Home with the card');
await home.locator('[data-after-done]').click(); await wait(800);
say('dismissing it takes it off Home', (await page.locator('[data-trip-after]').count()) === 0);
await page.reload(); await wait(1500);
say('and it stays gone', (await page.locator('[data-trip-after]').count()) === 0 && (await send('GET', '/api/shopping/trips/card')).card === null);

say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();
