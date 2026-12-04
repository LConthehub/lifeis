// The after-trip card: done at a store, a card at the top of Home lists what was got with a use-by day to fill in (a suggested
// one for bananas), what is still on the list, and the receipt against the list's prices. Saving a day puts it on the pantry
// too; the card stays until Done. Pictures at phone width, light.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 500) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 900 }, colorScheme: 'light' });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 700) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const text = async (selector) => (await page.locator(selector).first().innerText()).replace(/\s+/g, ' ');
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const shoot = (name) => page.screenshot({ path: `${shots}/after-trip-${name}-375.png`, fullPage: true });
const short = (inside) => page.evaluate((sel) => [...document.querySelectorAll(sel)].flatMap((box) => [...box.querySelectorAll('button, input')])
  .filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height < 43.5)
  .map((e) => `${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}`), inside);

const pad = (n) => String(n).padStart(2, '0');
const at = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = new Date();
const inDays = (n) => at(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

check('no card on Home before a trip', (await page.locator('[data-card="after-trip"]').count()) === 0);

// ---- a list, two things got at Aldi, one left ----
await send('POST', '/api/money/categories', { name: 'Groceries', monthly_cents: 40000 });
await send('PUT', '/api/shopping/settings', { store: 'Aldi' });
for (const label of ['bananas', 'ground beef', 'yogurt']) await send('POST', '/api/kitchen/grocery', { label });
await page.goto(base + '/groceries'); await wait(1200);
await page.getByLabel('Price of bananas').fill('1.99');
await page.getByLabel('Got bananas').click(); await wait(900);
await page.getByLabel('Price of ground beef').fill('24.99');
await page.getByLabel('Got ground beef').click(); await wait(900);
await page.locator('[data-done-at="Aldi"]').click(); await wait(1000);
await page.getByRole('dialog').getByLabel('Receipt total').fill('28.00');
await page.locator('[data-trip-save]').click(); await wait(1200);
check('done at Aldi says use-by days can be added on Home', /Add use-by days on Home/.test(await page.locator('main').innerText()), await page.locator('main').innerText());

// ---- the card on Home ----
await page.goto(base + '/'); await wait(1500);
const card = '[data-card="after-trip"]';
check('the card shows at the top of Home', await page.locator(card).isVisible() && /After your trip to Aldi/.test(await text(card)), await text('main'));
const top = await page.evaluate(() => { const c = document.querySelector('[data-card="after-trip"]'); const others = [...document.querySelectorAll('main section')].filter((s) => s !== c); return others.every((s) => s.getBoundingClientRect().top >= c.getBoundingClientRect().top); });
check('no other card sits above it', top);
check('it lists what was got, with prices', /bananas · \$1\.99/.test(await text(card)) && /ground beef · \$24\.99/.test(await text(card)), await text(card));
check('bananas get a suggested day, ground beef does not', (await page.getByLabel('Use by, bananas').inputValue()) === inDays(5) && (await page.getByLabel('Use by, ground beef').inputValue()) === '', await text(card));
check('the trip review: got 2 of 3, yogurt still on the list, receipt against the list prices, the budget', /Got 2 of 3 things on the list/.test(await text(card)) && /Still on the list: yogurt/.test(await text(card))
  && /Receipt \$28\.00\. That's \$1\.02 more than the list's prices/.test(await text(card)) && /Groceries: \$372\.00 left of \$400\.00 this month/.test(await text(card)), await text(card));
check('nothing sideways at 375 wide', !(await sideways()));
check('buttons and date boxes are 44px or taller', (await short(card)).length === 0, (await short(card)).join(', '));
await shoot('card');

// ---- saving days: on the card and in the pantry ----
await page.getByLabel('Use by, ground beef').fill(inDays(3));
await page.locator('[data-save-dates]').click(); await wait(1000);
const pantry = await send('GET', '/api/kitchen/pantry');
const dayOf = (name) => pantry.items.find((p) => p.name.toLowerCase() === name)?.expires_on;
check('saved days show as saved and went on the pantry', /Saved\./.test(await text(card)) && dayOf('ground beef') === inDays(3) && dayOf('bananas') === inDays(5), JSON.stringify(pantry.items.map((p) => [p.name, p.expires_on])));
await page.reload(); await wait(1500);
check('the card stays after a reload, with the days kept', await page.locator(card).isVisible() && (await page.getByLabel('Use by, ground beef').inputValue()) === inDays(3) && (await page.locator('[data-suggested]').count()) === 0);
await shoot('saved');

// ---- Done puts it away ----
await page.locator('[data-close-card]').click(); await wait(1000);
check('Done puts the card away', (await page.locator(card).count()) === 0);
await page.reload(); await wait(1500);
check('and it stays away', (await page.locator(card).count()) === 0);

check('no errors from the server or the page', bad.length === 0, bad.join('; '));
await browser.close();
