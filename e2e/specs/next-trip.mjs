// The price tag sheet's choice at phone width (375px): "In the buggy" (today), "On the next trip" and "On the wishlist for <person>".
// A skipped item goes on the next-trip list with the day its sale ends; a gift goes on one person's wishlist with price, store and sale day.
// Wishes for a child show on the Groceries page; nothing here blocks anything. Pictures in shots/next-trip-*.png.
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
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push((await el.innerText().catch(() => '')).slice(0, 30) || '(control)'); } }
  return small;
};
const noSideways = async (what) => say(what + ' fits 375px with no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
const soon = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

await send('POST', '/api/things/upkeep/members', { name: 'Hank' });
await send('POST', '/api/kitchen/grocery', { label: 'bread' });
await page.goto(base + '/groceries'); await wait(1500);

// With one person in the household besides me, the sheet offers four places.
await page.locator('[data-tag-new]').click(); await wait(600);
const options = await dialog.locator('[data-tag-where-option]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tag-where-option')));
say('the sheet offers the buggy, the next trip, a wishlist and the house wishlist: ' + JSON.stringify(options), options.join() === 'buggy,next,wish,house');
say('the wishlist choice names the person', /On the wishlist for Hank/.test(await dialog.innerText()));
await dialog.locator('[data-tag-item]').fill('olive oil');
await dialog.locator('[data-tag-where-option=next]').click();
await dialog.locator('[data-tag-sale]').fill(soon(1)); await wait(300);
await page.screenshot({ path: shots + '/next-trip-1-choice-375.png' });
const small = await tooSmall([dialog.locator('button'), dialog.locator('label'), dialog.locator('input:not([type=file]):not([type=radio]):not([type=checkbox])')]);
say('the sheet has 44px controls: ' + JSON.stringify(small), small.length === 0);
await noSideways('the price tag sheet');
await dialog.locator('[data-tag-save]').click(); await wait(1200);
const next = await send('GET', '/api/kitchen/next-trip');
say('"On the next trip" keeps it with its sale day', next.items.length === 1 && next.items[0].label === 'olive oil' && next.items[0].sale?.until === soon(1));
say('and the buggy is untouched', (await send('GET', '/api/kitchen/grocery')).every((g) => !g.done));
const nextCard = page.locator('[data-next-item="olive oil"]');
say('the next-trip list shows the sale day', /Sale ends/.test(await nextCard.innerText()));
await nextCard.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/next-trip-2-list-375.png' });
await noSideways('the next-trip list');

// A gift for Hank.
await page.locator('[data-tag-new]').click(); await wait(600);
await dialog.locator('[data-tag-item]').fill('Chess clock');
await dialog.locator('[data-tag-where-option=wish]').click();
await dialog.locator('[data-tag-price]').fill('24.99');
await dialog.locator('[data-tag-store]').fill('Toy Barn');
await dialog.locator('[data-tag-sale]').fill(soon(2)); await wait(300);
await dialog.locator('[data-tag-save]').click(); await wait(1200);
const wish = (await send('GET', '/api/wishlist')).people.find((p) => p.name === 'Hank');
say('a gift goes on Hank\'s wishlist with price, store and sale day', wish.items.length === 1 && wish.items[0].cents === 2499 && wish.items[0].store === 'Toy Barn' && wish.items[0].sale?.until === soon(2));
const card = page.locator('[data-wish-item="Chess clock"]');
say('the page shows it under Hank', (await card.count()) === 1 && /24\.99/.test(await card.innerText()) && /Toy Barn/.test(await card.innerText()));
await card.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/next-trip-3-wishlist-375.png' });
const small2 = await tooSmall([page.locator('[data-wishlists] button'), page.locator('[data-wishlists] input')]);
say('the wishlist has 44px controls: ' + JSON.stringify(small2), small2.length === 0);
await noSideways('the wishlist');

// Changing the sale day and taking it off.
await card.locator('input[type=date]').fill(soon(5)); await wait(900);
say('the sale day can change', (await send('GET', '/api/wishlist')).people.find((p) => p.name === 'Hank').items[0].sale.until === soon(5));
await card.getByRole('button', { name: /Take Chess clock off the wishlist/ }).click(); await wait(900);
say('and the wish can be taken off', (await page.locator('[data-wishlists]').count()) === 0);

say('no failed requests or console errors: ' + JSON.stringify(bad), bad.length === 0);
await browser.close();
