// The calendar's Remove: it asks first and names the date, says when a date comes every year, can be cancelled, removes only
// when told to, keeps the box open and says so when it fails (with the server's own reason when it gives one), and can't be pressed
// twice. There is no Undo (what a date was tied to cannot be put back exactly), and the page says nothing about one. Sample dates only.
// Picture in e2e/shots: calendar-remove-375.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8021';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 300) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));
const wait = (ms = 600) => new Promise((r) => setTimeout(r, ms));
const flat = (s) => String(s).replace(/\s+/g, ' ').trim();

const browser = await chromium.launch({ ...browserChoice, headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 }, colorScheme: 'light', hasTouch: true, deviceScaleFactor: 2 });
const page = await context.newPage();
page.on('pageerror', (e) => check('no page errors', false, e.message));
// A question from the browser itself would be counted and FAIL below: the question is the page's own.
let browserAsked = 0;
page.on('dialog', (d) => { browserAsked += 1; d.dismiss(); });
const api = (method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

await page.goto(base + '/'); await wait(1000);
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill(PASS);
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1800);
const made = await api('POST', '/api/calendar/events', { title: 'Sample dentist', day });
const yearly = await api('POST', '/api/calendar/events', { title: 'Hank birthday', day: `${now.getFullYear() - 10}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, yearly: true });
const there = async (id) => (await api('GET', `/api/calendar/events/${id}`)).status === 200;
check('two sample dates are made', made.status === 201 && yearly.status === 201);

const openDate = async (title) => {
  await page.goto(`${base}/calendar?day=${day}`); await wait(1200);
  await page.getByRole('button', { name: new RegExp(title) }).first().click(); await wait(600);
  return page.getByRole('dialog');
};

// ---- the question ----
let dialog = await openDate('Sample dentist');
check('the date opens, with Remove at least 44px tall', await dialog.getByRole('button', { name: 'Remove', exact: true }).isVisible() && (await dialog.getByRole('button', { name: 'Remove', exact: true }).boundingBox()).height >= 43.5);
await dialog.getByRole('button', { name: 'Remove', exact: true }).click(); await wait(400);
const ask = dialog.locator('[data-remove-ask]');
check('Remove asks first, and nothing is removed yet', await ask.isVisible() && await there(made.json.id));
const words = flat(await ask.innerText());
check('the question names the date and says it cannot be undone', /Remove "Sample dentist"\?/.test(words) && /This can.t be undone\./.test(words), words);
check('a date that does not repeat says nothing about every year', !/every year/.test(words));
check('there is no Undo anywhere on the page', !/\bUndo\b/.test(flat(await page.locator('body').innerText())));
check('no question from the browser itself', browserAsked === 0);
check('"Keep it" has focus, the safe answer', await page.evaluate(() => document.activeElement?.textContent?.trim() === 'Keep it'));
check('its buttons are at least 44px tall', (await ask.getByRole('button').evaluateAll((all) => all.every((b) => b.getBoundingClientRect().height >= 43.5))));
check('it fits 375px', (await sideways()) <= 0);
await page.screenshot({ path: `${shots}/calendar-remove-375.png` });

// ---- Keep it ----
await ask.getByRole('button', { name: 'Keep it' }).click(); await wait(400);
check('Keep it closes the question and keeps the box and the date', !(await ask.count()) && await dialog.isVisible() && await there(made.json.id));

// ---- a failed remove ----
await page.route(/\/api\/calendar\/events\/\d+$/, (route) => (route.request().method() === 'DELETE' ? route.fulfill({ status: 500 }) : route.continue()));
await dialog.getByRole('button', { name: 'Remove', exact: true }).click(); await wait(300);
await dialog.getByRole('button', { name: 'Yes, remove it' }).click(); await wait(900);
check('a remove that fails keeps the box open and says "That wasn\'t removed. Try again."', await dialog.isVisible() && /That wasn.t removed\. Try again\./.test(flat(await dialog.innerText())) && await dialog.getByRole('alert').isVisible());
check('and the date is still there', await there(made.json.id));
await page.unroute(/\/api\/calendar\/events\/\d+$/);
// The server's own reason, when it gives one.
await page.route(/\/api\/calendar\/events\/\d+$/, (route) => (route.request().method() === 'DELETE' ? route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'That date is in use.' }) }) : route.continue()));
await dialog.getByRole('button', { name: 'Remove', exact: true }).click(); await wait(300);
await dialog.getByRole('button', { name: 'Yes, remove it' }).click(); await wait(900);
check('the server\'s reason is shown when there is one', /That date is in use\./.test(flat(await dialog.innerText())) && await there(made.json.id));
await page.unroute(/\/api\/calendar\/events\/\d+$/);

// ---- a double tap sends one request ----
let sent = 0;
await page.route(/\/api\/calendar\/events\/\d+$/, async (route) => {
  if (route.request().method() !== 'DELETE') return route.continue();
  sent += 1; await wait(900); return route.continue();
});
await dialog.getByRole('button', { name: 'Remove', exact: true }).click(); await wait(300);
const yes = dialog.getByRole('button', { name: 'Yes, remove it' });
await yes.dblclick(); await wait(300);
check('after the first press its buttons are off', await yes.isDisabled().catch(() => true));
await wait(1800);
check('a double tap sends one request', sent === 1, String(sent));
check('and the date is gone, the box closed', !(await there(made.json.id)) && !(await page.getByRole('dialog').count()));
check('and gone from the calendar', !/Sample dentist/.test(await page.locator('body').innerText()));
await page.unroute(/\/api\/calendar\/events\/\d+$/);

// ---- a date that comes every year ----
dialog = await openDate('Hank birthday');
await dialog.getByRole('button', { name: 'Remove', exact: true }).click(); await wait(400);
const yWords = flat(await dialog.locator('[data-remove-ask]').innerText());
check('a yearly date says it removes it every year, and that a holiday made from it stays', /Remove "Hank birthday"\? It comes every year, so this removes it every year\./.test(yWords) && /If you made it a holiday, the holiday stays\./.test(yWords), yWords);
await dialog.getByRole('button', { name: 'Yes, remove it' }).click(); await wait(1000);
check('removing it goes through', !(await there(yearly.json.id)));
await browser.close();
