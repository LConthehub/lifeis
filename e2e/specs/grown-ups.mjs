// Grown-ups only titles, at 375px. An adult marks one title in its form and two more in one go (Select, then Grown-ups only).
// A kid signs in, sees the collection without them, checks a copy out to themselves and back, and cannot check a grown-ups
// copy out (also when the address is typed). The person picker lists each person once. Pictures at 375px.
import { mkdirSync } from 'node:fs';
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8072';
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' - ' + extra : ''}`); };
process.on('exit', () => { console.log(results.join(String.fromCharCode(10))); });
const wait = (ms = 700) => new Promise((r) => setTimeout(r, ms));
mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ ...browserChoice, headless: true });
const phone = () => browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, deviceScaleFactor: 2 });
const watch = (page, who) => { page.on('pageerror', (e) => check(`${who}: no page errors`, false, e.message)); page.on('dialog', (d) => d.accept()); };
async function signIn(page, name, make) {
  await page.goto(base + '/'); await wait(1000);
  await page.getByRole('textbox').first().fill(name);
  await page.locator('input[type=password]').fill(PASS);
  await page.getByRole('button', { name: make ? /Make my account|Sign in/ : /Sign in/ }).click(); await wait(2000);
  const first = page.getByRole('dialog');
  if (await first.isVisible().catch(() => false)) { await first.getByRole('button', { name: 'Set up Life Is' }).click(); await wait(1500); }
}
const api = (page, method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const text = async (page, scope = 'main') => (await page.locator(scope).innerText()).replace(/\s+/g, ' ');
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const bossContext = await phone();
const boss = await bossContext.newPage();
watch(boss, 'boss');
await signIn(boss, 'boss', true);
await api(boss, 'PUT', '/api/account/name', { display_name: 'Dana' });
await boss.goto(`${base}/settings/people`); await wait(1500);
const card = boss.locator('[data-household]');
await card.scrollIntoViewIfNeeded();
await card.getByLabel("A child's name").fill('Charlie'); await card.getByRole('button', { name: 'Add a child' }).click(); await wait(900);
const make = card.getByRole('form', { name: 'Make a kid sign-in' });
await make.getByLabel('Which child').selectOption({ label: 'Charlie' });
await make.getByLabel('Sign-in name').fill('charlie');
await make.getByLabel(/Password/).fill(PASS);
await make.getByRole('button', { name: 'Make a kid sign-in' }).click(); await wait(1200);

const mk = async (title, year, format) => (await api(boss, 'POST', '/api/media', { type: 'film', title, year, copy: { format } })).json;
const moana = await mk('Moana', 2016, 'DVD');
const night = await mk('Night Heist', 2019, 'Blu-ray');
const dark = await mk('Dark Harbor', 2021, 'DVD');
const cars = await mk('Cars', 2006, 'DVD');

// ---- the switch in a title's form ----
await boss.goto(`${base}/media/${night.id}`); await wait(900);
await boss.getByRole('button', { name: 'Edit', exact: true }).click(); await wait(600);
const form = boss.getByRole('dialog');
await form.locator('[data-grown-ups-switch]').scrollIntoViewIfNeeded();
await form.locator('[data-grown-ups-switch]').check();
await boss.screenshot({ path: `${shots}/grown-ups-switch.png` });
await form.getByRole('button', { name: /Save/ }).click(); await wait(900);
check('the form switch marks the title', (await api(boss, 'GET', `/api/media/${night.id}`)).json.grown_ups === true);
check('an adult sees the mark on the title', /grown-ups only/.test(await text(boss)));

// ---- the bulk mark ----
await boss.goto(`${base}/media`); await wait(900);
await boss.getByRole('button', { name: /^More/ }).first().click(); await wait(400);
await boss.getByRole('button', { name: 'Choose several' }).click(); await wait(500);
await boss.getByLabel('Choose Dark Harbor').check();
await boss.screenshot({ path: `${shots}/grown-ups-bulk.png` });
await boss.getByRole('button', { name: 'Grown-ups only', exact: true }).click(); await wait(900);
check('the bulk action marks the chosen titles', (await api(boss, 'GET', `/api/media/${dark.id}`)).json.grown_ups === true && (await api(boss, 'GET', `/api/media/${moana.id}`)).json.grown_ups === false);

// ---- the person picker lists each person once ----
await api(boss, 'POST', '/api/things/upkeep/members', { name: 'Sam' });
await boss.goto(`${base}/media/${cars.id}`); await wait(900);
await boss.locator('section').filter({ hasText: 'Your copies' }).getByRole('button', { name: 'Check out', exact: true }).click(); await wait(600);
const picker = await text(boss, '[role=dialog]');
const names = (picker.match(/\bCharlie\b/g) || []).length;
check('the picker lists Charlie once', names >= 1 && (await boss.getByRole('dialog').getByRole('button', { name: 'Charlie', exact: true }).count()) === 1, picker.slice(0, 120));
await boss.screenshot({ path: `${shots}/grown-ups-picker.png` });
await boss.keyboard.press('Escape'); await wait(300);
// An adult may not check a grown-ups copy out to the child.
const hold = await api(boss, 'POST', `/api/media/copies/${dark.copies[0].id}/check-out`, { to: 'Charlie' });
check('a grown-ups copy is refused for the child, with the plain sentence', hold.status === 409 && /That one is for grown-ups\./.test(hold.text), hold.text);
check('a grown-ups copy can go to an adult', (await api(boss, 'POST', `/api/media/copies/${dark.copies[0].id}/check-out`, { to: 'Dana' })).status === 200);

// ---- the kid ----
const kidContext = await phone();
const kid = await kidContext.newPage();
watch(kid, 'kid');
await signIn(kid, 'charlie', false);
await kid.goto(`${base}/media`); await wait(1500);
const shelf = await text(kid);
check('the kid sees the collection without the grown-ups titles', /Moana/.test(shelf) && /Cars/.test(shelf) && !/Night Heist/.test(shelf) && !/Dark Harbor/.test(shelf), shelf.slice(0, 160));
check('the kid has no Add, no prices and no Select', (await kid.getByRole('button', { name: /\+ Add/ }).count()) === 0 && !/\$/.test(shelf) && (await kid.getByRole('button', { name: /Choose several/ }).count()) === 0);
check('the kid page fits 375px', (await sideways(kid)) <= 0);
await kid.screenshot({ path: `${shots}/grown-ups-kid-collection.png` });
await kid.goto(`${base}/media/${moana.id}`); await wait(1000);
await kid.getByRole('button', { name: 'Check out to me' }).click(); await wait(900);
check('the kid checks a copy out to themselves', /with Charlie/.test(await text(kid)));
await kid.getByRole('button', { name: 'Back on the shelf' }).click(); await wait(900);
check('and puts it back', (await api(boss, 'GET', `/api/media/${moana.id}`)).json.copies[0].lent_to === null);
for (const id of [night.id, dark.id]) check('a grown-ups title is not there for the kid', (await api(kid, 'GET', `/api/media/${id}`)).status === 404);
const out = await api(kid, 'POST', `/api/media/copies/${night.copies[0].id}/check-out`, {});
check('a typed address cannot check a grown-ups copy out for the kid', out.status === 404 || out.status === 409, String(out.status));
check('the kid cannot add or change', (await api(kid, 'POST', '/api/media', { type: 'film', title: 'X' })).status === 403 && (await api(kid, 'POST', '/api/media/grown-ups', { ids: [cars.id], on: true })).status === 403);
const checkedOut = (await api(kid, 'GET', '/api/media/out')).text;
check('the kid Checked out list does not name the grown-ups title', !/Dark Harbor/.test(checkedOut));
await browser.close();
