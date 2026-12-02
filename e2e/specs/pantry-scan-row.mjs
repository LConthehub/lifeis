// Scanning a row of cans into the pantry: the camera stays open (barcodes are typed here, as the camera is not needed),
// a barcode Life Is knows goes in at once with a line under the camera, a repeat within two seconds is one can, a new
// barcode is set aside and named at Done, Undo takes one back out and keeps the pantry item. Phone-size pictures.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => { console.log(results.join('\n')); });

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 900 }, colorScheme: 'light' });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 700) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
const dialog = page.getByRole('dialog');
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const shoot = async (name, dark) => {
  await page.evaluate((on) => document.documentElement.classList.toggle('dark', on), dark);
  await page.screenshot({ path: `${shots}/pantry-scan-row-${name}${dark ? '-dark' : ''}-375.png`, fullPage: true });
  await page.evaluate(() => document.documentElement.classList.remove('dark'));
};
// Every button, field and menu in the open sheet that is under 44px tall.
const tooSmall = () => dialog.locator('button:visible, input:visible, select:visible').evaluateAll((all) => all
  .filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 30)));

const BEANS = '0070000000011';
const SOUP = '0070000000028';
const NEW_ONE = '4011200296908';
const NEW_TWO = '8076800195057';
const NEW_THREE = '7622210449283';

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

const pantry = async () => (await send('GET', '/api/kitchen/pantry')).items;
const have = async (name) => (await pantry()).find((p) => p.name.toLowerCase() === name);
const feed = () => dialog.locator('[data-scan-feed]').innerText().catch(() => '');
const typeCode = async (code) => {
  await dialog.getByLabel('Or type the number under the bars').fill(code);
  await dialog.getByRole('button', { name: 'Find' }).click();
};

// ---- set up: black beans are a known grocery, one can at a time (1 can); soup is known too ----
await send('POST', '/api/kitchen/grocery', { label: 'black beans' });
await send('POST', '/api/kitchen/grocery', { label: 'soup' });
const groceries = await send('GET', '/api/kitchen/grocery');
await send('PUT', '/api/shopping/scan', { code: BEANS, grocery_id: groceries.find((g) => g.label === 'black beans').id, product: 'Beans', size: '1 can' });
await send('PUT', '/api/shopping/scan', { code: SOUP, grocery_id: groceries.find((g) => g.label === 'soup').id, product: 'Soup', size: '1 can' });
const baseline = (await pantry()).length;
check('set up: the pantry has no beans yet', (await have('black beans')) === undefined);

await page.goto(base + '/pantry'); await wait(1200);
await page.getByRole('button', { name: /Scan to add/ }).click(); await wait(1200);

// ---- a known barcode goes in at once, one of it, and the camera stays ----
await typeCode(BEANS); await wait(900);
check('a known barcode goes in with no form: a line says what it is now', /black beans, now 1 can/.test(await feed()) && (await dialog.getByRole('button', { name: 'Add to the pantry' }).count()) === 0, await dialog.innerText());
check('the pantry has one', (await have('black beans'))?.quantity === 1);
check('the scanner is still there for the next can', (await dialog.getByLabel('Or type the number under the bars').count()) === 1 && (await dialog.getByLabel('Or type the number under the bars').inputValue()) === '');
await wait(2300);
await typeCode(BEANS); await wait(900);
check('scanning it again adds another: "now 2 can", newest line first', /^black beans, now 2 cans?\s+black beans, now 1 can/.test(await feed()), await feed());
check('the pantry amount went up by two in all', (await have('black beans'))?.quantity === 2);

// ---- the same can reported again at once is one can ----
await wait(2300);
await typeCode(BEANS);
await typeCode(BEANS); await wait(1200);
check('a repeat within two seconds is ignored', (await have('black beans'))?.quantity === 3 && !/now 4/.test(await feed()), await feed());

// ---- a different known barcode, and two new ones set aside ----
await typeCode(SOUP); await wait(900);
check('another known barcode goes in too', /soup, now 1 can/.test(await feed()) && (await have('soup'))?.quantity === 1);
await typeCode(NEW_ONE); await wait(900);
await typeCode(NEW_TWO); await wait(900);
const lines = await feed();
check('a new barcode is set aside with a line', lines.includes(`New barcode ${NEW_ONE}, name it at Done`) && lines.includes(`New barcode ${NEW_TWO}, name it at Done`), lines);
check('and nothing was added or learned for them', (await send('GET', `/api/kitchen/pantry/scan?code=${NEW_ONE}`)).ingredient === null && (await send('GET', `/api/kitchen/pantry/scan?code=${NEW_TWO}`)).ingredient === null && (await pantry()).length === baseline + 2);
check('the scanning screen fits 375px and its controls are 44px', !(await sideways()) && (await tooSmall()).length === 0, (await tooSmall()).join(', '));
await shoot('1-scanning', false); await shoot('1-scanning', true);

// ---- Done: what went in, with Undo, then the new barcodes one at a time ----
await dialog.getByRole('button', { name: 'Done', exact: true }).click(); await wait(900);
let screen = await dialog.innerText();
check('Done shows what went in, each with Undo', /In the pantry/.test(screen) && (await dialog.getByRole('button', { name: /^Undo black beans/ }).count()) === 3 && (await dialog.getByRole('button', { name: 'Undo soup' }).count()) === 1, screen);
check('the camera is closed', (await dialog.getByLabel('Or type the number under the bars').count()) === 0);
check('the first new barcode is asked about', screen.includes(NEW_ONE) && /2 to name/.test(screen), screen);
check('the done screen fits 375px and its controls are 44px', !(await sideways()) && (await tooSmall()).length === 0, (await tooSmall()).join(', '));

// Undo takes one back out, the amount of that scan, and keeps the item
await dialog.getByRole('button', { name: /^Undo black beans/ }).nth(2).click(); await wait(900);
check('Undo takes one can back out', (await have('black beans'))?.quantity === 2 && /black beans, 1 can, taken back/.test(await dialog.innerText()), await dialog.innerText());
await dialog.getByRole('button', { name: /^Undo black beans/ }).nth(0).click(); await wait(900);
check('an older line can be taken back too, and what came after stays', (await have('black beans'))?.quantity === 1);
// A1: one line per scan, taken back or not, and the pantry's amount once for the item (no stale "now" on older lines)
const beanBlock = await dialog.locator('[data-scanned-item]').filter({ hasText: 'black beans' }).innerText();
check('each scan is one line, the two taken back say so, and the third has Undo', (beanBlock.match(/black beans, 1 can, taken back/g) || []).length === 2 && (beanBlock.match(/black beans, 1 can(?!,)/g) || []).length === 1 && (await dialog.getByRole('button', { name: /^Undo black beans/ }).count()) === 1, beanBlock);
check('the pantry amount shows once for black beans and no line has a stale "now"', (beanBlock.match(/In the pantry now: 1 can/g) || []).length === 1 && !/, now /.test(beanBlock) && (beanBlock.match(/In the pantry now/g) || []).length === 1, beanBlock);
await dialog.getByRole('button', { name: 'Undo soup' }).click(); await wait(900);
const soup = await have('soup');
check('taking back the only can leaves the item in the pantry, none left', soup !== undefined && soup.quantity === 0, JSON.stringify(soup));
const soupBlock = await dialog.locator('[data-scanned-item]').filter({ hasText: 'soup' }).innerText();
check('A2: an amount of zero reads "none left", never "0 can"', /In the pantry now: none left/.test(soupBlock) && !/\b0 can/.test(await dialog.innerText()), soupBlock);

// Name the first new barcode
await dialog.getByLabel('What to call it *').fill('chickpeas');
await dialog.getByLabel('The size on the package').fill('15 oz');
check('the naming form fits 375px and its controls are 44px', !(await sideways()) && (await tooSmall()).length === 0, (await tooSmall()).join(', '));
await shoot('3-name', false);
await dialog.getByRole('button', { name: 'Add to the pantry' }).click(); await wait(1000);
check('naming it adds it to the pantry', (await have('chickpeas'))?.quantity === 15 && /chickpeas, 15 oz/.test(await dialog.innerText()) && /In the pantry now: 15 oz/.test(await dialog.innerText()), await dialog.innerText());
check('and the next new barcode is asked about', (await dialog.innerText()).includes(NEW_TWO) && !/to name/.test(await dialog.innerText()));
// Skip the second one
await dialog.getByRole('button', { name: 'Skip' }).click(); await wait(700);
check('a new barcode can be skipped: nothing added and not learned', (await send('GET', `/api/kitchen/pantry/scan?code=${NEW_TWO}`)).ingredient === null && (await pantry()).length === baseline + 3);
screen = await dialog.innerText();
check('with none left to name, the sheet offers to scan more or close', (await dialog.getByRole('button', { name: 'Scan more' }).count()) === 1 && (await dialog.getByRole('button', { name: 'Close', exact: true }).count()) >= 1 && /chickpeas, 15 oz/.test(screen));
check('the end screen fits 375px and its controls are 44px', !(await sideways()) && (await tooSmall()).length === 0, (await tooSmall()).join(', '));
await shoot('2-done', false);

// ---- Scan more comes back to the camera; a typed barcode still works ----
await dialog.getByRole('button', { name: 'Scan more' }).click(); await wait(600);
await typeCode(NEW_ONE); await wait(900);
check('the new barcode is known now: it adds at once', /chickpeas, now 30 oz/.test(await feed()), await feed());
await dialog.getByRole('button', { name: 'Done', exact: true }).click(); await wait(500);
await dialog.getByRole('button', { name: 'Close', exact: true }).last().click(); await wait(700);
check('Close shows the pantry with what is in it', /black beans/.test(await page.locator('main').innerText()) && !(await dialog.isVisible().catch(() => false)));

// ---- closing with a new barcode still waiting asks first ----
const size = (await pantry()).length;
await page.getByRole('button', { name: /Scan to add/ }).click(); await wait(1200);
await typeCode(NEW_THREE); await wait(900);
await dialog.getByRole('button', { name: 'Close', exact: true }).first().click(); await wait(500);
screen = await dialog.innerText();
check('the X with a barcode waiting asks first, in plain words, and says nothing was added for it', /1 new barcode is not named yet\. Nothing was added for it\./.test(screen) && (await dialog.getByRole('button', { name: 'Name them now' }).count()) === 1 && (await dialog.getByRole('button', { name: 'Close and leave them out' }).count()) === 1, screen);
check('the question fits 375px and its buttons are 44px', !(await sideways()) && (await tooSmall()).length === 0, (await tooSmall()).join(', '));
await shoot('4-leave', false);
await dialog.getByRole('button', { name: 'Name them now' }).click(); await wait(700);
check('Name them now goes to naming that barcode', (await dialog.innerText()).includes(NEW_THREE) && (await dialog.getByRole('button', { name: 'Add to the pantry' }).count()) === 1, await dialog.innerText());
await dialog.getByRole('button', { name: 'Close', exact: true }).first().click(); await wait(500);
await dialog.getByRole('button', { name: 'Close and leave them out' }).click(); await wait(700);
check('Close and leave them out closes the sheet and adds nothing for it', !(await dialog.isVisible().catch(() => false)) && (await pantry()).length === size && (await send('GET', `/api/kitchen/pantry/scan?code=${NEW_THREE}`)).ingredient === null);
check('no calls failed and nothing broke (leave question)', bad.length === 0, bad.join(' | '));
check('no calls failed and nothing broke', bad.length === 0, bad.join(' | '));
await browser.close();
