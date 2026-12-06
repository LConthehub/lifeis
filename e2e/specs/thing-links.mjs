// A charger linked to the thing it powers: linking from the charger, finding it from the phone, linking from the other side, taking a link away.
// At phone width.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8041';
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

const ids = await page.evaluate(async () => {
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const gadgets = (await post('/api/things/kinds', { name: 'Gadgets', icon: '📱' }))[0];
  const charger = (await post('/api/things/items', { kind_id: gadgets.id, name: 'Wall charger' })).id;
  const phone = (await post('/api/things/items', { kind_id: gadgets.id, name: 'Phone' })).id;
  await post('/api/things/items', { kind_id: gadgets.id, name: 'Tablet' });
  return { charger, phone };
});
const noSideways = async (what) => check(`${what} fits 375px wide with no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ');
const dialog = () => page.getByRole('dialog');
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/thing-links-${name}.png` }); };

// From the charger: Powers, with the picker.
await page.goto(`${base}/things/${ids.charger}`); await page.waitForTimeout(1200);
const card = () => page.locator('[data-links]');
check('a charger shows Powers with a button to link a thing', await page.locator('[data-links-part=powers]').getByRole('button', { name: '+ Link a thing' }).isVisible());
await page.getByRole('button', { name: '+ Link a thing' }).click(); await page.waitForTimeout(700);
check('the picker lists the other things and not the charger itself', await dialog().locator('[data-link-pick]').count() === 2 && !(await text(dialog().locator('[data-link-results]'))).includes('Wall charger'));
await noSideways('the link picker');
const tall = await dialog().locator('[data-link-pick]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
check('each choice in the picker is at least 44px tall', tall.length === 2 && tall.every((h) => h >= 44), tall.join(','));
await shot('picker');
await dialog().getByLabel('Search your things').fill('pho'); await page.waitForTimeout(700);
check('searching narrows the picker', await dialog().locator('[data-link-pick]').count() === 1);
await dialog().locator('[data-link-pick]').first().click(); await page.waitForTimeout(900);
check('the phone is now listed under Powers, as a link to it', (await text(page.locator('[data-links-part=powers]'))).includes('Phone') && await page.locator('[data-links-part=powers] a[href$="/things/' + ids.phone + '"]').count() === 1);
await noSideways('the charger page with a link');
await shot('charger');

// From the phone: Charged by, a link back to the charger.
await page.locator('[data-links-part=powers] a').first().click(); await page.waitForTimeout(1200);
check('following the link opens the phone', page.url().endsWith(`/things/${ids.phone}`));
check('the phone shows Wall charger under Charged by', (await text(page.locator('[data-links-part=charged_by]'))).includes('Wall charger'));
check('the phone page offers + Link a charger', await page.getByRole('button', { name: '+ Link a charger' }).isVisible());
await shot('phone');

// Link a second charger from the phone side (the tablet powers nothing yet; use it as a stand-in cable).
await page.getByRole('button', { name: '+ Link a charger' }).click(); await page.waitForTimeout(700);
check('the picker leaves out what is already linked', !(await text(dialog().locator('[data-link-results]'))).includes('Wall charger'));
await dialog().locator('[data-link-pick]', { hasText: 'Tablet' }).click(); await page.waitForTimeout(900);
const both = await text(page.locator('[data-links-part=charged_by]'));
check('both are listed under Charged by', both.includes('Wall charger') && both.includes('Tablet'), both);

// Take a link away from the phone's side, then check the charger no longer lists it.
await page.goto(`${base}/things/${ids.phone}`); await page.waitForTimeout(1000);
await page.getByRole('button', { name: 'Remove the link to Tablet' }).click(); await page.waitForTimeout(800);
check('removing a link takes just that one away', !(await text(page.locator('[data-links-part=charged_by]'))).includes('Tablet') && (await text(page.locator('[data-links-part=charged_by]'))).includes('Wall charger'));
await page.getByRole('button', { name: 'Remove the link to Wall charger' }).click(); await page.waitForTimeout(800);
await page.goto(`${base}/things/${ids.charger}`); await page.waitForTimeout(1000);
check('the charger no longer lists the phone, and both things are still kept', !(await text(page.locator('[data-links-part=powers]'))).includes('Phone') && (await page.evaluate(() => fetch('/api/things/items').then((r) => r.json())).then((l) => l.length)) === 3);
await browser.close();
