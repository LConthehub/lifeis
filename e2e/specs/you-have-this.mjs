// "You have this" at phone width (375px): a food on the grocery list that the pantry already has says so in one short line,
// shows the amount as the pantry keeps it, never matches a different food that shares a word ("milk" is not "Milk chocolate"),
// can be dismissed for that line (the line stays), and the same note shows on the price tag form for something not on the list.
// Nothing is blocked. Pictures in shots/you-have-this-*.png.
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

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

await send('PUT', '/api/kitchen/pantry', { name: 'Flour', quantity: 2, unit: 'bag' });
await send('PUT', '/api/kitchen/pantry', { name: 'Rice', quantity: 2, unit: 'cup' });
await send('PUT', '/api/kitchen/pantry', { name: 'Milk chocolate', quantity: 1, unit: 'bar' });
await send('PUT', '/api/kitchen/pantry', { name: 'Eggs', quantity: 6 });
await page.goto(base + '/groceries'); await wait(1500);
const add = async (label) => { await page.getByLabel('Add to the list').fill(label); await page.getByRole('button', { name: 'Add', exact: true }).click(); await wait(900); };
for (const label of ['milk', 'flour', 'rice']) await add(label);
const row = page.locator('[data-at-home]');
const notes = (await row.allInnerTexts()).map(flat);
say('the pantry amount is shown as kept, and "milk" does not match "Milk chocolate": ' + JSON.stringify(notes), notes.length === 2 && /You have 2 bags at home/.test(notes[0]) && /You have 2 cups at home/.test(notes[1]));
say('nothing was blocked: all three are on the list', (await send('GET', '/api/kitchen/grocery')).length === 3);
const heights = Object.fromEntries(await page.locator('main li').evaluateAll((els) => els.map((e) => [e.querySelector('input[type=checkbox]').getAttribute('aria-label').replace('Got ', ''), Math.round(e.getBoundingClientRect().height)])));
say('a note adds one line, not more: ' + JSON.stringify(heights), heights.flour - heights.milk <= 48 && heights.rice - heights.milk <= 48);
await row.first().scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/you-have-this-1-list-375.png' });
const small = await tooSmall([row.locator('button'), page.locator('main li button')]);
say('the list has 44px controls: ' + JSON.stringify(small), small.length === 0);
await noSideways('the list with the notes');

// Dismiss the note on one line: it goes, the line stays, and it stays gone after a reload.
await row.first().getByRole('button', { name: /Dismiss the note about flour/ }).click(); await wait(800);
say('dismissing hides that note only', (await row.count()) === 1 && /rice/i.test(await page.locator('main li', { has: row }).innerText()));
say('the line is still on the list', (await send('GET', '/api/kitchen/grocery')).some((g) => g.label === 'flour'));
await page.reload(); await wait(1500);
say('and it stays dismissed', (await row.count()) === 1);

// The price tag form, for something not on the list.
await page.locator('[data-tag-new]').click(); await wait(600);
await dialog.locator('[data-tag-item]').fill('eggs'); await wait(1200);
const tagNote = dialog.locator('[data-tag-have]');
say('the tag form says it too: ' + flat(await tagNote.innerText().catch(() => '')), /You have 6 at home/.test(await tagNote.innerText().catch(() => '')));
await dialog.locator('[data-tag-item]').fill('milk'); await wait(1200);
say('and says nothing for a different food that shares a word', (await tagNote.count()) === 0);
await dialog.locator('[data-tag-item]').fill('eggs'); await wait(1200);
await page.screenshot({ path: shots + '/you-have-this-2-tag-375.png' });
const small2 = await tooSmall([dialog.locator('button'), dialog.locator('input:not([type=file]):not([type=checkbox])')]);
say('the tag form has 44px controls: ' + JSON.stringify(small2), small2.length === 0);
await dialog.locator('[data-tag-have-ok]').click(); await wait(400);
say('the note can be dismissed there', (await tagNote.count()) === 0);
await noSideways('the tag form');

say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();
