// The first weeks: a new person is not overwhelmed. An empty Groceries shows only the box, Scan and More, and the rest
// comes with the first thing on the list or sits under More. After something with a date is added, one small card asks
// about a morning reminder, once (only where this browser can really get them). The weekly-backup card is only for the phone
// app keeping data on the phone, so here it must not show.
// Pictures at phone width: first-weeks-empty-375.png, first-weeks-list-375.png.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 600) : ''}`); };
const note = (text) => results.push(`NOTE ${text}`);
process.on('exit', () => { try { writeFileSync(`${shots}/first-weeks-results.txt`, results.join(String.fromCharCode(10))); } catch { /* the lines below are enough */ } console.log(results.join(String.fromCharCode(10))); });

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 900 }, colorScheme: 'light' });
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
page.on('dialog', (d) => d.accept());
const wait = (ms = 700) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); return t ? JSON.parse(t) : null; }, [method, address, body]);
const dialog = page.getByRole('dialog');
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const shoot = (name) => page.screenshot({ path: `${shots}/first-weeks-${name}-375.png`, fullPage: true });

await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);

// ---- an empty Groceries ----
await page.goto(base + '/groceries'); await wait(1500);
const main = page.locator('main');
check('empty Groceries shows the box to type in, Scan and More', await page.getByLabel('Add to the list').count() === 1
  && await main.getByRole('button', { name: 'Scan', exact: true }).count() === 1 && await main.getByRole('button', { name: 'More', exact: true }).count() === 1);
check('empty Groceries keeps its first-step line', await page.locator('[data-empty-list]').count() === 1);
check('empty Groceries hides Price tag, Scan a note, the pantry box, cold food, a coupon, a book and next trip',
  await page.locator('[data-tag-new], [data-scan-note], [data-cold-last], [data-coupon-add], [data-book-add], [data-next-trip-open]').count() === 0
  && await page.getByText('Checking something off adds it to the pantry').count() === 0);
check('empty Groceries fits a phone', !(await sideways()));
await shoot('empty');
await main.getByRole('button', { name: 'More', exact: true }).click(); await wait(300);
check('under More: Price tag, Scan a note, a coupon, a book and the pantry box are all still reachable',
  await page.locator('[data-tag-new]').count() === 1 && await page.locator('[data-scan-note]').count() === 1 && await page.locator('[data-coupon-add]').count() === 1
  && await page.locator('[data-book-add]').count() === 1 && await page.getByText('Checking something off adds it to the pantry').count() === 1);
await page.locator('[data-coupon-add]').click(); await wait(500);
check('a coupon can be started from More', await dialog.count() === 1);
await page.keyboard.press('Escape'); await wait(300);
await page.getByLabel('Add to the list').fill('bread'); await page.getByRole('button', { name: 'Add', exact: true }).click(); await wait(1000);
check('with something on the list, Price tag and the checkboxes show', await page.locator('[data-tag-new]').count() === 1 && await page.locator('[data-cold-last]').count() >= 0
  && await page.getByText('Checking something off adds it to the pantry').count() >= 1);
await shoot('list');
await send('DELETE', '/api/kitchen/grocery/' + (await send('GET', '/api/kitchen/grocery'))[0].id);

// ---- the reminder card ----
const can = (await send('GET', '/api/reminders')).can ?? {};
const secure = await page.evaluate(() => window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window);
const addEvent = async (title) => {
  await page.goto(base + '/calendar'); await wait(1200);
  await page.getByRole('button', { name: '+ Add' }).first().click(); await wait(500);
  await dialog.getByLabel('What *').fill(title);
  await dialog.getByRole('button', { name: /^(Add|Save)/ }).last().click(); await wait(1200);
};
await addEvent('Dentist');
const cardShown = await page.locator('[data-ask-reminder]').count();
if (can.push && secure) {
  check('after a dated thing is added, one card asks about a reminder', cardShown === 1, await page.locator('main').innerText());
  check('the card says what is sent (the browser words, not "made on this phone")', !/made on this phone/.test(await page.locator('[data-ask-reminder]').innerText()));
  await page.locator('[data-ask-reminder-no]').click(); await wait(300);
  check('No thanks puts the card away', await page.locator('[data-ask-reminder]').count() === 0);
  await addEvent('Haircut');
  check('it is asked only once on this device', await page.locator('[data-ask-reminder]').count() === 0);
} else {
  note('this browser cannot get reminders through Life Is here, so the card must stay away');
  check('where reminders cannot reach this browser, no card is shown', cardShown === 0);
}

// ---- the backup card is for the phone app only ----
await page.goto(base + '/'); await wait(1500);
check('no weekly-backup card in a browser', await page.locator('[data-ask-backup]').count() === 0);

check('no request failed on the way', bad.length === 0, bad.join(' | '));
await browser.close();
