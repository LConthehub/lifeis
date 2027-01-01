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

// A receipt, put in: food to the fridge, supplies to another closet, and a line already put away skipped.
await make('Bathroom closet');
const bread = (await api('POST', '/api/kitchen/grocery', { label: 'Bread' })).find((g) => /bread/i.test(g.label));
await api('POST', `/api/kitchen/grocery/${bread.id}/tick`, { done: true, put_away: true });
const breadBefore = JSON.stringify((await api('GET', '/api/kitchen/pantry?look=1')).items.filter((i) => /bread/i.test(i.name)).map((i) => [i.quantity, i.batches.length]));
await page.goto(base + `/things/places/${fridge.id}/in-out?mode=in`); await page.waitForTimeout(800);
await page.getByRole('button', { name: 'Scan a receipt' }).click();
await page.getByRole('button', { name: 'Paste the receipt words instead' }).click();
await page.getByLabel('The receipt words').fill(['KROGER', 'MILK 2% GAL 3.99', 'BREAD WHEAT 2.49', 'DISH SOAP 3.29', 'BANANAS 1.19', 'PAPER TOWELS 8.99', 'SUBTOTAL 19.95', 'TAX 0.00', 'TOTAL 19.95'].join('\n'));
await page.getByRole('button', { name: 'Read it' }).click(); await page.waitForTimeout(1500);
check('the receipt lines come up', await page.getByText('DISH SOAP').isVisible().catch(() => false) || await page.getByText(/dish soap/i).first().isVisible());
check('bread is skipped as already put away', await page.locator('[data-receipt-line]', { hasText: /bread/i }).getByText('Skipped: Already put away').isVisible());
check('soap is a supply', await page.locator('[data-receipt-line]', { hasText: /soap/i }).getByText(/Supply/).isVisible());
await page.setViewportSize({ width: 393, height: 1000 });
await page.screenshot({ path: `${shots}/in-out-receipt.png` });
// Soap and paper towels together to the bathroom closet.
await page.getByLabel(/Choose .*soap/i).check();
await page.getByLabel(/Choose .*paper towels/i).check();
await page.getByRole('button', { name: 'Another place…' }).click();
await page.getByRole('combobox').last().fill('Bathroom closet'); await page.waitForTimeout(300);
await page.getByRole('option', { name: /Bathroom closet/ }).first().click();
await page.getByRole('button', { name: 'Send them here' }).click(); await page.waitForTimeout(400);
check('both lines now say Bathroom closet', (await page.locator('[data-receipt-line]', { hasText: /Bathroom closet/ }).count()) === 2);
// Paper towels go in the fridge instead (for the count-down check below).
await page.getByLabel(/Choose .*paper towels/i).check();
await page.getByRole('button', { name: /^In Fridge$/ }).click(); await page.waitForTimeout(300);
await page.screenshot({ path: `${shots}/in-out-receipt-places.png` });
await page.getByRole('button', { name: /Put \d+ lines in/ }).click(); await page.waitForTimeout(1500);
check('the receipt summary shows', await page.getByText(/lines went in/).isVisible());
pantry = await api('GET', '/api/kitchen/pantry?look=1');
check('bananas are in the pantry with no place', pantry.items.find((i) => /banana/i.test(i.name))?.batches[0]?.place === null);
check('bread was not added twice', JSON.stringify(pantry.items.filter((i) => /bread/i.test(i.name)).map((i) => [i.quantity, i.batches.length])) === breadBefore, breadBefore);
const supplyList = await api('GET', '/api/things/items');
check('soap is a supply in the bathroom closet', supplyList.some((i) => /soap/i.test(i.name) && i.place === 'Bathroom closet' && i.kind === 'Household supplies'));
await page.screenshot({ path: `${shots}/in-out-receipt-done.png` });
await page.setViewportSize({ width: 393, height: 852 });
// Taking out lists the supply, and running out offers the grocery list.
await page.getByRole('button', { name: 'Taking out' }).click(); await page.waitForTimeout(500);
check('taking out lists paper towels as a supply', await page.getByText(/Supply/).first().isVisible());
await page.getByRole('button', { name: /Paper towels/i }).click();
await page.getByRole('button', { name: /Take it out|Take all/ }).click(); await page.waitForTimeout(800);
check('paper towels running out offers groceries', await page.getByRole('button', { name: /Add .*aper towels to the grocery list/i }).isVisible());
await page.screenshot({ path: `${shots}/in-out-supply-out.png` });
// Undo the whole receipt.
await page.getByRole('button', { name: 'Undo the receipt' }).click(); await page.waitForTimeout(1200);
pantry = await api('GET', '/api/kitchen/pantry?look=1');
const after = await api('GET', '/api/things/items');
check('undo takes the bananas and the soap back', !(pantry.items.find((i) => /banana/i.test(i.name))?.quantity > 0 ) && !after.some((i) => /dish soap/i.test(i.name)));

// A bathroom closet sticker also opens in and out; a typed supply is kept there.
const closet = (await api('GET', '/api/things/places')).find((p) => p.name === 'Bathroom closet');
const closetCode = (await api('GET', '/api/things/places/stickers')).find((st) => st.id === closet.id).code;
await page.goto(base + `/p/${closetCode}`); await page.waitForTimeout(1200);
check('a closet sticker lands on in and out too', page.url().includes(`/in-out`), page.url());
await page.getByRole('button', { name: 'Putting in' }).click();
await page.getByRole('button', { name: 'Supply', exact: true }).click();
await page.getByLabel('What are you putting in?').fill('Batteries'); await page.getByLabel('How much').fill('8');
await page.getByRole('button', { name: /Put it in Bathroom closet/ }).click(); await page.waitForTimeout(800);
check('batteries are kept in the closet', (await api('GET', '/api/things/items')).some((i) => /batteries/i.test(i.name) && i.place === 'Bathroom closet' && i.quantity === 8));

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
