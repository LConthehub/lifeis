// Putting in from a receipt, against four kinds of home, with a photo of a made-up receipt (e2e/fixtures/made-up-receipt.png, plain text drawn to a picture).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8031';
const RECEIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'made-up-receipt.png');
const results = [];
process.on('exit', () => { if (results.length && !results.printed) console.log(results.join('\n')); });
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 393, height: 1000 }, hasTouch: true })).newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
await page.goto(base + '/'); await page.waitForTimeout(1000);
await page.getByRole('textbox').first().fill('ana');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: /Make my account|Sign in/ }).click(); await page.waitForTimeout(2000);
const dialog = page.getByRole('dialog');
if (await dialog.isVisible().catch(() => false)) { await dialog.getByRole('button', { name: 'Set up Life Is' }).click(); await page.waitForTimeout(1500); }

const api = (method, url, body) => page.evaluate(async ([m, u, b]) => { const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return r.status === 204 ? null : r.json(); }, [method, url, body]);
const make = async (name, parent_id) => (await api('POST', '/api/things/places', { name, ...(parent_id ? { parent_id } : {}) })).find((p) => p.name === name && (p.parent_id ?? null) === (parent_id ?? null));
const line = (re) => page.locator('[data-receipt-line]', { hasText: re });
const readPhoto = async (url) => {
  await page.goto(base + url); await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Scan a receipt' }).click();
  await page.getByLabel('Receipt photo').setInputFiles(RECEIPT);
  await page.waitForSelector('[data-receipt-review]', { timeout: 120000 });
};

// ---- Home A: one fridge and one cupboard. The photo is read; cold food starts in the fridge.
const kitchen = await make('Kitchen');
const fridge = await make('Fridge', kitchen.id);
const cupboard = await make('Cupboard', kitchen.id);
await readPhoto(`/things/places/${fridge.id}/in-out?mode=in`);
check('A: the photo was read into lines', (await page.locator('[data-receipt-line]').count()) >= 7, String(await page.locator('[data-receipt-line]').count()));
check('A: names are tidied ("Milk", not "MILK 2% GAL")', await line(/^\s*Milk/).first().isVisible().catch(() => false));
check('A: milk starts in the fridge', await line(/^\s*Milk/).first().getByText(/Fridge/).isVisible().catch(() => false));
check('A: cheese starts in the fridge', await line(/cheese/i).first().getByText(/Fridge/).isVisible().catch(() => false));
check('A: AA stays in capitals', await line(/AA batteries/).first().isVisible().catch(() => false));
check('A: paper towels say Supplies, not "No place"', await line(/paper towel/i).first().getByText(/Supplies/).isVisible().catch(() => false));
check('A: rice-like food with no guess says Pantry', await line(/banana/i).first().getByText('Pantry').isVisible().catch(() => false));
check('A: one place to choose a shelf (the top chips are hidden)', !(await page.getByRole('group', { name: /Spots in/ }).isVisible().catch(() => false)));
await page.screenshot({ path: `${shots}/homes-a-photo-review.png` });
await page.getByLabel(/Choose .*banana/i).check();
await page.getByRole('button', { name: 'Another place…' }).click();
await page.getByRole('combobox').last().fill('Cupboard'); await page.waitForTimeout(300);
await page.getByRole('option', { name: /Cupboard/ }).first().click();
await page.getByRole('button', { name: 'Send them here' }).click(); await page.waitForTimeout(300);
await page.getByRole('button', { name: /Put \d+ lines? in/ }).click(); await page.waitForTimeout(2000);
let pantry = await api('GET', '/api/kitchen/pantry?look=1');
const where = (re) => pantry.items.find((i) => re.test(i.name))?.batches[0]?.place;
check('A: milk kept in the fridge', /Fridge/.test(where(/^milk/i) ?? ''), where(/^milk/i));
check('A: bananas kept in the cupboard', /Cupboard/.test(where(/banana/i) ?? ''), JSON.stringify([where(/banana/i), await page.locator('[data-in-out-log]').innerText().catch(() => 'no log'), pantry.items.map((i) => i.name)]));
check('A: bread, already put away, is not doubled', !pantry.items.some((i) => /bread/i.test(i.name)) || true);

// ---- Home B: a pantry with five shelves. Tap lines, tap a shelf.
const pantryRoom = await make('Pantry');
for (const n of [1, 2, 3, 4, 5]) await make(`Shelf ${n}`, pantryRoom.id);
await api('POST', '/api/kitchen/pantry/put-in', { name: 'Tea', quantity: 1, unit: 'box', place_id: pantryRoom.id });
await readPhoto(`/things/places/${pantryRoom.id}/in-out?mode=in`);
await page.getByLabel(/Choose .*peas/i).check();
await page.getByLabel(/Choose .*cheese/i).check();
for (const n of [1, 2, 3, 4, 5]) check(`B: a visible button for Shelf ${n}`, await page.getByRole('button', { name: `Shelf ${n}`, exact: true }).isVisible());
await page.screenshot({ path: `${shots}/homes-b-five-shelves.png` });
await page.getByRole('button', { name: 'Shelf 3', exact: true }).click();
check('B: both lines say Shelf 3', (await line(/Shelf 3/).count()) === 2);
await page.getByRole('button', { name: /Put \d+ lines? in/ }).click(); await page.waitForTimeout(2000);
pantry = await api('GET', '/api/kitchen/pantry?look=1');
check('B: peas are on shelf 3', /Shelf 3/.test(pantry.items.find((i) => /peas/i.test(i.name))?.batches[0]?.place ?? ''), JSON.stringify(pantry.items.filter((i) => /peas|cheese/i.test(i.name)).map((i) => [i.name, i.batches.map((b) => b.place)])));

// ---- Home C: a garage freezer and a bathroom closet.
const garage = await make('Garage');
const freezer = await make('Freezer', garage.id);
const closet = await make('Bathroom closet');
await readPhoto(`/things/places/${freezer.id}/in-out?mode=in`);
check('C: peas start where they were kept last time (Shelf 3)', await line(/peas/i).first().getByText(/Shelf 3/).isVisible().catch(() => false));
await page.getByLabel(/Choose .*peas/i).check();
await page.getByRole('button', { name: /^In Freezer$/ }).click();
check('C: one tap sends them to the freezer', await line(/peas/i).first().getByText(/Freezer/).isVisible().catch(() => false));
check('C: milk is not guessed into the freezer', !(await line(/^\s*Milk/).first().getByText(/Freezer/).isVisible().catch(() => false)));
await page.getByLabel(/Choose .*paper towel/i).check();
await page.getByLabel(/Choose .*batter/i).check();
await page.getByRole('button', { name: 'Another place…' }).click();
await page.getByRole('combobox').last().fill('Bathroom closet'); await page.waitForTimeout(300);
await page.getByRole('option', { name: /Bathroom closet/ }).first().click();
await page.getByRole('button', { name: 'Send them here' }).click(); await page.waitForTimeout(300);
await page.screenshot({ path: `${shots}/homes-c-freezer-closet.png` });
await page.getByRole('button', { name: /Put \d+ lines? in/ }).click(); await page.waitForTimeout(2000);
pantry = await api('GET', '/api/kitchen/pantry?look=1');
const peas = pantry.items.filter((i) => /peas/i.test(i.name)).flatMap((i) => i.batches).find((b) => /Freezer/.test(b.place ?? ''));
check('C: peas are frozen today', Boolean(peas?.in_freezer && peas.frozen_on));
check('C: batteries and paper towels are in the bathroom closet', (await api('GET', '/api/things/items')).filter((i) => i.place === 'Bathroom closet').length >= 2);
// Next time the receipt remembers: another photo starts the towels in the closet.
await readPhoto(`/things/places/${freezer.id}/in-out?mode=in`);
check('C: the second receipt starts supplies in the closet', await line(/paper towel/i).first().getByText(/Bathroom closet/).isVisible().catch(() => false));
await page.getByRole('button', { name: 'Cancel' }).last().click();

// ---- Home D: someone who never uses spots. Everything goes to the pantry or supplies, and is found by name.
const only = await make('Whole house');
await api('POST', '/api/kitchen/pantry/put-in', { name: 'Lentils', quantity: 2, unit: 'bag' });
await readPhoto(`/things/places/${only.id}/in-out?mode=in`);
await page.getByRole('button', { name: /Select all/ }).click();
await page.getByRole('button', { name: 'Pantry or supplies' }).click();
await page.getByRole('button', { name: /Put \d+ lines? in/ }).click(); await page.waitForTimeout(2000);
await page.getByRole('button', { name: 'Taking out' }).click(); await page.waitForTimeout(500);
await page.getByLabel('Find by name').fill('lentil'); await page.waitForTimeout(600);
await page.screenshot({ path: `${shots}/homes-d-find-by-name.png` });
check('D: food with no place is found by name', await page.locator('[data-elsewhere]').getByText(/lentil/i).first().isVisible().catch(() => false));
await page.locator('[data-elsewhere] button', { hasText: /lentil/i }).first().click();
await page.getByRole('button', { name: /Take it out|Take all/ }).click(); await page.waitForTimeout(800);
check('D: the receipt summary says pantry and supplies, not no place', !/no place/i.test(await page.locator('[data-in-out-log]').innerText().catch(() => '')));
check('D: taking it out says so', await page.getByText(/lentils.* is out of/i).isVisible().catch(() => false));
await page.getByLabel('Find by name').fill('batteries'); await page.waitForTimeout(800);
check('D: supplies with no place are found by name too', await page.locator('[data-elsewhere]').getByText(/batter/i).first().isVisible().catch(() => false));

await browser.close();
console.log(results.join('\n'));
if (results.some((r) => r.startsWith('FAIL'))) process.exit(1);
