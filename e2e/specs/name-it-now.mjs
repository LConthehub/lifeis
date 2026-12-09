// A vague name ("Green box") asks: name it now, or save and rename later. Saved-for-later things carry "Needs a name".
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base] = process.argv.slice(2);
const PASS = 'trial-only-password-8031';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
await page.goto(base + '/'); await page.waitForTimeout(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
const first = page.getByRole('dialog');
if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(1500); }

const setup = await page.evaluate(async () => {
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  await post('/api/things/kinds', { name: 'Household', icon: '🏠' });
  const places = await post('/api/things/places', { name: 'Garage' });
  return { garage: places.find((p) => p.name === 'Garage').id };
});

await page.goto(`${base}/things/places/${setup.garage}/fill`); await page.waitForTimeout(1500);
const typed = page.getByLabel('Something with no barcode');
await typed.fill('Hammer'); await typed.press('Enter'); await page.waitForTimeout(800);
check('a clear name is saved with no question', await page.locator('[data-name-now]').count() === 0 && (await page.getByRole('list').last().innerText()).includes('Hammer'));
await typed.fill('Green box'); await typed.press('Enter'); await page.waitForTimeout(600);
const choice = page.locator('[data-name-now]');
check('a vague name asks before saving', await choice.count() === 1 && await choice.getByRole('button', { name: 'Name it now' }).isVisible() && await choice.getByRole('button', { name: 'Save, rename later' }).isVisible());
const items1 = await page.evaluate(() => fetch('/api/things/items').then((r) => r.json()));
check('nothing was saved yet', !items1.some((i) => i.name === 'Green box'));
const small = await choice.getByRole('button').evaluateAll((bs) => bs.every((b) => b.getBoundingClientRect().height >= 44));
check('both choices are at least 44px tall', small);
await choice.getByRole('button', { name: 'Name it now' }).click(); await page.waitForTimeout(300);
check('Name it now goes back to the name', (await typed.inputValue()) === 'Green box' && await page.locator('[data-name-now]').count() === 0);
await typed.press('Enter'); await page.waitForTimeout(400);
await page.locator('[data-name-now]').getByRole('button', { name: 'Save, rename later' }).click(); await page.waitForTimeout(1000);
const items2 = await page.evaluate(() => fetch('/api/things/items').then((r) => r.json()));
check('Save, rename later keeps it flagged', items2.find((i) => i.name === 'Green box')?.needs_name === true);

// A photo-named thing is flagged too; and a scan into the pantry.
await page.evaluate(() => fetch('/api/kitchen/pantry/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: '5012345678903', name: 'Unlabeled cans', needs_name: true }) }));

await page.goto(`${base}/things`); await page.waitForTimeout(1200);
const chip = page.getByRole('button', { name: /^Needs a name/ });
check('Things has a "Needs a name" chip with a count', await chip.count() === 1 && /1/.test(await chip.innerText()));
await chip.click(); await page.waitForTimeout(400);
const body = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
check('the chip shows only what needs a name', body.includes('Green box') && !body.includes('Hammer'), body.slice(0, 200));

await page.goto(`${base}/pantry`); await page.waitForTimeout(1200);
const pchip = page.getByRole('button', { name: /^Needs a name/ });
check('the pantry has the chip too', await pchip.count() === 1);
check('the pantry row says it needs a name', await page.locator('[data-needs-name]').count() === 1);
await pchip.click(); await page.waitForTimeout(300);
await page.getByText('Unlabeled cans').first().click(); await page.waitForTimeout(500);
await page.getByRole('button', { name: /Edit/ }).first().click(); await page.waitForTimeout(500);
const nameBox = page.getByLabel('Name *');
await nameBox.fill('Chickpeas');
await page.getByRole('button', { name: /^Save/ }).first().click(); await page.waitForTimeout(1000);
const pantry = await page.evaluate(() => fetch('/api/kitchen/pantry').then((r) => r.json()));
const row = pantry.items.find((i) => i.name === 'Chickpeas');
check('naming a pantry food clears the flag', Boolean(row) && row.needs_name === false && !pantry.items.some((i) => i.name === 'Unlabeled cans'));
check('no sideways scroll on the pantry', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await browser.close();
