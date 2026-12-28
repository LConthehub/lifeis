// The house wishlist, on a 375px phone. An adult adds a lamp with a price, a store and a link, marks it bought, and puts it in Things with a place.
// A kid opens the list from their menu, sees no price, adds something, changes it, and has no way to change the adult's or mark one bought.
// The price tag sheet puts something on it too. Pictures: the empty page, the list, the bought part, and the kid's view.
import { mkdirSync } from 'node:fs';
import { browserChoice } from '../browser.mjs';
import { pickKind } from '../pick-kind.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const PASS = 'trial-only-password-8071';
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
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json };
}, [method, url, body]);
const words = async (page, scope = 'main') => (await page.locator(scope).innerText()).replace(/\s+/g, ' ');
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const short = (page, scope) => page.locator(`${scope} button, ${scope} a, ${scope} input`).evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5).map((e) => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 30)));

const boss = await (await phone()).newPage(); watch(boss, 'boss');
await signIn(boss, 'boss', true);
const child = (await api(boss, 'POST', '/api/things/upkeep/members', { name: 'Hank' })).json.find((m) => m.name === 'Hank');
await api(boss, 'POST', '/api/household/signins', { kind: 'kid', child: child.id, username: 'hank', password: PASS });
await api(boss, 'POST', '/api/things/places', { name: 'Den' });

await boss.goto(`${base}/things`); await wait(1500);
await boss.getByRole('link', { name: 'House wishlist' }).click(); await wait(1200);
check('Things opens the house wishlist', new URL(boss.url()).pathname === '/things/wishlist');
check('an empty list gives the first step', (await words(boss)).includes('Add something you want for the house, so everyone can see it.'));
await boss.screenshot({ path: `${shots}/house-wishlist-empty.png` });
await boss.getByRole('button', { name: '+ Add' }).click(); await wait();
const form = boss.getByRole('dialog');
await form.getByLabel('What *').fill('Floor lamp');
await form.getByLabel('Price').fill('$49.99');
await form.getByLabel('Store').fill('Mill Store');
await form.getByLabel('Web link').fill('shop.example/lamp');
await form.getByLabel('Note').fill('Brass, for the den');
await boss.screenshot({ path: `${shots}/house-wishlist-form.png` });
await form.getByRole('button', { name: 'Save' }).click(); await wait(1000);
let text = await words(boss);
check('the lamp is on the list with its price, store and note', ['Floor lamp', '$49.99', 'Mill Store', 'Brass, for the den', 'Added by you'].every((w) => text.includes(w)), text.slice(0, 300));
check('a link typed without https still opens', (await boss.getByRole('link', { name: 'Open the link for Floor lamp' }).getAttribute('href')) === 'https://shop.example/lamp');

// ---- the price tag sheet ----
await api(boss, 'POST', '/api/kitchen/grocery', { label: 'milk' });
await boss.goto(`${base}/groceries`); await wait(1800);
await boss.getByRole('button', { name: /^Price tag$/ }).first().click(); await wait();
await boss.locator('[data-tag-item]').fill('Bath rug');
await boss.locator('[data-tag-price]').fill('19.50');
await boss.locator('[data-tag-where-option=house]').click(); await wait(300);
await boss.locator('[data-tag-store]').fill('Corner Store');
await boss.locator('[data-tag-save]').click(); await wait(1200);
check('the price tag sheet says where it went', (await words(boss)).includes('Bath rug is on the house wishlist.'));

// ---- the kid ----
const kid = await (await phone()).newPage(); watch(kid, 'kid');
await signIn(kid, 'hank');
await kid.goto(`${base}/things/wishlist`); await wait(1500);
text = await words(kid);
check('a kid sees the list and no price', text.includes('Floor lamp') && text.includes('Bath rug') && !text.includes('49.99') && !text.includes('19.50'), text.slice(0, 300));
check('a kid has no Bought and no Change on what an adult added', (await kid.getByRole('button', { name: /^Bought|^Change/ }).count()) === 0);
await kid.getByRole('button', { name: '+ Add' }).click(); await wait();
check('a kid is not asked a price', (await kid.getByRole('dialog').getByLabel('Price').count()) === 0);
await kid.getByRole('dialog').getByLabel('What *').fill('Night light');
await kid.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(1000);
await kid.getByRole('button', { name: 'Change Night light' }).click(); await wait();
await kid.getByRole('dialog').getByLabel('Note').fill('A warm one');
await kid.getByRole('dialog').getByRole('button', { name: 'Save' }).click(); await wait(1000);
check('a kid adds one and changes it', (await words(kid)).includes('A warm one'));
check('a kid has it as a tab', (await kid.locator('header').getByRole('link', { name: 'House wishlist' }).count()) === 1);
check('the kid page fits a phone', (await sideways(kid)) <= 0, String(await sideways(kid)));
await kid.screenshot({ path: `${shots}/house-wishlist-kid.png`, fullPage: true });
await kid.goto(`${base}/`); await wait(1500);
check('a kid finds it from Home', (await kid.getByRole('link', { name: 'House wishlist' }).count()) > 0);

// ---- bought, then into Things ----
await boss.goto(`${base}/things/wishlist`); await wait(1500);
check('the adult sees who added it', (await words(boss)).includes('Added by Hank'));
await boss.screenshot({ path: `${shots}/house-wishlist-list.png`, fullPage: true });
await boss.getByRole('button', { name: 'Bought: Floor lamp' }).click(); await wait(900);
await boss.getByRole('button', { name: 'Add Floor lamp to Things' }).click(); await wait(1000);
const thing = boss.getByRole('dialog');
check('the Things form starts with its name', (await thing.getByLabel('What *').inputValue()) === 'Floor lamp');
await boss.screenshot({ path: `${shots}/house-wishlist-to-things.png` });
await pickKind(boss, thing, 'cookware', 'kitchen.cookware');
await thing.getByPlaceholder('Type a spot, like freezer').fill('Den'); await wait(500);
await boss.getByRole('option', { name: /Den/ }).first().click(); await wait(300);
await thing.getByRole('button', { name: 'Save', exact: true }).click(); await wait(1500);
await boss.goto(`${base}/things/wishlist`); await wait(1500);
check('every control is tall enough', (await short(boss, '[data-house-wishlist]')).length === 0, (await short(boss, '[data-house-wishlist]')).join(', '));
check('the page fits a phone', (await sideways(boss)) <= 0, String(await sideways(boss)));
await boss.screenshot({ path: `${shots}/house-wishlist-bought.png`, fullPage: true });
await boss.getByRole('link', { name: 'See it in Things' }).click(); await wait(1200);
check('the bought one opens in Things, in its place', (await words(boss)).includes('Den'));
await boss.goto(`${base}/things/wishlist`); await wait(1200);
await boss.getByRole('button', { name: 'Change Bath rug' }).click(); await wait();
await boss.getByRole('dialog').getByRole('button', { name: 'Remove' }).click(); await wait(1000);
check('one taken off is gone from the list', !(await words(boss)).includes('Bath rug'));
await browser.close();
