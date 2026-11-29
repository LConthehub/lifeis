// Kinds of sign-in, on a 375px phone: an adult makes a kid sign-in for a child in the household (in Your household, in Settings), the kid signs in and
// sees only what a kid may, and a page for adults (money) says "This part is for adults", also when its address is typed. A helper sign-in is made with
// an end date and shown in the list. Pictures at 375px of the adult's card and of the kid's two screens.
import { mkdirSync } from 'node:fs';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8071';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); };
process.on('exit', () => { console.log(results.join(String.fromCharCode(10))); });
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms));
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ ...browserChoice, headless: true });
const phone = () => browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, deviceScaleFactor: 2 });
const watch = (page, who) => {
  page.on('pageerror', (e) => check(`${who}: no page errors`, false, e.message));
  page.on('dialog', (d) => d.accept());
};
async function signIn(page, name, make) {
  await page.goto(base + '/'); await wait(1000);
  await page.getByRole('textbox').first().fill(name);
  await page.locator('input[type=password]').fill(PASS);
  await page.getByRole('button', { name: make ? /Make my account|Sign in/ : /Sign in/ }).click(); await wait(2000);
  const first = page.getByRole('dialog');
  if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await wait(1500); }
}
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const short = (page, scope) => page.locator(`${scope} button, ${scope} a, ${scope} label, ${scope} input:not([type=checkbox]), ${scope} select`).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5).map((e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30)));
const api = (page, method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const household = (page) => page.locator('[data-household]');

// ---- an adult adds a child and makes a kid sign-in ----
const bossContext = await phone();
const boss = await bossContext.newPage();
watch(boss, 'boss');
await signIn(boss, 'boss', true);
await boss.goto(`${base}/settings/account`); await wait(1500);
const card = household(boss);
await card.scrollIntoViewIfNeeded();
await card.getByLabel("A child's name").fill('Charlie'); await card.getByRole('button', { name: 'Add a child' }).click(); await wait(900);
const words = (await card.locator('[data-sign-ins]').innerText()).replace(/\s+/g, ' ');
check('the card says in plain words what a kid reaches and keeps private', /What a kid keeps private/.test(words) && /never sees money/.test(words) && /reaches outside this device unless you turn that one thing on/.test(words), words.slice(0, 120));
const make = card.getByRole('form', { name: 'Make a kid sign-in' });
await make.getByLabel('Which child').selectOption({ label: 'Charlie' });
await make.getByLabel('Sign-in name').fill('charlie');
await make.getByLabel(/Password/).fill(PASS);
await make.getByRole('button', { name: 'Make a kid sign-in' }).click(); await wait(1200);
const list = (await card.getByRole('list', { name: 'Kid and helper sign-ins' }).innerText().catch(() => '')).replace(/\s+/g, ' ');
check('the kid sign-in is listed as a Kid for Charlie, with no end date', /Charlie Kid/.test(list) && /No end date/.test(list), list);
// A helper, with a last day.
const helper = card.getByRole('form', { name: 'Make a helper sign-in' });
await helper.getByLabel('Their name').fill('Loretta');
await helper.getByLabel('Sign-in name').fill('loretta');
await helper.getByLabel(/Password/).fill(PASS);
await helper.getByLabel(/Last day/).fill('2046-12-31');
await helper.getByRole('button', { name: 'Make a helper sign-in' }).click(); await wait(1200);
const after = (await card.getByRole('list', { name: 'Kid and helper sign-ins' }).innerText().catch(() => '')).replace(/\s+/g, ' ');
check('the helper sign-in is listed with its last day', /Loretta Helper/.test(after) && /Works through 2046-12-31/.test(after), after);
await card.locator('[data-sign-ins]').scrollIntoViewIfNeeded();
await boss.screenshot({ path: `${shots}/kinds-of-signin-adult-375.png`, fullPage: false });
check('the adult card fits 375px and its controls are 44px tall or more', (await sideways(boss)) <= 0 && (await short(boss, '[data-sign-ins]')).length === 0, (await short(boss, '[data-sign-ins]')).join(', '));

// ---- the kid signs in ----
const kidContext = await phone();
const kid = await kidContext.newPage();
watch(kid, 'kid');
await signIn(kid, 'charlie', false);
const home = (await kid.locator('main').innerText()).replace(/\s+/g, ' ');
check('the kid sees their own start page, with what a kid may open', /Hi Charlie/.test(home) && /Groceries/.test(home) && /House manual/.test(home) && (await kid.getByRole('link', { name: 'Money' }).count()) === 0, home.slice(0, 160));
await kid.screenshot({ path: `${shots}/kinds-of-signin-kid-home-375.png`, fullPage: false });
check('the kid\'s start page fits 375px and its links are 44px tall or more', (await sideways(kid)) <= 0 && (await short(kid, 'main')).length === 0, (await short(kid, 'main')).join(', '));
await kid.goto(`${base}/money`); await wait(1500);
const money = (await kid.locator('main').innerText()).replace(/\s+/g, ' ');
check('typing the money address shows "This part is for adults"', /This part is for adults/.test(money), money.slice(0, 120));
await kid.screenshot({ path: `${shots}/kinds-of-signin-kid-money-375.png`, fullPage: false });
check('and the server refuses it too', (await api(kid, 'GET', '/api/money')).status === 403 && (await api(kid, 'GET', '/api/money/year')).status === 403);
check('the kid does reach groceries', (await api(kid, 'GET', '/api/kitchen/grocery')).status === 200);
await kid.goto(`${base}/groceries`); await wait(1500);
check('the groceries page opens for the kid', !/This part is for adults/.test(await kid.locator('main').innerText()));
await kid.goto(`${base}/settings/account`); await wait(1500);
const settings = (await kid.locator('main').innerText()).replace(/\s+/g, ' ');
check('a kid\'s Settings holds only their own password and look', /Password/.test(settings) && !/Your household/.test(settings) && !/Personal keys/.test(settings), settings.slice(0, 120));
check('nothing slid sideways, and there were no errors on the way', (await sideways(kid)) <= 0 && !results.some((r) => r.startsWith('FAIL')));

await browser.close();
