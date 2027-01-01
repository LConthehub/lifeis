// Scanning a fridge's sticker: Putting in and Taking out, with a spot (shelf) picked once.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8031';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true })).newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
await page.goto(base + '/'); await page.waitForTimeout(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
const dialog = page.getByRole('dialog');
if (await dialog.isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(1500); }

const api = (method, url, body) => page.evaluate(async ([m, u, b]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return r.status === 204 ? null : r.json(); }, [method, url, body]);
// Making a place answers with the whole list of places.
const make = async (name, parent_id) => (await api('POST', '/api/things/places', { name, ...(parent_id ? { parent_id } : {}) })).find((p) => p.name === name);
const kitchen = await make('Kitchen');
const fridge = await make('Fridge', kitchen.id);
await make('Top shelf', fridge.id);
await make('Door', fridge.id);
await api('POST', '/api/kitchen/pantry/put-in', { name: 'Eggs', quantity: 6, unit: 'jar', place_id: fridge.id });
const stickers = await api('GET', '/api/things/places/stickers');
if (!stickers.some((s) => s.id === fridge.id)) throw new Error('no sticker: ' + JSON.stringify([fridge, kitchen, stickers]).slice(0, 400));
const code = stickers.find((s) => s.id === fridge.id).code;

// The sticker opens the fridge's own page, with two big choices.
await page.goto(base + `/p/${code}`); await page.waitForTimeout(1500);
check('the sticker lands on in and out', page.url().includes(`/things/places/${fridge.id}/in-out`), page.url());
check('Putting in and Taking out are there', await page.getByRole('button', { name: 'Putting in' }).isVisible() && await page.getByRole('button', { name: 'Taking out' }).isVisible());
await page.screenshot({ path: `${shots}/in-out-landing.png` });

// Putting in, on the Top shelf.
await page.getByRole('button', { name: 'Putting in' }).click(); await page.waitForTimeout(500);
await page.getByRole('button', { name: 'Top shelf' }).click();
await page.getByLabel('What are you putting in?').fill('Milk');
await page.getByLabel('How much').fill('2'); await page.getByLabel('Unit').fill('gallon');
await page.screenshot({ path: `${shots}/in-out-putting-in.png` });
await page.getByRole('button', { name: /Put it in Top shelf/ }).click(); await page.waitForTimeout(800);
check('it says where the milk went', await page.getByText('Milk is in Top shelf').isVisible());
let pantry = await api('GET', '/api/kitchen/pantry?look=1');
const milk = pantry.items.find((i) => i.name.toLowerCase() === 'milk');
check('the milk is kept on the Top shelf', milk?.batches[0]?.place === 'Kitchen › Fridge › Top shelf', milk?.batches[0]?.place);

// A new spot made right here.
await page.getByRole('button', { name: /Add a spot inside/ }).click();
await page.getByLabel('The new spot').fill('Drawer');
await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.waitForTimeout(800);
check('the new spot is picked', await page.getByRole('button', { name: 'Drawer', pressed: true }).isVisible());

// The spot stays picked after leaving and coming back.
await page.goto(base + `/things/places/${fridge.id}/in-out?mode=in`); await page.waitForTimeout(800);
check('the pick is kept', await page.getByRole('button', { name: 'Drawer', pressed: true }).isVisible());

// Taking out: everything in the fridge, with its spot.
await page.getByRole('button', { name: 'Taking out' }).click(); await page.waitForTimeout(500);
await page.getByRole('button', { name: /Anywhere in Fridge/ }).click();
check('taking out lists both foods with spots', await page.getByText('Eggs').isVisible() && await page.getByText('Milk').isVisible() && await page.getByText('Top shelf').first().isVisible());
await page.screenshot({ path: `${shots}/in-out-taking-out.png` });
await page.getByRole('button', { name: /Milk/ }).click();
await page.getByLabel('How much to take').fill('1');
await page.getByRole('button', { name: 'Take some' }).click(); await page.waitForTimeout(800);
pantry = await api('GET', '/api/kitchen/pantry?look=1');
check('one of two gallons came out', pantry.items.find((i) => i.name.toLowerCase() === 'milk').quantity === 1);
await page.getByRole('button', { name: /Milk/ }).click();
await page.getByRole('button', { name: /Take it out|Take all/ }).click(); await page.waitForTimeout(800);
check('running out offers the grocery list', await page.getByRole('button', { name: 'Add Milk to the grocery list' }).isVisible());
await page.screenshot({ path: `${shots}/in-out-ran-out.png` });
await page.getByRole('button', { name: 'Add Milk to the grocery list' }).click(); await page.waitForTimeout(800);
const grocery = await api('GET', '/api/kitchen/grocery');
check('milk is on the grocery list', JSON.stringify(grocery).toLowerCase().includes('milk'));

// A place that is not food still opens its own page.
const shelf = await make('Bookcase');
const all = await api('GET', '/api/things/places/stickers');
await page.goto(base + `/p/${all.find((s) => s.id === shelf.id).code}`); await page.waitForTimeout(1200);
check('a bookcase opens its own page', page.url().endsWith(`/things/places/${shelf.id}`), page.url());
// No sideways scroll on a phone.
await page.goto(base + `/things/places/${fridge.id}/in-out?mode=out`); await page.waitForTimeout(800);
check('fits 375px wide', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

await browser.close();
console.log(results.join('\n'));
if (results.some((r) => r.startsWith('FAIL'))) process.exit(1);
