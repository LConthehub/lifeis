// A recipe's own page on a phone, in the dark theme: an amount that starts with a point (".5 cup") is read as an amount,
// a step with a number typed in front shows its number once, and the bar along the bottom sits at the bottom after a
// keyboard goes and after cooking mode closes. A browser here has no iPhone keyboard: a shorter screen stands in for it, so
// the iPhone's own fault (the bar left where the keyboard was) can't be seen here.
import { browserChoice } from '../browser.mjs';
import { chromium } from 'playwright-core';
const [base, shots] = process.argv.slice(2);
const results = [];
const check = (name, ok, extra = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && extra ? ' :: ' + String(extra).replace(/\s+/g, ' ').slice(0, 400) : ''}`); };
process.on('exit', () => console.log(results.join(String.fromCharCode(10))));

const browser = await chromium.launch({ ...browserChoice, headless: true });
const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, colorScheme: 'dark' })).newPage();
const bad = [];
page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
page.on('pageerror', (e) => bad.push('page error: ' + e.message));
const wait = (ms = 600) => page.waitForTimeout(ms);
const send = (method, address, body) => page.evaluate(async ([m, a, b]) => { const r = await fetch(a, { method: m, headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return r.status === 204 ? null : r.json(); }, [method, address, body]);
await page.goto(base + '/'); await wait();
await page.getByRole('textbox').first().fill('trial');
await page.locator('input[type=password]').fill('trial-only-password-8021');
await page.getByRole('button', { name: 'Sign in' }).click(); await wait(1500);
await page.evaluate(() => localStorage.setItem('theme', 'dark'));

await send('PUT', '/api/kitchen/pantry', { name: 'whole milk', quantity: 4, unit: 'cup' });
const pie = await send('POST', '/api/kitchen/recipes', { title: 'Skillet corn pie', servings: 6,
  ingredients_text: '1 lb ground beef\n1 onion, chopped\n.5 cup bottled chili sauce\n.5 cup whole milk\n1 cup cornmeal\n2 eggs',
  steps_text: '1. Preheat the oven to 400 degrees.\n\n2. Brown the beef with the onion.\n\n3. Stir in the chili sauce and simmer 10 minutes.\n\n4. Mix the milk, cornmeal and eggs, spread on top and bake 25 minutes.' });
const amounts = pie.ingredients.map((l) => [l.quantity, l.unit, l.ingredient].join('|'));
check('".5 cup" is read as an amount', amounts[2].startsWith('0.5|cup|') && amounts[3] === '0.5|cup|whole milk', amounts.join(', '));
const can = await send('GET', `/api/kitchen/recipes/${pie.id}/can-make`);
check('milk in the pantry counts, and what is missing has no amount in its name', can.have === 1 && !can.missing.some((m) => /\d/.test(m)), JSON.stringify(can));

await page.goto(`${base}/recipes/${pie.id}`); await wait(1500);
const seen = await page.locator('body').innerText();
check('no step shows its number twice', seen.includes('Preheat the oven') && !/\d\.\s+(Preheat|Brown|Stir|Mix)/.test(seen));
const words = page.getByText('missing', { exact: false }).first();
if (await words.count()) await words.scrollIntoViewIfNeeded();
await page.screenshot({ path: `${shots}/recipe-page-top.png` });
await page.getByRole('heading', { name: 'Method' }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 160)); await wait(300);
await page.screenshot({ path: `${shots}/recipe-page-method.png` });

const bar = page.getByRole('navigation', { name: 'Home and sections' });
const atBottom = () => bar.evaluate((el) => Math.abs(el.getBoundingClientRect().bottom - window.innerHeight) < 1);
check('the bar is at the bottom of the screen', await atBottom());
await page.getByRole('button', { name: 'Start cooking' }).click(); await wait(1200);
await page.getByRole('button', { name: 'Leave', exact: true }).click(); await wait(500);
check('and after leaving cooking mode', await bar.isVisible() && await atBottom());

// A stand-in for the keyboard: a box has the focus and the screen gets shorter, then the box is gone and the height is back.
await page.evaluate(() => { window.scrollTo(0, 200); const box = document.createElement('input'); box.id = 'stand-in'; box.style.cssText = 'position:fixed;top:80px;left:0'; document.body.append(box); box.focus(); });
await page.setViewportSize({ width: 375, height: 470 }); await wait(400);
check('while typing, the bar is out of the way', !(await bar.isVisible()));
const before = await page.evaluate(() => { document.getElementById('stand-in').remove(); window.moves = 0; const was = window.scrollTo.bind(window); window.scrollTo = (...a) => { window.moves += 1; was(...a); }; return window.scrollY; });
await page.setViewportSize({ width: 375, height: 812 }); await wait(900);
check('when the keyboard goes, the bar is back at the bottom', await bar.isVisible() && await atBottom());
check('the page was nudged once and is where it was', await page.evaluate((y) => window.moves === 2 && window.scrollY === y, before), await page.evaluate(() => `${window.moves} ${window.scrollY}`));
check('no failed requests or page errors', bad.length === 0, bad.join('; '));
await browser.close();
