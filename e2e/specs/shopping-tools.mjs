// In the store, at phone width (375px): the trip budget bar that fills as things go in the buggy (tax included, treat money
// inside it, the month's food budget beside it), the plain note when a treat goes in after the treat money is used up (it still
// goes in), and the price tag button on the page: a tag for something on the list or something new, and one sold by the pound
// (the price per pound is kept, the weight is typed). Pictures in shots/shopping-tools-*.png.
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
  for (const loc of locators) for (const el of await loc.all()) { if (await el.isVisible()) { const box = await el.boundingBox(); if (box && box.height < 43.5) small.push(((await el.innerText().catch(() => '')).slice(0, 30) || (await el.getAttribute('aria-label')) || (await el.getAttribute('data-tag-item') !== null ? 'item' : 'control')) + ' ' + Math.round(box.height)); } }
  return small;
};
const noSideways = async (what) => say(what + ' fits 375px with no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
const lineOf = async (label) => { const g = (await send('GET', '/api/kitchen/grocery')).find((x) => x.label.toLowerCase() === label); return g ? (await send('GET', '/api/shopping')).lines.find((l) => l.id === g.id) : null; };

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

for (const label of ['bread', 'chips', 'candy', 'soap']) await send('POST', '/api/kitchen/grocery', { label });
await send('POST', '/api/money/categories', { name: 'Groceries', monthly_cents: 50000 });
await send('PUT', '/api/shopping/settings', { tax_bp: 825 });
await send('PUT', '/api/shopping/budget', { budget_cents: 2000, treat_cents: 300 });
await page.goto(base + '/groceries'); await wait(1500);

// ---------- The bar fills as things go in the buggy ----------
const bar = page.locator('[data-budget-bar]');
say('the bar is on the page with the budget set', (await bar.count()) === 1 && /20\.00 left of \$20\.00/.test(await page.locator('[data-budget-line]').innerText()));
await page.getByLabel('Price of bread').first().fill('4.00');
await page.getByLabel('Got bread').click(); await wait(900);
say('bread in the buggy moves the bar: ' + flat(await page.locator('[data-budget-line]').innerText()), (await bar.getAttribute('aria-valuenow')) === '400' && /16\.00 left of \$20\.00/.test(await page.locator('[data-budget-line]').innerText()));
say('the month\'s food budget is beside it: ' + flat(await page.locator('[data-month-food]').innerText()), /left of \$500\.00/.test(await page.locator('[data-month-food]').innerText()));
await send('PUT', '/api/shopping/marks/' + (await send('GET', '/api/kitchen/grocery')).find((g) => g.label === 'soap').id, { taxable: true });
await page.getByLabel('Price of soap').first().fill('10.00');
await page.getByLabel('Got soap').click(); await wait(900);
const t = (await send('GET', '/api/shopping')).trip;
say('the bar counts the tax on the taxable item: ' + JSON.stringify([t.tax_cents, t.total_cents]), t.tax_cents === 83 && t.total_cents === 1483 && (await bar.getAttribute('aria-valuenow')) === '1483' && /counting \$0\.83 tax/.test(await page.locator('[data-budget-line]').innerText()));
await page.screenshot({ path: shots + '/shopping-tools-1-bar-375.png' });
await noSideways('the Groceries page with the bar');

// ---------- Treat money used up: said plainly, still allowed ----------
await page.getByLabel('Price of chips').first().fill('3.00');
await page.getByLabel('Got chips').click(); await wait(900);
await page.locator('[data-got="chips"] [data-mark="treat"]').click(); await wait(600);
say('a treat that uses up the treat money says so: ' + flat(await page.locator('[data-treat-say]').innerText()), /uses up the treat money/.test(await page.locator('[data-treat-say]').innerText()));
await page.getByLabel('Price of candy').first().fill('2.00');
await page.getByLabel('Got candy').click(); await wait(900);
await page.locator('[data-got="candy"] [data-mark="treat"]').click(); await wait(600);
const said = flat(await page.locator('[data-treat-say]').innerText());
say('the next treat says the money is used up, and goes in anyway: ' + said, /Treat money is used up\. Candy goes in anyway/.test(said) && (await send('GET', '/api/kitchen/grocery')).find((g) => g.label === 'candy').done);
await page.screenshot({ path: shots + '/shopping-tools-2-treat-375.png' });
say('the treat note does not fit more than the bar (fits 375px)', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

// ---------- The price tag button: something not on the list, sold by the pound ----------
await page.locator('[data-tag-new]').click(); await wait(500);
await dialog.getByText("Or type the tag's words").click();
await dialog.locator('[data-tag-words]').fill('RED APPLES\n$2.99/LB');
await dialog.locator('[data-tag-read]').click(); await wait(400);
say('a tag sold by the pound asks for the weight: ' + flat(await dialog.locator('[data-tag-says]').innerText()), /2\.99 a pound/.test(await dialog.locator('[data-tag-says]').innerText()) && (await dialog.locator('[data-tag-by-pound]').isChecked()) && (await dialog.locator('[data-tag-per-lb]').inputValue()) === '2.99');
await dialog.locator('[data-tag-item]').fill('apples');
await dialog.locator('[data-tag-weight]').fill('1.5'); await wait(300);
say('the weight gives the price: ' + flat(await dialog.locator('[data-tag-total]').innerText()), /1\.5 lb comes to \$4\.49/.test(await dialog.locator('[data-tag-total]').innerText()));
say('the budget is shown first: ' + flat(await dialog.locator('[data-tag-budget]').innerText()), /over the trip budget|left of the trip budget/.test(await dialog.locator('[data-tag-budget]').innerText()));
const small = await tooSmall([dialog.locator('button'), dialog.locator('input:not([type=file]):not([type=checkbox])'), dialog.locator('summary'), dialog.locator('label')]);
say('the tag sheet has 44px controls: ' + JSON.stringify(small), small.length === 0);
await page.screenshot({ path: shots + '/shopping-tools-3-tag-pound-375.png' });
await dialog.locator('[data-tag-save]').click(); await wait(1500);
const apples = await lineOf('apples');
say('apples were added and checked off at the weight\'s price, with the price per pound kept: ' + JSON.stringify([apples?.price_cents, apples?.per_lb_cents, apples?.size]),
  apples && apples.price_cents === 449 && apples.per_lb_cents === 299 && (await send('GET', '/api/kitchen/grocery')).find((g) => g.label === 'apples').done);

// ---------- A tag for something already on the list ----------
await send('POST', '/api/kitchen/grocery', { label: 'rice' });
await page.goto(base + '/groceries'); await wait(1500);
await page.locator('[data-tag-new]').click(); await wait(500);
await dialog.getByText("Or type the tag's words").click();
await dialog.locator('[data-tag-words]').fill('LONG GRAIN RICE\n$1.79\n32 OZ');
await dialog.locator('[data-tag-read]').click(); await wait(400);
say('the item on the list is picked from the tag\'s words', (await dialog.locator('[data-tag-item]').inputValue()) === 'rice');
await dialog.locator('[data-tag-save]').click(); await wait(1500);
const rice = await lineOf('rice');
say('rice was checked off at the price, not added twice: ' + JSON.stringify([rice?.price_cents, (await send('GET', '/api/kitchen/grocery')).filter((g) => g.label === 'rice').length]), rice.price_cents === 179 && (await send('GET', '/api/kitchen/grocery')).filter((g) => g.label === 'rice').length === 1);
await noSideways('the Groceries page after the tags');
const small2 = await tooSmall([page.locator('[data-tag-new]'), page.locator('[data-got] button')]);
say('the page buttons are 44px tall: ' + JSON.stringify(small2), small2.length === 0);

say('nothing went wrong behind the pages' + (bad.length ? ': ' + bad.join(' | ') : ''), bad.length === 0);
await browser.close();
/** Now-and-then tools sit behind More: open it (once) before using one. */
