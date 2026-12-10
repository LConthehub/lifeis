// A helper sees only the chores and routines an adult gave them, on a 375px phone. An adult makes a helper sign-in for Hank, shares the chore list and
// the routines, and sees nothing is given yet. Hank signs in and is told no chores are given. The adult gives Hank one chore and one routine from his box
// in Settings. Hank sees only those, checks them off, and the server refuses the rest (also when the address is typed). Pictures at 375px.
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
const short = (page, scope) => page.locator(`${scope} button, ${scope} a, ${scope} label, ${scope} input:not([type=checkbox]), ${scope} select`).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43).map((e) => (e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 30)));
const api = (page, method, url, body) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}, [method, url, body]);
const text = async (page, scope = 'main') => (await page.locator(scope).innerText()).replace(/\s+/g, ' ');

// ---- an adult has two chores, a pet with two routines, and makes a helper sign-in ----
const bossContext = await phone();
const boss = await bossContext.newPage();
watch(boss, 'boss');
await signIn(boss, 'boss', true);
const dishes = (await api(boss, 'POST', '/api/things/upkeep', { name: 'Wash the dishes', kind: 'chore', every_n: 1, every_unit: 'day' })).json;
const trash = (await api(boss, 'POST', '/api/things/upkeep', { name: 'Take out the trash', kind: 'chore', every_n: 1, every_unit: 'week' })).json;
const rex = (await api(boss, 'POST', '/api/things/pets', { name: 'Rex', species: 'Dog' })).json;
const times = [{ name: 'Morning', steps: [{ words: 'Fill the water bowl' }] }];
const feed = (await api(boss, 'POST', '/api/routines', { name: 'Feed Rex', for_pet: rex.id, times })).json;
const walk = (await api(boss, 'POST', '/api/routines', { name: 'Walk Rex', for_pet: rex.id, times })).json;
check('two chores and two routines for the dog are made', Boolean(dishes?.id && trash?.id && feed?.id && walk?.id));
await boss.goto(`${base}/settings/people`); await wait(1500);
const card = boss.locator('[data-household]');
await card.scrollIntoViewIfNeeded();
const make = card.getByRole('form', { name: 'Make a helper sign-in' });
await make.getByLabel('Their name').fill('Hank');
await make.getByLabel('Sign-in name').fill('hank');
await make.getByLabel(/Password/).fill(PASS);
await make.getByRole('button', { name: 'Make a helper sign-in' }).click(); await wait(1200);
const box = boss.locator('[data-sign-in]').filter({ hasText: 'Hank' });
await box.getByLabel('The chore list').click(); await wait(1000);
await box.getByLabel(/^The routines for the kids and pets/).click(); await wait(1200);
check('the chore list and the routines are shared with Hank', (await api(boss, 'GET', '/api/household')).json.signins.find((s) => s.kind === 'helper').parts.join() === 'routine-day,routines,things/upkeep');
const chores = box.locator('[data-helper-gives=chores]');
const lists = box.locator('[data-helper-gives=lists]');
check('the box lists every chore, none checked, and says Hank sees nothing until given', (await chores.locator('input[type=checkbox]').count()) === 2 && (await chores.locator('input:checked').count()) === 0 && /only the chores checked/.test(await text(boss, '[data-helper-gives=chores]')), await text(boss, '[data-helper-gives=chores]'));
check('the box lists the dog routines, none checked', (await lists.locator('input[type=checkbox]').count()) === 2 && (await lists.locator('input:checked').count()) === 0);

// ---- Hank signs in before anything is given ----
const hankContext = await phone();
const hank = await hankContext.newPage();
watch(hank, 'hank');
await signIn(hank, 'hank', false);
await hank.goto(base + '/things/upkeep'); await wait(1800);
const none = await text(hank);
check('Hank is told no chores are given to him yet', /No chores given to you yet/.test(none), none.slice(0, 160));
await hank.screenshot({ path: `${shots}/helper-scope-empty-375.png`, fullPage: false });
await hank.goto(base + '/routines'); await wait(1800);
check('and no routines either', /No routines given to you yet/.test(await text(hank)), (await text(hank)).slice(0, 160));

// ---- the adult gives one chore and one routine ----
await box.scrollIntoViewIfNeeded();
await chores.getByLabel('Wash the dishes').click(); await wait(1000);
await lists.getByLabel(/^Feed Rex/).click(); await wait(1200);
const gives = (await api(boss, 'GET', '/api/household')).json.signins.find((s) => s.kind === 'helper').gives;
check('Hank is given the dishes and feeding Rex', gives.chores.join() === String(dishes.id) && gives.lists.join() === String(feed.id));
await chores.scrollIntoViewIfNeeded();
await boss.screenshot({ path: `${shots}/helper-scope-adult-box-375.png`, fullPage: false });
check('the adult box fits 375px and its controls are 44px tall or more', (await sideways(boss)) <= 0 && (await short(boss, '[data-sign-ins]')).length === 0, (await short(boss, '[data-sign-ins]')).join(', '));

// ---- Hank sees only what was given ----
await hank.goto(base + '/things/upkeep'); await wait(1800);
const mine = await text(hank);
check('Hank sees the dishes and not the trash', /Wash the dishes/.test(mine) && !/Take out the trash/.test(mine), mine.slice(0, 160));
await hank.screenshot({ path: `${shots}/helper-scope-chores-375.png`, fullPage: false });
await hank.goto(base + '/routines'); await wait(1800);
const routines = await text(hank);
check('Hank sees Feed Rex and not Walk Rex', /Feed Rex|Fill the water bowl/.test(routines) && !/Walk Rex/.test(routines), routines.slice(0, 200));
await hank.screenshot({ path: `${shots}/helper-scope-routines-375.png`, fullPage: false });
check('the server refuses the rest, also when typed', (await api(hank, 'GET', `/api/things/upkeep/${trash.id}`)).status === 404 && (await api(hank, 'POST', `/api/things/upkeep/${trash.id}/done`, {})).status === 404
  && (await api(hank, 'GET', `/api/routines/${walk.id}`)).status === 404 && (await api(hank, 'PUT', `/api/routine-day/steps/${walk.times[0].steps[0].id}`, { done: true })).status === 404);
check('Hank cannot search or open Home', (await api(hank, 'GET', '/api/search?q=trash')).status === 403 && (await api(hank, 'GET', '/api/home')).status === 403);
await hank.goto(base + '/things/upkeep'); await wait(1500);
await hank.getByRole('button', { name: 'Done: Wash the dishes' }).click(); await wait(1200);
check('Hank checks the dishes off, and the adult sees it', (await api(boss, 'GET', '/api/things/upkeep')).json.find((j) => j.name === 'Wash the dishes').last_done !== null);
check("Hank's pages fit 375px and their controls are 44px tall or more", (await sideways(hank)) <= 0 && (await short(hank, 'main')).length === 0, (await short(hank, 'main')).join(', '));

await browser.close();
