// In the store, on the Groceries page at phone width (375px): a price tag's words read into a price to check (and a failed
// read that says so and lets the price be typed), a trip budget with treat money inside it and a tax rate, marking items
// taxable or a treat (kept for the food), the running total with tax, and the calm warning when the budget and treat money
// go over. Nothing blocks. Pictures in shots/shopping-store-*.png.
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
const lineOf = async (label) => { const g = (await send('GET', '/api/kitchen/grocery')).find((x) => x.label.toLowerCase() === label); return g ? (await send('GET', '/api/shopping')).lines.find((l) => l.id === g.id) : null; };

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

for (const label of ['bread', 'chips', 'soap', 'cola']) await send('POST', '/api/kitchen/grocery', { label });
await page.goto(base + '/groceries'); await wait(1500);

// ---------- The trip card before a budget is set ----------
const card = page.locator('[data-trip-money]');
await openMore(); say('with no budget, Set a budget is under More and the trip card is not on the page', (await card.count()) === 0 && await page.locator('[data-trip-money-set]').isVisible());
await page.screenshot({ path: shots + '/shopping-store-1-list-375.png' });
await noSideways('the Groceries page');

// ---------- Budget, treat money and tax ----------
await openMore(); await page.getByRole('button', { name: 'Set a budget' }).click(); await wait(400);
await dialog.locator('[data-budget-input]').fill('20.00');
await dialog.locator('[data-treat-input]').fill('3.00');
await dialog.locator('[data-tax-input]').fill('8.25');
const small0 = await tooSmall([dialog.locator('button'), dialog.locator('input')]);
say('the money sheet has 44px controls: ' + JSON.stringify(small0), small0.length === 0);
await page.screenshot({ path: shots + '/shopping-store-2-budget-375.png' });
await dialog.locator('[data-trip-money-save]').click(); await wait(900);
let shop = await send('GET', '/api/shopping');
say('budget, treat money and tax are kept: ' + JSON.stringify([shop.trip.budget_cents, shop.trip.treat_cents, shop.trip.tax_bp]), shop.trip.budget_cents === 2000 && shop.trip.treat_cents === 300 && shop.trip.tax_bp === 825);
say('the card says what is left: ' + flat(await card.innerText()), /Budget/.test(await card.innerText()) && /Treat money/.test(await card.innerText()) && !(await card.locator('[data-warning]').count()));

// ---------- Treat money can not be more than the budget ----------
const refused = await page.evaluate(async () => (await fetch('/api/shopping/budget', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ treat_cents: 999999 }) })).status);
say('treat money more than the budget is refused with a plain 400', refused === 400);
bad.length = 0;

// ---------- A price tag, read into a price to check ----------
await page.getByRole('button', { name: 'Photo of the price tag for chips' }).click(); await wait(500);
say('the tag sheet says nothing is sent', /here on this device/.test(await dialog.innerText()) && /Nothing is sent/.test(await dialog.innerText()));
await dialog.getByText("Or type the tag's words").click();
await dialog.locator('[data-tag-words]').fill('TASTY CHIPS\n$2.99\n8 OZ\nUNIT PRICE 37.4¢/OZ\nWas $3.49');
await dialog.locator('[data-tag-read]').click(); await wait(400);
say('the price is read for checking: ' + flat(await dialog.locator('[data-tag-says]').innerText()), (await dialog.locator('[data-tag-price]').inputValue()) === '2.99' && /8 oz/.test(await dialog.locator('[data-tag-says]').innerText()) && /37¢ per oz/.test(await dialog.locator('[data-tag-says]').innerText()));
say('the other price on the tag is offered', (await dialog.locator('[data-tag-other]').count()) === 1 && /3\.49/.test(await dialog.locator('[data-tag-other]').innerText()));
const small1 = await tooSmall([dialog.locator('button'), dialog.locator('input:not([type=file]):not([type=checkbox])'), dialog.locator('summary'), dialog.locator('label')]);
say('the tag sheet has 44px controls: ' + JSON.stringify(small1), small1.length === 0);
await page.screenshot({ path: shots + '/shopping-store-3-tag-375.png' });
await dialog.locator('[data-tag-save]').click(); await wait(1200);
let chips = await lineOf('chips');
say('saving it puts chips in the buggy at the price: ' + JSON.stringify([chips.price_cents, chips.size]), chips.price_cents === 299 && chips.size === '8 oz' && (await send('GET', '/api/kitchen/grocery')).find((g) => g.label === 'chips').done);

// ---------- A tag that can not be read ----------
await page.getByRole('button', { name: 'Photo of the price tag for bread' }).click(); await wait(500);
await dialog.getByText("Or type the tag's words").click();
await dialog.locator('[data-tag-words]').fill('FRESH BAKED\nwhole grain');
await dialog.locator('[data-tag-read]').click(); await wait(400);
say('a failed read says so plainly: ' + flat(await dialog.locator('[data-tag-error]').innerText()), /Couldn't find a price/.test(await dialog.locator('[data-tag-error]').innerText()));
await dialog.locator('[data-tag-price]').fill('4.00');
await page.screenshot({ path: shots + '/shopping-store-4-tag-failed-375.png' });
await dialog.locator('[data-tag-save]').click(); await wait(1200);
say('and the price can be typed', (await lineOf('bread')).price_cents === 400);

// ---------- The other two the usual way: type a price, check it off ----------
await page.getByLabel('Price of soap').first().fill('10.00');
await page.getByLabel('Got soap').click(); await wait(900);
await page.getByLabel('Price of cola').first().fill('5.00');
await page.getByLabel('Got cola').click(); await wait(900);
say('typed prices still work', (await lineOf('soap')).price_cents === 1000 && (await lineOf('cola')).price_cents === 500);

// ---------- Marking taxable and treat ----------
shop = await send('GET', '/api/shopping');
say('nothing is taxed by default: tax is ' + shop.trip.tax_cents, shop.trip.tax_cents === 0 && shop.trip.total_cents === 2199);
const mark = (food, key) => page.locator(`[data-got="${food}"] [data-mark="${key}"]`);
await mark('chips', 'taxable').click(); await wait(500);
await mark('chips', 'treat').click(); await wait(500);
await mark('soap', 'taxable').click(); await wait(500);
await mark('cola', 'treat').click(); await wait(500);
say('a marked button shows it is on', (await mark('chips', 'taxable').getAttribute('aria-pressed')) === 'true' && (await mark('bread', 'taxable').getAttribute('aria-pressed')) === 'false');
shop = await send('GET', '/api/shopping');
say('tax is only on the taxable lines: ' + JSON.stringify([shop.trip.taxable_cents, shop.trip.tax_cents, shop.trip.total_cents]), shop.trip.taxable_cents === 1299 && shop.trip.tax_cents === 107 && shop.trip.total_cents === 2306);
say('treat lines count against treat money: ' + shop.trip.treat_spent_cents, shop.trip.treat_spent_cents === 824);

// ---------- Over budget and over treat money: calm warnings, nothing blocked ----------
await page.reload(); await wait(1500);
const warn = page.locator('[data-trip-money] [data-warning]');
const warnings = flat(await warn.allInnerTexts().then((t) => t.join(' | ')));
say('both warnings are shown, calmly: ' + warnings, /3\.06 over the trip budget/.test(warnings) && /5\.24 over the treat money/.test(warnings));
say('the left line says over by', /Over by \$3\.06/.test(flat(await card.innerText())));
await card.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/shopping-store-5-over-375.png' });
await page.locator('[data-got="chips"]').scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/shopping-store-6-marks-375.png' });
const small2 = await tooSmall([page.locator('[data-got] button'), card.locator('button')]);
say('the marks and card buttons are 44px tall: ' + JSON.stringify(small2), small2.length === 0);
await noSideways('the Groceries page with the budget over');
await page.evaluate(() => document.documentElement.classList.add('dark'));
await card.scrollIntoViewIfNeeded();
await page.screenshot({ path: shots + '/shopping-store-7-over-dark-375.png' });
await page.evaluate(() => document.documentElement.classList.remove('dark'));
say('the buggy still lets more in while over (nothing is blocked)', (await send('POST', '/api/kitchen/grocery', { label: 'candy' })) !== null);

// ---------- The marks stick to the food for next time ----------
await send('POST', '/api/kitchen/grocery', { label: 'chips' });
await page.goto(base + '/groceries'); await wait(1500);
const next = await lineOf('chips');
say('chips on the list again are still taxable and a treat', next.taxable && next.treat);
say('the list shows it', /taxable/.test(await page.locator('main').innerText()) && /treat/.test(await page.locator('main').innerText()));

// ---------- Done at the store clears the trip's budget ----------
await send('POST', '/api/shopping/trip', { store: 'Aldi', from: null, total_cents: 2306 });
shop = await send('GET', '/api/shopping');
say('the budget was for the trip: it is gone after Done, the tax rate stays', shop.trip.budget_cents === null && shop.trip.treat_cents === null && shop.trip.tax_bp === 825);

say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();
/** Now-and-then tools sit behind More: open it (once) before using one. */
async function openMore(p = page) {
  const more = p.getByRole('button', { name: 'More', exact: true });
  if ((await more.count()) && (await more.first().getAttribute('aria-expanded')) === 'false') { await more.first().click(); await p.waitForTimeout(250); }
}
