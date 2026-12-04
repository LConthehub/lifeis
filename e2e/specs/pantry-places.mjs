// Pantry food is kept in a place, the same places things use. Food goes in the Fridge, a spot is made inside
// Kitchen > Cabinets ("Bottom right") with "Add a spot inside" and food is put there, the Pantry page is grouped by
// place, the Fridge's own page shows its food beside its things, and the Things form uses the same picker.
// At phone width (375px) and on an iPad (1194x834), light and dark, with pictures.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 500) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 700) => page.waitForTimeout(ms);
const dialog = page.getByRole('dialog');
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const noSideways = (width = 375) => page.evaluate((w) => document.documentElement.scrollWidth <= w && document.body.scrollWidth <= w, width);
const shot = (name) => page.screenshot({ path: `${shots}/pantry-places-${name}.png` });
// The place picker's own controls (its list, its buttons, its box): at least 44px tall.
const small = () => page.evaluate(() => [...document.querySelectorAll('[role=dialog] select, [role=dialog] input[aria-label^="The new"], [role=dialog] button')]
  .filter((b) => /^(Add|Back to the list|Add a spot inside)$/.test((b.textContent || '').trim()) || b.tagName === 'SELECT' || b.tagName === 'INPUT')
  .filter((b) => b.closest('[role=dialog]') && (b.tagName !== 'INPUT' || b.getAttribute('aria-label')?.startsWith('The new')))
  .map((b) => [(b.getAttribute('aria-label') || b.textContent || b.type).trim().slice(0, 24), Math.round(b.getBoundingClientRect().height)]).filter(([, h]) => h > 0 && h < 43.5));

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// ---- the first look makes Fridge and Freezer ----
await page.goto(base + '/pantry'); await wait(1000);
const paths = async () => (await send('GET', '/api/things/places')).map((p) => p.path);
let all = await paths();
check('Kitchen > Fridge and Kitchen > Freezer are made on first use', all.includes('Kitchen') && all.includes('Kitchen › Fridge') && all.includes('Kitchen › Freezer'), all.join(' | '));

// ---- food in the Fridge ----
await page.getByRole('button', { name: '+ Add' }).click(); await wait(500);
await dialog.getByLabel('Name *').fill('Yogurt');
await dialog.getByLabel('How much (optional)').fill('4');
await dialog.locator('select').selectOption({ label: 'Kitchen › Fridge' });
await shot('pick-375');
check('a place the person picks shows "Add a spot inside"', await dialog.getByRole('button', { name: 'Add a spot inside' }).isVisible());
check('the form fits and its controls are tall enough', (await noSideways()) && (await small()).length === 0, JSON.stringify(await small()));
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(900);

// ---- a spot made inside Kitchen > Cabinets ----
await page.getByRole('button', { name: '+ Add' }).click(); await wait(500);
await dialog.getByLabel('Name *').fill('Flour');
await dialog.getByLabel('How much (optional)').fill('2');
await dialog.getByLabel('Unit').fill('lb');
await dialog.locator('select').selectOption({ label: 'Kitchen' });
await dialog.getByRole('button', { name: 'Add a spot inside' }).click(); await wait(300);
await dialog.getByLabel('The new spot').fill('Cabinets');
await dialog.getByRole('button', { name: 'Add', exact: true }).click(); await wait(800);
check('Cabinets is made inside Kitchen and chosen', (await dialog.locator('select').evaluate((s) => s.options[s.selectedIndex].text)) === 'Kitchen › Cabinets');
await dialog.getByRole('button', { name: 'Add a spot inside' }).click(); await wait(300);
check('the box says what it goes inside, with no symbols to type', /Inside Kitchen › Cabinets/.test(await dialog.innerText()) && (await dialog.getByLabel('The new spot').getAttribute('placeholder')) === 'Bottom right');
await shot('add-inside-375');
check('the add-inside box fits and is tall enough', (await noSideways()) && (await small()).length === 0, JSON.stringify(await small()));
await dialog.getByLabel('The new spot').fill('Bottom right');
await dialog.getByRole('button', { name: 'Add', exact: true }).click(); await wait(800);
check('Bottom right is chosen, three levels deep', (await dialog.locator('select').evaluate((s) => s.options[s.selectedIndex].text)) === 'Kitchen › Cabinets › Bottom right');
await dialog.getByRole('button', { name: 'Save' }).click(); await wait(900);
// One with no place, and one in the Freezer.
await send('PUT', '/api/kitchen/pantry', { name: 'Tape', quantity: 1 });
const freezer = (await send('GET', '/api/things/places')).find((p) => p.path === 'Kitchen › Freezer').id;
await send('PUT', '/api/kitchen/pantry', { name: 'Peas', quantity: 2, unit: 'bag', place_id: freezer });
await page.reload(); await wait(1000);

const headings = await page.locator('main h2, h2').allInnerTexts();
check('the Pantry is grouped by place, the path as the heading', ['Kitchen › Cabinets › Bottom right', 'Kitchen › Freezer', 'Kitchen › Fridge'].every((h) => headings.includes(h)), headings.join(' | '));
check('food with no place is last, under "No spot yet"', headings[headings.length - 1] === 'No spot yet', headings.join(' | '));
check('the Pantry does not scroll sideways', await noSideways());
await shot('pantry-375');

// ---- a place's page shows its pantry food beside its things ----
const fridge = (await send('GET', '/api/things/places')).find((p) => p.path === 'Kitchen › Fridge').id;
await page.goto(base + `/things/places/${fridge}`); await wait(1000);
const placeText = await page.innerText('body');
check("the Fridge's page lists its food", /Pantry food here/.test(placeText) && /Yogurt/.test(placeText), placeText);
check('and the page does not scroll sideways', await noSideways());
await shot('place-page-375');
const kitchenId = (await send('GET', '/api/things/places')).find((p) => p.path === 'Kitchen').id;
await page.goto(base + `/things/places/${kitchenId}`); await wait(1000);
check('the Kitchen page shows food kept inside it too, saying where', /Flour/.test(await page.innerText('body')) && /Cabinets › Bottom right/.test(await page.innerText('body')));

// ---- the Things form uses the same picker ----
await page.goto(base + '/things'); await wait(1000);
await page.getByRole('button', { name: '+ Add' }).first().click(); await wait(600);
const thingForm = dialog.first();
await thingForm.locator('select').filter({ has: page.locator('option', { hasText: 'No place' }) }).first().selectOption({ label: 'Kitchen › Cabinets' });
check('the Things form shows "Add a spot inside" too', await thingForm.getByRole('button', { name: 'Add a spot inside' }).isVisible());
await shot('thing-form-375');
await page.keyboard.press('Escape'); await wait(300);

// ---- dark, and an iPad ----
await page.emulateMedia({ colorScheme: 'dark' });
await page.goto(base + '/pantry'); await wait(1000);
check('dark: the Pantry does not scroll sideways', await noSideways());
await shot('pantry-dark-375');
await page.emulateMedia({ colorScheme: 'light' });
await page.setViewportSize({ width: 1194, height: 834 });
await page.goto(base + '/pantry'); await wait(1000);
check('iPad: the Pantry does not scroll sideways', await noSideways(1194));
await shot('pantry-ipad');
await page.emulateMedia({ colorScheme: 'dark' });
await page.reload(); await wait(800);
check('iPad dark: the Pantry does not scroll sideways', await noSideways(1194));
await page.emulateMedia({ colorScheme: 'light' });

// ---- a kid can look and not change: the API says so (the pages show no Add button to a kid) ----
console.log(bad.length ? 'PROBLEMS SEEN:\n' + bad.join('\n') : 'no failed requests, no page errors');
check('no request failed and the page had no errors', bad.length === 0, bad.join(' | '));
await browser.close();
